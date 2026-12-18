/**
 * Small helpers for civic / waterfront variety (AD6, docs/art-direction/ad6_civic_waterfront.md).
 * Kept out of kit.ts (owned by the homes/shops art director) on purpose.
 */
import { ELEV_UNIT, P, WIN_DAY, detail, isWaterTile, rgb, shade, type Frame, type Lot, type RGB } from './kit.ts';
import { stratifiedIndex } from './spatialVariety.ts';
import { latticeXY } from './designSeed.ts';

let variantOverride: number | null = null;

/**
 * Test hook: force every civic builder onto design `n` (wrapped into each type's range).
 * Pass `null` to restore the per-lot hash. Never used by the game itself.
 */
export function setCivicVariantOverride(n: number | null): void {
  variantOverride = n;
}

/** True while a test harness has forced civic variants via `setCivicVariantOverride`. */
export function isCivicVariantOverridden(): boolean {
  return variantOverride !== null;
}

/**
 * Stable design index in [0, n) for a civic lot: spatially anti-clustered via a 2D stratified lattice
 * so neighbouring repeats differ, plus the tile's own `variant` so a player-visible reroll can cycle designs.
 */
export function civicVariant(lot: Pick<Lot, 'tx' | 'ty' | 't'>, n: number, salt: number): number {
  if (n <= 1) return 0;
  if (variantOverride !== null) return ((variantOverride % n) + n) % n;
  const h = stratifiedIndex(...latticeXY(lot), n, 900 + salt);
  return (((h + (lot.t.variant | 0)) % n) + n) % n;
}

/** Pointed stone or copper pinnacle (square-ish cone) standing at (u, y, v). */
export function pinnacle(f: Frame, u: number, y: number, v: number, r: number, h: number, col: RGB): void {
  f.cyl(f.b.s, u, y, v, r, h, col, 4, 0);
}

/** Police "blue lamp" pair beside an entrance: emissive only when the lot is lit. */
export function blueLamps(f: Frame, u: number, v: number, y: number, on: boolean): void {
  detail(f, () => {
    for (const s of [-1, 1]) {
      f.box(f.b.m, u * s, y, v, 0.008, 0.05, 0.008, rgb('#3b4048'));
      if (on) f.box(f.b.e, u * s, y + 0.05, v, 0.02, 0.022, 0.02, rgb('#6fa2ff'), { e: 1 });
      else f.box(f.b.s, u * s, y + 0.05, v, 0.02, 0.022, 0.02, rgb('#3d5a86'));
    }
  });
}

/** Basketball hoop for a schoolyard (near-only detail). Board faces +v when `faceV` is 1, -v when -1. */
export function hoop(f: Frame, u: number, v: number, y: number, faceV: 1 | -1): void {
  detail(f, () => {
    f.box(f.b.m, u, y, v, 0.008, 0.075, 0.008, rgb('#4b535d'));
    f.box(f.b.s, u, y + 0.068, v + faceV * 0.008, 0.04, 0.026, 0.004, rgb('#f2efe8'));
    f.box(f.b.m, u, y + 0.068, v + faceV * 0.016, 0.014, 0.003, 0.012, rgb('#d9662b'));
  });
}

/** Palette additions used by the AD6 civic variants. */
export const CIV = {
  creamBrick: rgb('#d9c49c'),
  creamBrickTrim: rgb('#efe6d2'),
  fireRed: rgb('#b8352b'),
  concrete: rgb('#c9c4ba'),
  concreteDark: rgb('#9d988f'),
  policeBlueRoof: rgb('#4f6378'),
  sandstone: rgb('#c9b28b'),
  sandstoneDark: rgb('#a8916c'),
  lacquer: rgb('#9e2b25'),
  pagodaRoof: rgb('#3f5f58'),
  templeWall: rgb('#e8dcc0'),
  clapboard: rgb('#eef0ec'),
  clubRoof: rgb('#35587a'),
  pontoon: rgb('#b89b74'),
  float: rgb('#7c8288'),
  hullWhite: rgb('#f4f4f0'),
  hullNavy: rgb('#24364f'),
  hullRed: rgb('#c0392b'),
  teak: rgb('#a87b4f'),
  canvas: rgb('#dfe6ea'),
};

