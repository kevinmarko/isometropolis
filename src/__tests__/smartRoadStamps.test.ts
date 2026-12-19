import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { TrafficManager } from '../render3d/dynamic/traffic.ts';
import { WorldState } from '../sim/engine.ts';
import { getRoadStampDims, isRoadStampTool } from '../sim/roadStamps.ts';
import { runMultiModalTrafficSolver } from '../sim/trafficSolver.ts';
import { buildBlueprintGhostGeometry } from '../render3d/blueprintGhost3d.ts';

function makeFlatStampWorld(): WorldState {
  const w = new WorldState('living_pantheon', 606, false, { rivals: false });
  w.infiniteMana = true;
  const civ = w.getChosenCiv()!;
  civ.era = 3;
  for (let y = 12; y <= 34; y++) {
    for (let x = 12; x <= 34; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = civ.id;
      t.powered = true;
      t.watered = true;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.manualStopKind = undefined;
      t.tramRouteMask = 0;
    }
  }
  return w;
}

function makeBatches(): ChunkBatches {
  return {
    ground: new GeoBatch(),
    solid: new GeoBatch(),
    metal: new GeoBatch(),
    glass: new GeoBatch(),
    emissive: new GeoBatch(),
    water: new GeoBatch(),
  };
}

describe('Smart Road Interchanges & Roundabout Stamps', () => {
  it('supports R rotation dims and atomic Undo for Grand Roundabout, Diamond, Trumpet, and Stack', () => {
    const w = makeFlatStampWorld();
    expect(isRoadStampTool('civ_interchange_stack')).toBe(true);
    expect(getRoadStampDims('civ_interchange_trumpet', 0)).toEqual({ w: 4, h: 3 });
    expect(getRoadStampDims('civ_interchange_trumpet', 1)).toEqual({ w: 3, h: 4 });
    expect(getRoadStampDims('civ_avenue_tram_corridor', 0)).toEqual({ w: 6, h: 1 });
    expect(getRoadStampDims('civ_avenue_tram_corridor', 1)).toEqual({ w: 1, h: 6 });

    // Grand 3x3 Roundabout + atomic Undo
    const rbRes = w.applyToolToTiles('civ_roundabout_grand', [{ x: 16, y: 16 }]);
    expect(rbRes.appliedCount).toBe(9);
    expect(w.tiles[16][16].structure).toBe('roundabout');
    expect(w.tiles[17][17].structure).toBe('pedestrian_street');
    expect(w.tiles[18][18].structure).toBe('roundabout');

    const undoRb = w.undo();
    expect(undoRb.restored).toBe(true);
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        expect(w.tiles[16 + dy][16 + dx].structure).toBe('none');
      }
    }

    // Re-stamp Diamond (3x3), Trumpet rotated 3x4, and Stack (5x5)
    w.activeDecreeRotation = 0;
    const dRes = w.applyToolToTiles('civ_interchange_diamond', [{ x: 16, y: 16 }]);
    expect(dRes.appliedCount).toBe(9);
    expect(w.tiles[16][16].elevatedDeck?.interchangeKind).toBe('diamond');

    w.activeDecreeRotation = 1;
    const tRes = w.applyToolToTiles('civ_interchange_trumpet', [{ x: 20, y: 16 }]);
    expect(tRes.appliedCount).toBe(12);
    expect(w.tiles[16][20].elevatedDeck?.interchangeKind).toBe('trumpet');
    expect(w.tiles[16][20].multiTileSize).toEqual({ w: 3, h: 4 });

    w.activeDecreeRotation = 0;
    const sRes = w.applyToolToTiles('civ_interchange_stack', [{ x: 24, y: 16 }]);
    expect(sRes.appliedCount).toBe(25);
    expect(w.tiles[16][24].elevatedDeck?.interchangeKind).toBe('stack');
    expect(w.tiles[16][24].multiTileSize).toEqual({ w: 5, h: 5 });

    // Stack Undo reverts all 25 tiles atomically
    expect(w.undo().restored).toBe(true);
    for (let dy = 0; dy < 5; dy++) {
      for (let dx = 0; dx < 5; dx++) {
        expect(w.tiles[16 + dy][24 + dx].structure).toBe('none');
      }
    }
  });

  it('places Avenue + Center Tramway via 1-click 6x1 stamp and drag corridor with live tram line', () => {
    const w = makeFlatStampWorld();
    const tramLinesBefore = w.transitLines.filter((l) => l.mode === 'tram').length;

    // 1-click 6x1 stamp
    w.activeDecreeRotation = 0;
    const stampRes = w.applyToolToTiles('civ_avenue_tram_corridor', [{ x: 16, y: 22 }]);
    expect(stampRes.appliedCount).toBe(6);
    expect(w.tiles[22][16].roadStyle).toBe('avenue_4lane');
    expect(w.tiles[22][16].manualStopKind).toBe('tram');
    expect(w.tiles[22][21].manualStopKind).toBe('tram');
    expect(w.tiles[22][18].tramRouteMask).toBeGreaterThan(0);
    const tramLinesAfterStamp = w.transitLines.filter((l) => l.mode === 'tram').length;
    expect(tramLinesAfterStamp).toBeGreaterThan(tramLinesBefore);

    // Drag painting N-S corridor along x=24, y=18..26
    const dragCoords = w.computeDragTiles('civ_avenue_tram_corridor', { x: 24, y: 18 }, { x: 24, y: 26 });
    expect(dragCoords).toHaveLength(9);
    const dragRes = w.applyToolToTiles('civ_avenue_tram_corridor', dragCoords);
    expect(dragRes.appliedCount).toBe(9);
    expect(w.tiles[18][24].roadStyle).toBe('avenue_4lane');
    expect(w.tiles[23][24].manualStopKind).toBe('tram');
    expect(w.tiles[26][24].manualStopKind).toBe('tram');
    expect(w.transitLines.filter((l) => l.mode === 'tram').length).toBeGreaterThan(tramLinesAfterStamp);
  });

  it('builds finite 3D road/interchange/tramway geometry, streams, and ghost overlays', () => {
    const w = makeFlatStampWorld();
    w.activeDecreeRotation = 0;
    w.applyToolToTiles('civ_interchange_diamond', [{ x: 16, y: 16 }]);
    w.applyToolToTiles('civ_interchange_trumpet', [{ x: 20, y: 16 }]);
    w.applyToolToTiles('civ_interchange_stack', [{ x: 25, y: 16 }]);
    w.applyToolToTiles('civ_roundabout_grand', [{ x: 16, y: 22 }]);
    w.applyToolToTiles('civ_avenue_tram_corridor', [{ x: 16, y: 26 }]);

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion + 1);
    const batches = makeBatches();
    const ctx: ChunkBuildContext = {
      state: w,
      tiles: w.tiles,
      mesh,
      x0: CHUNK,
      y0: CHUNK,
      x1: CHUNK * 2,
      y1: CHUNK * 2,
      season: 'Summer',
      batches,
    };
    buildRoadsChunk(ctx);

    expect(batches.ground.pos.length).toBeGreaterThan(200);
    expect(batches.solid.pos.length).toBeGreaterThan(200);
    expect(batches.metal.pos.length).toBeGreaterThan(50);
    for (const arr of [batches.ground.pos, batches.solid.pos, batches.metal.pos]) {
      for (let i = 0; i < arr.length; i++) {
        expect(Number.isFinite(arr[i])).toBe(true);
      }
    }

    // TrafficManager streams + trafficSolver run cleanly without exceptions
    const tm = new TrafficManager();
    const fakeEmitter = {
      emitVehicle: () => {},
      emitLight: () => {},
    } as unknown as Parameters<TrafficManager['update']>[8];
    expect(() => tm.update(w, mesh, 0.25, 10, 0, 22, 20, 35, fakeEmitter)).not.toThrow();
    expect(() => runMultiModalTrafficSolver(w)).not.toThrow();

    // Ghost geometry helper builds non-empty overlay for 5x5 stack footprint
    const ghostGeo = buildBlueprintGhostGeometry(
      {
        tiles: [{ x: 25, y: 16, state: 'ok' }],
        outline: { x: 25, y: 16, w: 5, h: 5 },
      },
      () => 0.1
    );
    expect(ghostGeo.tileCount).toBe(1);
    expect(ghostGeo.fillPositions.length).toBeGreaterThan(0);
    expect(new THREE.Group()).toBeDefined();
  });

  it('refuses partial 1-click tram avenue placement when blocked and orients L-drag segments by leg axis', () => {
    const w = makeFlatStampWorld();
    const blockCoords = Array.from({ length: 6 }, (_, i) => ({ x: 16 + i, y: 20 }));
    w.tiles[20][18].terrain = 'water';
    w.tiles[20][18].elevation = 0;

    // Single-click 6x1 block check should fail cleanly without partial tile mutations
    const singleRes = w.applyToolToTiles('civ_avenue_tram_corridor', blockCoords, { isDrag: false });
    expect(singleRes.appliedCount).toBe(0);
    for (const c of blockCoords) {
      expect(w.tiles[c.y][c.x].structure).toBe('none');
      expect(w.tiles[c.y][c.x].tramRouteMask ?? 0).toBe(0);
    }

    // L-shaped drag sets roadDir = 0 along N-S leg and roadDir = 2 along E-W leg
    const lDragCoords = [
      { x: 24, y: 15 },
      { x: 24, y: 16 },
      { x: 24, y: 17 },
      { x: 24, y: 18 },
      { x: 25, y: 18 },
      { x: 26, y: 18 },
      { x: 27, y: 18 },
    ];
    const dragRes = w.applyToolToTiles('civ_avenue_tram_corridor', lDragCoords, { isDrag: true });
    expect(dragRes.appliedCount).toBe(lDragCoords.length);
    for (const y of [15, 16, 17]) {
      expect(w.tiles[y][24].roadDir).toBe(0);
      expect(w.tiles[y][24].tramRouteMask ?? 0).toBeGreaterThan(0);
    }
    for (const x of [25, 26, 27]) {
      expect(w.tiles[18][x].roadDir).toBe(2);
      expect(w.tiles[18][x].tramRouteMask ?? 0).toBeGreaterThan(0);
    }
  });
});
