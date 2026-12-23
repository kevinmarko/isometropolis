/**
 * Hills and cliffs (`gfxCliffs`). A terrace riser is much narrower than the terrain's sample spacing, so on a cliff
 * running diagonally the mesh stepped over it: alternate facets faced +X and +Z, one in shade and one in sun, a chain
 * of dark and pale diamonds. The mesh is now cut along the riser lines of the smooth field.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { getClimateTerrainPalette } from '../render3d/climatePalettes.ts';
import { CHUNK, hash01 } from '../render3d/coords3d.ts';
import { GeoBatch, type RGB } from '../render3d/geoKit.ts';
import { applyHillTint, buildTerrainChunk, cliffEdgeColours, cliffPalette } from '../render3d/terrain3d.ts';
import { naturalTileSurface, terrainSurfaceHeightAt, TERRACE_SUB } from '../render3d/terrainField.ts';
import { WorldState } from '../sim/engine.ts';
import { ctxFor, resetTile } from './helpers/render3dProbe.ts';

const CX = 6, CY = 6; // the chunk under test: tiles 96..111
const X0 = CX * CHUNK, Y0 = CY * CHUNK;

const setFlag = (v: boolean | undefined): void => {
  (globalThis as { __perfAB?: { gfxCliffs?: boolean } }).__perfAB = v === undefined ? undefined : { gfxCliffs: v };
};
afterEach(() => setFlag(undefined));

let world: WorldState;
let mesh: TerrainMeshCache;
beforeAll(() => {
  world = new WorldState();
  // Open hill country with one straight cliff running across the chunk at a slant to the grid (2 along, 1 down)
  for (let y = Y0 - 8; y < Y0 + CHUNK + 8; y++) {
    for (let x = X0 - 8; x < X0 + CHUNK + 8; x++) {
      const t = world.tiles[y][x];
      resetTile(t);
      t.terrain = 'hill';
      t.elevation = x - X0 + 2 * (y - Y0) < 1.5 * CHUNK ? 3 : 1;
    }
  }
  mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
}, 60_000);

type Tri = number[][];
function triangles(g: GeoBatch): Tri[] {
  const p = g.pos, out: Tri[] = [];
  for (let v = 0; v < p.length / 3; v += 3) out.push([0, 1, 2].map((i) => [p[(v + i) * 3], p[(v + i) * 3 + 1], p[(v + i) * 3 + 2]]));
  return out;
}

function buildGround(): GeoBatch {
  const ctx = ctxFor(world, mesh, CX, CY);
  buildTerrainChunk(ctx);
  return ctx.batches.ground;
}

/** Downhill direction of the test cliff, in degrees from +X toward +Z. */
const DOWNHILL = (Math.atan2(2, 1) * 180) / Math.PI;

/** Share of the steep face area (by geometry, not by the drawn normal) that faces downhill, not a grid direction. */
function alignedShare(g: GeoBatch): number {
  let all = 0, aligned = 0;
  for (const [a, b, c] of triangles(g)) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(n[0], n[1], n[2]);
    if (len < 1e-9 || Math.abs(n[1]) / len > 0.6) continue; // treads and gentle slopes
    const degrees = (Math.atan2(n[2], n[0]) * 180) / Math.PI;
    all += len;
    if (Math.abs(degrees - DOWNHILL) < 15) aligned += len;
  }
  expect(all).toBeGreaterThan(1);
  return aligned / all;
}

