/**
 * Traffic / Gaps overlay build benchmark on the showcase city: times the whole-map builders
 * (`buildTrafficGeometry`, `buildNetworkGapsGeometry`) and, via DataOverlays3D.update with a real WorldState as the
 * dirty source, the steady-state cost of an update that has to decide whether to rebuild.
 * Run: node node_modules/vite-node/vite-node.mjs tools/perf/overlayBuildBench.ts   (env: REPS, default 60)
 */
import * as THREE from 'three';
import { createShowcaseMetropolis } from '/src/sim/showcaseCity.ts';
import { getTerrainMeshCache } from '/src/render/sprites.ts';
import { buildNetworkGapsGeometry, buildTrafficGeometry, DataOverlays3D } from '/src/render3d/overlays3d.ts';
import { findDeadEnds, findDisconnectedBuildings } from '/src/sim/networkDiagnostics.ts';

const reps = Number(process.env.REPS ?? 60);
const state = createShowcaseMetropolis();
const mesh = getTerrainMeshCache();
mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);

function time<T>(label: string, fn: () => T): T {
  let last!: T;
  for (let i = 0; i < 10; i++) last = fn(); // warm-up
  const ms: number[] = [];
  for (let i = 0; i < reps; i++) {
    const t0 = performance.now();
    last = fn();
    ms.push(performance.now() - t0);
  }
  ms.sort((a, b) => a - b);
  console.log(`${label.padEnd(44)} median ${ms[ms.length >> 1].toFixed(3)} ms   min ${ms[0].toFixed(3)}   max ${ms[ms.length - 1].toFixed(3)}`);
  return last;
}

const tr = time('buildTrafficGeometry (whole-map scan)', () => buildTrafficGeometry(state.tiles, mesh));
console.log(`  -> ${tr.tileCount} tiles, ${tr.indices.length / 3} triangles`);
time('findDeadEnds', () => findDeadEnds(state.tiles));
time('findDisconnectedBuildings', () => findDisconnectedBuildings(state.tiles));
const gp = time('buildNetworkGapsGeometry (whole-map scan)', () => buildNetworkGapsGeometry(state.tiles, mesh));
console.log(`  -> ${gp.tileCount} quads, ${gp.indices.length / 3} triangles`);

// Steady scenarios on a static city, update() fed with the WorldState as the dirty source (frame order as main.ts:
// overlay update, then the renderer's trim). Each "frame" marks a far-away tile first, as a sim tick marks something.
function scenario(layer: 'traffic' | 'network_gaps', label: string): void {
  const world = createShowcaseMetropolis();
  const wmesh = getTerrainMeshCache();
  wmesh.invalidate();
  wmesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  world.trimRenderDirtyTiles();
  const ov = new DataOverlays3D(new THREE.Scene());
  const flags = { traffic: layer === 'traffic', landValue: false, pollution: false, network_gaps: layer === 'network_gaps' };
  let now = 100;
  const ms: number[] = [];
  for (let f = 0; f < 80; f++) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (world as any).markTileDirty(250, 250);
    now += 0.6;
    const t0 = performance.now();
    ov.update(world.tiles, wmesh, world.renderDirtyVersion, flags, now, 0.016, 128, 128, world);
    if (f >= 10) ms.push(performance.now() - t0);
    wmesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    world.trimRenderDirtyTiles();
  }
  ms.sort((a, b) => a - b);
  console.log(`${label.padEnd(52)} median ${ms[ms.length >> 1].toFixed(3)} ms  max ${ms[ms.length - 1].toFixed(3)}  stats ${JSON.stringify(ov.stats)}`);
  ov.dispose();
}
for (const layer of ['traffic', 'network_gaps'] as const) {
  scenario(layer, `[${layer}] quiet (version bumps, nothing changed)`);
}
{
  // loads change on every frame (what a sim tick does), nothing else
  const world = createShowcaseMetropolis();
  const wmesh = getTerrainMeshCache();
  wmesh.invalidate();
  wmesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  world.trimRenderDirtyTiles();
  const ov = new DataOverlays3D(new THREE.Scene());
  const flags = { traffic: true, landValue: false, pollution: false };
  const roadTiles: Array<import('/src/types.ts').Tile> = [];
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) if (world.tiles[y][x].structure === 'road' && world.tiles[y][x].trafficLoad !== undefined) roadTiles.push(world.tiles[y][x]);
  let now = 100;
  const ms: number[] = [];
  for (let f = 0; f < 80; f++) {
    for (const t of roadTiles) t.trafficLoad = Math.min(59, ((t.trafficLoad ?? 0) + 7) % 60);
    world.markTileDirty(250, 250);
    now += 0.6;
    const t0 = performance.now();
    ov.update(world.tiles, wmesh, world.renderDirtyVersion, flags, now, 0.016, 128, 128, world);
    if (f >= 10) ms.push(performance.now() - t0);
    wmesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    world.trimRenderDirtyTiles();
  }
  ms.sort((a, b) => a - b);
  console.log(`${'[traffic] loads change every frame, nothing else'.padEnd(52)} median ${ms[ms.length >> 1].toFixed(3)} ms  max ${ms[ms.length - 1].toFixed(3)}  stats ${JSON.stringify(ov.stats)}`);
  ov.dispose();
}

