import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { describe, expect, it, vi } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import {
  BRIDGE_DECK_Y,
  CHUNK,
  CHUNKS_PER_SIDE,
  HIGHWAY_DECK_H,
  ROAD_LIFT,
  groundHeightAt,
} from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import {
  ROAD_LIFT_3D,
  buildTrafficGeometry,
  isOverlayRoadTile,
  roadHeight,
} from '../render3d/overlays3d.ts';
import { SharedDepthGTAOPass } from '../render3d/postfx/sharedDepthGtao.ts';
import {
  Renderer3D,
  collectChunksToEnqueueOnDirty,
  computeChunkSignature,
  type DirtyChunkSyncState,
} from '../render3d/renderer3d.ts';
import {
  computeRoadTileTopology,
  getCloverleafPaths,
  getRoadDeckHeightAt,
  terrainTriHeightAt,
} from '../render3d/roads/splines.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { buildTerrainChunk } from '../render3d/terrain3d.ts';
import { terrainSurfaceHeightAt } from '../render3d/terrainField.ts';
import {
  TRANSIT_OVERLAY_LIFT,
  buildTransitOverlayGeometry,
} from '../render3d/transitOverlay3d.ts';
import { buildWaterChunk } from '../render3d/water3d.ts';
import { esc } from '../render/followCam.ts';
import { tickBondsForCiv } from '../sim/finance.ts';
import { canStampElevatedDeckTile } from '../sim/highwayBuild.ts';
import { MAP_SIZE, type RoadStyle, type Tile, type TransitLine, type UnitAgent } from '../types.ts';
import { createIsolatedWorld, stepTicks } from './support/e2eWave4Harness.ts';

function makeTiles(elev: 0 | 1 | 2 | 3 | 4 = 1): Tile[][] {
  const rows: Tile[][] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < MAP_SIZE; x++) {
      row.push({
        x,
        y,
        elevation: elev,
        terrain: elev === 0 ? 'water' : 'grass',
        moisture: elev === 0 ? 100 : 20,
        ownerCivId: 1,
        zone: 'none',
        zoneDensity: 1,
        structure: 'none',
        structureEra: 3,
        level: 1,
        variant: 0,
        hp: 100,
        maxHp: 100,
        buildProgress: 100,
        onFire: 0,
        plagueTimer: 0,
        districtId: null,
        multiTileOrigin: null,
        multiTileSize: null,
      } as unknown as Tile);
    }
    rows.push(row);
  }
  return rows;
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

function makeCtx(tiles: Tile[][], mesh: TerrainMeshCache, cx: number, cy: number): ChunkBuildContext {
  return {
    state: { tiles } as never,
    tiles,
    mesh,
    x0: cx * CHUNK,
    y0: cy * CHUNK,
    x1: (cx + 1) * CHUNK,
    y1: (cy + 1) * CHUNK,
    season: 'Summer',
    batches: makeBatches(),
  };
}

function hashBatch(b: GeoBatch): number {
  let h = 17;
  for (let i = 0; i < b.pos.length; i++) h = (Math.imul(h, 31) + Math.round(b.pos[i] * 1e4)) | 0;
  for (let i = 0; i < b.col.length; i++) h = (Math.imul(h, 31) + Math.round(b.col[i] * 1e4)) | 0;
  return h;
}

const chunkIdx = (cx: number, cy: number): number => cy * CHUNKS_PER_SIDE + cx;

