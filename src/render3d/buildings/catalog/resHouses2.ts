/**
 * 40 detached houses ('house'), second wave. Registered via this file's RES_HOUSES2_CATALOG array.
 *
 * 10 Age I vernaculars (Africa, the Pacific, the Andes, the Himalaya, Central Asia, the Carpathians), 16 Age II period
 * houses (Balkan, Baltic, Appalachian, Australian, Southern African, Asian and South American) and 14 Age III prefab,
 * earth-sheltered and modernist houses. House dimensions scale with `m` (capped at 0.62) so a 2x2 lot keeps the same
 * house in a bigger garden.
 *
 * Invariants (see tools/catalog700/BRIEF2.md): merged vertex-colour batches only; every vertex inside the lot; zero
 * emissive when unpowered or boarded; day glass via dayGlassTint; >= 0.004 offsets for doors / trim proud of walls;
 * random salts 5000-5099 (design n uses 5000 + n).
 */
import { mix, rgb, shade, type RGB, type V3 } from '../../geoKit.ts';
import { car, detail, fence, hash01, lawn, pad, pitchedRoof, weatherCol, type Lot } from '../kit.ts';
import { cropBed, flowerPatch, groundPath, groundRect, shrub, stepStones } from '../homeVariants.ts';
import { WARM_LIT, dayGlassTint, emitStrut } from '../world/shared.ts';
import { stratifiedPick } from '../spatialVariety.ts';
import type { ResidentialExpansionEntry } from '../residentialExpansion.ts';
import { doorTrimAt, dressed, winTrim } from './resTrim.ts';

type F = Lot['f'];

interface C {
  lot: Lot;
  f: F;
  hu: number;
  hv: number;
  /** House scale: min(hu, 0.62). */
  m: number;
  /** v shift that pushes the house back on big lots (0 on 1x1). */
  vs: number;
  big: boolean;
  boarded: boolean;
  lit: number;
  seed: number;
  /** Weathered colour from a hex string. */
  k: (hex: string) => RGB;
  pk: <T>(arr: readonly T[], q: number) => T;
}

const Y0 = 0.008;
const TAU = Math.PI * 2;
const WINDAY = rgb('#566f82');
const GLOW = rgb('#ffd480');
const LEAF = rgb('#57903c');

function mk(lot: Lot, n: number): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const salt = 5000 + n;
  const m = Math.min(lot.hu, lot.hv, 0.62);
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    m,
    vs: -(lot.hv - m) * 0.5,
    big: lot.hu > 0.75,
    boarded,
    lit: boarded ? 0 : lot.lit,
    seed: lot.tx * 59 + lot.ty * 43 + n,
    k: (hex: string) => weatherCol(lot, rgb(hex)),
    pk: <T>(arr: readonly T[], q: number): T => stratifiedPick(arr, lot.tx + q * 5, lot.ty + q * 3, salt),
  };
}

function ground(c: C, col: RGB): void {
  lawn(c.f, -c.hu + 0.02, -c.hv + 0.02, c.hu - 0.02, c.hv - 0.02, col, 0);
}

/** Steady warm lantern (2.85 band); a dull grey housing when unpowered. */
function lantern(c: C, u: number, v: number, y: number): void {
  if (c.lit > 0) c.f.box(c.f.b.e, u, y, v, 0.018, 0.02, 0.018, GLOW, { e: 2.85 });
  else c.f.box(c.f.b.s, u, y, v, 0.018, 0.02, 0.018, rgb('#4d535c'));
}

/** Residential window glow value for one pane (0 when unpowered). */
function glow(c: C, a: number, b: number): number {
  return c.lit > 0 ? 0.42 + 0.36 * hash01(a * 31 + c.seed, b * 53, 5099) : 0;
}

/** Window centred at (cu, cv) on a wall with outward normal (nu, nv); optional frame plate behind the glass. */
function win(c: C, cu: number, cv: number, nu: number, nv: number, hw: number, y0: number, y1: number, frame: RGB | null = null): void {
  const f = c.f;
  if (frame) f.face(f.b.s, cu, cv, nu, nv, -hw - 0.007, hw + 0.007, y0 - 0.007, y1 + 0.009, frame, 0, 0.0025);
  const e = glow(c, cu * 17 + cv * 7 + nu, y0 + nv);
  f.face(f.b.g, cu, cv, nu, nv, -hw, hw, y0, y1, dayGlassTint(WINDAY, WARM_LIT, c.lit > 0, 0.15), e, 0.005);
  winTrim(f, cu, cv, nu, nv, -hw, hw, y0, y1, 0.005, { trim: frame ?? undefined, noJambs: !!frame });
}

/**
 * Homely opening (window, doorway, screen): warm dark timber by day, lit at night in the upper residential band
 * (above 0.78, which the late-night switch-off schedule mostly leaves on). Solid and unlit on unpowered lots.
 */
function hearth(c: C, cu: number, cv: number, nu: number, nv: number, hw: number, y0: number, y1: number, frame: RGB | null = null): void {
  const f = c.f, day = c.k('#6e5340');
  if (frame) f.face(f.b.s, cu, cv, nu, nv, -hw - 0.007, hw + 0.007, y0 - 0.007, y1 + 0.009, frame, 0, 0.0025);
  if (c.lit > 0) f.face(f.b.e, cu, cv, nu, nv, -hw, hw, y0, y1, mix(day, WARM_LIT, 0.16), 0.82 + 0.05 * hash01(cu * 31 + cv * 13 + c.seed, y0 * 53, 5098), 0.005);
  else f.face(f.b.s, cu, cv, nu, nv, -hw, hw, y0, y1, day, 0, 0.005);
  if (hw < 0.06) winTrim(f, cu, cv, nu, nv, -hw, hw, y0, y1, 0.005, { trim: frame ?? undefined, noJambs: !!frame, bar: null });
}

/** A row of `n` windows across the +v wall between u0 and u1. */
function winRow(c: C, u0: number, u1: number, v: number, n: number, hw: number, y0: number, y1: number, frame: RGB | null = null): void {
  for (let i = 0; i < n; i++) win(c, u0 + ((u1 - u0) * (i + 0.5)) / n, v, 0, 1, hw, y0, y1, frame);
}

/** A row of `n` windows along the +u wall between v0 and v1. */
function winSide(c: C, u: number, v0: number, v1: number, n: number, hw: number, y0: number, y1: number, frame: RGB | null = null): void {
  for (let i = 0; i < n; i++) win(c, u, v0 + ((v1 - v0) * (i + 0.5)) / n, 1, 0, hw, y0, y1, frame);
}

/** Front door proud of the +v wall at v = vEdge. */
function door(c: C, u: number, vEdge: number, y: number, w: number, h: number, col: RGB): void {
  c.f.rbox(c.f.b.s, u - w / 2, vEdge + 0.006, u + w / 2, vEdge + 0.014, y, h, col);
  doorTrimAt(c.f, u, vEdge, 0, 1, y, w, h, col, 0.014);
}

/** Row of slim posts along u at v. */
function posts(f: F, u0: number, u1: number, v: number, y: number, h: number, n: number, col: RGB, w = 0.012): void {
  for (let i = 0; i < n; i++) f.box(f.b.s, n === 1 ? (u0 + u1) / 2 : u0 + ((u1 - u0) * i) / (n - 1), y, v, w, h, w, col);
}

/**
 * Surface of revolution from a profile of [radius, height] points (bottom to top). With the default phase the facet
 * centres sit at angle i * 2PI / seg, so i = seg / 4 faces +v. `col` may vary per band and facet (painted walls).
 */
function lathe(f: F, uc: number, vc: number, prof: readonly (readonly [number, number])[], seg: number, col: RGB | ((band: number, i: number) => RGB), ky = 1): void {
  const s = f.b.s;
  const off = -Math.PI / seg;
  for (let b = 0; b < prof.length - 1; b++) {
    const [r0, y0] = prof[b], [r1, y1] = prof[b + 1];
    for (let i = 0; i < seg; i++) {
      const a0 = off + (i / seg) * TAU, a1 = off + ((i + 1) / seg) * TAU;
      const p = (a: number, r: number, y: number): V3 => [uc + Math.cos(a) * r, y, vc + Math.sin(a) * r * ky];
      const cl = typeof col === 'function' ? col(b, i) : col;
      if (r1 < 1e-4) f.tri(s, p(a1, r0, y0), p(a0, r0, y0), [uc, y1, vc], cl);
      else if (r0 < 1e-4) f.tri(s, [uc, y0, vc], p(a1, r1, y1), p(a0, r1, y1), cl);
      else f.quad(s, p(a1, r0, y0), p(a0, r0, y0), p(a0, r1, y1), p(a1, r1, y1), cl);
    }
  }
}

/** Window on facet `i` of a prism of circumradius r (matches `lathe` phase). */
function facetWin(c: C, uc: number, vc: number, r: number, seg: number, i: number, frac: number, y0: number, y1: number, frame: RGB | null = null): void {
  const a = (i / seg) * TAU, d = r * Math.cos(Math.PI / seg);
  win(c, uc + Math.cos(a) * d, vc + Math.sin(a) * d, Math.cos(a), Math.sin(a), r * Math.sin(Math.PI / seg) * frac, y0, y1, frame);
}

/** Box with battered (inward sloping) walls; returns the top rectangle inset. */
function frustum(f: F, u0: number, v0: number, u1: number, v1: number, y: number, h: number, ins: number, col: RGB, top?: RGB): void {
  const s = f.b.s, y1 = y + h;
  const a0 = u0 + ins, a1 = u1 - ins, b0 = v0 + ins, b1 = v1 - ins;
  f.quad(s, [u0, y, v1], [u1, y, v1], [a1, y1, b1], [a0, y1, b1], col);
  f.quad(s, [u1, y, v0], [u0, y, v0], [a0, y1, b0], [a1, y1, b0], shade(col, 0.9));
  f.quad(s, [u1, y, v1], [u1, y, v0], [a1, y1, b0], [a1, y1, b1], shade(col, 0.95));
  f.quad(s, [u0, y, v0], [u0, y, v1], [a0, y1, b1], [a0, y1, b0], shade(col, 0.92));
  if (top) f.quad(s, [a0, y1, b1], [a1, y1, b1], [a1, y1, b0], [a0, y1, b0], top);
}

/** Box with four independent roof-corner heights (shed roofs): order (u0,v0), (u1,v0), (u1,v1), (u0,v1). */
function wedge(f: F, u0: number, v0: number, u1: number, v1: number, y: number, h: readonly [number, number, number, number], wall: RGB, roof: RGB): void {
  const s = f.b.s;
  const [h00, h10, h11, h01] = h;
  f.quad(s, [u0, y, v1], [u1, y, v1], [u1, h11, v1], [u0, h01, v1], wall);
  f.quad(s, [u1, y, v0], [u0, y, v0], [u0, h00, v0], [u1, h10, v0], shade(wall, 0.85));
  f.quad(s, [u1, y, v1], [u1, y, v0], [u1, h10, v0], [u1, h11, v1], shade(wall, 0.93));
  f.quad(s, [u0, y, v0], [u0, y, v1], [u0, h01, v1], [u0, h00, v0], shade(wall, 0.9));
  f.quad(s, [u0, h01, v1], [u1, h11, v1], [u1, h10, v0], [u0, h00, v0], roof);
}

/** Flat polygon facing +v (curved gables, pediments). `pts` run from bottom right, over the top, to bottom left. */
function fan(f: F, pts: readonly (readonly [number, number])[], v: number, col: RGB): void {
  const cu = (pts[0][0] + pts[pts.length - 1][0]) / 2, cy = (pts[0][1] + pts[pts.length - 1][1]) / 2;
  for (let i = 0; i < pts.length - 1; i++) f.tri(f.b.s, [cu, cy, v], [pts[i][0], pts[i][1], v], [pts[i + 1][0], pts[i + 1][1], v], col);
}

/** Stacked slabs (logs, shingles, stone courses): alternating colours with a 1.5 mm relief. */
function courseWalls(f: F, u0: number, v0: number, u1: number, v1: number, y: number, h: number, cols: readonly RGB[], top: RGB, ch = 0.02): void {
  const n = Math.max(2, Math.round(h / ch));
  const hh = h / n;
  for (let i = 0; i < n; i++) {
    const o = i % 2 === 1 ? 0.0015 : 0;
    f.rbox(f.b.s, u0 - o, v0 - o, u1 + o, v1 + o, y + i * hh, hh, cols[i % cols.length], i === n - 1 ? { top } : {});
  }
}

/** Side-by-side vertical strips (corrugated iron, boards, panels): adjacent, never overlapping. */
function stripes(f: F, u0: number, v0: number, u1: number, v1: number, y: number, h: number, a: RGB, b: RGB, roof: RGB, w = 0.03): void {
  const n = Math.max(2, Math.round((u1 - u0) / w));
  const sw = (u1 - u0) / n;
  for (let i = 0; i < n; i++) f.rbox(f.b.s, u0 + i * sw, v0, u0 + (i + 1) * sw, v1, y, h, i % 2 ? b : a, { top: roof });
}

function palm(c: C, u: number, v: number, h = 0.2): void {
  const f = c.f, s = f.b.s;
  f.cyl(s, u, Y0, v, 0.008, h, c.k('#8a6f4c'), 5, 0.006);
  f.dome(s, u, Y0 + h - 0.014, v, 0.045, c.k('#4f8f3a'), 7, 2, 0.45);
  detail(f, () => {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + 0.4;
      const du = Math.cos(a), dv = Math.sin(a);
      f.tri(s, [u + du * 0.01 - dv * 0.01, Y0 + h - 0.002, v + dv * 0.01 + du * 0.01], [u + du * 0.01 + dv * 0.01, Y0 + h - 0.002, v + dv * 0.01 - du * 0.01], [u + du * 0.07, Y0 + h - 0.03, v + dv * 0.07], c.k('#3f7f32'));
    }
  });
}

/** Broad-leaved clump (enset, banana): upright blades, near only, over a small far-visible dome. */
function broadleaf(c: C, u: number, v: number, h: number): void {
  const f = c.f, s = f.b.s;
  f.cyl(s, u, Y0, v, 0.007, h * 0.45, c.k('#7a8a4a'), 5, 0.005);
  f.dome(s, u, Y0 + h * 0.4, v, h * 0.2, c.k('#5f9a3c'), 6, 2, 1.1);
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 0.7;
      const du = Math.cos(a) * 0.05, dv = Math.sin(a) * 0.05;
      const y = Y0 + h * 0.45;
      f.tri(s, [u - dv * 0.25, y, v + du * 0.25], [u + du, Y0 + h * 0.85, v + dv], [u + dv * 0.25, y, v - du * 0.25], c.k(i % 2 ? '#6fae45' : '#4f8f36'));
      f.tri(s, [u + dv * 0.25, y, v - du * 0.25], [u + du, Y0 + h * 0.85, v + dv], [u - dv * 0.25, y, v + du * 0.25], c.k(i % 2 ? '#5f9a3c' : '#457f2f'));
    }
  });
}

/** Corner trees that fill the bigger garden of a 2x2 lot. */
function bigTrees(c: C, conifer = false): void {
  if (!c.big) return;
  const { f, hu, hv } = c;
  f.tree(-hu * 0.8, hv * 0.76, 0.5, 0.13, conifer, Y0);
  f.tree(hu * 0.8, hv * 0.72, 0.46, 0.17, conifer, Y0);
  f.tree(-hu * 0.78, -hv * 0.8, 0.5, 0.21, conifer, Y0);
}

/** String of small prayer flags between two points (near only). */
function flags(c: C, a: V3, b: V3, n = 8): void {
  const f = c.f;
  detail(f, () => {
    emitStrut(f, f.b.s, a, b, 0.0015, c.k('#8a8478'));
    const cols = ['#2f6fc4', '#f4f1e8', '#d23b36', '#2f9a5a', '#f2c230'];
    for (let i = 0; i < n; i++) {
      const t = (i + 0.3) / n, t2 = t + 0.5 / n;
      const p = (q: number, dy: number): V3 => [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q + dy, a[2] + (b[2] - a[2]) * q];
      const col = c.k(cols[i % cols.length]);
      f.tri(f.b.s, p(t, -0.002), p((t + t2) / 2, -0.026), p(t2, -0.002), col);
      f.tri(f.b.s, p(t2, -0.002), p((t + t2) / 2, -0.026), p(t, -0.002), col);
    }
  });
}

// ============================================================================
// AGE I (10)
// ============================================================================

/** 1. Musgum mud shell house (far north Cameroon): tall ribbed clay catenary domes with a smoke hole, in a walled yard. */
function buildMusgum(lot: Lot): void {
  const c = mk(lot, 0);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#c2a06a'));
  const clay = k(c.pk(['#c98a52', '#bd7c48', '#d3985c'], 1));
  const shell = (uc: number, vc: number, R: number, H: number): void => {
    const prof: [number, number][] = [[R, Y0], [R * 0.97, Y0 + H * 0.22], [R * 0.86, Y0 + H * 0.45], [R * 0.66, Y0 + H * 0.68], [R * 0.44, Y0 + H * 0.85], [R * 0.2, Y0 + H]];
    lathe(f, uc, vc, prof, 12, (b) => (b % 2 ? clay : shade(clay, 0.94)));
    f.cyl(s, uc, Y0 + H, vc, R * 0.22, 0.014, shade(clay, 0.75), 8, R * 0.22, k('#4a3424'));
    detail(f, () => {
      // raised clay ribs: staggered V footholds up the shell
      for (let b = 1; b < 5; b++) {
        const [r, y] = prof[b];
        for (let i = 0; i < 12; i += 2) {
          const a = ((i + (b % 2)) / 12) * TAU;
          f.box(s, uc + Math.cos(a) * r, y - 0.012, vc + Math.sin(a) * r, 0.016, 0.03, 0.016, shade(clay, 1.14));
        }
      }
    });
  };
  const H = m * 0.74;
  shell(-m * 0.14, vs - m * 0.14, m * 0.36, H);
  shell(m * 0.5, vs - m * 0.5, m * 0.23, H * 0.66);
  shell(m * 0.56, vs + m * 0.3, m * 0.2, H * 0.55);
  // tall keyhole doorway with a raised surround
  const du = -m * 0.14, dz = vs - m * 0.14 + m * 0.36;
  f.rbox(s, du - 0.038, dz - 0.03, du + 0.038, dz + 0.012, Y0, 0.1, shade(clay, 1.08));
  if (c.lit > 0) f.face(f.b.e, du, dz + 0.012, 0, 1, -0.022, 0.022, Y0 + 0.006, Y0 + 0.078, mix(k('#4a3424'), WARM_LIT, 0.25), 0.55, 0.004);
  else f.face(s, du, dz + 0.012, 0, 1, -0.022, 0.022, Y0 + 0.006, Y0 + 0.078, k('#3a281c'), 0, 0.004);
  lantern(c, du + 0.056, dz + 0.02, Y0 + 0.05);
  const wl = shade(clay, 0.9);
  f.rbox(s, -hu + 0.05, hv - 0.09, -0.07, hv - 0.06, Y0, 0.045, wl, { top: shade(wl, 1.15) });
  f.rbox(s, 0.09, hv - 0.09, hu - 0.05, hv - 0.06, Y0, 0.045, wl, { top: shade(wl, 1.15) });
  f.rbox(s, -hu + 0.05, -hv * 0.1, -hu + 0.08, hv - 0.09, Y0, 0.045, wl, { top: shade(wl, 1.15) });
  groundPath(f, du, dz + 0.02, 0.01, hv - 0.04, 0.06, k('#d9bd8a'));
  detail(f, () => {
    for (const [pu, pv, r] of [[-m * 0.56, vs + m * 0.56, 0.028], [-m * 0.42, vs + m * 0.66, 0.02], [m * 0.3, vs + m * 0.66, 0.022]]) {
      f.dome(s, pu, Y0, pv, r, k('#9a4f34'), 7, 3, 1.3);
    }
    f.tree(-hu * 0.72, -hv * 0.6, 0.5, 0.3, false, Y0);
  });
  bigTrees(c);
}

/** 2. Dorze bamboo house (Ethiopian highlands): a tall woven beehive with an elephant-nose entrance and two vents. */
function buildDorze(lot: Lot): void {
  const c = mk(lot, 1);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#6f9446'));
  const weave = k('#c9a45c'), dark = k('#a5813f'), thatch = k('#8f7a44');
  const uc = -m * 0.08, vc = vs - m * 0.18, R = m * 0.4, H = m * 0.8;
  const prof: [number, number][] = [];
  const shape = [1, 1.04, 1.05, 1.02, 0.95, 0.84, 0.68, 0.45, 0];
  const hs = [0, 0.13, 0.27, 0.42, 0.56, 0.69, 0.81, 0.92, 1];
  for (let i = 0; i < shape.length; i++) prof.push([R * shape[i], Y0 + H * hs[i]]);
  lathe(f, uc, vc, prof, 14, (b, i) => (b >= 6 ? thatch : (b + i) % 2 ? weave : dark));
  // the "nose": a lower vaulted entrance porch with its own cap
  const nz = vc + R * 1.05, pw = m * 0.15, ph = H * 0.34;
  f.rbox(s, uc - pw, vc + R * 0.7, uc + pw, nz + m * 0.14, Y0, ph, weave);
  f.barrelV(s, uc - pw - 0.008, uc + pw + 0.008, vc + R * 0.7, nz + m * 0.15, Y0 + ph, m * 0.13, thatch, 8, 0, dark);
  door(c, uc, nz + m * 0.14, Y0, 0.07, ph * 0.82, k('#4a3222'));
  lantern(c, uc + pw - 0.014, nz + m * 0.14 + 0.022, Y0 + ph * 0.6);
  for (const sg of [-1, 1]) win(c, uc + sg * m * 0.11, vc + R * 0.93, 0, 1, m * 0.035, Y0 + H * 0.57, Y0 + H * 0.66, k('#5a4326'));
  // enset garden and bamboo fence
  broadleaf(c, m * 0.62, vs - m * 0.5, 0.2);
  broadleaf(c, m * 0.66, vs + m * 0.16, 0.17);
  broadleaf(c, -m * 0.7, vs - m * 0.6, 0.18);
  broadleaf(c, -m * 0.68, vs + m * 0.5, 0.14);
  detail(f, () => {
    fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, 0.045, k('#b7a066'), 0.18, Y0);
    cropBed(f, m * 0.3, vs + m * 0.55, m * 0.82, vs + m * 0.84, k('#7a5a3a'), LEAF, 3);
  });
  groundPath(f, uc, nz + m * 0.15, 0, hv - 0.05, 0.07, k('#c4a474'));
  bigTrees(c);
}

/** 3. Samoan fale: open oval house on a stone platform, ring of posts and a high domed thatch roof, with a canoe. */
function buildFale(lot: Lot): void {
  const c = mk(lot, 2);
  const { f, hu, m, hv, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#8fae55'));
  groundRect(f, -hu + 0.04, hv * 0.55, hu - 0.04, hv - 0.04, k('#e8d6a4'), 2);
  const stone = k('#8d8a80'), thatch = k(c.pk(['#b0904e', '#9d8148'], 1)), post = k('#6b4a30');
  const uc = 0, vc = vs - m * 0.1, R = m * 0.66, ky = 0.7;
  lathe(f, uc, vc, [[R, Y0], [R * 0.99, Y0 + 0.028], [R * 0.9, Y0 + 0.028], [R * 0.9, Y0 + 0.048], [0, Y0 + 0.048]], 16, (b) => (b < 3 ? shade(stone, b % 2 ? 1.15 : 1) : k('#cbb482')), ky);
  const py = Y0 + 0.048, ph = 0.095;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + 0.26;
    f.cyl(s, uc + Math.cos(a) * R * 0.78, py, vc + Math.sin(a) * R * 0.78 * ky, 0.008, ph, post, 5);
  }
  const ey = py + ph;
  lathe(f, uc, vc, [[R * 0.8, ey], [R * 0.95, ey - 0.004], [R * 0.82, ey + 0.05], [R * 0.6, ey + 0.11], [R * 0.34, ey + 0.152], [0, ey + 0.172]], 16, (b, i) => (b === 0 ? shade(thatch, 0.6) : shade(thatch, (b % 2 ? 1 : 0.9) * (i % 2 ? 1 : 0.95))), ky);
  f.rbox(s, uc - R * 0.22, vc - 0.012, uc + R * 0.22, vc + 0.012, ey + 0.162, 0.022, k('#6e552e'));
  lantern(c, uc, vc, ey - 0.03);
  // evening lamplight: woven screens glowing between the front posts, lit sleeping mats and hung lamps
  const rim = (i: number, q: number, y: number): V3 => {
    const a = (i / 12) * TAU + 0.26;
    return [uc + Math.cos(a) * R * q, y, vc + Math.sin(a) * R * q * ky];
  };
  const screen = c.lit > 0 ? mix(k('#8a623c'), WARM_LIT, 0.16) : k('#8a623c');
  for (const i of [11, 0, 1, 3]) {
    const e = c.lit > 0 ? 0.83 + 0.04 * hash01(i, c.seed, 5098) : 0;
    f.quad(c.lit > 0 ? f.b.e : s, rim(i + 0.87, 0.765, py + 0.008), rim(i + 0.13, 0.765, py + 0.008), rim(i + 0.13, 0.765, py + 0.052), rim(i + 0.87, 0.765, py + 0.052), screen, e);
  }
  for (const du of [-0.36, 0, 0.36]) f.flat(c.lit > 0 ? f.b.e : s, uc + R * du - 0.045, vc + R * 0.14, uc + R * du + 0.045, vc + R * 0.4, py + 0.003, screen, c.lit > 0 ? 0.84 : 0);
  for (const i of [0, 2, 3]) {
    const [lu, ly, lv] = rim(i, 0.85, ey - 0.042);
    lantern(c, lu, lv, ly);
  }
  detail(f, () => {
    // woven mats and rolled blinds
    for (const [du, col] of [[-0.3, '#d8c48c'], [0.3, '#c9a96a']] as const) f.flat(s, uc + R * du - 0.06, vc - 0.05, uc + R * du + 0.06, vc + 0.05, py + 0.006, k(col));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI + 3.4;
      f.box(s, uc + Math.cos(a) * R * 0.76, ey - 0.026, vc + Math.sin(a) * R * 0.76 * ky, 0.05, 0.018, 0.018, k('#e2d2a0'));
    }
  });
  // outrigger canoe on the sand
  const cz = hv * 0.73;
  f.rbox(s, -m * 0.3, cz - 0.022, m * 0.14, cz + 0.022, Y0 + 0.006, 0.026, k('#7c4f2c'), { top: k('#4e321d') });
  f.tri(s, [-m * 0.3, Y0 + 0.032, cz + 0.022], [-m * 0.3, Y0 + 0.032, cz - 0.022], [-m * 0.42, Y0 + 0.05, cz], k('#8a5a32'));
  f.tri(s, [m * 0.14, Y0 + 0.032, cz - 0.022], [m * 0.14, Y0 + 0.032, cz + 0.022], [m * 0.26, Y0 + 0.05, cz], k('#8a5a32'));
  stepStones(f, 0, vc + R * ky + 0.01, m * 0.2, hv * 0.66, 3, stone, 0.022);
  palm(c, -hu * 0.8, -hv * 0.66, 0.28);
  palm(c, hu * 0.8, -hv * 0.5, 0.23);
  palm(c, hu * 0.78, hv * 0.4, 0.18);
  if (c.big) palm(c, -hu * 0.8, hv * 0.4, 0.26);
}

