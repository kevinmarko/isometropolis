/**
 * AD5 round 6 (docs/features/building-variety.md): utility designs. Lives in its own file so industrial.ts keeps its
 * base substation and aqueduct; registry.ts picks a design per lot with a stable hash and keeps the base design part
 * of the time.
 *
 *  substation → brick substation (era 3–4): tall Edwardian brick hall with stone dressings, louvred doors, a name
 *               panel and a gated transformer yard
 *             → transmission switching yard (era 4–5): lattice pylon with cross-arms, rows of breakers under a
 *               gantry, big transformers split by a blast wall, a small control block
 *             → GIS hall (era 5): a clad hall for gas-insulated switchgear with a louvre band, transformers in
 *               three-sided blast-wall bays, a palisade fence and a planted verge
 *  aqueduct   → waterworks pumping station (a lone aqueduct tile, era 3+): Victorian brick engine house with tall
 *               windows and an Italianate standpipe tower over a settling basin; from era 4 a rendered pump house
 *               with blue pipework, a surge tank and a grassed covered reservoir
 *
 * Merged vertex-coloured geometry only; fine props go through detail(); nothing is emissive when lot.lit is 0 or the
 * lot is abandoned / damaged; each design keeps a lamp with e >= 0.9 outside detail() so it reads at far zoom.
 */
import type { GeoBatch } from '../geoKit.ts';
import { tileCornerHeights } from '../coords3d.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
  cornice,
  detail,
  fence,
  hvac,
  keepColours,
  pad,
  pick,
  pitchedRoof,
  plinth,
  rgb,
  shade,
  tintCol,
  weatherCol,
  windowRows,
} from './kit.ts';
import { propVent, wallDoor, wallDownpipe, wallRef, wallVent } from './industrial.ts';

interface Ctx {
  f: Frame;
  s: GeoBatch;
  m: GeoBatch;
  boarded: boolean;
  /** 0 when the lot is dark, abandoned or damaged. */
  lit: number;
  wc: (c: RGB) => RGB;
  seed: number;
}

function ctx(lot: Lot, k: number): Ctx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  return {
    f: lot.f,
    s: lot.f.b.s,
    m: lot.f.b.m,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    seed: lot.tx * k + lot.ty * 23,
  };
}

const Y0 = 0.008;
const LAMP = rgb('#ffe9b8');
const BEACON = rgb('#ff5a4a');
type V3 = [number, number, number];

/** Wall / pole lamp that stays on steadily at night (e = 2.78, or pure-red 3.85 for red beacons); outside detail(). */
function lamp(f: Frame, u: number, v: number, y: number, lit: number, col: RGB = LAMP): void {
  if (lit > 0) f.box(f.b.e, u, y, v, 0.016, 0.012, 0.016, col, { e: col === BEACON ? 3.85 : 2.78 });
}

/**
 * Square-section beam between two local points (a lattice member, a tilted leg). The four sides wind
 * counter-clockwise about the beam axis so every face points outward.
 */
export function strut(f: Frame, bat: GeoBatch, a: V3, b: V3, w: number, col: RGB): void {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const L = Math.hypot(d[0], d[1], d[2]);
  if (L < 1e-6) return;
  d[0] /= L; d[1] /= L; d[2] /= L;
  const up: V3 = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  // p1 = d x up, p2 = p1 x d (both unit, perpendicular to d)
  let p1: V3 = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]];
  const l1 = Math.hypot(p1[0], p1[1], p1[2]);
  p1 = [p1[0] / l1, p1[1] / l1, p1[2] / l1];
  const p2: V3 = [p1[1] * d[2] - p1[2] * d[1], p1[2] * d[0] - p1[0] * d[2], p1[0] * d[1] - p1[1] * d[0]];
  const c: V3[] = [p1, p2, [-p1[0], -p1[1], -p1[2]], [-p2[0], -p2[1], -p2[2]]];
  const at = (o: V3, k: V3): V3 => [o[0] + k[0] * w, o[1] + k[1] * w, o[2] + k[2] * w];
  for (let i = 0; i < 4; i++) {
    const k0 = c[i], k1 = c[(i + 1) % 4];
    f.quad(bat, at(a, k0), at(b, k0), at(b, k1), at(a, k1), i % 2 ? shade(col, 0.88) : col);
  }
}

