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

/* ------------------------------------------------------------------------------------------ */
/* Civic dressing: near-only props that say what a building is for                              */
/* ------------------------------------------------------------------------------------------ */
// Every helper wraps itself in detail(), so none of them changes the far view. They take local (u, v) and a ground
// or wall height; parts are lifted 0.002 off whatever they stand on so no two faces share a plane.

const IRON = rgb('#454c56');
const BRONZE_STATUE = rgb('#5f8f7c');
const STONE = rgb('#d9d0bb');
const GOLD = rgb('#e2b64a');
const LEAF = rgb('#4f8a3c');
const SOIL = rgb('#7a5a40');
const HOSE = rgb('#d8cfae');
const WHITE = rgb('#f2efe8');
const WOOD = rgb('#9a6b45');

/** Figure on a two-step stone plinth (about 0.13 tall at k = 1). `arm` raises a torch or sword on one side. */
export function statue(f: Frame, u: number, v: number, y: number, k = 1, figure: RGB = BRONZE_STATUE, stone: RGB = STONE): void {
  detail(f, () => {
    const s = f.b.s;
    f.box(s, u, y + 0.002, v, 0.05 * k, 0.012, 0.05 * k, shade(stone, 0.88));
    f.box(s, u, y + 0.014, v, 0.032 * k, 0.044 * k, 0.032 * k, stone);
    const b = y + 0.014 + 0.044 * k;
    f.box(s, u, b, v, 0.04 * k, 0.006, 0.04 * k, shade(stone, 1.06));
    const fb = b + 0.006;
    f.cyl(s, u, fb, v, 0.013 * k, 0.04 * k, figure, 6, 0.008 * k);
    f.box(s, u, fb + 0.04 * k, v, 0.013 * k, 0.014 * k, 0.013 * k, figure);
    f.box(f.b.m, u + 0.013 * k, fb + 0.026 * k, v, 0.005 * k, 0.04 * k, 0.005 * k, GOLD);
  });
}

/** Seated guardian beast (temple lion / courthouse lion) on a low block, facing +v. */
export function guardian(f: Frame, u: number, v: number, y: number, col: RGB = STONE, k = 1): void {
  detail(f, () => {
    const s = f.b.s;
    f.box(s, u, y + 0.002, v, 0.038 * k, 0.018 * k, 0.05 * k, shade(col, 0.86));
    const b = y + 0.002 + 0.018 * k;
    f.box(s, u, b, v - 0.008 * k, 0.026 * k, 0.022 * k, 0.024 * k, col);
    f.box(s, u, b, v + 0.012 * k, 0.022 * k, 0.038 * k, 0.014 * k, shade(col, 1.04));
    f.box(s, u, b + 0.038 * k, v + 0.014 * k, 0.026 * k, 0.022 * k, 0.022 * k, col);
  });
}

/**
 * Hanging banner on a wall plane (outward normal nu, nv): gold rod, cloth, pale emblem and a pointed hem.
 * `t` is the offset along the wall, `top` the rod height.
 */
export function wallBanner(f: Frame, cu: number, cv: number, nu: number, nv: number, t: number, top: number, len: number, col: RGB, off = 0.012): void {
  detail(f, () => {
    const s = f.b.s;
    const w = 0.017;
    f.face(f.b.m, cu, cv, nu, nv, t - w - 0.006, t + w + 0.006, top, top + 0.006, GOLD, 0, off + 0.004);
    f.face(s, cu, cv, nu, nv, t - w, t + w, top - len, top, col, 0, off);
    f.face(s, cu, cv, nu, nv, t - w * 0.45, t + w * 0.45, top - len * 0.52, top - len * 0.26, WHITE, 0, off + 0.003);
    // pointed hem (same winding as face())
    const tu = nv, tv = -nu;
    const P3 = (a: number, yy: number): [number, number, number] => [cu + tu * a + nu * off, yy, cv + tv * a + nv * off];
    f.tri(s, P3(t - w, top - len), P3(t, top - len - 0.018), P3(t, top - len), col);
    f.tri(s, P3(t, top - len), P3(t, top - len - 0.018), P3(t + w, top - len), col);
  });
}

