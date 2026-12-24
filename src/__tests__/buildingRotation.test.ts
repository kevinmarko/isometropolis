import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { lighthouseBeacon } from '../render3d/buildings/civicExpansion.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { tileSig } from '../render3d/renderer3d.ts';
import {
  STRUCTURE_DEFS,
  TOOL_DEFS,
  getFixedMultiTileDims,
  getMultiTileSize,
  getStructureDensityTier,
  isRotatableBuildingTool,
} from '../sim/constants.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { invalidateDesirabilityCache } from '../sim/desirability.ts';
import { WorldState } from '../sim/engine.ts';
import { triggerMeltdown } from '../sim/utilities/power.ts';
import { MAP_SIZE, type MapPreset, type StructureType, type ToolId, type WorldSnapshot } from '../types.ts';

const SNAP_CACHE = new Map<string, WorldSnapshot>();

function createIsolatedWorld(preset: MapPreset = 'living_pantheon', seed = 2026): WorldState {
  const key = `${preset}:${seed}`;
  let snap = SNAP_CACHE.get(key);
  if (!snap) {
    const base = new WorldState(preset, seed);
    snap = base.toSnapshot();
    SNAP_CACHE.set(key, snap);
  }
  const w = new WorldState(preset, seed, true);
  w.restoreFromSnapshot(snap, true);
  w.infiniteMana = true;
  const chosen = w.getChosenCiv();
  chosen.era = 3;
  chosen.wood = 10000;
  chosen.stone = 10000;
  chosen.gold = 10000;
  chosen.food = 10000;
  for (const c of w.civs) c.autoBuild = false;
  return w;
}

function clearPatch(world: WorldState, x0: number, y0: number, x1: number, y1: number): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = world.tiles[y]?.[x];
      if (!t) continue;
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 20;
      t.ownerCivId = 1;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
      t.structureEra = 3;
      t.level = 1;
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.districtId = null;
      t.roadStyle = undefined;
      t.roadDir = undefined;
      t.diagEdges = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      t.subwayTunnel = false;
      t.hasBusStop = false;
      t.hasSubwayStation = false;
      t.hasRailCrossing = false;
      t.hasOverpass = false;
      t.drawbridgeOpen = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.buildingRot = undefined;
    }
  }
}

function clearFlatGrass(world: WorldState, elev: 0 | 1 | 2 | 3 | 4 = 1): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.elevation = elev;
      t.terrain = elev === 0 ? 'water' : 'grass';
      t.moisture = elev === 0 ? 100 : 20;
      t.ownerCivId = 1;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
      t.structureEra = 3;
      t.level = 1;
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.districtId = null;
      t.roadStyle = undefined;
      t.roadDir = undefined;
      t.diagEdges = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      t.subwayTunnel = false;
      t.hasBusStop = false;
      t.hasSubwayStation = false;
      t.hasRailCrossing = false;
      t.hasOverpass = false;
      t.drawbridgeOpen = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.buildingRot = undefined;
    }
  }
  world.markAllRenderDirty();
}

function makeBatches(): ChunkBatches {
  return {
    solid: new GeoBatch(),
    emissive: new GeoBatch(),
    glass: new GeoBatch(),
    metal: new GeoBatch(),
    ground: new GeoBatch(),
    water: new GeoBatch(),
  };
}

function makeChunkContext(world: WorldState, mesh: TerrainMeshCache, cx: number, cy: number): ChunkBuildContext {
  return {
    state: world,
    tiles: world.tiles,
    mesh,
    x0: cx * CHUNK,
    y0: cy * CHUNK,
    x1: (cx + 1) * CHUNK,
    y1: (cy + 1) * CHUNK,
    season: 'Summer',
    batches: makeBatches(),
  };
}

function assertValidBatch(batch: GeoBatch, label: string): void {
  expect(batch.pos.length, `${label}: nor length`).toBe(batch.nor.length);
  expect(batch.pos.length, `${label}: col length`).toBe(batch.col.length);
  expect(batch.pos.length % 9, `${label}: whole triangles`).toBe(0);
  expect(batch.emis.length, `${label}: emis length`).toBe(batch.vertexCount);

  let nonFinitePos = 0;
  let nonFiniteNor = 0;
  let invalidCol = 0;
  let nonFiniteEmis = 0;
  for (let i = 0; i < batch.pos.length; i++) {
    if (!Number.isFinite(batch.pos[i])) nonFinitePos++;
    if (!Number.isFinite(batch.nor[i])) nonFiniteNor++;
    const c = batch.col[i];
    if (!Number.isFinite(c) || c < -1e-4 || c > 1.001) invalidCol++;
  }
  for (let i = 0; i < batch.emis.length; i++) {
    if (!Number.isFinite(batch.emis[i])) nonFiniteEmis++;
  }
  expect(nonFinitePos, `${label}: finite pos`).toBe(0);
  expect(nonFiniteNor, `${label}: finite nor`).toBe(0);
  expect(invalidCol, `${label}: valid col`).toBe(0);
  expect(nonFiniteEmis, `${label}: finite emis`).toBe(0);
}

