/** Which lots get a real-world look, and that the inspector names the look the renderer actually drew. */
import { describe, expect, it } from 'vitest';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { tileStyleEra } from '../render/styleEra.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { hash01 } from '../render3d/buildings/kit.ts';
import { describeRealWorldBuilding } from '../render3d/buildings/registry.ts';
import { REAL_WORLD_DESIGNS, REAL_WORLD_SHARE, selectRealWorldDesign } from '../render3d/buildings/realWorld/index.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../sim/constants.ts';
import { makeBatches } from './helpers/render3dProbe.ts';

const dice = (tx: number, ty: number) => (salt: number) => hash01(tx, ty, salt);

const pickAll = (st: (typeof REAL_WORLD_DESIGNS)[number]['structure'], district: 'mixed' | 'oldtown' | 'port', theme: 'auto_era' | 'parisian_haussmann') => {
  const out = [];
  for (let tx = 0; tx < 60; tx++) for (let ty = 0; ty < 60; ty++) out.push(selectRealWorldDesign(st, dice(tx, ty), 4, 4, district, theme));
  return out;
};

describe('real-world look routing', () => {
  it('every design is reachable and the earlier looks keep most lots', () => {
    expect(REAL_WORLD_DESIGNS.length).toBeGreaterThanOrEqual(15);
    for (const d of REAL_WORLD_DESIGNS) {
      const area = d.minArea ?? 1;
      let seen = false;
      for (let tx = 0; tx < 80 && !seen; tx++) for (let ty = 0; ty < 80 && !seen; ty++) seen = selectRealWorldDesign(d.structure, dice(tx, ty), area, d.maxEra ?? 5, 'mixed', 'auto_era') === d;
      expect(seen, d.id).toBe(true);
    }
    const picks = pickAll('office_tower', 'mixed', 'auto_era');
    const share = picks.filter(Boolean).length / picks.length;
    expect(share).toBeGreaterThan(REAL_WORLD_SHARE - 0.06);
    expect(share).toBeLessThan(REAL_WORLD_SHARE + 0.06);
  });

  it('leaves the old town, the port and painted districts alone, and respects the ages of each design', () => {
    for (const st of new Set(REAL_WORLD_DESIGNS.map((d) => d.structure))) {
      expect(pickAll(st, 'oldtown', 'auto_era').filter(Boolean), st).toEqual([]);
      expect(pickAll(st, 'port', 'auto_era').filter(Boolean), st).toEqual([]);
      expect(pickAll(st, 'mixed', 'parisian_haussmann').filter(Boolean), st).toEqual([]);
      for (let tx = 0; tx < 40; tx++) {
        for (const era of [1, 2, 3, 4, 5]) {
          const d = selectRealWorldDesign(st, dice(tx, 3), 4, era, 'mixed', 'auto_era');
          if (d) expect(era >= d.minEra && era <= (d.maxEra ?? 5), `${d.id} in era ${era}`).toBe(true);
        }
      }
    }
  });

  it('the inspector names exactly the lots the showcase city draws with a real-world look', () => {
    const state = createShowcaseMetropolis();
    // the showcase paints its downtown with a district style, which real-world looks leave alone
    for (const d of state.districts) if (d.archTheme === 'brick_art_deco') d.archTheme = 'auto_era';
    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
    const drawn = new Map<string, string>();
    const originals = REAL_WORLD_DESIGNS.map((d) => d.build);
    try {
      REAL_WORLD_DESIGNS.forEach((d, i) => {
        d.build = (lot) => {
          drawn.set(`${lot.tx},${lot.ty}`, d.label);
          originals[i](lot);
        };
      });
      const n = Math.ceil(state.tiles.length / CHUNK);
      for (let cy = 0; cy < n; cy++) {
        for (let cx = 0; cx < n; cx++) {
          buildBuildingsChunk({ state, tiles: state.tiles, mesh, x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK, season: 'Summer', batches: makeBatches() });
        }
      }
    } finally {
      REAL_WORLD_DESIGNS.forEach((d, i) => (d.build = originals[i]));
    }
    const described = new Map<string, string>();
    for (const row of state.tiles) {
      for (const t of row) {
        if (t.structure === 'none' || t.buildProgress < 100 || !isMultiTilePrimary(t)) continue;
        const sz = getMultiTileSize(t);
        const theme = state.districts.find((d) => d.id === t.districtId)?.archTheme ?? 'auto_era';
        const era = tileStyleEra(t.structureEra || state.getCiv(t.ownerCivId)?.era || 1, t.x, t.y);
        const info = describeRealWorldBuilding(t.structure, state.tiles, t.x, t.y, sz.w, sz.h, era, theme);
        if (info) described.set(`${t.x},${t.y}`, info.label);
      }
    }
    expect(drawn.size).toBeGreaterThan(5);
    expect(described).toEqual(drawn);
  }, 240_000);
});
