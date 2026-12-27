/**
 * The finishing pass every world-style design gets: yard life on the free ground, things on the flat roofs, and
 * chimneys, dormers and rooflights on the pitched ones, each in its district's manner.
 *
 * It runs after the builder and reads the geometry the builder has just written, so a prop only goes where there is
 * clear ground or a clear stretch of roof. Everything is near-only (`detail()`), deterministic (lot position), and
 * nothing is added to an abandoned or damaged lot.
 */
import type { GeoBatch, RGB, V3 } from '../../geoKit.ts';
import { mix, rgb, shade } from '../../geoKit.ts';
import { Frame, Lot, detail, hash01 } from '../kit.ts';
import { PRI_HELPER, withStyle } from './shared.ts';
import type { LaterFace } from './shared.ts';

type LotBuilder = (lot: Lot) => void;

/* ------------------------------------------------------------------------------------------ */
/* Wrapping                                                                                    */
/* ------------------------------------------------------------------------------------------ */

interface Entry {
  name: string;
  theme: string;
  fn: LotBuilder;
}

const dressedWrappers = new WeakSet<LotBuilder>();
const dressedByBuilder = new WeakMap<LotBuilder, Map<string, LotBuilder>>();

/** Wrap a catalog entry's builder so it gets the district's finishing pass. */
export function dressEntry<T extends Entry>(entry: T): T {
  const build = entry.fn;
  if (dressedWrappers.has(build)) return entry;
  const theme = entry.theme;
  const key = `${theme}\0${entry.name}`;
  const hit = dressedByBuilder.get(build)?.get(key);
  if (hit) return { ...entry, fn: hit };
  const nameSeed = [...entry.name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 9973;
  const fn: LotBuilder = (lot) => {
    const boarded = lot.abandoned || lot.damaged;
    const marks = batchesOf(lot.f).map((b) => b.vertexCount);
    const farMarks = farBatchesOf(lot.f).map((b) => b.vertexCount);
    const seed = (lot.tx * 193 + lot.ty * 89 + nameSeed) >>> 0;
    const queue: LaterFace[] = [];
    withStyle({ theme, hu: lot.hu, hv: lot.hv, seed, queue }, () => build(lot));
    finish(lot, theme, seed, marks, farMarks, queue, boarded);
  };
  dressedWrappers.add(fn);
  let byKey = dressedByBuilder.get(build);
  if (!byKey) {
    byKey = new Map();
    dressedByBuilder.set(build, byKey);
  }
  byKey.set(key, fn);
  // `tools/designSheet.mjs` files each design under the source file of its builder; keep that for the wrapper.
  const registry = (globalThis as { __dsFns?: Map<unknown, unknown> }).__dsFns;
  const known = registry?.get(build);
  if (known) registry!.set(fn, known);
  return { ...entry, fn };
}

/* ------------------------------------------------------------------------------------------ */
/* What the builder drew                                                                       */
/* ------------------------------------------------------------------------------------------ */

function batchesOf(f: Frame): GeoBatch[] {
  const out: GeoBatch[] = [];
  for (const b of [f.b.s, f.b.g, f.b.m, f.b.e]) {
    out.push(b);
    if (b.lodNear) out.push(b.lodNear);
  }
  if (f.b.treeNear) out.push(f.b.treeNear);
  return out;
}

function farBatchesOf(f: Frame): GeoBatch[] {
  const out: GeoBatch[] = [];
  for (const b of [f.b.s, f.b.g, f.b.m, f.b.e]) {
    out.push(b);
    if (b.lodFar) out.push(b.lodFar);
  }
  return out;
}

/** Height of the highest thing the far LOD shows of this design: nothing added here may rise far above it. */
function farTop(f: Frame, farMarks: readonly number[]): number {
  let top = 0;
  farBatchesOf(f).forEach((b, i) => {
    const pos = b.pos;
    for (let k = (farMarks[i] ?? 0) * 3 + 1; k < pos.length; k += 3) top = Math.max(top, pos[k] - f.y0);
  });
  return top;
}

interface Hit {
  y: number;
  /** The up component of the face's unit normal. */
  ny: number;
  /** Which surveyed face was hit, for `corners` and `colour`. */
  id: number;
  /** Footprints (du, dv pairs) already found blocked at this point; see `flatRoof`. */
  full?: number[];
}

const CELL = 0.035;

/** Working arrays shared by every survey: a chunk rebuild runs hundreds in a row, and only one is ever live. */
const pool = {
  data: new Float64Array(0),
  range: new Int32Array(0),
  list: new Int32Array(0),
  top: new Float32Array(0),
  start: new Int32Array(0),
  fill: new Int32Array(0),
  /** `Planes`: the indexed faces. */
  faces: new Float64Array(8192),
};

function sized<T extends Float64Array | Float32Array | Int32Array>(have: T, need: number): T {
  return have.length >= need ? have : (new (have.constructor as new (n: number) => T)(need * 2));
}

/**
 * What the builder drew, seen from above on a fine grid. This runs on every chunk rebuild, so it keeps its data in
 * flat arrays: one record per upward face, and per grid cell the ids of the upward faces over it, in drawing order.
 */
class Survey {
  private readonly nu: number;
  private readonly nv: number;
  /** Highest point of anything, per cell. */
  private readonly top: Float32Array;
  /** `list[start[cell] .. start[cell + 1]]` are the upward faces over a cell. */
  private readonly start: Int32Array;
  private readonly list: Int32Array;
  /** Per upward face: corners (u, y, v) x 3 in lot coordinates, minU maxU minV maxV, normal's y, colour, maxY. */
  private readonly data: Float64Array;
  /** Some face slopes like a pitched roof. Without one `slopeAt` can find nothing. */
  sloped = false;
  /** Bounds of the level faces high enough to be a roof deck (empty when `deck.u0 > deck.u1`). */
  readonly deck = { u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity };

  constructor(f: Frame, private readonly hu: number, private readonly hv: number, batches: readonly GeoBatch[], marks: readonly number[]) {
    this.nu = Math.ceil((hu * 2) / CELL);
    this.nv = Math.ceil((hv * 2) / CELL);
    const nu = this.nu;
    const cells = nu * this.nv;
    const top = (pool.top = sized(pool.top, cells));
    top.fill(0, 0, cells);
    this.top = top;
    let most = 0;
    for (let bi = 0; bi < batches.length; bi++) most += Math.max(0, Math.floor(batches[bi].pos.length / 9 - (marks[bi] ?? 0) / 3));
    const data = (pool.data = sized(pool.data, most * STRIDE));
    this.data = data;
    const range = (pool.range = sized(pool.range, most * 4));
    const start = (pool.start = sized(pool.start, cells + 1));
    start.fill(0, 0, cells + 1);
    let n = 0;
    for (let bi = 0; bi < batches.length; bi++) n = this.read(f, batches[bi], (marks[bi] ?? 0) * 3, n, range, start);
    for (let k = 0; k < cells; k++) start[k + 1] += start[k];
    this.start = start;
    const list = (pool.list = sized(pool.list, start[cells]));
    this.list = list;
    const fill = (pool.fill = sized(pool.fill, cells));
    for (let k = 0; k < cells; k++) fill[k] = start[k];
    for (let t = 0; t < n; t++) {
      for (let j = range[t * 4 + 2]; j <= range[t * 4 + 3]; j++) {
        for (let k = j * nu + range[t * 4]; k <= j * nu + range[t * 4 + 1]; k++) list[fill[k]++] = t;
      }
    }
  }

  /** Record one batch's new faces from number `n` up; returns the next free number. */
  private read(f: Frame, batch: GeoBatch, from: number, n: number, range: Int32Array, start: Int32Array): number {
    const nu = this.nu;
    const nv = this.nv;
    const hu = this.hu;
    const hv = this.hv;
    const top = this.top;
    const data = this.data;
    const pos = batch.pos;
    const col = batch.col;
    const { cx, cz, y0, Ux, Uz, Vx, Vz } = f;
    for (let i = from; i + 8 < pos.length; i += 9) {
        const x0 = pos[i] - cx;
        const z0 = pos[i + 2] - cz;
        const x1 = pos[i + 3] - cx;
        const z1 = pos[i + 5] - cz;
        const x2 = pos[i + 6] - cx;
        const z2 = pos[i + 8] - cz;
        const p0 = x0 * Ux + z0 * Uz;
        const p1 = pos[i + 1] - y0;
        const p2 = x0 * Vx + z0 * Vz;
        const p3 = x1 * Ux + z1 * Uz;
        const p4 = pos[i + 4] - y0;
        const p5 = x1 * Vx + z1 * Vz;
        const p6 = x2 * Ux + z2 * Uz;
        const p7 = pos[i + 7] - y0;
        const p8 = x2 * Vx + z2 * Vz;
        const minU = p0 < p3 ? (p0 < p6 ? p0 : p6) : p3 < p6 ? p3 : p6;
        const maxU = p0 > p3 ? (p0 > p6 ? p0 : p6) : p3 > p6 ? p3 : p6;
        const minV = p2 < p5 ? (p2 < p8 ? p2 : p8) : p5 < p8 ? p5 : p8;
        const maxV = p2 > p5 ? (p2 > p8 ? p2 : p8) : p5 > p8 ? p5 : p8;
        const maxY = p1 > p4 ? (p1 > p7 ? p1 : p7) : p4 > p7 ? p4 : p7;
        // shrink by 1 mm so a face ending on a cell line does not claim the next cell; a face with no width keeps its own
        const wu = (maxU - minU) / 2;
        const wv = (maxV - minV) / 2;
        const inU = wu < 0.001 ? wu : 0.001;
        const inV = wv < 0.001 ? wv : 0.001;
        // `cellU` / `cellV`, written out
        let i0 = Math.floor((minU + inU + hu) / CELL);
        let i1 = Math.floor((maxU - inU + hu) / CELL);
        let j0 = Math.floor((minV + inV + hv) / CELL);
        let j1 = Math.floor((maxV - inV + hv) / CELL);
        i0 = i0 < 0 ? 0 : i0 >= nu ? nu - 1 : i0;
        i1 = i1 < 0 ? 0 : i1 >= nu ? nu - 1 : i1;
        j0 = j0 < 0 ? 0 : j0 >= nv ? nv - 1 : j0;
        j1 = j1 < 0 ? 0 : j1 >= nv ? nv - 1 : j1;
        const ax = p3 - p0;
        const ay = p4 - p1;
        const az = p5 - p2;
        const bx = p6 - p0;
        const by = p7 - p1;
        const bz = p8 - p2;
        const nx = ay * bz - az * by;
        const ny = az * bx - ax * bz;
        const nz = ax * by - ay * bx;
        // (the cheap test first: most faces are walls or undersides and can never be seen from above)
        const up = ny > 0 ? ny / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1) : 0;
        if (up <= 0.05) {
          for (let j = j0; j <= j1; j++) for (let k = j * nu + i0; k <= j * nu + i1; k++) if (maxY > top[k]) top[k] = maxY;
          continue;
        }
        for (let j = j0; j <= j1; j++) {
          for (let k = j * nu + i0; k <= j * nu + i1; k++) {
            if (maxY > top[k]) top[k] = maxY;
            start[k + 1]++;
          }
        }
        if (up >= 0.45 && up <= 0.95) this.sloped = true;
        else if (up >= 0.995 && maxY >= 0.117) {
          const deck = this.deck;
          if (minU < deck.u0) deck.u0 = minU;
          if (maxU > deck.u1) deck.u1 = maxU;
          if (minV < deck.v0) deck.v0 = minV;
          if (maxV > deck.v1) deck.v1 = maxV;
        }
        const o = n * STRIDE;
        data[o] = p0;
        data[o + 1] = p1;
        data[o + 2] = p2;
        data[o + 3] = p3;
        data[o + 4] = p4;
        data[o + 5] = p5;
        data[o + 6] = p6;
        data[o + 7] = p7;
        data[o + 8] = p8;
        data[o + 9] = minU;
        data[o + 10] = maxU;
        data[o + 11] = minV;
        data[o + 12] = maxV;
        data[o + 13] = up;
        data[o + 14] = col[i];
        data[o + 15] = col[i + 1];
        data[o + 16] = col[i + 2];
        data[o + 17] = maxY;
        range[n * 4] = i0;
        range[n * 4 + 1] = i1;
        range[n * 4 + 2] = j0;
        range[n * 4 + 3] = j1;
        n++;
      }
    return n;
  }

  private cellU(u: number): number {
    const i = Math.floor((u + this.hu) / CELL);
    return i < 0 ? 0 : i >= this.nu ? this.nu - 1 : i;
  }
  private cellV(v: number): number {
    const j = Math.floor((v + this.hv) / CELL);
    return j < 0 ? 0 : j >= this.nv ? this.nv - 1 : j;
  }

  /** The nine corner coordinates of a surveyed face, in lot coordinates. */
  corners(id: number): Float64Array {
    return this.data.subarray(id * STRIDE, id * STRIDE + 9);
  }

  colour(id: number): RGB {
    const o = id * STRIDE + 14;
    return [this.data[o], this.data[o + 1], this.data[o + 2]];
  }

  /** One number for a deck height (in 2 mm steps) and a face's colour (in 2% steps). */
  deckKey(y: number, id: number): number {
    const o = id * STRIDE + 14;
    const data = this.data;
    return ((y * 1000 + Math.round(data[o] * 50)) * 1000 + Math.round(data[o + 1] * 50)) * 1000 + Math.round(data[o + 2] * 50);
  }

  /** Mark a footprint as taken up to height `y`. */
  take(u: number, v: number, du: number, dv: number, y: number): void {
    const i1 = this.cellU(u + du / 2);
    const j1 = this.cellV(v + dv / 2);
    for (let j = this.cellV(v - dv / 2); j <= j1; j++) {
      for (let i = this.cellU(u - du / 2); i <= i1; i++) {
        const k = j * this.nu + i;
        if (y > this.top[k]) this.top[k] = y;
      }
    }
  }

  /** Highest thing anywhere over a footprint (cell-rounded, so never an underestimate). */
  highest(u: number, v: number, du: number, dv: number): number {
    let best = 0;
    const i0 = this.cellU(u - du / 2);
    const i1 = this.cellU(u + du / 2);
    const j1 = this.cellV(v + dv / 2);
    for (let j = this.cellV(v - dv / 2); j <= j1; j++) {
      for (let k = j * this.nu + i0; k <= j * this.nu + i1; k++) if (this.top[k] > best) best = this.top[k];
    }
    return best;
  }

  /** `highest(..) > limit`, stopping at the first cell that says so. */
  above(u: number, v: number, du: number, dv: number, limit: number): boolean {
    const i0 = this.cellU(u - du / 2);
    const i1 = this.cellU(u + du / 2);
    const j1 = this.cellV(v + dv / 2);
    for (let j = this.cellV(v - dv / 2); j <= j1; j++) {
      for (let k = j * this.nu + i0; k <= j * this.nu + i1; k++) if (this.top[k] > limit) return true;
    }
    return false;
  }

  /** Height of the face `find` last returned. */
  hitY = 0;

  /** The surface seen from above at one point. */
  at(u: number, v: number): Hit | null {
    const id = this.find(u, v);
    return id < 0 ? null : { y: this.hitY, ny: this.up(id), id };
  }

  up(id: number): number {
    return this.data[id * STRIDE + 13];
  }

  /** `at` without building a record, for the grid scans: the face's id (or -1), with its height in `hitY`. */
  find(u: number, v: number): number {
    const data = this.data;
    const list = this.list;
    let found = -1;
    let best = -Infinity;
    const cell = this.cellV(v) * this.nu + this.cellU(u);
    // newest first: roofs are drawn late, so what lies well under the best so far is skipped untested. `>=` then
    // leaves the earliest drawn of two faces at the same height.
    for (let e = this.start[cell + 1] - 1, first = this.start[cell]; e >= first; e--) {
      const id = list[e];
      const o = id * STRIDE;
      if (data[o + 17] < best - 0.003) continue;
      if (u < data[o + 9] || u > data[o + 10] || v < data[o + 11] || v > data[o + 12]) continue;
      const p0 = data[o];
      const p2 = data[o + 2];
      const p3 = data[o + 3];
      const p5 = data[o + 5];
      const p6 = data[o + 6];
      const p8 = data[o + 8];
      const d = (p5 - p8) * (p0 - p6) + (p6 - p3) * (p2 - p8);
      if (Math.abs(d) < 1e-12) continue;
      const a = ((p5 - p8) * (u - p6) + (p6 - p3) * (v - p8)) / d;
      const b = ((p8 - p2) * (u - p6) + (p0 - p6) * (v - p8)) / d;
      const c = 1 - a - b;
      if (a < -1e-4 || b < -1e-4 || c < -1e-4) continue;
      const y = a * data[o + 1] + b * data[o + 4] + c * data[o + 7];
      if (y >= best) {
        found = id;
        best = y;
      }
    }
    this.hitY = best;
    return found;
  }

  /** `find`, for callers that only care about roofs: nothing where the cell holds nothing as high as a roof. */
  findRoof(u: number, v: number): number {
    return this.top[this.cellV(v) * this.nu + this.cellU(u)] < 0.117 ? -1 : this.find(u, v);
  }

  /**
   * Clear ground under a footprint: nothing but paving or grass, and not water. Returns its height, or null.
   */
  ground(u: number, v: number, du: number, dv: number): number | null {
    if (Math.abs(u) + du / 2 > this.hu - 0.03 || Math.abs(v) + dv / 2 > this.hv - 0.03) return null;
    if (this.above(u, v, du + 0.012, dv + 0.012, 0.0131)) return null;
    let y = 0;
    for (let i = 0; i < GROUND_PROBES.length; i++) {
      const a = GROUND_PROBES[i][0];
      const b = GROUND_PROBES[i][1];
      const id = this.find(u + (a * du) / 2, v + (b * dv) / 2);
      if (id < 0 || this.hitY < 0.004) return null;
      const o = id * STRIDE + 14;
      const red = this.data[o];
      const blue = this.data[o + 2];
      if (blue > red * 1.5 && blue > 0.12) return null; // water
      y = Math.max(y, this.hitY);
    }
    return y;
  }

  /**
   * A level, uncluttered patch of flat roof under a footprint (with a margin). Returns its height, or null. `mid` is
   * `at(u, v)`, which the caller keeps: it never changes, and most points fail on it.
   */
  flatRoof(u: number, v: number, du: number, dv: number, mid: Hit | null): number | null {
    if (!mid || mid.ny < 0.995 || mid.y < 0.12) return null;
    // a footprint at least as large as one already found blocked is blocked too (things are only ever added)
    const full = (mid.full ??= []);
    for (let i = 0; i < full.length; i += 2) if (du >= full[i] && dv >= full[i + 1]) return null;
    if (this.above(u, v, du + 0.02, dv + 0.02, mid.y + 0.0045)) {
      full.push(du, dv);
      return null;
    }
    const hu = du / 2 + 0.028;
    const hv = dv / 2 + 0.028;
    for (let i = 0; i < ROOF_PROBES.length; i++) {
      const a = ROOF_PROBES[i][0];
      const b = ROOF_PROBES[i][1];
      const id = this.find(u + a * hu, v + b * hv);
      if (id < 0 || Math.abs(this.hitY - mid.y) > 0.003 || this.up(id) < 0.995) return null;
    }
    return mid.y;
  }
}

