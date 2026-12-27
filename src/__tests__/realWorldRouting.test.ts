/** Which lots get a real-world look, and that the inspector names the look the renderer actually drew. */
import { describe, expect, it, beforeAll } from 'vitest';
import { preloadAllCatalogPacks } from '../render3d/buildings/catalogLoader.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { tileStyleEra } from '../render/styleEra.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { describeRealWorldBuilding } from '../render3d/buildings/registry.ts';
import { REAL_WORLD_DESIGNS } from '../render3d/buildings/realWorld/index.ts';
import { catalogPool, plainSlots } from '../render3d/buildings/cityMix.ts';
import { drawAt } from './helpers/catalogDraw.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../sim/constants.ts';
import { makeBatches } from './helpers/render3dProbe.ts';

type Structure = (typeof REAL_WORLD_DESIGNS)[number]['structure'];

/** What the draw puts on 60x60 2x2 lots: the real-world design, or undefined. */
const pickAll = (st: Structure, district: 'mixed' | 'oldtown' | 'port', theme: 'auto_era' | 'parisian_haussmann') => {
  const out = [];
  for (let tx = 0; tx < 60; tx++) {
    for (let ty = 0; ty < 60; ty++) {
      const look = drawAt(st, tx * 2, ty * 2, 4, { w: 2, h: 2, district, theme });
      out.push(look?.source === 'real' ? look : undefined);
    }
  }
  return out;
};

describe('real-world look routing', () => {
  beforeAll(async () => {
    await preloadAllCatalogPacks();
  });
  it('every design is reachable, with the same odds as any other catalog design', () => {
    expect(REAL_WORLD_DESIGNS.length).toBeGreaterThanOrEqual(15);
    for (const d of REAL_WORLD_DESIGNS) {
      const side = Math.ceil(Math.sqrt(d.minArea ?? 1));
      let seen = false;
      for (let tx = 0; tx < 80 && !seen; tx++) {
        for (let ty = 0; ty < 80 && !seen; ty++) seen = drawAt(d.structure, tx * side, ty * side, d.maxEra ?? 5, { w: side, h: side })?.fn === d.build;
      }
      expect(seen, d.id).toBe(true);
    }
    const pool = catalogPool({ st: 'office_tower', tx: 0, ty: 0, w: 2, h: 2, era: 4, level: 2, district: 'mixed', theme: 'auto_era', designSeed: 0 });
    const real = pool.filter((l) => l.source === 'real').length;
    const share = pickAll('office_tower', 'mixed', 'auto_era').filter(Boolean).length / 3600;
    expect(share).toBeCloseTo(real / (pool.length + plainSlots('office_tower')), 2);
  });

  it('leaves the old town, the port and painted districts alone, and respects the ages of each design', () => {
    for (const st of new Set(REAL_WORLD_DESIGNS.map((d) => d.structure))) {
      expect(pickAll(st, 'oldtown', 'auto_era').filter(Boolean), st).toEqual([]);
      expect(pickAll(st, 'port', 'auto_era').filter(Boolean), st).toEqual([]);
      expect(pickAll(st, 'mixed', 'parisian_haussmann').filter(Boolean), st).toEqual([]);
      for (let tx = 0; tx < 40; tx++) {
        for (const era of [1, 2, 3, 4, 5]) {
          const look = drawAt(st, tx, 3, era, { w: 2, h: 2 });
          if (look?.source !== 'real') continue;
          const d = REAL_WORLD_DESIGNS.find((o) => o.build === look.fn)!;
          expect(era >= d.minEra && era <= (d.maxEra ?? 5), `${d.id} in era ${era}`).toBe(true);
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
