/**
 * Shared dressing for the res*, homes* and com* catalog files: window frames and door surrounds for their local
 * `pane()` / `door()` helpers, and yard / forecourt props placed into whatever room a design leaves empty.
 * Everything here is near-only (hidden past the LOD zoom), so far triangle counts stay as they are.
 *
 * `dressed(entries, plan)` runs a design, reads which parts of the lot it covered, then stands the planned props in
 * free rectangles nearest their usual place (bins by the street, shed at the back). Placement depends only on the
 * design's own geometry and the lot's tile, so a building looks the same every load.
 */
import { rgb, shade, type GeoBatch, type RGB } from '../../geoKit.ts';
import { isSmokeEmis } from '../../smoke.ts';
import { WARM_LIT, dayGlassTint } from '../world/shared.ts';
import { detail, hash01, weatherCol, type Frame, type Lot } from '../kit.ts';

/** `detail()`, but never writes into a far-only scope. */
function near(f: Frame, fn: () => void): void {
  const s = f.b.s;
  if (s.sink && s.sink === s.lodFar) return;
  detail(f, fn);
}

const TRIM = rgb('#ebe4d2');
const BAR = rgb('#e6e2d8');
const HOOD = rgb('#6a5a4a');
const BRASS = rgb('#e8c25a');

export interface WinTrimOpts {
  /** Sill, lintel and jamb colour. */
  trim?: RGB;
  /** Glazing bar colour; null for none. */
  bar?: RGB | null;
  /** Shutter colour (only where windows stand well apart). */
  shutter?: RGB;
  /** Skip the jambs (the caller already draws a frame). */
  noJambs?: boolean;
  /** Skip the projecting sill (a balcony or ledge already sits there). */
  noSill?: boolean;
  /** Skip the lintel (a shop fascia already sits there). */
  noLintel?: boolean;
}

/** A projecting ledge on a wall: its top and front only (the underside and ends are never seen from above). */
function ledge(f: Frame, bat: GeoBatch, cu: number, cv: number, nu: number, nv: number, a: number, b: number, depth: number, y: number, h: number, col: RGB): void {
  const at = (t: number, d: number, yy: number): [number, number, number] => [cu + nv * t + nu * d, yy, cv - nu * t + nv * d];
  f.quad(bat, at(a, depth, y + h), at(b, depth, y + h), at(b, 0.001, y + h), at(a, 0.001, y + h), col);
  f.face(bat, cu, cv, nu, nv, a, b, y, y + h, shade(col, 0.86), 0, depth);
}

/** Windows trimmed so far on each building (a lot gets its own frame), so many-windowed designs stay affordable. */
const trimmed = new WeakMap<Frame, number>();
const FULL_TRIMS = 32;
const LINTEL_TRIMS = 72;

/**
 * Sill, lintel, jambs and glazing bars for a pane drawn with `f.face(.., off)` on the plane through (cu, cv) with
 * normal (nu, nv); t0..t1 are the same tangential offsets the pane was drawn with.
 */
export function winTrim(f: Frame, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, off: number, o: WinTrimOpts = {}): void {
  const w = t1 - t0, h = y1 - y0;
  if (w < 0.016 || h < 0.016 || w > 0.3) return;
  near(f, () => {
    const s = f.b.s;
    const trim = o.trim ?? TRIM;
    const bar = o.bar === undefined ? BAR : o.bar;
    const done = trimmed.get(f) ?? 0;
    trimmed.set(f, done + 1);
    // past the first few dozen, a window keeps just its lintel, and past that nothing
    if (done >= FULL_TRIMS) {
      if (done < LINTEL_TRIMS && w <= 0.11 && !o.noLintel) f.face(s, cu, cv, nu, nv, t0 - 0.006, t1 + 0.006, y1 + 0.0006, y1 + 0.0086, shade(trim, 0.94), 0, off + 0.0074);
      return;
    }
    // a big glazed wall only takes its bars: a sill and lintel would read as a shelf across the room
    if (w > 0.11 || h > 0.1) {
      if (bar) {
        const n = Math.min(4, Math.round(w / 0.045));
        for (let i = 1; i < n; i++) f.face(s, cu, cv, nu, nv, t0 + (w * i) / n - 0.0022, t0 + (w * i) / n + 0.0022, y0, y1, bar, 0, off + 0.0042);
      }
      return;
    }
    if (!o.noSill) ledge(f, s, cu, cv, nu, nv, t0 - 0.006, t1 + 0.006, off + 0.0105, y0 - 0.01, 0.0094, trim);
    if (!o.noLintel) f.face(s, cu, cv, nu, nv, t0 - 0.006, t1 + 0.006, y1 + 0.0006, y1 + 0.0086, shade(trim, 0.94), 0, off + 0.0074);
    if (!o.noJambs && w >= 0.045) {
      for (const [a, b] of [[t0 - 0.006, t0 - 0.0005], [t1 + 0.0005, t1 + 0.006]]) f.face(s, cu, cv, nu, nv, a, b, y0, y1, trim, 0, off + 0.0025);
    }
    if (bar) {
      const n = w > 0.075 ? 2 : 1;
      for (let i = 1; i <= n; i++) {
        const m = t0 + (w * i) / (n + 1);
        f.face(s, cu, cv, nu, nv, m - 0.0022, m + 0.0022, y0, y1, bar, 0, off + 0.0042);
      }
      if (h > 0.05 && w >= 0.04) f.face(s, cu, cv, nu, nv, t0, t1, y0 + h * 0.6 - 0.002, y0 + h * 0.6 + 0.002, bar, 0, off + 0.0082);
    }
    if (o.shutter) {
      const sw = Math.min(0.017, w * 0.42);
      for (const [a, b] of [[t0 - 0.008 - sw, t0 - 0.008], [t1 + 0.008, t1 + 0.008 + sw]]) {
        f.face(s, cu, cv, nu, nv, a, b, y0 - 0.001, y1 + 0.001, o.shutter, 0, off + 0.003);
        f.face(s, cu, cv, nu, nv, a + 0.002, b - 0.002, y0 + h * 0.46, y0 + h * 0.54, shade(o.shutter, 0.7), 0, off + 0.007);
      }
    }
  });
}

const GLASS_DAY = rgb('#56748c');

/**
 * A near-only row of `n` small windows on a wall a design left blank, spread over the tangential run a..b of the face
 * through (cu, cv) with normal (nu, nv). `office` keeps the glow in the office band.
 */
export function wallWindows(lot: Lot, cu: number, cv: number, nu: number, nv: number, a: number, b: number, n: number, y: number, w: number, h: number, office = false, o: WinTrimOpts = {}): void {
  const f = lot.f;
  const lit = lot.abandoned || lot.damaged || lot.scorched ? 0 : lot.lit;
  near(f, () => {
    const cell = (b - a) / n;
    for (let i = 0; i < n; i++) {
      const t = a + (i + 0.5) * cell, k = hash01(lot.tx * 31 + i * 7 + Math.round(t * 97), lot.ty * 17 + Math.round(y * 113), 3391);
      const on = lit > 0 && k < 0.7;
      f.face(f.b.g, cu, cv, nu, nv, t - w / 2, t + w / 2, y, y + h, dayGlassTint(GLASS_DAY, WARM_LIT, on, 0.15), on ? (office ? 0.2 : 0.42 + k * 0.4) : 0, 0.004);
      winTrim(f, cu, cv, nu, nv, t - w / 2, t + w / 2, y, y + h, 0.004, o);
    }
  });
}

export interface DoorTrimOpts {
  trim?: RGB;
  /** Small roof slab over the door; false for none, or a colour. */
  hood?: RGB | false;
  /** A doorstep on the ground in front (only where no stoop or deck is there already). */
  step?: boolean;
}

/**
 * Surround, door panels, knob and drip hood for a door leaf on a wall facing (nu, nv) through the point (u, v) on the
 * wall plane, the leaf standing `proud` in front of it.
 */