export type Emblem = 'police' | 'fire' | 'medical' | 'book' | 'school' | 'post' | 'justice';

/**
 * Painted service emblem on a wall plane: a plaque of radius `r` with a shield + star (police), flame (fire),
 * red cross (medical), open book (library), bell (school), envelope (post) or scales (courts).
 */
export function wallEmblem(f: Frame, cu: number, cv: number, nu: number, nv: number, t: number, y: number, r: number, kind: Emblem, off = 0.02): void {
  detail(f, () => {
    const s = f.b.s;
    const F = (a0: number, a1: number, b0: number, b1: number, col: RGB, lift: number): void =>
      f.face(s, cu, cv, nu, nv, t + a0 * r, t + a1 * r, y + b0 * r, y + b1 * r, col, 0, off + lift);
    const tu = nv, tv = -nu;
    const P3 = (a: number, b: number, lift: number): [number, number, number] => [
      cu + tu * (t + a * r) + nu * (off + lift), y + b * r, cv + tv * (t + a * r) + nv * (off + lift),
    ];
    const T = (a: [number, number], b: [number, number], c: [number, number], col: RGB, lift: number): void =>
      f.tri(s, P3(a[0], a[1], lift), P3(b[0], b[1], lift), P3(c[0], c[1], lift), col);
    const field = kind === 'police' ? rgb('#27487f') : kind === 'fire' ? rgb('#b8352b') : kind === 'post' ? rgb('#b8352b')
      : kind === 'book' || kind === 'justice' ? rgb('#2f5247') : kind === 'school' ? rgb('#8a3b30') : WHITE;
    // backing: gold rim then the coloured field
    F(-1.15, 1.15, -1.15, 1.15, kind === 'medical' ? rgb('#b8c4cc') : GOLD, 0);
    F(-0.94, 0.94, -0.94, 0.94, field, 0.0025);
    const L = 0.005;
    if (kind === 'police') {
      // five-point star fanned from the centre (no two triangles overlap)
      const tip = (i: number): [number, number] => {
        const ang = Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 === 0 ? 0.82 : 0.36;
        return [Math.cos(ang) * q, Math.sin(ang) * q];
      };
      for (let i = 0; i < 10; i++) T([0, 0], tip(i), tip(i + 1), WHITE, L);
    } else if (kind === 'fire') {
      T([-0.6, -0.1], [0, -0.75], [0.6, -0.1], GOLD, L);
      T([-0.6, -0.1], [0.6, -0.1], [0.1, 0.85], GOLD, L);
      T([-0.26, -0.3], [0.26, -0.3], [-0.04, 0.3], WHITE, L + 0.0025);
    } else if (kind === 'medical') {
      F(-0.24, 0.24, -0.76, 0.76, rgb('#d23834'), L);
      F(-0.76, -0.24, -0.24, 0.24, rgb('#d23834'), L);
      F(0.24, 0.76, -0.24, 0.24, rgb('#d23834'), L);
    } else if (kind === 'book') {
      F(-0.76, -0.07, -0.45, 0.45, WHITE, L);
      F(0.07, 0.76, -0.45, 0.45, WHITE, L);
      F(-0.07, 0.07, -0.55, 0.38, GOLD, L);
    } else if (kind === 'school') {
      T([-0.6, -0.3], [0.6, -0.3], [0, 0.75], GOLD, L);
      F(-0.66, 0.66, -0.48, -0.3, GOLD, L);
      F(-0.12, 0.12, -0.74, -0.5, GOLD, L);
    } else if (kind === 'post') {
      F(-0.72, 0.72, -0.46, 0.46, WHITE, L);
      T([-0.72, 0.46], [0, -0.06], [0.72, 0.46], rgb('#c9c2b0'), L + 0.0025);
    } else {
      F(-0.07, 0.07, -0.7, 0.62, GOLD, L);
      F(-0.7, -0.07, 0.48, 0.62, GOLD, L);
      F(0.07, 0.7, 0.48, 0.62, GOLD, L);
      T([-0.82, 0], [-0.55, -0.24], [-0.28, 0], GOLD, L);
      T([0.28, 0], [0.55, -0.24], [0.82, 0], GOLD, L);
    }
  });
}