function measureBatchGeometry(batches: ChunkBatches, cx: number, cz: number): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  solidCentroidDx: number;
  solidCentroidDz: number;
  upperCentroidDx: number;
  upperCentroidDz: number;
  vertCount: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let sx = 0;
  let sz = 0;
  let sn = 0;
  let ux = 0;
  let uz = 0;
  let un = 0;
  let vertCount = 0;

  const all = [batches.solid, batches.emissive, batches.glass, batches.metal];
  for (const b of all) {
    vertCount += b.vertexCount;
    for (let i = 0; i < b.pos.length; i += 3) {
      const px = b.pos[i];
      const py = b.pos[i + 1];
      const pz = b.pos[i + 2];
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      if (pz < minZ) minZ = pz;
      if (pz > maxZ) maxZ = pz;
    }
  }

  for (const b of [batches.solid, batches.metal]) {
    for (let i = 0; i < b.pos.length; i += 3) {
      const px = b.pos[i];
      const py = b.pos[i + 1];
      const pz = b.pos[i + 2];
      sx += px - cx;
      sz += pz - cz;
      sn++;
      if (py > minY + (maxY - minY) * 0.45) {
        ux += px - cx;
        uz += pz - cz;
        un++;
      }
    }
  }

  return {
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    solidCentroidDx: sn > 0 ? sx / sn : 0,
    solidCentroidDz: sn > 0 ? sz / sn : 0,
    upperCentroidDx: un > 0 ? ux / un : 0,
    upperCentroidDz: un > 0 ? uz / un : 0,
    vertCount,
  };
}

function placeRawBuilding(
  world: WorldState,
  ox: number,
  oy: number,
  st: StructureType,
  rot?: 0 | 1 | 2 | 3,
  buildProgress = 100
): void {
  const fixed = getFixedMultiTileDims(st, rot);
  const w = fixed ? fixed.w : 1;
  const h = fixed ? fixed.h : 1;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.elevation = 1;
      t.terrain = 'grass';
      t.ownerCivId = 1;
      t.structure = st;
      t.structureEra = 3;
      t.level = 1;
      t.maxHp = STRUCTURE_DEFS[st].maxHp;
      t.hp = t.maxHp;
      t.buildProgress = buildProgress;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
      t.missingUtility = 'none';
      t.buildingRot = rot;
      if (w * h > 1) {
        t.multiTileOrigin = { x: ox, y: oy };
        t.multiTileSize = { w, h };
      } else {
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      }
    }
  }
}

beforeAll(() => {
  createIsolatedWorld('living_pantheon', 2026);
}, 30_000);

