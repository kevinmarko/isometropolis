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
  solid: { near: 340_000, far: 245_000 },
  emissive: { near: 72_000, far: 38_000 },
  // Raised from 6k/5k after expanding all 8 architectural styles (classic brick_art_deco & classical_mediterranean
  // showcase districts now route unified gridded window panes into `f.b.g` Fresnel glass; measured 14.7k near / 6.0k far).
  glass: { near: 20_000, far: 9_000 },
  metal: { near: 70_000, far: 41_000 },
  water: { near: 280_000, far: 140_000 },
  trees: { near: 3_250_000, far: 535_000 },
};
const TOTAL_BUDGET = { near: 5_400_000, far: 1_650_000 };

describe('scene triangle budget (whole showcase)', () => {
  let lod: SceneBudget;
  let subLod: SceneBudget;
  let subPlain: SceneBudget;
  beforeAll(() => {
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