// Real sim: tick the showcase city with the overlays on, the way main.ts does it (overlay update before the
// renderer trims the dirty stream). Reports the cost of update() per frame, how often it rebuilt, how often the index
// had to fall back to a full re-classification, and checks the geometry on show against the whole-map reference.
const TICKS = Number(process.env.TICKS ?? 40);
for (const layer of ['traffic', 'network_gaps'] as const) {
  const world = createShowcaseMetropolis();
  const wmesh = getTerrainMeshCache();
  wmesh.invalidate();
  wmesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  world.trimRenderDirtyTiles();
  const ov = new DataOverlays3D(new THREE.Scene());
  const flags = { traffic: layer === 'traffic', landValue: false, pollution: false, network_gaps: layer === 'network_gaps' };
  const mesh3 = ov.group.children.find((m) => m.name === `overlay-${layer}`) as THREE.Mesh;
  let now = 100;
  let mismatches = 0;
  const costs: number[] = [];
  let rebuilds = 0;
  let last = mesh3.geometry;
  for (let tick = 0; tick < TICKS; tick++) {
    world.stepWorldTick();
    // a few frames per tick, as at 1x speed (1.35 s per tick)
    for (let f = 0; f < 4; f++) {
      now += 0.34;
      const t0 = performance.now();
      ov.update(world.tiles, wmesh, world.renderDirtyVersion, flags, now, 0.016, 128, 128, world);
      const ms = performance.now() - t0;
      if (mesh3.geometry !== last) {
        rebuilds++;
        last = mesh3.geometry;
        costs.push(ms);
        const ref = layer === 'traffic' ? buildTrafficGeometry(world.tiles, wmesh) : buildNetworkGapsGeometry(world.tiles, wmesh);
        const g = mesh3.geometry;
        const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.prototype.every.call(a, (v: number, i: number) => v === b[i]);
        if (!same(g.getAttribute('position').array as Float32Array, ref.positions) || !same(g.getAttribute('color').array as Float32Array, ref.colors) || !same(g.index!.array as Uint32Array, ref.indices)) mismatches++;
      }
      wmesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
      world.trimRenderDirtyTiles(); // the renderer's trim
    }
  }
  costs.sort((a, b) => a - b);
  console.log(
    `sim ${layer.padEnd(12)} ${TICKS} ticks x4 frames: ${rebuilds} rebuilds, median rebuild-frame ${costs.length ? costs[costs.length >> 1].toFixed(3) : '-'} ms, ` +
      `index: ${ov.index.incrementalSyncs} incremental, ${ov.index.fullRescans} full rescans, geometry mismatches vs whole-map: ${mismatches}; stats ${JSON.stringify(ov.stats)}, epoch ${ov.index.epoch}`
  );
  ov.dispose();
}
