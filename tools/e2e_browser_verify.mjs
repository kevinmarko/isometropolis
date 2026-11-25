/**
 * Live interactive Chromium WebGL2 E2E verification & daytime capture runner (R1–R6).
 * Skips night scene improvements (all visual checks run in daytime 0.38–0.40).
 *
 * Usage:
 *   node tools/e2e_browser_verify.mjs
 * Env:
 *   BASE_URL         Optional running dev server URL (else probes :5189 or spawns ephemeral Vite)
 *   PLAYWRIGHT_PATH  Optional override for Playwright module path
 *   E2E_OUT_DIR      Output directory (default: captures/e2e_verify)
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const require = createRequire(import.meta.url);
const PW_FALLBACK =
  process.env.PLAYWRIGHT_PATH || '/Users/kevinlee/.npm/_npx/e41f203b7505f1fb/node_modules/playwright';

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  ({ chromium } = require(PW_FALLBACK));
}

const OUT_DIR = process.env.E2E_OUT_DIR || path.join('captures', 'e2e_verify');
fs.mkdirSync(OUT_DIR, { recursive: true });

async function findFreePort() {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function isIsometropolisRunning(url) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1500);
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return false;
    const html = await res.text();
    return html.includes('city-canvas');
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (process.env.BASE_URL) {
    return { baseUrl: process.env.BASE_URL, proc: null };
  }
  const defaultUrl = 'http://127.0.0.1:5189/';
  if (await isIsometropolisRunning(defaultUrl)) {
    return { baseUrl: defaultUrl, proc: null };
  }
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}/`;
  const proc = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });

  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`Vite exited early with code ${proc.exitCode}`);
    }
    if (await isIsometropolisRunning(baseUrl)) {
      return { baseUrl, proc };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  await stopServer(proc);
  throw new Error(`Timed out waiting for Vite on ${baseUrl}`);
}

async function stopServer(proc) {
  if (!proc || proc.exitCode !== null) return;
  proc.kill('SIGTERM');
  await Promise.race([
    new Promise((r) => proc.once('exit', r)),
    new Promise((r) => setTimeout(r, 1200)),
  ]);
  if (proc.exitCode === null) proc.kill('SIGKILL');
}

async function waitDebugReady(page) {
  await page.waitForFunction(() => !!window.__isoDebug && !!window.__isoDebug.getState(), null, {
    timeout: 60_000,
  });
}

async function tileClientXY(page, tx, ty) {
  return await page.evaluate(
    ({ tx, ty }) => {
      const d = window.__isoDebug;
      const tiles = d.getState().tiles;
      const maxIdx = tiles.length - 1;
      const cam = d.cam;
      const rot = ((cam.rotation || 0) % 4 + 4) % 4;
      const rx = rot === 1 ? maxIdx - ty : rot === 2 ? maxIdx - tx : rot === 3 ? ty : tx;
      const ry = rot === 1 ? tx : rot === 2 ? maxIdx - ty : rot === 3 ? maxIdx - tx : ty;
      const wx = (rx - ry) * 24;
      const wy = (rx + ry) * 12;
      const elev = tiles[ty]?.[tx]?.elevation ?? 1;
      const rect = document.getElementById('city-canvas').getBoundingClientRect();
      const topX = (wx - cam.x) * cam.zoom + rect.width / 2;
      const topY = (wy - cam.y) * cam.zoom + rect.height / 2 - elev * 10 * cam.zoom;
      return {
        x: rect.left + topX,
        y: rect.top + topY + 12 * cam.zoom,
      };
    },
    { tx, ty }
  );
}

async function flattenArena(page, ox, oy, w, h) {
  await page.evaluate(
    ({ ox, oy, w, h }) => {
      const st = window.__isoDebug.getState();
      const size = st.tiles.length;
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          const tx = ox + dx;
          const ty = oy + dy;
          if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
          const t = st.tiles[ty][tx];
          t.elevation = 1;
          t.terrain = 'grass';
          t.structure = 'none';
          t.zone = 'none';
          t.resourceNode = 'none';
          t.resourceAmount = 0;
          t.ownerCivId = st.chosenCivId;
          t.blessedTimer = 0;
          t.onFire = 0;
          t.lavaAge = 0;
          t.multiTileOrigin = null;
          t.multiTileSize = null;
          st.markTileDirty(tx, ty);
        }
      }
      st.infiniteMana = true;
    },
    { ox, oy, w, h }
  );
}

async function dragTiles(page, start, end, opts = {}) {
  const p0 = await tileClientXY(page, start.x, start.y);
  const p1 = await tileClientXY(page, end.x, end.y);
  if (opts.shift) await page.keyboard.down('Shift');
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  await page.mouse.move(p1.x, p1.y, { steps: 14 });
  await page.mouse.up();
  if (opts.shift) await page.keyboard.up('Shift');
  await page.waitForTimeout(120);
}

async function selectTool(page, railBtnId, flyoutId, toolId) {
  const isOpen = await page.evaluate((fid) => {
    const el = document.getElementById(fid);
    return !!el && el.matches(':popover-open');
  }, flyoutId);
  if (!isOpen) {
    await page.click(`#${railBtnId}`);
    await page.waitForTimeout(80);
  }
  await page.click(`#${flyoutId} button[data-tool="${toolId}"]`);
  await page.waitForTimeout(60);
}

async function setManaOn(page) {
  const checked = await page.isChecked('#mana-switch');
  if (!checked) {
    await page.click('#mana-switch');
    await page.waitForTimeout(60);
  }
}

async function sampleOverlayPatch(page, tx, ty, radiusPx = 18) {
  const pt = await tileClientXY(page, tx, ty);
  return await page.evaluate(
    ({ cx, cy, r }) => {
      const canvas = document.getElementById('city-canvas');
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
      const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
      const px = (cx - rect.left) * scaleX;
      const py = (cy - rect.top) * scaleY;
      const ctx = canvas.getContext('2d');
      const x0 = Math.max(0, Math.floor(px - r));
      const y0 = Math.max(0, Math.floor(py - r));
      const w = Math.max(1, Math.min(canvas.width - x0, r * 2));
      const h = Math.max(1, Math.min(canvas.height - y0, r * 2));
      const data = ctx.getImageData(x0, y0, w, h).data;
      let nonZeroAlpha = 0;
      let maxAlpha = 0;
      let yellowTintPixels = 0;
      for (let i = 0; i < data.length; i += 4) {
        const rd = data[i];
        const gr = data[i + 1];
        const bl = data[i + 2];
        const al = data[i + 3];
        if (al > 10) nonZeroAlpha++;
        if (al > maxAlpha) maxAlpha = al;
        if (al > 15 && rd > 180 && gr > 170 && bl < 140) yellowTintPixels++;
      }
      return { nonZeroAlpha, maxAlpha, yellowTintPixels, pixelCount: w * h };
    },
    { cx: pt.x, cy: pt.y, r: radiusPx }
  );
}

async function clearCanvasHoverAndSelection(page) {
  await page.keyboard.press('Escape');
  await page.mouse.move(10, 10);
  await page.evaluate(() => {
    const canvas = document.getElementById('city-canvas');
    canvas?.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
  });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
}

async function waitFor3DChunksReady(page, timeoutMs = 15000) {
  await page.waitForFunction(
    () => {
      const d = window.__isoDebug;
      const r3d = d?.r3d?.();
      const st = d?.getState?.();
      if (!r3d || !st) return false;
      const synced = r3d.dirtySync ? r3d.dirtySync.lastDirtyVersion === st.renderDirtyVersion : true;
      const allBuilt = Array.isArray(r3d.chunks) ? r3d.chunks.every((c) => c.built) : true;
      const qLen = Array.isArray(r3d.dirtyQueue) ? r3d.dirtyQueue.length : 0;
      return synced && allBuilt && qLen === 0 && !r3d.pendingJob;
    },
    null,
    { timeout: timeoutMs, polling: 50 }
  );
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function sampleUnitPatchesOverlay(page, coords, halfBox = 12) {
  const screenCoords = [];
  for (const u of coords) {
    const pt = await tileClientXY(page, u.x - 0.5, u.y - 0.5);
    screenCoords.push(pt);
  }
  return await page.evaluate(
    ({ pts, hb }) => {
      const canvas = document.getElementById('city-canvas');
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
      const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
      const ctx = canvas.getContext('2d');
      let opaquePixels = 0;
      let maxAlpha = 0;
      let minPatchTopY = Infinity;
      for (const pt of pts) {
        const px = (pt.x - rect.left) * scaleX;
        const py = (pt.y - rect.top) * scaleY;
        const topY = py - hb;
        if (topY < minPatchTopY) minPatchTopY = topY;
        const x0 = Math.max(0, Math.floor(px - hb));
        const y0 = Math.max(0, Math.floor(py - hb));
        const w = Math.max(1, Math.min(canvas.width - x0, hb * 2));
        const h = Math.max(1, Math.min(canvas.height - y0, hb * 2));
        const data = ctx.getImageData(x0, y0, w, h).data;
        for (let i = 3; i < data.length; i += 4) {
          const al = data[i];
          if (al > 20) opaquePixels++;
          if (al > maxAlpha) maxAlpha = al;
        }
      }
      return { opaquePixels, maxAlpha, minPatchTopY, patchCount: pts.length };
    },
    { pts: screenCoords, hb: halfBox }
  );
}

async function sampleCompositePatch(page, tx, ty, halfBox = 20) {
  const pt = await tileClientXY(page, tx, ty);
  const clip = await page.evaluate(
    ({ cx, cy, hb }) => {
      const x0 = Math.max(0, Math.round(cx - hb));
      const y0 = Math.max(0, Math.round(cy - hb));
      const x1 = Math.min(window.innerWidth, Math.round(cx + hb));
      const y1 = Math.min(window.innerHeight, Math.round(cy + hb));
      return {
        x: x0,
        y: y0,
        width: x1 - x0,
        height: y1 - y0,
        vw: window.innerWidth,
        vh: window.innerHeight,
      };
    },
    { cx: pt.x, cy: pt.y, hb: halfBox }
  );
  if (clip.width <= 0 || clip.height <= 0) {
    throw new Error(`sampleCompositePatch out of viewport for (${tx}, ${ty}): ${JSON.stringify(clip)}`);
  }
  const pngBuffer = await page.screenshot({
    clip: { x: clip.x, y: clip.y, width: clip.width, height: clip.height },
  });
  return await page.evaluate(
    async ({ pngBytes, width, height }) => {
      const blob = new Blob([new Uint8Array(pngBytes)], { type: 'image/png' });
      const bmp = await createImageBitmap(blob);
      const off = document.createElement('canvas');
      off.width = width;
      off.height = height;
      const ctx = off.getContext('2d');
      ctx.drawImage(bmp, 0, 0, width, height);
      bmp.close();
      return Array.from(ctx.getImageData(0, 0, width, height).data);
    },
    { pngBytes: Array.from(pngBuffer), width: clip.width, height: clip.height }
  );
}

function compositeDiffStats(baseRgba, curRgba) {
  const len = Math.min(baseRgba.length, curRgba.length);
  const pixelCount = Math.floor(len / 4);
  if (pixelCount === 0) return { meanRgbDiff: 0, changedPixels: 0 };
  let sumDiff = 0;
  let changedPixels = 0;
  for (let i = 0; i < len; i += 4) {
    const dr = Math.abs(curRgba[i] - baseRgba[i]);
    const dg = Math.abs(curRgba[i + 1] - baseRgba[i + 1]);
    const db = Math.abs(curRgba[i + 2] - baseRgba[i + 2]);
    sumDiff += (dr + dg + db) / 3;
    if (Math.max(dr, dg, db) > 14) changedPixels++;
  }
  return {
    meanRgbDiff: sumDiff / pixelCount,
    changedPixels,
  };
}

async function run() {
  const { baseUrl, proc } = await ensureServer();
  const errors = [];
  const checks = {};
  const screenshots = {};
  let stats3D = null;
  let browser;

  try {
    browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--use-gl=angle', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
    });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => errors.push(`pageerror: ${String(e)}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await waitDebugReady(page);
    await page.evaluate(() => {
      const d = window.__isoDebug;
      d.setRenderer3D(true);
      d.setDayTime(0.38);
      d.shotMode(false);
    });
    await setManaOn(page);
    await page.click('#speed-toolbar button[data-speed="0"]');

    // -----------------------------------------------------------------------
    // B1 (R1): Straight Road Drags via Real Mouse Drag + Hook Check
    // -----------------------------------------------------------------------
    {
      const arena = { ox: 22, oy: 22, w: 30, h: 30 };
      await flattenArena(page, arena.ox, arena.oy, arena.w, arena.h);
      await page.evaluate(() => {
        const d = window.__isoDebug;
        d.cam.rotation = 0;
        d.focusTile(31, 31, 1.35);
        d.setDayTime(0.38);
      });
      await selectTool(page, 'rail-btn-inspect', 'flyout-inspect', 'inspect');
      await clearCanvasHoverAndSelection(page);
      await waitFor3DChunksReady(page);

      const baseRoadMidPatch = await sampleCompositePatch(page, 28, 28, 12);
      const baseHookOffPatch = await sampleCompositePatch(page, 32, 27, 10);

      await selectTool(page, 'rail-btn-roads', 'flyout-roads', 'civ_road');

      // 1. NW->SE exact straight drag
      await dragTiles(page, { x: 24, y: 24 }, { x: 32, y: 24 });
      // 2. NW->SE with 1-tile NE jitter (dx=8, dy=-1 — reference screenshot case)
      await dragTiles(page, { x: 24, y: 28 }, { x: 32, y: 27 });
      // 3. NE->SW with 1-tile minor-axis jitter (dx=-1, dy=8)
      await dragTiles(page, { x: 38, y: 24 }, { x: 37, y: 32 });
      // 5. Shift straight-lock
      await dragTiles(page, { x: 24, y: 37 }, { x: 32, y: 36 }, { shift: true });

      // Wait for all 3D straight-road chunks to commit and clear UI ghost/tooltip before screenshot
      await selectTool(page, 'rail-btn-inspect', 'flyout-inspect', 'inspect');
      await clearCanvasHoverAndSelection(page);
      await waitFor3DChunksReady(page);

      const afterRoadMidPatch = await sampleCompositePatch(page, 28, 28, 12);
      const afterHookOffPatch = await sampleCompositePatch(page, 32, 27, 10);
      const roadMidDiff = compositeDiffStats(baseRoadMidPatch, afterRoadMidPatch);
      const hookOffDiff = compositeDiffStats(baseHookOffPatch, afterHookOffPatch);

      const b1Path = path.join(OUT_DIR, 'road_straight_drag.png');
      await page.screenshot({ path: b1Path });
      screenshots.road_straight_drag = b1Path;

      // 4. Snap trap: pre-existing road at (32, 44) adjacent to straight drag end (32, 45)
      await page.evaluate(() => {
        const d = window.__isoDebug;
        d.focusTile(28, 42, 1.2);
        const st = d.getState();
        st.tiles[44][32].structure = 'road';
        st.markTileDirty(32, 44);
      });
      await waitFor3DChunksReady(page);
      await selectTool(page, 'rail-btn-roads', 'flyout-roads', 'civ_road');
      await dragTiles(page, { x: 24, y: 45 }, { x: 32, y: 45 });

      // 6. Intentional L-bend (dx=5, dy=3) centered cleanly inside canvas away from side docks
      await dragTiles(page, { x: 25, y: 39 }, { x: 30, y: 42 });
      await selectTool(page, 'rail-btn-inspect', 'flyout-inspect', 'inspect');
      await clearCanvasHoverAndSelection(page);

      const roadRes = await page.evaluate(() => {
        const tiles = window.__isoDebug.getState().tiles;
        const isRoad = (x, y) => tiles[y]?.[x]?.structure === 'road';
        const exactOK = Array.from(
          { length: 9 },
          (_, i) => isRoad(24 + i, 24) && !isRoad(24 + i, 23) && !isRoad(24 + i, 25)
        ).every(Boolean);
        const jitterNwSeOK = Array.from(
          { length: 9 },
          (_, i) => isRoad(24 + i, 28) && !isRoad(24 + i, 27) && !isRoad(24 + i, 29)
        ).every(Boolean);
        const jitterNeSwOK = Array.from(
          { length: 9 },
          (_, i) => isRoad(38, 24 + i) && !isRoad(37, 24 + i) && !isRoad(39, 24 + i)
        ).every(Boolean);
        const snapTrapOK =
          Array.from({ length: 9 }, (_, i) => isRoad(24 + i, 45) && !isRoad(24 + i, 46)).every(Boolean) &&
          Array.from({ length: 8 }, (_, i) => !isRoad(24 + i, 44)).every(Boolean) &&
          !isRoad(33, 44);
        const shiftOK = Array.from(
          { length: 9 },
          (_, i) => isRoad(24 + i, 37) && !isRoad(24 + i, 36) && !isRoad(24 + i, 38)
        ).every(Boolean);
        let lBendCount = 0;
        for (let y = 39; y <= 42; y++) {
          for (let x = 25; x <= 30; x++) {
            if (isRoad(x, y)) lBendCount++;
          }
        }
        return {
          exactOK,
          jitterNwSeOK,
          jitterNeSwOK,
          snapTrapOK,
          shiftOK,
          lBendOK: lBendCount >= 8 && isRoad(25, 39) && isRoad(30, 42),
        };
      });
      const visual3DRoadOK = roadMidDiff.meanRgbDiff > 5 && hookOffDiff.meanRgbDiff <= 3.0;
      checks.B1_straight_roads = {
        passed: Object.values(roadRes).every(Boolean) && visual3DRoadOK,
        ...roadRes,
        visual3DRoadOK,
        roadMidMeanDiff: Number(roadMidDiff.meanRgbDiff.toFixed(2)),
        hookOffMeanDiff: Number(hookOffDiff.meanRgbDiff.toFixed(2)),
      };
    }

    // -----------------------------------------------------------------------
    // B2 (R2): 3D Buildings Daytime Visuals & Captures
    // -----------------------------------------------------------------------
    {
      await selectTool(page, 'rail-btn-inspect', 'flyout-inspect', 'inspect');
      await clearCanvasHoverAndSelection(page);
      await page.evaluate(() => {
        const d = window.__isoDebug;
        d.setRenderer3D(true);
        d.loadShowcase();
        d.setDayTime(0.38);
        d.shotMode(true);
      });
      await waitFor3DChunksReady(page, 20000);
      const off = await page.evaluate(() => Math.floor((window.__isoDebug.getState().tiles.length - 128) / 2));

      await page.evaluate(
        ({ x, y }) => {
          const d = window.__isoDebug;
          d.cam.rotation = 0;
          d.focusTile(x, y, 1.9);
          d.setDayTime(0.38);
        },
        { x: off + 52, y: off + 58 }
      );
      await waitFor3DChunksReady(page);
      const downtownCheck = await page.evaluate(() => {
        const d = window.__isoDebug;
        const s3d = d.stats3D();
        const r3d = d.r3d();
        let nonGroundGlassMetalEmissiveTris = 0;
        if (r3d && r3d.scene) {
          r3d.scene.traverse((obj) => {
            if (obj.isMesh && !obj.isInstancedMesh && obj.visible) {
              const mat = obj.material;
              if (mat && typeof mat.roughness === 'number' && mat.roughness < 0.7 && !mat.transparent) {
                const geom = obj.geometry;
                if (geom) {
                  nonGroundGlassMetalEmissiveTris += geom.index
                    ? Math.floor(geom.index.count / 3)
                    : Math.floor((geom.attributes?.position?.count ?? 0) / 3);
                }
              }
            }
          });
        }
        return { stats3D: s3d, nonGroundGlassMetalEmissiveTris };
      });
      stats3D = downtownCheck.stats3D;

      const b2Downtown = path.join(OUT_DIR, 'buildings_downtown.png');
      await page.screenshot({ path: b2Downtown });
      screenshots.buildings_downtown = b2Downtown;

      await page.evaluate(
        ({ x, y }) => {
          const d = window.__isoDebug;
          d.focusTile(x, y, 1.2);
          d.setDayTime(0.38);
        },
        { x: off + 52, y: off + 66 }
      );
      await waitFor3DChunksReady(page);
      const b2Coast = path.join(OUT_DIR, 'buildings_coast.png');
      await page.screenshot({ path: b2Coast });
      screenshots.buildings_coast = b2Coast;

      // Deterministic 1-chunk Empty-vs-Built Building Triangle Delta
      await flattenArena(page, 16, 16, 8, 8);
      await page.evaluate(() => {
        const d = window.__isoDebug;
        const st = d.getState();
        for (let ty = 16; ty < 24; ty++) {
          for (let tx = 16; tx < 24; tx++) {
            st.tiles[ty][tx].zone = 'residential';
            st.markTileDirty(tx, ty);
          }
        }
        d.cam.rotation = 0;
        d.focusTile(20, 20, 2.0);
        d.setDayTime(0.38);
      });
      await page.waitForTimeout(500);
      const emptyArenaStats = await page.evaluate(() => window.__isoDebug.stats3D());

      await page.evaluate(() => {
        const st = window.__isoDebug.getState();
        const place = (ox, oy, structure, w = 1, h = 1) => {
          for (let dy = 0; dy < h; dy++) {
            for (let dx = 0; dx < w; dx++) {
              const t = st.tiles[oy + dy][ox + dx];
              t.structure = structure;
              t.structureEra = 4;
              t.level = 2;
              t.hp = 100;
              t.maxHp = 100;
              t.buildProgress = 100;
              t.powered = true;
              t.watered = true;
              t.missingUtility = 'none';
              t.multiTileOrigin = w * h > 1 ? { x: ox, y: oy } : null;
              t.multiTileSize = w * h > 1 ? { w, h } : null;
              st.markTileDirty(ox + dx, oy + dy);
            }
          }
        };
        place(18, 19, 'town_hall', 1, 1);
        place(20, 19, 'office_tower', 1, 1);
        place(18, 21, 'opera_house', 2, 2);
        place(20, 21, 'apartment', 1, 1);
      });
      await page.waitForTimeout(500);
      const builtArenaStats = await page.evaluate(() => window.__isoDebug.stats3D());
      const buildingTriangleDelta =
        builtArenaStats && emptyArenaStats ? builtArenaStats.triangles - emptyArenaStats.triangles : 0;

      checks.B2_buildings_3d = {
        passed: Boolean(
          stats3D &&
            stats3D.triangles > 0 &&
            stats3D.calls > 0 &&
            downtownCheck.nonGroundGlassMetalEmissiveTris > 0 &&
            buildingTriangleDelta >= 1000
        ),
        stats3D,
        nonGroundGlassMetalEmissiveTris: downtownCheck.nonGroundGlassMetalEmissiveTris,
        emptyArenaTriangles: emptyArenaStats?.triangles ?? 0,
        builtArenaTriangles: builtArenaStats?.triangles ?? 0,
        buildingTriangleDelta,
      };
    }

    // -----------------------------------------------------------------------
    // B3 (R2): 3D People Visuals & Zero 2D-Box Bleed in Normal & Photo Mode
    // -----------------------------------------------------------------------
    {
      const NON_PEDESTRIAN_DYNAMIC_NAMES = [
        'dynamic-sedan',
        'dynamic-taxi',
        'dynamic-van',
        'dynamic-delivery_van',
        'dynamic-truck',
        'dynamic-bus',
        'dynamic-fire_engine',
        'dynamic-medic_cart',
        'dynamic-sanitation_truck',
        'dynamic-cart',
        'dynamic-tram',
        'dynamic-train_loco',
        'dynamic-train_coach',
        'dynamic-freight_car',
        'dynamic-ferry',
        'dynamic-cargo_ship',
        'dynamic-boat',
        'dynamic-airship',
        'dynamic-wakes',
        'dynamic-night-trails',
      ];

      await selectTool(page, 'rail-btn-inspect', 'flyout-inspect', 'inspect');
      await clearCanvasHoverAndSelection(page);
      await page.evaluate(() => {
        const d = window.__isoDebug;
        d.loadShowcase();
        d.setDayTime(0.4);
        d.shotMode(false);
      });
      await waitFor3DChunksReady(page, 20000);
      const off = await page.evaluate(() => Math.floor((window.__isoDebug.getState().tiles.length - 128) / 2));
      await page.evaluate(
        ({ x, y }) => {
          const d = window.__isoDebug;
          d.cam.rotation = 0;
          d.focusTile(x, y, 2.8);
          d.setDayTime(0.4);
          d.shotMode(false);
        },
        { x: off + 52, y: off + 62 }
      );
      await waitFor3DChunksReady(page);
      await page.click('#btn-photo-mode');
      await page.waitForTimeout(1200);

      const showcaseRes = await page.evaluate((excluded) => {
        const r3d = window.__isoDebug.r3d();
        let showcasePedestrianInstances = 0;
        const pedestrianMeshNames = [];
        if (r3d && r3d.scene) {
          r3d.scene.traverse((obj) => {
            if (obj.isInstancedMesh && obj.count > 0 && obj.visible && obj.name && !excluded.includes(obj.name)) {
              showcasePedestrianInstances += obj.count;
              pedestrianMeshNames.push(`${obj.name}:${obj.count}`);
            }
          });
        }
        return { showcasePedestrianInstances, pedestrianMeshNames };
      }, NON_PEDESTRIAN_DYNAMIC_NAMES);

      const b3Path = path.join(OUT_DIR, 'people_closeup.png');
      await page.screenshot({ path: b3Path });
      screenshots.people_closeup = b3Path;

      // Exit photo mode cleanly
      const photoPressed = await page.getAttribute('#btn-photo-mode', 'aria-pressed');
      if (photoPressed === 'true') {
        await page.keyboard.press('Shift+C');
        await page.waitForTimeout(200);
      }

      // Isolated Road-Free Arena Subcheck (zero vehicles, zero bird-flock overlap)
      await flattenArena(page, 16, 16, 32, 32);
      await page.evaluate(() => {
        const d = window.__isoDebug;
        const st = d.getState();
        st.units = [];
        st.weather = [];
        st.effects = [];
        st.miracleHighlights = [];
        d.cam.rotation = 0;
        d.focusTile(25, 25, 2.6);
        d.setDayTime(0.4);
        d.shotMode(false);
      });
      await page.click('#speed-toolbar button[data-speed="0"]');
      await selectTool(page, 'rail-btn-inspect', 'flyout-inspect', 'inspect');
      await clearCanvasHoverAndSelection(page);
      await page.waitForTimeout(200);

      const baselineDynCount = await page.evaluate(() => {
        const r3d = window.__isoDebug.r3d();
        let count = 0;
        if (r3d && r3d.scene) {
          r3d.scene.traverse((obj) => {
            if (obj.isInstancedMesh && obj.count > 0 && obj.visible && obj.name) {
              count += obj.count;
            }
          });
        }
        return count;
      });

      const unitSpecs = [
        { role: 'villager', x: 26.0, y: 26.8 },
        { role: 'builder', x: 26.6, y: 26.8 },
        { role: 'trader', x: 26.0, y: 27.3 },
        { role: 'priest', x: 26.6, y: 27.3 },
        { role: 'soldier', x: 26.3, y: 27.1 },
        { role: 'wildlife', x: 27.0, y: 27.1 },
      ];
      await page.evaluate((specs) => {
        const st = window.__isoDebug.getState();
        for (const spec of specs) {
          st.spawnUnit({
            role: spec.role,
            civId: spec.role === 'wildlife' ? null : st.chosenCivId,
            x: spec.x,
            y: spec.y,
            tx: spec.x + 0.4,
            ty: spec.y,
            state: 'move',
            homeX: Math.floor(spec.x),
            homeY: Math.floor(spec.y),
            carryType: 'none',
            carryAmount: 0,
            hp: 100,
            maxHp: 100,
            attack: 5,
            cooldown: 0,
            era: 4,
            animPhase: 0.3,
            stateTimer: 1,
          });
        }
      }, unitSpecs);
      await page.waitForTimeout(250);

      const arenaNormalRes = await page.evaluate((excluded) => {
        const r3d = window.__isoDebug.r3d();
        let arenaPedestrianInstances = 0;
        const arenaMeshNames = [];
        if (r3d && r3d.scene) {
          r3d.scene.traverse((obj) => {
            if (obj.isInstancedMesh && obj.count > 0 && obj.visible && obj.name && !excluded.includes(obj.name)) {
              arenaPedestrianInstances += obj.count;
              arenaMeshNames.push(`${obj.name}:${obj.count}`);
            }
          });
        }
        return { arenaPedestrianInstances, arenaMeshNames };
      }, NON_PEDESTRIAN_DYNAMIC_NAMES);
      const normalOverlayPatch = await sampleUnitPatchesOverlay(page, unitSpecs, 12);

      await page.click('#btn-photo-mode');
      await page.waitForTimeout(250);
      const photoOverlayPatch = await sampleUnitPatchesOverlay(page, unitSpecs, 12);

      const photoPressedAfter = await page.getAttribute('#btn-photo-mode', 'aria-pressed');
      if (photoPressedAfter === 'true') {
        await page.keyboard.press('Shift+C');
        await page.waitForTimeout(200);
      }

      checks.B3_people_visuals = {
        passed:
          baselineDynCount === 0 &&
          arenaNormalRes.arenaPedestrianInstances >= 5 &&
          showcaseRes.showcasePedestrianInstances > 0 &&
          normalOverlayPatch.minPatchTopY > 380 &&
          normalOverlayPatch.opaquePixels === 0 &&
          photoOverlayPatch.opaquePixels === 0,
        baselineDynCount,
        arenaPedestrianInstances: arenaNormalRes.arenaPedestrianInstances,
        arenaMeshNames: arenaNormalRes.arenaMeshNames,
        showcasePedestrianInstances: showcaseRes.showcasePedestrianInstances,
        pedestrianMeshNames: showcaseRes.pedestrianMeshNames,
        normalOverlayOpaquePixels: normalOverlayPatch.opaquePixels,
        normalOverlayMaxAlpha: normalOverlayPatch.maxAlpha,
        photoOverlayOpaquePixels: photoOverlayPatch.opaquePixels,
        photoOverlayMaxAlpha: photoOverlayPatch.maxAlpha,
        minPatchTopY: normalOverlayPatch.minPatchTopY,
      };
    }

    // -----------------------------------------------------------------------
    // B4 (R3): Autobuild Persistence + Space Focus Safety + Undo/Redo + Reload
    // -----------------------------------------------------------------------
    {
      await page.click('#speed-toolbar button[data-speed="1"]');
      await page.waitForTimeout(150);

      // Click #autobuild-switch explicitly to leave it checked & test Space key trap
      const wasChecked = await page.isChecked('#autobuild-switch');
      if (!wasChecked) {
        await page.click('#autobuild-switch');
      } else {
        await page.click('#autobuild-switch');
        await page.click('#autobuild-switch');
      }
      await page.waitForTimeout(100);
      await page.keyboard.press('Space');
      await page.waitForTimeout(200);

      const afterSpace = await page.evaluate(() => ({
        checked: document.getElementById('autobuild-switch').checked,
        civAutoBuild: window.__isoDebug.getState().getChosenCiv().autoBuild,
      }));

      // Run at 4x across ticks
      await page.click('#speed-toolbar button[data-speed="4"]');
      await page.waitForTimeout(3500);
      const after4x = await page.evaluate(() => ({
        checked: document.getElementById('autobuild-switch').checked,
        civAutoBuild: window.__isoDebug.getState().getChosenCiv().autoBuild,
      }));

      // Place a road, test Undo & Redo
      await page.click('#speed-toolbar button[data-speed="0"]');
      await flattenArena(page, 18, 18, 10, 10);
      await page.evaluate(() => window.__isoDebug.focusTile(22, 22, 1.3));
      await page.waitForTimeout(150);
      await selectTool(page, 'rail-btn-roads', 'flyout-roads', 'civ_road');
      await dragTiles(page, { x: 20, y: 22 }, { x: 24, y: 22 });
      await page.click('#btn-undo');
      await page.waitForTimeout(120);
      const afterUndo = await page.evaluate(() => window.__isoDebug.getState().getChosenCiv().autoBuild);
      await page.click('#btn-redo');
      await page.waitForTimeout(120);
      const afterRedo = await page.evaluate(() => window.__isoDebug.getState().getChosenCiv().autoBuild);

      // Save to browser localStorage and reload
      await page.click('#btn-world');
      await page.waitForTimeout(150);
      await page.click('#btn-save-local');
      await page.waitForTimeout(250);
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
      await waitDebugReady(page);
      await page.waitForFunction(() => Boolean(window.__isoDebug && typeof window.__isoDebug.getState === 'function'), null, { timeout: 10000 });
      const afterReload = await page.evaluate(() => ({
        checked: document.getElementById('autobuild-switch').checked,
        civAutoBuild: window.__isoDebug.getState().getChosenCiv().autoBuild,
      }));

      checks.B4_autobuild_persistence = {
        passed:
          afterSpace.checked === true &&
          afterSpace.civAutoBuild === true &&
          after4x.checked === true &&
          after4x.civAutoBuild === true &&
          afterUndo === true &&
          afterRedo === true &&
          afterReload.checked === true &&
          afterReload.civAutoBuild === true,
        afterSpace,
        after4x,
        afterUndo,
        afterRedo,
        afterReload,
      };
    }

    // -----------------------------------------------------------------------
    // B5 (R4): 288×288 Map Bounds, Camera, Minimap & Save Quota
    // -----------------------------------------------------------------------
    {
      await page.evaluate(() => {
        const d = window.__isoDebug;
        d.setRenderer3D(true);
        d.setDayTime(0.38);
      });
      await setManaOn(page);
      await page.click('#speed-toolbar button[data-speed="0"]');

      const mapInfo = await page.evaluate(() => {
        const st = window.__isoDebug.getState();
        return { size: st.tiles.length, cornerDefined: Boolean(st.tiles[287]?.[287]) };
      });

      const canBuildCorner = mapInfo.size >= 288;
      let cornerRoadOk = false;
      if (canBuildCorner) {
        await flattenArena(page, 264, 264, 16, 16);
        await page.evaluate(() => {
          const d = window.__isoDebug;
          d.cam.rotation = 0;
          d.focusTile(272, 272, 1.2);
        });
        await page.waitForTimeout(300);
        await selectTool(page, 'rail-btn-roads', 'flyout-roads', 'civ_road');
        await dragTiles(page, { x: 268, y: 270 }, { x: 273, y: 270 });
        await selectTool(page, 'rail-btn-zones', 'flyout-zones', 'zone_res');
        await dragTiles(page, { x: 269, y: 271 }, { x: 271, y: 271 });

        cornerRoadOk = await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          return st.tiles[270]?.[270]?.structure === 'road' && st.tiles[271]?.[270]?.zone === 'residential';
        });
      }

      // Test minimap click + wide zoom capture
      const mmBox = await page.locator('#minimap-canvas').boundingBox();
      if (mmBox) {
        await page.mouse.click(mmBox.x + mmBox.width * 0.85, mmBox.y + mmBox.height * 0.85);
        await page.waitForTimeout(150);
      }

      const autosaveBytes = await page.evaluate(() => {
        const raw = localStorage.getItem('isometropolis_autosave_v9');
        return raw ? raw.length : 0;
      });

      await selectTool(page, 'rail-btn-inspect', 'flyout-inspect', 'inspect');
      await clearCanvasHoverAndSelection(page);
      await page.evaluate(() => {
        const d = window.__isoDebug;
        d.loadShowcase();
        d.focusTile(144, 144, 0.35);
        d.setDayTime(0.38);
      });
      await waitFor3DChunksReady(page, 20000);
      const b5Path = path.join(OUT_DIR, 'map_wide_288.png');
      await page.screenshot({ path: b5Path });
      screenshots.map_wide_288 = b5Path;

      checks.B5_map_288 = {
        passed: mapInfo.size === 288 && mapInfo.cornerDefined && cornerRoadOk && autosaveBytes > 0 && autosaveBytes < 5_000_000,
        mapInfo,
        cornerRoadOk,
        autosaveBytes,
      };
    }

    // -----------------------------------------------------------------------
    // B6 (R5): Miracle Color Fade While Paused
    // -----------------------------------------------------------------------
    {
      await flattenArena(page, 164, 164, 24, 24);
      await page.evaluate(() => {
        const d = window.__isoDebug;
        const st = d.getState();
        st.units = [];
        st.weather = [];
        st.effects = [];
        st.miracleHighlights = [];
        d.cam.rotation = 0;
        d.focusTile(177, 175, 1.5);
        d.setDayTime(0.38);
        d.shotMode(false);
      });
      await setManaOn(page);
      await page.click('#speed-toolbar button[data-speed="0"]');
      await selectTool(page, 'rail-btn-inspect', 'flyout-inspect', 'inspect');
      await clearCanvasHoverAndSelection(page);
      await page.waitForFunction(
        () => {
          const d = window.__isoDebug;
          const r3d = d?.r3d?.();
          const st = d?.getState?.();
          if (!r3d || !st) return false;
          const synced = r3d.dirtySync ? r3d.dirtySync.lastDirtyVersion === st.renderDirtyVersion : true;
          const allBuilt = Array.isArray(r3d.chunks) ? r3d.chunks.every((c) => c.built) : true;
          const qLen = Array.isArray(r3d.dirtyQueue) ? r3d.dirtyQueue.length : 0;
          return synced && allBuilt && qLen === 0 && !r3d.pendingJob;
        },
        null,
        { timeout: 10000, polling: 50 }
      );
      // Allow two animation frames after chunk commit so the WebGL framebuffer displays the flattened terrain
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

      const miracles = [
        { tool: 'heal_shield', rail: 'rail-btn-miracles', flyout: 'flyout-miracles', mx: 174, my: 175 },
        { tool: 'bless_fertility', rail: 'rail-btn-terraform', flyout: 'flyout-terraform', mx: 177, my: 175 },
        { tool: 'sun_inspire', rail: 'rail-btn-miracles', flyout: 'flyout-miracles', mx: 180, my: 175 },
      ];

      const miracleResults = {};
      for (const m of miracles) {
        const baseComp = await sampleCompositePatch(page, m.mx, m.my, 20);
        await selectTool(page, m.rail, m.flyout, m.tool);
        const pt = await tileClientXY(page, m.mx, m.my);
        await page.mouse.click(pt.x, pt.y);
        await selectTool(page, 'rail-btn-inspect', 'flyout-inspect', 'inspect');
        await clearCanvasHoverAndSelection(page);

        const activeState = await page.evaluate((toolName) => {
          const st = window.__isoDebug.getState();
          return {
            highlightActive:
              Array.isArray(st.miracleHighlights) &&
              st.miracleHighlights.some((h) => h.kind === toolName && h.timer > 0),
          };
        }, m.tool);
        const activeOverlay = await sampleOverlayPatch(page, m.mx, m.my, 20);

        if (m.tool === 'heal_shield') {
          const b6Active = path.join(OUT_DIR, 'miracle_active.png');
          await page.screenshot({ path: b6Active });
          screenshots.miracle_active = b6Active;
        }

        // Wait up to 1500ms from cast for short-lived 0.7-0.9s effects (shockwave/spark) to expire in rAF
        // while miracleHighlights (1.8-2.0s) remain active; do NOT mask failures if effects fail to expire.
        try {
          await page.waitForFunction(
            () => (window.__isoDebug?.getState()?.effects?.length ?? 1) === 0,
            null,
            { timeout: 1500, polling: 50 }
          );
        } catch {
          // Let midState assertion below record effectsCount !== 0 as a genuine failure
        }
        const midState = await page.evaluate((toolName) => {
          const st = window.__isoDebug.getState();
          return {
            effectsCount: st.effects.length,
            highlightActive:
              Array.isArray(st.miracleHighlights) &&
              st.miracleHighlights.some((h) => h.kind === toolName && h.timer > 0),
          };
        }, m.tool);
        const midOverlay = await sampleOverlayPatch(page, m.mx, m.my, 20);
        const midComp = await sampleCompositePatch(page, m.mx, m.my, 20);
        const midCompDiff = compositeDiffStats(baseComp, midComp);
        const midVisualOK = midOverlay.nonZeroAlpha > 0 || midCompDiff.meanRgbDiff > 2.5;

        // Wait 1650ms after midState so total sim-time >= 2.35-2.55s > 2.0s max miracleHighlight duration
        await page.waitForTimeout(1650);
        const fadedState = await page.evaluate(() => {
          const st = window.__isoDebug.getState();
          return {
            highlightsCount: Array.isArray(st.miracleHighlights) ? st.miracleHighlights.length : -1,
            effectsCount: st.effects.length,
          };
        });
        const fadedOverlay = await sampleOverlayPatch(page, m.mx, m.my, 20);
        const fadedComp = await sampleCompositePatch(page, m.mx, m.my, 20);
        const fadedCompDiff = compositeDiffStats(baseComp, fadedComp);
        const fadedCompOK = m.tool === 'bless_fertility' ? true : fadedCompDiff.meanRgbDiff <= 2.0;

        const passed =
          activeState.highlightActive &&
          midState.effectsCount === 0 &&
          midState.highlightActive &&
          midVisualOK &&
          fadedState.highlightsCount === 0 &&
          fadedState.effectsCount === 0 &&
          fadedOverlay.yellowTintPixels === 0 &&
          fadedOverlay.maxAlpha <= 10 &&
          fadedCompOK;

        miracleResults[m.tool] = {
          passed,
          activeState,
          activeOverlay,
          midState,
          midOverlay,
          midCompDiff,
          midVisualOK,
          fadedState,
          fadedOverlay,
          fadedCompDiff,
          fadedCompOK,
        };
      }

      const b6Faded = path.join(OUT_DIR, 'miracle_faded.png');
      await page.screenshot({ path: b6Faded });
      screenshots.miracle_faded = b6Faded;

      checks.B6_miracle_fade_paused = {
        passed: Object.values(miracleResults).every((r) => r.passed),
        ...miracleResults,
      };
    }

    // -----------------------------------------------------------------------
    // B7 (R6): Wrath Quick-Cast Clamp Fix & Runtime Stability
    // -----------------------------------------------------------------------
    {
      await page.waitForFunction(() => Boolean(window.__isoDebug && typeof window.__isoDebug.getState === 'function'), null, { timeout: 10000 });
      await page.evaluate(() => {
        const d = window.__isoDebug;
        d.loadShowcase();
        d.setDayTime(0.38);
      });
      await setManaOn(page);
      await page.click('#btn-miracles');
      await page.waitForSelector('#miracles-dialog[open]', { timeout: 5000 });
      await page.click('#miracles-dialog button[data-quick-power="meteor_strike"]');
      await page.waitForTimeout(300);

      const wrathRes = await page.evaluate(() => {
        const dlgOpen = document.getElementById('miracles-dialog').hasAttribute('open');
        const st = window.__isoDebug.getState();
        const cap = st.getChosenCiv().capital;
        let struckNearCap = false;
        if (cap) {
          for (let dy = -12; dy <= 12; dy++) {
            for (let dx = -12; dx <= 12; dx++) {
              if (st.tiles[cap.y + dy]?.[cap.x + dx]?.terrain === 'scorched') {
                struckNearCap = true;
              }
            }
          }
        }
        const focus = st.chronicle[0]?.focusTile ?? null;
        return { dlgOpen, cap, focus, struckNearCap };
      });

      checks.B7_wrath_quick_cast = {
        passed:
          wrathRes.dlgOpen === false &&
          wrathRes.struckNearCap === true &&
          Boolean(wrathRes.focus && wrathRes.focus.x > 80 && wrathRes.focus.y > 80),
        ...wrathRes,
      };
    }

    const allPassed = Object.values(checks).every((c) => c.passed) && errors.length === 0;
    const report = {
      passed: allPassed,
      baseUrl,
      checks,
      errors,
      stats3D,
      screenshots,
    };
    const reportPath = path.join(OUT_DIR, 'e2e_browser_report.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

    console.log('=== E2E Browser Verification Summary ===');
    for (const [k, v] of Object.entries(checks)) {
      console.log(`${v.passed ? 'PASS' : 'FAIL'} ${k}: ${JSON.stringify(v)}`);
    }
    console.log(`Console/Page errors: ${errors.length}`);
    if (errors.length > 0) console.log(errors.slice(0, 10).join('\n'));
    console.log(`Report: ${reportPath}`);

    process.exitCode = allPassed ? 0 : 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    await stopServer(proc);
  }
}

run().catch((err) => {
  console.error('e2e_browser_verify crashed:', err);
  process.exit(1);
});
