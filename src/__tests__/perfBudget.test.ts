/**
 * Perf regression suite (perf-internals, see docs/features/perf-internals.md).
 *
 * 1. Whole-showcase triangle budget per layer for the near and the far LOD, measured offline with the renderer's
 *    own batch layout (`measureSceneBudget`). Budgets carry ~20-40% headroom for content growth; the LOD ratios
 *    below do not depend on content and catch a builder that bypasses the LOD split.
 * 2. The near LOD reproduces the full-detail (pre-LOD) build exactly, layer by layer: near-zoom visuals are
 *    unchanged by construction. Checked on a representative ~20% of chunks (every 5th plus the capture bookmarks:
 *    coast, downtown, bridges, wide centre) so the default suite builds the whole map only once.
 * 3. Shadow fitting / caster culling math (perf/shadowFit.ts).
 *
 * When content legitimately grows past a budget, re-run this file (it logs the table) and raise the number with
 * a note in the commit; do not raise a LOD ratio without checking the far view.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { preloadAllCatalogPacks } from '../render3d/buildings/catalogLoader.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { BUDGET_LAYERS, type BudgetLayer, type SceneBudget, formatSceneBudget, measureSceneBudget } from '../render3d/perf/sceneBudget.ts';
import {
  SUN_MIN_DAY_STEP,
  boxLightRect,
  chunkReceiverRect,
  placeShadowWindow,
  planShadowMap,
  rectsOverlap,
  sunMovedNoticeably,
  sunShadowShift,
  unionRect,
  viewReceiverRect,
} from '../render3d/perf/shadowFit.ts';
import { syncIsoCamera } from '../render3d/isoCamera.ts';
import { centerCameraOnTile } from '../render/isoMath.ts';
import { CHUNK, CHUNKS_PER_SIDE, PX_PER_UNIT } from '../render3d/coords3d.ts';
import { computeShadowHalfExtent } from '../render3d/renderer3d.ts';
import { MAP_SIZE, type CameraState } from '../types.ts';
import { makeSurfaceHeightSampler } from '../render3d/perf/surfaceMemo.ts';
import { terrainSurfaceHeightAt } from '../render3d/terrainField.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { WHOLE_MAP_BUILD_TIMEOUT_MS } from './support/timeouts.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { makeBatches as makeLodBatches } from '../render3d/renderer3d.ts';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { resetTile } from './helpers/render3dProbe.ts';
import { createBattleLayers, type BattleFxFrame } from '../render3d/fx/battleLayers.ts';
import { MAX_BATTLE_FX } from '../render3d/fx/battleFxLogic.ts';
import type { EffectType, ProjectileKind, UnitAgent, UnitRole, VisualEffect } from '../types.ts';

/**
 * Triangle budgets (whole 256x256 showcase map, every chunk). Measured 2026-11-26 after merging main (AD5/AD6
 * buildings, rock outcrops and streams):
 *   layer      near       far
 *   ground   1,292.9k   408.2k   (terrain merged far grid + far terrain merge + 1-triangle far tree blobs)
 *   solid      313.6k   189.9k   (main's outcrops/streams/civic designs: only ~8% near headroom left)
 *   emissive    51.5k    27.1k
 *   glass        2.7k     2.2k
 *   metal       47.7k    24.7k
 *   water      224.5k   116.2k   (far: open water merged, shelf tiles 2x2)
 *   trees    2,719.3k   444.6k   (near: full trees; far: 8/4-triangle trees, dense stands thinned)
 *   TOTAL    4,652.4k 1,212.9k   (far was ~2,898k before the perf work)
 * Building layers get ~40% headroom (districts/archetypes are still landing); terrain, water and trees ~20-25%.
 */
const BUDGET: Record<BudgetLayer, { near: number; far: number }> = {
  ground: { near: 1_550_000, far: 490_000 },
  // Raised from 340k when a detail pass gave existing buildings more close-up shape (sills, gables, yard goods,
  // docs/superpowers/specs/2026-12-26-building-detail-design.md). Near only: measured 365.7k (312.5k before), far
  // unchanged at 164.6k, near total 3,905k (3,844k before).
  solid: { near: 400_000, far: 245_000 },
  emissive: { near: 72_000, far: 38_000 },
  // Raised from 6k/5k after expanding all 8 architectural styles (classic brick_art_deco & classical_mediterranean
  // showcase districts now route unified gridded window panes into `f.b.g` Fresnel glass; measured 14.7k near / 6.0k far).
  // Raised from 20k/9k when the catalogs began to fill the city (building mix, 2026-12-24): their designs carry far
  // more window glass than the base buildings. Measured 42.8k near / 15.1k far (16.9k / 7.8k before), with the
  // whole-scene total unchanged (3.82M before, 3.84M after).
  glass: { near: 55_000, far: 20_000 },
  metal: { near: 70_000, far: 41_000 },
  water: { near: 280_000, far: 140_000 },
  trees: { near: 3_250_000, far: 535_000 },
};
const TOTAL_BUDGET = { near: 5_400_000, far: 1_650_000 };