describe('codebase review fixes — 3D cross-chunk signatures & dirty enqueueing', () => {
  it('cross-chunk bridges: abutment or far-end changes update signatures and dirty queue across all spanned chunks without seam shear', () => {
    const tiles = makeTiles(1);
    const y = 68; // cy = 4
    // Water strait from x = 10..32 spanning chunks (0,4), (1,4), and (2,4)
    for (let x = 10; x <= 32; x++) {
      const t = tiles[y][x];
      t.elevation = 0;
      t.terrain = 'water';
      t.structure = 'bridge';
      t.bridgeKind = 'suspension';
      t.roadStyle = 'highway';
      t.roadDir = 2;
      t.bridgeGroupId = 77;
    }
    tiles[y][9].structure = 'road';
    tiles[y][9].roadStyle = 'highway';
    tiles[y][33].structure = 'road';
    tiles[y][33].roadStyle = 'highway';

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);

    const sig0Before = computeChunkSignature(tiles, 0, 4);
    const sig1Before = computeChunkSignature(tiles, 1, 4);
    const sig2Before = computeChunkSignature(tiles, 2, 4);

    // Upgrade east abutment (33, 68) in chunk (2,4) — 18 tiles past chunk (0,4) — to an elevated highway
    tiles[y][33].elevatedDeck = { kind: 'highway', roadDir: 2 };
    mesh.rebuildIfNeeded(tiles, 2);

    expect(computeChunkSignature(tiles, 0, 4)).not.toBe(sig0Before);
    expect(computeChunkSignature(tiles, 1, 4)).not.toBe(sig1Before);
    expect(computeChunkSignature(tiles, 2, 4)).not.toBe(sig2Before);

    // Dirty enqueueing at abutment (33, 68) must reach chunk (0,4), (1,4), and (2,4) without a full scan
    const sync: DirtyChunkSyncState = {
      lastDirtyVersion: 1,
      lastFullDirtyVersion: 0,
      lastDirtyArrLen: 0,
      lastDirtySeqBase: 0,
    };
    const chunkSigs = new Array(CHUNKS_PER_SIDE * CHUNKS_PER_SIDE).fill(0);
    const res = collectChunksToEnqueueOnDirty(
      sync,
      {
        tiles,
        renderDirtyVersion: 2,
        renderFullDirtyVersion: 0,
        dirtyTileCoords: [y * MAP_SIZE + 33],
        dirtyTileOverflow: false,
        dirtyTileSeqBase: 0,
      },
      chunkSigs
    );
    expect(res.fullScan).toBe(false);
    expect(res.chunks).toContain(chunkIdx(0, 4));
    expect(res.chunks).toContain(chunkIdx(1, 4));
    expect(res.chunks).toContain(chunkIdx(2, 4));

    // Verify rebuilt road geometry meets continuously across the x = 16 chunk seam (no vertical shear)
    const ctx0 = makeCtx(tiles, mesh, 0, 4);
    const ctx1 = makeCtx(tiles, mesh, 1, 4);
    buildRoadsChunk(ctx0);
    buildRoadsChunk(ctx1);
    const seamY = (g: GeoBatch): number => {
      let best = NaN;
      let bestDx = Infinity;
      for (let i = 0; i < g.pos.length; i += 3) {
        const dx = Math.abs(g.pos[i] - 16);
        if (dx < 0.02 && Math.abs(g.pos[i + 2] - (y + 0.5)) < 0.5 && dx < bestDx) {
          bestDx = dx;
          best = g.pos[i + 1];
        }
      }
      return best;
    };
    expect(seamY(ctx0.batches.ground)).toBeCloseTo(seamY(ctx1.batches.ground), 3);

    // Disconnected segments sharing bridgeGroupId = 77 also enqueue all group chunks
    tiles[y][20].structure = 'none';
    tiles[y][20].bridgeGroupId = undefined;
    const resSplit = collectChunksToEnqueueOnDirty(
      sync,
      {
        tiles,
        renderDirtyVersion: 3,
        renderFullDirtyVersion: 0,
        dirtyTileCoords: [y * MAP_SIZE + 32],
        dirtyTileOverflow: false,
        dirtyTileSeqBase: 1,
      },
      chunkSigs
    );
    expect(resSplit.chunks).toContain(chunkIdx(0, 4));
    expect(resSplit.chunks).toContain(chunkIdx(2, 4));
  });

  it('2x2 elevated highway elbows: +/-2 tile highway edits across a chunk seam invalidate both chunks', () => {
    const tiles = makeTiles(1);
    const setHwy = (x: number, y: number, partnerDx: number, partnerDy: number, roadDir: 0 | 2 | 4 | 6) => {
      tiles[y][x].structure = 'road';
      tiles[y][x].elevatedDeck = {
        kind: 'highway',
        roadDir,
        partnerOffset: { x: partnerDx, y: partnerDy },
      };
    };
    // Case A (chunk 0 reads +2 east at x = 17): N-S highway at x = 15..16, y = 19..21 straddling chunk (0,1)/(1,1)
    for (const yy of [19, 20, 21]) {
      setHwy(15, yy, 1, 0, 4);
      setHwy(16, yy, -1, 0, 0);
    }
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);

    const sig0Before = computeChunkSignature(tiles, 0, 1);
    const ctx0Before = makeCtx(tiles, mesh, 0, 1);
    buildRoadsChunk(ctx0Before);
    const g0Before = hashBatch(ctx0Before.batches.solid);

    // Add outgoing E highway arm at x = 17 (2 tiles past chunk 0's right edge x = 15 -> [15..16]x[20..21] becomes a 2x2 elbow)
    setHwy(17, 20, 0, 1, 2);
    setHwy(17, 21, 0, -1, 6);

    const ctx0After = makeCtx(tiles, mesh, 0, 1);
    buildRoadsChunk(ctx0After);
    expect(hashBatch(ctx0After.batches.solid)).not.toBe(g0Before);
    expect(computeChunkSignature(tiles, 0, 1)).not.toBe(sig0Before);

    // Case B (chunk 1 reads -2 west at x = 14): E-W highway across x = 14..17, y = 20..21 with N arm at y = 19.
    // With x = 14 present, both W and E arms exist (T-junction, not a 2x2 corner), so (16, 20) emits a straight E-W deck in chunk (1,1).
    for (const xx of [14, 15, 16, 17]) {
      setHwy(xx, 20, 0, 1, 2);
      setHwy(xx, 21, 0, -1, 6);
    }
    const sig1Straight = computeChunkSignature(tiles, 1, 1);
    const ctx1Straight = makeCtx(tiles, mesh, 1, 1);
    buildRoadsChunk(ctx1Straight);
    const g1Straight = hashBatch(ctx1Straight.batches.solid);

    // Demolishing x = 14 (2 tiles west of chunk 1's left edge x = 16) turns [15..16]x[20..21] into an N->E 2x2 elbow,
    // suppressing (16, 20)'s straight deck in chunk (1,1).
    tiles[20][14].structure = 'none';
    tiles[20][14].elevatedDeck = undefined;
    tiles[21][14].structure = 'none';
    tiles[21][14].elevatedDeck = undefined;

    const ctx1Elbow = makeCtx(tiles, mesh, 1, 1);
    buildRoadsChunk(ctx1Elbow);
    expect(hashBatch(ctx1Elbow.batches.solid)).not.toBe(g1Straight);
    expect(computeChunkSignature(tiles, 1, 1)).not.toBe(sig1Straight);

    // Dirty enqueueing from x = 14 enqueues chunk (1,1)
    const sync: DirtyChunkSyncState = {
      lastDirtyVersion: 1,
      lastFullDirtyVersion: 0,
      lastDirtyArrLen: 0,
      lastDirtySeqBase: 0,
    };
    const res = collectChunksToEnqueueOnDirty(
      sync,
      {
        tiles,
        renderDirtyVersion: 2,
        renderFullDirtyVersion: 0,
        dirtyTileCoords: [20 * MAP_SIZE + 14],
        dirtyTileOverflow: false,
        dirtyTileSeqBase: 0,
      },
      new Array(CHUNKS_PER_SIDE * CHUNKS_PER_SIDE).fill(0)
    );
    expect(res.chunks).toContain(chunkIdx(1, 1));
  });

  it('waterfront reflections: landmark/tower edits within REFLECT_RADIUS (4 tiles) across a seam update water chunk signature & queue', () => {
    const tiles = makeTiles(1);
    // Chunk (0, 2) is pure coastal water (x = 0..15, y = 32..47); chunk (1, 2) is land (x >= 16)
    for (let y = 32; y < 48; y++) {
      for (let x = 0; x < 16; x++) {
        tiles[y][x].elevation = 0;
        tiles[y][x].terrain = 'water';
      }
    }
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);

    const waterSig0 = computeChunkSignature(tiles, 0, 2);
    const wCtx0 = makeCtx(tiles, mesh, 0, 2);
    buildWaterChunk(wCtx0);
    const wCol0 = hashBatch(wCtx0.batches.water);

    // Place a tall tower at x = 18, y = 40 (2.5 tiles from water in chunk (0, 2) — beyond 1-tile halo, within REFLECT_RADIUS = 4)
    tiles[40][18].structure = 'office_tower';
    tiles[40][18].level = 1;

    const wCtx1 = makeCtx(tiles, mesh, 0, 2);
    buildWaterChunk(wCtx1);
    expect(hashBatch(wCtx1.batches.water)).not.toBe(wCol0);
    const waterSigL1 = computeChunkSignature(tiles, 0, 2);
    expect(waterSigL1).not.toBe(waterSig0);

    // Upgrading tower level scales reflection height -> signature changes again
    tiles[40][18].level = 3;
    const waterSigL3 = computeChunkSignature(tiles, 0, 2);
    expect(waterSigL3).not.toBe(waterSigL1);

    // Demolishing restores original water chunk signature
    tiles[40][18].structure = 'none';
    tiles[40][18].level = 1;
    expect(computeChunkSignature(tiles, 0, 2)).toBe(waterSig0);

    // Dirty enqueueing at (18, 40) queues water chunk (0, 2)
    const sync: DirtyChunkSyncState = {
      lastDirtyVersion: 1,
      lastFullDirtyVersion: 0,
      lastDirtyArrLen: 0,
      lastDirtySeqBase: 0,
    };
    const res = collectChunksToEnqueueOnDirty(
      sync,
      {
        tiles,
        renderDirtyVersion: 2,
        renderFullDirtyVersion: 0,
        dirtyTileCoords: [40 * MAP_SIZE + 18],
        dirtyTileOverflow: false,
        dirtyTileSeqBase: 0,
      },
      new Array(CHUNKS_PER_SIDE * CHUNKS_PER_SIDE).fill(0)
    );
    expect(res.chunks).toContain(chunkIdx(0, 2));
  });
});