/** Free-standing service sign: two posts carrying a board with an emblem, facing +v. */
export function emblemSign(f: Frame, u: number, v: number, y: number, kind: Emblem, r = 0.022): void {
  detail(f, () => {
    for (const d of [-1, 1]) f.box(f.b.m, u + d * r * 0.8, y + 0.002, v - 0.004, 0.005, 0.036, 0.005, IRON);
    f.box(f.b.s, u, y + 0.038, v - 0.004, r * 2.5, r * 2.5, 0.006, IRON);
    wallEmblem(f, u, v, 0, 1, 0, y + 0.038 + r * 1.25, r, kind, 0.001);
  });
}

/** Wall lantern on a bracket; glows (steady) only when `on`. */
export function wallLantern(f: Frame, cu: number, cv: number, nu: number, nv: number, t: number, y: number, on: boolean, glow: RGB = rgb('#ffd98a')): void {
  detail(f, () => {
    const u = cu + nv * t + nu * 0.014, v = cv - nu * t + nv * 0.014;
    f.box(f.b.m, u - nu * 0.007, y + 0.018, v - nv * 0.007, nu ? 0.014 : 0.005, 0.005, nu ? 0.005 : 0.014, IRON);
    if (on) f.box(f.b.e, u, y, v, 0.012, 0.018, 0.012, glow, { e: 2.7 });
    else f.box(f.b.s, u, y, v, 0.012, 0.018, 0.012, rgb('#8f9aa3'));
    f.box(f.b.s, u, y + 0.024, v, 0.016, 0.005, 0.016, IRON);
  });
}

/** Planting bed: timber or stone edging, soil, `n` clipped shrubs with a few blooms along its long side. */
export function gardenBed(f: Frame, u: number, v: number, y: number, su: number, sv: number, bloom: RGB, edge: RGB = STONE, n = 3): void {
  detail(f, () => {
    const s = f.b.s;
    f.box(s, u, y + 0.002, v, su, 0.012, sv, edge, { top: SOIL, noBottom: true });
    const along = su >= sv;
    const len = (along ? su : sv) / n;
    const r = Math.min(su, sv) * 0.34;
    for (let i = 0; i < n; i++) {
      const c = -((along ? su : sv) / 2) + (i + 0.5) * len;
      const bu = u + (along ? c : 0), bv = v + (along ? 0 : c);
      f.box(s, bu, y + 0.014, bv, Math.min(len * 0.66, r * 2), r * 1.2, Math.min(len * 0.66, r * 2), i % 2 ? shade(LEAF, 0.9) : LEAF, { noBottom: true });
      f.flat(s, bu - r * 0.45, bv - r * 0.45, bu + r * 0.45, bv + r * 0.45, y + 0.016 + r * 1.2, i % 2 ? WHITE : bloom);
    }
  });
}

/** Clipped round shrub in a pot (urn) - flanks civic doorways. */
export function urn(f: Frame, u: number, v: number, y: number, col: RGB = STONE, k = 1): void {
  detail(f, () => {
    f.cyl(f.b.s, u, y + 0.002, v, 0.009 * k, 0.018 * k, col, 6, 0.015 * k);
    f.cyl(f.b.s, u, y + 0.002 + 0.018 * k, v, 0.015 * k, 0.026 * k, LEAF, 6, 0.004);
  });
}

