/**
 * Water: depth-banded turquoise → cobalt surface with animated ripples, sun glints and
 * shoreline foam. Depth (tiles from shore, + bathymetry bonus over deep_water) comes from the blurred
 * signed shore-distance field in terrainField.ts
 * and is passed through the GeoBatch `e` channel (aEmis attribute).
 */
import * as THREE from 'three';
import { MAP_SIZE, type MapPreset, type Tile, type WorldClimate } from '../types.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBuildContext } from './chunkTypes.ts';
import type { GeoBatch } from './geoKit.ts';
import { getClimateWaterPalette } from './climatePalettes.ts';
import { perfOn } from './perf/perfFlags.ts';
import { CHUNK, SEA_RISE_MAX_Y, WATER_Y, isWaterTile } from './coords3d.ts';
import { shoreSdfAt, waterDepthAt } from './terrainField.ts';
import { getHourUniform, getNightUniform, getSideShadeUniform, getTimeUniform, getWeatherUniforms, patchFocusDim } from './materials3d.ts';
import { buildReflectionSampler } from './water/shoreReflect.ts';
import { emitMountainStreamsChunk } from './water/mountainStreams.ts';
import { emitReservoirChunk } from './water/reservoir.ts';
import { shoreTrimmer } from './water/shoreLine.ts';

export {
  MAX_MOUNTAIN_STREAMS,
  MIN_SOURCE_ELEVATION,
  MIN_SOURCE_SPACING,
  WATERFALL_CLIFF_CLEARANCE,
  getMountainStreams,
  isStreamableHighlandTile,
  resetMountainStreamCache,
  takeMountainStreamDirtyChunks,
  traceMountainStreams,
  type MountainStream,
  type WaterfallDrop,
} from './water/mountainStreams.ts';
export {
  MIN_RESERVOIR_Y,
  getReservoirDepth,
  isReservoirTile,
  resolveReservoirSurfaceY,
  type ReservoirTileFields,
} from './water/reservoir.ts';

/**
 * Far water LOD (renderer chunks only: the water batch carries `lodNear`/`lodFar`, see `GeoBatch.enableLod`).
 * Tiles are classified by their minimum sampled depth:
 *  - shore (< FAR_SHORE_DEPTH: foam, swash, surf line) stay in `core`, identical in both LODs;
 *  - mid (shelf lip and drop-off, depth < FAR_OPEN_DEPTH) that are 4x4 near are 2x2 in the far LOD;
 *  - open (>= FAR_OPEN_DEPTH: past every depth-banded shader feature and the reflection tint) are greedily merged
 *    into rectangles whose two triangles reproduce the sampled depth field within FAR_DEPTH_TOL.
 * The fine near triangles of any tile that is replaced go to `lodNear`, so the near draw range holds exactly the
 * triangles the plain build emits. Plain batches (tests, tools) and `perfAB.farWater = false` keep that output.
 */
export const FAR_SHORE_DEPTH = 1.0;
export const FAR_OPEN_DEPTH = 4.2;
export const FAR_DEPTH_TOL = 0.1;

interface WaterTile {
  tx: number;
  ty: number;
  sub: number;
  dep: number[];
  /** 0 = shore / keep in core, 1 = mid (far 2x2), 2 = open (merge candidate) */
  kind: 0 | 1 | 2;
}

/** World units each merged far open-water rectangle overlaps its neighbours (~0.25 px at zoom 0.75). */
const FAR_RECT_OVERLAP = 0.01;
/** World units a 1x1 or 2x2 near water tile grows past its edge so no sky shows between it and a finer neighbour. */
export const NEAR_WATER_SEAM_OVERLAP = 0.006;

export function buildWaterChunk(ctx: ChunkBuildContext): void {
  const { tiles, mesh, x0, y0, x1, y1 } = ctx;
  const w = ctx.batches.water;
  // Far LOD needs LOD children on the water batch. Renderer chunks enable them on the ground batch (terrain LOD)
  // but not (yet) on water in makeBatches, so enable them here for such chunks; plain batches stay plain.
  const lod = perfOn('farWater') ? (w.lodNear ? w : ctx.batches.ground.lodNear ? w.enableLod() : null) : null;
  // Vertex colour carries the fake building-reflection tint (premultiplied by strength); black = none.
  const refl = buildReflectionSampler(tiles, x0, y0, x1, y1);
  const tint: [number, number, number] = [0, 0, 0];
  const push = (b: GeoBatch, x: number, z: number, dep: number): void => {
    if (refl && refl(x, z, tint)) b.pushVertex(x, WATER_Y, z, 0, 1, 0, tint[0], tint[1], tint[2], dep);
    else b.pushVertex(x, WATER_Y, z, 0, 1, 0, 0, 0, 0, dep);
  };
  const emitGrid = (b: GeoBatch, tx: number, ty: number, sub: number, depAt: (i: number, j: number) => number): void => {
    const step = 1 / sub;
    // A tile subdivided 1x1 or 2x2 meets finer neighbours (depth picks 1, 2 or 4): its long edge passes the vertices the
    // finer tile puts on that edge (a T-junction), and rasterising the two leaves sub-pixel gaps that let the sky show
    // through as thin white dashes once the image is multisampled. Growing the coarse tile's outer edge by a hair of
    // coplanar overlap into the neighbouring water closes them (same trick as the far merged rectangles).
    const grow = sub < 4 ? NEAR_WATER_SEAM_OVERLAP : 0;
    for (let sz = 0; sz < sub; sz++) {
      for (let sx = 0; sx < sub; sx++) {
        const ax = tx + sx * step - (sx === 0 ? grow : 0), az = ty + sz * step - (sz === 0 ? grow : 0);
        const bx = tx + (sx + 1) * step + (sx === sub - 1 ? grow : 0), bz = ty + (sz + 1) * step + (sz === sub - 1 ? grow : 0);
        const da = depAt(sx, sz), db = depAt(sx + 1, sz), dc = depAt(sx + 1, sz + 1), dd = depAt(sx, sz + 1);
        push(b, ax, az, da); push(b, ax, bz, dd); push(b, bx, bz, dc);
        push(b, ax, az, da); push(b, bx, bz, dc); push(b, bx, az, db);
      }
    }
  };
  const list: WaterTile[] = [];
  // Shallows are measured from the shoreline as drawn (corners of the tile staircase cut off), see water/shoreLine.ts
  const trimmer = shoreTrimmer(tiles, mesh, x0, y0, x1, y1);
  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      const t = tiles[ty][tx];
      // Only render ocean/sea water and elevation-0 canals here;
      // elevation >= 1 canals & drawbridges render recessed gGlass water in M1 at tileBaseY(t) + 0.016.
      if (!isWaterTile(t) && !(t.structure === 'canal' && t.elevation === 0)) continue;
      // Smooth (blurred signed-distance) depth so shelves follow rounded iso-contours instead of tile steps.
      const dC = waterDepthAt(tiles, mesh, tx + 0.5, ty + 0.5);
      const hasRefl = refl ? refl(tx + 0.5, ty + 0.5, tint) : false;
      const SUB = dC > 6.6 ? (hasRefl ? 2 : 1) : dC > 3.9 ? 2 : 4;
      const step = 1 / SUB;
      const trim = SUB === 4 ? trimmer(tx, ty) : null;
      const dep: number[] = [];
      let mn = Infinity;
      for (let j = 0; j <= SUB; j++) {
        for (let i = 0; i <= SUB; i++) {
          const x = tx + i * step, z = ty + j * step;
          const d = waterDepthAt(tiles, mesh, x, z) - (trim ? trim(x, z, shoreSdfAt(tiles, mesh, x, z)) : 0);
          dep.push(d);
          if (d < mn) mn = d;
        }
      }
      list.push({ tx, ty, sub: SUB, dep, kind: !lod || mn < FAR_SHORE_DEPTH ? 0 : mn < FAR_OPEN_DEPTH || hasRefl ? 1 : 2 });
    }
  }
  const merged = lod ? mergeOpenWater(tiles, mesh, list, x0, y0) : null;
  const near = lod ? lod.lodNear! : w;
  for (const wt of list) {
    const { tx, ty, sub, dep, kind } = wt;
    const depAt = (i: number, j: number): number => dep[j * (sub + 1) + i];
    if (lod && ((kind === 1 && sub === 4) || (kind === 2 && merged!.covered.has(ty * MAP_SIZE + tx)))) {
      // Replaced in the far LOD: fine triangles go to lodNear, in the original per-tile order.
      emitGrid(near, tx, ty, sub, depAt);
      near.useEmis = true;
      if (kind === 1) {
        emitGrid(lod.lodFar!, tx, ty, 2, (i, j) => depAt(i * 2, j * 2));
        lod.lodFar!.useEmis = true;
      }
    } else {
      emitGrid(w, tx, ty, sub, depAt);
      w.useEmis = true;
    }
  }
  if (merged) {
    const far = lod!.lodFar!;
    for (const r of merged.rects) {
      // Grown by FAR_RECT_OVERLAP on every side: a big quad's edge passes the vertices its finer neighbours put on
      // that edge (a T-junction), and rounding then leaves pixel cracks along it. Water is a flat, opaque plane and
      // these rectangles are open water, so a hair of coplanar overlap into neighbouring water hides nothing.
      const ax = r.i0 - FAR_RECT_OVERLAP, az = r.j0 - FAR_RECT_OVERLAP, bx = r.i1 + FAR_RECT_OVERLAP, bz = r.j1 + FAR_RECT_OVERLAP;
      if (r.diag) {
        push(far, ax, az, r.a); push(far, ax, bz, r.d); push(far, bx, bz, r.c);
        push(far, ax, az, r.a); push(far, bx, bz, r.c); push(far, bx, az, r.b);
      } else {
        push(far, ax, az, r.a); push(far, ax, bz, r.d); push(far, bx, az, r.b);
        push(far, ax, bz, r.d); push(far, bx, bz, r.c); push(far, bx, az, r.b);
      }
      far.useEmis = true;
    }
  }
  // Elevated impounded reservoirs (`reservoirDepth > 0`, Phase 4 B3 hydro_dam hook) + dynamic mountain streams & waterfalls.
  emitReservoirChunk(ctx, refl);
  emitMountainStreamsChunk(ctx);
}