export function doorTrimAt(f: Frame, u: number, v: number, nu: number, nv: number, y: number, w: number, h: number, col: RGB, proud: number, o: DoorTrimOpts = {}): void {
  if (w < 0.02 || h < 0.03) return;
  near(f, () => {
    const s = f.b.s;
    const trim = o.trim ?? TRIM;
    const hw = w / 2;
    for (const [a, b] of [[-hw - 0.008, -hw - 0.0008], [hw + 0.0008, hw + 0.008]]) f.face(s, u, v, nu, nv, a, b, y, y + h, trim, 0, proud + 0.0045);
    ledge(f, s, u, v, nu, nv, -hw - 0.011, hw + 0.011, proud + 0.007, y + h + 0.0006, 0.009, shade(trim, 0.93));
    if (o.hood !== false) ledge(f, s, u, v, nu, nv, -hw - 0.017, hw + 0.017, proud + 0.024, y + h + 0.0098, 0.0055, o.hood ?? HOOD);
    const panel = shade(col, col[0] + col[1] + col[2] > 0.5 ? 0.78 : 1.5);
    f.face(s, u, v, nu, nv, -hw * 0.6, hw * 0.6, y + h * 0.56, y + h * 0.88, panel, 0, proud + 0.0042);
    f.face(s, u, v, nu, nv, hw * 0.45, hw * 0.45 + 0.006, y + h * 0.47, y + h * 0.53, BRASS, 0, proud + 0.0042);
    if (o.step) ledge(f, s, u, v, nu, nv, -hw - 0.012, hw + 0.012, proud + 0.024, y, 0.011, shade(trim, 0.86));
  });
}

/* ------------------------------------------------------------------------------------------------ */
/* Yard props                                                                                        */
/* ------------------------------------------------------------------------------------------------ */

interface P {
  f: Frame;
  lot: Lot;
  /** Centre and ground height. */
  u: number;
  v: number;
  y: number;
  /** True when the prop was turned a quarter (its long side runs along v). */
  turned: boolean;
  /** Stable 0..1 roll per (tile, prop, channel). */
  r: (k: number) => number;
  c: (hex: string) => RGB;
  lit: number;
  /** Box / cylinder in prop space: a along the long side, b across. */
  bx: (a: number, b: number, y: number, sa: number, sy: number, sb: number, col: RGB, bat?: GeoBatch) => void;
  cy: (a: number, b: number, y: number, r: number, h: number, col: RGB, seg?: number, topR?: number, bat?: GeoBatch) => void;
  dome: (a: number, b: number, y: number, r: number, col: RGB, hs?: number) => void;
  tri: (p: [number, number, number], q: [number, number, number], s: [number, number, number], col: RGB) => void;
  /** A four-faced plant tuft (much cheaper than a dome). */
  tuft: (a: number, b: number, y: number, r: number, h: number, col: RGB) => void;
  quad: (p: [number, number, number], q: [number, number, number], s: [number, number, number], t: [number, number, number], col: RGB) => void;
}

interface Def {
  /** Footprint: long side and cross side. */
  w: number;
  d: number;
  /** Where on the lot it likes to be, in half-extent units (-1..1); the second is the mirror choice. */
  at: [number, number][];
  draw: (p: P) => void;
}

const WOOD = ['#9a6e44', '#86603c', '#b08a5c', '#6f5238'];
const CLOTH = ['#d8504a', '#f2efe6', '#4f86c6', '#e8b73c', '#5ea06a', '#c878b0', '#e88a50'];
const BLOOM = ['#e0607a', '#f2c03c', '#a48ad8', '#f6f2e6', '#e8704a'];
const LEAF = ['#4f8a38', '#64a044', '#3f7c35', '#79ac4c'];
const pickOf = (arr: readonly string[], x: number): string => arr[Math.min(arr.length - 1, Math.floor(x * arr.length))];

/** A small gable roof along a over the box a in [-sa/2, sa/2], b in [-sb/2, sb/2]. */
function miniGable(p: P, sa: number, sb: number, y: number, rise: number, roof: RGB, end: RGB): void {
  const a = sa / 2, b = sb / 2 + 0.008, e = a + 0.006;
  p.quad([-e, y, b], [e, y, b], [e, y + rise, 0], [-e, y + rise, 0], roof);
  p.quad([e, y, -b], [-e, y, -b], [-e, y + rise, 0], [e, y + rise, 0], shade(roof, 0.82));
  p.tri([a, y, sb / 2], [a, y, -sb / 2], [a, y + rise * 0.86, 0], end);
  p.tri([-a, y, -sb / 2], [-a, y, sb / 2], [-a, y + rise * 0.86, 0], end);
}

/** Flat ring of spokes reading as a wheel in the a-y plane at cross offset b. */
function wheel(p: P, a: number, b: number, y: number, r: number): void {
  const tyre = p.c('#4a4f56');
  for (let i = 0; i < 5; i++) {
    const t0 = (i / 5) * Math.PI * 2, t1 = ((i + 1) / 5) * Math.PI * 2;
    const q = (t: number, k: number): [number, number, number] => [a + Math.cos(t) * r * k, y + Math.sin(t) * r * k, b];
    p.quad(q(t0, 1), q(t1, 1), q(t1, 0.68), q(t0, 0.68), tyre);
    p.quad(q(t1, 1), q(t0, 1), q(t0, 0.68), q(t1, 0.68), tyre);
  }
}

