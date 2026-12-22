/**
 * GeoKit — tiny procedural geometry batcher for the 3D renderer.
 *
 * Accumulates flat-shaded, vertex-coloured triangles (non-indexed) and emits a single
 * merged BufferGeometry per batch so each chunk costs only a handful of draw calls.
 * Optional per-vertex `aEmis` attribute (0..1) drives night-time emissive glow
 * (see materials3d.ts `getWindowMaterial`).
 */
import * as THREE from 'three';

export type RGB = [number, number, number];

const _c = new THREE.Color();
export function rgb(hex: string | number): RGB {
  _c.set(hex as THREE.ColorRepresentation);
  return [_c.r, _c.g, _c.b];
}
export function shade(c: RGB, m: number): RGB {
  return [Math.min(1, c[0] * m), Math.min(1, c[1] * m), Math.min(1, c[2] * m)];
}
export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export type V3 = [number, number, number];

/** Vertex draw ranges of a packed LOD geometry (see `GeoBatch.toGeometry`). */
export interface GeoLodRange {
  nearStart: number;
  nearCount: number;
  farStart: number;
  farCount: number;
}

/** Selects the near or far draw range of a packed LOD geometry; no-op for plain geometries. */
export function applyGeoLod(g: THREE.BufferGeometry, far: boolean): void {
  const r = g.userData.lodRange as GeoLodRange | undefined;
  if (!r) return;
  const start = far ? r.farStart : r.nearStart;
  const count = far ? r.farCount : r.nearCount;
  if (g.drawRange.start !== start || g.drawRange.count !== count) g.setDrawRange(start, count);
}

/**
 * Per-window decorrelation key for the night window on/off hash (materials3d.ts `patchEmissive`, `aWinCell`):
 * the integer world cell of the window face's anchor, folded into one exactly-representable float. Identical
 * windows on different tiles / hillsides then switch independently, while one window face always gets a single
 * value (the anchor is per face, not per fragment, so a face straddling an integer x / z line is not split).
 */
export function windowCellKey(x: number, z: number): number {
  return Math.floor(x) * 19 + Math.floor(z) * 31;
}

/**
 * Fills `out` (one float per vertex) with `windowCellKey` of each face's anchor for the non-indexed triangle list
 * in `pos`/`col`/`emis`. A face is a lone triangle or a `GeoBatch.quad` pair (tri a-b-c followed by a-c-d with the
 * same colour and emis), so both triangles of a quad share the quad centroid as anchor. Works on the final
 * vertex data, so it also covers triangles appended outside `tri()` (lot scaling, emis set after the fact).
 */
export function fillWindowCells(
  pos: ArrayLike<number>,
  col: ArrayLike<number>,
  emis: ArrayLike<number> | null,
  out: Float32Array,
  vStart: number,
  vCount: number
): void {
  const nTri = Math.floor(vCount / 3);
  const same = (i: number, j: number): boolean => pos[i] === pos[j] && pos[i + 1] === pos[j + 1] && pos[i + 2] === pos[j + 2];
  let t = 0;
  while (t < nTri) {
    const p0 = t * 9; // first float of tri t in pos
    const v0 = t * 3;
    let key: number;
    let verts = 3;
    if (t + 1 < nTri) {
      const q0 = p0 + 9;
      const w0 = v0 + 3;
      const quad =
        same(q0, p0) &&
        same(q0 + 3, p0 + 6) &&
        col[q0] === col[p0] && col[q0 + 1] === col[p0 + 1] && col[q0 + 2] === col[p0 + 2] &&
        (emis === null || emis[w0] === emis[v0]);
      if (quad) verts = 6;
    }
    if (verts === 6) {
      const ax = (pos[p0] + pos[p0 + 3] + pos[p0 + 6] + pos[p0 + 15]) * 0.25;
      const az = (pos[p0 + 2] + pos[p0 + 5] + pos[p0 + 8] + pos[p0 + 17]) * 0.25;
      key = windowCellKey(ax, az);
    } else {
      key = windowCellKey((pos[p0] + pos[p0 + 3] + pos[p0 + 6]) / 3, (pos[p0 + 2] + pos[p0 + 5] + pos[p0 + 8]) / 3);
    }
    const o = vStart + v0;
    for (let k = 0; k < verts; k++) out[o + k] = key;
    t += verts / 3;
  }
}

/**
 * Allocation-free `Math.hypot(x, y, z)` that returns the SAME double, bit for bit.
 *
 * Why not `Math.hypot` itself: V8's builtin is a variadic call, so every call allocates a FixedDoubleArray for the
 * absolute values and boxes each argument and the result as a heap number (about 890 MB per two whole-map chunk
 * builds, almost all of it from `triXYZ`, one call per triangle). Why not `Math.sqrt(x*x + y*y + z*z)`: that is a
 * different algorithm and differs in the last bit for some inputs. V8's `MathHypot` (src/builtins/math.tq) is:
 * the largest absolute value `max` (NaN arguments are skipped; max === Infinity returns Infinity first, then any
 * NaN returns NaN, then max === 0 returns 0), then a Kahan-compensated sum of (|v| / max)^2, then
 * `sqrt(sum) * max`. This reproduces those exact IEEE operations in that order, with scalars only, so the result is
 * identical (V8 never fuses a multiply-add). `geoKitHypot.test.ts` compares it with `Math.hypot` over random and
 * adversarial inputs (huge, tiny, subnormal, equal, zero, NaN, Infinity, negative zero).
 */