const STRIDE = 18;
const GROUND_PROBES = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
const ROOF_PROBES = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]] as const;
const SLOPE_PROBES = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]] as const;

/* ------------------------------------------------------------------------------------------ */
/* Drawing primitives (all in lot coordinates)                                                 */
/* ------------------------------------------------------------------------------------------ */

const WOOD = rgb('#b5844f');
const WOOD_DARK = rgb('#7d583a');
const STONE = rgb('#e6dfce');
const METAL = rgb('#c3cbd2');
const METAL_DARK = rgb('#737e8a');
const IRON = rgb('#39414c');
const WHITE = rgb('#f3f0e6');
const RED = rgb('#d0473b');
const BLUE = rgb('#3d72b8');
const GREEN = rgb('#3f8a5a');
const YELLOW = rgb('#e9b636');
const LEAF = rgb('#55953f');
const LEAF_DARK = rgb('#356f37');
const CLAY = rgb('#c07048');
const SOIL = rgb('#7b5a3e');
const PANEL = rgb('#2f5a8a');
const GLASS = rgb('#9fc4da');
const GLOW = rgb('#ffdc8c');
const BLOOMS: readonly RGB[] = [rgb('#e0526a'), rgb('#f2b63c'), rgb('#d873b4'), rgb('#f08048'), rgb('#f3f0e6')];

interface Pen {
  f: Frame;
  seed: number;
  lit: boolean;
  /** Draws a box standing at height y. */
  box: (u: number, y: number, v: number, du: number, dy: number, dv: number, col: RGB, top?: RGB) => void;
  shrub: (u: number, y: number, v: number, r: number, col: RGB) => void;
  spike: (u: number, y: number, v: number, r: number, h: number, col: RGB) => void;
  glow: (u: number, y: number, v: number, s: number) => void;
  /** Props are authored small and drawn `k` times larger about the point they stand on, so they read from the iso camera. */
  anchor: (u: number, y: number, v: number, k: number) => void;
}

function penFor(f: Frame, seed: number, lit: boolean): Pen {
  let ou = 0;
  let oy = 0;
  let ov = 0;
  let k = 1;
  const x = (u: number): number => ou + (u - ou) * k;
  const h = (y: number): number => oy + (y - oy) * k;
  const z = (v: number): number => ov + (v - ov) * k;
  return {
    f,
    seed,
    lit,
    anchor: (u, y, v, scale) => {
      ou = u;
      oy = y;
      ov = v;
      k = scale;
    },
    box: (u, y, v, du, dy, dv, col, top) => f.box(f.b.s, x(u), h(y), z(v), du * k, dy * k, dv * k, col, top ? { top } : {}),
    shrub: (u, y, v, r, col) => shrub(f, x(u), h(y), z(v), r * k, col),
    spike: (u, y, v, r, height, col) => spike(f, x(u), h(y), z(v), r * k, height * k, col),
    glow: (u, y, v, size) => f.box(f.b.e, x(u), h(y), z(v), size * k, size * k, size * k, GLOW, { e: 2.7 }),
  };
}