/** 4. Korowai tree house (Papua): a bark-and-thatch hut perched on a lopped trunk and poles, reached by a notched ladder. */
function buildTreeHouse(lot: Lot): void {
  const c = mk(lot, 3);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#4f7a3a'));
  groundRect(f, -m * 0.7, vs - m * 0.6, m * 0.7, vs + m * 0.6, k('#75603e'), 2);
  const wood = k('#6e5034'), bark = k('#8c6a44'), sago = k('#a3924f');
  const uc = 0, vc = vs - m * 0.1, fy = Y0 + m * 0.42, a = m * 0.42, b = m * 0.34;
  f.cyl(s, uc, Y0, vc, m * 0.1, fy - Y0, wood, 8, m * 0.07);
  for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) emitStrut(f, s, [uc + du * a * 1.05, Y0, vc + dv * b * 1.1], [uc + du * a * 0.86, fy, vc + dv * b * 0.8], 0.007, wood);
  for (const [du, dv] of [[0, -1], [-1, 0], [1, 0]]) emitStrut(f, s, [uc, Y0 + (fy - Y0) * 0.45, vc], [uc + du * a * 0.9, fy, vc + dv * b * 0.9], 0.006, wood);
  f.rbox(s, uc - a, vc - b, uc + a, vc + b, fy, 0.018, shade(wood, 1.15), { top: k('#a5855a') });
  const wy = fy + 0.018, wh = 0.085;
  stripes(f, uc - a * 0.82, vc - b * 0.86, uc + a * 0.82, vc + b * 0.34, wy, wh, bark, shade(bark, 0.84), wood, 0.028);
  pitchedRoof(f, uc - a * 0.82, vc - b * 0.86, uc + a * 0.82, vc + b * 0.34, wy + wh + 0.004, m * 0.26, sago, { kind: 'gable', ridgeU: false, overhang: 0.045, thickness: 0.022, gableWall: bark, trim: shade(sago, 0.75) });
  door(c, uc - a * 0.2, vc + b * 0.34, wy, 0.055, 0.066, k('#35261a'));
  win(c, uc + a * 0.42, vc + b * 0.34, 0, 1, 0.022, wy + 0.028, wy + 0.058, sago);
  lantern(c, uc + a * 0.12, vc + b * 0.5, wy + 0.04);
  detail(f, () => {
    for (let i = 0; i < 5; i++) f.box(s, uc - a * 0.95 + (i / 4) * a * 1.9, wy, vc + b * 0.93, 0.007, 0.034, 0.007, wood);
    f.rbox(s, uc - a * 0.95, vc + b * 0.91, uc + a * 0.55, vc + b * 0.95, wy + 0.034, 0.006, bark);
  });
  // notched-pole ladder
  const l0: V3 = [uc + a * 0.82, Y0, vc + b + m * 0.36], l1: V3 = [uc + a * 0.82, fy + 0.012, vc + b - 0.01];
  emitStrut(f, s, l0, l1, 0.012, wood);
  detail(f, () => {
    for (let i = 1; i < 8; i++) {
      const t = i / 8;
      f.box(s, l0[0], l0[1] + (l1[1] - l0[1]) * t, l0[2] + (l1[2] - l0[2]) * t + 0.01, 0.034, 0.007, 0.012, shade(wood, 1.3));
    }
  });
  f.tree(-hu * 0.72, -hv * 0.66, 0.66, 0.11, false, Y0);
  f.tree(hu * 0.7, -hv * 0.68, 0.6, 0.19, false, Y0);
  broadleaf(c, -hu * 0.72, hv * 0.62, 0.17);
  broadleaf(c, hu * 0.74, hv * 0.3, 0.13);
  broadleaf(c, -hu * 0.76, hv * 0.04, 0.14);
  bigTrees(c);
}

/** 5. Uros reed-island home (Lake Titicaca): totora huts on a floating reed mat with a lookout and a puma-headed reed boat. */
function buildUros(lot: Lot): void {
  const c = mk(lot, 4);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#3f78a8'));
  const reed = k('#d8b85a'), reed2 = k('#bf9c46'), wall = k('#c7a650');
  const iu = hu - 0.09, iv = hv - 0.12, ivc = -0.05;
  f.rbox(s, -iu, ivc - iv + 0.09, iu, ivc + iv - 0.09, Y0, 0.024, reed2, { top: reed });
  f.rbox(s, -iu + 0.09, ivc - iv, iu - 0.09, ivc - iv + 0.09, Y0, 0.024, reed2, { top: reed });
  f.rbox(s, -iu + 0.09, ivc + iv - 0.09, iu - 0.09, ivc + iv, Y0, 0.024, reed2, { top: reed });
  for (const [cu, cv] of [[-iu + 0.09, ivc - iv + 0.09], [iu - 0.09, ivc - iv + 0.09], [-iu + 0.09, ivc + iv - 0.09], [iu - 0.09, ivc + iv - 0.09]]) f.cyl(s, cu, Y0, cv, 0.09, 0.0235, reed2, 10, 0.09, reed);
  const y = Y0 + 0.024;
  const hut = (u0: number, v0: number, u1: number, v1: number, wh: number, rh: number, ridgeU: boolean): void => {
    stripes(f, u0, v0, u1, v1, y, wh, wall, shade(wall, 0.85), reed2, 0.026);
    pitchedRoof(f, u0, v0, u1, v1, y + wh + 0.004, rh, k('#e2c466'), { kind: 'gable', ridgeU, overhang: 0.02, thickness: 0.018, gableWall: wall, trim: reed2 });
  };
  hut(-m * 0.7, vs - m * 0.56, -m * 0.16, vs - m * 0.14, 0.085, 0.085, false);
  hut(m * 0.06, vs - m * 0.62, m * 0.62, vs - m * 0.3, 0.07, 0.065, true);
  door(c, -m * 0.43, vs - m * 0.14, y, 0.048, 0.062, k('#5a4020'));
  const cane = k('#8a6c30');
  for (const du of [-0.17, 0.17]) hearth(c, -m * 0.43 + du * m, vs - m * 0.14, 0, 1, 0.022, y + 0.024, y + 0.064, cane);
  hearth(c, -m * 0.43, vs - m * 0.14, 0, 1, 0.016, y + 0.092, y + 0.118, cane);
  for (const du of [0.16, 0.34, 0.52]) hearth(c, m * du, vs - m * 0.3, 0, 1, 0.024, y + 0.018, y + 0.056, cane);
  hearth(c, -m * 0.16, vs - m * 0.35, 1, 0, 0.028, y + 0.022, y + 0.062, cane);
  hearth(c, m * 0.62, vs - m * 0.46, 1, 0, 0.026, y + 0.018, y + 0.054, cane);
  lantern(c, -m * 0.3, vs - m * 0.1, y + 0.05);
  // lookout: four poles, deck and little reed cap
  const tu = m * 0.5, tv = vs + m * 0.14, th = m * 0.52;
  for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) emitStrut(f, s, [tu + du * 0.06, y, tv + dv * 0.06], [tu + du * 0.035, y + th, tv + dv * 0.035], 0.005, reed2);
  f.rbox(s, tu - 0.05, tv - 0.05, tu + 0.05, tv + 0.05, y + th, 0.012, wall);
  f.cyl(s, tu, y + th + 0.012, tv, 0.052, 0.055, reed, 8, 0);
  lantern(c, tu + 0.03, tv + 0.058, y + th - 0.006);
  lantern(c, m * 0.25, vs - m * 0.24, y + 0.04);
  // reed boat with curled ends
  const bz = vs + m * 0.55, by = y + 0.016;
  emitStrut(f, s, [-m * 0.56, by, bz], [m * 0.06, by, bz], 0.02, reed);
  emitStrut(f, s, [-m * 0.56, by, bz], [-m * 0.7, by + 0.06, bz], 0.016, reed);
  emitStrut(f, s, [m * 0.06, by, bz], [m * 0.19, by + 0.07, bz], 0.016, reed);
  f.box(s, m * 0.2, by + 0.06, bz, 0.042, 0.038, 0.034, k('#c98a3a'));
  detail(f, () => {
    f.box(s, m * 0.188, by + 0.098, bz, 0.012, 0.014, 0.034, k('#5a4020'));
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * TAU;
      const pu = Math.cos(a) * (hu - 0.045), pv = ivc + Math.sin(a) * (hv - 0.08);
      if (i % 3) emitStrut(f, s, [pu, Y0, pv], [pu + 0.006, Y0 + 0.05, pv], 0.002, k('#8fa84a'));
    }
    f.cyl(s, -m * 0.5, y, vs + m * 0.14, 0.03, 0.028, k('#9a4f34'), 7);
  });
}

/** 6. Dogon compound (Bandiagara, Mali): flat mud house, square granaries under tall straw hats and a forked-log ladder. */
function buildDogon(lot: Lot): void {
  const c = mk(lot, 5);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#c59a63'));
  const mud = k('#b9804e'), roof = k('#d0a06a'), straw = k('#b89a52'), wood = k('#5e402a'), rock = k('#a8694a');
  // sandstone escarpment behind
  for (const [u0, u1, h, d] of [[-0.86, -0.3, 0.16, 0.14], [-0.3, 0.26, 0.25, 0.1], [0.26, 0.86, 0.12, 0.17]] as const) {
    f.rbox(s, u0 * m, -hv + 0.04, u1 * m, -hv + 0.04 + d, Y0, h * m * 1.6, rock, { top: shade(rock, 1.18) });
  }
  const u0 = -m * 0.76, u1 = -m * 0.02, v0 = vs - m * 0.42, v1 = vs + m * 0.06;
  frustum(f, u0, v0, u1, v1, Y0, 0.13, 0.012, mud, roof);
  for (const [a, b, p, q] of [[u0 + 0.012, v0 + 0.012, u1 - 0.012, v0 + 0.034], [u0 + 0.012, v1 - 0.034, u1 - 0.012, v1 - 0.012], [u0 + 0.012, v0 + 0.034, u0 + 0.034, v1 - 0.034], [u1 - 0.034, v0 + 0.034, u1 - 0.012, v1 - 0.034]]) f.rbox(s, a, b, p, q, Y0 + 0.129, 0.032, mud, { top: roof });
  door(c, u0 + m * 0.2, v1 - 0.004, Y0, 0.05, 0.075, wood);
  win(c, u1 - m * 0.22, v1 - 0.005, 0, 1, 0.022, Y0 + 0.05, Y0 + 0.08, wood);
  lantern(c, u0 + m * 0.2 + 0.042, v1 + 0.014, Y0 + 0.055);
  detail(f, () => {
    for (let i = 0; i < 5; i++) f.box(s, u0 + 0.05 + i * ((u1 - u0 - 0.1) / 4), Y0 + 0.112, v1 + 0.004, 0.01, 0.01, 0.034, wood);
  });
  const granary = (gu: number, gv: number, w: number, h: number): void => {
    for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.box(s, gu + du * w * 0.7, Y0, gv + dv * w * 0.7, 0.03, 0.026, 0.03, rock);
    frustum(f, gu - w, gv - w, gu + w, gv + w, Y0 + 0.026, h, -0.01, mud, roof);
    lathe(f, gu, gv, [[w * 1.75, Y0 + 0.026 + h - 0.006], [w * 1.05, Y0 + h + 0.085], [0, Y0 + h + 0.19]], 8, (b) => (b ? shade(straw, 0.86) : straw));
    f.face(s, gu, gv + w + 0.008, 0, 1, -0.018, 0.018, Y0 + h * 0.62, Y0 + h * 0.86, wood, 0, 0.005);
  };
  granary(m * 0.36, vs - m * 0.34, m * 0.13, 0.13);
  granary(m * 0.66, vs + m * 0.16, m * 0.11, 0.11);
  granary(m * 0.2, vs + m * 0.3, m * 0.085, 0.085);
  emitStrut(f, s, [-m * 0.16, Y0, v1 + 0.11], [-m * 0.16, Y0 + 0.19, v1 + 0.006], 0.01, wood);
  detail(f, () => {
    for (const sg of [-1, 1]) emitStrut(f, s, [-m * 0.16, Y0 + 0.188, v1 + 0.008], [-m * 0.16 + sg * 0.02, Y0 + 0.215, v1], 0.005, wood);
    f.tree(-hu * 0.7, hv * 0.56, 0.42, 0.33, false, Y0);
  });
  groundPath(f, u0 + m * 0.2, v1 + 0.02, 0, hv - 0.04, 0.06, k('#dcbd88'));
  f.rbox(s, -hu + 0.05, hv - 0.09, -0.08, hv - 0.065, Y0, 0.036, rock, { top: shade(rock, 1.2) });
  f.rbox(s, 0.08, hv - 0.09, hu - 0.05, hv - 0.065, Y0, 0.036, rock, { top: shade(rock, 1.2) });
  bigTrees(c);
}

/** 7. Kassena painted compound (Tiebele, Burkina Faso): rounded figure-eight earth house painted with black, white and ochre. */
function buildTiebele(lot: Lot): void {
  const c = mk(lot, 6);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#c78f5c'));
  const earth = k('#b5603c'), blk = k('#33261f'), white = k('#efe4cc'), ochre = k('#d4953e');
  const drum = (uc: number, vc: number, R: number, h: number, phase: number): void => {
    const prof: [number, number][] = [[R * 1.04, Y0], [R * 1.02, Y0 + h * 0.2], [R, Y0 + h * 0.4], [R * 0.99, Y0 + h * 0.58], [R * 0.98, Y0 + h * 0.76], [R * 0.97, Y0 + h]];
    lathe(f, uc, vc, prof, 16, (b, i) => {
      if (b === 0) return earth;
      if (b === 4) return (i + phase) % 2 ? white : blk;
      if (b === 2) return (i + phase) % 4 < 2 ? blk : ochre;
      return (i + b + phase) % 2 ? white : earth;
    });
    // parapet lip and sunken flat roof
    lathe(f, uc, vc, [[R * 1.03, Y0 + h], [R * 1.01, Y0 + h + 0.024], [R * 0.84, Y0 + h + 0.024], [R * 0.82, Y0 + h + 0.006], [0, Y0 + h + 0.006]], 16, (b) => (b === 3 ? shade(earth, 1.2) : shade(earth, b === 1 ? 1.1 : 0.85)));
  };
  const R1 = m * 0.34, R2 = m * 0.25;
  const u1 = -m * 0.3, v1 = vs - m * 0.24, u2 = m * 0.3, v2 = vs - m * 0.06;
  drum(u1, v1, R1, 0.15, 0);
  drum(u2, v2, R2, 0.11, 1);
  f.rbox(s, u1 + R1 * 0.6, v2 - R2 * 0.5, u2 - R2 * 0.6, v2 + R2 * 0.34, Y0, 0.098, earth, { top: shade(earth, 1.15) });
  // low keyhole door with its threshold ridge
  const dz = v2 + R2 * 1.0;
  f.rbox(s, u2 - 0.04, dz - 0.03, u2 + 0.04, dz + 0.016, Y0, 0.07, white);
  f.face(s, u2, dz + 0.016, 0, 1, -0.02, 0.02, Y0 + 0.004, Y0 + 0.05, blk, 0, 0.004);
  f.rbox(s, u2 - 0.034, dz + 0.04, u2 + 0.034, dz + 0.058, Y0, 0.02, white);
  lantern(c, u2 + 0.056, dz + 0.01, Y0 + 0.05);
  facetWin(c, u1, v1, R1 * 1.02, 16, 3, 0.62, Y0 + 0.062, Y0 + 0.1, white);
  facetWin(c, u1, v1, R1 * 1.02, 16, 5, 0.62, Y0 + 0.062, Y0 + 0.1, white);
  // roof ladder, round granary with straw lid, enclosure wall
  emitStrut(f, s, [u1 + R1 * 0.5, Y0, v1 + R1 + 0.08], [u1 + R1 * 0.3, Y0 + 0.19, v1 + R1 * 0.82], 0.008, k('#6a4a30'));
  f.cyl(s, m * 0.54, Y0, vs - m * 0.58, m * 0.11, 0.1, earth, 10, m * 0.14, ochre);
  f.cyl(s, m * 0.54, Y0 + 0.1, vs - m * 0.58, m * 0.17, 0.07, k('#b89a52'), 10, 0);
  detail(f, () => {
    f.cyl(s, -m * 0.6, Y0, vs + m * 0.5, 0.028, 0.036, k('#7a3f2a'), 8);
    f.cyl(s, -m * 0.46, Y0, vs + m * 0.56, 0.02, 0.028, k('#8a4a30'), 8);
    f.tree(-hu * 0.72, -hv * 0.68, 0.44, 0.41, false, Y0);
  });
  f.rbox(s, -hu + 0.05, hv - 0.085, -0.04, hv - 0.058, Y0, 0.042, earth, { top: white });
  f.rbox(s, u2 + 0.1, hv - 0.085, hu - 0.05, hv - 0.058, Y0, 0.042, earth, { top: white });
  groundPath(f, u2, dz + 0.064, m * 0.2, hv - 0.04, 0.06, k('#e0bd8c'));
  bigTrees(c);
}

/** 8. Bhutanese farmhouse (Paro valley): battered white walls, carved timber bay windows and a roof floating above the loft. */
function buildBhutan(lot: Lot): void {
  const c = mk(lot, 7);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#7fa050'));
  const white = k('#f3eee0'), timber = k('#8a4a2a'), trim = k('#d9a23c'), roof = k(c.pk(['#8d9296', '#a85a3c'], 1)), ox = k('#8c2f28');
  const u0 = -m * 0.56, u1 = m * 0.56, v0 = vs - m * 0.56, v1 = vs + m * 0.14;
  frustum(f, u0, v0, u1, v1, Y0, 0.14, 0.018, white, white);
  const y1 = Y0 + 0.14;
  f.rbox(s, u0 + 0.008, v0 + 0.008, u1 - 0.008, v1 - 0.008, y1, 0.016, ox, { top: ox });
  f.rbox(s, u0 + 0.018, v0 + 0.018, u1 - 0.018, v1 - 0.018, y1 + 0.016, 0.085, white);
  // projecting carved bay (rabsel) with arched lights
  const bv = v1 + 0.022, by = y1 + 0.016;
  f.rbox(s, -m * 0.36, v1 - 0.03, m * 0.36, bv, by, 0.082, timber);
  f.face(s, 0, bv, 0, 1, -m * 0.36, m * 0.36, by + 0.068, by + 0.076, trim, 0, 0.004);
  winRow(c, -m * 0.34, m * 0.34, bv, 5, m * 0.038, by + 0.018, by + 0.056, trim);
  winSide(c, u1 - 0.018, v0 + 0.05, v1 - 0.05, 2, 0.032, by + 0.018, by + 0.062, timber);
  winRow(c, u0 + 0.05, u1 - 0.05, v1 - 0.012, 2, 0.022, Y0 + 0.064, Y0 + 0.096, timber);
  door(c, 0, v1 - 0.004, Y0, 0.064, 0.082, timber);
  lantern(c, 0.056, v1 + 0.012, Y0 + 0.062);
  // dentil cornice, open loft posts, floating gable roof
  const y2 = by + 0.085;
  f.rbox(s, u0, v0, u1, v1, y2, 0.014, timber, { top: ox });
  detail(f, () => {
    for (let i = 0; i < 12; i++) f.box(s, u0 + 0.02 + (i / 11) * (u1 - u0 - 0.04), y2 - 0.012, v1 + 0.004, 0.012, 0.012, 0.012, trim);
  });
  for (const pu of [u0 + 0.03, -m * 0.18, m * 0.18, u1 - 0.03]) for (const pv of [v0 + 0.03, v1 - 0.03]) f.box(s, pu, y2 + 0.014, pv, 0.016, 0.06, 0.016, timber);
  const top = pitchedRoof(f, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, y2 + 0.078, m * 0.2, roof, { kind: 'gable', ridgeU: true, overhang: 0.07, thickness: 0.018, gableWall: timber, trim: shade(roof, 0.72) });
  f.cyl(f.b.m, 0, top - 0.004, (v0 + v1) / 2, 0.014, 0.022, k('#e0b63a'), 7, 0.006);
  f.cyl(f.b.m, 0, top + 0.018, (v0 + v1) / 2, 0.006, 0.026, k('#e0b63a'), 6, 0);
  // prayer flags, chilli drying and terraced field
  f.box(s, -hu * 0.82, Y0, hv * 0.66, 0.012, 0.22, 0.012, timber);
  f.box(s, -hu * 0.82, Y0, -hv * 0.6, 0.012, 0.22, 0.012, timber);
  flags(c, [-hu * 0.82, Y0 + 0.22, -hv * 0.6], [-hu * 0.82, Y0 + 0.22, hv * 0.66], 9);
  detail(f, () => {
    f.flat(s, m * 0.34, v1 + 0.06, m * 0.66, v1 + 0.19, Y0 + 0.003, k('#c43a2c'));
    f.tree(hu * 0.72, -hv * 0.68, 0.5, 0.29, true, Y0);
  });
  cropBed(f, -hu * 0.66, hv * 0.5, -0.09, hv - 0.06, k('#7b5b3b'), k('#9bbf4a'), 4);
  cropBed(f, 0.09, hv * 0.62, hu - 0.07, hv - 0.06, k('#7b5b3b'), k('#d8bc54'), 3);
  groundPath(f, 0, v1 + 0.02, 0, hv - 0.04, 0.07, k('#c9b48c'));
  bigTrees(c, true);
}

/** 9. Khiva courtyard house (Khorezm): battered mud walls, a tall carved-column iwan porch, tile band and a courtyard pool. */
function buildKhiva(lot: Lot): void {
  const c = mk(lot, 8);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#cdae7c'));
  const mud = k('#c69660'), mud2 = k('#d8ae78'), wood = k('#8a5a32'), tile = k('#2f7fae'), tile2 = k('#e8f0ee'), paint = k('#2e8a86');
  const v0 = vs - m * 0.74, v1 = vs - m * 0.32;
  frustum(f, -m * 0.8, v0, m * 0.8, v1, Y0, 0.19, 0.016, mud, mud2);
  // side wing
  frustum(f, -m * 0.8, v1 - 0.016, -m * 0.42, vs + m * 0.28, Y0, 0.13, 0.012, mud, mud2);
  winSide(c, -m * 0.42 - 0.006, v1 + 0.02, vs + m * 0.24, 3, 0.022, Y0 + 0.05, Y0 + 0.095, wood);
  // corner buttress turrets
  for (const sg of [-1, 1]) {
    f.cyl(s, sg * m * 0.78, Y0, v1 - 0.016, 0.042, 0.22, mud, 10, 0.03, mud2);
    f.dome(s, sg * m * 0.78, Y0 + 0.22, v1 - 0.016, 0.032, tile, 8, 3, 1);
  }
  // iwan: tall flat roof on two slender carved columns
  const iu0 = -m * 0.16, iu1 = m * 0.66, iv = vs - m * 0.02, ih = 0.21;
  f.rbox(s, iu0, v1 - 0.01, iu1, iv + 0.02, Y0, 0.022, mud2, { top: k('#b98a56') });
  for (const pu of [iu0 + 0.03, (iu0 + iu1) / 2, iu1 - 0.03]) {
    f.cyl(s, pu, Y0 + 0.022, iv - 0.008, 0.017, 0.022, k('#d9cdb4'), 8, 0.012);
    f.cyl(s, pu, Y0 + 0.044, iv - 0.008, 0.009, ih - 0.064, wood, 7, 0.006);
    f.box(s, pu, Y0 + ih - 0.022, iv - 0.008, 0.042, 0.022, 0.026, wood);
  }
  f.rbox(s, iu0 - 0.012, v1 - 0.022, iu1 + 0.012, iv + 0.022, Y0 + ih, 0.03, wood, { top: mud2 });
  f.face(s, (iu0 + iu1) / 2, iv + 0.022, 0, 1, -(iu1 - iu0) / 2, (iu1 - iu0) / 2, Y0 + ih + 0.008, Y0 + ih + 0.022, paint, 0, 0.004);
  door(c, (iu0 + iu1) / 2 + 0.06, v1 - 0.006, Y0 + 0.022, 0.07, 0.1, wood);
  winRow(c, iu0 + 0.04, (iu0 + iu1) / 2 - 0.01, v1 - 0.007, 2, 0.026, Y0 + 0.06, Y0 + 0.12, paint);
  lantern(c, (iu0 + iu1) / 2, iv - 0.04, Y0 + ih - 0.026);
  // tiled band on the back block
  const n = 14, bw = (m * 1.4) / n;
  for (let i = 0; i < n; i++) f.face(s, -m * 0.7 + (i + 0.5) * bw, v1 - 0.0145, 0, 1, -bw * 0.5, bw * 0.5, Y0 + ih + 0.036, Y0 + ih + 0.036 + 0.001, i % 2 ? tile : tile2, 0, 0.004);
  for (let i = 0; i < n; i++) f.rbox(s, -m * 0.7 + i * bw, v1 - 0.034, -m * 0.7 + (i + 1) * bw, v1 - 0.014, Y0 + 0.19, 0.018, i % 2 ? tile : tile2);
  // courtyard: tiled pool, mulberry, clay oven, mud wall with a gate
  const pu = m * 0.16, pv = vs + m * 0.36;
  f.rbox(s, pu - 0.1, pv - 0.07, pu + 0.1, pv + 0.07, Y0, 0.016, tile2, { top: tile2 });
  f.flat(s, pu - 0.085, pv - 0.056, pu + 0.085, pv + 0.056, Y0 + 0.019, k('#3f94b8'));
  detail(f, () => {
    f.tree(m * 0.6, vs + m * 0.42, 0.42, 0.51, false, Y0);
    f.dome(s, -m * 0.26, Y0, vs + m * 0.46, 0.042, k('#b07a4a'), 8, 3, 1.1);
    f.box(s, -m * 0.26, Y0 + 0.012, vs + m * 0.46 + 0.04, 0.02, 0.018, 0.008, k('#3a281c'));
  });
  const vw = hv - 0.07;
  f.rbox(s, -hu + 0.05, vw - 0.022, -0.08, vw + 0.012, Y0, 0.07, mud, { top: mud2 });
  f.rbox(s, 0.08, vw - 0.022, hu - 0.05, vw + 0.012, Y0, 0.07, mud, { top: mud2 });
  for (const sg of [-1, 1]) f.box(s, sg * 0.09, Y0, vw - 0.005, 0.03, 0.1, 0.044, mud2, { top: tile });
  bigTrees(c);
}

