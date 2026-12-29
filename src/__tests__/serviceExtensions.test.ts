import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { recalculateTerritories } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  EXT_LINK_GAP,
  SERVICE_EXTENSION_DEFS,
  SERVICE_EXTENSION_LIST,
  evaluateServiceExtensions,
  findExtensionsForStation,
  findParentForExtension,
  getCivExtensionTotals,
  getStationExtensionBonus,
  serviceExtensionOverlap,
  serviceExtensionPlacementVeto,
  ServiceExtensionType,
} from '../sim/serviceExtensions.ts';
import { landfillNuisanceScale } from '../sim/utilities/waste.ts';
import { getFixedMultiTileDims } from '../sim/constants.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { Frame, Lot, hash01, localSides } from '../render3d/buildings/kit.ts';
import { SERVICE_EXTENSION_BUILDERS } from '../render3d/buildings/serviceExtensionBuildings.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { countDegenerate, findCoplanarOverlaps } from './helpers/render3dProbe.ts';
import type { StructureType, Tile } from '../types.ts';

function makeWorld(seed = 83): { w: WorldState; cid: number } {
  const w = new WorldState('archipelago_realms', seed);
  const cid = w.chosenCivId;
  const civ = w.civs.find((c) => c.id === cid)!;
  for (const c of w.civs) c.autoBuild = false;
  civ.era = 3;
  civ.wood = 5000;
  civ.stone = 5000;
  civ.gold = 5000;
  for (let y = 45; y < 85; y++) {
    for (let x = 45; x < 85; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 2;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = cid;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.roadConnected = true;
      t.watered = true;
      t.powered = true;
      t.buildProgress = 100;
      t.onFire = 0;
    }
  }
  const hall = w.tiles[50][50];
  hall.structure = 'town_hall';
  hall.ownerCivId = cid;
  civ.capital = { x: 50, y: 50 };
  civ.cities = [{ x: 50, y: 50 }];
  recalculateTerritories(w);
  for (let y = 45; y < 85; y++) {
    for (let x = 45; x < 85; x++) {
      w.tiles[y][x].ownerCivId = cid;
      w.tiles[y][x].roadConnected = true;
      w.tiles[y][x].watered = true;
      w.tiles[y][x].powered = true;
    }
  }
  for (let x = 52; x <= 78; x++) {
    const r = w.tiles[62][x];
    r.structure = 'road';
    r.roadStyle = 'street';
  }
  return { w, cid };
}

function stamp(w: WorldState, cid: number, st: StructureType, x: number, y: number, mw = 1, mh = 1) {
  for (let dy = 0; dy < mh; dy++) {
    for (let dx = 0; dx < mw; dx++) {
      const t = w.tiles[y + dy][x + dx];
      t.structure = st;
      t.ownerCivId = cid;
      t.buildProgress = 100;
      t.hp = 200;
      t.maxHp = 200;
      t.level = 1;
      t.multiTileOrigin = mw > 1 || mh > 1 ? { x, y } : null;
      t.multiTileSize = mw > 1 || mh > 1 ? { w: mw, h: mh } : null;
    }
  }
}

function buildExt(
  st: ServiceExtensionType,
  w: number,
  h: number,
  rot: 0 | 1 | 2 | 3,
  lit: number,
) {
  const mk = (): GeoBatch => {
    const x = new GeoBatch();
    x.lodNear = new GeoBatch();
    x.lodFar = new GeoBatch();
    return x;
  };
  const tx = 10;
  const ty = 10;
  const tiles: Tile[][] = Array.from({ length: 24 }, (_, y) =>
    Array.from({ length: 24 }, (_, x) => ({ x, y, structure: 'none', zone: 'none', level: 1, multiTileOrigin: null }) as unknown as Tile),
  );
  tiles[ty][tx - 1].structure = SERVICE_EXTENSION_DEFS[st].parents[0];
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
    level: 1,
    density: 1,
    era: 3,
    r: (salt: number) => hash01(tx, ty, salt),
    tiles,
    state: undefined as never,
    waterSides: localSides(none, rot),
    waterWorld: none,
    railSides: localSides(none, rot),
    railWorld: none,
    lit,
    abandoned: false,
    damaged: false,
    scorched: false,
    civCol: rgb('#3b82f6'),
    season: 'Summer',
    district: 'mixed',
  } as Lot;
  SERVICE_EXTENSION_BUILDERS[st](lot);
  return { batches: [b.s, b.e, b.g, b.m], glass: b.g };
}