/** Small round shrub: eight faces. */
function shrub(f: Frame, u: number, y: number, v: number, r: number, col: RGB): void {
  const yc = y + r * 0.8;
  const eq: V3[] = [[u, yc, v + r], [u + r, yc, v], [u, yc, v - r], [u - r, yc, v]];
  for (let i = 0; i < 4; i++) {
    f.tri(f.b.s, eq[i], eq[(i + 1) % 4], [u, yc + r, v], shade(col, i % 2 === 0 ? 1.18 : 1.0));
    f.tri(f.b.s, eq[(i + 1) % 4], eq[i], [u, y, v], shade(col, i % 2 === 0 ? 0.82 : 0.7));
  }
}

/** Four-sided cone. */
function spike(f: Frame, u: number, y: number, v: number, r: number, h: number, col: RGB): void {
  const p: V3[] = [[u, y, v + r], [u + r, y, v], [u, y, v - r], [u - r, y, v]];
  for (let i = 0; i < 4; i++) f.tri(f.b.s, p[i], p[(i + 1) % 4], [u, y + h, v], shade(col, i % 2 === 0 ? 1.12 : 0.9));
}

/* ------------------------------------------------------------------------------------------ */
/* Ground props                                                                                */
/* ------------------------------------------------------------------------------------------ */

/**
 * A prop drawn along a lot edge: `L` = length along the edge, `D` = depth. `at(l, d)` maps those to (u, v), `d`
 * positive towards the lot edge.
 */
interface Prop {
  L: number;
  D: number;
  h: number;
  draw: (p: Pen, y: number, at: (l: number, d: number) => [number, number], size: (l: number, d: number) => [number, number]) => void;
}

/** A box given in edge coordinates. */
function ebox(
  p: Pen,
  at: (l: number, d: number) => [number, number],
  size: (l: number, d: number) => [number, number],
  l: number,
  y: number,
  d: number,
  sl: number,
  sy: number,
  sd: number,
  col: RGB,
  top?: RGB
): void {
  const [u, v] = at(l, d);
  const [du, dv] = size(sl, sd);
  p.box(u, y, v, du, sy, dv, col, top);
}

const bins: Prop = {
  L: 0.1,
  D: 0.045,
  h: 0.05,
  draw: (p, y, at, size) => {
    const cols = [GREEN, BLUE, IRON];
    for (let i = 0; i < 3; i++) {
      const c = cols[(p.seed + i) % 3];
      ebox(p, at, size, -0.034 + i * 0.034, y, 0, 0.027, 0.036, 0.03, c);
      ebox(p, at, size, -0.034 + i * 0.034, y + 0.036, 0, 0.031, 0.007, 0.034, shade(c, 0.75));
    }
  },
};

const bike: Prop = {
  L: 0.1,
  D: 0.03,
  h: 0.05,
  draw: (p, y, at, size) => {
    const frame = [RED, BLUE, YELLOW, GREEN][p.seed % 4];
    for (const l of [-0.032, 0.032]) {
      ebox(p, at, size, l, y, 0, 0.034, 0.008, 0.006, IRON);
      ebox(p, at, size, l, y + 0.026, 0, 0.034, 0.007, 0.006, IRON);
      for (const e of [-0.015, 0.015]) ebox(p, at, size, l + e, y + 0.008, 0, 0.006, 0.018, 0.006, IRON);
    }
    ebox(p, at, size, 0, y + 0.02, 0, 0.066, 0.008, 0.009, frame);
    ebox(p, at, size, -0.012, y + 0.028, 0, 0.008, 0.016, 0.009, frame);
    ebox(p, at, size, -0.012, y + 0.044, 0, 0.022, 0.007, 0.012, IRON);
    ebox(p, at, size, 0.028, y + 0.028, 0, 0.008, 0.02, 0.009, frame);
    ebox(p, at, size, 0.028, y + 0.048, 0, 0.008, 0.006, 0.026, METAL);
  },
};

const bench: Prop = {
  L: 0.11,
  D: 0.045,
  h: 0.06,
  draw: (p, y, at, size) => {
    for (const l of [-0.042, 0.042]) ebox(p, at, size, l, y, 0, 0.012, 0.022, 0.03, IRON);
    ebox(p, at, size, 0, y + 0.022, -0.002, 0.11, 0.008, 0.03, WOOD);
    ebox(p, at, size, 0, y + 0.036, 0.016, 0.11, 0.02, 0.007, WOOD);
  },
};

const tubs: Prop = {
  L: 0.11,
  D: 0.045,
  h: 0.06,
  draw: (p, y, at, size) => {
    for (let i = 0; i < 3; i++) {
      const [u, v] = at(-0.038 + i * 0.038, i === 1 ? -0.004 : 0.002);
      const s = 0.026 + (i === 1 ? 0.006 : 0);
      p.box(u, y, v, s, 0.022, s, CLAY, SOIL);
      p.shrub(u, y + 0.02, v, s * 0.62, i === 1 ? LEAF : BLOOMS[(p.seed + i) % BLOOMS.length]);
    }
    void size;
  },
};

const bed: Prop = {
  L: 0.14,
  D: 0.05,
  h: 0.045,
  draw: (p, y, at, size) => {
    ebox(p, at, size, 0, y, 0, 0.14, 0.012, 0.05, STONE, SOIL);
    for (let i = 0; i < 4; i++) {
      const [u, v] = at(-0.048 + i * 0.032, i % 2 === 0 ? 0.006 : -0.008);
      p.shrub(u, y + 0.01, v, 0.015, i % 2 === 0 ? BLOOMS[(p.seed + i) % BLOOMS.length] : LEAF);
    }
  },
};

const crates: Prop = {
  L: 0.1,
  D: 0.05,
  h: 0.07,
  draw: (p, y, at, size) => {
    ebox(p, at, size, -0.028, y, 0, 0.042, 0.032, 0.04, WOOD, shade(WOOD, 1.18));
    ebox(p, at, size, 0.022, y, 0.004, 0.038, 0.028, 0.036, WOOD_DARK, WOOD);
    ebox(p, at, size, -0.02, y + 0.032, 0.002, 0.032, 0.028, 0.03, shade(WOOD, 0.9), shade(WOOD, 1.2));
    ebox(p, at, size, 0.022, y + 0.028, 0.004, 0.024, 0.008, 0.024, [RED, GREEN, YELLOW][p.seed % 3]);
  },
};

const shed: Prop = {
  L: 0.13,
  D: 0.08,
  h: 0.11,
  draw: (p, y, at, size) => {
    const wall = [WOOD, rgb('#a94c3c'), rgb('#6f8f7a'), rgb('#7d93a8')][p.seed % 4];
    ebox(p, at, size, 0, y, 0, 0.12, 0.072, 0.072, wall);
    ebox(p, at, size, 0, y + 0.072, 0, 0.134, 0.011, 0.084, METAL_DARK, shade(METAL_DARK, 1.2));
    ebox(p, at, size, 0, y + 0.083, 0.004, 0.11, 0.008, 0.052, METAL_DARK, shade(METAL_DARK, 1.35));
    ebox(p, at, size, -0.025, y, -0.038, 0.034, 0.055, 0.004, WOOD_DARK);
    ebox(p, at, size, 0.028, y + 0.028, -0.038, 0.028, 0.022, 0.004, GLASS);
  },
};

const washing: Prop = {
  L: 0.2,
  D: 0.03,
  h: 0.11,
  draw: (p, y, at, size) => {
    for (const l of [-0.092, 0.092]) ebox(p, at, size, l, y, 0, 0.009, 0.1, 0.009, WOOD_DARK);
    ebox(p, at, size, 0, y + 0.096, 0, 0.19, 0.003, 0.003, IRON);
    const cloth = [WHITE, RED, BLUE, YELLOW, WHITE];
    for (let i = 0; i < 4; i++) {
      const hang = 0.03 + (i % 2) * 0.012;
      ebox(p, at, size, -0.066 + i * 0.044, y + 0.096 - hang, 0, 0.028, hang, 0.004, cloth[(p.seed + i) % cloth.length]);
    }
  },
};

const cafe: Prop = {
  L: 0.12,
  D: 0.06,
  h: 0.09,
  draw: (p, y, at, size) => {
    ebox(p, at, size, 0, y, 0, 0.008, 0.028, 0.008, IRON);
    ebox(p, at, size, 0, y + 0.028, 0, 0.044, 0.006, 0.044, WHITE);
    for (const l of [-0.042, 0.042]) {
      ebox(p, at, size, l, y, 0, 0.022, 0.018, 0.022, IRON, WOOD);
      ebox(p, at, size, l + Math.sign(l) * 0.009, y + 0.018, 0, 0.005, 0.024, 0.022, WOOD_DARK);
    }
    if (p.seed % 3 !== 0) {
      const [u, v] = at(0, 0);
      p.box(u, y + 0.034, v, 0.006, 0.04, 0.006, METAL);
      p.spike(u, y + 0.07, v, 0.05, 0.022, [RED, GREEN, YELLOW, BLUE, WHITE][p.seed % 5]);
    }
  },
};

const jars: Prop = {
  L: 0.1,
  D: 0.045,
  h: 0.055,
  draw: (p, y, at) => {
    for (let i = 0; i < 3; i++) {
      const [u, v] = at(-0.034 + i * 0.033, i === 1 ? 0.006 : -0.004);
      const r = 0.014 + ((p.seed + i) % 2) * 0.004;
      p.box(u, y, v, r * 2, r * 1.9, r * 2, CLAY, shade(CLAY, 1.2));
      p.box(u, y + r * 1.9, v, r, 0.01, r, shade(CLAY, 0.82), IRON);
    }
  },
};

const planterTree: Prop = {
  L: 0.07,
  D: 0.07,
  h: 0.13,
  draw: (p, y, at) => {
    const [u, v] = at(0, 0);
    p.box(u, y, v, 0.05, 0.02, 0.05, STONE, SOIL);
    p.box(u, y + 0.02, v, 0.01, 0.04, 0.01, WOOD_DARK);
    p.shrub(u, y + 0.052, v, 0.034, p.seed % 2 === 0 ? LEAF : LEAF_DARK);
  },
};

const conifer: Prop = {
  L: 0.07,
  D: 0.07,
  h: 0.16,
  draw: (p, y, at) => {
    const [u, v] = at(0, 0);
    p.box(u, y, v, 0.012, 0.025, 0.012, WOOD_DARK);
    p.spike(u, y + 0.022, v, 0.036, 0.085, rgb('#2f6b4a'));
    p.spike(u, y + 0.068, v, 0.026, 0.072, rgb('#3f7d57'));
  },
};

const woodpile: Prop = {
  L: 0.11,
  D: 0.045,
  h: 0.055,
  draw: (p, y, at, size) => {
    for (let row = 0; row < 3; row++) {
      const n = 4 - row;
      for (let i = 0; i < n; i++) {
        ebox(p, at, size, (i - (n - 1) / 2) * 0.024, y + row * 0.017, 0, 0.021, 0.016, 0.038, shade(WOOD, 0.85 + ((i + row) % 3) * 0.12), shade(WOOD_DARK, 1.1));
      }
    }
  },
};