/** 10. Maramures homestead (northern Romania): giant carved oak gate under its own shingle roof, tall-roofed log house, haystack. */
function buildMaramures(lot: Lot): void {
  const c = mk(lot, 9);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#6f9c48'));
  const log = k('#9a6a3c'), log2 = k('#86582f'), oak = k('#b98a50'), shingle = k('#6d5a46'), stone = k('#8e8a80');
  const u0 = -m * 0.66, u1 = m * 0.2, v0 = vs - m * 0.7, v1 = vs - m * 0.16;
  f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.07, Y0, 0.024, stone);
  courseWalls(f, u0, v0, u1, v1, Y0 + 0.024, 0.1, [log, log2], shingle);
  const ry = Y0 + 0.128;
  pitchedRoof(f, u0, v0, u1, v1 + 0.05, ry, m * 0.46, shingle, { kind: 'hip', overhang: 0.038, thickness: 0.018, trim: k('#4f4032') });
  posts(f, u0 + 0.02, u1 - 0.02, v1 + 0.052, Y0 + 0.024, 0.1, 6, oak);
  detail(f, () => f.rbox(s, u0 + 0.014, v1 + 0.05, u1 - 0.014, v1 + 0.058, Y0 + 0.062, 0.008, oak));
  winRow(c, u0 + 0.02, u1 - 0.14, v1, 2, 0.022, Y0 + 0.056, Y0 + 0.094, k('#e8dfc4'));
  door(c, u1 - 0.07, v1, Y0 + 0.024, 0.05, 0.08, k('#4c3222'));
  lantern(c, u1 - 0.028, v1 + 0.02, Y0 + 0.09);
  // hearth light: side windows, two dormers in the tall roof and lamps on the porch posts
  for (const pv of [v0 + 0.07, v1 - 0.08]) hearth(c, u1 + 0.0015, pv, 1, 0, 0.026, Y0 + 0.054, Y0 + 0.096, k('#e8dfc4'));
  const dvf = v1 + 0.048, dy = ry + 0.064;
  for (const pu of [u0 + 0.1, u1 - 0.12]) {
    f.rbox(s, pu - 0.034, dvf - 0.07, pu + 0.034, dvf, dy, 0.05, log);
    pitchedRoof(f, pu - 0.034, dvf - 0.07, pu + 0.034, dvf, dy + 0.054, 0.032, shingle, { kind: 'gable', ridgeU: false, overhang: 0.01, thickness: 0.01, gableWall: log2, trim: oak });
    hearth(c, pu, dvf, 0, 1, 0.022, dy + 0.009, dy + 0.042, k('#e8dfc4'));
  }
  lantern(c, u0 + 0.02, v1 + 0.072, Y0 + 0.074);
  lantern(c, (u0 + u1) / 2, v1 + 0.072, Y0 + 0.074);
  // the gate: three carved posts, a wide wagon arch and a pedestrian arch, long shingled cap
  const gv = hv - 0.11, gx = m * 0.04;
  const px = [gx - 0.24, gx + 0.03, gx + 0.19];
  for (const pu of px) {
    f.box(s, pu, Y0, gv, 0.038, 0.19, 0.034, oak);
    detail(f, () => {
      for (let i = 0; i < 4; i++) f.box(s, pu, Y0 + 0.03 + i * 0.038, gv + 0.02, 0.018, 0.018, 0.006, shade(oak, 0.68));
    });
  }
  f.rbox(s, px[0] - 0.02, gv - 0.02, px[2] + 0.02, gv + 0.02, Y0 + 0.19, 0.03, oak);
  for (const [a, b] of [[px[0], px[1]], [px[1], px[2]]]) {
    emitStrut(f, s, [a + 0.018, Y0 + 0.13, gv], [a + (b - a) * 0.34, Y0 + 0.188, gv], 0.008, oak);
    emitStrut(f, s, [b - 0.018, Y0 + 0.13, gv], [b - (b - a) * 0.34, Y0 + 0.188, gv], 0.008, oak);
  }
  pitchedRoof(f, px[0] - 0.035, gv - 0.024, px[2] + 0.035, gv + 0.024, Y0 + 0.224, 0.08, shingle, { kind: 'hip', overhang: 0.03, thickness: 0.012, trim: oak });
  lantern(c, px[1], gv + 0.03, Y0 + 0.162);
  detail(f, () => {
    fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, gv + 0.006, 0.034, log, hu * 1.4, Y0);
    f.rbox(s, -hu + 0.052, gv - 0.009, px[0] - 0.025, gv + 0.001, Y0, 0.055, log2);
    f.rbox(s, px[2] + 0.025, gv - 0.009, hu - 0.052, gv + 0.001, Y0, 0.055, log2);
  });
  // haystack on its pole
  const hx = m * 0.56, hz = vs - m * 0.2;
  lathe(f, hx, hz, [[0.075, Y0], [0.092, Y0 + 0.07], [0.062, Y0 + 0.15], [0, Y0 + 0.235]], 10, k('#d0ac52'));
  f.box(s, hx, Y0 + 0.2, hz, 0.009, 0.07, 0.009, log);
  groundPath(f, u1 - 0.07, v1 + 0.08, gx - 0.1, gv - 0.02, 0.07, k('#b59e74'));
  f.tree(hu * 0.72, -hv * 0.7, 0.55, 0.43, true, Y0);
  bigTrees(c, true);
}

// ============================================================================
// AGE II (16)
// ============================================================================

/** 11. Plovdiv Old Town revival house: stone ground floor, a painted upper floor on timber brackets and a waving cornice. */
function buildPlovdiv(lot: Lot): void {
  const c = mk(lot, 10);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#b4a893'));
  const paint = k(c.pk(['#d99a3a', '#3f6f9a', '#a8443a'], 1)), white = k('#f4efe2'), stone = k('#9c958a'), tile = k('#a9503a'), timber = k('#6a4830');
  const u0 = -m * 0.6, u1 = m * 0.6, v0 = vs - m * 0.56, v1 = vs + m * 0.08;
  f.rbox(s, u0, v0, u1, v1, Y0, 0.11, stone, { top: stone });
  winSide(c, u1, v0 + 0.04, v1 - 0.04, 2, 0.026, Y0 + 0.042, Y0 + 0.08, timber);
  winRow(c, u0 + 0.02, -m * 0.16, v1, 2, 0.022, Y0 + 0.042, Y0 + 0.08, timber);
  winRow(c, m * 0.16, u1 - 0.02, v1, 2, 0.022, Y0 + 0.042, Y0 + 0.08, timber);
  door(c, 0, v1, Y0, 0.085, 0.085, timber);
  lantern(c, 0.064, v1 + 0.02, Y0 + 0.064);
  const y1 = Y0 + 0.11, uw = 0.13, jv = v1 + 0.04;
  f.rbox(s, u0 - 0.024, v0 - 0.008, u1 + 0.024, jv, y1, uw, paint, { top: paint });
  const bv = jv + 0.04;
  f.rbox(s, -m * 0.24, jv - 0.01, m * 0.24, bv, y1 + 0.004, uw - 0.004, paint, { top: paint });
  for (const pu of [-m * 0.52, -m * 0.2, m * 0.2, m * 0.52]) emitStrut(f, s, [pu, Y0 + 0.062, v1 + 0.004], [pu, y1 - 0.004, bv - 0.014], 0.007, timber);
  winRow(c, -m * 0.22, m * 0.22, bv, 3, m * 0.048, y1 + 0.032, y1 + 0.102, white);
  for (const sg of [-1, 1]) winRow(c, sg < 0 ? u0 : m * 0.28, sg < 0 ? -m * 0.28 : u1, jv, 2, 0.022, y1 + 0.032, y1 + 0.096, white);
  winSide(c, u1 + 0.024, v0 + 0.03, jv - 0.03, 3, 0.022, y1 + 0.032, y1 + 0.096, white);
  for (const pu of [u0 - 0.012, u1 + 0.012]) f.face(s, pu, jv, 0, 1, -0.008, 0.008, y1 + 0.006, y1 + uw - 0.006, white, 0, 0.004);
  // the waving "yoke" cornice and pediment over the bay
  const y2 = y1 + uw;
  const wave: [number, number][] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    wave.push([m * 0.3 - t * m * 0.6, y2 + 0.018 + Math.sin(t * Math.PI) * m * 0.15 + Math.sin(t * Math.PI * 3) * 0.012]);
  }
  f.rbox(s, u0 - 0.034, v0 - 0.018, u1 + 0.034, jv + 0.01, y2, 0.018, white);
  pitchedRoof(f, u0 - 0.024, v0 - 0.008, u1 + 0.024, jv, y2 + 0.022, m * 0.2, tile, { kind: 'hip', overhang: 0.03, trim: timber });
  f.rbox(s, -m * 0.3, bv - 0.026, m * 0.3, bv + 0.004, y2 - 0.002, 0.022, white);
  fan(f, wave, bv + 0.008, paint);
  detail(f, () => {
    for (let i = 0; i < wave.length - 1; i++) emitStrut(f, s, [wave[i][0], wave[i][1], bv + 0.008], [wave[i + 1][0], wave[i + 1][1], bv + 0.008], 0.006, white);
    for (let i = 0; i < 26; i++) f.flat(s, -hu + 0.06 + hash01(i, 3, 5050) * (hu * 2 - 0.14), v1 + 0.06 + hash01(i, 7, 5050) * (hv - v1 - 0.12), -hu + 0.082 + hash01(i, 3, 5050) * (hu * 2 - 0.14), v1 + 0.078 + hash01(i, 7, 5050) * (hv - v1 - 0.12), Y0 + 0.001 + i * 0.0001, k(i % 2 ? '#8f8778' : '#c4bba6'));
    f.tree(-hu * 0.76, -hv * 0.3, 0.42, 0.61, false, Y0);
  });
  bigTrees(c);
}

/** 12. Berat "thousand windows" house (Albania): white stacked storeys stepping up a stone terrace, ranks of tall windows. */
function buildBerat(lot: Lot): void {
  const c = mk(lot, 11);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#98a266'));
  const white = k('#f6f2e8'), stone = k('#a9a195'), tile = k('#8e5140'), dark = k('#5a4634');
  // back block raised on a terrace, front block lower
  f.rbox(s, -m * 0.76, vs - m * 0.82, m * 0.76, vs - m * 0.22, Y0, 0.11, stone, { top: shade(stone, 1.14) });
  const b0 = vs - m * 0.78, b1 = vs - m * 0.34, by = Y0 + 0.11;
  f.rbox(s, -m * 0.66, b0, m * 0.66, b1, by, 0.14, white, { top: white });
  winRow(c, -m * 0.66, m * 0.66, b1, 7, m * 0.052, by + 0.042, by + 0.12, dark);
  winSide(c, m * 0.66, b0 + 0.02, b1 - 0.02, 3, m * 0.036, by + 0.042, by + 0.12, dark);
  pitchedRoof(f, -m * 0.66, b0, m * 0.66, b1, by + 0.146, m * 0.2, tile, { kind: 'hip', overhang: 0.05, thickness: 0.016, trim: dark });
  const g0 = vs - m * 0.22, g1 = vs + m * 0.2;
  f.rbox(s, -m * 0.7, g0 + 0.004, m * 0.34, g1, Y0, 0.062, stone);
  f.rbox(s, -m * 0.71, g0 + 0.006, m * 0.35, g1 + 0.014, Y0 + 0.062, 0.1, white, { top: white });
  winRow(c, -m * 0.71, m * 0.35, g1 + 0.014, 5, m * 0.05, Y0 + 0.078, Y0 + 0.146, dark);
  winSide(c, m * 0.35, g0 + 0.02, g1 - 0.01, 2, m * 0.042, Y0 + 0.078, Y0 + 0.146, dark);
  pitchedRoof(f, -m * 0.71, g0 + 0.02, m * 0.35, g1 + 0.014, Y0 + 0.168, m * 0.15, tile, { kind: 'hip', overhang: 0.04, thickness: 0.016, trim: dark });
  door(c, -m * 0.18, g1, Y0, 0.064, 0.056, dark);
  lantern(c, -m * 0.18 + 0.052, g1 + 0.02, Y0 + 0.04);
  // outside stair to the terrace
  for (let i = 0; i < 6; i++) f.rbox(s, m * 0.46, g1 - i * 0.04 - 0.04, m * 0.66, g1 - i * 0.04, Y0, 0.018 * (i + 1), shade(stone, i % 2 ? 1.08 : 1));
  detail(f, () => {
    f.tree(hu * 0.74, hv * 0.5, 0.42, 0.67, true, Y0);
    for (let i = 0; i < 5; i++) shrub(f, -m * 0.7 + i * m * 0.18, g1 + 0.09, 0.024, k(i % 2 ? '#6f8f46' : '#86a455'));
  });
  f.rbox(s, -hu + 0.05, hv - 0.085, -0.07, hv - 0.058, Y0, 0.045, stone, { top: white });
  f.rbox(s, 0.07, hv - 0.085, hu - 0.05, hv - 0.058, Y0, 0.045, stone, { top: white });
  groundPath(f, -m * 0.18, g1 + 0.02, 0, hv - 0.04, 0.06, k('#cfc6b2'));
  bigTrees(c);
}

/** 13. Curonian Spit fisher cottage (Lithuania): long dark plank house with blue trim, reed roof and a painted weathervane. */
function buildCuronian(lot: Lot): void {
  const c = mk(lot, 12);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#d9c99a'));
  groundRect(f, -hu + 0.05, -hv + 0.05, hu - 0.05, -hv * 0.62, k('#94a866'), 2);
  const plank = k(c.pk(['#7a3f2a', '#5f4232'], 1)), blue = k('#2f6fb0'), white = k('#f1ede0'), reed = k('#a89466');
  const u0 = -m * 0.78, u1 = m * 0.78, v0 = vs - m * 0.46, v1 = vs - m * 0.02;
  stripes(f, u0, v0, u1, v1, Y0, 0.095, plank, shade(plank, 0.86), reed, 0.034);
  const top = pitchedRoof(f, u0, v0, u1, v1, Y0 + 0.1, m * 0.34, reed, { kind: 'clipped_gable', ridgeU: true, overhang: 0.036, thickness: 0.026, gableWall: plank, trim: shade(reed, 0.72) });
  for (const cu of [-0.56, -0.28, 0.3, 0.58]) {
    win(c, cu * m, v1, 0, 1, 0.026, Y0 + 0.034, Y0 + 0.07, white);
    for (const sg of [-1, 1]) f.face(s, cu * m + sg * 0.044, v1, 0, 1, -0.009, 0.009, Y0 + 0.03, Y0 + 0.076, blue, 0, 0.004);
  }
  door(c, 0, v1, Y0, 0.06, 0.078, blue);
  lantern(c, 0.052, v1 + 0.022, Y0 + 0.064);
  // crossed horse-head gable boards
  const mid = (v0 + v1) / 2;
  for (const u of [u0 + 0.02, u1 - 0.02]) {
    for (const sg of [-1, 1]) {
      emitStrut(f, s, [u + sg * 0.004, top - 0.045, mid + sg * 0.035], [u + sg * 0.004, top + 0.04, mid - sg * 0.032], 0.006, white);
      f.box(s, u + sg * 0.004, top + 0.034, mid - sg * 0.04, 0.017, 0.016, 0.026, blue);
    }
  }
  // weathervane (vetrunge): tall mast, painted openwork flag, rooster
  const px = m * 0.62, pz = vs + m * 0.5, ph = m * 0.8;
  f.box(s, px, Y0, pz, 0.012, ph, 0.012, white);
  f.rbox(s, px + 0.007, pz - 0.004, px + 0.14, pz + 0.004, Y0 + ph - 0.085, 0.028, blue);
  f.rbox(s, px + 0.007, pz - 0.0035, px + 0.11, pz + 0.0035, Y0 + ph - 0.056, 0.026, white);
  f.rbox(s, px + 0.04, pz - 0.0045, px + 0.072, pz + 0.0045, Y0 + ph - 0.03, 0.026, k('#c9372c'));
  f.cyl(f.b.m, px, Y0 + ph, pz, 0.014, 0.03, k('#e0b63a'), 6, 0);
  // net-drying racks and a flat-bottomed boat
  detail(f, () => {
    for (const pv of [vs + m * 0.34, vs + m * 0.56]) {
      for (const pu of [-m * 0.7, -m * 0.3]) f.box(s, pu, Y0, pv, 0.008, 0.095, 0.008, k('#8a6a48'));
      emitStrut(f, s, [-m * 0.7, Y0 + 0.09, pv], [-m * 0.3, Y0 + 0.09, pv], 0.003, k('#8a6a48'));
      for (let i = 0; i < 6; i++) emitStrut(f, s, [-m * 0.68 + i * m * 0.072, Y0 + 0.087, pv], [-m * 0.65 + i * m * 0.072, Y0 + 0.022, pv], 0.0016, k('#5f6a6a'));
    }
    fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, 0.032, k('#a8906a'), 0.2, Y0);
    f.tree(-hu * 0.72, -hv * 0.74, 0.46, 0.71, true, Y0);
    f.tree(hu * 0.7, -hv * 0.72, 0.42, 0.73, true, Y0);
  });
  const bz = hv * 0.76;
  f.rbox(s, m * 0.02, bz - 0.026, m * 0.34, bz + 0.026, Y0, 0.026, k('#33505e'), { top: k('#c9a66a') });
  f.tri(s, [m * 0.34, Y0 + 0.026, bz - 0.026], [m * 0.34, Y0 + 0.026, bz + 0.026], [m * 0.46, Y0 + 0.042, bz], white);
  groundPath(f, 0, v1 + 0.02, -0.02, hv - 0.05, 0.05, k('#b7a070'));
  bigTrees(c, true);
}

/** 14. Tallinn wooden house (Kalamaja): two timber wings around a taller limestone stairwell with an arched door. */
function buildTallinn(lot: Lot): void {
  const c = mk(lot, 13);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#88a45a'));
  const wood = k(c.pk(['#8fae92', '#d3a654', '#8aa6bd'], 1)), stone = k('#c9c3b2'), white = k('#f3efe4'), roof = k('#6a6e72'), dark = k('#5a4030');
  const u0 = -m * 0.82, u1 = m * 0.82, v0 = vs - m * 0.56, v1 = vs + m * 0.06, sw = m * 0.22;
  for (const [a, b] of [[u0, -sw], [sw, u1]]) {
    f.rbox(s, a, v0, b, v1, Y0, 0.03, k('#8e887c'));
    courseWalls(f, a, v0, b, v1, Y0 + 0.03, 0.2, [wood, shade(wood, 0.91)], roof, 0.022);
    for (const y of [Y0 + 0.064, Y0 + 0.158]) winRow(c, a + 0.012, b - 0.012, v1 + 0.002, 3, m * 0.052, y, y + 0.05, white);
    f.face(s, (a + b) / 2, v1 + 0.0015, 0, 1, -(b - a) / 2, (b - a) / 2, Y0 + 0.132, Y0 + 0.142, white, 0, 0.003);
  }
  winSide(c, u1 + 0.0015, v0 + 0.03, v1 - 0.03, 2, m * 0.052, Y0 + 0.064, Y0 + 0.114, white);
  winSide(c, u1 + 0.0015, v0 + 0.03, v1 - 0.03, 2, m * 0.052, Y0 + 0.158, Y0 + 0.208, white);
  for (const [a, b] of [[u0, -sw - 0.012], [sw + 0.012, u1]]) pitchedRoof(f, a, v0, b, v1, Y0 + 0.236, m * 0.18, roof, { kind: 'hip', overhang: 0.02, trim: white });
  // stone stairwell
  const fv = v1 + 0.03;
  f.rbox(s, -sw, v0 + 0.02, sw, fv, Y0, 0.3, stone, { top: roof });
  fan(f, [[sw, Y0 + 0.3], [sw * 0.6, Y0 + 0.33], [0, Y0 + 0.3 + m * 0.17], [-sw * 0.6, Y0 + 0.33], [-sw, Y0 + 0.3]], fv, stone);
  pitchedRoof(f, -sw, v0 + 0.02, sw, fv - 0.012, Y0 + 0.304, m * 0.15, roof, { kind: 'gable', ridgeU: false, overhang: 0.012, trim: white, gableWall: stone });
  door(c, 0, fv, Y0, 0.085, 0.09, dark);
  f.dome(s, 0, Y0 + 0.09, fv + 0.002, 0.042, white, 10, 2, 0.55);
  win(c, 0, fv, 0, 1, 0.032, Y0 + 0.155, Y0 + 0.22, dark);
  win(c, 0, fv, 0, 1, 0.018, Y0 + 0.262, Y0 + 0.296, dark);
  lantern(c, sw - 0.02, fv + 0.022, Y0 + 0.08);
  f.rbox(s, -0.08, fv + 0.014, 0.08, fv + 0.05, Y0, 0.012, stone);
  for (const [a] of [[u0 + 0.14], [u1 - 0.14]]) f.box(s, a, Y0 + 0.26, vs - m * 0.32, 0.036, 0.13, 0.036, k('#a2523c'), { top: dark });
  detail(f, () => {
    fence(f, -hu + 0.04, v1 - 0.04, hu - 0.04, hv - 0.04, 0.04, white, 0.2, Y0);
    for (const sg of [-1, 1]) {
      shrub(f, sg * m * 0.56, v1 + 0.1, 0.038, k('#a86fae'));
      shrub(f, sg * m * 0.34, v1 + 0.08, 0.028, k('#5f8f4a'));
    }
    f.tree(-hu * 0.76, -hv * 0.74, 0.46, 0.79, false, Y0);
  });
  groundPath(f, 0, fv + 0.05, 0, hv - 0.04, 0.085, k('#c6bea8'));
  bigTrees(c);
}

/** 15. Appalachian I-house: tall one-room-deep clapboard with fieldstone end chimneys, a two-tier porch and a rail fence. */
function buildIHouse(lot: Lot): void {
  const c = mk(lot, 14);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#77964c'));
  const clap = k(c.pk(['#f2eee2', '#e8dcc0'], 1)), stone = k('#8c8072'), roof = k('#8c3d32'), green = k('#40624a'), wood = k('#8a6c4c');
  const u0 = -m * 0.64, u1 = m * 0.64, v0 = vs - m * 0.46, v1 = vs - m * 0.12;
  f.rbox(s, u0, v0, u1, v1, Y0, 0.23, clap, { top: clap });
  const top = pitchedRoof(f, u0, v0, u1, v1, Y0 + 0.235, m * 0.24, roof, { kind: 'gable', ridgeU: true, overhang: 0.02, gableWall: clap, trim: clap });
  const cv = (v0 + v1) / 2;
  for (const sg of [-1, 1]) {
    const a = sg < 0 ? u0 - 0.055 : u1 + 0.004, b = a + 0.051;
    f.rbox(s, a, cv - 0.07, b, cv + 0.07, Y0, 0.14, stone, { top: shade(stone, 1.15) });
    f.rbox(s, a + 0.004, cv - 0.03, b - 0.004, cv + 0.03, Y0 + 0.14, top - Y0 - 0.1, shade(stone, 0.92), { top: k('#3c332c') });
  }
  // rear ell with shed roof
  wedge(f, -m * 0.1, v0 - m * 0.3, m * 0.52, v0 - 0.004, Y0, [0.09, 0.09, 0.14, 0.14], clap, roof);
  for (const y of [Y0 + 0.05, Y0 + 0.158]) {
    for (const cu of [-0.46, -0.22, 0.22, 0.46]) win(c, cu * m, v1, 0, 1, 0.02, y, y + 0.05, green);
  }
  door(c, 0, v1, Y0 + 0.018, 0.056, 0.082, green);
  door(c, 0, v1, Y0 + 0.134, 0.05, 0.078, green);
  lantern(c, 0.048, v1 + 0.02, Y0 + 0.08);
  // two-tier gallery porch across the middle
  const pu = m * 0.34, pv = v1 + m * 0.24;
  f.rbox(s, -pu, v1 + 0.002, pu, pv, Y0, 0.018, wood);
  f.rbox(s, -pu, v1 + 0.002, pu, pv, Y0 + 0.118, 0.014, clap, { top: wood });
  posts(f, -pu + 0.01, pu - 0.01, pv - 0.01, Y0 + 0.018, 0.1, 4, clap);
  posts(f, -pu + 0.01, pu - 0.01, pv - 0.01, Y0 + 0.132, 0.094, 4, clap);
  pitchedRoof(f, -pu, v1 + 0.02, pu, pv, Y0 + 0.228, m * 0.14, roof, { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: clap, trim: clap });
  detail(f, () => {
    f.rbox(s, -pu, pv - 0.012, pu, pv - 0.006, Y0 + 0.166, 0.006, clap);
    for (const sg of [-1, 1]) {
      f.box(s, sg * m * 0.2, Y0 + 0.018, pv - 0.05, 0.028, 0.02, 0.028, green);
      f.box(s, sg * m * 0.2, Y0 + 0.038, pv - 0.062, 0.028, 0.026, 0.006, green);
    }
    // zig-zag split-rail fence
    const z = hv - 0.08;
    const n = c.big ? 14 : 7, step = (hu * 2 - 0.12) / n;
    for (let i = 0; i < n; i++) {
      const a: V3 = [-hu + 0.06 + i * step, 0, z + (i % 2 ? 0.026 : -0.026)], b: V3 = [-hu + 0.06 + (i + 1) * step, 0, z + (i % 2 ? -0.026 : 0.026)];
      if (Math.abs((a[0] + b[0]) / 2) < 0.07) continue;
      for (const y of [0.022, 0.044]) emitStrut(f, s, [a[0], Y0 + y + (i % 2) * 0.006, a[2]], [b[0], Y0 + y + (i % 2) * 0.006, b[2]], 0.004, wood);
    }
    cropBed(f, -hu + 0.08, v1 + m * 0.36, -m * 0.16, hv - 0.14, k('#70503a'), k('#a8b84a'), 4);
    f.tree(hu * 0.72, hv * 0.44, 0.52, 0.83, false, Y0);
  });
  groundPath(f, 0, pv + 0.01, 0, hv - 0.04, 0.055, k('#b08f66'));
  bigTrees(c);
}

