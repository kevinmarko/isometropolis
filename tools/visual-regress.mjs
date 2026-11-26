// Visual regression check: capture the default bookmarks and diff them against reference PNGs.
//
//   node tools/visual-regress.mjs --update          # (re)write references in captures/reference/
//   node tools/visual-regress.mjs                   # compare; exit 1 if any shot differs too much
//
// Options:
//   --threshold=<f>   max fraction of changed pixels per shot (default 0.01 = 1%)
//   --pixel-tol=<n>   a pixel counts as changed when any RGB channel differs by more than n/255 (default 16)
//   --max-mean=<f>    max mean per-pixel difference (0..255) per shot (default 3); catches global lighting/grade
//                     shifts that move every pixel a little but few by more than pixel-tol
//
// Measured on SwiftShader (2026-11-25): an unchanged build gives 0.1-0.25% changed / mean 0.9-1.3; moving the
// coast shot's time of day 0.38 -> 0.30 gives 1.8% / mean 7.0 (fails both).
//   --shots=a,b       only these bookmark names (default: all; SHOTS env overrides the bookmark list itself)
//   --ref=<dir>       reference dir (default captures/reference)
//   --out=<dir>       where current shots + diff images go (default captures/visual-regress)
//
// Needs the dev server on http://127.0.0.1:5189/ (npm run dev). Not part of `npm test`: it needs a browser and is
// GPU-dependent. References are per machine (SwiftShader and Metal never match pixel for pixel), which is why
// captures/ is gitignored: run --update once on your machine from a known-good commit, then compare after changes.
// The animation clock is frozen (__isoDebug.freezeTime) so cars, people and water sit still between runs.
import fs from 'node:fs';
import path from 'node:path';
import { openCapture, parseShots } from './captureLib.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  })
);
const update = !!args.update;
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

const FROZEN_SEC = 1000;
const cap = await openCapture({ settleMs: 4500, freezeTime: FROZEN_SEC, clipToView: true });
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

let failures = 0;
const rows = [];
try {
  for (const s of shots) {
    const ref = path.join(refDir, `${s.name}.png`);
    if (update) {
      const ok = await cap.shoot(s, ref);
      console.log(ok ? `reference written: ${ref}` : `FAILED to capture ${s.name}`);
      if (!ok) failures++;
      continue;
    }
    const cur = path.join(outDir, `${s.name}.png`);
    if (!(await cap.shoot(s, cur))) {
      rows.push([s.name, 'CAPTURE FAILED']);
      failures++;
      continue;
    }
    if (!fs.existsSync(ref)) {
      rows.push([s.name, `NO REFERENCE (run with --update) ${ref}`]);
      failures++;
      continue;
    }
    const r = await diffPngs(ref, cur);
    if (r.sizeMismatch) {
      rows.push([s.name, `SIZE MISMATCH ref ${r.sizeMismatch[0]}x${r.sizeMismatch[1]} vs ${r.sizeMismatch[2]}x${r.sizeMismatch[3]}`]);
      failures++;
      continue;
    }
    const frac = r.changed / r.total;
    const pass = frac <= threshold && r.meanAbs <= maxMean;
    const diffFile = path.join(outDir, `${s.name}_diff.png`);
    fs.writeFileSync(diffFile, Buffer.from(r.diffPng, 'base64'));
    rows.push([s.name, `${pass ? 'ok  ' : 'FAIL'} ${(frac * 100).toFixed(3)}% changed (limit ${(threshold * 100).toFixed(2)}%), mean |d| ${r.meanAbs.toFixed(2)} (limit ${maxMean})  ${diffFile}`]);
    if (!pass) failures++;
  }
} catch (e) {
  if (!e?.fatal) throw e;
  console.error(`visual-regress: ${e.message}`);
  await cap.close();
  process.exit(2);
}

for (const [n, msg] of rows) console.log(`${n.padEnd(10)} ${msg}`);
if (cap.errors.length) console.log('PAGE ERRORS:\n' + cap.errors.slice(0, 20).join('\n'));
await cap.close();
if (update) console.log(failures ? `${failures} reference(s) failed` : `${shots.length} reference(s) updated in ${refDir}`);
else console.log(failures ? `visual regression: ${failures}/${shots.length} shot(s) failed` : `visual regression: all ${shots.length} shot(s) within threshold`);
process.exit(failures ? 1 : 0);
