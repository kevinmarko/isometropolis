import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { diagnoseTileUpgrade, recalculateTerritories } from '../sim/civAi.ts';
import { accumulateStructureCount, createEmptyCounts } from '../sim/ai/civEconomy.ts';
import { buildingBaseParkingStalls } from '../sim/parkingEconomy.ts';
import { isTelecomBoostedCommercial } from '../sim/telecom.ts';
import { COMMERCIAL_SOUGHT_COMMODITIES } from '../sim/businessEcosystem.ts';
import { STRUCTURE_DEFS } from '../sim/constants/structures.ts';
import { createDefaultDistrictPolicies, isTileHeavyTrafficBanned } from '../sim/districts.ts';
import { TRUCK_BAN_COST } from '../sim/freightNetwork.ts';
import { resolveDecreeStructureInWorld } from '../sim/world/toolPreview.ts';
import { createTransitLineInWorld, deleteTransitLineInWorld, updateTransitLineInWorld } from '../sim/world/transitLines.ts';
import { buildUtilityLedger } from '../sim/utilities/ledger.ts';
import { evaluateServiceExtensions } from '../sim/serviceExtensions.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { countDegenerate } from './helpers/render3dProbe.ts';
import type { StructureType } from '../types.ts';

function makeWorld(seed = 707): { w: WorldState; cid: number } {
  const w = new WorldState('archipelago_realms', seed);
  const cid = w.chosenCivId;
  const civ = w.civs.find((c) => c.id === cid)!;
  for (const c of w.civs) c.autoBuild = false;
  civ.era = 3;
  civ.wood = 9000;
  civ.stone = 9000;
  civ.gold = 9000;
  w.faith = 500;
  for (let y = 30; y < 85; y++) {
    for (let x = 30; x < 85; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = cid;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
      t.hasSubwayStation = undefined;
      t.subwayTunnel = undefined;
      t.hasStreetTrees = undefined;
      t.hasWideSidewalks = undefined;
      t.hasSoundBarriers = undefined;
      t.heavyTrafficBan = undefined;
      t.hasBikeLane = undefined;
      t.hasBusLane = undefined;
      t.noStreetParking = undefined;
      t.parkingFee = undefined;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.buildProgress = 100;
      t.onFire = 0;
      t.roadDir = undefined;
    }
  }
  const hall = w.tiles[35][35];
  hall.structure = 'town_hall';
  hall.ownerCivId = cid;
  civ.capital = { x: 35, y: 35 };
  civ.cities = [{ x: 35, y: 35 }];
  recalculateTerritories(w);
  for (let y = 30; y < 85; y++) {
    for (let x = 30; x < 85; x++) {
      w.tiles[y][x].ownerCivId = cid;
      w.tiles[y][x].watered = true;
      w.tiles[y][x].powered = true;
      w.tiles[y][x].roadConnected = true;
    }
  }
  return { w, cid };
}

function stamp(
  w: WorldState,
  cid: number,
  st: StructureType,
  x: number,
  y: number,
  mw = 1,
  mh = 1,
  extra: Record<string, unknown> = {}
) {
  for (let dy = 0; dy < mh; dy++) {
    for (let dx = 0; dx < mw; dx++) {
      const t = w.tiles[y + dy][x + dx];
      t.structure = st;
      t.ownerCivId = cid;
      t.buildProgress = 100;
      t.level = 1;
      t.hp = STRUCTURE_DEFS[st].maxHp || 100;
      t.maxHp = t.hp;
      t.multiTileOrigin = mw > 1 || mh > 1 ? { x, y } : null;
      t.multiTileSize = mw > 1 || mh > 1 ? { w: mw, h: mh } : null;
      Object.assign(t, extra);
    }
  }
}

function makeBatches(): ChunkBatches {
  const mk = () => {
    const b = new GeoBatch();
    b.lodNear = new GeoBatch();
    b.lodFar = new GeoBatch();
    return b;
  };
  return { ground: mk(), water: mk(), solid: mk(), emissive: mk(), glass: mk(), metal: mk() };
}

