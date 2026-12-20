import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { getStructureDensityTier, getStructureZoneCategory } from '../sim/constants.ts';
import { isStage2LogisticsBuffer, isStage2TrueProcessor, isStage3Commercial } from '../sim/supplyChain.ts';
import { pickArchetypeForZone } from '../sim/civAi.ts';
import { evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, frontRot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { BUILDING_BUILDERS, pickVariant } from '../render3d/buildings/registry.ts';
import { BUSINESS_BUILDERS } from '../render3d/buildings/businesses.ts';
import {
  COMMERCIAL_INDUSTRIAL_VARIANTS,
  pickCommercialIndustrialVariant,
} from '../render3d/buildings/commercialIndustrialVariants.ts';
import { WORLD_STYLE_BUILDERS, pickExplicitWorldStyleVariant, describeExplicitWorldStyleBuilding } from '../render3d/buildings/worldStyles.ts';
import { REAL_WORLD_DESIGNS } from '../render3d/buildings/realWorld/index.ts';
import { SC3K_VARIANTS } from '../render3d/buildings/sc3kVariants.ts';
import { stratifiedIndex, optimalLatticeStride } from '../render3d/buildings/spatialVariety.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import type { DistrictArchTheme, StructureType, Tile } from '../types.ts';

function batchMaxEmis(bats: readonly GeoBatch[]): number {
  let m = 0;
  for (const bat of bats) {
    for (let i = 0; i < bat.emis.length; i++) if (bat.emis[i] > m) m = bat.emis[i];
  }
  return m;
}

const NEW_PARK_COMMERCIAL: readonly StructureType[] = ['business_park', 'showroom', 'data_center'];
const NEW_PARK_INDUSTRIAL: readonly StructureType[] = ['logistics_hub', 'pharma_lab', 'auto_plant'];

function mkGrid(n = 12): Tile[][] {
  const rows: Tile[][] = [];
  for (let y = 0; y < n; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < n; x++) {
      row.push({ x, y, structure: 'none', zone: 'none', level: 2, multiTileOrigin: null } as unknown as Tile);
    }
    rows.push(row);
  }
  return rows;
}

function buildLot(
  fn: (lot: Lot) => void,
  opts: { st: StructureType; tx?: number; ty?: number; era?: number; level?: number; lit?: number; abandoned?: boolean; theme?: DistrictArchTheme }
) {
  const tiles = mkGrid(12);
  const tx = opts.tx ?? 5, ty = opts.ty ?? 5;
  const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
  const rot = frontRot(tiles, tx, ty, 1, 1);
  const f = new Frame(b, tx + 0.5, ty + 0.5, 0, rot);
  const none = [false, false, false, false];
  const lot: Lot = {
    t: tiles[ty][tx],
    st: opts.st,
    tx,
    ty,
    w: 1,
    h: 1,
    y0: 0,
    f,
    hu: 0.5,
    hv: 0.5,
    style: 'glass',
    theme: opts.theme ?? 'auto_era',
    level: opts.level ?? 2,
    density: 2,
    era: opts.era ?? 4,
    r: (salt: number) => hash01(tx, ty, salt),
    tiles,
    state: undefined as never,
    waterSides: localSides(none, rot),
    waterWorld: none,
    railSides: localSides(none, rot),
    railWorld: none,
    lit: opts.lit ?? 0.72,
    abandoned: Boolean(opts.abandoned),
    damaged: false,
    scorched: false,
    civCol: rgb('#3b82f6'),
    season: 'Summer',
  };
  fn(lot);
  return b;
}

/**
 * The first vertex whose x is not finite or whose height leaves [-0.01, 2.6), or undefined when all are fine.
 * Checked with plain loops and asserted once per building: an expect() per vertex ran hundreds of thousands of
 * assertions and pushed the park sweep past its time limit.
 */
function firstBadVertex(bats: GeoBatch[]): string | undefined {
  for (const bat of bats) {
    const pos = bat.pos;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i];
      const y = pos[i + 1];
      if (!Number.isFinite(x)) return `non-finite x at vertex ${i / 3}`;
      if (!(y >= -0.01 && y < 2.6)) return `height ${y} at vertex ${i / 3} outside [-0.01, 2.6)`;
    }
  }
  return undefined;
}

