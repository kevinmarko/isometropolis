// Art review captures: the working tree (and optionally a base ref) built and served as production bundles,
// captured at the bookmarks, plus side-by-side base | head comparison images.
//
//   node tools/artReview.mjs [--shots wide,night] [--base origin/main] [--crop x,y,w,h] [--out dir] [--freeze]
//
//   --shots   names from the default bookmarks (tools/captureLib.mjs DEFAULT_SHOTS), or a full spec
//             "name:x,y,zoom,day,rot;..." (SHOTS env works too). Default: all seven.
//   --base    also capture this git ref (temporary worktree, removed afterwards) and write <shot>_compare.png.
//   --crop    crop the compare images to this region of the 1440x900 page (e.g. 330,300,800,460).
//   --out     output dir (default captures/art-review/<timestamp>, git-ignored).
//   --freeze  freeze the animation clock (cars, water, people) so base and head differ only by the change.
//
// Why build + preview instead of the dev server: Vite's dev server hot-reloads when a source file changes, and a
// reload mid-shot captures a half-loaded, unstyled page (seen 2026-11-30). A built bundle is immune, so you can keep
// editing while it captures. SwiftShader in the cloud VM is slow: about 30-90 s per shot. Captures show the look,
// not GPU performance (use npm run perf:bench on a real GPU for that). Used by the /art-review skill.
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SHOTS, openCapture, parseShots } from './captureLib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && i + 1 < args.length && !args[i + 1].startsWith('--') ? args[i + 1] : d;
};
const BASE = opt('base', null);
const CROP = opt('crop', null)?.split(',').map(Number) ?? null;
const FREEZE = args.includes('--freeze');
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const OUT = path.resolve(ROOT, opt('out', `captures/art-review/${stamp}`));

function pickShots() {
  const spec = opt('shots', null);
  if (spec && spec.includes(':')) return parseShots(spec);
  const all = parseShots(process.env.SHOTS || DEFAULT_SHOTS);
  if (!spec) return all;
  const want = spec.split(',');
  const unknown = want.filter((w) => !all.some((s) => s.name === w));
  if (unknown.length) throw new Error(`unknown shot(s) ${unknown.join(', ')}; known: ${all.map((s) => s.name).join(', ')}`);
  return all.filter((s) => want.includes(s.name));
}

const freePort = () =>
  new Promise((res, rej) => {
    const srv = net.createServer();
    srv.once('error', rej);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => res(port));
    });
  });

/** Builds `cwd` into `outDir` and serves it with vite preview; returns { url, stop }. */
async function serveBuild(cwd, outDir, label) {
  const vite = path.join(ROOT, 'node_modules/vite/bin/vite.js');
  console.log(`[${label}] vite build -> ${path.relative(ROOT, outDir)}`);
  const b = spawnSync(process.execPath, [vite, 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], { cwd, encoding: 'utf8' });
  if (b.status !== 0) throw new Error(`[${label}] build failed:\n${b.stderr || b.stdout}`);
  const port = await freePort();
  const proc = spawn(process.execPath, [vite, 'preview', '--outDir', outDir, '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd,
    stdio: 'ignore',
  });
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url)).ok) return { url, stop: () => proc.kill() };
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  proc.kill();
  throw new Error(`[${label}] preview server did not start on ${url}`);
}

async function captureAll(url, label, shots) {
  const cap = await openCapture({ url, freezeTime: FREEZE ? 0 : null });
  const stats = {};
  try {
    // Throwaway warm-up of the first bookmark: the initial whole-map build is then done before any real shot, also
    // for bases older than the `pendingChunks` wait in captureLib (their first shot used to catch it in flight).
    await cap.shoot(shots[0], path.join(os.tmpdir(), `iso-art-warmup-${process.pid}.png`));
    for (const s of shots) {
      const file = path.join(OUT, `${label}_${s.name}.png`);
      const t = Date.now();
      const ok = await cap.shoot(s, file);
      const st = ok ? await cap.stats() : null;
      stats[s.name] = st ? { triangles: st.triangles, calls: st.calls } : null;
      console.log(`[${label}] ${ok ? 'ok    ' : 'FAILED'} ${s.name}  ${((Date.now() - t) / 1000).toFixed(0)} s` +
        (st ? `  ${st.triangles.toLocaleString()} tris, ${st.calls} calls` : ''));
    }
    if (cap.errors.length) console.log(`[${label}] page errors:\n  ${cap.errors.slice(0, 10).join('\n  ')}`);
  } finally {
    await cap.close();
  }
  return stats;
}