/** Playground swing frame with two seats, running along u. */
export function swingSet(f: Frame, u: number, v: number, y: number, frame: RGB = rgb('#d9662b')): void {
  detail(f, () => {
    const m = f.b.m;
    for (const d of [-1, 1]) {
      f.box(m, u + d * 0.05, y + 0.002, v - 0.016, 0.006, 0.066, 0.006, frame);
      f.box(m, u + d * 0.05, y + 0.002, v + 0.016, 0.006, 0.066, 0.006, frame);
      f.box(m, u + d * 0.05, y + 0.066, v, 0.007, 0.006, 0.04, frame);
    }
    f.box(m, u, y + 0.072, v, 0.11, 0.007, 0.007, frame);
    for (const d of [-0.022, 0.022]) {
      f.box(m, u + d, y + 0.026, v, 0.003, 0.046, 0.003, IRON);
      f.box(f.b.s, u + d, y + 0.022, v, 0.018, 0.005, 0.012, rgb('#2f5c8a'));
    }
  });
}

/** Playground slide: ladder platform at the back (-v), chute running down toward +v. */
export function slide(f: Frame, u: number, v: number, y: number, chute: RGB = rgb('#e0b12f')): void {
  detail(f, () => {
    const s = f.b.s, m = f.b.m;
    for (const d of [-0.012, 0.012]) f.box(m, u + d, y + 0.002, v - 0.036, 0.005, 0.066, 0.005, IRON);
    f.box(s, u, y + 0.05, v - 0.03, 0.032, 0.006, 0.022, rgb('#a8362c'));
    f.quad(s, [u - 0.014, y + 0.008, v + 0.042], [u + 0.014, y + 0.008, v + 0.042], [u + 0.014, y + 0.056, v - 0.019], [u - 0.014, y + 0.056, v - 0.019], chute);
    for (const d of [-0.016, 0.016]) f.box(s, u + d, y + 0.002, v + 0.04, 0.005, 0.012, 0.012, shade(chute, 0.8));
    for (let k = 1; k <= 3; k++) f.box(m, u, y + k * 0.013, v - 0.042, 0.024, 0.004, 0.004, IRON);
  });
}

/** Sandpit with a timber kerb, a bucket and a little heap. */
export function sandpit(f: Frame, u: number, v: number, y: number, su = 0.09, sv = 0.07): void {
  detail(f, () => {
    const s = f.b.s;
    f.box(s, u, y + 0.002, v, su, 0.008, sv, WOOD, { top: rgb('#e3cd93'), noBottom: true });
    f.cyl(s, u - su * 0.22, y + 0.01, v, 0.014, 0.012, rgb('#e3cd93'), 6, 0.002);
    f.cyl(s, u + su * 0.2, y + 0.01, v + sv * 0.12, 0.006, 0.012, rgb('#d23834'), 5, 0.008);
  });
}

/** Coiled hose: a flat ring of hose seen on the ground or a rack. */
export function hoseCoil(f: Frame, u: number, v: number, y: number, r = 0.022, col: RGB = HOSE): void {
  detail(f, () => {
    f.cyl(f.b.s, u, y + 0.002, v, r, 0.007, col, 7);
    f.cyl(f.b.s, u, y + 0.009, v, r * 0.45, 0.004, shade(col, 0.6), 5);
    f.box(f.b.m, u + r, y + 0.002, v + r * 0.4, 0.016, 0.006, 0.005, GOLD);
  });
}

/** Red hose reel on a stand: drum axis along u. */
export function hoseReel(f: Frame, u: number, v: number, y: number): void {
  detail(f, () => {
    const red = rgb('#b8352b');
    for (const d of [-0.029, 0.029]) f.box(f.b.m, u + d, y + 0.002, v, 0.006, 0.04, 0.018, IRON);
    f.hcylU(f.b.s, u - 0.018, u + 0.018, v, y + 0.03, 0.017, HOSE, 6);
    for (const d of [-0.022, 0.022]) f.hcylU(f.b.s, u + d - 0.003, u + d + 0.003, v, y + 0.03, 0.022, red, 6);
  });
}