/** Darker variant helper so callers don't need to import shade separately. */
export function dim(c: RGB, k = 0.88): RGB {
  return shade(c, k);
}

/**
 * Projecting string-course / fascia band that emits only its visible skin (four outer faces + the top ledge
 * ring). Unlike kit `band()` (a solid box) it has no hidden top face across the whole footprint, so it can sit
 * at any height without landing on a roof or floor plane of the block it wraps.
 */
export function ringBand(f: Frame, u0: number, v0: number, u1: number, v1: number, y0: number, h: number, out: number, col: RGB): void {
  const s = f.b.s;
  const y1 = y0 + h;
  const U0 = u0 - out, U1 = u1 + out, V0 = v0 - out, V1 = v1 + out;
  const side = shade(col, 0.96);
  f.quad(s, [U0, y0, V1], [U1, y0, V1], [U1, y1, V1], [U0, y1, V1], side); // +v
  f.quad(s, [U1, y0, V0], [U0, y0, V0], [U0, y1, V0], [U1, y1, V0], side); // -v
  f.quad(s, [U1, y0, V1], [U1, y0, V0], [U1, y1, V0], [U1, y1, V1], side); // +u
  f.quad(s, [U0, y0, V0], [U0, y0, V1], [U0, y1, V1], [U0, y1, V0], side); // -u
  f.flat(s, U0, v1, U1, V1, y1, col);
  f.flat(s, U0, V0, U1, v0, y1, col);
  f.flat(s, u1, v0, U1, v1, y1, col);
  f.flat(s, U0, v0, u0, v1, y1, col);
}

/* ------------------------------------------------------------------------------------------ */
/* Downtown dressing: cheap near-only paint, roof articulation and signage                      */
/* ------------------------------------------------------------------------------------------ */
// Everything here is wrapped in detail(), so the far LOD never pays for it. Flat quads are 2 triangles, so even a
// 150-triangle shed can take a painted forecourt, a sign and a few skylights inside its near budget.
// Callers keep stacked paint at least 0.002 apart in y (or in wall offset) so nothing z-fights.

/** One painted horizontal panel (paving, roof felt, skylight) at height y. */
export function paint(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB): void {
  detail(f, () => f.flat(f.b.s, u0, v0, u1, v1, y, col));
}

/** `n` strips of width `w` running along v, spread evenly from u0 to u1 (parking bays, hazard bars, roof seams). */
export function stripes(f: Frame, u0: number, u1: number, v0: number, v1: number, y: number, n: number, w: number, col: RGB): void {
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const u = n === 1 ? (u0 + u1) / 2 : u0 + (i / (n - 1)) * (u1 - u0 - w) + w / 2;
      f.flat(f.b.s, u - w / 2, v0, u + w / 2, v1, y, col);
    }
  });
}

/** `n` separate panels in a row along u with `gap` share of each cell left open (skylights, PV, felt patches). */
export function panels(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, n: number, col: RGB, gap = 0.3, e = 0): void {
  detail(f, () => {
    const cell = (u1 - u0) / n;
    for (let i = 0; i < n; i++) {
      const a = u0 + i * cell + (cell * gap) / 2;
      f.flat(e > 0 ? f.b.g : f.b.s, a, v0, a + cell * (1 - gap), v1, y, col, e);
    }
  });
}

/** Painted edge ring just inside a flat roof (8 triangles): crisp roofline without adding a parapet box. */
export function roofEdge(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, w: number, col: RGB): void {
  detail(f, () => {
    const s = f.b.s;
    f.flat(s, u0, v1 - w, u1, v1, y, col);
    f.flat(s, u0, v0, u1, v0 + w, y, col);
    f.flat(s, u0, v0 + w, u0 + w, v1 - w, y, col);
    f.flat(s, u1 - w, v0 + w, u1, v1 - w, y, col);
  });
}