/** Transformer: oil tank on a concrete plinth, radiator banks, conservator drum and bushings (fine parts near-only). */
function transformer(f: Frame, u: number, v: number, y: number, k: number, wc: (c: RGB) => RGB): number {
  const s = f.b.s, m = f.b.m;
  f.box(s, u, y, v, 0.16 * k, 0.014, 0.13 * k, wc(P.concrete[1]));
  const ty = y + 0.014, th = 0.1 * k;
  f.box(m, u, ty, v, 0.11 * k, th, 0.09 * k, wc(rgb('#5f6f63')));
  f.box(m, u - 0.068 * k, ty + 0.008, v, 0.022 * k, th * 0.85, 0.075 * k, wc(shade(rgb('#5f6f63'), 0.9)));
  f.box(m, u + 0.068 * k, ty + 0.008, v, 0.022 * k, th * 0.85, 0.075 * k, wc(shade(rgb('#5f6f63'), 0.9)));
  detail(f, () => {
    f.hcylU(m, u - 0.04 * k, u + 0.04 * k, v - 0.03 * k, ty + th + 0.022, 0.014 * k, wc(P.hvac), 8, true);
    for (const iu of [-0.03, 0, 0.03]) {
      f.cyl(s, u + iu * k, ty + th, v + 0.022 * k, 0.008 * k, 0.05 * k, wc(P.terracottaDark), 6, 0.006 * k);
    }
  });
  return ty + th;
}

/* ------------------------------------------------------------------------------------------ */
/* Brick substation (era 3–4)                                                                  */
/* ------------------------------------------------------------------------------------------ */
const SUB_BRICK: RGB[] = ['#9a4a38', '#a85a40', '#8e4434', '#b06848', '#7f3f32'].map(rgb);
const DOOR_GREEN = rgb('#2f4a3a');

/**
 * Edwardian brick substation: a tall single-volume brick hall on a stone plinth, tall windows with stone lintels, a
 * string course and cornice, a stone name panel over louvred double doors, a low hipped slate roof, and a railed
 * transformer yard to one side.
 */
export const buildBrickSubstation = keepColours(function buildBrickSubstation(lot: Lot): void {
  const { f, s, m, lit, wc, seed } = ctx(lot, 41);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a89c84')), 0, Y0);

  const yardW = Math.min(0.3, hu * 0.6);
  const u0 = -hu + 0.07, u1 = hu - 0.07 - yardW, v0 = -hv + 0.1, v1 = hv - 0.1;
  const brick = wc(tintCol(lot, pick(SUB_BRICK, r(801)), 802, 0.8));
  const stone = wc(P.limestone[2]);
  const H = 0.21 + (lot.level >= 3 ? 0.04 : 0);
  const base = plinth(f, u0, v0, u1, v1, Y0, 0.026, shade(stone, 0.9), 0.005);
  f.rbox(s, u0, v0, u1, v1, base, H, brick, { top: shade(brick, 0.7) });
  // string course a little above the door head, proud of the window plane
  const bandY = base + H * 0.7;
  f.rbox(s, u0 - 0.005, v0 - 0.005, u1 + 0.005, v1 + 0.005, bandY, 0.008, stone);
  // tall windows on the sides and back; the front keeps the doors, panel and two windows
  const winH = H * 0.5;
  for (const d of [1, 2, 3]) {
    const width = d === 2 ? u1 - u0 : v1 - v0;
    windowRows(f, u0, v0, u1, v1, d, [base + 0.03], seed + d, { bays: Math.max(2, Math.round(width / 0.1)), wFrac: 0.42, winH, lit: lit * 0.4, lintel: stone, noFloors: true });
  }
  const um = (u0 + u1) / 2;
  const dw = Math.min(0.06, (u1 - u0) * 0.2);
  // louvred double doors in a stone surround
  f.face(s, um, v1, 0, 1, -dw - 0.012, dw + 0.012, base, base + H * 0.6, stone, 0, 0.003);
  f.face(s, um, v1, 0, 1, -dw, dw, base, base + H * 0.55, wc(DOOR_GREEN), 0, 0.006);
  detail(f, () => {
    for (let k = 1; k < 8; k++) f.face(s, um, v1, 0, 1, -dw + 0.004, dw - 0.004, base + (k * H * 0.55) / 8 - 0.002, base + (k * H * 0.55) / 8 + 0.002, shade(DOOR_GREEN, 0.7), 0, 0.009);
    f.face(s, um, v1, 0, 1, -0.0015, 0.0015, base, base + H * 0.55, shade(DOOR_GREEN, 0.6), 0, 0.01);
  });
  // name panel above the band: stone tablet, darker lettering strip
  const py0 = bandY + 0.018, py1 = Math.min(base + H - 0.012, py0 + 0.034);
  f.face(s, um, v1, 0, 1, -dw - 0.02, dw + 0.02, py0, py1, stone, 0, 0.003);
  detail(f, () => f.face(s, um, v1, 0, 1, -dw, dw, py0 + 0.012, py1 - 0.012, shade(brick, 0.55), 0, 0.006));
  // front windows either side of the doors (smoked dark glass by day, warm glow at night)
  if (u1 - u0 > 0.3) {
    for (const side of [-1, 1]) {
      const wu = um + side * (dw + 0.012 + ((u1 - u0) / 2 - dw - 0.012) / 2);
      f.face(lit > 0 ? f.b.g : s, wu, v1, 0, 1, -0.022, 0.022, base + 0.03, base + 0.03 + winH, wc(rgb('#3c4855')), lit > 0 ? 2.68 : 0, 0.004);
      detail(f, () => f.face(s, wu, v1, 0, 1, -0.028, 0.028, base + 0.03 + winH, base + 0.03 + winH + 0.01, stone, 0, 0.007));
    }
  }
  lamp(f, um, v1 + 0.01, base + H * 0.62, lit);
  const topY = cornice(f, u0, v0, u1, v1, base + H, stone, 0.012, 0.018);
  const sRoofH = Math.min(0.05, (v1 - v0) * 0.12);
  pitchedRoof(f, u0, v0, u1, v1, topY, sRoofH, wc(P.slate), { kind: 'hip', overhang: 0.014, trim: stone });
  detail(f, () => {
    // ridge cooling lantern along roof crown
    if (u1 - u0 > 0.28) {
      f.rbox(s, u0 + 0.09, (v0 + v1) * 0.5 - 0.016, u1 - 0.09, (v0 + v1) * 0.5 + 0.016, topY + sRoofH - 0.004, 0.02, wc(P.steelDark));
    }
  });

  // transformer yard behind iron railings, cable trench to the hall
  const yu0 = u1 + 0.05, yu1 = hu - 0.05, yv0 = v0, yv1 = v1;
  if (yu1 - yu0 > 0.12) {
    f.rbox(s, yu0 + 0.005, yv0 + 0.005, yu1 - 0.005, yv1 - 0.005, Y0, 0.004, wc(P.gravel)); // inset: clear of the railing panels
    fence(f, yu0, yv0, yu1, yv1, 0.05, wc(P.steelDark), 0, Y0);
    const k = Math.min(1, (yu1 - yu0) / 0.22);
    const n = yv1 - yv0 > 0.5 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const tv = yv0 + ((i + 0.5) * (yv1 - yv0)) / n;
      transformer(f, (yu0 + yu1) / 2, tv, Y0 + 0.004, k * 0.9, wc);
    }
    detail(f, () => f.rbox(m, u1 + 0.004, -0.008, yu0 + 0.02, 0.008, Y0 + 0.004, 0.006, P.steelDark));
  }
});