const vending: Prop = {
  L: 0.085,
  D: 0.038,
  h: 0.085,
  draw: (p, y, at, size) => {
    for (let i = 0; i < 2; i++) {
      const c = (p.seed + i) % 2 === 0 ? RED : WHITE;
      const l = -0.021 + i * 0.042;
      ebox(p, at, size, l, y, 0, 0.038, 0.074, 0.03, c, METAL);
      ebox(p, at, size, l, y + 0.034, -0.0165, 0.028, 0.03, 0.003, GLASS);
    }
  },
};

const scooter: Prop = {
  L: 0.085,
  D: 0.03,
  h: 0.055,
  draw: (p, y, at, size) => {
    const c = [RED, rgb('#22b8d6'), YELLOW, WHITE][p.seed % 4];
    for (const l of [-0.026, 0.028]) ebox(p, at, size, l, y, 0, 0.022, 0.022, 0.012, IRON);
    ebox(p, at, size, -0.012, y + 0.016, 0, 0.044, 0.018, 0.02, c);
    ebox(p, at, size, -0.016, y + 0.034, 0, 0.032, 0.008, 0.016, IRON);
    ebox(p, at, size, 0.026, y + 0.02, 0, 0.012, 0.028, 0.016, c);
    ebox(p, at, size, 0.026, y + 0.048, 0, 0.007, 0.007, 0.028, METAL);
  },
};

const sign: Prop = {
  L: 0.05,
  D: 0.035,
  h: 0.06,
  draw: (p, y, at, size) => {
    ebox(p, at, size, 0, y, 0, 0.038, 0.05, 0.014, WOOD_DARK, WOOD);
    ebox(p, at, size, 0, y + 0.012, -0.0085, 0.028, 0.03, 0.002, IRON);
    ebox(p, at, size, -0.002, y + 0.028, -0.01, 0.018, 0.006, 0.002, WHITE);
  },
};

const hydrant: Prop = {
  L: 0.035,
  D: 0.035,
  h: 0.05,
  draw: (p, y, at) => {
    const [u, v] = at(0, 0);
    p.box(u, y, v, 0.018, 0.03, 0.018, RED);
    p.box(u, y + 0.03, v, 0.024, 0.007, 0.024, shade(RED, 1.2));
    p.box(u, y + 0.016, v, 0.03, 0.008, 0.01, shade(RED, 0.8));
  },
};

const postBox: Prop = {
  L: 0.038,
  D: 0.038,
  h: 0.08,
  draw: (p, y, at) => {
    const [u, v] = at(0, 0);
    p.box(u, y, v, 0.026, 0.058, 0.026, RED);
    p.box(u, y + 0.058, v, 0.032, 0.008, 0.032, shade(RED, 1.18));
    p.box(u, y + 0.066, v, 0.018, 0.006, 0.018, shade(RED, 1.28));
  },
};

const phoneBox: Prop = {
  L: 0.052,
  D: 0.052,
  h: 0.12,
  draw: (p, y, at) => {
    const [u, v] = at(0, 0);
    p.box(u, y, v, 0.04, 0.095, 0.04, RED);
    p.box(u, y + 0.014, v, 0.043, 0.066, 0.026, GLASS);
    p.box(u, y + 0.015, v, 0.026, 0.062, 0.043, GLASS);
    p.box(u, y + 0.095, v, 0.046, 0.012, 0.046, shade(RED, 1.18));
  },
};

const morris: Prop = {
  L: 0.055,
  D: 0.055,
  h: 0.14,
  draw: (p, y, at) => {
    const [u, v] = at(0, 0);
    const green = rgb('#2f5c4a');
    p.box(u, y, v, 0.04, 0.09, 0.04, green);
    p.box(u, y + 0.018, v, 0.043, 0.058, 0.028, rgb('#f0e2b8'));
    p.box(u, y + 0.02, v, 0.028, 0.054, 0.043, [RED, BLUE, YELLOW][p.seed % 3]);
    p.box(u, y + 0.09, v, 0.05, 0.008, 0.05, green);
    p.spike(u, y + 0.098, v, 0.028, 0.034, shade(green, 1.25));
  },
};

const lantern: Prop = {
  L: 0.05,
  D: 0.05,
  h: 0.09,
  draw: (p, y, at) => {
    const [u, v] = at(0, 0);
    const granite = rgb('#c2c0b4');
    p.box(u, y, v, 0.032, 0.01, 0.032, granite);
    p.box(u, y + 0.01, v, 0.012, 0.03, 0.012, shade(granite, 0.9));
    p.box(u, y + 0.04, v, 0.028, 0.008, 0.028, granite);
    if (p.lit) p.glow(u, y + 0.048, v, 0.016);
    else p.box(u, y + 0.048, v, 0.016, 0.016, 0.016, WHITE);
    p.spike(u, y + 0.064, v, 0.028, 0.022, shade(granite, 0.82));
  },
};

const bollards: Prop = {
  L: 0.14,
  D: 0.025,
  h: 0.055,
  draw: (p, y, at, size) => {
    for (let i = 0; i < 3; i++) {
      ebox(p, at, size, -0.055 + i * 0.055, y, 0, 0.014, 0.038, 0.014, IRON);
      ebox(p, at, size, -0.055 + i * 0.055, y + 0.038, 0, 0.018, 0.007, 0.018, METAL);
    }
  },
};

const barrel: Prop = {
  L: 0.1,
  D: 0.05,
  h: 0.075,
  draw: (p, y, at) => {
    for (const [l, d] of [[-0.024, 0.002], [0.024, -0.006]] as const) {
      const [u, v] = at(l, d);
      p.box(u, y, v, 0.036, 0.048, 0.036, WOOD, WOOD_DARK);
      p.box(u, y + 0.01, v, 0.039, 0.006, 0.039, IRON);
      p.box(u, y + 0.034, v, 0.039, 0.006, 0.039, IRON);
    }
  },
};

const hive: Prop = {
  L: 0.1,
  D: 0.045,
  h: 0.07,
  draw: (p, y, at, size) => {
    for (const l of [-0.028, 0.028]) {
      ebox(p, at, size, l, y, 0, 0.03, 0.01, 0.028, WOOD_DARK);
      ebox(p, at, size, l, y + 0.01, 0, 0.038, 0.02, 0.034, YELLOW);
      ebox(p, at, size, l, y + 0.03, 0, 0.038, 0.02, 0.034, WHITE);
      ebox(p, at, size, l, y + 0.05, 0, 0.044, 0.008, 0.04, METAL_DARK);
    }
  },
};

const GROUND: Readonly<Record<string, readonly Prop[]>> = {
  nyc_brownstone: [hydrant, bins, bench, bike, tubs, postBox, planterTree],
  parisian_haussmann: [morris, cafe, bench, planterTree, bollards, bed, bike],
  tokyo_modern: [vending, bike, lantern, tubs, scooter, bins, planterTree],
  nordic_timber: [shed, woodpile, bike, conifer, bench, bed, washing],
  classical_mediterranean: [jars, washing, tubs, cafe, bench, bed, planterTree],
  brick_art_deco: [bench, planterTree, bollards, tubs, sign, bins],
  glass_metropolis: [bench, bollards, bed, bike, planterTree, scooter],
  living_pantheon: [hive, bed, barrel, bike, shed, planterTree, bench],
  london_victorian: [phoneBox, postBox, bench, bins, bed, bike, barrel],
  neo_seoul_cyberpunk: [scooter, vending, crates, bins, sign, bench],
  venetian_waterfront: [cafe, jars, tubs, barrel, crates, bench],
  hong_kong_kowloon: [crates, scooter, sign, cafe, bins, jars],
  chicago_prairie: [hydrant, bins, bench, bike, shed, planterTree],
  gulf_arabesque: [jars, crates, bench, cafe, tubs],
  latin_colonial: [jars, tubs, cafe, washing, bench, bed, bike],
  dutch_canal: [bike, bed, bike, bench, tubs, crates, barrel],
  ottoman_bosphorus: [cafe, jars, crates, bed, washing, tubs],
};
const GROUND_DEFAULT: readonly Prop[] = [bench, bins, bed, bike, planterTree, crates, tubs];

/* ------------------------------------------------------------------------------------------ */
/* Flat-roof props                                                                             */
/* ------------------------------------------------------------------------------------------ */

interface Roof {
  du: number;
  dv: number;
  /** Height above the deck. */
  h: number;
  draw: (p: Pen, u: number, y: number, v: number) => void;
}

const acUnit: Roof = {
  du: 0.085,
  dv: 0.065,
  h: 0.037,
  draw: (p, u, y, v) => {
    p.box(u, y, v, 0.08, 0.03, 0.06, METAL, shade(METAL, 1.08));
    p.box(u - 0.018, y + 0.03, v, 0.026, 0.006, 0.026, METAL_DARK);
    p.box(u + 0.02, y + 0.03, v, 0.026, 0.006, 0.026, METAL_DARK);
    p.box(u + 0.052, y, v, 0.024, 0.012, 0.014, METAL_DARK);
  },
};

const hatch: Roof = {
  du: 0.1,
  dv: 0.085,
  h: 0.067,
  draw: (p, u, y, v) => {
    p.box(u, y, v, 0.095, 0.058, 0.078, shade(STONE, 0.94));
    p.box(u, y + 0.058, v, 0.11, 0.009, 0.092, METAL_DARK, shade(METAL_DARK, 1.2));
    p.box(u - 0.016, y, v + 0.04, 0.028, 0.044, 0.004, WOOD_DARK);
  },
};

const vents: Roof = {
  du: 0.08,
  dv: 0.05,
  h: 0.048,
  draw: (p, u, y, v) => {
    for (const [a, h] of [[-0.026, 0.03], [0.002, 0.042], [0.028, 0.022]] as const) {
      p.box(u + a, y, v, 0.012, h, 0.012, METAL_DARK);
      p.box(u + a, y + h, v, 0.02, 0.006, 0.02, METAL);
    }
  },
};

const rooflight: Roof = {
  du: 0.11,
  dv: 0.08,
  h: 0.016,
  draw: (p, u, y, v) => {
    p.box(u, y, v, 0.105, 0.012, 0.075, WHITE, GLASS);
    for (const a of [-0.018, 0.018]) p.box(u + a, y + 0.012, v, 0.005, 0.003, 0.075, WHITE);
  },
};

const tank: Roof = {
  du: 0.11,
  dv: 0.11,
  h: 0.08,
  draw: (p, u, y, v) => {
    for (const a of [-0.03, 0.03]) p.box(u + a, y, v, 0.01, 0.018, 0.07, IRON);
    p.box(u, y + 0.018, v, 0.072, 0.04, 0.054, WOOD);
    p.box(u, y + 0.018, v, 0.054, 0.037, 0.072, shade(WOOD, 0.9));
    p.box(u, y + 0.028, v, 0.076, 0.005, 0.076, IRON);
    p.spike(u, y + 0.058, v, 0.055, 0.022, WOOD_DARK);
  },
};

