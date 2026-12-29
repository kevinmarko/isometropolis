import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { recalculateTerritories } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  ZONE_META,
  getStructureDensityTier,
  getStructureZoneCategory,
} from '../sim/constants.ts';
import { STRUCTURE_DEFS } from '../sim/constants/structures.ts';
import { TOOL_DEFS } from '../sim/constants/tools.ts';
import { jobsProvidedBy } from '../sim/city/cityPasses.ts';
import { tileHousingCapacity } from '../sim/serviceCapacity.ts';
import { computeDesirability } from '../sim/desirability.ts';
import { pickArchetypeForZone } from '../sim/ai/zoneDemand.ts';
import { demandForZone } from '../sim/ai/zoneGrowth.ts';
import { getToolZoneCategoryInWorld } from '../sim/world/toolPreview.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, hash01, localSides } from '../render3d/buildings/kit.ts';
import {
  buildShophouse,
  buildMixedBlock,
  buildMixedTower,
} from '../render3d/buildings/archetypes.ts';
import {
  describeExplicitWorldStyleBuilding,
  worldStylesFor,
} from '../render3d/buildings/worldStyles.ts';
import { processZonesForCiv } from '../sim/ai/zoneGrowth.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { countDegenerate, findCoplanarOverlaps } from './helpers/render3dProbe.ts';
import type { StructureType, Tile } from '../types.ts';

function buildMixed(
  st: 'shophouse' | 'mixed_block' | 'mixed_tower',
  w = 1,
  h = 1,
  opts: { rot?: number; lit?: number; abandoned?: boolean; era?: number; tx?: number; level?: number; lod?: boolean; district?: string } = {},
) {
  const { rot = 0, lit = 0.75, abandoned = false, era = st === 'mixed_tower' ? 4 : st === 'mixed_block' ? 3 : 2, tx = 10, level = 2, lod = true, district = 'mixed' } = opts;
  const mk = (): GeoBatch => {
    const x = new GeoBatch();
    if (lod) {
      x.lodNear = new GeoBatch();
      x.lodFar = new GeoBatch();
    }
    return x;
  };
  const ty = 10;
  const tiles: Tile[][] = Array.from({ length: 24 }, (_, y) =>
    Array.from({ length: 24 }, (_, x) => ({ x, y, structure: 'none', zone: 'mixed', zoneDensity: 2, level: 1, multiTileOrigin: null }) as unknown as Tile),
  );
  const b = { s: mk(), e: mk(), g: mk(), m: mk() };
  const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
  const none = [false, false, false, false];
  const lot = {
    t: tiles[ty][tx],
    st,
    tx,
    ty,
    w,
    h,
    y0: 0,
    f,
    hu: (f.odd ? h : w) / 2,
    hv: (f.odd ? w : h) / 2,
    style: 'brick',
    theme: 'auto_era',
    level,
    density: st === 'mixed_tower' ? 3 : st === 'mixed_block' ? 2 : 1,
    era,
    r: (salt: number) => hash01(tx, ty, salt),
    tiles,
    state: undefined as never,
    waterSides: localSides(none, rot),
    waterWorld: none,
    railSides: localSides(none, rot),
    railWorld: none,
    lit,
    abandoned,
    damaged: false,
    scorched: false,
    civCol: rgb('#14b8a6'),
    season: 'Summer',
    district,
  } as Lot;
  if (st === 'shophouse') buildShophouse(lot);
  else if (st === 'mixed_block') buildMixedBlock(lot);
  else buildMixedTower(lot);
  const batches = [b.s, b.e, b.g, b.m];
  const maxY = batches.reduce((m, x) => x.pos.reduce((a, v, i) => (i % 3 === 1 ? Math.max(a, v) : a), m), 0);
  const tris = batches.reduce((n, x) => n + x.pos.length / 9, 0);
  return { batches, glass: b.g, maxY, tris, tx, ty, w, h };
}

function makeFlatWorld(seed = 42): WorldState {
  const w = new WorldState('archipelago_realms', seed);
  const cid = w.chosenCivId;
  const civ = w.civs.find((c) => c.id === cid)!;
  for (const c of w.civs) c.autoBuild = false;
  for (let y = 50; y < 80; y++) {
    for (let x = 50; x < 80; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.zoneDensity = 1;
      t.ownerCivId = cid;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.roadConnected = false;
      t.watered = true;
      t.powered = true;
    }
  }
  const hall = w.tiles[55][55];
  hall.structure = 'town_hall';
  hall.buildProgress = 100;
  hall.ownerCivId = cid;
  civ.capital = { x: 55, y: 55 };
  civ.cities = [{ x: 55, y: 55 }];
  recalculateTerritories(w);
  for (let y = 50; y < 80; y++) {
    for (let x = 50; x < 80; x++) w.tiles[y][x].ownerCivId = cid;
  }
  return w;
}