describe('scene triangle budget (whole showcase)', () => {
  let lod: SceneBudget;
  let subLod: SceneBudget;
  let subPlain: SceneBudget;
  beforeAll(async () => {
    await preloadAllCatalogPacks();
    const state = createShowcaseMetropolis();
    lod = measureSceneBudget(state);
    const bookmarks = [[116, 126], [120, 120], [132, 120], [128, 124]].map(([x, y]) => Math.floor(y / CHUNK) * CHUNKS_PER_SIDE + Math.floor(x / CHUNK));
    const chunks = [...new Set([...Array.from({ length: CHUNKS_PER_SIDE * CHUNKS_PER_SIDE }, (_, i) => i).filter((i) => i % 5 === 0), ...bookmarks])];
    subLod = measureSceneBudget(state, 'Summer', { chunks });
    subPlain = measureSceneBudget(state, 'Summer', { lod: false, chunks });
    console.log(`scene budget (LOD build)\n${formatSceneBudget(lod)}`);
  }, 2 * WHOLE_MAP_BUILD_TIMEOUT_MS); // one whole-map build plus two ~20% subset builds

  it('stays within the per-layer near and far budgets', () => {
    for (const l of BUDGET_LAYERS) {
      expect(lod.layers[l].near, `${l} near`).toBeLessThanOrEqual(BUDGET[l].near);
      expect(lod.layers[l].far, `${l} far`).toBeLessThanOrEqual(BUDGET[l].far);
    }
    expect(lod.near).toBeLessThanOrEqual(TOTAL_BUDGET.near);
    expect(lod.far).toBeLessThanOrEqual(TOTAL_BUDGET.far);
  });

  it('near LOD keeps the full-detail triangle count, layer by layer (representative chunk subset)', () => {
    expect(subLod.chunks).toBeGreaterThan(40);
    for (const l of BUDGET_LAYERS) {
      expect(subPlain.layers[l].near, l).toBeGreaterThan(0);
      expect(subLod.layers[l].near, l).toBe(subPlain.layers[l].near);
    }
    expect(subLod.near).toBe(subPlain.near);
  });

  it('far LOD keeps its savings (content-independent ratios)', () => {
    const L = lod.layers;
    for (const l of BUDGET_LAYERS) expect(L[l].far, l).toBeLessThanOrEqual(L[l].near);
    // terrain merged grid + far terrain merge + far blobs: measured 0.32 (0.48 before the far terrain merge)
    expect(L.ground.far / L.ground.near).toBeLessThan(0.4);
    // far trees: measured 0.16
    expect(L.trees.far / L.trees.near).toBeLessThan(0.25);
    // building LOD (solid + emissive + glass + metal): measured 0.67
    const bNear = L.solid.near + L.emissive.near + L.glass.near + L.metal.near;
    const bFar = L.solid.far + L.emissive.far + L.glass.far + L.metal.far;
    expect(bFar / bNear).toBeLessThan(0.8);
    // far water (open water merged, shelf tiles 2x2): measured 0.52
    expect(L.water.far / L.water.near).toBeLessThan(0.6);
    // whole scene: measured 0.26 (0.33 before the far terrain merge and far water)
    expect(lod.far / lod.near).toBeLessThan(0.42);
  });
});

describe('memoised surface sampler (perf/surfaceMemo.ts)', () => {
  it('is bit-identical to terrainSurfaceHeightAt (vegetation placement unchanged)', () => {
    const state = createShowcaseMetropolis();
    const mesh = getTerrainMeshCache();
    mesh.invalidate();
    mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
    const f = makeSurfaceHeightSampler(mesh, state.tiles);
    let seed = 7;
    const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 20000; k++) {
      // repeated probes inside a few tiles (like the tree slope test) plus scattered points and map edges
      const x = k % 4 === 0 ? rnd() * MAP_SIZE : 100 + (k % 37) + rnd();
      const z = k % 4 === 0 ? rnd() * MAP_SIZE : 90 + (k % 23) + rnd();
      expect(Object.is(f(x, z), terrainSurfaceHeightAt(mesh, state.tiles, x, z))).toBe(true);
    }
    for (const [x, z] of [[0, 0], [MAP_SIZE - 0.001, MAP_SIZE - 0.001], [MAP_SIZE + 2, -3]]) {
      expect(Object.is(f(x, z), terrainSurfaceHeightAt(mesh, state.tiles, x, z))).toBe(true);
    }
  }, 60_000);
});

/** Shadow-camera basis the renderer builds in updateLighting: right = up x fwd, up' = fwd x right. */
function sunBasis(azimuth: number, elev: number): { fwd: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3 } {
  const fwd = new THREE.Vector3(Math.cos(azimuth) * Math.cos(elev), Math.sin(elev), Math.sin(azimuth) * Math.cos(elev)).normalize();
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), fwd).normalize();
  const up = new THREE.Vector3().crossVectors(fwd, right);
  return { fwd, right, up };
}

function isoCamera(tx: number, ty: number, zoom: number, rotation: 0 | 1 | 2 | 3, vw = 1440, vh = 900): { camera: THREE.OrthographicCamera; target: THREE.Vector3 } {
  const cam: CameraState = { x: 0, y: 0, zoom, rotation };
  centerCameraOnTile(cam, tx, ty);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
  const target = syncIsoCamera(camera, cam, vw, vh);
  return { camera, target };
}