/** Station bell in a little timber yoke on a post. */
export function fireBell(f: Frame, u: number, v: number, y: number): void {
  detail(f, () => {
    for (const d of [-0.014, 0.014]) f.box(f.b.s, u + d, y + 0.002, v, 0.006, 0.062, 0.006, WOOD);
    f.box(f.b.s, u, y + 0.064, v, 0.042, 0.007, 0.01, WOOD);
    f.cyl(f.b.m, u, y + 0.04, v, 0.013, 0.02, GOLD, 8, 0.006);
  });
}

/** Stack of delivery crates / supplies (two below, one above). */
export function crateStack(f: Frame, u: number, v: number, y: number, col: RGB = WOOD): void {
  detail(f, () => {
    const s = f.b.s;
    f.box(s, u - 0.016, y + 0.002, v, 0.028, 0.026, 0.028, col, { top: shade(col, 1.15), noBottom: true });
    f.box(s, u + 0.016, y + 0.002, v, 0.028, 0.024, 0.028, shade(col, 0.86), { noBottom: true });
    f.box(s, u - 0.008, y + 0.028, v, 0.026, 0.022, 0.026, shade(col, 1.08), { noBottom: true });
  });
}

/** Barrels standing in a short row along u. */
export function barrels(f: Frame, u: number, v: number, y: number, n: number, col: RGB = WOOD): void {
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const bu = u + (i - (n - 1) / 2) * 0.03;
      f.cyl(f.b.s, bu, y + 0.002, v, 0.012, 0.03, i % 2 ? shade(col, 0.86) : col, 6);
      f.cyl(f.b.m, bu, y + 0.022, v, 0.0145, 0.004, IRON, 6);
    }
  });
}

/** Clay chimney stack with a pale cap and a pot: breaks up big pitched and hip roofs. */
export function chimneyPot(f: Frame, u: number, v: number, y: number, h: number, brick: RGB, cap: RGB = STONE): void {
  detail(f, () => {
    f.box(f.b.s, u, y, v, 0.034, h, 0.028, brick, { noBottom: true });
    f.box(f.b.s, u, y + h, v, 0.044, 0.008, 0.038, cap);
    f.cyl(f.b.s, u - 0.007, y + h + 0.008, v, 0.006, 0.018, rgb('#b9603f'), 5, 0.005);
    f.cyl(f.b.s, u + 0.008, y + h + 0.008, v, 0.005, 0.013, rgb('#b9603f'), 5, 0.004);
  });
}

/** Square ventilation lantern with louvres and a pyramid cap; sits on a roof or ridge. */
export function roofLantern(f: Frame, u: number, v: number, y: number, r: number, wall: RGB, cap: RGB, h = 0.04): void {
  detail(f, () => {
    const s = f.b.s;
    f.box(s, u, y, v, r * 2, h, r * 2, wall, { noBottom: true });
    for (const [nu, nv] of [[0, 1], [1, 0], [-1, 0], [0, -1]] as const) {
      f.face(s, u + nu * r, v + nv * r, nu, nv, -r * 0.6, r * 0.6, y + h * 0.28, y + h * 0.74, rgb('#3b4450'), 0, 0.0025);
    }
    f.box(s, u, y + h, v, r * 2.5, 0.006, r * 2.5, shade(wall, 1.08));
    f.cyl(s, u, y + h + 0.006, v, r * 1.7, r * 1.4, cap, 4, 0);
    f.box(f.b.m, u, y + h + 0.006 + r * 1.4, v, 0.004, 0.016, 0.004, GOLD);
  });
}