describe('Modular Service Building Extensions (Wave 3)', () => {
  it('enforces adjacency veto (EXT_LINK_GAP = 2), maxPerParent, and overlap protection', () => {
    const { w, cid } = makeWorld();
    expect(EXT_LINK_GAP).toBe(2);

    // No parent nearby -> vetoed
    expect(serviceExtensionPlacementVeto(w.tiles, 60, 60, 1, 1, 'hospital_ambulance_bay', cid)).toBeTruthy();

    stamp(w, cid, 'hospital', 60, 60, 1, 1);
    // Overlapping parent blocked
    expect(serviceExtensionOverlap(w.tiles, 60, 60, 1, 1, 'hospital_ambulance_bay')).toBe(true);
    // Direct snap ok
    expect(serviceExtensionPlacementVeto(w.tiles, 61, 60, 1, 1, 'hospital_ambulance_bay', cid)).toBeNull();
    // Across single street ok (boxGap === 2: row 61 sits between hospital y=60 and ext y=62)
    expect(serviceExtensionPlacementVeto(w.tiles, 60, 62, 1, 1, 'hospital_ambulance_bay', cid)).toBeNull();
    // Too far (boxGap >= 3) vetoed
    expect(serviceExtensionPlacementVeto(w.tiles, 60, 63, 1, 1, 'hospital_ambulance_bay', cid)).toBeTruthy();
    expect(serviceExtensionPlacementVeto(w.tiles, 64, 60, 1, 1, 'hospital_ambulance_bay', cid)).toBeTruthy();

    // Enforce maxPerParent = 2 on hospital_ambulance_bay
    stamp(w, cid, 'hospital_ambulance_bay', 61, 60, 1, 1);
    stamp(w, cid, 'hospital_ambulance_bay', 59, 60, 1, 1);
    expect(serviceExtensionPlacementVeto(w.tiles, 60, 59, 1, 1, 'hospital_ambulance_bay', cid)).toBeTruthy();
  });

  it('aggregates hospital, school, fire station, and landfill extension bonuses and handles orphans', () => {
    const { w, cid } = makeWorld();
    // Hospital + all 3 extensions
    stamp(w, cid, 'hospital', 60, 60, 1, 1);
    stamp(w, cid, 'hospital_ambulance_bay', 61, 60, 1, 1);
    stamp(w, cid, 'hospital_research_wing', 58, 60, 2, 1);
    stamp(w, cid, 'hospital_helipad', 60, 59, 1, 1);

    // School + Sports Field + Library Annex
    stamp(w, cid, 'school', 66, 60, 1, 1);
    stamp(w, cid, 'school_sports_field', 67, 60, 2, 1);
    stamp(w, cid, 'school_library_annex', 65, 60, 1, 1);

    // Fire Station + Extra Bay + Hazmat Unit
    stamp(w, cid, 'fire_station', 72, 60, 1, 1);
    stamp(w, cid, 'fire_extra_bay', 73, 60, 1, 1);
    stamp(w, cid, 'fire_hazmat_unit', 71, 60, 1, 1);

    // Landfill + Sorting Plant
    stamp(w, cid, 'landfill', 58, 68, 2, 2);
    stamp(w, cid, 'landfill_sorting_plant', 60, 68, 2, 1);

    evaluateServiceExtensions(w);
    const hb = getStationExtensionBonus(w, w.tiles[60][60])!;
    expect(hb).toBeDefined();
    expect(hb.extraVehicles).toBe(2);
    expect(hb.capacityMultAdd).toBeCloseTo(0.4, 2);
    expect(hb.lorePerTick).toBe(6);
    expect(hb.healthCeilingAdd).toBe(4);
    expect(hb.dispatchRangeAdd).toBe(22);
    expect(hb.driveSpeedMultAdd).toBeCloseTo(0.4, 2);
    expect(hb.capabilities).toContain('helipad');

    const sb = getStationExtensionBonus(w, w.tiles[60][66])!;
    expect(sb).toBeDefined();
    expect(sb.capacityMultAdd).toBeCloseTo(0.45, 2);
    expect(sb.radiusAdd).toBe(3);
    expect(sb.eduPeakAdd).toBe(2);
    expect(sb.lorePerTick).toBe(3);

    const fb = getStationExtensionBonus(w, w.tiles[60][72])!;
    expect(fb).toBeDefined();
    expect(fb.extraVehicles).toBe(2);
    expect(fb.radiusAdd).toBe(2);
    expect(fb.capabilities).toContain('hazmat');
    expect(fb.indFireWorkMult).toBeCloseTo(1.8, 2);

    const lb = getStationExtensionBonus(w, w.tiles[68][58])!;
    expect(lb).toBeDefined();
    expect(lb.enablesRecycleStamp).toBe(true);
    expect(lb.recycleDivertCap).toBe(350);
    expect(landfillNuisanceScale(w.tiles[68][58], w.tiles)).toBeCloseTo(0.5 * 0.65, 3);

    const civTotals = getCivExtensionTotals(w, cid);
    expect(civTotals.lorePerTick).toBe(9);
    expect(civTotals.hasHazmat).toBe(true);
    expect(civTotals.extraFireVehicles).toBe(2);
    expect(civTotals.extraMedicalVehicles).toBe(2);

    expect(findExtensionsForStation(w.tiles, w.tiles[60][60])).toHaveLength(3);
    expect(findParentForExtension(w.tiles, w.tiles[60][61])?.structure).toBe('hospital');

    // Run city evaluation: UTIL_RECYCLE gets stamped on the sorted landfill and LV aura rises near sports field
    evaluateCitySystems(w);
    expect(w.tiles[68][58].sanitationCoverage).toBe(true);

    // Demolishing parent turns extensions into inactive orphans
    w.destroyStructureAt(60, 60);
    evaluateServiceExtensions(w);
    expect(findParentForExtension(w.tiles, w.tiles[60][61])).toBeNull();
    expect(getCivExtensionTotals(w, cid).extraMedicalVehicles).toBe(0);
  });

  it('survives compact save round-trip and re-links cleanly on load', () => {
    const { w, cid } = makeWorld();
    stamp(w, cid, 'fire_station', 60, 60, 1, 1);
    stamp(w, cid, 'fire_hazmat_unit', 61, 60, 1, 1);
    stamp(w, cid, 'school_sports_field', 65, 60, 2, 1);
    stamp(w, cid, 'school', 64, 60, 1, 1);

    const loaded = WorldState.deserialize(w.serialize());
    evaluateServiceExtensions(loaded);
    expect(loaded.tiles[60][61].structure).toBe('fire_hazmat_unit');
    expect(loaded.tiles[60][65].structure).toBe('school_sports_field');
    expect(getStationExtensionBonus(loaded, loaded.tiles[60][60])?.capabilities).toContain('hazmat');
    expect(getStationExtensionBonus(loaded, loaded.tiles[60][64])?.radiusAdd).toBe(3);
  });

  it('builds finite, zero-coplanar, shader-compliant 3D geometry for all 8 extensions', () => {
    for (const def of SERVICE_EXTENSION_LIST) {
      const st = def.type;
      const dims = getFixedMultiTileDims(st) ?? { w: 1, h: 1 };
      for (const rot of [0, 1, 2, 3] as const) {
        const w = rot % 2 === 1 ? dims.h : dims.w;
        const h = rot % 2 === 1 ? dims.w : dims.h;
        const r = buildExt(st, w, h, rot, 0.75);
        expect(findCoplanarOverlaps(r.batches).slice(0, 3), `${st} rot ${rot}`).toEqual([]);
        expect(coplanarHits(r.batches, COPLANAR_STRICT), `${st} rot ${rot} strict`).toBe(0);
        expect(r.batches.reduce((n, x) => n + countDegenerate(x), 0), `${st} deg tris`).toBe(0);
        for (const e of r.glass.emis) {
          expect(e, `${st} glass emissive < 0.90`).toBeLessThan(0.9);
        }
        const dark = buildExt(st, w, h, rot, 0);
        const darkMax = dark.batches.reduce((m, x) => x.emis.reduce((a, e) => Math.max(a, e), m), 0);
        expect(darkMax, `${st} dark lot zero emissive`).toBe(0);
      }
    }
  });
});