describe('shadow fit and caster culling (perf/shadowFit.ts)', () => {
  const views = [
    { zoom: 2.6, rot: 0 as const },
    { zoom: 1.2, rot: 1 as const },
    { zoom: 0.55, rot: 2 as const },
    { zoom: 0.4, rot: 3 as const },
  ];

  it('receiver rect contains every visible point between yMin and yMax; the ground footprint is tighter than the old square', () => {
    let seed = 1;
    const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const v of views) {
      const { camera, target } = isoCamera(120, 122, v.zoom, v.rot);
      const e = camera.matrixWorld.elements;
      const r = new THREE.Vector3(e[0], e[1], e[2]).normalize();
      const u = new THREE.Vector3(e[4], e[5], e[6]).normalize();
      const d = new THREE.Vector3(-e[8], -e[9], -e[10]).normalize();
      const c = new THREE.Vector3(e[12], e[13], e[14]);
      for (const [az, el] of [[2.4, 0.62], [0.3, 0.42], [-1.9, 0.5]]) {
        const s = sunBasis(az, el);
        const yMin = -0.6, yMax = 18;
        const rect = viewReceiverRect(camera, yMin, yMax, s.right, s.up);
        for (let i = 0; i < 400; i++) {
          const sx = camera.left + (camera.right - camera.left) * rnd();
          const sy = camera.bottom + (camera.top - camera.bottom) * rnd();
          const Y = yMin + (yMax - yMin) * rnd();
          const b = c.clone().addScaledVector(r, sx).addScaledVector(u, sy);
          const p = b.addScaledVector(d, (Y - b.y) / d.y);
          const pu = p.dot(s.right), pv = p.dot(s.up);
          expect(pu).toBeGreaterThanOrEqual(rect.u0 - 1e-6);
          expect(pu).toBeLessThanOrEqual(rect.u1 + 1e-6);
          expect(pv).toBeGreaterThanOrEqual(rect.v0 - 1e-6);
          expect(pv).toBeLessThanOrEqual(rect.v1 + 1e-6);
        }
        // The old fit: a square of half-size computeShadowHalfExtent(max(halfW, halfH)) around the target. The
        // visible ground (plus low hills) needs 40-70% of its area; tall content in view stretches the rect.
        const ext = computeShadowHalfExtent(Math.max(camera.right, camera.top));
        const ground = viewReceiverRect(camera, -0.6, 2, s.right, s.up);
        expect((ground.u1 - ground.u0) * (ground.v1 - ground.v0)).toBeLessThan(0.8 * (2 * ext) ** 2);
        expect(rect.u1 - rect.u0).toBeGreaterThanOrEqual(ground.u1 - ground.u0);
        // and the target itself is inside
        expect(rectsOverlap(rect, { u0: target.dot(s.right), u1: target.dot(s.right), v0: target.dot(s.up), v1: target.dot(s.up) })).toBe(true);
      }
    }
  });

  it('per-chunk receiver rect is inside both the chunk box rect and the chunk slab of the view', () => {
    const { camera } = isoCamera(120, 122, 1.2, 0);
    const s = sunBasis(2.4, 0.5);
    const box = new THREE.Box3(new THREE.Vector3(112, -0.5, 112), new THREE.Vector3(128, 16, 128));
    const r = chunkReceiverRect(camera, box, s.right, s.up, { u0: 0, u1: 0, v0: 0, v1: 0 });
    const b = boxLightRect(box, s.right, s.up);
    const v = viewReceiverRect(camera, box.min.y, box.max.y, s.right, s.up);
    expect(r.u0).toBe(Math.max(b.u0, v.u0));
    expect(r.v1).toBe(Math.min(b.v1, v.v1));
    expect(r.u1 - r.u0).toBeLessThanOrEqual(Math.min(b.u1 - b.u0, v.u1 - v.u0));
  });

  it('an empty receiver rect (box and view slab disjoint) does not grow the union', () => {
    const acc = { u0: 25, u1: 40, v0: 0, v1: 5 };
    unionRect(acc, { u0: 20, u1: 10, v0: 1, v1: 2 });
    unionRect(acc, { u0: 30, u1: 31, v0: 9, v1: 3 });
    expect(acc).toEqual({ u0: 25, u1: 40, v0: 0, v1: 5 });
    unionRect(acc, { u0: 41, u1: 42, v0: 1, v1: 2 });
    expect(acc.u1).toBe(42);
  });

  it('box light rect is exact and finds off-screen casters on the sun side only', () => {
    const s = sunBasis(2.4, 0.5);
    const box = new THREE.Box3(new THREE.Vector3(10, -1, 20), new THREE.Vector3(26, 14, 36));
    const r = boxLightRect(box, s.right, s.up);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const p = new THREE.Vector3(x, y, z);
      u0 = Math.min(u0, p.dot(s.right)); u1 = Math.max(u1, p.dot(s.right));
      v0 = Math.min(v0, p.dot(s.up)); v1 = Math.max(v1, p.dot(s.up));
    }
    expect(r.u0).toBeCloseTo(u0, 9); expect(r.u1).toBeCloseTo(u1, 9);
    expect(r.v0).toBeCloseTo(v0, 9); expect(r.v1).toBeCloseTo(v1, 9);

    const { camera, target } = isoCamera(120, 122, 1.65, 0);
    const recv = viewReceiverRect(camera, -0.6, 12, s.right, s.up);
    // A tower standing sun-ward of the view (its shadow falls on the view centre) is a caster...
    const towardSun = new THREE.Vector3(s.fwd.x, 0, s.fwd.z).normalize();
    const h = 20;
    const reach = h / Math.tan(0.5); // horizontal distance at which a tip of height h shades the target
    const base = target.clone().addScaledVector(towardSun, reach * 0.9);
    const tower = new THREE.Box3(new THREE.Vector3(base.x - 1, 0, base.z - 1), new THREE.Vector3(base.x + 1, h, base.z + 1));
    expect(rectsOverlap(boxLightRect(tower, s.right, s.up), recv)).toBe(true);
    // ...the same tower far on the shadow side is not.
    const away = target.clone().addScaledVector(towardSun, -reach * 3);
    const tower2 = new THREE.Box3(new THREE.Vector3(away.x - 1, 0, away.z - 1), new THREE.Vector3(away.x + 1, h, away.z + 1));
    expect(rectsOverlap(boxLightRect(tower2, s.right, s.up), recv)).toBe(false);
  });

  it('plans shadow maps without changing the near-zoom texel and with reallocation hysteresis', () => {
    // Old square fit: covering 2*ext at the old texel gives exactly the tier size.
    const ext = computeShadowHalfExtent(720 / (2.6 * PX_PER_UNIT));
    const texel = (2 * ext) / 4096;
    const sq = planShadowMap(2 * ext, 2 * ext, texel, 4096, 4096, 4096);
    expect(sq.w).toBe(4096);
    expect(sq.h).toBe(4096);
    expect(sq.coverU).toBeCloseTo(2 * ext, 9);
    // A tighter rect shrinks the map but keeps the texel.
    const tight = planShadowMap(2 * ext * 0.6, 2 * ext * 0.45, texel, 4096, 4096, 4096);
    expect(tight.w).toBeLessThan(4096);
    expect(tight.h).toBeLessThan(tight.w);
    expect(tight.texel).toBe(texel);
    expect(tight.coverU).toBeGreaterThanOrEqual(2 * ext * 0.6);
    // Hysteresis: a slightly oversized allocation is kept; a 2x oversized one is reallocated.
    expect(planShadowMap(1700 * texel, 1700 * texel, texel, 4096, 2048, 2048).w).toBe(2048);
    expect(planShadowMap(900 * texel, 900 * texel, texel, 4096, 2048, 2048).w).toBe(1024);
    // Clamped at the tier size: the texel never grows; the window is cropped instead.
    const big = planShadowMap(6000 * texel, 100 * texel, texel, 4096, 4096, 4096);
    expect(big.w).toBe(4096);
    expect(big.texel).toBe(texel);
    expect(big.coverU).toBeCloseTo(4096 * texel, 9);
  });

  it('places the shadow window centred when it fits, else keeps the visible ground band', () => {
    const r = { u0: -10, u1: 30, v0: 5, v1: 65 };
    const ground = { u0: -8, u1: 12, v0: 40, v1: 60 };
    const fits = placeShadowWindow(r, ground, 50, 70);
    expect((fits.u0 + fits.u1) / 2).toBe(10);
    expect((fits.v0 + fits.v1) / 2).toBe(35);
    const crop = placeShadowWindow(r, ground, 30, 30);
    // u: the centred window [-5, 25] would cut the ground band [-8, 12] at -8, so it slides left to start there
    expect(crop.u0).toBe(-8);
    expect(crop.u1).toBe(22);
    // v: centred [20, 50] would cut the ground [40, 60]; slides up to [30, 60]
    expect(crop.v0).toBe(30);
    expect(crop.v1).toBe(60);
    // ground band larger than the window: centre on the ground
    const tiny = placeShadowWindow(r, ground, 10, 10);
    expect((tiny.u0 + tiny.u1) / 2).toBe(2);
    expect((tiny.v0 + tiny.v1) / 2).toBe(50);
  });

  it('sun refresh policy never refreshes faster than the old day step and waits for a visible shift', () => {
    const a = sunBasis(2.4, 0.5).fwd;
    const b = sunBasis(2.4012, 0.5009).fwd; // ~one old 0.002 day step
    const shift = sunShadowShift(a, b);
    expect(shift).toBeGreaterThan(0);
    expect(sunShadowShift(a, a)).toBe(0);
    // far zoom, short casters: sub-pixel shift -> no refresh even after the old day step
    expect(sunMovedNoticeably(shift, 2, 0.4 * PX_PER_UNIT, SUN_MIN_DAY_STEP * 1.5)).toBe(false);
    // near zoom, tall casters: refresh once the old day step has passed...
    expect(sunMovedNoticeably(shift, 20, 2.6 * PX_PER_UNIT, SUN_MIN_DAY_STEP * 1.5)).toBe(true);
    // ...but never before it
    expect(sunMovedNoticeably(shift * 100, 20, 2.6 * PX_PER_UNIT, SUN_MIN_DAY_STEP * 0.5)).toBe(false);
  });
});