interface MergedWater {
  covered: Set<number>;
  rects: { i0: number; j0: number; i1: number; j1: number; a: number; b: number; c: number; d: number; diag: boolean }[];
}

/**
 * Greedy rectangle merge of the open-water tiles of one chunk (world tile units). A rectangle is accepted when the
 * depth field, sampled every half tile over it, stays within FAR_DEPTH_TOL of the two-triangle surface through its
 * corner depths (either diagonal), so the far quad shades like the fine grid.
 */
function mergeOpenWater(tiles: Tile[][], mesh: TerrainMeshCache, list: WaterTile[], x0: number, y0: number): MergedWater {
  const open = new Map<number, true>();
  for (const t of list) if (t.kind === 2) open.set(t.ty * MAP_SIZE + t.tx, true);
  const used = new Set<number>();
  const memo = new Map<number, number>();
  const D = (hx: number, hz: number): number => {
    const k = hz * 4096 + hx;
    let v = memo.get(k);
    if (v === undefined) {
      v = waterDepthAt(tiles, mesh, hx / 2, hz / 2);
      memo.set(k, v);
    }
    return v;
  };
  // Returns 1 / 0 for the diagonal that fits, -1 for none. Rectangle in tile coords [i0,i1] x [j0,j1].
  const fit = (i0: number, j0: number, i1: number, j1: number): number => {
    const a = D(i0 * 2, j0 * 2), b = D(i1 * 2, j0 * 2), c = D(i1 * 2, j1 * 2), d = D(i0 * 2, j1 * 2);
    const W = i1 - i0, H = j1 - j0;
    for (const dg of [1, 0]) {
      let ok = true;
      for (let j = j0 * 2; ok && j <= j1 * 2; j++) {
        for (let i = i0 * 2; i <= i1 * 2; i++) {
          const u = (i / 2 - i0) / W, v = (j / 2 - j0) / H;
          let lin: number;
          if (dg === 1) lin = u <= v ? a + (d - a) * v + (c - d) * u : a + (b - a) * u + (c - b) * v;
          else lin = u + v <= 1 ? a + (b - a) * u + (d - a) * v : c + (d - c) * (1 - u) + (b - c) * (1 - v);
          if (Math.abs(lin - D(i, j)) > FAR_DEPTH_TOL) { ok = false; break; }
        }
      }
      if (ok) return dg;
    }
    return -1;
  };
  const free = (tx: number, ty: number): boolean => {
    const k = ty * MAP_SIZE + tx;
    return open.has(k) && !used.has(k);
  };
  const out: MergedWater = { covered: new Set(), rects: [] };
  const y1 = y0 + CHUNK, x1 = x0 + CHUNK;
  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      if (!free(tx, ty)) continue;
      let dg = fit(tx, ty, tx + 1, ty + 1);
      if (dg < 0) continue; // stays a fine tile in core
      let ex = tx + 1, ey = ty + 1;
      for (let grow = true; grow; ) {
        grow = false;
        if (ex < x1) {
          let all = true;
          for (let j = ty; j < ey && all; j++) all = free(ex, j);
          if (all) {
            const g = fit(tx, ty, ex + 1, ey);
            if (g >= 0) { ex++; dg = g; grow = true; }
          }
        }
        if (ey < y1) {
          let all = true;
          for (let i = tx; i < ex && all; i++) all = free(i, ey);
          if (all) {
            const g = fit(tx, ty, ex, ey + 1);
            if (g >= 0) { ey++; dg = g; grow = true; }
          }
        }
      }
      for (let j = ty; j < ey; j++) {
        for (let i = tx; i < ex; i++) {
          const k = j * MAP_SIZE + i;
          used.add(k);
          out.covered.add(k);
        }
      }
      out.rects.push({
        i0: tx, j0: ty, i1: ex, j1: ey,
        a: D(tx * 2, ty * 2), b: D(ex * 2, ty * 2), c: D(ex * 2, ey * 2), d: D(tx * 2, ey * 2),
        diag: dg === 1,
      });
    }
  }
  return out;
}

let waterMat: THREE.MeshStandardMaterial | null = null;
/** Live normalized horizontal vector pointing toward the camera (updated every frame, including mid-rotation tween). */
const camTowardUniform = { value: new THREE.Vector2(Math.SQRT1_2, Math.SQRT1_2) };
/** Live world XZ look target under the camera, so sun-path reflections stay view-centered across Q/E rotations. */
const camTargetUniform = { value: new THREE.Vector2(0, 0) };

function toLinColor(srgb: readonly [number, number, number]): THREE.Vector3 {
  return new THREE.Vector3(Math.pow(srgb[0], 2.2), Math.pow(srgb[1], 2.2), Math.pow(srgb[2], 2.2));
}

const initWaterPal = getClimateWaterPalette('temperate');
const waterUniforms = {
  uWSand: { value: toLinColor(initWaterPal.sand) },
  uWShallow: { value: toLinColor(initWaterPal.shallow) },
  uWLagoon: { value: toLinColor(initWaterPal.lagoon) },
  uWShelf: { value: toLinColor(initWaterPal.shelf) },
  uWMid: { value: toLinColor(initWaterPal.mid) },
  uWDeep: { value: toLinColor(initWaterPal.deep) },
  uWAbyss: { value: toLinColor(initWaterPal.abyss) },
  uReefBoost: { value: initWaterPal.reefStrength },
  /** 1 = the trimmed (calmer) reef boosts, 0 = the old ones; follows `__perfAB.waterSatCap` (see setWaterClimate). */
  uWCalm: { value: perfOn('waterSatCap') ? 1 : 0 },
  uMapSeed: { value: 0.2026 },
  /** 1 = vivid nighttime harbor light reflections on bridges/piers/towers (`__perfAB.nightWaterReflect`). */
  uNightRefl: { value: perfOn('nightWaterReflect') ? 1 : 0 },
  /** 0..1 storm rain & overcast cloud cover from active Weather3D state. */
  uWaterRain: { value: 0 },
  uWaterOvercast: { value: 0 },
  uWaterSwell: { value: 0 },
  /** 0..1 normalized sea-level rise (`clamp(seaLevelCm / 150, 0, 1)`). */
  uSeaRise: { value: 0 },
  /** 1 = open-water waves, mottling, glint and the dusk / moonlit sea (`__perfAB.gfxWater`); 0 = the flat surface. */
  uWGfx: { value: perfOn('gfxWater') ? 1 : 0 },
};