const PROPS: Record<string, Def> = {
  shed: {
    w: 0.13, d: 0.095, at: [[-1, -1], [1, -1]],
    draw: (p) => {
      const wall = p.c(pickOf(['#a47a4e', '#7f9a86', '#b06a50', '#8a94a0', '#c2a468'], p.r(1)));
      p.bx(0, 0, p.y, 0.11, 0.062, 0.075, wall);
      miniGable(p, 0.11, 0.075, p.y + 0.0625, 0.034, p.c(pickOf(['#5c5048', '#8a4a38', '#4f6070'], p.r(2))), wall);
      p.bx(-0.02, 0.0395, p.y, 0.028, 0.048, 0.004, p.c('#5a3f2a'));
      p.bx(0.028, 0.0395, p.y + 0.026, 0.024, 0.02, 0.004, p.c('#4f6c80'));
      p.bx(0.028, 0.0425, p.y + 0.022, 0.03, 0.004, 0.006, p.c('#e8e0cc'));
    },
  },
  glasshouse: {
    w: 0.13, d: 0.09, at: [[1, -0.7], [-1, -0.7]],
    draw: (p) => {
      const frame = p.c('#e8ece8');
      p.bx(0, 0, p.y, 0.11, 0.012, 0.07, p.c('#8a6f52'));
      p.bx(0, 0, p.y + 0.012, 0.104, 0.036, 0.064, p.c('#8fc0c4'), p.f.b.g);
      miniGable(p, 0.104, 0.064, p.y + 0.0485, 0.028, p.c('#a8d4d8'), p.c('#8fc0c4'));
      for (const a of [-0.052, 0, 0.052]) p.bx(a, 0.033, p.y + 0.012, 0.005, 0.037, 0.003, frame);
      p.bx(0, 0, p.y + 0.075, 0.118, 0.005, 0.006, frame);
      for (let i = 0; i < 3; i++) p.tuft(-0.034 + i * 0.034, 0.042, p.y, 0.008, 0.012, p.c(pickOf(LEAF, p.r(i + 3))));
    },
  },
  wash: {
    w: 0.17, d: 0.04, at: [[0.9, -0.45], [-0.9, -0.45]],
    draw: (p) => {
      const post = p.c('#b9b4aa');
      for (const a of [-0.078, 0.078]) {
        p.bx(a, 0, p.y, 0.006, 0.075, 0.006, post);
        p.bx(a, 0, p.y + 0.075, 0.008, 0.004, 0.026, post);
      }
      p.bx(0, 0, p.y + 0.069, 0.156, 0.0025, 0.0025, p.c('#d8d4c8'));
      let a = -0.064;
      for (let i = 0; i < 4; i++) {
        const w = 0.02 + p.r(i + 5) * 0.014, h = 0.022 + p.r(i + 9) * 0.02;
        p.bx(a + w / 2, 0, p.y + 0.0685 - h, w, h, 0.004, p.c(pickOf(CLOTH, p.r(i + 1))));
        a += w + 0.008;
      }
    },
  },
  bins: {
    w: 0.082, d: 0.032, at: [[1, 0.45], [-1, 0.45]],
    draw: (p) => {
      const cols = ['#4f7a4c', '#3f6ea8', '#6a6e74'];
      for (let i = 0; i < 3; i++) {
        const a = -0.027 + i * 0.027;
        const col = p.c(cols[(i + Math.floor(p.r(1) * 3)) % 3]);
        p.bx(a, 0, p.y, 0.021, 0.03, 0.022, col);
        p.bx(a, -0.002, p.y + 0.03, 0.024, 0.005, 0.027, shade(col, 1.25));
        p.bx(a, 0.0125, p.y + 0.014, 0.01, 0.008, 0.003, p.c('#e8e6de'));
      }
    },
  },
  bike: {
    w: 0.072, d: 0.02, at: [[-0.55, 0.75], [0.55, 0.75]],
    draw: (p) => {
      wheel(p, -0.022, 0, p.y + 0.0155, 0.0155);
      wheel(p, 0.022, 0, p.y + 0.0155, 0.0155);
      const col = p.c(pickOf(['#d8463c', '#3f86c8', '#e8b030', '#4fa060'], p.r(1)));
      p.bx(0, 0.0045, p.y + 0.022, 0.04, 0.005, 0.004, col);
      p.bx(-0.008, 0.0045, p.y + 0.024, 0.005, 0.014, 0.004, col);
      p.bx(0.022, 0.0045, p.y + 0.02, 0.004, 0.022, 0.004, col);
      p.bx(-0.008, 0.0045, p.y + 0.038, 0.016, 0.004, 0.008, p.c('#5a4030'));
      p.bx(0.022, 0.0045, p.y + 0.042, 0.004, 0.004, 0.018, p.c('#b0b4ba'));
    },
  },
  bench: {
    w: 0.076, d: 0.034, at: [[-0.55, 0.9], [0.55, 0.9]],
    draw: (p) => {
      const wood = p.c(pickOf(WOOD, p.r(1))), iron = p.c('#4f565e');
      for (const a of [-0.03, 0.03]) p.bx(a, 0, p.y, 0.005, 0.017, 0.022, iron);
      p.bx(0, 0.002, p.y + 0.017, 0.072, 0.005, 0.024, wood);
      p.bx(0, -0.011, p.y + 0.028, 0.072, 0.008, 0.004, wood);
      p.bx(0, -0.011, p.y + 0.039, 0.072, 0.007, 0.004, shade(wood, 0.92));
      for (const a of [-0.033, 0.033]) p.bx(a, -0.011, p.y + 0.022, 0.004, 0.024, 0.005, iron);
    },
  },
  picnic: {
    w: 0.09, d: 0.075, at: [[0.6, 0.5], [-0.6, 0.5]],
    draw: (p) => {
      const wood = p.c(pickOf(WOOD, p.r(1)));
      p.bx(0, 0, p.y + 0.032, 0.085, 0.006, 0.034, wood);
      for (const b of [-0.03, 0.03]) p.bx(0, b, p.y + 0.018, 0.085, 0.005, 0.013, shade(wood, 0.9));
      for (const a of [-0.03, 0.03]) {
        p.bx(a, 0, p.y, 0.006, 0.032, 0.006, shade(wood, 0.75));
        p.bx(a, 0, p.y + 0.012, 0.006, 0.005, 0.064, shade(wood, 0.75));
      }
      p.cy(-0.014, 0, p.y + 0.038, 0.008, 0.012, p.c('#4f86c6'), 6);
      p.bx(0.018, 0.004, p.y + 0.038, 0.018, 0.005, 0.012, p.c('#e8b73c'));
    },
  },
  veg: {
    w: 0.14, d: 0.07, at: [[-0.95, -0.2], [0.95, -0.2]],
    draw: (p) => {
      const edge = p.c('#a98660'), soil = p.c('#6a4f3a');
      for (const b of [-0.031, 0.031]) p.bx(0, b, p.y, 0.138, 0.016, 0.006, edge);
      for (const a of [-0.066, 0.066]) p.bx(a, 0, p.y, 0.006, 0.016, 0.056, edge);
      p.bx(0, 0, p.y, 0.126, 0.011, 0.056, soil);
      for (let i = 0; i < 5; i++) {
        const a = -0.048 + i * 0.024;
        for (const b of [-0.014, 0.014]) {
          const k = p.r(i * 2 + (b > 0 ? 1 : 0));
          p.tuft(a, b, p.y + 0.011, 0.01, 0.009 + k * 0.01, p.c(pickOf(LEAF, k)));
          if (k > 0.7) p.bx(a + 0.004, b, p.y + 0.017, 0.005, 0.005, 0.005, p.c(k > 0.85 ? '#e2503c' : '#ee9a32'));
        }
      }
    },
  },
  flowers: {
    w: 0.11, d: 0.03, at: [[-0.6, 1], [0.6, 1]],
    draw: (p) => {
      p.bx(0, 0, p.y, 0.106, 0.014, 0.026, p.c('#b9a688'));
      for (let i = 0; i < 6; i++) {
        const a = -0.042 + i * 0.0168;
        p.tuft(a, 0, p.y + 0.014, 0.01, 0.008, p.c(pickOf(LEAF, p.r(i))));
        p.bx(a + 0.002, 0.003, p.y + 0.019, 0.007, 0.006, 0.007, p.c(pickOf(BLOOM, p.r(i + 11))));
      }
    },
  },
  wood: {
    w: 0.1, d: 0.042, at: [[1, -0.3], [-1, -0.3]],
    draw: (p) => {
      for (let row = 0; row < 3; row++) {
        const n = 5 - row;
        for (let i = 0; i < n; i++) {
          const a = -0.036 + row * 0.009 + i * 0.018;
          p.bx(a, 0, p.y + row * 0.0145, 0.016, 0.0135, 0.036, p.c(pickOf(WOOD, p.r(row * 7 + i))));
          p.bx(a, 0.0195, p.y + row * 0.0145 + 0.003, 0.009, 0.008, 0.003, p.c('#dcb98a'));
        }
      }
    },
  },
  barrel: {
    w: 0.064, d: 0.038, at: [[0.7, 0.7], [-0.7, 0.7]],
    draw: (p) => {
      for (const [a, b, h] of [[-0.016, -0.003, 0.038], [0.016, 0.005, 0.034]] as const) {
        const col = p.c(pickOf(WOOD, p.r(a > 0 ? 2 : 1)));
        p.cy(a, b, p.y, 0.012, h, col, 8, 0.011);
        for (const k of [0.24, 0.7]) p.cy(a, b, p.y + h * k, 0.0128, 0.004, p.c('#4c4f54'), 8, 0.0128);
      }
    },
  },
  crates: {
    w: 0.076, d: 0.042, at: [[-0.8, 0.65], [0.8, 0.65]],
    draw: (p) => {
      const boxes = [[-0.019, 0, 0, 0.032], [0.019, 0.002, 0, 0.03], [-0.008, 0, 0.0282, 0.026]] as const;
      boxes.forEach(([a, b, y, s], i) => {
        const col = p.c(pickOf(['#c29a62', '#a8804c', '#cfae74'], p.r(i)));
        p.bx(a, b, p.y + y, s, 0.027, s * 0.95, col);
        p.bx(a, b, p.y + y + 0.027, s * 1.04, 0.0035, s, shade(col, 0.8));
        if (i === 2 || p.r(i + 4) > 0.6) p.tuft(a, b, p.y + y + 0.031, 0.009, 0.008, p.c(pickOf(BLOOM, p.r(i + 8))));
      });
    },
  },
  produce: {
    w: 0.13, d: 0.04, at: [[-0.5, 0.9], [0.5, 0.9]],
    draw: (p) => {
      const fruit = ['#e2503c', '#ee9a32', '#8ab43c', '#d8c040', '#8a4a86'];
      for (let i = 0; i < 4; i++) {
        const a = -0.048 + i * 0.032;
        p.bx(a, 0, p.y, 0.028, 0.02 + (i % 2) * 0.006, 0.032, p.c('#b08a5c'));
        const col = p.c(fruit[(i + Math.floor(p.r(1) * 5)) % 5]);
        for (const [da, db] of [[-0.006, -0.007], [0.007, 0.004], [-0.004, 0.008]]) p.tuft(a + da, db, p.y + 0.02 + (i % 2) * 0.006, 0.007, 0.009, col);
      }
    },
  },
  mail: {
    w: 0.03, d: 0.024, at: [[0.35, 1], [-0.35, 1]],
    draw: (p) => {
      p.bx(0, 0, p.y, 0.006, 0.034, 0.006, p.c('#8a6f52'));
      const col = p.c(pickOf(['#d8463c', '#3f6ea8', '#3f8a5c', '#e8e4da'], p.r(1)));
      p.bx(0, 0, p.y + 0.034, 0.024, 0.016, 0.017, col);
      p.bx(0, 0, p.y + 0.05, 0.026, 0.003, 0.019, shade(col, 0.75));
      p.bx(0.013, 0, p.y + 0.046, 0.003, 0.014, 0.008, p.c('#f2c230'));
    },
  },
  birdbath: {
    w: 0.04, d: 0.04, at: [[-0.45, 0.55], [0.45, 0.55]],
    draw: (p) => {
      const stone = p.c('#d8d4c8');
      p.cy(0, 0, p.y, 0.011, 0.006, stone, 8);
      p.cy(0, 0, p.y + 0.006, 0.005, 0.022, stone, 6, 0.0045);
      p.cy(0, 0, p.y + 0.028, 0.008, 0.008, stone, 8, 0.018);
      p.cy(0, 0, p.y + 0.036, 0.015, 0.0015, p.c('#6fb0c8'), 8);
      p.dome(0.01, 0.004, p.y + 0.0375, 0.0045, p.c('#c86a3c'));
    },
  },
  swing: {
    w: 0.11, d: 0.055, at: [[0.75, -0.75], [-0.75, -0.75]],
    draw: (p) => {
      const col = p.c(pickOf(['#d8463c', '#3f86c8', '#4fa060'], p.r(1)));
      for (const a of [-0.048, 0.048]) {
        for (const s of [-1, 1]) {
          p.quad([a - 0.003, p.y, s * 0.024], [a + 0.003, p.y, s * 0.024], [a + 0.003, p.y + 0.074, s * 0.002], [a - 0.003, p.y + 0.074, s * 0.002], col);
          p.quad([a + 0.003, p.y, s * 0.024], [a - 0.003, p.y, s * 0.024], [a - 0.003, p.y + 0.074, s * 0.002], [a + 0.003, p.y + 0.074, s * 0.002], col);
        }
      }
      p.bx(0, 0, p.y + 0.073, 0.104, 0.005, 0.007, col);
      for (const a of [-0.022, 0.022]) {
        for (const d of [-0.009, 0.009]) p.bx(a + d, 0, p.y + 0.026, 0.0018, 0.047, 0.0018, p.c('#c8ccd0'));
        p.bx(a, 0, p.y + 0.022, 0.024, 0.004, 0.012, p.c('#8a5c3a'));
      }
    },
  },
  sandbox: {
    w: 0.08, d: 0.07, at: [[-0.7, -0.6], [0.7, -0.6]],
    draw: (p) => {
      const edge = p.c('#c89a62');
      for (const b of [-0.03, 0.03]) p.bx(0, b, p.y, 0.076, 0.014, 0.007, edge);
      for (const a of [-0.0345, 0.0345]) p.bx(a, 0, p.y, 0.007, 0.014, 0.053, edge);
      p.bx(0, 0, p.y, 0.062, 0.009, 0.053, p.c('#e8d6a0'));
      p.dome(-0.012, 0.006, p.y + 0.009, 0.014, p.c('#dcc688'), 0.6);
      p.cy(0.017, -0.008, p.y + 0.009, 0.007, 0.012, p.c('#d8463c'), 6, 0.009);
      p.bx(0.008, 0.014, p.y + 0.009, 0.022, 0.005, 0.006, p.c('#3f86c8'));
    },
  },
  bbq: {
    w: 0.07, d: 0.05, at: [[0.8, -0.2], [-0.8, -0.2]],
    draw: (p) => {
      const iron = p.c('#4a4f56');
      for (const a of [-0.012, 0.012]) for (const b of [-0.008, 0.008]) p.bx(a, b, p.y, 0.003, 0.024, 0.003, iron);
      p.bx(0, 0, p.y + 0.024, 0.034, 0.014, 0.024, p.c('#c0463a'));
      p.bx(0, 0, p.y + 0.038, 0.03, 0.002, 0.02, iron);
      for (const a of [-0.008, 0.006]) p.bx(a, 0, p.y + 0.04, 0.008, 0.004, 0.014, p.c('#a8603c'));
      p.bx(0.028, 0, p.y, 0.012, 0.022, 0.014, p.c('#d8d0bc'));
    },
  },
  butt: {
    w: 0.032, d: 0.032, at: [[-1, -0.7], [1, -0.7]],
    draw: (p) => {
      const col = p.c(pickOf(['#4f7a5c', '#4f6a8a', '#7a5a40'], p.r(1)));
      p.cy(0, 0, p.y, 0.014, 0.042, col, 8, 0.013);
      p.cy(0, 0, p.y + 0.042, 0.015, 0.005, shade(col, 1.25), 8, 0.012);
      p.bx(0, 0.015, p.y + 0.01, 0.005, 0.006, 0.005, p.c('#c8b060'));
    },
  },
  doghouse: {
    w: 0.052, d: 0.048, at: [[0.9, 0], [-0.9, 0]],
    draw: (p) => {
      const wall = p.c(pickOf(['#c8845a', '#d8c89a', '#8aa0b0'], p.r(1)));
      p.bx(0, 0, p.y, 0.042, 0.028, 0.034, wall);
      miniGable(p, 0.042, 0.034, p.y + 0.0285, 0.018, p.c('#8a3f34'), wall);
      p.bx(0, 0.0185, p.y, 0.014, 0.019, 0.003, p.c('#4a3426'));
      p.dome(0.022, 0.019, p.y, 0.005, p.c('#c8ccd0'), 0.6);
    },
  },
  coop: {
    w: 0.11, d: 0.07, at: [[-0.85, -0.75], [0.85, -0.75]],
    draw: (p) => {
      const wall = p.c('#b9704a');
      for (const a of [-0.042, -0.006]) for (const b of [-0.018, 0.018]) p.bx(a, b, p.y, 0.004, 0.012, 0.004, p.c('#7a5a40'));
      p.bx(-0.024, 0, p.y + 0.012, 0.046, 0.028, 0.044, wall);
      miniGable(p, 0.046, 0.044, p.y + 0.0405, 0.018, p.c('#6a6058'), wall);
      p.quad([-0.012, p.y + 0.012, 0.042], [-0.002, p.y + 0.012, 0.042], [-0.002, p.y + 0.02, 0.0222], [-0.012, p.y + 0.02, 0.0222], p.c('#a8804c'));
      for (let i = 0; i < 3; i++) {
        const a = 0.016 + p.r(i) * 0.03, b = -0.024 + i * 0.024;
        const col = p.c(pickOf(['#f2efe6', '#b8643c', '#e8c890'], p.r(i + 3)));
        p.bx(a, b, p.y + 0.006, 0.014, 0.01, 0.009, col);
        p.bx(a + 0.007, b, p.y + 0.014, 0.006, 0.008, 0.006, col);
        p.bx(a + 0.007, b, p.y + 0.022, 0.004, 0.003, 0.002, p.c('#d8362c'));
        p.bx(a, b, p.y, 0.002, 0.006, 0.002, p.c('#e8a030'));
      }
    },
  },
  pots: {
    w: 0.076, d: 0.028, at: [[0.55, 0.95], [-0.55, 0.95]],
    draw: (p) => {
      const clay = p.c('#c0683c');
      for (let i = 0; i < 3; i++) {
        const a = -0.026 + i * 0.026, s = 0.75 + p.r(i) * 0.4;
        p.cy(a, 0, p.y, 0.0075 * s, 0.018 * s, clay, 7, 0.01 * s);
        p.tuft(a, 0, p.y + 0.018 * s, 0.012 * s, 0.018 * s, p.c(pickOf(LEAF, p.r(i + 3))));
        if (p.r(i + 6) > 0.4) p.bx(a + 0.003, 0.004, p.y + 0.027 * s, 0.006, 0.005, 0.006, p.c(pickOf(BLOOM, p.r(i + 9))));
      }
    },
  },
  tree: {
    w: 0.085, d: 0.085, at: [[-0.95, 0.9], [0.95, 0.9]],
    draw: (p) => {
      p.cy(0, 0, p.y, 0.007, 0.05, p.c('#6e5236'), 5);
      const leaf = p.c(pickOf(LEAF, p.r(1)));
      const r = 0.034 + p.r(2) * 0.008;
      p.dome(0, 0, p.y + 0.045, r, leaf, 1.15);
      p.dome(r * 0.3, r * 0.2, p.y + 0.045 + r * 0.6, r * 0.66, shade(leaf, 1.14), 1.1);
    },
  },
  hedge: {
    w: 0.19, d: 0.032, at: [[-0.55, 0.95], [0.55, 0.95]],
    draw: (p) => {
      const leaf = p.c(pickOf(LEAF, p.r(1)));
      p.bx(0, 0, p.y, 0.17, 0.028, 0.024, leaf);
      for (let i = 0; i < 4; i++) p.tuft(-0.064 + i * 0.043, 0, p.y + 0.0285, 0.014, 0.012, shade(leaf, 1.16));
    },
  },
  lawnbed: {
    w: 0.15, d: 0.1, at: [[0.75, 0.7], [-0.75, 0.7]],
    draw: (p) => {
      p.bx(0, 0, p.y, 0.14, 0.007, 0.09, p.c('#b9ae98'));
      p.bx(0, 0, p.y + 0.0072, 0.126, 0.004, 0.076, p.c('#5f9a45'));
      const bloom = p.c(pickOf(CLOTH, p.r(1)));
      for (let i = 0; i < 4; i++) p.tuft(-0.042 + i * 0.028, (i % 2 ? 0.018 : -0.018), p.y + 0.0114, 0.01, 0.014, i % 2 ? bloom : p.c(pickOf(LEAF, p.r(i + 2))));
    },
  },
  topiary: {
    w: 0.03, d: 0.03, at: [[-0.25, 0.9], [0.25, 0.9]],
    draw: (p) => {
      p.bx(0, 0, p.y, 0.022, 0.018, 0.022, p.c('#d8d0c0'));
      p.cy(0, 0, p.y + 0.018, 0.0035, 0.012, p.c('#7a5a40'), 5);
      const leaf = p.c(pickOf(LEAF, p.r(1)));
      p.dome(0, 0, p.y + 0.028, 0.0135, leaf, 1.2);
      p.dome(0, 0, p.y + 0.046, 0.008, leaf, 1.3);
    },
  },
  cafe: {
    w: 0.092, d: 0.072, at: [[-0.55, 0.85], [0.55, 0.85]],
    draw: (p) => {
      const iron = p.c('#4f565e'), seat = p.c(pickOf(['#c89a62', '#d8463c', '#3f7a5c'], p.r(1)));
      p.cy(0, 0, p.y, 0.004, 0.03, iron, 5);
      p.cy(0, 0, p.y + 0.03, 0.019, 0.004, p.c('#ece6da'), 8);
      for (const s of [-1, 1]) {
        p.bx(s * 0.03, 0, p.y, 0.004, 0.018, 0.012, iron);
        p.bx(s * 0.03, 0, p.y + 0.018, 0.016, 0.004, 0.016, seat);
        p.bx(s * 0.0395, 0, p.y + 0.022, 0.003, 0.02, 0.016, seat);
      }
      p.cy(-0.006, 0.004, p.y + 0.034, 0.0045, 0.007, p.c('#f6f2e6'), 5);
      p.bx(0.008, -0.004, p.y + 0.034, 0.008, 0.012, 0.008, p.c(pickOf(BLOOM, p.r(2))));
    },
  },
  parasol: {
    w: 0.11, d: 0.11, at: [[-0.55, 0.65], [0.55, 0.65]],
    draw: (p) => {
      PROPS.cafe.draw(p);
      const a = p.c(pickOf(['#d8463c', '#3f86c8', '#e8a030', '#4fa060', '#c8589a'], p.r(3)));
      p.bx(0, 0, p.y + 0.034, 0.004, 0.056, 0.004, p.c('#d8dce0'));
      for (let i = 0; i < 8; i++) {
        const t0 = (i / 8) * Math.PI * 2, t1 = ((i + 1) / 8) * Math.PI * 2, r = 0.052;
        p.tri([Math.cos(t1) * r, p.y + 0.077, Math.sin(t1) * r], [Math.cos(t0) * r, p.y + 0.077, Math.sin(t0) * r], [0, p.y + 0.096, 0], i % 2 ? p.c('#f6f2e6') : a);
      }
    },
  },
  sign: {
    w: 0.04, d: 0.028, at: [[0.3, 1], [-0.3, 1]],
    draw: (p) => {
      const frame = p.c('#c89a62'), board = p.c(pickOf(['#3f4c44', '#4a3f5a', '#7a3a34'], p.r(1)));
      for (const s of [-1, 1]) {
        p.quad([-s * 0.015, p.y, s * 0.012], [s * 0.015, p.y, s * 0.012], [s * 0.015, p.y + 0.04, s * 0.002], [-s * 0.015, p.y + 0.04, s * 0.002], frame);
        p.quad([-s * 0.012, p.y + 0.009, s * 0.0135], [s * 0.012, p.y + 0.009, s * 0.0135], [s * 0.012, p.y + 0.035, s * 0.0068], [-s * 0.012, p.y + 0.035, s * 0.0068], board);
        for (let i = 0; i < 2; i++) {
          const y = p.y + 0.017 + i * 0.009, z = s * (0.0154 - (i * 9 + 8) * 0.00025);
          p.quad([-s * 0.008, y, z], [s * 0.008, y, z], [s * 0.008, y + 0.003, z - s * 0.0007], [-s * 0.008, y + 0.003, z - s * 0.0007], p.c('#f2ede0'));
        }
      }
    },
  },
  cart: {
    w: 0.1, d: 0.052, at: [[0.65, 0.8], [-0.65, 0.8]],
    draw: (p) => {
      const wood = p.c(pickOf(WOOD, p.r(1)));
      p.bx(-0.008, 0, p.y + 0.018, 0.056, 0.006, 0.036, wood);
      for (const b of [-0.018, 0.018]) p.bx(-0.008, b, p.y + 0.024, 0.056, 0.012, 0.003, shade(wood, 0.85));
      for (const b of [-0.022, 0.022]) wheel(p, -0.014, b, p.y + 0.017, 0.017);
      for (const b of [-0.012, 0.012]) p.bx(0.033, b, p.y + 0.022, 0.03, 0.003, 0.003, wood);
      p.bx(0.016, 0, p.y, 0.004, 0.018, 0.004, wood);
      for (let i = 0; i < 4; i++) p.tuft(-0.027 + i * 0.013, (i % 2) * 0.012 - 0.006, p.y + 0.0245, 0.009, 0.012, p.c(pickOf(['#d8c890', '#e2503c', '#8ab43c', '#ee9a32'], p.r(i + 2))));
    },
  },
  hay: {
    w: 0.085, d: 0.045, at: [[0.95, -0.6], [-0.95, -0.6]],
    draw: (p) => {
      const straw = p.c('#d8b85a');
      for (const [a, b, y] of [[-0.022, 0, 0], [0.022, 0.003, 0], [0, 0, 0.0245]] as const) {
        p.bx(a, b, p.y + y, 0.04, 0.0235, 0.03, shade(straw, 1 - y * 3));
        for (const d of [-0.009, 0.009]) p.bx(a + d, b + 0.0158, p.y + y + 0.001, 0.003, 0.022, 0.002, p.c('#a8803c'));
      }
    },
  },
  rocks: {
    w: 0.066, d: 0.042, at: [[-0.8, 0.2], [0.8, 0.2]],
    draw: (p) => {
      for (const [a, b, r] of [[-0.014, 0, 0.018], [0.014, 0.006, 0.012], [0.004, -0.011, 0.008]] as const) p.dome(a, b, p.y, r, p.c('#a8a69c'), 0.75);
      p.dome(0.024, -0.008, p.y, 0.009, p.c(pickOf(LEAF, p.r(1))), 1);
    },
  },
  pallets: {
    w: 0.082, d: 0.058, at: [[0.9, -0.5], [-0.9, -0.5]],
    draw: (p) => {
      for (let i = 0; i < 4; i++) {
        p.bx(0, 0, p.y + i * 0.009, 0.054, 0.004, 0.048, p.c('#c8a468'));
        for (const a of [-0.022, 0, 0.022]) p.bx(a, 0, p.y + i * 0.009 + 0.004, 0.007, 0.0045, 0.046, p.c('#96764a'));
      }
      p.bx(0.036, 0.006, p.y, 0.008, 0.03, 0.03, p.c('#4f86c6'));
    },
  },
  rack: {
    w: 0.11, d: 0.034, at: [[0.6, 0.95], [-0.6, 0.95]],
    draw: (p) => {
      const steel = p.c('#b4bac2');
      for (let i = 0; i < 4; i++) {
        const a = -0.04 + i * 0.027;
        for (const d of [-0.005, 0.005]) p.bx(a + d, 0, p.y, 0.0025, 0.022, 0.0025, steel);
        p.bx(a, 0, p.y + 0.022, 0.0125, 0.0025, 0.0025, steel);
        if (p.r(i) > 0.35) {
          const col = p.c(pickOf(['#d8463c', '#3f86c8', '#e8b030', '#4fa060'], p.r(i + 5)));
          for (const b of [-0.01, 0.01]) p.bx(a, b, p.y + 0.001, 0.004, 0.022, 0.012, p.c('#4a4f56'));
          p.bx(a, 0, p.y + 0.02, 0.0064, 0.005, 0.024, col);
          p.bx(a, -0.006, p.y + 0.028, 0.006, 0.004, 0.008, col);
        }
      }
    },
  },
  bollards: {
    w: 0.13, d: 0.014, at: [[-0.45, 1], [0.45, 1]],
    draw: (p) => {
      for (let i = 0; i < 4; i++) {
        const a = -0.054 + i * 0.036;
        p.cy(a, 0, p.y, 0.0045, 0.026, p.c('#4f565e'), 6);
        p.cy(a, 0, p.y + 0.026, 0.0055, 0.005, p.c('#e8c25a'), 6, 0.003);
      }
    },
  },
  lamp: {
    w: 0.026, d: 0.026, at: [[0.85, 0.85], [-0.85, 0.85]],
    draw: (p) => {
      const iron = p.c('#3f464e');
      p.cy(0, 0, p.y, 0.007, 0.008, iron, 6);
      p.bx(0, 0, p.y + 0.008, 0.006, 0.07, 0.006, iron);
      if (p.lit > 0) p.f.box(p.f.b.e, p.u, p.y + 0.078, p.v, 0.015, 0.02, 0.015, rgb('#fef08a'), { e: 2.75 });
      else p.bx(0, 0, p.y + 0.078, 0.015, 0.02, 0.015, p.c('#8b9096'));
      p.cy(0, 0, p.y + 0.098, 0.014, 0.012, iron, 4, 0);
    },
  },
  planter: {
    w: 0.09, d: 0.028, at: [[-0.7, 0.95], [0.7, 0.95]],
    draw: (p) => {
      p.bx(0, 0, p.y, 0.086, 0.02, 0.025, p.c(pickOf(['#d8d0c0', '#8a94a0', '#a8704c'], p.r(1))));
      p.bx(0, 0, p.y + 0.02, 0.09, 0.004, 0.028, p.c('#ece6da'));
      const leaf = p.c(pickOf(LEAF, p.r(2)));
      for (let i = 0; i < 4; i++) p.tuft(-0.03 + i * 0.02, 0, p.y + 0.0235, 0.012, 0.016, leaf);
    },
  },
  fish: {
    w: 0.11, d: 0.04, at: [[0.8, -0.3], [-0.8, -0.3]],
    draw: (p) => {
      const pole = p.c('#8a6a4a');
      for (const a of [-0.05, 0.05]) p.bx(a, 0, p.y, 0.006, 0.062, 0.006, pole);
      p.bx(0, 0, p.y + 0.062, 0.11, 0.005, 0.005, pole);
      for (let i = 0; i < 6; i++) {
        const a = -0.036 + i * 0.0145;
        p.bx(a, 0, p.y + 0.038, 0.007, 0.021, 0.004, p.c(i % 2 ? '#b8c4cc' : '#d8c8a0'));
        p.bx(a, 0, p.y + 0.032, 0.012, 0.006, 0.0025, p.c('#8a9aa8'));
      }
    },
  },
  pump: {
    w: 0.05, d: 0.04, at: [[-0.75, 0.35], [0.75, 0.35]],
    draw: (p) => {
      const iron = p.c('#3f6a52');
      p.bx(0, 0, p.y, 0.044, 0.006, 0.036, p.c('#a8a49a'));
      p.cy(-0.008, 0, p.y + 0.006, 0.006, 0.044, iron, 6);
      p.cy(-0.008, 0, p.y + 0.05, 0.008, 0.006, iron, 6, 0.004);
      p.bx(0.002, 0, p.y + 0.036, 0.018, 0.005, 0.005, iron);
      p.bx(-0.022, 0, p.y + 0.047, 0.024, 0.004, 0.004, iron);
      p.cy(0.012, 0, p.y + 0.006, 0.007, 0.012, p.c('#8a6a4a'), 7, 0.009);
    },
  },
  well: {
    w: 0.07, d: 0.06, at: [[-0.7, 0.45], [0.7, 0.45]],
    draw: (p) => {
      p.cy(0, 0, p.y, 0.022, 0.026, p.c('#a8a498'), 10);
      p.cy(0, 0, p.y + 0.026, 0.016, 0.0015, p.c('#3d5f78'), 10);
      for (const a of [-0.021, 0.021]) p.bx(a, 0, p.y + 0.02, 0.005, 0.05, 0.005, p.c('#7a5a40'));
      miniGable(p, 0.052, 0.04, p.y + 0.07, 0.02, p.c('#8a4a38'), p.c('#b9906a'));
      p.bx(0, 0, p.y + 0.056, 0.042, 0.004, 0.004, p.c('#7a5a40'));
      p.bx(0.004, 0, p.y + 0.04, 0.01, 0.012, 0.01, p.c('#8a6a4a'));
    },
  },
  urn: {
    w: 0.064, d: 0.038, at: [[0.75, 0.4], [-0.75, 0.4]],
    draw: (p) => {
      for (const [a, b, s] of [[-0.015, -0.003, 1], [0.014, 0.006, 0.75]] as const) {
        const clay = p.c(a > 0 ? '#a85c38' : '#c07848');
        p.cy(a, b, p.y, 0.007 * s, 0.01 * s, clay, 8, 0.013 * s);
        p.cy(a, b, p.y + 0.01 * s, 0.013 * s, 0.02 * s, clay, 8, 0.008 * s);
        p.cy(a, b, p.y + 0.03 * s, 0.006 * s, 0.007 * s, shade(clay, 0.85), 8, 0.0085 * s);
      }
    },
  },
  vending: {
    w: 0.058, d: 0.028, at: [[0.9, 0.55], [-0.9, 0.55]],
    draw: (p) => {
      for (let i = 0; i < 2; i++) {
        const a = -0.0145 + i * 0.029;
        const body = p.c(pickOf(['#d8463c', '#3f6ea8', '#e8e8e4', '#3f8a5c'], p.r(i + 1)));
        p.bx(a, 0, p.y, 0.025, 0.058, 0.022, body);
        p.bx(a, 0.0123, p.y + 0.026, 0.018, 0.026, 0.002, p.c('#9fd0d8'), p.f.b.g);
        p.bx(a, 0.0123, p.y + 0.008, 0.016, 0.008, 0.002, p.c('#4a4f56'));
      }
    },
  },
  firewood: {
    w: 0.06, d: 0.04, at: [[0.6, -0.9], [-0.6, -0.9]],
    draw: (p) => {
      p.cy(0.014, 0, p.y, 0.012, 0.018, p.c('#8a6644'), 8, 0.012);
      p.bx(0.014, 0, p.y + 0.018, 0.003, 0.02, 0.003, p.c('#b9b4aa'));
      p.bx(0.02, 0, p.y + 0.03, 0.012, 0.008, 0.004, p.c('#6a7078'));
      for (let i = 0; i < 4; i++) p.bx(-0.018 + (i % 2) * 0.008, -0.012 + i * 0.008, p.y, 0.022, 0.008, 0.007, p.c(pickOf(WOOD, p.r(i))));
    },
  },
  telescope: {
    w: 0.05, d: 0.05, at: [[0.7, 0.3], [-0.7, 0.3]],
    draw: (p) => {
      for (const [a, b] of [[-0.015, 0.01], [0.015, 0.01], [0, -0.016]] as const) p.quad([a - 0.002, p.y, b], [a + 0.002, p.y, b], [0.002, p.y + 0.036, 0], [-0.002, p.y + 0.036, 0], p.c('#6a7078'));
      p.bx(0, 0, p.y + 0.036, 0.04, 0.01, 0.01, p.c('#e8e6de'));
      p.bx(0.021, 0, p.y + 0.035, 0.008, 0.012, 0.012, p.c('#4a4f56'));
    },
  },
};

