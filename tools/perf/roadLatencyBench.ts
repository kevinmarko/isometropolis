/**
 * Reproducible CPU benchmark for M6/R2 road commit + mesh + chunk rebuild latency.
 * Run from repo root:
 *   node node_modules/vite-node/vite-node.mjs tools/perf/roadLatencyBench.ts
 */
import { createShowcaseMetropolis } from '/src/sim/showcaseCity.ts';
import { TerrainMeshCache } from '/src/render/terrainMesh.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '/src/render3d/coords3d.ts';
import {
  BUILDERS,
  collectChunksToEnqueueOnDirty,
  computeChunkSignature,
  makeBatches,
  releaseBatches,
  type DirtyChunkSyncState,
} from '/src/render3d/renderer3d.ts';
import type { Coord, WorldSnapshot } from '/src/types.ts';
import { WorldState } from '/src/sim/engine.ts';

const baseWorld = createShowcaseMetropolis();
const baseSnap = baseWorld.toSnapshot();

interface BenchRow {
  scenario: string;
  simMs: number;
  meshMs: number;
  collectMs: number;
  sigMs: number;
  chunkBuildMs: number;
  totalMs: number;
  enqueuedChunks: number;
  rebuiltChunks: number;
}

function runScenario(scenario: string, act: (w: WorldState) => void, runs = 5): BenchRow {
  const rows: BenchRow[] = [];
  for (let r = 0; r < runs; r++) {
    const w = new WorldState('living_pantheon', 2026, true);
    w.restoreFromSnapshot(JSON.parse(JSON.stringify(baseSnap)) as WorldSnapshot, true);
    w.infiniteMana = true;
    for (let y = 80; y <= 96; y++) {
      for (let x = 88; x <= 108; x++) {
        const t = w.tiles[y][x];
        t.elevation = 1;
        t.terrain = 'grass';
        t.structure = 'none';
        t.zone = 'none';
        t.ownerCivId = w.chosenCivId;
      }
    }
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion, w.dirtyTileCoords, w.dirtyTileOverflow, w.renderFullDirtyVersion, w.dirtyTileSeqBase);
    w.trimRenderDirtyTiles();
    const nChunks = CHUNKS_PER_SIDE * CHUNKS_PER_SIDE;
    const sigs = new Array<number>(nChunks);
    for (let i = 0; i < nChunks; i++) sigs[i] = computeChunkSignature(w.tiles, i % CHUNKS_PER_SIDE, Math.floor(i / CHUNKS_PER_SIDE));
    const sync: DirtyChunkSyncState = {
      lastDirtyVersion: w.renderDirtyVersion,
      lastFullDirtyVersion: w.renderFullDirtyVersion,
      lastDirtyArrLen: 0,
      lastDirtySeqBase: w.dirtyTileSeqBase,
    };

    const tSim0 = performance.now();
    act(w);
    const simMs = performance.now() - tSim0;

    const tMesh0 = performance.now();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion, w.dirtyTileCoords, w.dirtyTileOverflow, w.renderFullDirtyVersion, w.dirtyTileSeqBase);
    const meshMs = performance.now() - tMesh0;

    const tCol0 = performance.now();
    const { chunks } = collectChunksToEnqueueOnDirty(sync, w, sigs);
    w.trimRenderDirtyTiles();
    const collectMs = performance.now() - tCol0;

    const tSig0 = performance.now();
    const toBuild: number[] = [];
    for (const idx of chunks) {
      const cx = idx % CHUNKS_PER_SIDE;
      const cy = Math.floor(idx / CHUNKS_PER_SIDE);
      const sig = computeChunkSignature(w.tiles, cx, cy);
      if (sig !== sigs[idx]) {
        sigs[idx] = sig;
        toBuild.push(idx);
      }
    }
    const sigMs = performance.now() - tSig0;

    const tBuild0 = performance.now();
    for (const idx of toBuild) {
      const cx = idx % CHUNKS_PER_SIDE;
      const cy = Math.floor(idx / CHUNKS_PER_SIDE);
      const batches = makeBatches();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ctx: any = { state: w, tiles: w.tiles, mesh, season: 'Summer', batches, x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK };
      for (const b of BUILDERS) b(ctx);
      for (const k of ['ground', 'solid', 'emissive', 'glass', 'metal', 'water', 'treeNear', 'treeFar'] as const) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const b = (batches as any)[k];
        if (b && b.totalVertexCount > 0) b.toGeometry(k === 'emissive' || k === 'glass', k === 'emissive' || k === 'glass');
      }
      releaseBatches(batches);
    }
    const chunkBuildMs = performance.now() - tBuild0;
    rows.push({
      scenario,
      simMs,
      meshMs,
      collectMs,
      sigMs,
      chunkBuildMs,
      totalMs: simMs + meshMs + collectMs + sigMs + chunkBuildMs,
      enqueuedChunks: chunks.length,
      rebuiltChunks: toBuild.length,
    });
  }
  const med = (fn: (r: BenchRow) => number): number => {
    const vals = rows.slice(1).map(fn).sort((a, b) => a - b);
    return vals[Math.floor(vals.length / 2)];
  };
  return {
    scenario,
    simMs: med((r) => r.simMs),
    meshMs: med((r) => r.meshMs),
    collectMs: med((r) => r.collectMs),
    sigMs: med((r) => r.sigMs),
    chunkBuildMs: med((r) => r.chunkBuildMs),
    totalMs: med((r) => r.totalMs),
    enqueuedChunks: med((r) => r.enqueuedChunks),
    rebuiltChunks: med((r) => r.rebuiltChunks),
  };
}

const results = [
  runScenario('straight_road_11', (w) => {
    const coords: Coord[] = [];
    for (let x = 90; x <= 100; x++) coords.push({ x, y: 85 });
    w.applyToolToTiles('civ_road', coords);
  }),
  runScenario('curved_road', (w) => {
    const plan = w.planCorridor({
      tool: 'civ_road',
      mode: 'curve',
      start: { x: 90, y: 82 },
      control: { x: 100, y: 82 },
      end: { x: 100, y: 92 },
    });
    w.applyCorridorPlan(plan, { tool: 'civ_road' });
  }),
  runScenario('curved_rail', (w) => {
    const plan = w.planCorridor({
      tool: 'civ_rail',
      mode: 'curve',
      start: { x: 90, y: 82 },
      control: { x: 100, y: 82 },
      end: { x: 100, y: 92 },
    });
    w.applyCorridorPlan(plan, { tool: 'civ_rail' });
  }),
  runScenario('bridge_span_5', (w) => {
    for (let x = 93; x <= 97; x++) {
      w.tiles[85][x].elevation = 0;
      w.tiles[85][x].terrain = 'water';
    }
    const plan = w.planCorridor({
      tool: 'civ_road',
      mode: 'straight',
      start: { x: 91, y: 85 },
      end: { x: 99, y: 85 },
    });
    w.applyCorridorPlan(plan, { tool: 'civ_road', bridgeKind: 'steel_truss' });
  }),
];

for (const r of results) {
  console.log(
    `${r.scenario.padEnd(18)} sim=${r.simMs.toFixed(2)}ms mesh=${r.meshMs.toFixed(2)}ms collect=${r.collectMs.toFixed(2)}ms sig=${r.sigMs.toFixed(2)}ms build=${r.chunkBuildMs.toFixed(2)}ms total=${r.totalMs.toFixed(2)}ms chunks=${r.rebuiltChunks}/${r.enqueuedChunks}`
  );
  console.log('ROAD_BENCH ' + JSON.stringify(r));
}
