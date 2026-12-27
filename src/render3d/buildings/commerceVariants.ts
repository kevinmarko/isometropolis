/**
 * AD5 round 7 (docs/features/building-variety.md): bank and stock-exchange designs. Lives in its own file so
 * modular.ts keeps its base designs; registry.ts picks a design per lot with a stable hash and keeps the base design
 * part of the time.
 *
 *  bank           → palazzo bank (era 2–3): a Florentine Renaissance banking house; rusticated stone ground floor
 *                   with an arched door, arched windows on the floors above, a deep cornice and a low tiled roof
 *                 → "jewel box" bank (era 3–4): a small-town banking hall after Louis Sullivan (1908–19): a brick
 *                   cube with one great arched window on each street face, a green terracotta frame and a mosaic band
 *                 → drive-up branch (era 4–5): a glass pavilion under a thin roof slab that runs on over two
 *                   drive-through lanes and a teller island, with a lit pylon sign and a car park
 *  stock_exchange → brick bourse (era 3–5): after Berlage's Beurs (Amsterdam, 1903): a long brick hall with a glazed
 *                   trading-floor roof, stone bands and a square corner clock tower with a pyramid cap
 *                 → trading pavilion (era 5): a glass podium wrapped in an LED ticker band, a market-chart media wall
 *                   on one side and a set-back glass tower above
 *
 * Merged vertex-coloured geometry only; fine props go through detail(); nothing is emissive when lot.lit is 0 or the
 * lot is abandoned / damaged; each design keeps a light with e >= 0.9 outside detail() so it reads at far zoom.
 * Footprints are capped, so a merged 3x3 or 4x4 lot gets the same building in a larger forecourt rather than more of
 * everything (the solar-farm lesson from round 6).
 */
import type { GeoBatch } from '../geoKit.ts';
import { hardstand } from './logisticsVariants.ts';
import { archFace } from './heroKit.ts';
import { backDoor, wallOf } from './modular.ts';
import { panels, roofEdge, stripes } from './civicKit.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
  band,
  car,
  cornice,
  curtainTower,
  detail,
  flagPole,
  lawn,
  pad,
  parapet,
  pick,
  plinth,
  rgb,
  seasonalLawnCol,
  shade,
  tintCol,
  weatherCol,
  windowedBlock,
} from './kit.ts';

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
    seed: lot.tx * k + lot.ty * 29,
  };
}

const Y0 = 0.008;
const LAMP = rgb('#ffe9b8');
const SMOKED_WIN = rgb('#4a5460');
const GLASS = rgb('#86a2b4');
const DARK = rgb('#26292e');

/** Lamp that stays on steadily at night (e = 2.88); outside detail() so it shows at far zoom. */
function lamp(f: Frame, u: number, v: number, y: number, lit: number, col: RGB = LAMP): void {
  if (lit > 0) f.box(f.b.e, u, y, v, 0.018, 0.014, 0.018, col, { e: 2.88 });
}

/** Lean 8-segment steady architectural clock dial (e = 2.86, zero neon flicker). */
function steadyClockFace(f: Frame, cu: number, cv: number, nu: number, nv: number, y: number, r: number, isLit: boolean): void {
  const tu = nv, tv = -nu;
  const c: [number, number, number] = [cu + nu * 0.006, y, cv + nv * 0.006];
  const seg = 8;
  const dialCol = isLit ? rgb('#efe6c8') : shade(rgb('#efe6c8'), 0.72);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const p = (a: number): [number, number, number] => [c[0] + tu * Math.cos(a) * r, y + Math.sin(a) * r, c[2] + tv * Math.cos(a) * r];
    f.tri(isLit ? f.b.e : f.b.s, c, p(a0), p(a1), dialCol, isLit ? 2.86 : 0);
  }
  f.face(f.b.s, cu, cv, nu, nv, -r * 0.08, r * 0.08, y - r * 0.05, y + r * 0.78, rgb('#2a2a2a'), 0, 0.0085);
  f.face(f.b.s, cu, cv, nu, nv, -r * 0.05, r * 0.56, y - r * 0.06, y + r * 0.06, rgb('#2a2a2a'), 0, 0.0095);
}