describe('codebase review fixes — 3D traffic & metro overlay heights', () => {
  it('aligns bridge and highway_ramp traffic overlay heights with getRoadDeckHeightAt', () => {
    const tiles = makeTiles(1);
    const y = 50;
    // Elevated suspension bridge at x = 60..65 joining two elevated highway abutments at x = 59 and x = 66
    tiles[y][59].structure = 'road';
    tiles[y][59].elevatedDeck = { kind: 'highway', roadDir: 2 };
    tiles[y][66].structure = 'road';
    tiles[y][66].elevatedDeck = { kind: 'highway', roadDir: 2 };
    for (let x = 60; x <= 65; x++) {
      tiles[y][x].elevation = 0;
      tiles[y][x].terrain = 'water';
      tiles[y][x].structure = 'bridge';
      tiles[y][x].bridgeKind = 'suspension';
      tiles[y][x].roadStyle = 'highway';
      tiles[y][x].roadDir = 2;
      tiles[y][x].trafficLoad = 75;
    }

    // Highway ramp at (58, 50) climbing east into elevated highway (59, 50) from ground road (57, 50)
    tiles[y][57].structure = 'road';
    tiles[y][57].trafficLoad = 50;
    tiles[y][58].structure = 'highway_ramp';
    tiles[y][58].elevatedDeck = { kind: 'highway', isRamp: true, rampConnectDir: 2 };
    tiles[y][58].trafficLoad = 65;
    tiles[y][59].trafficLoad = 70;

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);

    // Suspension bridge: deck sits at elevated abutment height (~tileBaseY(1) + HIGHWAY_DECK_H >> BRIDGE_DECK_Y)
    const deckMid = getRoadDeckHeightAt(mesh, tiles, 62.5, y + 0.5, 'bridge');
    expect(deckMid).toBeGreaterThan(BRIDGE_DECK_Y + 0.25);
    const ovMid = roadHeight(mesh, tiles, tiles[y][62], 62.5, y + 0.5);
    expect(ovMid).toBeCloseTo(deckMid + (ROAD_LIFT_3D - ROAD_LIFT), 4);

    // Ramp: slopes upward from ground road level at x ~ 58.05 to elevated deck level at x ~ 58.95
    const hLow = roadHeight(mesh, tiles, tiles[y][58], 58.02, y + 0.5);
    const hMid = roadHeight(mesh, tiles, tiles[y][58], 58.5, y + 0.5);
    const hHigh = roadHeight(mesh, tiles, tiles[y][58], 58.98, y + 0.5);
    const hGroundNeighbor = roadHeight(mesh, tiles, tiles[y][57], 57.98, y + 0.5);
    const hDeckNeighbor = roadHeight(mesh, tiles, tiles[y][59], 59.02, y + 0.5);
    expect(hLow).toBeCloseTo(hGroundNeighbor, 2);
    expect(hHigh).toBeCloseTo(hDeckNeighbor, 2);
    expect(hMid).toBeGreaterThan(hLow + 0.15);
    expect(hHigh).toBeGreaterThan(hMid + 0.15);

    // Built traffic geometry on ramp and suspension bridge never dips under the deck
    const geo = buildTrafficGeometry(tiles, mesh);
    for (let i = 0; i < geo.positions.length; i += 3) {
      const vx = geo.positions[i];
      const vy = geo.positions[i + 1];
      const vz = geo.positions[i + 2];
      if (vx >= 58.01 && vx <= 65.99 && Math.abs(vz - (y + 0.5)) < 0.45) {
        const deckY = getRoadDeckHeightAt(mesh, tiles, vx, vz);
        expect(vy).toBeGreaterThan(deckY + 0.01);
      }
    }
  });

  it('highway_interchange paints deck/loop ribbons and skips solid road sheets over grass infields', () => {
    const tiles = makeTiles(1);
    const ox = 80;
    const oy = 80;
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const t = tiles[oy + dy][ox + dx];
        t.structure = 'highway_interchange';
        t.multiTileOrigin = { x: ox, y: oy };
        t.multiTileSize = { w: 4, h: 4 };
        t.elevatedDeck = { kind: 'highway', interchangeId: oy * MAP_SIZE + ox, roadDir: 4 };
        t.trafficLoad = 80;
      }
    }
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);

    // Grass corner tiles do not carry road sheets; flyover spine and lower cross-road do
    expect(isOverlayRoadTile(tiles[oy][ox])).toBe(false);
    expect(isOverlayRoadTile(tiles[oy][ox + 3])).toBe(false);
    expect(isOverlayRoadTile(tiles[oy + 3][ox])).toBe(false);
    expect(isOverlayRoadTile(tiles[oy + 3][ox + 3])).toBe(false);
    expect(isOverlayRoadTile(tiles[oy][ox + 1])).toBe(true); // upper NS spine
    expect(isOverlayRoadTile(tiles[oy + 1][ox])).toBe(true); // lower EW cross-road

    // roadHeight matches upper flyover on spine and ground road on cross-road
    const gY = terrainSurfaceHeightAt(mesh, tiles, ox + 0.5, oy + 1.5);
    expect(roadHeight(mesh, tiles, tiles[oy][ox + 1], ox + 1.5, oy + 0.5)).toBeCloseTo(
      gY + HIGHWAY_DECK_H + (ROAD_LIFT_3D - ROAD_LIFT),
      4
    );
    expect(roadHeight(mesh, tiles, tiles[oy + 1][ox], ox + 0.5, oy + 1.5)).toBeCloseTo(gY + ROAD_LIFT_3D, 4);

    // Built geometry emits cloverleaf ribbons and leaves outer grass corners & all 4 loop-eye pine pads clear
    const geo = buildTrafficGeometry(tiles, mesh);
    expect(geo.tileCount).toBe(1);
    expect(geo.indices.length).toBeGreaterThan(0);
    const cp = getCloverleafPaths(tiles[oy][ox], mesh, tiles);
    const eyes = cp.loopEyes ?? [];
    expect(eyes.length).toBe(4);
    const clearR = (cp.loopEyeRadius ?? 0.12) - 0.01;
    let nearOuterCorner = 0;
    let nearPineEye = 0;
    for (let i = 0; i < geo.positions.length; i += 3) {
      const vx = geo.positions[i];
      const vz = geo.positions[i + 2];
      if (Math.hypot(vx - (ox + 0.1), vz - (oy + 0.1)) < 0.12) nearOuterCorner++;
      for (const [eyeX, eyeZ] of eyes) {
        if (Math.hypot(vx - eyeX, vz - eyeZ) < clearR) nearPineEye++;
      }
    }
    expect(nearOuterCorner).toBe(0);
    expect(nearPineEye).toBe(0);
  });

  it('4x4 cloverleaf aligns cross-street, opens gore barriers, and keeps passing streets clear of frontage side-stubs', () => {
    const tiles = makeTiles(1);
    const ox = 64;
    const oy = 47;
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const t = tiles[oy + dy][ox + dx];
        t.structure = 'highway_interchange';
        t.multiTileOrigin = { x: ox, y: oy };
        t.multiTileSize = { w: 4, h: 4 };
        t.elevatedDeck = { kind: 'highway', interchangeId: oy * MAP_SIZE + ox, roadDir: 4 };
      }
    }
    // East-west street approaching only on row oy + 1 (y = 48), with an apartment at (ox - 1, oy + 2)
    tiles[48][62].structure = 'road';
    tiles[48][63].structure = 'road';
    tiles[49][63].structure = 'apartment';
    tiles[48][68].structure = 'road';
    tiles[49][68].structure = 'road';
    // Perimeter ramp at (67, 51) climbing North into the interchange
    tiles[51][67].structure = 'highway_ramp';
    tiles[51][67].elevatedDeck = { kind: 'highway', isRamp: true, rampConnectDir: 0 };

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const cp = getCloverleafPaths(tiles[oy][ox], mesh, tiles);
    // Lower deck centres on y = 48.5 (row 48) rather than the 49.0 seam, and connects (68, 48) but NOT (68, 49)
    expect(cp.centre.z).toBeCloseTo(48.5, 5);
    expect(cp.slipConnectors.length).toBe(1);
    expect((cp.upperOpenRight ?? []).length).toBeGreaterThanOrEqual(2);
    expect((cp.upperOpenLeft ?? []).length).toBeGreaterThanOrEqual(2);
    expect((computeRoadTileTopology(tiles, 68, 48).orthoMask & 8) !== 0).toBe(true);
    expect((computeRoadTileTopology(tiles, 68, 49).orthoMask & 8) !== 0).toBe(false);

    // Passing street alongside transit_depot stays a 2-arm straight road (no fake 3-way curb cut)
    tiles[50][69].structure = 'road';
    tiles[50][70].structure = 'road';
    tiles[50][71].structure = 'road';
    tiles[51][70].structure = 'transit_depot';
    const passTopo = computeRoadTileTopology(tiles, 70, 50);
    expect(passTopo.orthoMask).toBe(10);
    expect(passTopo.armCount).toBe(2);
  });

  it('places metro dashed ribbons and stop roundels above relief-lifted natural hills (terrainSurfaceHeightAt)', () => {
    const tiles = makeTiles(1);
    // Natural elevation-3 hill plateau (zone='none', structure='none'): HILL_GAIN=1.5 lifts rendered surface well above groundHeightAt
    for (let y = 92; y <= 108; y++) {
      for (let x = 92; x <= 108; x++) {
        tiles[y][x].elevation = 3;
        tiles[y][x].terrain = 'hill';
      }
    }
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);

    const linearH = groundHeightAt(mesh, tiles, 100.5, 100.5);
    const surfaceH = terrainSurfaceHeightAt(mesh, tiles, 100.5, 100.5);
    expect(surfaceH).toBeGreaterThan(linearH + 0.2);

    const metroLine: TransitLine = {
      id: 'metro-hill',
      civId: 1,
      mode: 'metro',
      from: { x: 96, y: 100 },
      to: { x: 104, y: 100 },
      stops: [{ x: 100, y: 100 }],
      riders: 50,
      path: Array.from({ length: 9 }, (_v, k) => ({ x: 96 + k, y: 100 })),
    };
    const data = buildTransitOverlayGeometry([metroLine], tiles, mesh);
    expect(data.lineCount).toBe(1);
    expect(data.stopCount).toBe(3);
    expect(data.positions.length).toBeGreaterThan(0);

    for (let i = 0; i < data.positions.length; i += 3) {
      const vx = data.positions[i];
      const vy = data.positions[i + 1];
      const vz = data.positions[i + 2];
      const surf = terrainSurfaceHeightAt(mesh, tiles, vx, vz);
      expect(vy).toBeGreaterThanOrEqual(surf + TRANSIT_OVERLAY_LIFT - 1e-4);
    }
  });
});