describe('Mixed-Use Zoning (zone_mixed)', () => {
  it('defines mixed zone metadata, tool def, and 3 dedicated structures with dual R+C mappings', () => {
    expect(ZONE_META.mixed.label).toBe('Mixed-Use');
    expect(ZONE_META.mixed.solid).toBe('#14b8a6');
    expect(TOOL_DEFS.zone_mixed).toBeDefined();
    for (const [st, tier] of [
      ['shophouse', 1],
      ['mixed_block', 2],
      ['mixed_tower', 3],
    ] as [StructureType, number][]) {
      expect(STRUCTURE_DEFS[st]).toBeDefined();
      expect(STRUCTURE_DEFS[st].housing).toBeGreaterThan(0);
      expect(getStructureZoneCategory(st)).toBe('mixed');
      expect(getStructureDensityTier(st)).toBe(tier);
    }
  });

  it('paints zone_mixed and previews both housing and jobs deltas', () => {
    const w = makeFlatWorld();
    w.activeZoneDensity = 2;
    expect(getToolZoneCategoryInWorld(w as unknown as Parameters<typeof getToolZoneCategoryInWorld>[0], 'zone_mixed')).toBe('mixed');
    const coords = [
      { x: 60, y: 60 },
      { x: 61, y: 60 },
      { x: 62, y: 60 },
    ];
    const preview = w.previewToolDetails('zone_mixed', coords);
    expect(preview.housingDelta).toBeGreaterThan(0);
    expect(preview.jobsDelta).toBeGreaterThan(0);

    const res = w.applyToolToTiles('zone_mixed', coords);
    expect(res.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[60][60].zone).toBe('mixed');
  });

  it('picks era-gated mixed-use archetypes for tiers 1-3 and blends R+C demand', () => {
    const w = makeFlatWorld();
    const civ = w.civs.find((c) => c.id === w.chosenCivId)!;
    const t = w.tiles[60][60];
    t.zone = 'mixed';
    const rng = () => 0.1;
    civ.era = 1;
    expect(pickArchetypeForZone(w, t, 'mixed', 1, undefined, undefined, rng)).toBe('shophouse');
    expect(pickArchetypeForZone(w, t, 'mixed', 2, undefined, undefined, rng)).toBe('shophouse');
    civ.era = 2;
    expect(pickArchetypeForZone(w, t, 'mixed', 2, undefined, undefined, rng)).toBe('mixed_block');
    expect(pickArchetypeForZone(w, t, 'mixed', 3, undefined, undefined, rng)).toBe('mixed_block');
    civ.era = 3;
    expect(pickArchetypeForZone(w, t, 'mixed', 3, undefined, undefined, rng)).toBe('mixed_tower');

    expect(demandForZone({ residential: 80, commercial: 20, industrial: 0 }, 'mixed')).toBeCloseTo(56, 1);
    expect(demandForZone({ residential: 0, commercial: 60, industrial: 0 }, 'mixed')).toBeCloseTo(36, 1);

    const des = computeDesirability(w, t, 'mixed');
    expect(Number.isFinite(des.score)).toBe(true);
    expect(des.score).toBeGreaterThanOrEqual(0);
    expect(des.score).toBeLessThanOrEqual(100);
  });

  it('counts mixed-use buildings toward both housing and commercial jobs on one footprint', () => {
    const w = makeFlatWorld();
    const civ = w.civs.find((c) => c.id === w.chosenCivId)!;
    civ.era = 3;
    const road = w.tiles[61][60];
    road.structure = 'road';
    road.roadStyle = 'street';
    const lot = w.tiles[60][60];
    lot.zone = 'mixed';
    lot.zoneDensity = 2;
    lot.structure = 'mixed_block';
    lot.structureEra = 2;
    lot.level = 2;
    lot.buildProgress = 100;
    lot.roadConnected = true;

    const housing = tileHousingCapacity(lot);
    const jobs = jobsProvidedBy('mixed_block', 2);
    expect(housing).toBeGreaterThan(30);
    expect(jobs).toBeGreaterThanOrEqual(20);

    const reports = evaluateCitySystems(w);
    w.recalculatePopAndCap();
    const rep = reports.get(w.chosenCivId)!;
    expect(civ.housingCap).toBeGreaterThanOrEqual(housing);
    expect(rep.comJobs).toBeGreaterThanOrEqual(jobs);
  });

  it('organically grows a mixed-use building on a serviced road-adjacent zone_mixed lot', () => {
    const w = makeFlatWorld(77);
    const cid = w.chosenCivId;
    const civ = w.civs.find((c) => c.id === cid)!;
    civ.era = 2;
    civ.wood = 2000;
    civ.stone = 2000;
    civ.gold = 2000;
    civ.housingCap = 10;
    civ.population = 40;
    const plant = w.tiles[56][56];
    plant.structure = 'power_plant';
    plant.buildProgress = 100;
    plant.ownerCivId = cid;
    for (let x = 58; x <= 64; x++) {
      const r = w.tiles[61][x];
      r.structure = 'road';
      r.roadStyle = 'street';
      r.buildProgress = 100;
      r.ownerCivId = cid;
      const lot = w.tiles[60][x];
      lot.zone = 'mixed';
      lot.zoneDensity = 2;
      lot.structure = 'none';
      lot.ownerCivId = cid;
      lot.watered = true;
      lot.powered = true;
      lot.roadConnected = true;
    }
    evaluateCitySystems(w);
    for (let x = 58; x <= 64; x++) {
      const lot = w.tiles[60][x];
      lot.watered = true;
      lot.powered = true;
      lot.roadConnected = true;
      lot.missingUtility = undefined;
    }
    const zonedLots = Array.from({ length: 7 }, (_, i) => w.tiles[60][58 + i]);
    for (let i = 0; i < 6; i++) {
      processZonesForCiv(w, civ, { residential: 80, commercial: 70, industrial: 10 }, [], zonedLots);
    }
    let grown = 0;
    for (let x = 58; x <= 64; x++) {
      const st = w.tiles[60][x].structure;
      if (st === 'shophouse' || st === 'mixed_block' || st === 'mixed_tower') grown++;
    }
    expect(grown).toBeGreaterThan(0);
  });

  it('reduces traffic weight relative to separate R + C footprints', () => {
    const mixed = makeFlatWorld(101);
    const split = makeFlatWorld(101);
    for (const w of [mixed, split]) {
      const cid = w.chosenCivId;
      for (let x = 54; x <= 70; x++) {
        const r = w.tiles[62][x];
        r.structure = 'road';
        r.roadStyle = 'street';
        r.buildProgress = 100;
        r.ownerCivId = cid;
      }
      w.civs.find((c) => c.id === cid)!.era = 3;
    }
    for (let x = 55; x <= 60; x++) {
      const m = mixed.tiles[61][x];
      m.zone = 'mixed';
      m.zoneDensity = 2;
      m.structure = 'mixed_block';
      m.structureEra = 2;
      m.level = 2;
      m.buildProgress = 100;
      m.roadConnected = true;

      const rTile = split.tiles[61][x];
      rTile.zone = 'residential';
      rTile.zoneDensity = 2;
      rTile.structure = 'apartment';
      rTile.structureEra = 2;
      rTile.level = 2;
      rTile.buildProgress = 100;
      rTile.roadConnected = true;

      const cTile = split.tiles[63][x];
      cTile.zone = 'commercial';
      cTile.zoneDensity = 2;
      cTile.structure = 'emporium';
      cTile.structureEra = 2;
      cTile.level = 2;
      cTile.buildProgress = 100;
      cTile.roadConnected = true;
    }
    evaluateCitySystems(mixed);
    evaluateCitySystems(split);
    const sumLoad = (w: WorldState) => {
      let total = 0;
      for (let x = 54; x <= 70; x++) total += w.tiles[62][x].trafficLoad ?? 0;
      return total;
    };
    expect(sumLoad(mixed)).toBeLessThanOrEqual(sumLoad(split));
  });

  it('survives packed serialize/deserialize, snapshot round-trip, and rejects corrupt ex.zo', () => {
    const w = makeFlatWorld();
    const t = w.tiles[60][60];
    t.zone = 'mixed';
    t.zoneDensity = 2;
    t.structure = 'mixed_block';
    t.buildProgress = 100;
    const t2 = w.tiles[61][60];
    t2.zone = 'mixed';
    t2.zoneDensity = 3;
    t2.structure = 'mixed_tower';
    t2.buildProgress = 100;
    const t3 = w.tiles[62][60];
    t3.zone = 'mixed';
    t3.structure = 'shophouse';
    t3.buildProgress = 100;

    // Compact browser save
    const json = w.serialize();
    const loaded = WorldState.deserialize(json);
    expect(loaded.tiles[60][60].zone).toBe('mixed');
    expect(loaded.tiles[60][60].structure).toBe('mixed_block');
    expect(loaded.tiles[61][60].zone).toBe('mixed');
    expect(loaded.tiles[61][60].structure).toBe('mixed_tower');
    expect(loaded.tiles[62][60].zone).toBe('mixed');
    expect(loaded.tiles[62][60].structure).toBe('shophouse');

    // Snapshot round-trip
    const snap = JSON.parse(JSON.stringify(w.toSnapshot()));
    const restored = new WorldState();
    restored.restoreFromSnapshot(snap);
    expect(restored.tiles[60][60].zone).toBe('mixed');
    expect(restored.tiles[61][60].structure).toBe('mixed_tower');

    // Corrupted ex.zo falls back cleanly to base packed zone (never injects invalid string)
    const corrupt = JSON.parse(json) as { tileExtras: Array<[number, Record<string, unknown>]> };
    const idx = 60 * 128 + 60;
    const hit = corrupt.tileExtras.find(([i]) => i === idx);
    if (hit) hit[1].zo = 'bogus_zone';
    const loadedCorrupt = WorldState.deserialize(JSON.stringify(corrupt));
    expect(['none', 'residential', 'commercial', 'industrial', 'mixed']).toContain(loadedCorrupt.tiles[60][60].zone);
  });

  it('builds valid, grounded, non-overlapping 3D geometry with shader-compliant emissive bands', () => {
    const specs: Array<['shophouse' | 'mixed_block' | 'mixed_tower', number, number]> = [
      ['shophouse', 0.24, 0.43],
      ['mixed_block', 0.47, 0.75],
      ['mixed_tower', 1.15, 1.96],
    ];
    for (const [st, minTop, maxTop] of specs) {
      for (const rot of [0, 1, 2, 3]) {
        const r = buildMixed(st, 1, 1, { rot, lit: 0.75, lod: true });
        expect(r.tris, `${st} rot ${rot}`).toBeGreaterThan(80);
        expect(r.maxY, `${st} maxY >= ${minTop}`).toBeGreaterThanOrEqual(minTop);
        expect(r.maxY, `${st} maxY <= ${maxTop}`).toBeLessThanOrEqual(maxTop);
        expect(findCoplanarOverlaps(r.batches).slice(0, 3), `${st} rot ${rot} overlaps`).toEqual([]);
        expect(coplanarHits(r.batches, COPLANAR_STRICT), `${st} rot ${rot} strict coplanar`).toBe(0);
        expect(r.batches.reduce((n, x) => n + countDegenerate(x), 0), `${st} deg tris`).toBe(0);
        // Strict emissive check: no window glass in neon band (>= 0.90)
        for (const e of r.glass.emis) {
          expect(e, `${st} glass emissive < 0.90`).toBeLessThan(0.9);
        }
        // Dark lot must produce zero emissive
        const dark = buildMixed(st, 1, 1, { rot, lit: 0, lod: true });
        const darkMax = dark.batches.reduce((m, x) => x.emis.reduce((a, e) => Math.max(a, e), m), 0);
        expect(darkMax, `${st} dark lot zero emissive`).toBe(0);
      }
      // Organic cityMix route (`auto_era`) plus explicit architectural theme pairing
      expect(worldStylesFor(st, 1, st === 'mixed_tower' ? 4 : 3, 'mixed', 'auto_era').length, `auto_era/${st}`).toBeGreaterThan(0);
      for (const theme of ['parisian_haussmann', 'tokyo_modern', 'nyc_brownstone', 'hong_kong_kowloon', 'venetian_waterfront'] as const) {
        const desc = describeExplicitWorldStyleBuilding(st, 10, 10, 1, 1, 2, theme);
        expect(desc, `${theme}/${st}`).not.toBeNull();
        expect(desc!.label.length, `${theme}/${st} label`).toBeGreaterThan(0);
      }
    }
  });
});