/* ------------------------------------------------------------------------------------------ */
/* Transmission switching yard (era 4–5)                                                       */
/* ------------------------------------------------------------------------------------------ */
/**
 * Lattice transmission pylon on four splayed legs: tilted corner members, cross-bracing on each face (near-only),
 * two or three cross-arms with insulator strings and an aviation lamp on the peak.
 */
function pylon(f: Frame, u: number, v: number, y: number, H: number, lit: number, col: RGB): void {
  const m = f.b.m;
  const bw = Math.min(0.075, H * 0.14), tw = bw * 0.28;
  const yW = y + H * 0.82;
  const legs: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const [su, sv] of legs) strut(f, m, [u + su * bw, y, v + sv * bw], [u + su * tw, yW, v + sv * tw], 0.006, col);
  // peak
  for (const [su, sv] of legs) strut(f, m, [u + su * tw, yW, v + sv * tw], [u, y + H, v], 0.004, col);
  // horizontal rings at the waist levels (core: they carry the silhouette at far zoom)
  const levels = [0.3, 0.55, 0.82];
  const wAt = (t: number): number => bw + (tw - bw) * (t / 0.82);
  for (const t of levels) {
    const w = wAt(t), yy = y + H * t;
    f.rbox(m, u - w, v - w - 0.003, u + w, v - w + 0.003, yy, 0.006, col);
    f.rbox(m, u - w, v + w - 0.003, u + w, v + w + 0.003, yy, 0.006, col);
  }
  // X-bracing on two faces between the rings (near-only)
  detail(f, () => {
    let prevT = 0;
    for (const t of levels) {
      const w0 = wAt(prevT), w1 = wAt(t), y0 = y + H * prevT, y1 = y + H * t;
      for (const sv of [-1, 1]) {
        strut(f, m, [u - w0, y0, v + sv * w0], [u + w1, y1, v + sv * w1], 0.0025, shade(col, 0.9));
        strut(f, m, [u + w0, y0, v + sv * w0], [u - w1, y1, v + sv * w1], 0.0025, shade(col, 0.9));
      }
      prevT = t;
    }
  });
  // cross-arms with insulator strings
  const arms = H > 0.45 ? [0.62, 0.76, 0.9] : [0.66, 0.86];
  for (const t of arms) {
    const yy = y + H * t;
    const span = 0.06 + (t < 0.8 ? 0.06 : 0.04);
    f.rbox(m, u - span, v - 0.006, u + span, v + 0.006, yy, 0.01, col);
    detail(f, () => {
      for (const su of [-1, 1]) f.cyl(f.b.s, u + su * (span - 0.008), yy - 0.032, v, 0.0045, 0.032, rgb('#c9c3b5'), 4, 0.0045);
    });
  }
  lamp(f, u, v, y + H, lit, BEACON);
}

