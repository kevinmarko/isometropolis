// Shared headless-capture helpers for tools/capture.mjs and tools/visual-regress.mjs.
// The dev server must be running on http://127.0.0.1:5189/ (npm run dev).
import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire(import.meta.url);

export const BASE_URL = process.env.ISO_URL || 'http://127.0.0.1:5189/';
export const VIEWPORT = { width: 1440, height: 900 };

/** The bookmarks listed in docs/HANDOFF.md ("Visual capture"). Format: name:x,y,zoom,dayTime,rot[,key=val,...] */
export const DEFAULT_SHOTS =
  'coast:116,126,1.2,0.38,0;downtown:120,120,1.65,0.38,0;bridges:132,120,1.15,0.38,0;closeup:118,125,2.6,0.40,0;people:116,126,2.75,0.40,0;wide:128,124,0.55,0.38,0;night:116,124,1.5,0.92,0';

/** Multi-season, night, and climate visual regression presets (each shot explicitly resets season/climate/wx). */
export const VISUAL_PRESETS = {
  default: DEFAULT_SHOTS,
  winter:
    'winter_coast:116,126,1.2,0.40,0,season=Winter,climate=temperate,winter=1,snow=0.6,wet=0.2;' +
    'winter_downtown:120,120,1.65,0.40,0,season=Winter,climate=temperate,winter=1,snow=0.6,wet=0.2;' +
    'winter_wide:128,124,0.55,0.40,0,season=Winter,climate=temperate,winter=1,snow=0.6,wet=0.2;' +
    'winter_night:116,124,1.5,0.92,0,season=Winter,climate=temperate,winter=1,snow=0.6,wet=0.2',
  autumn:
    'autumn_coast:116,126,1.2,0.38,0,season=Autumn,climate=temperate;' +
    'autumn_downtown:120,120,1.65,0.68,0,season=Autumn,climate=temperate;' +
    'autumn_wide:128,124,0.55,0.38,0,season=Autumn,climate=temperate',
  night:
    'night_downtown:120,120,1.65,0.92,0,season=Summer,climate=temperate;' +
    'night_coast:116,126,1.2,0.92,0,season=Summer,climate=temperate;' +
    'night_bridges:132,120,1.15,0.88,0,season=Summer,climate=temperate;' +
    'night_wide:128,124,0.55,0.92,0,season=Summer,climate=temperate',
  climate:
    'climate_arid:120,120,1.3,0.40,0,season=Summer,climate=arid;' +
    'climate_tropical:116,126,1.2,0.38,0,season=Summer,climate=tropical,rain=0.35,wet=0.45;' +
    'climate_nordic:128,124,0.85,0.42,0,season=Winter,climate=nordic,winter=1,snow=0.5;' +
    'climate_mediterranean:120,120,1.2,0.42,0,season=Spring,climate=mediterranean',
};

const WX_NUMERIC_KEYS = new Set(['rain', 'snow', 'fog', 'wet', 'winter', 'cloud']);

export function parseShots(spec = process.env.SHOTS || DEFAULT_SHOTS) {
  return spec
    .split(';')
    .filter(Boolean)
    .map((s) => {
      const [name, rest] = s.split(':');
      const parts = rest.split(',');
      const [x, y, zoom, day, rot] = parts.slice(0, 5).map(Number);
      const shot = { name, x, y, zoom, day, rot: rot || 0 };
      let season;
      let climate;
      let wx = null;
      for (const kv of parts.slice(5)) {
        const eq = kv.indexOf('=');
        if (eq < 0) continue;
        const k = kv.slice(0, eq).trim();
        const v = kv.slice(eq + 1).trim();
        if (k === 'season' && v) season = v;
        else if (k === 'climate' && v) climate = v;
        else if (WX_NUMERIC_KEYS.has(k)) {
          const num = Number(v);
          if (Number.isFinite(num)) {
            wx = wx || {};
            wx[k] = num;
          }
        }
      }
      if (season) shot.season = season;
      if (climate) shot.climate = climate;
      if (wx) shot.wx = wx;
      return shot;
    });
}

/** Expand a comma-separated preset list (supports 'all' and deduplicates by shot name). */
export function resolvePresetShots(presetSpec = 'default') {
  const tokens = String(presetSpec || 'default')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const keys = tokens.includes('all')
    ? Object.keys(VISUAL_PRESETS)
    : tokens.length > 0
      ? tokens
      : ['default'];
  const seen = new Set();
  const out = [];
  for (const k of keys) {
    const spec = VISUAL_PRESETS[k];
    if (!spec) {
      throw new Error(`Unknown preset "${k}". Valid presets: ${Object.keys(VISUAL_PRESETS).join(', ')}, all`);
    }
    for (const s of parseShots(spec)) {
      if (seen.has(s.name)) continue;
      seen.add(s.name);
      out.push(s);
    }
  }
  return out;
}

/**
 * Playwright + GPU flags. Prefers the lead's macOS setup (Chrome + Metal ANGLE via PLAYWRIGHT_PATH or the old
 * npx cache path); otherwise uses whatever `require('playwright')` resolves with its bundled Chromium and
 * SwiftShader, which is what Linux CI / cloud sessions have.
 */