/** 16. Australian Victorian cottage: brick under a hipped iron roof with a sweeping bullnose verandah and iron lace. */
function buildBullnose(lot: Lot): void {
  const c = mk(lot, 15);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#96ac58'));
  const brick = k(c.pk(['#b4553c', '#c8864e'], 1)), iron = k('#b9c4c6'), iron2 = k('#8ea0a4'), cream = k('#f4ecd4'), green = k('#2f5c46'), lace = k('#f2efe6');
  const u0 = -m * 0.62, u1 = m * 0.62, v0 = vs - m * 0.6, v1 = vs + m * 0.02;
  f.rbox(s, u0, v0, u1, v1, Y0, 0.135, brick, { top: brick });
  pitchedRoof(f, u0, v0, u1, v1, Y0 + 0.14, m * 0.28, iron, { kind: 'hip', overhang: 0.022, trim: cream });
  for (const sg of [-1, 1]) {
    f.box(s, sg * m * 0.4, Y0 + 0.17, vs - m * 0.34, 0.044, 0.15, 0.044, brick, { top: cream });
    f.box(s, sg * m * 0.4, Y0 + 0.32, vs - m * 0.34, 0.056, 0.012, 0.056, cream);
  }
  for (const cu of [-0.4, -0.24, 0.24, 0.4]) win(c, cu * m, v1, 0, 1, 0.022, Y0 + 0.034, Y0 + 0.098, cream);
  winSide(c, u1, v0 + 0.03, v1 - 0.03, 2, 0.026, Y0 + 0.04, Y0 + 0.098, cream);
  door(c, 0, v1, Y0 + 0.016, 0.056, 0.092, green);
  lantern(c, 0.048, v1 + 0.02, Y0 + 0.084);
  // verandah: three-facet bullnose
  const a0 = u0 - 0.012, a1 = u1 + 0.012, d = m * 0.28;
  f.rbox(s, a0, v1 + 0.002, a1, v1 + d, Y0, 0.016, k('#9a7a5a'));
  const prof: [number, number][] = [[v1 + 0.004, Y0 + 0.148], [v1 + d * 0.55, Y0 + 0.142], [v1 + d * 0.88, Y0 + 0.126], [v1 + d + 0.012, Y0 + 0.098]];
  for (let i = 0; i < 3; i++) {
    const n = 12, w = (a1 - a0) / n;
    for (let j = 0; j < n; j++) f.quad(s, [a0 + j * w, prof[i + 1][1], prof[i + 1][0]], [a0 + (j + 1) * w, prof[i + 1][1], prof[i + 1][0]], [a0 + (j + 1) * w, prof[i][1], prof[i][0]], [a0 + j * w, prof[i][1], prof[i][0]], j % 2 ? iron2 : cream);
  }
  posts(f, a0 + 0.016, a1 - 0.016, v1 + d - 0.008, Y0 + 0.016, 0.088, 5, green, 0.01);
  detail(f, () => {
    const w = (a1 - a0 - 0.032) / 4;
    for (let i = 0; i < 4; i++) {
      const x0 = a0 + 0.016 + i * w, x1 = x0 + w, z = v1 + d - 0.008;
      emitStrut(f, s, [x0 + 0.006, Y0 + 0.07, z], [x0 + w * 0.28, Y0 + 0.096, z], 0.003, lace);
      emitStrut(f, s, [x1 - 0.006, Y0 + 0.07, z], [x1 - w * 0.28, Y0 + 0.096, z], 0.003, lace);
      f.rbox(s, x0 + 0.006, z - 0.0046, x1 - 0.006, z + 0.0046, Y0 + 0.094, 0.007, lace);
    }
    fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, 0.038, lace, 0.14, Y0);
    for (let i = 0; i < 4; i++) shrub(f, -m * 0.6 + i * m * 0.4, v1 + d + 0.06, 0.024, k('#d0557a'));
  });
  // jacaranda
  f.cyl(s, -hu * 0.7, Y0, -hv * 0.62, 0.014, 0.12, k('#6a5038'), 6, 0.01);
  for (const [du, dv, r, y] of [[0, 0, 0.085, 0.1], [0.05, 0.03, 0.06, 0.13], [-0.035, 0.045, 0.055, 0.09]]) f.dome(s, -hu * 0.7 + du, Y0 + y, -hv * 0.62 + dv, r, k('#8f6fd0'), 8, 3, 0.75);
  groundPath(f, 0, v1 + d + 0.01, 0, hv - 0.04, 0.06, k('#d8c8a8'));
  bigTrees(c);
}

/** 17. Outback station homestead: low stone house under one wide iron roof, with a windmill pump and a corrugated tank. */
function buildOutback(lot: Lot): void {
  const c = mk(lot, 16);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#c26f42'));
  const stone = k('#d3ae7c'), iron = k('#d5d8d4'), red = k('#a8452f'), wood = k('#8a6a4c'), steel = k('#8f9a9e');
  const u0 = -m * 0.62, u1 = m * 0.3, v0 = vs - m * 0.56, v1 = vs - m * 0.04;
  f.rbox(s, u0, v0, u1, v1, Y0, 0.11, stone, { top: stone });
  winRow(c, -m * 0.06, u1, v1, 2, 0.022, Y0 + 0.028, Y0 + 0.084, wood);
  winSide(c, u1, v0 + 0.02, v1 - 0.02, 2, 0.024, Y0 + 0.03, Y0 + 0.084, wood);
  door(c, -m * 0.16, v1, Y0, 0.052, 0.09, red);
  lantern(c, -m * 0.16 + 0.044, v1 + 0.02, Y0 + 0.07);
  // verandah on every side under the big roof, then the steep hipped crown
  const o = m * 0.17, e0 = u0 - o, e1 = u1 + o, w0 = v0 - o, w1 = v1 + o, yE = Y0 + 0.094, yW = Y0 + 0.13;
  f.quad(s, [e0, yE, w1], [e1, yE, w1], [u1, yW, v1], [u0, yW, v1], iron);
  f.quad(s, [e1, yE, w0], [e0, yE, w0], [u0, yW, v0], [u1, yW, v0], shade(iron, 0.82));
  f.quad(s, [e1, yE, w1], [e1, yE, w0], [u1, yW, v0], [u1, yW, v1], shade(iron, 0.9));
  f.quad(s, [e0, yE, w0], [e0, yE, w1], [u0, yW, v1], [u0, yW, v0], shade(iron, 0.86));
  pitchedRoof(f, u0, v0, u1, v1, yW + 0.001, m * 0.24, red, { kind: 'hip', overhang: 0.006, trim: iron });
  for (const pv of [w0 + 0.01, w1 - 0.01]) for (let i = 0; i < 5; i++) f.box(s, e0 + 0.01 + (i / 4) * (e1 - e0 - 0.02), Y0, pv, 0.011, 0.093, 0.011, wood);
  // gabled parlour wing pushing out past the verandah, so its lamplight is not hidden under the iron
  const ga = u0 + 0.008, gb = u0 + 0.19, gf = w1 + 0.022, gm = (ga + gb) / 2;
  f.rbox(s, ga, v1 - 0.004, gb, gf, Y0, 0.14, stone, { top: stone });
  pitchedRoof(f, ga, v1 - 0.03, gb, gf, Y0 + 0.14, 0.072, red, { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: stone, trim: iron });
  for (const du of [-0.042, 0.042]) hearth(c, gm + du, gf, 0, 1, 0.027, Y0 + 0.032, Y0 + 0.1, wood);
  hearth(c, gm, gf, 0, 1, 0.017, Y0 + 0.152, Y0 + 0.182, wood);
  lantern(c, u1 - 0.02, w1 + 0.014, Y0 + 0.07);
  lantern(c, e0 + 0.63 * (e1 - e0), w1 + 0.014, Y0 + 0.07);
  lantern(c, e1 + 0.012, v0 + 0.04, Y0 + 0.07);
  f.box(s, u0 + 0.07, Y0 + 0.14, v0 + 0.1, 0.05, 0.19, 0.05, stone, { top: k('#4a3a30') });
  // windmill
  const wx = m * 0.66, wz = vs - m * 0.5, wh = m * 0.82;
  for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) emitStrut(f, s, [wx + du * 0.06, Y0, wz + dv * 0.06], [wx + du * 0.012, Y0 + wh, wz + dv * 0.012], 0.0045, steel);
  detail(f, () => {
    for (const t of [0.3, 0.62]) {
      const r = 0.06 - 0.048 * t;
      f.rbox(s, wx - r, wz - r, wx + r, wz + r, Y0 + wh * t, 0.005, steel);
    }
  });
  const hy = Y0 + wh + 0.012, hz = wz + 0.026;
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU, b = a + 0.34;
    const p = (q: number, r: number): V3 => [wx + Math.cos(q) * r, hy + Math.sin(q) * r, hz];
    f.quad(s, p(a, 0.02), p(a, 0.09), p(b, 0.09), p(b, 0.02), i % 2 ? iron : steel);
  }
  emitStrut(f, s, [wx, hy, wz - 0.07], [wx, hy, hz + 0.004], 0.005, steel);
  f.tri(s, [wx, hy, wz - 0.07], [wx, hy + 0.045, wz - 0.12], [wx, hy - 0.045, wz - 0.12], red);
  f.tri(s, [wx, hy, wz - 0.07], [wx, hy - 0.045, wz - 0.12], [wx, hy + 0.045, wz - 0.12], red);
  // water tank on a stand, ute, gum trees
  const tx = m * 0.66, tz = vs + m * 0.14;
  for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.box(s, tx + du * 0.05, Y0, tz + dv * 0.05, 0.016, 0.06, 0.016, wood);
  f.cyl(s, tx, Y0 + 0.06, tz, 0.082, 0.1, iron, 12, 0.082, steel);
  detail(f, () => {
    for (const y of [0.08, 0.11, 0.14]) f.cyl(s, tx, Y0 + y, tz, 0.085, 0.006, steel, 12);
  });
  car(f, m * 0.1, vs + m * 0.66, true, k('#e8e2d0'), Y0);
  groundRect(f, -m * 0.3, w1 + 0.01, 0, hv - 0.04, k('#b05c36'), 2);
  detail(f, () => {
    f.tree(-hu * 0.74, hv * 0.6, 0.44, 0.89, false, Y0);
    fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, 0.026, wood, 0.26, Y0);
  });
  bigTrees(c);
}

/** 18. Cape Dutch farmhouse: whitewashed wings under black thatch, a curving centre gable, green shutters and a stoep. */
function buildCapeDutch(lot: Lot): void {
  const c = mk(lot, 17);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#86a24e'));
  const white = k('#fbf8f0'), thatch = k('#7a6848'), green = k('#2e6248'), stoep = k('#a85a40');
  const u0 = -m * 0.8, u1 = m * 0.8, v0 = vs - m * 0.52, v1 = vs - m * 0.12;
  f.rbox(s, u0, v0, u1, v1, Y0, 0.125, white, { top: white });
  pitchedRoof(f, u0, v0, u1, v1, Y0 + 0.13, m * 0.26, thatch, { kind: 'gable', ridgeU: true, overhang: 0.012, thickness: 0.028, gableWall: white, trim: shade(thatch, 0.8) });
  // end gables stand proud of the thatch
  const mid = (v0 + v1) / 2;
  for (const u of [u0 - 0.012, u1 + 0.012]) {
    f.rbox(s, u - 0.012, v0 - 0.017, u + 0.012, v1 + 0.017, Y0, 0.16, white);
    f.rbox(s, u - 0.012, mid - m * 0.13, u + 0.012, mid + m * 0.13, Y0 + 0.16, m * 0.14, white);
    f.rbox(s, u - 0.012, mid - m * 0.065, u + 0.012, mid + m * 0.065, Y0 + 0.16 + m * 0.14, m * 0.1, white);
  }
  // centre gable with scrolls
  const gv = v1 + 0.034, g = m * 0.25, y = Y0 + 0.13;
  f.rbox(s, -g, v1 - 0.02, g, gv, Y0, 0.13, white, { top: white });
  const prof: [number, number][] = [[g, y], [g * 1.06, y + m * 0.07], [g * 0.72, y + m * 0.09], [g * 0.56, y + m * 0.2], [g * 0.5, y + m * 0.27], [g * 0.22, y + m * 0.33], [0, y + m * 0.36], [-g * 0.22, y + m * 0.33], [-g * 0.5, y + m * 0.27], [-g * 0.56, y + m * 0.2], [-g * 0.72, y + m * 0.09], [-g * 1.06, y + m * 0.07], [-g, y]];
  fan(f, prof, gv, white);
  detail(f, () => {
    for (let i = 0; i < prof.length - 1; i++) emitStrut(f, s, [prof[i][0], prof[i][1], gv], [prof[i + 1][0], prof[i + 1][1], gv], 0.006, k('#e4dfd0'));
  });
  win(c, 0, gv, 0, 1, 0.024, y + m * 0.08, y + m * 0.21, green);
  door(c, 0, gv, Y0 + 0.02, 0.07, 0.088, green);
  f.dome(s, 0, Y0 + 0.108, gv + 0.008, 0.032, k('#cfe0d8'), 8, 2, 0.5);
  lantern(c, g - 0.02, gv + 0.022, Y0 + 0.084);
  for (const cu of [-0.62, -0.4, 0.4, 0.62]) {
    win(c, cu * m, v1, 0, 1, 0.024, Y0 + 0.038, Y0 + 0.096, white);
    for (const sg of [-1, 1]) f.face(s, cu * m + sg * 0.042, v1, 0, 1, -0.011, 0.011, Y0 + 0.032, Y0 + 0.102, green, 0, 0.004);
  }
  // stoep with end seats
  f.rbox(s, u0 + 0.02, v1 + 0.004, u1 - 0.02, v1 + 0.1, Y0, 0.02, stoep, { top: shade(stoep, 1.2) });
  for (const sg of [-1, 1]) f.rbox(s, sg * m * 0.74 - 0.018, v1 + 0.012, sg * m * 0.74 + 0.018, v1 + 0.092, Y0 + 0.02, 0.034, white, { top: stoep });
  // vineyard rows and an oak
  for (const [a, b] of [[-hu + 0.07, -0.07], [0.07, hu - 0.07]]) cropBed(f, a, v1 + 0.17, b, hv - 0.06, k('#8a6440'), k('#5f8a34'), c.big ? 7 : 4);
  groundPath(f, 0, v1 + 0.1, 0, hv - 0.04, 0.08, k('#d6c6a2'));
  detail(f, () => {
    f.tree(-hu * 0.72, -hv * 0.74, 0.56, 0.93, false, Y0);
    f.tree(hu * 0.74, -hv * 0.7, 0.4, 0.95, true, Y0);
  });
  bigTrees(c);
}

/** Steep concave Thai roof with flared eaves, bargeboards and pointed finials; ridge runs along v. */
function thaiRoof(f: F, u0: number, u1: number, v0: number, v1: number, y: number, h: number, tile: RGB, wall: RGB, trim: RGB): void {
  const s = f.b.s, um = (u0 + u1) / 2, hw = (u1 - u0) / 2 + 0.028;
  const prof: [number, number][] = [[hw, y - 0.008], [hw * 0.66, y + h * 0.2], [hw * 0.34, y + h * 0.54], [0, y + h]];
  const e0 = v0 - 0.02, e1 = v1 + 0.02;
  for (let i = 0; i < 3; i++) {
    const [a, ya] = prof[i], [b, yb] = prof[i + 1];
    f.quad(s, [um + a, ya, e1], [um + a, ya, e0], [um + b, yb, e0], [um + b, yb, e1], i % 2 ? shade(tile, 0.92) : tile);
    f.quad(s, [um - a, ya, e0], [um - a, ya, e1], [um - b, yb, e1], [um - b, yb, e0], i % 2 ? shade(tile, 0.8) : shade(tile, 0.86));
    emitStrut(f, s, [um + a, ya + 0.004, e1], [um + b, yb + 0.004, e1], 0.006, trim);
    emitStrut(f, s, [um - a, ya + 0.004, e1], [um - b, yb + 0.004, e1], 0.006, trim);
  }
  // gable end walls
  for (const [v, front] of [[v1, true], [v0, false]] as const) {
    const a: V3 = [u0, y, v], b: V3 = [u1, y, v], t: V3 = [um, y + h - 0.012, v];
    if (front) f.tri(s, a, b, t, wall);
    else f.tri(s, b, a, t, wall);
  }
  for (const v of [e0, e1]) f.cyl(s, um, y + h - 0.006, v, 0.007, 0.052, trim, 5, 0);
  for (const sg of [-1, 1]) emitStrut(f, s, [um + sg * hw, y - 0.004, e1], [um + sg * (hw + 0.022), y + 0.026, e1], 0.004, trim);
}

/** 19. Central Thai teak house: pavilions on stilts around a shared deck, steep flared roofs and a spirit house. */
function buildThai(lot: Lot): void {
  const c = mk(lot, 18);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#6f9e4a'));
  const teak = k('#9a5a32'), teak2 = k('#834a28'), tile = k('#7c3326'), trim = k('#e2ba62'), dark = k('#4c3020');
  const u0 = -m * 0.78, u1 = m * 0.78, v0 = vs - m * 0.72, v1 = vs + m * 0.3, fy = Y0 + 0.08;
  for (const pu of [u0 + 0.02, u0 / 3, u1 / 3, u1 - 0.02]) for (const pv of [v0 + 0.02, (v0 + v1) / 2, v1 - 0.02]) f.cyl(s, pu, Y0, pv, 0.011, 0.082, dark, 6);
  f.rbox(s, u0, v0, u1, v1, fy, 0.018, teak2, { top: k('#b47a4a') });
  const py = fy + 0.018;
  const pav = (a: number, b: number, p: number, q: number, h: number, rh: number): void => {
    stripes(f, a, p, b, q, py, h, teak, teak2, teak, 0.026);
    thaiRoof(f, a, b, p, q, py + h, rh, tile, teak2, trim);
    winRow(c, a + 0.012, b - 0.012, q, 2, 0.02, py + 0.026, py + h - 0.016, dark);
  };
  pav(-m * 0.72, -m * 0.12, v0 + 0.03, v0 + m * 0.44, 0.095, m * 0.34);
  pav(m * 0.1, m * 0.68, v0 + 0.03, v0 + m * 0.6, 0.085, m * 0.28);
  lantern(c, -m * 0.06, v0 + m * 0.3, py + 0.06);
  // deck rail, big water jar, potted frangipani
  detail(f, () => {
    for (let i = 0; i <= 10; i++) f.box(s, u0 + 0.01 + (i / 10) * (u1 - u0 - 0.02), py, v1 - 0.008, 0.007, 0.032, 0.007, dark);
    f.rbox(s, u0 + 0.008, v1 - 0.012, u1 - 0.008, v1 - 0.004, py + 0.032, 0.006, trim);
    f.cyl(s, -m * 0.5, py, vs + m * 0.1, 0.03, 0.042, k('#7a4a2c'), 8, 0.022);
    f.cyl(s, m * 0.46, py, vs + m * 0.14, 0.02, 0.024, k('#a85a3a'), 7);
    f.dome(s, m * 0.46, py + 0.024, vs + m * 0.14, 0.036, k('#4f8f3a'), 7, 3, 1);
  });
  // stair down
  for (let i = 0; i < 4; i++) f.rbox(s, -0.06, v1 + 0.004 + i * 0.03, 0.06, v1 + 0.034 + i * 0.03, Y0, 0.08 - i * 0.02, i % 2 ? teak : teak2, { top: k('#b47a4a') });
  // spirit house and palms, pond
  const sx = hu * 0.72, sz = hv * 0.7;
  f.box(s, sx, Y0, sz, 0.016, 0.085, 0.016, k('#e8e0cc'));
  f.box(s, sx, Y0 + 0.085, sz, 0.052, 0.036, 0.046, trim);
  pitchedRoof(f, sx - 0.028, sz - 0.025, sx + 0.028, sz + 0.025, Y0 + 0.125, 0.035, k('#b8402c'), { kind: 'gable', ridgeU: false, overhang: 0.006, trim, gableWall: trim });
  f.rbox(s, -hu + 0.06, hv * 0.56, -0.12, hv - 0.06, Y0, 0.006, k('#4a86a0'));
  detail(f, () => {
    for (const [du, dv] of [[0.35, 0.35], [0.7, 0.6], [0.55, 0.8]]) f.cyl(s, -hu + 0.06 + (hu - 0.18) * du, Y0 + 0.006, hv * 0.56 + (hv * 0.44 - 0.06) * dv, 0.018, 0.004, k('#4f8f3a'), 6);
  });
  palm(c, -hu * 0.84, -hv * 0.72, 0.3);
  palm(c, hu * 0.84, -hv * 0.6, 0.25);
  bigTrees(c);
}

/** 20. Minangkabau rumah gadang (West Sumatra): a stilted long house whose black fibre roof rises in stacked horns. */
function buildGadang(lot: Lot): void {
  const c = mk(lot, 19);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#739c48'));
  const wood = k('#8c3426'), carve = k('#d9a530'), green = k('#2f6b4a'), black = k('#4d4440'), tin = k('#dcd8cc'), dark = k('#4a2c20');
  const L = m * 0.66, D = m * 0.24, vc = vs - m * 0.22, fy = Y0 + 0.07;
  for (let i = 0; i < 7; i++) for (const sg of [-1, 1]) f.box(s, -L + 0.02 + (i / 6) * (2 * L - 0.04), Y0, vc + sg * (D - 0.02), 0.016, 0.07, 0.016, dark);
  f.rbox(s, -L, vc - D, L, vc + D, fy, 0.11, wood, { top: black });
  const vf = vc + D;
  winRow(c, -L, -m * 0.12, vf, 3, 0.022, fy + 0.03, fy + 0.078, carve);
  winRow(c, m * 0.12, L, vf, 3, 0.022, fy + 0.03, fy + 0.078, carve);
  for (const [y, col] of [[fy + 0.006, carve], [fy + 0.09, green]] as const) f.face(s, 0, vf, 0, 1, -L, L, y, y + 0.014, col, 0, 0.003);
  door(c, 0, vf, fy, 0.064, 0.086, dark);
  lantern(c, 0.05, vf + 0.022, fy + 0.062);
  // horned roofs: three nested saddles, each shorter and higher than the last
  const saddle = (len: number, dep: number, eave: number, ridge: number, rise: number): void => {
    const n = 10;
    const q = (u: number): number => Math.pow(Math.abs(u) / len, 2.4);
    for (let i = 0; i < n; i++) {
      const ua = -len + (2 * len * i) / n, ub = -len + (2 * len * (i + 1)) / n;
      const ea = eave + rise * 0.45 * q(ua), eb = eave + rise * 0.45 * q(ub), ra = ridge + rise * q(ua), rb = ridge + rise * q(ub);
      f.quad(s, [ua, ea, vc + dep], [ub, eb, vc + dep], [ub, rb, vc], [ua, ra, vc], i % 2 ? black : shade(black, 1.14));
      f.quad(s, [ub, eb, vc - dep], [ua, ea, vc - dep], [ua, ra, vc], [ub, rb, vc], shade(black, i % 2 ? 0.8 : 0.9));
      emitStrut(f, s, [ua, ea, vc + dep], [ub, eb, vc + dep], 0.004, tin);
    }
    for (const sg of [-1, 1]) {
      const a: V3 = [sg * len, eave + rise * 0.45, vc + dep], b: V3 = [sg * len, eave + rise * 0.45, vc - dep], t: V3 = [sg * len, ridge + rise, vc];
      if (sg > 0) f.tri(s, a, b, t, wood);
      else f.tri(s, b, a, t, wood);
      f.cyl(f.b.m, sg * len, ridge + rise - 0.008, vc, 0.008, 0.06, tin, 5, 0);
    }
  };
  saddle(L + 0.05, D + 0.04, fy + 0.11, fy + 0.19, m * 0.2);
  saddle(L * 0.62, D * 0.72, fy + 0.162, fy + 0.235, m * 0.21);
  saddle(L * 0.3, D * 0.46, fy + 0.213, fy + 0.278, m * 0.2);
  // porch with its own pointed hood and stair
  f.rbox(s, -0.07, vf + 0.004, 0.07, vf + 0.08, Y0, 0.07, dark, { top: wood });
  posts(f, -0.064, 0.064, vf + 0.074, fy, 0.085, 2, carve);
  thaiRoof(f, -0.066, 0.066, vf + 0.03, vf + 0.08, fy + 0.088, 0.078, black, wood, tin);
  for (let i = 0; i < 3; i++) f.rbox(s, -0.045, vf + 0.084 + i * 0.026, 0.045, vf + 0.11 + i * 0.026, Y0, 0.06 - i * 0.02, carve);
  // rice barns (rangkiang)
  for (const sg of [-1, 1]) {
    const bu = sg * m * 0.52, bv = vs + m * 0.56;
    for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.box(s, bu + du * 0.032, Y0, bv + dv * 0.028, 0.012, 0.052, 0.012, dark);
    frustum(f, bu - 0.044, bv - 0.038, bu + 0.044, bv + 0.038, Y0 + 0.052, 0.062, -0.014, wood, carve);
    thaiRoof(f, bu - 0.058, bu + 0.058, bv - 0.042, bv + 0.042, Y0 + 0.118, 0.07, black, green, tin);
  }
  groundPath(f, 0, vf + 0.16, 0, hv - 0.04, 0.08, k('#c8b08a'));
  palm(c, -hu * 0.85, -hv * 0.74, 0.28);
  palm(c, hu * 0.85, -hv * 0.74, 0.22);
  bigTrees(c);
}