export type PropName = keyof typeof PROPS;

/* ------------------------------------------------------------------------------------------------ */
/* Placement                                                                                         */
/* ------------------------------------------------------------------------------------------------ */

const CELL = 0.022;
const GAP = 0.009;

const solidBatches = (f: Frame): GeoBatch[] => {
  const out: GeoBatch[] = [];
  for (const b of [f.b.s, f.b.e, f.b.g, f.b.m]) {
    out.push(b);
    if (b.lodNear) out.push(b.lodNear);
  }
  return out;
};

interface Grid {
  nu: number;
  nv: number;
  u0: number;
  v0: number;
  /** 1 = something stands here. */
  busy: Uint8Array;
  /** Height of the ground slab under the cell. */
  floor: Float32Array;
}

function readLot(lot: Lot, from: ReadonlyMap<GeoBatch, number>): Grid {
  const f = lot.f;
  const u0 = -lot.hu + 0.03, v0 = -lot.hv + 0.03;
  const nu = Math.floor((2 * lot.hu - 0.06) / CELL), nv = Math.floor((2 * lot.hv - 0.06) / CELL);
  const g: Grid = { nu, nv, u0, v0, busy: new Uint8Array(nu * nv), floor: new Float32Array(nu * nv) };
  const lotArea = 4 * lot.hu * lot.hv;
  const mark = (i: number, j: number): void => {
    if (i >= 0 && j >= 0 && i < nu && j < nv) g.busy[j * nu + i] = 1;
  };
  const q = [0, 0, 0, 0, 0, 0];
  for (const bat of solidBatches(f)) {
    const pos = bat.pos;
    const start = (from.get(bat) ?? 0) * 3;
    const end = pos.length;
    for (let i = start; i + 8 < end; i += 9) {
      if (isSmokeEmis(bat.emis[i / 3])) continue;
      const y0 = pos[i + 1] - f.y0, y1 = pos[i + 4] - f.y0, y2 = pos[i + 7] - f.y0;
      const hi = Math.max(y0, y1, y2);
      // anything wholly above head height (roofs, crowns) leaves the ground beneath it covered by its own walls
      for (let k = 0; k < 3; k++) {
        const x = pos[i + k * 3] - f.cx, z = pos[i + k * 3 + 2] - f.cz;
        q[k * 2] = x * f.Ux + z * f.Uz;
        q[k * 2 + 1] = x * f.Vx + z * f.Vz;
      }
      const au = Math.min(q[0], q[2], q[4]), bu = Math.max(q[0], q[2], q[4]);
      const av = Math.min(q[1], q[3], q[5]), bv = Math.max(q[1], q[3], q[5]);
      const flat = hi - Math.min(y0, y1, y2) < 1e-4;
      const ground = flat && hi < 0.062 && (bu - au) * (bv - av) > lotArea * 0.28;
      const i0 = Math.max(0, Math.floor((au - u0) / CELL)), i1 = Math.min(nu - 1, Math.floor((bu - u0) / CELL));
      const j0 = Math.max(0, Math.floor((av - v0) / CELL)), j1 = Math.min(nv - 1, Math.floor((bv - v0) / CELL));
      const det = (q[2] - q[0]) * (q[5] - q[1]) - (q[4] - q[0]) * (q[3] - q[1]);
      if (Math.abs(det) > 1e-7) {
        for (let cj = j0; cj <= j1; cj++) {
          const pv = v0 + (cj + 0.5) * CELL;
          for (let ci = i0; ci <= i1; ci++) {
            const pu = u0 + (ci + 0.5) * CELL;
            const s = ((pu - q[0]) * (q[5] - q[1]) - (q[4] - q[0]) * (pv - q[1])) / det;
            const t = ((q[2] - q[0]) * (pv - q[1]) - (pu - q[0]) * (q[3] - q[1])) / det;
            if (s < -0.02 || t < -0.02 || s + t > 1.02) continue;
            const c = cj * nu + ci;
            if (ground) g.floor[c] = Math.max(g.floor[c], hi);
            else g.busy[c] = 1;
          }
        }
      }
      if (ground) continue;
      // walk the edges so thin things (fences, posts, wall faces) count too
      for (let k = 0; k < 3; k++) {
        const ax = q[k * 2], ay = q[k * 2 + 1], bx = q[((k + 1) % 3) * 2], by = q[((k + 1) % 3) * 2 + 1];
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL * 0.6)));
        for (let s = 0; s <= n; s++) mark(Math.floor((ax + ((bx - ax) * s) / n - u0) / CELL), Math.floor((ay + ((by - ay) * s) / n - v0) / CELL));
      }
    }
  }
  return g;
}