/**
 * AD9 transit per-tile triangle caps (review transit-ad9 #14). The showcase has no ground `rail_track`, so the scene
 * budget above says nothing about double track; these caps cover it, plus viaduct, ramp and street-tram tiles.
 * Measured 2026-11-26 on a straight 12-tile run, triangles per tile (core = every zoom / near-only detail):
 *   rail_track 175 / 190   el-rail viaduct 411 / 221   6 viaduct + 6 track with a ramp 329 / 212   tram street 736 / 36
 * A city with 2,000 track tiles adds ~380k near-zoom triangles. Caps carry ~25% headroom.
 */
describe('AD9 transit per-tile triangle caps', () => {
  const RUN = 12;
  const X0 = 34;
  const Y = 40;
  const CAPS: Record<string, { core: number; near: number }> = {
    track: { core: 220, near: 240 },
    viaduct: { core: 515, near: 280 },
    rampTrack: { core: 410, near: 265 },
    tram: { core: 920, near: 50 },
  };

  function flat(): WorldState {
    const w = new WorldState();
    for (const r of w.tiles) for (const t of r) resetTile(t);
    w.districts = [];
    w.units = [];
    w.transitLines = [];
    w.markAllRenderDirty();
    return w;
  }

  function perTile(w: WorldState): { core: number; near: number } {
    const mesh = new TerrainMeshCache();
    w.markAllRenderDirty();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const batches = makeLodBatches();
    buildRoadsChunk({ state: w, tiles: w.tiles, mesh, x0: 32, y0: 32, x1: 32 + CHUNK, y1: 32 + CHUNK, season: 'Summer', batches });
    let core = 0;
    let near = 0;
    for (const g of [batches.solid, batches.emissive, batches.glass, batches.metal, batches.ground, batches.water]) {
      core += g.pos.length / 9;
      near += (g.lodNear?.pos.length ?? 0) / 9;
    }
    return { core: core / RUN, near: near / RUN };
  }

  it('double track, viaduct, ramp and street tram tiles stay within their caps', () => {
    const fixtures: Record<string, (w: WorldState) => void> = {
      track: (w) => {
        for (let x = X0; x < X0 + RUN; x++) w.tiles[Y][x].structure = 'rail_track';
      },
      viaduct: (w) => {
        for (let x = X0; x < X0 + RUN; x++) w.tiles[Y][x].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
      },
      rampTrack: (w) => {
        for (let x = X0; x < X0 + 6; x++) w.tiles[Y][x].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
        for (let x = X0 + 6; x < X0 + RUN; x++) w.tiles[Y][x].structure = 'rail_track';
        w.markAllRenderDirty();
        evaluateCitySystems(w);
        expect(w.tiles[Y][X0 + 6].elevatedDeck?.isRamp).toBe(true);
      },
      tram: (w) => {
        const civ = w.getChosenCiv();
        for (let x = X0; x < X0 + RUN; x++) {
          w.tiles[Y][x].structure = 'road';
          w.tiles[Y][x].ownerCivId = civ.id;
        }
        w.createTransitLine({ civId: civ.id, mode: 'tram', from: { x: X0, y: Y }, to: { x: X0 + RUN - 1, y: Y } });
        expect(w.tiles[Y][X0 + 5].tramRouteMask).toBeTruthy();
      },
    };
    const rows: string[] = [];
    for (const [name, f] of Object.entries(fixtures)) {
      const w = flat();
      f(w);
      const m = perTile(w);
      rows.push(`${name}: ${m.core.toFixed(0)} / ${m.near.toFixed(0)}`);
      expect(m.core, `${name} core`).toBeLessThanOrEqual(CAPS[name].core);
      expect(m.near, `${name} near-only`).toBeLessThanOrEqual(CAPS[name].near);
    }
    console.log(`AD9 per-tile triangles (core / near-only)\n${rows.join('\n')}`);
  });
});