describe('codebase review fixes — GPU resource disposal', () => {
  it('SharedDepthGTAOPass disposes placeholder DepthTexture(1,1), gtaoMaterial, and blendMaterial on dispose()', () => {
    const pass = new SharedDepthGTAOPass(
      new THREE.Scene(),
      new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 100),
      64,
      64
    );
    const placeholder = pass.depthTexture;
    expect(placeholder).toBeInstanceOf(THREE.DepthTexture);
    const blendMaterial = (pass as unknown as { blendMaterial: THREE.ShaderMaterial }).blendMaterial;
    expect(blendMaterial).toBeInstanceOf(THREE.ShaderMaterial);

    const disposed: string[] = [];
    placeholder.addEventListener('dispose', () => disposed.push('placeholderDepth'));
    pass.gtaoMaterial.addEventListener('dispose', () => disposed.push('gtaoMaterial'));
    blendMaterial.addEventListener('dispose', () => disposed.push('blendMaterial'));
    pass.pdMaterial.addEventListener('dispose', () => disposed.push('pdMaterial'));

    pass.dispose();
    expect(disposed).toEqual(
      expect.arrayContaining(['placeholderDepth', 'gtaoMaterial', 'blendMaterial', 'pdMaterial'])
    );
  });

  it('RoomEnvironment.dispose, setQuality("low"), and Renderer3D.dispose free shadow maps, weather, and environment resources', () => {
    // 1. RoomEnvironment.dispose() disposes all internal meshes' geometries and materials
    const roomEnv = new RoomEnvironment();
    let meshDisposals = 0;
    roomEnv.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.addEventListener('dispose', () => meshDisposals++);
      }
    });
    roomEnv.dispose();
    expect(meshDisposals).toBeGreaterThan(0);

    // 2. Renderer3D.setQuality('low') and Renderer3D.dispose() on a headless mock instance
    const sunMapDispose = vi.fn();
    const sunDynMapDispose = vi.fn();
    const weatherDispose = vi.fn();
    const dynamicDispose = vi.fn();
    const envDispose = vi.fn();
    const rendererDispose = vi.fn();

    const sun = new THREE.DirectionalLight();
    (sun.shadow as { map: unknown }).map = { dispose: sunMapDispose };
    const sunDyn = new THREE.DirectionalLight();
    (sunDyn.shadow as { map: unknown }).map = { dispose: sunDynMapDispose };

    const mockR3d = Object.create(Renderer3D.prototype) as Record<string, unknown>;
    Object.assign(mockR3d, {
      quality: 'high',
      shadowTierSize: 4096,
      shadowBaseRadius: 3.2,
      vw: 800,
      vh: 600,
      dpr: 1,
      sun,
      sunDyn,
      dynClearPending: false,
      forceShadowNext: false,
      composer: null,
      gtao: null,
      bloom: null,
      grade: null,
      pendingJob: null,
      dirtyQueue: [],
      dirtyQueueSet: new Set<number>(),
      chunks: [],
      skyTex: new THREE.DataTexture(new Uint8Array(4), 1, 1),
      dynamic: { dispose: dynamicDispose },
      weather: { dispose: weatherDispose },
      lampPoolMesh: new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()),
      miracleTileMesh: new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()),
      miracleRingMesh: new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()),
      scene: { environment: { dispose: envDispose } },
      renderer: {
        shadowMap: { enabled: true },
        setPixelRatio: vi.fn(),
        setSize: vi.fn(),
        dispose: rendererDispose,
      },
    });

    (mockR3d as unknown as Renderer3D).setQuality('low');
    expect(sunMapDispose).toHaveBeenCalledTimes(1);
    expect(sunDynMapDispose).toHaveBeenCalledTimes(1);
    expect(sun.shadow.map).toBeNull();
    expect(sunDyn.shadow.map).toBeNull();

    // Repopulate shadow maps to verify dispose() also cleans up both + weather + environment
    const sunMapDispose2 = vi.fn();
    const sunDynMapDispose2 = vi.fn();
    (sun.shadow as { map: unknown }).map = { dispose: sunMapDispose2 };
    (sunDyn.shadow as { map: unknown }).map = { dispose: sunDynMapDispose2 };

    (mockR3d as unknown as Renderer3D).dispose();
    expect(weatherDispose).toHaveBeenCalledTimes(1);
    expect(dynamicDispose).toHaveBeenCalledTimes(1);
    expect(sunMapDispose2).toHaveBeenCalledTimes(1);
    expect(sunDynMapDispose2).toHaveBeenCalledTimes(1);
    expect(sun.shadow.map).toBeNull();
    expect(sunDyn.shadow.map).toBeNull();
    expect(envDispose).toHaveBeenCalledTimes(1);
    expect(rendererDispose).toHaveBeenCalledTimes(1);
  });
});

