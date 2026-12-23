// Visual regression check: capture the default bookmarks and diff them against reference PNGs.
//
//   node tools/visual-regress.mjs --update          # (re)write references in captures/reference/
//   node tools/visual-regress.mjs                   # compare against running server
//   node tools/visual-regress.mjs --serve           # build dist/ (or reuse with --no-build) & preview on a free port
//   node tools/visual-regress.mjs --self-test       # test pixel-diff & threshold logic in Node (no browser)
//
// Options:
//   --threshold=<f>   max fraction of changed pixels per shot (default 0.01 = 1%)
//   --pixel-tol=<n>   a pixel counts as changed when any RGB channel differs by more than n/255 (default 16)
//   --max-mean=<f>    max mean per-pixel difference (0..255) per shot (default 3); catches global lighting/grade
//                     shifts that move every pixel a little but few by more than pixel-tol
//   --shots=a,b       only these bookmark names (default: all; SHOTS env overrides the bookmark list itself)
//   --ref=<dir>       reference dir (default captures/reference)
//   --out=<dir>       where current shots + diff images go (default captures/visual-regress)
//   --serve           build dist/ and serve it via vite preview on an ephemeral localhost port
//   --no-build        with --serve, reuse existing dist/ without running vite build
//   --url=<url>       capture against a specific server URL instead of captureLib's default
//   --json=<path>     write a machine-readable JSON summary report
//   --self-test       run deterministic unit checks on the pixel-diff and threshold helpers and exit
//
// Measured on SwiftShader (2026-11-25): an unchanged build gives 0.1-0.25% changed / mean 0.9-1.3; moving the
// coast shot's time of day 0.38 -> 0.30 gives 1.8% / mean 7.0 (fails both).
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openCapture, parseShots } from './captureLib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Pure RGBA buffer comparison (runs identically in Node self-tests and browser diffPage). */
export function compareRgbaBuffers(da, db, pixelTol) {
  const total = Math.floor(da.length / 4);
  let changed = 0;
  let sumAbs = 0;
  for (let i = 0; i < da.length; i += 4) {
    const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
    sumAbs += d;
    if (d > pixelTol) changed++;
  }
  return { changed, total, meanAbs: total > 0 ? sumAbs / total : 0 };
}

export function evaluateDiffThresholds({ changed, total, meanAbs, threshold, maxMean }) {
  const frac = total > 0 ? changed / total : 1;
  const pass = frac <= threshold && meanAbs <= maxMean;
  return { frac, pass };
}

function runSelfTest() {
  // 1. Identical 2x2 RGBA buffers -> 0 changed, 0 mean, pass
  const base = new Uint8ClampedArray([
    100, 120, 140, 255,
    50, 60, 70, 255,
    200, 210, 220, 255,
    10, 20, 30, 255,
  ]);
  const same = new Uint8ClampedArray(base);
  const rSame = compareRgbaBuffers(base, same, 16);
  assert.equal(rSame.changed, 0);
  assert.equal(rSame.total, 4);
  assert.equal(rSame.meanAbs, 0);
  assert.equal(evaluateDiffThresholds({ ...rSame, threshold: 0.01, maxMean: 3 }).pass, true);

  // 2. Global subtle shift below pixelTol (10 < 16) -> 0% changed, but meanAbs = 10 > maxMean(3) -> fail
  const shifted = new Uint8ClampedArray(base);
  for (let i = 0; i < shifted.length; i += 4) shifted[i] += 10;
  const rShift = compareRgbaBuffers(base, shifted, 16);
  assert.equal(rShift.changed, 0);
  assert.equal(rShift.meanAbs, 10);
  assert.equal(evaluateDiffThresholds({ ...rShift, threshold: 0.01, maxMean: 3 }).pass, false);

  // 3. Localized big spike (1 of 4 pixels changed by 40 > 16) -> frac 0.25 > 0.01 -> fail even if maxMean is high
  const spike = new Uint8ClampedArray(base);
  spike[0] += 40;
  const rSpike = compareRgbaBuffers(base, spike, 16);
  assert.equal(rSpike.changed, 1);
  assert.equal(rSpike.meanAbs, 10);
  assert.equal(evaluateDiffThresholds({ ...rSpike, threshold: 0.01, maxMean: 20 }).pass, false);

  // 4. Within both tolerances (1 of 100 pixels changed -> 1% <= 1%, mean 0.2 <= 3) -> pass
  const n = 100;
  const a100 = new Uint8ClampedArray(n * 4).fill(128);
  const b100 = new Uint8ClampedArray(a100);
  b100[0] = 148;
  const rOk = compareRgbaBuffers(a100, b100, 16);
  assert.equal(rOk.changed, 1);
  assert.equal(rOk.meanAbs, 0.2);
  assert.equal(evaluateDiffThresholds({ ...rOk, threshold: 0.01, maxMean: 3 }).pass, true);

  console.log('visual-regress self-test passed (4 cases)');
}

