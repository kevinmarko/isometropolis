// Contact sheets of EVERY building design, drawn by the game's own renderer (materials, lights, shadows, post-FX,
// iso camera, near LOD) on flat ground, one labelled cell per design. For art review and before/after comparisons.
//
//   PLAYWRIGHT_PATH=/path/to/node_modules/playwright node tools/designSheet.mjs [options]
//
//   --files a,b      only designs from these source files (e.g. homeVariants,shopVariants,world/nycBuildings)
//   --filter t,u     only designs whose id, label or structure contains one of these (or /regex/ on the id)
//   --night          night view (default: day)
//   --winter         snowy Winter (default: Summer)
//   --rot 0..3       camera rotation (default 0)
//   --size WxH       force this footprint on every selected design (e.g. 2x2)
//   --compare dir    before | after sheets against an earlier run's folder (its index.json and images); also lists
//                    which designs changed shape or colour, so you can re-run with just those in --filter
//   --cols n         cells per row (default 5; 3 with --compare)
//   --rows n         rows per sheet (default 4)
//   --cell WxH       cell size in pixels (default 384x340)
//   --out dir        output folder (default captures/design-sheets/<timestamp>-<pid>, git-ignored)
//   --list           print the matching designs and exit
//
// Output: <out>/<source file>_NN.png, and <out>/index.json (design id -> source file, sheet, cell, near/far triangles).
//
// It builds its own small page (tools/designSheet/) into a per-run temp folder and serves it with vite preview on a
// free port, like tools/artReview.mjs; no dev server, and any number of runs can go side by side.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import { loadPlaywright } from './captureLib.mjs';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(TOOLS, '..');
const PAGE = path.join(TOOLS, 'designSheet');
const BUILDINGS = path.join(ROOT, 'src/render3d/buildings');

const args = process.argv.slice(2);
const opt = (n, d = null) => {
  const i = args.indexOf(`--${n}`);
  if (i < 0) return d;
  if (i + 1 >= args.length || args[i + 1].startsWith('--')) throw new Error(`--${n} needs a value`);
  return args[i + 1];
};
const KNOWN = ['files', 'filter', 'night', 'winter', 'rot', 'size', 'compare', 'cols', 'rows', 'cell', 'out', 'list', 'help'];
for (const a of args) {
  if (a.startsWith('--') && !KNOWN.includes(a.slice(2))) throw new Error(`unknown option ${a} (see --help)`);
}
if (args.includes('--help')) {
  const src = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
  console.log(src.split('\nimport ')[0].replace(/^\/\/ ?/gm, ''));
  process.exit(0);
}
const list = (v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);
const dims = (v) => {
  const m = /^(\d+)x(\d+)$/.exec(v);
  if (!m) throw new Error(`expected WxH, got ${v}`);
  return { w: Number(m[1]), h: Number(m[2]) };
};
const FILES = list(opt('files')).map((f) => f.replace(/\.ts$/, ''));
const FILTER = list(opt('filter'));
const NIGHT = args.includes('--night');
const SEASON = args.includes('--winter') ? 'Winter' : 'Summer';
const ROT = Number(opt('rot', '0'));
const SIZE = opt('size') ? dims(opt('size')) : null;
const COMPARE = opt('compare') ? path.resolve(ROOT, opt('compare')) : null;
const COLS = Number(opt('cols', COMPARE ? '3' : '5'));
const ROWS = Number(opt('rows', '4'));
const CELL = dims(opt('cell', '384x340'));
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const OUT = path.resolve(ROOT, opt('out', `captures/design-sheets/${stamp}-${process.pid}`));

/**
 * Appends to every building module a registration of its functions -> (name, source file), and has every top-level
 * function note that it ran (so a full run can report builders no design reaches). Works on the transpiled code.
 */
const registerBuilders = () => ({
  name: 'design-sheet-register',
  transform(code, id) {
    const file = id.split('?')[0];
    const inBuildings = file.startsWith(BUILDINGS + path.sep);
    if (!inBuildings && file !== path.join(ROOT, 'src/render3d/buildings3d.ts')) return null;
    const rel = inBuildings ? path.relative(BUILDINGS, file) : 'buildings3d.ts';
    const names = [
      ...code.matchAll(/^(?:export )?(?:async )?function (\w+)/gm),
      ...code.matchAll(/^(?:export )?const (build\w+)\b/gm),
    ].map((m) => m[1]);
    if (!names.length) return null;
    const noted = code.replace(
      /^((?:export )?(?:async )?function (build[A-Z]\w*)\(.*\) \{)$/gm,
      (_, head, name) => `${head} (globalThis.__dsRan ||= new Set()).add(${JSON.stringify(`${rel}:${name}`)});`,
    );
    const lines = [...new Set(names)].map((n) => `globalThis.__dsFns.set(${n}, [${JSON.stringify(n)}, ${JSON.stringify(rel)}]);`);
    return { code: `${noted}\n;globalThis.__dsFns ??= new Map();\n${lines.join('\n')}\n`, map: null };
  },
});

const freePort = () =>
  new Promise((res, rej) => {
    const srv = net.createServer();
    srv.once('error', rej);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => res(port));
    });
  });