describe('Commercial & Industrial Parks, New Companies/Factories/Warehouses & Spatial Anti-Clustering', () => {
  it('wires all 6 new commercial & industrial park structures across zones, supply chain, decrees, and save/load', () => {
    for (const st of NEW_PARK_COMMERCIAL) {
      expect(getStructureZoneCategory(st)).toBe('commercial');
      expect(isStage3Commercial(st)).toBe(true);
    }
    for (const st of NEW_PARK_INDUSTRIAL) {
      expect(getStructureZoneCategory(st)).toBe('industrial');
    }
    expect(isStage2LogisticsBuffer('logistics_hub')).toBe(true);
    expect(isStage2TrueProcessor('pharma_lab')).toBe(true);
    expect(isStage2TrueProcessor('auto_plant')).toBe(true);

    expect(getStructureDensityTier('business_park')).toBe(2);
    expect(getStructureDensityTier('showroom')).toBe(2);
    expect(getStructureDensityTier('data_center')).toBe(3);
    expect(getStructureDensityTier('logistics_hub')).toBe(2);
    expect(getStructureDensityTier('pharma_lab')).toBe(3);
    expect(getStructureDensityTier('auto_plant')).toBe(3);

    const w = new WorldState('living_pantheon', 7777);
    w.infiniteMana = true;
    const civ = w.getChosenCiv();
    civ.era = 3;
    civ.autoBuild = false;
    civ.wood = 5000;
    civ.stone = 5000;
    civ.gold = 5000;

    for (let y = 16; y <= 24; y++) {
      for (let x = 16; x <= 28; x++) {
        const t = w.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.structure = 'none';
        t.ownerCivId = civ.id;
        t.zone = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      }
    }
    for (let x = 17; x <= 27; x++) {
      w.tiles[21][x].structure = 'road';
      w.tiles[21][x].roadStyle = 'street';
    }

    const pairs: Array<[StructureType, `civ_${string}`]> = [
      ['business_park', 'civ_business_park'],
      ['showroom', 'civ_showroom'],
      ['data_center', 'civ_data_center'],
      ['logistics_hub', 'civ_logistics_hub'],
      ['pharma_lab', 'civ_pharma_lab'],
      ['auto_plant', 'civ_auto_plant'],
    ];

    pairs.forEach(([st, tool], idx) => {
      const res = w.applyToolToTiles(tool as never, [{ x: 18 + idx, y: 20 }]);
      expect(res.appliedCount, `${tool}: ${res.reason}`).toBe(1);
      expect(w.tiles[20][18 + idx].structure).toBe(st);
      w.tiles[20][18 + idx].buildProgress = 100;
      w.tiles[20][18 + idx].powered = true;
      w.tiles[20][18 + idx].watered = true;
      w.tiles[20][18 + idx].roadConnected = true;
    });

    const eco = evaluateBusinessEcosystem(w.tiles, civ);
    expect(eco.report.distinctCommoditiesProduced).toBeGreaterThanOrEqual(2);
    expect(eco.report.commodityVarietyMult).toBeGreaterThanOrEqual(1);

    // Save/load round-trip preserves all 6 appended PACKED_STRUCTURES entries
    const snap = w.serialize();
    const restored = WorldState.deserialize(snap);
    pairs.forEach(([st], idx) => {
      expect(restored.tiles[20][18 + idx].structure).toBe(st);
    });
  });

  it('builds all 6 new base models + 36 commercial/industrial park variants finite, in-bounds, z-fight-free, and dark when unpowered', () => {
    const allNewBase: StructureType[] = [...NEW_PARK_COMMERCIAL, ...NEW_PARK_INDUSTRIAL];
    for (const st of allNewBase) {
      const fn = BUSINESS_BUILDERS[st as keyof typeof BUSINESS_BUILDERS];
      const litB = buildLot(fn, { st, era: 4, lit: 0.72 });
      const darkB = buildLot(fn, { st, era: 4, lit: 0 });
      const abandB = buildLot(fn, { st, era: 4, lit: 0.72, abandoned: true });

      const bats = [litB.s, litB.e, litB.g, litB.m];
      const totalVerts = bats.reduce((a, bat) => a + bat.pos.length / 3, 0);
      expect(totalVerts, `${st} emits geometry`).toBeGreaterThan(30);
      expect(firstBadVertex(bats), `${st} finite and height in bounds`).toBeUndefined();
      expect(coplanarHits(bats, COPLANAR_STRICT), `${st} z-fighting`).toBe(0);
      expect(batchMaxEmis([darkB.s, darkB.e, darkB.g, darkB.m]), `${st} unpowered dark`).toBe(0);
      expect(batchMaxEmis([abandB.s, abandB.e, abandB.g, abandB.m]), `${st} abandoned dark`).toBe(0);
    }

    expect(COMMERCIAL_INDUSTRIAL_VARIANTS.length).toBeGreaterThanOrEqual(36);
    for (const entry of COMMERCIAL_INDUSTRIAL_VARIANTS) {
      const st = entry.structures[0];
      const litB = buildLot(entry.fn, { st, era: Math.max(4, entry.minEra), lit: 0.72 });
      const darkB = buildLot(entry.fn, { st, era: Math.max(4, entry.minEra), lit: 0 });

      const bats = [litB.s, litB.e, litB.g, litB.m];
      const totalVerts = bats.reduce((a, bat) => a + bat.pos.length / 3, 0);
      expect(totalVerts, `${entry.name} emits geometry`).toBeGreaterThan(24);
      expect(firstBadVertex(bats), `${entry.name} finite and height in bounds`).toBeUndefined();
      expect(coplanarHits(bats, COPLANAR_STRICT), `${entry.name} z-fighting`).toBe(0);
      expect(batchMaxEmis([darkB.s, darkB.e, darkB.g, darkB.m]), `${entry.name} unpowered dark`).toBe(0);
    }
  });

  it('catalog exceeds 500 distinct 3D building designs and reaches all 36 commercial/industrial variants', () => {
    const coreCatalog =
      Object.keys(BUILDING_BUILDERS).length +
      WORLD_STYLE_BUILDERS.length +
      REAL_WORLD_DESIGNS.length +
      SC3K_VARIANTS.length +
      COMMERCIAL_INDUSTRIAL_VARIANTS.length;
    expect(coreCatalog).toBeGreaterThan(500);

    // Every single commercial/industrial variant is reachable through pickCommercialIndustrialVariant
    // The pools grew past 100 looks per structure (700-design catalog), so scan a window wide enough for each to appear.
    const tiles = mkGrid(96);
    for (const entry of COMMERCIAL_INDUSTRIAL_VARIANTS) {
      const st = entry.structures[0];
      let seen = false;
      for (let ty = 0; ty < 96 && !seen; ty++) {
        for (let tx = 0; tx < 96 && !seen; tx++) {
          const lot = {
            t: tiles[ty][tx],
            st,
            tx,
            ty,
            w: 1,
            h: 1,
            era: Math.max(4, entry.minEra),
            level: 2,
            theme: 'auto_era' as DistrictArchTheme,
            r: (s: number) => hash01(tx, ty, s),
          } as unknown as Lot;
          if (pickCommercialIndustrialVariant(st, lot, 'mixed') === entry.fn) seen = true;
        }
      }
      expect(seen, `${entry.name} reachable`).toBe(true);
    }
  });

  it('stratifiedIndex guarantees ZERO adjacent repeats (3x3) for every pool of size >= 4', () => {
    for (const count of [4, 5, 6, 8, 10, 12, 16, 20, 27, 37]) {
      expect(optimalLatticeStride(count)).toBeGreaterThanOrEqual(2);
      for (let ty = 1; ty < 20; ty++) {
        for (let tx = 1; tx < 20; tx++) {
          const center = stratifiedIndex(tx, ty, count, 517 + count);
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nb = stratifiedIndex(tx + dx, ty + dy, count, 517 + count);
              expect(nb, `count=${count} (${tx},${ty}) vs (${tx + dx},${ty + dy})`).not.toBe(center);
            }
          }
        }
      }
    }
  });

  it('eliminates adjacent repeat buildings in painted world-style districts and keeps inspector aligned', () => {
    const tiles = mkGrid(12);
    const themes: DistrictArchTheme[] = [
      'nyc_brownstone',
      'parisian_haussmann',
      'tokyo_modern',
      'nordic_timber',
      'classical_mediterranean',
      'brick_art_deco',
      'glass_metropolis',
      'living_pantheon',
    ];
    for (const theme of themes) {
      for (const st of ['house', 'apartment', 'office_tower'] as const) {
        const level = st === 'house' ? 1 : 2;
        for (let ty = 1; ty < 10; ty++) {
          for (let tx = 1; tx < 10; tx++) {
            const mk = (x: number, y: number) =>
              ({
                t: tiles[y][x],
                st,
                tx: x,
                ty: y,
                w: 1,
                h: 1,
                era: 4,
                level,
                theme,
                r: (s: number) => hash01(x, y, s),
              }) as unknown as Lot;
            const center = pickExplicitWorldStyleVariant(st, mk(tx, ty));
            expect(center).not.toBeNull();
            const desc = describeExplicitWorldStyleBuilding(st, tx, ty, 1, 1, level, theme);
            expect(desc).not.toBeNull();
            // Zero orthogonal or diagonal adjacent repeats!
            for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) {
              const nb = pickExplicitWorldStyleVariant(st, mk(tx + dx, ty + dy));
              expect(nb, `${theme}/${st} at (${tx},${ty}) vs (${tx + dx},${ty + dy})`).not.toBe(center);
            }
          }
        }
      }
    }
  });

  it('produces rich variety with low adjacent repeat rate across organic zones (warehouses, factories, offices, apartments)', () => {
    const tiles = mkGrid(14);
    for (const st of ['warehouse', 'factory', 'office_tower', 'apartment', 'business_park', 'logistics_hub'] as const) {
      const grid: Array<Array<unknown>> = [];
      const unique = new Set<unknown>();
      for (let ty = 0; ty < 12; ty++) {
        const row: unknown[] = [];
        for (let tx = 0; tx < 12; tx++) {
          const lot = {
            t: tiles[ty][tx],
            st,
            tx,
            ty,
            w: 1,
            h: 1,
            era: 4,
            level: st === 'office_tower' || st === 'apartment' ? 3 : 2,
            theme: 'auto_era' as DistrictArchTheme,
            r: (s: number) => hash01(tx, ty, s),
            tiles,
            f: { rot: 0 },
          } as unknown as Lot;
          const v = pickVariant(st, lot, st === 'office_tower' ? 'financial' : 'mixed') ?? BUILDING_BUILDERS[st];
          row.push(v);
          unique.add(v);
        }
        grid.push(row);
      }
      // Every zone type should display a broad spread of distinct designs (never monopolized by 1-2 models)
      expect(unique.size, `${st} distinct models in 12x12 grid`).toBeGreaterThanOrEqual(5);
      let adjPairs = 0;
      let adjSame = 0;
      for (let ty = 0; ty < 12; ty++) {
        for (let tx = 0; tx < 12; tx++) {
          if (tx + 1 < 12) {
            adjPairs++;
            if (grid[ty][tx] === grid[ty][tx + 1]) adjSame++;
          }
          if (ty + 1 < 12) {
            adjPairs++;
            if (grid[ty][tx] === grid[ty + 1][tx]) adjSame++;
          }
        }
      }
      // Adjacent identical-model rate stays strictly below 10% (down from 25-45%!)
      expect(adjSame / adjPairs, `${st} adjacent repeat rate`).toBeLessThan(0.1);
    }
  });

  it('diversifyZoneOptions spreads commercial & industrial park zone growth across distinct company/factory types', () => {
    const w = new WorldState('living_pantheon', 9191);
    const civ = w.getChosenCiv();
    civ.era = 3;
    civ.educationLevel = 75;
    for (let y = 16; y <= 26; y++) {
      for (let x = 16; x <= 26; x++) {
        const t = w.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.structure = 'none';
        t.ownerCivId = civ.id;
        t.powered = true;
        t.watered = true;
        t.roadConnected = true;
      }
    }
    for (let x = 16; x <= 26; x++) w.tiles[21][x].structure = 'road';

    // Grow an 8x2 commercial park strip and verify high type diversity & low adjacent repetition
    const comTypes = new Set<StructureType>();
    let comAdjSame = 0;
    let comAdjPairs = 0;
    for (let y = 19; y <= 20; y++) {
      for (let x = 17; x <= 24; x++) {
        const t = w.tiles[y][x];
        t.zone = 'commercial';
        t.zoneDensity = 2;
        t.structure = pickArchetypeForZone(w, t, 'commercial', 2);
        t.buildProgress = 100;
        comTypes.add(t.structure);
      }
    }
    for (let y = 19; y <= 20; y++) {
      for (let x = 17; x <= 24; x++) {
        if (x + 1 <= 24) {
          comAdjPairs++;
          if (w.tiles[y][x].structure === w.tiles[y][x + 1].structure) comAdjSame++;
        }
        if (y + 1 <= 20) {
          comAdjPairs++;
          if (w.tiles[y][x].structure === w.tiles[y + 1][x].structure) comAdjSame++;
        }
      }
    }
    expect(comTypes.size).toBeGreaterThanOrEqual(5);
    expect(comAdjSame / comAdjPairs).toBeLessThan(0.18);

    // Grow an 8x2 industrial park strip and verify high type diversity & low adjacent repetition
    const indTypes = new Set<StructureType>();
    let indAdjSame = 0;
    let indAdjPairs = 0;
    for (let y = 22; y <= 23; y++) {
      for (let x = 17; x <= 24; x++) {
        const t = w.tiles[y][x];
        t.zone = 'industrial';
        t.zoneDensity = 3;
        t.structure = pickArchetypeForZone(w, t, 'industrial', 3);
        t.buildProgress = 100;
        indTypes.add(t.structure);
      }
    }
    for (let y = 22; y <= 23; y++) {
      for (let x = 17; x <= 24; x++) {
        if (x + 1 <= 24) {
          indAdjPairs++;
          if (w.tiles[y][x].structure === w.tiles[y][x + 1].structure) indAdjSame++;
        }
        if (y + 1 <= 23) {
          indAdjPairs++;
          if (w.tiles[y][x].structure === w.tiles[y + 1][x].structure) indAdjSame++;
        }
      }
    }
    expect(indTypes.size).toBeGreaterThanOrEqual(5);
    expect(indAdjSame / indAdjPairs).toBeLessThan(0.18);
  });
});
