/**
 * Offline triangle budget of the whole 3D scene: builds every chunk with the renderer's own batch layout and
 * builders, and reports per-layer triangle counts for the near and far LOD. Used by the perf regression test
 * (src/__tests__/perfBudget.test.ts) and by perf investigations; it never touches WebGL.
 */
import type { Season } from '../../types.ts';
import type { WorldState } from '../../sim/engine.ts';
import { getTerrainMeshCache } from '../../render/sprites.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '../coords3d.ts';
import type { ChunkBatches, ChunkBuildContext } from '../chunkTypes.ts';
import type { GeoBatch } from '../geoKit.ts';
import { BUILDERS, makeBatches } from '../renderer3d.ts';

export type BudgetLayer = 'ground' | 'solid' | 'emissive' | 'glass' | 'metal' | 'water' | 'trees';
export const BUDGET_LAYERS: readonly BudgetLayer[] = ['ground', 'solid', 'emissive', 'glass', 'metal', 'water', 'trees'];

export interface LayerTris {
  near: number;
  far: number;
}

export interface SceneBudget {
  layers: Record<BudgetLayer, LayerTris>;
  near: number;
  far: number;
  /** Chunks that produced at least one mesh (an upper bound on scene groups). */
  chunks: number;
  /** Meshes the renderer would create (one per non-empty batch): an upper bound on per-chunk draw calls. */
  meshes: number;
  buildMs: number;
}

const tris = (b: GeoBatch | null | undefined): number => (b ? b.pos.length / 9 : 0);

/** Near / far triangle counts of one batch, following the packed LOD layout of `GeoBatch.toGeometry`. */
export function batchLodTris(b: GeoBatch | undefined): LayerTris {
  if (!b) return { near: 0, far: 0 };
  const core = tris(b);
  return { near: core + tris(b.lodNear), far: core + tris(b.lodFar) };
}

function countBatches(b: ChunkBatches, out: SceneBudget): void {
  const add = (layer: BudgetLayer, t: LayerTris): void => {
    out.layers[layer].near += t.near;
    out.layers[layer].far += t.far;
  };
  add('ground', batchLodTris(b.ground));
  add('solid', batchLodTris(b.solid));
  add('emissive', batchLodTris(b.emissive));
  add('glass', batchLodTris(b.glass));
  add('metal', batchLodTris(b.metal));
  add('water', batchLodTris(b.water));
  const tn = batchLodTris(b.treeNear);
  const tf = batchLodTris(b.treeFar);
  add('trees', { near: tn.near, far: tf.far });
  let meshes = 0;
  for (const k of ['ground', 'solid', 'emissive', 'glass', 'metal', 'water', 'treeNear', 'treeFar'] as const) {
    const bb = b[k];
    if (bb && bb.totalVertexCount > 0) meshes++;
  }
  out.meshes += meshes;
  if (meshes > 0) out.chunks++;
}

/**
 * Builds every chunk of `state` (renderer batch layout) and returns the scene triangle budget.
 * `lod: false` builds with plain batches (no packed near/far children, like tests and tools do), which is the
 * full-detail reference the near LOD must reproduce exactly. `chunks` limits the build to those chunk indices
 * (cy * CHUNKS_PER_SIDE + cx), e.g. for a cheap reference comparison on a representative subset.
 */
export function measureSceneBudget(
  state: WorldState,
  season: Season = 'Summer',
  opts: { lod?: boolean; chunks?: readonly number[] } = {}
): SceneBudget {
  const only = opts.chunks ? new Set(opts.chunks) : null;
  const t0 = performance.now();
  const mesh = getTerrainMeshCache();
  mesh.invalidate();
  mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
  const layers = {} as Record<BudgetLayer, LayerTris>;
  for (const l of BUDGET_LAYERS) layers[l] = { near: 0, far: 0 };
  const out: SceneBudget = { layers, near: 0, far: 0, chunks: 0, meshes: 0, buildMs: 0 };
  for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
    for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
      if (only && !only.has(cy * CHUNKS_PER_SIDE + cx)) continue;
      const batches = makeBatches();
      if (opts.lod === false) {
        for (const k of ['ground', 'solid', 'emissive', 'glass', 'metal', 'water'] as const) {
          batches[k].lodNear = null;
          batches[k].lodFar = null;
        }
      }
      const ctx: ChunkBuildContext = {
        state,
        tiles: state.tiles,
        mesh,
        x0: cx * CHUNK,
        y0: cy * CHUNK,
        x1: (cx + 1) * CHUNK,
        y1: (cy + 1) * CHUNK,
        season,
        batches,
      };
      for (const b of BUILDERS) b(ctx);
      countBatches(batches, out);
    }
  }
  for (const l of BUDGET_LAYERS) {
    out.near += layers[l].near;
    out.far += layers[l].far;
  }
  out.buildMs = performance.now() - t0;
  return out;
}

export function formatSceneBudget(b: SceneBudget): string {
  const k = (n: number): string => `${(n / 1000).toFixed(1)}k`;
  const rows = BUDGET_LAYERS.map((l) => `${l.padEnd(9)} near ${k(b.layers[l].near).padStart(8)}  far ${k(b.layers[l].far).padStart(8)}`);
  rows.push(`${'TOTAL'.padEnd(9)} near ${k(b.near).padStart(8)}  far ${k(b.far).padStart(8)}  (${b.chunks} chunks, ${b.meshes} meshes, ${b.buildMs.toFixed(0)} ms)`);
  return rows.join('\n');
}
