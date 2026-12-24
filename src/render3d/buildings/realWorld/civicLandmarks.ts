/**
 * Civic and culture buildings modelled on real ones.
 *
 *  opera_house       → sail-roofed opera house (Sydney Opera House): tiled shells on a granite podium in the harbour
 *  observation_tower → wrought-iron tower (Eiffel Tower, Paris): four curved lattice legs, arches, three decks
 *  amphitheater      → broken stone arena (Colosseum, Rome): arcaded ring, half of the tall outer wall gone
 *  cathedral         → many-spired basilica (Sagrada Familia, Barcelona): tapering towers around a tall crossed spire
 *  museum            → palace museum with glass pyramid (Louvre, Paris)
 *  library           → drum-and-box library (Stockholm Public Library): tall orange rotunda over a square base
 *  town_hall         → brick city hall with crowned tower (Stockholm City Hall)
 *  courthouse        → marble temple courthouse (US Supreme Court, Washington)
 *  fire_station      → red-brick fire house with watch tower (Victorian London fire stations)
 *  police_station    → castellated sandstone police station (55 Abbeyhill, Edinburgh)
 *  hospital          → white sun-terrace hospital (Paimio Sanatorium, Finland)
 *  stadium           → cushion-skinned stadium (Allianz Arena, Munich)
 *  university        → domed round library (Radcliffe Camera, Oxford)
 *
 * Window glass stays below e = 0.9 and nothing glows on dark, abandoned or damaged lots. Per-lot and per-pane
 * rolls use salts 540–569 only. Stacked faces are at least 0.002 apart.
 */
import type { GeoBatch } from '../../geoKit.ts';
import { blueLamps } from '../civicKit.ts';
import { archFace } from '../heroKit.ts';
import {
  Frame,
  Lot,
  P,
  RGB,
  V3,
  beacon,
  bench,
  car,
  cornice,
  detail,
  farOnly,
  flagPole,
  fountain,
  groundPlaza,
  hash01,
  hvac,
  lampPost,
  mix,
  pad,
  parapet,
  rgb,
  shade,
  weatherCol,
} from '../kit.ts';
import { perfOn } from '../../perf/perfFlags.ts';
import { FLOOD_CROWN_E, FLOOD_WASH_E, floodWash, floodlights } from '../landmarks.ts';
import { floodlight } from './offices.ts';
import type { RealWorldDesign } from './types.ts';

/* ------------------------------------------------------------------------------------------ */
/* Shared helpers                                                                              */
/* ------------------------------------------------------------------------------------------ */
interface Ctx {
  lot: Lot;
  f: Frame;
  s: GeoBatch;
  e: GeoBatch;
  g: GeoBatch;
  m: GeoBatch;
  hu: number;
  hv: number;
  /** Height scale: 1 on a single tile, a little taller on big lots. */
  ys: number;
  boarded: boolean;
  /** 0 when the lot is dark, abandoned or damaged. */
  lit: number;
  wc: (c: RGB) => RGB;
  seed: number;
}

function ctx(lot: Lot, k: number): Ctx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const f = lot.f;
  return {
    lot,
    f,
    s: f.b.s,
    e: f.b.e,
    g: f.b.g,
    m: f.b.m,
    hu: lot.hu,
    hv: lot.hv,
    ys: 1 + 0.38 * Math.max(0, Math.min(lot.hu, lot.hv) - 0.5),
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    seed: lot.tx * k + lot.ty * 37,
  };
}

const GLASS = rgb('#4a6074');
const GLOW = rgb('#ffe0aa');
const LAMP = rgb('#ffe7b0');
const IRON = rgb('#2f343a');
// yard paint, matching the ordinary fire, police and hospital designs in civic.ts
const ROAD_YELLOW = rgb('#d8ac2e');
const CHALK = rgb('#ece8da');
const PATROL_BLUE = rgb('#27487f');

/** Window quad: lit panes glow softly, dead lots get boards. */
function glaze(c: Ctx, a: V3, b: V3, cc: V3, d: V3, key: number, day: RGB = GLASS): void {
  const h = hash01(c.seed + key * 17, (key % 97) + 3, 540);
  if (c.boarded) c.f.quad(c.s, a, b, cc, d, c.wc(shade(P.wood, 0.7 + h * 0.3)));
  else if (c.lit > 0 && h < c.lit * 0.8) c.f.quad(c.e, a, b, cc, d, mix(day, GLOW, 0.1), 0.38 + 0.38 * hash01(c.seed + key, key % 53, 541));
  else c.f.quad(c.s, a, b, cc, d, day);
}

/** Point on the wall plane through (cu, cv) with outward normal (nu, nv): tangent t, height y, `off` proud. */
function wp(cu: number, cv: number, nu: number, nv: number, t: number, y: number, off: number): V3 {
  return [cu + nu * off + nv * t, y, cv + nv * off - nu * t];
}

function pane(c: Ctx, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, key: number, off = 0.004, day: RGB = GLASS): void {
  glaze(c, wp(cu, cv, nu, nv, t0, y0, off), wp(cu, cv, nu, nv, t1, y0, off), wp(cu, cv, nu, nv, t1, y1, off), wp(cu, cv, nu, nv, t0, y1, off), key, day);
}

/** Round-headed window on a wall plane. */
function archPane(c: Ctx, cu: number, cv: number, nu: number, nv: number, t: number, hw: number, y0: number, y1: number, key: number, off = 0.004, day: RGB = GLASS, seg = 5): void {
  const h = hash01(c.seed + key * 17, (key % 97) + 3, 540);
  if (c.boarded) archFace(c.f, c.s, cu, cv, nu, nv, t, hw, y0, y1, c.wc(shade(P.wood, 0.7 + h * 0.3)), 0, off, seg);
  else if (c.lit > 0 && h < c.lit * 0.8) archFace(c.f, c.e, cu, cv, nu, nv, t, hw, y0, y1, mix(day, GLOW, 0.12), 0.38 + 0.36 * h, off, seg);
  else archFace(c.f, c.s, cu, cv, nu, nv, t, hw, y0, y1, day, 0, off, seg);
}

interface Side {
  d: number;
  nu: number;
  nv: number;
  cu: number;
  cv: number;
  w: number;
}

/** The four wall planes of a rect: 0 front (+v), 1 right (+u), 2 back, 3 left. */
function sidesOf(u0: number, v0: number, u1: number, v1: number): Side[] {
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  return [
    { d: 0, nu: 0, nv: 1, cu: um, cv: v1, w: u1 - u0 },
    { d: 1, nu: 1, nv: 0, cu: u1, cv: vm, w: v1 - v0 },
    { d: 2, nu: 0, nv: -1, cu: um, cv: v0, w: u1 - u0 },
    { d: 3, nu: -1, nv: 0, cu: u0, cv: vm, w: v1 - v0 },
  ];
}

interface RowOpts {
  key: number;
  pitch?: number;
  wFrac?: number;
  arched?: boolean;
  sides?: number[];
  frame?: RGB;
  day?: RGB;
  /** Skip bays whose centre is within this distance of the front centre. */
  gap?: number;
  maxBays?: number;
}

/** A row of windows round a rect, with near-only sills and glazing bars. */
function windowRow(c: Ctx, u0: number, v0: number, u1: number, v1: number, y0: number, y1: number, o: RowOpts): void {
  const { f, s } = c;
  for (const side of sidesOf(u0, v0, u1, v1)) {
    if (o.sides && !o.sides.includes(side.d)) continue;
    const { cu, cv, nu, nv, w, d } = side;
    const n = Math.max(1, Math.min(o.maxBays ?? 14, Math.round(w / (o.pitch ?? 0.1))));
    const bw = w / n;
    const hw = (bw * (o.wFrac ?? 0.52)) / 2;
    for (let i = 0; i < n; i++) {
      const t = -w / 2 + (i + 0.5) * bw;
      if (o.gap && d === 0 && Math.abs(t) < o.gap) continue;
      const key = o.key + d * 31 + i;
      if (o.arched) archPane(c, cu, cv, nu, nv, t, hw, y0, y1, key, 0.004, o.day);
      else pane(c, cu, cv, nu, nv, t - hw, t + hw, y0, y1, key, 0.004, o.day);
      if (o.frame) {
        const frame = o.frame;
        detail(f, () => {
          f.face(s, cu, cv, nu, nv, t - hw - 0.006, t + hw + 0.006, y0 - 0.008, y0 - 0.001, frame, 0, 0.0065);
          f.face(s, cu, cv, nu, nv, t - 0.002, t + 0.002, y0, y1 - (o.arched ? hw : 0), frame, 0, 0.0065);
        });
      }
    }
  }
}

/** Quad (or triangle) wound so that it faces along `n`; slivers are dropped. */
function quadN(c: Ctx, bat: GeoBatch, a: V3, b: V3, cc: V3, d: V3, n: V3, col: RGB, e = 0): void {
  triN(c, bat, a, b, cc, n, col, e);
  triN(c, bat, a, cc, d, n, col, e);
}

function triN(c: Ctx, bat: GeoBatch, a: V3, b: V3, cc: V3, n: V3, col: RGB, e = 0): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = cc[0] - a[0], vy = cc[1] - a[1], vz = cc[2] - a[2];
  const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
  if (Math.hypot(x, y, z) < 4e-7) return;
  if (x * n[0] + y * n[1] + z * n[2] >= 0) c.f.tri(bat, a, b, cc, col, e);
  else c.f.tri(bat, a, cc, b, col, e);
}

/** Flat strip of width `w` from p0 to p1, facing `n` and lifted `off` along it. `n` must be a unit vector. */
function strut(c: Ctx, bat: GeoBatch, p0: V3, p1: V3, w: number, n: V3, col: RGB, off = 0, e = 0): void {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
  let sx = n[1] * dz - n[2] * dy, sy = n[2] * dx - n[0] * dz, sz = n[0] * dy - n[1] * dx;
  const len = Math.hypot(sx, sy, sz);
  if (len < 1e-9) return;
  const k = w / 2 / len;
  sx *= k; sy *= k; sz *= k;
  const q = (p: V3, sg: number): V3 => [p[0] + sx * sg + n[0] * off, p[1] + sy * sg + n[1] * off, p[2] + sz * sg + n[2] * off];
  quadN(c, bat, q(p0, -1), q(p0, 1), q(p1, 1), q(p1, -1), n, col, e);
}

/** A raised rib along a curved surface: a narrow tent, so it never lies flat against the panels beside it. */
function raisedRib(c: Ctx, bat: GeoBatch, p0: V3, p1: V3, n: V3, col: RGB, half = 0.0028, h = 0.009): void {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
  let sx = n[1] * dz - n[2] * dy, sy = n[2] * dx - n[0] * dz, sz = n[0] * dy - n[1] * dx;
  const len = Math.hypot(sx, sy, sz);
  if (len < 1e-9) return;
  sx /= len; sy /= len; sz /= len;
  const lift = (p: V3): V3 => [p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h];
  for (const sg of [-1, 1]) {
    const foot = (p: V3): V3 => [p[0] + sx * sg * half, p[1] + sy * sg * half, p[2] + sz * sg * half];
    quadN(c, bat, foot(p0), foot(p1), lift(p1), lift(p0), [sx * sg + n[0] * 0.3, sy * sg + n[1] * 0.3, sz * sg + n[2] * 0.3], col);
  }
}

const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function unitNormal(a: V3, b: V3, cc: V3, towards: V3): V3 {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = cc[0] - a[0], vy = cc[1] - a[1], vz = cc[2] - a[2];
  let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
  const len = Math.hypot(x, y, z) || 1;
  x /= len; y /= len; z /= len;
  return x * towards[0] + y * towards[1] + z * towards[2] >= 0 ? [x, y, z] : [-x, -y, -z];
}

/** Small lantern: glows on powered lots, dull glass otherwise. */
function lantern(c: Ctx, u: number, y: number, v: number, sz = 0.016): void {
  if (c.lit > 0) c.f.box(c.e, u, y, v, sz, sz * 1.3, sz, LAMP, { e: 0.86 });
  else c.f.box(c.s, u, y, v, sz, sz * 1.3, sz, rgb('#7d8288'));
}

/** Broad flight of steps rising to a platform edge at v = `back`, running out to v = `front`. */
function steps(c: Ctx, halfW: number, back: number, front: number, y: number, rise: number, n: number, col: RGB, uc = 0): void {
  for (let i = 0; i < n; i++) {
    const v0 = back + i * 0.0022;
    const v1 = front - ((front - back) * i) / n;
    if (v1 > v0 + 0.004) c.f.rbox(c.s, uc - halfW + i * 0.003, v0, uc + halfW - i * 0.003, v1, y, (rise * (i + 1)) / (n + 0.25), shade(col, 0.9 + (0.1 * i) / n));
  }
}

/** A ring of `n` windows on a regular polygon wall of circumradius r with `seg` sides. */
function drumFacet(cu: number, cv: number, r: number, seg: number, i: number): { cu: number; cv: number; nu: number; nv: number; w: number } {
  const a = ((i + 0.5) / seg) * Math.PI * 2;
  const ap = r * Math.cos(Math.PI / seg);
  return { cu: cu + Math.cos(a) * ap, cv: cv + Math.sin(a) * ap, nu: Math.cos(a), nv: Math.sin(a), w: 2 * r * Math.sin(Math.PI / seg) };
}

/* ------------------------------------------------------------------------------------------ */
/* Sail-roofed opera house (Sydney Opera House)                                                */
/* ------------------------------------------------------------------------------------------ */
/**
 * One sail: two curved halves meeting on a ridge, with a glass wall in the mouth. `vr` is the low rear end of the
 * ridge, `vs` the feet, `vt` the pointed tip; vt < vs gives a sail that opens the other way.
 */
function sail(c: Ctx, uc: number, y: number, vr: number, vs: number, vt: number, w: number, h: number, key: number): void {
  const { f, s, m, wc } = c;
  const white = wc(rgb('#f4f1e6'));
  const cream = wc(rgb('#e9e4d2'));
  const dir = vt > vs ? 1 : -1;
  const N = 6, M = 5;
  const rear: V3 = [uc, y + h * 0.18, vr];
  const tip: V3 = [uc, y + h, vt];
  const ctrl: V3 = [uc, y + h * 0.92, vr + (vt - vr) * 0.36];
  const ridge = (t: number): V3 => lerp3(lerp3(rear, ctrl, t), lerp3(ctrl, tip, t), t);
  const point = (side: number, i: number, j: number): V3 => {
    const foot: V3 = [uc + side * w, y, vs];
    const top = ridge(i / N);
    const mid = lerp3(foot, top, 0.5);
    const bow: V3 = [mid[0] + side * w * 0.42, mid[1] + (top[1] - y) * 0.17, mid[2]];
    const t = j / M;
    return lerp3(lerp3(foot, bow, t), lerp3(bow, top, t), t);
  };
  for (const side of [-1, 1]) {
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < M; j++) {
        const a = point(side, i, j), b = point(side, i + 1, j), cc = point(side, i + 1, j + 1), d = point(side, i, j + 1);
        // floodlit shells: the ridge stripes survive because the two tile colours glow differently
        floodlight(f, c.lit > 0, i % 2 ? 0.1 : 0.075, (bat) => quadN(c, bat, a, b, cc, d, [side, 0.45, 0], i % 2 ? white : cream));
      }
    }
    // tile ribs fanning from the foot
    detail(f, () => {
      for (let i = 1; i < N; i++) {
        for (let j = 1; j < M; j++) {
          const a = point(side, i, j), b = point(side, i, j + 1), d = point(side, i + 1, j);
          raisedRib(c, s, a, b, unitNormal(a, d, b, [side, 0.45, 0]), wc(rgb('#cfc7ae')), 0.003, 0.007);
        }
      }
    });
  }
  const back = (side: number, j: number): V3 => point(side, 0, j);
  floodlight(f, c.lit > 0, 0.07, (bat) => {
    for (let j = 0; j < M; j++) quadN(c, bat, back(-1, j), back(1, j), back(1, j + 1), back(-1, j + 1), [0, 0.2, -dir], cream);
  });
  // white lip round the mouth, so every shell keeps its outline against the dark glass
  floodlight(f, c.lit > 0, 0.115, (bat) => {
    for (const side of [-1, 1]) {
      for (let j = 0; j < M; j++) raisedRib(c, bat, point(side, N, j), point(side, N, j + 1), [side * 0.45, 0.35, dir * 0.82], white, 0.007, 0.008);
    }
  });
  // glass wall set just inside the mouth
  const mouth = (side: number, j: number): V3 => {
    const p = point(side, N, j);
    return [uc + (p[0] - uc) * 0.9, p[1] - (j === M ? 0.012 : 0), p[2] - dir * 0.022];
  };
  for (let j = 0; j < M; j++) {
    const a = mouth(-1, j), b = mouth(1, j), cc = mouth(1, j + 1), d = mouth(-1, j + 1);
    // only the foyer levels light up: a whole glowing sail mouth would bloom
    if (j < 2) glaze(c, ...(dir > 0 ? ([a, b, cc, d] as const) : ([b, a, d, cc] as const)), key + j, rgb('#7d6554'));
    else if (j < M - 1) quadN(c, s, a, b, cc, d, [0, 0, dir], wc(rgb(j % 2 ? '#6d584a' : '#7d6554')));
    else triN(c, s, a, b, cc, [0, 0, dir], wc(rgb('#6d584a')));
  }
  detail(f, () => {
    for (const k of [0.25, 0.5, 0.75]) {
      for (let j = 0; j < M - 1; j++) {
        const p0 = lerp3(mouth(-1, j), mouth(1, j), k), p1 = lerp3(mouth(-1, j + 1), mouth(1, j + 1), k);
        strut(c, m, p0, p1, 0.005, [0, 0, dir], wc(rgb('#b9a58a')), 0.004);
      }
    }
  });
}