describe('codebase review fixes — engine, undo, economy, warfare & UI security', () => {
  it('airship holding at rallyPoint does not trigger 60-Hz gold/knowledge payouts', () => {
    const world = createIsolatedWorld('living_pantheon', 2026);
    const civ = world.getChosenCiv();
    const cap = civ.capital!;
    civ.militaryStance = 'rally';
    civ.rallyPoint = { x: cap.x, y: cap.y };
    world.units = [];
    const airship: UnitAgent = {
      id: world.nextId(),
      civId: civ.id,
      role: 'airship',
      x: cap.x + 0.5,
      y: cap.y + 0.5,
      tx: cap.x + 0.5,
      ty: cap.y + 0.5,
      homeX: cap.x,
      homeY: cap.y,
      state: 'move',
      carryType: 'none',
      carryAmount: 0,
      hp: 120,
      maxHp: 120,
      attack: 18,
      cooldown: 0,
      era: 3,
      stateTimer: 0,
      animPhase: 0,
    };
    world.units.push(airship);

    const goldBefore = civ.gold;
    const loreBefore = civ.knowledge;
    for (let f = 0; f < 60; f++) {
      world.stepRealtime(1 / 60);
    }
    expect(civ.gold).toBe(goldBefore);
    expect(civ.knowledge).toBe(loreBefore);
  });

  it('blocks civ_highway in Era 1 and protects rival/mountain/capital/historic tiles in canStampElevatedDeckTile', () => {
    const world = createIsolatedWorld('living_pantheon', 2026);
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.era = 1;
    civ.gold = 5000;
    civ.wood = 5000;
    civ.stone = 5000;
    const cap = civ.capital!;
    for (let dx = 2; dx <= 6; dx++) {
      for (let dy = 0; dy <= 1; dy++) {
        const t = world.tiles[cap.y + dy][cap.x + dx];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.ownerCivId = civ.id;
      }
    }
    const res = world.applyToolToTiles('civ_highway', [
      { x: cap.x + 2, y: cap.y },
      { x: cap.x + 3, y: cap.y },
      { x: cap.x + 4, y: cap.y },
    ]);
    expect(res.appliedCount).toBe(0);
    expect(civ.gold).toBe(5000);
    expect(world.tiles[cap.y][cap.x + 2].elevatedDeck).toBeUndefined();

    // Direct guard checks
    const rivalTile = { ...world.tiles[cap.y][cap.x + 2], ownerCivId: 99 } as Tile;
    const mtnTile = { ...world.tiles[cap.y][cap.x + 2], elevation: 3, terrain: 'mountain' } as Tile;
    const capTile = { ...world.tiles[cap.y][cap.x + 2], structure: 'town_hall' } as Tile;
    const histTile = { ...world.tiles[cap.y][cap.x + 2], historic: true } as Tile;
    expect(canStampElevatedDeckTile(rivalTile, civ.id)).toBe(false);
    expect(canStampElevatedDeckTile(mtnTile, civ.id)).toBe(false);
    expect(canStampElevatedDeckTile(capTile, civ.id)).toBe(false);
    expect(canStampElevatedDeckTile(histTile, civ.id)).toBe(false);
  });

  it('reverts pioneer residents on Apartment undo and restores underlying canal on drawbridge demolish', () => {
    const world = createIsolatedWorld('living_pantheon', 2026);
    world.infiniteMana = true;
    const civ = world.getChosenCiv();
    civ.era = 3;
    const cap = civ.capital!;
    const ax = cap.x + 3;
    const ay = cap.y + 3;
    for (let dy = -1; dy <= 2; dy++) {
      for (let dx = -1; dx <= 2; dx++) {
        const t = world.tiles[ay + dy][ax + dx];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.zone = 'none';
        t.ownerCivId = civ.id;
      }
    }
    const popBefore = civ.residents;
    expect(world.applyToolToTiles('civ_apartment', [{ x: ax, y: ay }]).appliedCount).toBeGreaterThan(0);
    expect(civ.residents).toBeGreaterThan(popBefore);
    expect(world.undo().restored).toBe(true);
    expect(civ.residents).toBe(popBefore);

    // Canal -> Drawbridge -> Clear restores Canal
    const cx = cap.x + 6;
    const cy = cap.y;
    const ct = world.tiles[cy][cx];
    ct.elevation = 1;
    ct.terrain = 'grass';
    ct.structure = 'none';
    ct.ownerCivId = civ.id;
    expect(world.applyToolToTiles('civ_canal', [{ x: cx, y: cy }]).appliedCount).toBe(1);
    expect(ct.structure).toBe('canal');
    expect(world.applyToolToTiles('civ_drawbridge', [{ x: cx, y: cy }]).appliedCount).toBe(1);
    expect(ct.structure).toBe('drawbridge');
    expect(ct.underCanal).toBe(true);
    expect(world.applyToolToTiles('smite_clear', [{ x: cx, y: cy }]).appliedCount).toBe(1);
    expect(ct.structure).toBe('canal');
    expect(ct.underCanal).toBeUndefined();
  });

  it('preserves civ.capital when founding a northern outpost and cleans up eliminated civ ghost territory', () => {
    const world = createIsolatedWorld('living_pantheon', 2026);
    const civ = world.getChosenCiv();
    const origCap = { ...civ.capital! };

    // Place a second completed town_hall strictly north of the original capital
    const ny = Math.max(8, origCap.y - 10);
    const nx = origCap.x;
    const nt = world.tiles[ny][nx];
    nt.elevation = 1;
    nt.terrain = 'grass';
    nt.ownerCivId = civ.id;
    nt.structure = 'town_hall';
    nt.hp = 500;
    nt.maxHp = 500;
    nt.buildProgress = 100;

    world.rebuildTradeRoutes();
    expect(civ.capital).toEqual(origCap);

    // Eliminate a rival by clearing all of its town_halls and verify ghost territory & towers are cleaned up
    const rival = world.civs.find((c) => c.id !== civ.id && c.isAlive)!;
    const rCap = rival.capital!;
    const fortTile = world.tiles[rCap.y][Math.min(MAP_SIZE - 2, rCap.x + 2)];
    fortTile.elevation = 1;
    fortTile.terrain = 'grass';
    fortTile.ownerCivId = rival.id;
    fortTile.structure = 'watchtower';
    fortTile.hp = 200;
    fortTile.maxHp = 200;
    fortTile.buildProgress = 100;

    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        if (world.tiles[y][x].ownerCivId === rival.id && world.tiles[y][x].structure === 'town_hall') {
          world.tiles[y][x].structure = 'ruins';
        }
      }
    }
    stepTicks(world, 1);
    expect(rival.isAlive).toBe(false);
    expect(fortTile.ownerCivId).toBeNull();
    expect(fortTile.structure).toBe('ruins');
    expect(civ.capital).toEqual(origCap);
  });

  it('auto-draws from reserveFundGold before defaulting on municipal bonds and escapes followCam HTML', () => {
    const world = createIsolatedWorld('living_pantheon', 2026);
    const civ = world.getChosenCiv();
    civ.gold = 2;
    civ.reserveFundGold = 50;
    civ.bonds = [
      {
        id: 'bond-test-1',
        tier: 'civic',
        label: 'Civic Treasury Bond',
        principal: 300,
        remainingTicks: 10,
        totalTicks: 40,
        paymentPerTick: 8,
        interestRatePct: 6,
      },
    ];
    const paid = tickBondsForCiv(civ);
    expect(paid).toBeCloseTo(8, 2);
    expect(civ.gold).toBeCloseTo(0, 2);
    expect(civ.reserveFundGold).toBeCloseTo(44, 2);
    expect(civ.bonds[0].missedPayments ?? 0).toBe(0);
    expect(civ.bonds[0].arrears ?? 0).toBe(0);

    const payload = '<img src=x onerror="alert(\'xss\')">&';
    const escaped = esc(payload);
    expect(escaped).not.toContain('<');
    expect(escaped).not.toContain('>');
    expect(escaped).toContain('&lt;img');
    expect(escaped).toContain('&quot;');
    expect(escaped).toContain('&#39;');
    expect(escaped).toContain('&amp;');
  });
});

