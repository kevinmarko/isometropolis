import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { recalculateTerritories } from '../sim/civAi.ts';
import { ERA_SCHEMA_REVISION } from '../sim/constants.ts';
import { toggleRoadModifier } from '../sim/roadModifiers.ts';
import { applyParallelCorridorDrag, computeOffsetPath } from '../sim/parallelRoadDrag.ts';
import { getRoadStampDims, isRoadStampTool } from '../sim/roadStamps.ts';
import { createDefaultDistrictPolicies, isTileHeavyTrafficBanned } from '../sim/districts.ts';
import { TRUCK_BAN_COST } from '../sim/freightNetwork.ts';
import { buildSecondaryPreviewGeometry } from '../render3d/curvePreview3d.ts';
import { getCloverleafPaths } from '../render3d/roads/splines.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { countDegenerate } from './helpers/render3dProbe.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { GeoBatch } from '../render3d/geoKit.ts';

function makeWorld(seed = 105): { w: WorldState; cid: number } {
  const w = new WorldState('archipelago_realms', seed);
  const cid = w.chosenCivId;
  const civ = w.civs.find((c) => c.id === cid)!;
  for (const c of w.civs) c.autoBuild = false;
  civ.era = 3;
  civ.wood = 5000;
  civ.stone = 5000;
  civ.gold = 5000;
  for (let y = 35; y < 85; y++) {
    for (let x = 35; x < 85; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = cid;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.hasStreetTrees = undefined;
      t.hasWideSidewalks = undefined;
      t.hasSoundBarriers = undefined;
      t.heavyTrafficBan = undefined;
      t.hasBikeLane = undefined;
      t.hasBusLane = undefined;
      t.buildProgress = 100;
      t.onFire = 0;
    }
  }
  const hall = w.tiles[40][40];
  hall.structure = 'town_hall';
  hall.ownerCivId = cid;
  civ.capital = { x: 40, y: 40 };
  civ.cities = [{ x: 40, y: 40 }];
  recalculateTerritories(w);
  for (let y = 35; y < 85; y++) {
    for (let x = 35; x < 85; x++) {
      w.tiles[y][x].ownerCivId = cid;
      w.tiles[y][x].watered = true;
      w.tiles[y][x].powered = true;
      w.tiles[y][x].roadConnected = true;
    }
  }
  return { w, cid };
}

function makeBatches(): ChunkBatches {
  const mk = () => {
    const b = new GeoBatch();
    b.lodNear = new GeoBatch();
    b.lodFar = new GeoBatch();
    return b;
  };
  return {
    ground: mk(),
    water: mk(),
    solid: mk(),
    emissive: mk(),
    glass: mk(),
    metal: mk(),
  };
}