describe('cliffs cut along the riser lines', () => {
  it('turns the rock faces of a slanting cliff downhill, where the grid mesh stepped between grid directions', () => {
    setFlag(false);
    const before = alignedShare(buildGround());
    setFlag(true);
    const after = alignedShare(buildGround());
    expect(after).toBeGreaterThan(0.9);
    expect(before).toBeLessThan(0.6);
  });

  it('keeps the sample grid picking reads, and passes through its samples', () => {
    for (let ty = Y0; ty < Y0 + CHUNK; ty++) {
      for (let tx = X0; tx < X0 + CHUNK; tx++) {
        setFlag(false);
        const off = naturalTileSurface(mesh, world.tiles, tx, ty, true);
        expect(off.contour).toBeUndefined();
        expect(off.exactAt).toBeUndefined();
        const samples: number[] = [];
        for (let j = 0; j <= off.sub; j++) for (let i = 0; i <= off.sub; i++) samples.push(off.sample(i, j));
        setFlag(true);
        const on = naturalTileSurface(mesh, world.tiles, tx, ty, true);
        expect(on.sub).toBe(off.sub);
        let k = 0;
        for (let j = 0; j <= on.sub; j++) for (let i = 0; i <= on.sub; i++) expect(on.sample(i, j)).toBe(samples[k++]);
      }
    }
    let onGrid = 0;
    for (const tri of triangles(buildGround())) {
      for (const [x, y, z] of tri) {
        const gx = x * TERRACE_SUB, gz = z * TERRACE_SUB;
        // strictly inside a tile: on a tile edge two tiles share the point, checked below
        if (Math.abs(gx - Math.round(gx)) > 1e-9 || Math.abs(gz - Math.round(gz)) > 1e-9 || x % 1 === 0 || z % 1 === 0) continue;
        // strata slicing adds vertices part-way up a face; the mesh's own vertices are the ones on the surface
        if (Math.abs(y - terrainSurfaceHeightAt(mesh, world.tiles, x, z)) < 1e-4) onGrid++;
      }
    }
    expect(onGrid).toBeGreaterThan(200);
  });

  it('covers each tile once: no holes and no ground folded over itself', () => {
    const area = new Map<string, number>();
    for (const [a, b, c] of triangles(buildGround())) {
      // twice the area seen from above; walls have none
      const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      const key = `${Math.floor((a[0] + b[0] + c[0]) / 3)},${Math.floor((a[2] + b[2] + c[2]) / 3)}`;
      if (up > 0) area.set(key, (area.get(key) ?? 0) + up / 2);
    }
    const wrong: string[] = [];
    for (let ty = Y0; ty < Y0 + CHUNK; ty++) {
      for (let tx = X0; tx < X0 + CHUNK; tx++) {
        const got = area.get(`${tx},${ty}`) ?? 0;
        if (Math.abs(got - 1) > 1e-3) wrong.push(`${tx},${ty}: ${got.toFixed(4)}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('places things on the drawn riser, so overlays, previews and objects do not sink into a crest', () => {
    const tris = triangles(buildGround());
    const meshY = (x: number, z: number): number => {
      let best = -Infinity;
      for (const [a, b, c] of tris) {
        const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
        if (Math.abs(d) < 1e-10) continue;
        const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d;
        const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
        if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
        best = Math.max(best, u * a[1] + v * b[1] + (1 - u - v) * c[1]);
      }
      return best;
    };
    let placedWorst = 0, gridWorst = 0;
    for (let k = 0; k < 600; k++) {
      const x = X0 + 1 + hash01(k, 1, 7) * (CHUNK - 2), z = Y0 + 1 + hash01(k, 2, 7) * (CHUNK - 2);
      const y = meshY(x, z);
      setFlag(true);
      placedWorst = Math.max(placedWorst, Math.abs(y - terrainSurfaceHeightAt(mesh, world.tiles, x, z)));
      setFlag(false); // flag off reads the sample grid, which is the same either way
      gridWorst = Math.max(gridWorst, Math.abs(y - terrainSurfaceHeightAt(mesh, world.tiles, x, z)));
    }
    expect(gridWorst).toBeGreaterThan(0.1);
    expect(placedWorst).toBeLessThan(0.08);
  });

  it('leaves no cracks between neighbouring tiles', () => {
    // every triangle edge lying on a tile line, from either side of it
    const edges = new Map<string, [number[][], number[][]]>();
    for (const tri of triangles(buildGround())) {
      for (let e = 0; e < 3; e++) {
        const a = tri[e], b = tri[(e + 1) % 3], c = tri[(e + 2) % 3];
        for (const axis of [0, 2]) {
          const along = 2 - axis;
          const line = Math.round(a[axis]);
          if (Math.abs(a[axis] - line) > 1e-9 || Math.abs(b[axis] - line) > 1e-9 || Math.abs(c[axis] - line) < 1e-9) continue;
          if (Math.abs(a[along] - b[along]) < 1e-9) continue;
          const key = `${axis}:${line}:${Math.floor(Math.min(a[along], b[along]) + 1e-9)}`;
          let sides = edges.get(key);
          if (!sides) edges.set(key, (sides = [[], []]));
          const [p, q] = a[along] < b[along] ? [a, b] : [b, a];
          sides[c[axis] < line ? 0 : 1].push([p[along], p[1], q[along], q[1]]);
        }
      }
    }
    const heightAt = (segments: number[][], u: number): number | null => {
      for (const [u0, y0, u1, y1] of segments) if (u > u0 - 1e-9 && u < u1 + 1e-9) return y0 + ((y1 - y0) * (u - u0)) / (u1 - u0);
      return null;
    };
    let compared = 0, worst = 0;
    for (const [a, b] of edges.values()) {
      for (const [u0, , u1] of [...a, ...b]) {
        const mid = (u0 + u1) / 2;
        const ha = heightAt(a, mid), hb = heightAt(b, mid);
        if (ha === null || hb === null) continue;
        compared++;
        worst = Math.max(worst, Math.abs(ha - hb));
      }
    }
    expect(compared).toBeGreaterThan(300);
    expect(worst).toBeLessThan(0.005);
  });

  it('draws a lighter mesh at far zoom, and the same near mesh with or without the far one', () => {
    const plain = buildGround().pos.length;
    const ctx = ctxFor(world, mesh, CX, CY);
    ctx.batches.ground.enableLod();
    buildTerrainChunk(ctx);
    const g = ctx.batches.ground;
    expect(g.pos.length + g.lodNear!.pos.length).toBe(plain);
    expect(g.lodFar!.pos.length).toBeLessThan(g.lodNear!.pos.length * 0.8);
  });
});

describe('hillside colour', () => {
  const lum = (c: RGB): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

  it('uses darker rock than the pale limestone, so cliffs do not glow under moonlight', () => {
    const pal = getClimateTerrainPalette('temperate');
    const rock = cliffPalette(pal);
    for (let i = 0; i < 4; i++) expect(lum(rock.strata[i])).toBeLessThan(lum(pal.strata[i]) * 0.75);
    expect(cliffPalette(pal)).toBe(rock);
  });

  it('gives a riser turf edges on grass, and the ground\'s own colour on rock, snow and sand', () => {
    const turf: RGB = [0.08, 0.2, 0.04], dry: RGB = [0.3, 0.34, 0.08];
    const grass = cliffEdgeColours([0.18, 0.36, 0.07], turf, dry);
    expect(grass).toEqual({ lip: turf, rim: dry });
    const bare: RGB[] = [[0.3, 0.27, 0.23], [0.85, 0.89, 0.93], [0.7, 0.55, 0.25]];
    for (const ground of bare) {
      const { lip, rim } = cliffEdgeColours(ground, turf, dry);
      for (const c of [lip, rim]) expect(c[1] / c[0]).toBeCloseTo(ground[1] / ground[0], 1);
      expect(lum(lip)).toBeLessThan(lum(ground));
    }
  });

  it('breaks big hillsides into broad darker and paler patches, but not under snow or with the flag off', () => {
    const pal = getClimateTerrainPalette('temperate');
    const base = pal.hill;
    let lo = 9, hi = 0, jump = 0, prev = -1;
    for (let y = 0; y < 256; y += 3) {
      prev = -1;
      for (let x = 0; x < 256; x++) {
        const l = lum(applyHillTint(base, x, y, 1 + (hash01(y, 0, 1) < 0.5 ? 0 : 1), pal, 'Summer', true));
        lo = Math.min(lo, l);
        hi = Math.max(hi, l);
        if (prev >= 0) jump = Math.max(jump, Math.abs(l - prev));
        prev = l;
      }
    }
    expect(hi - lo).toBeGreaterThan(lum(base) * 0.3);
    expect(jump).toBeLessThan((hi - lo) * 0.45); // patches many tiles across, not speckle
    expect(applyHillTint(base, 40, 40, 2, pal, 'Winter', true)).toBe(base);
    setFlag(false);
    expect(applyHillTint(base, 40, 40, 2, pal, 'Summer', true)).toBe(base);
  });
});
