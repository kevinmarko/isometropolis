import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GeoBatch, fillWindowCells, windowCellKey } from '../render3d/geoKit.ts';
import { getEmissiveMaterial } from '../render3d/materials3d.ts';
import {
  collectLampPoolPlacements,
  collectLampPoolPlacementsReference,
  computeEnvironmentLighting,
  computeEnvironmentLightingInto,
  createEnvironmentLightingRaw,
  environmentLightingToState,
} from '../render3d/renderer3d.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { MAP_SIZE, Tile } from '../types.ts';

describe('night window hash anchor (aWinCell)', () => {
  it('gives every vertex of a window quad straddling x = integer the same cell key', () => {
    const b = new GeoBatch();
    // Window face on a +Z wall spanning x 4.6..5.4 (straddles x = 5) and z fixed at 7.0.
    b.quad([4.6, 1, 7], [5.4, 1, 7], [5.4, 1.4, 7], [4.6, 1.4, 7], [0.9, 0.8, 0.5], 0.5);
    const g = b.toGeometry(true, true)!;
    const cell = g.getAttribute('aWinCell');
    expect(cell).toBeDefined();
    expect(cell.count).toBe(6);
    const v0 = cell.getX(0);
    for (let i = 1; i < 6; i++) expect(cell.getX(i)).toBe(v0);
    expect(v0).toBe(windowCellKey(5.0, 7.0));
    // Per-vertex floor(x) would have split the face: 4 vs 5.
    expect(Math.floor(4.6)).not.toBe(Math.floor(5.4));
  });

  it('keeps each face of a window box straddling x and z lines constant, and decorrelates other tiles', () => {
    const b = new GeoBatch();
    b.box(5.0, 1, 9.0, 0.6, 0.4, 0.6, [0.9, 0.8, 0.5], { e: 0.5 }); // x 4.7..5.3, z 8.7..9.3
    b.box(6.0, 1, 9.0, 0.6, 0.4, 0.6, [0.9, 0.8, 0.5], { e: 0.5 }); // identical window one tile east
    const g = b.toGeometry(true, true)!;
    const cell = g.getAttribute('aWinCell');
    const perBox = 36; // 6 faces x 2 tris x 3 verts
    for (let face = 0; face < 12; face++) {
      const o = face * 6;
      for (let k = 1; k < 6; k++) expect(cell.getX(o + k)).toBe(cell.getX(o));
    }
    expect(cell.getX(perBox)).not.toBe(cell.getX(0));
  });

  it('works on raw vertex data appended outside tri() (lot scaling / emis patched later)', () => {
    const src = new GeoBatch();
    src.quad([2.8, 0, 3.5], [3.2, 0, 3.5], [3.2, 0.5, 3.5], [2.8, 0.5, 3.5], [1, 1, 1], 0);
    const pos = Float32Array.from(src.pos);
    const col = Float32Array.from(src.col);
    const emis = new Float32Array(6).fill(0.4);
    const out = new Float32Array(6);
    fillWindowCells(pos, col, emis, out, 0, 6);
    expect(new Set(out).size).toBe(1);
  });

  it('only chunk window batches get the attribute, and the material cache key changed with the shader', () => {
    const b = new GeoBatch();
    b.quad([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [1, 1, 1], 0.5);
    expect(b.toGeometry(true)!.getAttribute('aWinCell')).toBeUndefined();
    expect(getEmissiveMaterial().customProgramCacheKey()).toMatch(/^emis6-/);
  });
});

function seededTiles(seed: number): Tile[][] {
  let s = seed >>> 0;
  const rnd = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const styles = ['cobble', 'street', 'one_way', 'tree_avenue', 'bus_tram', 'avenue_4lane', 'highway'];
  const structs = ['road', 'road', 'road', 'pedestrian_street', 'roundabout', 'toll_booth', 'park', 'market', 'courthouse', 'canal', 'bridge', 'none', 'none'];
  const rows: Tile[][] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < MAP_SIZE; x++) {
      const structure = structs[Math.floor(rnd() * structs.length)];
      const elevation = structure === 'bridge' ? 0 : 1 + Math.floor(rnd() * 3);
      row.push({
        x,
        y,
        elevation,
        terrain: elevation === 0 ? 'water' : 'grass',
        structure,
        roadStyle: styles[Math.floor(rnd() * styles.length)],
        bridgeKind: 'stone_arch',
        zone: 'none',
        level: 1,
        variant: 0,
        zoneDensity: 1,
        structureEra: 1,
        buildProgress: rnd() < 0.9 ? 100 : 40,
        powered: rnd() < 0.9,
        hp: 100,
        maxHp: 100,
        onFire: 0,
        plagueTimer: 0,
      } as unknown as Tile);
    }
    rows.push(row);
  }
  return rows;
}

describe('single-pass lamp pool collection', () => {
  it('matches the previous two-walk collector exactly on a seeded map (uncapped, capped, degenerate caps)', () => {
    const tiles = seededTiles(1234567);
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    for (const cap of [undefined, 20000, 5000, 777, 1, 0, Number.NaN]) {
      const a = collectLampPoolPlacements(tiles, mesh, cap);
      const b = collectLampPoolPlacementsReference(tiles, mesh, cap);
      expect(a.tier1Total).toBe(b.tier1Total);
      expect(a.tier2Total).toBe(b.tier2Total);
      expect(a.truncated).toBe(b.truncated);
      expect(a.pools.length).toBe(b.pools.length);
      expect(a.pools).toEqual(b.pools);
      // Colours stay the exported constant references.
      for (let i = 0; i < a.pools.length; i++) expect(a.pools[i].color).toBe(b.pools[i].color);
    }
    // Sanity: the seeded map really exercises sampling (both tiers present, capped run truncates).
    const ref = collectLampPoolPlacementsReference(tiles, mesh, 5000);
    expect(ref.tier1Total).toBeGreaterThan(5000);
    expect(ref.tier2Total).toBeGreaterThan(0);
    expect(ref.truncated).toBe(true);
  });
});

describe('non-allocating environment lighting', () => {
  it('raw form stringifies to exactly the public computeEnvironmentLighting result', () => {
    const raw = createEnvironmentLightingRaw();
    for (const t of [0, 0.18, 0.45, 0.72, 0.78, 0.95, Number.NaN]) {
      for (const q of ['high', 'low'] as const) {
        const viaRaw = environmentLightingToState(computeEnvironmentLightingInto(raw, t, 'Summer', q, 1, 30));
        expect(viaRaw).toEqual(computeEnvironmentLighting(t, 'Summer', q, 1, 30));
      }
    }
  });

  it('reuses the same colour / vector objects across calls', () => {
    const raw = createEnvironmentLightingRaw();
    const sun = raw.sunColor;
    const dir = raw.sunDirection;
    computeEnvironmentLightingInto(raw, 0.2);
    computeEnvironmentLightingInto(raw, 0.9);
    expect(raw.sunColor).toBe(sun);
    expect(raw.sunDirection).toBe(dir);
    expect(raw.sunColor).toBeInstanceOf(THREE.Color);
  });
});