function selected(d) {
  if (FILES.length) {
    const file = d.file.replace(/\.ts$/, '');
    if (!FILES.some((f) => file === f || path.basename(file) === f || file.startsWith(`${f}/`))) return false;
  }
  if (FILTER.length) {
    return FILTER.some((f) => {
      const re = /^\/(.*)\/$/.exec(f);
      if (re) return new RegExp(re[1], 'i').test(d.id);
      const q = f.toLowerCase();
      return [d.id, d.label, d.structure].some((s) => s.toLowerCase().includes(q));
    });
  }
  return true;
}

/** Which source the sheets show: the commit, and any uncommitted files under src/. */
function sourceState() {
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
  try {
    return { commit: git('rev-parse', '--short', 'HEAD'), uncommittedSrc: git('status', '--porcelain', '--', 'src').split('\n').filter(Boolean) };
  } catch {
    return { commit: null, uncommittedSrc: [] };
  }
}

const t0 = Date.now();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iso-designs-'));
let server = null;
let browser = null;
try {
  const outDir = path.join(tmp, 'dist');
  console.log('building the renderer page...');
  const viteConfig = { root: PAGE, configFile: false, base: './', logLevel: 'error', cacheDir: path.join(tmp, 'vite-cache') };
  await build({ ...viteConfig, plugins: [registerBuilders()], build: { outDir, emptyOutDir: true, target: 'esnext', minify: false, modulePreload: false, chunkSizeWarningLimit: 1e6 } });
  const port = await freePort();
  server = await preview({ ...viteConfig, build: { outDir }, preview: { host: '127.0.0.1', port, strictPort: true } });
  const url = `http://127.0.0.1:${port}/`;

  const { chromium, launchOptions } = loadPlaywright();
  browser = await chromium.launch(launchOptions);
  const page = await browser.newPage({ viewport: { width: 768, height: 680 }, deviceScaleFactor: 1 });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') pageErrors.push(m.text());
  });
  // which builders no design ever ran is only meaningful when every design is drawn
  const fullRun = !FILES.length && !FILTER.length;
  await page.goto(url, { waitUntil: 'load', timeout: 300000 });
  await page.waitForFunction(() => !!window.__ds, null, { timeout: 300000 });

  console.log('listing designs...');
  const all = await page.evaluate((s) => window.__ds.list(s), SEASON);
  const chosen = all.filter(selected);
  console.log(`${chosen.length} of ${all.length} designs selected (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  if (!chosen.length) {
    const files = [...new Set(all.map((d) => d.file))].sort();
    throw new Error(`nothing matches. Source files with designs: ${files.join(', ')}`);
  }
  if (args.includes('--list')) {
    for (const d of chosen) console.log(`${d.id.padEnd(34)} ${d.file.padEnd(40)} ${d.structure} ${d.footprint} e${d.era}  ${d.label}`);
  } else {
    fs.mkdirSync(OUT, { recursive: true });
    let baseline = null;
    if (COMPARE) {
      baseline = JSON.parse(fs.readFileSync(path.join(COMPARE, 'index.json'), 'utf8'));
      if (baseline.night !== NIGHT || baseline.rot !== ROT || (baseline.season ?? 'Summer') !== SEASON) {
        console.warn(`warning: the baseline is ${baseline.night ? 'night' : 'day'}, ${baseline.season ?? 'Summer'}, rot ${baseline.rot}; this run differs`);
      }
    }

    // one group of sheets per source file, so a reviewer can be given whole files
    const byFile = new Map();
    for (const d of chosen) {
      if (!byFile.has(d.file)) byFile.set(d.file, []);
      byFile.get(d.file).push(d);
    }
    const sheets = [];
    for (const file of [...byFile.keys()].sort()) {
      const designs = byFile.get(file).sort((a, b) => a.structure.localeCompare(b.structure) || a.id.localeCompare(b.id, 'en', { numeric: true }));
      const per = COLS * ROWS;
      for (let i = 0; i < designs.length; i += per) {
        const name = `${file.replace(/\.ts$/, '').replace(/[/\\]/g, '_')}_${String(i / per + 1).padStart(2, '0')}${NIGHT ? '_night' : ''}${SEASON === 'Winter' ? '_winter' : ''}.png`;
        sheets.push({ name, file, designs: designs.slice(i, i + per), page: i / per + 1, pages: Math.ceil(designs.length / per) });
      }
    }

    // a design the baseline drew under another id (it looked identical there) still has a "before" picture
    const earlier = new Map();
    if (baseline) {
      for (const [id, d] of Object.entries(baseline.designs)) {
        for (const a of d.aliases ?? []) earlier.set(a, d);
        earlier.set(id, d);
      }
    }
    const changed = [];
    const index = {
      generated: new Date().toISOString(), ...sourceState(), night: NIGHT, season: SEASON, rot: ROT, cell: CELL, totalDesigns: all.length, designs: {}, sheets: [], errors: [],
    };
    const loaded = new Set();
    let done = 0;
    for (const s of sheets) {
      let before = null;
      if (baseline) {
        before = {};
        for (const d of s.designs) {
          const b = earlier.get(d.id);
          if (!b) continue;
          before[d.id] = { sheet: b.sheet, ...b.cell, near: b.trisNear, far: b.trisFar };
          if (!loaded.has(b.sheet)) {
            const data = `data:image/png;base64,${fs.readFileSync(path.join(COMPARE, b.sheet)).toString('base64')}`;
            await page.evaluate(([k, u]) => window.__ds.loadImage(k, u), [b.sheet, data]);
            loaded.add(b.sheet);
          }
        }
      }
      const result = await page.evaluate((o) => window.__ds.renderSheet(o), {
        ids: s.designs.map((d) => d.id), cols: COLS, cellW: CELL.w, cellH: CELL.h, night: NIGHT, season: SEASON, rot: ROT, size: SIZE, before,
        title: `${s.file}  (${s.page}/${s.pages})  ${NIGHT ? 'night' : 'day'}${SEASON === 'Winter' ? ' winter' : ''}`,
      });
      fs.writeFileSync(path.join(OUT, s.name), Buffer.from(result.png, 'base64'));
      index.sheets.push(s.name);
      index.errors.push(...result.errors);
      for (const d of s.designs) {
        const c = result.cells[d.id];
        const { id, ...meta } = d;
        index.designs[id] = { ...meta, sheet: s.name, cell: { x: c.x, y: c.y, w: c.w, h: c.h }, trisNear: c.near, trisFar: c.far, hash: c.hash };
        if (baseline && earlier.get(id)?.hash !== c.hash) changed.push(id);
        if (SIZE) index.designs[id].footprint = `${SIZE.w}x${SIZE.h}`;
      }
      done += s.designs.length;
      console.log(`${String(done).padStart(5)}/${chosen.length}  ${s.name}`);
    }

    if (baseline) {
      index.changed = changed;
      console.log(`${changed.length} of ${chosen.length} designs differ from the baseline${changed.length ? `: ${changed.join(', ')}` : ''}`);
      const gone = Object.keys(baseline.designs).filter((id) => !all.some((d) => d.id === id));
      if (gone.length) console.log(`in the baseline but no longer drawn: ${gone.join(', ')}`);
    }

    if (fullRun) {
      index.buildersNeverRun = await page.evaluate(() => window.__ds.neverRan());
      if (index.buildersNeverRun.length) console.log(`builder functions no design ran: ${index.buildersNeverRun.join(', ')}`);
    }
    index.pageMessages = [...new Set(pageErrors)].slice(0, 40);
    index.seconds = Math.round((Date.now() - t0) / 1000);
    fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, null, 1));
    if (index.errors.length) console.log(`designs with errors (${index.errors.length}):\n  ${index.errors.slice(0, 10).join('\n  ')}`);
    console.log(`\n${index.sheets.length} sheets + index.json in ${path.relative(ROOT, OUT)}/ (${index.seconds} s)`);
  }
  if (pageErrors.length) console.log(`page messages:\n  ${[...new Set(pageErrors)].slice(0, 10).join('\n  ')}`);
} finally {
  await browser?.close();
  await new Promise((r) => (server ? server.httpServer.close(() => r()) : r()));
  fs.rmSync(tmp, { recursive: true, force: true });
}