function buildSailOpera(lot: Lot): void {
  const c = ctx(lot, 113);
  const { f, s, g, m, hu, hv, wc } = c;
  // harbour water with a paved quay along the street
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv * 0.6, wc(rgb('#3f86a8')), 0, 0.006);
  pad(f, -hu + 0.02, hv * 0.6, hu - 0.02, hv - 0.02, wc(rgb('#c4a99a')), 0, 0.012);
  const k = Math.min(1.8, Math.min(hu, hv));
  const granite = wc(rgb('#c39a8a'));
  const pu = hu - 0.09, pv0 = -hv + 0.09, pv1 = hv * 0.56;
  const ph = 0.1 * k;
  floodlight(f, c.lit > 0, 0.025, (bat) => f.rbox(bat, -pu, pv0, pu, pv1, 0, ph, shade(granite, 0.94), { top: granite }));
  // paving courses across the broad terrace
  detail(f, () => {
    const n = Math.max(4, Math.round((pv1 - pv0) / 0.13));
    for (let i = 1; i < n; i++) {
      const v = pv0 + (i / n) * (pv1 - pv0);
      f.flat(s, -pu + 0.03, v - 0.005, pu - 0.03, v + 0.005, ph + 0.0022, shade(granite, 0.84));
    }
  });
  f.rbox(s, -pu - 0.016, pv0 - 0.016, pu + 0.016, pv1 + 0.016, 0, ph * 0.28, shade(granite, 0.8));
  windowRow(c, -pu, pv0, pu, pv1, ph * 0.46, ph * 0.76, { key: 20, pitch: 0.12, wFrac: 0.7, sides: [1, 2, 3], maxBays: 20, day: rgb('#463a38') });
  // the monumental stair
  steps(c, pu * 0.72, pv1 + 0.004, hv * 0.82, 0.012, ph - 0.012, 5, wc(rgb('#d3ad9c')));
  parapet(f, -pu - 0.004, pv0 - 0.004, pu + 0.004, pv1 + 0.004, ph - 0.002, 0.016, 0.012, shade(granite, 1.1));

  const top = ph + 0.002;
  for (const [uf, wf, hf, key] of [[-0.36, 0.3, 0.84, 100], [0.37, 0.26, 0.68, 200]] as const) {
    const u = uf * hu, w = wf * hu, h = hf * k;
    f.rbox(s, u - w * 1.06, -hv * 0.7, u + w * 1.06, hv * 0.45, top, 0.026 * k, shade(granite, 1.05));
    const y = top + 0.026 * k;
    // three shells step down towards the harbour (-v); a single smaller one faces the great stair
    sail(c, u, y, hv * 0.14, -hv * 0.08, -hv * 0.3, w, h, key);
    sail(c, u, y, -hv * 0.16, -hv * 0.35, -hv * 0.54, w * 0.84, h * 0.72, key + 10);
    sail(c, u, y, -hv * 0.43, -hv * 0.57, -hv * 0.72, w * 0.66, h * 0.48, key + 20);
    sail(c, u, y, hv * 0.04, hv * 0.24, hv * 0.46, w * 0.82, h * 0.54, key + 30);
  }
  // the small restaurant sails beside the stair
  sail(c, -hu * 0.8, 0.012, hv * 0.62, hv * 0.69, hv * 0.8, hu * 0.1, 0.15 * k, 400);
  sail(c, -hu * 0.8, 0.012, hv * 0.76, hv * 0.69, hv * 0.62, hu * 0.085, 0.1 * k, 410);

  for (const uu of [-pu * 0.84, pu * 0.84]) lantern(c, uu, 0.07, hv * 0.72, 0.02);
  if (c.lit > 0) for (const uf of [-0.62, -0.31, 0, 0.31, 0.62]) lantern(c, uf * hu, 0.04, hv - 0.04, 0.013);
  detail(f, () => {
    for (const uu of [-pu * 0.84, pu * 0.84]) f.box(m, uu, 0.012, hv * 0.72, 0.008, 0.058, 0.008, IRON);
    const posts = Math.min(18, Math.round((hu * 2) / 0.14));
    for (let i = 0; i <= posts; i++) f.box(s, -hu + 0.06 + (i / posts) * (hu * 2 - 0.12), 0.012, hv - 0.04, 0.012, 0.026, 0.012, wc(rgb('#7b6a62')));
    for (const uu of [-hu * 0.45, 0, hu * 0.45]) bench(f, uu, hv * 0.9, true, 0.012);
    f.box(g, hu * 0.9, 0.012, hv * 0.74, 0.04, 0.05, 0.05, wc(rgb('#9fc0cc')));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Wrought-iron tower (Eiffel Tower, Paris)                                                    */
/* ------------------------------------------------------------------------------------------ */
function buildIronTower(lot: Lot): void {
  const c = ctx(lot, 127);
  const { f, s, m, hu, hv, wc } = c;
  const deck = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(rgb('#c9bfa8')), curb: wc(P.limestone[1]) });
  const K = Math.min(1.6, Math.min(hu, hv) / 0.5);
  const ky = 0.6 + 0.4 * K;
  const iron = wc(rgb('#a57f4c'));
  const shades = [shade(iron, 0.86), iron, shade(iron, 1.14)];

  // lawns under and around the legs
  for (const su of [-1, 1]) f.rbox(s, su * 0.06 * K, -0.18 * K, su * 0.2 * K, 0.18 * K, deck, 0.006, wc(P.lawnDark), { top: wc(P.lawn) });

  // golden floodlighting, brighter towards the top
  const ironBat = c.lit > 0 ? c.e : m;

  /** One lattice face between two edges: solid edge members, braces up close, a plain skin from afar. */
  const face = (a0: V3, b0: V3, b1: V3, a1: V3, out: V3, col: RGB, w: number, glow: number): void => {
    const n = unitNormal(a0, b0, b1, out);
    const e = c.lit > 0 ? glow : 0;
    strut(c, ironBat, a0, a1, w, n, col, 0, e);
    strut(c, ironBat, b0, b1, w, n, col, 0, e);
    strut(c, ironBat, a1, b1, w * 0.8, n, col, 0, e);
    detail(f, () => {
      strut(c, ironBat, a0, b1, w * 0.45, n, col, 0, e);
      strut(c, ironBat, b0, a1, w * 0.45, n, col, 0, e);
    });
    farOnly(f, () => quadN(c, ironBat, a0, b0, b1, a1, n, shade(col, 0.92), e * 0.7));
  };

  // four legs up to the second deck: [height, centre offset, half width]
  const legs: [number, number, number][] = [[0, 0.335, 0.062], [0.12, 0.262, 0.052], [0.22, 0.208, 0.044], [0.32, 0.168, 0.038], [0.45, 0.126, 0.033], [0.58, 0.096, 0.03]];
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      f.box(s, su * 0.335 * K, deck, sv * 0.335 * K, 0.15 * K, 0.026, 0.15 * K, wc(P.limestone[3]));
      for (let i = 0; i < legs.length - 1; i++) {
        const [y0, c0, w0] = legs[i], [y1, c1, w1] = legs[i + 1];
        const at = (du: number, dv: number, y: number, cc: number, w: number): V3 => [(su * cc + du * w) * K, deck + 0.026 + y * ky, (sv * cc + dv * w) * K];
        const col = shades[i < 3 ? 0 : 1];
        const ring: [number, number][] = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
        for (let q = 0; q < 4; q++) {
          const [au, av] = ring[q], [bu, bv] = ring[(q + 1) % 4];
          face(at(au, av, y0, c0, w0), at(bu, bv, y0, c0, w0), at(bu, bv, y1, c1, w1), at(au, av, y1, c1, w1), [au + bu, 0.3, av + bv], col, 0.014 * K, i < 3 ? 0.085 : 0.1);
        }
      }
    }
  }
  const baseY = deck + 0.026;

  // the great arches between the legs
  for (const [nu, nv] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
    const segs = 10;
    const arch = (i: number): V3 => {
      const a = Math.PI * (1 - i / segs);
      const t = Math.cos(a) * 0.222 * K;
      const rise = Math.sin(a);
      const y = baseY + rise * 0.235 * ky + 0.012;
      const depth = (0.31 - 0.11 * rise) * K;
      return [nu * depth + nv * t, y, nv * depth - nu * t];
    };
    for (let i = 0; i < segs; i++) {
      const a = arch(i), b = arch(i + 1);
      strut(c, ironBat, a, b, 0.022 * K, [nu * 0.85, 0.53, nv * 0.85], shades[1], 0, c.lit > 0 ? 0.115 : 0);
      detail(f, () => {
        const topY = baseY + 0.3 * ky;
        const mid = lerp3(a, b, 0.5);
        if (topY - mid[1] > 0.02) strut(c, ironBat, [mid[0], mid[1], mid[2]], [mid[0], topY, mid[2]], 0.006, [nu, 0, nv], shades[0], 0.004, c.lit > 0 ? 0.08 : 0);
      });
    }
  }

  /** Square viewing deck with a railing. */
  const platform = (y: number, half: number, h: number, key: number): void => {
    floodlight(f, c.lit > 0, 0.05, (bat) => f.rbox(bat, -half, -half, half, half, y, h, shades[1], { top: shade(iron, 0.75) }), m);
    floodlight(f, c.lit > 0, 0.115, (bat) => f.rbox(bat, -half - 0.012 * K, -half - 0.012 * K, half + 0.012 * K, half + 0.012 * K, y + h, 0.012, shades[2]), m);
    windowRow(c, -half, -half, half, half, y + h * 0.2, y + h * 0.8, { key, pitch: 0.05 * K, wFrac: 0.55, day: rgb('#3a2f28') });
    detail(f, () => parapet(f, -half - 0.008 * K, -half - 0.008 * K, half + 0.008 * K, half + 0.008 * K, y + h + 0.014, 0.018, 0.006, shades[2]));
  };
  platform(baseY + 0.3 * ky, 0.228 * K, 0.045 * ky, 10);
  platform(baseY + 0.575 * ky, 0.136 * K, 0.035 * ky, 60);

  // single tapering shaft
  const shaft: [number, number][] = [[0.61, 0.098], [0.74, 0.073], [0.88, 0.056], [1.03, 0.044], [1.19, 0.036], [1.35, 0.03]];
  for (let i = 0; i < shaft.length - 1; i++) {
    const [y0, w0] = shaft[i], [y1, w1] = shaft[i + 1];
    const ring: [number, number][] = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
    for (let q = 0; q < 4; q++) {
      const [au, av] = ring[q], [bu, bv] = ring[(q + 1) % 4];
      const at = (x: number, z: number, y: number, w: number): V3 => [x * w * K, baseY + y * ky, z * w * K];
      face(at(au, av, y0, w0), at(bu, bv, y0, w0), at(bu, bv, y1, w1), at(au, av, y1, w1), [au + bu, 0.15, av + bv], shades[i < 2 ? 1 : 2], 0.012 * K, i < 2 ? 0.105 : 0.115);
    }
  }

  // top deck, cabin, dome and mast
  const topY = baseY + 1.35 * ky;
  floodlight(f, c.lit > 0, 0.115, (bat) => f.rbox(bat, -0.052 * K, -0.052 * K, 0.052 * K, 0.052 * K, topY, 0.018, shades[1]), m);
  windowRow(c, -0.036 * K, -0.036 * K, 0.036 * K, 0.036 * K, topY + 0.026, topY + 0.058, { key: 90, pitch: 0.03 * K, wFrac: 0.75 });
  f.rbox(s, -0.036 * K, -0.036 * K, 0.036 * K, 0.036 * K, topY + 0.018, 0.048, shades[2]);
  floodlight(f, c.lit > 0, 0.115, (bat) => {
    f.dome(bat, 0, topY + 0.066, 0, 0.032 * K, shades[1], 8, 3, 1);
    f.cyl(bat, 0, topY + 0.09, 0, 0.008, 0.13 * ky, shades[0], 6, 0.004);
  }, m);
  if (c.lit > 0) beacon(f, 0, 0, topY + 0.09 + 0.13 * ky, 0.012);
  // warm lamps strung up the iron
  if (c.lit > 0) {
    for (const [y, half] of [[0.3, 0.244], [0.575, 0.15]]) {
      for (const [du, dv] of [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 1], [1, 0]]) lantern(c, du * half * K, baseY + y * ky - 0.016, dv * half * K, 0.012);
    }
  }

  detail(f, () => {
    for (const su of [-1, 1]) {
      f.tree(su * (hu - 0.09), hv * 0.12, 0.34, lot.r(542 + su));
      f.tree(su * (hu - 0.09), -hv * 0.16, 0.3, lot.r(545 + su));
      bench(f, su * 0.12 * K, hv - 0.05, true, deck);
    }
    f.box(s, 0, deck, -0.06 * K, 0.09 * K, 0.05, 0.06 * K, wc(P.awnings[2]), { top: wc(P.white) });
  });
  flagPole(f, 0.09 * K, 0.09 * K, baseY + 0.35 * ky, 0.07, lot.civCol);
  lampPost(f, 0, hv - 0.05, deck, 0.085, c.lit > 0);
}