const blueTank: Roof = {
  du: 0.07,
  dv: 0.07,
  h: 0.052,
  draw: (p, u, y, v) => {
    p.box(u, y, v, 0.052, 0.044, 0.052, BLUE, shade(BLUE, 1.25));
    p.box(u, y + 0.044, v, 0.024, 0.008, 0.024, METAL);
  },
};

const solar: Roof = {
  du: 0.14,
  dv: 0.09,
  h: 0.025,
  draw: (p, u, y, v) => {
    for (const dv of [-0.022, 0.024]) {
      p.box(u - 0.055, y, v + dv, 0.008, 0.016, 0.008, METAL_DARK);
      p.box(u + 0.055, y, v + dv, 0.008, 0.016, 0.008, METAL_DARK);
      p.box(u, y + 0.016, v + dv, 0.132, 0.006, 0.032, shade(PANEL, 0.8), PANEL);
      for (const a of [-0.033, 0, 0.033]) p.box(u + a, y + 0.022, v + dv, 0.003, 0.0015, 0.032, METAL);
    }
  },
};

const stackPots: Roof = {
  du: 0.06,
  dv: 0.09,
  h: 0.068,
  draw: (p, u, y, v) => {
    p.box(u, y, v, 0.036, 0.046, 0.08, rgb('#c4735a'), STONE);
    for (const a of [-0.025, 0, 0.025]) p.box(u, y + 0.046, v + a, 0.015, 0.022, 0.015, CLAY, IRON);
  },
};

const roofGarden: Roof = {
  du: 0.14,
  dv: 0.07,
  h: 0.06,
  draw: (p, u, y, v) => {
    p.box(u, y, v, 0.135, 0.018, 0.058, WOOD, SOIL);
    for (let i = 0; i < 4; i++) p.shrub(u - 0.048 + i * 0.032, y + 0.016, v + (i % 2 === 0 ? 0.006 : -0.006), 0.017, i % 2 === 0 ? LEAF : BLOOMS[(p.seed + i) % BLOOMS.length]);
  },
};

const terrace: Roof = {
  du: 0.15,
  dv: 0.1,
  h: 0.072,
  draw: (p, u, y, v) => {
    p.box(u, y, v, 0.145, 0.005, 0.095, [RED, BLUE, rgb('#b9573f'), GREEN][p.seed % 4]);
    p.box(u, y + 0.005, v, 0.105, 0.002, 0.06, rgb('#f0ddb0'));
    for (const a of [-0.038, 0.038]) p.box(u + a, y + 0.007, v, 0.03, 0.012, 0.03, WOOD, [YELLOW, WHITE, RED][p.seed % 3]);
    p.box(u, y + 0.007, v, 0.006, 0.05, 0.006, WOOD_DARK);
    p.spike(u, y + 0.052, v, 0.055, 0.02, [WHITE, YELLOW, RED][(p.seed >> 2) % 3]);
  },
};

const roofWashing: Roof = {
  du: 0.21,
  dv: 0.04,
  h: 0.066,
  draw: (p, u, y, v) => {
    for (const a of [-0.095, 0.095]) p.box(u + a, y, v, 0.008, 0.066, 0.008, WOOD_DARK);
    p.box(u, y + 0.062, v, 0.19, 0.003, 0.003, IRON);
    const cloth = [WHITE, RED, BLUE, YELLOW, WHITE];
    for (let i = 0; i < 4; i++) {
      const hang = 0.024 + (i % 2) * 0.01;
      p.box(u - 0.066 + i * 0.044, y + 0.062 - hang, v, 0.028, hang, 0.004, cloth[(p.seed + i) % cloth.length]);
    }
  },
};

const antenna: Roof = {
  du: 0.06,
  dv: 0.04,
  h: 0.075,
  draw: (p, u, y, v) => {
    p.box(u, y, v, 0.006, 0.075, 0.006, METAL_DARK);
    for (let i = 0; i < 3; i++) p.box(u, y + 0.045 + i * 0.012, v, 0.046 - i * 0.01, 0.003, 0.003, METAL);
    p.box(u + 0.018, y, v, 0.022, 0.018, 0.02, WHITE);
  },
};

const ROOFS: Readonly<Record<string, readonly Roof[]>> = {
  nyc_brownstone: [tank, hatch, acUnit, vents, terrace, acUnit],
  parisian_haussmann: [stackPots, rooflight, stackPots, roofGarden, vents],
  tokyo_modern: [acUnit, blueTank, roofWashing, antenna, hatch, acUnit],
  nordic_timber: [rooflight, roofGarden, hatch, solar, vents],
  classical_mediterranean: [terrace, roofWashing, roofGarden, vents, terrace],
  brick_art_deco: [hatch, acUnit, vents, rooflight, acUnit],
  glass_metropolis: [solar, rooflight, acUnit, roofGarden, vents, solar],
  living_pantheon: [solar, roofGarden, solar, rooflight, roofGarden],
  london_victorian: [stackPots, rooflight, stackPots, hatch, vents],
  neo_seoul_cyberpunk: [acUnit, blueTank, antenna, hatch, solar, vents],
  venetian_waterfront: [terrace, stackPots, roofGarden, roofWashing],
  hong_kong_kowloon: [blueTank, roofWashing, antenna, acUnit, hatch, roofGarden],
  chicago_prairie: [tank, hatch, acUnit, vents, rooflight],
  gulf_arabesque: [terrace, blueTank, roofWashing, terrace, acUnit],
  latin_colonial: [roofWashing, blueTank, terrace, roofGarden, vents],
  dutch_canal: [rooflight, roofGarden, stackPots, solar, hatch],
  ottoman_bosphorus: [terrace, roofWashing, stackPots, blueTank],
};
const ROOF_DEFAULT: readonly Roof[] = [hatch, acUnit, vents, rooflight];

/* ------------------------------------------------------------------------------------------ */
/* Pitched roofs                                                                               */
/* ------------------------------------------------------------------------------------------ */

type Pitched = 'dormer' | 'light' | 'stack' | 'panel';

const PITCH: Readonly<Record<string, readonly Pitched[]>> = {
  nyc_brownstone: ['dormer', 'stack', 'dormer'],
  parisian_haussmann: ['dormer', 'stack', 'dormer', 'light'],
  tokyo_modern: ['light', 'panel'],
  nordic_timber: ['dormer', 'stack', 'light', 'dormer'],
  classical_mediterranean: ['stack', 'light', 'dormer'],
  brick_art_deco: ['dormer', 'stack'],
  glass_metropolis: ['light', 'panel', 'light'],
  living_pantheon: ['panel', 'panel', 'light'],
  london_victorian: ['dormer', 'stack', 'dormer', 'stack'],
  neo_seoul_cyberpunk: ['light', 'panel'],
  venetian_waterfront: ['dormer', 'stack', 'stack'],
  hong_kong_kowloon: ['light', 'stack'],
  chicago_prairie: ['dormer', 'stack', 'light'],
  gulf_arabesque: ['light', 'stack'],
  latin_colonial: ['stack', 'dormer', 'light'],
  dutch_canal: ['dormer', 'stack', 'light', 'dormer'],
  ottoman_bosphorus: ['dormer', 'stack', 'dormer'],
};

/** A sloped roof plane found under a point. `down` is the horizontal downhill direction. */
interface Slope {
  u: number;
  v: number;
  y: number;
  down: [number, number];
  /** Fall per unit of horizontal distance downhill. */
  fall: number;
  col: RGB;
}

/** The sloped roof plane under a point, if there is one. See `slopeRoom` for whether something fits on it. */
function slopeAt(sv: Survey, u: number, v: number, mid: Hit | null): Slope | null {
  if (!mid || mid.y < 0.17 || mid.ny < 0.45 || mid.ny > 0.95) return null;
  const p = sv.corners(mid.id);
  const ax = p[3] - p[0];
  const ay = p[4] - p[1];
  const az = p[5] - p[2];
  const bx = p[6] - p[0];
  const by = p[7] - p[1];
  const bz = p[8] - p[2];
  const nx = ay * bz - az * by;
  const ny = az * bx - ax * bz;
  const nz = ax * by - ay * bx;
  const flat = Math.hypot(nx, nz);
  if (flat < 1e-9 || ny <= 0) return null;
  const down: [number, number] = [nx / flat, nz / flat];
  return { u, v, y: mid.y, down, fall: flat / ny, col: sv.colour(mid.id) };
}

/** Is there an unbroken stretch of the slope's plane `w` across and `h` down the slope around its anchor? */
function slopeRoom(sv: Survey, s: Slope, w: number, h: number): boolean {
  const { u, v, down, fall } = s;
  const across: [number, number] = [-down[1], down[0]];
  for (let i = 0; i < SLOPE_PROBES.length; i++) {
    const a = SLOPE_PROBES[i][0];
    const b = SLOPE_PROBES[i][1];
    const du = across[0] * a * (w / 2 + 0.022) + down[0] * b * (h / 2 + 0.022);
    const dv = across[1] * a * (w / 2 + 0.022) + down[1] * b * (h / 2 + 0.022);
    const id = sv.find(u + du, v + dv);
    const want = s.y - fall * (b * (h / 2 + 0.022));
    if (id < 0 || Math.abs(sv.hitY - want) > 0.004) return false;
  }
  return true;
}

/** A point on the slope: `a` across, `b` downhill from the slope's anchor, `lift` above the tiles. */
function onSlope(s: Slope, a: number, b: number, lift = 0): V3 {
  return [s.u - s.down[1] * a + s.down[0] * b, s.y - s.fall * b + lift, s.v + s.down[0] * a + s.down[1] * b];
}

