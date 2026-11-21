// 5E 그림 엔진을 앱 밖(Node, 맥·윈도우)에서 돌리기 위한 연결부.
// - ai: { readText, generateImage } — 5E와 같은 ChatGPT 직접 호출(Codex 로그인 파일을 읽기만 함), 막히면 공식 `codex exec`로 한 번 더.
// - grayscale: 브라우저 캔버스 대신 pngjs로 같은 흑백 처리(5E의 grayscaleRgbaInPlace 그대로 사용) + 투명 바탕을 흰 바탕으로.
// - index: 기출 그림 색인(engine/assets/ai-figure)을 파일에서 읽음.
import { createRequire } from 'node:module';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENGINE = path.join(ROOT, 'engine');
const { PNG } = require('./vendor/pngjs/lib/png.js');
const { createDirectImageClient, readCodexAuth } = require(path.join(ENGINE, 'desktop/ai-direct-image.cjs'));

export const importEngine = (rel) => import(pathToFileURL(path.join(ENGINE, rel)).href);

export const dataUrlOf = (file) => {
  const ext = path.extname(file).toLowerCase();
  const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
  return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
};
export const bufferOf = (dataUrl) => Buffer.from(String(dataUrl).split(',')[1] || '', 'base64');
export const saveDataUrl = (file, dataUrl) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, bufferOf(dataUrl)); };

/** PNG 크기 {width,height} (PNG가 아니면 null) */
export function frameOf(dataUrl) {
  const b = bufferOf(dataUrl);
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

/** JPEG·WebP 원본도 엔진에 넘길 수 있게 PNG만 다룬다(그 밖은 그대로 둠). */
export async function makeGrayscale() {
  const { grayscaleRgbaInPlace } = await importEngine('js/ai-grayscale-png.js');
  return async (dataUrl) => {
    const t = Date.now();
    try {
      const png = PNG.sync.read(bufferOf(dataUrl));
      // 투명 바탕 → 흰 바탕(5E resolveGeneratedRaster whitePng와 같은 뜻)
      const d = png.data;
      for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3] / 255;
        if (a < 1) { d[i] = Math.round(d[i] * a + 255 * (1 - a)); d[i + 1] = Math.round(d[i + 1] * a + 255 * (1 - a)); d[i + 2] = Math.round(d[i + 2] * a + 255 * (1 - a)); d[i + 3] = 255; }
      }
      grayscaleRgbaInPlace(d);
      return { data: 'data:image/png;base64,' + PNG.sync.write(png).toString('base64'), applied: true, reason: null, ms: Date.now() - t };
    } catch (e) { return { data: dataUrl, applied: false, reason: String(e.message || e), ms: Date.now() - t }; }
  };
}

export async function loadIndex() {
  const R = await importEngine('js/ai-figure/retrieve.js');
  const dir = path.join(ENGINE, 'assets/ai-figure');
  const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
  return R.makeIndex({ taxonomy: JSON.parse(read('taxonomy.json')), tags: R.parseTagLines(read('tags.jsonl'), 'kice').concat(R.parseTagLines(read('tags-hak.jsonl'), 'hak')) });
}

export function codexLoggedIn() { try { readCodexAuth(); return true; } catch { return false; } }

function findCodex() {
  const names = process.platform === 'win32' ? ['codex.cmd', 'codex.exe', 'codex'] : ['codex'];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) for (const n of names) { const p = path.join(dir, n); if (fs.existsSync(p)) return p; }
  return null;
}