/**
 * Transmission switching yard: a lattice pylon at the back bringing the line in, rows of circuit breakers on concrete
 * plinths under a steel gantry, two big transformers split by a concrete blast wall, a small control block and a
 * palisade fence round the gravel.
 */
export const buildTransmissionYard = keepColours(function buildTransmissionYard(lot: Lot): void {
  const { f, s, m, lit, wc, seed } = ctx(lot, 43);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, Y0);
  pad(f, -hu + 0.05, -hv + 0.05, hu - 0.05, hv - 0.05, wc(rgb('#a69c8b')), Y0, 0.004);
  const g = Y0 + 0.004;
  fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.05, wc(P.steelDark), 0.16, Y0);
  const steel = wc(P.steel);

  // pylon at the back
  const H = Math.min(0.75, 0.5 + 0.1 * (lot.w * lot.h - 1));
  pylon(f, -hu * 0.35, -hv + 0.14, g, H, lit, steel);

  // breaker bays: plinth + three porcelain columns each, under a gantry with busbars
  const bv = -hv + 0.34;
  const nBay = Math.max(2, Math.min(5, Math.round((hu * 2 - 0.2) / 0.18)));
  const bu0 = -hu + 0.12, bu1 = hu - 0.12;
  for (let i = 0; i < nBay; i++) {
    const bu = nBay === 1 ? 0 : bu0 + (i * (bu1 - bu0)) / (nBay - 1);
    f.box(s, bu, g, bv, 0.08, 0.012, 0.05, wc(P.concrete[1]));
    for (const du of [-0.024, 0, 0.024]) f.cyl(s, bu + du, g + 0.012, bv, 0.008, 0.08, wc(P.terracottaDark), 6, 0.006);
    detail(f, () => {
      for (const du of [-0.024, 0, 0.024]) f.box(m, bu + du, g + 0.092, bv, 0.014, 0.014, 0.014, P.steel);
    });
  }
  const gy = g + 0.18;
  for (const gu of [bu0 - 0.04, bu1 + 0.04]) f.box(m, gu, g, bv, 0.016, gy - g, 0.016, steel);
  f.rbox(m, bu0 - 0.048, bv - 0.008, bu1 + 0.048, bv + 0.008, gy, 0.014, steel);
  detail(f, () => {
    for (const dv of [-0.02, 0.02]) f.hcylU(m, bu0 - 0.04, bu1 + 0.04, bv + dv, gy - 0.016, 0.004, P.steel, 4, false);
  });

  // two transformers split by a blast wall, in front of the breakers
  const tv = Math.min(hv - 0.26, bv + 0.24);
  const tk = Math.min(1.2, 0.85 + 0.2 * (lot.w - 1));
  transformer(f, -0.13 * tk - 0.02, tv, g, tk, wc);
  transformer(f, 0.13 * tk + 0.02, tv, g, tk, wc);
  f.rbox(s, -0.008, tv - 0.08 * tk, 0.008, tv + 0.08 * tk, g, 0.15, wc(P.concrete[0]), { top: wc(P.concrete[2]) });

  // control block by the gate
  const cu0 = hu - 0.24, cu1 = hu - 0.07, cv1 = hv - 0.07, cv0 = cv1 - 0.11;
  const wall = wc(r(811) < 0.5 ? P.modern[1] : P.concrete[1]);
  f.rbox(s, cu0, cv0, cu1, cv1, g, FLOOR_H * 0.9, wall, { top: wc(P.flatRoof[0]) });
  windowRows(f, cu0, cv0, cu1, cv1, 0, [g + 0.03], seed, { bays: 2, wFrac: 0.6, winH: FLOOR_H * 0.4, lit, office: true, noFloors: true, dress: 'none' });
  // oversailing roof slab carrying two cooling units and a radio aerial
  const roofY = g + FLOOR_H * 0.9;
  f.rbox(s, cu0 - 0.01, cv0 - 0.01, cu1 + 0.01, cv1 + 0.01, roofY, 0.012, shade(wall, 0.84), { top: wc(P.flatRoof[0]) });
  for (const du of [-0.035, 0.035]) hvac(f, (cu0 + cu1) / 2 + du, (cv0 + cv1) / 2, roofY + 0.012, 0.045, 0.04, 0.02);
  detail(f, () => {
    f.box(m, cu1 - 0.012, roofY + 0.012, cv0 + 0.012, 0.005, 0.08, 0.005, P.steelDark);
    f.box(m, cu1 - 0.012, roofY + 0.078, cv0 + 0.012, 0.03, 0.004, 0.004, P.steelDark);
  });
  lamp(f, cu0 - 0.01, cv1 - 0.02, g + FLOOR_H * 0.75, lit);
  // 3-phase overhead line drops from pylon arms to gantry + lightning finial spires & control block door
  detail(f, () => {
    for (const [du, frac] of [[-0.08, 0.76], [0, 0.62], [0.08, 0.62]] as const) {
      const a: V3 = [-hu * 0.35 + du, g + H * frac - 0.03, -hv + 0.14];
      const b: V3 = [Math.max(bu0 - 0.04, Math.min(bu1 + 0.04, -hu * 0.35 + du * 1.4)), gy + 0.006, bv];
      strut(f, m, a, b, 0.0018, P.steelDark);
    }
    for (const gu of [bu0 - 0.04, bu1 + 0.04]) f.cyl(m, gu, gy + 0.014, bv, 0.003, 0.06, P.steel, 4, 0.001);
    f.face(s, cu0, (cv0 + cv1) * 0.5, -1, 0, -0.016, 0.016, g, g + FLOOR_H * 0.66, wc(P.door), 0, 0.003);
  });
});

