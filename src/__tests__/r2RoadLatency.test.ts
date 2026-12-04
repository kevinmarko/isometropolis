/**
 * M6 / R2 Road Latency & Render Performance tests (< 5s).
 * Covers:
 * - O(touched) scoped editHistory equivalence vs full-map captureForEdit/diffSinceCapture
 * - Synchronous incremental roadConnected propagation + deferred evaluateCitySystems flush
 * - markTileDirty dirtyTileKind tracking + narrow road/rail halo in collectChunksToEnqueueOnDirty
 * - Incremental TerrainMeshCache.rebuildIfNeeded bit-identity + < 2 ms road fast-path
 * - Pure urgent chunk queue planner (planDirtyChunkPriorities)
 * - Warm end-to-end road/curve/rail commit + mesh + chunk rebuild < 100 ms on showcase city
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import {
  BUILDERS,
  Renderer3D,
  collectChunksToEnqueueOnDirty,
  computeChunkSignature,
  makeBatches,
  planDirtyChunkPriorities,
  releaseBatches,
  type DirtyChunkSyncState,
} from '../render3d/renderer3d.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { recalculateTerritories } from '../sim/civAi.ts';
import { captureForEdit, diffSinceCapture } from '../sim/editHistory.ts';
import { isElRailRamp, syncElRailRamps } from '../sim/elRailRamps.ts';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { MAP_SIZE, type Coord, type CorridorDragPlan, type ElevationLevel, type EraId, type ToolId } from '../types.ts';

let showcaseWorld: WorldState;

beforeAll(() => {
  showcaseWorld = createShowcaseMetropolis();
  showcaseWorld.infiniteMana = true;
});

function clearPatch(
  w: WorldState,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  elev: ElevationLevel = 1,
  owner: number | null = w.chosenCivId
): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = w.tiles[y][x];
      t.elevation = elev;
      t.terrain = elev === 0 ? 'water' : 'grass';
      t.structure = 'none';
      t.zone = 'none';
      t.roadStyle = undefined;
      t.roadDir = undefined;
      t.diagEdges = undefined;
      t.curveGeom = undefined;
      t.railCurveGeom = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
      t.hasRailCrossing = undefined;
      t.hasOverpass = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.underCanal = undefined;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.historic = false;
      t.ownerCivId = owner;
    }
  }
}

describe('R2 fast road commit pipeline & render performance (M6)', () => {
  it('scoped editHistory matches full-map captureForEdit + diffSinceCapture across all edit modes', () => {
    const w = new WorldState('living_pantheon', 2026);
    w.infiniteMana = true;
    w.getChosenCiv().era = 4 as EraId;

    const stripFalsyKeyInit = (tiles: ReturnType<typeof diffSinceCapture>['tiles']) =>
      tiles
        .map((c) => {
          const before: Record<string, unknown> = {};
          const after: Record<string, unknown> = {};
          let kept = 0;
          for (const k of Object.keys(c.after)) {
            if (c.before[k] === undefined && c.after[k] === false) continue;
            before[k] = c.before[k];
            after[k] = c.after[k];
            kept++;
          }
          return kept > 0 ? { x: c.x, y: c.y, before, after } : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

    clearPatch(w, 35, 35, 60, 60);
    recalculateTerritories(w);
    const flatBefore = captureForEdit(w);

    const checkParity = (
      label: string,
      setup: ((world: WorldState) => void) | null,
      act: (world: WorldState) => void
    ): void => {
      let before = flatBefore;
      if (setup) {
        setup(w);
        before = captureForEdit(w);
      }

      act(w);
      const forwardPatch = diffSinceCapture(w, before);
      expect(forwardPatch.tiles.length, `${label}: expected non-empty patch`).toBeGreaterThan(0);
      expect(w.peekUndoLabel(), `${label}: undo entry recorded`).toBeTruthy();

      // Scoped undo must restore every non-derived tile mutation across the full 256x256 map:
      expect(w.undo().restored, `${label}: undo`).toBe(true);
      expect(stripFalsyKeyInit(diffSinceCapture(w, before).tiles), `${label}: undo restores full map`).toEqual([]);

      // Scoped redo must reproduce the exact full-map forward patch:
      expect(w.redo().restored, `${label}: redo`).toBe(true);
      expect(stripFalsyKeyInit(diffSinceCapture(w, before).tiles), `${label}: redo matches`).toStrictEqual(
        stripFalsyKeyInit(forwardPatch.tiles)
      );

      // Clean back to pre-act state for next scenario
      expect(w.undo().restored).toBe(true);
    };

    checkParity('straight civ_road', null, (world) => {
      const coords: Coord[] = [];
      for (let x = 42; x <= 52; x++) coords.push({ x, y: 45 });
      world.applyToolToTiles('civ_road', coords);
    });

    checkParity('diagonal_45 road', null, (world) => {
      const plan = world.planCorridor({
        tool: 'civ_road',
        mode: 'diagonal_45',
        start: { x: 42, y: 42 },
        end: { x: 52, y: 52 },
      });
      world.applyCorridorPlan(plan, { tool: 'civ_road' });
    });

    checkParity('curved civ_road', null, (world) => {
      const plan = world.planCorridor({
        tool: 'civ_road',
        mode: 'curve',
        start: { x: 42, y: 42 },
        control: { x: 52, y: 42 },
        end: { x: 52, y: 52 },
      });
      world.applyCorridorPlan(plan, { tool: 'civ_road' });
    });

    checkParity('curved civ_rail', null, (world) => {
      const plan = world.planCorridor({
        tool: 'civ_rail',
        mode: 'curve',
        start: { x: 42, y: 42 },
        control: { x: 52, y: 42 },
        end: { x: 52, y: 52 },
      });
      world.applyCorridorPlan(plan, { tool: 'civ_rail' });
    });

    checkParity(
      'roadAutoZone + autoZoneGridRoads',
      (world) => {
        world.roadAutoZone = 'residential';
        world.autoZoneGridRoads = true;
      },
      (world) => {
        const zCoords: Coord[] = [];
        for (let y = 48; y <= 52; y++) for (let x = 42; x <= 46; x++) zCoords.push({ x, y });
        world.applyToolToTiles('zone_res', zCoords);
      }
    );
    w.roadAutoZone = 'none';
    w.autoZoneGridRoads = false;

    checkParity(
      'bridge span',
      () => {
        clearPatch(w, 40, 40, 56, 56);
        clearPatch(w, 45, 40, 48, 56, 0);
        recalculateTerritories(w);
      },
      (world) => {
        const plan = world.planCorridor({
          tool: 'civ_road',
          mode: 'straight_lock',
          start: { x: 43, y: 45 },
          end: { x: 50, y: 45 },
        });
        world.applyCorridorPlan(plan, { tool: 'civ_road', bridgeKind: 'steel_truss' });
      }
    );

    checkParity(
      'tunnel bore',
      () => {
        clearPatch(w, 40, 40, 56, 56);
        for (let x = 45; x <= 48; x++) clearPatch(w, x, 43, x, 47, 3);
        recalculateTerritories(w);
      },
      (world) => {
        const plan = world.planCorridor({
          tool: 'civ_road',
          mode: 'straight_lock',
          start: { x: 43, y: 45 },
          end: { x: 50, y: 45 },
        });
        world.applyCorridorPlan(plan, { tool: 'civ_road', approveTunnel: true });
      }
    );

    checkParity(
      'smite_clear tunnel bore',
      (world) => {
        clearPatch(world, 40, 40, 56, 56);
        for (let x = 45; x <= 48; x++) clearPatch(world, x, 43, x, 47, 3);
        recalculateTerritories(world);
        const plan = world.planCorridor({
          tool: 'civ_road',
          mode: 'straight_lock',
          start: { x: 43, y: 45 },
          end: { x: 50, y: 45 },
        });
        world.applyCorridorPlan(plan, { tool: 'civ_road', approveTunnel: true });
      },
      (world) => {
        world.applyToolToTiles('smite_clear', [{ x: 46, y: 45 }]);
      }
    );

    checkParity(
      'civ_rail adjacent to el_rail viaduct (ground-origin ramp)',
      (world) => {
        clearPatch(world, 38, 40, 56, 50);
        for (let x = 40; x <= 45; x++) world.tiles[45][x].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
        recalculateTerritories(world);
        syncElRailRamps(world);
      },
      (world) => {
        const coords: Coord[] = [];
        for (let x = 46; x <= 51; x++) coords.push({ x, y: 45 });
        world.applyToolToTiles('civ_rail', coords);
        expect(isElRailRamp(world.tiles[45][46])).toBe(true);
      }
    );

    checkParity(
      'civ_road crossing ground-origin el_rail ramp moves ramp to viaduct',
      (world) => {
        clearPatch(world, 38, 40, 56, 50);
        for (let x = 40; x <= 45; x++) world.tiles[45][x].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
        for (let x = 46; x <= 51; x++) world.tiles[45][x].structure = 'rail_track';
        recalculateTerritories(world);
        syncElRailRamps(world);
        expect(isElRailRamp(world.tiles[45][46])).toBe(true);
      },
      (world) => {
        const coords: Coord[] = [];
        for (let y = 43; y <= 47; y++) coords.push({ x: 46, y });
        world.applyToolToTiles('civ_road', coords);
        expect(isElRailRamp(world.tiles[45][45])).toBe(true);
      }
    );
  });

  it('incremental roadConnected marks connected roads & zones synchronously while keeping orphan roads false', () => {
    const w = new WorldState('living_pantheon', 2026);
    w.infiniteMana = true;
    clearPatch(w, 20, 20, 60, 60, 1, w.chosenCivId);
    evaluateCitySystems(w);

    w.tiles[25][25].structure = 'town_hall';
    w.tiles[25][25].buildProgress = 100;
    w.tiles[25][25].hp = 500;
    w.tiles[25][25].maxHp = 500;
    evaluateCitySystems(w);

    // 1. Orphan road far from town hall stays roadConnected=false
    w.applyToolToTiles('civ_road', [
      { x: 45, y: 45 },
      { x: 46, y: 45 },
      { x: 47, y: 45 },
      { x: 48, y: 45 },
    ]);
    expect(w.pendingCitySystemsSync).toBe(true);
    expect(w.tiles[45][45].roadConnected).toBe(false);
    expect(w.tiles[45][48].roadConnected).toBe(false);

    // 2. Link town hall to orphan road
    const linkCoords: Coord[] = [];
    for (let y = 25; y <= 45; y++) linkCoords.push({ x: 26, y });
    for (let x = 27; x <= 44; x++) linkCoords.push({ x, y: 45 });
    w.applyToolToTiles('civ_road', linkCoords);

    expect(w.tiles[25][26].roadConnected).toBe(true);
    expect(w.tiles[45][44].roadConnected).toBe(true);
    expect(w.tiles[45][45].roadConnected).toBe(true);
    expect(w.tiles[45][48].roadConnected).toBe(true);

    // 3. Zone next to connected road gets roadConnected=true immediately
    w.applyToolToTiles('zone_res', [
      { x: 47, y: 44 },
      { x: 47, y: 43 },
    ]);
    expect(w.tiles[44][47].roadConnected).toBe(true);
    expect(w.tiles[43][47].roadConnected).toBe(true);

    // 4. Deferred flush clears flag and preserves roadConnected
    expect(w.flushDeferredCitySystems()).toBe(true);
    expect(w.pendingCitySystemsSync).toBe(false);
    expect(w.tiles[45][48].roadConnected).toBe(true);
    expect(w.tiles[43][47].roadConnected).toBe(true);
  });

  it('markTileDirty kind tracking + collectChunksToEnqueueOnDirty narrows road/rail halo vs full halo', () => {
    const w = showcaseWorld;
    clearPatch(w, 18, 18, 28, 28);
    w.trimRenderDirtyTiles();

    const nChunks = CHUNKS_PER_SIDE * CHUNKS_PER_SIDE;
    const sigs = new Array<number>(nChunks);
    for (let i = 0; i < nChunks; i++) {
      sigs[i] = computeChunkSignature(w.tiles, i % CHUNKS_PER_SIDE, Math.floor(i / CHUNKS_PER_SIDE));
    }
    const sync: DirtyChunkSyncState = {
      lastDirtyVersion: w.renderDirtyVersion,
      lastFullDirtyVersion: w.renderFullDirtyVersion,
      lastDirtyArrLen: w.dirtyTileCoords.length,
      lastDirtySeqBase: w.dirtyTileSeqBase,
    };

    // Road edit at chunk interior (20, 20) -> only 1 chunk enqueued!
    w.applyToolToTiles('civ_road', [
      { x: 20, y: 20 },
      { x: 21, y: 20 },
      { x: 22, y: 20 },
    ]);
    const roadRes = collectChunksToEnqueueOnDirty(sync, w, sigs);
    expect(roadRes.fullScan).toBe(false);
    expect(roadRes.hasRoadRailDirty).toBe(true);
    expect(roadRes.chunks.length).toBe(1);
    expect(roadRes.chunks[0]).toBe(Math.floor(20 / CHUNK) * CHUNKS_PER_SIDE + Math.floor(20 / CHUNK));

    // Monotonic upgrade & topology=false preservation
    const topo0 = w.railTopologyVersion;
    w.markTileDirty(20, 20, false, 'road');
    expect(w.railTopologyVersion).toBe(topo0);
    w.markTileDirty(25, 25, true, 'full');
    w.markTileDirty(25, 25, true, 'road');
    expect(w.dirtyTileKind?.[25 * MAP_SIZE + 25]).toBe(2);

    // Full edit near chunk boundary (18, 18) -> NEIGHBOURHOOD_HALO = 8 reaches neighboring chunks
    w.trimRenderDirtyTiles();
    sync.lastDirtyVersion = w.renderDirtyVersion;
    sync.lastDirtyArrLen = 0;
    sync.lastDirtySeqBase = w.dirtyTileSeqBase;
    w.markTileDirty(18, 18, true, 'full');
    const fullRes = collectChunksToEnqueueOnDirty(sync, w, sigs);
    expect(fullRes.chunks.length).toBeGreaterThanOrEqual(4);
  });

  it('TerrainMeshCache incremental rebuild is bit-identical to full invalidate and < 2 ms on road edits', () => {
    const w = new WorldState('living_pantheon', 2026);
    w.infiniteMana = true;
    clearPatch(w, 40, 40, 56, 56);
    const meshInc = new TerrainMeshCache();
    const meshFull = new TerrainMeshCache();
    meshInc.rebuildIfNeeded(
      w.tiles,
      w.renderDirtyVersion,
      w.dirtyTileCoords,
      w.dirtyTileOverflow,
      w.renderFullDirtyVersion,
      w.dirtyTileSeqBase
    );
    w.trimRenderDirtyTiles();

    // Warm incremental path once, then measure road edit (geoChanged === false)
    w.applyToolToTiles('civ_road', [{ x: 41, y: 45 }]);
    meshInc.rebuildIfNeeded(
      w.tiles,
      w.renderDirtyVersion,
      w.dirtyTileCoords,
      w.dirtyTileOverflow,
      w.renderFullDirtyVersion,
      w.dirtyTileSeqBase
    );
    w.trimRenderDirtyTiles();

    // 1. Road edit (geoChanged === false)
    w.applyToolToTiles('civ_road', [
      { x: 42, y: 45 },
      { x: 43, y: 45 },
      { x: 44, y: 45 },
    ]);
    const tMesh0 = performance.now();
    meshInc.rebuildIfNeeded(
      w.tiles,
      w.renderDirtyVersion,
      w.dirtyTileCoords,
      w.dirtyTileOverflow,
      w.renderFullDirtyVersion,
      w.dirtyTileSeqBase
    );
    const meshRoadMs = performance.now() - tMesh0;
    w.trimRenderDirtyTiles();

    meshFull.invalidate();
    meshFull.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    expect(meshInc.vertexH).toEqual(meshFull.vertexH);
    expect(meshInc.vertexDepth).toEqual(meshFull.vertexDepth);
    expect(meshInc.isPad).toEqual(meshFull.isPad);
    expect(meshRoadMs).toBeLessThan(2.0);

    // 2. Building pad edit (geoChanged === true, non-rail)
    w.tiles[48][48].elevation = 2;
    w.applyToolToTiles('civ_house', [{ x: 48, y: 48 }]);
    meshInc.rebuildIfNeeded(
      w.tiles,
      w.renderDirtyVersion,
      w.dirtyTileCoords,
      w.dirtyTileOverflow,
      w.renderFullDirtyVersion,
      w.dirtyTileSeqBase
    );
    w.trimRenderDirtyTiles();
    meshFull.invalidate();
    meshFull.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    expect(meshInc.vertexH).toEqual(meshFull.vertexH);
    expect(meshInc.isPad).toEqual(meshFull.isPad);

    // 3. Rail edit (railChanged === true -> applyRailGrade)
    w.tiles[43][43].elevation = 2;
    w.applyToolToTiles('civ_rail', [
      { x: 42, y: 43 },
      { x: 43, y: 43 },
      { x: 44, y: 43 },
    ]);
    meshInc.rebuildIfNeeded(
      w.tiles,
      w.renderDirtyVersion,
      w.dirtyTileCoords,
      w.dirtyTileOverflow,
      w.renderFullDirtyVersion,
      w.dirtyTileSeqBase
    );
    w.trimRenderDirtyTiles();
    meshFull.invalidate();
    meshFull.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    expect(meshInc.vertexH).toEqual(meshFull.vertexH);
  });

  it('planDirtyChunkPriorities prioritizes in-view urgent chunks nearest-first over off-screen chunks', () => {
    const inViewSet = new Set([85, 86]);
    const res = planDirtyChunkPriorities(
      [10, 86, 85, 200],
      (idx) => inViewSet.has(idx),
      true,
      true,
      5 * CHUNK + 2,
      5 * CHUNK + 8
    );
    expect(res.urgent).toEqual([85, 86]);
    expect(res.background).toEqual([10, 200]);
    expect(res.priority).toEqual([]);

    const partialMock = Object.create(Renderer3D.prototype) as Renderer3D;
    expect(partialMock.hasUrgentWork()).toBe(false);
    const mockUrgent = new Set([103]);
    (partialMock as unknown as { urgentChunks: Set<number> }).urgentChunks = mockUrgent;
    expect(partialMock.hasUrgentWork()).toBe(true);
    mockUrgent.delete(103);
    expect(partialMock.hasUrgentWork()).toBe(false);
  });

  it('warm straight road, curved road & curved rail commits + mesh + chunk rebuild complete in < 100 ms', () => {
    const w = showcaseWorld;
    clearPatch(w, 88, 78, 108, 96);
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(
      w.tiles,
      w.renderDirtyVersion,
      w.dirtyTileCoords,
      w.dirtyTileOverflow,
      w.renderFullDirtyVersion,
      w.dirtyTileSeqBase
    );
    w.trimRenderDirtyTiles();

    const nChunks = CHUNKS_PER_SIDE * CHUNKS_PER_SIDE;
    const sigs = new Array<number>(nChunks);
    for (let i = 0; i < nChunks; i++) {
      sigs[i] = computeChunkSignature(w.tiles, i % CHUNKS_PER_SIDE, Math.floor(i / CHUNKS_PER_SIDE));
    }
    const sync: DirtyChunkSyncState = {
      lastDirtyVersion: w.renderDirtyVersion,
      lastFullDirtyVersion: w.renderFullDirtyVersion,
      lastDirtyArrLen: 0,
      lastDirtySeqBase: w.dirtyTileSeqBase,
    };

    const measureEndToEnd = (fn: () => void): number => {
      const t0 = performance.now();
      fn();
      mesh.rebuildIfNeeded(
        w.tiles,
        w.renderDirtyVersion,
        w.dirtyTileCoords,
        w.dirtyTileOverflow,
        w.renderFullDirtyVersion,
        w.dirtyTileSeqBase
      );
      const { chunks } = collectChunksToEnqueueOnDirty(sync, w, sigs);
      w.trimRenderDirtyTiles();
      sync.lastDirtyArrLen = 0;
      sync.lastDirtySeqBase = w.dirtyTileSeqBase;
      for (const idx of chunks) {
        const cx = idx % CHUNKS_PER_SIDE;
        const cy = Math.floor(idx / CHUNKS_PER_SIDE);
        const sig = computeChunkSignature(w.tiles, cx, cy);
        if (sig === sigs[idx]) continue;
        sigs[idx] = sig;
        const batches = makeBatches();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const ctx: any = {
          state: w,
          tiles: w.tiles,
          mesh,
          season: 'Summer',
          batches,
          x0: cx * CHUNK,
          y0: cy * CHUNK,
          x1: (cx + 1) * CHUNK,
          y1: (cy + 1) * CHUNK,
        };
        for (const b of BUILDERS) b(ctx);
        for (const k of ['ground', 'solid', 'emissive', 'glass', 'metal', 'water', 'treeNear', 'treeFar'] as const) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const b = (batches as any)[k];
          if (b && b.totalVertexCount > 0) b.toGeometry(k === 'emissive' || k === 'glass', k === 'emissive' || k === 'glass');
        }
        releaseBatches(batches);
      }
      return performance.now() - t0;
    };

    // JIT warmup pass
    measureEndToEnd(() => {
      w.applyToolToTiles('civ_road', [{ x: 89, y: 80 }, { x: 90, y: 80 }]);
    });

    const straightMs = measureEndToEnd(() => {
      const coords: Coord[] = [];
      for (let x = 90; x <= 100; x++) coords.push({ x, y: 85 });
      w.applyToolToTiles('civ_road', coords);
    });
    const curvePlan = w.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 90, y: 82 },
      control: { x: 100, y: 82 },
      end: { x: 100, y: 92 },
    });
    const curveRoadMs = measureEndToEnd(() => {
      w.applyCorridorPlan(curvePlan, { tool: 'civ_road' });
    });
    const railPlan = w.planCorridor({
      tool: 'civ_rail',
      mode: 'curve',
      start: { x: 92, y: 88 },
      control: { x: 102, y: 88 },
      end: { x: 102, y: 95 },
    });
    const curveRailMs = measureEndToEnd(() => {
      w.applyCorridorPlan(railPlan, { tool: 'civ_rail' });
    });

    expect(straightMs).toBeLessThan(100);
    expect(curveRoadMs).toBeLessThan(100);
    expect(curveRailMs).toBeLessThan(100);
  });

  it('collectChunksToEnqueueOnDirty achieves computeChunkSignature parity across all 7+ chunk-seam boundary probes', () => {
    const nChunks = CHUNKS_PER_SIDE * CHUNKS_PER_SIDE;
    const w = new WorldState('living_pantheon', 2026);
    w.infiniteMana = true;
    w.getChosenCiv().era = 5 as EraId;
    const baseSigs = new Array<number>(nChunks);
    clearPatch(w, 0, 0, 35, 35, 1, w.chosenCivId);
    for (let i = 0; i < nChunks; i++) {
      baseSigs[i] = computeChunkSignature(w.tiles, i % CHUNKS_PER_SIDE, Math.floor(i / CHUNKS_PER_SIDE));
    }
    const assertSeamParity = (label: string, setup: (w: WorldState) => void, act: (w: WorldState) => void): void => {
      clearPatch(w, 0, 0, 35, 35, 1, w.chosenCivId);
      setup(w);
      w.trimRenderDirtyTiles();
      const sigs = baseSigs.slice();
      for (let cy = 0; cy <= 2; cy++) {
        for (let cx = 0; cx <= 2; cx++) {
          const i = cy * CHUNKS_PER_SIDE + cx;
          sigs[i] = computeChunkSignature(w.tiles, cx, cy);
        }
      }
      const sync: DirtyChunkSyncState = {
        lastDirtyVersion: w.renderDirtyVersion,
        lastFullDirtyVersion: w.renderFullDirtyVersion,
        lastDirtyArrLen: w.dirtyTileCoords.length,
        lastDirtySeqBase: w.dirtyTileSeqBase,
      };
      act(w);
      const res = collectChunksToEnqueueOnDirty(sync, w, sigs);
      expect(res.fullScan, `${label}: incremental`).toBe(false);
      const enqueued = new Set(res.chunks);
      const missed: number[] = [];
      for (let cy = 0; cy <= 2; cy++) {
        for (let cx = 0; cx <= 2; cx++) {
          const i = cy * CHUNKS_PER_SIDE + cx;
          const afterSig = computeChunkSignature(w.tiles, cx, cy);
          if (afterSig !== sigs[i] && !enqueued.has(i)) missed.push(i);
        }
      }
      expect(missed, `${label}: missed chunks`).toEqual([]);
    };

    // 1. Emporium streetRun (1-tile perpendicular + STREET_RUN_REACH=6 past lot edge)
    assertSeamParity(
      'emporium streetRun straight + curve',
      (w) => {
        for (let dy = 0; dy < 3; dy++) {
          for (let dx = 0; dx < 3; dx++) {
            const t = w.tiles[16 + dy][14 + dx];
            t.structure = 'emporium';
            t.buildProgress = 100;
            t.multiTileOrigin = { x: 14, y: 16 };
            t.multiTileSize = { w: 3, h: 3 };
          }
        }
        for (let x = 14; x <= 18; x++) w.tiles[15][x].structure = 'road';
        for (let y = 14; y <= 19; y++) w.tiles[y][13].structure = 'road';
      },
      (w) => {
        w.applyToolToTiles('civ_road', [{ x: 19, y: 15 }]);
      }
    );

    // 2. Overpass at chunk border (16, 5) with road / utility edit at (19, 5)
    assertSeamParity(
      'overpass seam kind=0 & kind=3',
      (w) => {
        w.tiles[5][16].structure = 'road';
        w.tiles[5][16].roadStyle = 'highway';
        w.tiles[5][16].hasOverpass = true;
      },
      (w) => {
        w.applyToolToTiles('civ_road', [{ x: 19, y: 5 }]);
        w.markTileDirty(19, 5, false);
      }
    );

    // 3. El-rail at chunk border (16..23, 5) with edit at (24, 5) for kind=1 and kind=2
    assertSeamParity(
      'el_rail seam kind=1',
      (w) => {
        for (let x = 16; x <= 23; x++) w.tiles[5][x].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
      },
      (w) => {
        w.tiles[5][24].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
        w.markTileDirty(24, 5, true, 'rail');
      }
    );
    assertSeamParity(
      'el_rail seam kind=2',
      (w) => {
        for (let x = 16; x <= 23; x++) w.tiles[5][x].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
      },
      (w) => {
        w.tiles[5][24].elevation = 2;
        w.markTileDirty(24, 5, true, 'full');
      }
    );

    // 4. Multi-tile 3x3 & 4x4 1-tile ring across chunk seam
    assertSeamParity(
      '3x3 landfill kind=3 ring',
      (w) => {
        for (let dy = 0; dy < 3; dy++) {
          for (let dx = 0; dx < 3; dx++) {
            const t = w.tiles[5 + dy][15 + dx];
            t.structure = 'landfill';
            t.buildProgress = 100;
            t.multiTileOrigin = { x: 15, y: 5 };
            t.multiTileSize = { w: 3, h: 3 };
          }
        }
        w.tiles[5][18].structure = 'road';
      },
      (w) => {
        w.markTileDirty(18, 5, false);
      }
    );
    assertSeamParity(
      '4x4 sanctum kind=0 ring',
      (w) => {
        for (let dy = 0; dy < 4; dy++) {
          for (let dx = 0; dx < 4; dx++) {
            const t = w.tiles[5 + dy][15 + dx];
            t.structure = 'world_tree_sanctum';
            t.buildProgress = 100;
            t.multiTileOrigin = { x: 15, y: 5 };
            t.multiTileSize = { w: 4, h: 4 };
          }
        }
      },
      (w) => {
        w.applyToolToTiles('civ_road', [{ x: 19, y: 5 }]);
      }
    );

    // 5. Highway interchange 4x4 perimeter across chunk seam (kind=0 & kind=3)
    assertSeamParity(
      'highway_interchange seam',
      (w) => {
        for (let dy = 0; dy < 4; dy++) {
          for (let dx = 0; dx < 4; dx++) {
            const t = w.tiles[5 + dy][16 + dx];
            t.structure = 'highway_interchange';
            t.buildProgress = 100;
            t.multiTileOrigin = { x: 16, y: 5 };
            t.multiTileSize = { w: 4, h: 4 };
          }
        }
      },
      (w) => {
        w.markTileDirty(21, 5, false);
      }
    );

    // 6. hasSeamHighway with kind=3 utility mark at x=17
    assertSeamParity(
      'hasSeamHighway kind=3',
      (w) => {
        w.tiles[5][14].structure = 'road';
        w.tiles[5][14].elevatedDeck = { kind: 'highway', roadDir: 2 };
      },
      (w) => {
        w.markTileDirty(17, 5, false);
      }
    );

    // 7. Quay at (15, 5) + bridge over water at (18, 5) + SHORE_HALO=9 water fill at (24, 5)
    assertSeamParity(
      'quay + water bridge',
      (w) => {
        w.tiles[5][15].structure = 'quay';
        w.tiles[5][15].buildProgress = 100;
        clearPatch(w, 17, 4, 20, 6, 0, w.chosenCivId);
      },
      (w) => {
        w.tiles[5][18].structure = 'bridge';
        w.markTileDirty(18, 5, true, 'road');
      }
    );
    assertSeamParity(
      'SHORE_HALO=9 water fill kind=2',
      (w) => {
        w.tiles[5][24].elevation = 0;
        w.tiles[5][24].terrain = 'water';
      },
      (w) => {
        w.tiles[5][24].elevation = 1;
        w.tiles[5][24].terrain = 'grass';
        w.markTileDirty(24, 5, true, 'full');
      }
    );
  });

  it('per-chunk roadRailChunks filtering excludes unrelated deferred sim-tick chunks & applyRailGrade skips <1e-3 noise', () => {
    const w = showcaseWorld;
    clearPatch(w, 18, 18, 28, 28, 1, w.chosenCivId);
    clearPatch(w, 50, 50, 54, 54, 1, w.chosenCivId);
    w.trimRenderDirtyTiles();
    const nChunks = CHUNKS_PER_SIDE * CHUNKS_PER_SIDE;
    const sigs = new Array<number>(nChunks);
    for (let i = 0; i < nChunks; i++) {
      sigs[i] = computeChunkSignature(w.tiles, i % CHUNKS_PER_SIDE, Math.floor(i / CHUNKS_PER_SIDE));
    }
    const sync: DirtyChunkSyncState = {
      lastDirtyVersion: w.renderDirtyVersion,
      lastFullDirtyVersion: w.renderFullDirtyVersion,
      lastDirtyArrLen: w.dirtyTileCoords.length,
      lastDirtySeqBase: w.dirtyTileSeqBase,
    };
    // Simulate deferred sim-tick full/utility dirty marks at chunk (3,3)=51 AND interactive road at chunk (1,1)=17
    w.markTileDirty(52, 52, false);
    w.applyToolToTiles('civ_road', [{ x: 20, y: 20 }, { x: 21, y: 20 }]);
    const res = collectChunksToEnqueueOnDirty(sync, w, sigs);
    expect(res.hasRoadRailDirty).toBe(true);
    expect(res.roadRailChunks?.has(17)).toBe(true);
    expect(res.roadRailChunks?.has(51)).toBe(false);
    const plan = planDirtyChunkPriorities(res.chunks, () => true, true, Boolean(res.hasRoadRailDirty), 20, 20, res.roadRailChunks);
    expect(plan.urgent).toEqual([17]);
    expect(plan.priority).toContain(51);

    // RailGrader < 1e-3 Jacobi noise check on curved rail near showcase terrain
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    mesh.takeGradeDirtyChunks();
    w.trimRenderDirtyTiles();
    const railPlan = w.planCorridor({
      tool: 'civ_rail',
      mode: 'curve',
      start: { x: 20, y: 20 },
      control: { x: 26, y: 20 },
      end: { x: 26, y: 26 },
    });
    w.applyCorridorPlan(railPlan, { tool: 'civ_rail' });
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion, w.dirtyTileCoords, w.dirtyTileOverflow, w.renderFullDirtyVersion, w.dirtyTileSeqBase);
    const gChunks = mesh.takeGradeDirtyChunks();
    // On flat cleared terrain (elevation=1), Jacobi noise must NOT enqueue unrelated chunks
    expect(gChunks.length).toBe(0);
  });

  it('showcase downtown curved civ_road near el_rail stays scoped (< 15 ms) with full-map undo/redo parity', () => {
    const w = showcaseWorld;
    const plan = w.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 118, y: 118 },
      control: { x: 128, y: 118 },
      end: { x: 128, y: 128 },
    });
    // Clear a narrow street band along the curve while keeping downtown el_rail viaduct intact
    for (const c of plan.coords) {
      const t = w.tiles[c.y][c.x];
      if (t.multiTileOrigin) {
        const ox = t.multiTileOrigin.x;
        const oy = t.multiTileOrigin.y;
        const sz = t.multiTileSize ?? { w: 1, h: 1 };
        for (let dy = 0; dy < sz.h; dy++) {
          for (let dx = 0; dx < sz.w; dx++) {
            const cell = w.tiles[oy + dy][ox + dx];
            cell.structure = 'none';
            cell.zone = 'none';
            cell.multiTileOrigin = null;
            cell.multiTileSize = null;
            cell.historic = false;
          }
        }
      }
      t.structure = 'none';
      t.zone = 'none';
      t.historic = false;
      t.roadStyle = undefined;
      t.diagEdges = undefined;
      t.curveGeom = undefined;
    }
    recalculateTerritories(w);
    const cleanPlan = w.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 118, y: 118 },
      control: { x: 128, y: 118 },
      end: { x: 128, y: 128 },
    });
    const collect = (
      w as unknown as {
        collectEditScopeCoords: (tool: ToolId, coords: Coord[], p?: CorridorDragPlan) => number[] | undefined;
      }
    ).collectEditScopeCoords.bind(w);
    const scope = collect('civ_road', cleanPlan.coords, cleanPlan);
    expect(scope).toBeDefined();
    expect(scope!.length).toBeLessThan(512);

    const before = captureForEdit(w);
    const t0 = performance.now();
    const out = w.applyCorridorPlan(cleanPlan, { tool: 'civ_road' });
    const elapsedMs = performance.now() - t0;
    expect(out.appliedCount).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(15);

    const forwardPatch = diffSinceCapture(w, before);
    const isUnsetBool = (v: unknown) => v === undefined || v === false;
    const stripFalsyKeyInit = (tiles: ReturnType<typeof diffSinceCapture>['tiles']) =>
      tiles
        .map((c) => {
          const b: Record<string, unknown> = {};
          const a: Record<string, unknown> = {};
          let kept = 0;
          for (const k of Object.keys(c.after)) {
            if (isUnsetBool(c.before[k]) && isUnsetBool(c.after[k])) continue;
            b[k] = c.before[k];
            a[k] = c.after[k];
            kept++;
          }
          return kept > 0 ? { x: c.x, y: c.y, before: b, after: a } : null;
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

    expect(w.undo().restored).toBe(true);
    expect(stripFalsyKeyInit(diffSinceCapture(w, before).tiles)).toEqual([]);
    expect(w.redo().restored).toBe(true);
    expect(stripFalsyKeyInit(diffSinceCapture(w, before).tiles)).toStrictEqual(
      stripFalsyKeyInit(forwardPatch.tiles)
    );
    expect(w.undo().restored).toBe(true);
  });
});