/** 21. Newari house (Kathmandu valley): three storeys of red brick, carved timber lattice windows and a strutted tile roof. */
function buildNewari(lot: Lot): void {
  const c = mk(lot, 20);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#b88a68'));
  const brick = k('#a84a34'), wood = k('#5c3a26'), wood2 = k('#8a5a34'), tile = k('#8e5a40'), gold = k('#e2b23a'), stone = k('#9a948a');
  const u0 = -m * 0.5, u1 = m * 0.5, v0 = vs - m * 0.62, v1 = vs - m * 0.06, fh = 0.085;
  f.rbox(s, u0 - 0.016, v0 - 0.016, u1 + 0.016, v1 + 0.026, Y0, 0.018, stone);
  const b = Y0 + 0.018;
  for (let i = 0; i < 3; i++) {
    f.rbox(s, u0, v0, u1, v1, b + i * fh, fh - 0.01, brick);
    f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, b + i * fh + fh - 0.01, 0.01, wood2);
    winSide(c, u1, v0 + 0.03, v1 - 0.03, 2, 0.022, b + i * fh + 0.022, b + i * fh + 0.06, wood);
  }
  // ground floor colonnaded shop, lattice windows above
  posts(f, -m * 0.26, m * 0.26, v1 + 0.014, b, fh - 0.01, 4, wood, 0.02);
  door(c, 0, v1, b, 0.05, 0.064, wood);
  lantern(c, m * 0.38, v1 + 0.022, b + 0.052);
  for (const cu of [-0.36, 0.36]) win(c, cu * m, v1, 0, 1, 0.028, b + fh + 0.018, b + fh + 0.062, wood);
  winRow(c, -m * 0.2, m * 0.2, v1, 2, 0.028, b + fh + 0.016, b + fh + 0.064, wood);
  // projecting carved window on the top floor
  const t = b + fh * 2;
  f.rbox(s, -m * 0.3, v1 - 0.01, m * 0.3, v1 + 0.04, t + 0.008, fh - 0.022, wood, { top: wood2 });
  winRow(c, -m * 0.29, m * 0.29, v1 + 0.04, 5, m * 0.037, t + 0.018, t + 0.056, gold);
  for (const cu of [-0.4, 0.4]) win(c, cu * m, v1, 0, 1, 0.022, t + 0.022, t + 0.058, wood);
  const ry = b + fh * 3 + 0.004;
  for (const pu of [u0 + 0.014, -m * 0.34, m * 0.34, u1 - 0.014]) emitStrut(f, s, [pu, ry - 0.062, v1 + 0.008], [pu, ry - 0.002, v1 + 0.085], 0.007, wood2);
  for (const pv of [v0 + 0.03, v1 - 0.03]) emitStrut(f, s, [u1 + 0.008, ry - 0.062, pv], [u1 + 0.085, ry - 0.002, pv], 0.007, wood2);
  const top = pitchedRoof(f, u0 - 0.03, v0 - 0.03, u1 + 0.03, v1 + 0.03, ry, m * 0.24, tile, { kind: 'hip', overhang: 0.06, thickness: 0.018, trim: wood });
  f.cyl(f.b.m, 0, top - 0.006, (v0 + v1) / 2, 0.016, 0.024, gold, 7, 0.008);
  f.cyl(f.b.m, 0, top + 0.018, (v0 + v1) / 2, 0.006, 0.03, gold, 6, 0);
  // courtyard shrine and drying pots
  const cz = vs + m * 0.48;
  f.rbox(s, -0.06, cz - 0.06, 0.06, cz + 0.06, Y0, 0.022, stone, { top: shade(stone, 1.12) });
  f.rbox(s, -0.038, cz - 0.038, 0.038, cz + 0.038, Y0 + 0.022, 0.03, k('#eae4d6'));
  f.dome(s, 0, Y0 + 0.052, cz, 0.034, k('#f4f0e4'), 10, 4, 0.9);
  f.cyl(s, 0, Y0 + 0.08, cz, 0.012, 0.04, gold, 6, 0);
  detail(f, () => {
    for (let i = 0; i < 5; i++) f.cyl(s, -hu * 0.74 + (i % 2) * 0.05, Y0, vs + m * (0.2 + i * 0.13), 0.02, 0.026, k(i % 2 ? '#b25c38' : '#96462c'), 7, 0.012);
    for (let i = 0; i < 8; i++) f.flat(s, m * 0.3, vs + m * 0.24 + i * 0.022, m * 0.7, vs + m * 0.256 + i * 0.022, Y0 + 0.003, k(i % 2 ? '#d8b04a' : '#c99a36'));
    f.tree(-hu * 0.76, -hv * 0.66, 0.44, 0.97, false, Y0);
  });
  groundPath(f, 0, v1 + 0.03, 0, cz - 0.064, 0.07, stone);
  bigTrees(c);
}

/** 22. Ladakhi house (trans-Himalaya): battered white walls, black tapered window frames, a flat roof stacked with firewood. */
function buildLadakh(lot: Lot): void {
  const c = mk(lot, 21);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#c4ae86'));
  const white = k('#f7f3e8'), red = k('#8c2f26'), black = k('#2f2822'), wood = k('#a0683a'), brush = k('#8a7248');
  const u0 = -m * 0.66, u1 = m * 0.5, v0 = vs - m * 0.66, v1 = vs - m * 0.06, h = 0.2;
  frustum(f, u0, v0, u1, v1, Y0, h, 0.028, white);
  const y = Y0 + h;
  const r0 = u0 + 0.028, r1 = u1 - 0.028, s0 = v0 + 0.028, s1 = v1 - 0.028;
  f.rbox(s, r0 - 0.008, s0 - 0.008, r1 + 0.008, s1 + 0.008, y, 0.024, red, { top: k('#b09a74') });
  // upper room on the back half
  const uy = y + 0.024;
  frustum(f, r0 + 0.02, s0 + 0.02, -m * 0.02, s0 + (s1 - s0) * 0.62, uy, 0.09, 0.008, white);
  f.rbox(s, r0 + 0.022, s0 + 0.022, -m * 0.022, s0 + (s1 - s0) * 0.62 - 0.002, uy + 0.09, 0.02, red, { top: k('#b09a74') });
  win(c, (r0 + 0.02 - m * 0.02) / 2, s0 + (s1 - s0) * 0.62 - 0.004, 0, 1, 0.045, uy + 0.026, uy + 0.066, black);
  // front windows with tapered black surrounds and timber hoods
  const window = (cu: number, wy: number, hw: number, hh: number): void => {
    const t = (wy - Y0) / h, fv = v1 - 0.028 * t + 0.0012, tv = v1 - 0.028 * ((wy + hh - Y0) / h) + 0.0012;
    f.quad(s, [cu - hw - 0.018, wy - 0.008, fv + 0.002], [cu + hw + 0.018, wy - 0.008, fv + 0.002], [cu + hw + 0.006, wy + hh + 0.008, tv + 0.002], [cu - hw - 0.006, wy + hh + 0.008, tv + 0.002], black);
    win(c, cu, fv + 0.002, 0, 1, hw, wy, wy + hh);
    f.rbox(s, cu - hw - 0.016, tv - 0.012, cu + hw + 0.016, tv + 0.022, wy + hh + 0.01, 0.01, wood, { top: red });
  };
  for (const cu of [-0.42, -0.08, 0.26]) window(cu * m, Y0 + 0.11, 0.032, 0.052);
  window(-m * 0.42, Y0 + 0.03, 0.022, 0.034);
  window(m * 0.26, Y0 + 0.03, 0.022, 0.034);
  door(c, -m * 0.08, v1 - 0.006, Y0, 0.054, 0.078, wood);
  lantern(c, -m * 0.08 + 0.046, v1 + 0.014, Y0 + 0.05);
  // firewood and fodder along the parapet, prayer poles
  detail(f, () => {
    for (let i = 0; i < 12; i++) f.box(s, r0 + 0.024 + (i / 11) * (r1 - r0 - 0.048), uy, s1 - 0.022, 0.026, 0.022 + hash01(i, c.seed, 5051) * 0.02, 0.03, shade(brush, 0.85 + 0.3 * hash01(i, 2, 5051)));
    for (let i = 0; i < 6; i++) f.box(s, r1 - 0.022, uy, s0 + 0.03 + i * ((s1 - s0 - 0.1) / 6), 0.03, 0.03, Math.min(0.028, ((s1 - s0 - 0.1) / 6) * 0.9), shade(brush, 0.9 + 0.2 * (i % 2)));
  });
  for (const [pu, pv] of [[r1 - 0.03, s0 + 0.03], [r0 + 0.03, s1 - 0.06]]) {
    f.box(s, pu, uy, pv, 0.009, 0.12, 0.009, wood);
    f.rbox(s, pu + 0.005, pv - 0.002, pu + 0.042, pv + 0.002, uy + 0.066, 0.05, k(pu > 0 ? '#f2c230' : '#2f6fc4'));
  }
  flags(c, [r1 - 0.03, uy + 0.118, s0 + 0.03], [hu * 0.84, Y0 + 0.14, hv * 0.62], 8);
  f.box(s, hu * 0.84, Y0, hv * 0.62, 0.012, 0.14, 0.012, wood);
  // chorten, barley terraces, poplars
  const sx = m * 0.66, sz = vs + m * 0.14;
  f.rbox(s, sx - 0.05, sz - 0.05, sx + 0.05, sz + 0.05, Y0, 0.032, white);
  f.rbox(s, sx - 0.036, sz - 0.036, sx + 0.036, sz + 0.036, Y0 + 0.032, 0.022, white);
  f.dome(s, sx, Y0 + 0.054, sz, 0.033, white, 8, 4, 1.2);
  f.cyl(s, sx, Y0 + 0.09, sz, 0.012, 0.055, red, 6, 0);
  cropBed(f, -hu + 0.07, vs + m * 0.3, -0.09, hv - 0.07, k('#8a6c4a'), k('#c9c04a'), 4);
  f.rbox(s, -hu + 0.05, hv - 0.062, -0.08, hv - 0.042, Y0, 0.026, k('#a39a88'), { top: k('#bdb4a0') });
  groundPath(f, -m * 0.08, v1 + 0.02, 0, hv - 0.04, 0.06, k('#d9c9a4'));
  for (const [pu, ph] of [[-0.82, 0.2], [-0.62, 0.15]] as const) {
    f.cyl(s, pu * hu, Y0, -hv * 0.82, 0.007, ph * 0.5, wood, 5);
    f.cyl(s, pu * hu, Y0 + ph * 0.4, -hv * 0.82, 0.032, ph, k('#8db048'), 7, 0);
  }
  bigTrees(c, true);
}

/** 23. Chiloe palafito (Chile): a shingle-clad double-gabled house on tall stilts over the tide, with deck and rowboat. */
function buildPalafito(lot: Lot): void {
  const c = mk(lot, 22);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#3d708e'));
  groundRect(f, -hu + 0.04, -hv + 0.04, hu - 0.04, -hv * 0.56, k('#7a9a4a'), 2);
  const body = k(c.pk(['#d9563c', '#2f8a8c', '#e2a530'], 1)), trim = k('#f6f1e4'), roof = k('#6a5a50'), pile = k('#6f543c'), deck = k('#a4825a');
  const u0 = -m * 0.68, u1 = m * 0.68, v0 = vs - m * 0.52, v1 = vs + m * 0.18, fy = Y0 + 0.115;
  for (let i = 0; i < 5; i++) {
    const pu = u0 + 0.025 + (i / 4) * (u1 - u0 - 0.05);
    for (const pv of [v0 + 0.03, (v0 + v1) / 2, v1 - 0.01, v1 + m * 0.2]) f.cyl(s, pu, Y0, pv, 0.012, 0.115, pile, 6);
    detail(f, () => emitStrut(f, s, [pu, Y0 + 0.01, v1 + m * 0.2], [pu + 0.05 * (i < 2 ? 1 : -1), fy - 0.01, v1 + m * 0.2], 0.004, pile));
  }
  f.rbox(s, u0 - 0.02, v0, u1 + 0.02, v1 + m * 0.23, fy - 0.014, 0.022, deck, { top: shade(deck, 1.14) });
  const y = fy + 0.008;
  courseWalls(f, u0, v0, u1, v1, y, 0.14, [body, shade(body, 0.8), shade(body, 1.14)], roof, 0.018);
  winRow(c, u0 + 0.02, u1 - 0.02, v1 + 0.0015, 4, 0.028, y + 0.078, y + 0.122, trim);
  winRow(c, u0 + 0.02, -m * 0.08, v1 + 0.0015, 2, 0.028, y + 0.022, y + 0.06, trim);
  winSide(c, u1 + 0.0015, v0 + 0.03, v1 - 0.03, 2, 0.03, y + 0.07, y + 0.116, trim);
  door(c, m * 0.32, v1, y, 0.062, 0.068, trim);
  lantern(c, m * 0.32 + 0.048, v1 + 0.022, y + 0.048);
  pitchedRoof(f, u0, v0, -0.006, v1, y + 0.146, m * 0.3, roof, { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: body, trim });
  pitchedRoof(f, 0.022, v0, u1, v1, y + 0.146, m * 0.23, shade(roof, 1.2), { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: shade(body, 1.14), trim });
  win(c, -m * 0.34, v1, 0, 1, 0.022, y + 0.162, y + 0.205, trim);
  detail(f, () => {
    for (let i = 0; i <= 9; i++) f.box(s, u0 + (i / 9) * (u1 - u0), y, v1 + m * 0.22, 0.008, 0.036, 0.008, trim);
    f.rbox(s, u0 - 0.008, v1 + m * 0.22 - 0.004, u1 + 0.008, v1 + m * 0.22 + 0.004, y + 0.036, 0.007, trim);
  });
  // boat and boardwalk back to shore
  const bz = hv * 0.76;
  f.rbox(s, -m * 0.34, bz - 0.032, m * 0.02, bz + 0.032, Y0, 0.028, k('#f0ead8'), { top: k('#8a5a38') });
  f.tri(s, [m * 0.02, Y0 + 0.028, bz - 0.032], [m * 0.02, Y0 + 0.028, bz + 0.032], [m * 0.16, Y0 + 0.044, bz], k('#c0392b'));
  for (const sg of [-1, 1]) f.rbox(s, sg * (u1 + 0.02) - 0.028, -hv * 0.6, sg * (u1 + 0.02) + 0.028, v0 - 0.004, Y0 + 0.02, 0.012, deck);
  detail(f, () => {
    f.tree(-hu * 0.7, -hv * 0.76, 0.42, 0.14, true, Y0);
    f.tree(hu * 0.68, -hv * 0.76, 0.46, 0.18, true, Y0);
  });
  if (c.big) palm(c, hu * 0.8, -hv * 0.7, 0.2);
}

/** 24. Valparaiso hill house (Chile): bright corrugated-iron boxes stepped up retaining walls with a crooked stair. */
function buildValparaiso(lot: Lot): void {
  const c = mk(lot, 23);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#a8977a'));
  const sets = [['#f2c12e', '#2f8fb0'], ['#d9493a', '#f2e6c8'], ['#3aa08a', '#e88a3a']] as const;
  const set = c.pk(sets, 1);
  const a = k(set[0]), b = k(set[1]), trim = k('#fbf7ec'), wall = k('#8f887c'), roof = k('#7a8086');
  // terraces
  f.rbox(s, -m * 0.84, vs - m * 0.82, m * 0.84, vs - m * 0.26, Y0, 0.12, wall, { top: shade(wall, 1.15) });
  f.rbox(s, -m * 0.84, vs - m * 0.256, m * 0.3, vs + m * 0.24, Y0, 0.052, shade(wall, 0.92), { top: shade(wall, 1.1) });
  // lower house
  const l0 = vs - m * 0.24, l1 = vs + m * 0.16, ly = Y0 + 0.052;
  stripes(f, -m * 0.76, l0, m * 0.02, l1, ly, 0.11, a, shade(a, 0.84), roof, 0.026);
  pitchedRoof(f, -m * 0.76, l0, m * 0.02, l1, ly + 0.114, m * 0.17, roof, { kind: 'gable', ridgeU: false, overhang: 0.02, gableWall: a, trim });
  winRow(c, -m * 0.72, -m * 0.3, l1, 2, 0.028, ly + 0.04, ly + 0.085, trim);
  door(c, -m * 0.14, l1, ly, 0.05, 0.08, b);
  lantern(c, -m * 0.14 + 0.044, l1 + 0.022, ly + 0.066);
  // upper house, taller, with a projecting bay and parapet
  const u0 = -m * 0.2, u1 = m * 0.74, t0 = vs - m * 0.76, t1 = vs - m * 0.34, uy = Y0 + 0.12;
  stripes(f, u0, t0, u1, t1, uy, 0.19, b, shade(b, 0.84), roof, 0.026);
  f.rbox(s, u0 - 0.01, t0 - 0.01, u1 + 0.01, t1 + 0.01, uy + 0.19, 0.016, trim, { top: roof });
  f.rbox(s, m * 0.14, t1 - 0.004, m * 0.46, t1 + 0.05, uy + 0.07, 0.1, a, { top: trim });
  winRow(c, m * 0.15, m * 0.45, t1 + 0.05, 3, m * 0.038, uy + 0.092, uy + 0.148, trim);
  for (const cu of [0.0, 0.6]) {
    win(c, cu * m, t1, 0, 1, 0.026, uy + 0.11, uy + 0.158, trim);
    win(c, cu * m, t1, 0, 1, 0.026, uy + 0.024, uy + 0.064, trim);
  }
  winSide(c, u1, t0 + 0.03, t1 - 0.03, 2, 0.028, uy + 0.092, uy + 0.148, trim);
  f.rbox(s, u0 + 0.05, t0 + 0.04, u0 + 0.19, t0 + 0.16, uy + 0.206, 0.06, a, { top: roof });
  // painted stair up the terraces
  for (let i = 0; i < 6; i++) f.rbox(s, m * 0.36, vs + m * 0.24 - (i + 1) * 0.036, m * 0.6, vs + m * 0.24 - i * 0.036, Y0, 0.02 * (i + 1), k(['#d9493a', '#f2c12e', '#3aa08a'][i % 3]));
  detail(f, () => {
    for (let i = 0; i <= 8; i++) f.box(s, -m * 0.82 + i * m * 0.138, ly, vs + m * 0.225, 0.007, 0.03, 0.007, trim);
    f.rbox(s, -m * 0.83, vs + m * 0.219, m * 0.29, vs + m * 0.231, ly + 0.03, 0.006, trim);
    // washing line
    emitStrut(f, s, [-m * 0.74, Y0 + 0.19, vs - m * 0.52], [-m * 0.28, Y0 + 0.19, vs - m * 0.52], 0.0015, roof);
    for (let i = 0; i < 4; i++) f.face(s, -m * 0.68 + i * m * 0.11, vs - m * 0.52, 0, 1, -0.018, 0.018, Y0 + 0.146, Y0 + 0.188, k(['#f4f1e8', '#d9493a', '#2f8fb0', '#f2c12e'][i]), 0, 0.002);
    for (const pu of [-m * 0.74, -m * 0.28]) f.box(s, pu, Y0 + 0.12, vs - m * 0.52, 0.007, 0.072, 0.007, roof);
    f.tree(-hu * 0.74, hv * 0.66, 0.38, 0.22, false, Y0);
  });
  groundPath(f, m * 0.48, vs + m * 0.25, 0.02, hv - 0.04, 0.08, k('#c8b99c'));
  bigTrees(c);
}

/** 25. Cusco house: white upper walls on a fitted Inca stone plinth, carved blue balconies and clay bulls on the ridge. */
function buildCusco(lot: Lot): void {
  const c = mk(lot, 24);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#b2a48c'));
  const stone = k('#8a847a'), white = k('#f6f1e2'), blue = k('#2463a8'), tile = k('#b4563a'), dark = k('#463428');
  const u0 = -m * 0.72, u1 = m * 0.72, v0 = vs - m * 0.6, v1 = vs - m * 0.02;
  frustum(f, u0 - 0.014, v0 - 0.014, u1 + 0.014, v1 + 0.014, Y0, 0.1, 0.012, stone, shade(stone, 1.15));
  // fitted polygonal blocks
  detail(f, () => {
    for (let row = 0; row < 3; row++) {
      let pu = u0 + 0.004;
      for (let i = 0; pu < u1 - 0.05; i++) {
        const w = 0.05 + hash01(row, i, 5052) * 0.045;
        const end = Math.min(pu + w, u1 - 0.004);
        const yy = Y0 + 0.004 + row * 0.031, fv = v1 + 0.0155 - (row * 0.031 * 0.012) / 0.1;
        f.face(s, (pu + end) / 2, fv, 0, 1, -(end - pu) / 2 + 0.003, (end - pu) / 2 - 0.003, yy, yy + 0.026, shade(stone, 0.82 + 0.42 * hash01(i, row, 5053)), 0, 0.002);
        pu = end;
      }
    }
  });
  const y = Y0 + 0.1;
  f.rbox(s, u0, v0, u1, v1, y, 0.13, white, { top: white });
  // trapezoid Inca doorway
  const dv = v1 + 0.022;
  f.quad(s, [-0.045, Y0, dv], [0.045, Y0, dv], [0.03, Y0 + 0.092, dv], [-0.03, Y0 + 0.092, dv], dark);
  lantern(c, 0.066, v1 + 0.024, Y0 + 0.064);
  for (const sg of [-1, 1]) {
    const cu = sg * m * 0.38, bw = m * 0.2;
    f.rbox(s, cu - bw, v1 - 0.006, cu + bw, v1 + 0.05, y + 0.016, 0.014, blue);
    f.rbox(s, cu - bw + 0.008, v1 - 0.006, cu + bw - 0.008, v1 + 0.04, y + 0.03, 0.082, blue, { top: blue });
    winRow(c, cu - bw + 0.012, cu + bw - 0.012, v1 + 0.04, 3, m * 0.042, y + 0.054, y + 0.098, dark);
    f.rbox(s, cu - bw - 0.008, v1 - 0.006, cu + bw + 0.008, v1 + 0.058, y + 0.112, 0.012, dark, { top: tile });
    detail(f, () => {
      for (let i = 0; i <= 4; i++) f.box(s, cu - bw + 0.012 + (i * (2 * bw - 0.024)) / 4, y - 0.006, v1 + 0.032, 0.012, 0.022, 0.012, dark);
    });
  }
  win(c, 0, v1, 0, 1, 0.026, y + 0.046, y + 0.096, blue);
  winSide(c, u1, v0 + 0.04, v1 - 0.04, 2, 0.028, y + 0.046, y + 0.096, blue);
  const top = pitchedRoof(f, u0, v0, u1, v1, y + 0.136, m * 0.24, tile, { kind: 'gable', ridgeU: true, overhang: 0.04, thickness: 0.018, gableWall: white, trim: dark });
  const mid = (v0 + v1) / 2;
  for (const sg of [-1, 1]) {
    f.box(s, sg * 0.028, top + 0.004, mid, 0.028, 0.018, 0.016, k('#c86a3a'));
    f.box(s, sg * 0.04, top + 0.018, mid, 0.012, 0.016, 0.02, k('#c86a3a'));
    f.box(s, sg * 0.018, top, mid, 0.006, 0.006, 0.012, dark);
  }
  f.box(s, 0, top, mid, 0.008, 0.05, 0.008, dark);
  f.rbox(s, -0.022, mid - 0.003, 0.022, mid + 0.003, top + 0.032, 0.007, dark);
  // cobbles, geranium pots, stone jars
  groundRect(f, -hu + 0.06, v1 + 0.07, hu - 0.06, hv - 0.06, k('#9c9282'), 1);
  stepStones(f, 0, v1 + 0.08, 0, hv - 0.07, 5, k('#c4bba8'), 0.03);
  detail(f, () => {
    for (let i = 0; i < 6; i++) {
      const pu = (i < 3 ? -1 : 1) * m * (0.2 + (i % 3) * 0.22);
      f.cyl(s, pu, Y0 + 0.002, v1 + 0.1, 0.02, 0.024, k('#a85a38'), 7, 0.024);
      f.dome(s, pu, Y0 + 0.026, v1 + 0.1, 0.022, k(i % 2 ? '#d8324a' : '#e2588a'), 6, 2, 0.9);
    }
    f.tree(hu * 0.76, -hv * 0.62, 0.4, 0.26, true, Y0);
  });
  bigTrees(c);
}

/** 26. Old Tbilisi house: brick under tile, wrapped in two tiers of lacy carved balconies with an outside spiral stair. */
function buildTbilisi(lot: Lot): void {
  const c = mk(lot, 25);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#a89e8a'));
  const brick = k('#b5704a'), tile = k('#8c4436'), lace = k(c.pk(['#3f9a98', '#ece6d2', '#5f86b8'], 1)), white = k('#f4efe2'), dark = k('#4c3428');
  const u0 = -m * 0.64, u1 = m * 0.34, v0 = vs - m * 0.64, v1 = vs - m * 0.12, fh = 0.11;
  f.rbox(s, u0, v0, u1, v1, Y0, fh * 2 + 0.02, brick, { top: brick });
  winRow(c, u0 + 0.02, u1 - 0.02, v1, 4, 0.024, Y0 + 0.028, Y0 + 0.084, dark);
  winRow(c, u0 + 0.02, u1 - 0.02, v1, 4, 0.024, Y0 + fh + 0.022, Y0 + fh + 0.086, white);
  winSide(c, u1, v0 + 0.03, v1 - 0.03, 2, 0.024, Y0 + fh + 0.022, Y0 + fh + 0.086, white);
  door(c, -m * 0.14, v1, Y0, 0.056, 0.092, dark);
  lantern(c, -m * 0.14 + 0.046, v1 + 0.022, Y0 + 0.072);
  const bv = v1 + m * 0.18, bu = u1 + m * 0.14;
  for (let lvl = 1; lvl <= 2; lvl++) {
    const y = Y0 + fh * lvl;
    f.rbox(s, u0 - 0.012, v1 + 0.002, bu, bv, y - 0.012, 0.014, lace);
    f.rbox(s, u1 + 0.002, v0 + 0.02, bu, v1 + 0.002, y - 0.012, 0.014, lace);
    detail(f, () => {
      for (let i = 0; i <= 14; i++) f.box(s, u0 - 0.004 + (i / 14) * (bu - u0 - 0.004), y + 0.002, bv - 0.006, 0.007, 0.03, 0.007, lace);
      f.rbox(s, u0 - 0.012, bv - 0.011, bu, bv - 0.001, y + 0.032, 0.007, white);
      for (let i = 0; i <= 6; i++) f.box(s, bu - 0.006, y + 0.002, v0 + 0.028 + (i / 7) * (bv - v0 - 0.028), 0.007, 0.03, 0.007, lace);
      f.rbox(s, bu - 0.011, v0 + 0.02, bu - 0.001, bv - 0.012, y + 0.032, 0.007, white);
    });
  }
  const eaveY = Y0 + fh * 3;
  const n = 4, w = (bu - u0) / n;
  for (let i = 0; i <= n; i++) f.box(s, u0 + i * w - (i === n ? 0.008 : 0), Y0, bv - 0.012, 0.012, eaveY - Y0, 0.012, white);
  // lacy arches under each floor and the eave
  detail(f, () => {
    for (let lvl = 1; lvl <= 3; lvl++) {
      const y = Y0 + fh * lvl - 0.014;
      for (let i = 0; i < n; i++) {
        const a = u0 + i * w + 0.004, b = u0 + (i + 1) * w - 0.012;
        emitStrut(f, s, [a, y - 0.036, bv - 0.008], [a + (b - a) * 0.22, y - 0.008, bv - 0.008], 0.004, lace);
        emitStrut(f, s, [a + (b - a) * 0.22, y - 0.008, bv - 0.008], [b - (b - a) * 0.22, y - 0.008, bv - 0.008], 0.004, lace);
        emitStrut(f, s, [b - (b - a) * 0.22, y - 0.008, bv - 0.008], [b, y - 0.036, bv - 0.008], 0.004, lace);
      }
    }
  });
  // glazed top-floor gallery out at the balcony edge: the household's lamps show through it
  const gy = Y0 + fh * 2 + 0.004, gf = bv - 0.022;
  f.rbox(s, u0 + 0.006, v1 + 0.004, u1 + 0.05, gf, gy, eaveY - 0.014 - gy, white);
  const gw = (u1 + 0.05 - u0 - 0.006) / 5;
  for (let i = 0; i < 5; i++) hearth(c, u0 + 0.006 + gw * (i + 0.5), gf, 0, 1, gw * 0.33, gy + 0.034, gy + 0.086, lace);
  hearth(c, u1 + 0.05, (v1 + 0.004 + gf) / 2, 1, 0, 0.026, gy + 0.034, gy + 0.086, lace);
  for (const pu of [u0 + w * 0.5, u0 + w * 2.5]) lantern(c, pu, bv + 0.008, Y0 + fh - 0.05);
  f.rbox(s, u0 - 0.018, v0 - 0.01, bu + 0.006, bv + 0.008, eaveY - 0.012, 0.016, lace, { top: dark });
  pitchedRoof(f, u0, v0, bu - 0.012, bv - 0.012, eaveY + 0.008, m * 0.22, tile, { kind: 'hip', overhang: 0.022, trim: dark });
  // spiral stair
  const sx = m * 0.66, sz = vs - m * 0.1;
  f.cyl(f.b.m, sx, Y0, sz, 0.01, fh * 2 + 0.05, dark, 6);
  for (let i = 0; i < 16; i++) {
    const a = i * 0.62;
    emitStrut(f, f.b.m, [sx, Y0 + 0.012 + i * 0.0132, sz], [sx + Math.cos(a) * 0.078, Y0 + 0.012 + i * 0.0132, sz + Math.sin(a) * 0.078], 0.007, k('#5f6a70'));
  }
  f.rbox(s, bu, sz - 0.03, sx - 0.02, sz + 0.03, Y0 + fh * 2 - 0.006, 0.008, dark);
  // vine trellis over the yard
  const tz = vs + m * 0.46;
  for (const pu of [-m * 0.6, -m * 0.12]) for (const pv of [tz - 0.07, tz + 0.09]) f.box(s, pu, Y0, pv, 0.009, 0.11, 0.009, dark);
  for (let i = 0; i < 4; i++) f.rbox(s, -m * 0.62, tz - 0.075 + i * 0.052, -m * 0.1, tz - 0.069 + i * 0.052, Y0 + 0.11, 0.006, dark);
  detail(f, () => {
    for (let i = 0; i < 9; i++) f.dome(s, -m * 0.56 + (i % 3) * m * 0.2, Y0 + 0.114, tz - 0.05 + Math.floor(i / 3) * 0.06, 0.028 + hash01(i, 4, 5054) * 0.012, k(i % 2 ? '#5f9a3c' : '#487f30'), 6, 2, 0.55);
    f.cyl(s, -m * 0.36, Y0, tz, 0.036, 0.04, k('#8a6a4a'), 9);
    f.tree(hu * 0.74, hv * 0.62, 0.38, 0.34, false, Y0);
  });
  groundPath(f, -m * 0.14, bv + 0.02, 0.06, hv - 0.04, 0.07, k('#cfc4aa'));
  bigTrees(c);
}

