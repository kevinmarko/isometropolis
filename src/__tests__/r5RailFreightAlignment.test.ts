import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { Frame, hash01, localSides, type Lot } from '../render3d/buildings/kit.ts';
import { LANDMARK_BUILDERS } from '../render3d/buildings/landmarks.ts';
import { buildCrossDock, buildGoodsShed } from '../render3d/buildings/logisticsVariants.ts';
import type { ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { CHUNK, tileBaseY } from '../render3d/coords3d.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import { makeBatches } from '../render3d/renderer3d.ts';
import {
  RAIL_GAUGE_HALF,
  RAIL_SURFACE_HEAD_Y,
  RAIL_TRACK_OFFSET,
  collectLotRailSockets,
  isRailConnectTile,
  railSocketTrackCenters,
  toLocalSocket,
} from '../render3d/roads/railGeom.ts';
import { buildRoadSpline, computeRoadTileTopology } from '../render3d/roads/splines.ts';
import { emitRailTrackTile, emitTunnelPortalTile } from '../render3d/roads/tunnelsRail.ts';
import { evaluateCitySystems, isRailTile } from '../sim/citySystems.ts';
import { getFixedMultiTileDims } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { findRailRoute } from '../sim/railRouting.ts';
import { evaluateSpatialSupplyChain } from '../sim/supplyChain.ts';
import { MAP_SIZE, type EraId, type StructureType, type Tile, type ToolId } from '../types.ts';
import { HudView, canRotateTool } from '../ui/hud.ts';
import { resetTile } from './helpers/render3dProbe.ts';
import { isSmokeEmis } from '../render3d/smoke.ts';

function createCleanWorld(): WorldState {
  const w = new WorldState('living_pantheon', 4242, false, { rivals: false });
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      resetTile(t);
      t.terrain = 'grass';
      t.elevation = 1;
      t.moisture = 35;
      t.fertility = 50;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = 1;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      t.hasRailCrossing = false;
      t.hasOverpass = false;
      t.roadStyle = undefined;
      t.roadDir = undefined;
      t.diagEdges = undefined;
      t.waterPipe = undefined;
      t.buildingRot = undefined;
    }
  }
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  w.infiniteMana = true;
  w.markAllRenderDirty();
  return w;
}

function makeGrid(n = 32): Tile[][] {
  return Array.from({ length: n }, (_, y) =>
    Array.from({ length: n }, (_, x) => {
      const t = {
        x,
        y,
        terrain: 'grass',
        elevation: 1,
        moisture: 35,
        fertility: 50,
        resourceNode: 'none',
        resourceAmount: 0,
        ownerCivId: 1,
        zone: 'none',
        zoneDensity: 1,
        structure: 'none',
        structureEra: 3,
        level: 1,
        hp: 100,
        maxHp: 100,
        buildProgress: 100,
        blessedTimer: 0,
        plagueTimer: 0,
        onFire: 0,
        lavaAge: 0,
        variant: 0,
        multiTileOrigin: null,
      } as Tile;
      return t;
    })
  );
}

function setStructure(tiles: Tile[][], x: number, y: number, structure: StructureType): Tile {
  const t = tiles[y][x];
  t.structure = structure;
  t.buildProgress = 100;
  return t;
}

function placeBuilding(
  world: WorldState,
  ox: number,
  oy: number,
  st: StructureType,
  rot?: 0 | 1 | 2 | 3,
  era: EraId = 3
): void {
  const dims = getFixedMultiTileDims(st, rot) ?? { w: 1, h: 1 };
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const cell = world.tiles[oy + dy][ox + dx];
      cell.structure = st;
      cell.ownerCivId = 1;
      cell.buildProgress = 100;
      cell.structureEra = era;
      cell.level = 1;
      cell.multiTileOrigin = { x: ox, y: oy };
      cell.multiTileSize = { w: dims.w, h: dims.h };
      cell.buildingRot = rot;
    }
  }
}