export function hypot3(x: number, y: number, z: number): number {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  let max = 0;
  if (ax > max) max = ax;
  if (ay > max) max = ay;
  if (az > max) max = az;
  if (max === Infinity) return Infinity;
  if (x !== x || y !== y || z !== z) return NaN;
  if (max === 0) return 0;
  let sum = 0, comp = 0;
  let n = ax / max;
  let summand = n * n - comp;
  let prelim = sum + summand;
  comp = (prelim - sum) - summand;
  sum = prelim;
  n = ay / max;
  summand = n * n - comp;
  prelim = sum + summand;
  comp = (prelim - sum) - summand;
  sum = prelim;
  n = az / max;
  summand = n * n - comp;
  prelim = sum + summand;
  sum = prelim;
  return Math.sqrt(sum) * max;
}

/** Allocation-free `Math.hypot(x, y)`, bit-identical to the builtin (see `hypot3`). */
export function hypot2(x: number, y: number): number {
  const ax = Math.abs(x), ay = Math.abs(y);
  let max = 0;
  if (ax > max) max = ax;
  if (ay > max) max = ay;
  if (max === Infinity) return Infinity;
  if (x !== x || y !== y) return NaN;
  if (max === 0) return 0;
  let sum = 0, comp = 0;
  let n = ax / max;
  let summand = n * n - comp;
  let prelim = sum + summand;
  comp = (prelim - sum) - summand;
  sum = prelim;
  n = ay / max;
  summand = n * n - comp;
  prelim = sum + summand;
  sum = prelim;
  return Math.sqrt(sum) * max;
}

const EMPTY_F64 = new Float64Array(0);
const POOL_MIN_CAP = 64;
const POOL_BUCKETS = 24;
const POOL_MAX_PER_BUCKET = 64;
const POOL_3: Float64Array[][] = Array.from({ length: POOL_BUCKETS }, () => []);
const POOL_1: Float64Array[][] = Array.from({ length: POOL_BUCKETS }, () => []);

function bucketForCap(cap: number): number {
  let b = 0;
  let c = POOL_MIN_CAP;
  while (c < cap && b + 1 < POOL_BUCKETS) {
    c <<= 1;
    b++;
  }
  return b;
}

function allocSlab3(b: number): Float64Array {
  const bucket = POOL_3[b];
  if (bucket.length > 0) return bucket.pop()!;
  return new Float64Array(3 * (POOL_MIN_CAP << b));
}

function allocSlab1(b: number): Float64Array {
  const bucket = POOL_1[b];
  if (bucket.length > 0) return bucket.pop()!;
  return new Float64Array(POOL_MIN_CAP << b);
}

function freeSlab3(arr: Float64Array): void {
  if (arr.length === 0) return;
  const b = bucketForCap(arr.length / 3);
  if (arr.length === 3 * (POOL_MIN_CAP << b) && POOL_3[b].length < POOL_MAX_PER_BUCKET) {
    POOL_3[b].push(arr);
  }
}

function freeSlab1(arr: Float64Array): void {
  if (arr.length === 0) return;
  const b = bucketForCap(arr.length);
  if (arr.length === (POOL_MIN_CAP << b) && POOL_1[b].length < POOL_MAX_PER_BUCKET) {
    POOL_1[b].push(arr);
  }
}

/**
 * First-allocation size hints per named chunk batch (`new GeoBatch('solid')`): the vertex count the same kind of
 * batch reached the last time it was released (decayed, so one huge chunk does not size every later one). A hinted
 * batch takes a pooled slab of about the right size on its first append instead of doubling 64 -> ... -> N and
 * copying the data at every step. Capacity never changes what is written, so output is identical.
 */
const SIZE_HINT = new Map<string, number>();

/**
 * Scratch tables for the primitives (`box`, `cylinder`, `dome`, roofs, `tri` / `quad`). Doubles passed as arguments to
 * a function TurboFan does not inline are boxed into heap numbers, one per argument per call (a 16-argument `quadXYZ`
 * call is ~250 bytes of garbage, and a whole-map build makes millions of them). So the primitives write their
 * vertices and colours into these Float64Arrays and call `emitTri` / `emitQuad` with small integer offsets, which
 * pass in registers and never allocate. `_V` holds xyz triples (a vertex is addressed by `3 * slot`), `_K` two
 * colour blocks of [r, g, b, emis] at offsets 0 and 4. Nothing re-enters between filling the tables and emitting.
 */
let _V = new Float64Array(768);
const _K = new Float64Array(8);

/** Grows `_V` to at least `n` doubles (contents are not kept: callers fill it after calling this). */
function ensureScratchV(n: number): void {
  if (_V.length < n) _V = new Float64Array(Math.max(n, _V.length * 2));
}

let _domeTrigCap = 0;
let _domeCos = EMPTY_F64;
let _domeSin = EMPTY_F64;

/**
 * Vertex storage (perf, 2026-11-30): the four attribute streams live in growable Float64Arrays with explicit
 * counts instead of `number[]` + `push`. Growing plain arrays to millions of doubles (and dropping them after
 * `toGeometry`) dominated the chunk build: `tri` was ~20% and GC ~11% of a whole-map build. Float64 (not Float32)
 * keeps every value bit-identical to the old arrays until `toGeometry` rounds to Float32 exactly as before, so
 * code that reads positions back (lot scaling, window-cell keys, roof-clutter culling) sees the same numbers.
 *
 * `pos` / `nor` / `col` / `emis` are read views (`subarray`, zero-copy, cached while the count is unchanged):
 * `.length`, indexing, iteration and in-place writes (`kit.cyl` re-tags emis) behave as with the old arrays.
 * They are NOT growable: append with `tri` / `quad` / the primitives, `pushVertex`, `pushTriRaw` or `append`,
 * and remove with `removeVertices`. Do not keep a view across appends (a grow swaps the buffer).
 */