// ============================================================================
// AGE III (14)
// ============================================================================

/** 27. Lustron house (Columbus, Ohio, c. 1950): square porcelain-enamel steel panels, zigzag porch post and carport. */
function buildLustron(lot: Lot): void {
  const c = mk(lot, 26);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#86a855'));
  const enamel = k(c.pk(['#f0d776', '#a9d3c4', '#c3d3e6', '#e6c3ae'], 1)), joint = shade(enamel, 0.72), white = k('#f6f4ec'), roof = k('#8e8f8b');
  const u0 = -m * 0.68, u1 = m * 0.38, v0 = vs - m * 0.56, v1 = vs + m * 0.1, h = 0.13;
  f.rbox(s, u0, v0, u1, v1, Y0, h, joint, { top: joint });
  const pw = (u1 - u0) / 9;
  for (let i = 0; i < 9; i++) for (let j = 0; j < 3; j++) f.face(s, 0, v1, 0, 1, u0 + i * pw + 0.003, u0 + (i + 1) * pw - 0.003, Y0 + j * (h / 3) + 0.003, Y0 + (j + 1) * (h / 3) - 0.003, enamel, 0, 0.0022);
  const ph = (v1 - v0) / 6;
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) f.face(s, u1, 0, 1, 0, -(v0 + (i + 1) * ph) + 0.003, -(v0 + i * ph) - 0.003, Y0 + j * (h / 3) + 0.003, Y0 + (j + 1) * (h / 3) - 0.003, shade(enamel, 0.94), 0, 0.0022);
  pitchedRoof(f, u0, v0, u1, v1, Y0 + h + 0.004, m * 0.18, roof, { kind: 'gable', ridgeU: true, overhang: 0.022, gableWall: enamel, trim: white });
  win(c, -m * 0.38, v1 + 0.003, 0, 1, m * 0.16, Y0 + 0.04, Y0 + 0.1, white);
  win(c, m * 0.24, v1 + 0.003, 0, 1, m * 0.07, Y0 + 0.056, Y0 + 0.1, white);
  winSide(c, u1 + 0.003, v0 + 0.05, v1 - 0.05, 2, 0.035, Y0 + 0.05, Y0 + 0.098, white);
  detail(f, () => {
    for (const du of [-m * 0.11, 0, m * 0.11]) f.face(s, -m * 0.38 + du, v1 + 0.003, 0, 1, -0.003, 0.003, Y0 + 0.04, Y0 + 0.1, white, 0, 0.0075);
  });
  door(c, -m * 0.02, v1, Y0, 0.056, 0.095, k('#c9533c'));
  lantern(c, -m * 0.02 + 0.046, v1 + 0.022, Y0 + 0.078);
  // flat hood on a zigzag trellis post
  const hv1 = v1 + m * 0.22;
  f.rbox(s, -m * 0.16, v1 + 0.004, m * 0.18, hv1, Y0 + h - 0.012, 0.014, white, { top: roof });
  for (let i = 0; i < 5; i++) emitStrut(f, s, [m * 0.16 + (i % 2) * 0.022 - 0.011, Y0 + i * 0.0236, hv1 - 0.01], [m * 0.16 + ((i + 1) % 2) * 0.022 - 0.011, Y0 + (i + 1) * 0.0236, hv1 - 0.01], 0.004, white);
  pad(f, -m * 0.14, v1 + 0.02, m * 0.18, hv1, k('#c9c5bb'), Y0, 0.008);
  // carport with finned sedan
  const a = u1 + 0.02, b = Math.min(hu - 0.05, u1 + m * 0.5);
  pad(f, a, v0 + 0.08, b, v1 + 0.02, k('#b9b6ae'), Y0, 0.006);
  for (const pv of [v0 + 0.1, v1]) f.box(f.b.m, b - 0.012, Y0, pv, 0.01, 0.1, 0.01, white);
  wedge(f, a - 0.014, v0 + 0.07, b, v1 + 0.02, Y0 + 0.1, [0.114, 0.114, 0.114, 0.114], white, roof);
  car(f, (a + b) / 2, (v0 + v1) / 2 + 0.02, false, k('#3f8f9c'), Y0 + 0.006);
  groundPath(f, 0, hv1, 0, hv - 0.04, 0.08, k('#cfccc2'));
  detail(f, () => {
    for (let i = 0; i < 4; i++) shrub(f, u0 + 0.03 + i * m * 0.1, v1 + 0.05, 0.026, k('#4f8a3c'));
    fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, 0.02, white, 0.2, Y0);
    f.tree(-hu * 0.72, hv * 0.62, 0.42, 0.46, false, Y0);
  });
  bigTrees(c);
}

/** 28. Quonset home: a corrugated steel half-cylinder with framed end walls, side dormer and a porch canopy. */
function buildQuonset(lot: Lot): void {
  const c = mk(lot, 27);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#93a45c'));
  const tin = k('#b9c3c8'), tin2 = k('#9aa6ad'), endW = k(c.pk(['#e8dcc0', '#c96a4a', '#7fa8a0'], 1)), trim = k('#fbf7ee'), dark = k('#4a3f38');
  const uc = -m * 0.12, R = m * 0.45, v0 = vs - m * 0.74, v1 = vs + m * 0.2, H = R * 0.9;
  f.rbox(s, uc - R - 0.012, v0 - 0.008, uc + R + 0.012, v1 + 0.008, Y0, 0.016, k('#8f8a80'));
  const y = Y0 + 0.016, seg = 12, ribs = 9, L = (v1 - v0) / ribs;
  const pt = (i: number, r: number): [number, number] => [uc + Math.cos((i / seg) * Math.PI) * r, y + Math.sin((i / seg) * Math.PI) * r * 0.9];
  for (let j = 0; j < ribs; j++) {
    const a = v0 + j * L, b = a + L;
    for (let i = 0; i < seg; i++) {
      const [ua, ya] = pt(i, R), [ub, yb] = pt(i + 1, R);
      f.quad(s, [ua, ya, b], [ua, ya, a], [ub, yb, a], [ub, yb, b], j % 2 ? tin : tin2);
    }
  }
  const end: [number, number][] = [];
  for (let i = 0; i <= seg; i++) end.push(pt(i, R));
  for (let i = 0; i < seg; i++) {
    f.tri(s, [uc, y, v1 - 0.004], [end[i][0], end[i][1], v1 - 0.004], [end[i + 1][0], end[i + 1][1], v1 - 0.004], endW);
    f.tri(s, [uc, y, v0 + 0.004], [end[i + 1][0], end[i + 1][1], v0 + 0.004], [end[i][0], end[i][1], v0 + 0.004], endW);
    emitStrut(f, s, [end[i][0], end[i][1], v1], [end[i + 1][0], end[i + 1][1], v1], 0.006, trim);
  }
  for (const du of [-0.62, 0.62]) win(c, uc + du * R, v1 - 0.003, 0, 1, m * 0.05, y + 0.034, y + 0.086, trim);
  win(c, uc, v1 - 0.003, 0, 1, m * 0.1, y + H * 0.62, y + H * 0.8, trim);
  door(c, uc, v1 - 0.004, y, 0.07, 0.092, dark);
  lantern(c, uc + 0.056, v1 + 0.018, y + 0.07);
  f.quad(s, [uc - 0.1, y + 0.116, v1 - 0.004], [uc - 0.1, y + 0.096, v1 + 0.09], [uc + 0.1, y + 0.096, v1 + 0.09], [uc + 0.1, y + 0.116, v1 - 0.004], k('#d9493a'));
  posts(f, uc - 0.09, uc + 0.09, v1 + 0.082, Y0, 0.112, 2, dark, 0.008);
  // side dormer windows punched through the curve
  for (const t of [0.28, 0.68]) {
    const vv = v0 + (v1 - v0) * t;
    f.rbox(s, uc + R * 0.62, vv - 0.05, uc + R * 0.98, vv + 0.05, y + 0.045, 0.075, trim, { top: k('#d9493a') });
    win(c, uc + R * 0.98, vv, 1, 0, 0.036, y + 0.058, y + 0.104);
  }
  f.cyl(f.b.m, uc - R * 0.3, y + H * 0.82, v0 + 0.1, 0.014, 0.1, dark, 6);
  // yard: fuel tank, victory garden, truck
  f.hcylV(s, vs - m * 0.5, vs - m * 0.2, m * 0.62, Y0 + 0.066, 0.042, k('#d8d4c8'), 8);
  for (const pv of [vs - m * 0.45, vs - m * 0.25]) f.box(s, m * 0.62, Y0, pv, 0.06, 0.028, 0.016, dark);
  cropBed(f, m * 0.42, vs + m * 0.02, m * 0.84, vs + m * 0.46, k('#76543a'), k('#6fa83c'), 4);
  car(f, -m * 0.5, vs + m * 0.66, true, k('#4a6a48'), Y0);
  groundPath(f, uc, v1 + 0.1, 0, hv - 0.04, 0.07, k('#c3b08a'));
  detail(f, () => {
    fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, 0.026, k('#d8d0bc'), 0.22, Y0);
  });
  bigTrees(c);
}

/** 29. Futuro house (Matti Suuronen, 1968): a glass-fibre saucer with oval windows on a steel ring, stair hatch down. */
function buildFuturo(lot: Lot): void {
  const c = mk(lot, 28);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#7f9f58'));
  groundRect(f, -m * 0.72, vs - m * 0.72, m * 0.72, vs + m * 0.56, k('#c9c2ae'), 2);
  const body = k(c.pk(['#f2c22c', '#e85a3a', '#f4f2ea', '#3fb0b8'], 1)), band = shade(body, 0.8), steel = k('#8a949c');
  const uc = 0, vc = vs - m * 0.12, R = m * 0.66, by = Y0 + m * 0.26, H = m * 0.46;
  const prof: [number, number][] = [[0, by], [R * 0.55, by + H * 0.08], [R * 0.88, by + H * 0.27], [R, by + H * 0.45], [R, by + H * 0.53], [R * 0.86, by + H * 0.74], [R * 0.54, by + H * 0.92], [0, by + H]];
  lathe(f, uc, vc, prof, 16, (b) => (b === 3 ? steel : b < 3 ? band : body));
  // oval windows ride the upper curve
  for (let i = 0; i < 16; i += 2) {
    const a = (i / 16) * TAU, ca = Math.cos(a), sa = Math.sin(a), ch = Math.cos(Math.PI / 16);
    const e = glow(c, i, 3);
    const at = (t: number, side: number): V3 => {
      const r = (R - (R - R * 0.86) * t) * ch + 0.005, y = by + H * (0.53 + 0.21 * t);
      const w = R * 0.11 * side;
      return [uc + ca * r - sa * w, y, vc + sa * r + ca * w];
    };
    const pts = [at(0.12, 0.35), at(0.35, 0.85), at(0.68, 0.8), at(0.9, 0.3), at(0.9, -0.3), at(0.68, -0.8), at(0.35, -0.85), at(0.12, -0.35)];
    const mid = at(0.5, 0);
    for (let j = 0; j < pts.length; j++) f.tri(f.b.g, mid, pts[j], pts[(j + 1) % pts.length], dayGlassTint(WINDAY, WARM_LIT, c.lit > 0, 0.15), e);
  }
  // steel ring cradle and four splayed legs
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU, b = ((i + 1) / 12) * TAU, r = R * 0.6, y = by + H * 0.07;
    emitStrut(f, f.b.m, [uc + Math.cos(a) * r, y, vc + Math.sin(a) * r], [uc + Math.cos(b) * r, y, vc + Math.sin(b) * r], 0.008, steel);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4;
    emitStrut(f, f.b.m, [uc + Math.cos(a) * R * 0.84, Y0, vc + Math.sin(a) * R * 0.84], [uc + Math.cos(a) * R * 0.6, by + H * 0.08, vc + Math.sin(a) * R * 0.6], 0.011, steel);
    f.cyl(s, uc + Math.cos(a) * R * 0.84, Y0, vc + Math.sin(a) * R * 0.84, 0.024, 0.012, k('#6f6a62'), 7);
  }
  // aircraft-style drop stair
  const s0: V3 = [0, Y0 + 0.012, vc + R + m * 0.2], s1: V3 = [0, by + H * 0.25, vc + R * 0.86];
  for (const du of [-0.05, 0.05]) emitStrut(f, f.b.m, [du, s0[1], s0[2]], [du, s1[1], s1[2]], 0.007, steel);
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    f.rbox(s, -0.048, s0[2] + (s1[2] - s0[2]) * t - 0.012, 0.048, s0[2] + (s1[2] - s0[2]) * t + 0.012, s0[1] + (s1[1] - s0[1]) * t, 0.008, body);
  }
  lantern(c, 0.08, vc + R + m * 0.18, Y0 + 0.03);
  detail(f, () => {
    f.cyl(f.b.m, uc, by + H - 0.004, vc, 0.004, 0.05, steel, 5);
    for (const [pu, pv] of [[-0.72, 0.62], [0.7, 0.5], [0.66, -0.7]]) shrub(f, pu * hu, pv * hv, 0.04, k('#4f7f3a'));
    f.tree(-hu * 0.76, -hv * 0.68, 0.46, 0.48, true, Y0);
  });
  bigTrees(c, true);
}

/** 30. Geodesic dome home: triangulated panels with skylights, a framed entry wedge and a raised timber deck. */
function buildGeodesic(lot: Lot): void {
  const c = mk(lot, 29);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#8ba85a'));
  const a = k(c.pk(['#f1eee4', '#d9a441', '#7fb0a8'], 1)), b = shade(a, 0.84), d = shade(a, 0.92), timber = k('#a87a4c'), frame = k('#5a4a40');
  const uc = -m * 0.08, vc = vs - m * 0.16, R = m * 0.62;
  f.cyl(s, uc, Y0, vc, R * 1.05, 0.03, timber, 20, R * 1.05, shade(timber, 1.15));
  const y = Y0 + 0.03, seg = 10, lv = [[1, 0], [0.91, 0.36], [0.68, 0.67], [0.36, 0.9]] as const;
  const pt = (j: number, i: number): V3 => {
    const ang = ((i + (j % 2) * 0.5) / seg) * TAU + Math.PI / 2 - Math.PI / seg;
    return [uc + Math.cos(ang) * R * lv[j][0], y + R * 0.86 * lv[j][1], vc + Math.sin(ang) * R * lv[j][0]];
  };
  const panel = (p: V3, q: V3, r: V3, n: number, level: number): void => {
    const glazed = (n + level * 3) % 5 === 0;
    if (glazed) f.tri(f.b.g, p, q, r, dayGlassTint(rgb('#6a8aa0'), WARM_LIT, c.lit > 0, 0.15), glow(c, n, level + 1));
    else f.tri(s, p, q, r, [a, b, d][(n + level) % 3]);
  };
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < seg; i++) {
      // winding: angle grows right-to-left seen from outside
      if (j % 2 === 0) {
        panel(pt(j, i + 1), pt(j, i), pt(j + 1, i), i, j * 2);
        panel(pt(j, i + 1), pt(j + 1, i), pt(j + 1, i + 1), i + 2, j * 2 + 1);
      } else {
        panel(pt(j, i + 1), pt(j, i), pt(j + 1, i + 1), i, j * 2);
        panel(pt(j, i), pt(j + 1, i), pt(j + 1, i + 1), i + 2, j * 2 + 1);
      }
    }
  }
  const apex: V3 = [uc, y + R * 0.86, vc];
  for (let i = 0; i < seg; i++) panel(pt(3, i + 1), pt(3, i), apex, i, 6);
  detail(f, () => {
    for (let j = 0; j < 3; j++) for (let i = 0; i < seg; i++) emitStrut(f, s, pt(j + 1, i), pt(j + 1, i + 1), 0.0028, frame);
  });
  // entry wedge
  const fv = vc + R * 1.03;
  f.rbox(s, uc - 0.075, vc + R * 0.7, uc + 0.075, fv, y, 0.12, frame);
  pitchedRoof(f, uc - 0.075, vc + R * 0.66, uc + 0.075, fv, y + 0.124, 0.06, timber, { kind: 'gable', ridgeU: false, overhang: 0.016, gableWall: frame, trim: a });
  door(c, uc - 0.024, fv, y, 0.056, 0.1, a);
  win(c, uc + 0.042, fv, 0, 1, 0.018, y + 0.022, y + 0.1, a);
  lantern(c, uc + 0.084, fv + 0.012, y + 0.08);
  f.rbox(s, uc - 0.07, fv + 0.008, uc + 0.07, fv + 0.07, Y0, 0.02, timber);
  // water butt, raised beds, wind spinner
  f.cyl(s, m * 0.66, Y0, vs - m * 0.56, 0.05, 0.09, k('#4a7a8c'), 10);
  for (let i = 0; i < 3; i++) {
    const pv = vs - m * 0.06 + i * m * 0.22;
    f.rbox(s, m * 0.62, pv, m * 0.84, pv + m * 0.14, Y0, 0.028, timber, { top: k('#5f8f3a') });
  }
  f.box(f.b.m, -hu * 0.78, Y0, hv * 0.66, 0.009, 0.2, 0.009, frame);
  for (let i = 0; i < 3; i++) {
    const q = (i / 3) * TAU + 0.5;
    f.tri(s, [-hu * 0.78, Y0 + 0.2, hv * 0.66 + 0.006], [-hu * 0.78 + Math.cos(q) * 0.07, Y0 + 0.2 + Math.sin(q) * 0.07, hv * 0.66 + 0.006], [-hu * 0.78 + Math.cos(q + 0.5) * 0.04, Y0 + 0.2 + Math.sin(q + 0.5) * 0.04, hv * 0.66 + 0.006], k('#e8e4da'));
  }
  groundPath(f, uc, fv + 0.07, 0, hv - 0.04, 0.07, k('#d2c6a8'));
  detail(f, () => {
    f.tree(-hu * 0.74, -hv * 0.66, 0.46, 0.52, false, Y0);
  });
  bigTrees(c);
}

/** Arched glass front facing +v, set proud of an earth mound, with a white curved lintel and mullions. */
function arcFront(c: C, uc: number, v: number, hw: number, h: number, rim: RGB): void {
  const f = c.f, s = f.b.s, n = 8;
  const at = (i: number, sc: number): [number, number] => {
    const a = (i / n) * Math.PI;
    return [uc + Math.cos(a) * hw * sc, Y0 + Math.sin(a) * h * sc];
  };
  for (let i = 0; i < n; i++) {
    const [ua, ya] = at(i, 1), [ub, yb] = at(i + 1, 1);
    f.tri(f.b.g, [uc, Y0, v], [ua, ya, v], [ub, yb, v], dayGlassTint(WINDAY, WARM_LIT, c.lit > 0, 0.15), glow(c, uc * 7 + i * 0.01, hw));
    const [xa, za] = at(i, 1.16), [xb, zb] = at(i + 1, 1.16);
    f.quad(s, [ua, ya, v + 0.004], [xa, za, v + 0.004], [xb, zb, v + 0.004], [ub, yb, v + 0.004], rim);
    f.quad(s, [xa, za, v + 0.004], [xa, za, v - 0.05], [xb, zb, v - 0.05], [xb, zb, v + 0.004], shade(rim, 0.86));
  }
  detail(f, () => {
    for (const i of [2, 4, 6]) {
      const [ua, ya] = at(i, 1);
      emitStrut(f, s, [ua, Y0, v + 0.007], [ua, ya, v + 0.007], 0.003, rim);
    }
  });
}

/** 31. Earth house (Vetsch, Dietikon): organic turf mounds with arched glass fronts gathered round a small pond. */
function buildEarthMound(lot: Lot): void {
  const c = mk(lot, 30);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#6f9c46'));
  const turf = k('#7fae4a'), turf2 = k('#659439'), rim = k('#f2ecdc'), soil = k('#8a6a48');
  const mound = (uc: number, vc: number, R: number, H: number): void => {
    lathe(f, uc, vc, [[R, Y0], [R * 0.95, Y0 + H * 0.34], [R * 0.79, Y0 + H * 0.64], [R * 0.5, Y0 + H * 0.89], [0, Y0 + H]], 14, (b, i) => (b === 0 ? ((i % 2) ? soil : shade(soil, 1.12)) : (i + b) % 3 ? turf : turf2), 0.82);
  };
  mound(-m * 0.36, vs - m * 0.34, m * 0.48, m * 0.46);
  mound(m * 0.44, vs - m * 0.38, m * 0.4, m * 0.35);
  mound(m * 0.04, vs - m * 0.66, m * 0.3, m * 0.3);
  arcFront(c, -m * 0.36, vs - m * 0.34 + m * 0.48 * 0.84, m * 0.24, m * 0.27, rim);
  arcFront(c, m * 0.44, vs - m * 0.38 + m * 0.4 * 0.84, m * 0.18, m * 0.2, rim);
  // skylight cowls and chimney poking through the turf
  for (const [uc, vc, y] of [[-m * 0.36, vs - m * 0.36, Y0 + m * 0.44], [m * 0.44, vs - m * 0.4, Y0 + m * 0.33]]) {
    f.cyl(s, uc, y - 0.02, vc, 0.042, 0.048, rim, 9, 0.036, k('#6f93a8'));
  }
  f.cyl(s, -m * 0.12, Y0 + m * 0.34, vs - m * 0.44, 0.016, 0.1, rim, 7, 0.02, soil);
  // terrace, pond, pebble path
  const pz = vs + m * 0.48;
  lathe(f, m * 0.02, pz, [[m * 0.3, Y0], [m * 0.3, Y0 + 0.014], [m * 0.24, Y0 + 0.014], [m * 0.24, Y0 + 0.008], [0, Y0 + 0.008]], 14, (b) => (b === 3 ? k('#468aa8') : shade(rim, b === 0 ? 0.82 : 0.95)), 0.55);
  stepStones(f, -m * 0.36, vs + m * 0.14, m * 0.02, pz - m * 0.2, 4, k('#d9d3c2'), 0.02);
  stepStones(f, m * 0.3, pz + m * 0.14, 0.02, hv - 0.04, 3, k('#d9d3c2'), 0.02);
  lantern(c, -m * 0.06, vs + m * 0.1, Y0 + 0.02);
  detail(f, () => {
    for (let i = 0; i < 14; i++) {
      const q = hash01(i, 1, 5055) * TAU, r = hash01(i, 2, 5055) * m * 0.34;
      f.box(s, -m * 0.36 + Math.cos(q) * r, Y0 + m * 0.46 * (1 - (r / (m * 0.48)) ** 2) - 0.035, vs - m * 0.34 + Math.sin(q) * r * 0.82, 0.014, 0.014, 0.014, k(['#f2d24a', '#f6f2e6', '#d8589a'][i % 3]));
    }
    f.tree(hu * 0.74, hv * 0.56, 0.44, 0.54, false, Y0);
    f.tree(-hu * 0.76, hv * 0.6, 0.36, 0.56, false, Y0);
  });
  bigTrees(c);
}