/* ------------------------------------------------------------------------------------------ */
/* Broken stone arena (Colosseum, Rome)                                                        */
/* ------------------------------------------------------------------------------------------ */
function buildStoneArena(lot: Lot): void {
  const c = ctx(lot, 131);
  const { f, s, hu, hv, wc } = c;
  const deck = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(rgb('#bfb095')), curb: wc(P.limestone[3]) });
  const Ru = hu - 0.055, Rv = hv - 0.075;
  const big = Math.min(hu, hv);
  const N = big > 1.2 ? 48 : big > 0.7 ? 40 : 32;
  const th = Math.min(0.095, 0.082 * c.ys);
  const stone = wc(rgb('#d3bd92'));
  const inner = wc(rgb('#c3a77d'));
  const brick = wc(rgb('#a8714e'));
  const dark = wc(rgb('#594636'));

  const ang = (i: number): number => -0.8 * Math.PI + (i / N) * Math.PI * 2;
  const pt = (i: number, k: number, y: number): V3 => [Math.cos(ang(i)) * Ru * k, y, Math.sin(ang(i)) * Rv * k];
  const outward = (i: number): V3 => {
    const a = (ang(i) + ang(i + 1)) / 2;
    const x = Math.cos(a) / Ru, z = Math.sin(a) / Rv;
    const l = Math.hypot(x, z);
    return [x / l, 0, z / l];
  };

  /** One bay of an arcaded wall: skin, arches and a ledge per storey. */
  const bay = (i: number, k: number, floors: number, attic: boolean, col: RGB, key: number): void => {
    const n = outward(i);
    const a = pt(i, k, 0), b = pt(i + 1, k, 0);
    const mid = lerp3(a, b, 0.5);
    const w = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const total = floors * th + (attic ? th * 0.9 : 0);
    floodlight(f, c.lit > 0, 0.045, (bat) => quadN(c, bat, pt(i, k, deck), pt(i + 1, k, deck), pt(i + 1, k, deck + total), pt(i, k, deck + total), n, col));
    for (let fl = 0; fl < floors; fl++) {
      const y0 = deck + fl * th + 0.006, y1 = deck + fl * th + th * 0.82;
      const roll = hash01(c.seed + i * 5, fl + key, 546);
      // lamps behind most arches; the dark stone colour glows amber and still reads as a shadowed opening by day
      if (c.lit > 0 && roll < 0.7) archFace(f, c.e, mid[0], mid[2], n[0], n[2], 0, w * 0.29, y0, y1, dark, 0.32, 0.004, 4);
      else archFace(f, s, mid[0], mid[2], n[0], n[2], 0, w * 0.29, y0, y1, c.boarded && roll < 0.4 ? wc(P.wood) : dark, 0, 0.004, 4);
      // storey ledge
      const ly = deck + (fl + 1) * th - 0.01;
      const lo: V3 = [n[0] * 0.007, 0, n[2] * 0.007];
      const p0 = pt(i, k, ly), p1 = pt(i + 1, k, ly);
      const q0: V3 = [p0[0] + lo[0], ly, p0[2] + lo[2]], q1: V3 = [p1[0] + lo[0], ly, p1[2] + lo[2]];
      floodlight(f, c.lit > 0, 0.07, (bat) => quadN(c, bat, q0, q1, [q1[0], ly + 0.01, q1[2]], [q0[0], ly + 0.01, q0[2]], n, shade(col, 1.1)));
      quadN(c, s, [p0[0], ly + 0.01, p0[2]], [p1[0], ly + 0.01, p1[2]], [q1[0], ly + 0.01, q1[2]], [q0[0], ly + 0.01, q0[2]], [0, 1, 0], shade(col, 1.14));
    }
    detail(f, () => {
      // engaged half-columns on the piers
      const px = pt(i, k, 0);
      for (let fl = 0; fl < floors; fl++) strut(c, s, [px[0], deck + fl * th, px[2]], [px[0], deck + fl * th + th - 0.011, px[2]], w * 0.14, n, shade(col, 1.12), 0.0065);
      if (attic && i % 2 === 0) f.face(s, mid[0], mid[2], n[0], n[2], -w * 0.14, w * 0.14, deck + floors * th + th * 0.3, deck + floors * th + th * 0.55, dark, 0, 0.004);
      if (attic) strut(c, s, [px[0], deck + floors * th, px[2]], [px[0], deck + total, px[2]], w * 0.1, n, shade(col, 1.08), 0.0065);
    });
  };

  const tall = Math.round(N * 0.5);
  const H = 3 * th + th * 0.9;
  const kOut = 0.985, kOutIn = 0.915, kRing = 0.855, kRingIn = 0.8;
  for (let i = 0; i < tall; i++) {
    bay(i, kOut, 3, true, stone, 0);
    const n = outward(i);
    const back: V3 = [-n[0], 0, -n[2]];
    floodlight(f, c.lit > 0, 0.035, (bat) => quadN(c, bat, pt(i, kOutIn, deck), pt(i + 1, kOutIn, deck), pt(i + 1, kOutIn, deck + H), pt(i, kOutIn, deck + H), back, inner));
    quadN(c, s, pt(i, kOutIn, deck + H), pt(i + 1, kOutIn, deck + H), pt(i + 1, kOut, deck + H), pt(i, kOut, deck + H), [0, 1, 0], shade(stone, 1.08));
    const a = pt(i, kOutIn, 0), b = pt(i + 1, kOutIn, 0);
    const mid = lerp3(a, b, 0.5);
    const w = Math.hypot(b[0] - a[0], b[2] - a[2]);
    archFace(f, s, mid[0], mid[2], back[0], back[2], 0, w * 0.24, deck + 2 * th + 0.012, deck + 2.75 * th, dark, 0, 0.004, 4);
    // walkway between the two walls
    quadN(c, s, pt(i, kRing, deck + 2 * th - 0.004), pt(i + 1, kRing, deck + 2 * th - 0.004), pt(i + 1, kOutIn, deck + 2 * th - 0.004), pt(i, kOutIn, deck + 2 * th - 0.004), [0, 1, 0], inner);
    detail(f, () => {
      const p = pt(i + 0.5, 0.955, 0);
      if (i % 2 === 0) f.box(s, p[0], deck + H, p[2], 0.012, 0.022, 0.012, shade(stone, 0.86));
    });
  }
  // brick buttresses where the outer wall breaks off
  for (const [from, dir] of [[tall, 1], [0, -1]] as const) {
    const end = from + dir * 2;
    const nn = outward(dir > 0 ? from : end);
    const y1 = deck + th * 1.1;
    quadN(c, s, pt(from, kOut, deck), pt(end, kOut, deck), pt(end, kOut, y1), pt(from, kOut, deck + H - 0.004), nn, brick);
    quadN(c, s, pt(from, kOutIn, deck), pt(end, kOutIn, deck), pt(end, kOutIn, y1), pt(from, kOutIn, deck + H - 0.004), [-nn[0], 0, -nn[2]], shade(brick, 0.85));
    quadN(c, s, pt(from, kOutIn, deck + H - 0.004), pt(from, kOut, deck + H - 0.004), pt(end, kOut, y1), pt(end, kOutIn, y1), [0, 1, 0], shade(brick, 1.1));
    const tangent: V3 = [pt(end, kOut, 0)[0] - pt(from, kOut, 0)[0], 0, pt(end, kOut, 0)[2] - pt(from, kOut, 0)[2]];
    quadN(c, s, pt(end, kOutIn, deck), pt(end, kOut, deck), pt(end, kOut, y1), pt(end, kOutIn, y1), tangent, brick);
  }

  // inner ring all the way round, then the stepped seating down to the sand
  const ringTop = deck + 2 * th;
  for (let i = 0; i < N; i++) {
    const n = outward(i);
    const open = i >= tall + 2 && i < N - 2;
    if (open) bay(i, kRing, 2, false, shade(stone, 0.96), 7);
    quadN(c, s, pt(i, kRingIn, ringTop), pt(i + 1, kRingIn, ringTop), pt(i + 1, kRing, ringTop), pt(i, kRing, ringTop), [0, 1, 0], shade(stone, 1.06));
    const tiers = 4;
    const kFloor = 0.46;
    for (let t = 0; t < tiers; t++) {
      const k0 = kRingIn - ((kRingIn - kFloor) * t) / tiers, k1 = kRingIn - ((kRingIn - kFloor) * (t + 1)) / tiers;
      const y0 = ringTop - ((ringTop - deck - 0.02) * t) / tiers, y1 = ringTop - ((ringTop - deck - 0.02) * (t + 1)) / tiers;
      quadN(c, s, pt(i, k0, y1), pt(i + 1, k0, y1), pt(i + 1, k0, y0), pt(i, k0, y0), [-n[0], 0, -n[2]], i % 8 === 0 ? brick : shade(inner, 0.8));
      quadN(c, s, pt(i, k1, y1), pt(i + 1, k1, y1), pt(i + 1, k0, y1), pt(i, k0, y1), [0, 1, 0], i % 8 === 0 ? brick : shade(inner, 1.1 - t * 0.04));
    }
    quadN(c, s, pt(i, kFloor, deck), pt(i + 1, kFloor, deck), pt(i + 1, kFloor, deck + 0.02), pt(i, kFloor, deck + 0.02), [-n[0], 0, -n[2]], dark);
    floodlight(f, c.lit > 0, 0.03, (bat) => triN(c, bat, [0, deck + 0.006, 0], pt(i, kFloor, deck + 0.006), pt(i + 1, kFloor, deck + 0.006), [0, 1, 0], wc(rgb('#d9bd83'))));
  }
  // the hypogeum passages showing in the arena floor
  detail(f, () => {
    for (let i = -3; i <= 3; i++) {
      const v = (i / 3) * Rv * 0.3;
      const half = Ru * 0.4 * Math.sqrt(Math.max(0, 1 - (v / (Rv * 0.44)) ** 2));
      if (half > 0.03) f.rbox(s, -half, v - 0.006, half, v + 0.006, deck + 0.0065, 0.012, shade(brick, 0.9));
    }
    // fallen blocks where the outer wall stood
    for (let i = tall + 3; i < N - 3; i += 3) {
      const p = pt(i + 0.5, 0.935, 0);
      const r = hash01(c.seed + i, 3, 547);
      f.box(s, p[0], deck, p[2], 0.016 + r * 0.012, 0.012 + r * 0.02, 0.018, shade(stone, 0.86 + r * 0.2));
    }
  });
  for (const su of [-1, 1]) lantern(c, su * 0.07, deck + 0.05, hv - 0.032, 0.02);
  detail(f, () => {
    for (const su of [-1, 1]) f.box(c.m, su * 0.07, deck, hv - 0.032, 0.007, 0.05, 0.007, IRON);
    f.tree(-hu + 0.09, hv - 0.09, 0.3, lot.r(548), true);
    f.tree(hu - 0.09, hv - 0.09, 0.3, lot.r(549), true);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Many-spired basilica (Sagrada Familia, Barcelona)                                           */
/* ------------------------------------------------------------------------------------------ */
const MOSAIC: RGB[] = ['#c4442e', '#d9a52c', '#3f7d4c', '#e8e4da'].map(rgb);

/** Tapering openwork bell tower with a coloured finial. Returns its tip height. */
function spindle(c: Ctx, u: number, v: number, y: number, r: number, h: number, col: RGB, tipCol: RGB): number {
  const { f, s, m } = c;
  const prof: [number, number][] = [[0, 1], [0.34, 0.95], [0.54, 0.82], [0.72, 0.62], [0.87, 0.4], [1, 0.2]];
  const seg = 8;
  for (let i = 0; i < prof.length - 1; i++) {
    const [t0, k0] = prof[i], [t1, k1] = prof[i + 1];
    // floodlit from below, with the upper stages brightest so each spire stands out
    floodlight(f, c.lit > 0, 0.045 + i * 0.012, (bat) => f.cyl(bat, u, y + t0 * h, v, r * k0, (t1 - t0) * h, i % 2 ? shade(col, 1.04) : col, seg, r * k1));
  }
  const top = y + h;
  floodlight(f, c.lit > 0, 0.115, (bat) => {
    f.cyl(bat, u, top, v, r * 0.34, r * 0.55, tipCol, 6, r * 0.2);
    f.cyl(bat, u, top + r * 0.55, v, r * 0.4, r * 0.4, MOSAIC[3], 6, r * 0.12);
  }, m);
  detail(f, () => {
    // spiralling louvre slots
    for (let j = 0; j < 7; j++) {
      const t = 0.24 + j * 0.095;
      // each slot lies on the sloping stone of its own stage, lifted along that facet's normal
      const i = prof.findIndex((p) => p[0] > t);
      const [t0, k0] = prof[i - 1], [t1, k1] = prof[i];
      const kAt = (x: number): number => k0 + ((k1 - k0) * (x - t0)) / (t1 - t0);
      const tTop = Math.min(t1, t + 0.045);
      for (let q = 0; q < 2; q++) {
        const face = (j + q * 4 + 1) % seg;
        const a = ((face + 0.5) / seg) * Math.PI * 2;
        const mid = (x: number): V3 => {
          const ap = r * kAt(x) * Math.cos(Math.PI / seg);
          return [u + Math.cos(a) * ap, y + x * h, v + Math.sin(a) * ap];
        };
        const lo = mid(t), hi = mid(tTop);
        const side: V3 = [lo[0] - Math.sin(a), lo[1], lo[2] + Math.cos(a)];
        strut(c, s, lo, hi, r * kAt(tTop) * 0.34, unitNormal(lo, hi, side, [Math.cos(a), 0.3, Math.sin(a)]), c.wc(rgb('#52402e')), 0.004);
      }
    }
  });
  return top + r * 0.95;
}

function buildSpiredBasilica(lot: Lot): void {
  const c = ctx(lot, 137);
  const { f, s, m, hu, hv, wc } = c;
  const deck = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(rgb('#bcb4a4')), curb: wc(P.limestone[3]), h: 0.01 });
  const k = Math.min(hu, hv);
  const old = wc(rgb('#b9956a'));
  const stone = wc(rgb('#cdb086'));
  const pale = wc(rgb('#ded0b0'));
  const roof = wc(rgb('#8d8478'));
  const stained: RGB[] = ['#3e6e9c', '#4f8a68', '#9c4c44', '#b06a38'].map(rgb);

  // nave and transept
  const nu = 0.27 * k, nv0 = -0.7 * k, nv1 = 0.68 * k;
  const H = 0.48 * k;
  const tu = 0.58 * k, tv0 = -0.3 * k, tv1 = 0.08 * k;
  floodlight(f, c.lit > 0, 0.03, (bat) => {
    f.rbox(bat, -nu, nv0, nu, nv1, deck, H, stone, { top: roof });
    f.rbox(bat, -tu, tv0, tu, tv1, deck, H * 0.94, shade(stone, 0.97), { top: shade(roof, 0.9) });
  });
  f.gable(s, 0, deck + H, (nv0 + nv1) / 2, nu * 2, nv1 - nv0, 0.15 * k, roof, false, 0.008);
  f.gable(s, 0, deck + H * 0.94, (tv0 + tv1) / 2, tu * 2, tv1 - tv0, 0.12 * k, shade(roof, 0.9), true, 0.008);
  // side aisles with tall stained windows
  for (const su of [-1, 1]) {
    for (const [a, b] of [[tv1 + 0.012, nv1 - 0.1 * k], [nv0 + 0.1 * k, tv0 - 0.012]]) {
      const n = Math.max(2, Math.round((b - a) / (0.15 * k)));
      const bw = (b - a) / n;
      const u = su * (nu + 0.1 * k);
      f.rbox(s, Math.min(su * nu, u), a, Math.max(su * nu, u), b, deck, H * 0.56, shade(stone, 1.03), { top: roof });
      for (let i = 0; i < n; i++) {
        const v = a + (i + 0.5) * bw;
        archPane(c, u, v, su, 0, 0, bw * 0.27, deck + H * 0.1, deck + H * 0.46, 100 + i + su * 7, 0.004, stained[(i + (su > 0 ? 1 : 0)) % 4]);
        archPane(c, su * nu, v, su, 0, 0, bw * 0.2, deck + H * 0.64, deck + H * 0.9, 130 + i + su * 7, 0.004, stained[(i + 2) % 4]);
        detail(f, () => f.cyl(s, su * (nu + 0.1 * k), deck + H * 0.56, v + bw * 0.5 - 0.02 * k, 0.018 * k, 0.12 * k, pale, 4, 0));
      }
    }
  }

  // street front: three steep gabled portals and a rose window
  const fv = nv1 + 0.065 * k;
  f.rbox(s, -nu - 0.06 * k, nv1, nu + 0.06 * k, fv, deck, H * 0.4, old);
  for (const t of [-1, 0, 1]) {
    const u = t * 0.2 * k;
    const w = (t === 0 ? 0.11 : 0.085) * k;
    const top = deck + H * (t === 0 ? 0.78 : 0.66);
    floodlight(f, c.lit > 0, 0.07, (bat) => triN(c, bat, [u - w, deck + H * 0.4, fv + 0.003], [u + w, deck + H * 0.4, fv + 0.003], [u, top, fv + 0.003], [0, 0, 1], pale));
    triN(c, s, [u - w, deck + H * 0.4, fv - 0.02], [u + w, deck + H * 0.4, fv - 0.02], [u, top, fv - 0.02], [0, 0, -1], old);
    archFace(f, s, 0, fv, 0, 1, u, w * 0.62, deck, deck + H * 0.36, wc(rgb('#4a3626')), 0, 0.004);
    detail(f, () => {
      f.cyl(m, u, top - 0.012, fv - 0.008, 0.006, 0.07 * k, wc(P.gold), 4);
      f.box(m, u, top + 0.03 * k, fv - 0.008, 0.03 * k, 0.008, 0.008, wc(P.gold));
    });
  }
  const rose = (r: number, col: RGB, off: number, lit: boolean): void => {
    const y = deck + H * 0.83;
    for (let i = 0; i < 12; i++) {
      const a0 = (i / 12) * Math.PI * 2, a1 = ((i + 1) / 12) * Math.PI * 2;
      triN(c, lit ? c.e : s, [0, y, nv1 + off], [Math.cos(a0) * r, y + Math.sin(a0) * r, nv1 + off], [Math.cos(a1) * r, y + Math.sin(a1) * r, nv1 + off], [0, 0, 1], col, lit ? 0.55 : 0);
    }
  };
  rose(0.07 * k, pale, 0.004, false);
  rose(0.052 * k, c.boarded ? wc(P.wood) : stained[0], 0.0065, c.lit > 0);

  // the two transept fronts carry four bell towers each
  for (const su of [-1, 1]) {
    const u = su * (tu + 0.07 * k);
    const col = su > 0 ? old : stone;
    f.rbox(s, Math.min(su * tu, su * (tu + 0.15 * k)), tv0 - 0.06 * k, Math.max(su * tu, su * (tu + 0.15 * k)), tv1 + 0.06 * k, deck, H * 0.46, col, { top: pale });
    for (let i = 0; i < 4; i++) {
      const v = tv0 + (i / 3) * (tv1 - tv0);
      const mid = i === 1 || i === 2;
      spindle(c, u, v, deck + H * 0.46, 0.062 * k, (mid ? 0.82 : 0.66) * k, col, MOSAIC[i % 3]);
    }
    for (let i = 0; i < 3; i++) archPane(c, su * (tu + 0.15 * k), (tv0 + tv1) / 2, su, 0, (i - 1) * 0.15 * k, 0.045 * k, deck + 0.002, deck + H * 0.3, 160 + i + su * 5, 0.004, rgb('#453528'));
  }

  // central cluster: Evangelists, the apse tower with its star and the tallest tower with a white cross
  const cv = (tv0 + tv1) / 2;
  const base = deck + H * 0.9;
  for (const du of [-1, 1]) {
    for (const dv of [-1, 1]) spindle(c, du * 0.17 * k, cv + dv * 0.17 * k, base, 0.07 * k, 0.72 * k, pale, MOSAIC[3]);
  }
  const mv = nv0 + 0.17 * k;
  const mTop = spindle(c, 0, mv, deck + H, 0.085 * k, 0.68 * k, pale, MOSAIC[3]);
  // twelve-pointed crystal star on the Virgin Mary's tower, as two crossed plates
  const crystal = wc(rgb('#dcecf4'));
  const sr = 0.044 * k, sy = mTop + sr * 0.9;
  floodlight(f, c.lit > 0, 0.115, (bat) => {
    for (const across of [true, false]) {
      for (const face of [-1, 1]) {
        const at = (i: number): V3 => {
          const a = (i / 24) * Math.PI * 2 + Math.PI / 2, rr = i % 2 ? sr * 0.4 : sr;
          const t = Math.cos(a) * rr, y = sy + Math.sin(a) * rr;
          return across ? [t, y, mv + face * 0.003] : [face * 0.003, y, mv + t];
        };
        const mid: V3 = across ? [0, sy, mv + face * 0.003] : [face * 0.003, sy, mv];
        for (let i = 0; i < 24; i++) triN(c, bat, mid, at(i), at(i + 1), across ? [0, 0, face] : [face, 0, 0], crystal);
      }
    }
  }, m);
  const jTop = spindle(c, 0, cv, base, 0.125 * k, 1.02 * k, wc(rgb('#e6dcc0')), pale);
  const white = wc(P.white);
  floodlight(f, c.lit > 0, 0.115, (bat) => {
    f.box(bat, 0, jTop - 0.02, cv, 0.03 * k, 0.15 * k, 0.03 * k, white);
    f.box(bat, 0, jTop + 0.065 * k, cv, 0.11 * k, 0.03 * k, 0.026 * k, white);
    f.box(bat, 0, jTop + 0.067 * k, cv, 0.024 * k, 0.026 * k, 0.11 * k, white);
  }, m);

  // round apse with chapels
  f.cyl(s, 0, deck, nv0, nu * 0.96, H * 0.74, stone, 12);
  f.cyl(s, 0, deck + H * 0.74, nv0, nu * 1.0, 0.13 * k, roof, 12, 0.02);
  for (let i = 0; i < 12; i++) {
    const fc = drumFacet(0, nv0, nu * 0.96, 12, i);
    if (fc.nv > -0.2) continue;
    archPane(c, fc.cu, fc.cv, fc.nu, fc.nv, 0, fc.w * 0.24, deck + H * 0.14, deck + H * 0.6, 200 + i, 0.004, stained[i % 4]);
  }

  detail(f, () => {
    for (const su of [-1, 1]) {
      f.tree(su * (hu - 0.14), hv - 0.14, 0.55, lot.r(550 + su));
      f.tree(su * (hu - 0.14), -hv + 0.14, 0.5, lot.r(553 + su));
      f.tree(su * (hu - 0.14), hv * 0.5, 0.42, lot.r(556 + su));
      bench(f, su * 0.42 * k, hv - 0.07, true, deck);
    }
  });
  lampPost(f, -0.22 * k, hv - 0.06, deck, 0.1, c.lit > 0);
  lampPost(f, 0.22 * k, hv - 0.06, deck, 0.1, c.lit > 0);
}

/* ------------------------------------------------------------------------------------------ */
/* Palace museum with a glass pyramid (Louvre, Paris)                                          */
/* ------------------------------------------------------------------------------------------ */
function glassPyramid(c: Ctx, u: number, v: number, y: number, half: number, h: number, grid: number): void {
  const { f, s, g, m, wc } = c;
  const apex: V3 = [u, y + h, v];
  const corners: V3[] = [[u - half, y, v + half], [u + half, y, v + half], [u + half, y, v - half], [u - half, y, v - half]];
  const tint = c.boarded ? wc(rgb('#66747a')) : rgb('#a8cbd8');
  for (let q = 0; q < 4; q++) {
    const a = corners[q], b = corners[(q + 1) % 4];
    const out: V3 = [(a[0] + b[0]) / 2 - u, 0.5 * half, (a[2] + b[2]) / 2 - v];
    // the whole pyramid glows from inside, steadily
    triN(c, g, a, b, apex, out, shade(tint, q % 2 ? 0.92 : 1.04), c.lit > 0 ? 0.1 : 0);
    const n = unitNormal(a, b, apex, out);
    const bat = c.lit > 0 ? c.e : m;
    const glow = c.lit > 0 ? 0.118 : 0;
    const line = c.lit > 0 ? mix(rgb('#dfe6ea'), GLOW, 0.5) : wc(rgb('#dfe6ea'));
    // the hips stay at far zoom; the diamond lattice is near-only
    strut(c, bat, a, apex, 0.008, n, line, 0.0035, glow);
    detail(f, () => {
      strut(c, bat, a, b, 0.008, n, line, 0.0035, glow);
      for (let i = 1; i < grid; i++) {
        const t = i / grid;
        strut(c, bat, lerp3(a, b, t), lerp3(apex, b, t), 0.003, n, line, 0.0035, glow);
        strut(c, bat, lerp3(a, b, t), lerp3(a, apex, 1 - t), 0.003, n, line, 0.0035, glow);
      }
    });
  }
  f.rbox(s, u - half - 0.01, v - half - 0.01, u + half + 0.01, v + half + 0.01, y - 0.006, 0.0045, wc(rgb('#8d8f92')));
}

/** Palace range: stone storeys with arched ground floor and a dark mansard with dormers. */
function palaceRange(c: Ctx, u0: number, v0: number, u1: number, v1: number, y: number, H: number, roofH: number, key: number, gridPitch: number): void {
  const { f, s, wc } = c;
  const stone = wc(rgb('#ddcca6'));
  const trim = wc(rgb('#ece0c0'));
  const slate = wc(rgb('#55606c'));
  floodlight(f, c.lit > 0, 0.038, (bat) => f.rbox(bat, u0, v0, u1, v1, y, H, stone, { top: slate }));
  windowRow(c, u0, v0, u1, v1, y + H * 0.06, y + H * 0.36, { key, pitch: gridPitch, wFrac: 0.55, arched: true });
  windowRow(c, u0, v0, u1, v1, y + H * 0.46, y + H * 0.74, { key: key + 200, pitch: gridPitch, wFrac: 0.46, frame: trim });
  windowRow(c, u0, v0, u1, v1, y + H * 0.83, y + H * 0.92, { key: key + 400, pitch: gridPitch, wFrac: 0.4 });
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, y + H * 0.39, 0.012, trim);
  cornice(f, u0, v0, u1, v1, y + H - 0.012, trim, 0.018, 0.024);
  const top = y + H + 0.012;
  const i = Math.min(0.06, (u1 - u0) * 0.2, (v1 - v0) * 0.2);
  const lo: V3[] = [[u0, top, v1], [u1, top, v1], [u1, top, v0], [u0, top, v0]];
  const hi: V3[] = [[u0 + i, top + roofH, v1 - i], [u1 - i, top + roofH, v1 - i], [u1 - i, top + roofH, v0 + i], [u0 + i, top + roofH, v0 + i]];
  const norms: V3[] = [[0, 0.5, 1], [1, 0.5, 0], [0, 0.5, -1], [-1, 0.5, 0]];
  for (let q = 0; q < 4; q++) quadN(c, s, lo[q], lo[(q + 1) % 4], hi[(q + 1) % 4], hi[q], norms[q], shade(slate, q % 2 ? 0.92 : 1.04));
  quadN(c, s, hi[0], hi[1], hi[2], hi[3], [0, 1, 0], shade(slate, 1.15));
  detail(f, () => {
    for (const side of sidesOf(u0, v0, u1, v1)) {
      const n = Math.min(10, Math.floor(side.w / 0.16));
      for (let k = 0; k < n; k++) {
        const t = -side.w / 2 + ((k + 0.5) / n) * side.w;
        const p = wp(side.cu, side.cv, side.nu, side.nv, t, top + 0.01, -i * 0.5);
        f.box(s, p[0], top + 0.008, p[2], 0.034, roofH * 0.5, 0.034, trim, { top: slate });
        f.face(s, p[0] + side.nu * 0.017, p[2] + side.nv * 0.017, side.nu, side.nv, -0.009, 0.009, top + 0.016, top + roofH * 0.42, GLASS, 0, 0.003);
      }
    }
  });
}