/** Current state of the `gfxWater` shader switch (1 = on). */
export function getWaterGfx(): number {
  return waterUniforms.uWGfx.value;
}

export function setWaterWeather(rain: number, overcast: number, swell = 0): void {
  waterUniforms.uWaterRain.value = Number.isFinite(rain) ? Math.min(1, Math.max(0, rain)) : 0;
  waterUniforms.uWaterOvercast.value = Number.isFinite(overcast) ? Math.min(1, Math.max(0, overcast)) : 0;
  waterUniforms.uWaterSwell.value = Number.isFinite(swell) ? Math.min(1, Math.max(0, swell)) : 0;
}

export function setWaterSeaRise(seaLevelCm: number): number {
  const norm = Number.isFinite(seaLevelCm) ? Math.min(1, Math.max(0, seaLevelCm / 150)) : 0;
  waterUniforms.uSeaRise.value = norm;
  return norm * SEA_RISE_MAX_Y;
}

export function getWaterSeaRise(): number {
  return waterUniforms.uSeaRise.value;
}

export function getWaterWeather(): { rain: number; overcast: number; swell: number; seaRise: number } {
  return {
    rain: waterUniforms.uWaterRain.value,
    overcast: waterUniforms.uWaterOvercast.value,
    swell: waterUniforms.uWaterSwell.value,
    seaRise: waterUniforms.uSeaRise.value,
  };
}

export function setWaterNightReflect(on: boolean): void {
  waterUniforms.uNightRefl.value = on ? 1 : 0;
}

export function setWaterCameraDir(dx: number, dz: number, targetX?: number, targetZ?: number): void {
  const len = Math.hypot(dx, dz) || 1;
  camTowardUniform.value.set(dx / len, dz / len);
  if (typeof targetX === 'number' && Number.isFinite(targetX) && typeof targetZ === 'number' && Number.isFinite(targetZ)) {
    camTargetUniform.value.set(targetX, targetZ);
  }
}

let lastWaterClimateKey = '';

/** Shifts water bathymetry hues and coral-reef vibrancy to match the active world climate & map preset. */
export function setWaterClimate(climate: WorldClimate = 'temperate', preset?: MapPreset, worldSeed = 2026): void {
  const calm = perfOn('waterSatCap') ? 1 : 0;
  // read every frame, ahead of the unchanged-climate early return, so __perfAB.gfxWater flips live
  waterUniforms.uWGfx.value = perfOn('gfxWater') ? 1 : 0;
  const seedKey = Number.isFinite(worldSeed) ? Math.abs(Math.floor(worldSeed)) % 10000 : 2026;
  const key = `${climate}|${preset ?? ''}|${seedKey}|${calm}`;
  if (key === lastWaterClimateKey) return;
  lastWaterClimateKey = key;
  const pal = getClimateWaterPalette(climate, preset);
  const setLin = (u: THREE.Vector3, c: readonly [number, number, number]): void => {
    u.set(Math.pow(c[0], 2.2), Math.pow(c[1], 2.2), Math.pow(c[2], 2.2));
  };
  setLin(waterUniforms.uWSand.value, pal.sand);
  setLin(waterUniforms.uWShallow.value, pal.shallow);
  setLin(waterUniforms.uWLagoon.value, pal.lagoon);
  setLin(waterUniforms.uWShelf.value, pal.shelf);
  setLin(waterUniforms.uWMid.value, pal.mid);
  setLin(waterUniforms.uWDeep.value, pal.deep);
  setLin(waterUniforms.uWAbyss.value, pal.abyss);
  waterUniforms.uReefBoost.value = pal.reefStrength;
  waterUniforms.uWCalm.value = calm;
  waterUniforms.uMapSeed.value = (seedKey + 1) * 0.0137;
}

export function getWaterClimateState(): { reefBoost: number; mapSeed: number; lagoon: [number, number, number]; calm: number } {
  const lg = waterUniforms.uWLagoon.value;
  return {
    reefBoost: waterUniforms.uReefBoost.value,
    mapSeed: waterUniforms.uMapSeed.value,
    lagoon: [lg.x, lg.y, lg.z],
    calm: waterUniforms.uWCalm.value,
  };
}

export function getWaterMaterial(): THREE.MeshStandardMaterial {
  if (waterMat) return waterMat;
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.22, metalness: 0.05, vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = getTimeUniform();
    shader.uniforms.uNight = getNightUniform();
    shader.uniforms.uHour = getHourUniform();
    shader.uniforms.uCamToward = camTowardUniform;
    shader.uniforms.uCamTarget = camTargetUniform;
    shader.uniforms.uWSand = waterUniforms.uWSand;
    shader.uniforms.uWShallow = waterUniforms.uWShallow;
    shader.uniforms.uWLagoon = waterUniforms.uWLagoon;
    shader.uniforms.uWShelf = waterUniforms.uWShelf;
    shader.uniforms.uWMid = waterUniforms.uWMid;
    shader.uniforms.uWDeep = waterUniforms.uWDeep;
    shader.uniforms.uWAbyss = waterUniforms.uWAbyss;
    shader.uniforms.uReefBoost = waterUniforms.uReefBoost;
    shader.uniforms.uWCalm = waterUniforms.uWCalm;
    shader.uniforms.uMapSeed = waterUniforms.uMapSeed;
    shader.uniforms.uNightRefl = waterUniforms.uNightRefl;
    const wx = getWeatherUniforms();
    shader.uniforms.uCloud = wx.uCloud;
    shader.uniforms.uLightning = wx.uLightning;
    shader.uniforms.uWinter = wx.uWinter;
    shader.uniforms.uWaterSun = getSideShadeUniform();
    shader.uniforms.uWaterRain = waterUniforms.uWaterRain;
    shader.uniforms.uWaterOvercast = waterUniforms.uWaterOvercast;
    shader.uniforms.uWaterSwell = waterUniforms.uWaterSwell;
    shader.uniforms.uSeaRise = waterUniforms.uSeaRise;
    shader.uniforms.uWGfx = waterUniforms.uWGfx;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aEmis;\nuniform float uTime;\nuniform float uSeaRise;\nuniform float uWaterSwell;\nvarying float vDepth;\nvarying vec3 vWPos;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nfloat isOcean = step(transformed.y, 0.0);\ntransformed.y += uSeaRise * 0.075 * isOcean;\nvec3 wPosTmp = (modelMatrix * vec4(transformed, 1.0)).xyz;\nfloat swEnv = uWaterSwell * 0.042 * smoothstep(0.4, 2.2, aEmis) * isOcean;\ntransformed.y += (sin(dot(wPosTmp.xz, vec2(0.48, 0.26)) + uTime * 2.1) + 0.55 * sin(dot(wPosTmp.xz, vec2(-0.22, 0.41)) + uTime * 1.65)) * 0.65 * swEnv;\nvDepth = aEmis;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      // vertex colour is the reflection tint here, not a multiplier on the water colour
      .replace('#include <color_fragment>', '')
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uNight;
uniform float uHour;
uniform vec2 uCamToward;
uniform vec2 uCamTarget;
uniform vec3 uWSand;
uniform vec3 uWShallow;
uniform vec3 uWLagoon;
uniform vec3 uWShelf;
uniform vec3 uWMid;
uniform vec3 uWDeep;
uniform vec3 uWAbyss;
uniform float uReefBoost;
uniform float uWCalm;
uniform float uMapSeed;
uniform float uNightRefl;
uniform float uCloud;
uniform float uLightning;
uniform float uWinter;
uniform float uWaterRain;
uniform float uWaterOvercast;
uniform float uWaterSwell;
uniform float uSeaRise;
uniform vec3 uWaterSun;
uniform float uWGfx;
varying float vDepth;
varying vec3 vWPos;
float wHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wNoise(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*f*(f*(f*6.0-15.0)+10.0);
  return mix(mix(wHash(i),wHash(i+vec2(1,0)),f.x), mix(wHash(i+vec2(0,1)),wHash(i+vec2(1,1)),f.x), f.y); }
// wNoise with its analytic slope: x = value, yz = d/dp
vec3 wNoiseD(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); vec2 u=f*f*f*(f*(f*6.0-15.0)+10.0); vec2 du=30.0*f*f*(f*(f-2.0)+1.0);
  float a=wHash(i), b=wHash(i+vec2(1,0)), c=wHash(i+vec2(0,1)), d=wHash(i+vec2(1,1));
  float k=a-b-c+d;
  return vec3(a+(b-a)*u.x+(c-a)*u.y+k*u.x*u.y, du*vec2(b-a+k*u.y, c-a+k*u.x)); }