/** Quad wound so its front faces up and downhill. */
function quadOut(f: Frame, bat: GeoBatch, a: V3, b: V3, c: V3, d: V3, col: RGB, out: V3): void {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  const dot = (e1[1] * e2[2] - e1[2] * e2[1]) * out[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * out[1] + (e1[0] * e2[1] - e1[1] * e2[0]) * out[2];
  if (dot >= 0) f.quad(bat, a, b, c, d, col);
  else f.quad(bat, a, d, c, b, col);
}

function triOut(f: Frame, a: V3, b: V3, c: V3, col: RGB, out: V3): void {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const dot = (e1[1] * e2[2] - e1[2] * e2[1]) * out[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * out[1] + (e1[0] * e2[1] - e1[1] * e2[0]) * out[2];
  if (dot >= 0) f.tri(f.b.s, a, b, c, col);
  else f.tri(f.b.s, a, c, b, col);
}

const DORMER_W = 0.1;
const ROOF_SCALE = 1.45;
const GROUND_SCALE = 1.3;

function pitchedProp(p: Pen, kind: Pitched, s: Slope): void {
  const { f } = p;
  const up: V3 = [s.down[0] * s.fall, 1, s.down[1] * s.fall];
  if (kind === 'light' || kind === 'panel') {
    const w = kind === 'panel' ? 0.15 : 0.085;
    const h = 0.07;
    const sheet = (ww: number, hh: number, lift: number, col: RGB): void =>
      quadOut(f, f.b.s, onSlope(s, -ww / 2, hh / 2, lift), onSlope(s, ww / 2, hh / 2, lift), onSlope(s, ww / 2, -hh / 2, lift), onSlope(s, -ww / 2, -hh / 2, lift), col, up);
    sheet(w + 0.014, h + 0.014, 0.0045, kind === 'panel' ? METAL : WHITE);
    sheet(w, h, 0.0075, kind === 'panel' ? PANEL : GLASS);
    for (const a of kind === 'panel' ? [-w / 6, w / 6] : [0]) {
      quadOut(f, f.b.s, onSlope(s, a - 0.0025, h / 2, 0.01), onSlope(s, a + 0.0025, h / 2, 0.01), onSlope(s, a + 0.0025, -h / 2, 0.01), onSlope(s, a - 0.0025, -h / 2, 0.01), kind === 'panel' ? METAL : WHITE, up);
    }
    return;
  }
  if (kind === 'stack') {
    const y0 = s.y - s.fall * 0.03 - 0.002;
    const top = s.y + 0.058;
    p.box(s.u, y0, s.v, 0.06, top - y0, 0.048, rgb('#c4735a'), STONE);
    p.box(s.u, top, s.v, 0.072, 0.01, 0.06, STONE);
    for (const a of [-0.015, 0.015]) p.box(s.u + a, top + 0.01, s.v, 0.017, 0.022, 0.017, CLAY, IRON);
    return;
  }
  // gabled dormer: its face stands at the downhill end, its roof runs back into the slope
  const half = DORMER_W / 2;
  const foot = 0.028;
  const eave = s.y - s.fall * foot + 0.048;
  const apex = eave + 0.03;
  /** A point at height `y` above the slope, `a` across, `b` downhill. */
  const at = (a: number, y: number, b: number): V3 => {
    const q = onSlope(s, a, b);
    return [q[0], y, q[2]];
  };
  /** How far downhill the roof surface reaches height `y`. */
  const meet = (y: number): number => (s.y - y) / s.fall;
  const wall = mix(STONE, s.col, 0.12);
  const roof = shade(s.col, 0.78);
  const fwd: V3 = [s.down[0], 0, s.down[1]];
  const side: V3 = [-s.down[1], 0, s.down[0]];
  quadOut(f, f.b.s, onSlope(s, -half, foot), onSlope(s, half, foot), at(half, eave, foot), at(-half, eave, foot), wall, fwd);
  triOut(f, at(-half, eave, foot), at(half, eave, foot), at(0, apex, foot), wall, fwd);
  const lo = s.y - s.fall * foot;
  quadOut(f, f.b.s, at(-half * 0.55, lo + 0.008, foot + 0.0035), at(half * 0.55, lo + 0.008, foot + 0.0035), at(half * 0.55, eave - 0.003, foot + 0.0035), at(-half * 0.55, eave - 0.003, foot + 0.0035), rgb('#46657d'), fwd);
  quadOut(f, f.b.s, at(-0.002, lo + 0.008, foot + 0.005), at(0.002, lo + 0.008, foot + 0.005), at(0.002, eave - 0.003, foot + 0.005), at(-0.002, eave - 0.003, foot + 0.005), WHITE, fwd);
  for (const k of [-1, 1]) {
    // cheek
    triOut(f, onSlope(s, k * half, foot), at(k * half, eave, foot), at(k * half, eave, meet(eave)), shade(wall, 0.86), [side[0] * k, 0, side[2] * k]);
    // roof slope with a small eave overhang
    const e = k * (half + 0.007);
    quadOut(f, f.b.s, at(e, eave - 0.004, foot + 0.008), at(0, apex, foot + 0.008), at(0, apex, meet(apex)), at(e, eave - 0.004, meet(eave - 0.004)), k < 0 ? shade(roof, 1.14) : roof, [side[0] * k, 1, side[2] * k]);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Fitting the queued trim                                                                     */
/* ------------------------------------------------------------------------------------------ */

type P2 = [number, number];

function clipEdge(poly: P2[], a: P2, b: P2): P2[] {
  const inside = (p: P2): number => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const out: P2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const dc = inside(cur);
    const dp = inside(prev);
    if (dc >= 0 !== dp >= 0) {
      const t = dp / (dp - dc);
      out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]);
    }
    if (dc >= 0) out.push(cur);
  }
  return out;
}

function areaOf(poly: P2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

interface Plane {
  n: V3;
  d: number;
  p: V3[];
}

function planeOf(a: V3, b: V3, c: V3): Plane {
  const ax = b[0] - a[0];
  const ay = b[1] - a[1];
  const az = b[2] - a[2];
  const bx = c[0] - a[0];
  const by = c[1] - a[1];
  const bz = c[2] - a[2];
  const x = ay * bz - az * by;
  const y = az * bx - ax * bz;
  const z = ax * by - ay * bx;
  // most faces are square to an axis, where the length is the one component (and `Math.hypot` is slow)
  const len = (x === 0 && y === 0 ? Math.abs(z) : x === 0 && z === 0 ? Math.abs(y) : y === 0 && z === 0 ? Math.abs(x) : Math.hypot(x, y, z)) || 1;
  const n: V3 = [x / len, y / len, z / len];
  return { n, d: n[0] * a[0] + n[1] * a[1] + n[2] * a[2], p: [a, b, c] };
}

/** Numbers per indexed face: unit normal, depth, three corners. */
const FACE = 13;

/** Depth slice of the plane index; faces more than a slice apart can never be within 1.3 mm. */
const SLICE = 0.004;

function planeKey(nx: number, ny: number, nz: number, step: number): number {
  return (((Math.round(nx * 8) + 8) * 17 + Math.round(ny * 8) + 8) * 17 + Math.round(nz * 8) + 8) * 1e6 + step;
}

/**
 * The faces already drawn, looked up by facing and depth, so new trim never lies in the plane of one of them. Only
 * faces at a facing and depth that something is going to ask about are indexed (`want`).
 */
class Planes {
  private lastKey = NaN;
  private lastStep = NaN;
  private readonly map = new Map<number, number[]>();
  private readonly wanted = new Set<number>();
  private used = 0;

  /** Room for one more face record in the pooled array; returns where it starts. */
  private slot(): number {
    if (this.used + FACE > pool.faces.length) {
      const grown = new Float64Array(pool.faces.length * 2);
      grown.set(pool.faces);
      pool.faces = grown;
    }
    this.used += FACE;
    return this.used - FACE;
  }

  /** Announce a face that may be placed, at every depth `place` can nudge it to. `pts` are in lot coordinates. */
  want(f: Frame, pts: readonly V3[]): void {
    const { cx, cz, y0, Ux, Uz, Vx, Vz } = f;
    const [au, ay, av] = pts[0];
    const x0 = cx + au * Ux + av * Vx;
    const y = y0 + ay;
    const z0 = cz + au * Uz + av * Vz;
    for (let t = 2; t < pts.length; t++) {
      const b = pts[t - 1];
      const c = pts[t];
      const bx = cx + b[0] * Ux + b[2] * Vx - x0;
      const by = y0 + b[1] - y;
      const bz = cz + b[0] * Uz + b[2] * Vz - z0;
      const qx = cx + c[0] * Ux + c[2] * Vx - x0;
      const qy = y0 + c[1] - y;
      const qz = cz + c[0] * Uz + c[2] * Vz - z0;
      let nx = by * qz - bz * qy;
      let ny = bz * qx - bx * qz;
      let nz = bx * qy - by * qx;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      const d = nx * x0 + ny * y + nz * z0;
      // `fights` looks one slice either side; `place` pushes a face out by up to 4.2 mm
      const last = Math.round((d + 0.00421) / SLICE) + 1;
      const first = Math.round((d - 0.00001) / SLICE) - 1;
      const key = planeKey(nx, ny, nz, first);
      // neighbouring faces of a band mostly share a plane
      if (key === this.lastKey && last === this.lastStep) continue;
      this.lastKey = key;
      this.lastStep = last;
      for (let step = first; step <= last; step++) this.wanted.add(planeKey(nx, ny, nz, step));
    }
  }

  /** Index the wanted faces among everything the builder wrote into these batches. */
  index(batches: readonly GeoBatch[], marks: readonly number[]): void {
    if (this.wanted.size === 0) return;
    for (let bi = 0; bi < batches.length; bi++) {
      const pos = batches[bi].pos;
      for (let i = (marks[bi] ?? 0) * 3; i + 8 < pos.length; i += 9) {
        const ax = pos[i + 3] - pos[i];
        const ay = pos[i + 4] - pos[i + 1];
        const az = pos[i + 5] - pos[i + 2];
        const bx = pos[i + 6] - pos[i];
        const by = pos[i + 7] - pos[i + 1];
        const bz = pos[i + 8] - pos[i + 2];
        const x = ay * bz - az * by;
        const y = az * bx - ax * bz;
        const z = ax * by - ay * bx;
        const len = Math.sqrt(x * x + y * y + z * z) || 1;
        const nx = x / len;
        const ny = y / len;
        const nz = z / len;
        const d = nx * pos[i] + ny * pos[i + 1] + nz * pos[i + 2];
        const key = planeKey(nx, ny, nz, Math.round(d / SLICE));
        if (!this.wanted.has(key)) continue;
        const o = this.put(key, nx, ny, nz, d);
        const faces = pool.faces;
        for (let k = 0; k < 9; k++) faces[o + 4 + k] = pos[i + k];
      }
    }
  }

  private put(key: number, nx: number, ny: number, nz: number, d: number): number {
    const at = this.slot();
    const list = this.map.get(key);
    if (list) list.push(at);
    else this.map.set(key, [at]);
    const faces = pool.faces;
    faces[at] = nx;
    faces[at + 1] = ny;
    faces[at + 2] = nz;
    faces[at + 3] = d;
    return at;
  }

  add(t: Plane): void {
    const o = this.put(planeKey(t.n[0], t.n[1], t.n[2], Math.round(t.d / SLICE)), t.n[0], t.n[1], t.n[2], t.d);
    for (let k = 0; k < 9; k++) pool.faces[o + 4 + k] = t.p[(k / 3) | 0][k % 3];
  }

  /** Would this triangle z-fight with something: same facing, within 1.3 mm, overlapping? */
  fights(t: Plane): boolean {
    const step = Math.round(t.d / SLICE);
    const n = t.n;
    // two axes in the plane
    const level = Math.abs(n[1]) < 0.8;
    let ux = level ? n[2] : 0;
    let uy = level ? 0 : -n[2];
    let uz = level ? -n[0] : n[1];
    // (`Math.hypot` is slow, and of a single component it is just its size)
    const ul = (uy === 0 && uz === 0 ? Math.abs(ux) : ux === 0 && uy === 0 ? Math.abs(uz) : ux === 0 && uz === 0 ? Math.abs(uy) : Math.hypot(ux, uy, uz)) || 1;
    ux /= ul;
    uy /= ul;
    uz /= ul;
    const vx = n[1] * uz - n[2] * uy;
    const vy = n[2] * ux - n[0] * uz;
    const vz = n[0] * uy - n[1] * ux;
    const [a, b, c] = t.p;
    const au = a[0] * ux + a[1] * uy + a[2] * uz;
    const av = a[0] * vx + a[1] * vy + a[2] * vz;
    const bu = b[0] * ux + b[1] * uy + b[2] * uz;
    const bv = b[0] * vx + b[1] * vy + b[2] * vz;
    const cu = c[0] * ux + c[1] * uy + c[2] * uz;
    const cv = c[0] * vx + c[1] * vy + c[2] * vz;
    const loU = Math.min(au, bu, cu);
    const hiU = Math.max(au, bu, cu);
    const loV = Math.min(av, bv, cv);
    const hiV = Math.max(av, bv, cv);
    const f = pool.faces;
    const bucket = planeKey(n[0], n[1], n[2], 0);
    for (let k = step - 1; k <= step + 1; k++) {
      const list = this.map.get(bucket + k);
      if (!list) continue;
      for (let e = 0; e < list.length; e++) {
        const o = list[e];
        if (Math.abs(f[o + 3] - t.d) >= 0.0013 || f[o] * n[0] + f[o + 1] * n[1] + f[o + 2] * n[2] <= 0.998) continue;
        const u0 = f[o + 4] * ux + f[o + 5] * uy + f[o + 6] * uz;
        const u1 = f[o + 7] * ux + f[o + 8] * uy + f[o + 9] * uz;
        const u2 = f[o + 10] * ux + f[o + 11] * uy + f[o + 12] * uz;
        const overU = Math.min(hiU, Math.max(u0, u1, u2)) - Math.max(loU, Math.min(u0, u1, u2));
        if (overU <= 0) continue;
        const v0 = f[o + 4] * vx + f[o + 5] * vy + f[o + 6] * vz;
        const v1 = f[o + 7] * vx + f[o + 8] * vy + f[o + 9] * vz;
        const v2 = f[o + 10] * vx + f[o + 11] * vy + f[o + 12] * vz;
        const overV = Math.min(hiV, Math.max(v0, v1, v2)) - Math.max(loV, Math.min(v0, v1, v2));
        // the shared area cannot exceed that of the shared bounding box
        if (overV <= 0 || overU * overV <= 1.2e-5) continue;
        const other: P2[] = [[u0, v0], [u1, v1], [u2, v2]];
        if (areaOf(other) < 0) other.reverse();
        let poly: P2[] = [[au, av], [bu, bv], [cu, cv]];
        for (let i = 0; i < 3 && poly.length >= 3; i++) poly = clipEdge(poly, other[i], other[(i + 1) % 3]);
        if (poly.length >= 3 && Math.abs(areaOf(poly)) > 1.2e-5) return true;
      }
    }
    return false;
  }
}

/**
 * Draw one queued face, stepping it further out if it would fight with what is there. `hu`/`hv` keep it in the lot.
 * Returns the triangles used (0 when it could not be fitted).
 */
function place(f: Frame, planes: Planes, face: LaterFace, hu: number, hv: number, cap: number, raw = false): number {
  const pts = face.pts;
  // the face's normal in lot coordinates, for nudging (worked out only if it has to move)
  let local: V3 | null = null;
  let first: Plane | null = null;
  for (let step = 0; step < 4; step++) {
    const k = step * 0.0014;
    if (step === 1) {
      const n: V3 = first!.n;
      local = [n[0] * f.Ux + n[2] * f.Uz, n[1], n[0] * f.Vx + n[2] * f.Vz];
    }
    const off: V3 | null = local;
    const moved = off === null ? pts : pts.map((p): V3 => [p[0] + off[0] * k, p[1] + off[1] * k, p[2] + off[2] * k]);
    for (let c = 0; c < moved.length; c++) {
      const p = moved[c];
      if (Math.abs(p[0]) > hu - 0.0205 || Math.abs(p[2]) > hv - 0.0205 || p[1] < 0 || p[1] > cap) return 0;
    }
    const w = moved.map((p) => f.p(p[0], p[1], p[2]));
    const tris = [planeOf(w[0], w[1], w[2])];
    if (w.length === 4) tris.push(planeOf(w[0], w[2], w[3]));
    first ??= tris[0];
    if (tris.some((t) => planes.fights(t))) continue;
    if (moved.length === 3) f.tri(f.b.s, moved[0], moved[1], moved[2], face.col);
    // `raw`: the colour was read off a finished surface, so the frame's colour grade must not run on it again
    else if (raw) f.b.s.quad(w[0], w[1], w[2], w[3], face.col);
    else f.quad(f.b.s, moved[0], moved[1], moved[2], moved[3], face.col);
    for (const t of tris) planes.add(t);
    return tris.length;
  }
  return 0;
}

/* ------------------------------------------------------------------------------------------ */
/* Roof fields                                                                                 */
/* ------------------------------------------------------------------------------------------ */

interface Field {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  y: number;
  col: RGB;
}

const STEP = 0.033;

/** The largest clear rectangle of level roof left on the design (largest-rectangle-in-histogram over a height grid). */
function largestField(sv: Survey, hu: number, hv: number): Field | null {
  const nu = Math.floor((hu * 2 - 0.06) / STEP);
  const nv = Math.floor((hv * 2 - 0.06) / STEP);
  const u = (i: number): number => -hu + 0.03 + (i + 0.5) * STEP;
  const v = (j: number): number => -hv + 0.03 + (j + 0.5) * STEP;
  const { deck: under } = sv;
  if (under.u0 > under.u1) return null;
  // the grid columns and rows that can lie on a deck (a point outside every level face finds none)
  const i0 = Math.max(0, Math.floor((under.u0 + hu - 0.03) / STEP - 0.5) - 1);
  const i1 = Math.min(nu - 1, Math.ceil((under.u1 + hu - 0.03) / STEP - 0.5) + 1);
  const j0 = Math.max(0, Math.floor((under.v0 + hv - 0.03) / STEP - 0.5) - 1);
  const j1 = Math.min(nv - 1, Math.ceil((under.v1 + hv - 0.03) / STEP - 0.5) + 1);
  if (i1 - i0 < 5 || j1 - j0 < 5) return null;
  // every 6 x 6 block of cells holds one of every sixth cell, so if none of those is deck there is no field
  let any = false;
  for (let j = 5; j < nv && !any; j += 6) {
    for (let i = 5; i < nu && !any; i += 6) {
      const id = sv.findRoof(u(i), v(j));
      any = id >= 0 && sv.up(id) >= 0.995 && sv.hitY >= 0.12;
    }
  }
  if (!any) return null;
  // one grid per deck height and colour, so a sheet never takes the colour of a different surface at the same height
  interface Deck {
    y: number;
    col: RGB;
    cells: Uint8Array;
    count: number;
  }
  const level = new Map<number, Deck>();
  let lastKey = NaN;
  let deck: Deck | undefined;
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const id = sv.findRoof(u(i), v(j));
      if (id < 0 || sv.up(id) < 0.995 || sv.hitY < 0.12 || sv.above(u(i), v(j), 0.004, 0.004, sv.hitY + 0.0045)) continue;
      const y = Math.round(sv.hitY * 500);
      const key = sv.deckKey(y, id);
      if (key !== lastKey) {
        lastKey = key;
        deck = level.get(key);
        if (!deck) level.set(key, (deck = { y: y / 500, col: sv.colour(id), cells: new Uint8Array(nu * nv), count: 0 }));
      }
      if (!deck) continue;
      deck.cells[j * nu + i] = 1;
      deck.count++;
    }
  }
  let best: Field | null = null;
  let bestArea = 0;
  for (const deck of level.values()) {
    if (deck.count < 36) continue; // no room for the smallest field
    const heights = new Array<number>(nu).fill(0);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) heights[i] = deck.cells[j * nu + i] ? heights[i] + 1 : 0;
      for (let i = i0; i <= i1; i++) {
        let low = heights[i];
        // at least 6 x 6 cells; `low` only shrinks as the run widens
        for (let k = i; k <= i1 && low >= 6; k++) {
          if (heights[k] < low) low = heights[k];
          const area = low * (k - i + 1);
          if (area > bestArea && low >= 6 && k - i + 1 >= 6) {
            bestArea = area;
            best = { u0: u(i) - STEP / 2, u1: u(k) + STEP / 2, v0: v(j - low + 1) - STEP / 2, v1: v(j) + STEP / 2, y: deck.y, col: deck.col };
          }
        }
      }
    }
  }
  return best;
}

