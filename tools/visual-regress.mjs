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
//   --preset=<names>  comma-separated preset list: default, winter, autumn, night, climate, all (default: default)
//   --ref=<dir>       reference dir (default captures/reference)
//   --out=<dir>       where current shots + diff images go (default captures/visual-regress)
//   --serve           build dist/ and serve it via vite preview on an ephemeral localhost port
//   --no-build        with --serve, reuse existing dist/ without running vite build
//   --url=<url>       capture against a specific server URL instead of captureLib's default
//   --json=<path>     write a machine-readable JSON summary report
//   --ci              CI mode: implies --serve (unless --url is set), writes JSON report (default <out>/report.json),
//                     and fails (exit 1) on any shot failure or uncaught page error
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
import { VISUAL_PRESETS, openCapture, parseShots, resolvePresetShots } from './captureLib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Pure RGBA buffer comparison (runs identically in Node self-tests and browser diffPage). */
export function compareRgbaBuffers(da, db, pixelTol) {
  if (!da || !db || da.length !== db.length) {
    throw new RangeError(`RGBA buffer length mismatch: ${da?.length ?? 'null'} vs ${db?.length ?? 'null'}`);
  }
  const total = Math.floor(da.length / 4);
  const len = total * 4;
  let changed = 0;
  let sumAbs = 0;
  for (let i = 0; i < len; i += 4) {
    const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
    sumAbs += d;
    if (d > pixelTol) changed++;
  }
  return { changed, total, meanAbs: total > 0 ? sumAbs / total : 0 };
}

export function evaluateDiffThresholds({ changed, total, meanAbs, threshold, maxMean }) {
  const frac = total > 0 ? changed / total : 1;
  const pass = total > 0 && frac <= threshold && meanAbs <= maxMean;
  return { frac, pass };
}

/** Parse and validate CLI flags for visual-regress (pure helper for unit tests & CLI). */
export function parseVisualRegressArgs(argv) {
  const args = Object.fromEntries(
    argv.map((a) => {
      const stripped = a.replace(/^--/, '');
      const eq = stripped.indexOf('=');
      if (eq < 0) return [stripped, true];
      return [stripped.slice(0, eq), stripped.slice(eq + 1)];
    })
  );

  if (args['self-test']) {
    return { ok: true, selfTest: true };
  }

  /** A numeric flag, or error: a missing value (`--threshold`) or NaN would otherwise make every shot pass. */
  function numArg(name, def, min, max) {
    const raw = args[name];
    if (raw === undefined) return { ok: true, value: def };
    const v = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
    if (!Number.isFinite(v) || v < min || v > max) {
      return {
        ok: false,
        error: `--${name} needs a number in [${min}, ${max}], got ${raw === true ? '(no value)' : JSON.stringify(raw)}`,
      };
    }
    return { ok: true, value: v };
  }

  const th = numArg('threshold', 0.01, 0, 1);
  if (!th.ok) return { ok: false, error: th.error, exitCode: 2 };
  const pt = numArg('pixel-tol', 16, 0, 255);
  if (!pt.ok) return { ok: false, error: pt.error, exitCode: 2 };
  const mm = numArg('max-mean', 3, 0, 255);
  if (!mm.ok) return { ok: false, error: mm.error, exitCode: 2 };

  const ci = !!args.ci;
  const update = !!args.update;
  const explicitUrl = typeof args.url === 'string' && args.url.trim() !== '' ? String(args.url) : null;
  const serve = !!args.serve || (ci && !explicitUrl);
  const noBuild = !!args['no-build'];
  const refDir = String(args.ref ?? 'captures/reference');
  const outDir = String(args.out ?? 'captures/visual-regress');
  const explicitJson = typeof args.json === 'string' && args.json.trim() !== '' ? String(args.json) : null;
  const jsonOut = explicitJson ?? (ci ? path.join(outDir, 'report.json') : null);
  const only = typeof args.shots === 'string' ? new Set(args.shots.split(',').filter(Boolean)) : null;
  const preset = typeof args.preset === 'string' && args.preset.trim() !== '' ? String(args.preset).trim().toLowerCase() : 'default';
  const validPresetNames = new Set([...Object.keys(VISUAL_PRESETS), 'all']);
  for (const token of preset.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (!validPresetNames.has(token)) {
      return {
        ok: false,
        error: `--preset contains unknown preset "${token}" (valid: ${[...validPresetNames].join(', ')})`,
        exitCode: 2,
      };
    }
  }

  return {
    ok: true,
    selfTest: false,
    config: {
      ci,
      update,
      serve,
      noBuild,
      explicitUrl,
      jsonOut,
      threshold: th.value,
      pixelTol: pt.value,
      maxMean: mm.value,
      refDir,
      outDir,
      only,
      preset,
    },
  };
}