// One wave train travelling along the unit vector dir, its crests drawn out sideways. xy = world slope, z = slope along dir.
vec3 wWave(vec2 p, vec2 dir, float fAlong, float fCrest, float drift){
  vec2 side = vec2(-dir.y, dir.x);
  vec3 n = wNoiseD(vec2(dot(p, side) * fCrest, dot(p, dir) * fAlong - drift));
  return vec3(side * (n.y * fCrest / fAlong) + dir * n.z, n.z); }
// A long swell and two crossing ripple trains. flip = (1,1) puts the crests across the view for camera turns 0 and 2,
// (-1,1) for turns 1 and 3. xy = world slope, z = how far the face tips toward the sky.
vec3 wSea(vec2 p, vec2 flip, float swellFade, float ripFade){
  vec3 s = wWave(p, vec2(0.423, 0.906) * flip, 0.74, 0.27, uTime * 0.11);
  vec3 a = vec3(0.0), b = vec3(0.0);
  if (ripFade > 0.001) {
    a = wWave(p, vec2(0.515, 0.857) * flip, 2.30, 1.15, uTime * 0.24);
    b = wWave(p, vec2(0.934, 0.358) * flip, 3.10, 1.75, uTime * 0.28);
  }
  return vec3(s.xy * 0.7 * swellFade + (a.xy + b.xy * 0.6) * ripFade, s.z * 0.68 * swellFade + (a.z * 0.56 + b.z * 0.38) * ripFade); }`
      )
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        `float dep = max(vDepth, 0.0);
float pxW = length(fwidth(vWPos.xz));
float zoomFade = 1.0 - smoothstep(0.022, 0.036, pxW);
// Match lighting.ts golden-hour & dawn phase weights so shallows and surf foam harmonize warmly without going muddy
float dayMod = fract(uHour / 24.0);
float goldW = smoothstep(0.56, 0.67, dayMod) * (1.0 - smoothstep(0.695, 0.785, dayMod)) * (1.0 - uNight);
float dawnW = smoothstep(0.08, 0.17, dayMod) * (1.0 - smoothstep(0.20, 0.29, dayMod)) * (1.0 - uNight);
float warmSun = clamp(goldW + dawnW * 0.82, 0.0, 1.0);
// Screen-aligned horizontal camera basis (tracks 90° turns & rotation tween continuously)
vec2 camFwd = length(uCamToward) > 1e-6 ? normalize(uCamToward) : vec2(0.7071, 0.7071);
vec2 camRight = vec2(camFwd.y, -camFwd.x);
float rx = dot(vWPos.xz, camRight);
float ry = dot(vWPos.xz, camFwd);
// Gentle low-frequency wobble + submerged sandbar shoals so bathymetry reads as organic reefs & sandbanks
float nW = wNoise(vWPos.xz * 0.42 + vec2(uTime * 0.025, -uTime * 0.02));
float nW2 = wNoise(vWPos.xz * 1.15 - vec2(uTime * 0.04, uTime * 0.03));
float sandbar = wNoise(vWPos.xz * 0.68 + vec2(4.2, -2.7));
float depW = dep + (nW - 0.5) * 0.36 + (nW2 - 0.5) * 0.12 - (sandbar - 0.5) * 0.20 * (1.0 - smoothstep(0.55, 1.75, dep));
vec3 cFoam = pow(vec3(0.975, 0.996, 0.994), vec3(2.2));
vec3 cSand = uWSand;
vec3 cShallow = uWShallow;
vec3 cLagoon = uWLagoon;
vec3 cShelf = uWShelf;
vec3 cMid = uWMid;
vec3 cDeep = uWDeep;
vec3 cAbyss = uWAbyss;
// Harmonize golden-hour/dawn bathymetry: luminous warm sand & aquamarine shallows against deep sapphire-cobalt bay
if (warmSun > 0.001) {
  cSand = mix(cSand, cSand * vec3(1.06, 1.00, 0.90), warmSun * 0.50);
  cShallow = mix(cShallow, cShallow * vec3(1.04, 1.05, 0.96), warmSun * 0.45);
  cLagoon = mix(cLagoon, cLagoon * vec3(0.96, 1.05, 1.01), warmSun * 0.45);
  cShelf = mix(cShelf, cShelf * vec3(0.96, 1.02, 1.05), warmSun * 0.40);
  cDeep = mix(cDeep, cDeep * vec3(0.95, 0.97, 1.08), warmSun * 0.45);
  cAbyss = mix(cAbyss, cAbyss * vec3(0.94, 0.96, 1.10), warmSun * 0.45);
}
// [ad11] Open sea: the capped deep blues render as ink. The grade's contrast (about 1.08 x - 0.04) takes any linear
// channel under ~0.04 to zero, so the red of the deep colours was clipped (S = 1.0, one flat royal blue) and the
// mottling below had nothing to show in. Lift them (red most, blue least) so the deep keeps a cooler, cyan-leaning
// petrol blue with its swell and current tint visible. Night keeps the old navy, so the sea stays darker than the land.
// The turquoise shelf and lagoon are not touched; the lifted luma order stays shelf > mid > deep > abyss.
if (uWCalm > 0.5) {
  float seaDay = 1.0 - uNight;
  cMid *= mix(vec3(1.0), vec3(1.5, 1.1, 1.0), seaDay);
  cDeep *= mix(vec3(1.0), vec3(3.4, 1.9, 1.6), seaDay);
  cAbyss *= mix(vec3(1.0), vec3(4.0, 2.1, 1.65), seaDay);
}
// Rich shallow golden sand -> crystal aquamarine -> glowing turquoise lagoon -> reef shelf -> cobalt -> navy abyss
vec3 wc = mix(cSand, cShallow, smoothstep(0.04, 0.44, depW));
wc = mix(wc, cLagoon, smoothstep(0.36, 0.98, depW));
wc = mix(wc, cShelf, smoothstep(0.90, 1.66, depW));
wc = mix(wc, cMid, smoothstep(1.56, 2.36, depW));
wc = mix(wc, cDeep, smoothstep(2.60, 3.78, depW));
wc = mix(wc, cAbyss, smoothstep(5.4, 9.4, depW));
// Warm sunlit shallow seabed sand-ripple mottling visible through clear shallows
float bedRipple = wNoise(vWPos.xz * 2.8 + vec2(nW * 1.4, -nW2 * 1.1));
float bedMask = smoothstep(0.02, 0.14, dep) * (1.0 - smoothstep(0.42, 0.92, dep));
wc = mix(wc, cSand * 1.05, bedRipple * bedMask * 0.24 * (1.0 - uNight * 0.78));
// Luminous pale-turquoise reef lip along the shelf drop-off (uWCalm = 1: the calmer 1.08 / 0.28 boost)
float lip = smoothstep(1.26, 1.56, depW) * (1.0 - smoothstep(1.56, 1.92, depW));
wc = mix(wc, cShallow * mix(1.18, 1.08, uWCalm), lip * mix(0.34, 0.28, uWCalm) * (1.0 - uNight * 0.65));
// Submerged glowing coral reef patches beneath shallow turquoise lagoons (amplified on Emerald Atoll & Tropical)
float reefGlowAmt = 0.0;
vec3 reefGlowCol = vec3(0.0);
if (uReefBoost > 0.02 && dep > 0.18 && dep < 3.6) {
  float reefMaxD = mix(2.25, 3.35, smoothstep(0.65, 1.0, uReefBoost));
  float reefDepthEnv = smoothstep(0.22, 0.56, dep) * (1.0 - smoothstep(reefMaxD * 0.62, reefMaxD, dep));
  vec2 rp = vWPos.xz + vec2(uMapSeed * 37.0, -uMapSeed * 23.0);
  float rLobe = wNoise(rp * 0.26 + vec2(nW * 0.45, -nW * 0.35));
  float rRidge = wNoise(rp * 0.76 + vec2(3.1, -5.4));
  float rHeads = wNoise(rp * 2.35 + vec2(-1.7, 4.2));
  float rField = rLobe * 0.56 + rRidge * 0.30 + rHeads * 0.14;
  float patchTh = mix(0.66, 0.54, smoothstep(0.35, 1.0, uReefBoost));
  float reefMask = smoothstep(patchTh - 0.07, patchTh + 0.11, rField) * reefDepthEnv * uReefBoost;
  float haloMask = smoothstep(patchTh - 0.16, patchTh - 0.01, rField) * (1.0 - reefMask) * reefDepthEnv * uReefBoost;
  float headBump = smoothstep(0.45, 0.85, rHeads) * (0.6 + 0.4 * zoomFade);
  float huePick = wNoise(rp * 0.92 + vec2(9.4, 2.8));
  vec3 cCoralWarm = pow(vec3(0.88, 0.36, 0.28), vec3(2.2));
  vec3 cCoralGold = pow(vec3(0.86, 0.62, 0.22), vec3(2.2));
  vec3 cCoralRose = pow(vec3(0.68, 0.28, 0.62), vec3(2.2));
  vec3 coralCol = huePick < 0.45
    ? mix(cCoralWarm, cCoralGold, huePick / 0.45)
    : mix(cCoralGold, cCoralRose, (huePick - 0.45) / 0.55);
  float clearT = clamp(1.0 - (dep - 0.35) / max(0.8, reefMaxD - 0.35), 0.0, 1.0);
  vec3 submergedCoral = mix(cLagoon * 0.82, coralCol * (0.72 + 0.45 * headBump), 0.58 + 0.32 * clearT);
  wc = mix(wc, cShallow * mix(1.18, 1.08, uWCalm), haloMask * 0.36 * (1.0 - uNight * 0.55));
  wc = mix(wc, submergedCoral, reefMask * (mix(0.48, 0.40, uWCalm) + mix(0.26, 0.22, uWCalm) * clearT) * (1.0 - uNight * 0.45));
  reefGlowAmt = reefMask * (mix(0.28, 0.22, uWCalm) + mix(0.42, 0.34, uWCalm) * clearT);
  reefGlowCol = mix(cShallow * 0.75, coralCol * 0.45 + cLagoon * 0.55, 0.5);
}
// Crisp sunlit underwater caustics in clear sand-to-turquoise shallows (daytime, near/mid zoom)
float c1 = wNoise(vWPos.xz * 3.5 + vec2(uTime * 0.25, -uTime * 0.18));
float c2 = wNoise(vWPos.xz * 4.3 + vec2(-uTime * 0.21, uTime * 0.23) + vec2(3.7, 1.9));
float cRaw = clamp(1.0 - abs(c1 - c2) * 3.0, 0.0, 1.0);
float caustic = cRaw * cRaw * cRaw;
float shallowMask = smoothstep(0.08, 0.32, dep) * (1.0 - smoothstep(0.95, 1.80, dep));
vec3 causticTint = mix(cShallow, vec3(0.95, 0.90, 0.68), warmSun * 0.35);
wc += causticTint * caustic * shallowMask * 0.22 * (1.0 - uNight) * (1.0 - uWaterOvercast * 0.85) * zoomFade;
// Slow, broad ripple swells
float n1 = wNoise(vWPos.xz * 0.9 + vec2(uTime * 0.12, uTime * 0.08));
wc *= 0.980 + n1 * 0.040;
// Long diagonal swell bands in open water
float swell = wNoise(vWPos.xz * vec2(0.5, 0.18) + vec2(uTime * (0.05 + uWaterSwell * 0.16), uTime * (0.03 + uWaterSwell * 0.09)));
wc *= mix(1.0, 0.93 + (0.11 + uWaterSwell * 0.16) * swell, smoothstep(1.6, 3.0, depW));
// [gfxWater] Open-water surface: a long swell and two crossing ripple trains, plus slow depth mottling.
// Each scale fades out before its waves get close to pixel size, so wide zoom never turns into grain or moire.
float gwSig = 0.0;    // signed wave slope: positive = a face catching the sky
float gwCrest = 0.0;  // 0..1 the brightest faces
float gwMot = 0.0;    // -1..1 very large light and dark patches
float gwRipFade = 0.0;
vec2 gwSlope = vec2(0.0);
if (uWGfx > 0.5) {
  float gwOpen = smoothstep(0.45, 2.4, depW);
  float gwPx = max(pxW, 1e-4);
  gwRipFade = smoothstep(3.0, 7.0, 0.85 / gwPx);
  float gwSwellFade = smoothstep(3.0, 7.0, 2.7 / gwPx);
  vec2 gwP = vWPos.xz + vec2(nW - 0.5, 0.5 - nW) * 0.85;
  // world-fixed waves would run up the screen after a quarter turn, so blend between the two sets as the view turns
  float gwTurn = dot(camFwd, vec2(0.7071, 0.7071));
  float gwEven = smoothstep(0.15, 0.85, gwTurn * gwTurn);
  vec3 gwW = vec3(0.0);
  if (gwEven > 0.001) gwW += wSea(gwP, vec2(1.0, 1.0), gwSwellFade, gwRipFade) * gwEven;
  if (gwEven < 0.999) gwW += wSea(gwP, vec2(-1.0, 1.0), gwSwellFade, gwRipFade) * (1.0 - gwEven);
  gwSlope = gwW.xy;
  gwSig = gwW.z;
  float gwRough = mix(0.30, 1.0, gwOpen) * (1.0 + uWaterSwell * 0.5 + uWaterRain * 0.2);
  wc *= 1.0 + clamp(gwSig, -1.0, 1.1) * 0.21 * gwRough;
  gwCrest = smoothstep(0.22, 1.15, gwSig) * gwOpen;
  vec3 gwSky = mix(vec3(0.090, 0.330, 0.600), vec3(0.300, 0.200, 0.230), warmSun);
  gwSky = mix(gwSky, vec3(0.200, 0.260, 0.330), uWaterOvercast * 0.8);
  // the pale crests are kept soft, and softer still zoomed out, where many parallel ones read as scratches
  wc = mix(wc, gwSky, gwCrest * 0.20 * gwRough * mix(0.45, 1.0, 1.0 - smoothstep(0.024, 0.05, gwPx)));
  // [ad11] a third, much larger scale (~25 tiles): broad regions that read as current and depth tint at wide zoom
  float gwBig = wNoise(vWPos.xz * vec2(0.046, 0.030) + vec2(uTime * 0.003 + uMapSeed * 13.0, -4.0));
  float gwM = gwBig * 0.34 + wNoise(vWPos.xz * 0.115 + vec2(uTime * 0.006 + uMapSeed * 19.0, 3.1)) * 0.44
    + wNoise(vWPos.xz * 0.31 + vec2(11.0, -uTime * 0.012)) * 0.22;
  gwMot = clamp((gwM - 0.5) * 2.7, -1.0, 1.0);
  wc *= 1.0 + vec3(0.14, 0.24, 0.15) * gwMot * gwOpen;
  // regional hue: teal where the field is low, indigo where it is high (value stays put)
  wc *= 1.0 + vec3(-0.07, 0.035, 0.05) * (gwBig - 0.5) * 2.0 * gwOpen * smoothstep(1.8, 3.4, depW);
}
// Faint daytime building reflections: vertical screen-space smear of nearby facade colour
float reflStrength = max(max(vColor.r, vColor.g), vColor.b);
{
  if (reflStrength > 0.002) {
    vec3 rc = pow(max(vColor / reflStrength, vec3(1e-5)), vec3(2.2));
    float st = wNoise(vec2(rx * 2.2, ry * 0.22) + vec2(uTime * 0.05, -uTime * 0.07));
    float st2 = wNoise(vec2(rx * 5.0, ry * 0.35) + vec2(-uTime * 0.09, uTime * 0.04));
    float streak = 0.45 + 0.4 * st + 0.25 * st2;
    float rfade = 1.0 - smoothstep(2.0, 4.15, dep);
    float offshore = smoothstep(0.9, 2.4, dep);
    vec3 rcDay = mix(rc, wc * 0.78, offshore * 0.75);
    vec3 warmReflTint = mix(vec3(1.0, 0.76, 0.62), vec3(1.10, 0.82, 0.48), clamp(goldW / max(goldW + dawnW, 1e-3), 0.0, 1.0));
    rcDay = mix(rcDay, rcDay * warmReflTint * 1.18, warmSun * 0.58 * (1.0 - uNight));
    wc = mix(wc, wc * 0.56 + rcDay * 0.60, clamp(reflStrength * streak * rfade * (0.78 + warmSun * 0.16), 0.0, 0.66));
    wc *= 1.0 - smoothstep(0.18, 0.65, reflStrength) * smoothstep(1.4, 2.8, dep) * 0.14 * (1.0 - uNight);
  }
}
// Animated coastal surf foam: sculpted breathing swash edge, crisp lacy foam webbing, and curling incoming surf crests
float n2 = wNoise(vWPos.xz * 2.4 + vec2(-uTime * 0.15, uTime * 0.13));
float n3 = wNoise(vWPos.xz * 0.95 + vec2(uTime * 0.06, uTime * 0.04));
float nCoast = wNoise(vWPos.xz * 0.36 + vec2(-uTime * 0.03, uTime * 0.02) + vec2(5.1, -3.4));
float nLace = wNoise(vWPos.xz * 4.6 + vec2(uTime * 0.20, -uTime * 0.16) + n2 * 1.35);
float nBubble = wNoise(vWPos.xz * 8.4 + vec2(-uTime * 0.26, uTime * 0.20));
float phase = n3 * 6.2831 + nCoast * 3.1415 + vWPos.x * 0.28 + vWPos.z * 0.19;
float lap = 0.5 + 0.5 * sin(uTime * 0.92 + phase);
// Crisp shoreline contact froth + organically scalloped breathing swash rim (expands slightly at King Tide / Sea Rise)
float foamEdge = 0.23 + uSeaRise * 0.14 + uWaterSwell * 0.06 + 0.17 * lap + (n2 - 0.5) * 0.16 + (nCoast - 0.5) * 0.08;
float foamCore = 1.0 - smoothstep(0.02, 0.14 + 0.05 * n2, dep);
float foamRim = (1.0 - smoothstep(foamEdge - 0.05, foamEdge + 0.04, dep))
  * smoothstep(foamEdge - 0.17, foamEdge - 0.06, dep);