/** Cheap deterministic 0..1 from integers (window lighting patterns). */
function h01(a: number, b: number): number {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Centre, outward normal and length of side k (0 = +v, 1 = +u, 2 = -v, 3 = -u) of a rectangle. */
function sideOf(k: number, u0: number, v0: number, u1: number, v1: number): [number, number, number, number, number] {
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  if (k === 0) return [cu, v1, 0, 1, u1 - u0];
  if (k === 1) return [u1, cv, 1, 0, v1 - v0];
  if (k === 2) return [cu, v0, 0, -1, u1 - u0];
  return [u0, cv, -1, 0, v1 - v0];
}

/* ------------------------------------------------------------------------------------------ */
/* Palazzo bank (era 2–3)                                                                      */
/* ------------------------------------------------------------------------------------------ */
const PALAZZO_STONE: RGB[] = ['#c9b48e', '#bfa983', '#d2bf9a', '#b8a07a'].map(rgb);

/**
 * Florentine palazzo bank (Palazzo Medici, 1440s): a heavy rusticated ground floor (stone channelled by horizontal
 * joints) with an arched doorway and small high windows, smoother ashlar floors above with rows of arched windows, a
 * deep projecting cornice and a low hipped terracotta roof. A stone bench runs along the street front.
 */
export function buildPalazzoBank(lot: Lot): void {
  const { f, s, lit, wc, seed } = ctx(lot, 71);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0, Y0);

  // a townhouse-sized block on the street; a merged lot gets a paved court with a well behind it
  const bu = Math.min(hu - 0.08, 0.46), bv = Math.min(hv - 0.1, 0.4);
  const u0 = -bu, u1 = bu, v1 = hv - 0.1, v0 = v1 - 2 * bv;
  const ashlar = wc(tintCol(lot, pick(PALAZZO_STONE, r(711)), 712, 0.6));
  const rustic = shade(ashlar, 0.84);
  const trim = shade(ashlar, 1.06);

  const base = plinth(f, u0, v0, u1, v1, Y0, 0.018, shade(rustic, 0.88), 0.006);
  const gH = FLOOR_H * 1.35;
  f.rbox(s, u0, v0, u1, v1, base, gH, rustic);
  // rustication: two channel joints proud of the ground-floor wall
  for (let i = 1; i <= 2; i++) band(f, u0, v0, u1, v1, base + (gH * i) / 3 - 0.003, 0.006, 0.003, shade(rustic, 0.78));
  // arched doorway with a voussoir ring, and small high windows either side
  archFace(f, s, 0, v1, 0, 1, 0, 0.062, base, base + gH * 0.86, shade(rustic, 0.7), 0, 0.006, 6);
  archFace(f, s, 0, v1, 0, 1, 0, 0.046, base, base + gH * 0.78, wc(P.door), 0, 0.009, 6);
  for (const t of [-1, 1]) {
    for (const k of [0.45, 0.8]) {
      const tc = t * bu * k;
      if (Math.abs(tc) < 0.1) continue;
      f.face(s, 0, v1, 0, 1, tc - 0.018, tc + 0.018, base + gH * 0.72, base + gH * 0.9, P.winDay, 0, 0.006);
    }
  }

  // barred windows along the side and back of the ground floor, and a strong door to the yard
  detail(f, () => {
    for (let k = 1; k < 4; k++) {
      const [cu, cv, nu, nv, span] = sideOf(k, u0, v0, u1, v1);
      const bays = Math.max(2, Math.min(5, Math.round(span / 0.2)));
      for (let i = 0; i < bays; i++) {
        const tc = -span / 2 + (i + 0.5) * (span / bays);
        if (k === 2 && Math.abs(tc) < 0.07) continue;
        f.face(s, cu, cv, nu, nv, tc - 0.026, tc + 0.026, base + gH * 0.36, base + gH * 0.74, trim, 0, 0.0045);
        f.face(s, cu, cv, nu, nv, tc - 0.019, tc + 0.019, base + gH * 0.41, base + gH * 0.69, P.winDay, 0, 0.0065);
        for (const b of [-0.007, 0.007]) f.face(f.b.m, cu, cv, nu, nv, tc + b - 0.0018, tc + b + 0.0018, base + gH * 0.41, base + gH * 0.69, P.steelDark, 0, 0.0085);
      }
    }
  });
  backDoor(lot, wallOf(u0, v0, u1, v1, 2), 0, base, wc(P.door), trim);

  // string course, then the arched-window floors in smoother ashlar
  const y1 = cornice(f, u0, v0, u1, v1, base + gH, trim, 0.008, 0.012);
  const floors = 1 + Math.min(2, Math.max(1, lot.level));
  const fH = FLOOR_H * 1.15;
  f.rbox(s, u0, v0, u1, v1, y1, floors * fH, ashlar);
  for (let fl = 0; fl < floors; fl++) {
    const yb = y1 + fl * fH;
    if (fl > 0) band(f, u0, v0, u1, v1, yb - 0.003, 0.006, 0.004, trim);
    for (let k = 0; k < 4; k++) {
      const [cu, cv, nu, nv, span] = sideOf(k, u0, v0, u1, v1);
      const bays = Math.max(2, Math.min(7, Math.round(span / 0.15)));
      const bw = span / bays;
      for (let i = 0; i < bays; i++) {
        const tc = -span / 2 + (i + 0.5) * bw;
        const hw = Math.min(0.026, bw * 0.24) * (fl === 0 ? 1 : 0.85);
        const on = lit > 0 && h01(seed + i * 7 + k * 3, fl) < 0.55;
        archFace(f, on ? f.b.g : s, cu, cv, nu, nv, tc, hw, yb + 0.022, yb + fH * (fl === 0 ? 0.86 : 0.78), on ? SMOKED_WIN : P.winDay, on ? 0.195 : 0, 0.004, 4);
      }
    }
  }
  // the deep Florentine cornice and a low hipped tile roof
  const top = cornice(f, u0, v0, u1, v1, y1 + floors * fH, trim, 0.034, 0.03);
  f.hip(s, 0, top, (v0 + v1) / 2, u1 - u0 + 0.04, v1 - v0 + 0.04, 0.075, wc(pick(P.oldTownRoof, r(713))));

  // lanterns either side of the door (the night light), stone bench and torch rings
  lamp(f, -0.085, v1 + 0.02, base + gH * 0.62, lit);
  lamp(f, 0.085, v1 + 0.02, base + gH * 0.62, lit);
  detail(f, () => {
    f.box(s, 0, Y0, v1 + 0.02, (u1 - u0) * 0.78, 0.016, 0.018, shade(rustic, 0.9));
    for (const t of [-0.085, 0.085]) f.box(f.b.m, t, base + gH * 0.6, v1 + 0.011, 0.008, 0.008, 0.01, P.steelDark);
    // carved coat of arms on the corner above the ground floor
    f.box(s, u1 - 0.04, y1 + 0.01, v1 + 0.006, 0.04, 0.05, 0.008, shade(trim, 1.05));
  });

  // court behind on deep merged lots: a well head, cypress grove, and on 2x2+ a colonnaded garden wall & benches
  const courtV = v0 - (-hv + 0.08);
  if (courtV > 0.3) {
    const cv = (v0 + (-hv + 0.08)) / 2;
    f.cyl(s, 0, Y0, cv, 0.04, 0.03, shade(ashlar, 0.95), 10);
    detail(f, () => f.box(f.b.m, 0, Y0 + 0.03, cv, 0.06, 0.05, 0.006, P.steelDark));
    for (const t of [-1, 1]) f.tree(t * Math.min(0.3, bu * 0.7), cv, 0.42, r(714 + t), true, Y0);
    if (hu >= 0.85 || hv >= 0.85) {
      const cw = Math.min(hu - 0.12, bu + 0.28);
      parapet(f, -cw, -hv + 0.08, cw, v0 - 0.02, Y0, 0.055, 0.024, shade(rustic, 0.92));
      detail(f, () => {
        for (const t of [-1, 1]) {
          f.box(s, t * (cw * 0.45), Y0, cv + 0.12, 0.11, 0.02, 0.03, trim);
          f.cyl(s, t * cw, Y0, hv - 0.06, 0.018, 0.05, shade(rustic, 0.85), 6);
        }
      });
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* "Jewel box" bank (era 3–4)                                                                  */
/* ------------------------------------------------------------------------------------------ */
const JEWEL_BRICK: RGB[] = ['#8a3e2e', '#7d3a2c', '#934434', '#83402f'].map(rgb);
const TERRA_GREEN = rgb('#5f8a73');
const MOSAIC = rgb('#3f6f8c');

/**
 * Small-town "jewel box" bank (Sullivan's National Farmers' Bank, Owatonna, 1908): a near-cubic brick banking hall
 * on a sandstone base, one great arched window on each street face set in a broad green terracotta frame, a blue
 * mosaic band and ornament frieze under a projecting cornice, and corner cartouches. On wider lots an office annexe
 * stands beside it; on deep ones the customers' cars park behind.
 */
export function buildJewelBoxBank(lot: Lot): void {
  const { f, s, m, lit, wc } = ctx(lot, 73);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0, Y0);

  // the cube is always 0.6 wide (every lot is at least 1 tile) and stands on the front +u corner
  const u1 = hu - 0.08, u0 = u1 - 0.6, v1 = hv - 0.1, v0 = v1 - 0.6;
  const brick = wc(tintCol(lot, pick(JEWEL_BRICK, r(721)), 722, 0.7));
  const terra = wc(TERRA_GREEN);
  const sand = wc(rgb('#b9875a'));
  const base = plinth(f, u0, v0, u1, v1, Y0, 0.03, sand, 0.006);
  const H = 0.25 + (lot.level >= 3 ? 0.03 : 0);
  f.rbox(s, u0, v0, u1, v1, base, H, brick, { top: wc(P.flatRoof[1]) });

  // a great arch on the front (+v) and on the street side (+u)
  const archTop = base + H - 0.062;
  for (const k of [0, 1]) {
    const [cu, cv, nu, nv, span] = sideOf(k, u0, v0, u1, v1);
    const hw = Math.min(span * 0.34, (H - 0.1) * 0.8);
    const y0 = base + 0.05;
    archFace(f, s, cu, cv, nu, nv, 0, hw + 0.022, y0 - 0.014, archTop + 0.02, terra, 0, 0.003, 8);
    const on = lit > 0;
    archFace(f, f.b.g, cu, cv, nu, nv, 0, hw, y0, archTop, on ? rgb('#556b78') : GLASS, on ? 2.65 : 0, 0.006, 8);
    // stained-glass mullions & horizontal transom bar
    detail(f, () => {
      for (const t of [-hw * 0.5, 0, hw * 0.5]) f.face(m, cu, cv, nu, nv, t - 0.003, t + 0.003, y0, archTop - hw * 0.4, P.steelDark, 0, 0.008);
      f.face(m, cu, cv, nu, nv, -hw * 0.92, hw * 0.92, archTop - hw * 0.46, archTop - hw * 0.42, P.steelDark, 0, 0.0085);
    });
  }
  // the two plain faces get crisp framed lights and a rear service door (kept lean inside the jewel-box budget)
  const hasAnnex = u0 - Math.max(-hu + 0.07, u0 - 0.6) > 0.2;
  detail(f, () => {
    for (const k of hasAnnex ? [2] : [2, 3]) {
      const [cu, cv, nu, nv, span] = sideOf(k, u0, v0, u1, v1);
      for (const t of [-span * 0.24, span * 0.24]) {
        f.face(s, cu, cv, nu, nv, t - 0.04, t + 0.04, base + 0.07, archTop - 0.012, terra, 0, 0.003);
        f.face(s, cu, cv, nu, nv, t - 0.026, t + 0.026, base + 0.085, archTop - 0.026, P.winDay, 0, 0.006);
      }
      f.face(s, cu, cv, nu, nv, -0.012, 0.012, base, base + H - 0.04, shade(brick, 1.1), 0, 0.0045);
    }
    const [bcu, bcv, bnu, bnv] = sideOf(2, u0, v0, u1, v1);
    f.face(s, bcu, bcv, bnu, bnv, 0.07 - 0.028, 0.07 + 0.028, base, base + 0.088, sand, 0, 0.003);
    f.face(s, bcu, bcv, bnu, bnv, 0.07 - 0.021, 0.07 + 0.021, base, base + 0.08, wc(P.door), 0, 0.006);
  });
  // ornament frieze and mosaic band under the cornice
  band(f, u0, v0, u1, v1, base + H - 0.036, 0.02, 0.004, terra);
  band(f, u0, v0, u1, v1, base + H - 0.014, 0.008, 0.005, wc(MOSAIC));
  const top = cornice(f, u0, v0, u1, v1, base + H, shade(terra, 0.9), 0.022, 0.022);
  // Lifted flat gravel roof deck framed by a terracotta roofEdge (disjoint XZ, zero coplanar overlap)
  f.flat(s, u0 + 0.017, v0 + 0.017, u1 - 0.017, v1 - 0.017, top + 0.002, wc(P.flatRoof[1]));
  roofEdge(f, u0, v0, u1, v1, top + 0.002, 0.016, shade(terra, 0.9));
  detail(f, () => {
    for (const [cu, cv] of [[u0, v1], [u1, v1], [u1, v0]] as const) f.box(s, cu, base + H - 0.07, cv, 0.03, 0.045, 0.03, terra);
    // sandstone entrance step & bronze door surround lintel
    f.box(s, u0 + 0.055, Y0, v1 + 0.014, 0.068, 0.012, 0.022, sand);
    f.box(m, u0 + 0.055, base + 0.09, v1 + 0.008, 0.06, 0.01, 0.012, wc(rgb('#7a5a2a')));
  });
  // the door on the front, left of the arch, under a bronze lantern
  f.face(s, u0 + 0.055, v1, 0, 1, -0.024, 0.024, base, base + 0.09, wc(P.door), 0, 0.004);
  lamp(f, u0 + 0.055, v1 + 0.022, base + 0.11, lit);

  // office annexe beside it on wider lots (capped at 0.6 so a 4-wide lot does not get a long terrace)
  const annexU0 = Math.max(-hu + 0.07, u0 - 0.6);
  if (u0 - annexU0 > 0.2) {
    const annexTop = windowedBlock(f, annexU0, v0 + 0.05, u0 - 0.004, v1 - 0.03, Y0, 2, {
      wall: shade(brick, 1.08),
      trim: sand,
      roof: wc(P.flatRoof[1]),
      bayW: 0.15,
      lit,
      boarded: lot.abandoned || lot.damaged,
      blind: [1],
      office: true,
      clutter: false,
      entrance: false,
      dress: 'none',
    }, lot.tx * 73 + lot.ty);
    // 5th-facade sandstone-rimmed skylight & compact HVAC unit on the otherwise bare annex roof
    detail(f, () => {
      const au = (annexU0 + u0 - 0.004) / 2;
      const av = (v0 + 0.05 + v1 - 0.03) / 2;
      const aw = Math.min(0.16, (u0 - 0.004 - annexU0) * 0.48);
      f.box(s, au, annexTop + 0.002, av, aw, 0.022, 0.14, sand, { top: wc(rgb('#6f8896')) });
      if (u0 - 0.004 - annexU0 > 0.36) {
        f.box(m, au + aw * 0.85, annexTop + 0.002, av - 0.1, 0.06, 0.024, 0.06, P.steelDark, { top: P.steel });
      }
    });
  } else if (u0 - (-hu + 0.03) > 0.08) {
    lawn(f, -hu + 0.04, v0, u0 - 0.02, v1, P.lawn, Y0);
  }
  // customers' cars behind the bank on deep lots (at most four), plus corner civic pocket plaza on merged 2x2+ lots
  const backV = v0 - (-hv + 0.06);
  if (backV > 0.18) {
    const cv = (v0 + (-hv + 0.06)) / 2;
    const n = Math.min(4, Math.floor((u1 - (-hu + 0.1)) / 0.12));
    for (let i = 0; i < n; i++) car(f, u1 - 0.06 - i * 0.12, cv, false, pick(P.cars, r(725 + i)), Y0);
    if (hu >= 0.85 || hv >= 0.85) {
      detail(f, () => {
        for (let i = 0; i <= n; i++) f.flat(s, u1 - i * 0.12 - 0.004, cv - 0.065, u1 - i * 0.12 + 0.004, cv + 0.065, Y0 + 0.002, P.white);
      });
    }
  }
  if ((hu >= 0.85 || hv >= 0.85) && -hu + 0.14 < annexU0 - 0.08) {
    const pu = (-hu + 0.08 + annexU0 - 0.04) / 2;
    const pv = (v0 + v1) / 2;
    f.box(s, pu, Y0, pv, 0.14, 0.022, 0.22, sand);
    f.box(s, pu, Y0 + 0.022, pv, 0.11, 0.014, 0.19, wc(P.hedge));
    f.tree(pu, pv - 0.04, 0.36, r(729), false, Y0 + 0.036);
    detail(f, () => f.box(s, pu, Y0, pv + 0.16, 0.09, 0.02, 0.028, sand));
  }
  void top;
}

/* ------------------------------------------------------------------------------------------ */
/* Drive-up branch bank (era 4–5)                                                              */
/* ------------------------------------------------------------------------------------------ */
const SIGN_BLUE = rgb('#2f5f9c');
const SIGN_FACE = rgb('#f4f1e6');

/**
 * 1960s modernist branch bank: a low glass pavilion on a podium slab, with a thin white roof slab that runs on past it
 * over two drive-through lanes and a teller island (pneumatic-tube column, kiosk) to slim steel posts; a lit pylon sign
 * at the kerb and a small car park. Era 5 branches get a green roof.
 */
export function buildDriveUpBank(lot: Lot): void {
  const { f, s, m, lit, wc, boarded } = ctx(lot, 79);
  const { hu, hv, r } = lot;
  const W = Math.min(hu - 0.1, 0.26), D = Math.min(hv - 0.14, 0.22);
  const laneW = 0.1, island = 0.04;
  // centred on wide (merged) lots instead of pinned to one corner
  const pu0 = Math.max(-hu + 0.08, -(2 * W + laneW * 2 + island + 0.02) / 2), pu1 = pu0 + 2 * W, pv1 = hv - 0.14, pv0 = pv1 - 2 * D;
  const lu1 = Math.min(hu - 0.06, pu1 + laneW * 2 + island + 0.02);
  const su = Math.min(hu - 0.1, lu1 + 0.1), sv = hv - 0.07;
  hardstand(f, hu, hv, pu0 - 0.08, pv0 - 0.45, su + 0.08, hv, wc(P.asphalt), wc(P.lawn));
  const concrete = wc(P.concrete[2]);
  const white = wc(rgb('#ecebe6'));

  f.rbox(s, pu0, pv0, pu1, pv1, Y0, 0.012, concrete);
  const gy = Y0 + 0.012, gh = 0.11;
  const on = lit > 0;
  // the glass box: sleek reflective glass by day, warm muted architectural glow at night (2.36 so pylon & downlights lead)
  f.rbox(f.b.g, pu0 + 0.012, pv0 + 0.012, pu1 - 0.012, pv1 - 0.012, gy, gh, on ? rgb('#587080') : GLASS, on ? { e: 2.36 } : {});
  detail(f, () => {
    const n = Math.max(2, Math.round((pu1 - pu0) / 0.07));
    for (let i = 1; i < n; i++) {
      const u = pu0 + 0.012 + ((pu1 - pu0 - 0.024) * i) / n;
      f.box(m, u, gy, pv1 - 0.012, 0.006, gh, 0.006, P.steelDark);
    }
    // horizontal transom rail across front glazing
    f.box(m, (pu0 + pu1) / 2, gy + gh * 0.68, pv1 - 0.011, pu1 - pu0 - 0.024, 0.005, 0.006, P.steelDark);
  });
  // the roof slab, carried on over the lanes to a row of steel posts
  const roofY = gy + gh;
  const era5 = lot.era >= 5;
  f.rbox(s, pu0 - 0.02, pv0 - 0.02, lu1, pv1 + 0.03, roofY, 0.016, white, { top: era5 ? wc(rgb('#557f52')) : wc(rgb('#d9ccae')) });
  for (const pv of [pv0, (pv0 + pv1) / 2, pv1]) f.box(m, lu1 - 0.012, Y0, pv, 0.012, roofY - Y0, 0.012, P.steel);

  // lanes and the teller island
  const iu = pu1 + laneW + island / 2;
  f.rbox(s, iu - island / 2, pv0 + 0.02, iu + island / 2, pv1 - 0.02, Y0, 0.012, concrete);
  f.box(s, iu, Y0 + 0.012, (pv0 + pv1) / 2, 0.026, 0.055, 0.05, white);
  f.box(m, iu, Y0 + 0.012, pv0 + 0.05, 0.012, roofY - Y0 - 0.012, 0.012, wc(rgb('#c9b23a')));
  detail(f, () => {
    for (const lu of [pu1 + laneW / 2, iu + island / 2 + laneW / 2]) {
      if (lu > lu1 - 0.02) continue;
      for (let k = 0; k < 3; k++) f.flat(s, lu - 0.004, pv0 + 0.04 + k * 0.1, lu + 0.004, pv0 + 0.08 + k * 0.1, Y0 + 0.0015, P.white);
      // recessed canopy downlight over each drive-up lane
      if (on) f.box(f.b.e, lu, roofY - 0.004, (pv0 + pv1) / 2, 0.018, 0.004, 0.018, LAMP, { e: 2.78 });
    }
  });

  // pylon sign at the kerb: steady backlit corporate sign (2.92)
  f.box(s, su, Y0, sv, 0.034, 0.2, 0.014, wc(SIGN_BLUE));
  f.face(on ? f.b.e : s, su, sv + 0.007, 0, 1, -0.013, 0.013, Y0 + 0.13, Y0 + 0.19, on ? SIGN_FACE : shade(SIGN_FACE, 0.7), on ? 2.92 : 0, 0.002);

  // car park behind (capped at 5 cars on merged 2x2+ lots), landscaped median island & walk-up kiosk
  const backV = pv0 - (-hv + 0.06);
  if (backV > 0.16 && !boarded) {
    const isMerged = hu >= 0.85 && hv >= 0.85;
    const cv = Math.max((pv0 + (-hv + 0.06)) / 2, pv0 - 0.2);
    const n = Math.min(isMerged ? 5 : 4, Math.floor((su - pu0) / 0.12));
    for (let i = 0; i < n; i++) car(f, pu0 + 0.04 + i * 0.12, cv, false, pick(P.cars, r(731 + i)), Y0);
    if (isMerged && backV > 0.42) {
      detail(f, () => {
        const mv = cv - 0.16;
        f.box(s, Math.min(hu - 0.34, pu0 + 0.18), Y0, mv, 0.36, 0.018, 0.08, concrete, { top: seasonalLawnCol(wc(P.lawn)) });
        if (pu0 - 0.15 >= -hu + 0.06) {
          f.box(s, pu0 - 0.12, Y0, pv1 + 0.04, 0.06, 0.09, 0.045, concrete, { top: wc(SIGN_BLUE) });
          if (on) f.face(f.b.e, pu0 - 0.12, pv1 + 0.0625, 0, 1, -0.01, 0.01, Y0 + 0.042, Y0 + 0.062, rgb('#9be7ff'), 2.65, 0.002);
        }
      });
    }
  }
  detail(f, () => {
    for (const pu of [pu0 + 0.05, pu1 - 0.05]) {
      f.box(s, pu, Y0, pv1 + 0.06, 0.05, 0.02, 0.03, concrete);
      f.box(s, pu, Y0 + 0.02, pv1 + 0.06, 0.04, 0.012, 0.022, P.hedge);
    }
  });
  detail(f, () => {
    // crisp white roof coping edge framing the sedum/gravel roof, skylights over the banking hall and painted parking bays behind
    const top = roofY + 0.0185;
    roofEdge(f, pu0 - 0.012, pv0 - 0.012, lu1 - 0.008, pv1 + 0.022, top, 0.034, white);
    panels(f, pu0 + 0.05, (pv0 + pv1) / 2 - 0.05, pu1 - 0.05, (pv0 + pv1) / 2 + 0.05, top, 3, wc(rgb('#6f9db6')));
    if (backV > 0.16) stripes(f, pu0 - 0.02, pu0 + 0.46, pv0 - 0.14, pv0 - 0.04, Y0 + 0.0025, 5, 0.01, white);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Brick bourse (era 3–5)                                                                      */
/* ------------------------------------------------------------------------------------------ */
const BOURSE_BRICK: RGB[] = ['#8c4a36', '#97523b', '#7f4432', '#a05c42'].map(rgb);

/**
 * Brick bourse after Berlage's Beurs (Amsterdam, 1903): a long, plain brick trading hall on a stone plinth with
 * stone bands, rows of small arched windows over a lower row of square ones, a glazed pitched roof over the trading
 * floor inside a stone-capped parapet, an entrance arcade, and a square corner clock tower with belfry openings and a
 * pyramid cap.
 */
export function buildBrickBourse(lot: Lot): void {
  const { f, s, m, lit, wc, seed } = ctx(lot, 83);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0, Y0);

  const bu = Math.min(hu - 0.07, 0.75), bv = Math.min(hv - 0.09, 0.6);
  const u0 = -bu, u1 = bu, v1 = hv - 0.1, v0 = v1 - 2 * bv + 0.02;
  const brick = wc(tintCol(lot, pick(BOURSE_BRICK, r(741)), 742, 0.6));
  const stone = wc(P.limestone[2]);
  const base = plinth(f, u0, v0, u1, v1, Y0, 0.02, shade(stone, 0.86), 0.006);
  const hallH = FLOOR_H * 2 + 0.03;
  f.rbox(s, u0, v0, u1, v1, base, hallH, brick, { top: wc(P.flatRoof[0]) });
  band(f, u0, v0, u1, v1, base + FLOOR_H - 0.004, 0.008, 0.004, stone);

  // the clock tower stands on the front -u corner, proud of both walls
  const tw = 0.09;
  const tu0 = u0 - 0.012, tu1 = u0 + 2 * tw - 0.012, tv0 = v1 - 2 * tw + 0.012, tv1 = v1 + 0.012;

  // windows: square ones below the band, small arched ones above (none behind the tower)
  for (let k = 0; k < 4; k++) {
    const [cu, cv, nu, nv, span] = sideOf(k, u0, v0, u1, v1);
    const bays = Math.max(2, Math.min(10, Math.round(span / 0.13)));
    const bw = span / bays;
    for (let i = 0; i < bays; i++) {
      const tc = -span / 2 + (i + 0.5) * bw;
      // world-ish local position of this bay, to skip the ones inside the tower footprint
      const pu = cu + nv * tc, pv = cv - nu * tc;
      if (pu > tu0 - 0.03 && pu < tu1 + 0.03 && pv > tv0 - 0.03 && pv < tv1 + 0.03) continue;
      const hw = Math.min(0.022, bw * 0.26);
      const on1 = lit > 0 && h01(seed + i, k) < 0.6;
      const on2 = lit > 0 && h01(seed + i + 17, k + 3) < 0.45;
      f.face(on1 ? f.b.g : s, cu, cv, nu, nv, tc - hw, tc + hw, base + 0.03, base + FLOOR_H - 0.02, on1 ? SMOKED_WIN : P.winDay, on1 ? 0.195 : 0, 0.004);
      archFace(f, on2 ? f.b.g : s, cu, cv, nu, nv, tc, hw * 0.8, base + FLOOR_H + 0.02, base + hallH - 0.03, on2 ? SMOKED_WIN : P.winDay, on2 ? 0.185 : 0, 0.004, 4);
    }
  }
  // entrance arcade on the front, beside the tower
  const arcU0 = tu1 + 0.04, arcU1 = Math.min(u1 - 0.06, arcU0 + 0.3);
  if (arcU1 > arcU0 + 0.1) {
    const n = 3, aw = (arcU1 - arcU0) / n;
    for (let i = 0; i < n; i++) {
      archFace(f, s, arcU0 + (i + 0.5) * aw, v1, 0, 1, 0, aw * 0.36, base, base + FLOOR_H * 0.95, DARK, 0, 0.007, 6);
    }
  }
  // glazed pitched roof over the trading floor, inside a stone-capped brick parapet
  const roofY = base + hallH;
  parapet(f, u0, v0, u1, v1, roofY, 0.026, 0.018, stone);
  const gu0 = Math.max(u0 + 0.05, tu1 + 0.02), gu1 = u1 - 0.05;
  if (gu1 > gu0 + 0.1) f.gable(f.b.g, (gu0 + gu1) / 2, roofY, (v0 + v1) / 2, gu1 - gu0, v1 - v0 - 0.1, 0.085, GLASS, true, 0);

  // the tower: brick shaft, stone band, clock faces (lit at night), belfry, pyramid cap
  const tcu = (tu0 + tu1) / 2, tcv = (tv0 + tv1) / 2;
  const tH = hallH + 0.2 + Math.min(3, lot.level) * 0.035;
  // from the ground: the tower stands proud of the hall's plinth
  f.rbox(s, tu0, tv0, tu1, tv1, Y0, base + tH - Y0, shade(brick, 0.96));
  const clockY = base + tH - 0.08;
  band(f, tu0, tv0, tu1, tv1, clockY - 0.05, 0.01, 0.004, stone);
  steadyClockFace(f, tcu, tv1, 0, 1, clockY, 0.04, lit > 0);
  steadyClockFace(f, tu0, tcv, -1, 0, clockY, 0.04, lit > 0);
  for (const k of [1, 2]) {
    const [cu, cv, nu, nv] = sideOf(k, tu0, tv0, tu1, tv1);
    archFace(f, s, cu, cv, nu, nv, 0, 0.03, clockY - 0.035, clockY + 0.045, DARK, 0, 0.004, 4);
  }
  const capY = cornice(f, tu0, tv0, tu1, tv1, base + tH, stone, 0.012, 0.014);
  f.hip(s, tcu, capY, tcv, tu1 - tu0 + 0.02, tv1 - tv0 + 0.02, 0.11, wc(P.slate));
  detail(f, () => {
    f.cyl(m, tcu, capY + 0.11, tcv, 0.004, 0.05, P.gold, 4);
    if (gu1 > gu0 + 0.1) f.box(m, (gu0 + gu1) / 2, roofY + 0.085, (v0 + v1) / 2, gu1 - gu0 - 0.06, 0.007, 0.007, P.steelDark);
  });
  lamp(f, arcU0 - 0.02, v1 + 0.02, base + FLOOR_H * 0.7, lit);
  // brick buttress strips between the back windows and the porters' door
  detail(f, () => {
    for (const k of [1, 2]) {
      const [cu, cv, nu, nv, span] = sideOf(k, u0, v0, u1, v1);
      const bays = Math.max(2, Math.min(10, Math.round(span / 0.13)));
      for (let i = 0; i <= bays; i += 2) {
        const tc = -span / 2 + Math.max(0.008, Math.min(span - 0.008, i * (span / bays)));
        f.face(s, cu, cv, nu, nv, tc - 0.008, tc + 0.008, base, base + hallH - 0.006, shade(brick, 1.12), 0, 0.0055);
      }
    }
  });
  backDoor(lot, wallOf(u0, v0, u1, v1, 2), 0, base, wc(P.door), stone);
  if (hu >= 0.9 || hv >= 0.9) {
    detail(f, () => {
      for (const sgn of [-1, 1]) {
        const pu = sgn * Math.min(hu - 0.12, bu * 0.78);
        f.box(s, pu, Y0, hv - 0.055, 0.12, 0.02, 0.05, stone);
        f.box(s, pu, Y0 + 0.02, hv - 0.055, 0.1, 0.012, 0.036, wc(P.hedge));
      }
      f.box(s, (arcU0 + arcU1) / 2, Y0, v1 + 0.028, Math.max(0.14, arcU1 - arcU0), 0.012, 0.042, shade(stone, 0.92));
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Electronic trading pavilion (era 5)                                                         */
/* ------------------------------------------------------------------------------------------ */
const TICKER: RGB[] = ['#5ee08a', '#ff6b5e', '#ffc65a'].map(rgb);

/**
 * Contemporary electronic exchange: a two-storey glass podium wrapped near its top in a dark LED ticker band of green,
 * red and amber quotes, a "market chart" media wall of bars on its street side, a set-back glass tower above, and a
 * forecourt with flags.
 */
export function buildTradingPavilion(lot: Lot): void {
  const { f, s, lit, wc, seed, boarded } = ctx(lot, 89);
  const { hu, hv } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0, Y0);

  const bu = Math.min(hu - 0.08, 0.7), bv = Math.min(hv - 0.12, 0.6);
  const u0 = -bu, u1 = bu, v1 = hv - 0.14, v0 = v1 - 2 * bv + 0.04;
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: wc(rgb('#c9ccd0')),
    trim: wc(rgb('#e6e7e8')),
    roof: wc(P.flatRoof[1]),
    win: P.curtain[1],
    bayW: 0.12,
    wFrac: 0.8,
    lit,
    boarded,
    office: true,
    clutter: false,
  }, seed);

  // ticker band near the top of the podium, all round: a dark strip with lit quote segments
  const tY0 = top - 0.03, tY1 = top - 0.008;
  const on = lit > 0;
  for (let k = 0; k < 4; k++) {
    const [cu, cv, nu, nv, span] = sideOf(k, u0, v0, u1, v1);
    f.face(s, cu, cv, nu, nv, -span / 2, span / 2, tY0, tY1, DARK, 0, 0.006);
    if (!on) continue;
    const n = Math.max(2, Math.min(6, Math.round(span / 0.14)));
    const sw = span / n;
    for (let i = 0; i < n; i++) {
      const t0 = -span / 2 + i * sw + sw * 0.12;
      f.face(f.b.e, cu, cv, nu, nv, t0, t0 + sw * 0.7, tY0 + 0.005, tY1 - 0.005, TICKER[(i + k + seed) % 3], 3.78, 0.009);
    }
  }
  // market-chart media wall on the +u side: a dark panel with pure-hue LED bars (3.72)
  const [mu, mv, mnu, mnv, mspan] = sideOf(1, u0, v0, u1, v1);
  const pw = Math.min(0.22, mspan * 0.36), py0 = Y0 + 0.035, py1 = tY0 - 0.012;
  // 0.016 out: proud of windowedBlock's office fascia, which stands 0.012 out across this panel (z-fighting at 0.012)
  f.face(s, mu, mv, mnu, mnv, -pw, pw, py0, py1, DARK, 0, 0.016);
  const bars = 7, bw = (2 * pw) / bars;
  for (let i = 0; i < bars; i++) {
    const hgt = (py1 - py0 - 0.02) * (0.3 + 0.65 * h01(seed + i, 5));
    const up = h01(seed, i) > 0.4;
    const col = up ? TICKER[0] : TICKER[1];
    f.face(on ? f.b.e : s, mu, mv, mnu, mnv, -pw + i * bw + bw * 0.2, -pw + (i + 0.8) * bw, py0 + 0.01, py0 + 0.01 + hgt, on ? col : shade(col, 0.45), on ? 3.72 : 0, 0.019);
  }

  // set-back glass tower over the podium
  const ins = Math.min(0.16, (u1 - u0) * 0.2);
  const tTop = curtainTower(lot, u0 + ins, v0 + ins, u1 - ins, v1 - ins, top, 3 + Math.min(3, lot.level) * 2, { boarded, lit, seed, setbacks: true });
  void tTop;

  // forecourt flags + glass entrance canopy blade, granite plaza bench & merged-lot totem/planters
  for (let i = 0; i < 3; i++) flagPole(f, u0 + 0.06 + i * 0.07, hv - 0.06, Y0, 0.14, pick(P.awnings, h01(seed, i + 9)));
  detail(f, () => {
    f.rbox(f.b.m, -0.09, v1, 0.09, v1 + 0.044, Y0 + FLOOR_H * 0.96, 0.008, P.steel);
    f.flat(f.b.g, -0.082, v1 + 0.006, 0.082, v1 + 0.038, Y0 + FLOOR_H * 0.96 + 0.01, GLASS);
    f.box(s, 0.18, Y0, hv - 0.065, 0.1, 0.016, 0.024, wc(P.limestone[2]));
    if (hu >= 0.9 || hv >= 0.9) {
      f.box(s, u1 - 0.08, Y0, hv - 0.06, 0.065, 0.14, 0.03, DARK);
      if (on) f.face(f.b.e, u1 - 0.08, hv - 0.044, 0, 1, -0.02, 0.02, Y0 + 0.04, Y0 + 0.11, TICKER[0], 3.7, 0.002);
      for (const sgn of [-1, 1]) {
        const pu = sgn * (bu + 0.12);
        if (Math.abs(pu) < hu - 0.08) {
          f.box(s, pu, Y0, 0, 0.12, 0.024, 0.24, wc(P.limestone[1]));
          f.box(s, pu, Y0 + 0.024, 0, 0.1, 0.014, 0.2, wc(P.hedge));
        }
      }
    }
  });
}