function makeChunkCtx(world: WorldState, mesh: TerrainMeshCache, cx: number, cy: number): ChunkBuildContext {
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

function collectBoundaryRailPositions(
  batch: GeoBatch,
  boundaryVal: number,
  axis: 'x' | 'z',
  yTarget: number,
  tol = 2e-3
): number[] {
  const coords: number[] = [];
  for (let i = 0; i < batch.pos.length; i += 3) {
    const px = batch.pos[i];
    const py = batch.pos[i + 1];
    const pz = batch.pos[i + 2];
    const bVal = axis === 'x' ? px : pz;
    const perpVal = axis === 'x' ? pz : px;
    if (Math.abs(bVal - boundaryVal) < tol && Math.abs(py - yTarget) < tol) {
      coords.push(perpVal);
    }
  }
  return coords;
}

describe('R5 Milestone M4: Parallel Rail Suppression, Portals, Freight Alignment & Cargo Seaport', () => {
  it('F12: suppresses lateral rungs across 2-, 3-, and 4-track parallel E-W & N-S ground corridors and 45° diagonals', () => {
    // 2-, 3-, and 4-track parallel E-W corridors
    for (const tracks of [2, 3, 4]) {
      const tiles = makeGrid(24);
      for (let y = 8; y < 8 + tracks; y++) {
        for (let x = 4; x <= 14; x++) {
          setStructure(tiles, x, y, 'rail_track');
        }
      }
      for (let y = 8; y < 8 + tracks; y++) {
        for (let x = 4; x <= 14; x++) {
          const topo = computeRoadTileTopology(tiles, x, y);
          const expectedMask = x === 4 ? 2 : x === 14 ? 8 : 10;
          expect(topo.railMask, `${tracks}-track EW at (${x},${y})`).toBe(expectedMask);
        }
      }
    }

    // 3-track parallel N-S corridor
    {
      const tiles = makeGrid(24);
      for (let x = 10; x <= 12; x++) {
        for (let y = 4; y <= 14; y++) {
          setStructure(tiles, x, y, 'rail_track');
        }
      }
      for (let x = 10; x <= 12; x++) {
        for (let y = 4; y <= 14; y++) {
          const topo = computeRoadTileTopology(tiles, x, y);
          const expectedMask = y === 4 ? 4 : y === 14 ? 1 : 5;
          expect(topo.railMask, `3-track NS at (${x},${y})`).toBe(expectedMask);
        }
      }
    }

    // 45° parallel diagonal corridors (T2-031): diagMask kept, railMask === 0
    {
      const tiles = makeGrid(24);
      for (let i = 0; i <= 7; i++) {
        const tA = setStructure(tiles, 6 + i, 6 + i, 'rail_track');
        tA.diagEdges = (i > 0 ? 8 : 0) | (i < 7 ? 2 : 0);
        const tB = setStructure(tiles, 6 + i, 7 + i, 'rail_track');
        tB.diagEdges = (i > 0 ? 8 : 0) | (i < 7 ? 2 : 0);
      }
      for (let i = 1; i < 7; i++) {
        const topoA = computeRoadTileTopology(tiles, 6 + i, 6 + i);
        const topoB = computeRoadTileTopology(tiles, 6 + i, 7 + i);
        expect(topoA.railMask).toBe(0);
        expect(topoB.railMask).toBe(0);
        expect(topoA.diagMask).toBe(10);
        expect(topoB.diagMask).toBe(10);
      }
    }
  });

  it('F12: preserves T-junctions, L-bends, crossings, S-jogs, terminal arms, 1-tile stubs, and overpass+crossing splines', () => {
    const tiles = makeGrid(32);

    // T-junction: E-W (4..12, 8) + N-S (8, 8..13)
    for (let x = 4; x <= 12; x++) setStructure(tiles, x, 8, 'rail_track');
    for (let y = 8; y <= 13; y++) setStructure(tiles, 8, y, 'rail_track');
    expect(computeRoadTileTopology(tiles, 8, 8).railMask & (2 | 8 | 4)).toBe(2 | 8 | 4);

    // L-bend: (4, 16)-(7, 16) turning South to (7, 19)
    for (let x = 4; x <= 7; x++) setStructure(tiles, x, 16, 'rail_track');
    for (let y = 17; y <= 19; y++) setStructure(tiles, 7, y, 'rail_track');
    expect(computeRoadTileTopology(tiles, 7, 16).railMask).toBe(8 | 4);

    // 4-way crossing across a 2-track parallel E-W corridor
    for (let x = 16; x <= 26; x++) {
      setStructure(tiles, x, 8, 'rail_track');
      setStructure(tiles, x, 9, 'rail_track');
    }
    for (let y = 5; y <= 12; y++) setStructure(tiles, 21, y, 'rail_track');
    expect(computeRoadTileTopology(tiles, 21, 8).railMask).toBe(15);
    expect(computeRoadTileTopology(tiles, 21, 9).railMask).toBe(15);

    // 1-tile stub
    setStructure(tiles, 28, 28, 'rail_track');
    const stubTopo = computeRoadTileTopology(tiles, 28, 28);
    expect(stubTopo.railMask).toBe(0);
    expect(stubTopo.diagMask).toBe(0);

    // Wye anti-triangle: straight E-W (4..10, 24) + through-diagonal (6,25) with diagEdges=5
    for (let x = 4; x <= 10; x++) setStructure(tiles, x, 24, 'rail_track');
    const diagWye = setStructure(tiles, 6, 25, 'rail_track');
    diagWye.diagEdges = 5;
    const sw = setStructure(tiles, 5, 26, 'rail_track');
    sw.diagEdges = 1;
    const ne = setStructure(tiles, 7, 24, 'rail_track');
    ne.diagEdges = 4;
    expect(computeRoadTileTopology(tiles, 6, 24).railMask & 4).toBe(0);

    // Overpass + ground rail crossing uses railMask when rail: true
    const crossWorld = createCleanWorld();
    for (let x = 18; x <= 22; x++) {
      crossWorld.tiles[20][x].structure = 'rail_track';
    }
    for (let y = 18; y <= 22; y++) {
      if (y === 20) continue;
      crossWorld.tiles[y][20].structure = 'road';
      crossWorld.tiles[y][20].roadStyle = 'highway';
    }
    const ov = crossWorld.tiles[20][20];
    ov.structure = 'road';
    ov.roadStyle = 'highway';
    ov.hasOverpass = true;
    ov.hasRailCrossing = true;
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(crossWorld.tiles, crossWorld.renderDirtyVersion);
    const sp = buildRoadSpline(crossWorld.tiles, mesh, 20, 20, { samplesPerTile: 5, layer: 'surface', rail: true });
    expect(sp.arms.map((a) => a.dir).sort()).toEqual(['E', 'W']);
  });

  it('F12: adjacent parallel rail tunnel portals with distinct groupIds emit flush headwalls, zero coping overlap, and zero cross-boundary wingwalls', () => {
    for (const outDir of [0, 2, 4, 6] as const) {
      const world = createCleanWorld();
      const mesh = new TerrainMeshCache();
      // Place two adjacent co-facing portals at (20,20) and lateral neighbor
      const lat = outDir === 0 || outDir === 4 ? [1, 0] : [0, 1];
      const fwd = outDir === 0 ? [0, -1] : outDir === 2 ? [1, 0] : outDir === 4 ? [0, 1] : [-1, 0];

      for (let i = 0; i < 2; i++) {
        const px = 20 + lat[0] * i;
        const pz = 20 + lat[1] * i;
        const portal = world.tiles[pz][px];
        portal.structure = 'rail_track';
        portal.isTunnel = true;
        portal.elevation = 2;
        portal.tunnelTube = {
          groupId: 100 + i,
          kind: 'rail',
          axis: outDir === 0 || outDir === 4 ? 'NS' : 'EW',
          isPortal: true,
          portalDir: outDir,
          ownerCivId: 1,
        };
        // Interior behind portal
        const bx = px - fwd[0];
        const bz = pz - fwd[1];
        const back = world.tiles[bz][bx];
        back.structure = 'rail_track';
        back.isTunnel = true;
        back.elevation = 3;
        back.tunnelTube = {
          groupId: 100 + i,
          kind: 'rail',
          axis: portal.tunnelTube.axis,
          isPortal: false,
          ownerCivId: 1,
        };
        // Open rail outside portal
        const ox = px + fwd[0];
        const oz = pz + fwd[1];
        world.tiles[oz][ox].structure = 'rail_track';
        world.tiles[oz][ox].elevation = 1;
      }
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

      const ctxA = makeChunkCtx(world, mesh, 1, 1);
      emitTunnelPortalTile(ctxA, 20, 20, world.tiles[20][20]);
      const ctxB = makeChunkCtx(world, mesh, 1, 1);
      emitTunnelPortalTile(ctxB, 20 + lat[0], 20 + lat[1], world.tiles[20 + lat[1]][20 + lat[0]]);

      // Shared boundary between tile 20 and tile 21 is 21.0 along the lateral axis
      const seam = 21.0;
      const latIdx = lat[0] !== 0 ? 0 : 2;
      const fwdIdx = lat[0] !== 0 ? 2 : 0;

      // Neither portal's approach wingwalls/coping should cross more than half the single seam pilaster (0.05) into neighbor
      for (const [label, pos] of [
        ['portalA', ctxA.batches.solid.pos],
        ['portalB', ctxB.batches.solid.pos],
      ] as const) {
        for (let i = 0; i < pos.length; i += 3) {
          const latCoord = pos[i + latIdx];
          const fwdCoord = pos[i + fwdIdx];
          // In front of the headwall (approach area), no flared wingwall may protrude across seam
          const isApproach =
            (outDir === 4 && fwdCoord > 20.45) ||
            (outDir === 0 && fwdCoord < 20.55) ||
            (outDir === 2 && fwdCoord > 20.45) ||
            (outDir === 6 && fwdCoord < 20.55);
          if (isApproach) {
            if (label === 'portalA') {
              expect(latCoord, `dir=${outDir} ${label} approach stays <= seam+0.05`).toBeLessThanOrEqual(seam + 0.051);
            } else {
              expect(latCoord, `dir=${outDir} ${label} approach stays >= seam-0.01`).toBeGreaterThanOrEqual(seam - 0.01);
            }
          }
        }
      }
    }
  });

  it('F13: railGeom sockets & freight_depot/goods_shed/cross_dock sidings align flush with rail_track across all 4 rotations', () => {
    expect(RAIL_SURFACE_HEAD_Y).toBeCloseTo(0.062, 5);
    expect(railSocketTrackCenters(0)).toEqual([0]);
    expect(railSocketTrackCenters(1)).toEqual([-RAIL_TRACK_OFFSET, RAIL_TRACK_OFFSET]);

    const world = createCleanWorld();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    for (const rot of [0, 1, 2, 3] as const) {
      // Clear chunk (1,1) area around (20,20)
      for (let y = 16; y <= 26; y++) {
        for (let x = 16; x <= 26; x++) {
          resetTile(world.tiles[y][x]);
          world.tiles[y][x].ownerCivId = 1;
          world.tiles[y][x].elevation = 1;
        }
      }

      const ox = 20;
      const oy = 20;
      placeBuilding(world, ox, oy, 'freight_depot', rot, 3);
      const dims = getFixedMultiTileDims('freight_depot', rot)!;
      // Attach rail_track on East short/long edge (ox + dims.w, oy)
      const rx = ox + dims.w;
      const ry = oy;
      world.tiles[ry][rx].structure = 'rail_track';
      world.tiles[ry][rx + 1].structure = 'rail_track';

      const sockets = collectLotRailSockets(world.tiles, ox, oy, dims.w, dims.h);
      expect(sockets.length).toBe(1);
      expect(sockets[0].factor).toBe(0);
      expect(sockets[0].wx).toBeCloseTo(ox + dims.w, 6);
      expect(sockets[0].wz).toBeCloseTo(oy + 0.5, 6);
      const dummyBatches = makeBatches();
      const testFrame = new Frame(
        { s: dummyBatches.solid, e: dummyBatches.emissive, g: dummyBatches.glass, m: dummyBatches.metal },
        ox + dims.w / 2,
        oy + dims.h / 2,
        0,
        rot
      );
      const locSock = toLocalSocket(sockets[0], testFrame.cx, testFrame.cz, testFrame.Ux, testFrame.Uz, testFrame.Vx, testFrame.Vz);
      expect(Math.hypot(locSock.ou, locSock.ov)).toBeCloseTo(1, 6);

      const bCtx = makeChunkCtx(world, mesh, 1, 1);
      buildBuildingsChunk(bCtx);
      const rCtx = makeChunkCtx(world, mesh, 1, 1);
      emitRailTrackTile(rCtx, rx, ry, world.tiles[ry][rx]);

      const expectedY = tileBaseY(world.tiles[oy][ox]) + RAIL_SURFACE_HEAD_Y;
      const bRails = collectBoundaryRailPositions(bCtx.batches.metal, ox + dims.w, 'x', expectedY, 3e-3);
      // rail_track's gauntlet taper approaches the boundary at ~14°, shifting outer rail corner along x by ~0.014
      const rRails = collectBoundaryRailPositions(rCtx.batches.metal, ox + dims.w, 'x', expectedY, 0.02);

      expect(bRails.length, `freight_depot rot=${rot} emits boundary rail vertices at y=${expectedY}`).toBeGreaterThan(0);
      expect(rRails.length, `rail_track rot=${rot} emits boundary rail vertices at y=${expectedY}`).toBeGreaterThan(0);

      // Both must have vertices centered at ry + 0.5 ± RAIL_GAUGE_HALF (±0.058)
      const minB = Math.min(...bRails);
      const maxB = Math.max(...bRails);
      const minR = Math.min(...rRails);
      const maxR = Math.max(...rRails);
      expect(minB).toBeCloseTo(ry + 0.5 - RAIL_GAUGE_HALF - 0.009, 2);
      expect(maxB).toBeCloseTo(ry + 0.5 + RAIL_GAUGE_HALF + 0.009, 2);
      expect(Math.abs(minB - minR)).toBeLessThan(0.015);
      expect(Math.abs(maxB - maxR)).toBeLessThan(0.015);
    }

    // Verify goods_shed and cross_dock emit finite railhead geometry flush to end/side sockets
    for (const builder of [buildGoodsShed, buildCrossDock]) {
      for (const rot of [0, 1, 2, 3] as const) {
        const tiles = makeGrid(16);
        const dims = getFixedMultiTileDims('freight_depot', rot)!;
        const tx = 6, ty = 6;
        for (let dy = 0; dy < dims.h; dy++) {
          for (let dx = 0; dx < dims.w; dx++) {
            setStructure(tiles, tx + dx, ty + dy, 'freight_depot');
          }
        }
        setStructure(tiles, tx + dims.w, ty, 'rail_track');
        const b = {
          s: new GeoBatch().enableLod(),
          e: new GeoBatch().enableLod(),
          g: new GeoBatch().enableLod(),
          m: new GeoBatch().enableLod(),
        };
        const f = new Frame(b, tx + dims.w / 2, ty + dims.h / 2, 0, rot);
        const railWorld = [false, true, false, false];
        const none = [false, false, false, false];
        const lot: Lot = {
          t: tiles[ty][tx],
          st: 'freight_depot',
          tx,
          ty,
          w: dims.w,
          h: dims.h,
          y0: 0,
          f,
          hu: f.odd ? dims.h / 2 : dims.w / 2,
          hv: f.odd ? dims.w / 2 : dims.h / 2,
          style: 'brick',
          theme: 'auto_era',
          level: 1,
          density: 2,
          era: builder === buildGoodsShed ? 2 : 4,
          r: (s) => hash01(tx, ty, s),
          tiles,
          state: undefined as never,
          waterSides: localSides(none, rot),
          waterWorld: none,
          railSides: localSides(railWorld, rot),
          railWorld,
          lit: 0.7,
          abandoned: false,
          damaged: false,
          scorched: false,
          civCol: rgb('#3b82f6'),
          season: 'Summer',
        };
        builder(lot);
        const pts = collectBoundaryRailPositions(b.m, tx + dims.w, 'x', RAIL_SURFACE_HEAD_Y, 3e-3);
        expect(pts.length, `${builder.name} rot=${rot} connects flush to East rail socket`).toBeGreaterThan(0);
      }
    }
  });

  it('F14: cargo_seaport connects into 3D rail sockets across rotations and participates in citySystems, railRouting, and supplyChain', () => {
    expect(isRailConnectTile({ structure: 'cargo_seaport' } as Tile)).toBe(true);
    expect(isRailTile({ structure: 'cargo_seaport', buildProgress: 100 } as Tile)).toBe(true);

    const world = createCleanWorld();
    // Place coast on y=22, cargo_seaport 2x2 at (20,20), rail line from freight_depot at (14,21) -> (19,21)
    for (let x = 10; x <= 30; x++) {
      for (let y = 22; y <= 26; y++) {
        world.tiles[y][x].elevation = 0;
        world.tiles[y][x].terrain = 'water';
      }
    }
    placeBuilding(world, 20, 20, 'cargo_seaport', 0, 3);
    placeBuilding(world, 13, 20, 'freight_depot', 0, 3);
    world.tiles[20][15].structure = 'rail_track';
    world.tiles[20][15].ownerCivId = 1;
    world.tiles[20][15].buildProgress = 100;
    for (let x = 15; x <= 19; x++) {
      world.tiles[21][x].structure = 'rail_track';
      world.tiles[21][x].ownerCivId = 1;
      world.tiles[21][x].buildProgress = 100;
    }
    // Also place a factory feeding the freight_depot
    placeBuilding(world, 13, 19, 'factory', 0, 3);
    world.tiles[19][14].structure = 'road';
    world.tiles[19][14].roadStyle = 'cobble';
    world.tiles[20][12].structure = 'road';
    world.tiles[20][12].roadStyle = 'cobble';
    world.tiles[19][12].structure = 'road';
    world.tiles[19][12].roadStyle = 'cobble';
    world.tiles[19][13].structure = 'factory';
    world.tiles[18][13].structure = 'road';
    world.tiles[18][13].roadStyle = 'cobble';
    world.tiles[18][12].structure = 'road';
    world.tiles[18][12].roadStyle = 'cobble';

    // Adjacent rail_track at (19,21) must keep its East arm into cargo_seaport (20,21)
    const adjTopo = computeRoadTileTopology(world.tiles, 19, 21);
    expect(adjTopo.railMask & 2).toBe(2);

    // 3D buildBuildingsChunk emits railhead vertices flush at x=20, z=21.5 on cargo_seaport
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const bCtx = makeChunkCtx(world, mesh, 1, 1);
    buildBuildingsChunk(bCtx);
    const expectedY = tileBaseY(world.tiles[20][20]) + RAIL_SURFACE_HEAD_Y;
    const portRails = collectBoundaryRailPositions(bCtx.batches.metal, 20, 'x', expectedY, 3e-3);
    expect(portRails.length).toBeGreaterThan(0);

    // Sim: evaluateCitySystems marks cargo_seaport roadConnected even without adjacent road, and railRouting routes to port
    const reports = evaluateCitySystems(world);
    expect(world.tiles[20][20].roadConnected).toBe(true);
    expect(reports.get(1)).toBeDefined();

    const route = findRailRoute(
      world.tiles,
      { x: 14, y: 20 },
      { x: 20, y: 20 },
      { passable: (x, y) => isRailTile(world.tiles[y]?.[x]) }
    );
    expect(route).not.toBeNull();
    expect(route!.path[route!.path.length - 1]).toEqual({ x: 20, y: 20 });

    // Supply chain: cargo_seaport (Stage 1) -> rail_track -> freight_depot (Stage 2 rail terminal) -> road -> factory
    const sc = evaluateSpatialSupplyChain(world, world.getChosenCiv());
    expect(sc.extractorCount).toBeGreaterThanOrEqual(1);
    expect(sc.processorCount).toBeGreaterThanOrEqual(1);
    expect(sc.rawToFactoryReachPct).toBe(100);
  });

  it('F13 HUD: #btn-rotate-building markup exists outside #build-toolbar and HudView.syncToolRotation syncs angle & visibility', async () => {
    const fsMod = (await import('node:fs' as string)) as {
      readFileSync(filePath: string, encoding: string): string;
    };
    const repoRoot = decodeURIComponent(new URL('../../', import.meta.url).pathname);
    const html = fsMod.readFileSync(`${repoRoot}index.html`, 'utf8');
    const toolbarStart = html.indexOf('<div id="build-toolbar"');
    const asideEnd = html.indexOf('</aside>', toolbarStart);
    const toolbarHtml = html.slice(toolbarStart, asideEnd);

    const css = fsMod.readFileSync(`${repoRoot}src/style.css`, 'utf8');

    expect(html).toContain('id="btn-rotate-building"');
    expect(html).toContain('data-action="rotate-building"');
    expect(toolbarHtml).not.toContain('btn-rotate-building');

    // Major Finding 1 regression: #active-tool-banner & #btn-rotate-building must stack above #city-canvas (z-index: 1)
    const canvasRule = css.match(/#city-canvas\s*\{[^}]*\}/)?.[0] ?? '';
    const canvasZ = Number(canvasRule.match(/z-index:\s*(\d+)/)?.[1] ?? 0);
    expect(canvasZ).toBe(1);
    const bannerTag = html.match(/<div[^>]*id="active-tool-banner"[^>]*>/)?.[0] ?? '';
    const bannerZ = Number(bannerTag.match(/z-index:\s*(\d+)/)?.[1] ?? 0);
    expect(bannerZ).toBeGreaterThan(canvasZ);
    const btnTag = html.match(/<button[\s\S]*?id="btn-rotate-building"[\s\S]*?>/)?.[0] ?? '';
    const btnZ = Number(btnTag.match(/z-index:\s*(\d+)/)?.[1] ?? 0);
    expect(btnZ).toBeGreaterThan(canvasZ);
    expect(btnTag).toContain('pointer-events: auto');

    expect(canRotateTool('civ_freight_depot')).toBe(true);
    expect(canRotateTool('civ_cargo_seaport')).toBe(true);
    expect(canRotateTool('civ_interchange_t')).toBe(true);
    expect(canRotateTool('civ_road')).toBe(false);
    expect(canRotateTool('inspect')).toBe(false);

    // Minimal DOM stub to test HudView.syncToolRotation directly
    const rotateBtn = {
      id: 'btn-rotate-building',
      hidden: true,
      textContent: '',
      title: '',
      dataset: {} as Record<string, string>,
      addEventListener: () => {},
    };
    const origDoc = globalThis.document;
    const origWin = globalThis.window;
    const stubEl = () => ({
      hidden: false,
      textContent: '',
      innerHTML: '',
      value: '',
      title: '',
      checked: false,
      style: { setProperty: () => {} },
      dataset: {},
      setAttribute: () => {},
      addEventListener: () => {},
      querySelector: () => null,
      querySelectorAll: () => [],
    });
    (globalThis as Record<string, unknown>).document = {
      getElementById: (id: string) => (id === 'btn-rotate-building' ? rotateBtn : stubEl()),
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    (globalThis as Record<string, unknown>).window = { addEventListener: () => {} };
    try {
      const hud = new HudView();
      hud.syncToolRotation(2, 'civ_freight_depot' as ToolId);
      expect(rotateBtn.hidden).toBe(false);
      expect(rotateBtn.textContent).toContain('180°');
      expect(rotateBtn.dataset.rot).toBe('2');

      hud.syncToolRotation(1, 'civ_road' as ToolId);
      expect(rotateBtn.hidden).toBe(true);
    } finally {
      (globalThis as Record<string, unknown>).document = origDoc;
      (globalThis as Record<string, unknown>).window = origWin;
    }
  });

  it('M4 R2 regressions: twin rail portals align to ±0.50, and multi-side/rear freight & seaport sockets have zero boundary gaps, overhang, wall crossings, or z-fighting', () => {
    // 1. Twin rail tunnel portals (isTwin = true, kind = 'rail') align bore rail centers within < 1e-4 of ±0.50
    for (const outDir of [0, 2, 4, 6] as const) {
      const world = createCleanWorld();
      const mesh = new TerrainMeshCache();
      const lat = outDir === 0 || outDir === 4 ? [1, 0] : [0, 1];
      const fwd = outDir === 0 ? [0, -1] : outDir === 2 ? [1, 0] : outDir === 4 ? [0, 1] : [-1, 0];

      for (let i = 0; i < 2; i++) {
        const px = 20 + lat[0] * i;
        const pz = 20 + lat[1] * i;
        const portal = world.tiles[pz][px];
        portal.structure = 'rail_track';
        portal.isTunnel = true;
        portal.elevation = 2;
        portal.tunnelTube = {
          groupId: 777,
          kind: 'rail',
          axis: outDir === 0 || outDir === 4 ? 'NS' : 'EW',
          isPortal: true,
          portalDir: outDir,
          ownerCivId: 1,
        };
        const back = world.tiles[pz - fwd[1]][px - fwd[0]];
        back.structure = 'rail_track';
        back.isTunnel = true;
        back.elevation = 3;
        back.tunnelTube = { groupId: 777, kind: 'rail', axis: portal.tunnelTube.axis, isPortal: false, ownerCivId: 1 };
        for (let step = 1; step <= 3; step++) {
          const open = world.tiles[pz + fwd[1] * step][px + fwd[0] * step];
          open.structure = 'rail_track';
          open.elevation = 1;
        }
      }
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
      const pCtx = makeChunkCtx(world, mesh, 1, 1);
      emitTunnelPortalTile(pCtx, 20, 20, world.tiles[20][20]);
      const rCtx0 = makeChunkCtx(world, mesh, 1, 1);
      emitRailTrackTile(rCtx0, 20 + fwd[0], 20 + fwd[1], world.tiles[20 + fwd[1]][20 + fwd[0]]);
      const rCtx1 = makeChunkCtx(world, mesh, 1, 1);
      emitRailTrackTile(rCtx1, 20 + lat[0] + fwd[0], 20 + lat[1] + fwd[1], world.tiles[20 + lat[1] + fwd[1]][20 + lat[0] + fwd[0]]);

      const fwdAxis: 'x' | 'z' = fwd[0] !== 0 ? 'x' : 'z';
      const boundaryCoord = fwd[0] > 0 || fwd[1] > 0 ? 21.0 : 20.0;
      const railLatCoords = collectBoundaryRailPositions(pCtx.batches.metal, boundaryCoord, fwdAxis, 0, 10);
      const bore0Coords = railLatCoords.filter((c) => Math.abs(c - 20.5) < 0.15);
      const bore1Coords = railLatCoords.filter((c) => Math.abs(c - 21.5) < 0.15);
      const open0Coords = collectBoundaryRailPositions(rCtx0.batches.metal, boundaryCoord, fwdAxis, 0, 10);
      const open1Coords = collectBoundaryRailPositions(rCtx1.batches.metal, boundaryCoord, fwdAxis, 0, 10);
      expect(bore0Coords.length, `outDir=${outDir} twin bore0 rail verts`).toBeGreaterThan(0);
      expect(bore1Coords.length, `outDir=${outDir} twin bore1 rail verts`).toBeGreaterThan(0);
      const bore0Mid = (Math.min(...bore0Coords) + Math.max(...bore0Coords)) * 0.5;
      const bore1Mid = (Math.min(...bore1Coords) + Math.max(...bore1Coords)) * 0.5;
      const open0Mid = (Math.min(...open0Coords) + Math.max(...open0Coords)) * 0.5;
      const open1Mid = (Math.min(...open1Coords) + Math.max(...open1Coords)) * 0.5;
      expect(Math.abs(bore0Mid - 20.5), `outDir=${outDir} bore0 center`).toBeLessThan(1e-4);
      expect(Math.abs(bore1Mid - 21.5), `outDir=${outDir} bore1 center`).toBeLessThan(1e-4);
      expect(Math.abs(bore0Mid - open0Mid), `outDir=${outDir} bore0 vs open0`).toBeLessThan(1e-4);
      expect(Math.abs(bore1Mid - open1Mid), `outDir=${outDir} bore1 vs open1`).toBeLessThan(1e-4);
    }

    const mkLotAndBatches = (
      tiles: Tile[][],
      st: StructureType,
      tx: number,
      ty: number,
      w: number,
      h: number,
      rot: 0 | 1 | 2 | 3,
      era: number,
      userRotated = true
    ) => {
      const b = {
        s: new GeoBatch().enableLod(),
        e: new GeoBatch().enableLod(),
        g: new GeoBatch().enableLod(),
        m: new GeoBatch().enableLod(),
      };
      const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
      const none = [false, false, false, false];
      const railWorld = [
        Array.from({ length: w }, (_, dx) => isRailConnectTile(tiles[ty + h]?.[tx + dx])).some(Boolean),
        Array.from({ length: h }, (_, dy) => isRailConnectTile(tiles[ty + dy]?.[tx + w])).some(Boolean),
        Array.from({ length: w }, (_, dx) => isRailConnectTile(tiles[ty - 1]?.[tx + dx])).some(Boolean),
        Array.from({ length: h }, (_, dy) => isRailConnectTile(tiles[ty + dy]?.[tx - 1])).some(Boolean),
      ];
      const lot: Lot = {
        t: tiles[ty][tx],
        st,
        tx,
        ty,
        w,
        h,
        y0: 0,
        f,
        hu: f.odd ? h / 2 : w / 2,
        hv: f.odd ? w / 2 : h / 2,
        style: 'brick',
        theme: 'auto_era',
        level: 2,
        density: 2,
        era,
        r: (s) => hash01(tx, ty, s),
        tiles,
        state: undefined as never,
        waterSides: localSides(none, rot),
        waterWorld: none,
        railSides: localSides(railWorld, rot),
        railWorld,
        userRotated,
        lit: 0.7,
        abandoned: false,
        damaged: false,
        scorched: false,
        civCol: rgb('#3b82f6'),
        season: 'Summer',
      };
      return { b, f, lot };
    };

    const toLocal = (f: Frame, wx: number, wz: number): [number, number] => {
      const dx = wx - f.cx;
      const dz = wz - f.cz;
      return [dx * f.Ux + dz * f.Uz, dx * f.Vx + dz * f.Vz];
    };

    // Count metal railhead vertices falling strictly inside an axis-aligned local (u,v) box
    const countRailVertsInLocalBox = (
      batch: GeoBatch,
      f: Frame,
      u0: number,
      v0: number,
      u1: number,
      v1: number
    ): number => {
      let hits = 0;
      for (let i = 0; i < batch.pos.length; i += 3) {
        const y = batch.pos[i + 1];
        if (Math.abs(y - RAIL_SURFACE_HEAD_Y) > 0.02) continue;
        const [u, v] = toLocal(f, batch.pos[i], batch.pos[i + 2]);
        if (u > u0 && u < u1 && v > v0 && v < v1) hits++;
      }
      return hits;
    };

    // Coplanar check helper (matches commerceLogisticsVariety.test.ts)
    const countCoplanarPairs = (bats: GeoBatch[]): number => {
      type P2 = [number, number];
      const clip = (poly: P2[], a: P2, b: P2): P2[] => {
        if (poly.length === 0) return [];
        const ex = b[0] - a[0], ey = b[1] - a[1];
        const ins = (p: P2): number => ex * (p[1] - a[1]) - ey * (p[0] - a[0]);
        const out: P2[] = [];
        for (let i = 0; i < poly.length; i++) {
          const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
          const dc = ins(cur), dp = ins(prev);
          if (dc >= 0) {
            if (dp < 0) { const t = dp / (dp - dc); out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]); }
            out.push(cur);
          } else if (dp >= 0) { const t = dp / (dp - dc); out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]); }
        }
        return out;
      };
      const overlap = (p: P2[], q: P2[]): number => {
        const qa = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
        const c = qa >= 0 ? q : [q[0], q[2], q[1]];
        let poly = p;
        for (let i = 0; i < 3; i++) { poly = clip(poly, c[i], c[(i + 1) % 3]); if (poly.length < 3) return 0; }
        let a = 0;
        for (let i = 0; i < poly.length; i++) { const r = poly[i], s = poly[(i + 1) % poly.length]; a += r[0] * s[1] - s[0] * r[1]; }
        return Math.abs(a) / 2;
      };
      interface Rec { n: number[]; d: number; v: number[]; c: number[]; bb: number[] }
      const buckets = new Map<string, Rec[]>();
      for (const bat of bats) {
        for (let i = 0; i < bat.pos.length; i += 9) {
          if (isSmokeEmis(bat.emis[i / 3])) continue; // animated smoke puffs never z-fight
          const v = Array.from(bat.pos.subarray(i, i + 9)), n = Array.from(bat.nor.subarray(i, i + 3));
          const d = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
          const rec: Rec = {
            n, d, v,
            c: Array.from(bat.col.subarray(i, i + 3)),
            bb: [
              Math.min(v[0], v[3], v[6]), Math.max(v[0], v[3], v[6]),
              Math.min(v[1], v[4], v[7]), Math.max(v[1], v[4], v[7]),
              Math.min(v[2], v[5], v[8]), Math.max(v[2], v[5], v[8]),
            ],
          };
          const key = `${Math.round(n[0] * 20)}:${Math.round(n[1] * 20)}:${Math.round(n[2] * 20)}:${Math.round(d * 200)}`;
          (buckets.get(key) ?? buckets.set(key, []).get(key)!).push(rec);
        }
      }
      let hits = 0;
      for (const list of buckets.values()) {
        for (let i = 0; i < list.length; i++) {
          const a = list[i];
          const rx = Math.abs(a.n[0]) < 0.8 ? 1 : 0, ry = Math.abs(a.n[0]) < 0.8 ? 0 : 1;
          let ux = ry * a.n[2], uy = -rx * a.n[2], uz = rx * a.n[1] - ry * a.n[0];
          const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
          const vx = a.n[1] * uz - a.n[2] * uy, vy = a.n[2] * ux - a.n[0] * uz, vz = a.n[0] * uy - a.n[1] * ux;
          const pr = (v: number[], k: number): P2 => [v[k] * ux + v[k + 1] * uy + v[k + 2] * uz, v[k] * vx + v[k + 1] * vy + v[k + 2] * vz];
          const pa = [pr(a.v, 0), pr(a.v, 3), pr(a.v, 6)];
          for (let j = i + 1; j < list.length; j++) {
            const q = list[j];
            if (a.bb[1] < q.bb[0] - 1e-4 || q.bb[1] < a.bb[0] - 1e-4 || a.bb[3] < q.bb[2] - 1e-4 || q.bb[3] < a.bb[2] - 1e-4 || a.bb[5] < q.bb[4] - 1e-4 || q.bb[5] < a.bb[4] - 1e-4) continue;
            if (a.n[0] * q.n[0] + a.n[1] * q.n[1] + a.n[2] * q.n[2] <= 0.999 || Math.abs(a.d - q.d) >= 1e-3) continue;
            if (Math.hypot(a.c[0] - q.c[0], a.c[1] - q.c[1], a.c[2] - q.c[2]) <= 0.05) continue;
            if (overlap(pa, [pr(q.v, 0), pr(q.v, 3), pr(q.v, 6)]) > 1e-3) hits++;
          }
        }
      }
      return hits;
    };

    // 2. cargo_seaport rear-row lateral (ks.ov === 0, ks.v < 0) & rear-edge (ks.ov < -0.5) sockets across rot=0..3
    for (const rot of [0, 1, 2, 3] as const) {
      const tiles = makeGrid(16);
      const tx = 6, ty = 6;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) setStructure(tiles, tx + dx, ty + dy, 'cargo_seaport');
      }
      // Attach rear-row lateral & rear-edge rail sockets in local frame
      const { f: probeFrame } = mkLotAndBatches(tiles, 'cargo_seaport', tx, ty, 2, 2, rot, 3, true);
      const localTargets: [number, number][] = [
        [-1.5, -0.5], // -u rear-row lateral
        [1.5, -0.5],  // +u rear-row lateral
        [-0.5, -1.5], // -v rear-edge col0
        [0.5, -1.5],  // -v rear-edge col1
      ];
      for (const [lu, lv] of localTargets) {
        const [wx, , wz] = probeFrame.p(lu, 0, lv);
        setStructure(tiles, Math.floor(wx), Math.floor(wz), 'rail_track');
      }
      const { b, f, lot } = mkLotAndBatches(tiles, 'cargo_seaport', tx, ty, 2, 2, rot, 3, true);
      LANDMARK_BUILDERS.cargo_seaport(lot);

      // Every socket must emit boundary railhead vertices and stay strictly inside [tx, tx+2] x [ty, ty+2]
      const socks = collectLotRailSockets(tiles, tx, ty, 2, 2);
      expect(socks.length).toBe(4);
      for (const sk of socks) {
        const axis: 'x' | 'z' = sk.owx !== 0 ? 'x' : 'z';
        const bVal = axis === 'x' ? sk.wx : sk.wz;
        const perpTarget = axis === 'x' ? sk.wz : sk.wx;
        const pts = collectBoundaryRailPositions(b.m, bVal, axis, RAIL_SURFACE_HEAD_Y, 3e-3).filter(
          (p) => Math.abs(p - perpTarget) < 0.15
        );
        expect(pts.length, `cargo_seaport rot=${rot} side=${sk.worldSide} boundary rail verts`).toBeGreaterThan(0);
      }
      for (const bat of [b.s, b.m, b.s.lodNear, b.m.lodNear].filter(Boolean) as GeoBatch[]) {
        for (let i = 0; i < bat.pos.length; i += 3) {
          // Check all rail/ballast/sleeper vertices on rear & mid yard (excluding +hv berth crane/piling reach)
          const [, lv] = toLocal(f, bat.pos[i], bat.pos[i + 2]);
          if (bat.pos[i + 1] > RAIL_SURFACE_HEAD_Y + 0.015 || lv > 0.55) continue;
          expect(bat.pos[i], `cargo_seaport rot=${rot} x>=tx`).toBeGreaterThanOrEqual(tx - 1e-4);
          expect(bat.pos[i], `cargo_seaport rot=${rot} x<=tx+2`).toBeLessThanOrEqual(tx + 2 + 1e-4);
          expect(bat.pos[i + 2], `cargo_seaport rot=${rot} z>=ty`).toBeGreaterThanOrEqual(ty - 1e-4);
          expect(bat.pos[i + 2], `cargo_seaport rot=${rot} z<=ty+2`).toBeLessThanOrEqual(ty + 2 + 1e-4);
        }
      }
      // Zero railhead crossings inside rear-left customs warehouse or rear-right blue shed
      expect(countRailVertsInLocalBox(b.m, f, -0.71, -0.7, -0.16, -0.16), `seaport rot=${rot} warehouse`).toBe(0);
      expect(countRailVertsInLocalBox(b.m, f, 0.16, -0.7, 0.71, -0.49), `seaport rot=${rot} blue shed`).toBe(0);
    }

    // 3. goods_shed long-side sockets (both_NS / both_EW): zero side-wall/platform crossings and zero coplanar z-fighting
    for (const rot of [0, 1, 2, 3] as const) {
      const tiles = makeGrid(16);
      const dims = getFixedMultiTileDims('freight_depot', rot)!;
      const tx = 6, ty = 6;
      for (let dy = 0; dy < dims.h; dy++) {
        for (let dx = 0; dx < dims.w; dx++) setStructure(tiles, tx + dx, ty + dy, 'freight_depot');
      }
      // Connect rails on BOTH long sides
      if (dims.w > dims.h) {
        setStructure(tiles, tx, ty - 1, 'rail_track');
        setStructure(tiles, tx + 1, ty + dims.h, 'rail_track');
      } else {
        setStructure(tiles, tx - 1, ty, 'rail_track');
        setStructure(tiles, tx + dims.w, ty + 1, 'rail_track');
      }
      const { b, f, lot } = mkLotAndBatches(tiles, 'freight_depot', tx, ty, dims.w, dims.h, rot, 2, true);
      buildGoodsShed(lot);

      const socks = collectLotRailSockets(tiles, tx, ty, dims.w, dims.h);
      expect(socks.length).toBe(2);
      for (const sk of socks) {
        const axis: 'x' | 'z' = sk.owx !== 0 ? 'x' : 'z';
        const bVal = axis === 'x' ? sk.wx : sk.wz;
        const perpTarget = axis === 'x' ? sk.wz : sk.wx;
        const pts = collectBoundaryRailPositions(b.m, bVal, axis, RAIL_SURFACE_HEAD_Y, 3e-3).filter(
          (p) => Math.abs(p - perpTarget) < 0.15
        );
        expect(pts.length, `goods_shed rot=${rot} side=${sk.worldSide} boundary rail verts`).toBeGreaterThan(0);
      }
      // Zero railhead crossings through shortened shed side walls & loading platform (|l| < 0.39, 0.085 < |s| < 0.24)
      const longU = lot.hu >= lot.hv;
      const [u0p, v0p] = longU ? [-0.39, -0.24] : [-0.24, -0.39];
      const [u1p, v1p] = longU ? [0.39, -0.085] : [-0.085, 0.39];
      expect(countRailVertsInLocalBox(b.m, f, u0p, v0p, u1p, v1p), `goods_shed rot=${rot} neg side`).toBe(0);
      const [u0q, v0q] = longU ? [-0.39, 0.085] : [0.085, -0.39];
      const [u1q, v1q] = longU ? [0.39, 0.24] : [0.24, 0.39];
      expect(countRailVertsInLocalBox(b.m, f, u0q, v0q, u1q, v1q), `goods_shed rot=${rot} pos side`).toBe(0);

      // Zero coplanar z-fighting in near and far views
      const nearBats = [b.s, b.e, b.g, b.m, b.s.lodNear, b.e.lodNear, b.g.lodNear, b.m.lodNear].filter(Boolean) as GeoBatch[];
      const farBats = [b.s, b.e, b.g, b.m, b.s.lodFar, b.e.lodFar, b.g.lodFar, b.m.lodFar].filter(Boolean) as GeoBatch[];
      expect(countCoplanarPairs(nearBats), `goods_shed rot=${rot} near coplanar`).toBe(0);
      expect(countCoplanarPairs(farBats), `goods_shed rot=${rot} far coplanar`).toBe(0);
    }

    // 4. cross_dock short-end & opposite-side (both_NS / both_EW) sockets: zero central shed crossings
    for (const rot of [0, 1, 2, 3] as const) {
      const tiles = makeGrid(16);
      const dims = getFixedMultiTileDims('freight_depot', rot)!;
      const tx = 6, ty = 6;
      for (let dy = 0; dy < dims.h; dy++) {
        for (let dx = 0; dx < dims.w; dx++) setStructure(tiles, tx + dx, ty + dy, 'freight_depot');
      }
      if (dims.w > dims.h) {
        setStructure(tiles, tx - 1, ty, 'rail_track');
        setStructure(tiles, tx, ty - 1, 'rail_track');
        setStructure(tiles, tx + 1, ty + dims.h, 'rail_track');
      } else {
        setStructure(tiles, tx, ty - 1, 'rail_track');
        setStructure(tiles, tx - 1, ty, 'rail_track');
        setStructure(tiles, tx + dims.w, ty + 1, 'rail_track');
      }
      const { b, f, lot } = mkLotAndBatches(tiles, 'freight_depot', tx, ty, dims.w, dims.h, rot, 4, true);
      buildCrossDock(lot);

      const socks = collectLotRailSockets(tiles, tx, ty, dims.w, dims.h);
      expect(socks.length).toBe(3);
      for (const sk of socks) {
        const axis: 'x' | 'z' = sk.owx !== 0 ? 'x' : 'z';
        const bVal = axis === 'x' ? sk.wx : sk.wz;
        const perpTarget = axis === 'x' ? sk.wz : sk.wx;
        const pts = collectBoundaryRailPositions(b.m, bVal, axis, RAIL_SURFACE_HEAD_Y, 3e-3).filter(
          (p) => Math.abs(p - perpTarget) < 0.15
        );
        expect(pts.length, `cross_dock rot=${rot} side=${sk.worldSide} boundary rail verts`).toBeGreaterThan(0);
      }
      // Zero railhead crossings inside central cross-dock shed (|l| < 0.39, |s| < 0.11)
      const longU = lot.hu >= lot.hv;
      const [cu0, cv0] = longU ? [-0.39, -0.11] : [-0.11, -0.39];
      const [cu1, cv1] = longU ? [0.39, 0.11] : [0.11, 0.39];
      expect(countRailVertsInLocalBox(b.m, f, cu0, cv0, cu1, cv1), `cross_dock rot=${rot} central shed`).toBe(0);
    }
  });
});