/* ------------------------------------------------------------------------------------------ */
/* GIS hall (era 5)                                                                            */
/* ------------------------------------------------------------------------------------------ */
const CLAD: RGB[] = ['#c9cdcf', '#b9c2bd', '#d3d0c8', '#aeb8bc'].map(rgb);

/**
 * Modern gas-insulated substation: a long clad hall (vertical ribs near-only) with a dark louvre band under the
 * parapet and a lit control end, transformers in three-sided concrete blast-wall bays behind, a palisade fence and a
 * planted verge on the street side.
 */
export const buildGisHall = keepColours(function buildGisHall(lot: Lot): void {
  const { f, s, m, lit, wc, seed } = ctx(lot, 47);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt), 0, Y0);
  // planted verge split cleanly around the central vehicle gate so asphalt connects to the street
  const gateHalf = 0.075;
  if (hu - 0.03 > gateHalf + 0.04) {
    f.rbox(s, -hu + 0.03, hv - 0.09, -gateHalf, hv - 0.03, Y0, 0.006, wc(P.lawn));
    f.rbox(s, gateHalf, hv - 0.09, hu - 0.03, hv - 0.03, Y0, 0.006, wc(P.lawn));
  }
  fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.1, 0.055, wc(rgb('#3e5a4a')), 0.14, Y0);

  const clad = wc(tintCol(lot, pick(CLAD, r(821)), 822, 0.5));
  const u0 = -hu + 0.07, u1 = hu - 0.07, v1 = hv - 0.15, v0 = v1 - Math.min(0.24, hv * 0.55);
  const H = 0.17;
  f.rbox(s, u0, v0, u1, v1, Y0, H, clad, { top: wc(P.flatRoof[1]) });
  // louvre band under the parapet on the long faces
  for (const d of [0, 2]) {
    const cv = d === 0 ? v1 : v0;
    f.face(s, 0, cv, 0, d === 0 ? 1 : -1, u0 + 0.03, u1 - 0.03, Y0 + H - 0.05, Y0 + H - 0.025, wc(rgb('#3a4048')), 0, 0.003);
  }
  f.rbox(s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + H, 0.014, shade(clad, 0.86));
  detail(f, () => {
    const n = Math.max(4, Math.round((u1 - u0) / 0.05));
    for (let i = 1; i < n; i++) {
      const cu = u0 + (i * (u1 - u0)) / n;
      f.face(s, cu, v1, 0, 1, -0.003, 0.003, Y0, Y0 + H - 0.055, shade(clad, 0.88), 0, 0.006);
    }
    hvac(f, u0 + 0.08, (v0 + v1) / 2, Y0 + H + 0.014, 0.06, 0.05, 0.022);
    // rooftop walkway strip, secondary AHU, entrance rain canopy & security bollards
    f.rbox(s, u0 + 0.14, (v0 + v1) * 0.5 - 0.014, u1 - 0.08, (v0 + v1) * 0.5 + 0.014, Y0 + H + 0.014, 0.004, wc(P.concrete[2]));
    f.rbox(m, u0 + 0.02, v1, u0 + 0.1, v1 + 0.028, Y0 + 0.106, 0.007, P.steelDark);
    for (const bu of [u0 + 0.024, u0 + 0.096]) f.cyl(m, bu, Y0, v1 + 0.032, 0.005, 0.026, wc(P.yellow), 5);
    // end and back walls: louvres, a fire door, downpipes and a row of roof vents
    const trim = shade(clad, 0.8), iron = wc(P.steelDark);
    for (const d of [1, 3]) {
      const end = wallRef(u0, v0, u1, v1, d);
      if (d === 3) wallDoor(f, end, 0, Y0, 0.086, wc(P.door), trim, iron);
      else wallVent(f, end, 0, Y0 + 0.04, 0.07, 0.04, trim);
      for (const t of [-end.w / 2 + 0.012, end.w / 2 - 0.012]) wallDownpipe(f, end, t, Y0, Y0 + H, iron);
    }
    const back = wallRef(u0, v0, u1, v1, 2);
    for (const t of [-back.w * 0.3, 0, back.w * 0.3]) wallVent(f, back, t, Y0 + 0.055, 0.06, 0.036, trim);
    for (let k = 1; k <= 3; k++) propVent(f, u0 + (k * (u1 - u0)) / 4, v0 + 0.035, Y0 + H + 0.014, wc(P.steel));
  });
  // control end: glazed office strip and a door with a lamp
  const ce = u1 - Math.min(0.18, (u1 - u0) * 0.3);
  windowRows(f, ce, v0, u1, v1, 0, [Y0 + 0.03], seed, { bays: 2, wFrac: 0.8, winH: FLOOR_H * 0.5, lit, office: true, noFloors: true });
  f.face(s, u0 + 0.06, v1, 0, 1, -0.03, 0.03, Y0, Y0 + 0.1, wc(shade(clad, 0.55)), 0, 0.006);
  lamp(f, u0 + 0.06, v1 + 0.01, Y0 + 0.115, lit);

  // transformer bays behind the hall
  const tv = (-hv + 0.05 + v0) / 2;
  const depth = v0 - (-hv + 0.05);
  if (depth > 0.16) {
    const nT = Math.max(1, Math.min(3, Math.floor((u1 - u0) / 0.3)));
    const bayW = (u1 - u0) / nT;
    const k = Math.min(1, depth / 0.2, bayW / 0.24);
    const wallCol = wc(P.concrete[0]);
    for (let i = 0; i < nT; i++) {
      const cu = u0 + (i + 0.5) * bayW;
      transformer(f, cu, tv, Y0, k, wc);
      // three-sided blast walls: two side walls and a back wall (open to the hall)
      const hw = bayW / 2 - 0.012;
      const bv0 = tv - 0.085 * k - 0.02;
      f.rbox(s, cu - hw, bv0, cu - hw + 0.012, v0 - 0.03, Y0, 0.14, wallCol, { top: shade(wallCol, 1.05) });
      if (i === nT - 1) f.rbox(s, cu + hw - 0.012, bv0, cu + hw, v0 - 0.03, Y0, 0.14, wallCol, { top: shade(wallCol, 1.05) });
      f.rbox(s, cu - hw + 0.012, bv0, cu + hw - (i === nT - 1 ? 0.012 : 0), bv0 + 0.012, Y0, 0.14, wallCol, { top: shade(wallCol, 1.05) });
      detail(f, () => f.rbox(m, cu - 0.01, tv + 0.04 * k, cu + 0.01, v0 - 0.002, Y0 + 0.13, 0.012, P.steelDark));
    }
  }
  // a couple of street trees in the verge
  f.tree(-hu + 0.12, hv - 0.06, 0.28, r(823), false, Y0);
  if (hu > 0.6) f.tree(hu - 0.12, hv - 0.06, 0.28, r(824), false, Y0);
});