/**
 * Break up a big bare roof: a sunk-looking membrane a shade darker, a pale coping line round it and two seams. Drawn
 * before the roof props, which then stand on it. Returns the sheets to place.
 */
function roofField(sv: Survey, hu: number, hv: number): LaterFace[] {
  const sheets: LaterFace[] = [];
  const field = largestField(sv, hu, hv);
  if (!field) return sheets;
  const u0 = field.u0 + 0.012;
  const u1 = field.u1 - 0.012;
  const v0 = field.v0 + 0.012;
  const v1 = field.v1 - 0.012;
  if (u1 - u0 < 0.2 || v1 - v0 < 0.2) return sheets;
  // the exact deck height (the grid rounds it)
  const hit = sv.at((u0 + u1) / 2, (v0 + v1) / 2);
  if (!hit || Math.abs(hit.y - field.y) > 0.003) return sheets;
  const y = hit.y;
  const sheet = (a: number, b: number, c: number, d: number, lift: number, col: RGB): void => {
    const h = y + lift;
    sheets.push({ pts: [[a, h, d], [c, h, d], [c, h, b], [a, h, b]], col, pri: PRI_HELPER });
  };
  const pale = mix(field.col, WHITE, 0.45);
  const dark = shade(field.col, 0.8);
  const lip = 0.016;
  sheet(u0, v0, u1, v0 + lip, 0.0022, pale);
  sheet(u0, v1 - lip, u1, v1, 0.0022, pale);
  sheet(u0, v0 + lip, u0 + lip, v1 - lip, 0.0022, pale);
  sheet(u1 - lip, v0 + lip, u1, v1 - lip, 0.0022, pale);
  sheet(u0 + lip, v0 + lip, u1 - lip, v1 - lip, 0.0018, dark);
  const alongU = u1 - u0 >= v1 - v0;
  for (const t of [1 / 3, 2 / 3]) {
    if (alongU) {
      const x = u0 + (u1 - u0) * t;
      sheet(x - 0.004, v0 + lip, x + 0.004, v1 - lip, 0.0034, field.col);
    } else {
      const z = v0 + (v1 - v0) * t;
      sheet(u0 + lip, z - 0.004, u1 - lip, z + 0.004, 0.0034, field.col);
    }
  }
  return sheets;
}

/* ------------------------------------------------------------------------------------------ */
/* The pass                                                                                    */
/* ------------------------------------------------------------------------------------------ */

/** Spread candidates in a fixed but per-lot order. */
function shuffled<T>(list: T[], seed: number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(hash01(seed, i, 917) * (i + 1));
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }
  return list;
}

/** Near-LOD triangles in the frame's batches. Asked for inside the placing loops, so it builds no list. */
function triangles(f: Frame): number {
  const { s, g, m, e, treeNear } = f.b;
  let n = treeNear ? treeNear.vertexCount : 0;
  n += s.vertexCount + (s.lodNear ? s.lodNear.vertexCount : 0);
  n += g.vertexCount + (g.lodNear ? g.lodNear.vertexCount : 0);
  n += m.vertexCount + (m.lodNear ? m.lodNear.vertexCount : 0);
  n += e.vertexCount + (e.lodNear ? e.lodNear.vertexCount : 0);
  return n / 3;
}

