/**
 * Wide-zoom calm (zoom < 0.75, far LOD). At zoom 0.55 one world unit is ~13 px along a facade and ~16 px up it, so:
 *  - a window bay (0.1) is ~1.3 px wide and a floor (0.105) ~1.7 px tall: the far window bands alternated lit/unlit at the
 *    pixel pitch (stipple / moire that crawls on a pan);
 *  - far trees are ~5 px wide and took 35% of their colour from a per-tree palette roll (speckle);
 *  - lane-marking dashes are 0.016-0.024 wide (~0.3 px) on a ~3 px pitch (sub-pixel flicker).
 * `wideCalm` damps each at its source (low-frequency grouping / area colour / near-only), with `wideCalm: false` = today.
 */
import { afterEach, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { setBaseDesignsOnly } from '../render3d/buildings/designSeed.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { WIDE_CELL_ROWS, WIDE_CELL_W, groupFarCells, type FarPane } from '../render3d/buildings/kit.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { getClimateVegetationPalette } from '../render3d/climatePalettes.ts';
import type { RGB } from '../render3d/geoKit.ts';
import type { PerfAB } from '../render3d/perf/perfFlags.ts';
import { FAR_TREE_AREA_MIX, buildVegetationChunk, farTreeColour } from '../render3d/vegetation3d.ts';
import { isMultiTilePrimary } from '../sim/constants.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { WorldState } from '../sim/engine.ts';
import { makeBatches } from '../render3d/renderer3d.ts';
import { ctxFor } from './helpers/render3dProbe.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';

const setAB = (ab: PerfAB | undefined): void => {
  (globalThis as { __perfAB?: PerfAB }).__perfAB = ab;
};
afterEach(() => setAB(undefined));

const OFF: PerfAB = { wideCalm: false };
const tris = (b: GeoBatch | null): number => (b ? b.vertexCount / 3 : 0);

/** Sum over triangles of area * mean emissive tag: the far LOD's night glow budget. */
function glow(b: GeoBatch | null): number {
  if (!b) return 0;
  const p = b.pos, e = b.emis;
  let sum = 0;
  for (let i = 0; i + 8 < p.length; i += 9) {
    const ux = p[i + 3] - p[i], uy = p[i + 4] - p[i + 1], uz = p[i + 5] - p[i + 2];
    const vx = p[i + 6] - p[i], vy = p[i + 7] - p[i + 1], vz = p[i + 8] - p[i + 2];
    const a = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const v = i / 3;
    sum += a * ((e[v] + e[v + 1] + e[v + 2]) / 3);
  }
  return sum;
}

describe('groupFarCells (pure)', () => {
  const pane = (lit: boolean, e = 0.15): FarPane => ({ lit, col: lit ? [1, 0.8, 0.4] : [0.2, 0.3, 0.4], e: lit ? e : 0 });

  it('replaces a stipple of alternating panes with one cell per 2 floors x cell width', () => {
    // 6 floors x 12 bays, lit/unlit alternating every pane (the worst case for a per-run far band)
    const panes = Array.from({ length: 6 }, (_, r) => Array.from({ length: 12 }, (_, i) => pane((r + i) % 2 === 0)));
    const perPaneRuns = 6 * 12; // the old far LOD flushed a band at every lit/unlit change
    const cells = groupFarCells(panes, 2);
    expect(cells.length).toBe(Math.ceil(6 / WIDE_CELL_ROWS) * (12 / 2));
    expect(cells.length).toBeLessThanOrEqual(perPaneRuns / 4);
    for (const c of cells) {
      expect(c.litShare).toBeCloseTo(0.5, 9); // glow and day colour keep their average
      expect(c.litE).toBeCloseTo(0.15, 9);
    }
  });

  it('keeps the lit share of a mixed cell and the mean emissive tag of its lit panes inside the pane range', () => {
    const panes = [
      [pane(true, 0.14), pane(false), pane(true, 0.2), pane(true, 0.12)],
      [pane(false), pane(false), pane(true, 0.16), pane(false)],
    ];
    const [a, b] = groupFarCells(panes, 2, 2);
    expect(a.litShare).toBeCloseTo(1 / 4, 9);
    expect(a.litE).toBeCloseTo(0.14, 9);
    expect(b.litShare).toBeCloseTo(3 / 4, 9);
    expect(b.litE).toBeCloseTo(0.16, 9);
    expect(b.litE).toBeGreaterThanOrEqual(0.12);
    expect(b.litE).toBeLessThanOrEqual(0.2);
  });

  it('handles an odd floor count and a ragged last cell, and a fully dark cell has no lit band', () => {
    const panes = Array.from({ length: 3 }, () => Array.from({ length: 5 }, () => pane(false)));
    const cells = groupFarCells(panes, 2, 2);
    expect(cells.length).toBe(2 * 3);
    expect(cells.every((c) => c.litShare === 0 && c.litE === 0)).toBe(true);
    expect(cells[cells.length - 1].r1).toBe(2);
    expect(cells[cells.length - 1].i1).toBe(4);
  });

  it('a cell is at least ~2.5 px wide at zoom 0.55 (a facade unit is ~13 px)', () => {
    expect(WIDE_CELL_W * 13).toBeGreaterThanOrEqual(2.5);
  });
});

describe('farTreeColour (pure)', () => {
  const leaves = getClimateVegetationPalette('temperate').leaf;
  const area = getClimateVegetationPalette('temperate').standDeep;
  const spread = (cs: readonly RGB[]): number => {
    let s = 0;
    for (let ch = 0; ch < 3; ch++) s += Math.max(...cs.map((c) => c[ch])) - Math.min(...cs.map((c) => c[ch]));
    return s;
  };

  it('shrinks the tree-to-tree spread of a stand to (1 - FAR_TREE_AREA_MIX) of the near spread', () => {
    const near = spread(leaves);
    const far = spread(leaves.map((c) => farTreeColour(c, area)));
    expect(near).toBeGreaterThan(0.5);
    expect(far / near).toBeCloseTo(1 - FAR_TREE_AREA_MIX, 9);
  });

  it('still follows the stand: two stands with different area colours stay apart', () => {
    const young = getClimateVegetationPalette('temperate').standYoung;
    const a = farTreeColour(leaves[0], area), b = farTreeColour(leaves[0], young);
    expect(Math.abs(a[1] - b[1])).toBeGreaterThan(0.5 * Math.abs(area[1] - young[1]));
  });
});

describe('wideCalm on the showcase city', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;
  const build = (cx: number, cy: number, fn: (c: ReturnType<typeof ctxFor>) => void, ab: PerfAB | undefined) => {
    setAB(ab);
    // renderer chunk batches: the building / terrain / tree LOD children exist (the probe helper's batches are plain)
    const ctx = { ...ctxFor(world, mesh, cx, cy), batches: makeBatches() };
    fn(ctx);
    return ctx;
  };

  beforeAll(() => {
    world = createShowcaseMetropolis();
    world.getSnowyWinter = () => false;
    mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  }, SHOWCASE_SIM_TIMEOUT_MS);

  it('far window bands: far LOD gets cheaper, the near LOD and the core are bit-identical, the night glow budget is kept', () => {
    let cx = -1, cy = -1;
    for (let y = 0; y < world.tiles.length && cx < 0; y++) {
      for (let x = 0; x < world.tiles[y].length; x++) {
        const t = world.tiles[y][x];
        if (t.structure === 'office_tower' && t.buildProgress >= 100 && isMultiTilePrimary(t)) { cx = Math.floor(x / CHUNK); cy = Math.floor(y / CHUNK); break; }
      }
    }
    expect(cx).toBeGreaterThanOrEqual(0);
    // measured on the base buildings, whose windows go through the kit's far bands; many catalog designs add their own
    setBaseDesignsOnly(true);
    onTestFinished(() => setBaseDesignsOnly(false));
    const run = (ab: PerfAB | undefined) => build(cx, cy, (c) => buildBuildingsChunk(c), ab).batches;
    const off = run(OFF), on = run(undefined);
    for (const k of ['solid', 'emissive', 'glass', 'metal'] as const) {
      expect(Array.from(on[k].pos), `${k} core`).toEqual(Array.from(off[k].pos));
      expect(tris(on[k].lodNear), `${k} near`).toBe(tris(off[k].lodNear));
    }
    const farTris = (b: typeof on): number => (['solid', 'emissive', 'glass', 'metal'] as const).reduce((s, k) => s + tris(b[k].lodFar), 0);
    const farGlow = (b: typeof on): number => glow(b.emissive.lodFar) + glow(b.glass.lodFar);
    console.log('wideCalm far window LOD: far tris', farTris(off), '->', farTris(on), 'glow ratio', farGlow(on) / farGlow(off));
    expect(farTris(on)).toBeLessThan(farTris(off) * 0.9);
    const gOff = farGlow(off), gOn = farGlow(on);
    expect(gOff).toBeGreaterThan(0);
    expect(gOn / gOff).toBeGreaterThan(0.75);
    expect(gOn / gOff).toBeLessThan(1.25);
  });

  it('far trees: only far colours change (positions and the near trees are untouched)', () => {
    let checked = 0;
    for (const [cx, cy] of [[7, 7], [3, 9], [12, 4], [5, 5], [9, 11], [10, 10]]) {
      const off = build(cx, cy, (c) => buildVegetationChunk(c), OFF).batches;
      const on = build(cx, cy, (c) => buildVegetationChunk(c), undefined).batches;
      if (!off.treeFar || !on.treeFar || off.treeFar.vertexCount < 300) continue;
      expect(Array.from(on.treeFar.pos)).toEqual(Array.from(off.treeFar.pos));
      expect(Array.from(on.treeNear!.col)).toEqual(Array.from(off.treeNear!.col));
      // only colours change: some far triangles are different, none are brighter-than-white nonsense
      let changed = 0;
      for (let i = 0; i < on.treeFar.col.length; i++) if (Math.abs(on.treeFar.col[i] - off.treeFar.col[i]) > 1e-9) changed++;
      expect(changed).toBeGreaterThan(0);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
    expect(FAR_TREE_AREA_MIX).toBeGreaterThan(0.5);
  });

  it('lane dashes move to the near-only ground LOD: far ground loses them, the near view is the same set of triangles', () => {
    let found = false;
    for (let cy = 0; cy < 16 && !found; cy++) {
      for (let cx = 0; cx < 16 && !found; cx++) {
        const off = build(cx, cy, (c) => buildRoadsChunk(c), OFF).batches.ground;
        if (tris(off) < 200) continue;
        const on = build(cx, cy, (c) => buildRoadsChunk(c), undefined).batches.ground;
        if (tris(on.lodNear) === 0) continue;
        found = true;
        // total drawn near geometry is unchanged, the far (core + lodFar) range shrinks by the dashes
        expect(tris(on) + tris(on.lodNear)).toBe(tris(off) + tris(off.lodNear));
        expect(tris(on.lodNear)).toBeGreaterThan(tris(off.lodNear));
        expect(tris(on) + tris(on.lodFar)).toBeLessThan(tris(off) + tris(off.lodFar));
        expect(Array.from(on.lodFar!.pos)).toEqual(Array.from(off.lodFar!.pos));
      }
    }
    expect(found).toBe(true);
  });
});