/** 공식 codex exec로 한 번(직접 호출이 막혔을 때만). image=true면 그림 파일을 받아 온다. */
async function codexExec({ text, attachments = [], image = false, signal }) {
  const codex = findCodex();
  if (!codex) throw new Error('codex 명령을 찾지 못했습니다(npm i -g @openai/codex).');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), '5e-figure-'));
  const files = attachments.map((u, i) => { const f = path.join(tmp, `att${i + 1}.png`); fs.writeFileSync(f, bufferOf(u)); return f; });
  const out = path.join(tmp, 'answer.txt');
  const prompt = image
    ? `${text}\n\n[실행] 이미지 생성 도구로 그림 한 장을 만들고, 결과를 현재 폴더에 result.png 로 저장한 뒤 「저장함」이라고만 답한다. 코드로 그림을 그리지 않는다.`
    : text;
  const args = ['exec', '--skip-git-repo-check', '--ephemeral', '-s', image ? 'workspace-write' : 'read-only', '-C', tmp, ...files.flatMap((f) => ['-i', f]), '-o', out, '-'];
  await new Promise((resolve, reject) => {
    const p = spawn(codex, args, { cwd: tmp, shell: process.platform === 'win32', stdio: ['pipe', 'ignore', 'ignore'] });
    const kill = () => p.kill();
    signal?.addEventListener?.('abort', kill, { once: true });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`codex exec 종료 코드 ${code}`))));
    p.stdin.end(prompt);
  });
  if (image) {
    const pngs = fs.readdirSync(tmp, { recursive: true }).map(String).filter((f) => f.endsWith('.png') && !/^att\d+\.png$/.test(path.basename(f)));
    if (!pngs.length) throw new Error('codex exec가 그림을 돌려주지 않았습니다.');
    return { imageDataUrl: dataUrlOf(path.join(tmp, pngs.at(-1))) };
  }
  return { text: fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '' };
}

/**
 * 엔진에 넘길 ai 연결. 5E 앱과 같은 직접 호출을 먼저 쓰고, 로그인·연결 문제로 실패하면 codex exec로 한 번 더 한다.
 * @param {{ log?: (e:object)=>void, fallback?: boolean, timeoutMs?: number }} opt
 */
export function makeAi({ log = () => {}, fallback = true, timeoutMs = 300000 } = {}) {
  const client = createDirectImageClient({ timeoutMs, retries: 2, backoffMs: 3000 });
  const usedFallback = { count: 0 };
  async function call(kind, args) {
    const t0 = Date.now();
    try {
      const r = kind === 'text' ? (await client.readText(args)).text : (await client.generate(args)).imageDataUrl;
      log({ kind, model: args.model, ms: Date.now() - t0, ok: true, via: 'direct' });
      return r;
    } catch (e) {
      if (args.signal?.aborted || e?.name === 'AbortError') throw e;
      log({ kind, model: args.model, ms: Date.now() - t0, ok: false, via: 'direct', code: e.code, status: e.status, message: String(e.message).slice(0, 200) });
      if (!fallback) throw e;
      usedFallback.count++;
      const t1 = Date.now();
      const r = await codexExec({ text: args.text, attachments: args.attachments || [], image: kind === 'image', signal: args.signal });
      log({ kind, ms: Date.now() - t1, ok: true, via: 'codex exec' });
      return kind === 'text' ? r.text : r.imageDataUrl;
    }
  }
  return {
    usedFallback,
    readText: ({ model, text, attachments = [], signal } = {}) => call('text', { model, text, attachments, signal }).then((t) => ({ text: t })),
    generateImage: ({ model, text, attachments = [], signal } = {}) => call('image', { model, text, attachments, signal }).then((u) => ({ imageDataUrl: u })),
  };
}

/** 로그인 없이 연결만 확인하는 가짜 AI(--dry, 자동 검사용). 그림은 원본 또는 작은 흰 PNG를 돌려준다. */
export function makeDryAi() {
  const white = (() => { const p = new PNG({ width: 64, height: 48 }); p.data.fill(255); return 'data:image/png;base64,' + PNG.sync.write(p).toString('base64'); })();
  return {
    usedFallback: { count: 0 },
    readText: async ({ text }) => ({ text: /JSON|json|\{/.test(text) ? '{}' : '- 시험용 목록' }),
    generateImage: async ({ attachments = [] }) => ({ imageDataUrl: attachments.find((a) => a.startsWith('data:image/png')) || white }),
  };
}

export function gitVersion() { try { return execFileSync('git', ['-C', ROOT, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } }
