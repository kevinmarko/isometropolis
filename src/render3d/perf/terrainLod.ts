/**
 * Terrain far LOD. A terraced natural tile is a TERRACE_SUB x TERRACE_SUB grid of quads (50 triangles before
 * strata slicing), but most of a tile is a flat tread or an evenly sloped riser. When the chunk's ground batch
 * carries LOD children (renderer chunks, see `GeoBatch.enableLod`), the full grid goes to `lodNear` and a
 * greedy-merged grid goes to `lodFar`: adjacent quads whose samples all lie within `FAR_TERRAIN_TOL` of one
 * plane collapse into a single quad. The renderer swaps the draw range at far zoom (`applyGeoLod`).
 *
 * Picking (`surfaceViewTileCorners`) and object placement (`terrainSurfaceHeightAt`) use the analytic surface
 * (`naturalTileSurface`), not this mesh, so they are unaffected; the far mesh deviates from the analytic
 * surface by at most FAR_TERRAIN_TOL (well under a pixel at far zoom). Batches without LOD children (tests,
 * tools) get the full grid only, byte-identical to before.
 *
 * Contoured cliff tiles (`gfxCliffs`) do not come through here: terrain3d cuts its own near and far meshes. Their far
 * mesh linearises each riser and can differ from the analytic surface by most of a level at a crest.
 */
import type { GeoBatch, V3 } from '../geoKit.ts';

/** Max height error (world units) of a merged far quad against the samples it replaces. Tight on purpose: the slope error over one sub-cell stays under ~2 deg, so merged quads shade like the fine grid. */
export const FAR_TERRAIN_TOL = 0.003;

/** Emits one grid quad (q00, q10, q11, q01) split along (0,0)-(1,1) when `diag`, else along (1,0)-(0,1). */
export type GridQuadEmitter = (q00: V3, q10: V3, q11: V3, q01: V3, diag: boolean) => void;

function emitFull(sub: number, P: (i: number, j: number) => V3, diag: boolean, quad: GridQuadEmitter): void {
  for (let j = 0; j < sub; j++) {
    for (let i = 0; i < sub; i++) quad(P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), diag);
  }
}

/**
 * Greedy rectangle merge of a (sub+1)^2 height grid. Returns rectangles [i0, j0, i1, j1, diag] (diag 1/0) whose
 * two triangles reproduce every covered sample within `tol`.
 */
export function mergeHeightGrid(sub: number, h: (i: number, j: number) => number, prefDiag = true, tol = FAR_TERRAIN_TOL): number[][] {
  const used = new Uint8Array(sub * sub);
  const out: number[][] = [];
  // Which diagonal (if any) makes rectangle [i0,i1]x[j0,j1] planar within tol: 1 = (0,0)-(1,1), 0 = other, -1 none
  const fit = (i0: number, j0: number, i1: number, j1: number, prefer: number): number => {
    const a = h(i0, j0), b = h(i1, j0), c = h(i1, j1), d = h(i0, j1);
    const W = i1 - i0, H = j1 - j0;
    const test = (dg: number): boolean => {
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const u = (i - i0) / W, v = (j - j0) / H;
          let lin: number;
          if (dg === 1) lin = u <= v ? a + (d - a) * v + (c - d) * u : a + (b - a) * u + (c - b) * v;
          else lin = u + v <= 1 ? a + (b - a) * u + (d - a) * v : c + (d - c) * (1 - u) + (b - c) * (1 - v);
          if (Math.abs(lin - h(i, j)) > tol) return false;
        }
      }
      return true;
    };
    if (test(prefer)) return prefer;
    if (test(1 - prefer)) return 1 - prefer;
    return -1;
  };
  for (let j0 = 0; j0 < sub; j0++) {
    for (let i0 = 0; i0 < sub; i0++) {
      if (used[j0 * sub + i0]) continue;
      // A single quad fits either diagonal exactly; 1x1 cells keep the tile's split so they match the full grid.
      let i1 = i0 + 1, j1 = j0 + 1;
      let dg = prefDiag ? 1 : 0;
      // grow right
      while (i1 < sub && !used[j0 * sub + i1]) {
        const d2 = fit(i0, j0, i1 + 1, j1, dg);
        if (d2 < 0) break;
        dg = d2;
        i1++;
      }
      // grow down (whole row span must be free)
      for (;;) {
        if (j1 >= sub) break;
        let free = true;
        for (let i = i0; i < i1; i++) if (used[j1 * sub + i]) { free = false; break; }
        if (!free) break;
        const d2 = fit(i0, j0, i1, j1 + 1, dg);
        if (d2 < 0) break;
        dg = d2;
        j1++;
      }
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) used[j * sub + i] = 1;
      out.push([i0, j0, i1, j1, dg]);
    }
  }
  return out;
}

/**
 * Emits a terraced tile's quad grid: the full grid into `g.lodNear` and the merged grid into `g.lodFar` when the
 * batch has LOD children, else the full grid into `g`. `P(i, j)` is the sample at grid (i, j); `diag` is the
 * tile's split for the full grid. Builders that write triangles without `GeoBatch.tri` must honour `g.sink`.
 */
export function emitTerraceGrid(g: GeoBatch, sub: number, diag: boolean, P: (i: number, j: number) => V3, quad: GridQuadEmitter): void {
  if (sub <= 1 || !g.lodNear || !g.lodFar || g.sink) {
    emitFull(sub, P, diag, quad);
    return;
  }
  g.sink = g.lodNear;
  try {
    emitFull(sub, P, diag, quad);
    g.sink = g.lodFar;
    const pts: V3[] = [];
    for (let j = 0; j <= sub; j++) for (let i = 0; i <= sub; i++) pts.push(P(i, j));
    const at = (i: number, j: number): V3 => pts[j * (sub + 1) + i];
    for (const [i0, j0, i1, j1, dg] of mergeHeightGrid(sub, (i, j) => at(i, j)[1], diag)) {
      quad(at(i0, j0), at(i1, j0), at(i1, j1), at(i0, j1), dg === 1);
    }
  } finally {
    g.sink = null;
  }
}
