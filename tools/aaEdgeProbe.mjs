// Anti-aliasing edge probe: proves the composer's MSAA (high) and SMAA (medium) really smooth the 3D image.
//
//   node tools/aaEdgeProbe.mjs [--tiers high,medium] [--shot downtown] [--url http://127.0.0.1:5190/]
//                              [--out dir] [--min-ratio 1.3] [--allow-fallback] [--no-freeze] [--self-test]
//
//   --tiers           quality tiers to check (default high,medium).
//   --shot            a bookmark name from tools/captureLib.mjs DEFAULT_SHOTS (default downtown).
//   --url             use a server that is already running (e.g. an agent dev server on :5190) instead of building the
//                     working tree and serving it with `vite preview` (what tools/artReview.mjs does; default).
//   --out             output dir (default captures/aa-probe/<timestamp>, git-ignored).
//   --min-ratio       the AA image must have at least this many times the "off" image's intermediate-edge ratio
//                     (default 1.3, see docs/superpowers/plans/2026-12-20-3d-polish-design.md section 1).
//   --allow-fallback  accept `high` reporting 'smaa' when the GPU's MAX_SAMPLES is below 4 (the design's designed
//                     fallback). Without it that is a FAIL, so a silent fallback cannot pass for MSAA.
//   --freeze          accepted for the documented procedure; the animation clock is frozen by default so the two
//                     captures of a tier differ only by the anti-aliasing. --no-freeze turns that off.
//   --self-test       run the edge metric on synthetic images (no browser, no server) and exit.
//
// Per tier it captures the bookmark twice on the same page: once with `window.__isoAaForce = 'off'` followed by
// `__isoDebug.setQuality3D(tier)` (which rebuilds the composer), once with the default. For each image it computes the
// INTERMEDIATE-EDGE RATIO: among pixels whose 3x3 Sobel luma gradient is above 40 (levels of 0..255; the Sobel sum is
// divided by 4 so a clean step of height h reads h), the fraction whose luma is more than 6 levels away from BOTH the
// 3x3 minimum and maximum, i.e. a pixel that is neither the dark nor the light side of its edge but a blend of them.
// A hard aliased edge has almost none of those; an anti-aliased one has many. PNGs are decoded in a headless page, so
// no image library is needed.
//
// A tier PASSES when
//   1. the forced-off capture reports `stats3D().aa.mode === 'off'` (the override applied),
//   2. the default capture reports the expected mode: 'msaa' on high, 'smaa' on medium (see --allow-fallback),
//   3. the default ratio is >= --min-ratio times the off ratio (and greater than it),
//   4. no WebGL / framebuffer errors reached the console during the captures, and
//   5. (high only) GTAO still gets a usable depth under the MSAA scene pass. AO strength = mean luma with GTAO forced
//      off minus forced on, measured in the forced-off AA capture (the old composer-target depth) and in the default
//      capture (the MSAA target's resolved depth). The default strength must be >= half the old one, and neither
//      capture may be darkened by more than 30 percent. (Calibrated headless under SwiftShader: the two strengths
//      agree within 5 percent, while an empty depth source gives exactly 0, not a black frame.) Skipped with a note
//      when the old strength is below 0.05 levels, i.e. the shot has too little AO to judge.
// Exit code 0 when every tier passes, 1 when one fails, 2 when a capture could not be taken.
//
// What it cannot show (SwiftShader, no real GPU): frame time, memory pressure, and Apple/ANGLE-Metal behaviour of the
// multisampled depth resolve. Those need `npm run perf:bench` and a look at the game on the Mac.
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SHOTS, openCapture, parseShots } from './captureLib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The edge metric. Self-contained on purpose: its source is shipped into a browser page with toString(), and it is
 * also run here in node by --self-test. `rgba` is a Uint8ClampedArray of w*h*4 (as ImageData.data).
 */
function edgeMetric(rgba, w, h) {
  const GRAD_MIN = 40;
  const MID_MARGIN = 6;
  const n = w * h;
  const L = new Float32Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const l = 0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2];
    L[i] = l;
    sum += l;
  }
  let edge = 0;
  let mid = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const a = L[i - w - 1], b = L[i - w], c = L[i - w + 1];
      const d = L[i - 1], e = L[i], f = L[i + 1];
      const g = L[i + w - 1], hh = L[i + w], k = L[i + w + 1];
      const gx = c + 2 * f + k - (a + 2 * d + g);
      const gy = g + 2 * hh + k - (a + 2 * b + c);
      if (Math.hypot(gx, gy) / 4 <= GRAD_MIN) continue;
      edge++;
      const mn = Math.min(a, b, c, d, e, f, g, hh, k);
      const mx = Math.max(a, b, c, d, e, f, g, hh, k);
      if (e - mn > MID_MARGIN && mx - e > MID_MARGIN) mid++;
    }
  }
  return { width: w, height: h, edgePixels: edge, intermediate: mid, ratio: edge > 0 ? mid / edge : 0, meanLuma: sum / n };
}

