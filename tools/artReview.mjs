// Art review captures: the working tree (and optionally a base ref) built and served as production bundles,
// captured at the bookmarks, plus side-by-side base | head comparison images.
//
//   node tools/artReview.mjs [--shots wide,night] [--base origin/main] [--crop x,y,w,h] [--out dir] [--freeze] [--dpr 2] [--metrics]
//
//   --shots   names from the default bookmarks (tools/captureLib.mjs DEFAULT_SHOTS), or a full spec
//             "name:x,y,zoom,day,rot;..." (SHOTS env works too). Default: all seven.
//   --base    also capture this git ref (temporary worktree, removed afterwards) and write <shot>_compare.png.
//   --crop    crop the compare images to this region of the 1440x900 page (e.g. 330,300,800,460).
//   --out     output dir (default captures/art-review/<timestamp>, git-ignored).
//   --dpr     deviceScaleFactor of the capture page (default 1; use 2 for what a Retina player sees, the game caps its
//             own pixel ratio at 2). PNGs are 1440x900 x dpr; --crop stays in 1440x900 page pixels and is scaled.
//   --metrics measure each captured PNG (edge gradient "sharp", luma mean, sd, bright share) and write metrics.json;
//             with --base also prints head-vs-base deltas. See docs/perf/crispness.md.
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
import { edgeMetrics } from './imageMetrics.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && i + 1 < args.length && !args[i + 1].startsWith('--') ? args[i + 1] : d;
};
const BASE = opt('base', null);
const CROP = opt('crop', null)?.split(',').map(Number) ?? null;
const FREEZE = args.includes('--freeze');
const DPR = Number(opt('dpr', '1'));
if (!(DPR > 0 && DPR <= 4)) throw new Error(`--dpr must be a number in (0, 4], got ${opt('dpr', '1')}`);
const METRICS = args.includes('--metrics');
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
  const cap = await openCapture({ url, freezeTime: FREEZE ? 0 : null, dpr: DPR });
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
      async ({ a, b, crop, base, dpr }) => {
        const load = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = src; });
        const [ia, ib] = await Promise.all([load(a), load(b)]);
        const [x, y, w, h] = crop ? crop.map((v) => Math.round(v * dpr)) : [0, 0, ia.width, ia.height];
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
      { a: uri(a), b: uri(b), crop: CROP, base: BASE, dpr: DPR }
    );
    const f = path.join(OUT, `${s.name}_compare.png`);
    fs.writeFileSync(f, Buffer.from(data, 'base64'));
    console.log(`compare: ${path.relative(ROOT, f)}`);
  }
  await browser.close();
}

/** Default measuring region: the middle of the page, away from the HUD (shotMode hides dialogs, not the HUD bars). */
const DEFAULT_CROP_FRACTION = [0.2, 0.18, 0.6, 0.7]; // x, y, w, h as fractions of the image

/** edgeMetrics (tools/imageMetrics.mjs) per PNG, run in a headless page on canvas pixels: no image library. */
async function measure(shots, labels) {
  const { loadPlaywright } = await import('./captureLib.mjs');
  const { chromium, launchOptions } = loadPlaywright();
  const browser = await chromium.launch(launchOptions);
  const page = await browser.newPage();
  const out = {};
  try {
    for (const s of shots) {
      for (const label of labels) {
        const f = path.join(OUT, `${label}_${s.name}.png`);
        if (!fs.existsSync(f)) continue;
        const src = `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;
        const m = await page.evaluate(
          async ({ src, fn, crop, dpr, frac }) => {
            const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
            const c = document.createElement('canvas');
            c.width = img.width; c.height = img.height;
            const g = c.getContext('2d', { willReadFrequently: true });
            g.drawImage(img, 0, 0);
            const data = g.getImageData(0, 0, img.width, img.height).data;
            // eslint-disable-next-line no-new-func
            const edgeMetrics = new Function(`return (${fn})`)();
            const box = crop ? crop.map((v) => v * dpr) : [img.width * frac[0], img.height * frac[1], img.width * frac[2], img.height * frac[3]].map(Math.round);
            return { ...edgeMetrics(data, img.width, img.height, box), width: img.width, height: img.height, crop: box };
          },
          { src, fn: edgeMetrics.toString(), crop: CROP, dpr: DPR, frac: DEFAULT_CROP_FRACTION }
        ).catch((e) => { console.error(`metrics failed for ${f}: ${e.message}`); return null; });
        (out[s.name] ??= {})[label] = m;
      }
    }
  } finally {
    await browser.close();
  }
  return out;
}

async function reportMetrics(labels) {
  const m = await measure(shots, labels);
  fs.writeFileSync(path.join(OUT, 'metrics.json'), JSON.stringify({ dpr: DPR, base: BASE, shots: m }, null, 2));
  const f = (v, d = 2) => (v == null ? '-' : v.toFixed(d));
  console.log('\nshot          side     sharp     mean       sd   bright');
  for (const s of shots) {
    for (const l of labels) {
      const r = m[s.name]?.[l];
      if (r) console.log(`${s.name.padEnd(14)}${l.padEnd(6)}${f(r.sharp).padStart(9)}${f(r.mean).padStart(9)}${f(r.sd).padStart(9)}${f(r.bright * 100, 1).padStart(8)}%`);
    }
  }
  if (labels.length === 2) {
    const pct = (a, b) => (b ? `${(((a - b) / b) * 100 >= 0 ? '+' : '')}${(((a - b) / b) * 100).toFixed(1)}%` : '-');
    console.log('\nhead vs base    sharp     mean       sd   bright');
    for (const s of shots) {
      const b = m[s.name]?.base, h = m[s.name]?.head;
      if (b && h) console.log(`${s.name.padEnd(14)}${pct(h.sharp, b.sharp).padStart(9)}${pct(h.mean, b.mean).padStart(9)}${pct(h.sd, b.sd).padStart(9)}${pct(h.bright, b.bright).padStart(9)}`);
    }
  }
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
    if (METRICS) await reportMetrics(['base', 'head']);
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
if (METRICS && !BASE) await reportMetrics(['head']);
fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log(`\nimages in ${path.relative(ROOT, OUT)}/`);