/** The free rectangle of w x d nearest the anchor, or null. */
function findSpot(g: Grid, w: number, d: number, au: number, av: number): { u: number; v: number; y: number; dist: number; i: number; j: number; ni: number; nj: number } | null {
  const ni = Math.ceil((w + GAP * 2) / CELL), nj = Math.ceil((d + GAP * 2) / CELL);
  const { nu, nv } = g;
  if (ni > nu || nj > nv) return null;
  const sum = new Int32Array((nu + 1) * (nv + 1));
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) sum[(j + 1) * (nu + 1) + i + 1] = g.busy[j * nu + i] + sum[j * (nu + 1) + i + 1] + sum[(j + 1) * (nu + 1) + i] - sum[j * (nu + 1) + i];
  let best: ReturnType<typeof findSpot> = null;
  for (let j = 0; j + nj <= nv; j++) {
    const v = g.v0 + (j + nj / 2) * CELL;
    for (let i = 0; i + ni <= nu; i++) {
      const u = g.u0 + (i + ni / 2) * CELL;
      const dist = (u - au) * (u - au) + (v - av) * (v - av);
      if (best && dist >= best.dist) continue;
      if (sum[(j + nj) * (nu + 1) + i + ni] - sum[j * (nu + 1) + i + ni] - sum[(j + nj) * (nu + 1) + i] + sum[j * (nu + 1) + i] > 0) continue;
      let lo = Infinity, hi = -Infinity;
      for (let cj = j; cj < j + nj; cj++) {
        for (let ci = i; ci < i + ni; ci++) {
          const y = g.floor[cj * nu + ci];
          if (y < lo) lo = y;
          if (y > hi) hi = y;
        }
      }
      if (hi - lo > 0.009) continue;
      best = { u, v, y: hi, dist, i, j, ni, nj };
    }
  }
  return best;
}

