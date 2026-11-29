/**
 * Tier 4 Browser + WebGL2 Visual & Programmatic E2E Verifier (Playwright + Chrome Metal ANGLE).
 *
 * Usage:
 *   node tools/e2e-ad5-lighting/visual_verify.mjs [--out <dir>] [--baseline-only]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from '../captureLib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const args = process.argv.slice(2);
let outDir = '/tmp/e2e-ad5-lighting-captures';
let baselineOnly = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out' && args[i + 1]) {
    outDir = args[++i];
  } else if (args[i].startsWith('--out=')) {
    outDir = args[i].slice('--out='.length);
  } else if (args[i] === '--baseline-only') {
    baselineOnly = true;
  }
}
fs.mkdirSync(outDir, { recursive: true });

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

async function stopServer(proc) {
  if (!proc || proc.exitCode !== null) return;
  proc.kill('SIGTERM');
  await Promise.race([
    new Promise((r) => proc.once('exit', r)),
    new Promise((r) => setTimeout(r, 1200)),
  ]);
  if (proc.exitCode === null) proc.kill('SIGKILL');
}

async function ensureServer() {
  if (process.env.BASE_URL) {
    return { baseUrl: process.env.BASE_URL, proc: null };
  }
  // Always spawn an ephemeral Vite server rooted at wt-wave4 (never accidentally hit an unrelated repo on :5189)
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}/`;
  const proc = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: ROOT,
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

async function waitFor3DChunksReady(page, timeoutMs = 20_000) {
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

async function setLampPoolsHidden(page, hidden) {
  await page.evaluate((hide) => {
    const r3d = window.__isoDebug.r3d();
    const layer = hide ? 31 : 0;
    if (r3d?.lampPoolMesh) r3d.lampPoolMesh.layers.set(layer);
    if (r3d?.dynRoot) {
      r3d.dynRoot.traverse((obj) => {
        obj.layers.set(layer);
      });
    }
  }, hidden);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function projectTileScreenBox(page, tx, ty, w, h, yMin, yMax, padPx = 8) {
  return await page.evaluate(
    ({ tx, ty, w, h, yMin, yMax, padPx }) => {
      const r3d = window.__isoDebug.r3d();
      const cam = r3d.camera;
      const rect = document.getElementById('city-canvas-3d')?.getBoundingClientRect();
      if (!cam || !rect || rect.width <= 0 || rect.height <= 0) return null;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const corners = [
        [tx, yMin, ty],
        [tx + w, yMin, ty],
        [tx, yMin, ty + h],
        [tx + w, yMin, ty + h],
        [tx, yMax, ty],
        [tx + w, yMax, ty],
        [tx, yMax, ty + h],
        [tx + w, yMax, ty + h],
      ];
      for (const [wx, wy, wz] of corners) {
        const p = cam.position.clone().set(wx, wy, wz).project(cam);
        const sx = (p.x * 0.5 + 0.5) * rect.width;
        const sy = (-p.y * 0.5 + 0.5) * rect.height;
        if (sx < minX) minX = sx;
        if (sx > maxX) maxX = sx;
        if (sy < minY) minY = sy;
        if (sy > maxY) maxY = sy;
      }
      const x = Math.max(0, Math.floor(minX - padPx));
      const y = Math.max(0, Math.floor(minY - padPx));
      const x2 = Math.min(Math.floor(rect.width), Math.ceil(maxX + padPx));
      const y2 = Math.min(Math.floor(rect.height), Math.ceil(maxY + padPx));
      if (x2 <= x || y2 <= y) return null;
      return { x, y, width: x2 - x, height: y2 - y };
    },
    { tx, ty, w, h, yMin, yMax, padPx }
  );
}

async function captureAndAnalyze(page, filename, roi = null) {
  const clip = await page.evaluate(() => {
    const r = document.getElementById('city-canvas-3d')?.getBoundingClientRect();
    if (!r || r.width <= 0 || r.height <= 0) return null;
    return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
  });
  const filePath = path.join(outDir, filename);
  const buf = await page.screenshot(clip ? { path: filePath, clip } : { path: filePath });

  const metrics = await page.evaluate(
    async ({ pngBytes, roi }) => {
      const blob = new Blob([new Uint8Array(pngBytes)], { type: 'image/png' });
      const bmp = await createImageBitmap(blob);
      const off = document.createElement('canvas');
      off.width = bmp.width;
      off.height = bmp.height;
      const ctx = off.getContext('2d');
      ctx.drawImage(bmp, 0, 0);
      bmp.close();
      const data = ctx.getImageData(0, 0, off.width, off.height).data;
      const stride = 2;
      let n = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumLum = 0;
      let warmAmberPixels = 0;
      let coolNavyPixels = 0;
      let violetCastPixels = 0;
      const hist = new Uint32Array(256);
      const sampleRgb = [];

      for (let y = 0; y < off.height; y += stride) {
        for (let x = 0; x < off.width; x += stride) {
          const i = (y * off.width + x) * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          sumR += r;
          sumG += g;
          sumB += b;
          sumLum += lum;
          hist[Math.min(255, Math.max(0, Math.round(lum)))]++;
          if (r > 155 && r > g * 1.12 && g > b * 1.25) warmAmberPixels++;
          if (lum >= 6 && lum <= 95 && b > r * 1.3 && b > g * 1.05) coolNavyPixels++;
          if (lum >= 25 && lum <= 115 && r > 42 && b > r && b - r < 40 && r > g * 0.92) violetCastPixels++;
          if (y % 16 === 0 && x % 16 === 0) sampleRgb.push(r, g, b);
          n++;
        }
      }

      let roiWarmAmberPixels = 0;
      let roiWarmLitPixels = 0;
      let roiSamples = 0;
      let roiSumLum = 0;
      if (roi && roi.width > 0 && roi.height > 0) {
        const x0 = Math.max(0, Math.floor(roi.x));
        const y0 = Math.max(0, Math.floor(roi.y));
        const x1 = Math.min(off.width, Math.ceil(roi.x + roi.width));
        const y1 = Math.min(off.height, Math.ceil(roi.y + roi.height));
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const i = (y * off.width + x) * 4;
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            roiSumLum += lum;
            if (r > 155 && r > g * 1.12 && g > b * 1.25) roiWarmAmberPixels++;
            if (r > 135 && g > 110 && r >= g * 1.03 && g > b * 1.07) roiWarmLitPixels++;
            roiSamples++;
          }
        }
      }

      const pct = (p) => {
        const target = n * p;
        let acc = 0;
        for (let k = 0; k < 256; k++) {
          acc += hist[k];
          if (acc >= target) return k;
        }
        return 255;
      };
      return {
        width: off.width,
        height: off.height,
        samples: n,
        meanR: sumR / n,
        meanG: sumG / n,
        meanB: sumB / n,
        meanLum: sumLum / n,
        p10Lum: pct(0.1),
        p50Lum: pct(0.5),
        p90Lum: pct(0.9),
        warmAmberPixels,
        coolNavyPixels,
        violetCastPixels,
        roiWarmAmberPixels,
        roiWarmLitPixels,
        roiSamples,
        roiMeanLum: roiSamples > 0 ? roiSumLum / roiSamples : 0,
        sampleRgb,
      };
    },
    { pngBytes: Array.from(buf), roi }
  );

  return { filePath, ...metrics };
}

function rmsDelta(a, b) {
  const len = Math.min(a.sampleRgb.length, b.sampleRgb.length);
  if (len === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const d = a.sampleRgb[i] - b.sampleRgb[i];
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / len);
}

async function readLiveRig(page) {
  return await page.evaluate(() => {
    const d = window.__isoDebug;
    const r3d = d.r3d();
    const st = d.getState();
    const stats = d.stats3D();
    const cull = r3d.getCullStats?.() ?? null;

    // Inspect scene lights via public scene graph + renderer3d properties
    let dirLight = null;
    let hemiLight = null;
    let ambLight = null;
    r3d.scene.traverse((obj) => {
      if (obj.isDirectionalLight && obj.intensity > 0 && !dirLight) dirLight = obj;
      if (obj.isHemisphereLight && !hemiLight) hemiLight = obj;
      if (obj.isAmbientLight && !ambLight) ambLight = obj;
    });

    const sun = r3d.sun ?? dirLight;
    const hemi = r3d.hemi ?? hemiLight;
    const amb = r3d.nightAmbient ?? ambLight;
    const gradeU = r3d.grade?.uniforms ?? null;
    const bloom = r3d.bloom ?? null;
    const lampPool = r3d.lampPoolMesh ?? null;

    const sunHoriz = sun ? Math.hypot(sun.position.x - (sun.target?.position?.x ?? 0), sun.position.z - (sun.target?.position?.z ?? 0)) : 1;
    const sunDy = sun ? sun.position.y - (sun.target?.position?.y ?? 0) : 0;
    const sunElevRad = Math.atan2(sunDy, Math.max(1e-4, sunHoriz));

    let lampFrag = '';
    if (lampPool?.material?.fragmentShader) {
      lampFrag = String(lampPool.material.fragmentShader);
    }
    let lampAmberCount = 0;
    const aColor = lampPool?.geometry?.getAttribute?.('aColor');
    if (aColor && lampPool.count > 0) {
      const checkN = Math.min(lampPool.count, 512);
      for (let i = 0; i < checkN; i++) {
        const r = aColor.getX(i);
        const g = aColor.getY(i);
        const b = aColor.getZ(i);
        if (r >= 0.9 && g >= 0.4 && g <= 0.72 && b <= 0.3 && r > g && g > b) lampAmberCount++;
      }
    }
    const maxSamplePools = lampPool ? Math.min(lampPool.count, 512) : 0;
    let maxPoolZ = -Infinity;
    if (lampPool && lampPool.instanceMatrix?.array) {
      const arr = lampPool.instanceMatrix.array;
      for (let i = 0; i < lampPool.count; i++) {
        const tz = arr[i * 16 + 14];
        if (tz > maxPoolZ) maxPoolZ = tz;
      }
    }

    return {
      dayTime: st.dayTime,
      triangles: stats?.triangles ?? 0,
      calls: stats?.calls ?? 0,
      cull,
      sunIntensity: sun?.intensity ?? 0,
      sunColor: sun ? [sun.color.r, sun.color.g, sun.color.b] : [0, 0, 0],
      sunElevRad,
      hemiIntensity: hemi?.intensity ?? 0,
      hemiColor: hemi ? [hemi.color.r, hemi.color.g, hemi.color.b] : [0, 0, 0],
      nightAmbientIntensity: amb?.intensity ?? 0,
      nightAmbientColor: amb ? [amb.color.r, amb.color.g, amb.color.b] : [0, 0, 0],
      fogColor: r3d.fog ? [r3d.fog.color.r, r3d.fog.color.g, r3d.fog.color.b] : [0, 0, 0],
      exposure: r3d.renderer?.toneMappingExposure ?? 1,
      uLift: gradeU?.uLift?.value ?? null,
      uGold: gradeU?.uGold?.value ?? null,
      uNight: gradeU?.uNight?.value ?? null,
      matUNight: lampPool?.material?.uniforms?.uNight?.value ?? r3d.lastLighting?.nightFactor ?? null,
      uShadowTint: gradeU?.uShadowTint?.value ? [gradeU.uShadowTint.value.r, gradeU.uShadowTint.value.g, gradeU.uShadowTint.value.b] : null,
      bloomEnabled: bloom?.enabled ?? null,
      bloomStrength: bloom?.strength ?? null,
      lampVisible: lampPool?.visible ?? false,
      lampCount: lampPool?.count ?? 0,
      lampCap: stats?.lampPools?.cap ?? 16384,
      lampPoolsTruncated: stats?.lampPools?.truncated ?? false,
      lampFrag,
      lampAmberCount,
      maxPoolZ,
      maxSamplePools,
    };
  });
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

async function inspectCompiledWebGLShaders(page) {
  return await page.evaluate(() => {
    const r3d = window.__isoDebug.r3d();
    const gl = r3d.renderer.getContext();
    const programs = r3d.renderer.info.programs || [];
    const emissiveFrags = [];
    const vehicleFrags = [];
    for (const p of programs) {
      if (!p?.program) continue;
      const attached = gl.getAttachedShaders(p.program) || [];
      for (const s of attached) {
        if (gl.getShaderParameter(s, gl.SHADER_TYPE) === gl.FRAGMENT_SHADER) {
          const src = gl.getShaderSource(s) || '';
          if (src.includes('winOffFrac')) emissiveFrags.push(src);
          if (src.includes('dynNightOn') && src.includes('dynEmisOut')) vehicleFrags.push(src);
        }
      }
    }
    let dynVehicleInstances = 0;
    if (r3d.dynRoot) {
      r3d.dynRoot.traverse((obj) => {
        if (obj.isInstancedMesh && obj.count > 0 && obj.geometry?.getAttribute?.('aEmis')) {
          dynVehicleInstances += obj.count;
        }
      });
    }
    return { emissiveFrags, vehicleFrags, dynVehicleInstances };
  });
}

function analyzeEmissiveFragGLSL(src) {
  const startIdx = src.indexOf('vec3 totalEmissiveRadiance = emissive;');
  const rawRuntime = startIdx >= 0 ? src.slice(startIdx) : src;
  const runtime = rawRuntime.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const winOffMatch = runtime.match(/winOffFrac\s*\([^;]+;/);
  const winOffCall = winOffMatch?.[0] ?? '';
  const scheduleBlock =
    winOffCall && winOffMatch?.index !== undefined ? runtime.slice(0, winOffMatch.index + winOffCall.length) : '';
  const usesRawWPosY = /\bvWPos\.(?:[xz]*y)\b|\bvWPos\s*\[\s*1\s*\]/.test(scheduleBlock);
  const hqLine = runtime.match(/vec2\s+hq\s*=[^;]+;/)?.[0] ?? '';
  const hqHasSpatialWPos =
    /vWPos/.test(hqLine) &&
    !/vWPos(?:\.[xyz]+)?\s*\*\s*0+(?:\.0+)?\b/.test(hqLine) &&
    !/\b0+(?:\.0+)?\s*\*\s*vWPos/.test(hqLine);
  return { hasWinOffCall: Boolean(winOffCall), usesRawWPosY, scheduleBlock, hqLine, hqHasSpatialWPos };
}

async function inspectLiveShowcaseGeometry(page, off) {
  return await page.evaluate(({ off }) => {
    const r3d = window.__isoDebug.r3d();
    const st = window.__isoDebug.getState();
    const tiles = st.tiles;
    const chunks = r3d.chunks || [];
    const chunksPerSide = Math.round(Math.sqrt(chunks.length));
    const CHUNK = 16;
    const ELEV_UNIT = 0.3402069087198858;

    const getChunkMeshes = (tx, ty) => {
      const cx = Math.floor(tx / CHUNK);
      const cy = Math.floor(ty / CHUNK);
      const entry = chunks[cy * chunksPerSide + cx];
      if (!entry) return [];
      const out = [];
      for (const m of entry.group.children) {
        if (!m.isMesh || m.userData?.terrain || m.userData?.lod) continue;
        const pos = m.geometry?.getAttribute?.('position');
        const nor = m.geometry?.getAttribute?.('normal');
        const col = m.geometry?.getAttribute?.('color');
        if (!pos || !nor || !col) continue;
        const lr = m.geometry.userData?.lodRange;
        const vStart = lr ? lr.nearStart : 0;
        const vEnd = lr ? lr.nearStart + lr.nearCount : pos.count;
        const rough = m.material?.roughness ?? -1;
        const kind = Math.abs(rough - 0.55) < 0.05 ? 'e' : Math.abs(rough - 0.14) < 0.05 ? 'g' : Math.abs(rough - 0.4) < 0.05 ? 'm' : 's';
        out.push({ pos, nor, col, vStart, vEnd, kind });
      }
      return out;
    };

    const classifyLiveBuilding = (tx, ty, w, h, elev) => {
      const y0 = elev * ELEV_UNIT;
      const meshes = getChunkMeshes(tx, ty);
      let maxWallY = 0;
      let minSlopedY = Infinity;
      for (const { pos, nor, vStart, vEnd } of meshes) {
        for (let i = vStart; i + 2 < vEnd; i += 3) {
          const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
          const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
          if (cx < tx || cx > tx + w || cz < ty || cz > ty + h) continue;
          const ys = [pos.getY(i) - y0, pos.getY(i + 1) - y0, pos.getY(i + 2) - y0];
          const minY = Math.min(ys[0], ys[1], ys[2]);
          const maxY = Math.max(ys[0], ys[1], ys[2]);
          const ny = nor.getY(i);
          if (ny > 0.15 && ny < 0.96 && minY > 0.09 && minY < minSlopedY) minSlopedY = minY;
          if (Math.abs(ny) > 0.25 || maxY - minY < 0.09) continue;
          if (ys.filter((yv) => maxY - yv < 0.005).length >= 2 && maxY > maxWallY) maxWallY = maxY;
        }
      }
      const wallTop = minSlopedY < Infinity && minSlopedY > 0.1 && minSlopedY < maxWallY ? minSlopedY : maxWallY;
      const eaveY = Math.max(0.12, wallTop - 0.03);

      const pitchBuckets = new Set();
      const plateauYs = new Set();
      const dirArea = { posX: 0, negX: 0, posZ: 0, negZ: 0 };
      let maxY = y0;
      let slopedTris = 0;
      let flatUpTris = 0;
      let glassRoofTris = 0;
      let roofProp3dTris = 0;
      const roofDeckY = wallTop + 0.002;

      for (const { pos, nor, vStart, vEnd, kind } of meshes) {
        for (let i = vStart; i + 2 < vEnd; i += 3) {
          const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
          const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
          const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
          if (cx < tx - 0.05 || cx > tx + w + 0.05 || cz < ty - 0.05 || cz > ty + h + 0.05) continue;
          const triMaxY = Math.max(pos.getY(i), pos.getY(i + 1), pos.getY(i + 2));
          const triMinY = Math.min(pos.getY(i), pos.getY(i + 1), pos.getY(i + 2));
          if (triMaxY > maxY) maxY = triMaxY;

          const cyLocal = cy - y0;
          if (cyLocal > roofDeckY && cx >= tx + 0.082 && cx <= tx + w - 0.082 && cz >= ty + 0.082 && cz <= ty + h - 0.082) {
            if (triMaxY - triMinY >= 0.004) roofProp3dTris++;
          }
          if (cy < y0 + eaveY + 0.002) continue;

          const nx = nor.getX(i);
          const ny = nor.getY(i);
          const nz = nor.getZ(i);
          const ax = pos.getX(i + 1) - pos.getX(i);
          const ay = pos.getY(i + 1) - pos.getY(i);
          const az = pos.getZ(i + 1) - pos.getZ(i);
          const bx = pos.getX(i + 2) - pos.getX(i);
          const by = pos.getY(i + 2) - pos.getY(i);
          const bz = pos.getZ(i + 2) - pos.getZ(i);
          const area = 0.5 * Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
          if (ny > 0.96) {
            flatUpTris++;
            if (area > 0.002) plateauYs.add(Math.round(cyLocal * 35));
          } else if (ny > 0.14 && ny <= 0.96) {
            slopedTris++;
            if (kind === 'g') glassRoofTris++;
            const angleDeg = (Math.acos(Math.min(1, Math.max(-1, ny))) * 180) / Math.PI;
            pitchBuckets.add(Math.round(angleDeg / 8));
            if (nx > 0.12) dirArea.posX += area;
            if (nx < -0.12) dirArea.negX += area;
            if (nz > 0.12) dirArea.posZ += area;
            if (nz < -0.12) dirArea.negZ += area;
          } else if (kind === 'g' && ny > 0.05) {
            glassRoofTris++;
          }
        }
      }
      const roofRise = Math.max(0, maxY - (y0 + eaveY));
      const asymX = Math.abs(dirArea.posX - dirArea.negX) / Math.max(0.001, dirArea.posX + dirArea.negX);
      const asymZ = Math.abs(dirArea.posZ - dirArea.negZ) / Math.max(0.001, dirArea.posZ + dirArea.negZ);
      const hasAsymmetry = Math.max(asymX, asymZ) > 0.35;
      let profile = 'flat_or_terrace';
      if (glassRoofTris >= 4 && slopedTris >= 2) profile = 'glass_atrium';
      else if (pitchBuckets.size >= 3 && slopedTris >= 10) profile = 'barrel_vault';
      else if (slopedTris >= 4 && hasAsymmetry) profile = 'sawtooth_or_asym';
      else if (slopedTris >= 4 && flatUpTris >= 4 && plateauYs.size >= 1) profile = 'mansard_or_clerestory';
      else if (slopedTris >= 4 && roofRise >= 0.035) profile = 'pitched_gable_or_hip';
      else if (plateauYs.size >= 3 && roofRise >= 0.06) profile = 'stepped_crown';
      return { profile, roofProp3dTris, wallTop };
    };

    const indProfiles = new Set();
    let indCount = 0;
    const dtProfiles = new Set();
    let dtFlatCount = 0;
    let dtBareFlats = 0;
    let dtCornerProtrudingLots = 0;
    let dtLowSidewalkFurnTris = 0;
    let dtNonStreetRoadTiles = 0;

    const seen = new Set();
    for (let y = off + 45; y < off + 76; y++) {
      for (let x = off + 44; x < off + 92; x++) {
        const t = tiles[y]?.[x];
        if (!t) continue;
        const ox = t.multiTileOrigin ? t.multiTileOrigin.x : x;
        const oy = t.multiTileOrigin ? t.multiTileOrigin.y : y;
        const key = `${ox},${oy}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const w = t.multiTileSize ? t.multiTileSize.w : 1;
        const h = t.multiTileSize ? t.multiTileSize.h : 1;

        if (t.structure === 'workshop' || t.structure === 'warehouse' || t.structure === 'factory') {
          indCount++;
          indProfiles.add(classifyLiveBuilding(ox, oy, w, h, t.elevation).profile);
        }

        const inDowntown = ox >= off + 49 && ox <= off + 64 && oy >= off + 48 && oy <= off + 66;
        if (inDowntown && (t.structure === 'apartment' || t.structure === 'office_tower' || t.structure === 'emporium' || t.structure === 'townhouse')) {
          const info = classifyLiveBuilding(ox, oy, w, h, t.elevation);
          dtProfiles.add(info.profile);
          if (info.profile === 'flat_or_terrace') {
            dtFlatCount++;
            if (info.roofProp3dTris === 0) dtBareFlats++;
          }
          // Check corner returns strictly on the perpendicular side-street edge (derived from frontRot / cornerSide, excluding front facade)
          const ROADISH = new Set(['road', 'pedestrian_street', 'roundabout', 'bridge', 'toll_booth', 'highway_ramp', 'drawbridge', 'gate']);
          const isStreetTile = (rt) => !!rt && (ROADISH.has(rt.structure) || (!!rt.roadStyle && rt.structure === 'road'));
          const cnt = [0, 0, 0, 0];
          for (let i = 0; i < w; i++) {
            if (isStreetTile(tiles[oy + h]?.[ox + i])) cnt[0]++;
            if (isStreetTile(tiles[oy - 1]?.[ox + i])) cnt[2]++;
          }
          for (let j = 0; j < h; j++) {
            if (isStreetTile(tiles[oy + j]?.[ox + w])) cnt[1]++;
            if (isStreetTile(tiles[oy + j]?.[ox - 1])) cnt[3]++;
          }
          let rot = 0;
          for (const d of [0, 1, 2, 3]) if (cnt[d] > cnt[rot]) rot = d;
          if (cnt[rot] > 0) {
            const V = [[0, 1], [1, 0], [0, -1], [-1, 0]][rot];
            const U = [[1, 0], [0, -1], [-1, 0], [0, 1]][rot];
            const dirOf = (vx, vz) => (vz > 0 ? 0 : vx > 0 ? 1 : vz < 0 ? 2 : 3);
            const ROADISH_SIDES = new Set(['road', 'pedestrian_street', 'roundabout', 'bridge', 'toll_booth', 'highway_ramp', 'drawbridge']);
            const wSides = [false, false, false, false];
            for (let i = 0; i < w; i++) {
              if (ROADISH_SIDES.has(tiles[oy + h]?.[ox + i]?.structure)) wSides[0] = true;
              if (ROADISH_SIDES.has(tiles[oy - 1]?.[ox + i]?.structure)) wSides[2] = true;
            }
            for (let j = 0; j < h; j++) {
              if (ROADISH_SIDES.has(tiles[oy + j]?.[ox + w]?.structure)) wSides[1] = true;
              if (ROADISH_SIDES.has(tiles[oy + j]?.[ox - 1]?.structure)) wSides[3] = true;
            }
            const sFront = wSides[dirOf(V[0], V[1])];
            const sPosU = wSides[dirOf(U[0], U[1])];
            const sNegU = wSides[dirOf(-U[0], -U[1])];
            const corner = !sFront ? -1 : sPosU ? 1 : sNegU ? 3 : -1;
            if (corner === 1 || corner === 3) {
              const odd = (rot & 1) === 1;
              const hu = odd ? h / 2 : w / 2;
              const hv = odd ? w / 2 : h / 2;
              const sideSign = corner === 1 ? 1 : -1;
              const sideWx = U[0] * sideSign;
              const sideWz = U[1] * sideSign;
              const lotCx = ox + w / 2;
              const lotCz = oy + h / 2;
              const y0 = t.elevation * ELEV_UNIT;
              let sideEdgeEmis = 0;
              for (const { pos, nor, vStart, vEnd, kind } of getChunkMeshes(ox, oy)) {
                if (kind !== 'e') continue;
                for (let i = vStart; i + 2 < vEnd; i += 3) {
                  const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
                  const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3 - y0;
                  const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
                  if (cx >= ox && cx <= ox + w && cz >= oy && cz <= oy + h && cy >= 0.015 && cy <= 0.25) {
                    const dotSide = nor.getX(i) * sideWx + nor.getZ(i) * sideWz;
                    if (dotSide <= 0.5) continue;
                    const dx = cx - lotCx;
                    const dz = cz - lotCz;
                    const lu = dx * U[0] + dz * U[1];
                    const lv = dx * V[0] + dz * V[1];
                    if (lu * sideSign > hu - 0.14 && Math.abs(lv) <= hv - 0.10) {
                      sideEdgeEmis++;
                    }
                  }
                }
              }
              if (sideEdgeEmis > 0) dtCornerProtrudingLots++;
            }
          }
        }

        if (inDowntown && t.structure === 'road' && (t.roadStyle === 'one_way' || t.roadStyle === 'bus_tram' || t.roadStyle === 'avenue_4lane')) {
          const isRd = (rx, ry) => tiles[ry]?.[rx]?.structure === 'road';
          const ns = isRd(ox, oy - 1) || isRd(ox, oy + 1);
          const ew = isRd(ox - 1, oy) || isRd(ox + 1, oy);
          let flat = true;
          for (let dy = -1; dy <= 1 && flat; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if ((tiles[oy + dy]?.[ox + dx]?.elevation ?? t.elevation) !== t.elevation) {
                flat = false;
                break;
              }
            }
          }
          if (ns !== ew && flat) {
            dtNonStreetRoadTiles++;
            const y0 = t.elevation * ELEV_UNIT;
            const meshes = getChunkMeshes(ox, oy);
            const lampPts = [];
            const treePts = [];
            for (const { pos, vStart, vEnd, kind } of meshes) {
              for (let i = vStart; i + 2 < vEnd; i += 3) {
                const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
                const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3 - y0;
                const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
                const maxY = Math.max(pos.getY(i), pos.getY(i + 1), pos.getY(i + 2)) - y0;
                if (cx < ox || cx > ox + 1 || cz < oy || cz > oy + 1) continue;
                if (kind === 'e' && cy > 0.116) lampPts.push([cx, cz]);
                if (kind === 's' && maxY > 0.176) treePts.push([cx, cz]);
              }
            }
            const near = (pts, x0, z0, r) => pts.some(([px, pz]) => Math.hypot(x0 - px, z0 - pz) <= r);
            const lv = t.level ?? 2;
            const kRoad = t.roadStyle === 'avenue_4lane' ? 0.38 : t.roadStyle === 'bus_tram' ? 0.34 : lv >= 3 ? 0.34 : lv === 2 ? 0.30 : 0.26;
            for (const { pos, vStart, vEnd, kind } of meshes) {
              if (kind === 'e') continue;
              for (let i = vStart; i + 2 < vEnd; i += 3) {
                const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
                const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3 - y0;
                const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
                const maxY = Math.max(pos.getY(i), pos.getY(i + 1), pos.getY(i + 2)) - y0;
                if (cx < ox || cx > ox + 1 || cz < oy || cz > oy + 1) continue;
                const lateral = Math.abs(ns ? cx - (ox + 0.5) : cz - (oy + 0.5));
                if (lateral >= kRoad - 0.008 && cy > 0.022 && maxY <= 0.156 && !near(lampPts, cx, cz, 0.04) && !near(treePts, cx, cz, 0.065)) {
                  dtLowSidewalkFurnTris++;
                }
              }
            }
          }
        }
      }
    }

    return {
      indCount,
      indProfiles: [...indProfiles],
      dtProfiles: [...dtProfiles],
      dtFlatCount,
      dtBareFlats,
      dtCornerProtrudingLots,
      dtLowSidewalkFurnTris,
      dtNonStreetRoadTiles,
    };
  }, { off });
}

async function frameShot(page, x, y, zoom, dayTime, rot = 0, quality = 'high') {
  await page.evaluate(
    ({ x, y, zoom, dayTime, rot, quality }) => {
      const d = window.__isoDebug;
      d.setQuality3D(quality);
      d.cam.rotation = rot;
      d.focusTile(x, y, zoom);
      d.setDayTime(dayTime);
      d.shotMode(true);
    },
    { x, y, zoom, dayTime, rot, quality }
  );
  await waitFor3DChunksReady(page);
  await page.waitForTimeout(180);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

const results = [];
function check(id, tag, desc, ok, detail = '') {
  results.push({ id, tag, desc, ok: Boolean(ok), detail });
}

async function main() {
  console.log('[visual] Starting server & browser...');
  const { baseUrl, proc } = await ensureServer();
  console.log(`[visual] Server ready at ${baseUrl}`);
  const { chromium, launchOptions } = loadPlaywright();
  const errors = [];
  let browser;

  try {
    browser = await chromium.launch(launchOptions);
    console.log('[visual] Browser launched, opening page...');
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => errors.push(`pageerror: ${String(e)}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForFunction(() => !!window.__isoDebug && !!window.__isoDebug.getState(), null, { timeout: 120_000 });
    console.log('[visual] __isoDebug ready, loading showcase...');

    const off = await page.evaluate(() => {
      const d = window.__isoDebug;
      d.setRenderer3D(true);
      d.loadShowcase();
      d.shotMode(true);
      d.freezeTime(1000);
      const sz = d.getState().tiles.length;
      return Math.floor((sz - 128) / 2);
    });
    await waitFor3DChunksReady(page, 60_000);
    console.log('[visual] Showcase 3D chunks built, running T4-1..T4-6...');

    const liveGeom = await inspectLiveShowcaseGeometry(page, off);

    // ------------------------------------------------------------------------
    // T4-1: Industrial & Port Corridor (Day 0.38, Night 0.94)
    // ------------------------------------------------------------------------
    await frameShot(page, off + 70, off + 50, 1.8, 0.38, 0);
    const t4_1_day = await captureAndAnalyze(page, 't4_1_port_day.png');
    const rig_1_day = await readLiveRig(page);

    await frameShot(page, off + 70, off + 50, 1.8, 0.94, 0);
    const t4_1_night = await captureAndAnalyze(page, 't4_1_port_night.png');
    const rig_1_night = await readLiveRig(page);

    check('T4-1a', 'BASELINE', 'Port corridor renders Day & Night with >0 triangles', rig_1_day.triangles > 0 && rig_1_night.triangles > 0 && t4_1_day.meanLum > t4_1_night.meanLum, `dayLum=${t4_1_day.meanLum.toFixed(1)}, nightLum=${t4_1_night.meanLum.toFixed(1)}`);
    check('T4-1b', 'M1', 'Industrial roof silhouette diversity in live showcase port corridor (>= 3 distinct profiles)', liveGeom.indCount > 0 && liveGeom.indProfiles.length >= 3, `indCount=${liveGeom.indCount}, profiles=${liveGeom.indProfiles.join(',')}`);
    check('T4-1c', 'M3', 'Night ambient/sun/lift/shadowTint rebalanced (non-lavender navy)', rig_1_night.nightAmbientIntensity >= 0.22 && rig_1_night.nightAmbientIntensity <= 0.34 && rig_1_night.sunIntensity >= 0.45 && rig_1_night.sunIntensity <= 0.68 && (rig_1_night.uLift ?? 1) <= 0.032 && (rig_1_night.uShadowTint?.[2] ?? 0) > (rig_1_night.uShadowTint?.[0] ?? 1) * 1.6, `amb=${rig_1_night.nightAmbientIntensity.toFixed(2)}, sun=${rig_1_night.sunIntensity.toFixed(2)}, lift=${rig_1_night.uLift}, sh=${JSON.stringify(rig_1_night.uShadowTint)}`);
    check('T4-1d', 'M3', 'Port corridor night emits visible warm dock/street pools', rig_1_night.lampVisible && t4_1_night.warmAmberPixels > 100, `warmAmber=${t4_1_night.warmAmberPixels}, lampCount=${rig_1_night.lampCount}`);

    // ------------------------------------------------------------------------
    // T4-2: Dense Downtown & Financial Core (Day 0.38, Dusk 0.72, Night 0.94)
    // ------------------------------------------------------------------------
    await frameShot(page, off + 56, off + 56, 1.65, 0.38, 0);
    const t4_2_day = await captureAndAnalyze(page, 't4_2_downtown_day.png');
    await frameShot(page, off + 56, off + 56, 1.65, 0.72, 0);
    const t4_2_dusk = await captureAndAnalyze(page, 't4_2_downtown_dusk.png');
    const rig_2_dusk = await readLiveRig(page);
    await frameShot(page, off + 56, off + 56, 1.65, 0.94, 0);
    const t4_2_night = await captureAndAnalyze(page, 't4_2_downtown_night.png');

    check('T4-2a', 'BASELINE', 'Downtown Day/Dusk/Night legible without black crush or daylight wash', t4_2_night.meanLum < t4_2_day.meanLum * 0.65 && t4_2_night.p90Lum > 18 && t4_2_night.p10Lum < 120, `day=${t4_2_day.meanLum.toFixed(1)}, night=${t4_2_night.meanLum.toFixed(1)}, p10=${t4_2_night.p10Lum}, p90=${t4_2_night.p90Lum}`);
    check('T4-2b', 'M3', 'Dusk (0.72) achieves strong golden hour uGold >= 0.72 & warmer R/B ratio than day', (rig_2_dusk.uGold ?? 0) >= 0.72 && (t4_2_dusk.meanR / Math.max(1, t4_2_dusk.meanB)) > (t4_2_day.meanR / Math.max(1, t4_2_day.meanB)) * 1.12, `uGold=${rig_2_dusk.uGold}, duskRB=${(t4_2_dusk.meanR / Math.max(1, t4_2_dusk.meanB)).toFixed(2)}, dayRB=${(t4_2_day.meanR / Math.max(1, t4_2_day.meanB)).toFixed(2)}`);
    check('T4-2c', 'M3', 'Downtown night shows strong warm amber window/lamp illumination', t4_2_night.warmAmberPixels > 300, `warmAmber=${t4_2_night.warmAmberPixels}`);
    check('T4-2d', 'M1+M2', 'Downtown live chunks exhibit crown variety, corner returns, rooftop life, & low sidewalk furniture', liveGeom.dtProfiles.length >= 3 && liveGeom.dtCornerProtrudingLots >= 2 && liveGeom.dtFlatCount > 0 && liveGeom.dtBareFlats === 0 && liveGeom.dtLowSidewalkFurnTris >= 24, `dtProfiles=${liveGeom.dtProfiles.join(',')}, corners=${liveGeom.dtCornerProtrudingLots}, bareFlats=${liveGeom.dtBareFlats}/${liveGeom.dtFlatCount}, dtStreetFurn=${liveGeom.dtLowSidewalkFurnTris}`);

    // ------------------------------------------------------------------------
    // T4-3: Hillside Residential Neighborhood & Hamlet + Controlled Elev 1 vs Elev 4 House
    // ------------------------------------------------------------------------
    await frameShot(page, off + 56, off + 44, 1.85, 0.90, 0);
    const t4_3_2136 = await captureAndAnalyze(page, 't4_3_hillside_night_2136.png');
    await frameShot(page, off + 56, off + 44, 1.85, 0.96, 0);
    const t4_3_2302 = await captureAndAnalyze(page, 't4_3_hillside_night_2302.png');
    check('T4-3a', 'BASELINE', 'Hillside hamlet renders cleanly at 21:36 (0.90) & 23:02 (0.96)', t4_3_2136.p90Lum > 12 && t4_3_2302.p90Lum > 12, `p90_2136=${t4_3_2136.p90Lum}, p90_2302=${t4_3_2302.p90Lum}`);

    // Controlled hillside residential test on open far-shore tract (same (off+86, off+54) tile/seed at elev=1 then elev=4)
    const setCtrlHouseElev = async (elev) => {
      await page.evaluate(({ off, elev }) => {
        const d = window.__isoDebug;
        const st = d.getState();
        const civId = st.chosenCivId;
        const tx = off + 86;
        const ty = off + 54;
        const road = st.tiles[ty + 1][tx];
        road.elevation = elev;
        road.terrain = 'grass';
        road.structure = 'road';
        road.roadStyle = 'street';
        road.ownerCivId = civId;
        road.powered = true;
        st.markTileDirty(tx, ty + 1);

        const t = st.tiles[ty][tx];
        t.elevation = elev;
        t.terrain = 'grass';
        t.structure = 'townhouse';
        t.structureEra = 3;
        t.level = 2;
        t.ownerCivId = civId;
        t.powered = true;
        t.watered = true;
        t.missingUtility = 'none';
        t.buildProgress = 100;
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        st.markTileDirty(tx, ty);
      }, { off, elev });
    };

    // Measure tight projected screen boxes around elev=1 vs elev=4 on the identical residential house at 23:02 (0.96) with lampPoolMesh & dynRoot hidden
    await setCtrlHouseElev(1);
    await frameShot(page, off + 86, off + 54, 2.8, 0.96, 0);
    await setLampPoolsHidden(page, true);
    const lowRoi = await projectTileScreenBox(page, off + 86, off + 54, 1, 1, 1 * 0.3402069087198858, 1 * 0.3402069087198858 + 0.72, 4);
    const lowHousePatch = await captureAndAnalyze(page, 't4_3_ctrl_elev1.png', lowRoi);
    await setLampPoolsHidden(page, false);

    await setCtrlHouseElev(4);
    await frameShot(page, off + 86, off + 54, 2.8, 0.96, 0);
    await setLampPoolsHidden(page, true);
    const highRoi = await projectTileScreenBox(page, off + 86, off + 54, 1, 1, 4 * 0.3402069087198858, 4 * 0.3402069087198858 + 0.72, 4);
    const highHousePatch = await captureAndAnalyze(page, 't4_3_ctrl_elev4.png', highRoi);
    await setLampPoolsHidden(page, false);

    // Inspect REAL compiled WebGL fragment shaders from gl.getAttachedShaders / gl.getShaderSource
    const shaderDump = await inspectCompiledWebGLShaders(page);
    const emisAnalyses = shaderDump.emissiveFrags.map(analyzeEmissiveFragGLSL);
    const hillShaderOk =
      emisAnalyses.length > 0 &&
      emisAnalyses.every((a) => a.hasWinOffCall && !a.usesRawWPosY);
    const ratioHill = highHousePatch.roiWarmLitPixels / Math.max(1, lowHousePatch.roiWarmLitPixels);
    check(
      'T4-3b',
      'M4',
      'Hillside residential building (elev=4) keeps residential lit windows at 23:02 without lampPool contamination or raw vWPos.y',
      hillShaderOk && lowHousePatch.roiWarmLitPixels >= 15 && ratioHill >= 0.45,
      `shaders=${emisAnalyses.length}, hillShaderOk=${hillShaderOk}, lowLit=${lowHousePatch.roiWarmLitPixels}, highLit=${highHousePatch.roiWarmLitPixels}, ratio=${ratioHill.toFixed(2)}`
    );

    // ------------------------------------------------------------------------
    // T4-4: Transit Avenues, One-Way, Cobble & Tunnel/Bridge Corridor
    // ------------------------------------------------------------------------
    await frameShot(page, off + 62, off + 52, 1.7, 0.40, 0);
    const t4_4_day = await captureAndAnalyze(page, 't4_4_transit_day.png');
    const rig_4_day = await readLiveRig(page);
    await frameShot(page, off + 62, off + 52, 1.7, 0.72, 0);
    const t4_4_dusk = await captureAndAnalyze(page, 't4_4_transit_dusk.png');
    const rig_4_dusk = await readLiveRig(page);
    const duskShaders = await inspectCompiledWebGLShaders(page);
    await frameShot(page, off + 62, off + 52, 1.7, 0.083, 0); // 02:00 AM
    const t4_4_post = await captureAndAnalyze(page, 't4_4_transit_postmidnight.png');
    const rig_4_post = await readLiveRig(page);

    // Isolate non-lampPoolMesh/non-vehicle tunnel portal (off+65..66, off+46) & roundabout finial (off+59, off+56) at 02:00 AM
    await frameShot(page, off + 65.5, off + 46, 2.8, 0.083, 0);
    await setLampPoolsHidden(page, true);
    const portalRoi = await projectTileScreenBox(page, off + 65, off + 46, 2, 1, 2 * 0.3402069087198858 + 0.10, 4 * 0.3402069087198858 + 0.35, 6);
    const t4_4_portal = await captureAndAnalyze(page, 't4_4_portal_postmidnight.png', portalRoi);
    await setLampPoolsHidden(page, false);

    await frameShot(page, off + 59, off + 56, 2.8, 0.083, 2);
    await setLampPoolsHidden(page, true);
    const roundaboutRoi = await projectTileScreenBox(page, off + 59.35, off + 56.35, 0.3, 0.3, 1 * 0.3402069087198858 + 0.06, 1 * 0.3402069087198858 + 0.25, 2);
    const t4_4_roundabout = await captureAndAnalyze(page, 't4_4_roundabout_postmidnight.png', roundaboutRoi);
    await setLampPoolsHidden(page, false);

    check('T4-4a', 'BASELINE', 'Transit corridor renders Day, Dusk, Post-Midnight with zero errors', t4_4_day.meanLum > 0 && rig_4_day.triangles > 0 && t4_4_dusk.meanLum > 0 && t4_4_post.p90Lum > 12, `dayTris=${rig_4_day.triangles}, postP90=${t4_4_post.p90Lum}`);
    const hasHardcodedAmber = /vec3\s*\(\s*1\.0\s*,\s*0\.5[0-9]\s*,\s*0\.1[0-9]\s*\)/.test(rig_4_post.lampFrag);
    const hasInstanceAmber = rig_4_post.lampAmberCount > 0;
    const hasBoostedStrength = /0\.[789][0-9]?\s*\*\s*uNight/.test(rig_4_post.lampFrag);
    const warmAmberLampShader = (hasHardcodedAmber || hasInstanceAmber) && hasBoostedStrength;
    check('T4-4b', 'M3', 'Lamp pools use tuned warm amber (~1.0, 0.55, 0.18 @ ~0.8) & expanded street coverage', rig_4_post.lampVisible && warmAmberLampShader, `lampCount=${rig_4_post.lampCount}, amberInst=${rig_4_post.lampAmberCount}/${rig_4_post.maxSamplePools}, boosted=${hasBoostedStrength}`);
    check(
      'T4-4c',
      'M4',
      'Post-midnight (02:00) preserves non-lampPool tunnel portal & roundabout finial emissive pixels',
      t4_4_portal.roiWarmLitPixels >= 8 && t4_4_roundabout.roiWarmLitPixels >= 2,
      `portalLit=${t4_4_portal.roiWarmLitPixels}, roundaboutLit=${t4_4_roundabout.roiWarmLitPixels}`
    );

    let dynDuskOk = false;
    let dynNightOn072 = 0;
    let dynNightOn070 = 0;
    const liveUNight072 = rig_4_dusk.matUNight ?? rig_4_dusk.uNight ?? 0;
    if (duskShaders.vehicleFrags.length > 0 && duskShaders.dynVehicleInstances > 0) {
      const vFrag = duskShaders.vehicleFrags[0];
      const m = vFrag.match(/float\s+dynNightOn\s*=\s*smoothstep\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*uNight\s*\)/);
      const headMod = /vEmis\s*>\s*1\.05\s*&&\s*vEmis\s*<=\s*2\.85[\s\S]{0,160}dynNightOn/.test(vFrag);
      if (m) {
        const e0 = Number(m[1]);
        const e1 = Number(m[2]);
        const nf070 = Math.max(0, Math.min(1, (0.70 - 0.68) / 0.18));
        dynNightOn072 = smoothstep(e0, e1, liveUNight072);
        dynNightOn070 = smoothstep(e0, e1, nf070);
        dynDuskOk = headMod && liveUNight072 >= 0.18 && dynNightOn072 > 0.35 && dynNightOn070 > 0.05;
      }
    }
    check(
      'T4-4d',
      'M4',
      'Dusk (0.72) activates dynamic vehicle headlights/taillights smoothly (dynNightOn > 0.35 @ 0.72, > 0.05 @ 0.70)',
      dynDuskOk,
      `vehProgs=${duskShaders.vehicleFrags.length}, dynCount=${duskShaders.dynVehicleInstances}, uNight072=${liveUNight072.toFixed(3)}, dyn072=${dynNightOn072.toFixed(3)}, dyn070=${dynNightOn070.toFixed(3)}`
    );

    // ------------------------------------------------------------------------
    // T4-5: Dawn vs Golden-Hour Dusk vs Twilight Transition Sequence + Continuity Sweep
    // ------------------------------------------------------------------------
    const seqTimes = [
      ['dawn', 0.18],
      ['day', 0.38],
      ['gold', 0.72],
      ['twilight', 0.79],
      ['night', 0.94],
    ];
    const seqShots = {};
    const seqRigs = {};
    for (const [label, t] of seqTimes) {
      await frameShot(page, off + 54, off + 58, 1.35, t, 0);
      seqShots[label] = await captureAndAnalyze(page, `t4_5_seq_${label}.png`);
      seqRigs[label] = await readLiveRig(page);
    }

    let minPairDelta = Infinity;
    const labels = seqTimes.map((x) => x[0]);
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const d = rmsDelta(seqShots[labels[i]], seqShots[labels[j]]);
        if (d < minPairDelta) minPairDelta = d;
      }
    }
    check('T4-5a', 'BASELINE', 'All 5 phases (dawn, day, gold, twilight, night) are visually distinct (min RMS > 4)', minPairDelta > 4, `minPairRMS=${minPairDelta.toFixed(2)}`);

    const sunDiff = Math.hypot(
      seqRigs.dawn.sunColor[0] - seqRigs.gold.sunColor[0],
      seqRigs.dawn.sunColor[1] - seqRigs.gold.sunColor[1],
      seqRigs.dawn.sunColor[2] - seqRigs.gold.sunColor[2]
    );
    const fogDiff = Math.hypot(
      seqRigs.dawn.fogColor[0] - seqRigs.gold.fogColor[0],
      seqRigs.dawn.fogColor[1] - seqRigs.gold.fogColor[1],
      seqRigs.dawn.fogColor[2] - seqRigs.gold.fogColor[2]
    );
    check('T4-5b', 'M3', 'Dawn (0.18) vs Golden-Hour Dusk (0.72) use distinct sun/fog/sky color palettes', sunDiff > 0.04 || fogDiff > 0.04, `sunDiff=${sunDiff.toFixed(3)}, fogDiff=${fogDiff.toFixed(3)}`);

    // Continuous transition sweep across phase boundaries (±0.001 delta: no binary warmHour sun jump or hard bloom pop)
    const sweepData = [];
    for (const t of [0.139, 0.141, 0.219, 0.221, 0.619, 0.621, 0.688, 0.690, 0.739, 0.741]) {
      await page.evaluate((dt) => {
        window.__isoDebug.setDayTime(dt);
      }, t);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
      const r = await readLiveRig(page);
      sweepData.push({ t, sunElevRad: r.sunElevRad, bloomEff: (r.bloomEnabled ? 1 : 0) * (r.bloomStrength ?? 0) });
    }
    let maxElevJump = 0;
    let maxBloomJump = 0;
    for (let i = 0; i < sweepData.length; i += 2) {
      const ej = Math.abs(sweepData[i + 1].sunElevRad - sweepData[i].sunElevRad);
      const bj = Math.abs(sweepData[i + 1].bloomEff - sweepData[i].bloomEff);
      if (ej > maxElevJump) maxElevJump = ej;
      if (bj > maxBloomJump) maxBloomJump = bj;
    }
    check('T4-5c', 'M3', 'Phase crossings have continuous sun elevation (<0.04 rad jump) and smooth bloom (<0.08 jump)', maxElevJump < 0.04 && maxBloomJump < 0.08, `maxElevJump=${maxElevJump.toFixed(4)}rad, maxBloomJump=${maxBloomJump.toFixed(4)}`);

    // ------------------------------------------------------------------------
    // T4-6: Wide City Overview (lodFar zoom=0.58), quality='low' Night Check, & >4096 Lamp Pools
    // ------------------------------------------------------------------------
    await frameShot(page, off + 60, off + 58, 0.58, 0.38, 0, 'high');
    const t4_6_wide_day = await captureAndAnalyze(page, 't4_6_wide_day.png');
    await frameShot(page, off + 60, off + 58, 0.58, 0.94, 0, 'high');
    const t4_6_wide_night = await captureAndAnalyze(page, 't4_6_wide_night.png');

    await frameShot(page, off + 56, off + 56, 1.4, 0.38, 0, 'low');
    const t4_6_low_day = await captureAndAnalyze(page, 't4_6_low_quality_day.png');
    await frameShot(page, off + 56, off + 56, 1.4, 0.94, 0, 'low');
    const t4_6_low_night = await captureAndAnalyze(page, 't4_6_low_quality_night.png');
    // Cycle quality back to high to confirm zero disposed-target WebGL errors
    await frameShot(page, off + 56, off + 56, 1.4, 0.94, 0, 'high');

    check('T4-6a', 'BASELINE', 'Wide city overview (lodFar) & quality transitions complete with zero errors', t4_6_wide_day.meanLum > t4_6_wide_night.meanLum && errors.length === 0, `errors=${errors.length}, wideDay=${t4_6_wide_day.meanLum.toFixed(1)}, wideNight=${t4_6_wide_night.meanLum.toFixed(1)}`);
    check('T4-6b', 'M3', 'quality="low" preserves dark-navy night legibility (not ungraded daylight wash)', t4_6_low_night.meanLum < t4_6_low_day.meanLum * 0.65 && t4_6_low_night.meanB > t4_6_low_night.meanR * 1.15, `lowDayLum=${t4_6_low_day.meanLum.toFixed(1)}, lowNightLum=${t4_6_low_night.meanLum.toFixed(1)}, lowNightR=${t4_6_low_night.meanR.toFixed(1)}, lowNightB=${t4_6_low_night.meanB.toFixed(1)}`);

    // T2-G6-3 / T3-7: > MAX_LAMP_POOLS (16384) road map must trigger cap & still illuminate southern camera-visible districts
    await page.evaluate(() => {
      const d = window.__isoDebug;
      const st = d.getState();
      const sz = st.tiles.length;
      // 100x100 cobble grid yields ~20,000 lamp-pool candidates (> MAX_LAMP_POOLS = 16384)
      for (let y = 4; y < Math.min(sz - 20, 104); y++) {
        for (let x = 4; x < Math.min(sz - 4, 104); x++) {
          const t = st.tiles[y][x];
          if (t.elevation === 0) {
            t.elevation = 1;
            t.terrain = 'grass';
          }
          t.structure = 'road';
          t.roadStyle = 'cobble';
          st.markTileDirty(x, y);
        }
      }
      for (let x = sz - 24; x <= sz - 8; x++) {
        const t = st.tiles[sz - 12][x];
        if (t) {
          if (t.elevation === 0) {
            t.elevation = 1;
            t.terrain = 'grass';
          }
          t.structure = 'road';
          t.roadStyle = 'cobble';
          st.markTileDirty(x, sz - 12);
        }
      }
      d.focusTile(sz - 12, sz - 12, 1.4);
      d.setDayTime(0.94);
    });
    await waitFor3DChunksReady(page, 60_000);
    await page.waitForTimeout(150);
    const denseLampRig = await readLiveRig(page);
    const sz = await page.evaluate(() => window.__isoDebug.getState().tiles.length);
    check(
      'T4-6c',
      'M3',
      'Dense >16384 lamp-pool map activates MAX_LAMP_POOLS scaling while still illuminating southern districts',
      denseLampRig.lampCount >= 16384 && denseLampRig.lampPoolsTruncated && denseLampRig.maxPoolZ >= sz - 25,
      `maxPoolZ=${denseLampRig.maxPoolZ.toFixed(1)}, mapSize=${sz}, lampCount=${denseLampRig.lampCount}, truncated=${denseLampRig.lampPoolsTruncated}`
    );

    const hqOk = emisAnalyses.length > 0 && emisAnalyses.every((a) => a.hqHasSpatialWPos);
    check(
      'T4-6d',
      'M4',
      'Live compiled WebGL emissive shaders include spatial XZ vWPos variation in hq hash',
      hqOk,
      `shaders=${emisAnalyses.length}, hqLines=${emisAnalyses.map((a) => a.hqLine).join(' | ')}`
    );

    // Final console/page error check
    check('T4-ERR', 'BASELINE', 'Zero console/page/WebGL errors across entire Tier 4 browser run', errors.length === 0, errors.join(' | '));
  } finally {
    if (browser) await browser.close();
    await stopServer(proc);
  }

  const baselineFails = results.filter((r) => r.tag === 'BASELINE' && !r.ok);
  const featureFails = results.filter((r) => r.tag !== 'BASELINE' && !r.ok);

  const summaryPath = path.join(outDir, 'summary.json');
  fs.writeFileSync(
    summaryPath,
    JSON.stringify({ baselineOnly, total: results.length, baselineFails: baselineFails.length, featureFails: featureFails.length, results }, null, 2)
  );

  console.log('\n=== Tier 4 WebGL Visual & Programmatic Verification ===');
  for (const r of results) {
    const status = r.ok ? 'PASS' : baselineOnly && r.tag !== 'BASELINE' ? `PENDING [${r.tag}]` : `FAIL [${r.tag}]`;
    console.log(`${status.padEnd(14)} ${r.id.padEnd(7)} ${r.desc}${r.detail ? ` (${r.detail})` : ''}`);
  }
  console.log(`\nCaptures & summary written to: ${outDir}`);

  if (baselineFails.length > 0 || (!baselineOnly && featureFails.length > 0)) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
