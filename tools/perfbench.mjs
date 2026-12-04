// Frame-time benchmark for the 3D renderer. Meant to be run on a machine with a REAL GPU (e.g. a Mac).
//
// Usage:  npm run build && npm run perf:bench -- [options]
//   --url <url>      Benchmark an already running server (must be localhost/127.0.0.1: __isoDebug only exists there).
//                    Default: start `vite preview` on the built dist/ (port 4173).
//   --shots <spec>   Bookmarks "name:x,y,zoom,day;..." (default: the canonical six; a bare list of names such as
//                    "closeup,wide" selects from the defaults).
//   --frames <n>     Measured frames per run (default 300). Warm-up is --warmup frames (default 60).
//   --tier <t>       Quality tier low|medium|high (via __isoDebug.setQuality3D; default: whatever the page starts with).
//   --no-ab          Only measure the default (all optimisations on); skip the all-off baseline.
//   --headed / --headless   Default: headed on macOS (headless may fall back to software GL), headless elsewhere.
//   --dpr <n>        deviceScaleFactor (default 2 on macOS, 1 elsewhere). --width/--height: viewport (1440x900).
//   --day-speed <d>  Day-cycle speed in day-fractions per second for the "cycle" scenario (default 0.014).
//   --out <dir>      Output dir (default captures/perfbench, git-ignored).
//   --chrome / --no-chrome  Force / forbid the installed Google Chrome channel (default: use it on macOS if present).
//
// Playwright is resolved like tools/captureLib.mjs (PLAYWRIGHT_PATH, else `playwright` from node_modules).
//
// VSYNC: requestAnimationFrame is capped at the display rate (60/120 Hz) and hides headroom, so this tool launches
// Chrome with `--disable-gpu-vsync --disable-frame-rate-limit` by default (use --vsync to keep it). If rAF deltas still
// pin to 16.7/8.3 ms in your browser, start Chrome yourself with the same two flags, or read the CPU/GPU ms columns:
// those are independent of vsync. GPU ms comes from EXT_disjoint_timer_query_webgl2 around the whole Renderer3D.render
// (shadow pass + composer); it is "n/a" when the extension is unavailable (Safari, some Chrome builds/GPUs).
//
// A SwiftShader / llvmpipe / software renderer is detected from WEBGL_debug_renderer_info and flagged as NOT meaningful.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from './captureLib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_SHOTS =
  'closeup:118,125,2.6,0.40;downtown:120,120,1.65,0.38;coast:116,126,1.2,0.38;night:116,124,1.5,0.92;wide:128,124,0.55,0.38;wide04:128,124,0.40,0.38';

// ---------- args ----------
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 && i + 1 < argv.length && !argv[i + 1].startsWith('--') ? argv[i + 1] : d;
};
const isMac = process.platform === 'darwin';
const FRAMES = Number(opt('frames', 300));
const WARMUP = Number(opt('warmup', 60));
const TIER = opt('tier', null);
const NO_AB = flag('no-ab');
const DPR = Number(opt('dpr', isMac ? 2 : 1));
const VIEW = { width: Number(opt('width', 1440)), height: Number(opt('height', 900)) };
const DAY_SPEED = Number(opt('day-speed', 0.014));
const OUT = path.resolve(ROOT, opt('out', 'captures/perfbench'));
const HEADLESS = flag('headless') ? true : flag('headed') ? false : !isMac;
const PORT = Number(opt('port', 4173));
const ROAD_LATENCY = flag('road-latency');

function parseShots(spec) {
  const all = DEFAULT_SHOTS.split(';').map((s) => {
    const [name, rest] = s.split(':');
    const [x, y, zoom, day] = rest.split(',').map(Number);
    return { name, x, y, zoom, day };
  });
  if (!spec) return all;
  if (!spec.includes(':')) {
    const want = spec.split(/[,;]/).filter(Boolean);
    const picked = all.filter((s) => want.includes(s.name));
    if (!picked.length) throw new Error(`no default bookmark matches --shots ${spec}`);
    return picked;
  }
  return spec.split(';').filter(Boolean).map((s) => {
    const [name, rest] = s.split(':');
    const [x, y, zoom, day] = rest.split(',').map(Number);
    return { name, x, y, zoom, day: Number.isFinite(day) ? day : 0.4 };
  });
}

