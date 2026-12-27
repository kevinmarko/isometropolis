/**
 * 3D builders for the living waterfront (`sim/waterfront.ts`):
 *  - `shore_boardwalk` (1×1): cedar-plank boardwalk with rail posts and bollard lamps; links to neighbouring pieces
 *  - `arcade_pier` (2×1): timber pier on pilings with a neon arcade hall, a Ferris wheel and a small coaster loop
 *  - `marina_berth` (2×1): floating pontoon with finger slips and one to three moored craft
 *  - `yacht_club` (2×1): white clapboard clubhouse with a signal mast and burgee, dinghies and a beach strip
 *
 * Over-water pieces (`arcade_pier`, `marina_berth`) may stand half on the shore and half in shallow water, so every
 * cell of the footprint is classified from its tile: land cells get a flush apron at the shore's height, water cells
 * get a deck on pilings that stand on the seabed (or a pontoon on the water surface). Nothing is ever drawn below the
 * shore's surface over a land cell. Vertex-colour merged batches only; fine props are `detail()`, the Ferris wheel
 * has a one-box far-LOD stand-in; neon and lamps glow only when lit and not boarded up.
 */
import { CIV, parasol, smallBoat, type SmallBoatKind } from './civicKit.ts';
import { emitBeachLife, countSandTiles, SEASIDE_PALETTE, type BeachZone } from './beachLife.ts';
import { ropeCoil } from './tradeDressing.ts';
import {
  ELEV_UNIT,
  P,
  WATER_Y,
  WIN_DAY,
  bench,
  detail,
  farOnly,
  flagPole,
  hash01,
  isWaterTile,
  lampPost,
  mooringBollard,
  orientedFrame,
  pad,
  pierPilings,
  pitchedRoof,
  rgb,
  shade,
  timberPiling,
  weatherCol,
  windowedBlock,
  type Frame,
  type Lot,
  type RGB,
  type V3,
} from './kit.ts';
import type { GeoBatch } from '../geoKit.ts';
import type { Tile } from '../../types.ts';

export type WaterfrontStructureType = 'shore_boardwalk' | 'arcade_pier' | 'marina_berth' | 'yacht_club';

/* ------------------------------------------------------------------------------------------ */
/* Palette                                                                                     */
/* ------------------------------------------------------------------------------------------ */
const CEDAR = rgb('#b98a5c');
const CEDAR_SIDE = rgb('#8c6643');
const CEDAR_SEAM = rgb('#7a5636');
const PIER_TOP = rgb('#a47e55');
const PIER_SIDE = rgb('#7d5c3d');
const SAND = rgb('#e6d3a1');
const RAIL = rgb('#f0ede4');
const ARCADE_WALL = rgb('#e1675a');
const ARCADE_BASE = rgb('#7d3a36');
const ARCADE_TRIM = rgb('#f5ecd9');
const ARCADE_ROOF = rgb('#2d7f86');
const SIGN_BOARD = rgb('#364158');
const DOOR = rgb('#3b2c24');
const NEON_PINK = rgb('#ff4fa8');
const NEON_CYAN = rgb('#4fe0ff');
const NEON_AMBER = rgb('#ffd24a');
const NEON_OFF_PINK = rgb('#8a4a68');
const NEON_OFF_CYAN = rgb('#4f7a86');
const NEON_OFF_AMBER = rgb('#8a7a4a');
const GLOW_WINDOW = rgb('#ffe3a1');
const LAMP_WARM = rgb('#f3e2b0');
const RED_LIGHT = rgb('#e5483d');
const COASTER_COL = rgb('#d6453d');
/** Ferris wheel steel (near LOD only): a colour nothing else on the waterfront uses, so tests can find it. */
export const FERRIS_WHEEL_COL = rgb('#e6edf4');
/** The wheel's far-LOD stand-in block. */
export const FERRIS_FAR_COL = rgb('#cfd9e2');
const GONDOLAS: readonly RGB[] = [rgb('#e5483d'), rgb('#3b82c4'), rgb('#f2c14e'), rgb('#3fae7a')];
const DINGHY_CRADLE = rgb('#5b6168');
/** Weathered piling timber: lighter than the kit's near-black so the legs read against the sea and keep their rows. */
const PILE_TIMBER = rgb('#6a4c36');
/** Steady string-light bulbs (a steady accent, above the flickering neon band). */
const STRING_LIGHT = rgb('#ffe9b0');
const FLOAT_GREY = rgb('#a9b3b9');
const SAIL_CREAM = rgb('#fbf8ee');

/* ------------------------------------------------------------------------------------------ */
/* Vector helpers                                                                              */
/* ------------------------------------------------------------------------------------------ */
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** One quad whose front face looks along `out` (the winding is flipped when it would face the other way). */
function oquad(f: Frame, bat: GeoBatch, a: V3, b: V3, c: V3, d: V3, out: V3, col: RGB, e = 0): void {
  const n = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
  if (dot(n, out) >= 0) f.quad(bat, a, b, c, d, col, e);
  else f.quad(bat, a, d, c, b, col, e);
}

/**
 * A bar side whose outward normal has ny below this is not drawn. The iso camera looks down at a fixed 30 degrees
 * (isoCamera.ts), so a face is back-facing from every rotation only when ny <= -cos(30 deg) = -0.866. Anything flatter
 * can be seen from some angle, and chunk materials are FrontSide, so dropping it would leave a see-through sliver on
 * a sloping bar. -0.9 sits below that limit, so only truly hidden faces are dropped.
 */
export const BEAM_DOWN_CUTOFF = -0.9;

/**
 * Square-section bar between two points (open ends): wheel rims, spokes, coaster rail, ropes, braces. Up to 8
 * triangles; a side whose outward normal points down past BEAM_DOWN_CUTOFF is left out.
 */
export function beam(f: Frame, bat: GeoBatch, a: V3, b: V3, t: number, col: RGB, e = 0, up: V3 = [0, 1, 0]): void {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  const d: V3 = [dx / len, dy / len, dz / len];
  let n1 = cross(d, up);
  let l1 = Math.hypot(n1[0], n1[1], n1[2]);
  if (l1 < 1e-3) {
    n1 = cross(d, [1, 0, 0]);
    l1 = Math.hypot(n1[0], n1[1], n1[2]);
  }
  n1 = [n1[0] / l1, n1[1] / l1, n1[2] / l1];
  const n2 = cross(d, n1);
  const h = t / 2;
  const sx = [1, -1, -1, 1], sy = [1, 1, -1, -1];
  const corner = (p: V3, i: number): V3 => [
    p[0] + n1[0] * h * sx[i] + n2[0] * h * sy[i],
    p[1] + n1[1] * h * sx[i] + n2[1] * h * sy[i],
    p[2] + n1[2] * h * sx[i] + n2[2] * h * sy[i],
  ];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const out: V3 = [
      n1[0] * (sx[i] + sx[j]) + n2[0] * (sy[i] + sy[j]),
      n1[1] * (sx[i] + sx[j]) + n2[1] * (sy[i] + sy[j]),
      n1[2] * (sx[i] + sx[j]) + n2[2] * (sy[i] + sy[j]),
    ];
    if (out[1] / Math.hypot(out[0], out[1], out[2]) < BEAM_DOWN_CUTOFF) continue;
    oquad(f, bat, corner(a, i), corner(a, j), corner(b, j), corner(b, i), out, col, e);
  }
}

/** Vertical face on the plane v = pos (plane 'v') or u = pos (plane 'u'), outward along `sd`, spanning a0..a1 on the other axis. */
function faceAt(f: Frame, bat: GeoBatch, plane: 'u' | 'v', pos: number, sd: 1 | -1, a0: number, a1: number, y0: number, y1: number, col: RGB, e = 0, off = 0): void {
  if (plane === 'v') f.face(bat, 0, pos, 0, sd, sd > 0 ? a0 : -a1, sd > 0 ? a1 : -a0, y0, y1, col, e, off);
  else f.face(bat, pos, 0, sd, 0, sd > 0 ? -a1 : a0, sd > 0 ? -a0 : a1, y0, y1, col, e, off);
}