export class GeoBatch {
  private _p: Float64Array = EMPTY_F64;
  private _n: Float64Array = EMPTY_F64;
  private _c: Float64Array = EMPTY_F64;
  private _e: Float64Array = EMPTY_F64;
  private _vc = 0;
  private _cap = 0;
  private _pv: Float64Array = EMPTY_F64;
  private _nv: Float64Array = EMPTY_F64;
  private _cv: Float64Array = EMPTY_F64;
  private _ev: Float64Array = EMPTY_F64;
  public useEmis = false;
  /** Names the batch for the first-allocation size hint (see `SIZE_HINT`); unnamed batches just double from 64. */
  private readonly _tag: string | null;

  constructor(tag: string | null = null) {
    this._tag = tag;
  }

  private ensureCap(addVerts: number): void {
    const need = this._vc + addVerts;
    if (need <= this._cap) return;
    let cap = this._cap < POOL_MIN_CAP ? POOL_MIN_CAP : this._cap * 2;
    if (this._cap === 0 && this._tag !== null) {
      const hint = SIZE_HINT.get(this._tag);
      if (hint !== undefined && hint > cap) cap = hint;
    }
    while (cap < need) cap *= 2;
    const b = bucketForCap(cap);
    const realCap = POOL_MIN_CAP << b;
    const np = allocSlab3(b);
    const nn = allocSlab3(b);
    const nc = allocSlab3(b);
    const ne = allocSlab1(b);
    const vc = this._vc;
    if (vc > 0) {
      const vc3 = vc * 3;
      np.set(this._p.subarray(0, vc3));
      nn.set(this._n.subarray(0, vc3));
      nc.set(this._c.subarray(0, vc3));
      ne.set(this._e.subarray(0, vc));
    }
    if (this._cap > 0) {
      freeSlab3(this._p);
      freeSlab3(this._n);
      freeSlab3(this._c);
      freeSlab1(this._e);
    }
    this._p = np;
    this._n = nn;
    this._c = nc;
    this._e = ne;
    this._cap = realCap;
  }

  /** Releases pooled attribute buffers after `toMesh` / `toGeometry` (or job cancellation). */
  release(): void {
    if (this._cap > 0) {
      if (this._tag !== null) {
        const prev = SIZE_HINT.get(this._tag) ?? 0;
        const decayed = prev - (prev >> 2);
        SIZE_HINT.set(this._tag, this._vc > decayed ? this._vc : decayed);
      }
      freeSlab3(this._p);
      freeSlab3(this._n);
      freeSlab3(this._c);
      freeSlab1(this._e);
      this._p = EMPTY_F64;
      this._n = EMPTY_F64;
      this._c = EMPTY_F64;
      this._e = EMPTY_F64;
      this._pv = EMPTY_F64;
      this._nv = EMPTY_F64;
      this._cv = EMPTY_F64;
      this._ev = EMPTY_F64;
      this._vc = 0;
      this._cap = 0;
    }
    this.useEmis = false;
    this.sink = null;
    this.lodNear?.release();
    this.lodFar?.release();
  }

  /** Positions, xyz per vertex (read view; see the class comment). */
  get pos(): Float64Array {
    const v = this._pv;
    const n3 = this._vc * 3;
    return v.length === n3 && v.buffer === this._p.buffer ? v : (this._pv = this._p.subarray(0, n3));
  }
  /** Normals, xyz per vertex (read view). */
  get nor(): Float64Array {
    const v = this._nv;
    const n3 = this._vc * 3;
    return v.length === n3 && v.buffer === this._n.buffer ? v : (this._nv = this._n.subarray(0, n3));
  }
  /** Linear vertex colours, rgb per vertex (read view). */
  get col(): Float64Array {
    const v = this._cv;
    const n3 = this._vc * 3;
    return v.length === n3 && v.buffer === this._c.buffer ? v : (this._cv = this._c.subarray(0, n3));
  }
  /** Per-vertex emissive / auxiliary scalar (read view). */
  get emis(): Float64Array {
    const v = this._ev;
    const n = this._vc;
    return v.length === n && v.buffer === this._e.buffer ? v : (this._ev = this._e.subarray(0, n));
  }