function buildPyramidMuseum(lot: Lot): void {
  const c = ctx(lot, 139);
  const { f, s, g, hu, hv, wc } = c;
  const deck = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(rgb('#cdc5b2')), curb: wc(P.limestone[1]), h: 0.01 });
  const k = Math.min(hu, hv);
  const H = 0.27 * c.ys, roofH = 0.085 * c.ys;
  const wingW = 0.27 * k;
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.06;
  const front = hv - 0.13;
  const pitch = 0.095;

  palaceRange(c, u0, v0, u1, v0 + wingW, deck, H, roofH, 10, pitch);
  for (const su of [-1, 1]) {
    const a = su > 0 ? u1 - wingW : u0, b = su > 0 ? u1 : u0 + wingW;
    palaceRange(c, a, v0 + wingW + 0.012, b, front, deck, H, roofH, 40 + su, pitch);
  }
  /** Taller square pavilion with a curved dome-roof. */
  const pavilion = (u: number, v: number, half: number, key: number): void => {
    const trim = wc(rgb('#ece0c0'));
    const slate = wc(rgb('#46505c'));
    const ph = H * 1.3;
    floodlight(f, c.lit > 0, 0.055, (bat) => f.rbox(bat, u - half, v - half, u + half, v + half, deck, ph, wc(rgb('#e3d3ad')), { top: slate }));
    windowRow(c, u - half, v - half, u + half, v + half, deck + ph * 0.06, deck + ph * 0.34, { key, pitch: half * 0.65, wFrac: 0.55, arched: true });
    windowRow(c, u - half, v - half, u + half, v + half, deck + ph * 0.46, deck + ph * 0.72, { key: key + 50, pitch: half * 0.65, wFrac: 0.46, frame: trim });
    windowRow(c, u - half, v - half, u + half, v + half, deck + ph * 0.8, deck + ph * 0.92, { key: key + 90, pitch: half * 0.65, wFrac: 0.34, arched: true });
    cornice(f, u - half, v - half, u + half, v + half, deck + ph - 0.008, trim, 0.02, 0.028);
    const y = deck + ph + 0.02;
    const prof: [number, number][] = [[0, 1], [0.4, 0.9], [0.75, 0.68], [1, 0.4]];
    const rh = roofH * 1.7;
    const ring = (i: number): V3[] => {
      const r = half * prof[i][1], yy = y + prof[i][0] * rh;
      return [[u - r, yy, v + r], [u + r, yy, v + r], [u + r, yy, v - r], [u - r, yy, v - r]];
    };
    const norms: V3[] = [[0, 0.6, 1], [1, 0.6, 0], [0, 0.6, -1], [-1, 0.6, 0]];
    for (let i = 0; i < prof.length - 1; i++) {
      const a = ring(i), b = ring(i + 1);
      for (let q = 0; q < 4; q++) quadN(c, s, a[q], a[(q + 1) % 4], b[(q + 1) % 4], b[q], norms[q], shade(slate, q % 2 ? 0.92 : 1.05));
    }
    const t = ring(prof.length - 1);
    quadN(c, s, t[0], t[1], t[2], t[3], [0, 1, 0], wc(rgb('#7c8692')));
    flagPole(f, u, v, y + rh, 0.075, lot.civCol);
  };
  const half = wingW * 0.62;
  pavilion(0, v0 + wingW / 2 + 0.012, half, 500);
  for (const su of [-1, 1]) {
    const edge = su > 0 ? u1 : u0;
    pavilion(edge - su * (half + 0.004) + su * 0.02, v0 + half - 0.012, half, 560 + su);
    pavilion(edge - su * (half + 0.004) + su * 0.02, front - half + 0.018, half * 0.9, 640 + su);
  }

  // the courtyard: great pyramid, three small ones and triangular pools
  const innerHalf = hu - 0.06 - wingW;
  const cv = (v0 + wingW + front) / 2 + 0.06 * k;
  const P0 = Math.min(0.27 * k, innerHalf * 0.55);
  glassPyramid(c, 0, cv, deck + 0.008, P0, P0 * 1.28, 6);
  const small = P0 * 0.26;
  for (const [du, dv] of [[-1, 0], [1, 0], [0, -1]]) glassPyramid(c, du * (P0 + small * 1.7), cv + dv * (P0 + small * 1.5), deck + 0.008, small, small * 1.25, 2);
  const water = c.boarded ? wc(rgb('#56646a')) : wc(P.water);
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      const a = su * (P0 + 0.035), b = su * (P0 + 0.035 + small * 2.5);
      const p = cv + sv * (small * 1.6), q = cv + sv * (P0 + small * 2.2);
      triN(c, g, [a, deck + 0.004, p], [b, deck + 0.004, p], [a, deck + 0.004, q], [0, 1, 0], water);
      detail(f, () => f.cyl(g, su * (P0 + 0.07), deck + 0.006, cv + sv * (P0 * 0.62), 0.006, 0.07, rgb('#d4ecf4'), 4, 0.001));
    }
  }
  if (c.lit > 0) for (const su of [-1, 1]) lantern(c, su * innerHalf * 0.82, deck + 0.06, front - 0.02, 0.022);

  // stone courses leading the eye across the forecourt to the pyramid
  detail(f, () => {
    const from = cv + P0 + 0.03, to = hv - 0.11;
    const n = Math.floor((to - from) / 0.07);
    for (let i = 0; i < n; i++) f.flat(s, -innerHalf * 0.8, from + i * 0.07, innerHalf * 0.8, from + i * 0.07 + 0.012, deck + 0.0022, wc(rgb('#aaa391')));
  });

  detail(f, () => {
    for (const su of [-1, 1]) {
      f.box(c.m, su * innerHalf * 0.82, deck, front - 0.02, 0.008, 0.06, 0.008, IRON);
      for (let i = 0; i < 4; i++) f.box(s, su * (0.14 + i * 0.13) * k, deck, hv - 0.07, 0.012, 0.03, 0.012, wc(rgb('#6a665c')));
    }
  });
  lampPost(f, -0.7 * k, hv - 0.055, deck, 0.1, c.lit > 0);
  lampPost(f, 0.7 * k, hv - 0.055, deck, 0.1, c.lit > 0);
}

