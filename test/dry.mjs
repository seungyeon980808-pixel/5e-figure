// 로그인 없이 연결만 시험: 엔진 불러오기·색인·흑백·세 명령(make·edit·convert)이 끝까지 도는지(가짜 AI, --dry).
// 실행: node test/dry.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { PNG } = createRequire(import.meta.url)('../lib/vendor/pngjs/lib/png.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), '5e-figure-test-'));
const src = path.join(tmp, '원본 그림.png');
const p = new PNG({ width: 80, height: 60 });
for (let i = 0; i < p.data.length; i += 4) { p.data[i] = 200; p.data[i + 1] = 60; p.data[i + 2] = 60; p.data[i + 3] = i % 8 ? 255 : 0; }
fs.writeFileSync(src, PNG.sync.write(p));

const fig = path.join(ROOT, 'figure.mjs');
const run = (...a) => execFileSync(process.execPath, [fig, ...a, '--dry', '--quiet'], { encoding: 'utf8' });
const check = (name, out) => {
  const r = JSON.parse(fs.readFileSync(path.join(out, 'result.json'), 'utf8'));
  const png = PNG.sync.read(fs.readFileSync(r.files[0]));
  let gray = true, opaque = true;
  for (let i = 0; i < png.data.length; i += 4) { if (png.data[i] !== png.data[i + 1] || png.data[i + 1] !== png.data[i + 2]) gray = false; if (png.data[i + 3] !== 255) opaque = false; }
  if (!r.files.length || (name !== 'edit' && !gray) || (name !== 'edit' && !opaque)) throw new Error(`${name}: 결과 이상 ${JSON.stringify({ files: r.files.length, gray, opaque })}`);
  console.log(`✅ ${name}: 그림 ${r.files.length}장${name !== 'edit' ? ' · 흑백 · 흰 바탕' : ''}`);
};
run('make', '비커에 담긴 물을 가열하는 장치', '--subject', '통합과학', '--out', path.join(tmp, 'make')); check('make', path.join(tmp, 'make'));
run('edit', src, '선을 더 굵게', '--out', path.join(tmp, 'edit')); check('edit', path.join(tmp, 'edit'));
run('convert', src, '--kind', 'textbook', '--out', path.join(tmp, 'tb')); check('convert textbook', path.join(tmp, 'tb'));
run('convert', src, '--kind', 'exam', '--out', path.join(tmp, 'exam')); check('convert exam', path.join(tmp, 'exam'));
console.log('✅ 연결 시험 통과');