/** `n` window panes on a vertical face with outward normal (nu, nv); `e` > 0 puts them on the glass batch, lit. */
export function panes(f: Frame, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, n: number, col: RGB, e = 0, off = 0.004): void {
  detail(f, () => {
    const cell = (t1 - t0) / n;
    for (let i = 0; i < n; i++) {
      const a = t0 + i * cell + cell * 0.17;
      f.face(f.b.g, cu, cv, nu, nv, a, a + cell * 0.66, y0, y1, col, e, off);
    }
  });
}

/** Painted signboard with `letters` light blocks suggesting a name (2 + 2 per letter triangles). Unlit paint. */
export function signBoard(f: Frame, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, board: RGB, ink: RGB, letters: number, off = 0.004): void {
  detail(f, () => {
    f.face(f.b.s, cu, cv, nu, nv, t0, t1, y0, y1, board, 0, off);
    if (letters <= 0) return;
    const h = y1 - y0, inner = (t1 - t0) * 0.86, cell = inner / letters, a0 = t0 + (t1 - t0) * 0.07;
    for (let i = 0; i < letters; i++) {
      const a = a0 + i * cell + cell * 0.14;
      f.face(f.b.s, cu, cv, nu, nv, a, a + cell * 0.72, y0 + h * 0.24, y1 - h * (i % 3 === 1 ? 0.34 : 0.22), ink, 0, off + 0.0025);
    }
  });
}

/** Small rooftop plant box / skylight upstand (10 triangles). */
export function roofBox(f: Frame, u: number, v: number, y: number, su: number, sv: number, h: number, col: RGB, top?: RGB): void {
  detail(f, () => f.box(f.b.s, u, y, v, su, h, sv, col, { top: top ?? shade(col, 1.12) }));
}

