/**
 * Whole-map chunk build benchmark: builds every chunk of the showcase city with the renderer's own batch layout
 * and builders (like perf/sceneBudget.ts), times each builder, packs every batch with `toGeometry`, and hashes
 * every attribute of every geometry (FNV-1a over the raw float bits).
 *
 * The hash is the "did the output change?" check: a pure performance change must keep it identical. A visual
 * change is expected to change it.
 *
 * Run (from the repo root, or the root of any checkout; vite-node only serves files under its root):
 *   node node_modules/vite-node/vite-node.mjs tools/perf/chunkBuildBench.ts
 * Env: PASSES (default 3; pass 0 is a JIT warm-up), SEASON (default Summer), RELEASE=0 (skip releaseBatches, so every
 * chunk allocates fresh slabs).
 * Output: one human line and one `BENCH {json}` line per pass (tools/perf/abCompare.mjs parses the JSON).
 * Used by the /perf-profile skill (.claude/skills/perf-profile/SKILL.md).
 */
import { createShowcaseMetropolis } from '/src/sim/showcaseCity.ts';
import { getTerrainMeshCache } from '/src/render/sprites.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '/src/render3d/coords3d.ts';
import { BUILDERS, makeBatches, releaseBatches } from '/src/render3d/renderer3d.ts';

const STEP_NAMES = ['terrain', 'water', 'roads', 'buildings', 'vegetation'];
const BATCH_KEYS = ['ground', 'solid', 'emissive', 'glass', 'metal', 'water', 'treeNear', 'treeFar'] as const;

const passes = Number(process.env.PASSES ?? 3);
const releaseOn = process.env.RELEASE !== '0';
const season = (process.env.SEASON ?? 'Summer') as 'Spring' | 'Summer' | 'Autumn' | 'Winter';
const t0 = performance.now();
const state = createShowcaseMetropolis();
console.log(`world built in ${(performance.now() - t0).toFixed(0)} ms; ${passes} passes, season ${season}`);
if (BUILDERS.length !== STEP_NAMES.length) console.log(`note: ${BUILDERS.length} builders, names may be off`);

for (let pass = 0; pass < passes; pass++) {
  const mesh = getTerrainMeshCache();
  mesh.invalidate();
  let s = performance.now();
  mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
  const meshCacheMs = performance.now() - s;
  const steps = new Array<number>(BUILDERS.length).fill(0);
  let toGeometryMs = 0;
  let hash = 2166136261 | 0;
  let verts = 0;
  let worstMs = 0;
  let worstChunk = -1;
  for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
    for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
      const batches = makeBatches();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ctx: any = {
        state, tiles: state.tiles, mesh, season, batches,
        x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK,
      };
      const c0 = performance.now();
      for (let i = 0; i < BUILDERS.length; i++) {
        s = performance.now();
        BUILDERS[i](ctx);
        steps[i] += performance.now() - s;
      }
      s = performance.now();
      for (const k of BATCH_KEYS) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const b = (batches as any)[k];
        if (!b || b.totalVertexCount === 0) continue;
        const win = k === 'emissive' || k === 'glass';
        const g = b.toGeometry(win, win);
        if (!g) continue;
        verts += g.attributes.position.count;
        for (const name of Object.keys(g.attributes).sort()) {
          const a = g.attributes[name].array as Float32Array;
          const u = new Uint32Array(a.buffer, a.byteOffset, a.byteLength / 4);
          for (let q = 0; q < u.length; q++) hash = Math.imul(hash ^ u[q], 16777619);
          hash = Math.imul(hash ^ u.length, 16777619);
        }
      }
      // The renderer hands the batch buffers back to the slab pool once the meshes exist (releaseBatches); RELEASE=0
      // measures the old allocate-fresh-per-chunk behaviour.
      if (releaseOn) releaseBatches(batches);
      toGeometryMs += performance.now() - s;
      const cm = performance.now() - c0;
      if (cm > worstMs) { worstMs = cm; worstChunk = cy * CHUNKS_PER_SIDE + cx; }
    }
  }
  const total = steps.reduce((a, b) => a + b, 0) + toGeometryMs;
  const rec: Record<string, number | string> = { pass, meshCacheMs, toGeometryMs, totalMs: total, worstChunkMs: worstMs, worstChunk, verts };
  STEP_NAMES.forEach((n, i) => (rec[`${n}Ms`] = steps[i] ?? 0));
  rec.hash = (hash >>> 0).toString(16).padStart(8, '0');
  const f = (n: number): string => n.toFixed(0);
  console.log(
    `pass ${pass}: ` + STEP_NAMES.map((n, i) => `${n} ${f(steps[i] ?? 0)}`).join(' | ') +
      ` | toGeometry ${f(toGeometryMs)} | total ${f(total)} ms | worst chunk ${f(worstMs)} ms (#${worstChunk}) | ${(verts / 1e6).toFixed(2)}M verts | hash ${rec.hash}`
  );
  console.log('BENCH ' + JSON.stringify(rec));
}