// High-contrast lacy bubble webbing lets clear turquoise peek through (eliminates hazy grey edge at golden hour)
float laceCells = smoothstep(0.40, 0.74, nLace * 0.64 + nBubble * 0.36);
float laceBreak = mix(0.42, laceCells, zoomFade);
float washZone = (1.0 - smoothstep(foamEdge - 0.02, foamEdge + 0.48, dep)) * smoothstep(0.06, 0.20, dep);
float wash = washZone * laceBreak * (0.34 + 0.38 * (1.0 - lap));
// Two staggered incoming surf crests rolling shoreward across dep 0.18..1.38 with sharp white lip + lacy trailing tail
float waveCoord = dep * 0.94 + uTime * (0.19 + uWaterSwell * 0.12) + n3 * 0.48 + nCoast * 0.32 + (vWPos.x * 0.06 + vWPos.z * 0.045);
float wA = fract(waveCoord);
float wB = fract(waveCoord + 0.5);
float crestA = smoothstep(0.04, 0.10, wA) * (1.0 - smoothstep(0.10, 0.20, wA))
  + smoothstep(0.10, 0.18, wA) * (1.0 - smoothstep(0.18, 0.34, wA)) * laceBreak * 0.42;
float crestB = smoothstep(0.04, 0.10, wB) * (1.0 - smoothstep(0.10, 0.20, wB))
  + smoothstep(0.10, 0.18, wB) * (1.0 - smoothstep(0.18, 0.34, wB)) * laceBreak * 0.36;