describe('road slope/crease conformance, parallel carriageways, and halo signatures', () => {
  it('keeps every surface road style, 90° bend, and diagonal street >= terrainTriHeightAt + ROAD_LIFT across slopes and convex diagonal creases', () => {
    const roadStyles: RoadStyle[] = [
      'dirt',
      'cobble',
      'street',
      'one_way',
      'tree_avenue',
      'bike_green',
      'bus_tram',
      'avenue_4lane',
      'highway',
    ];
    const baryWeights: ReadonlyArray<[number, number, number]> = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1 / 3, 1 / 3, 1 / 3],
      [0.5, 0.5, 0],
      [0.5, 0, 0.5],
      [0, 0.5, 0.5],
      [0.6, 0.2, 0.2],
      [0.2, 0.6, 0.2],
      [0.2, 0.2, 0.6],
    ];

    for (const style of roadStyles) {
      const tiles = makeTiles(1);
      // Cross-slope NS road at x = 36 (West neighbor pad at elev 2, East at elev 1)
      for (let y = 34; y <= 38; y++) {
        tiles[y][35].elevation = 2;
        tiles[y][35].structure = 'house';
        tiles[y][36].structure = 'road';
        tiles[y][36].roadStyle = style;
        tiles[y][36].level = 2;
        if (style === 'one_way') tiles[y][36].roadDir = 4;
        if (style === 'bus_tram') tiles[y][36].tramRouteMask = 5;
      }
      // Convex diagonal-crease road at (40, 36): NW (39,35) and SE (41,37) are elev-2 pads -> h00 = h11 > h10 = h01
      tiles[35][39].elevation = 2;
      tiles[35][39].structure = 'house';
      tiles[37][41].elevation = 2;
      tiles[37][41].structure = 'house';
      for (let y = 35; y <= 37; y++) {
        tiles[y][40].structure = 'road';
        tiles[y][40].roadStyle = style;
        tiles[y][40].level = 2;
        if (style === 'one_way') tiles[y][40].roadDir = 4;
      }
      // 90° sloped bend at (44, 36) connecting N (44, 35) and E (45, 36) next to an elev-2 pad at (43, 37)
      tiles[37][43].elevation = 2;
      tiles[37][43].structure = 'house';
      tiles[35][44].structure = 'road';
      tiles[35][44].roadStyle = style;
      tiles[36][44].structure = 'road';
      tiles[36][44].roadStyle = style;
      tiles[36][45].structure = 'road';
      tiles[36][45].roadStyle = style;

      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(tiles, 1);
      const ctx = makeCtx(tiles, mesh, 2, 2); // chunk (2,2) covers [32..47] x [32..47]
      buildRoadsChunk(ctx);

      const pos = ctx.batches.ground.pos;
      expect(pos.length, `${style} ground vertices emitted`).toBeGreaterThan(0);
      for (let i = 0; i < pos.length; i += 9) {
        const ax = pos[i], ay = pos[i + 1], az = pos[i + 2];
        const bx = pos[i + 3], by = pos[i + 4], bz = pos[i + 5];
        const cx = pos[i + 6], cy = pos[i + 7], cz = pos[i + 8];
        for (const [wa, wb, wc] of baryWeights) {
          const px = ax * wa + bx * wb + cx * wc;
          const py = ay * wa + by * wb + cy * wc;
          const pz = az * wa + bz * wb + cz * wc;
          const terrY = terrainTriHeightAt(mesh, tiles, px, pz);
          expect(
            py,
            `${style} road ground tri sank below terrain at (${px.toFixed(3)}, ${pz.toFixed(3)})`
          ).toBeGreaterThanOrEqual(terrY + ROAD_LIFT - 1e-4);
        }
      }
    }
  });

  it('paves urban road and roundabout terrain foundations in stone while preserving natural grass on dirt, bikeways, and mountain tunnel bores', () => {
    const tiles = makeTiles(1);
    tiles[34][34].structure = 'road';
    tiles[34][34].roadStyle = 'street';
    tiles[34][36].structure = 'roundabout';
    tiles[34][38].structure = 'road';
    tiles[34][38].roadStyle = 'dirt';
    tiles[34][40].structure = 'road';
    tiles[34][40].roadStyle = 'highway';
    tiles[34][40].isTunnel = true;
    tiles[34][40].tunnelTube = { kind: 'road', axis: 'EW', isPortal: false, groupId: 1, ownerCivId: 1 };

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const ctx = makeCtx(tiles, mesh, 2, 2);
    buildTerrainChunk(ctx);

    const sampleTileColor = (tx: number, ty: number): [number, number, number] => {
      const { pos, col } = ctx.batches.ground;
      for (let i = 0; i < pos.length; i += 9) {
        const mx = (pos[i] + pos[i + 3] + pos[i + 6]) / 3;
        const mz = (pos[i + 2] + pos[i + 5] + pos[i + 8]) / 3;
        if (Math.floor(mx) === tx && Math.floor(mz) === ty) {
          return [col[i], col[i + 1], col[i + 2]];
        }
      }
      throw new Error(`No terrain triangle found for (${tx}, ${ty})`);
    };

    const [sr, sg] = sampleTileColor(34, 34); // street -> stone paving (neutral grey-tan, not green)
    expect(Math.abs(sg - sr)).toBeLessThan(0.05);
    const [rr, rg] = sampleTileColor(36, 34); // roundabout -> stone paving
    expect(Math.abs(rg - rr)).toBeLessThan(0.05);
    const [dr, dg] = sampleTileColor(38, 34); // dirt road -> natural grass
    expect(dg - dr).toBeGreaterThan(0.06);
    const [tr, tg] = sampleTileColor(40, 34); // mountain tunnel interior -> natural grass
    expect(tg - tr).toBeGreaterThan(0.06);
  });

  it('decouples side-by-side parallel multi-lane carriageways mid-block while connecting them at cross-streets', () => {
    const tiles = makeTiles(1);
    for (let y = 34; y <= 42; y++) {
      tiles[y][40].structure = 'road';
      tiles[y][40].roadStyle = 'avenue_4lane';
      tiles[y][40].roadDir = 0; // Northbound
      tiles[y][41].structure = 'road';
      tiles[y][41].roadStyle = 'avenue_4lane';
      tiles[y][41].roadDir = 4; // Southbound
    }
    // Mid-block tiles (y = 36) stay pure straight NS (orthoMask === 5), preserving center medians and forward dashes
    const midW = computeRoadTileTopology(tiles, 40, 36);
    const midE = computeRoadTileTopology(tiles, 41, 36);
    expect(midW.orthoMask).toBe(5);
    expect(midE.orthoMask).toBe(5);
    expect(midW.isStraightNS).toBe(true);
    expect(midE.isStraightNS).toBe(true);

    // Add an EW cross-street at y = 38 outside both flanks (x = 39 and x = 42): both carriageways open laterally!
    tiles[38][39].structure = 'road';
    tiles[38][39].roadStyle = 'street';
    tiles[38][42].structure = 'road';
    tiles[38][42].roadStyle = 'street';
    const crossW = computeRoadTileTopology(tiles, 40, 38);
    const crossE = computeRoadTileTopology(tiles, 41, 38);
    expect(crossW.orthoMask).toBe(15);
    expect(crossE.orthoMask).toBe(15);
  });

  it('invalidates computeChunkSignature for 3-tile cross-chunk terrain/pad edits and straddling highway_interchange approaches', () => {
    // 1. 3-tile terrain elevation & pad edit outside chunk (2, 2) [32..47]: tile (29, 40) is 3 tiles West of x0 = 32
    const tiles = makeTiles(1);
    const sigBase = computeChunkSignature(tiles, 2, 2);
    tiles[40][29].elevation = 3;
    const sigElev = computeChunkSignature(tiles, 2, 2);
    expect(sigElev).not.toBe(sigBase);

    tiles[40][29].elevation = 1;
    expect(computeChunkSignature(tiles, 2, 2)).toBe(sigBase);
    tiles[40][29].structure = 'house'; // pad flag flips 0 -> 1
    expect(computeChunkSignature(tiles, 2, 2)).not.toBe(sigBase);

    // 2. Straddling 4x4 highway_interchange at origin (30, 38) spanning x = 30..33 across chunk (1,2) and chunk (2,2)
    const hwyTiles = makeTiles(1);
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const cell = hwyTiles[38 + dy][30 + dx];
        cell.structure = 'highway_interchange';
        cell.multiTileOrigin = { x: 30, y: 38 };
        cell.multiTileSize = { w: 4, h: 4 };
      }
    }
    const sigBeforeApproach = computeChunkSignature(hwyTiles, 2, 2);
    // Edit approach road at x = 28 (2 tiles West of interchange origin 30, 4 tiles West of chunk (2,2) x0 = 32!)
    hwyTiles[39][28].structure = 'road';
    hwyTiles[39][28].roadStyle = 'highway_elevated';
    hwyTiles[39][28].elevatedDeck = { kind: 'highway', roadDir: 2 };
    const sigAfterApproach = computeChunkSignature(hwyTiles, 2, 2);
    expect(sigAfterApproach).not.toBe(sigBeforeApproach);
  });
});