/* ------------------------------------------------------------------------------------------ */
/* Drum-and-box library (Stockholm Public Library)                                             */
/* ------------------------------------------------------------------------------------------ */
function buildDrumLibrary(lot: Lot): void {
  const c = ctx(lot, 149);
  const { f, s, g, m, hu, hv, wc } = c;
  const deck = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(rgb('#bdb3a0')), curb: wc(P.limestone[3]) });
  const R = Math.min(1.5, Math.min(hu, hv) - 0.07);
  const k = R / 0.43;
  const ky = Math.min(1.8, 0.4 + 0.6 * k);
  const orange = wc(rgb('#cf7338'));
  const deep = wc(rgb('#b8602f'));
  const trim = wc(rgb('#e8d3ac'));
  const dark = wc(rgb('#3c2c22'));
  const roof = wc(rgb('#6d625a'));

  const vc = -0.06 * R;
  const half = R * 0.94;
  const H = 0.25 * ky;
  const frontV = vc + half * 0.8;
  floodlight(f, c.lit > 0, 0.04, (bat) => f.rbox(bat, -half, vc - half, half, frontV, deck, H, orange, { top: roof }));
  f.rbox(s, -half - 0.012, vc - half - 0.012, half + 0.012, frontV + 0.012, deck, 0.042 * ky, wc(rgb('#8f6a52')));
  windowRow(c, -half, vc - half, half, frontV, deck + H * 0.5, deck + H * 0.82, { key: 10, pitch: 0.11, wFrac: 0.42, gap: R * 0.3, frame: trim });
  windowRow(c, -half, vc - half, half, frontV, deck + 0.055 * ky, deck + H * 0.34, { key: 100, pitch: 0.15, wFrac: 0.6, sides: [1, 3], day: rgb('#3f4c58') });
  // carved frieze under the cornice line
  detail(f, () => {
    for (const side of sidesOf(-half, vc - half, half, frontV)) {
      const n = Math.min(26, Math.round(side.w / 0.05));
      for (let i = 0; i < n; i++) {
        const t = -side.w / 2 + ((i + 0.5) / n) * side.w;
        if (side.d === 0 && Math.abs(t) < R * 0.3) continue;
        f.face(s, side.cu, side.cv, side.nu, side.nv, t - 0.012, t + 0.012, deck + H * (0.39 + (i % 2) * 0.015), deck + H * 0.45, trim, 0, 0.004);
      }
    }
  });
  cornice(f, -half, vc - half, half, frontV, deck + H - 0.016, trim, 0.02, 0.028);
  f.flat(s, -half + 0.012, vc - half + 0.012, half - 0.012, frontV - 0.012, deck + H + 0.0145, roof);

  // the tall rotunda
  const seg = 28;
  const dr = R * 0.6;
  const dTop = deck + 0.62 * ky;
  const y0 = deck + H + 0.012;
  floodlight(f, c.lit > 0, 0.06, (bat) => f.cyl(bat, 0, y0, vc, dr, dTop - y0, deep, seg, dr, roof));
  for (let i = 0; i < seg; i += 2) {
    const fc = drumFacet(0, vc, dr, seg, i);
    pane(c, fc.cu, fc.cv, fc.nu, fc.nv, -fc.w * 0.34, fc.w * 0.34, dTop - 0.2 * ky, dTop - 0.065 * ky, 300 + i, 0.004);
    detail(f, () => {
      f.face(s, fc.cu, fc.cv, fc.nu, fc.nv, -0.0022, 0.0022, dTop - 0.2 * ky, dTop - 0.065 * ky, trim, 0, 0.0065);
      f.face(s, fc.cu, fc.cv, fc.nu, fc.nv, -fc.w * 0.42, fc.w * 0.42, dTop - 0.215 * ky, dTop - 0.202 * ky, trim, 0, 0.004);
    });
  }
  floodlight(f, c.lit > 0, 0.095, (bat) => f.cyl(bat, 0, dTop - 0.036 * ky, vc, dr * 1.05, 0.014, trim, seg));
  f.cyl(s, 0, dTop, vc, dr * 1.035, 0.024, shade(deep, 0.9), seg, dr * 1.035, roof);
  f.cyl(s, 0, dTop + 0.024, vc, dr * 0.55, 0.022 * ky, wc(rgb('#8a8076')), 20);
  floodlight(f, c.lit > 0, 0.11, (bat) => f.dome(bat, 0, dTop + 0.024 + 0.022 * ky, vc, dr * 0.3, c.boarded ? wc(rgb('#5d6a70')) : rgb('#a9c8d6'), 14, 3, 0.35), g);

  // lead seams and little vents break up the round roof
  const capY = dTop + 0.0265;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2, da = 0.025;
    const at = (rr: number, aa: number): V3 => [Math.cos(aa) * rr, capY, vc + Math.sin(aa) * rr];
    quadN(c, s, at(dr * 0.6, a - da), at(dr * 0.99, a - da), at(dr * 0.99, a + da), at(dr * 0.6, a + da), [0, 1, 0], shade(roof, 1.35));
  }
  detail(f, () => {
    for (let i = 0; i < 7; i++) {
      const a = ((i + 0.5) / 7) * Math.PI * 2;
      f.box(s, Math.cos(a) * dr * 0.78, capY - 0.002, vc + Math.sin(a) * dr * 0.78, 0.026, 0.024, 0.026, wc(P.hvac));
    }
  });
  // roof lights in the four corners of the square base
  const ry = deck + H + 0.0145;
  for (const su of [-1, 1]) {
    for (const [v, sv] of [[vc - half * 0.74, -1], [frontV - half * 0.2, 1]]) {
      const u = su * half * 0.72;
      const size = sv < 0 ? half * 0.26 : half * 0.2;
      f.box(s, u, ry, v, size + 0.016, 0.016, size + 0.016, trim);
      floodlight(f, c.lit > 0, 0.09, (bat) => f.hip(bat, u, ry + 0.017, v, size, size, size * 0.35, c.boarded ? wc(rgb('#5d6a70')) : rgb('#86a8b8')), g);
    }
  }

  // tall tapering doorway at the head of a long stair
  const pv = frontV + 0.04 * k;
  const pw = R * 0.24;
  floodlight(f, c.lit > 0, 0.07, (bat) => f.rbox(bat, -pw, frontV, pw, pv, deck, H * 1.12, orange, { top: trim }));
  const portal = (wb: number, wt: number, y1: number, off: number, col: RGB): void => {
    quadN(c, s, [-wb, deck + 0.06 * ky, pv + off], [wb, deck + 0.06 * ky, pv + off], [wt, y1, pv + off], [-wt, y1, pv + off], [0, 0, 1], col);
  };
  portal(pw * 0.76, pw * 0.6, deck + H * 0.98, 0.004, wc(rgb('#d8d2c6')));
  portal(pw * 0.5, pw * 0.4, deck + H * 0.82, 0.0065, dark);
  glaze(c, [-pw * 0.3, deck + 0.065 * ky, pv + 0.009], [pw * 0.3, deck + 0.065 * ky, pv + 0.009], [pw * 0.26, deck + H * 0.6, pv + 0.009], [-pw * 0.26, deck + H * 0.6, pv + 0.009], 400, rgb('#4a3a30'));
  steps(c, pw * 1.05, pv + 0.004, Math.min(hv - 0.035, pv + 0.16 * k), deck, 0.06 * ky, 4, trim);
  for (const su of [-1, 1]) lantern(c, su * (pw + 0.035), deck + 0.07, hv - 0.045, 0.02);
  detail(f, () => {
    for (const su of [-1, 1]) f.box(m, su * (pw + 0.035), deck, hv - 0.045, 0.008, 0.07, 0.008, IRON);
    bench(f, -R * 0.65, hv - 0.04, true, deck);
    bench(f, R * 0.65, hv - 0.04, true, deck);
  });

  const spare = hu - R - 0.08;
  if (spare > 0.2) {
    for (const su of [-1, 1]) {
      const um = su * (R + 0.04 + spare / 2);
      f.rbox(s, um - spare * 0.36, -hv * 0.5, um + spare * 0.36, hv * 0.3, deck, 0.012, trim);
      f.flat(s, um - spare * 0.36 + 0.016, -hv * 0.5 + 0.016, um + spare * 0.36 - 0.016, hv * 0.3 - 0.016, deck + 0.0145, wc(P.water));
      f.tree(um, hv * 0.62, 0.55, lot.r(su > 0 ? 557 : 558));
      f.tree(um, -hv * 0.74, 0.5, lot.r(su > 0 ? 559 : 560), true);
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Brick city hall with a crowned tower (Stockholm City Hall)                                  */
/* ------------------------------------------------------------------------------------------ */
function buildCrownTowerHall(lot: Lot): void {
  const c = ctx(lot, 151);
  const { f, s, m, hu, hv, wc } = c;
  const deck = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(rgb('#b6ac9a')), curb: wc(P.limestone[3]) });
  if (c.lit > 0 && perfOn('floodWash')) floodlights(lot, f, hu, hv - 0.032, deck, 3);
  const brick = wc(rgb('#96402f'));
  const brickHi = wc(rgb('#a44a35'));
  const stone = wc(rgb('#ded0b0'));
  const copper = wc(P.copper);
  const copperDk = wc(P.copperDark);
  const gold = wc(P.gold);
  const ys = c.ys;

  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.06, v1 = hv - 0.14;
  const w = u1 - u0, d = v1 - v0;
  const H = 0.27 * ys;

  const range = (a0: number, b0: number, a1: number, b1: number, h: number, alongU: boolean, key: number, sides: number[]): void => {
    floodWash(lot, FLOOD_WASH_E, (bat) => f.rbox(bat, a0, b0, a1, b1, deck, h, brick, { top: copperDk }));
    windowRow(c, a0, b0, a1, b1, deck + h * 0.36, deck + h * 0.58, { key, pitch: 0.075, wFrac: 0.42, frame: stone, sides });
    windowRow(c, a0, b0, a1, b1, deck + h * 0.68, deck + h * 0.88, { key: key + 100, pitch: 0.075, wFrac: 0.42, arched: true, sides });
    windowRow(c, a0, b0, a1, b1, deck + 0.012, deck + h * 0.24, { key: key + 200, pitch: 0.095, wFrac: 0.62, arched: true, sides, day: rgb('#3a2a28') });
    f.rbox(s, a0 - 0.007, b0 - 0.007, a1 + 0.007, b1 + 0.007, deck + h - 0.014, 0.018, shade(brickHi, 1.08));
    f.gable(s, (a0 + a1) / 2, deck + h + 0.004, (b0 + b1) / 2, a1 - a0 - 0.01, b1 - b0 - 0.01, (alongU ? b1 - b0 : a1 - a0) * 0.42, copper, alongU, 0.008);
  };
  const depth = d * 0.3;
  range(u0, v0, u1, v0 + depth, H, true, 10, [0, 1, 2, 3]);
  range(u0, v0 + depth + 0.012, u0 + w * 0.26, v1, H * 0.9, false, 20, [0, 1, 3]);

  // arcade along the water front, closing the courtyard
  const av = v1 - d * 0.12;
  const ax0 = u0 + w * 0.26 + 0.012, ax1 = u1 - w * 0.3;
  floodWash(lot, FLOOD_WASH_E, (bat) => f.rbox(bat, ax0, av, ax1, v1 - 0.01, deck, H * 0.48, brickHi, { top: copperDk }));
  const arches = Math.max(3, Math.min(10, Math.round((ax1 - ax0) / 0.07)));
  for (let i = 0; i < arches; i++) {
    const t = -(ax1 - ax0) / 2 + ((i + 0.5) / arches) * (ax1 - ax0);
    for (const dir of [1, -1]) archFace(f, s, (ax0 + ax1) / 2, dir > 0 ? v1 - 0.01 : av, 0, dir, t * dir, ((ax1 - ax0) / arches) * 0.34, deck, deck + H * 0.36, wc(rgb('#33231f')), 0, 0.004);
  }
  f.rbox(s, ax0 - 0.006, av - 0.006, ax1 + 0.006, v1 - 0.004, deck + H * 0.48, 0.012, stone);
  detail(f, () => {
    fountain(f, (ax0 + ax1) / 2, (v0 + depth + av) / 2, Math.min(0.055, d * 0.07), deck, false);
  });

  // the great square tower, at the right-hand end of the water front (the real south-east corner)
  const t = Math.min(w, d) * 0.145;
  const tu = u1 - t - 0.004, tv = v1 - t - 0.004;
  const TH = 0.76 * ys;
  const taper = t * 0.84;
  const lo: V3[] = [[tu - t, deck, tv + t], [tu + t, deck, tv + t], [tu + t, deck, tv - t], [tu - t, deck, tv - t]];
  const hi: V3[] = [[tu - taper, deck + TH, tv + taper], [tu + taper, deck + TH, tv + taper], [tu + taper, deck + TH, tv - taper], [tu - taper, deck + TH, tv - taper]];
  const norms: V3[] = [[0, 0.02, 1], [1, 0.02, 0], [0, 0.02, -1], [-1, 0.02, 0]];
  for (let q = 0; q < 4; q++) {
    const quad: [V3, V3, V3, V3] = [lo[q], lo[(q + 1) % 4], hi[(q + 1) % 4], hi[q]];
    const col = q % 2 ? brick : brickHi;
    floodWash(lot, FLOOD_WASH_E, (bat) => quadN(c, bat, ...quad, norms[q], col));
    const n = unitNormal(quad[0], quad[1], quad[2], norms[q]);
    const at = (a: number, b: number): V3 => lerp3(lerp3(quad[0], quad[1], a), lerp3(quad[3], quad[2], a), b);
    // slit windows climbing the shaft and the tall belfry openings
    for (let i = 0; i < 5; i++) strut(c, s, at(0.5, 0.12 + i * 0.12), at(0.5, 0.18 + i * 0.12), t * 0.16, n, wc(rgb('#33231f')), 0.0035);
    for (const a of [0.3, 0.7]) strut(c, s, at(a, 0.76), at(a, 0.93), t * 0.34, n, wc(rgb('#2a1c1a')), 0.0035);
    detail(f, () => {
      for (const a of [0.3, 0.7]) strut(c, s, at(a - 0.15, 0.75), at(a + 0.15, 0.75), 0.01, n, stone, 0.006);
    });
  }
  const balcony = deck + TH;
  floodWash(lot, FLOOD_CROWN_E, (bat) => f.rbox(bat, tu - taper - 0.012, tv - taper - 0.012, tu + taper + 0.012, tv + taper + 0.012, balcony, 0.022, stone));
  detail(f, () => parapet(f, tu - taper - 0.01, tv - taper - 0.01, tu + taper + 0.01, tv + taper + 0.01, balcony + 0.022, 0.02, 0.006, stone));
  // open copper lantern, cap and the three gilded crowns
  const ly = balcony + 0.022;
  f.cyl(s, tu, ly, tv, taper * 0.72, 0.075 * ys, brickHi, 8, taper * 0.66);
  for (let i = 0; i < 8; i++) {
    const fc = drumFacet(tu, tv, taper * 0.72, 8, i);
    pane(c, fc.cu, fc.cv, fc.nu, fc.nv, -fc.w * 0.2, fc.w * 0.2, ly + 0.012, ly + 0.056 * ys, 300 + i, 0.004, rgb('#33231f'));
  }
  const cy = ly + 0.075 * ys;
  floodWash(lot, FLOOD_CROWN_E, (bat) => {
    f.cyl(bat, tu, cy, tv, taper * 0.86, 0.016, copperDk, 8);
    f.dome(bat, tu, cy + 0.016, tv, taper * 0.68, copper, 8, 4, 1);
  });
  const sy = cy + 0.016 + taper * 0.66;
  floodWash(lot, FLOOD_CROWN_E, (bat) => f.cyl(bat, tu, sy - 0.006, tv, 0.016, 0.11 * ys, copperDk, 6, 0.004), m);
  const crownY = sy + 0.11 * ys;
  floodWash(lot, FLOOD_CROWN_E, (bat) => {
    f.box(bat, tu, crownY - 0.006, tv, 0.062, 0.007, 0.007, gold);
    f.box(bat, tu, crownY + 0.0015, tv, 0.006, 0.026, 0.006, gold);
  }, m);
  for (const [du, dy] of [[-0.028, 0.001], [0.028, 0.001], [0, 0.028]]) {
    floodWash(lot, FLOOD_CROWN_E, (bat) => f.cyl(bat, tu + du, crownY + dy, tv, 0.012, 0.014, gold, 6, 0.017), m);
    detail(f, () => floodWash(lot, FLOOD_CROWN_E, (bat) => {
      for (let i = 0; i < 4; i++) f.box(bat, tu + du + Math.cos((i * Math.PI) / 2) * 0.013, crownY + dy + 0.014, tv + Math.sin((i * Math.PI) / 2) * 0.013, 0.005, 0.009, 0.005, gold);
    }, m));
  }

  // the lesser tower on the far corner
  const bu = u0 + 0.07, bv = v0 + 0.07;
  f.cyl(s, bu, deck, bv, 0.062, H * 1.55, brickHi, 8);
  f.cyl(s, bu, deck + H * 1.55, bv, 0.07, 0.016, stone, 8);
  f.dome(s, bu, deck + H * 1.55 + 0.016, bv, 0.058, copper, 8, 4, 1.2);
  f.cyl(m, bu, deck + H * 1.55 + 0.08, bv, 0.005, 0.06, gold, 4);

  // garden terrace, balustrade and flags by the water
  detail(f, () => {
    const posts = Math.min(24, Math.round(w / 0.07));
    for (let i = 0; i <= posts; i++) f.box(s, u0 + (i / posts) * w, deck, hv - 0.04, 0.012, 0.026, 0.012, stone);
    f.box(s, 0, deck + 0.026, hv - 0.04, w + 0.016, 0.006, 0.016, shade(stone, 1.08));
    for (let i = 0; i < 4; i++) f.box(s, u1 - w * (0.4 + i * 0.16), deck, v1 + 0.04, 0.05, 0.02, 0.026, wc(P.hedge));
  });
  flagPole(f, ax0 + 0.03, v1 + 0.075, deck, 0.17, lot.civCol);
  flagPole(f, ax1 - 0.02, v1 + 0.075, deck, 0.17, lot.civCol);
  for (const u of [tu - t - 0.03, u0 + 0.05]) lantern(c, u, deck + 0.075, v1 + 0.02, 0.018);
  detail(f, () => {
    for (const u of [tu - t - 0.03, u0 + 0.05]) f.box(m, u, deck, v1 + 0.02, 0.007, 0.075, 0.007, IRON);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Marble temple courthouse (US Supreme Court, Washington)                                     */
/* ------------------------------------------------------------------------------------------ */
function buildMarbleCourt(lot: Lot): void {
  const c = ctx(lot, 157);
  const { f, s, m, hu, hv, wc } = c;
  const deck = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(rgb('#cfcabd')), curb: wc(P.marble[1]) });
  const marble = wc(rgb('#f0ece0'));
  const shadow = wc(rgb('#c9c3b2'));
  const roof = wc(rgb('#b9b8ae'));
  const ys = c.ys;
  const u1 = hu - 0.06, v0 = -hv + 0.06;
  const D = hv * 2;
  const tw = hu * 0.46;
  const front = -hv + D * 0.7;
  const ph = 0.06 * ys;

  // podium
  f.rbox(s, -u1, v0, u1, front - D * 0.14, deck, ph, shadow, { top: marble });
  const base = deck + ph;

  // low wings round their courtyards
  const wingH = 0.17 * ys;
  const wingFront = front - D * 0.2;
  for (const su of [-1, 1]) {
    const a = su > 0 ? tw * 0.82 : -u1 + 0.012, b = su > 0 ? u1 - 0.012 : -tw * 0.82;
    f.rbox(s, a, v0 + 0.014, b, wingFront, base, wingH, marble, { top: roof });
    windowRow(c, a, v0 + 0.014, b, wingFront, base + wingH * 0.14, base + wingH * 0.42, { key: 10 + su, pitch: 0.075, wFrac: 0.44, frame: shadow, sides: su > 0 ? [0, 1, 2] : [0, 2, 3] });
    windowRow(c, a, v0 + 0.014, b, wingFront, base + wingH * 0.56, base + wingH * 0.82, { key: 60 + su, pitch: 0.075, wFrac: 0.44, frame: shadow, sides: su > 0 ? [0, 1, 2] : [0, 2, 3] });
    cornice(f, a, v0 + 0.014, b, wingFront, base + wingH - 0.012, marble, 0.014, 0.022);
    f.flat(s, a + 0.014, v0 + 0.028, b - 0.014, wingFront - 0.014, base + wingH + 0.0125, roof);
    parapet(f, a, v0 + 0.014, b, wingFront, base + wingH + 0.012, 0.016, 0.012, marble);
  }

  // the temple: a tall cella with a deep columned porch
  const H = 0.26 * ys;
  const cellaBack = v0 + 0.03;
  const cellaFront = front - D * 0.26;
  const cw = tw * 0.86;
  f.rbox(s, -cw, cellaBack, cw, cellaFront, base, H, marble, { top: roof });
  windowRow(c, -cw, cellaBack, cw, cellaFront, base + H * 0.72, base + H * 0.9, { key: 100, pitch: 0.08, wFrac: 0.45, sides: [1, 2, 3] });
  const colFront = front - D * 0.15;
  const cr = Math.min(0.026, tw / 8 * 0.4);
  const colAt = (u: number, v: number): void => {
    floodlight(f, c.lit > 0, 0.08, (bat) => {
      f.cyl(bat, u, base + 0.012, v, cr, H - 0.034, marble, 8, cr * 0.86);
      f.box(bat, u, base, v, cr * 2.5, 0.012, cr * 2.5, shadow);
      f.box(bat, u, base + H - 0.022, v, cr * 2.6, 0.022, cr * 2.6, shade(marble, 1.04));
    });
    detail(f, () => f.box(s, u, base + H - 0.034, v, cr * 2.2, 0.01, cr * 2.2, shadow));
  };
  for (let i = 0; i < 8; i++) colAt(-tw + cr * 1.4 + (i / 7) * (tw - cr * 1.4) * 2, colFront);
  for (const i of [-1, 1]) {
    colAt(i * (tw - cr * 1.4), (colFront + cellaFront) / 2);
    for (const at of [0.15, 0.44, 0.72]) colAt(i * tw * at, cellaFront + (colFront - cellaFront) * 0.34);
  }
  // doors in the shade of the porch
  for (const t of [-1, 0, 1]) {
    const hw = t === 0 ? tw * 0.14 : tw * 0.09;
    pane(c, 0, cellaFront, 0, 1, t * tw * 0.42 - hw, t * tw * 0.42 + hw, base + 0.004, base + H * (t === 0 ? 0.66 : 0.5), 140 + t, 0.004, rgb('#6a5232'));
  }
  // entablature and pediment running the full depth
  const ey = base + H;
  const eFront = colFront + cr * 1.5;
  floodlight(f, c.lit > 0, 0.06, (bat) => f.rbox(bat, -tw - 0.008, cellaBack - 0.01, tw + 0.008, eFront, ey, 0.042 * ys, marble, { top: roof }));
  const gy = ey + 0.042 * ys;
  const rise = tw * 0.4;
  f.gable(s, 0, gy, (cellaBack + eFront) / 2, tw * 2 + 0.02, eFront - cellaBack + 0.01, rise, roof, false, 0.006);
  const gf = (cellaBack + eFront) / 2 + (eFront - cellaBack + 0.01) / 2 + 0.006;
  floodlight(f, c.lit > 0, 0.075, (bat) => triN(c, bat, [-tw - 0.012, gy, gf + 0.003], [tw + 0.012, gy, gf + 0.003], [0, gy + rise, gf + 0.003], [0, 0, 1], marble));
  // standing seams down both slopes of the long roof
  const eave = tw + 0.016;
  const slope = Math.hypot(eave, rise);
  const seams = Math.max(4, Math.round((eFront - cellaBack) / 0.09));
  for (let i = 1; i < seams; i++) {
    const v = cellaBack + (i / seams) * (eFront - cellaBack);
    for (const su of [-1, 1]) raisedRib(c, s, [su * eave, gy, v], [0, gy + rise, v], [(su * rise) / slope, eave / slope, 0], shade(roof, 0.8), 0.004, 0.007);
  }
  // each wing is built round an open courtyard with a planted middle
  for (const su of [-1, 1]) {
    const inner = tw + 0.04, outer = u1 - 0.05;
    const a = su > 0 ? inner : -outer, b = su > 0 ? outer : -inner;
    const q0 = v0 + 0.07, q1 = wingFront - 0.07;
    if (b - a < 0.07 || q1 - q0 < 0.09) continue;
    const y = base + wingH + 0.0125;
    f.flat(s, a, q0, b, q1, y + 0.0025, wc(rgb('#6f6a5e')));
    f.rbox(s, a - 0.012, q0 - 0.012, b + 0.012, q0, y, 0.022, marble);
    f.rbox(s, a - 0.012, q1, b + 0.012, q1 + 0.012, y, 0.022, marble);
    f.rbox(s, a - 0.012, q0, a, q1, y, 0.022, marble);
    f.rbox(s, b, q0, b + 0.012, q1, y, 0.022, marble);
    f.rbox(s, a + (b - a) * 0.28, q0 + (q1 - q0) * 0.28, b - (b - a) * 0.28, q1 - (q1 - q0) * 0.28, y + 0.003, 0.012, wc(P.lawnDark), { top: wc(P.lawn) });
  }
  triN(c, s, [-tw * 0.8, gy + 0.014, gf + 0.0055], [tw * 0.8, gy + 0.014, gf + 0.0055], [0, gy + rise * 0.8, gf + 0.0055], [0, 0, 1], shadow);
  detail(f, () => {
    // carved figures in the tympanum
    for (let i = -4; i <= 4; i++) {
      const u = i * tw * 0.14;
      const h = Math.max(0.012, rise * 0.62 * (1 - Math.abs(u) / (tw * 0.8)) - 0.006);
      f.face(c.lit > 0 ? c.e : s, u, gf, 0, 1, -tw * 0.035, tw * 0.035, gy + 0.018, gy + 0.018 + h, marble, c.lit > 0 ? 0.11 : 0, 0.008);
    }
    // dentils under the cornice
    for (let i = 0; i < 16; i++) f.face(s, 0, eFront, 0, 1, -tw + (i + 0.2) * (tw / 8), -tw + (i + 0.65) * (tw / 8), ey + 0.026 * ys, ey + 0.036 * ys, shadow, 0, 0.004);
  });

  // broad steps between two seated statues
  const stepBack = front - D * 0.14 + 0.004;
  const stepFront = front + D * 0.12;
  steps(c, tw * 0.9, stepBack, stepFront, deck, ph, 5, marble);
  const carved = wc(rgb('#d9d4c4'));
  for (const su of [-1, 1]) {
    const u = su * (tw + 0.055);
    f.rbox(s, u - 0.042, stepFront - 0.1, u + 0.042, stepFront - 0.01, deck, 0.07, marble, { top: shadow });
    f.box(s, u, deck + 0.07, stepFront - 0.064, 0.042, 0.03, 0.045, carved);
    f.box(s, u, deck + 0.1, stepFront - 0.075, 0.032, 0.05, 0.022, carved);
    f.box(s, u, deck + 0.15, stepFront - 0.075, 0.019, 0.022, 0.019, carved);
    detail(f, () => {
      if (su < 0) {
        // Contemplation of Justice holds a small figure of Justice
        f.box(s, u - 0.026, deck + 0.1, stepFront - 0.05, 0.01, 0.045, 0.01, carved);
      } else {
        // Authority of Law holds an upright tablet backed by a sheathed sword
        f.box(s, u + 0.025, deck + 0.1, stepFront - 0.052, 0.018, 0.046, 0.008, shade(carved, 1.06));
        f.box(s, u + 0.025, deck + 0.1, stepFront - 0.062, 0.005, 0.07, 0.005, shadow);
      }
    });
    flagPole(f, su * (hu - 0.1), hv - 0.09, deck, 0.24, lot.civCol);
    lantern(c, su * (tw + 0.055), deck + 0.075, hv - 0.04, 0.018);
    detail(f, () => {
      f.box(m, su * (tw + 0.055), deck, hv - 0.04, 0.007, 0.075, 0.007, IRON);
      f.tree(su * (hu - 0.1), front - D * 0.06, 0.34, lot.r(su > 0 ? 561 : 562), true);
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Red-brick fire house with a watch tower (Victorian London)                                  */
/* ------------------------------------------------------------------------------------------ */
function fireEngine(c: Ctx, u: number, v: number, y: number): void {
  const { f, s, m, wc } = c;
  const red = wc(rgb('#c62f24'));
  f.box(s, u, y + 0.012, v, 0.058, 0.04, 0.12, red);
  f.box(s, u, y + 0.052, v + 0.032, 0.054, 0.018, 0.045, red, { top: wc(P.white) });
  f.face(s, u, v + 0.06, 0, 1, -0.022, 0.022, y + 0.034, y + 0.048, GLASS, 0, 0.003);
  for (const du of [-0.014, 0.014]) f.box(m, u + du, y + 0.055, v - 0.024, 0.005, 0.005, 0.072, wc(rgb('#d8dce0')));
  for (const du of [-0.031, 0.031]) for (const dv of [-0.036, 0.036]) f.box(s, u + du, y, v + dv, 0.01, 0.022, 0.024, IRON);
}

function buildBrickFireHouse(lot: Lot): void {
  const c = ctx(lot, 163);
  const { f, s, m, hu, hv, wc } = c;
  const deck = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(rgb('#8f8d88')), curb: wc(P.limestone[1]) });
  const brick = wc(rgb('#a8432f'));
  const brickDk = wc(rgb('#8c3526'));
  const stone = wc(rgb('#e6ddc6'));
  const slate = wc(P.slate);
  const red = wc(rgb('#b82a20'));
  const ys = c.ys;

  const u0 = -hu + 0.06, u1 = hu - 0.06;
  const v1 = hv - 0.24, v0 = Math.max(-hv + 0.06, v1 - Math.min(0.72, Math.max(0.5, hv * 1.15)));
  const gH = 0.17 * ys, fh = 0.11 * ys;
  const H = gH + 2 * fh;
  const tr = Math.min(0.12, 0.095 * ys);
  const hallU0 = u0 + tr * 1.7;

  f.rbox(s, hallU0, v0, u1, v1, deck, H, brick, { top: slate });
  // Portland stone bands
  for (const [y, h] of [[gH, 0.022], [gH + fh, 0.012], [H - 0.014, 0.022]]) f.rbox(s, hallU0 - 0.009, v0 - 0.009, u1 + 0.009, v1 + 0.009, deck + y, h, stone);
  for (let k = 0; k < 2; k++) {
    const y = deck + gH + k * fh;
    windowRow(c, hallU0, v0, u1, v1, y + fh * 0.32, y + fh * 0.8, { key: 10 + k * 60, pitch: 0.1, wFrac: 0.45, arched: k === 1, frame: stone });
  }
  windowRow(c, hallU0, v0, u1, v1, deck + gH * 0.22, deck + gH * 0.68, { key: 200, pitch: 0.11, wFrac: 0.42, arched: true, sides: [1, 2, 3] });

  // the big arched engine doors
  const w = u1 - hallU0;
  const bays = Math.max(2, Math.min(7, Math.round(w / 0.23)));
  const bw = w / bays;
  const hw = Math.min(0.095, bw * 0.39);
  const um = (hallU0 + u1) / 2;
  for (let i = 0; i < bays; i++) {
    const t = -w / 2 + (i + 0.5) * bw;
    archFace(f, s, um, v1, 0, 1, t, hw + 0.014, deck, deck + gH - 0.004, stone, 0, 0.004);
    const open = !c.boarded && i === Math.floor(lot.r(563) * bays);
    const inside = open && c.lit > 0;
    archFace(f, inside ? c.e : s, um, v1, 0, 1, t, hw, deck, deck + gH - 0.018, c.boarded ? wc(P.wood) : open ? wc(rgb('#2a2422')) : red, inside ? 0.115 : 0, 0.0065);
    if (!open) {
      pane(c, um, v1, 0, 1, t - hw * 0.72, t + hw * 0.72, deck + gH * 0.5, deck + gH * 0.66, 300 + i, 0.009);
      detail(f, () => {
        for (const k of [-0.5, 0, 0.5]) f.face(s, um, v1, 0, 1, t + k * hw - 0.002, t + k * hw + 0.002, deck + 0.004, deck + gH * 0.48, brickDk, 0, 0.009);
        for (const y of [0.04, 0.34]) f.face(s, um, v1, 0, 1, t - hw * 0.94, t + hw * 0.94, deck + gH * y, deck + gH * y + 0.006, stone, 0, 0.0115);
      });
    } else {
      detail(f, () => fireEngine(c, um + t, v1 + 0.085, deck));
    }
  }
  // concrete engine apron with a yellow keep-clear edge along the street and a marked lane out of each door
  const ay = deck + 0.0015;
  f.flat(s, hallU0, v1 + 0.022, u1, hv - 0.025, ay, wc(P.concrete[1]));
  const dashes = Math.max(4, Math.round(w / 0.07));
  for (let i = 0; i < dashes; i += 2) f.flat(s, hallU0 + (i / dashes) * w, hv - 0.047, hallU0 + ((i + 1) / dashes) * w, hv - 0.028, ay + 0.0015, ROAD_YELLOW);
  detail(f, () => {
    for (let i = 0; i < bays; i++) {
      for (const edge of [-1, 1]) {
        const u = hallU0 + (i + 0.5) * bw + edge * hw;
        f.flat(s, u - 0.003, v1 + 0.026, u + 0.003, hv - 0.052, ay + 0.0015, ROAD_YELLOW);
      }
    }
  });
  // buttress piers between the doors
  for (let i = 0; i <= bays; i++) {
    const u = Math.min(u1 - 0.016, Math.max(hallU0 + 0.016, hallU0 + i * bw));
    f.rbox(s, u - 0.012, v1, u + 0.012, v1 + 0.022, deck, gH - 0.006, brickDk, { top: stone });
  }

  // steep roof, front gables and chimneys
  const roofH = Math.min(0.17, (v1 - v0) * 0.28);
  const ry = deck + H + 0.008;
  f.gable(s, um, ry, (v0 + v1) / 2, w - 0.012, v1 - v0 - 0.012, roofH, slate, true, 0.008);
  const gables = Math.max(1, Math.floor(w / 0.34));
  for (let i = 0; i < gables; i++) {
    const u = hallU0 + ((i + 0.5) / gables) * w;
    const gw = Math.min(0.11, (w / gables) * 0.36);
    const gh = gw * 0.9;
    const gv = v1 - 0.004;
    f.rbox(s, u - gw, gv - 0.06, u + gw, gv, ry, 0.045 * ys, brick);
    const y = ry + 0.045 * ys;
    triN(c, s, [u - gw, y, gv], [u + gw, y, gv], [u, y + gh, gv], [0, 0, 1], brick);
    const back = (v0 + v1) / 2;
    quadN(c, s, [u - gw - 0.01, y - 0.006, gv + 0.01], [u, y + gh + 0.008, gv + 0.01], [u, y + gh + 0.008, back], [u - gw - 0.01, y - 0.006, back], [-1, 1, 0], shade(slate, 0.9));
    quadN(c, s, [u + gw + 0.01, y - 0.006, gv + 0.01], [u, y + gh + 0.008, gv + 0.01], [u, y + gh + 0.008, back], [u + gw + 0.01, y - 0.006, back], [1, 1, 0], shade(slate, 1.1));
    archPane(c, u, gv, 0, 1, 0, gw * 0.32, ry + 0.012, y + gh * 0.34, 400 + i, 0.004);
    detail(f, () => f.box(s, u, y + gh, gv - 0.004, 0.018, 0.034, 0.018, stone));
  }
  for (const u of [hallU0 + 0.07, u1 - 0.07]) {
    f.box(s, u, ry, v0 + 0.06, 0.05, roofH + 0.04, 0.034, brickDk, { top: stone });
    detail(f, () => {
      for (const du of [-0.012, 0.012]) f.cyl(s, u + du, ry + roofH + 0.04, v0 + 0.06, 0.007, 0.028, wc(P.terracotta), 5);
    });
  }

  // corner watch tower with banding, a lookout stage and a cupola
  const tu = u0 + tr + 0.004, tv = v1 - tr * 0.5;
  const TH = H + 0.26 * ys;
  f.cyl(s, tu, deck, tv, tr, TH, brick, 8);
  for (let y = gH; y < TH - 0.1; y += fh * 0.7) f.cyl(s, tu, deck + y, tv, tr + 0.006, 0.014, stone, 8);
  for (let i = 0; i < 8; i++) {
    const fc = drumFacet(tu, tv, tr, 8, i);
    if (fc.nu < -0.5) continue;
    for (let k = 0; k < 2; k++) archPane(c, fc.cu, fc.cv, fc.nu, fc.nv, 0, fc.w * 0.17, deck + gH + k * fh * 1.4 + 0.026, deck + gH + k * fh * 1.4 + fh * 0.62, 500 + i * 3 + k, 0.0085);
  }
  f.cyl(s, tu, deck + TH, tv, tr * 1.22, 0.022, stone, 8);
  f.cyl(s, tu, deck + TH + 0.022, tv, tr * 0.84, 0.095 * ys, brickDk, 8);
  for (let i = 0; i < 8; i++) {
    const fc = drumFacet(tu, tv, tr * 0.84, 8, i);
    archPane(c, fc.cu, fc.cv, fc.nu, fc.nv, 0, fc.w * 0.3, deck + TH + 0.032, deck + TH + 0.022 + 0.082 * ys, 560 + i, 0.004);
  }
  const cy = deck + TH + 0.022 + 0.095 * ys;
  f.cyl(s, tu, cy, tv, tr * 1.02, 0.014, stone, 8);
  f.dome(s, tu, cy + 0.014, tv, tr * 0.86, wc(P.copper), 8, 4, 1.15);
  f.cyl(m, tu, cy + 0.014 + tr * 0.94, tv, 0.005, 0.07, wc(P.gold), 4);

  // alarm lamps, hose rack and yard
  if (c.lit > 0) for (let i = 0; i < bays; i++) f.box(c.e, hallU0 + (i + 0.5) * bw, deck + gH + 0.024, v1 + 0.01, 0.016, 0.016, 0.014, rgb('#ff4a38'), { e: 0.95 });
  flagPole(f, u1 - 0.07, hv - 0.07, deck, 0.2, lot.civCol);
  detail(f, () => {
    f.cyl(s, -hu + 0.07, deck, hv - 0.07, 0.016, 0.04, red, 6);
    f.cyl(s, -hu + 0.07, deck + 0.04, hv - 0.07, 0.01, 0.012, wc(P.gold), 6, 0.002);
  });
  const spare = v0 - (-hv + 0.06);
  if (spare > 0.2) {
    // drill yard behind with a second engine
    const v = -hv + 0.06 + spare / 2;
    f.rbox(s, u1 - 0.17, v - 0.06, u1 - 0.06, v + 0.06, deck, 0.24 * ys, brickDk, { top: slate });
    for (let k = 0; k < 3; k++) pane(c, u1 - 0.115, v + 0.06, 0, 1, -0.024, 0.024, deck + (0.03 + k * 0.07) * ys, deck + (0.07 + k * 0.07) * ys, 600 + k);
    detail(f, () => {
      for (let i = 0; i < Math.min(4, Math.max(1, Math.floor(hu / 0.4))); i++) fireEngine(c, u0 + 0.14 + i * 0.16, v, deck);
    });
    if (spare > 0.7) for (let i = 0; i < Math.min(6, Math.floor(hu / 0.25)); i++) f.tree(u0 + 0.12 + i * 0.3, -hv + 0.16, 0.45, lot.r(550 + (i % 5)));
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Castellated police station (55 Abbeyhill, Edinburgh)                                        */
/* ------------------------------------------------------------------------------------------ */
/** One tall storey of red sandstone: round-arched openings, battlements and two conical-roofed front turrets. */
function buildBaronialPolice(lot: Lot): void {
  const c = ctx(lot, 167);
  const { f, s, m, hu, hv, wc } = c;
  const deck = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(rgb('#a6a39c')), curb: wc(rgb('#8f8a80')) });
  const stone = wc(rgb('#a85440'));
  const stoneDk = wc(rgb('#8d4231'));
  const trim = wc(rgb('#c9886a'));
  const slate = wc(P.slate);
  const ys = c.ys;

  const halfW = Math.min(hu - 0.09, 0.62 * ys);
  const u0 = -halfW, u1 = halfW;
  const v1 = hv - 0.17, v0 = Math.max(-hv + 0.09, v1 - Math.min(0.78, Math.max(0.46, hv * 1.1)));
  const H = 0.2 * ys;
  const w = u1 - u0, d = v1 - v0;
  const vm = (v0 + v1) / 2;
  const r = 0.062 * Math.min(1.4, ys);
  const y0 = deck + H * 0.28, y1 = deck + H * 0.74;

  // rock-faced walls on a deep base course, with a band course under the sills
  f.rbox(s, u0, v0, u1, v1, deck, H, stone, { top: slate });
  f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, deck, 0.03, stoneDk);
  f.rbox(s, u0 - 0.007, v0 - 0.007, u1 + 0.007, v1 + 0.007, y0 - 0.018, 0.014, trim);

  // six round-arched front windows, three each side of the door
  const from = 0.072, to = halfW - r - 0.006;
  const bw = (to - from) / 3;
  const hw = Math.min(0.05, bw * 0.3);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const t = side * (from + (i + 0.5) * bw);
      archFace(f, s, 0, v1, 0, 1, t, hw + 0.009, y0, y1 + 0.01, trim, 0, 0.004);
      archPane(c, 0, v1, 0, 1, t, hw, y0, y1, 20 + i + side * 5, 0.0065);
      detail(f, () => f.face(s, 0, v1, 0, 1, t - 0.0025, t + 0.0025, y0, y1 - hw, trim, 0, 0.009));
    }
  }
  windowRow(c, u0, v0, u1, v1, y0, y1, { key: 60, pitch: 0.13, wFrac: 0.42, arched: true, sides: [1, 2, 3], maxBays: 8 });

  // deep corbelled and battlemented parapet
  f.rbox(s, u0 - 0.014, v0 - 0.014, u1 + 0.014, v1 + 0.014, deck + H - 0.022, 0.026, stoneDk, { top: slate });
  parapet(f, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, deck + H + 0.004, 0.026, 0.016, stone);
  const merlonY = deck + H + 0.03;
  const across = to + 0.062;
  const nu = Math.max(6, Math.min(24, Math.round((across * 2) / 0.052)));
  for (let i = 0; i < nu; i++) {
    const u = -across + ((i + 0.5) / nu) * across * 2;
    for (const v of [v1 + 0.004, v0 - 0.004]) f.box(s, u, merlonY, v, 0.024, 0.024, 0.014, stone, { top: trim });
  }
  const nv = Math.max(3, Math.min(12, Math.round(d / 0.07)));
  for (let i = 0; i < nv; i++) {
    const v = v0 + 0.02 + ((i + 0.5) / nv) * (d - r - 0.04);
    for (const u of [u0 - 0.004, u1 + 0.004]) f.box(s, u, merlonY, v, 0.014, 0.024, 0.024, stone, { top: trim });
  }
  detail(f, () => {
    // corbel blocks and the animal gargoyles
    const n = Math.max(6, Math.min(28, Math.round((across * 2) / 0.04)));
    for (let i = 0; i < n; i++) f.box(s, -across + ((i + 0.5) / n) * across * 2, deck + H - 0.036, v1 + 0.007, 0.012, 0.014, 0.012, stoneDk);
    for (const k of [-0.62, -0.28, 0.28, 0.62]) f.box(s, k * halfW, deck + H - 0.016, v1 + 0.025, 0.012, 0.012, 0.018, wc(rgb('#6e4034')));
  });

  // grey slate roof with a red tiled ridge and ball finials
  const roofH = Math.min(0.12, d * 0.24);
  f.gable(s, 0, deck + H + 0.006, vm, w - 0.06, d - 0.07, roofH, slate, true, 0.004);
  const ridgeY = deck + H + 0.006 + roofH;
  const ridge = w - 0.09;
  f.box(s, 0, ridgeY - 0.007, vm, ridge, 0.012, 0.016, wc(P.terracottaDark));
  detail(f, () => {
    for (const k of [-1, 1]) f.box(s, (k * ridge) / 2, ridgeY + 0.001, vm, 0.022, 0.022, 0.022, trim);
  });

  // projecting corner turrets with conical fish-scale slate roofs
  for (const su of [-1, 1]) {
    const tu = su * halfW;
    f.cyl(s, tu, deck, v1, r + 0.008, 0.034, stoneDk, 8);
    f.cyl(s, tu, deck, v1, r, H + 0.07, stone, 8);
    f.cyl(s, tu, y0 - 0.021, v1, r + 0.008, 0.014, trim, 8);
    f.cyl(s, tu, deck + H - 0.019, v1, r + 0.012, 0.016, stoneDk, 8);
    for (let i = 0; i < 8; i++) {
      const fc = drumFacet(tu, v1, r, 8, i);
      if (fc.nu * su < 0.2 && fc.nv < 0.2) continue;
      archPane(c, fc.cu, fc.cv, fc.nu, fc.nv, 0, fc.w * 0.2, y0, y1, 380 + i + su * 9, 0.004);
    }
    const coneY = deck + H + 0.084;
    const ch = 0.15 * ys;
    f.cyl(s, tu, coneY - 0.014, v1, r * 1.18, 0.014, trim, 8);
    for (let k = 0; k < 3; k++) f.cyl(s, tu, coneY + (k * ch) / 3, v1, r * 1.14 * (1 - k / 3), ch / 3, k % 2 ? wc(P.slateDark) : slate, 8, r * 1.14 * (1 - (k + 1) / 3));
    f.cyl(s, tu, coneY + ch - 0.012, v1, 0.005, 0.036, trim, 4);
    f.box(s, tu, coneY + ch + 0.022, v1, 0.014, 0.014, 0.014, trim);
    // little louvred timber lucarne on the face of each cone
    detail(f, () => {
      const lv = v1 + r * 0.95, ly = coneY + 0.012;
      f.box(s, tu, ly, lv, 0.028, 0.03, 0.024, wc(P.woodLight));
      f.face(s, tu, lv + 0.012, 0, 1, -0.009, 0.009, ly + 0.006, ly + 0.025, wc(rgb('#3a2c22')), 0, 0.003);
      f.gable(s, tu, ly + 0.03, lv, 0.032, 0.028, 0.018, wc(P.slateDark), false, 0.002);
    });
  }

  // central round-arched doorway: two timber leaves under a half-round fanlight
  const doorV = v1 + 0.022;
  f.rbox(s, -0.062, v1, 0.062, doorV, deck, H * 0.86, stoneDk, { top: trim });
  archFace(f, s, 0, doorV, 0, 1, 0, 0.05, deck + 0.02, deck + H * 0.8, trim, 0, 0.003);
  const spring = deck + H * 0.54;
  f.face(s, 0, doorV, 0, 1, -0.036, 0.036, deck + 0.02, spring, c.boarded ? wc(P.wood) : wc(rgb('#5f4029')), 0, 0.0055);
  archPane(c, 0, doorV, 0, 1, 0, 0.036, spring + 0.004, spring + 0.04, 340, 0.0055);
  detail(f, () => f.face(s, 0, doorV, 0, 1, -0.002, 0.002, deck + 0.02, spring, wc(rgb('#2e1f14')), 0, 0.008));
  // the blue police lamps, so the station still reads as one
  if (c.lit > 0) f.box(c.e, 0, deck + H * 0.86, v1 + 0.03, 0.022, 0.028, 0.022, rgb('#5f94ff'), { e: 0.95 });
  else f.box(s, 0, deck + H * 0.86, v1 + 0.03, 0.022, 0.028, 0.022, wc(rgb('#2f55a0')));
  steps(c, 0.075, v1 + 0.026, v1 + 0.07, deck, 0.02, 3, trim);
  blueLamps(f, 0.105, v1 + 0.065, deck, c.lit > 0);

  // iron railings, flag and the patrol cars in their painted bays
  const patrols = Math.min(3, Math.floor(hu / 0.25));
  for (let i = 0; i < patrols; i++) {
    const u = -hu + 0.13 + i * 0.14;
    f.flat(s, u - 0.054, hv - 0.09, u + 0.054, hv - 0.024, deck + 0.0015, wc(PATROL_BLUE));
  }
  detail(f, () => {
    for (let i = 0; i <= patrols; i++) {
      const u = -hu + 0.06 + i * 0.14;
      f.flat(s, u - 0.003, hv - 0.088, u + 0.003, hv - 0.026, deck + 0.0015, CHALK);
    }
    if (!c.boarded) {
      // striped lift barrier across the yard entrance
      const b0 = 0.13, len = Math.min(0.24, hu - 0.12 - b0), bv = hv - 0.026;
      f.box(s, b0, deck, bv, 0.014, 0.034, 0.014, IRON);
      f.box(s, b0 + 0.007 + len / 2, deck + 0.03, bv, len, 0.008, 0.006, P.white);
      for (let i = 0; i < 3; i++) f.face(s, b0 + 0.03 + (len * i) / 3, bv + 0.003, 0, 1, -0.012, 0.012, deck + 0.03, deck + 0.038, P.red, 0, 0.0015);
    }
    const end = halfW - r - 0.016;
    for (const su of [-1, 1]) {
      const n = Math.max(3, Math.min(16, Math.round((end - 0.14) / 0.035)));
      for (let i = 0; i <= n; i++) f.box(m, su * (0.14 + (i / n) * (end - 0.14)), deck, v1 + 0.052, 0.005, 0.034, 0.005, IRON);
      f.box(m, su * (0.14 + (end - 0.14) / 2), deck + 0.034, v1 + 0.052, end - 0.134, 0.004, 0.006, IRON);
    }
    for (let i = 0; i < patrols; i++) {
      const u = -hu + 0.13 + i * 0.14;
      car(f, u, hv - 0.055, true, wc(P.white), deck);
      f.box(s, u, deck + 0.037, hv - 0.055, 0.014, 0.008, 0.026, wc(rgb('#3f6fd0')));
      f.box(s, u, deck + 0.012, hv - 0.055 + 0.0185, 0.054, 0.007, 0.002, wc(rgb('#2d55b0')));
    }
  });
  flagPole(f, hu - 0.09, hv - 0.06, deck, 0.2, lot.civCol);
  const spare = v0 - (-hv + 0.06);
  if (spare > 0.2) {
    const v = -hv + 0.06 + spare / 2;
    parapet(f, -hu + 0.09, -hv + 0.06, hu - 0.09, v0 - 0.03, deck, 0.055, 0.02, stoneDk);
    // the small flat-roofed cell block behind
    const bu = u0 + 0.05, bd = Math.min(0.16, spare - 0.08);
    f.rbox(s, bu, v0 - bd, bu + 0.2, v0 + 0.01, deck, H * 0.6, stoneDk, { top: wc(P.slateDark) });
    parapet(f, bu - 0.006, v0 - bd - 0.006, bu + 0.206, v0 - 0.016, deck + H * 0.6, 0.018, 0.012, stone);
    detail(f, () => {
      for (let i = 0; i < Math.min(6, Math.floor((w - 0.26) / 0.2)); i++) car(f, bu + 0.3 + i * 0.2, v - 0.015, false, wc(i % 3 === 0 ? P.cars[3] : P.white), deck);
    });
    if (spare > 0.7) for (let i = 0; i < Math.min(6, Math.floor(w / 0.3)); i++) f.tree(u0 + 0.16 + i * 0.32, -hv + 0.2, 0.45, lot.r(555 + (i % 5)));
  }
  // side gardens on wide lots
  const side = hu - halfW;
  if (side > 0.35) {
    for (const su of [-1, 1]) {
      const u = su * (halfW + side * 0.52);
      for (let i = 0; i < 3; i++) f.tree(u, v1 - 0.06 - i * Math.min(0.34, d * 0.42), 0.45, lot.r(555 + ((i + (su > 0 ? 2 : 0)) % 5)));
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* White sun-terrace hospital (Paimio Sanatorium, Finland)                                     */
/* ------------------------------------------------------------------------------------------ */
/** Red medical cross on a white board facing (nu, nv). */
function crossSign(c: Ctx, cu: number, cv: number, nu: number, nv: number, y: number, r: number): void {
  const { f, s } = c;
  f.face(s, cu, cv, nu, nv, -r * 1.3, r * 1.3, y - r * 1.3, y + r * 1.3, c.wc(rgb('#fbfaf6')), 0, 0.004);
  const bat = c.lit > 0 ? c.e : s;
  const col = c.wc(rgb('#d8241f'));
  const glow = c.lit > 0 ? 0.65 : 0;
  f.face(bat, cu, cv, nu, nv, -r * 0.34, r * 0.34, y - r, y + r, col, glow, 0.0065);
  for (const k of [-1, 1]) f.face(bat, cu, cv, nu, nv, Math.min(k * r * 0.34, k * r), Math.max(k * r * 0.34, k * r), y - r * 0.34, y + r * 0.34, col, glow, 0.0065);
}

function buildSanatorium(lot: Lot): void {
  const c = ctx(lot, 173);
  const { f, s, g, m, hu, hv, wc } = c;
  const deck = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(rgb('#b7b4a8')), curb: wc(P.white) });
  const white = wc(rgb('#f3f1ea'));
  const post = wc(rgb('#d4d6d2'));
  const rail = wc(rgb('#d4572c'));
  const roof = wc(rgb('#b4b2aa'));
  const frames = wc(rgb('#2f5f5c'));
  const ochre = wc(rgb('#e0bd7a'));
  const ys = c.ys;

  const fh = 0.082 * ys;
  const floors = 6;
  const H = fh * floors;
  const u0 = -hu + 0.07, u1 = hu - 0.07;
  const v0 = -hv + 0.07;
  const depth = Math.max(0.2, hv * 0.36);
  const v1 = v0 + depth;
  const terW = (u1 - u0) * 0.2;
  const wu1 = u1 - terW;

  // the long thin patient wing: continuous strip windows facing the sun
  f.rbox(s, u0, v0, wu1, v1, deck, H, white, { top: roof });
  for (let k = 0; k < floors; k++) {
    const y = deck + k * fh;
    windowRow(c, u0, v0, wu1, v1, y + fh * 0.34, y + fh * 0.8, { key: 10 + k * 40, pitch: 0.075, wFrac: 0.86, sides: [0], day: rgb('#44586a'), frame: frames });
    windowRow(c, u0, v0, wu1, v1, y + fh * 0.36, y + fh * 0.74, { key: 12 + k * 40, pitch: 0.13, wFrac: 0.34, sides: [2, 3], day: rgb('#44586a') });
  }
  // the warm light ochre line round the sixth floor
  for (const side of sidesOf(u0, v0, wu1, v1)) {
    if (side.d === 1) continue;
    for (const [a, b] of [[0.04, 0.22], [0.84, 0.99]]) f.face(s, side.cu, side.cv, side.nu, side.nv, -side.w / 2, side.w / 2, deck + (floors - 1 + a) * fh, deck + (floors - 1 + b) * fh, ochre, 0, 0.0065);
  }
  parapet(f, u0, v0, wu1, v1, deck + H, 0.018, 0.012, white);

  // sun terraces: open floor slabs reaching forward from the end of the wing
  const tv1 = v1 + Math.min(0.14, depth * 0.55);
  for (let k = 0; k <= floors; k++) {
    const y = deck + Math.max(0.002, k * fh - 0.006);
    floodlight(f, c.lit > 0, 0.022, (bat) => f.rbox(bat, wu1 + 0.004, v0 + 0.03, u1, tv1, y, 0.016, white, { top: roof }));
    if (k > 0 && k < floors) {
      f.face(s, (wu1 + u1) / 2 + 0.002, tv1 - 0.004, 0, 1, -terW / 2 + 0.006, terW / 2 - 0.006, y + 0.024, y + 0.033, rail);
      f.face(s, u1 - 0.004, (v0 + tv1) / 2 + 0.015, 1, 0, -(tv1 - v0) / 2 + 0.022, (tv1 - v0) / 2 - 0.022, y + 0.024, y + 0.033, shade(rail, 0.94));
    }
  }
  for (const u of [wu1 + 0.025, u1 - 0.025]) {
    f.box(s, u, deck, tv1 - 0.025, 0.018, H - 0.002, 0.018, white);
    f.box(s, u, deck, v0 + 0.05, 0.018, H - 0.002, 0.018, white);
  }
  for (let k = 0; k < floors; k++) pane(c, (wu1 + u1) / 2, v0 + 0.03, 0, 1, -terW * 0.36, terW * 0.36, deck + k * fh + 0.016, deck + k * fh + fh * 0.8, 300 + k, 0.004, rgb('#44586a'));
  f.rbox(g, wu1 + 0.006, v0 + 0.03, u1 - 0.004, v0 + 0.044, deck + H + 0.02, 0.04, rgb('#a9c8d6'));

  // roof sun deck canopy
  const canU1 = u0 + (wu1 - u0) * 0.62;
  f.rbox(s, u0 + 0.03, v0 + 0.02, canU1, v1 - 0.05, deck + H + 0.058, 0.012, white);
  for (let i = 0; i <= 4; i++) f.box(s, u0 + 0.05 + (i / 4) * (canU1 - u0 - 0.07), deck + H, v0 + 0.05, 0.01, 0.058, 0.01, post);
  detail(f, () => {
    for (let i = 0; i < 6; i++) f.box(s, u0 + 0.08 + i * ((canU1 - u0 - 0.12) / 6), deck + H + 0.002, v1 - 0.034, 0.024, 0.014, 0.036, wc(P.woodLight));
    // railing round the roof sun deck
    f.box(s, (u0 + wu1) / 2, deck + H + 0.03, v1 - 0.006, wu1 - u0 - 0.02, 0.005, 0.005, rail);
    for (let i = 0; i <= 8; i++) f.box(s, u0 + 0.014 + (i / 8) * (wu1 - u0 - 0.028), deck + H + 0.018, v1 - 0.006, 0.004, 0.012, 0.004, rail);
  });

  // stair tower carrying the medical cross
  const stU = Math.min(0.11, (wu1 - u0) * 0.16);
  const su = u0 + (wu1 - u0) * 0.7;
  const stH = H + 0.17 * ys;
  const stV = v1 + 0.05;
  f.rbox(s, su - stU, v0 + depth * 0.3, su + stU, stV, deck, stH, white, { top: roof });
  for (let k = 1; k < floors; k++) pane(c, su, stV, 0, 1, -stU * 0.26, stU * 0.26, deck + k * fh + 0.012, deck + k * fh + fh * 0.9, 340 + k, 0.004, rgb('#44586a'));
  const signR = stU * 0.52;
  crossSign(c, su, stV, 0, 1, deck + H + 0.085 * ys, signR);
  crossSign(c, su + stU, (v0 + depth * 0.3 + stV) / 2, 1, 0, deck + H + 0.085 * ys, signR);
  parapet(f, su - stU, v0 + depth * 0.3, su + stU, stV, deck + stH, 0.014, 0.012, white);
  hvac(f, su, v0 + depth * 0.55, deck + stH, stU * 0.8, stU * 0.6, 0.03, wc(P.hvac));
  // chimney of the boiler house
  f.cyl(s, u0 + 0.05, deck + H, v0 + 0.05, 0.022, 0.17 * ys, white, 8, 0.018);

  // low wing running to the street, and the curved entrance canopy
  const lv1 = hv - 0.1;
  const lu1 = u0 + (u1 - u0) * 0.3;
  const lh = fh * 2.4;
  if (lv1 - v1 > 0.16) {
    f.rbox(s, u0, v1 + 0.012, lu1, lv1, deck, lh, white, { top: roof });
    for (let k = 0; k < 2; k++) windowRow(c, u0, v1 + 0.012, lu1, lv1, deck + k * fh * 1.1 + fh * 0.36, deck + k * fh * 1.1 + fh * 0.84, { key: 400 + k * 30, pitch: 0.08, wFrac: 0.8, sides: [0, 1, 3], day: rgb('#44586a') });
    parapet(f, u0, v1 + 0.012, lu1, lv1, deck + lh, 0.014, 0.012, white);
    // the red cross is repeated flat on this roof so it reads from above
    const mu = (u0 + lu1) / 2, mv = (v1 + 0.012 + lv1) / 2, r = Math.min(lu1 - u0, lv1 - v1) * 0.26;
    const col = wc(rgb('#d8241f'));
    f.flat(s, mu - r * 1.35, mv - r * 1.35, mu + r * 1.35, mv + r * 1.35, deck + lh + 0.003, wc(rgb('#fbfaf6')));
    floodlight(f, c.lit > 0, 0.115, (bat) => {
      f.flat(bat, mu - r * 0.34, mv - r, mu + r * 0.34, mv + r, deck + lh + 0.0055, col);
      f.flat(bat, mu - r, mv - r * 0.34, mu - r * 0.34, mv + r * 0.34, deck + lh + 0.0055, col);
      f.flat(bat, mu + r * 0.34, mv - r * 0.34, mu + r, mv + r * 0.34, deck + lh + 0.0055, col);
    });
  }
  const ev = stV + Math.min(0.11, hv * 0.2);
  const er = stU * 1.35;
  f.cyl(s, su, deck + fh * 0.9, ev - 0.02, er * 0.8, 0.016, white, 14);
  f.rbox(s, su - er * 0.7, stV, su + er * 0.7, ev - 0.02, deck + fh * 0.9 + 0.002, 0.016, white);
  for (const k of [-1, 1]) f.box(m, su + k * er * 0.55, deck, ev, 0.009, fh * 0.9, 0.009, IRON);
  pane(c, su, stV, 0, 1, -stU * 0.7, stU * 0.7, deck + 0.004, deck + fh * 0.8, 500, 0.0065, rgb('#6a8ea0'));
  lantern(c, su, deck + fh * 0.9 - 0.02, ev - 0.02, 0.014);

  // emergency lane from the canopy to the street, and a lawn for patients beside it
  for (const k of [-1, 1]) f.flat(s, su + k * 0.1 - 0.003, ev + 0.06, su + k * 0.1 + 0.003, hv - 0.025, deck + 0.0015, ROAD_YELLOW);
  const gu0 = su + 0.14, gu1 = u1 - 0.005, gv0 = tv1 + 0.03, gv1 = hv - 0.1;
  if (gu1 - gu0 > 0.1 && gv1 - gv0 > 0.1) {
    f.flat(s, gu0, gv0, gu1, gv1, deck + 0.0015, wc(P.lawn));
    if (!c.boarded) for (const k of [0.3, 0.7]) bench(f, gu0 + 0.035, gv0 + (gv1 - gv0) * k, false, deck + 0.0015);
  }
  if (!c.boarded) {
    detail(f, () => {
      for (const k of [-1, 1]) f.cyl(s, su + k * 0.125, deck, hv - 0.032, 0.006, 0.026, IRON, 5);
      // red-cross board at the street
      const bu = su - 0.17, bv = hv - 0.045;
      for (const du of [-0.02, 0.02]) f.box(s, bu + du, deck, bv, 0.006, 0.022, 0.006, IRON);
      f.box(s, bu, deck + 0.022, bv, 0.052, 0.04, 0.008, white);
      crossSign(c, bu, bv + 0.004, 0, 1, deck + 0.042, 0.013);
    });
  }

  // ambulance and the pine wood
  detail(f, () => {
    const au = Math.min(u1 - 0.1, su + 0.02), av = hv - 0.075;
    f.box(s, au, deck + 0.012, av, 0.11, 0.042, 0.055, white);
    f.box(s, au + 0.062, deck + 0.012, av, 0.014, 0.028, 0.05, white);
    f.face(s, au, av + 0.0275, 0, 1, -0.05, 0.05, deck + 0.028, deck + 0.036, wc(rgb('#d8241f')), 0, 0.003);
    for (const du of [-0.034, 0.04]) f.box(s, au + du, deck, av, 0.024, 0.02, 0.064, IRON);
    f.tree(u1 - 0.06, hv * 0.2, 0.34, lot.r(564), true);
    f.tree(u1 - 0.07, hv - 0.2, 0.28, lot.r(565), true);
  });
  const spare = hv - 0.1 - (tv1 + 0.1);
  if (spare > 0.25) {
    for (let i = 0; i < Math.min(5, Math.floor(hu / 0.22)); i++) f.tree(u1 - 0.12 - i * 0.2, tv1 + 0.1 + spare * (i % 2 ? 0.75 : 0.35), 0.45, lot.r(566 + (i % 3)), true);
  }
  lampPost(f, -hu + 0.06, hv - 0.05, deck, 0.09, c.lit > 0);
  flagPole(f, hu - 0.09, hv - 0.05, deck, 0.18, lot.civCol);
}

/* ------------------------------------------------------------------------------------------ */
/* Cushion-skinned stadium (Allianz Arena, Munich)                                             */
/* ------------------------------------------------------------------------------------------ */
function buildCushionStadium(lot: Lot): void {
  const c = ctx(lot, 179);
  const { f, s, g, m, hu, hv, wc } = c;
  const deck = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(rgb('#a7a9a6')), curb: wc(P.limestone[1]), h: 0.012 });
  const Ru = hu - 0.07, Rv = hv - 0.1;
  const k = Math.min(1.8, Math.min(hu, hv));
  const H = 0.4 * k;
  const N = k > 1.3 ? 52 : 40;
  const white = wc(rgb('#eef0f2'));
  const pale = wc(rgb('#d3d9e0'));
  const seats = wc(rgb('#b53a32'));

  const ring = (a: number, kk: number, y: number): V3 => {
    const ca = Math.cos(a), sa = Math.sin(a);
    return [Math.sign(ca) * Math.pow(Math.abs(ca), 0.7) * Ru * kk, y, Math.sign(sa) * Math.pow(Math.abs(sa), 0.7) * Rv * kk];
  };
  /** [height fraction, plan scale]: tucked-in foot, swelling middle, rounded shoulder. */
  const prof: [number, number][] = [[0, 0.86], [0.16, 0.935], [0.34, 0.985], [0.52, 1], [0.7, 0.985], [0.86, 0.945], [1, 0.88]];
  const rows = prof.length - 1;
  const base = deck + 0.045 * k;
  const at = (row: number, j: number, bulge = 0): V3 => {
    const a = ((j + (row % 2) * 0.5) / N) * Math.PI * 2;
    return ring(a, prof[row][1] + bulge, base + prof[row][0] * (H - 0.045 * k));
  };

  // dark concourse under the skin, with the gates
  for (let j = 0; j < N; j++) {
    const a0 = (j / N) * Math.PI * 2, a1 = ((j + 1) / N) * Math.PI * 2;
    const mid = ring((a0 + a1) / 2, 1, 0);
    const out: V3 = [mid[0], 0, mid[2]];
    const gate = j % 5 === 0;
    const q: [V3, V3, V3, V3] = [ring(a0, 0.86, deck), ring(a1, 0.86, deck), ring(a1, 0.86, base), ring(a0, 0.86, base)];
    if (gate && c.lit > 0) quadN(c, c.e, ...q, out, rgb('#ffe2ae'), 0.45);
    else quadN(c, s, ...q, out, gate ? wc(rgb('#5a6068')) : wc(rgb('#3f444b')));
  }

  // diamond cushions: each swells out to its centre
  const cushion = (pts: V3[], row: number, j: number): void => {
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const cz = pts.reduce((a, p) => a + p[2], 0) / pts.length;
    const len = Math.hypot(cx, cz) || 1;
    const centre: V3 = [cx + (cx / len) * 0.016, cy, cz + (cz / len) * 0.016];
    // every cushion is back-lit, steadily and softly so the bowl does not bloom; the lower rows are the club-red
    // band. Pure red, not red mixed into white: a mix reads pink in daylight.
    const red = row <= 3;
    const skin = red ? wc(rgb(row === 2 ? '#bd0f1b' : '#a80c17')) : row % 2 ? pale : white;
    // 3 + x is a steady glow in the surface's own colour (materials3d), so the band is red after dark, not orange.
    floodlight(f, c.lit > 0, (red ? 3.6 : 0.062) + (j % 2) * 0.01, (bat) => {
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        triN(c, bat, a, b, centre, [cx, (cy - base - H * 0.45) * 1.6, cz], skin);
      }
    });
  };
  for (let row = 1; row < rows; row++) {
    const shift = row % 2;
    for (let j = 0; j < N; j++) {
      // rows above and below are offset half a step
      cushion([at(row, j), at(row - 1, j + shift), at(row, j + 1), at(row + 1, j + shift)], row, j);
    }
  }
  for (let j = 0; j < N; j++) {
    triN(c, s, at(0, j), at(0, j + 1), at(1, j), [at(0, j)[0], -0.1, at(0, j)[2]], pale);
    const top = at(rows, j);
    const o = rows % 2 ? 0 : 1;
    triN(c, s, at(rows, j), at(rows, j + 1), at(rows - 1, j + 1 - o), [top[0], 0.4, top[2]], pale);
    detail(f, () => {
      for (let row = 0; row < rows; row++) {
        const a = at(row, j);
        // seam normal from the wall profile, so the seams ride above both neighbouring cushions
        const len = Math.hypot(a[0], a[2]) || 1;
        const rise = (prof[row + 1][0] - prof[row][0]) * (H - 0.045 * k);
        const lean = (prof[row + 1][1] - prof[row][1]) * len;
        const l = Math.hypot(rise, lean) || 1;
        const out: V3 = [((a[0] / len) * rise) / l, -lean / l, ((a[2] / len) * rise) / l];
        for (const next of [at(row + 1, j - (row % 2 ? 0 : 1)), at(row + 1, j + (row % 2))]) raisedRib(c, m, a, next, out, wc(rgb('#9aa3ad')));
      }
    });
  }

  // translucent roof ring falling in towards the pitch, then the red stands
  const edge = (j: number): V3 => at(rows, j);
  const lip = (j: number): V3 => ring((j / N) * Math.PI * 2, 0.63, base + (H - 0.045 * k) * 0.9);
  for (let j = 0; j < N; j++) {
    const a0 = (j / N) * Math.PI * 2, a1 = ((j + 1) / N) * Math.PI * 2;
    floodlight(f, c.lit > 0, j % 2 ? 0.04 : 0.065, (bat) => quadN(c, bat, edge(j), edge(j + 1), lip(j + 1), lip(j), [0, 1, 0], j % 2 ? wc(rgb('#e4e8ec')) : wc(rgb('#bccbd6'))), j % 2 ? s : g);
    const lo0 = ring(a0, 0.46, deck + 0.02), lo1 = ring(a1, 0.46, deck + 0.02);
    const mid = ring((a0 + a1) / 2, 1, 0);
    const midY = deck + H * 0.34;
    const m0 = ring(a0, 0.6, midY), m1 = ring(a1, 0.6, midY);
    const hi0 = ring(a0, 0.76, base + H * 0.62), hi1 = ring(a1, 0.76, base + H * 0.62);
    const inward: V3 = [-mid[0], 1.2, -mid[2]];
    floodlight(f, c.lit > 0, 0.06, (bat) => {
      quadN(c, bat, lo0, lo1, m1, m0, inward, j % 7 === 0 ? wc(rgb('#b9bcbf')) : seats);
      quadN(c, bat, m0, m1, hi1, hi0, inward, j % 7 === 3 ? wc(rgb('#b9bcbf')) : shade(seats, 0.86));
    });
    floodlight(f, c.lit > 0, 0.1, (bat) => triN(c, bat, [0, deck + 0.011, 0], ring(a0, 0.46, deck + 0.011), ring(a1, 0.46, deck + 0.011), [0, 1, 0], wc(rgb('#3f8f3a'))));
    quadN(c, s, ring(a0, 0.46, deck), ring(a1, 0.46, deck), lo1, lo0, [-mid[0], 0, -mid[2]], wc(P.white));
    if (j % 4 === 1) lantern(c, lip(j)[0], lip(j)[1] - 0.024, lip(j)[2], 0.018);
  }

  // pitch markings
  const pu = Ru * 0.33, pv = Rv * 0.31;
  const lw = 0.007;
  floodlight(f, c.lit > 0, 0.115, (bat) => {
    for (let i = 0; i < 8; i += 2) f.flat(bat, -pu + (i / 8) * pu * 2, -pv, -pu + ((i + 1) / 8) * pu * 2, pv, deck + 0.0145, wc(rgb('#56a846')));
  });
  const line = (a0: number, b0: number, a1: number, b1: number): void => floodlight(f, c.lit > 0, 0.115, (bat) => f.flat(bat, a0, b0, a1, b1, deck + 0.017, wc(P.white)));
  line(-pu, pv - lw, pu, pv);
  line(-pu, -pv, pu, -pv + lw);
  line(-pu, -pv + lw, -pu + lw, pv - lw);
  line(pu - lw, -pv + lw, pu, pv - lw);
  line(-lw / 2, -pv + lw, lw / 2, pv - lw);
  detail(f, () => {
    for (const su of [-1, 1]) {
      const u = su * (pu - 0.012);
      for (const dv of [-0.035, 0.035]) f.box(m, u, deck + 0.017, dv * k, 0.006, 0.034, 0.006, wc(P.white));
      f.box(m, u, deck + 0.051, 0, 0.0072, 0.006, 0.07 * k + 0.008, wc(P.white));
    }
    const n = Math.min(14, Math.round((hu * 2) / 0.16));
    for (let i = 0; i < n; i++) f.box(s, -hu + 0.1 + (i / Math.max(1, n - 1)) * (hu * 2 - 0.2), deck, hv - 0.045, 0.012, 0.026, 0.012, wc(rgb('#6a6e72')));
  });
  for (const su of [-1, 1]) {
    flagPole(f, su * (hu - 0.1), hv - 0.07, deck, 0.2, lot.civCol);
    lampPost(f, su * (hu - 0.1), -hv + 0.08, deck, 0.11, c.lit > 0);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Domed round library (Radcliffe Camera, Oxford)                                              */
/* ------------------------------------------------------------------------------------------ */
function buildRoundCamera(lot: Lot): void {
  const c = ctx(lot, 181);
  const { f, s, m, hu, hv, wc } = c;
  const deck = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(rgb('#b9ad94')), curb: wc(P.limestone[3]) });
  const R = Math.min(1.3, Math.min(hu, hv) - 0.12);
  const k = R / 0.38;
  const ky = Math.min(1.9, 0.4 + 0.6 * k);
  const stone = wc(rgb('#d9bd84'));
  const pale = wc(rgb('#e8d3a0'));
  const rough = wc(rgb('#c2a46e'));
  const lead = wc(rgb('#8b949c'));
  const dark = wc(rgb('#4a3a2a'));

  f.cyl(s, 0, deck, 0, R + 0.085, 0.006, wc(P.lawn), 32);

  // rusticated ground storey with arches and pedimented bays
  const seg = 16;
  const gH = 0.17 * ky;
  const base = deck + 0.006;
  floodlight(f, c.lit > 0, 0.042, (bat) => f.cyl(bat, 0, base, 0, R, gH, rough, seg, R, pale));
  for (let i = 0; i < seg; i++) {
    const fc = drumFacet(0, 0, R, seg, i);
    if (i % 2 === 0) archPane(c, fc.cu, fc.cv, fc.nu, fc.nv, 0, fc.w * 0.27, base + 0.002, base + gH * 0.76, 10 + i, 0.004, dark);
    else archFace(f, s, fc.cu, fc.cv, fc.nu, fc.nv, 0, fc.w * 0.2, base + gH * 0.22, base + gH * 0.68, shade(rough, 0.7), 0, 0.004);
    detail(f, () => {
      // deep joints of the rustication, either side of the arch
      for (let j = 1; j < 5; j++) {
        const y = base + (j / 5.4) * gH;
        for (const sg of [-1, 1]) f.face(s, fc.cu, fc.cv, fc.nu, fc.nv, Math.min(sg * fc.w * 0.3, sg * fc.w * 0.47), Math.max(sg * fc.w * 0.3, sg * fc.w * 0.47), y, y + 0.005, shade(rough, 0.72), 0, 0.003);
      }
    });
    if (i % 2 === 0) {
      const y = base + gH * 0.82;
      const p = (t: number, yy: number): V3 => wp(fc.cu, fc.cv, fc.nu, fc.nv, t, yy, 0.0065);
      triN(c, s, p(-fc.w * 0.42, y), p(fc.w * 0.42, y), p(0, y + gH * 0.17), [fc.nu, 0, fc.nv], pale);
    }
  }
  floodlight(f, c.lit > 0, 0.085, (bat) => f.cyl(bat, 0, base + gH, 0, R + 0.016, 0.022, pale, seg));

  // main stage: paired giant columns round alternating windows and niches
  const mH = 0.22 * ky;
  const my = base + gH + 0.022;
  const mr = R * 0.9;
  floodlight(f, c.lit > 0, 0.05, (bat) => f.cyl(bat, 0, my, 0, mr, mH, stone, seg, mr, pale));
  const cr = 0.012 * k;
  for (let i = 0; i < seg; i++) {
    const fc = drumFacet(0, 0, mr, seg, i);
    if (i % 2 === 0) {
      pane(c, fc.cu, fc.cv, fc.nu, fc.nv, -fc.w * 0.22, fc.w * 0.22, my + mH * 0.16, my + mH * 0.52, 40 + i);
      archPane(c, fc.cu, fc.cv, fc.nu, fc.nv, 0, fc.w * 0.18, my + mH * 0.62, my + mH * 0.88, 60 + i);
      detail(f, () => {
        f.face(s, fc.cu, fc.cv, fc.nu, fc.nv, -fc.w * 0.28, fc.w * 0.28, my + mH * 0.52, my + mH * 0.57, pale, 0, 0.0065);
        f.face(s, fc.cu, fc.cv, fc.nu, fc.nv, -0.002, 0.002, my + mH * 0.16, my + mH * 0.52, pale, 0, 0.0065);
      });
    } else {
      archFace(f, s, fc.cu, fc.cv, fc.nu, fc.nv, 0, fc.w * 0.17, my + mH * 0.22, my + mH * 0.62, shade(stone, 0.76), 0, 0.004);
    }
    const a = (i / seg) * Math.PI * 2;
    for (const da of [-0.055, 0.055]) {
      const u = Math.cos(a + da) * (mr + cr * 0.7), v = Math.sin(a + da) * (mr + cr * 0.7);
      floodlight(f, c.lit > 0, 0.085, (bat) => f.cyl(bat, u, my, v, cr, mH - 0.018, pale, 6));
      detail(f, () => f.box(s, u, my + mH - 0.018, v, cr * 2.4, 0.016, cr * 2.4, shade(pale, 1.05)));
    }
  }
  const cy = my + mH;
  f.cyl(s, 0, cy - 0.002, 0, mr + cr * 1.9, 0.014 * ky, stone, seg);
  floodlight(f, c.lit > 0, 0.095, (bat) => f.cyl(bat, 0, cy - 0.002 + 0.014 * ky, 0, mr + cr * 2.6, 0.016, pale, seg));
  // balustrade with urns
  const by = cy + 0.014 + 0.014 * ky;
  f.cyl(s, 0, by + 0.028, 0, mr + 0.006, 0.008, pale, seg, mr + 0.006, rough);
  detail(f, () => {
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      f.box(s, Math.cos(a) * (mr - 0.006), by, Math.sin(a) * (mr - 0.006), 0.011, 0.028, 0.011, stone);
      if (i % 2 === 1) f.cyl(s, Math.cos(a) * (mr - 0.006), by + 0.036, Math.sin(a) * (mr - 0.006), 0.006 * k, 0.026 * ky, pale, 5, 0.01 * k);
    }
  });

  // set-back drum, ribbed lead dome and stone lantern
  const dr = R * 0.66;
  const dH = 0.1 * ky;
  floodlight(f, c.lit > 0, 0.055, (bat) => f.cyl(bat, 0, by, 0, dr, dH, stone, seg, dr, lead));
  for (let i = 0; i < seg; i++) {
    const fc = drumFacet(0, 0, dr, seg, i);
    archPane(c, fc.cu, fc.cv, fc.nu, fc.nv, 0, fc.w * 0.24, by + dH * 0.2, by + dH * 0.82, 80 + i);
    const a = (i / seg) * Math.PI * 2;
    // scrolled buttresses
    f.box(s, Math.cos(a) * (dr + 0.016 * k), by, Math.sin(a) * (dr + 0.016 * k), 0.018 * k, dH * 0.7, 0.018 * k, pale);
  }
  const domeY = by + dH + 0.016;
  f.cyl(s, 0, by + dH, 0, dr * 1.06, 0.016, pale, seg);
  const domeR = dr * 0.98;
  const domeH = 1.0;
  floodlight(f, c.lit > 0, 0.035, (bat) => f.dome(bat, 0, domeY, 0, domeR, lead, seg, 6, domeH));
  detail(f, () => {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const p = (j: number): V3 => {
        const q = (j / 6) * Math.PI * 0.5;
        return [Math.cos(a) * Math.cos(q) * domeR, domeY + Math.sin(q) * domeR * domeH, Math.sin(a) * Math.cos(q) * domeR];
      };
      for (let j = 0; j < 5; j++) strut(c, s, p(j), p(j + 1), 0.009 * k, unitNormal(p(j), p(j + 1), [p(j)[0] - Math.sin(a), p(j)[1], p(j)[2] + Math.cos(a)], [Math.cos(a), 0.6, Math.sin(a)]), wc(rgb('#b2bac1')), 0.005);
    }
  });
  const ly = domeY + domeR * domeH - 0.016;
  f.cyl(s, 0, ly, 0, dr * 0.26, 0.022, pale, 8);
  floodlight(f, c.lit > 0, 0.09, (bat) => f.cyl(bat, 0, ly + 0.022, 0, dr * 0.19, 0.07 * ky, stone, 8));
  for (let i = 0; i < 8; i++) {
    const fc = drumFacet(0, 0, dr * 0.19, 8, i);
    pane(c, fc.cu, fc.cv, fc.nu, fc.nv, -fc.w * 0.26, fc.w * 0.26, ly + 0.034, ly + 0.012 + 0.07 * ky, 120 + i);
  }
  f.cyl(s, 0, ly + 0.022 + 0.07 * ky, 0, dr * 0.24, 0.012, pale, 8);
  f.dome(s, 0, ly + 0.034 + 0.07 * ky, 0, dr * 0.17, lead, 8, 3, 1.2);
  f.cyl(m, 0, ly + 0.034 + 0.07 * ky + dr * 0.19, 0, 0.005, 0.07, wc(P.gold), 4);

  // railings and lamps round the lawn
  detail(f, () => {
    const posts = Math.min(60, Math.round(R * 90));
    for (let i = 0; i < posts; i++) {
      const a = ((i + 0.5) / posts) * Math.PI * 2;
      if (Math.sin(a) > 0.97) continue;
      f.box(m, Math.cos(a) * (R + 0.07), deck + 0.006, Math.sin(a) * (R + 0.07), 0.005, 0.028, 0.005, IRON);
    }
    bench(f, -hu + 0.09, hv - 0.04, true, deck);
  });
  for (const su of [-1, 1]) lampPost(f, su * 0.09, hv - 0.04, deck, 0.085, c.lit > 0);

  // college ranges on lots with room to spare
  const spare = hu - R - 0.12;
  if (spare > 0.2) {
    const w = Math.min(0.34, spare - 0.04);
    for (const side of [-1, 1]) {
      const a = side > 0 ? hu - 0.06 - w : -hu + 0.06, b = a + w;
      const v0 = -hv + 0.08, v1 = hv - 0.12;
      const h = 0.2 * c.ys;
      f.rbox(s, a, v0, b, v1, deck, h, stone, { top: lead });
      windowRow(c, a, v0, b, v1, deck + h * 0.14, deck + h * 0.42, { key: 200 + side * 9, pitch: 0.12, wFrac: 0.46, arched: true, maxBays: 8 });
      windowRow(c, a, v0, b, v1, deck + h * 0.56, deck + h * 0.84, { key: 300 + side * 9, pitch: 0.12, wFrac: 0.4, frame: pale, maxBays: 8 });
      cornice(f, a, v0, b, v1, deck + h - 0.012, pale, 0.016, 0.024);
      f.gable(s, (a + b) / 2, deck + h + 0.012, (v0 + v1) / 2, w - 0.02, v1 - v0 - 0.02, w * 0.34, wc(P.slate), false, 0.008);
    }
  }
  const backRoom = hv - R - 0.12;
  if (spare <= 0.2 && backRoom > 0.2) {
    for (const su of [-1, 1]) {
      f.tree(su * (hu - 0.12), -hv + 0.14, 0.45, lot.r(su > 0 ? 567 : 568));
      f.tree(su * (hu - 0.12), hv - 0.18, 0.4, lot.r(su > 0 ? 569 : 559));
    }
  } else {
    detail(f, () => {
      f.tree(-hu + 0.07, -hv + 0.07, 0.22, lot.r(567));
      f.tree(hu - 0.07, -hv + 0.07, 0.22, lot.r(568));
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
export const CIVIC_DESIGNS: RealWorldDesign[] = [
  { id: 'sail_opera_house', structure: 'opera_house', label: 'Sail-roofed opera house', inspiredBy: 'Sydney Opera House, Sydney', minEra: 4, minArea: 4, build: buildSailOpera },
  { id: 'iron_lattice_tower', structure: 'observation_tower', label: 'Iron lattice lookout tower', inspiredBy: 'Eiffel Tower, Paris', minEra: 3, maxArea: 1, build: buildIronTower },
  { id: 'broken_stone_arena', structure: 'amphitheater', label: 'Great stone arena', inspiredBy: 'Colosseum, Rome', minEra: 1, maxEra: 3, build: buildStoneArena },
  { id: 'many_spired_basilica', structure: 'cathedral', label: 'Many-spired basilica', inspiredBy: 'Sagrada Familia, Barcelona', minEra: 3, minArea: 4, maxArea: 4, build: buildSpiredBasilica },
  { id: 'glass_pyramid_museum', structure: 'museum', label: 'Palace museum with glass pyramid', inspiredBy: 'Louvre Museum, Paris', minEra: 4, minArea: 4, maxArea: 4, build: buildPyramidMuseum },
  { id: 'drum_rotunda_library', structure: 'library', label: 'Round-hall public library', inspiredBy: 'Stockholm Public Library, Stockholm', minEra: 3, build: buildDrumLibrary },
  { id: 'crown_tower_city_hall', structure: 'town_hall', label: 'Brick city hall with crowned tower', inspiredBy: 'Stockholm City Hall, Stockholm', minEra: 3, maxArea: 1, build: buildCrownTowerHall },
  { id: 'marble_temple_court', structure: 'courthouse', label: 'Marble temple courthouse', inspiredBy: 'Supreme Court Building, Washington', minEra: 3, build: buildMarbleCourt },
  { id: 'watch_tower_fire_house', structure: 'fire_station', label: 'Red-brick fire house with watch tower', inspiredBy: 'Victorian fire stations, London', minEra: 3, build: buildBrickFireHouse },
  { id: 'baronial_police_office', structure: 'police_station', label: 'Turreted sandstone police station', inspiredBy: 'Former Abbeyhill Police Station, Edinburgh', minEra: 3, build: buildBaronialPolice },
  { id: 'sun_terrace_hospital', structure: 'hospital', label: 'White sun-terrace hospital', inspiredBy: 'Paimio Sanatorium, Paimio', minEra: 4, build: buildSanatorium },
  { id: 'cushion_skin_stadium', structure: 'stadium', label: 'Cushion-walled football stadium', inspiredBy: 'Allianz Arena, Munich', minEra: 4, minArea: 4, build: buildCushionStadium },
  { id: 'domed_round_library', structure: 'university', label: 'Domed round college library', inspiredBy: 'Radcliffe Camera, Oxford', minEra: 3, build: buildRoundCamera },
];