// ---------------------------------------------------------------------------------------------------------------
// --self-test: synthetic images, no browser.

function selfTest() {
  const W = 96, H = 96;
  const make = (fn) => {
    const px = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const v = fn(x, y);
        const o = (y * W + x) * 4;
        px[o] = px[o + 1] = px[o + 2] = v;
        px[o + 3] = 255;
      }
    }
    return px;
  };
  // A seeded wobble of +-1 level stands in for the grade's dither noise.
  let s = 12345;
  const noise = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s >>> 24) % 3 - 1;
  };
  const DARK = 40, LIGHT = 200;
  // diagonal edge: hard (aliased) vs a one pixel blend ramp (what MSAA / SMAA produce)
  const d = (x, y) => x - y; // signed distance-ish along the diagonal
  const hard = make((x, y) => (d(x, y) > 0 ? LIGHT : DARK) + noise());
  const soft = make((x, y) => {
    const t = Math.min(1, Math.max(0, (d(x, y) + 1) / 2));
    return Math.round(DARK + (LIGHT - DARK) * t) + noise();
  });
  const flat = make(() => 120 + noise());
  const mh = edgeMetric(hard, W, H), ms = edgeMetric(soft, W, H), mf = edgeMetric(flat, W, H);
  const row = (n, m) => console.log(`${n.padEnd(6)} edge px ${String(m.edgePixels).padStart(5)}  intermediate ${String(m.intermediate).padStart(5)}  ratio ${m.ratio.toFixed(3)}  mean luma ${m.meanLuma.toFixed(1)}`);
  row('hard', mh);
  row('soft', ms);
  row('flat', mf);
  const ok = mh.ratio < 0.05 && ms.ratio > 0.2 && ms.ratio >= 1.3 * mh.ratio && mf.edgePixels === 0;
  console.log(ok ? 'self-test PASS' : 'self-test FAIL');
  process.exit(ok ? 0 : 1);
}

// ---------------------------------------------------------------------------------------------------------------

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && i + 1 < args.length && !args[i + 1].startsWith('--') ? args[i + 1] : d;
};

if (flag('self-test')) selfTest();

const TIERS = opt('tiers', 'high,medium').split(',').map((t) => t.trim()).filter(Boolean);
const SHOT_NAME = opt('shot', 'downtown');
const URL_ARG = opt('url', null);
const MIN_RATIO = Number(opt('min-ratio', '1.3'));
const ALLOW_FALLBACK = flag('allow-fallback');
const FREEZE = !flag('no-freeze');
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const OUT = path.resolve(ROOT, opt('out', `captures/aa-probe/${stamp}`));

