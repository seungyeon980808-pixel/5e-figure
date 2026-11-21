#!/usr/bin/env node
// 5E 작업 사본에서 그림 엔진을 그대로 복사해 engine/ 을 새로 만든다(커밋 안 된 변경 포함, 파일 내용 그대로).
// 실행: node tools/sync-from-5e.mjs <5E 작업 사본 폴더>
//   예: node tools/sync-from-5e.mjs ~/Work/2026-11-19_1.8.0-이미지엔진/main/wt
// 남기는 것: engine/SOURCE.json (갈래·HEAD·복사 시각·파일별 sha256·원본에 커밋 안 된 변경이 있었는지)
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !fs.existsSync(path.join(SRC, 'js/ai-figure/index.js'))) {
  console.error('5E 작업 사본 폴더를 주세요(js/ai-figure/index.js가 있는 곳).');
  process.exit(2);
}
const OUT = path.join(ROOT, 'engine');

// 그대로 복사할 파일(엔진이 불러오는 것 전부). 브라우저 전용 부분은 lib/node-adapter.mjs가 바꿔 끼운다.
const FILES = [
  ...fs.readdirSync(path.join(SRC, 'js/ai-figure')).filter((f) => f.endsWith('.js')).map((f) => `js/ai-figure/${f}`),
  'js/ai-grayscale-png.js',
  'js/ai-engine-flags.js',
  'js/library/image-hosts.js',
  'js/ai-image-convert-check.js',
  'desktop/ai-direct-image.cjs',
  ...fs.readdirSync(path.join(SRC, 'assets/ai-figure')).map((f) => `assets/ai-figure/${f}`),
];

const git = (...a) => { try { return execFileSync('git', ['-C', SRC, ...a], { encoding: 'utf8' }).trim(); } catch { return null; } };
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

// engine/ 안의 파일은 덮어쓴다. 지우지는 않는다: 원본에서 사라진 파일은 아래에서 목록으로 알려 주기만 한다.
const files = {};
for (const rel of FILES) {
  const buf = fs.readFileSync(path.join(SRC, rel));
  fs.mkdirSync(path.dirname(path.join(OUT, rel)), { recursive: true });
  fs.writeFileSync(path.join(OUT, rel), buf);
  files[rel] = { sha256: sha(buf), bytes: buf.length, dirty: Boolean(git('status', '--porcelain', '--', rel)) };
}

// 교과서·기출 그림 바꾸기 지시문: ai-image-label-run.js는 브라우저 부품을 많이 불러오므로 상수·함수만 뽑아 온다.
const run = fs.readFileSync(path.join(SRC, 'js/ai-image-label-run.js'), 'utf8');
const pick = (re, name) => { const m = run.match(re); if (!m) throw new Error(`ai-image-label-run.js에서 ${name}를 찾지 못했습니다.`); return m[0]; };
const parts = [
  pick(/^export const REDRAW_EXAM_PROMPT = .*;$/m, 'REDRAW_EXAM_PROMPT'),
  pick(/^export const AI_GENERATION_PRIMARY_MODEL = .*;$/m, 'AI_GENERATION_PRIMARY_MODEL'),
  pick(/^export const AI_GENERATION_REGENERATE_MODEL = .*;$/m, 'AI_GENERATION_REGENERATE_MODEL'),
  pick(/^export const REDRAW_TEXTBOOK_PROMPT = .*;$/m, 'REDRAW_TEXTBOOK_PROMPT'),
  pick(/^export const redrawPromptFor = .*;$/m, 'redrawPromptFor'),
  pick(/^export const REDRAW_SCIENTIFIC_ARROW_NOTE = .*;$/m, 'REDRAW_SCIENTIFIC_ARROW_NOTE'),
  pick(/^export function redrawRequestText\([\s\S]*?\n\}$/m, 'redrawRequestText'),
];
const runSha = sha(Buffer.from(run));
fs.writeFileSync(path.join(OUT, 'js/redraw-prompts.js'),
  `// 5E js/ai-image-label-run.js에서 뽑아 온 그림 바꾸기 지시문(자동 생성 — 손으로 고치지 말고 tools/sync-from-5e.mjs를 다시 돌린다).\n` +
  `// 원본 sha256: ${runSha}\n` + parts.join('\n') + '\n');
files['js/ai-image-label-run.js (지시문만 뽑음)'] = { sha256: runSha, dirty: Boolean(git('status', '--porcelain', '--', 'js/ai-image-label-run.js')) };

const source = {
  from: '5E (https://github.com/seungyeon980808-pixel/5E, AGPL-3.0)',
  branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
  head: git('rev-parse', 'HEAD'),
  headDate: git('log', '-1', '--format=%cI'),
  copiedAt: new Date().toISOString(),
  uncommittedInSource: Object.values(files).some((f) => f.dirty),
  files,
};
fs.writeFileSync(path.join(OUT, 'SOURCE.json'), JSON.stringify(source, null, 1) + '\n');
fs.writeFileSync(path.join(OUT, 'README.md'),
  `# engine — 5E 그림 엔진 사본\n\n이 폴더는 \`tools/sync-from-5e.mjs\`가 5E 작업 사본에서 **그대로 복사**한 것이다. 손으로 고치지 않는다.\n\n` +
  `- 갈래: \`${source.branch}\` · HEAD \`${(source.head || '').slice(0, 10)}\` (${source.headDate})\n- 복사: ${source.copiedAt}\n` +
  `- 원본에 커밋 안 된 변경이 있었음: ${source.uncommittedInSource ? '예(그 상태 그대로 복사)' : '아니오'}\n- 파일별 sha256: \`SOURCE.json\`\n`);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.relative(OUT, path.join(d, e.name)).split(path.sep).join('/')]);
const keep = new Set([...FILES, 'js/redraw-prompts.js', 'SOURCE.json', 'README.md']);
const stale = walk(OUT).filter((f) => !keep.has(f));
if (stale.length) console.log('원본에 없는 옛 파일(직접 확인 뒤 정리):', stale.join(', '));
console.log(`복사함: 파일 ${FILES.length}개 + 지시문 → ${OUT}`);
console.log(`원본: ${source.branch} ${source.head?.slice(0, 10)} · 커밋 안 된 변경 포함: ${source.uncommittedInSource}`);