async function runCli() {
  const args = Object.fromEntries(
    process.argv.slice(2).map((a) => {
      const stripped = a.replace(/^--/, '');
      const eq = stripped.indexOf('=');
      if (eq < 0) return [stripped, true];
      return [stripped.slice(0, eq), stripped.slice(eq + 1)];
    })
  );

  if (args['self-test']) {
    runSelfTest();
    process.exit(0);
  }

  const update = !!args.update;
  const serve = !!args.serve;
  const noBuild = !!args['no-build'];
  const jsonOut = typeof args.json === 'string' && args.json.trim() !== '' ? String(args.json) : null;
  const explicitUrl = typeof args.url === 'string' && args.url.trim() !== '' ? String(args.url) : null;
  /** A numeric flag, or exit 2: a missing value (`--threshold`) or NaN would otherwise make every shot pass. */
  function numArg(name, def, min, max) {
    const raw = args[name];
    if (raw === undefined) return def;
    const v = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
    if (!Number.isFinite(v) || v < min || v > max) {
      console.error(`--${name} needs a number in [${min}, ${max}], got ${raw === true ? '(no value)' : JSON.stringify(raw)}`);
      process.exit(2);
    }
    return v;
  }
  const threshold = numArg('threshold', 0.01, 0, 1);
  const pixelTol = numArg('pixel-tol', 16, 0, 255);
  const maxMean = numArg('max-mean', 3, 0, 255);
  const refDir = String(args.ref ?? 'captures/reference');
  const outDir = String(args.out ?? 'captures/visual-regress');
  const only = typeof args.shots === 'string' ? new Set(args.shots.split(',')) : null;
  const shots = parseShots().filter((s) => !only || only.has(s.name));
  if (!shots.length) {
    console.error('no shots selected');
    process.exit(2);
  }
  fs.mkdirSync(update ? refDir : outDir, { recursive: true });

  const freePort = () =>
    new Promise((res, rej) => {
      const srv = net.createServer();
      srv.once('error', rej);
      srv.listen(0, '127.0.0.1', () => {
        const { port } = srv.address();
        srv.close(() => res(port));
      });
    });

  async function startPreviewServer() {
    const vite = path.join(ROOT, 'node_modules/vite/bin/vite.js');
    const distDir = path.join(ROOT, 'dist');
    if (!noBuild || !fs.existsSync(distDir)) {
      console.log('[visual-regress] vite build -> dist/');
      const b = spawnSync(process.execPath, [vite, 'build', '--logLevel', 'error'], { cwd: ROOT, encoding: 'utf8' });
      if (b.status !== 0) {
        throw new Error(`vite build failed:\n${b.stderr || b.stdout}`);
      }
    }
    const port = await freePort();
    const proc = spawn(
      process.execPath,
      [vite, 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
      { cwd: ROOT, stdio: 'ignore' }
    );
    const url = `http://127.0.0.1:${port}/`;
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(url)).ok) return { url, stop: () => proc.kill() };
      } catch {
        // waiting for server
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    proc.kill();
    throw new Error(`preview server did not start on ${url}`);
  }

  const FROZEN_SEC = 1000;
  let preview = null;
  let cap = null;
  let failures = 0;
  const rows = [];
  const shotReports = [];
  try {
    preview = serve ? await startPreviewServer() : null;
    const captureOpts = {
      settleMs: 4500,
      freezeTime: FROZEN_SEC,
      clipToView: true,
      ...(preview ? { url: preview.url } : explicitUrl ? { url: explicitUrl } : {}),
    };
    cap = await openCapture(captureOpts);
    const diffPage = await cap.browser.newPage();
    await diffPage.setContent('<!doctype html><title>diff</title>');

    /** Pixel diff in the browser (no PNG dependency): returns stats and a diff PNG as base64. */
    async function diffPngs(aPath, bPath) {
      const a = fs.readFileSync(aPath).toString('base64');
      const b = fs.readFileSync(bPath).toString('base64');
      return diffPage.evaluate(
        async ({ a, b, pixelTol }) => {
          const load = (b64) =>
            new Promise((res, rej) => {
              const im = new Image();
              im.onload = () => res(im);
              im.onerror = rej;
              im.src = 'data:image/png;base64,' + b64;
            });
          const [ia, ib] = await Promise.all([load(a), load(b)]);
          if (ia.width !== ib.width || ia.height !== ib.height) return { sizeMismatch: [ia.width, ia.height, ib.width, ib.height] };
          const w = ia.width;
          const h = ia.height;
          const px = (im) => {
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            const g = c.getContext('2d', { willReadFrequently: true });
            g.drawImage(im, 0, 0);
            return g.getImageData(0, 0, w, h);
          };
          const da = px(ia).data;
          const db = px(ib).data;
          const out = new ImageData(w, h);
          let changed = 0;
          let sumAbs = 0;
          for (let i = 0; i < da.length; i += 4) {
            const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
            sumAbs += d;
            const lum = (db[i] * 0.3 + db[i + 1] * 0.59 + db[i + 2] * 0.11) * 0.35;
            if (d > pixelTol) {
              changed++;
              out.data[i] = 255;
              out.data[i + 1] = 40;
              out.data[i + 2] = 40;
            } else {
              out.data[i] = out.data[i + 1] = out.data[i + 2] = lum;
            }
            out.data[i + 3] = 255;
          }
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          c.getContext('2d').putImageData(out, 0, 0);
          return { changed, total: w * h, meanAbs: sumAbs / (w * h), diffPng: c.toDataURL('image/png').split(',')[1] };
        },
        { a, b, pixelTol }
      );
    }

    for (const s of shots) {
      const ref = path.join(refDir, `${s.name}.png`);
      if (update) {
        const ok = await cap.shoot(s, ref);
        const st = ok && typeof cap.stats === 'function' ? await cap.stats().catch(() => null) : null;
        console.log(ok ? `reference written: ${ref}` : `FAILED to capture ${s.name}`);
        shotReports.push({ name: s.name, status: ok ? 'updated' : 'capture_failed', triangles: st?.triangles ?? null, calls: st?.calls ?? null });
        if (!ok) failures++;
        continue;
      }
      const cur = path.join(outDir, `${s.name}.png`);
      if (!(await cap.shoot(s, cur))) {
        rows.push([s.name, 'CAPTURE FAILED']);
        shotReports.push({ name: s.name, status: 'capture_failed' });
        failures++;
        continue;
      }
      const st = typeof cap.stats === 'function' ? await cap.stats().catch(() => null) : null;
      if (!fs.existsSync(ref)) {
        rows.push([s.name, `NO REFERENCE (run with --update) ${ref}`]);
        shotReports.push({ name: s.name, status: 'no_reference', triangles: st?.triangles ?? null, calls: st?.calls ?? null });
        failures++;
        continue;
      }
      const r = await diffPngs(ref, cur);
      if (r.sizeMismatch) {
        rows.push([s.name, `SIZE MISMATCH ref ${r.sizeMismatch[0]}x${r.sizeMismatch[1]} vs ${r.sizeMismatch[2]}x${r.sizeMismatch[3]}`]);
        shotReports.push({ name: s.name, status: 'size_mismatch', triangles: st?.triangles ?? null, calls: st?.calls ?? null });
        failures++;
        continue;
      }
      const { frac, pass } = evaluateDiffThresholds({
        changed: r.changed,
        total: r.total,
        meanAbs: r.meanAbs,
        threshold,
        maxMean,
      });
      const diffFile = path.join(outDir, `${s.name}_diff.png`);
      fs.writeFileSync(diffFile, Buffer.from(r.diffPng, 'base64'));
      rows.push([s.name, `${pass ? 'ok  ' : 'FAIL'} ${(frac * 100).toFixed(3)}% changed (limit ${(threshold * 100).toFixed(2)}%), mean |d| ${r.meanAbs.toFixed(2)} (limit ${maxMean})  ${diffFile}`]);
      shotReports.push({
        name: s.name,
        status: pass ? 'ok' : 'fail',
        changedPct: Number((frac * 100).toFixed(4)),
        meanAbs: Number(r.meanAbs.toFixed(4)),
        triangles: st?.triangles ?? null,
        calls: st?.calls ?? null,
        diffFile,
      });
      if (!pass) failures++;
    }
  } catch (e) {
    if (!e?.fatal) throw e;
    console.error(`visual-regress: ${e.message}`);
    await cap?.close();
    preview?.stop();
    process.exit(2);
  } finally {
    preview?.stop();
  }

  if (jsonOut) {
    fs.mkdirSync(path.dirname(path.resolve(ROOT, jsonOut)), { recursive: true });
    fs.writeFileSync(
      path.resolve(ROOT, jsonOut),
      JSON.stringify({ timestamp: new Date().toISOString(), threshold, pixelTol, maxMean, failures, shots: shotReports }, null, 2)
    );
  }

  for (const [n, msg] of rows) console.log(`${n.padEnd(10)} ${msg}`);
  if (cap?.errors.length) console.log('PAGE ERRORS:\n' + cap.errors.slice(0, 20).join('\n'));
  await cap?.close();
  if (update) console.log(failures ? `${failures} reference(s) failed` : `${shots.length} reference(s) updated in ${refDir}`);
  else console.log(failures ? `visual regression: ${failures}/${shots.length} shot(s) failed` : `visual regression: all ${shots.length} shot(s) within threshold`);
  process.exit(failures ? 1 : 0);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  await runCli();
}