function propContext(lot: Lot, u: number, v: number, y: number, turned: boolean, salt: number): P {
  const f = lot.f;
  const at = (a: number, b: number): [number, number] => (turned ? [u - b, v + a] : [u + a, v + b]);
  const pt = (p: [number, number, number]): [number, number, number] => {
    const [pu, pv] = at(p[0], p[2]);
    return [pu, p[1], pv];
  };
  return {
    f,
    lot,
    u,
    v,
    y,
    turned,
    lit: lot.abandoned || lot.damaged || lot.scorched ? 0 : lot.lit,
    r: (k) => hash01(lot.tx * 31 + k * 7, lot.ty * 17 + salt, salt + k),
    c: (hex) => weatherCol(lot, rgb(hex)),
    bx: (a, b, yy, sa, sy, sb, col, bat = f.b.s) => {
      const [pu, pv] = at(a, b);
      f.box(bat, pu, yy, pv, turned ? sb : sa, sy, turned ? sa : sb, col);
    },
    cy: (a, b, yy, r, h, col, seg = 8, topR = r, bat = f.b.s) => {
      const [pu, pv] = at(a, b);
      f.cyl(bat, pu, yy, pv, r, h, col, seg, topR);
    },
    dome: (a, b, yy, r, col, hs = 1) => {
      const [pu, pv] = at(a, b);
      f.dome(f.b.s, pu, yy, pv, r, col, 6, 2, hs);
    },
    tri: (a, b, c, col) => f.tri(f.b.s, pt(a), pt(b), pt(c), col),
    quad: (a, b, c, d, col) => f.quad(f.b.s, pt(a), pt(b), pt(c), pt(d), col),
    tuft: (a, b, yy, r, h, col) => {
      const top = pt([a, yy + h, b]);
      const ring: [number, number, number][] = [pt([a + r, yy, b]), pt([a, yy, b - r]), pt([a - r, yy, b]), pt([a, yy, b + r])];
      for (let i = 0; i < 4; i++) f.tri(f.b.s, ring[i], ring[(i + 1) % 4], top, i % 2 ? col : shade(col, 1.12));
    },
  };
}

