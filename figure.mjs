#!/usr/bin/env node
// 5E AI 그림 엔진 — 앱 밖에서 쓰는 명령줄 (맥·윈도우, Node 20+, ChatGPT 구독 + codex login)
//
//   node figure.mjs make "요청 글" [--subject 생명과학] [--out 폴더] [--best 2] [--refs id,id] [--no-strip]
//       새 그림: 요청 정리 → 기출 그림 색인 2만 장에서 참고 그림 3장 → 그리기 → 설명 문장 지우기 → 흑백
//   node figure.mjs edit 그림.png "고칠 것" [--request "원래 요청"] [--out 폴더]
//       고치기: 고칠 곳 찾기 → 그 부분 고치기 → 나머지 그대로인지 확인(안 되면 한 번 더, 끝내 안 되면 앞 그림 유지)
//   node figure.mjs convert 원본.png --kind textbook|exam [--request "추가 요청"] [--out 폴더] [--no-check] [--remove-arrows]
//       바꾸기: 교과서 그림(textbook)·기출 그림(exam) → 글자 없는 시험지용 흑백 그림(교과서는 목록 대조 뒤 빠진 것만 다시 그리기)
//   node figure.mjs doctor          설치·로그인 확인
//   공통: --dry (AI 없이 연결만 시험), --json (결과를 JSON 한 줄로도 출력), --quiet
//
// 결과: <out>/fig-1.png … + <out>/result.json (단계·참고 기출 id·걸린 시간·지운 설명 문장·대조 결과 등)
// 원칙(5E와 같음): 실패로 끝내지 않는다 — 단계가 실패하면 앞 결과·원본을 지키고, 무엇이 안 됐는지 result.json에 남긴다.
import fs from 'node:fs';
import path from 'node:path';
import { makeAi, makeDryAi, makeGrayscale, loadIndex, importEngine, dataUrlOf, saveDataUrl, frameOf, codexLoggedIn, ENGINE, ROOT, gitVersion } from './lib/node-adapter.mjs';

for (const s of [process.stdout, process.stderr]) { try { s.setDefaultEncoding?.('utf8'); } catch {} }

const argv = process.argv.slice(2);
const cmd = argv[0];
const flags = new Set(argv.filter((a) => a.startsWith('--') && !['--subject', '--out', '--best', '--refs', '--request', '--kind'].includes(a)));
const opt = (k, d = null) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const positional = argv.slice(1).filter((a, i, all) => !a.startsWith('--') && !(i > 0 && all[i - 1].startsWith('--') && ['--subject', '--out', '--best', '--refs', '--request', '--kind'].includes(all[i - 1])));
const quiet = flags.has('--quiet');
const say = (...a) => { if (!quiet) console.log(...a); };
const stamp = () => new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
const source = JSON.parse(fs.readFileSync(path.join(ENGINE, 'SOURCE.json'), 'utf8'));

function usage(code = 0) {
  console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 17).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(code);
}

async function setup() {
  const dry = flags.has('--dry');
  if (!dry && !codexLoggedIn()) {
    console.error('ChatGPT(Codex) 로그인이 필요합니다: 명령 창에서 codex login');
    process.exit(3);
  }
  const calls = [];
  const ai = dry ? makeDryAi() : makeAi({ log: (e) => { calls.push(e); if (!quiet && !e.ok) console.error(`  ! ${e.kind} ${e.via} 실패: ${e.message || ''}`); } });
  const grayscale = await makeGrayscale();
  return { ai, grayscale, calls, dry };
}

function finish(out, result) {
  fs.mkdirSync(out, { recursive: true });
  const meta = { ...result, engine: { from: source.from, branch: source.branch, head: source.head, copiedAt: source.copiedAt, repo: gitVersion() } };
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(meta, null, 1));
  say(`결과: ${out}`);
  if (flags.has('--json')) console.log(JSON.stringify({ ok: result.ok, files: result.files, out }));
}

const phaseWord = { index: '색인 읽기', expand: '요청 정리', retrieve: '참고 기출 찾기', scene: '그리기', strip: '설명 문장 지우기', grayscale: '흑백', done: '끝',
  'edit-find': '고칠 곳 찾기', 'edit-apply': '그 부분 고치기', 'edit-verify': '나머지 그대로 확인', 'edit-finish': '마무리',
  generation: '그리기', convertCheck: '원본과 대조', convertFix: '빠진 것 다시 그리기', convertRecheck: '다시 대조' };
const onPhase = (t0) => (e) => { const name = typeof e === 'string' ? e : e?.phase; if (!quiet && name) console.log(`  · ${((Date.now() - t0) / 1000).toFixed(0)}초 ${phaseWord[name] || name}${e?.scene != null ? ` (장면 ${e.scene + 1})` : ''}`); };