/** Planter with a clipped green top (20 triangles). */
export function planterBox(f: Frame, u: number, v: number, y: number, su: number, sv: number, pot: RGB = rgb('#d6cbb4'), leaf: RGB = rgb('#4f8a3c')): void {
  detail(f, () => {
    f.box(f.b.s, u, y, v, su, 0.022, sv, pot);
    f.box(f.b.s, u, y + 0.022, v, su * 0.78, 0.018, sv * 0.78, leaf);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Marina (leisure dock)                                                                        */
/* ------------------------------------------------------------------------------------------ */
const MARINA_INDUSTRY = new Set<string>([
  'warehouse', 'factory', 'cargo_seaport', 'freight_depot', 'power_plant', 'forge', 'mine', 'lumber_camp',
  'workshop', 'recycling_center', 'titan_foundry',
]);
const MARINA_LEISURE = new Set<string>([
  'house', 'townhouse', 'villa', 'apartment', 'park', 'tavern', 'emporium', 'market', 'pedestrian_street',
  'mayors_manor', 'opera_house', 'botanical_dome',
]);
const DIR4: Array<[number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];

/**
 * How many open-water tiles (0..2) lie straight out from the lot's water side, or -1 when the dock should stay a
 * working wharf: no water side, a lot raised above elevation 1, an early era, industry within 5 tiles, or no
 * homes / parks within 5 tiles to make it a leisure waterfront.
 */
export function marinaReach(lot: Lot, dirOverride?: number): number {
  const wi =
    dirOverride !== undefined
      ? (lot.waterWorld[dirOverride] ? dirOverride : -1)
      : lot.waterWorld.findIndex(Boolean);
  if (wi < 0 || lot.era < 2 || lot.y0 > ELEV_UNIT * 1.5) return -1;
  let leisure = 0;
  for (let y = lot.ty - 5; y < lot.ty + lot.h + 5; y++) {
    for (let x = lot.tx - 5; x < lot.tx + lot.w + 5; x++) {
      const t = lot.tiles[y]?.[x];
      if (!t) continue;
      if (MARINA_INDUSTRY.has(t.structure)) return -1;
      if (MARINA_LEISURE.has(t.structure)) leisure++;
    }
  }
  if (leisure === 0) return -1;
  const [dx, dy] = DIR4[wi];
  const cx = lot.tx + Math.floor((lot.w - 1) / 2), cy = lot.ty + Math.floor((lot.h - 1) / 2);
  const ex = dx > 0 ? lot.tx + lot.w - 1 : dx < 0 ? lot.tx : cx;
  const ey = dy > 0 ? lot.ty + lot.h - 1 : dy < 0 ? lot.ty : cy;
  let n = 0;
  for (let k = 1; k <= 2; k++) {
    const t = lot.tiles[ey + dy * k]?.[ex + dx * k];
    if (!t || !isWaterTile(t)) break;
    n++;
  }
  return n;
}

export type SmallBoatKind = 'sail' | 'cruiser' | 'runabout';

/**
 * Small moored craft with its hull along local u: a five-sided hull prism (flat transom, pointed bow toward
 * `dir`), deck, and a kind-specific superstructure. `y` is the waterline; the hull dips 0.012 below it.
 */
export function smallBoat(f: Frame, cu: number, cv: number, y: number, len: number, beam: number, dir: 1 | -1, kind: SmallBoatKind): void {
  const s = f.b.s;
  const hull = kind === 'sail' ? CIV.hullWhite : kind === 'cruiser' ? CIV.hullNavy : CIV.hullRed;
  const deck = kind === 'runabout' ? CIV.hullWhite : CIV.teak;
  const yb = y - 0.012;
  const yd = y + (kind === 'cruiser' ? 0.03 : kind === 'sail' ? 0.026 : 0.022);
  const us = cu - (dir * len) / 2, ub = cu + (dir * len) / 2, um = cu + dir * len * 0.12;
  const hb = beam / 2;
  // Clockwise outline (u right, v up) so side quads face outward and the deck fan faces up
  let ring: Array<[number, number]> = [[us, cv + hb], [um, cv + hb], [ub, cv], [um, cv - hb], [us, cv - hb]];
  if (dir < 0) ring = ring.reverse();
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    f.quad(s, [a[0], yb, a[1]], [b[0], yb, b[1]], [b[0], yd, b[1]], [a[0], yd, a[1]], hull);
  }
  for (let i = 1; i < ring.length - 1; i++) {
    f.tri(s, [ring[0][0], yd, ring[0][1]], [ring[i][0], yd, ring[i][1]], [ring[i + 1][0], yd, ring[i + 1][1]], deck);
  }
  detail(f, () => {
    if (kind === 'sail') {
      f.box(s, cu - dir * len * 0.06, yd, cv, len * 0.3, 0.016, beam * 0.6, CIV.hullWhite);
      const mu = cu + dir * len * 0.1;
      f.box(f.b.m, mu, yd, cv, 0.005, 0.2, 0.005, P.steel);
      f.box(s, mu - dir * len * 0.2, yd + 0.04, cv, len * 0.38, 0.011, 0.011, CIV.canvas);
    } else if (kind === 'cruiser') {
      const cabU = cu - dir * len * 0.08, cabL = len * 0.45;
      f.box(s, cabU, yd, cv, cabL, 0.028, beam * 0.72, CIV.hullWhite);
      f.box(f.b.g, cabU + dir * (cabL / 2 + 0.002), yd + 0.008, cv, 0.004, 0.016, beam * 0.6, WIN_DAY);
    } else {
      f.box(f.b.g, cu + dir * len * 0.06, yd, cv, 0.005, 0.016, beam * 0.8, WIN_DAY);
      f.box(s, cu - dir * len * 0.18, yd, cv, len * 0.16, 0.01, beam * 0.7, CIV.teak);
    }
  });
}

/** Café parasol (near-only detail). */
export function parasol(f: Frame, u: number, v: number, y: number, col: RGB): void {
  detail(f, () => {
    f.cyl(f.b.m, u, y, v, 0.003, 0.07, P.steelDark, 4);
    f.cyl(f.b.s, u, y + 0.062, v, 0.045, 0.022, col, 8, 0);
    f.box(f.b.s, u, y, v + 0.032, 0.03, 0.022, 0.02, CIV.teak);
  });
}