/** 32. Opal-town dugout (Coober Pedy): a house tunnelled into a red sandstone hill, with vent pipes and solar panels. */
function buildDugout(lot: Lot): void {
  const c = mk(lot, 31);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#c96f46'));
  const red = k('#b4553a'), pink = k('#d89572'), cream = k('#e8c3a0'), dark = k('#4a2e22'), steel = k('#d9d6cc');
  const back = -hv + 0.04, front = vs + m * 0.02;
  // stepped strata of the hill
  const layers = [[0.88, 0.0, 0.066, red], [0.82, 0.03, 0.05, pink], [0.7, 0.09, 0.048, red], [0.52, 0.17, 0.044, cream], [0.3, 0.26, 0.04, red]] as const;
  let y = Y0;
  layers.forEach(([w, inset, h, col], i) => {
    const shift = (hash01(i, c.seed, 5056) - 0.5) * m * 0.08;
    frustum(f, -m * w + shift, back + inset * m * 0.6, m * w + shift, front - inset * m, y, h, 0.022, col, shade(col, 1.12));
    y += h;
  });
  // carved facade let into the foot of the hill
  const fv = front + 0.014;
  f.rbox(s, -m * 0.54, front - 0.05, m * 0.54, fv, Y0, 0.124, cream, { top: cream });
  door(c, 0, fv, Y0, 0.065, 0.066, dark);
  f.dome(s, 0, Y0 + 0.066, fv + 0.008, 0.0325, dark, 10, 3, 1);
  for (const cu of [-0.34, 0.34]) {
    hearth(c, cu * m, fv, 0, 1, m * 0.1, Y0 + 0.03, Y0 + 0.082, dark);
    f.dome(s, cu * m, Y0 + 0.084, fv, m * 0.085, pink, 10, 3, 0.45);
  }
  lantern(c, 0.056, fv + 0.014, Y0 + 0.052);
  // corrugated verandah awning
  for (let i = 0; i < 4; i++) {
    const a = -m * 0.17 + (i * m * 0.34) / 4, b = a + (m * 0.34) / 4;
    f.quad(s, [a, Y0 + 0.14, fv + 0.002], [a, Y0 + 0.112, fv + m * 0.18], [b, Y0 + 0.112, fv + m * 0.18], [b, Y0 + 0.14, fv + 0.002], i % 2 ? steel : shade(steel, 0.82));
  }
  posts(f, -m * 0.155, m * 0.155, fv + m * 0.16, Y0, 0.112, 2, k('#8a6a4c'), 0.01);
  lantern(c, m * 0.155, fv + m * 0.16 + 0.017, Y0 + 0.08);
  // upper rooms: little surrounds standing out of the strata, each with a warm window
  for (const [pu, inset, wy] of [[-0.3, 0.035, 0.142], [0.06, 0.035, 0.142], [0.34, 0.035, 0.142], [-0.1, 0.085, 0.188]] as const) {
    const wf = front - inset * m - 0.004 + (inset < 0.05 ? 0.004 : 0);
    f.rbox(s, pu * m - 0.032, wf - 0.05, pu * m + 0.032, wf, Y0 + wy - 0.012, 0.052, cream, { top: pink });
    hearth(c, pu * m, wf, 0, 1, 0.022, Y0 + wy - 0.004, Y0 + wy + 0.03);
  }
  // vent pipes with cowls
  for (const [pu, pv, ph] of [[-0.42, -0.36, 0.11], [0.1, -0.5, 0.13], [0.46, -0.28, 0.09]] as const) {
    const base = Y0 + 0.11;
    f.cyl(s, pu * m, base, vs + pv * m, 0.012, ph + 0.05, steel, 7);
    f.cyl(s, pu * m, base + ph + 0.052, vs + pv * m, 0.026, 0.016, steel, 8, 0.008);
  }
  // solar rack, mullock heaps, rusty blower truck
  const su = m * 0.6, sv = vs + m * 0.5;
  for (const du of [-0.08, 0.08]) f.box(f.b.m, su + du, Y0, sv, 0.008, 0.05, 0.008, steel);
  f.quad(s, [su - 0.1, Y0 + 0.03, sv + 0.05], [su + 0.1, Y0 + 0.03, sv + 0.05], [su + 0.1, Y0 + 0.08, sv - 0.04], [su - 0.1, Y0 + 0.08, sv - 0.04], k('#2e4a78'));
  for (const [pu, pv, r] of [[-0.66, 0.46, 0.07], [-0.5, 0.64, 0.048]] as const) f.cyl(s, pu * m, Y0, vs + pv * m, r, r * 0.9, pink, 8, 0, cream);
  car(f, -m * 0.1, vs + m * 0.62, true, k('#8a4a2c'), Y0);
  f.cyl(s, -m * 0.1 - 0.02, Y0 + 0.04, vs + m * 0.62, 0.014, 0.05, k('#e2a530'), 7);
  groundPath(f, 0, fv + m * 0.26, 0.04, hv - 0.04, 0.06, k('#dc9c74'));
  detail(f, () => {
    for (const [pu, pv] of [[-0.8, 0.14], [0.8, 0.1], [0.3, 0.82]]) shrub(f, pu * hu, pv * hv, 0.03, k('#8a9a5a'));
  });
}

/** 33. Dymaxion house (R. Buckminster Fuller, Wichita, 1946): a round aluminium shell hung from a mast, vent fin on top. */
function buildDymaxion(lot: Lot): void {
  const c = mk(lot, 32);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#88a656'));
  const alu = k('#cdd4da'), alu2 = k('#aab4bd'), red = k('#d1452f'), dark = k('#4f5862');
  const uc = -m * 0.04, vc = vs - m * 0.14, R = m * 0.6, seg = 16;
  f.cyl(s, uc, Y0, vc, R * 0.4, 0.05, dark, 10);
  const y = Y0 + 0.05;
  lathe(f, uc, vc, [[R * 0.5, y], [R * 0.94, y + 0.024], [R, y + 0.052]], seg, (_b, i) => (i % 2 ? alu : alu2));
  lathe(f, uc, vc, [[R, y + 0.052], [R, y + 0.106]], seg, (_b, i) => (i % 2 ? alu : alu2));
  // continuous window band
  for (let i = 0; i < seg; i++) facetWin(c, uc, vc, R, seg, i, 0.86, y + 0.062, y + 0.096);
  lathe(f, uc, vc, [[R * 1.04, y + 0.106], [R * 0.98, y + 0.122], [R * 0.78, y + 0.162], [R * 0.48, y + 0.19], [R * 0.16, y + 0.204]], seg, (b, i) => (b === 0 ? red : i % 2 ? alu : shade(alu, 0.92)));
  // rotating ventilator with its tail fin
  const ty = y + 0.204;
  f.cyl(s, uc, ty, vc, R * 0.16, 0.035, alu2, 10);
  f.dome(s, uc, ty + 0.035, vc, R * 0.19, alu, 10, 3, 0.6);
  const fy = ty + 0.046;
  f.tri(s, [uc - R * 0.14, fy, vc + 0.003], [uc - R * 0.5, fy + 0.012, vc + 0.003], [uc - R * 0.46, fy + 0.085, vc + 0.003], red);
  f.tri(s, [uc - R * 0.46, fy + 0.085, vc - 0.003], [uc - R * 0.5, fy + 0.012, vc - 0.003], [uc - R * 0.14, fy, vc - 0.003], red);
  f.cyl(f.b.m, uc, ty + 0.035 + R * 0.1, vc, 0.006, 0.07, dark, 6);
  detail(f, () => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.2;
      emitStrut(f, f.b.m, [uc + Math.cos(a) * R * 0.99, y + 0.052, vc + Math.sin(a) * R * 0.99], [uc + Math.cos(a) * R * 1.14, Y0, vc + Math.sin(a) * R * 1.14], 0.002, dark);
    }
  });
  // entry box and steps
  const fv = vc + R + 0.014;
  f.rbox(s, uc - 0.062, vc + R * 0.82, uc + 0.062, fv, Y0, 0.155, alu, { top: red });
  door(c, uc, fv, Y0 + 0.028, 0.056, 0.095, red);
  lantern(c, uc + 0.046, fv + 0.018, Y0 + 0.11);
  for (let i = 0; i < 2; i++) f.rbox(s, uc - 0.05, fv + 0.008 + i * 0.03, uc + 0.05, fv + 0.038 + i * 0.03, Y0, 0.026 - i * 0.012, alu2);
  groundPath(f, uc, fv + 0.07, 0, hv - 0.04, 0.07, k('#d4d0c4'));
  car(f, m * 0.5, vs + m * 0.64, true, alu, Y0);
  groundRect(f, m * 0.28, vs + m * 0.48, m * 0.74, vs + m * 0.8, k('#b9b6ae'), 1);
  detail(f, () => {
    for (const [pu, pv] of [[-0.66, 0.64], [-0.5, 0.74], [0.8, -0.72]]) shrub(f, pu * hu, pv * hv, 0.036, k('#4f8a3c'));
    f.tree(-hu * 0.76, -hv * 0.72, 0.44, 0.58, false, Y0);
  });
  bigTrees(c);
}

/** 34. Zip-Up house (Richard and Su Rogers): a bright yellow panel tube on short pink legs, glazed at both ends. */
function buildZipUp(lot: Lot): void {
  const c = mk(lot, 33);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#7aa35a'));
  const yellow = k(c.pk(['#f7c615', '#f08a1c'], 1)), seam = shade(yellow, 0.74), pink = k('#e4588c'), frame = k('#3f464e');
  const uc = -m * 0.12, w = m * 0.34, v0 = vs - m * 0.72, v1 = vs + m * 0.26, y = Y0 + 0.055, h = 0.17, ch = 0.04;
  // cross-section with chamfered corners, extruded panel by panel along v
  const sec: [number, number][] = [[uc + w - ch, y], [uc + w, y + ch], [uc + w, y + h - ch], [uc + w - ch, y + h], [uc - w + ch, y + h], [uc - w, y + h - ch], [uc - w, y + ch], [uc - w + ch, y]];
  const n = 7, L = (v1 - v0) / n;
  for (let j = 0; j < n; j++) {
    const a = v0 + j * L, b = a + L;
    for (let i = 0; i < sec.length; i++) {
      const p = sec[i], q = sec[(i + 1) % sec.length];
      f.quad(s, [p[0], p[1], b], [p[0], p[1], a], [q[0], q[1], a], [q[0], q[1], b], j % 2 ? yellow : shade(yellow, 0.94));
    }
    if (j) {
      detail(f, () => {
        for (let i = 1; i < 6; i++) emitStrut(f, s, [sec[i][0], sec[i][1], a], [sec[i + 1][0], sec[i + 1][1], a], 0.0035, seam);
      });
    }
  }
  for (const [v, front] of [[v1, true], [v0, false]] as const) {
    for (let i = 0; i < sec.length; i++) {
      const p: V3 = [sec[i][0], sec[i][1], v], q: V3 = [sec[(i + 1) % sec.length][0], sec[(i + 1) % sec.length][1], v], o: V3 = [uc, y + h / 2, v];
      if (front) f.tri(s, o, p, q, frame);
      else f.tri(s, o, q, p, frame);
    }
  }
  winRow(c, uc - w + 0.028, uc + w - 0.028, v1, 4, w * 0.19, y + 0.028, y + h - 0.03, frame);
  // rounded portholes along the side
  for (let j = 1; j < n; j += 2) win(c, uc + w, v0 + (j + 0.5) * L, 1, 0, L * 0.3, y + 0.056, y + 0.118, frame);
  for (const t of [0.1, 0.5, 0.9]) for (const du of [-w * 0.72, w * 0.72]) {
    const pv = v0 + (v1 - v0) * t;
    f.box(s, uc + du, Y0, pv, 0.036, 0.055, 0.036, pink);
    f.box(s, uc + du, Y0, pv, 0.056, 0.012, 0.056, shade(pink, 0.8));
  }
  // entry ramp and roof vents
  f.quad(s, [uc - 0.055, Y0 + 0.008, v1 + m * 0.3], [uc + 0.055, Y0 + 0.008, v1 + m * 0.3], [uc + 0.055, y + 0.004, v1 + 0.006], [uc - 0.055, y + 0.004, v1 + 0.006], pink);
  lantern(c, uc + w - 0.014, v1 + 0.022, y + 0.026);
  for (const t of [0.25, 0.7]) f.cyl(s, uc, y + h - 0.004, v0 + (v1 - v0) * t, 0.03, 0.03, frame, 9, 0.038, pink);
  // studio shed, deck chairs
  wedge(f, m * 0.46, vs - m * 0.6, m * 0.84, vs - m * 0.2, Y0, [0.11, 0.11, 0.085, 0.085], k('#f4f1e8'), pink);
  win(c, m * 0.65, vs - m * 0.2, 0, 1, m * 0.1, Y0 + 0.022, Y0 + 0.066, frame);
  pad(f, m * 0.34, vs + m * 0.1, m * 0.84, vs + m * 0.56, k('#b08a5c'), Y0, 0.014);
  detail(f, () => {
    for (const du of [0.46, 0.68]) {
      f.box(s, m * du, Y0 + 0.014, vs + m * 0.34, 0.036, 0.016, 0.06, k('#2f8fb0'));
      f.box(s, m * du, Y0 + 0.03, vs + m * 0.34 - 0.03, 0.036, 0.03, 0.008, k('#2f8fb0'));
    }
    f.tree(-hu * 0.74, hv * 0.5, 0.44, 0.62, false, Y0);
    f.tree(hu * 0.74, -hv * 0.78, 0.4, 0.64, true, Y0);
  });
  groundPath(f, uc, v1 + m * 0.3, 0, hv - 0.04, 0.07, k('#d8d2c0'));
  bigTrees(c);
}

/** 35. Maison Tropicale (Jean Prouve): a demountable aluminium house with porthole panels, sun louvres and a vented roof. */
function buildTropicale(lot: Lot): void {
  const c = mk(lot, 34);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#b09a68'));
  const alu = k('#d3d8da'), blue = k('#3a7fb4'), green = k('#4f8a72'), dark = k('#4a5258');
  const u0 = -m * 0.8, u1 = m * 0.66, v0 = vs - m * 0.6, v1 = vs + m * 0.14, dy = Y0 + 0.05;
  for (let i = 0; i < 5; i++) for (const pv of [v0 + 0.03, v1 + m * 0.2]) f.box(s, u0 + 0.02 + (i / 4) * (u1 - u0 - 0.04), Y0, pv, 0.03, 0.05, 0.03, k('#a8a49a'));
  f.rbox(s, u0, v0, u1, v1 + m * 0.23, dy, 0.016, k('#b9b2a2'), { top: k('#cfc8b6') });
  const y = dy + 0.016, a0 = u0 + 0.05, a1 = u1 - 0.05, b1 = v1;
  f.rbox(s, a0, v0 + 0.04, a1, b1, y, 0.135, alu, { top: dark });
  // sliding panels with blue portholes
  const n = 8, pw = (a1 - a0) / n;
  for (let i = 0; i < n; i++) {
    const cu = a0 + (i + 0.5) * pw;
    f.face(s, cu, b1, 0, 1, -pw / 2 + 0.003, pw / 2 - 0.003, y + 0.006, y + 0.128, i % 3 === 1 ? green : shade(alu, i % 2 ? 1 : 0.9), 0, 0.0025);
    if (i % 3 === 1) continue;
    for (const py of [y + 0.052, y + 0.092]) {
      const e = glow(c, cu, py);
      const col = dayGlassTint(blue, WARM_LIT, c.lit > 0, 0.15);
      for (let j = 0; j < 8; j++) {
        const q = (j / 8) * TAU, r = ((j + 1) / 8) * TAU, rad = Math.min(0.015, pw * 0.3);
        f.tri(f.b.g, [cu, py, b1 + 0.006], [cu + Math.cos(q) * rad, py + Math.sin(q) * rad, b1 + 0.006], [cu + Math.cos(r) * rad, py + Math.sin(r) * rad, b1 + 0.006], col, e);
      }
    }
  }
  door(c, a0 + pw * 1.5, b1 + 0.002, y, pw * 0.7, 0.105, blue);
  lantern(c, a0 + pw * 2.1, b1 + 0.024, y + 0.094);
  winSide(c, a1, v0 + 0.07, b1 - 0.02, 3, 0.03, y + 0.04, y + 0.1, dark);
  // hinged sun louvres on the gallery posts
  const gv = v1 + m * 0.21;
  posts(f, u0 + 0.014, u1 - 0.014, gv, y, 0.155, 5, dark, 0.01);
  const lw = (u1 - u0 - 0.028) / 4;
  for (let i = 0; i < 4; i++) {
    if (i === 1) continue;
    const x0 = u0 + 0.024 + i * lw, x1 = x0 + lw - 0.02;
    for (let j = 0; j < 4; j++) f.quad(s, [x0, y + 0.072 + j * 0.019, gv + 0.01], [x1, y + 0.072 + j * 0.019, gv + 0.01], [x1, y + 0.086 + j * 0.019, gv - 0.008], [x0, y + 0.086 + j * 0.019, gv - 0.008], alu);
  }
  // wide double roof with ventilated ridge
  const top = pitchedRoof(f, u0, v0, u1, gv - 0.008, y + 0.158, m * 0.12, alu, { kind: 'gable', ridgeU: true, overhang: 0.024, thickness: 0.012, trim: dark, gableWall: shade(alu, 0.85), ridgeCap: false });
  const mid = (v0 + gv - 0.008) / 2;
  for (let i = 0; i < 4; i++) f.box(s, u0 + 0.1 + i * ((u1 - u0 - 0.2) / 3), top - 0.014, mid, 0.022, 0.03, 0.022, dark);
  wedge(f, u0 + 0.05, mid - 0.06, u1 - 0.05, mid + 0.06, top + 0.014, [top + 0.026, top + 0.026, top + 0.026, top + 0.026], dark, shade(alu, 1.08));
  for (let i = 0; i < 2; i++) f.rbox(s, -0.06, gv + 0.022 + i * 0.03, 0.06, gv + 0.052 + i * 0.03, Y0, 0.042 - i * 0.02, k('#a8a49a'));
  groundPath(f, 0, gv + 0.08, 0, hv - 0.04, 0.07, k('#d8c49a'));
  palm(c, -hu * 0.82, hv * 0.62, 0.3);
  palm(c, hu * 0.84, -hv * 0.3, 0.26);
  palm(c, hu * 0.74, hv * 0.66, 0.2);
  bigTrees(c);
}

/** 36. Sea Ranch style: a huddle of weathered cedar volumes with eaveless shed roofs falling different ways. */
function buildSeaRanch(lot: Lot): void {
  const c = mk(lot, 35);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#b7ab6a'));
  const cedar = k('#9a7152'), cedar2 = k('#86604a'), roof = k('#6a6660'), trim = k('#d8cdb4');
  // main volume rising to the back
  wedge(f, -m * 0.56, vs - m * 0.6, m * 0.08, vs + m * 0.02, Y0, [0.33, 0.29, 0.17, 0.2], cedar, roof);
  // tower, shed falling to +u
  wedge(f, m * 0.09, vs - m * 0.66, m * 0.42, vs - m * 0.3, Y0, [0.4, 0.34, 0.31, 0.37], cedar2, shade(roof, 1.14));
  // low wing falling to the front
  wedge(f, m * 0.09, vs - m * 0.292, m * 0.66, vs + m * 0.24, Y0, [0.2, 0.2, 0.11, 0.11], shade(cedar, 1.1), roof);
  // lean-to on the left
  wedge(f, -m * 0.84, vs - m * 0.36, -m * 0.568, vs + m * 0.14, Y0, [0.09, 0.15, 0.15, 0.09], cedar2, shade(roof, 1.2));
  detail(f, () => {
    for (let i = 0; i <= 8; i++) f.face(s, -m * 0.56 + i * m * 0.08, vs + m * 0.02, 0, 1, -0.0025, 0.0025, Y0, Y0 + 0.158, shade(cedar, 0.72), 0, 0.002);
    for (let i = 0; i <= 7; i++) f.face(s, m * 0.09 + i * m * 0.081, vs + m * 0.24, 0, 1, -0.0025, 0.0025, Y0, Y0 + 0.098, shade(cedar, 0.76), 0, 0.002);
  });
  win(c, -m * 0.36, vs + m * 0.02, 0, 1, m * 0.13, Y0 + 0.05, Y0 + 0.12, trim);
  win(c, -m * 0.08, vs + m * 0.02, 0, 1, m * 0.07, Y0 + 0.075, Y0 + 0.14, trim);
  door(c, m * 0.19, vs + m * 0.24, Y0, 0.056, 0.082, trim);
  win(c, m * 0.46, vs + m * 0.24, 0, 1, m * 0.13, Y0 + 0.028, Y0 + 0.08, trim);
  winSide(c, m * 0.66, vs - m * 0.24, vs + m * 0.18, 2, 0.026, Y0 + 0.03, Y0 + 0.08, trim);
  win(c, m * 0.255, vs - m * 0.3, 0, 1, 0.034, Y0 + 0.23, Y0 + 0.29, trim);
  win(c, m * 0.42, vs - m * 0.48, 1, 0, 0.03, Y0 + 0.21, Y0 + 0.27, trim);
  // skylight on the main roof and a window seat bay
  wedge(f, -m * 0.4, vs - m * 0.38, -m * 0.16, vs - m * 0.18, Y0 + 0.22, [Y0 + 0.296, Y0 + 0.282, Y0 + 0.252, Y0 + 0.264], trim, k('#6f9ab0'));
  lantern(c, m * 0.19 + 0.048, vs + m * 0.26, Y0 + 0.064);
  // weathered deck, split fence, meadow tussocks, coastal pines
  pad(f, -m * 0.56, vs + m * 0.04, m * 0.04, vs + m * 0.3, k('#b9a68a'), Y0, 0.016);
  detail(f, () => {
    for (let i = 0; i < 40; i++) {
      const pu = -hu + 0.07 + hash01(i, 1, 5057) * (hu * 2 - 0.14), pv = vs + m * 0.4 + hash01(i, 2, 5057) * (hv - 0.07 - vs - m * 0.4);
      if (Math.abs(pu - m * 0.19) < 0.06) continue;
      f.tri(s, [pu - 0.012, Y0, pv], [pu + 0.012, Y0, pv], [pu + 0.004, Y0 + 0.03 + hash01(i, 3, 5057) * 0.02, pv], k(i % 2 ? '#d8c878' : '#97a04a'));
    }
    for (let i = 0; i < 9; i++) f.box(s, -hu + 0.07 + i * ((hu * 2 - 0.14) / 8), Y0, -hv + 0.07, 0.012, 0.05, 0.012, cedar2);
  });
  groundPath(f, m * 0.19, vs + m * 0.26, 0, hv - 0.04, 0.05, k('#d8c9a8'));
  f.tree(-hu * 0.74, -hv * 0.62, 0.56, 0.66, true, Y0);
  f.tree(hu * 0.76, -hv * 0.66, 0.5, 0.68, true, Y0);
  f.tree(hu * 0.8, -hv * 0.34, 0.36, 0.72, true, Y0);
}

/** 37. Deconstructed remodel (after Frank Gehry's Santa Monica house): an old bungalow wrapped in tilted metal and glass. */
function buildDecon(lot: Lot): void {
  const c = mk(lot, 36);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#8fa862'));
  const paint = k(c.pk(['#e6a6a0', '#9cc4d0', '#c8d29a'], 1)), tin = k('#b4bdc2'), tin2 = k('#919ca4'), ply = k('#cda46a'), dark = k('#4a4e54'), white = k('#f4f0e6');
  const u0 = -m * 0.5, u1 = m * 0.4, v0 = vs - m * 0.66, v1 = vs - m * 0.06;
  f.rbox(s, u0, v0, u1, v1, Y0, 0.16, paint, { top: paint });
  pitchedRoof(f, u0, v0, u1, v1, Y0 + 0.165, m * 0.2, k('#7a6a64'), { kind: 'gable', ridgeU: true, overhang: 0.018, gableWall: paint, trim: white });
  winRow(c, u0 + 0.04, m * 0.04, v1, 2, 0.026, Y0 + 0.11, Y0 + 0.146, white);
  // skewed corrugated wall wrapping two sides
  const a: [number, number] = [-m * 0.74, vs + m * 0.14], b: [number, number] = [m * 0.14, vs + m * 0.3];
  const n = 16;
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    const x0 = a[0] + (b[0] - a[0]) * t0, z0 = a[1] + (b[1] - a[1]) * t0, x1 = a[0] + (b[0] - a[0]) * t1, z1 = a[1] + (b[1] - a[1]) * t1;
    const h0 = 0.07 + 0.085 * t0, h1 = 0.07 + 0.085 * t1;
    f.quad(s, [x0, Y0, z0], [x1, Y0, z1], [x1, Y0 + h1, z1], [x0, Y0 + h0, z0], i % 2 ? tin : tin2);
    f.quad(s, [x1, Y0, z1 - 0.012], [x0, Y0, z0 - 0.012], [x0, Y0 + h0, z0 - 0.012], [x1, Y0 + h1, z1 - 0.012], shade(tin2, 0.85));
    f.quad(s, [x0, Y0 + h0, z0], [x1, Y0 + h1, z1], [x1, Y0 + h1, z1 - 0.012], [x0, Y0 + h0, z0 - 0.012], white);
  }
  wedge(f, -m * 0.76, v0 + 0.06, -m * 0.71, vs + m * 0.11, Y0, [0.14, 0.14, 0.08, 0.08], tin2, tin);
  // tilted glass cube bursting out of the corner
  const q0: [number, number] = [m * 0.2, vs - m * 0.2], q1: [number, number] = [m * 0.64, vs - m * 0.06], q2: [number, number] = [m * 0.52, vs + m * 0.24], q3: [number, number] = [m * 0.1, vs + m * 0.12];
  const quadCorners = [q3, q2, q1, q0];
  const hb = [0.13, 0.15, 0.13, 0.11], lean = 0.025;
  const topPt = (i: number): V3 => [quadCorners[i][0] + lean, Y0 + hb[i] + (i === 2 ? 0.1 : i === 1 ? 0.075 : 0.045), quadCorners[i][1] - lean * 0.4];
  const basePt = (i: number): V3 => [quadCorners[i][0], Y0, quadCorners[i][1]];
  const glass = dayGlassTint(rgb('#6f93a4'), WARM_LIT, c.lit > 0, 0.15);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    f.quad(f.b.g, basePt(i), basePt(j), topPt(j), topPt(i), i % 2 ? shade(glass, 0.9) : glass, glow(c, i, 2));
    emitStrut(f, s, basePt(i), topPt(i), 0.007, ply);
    emitStrut(f, s, topPt(i), topPt(j), 0.007, ply);
  }
  f.quad(f.b.g, topPt(0), topPt(1), topPt(2), topPt(3), shade(glass, 1.15), glow(c, 5, 2));
  emitStrut(f, s, topPt(0), topPt(2), 0.005, ply);
  // raw stud frame and chain-link screen on the roof
  for (let i = 0; i < 6; i++) emitStrut(f, f.b.m, [u0 + 0.02 + i * 0.045, Y0 + 0.17, v1 - 0.02], [u0 + 0.02 + i * 0.045, Y0 + 0.27, v1 - 0.02], 0.003, dark);
  emitStrut(f, f.b.m, [u0 + 0.01, Y0 + 0.27, v1 - 0.02], [u0 + 0.255, Y0 + 0.285, v1 - 0.02], 0.004, dark);
  detail(f, () => {
    for (let i = 0; i < 5; i++) {
      emitStrut(f, f.b.m, [u0 + 0.02 + i * 0.045, Y0 + 0.17, v1 - 0.02], [u0 + 0.065 + i * 0.045, Y0 + 0.27, v1 - 0.02], 0.0015, tin);
      emitStrut(f, f.b.m, [u0 + 0.065 + i * 0.045, Y0 + 0.17, v1 - 0.02], [u0 + 0.02 + i * 0.045, Y0 + 0.27, v1 - 0.02], 0.0015, tin);
    }
  });
  door(c, -m * 0.2, vs + m * 0.228, Y0, 0.06, 0.084, ply);
  lantern(c, -m * 0.2 + 0.05, vs + m * 0.26, Y0 + 0.07);
  car(f, -m * 0.52, vs + m * 0.64, true, k('#e2a530'), Y0);
  groundRect(f, -m * 0.78, vs + m * 0.48, -m * 0.26, vs + m * 0.8, k('#8a8d90'), 1);
  groundPath(f, -m * 0.2, vs + m * 0.26, 0.02, hv - 0.04, 0.07, k('#c9c6bc'));
  detail(f, () => {
    for (const [pu, pv] of [[0.72, 0.56], [0.56, 0.72], [-0.8, -0.7]]) {
      f.cyl(s, pu * hu, Y0, pv * hv, 0.012, 0.07, k('#4f8a4a'), 6);
      f.dome(s, pu * hu, Y0 + 0.06, pv * hv, 0.032, k('#5f9a4a'), 7, 3, 1.3);
    }
    f.tree(hu * 0.76, -hv * 0.7, 0.42, 0.74, false, Y0);
  });
  bigTrees(c);
}