async function make() {
  const request = positional[0];
  if (!request) usage(2);
  const { ai, grayscale, calls, dry } = await setup();
  const F = await importEngine('js/ai-figure/index.js');
  const index = await loadIndex();
  // 5E 앱과 같은 설정(js/ai-engines.js): retries {text:3,image:1,scene:2}, referenceTimeoutMs 15000, earlyRetrieve 켬, 그림 Luna
  const eng = F.createEngine({ ai, index, grayscale, models: { ...F.DEFAULT_MODELS }, retries: { text: 3, image: 1, scene: 2 }, referenceTimeoutMs: 15000 });
  const out = path.resolve(opt('out', `figure-${stamp()}`));
  const t0 = Date.now();
  say(`그림 만들기: ${request}`);
  const res = await eng.makeFigureSet({
    request, subject: opt('subject', ''), bestOf: Number(opt('best', 1)) === 2 ? 2 : 1, earlyRetrieve: true,
    ...(flags.has('--no-strip') ? { strip: false } : {}), ...(opt('refs') ? { refIds: opt('refs').split(',') } : {}), onPhase: onPhase(t0),
  });
  const files = [];
  res.scenes.forEach((s, i) => { if (s.image) { const f = path.join(out, `fig-${i + 1}.png`); saveDataUrl(f, s.image); files.push(f); } });
  const ms = Date.now() - t0;
  say(`${files.length ? '✔' : '✘'} 장면 ${res.scenes.length} · 그림 ${files.length}장 · ${(ms / 1000).toFixed(0)}초${res.errors.length ? ` · 문제 ${res.errors.length}건` : ''}`);
  finish(out, { command: 'make', request, ok: res.ok && files.length > 0, dry, ms, files, expanded: res.expanded, labelHints: res.labelHints, errors: res.errors,
    scenes: res.scenes.map((s) => ({ request: s.request, refs: s.refs, strippedTexts: s.strippedTexts, size: s.image ? frameOf(s.image) : null, kept: s.kept, error: s.error })),
    calls, fallbackCalls: ai.usedFallback?.count || 0 });
  return files.length ? 0 : 1;
}

async function edit() {
  const [img, instruction] = positional;
  if (!img || !instruction || !fs.existsSync(img)) usage(2);
  const { ai, grayscale, calls, dry } = await setup();
  const F = await importEngine('js/ai-figure/index.js');
  const eng = F.createEngine({ ai, grayscale, models: { ...F.DEFAULT_MODELS }, retries: { text: 3, image: 1, scene: 2 } });
  const out = path.resolve(opt('out', `figure-edit-${stamp()}`));
  const t0 = Date.now();
  say(`그림 고치기: ${instruction}`);
  // 앱의 로컬 글자 지우기·바꾸기(브라우저 캔버스)는 쓰지 않는다 → AI로 고친다.
  const res = await eng.editFigure({ previousPng: dataUrlOf(img), instruction, originalRequest: opt('request', ''), onPhase: onPhase(t0), localText: false, localReplace: false });
  const s = res.scenes[0] || {};
  const files = [];
  if (s.image) { const f = path.join(out, 'fig-1.png'); saveDataUrl(f, s.image); files.push(f); }
  const ms = Date.now() - t0;
  say(`${res.ok ? '✔ 고침' : '✘ 앞 그림 유지'}${s.error ? ` (${s.error})` : ''} · ${(ms / 1000).toFixed(0)}초`);
  finish(out, { command: 'edit', instruction, source: path.resolve(img), ok: res.ok, kept: !!s.kept, dry, ms, files, edit: res.edit, errors: res.errors, calls, fallbackCalls: ai.usedFallback?.count || 0 });
  return 0;
}