describe('Wave 5 — Parallel Road Drag, Road Modifiers, DDI & Heavy Traffic Ban', () => {
  it('saves and restores all 4 tile modifier flags & district heavyTrafficBan without bumping schema revision', () => {
    expect(ERA_SCHEMA_REVISION).toBe(8);
    const { w, cid } = makeWorld();
    const r = w.tiles[50][50];
    r.structure = 'road';
    r.roadStyle = 'street';
    r.hasStreetTrees = true;
    r.hasWideSidewalks = true;
    r.hasSoundBarriers = true;
    r.heavyTrafficBan = true;

    w.districts.push({
      id: 99,
      civId: cid,
      name: 'Quiet Quarter',
      color: '#34d399',
      specialization: 'general',
      policies: { ...createDefaultDistrictPolicies(), heavyTrafficBan: true },
    } as never);
    w.tiles[51][51].districtId = 99;
    w.tiles[51][51].structure = 'road';
    w.tiles[51][51].roadStyle = 'street';

    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[50][50].hasStreetTrees).toBe(true);
    expect(loaded.tiles[50][50].hasWideSidewalks).toBe(true);
    expect(loaded.tiles[50][50].hasSoundBarriers).toBe(true);
    expect(loaded.tiles[50][50].heavyTrafficBan).toBe(true);
    expect(isTileHeavyTrafficBanned(loaded.tiles, loaded.districts, loaded.tiles[50][50])).toBe(true);
    expect(isTileHeavyTrafficBanned(loaded.tiles, loaded.districts, loaded.tiles[51][51])).toBe(true);
    expect(TRUCK_BAN_COST).toBe(800);

    // Demolishing clears all modifier flags cleanly
    loaded.destroyStructureAt(50, 50);
    expect(loaded.tiles[50][50].hasStreetTrees).toBeUndefined();
    expect(loaded.tiles[50][50].hasWideSidewalks).toBeUndefined();
    expect(loaded.tiles[50][50].hasSoundBarriers).toBeUndefined();
    expect(loaded.tiles[50][50].heavyTrafficBan).toBeUndefined();
  });

  it('toggles in-place road modifiers without ever mutating roadStyle', () => {
    const { w } = makeWorld();
    const coords = [
      { x: 48, y: 48 },
      { x: 49, y: 48 },
      { x: 50, y: 48 },
    ];
    for (const c of coords) {
      w.tiles[c.y][c.x].structure = 'road';
      w.tiles[c.y][c.x].roadStyle = 'avenue_4lane';
    }
    const rTrees = toggleRoadModifier(w, coords, 'trees', true);
    expect(rTrees.ok).toBe(true);
    expect(rTrees.changed).toBe(3);
    expect(w.tiles[48][48].hasStreetTrees).toBe(true);
    expect(w.tiles[48][48].roadStyle).toBe('avenue_4lane');

    expect(toggleRoadModifier(w, coords, 'wide_sidewalks', true).ok).toBe(true);
    expect(toggleRoadModifier(w, coords, 'sound_barriers', true).ok).toBe(true);
    expect(toggleRoadModifier(w, coords, 'truck_ban', true).ok).toBe(true);
    expect(w.tiles[48][48].roadStyle).toBe('avenue_4lane');

    // Undo reverts modifiers cleanly
    w.undo();
    expect(w.tiles[48][48].heavyTrafficBan).toBeFalsy();
  });

  it('computes gap-free offset paths and lays twin one-way + rail/avenue corridors atomically', () => {
    const straight = [
      { x: 45, y: 50 },
      { x: 46, y: 50 },
      { x: 47, y: 50 },
      { x: 48, y: 50 },
    ];
    const off = computeOffsetPath(straight, 2, 1);
    expect(off.length).toBe(4);
    expect(off[0].y).toBe(52);

    const preview = buildSecondaryPreviewGeometry(off, () => 0.1, { halfWidth: 0.3 });
    expect(preview.positions.length).toBeGreaterThan(0);
    expect(preview.indices.length).toBeGreaterThan(0);

    const { w } = makeWorld();
    const twin = applyParallelCorridorDrag(w, { x: 45, y: 55 }, { x: 52, y: 55 }, {
      tool: 'civ_road',
      roadStyle: 'highway',
      mode: 'twin_oneway',
      offsetTiles: 2,
      side: 1,
    });
    expect(twin.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[55][48].structure).toBe('road');
    expect(w.tiles[57][48].structure).toBe('road');
    expect(w.tiles[55][48].roadDir).toBeDefined();
    expect(w.tiles[57][48].roadDir).toBeDefined();
    expect(w.tiles[55][48].roadDir).not.toBe(w.tiles[57][48].roadDir);

    // Rail + Avenue in one atomic edit
    const ra = applyParallelCorridorDrag(w, { x: 45, y: 62 }, { x: 52, y: 62 }, {
      tool: 'civ_road',
      roadStyle: 'avenue_4lane',
      mode: 'rail_avenue',
      offsetTiles: 2,
      side: 1,
    });
    expect(ra.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[62][48].structure).toBe('road');
    expect(w.tiles[64][48].structure).toBe('rail_track');
  });

  it('stamps 5x3 / 3x5 Diverging Diamond Interchange with X-braid splines and finite zero-coplanar 3D geometry', () => {
    expect(isRoadStampTool('civ_interchange_ddi')).toBe(true);
    expect(getRoadStampDims('civ_interchange_ddi', 0)).toEqual({ w: 5, h: 3 });
    expect(getRoadStampDims('civ_interchange_ddi', 1)).toEqual({ w: 3, h: 5 });

    const { w } = makeWorld();
    w.activeDecreeRotation = 0;
    const res = w.applyToolToTiles('civ_interchange_ddi', [{ x: 48, y: 48 }]);
    expect(res.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[49][50].elevatedDeck?.interchangeKind).toBe('ddi');

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, 0);
    const paths = getCloverleafPaths(w.tiles[49][50], mesh, w.tiles);
    expect(paths?.isDdi).toBe(true);
    expect(paths?.ddiCrossovers?.length).toBeGreaterThanOrEqual(2);

    const batches = makeBatches();
    const x0 = 40;
    const y0 = 40;
    const ctx: ChunkBuildContext = {
      tiles: w.tiles,
      state: w,
      mesh,
      cx: 2,
      cy: 2,
      x0,
      y0,
      x1: 60,
      y1: 60,
      season: 'Summer',
      nightVis: 0,
      batches,
    } as unknown as ChunkBuildContext;
    buildRoadsChunk(ctx);
    const all = [batches.solid, batches.emissive, batches.glass, batches.metal];
    expect(all.reduce((n, b) => n + countDegenerate(b), 0)).toBe(0);
    expect(coplanarHits(all, COPLANAR_STRICT)).toBe(0);
  });
});