/** Framed roof-light: pale curb with a glass pane (day glass, unlit). */
export function skylight(f: Frame, u: number, v: number, y: number, su: number, sv: number, frame: RGB = STONE): void {
  detail(f, () => {
    f.box(f.b.s, u, y, v, su, 0.014, sv, frame, { noBottom: true });
    f.flat(f.b.g, u - su / 2 + 0.008, v - sv / 2 + 0.008, u + su / 2 - 0.008, v + sv / 2 - 0.008, y + 0.0165, rgb('#86a2b4'));
    f.flat(f.b.s, u - 0.003, v - sv / 2 + 0.008, u + 0.003, v + sv / 2 - 0.008, y + 0.0185, frame);
  });
}

/** Stretcher trolley with a red blanket, running along u. */
export function stretcher(f: Frame, u: number, v: number, y: number): void {
  detail(f, () => {
    for (const d of [-0.022, 0.022]) f.box(f.b.m, u + d, y + 0.002, v, 0.005, 0.016, 0.018, IRON);
    f.box(f.b.s, u, y + 0.018, v, 0.064, 0.007, 0.024, WHITE);
    f.box(f.b.s, u + 0.008, y + 0.025, v, 0.036, 0.005, 0.022, rgb('#d23834'));
  });
}

/** Parked bicycle (two wheels as thin boxes, frame and saddle), running along u. */
export function bicycle(f: Frame, u: number, v: number, y: number, col: RGB = rgb('#a8362c')): void {
  detail(f, () => {
    for (const d of [-0.02, 0.02]) f.hcylV(f.b.s, v - 0.003, v + 0.003, u + d, y + 0.016, 0.014, rgb('#2b2f35'), 6);
    f.box(f.b.m, u, y + 0.02, v, 0.036, 0.006, 0.004, col);
    f.box(f.b.m, u - 0.008, y + 0.026, v, 0.004, 0.012, 0.004, col);
    f.box(f.b.s, u - 0.008, y + 0.038, v, 0.014, 0.004, 0.008, IRON);
  });
}

/** Line of small bunting flags between two posts (near-only), running along u. */
export function bunting(f: Frame, u0: number, u1: number, v: number, y: number, h: number, cols: RGB[]): void {
  detail(f, () => {
    for (const u of [u0, u1]) f.box(f.b.m, u, y + 0.002, v, 0.006, h, 0.006, IRON);
    f.box(f.b.m, (u0 + u1) / 2, y + h - 0.004, v, u1 - u0 - 0.006, 0.003, 0.003, IRON);
    const n = Math.max(3, Math.floor((u1 - u0) / 0.035));
    for (let i = 0; i < n; i++) {
      const a = u0 + 0.008 + ((u1 - u0 - 0.016) * (i + 0.5)) / n;
      const top = y + h - 0.004, c = cols[i % cols.length];
      f.tri(f.b.s, [a - 0.011, top, v + 0.002], [a, top - 0.024, v + 0.002], [a + 0.011, top, v + 0.002], c);
      f.tri(f.b.s, [a + 0.011, top, v - 0.002], [a, top - 0.024, v - 0.002], [a - 0.011, top, v - 0.002], c);
    }
  });
}

/** Stone lantern (temple garden); glows when `on`. */
export function stoneLantern(f: Frame, u: number, v: number, y: number, on: boolean, col: RGB = rgb('#b9b3a4')): void {
  detail(f, () => {
    const s = f.b.s;
    f.box(s, u, y + 0.002, v, 0.028, 0.008, 0.028, shade(col, 0.85));
    f.cyl(s, u, y + 0.01, v, 0.007, 0.028, col, 6);
    f.box(s, u, y + 0.038, v, 0.024, 0.005, 0.024, col);
    if (on) f.box(f.b.e, u, y + 0.043, v, 0.016, 0.016, 0.016, rgb('#ffcf7a'), { e: 2.7 });
    else f.box(s, u, y + 0.043, v, 0.016, 0.016, 0.016, rgb('#5a5f66'));
    f.cyl(s, u, y + 0.059, v, 0.022, 0.014, shade(col, 0.9), 4, 0);
  });
}