describe('Waves 1-5 + PR #253 Audit Fixes', () => {
  it('Wave 1: mixed-use buildings earn direct income, can upgrade, provide parking stalls, broadband, and retail B2B demand', () => {
    const { w, cid } = makeWorld();
    const mixed: StructureType[] = ['shophouse', 'mixed_block', 'mixed_tower'];
    for (let i = 0; i < mixed.length; i++) {
      const st = mixed[i];
      const t = w.tiles[45][45 + i];
      stamp(w, cid, st, 45 + i, 45, 1, 1, { zone: 'mixed', zoneDensity: (i + 1) as 1 | 2 | 3 });
      expect(COMMERCIAL_SOUGHT_COMMODITIES[st]?.length ?? 0).toBeGreaterThan(0);
      expect(buildingBaseParkingStalls(t, false)).toBeGreaterThan(0);
      expect(diagnoseTileUpgrade(w, t)).not.toBeNull();
    }
    expect(isTelecomBoostedCommercial('mixed_tower')).toBe(true);

    const counts = createEmptyCounts();
    accumulateStructureCount(w, counts, w.tiles[45][45]);
    accumulateStructureCount(w, counts, w.tiles[45][46]);
    accumulateStructureCount(w, counts, w.tiles[45][47]);
    expect(counts.houses).toBeGreaterThan(0);
    expect(counts.townhouses).toBeGreaterThan(0);
    expect(counts.apartments).toBeGreaterThan(0);
    expect(counts.specialtyComGoldBonus).toBeGreaterThan(10);
    expect(counts.specialtyLoreBonus).toBeGreaterThan(3);
  });

  it('Wave 2: parking_garage keeps parkingFee & clears source, dock inland blocked, unit home reverts on undo, tsunami_buoy rotates in place', () => {
    const { w, cid } = makeWorld();
    stamp(w, cid, 'parking_garage', 50, 50, 1, 1, { parkingFee: 4 });
    const mv = w.relocateBuilding(50, 50, 55, 50, 0);
    expect(mv.ok).toBe(true);
    expect(w.tiles[50][50].parkingFee).toBeUndefined();
    expect(w.tiles[50][55].parkingFee).toBe(4);

    // Coastal dock cannot be relocated onto dry inland grass
    w.tiles[60][40].terrain = 'deep_water';
    w.tiles[60][40].elevation = 0;
    stamp(w, cid, 'dock', 41, 60, 1, 1);
    const inland = w.relocateBuilding(41, 60, 58, 58, 0);
    expect(inland.ok).toBe(false);

    // ore_extractor invalid preview tints red instead of green
    stamp(w, cid, 'ore_extractor', 42, 42, 2, 2);
    const orePrev = w.canRelocateTo(42, 42, 62, 62, 0);
    expect(orePrev.ok).toBe(false);
    expect(orePrev.cells.every((c) => !c.ok)).toBe(true);

    // tsunami_buoy rotates in place cleanly
    w.tiles[65][65].terrain = 'deep_water';
    w.tiles[65][65].elevation = 0;
    stamp(w, cid, 'tsunami_buoy', 65, 65, 1, 1, { buildingRot: 0 });
    expect(w.relocateBuilding(65, 65, 65, 65, 1).ok).toBe(true);
    expect(w.tiles[65][65].buildingRot).toBe(1);

    // Unit homeX/homeY reverts on Undo of building relocation
    stamp(w, cid, 'house', 70, 70, 1, 1);
    w.units.push({
      id: 999001,
      civId: cid,
      role: 'worker',
      x: 70,
      y: 70,
      homeX: 70,
      homeY: 70,
      hp: 100,
      maxHp: 100,
    } as never);
    const uMove = w.relocateBuilding(70, 70, 74, 70, 0);
    expect(uMove.ok).toBe(true);
    const movedUnit = w.units.find((u) => u.id === 999001)!;
    expect(movedUnit.homeX).toBe(74);
    expect(w.undo().restored).toBe(true);
    expect(movedUnit.homeX).toBe(70);
  });

  it('Wave 3: utility ledger excludes sorting plant diversion capacity when landfill is 100% full', () => {
    const { w, cid } = makeWorld();
    const civ = w.civs.find((c) => c.id === cid)!;
    stamp(w, cid, 'landfill', 50, 70, 1, 1, { landfillFill: 100 });
    stamp(w, cid, 'landfill_sorting_plant', 51, 70, 2, 1);
    evaluateServiceExtensions(w);
    const L = buildUtilityLedger(w, civ, {
      sites: [w.tiles[70][50], w.tiles[70][51]],
      ownedTiles: [w.tiles[70][50], w.tiles[70][51]],
      utilBudgetMult: 1,
      powerSupplyMw: 100,
      powerDemandMw: 10,
    });
    expect(L.waste.disposalCapPerTick).toBe(0);
    expect(L.waste.sources.some((s) => s.structure === 'landfill_sorting_plant')).toBe(false);
  });

  it('Wave 4: transit_hub demolition prunes ghost custom transitLines and Line Editor supports Undo/Redo', () => {
    const { w, cid } = makeWorld();
    for (let x = 44; x <= 57; x++) {
      const t = w.tiles[52][x];
      t.structure = 'road';
      t.roadStyle = 'street';
    }
    stamp(w, cid, 'transit_hub', 45, 50, 2, 2, { subwayTunnel: true, hasSubwayStation: true });
    stamp(w, cid, 'transit_hub', 54, 50, 2, 2, { subwayTunnel: true, hasSubwayStation: true });

    const created = createTransitLineInWorld(w, {
      civId: cid,
      mode: 'bus',
      name: 'Crosstown Test',
      from: { x: 45, y: 50 },
      to: { x: 54, y: 50 },
    });
    expect(created).not.toBeNull();
    const lineId = created!.id;
    expect(w.transitLines.some((l) => l.id === lineId)).toBe(true);

    // Undo creation
    expect(w.undo().restored).toBe(true);
    expect(w.transitLines.some((l) => l.id === lineId)).toBe(false);
    // Redo creation
    expect(w.redo().restored).toBe(true);
    expect(w.transitLines.some((l) => l.id === lineId)).toBe(true);

    // Update + Undo
    expect(updateTransitLineInWorld(w, lineId, { name: 'Renamed Express' })).toBe(true);
    expect(w.transitLines.find((l) => l.id === lineId)?.name).toBe('Renamed Express');
    expect(w.undo().restored).toBe(true);
    expect(w.transitLines.find((l) => l.id === lineId)?.name).toBe('Crosstown Test');

    // Demolishing hub endpoint prunes the ghost line
    w.destroyStructureAt(45, 50);
    expect(w.transitLines.some((l) => l.id === lineId)).toBe(false);

    // Re-add and verify delete Undo
    stamp(w, cid, 'transit_hub', 45, 50, 2, 2, { subwayTunnel: true, hasSubwayStation: true });
    const created2 = createTransitLineInWorld(w, {
      civId: cid,
      mode: 'bus',
      name: 'Undo Delete Line',
      from: { x: 45, y: 50 },
      to: { x: 54, y: 50 },
    });
    expect(created2).not.toBeNull();
    expect(deleteTransitLineInWorld(w, created2!.id)).toBe(true);
    expect(w.transitLines.some((l) => l.id === created2!.id)).toBe(false);
    expect(w.undo().restored).toBe(true);
    expect(w.transitLines.some((l) => l.id === created2!.id)).toBe(true);
  });

  it('Wave 5 + PR #253: Heavy Traffic Ban exempts highways, DDI resolves properly, elevated demo clears sound barriers, and combined road overlays have 0 coplanar strict hits', () => {
    const { w, cid } = makeWorld();
    expect(TRUCK_BAN_COST).toBe(45);
    expect(resolveDecreeStructureInWorld(w as never, 'civ_interchange_ddi', w.tiles[50][50])).toBe('highway_interchange');

    // District heavy traffic ban exempts highways
    w.districts.push({
      id: 77,
      civId: cid,
      name: 'No-Truck Zone',
      color: '#ef4444',
      specialization: 'general',
      policies: { ...createDefaultDistrictPolicies(), heavyTrafficBan: true },
    } as never);
    const local = w.tiles[50][50];
    local.structure = 'road';
    local.roadStyle = 'street';
    local.districtId = 77;
    const hwy = w.tiles[50][51];
    hwy.structure = 'road';
    hwy.roadStyle = 'highway';
    hwy.districtId = 77;
    expect(isTileHeavyTrafficBanned(w.tiles, w.districts, local)).toBe(true);
    expect(isTileHeavyTrafficBanned(w.tiles, w.districts, hwy)).toBe(false);

    // Inspector bus-lane / no-parking toggles reject rival civ roads and record Undo
    const rivalId = w.civs.find((c) => c.id !== cid)?.id ?? 999;
    const foreign = w.tiles[51][50];
    foreign.structure = 'road';
    foreign.roadStyle = 'street';
    foreign.ownerCivId = rivalId;
    expect(w.toggleDedicatedBusLane(50, 51, false)).toBe(0);
    expect(w.toggleNoStreetParking(50, 51, false)).toBe(0);
    expect(w.toggleNoStreetParking(50, 50, false)).toBe(1);
    expect(w.tiles[50][50].noStreetParking).toBe(true);
    expect(w.undo().restored).toBe(true);
    expect(w.tiles[50][50].noStreetParking).toBeFalsy();

    // Elevated highway demolition clears hasSoundBarriers
    const eh = w.tiles[55][55];
    eh.structure = 'none';
    eh.elevatedDeck = { kind: 'highway', roadDir: 2 };
    eh.hasSoundBarriers = true;
    w.applyToolToTiles('smite_clear', [{ x: 55, y: 55 }]);
    expect(w.tiles[55][55].elevatedDeck).toBeUndefined();
    expect(w.tiles[55][55].hasSoundBarriers).toBeUndefined();

    // Combined PR #253 + Wave 5 road overlays produce finite zero-coplanar 3D geometry (including ground batch)
    for (let x = 44; x <= 52; x++) {
      const r = w.tiles[60][x];
      r.structure = 'road';
      r.roadStyle = x % 2 === 0 ? 'street' : 'avenue_4lane';
      r.level = 2;
      r.noStreetParking = true;
      r.hasBikeLane = true;
      r.hasBusLane = true;
      r.hasWideSidewalks = true;
      r.hasStreetTrees = true;
      r.hasSoundBarriers = true;
      r.heavyTrafficBan = true;
    }
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, 0);
    const batches = makeBatches();
    const ctx: ChunkBuildContext = {
      tiles: w.tiles,
      state: w,
      mesh,
      cx: 2,
      cy: 3,
      x0: 40,
      y0: 55,
      x1: 60,
      y1: 70,
      season: 'Summer',
      nightVis: 0,
      batches,
    } as unknown as ChunkBuildContext;
    buildRoadsChunk(ctx);
    const all = [batches.ground, batches.solid, batches.emissive, batches.glass, batches.metal];
    expect(all.reduce((n, b) => n + countDegenerate(b), 0)).toBe(0);
    expect(coplanarHits(all, COPLANAR_STRICT)).toBe(0);
  });
});
