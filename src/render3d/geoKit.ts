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

export class GeoBatch {
  public pos: number[] = [];
  public nor: number[] = [];
  public col: number[] = [];
  public emis: number[] = [];
  public useEmis = false;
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
    if (!this.lodNear) this.lodNear = new GeoBatch();
    if (!this.lodFar) this.lodFar = new GeoBatch();
    return this;
  }

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  /** Vertex count including LOD children (build-budget heuristics). */
  get totalVertexCount(): number {
    return this.pos.length / 3 + (this.lodNear ? this.lodNear.pos.length / 3 : 0) + (this.lodFar ? this.lodFar.pos.length / 3 : 0);
  }

  /** Adds a triangle with a computed flat normal. */
  tri(a: V3, b: V3, c: V3, color: RGB, e = 0): void {
    if (this.sink) {
      this.sink.tri(a, b, c, color, e);
      return;
    }
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < 3; i++) {
      this.nor.push(nx, ny, nz);
      this.col.push(color[0], color[1], color[2]);
      this.emis.push(e);
    }
    if (e > 0) this.useEmis = true;
  }

  /** Quad a-b-c-d (counter-clockwise when viewed from the front face). */
  quad(a: V3, b: V3, c: V3, d: V3, color: RGB, e = 0): void {
    this.tri(a, b, c, color, e);
    this.tri(a, c, d, color, e);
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
    opts: { top?: RGB; rotY?: number; noBottom?: boolean; sides?: RGB; e?: number } = {}
  ): void {
    const hx = sx / 2, hz = sz / 2, y1 = y0 + sy;
    const r = opts.rotY ?? 0;
    const cr = Math.cos(r), sr = Math.sin(r);
    const P = (lx: number, y: number, lz: number): V3 => [cx + lx * cr - lz * sr, y, cz + lx * sr + lz * cr];
    const p000 = P(-hx, y0, -hz), p100 = P(hx, y0, -hz), p110 = P(hx, y0, hz), p010 = P(-hx, y0, hz);
    const p001 = P(-hx, y1, -hz), p101 = P(hx, y1, -hz), p111 = P(hx, y1, hz), p011 = P(-hx, y1, hz);
    const side = opts.sides ?? color;
    const top = opts.top ?? color;
    const e = opts.e ?? 0;
    this.quad(p001, p011, p111, p101, top, e); // top (+Y)
    this.quad(p010, p110, p111, p011, side, e); // +Z
    this.quad(p100, p000, p001, p101, side, e); // -Z
    this.quad(p110, p100, p101, p111, side, e); // +X
    this.quad(p000, p010, p011, p001, side, e); // -X
    if (!opts.noBottom) this.quad(p000, p100, p110, p010, side, e);
  }

  /** Vertical cylinder / prism with `seg` sides. */
  cylinder(cx: number, y0: number, cz: number, r: number, h: number, color: RGB, seg = 8, topR = r, capColor?: RGB): void {
    const y1 = y0 + h;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const b0: V3 = [cx + Math.cos(a0) * r, y0, cz + Math.sin(a0) * r];
      const b1: V3 = [cx + Math.cos(a1) * r, y0, cz + Math.sin(a1) * r];
      const t0: V3 = [cx + Math.cos(a0) * topR, y1, cz + Math.sin(a0) * topR];
      const t1: V3 = [cx + Math.cos(a1) * topR, y1, cz + Math.sin(a1) * topR];
      if (topR <= 0.0001) {
        this.tri(b0, t0, b1, color);
      } else {
        this.quad(b0, t0, t1, b1, color);
        this.tri([cx, y1, cz], t1, t0, capColor ?? color);
      }
    }
  }

  /** Hemisphere / dome. */
  dome(cx: number, y0: number, cz: number, r: number, color: RGB, seg = 10, rings = 4, hScale = 1): void {
    for (let j = 0; j < rings; j++) {
      const p0 = (j / rings) * Math.PI * 0.5, p1 = ((j + 1) / rings) * Math.PI * 0.5;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
        const v = (a: number, p: number): V3 => [
          cx + Math.cos(a) * Math.cos(p) * r,
          y0 + Math.sin(p) * r * hScale,
          cz + Math.sin(a) * Math.cos(p) * r,
        ];
        if (j === rings - 1) this.tri(v(a0, p0), v(a0, p1), v(a1, p0), color);
        else this.quad(v(a0, p0), v(a0, p1), v(a1, p1), v(a1, p0), color);
      }
    }
  }

  /** Gable roof over an axis-aligned rectangle; ridge along X if `ridgeX` else along Z. */
  gableRoof(cx: number, y0: number, cz: number, sx: number, sz: number, h: number, color: RGB, ridgeX = true, overhang = 0.02): void {
    const hx = sx / 2 + overhang, hz = sz / 2 + overhang, y1 = y0 + h;
    const gable = shade(color, 0.82);
    if (ridgeX) {
      const a: V3 = [cx - hx, y0, cz - hz], b: V3 = [cx + hx, y0, cz - hz];
      const c: V3 = [cx + hx, y0, cz + hz], d: V3 = [cx - hx, y0, cz + hz];
      const r0: V3 = [cx - hx, y1, cz], r1: V3 = [cx + hx, y1, cz];
      this.quad(b, a, r0, r1, color);
      this.quad(d, c, r1, r0, color);
      this.tri(a, d, r0, gable);
      this.tri(c, b, r1, gable);
    } else {
      const a: V3 = [cx - hx, y0, cz - hz], b: V3 = [cx + hx, y0, cz - hz];
      const c: V3 = [cx + hx, y0, cz + hz], d: V3 = [cx - hx, y0, cz + hz];
      const r0: V3 = [cx, y1, cz - hz], r1: V3 = [cx, y1, cz + hz];
      this.quad(a, d, r1, r0, color);
      this.quad(c, b, r0, r1, color);
      this.tri(b, a, r0, gable);
      this.tri(d, c, r1, gable);
    }
  }

  /** Hip / pyramid roof. */
  hipRoof(cx: number, y0: number, cz: number, sx: number, sz: number, h: number, color: RGB): void {
    const hx = sx / 2, hz = sz / 2, y1 = y0 + h;
    const a: V3 = [cx - hx, y0, cz - hz], b: V3 = [cx + hx, y0, cz - hz];
    const c: V3 = [cx + hx, y0, cz + hz], d: V3 = [cx - hx, y0, cz + hz];
    const side = shade(color, 0.9);
    if (Math.abs(sx - sz) < 1e-5) {
      const peak: V3 = [cx, y1, cz];
      this.tri(b, a, peak, color);
      this.tri(d, c, peak, color);
      this.tri(a, d, peak, side);
      this.tri(c, b, peak, side);
    } else if (sx > sz) {
      const inset = (sx - sz) / 2;
      const r0: V3 = [cx - inset, y1, cz], r1: V3 = [cx + inset, y1, cz];
      this.quad(b, a, r0, r1, color); // -Z
      this.quad(d, c, r1, r0, color); // +Z
      this.tri(a, d, r0, side); // -X
      this.tri(c, b, r1, side); // +X
    } else {
      const inset = (sz - sx) / 2;
      const r0: V3 = [cx, y1, cz - inset], r1: V3 = [cx, y1, cz + inset];
      this.quad(a, d, r1, r0, side); // -X
      this.quad(c, b, r0, r1, side); // +X
      this.tri(b, a, r0, color); // -Z
      this.tri(d, c, r1, color); // +Z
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
      if (Math.hypot(pts[i][0] - prev[0], pts[i][2] - prev[2]) > 1e-6) {
        clean.push(pts[i]);
      }
    }
    if (clean.length < 2) return;
    const left: V3[] = [], right: V3[] = [];
    for (let i = 0; i < clean.length; i++) {
      const p = clean[i];
      const pPrev = clean[Math.max(0, i - 1)], pNext = clean[Math.min(clean.length - 1, i + 1)];
      let dx = pNext[0] - pPrev[0], dz = pNext[2] - pPrev[2];
      const l = Math.hypot(dx, dz) || 1;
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
      const l = Math.hypot(dx, dz) || 1;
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
    this.pos.push(...other.pos);
    this.nor.push(...other.nor);
    this.col.push(...other.col);
    this.emis.push(...other.emis);
    this.useEmis = this.useEmis || other.useEmis;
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
      const bn = b.pos.length;
      for (let i = 0; i < bn; i += 3) {
        const x = b.pos[i], y = b.pos[i + 1], z = b.pos[i + 2];
        const j = o + i;
        posArr[j] = x; posArr[j + 1] = y; posArr[j + 2] = z;
        norArr[j] = b.nor[i]; norArr[j + 1] = b.nor[i + 1]; norArr[j + 2] = b.nor[i + 2];
        colArr[j] = b.col[i]; colArr[j + 1] = b.col[i + 1]; colArr[j + 2] = b.col[i + 2];
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
        if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
      }
      if (emisArr && b.emis.length === bn / 3) {
        const vo = o / 3;
        for (let i = 0; i < b.emis.length; i++) emisArr[vo + i] = b.emis[i];
      }
      if (cellArr) fillWindowCells(b.pos, b.col, b.emis.length === bn / 3 ? b.emis : null, cellArr, o / 3, bn / 3);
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
    const r = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5;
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