/** Side-by-side base | head PNG per shot, composed in a headless page (no image library dependency). */
async function compose(shots) {
  const { loadPlaywright } = await import('./captureLib.mjs');
  const { chromium, launchOptions } = loadPlaywright();
  const browser = await chromium.launch(launchOptions);
  const page = await browser.newPage();
  for (const s of shots) {
    const a = path.join(OUT, `base_${s.name}.png`), b = path.join(OUT, `head_${s.name}.png`);
    if (!fs.existsSync(a) || !fs.existsSync(b)) continue;
    const uri = (f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;
    const data = await page.evaluate(
      async ({ a, b, crop, base }) => {
        const load = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = src; });
        const [ia, ib] = await Promise.all([load(a), load(b)]);
        const [x, y, w, h] = crop ?? [0, 0, ia.width, ia.height];
        const gap = 12, bar = 26;
        const c = document.createElement('canvas');
        c.width = w * 2 + gap; c.height = h + bar;
        const g = c.getContext('2d');
        g.fillStyle = '#141414'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(ia, x, y, w, h, 0, bar, w, h);
        g.drawImage(ib, x, y, w, h, w + gap, bar, w, h);
        g.fillStyle = '#eee'; g.font = '15px sans-serif';
        g.fillText(`before (${base})`, 8, 18); g.fillText('after (working tree)', w + gap + 8, 18);
        return c.toDataURL('image/png').split(',')[1];
      },
      { a: uri(a), b: uri(b), crop: CROP, base: BASE }
    );
    const f = path.join(OUT, `${s.name}_compare.png`);
    fs.writeFileSync(f, Buffer.from(data, 'base64'));
    console.log(`compare: ${path.relative(ROOT, f)}`);
  }
  await browser.close();
}

const shots = pickShots();
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iso-art-'));
const report = { shots: shots.map((s) => s.name), base: BASE, head: {}, baseStats: null };
let wt = null;
try {
  const head = await serveBuild(ROOT, path.join(tmp, 'dist-head'), 'head');
  try {
    report.head = await captureAll(head.url, 'head', shots);
  } finally {
    head.stop();
  }
  if (BASE) {
    const sha = execFileSync('git', ['rev-parse', '--verify', `${BASE}^{commit}`], { cwd: ROOT, encoding: 'utf8' }).trim();
    wt = path.join(tmp, 'base-wt');
    execFileSync('git', ['worktree', 'add', '--detach', '-q', wt, sha], { cwd: ROOT });
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(wt, 'node_modules'));
    const base = await serveBuild(wt, path.join(tmp, 'dist-base'), `base ${BASE}`);
    try {
      report.baseStats = await captureAll(base.url, 'base', shots);
    } finally {
      base.stop();
    }
    await compose(shots);
    console.log('\nshot          base tris   head tris    change');
    for (const s of shots) {
      const b = report.baseStats[s.name], h = report.head[s.name];
      if (!b || !h) continue;
      console.log(`${s.name.padEnd(12)}${b.triangles.toLocaleString().padStart(11)}${h.triangles.toLocaleString().padStart(12)}` +
        `${(((h.triangles - b.triangles) / b.triangles) * 100).toFixed(1).padStart(9)}%`);
    }
  }
} finally {
  if (wt) {
    try {
      execFileSync('git', ['worktree', 'remove', '--force', wt], { cwd: ROOT });
    } catch (e) {
      console.error(`could not remove worktree ${wt}: ${e.message}`);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log(`\nimages in ${path.relative(ROOT, OUT)}/`);
