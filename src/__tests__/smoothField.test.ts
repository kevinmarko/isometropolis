/**
 * Smooth terrain field (src/render3d/smoothField.ts) behind the terraced natural surface. Diagonal cliffs used to be
 * drawn as a sawtooth of strata blocks: separable Catmull-Rom interpolation added a one-tile ripple to a cliff that
 * runs diagonally to the grid, and terraceH turned each ripple into a tooth. The Gaussian field keeps a diagonal ramp
 * a diagonal ramp, never overshoots, and stays bit-identical across tile edges.
 */
import { describe, expect, it } from 'vitest';
import { GAUSS_K0, GAUSS_SPAN, smoothWindowAt } from '../render3d/smoothField.ts';
import { naturalTileSurface, TERRACE_SUB } from '../render3d/terrainField.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { MAP_SIZE, Tile } from '../types.ts';

/** Window of vertex heights for a tile whose corner is at vertex (0, 0): win[j][i] = h(GAUSS_K0 + i, GAUSS_K0 + j). */
function windowOf(h: (vx: number, vz: number) => number): Float64Array {
  const w = new Float64Array(GAUSS_SPAN * GAUSS_SPAN);
  for (let j = 0; j < GAUSS_SPAN; j++) for (let i = 0; i < GAUSS_SPAN; i++) w[j * GAUSS_SPAN + i] = h(GAUSS_K0 + i, GAUSS_K0 + j);
  return w;
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

describe('smooth terrain field (smoothField.ts)', () => {
  it('returns a flat window exactly and never overshoots the vertex heights', () => {
    const flat = windowOf(() => 3.25);
    for (const [fx, fz] of [[0, 0], [0.3, 0.7], [1, 1], [0.5, 0.5]]) expect(smoothWindowAt(flat, fx, fz)).toBe(3.25);
    const r = rng(11);
    for (let n = 0; n < 200; n++) {
      const vals = Array.from({ length: GAUSS_SPAN * GAUSS_SPAN }, () => Math.floor(r() * 6));
      const win = Float64Array.from(vals);
      const lo = Math.min(...vals), hi = Math.max(...vals);
      const h = smoothWindowAt(win, r(), r());
      expect(h).toBeGreaterThanOrEqual(lo - 1e-12);
      expect(h).toBeLessThanOrEqual(hi + 1e-12);
    }
  });

  it('keeps a diagonal cliff straight: on a staircase in x + z, height depends only on x + z', () => {
    // A 4-level cliff along the diagonal, as integer tile elevations make it: vertex height steps with vx + vz
    const cliff = (vx: number, vz: number): number => (vx + vz <= 0 ? 5 : vx + vz >= 2 ? 1 : 3);
    const win = windowOf(cliff);
    let worst = 0;
    // Points on the same diagonal line (constant fx + fz) must get the same height
    for (let k = 0; k <= 20; k++) {
      const sum = (k / 20) * 2;
      const ref = smoothWindowAt(win, Math.min(1, sum), Math.max(0, sum - 1));
      for (let t = 0; t <= 10; t++) {
        const fx = Math.max(0, sum - 1) + ((Math.min(1, sum) - Math.max(0, sum - 1)) * t) / 10;
        worst = Math.max(worst, Math.abs(smoothWindowAt(win, fx, sum - fx) - ref));
      }
    }
    // Measured 0.0025. The old [1 2 1]^2 blur + separable Catmull-Rom field gave 0.026 here: with a riser 0.09
    // levels wide, that moved each riser by ~30% of its width once per tile (the sawtooth).
    expect(worst).toBeLessThan(0.005);
  });

  it('is bit-identical across shared tile edges for arbitrary real vertex heights', () => {
    // Real-valued heights (not multiples of 0.25) so rounding differences between the two tiles would show
    const r = rng(23);
    const G = 40;
    const grid = Array.from({ length: G * G }, () => r() * 7);
    const vh = (vx: number, vz: number): number => grid[vz * G + vx];
    const win = (tx: number, tz: number): Float64Array => {
      const w = new Float64Array(GAUSS_SPAN * GAUSS_SPAN);
      for (let j = 0; j < GAUSS_SPAN; j++) for (let i = 0; i < GAUSS_SPAN; i++) w[j * GAUSS_SPAN + i] = vh(tx + GAUSS_K0 + i, tz + GAUSS_K0 + j);
      return w;
    };
    let n = 0;
    for (let tz = 5; tz < 30; tz++) {
      for (let tx = 5; tx < 30; tx++) {
        const a = win(tx, tz), east = win(tx + 1, tz), south = win(tx, tz + 1);
        for (let k = 0; k <= 10; k++) {
          const f = k / 10;
          expect(smoothWindowAt(a, 1, f)).toBe(smoothWindowAt(east, 0, f));
          expect(smoothWindowAt(a, f, 1)).toBe(smoothWindowAt(south, f, 0));
          n += 2;
        }
      }
    }
    expect(n).toBe(25 * 25 * 22);
  });

  it('neighbouring tiles produce bit-identical heights along every shared edge (no cracks)', () => {
    const r = rng(5);
    const tiles: Tile[][] = [];
    for (let y = 0; y < MAP_SIZE; y++) {
      const row: Tile[] = [];
      for (let x = 0; x < MAP_SIZE; x++) {
        const e = Math.max(1, Math.min(6, Math.round(3 + 2 * Math.sin(x * 0.31) * Math.cos(y * 0.23) + (r() - 0.5) * 2)));
        row.push({ x, y, elevation: e, terrain: 'hill', structure: 'none', zone: 'none', level: 0, hp: 0, maxHp: 0 } as unknown as Tile);
      }
      tiles.push(row);
    }
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);
    const edgeH = (tx: number, ty: number, side: 'E' | 'W' | 'N' | 'S', k: number): number => {
      // height at fraction k/TERRACE_SUB along the given edge, via the tile's own sample grid
      const s = naturalTileSurface(mesh, tiles, tx, ty);
      const n = s.sub;
      const at = (fi: number, fj: number): number => {
        // a sub-1 tile is planar: interpolate its corners along the edge
        if (n === 1) {
          const a = s.sample(Math.floor(fi), Math.floor(fj));
          const b = s.sample(Math.ceil(fi), Math.ceil(fj));
          const t = fi % 1 || fj % 1;
          return a + (b - a) * t;
        }
        return s.sample(fi, fj);
      };
      const f = (k / TERRACE_SUB) * n;
      if (side === 'E') return at(n, f);
      if (side === 'W') return at(0, f);
      if (side === 'S') return at(f, n);
      return at(f, 0);
    };
    let checked = 0;
    for (let ty = 100; ty < 116; ty++) {
      for (let tx = 100; tx < 116; tx++) {
        for (let k = 0; k <= TERRACE_SUB; k++) {
          const sE = naturalTileSurface(mesh, tiles, tx, ty).sub;
          const sW = naturalTileSurface(mesh, tiles, tx + 1, ty).sub;
          // compare only where both tiles sample this edge point (sub-5 grids, or the corners of a sub-1 tile)
          if ((sE === TERRACE_SUB && sW === TERRACE_SUB) || k === 0 || k === TERRACE_SUB) {
            expect(edgeH(tx, ty, 'E', k)).toBe(edgeH(tx + 1, ty, 'W', k));
            checked++;
          }
          const sS = naturalTileSurface(mesh, tiles, tx, ty + 1).sub;
          if ((sE === TERRACE_SUB && sS === TERRACE_SUB) || k === 0 || k === TERRACE_SUB) {
            expect(edgeH(tx, ty, 'S', k)).toBe(edgeH(tx, ty + 1, 'N', k));
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});