describe('R4 — 90-Degree Building Rotation (F7–F9)', () => {
  it('F8: getFixedMultiTileDims swaps {w, h} on odd rotations for non-square buildings and preserves square buildings', () => {
    for (const st of ['freight_depot', 'gas_plant'] as const) {
      expect(getFixedMultiTileDims(st)).toEqual({ w: 2, h: 1 });
      expect(getFixedMultiTileDims(st, 0)).toEqual({ w: 2, h: 1 });
      expect(getFixedMultiTileDims(st, 1)).toEqual({ w: 1, h: 2 });
      expect(getFixedMultiTileDims(st, 2)).toEqual({ w: 2, h: 1 });
      expect(getFixedMultiTileDims(st, 3)).toEqual({ w: 1, h: 2 });
    }
    for (const rot of [0, 1, 2, 3] as const) {
      expect(getFixedMultiTileDims('cargo_seaport', rot)).toEqual({ w: 2, h: 2 });
      expect(getFixedMultiTileDims('nuclear_plant', rot)).toEqual({ w: 3, h: 3 });
      expect(getFixedMultiTileDims('solar_farm', rot)).toEqual({ w: 2, h: 2 });
      expect(getFixedMultiTileDims('world_tree_sanctum', rot)).toEqual({ w: 4, h: 4 });
    }
    expect(
      getMultiTileSize({
        structure: 'freight_depot',
        multiTileOrigin: { x: 10, y: 10 },
        multiTileSize: null,
        buildingRot: 1,
      })
    ).toEqual({ w: 1, h: 2 });
  });

  it('F8: isRotatableBuildingTool covers placeable buildings and excludes zones/corridors/stops/interchanges while keeping R road shortcut', () => {
    expect(TOOL_DEFS.civ_road.shortcut).toBe('R');

    const expectedRotatable: ToolId[] = [
      'civ_house',
      'civ_townhouse',
      'civ_villa',
      'civ_apartment',
      'civ_farm',
      'civ_industry',
      'civ_market',
      'civ_park',
      'civ_gate',
      'civ_train_station',
      'civ_freight_depot',
      'civ_gas_plant',
      'civ_cargo_seaport',
      'civ_ferry_terminal',
      'civ_lighthouse',
      'civ_transit_portal',
      'civ_poseidon_harbor',
    ];
    for (const tool of expectedRotatable) {
      expect(isRotatableBuildingTool(tool), `expected rotatable: ${tool}`).toBe(true);
    }

    const expectedNonRotatable: ToolId[] = [
      'zone_res',
      'zone_com',
      'zone_ind',
      'zone_dezone',
      'paint_district',
      'erase_district',
      'civ_road',
      'civ_rail',
      'civ_highway',
      'civ_el_rail',
      'civ_subway',
      'civ_canal',
      'civ_drawbridge',
      'civ_plaza',
      'civ_aqueduct',
      'civ_wall',
      'civ_roundabout',
      'civ_toll_booth',
      'civ_bus_stop',
      'civ_tram_stop',
      'civ_muster',
      'civ_highway_ramp',
      'civ_interchange_t',
      'civ_interchange_clover',
    ];
    for (const tool of expectedNonRotatable) {
      expect(isRotatableBuildingTool(tool), `expected non-rotatable: ${tool}`).toBe(false);
    }
  });

  it('F8: rotation state cycles 0->1->2->3->0, swaps drag/preview/placement footprints, fits 1x2 vs 2x1 gaps, and commits buildingRot to all cells', () => {
    const world = createIsolatedWorld();
    clearFlatGrass(world, 1);

    expect(world.activeDecreeRotation).toBe(0);
    world.rotateActiveDecree();
    expect(world.activeDecreeRotation).toBe(1);
    world.rotateActiveDecree();
    expect(world.activeDecreeRotation).toBe(2);
    world.rotateActiveDecree();
    expect(world.activeDecreeRotation).toBe(3);
    world.rotateActiveDecree();
    expect(world.activeDecreeRotation).toBe(0);

    // Constrained 1x2 vertical gap along Z (blocked on x-1 and x+1 by water, open at (40,40) and (40,41))
    world.tiles[40][39].elevation = 0;
    world.tiles[40][39].terrain = 'water';
    world.tiles[40][41].elevation = 0;
    world.tiles[40][41].terrain = 'water';
    world.tiles[41][39].elevation = 0;
    world.tiles[41][39].terrain = 'water';
    world.tiles[41][41].elevation = 0;
    world.tiles[41][41].terrain = 'water';

    // Rot 0 (2x1) cannot fit in 1x2 gap
    expect(world.computeDragTiles('civ_freight_depot', { x: 40, y: 40 }, { x: 40, y: 40 })).toEqual([
      { x: 40, y: 40 },
      { x: 41, y: 40 },
    ]);
    expect(world.previewToolDetails('civ_freight_depot', [{ x: 40, y: 40 }]).validTiles).toBe(0);
    expect(world.applyToolToTiles('civ_freight_depot', [{ x: 40, y: 40 }]).appliedCount).toBe(0);

    // Rot 1 (1x2) fits cleanly in the 1x2 gap!
    world.rotateActiveDecree();
    expect(world.computeDragTiles('civ_freight_depot', { x: 40, y: 40 }, { x: 40, y: 40 })).toEqual([
      { x: 40, y: 40 },
      { x: 40, y: 41 },
    ]);
    expect(world.previewToolDetails('civ_freight_depot', [{ x: 40, y: 40 }]).validTiles).toBe(2);
    const out1 = world.applyToolToTiles('civ_freight_depot', [{ x: 40, y: 40 }]);
    expect(out1.appliedCount).toBe(1);
    expect(world.tiles[40][40].structure).toBe('freight_depot');
    expect(world.tiles[40][40].buildingRot).toBe(1);
    expect(world.tiles[40][40].multiTileOrigin).toEqual({ x: 40, y: 40 });
    expect(world.tiles[40][40].multiTileSize).toEqual({ w: 1, h: 2 });
    expect(world.tiles[41][40].structure).toBe('freight_depot');
    expect(world.tiles[41][40].buildingRot).toBe(1);
    expect(world.tiles[41][40].multiTileOrigin).toEqual({ x: 40, y: 40 });
    expect(world.tiles[41][40].multiTileSize).toEqual({ w: 1, h: 2 });

    // Place rotated gas_plant (rot 3 -> 1x2), rotated house (rot 2), rotated park (rot 0)
    world.rotateActiveDecree(); // 2
    expect(world.applyToolToTiles('civ_house', [{ x: 50, y: 50 }]).appliedCount).toBe(1);
    expect(world.tiles[50][50].buildingRot).toBe(2);

    world.rotateActiveDecree(); // 3
    expect(world.applyToolToTiles('civ_gas_plant', [{ x: 55, y: 50 }]).appliedCount).toBe(1);
    expect(world.tiles[50][55].buildingRot).toBe(3);
    expect(world.tiles[51][55].buildingRot).toBe(3);
    expect(world.tiles[50][55].multiTileSize).toEqual({ w: 1, h: 2 });

    world.resetActiveDecreeRotation();
    expect(world.activeDecreeRotation).toBe(0);
    expect(world.applyToolToTiles('civ_park', [{ x: 60, y: 50 }]).appliedCount).toBe(1);
    expect(world.tiles[50][60].buildingRot).toBe(0);

    // Coastal cargo_seaport, dock, ferry_terminal work for all 4 rotations
    for (const rot of [0, 1, 2, 3] as const) {
      const bx = 70 + rot * 6;
      const by = 70;
      world.tiles[by][bx + 2].elevation = 0;
      world.tiles[by][bx + 2].terrain = 'water';
      world.tiles[by + 1][bx + 2].elevation = 0;
      world.tiles[by + 1][bx + 2].terrain = 'water';
      world.activeDecreeRotation = rot;
      expect(world.applyToolToTiles('civ_cargo_seaport', [{ x: bx, y: by }]).appliedCount).toBe(1);
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          expect(world.tiles[by + dy][bx + dx].buildingRot).toBe(rot);
        }
      }
      world.tiles[by + 3][bx + 1].elevation = 0;
      world.tiles[by + 3][bx + 1].terrain = 'water';
      expect(world.applyToolToTiles('civ_ferry_terminal', [{ x: bx, y: by + 3 }]).appliedCount).toBe(1);
      expect(world.tiles[by + 3][bx].buildingRot).toBe(rot);
    }

    // Interchange keeps buildingRot undefined (uses elevatedDeck.roadDir)
    world.activeDecreeRotation = 2;
    expect(world.applyToolToTiles('civ_interchange_t', [{ x: 100, y: 50 }]).appliedCount).toBe(1);
    expect(world.tiles[50][100].buildingRot).toBeUndefined();
    expect(world.tiles[50][100].elevatedDeck?.roadDir).toBe(4);
  });

  it('F7: WorldSnapshot serialize/deserialize, toSnapshot/restoreFromSnapshot, undo/redo, and destroyStructureAt handle buildingRot including 0 and legacy undefined', () => {
    const world = createIsolatedWorld();
    clearFlatGrass(world, 1);

    // Place 4 buildings with rotations 0, 1, 2, 3
    world.activeDecreeRotation = 0;
    expect(world.applyToolToTiles('civ_house', [{ x: 20, y: 20 }]).appliedCount).toBe(1);
    world.activeDecreeRotation = 1;
    expect(world.applyToolToTiles('civ_freight_depot', [{ x: 24, y: 20 }]).appliedCount).toBe(1);
    world.activeDecreeRotation = 2;
    expect(world.applyToolToTiles('civ_train_station', [{ x: 28, y: 20 }]).appliedCount).toBe(1);
    world.activeDecreeRotation = 3;
    expect(world.applyToolToTiles('civ_gas_plant', [{ x: 32, y: 20 }]).appliedCount).toBe(1);

    // Undo / redo check on last placement (gas_plant at 32,20 rot=3)
    expect(world.undo().restored).toBe(true);
    expect(world.tiles[20][32].structure).toBe('none');
    expect(world.tiles[20][32].buildingRot).toBeUndefined();
    expect(world.tiles[21][32].buildingRot).toBeUndefined();
    expect(world.redo().restored).toBe(true);
    expect(world.tiles[20][32].structure).toBe('gas_plant');
    expect(world.tiles[20][32].buildingRot).toBe(3);
    expect(world.tiles[21][32].buildingRot).toBe(3);
    expect(world.tiles[20][32].multiTileSize).toEqual({ w: 1, h: 2 });

    // Packed serialize -> deserialize round-trip (especially buildingRot === 0!)
    const packedJson = world.serialize();
    const restoredFromPacked = WorldState.deserialize(packedJson);
    expect(restoredFromPacked.tiles[20][20].buildingRot).toBe(0);
    expect(restoredFromPacked.tiles[20][24].buildingRot).toBe(1);
    expect(restoredFromPacked.tiles[21][24].buildingRot).toBe(1);
    expect(restoredFromPacked.tiles[20][28].buildingRot).toBe(2);
    expect(restoredFromPacked.tiles[20][32].buildingRot).toBe(3);
    expect(restoredFromPacked.tiles[21][32].buildingRot).toBe(3);
    expect(restoredFromPacked.tiles[20][19].buildingRot).toBeUndefined();

    // toSnapshot -> restoreFromSnapshot round-trip
    const snap = world.toSnapshot();
    const restoredSnap = new WorldState('living_pantheon', 2026, true);
    restoredSnap.restoreFromSnapshot(snap, true);
    expect(restoredSnap.tiles[20][20].buildingRot).toBe(0);
    expect(restoredSnap.tiles[20][24].buildingRot).toBe(1);
    expect(restoredSnap.tiles[20][28].buildingRot).toBe(2);
    expect(restoredSnap.tiles[20][32].buildingRot).toBe(3);
    expect(restoredSnap.tiles[20][19].buildingRot).toBeUndefined();

    // Legacy save compatibility: strip 'brt' from tileExtras -> restores undefined
    const parsedPacked = JSON.parse(packedJson) as { tileExtras: Array<[number, Record<string, unknown>]> };
    for (const [, ex] of parsedPacked.tileExtras) {
      delete ex.brt;
    }
    const legacyWorld = WorldState.deserialize(JSON.stringify(parsedPacked));
    expect(legacyWorld.tiles[20][20].buildingRot).toBeUndefined();
    expect(legacyWorld.tiles[20][24].buildingRot).toBeUndefined();
    expect(legacyWorld.tiles[20][28].buildingRot).toBeUndefined();
    expect(legacyWorld.tiles[20][32].buildingRot).toBeUndefined();

    // destroyStructureAt clears buildingRot on every cell
    world.destroyStructureAt(24, 21);
    expect(world.tiles[20][24].structure).toBe('none');
    expect(world.tiles[20][24].buildingRot).toBeUndefined();
    expect(world.tiles[21][24].structure).toBe('none');
    expect(world.tiles[21][24].buildingRot).toBeUndefined();
  });

  it('F9: buildBuildingsChunk rotates non-square (freight_depot, gas_plant) and special (train_station, transit_portal, cargo_seaport, dock, ferry_terminal, lighthouse, gate, poseidon_harbor) buildings cleanly across all 4 rotations and tileSig distinguishes them', () => {
    const world = createIsolatedWorld();
    clearFlatGrass(world, 1);
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    // tileSig distinctness across undefined and 0..3
    const sigTile = world.tiles[20][20];
    sigTile.structure = 'house';
    const sigs = new Set<number>();
    sigs.add(tileSig(sigTile));
    for (const rot of [0, 1, 2, 3] as const) {
      sigTile.buildingRot = rot;
      sigs.add(tileSig(sigTile));
    }
    expect(sigs.size).toBe(5);

    // 1. Non-square freight_depot & gas_plant (both finished and under construction)
    for (const st of ['freight_depot', 'gas_plant'] as const) {
      const signatures: string[] = [];
      for (const rot of [0, 1, 2, 3] as const) {
        clearPatch(world, 18, 18, 25, 25);
        const ox = 20;
        const oy = 20;
        placeRawBuilding(world, ox, oy, st, rot, 100);
        const sz = getMultiTileSize(world.tiles[oy][ox]);
        const ctx = makeChunkContext(world, mesh, 1, 1);
        buildBuildingsChunk(ctx);
        for (const [k, b] of Object.entries(ctx.batches)) assertValidBatch(b, `${st}@${rot}.${k}`);
        const m = measureBatchGeometry(ctx.batches, ox + sz.w / 2, oy + sz.h / 2);
        const spanX = m.maxX - m.minX;
        const spanZ = m.maxZ - m.minZ;
        if (rot % 2 === 0) {
          expect(spanX, `${st} rot ${rot} spanX > spanZ`).toBeGreaterThan(spanZ + 0.5);
        } else {
          expect(spanZ, `${st} rot ${rot} spanZ > spanX`).toBeGreaterThan(spanX + 0.5);
        }
        signatures.push(`${m.solidCentroidDx.toFixed(3)},${m.solidCentroidDz.toFixed(3)},${m.upperCentroidDx.toFixed(3)},${m.upperCentroidDz.toFixed(3)}`);
      }
      expect(new Set(signatures).size, `${st} produces 4 distinct rotated geometries`).toBe(4);

      // Under-construction site also swaps footprint bbox on odd rotations
      clearPatch(world, 18, 18, 25, 25);
      placeRawBuilding(world, 20, 20, st, 1, 40);
      const ctxC = makeChunkContext(world, mesh, 1, 1);
      buildBuildingsChunk(ctxC);
      const mc = measureBatchGeometry(ctxC.batches, 20.5, 21);
      expect(mc.maxZ - mc.minZ).toBeGreaterThan(mc.maxX - mc.minX + 0.4);
    }

    // 2. train_station (rail on +X) & transit_portal (rail on +X, subway on -X)
    for (const st of ['train_station', 'transit_portal'] as const) {
      const centroids: string[] = [];
      for (const rot of [0, 1, 2, 3] as const) {
        clearPatch(world, 18, 18, 25, 25);
        const ox = 20;
        const oy = 20;
        world.tiles[oy][ox + 1].structure = 'rail_track';
        if (st === 'transit_portal') world.tiles[oy][ox - 1].subwayTunnel = true;
        placeRawBuilding(world, ox, oy, st, rot, 100);
        const ctx = makeChunkContext(world, mesh, 1, 1);
        buildBuildingsChunk(ctx);
        for (const [k, b] of Object.entries(ctx.batches)) assertValidBatch(b, `${st}@${rot}.${k}`);
        const m = measureBatchGeometry(ctx.batches, ox + 0.5, oy + 0.5);
        centroids.push(`${m.solidCentroidDx.toFixed(3)},${m.solidCentroidDz.toFixed(3)},${m.upperCentroidDx.toFixed(3)},${m.upperCentroidDz.toFixed(3)}`);
      }
      expect(new Set(centroids).size, `${st} produces 4 distinct rotated orientations`).toBe(4);
    }

    // 3. Coastal buildings: cargo_seaport, dock, ferry_terminal, poseidon_harbor
    for (const st of ['cargo_seaport', 'dock', 'ferry_terminal', 'poseidon_harbor'] as const) {
      const centroids: string[] = [];
      for (const rot of [0, 1, 2, 3] as const) {
        clearPatch(world, 18, 18, 25, 25);
        const ox = 20;
        const oy = 20;
        const sz = getFixedMultiTileDims(st, rot) ?? { w: 1, h: 1 };
        // Place water strictly on +X side of the footprint
        for (let dy = 0; dy < sz.h; dy++) {
          world.tiles[oy + dy][ox + sz.w].elevation = 0;
          world.tiles[oy + dy][ox + sz.w].terrain = 'water';
          world.tiles[oy + dy][ox + sz.w].moisture = 100;
        }
        placeRawBuilding(world, ox, oy, st, rot, 100);
        const ctx = makeChunkContext(world, mesh, 1, 1);
        buildBuildingsChunk(ctx);
        for (const [k, b] of Object.entries(ctx.batches)) assertValidBatch(b, `${st}@${rot}.${k}`);
        const m = measureBatchGeometry(ctx.batches, ox + sz.w / 2, oy + sz.h / 2);
        // When rotated away from +X water (rot != 1), outward pier/berth pilings stay above land ground (poseidon_harbor has an internal lagoon)
        if (rot !== 1 && st !== 'poseidon_harbor') {
          expect(m.minY, `${st} rot ${rot} stays above land ground`).toBeGreaterThanOrEqual(-0.05);
        }
        centroids.push(`${m.solidCentroidDx.toFixed(3)},${m.solidCentroidDz.toFixed(3)},${m.upperCentroidDx.toFixed(3)},${m.upperCentroidDz.toFixed(3)}`);
      }
      expect(new Set(centroids).size, `${st} produces 4 distinct rotated orientations`).toBe(4);
    }

    // 4. lighthouse + lighthouseBeacon
    const lhCentroids: string[] = [];
    const expectedDirs: Array<[number, number]> = [
      [0, 0.15],
      [0.15, 0],
      [0, -0.15],
      [-0.15, 0],
    ];
    for (const rot of [0, 1, 2, 3] as const) {
      clearPatch(world, 18, 18, 25, 25);
      const ox = 20;
      const oy = 20;
      world.tiles[oy][ox + 1].elevation = 0;
      world.tiles[oy][ox + 1].terrain = 'water';
      placeRawBuilding(world, ox, oy, 'lighthouse', rot, 100);
      const beacon = lighthouseBeacon(world.tiles[oy][ox], world.tiles, 3);
      expect(beacon).not.toBeNull();
      expect(beacon!.seaDir).toBe(rot);
      expect(beacon!.x - (ox + 0.5)).toBeCloseTo(expectedDirs[rot][0], 5);
      expect(beacon!.z - (oy + 0.5)).toBeCloseTo(expectedDirs[rot][1], 5);

      const ctx = makeChunkContext(world, mesh, 1, 1);
      buildBuildingsChunk(ctx);
      for (const [k, b] of Object.entries(ctx.batches)) assertValidBatch(b, `lighthouse@${rot}.${k}`);
      const m = measureBatchGeometry(ctx.batches, ox + 0.5, oy + 0.5);
      lhCentroids.push(`${m.upperCentroidDx.toFixed(3)},${m.upperCentroidDz.toFixed(3)}`);
    }
    expect(new Set(lhCentroids).size).toBe(4);

    // 5. gate next to road & wall
    const gateCentroids: string[] = [];
    for (const rot of [0, 1, 2, 3] as const) {
      clearPatch(world, 18, 18, 25, 25);
      const ox = 20;
      const oy = 20;
      world.tiles[oy + 1][ox].structure = 'road';
      world.tiles[oy][ox + 1].structure = 'wall';
      placeRawBuilding(world, ox, oy, 'gate', rot, 100);
      const ctx = makeChunkContext(world, mesh, 1, 1);
      buildBuildingsChunk(ctx);
      for (const [k, b] of Object.entries(ctx.batches)) assertValidBatch(b, `gate@${rot}.${k}`);
      const m = measureBatchGeometry(ctx.batches, ox + 0.5, oy + 0.5);
      gateCentroids.push(`${m.upperCentroidDx.toFixed(3)},${m.upperCentroidDz.toFixed(3)}`);
    }
    expect(new Set(gateCentroids).size).toBe(4);
  });

  it('F7–F9 regression: civAi upgrade/merge/split/decline/ruins-rebuild and triggerMeltdown clear buildingRot cleanly', () => {
    const world = createIsolatedWorld();
    clearFlatGrass(world, 1);
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        if (x < 35 || x > 110 || y < 35 || y > 50) {
          world.tiles[y][x].ownerCivId = null;
        }
      }
    }
    for (const c of world.civs) {
      if (c.id !== 1) c.isAlive = false;
    }
    const civ = world.getChosenCiv();
    civ.population = 180;
    civ.residents = 180;
    civ.educationLevel = 75;
    civ.food = civ.wood = civ.stone = civ.gold = civ.knowledge = 10000;
    civ.taxPolicy = { residentialTaxPct: 9, commercialTaxPct: 5, industrialTaxPct: 40, landValueTaxPct: 0 };

    // 1. Serviced commercial strip (40..44, 40..41) with player-rotated houses + rotated ruins
    for (let x = 38; x <= 48; x++) {
      const road = world.tiles[39][x];
      road.structure = 'road';
      road.roadStyle = 'street';
      road.waterPipe = true;
    }
    placeRawBuilding(world, 40, 38, 'town_hall');
    placeRawBuilding(world, 42, 38, 'power_plant');
    placeRawBuilding(world, 44, 38, 'university');
    placeRawBuilding(world, 46, 38, 'hospital');
    placeRawBuilding(world, 48, 38, 'water_tower');
    placeRawBuilding(world, 49, 38, 'park');

    // Nearby housing + highway to boost commercial desirability
    for (let dx = 0; dx < 8; dx++) {
      placeRawBuilding(world, 40 + dx, 44, 'apartment');
      const hw = world.tiles[46][40 + dx];
      hw.structure = 'road';
      hw.roadStyle = 'highway';
    }

    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const rx = 40 + dx;
        const ry = 40 + dy;
        world.activeDecreeRotation = ((dx + dy) % 4) as 0 | 1 | 2 | 3;
        expect(world.applyToolToTiles('civ_house', [{ x: rx, y: ry }]).appliedCount).toBe(1);
        expect(world.tiles[ry][rx].buildingRot).toBe((dx + dy) % 4);
      }
    }
    // Rotated ruins cell at (44, 40)
    const ruinsTile = world.tiles[40][44];
    ruinsTile.structure = 'ruins';
    ruinsTile.buildingRot = 2;
    // Burned-out rubble, marked the way a destroyed building is. A bare 'ruins' tile is an ancient site with a relic
    // under it, which the player's town leaves for the player to dig or preserve.
    ruinsTile.excavated = true;
    ruinsTile.ruinKind = 'collapsed';
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 5; dx++) {
        const cell = world.tiles[40 + dy][40 + dx];
        cell.zone = 'commercial';
        cell.zoneDensity = 3;
        cell.buildProgress = 100;
        cell.landValue = 64;
      }
    }

    // 2. Partial-rezone split: 2x1 civ_market at (60,40)-(61,40) with buildingRot = 2
    for (let x = 58; x <= 63; x++) {
      const road = world.tiles[39][x];
      road.structure = 'road';
      road.roadStyle = 'street';
      road.waterPipe = true;
    }
    placeRawBuilding(world, 59, 38, 'power_plant');
    world.activeDecreeRotation = 2;
    expect(world.applyToolToTiles('civ_market', [{ x: 60, y: 40 }, { x: 61, y: 40 }]).appliedCount).toBe(1);
    expect(world.tiles[40][60].multiTileSize).toEqual({ w: 2, h: 1 });
    expect(world.tiles[40][60].buildingRot).toBe(2);
    expect(world.tiles[40][61].buildingRot).toBe(2);
    // Rezone half to residential -> triggers splitParcelToSingles
    world.tiles[40][60].zone = 'commercial';
    world.tiles[40][60].zoneDensity = 1;
    world.tiles[40][61].zone = 'residential';
    world.tiles[40][61].zoneDensity = 1;

    // 3. Decline: rotated tier-3 commercial office_tower surrounded by pollution (no customers, commercial demand < 50, past grace period)
    world.tiles[39][80].structure = 'road';
    world.tiles[39][80].roadStyle = 'street';
    world.tiles[39][80].waterPipe = true;
    placeRawBuilding(world, 80, 38, 'power_plant');
    placeRawBuilding(world, 79, 40, 'power_plant');
    placeRawBuilding(world, 81, 40, 'power_plant');
    placeRawBuilding(world, 80, 41, 'power_plant');
    world.activeDecreeRotation = 2;
    expect(world.applyToolToTiles('civ_office', [{ x: 80, y: 40 }]).appliedCount).toBe(1);
    const doomed = world.tiles[40][80];
    expect(getStructureDensityTier(doomed.structure)).toBe(3);
    doomed.zone = 'commercial';
    doomed.zoneDensity = 3;
    doomed.buildProgress = 100;
    doomed.landValue = 10;
    doomed.builtYear = world.paceYear - 5;
    expect(doomed.buildingRot).toBe(2);

    evaluateCitySystems(world);
    invalidateDesirabilityCache();

    let sawUpgradeOrMerge = false;
    let sawRuinsRebuild = false;
    let sawSplit = false;
    let sawDecline = false;

    for (let tick = 0; tick < 60; tick++) {
      world.stepWorldTick();
      if (!sawUpgradeOrMerge) {
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 4; dx++) {
            const st = world.tiles[40 + dy][40 + dx].structure;
            if (st !== 'house' && st !== 'none') sawUpgradeOrMerge = true;
          }
        }
      }
      if (!sawRuinsRebuild && ruinsTile.structure !== 'ruins' && ruinsTile.structure !== 'none') {
        sawRuinsRebuild = true;
      }
      if (!sawSplit && world.tiles[40][60].multiTileOrigin === null && world.tiles[40][61].multiTileOrigin === null) {
        sawSplit = true;
      }
      if (!sawDecline && getStructureDensityTier(doomed.structure) < 3) {
        sawDecline = true;
      }
      if (sawUpgradeOrMerge && sawRuinsRebuild && sawSplit && sawDecline) break;
    }

    expect(sawUpgradeOrMerge).toBe(true);
    expect(sawRuinsRebuild).toBe(true);
    expect(sawSplit).toBe(true);
    expect(sawDecline).toBe(true);

    // Every redeveloped / merged / rebuilt tile in the commercial strip has buildingRot === undefined and uniform parcel rot
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 5; dx++) {
        const cell = world.tiles[40 + dy][40 + dx];
        if (cell.structure !== 'house') {
          expect(cell.buildingRot, `cell (${cell.x},${cell.y}) ${cell.structure} cleared buildingRot`).toBeUndefined();
        }
        if (cell.multiTileOrigin) {
          const orig = world.tiles[cell.multiTileOrigin.y][cell.multiTileOrigin.x];
          expect(cell.buildingRot, `merged cell (${cell.x},${cell.y}) matches origin rot`).toBe(orig.buildingRot);
        }
      }
    }

    // Split 2x1 market cells both cleared buildingRot
    expect(world.tiles[40][60].multiTileOrigin).toBeNull();
    expect(world.tiles[40][60].multiTileSize).toBeNull();
    expect(world.tiles[40][60].buildingRot).toBeUndefined();
    expect(world.tiles[40][61].multiTileOrigin).toBeNull();
    expect(world.tiles[40][61].multiTileSize).toBeNull();
    expect(world.tiles[40][61].buildingRot).toBeUndefined();

    // Declined bank cleared buildingRot
    expect(getStructureDensityTier(doomed.structure)).toBeLessThan(3);
    expect(doomed.buildingRot).toBeUndefined();

    // 4. triggerMeltdown on rotated 3x3 nuclear_plant clears buildingRot on all 9 ruins cells
    world.activeDecreeRotation = 2;
    expect(world.applyToolToTiles('civ_nuclear_plant', [{ x: 100, y: 40 }]).appliedCount).toBe(1);
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        expect(world.tiles[40 + dy][100 + dx].buildingRot).toBe(2);
      }
    }
    triggerMeltdown(world, world.tiles[40][100]);
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        const cell = world.tiles[40 + dy][100 + dx];
        expect(cell.structure).toBe('ruins');
        expect(cell.multiTileOrigin).toBeNull();
        expect(cell.multiTileSize).toBeNull();
        expect(cell.buildingRot).toBeUndefined();
      }
    }
  });

  it('F9 regression: 2-water-side corner dock renders a marina on both primary (+Z) and secondary (+X) water sides without downgrading', () => {
    const world = createIsolatedWorld();
    clearFlatGrass(world, 1);
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    // Leisure park in chunk (0,1) within 5 tiles of (20,20) so chunk (1,1) stays isolated to the dock
    placeRawBuilding(world, 15, 19, 'park', 0, 100);

    for (const rot of [0, 1, 2, 3, undefined] as const) {
      clearPatch(world, 18, 18, 25, 25);
      // 2 water sides on (20,20): +Z ((20,21), (20,22)) and +X ((21,20), (22,20))
      for (const [wx, wy] of [
        [20, 21],
        [20, 22],
        [21, 20],
        [22, 20],
        [21, 21],
      ] as const) {
        world.tiles[wy][wx].elevation = 0;
        world.tiles[wy][wx].terrain = 'water';
        world.tiles[wy][wx].moisture = 100;
      }

      placeRawBuilding(world, 20, 20, 'dock', rot, 100);
      const ctx = makeChunkContext(world, mesh, 1, 1);
      buildBuildingsChunk(ctx);
      for (const [k, b] of Object.entries(ctx.batches)) assertValidBatch(b, `corner-dock@${String(rot)}.${k}`);
      const m = measureBatchGeometry(ctx.batches, 20.5, 20.5);

      if (rot === 0 || rot === undefined) {
        // +Z marina: pontoon projects past pier's 21.48 into +Z water
        expect(m.maxZ, `rot=${String(rot)} marina projects +Z`).toBeGreaterThan(21.65);
        expect(m.maxX, `rot=${String(rot)} bounded on X`).toBeLessThanOrEqual(21.1);
        expect(m.minY).toBeLessThan(0);
        expect(m.solidCentroidDz).toBeGreaterThan(0.25);
      } else if (rot === 1) {
        // +X secondary water marina: pontoon projects past pier's 21.48 into +X water
        expect(m.maxX, 'rot=1 marina projects +X instead of downgrading to pier').toBeGreaterThan(21.65);
        expect(m.maxZ, 'rot=1 bounded on Z').toBeLessThanOrEqual(21.1);
        expect(m.minY).toBeLessThan(0);
        expect(m.solidCentroidDx).toBeGreaterThan(0.25);
      } else {
        // Land rotations (2 = -Z, 3 = -X): stay bounded on land without sinking
        expect(m.minY, `rot=${rot} stays above ground`).toBeGreaterThanOrEqual(0);
        expect(m.minX).toBeGreaterThanOrEqual(19.95);
        expect(m.maxX).toBeLessThanOrEqual(21.05);
        expect(m.minZ).toBeGreaterThanOrEqual(19.95);
        expect(m.maxZ).toBeLessThanOrEqual(21.05);
      }
    }
  });
});