/** 38. Heliotrope (Rolf Disch, Freiburg): a cylinder house turning on one mast, ringed by balconies under a solar sail. */
function buildHeliotrope(lot: Lot): void {
  const c = mk(lot, 37);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#7fa550'));
  const wood = k('#d9b078'), white = k('#f4f2ea'), steel = k('#8f9aa2'), panel = k('#24406e');
  const uc = 0, vc = vs - m * 0.16, R = m * 0.44, seg = 14, fh = 0.09, y = Y0 + 0.12;
  f.cyl(s, uc, Y0, vc, R * 0.62, 0.03, k('#a8a49a'), 12);
  f.cyl(s, uc, Y0 + 0.03, vc, R * 0.24, y - Y0 - 0.03, steel, 10);
  for (let lvl = 0; lvl < 3; lvl++) {
    const yy = y + lvl * fh;
    lathe(f, uc, vc, [[R * 0.25, yy], [R, yy + 0.012]], seg, shade(wood, 0.8));
    lathe(f, uc, vc, [[R, yy + 0.012], [R, yy + fh]], seg, (_b, i) => (i % 2 ? wood : shade(wood, 0.9)));
    // glazed half faces the sun
    for (let i = 1; i < seg / 2; i++) facetWin(c, uc, vc, R, seg, i, 0.82, yy + 0.028, yy + fh - 0.012, white);
    for (let i = seg / 2 + 1; i < seg; i += 2) facetWin(c, uc, vc, R, seg, i, 0.4, yy + 0.038, yy + fh - 0.026, white);
    // balcony arc stepping round the drum
    const from = lvl * 2 - 1;
    for (let i = from; i < from + 8; i++) {
      const a = ((i - 0.5) / seg) * TAU, b = ((i + 0.5) / seg) * TAU, o = R + 0.05;
      const p = (q: number, r: number, h: number): V3 => [uc + Math.cos(q) * r, h, vc + Math.sin(q) * r];
      f.quad(s, p(b, R, yy + 0.016), p(a, R, yy + 0.016), p(a, o, yy + 0.016), p(b, o, yy + 0.016), white);
      f.quad(s, p(b, o, yy + 0.002), p(a, o, yy + 0.002), p(a, o, yy + 0.016), p(b, o, yy + 0.016), shade(white, 0.85));
      emitStrut(f, f.b.m, p(a, o, yy + 0.05), p(b, o, yy + 0.05), 0.003, steel);
      detail(f, () => emitStrut(f, f.b.m, p(a, o, yy + 0.016), p(a, o, yy + 0.05), 0.0025, steel));
    }
  }
  const ry = y + 3 * fh;
  lathe(f, uc, vc, [[R * 1.02, ry], [R * 0.98, ry + 0.014], [0, ry + 0.018]], seg, (b) => (b ? k('#6f9a4a') : white));
  // tilted photovoltaic sail on the mast head
  f.cyl(s, uc, ry + 0.014, vc, 0.016, 0.075, steel, 8);
  const sw = m * 0.56, sd = m * 0.3, lo = ry + 0.056, hi = ry + 0.16;
  const at = (tu: number, tv: number, off: number): V3 => [uc - sw + tu * 2 * sw, hi + (lo - hi) * tv + off, vc - sd + tv * 2 * sd];
  f.quad(s, at(0, 1, 0), at(1, 1, 0), at(1, 0, 0), at(0, 0, 0), white);
  f.quad(s, at(0, 0, -0.008), at(1, 0, -0.008), at(1, 1, -0.008), at(0, 1, -0.008), steel);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) f.quad(s, at((i + 0.08) / 6, (j + 0.9) / 3, 0.004), at((i + 0.92) / 6, (j + 0.9) / 3, 0.004), at((i + 0.92) / 6, (j + 0.1) / 3, 0.004), at((i + 0.08) / 6, (j + 0.1) / 3, 0.004), panel);
  // entry stair tube, lantern, meadow, bikes
  const ev = vc + R + 0.1;
  for (let i = 0; i < 6; i++) f.rbox(s, -0.045, ev - i * 0.03 - 0.015, 0.045, ev - i * 0.03 + 0.015, Y0 + i * 0.02, 0.012, white);
  lantern(c, 0.075, ev, Y0);
  groundPath(f, 0, ev + 0.02, 0, hv - 0.04, 0.07, k('#d6d0bc'));
  detail(f, () => {
    for (let i = 0; i < 3; i++) emitStrut(f, f.b.m, [m * 0.4 + i * 0.07, Y0 + 0.012, vs + m * 0.6], [m * 0.4 + i * 0.07, Y0 + 0.04, vs + m * 0.68], 0.006, k(['#d9493a', '#2f8fb0', '#4a4e54'][i]));
    for (const [pu, pv, col] of [[-0.66, 0.5, '#d8589a'], [-0.44, 0.72, '#f2d24a'], [0.72, 0.3, '#f6f2e6']] as const) flowerPatch(f, pu * hu, pv * hv, 0.045, k(col), LEAF);
    f.tree(-hu * 0.76, -hv * 0.68, 0.46, 0.76, false, Y0);
    f.tree(hu * 0.76, -hv * 0.66, 0.4, 0.78, false, Y0);
  });
  bigTrees(c);
}

/** 39. Melnikov house (Moscow, 1929): two interlocking white cylinders, hexagonal windows and one tall glazed front. */
function buildMelnikov(lot: Lot): void {
  const c = mk(lot, 38);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#7d9a55'));
  const white = k('#f5f2ea'), trim = k('#d6d1c4'), roof = k('#8a8f94'), dark = k('#4a3c34');
  const seg = 18, R = m * 0.4;
  const hex = (uc: number, vc: number, r: number, i: number, y: number, rad: number, glint: number): void => {
    const a = (i / seg) * TAU, d = r * Math.cos(Math.PI / seg) + 0.006;
    const ca = Math.cos(a), sa = Math.sin(a);
    const p = (du: number, dy: number): V3 => [uc + ca * d - sa * du, y + dy, vc + sa * d + ca * du];
    const pts = [p(rad * 0.62, 0), p(rad * 0.31, rad), p(-rad * 0.31, rad), p(-rad * 0.62, 0), p(-rad * 0.31, -rad), p(rad * 0.31, -rad)];
    for (let j = 0; j < 6; j++) f.tri(f.b.g, p(0, 0), pts[j], pts[(j + 1) % 6], dayGlassTint(WINDAY, WARM_LIT, c.lit > 0, 0.15), glow(c, i + glint, y * 10));
    detail(f, () => {
      for (let j = 0; j < 6; j++) emitStrut(f, s, pts[j], pts[(j + 1) % 6], 0.003, dark);
    });
  };
  const drum = (uc: number, vc: number, h: number): void => {
    lathe(f, uc, vc, [[R, Y0], [R, Y0 + h]], seg, white);
    lathe(f, uc, vc, [[R * 1.035, Y0 + h], [R * 1.035, Y0 + h + 0.022], [R * 0.9, Y0 + h + 0.022], [R * 0.9, Y0 + h + 0.008], [0, Y0 + h + 0.008]], seg, (b) => (b === 3 ? roof : trim));
  };
  const u1 = -m * 0.2, v1 = vs - m * 0.4, u2 = m * 0.22, v2 = vs - m * 0.02;
  drum(u1, v1, 0.37);
  // front drum is shorter and cut flat for the big window wall
  drum(u2, v2, 0.27);
  for (let row = 0; row < 4; row++) {
    const y = Y0 + 0.07 + row * 0.075;
    for (const i of [7, 8, 9, 10]) if ((i + row) % 2 === 0) hex(u1, v1, R, i, y, 0.028, 1);
    for (const i of [1, 2, 0]) if ((i + row) % 2 === 1) hex(u1, v1, R, i, y, 0.028, 2);
  }
  for (let row = 0; row < 3; row++) for (const i of [0, 1, 17]) if ((i + row) % 2 === 0) hex(u2, v2, R, i, Y0 + 0.07 + row * 0.072, 0.028, 3);
  for (let row = 0; row < 3; row++) hex(u2, v2, R, 7 + (row % 2), Y0 + 0.08 + row * 0.07, 0.024, 4);
  // flat entrance front with one tall window over the door
  const fv = v2 + R + 0.012, w = R * 0.6;
  f.rbox(s, u2 - w, v2 + R * 0.6, u2 + w, fv, Y0, 0.29, white, { top: trim });
  win(c, u2, fv, 0, 1, w - 0.026, Y0 + 0.125, Y0 + 0.264, dark);
  detail(f, () => {
    for (const du of [-w * 0.3, w * 0.3]) f.face(s, u2 + du, fv, 0, 1, -0.003, 0.003, Y0 + 0.125, Y0 + 0.264, dark, 0, 0.0075);
    for (const dy of [0.17, 0.215]) f.face(s, u2, fv, 0, 1, -w + 0.028, w - 0.028, Y0 + dy, Y0 + dy + 0.005, dark, 0, 0.0095);
  });
  door(c, u2, fv, Y0, 0.075, 0.092, dark);
  f.rbox(s, u2 - 0.07, fv + 0.004, u2 + 0.07, fv + 0.05, Y0 + 0.1, 0.012, trim);
  lantern(c, u2 + 0.058, fv + 0.022, Y0 + 0.06);
  // roof terrace rail on the front drum
  detail(f, () => {
    for (let i = 0; i < seg; i += 2) {
      const a = (i / seg) * TAU;
      f.box(f.b.m, u2 + Math.cos(a) * R * 0.97, Y0 + 0.292, v2 + Math.sin(a) * R * 0.97, 0.005, 0.03, 0.005, dark);
    }
  });
  // timber paling fence, birches and path
  groundPath(f, u2, fv + 0.05, m * 0.1, hv - 0.04, 0.07, k('#cfc7b0'));
  detail(f, () => {
    fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, 0.045, k('#a8825a'), 0.24, Y0);
    for (const [pu, pv, h] of [[-0.74, 0.52, 0.2], [-0.56, 0.72, 0.16], [0.78, -0.68, 0.22]] as const) {
      f.cyl(s, pu * hu, Y0, pv * hv, 0.007, h, k('#ece8dc'), 5, 0.005);
      f.dome(s, pu * hu, Y0 + h - 0.03, pv * hv, 0.048, k('#8cb74a'), 7, 3, 1.1);
    }
  });
  bigTrees(c);
}

/** 40. Straw-bale house: thick rounded lime-rendered walls, deep window reveals, a planted roof and a rain barrel. */
function buildStrawBale(lot: Lot): void {
  const c = mk(lot, 39);
  const { f, hu, hv, m, vs, k } = c;
  const s = f.b.s;
  ground(c, k('#8ea552'));
  const lime = k(c.pk(['#e2a866', '#d98a6a', '#ead39a'], 1)), turf = k('#5f8a3a'), turf2 = k('#78a046'), wood = k('#7a4e30'), stone = k('#948c7e');
  const u0 = -m * 0.7, u1 = m * 0.52, v0 = vs - m * 0.66, v1 = vs - m * 0.02, r = 0.085, h = 0.14;
  const walls = (y: number, hh: number, grow: number, col: RGB, top: RGB): void => {
    f.rbox(s, u0 - grow, v0 + r, u1 + grow, v1 - r, y, hh, col, { top });
    f.rbox(s, u0 + r, v0 - grow, u1 - r, v0 + r, y, hh, col, { top });
    f.rbox(s, u0 + r, v1 - r, u1 - r, v1 + grow, y, hh, col, { top });
    for (const [cu, cv] of [[u0 + r, v0 + r], [u1 - r, v0 + r], [u0 + r, v1 - r], [u1 - r, v1 - r]]) f.cyl(s, cu, y, cv, r + grow, hh, col, 16, r + grow, top);
  };
  walls(Y0, 0.03, 0.012, stone, stone);
  walls(Y0 + 0.03, h, 0, lime, shade(lime, 1.08));
  const y = Y0 + 0.03 + h;
  // planted roof with a timber eave, rising in two soft steps
  walls(y + 0.001, 0.02, 0.032, wood, wood);
  walls(y + 0.0215, 0.024, 0.008, turf, turf);
  const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
  lathe(f, uc, vc, [[(u1 - u0) * 0.4, y + 0.044], [(u1 - u0) * 0.3, y + 0.082], [(u1 - u0) * 0.14, y + 0.104], [0, y + 0.11]], 14, (b, i) => ((b + i) % 2 ? turf2 : turf), (v1 - v0) / (u1 - u0));
  f.cyl(s, uc - (u1 - u0) * 0.2, y + 0.06, vc - 0.03, 0.022, 0.11, lime, 9, 0.018, wood);
  // deep arched reveals
  for (const cu of [-0.44, 0.24]) {
    const u = cu * m;
    f.rbox(s, u - 0.052, v1 - 0.01, u + 0.052, v1 + 0.008, Y0 + 0.06, 0.066, shade(lime, 1.2));
    f.dome(s, u, Y0 + 0.126, v1 - 0.004, 0.04, shade(lime, 1.2), 10, 3, 0.55);
    win(c, u, v1 + 0.008, 0, 1, 0.036, Y0 + 0.072, Y0 + 0.118);
    f.rbox(s, u - 0.058, v1 + 0.009, u + 0.058, v1 + 0.026, Y0 + 0.05, 0.012, wood);
  }
  winSide(c, u1, v0 + r, v1 - r, 2, 0.03, Y0 + 0.07, Y0 + 0.125, wood);
  const du = -m * 0.1;
  door(c, du, v1, Y0, 0.062, 0.115, wood);
  f.dome(s, du, Y0 + 0.115, v1 + 0.006, 0.031, wood, 10, 3, 0.8);
  lantern(c, du + 0.052, v1 + 0.022, Y0 + 0.1);
  // rain barrel, woodpile, solar panel, veg beds, spare bales
  f.cyl(s, u1 + 0.05, Y0, v1 - r - 0.02, 0.036, 0.08, wood, 10, 0.036, k('#3f6f8a'));
  for (const dy of [0.018, 0.058]) f.cyl(s, u1 + 0.05, Y0 + dy, v1 - r - 0.02, 0.039, 0.006, k('#4a4e54'), 10);
  cropBed(f, -m * 0.76, vs + m * 0.26, -m * 0.18, vs + m * 0.78, k('#70503a'), k('#6fa83c'), 4);
  cropBed(f, m * 0.14, vs + m * 0.42, m * 0.8, vs + m * 0.78, k('#70503a'), k('#c9a43c'), 3);
  for (const [pu, pv, py] of [[0.72, -0.5, 0], [0.72, -0.34, 0], [0.72, -0.42, 1]] as const) f.rbox(s, pu * m, vs + pv * m, pu * m + 0.1, vs + pv * m + 0.062, Y0 + py * 0.045, 0.045, k(py ? '#e0c25a' : '#d4b44c'));
  groundPath(f, du, v1 + 0.03, 0, hv - 0.04, 0.06, k('#d2bc90'));
  detail(f, () => {
    for (let i = 0; i < 12; i++) f.box(s, u0 + 0.05 + hash01(i, 1, 5058) * (u1 - u0 - 0.1), y + 0.044, v1 - 0.06 + hash01(i, 2, 5058) * 0.04, 0.012, 0.014, 0.012, k(['#f2d24a', '#f6f2e6', '#c86aa8'][i % 3]));
    f.tree(-hu * 0.76, -hv * 0.7, 0.46, 0.82, false, Y0);
    f.tree(hu * 0.76, hv * 0.34, 0.4, 0.84, false, Y0);
  });
  bigTrees(c);
}

// ============================================================================
// CATALOG
// ============================================================================

/** Yard props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  h2_musgum_shell: 'urn coop wood veg',
  h2_dorze_bamboo: 'urn veg wood barrel',
  h2_samoan_fale: 'urn fish rocks',
  h2_korowai_treehouse: 'firewood urn rocks fish',
  h2_uros_reed_island: 'fish urn crates',
  h2_dogon_compound: 'urn wood coop',
  h2_kassena_painted: 'urn wood coop wash',
  h2_bhutan_farmhouse: 'veg wood hay coop',
  h2_khiva_iwan: 'urn pots bench well',
  h2_maramures_gate: 'well wood hay bench veg',
  h2_plovdiv_revival: 'bench flowers urn lamp pots',
  h2_berat_windows: 'pots bench wash urn veg',
  h2_curonian_fisher: 'fish bench wood veg barrel',
  h2_tallinn_stairwell: 'bench wood barrel bike',
  h2_appalachian_ihouse: 'wash wood bench veg doghouse',
  h2_bullnose_cottage: 'bench flowers mail birdbath veg',
  h2_outback_station: 'butt wood doghouse bbq cart',
  h2_cape_dutch: 'urn bench flowers cart veg',
  h2_thai_teak: 'urn pots fish bench',
  h2_rumah_gadang: 'urn veg coop',
  h2_newari_brick: 'urn pots bench crates',
  h2_ladakhi_white: 'wood veg urn hay',
  h2_chiloe_palafito: 'fish barrel crates',
  h2_valparaiso_tin: 'wash pots bike bench',
  h2_cusco_balcony: 'pots urn bench crates',
  h2_tbilisi_balcony: 'bench pots wash bike lamp',
  h2_lustron_steel: 'mail bins bbq swing picnic flowers',
  h2_quonset_home: 'mail wash bins doghouse veg bike',
  h2_futuro_pod: 'telescope rocks bike planter',
  h2_geodesic_home: 'veg bike telescope butt planter',
  h2_earth_mound: 'veg coop butt bench',
  h2_opal_dugout: 'rocks butt cart barrel',
  h2_dymaxion_round: 'bike planter mail picnic',
  h2_panel_tube: 'bike planter bbq bins',
  h2_tropical_prefab: 'bbq planter bike wash',
  h2_shed_roof_cluster: 'bike wood picnic bbq rocks butt',
  h2_tilted_remodel: 'veg bins mail bike bbq',
  h2_sun_tracker: 'planter bike bench rocks',
  h2_hex_cylinders: 'planter bike bench birdbath bins',
  h2_straw_bale: 'veg butt coop bench wood',
};

export const RES_HOUSES2_CATALOG: readonly ResidentialExpansionEntry[] = dressed<ResidentialExpansionEntry>([
  { id: 'h2_musgum_shell', label: 'Musgum Clay Shell House', style: 'Sahel Earth Vernacular', fn: buildMusgum, structures: ['house'], minEra: 1 },
  { id: 'h2_dorze_bamboo', label: 'Dorze Woven Bamboo Beehive', style: 'Ethiopian Highland Vernacular', fn: buildDorze, structures: ['house'], minEra: 1 },
  { id: 'h2_samoan_fale', label: 'Samoan Open Fale', style: 'Polynesian Vernacular', fn: buildFale, structures: ['house'], minEra: 1 },
  { id: 'h2_korowai_treehouse', label: 'Korowai Tree House', style: 'Papuan Vernacular', fn: buildTreeHouse, structures: ['house'], minEra: 1 },
  { id: 'h2_uros_reed_island', label: 'Uros Reed-Island Home', style: 'Andean Lake Vernacular', fn: buildUros, structures: ['house'], minEra: 1 },
  { id: 'h2_dogon_compound', label: 'Dogon Granary Compound', style: 'Malian Earth Vernacular', fn: buildDogon, structures: ['house'], minEra: 1 },
  { id: 'h2_kassena_painted', label: 'Kassena Painted Earth Compound', style: 'West African Vernacular', fn: buildTiebele, structures: ['house'], minEra: 1 },
  { id: 'h2_bhutan_farmhouse', label: 'Bhutanese Floating-Roof Farmhouse', style: 'Himalayan Vernacular', fn: buildBhutan, structures: ['house'], minEra: 1 },
  { id: 'h2_khiva_iwan', label: 'Khiva Iwan Courtyard House', style: 'Central Asian Vernacular', fn: buildKhiva, structures: ['house'], minEra: 1 },
  { id: 'h2_maramures_gate', label: 'Maramures Carved-Gate Homestead', style: 'Carpathian Timber', fn: buildMaramures, structures: ['house'], minEra: 1 },
  { id: 'h2_plovdiv_revival', label: 'Plovdiv Curved-Cornice Mansion', style: 'Bulgarian Revival', fn: buildPlovdiv, structures: ['house'], minEra: 2 },
  { id: 'h2_berat_windows', label: 'Berat Thousand-Windows House', style: 'Albanian Hill Town', fn: buildBerat, structures: ['house'], minEra: 2 },
  { id: 'h2_curonian_fisher', label: 'Curonian Fisher Cottage with Weathervane', style: 'Baltic Coast Timber', fn: buildCuronian, structures: ['house'], minEra: 2 },
  { id: 'h2_tallinn_stairwell', label: 'Tallinn Stone-Stairwell Timber House', style: 'Estonian Wooden Town', fn: buildTallinn, structures: ['house'], minEra: 3 },
  { id: 'h2_appalachian_ihouse', label: 'Appalachian Two-Porch I-House', style: 'Appalachian Vernacular', fn: buildIHouse, structures: ['house'], minEra: 2 },
  { id: 'h2_bullnose_cottage', label: 'Bullnose-Verandah Iron-Lace Cottage', style: 'Australian Victorian', fn: buildBullnose, structures: ['house'], minEra: 3 },
  { id: 'h2_outback_station', label: 'Outback Station Homestead with Windmill', style: 'Australian Bush', fn: buildOutback, structures: ['house'], minEra: 2 },
  { id: 'h2_cape_dutch', label: 'Cape Dutch Curved-Gable Farmhouse', style: 'Cape Dutch', fn: buildCapeDutch, structures: ['house'], minEra: 2 },
  { id: 'h2_thai_teak', label: 'Thai Teak Stilt Pavilions', style: 'Central Thai Vernacular', fn: buildThai, structures: ['house'], minEra: 2 },
  { id: 'h2_rumah_gadang', label: 'Minangkabau Horn-Roof House', style: 'Sumatran Vernacular', fn: buildGadang, structures: ['house'], minEra: 2 },
  { id: 'h2_newari_brick', label: 'Newari Carved-Window Brick House', style: 'Kathmandu Valley', fn: buildNewari, structures: ['house'], minEra: 2 },
  { id: 'h2_ladakhi_white', label: 'Ladakhi Whitewashed Flat-Roof House', style: 'Trans-Himalayan', fn: buildLadakh, structures: ['house'], minEra: 2 },
  { id: 'h2_chiloe_palafito', label: 'Chiloe Shingled Palafito', style: 'Chilean Archipelago', fn: buildPalafito, structures: ['house'], minEra: 2 },
  { id: 'h2_valparaiso_tin', label: 'Valparaiso Tin-Clad Hill House', style: 'Chilean Port Town', fn: buildValparaiso, structures: ['house'], minEra: 3 },
  { id: 'h2_cusco_balcony', label: 'Cusco Blue-Balcony House on Inca Stone', style: 'Andean Colonial', fn: buildCusco, structures: ['house'], minEra: 2 },
  { id: 'h2_tbilisi_balcony', label: 'Tbilisi Lace-Balcony House', style: 'Caucasian Town House', fn: buildTbilisi, structures: ['house'], minEra: 3 },
  { id: 'h2_lustron_steel', label: 'Enamel-Panel Steel Prefab', style: 'Postwar Prefab', fn: buildLustron, structures: ['house'], minEra: 4 },
  { id: 'h2_quonset_home', label: 'Quonset Arch Home', style: 'Surplus Prefab', fn: buildQuonset, structures: ['house'], minEra: 4 },
  { id: 'h2_futuro_pod', label: 'Saucer Pod House on Legs', style: 'Space-Age Modern', fn: buildFuturo, structures: ['house'], minEra: 4 },
  { id: 'h2_geodesic_home', label: 'Geodesic Dome Home', style: 'Geodesic', fn: buildGeodesic, structures: ['house'], minEra: 4 },
  { id: 'h2_earth_mound', label: 'Organic Earth-Mound House', style: 'Earth-Sheltered', fn: buildEarthMound, structures: ['house'], minEra: 5 },
  { id: 'h2_opal_dugout', label: 'Opal-Town Hillside Dugout', style: 'Underground Dwelling', fn: buildDugout, structures: ['house'], minEra: 4 },
  { id: 'h2_dymaxion_round', label: 'Round Aluminium Mast House', style: 'Dymaxion Prefab', fn: buildDymaxion, structures: ['house'], minEra: 4 },
  { id: 'h2_panel_tube', label: 'Yellow Panel Tube House', style: 'High-Tech Prefab', fn: buildZipUp, structures: ['house'], minEra: 5 },
  { id: 'h2_tropical_prefab', label: 'Porthole-Panel Tropical Prefab', style: 'Demountable Modern', fn: buildTropicale, structures: ['house'], minEra: 4 },
  { id: 'h2_shed_roof_cluster', label: 'Coastal Shed-Roof Cedar Cluster', style: 'Sea Ranch Modern', fn: buildSeaRanch, structures: ['house'], minEra: 4 },
  { id: 'h2_tilted_remodel', label: 'Tilted-Metal Remodel Bungalow', style: 'Deconstructivist', fn: buildDecon, structures: ['house'], minEra: 4 },
  { id: 'h2_sun_tracker', label: 'Sun-Tracking Cylinder House', style: 'Solar Modern', fn: buildHeliotrope, structures: ['house'], minEra: 5 },
  { id: 'h2_hex_cylinders', label: 'Interlocking Cylinder House with Hexagon Windows', style: 'Constructivist', fn: buildMelnikov, structures: ['house'], minEra: 4 },
  { id: 'h2_straw_bale', label: 'Round-Walled Straw-Bale House', style: 'Natural Building', fn: buildStrawBale, structures: ['house'], minEra: 5 },
], YARDS);