export function loadPlaywright() {
  const macPath = '/Users/kevinlee/.npm/_npx/e41f203b7505f1fb/node_modules/playwright';
  const explicit = process.env.PLAYWRIGHT_PATH;
  const candidates = [explicit, fs.existsSync(macPath) ? macPath : null, 'playwright'].filter(Boolean);
  for (const c of candidates) {
    try {
      const pw = require(c);
      const isMac = process.platform === 'darwin';
      return {
        chromium: pw.chromium,
        launchOptions: isMac
          ? { channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }
          : { headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
      };
    } catch {
      // try the next candidate
    }
  }
  throw new Error('playwright not found: set PLAYWRIGHT_PATH or install it (npm i -D playwright)');
}

/**
 * Open the game and return `shoot(shot, file)` that frames a bookmark and writes a PNG.
 * `freezeTime` pins the animation clock (cars, people, water) so repeated captures match; capture.mjs leaves it
 * off to keep its art-review output identical to before. `clipToView` crops shots to the 3D canvas. `dpr` is the page's deviceScaleFactor (the game caps its
 * own pixel ratio at 2; PNGs come out VIEWPORT x dpr). `url` overrides
 * BASE_URL (tools/artReview.mjs serves base and head builds on their own ports).
 */
export async function openCapture({ settleMs = 3500, freezeTime = null, clipToView = false, url = BASE_URL, dpr = 1 } = {}) {
  const { chromium, launchOptions } = loadPlaywright();
  const browser = await chromium.launch(launchOptions);
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: dpr });
  // Software-rendered frames are slow, so the adaptive-resolution governor (postfx/adaptiveResolution.ts) would step
  // down mid-capture: pin the 3D resolution to the page's density (capped at 2 like the game). Older builds ignore it.
  await page.addInitScript((r) => {
    globalThis.__isoResForce = r;
  }, Math.min(2, Math.max(1, dpr)));
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180000 });

  // Concurrent edits trigger Vite full reloads that reset the camera; re-init and retry when that happens.
  async function ensureInit() {
    await page.waitForFunction(() => !!window.__isoDebug, null, { timeout: 180000 });
    const ok = await page.evaluate(() => window.__capInit === true).catch(() => false);
    if (ok) return;
    const frozen = await page.evaluate((ft) => {
      const d = window.__isoDebug;
      d.setRenderer3D(true);
      d.loadShowcase();
      d.shotMode(true);
      const can = typeof d.freezeTime === 'function';
      if (ft !== null && can) d.freezeTime(ft);
      window.__capInit = true;
      return can;
    }, freezeTime);
    if (freezeTime !== null && !frozen) {
      // Builds older than __isoDebug.freezeTime animate cars, people and water during the capture; comparing such
      // shots fails at random. Refuse loudly instead of writing references that can never be matched.
      const err = new Error(
        'this build has no __isoDebug.freezeTime, so the animation clock cannot be frozen: capture from a commit ' +
          'that includes it (ux-tooling, 2026-11-25 or later)'
      );
      err.fatal = true;
      throw err;
    }
  }

  async function shoot(s, file) {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await ensureInit();
        await page.evaluate((s) => {
          const d = window.__isoDebug;
          d.cam.rotation = s.rot;
          d.focusTile(s.x, s.y, s.zoom);
          if (typeof d.setClimate === 'function') d.setClimate(s.climate || 'temperate');
          if (typeof d.setSeason === 'function') d.setSeason(s.season || 'Spring');
          if (typeof d.setWeatherOverride === 'function') d.setWeatherOverride(s.wx || null);
          d.setDayTime(s.day);
          d.shotMode(true);
          window.__capShot = s.name;
        }, s);
        await page.waitForTimeout(settleMs); // let time-sliced chunk rebuilds finish
        // Then wait until the renderer reports no queued or running chunk rebuild (builds with `pendingChunks`, from
        // 2026-11-30): a fixed settle alone let the first shot of a session catch the initial build in flight
        // (half-built view, inflated triangle counts). Older builds without the field fall through at once.
        await page
          .waitForFunction(() => (window.__isoDebug.stats3D()?.pendingChunks ?? 0) === 0, null, { timeout: 120000, polling: 250 })
          .catch(() => {});
        await page.waitForTimeout(300); // a couple of frames so the last rebuilt chunk is drawn
        const still = await page.evaluate((n) => window.__capInit === true && window.__capShot === n, s.name);
        if (!still) continue; // page reloaded while settling
        // clipToView: only the 3D canvas (HUD text such as the scrolling gazette ticker is not part of the render)
        const clip = clipToView
          ? await page.evaluate(() => {
              const r = document.getElementById('city-canvas-3d')?.getBoundingClientRect();
              return r && r.width > 0 ? { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) } : null;
            })
          : null;
        await page.screenshot(clip ? { path: file, clip } : { path: file });
        const after = await page.evaluate((n) => window.__capInit === true && window.__capShot === n, s.name);
        if (after) return true;
      } catch (e) {
        if (e && e.fatal) throw e; // not a transient reload: retrying cannot help
        await page.waitForTimeout(1500); // navigation in progress
      }
    }
    return false;
  }

  return {
    browser,
    page,
    errors,
    shoot,
    stats: () => page.evaluate(() => window.__isoDebug.stats3D()),
    close: () => browser.close(),
  };
}