/**
 * How many triangles the finishing pass may add to a design of `base` triangles: small designs may nearly double,
 * larger ones grow by about a third, and nothing is pushed near the 12,000 per-design cap.
 */
function allowance(base: number): number {
  const share = base < 600 ? Math.min(base * 0.95, 430) : Math.max(base * 0.37, 300);
  return Math.max(0, Math.min(share, 11200 - base));
}

function finish(
  lot: Lot,
  theme: string,
  seed: number,
  marks: readonly number[],
  farMarks: readonly number[],
  queue: readonly LaterFace[],
  boarded: boolean
): void {
  const { f, hu, hv } = lot;
  const now = batchesOf(f);
  if (now.every((b, i) => b.vertexCount === marks[i])) return;
  const base = (now.reduce((a, b) => a + b.vertexCount, 0) - marks.reduce((a, b) => a + b, 0)) / 3;
  // the far LOD must still reach within 0.09 of the near silhouette
  const cap = farTop(f, farMarks) + 0.085;
  const budget = boarded ? Math.min(base * 0.15, 200) : allowance(base);
  // survey the builder's work before anything is added to it
  const sv = boarded ? null : new Survey(f, hu, hv, now, marks);
  const sheets = sv ? roofField(sv, hu, hv) : [];
  const planes = new Planes();
  // facade trim goes on one class at a time, leaving room for the yard and roof that give each design its character
  const facadeBudget = boarded ? budget : budget * 0.62;
  const byClass: Array<{ pri: number; faces: LaterFace[]; cost: number }> = [];
  for (const q of queue) {
    const c = (byClass[q.pri] ??= { pri: q.pri, faces: [], cost: 0 });
    c.faces.push(q);
    c.cost += q.pts.length - 2;
  }
  // a class dearer than the whole budget is never placed, so it needs no index either
  const classes = byClass.filter((c) => c && (c.pri === PRI_HELPER || c.cost <= facadeBudget));
  for (const c of classes) for (const q of c.faces) planes.want(f, q.pts);
  for (const q of sheets) planes.want(f, q.pts);
  planes.index(now, marks);
  const area = lot.w * lot.h;
  const start = triangles(f);
  const spent = (): number => triangles(f) - start;

  detail(f, () => {
    for (const { pri, faces, cost } of classes) {
      if (pri !== PRI_HELPER && spent() + cost > facadeBudget) continue;
      for (const q of faces) place(f, planes, q, hu, hv, cap);
    }
    if (!sv) return;
    for (const q of sheets) place(f, planes, q, hu, hv, cap, true);
    const pen = penFor(f, seed, lot.lit > 0);
    // whatever the trim left over, and at least a few things for the roof and the yard
    const room = Math.max(budget - spent(), Math.min(130, base * 0.3));
    const afterTrim = spent();
    roofs(pen, sv, theme, seed, hu, hv, area, cap, () => spent() - afterTrim < room * 0.55);
    const afterRoof = spent();
    const left = room - (afterRoof - afterTrim);
    yard(pen, sv, theme, seed, hu, hv, area, () => spent() - afterRoof < left);
  });
}

/** Is (u, v) at least `gap` from every point in `taken` (u, v pairs)? Asked for every candidate, so no closures. */
function apart(taken: readonly number[], u: number, v: number, gap: number): boolean {
  for (let i = 0; i < taken.length; i += 2) {
    const a = u - taken[i];
    const b = v - taken[i + 1];
    if (a * a + b * b < gap * gap) return false;
  }
  return true;
}

const roofGrids = new Map<string, Array<[number, number]>>();
function roofGrid(hu: number, hv: number): Array<[number, number]> {
  let points = roofGrids.get(`${hu},${hv}`);
  if (!points) {
    points = [];
    for (let u = -hu + 0.1; u <= hu - 0.1; u += 0.065) for (let v = -hv + 0.1; v <= hv - 0.1; v += 0.065) points.push([u, v]);
    roofGrids.set(`${hu},${hv}`, points);
  }
  return points;
}

function roofs(pen: Pen, sv: Survey, theme: string, seed: number, hu: number, hv: number, area: number, cap: number, more: () => boolean): void {
  const points = shuffled(roofGrid(hu, hv).slice(), seed);
  // the surface under each point is asked for again and again below, and never changes
  const mids = new Array<Hit | null | undefined>(points.length);
  const midAt = (n: number): Hit | null => {
    const known = mids[n];
    if (known !== undefined) return known;
    const id = sv.findRoof(points[n][0], points[n][1]);
    return (mids[n] = id < 0 ? null : { y: sv.hitY, ny: sv.up(id), id });
  };
  /** Where props stand already: u, v pairs. */
  const used: number[] = [];

  // pitched roofs first: chimneys, dormers and rooflights spread over the different slopes
  const pitch = PITCH[theme] ?? ['stack', 'dormer'];
  const wantPitch = area >= 4 ? 5 : 4;
  const facing: Array<[number, number]> = [];
  let placed = 0;
  // two sweeps: one prop per slope direction first, then fill
  const slopes = new Array<Slope | null | undefined>(points.length);
  for (let sweep = 0; sweep < (sv.sloped ? 2 : 0); sweep++) {
    for (let n = 0; n < points.length; n++) {
      const [u, v] = points[n];
      if (placed >= wantPitch || (placed > 0 && !more())) break;
      if (!apart(used, u, v, 0.17)) continue;
      const kind = pitch[(seed + placed) % pitch.length];
      let s = slopes[n];
      if (s === undefined) s = slopes[n] = slopeAt(sv, u, v, midAt(n));
      if (!s) continue;
      const fresh = facing.every(([a, b]) => a * s.down[0] + b * s.down[1] < 0.7);
      if (sweep === 0 && !fresh) continue;
      if (kind === 'dormer' && s.fall < 0.3) continue;
      if (s.y + 0.085 > cap) continue;
      if (sv.above(u, v, 0.07, 0.07, s.y + s.fall * 0.07 + 0.012)) continue;
      if (!slopeRoom(sv, s, kind === 'panel' ? 0.15 : DORMER_W, 0.075)) continue;
      pen.anchor(0, 0, 0, 1);
      pitchedProp(pen, kind, s);
      facing.push(s.down);
      used.push(u, v);
      sv.take(u, v, 0.1, 0.1, s.y + 0.08);
      placed++;
    }
  }

  const list = ROOFS[theme] ?? ROOF_DEFAULT;
  const wantFlat = (area >= 4 ? 6 : 4) - Math.min(3, placed);
  let flat = 0;
  const decked = sv.deck.u0 <= sv.deck.u1;
  for (let i = 0; decked && i < list.length && flat < wantFlat && (flat === 0 || more()); i++) {
    const prop = list[(seed + i) % list.length];
    let done = false;
    for (let n = 0; n < points.length; n++) {
      const [u, v] = points[n];
      if (!apart(used, u, v, 0.19)) continue;
      const mid = midAt(n);
      if (!mid || mid.ny < 0.995 || mid.y < 0.12) continue;
      // largest size that fits here
      for (let size = 0; size < 2; size++) {
        const k = size === 0 ? ROOF_SCALE : 1;
        const y = sv.flatRoof(u, v, prop.du * k, prop.dv * k, mid);
        if (y === null || y + prop.h * k > cap) continue;
        pen.anchor(u, y, v, k);
        prop.draw(pen, u, y, v);
        sv.take(u, v, prop.du * k, prop.dv * k, y + 0.12);
        done = true;
        break;
      }
      if (!done) continue;
      used.push(u, v);
      flat++;
      break;
    }
  }
}

interface Spot {
  edge: 0 | 1 | 2 | 3;
  t: number;
  inset: number;
}

const spotGrids = new Map<string, Spot[]>();
function yardSpots(hu: number, hv: number): Spot[] {
  let spots = spotGrids.get(`${hu},${hv}`);
  if (!spots) {
    spots = [];
    for (const edge of [0, 1, 2, 3] as const) {
      const half = edge === 0 || edge === 2 ? hu : hv;
      for (let t = -half + 0.09; t <= half - 0.09 + 1e-9; t += 0.07) for (const inset of [0.065, 0.14]) spots.push({ edge, t, inset });
    }
    spotGrids.set(`${hu},${hv}`, spots);
  }
  return spots;
}

function yard(pen: Pen, sv: Survey, theme: string, seed: number, hu: number, hv: number, area: number, more: () => boolean): void {
  const list = GROUND[theme] ?? GROUND_DEFAULT;
  const spots = shuffled(yardSpots(hu, hv).slice(), seed + 5);
  // the street and right-hand edges are what the player usually looks at
  const ordered = spots.filter((s) => s.edge < 2).concat(spots.filter((s) => s.edge >= 2));
  const want = area >= 4 ? 7 : 5;
  let placed = 0;
  /** Where props stand already: u, v pairs. */
  const taken: number[] = [];
  const perEdge = [0, 0, 0, 0];
  let minL = Infinity;
  let minD = Infinity;
  for (const prop of list) {
    minL = Math.min(minL, prop.L);
    minD = Math.min(minD, prop.D);
  }
  const full: Array<boolean | undefined> = new Array(ordered.length);
  for (let i = 0; i < list.length && placed < want && (placed === 0 || more()); i++) {
    const prop = list[(seed + i) % list.length];
    for (let n = 0; n < ordered.length; n++) {
      const spot = ordered[n];
      if (full[n] || perEdge[spot.edge] >= Math.ceil(want / 2)) continue;
      const alongU = spot.edge === 0 || spot.edge === 2;
      const sign = spot.edge === 0 || spot.edge === 1 ? 1 : -1;
      const u = alongU ? spot.t : sign * (hu - spot.inset);
      const v = alongU ? sign * (hv - spot.inset) : spot.t;
      if (!apart(taken, u, v, 0.17)) continue;
      // (things are only ever added, so a full spot stays full)
      if (full[n] === undefined) full[n] = sv.above(u, v, (alongU ? minL : minD) + 0.012, (alongU ? minD : minL) + 0.012, 0.0131);
      if (full[n]) continue;
      let k = GROUND_SCALE;
      let y = sv.ground(u, v, (alongU ? prop.L : prop.D) * k, (alongU ? prop.D : prop.L) * k);
      if (y === null) {
        k = 1;
        y = sv.ground(u, v, alongU ? prop.L : prop.D, alongU ? prop.D : prop.L);
      }
      if (y === null) continue;
      const at = (l: number, d: number): [number, number] => (alongU ? [u + l, v + sign * d] : [u + sign * d, v + l]);
      const size = (l: number, d: number): [number, number] => (alongU ? [l, d] : [d, l]);
      pen.anchor(u, y, v, k);
      prop.draw(pen, y, at, size);
      sv.take(u, v, (alongU ? prop.L : prop.D) * k, (alongU ? prop.D : prop.L) * k, y + prop.h * k);
      taken.push(u, v);
      perEdge[spot.edge]++;
      placed++;
      break;
    }
  }
}