  /** Appends one vertex to all four streams (no `sink` redirect, like the direct pushes it replaces). */
  pushVertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, r: number, g: number, b: number, e: number): void {
    this.ensureCap(1);
    const vc = this._vc;
    const n = vc * 3;
    const p = this._p;
    p[n] = x; p[n + 1] = y; p[n + 2] = z;
    const q = this._n;
    q[n] = nx; q[n + 1] = ny; q[n + 2] = nz;
    const c = this._c;
    c[n] = r; c[n + 1] = g; c[n + 2] = b;
    this._e[vc] = e;
    this._vc = vc + 1;
  }

  /**
   * Appends one triangle with a shared normal and one colour per vertex, written as given (no normal computed, no
   * `sink` redirect, `useEmis` untouched): the terrain builder's own triangle path.
   */
  pushTriRaw(
    a: V3, b: V3, c: V3, nx: number, ny: number, nz: number,
    r0: number, g0: number, b0: number, r1: number, g1: number, b1: number, r2: number, g2: number, b2: number, e: number
  ): void {
    this.ensureCap(3);
    const vc = this._vc;
    const n = vc * 3;
    const p = this._p;
    p[n] = a[0]; p[n + 1] = a[1]; p[n + 2] = a[2];
    p[n + 3] = b[0]; p[n + 4] = b[1]; p[n + 5] = b[2];
    p[n + 6] = c[0]; p[n + 7] = c[1]; p[n + 8] = c[2];
    const q = this._n;
    q[n] = nx; q[n + 1] = ny; q[n + 2] = nz;
    q[n + 3] = nx; q[n + 4] = ny; q[n + 5] = nz;
    q[n + 6] = nx; q[n + 7] = ny; q[n + 8] = nz;
    const col = this._c;
    col[n] = r0; col[n + 1] = g0; col[n + 2] = b0;
    col[n + 3] = r1; col[n + 4] = g1; col[n + 5] = b1;
    col[n + 6] = r2; col[n + 7] = g2; col[n + 8] = b2;
    const em = this._e;
    em[vc] = e; em[vc + 1] = e; em[vc + 2] = e;
    this._vc = vc + 3;
  }

  /**
   * Appends all of `src`'s vertices (not its LOD children). With `k`, positions are scaled by `k` about
   * (cx, y0, cz) as `cx + (x - cx) * k` etc. (lotScale.ts); normals, colours and emis are copied as is.
   */
  append(src: GeoBatch, cx = 0, y0 = 0, cz = 0, k = 1): void {
    const sv = src._vc;
    if (sv === 0) return;
    this.ensureCap(sv);
    const vc = this._vc;
    const n = vc * 3;
    const spn = sv * 3;
    const sp = src._p;
    const p = this._p;
    if (k === 1 && cx === 0 && y0 === 0 && cz === 0) {
      p.set(sp.subarray(0, spn), n);
    } else {
      for (let i = 0; i < spn; i += 3) {
        p[n + i] = cx + (sp[i] - cx) * k;
        p[n + i + 1] = y0 + (sp[i + 1] - y0) * k;
        p[n + i + 2] = cz + (sp[i + 2] - cz) * k;
      }
    }
    this._n.set(src._n.subarray(0, spn), n);
    this._c.set(src._c.subarray(0, spn), n);
    this._e.set(src._e.subarray(0, sv), vc);
    this._vc = vc + sv;
    if (src.useEmis) this.useEmis = true;
  }

  /** Removes vertices [v0, v1) from all streams (what `splice` did on the old arrays, clamped the same way). */
  removeVertices(v0: number, v1: number): void {
    const vc = this._vc;
    if (v0 >= vc || v1 <= v0) return;
    const end = v1 > vc ? vc : v1;
    const del = end - v0;
    this._p.copyWithin(v0 * 3, end * 3, vc * 3);
    this._n.copyWithin(v0 * 3, end * 3, vc * 3);
    this._c.copyWithin(v0 * 3, end * 3, vc * 3);
    this._e.copyWithin(v0, end, vc);
    this._vc = vc - del;
  }
  /**
   * Building LOD children (renderer chunks only, see `enableLod`). `lodNear` holds fine detail drawn only at
   * near zoom, `lodFar` cheap substitutes drawn only at far zoom. `toGeometry` packs them into ONE geometry as
   * [lodNear | core | lodFar] so each LOD is a contiguous draw range (no extra draw calls).
   */
  public lodNear: GeoBatch | null = null;
  public lodFar: GeoBatch | null = null;
  /** While set, every triangle is redirected here (kit.ts `detail()` / `farOnly()` scopes). */
  public sink: GeoBatch | null = null;

  /** Attaches near/far LOD child batches (idempotent). */
  enableLod(): this {
    const t = this._tag;
    if (!this.lodNear) this.lodNear = new GeoBatch(t === null ? null : t + '.near');
    if (!this.lodFar) this.lodFar = new GeoBatch(t === null ? null : t + '.far');
    return this;
  }

  get vertexCount(): number {
    return this._vc;
  }

  /** Vertex count including LOD children (build-budget heuristics). */
  get totalVertexCount(): number {
    return this._vc + (this.lodNear ? this.lodNear._vc : 0) + (this.lodFar ? this.lodFar._vc : 0);
  }

  /**
   * Emits the triangle of scratch vertices at `_V[ia]`, `_V[ib]`, `_V[ic]` (xyz triples) with a computed flat normal
   * and the colour block `_K[co..co+3]` (r, g, b, emis). Takes only integers, so no call here boxes a double.
   * Redirects to `sink` like every triangle path (the sink then sets its own `useEmis`).
   */
  private emitTri(ia: number, ib: number, ic: number, co: number): void {
    if (this.sink) {
      this.sink.emitTri(ia, ib, ic, co);
      return;
    }
    const V = _V, K = _K;
    const ax = V[ia], ay = V[ia + 1], az = V[ia + 2];
    const bx = V[ib], by = V[ib + 1], bz = V[ib + 2];
    const cx = V[ic], cy = V[ic + 1], cz = V[ic + 2];
    const r = K[co], gg = K[co + 1], bb = K[co + 2], e = K[co + 3];
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    // `hypot3(nx, ny, nz) || 1`, written out: a non-inlined call would box its result (and three arguments).
    const hx = Math.abs(nx), hy = Math.abs(ny), hz = Math.abs(nz);
    let hm = 0;
    if (hx > hm) hm = hx;
    if (hy > hm) hm = hy;
    if (hz > hm) hm = hz;
    let len: number;
    if (hm === Infinity) len = Infinity;
    else if (nx !== nx || ny !== ny || nz !== nz) len = NaN;
    else if (hm === 0) len = 0;
    else {
      let sum = 0, comp = 0;
      let h = hx / hm;
      let summand = h * h - comp;
      let prelim = sum + summand;
      comp = (prelim - sum) - summand;
      sum = prelim;
      h = hy / hm;
      summand = h * h - comp;
      prelim = sum + summand;
      comp = (prelim - sum) - summand;
      sum = prelim;
      h = hz / hm;
      summand = h * h - comp;
      sum += summand;
      len = Math.sqrt(sum) * hm;
    }
    len = len || 1;
    nx /= len; ny /= len; nz /= len;
    this.ensureCap(3);
    const vc = this._vc;
    const n = vc * 3;
    const p = this._p;
    p[n] = ax; p[n + 1] = ay; p[n + 2] = az;
    p[n + 3] = bx; p[n + 4] = by; p[n + 5] = bz;
    p[n + 6] = cx; p[n + 7] = cy; p[n + 8] = cz;
    const q = this._n;
    q[n] = nx; q[n + 1] = ny; q[n + 2] = nz;
    q[n + 3] = nx; q[n + 4] = ny; q[n + 5] = nz;
    q[n + 6] = nx; q[n + 7] = ny; q[n + 8] = nz;
    const col = this._c;
    col[n] = r; col[n + 1] = gg; col[n + 2] = bb;
    col[n + 3] = r; col[n + 4] = gg; col[n + 5] = bb;
    col[n + 6] = r; col[n + 7] = gg; col[n + 8] = bb;
    const em = this._e;
    em[vc] = e; em[vc + 1] = e; em[vc + 2] = e;
    this._vc = vc + 3;
    if (e > 0) this.useEmis = true;
  }

  /** Quad a-b-c-d of scratch vertices as the triangles a-b-c and a-c-d (see `emitTri`). */
  private emitQuad(ia: number, ib: number, ic: number, id: number, co: number): void {
    this.emitTri(ia, ib, ic, co);
    this.emitTri(ia, ic, id, co);
  }

  /** Triangle from scalar coordinates with a computed flat normal (callers that inline pass no boxed doubles). */
  triXYZ(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    r: number, gg: number, bb: number, e = 0
  ): void {
    const V = _V, K = _K;
    V[0] = ax; V[1] = ay; V[2] = az;
    V[3] = bx; V[4] = by; V[5] = bz;
    V[6] = cx; V[7] = cy; V[8] = cz;
    K[0] = r; K[1] = gg; K[2] = bb; K[3] = e;
    this.emitTri(0, 3, 6, 0);
  }

  /** Quad a-b-c-d from scalar coordinates. */
  quadXYZ(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    r: number, gg: number, bb: number, e = 0
  ): void {
    const V = _V, K = _K;
    V[0] = ax; V[1] = ay; V[2] = az;
    V[3] = bx; V[4] = by; V[5] = bz;
    V[6] = cx; V[7] = cy; V[8] = cz;
    V[9] = dx; V[10] = dy; V[11] = dz;
    K[0] = r; K[1] = gg; K[2] = bb; K[3] = e;
    this.emitQuad(0, 3, 6, 9, 0);
  }

  /** Adds a triangle with a computed flat normal. */
  tri(a: V3, b: V3, c: V3, color: RGB, e = 0): void {
    const V = _V, K = _K;
    V[0] = a[0]; V[1] = a[1]; V[2] = a[2];
    V[3] = b[0]; V[4] = b[1]; V[5] = b[2];
    V[6] = c[0]; V[7] = c[1]; V[8] = c[2];
    K[0] = color[0]; K[1] = color[1]; K[2] = color[2]; K[3] = e;
    this.emitTri(0, 3, 6, 0);
  }

  /** Adds a triangle with a computed flat normal and per-vertex emissive/sway weights (`ea`, `eb`, `ec`). */
  triGrad(a: V3, b: V3, c: V3, color: RGB, ea: number, eb: number, ec: number): void {
    const dst = this.sink ?? this;
    const vc = dst._vc;
    this.tri(a, b, c, color, ea);
    const em = dst._e;
    em[vc] = ea;
    em[vc + 1] = eb;
    em[vc + 2] = ec;
    if (ea > 0 || eb > 0 || ec > 0) dst.useEmis = true;
  }

  /** Quad a-b-c-d with its own colour at every corner (light beams that fade out). Normals are not meaningful. */
  quadShade(a: V3, b: V3, c: V3, d: V3, ca: RGB, cb: RGB, cc: RGB, cd: RGB): void {
    this.pushTriRaw(a, b, c, 0, 1, 0, ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2], 0);
    this.pushTriRaw(a, c, d, 0, 1, 0, ca[0], ca[1], ca[2], cc[0], cc[1], cc[2], cd[0], cd[1], cd[2], 0);
  }

  /** Quad a-b-c-d (counter-clockwise when viewed from the front face). */
  quad(a: V3, b: V3, c: V3, d: V3, color: RGB, e = 0): void {
    const V = _V, K = _K;
    V[0] = a[0]; V[1] = a[1]; V[2] = a[2];
    V[3] = b[0]; V[4] = b[1]; V[5] = b[2];
    V[6] = c[0]; V[7] = c[1]; V[8] = c[2];
    V[9] = d[0]; V[10] = d[1]; V[11] = d[2];
    K[0] = color[0]; K[1] = color[1]; K[2] = color[2]; K[3] = e;
    this.emitQuad(0, 3, 6, 9, 0);
  }

  /**
   * Axis-aligned box (optionally rotated about Y by `rotY` around its centre).
   * (cx, cz) centre, y0 bottom, (sx, sy, sz) size. Side colours are auto-shaded unless provided.
   */
  box(
    cx: number,
    y0: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    color: RGB,
    opts: { top?: RGB; rotY?: number; noBottom?: boolean; sides?: RGB; e?: number; baseAo?: number } = {}
  ): void {
    const hx = sx / 2, hz = sz / 2, y1 = y0 + sy;
    const r = opts.rotY ?? 0;
    const cr = Math.cos(r), sr = Math.sin(r);
    const x00 = cx + -hx * cr - -hz * sr, z00 = cz + -hx * sr + -hz * cr;
    const x10 = cx + hx * cr - -hz * sr, z10 = cz + hx * sr + -hz * cr;
    const x11 = cx + hx * cr - hz * sr, z11 = cz + hx * sr + hz * cr;
    const x01 = cx + -hx * cr - hz * sr, z01 = cz + -hx * sr + hz * cr;
    const side = opts.sides ?? color;
    const top = opts.top ?? color;
    const e = opts.e ?? 0;
    const V = _V, K = _K;
    // Corner slots (offset 3 * slot): bottom 0 (-x,-z) 3 (+x,-z) 6 (+x,+z) 9 (-x,+z); top 12 15 18 21 likewise.
    V[0] = x00; V[1] = y0; V[2] = z00;
    V[3] = x10; V[4] = y0; V[5] = z10;
    V[6] = x11; V[7] = y0; V[8] = z11;
    V[9] = x01; V[10] = y0; V[11] = z01;
    V[12] = x00; V[13] = y1; V[14] = z00;
    V[15] = x10; V[16] = y1; V[17] = z10;
    V[18] = x11; V[19] = y1; V[20] = z11;
    V[21] = x01; V[22] = y1; V[23] = z01;
    K[0] = top[0]; K[1] = top[1]; K[2] = top[2]; K[3] = e;
    K[4] = side[0]; K[5] = side[1]; K[6] = side[2]; K[7] = e;
    this.emitQuad(12, 21, 18, 15, 0); // top (+Y)
    const ao = opts.baseAo ?? 1;
    const dst = this.sink ?? this;
    const sideStart = dst._vc;
    this.emitQuad(9, 6, 18, 21, 4); // +Z
    this.emitQuad(3, 0, 12, 15, 4); // -Z
    this.emitQuad(6, 3, 15, 18, 4); // +X
    this.emitQuad(0, 9, 21, 12, 4); // -X
    if (ao < 0.999) {
      // Darken only bottom corners (local indices 0, 1, 3 of each 6-vertex side quad): 0 extra triangles.
      const c = dst._c;
      for (let q = 0; q < 4; q++) {
        const b = sideStart + q * 6;
        for (const k of [0, 1, 3]) {
          const ci = (b + k) * 3;
          c[ci] *= ao;
          c[ci + 1] *= ao;
          c[ci + 2] *= ao;
        }
      }
    }
    if (!opts.noBottom) this.emitQuad(0, 3, 6, 9, 4);
  }

  /** Vertical cylinder / prism with `seg` sides. Optional `eTop` linearly blends `aEmis` from base to top. */
  cylinder(cx: number, y0: number, cz: number, r: number, h: number, color: RGB, seg = 8, topR = r, capColor?: RGB, e = 0, eTop = e): void {
    const y1 = y0 + h;
    const ring = seg + 1;
    ensureScratchV(3 * (2 * ring + 1));
    const V = _V, K = _K;
    // Slots: bottom ring 0..seg, top ring ring..ring+seg, cap centre 2 * ring.
    const tb = 3 * ring, cc = 6 * ring;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const o = 3 * i;
      V[o] = cx + ca * r; V[o + 1] = y0; V[o + 2] = cz + sa * r;
      V[tb + o] = cx + ca * topR; V[tb + o + 1] = y1; V[tb + o + 2] = cz + sa * topR;
    }
    V[cc] = cx; V[cc + 1] = y1; V[cc + 2] = cz;
    const capC = capColor ?? color;
    K[0] = color[0]; K[1] = color[1]; K[2] = color[2]; K[3] = e;
    K[4] = capC[0]; K[5] = capC[1]; K[6] = capC[2]; K[7] = e;
    const grad = eTop !== e;
    const dst = grad ? (this.sink ?? this) : null;
    for (let i = 0; i < seg; i++) {
      const b0 = 3 * i, b1 = b0 + 3, t0 = tb + b0, t1 = t0 + 3;
      const vc = dst ? dst._vc : 0;
      if (topR <= 0.0001) {
        this.emitTri(b0, t0, b1, 0);
        if (dst) {
          const em = dst._e;
          em[vc] = e; em[vc + 1] = eTop; em[vc + 2] = e;
        }
      } else {
        this.emitQuad(b0, t0, t1, b1, 0);
        this.emitTri(cc, t1, t0, 4);
        if (dst) {
          const em = dst._e;
          em[vc] = e; em[vc + 1] = eTop; em[vc + 2] = eTop;
          em[vc + 3] = e; em[vc + 4] = eTop; em[vc + 5] = e;
          em[vc + 6] = eTop; em[vc + 7] = eTop; em[vc + 8] = eTop;
        }
      }
    }
    if (dst && (e > 0 || eTop > 0)) dst.useEmis = true;
  }

  /** Hemisphere / dome. Optional `eTop` interpolates `aEmis` from equator (`e`) to apex (`eTop`). */
  dome(cx: number, y0: number, cz: number, r: number, color: RGB, seg = 10, rings = 4, hScale = 1, e = 0, eTop = e): void {
    if (seg + 1 > _domeTrigCap) {
      _domeTrigCap = Math.max(seg + 1, 32);
      _domeCos = new Float64Array(_domeTrigCap);
      _domeSin = new Float64Array(_domeTrigCap);
    }
    ensureScratchV(3 * (rings + 1) * (seg + 1));
    const cosA = _domeCos, sinA = _domeSin;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      cosA[i] = Math.cos(a);
      sinA[i] = Math.sin(a);
    }
    const V = _V, K = _K;
    for (let j = 0; j <= rings; j++) {
      const p = (j / rings) * Math.PI * 0.5;
      const cp = Math.cos(p), y = y0 + Math.sin(p) * r * hScale;
      const rowOff = j * (seg + 1);
      for (let i = 0; i <= seg; i++) {
        const o = 3 * (rowOff + i);
        V[o] = cx + cosA[i] * cp * r;
        V[o + 1] = y;
        V[o + 2] = cz + sinA[i] * cp * r;
      }
    }
    K[0] = color[0]; K[1] = color[1]; K[2] = color[2]; K[3] = e;
    const grad = eTop !== e;
    const dst = grad ? (this.sink ?? this) : null;
    for (let j = 0; j < rings; j++) {
      const r0 = j * (seg + 1), r1 = r0 + seg + 1;
      const ej = grad ? e + (eTop - e) * (j / rings) : e;
      const ej1 = grad ? e + (eTop - e) * ((j + 1) / rings) : e;
      for (let i = 0; i < seg; i++) {
        const i00 = 3 * (r0 + i), i10 = 3 * (r1 + i), i01 = 3 * (r0 + i + 1);
        const vc = dst ? dst._vc : 0;
        if (j === rings - 1) {
          this.emitTri(i00, i10, i01, 0);
          if (dst) {
            const em = dst._e;
            em[vc] = ej; em[vc + 1] = ej1; em[vc + 2] = ej;
          }
        } else {
          this.emitQuad(i00, i10, 3 * (r1 + i + 1), i01, 0);
          if (dst) {
            const em = dst._e;
            em[vc] = ej; em[vc + 1] = ej1; em[vc + 2] = ej1;
            em[vc + 3] = ej; em[vc + 4] = ej1; em[vc + 5] = ej;
          }
        }
      }
    }
    if (dst && (e > 0 || eTop > 0)) dst.useEmis = true;
  }

  /** Gable roof over an axis-aligned rectangle; ridge along X if `ridgeX` else along Z. */
  gableRoof(cx: number, y0: number, cz: number, sx: number, sz: number, h: number, color: RGB, ridgeX = true, overhang = 0.02): void {
    const hx = sx / 2 + overhang, hz = sz / 2 + overhang, y1 = y0 + h;
    const V = _V, K = _K;
    // Eave corners: A slot 0, B 3, C 6, D 9; ridge ends: slots 12 and 15. Colour 0 = roof, colour 4 = gable ends
    // (`shade(color, 0.82)`, written out so no array is allocated).
    K[0] = color[0]; K[1] = color[1]; K[2] = color[2]; K[3] = 0;
    K[4] = Math.min(1, color[0] * 0.82); K[5] = Math.min(1, color[1] * 0.82); K[6] = Math.min(1, color[2] * 0.82); K[7] = 0;
    V[0] = cx - hx; V[1] = y0; V[2] = cz - hz;
    V[3] = cx + hx; V[4] = y0; V[5] = cz - hz;
    V[6] = cx + hx; V[7] = y0; V[8] = cz + hz;
    V[9] = cx - hx; V[10] = y0; V[11] = cz + hz;
    if (ridgeX) {
      V[12] = cx - hx; V[13] = y1; V[14] = cz;
      V[15] = cx + hx; V[16] = y1; V[17] = cz;
      this.emitQuad(3, 0, 12, 15, 0);
      this.emitQuad(9, 6, 15, 12, 0);
      this.emitTri(0, 9, 12, 4);
      this.emitTri(6, 3, 15, 4);
    } else {
      V[12] = cx; V[13] = y1; V[14] = cz + hz;
      V[15] = cx; V[16] = y1; V[17] = cz - hz;
      this.emitQuad(0, 9, 12, 15, 0);
      this.emitQuad(6, 3, 15, 12, 0);
      this.emitTri(3, 0, 15, 4);
      this.emitTri(9, 6, 12, 4);
    }
  }

  /** Hip / pyramid roof. */
  hipRoof(cx: number, y0: number, cz: number, sx: number, sz: number, h: number, color: RGB): void {
    const hx = sx / 2, hz = sz / 2, y1 = y0 + h;
    const V = _V, K = _K;
    // Eave corners A 0, B 3, C 6, D 9; apex / ridge ends 12 and 15. Colour 0 = roof, colour 4 = `shade(color, 0.9)`.
    K[0] = color[0]; K[1] = color[1]; K[2] = color[2]; K[3] = 0;
    K[4] = Math.min(1, color[0] * 0.9); K[5] = Math.min(1, color[1] * 0.9); K[6] = Math.min(1, color[2] * 0.9); K[7] = 0;
    V[0] = cx - hx; V[1] = y0; V[2] = cz - hz;
    V[3] = cx + hx; V[4] = y0; V[5] = cz - hz;
    V[6] = cx + hx; V[7] = y0; V[8] = cz + hz;
    V[9] = cx - hx; V[10] = y0; V[11] = cz + hz;
    if (Math.abs(sx - sz) < 1e-5) {
      V[12] = cx; V[13] = y1; V[14] = cz;
      this.emitTri(3, 0, 12, 0);
      this.emitTri(9, 6, 12, 0);
      this.emitTri(0, 9, 12, 4);
      this.emitTri(6, 3, 12, 4);
    } else if (sx > sz) {
      const inset = (sx - sz) / 2;
      V[12] = cx - inset; V[13] = y1; V[14] = cz; // r0x
      V[15] = cx + inset; V[16] = y1; V[17] = cz; // r1x
      this.emitQuad(3, 0, 12, 15, 0); // -Z
      this.emitQuad(9, 6, 15, 12, 0); // +Z
      this.emitTri(0, 9, 12, 4); // -X
      this.emitTri(6, 3, 15, 4); // +X
    } else {
      const inset = (sz - sx) / 2;
      V[12] = cx; V[13] = y1; V[14] = cz - inset; // r0z
      V[15] = cx; V[16] = y1; V[17] = cz + inset; // r1z
      this.emitQuad(0, 9, 15, 12, 4); // -X
      this.emitQuad(6, 3, 12, 15, 4); // +X
      this.emitTri(3, 0, 12, 0); // -Z
      this.emitTri(9, 6, 15, 0); // +Z
    }
  }

  /**
   * Flat ribbon following a polyline at per-point heights (roads, rails, lane paint).
   * `pts` are [x, y, z]; width is total width. Optional lateral offset.
   */
  ribbon(pts: V3[], width: number, color: RGB, lift = 0, offset = 0, e = 0): void {
    if (pts.length < 2) return;
    const clean: V3[] = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const prev = clean[clean.length - 1];
      if (hypot2(pts[i][0] - prev[0], pts[i][2] - prev[2]) > 1e-6) {
        clean.push(pts[i]);
      }
    }
    if (clean.length < 2) return;
    const left: V3[] = [], right: V3[] = [];
    for (let i = 0; i < clean.length; i++) {
      const p = clean[i];
      const pPrev = clean[Math.max(0, i - 1)], pNext = clean[Math.min(clean.length - 1, i + 1)];
      let dx = pNext[0] - pPrev[0], dz = pNext[2] - pPrev[2];
      const l = hypot2(dx, dz) || 1;
      dx /= l; dz /= l;
      const nx = -dz, nz = dx;
      const hw = width / 2;
      left.push([p[0] + nx * (offset + hw), p[1] + lift, p[2] + nz * (offset + hw)]);
      right.push([p[0] + nx * (offset - hw), p[1] + lift, p[2] + nz * (offset - hw)]);
    }
    for (let i = 0; i < clean.length - 1; i++) {
      this.quad(right[i], left[i], left[i + 1], right[i + 1], color, e);
    }
  }

  /** Extruded vertical wall strip along a polyline (curbs, parapets, bridge decks sides). */
  wallAlong(pts: V3[], offset: number, h: number, thick: number, color: RGB, topColor?: RGB): void {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      let dx = b[0] - a[0], dz = b[2] - a[2];
      const l = hypot2(dx, dz) || 1;
      dx /= l; dz /= l;
      const nx = -dz, nz = dx;
      const cx = (a[0] + b[0]) / 2 + nx * offset, cz = (a[2] + b[2]) / 2 + nz * offset;
      const y0 = Math.min(a[1], b[1]);
      this.box(cx, y0, cz, l + thick * 0.5, h + Math.abs(a[1] - b[1]), thick, color, {
        rotY: Math.atan2(dz, dx),
        top: topColor,
        noBottom: true,
      });
    }
  }

  merge(other: GeoBatch): void {
    this.append(other);
  }

  /**
   * `winCells` adds the per-face `aWinCell` attribute (see `fillWindowCells`) used by the window materials'
   * night on/off hash; only the emissive / glass chunk batches need it.
   */
  toGeometry(forceEmis = false, winCells = false): THREE.BufferGeometry | null {
    const near = this.lodNear && this.lodNear.pos.length > 0 ? this.lodNear : null;
    const far = this.lodFar && this.lodFar.pos.length > 0 ? this.lodFar : null;
    const parts: GeoBatch[] = [];
    if (near) parts.push(near);
    parts.push(this);
    if (far) parts.push(far);
    let n = 0;
    let useEmis = forceEmis;
    for (const b of parts) {
      n += b.pos.length;
      useEmis = useEmis || b.useEmis;
    }
    if (n === 0) return null;
    const posArr = new Float32Array(n);
    const norArr = new Float32Array(n);
    const colArr = new Float32Array(n);
    const emisArr = useEmis ? new Float32Array(n / 3) : null;
    const cellArr = useEmis && winCells ? new Float32Array(n / 3) : null;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let o = 0;
    for (const b of parts) {
      const bp = b.pos, bnor = b.nor, bcol = b.col, bem = b.emis;
      const bn = bp.length;
      // One fused pass (Float64 -> Float32 rounding happens on store, as with the old number[]). Measured faster
      // than three Float32Array.set(Float64Array) calls, which V8 runs as a slow converting copy.
      for (let i = 0; i < bn; i += 3) {
        const x = bp[i], y = bp[i + 1], z = bp[i + 2];
        const j = o + i;
        posArr[j] = x; posArr[j + 1] = y; posArr[j + 2] = z;
        norArr[j] = bnor[i]; norArr[j + 1] = bnor[i + 1]; norArr[j + 2] = bnor[i + 2];
        colArr[j] = bcol[i]; colArr[j + 1] = bcol[i + 1]; colArr[j + 2] = bcol[i + 2];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      if (emisArr && bem.length === bn / 3) emisArr.set(bem, o / 3);
      if (cellArr) fillWindowCells(bp, bcol, bem.length === bn / 3 ? bem : null, cellArr, o / 3, bn / 3);
      o += bn;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(norArr, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    if (emisArr) g.setAttribute('aEmis', new THREE.BufferAttribute(emisArr, 1));
    if (cellArr) g.setAttribute('aWinCell', new THREE.BufferAttribute(cellArr, 1));
    if (near || far) {
      // Vertex ranges per LOD: near = [lodNear | core], far = [core | lodFar].
      const nNear = near ? near.pos.length / 3 : 0;
      const nCore = this.pos.length / 3;
      const nFar = far ? far.pos.length / 3 : 0;
      const lodRange: GeoLodRange = { nearStart: 0, nearCount: nNear + nCore, farStart: nNear, farCount: nCore + nFar };
      g.userData.lodRange = lodRange;
      g.setDrawRange(0, lodRange.nearCount);
    }
    g.boundingBox = new THREE.Box3(
      new THREE.Vector3(minX, minY, minZ),
      new THREE.Vector3(maxX, maxY, maxZ)
    );
    const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
    const r = hypot3(maxX - minX, maxY - minY, maxZ - minZ) * 0.5;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), r);
    return g;
  }

  toMesh(material: THREE.Material, castShadow = true, receiveShadow = true, forceEmis = false, winCells = false): THREE.Mesh | null {
    const g = this.toGeometry(forceEmis, winCells);
    if (!g) return null;
    const m = new THREE.Mesh(g, material);
    m.castShadow = castShadow;
    m.receiveShadow = receiveShadow;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    return m;
  }
}

/** Catmull-Rom sample of a 2D/3D polyline into a smooth curve. */
export function smoothPolyline(pts: V3[], samplesPerSeg = 4): V3[] {
  if (pts.length < 3) return pts.slice();
  const out: V3[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < samplesPerSeg; s++) {
      const t = s / samplesPerSeg, t2 = t * t, t3 = t2 * t;
      const f = (k: 0 | 1 | 2): number =>
        0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
      out.push([f(0), f(1), f(2)]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
