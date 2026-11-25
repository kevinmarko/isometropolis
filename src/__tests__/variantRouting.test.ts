/**
 * PR #3 review F2: the AD5 mid-rise variants (Parisian block, shop-house, ribbon office) must be reachable in the
 * showcase (every lot zoneDensity 3) and must not be gated on zoneDensity.
 */
import { describe, expect, it } from 'vitest';
import type { Tile } from '../types.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { BUILDING_BUILDERS, districtVariant } from '../render3d/buildings/registry.ts';
import { lotDistrict } from '../render3d/buildings/districtStyle.ts';
import { buildMidRiseOffice, buildMixedUse, buildParisianBlock } from '../render3d/buildings/archetypes.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { Frame, Lot, frontRot, hash01, localSides } from '../render3d/buildings/kit.ts';

describe('mid-rise variant routing', () => {
  it('Parisian blocks and shop-houses appear in the showcase, where every lot is zoneDensity 3', () => {
    const state = createShowcaseMetropolis();
    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
    const seen = new Map<unknown, number>();
    const orig = { ...BUILDING_BUILDERS };
    try {
      for (const st of ['apartment', 'emporium', 'office_tower'] as const) {
        BUILDING_BUILDERS[st] = (lot: Lot) => {
          const d = lotDistrict(lot);
          const v = districtVariant(st, { ...lot, district: d }, d);
          if (v) seen.set(v, (seen.get(v) ?? 0) + 1);
          orig[st](lot);
        };
      }
      const nb = (): GeoBatch => new GeoBatch();
      const n = Math.ceil(state.tiles.length / CHUNK);
      for (let cy = 0; cy < n; cy++) {
        for (let cx = 0; cx < n; cx++) {
          buildBuildingsChunk({ state, tiles: state.tiles, mesh, x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK, season: 'Summer', batches: { solid: nb(), emissive: nb(), glass: nb(), metal: nb(), ground: nb(), water: nb() } });
        }
      }
    } finally {
      Object.assign(BUILDING_BUILDERS, orig);
    }
    expect(seen.get(buildParisianBlock) ?? 0, 'Parisian block').toBeGreaterThan(0);
    expect(seen.get(buildMixedUse) ?? 0, 'shop-house').toBeGreaterThan(0);
  }, 240_000);

  it('the ribbon office is reachable for a density-3, level-2 lot (the gate ignores zoneDensity)', () => {
    const N = 20;
    const tiles: Tile[][] = [];
    for (let y = 0; y < N; y++) {
      const row: Tile[] = [];
      for (let x = 0; x < N; x++) row.push({ x, y, structure: 'none', zone: 'none', level: 1, multiTileOrigin: null } as unknown as Tile);
      tiles.push(row);
    }
    for (let x = 0; x < N; x++) tiles[11][x].structure = 'road';
    const none = [false, false, false, false];
    const make = (tx: number, ty: number, level: number): Lot => {
      const rot = frontRot(tiles, tx, ty, 1, 1);
      const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      const f = new Frame(b, tx + 0.5, ty + 0.5, 0, rot);
      return {
        t: tiles[ty][tx], st: 'office_tower', tx, ty, w: 1, h: 1, y0: 0, f, hu: 0.5, hv: 0.5, style: 'brick', theme: 'auto_era',
        level, density: 3, era: 4, r: (salt: number) => hash01(tx, ty, salt), tiles, state: undefined as never,
        waterSides: localSides(none, rot), waterWorld: none, railSides: localSides(none, rot), railWorld: none,
        lit: 0.7, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer', district: 'mixed',
      } as Lot;
    };
    let hits = 0;
    for (let tx = 0; tx < N; tx++) for (let ty = 0; ty < 11; ty++) if (districtVariant('office_tower', make(tx, ty, 2), 'mixed') === buildMidRiseOffice) hits++;
    expect(hits).toBeGreaterThan(0);
  });
});