/** Stands each named prop in the free spot nearest its usual place; a prop with no room is left out. */
export function placeProps(lot: Lot, names: readonly string[], from: ReadonlyMap<GeoBatch, number>, commercial = false): void {
  if (lot.abandoned || lot.damaged || lot.scorched || !names.length) return;
  const batches = solidBatches(lot.f);
  /** Triangles this lot has emitted since `from`. */
  const tris = (): number => batches.reduce((n, b) => n + (b.emis.length - (from.get(b) ?? 0)) / 3, 0);
  const built = tris();
  // Window trim and props share one allowance: about a third on top of the design as built, more for a bare little
  // cottage, a little more on the wide paved lots of shops and offices.
  const windows = trimmed.get(lot.f) ?? 0;
  const trimCost = Math.min(windows, FULL_TRIMS) * 8 + Math.max(0, Math.min(windows, LINTEL_TRIMS) - FULL_TRIMS) * 2;
  const plain = built - trimCost;
  const allowance = plain < 600 ? Math.max(170, plain * 0.42) : plain * (commercial ? 0.34 : 0.27);
  const limit = built + Math.max(80, Math.min(commercial ? 340 : 300, allowance - trimCost));
  near(lot.f, () => {
    const g = readLot(lot, from);
    names.forEach((name, n) => {
      const def = PROPS[name];
      if (!def || tris() >= limit) return;
      const salt = 9100 + n * 37;
      // which side of the lot it takes first is a per-tile roll, so neighbours are not mirror twins
      const anchors = hash01(lot.tx + n, lot.ty * 5, 9099) < 0.5 || def.at.length < 2 ? def.at : [def.at[1], def.at[0]];
      let best: ReturnType<typeof findSpot> = null;
      let turned = false;
      for (const [au, av] of anchors) {
        const flat = findSpot(g, def.w, def.d, au * lot.hu, av * lot.hv);
        const side = findSpot(g, def.d, def.w, au * lot.hu, av * lot.hv);
        // props by the side walls read better running along them
        const wantsSide = Math.abs(au) > 0.8 && Math.abs(av) < 0.8;
        const pickSide = !!side && (!flat || side.dist + (wantsSide ? -0.004 : 0.004) < flat.dist);
        const got = pickSide ? side : flat;
        // the first choice wins unless it would land the prop far from where it belongs
        if (got && (!best || got.dist < best.dist - 0.02)) {
          best = got;
          turned = pickSide;
        }
      }
      if (!best) return;
      def.draw(propContext(lot, best.u, best.v, best.y, turned, salt));
      for (let j = best.j; j < best.j + best.nj; j++) for (let i = best.i; i < best.i + best.ni; i++) g.busy[j * g.nu + i] = 1;
    });
  });
}

/**
 * The same catalog entries with each design's yard props added after it is built. `plan` maps a design's id (or name)
 * to a space-separated list of prop names, most important first.
 */
export function dressed<T extends { fn: (lot: Lot) => void; id?: string; name?: string }>(entries: readonly T[], plan: Readonly<Record<string, string>>): T[] {
  return entries.map((entry) => {
    const list = plan[entry.id ?? entry.name ?? ''];
    if (!list) return entry;
    const names = list.split(' ').filter(Boolean);
    const fn = (lot: Lot): void => {
      const from = new Map(solidBatches(lot.f).map((b) => [b, b.emis.length]));
      entry.fn(lot);
      // whatever room and budget the planned things leave over goes to greenery, the biggest thing missing on bare lots
      const commercial = entry.id === undefined;
      placeProps(lot, names.concat(commercial ? ['tree', 'hedge', 'tree', 'lawnbed'] : ['tree', 'lawnbed', 'hedge', 'tree']), from, commercial);
    };
    // `source` lets the design-sheet tool still trace the wrapped build back to its builder and file
    return { ...entry, fn: Object.assign(fn, { source: entry.fn }) };
  });
}