// ---------- server ----------
function portOpen(port) {
  return new Promise((res) => {
    const s = net.connect(port, '127.0.0.1');
    s.on('connect', () => (s.destroy(), res(true)));
    s.on('error', () => res(false));
  });
}
async function startPreview() {
  if (!fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) throw new Error('dist/ not found: run `npm run build` first (or pass --url).');
  if (await portOpen(PORT)) throw new Error(`port ${PORT} is already in use: pass --port <free port> or --url http://127.0.0.1:${PORT}/`);
  const bin = path.join(ROOT, 'node_modules', '.bin', 'vite');
  const child = spawn(bin, ['preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const t0 = Date.now();
  while (!(await portOpen(PORT))) {
    if (child.exitCode !== null) throw new Error('vite preview exited:\n' + log);
    if (Date.now() - t0 > 30000) throw new Error('vite preview did not start:\n' + log);
    await new Promise((r) => setTimeout(r, 200));
  }
  return { url: `http://127.0.0.1:${PORT}/`, stop: () => child.kill() };
}

// ---------- browser ----------
async function launch() {
  const { chromium } = loadPlaywright();
  const common = ['--ignore-gpu-blocklist', '--enable-gpu-rasterization'];
  if (!flag('vsync')) common.push('--disable-gpu-vsync', '--disable-frame-rate-limit');
  const tryChrome = flag('chrome') || (isMac && !flag('no-chrome'));
  const gpuArgs = isMac ? ['--use-gl=angle', '--use-angle=metal', '--enable-gpu'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  if (tryChrome) {
    try {
      const b = await chromium.launch({ channel: 'chrome', headless: HEADLESS, args: [...common, ...gpuArgs] });
      return { browser: b, via: 'Google Chrome (channel chrome)' };
    } catch (e) {
      console.warn(`[perfbench] installed Chrome unavailable (${String(e.message).split('\n')[0]}); falling back to bundled Chromium`);
    }
  }
  const b = await chromium.launch({ headless: HEADLESS, args: [...common, ...gpuArgs] });
  return { browser: b, via: 'bundled Chromium' };
}

// ---------- in-page code ----------
// Installed once: wraps Renderer3D.render to record per-frame CPU ms, triangles, calls, shadow refresh flag and,
// when available, GPU ms via EXT_disjoint_timer_query_webgl2 (queries resolve a few frames later; see `collect`).
const INSTALL = () => {
  const d = window.__isoDebug;
  const r = d.r3d();
  const gl = r.renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const glRenderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  const glVendor = dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const P = (window.__pb = { rec: [], pending: [], recording: false, shadowThis: false, shadowTotal: 0, disjoint: 0, ext: !!ext, gl, extObj: ext });
  const sm = r.renderer.shadowMap;
  let nu = false;
  Object.defineProperty(sm, 'needsUpdate', {
    get: () => nu,
    set: (v) => {
      if (v) {
        P.shadowThis = true;
        P.shadowTotal++;
      }
      nu = v;
    },
  });
  const orig = r.render.bind(r);
  r.render = (...a) => {
    P.shadowThis = false;
    let q = null;
    if (ext && P.recording && P.pending.length < 64) {
      q = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    }
    const st0 = r.getCullStats().shadowRefreshes;
    orig(...a);
    if (q) gl.endQuery(ext.TIME_ELAPSED_EXT);
    if (!P.recording) return;
    const info = r.renderer.info.render;
    // Static shadow-map refreshes come from the renderer's own counter: `shadowMap.needsUpdate` is also set every
    // frame for the moving-caster map (`__perfAB.dynShadow`, near zoom), which is reported separately as `dyn`.
    const cs = r.getCullStats();
    const rec = { cpu: r.lastFrameMs, tris: info.triangles, calls: info.calls, shadow: cs.shadowRefreshes !== st0, dyn: !!cs.dynShadow, gpu: null };
    P.rec.push(rec);
    if (q) P.pending.push({ q, rec });
  };
  return { glRenderer: String(glRenderer), glVendor: String(glVendor), timerQuery: !!ext, webgl2: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext };
};

async function evalBuildAll(page) {
  return page.evaluate(() => {
    const d = window.__isoDebug;
    const r = d.r3d();
    const st = d.getState();
    const t0 = performance.now();
    let it = 0;
    while (!(r.chunks.every((c) => c.built) && !r.pendingJob && r.dirtyQueue.length === 0) && it++ < 100000) {
      r.syncChunks(st, 'Summer', performance.now() / 1000, { x: 128, y: 0, z: 128 });
    }
    r.forceShadowNext = true;
    return { ms: performance.now() - t0, ok: it < 100000 };
  });
}

/** Measure `frames` rAF ticks (after `warmup`). cycle=true advances the day clock at daySpeed per second. */
async function measure(page, { frames, warmup, cycle, daySpeed }) {
  return page.evaluate(
    async ({ frames, warmup, cycle, daySpeed }) => {
      const P = window.__pb;
      const d = window.__isoDebug;
      const st = d.getState();
      const raf = () => new Promise((k) => requestAnimationFrame(k));
      const collect = () => {
        if (!P.ext) return;
        const gl = P.gl;
        const disj = gl.getParameter(P.extObj.GPU_DISJOINT_EXT);
        while (P.pending.length) {
          const { q, rec } = P.pending[0];
          if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
          P.pending.shift();
          if (disj) P.disjoint++;
          else rec.gpu = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
          gl.deleteQuery(q);
        }
      };
      let last = performance.now();
      const step = () => {
        const now = performance.now();
        if (cycle) st.dayTime = (((st.dayTime + (Math.min(now - last, 50) / 1000) * daySpeed) % 1) + 1) % 1;
        const dt = now - last;
        last = now;
        // (day advance above uses dt capped at 50 ms so a slow/software renderer does not jump the sun every frame)
        return dt;
      };
      for (let i = 0; i < warmup; i++) {
        await raf();
        step();
      }
      P.rec = [];
      P.pending = [];
      P.disjoint = 0;
      P.recording = true;
      const deltas = [];
      const t0 = performance.now();
      while (deltas.length < frames) {
        await raf();
        deltas.push(step());
        collect();
      }
      const wall = performance.now() - t0;
      P.recording = false;
      // let in-flight GPU queries land
      for (let i = 0; i < 12 && P.pending.length; i++) {
        await raf();
        collect();
      }
      const rec = P.rec.slice(-frames);
      return { deltas, wall, rec, disjoint: P.disjoint, unresolved: P.pending.length };
    },
    { frames, warmup, cycle, daySpeed },
  );
}

// ---------- stats ----------
const sorted = (a) => a.filter((v) => Number.isFinite(v)).sort((x, y) => x - y);
const q = (a, p) => {
  const s = sorted(a);
  if (!s.length) return null;
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
};
const med = (a) => q(a, 0.5);

function summarize(run) {
  const gpu = run.rec.map((r) => r.gpu).filter((v) => v !== null);
  return {
    frames: run.deltas.length,
    fps: (run.deltas.length / run.wall) * 1000,
    frameMedian: med(run.deltas),
    frameP95: q(run.deltas, 0.95),
    cpuMedian: med(run.rec.map((r) => r.cpu)),
    cpuP95: q(run.rec.map((r) => r.cpu), 0.95),
    gpuMedian: gpu.length ? med(gpu) : null,
    gpuP95: gpu.length ? q(gpu, 0.95) : null,
    gpuSamples: gpu.length,
    triangles: med(run.rec.map((r) => r.tris)),
    calls: med(run.rec.map((r) => r.calls)),
    shadowRefreshes: run.rec.filter((r) => r.shadow).length,
    dynFrames: run.rec.filter((r) => r.dyn).length,
    renderCalls: run.rec.length,
    disjoint: run.disjoint,
  };
}

// ---------- main ----------
const shots = parseShots(opt('shots', null));
const server = opt('url', null) ? null : await startPreview();
const url = opt('url', null) || server.url;
const host = new URL(url).hostname;
if (host !== 'localhost' && host !== '127.0.0.1') console.warn('[perfbench] WARNING: window.__isoDebug is only exposed on localhost/127.0.0.1; this URL will likely fail.');
fs.mkdirSync(OUT, { recursive: true });

const { browser, via } = await launch();
let exitCode = 0;
try {
  const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: DPR });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => !!window.__isoDebug, null, { timeout: 180000 });
  await page.evaluate(() => {
    window.__wx = { season: 'Summer', rain: 0, snow: 0, fog: 0, wet: 0, winter: 0, cloud: 0 };
    const d = window.__isoDebug;
    d.setRenderer3D(true);
    d.loadShowcase();
    d.shotMode(true);
  });
  if (TIER) await page.evaluate((t) => window.__isoDebug.setQuality3D(t), TIER);
  await page.waitForFunction(() => !!window.__isoDebug.r3d(), null, { timeout: 60000 });
  const gpuInfo = await page.evaluate(INSTALL);
  const software = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpuInfo.glRenderer);

  console.log(`[perfbench] browser: ${via}${HEADLESS ? ' (headless)' : ' (headed)'}  viewport ${VIEW.width}x${VIEW.height} @${DPR}x  tier: ${TIER || 'page default'}`);
  console.log(`[perfbench] GL renderer: ${gpuInfo.glRenderer}  (vendor: ${gpuInfo.glVendor}, webgl2: ${gpuInfo.webgl2})`);
  console.log(`[perfbench] GPU timer query (EXT_disjoint_timer_query_webgl2): ${gpuInfo.timerQuery ? 'available' : 'NOT available, GPU ms will be n/a'}`);
  if (software) {
    console.warn('\n*** WARNING: software GL renderer detected (SwiftShader/llvmpipe). Frame/CPU/GPU times are NOT meaningful. ***');
    console.warn('*** Only triangle/draw-call counts and shadow-refresh counts are valid. Run on a machine with a real GPU.     ***\n');
  }

  // Every switch in src/render3d/perf/perfFlags.ts (keep in sync when one is added).
  const OFF = { farTrees: false, farThin: false, farBlobs: false, farWater: false, farTerrainMerge: false, farStrataBands: false, terrainLod: false, tightCull: false, shadowFit: false, shadowRes: false, shadowSun: false, dynShadow: false };
  if (ROAD_LATENCY) {
    await page.evaluate(() => {
      const d = window.__isoDebug;
      d.ux?.endTour?.();
      d.shotMode(false);
    });
    await evalBuildAll(page);
    const measureDrag = async (label, start, end, curve) => {
      await page.evaluate(({ start, end, curve }) => {
        const d = window.__isoDebug;
        d.freezeTime(30);
        const st = d.getState();
        st.infiniteMana = true;
        for (let y = Math.min(start.y, end.y) - 2; y <= Math.max(start.y, end.y) + 2; y++) {
          for (let x = Math.min(start.x, end.x) - 2; x <= Math.max(start.x, end.x) + 2; x++) {
            const t = st.tiles[y]?.[x];
            if (!t) continue;
            t.elevation = 1;
            t.terrain = 'grass';
            t.structure = 'none';
            t.zone = 'none';
            t.ownerCivId = st.chosenCivId;
            st.markTileDirty(x, y);
          }
        }
        d.focusTile(Math.round((start.x + end.x) / 2), Math.round((start.y + end.y) / 2), 1.5);
        const btn = document.querySelector('button[data-tool="civ_road"]');
        btn?.click();
        const curveBtn = document.querySelector('[data-drag-mode="curve"], #btn-road-curve-mode, button[data-road-mode="curve"]');
        if (curveBtn) {
          const pressed = curveBtn.getAttribute('aria-pressed') === 'true' || curveBtn.classList.contains('active');
          if (Boolean(curve) !== pressed) curveBtn.click();
        }
      }, { start, end, curve });
      await evalBuildAll(page);
      const pts = await page.evaluate(({ start, end }) => {
        const d = window.__isoDebug;
        const tiles = d.getState().tiles;
        const maxIdx = tiles.length - 1;
        const cam = d.cam;
        const rot = (((cam.rotation || 0) % 4) + 4) % 4;
        const canvas = document.getElementById('city-canvas');
        const rect = canvas.getBoundingClientRect();
        const proj = (tx, ty) => {
          const rx = rot === 1 ? maxIdx - ty : rot === 2 ? maxIdx - tx : rot === 3 ? ty : tx;
          const ry = rot === 1 ? tx : rot === 2 ? maxIdx - ty : rot === 3 ? maxIdx - tx : ty;
          const wx = (rx - ry) * 24;
          const wy = (rx + ry) * 12;
          const elev = tiles[ty]?.[tx]?.elevation ?? 1;
          const topX = (wx - cam.x) * cam.zoom + rect.width / 2;
          const topY = (wy - cam.y) * cam.zoom + rect.height / 2 - elev * 10 * cam.zoom;
          return { x: rect.left + topX, y: rect.top + topY + 12 * cam.zoom };
        };
        return { p0: proj(start.x, start.y), p1: proj(end.x, end.y) };
      }, { start, end });
      await page.mouse.move(pts.p0.x, pts.p0.y);
      await page.mouse.down();
      await page.mouse.move(pts.p1.x, pts.p1.y, { steps: 6 });
      await page.evaluate(() => {
        window.__pbMetricsPromise = new Promise((resolve) => {
          window.addEventListener('pointerup', () => {
            const t0 = performance.now();
            const d = window.__isoDebug;
            const r3d = d.r3d?.();
            let firstBuildMs = 0;
            const origRender = r3d && typeof r3d.render === 'function' ? r3d.render.bind(r3d) : null;
            if (r3d && origRender) {
              r3d.render = function (...args) {
                const res = origRender(...args);
                const st = d.stats3D();
                if ((st?.buildMs ?? 0) > 0 && firstBuildMs === 0) firstBuildMs = st.buildMs;
                return res;
              };
            }
            requestAnimationFrame(() => {
              const firstRafMs = performance.now() - t0;
              const firstStats = d.stats3D();
              const checkSettled = () => {
                if ((d.stats3D()?.pendingChunks ?? 0) > 0) {
                  requestAnimationFrame(checkSettled);
                } else {
                  if (r3d && origRender) r3d.render = origRender;
                  const st3 = d.stats3D();
                  resolve({
                    firstRafMs,
                    settledMs: performance.now() - t0,
                    pendingChunks: st3?.pendingChunks ?? 0,
                    buildMs: firstBuildMs || firstStats?.buildMs || st3?.buildMs || 0,
                  });
                }
              };
              checkSettled();
            });
          }, { once: true, capture: true });
        });
      });
      await page.mouse.up();
      const info = await page.evaluate(async (endCoord) => {
        const metrics = await window.__pbMetricsPromise;
        const placed = window.__isoDebug.getState().tiles[endCoord.y]?.[endCoord.x]?.structure === 'road';
        return { ...metrics, placed };
      }, end);
      console.log(`[perfbench road-latency] ${label}: firstRaf=${info.firstRafMs.toFixed(2)}ms settled=${info.settledMs.toFixed(2)}ms buildMs=${info.buildMs.toFixed(2)}ms pending=${info.pendingChunks} placed=${info.placed}`);
      return { label, ...info };
    };
    await measureDrag('straight_11', { x: 90, y: 85 }, { x: 100, y: 85 }, false);
    await measureDrag('curved_11', { x: 90, y: 82 }, { x: 100, y: 92 }, true);
    await browser.close().catch(() => {});
    server?.stop();
    process.exit(0);
  }
  const modes = NO_AB ? [['on', null]] : [['off', OFF], ['on', null]];
  const results = [];
  for (const s of shots) {
    await page.evaluate((s) => {
      const d = window.__isoDebug;
      d.focusTile(s.x, s.y, s.zoom);
      d.setDayTime(s.day);
      d.shotMode(true);
    }, s);
    for (const [label, ab] of modes) {
      await page.evaluate((ab) => {
        if (ab) window.__perfAB = ab;
        else delete window.__perfAB;
        window.__isoDebug.r3d().invalidateAll();
      }, ab);
      const built = await evalBuildAll(page);
      for (const scenario of ['static', 'cycle']) {
        await page.evaluate((day) => window.__isoDebug.setDayTime(day), s.day);
        await page.evaluate(() => (window.__isoDebug.r3d().forceShadowNext = true));
        const run = await measure(page, { frames: FRAMES, warmup: WARMUP, cycle: scenario === 'cycle', daySpeed: DAY_SPEED });
        const sum = summarize(run);
        results.push({ shot: s.name, mode: label, scenario, buildMs: built.ms, ...sum });
        console.log(
          `${s.name.padEnd(9)} ${label.padEnd(3)} ${scenario.padEnd(6)} frame ${sum.frameMedian.toFixed(2)}/${sum.frameP95.toFixed(2)} ms  cpu ${sum.cpuMedian.toFixed(2)}  gpu ${sum.gpuMedian === null ? 'n/a' : sum.gpuMedian.toFixed(2)}  tris ${Math.round(sum.triangles)}  calls ${sum.calls}  shadow ${sum.shadowRefreshes}/${sum.renderCalls}  dynMap ${sum.dynFrames}/${sum.renderCalls}`,
        );
      }
    }
  }
  await page.evaluate((day) => window.__isoDebug.setDayTime(day), shots[0].day);

  // ---------- report ----------
  const f = (v, d = 2) => (v === null || v === undefined ? 'n/a' : v.toFixed(d));
  const pct = (a, b) => (a === null || b === null || a === 0 ? '' : `${(((b - a) / a) * 100).toFixed(0)}%`);
  const lines = [];
  lines.push(`# perfbench ${new Date().toISOString()}`, '');
  lines.push(`- Browser: ${via}${HEADLESS ? ', headless' : ', headed'}; viewport ${VIEW.width}x${VIEW.height} @${DPR}x; tier ${TIER || 'default'}; ${FRAMES} frames (+${WARMUP} warm-up); vsync ${flag('vsync') ? 'on' : 'off'}`);
  lines.push(`- GL renderer: \`${gpuInfo.glRenderer}\`; GPU timer query: ${gpuInfo.timerQuery ? 'yes' : 'no'}`);
  if (software) lines.push('', '> **WARNING: software GL (SwiftShader/llvmpipe). Times are NOT meaningful; only triangles, calls and shadow refreshes are.**');
  lines.push('', 'Frame = rAF delta (median / p95). CPU = `Renderer3D.lastFrameMs`. GPU = timer query over the whole render (n/a if unsupported). Static shadow = frames that re-rendered the static sun map (renderer counter). Moving-caster map = frames with the per-frame vehicle/people shadow map live (`dynShadow`, near zoom). GPU ms is a relative measure: on Metal ANGLE the timer can span pipelined work, so compare off vs on rather than reading it as frame cost.', '');
  for (const scenario of ['static', 'cycle']) {
    lines.push(`## ${scenario === 'static' ? 'Static (frozen day)' : `Day cycle (${DAY_SPEED}/s, shadow refreshes)`}`, '');
    lines.push('| shot | mode | frame med | frame p95 | cpu med | gpu med | triangles | calls | static shadow/' + FRAMES + ' | moving-caster map/' + FRAMES + ' |');
    lines.push('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|');
    for (const s of shots) {
      const rs = results.filter((r) => r.shot === s.name && r.scenario === scenario);
      const off = rs.find((r) => r.mode === 'off');
      const on = rs.find((r) => r.mode === 'on');
      const row = (r) => `| ${s.name} | ${r.mode} | ${f(r.frameMedian)} | ${f(r.frameP95)} | ${f(r.cpuMedian)} | ${f(r.gpuMedian)} | ${Math.round(r.triangles)} | ${r.calls} | ${r.shadowRefreshes} | ${r.dynFrames} |`;
      if (off) lines.push(row(off));
      if (on) lines.push(row(on));
      if (off && on) lines.push(`| | **change** | ${pct(off.frameMedian, on.frameMedian)} | ${pct(off.frameP95, on.frameP95)} | ${pct(off.cpuMedian, on.cpuMedian)} | ${pct(off.gpuMedian, on.gpuMedian)} | ${pct(off.triangles, on.triangles)} | ${pct(off.calls, on.calls)} | ${off.shadowRefreshes}->${on.shadowRefreshes} | ${off.dynFrames}->${on.dynFrames} |`);
    }
    lines.push('');
  }
  if (errors.length) lines.push('Page errors:', ...errors.slice(0, 10).map((e) => `- ${e}`), '');
  const md = lines.join('\n');
  console.log('\n' + md);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const json = { when: new Date().toISOString(), url, browser: via, headless: HEADLESS, viewport: VIEW, dpr: DPR, tier: TIER, frames: FRAMES, warmup: WARMUP, daySpeed: DAY_SPEED, gl: gpuInfo, softwareRenderer: software, results, errors };
  fs.writeFileSync(path.join(OUT, `perfbench-${stamp}.json`), JSON.stringify(json, null, 1));
  fs.writeFileSync(path.join(OUT, `perfbench-${stamp}.md`), md);
  console.log(`[perfbench] wrote ${path.relative(ROOT, path.join(OUT, `perfbench-${stamp}.json`))} (+ .md)`);
} catch (e) {
  console.error('[perfbench] failed:', e);
  exitCode = 1;
} finally {
  await browser.close().catch(() => {});
  server?.stop();
}
process.exit(exitCode);