/**
 * Stepped timber gangway from the landing (y0 at v0) down to the pontoon (y1 at v1). Mirrors the kit's
 * `waterfrontGangway` (same treads, posts and two rails per side) with chunkier `beam` rails, so the stringers
 * have no downward-facing underside.
 */
function gangway(f: Frame, u: number, v0: number, v1: number, y0: number, y1: number, w: number, col: RGB, railCol: RGB): void {
  const s = f.b.s, m = f.b.m;
  const steps = 5;
  const hw = w / 2;
  const dv = (v1 - v0) / steps;
  const dy = (y1 - y0) / steps;
  const yFloor = Math.min(y0, y1);
  for (let i = 0; i < steps; i++) {
    const va = v0 + i * dv, vb = va + dv;
    const ya = y0 + i * dy;
    const base = Math.min(ya, y0 + (i + 1) * dy) - 0.01;
    f.rbox(s, u - hw, Math.min(va, vb), u + hw, Math.max(va, vb), Math.max(yFloor, base), Math.abs(dy) + 0.012, col, { top: shade(col, 1.08) });
  }
  for (const sideU of [u - hw - 0.005, u + hw + 0.005]) {
    beam(f, m, [sideU, y0 + 0.008, v0], [sideU, y1 + 0.008, v1], 0.014, railCol);
    for (const frac of [0, 0.5, 1]) f.box(m, sideU, y0 + (y1 - y0) * frac, v0 + (v1 - v0) * frac, 0.007, 0.042, 0.007, railCol);
    beam(f, m, [sideU, y0 + 0.04, v0], [sideU, y1 + 0.04, v1], 0.006, railCol);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Over-water site                                                                             */
/* ------------------------------------------------------------------------------------------ */
const U_VEC: ReadonlyArray<readonly [number, number]> = [[1, 0], [0, -1], [-1, 0], [0, 1]];
const V_VEC: ReadonlyArray<readonly [number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];
/** A deck stands this far above the shore's surface, so it reads as a flush apron. */
const DECK_RISE = 0.016;
/** Pilings stand on the seabed, which sits about 0.14 under the water surface (terrain3d draws banks to WATER_Y - 0.12). */
const PILE_BOTTOM_WORLD = WATER_Y - 0.16;
const DECK_THICK = 0.03;

interface Site {
  f: Frame;
  hu: number;
  hv: number;
  /** Local axis that points out to sea. The 2-tile footprint runs along it; cell 0 is landward, cell 1 seaward. */
  axis: 'u' | 'v';
  /** Whether each cell stands in shallow water. */
  waterCell: [boolean, boolean];
  /** Local height of each cell's ground (a water cell's is the sea bed level 0). */
  gy: [number, number];
  /** Local y of the finished deck surface (level with the shore's apron). */
  deckY: number;
  waterY: number;
  botY: number;
  /** World direction index (0=+Z, 1=+X, 2=-Z, 3=-X) the seaward end points. */
  seawardWorld: number;
}

/** Maps seaward coordinate `s` and across coordinate `t` to local (u, v) for the site's axis. */
const st = (site: Site, s: number, t: number): [number, number] => (site.axis === 'u' ? [s, t] : [t, s]);

/**
 * Frame for a 2×1 piece laid along its long axis with the sea at the +`axis` end. The sea end is the footprint end
 * with more water at and beyond it; a tie follows the lot's own facing, then +axis.
 */
function orientSite(lot: Lot, axis: 'u' | 'v'): Site {
  const long: readonly [number, number] = lot.w >= lot.h ? [1, 0] : [0, 1];
  const cx = lot.tx + lot.w / 2, cz = lot.ty + lot.h / 2;
  const tileAt = (x: number, z: number): Tile | undefined => lot.tiles[Math.floor(z)]?.[Math.floor(x)];
  const wet = (x: number, z: number): number => (isWaterTile(tileAt(x, z)) ? 1 : 0);
  const score = (dx: number, dz: number): number =>
    wet(cx + dx * 0.5, cz + dz * 0.5) * 2 + wet(cx + dx * 1.5, cz + dz * 1.5) - wet(cx - dx * 0.5, cz - dz * 0.5) * 2 - wet(cx - dx * 1.5, cz - dz * 1.5);
  const sp = score(long[0], long[1]), sm = score(-long[0], -long[1]);
  const own = (axis === 'u' ? U_VEC : V_VEC)[((lot.f.rot % 4) + 4) % 4];
  const ownAlong = own[0] * long[0] + own[1] * long[1];
  const dir: [number, number] = sp > sm ? [long[0], long[1]] : sm > sp ? [-long[0], -long[1]] : ownAlong < 0 ? [-long[0], -long[1]] : [long[0], long[1]];
  const table = axis === 'u' ? U_VEC : V_VEC;
  let rot = table.findIndex((vec) => vec[0] === dir[0] && vec[1] === dir[1]);
  if (rot < 0) rot = 0;
  const { f, hu, hv } = orientedFrame(lot, rot);
  const cell = (k: number): Tile | undefined => tileAt(cx + dir[0] * (k - 0.5), cz + dir[1] * (k - 0.5));
  const tiles = [cell(0), cell(1)];
  const waterCell: [boolean, boolean] = [isWaterTile(tiles[0]), isWaterTile(tiles[1])];
  const gy: [number, number] = [0, 0];
  let landTop = ELEV_UNIT - lot.y0;
  for (let k = 0; k < 2; k++) {
    const t = tiles[k];
    gy[k] = (t ? t.elevation * ELEV_UNIT : 0) - lot.y0;
    if (t && !waterCell[k]) landTop = gy[k];
  }
  const wi = dir[0] > 0 ? 1 : dir[0] < 0 ? 3 : dir[1] > 0 ? 0 : 2;
  return { f, hu, hv, axis, waterCell, gy, deckY: landTop + DECK_RISE, waterY: WATER_Y - lot.y0, botY: PILE_BOTTOM_WORLD - lot.y0, seawardWorld: wi };
}

/** Plank deck over `s0..s1` × `t0..t1` (seaward × across): a slab on pilings over water cells, a flush apron over land cells. */
function deckRect(site: Site, s0: number, s1: number, t0: number, t1: number, side: RGB, top: RGB): void {
  const { f } = site;
  const runs: Array<[number, number, number]> = [];
  if (s0 < 0) runs.push([s0, Math.min(s1, 0), 0]);
  if (s1 > 0) runs.push([Math.max(s0, 0), s1, 1]);
  for (const [a, b, k] of runs) {
    if (b - a < 1e-4) continue;
    const [u0, v0] = st(site, a, t0), [u1, v1] = st(site, b, t1);
    if (site.waterCell[k]) f.rbox(f.b.s, u0, v0, u1, v1, site.deckY - DECK_THICK, DECK_THICK, side, { top });
    else f.rbox(f.b.s, u0, v0, u1, v1, site.gy[k], site.deckY - site.gy[k], side, { top });
  }
}

/** Timber pilings (with cross-bracing) under the water part of `s0..s1`, standing on the seabed. Land cells get none. */
function pilesUnder(site: Site, s0: number, s1: number, tHalf: number, col: RGB, step = 0.26): void {
  const { f } = site;
  const spans: Array<[number, number]> = [];
  for (let k = 0; k < 2; k++) {
    if (!site.waterCell[k]) continue;
    const a = Math.max(s0, k - 1), b = Math.min(s1, k);
    if (b - a < 0.08) continue;
    const last = spans[spans.length - 1];
    if (last && Math.abs(last[1] - a) < 1e-6) last[1] = b;
    else spans.push([a, b]);
  }
  for (const [a, b] of spans) {
    const top = site.deckY - DECK_THICK;
    if (site.axis === 'u') pierPilings(f, a, -tHalf, b, tHalf, top, false, { botY: site.botY, step, r: 0.02, col, crossBrace: true });
    else pierPilings(f, -tHalf, a, tHalf, b, top, true, { botY: site.botY, step, r: 0.02, col, crossBrace: true });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Arcade pier                                                                                 */
/* ------------------------------------------------------------------------------------------ */
const DECK_HW = 0.34;

/** Ferris wheel on an A-frame (axle along v). Near-LOD detail; a lit rim of bulbs and a neon hub at night. */
function ferrisWheel(f: Frame, uc: number, vc: number, y: number, R: number, on: boolean): void {
  const hub = y + R + 0.07;
  const up: V3 = [0, 0, 1];
  const N = 12;
  const pt = (k: number): V3 => [uc + R * Math.cos((k / N) * Math.PI * 2), hub + R * Math.sin((k / N) * Math.PI * 2), vc];
  const m = f.b.m;
  detail(f, () => {
    // chunky A-frame: the wheel is the pier's skyline, so its legs and rim are thick enough to read at play zoom
    for (const dv of [-0.045, 0.045]) {
      for (const du of [-0.17, 0.17]) beam(f, m, [uc + du, y, vc + dv], [uc, hub, vc + dv], 0.02, FERRIS_WHEEL_COL, 0, up);
    }
    for (let k = 0; k < N; k++) beam(f, m, pt(k), pt(k + 1), 0.02, FERRIS_WHEEL_COL, 0, up);
    for (let k = 0; k < N; k += 2) beam(f, m, [uc, hub, vc], pt(k), 0.011, FERRIS_WHEEL_COL, 0, up);
    f.box(m, uc, hub - 0.026, vc, 0.052, 0.052, 0.12, P.steelDark);
    f.box(f.b.s, uc, hub - 0.026, vc - 0.062, 0.03, 0.03, 0.004, GONDOLAS[0]);
    for (let k = 1; k < N; k += 2) {
      const p = pt(k);
      f.box(f.b.s, p[0], p[1] - 0.058, vc, 0.046, 0.04, 0.04, GONDOLAS[(k >> 1) % GONDOLAS.length], { top: shade(GONDOLAS[(k >> 1) % GONDOLAS.length], 1.15) });
      f.box(m, p[0], p[1] - 0.018, vc, 0.005, 0.018, 0.005, P.steelDark);
    }
    if (on) {
      for (let k = 0; k < N; k += 2) {
        const p = pt(k);
        f.box(f.b.e, p[0], p[1] - 0.009, vc, 0.018, 0.018, 0.04, k % 4 === 0 ? NEON_PINK : NEON_CYAN, { e: 2.65 });
      }
      f.box(f.b.e, uc, hub - 0.015, vc - 0.065, 0.03, 0.03, 0.004, NEON_PINK, { e: 2.65 });
    }
  });
  farOnly(f, () => f.box(m, uc, hub - R, vc, R * 2, R * 2, 0.034, FERRIS_FAR_COL));
}

/** A small steel-coaster loop on columns with entry and exit ramps (axis along v). Near-LOD detail. */
function coasterLoop(f: Frame, uc: number, vc: number, y: number, R: number): void {
  const up: V3 = [0, 0, 1];
  const N = 10;
  const yc = y + 0.05 + R;
  const pt = (k: number): V3 => [uc + R * Math.sin((k / N) * Math.PI * 2), yc - R * Math.cos((k / N) * Math.PI * 2), vc];
  const m = f.b.m;
  detail(f, () => {
    for (let k = 0; k < N; k++) beam(f, m, pt(k), pt(k + 1), 0.018, COASTER_COL, 0, up);
    beam(f, m, [uc - R * 2.2, y + 0.11, vc], pt(0), 0.018, COASTER_COL, 0, up);
    beam(f, m, [uc + R * 2.2, y + 0.11, vc], pt(0), 0.018, COASTER_COL, 0, up);
    for (const du of [-R * 2.2, R * 2.2]) f.box(f.b.s, uc + du, y, vc, 0.014, 0.11, 0.014, P.steelDark);
    f.box(f.b.s, uc, y + 0.05, vc, 0.036, 0.012, 0.03, GONDOLAS[0]);
  });
}

/** Blade sign on the hall roof: a navy board with a neon frame and amber lettering, readable from both long sides. */
function bladeSign(f: Frame, u: number, y: number, on: boolean, boarded: boolean, wc: (c: RGB) => RGB): void {
  const s = f.b.s, e = f.b.e;
  const half = 0.17, h = 0.12;
  const frame = on ? NEON_PINK : NEON_OFF_PINK, word = on ? NEON_AMBER : NEON_OFF_AMBER;
  for (const du of [-half + 0.03, half - 0.03]) f.box(s, u + du, y, 0, 0.012, 0.05, 0.012, wc(P.steelDark));
  f.box(s, u, y + 0.05, 0, half * 2, h, 0.012, wc(SIGN_BOARD));
  for (const sd of [-1, 1] as const) {
    const bat = on ? e : s, em = on ? 1 : 0;
    // frame bars
    faceAt(f, bat, 'v', sd * 0.0065, sd, u - half + 0.008, u + half - 0.008, y + 0.05 + h - 0.014, y + 0.05 + h - 0.006, frame, em, 0.002);
    faceAt(f, bat, 'v', sd * 0.0065, sd, u - half + 0.008, u + half - 0.008, y + 0.05 + 0.006, y + 0.05 + 0.014, frame, em, 0.002);
    // six amber letter blocks
    for (let i = 0; i < 6; i++) {
      const a = u - 0.135 + i * 0.047;
      faceAt(f, bat, 'v', sd * 0.0065, sd, a, a + 0.032, y + 0.05 + 0.034, y + 0.05 + 0.086, word, em, 0.002);
    }
  }
  if (!boarded) f.box(s, u, y + 0.05 + h, 0, 0.012, 0.03, 0.012, wc(P.steelDark));
  if (on) f.box(e, u, y + 0.05 + h + 0.03, 0, 0.022, 0.016, 0.022, STRING_LIGHT, { e: 2.6 });
}

export function buildArcadePier(lot: Lot): void {
  const site = orientSite(lot, 'u');
  const { f } = site;
  const s = f.b.s, m = f.b.m, e = f.b.e, gl = f.b.g;
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const on = lot.lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const Z = site.deckY;

  // Deck and pilings
  deckRect(site, -1, 1, -DECK_HW, DECK_HW, wc(PIER_SIDE), wc(PIER_TOP));
  pilesUnder(site, -1, 1, DECK_HW - 0.04, wc(PILE_TIMBER));
  detail(f, () => {
    for (let i = 1; i < 8; i++) f.flat(s, -0.99, -DECK_HW + i * 0.085 - 0.002, 0.99, -DECK_HW + i * 0.085 + 0.002, Z + 0.0016, wc(rgb('#7e5d3f')));
  });

  // Rails along both edges and across the seaward end
  for (const sd of [-1, 1]) {
    const v = sd * (DECK_HW - 0.015);
    f.rbox(m, -0.99, v - 0.007, 0.95, v + 0.007, Z + 0.05, 0.012, wc(RAIL));
    detail(f, () => {
      for (let i = 0; i < 8; i++) f.box(s, -0.95 + i * 0.27, Z, v, 0.014, 0.05, 0.014, wc(RAIL));
      // string-light bulbs on three posts a side: steady warm accents at night, cream caps by day
      if (!boarded) for (const i of [0, 3, 6]) f.box(on ? e : s, -0.95 + i * 0.27, Z + 0.05, v, 0.02, 0.016, 0.02, on ? STRING_LIGHT : wc(RAIL), on ? { e: 2.6 } : {});
    });
  }
  f.rbox(m, 0.943, -DECK_HW + 0.015, 0.957, DECK_HW - 0.015, Z + 0.05, 0.012, wc(RAIL));
  detail(f, () => {
    for (const v of [-0.325, -0.11, 0.11, 0.325]) f.box(s, 0.95, Z, v, 0.014, 0.05, 0.014, wc(RAIL));
  });

  // Arcade hall with a barrel roof, glowing windows and neon trim
  const h0 = -0.62, h1 = 0.02, hw = 0.28, H = 0.14;
  f.box(s, (h0 + h1) / 2, Z, 0, h1 - h0, H - 0.004, hw * 2, wc(ARCADE_WALL), { top: wc(ARCADE_WALL) });
  for (const [y, hh, out, col] of [[Z, 0.026, 0.006, ARCADE_BASE], [Z + H - 0.022, 0.022, 0.012, ARCADE_TRIM]] as Array<[number, number, number, RGB]>) {
    const U0 = h0 - out, U1 = h1 + out, V0 = -hw - out, V1 = hw + out, c = wc(col);
    f.quad(s, [U0, y, V1], [U1, y, V1], [U1, y + hh, V1], [U0, y + hh, V1], c);
    f.quad(s, [U1, y, V0], [U0, y, V0], [U0, y + hh, V0], [U1, y + hh, V0], c);
    f.quad(s, [U1, y, V1], [U1, y, V0], [U1, y + hh, V0], [U1, y + hh, V1], c);
    f.quad(s, [U0, y, V0], [U0, y, V1], [U0, y + hh, V1], [U0, y + hh, V0], c);
    f.flat(s, U0, V0, U1, V1, y + hh, shade(c, 1.06));
  }
  f.barrelU(s, h0 - 0.025, h1 + 0.025, -hw - 0.018, hw + 0.018, Z + H, 0.08, wc(ARCADE_ROOF), 6, 0, wc(shade(ARCADE_ROOF, 0.82)));
  const winCol = on ? GLOW_WINDOW : WIN_DAY;
  const pinkCol = on ? NEON_PINK : NEON_OFF_PINK, cyanCol = on ? NEON_CYAN : NEON_OFF_CYAN, amberCol = on ? NEON_AMBER : NEON_OFF_AMBER;
  for (const sd of [-1, 1] as const) {
    for (let i = 0; i < 4; i++) faceAt(f, gl, 'v', sd * hw, sd, -0.57 + i * 0.15, -0.47 + i * 0.15, Z + 0.05, Z + 0.11, winCol, on ? 0.6 : 0, 0.003);
    faceAt(f, on ? e : s, 'v', sd * hw, sd, -0.6, 0.0, Z + 0.118, Z + 0.126, pinkCol, on ? 1 : 0, 0.004);
    faceAt(f, on ? e : s, 'v', sd * hw, sd, -0.6, 0.0, Z + 0.034, Z + 0.042, cyanCol, on ? 1 : 0, 0.004);
  }
  // seaward end: marquee board with lit letters and double doors
  faceAt(f, s, 'u', h1, 1, -0.22, 0.22, Z + 0.088, Z + 0.134, wc(SIGN_BOARD), 0, 0.004);
  for (let i = 0; i < 6; i++) faceAt(f, on ? e : s, 'u', h1, 1, -0.19 + i * 0.065, -0.19 + i * 0.065 + 0.05, Z + 0.098, Z + 0.126, amberCol, on ? 1 : 0, 0.007);
  for (const dv of [-0.085, 0.005]) faceAt(f, s, 'u', h1, 1, dv, dv + 0.08, Z, Z + 0.07, wc(DOOR), 0, 0.004);
  faceAt(f, gl, 'u', h1, 1, -0.085, 0.085, Z + 0.07, Z + 0.082, winCol, on ? 0.6 : 0, 0.004);
  // landward end: a window and a neon band
  faceAt(f, gl, 'u', h0, -1, -0.1, 0.1, Z + 0.05, Z + 0.1, winCol, on ? 0.6 : 0, 0.003);
  faceAt(f, on ? e : s, 'u', h0, -1, -0.24, 0.24, Z + 0.118, Z + 0.126, cyanCol, on ? 1 : 0, 0.004);
  if (!boarded) flagPole(f, -0.3, 0, Z + H + 0.075, 0.12, lot.civCol);

  // Gate arch at the landward end, "PIER" in lights
  for (const v of [-0.3, 0.3]) f.box(s, -0.97, Z, v, 0.026, 0.27, 0.026, wc(ARCADE_TRIM));
  f.box(s, -0.97, Z + 0.27, 0, 0.028, 0.08, 0.68, wc(SIGN_BOARD));
  for (const sd of [-1, 1] as const) {
    for (let i = 0; i < 4; i++) faceAt(f, on ? e : s, 'u', -0.97 + sd * 0.015, sd, -0.14 + i * 0.075 - 0.0, -0.14 + i * 0.075 + 0.055, Z + 0.288, Z + 0.342, amberCol, on ? 1 : 0, 0.0015);
    // neon pennant bars along the top and bottom of the board
    faceAt(f, on ? e : s, 'u', -0.97 + sd * 0.015, sd, -0.32, 0.32, Z + 0.344, Z + 0.35, pinkCol, on ? 1 : 0, 0.0015);
    faceAt(f, on ? e : s, 'u', -0.97 + sd * 0.015, sd, -0.32, 0.32, Z + 0.272, Z + 0.278, cyanCol, on ? 1 : 0, 0.0015);
  }

  // Rides (near-LOD detail)
  ferrisWheel(f, 0.66, 0, Z, 0.27, on);
  coasterLoop(f, 0.25, -0.2, Z, 0.09);
  bladeSign(f, -0.3, Z + H + 0.075, on, boarded, wc);

  // Seaward lamp
  f.box(m, 0.93, Z, 0, 0.012, 0.18, 0.012, P.steelDark);
  if (!boarded) f.box(on ? e : s, 0.93, Z + 0.18, 0, 0.032, 0.03, 0.032, on ? LAMP_WARM : rgb('#8c8776'), on ? { e: 2.75 } : {});
  f.box(m, 0.93, Z + 0.21, 0, 0.04, 0.008, 0.04, P.steelDark);
  for (const [u, v] of [[-0.75, 0.32], [-0.75, -0.32], [0.38, 0.32], [0.38, -0.32]]) lampPost(f, u, v, Z, 0.13, on);
  if (!boarded) {
    bench(f, -0.78, 0.25, true, Z);
    bench(f, 0.5, -0.27, true, Z);
  }
  detail(f, () => {
    // lifebuoys on the rail and a bin by the arch
    for (const v of [-0.31, 0.31]) f.cyl(s, 0.32, Z + 0.02, v, 0.022, 0.012, wc(P.red), 8, 0.022, wc(P.white));
    f.cyl(s, -0.88, Z, -0.26, 0.016, 0.034, wc(P.steelDark), 6, 0.018, wc(P.steel));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Marina berth                                                                                */
/* ------------------------------------------------------------------------------------------ */
/** Bermuda-rigged main sail and a coloured jib, drawn as double-sided triangles so they read from both sides. */
function sailRig(f: Frame, cu: number, cv: number, yd: number, len: number, dir: 1 | -1, jibCol: RGB): void {
  const s = f.b.s;
  const mu = cu + dir * len * 0.1;
  const hb = yd + 0.045;
  const sail = (a: V3, b: V3, c: V3, col: RGB): void => {
    f.tri(s, a, b, c, col);
    f.tri(s, [a[0], a[1], a[2] + 0.0012], [c[0], c[1], c[2] + 0.0012], [b[0], b[1], b[2] + 0.0012], col);
  };
  sail([mu, hb, cv], [mu, yd + 0.195, cv], [mu - dir * len * 0.39, hb, cv], SAIL_CREAM);
  sail([mu + dir * 0.004, yd + 0.18, cv], [mu + dir * len * 0.4, yd + 0.03, cv], [mu + dir * 0.004, yd + 0.03, cv], jibCol);
}

/** "MARINA" harbour arch over the gangway head: two posts, a navy board, amber neon letters and a cyan top bar. */
function harbourArch(f: Frame, v: number, Z: number, on: boolean, wc: (c: RGB) => RGB): void {
  const s = f.b.s, e = f.b.e;
  const hw = 0.115, top = Z + 0.17;
  for (const sd of [-1, 1]) f.box(s, sd * hw, Z, v, 0.014, 0.17, 0.014, wc(ARCADE_TRIM));
  f.box(s, 0, top - 0.005, v, hw * 2 + 0.014, 0.055, 0.012, wc(SIGN_BOARD));
  const word = on ? NEON_AMBER : NEON_OFF_AMBER, bar = on ? NEON_CYAN : NEON_OFF_CYAN;
  for (const sd of [-1, 1] as const) {
    const bat = on ? e : s, em = on ? 1 : 0;
    for (let i = 0; i < 6; i++) {
      const a = -0.095 + i * 0.033;
      faceAt(f, bat, 'v', v + sd * 0.0065, sd, a, a + 0.022, top + 0.006, top + 0.04, word, em, 0.0015);
    }
    faceAt(f, bat, 'v', v + sd * 0.0065, sd, -hw, hw, top + 0.044, top + 0.05, bar, em, 0.0015);
  }
}

export function buildMarinaBerth(lot: Lot): void {
  const site = orientSite(lot, 'v');
  const { f } = site;
  const s = f.b.s, m = f.b.m, e = f.b.e;
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const on = lot.lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const Z = site.deckY;
  const wy = site.waterY;
  const seed = lot.tx * 131 + lot.ty * 17 + 11;

  // Landing stage: a flush plank apron over land, a deck on pilings over water, bollards and lamps
  deckRect(site, -1, 0.12, -0.3, 0.3, wc(PIER_SIDE), wc(PIER_TOP));
  pilesUnder(site, -1, 0.12, 0.26, wc(PILE_TIMBER));
  detail(f, () => {
    for (let i = 1; i < 6; i++) f.flat(s, -0.3 + i * 0.1 - 0.002, -0.99, -0.3 + i * 0.1 + 0.002, 0.11, Z + 0.0016, wc(rgb('#7e5d3f')));
  });
  for (const u of [-0.27, 0.27]) {
    for (const v of [-0.2, 0.08]) mooringBollard(f, u, v, Z, 0.9);
    lampPost(f, u, -0.6, Z, 0.12, on);
  }

  if (!site.waterCell[1]) {
    boatYard(lot, site, wc);
    return;
  }

  // Berth office and chandlery on the landing
  const topY = windowedBlock(f, -0.27, -0.9, -0.02, -0.6, Z, 1, { wall: wc(rgb('#d8cdb4')), trim: wc(P.white), roof: wc(CIV.clubRoof), lit: lot.lit, boarded, parapet: false, clutter: false, bayW: 0.1 }, seed);
  pitchedRoof(f, -0.27, -0.9, -0.02, -0.6, topY, 0.07, wc(CIV.clubRoof), { kind: 'gable', ridgeU: true, overhang: 0.014, trim: wc(P.white), gableWall: wc(rgb('#d8cdb4')) });
  detail(f, () => {
    // rack of kayaks, a lifebuoy and an ice chest
    for (const dv of [-0.05, 0.05]) f.box(s, 0.14, Z, -0.78 + dv, 0.008, 0.036, 0.008, wc(P.timber));
    for (const [i, col] of [P.red, P.yellow, rgb('#2f7d7d')].entries()) f.box(s, 0.14, Z + 0.04, -0.84 + i * 0.05, 0.15, 0.012, 0.034, wc(col));
    f.cyl(s, 0.2, Z + 0.03, -0.35, 0.026, 0.012, wc(P.red), 8, 0.026, wc(P.white));
    // fuel dock pump: red column with a white cap and a hose bracket
    f.box(s, -0.34, Z, -0.18, 0.04, 0.085, 0.034, wc(P.red), { top: wc(P.white) });
    f.box(s, -0.34, Z + 0.05, -0.158, 0.026, 0.02, 0.006, wc(P.steelDark));
    f.box(m, 0.2, Z, -0.35, 0.006, 0.04, 0.006, P.steelDark);
    f.box(s, 0.12, Z, -0.52, 0.06, 0.04, 0.04, wc(rgb('#3b82c4')), { top: wc(P.white) });
  });

  // Gangway from the landing down to the floating pontoon (open water over the second cell)
  const pontTop = wy + 0.03;
  gangway(f, 0, 0.1, 0.5, Z, pontTop, 0.1, wc(P.wood), P.steelDark);

  // Floating spine pontoon + finger slips (grey floats, warm timber decking), sitting on the water surface
  const floatCol = wc(FLOAT_GREY), deck = wc(CIV.pontoon);
  const vS0 = 0.5, vS1 = 0.96;
  f.rbox(s, -0.03, vS0, 0.03, vS1, wy - 0.012, 0.042, floatCol, { top: deck });
  const fv = [0.6, 0.76, 0.92];
  for (const vf of fv) {
    f.rbox(s, 0.03, vf - 0.011, 0.2, vf + 0.011, wy - 0.012, 0.042, floatCol, { top: deck });
    f.rbox(s, -0.2, vf - 0.011, -0.03, vf + 0.011, wy - 0.012, 0.042, floatCol, { top: deck });
  }

  // Guide piles at the finger tips and the spine end, standing on the seabed
  for (const [u, v] of [[-0.225, 0.6], [0.225, 0.6], [-0.225, 0.92], [0.225, 0.92], [-0.06, 0.945], [0.06, 0.945]]) {
    timberPiling(f, u, v, pontTop + 0.1, site.botY, 0.014, wc(PILE_TIMBER));
  }

  // One to three moored craft in the slips between the fingers
  // (open water right beyond the sea end earns an extra craft; reads only the 1-tile ring the chunk signature covers)
  const openSea = lot.waterWorld[site.seawardWorld];
  const count = Math.min(3, 1 + Math.floor(lot.r(61) * 3) + (openSea ? 1 : 0));
  const kinds: SmallBoatKind[] = ['sail', 'runabout', 'cruiser'];
  const k0 = Math.floor(lot.r(62) * 3);
  const slots: Array<[number, number]> = [[-1, 0], [1, 1], [-1, 1], [1, 0]];
  const first = Math.floor(lot.r(63) * 4);
  for (let i = 0; i < count; i++) {
    const [side, gap] = slots[(first + i) % 4];
    const bv = (fv[gap] + fv[gap + 1]) / 2;
    const kind = kinds[(k0 + i) % 3];
    // boats fill their slips: long enough to read from the street, a stripe or sail in the seaside palette
    const len = kind === 'cruiser' ? 0.185 : kind === 'sail' ? 0.18 : 0.14;
    const dir: 1 | -1 = hash01(lot.tx + i, lot.ty, 77) < 0.5 ? 1 : -1;
    const beamW = kind === 'runabout' ? 0.062 : 0.08;
    const bu = side * (0.042 + len / 2);
    smallBoat(f, bu, bv, wy, len, beamW, dir, kind);
    const hue = SEASIDE_PALETTE[Math.floor(hash01(lot.tx + i * 5, lot.ty, 79) * SEASIDE_PALETTE.length)];
    if (kind === 'sail') sailRig(f, bu, bv, wy + 0.026, len, dir, hue);
    else f.box(s, bu - dir * len * 0.19, wy - 0.008, bv, len * 0.6, 0.008, beamW + 0.006, wc(hue));
    // a mooring line from the bow to the cleat on the nearer finger
    const cleatV = fv[gap + 1] - 0.011;
    detail(f, () => beam(f, m, [bu + dir * len * 0.38, wy + 0.026, bv + beamW * 0.3], [side * 0.19, pontTop + 0.006, cleatV], 0.004, wc(rgb('#e9dfc4'))));
  }

  detail(f, () => {
    // fenders along the spine, a dock box and mooring cleats on the finger tips
    for (const v of [0.54, 0.68, 0.84]) for (const sd of [-1, 1]) f.box(s, sd * 0.034, wy + 0.004, v, 0.008, 0.026, 0.02, wc(P.white));
    f.box(s, 0, pontTop, 0.97 - 0.035, 0.036, 0.024, 0.03, wc(rgb('#3b82c4')), { top: wc(P.white) });
    for (const vf of fv) for (const sd of [-1, 1]) f.box(m, sd * 0.19, pontTop, vf, 0.012, 0.008, 0.016, P.steelDark);
  });
  if (!boarded) {
    lampPost(f, 0, 0.7, pontTop, 0.09, on);
    lampPost(f, 0, 0.88, pontTop, 0.09, on);
  }
  // Harbour arch over the gangway: a neon "MARINA" board you can read from the water
  if (!boarded) harbourArch(f, 0.04, Z, on, wc);
  // Channel marker at the spine end
  f.box(m, 0, pontTop, 0.955, 0.01, 0.07, 0.01, P.steelDark);
  if (!boarded) f.box(on ? e : s, 0, pontTop + 0.07, 0.955, 0.022, 0.018, 0.022, on ? RED_LIGHT : rgb('#7d4b47'), on ? { e: 3.85 } : {});

  // Lines flaked down on the landing, a stack of crab pots and a chandlery crate.
  ropeCoil(f, -0.22, 0.02, Z);
  ropeCoil(f, 0.22, -0.3, Z);
  detail(f, () => {
    for (const [du, dy] of [[0, 0], [0.052, 0], [0.026, 0.036]]) {
      f.box(s, 0.16 + du, Z + dy, -0.14, 0.044, 0.034, 0.044, wc(P.woodLight), { top: wc(P.wood) });
    }
  });
}

/** A berth with no water under its seaward cell: dinghies on cradles on a gravel yard. */
function boatYard(lot: Lot, site: Site, wc: (c: RGB) => RGB): void {
  const { f } = site;
  const s = f.b.s;
  const g = site.gy[1];
  f.rbox(s, -0.4, 0.12, 0.4, 0.98, g, 0.01, wc(P.gravel), { top: wc(P.gravel) });
  const kinds: SmallBoatKind[] = ['sail', 'runabout', 'cruiser'];
  for (let i = 0; i < 2; i++) {
    const v = 0.34 + i * 0.4;
    for (const dv of [-0.04, 0.04]) f.box(s, 0, g + 0.01, v + dv * 0.5, 0.2, 0.026, 0.012, wc(DINGHY_CRADLE));
    smallBoat(f, 0, v, g + 0.05, 0.15, 0.06, i === 0 ? 1 : -1, kinds[(Math.floor(lot.r(64) * 3) + i) % 3]);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Yacht club                                                                                  */
/* ------------------------------------------------------------------------------------------ */
export function buildYachtClub(lot: Lot): void {
  // Lay the clubhouse along its long axis with the front (+v) toward the water, else toward the street
  const cands = lot.w >= lot.h ? [0, 2] : [3, 1];
  const worldIdx = (r: number): number => {
    const v = V_VEC[r];
    return v[1] > 0 ? 0 : v[0] > 0 ? 1 : v[1] < 0 ? 2 : 3;
  };
  const rot = cands.reduce((best, r) => ((lot.waterWorld[worldIdx(r)] ? 2 : 0) + (lot.f.rot === r ? 1 : 0) > (lot.waterWorld[worldIdx(best)] ? 2 : 0) + (lot.f.rot === best ? 1 : 0) ? r : best), cands[0]);
  const { f, hu, hv } = orientedFrame(lot, rot);
  const s = f.b.s, m = f.b.m, e = f.b.e;
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const on = lot.lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 131 + lot.ty * 17 + 23;

  // Forecourt behind the club, plank terrace in front, a strip of beach beyond it
  pad(f, -hu + 0.03, -hv + 0.03, hu - 0.03, 0.0, wc(P.paving), 0, 0.008);
  const wall = wc(CIV.clapboard), roof = wc(CIV.clubRoof);
  const u0 = -hu + 0.1, u1 = hu - 0.68, v0 = -hv + 0.08, v1 = -0.04;
  const top = windowedBlock(f, u0, v0, u1, v1, 0.008, 2, { wall, trim: wc(P.white), roof, bayW: 0.12, lit: lot.lit, boarded, parapet: false, clutter: false, bands: true }, seed);
  pitchedRoof(f, u0, v0, u1, v1, top, 0.1, roof, { kind: 'gable', overhang: 0.02, trim: wc(P.white), gableWall: wall, dormers: 1, lit: boarded ? 0 : lot.lit, seed });
  // Cupola on the ridge: verdigris cap, glazed sides, a brass vane and a steady lantern at night
  {
    const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, cy = top + 0.07, ch = 0.075, cw = 0.1;
    const copper = wc(rgb('#4f9d8c'));
    f.box(s, cu, cy, cv, cw, ch, cw, wall, { top: wall });
    f.box(s, cu, cy + ch - 0.008, cv, cw + 0.014, 0.008, cw + 0.014, wc(P.white));
    f.hip(s, cu, cy + ch, cv, cw + 0.02, cw + 0.02, 0.06, copper);
    const cwin = on ? GLOW_WINDOW : WIN_DAY;
    for (const sd of [-1, 1] as const) {
      faceAt(f, f.b.g, 'v', cv + sd * (cw / 2), sd, cu - 0.032, cu + 0.032, cy + 0.016, cy + 0.06, cwin, on ? 0.5 : 0, 0.002);
      faceAt(f, f.b.g, 'u', cu + sd * (cw / 2), sd, cv - 0.032, cv + 0.032, cy + 0.016, cy + 0.06, cwin, on ? 0.5 : 0, 0.002);
    }
    f.cyl(m, cu, cy + ch + 0.06, cv, 0.003, 0.05, P.steelDark, 4);
    f.box(m, cu, cy + ch + 0.09, cv, 0.05, 0.004, 0.004, wc(P.gold));
    if (!boarded) f.box(on ? e : s, cu, cy + ch + 0.062, cv, 0.016, 0.016, 0.016, on ? STRING_LIGHT : wc(rgb('#8c8776')), on ? { e: 2.6 } : {});
  }
  // terrace
  const tv1 = 0.24;
  f.rbox(s, u0, v1, u1, tv1, 0.008, 0.014, wc(PIER_SIDE), { top: wc(PIER_TOP) });
  f.rbox(m, u0, tv1 - 0.012, u1, tv1 - 0.002, 0.058, 0.012, wc(RAIL));
  detail(f, () => {
    for (let i = 0; i <= 8; i++) f.box(s, u0 + 0.01 + (i / 8) * (u1 - u0 - 0.02), 0.022, tv1 - 0.007, 0.012, 0.036, 0.012, wc(RAIL));
    for (let i = 1; i < 6; i++) f.flat(s, u0 + 0.002 + i * ((u1 - u0) / 6) - 0.002, v1, u0 + i * ((u1 - u0) / 6) + 0.002, tv1, 0.0236, wc(CEDAR_SEAM));
  });
  if (!boarded) {
    const span = u1 - u0;
    parasol(f, u0 + span * 0.2, 0.1, 0.03, wc(SEASIDE_PALETTE[0]));
    parasol(f, u0 + span * 0.5, 0.14, 0.03, wc(CIV.canvas));
    parasol(f, u0 + span * 0.8, 0.1, 0.03, wc(SEASIDE_PALETTE[3]));
    detail(f, () => {
      for (const k of [0.2, 0.5, 0.8]) {
        const tu = u0 + span * k;
        f.cyl(s, tu, 0.022, 0.1 + (k === 0.5 ? 0.04 : 0), 0.03, 0.026, wc(P.woodLight), 6, 0.03);
        for (const dv of [-0.052, 0.052]) f.box(s, tu, 0.022, 0.1 + (k === 0.5 ? 0.04 : 0) + dv, 0.026, 0.026, 0.02, wc(P.wood));
      }
    });
  }
  // Planters along the terrace rail and a kayak rack by the shed
  detail(f, () => {
    for (const k of [0.1, 0.35, 0.65, 0.92]) {
      f.box(s, u0 + (u1 - u0) * k, 0.022, tv1 - 0.04, 0.08, 0.028, 0.034, wc(rgb('#d6cbb4')));
      f.cyl(s, u0 + (u1 - u0) * k, 0.05, tv1 - 0.04, 0.026, 0.03, wc(rgb('#4f8a3c')), 6, 0.01);
    }
    for (const dv of [-0.07, 0.07]) f.box(s, hu - 0.24, 0.008, -hv + 0.2 + dv, 0.008, 0.036, 0.008, wc(P.timber));
    for (const [i, col] of [P.red, P.yellow, rgb('#2f7d7d')].entries()) f.box(s, hu - 0.24, 0.048 + (i % 2) * 0.014, -hv + 0.1 + i * 0.06, 0.034, 0.012, 0.15, wc(col));
  });

  // Boat shed beside the clubhouse, doors toward the water
  const sh0 = u1 + 0.06, sh1 = u1 + 0.34, sv0 = -hv + 0.08, sv1 = sv0 + 0.26;
  const shWall = wc(rgb('#b9573e'));
  const shTop = windowedBlock(f, sh0, sv0, sh1, sv1, 0.008, 1, { wall: shWall, trim: wc(P.white), roof: roof, lit: lot.lit, boarded, parapet: false, bayW: 0.1, entrance: false, clutter: false, blind: [0] }, seed + 1);
  pitchedRoof(f, sh0, sv0, sh1, sv1, shTop, 0.075, roof, { kind: 'gable', ridgeU: true, overhang: 0.016, trim: wc(P.white), gableWall: shWall });
  faceAt(f, s, 'v', sv1, 1, sh0 + 0.04, sh1 - 0.04, 0.008, 0.1, wc(DOOR), 0, 0.004);
  faceAt(f, s, 'v', sv1, 1, (sh0 + sh1) / 2 - 0.004, (sh0 + sh1) / 2 + 0.004, 0.008, 0.1, wc(P.white), 0, 0.006);
  // Signal mast with yard arm, flags and a masthead light; burgee on the terrace corner
  const mu = hu - 0.14, mv = -0.2;
  f.box(s, mu, 0.008, mv, 0.07, 0.03, 0.07, wc(P.concrete[2]));
  f.cyl(m, mu, 0.038, mv, 0.008, 0.46, P.white, 6, 0.005);
  f.box(m, mu, 0.34, mv, 0.17, 0.008, 0.008, P.white);
  detail(f, () => {
    for (const [i, col] of [P.red, P.yellow, rgb('#2f6fb3'), P.white].entries()) f.box(s, mu - 0.065 + i * 0.043, 0.3, mv, 0.03, 0.036, 0.004, wc(col));
    f.cyl(m, mu, 0.038, mv, 0.012, 0.012, P.steelDark, 6);
  });
  f.box(on ? e : s, mu, 0.5, mv, 0.02, 0.02, 0.02, on ? LAMP_WARM : rgb('#8c8776'), on ? { e: 2.75 } : {});
  if (!boarded) flagPole(f, u0 + 0.04, tv1 - 0.04, 0.022, 0.26, lot.civCol);

  // Dinghy park and slipway beside the club
  const du = sh0 + 0.02;
  pad(f, du, sv1 + 0.04, hu - 0.05, hv - 0.06, wc(CIV.concrete), 0, 0.011);
  const kinds: SmallBoatKind[] = ['sail', 'runabout'];
  for (let i = 0; i < 2; i++) {
    const bu = du + 0.16 + i * 0.22;
    const bv = sv1 + 0.18 + i * 0.16;
    detail(f, () => {
      for (const dd of [-0.03, 0.03]) f.box(f.b.s, bu + dd, 0.008, bv, 0.008, 0.02, 0.05, wc(DINGHY_CRADLE));
    });
    smallBoat(f, bu, bv, 0.036, 0.13, 0.05, i === 0 ? 1 : -1, kinds[i]);
  }
  lampPost(f, u0 + 0.05, tv1 - 0.03, 0.022, 0.12, on);
  lampPost(f, u1 - 0.05, tv1 - 0.03, 0.022, 0.12, on);

  // Summer beach in front of the terrace
  const zone: BeachZone = { u0: -hu + 0.1, u1: u1 + 0.05, v0: tv1 + 0.02, v1: hv - 0.04 };
  pad(f, zone.u0 - 0.04, zone.v0 - 0.01, zone.u1 + 0.01, hv - 0.02, wc(SAND), 0, 0.006);
  emitBeachLife(f, lot, countSandTiles(lot, 1), zone, 0.008);

  // Deck gear on the terrace corners and the dinghy park: coiled lines and a pair of dock bollards.
  ropeCoil(f, u1 - 0.05, tv1 - 0.06, 0.022);
  ropeCoil(f, du + 0.05, hv - 0.11, 0.011);
  detail(f, () => {
    for (const bu of [du + 0.02, hu - 0.09]) f.cyl(s, bu, 0.011, hv - 0.09, 0.012, 0.032, wc(P.steelDark), 6, 0.01, wc(P.steel));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Shore boardwalk                                                                             */
/* ------------------------------------------------------------------------------------------ */
const BOARDWALK_KINDS: ReadonlySet<string> = new Set(['shore_boardwalk', 'arcade_pier', 'marina_berth', 'yacht_club']);
const BW_TOP = 0.026;

/** Local direction (0=+v seaward, 1=+u, 2=-v, 3=-u) of the nearest water, searching 3 tiles; -1 when none. */
function nearestSea(lot: Lot): number {
  const dirs: Array<[number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  let best = -1, bestD = 99;
  for (let d = 0; d < 4; d++) {
    for (let k = 1; k <= 3; k++) {
      if (isWaterTile(lot.tiles[lot.ty + dirs[d][1] * k]?.[lot.tx + dirs[d][0] * k])) {
        if (k < bestD) {
          bestD = k;
          best = d;
        }
        break;
      }
    }
  }
  return best;
}

/** A small palm for the landward verge: a leaning trunk and a crown of drooping fronds (fine detail, near view only). */
function palm(f: Frame, u: number, v: number, y: number, phase: number, wc: (c: RGB) => RGB): void {
  detail(f, () => {
    const s = f.b.s;
    const trunk = wc(rgb('#8a6a48')), H = 0.15;
    f.cyl(s, u, y, v, 0.0145, H, trunk, 5, 0.009, wc(rgb('#6f5439')));
    const FR = [wc(rgb('#4f9a3d')), wc(rgb('#3f8a35')), wc(rgb('#5fa845'))];
    const hub: V3 = [u, y + H, v];
    for (let k = 0; k < 7; k++) {
      const a = (k / 7 + phase) * Math.PI * 2;
      const dx = Math.cos(a), dz = Math.sin(a);
      const mid: V3 = [u + dx * 0.05, y + H + 0.012, v + dz * 0.05];
      const end: V3 = [u + dx * 0.115, y + H - 0.028, v + dz * 0.115];
      const px = -dz * 0.024, pz = dx * 0.024;
      oquad(f, s, hub, [mid[0] + px, mid[1], mid[2] + pz], end, [mid[0] - px, mid[1], mid[2] - pz], [0, 1, 0], FR[k % 3]);
    }
    f.box(s, u + 0.01, y + H - 0.012, v + 0.008, 0.016, 0.016, 0.016, wc(rgb('#7a5a3a')));
  });
}

export function buildShoreBoardwalk(lot: Lot): void {
  const sea = nearestSea(lot);
  const { f, hu, hv } = orientedFrame(lot, sea >= 0 ? sea : lot.f.rot);
  const s = f.b.s, m = f.b.m;
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const on = lot.lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const rot = f.rot;
  // connected neighbours (world 0=+Z, 1=+X, 2=-Z, 3=-X) in local sides (0=+v, 1=+u, 2=-v, 3=-u)
  const near = (dx: number, dy: number): boolean => {
    const t = lot.tiles[lot.ty + dy]?.[lot.tx + dx];
    return !!t && (BOARDWALK_KINDS.has(t.structure) || (t.structure === 'park' && t.parkStyle === 'beach_boardwalk'));
  };
  const world = [near(0, 1), near(1, 0), near(0, -1), near(-1, 0)];
  const link = (local: number): boolean => world[(local + rot) % 4];

  const PW = 0.17; // half-width of the walk
  const wv = -0.1; // the walk sits a little landward of centre, leaving a sand apron toward the sea
  const wcol = wc(CEDAR), wside = wc(CEDAR_SIDE);
  // main run along the shore (continuous with neighbours), spurs toward linked seaward / landward pieces
  f.rbox(s, -hu, wv - PW, hu, wv + PW, 0.004, BW_TOP - 0.004, wside, { top: wcol });
  if (link(0)) f.rbox(s, -0.15, wv + PW, 0.15, hv, 0.004, BW_TOP - 0.004, wside, { top: wcol });
  if (link(2)) f.rbox(s, -0.15, -hv, 0.15, wv - PW, 0.004, BW_TOP - 0.004, wside, { top: wcol });
  // sand apron toward the sea, and a landward verge
  const sandHi = hv - 0.03;
  if (sea >= 0) f.rbox(s, -hu + 0.01, wv + PW + 0.01, hu - 0.01, sandHi, 0, 0.006, wc(shade(SAND, 0.9)), { top: wc(SAND) });
  detail(f, () => {
    // plank seams across the walk and cleats where boards meet
    for (let i = 1; i < 10; i++) {
      const u = -hu + (i / 10) * (2 * hu);
      f.flat(s, u - 0.002, wv - PW, u + 0.002, wv + PW, BW_TOP + 0.0016, wc(CEDAR_SEAM));
    }
    f.flat(s, -hu, wv - 0.0025, hu, wv + 0.0025, BW_TOP + 0.0016, wc(CEDAR_SEAM));
    // low piles under the planks
    for (const sd of [-1, 1]) for (let i = 0; i < 4; i++) f.box(s, -0.42 + i * 0.28, 0, wv + sd * (PW - 0.02), 0.024, 0.014, 0.024, wc(CEDAR_SIDE));
  });
  // rope-and-post rail along the sea edge of the walk (a gap where a spur leaves toward a linked pier or berth)
  const railV = wv + PW - 0.012;
  const ropeCol = wc(rgb('#d8c9a6'));
  const posts = link(0) ? [-0.42, -0.2, 0.2, 0.42] : [-0.42, -0.14, 0.14, 0.42];
  for (const u of posts) f.box(s, u, BW_TOP, railV, 0.016, 0.06, 0.016, wc(RAIL));
  const rope = (ua: number, ub: number): void => {
    const segs = 3;
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs, t1 = (i + 1) / segs;
      const y0 = BW_TOP + 0.05 - Math.sin(t0 * Math.PI) * 0.014, y1 = BW_TOP + 0.05 - Math.sin(t1 * Math.PI) * 0.014;
      beam(f, m, [ua + (ub - ua) * t0, y0, railV], [ua + (ub - ua) * t1, y1, railV], 0.006, ropeCol, 0, [0, 0, 1]);
    }
  };
  // the sagging rope and the post caps are fine detail; the far view keeps the bare posts
  detail(f, () => {
    for (const u of posts) f.box(m, u, BW_TOP + 0.06, railV, 0.022, 0.008, 0.022, wc(P.steelDark));
    for (let i = 0; i + 1 < posts.length; i++) if (!(link(0) && i === 1)) rope(posts[i], posts[i + 1]);
    rope(-hu, posts[0]);
    rope(posts[posts.length - 1], hu);
  });
  // bollard lamps and street furniture on the landward edge
  for (const u of [-0.44, 0.44]) {
    f.box(s, u, BW_TOP, wv - PW + 0.02, 0.026, 0.02, 0.026, wc(P.steelDark));
    lampPost(f, u, wv - PW + 0.02, BW_TOP, 0.11, on);
  }
  if (!boarded) {
    bench(f, 0.24, wv - PW + 0.03, true, BW_TOP);
    detail(f, () => {
      f.cyl(s, 0.36, BW_TOP, wv - PW + 0.03, 0.018, 0.04, wc(P.steelDark), 6, 0.02, wc(P.steel));
      for (const u of [0.18, 0.4]) {
        f.box(s, u, 0, -0.43, 0.09, 0.03, 0.05, wc(rgb('#d6cbb4')));
        f.cyl(s, u - 0.016, 0.03, -0.43, 0.022, 0.034, wc(rgb('#4f8a3c')), 6, 0.012);
        f.cyl(s, u + 0.018, 0.03, -0.43, 0.018, 0.028, wc(rgb('#5a9a44')), 6, 0.01);
      }
    });
  }
  // snack kiosk on the landward verge: cream body, striped awning, a lit serving window. Along a run of boardwalk
  // only about two tiles in three get one, each in its own seaside colours; the others get a palm and a planter.
  const kioskRoofs: readonly RGB[] = [CIV.clubRoof, SEASIDE_PALETTE[1], SEASIDE_PALETTE[0], SEASIDE_PALETTE[3]];
  const kioskHere = lot.r(33) >= 0.32;
  const awningCol = SEASIDE_PALETTE[Math.floor(lot.r(32) * SEASIDE_PALETTE.length)];
  if (!link(2) && kioskHere) {
    const k0 = -0.34, k1 = -0.04, kv0 = -0.485, kv1 = -0.35, kc = (k0 + k1) / 2;
    f.box(s, kc, 0, (kv0 + kv1) / 2, k1 - k0, 0.1, kv1 - kv0, wc(rgb('#f4ead2')));
    f.gable(s, kc, 0.1, (kv0 + kv1) / 2, k1 - k0 + 0.03, kv1 - kv0 + 0.03, 0.04, wc(kioskRoofs[Math.floor(lot.r(31) * kioskRoofs.length)]), true, 0.01);
    f.box(s, kc, 0.05, kv1 + 0.012, k1 - k0 - 0.02, 0.012, 0.024, wc(CEDAR));
    faceAt(f, f.b.g, 'v', kv1, 1, k0 + 0.04, k1 - 0.04, 0.062, 0.094, on ? GLOW_WINDOW : WIN_DAY, on ? 1 : 0, 0.003);
    f.box(s, kc, 0.1, kv1 + 0.032, k1 - k0, 0.008, 0.06, wc(P.white));
    detail(f, () => {
      for (let i = 0; i < 6; i += 2) f.box(s, k0 + 0.025 + i * 0.05, 0.1, kv1 + 0.033, 0.05, 0.009, 0.064, wc(awningCol));
    });
    for (const u of [k0 + 0.005, k1 - 0.005]) f.box(s, u, 0, kv1 + 0.058, 0.008, 0.1, 0.008, wc(P.white));
  }
  if (!boarded && (!link(2) && (!kioskHere || lot.r(34) < 0.4))) palm(f, kioskHere ? -0.44 : -0.2, -0.43, 0.0, lot.r(35), wc);
  // end posts where the walk stops short of a neighbour
  for (const [side, local] of [[-1, 3], [1, 1]] as const) {
    if (link(local)) continue;
    detail(f, () => {
      f.box(s, side * (hu - 0.035), BW_TOP, wv, 0.02, 0.07, 0.02, wc(CEDAR_SIDE));
      f.box(s, side * (hu - 0.035), BW_TOP + 0.07, wv, 0.03, 0.008, 0.03, wc(CEDAR));
    });
  }

  // Summer beach life on the sand apron
  if (sea >= 0) {
    const zone: BeachZone = link(0)
      ? { u0: 0.2, u1: hu - 0.04, v0: wv + PW + 0.03, v1: sandHi - 0.01 }
      : { u0: -hu + 0.04, u1: hu - 0.04, v0: wv + PW + 0.03, v1: sandHi - 0.01 };
    emitBeachLife(f, lot, countSandTiles(lot, 1), zone, 0.006);
  }
}

export const WATERFRONT_BUILDERS: Record<WaterfrontStructureType, (lot: Lot) => void> = {
  shore_boardwalk: buildShoreBoardwalk,
  arcade_pier: buildArcadePier,
  marina_berth: buildMarinaBerth,
  yacht_club: buildYachtClub,
};