float surfEnv = smoothstep(0.18, 0.38, dep) * (1.0 - smoothstep(0.88, 1.38, dep));
float crestBreak = smoothstep(0.24, 0.72, nCoast * 0.38 + n2 * 0.36 + nLace * 0.26);
float surfCrests = (crestA * 0.74 + crestB * 0.48) * surfEnv * crestBreak * (1.0 + uWaterSwell * 0.45) * (0.35 + 0.65 * zoomFade);
float whitecapEnv = smoothstep(0.25, 0.85, max(uWaterRain, uWaterSwell)) * smoothstep(1.25, 2.8, dep);
float whitecapNoise = wNoise(vWPos.xz * 2.1 + vec2(uTime * 0.42, -uTime * 0.34)) * 0.6 + wNoise(vWPos.xz * 5.2 + vec2(-uTime * 0.55, uTime * 0.45)) * 0.4;
float stormWhitecaps = smoothstep(0.60 - uWaterSwell * 0.12, 0.78 - uWaterSwell * 0.08, whitecapNoise) * whitecapEnv * (0.68 + uWaterSwell * 0.25) * (0.35 + 0.65 * zoomFade);
float foamAmt = clamp(max(foamCore * 0.92, foamRim * (0.76 + 0.24 * laceBreak)) + wash * 0.72 + surfCrests + stormWhitecaps, 0.0, 0.96);
// Warm sunlit ivory surf at golden hour; quiet moonlit slate-silver lace at night (never muddy grey or chalky white)
vec3 cFoamDay = mix(cFoam, cFoam * vec3(1.06, 0.99, 0.91), warmSun * 0.85);
vec3 cFoamLit = mix(cFoamDay, cFoam * vec3(0.44, 0.56, 0.80), uNight);
float foamVis = foamAmt * mix(1.0, 0.72, uNight);
wc = mix(wc, cFoamLit, foamVis);
if (uCloud > 0.001) {
  vec2 wcp = vWPos.xz * 0.032 + vec2(uTime * 0.021, uTime * 0.009);
  float wcn = wNoise(wcp) * 0.62 + wNoise(wcp * 2.3 + 7.1) * 0.38;
  wc *= 1.0 - uCloud * 0.28 * smoothstep(0.46, 0.68, wcn);
}
wc = mix(wc, wc * vec3(0.50, 0.64, 1.04), uNight);
vec4 diffuseColor = vec4(wc, opacity);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(mix(0.20, 0.18, uNight), 0.76, foamVis);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  float tt = uTime;
  float dn = max(vDepth, 0.0);
  // Daylight sparkle: rare, soft sun glints in the shallows + tiny foam-crest glints + subtle aerated foam scatter
  float sp = pow(max(wNoise(vWPos.xz * 7.0 + vec2(tt * 0.6, -tt * 0.4)), 1e-5), 28.0) * (0.085 + 0.03 * warmSun)
    * (1.0 - smoothstep(1.5, 4.0, dn)) * zoomFade * (1.0 - foamAmt * 0.65);
  float crestGlint = pow(max(wNoise(vWPos.xz * 9.5 + vec2(-tt * 0.55, tt * 0.48)), 1e-5), 16.0) * surfCrests * 0.075 * zoomFade;
  vec3 sunGlintCol = mix(vec3(1.0), vec3(1.08, 0.88, 0.62), warmSun);
  // Tiny sunlit scatter keeps aerated surf foam crisp in golden-hour seawall shadows (zero muddy grey edge)
  vec3 foamScatter = mix(vec3(0.028, 0.034, 0.038), vec3(0.052, 0.042, 0.026), warmSun) * foamAmt;
  // Night-skyline shimmer: domain-warped organic rippling light shafts & broken horizontal dashes (zero zebra striping)
  vec3 skylineShimmer = vec3(0.0);
  if (uNight > 0.01 && reflStrength > 0.005) {
    vec3 rc = pow(max(vColor / reflStrength, vec3(1e-5)), vec3(2.2));
    // 38°-rotated coordinate frame breaks axis alignment so neither grid artifacts nor diagonal wave gratings form
    vec2 rRot = vec2(rx * 0.788 - ry * 0.616, rx * 0.616 + ry * 0.788);
    // Low-frequency two-octave swell warp organically bends both lateral columns and horizontal ripple dashes
    float wWarp1 = wNoise(vec2(rx * 0.55, ry * 0.42) + vec2(tt * 0.07, -tt * 0.05));
    float wWarp2 = wNoise(rRot * 0.82 + vec2(-tt * 0.06, tt * 0.08) + vec2(3.1, -4.7));
    float latWarp = (wWarp1 - 0.5) * 0.85 + (wWarp2 - 0.5) * 0.45;
    float depWarp = (wWarp2 - 0.5) * 1.10 + (wWarp1 - 0.5) * 0.55;
    // Discrete vertical light columns beneath bright structures, letting dark harbor water breathe between shafts
    float colBroad = wNoise(vec2(rx * 1.65 + latWarp * 0.55, ry * 0.14) + vec2(tt * 0.03, -tt * 0.04));
    float colFine  = wNoise(vec2(rx * 3.85 + latWarp * 0.75, ry * 0.24) + vec2(-tt * 0.05, tt * 0.03) + vec2(7.3, 2.1));
    float colEnv   = smoothstep(0.18, 0.86, colBroad * 0.62 + colFine * 0.38);
    // Non-periodic domain-warped anisotropic noise dashes (irregularly broken horizontal water ripples)
    vec2 dashP1 = vec2(rx * 1.9 + latWarp * 1.15, ry * 4.4 + depWarp * 1.65) + vec2(tt * 0.16, -tt * 0.28);
    vec2 dashP2 = vec2(rx * 3.4 - latWarp * 0.90, ry * 7.6 - depWarp * 1.40) + vec2(-tt * 0.22, tt * 0.34) + vec2(5.4, 9.2);
    vec2 dashP3 = vec2(rRot.x * 2.6 + latWarp * 0.80, rRot.y * 5.2 + depWarp * 1.10) + vec2(tt * 0.12, tt * 0.20) + vec2(-2.9, 6.1);
    float d1 = wNoise(dashP1);
    float d2 = wNoise(dashP2);
    float d3 = wNoise(dashP3);
    float rippleBody  = smoothstep(0.24, 0.82, d1 * 0.56 + d3 * 0.44);
    float rs          = clamp(d1 * 0.45 + d2 * 0.55, 0.0, 1.0);
    float rippleSpark = rs * rs * rs;
    float mg          = clamp(wNoise(vec2(rx * 5.4 + latWarp, ry * 3.8 + depWarp) + vec2(-tt * 0.28, tt * 0.24)) * d2, 0.0, 1.0);
    float microGlint  = mg * mg * mg;
    // Soft perpendicular envelope: clean waterline separation + graceful offshore decay into broken ripples
    float shoreIn     = smoothstep(0.02, mix(0.32, 0.16, uNightRefl), dn);
    float shoreOutLin = 1.0 - smoothstep(0.25, 4.05, dn);
    float shoreOutOld = shoreOutLin * sqrt(max(shoreOutLin, 0.0));
    float reflFalloff = smoothstep(0.02, 0.42, reflStrength);
    float shoreOut    = mix(shoreOutOld, max(shoreOutOld, reflFalloff * 0.94), uNightRefl);
    float rfade       = shoreIn * shoreOut;
    float distBreak   = mix(smoothstep(0.4, 2.6, dn), smoothstep(0.72, 0.12, reflStrength), uNightRefl);
    float waveMod  = mix(0.18 + 0.82 * rippleBody, rippleBody * (0.25 + 0.75 * rippleSpark), distBreak * 0.65);
    // Authentic city-light palette: warm sodium amber + cool downtown ice-white + vivid waterfront/neon hues
    float colHue = wNoise(vec2(rx * 1.45 + latWarp * 0.30, ry * 0.10) + vec2(2.3, -1.7));
    float coolMix = clamp(smoothstep(0.46, 0.76, rc.b) * 0.72 + smoothstep(0.45, 0.82, colHue) * 0.35, 0.0, 1.0);
    vec3 warmAmber = vec3(1.00, 0.68, 0.28);
    vec3 coolIce   = vec3(0.76, 0.90, 1.00);
    vec3 nightPalette = mix(warmAmber, coolIce, coolMix);
    float rcMax = max(max(rc.r, rc.g), max(rc.b, 1e-3));
    vec3 rcHue = rc / rcMax;
    vec3 shimCol = mix(nightPalette, rcHue * mix(warmAmber, vec3(1.12), 0.62), mix(0.34, 0.62, uNightRefl));
    vec3 glintCol = mix(shimCol, vec3(1.0, 0.94, 0.80), 0.45);
    float colCore = colEnv * sqrt(max(colEnv, 0.0));
    float softShaft  = mix(0.14 + 0.86 * colEnv, 0.08 + 0.92 * colCore, uNightRefl * 0.65) * waveMod;
    float crispGlint = (0.35 + 0.65 * colEnv) * (rippleSpark * 0.42 + microGlint * 0.85) * zoomFade;
    float shimScale  = pow(max(reflStrength, 1e-5), mix(1.15, 0.96, uNightRefl)) * rfade * (1.0 - foamVis * 0.72);
    skylineShimmer = (shimCol * softShaft * mix(0.42, 0.58, uNightRefl) + glintCol * crispGlint * mix(0.34, 0.48, uNightRefl)) * shimScale;
  }
  // Capillary wave-broken Winter Aurora reflection on open clear Winter night water
  vec3 auroraRefl = vec3(0.0);
  if (uWinter > 0.15 && uNight > 0.25 && uWaterOvercast < 0.78 && dn > 0.6) {
    float aurVis = smoothstep(0.15, 0.65, uWinter) * smoothstep(0.25, 0.75, uNight) * (1.0 - smoothstep(0.15, 0.78, uWaterOvercast));
    float aurW1 = wNoise(vec2(rx * 0.14 + sin(ry * 0.08 + tt * 0.12) * 0.45, ry * 0.05) + vec2(tt * 0.04, -tt * 0.03));
    float aurW2 = wNoise(vec2(rx * 0.32 - tt * 0.06, ry * 0.22 + tt * 0.08));
    float curtain = smoothstep(0.42, 0.86, aurW1 * 0.65 + aurW2 * 0.35);
    float capBreak = smoothstep(0.28, 0.80, wNoise(vec2(rx * 2.1, ry * 5.2 + tt * 0.24)));
    float bandMix = wNoise(vec2(rx * 0.09 + tt * 0.025, ry * 0.11));
    vec3 cAur = pow(
      bandMix < 0.5
        ? mix(vec3(0.08, 0.72, 0.42), vec3(0.10, 0.56, 0.76), bandMix * 2.0)
        : mix(vec3(0.10, 0.56, 0.76), vec3(0.36, 0.18, 0.68), (bandMix - 0.5) * 2.0),
      vec3(2.2)
    );
    float openMask = smoothstep(0.6, 2.2, dn) * (1.0 - foamVis * 0.75) * (1.0 - clamp(reflStrength * 1.4, 0.0, 0.85));
    auroraRefl = cAur * (curtain * mix(0.45, capBreak, zoomFade) * aurVis * openMask * 0.11);
  }
  // Gentle shoreline ambient lamp dots & organic moonlit wave ripples (two 45°-offset octaves -> zero grid/L-shape artifacts)
  float shoreDev = 0.16 + 0.84 * clamp(reflStrength * 1.45, 0.0, 1.0);
  float lampN = wNoise(vec2(rx * 4.2, ry * 1.8) + vec2(tt * 0.22, 0.0)) * wNoise(vWPos.xz * 3.1 + vec2(-tt * 0.14, tt * 0.18));
  float lamp = pow(max(lampN, 1e-5), 6.0) * (1.0 - smoothstep(0.5, 4.0, dn)) * shoreDev * (0.35 + 0.65 * zoomFade);
  float moonN = wNoise(vec2(rx * 2.3, ry * 1.15) + vec2(-tt * 0.14, tt * 0.09)) * wNoise(vWPos.xz * 2.6 + vec2(tt * 0.08, -tt * 0.11));
  float moon = pow(max(moonN, 1e-5), 8.0) * zoomFade;
  float sunClear = 1.0 - uWaterOvercast * 0.85;
  vec3 sunPathGlow = vec3(0.0);
  if (warmSun > 0.01 && uNight < 0.95 && dn > 0.35) {
    vec2 sunDir = length(uWaterSun.xy) > 1e-4 ? normalize(uWaterSun.xy) : vec2(0.7071, 0.7071);
    vec2 acrossDir = vec2(-sunDir.y, sunDir.x);
    float acrossCoord = dot(vWPos.xz - uCamTarget, acrossDir) * 0.085 + (nW - 0.5) * 0.65;
    float corridor = exp(-acrossCoord * acrossCoord * 1.65);
    float waveSpark1 = wNoise(vec2(dot(vWPos.xz, acrossDir) * 3.8 + tt * 0.24, dot(vWPos.xz, sunDir) * 1.4 - tt * 0.32));
    float waveSpark2 = wNoise(vec2(dot(vWPos.xz, acrossDir) * 6.4 - tt * 0.31, dot(vWPos.xz, sunDir) * 2.2 + tt * 0.28));
    float glintBand = pow(clamp(waveSpark1 * 0.55 + waveSpark2 * 0.45, 0.0, 1.0), 7.5);
    float waterOpen = smoothstep(0.35, 1.6, dn) * (1.0 - foamVis * 0.85);
    vec3 ribbonCol = mix(vec3(1.04, 0.76, 0.62), vec3(1.14, 0.84, 0.46), clamp(goldW / max(goldW + dawnW, 1e-3), 0.0, 1.0));
    sunPathGlow = ribbonCol * (corridor * (0.018 + 0.62 * glintBand * (0.18 + 0.82 * zoomFade)) * waterOpen * warmSun * sunClear);
  }
  vec3 weatherSparks = vec3(0.0);
  if (uWaterRain > 0.02 && zoomFade > 0.01) {
    vec2 rp = vWPos.xz * 3.1;
    float rAcc = 0.0;
    for (int ri = 0; ri < 3; ri++) {
      vec2 rOff = rp + float(ri) * 0.37;
      vec2 cell = floor(rOff);
      float rh = wHash(cell + float(ri) * 17.3);
      vec2 ctr = cell + vec2(0.2 + 0.6 * rh, 0.2 + 0.6 * fract(rh * 19.7));
      float rh2 = wHash(cell * 1.37 + vec2(31.7, 11.3));
      float ph = fract(tt * (1.05 + 0.3 * rh2) + rh2 + float(ri) * 0.33);
      float dR = length(rOff - ctr);
      float dtR = (dR - ph * (0.36 + 0.09 * float(ri))) * 16.5;
      rAcc += exp(-(dtR * dtR)) * (1.0 - ph);
    }
    weatherSparks += mix(vec3(0.68, 0.82, 0.96), vec3(0.32, 0.42, 0.62), uNight) * (rAcc * uWaterRain * zoomFade * 0.24);
  }
  if (uLightning > 0.001) {
    float waveGlint = smoothstep(0.58, 0.92, wNoise(vWPos.xz * 2.4 + vec2(tt * 0.2, -tt * 0.16)));
    weatherSparks += vec3(0.72, 0.86, 1.06) * (uLightning * (0.28 + 0.72 * waveGlint) * 0.28);
  }
  // [gfxWater] sun / moon glint on the ripple crests, sky light on dusk water, a moonlit sea at night
  vec3 gwEm = vec3(0.0);
  if (uWGfx > 0.5) {
    float gwDeep = smoothstep(0.5, 2.2, dn) * (1.0 - foamVis);
    vec2 gwSun = length(uWaterSun.xy) > 1e-4 ? normalize(uWaterSun.xy) : vec2(-0.7071, -0.7071);
    // the glint gathers in a broad patch toward the sun, the same size on screen at every zoom
    float gwR = max(pxW, 1e-4) * 330.0;
    vec2 gwD = vWPos.xz - (uCamTarget + gwSun * gwR * 0.55);
    float glade = exp(-dot(gwD, gwD) / (gwR * gwR));
    float cluster = smoothstep(0.40, 0.78, wNoise(vWPos.xz * 0.62 + vec2(tt * 0.05, -tt * 0.07)));
    // thresholded crest faces are short dashes along the wave, never single-pixel speckle; gone at wide zoom
    float glint = smoothstep(0.62, 1.20, gwSig) * cluster * gwRipFade * (0.30 + 0.70 * glade) * gwDeep;
    float gwDay = 1.0 - uNight;
    vec3 gwSunCol = mix(vec3(0.72, 0.90, 1.00), vec3(1.10, 0.66, 0.34), warmSun);
    gwEm += gwDay * sunClear * gwSunCol * (glint * (0.15 - 0.03 * warmSun) + glade * gwDeep * (0.008 + 0.012 * gwCrest));
    // dawn and dusk: the low warm sun lights blue water very little, so add the sky it reflects
    gwEm += gwDay * warmSun * gwDeep * (vec3(0.020, 0.024, 0.048) * (1.0 + 0.45 * gwMot) + vec3(0.060, 0.030, 0.026) * gwCrest);
    // night: a dim moonlit surface with the same waves, held back inside the harbour light reflections
    float gwClear = 1.0 - clamp(reflStrength * 2.2, 0.0, 1.0) * 0.7;
    // kept low: the night grade (gfxLight) also lifts the sea, and it has to stay darker than the moonlit land
    gwEm += uNight * gwDeep * gwClear * (vec3(0.0015, 0.0048, 0.0132) * max(0.0, 1.0 + 0.55 * gwMot + 0.80 * clamp(gwSig, -1.0, 1.0))
      + vec3(0.040, 0.075, 0.145) * glint * sunClear + vec3(0.003, 0.007, 0.016) * glade);
  }
  totalEmissiveRadiance += (1.0 - uNight) * ((sp + crestGlint) * sunGlintCol * sunClear + foamScatter + reefGlowCol * reefGlowAmt * 0.16 + sunPathGlow)
    + uNight * (skylineShimmer + lamp * vec3(0.56, 0.30, 0.09) * 0.36 + moon * vec3(0.14, 0.22, 0.36) * sunClear + reefGlowCol * reefGlowAmt * 0.24)
    + auroraRefl
    + weatherSparks
    + gwEm;
}`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  float stormChop = 1.0 + uWaterRain * 0.65 + uWaterOvercast * 0.25 + uWaterSwell * 0.85;
  float damp = (1.0 - foamAmt * 0.65) * mix(1.0, 0.62, uNight) * stormChop;
  float sw1C = cos(dot(vWPos.xz, vec2(0.48, 0.26)) + uTime * 2.1);
  float sw2C = cos(dot(vWPos.xz, vec2(-0.22, 0.41)) + uTime * 1.65);
  float swD = uWaterSwell * 0.042 * smoothstep(0.4, 2.2, vDepth) * 0.65;
  vec2 swPert = vec2(sw1C * 0.48 - sw2C * 0.121, sw1C * 0.26 + sw2C * 0.2255) * swD;
  vec2 tilt;
  if (uWGfx > 0.5) {
    tilt = -gwSlope * 0.055;
  } else {
    float e = 0.08;
    vec2 p1 = vWPos.xz * 2.1 + vec2(uTime * 0.22, uTime * 0.14);
    vec2 p2 = vWPos.xz * 3.8 + vec2(-uTime * 0.26, uTime * 0.22);
    float w2 = 0.26 * zoomFade;
    float hC = wNoise(p1) * 0.74 + wNoise(p2) * w2;
    float hX = wNoise(p1 + vec2(e * 2.1, 0.0)) * 0.74 + wNoise(p2 + vec2(e * 3.8, 0.0)) * w2;
    float hZ = wNoise(p1 + vec2(0.0, e * 2.1)) * 0.74 + wNoise(p2 + vec2(0.0, e * 3.8)) * w2;
    tilt = vec2((hC - hX) * 0.095, (hC - hZ) * 0.095);
  }
  vec3 pert = vec3(tilt.x * damp + swPert.x, 0.0, tilt.y * damp + swPert.y);
  normal = normalize(normal + (viewMatrix * vec4(pert, 0.0)).xyz);
}`
      )
      .replace(
        '#include <fog_fragment>',
        `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  fogFactor *= clamp(1.0 - vWPos.y * 0.22, 0.48, 1.15);
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, clamp(fogFactor, 0.0, 1.0) );
#endif`
      );
    patchFocusDim(shader);
  };
  mat.customProgramCacheKey = () => 'iso-water-v11';
  waterMat = mat;
  return mat;
}