/** Build the machine-readable summary report and exit code (0 = pass, 1 = fail). */
export function summarizeVisualRegressRun({
  threshold,
  pixelTol,
  maxMean,
  ci = false,
  preset = 'default',
  shotReports = [],
  pageErrors = [],
}) {
  const shotFailures = shotReports.filter((s) => s.status !== 'ok' && s.status !== 'updated').length;
  const pageErrorCount = pageErrors.length;
  const failures = shotFailures + (ci ? pageErrorCount : 0);
  const pass = failures === 0;
  return {
    timestamp: new Date().toISOString(),
    ci,
    preset,
    pass,
    exitCode: pass ? 0 : 1,
    threshold,
    pixelTol,
    maxMean,
    failures,
    shotFailures,
    pageErrorCount,
    pageErrors: pageErrors.slice(0, 20),
    shots: shotReports,
  };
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

  // 5. Empty buffer safety -> fails closed even with permissive thresholds
  const empty = compareRgbaBuffers(new Uint8ClampedArray(0), new Uint8ClampedArray(0), 16);
  assert.equal(empty.total, 0);
  assert.equal(evaluateDiffThresholds({ ...empty, threshold: 1, maxMean: 255 }).pass, false);

  // 6. CI summary fails on uncaught page errors when ci=true
  const ciRep = summarizeVisualRegressRun({
    threshold: 0.01,
    pixelTol: 16,
    maxMean: 3,
    ci: true,
    preset: 'winter',
    shotReports: [{ name: 'winter_coast', status: 'ok', season: 'Winter', climate: 'temperate', day: 0.4 }],
    pageErrors: ['Uncaught ReferenceError: boom'],
  });
  assert.equal(ciRep.pass, false);
  assert.equal(ciRep.exitCode, 1);
  assert.equal(ciRep.preset, 'winter');

  // 7. Key=value shot modifiers and preset resolution
  const mod = parseShots('w:116,126,1.2,0.4,0,season=Winter,climate=nordic,snow=0.6,winter=1');
  assert.equal(mod.length, 1);
  assert.equal(mod[0].season, 'Winter');
  assert.equal(mod[0].climate, 'nordic');
  assert.deepEqual(mod[0].wx, { snow: 0.6, winter: 1 });

  // 8. Multi-preset union deduplicates and rejects unknown presets
  const combo = resolvePresetShots('winter,autumn,winter');
  assert.equal(combo.length, 7);
  const allShots = resolvePresetShots('all');
  assert.ok(allShots.length >= 22);
  const badPreset = parseVisualRegressArgs(['--preset=mars']);
  assert.equal(badPreset.ok, false);
  assert.equal(badPreset.exitCode, 2);

  console.log('visual-regress self-test passed (8 cases)');
}

async function runCli() {
  const parsed = parseVisualRegressArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(parsed.error);
    process.exit(parsed.exitCode);
  }
  if (parsed.selfTest) {
    runSelfTest();
    process.exit(0);
  }

  const { ci, update, serve, noBuild, jsonOut, explicitUrl, threshold, pixelTol, maxMean, refDir, outDir, only, preset } =
    parsed.config;
  const baseShots = process.env.SHOTS ? parseShots(process.env.SHOTS) : resolvePresetShots(preset);
  const shots = baseShots.filter((s) => !only || only.has(s.name));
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
        shotReports.push({ name: s.name, status: ok ? 'updated' : 'capture_failed', season: s.season ?? 'Spring', climate: s.climate ?? 'temperate', day: s.day, triangles: st?.triangles ?? null, calls: st?.calls ?? null });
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
        season: s.season ?? 'Spring',
        climate: s.climate ?? 'temperate',
        day: s.day,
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

  const pageErrors = cap?.errors ?? [];
  const report = summarizeVisualRegressRun({ threshold, pixelTol, maxMean, ci, preset, shotReports, pageErrors });

  if (jsonOut) {
    fs.mkdirSync(path.dirname(path.resolve(ROOT, jsonOut)), { recursive: true });
    fs.writeFileSync(path.resolve(ROOT, jsonOut), JSON.stringify(report, null, 2));
  }

  for (const [n, msg] of rows) console.log(`${n.padEnd(10)} ${msg}`);
  if (pageErrors.length) console.log('PAGE ERRORS:\n' + pageErrors.slice(0, 20).join('\n'));
  await cap?.close();
  if (update) {
    console.log(report.failures ? `${report.failures} reference(s) failed` : `${shots.length} reference(s) updated in ${refDir}`);
  } else {
    console.log(
      report.pass
        ? `visual regression: all ${shots.length} shot(s) within threshold`
        : `visual regression: ${report.shotFailures}/${shots.length} shot(s) failed` +
            (ci && report.pageErrorCount ? ` (+ ${report.pageErrorCount} page error(s))` : '')
    );
  }
  process.exit(report.exitCode);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  await runCli();
}