/* ------------------------------------------------------------------------------------------ */
/* Waterworks pumping station (lone aqueduct, era 3+)                                          */
/* ------------------------------------------------------------------------------------------ */
/** True when the aqueduct tile joins nothing (the base design would draw a lone water tower there). */
export function isLoneAqueduct(lot: Lot): boolean {
  if (lot.w * lot.h !== 1 || lot.t.elevation <= 0) return false;
  for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
    const nt = lot.tiles[lot.ty + dy]?.[lot.tx + dx];
    if (!nt) continue;
    if (nt.structure === 'aqueduct' || nt.structure === 'canal' || nt.structure === 'bridge' || nt.structure === 'rail_bridge' || nt.waterPipe) return false;
  }
  if (lot.mesh) {
    const c = tileCornerHeights(lot.mesh, lot.tiles, lot.tx, lot.ty);
    // steep tiles keep the base design (it already stands on piers)
    if (Math.max(...c) - Math.min(...c) > 0.1) return false;
  }
  return true;
}

/**
 * Waterworks pumping station on a lone aqueduct tile. Aqueducts are not on a flattened pad, so the station stands on
 * a stone footing that runs down to the lowest tile corner. Era 3: brick engine house with tall windows and stone
 * bands under a hipped slate roof, an Italianate standpipe tower with a belvedere, a settling basin in front. Era 4+:
 * a rendered pump house with a flat roof, blue pipework into the ground, a surge tank and a grassed covered reservoir.
 */