/**
 * Phase 3 battle effects (render3d/fx/battleLayers.ts): arrows and shells in flight, impact dust and sparks, and the
 * night light pools. Built through the generic `createBattleLayers`, so this scenario needs no
 * change as each layer lands or is reworked. It measures what the real renderer would submit, without WebGL: every
 * visible drawable is one draw call, and its triangles are index count / 3 times its instance count (InstancedMesh
 * `count`, or an InstancedBufferGeometry's `instanceCount`); an InstancedMesh with count 0 draws nothing.
 *
 * Scenario: night, 160 live effects (= MAX_BATTLE_FX, the most the layers ever draw) of mixed kinds spread over the
 * camera's cull circle, with timers running and expired effects replaced, so flashes, landings and puffs all happen
 * together; plus 60 combat units, which the layers must ignore. The figure that is checked is
 * the WORST of 120 frames (2 s), because what is on screen depends on the phase of every effect's life.
 *
 * How the ceilings were derived (measured 2026-12-20 with all three layers present, worst of 120 frames; the table the
 * first test logs is the measurement, and the way to tighten or re-derive them):
 *   draws   projectiles 6 (one batch per kind) + impacts 2 (alpha, additive) + light 1 = 9 measured; ceiling 14
 *           (one spare batch for a new kind, and room for another layer)
 *   tris    mixed battle 6.7k (arrows ~34 triangles each, shells ~120, the light 2 per pool); ceiling 10k = +49%,
 *           the same ~40% headroom the whole-scene budget above gives layers whose content is still landing
 *   worst   160 effects ALL of the heaviest kind, measured per kind (shells 19.5k, cannonballs 15.2k, stones 14.3k);
 *           hard ceiling 28k = +44% on the worst. The scene is ~4.65M near-zoom triangles, so even that is 0.6%.
 * The first, pre-measurement estimate (160 effects x <= 100 triangles + 60 units x <= 60 = ~20k) was too loose in the
 * wrong place: the projectile batches carry the cost.
 * Nothing here may grow with time: the memory test fingerprints every drawable's buffers before and after 1000
 * frames of churning effects and units.
 */