async function convert() {
  const img = positional[0];
  const kindArg = opt('kind', 'textbook');
  if (!img || !fs.existsSync(img) || !['textbook', 'exam'].includes(kindArg)) usage(2);
  const imageKind = kindArg === 'exam' ? 'exam' : 'general';   // 5E 안 이름: 교과서=general, 기출=exam
  const { ai, grayscale, calls, dry } = await setup();
  const P = await importEngine('js/redraw-prompts.js');
  const C = await importEngine('js/ai-image-convert-check.js');
  const sourceData = dataUrlOf(img);
  const userRequest = [opt('request', ''), flags.has('--remove-arrows') ? P.REDRAW_SCIENTIFIC_ARROW_NOTE : ''].filter(Boolean).join('\n\n');
  const out = path.resolve(opt('out', `figure-convert-${stamp()}`));
  const t0 = Date.now();
  const phase = onPhase(t0);
  say(`그림 바꾸기(${kindArg === 'exam' ? '기출' : '교과서'}): ${path.basename(img)}`);
  // 5E js/ai-image-label-run.js 기본 경로와 같게: 고른 모델(Luna) → 실패하면 반대 모델(Sol), 그린 직후 흑백(+흰 바탕).
  const models = [P.AI_GENERATION_PRIMARY_MODEL, P.AI_GENERATION_REGENERATE_MODEL];
  const errors = [];
  const drawOnce = async (text, attempts) => {
    let last;
    for (const model of models.slice(0, attempts)) {
      try {
        phase('generation');
        const r = await ai.generateImage({ model, text, attachments: [sourceData] });
        const gray = await grayscale(r.imageDataUrl);
        return { data: gray.data, model };
      } catch (e) { last = e; errors.push({ step: 'generation', model, message: String(e.message || e).slice(0, 200) }); }
    }
    throw last;
  };
  const text = P.redrawRequestText({ imageKind, userRequest });
  const useCheck = !flags.has('--no-check') && C.CONVERT_CHECK_KINDS.includes(imageKind);
  let picture = null, check = null;
  try {
    if (!useCheck) picture = await drawOnce(text, 2);
    else ({ picture, check } = await C.runConvertCheck({ readText: ai.readText, sourceData, imageKind, frameOf: async (d) => frameOf(d),
      generateFirst: () => drawOnce(text, 2),
      redraw: (fix) => drawOnce(P.redrawRequestText({ imageKind, userRequest: [userRequest, fix].filter(Boolean).join('\n\n') }), 1),
      onPhase: (name) => phase(name) }));
  } catch (e) { errors.push({ step: 'convert', message: String(e.message || e).slice(0, 200) }); }
  const files = [];
  if (picture?.data) { const f = path.join(out, 'fig-1.png'); saveDataUrl(f, picture.data); files.push(f); }
  const ms = Date.now() - t0;
  const diff = check?.differences?.length ? ` · 원본과 다를 수 있는 곳 ${check.differences.length}` : '';
  say(`${files.length ? '✔' : '✘'} ${files.length ? '바꿈' : '그림을 받지 못함(원본 그대로)'} · 대조 ${check?.status || '안 함'}${diff} · ${(ms / 1000).toFixed(0)}초`);
  if (check?.differences?.length && !quiet) for (const d of check.differences) console.log(`    - ${d.kind === 'missing' ? '빠졌거나 바뀜' : '남음'}: ${d.text}`);
  finish(out, { command: 'convert', kind: kindArg, source: path.resolve(img), ok: files.length > 0, dry, ms, files, model: picture?.model || null, check, errors, calls, fallbackCalls: ai.usedFallback?.count || 0 });
  return files.length ? 0 : 1;
}

async function doctor() {
  const v = Number(process.versions.node.split('.')[0]);
  const lines = [
    [v >= 20, `Node.js ${process.versions.node}`, '20 이상 필요'],
    [codexLoggedIn(), 'ChatGPT(Codex) 로그인', '명령 창에서 codex login'],
    [fs.existsSync(path.join(ENGINE, 'assets/ai-figure/tags.jsonl')), '기출 그림 색인', '저장소를 다시 받으세요'],
  ];
  let ok = true;
  for (const [pass, name, fix] of lines) { ok &&= pass; console.log(`${pass ? '✅' : '❌'} ${name}${pass ? '' : ' — ' + fix}`); }
  try { const ix = await loadIndex(); console.log(`✅ 색인 읽기: 그림 ${ix.tags?.length ?? '?'}장`); } catch (e) { ok = false; console.log('❌ 색인 읽기:', e.message); }
  try {
    const R = await importEngine('js/ai-figure/reference-images.js');
    const t = Date.now(); const d = await R.fetchFigure('b1_2026_11_01-1', { cache: false });
    console.log(`${d ? '✅' : '❌'} 기출 참고 그림 서버 (${Date.now() - t}ms)`); ok &&= Boolean(d);
  } catch (e) { ok = false; console.log('❌ 기출 참고 그림 서버:', e.message); }
  console.log(`엔진: 5E ${source.branch} ${String(source.head).slice(0, 10)} · 복사 ${source.copiedAt}${source.uncommittedInSource ? ' (커밋 안 된 작업 사본)' : ''}`);
  return ok ? 0 : 1;
}

const run = { make, edit, convert, doctor }[cmd];
if (!run) usage(cmd ? 2 : 0);
process.exitCode = await run();