export const buildPumpingStation = keepColours(function buildPumpingStation(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 53);
  const { hu, hv, r, era, mesh, tiles, tx, ty, y0 } = lot;
  const corners = mesh ? tileCornerHeights(mesh, tiles, tx, ty) : [y0, y0, y0, y0];
  const lo = Math.min(...corners) - y0, hi = Math.max(...corners) - y0;
  // footing from the lowest corner to just above the highest; the station sits on it. Terrain inside a tile is
  // interpolated between its corners, so it never dips below the lowest corner: starting the footing exactly there
  // can't leave a gap, and needs no skirt sunk into the ground.
  const g = Math.max(0, hi) + Y0;
  const fb = Math.min(0, lo);
  f.rbox(s, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, fb, g - fb, wc(P.limestone[3]), { top: wc(era >= 4 ? rgb('#b3a58a') : P.gravel) });
  const modern = era >= 4;

  const u0 = -hu + 0.08, u1 = u0 + 0.46, v0 = -hv + 0.08, v1 = v0 + 0.36;
  const um = (u0 + u1) / 2;
  if (!modern) {
    const brick = wc(tintCol(lot, pick(SUB_BRICK, r(831)), 832, 0.8));
    const stone = wc(P.limestone[2]);
    const H = 0.22;
    const base = plinth(f, u0, v0, u1, v1, g, 0.022, shade(stone, 0.9), 0.005);
    f.rbox(s, u0, v0, u1, v1, base, H, brick, { top: shade(brick, 0.7) });
    f.rbox(s, u0 - 0.005, v0 - 0.005, u1 + 0.005, v1 + 0.005, base + H * 0.72, 0.008, stone);
    for (const d of [0, 1, 3]) {
      const width = d === 0 ? u1 - u0 : v1 - v0;
      windowRows(f, u0, v0, u1, v1, d, [base + 0.03], seed + d, { bays: Math.max(2, Math.round(width / 0.11)), wFrac: 0.4, winH: H * 0.55, lit: lit * 0.5, lintel: stone, noFloors: true });
    }
    const topY = cornice(f, u0, v0, u1, v1, base + H, stone, 0.012, 0.018);
    pitchedRoof(f, u0, v0, u1, v1, topY, 0.07, wc(P.slate), { kind: 'hip', overhang: 0.016, trim: stone });
    detail(f, () => {
      // ridge vent cupola on Victorian engine house
      f.rbox(s, um - 0.06, (v0 + v1) * 0.5 - 0.018, um + 0.06, (v0 + v1) * 0.5 + 0.018, topY + 0.065, 0.022, stone, { top: wc(P.slate) });
    });
    // standpipe tower at the back corner: tall square brick shaft, stone belvedere, pyramid roof
    const tu = u1 + 0.08, tv = v0 + 0.06, tw = 0.05;
    if (tu + tw < hu - 0.03) {
      const th = 0.5;
      f.rbox(s, tu - tw, tv - tw, tu + tw, tv + tw, g, th, brick);
      detail(f, () => {
        for (const d of [0, 1]) {
          const [nu, nv] = d === 0 ? [0, 1] : [1, 0];
          f.face(s, tu + nu * tw, tv + nv * tw, nu, nv, -0.008, 0.008, g + 0.08, g + th - 0.1, shade(brick, 0.7), 0, 0.003);
        }
      });
      const by = cornice(f, tu - tw, tv - tw, tu + tw, tv + tw, g + th, stone, 0.01, 0.014);
      // belvedere: four stone piers and a dark open centre
      f.rbox(s, tu - tw + 0.012, tv - tw + 0.012, tu + tw - 0.012, tv + tw - 0.012, by, 0.05, wc(rgb('#2b2f35')));
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) f.box(s, tu + su * (tw - 0.01), by, tv + sv * (tw - 0.01), 0.02, 0.05, 0.02, stone);
      pitchedRoof(f, tu - tw, tv - tw, tu + tw, tv + tw, by + 0.05, 0.06, wc(P.slate), { kind: 'hip', overhang: 0.014, trim: stone });
      lamp(f, tu, tv, by + 0.115, lit, BEACON);
    }
    lamp(f, um, v1 + 0.01, base + H * 0.6, lit);
  } else {
    const render = wc(tintCol(lot, pick([P.stucco[3], P.modern[0], P.stucco[0]], r(833)), 834, 0.5));
    const H = 0.17;
    const base = plinth(f, u0, v0, u1, v1, g, 0.016, wc(P.concrete[3]), 0.004);
    f.rbox(s, u0, v0, u1, v1, base, H, render, { top: wc(P.flatRoof[0]) });
    // tall vertical window strips between pilasters (era 4 deco) or a high glazed band (era 5)
    if (era === 4) {
      windowRows(f, u0, v0, u1, v1, 0, [base + 0.03], seed, { bays: 4, wFrac: 0.3, winH: H * 0.7, lit: lit * 0.5, noFloors: true });
      windowRows(f, u0, v0, u1, v1, 1, [base + 0.03], seed + 1, { bays: 3, wFrac: 0.3, winH: H * 0.7, lit: lit * 0.5, noFloors: true });
    } else {
      windowRows(f, u0, v0, u1, v1, 0, [base + H * 0.55], seed, { bays: 4, wFrac: 0.85, winH: H * 0.25, lit: lit * 0.5, noFloors: true, office: true });
    }
    f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, base + H, 0.02, shade(render, 0.9));
    f.face(s, um, v1, 0, 1, -0.035, 0.035, base, base + 0.1, wc(rgb('#2f5f7a')), 0, 0.006);
    lamp(f, um, v1 + 0.01, base + 0.115, lit);
    // blue pipework: two mains leaving the side wall and turning down into the ground
    const pipe = wc(rgb('#3d6f9a'));
    for (const pv of [v0 + 0.1, v1 - 0.1]) {
      f.hcylU(m, u1, u1 + 0.07, pv, base + 0.05, 0.016, pipe, 8, false);
      f.cyl(m, u1 + 0.07, g, pv, 0.016, base + 0.066 - g, pipe, 8);
      detail(f, () => f.cyl(m, u1 + 0.07, g + 0.02, pv, 0.022, 0.008, shade(pipe, 0.7), 8));
    }
    // surge tank + supply main linking pump house to surge tank & roof hoist hatch
    const su = hu - 0.11, sv = v0 + 0.06;
    if (su - 0.045 > u1 + 0.1) {
      f.cyl(s, su, g, sv, 0.045, 0.2, wc(P.modern[1]), 12, 0.045, wc(P.steel));
      f.dome(s, su, g + 0.2, sv, 0.045, wc(P.steel), 12, 3, 0.4);
      detail(f, () => {
        f.box(m, su + 0.048, g, sv, 0.008, 0.2, 0.014, P.steelDark);
        f.hcylU(m, u1 + 0.07, su - 0.042, sv, g + 0.04, 0.01, pipe, 6, false);
      });
    }
    detail(f, () => {
      f.rbox(m, um - 0.045, (v0 + v1) * 0.5 - 0.035, um + 0.045, (v0 + v1) * 0.5 + 0.035, base + H + 0.02, 0.016, P.steelDark);
    });
  }

  // in front: settling basin (era 3) or grassed covered reservoir (era 4+)
  const ru0 = -hu + 0.08, ru1 = hu - 0.08, rv0 = v1 + 0.07, rv1 = hv - 0.06;
  if (rv1 - rv0 > 0.08) {
    if (!modern) {
      const cope = wc(P.limestone[1]);
      const wt = 0.016, wh = 0.03;
      f.rbox(s, ru0, rv0, ru1, rv0 + wt, g, wh, cope);
      f.rbox(s, ru0, rv1 - wt, ru1, rv1, g, wh, cope);
      f.rbox(s, ru0, rv0 + wt, ru0 + wt, rv1 - wt, g, wh, cope);
      f.rbox(s, ru1 - wt, rv0 + wt, ru1, rv1 - wt, g, wh, cope);
      f.flat(f.b.g, ru0 + wt, rv0 + wt, ru1 - wt, rv1 - wt, g + wh * 0.6, boarded ? wc(rgb('#4d5a52')) : P.water);
      detail(f, () => {
        // settling-basin baffle weir & inspection catwalk across center
        f.rbox(s, -0.014, rv0 + wt, 0.014, rv1 - wt, g + wh * 0.62, 0.014, cope);
      });
    } else {
      f.rbox(s, ru0, rv0, ru1, rv1, g, 0.03, wc(P.concrete[2]), { top: wc(P.lawn) });
      detail(f, () => {
        for (const vu of [ru0 + 0.08, ru1 - 0.08]) f.cyl(m, vu, g + 0.03, (rv0 + rv1) / 2, 0.012, 0.03, P.steel, 6);
        f.box(s, 0, g + 0.03, (rv0 + rv1) / 2, 0.048, 0.02, 0.038, wc(P.concrete[0]));
      });
    }
  }
});
