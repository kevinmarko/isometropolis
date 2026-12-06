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

// Terrain edits: every frame the ground of one tile is raised or lowered (a building site levelling its pad), then the
// terrain mesh follows and update() runs. "Near roads" edits tiles next to roads: the layers must rebuild, and the
// median is the cost of a rebuild frame. "Far" edits land far from every road: the layers skip. The geometry on show is
// compared to the whole-map reference after the run.
{
  type T = import('/src/types.ts').Tile;
  for (const where of ['near roads', 'far from roads'] as const) {
    for (const layer of ['traffic', 'network_gaps'] as const) {
      const world = createShowcaseMetropolis();
      const wmesh = getTerrainMeshCache();
      wmesh.invalidate();
      wmesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
      world.trimRenderDirtyTiles();
      const ov = new DataOverlays3D(new THREE.Scene());
      const flags = { traffic: layer === 'traffic', landValue: false, pollution: false, network_gaps: layer === 'network_gaps' };
      const m3 = ov.group.children.find((m) => m.name === `overlay-${layer}`) as THREE.Mesh;
      const picks: T[] = [];
      if (where === 'near roads') {
        for (let y = 1; y < 255 && picks.length < 40; y++) {
          for (let x = 1; x < 255 && picks.length < 40; x += 7) {
            const t = world.tiles[y][x];
            const nb = [world.tiles[y][x + 1], world.tiles[y + 1][x], world.tiles[y][x - 1], world.tiles[y - 1][x]];
            if (t.structure === 'none' && t.zone === 'none' && t.terrain !== 'water' && t.terrain !== 'deep_water' && t.elevation > 0 && nb.some((n) => n.structure === 'road')) picks.push(t);
          }
        }
      } else {
        for (let y = 250; y > 200 && picks.length < 40; y--) for (let x = 250; x > 200 && picks.length < 40; x += -3) {
          const t = world.tiles[y][x];
          if (t.structure === 'none' && t.zone === 'none' && t.terrain !== 'water' && t.terrain !== 'deep_water' && t.elevation > 0) picks.push(t);
        }
      }
      let now = 100;
      const ms: number[] = [];
      const rebuildMs: number[] = [];
      for (let f = 0; f < 80; f++) {
        const t = picks[f % picks.length];
        t.elevation += (f / picks.length) % 2 < 1 ? 1 : -1;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (world as any).markTileDirty(t.x, t.y);
        wmesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
        now += 0.6;
        const before = ov.stats.rebuilds;
        const t0 = performance.now();
        ov.update(world.tiles, wmesh, world.renderDirtyVersion, flags, now, 0.016, 128, 128, world);
        const dt = performance.now() - t0;
        if (f >= 10) {
          ms.push(dt);
          if (ov.stats.rebuilds !== before) rebuildMs.push(dt);
        }
        world.trimRenderDirtyTiles();
      }
      const ref = layer === 'traffic' ? buildTrafficGeometry(world.tiles, wmesh) : buildNetworkGapsGeometry(world.tiles, wmesh);
      const g = m3.geometry;
      const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.prototype.every.call(a, (v: number, i: number) => v === b[i]);
      const ok = same(g.getAttribute('position').array as Float32Array, ref.positions) && same(g.getAttribute('color').array as Float32Array, ref.colors) && same(g.index!.array as Uint32Array, ref.indices);
      ms.sort((a, b) => a - b);
      rebuildMs.sort((a, b) => a - b);
      console.log(
        `${`[${layer}] terrain edit ${where}`.padEnd(52)} median ${ms[ms.length >> 1].toFixed(3)} ms  rebuild-frame median ${rebuildMs.length ? rebuildMs[rebuildMs.length >> 1].toFixed(3) : '-'} ms  ` +
          `stats ${JSON.stringify(ov.stats)}  matches whole-map: ${ok}`
      );
      ov.dispose();
    }
  }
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