for (const t of TIERS) {
  if (!['low', 'medium', 'high'].includes(t)) {
    console.error(`unknown tier "${t}" (low | medium | high)`);
    process.exit(2);
  }
}
if (TIERS.includes('low')) {
  console.error('the low tier has no composer (canvas MSAA only), so there is nothing to probe: use --tiers high,medium');
  process.exit(2);
}
const shot = parseShots(process.env.SHOTS || DEFAULT_SHOTS).find((s) => s.name === SHOT_NAME);
if (!shot) {
  console.error(`unknown shot "${SHOT_NAME}"`);
  process.exit(2);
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

/** Builds the working tree into `outDir` and serves it with vite preview (same as tools/artReview.mjs). */
async function serveBuild(outDir) {
  const vite = path.join(ROOT, 'node_modules/vite/bin/vite.js');
  console.log(`[build] vite build -> ${path.relative(ROOT, outDir)}`);
  const b = spawnSync(process.execPath, [vite, 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT, encoding: 'utf8' });
  if (b.status !== 0) throw new Error(`build failed:\n${b.stderr || b.stdout}`);
  const port = await freePort();
  const proc = spawn(process.execPath, [vite, 'preview', '--outDir', outDir, '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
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
  throw new Error(`preview server did not start on ${url}`);
}

/** Clip-to-canvas screenshot of the page as it is now (no re-framing, no waiting for chunk builds). */
async function snap(page, file) {
  const clip = await page.evaluate(() => {
    const r = document.getElementById('city-canvas-3d')?.getBoundingClientRect();
    return r && r.width > 0 ? { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } : null;
  });
  await page.screenshot(clip ? { path: file, clip } : { path: file });
}

/** Decodes a PNG in a blank page and runs edgeMetric over its pixels. */
async function analyze(page, file) {
  const uri = `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
  return page.evaluate(
    async ({ uri, src }) => {
      const metric = new Function(`return (${src});`)();
      const img = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = () => rej(new Error('PNG did not decode'));
        i.src = uri;
      });
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height);
      return metric(d.data, c.width, c.height);
    },
    { uri, src: edgeMetric.toString() },
  );
}

/** `force` is 'off' | 'smaa' | 'msaa' | null (default behaviour). setQuality3D rebuilds the composer, which reads it. */
const setAa = (page, tier, force) =>
  page.evaluate(
    ({ tier, force }) => {
      if (force) window.__isoAaForce = force;
      else delete window.__isoAaForce;
      window.__isoDebug.setQuality3D(tier);
    },
    { tier, force },
  );

// Driver messages for a rejected multisample resolve / framebuffer arrive as console *warnings* ("[.WebGL-...]
// GL_INVALID_FRAMEBUFFER_OPERATION ..."), which captureLib's `errors` list (type 'error' only) does not keep, so the
// probe listens itself. Performance notes such as "GPU stall due to ReadPixels" are not errors.
const GL_BAD = /INVALID_|OUT_OF_MEMORY|CONTEXT_LOST|incomplete|THREE\.WebGL/i;
const glMessages = [];
const f3 = (n) => (Number.isFinite(n) ? n.toFixed(3) : 'n/a');

const results = [];
let server = null;
let tmp = null;
let cap = null;
let failed = false;
try {
  fs.mkdirSync(OUT, { recursive: true });
  let url = URL_ARG;
  if (!url) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iso-aa-'));
    server = await serveBuild(path.join(tmp, 'dist'));
    url = server.url;
  }
  console.log(`probing ${url}  tiers ${TIERS.join(',')}  shot ${shot.name}  frozen ${FREEZE}  out ${path.relative(ROOT, OUT)}`);
  cap = await openCapture({ url, freezeTime: FREEZE ? 0 : null, clipToView: true });
  cap.page.on('console', (m) => {
    if ((m.type() === 'error' || m.type() === 'warning') && GL_BAD.test(m.text())) glMessages.push(m.text());
  });
  const analyzer = await cap.browser.newPage();

  // Throwaway first shot: the initial whole-map build is then done before any real capture.
  await cap.shoot(shot, path.join(os.tmpdir(), `iso-aa-warmup-${process.pid}.png`));

  for (const tier of TIERS) {
    const r = { tier, notes: [], pass: true };
    for (const variant of ['off', 'default']) {
      const glFrom = glMessages.length;
      await setAa(cap.page, tier, variant === 'off' ? 'off' : null);
      const file = path.join(OUT, `${tier}_${variant}.png`);
      if (!(await cap.shoot(shot, file))) throw new Error(`capture ${tier}/${variant} failed`);
      const stats = await cap.stats();
      const metric = await analyze(analyzer, file);
      r[variant] = { aa: stats?.aa ?? null, metric, glErrors: glMessages.slice(glFrom) };
      if (tier === 'high') {
        // GTAO forced on and off on the frame that was just captured (still framed, time frozen), AA mode unchanged
        const luma = {};
        for (const force of ['on', 'off']) {
          await cap.page.evaluate((f) => { window.__isoDebug.r3d().gtaoForce = f; }, force);
          await cap.page.waitForTimeout(700);
          const gfile = path.join(OUT, `${tier}_${variant}_gtao_${force}.png`);
          await snap(cap.page, gfile);
          luma[force] = (await analyze(analyzer, gfile)).meanLuma;
        }
        await cap.page.evaluate(() => { window.__isoDebug.r3d().gtaoForce = undefined; });
        r[variant].gtao = { on: luma.on, off: luma.off, strength: luma.off - luma.on };
      }
    }

    // 1. the override applied
    if (r.off.aa?.mode !== 'off') {
      r.pass = false;
      r.notes.push(`forced-off capture reported aa.mode ${JSON.stringify(r.off.aa?.mode)}, expected "off"`);
    }
    // 2. the default mode
    const mode = r.default.aa?.mode;
    const max = r.default.aa?.maxSamples ?? 0;
    const want = tier === 'high' ? 'msaa' : 'smaa';
    if (mode !== want) {
      const designedFallback = tier === 'high' && mode === 'smaa' && max < 4;
      if (designedFallback) r.notes.push(`high fell back to SMAA: this GPU reports MAX_SAMPLES ${max} (< 4), so no MSAA was tested`);
      if (!(designedFallback && ALLOW_FALLBACK)) {
        r.pass = false;
        r.notes.push(`default capture reported aa.mode ${JSON.stringify(mode)}, expected ${JSON.stringify(want)}${designedFallback ? ' (pass --allow-fallback to accept the designed fallback)' : ''}`);
      }
    } else if (tier === 'high' && r.default.aa?.samples !== 4) {
      r.pass = false;
      r.notes.push(`aa.samples is ${r.default.aa?.samples}, expected 4`);
    }
    // 3. the edge ratio
    const off = r.off.metric.ratio;
    const on = r.default.metric.ratio;
    r.gain = off > 0 ? on / off : on > 0 ? Infinity : 0;
    if (!(on > off && on >= MIN_RATIO * off)) {
      r.pass = false;
      r.notes.push(`intermediate-edge ratio ${f3(on)} is not >= ${MIN_RATIO}x the off ratio ${f3(off)}`);
    }
    if (r.off.metric.edgePixels < 500) {
      r.pass = false;
      r.notes.push(`only ${r.off.metric.edgePixels} edge pixels in the off capture: the shot is probably empty or still loading`);
    }
    // 4. console errors
    const gl = [...r.off.glErrors, ...r.default.glErrors];
    if (gl.length) {
      r.pass = false;
      r.notes.push(`WebGL errors in the console (${gl.length}): ${gl.slice(0, 3).join(' | ')}`);
    }
    // 5. GTAO still gets a usable depth under the MSAA scene pass
    if (tier === 'high') {
      const legacy = r.off.gtao, now = r.default.gtao;
      r.gtao = { legacy, now };
      for (const [name, g] of [['forced-off', legacy], ['default', now]]) {
        if (!(g.on >= 0.7 * g.off)) {
          r.pass = false;
          r.notes.push(`AO darkens the ${name} capture too much: mean luma ${g.on.toFixed(2)} with GTAO on vs ${g.off.toFixed(2)} off (a broken depth gives a black frame)`);
        }
      }
      if (legacy.strength > 0.05) {
        if (!(now.strength >= 0.5 * legacy.strength)) {
          r.pass = false;
          r.notes.push(`AO is much weaker with the ${r.default.aa?.mode} depth (strength ${now.strength.toFixed(3)}) than with the composer-target depth (${legacy.strength.toFixed(3)}): GTAO is probably not getting the resolved depth`);
        }
      } else {
        r.notes.push(`AO check skipped: the old composer-target AO strength is only ${legacy.strength.toFixed(3)} levels in this shot`);
      }
    }
    results.push(r);
    if (!r.pass) failed = true;
  }
  const other = cap.errors.filter((e) => !GL_BAD.test(e));
  if (other.length) console.log(`other page errors (not counted):\n  ${other.slice(0, 8).join('\n  ')}`);
} catch (e) {
  console.error(`probe could not finish: ${e && e.message ? e.message : e}`);
  process.exitCode = 2;
} finally {
  if (cap) await cap.close().catch(() => {});
  if (server) server.stop();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
}

if (results.length) {
  console.log('\ntier     aa mode   max     edge px   mid px   ratio  |  off: edge px   mid px   ratio  |  gain    AO strength new/old  verdict');
  for (const r of results) {
    const a = r.default, o = r.off;
    console.log(
      `${r.tier.padEnd(8)} ${String(a.aa?.mode).padEnd(9)} ${String(a.aa?.maxSamples ?? '?').padEnd(6)} ` +
        `${String(a.metric.edgePixels).padStart(8)} ${String(a.metric.intermediate).padStart(8)} ${f3(a.metric.ratio).padStart(7)}  |  ` +
        `${String(o.metric.edgePixels).padStart(13)} ${String(o.metric.intermediate).padStart(8)} ${f3(o.metric.ratio).padStart(7)}  |  ` +
        `${(Number.isFinite(r.gain) ? r.gain.toFixed(1) + 'x' : 'inf').padStart(6)}  ` +
        `${(r.gtao ? `${r.gtao.now.strength.toFixed(2)}/${r.gtao.legacy.strength.toFixed(2)}` : '-').padStart(16)}  ${r.pass ? 'PASS' : 'FAIL'}`,
    );
    for (const n of r.notes) console.log(`           - ${n}`);
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ url: URL_ARG, shot: shot.name, minRatio: MIN_RATIO, results }, null, 2));
  console.log(`\nimages and report.json in ${path.relative(ROOT, OUT)}/`);
  if (failed && !process.exitCode) process.exitCode = 1;
}