describe('battle effect layers stay inside their budget (createBattleLayers)', () => {
  const BATTLE_BUDGET = { draws: 14, tris: 10_000 };
  const WORST_CASE = { draws: 14, tris: 28_000 };
  const CAM = 128;
  const CULL_R = 60;
  const UNITS = 60;

  let state: WorldState;
  let mesh: TerrainMeshCache;
  let nextFxId = 1;

  type Look = [EffectType, ProjectileKind | undefined, number];
  const ARROW: Look = ['projectile', 'arrow', 0.26];
  const STONE: Look = ['projectile', 'stone', 0.9];
  const SHELL: Look = ['projectile', 'shell', 0.6];
  const CANNON: Look = ['projectile', 'cannonball', 0.34];
  const BOLT: Look = ['projectile', 'bolt', 0.3];
  const SPELL: Look = ['projectile', 'spell', 0.28];
  const PUFF: Look = ['muzzle_smoke', undefined, 1.2];
  const WAVE: Look = ['shockwave', undefined, 0.38];
  const HIT: Look = ['spark', undefined, 0.2];
  /** [type, projectile kind, life in seconds]: arrows dominate real battles (a volley is 3 at a time). */
  const MIX: Look[] = [ARROW, ARROW, ARROW, ARROW, ARROW, ARROW, STONE, SHELL, CANNON, BOLT, SPELL, PUFF, WAVE, HIT];

  function rng(seed: number): () => number {
    let s = seed;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
  }

  /** (Re)places effect `i` of the mix somewhere near the camera, at progress `t01` of its life. */
  function placeEffect(fx: VisualEffect, look: Look, i: number, rnd: () => number, t01: number): void {
    const [type, kind, life] = look;
    fx.id = nextFxId++;
    fx.type = type;
    fx.projectileKind = kind;
    fx.battle = true;
    fx.x = CAM + (rnd() - 0.5) * 36;
    fx.y = CAM + (rnd() - 0.5) * 36;
    if (type === 'projectile') {
      fx.x2 = fx.x + (rnd() - 0.5) * 16;
      fx.y2 = fx.y + (rnd() - 0.5) * 16;
    } else {
      fx.x2 = undefined;
      fx.y2 = undefined;
    }
    fx.maxTimer = life;
    fx.timer = life * (1 - t01);
    fx.color = ['#f97316', '#fb923c', '#c084fc', '#fde047', '#38bdf8'][i % 5];
  }

  /** `n` effects of the mix, or all of one `look`. Golden-ratio spread: every phase of life is present. */
  function makeEffects(n: number, rnd: () => number, only?: Look): VisualEffect[] {
    const out: VisualEffect[] = [];
    for (let i = 0; i < n; i++) {
      const fx = { id: 0, type: 'projectile', x: 0, y: 0, timer: 1, maxTimer: 1 } as VisualEffect;
      placeEffect(fx, only ?? MIX[i % MIX.length], i, rnd, (i * 0.618) % 1);
      out.push(fx);
    }
    return out;
  }

  /** What the sim does each frame: timers run down and expired effects are replaced by new ones elsewhere. */
  function churnEffects(effects: VisualEffect[], dt: number, rnd: () => number, only?: Look): void {
    for (let i = 0; i < effects.length; i++) {
      effects[i].timer -= dt;
      if (effects[i].timer <= 0) placeEffect(effects[i], only ?? MIX[i % MIX.length], i, rnd, 0);
    }
  }

  const ROLES: UnitRole[] = ['soldier', 'archer', 'siege', 'mage'];
  function spawnCombatUnit(i: number, rnd: () => number): UnitAgent {
    const civ = state.civs[i % 2];
    const x = CAM + (rnd() - 0.5) * 28;
    const y = CAM + (rnd() - 0.5) * 28;
    const hurt = i % 3 === 0 ? 0.3 : i % 3 === 1 ? 0.7 : 1;
    return state.spawnUnit({
      role: ROLES[i % ROLES.length],
      civId: civ.id,
      x,
      y,
      tx: x,
      ty: y,
      state: 'combat',
      homeX: Math.floor(x),
      homeY: Math.floor(y),
      carryType: 'none',
      carryAmount: 0,
      hp: Math.round(100 * hurt),
      maxHp: 100,
      attack: 20,
      cooldown: 0,
      era: civ.era,
      animPhase: 0,
      stateTimer: 0,
      xp: i * 7,
    } as Omit<UnitAgent, 'id'>);
  }

  function makeUnits(rnd: () => number): void {
    state.units = [];
    for (let i = 0; i < UNITS; i++) spawnCombatUnit(i, rnd);
  }

  interface DrawStats {
    /** Draw calls the renderer would issue: visible drawables with something to draw. */
    draws: number;
    tris: number;
    /** Every drawable in the scene, visible or not. */
    drawables: number;
    /** Objects of any kind in the scene. */
    objects: number;
    /** Capacity fingerprint: each drawable's buffers (lengths, not contents) and its geometry / material identity. */
    fingerprint: string;
    byName: Map<string, { draws: number; tris: number }>;
  }

  type Drawable = THREE.Object3D & {
    isMesh?: boolean;
    isPoints?: boolean;
    isLine?: boolean;
    isSprite?: boolean;
    isInstancedMesh?: boolean;
    count?: number;
    geometry: THREE.BufferGeometry;
    material: THREE.Material | THREE.Material[];
    instanceMatrix?: THREE.BufferAttribute;
    instanceColor?: THREE.BufferAttribute | null;
  };
  const isDrawable = (o: THREE.Object3D): o is Drawable => {
    const d = o as Drawable;
    return d.isMesh === true || d.isPoints === true || d.isLine === true || d.isSprite === true;
  };

  /** Draw calls and triangles one drawable submits (three skips an instanced draw with 0 instances). */
  function submit(d: Drawable): { draws: number; tris: number } {
    if (d.isSprite) return { draws: 1, tris: 2 };
    const g = d.geometry;
    let inst = 1;
    if (d.isInstancedMesh) inst = d.count ?? 0;
    else if ((g as THREE.InstancedBufferGeometry).isInstancedBufferGeometry) inst = (g as THREE.InstancedBufferGeometry).instanceCount;
    if (inst <= 0) return { draws: 0, tris: 0 };
    const base = g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0);
    const trisOf = (start: number, count: number): number => {
      const from = Math.max(start, g.drawRange.start);
      const to = Math.min(start + count, g.drawRange.start + g.drawRange.count, base);
      return d.isMesh ? (Math.max(0, to - from) / 3) * inst : 0;
    };
    if (Array.isArray(d.material) && g.groups.length > 0) {
      let draws = 0;
      let tris = 0;
      for (const grp of g.groups) {
        const t = trisOf(grp.start, grp.count);
        if (t > 0 || !d.isMesh) {
          draws++;
          tris += t;
        }
      }
      return { draws, tris };
    }
    const tris = trisOf(0, base);
    return { draws: tris > 0 || !d.isMesh ? 1 : 0, tris };
  }

  function measure(scene: THREE.Object3D): DrawStats {
    const out: DrawStats = { draws: 0, tris: 0, drawables: 0, objects: 0, fingerprint: '', byName: new Map() };
    const prints: string[] = [];
    scene.traverse((o) => {
      out.objects++;
      if (!isDrawable(o)) return;
      out.drawables++;
      const attrs = Object.entries(o.geometry.attributes)
        .map(([k, a]) => `${k}=${a.array.length}`)
        .join(',');
      const mat = Array.isArray(o.material) ? o.material.map((m) => m.uuid).join('+') : o.material.uuid;
      prints.push(`${o.type}|${o.name}|${o.geometry.uuid}|${mat}|${attrs}|idx=${o.geometry.index?.array.length ?? 0}|im=${o.instanceMatrix?.array.length ?? 0}|ic=${o.instanceColor?.array.length ?? 0}`);
    });
    scene.traverseVisible((o) => {
      if (!isDrawable(o)) return;
      const s = submit(o);
      out.draws += s.draws;
      out.tris += s.tris;
      const k = o.name || o.type;
      const e = out.byName.get(k) ?? { draws: 0, tris: 0 };
      e.draws += s.draws;
      e.tris += s.tris;
      out.byName.set(k, e);
    });
    out.fingerprint = prints.join('\n');
    return out;
  }

  /** The worst frame of a run, per mesh name and in total. */
  interface Worst {
    draws: number;
    tris: number;
    byName: Map<string, { draws: number; tris: number }>;
  }

  /** Total ms each layer's update() took in the last `run`, by class name. */
  const layerMs = new Map<string, number>();

  /** One scene + the battle layers + a reusable frame. */
  function rig() {
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    scene.add(root);
    const layers = createBattleLayers(root, scene);
    const frame: BattleFxFrame = { state, mesh, timeSec: 0, nightFactor: 1, camX: CAM, camZ: CAM, cullR: CULL_R, farLod: false };
    /** Runs `frames` frames, calling `before` (the sim) then every layer's update. Returns ms per frame and the worst frame. */
    const run = (frames: number, night: number, before?: (f: number) => void, measureEach = false): { ms: number; worst: Worst } => {
      frame.nightFactor = night;
      const worst: Worst = { draws: 0, tris: 0, byName: new Map() };
      let spent = 0;
      layerMs.clear();
      for (let f = 0; f < frames; f++) {
        frame.timeSec += 1 / 60;
        before?.(f);
        for (const l of layers) {
          const t0 = performance.now();
          l.update(frame);
          const dt = performance.now() - t0;
          spent += dt;
          layerMs.set(l.constructor.name, (layerMs.get(l.constructor.name) ?? 0) + dt);
        }
        if (measureEach) {
          const m = measure(scene);
          worst.draws = Math.max(worst.draws, m.draws);
          worst.tris = Math.max(worst.tris, m.tris);
          for (const [k, v] of m.byName) {
            const w = worst.byName.get(k) ?? { draws: 0, tris: 0 };
            w.draws = Math.max(w.draws, v.draws);
            w.tris = Math.max(w.tris, v.tris);
            worst.byName.set(k, w);
          }
        }
      }
      return { ms: spent / frames, worst };
    };
    return { scene, root, layers, frame, run };
  }

  const table = (w: Worst): string =>
    [...w.byName.entries()].map(([k, v]) => `  ${k.padEnd(28)} ${String(v.draws).padStart(3)} draws ${String(v.tris).padStart(7)} tris`).join('\n');

  beforeAll(() => {
    state = new WorldState('living_pantheon', 31337);
    mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
  }, 60_000);

  it('160 effects and 60 units at night stay inside the draw call and triangle ceiling (worst of 120 frames)', () => {
    const rnd = rng(11);
    state.effects = makeEffects(MAX_BATTLE_FX, rnd);
    makeUnits(rnd);
    const { scene, layers, run } = rig();
    const { worst } = run(120, 1, () => churnEffects(state.effects, 1 / 60, rnd), true);
    console.log(
      `battle layers: ${layers.length} layers, ${state.effects.length} effects, ${state.units.length} units, night, worst of 120 frames\n${table(worst)}\n  ${'TOTAL (per-frame worst)'.padEnd(28)} ${String(worst.draws).padStart(3)} draws ${String(worst.tris).padStart(7)} tris   ceiling ${BATTLE_BUDGET.draws} draws / ${BATTLE_BUDGET.tris} tris`
    );
    expect(layers.length).toBe(4); // projectiles, impacts, night light, world fx
    expect(worst.draws).toBeGreaterThan(0); // the scenario really draws a battle
    expect(worst.draws).toBeLessThanOrEqual(BATTLE_BUDGET.draws);
    expect(worst.tris).toBeLessThanOrEqual(BATTLE_BUDGET.tris);
    // The night light is one instanced batch (never a mesh per flash), and it is lit in this scenario.
    const light = scene.getObjectByName('battle-light-pools') as THREE.InstancedMesh | undefined;
    expect(light).toBeDefined();
    expect(light?.visible).toBe(true);
    expect(light?.count ?? 0).toBeGreaterThan(5);
    expect(light?.count ?? 0).toBeLessThanOrEqual(64);
    for (const l of layers) l.dispose();
  });

  it('a battle of 160 effects all of one kind (the worst case for each kind) stays inside the hard ceiling', () => {
    const kinds: Array<[string, Look]> = [['arrow', ARROW], ['stone', STONE], ['shell', SHELL], ['cannonball', CANNON], ['bolt', BOLT], ['spell', SPELL], ['muzzle_smoke', PUFF], ['shockwave', WAVE], ['spark', HIT]];
    const rows: string[] = [];
    for (const [name, look] of kinds) {
      const rnd = rng(21);
      state.effects = makeEffects(MAX_BATTLE_FX, rnd, look);
      makeUnits(rnd);
      const { layers, run } = rig();
      const { worst } = run(60, 1, () => churnEffects(state.effects, 1 / 60, rnd, look), true);
      rows.push(`  160 x ${name.padEnd(13)} ${String(worst.draws).padStart(3)} draws ${String(worst.tris).padStart(7)} tris`);
      expect(worst.draws, name).toBeLessThanOrEqual(WORST_CASE.draws);
      expect(worst.tris, name).toBeLessThanOrEqual(WORST_CASE.tris);
      for (const l of layers) l.dispose();
    }
    console.log(`battle layers, worst case per kind (60 units, night, worst of 60 frames), hard ceiling ${WORST_CASE.draws} draws / ${WORST_CASE.tris} tris\n${rows.join('\n')}`);
  });

  it('by day the battle light is off and the rest of the battle still draws within the ceiling', () => {
    const rnd = rng(12);
    state.effects = makeEffects(MAX_BATTLE_FX, rnd);
    makeUnits(rnd);
    const { scene, layers, run } = rig();
    run(4, 0);
    const day = measure(scene);
    expect(scene.getObjectByName('battle-light-pools')?.visible).toBe(false);
    expect(day.draws).toBeLessThanOrEqual(BATTLE_BUDGET.draws);
    expect(day.tris).toBeLessThanOrEqual(BATTLE_BUDGET.tris);
    run(4, 1);
    const night = measure(scene);
    expect(scene.getObjectByName('battle-light-pools')?.visible).toBe(true);
    expect(night.draws - day.draws).toBeLessThanOrEqual(1); // the light is the only thing the night may add
    for (const l of layers) l.dispose();
  });

  it('with no effects and no combat units, every battle mesh is hidden: 0 draw calls', () => {
    const rnd = rng(13);
    state.effects = makeEffects(MAX_BATTLE_FX, rnd);
    makeUnits(rnd);
    const { scene, layers, run } = rig();
    run(3, 1);
    expect(measure(scene).draws).toBeGreaterThan(0); // the battle was on...
    state.effects = [];
    state.units = [];
    run(3, 1);
    const quiet = measure(scene);
    expect(quiet.draws).toBe(0); // ...and when it ends nothing is left drawing
    expect(quiet.tris).toBe(0);
    // an empty world from the start is the same
    const fresh = rig();
    fresh.run(3, 1);
    expect(measure(fresh.scene).draws).toBe(0);
    for (const l of layers) l.dispose();
    for (const l of fresh.layers) l.dispose();
  });

  it('1000 frames of churning effects and units do not grow any buffer, mesh or object count', () => {
    const rnd = rng(14);
    state.effects = makeEffects(MAX_BATTLE_FX, rnd);
    makeUnits(rnd);
    const { scene, layers, run } = rig();
    run(30, 1); // warm up: lazily created buffers and pools exist before the baseline
    const before = measure(scene);
    expect(before.drawables).toBeGreaterThan(0);
    const replaced = new Set<number>();
    const { ms } = run(1000, 1, (f) => {
      churnEffects(state.effects, 1 / 60, rnd);
      // every 50 frames a few units die and new ones arrive (new ids, so per-unit caches must be pruned)
      if (f % 50 === 49) {
        for (let k = 0; k < 6; k++) {
          const i = Math.floor(rnd() * state.units.length);
          replaced.add(state.units[i].id);
          state.units.splice(i, 1);
        }
        for (let k = 0; k < 6; k++) spawnCombatUnit(f + k, rnd);
      }
    });
    const after = measure(scene);
    const perLayer = [...layerMs.entries()].map(([k, v]) => `${k} ${(v / 1000).toFixed(3)}`).join(', ');
    console.log(`1000 battle frames: ${ms.toFixed(3)} ms/frame in update() for ${layers.length} layers (${perLayer} ms each; ${replaced.size} units replaced)`);
    expect(state.effects.length).toBe(MAX_BATTLE_FX);
    expect(after.drawables).toBe(before.drawables);
    expect(after.objects).toBe(before.objects);
    expect(after.fingerprint).toBe(before.fingerprint); // same meshes, same geometries and materials, same buffer lengths
    expect(after.draws).toBeLessThanOrEqual(BATTLE_BUDGET.draws);
    expect(after.tris).toBeLessThanOrEqual(BATTLE_BUDGET.tris);
    // Loose guard, not a benchmark (other processes share the machine; the logged figure is the measurement): the
    // three layers take about 1 ms for 160 effects + 60 units, and a 60 fps frame has 16.7 ms for the whole game.
    expect(ms).toBeLessThan(8);
    for (const l of layers) l.dispose();
  }, 60_000);

  it('dispose() leaves nothing of the battle layers in the scene', () => {
    const rnd = rng(15);
    state.effects = makeEffects(MAX_BATTLE_FX, rnd);
    makeUnits(rnd);
    const { scene, layers, run } = rig();
    run(3, 1);
    expect(measure(scene).drawables).toBeGreaterThan(0);
    for (const l of layers) l.dispose();
    expect(measure(scene).drawables).toBe(0);
    // and invalidate() / a second dispose() on a disposed layer is harmless
    for (const l of layers) {
      expect(() => l.invalidate()).not.toThrow();
      expect(() => l.dispose()).not.toThrow();
    }
  });
});
