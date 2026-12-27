/**
 * AD5 round 7 (docs/features/building-variety.md): recycling, freight and parking designs. Lives in its own file so
 * industrial.ts keeps its base designs; registry.ts picks a design per lot with a stable hash and keeps the base design
 * part of the time.
 *
 *  recycling_center → scrap yard (era 2–3): a fenced yard of rusting scrap heaps worked by a timber derrick crane,
 *                     with a weighbridge and the yard office, and a lean-to sorting shed
 *                   → household drop-off centre (era 4–5): a split-level site where cars drive up a ramp onto a
 *                     railed deck and tip into the open skips lined up below, with bottle banks and a site cabin
 *  freight_depot    → goods shed (era 2–3): a long Victorian brick shed with the siding running through it under
 *                     arched ends, a ridge vent, a canopied loading platform, a hand crane and a wagon
 *                   → cross-dock (era 4–5): a long, low clad shed with a row of dock doors on both sides, semi-trailers
 *                     backed in, a gatehouse and lighting masts
 *  parking_garage   → motor garage (era 3–4): a 1930s Art Deco garage with ribbon openings to each deck, a rounded
 *                     corner, a tall lit sign fin, a ramp arch and a petrol forecourt
 *                   → park-and-ride (era 4–5): an open car park with bay lines, lighting columns and a bus shelter;
 *                     era 5 rows sit under solar carport canopies
 *
 * Merged vertex-coloured geometry only; fine props go through detail(); nothing is emissive when lot.lit is 0 or the
 * lot is abandoned / damaged; each design keeps a light with e >= 0.9 outside detail() so it reads at far zoom.
 * Repeated things (skips, cars, heaps, canopies) are capped, so a merged 4x4 lot does not draw four times as much.
 */
import type { GeoBatch } from '../geoKit.ts';
import { archFace } from './heroKit.ts';
import { strut } from './utilityVariants.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
  band,
  car,
  container,
  detail,
  fence,
  flagPole,
  pad,
  pick,
  pitchedRoof,
  rgb,
  seasonalLawnCol,
  shade,
  tintCol,
  weatherCol,
} from './kit.ts';
import { buildElevatedFreightViaduct, emitLotRailCurve, emitLotRailSegment, yardDress, yardPaint, yardShrub } from './industrial.ts';
import { type BuildingRot, resolveStationElevationMode } from '../../sim/stationAlignment.ts';
import { RAIL_SURFACE_HEAD_Y, collectLotRailSockets, toLocalSocket } from '../roads/railGeom.ts';
import { buildScaled, mergedLotScale } from './lotScale.ts';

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
    seed: lot.tx * k + lot.ty * 31,
  };
}

const Y0 = 0.008;
const LAMP = rgb('#ffe9b8');
const DARK = rgb('#26292e');
const RUST: RGB[] = ['#8a4a2e', '#7a5240', '#6e3f2a', '#94603f', '#5f5a52'].map(rgb);

/** Lamp that stays on steadily at night (e = 2.78); outside detail() so it shows at far zoom. */
function lamp(f: Frame, u: number, v: number, y: number, lit: number, col: RGB = LAMP): void {
  if (lit > 0) f.box(f.b.e, u, y, v, 0.018, 0.014, 0.018, col, { e: 2.78 });
}

/** Lighting column: a steel pole (not detail: it carries the night light) with a lamp head on top. */
function lightColumn(f: Frame, u: number, v: number, h: number, lit: number): void {
  f.box(f.b.m, u, Y0, v, 0.008, h, 0.008, P.steelDark);
  f.box(f.b.s, u, Y0 + h, v, 0.026, 0.008, 0.014, P.steelDark);
  lamp(f, u, v, Y0 + h - 0.012, lit);
}

/**
 * Paves only the part of a lot a design uses and lays grass verges round it, so a capped design on a merged lot sits
 * in a planted margin instead of a lot-wide void. The verges are separate pads beside the hardstand, never under it:
 * stacked pads would put two upward faces in one plane (z-fighting). On a lot the hardstand fills, this is one pad.
 */
export function hardstand(f: Frame, hu: number, hv: number, a0: number, b0: number, a1: number, b1: number, hard: RGB, grass: RGB = P.lawn): void {
  const U0 = -hu + 0.02, U1 = hu - 0.02, V0 = -hv + 0.02, V1 = hv - 0.02;
  a0 = Math.max(U0, a0); a1 = Math.min(U1, a1); b0 = Math.max(V0, b0); b1 = Math.min(V1, b1);
  if (a0 - U0 < 0.02) a0 = U0;
  if (U1 - a1 < 0.02) a1 = U1;
  if (b0 - V0 < 0.02) b0 = V0;
  if (V1 - b1 < 0.02) b1 = V1;
  pad(f, a0, b0, a1, b1, hard, 0, Y0);
  const gCol = seasonalLawnCol(grass);
  if (a0 > U0) pad(f, U0, V0, a0, V1, gCol, 0, Y0);
  if (a1 < U1) pad(f, a1, V0, U1, V1, gCol, 0, Y0);
  if (b0 > V0) pad(f, a0, V0, a1, b0, gCol, 0, Y0);
  if (b1 < V1) pad(f, a0, b1, a1, V1, gCol, 0, Y0);
}

/** Cheap deterministic 0..1 from integers. */
function h01(a: number, b: number): number {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Long-axis helpers: `l` runs along the lot's long side, `s` across it. When the long side is local v the axes are
 * swapped, which is a reflection, so only primitives that work out their own winding are offered (boxes, and faces
 * from an outward normal, with the tangent negated to match).
 */
interface Axes {
  longU: boolean;
  hL: number;
  hS: number;
  rb(bat: GeoBatch, l0: number, s0: number, l1: number, s1: number, y: number, h: number, col: RGB, opts?: { top?: RGB; e?: number }): void;
  bx(bat: GeoBatch, l: number, y: number, s: number, sl: number, sy: number, ss: number, col: RGB, opts?: { top?: RGB; e?: number }): void;
  fc(bat: GeoBatch, cl: number, cs: number, nl: number, ns: number, t0: number, t1: number, y0: number, y1: number, col: RGB, e?: number, off?: number): void;
  arch(bat: GeoBatch, cl: number, cs: number, nl: number, ns: number, tc: number, hw: number, y0: number, y1: number, col: RGB, e?: number, off?: number, seg?: number): void;
  /** Local (u, v) of a long-axis point. */
  uv(l: number, s: number): [number, number];
}

function axes(lot: Lot): Axes {
  const { f, hu, hv } = lot;
  const longU = hu >= hv;
  const uv = (l: number, s: number): [number, number] => (longU ? [l, s] : [s, l]);
  return {
    longU,
    hL: longU ? hu : hv,
    hS: longU ? hv : hu,
    uv,
    rb: (bat, l0, s0, l1, s1, y, h, col, opts) => (longU ? f.rbox(bat, l0, s0, l1, s1, y, h, col, opts) : f.rbox(bat, s0, l0, s1, l1, y, h, col, opts)),
    bx: (bat, l, y, s, sl, sy, ss, col, opts) => (longU ? f.box(bat, l, y, s, sl, sy, ss, col, opts) : f.box(bat, s, y, l, ss, sy, sl, col, opts)),
    fc: (bat, cl, cs, nl, ns, t0, t1, y0, y1, col, e = 0, off = 0) => {
      if (longU) f.face(bat, cl, cs, nl, ns, t0, t1, y0, y1, col, e, off);
      else f.face(bat, cs, cl, ns, nl, -t1, -t0, y0, y1, col, e, off);
    },
    arch: (bat, cl, cs, nl, ns, tc, hw, y0, y1, col, e = 0, off = 0.004, seg = 6) => {
      if (longU) archFace(f, bat, cl, cs, nl, ns, tc, hw, y0, y1, col, e, off, seg);
      else archFace(f, bat, cs, cl, ns, nl, -tc, hw, y0, y1, col, e, off, seg);
    },
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Scrap yard (recycling, era 2–3)                                                             */
/* ------------------------------------------------------------------------------------------ */
/**
 * Scrap merchant's yard: a beaten-earth yard behind a board fence, two or three rusting heaps of scrap, a timber
 * derrick crane (mast, raking boom and a hanging grab) working them, a weighbridge plate by the gate with the yard
 * office, and a lean-to shed where rags and metals are sorted.
 */
export function buildScrapYard(lot: Lot): void {
  // tuned for 1x1: on a merged lot the whole design scales up instead of sitting in a corner (lotScale.ts)
  buildScaled(lot, mergedLotScale(lot), buildScrapYardAt);
}

function buildScrapYardAt(lot: Lot): void {
  const { f, s, m, lit, wc, seed, boarded } = ctx(lot, 101);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9d8463')), 0, Y0);
  const board = wc(lot.era >= 3 ? rgb('#6b665e') : P.timber);
  fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.05, board, 0.2, Y0);

  // yard office and weighbridge by the gate (front, +u side of the opening)
  const ou = Math.min(hu - 0.14, 0.3), ov = hv - 0.16;
  const brick = wc(tintCol(lot, pick(P.bricks, r(901)), 902, 0.7));
  f.rbox(s, ou - 0.07, ov - 0.06, ou + 0.07, ov + 0.06, Y0, 0.075, brick);
  f.gable(s, ou, Y0 + 0.075, ov, 0.15, 0.13, 0.05, wc(P.slate), true, 0.012);
  f.face(s, ou, ov + 0.06, 0, 1, -0.05, -0.022, Y0, Y0 + 0.06, wc(P.door), 0, 0.003);
  f.face(s, ou, ov + 0.06, 0, 1, 0.005, 0.045, Y0 + 0.03, Y0 + 0.06, P.winDay, 0, 0.003);
  lamp(f, ou + 0.03, ov + 0.07, Y0 + 0.068, lit);
  f.rbox(m, -0.08, hv - 0.2, 0.08, hv - 0.06, Y0, 0.006, P.steelDark);

  // lean-to sorting shed against the back fence
  const shU0 = -hu + 0.06, shU1 = Math.min(hu - 0.06, shU0 + 0.42), shV0 = -hv + 0.05, shV1 = shV0 + 0.13;
  for (const pu of [shU0 + 0.01, (shU0 + shU1) / 2, shU1 - 0.01]) f.box(m, pu, Y0, shV1 - 0.01, 0.01, 0.075, 0.01, wc(P.timber));
  f.rbox(s, shU0, shV0, shU1, shV0 + 0.012, Y0, 0.1, board);
  // sloping corrugated roof from the back wall down to the posts
  const roofCol = wc(rgb('#a2603f'));
  f.quad(s, [shU0, Y0 + 0.085, shV1 + 0.01], [shU1, Y0 + 0.085, shV1 + 0.01], [shU1, Y0 + 0.11, shV0], [shU0, Y0 + 0.11, shV0], roofCol);
  f.quad(s, [shU0, Y0 + 0.11, shV0], [shU1, Y0 + 0.11, shV0], [shU1, Y0 + 0.085, shV1 + 0.01], [shU0, Y0 + 0.085, shV1 + 0.01], shade(roofCol, 0.7));
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.box(s, shU0 + 0.07 + i * 0.09, Y0, shV0 + 0.06, 0.05, 0.04, 0.045, wc(pick([P.woodLight, P.hvac, P.thatch], h01(seed, i))));
  });

  // scrap heaps: low irregular hipped mounds, at most three
  // two heaps on a 1-wide lot, three from 2-wide up: a fixed count, so a merged 4x4 yard is not a field of heaps
  // (0.7, not 0.75: a merged 2x2 builds on a 1.43-wide virtual lot, see lotScale.ts)
  const nHeaps = hu >= 0.7 ? 3 : 2;
  const heapZoneU0 = -hu + 0.1, heapZoneU1 = Math.min(hu - 0.1, ou - 0.12);
  const hv0 = shV1 + 0.1;
  for (let i = 0; i < nHeaps; i++) {
    const hu0 = heapZoneU0 + ((heapZoneU1 - heapZoneU0) * (i + 0.5)) / nHeaps;
    const hvc = hv0 + 0.05 + 0.1 * h01(seed + i, 3);
    const sz = 0.17 + 0.06 * h01(seed, i);
    const col = wc(pick(RUST, h01(seed + i, 7)));
    f.hip(s, hu0, Y0, hvc, sz, sz * 0.8, 0.09 + 0.05 * h01(seed + i, 1), col);
    detail(f, () => {
      for (let k = 0; k < 3; k++) {
        f.box(m, hu0 + (h01(seed + i, k + 20) - 0.5) * sz * 0.7, Y0, hvc + (h01(seed + k, i + 30) - 0.5) * sz * 0.5, 0.022, 0.012 + 0.012 * k, 0.03, wc(pick(RUST, h01(i, k))));
      }
    });
  }

  // timber derrick crane: mast, a raking boom over the heaps and a grab on its fall
  const mu = heapZoneU0 + 0.02, mv = hv0 + 0.02;
  const mastH = 0.3;
  const mast = wc(lot.era >= 3 ? P.steelDark : P.timber);
  f.box(s, mu, Y0, mv, 0.024, 0.02, 0.024, wc(P.concrete[2]));
  f.box(m, mu, Y0 + 0.02, mv, 0.014, mastH, 0.014, mast);
  const tipU = Math.min(heapZoneU1 - 0.02, mu + 0.34), tipY = Y0 + mastH * 0.78, tipV = mv + 0.12;
  strut(f, m, [mu, Y0 + 0.06, mv], [tipU, tipY, tipV], 0.006, mast);
  detail(f, () => {
    strut(f, m, [mu, Y0 + 0.02 + mastH, mv], [tipU, tipY, tipV], 0.0018, P.steelDark);
    for (const [gu, gv] of [[mu - 0.12, mv - 0.06], [mu + 0.04, mv - 0.1]] as const) strut(f, m, [mu, Y0 + 0.02 + mastH, mv], [Math.max(-hu + 0.04, gu), Y0, Math.max(-hv + 0.04, gv)], 0.0015, P.steelDark);
    if (!boarded) {
      f.box(m, tipU, tipY - 0.08, tipV, 0.003, 0.08, 0.003, P.steelDark);
      f.box(m, tipU, tipY - 0.1, tipV, 0.03, 0.02, 0.03, P.steelDark);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Household drop-off centre (recycling, era 4–5)                                              */
/* ------------------------------------------------------------------------------------------ */
const SKIP_COLS: RGB[] = ['#2f6f4f', '#2f5f9c', '#c9a23a', '#8c3a2f', '#5a6470'].map(rgb);
const BANK_COLS: RGB[] = ['#3d8a52', '#2f5f9c', '#7a5a3c'].map(rgb);

/**
 * Household waste and recycling centre ("the tip"): a raised deck along the back, reached by a ramp, with railings
 * where cars pull up and people tip into the open skips lined up below it; a row of bottle banks, a site cabin and a
 * floodlight by the gate.
 */
export function buildDropOffCentre(lot: Lot): void {
  // tuned for 1x1: on a merged lot the whole design scales up instead of sitting in a corner (lotScale.ts)
  buildScaled(lot, mergedLotScale(lot), buildDropOffCentreAt);
}

function buildDropOffCentreAt(lot: Lot): void {
  const { f, s, m, lit, wc, seed, boarded } = ctx(lot, 103);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#767a80')), 0, Y0);
  yardDress(lot, true, Y0);
  fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.04, wc(rgb('#3f6b4a')), 0.24, Y0);

  // the deck: capped at 1.2 long so a big lot gets more yard, not more skips
  const dU0 = -Math.min(hu - 0.08, 0.6), dU1 = -dU0;
  const deckV0 = -hv + 0.06, deckV1 = Math.min(deckV0 + 0.22, hv - 0.35);
  const deckH = 0.05;
  const concrete = wc(P.concrete[1]);
  f.rbox(s, dU0, deckV0, dU1, deckV1, Y0, deckH, concrete, { top: wc(P.asphalt) });
  // ramp up to the deck along its -u end (a sloping slab with its two side faces)
  const rU0 = dU0, rU1 = dU0 + 0.09, rV0 = deckV1, rV1 = Math.min(hv - 0.12, deckV1 + 0.24);
  const ty = Y0 + deckH;
  f.quad(s, [rU0, Y0 + 0.001, rV1], [rU1, Y0 + 0.001, rV1], [rU1, ty, rV0], [rU0, ty, rV0], shade(concrete, 0.95));
  f.quad(s, [rU1, Y0, rV1], [rU1, Y0, rV0], [rU1, ty, rV0], [rU1, Y0 + 0.001, rV1], shade(concrete, 0.82));
  f.quad(s, [rU0, Y0, rV0], [rU0, Y0, rV1], [rU0, Y0 + 0.001, rV1], [rU0, ty, rV0], shade(concrete, 0.82));
  detail(f, () => {
    // railing along the deck edge, broken above each skip
    f.rbox(m, rU1 + 0.01, deckV1 - 0.006, dU1, deckV1 - 0.002, ty, 0.03, wc(P.yellow));
  });

  // skips below the deck edge: open-topped (dark top), at most five
  const n = Math.max(2, Math.min(5, Math.floor((dU1 - rU1 - 0.02) / 0.14)));
  const sw = (dU1 - rU1 - 0.02) / n;
  for (let i = 0; i < n; i++) {
    const su = rU1 + 0.02 + (i + 0.5) * sw;
    const col = wc(SKIP_COLS[(i + seed) % SKIP_COLS.length]);
    f.box(m, su, Y0, deckV1 + 0.045, sw * 0.8, 0.042, 0.07, col, { top: shade(col, 0.35) });
    detail(f, () => f.face(s, su, deckV1, 0, 1, -sw * 0.25, sw * 0.25, ty - 0.004, ty + 0.025, P.white, 0, 0.004));
  }
  // a car unloading on the deck
  if (!boarded) car(f, (rU1 + dU1) / 2, (deckV0 + deckV1) / 2, true, pick(P.cars, r(911)), ty);

  // site cabin and bottle banks near the gate (+ cabin roof cap, door, domed bank caps & tipping wheel stop)
  const cu = Math.min(hu - 0.14, 0.32), cv = hv - 0.16;
  f.rbox(s, cu - 0.08, cv - 0.04, cu + 0.08, cv + 0.04, Y0, 0.06, wc(rgb('#c9ccd0')));
  f.face(s, cu, cv + 0.04, 0, 1, -0.05, 0.02, Y0 + 0.028, Y0 + 0.048, P.winDay, 0, 0.003);
  for (let i = 0; i < 3; i++) f.cyl(s, -0.2 + i * 0.07, Y0, hv - 0.14, 0.026, 0.05, wc(BANK_COLS[i]), 8);
  detail(f, () => {
    f.rbox(s, cu - 0.084, cv - 0.044, cu + 0.084, cv + 0.044, Y0 + 0.06, 0.008, wc(P.steelDark));
    f.face(s, cu, cv + 0.04, 0, 1, 0.032, 0.062, Y0, Y0 + 0.05, wc(P.door), 0, 0.003);
    for (let i = 0; i < 3; i++) f.cyl(s, -0.2 + i * 0.07, Y0 + 0.05, hv - 0.14, 0.024, 0.01, shade(wc(BANK_COLS[i]), 0.85), 6, 0.006);
    f.rbox(s, rU1 + 0.02, deckV1 - 0.024, dU1 - 0.02, deckV1 - 0.012, ty, 0.008, wc(P.concrete[0]));
  });
  lightColumn(f, cu + 0.1, cv - 0.06, 0.17, lit);
}

/* ------------------------------------------------------------------------------------------ */
/* Goods shed (freight, era 2–3)                                                               */
/* ------------------------------------------------------------------------------------------ */
/**
 * Victorian railway goods shed: a long brick shed with the siding running right through it under round-arched end
 * openings, round-arched windows down both sides, a slate roof with a raised ridge vent, a timber loading platform
 * under a canopy along one side, a hand crane in the yard and a wagon standing half out of the shed.
 */
export function buildGoodsShed(lot: Lot): void {
  const elevMode = resolveStationElevationMode(
    lot.tiles,
    lot.tx,
    lot.ty,
    lot.w,
    lot.h,
    lot.f.rot as BuildingRot
  );
  if (elevMode !== 'ground') {
    buildElevatedFreightViaduct(lot, elevMode);
    return;
  }
  const { f, s, m, lit, wc, seed } = ctx(lot, 107);
  const { r } = lot;
  const A = axes(lot);
  const { hL, hS } = A;
  pad(f, -lot.hu + 0.02, -lot.hv + 0.02, lot.hu - 0.02, lot.hv - 0.02, wc(rgb('#ab9b80')), 0, Y0);

  const railSidePos = A.longU ? lot.railSides[0] : lot.railSides[1];
  const railSideNeg = A.longU ? lot.railSides[2] : lot.railSides[3];
  const platSide = railSidePos && !railSideNeg ? -1 : 1;

  const sockets = collectLotRailSockets(lot.tiles, lot.tx, lot.ty, lot.w, lot.h).map((sock) => {
    const loc = toLocalSocket(sock, f.cx, f.cz, f.Ux, f.Uz, f.Vx, f.Vz);
    return {
      l: A.longU ? loc.u : loc.v,
      s: A.longU ? loc.v : loc.u,
      ol: A.longU ? loc.ou : loc.ov,
      os: A.longU ? loc.ov : loc.ou,
    };
  });
  const hasNegEnd = sockets.some((k) => k.ol < -0.5);
  const hasPosEnd = sockets.some((k) => k.ol > 0.5);
  const sideSockets = sockets.filter((k) => Math.abs(k.os) > 0.5);

  // Standard-gauge siding centered at ts = 0.0 (aligns directly with ±hL end sockets)
  const ts = 0;
  const ballastCol = wc(P.gravel);
  const tieCol = wc(P.timber);
  const lStart = hasNegEnd ? -hL : -hL + 0.03;
  const lEnd = hasPosEnd ? hL : hL - 0.03;
  emitLotRailSegment(f, ...A.uv(lStart, ts), ...A.uv(lEnd, ts), Y0, {
    ballastCol,
    tieCol,
    tieSpacing: 0.12,
  });

  // Shorten the brick shed & loading platform when long-side sockets are present so turnouts route cleanly in open end yards
  const sL = sideSockets.length > 0 ? Math.min(0.4, hL - 0.36) : Math.min(hL - 0.16, 0.6);

  // Connect any long-side rail sockets perpendicularly into the open end yard (|l| > sL) before merging onto ts = 0.0
  for (const ks of sideSockets) {
    const sEdge = ks.os > 0 ? hS : -hS;
    const dirS = ks.os > 0 ? -1 : 1;
    const signL = ks.l >= 0 ? 1 : -1;
    const sClear = sEdge + dirS * 0.2;
    const midL = signL * Math.max(Math.abs(ks.l) + 0.14, sL + 0.24);
    const inflectL = midL + signL * 0.13;
    const inflectS = sClear * 0.5;
    const joinL = Math.min(hL - 0.06, Math.abs(inflectL) + 0.17) * signL;
    emitLotRailCurve(
      f,
      A.uv(ks.l, sEdge),
      A.uv(ks.l, sClear),
      A.uv(midL, sClear),
      Y0,
      { ballastCol, tieCol, tieSpacing: 0.12 },
      4
    );
    emitLotRailCurve(
      f,
      A.uv(midL, sClear),
      A.uv(midL + signL * 0.08, sClear),
      A.uv(inflectL, inflectS),
      Y0,
      { ballastCol, tieCol, tieSpacing: 0.12 },
      3
    );
    emitLotRailCurve(
      f,
      A.uv(inflectL, inflectS),
      A.uv(inflectL + signL * 0.05, ts),
      A.uv(joinL, ts),
      Y0,
      { ballastCol, tieCol, tieSpacing: 0.12 },
      3
    );
  }

  // the shed straddles the ts = 0.0 siding over the middle of the lot
  const s0 = platSide > 0 ? -0.13 : -0.15;
  const s1 = platSide > 0 ? 0.15 : 0.13;
  const brick = wc(tintCol(lot, pick(P.bricks, r(921)), 922, 0.7));
  const stone = wc(P.limestone[2]);
  const wallH = 0.19;
  A.rb(s, -sL, s0, sL, s1, Y0, wallH, brick);
  band(f, ...(A.longU ? [-sL, s0, sL, s1] : [s0, -sL, s1, sL]) as [number, number, number, number], Y0, 0.016, 0.004, shade(brick, 0.85));
  // widened arched ends where standard-gauge track passes through cleanly, round-arched windows down the sides
  for (const e of [-1, 1]) {
    A.arch(s, e * sL, ts, e, 0, 0, 0.098, Y0, Y0 + 0.16, stone, 0, 0.005, 6);
    A.arch(s, e * sL, ts, e, 0, 0, 0.082, Y0, Y0 + 0.145, DARK, 0, 0.008, 6);
  }
  const bays = Math.max(3, Math.min(8, Math.round((2 * sL) / 0.14)));
  const bw = (2 * sL) / bays;
  for (const side of [-1, 1]) {
    const sc = side > 0 ? s1 : s0;
    for (let i = 0; i < bays; i++) {
      const tc = -sL + (i + 0.5) * bw;
      const on = lit > 0 && h01(seed + i, side + 2) < 0.5;
      // the side faces run along l; their tangent points along -l for the +s side and +l for the -s side
      A.arch(on ? f.b.g : s, 0, sc, 0, side, side > 0 ? -tc : tc, Math.min(0.024, bw * 0.25), Y0 + 0.05, Y0 + 0.13, on ? rgb('#4b5660') : P.winDay, on ? 0.195 : 0, 0.004, 4);
    }
  }
  // slate roof along the shed, with a raised ridge vent
  const [ru0, rv0] = A.uv(-sL, s0), [ru1, rv1] = A.uv(sL, s1);
  const roofCol = wc(rgb('#607082'));
  const ridgeY = pitchedRoof(f, Math.min(ru0, ru1), Math.min(rv0, rv1), Math.max(ru0, ru1), Math.max(rv0, rv1), Y0 + wallH, 0.08, roofCol, {
    kind: 'gable',
    ridgeU: A.longU,
    overhang: 0.016,
    gableWall: brick,
    trim: wc(P.steelDark),
  });
  const sc = (s0 + s1) / 2;
  A.rb(s, -sL * 0.7, sc - 0.02, sL * 0.7, sc + 0.02, ridgeY - 0.012, 0.03, shade(roofCol, 0.9));
  const [vu, vv] = A.uv(0, sc);
  f.gable(s, vu, ridgeY + 0.018, vv, A.longU ? sL * 1.44 : 0.06, A.longU ? 0.06 : sL * 1.44, 0.022, roofCol, A.longU, 0.006);

  // loading platform with a canopy on platSide
  const pS0 = platSide > 0 ? s1 + 0.004 : Math.max(-hS + 0.04, s0 - 0.1);
  const pS1 = platSide > 0 ? Math.min(hS - 0.04, s1 + 0.1) : s0 - 0.004;
  const postS = platSide > 0 ? pS1 - 0.012 : pS0 + 0.012;
  A.rb(s, -sL, pS0, sL, pS1, Y0, 0.03, wc(P.wood), { top: wc(P.woodLight) });
  const cy = Y0 + 0.115;
  A.rb(s, -sL, pS0, sL, pS1, cy, 0.008, wc(rgb('#8a8f94')));
  for (const pl of [-sL + 0.03, 0, sL - 0.03]) A.bx(m, pl, Y0 + 0.03, postS, 0.008, cy - Y0 - 0.03, 0.008, P.steelDark);
  const [lu, lv] = A.uv(sL * 0.5, postS);
  lamp(f, lu, lv, cy - 0.016, lit);
  detail(f, () => {
    for (let i = 0; i < 3; i++) A.bx(s, -sL * 0.6 + i * 0.08, Y0 + 0.03, (pS0 + pS1) / 2, 0.04, 0.03, 0.04, wc(pick([P.woodLight, P.wood, P.thatch], h01(seed, i))));
  });

  // a wagon on an unconnected end of the siding (wheels sitting on RAIL_SURFACE_HEAD_Y = 0.062)
  const wagonEnd = !hasPosEnd ? 1 : !hasNegEnd ? -1 : 0;
  if (wagonEnd !== 0) {
    const wl = wagonEnd * (sL + 0.03);
    if (Math.abs(wl) + 0.12 < hL - 0.03) {
      A.bx(s, wl, RAIL_SURFACE_HEAD_Y + 0.014, ts, 0.2, 0.06, 0.068, wc(rgb('#6b4a32')), { top: wc(rgb('#7d848c')) });
      detail(f, () => {
        for (const o of [-0.065, 0.065]) A.bx(m, wl + o, RAIL_SURFACE_HEAD_Y, ts, 0.03, 0.016, 0.06, P.steelDark);
      });
    }
  }
  // hand crane in the yard at the other end (kept clear of side-socket turnouts at |l| >= 0.64)
  const cl = sideSockets.length > 0 ? (wagonEnd >= 0 ? -(sL + 0.12) : sL + 0.12) : wagonEnd >= 0 ? -hL + 0.12 : hL - 0.12;
  if (Math.abs(cl) > sL + 0.06 && !sideSockets.some((k) => k.l * cl > 0 && Math.abs(k.l - cl) < 0.18)) {
    const cs = platSide > 0 ? Math.min(hS - 0.1, s1) : Math.max(-hS + 0.1, s0);
    const [cu, cv] = A.uv(cl, cs);
    f.cyl(m, cu, Y0, cv, 0.012, 0.16, wc(P.steelDark), 6);
    const [ju, jv] = A.uv(cl + (cl < 0 ? 0.12 : -0.12), cs);
    strut(f, m, [cu, Y0 + 0.04, cv], [ju, Y0 + 0.16, jv], 0.005, wc(P.steelDark));
    detail(f, () => {
      f.box(s, cu, Y0, cv, 0.036, 0.016, 0.036, stone);
      strut(f, m, [cu, Y0 + 0.155, cv], [ju, Y0 + 0.16, jv], 0.0025, P.steel);
    });
  }
  // Merged 2x2+ yard apron staging pallets & verge trees (never colliding with rail sockets)
  if ((lot.hu >= 0.9 || lot.hv >= 0.9) && !(lot.abandoned || lot.damaged || lot.scorched)) {
    detail(f, () => {
      const stageS = platSide > 0 ? Math.min(hS - 0.12, s1 + 0.24) : Math.max(-hS + 0.12, s0 - 0.24);
      if (Math.abs(stageS) > Math.max(Math.abs(s0), Math.abs(s1)) + 0.08 && !sideSockets.some((k) => Math.abs(k.l) < 0.25)) {
        for (let i = 0; i < 3; i++) {
          A.bx(s, -0.22 + i * 0.16, Y0, stageS, 0.09, 0.036, 0.06, wc(pick([P.woodLight, P.wood, rgb('#9c7a54')], h01(seed + 7, i))));
        }
      }
      const [tu, tv] = A.uv(-hL + 0.08, -hS + 0.08);
      if (!sideSockets.some((k) => Math.abs(k.l - (-hL + 0.08)) < 0.2)) {
        f.tree(tu, tv, 0.36, h01(seed, 31), false, Y0);
      }
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Cross-dock (freight, era 4–5)                                                               */
/* ------------------------------------------------------------------------------------------ */
const CLAD: RGB[] = ['#c9d1d4', '#b9c0c4', '#d8d6cf', '#9fb0bd'].map(rgb);

/**
 * Road-haulage & intermodal cross-dock: a long, narrow clad shed with dock doors on each long side, semi-trailers
 * backed onto the road yard, and a standard-gauge rail siding along the opposite yard edge.
 */
export function buildCrossDock(lot: Lot): void {
  const elevMode = resolveStationElevationMode(
    lot.tiles,
    lot.tx,
    lot.ty,
    lot.w,
    lot.h,
    lot.f.rot as BuildingRot
  );
  if (elevMode !== 'ground') {
    buildElevatedFreightViaduct(lot, elevMode);
    return;
  }
  const { f, s, m, lit, wc, seed, boarded } = ctx(lot, 109);
  const { r } = lot;
  const A = axes(lot);
  const { hL, hS } = A;
  pad(f, -lot.hu + 0.02, -lot.hv + 0.02, lot.hu - 0.02, lot.hv - 0.02, wc(rgb('#737982')), 0, Y0);
  // a painted lane line and one bush: the dock sits close to its triangle budget
  yardPaint(f, -lot.hu * 0.5, lot.hv - 0.116, lot.hu * 0.5, lot.hv - 0.104, Y0, wc(rgb('#e8bf35')));
  detail(f, () => yardShrub(f, -lot.hu + 0.07, lot.hv - 0.066, Y0, 0.034, wc(rgb('#4a8a3c'))));

  const railSidePos = A.longU ? lot.railSides[0] : lot.railSides[1];
  const railSideNeg = A.longU ? lot.railSides[2] : lot.railSides[3];
  const railSign = railSidePos && !railSideNeg ? 1 : -1;

  const sockets = collectLotRailSockets(lot.tiles, lot.tx, lot.ty, lot.w, lot.h).map((sock) => {
    const loc = toLocalSocket(sock, f.cx, f.cz, f.Ux, f.Uz, f.Vx, f.Vz);
    return {
      l: A.longU ? loc.u : loc.v,
      s: A.longU ? loc.v : loc.u,
      ol: A.longU ? loc.ou : loc.ov,
      os: A.longU ? loc.ov : loc.ou,
    };
  });
  const hasConnectedRail = sockets.length > 0;
  const endSockets = sockets.filter((k) => Math.abs(k.ol) > 0.5);
  const sameSideSockets = sockets.filter((k) => Math.abs(k.os) > 0.5 && k.os * railSign > 0);
  const oppSideSockets = sockets.filter((k) => Math.abs(k.os) > 0.5 && k.os * railSign < 0);
  const sL = endSockets.length > 0 || oppSideSockets.length > 0 ? Math.min(0.4, hL - 0.36) : Math.min(hL - 0.1, 0.8);

  // Standard-gauge rail loading siding along s = railSign * 0.28 (sleepers & spurs gated on connected rail to preserve <300/250 baseline budget)
  const railS = railSign * Math.min(0.28, hS * 0.56);
  const ballastCol = wc(P.gravel);
  const tieCol = wc(P.timber);
  emitLotRailSegment(f, ...A.uv(-hL + 0.03, railS), ...A.uv(hL - 0.03, railS), Y0, {
    sleepers: hasConnectedRail,
    ballastHalfW: 0.1,
    ballastCol,
    tieCol,
  });
  if (hasConnectedRail) {
    const curveOpts = { ballastHalfW: 0.1, ballastCol, tieCol };
    for (const ks of endSockets) {
      const endL = ks.ol > 0 ? hL : -hL;
      const dirL = ks.ol > 0 ? -1 : 1;
      emitLotRailCurve(f, A.uv(endL, ks.s), A.uv(endL + dirL * 0.24, ks.s), A.uv(endL + dirL * 0.46, railS), Y0, curveOpts, 3);
    }
    for (const ks of sameSideSockets) {
      const sEdge = ks.os > 0 ? hS : -hS;
      const dirL = ks.l >= 0 ? -1 : 1;
      const joinL = Math.max(-hL + 0.16, Math.min(hL - 0.16, ks.l + dirL * 0.4));
      emitLotRailCurve(f, A.uv(ks.l, sEdge), A.uv(ks.l, railS), A.uv(joinL, railS), Y0, curveOpts, 4);
    }
    for (const ks of oppSideSockets) {
      const sEdge = ks.os > 0 ? hS : -hS;
      const dirS = ks.os > 0 ? -1 : 1;
      const signL = ks.l >= 0 ? 1 : -1;
      const sClear = sEdge + dirS * 0.14;
      const turnL = signL * Math.max(Math.abs(ks.l) + 0.16, sL + 0.26);
      const endTurnL = Math.min(hL - 0.16, Math.abs(turnL) + 0.18) * signL;
      const joinL = signL * Math.max(sL + 0.2, Math.abs(endTurnL) - 0.24);
      emitLotRailCurve(f, A.uv(ks.l, sEdge), A.uv(ks.l, sClear), A.uv(turnL, sClear), Y0, curveOpts, 4);
      emitLotRailCurve(f, A.uv(turnL, sClear), A.uv(endTurnL, sClear), A.uv(endTurnL, 0), Y0, curveOpts, 3);
      emitLotRailCurve(f, A.uv(endTurnL, 0), A.uv(endTurnL, railS), A.uv(joinL, railS), Y0, curveOpts, 3);
    }
  }

  const sw = Math.min(0.12, hS * 0.26);
  const clad = wc(tintCol(lot, pick(CLAD, r(931)), 932, 0.5));
  const fascia = wc(pick(P.awnings, r(933)));
  const H = 0.12;
  A.rb(s, -sL, -sw, sL, sw, Y0, H, clad, { top: wc(P.flatRoof[1]) });
  A.rb(s, -sL - 0.003, -sw - 0.003, sL + 0.003, sw + 0.003, Y0 + H - 0.018, 0.016, fascia);
  // lean rooftop skylight monitor + HVAC box (constant count inside detail() to respect 300/250 budget & 1.1x cap)
  detail(f, () => {
    A.rb(f.b.g, -sL * 0.55, -sw * 0.3, sL * 0.55, sw * 0.3, Y0 + H, 0.012, rgb('#6f8896'), lit > 0 ? { e: 2.28 } : {});
    A.bx(m, sL * 0.72, Y0 + H, 0, 0.06, 0.024, 0.05, P.steelDark);
  });

  // dock doors on both long sides; trailers backed onto the non-rail side (-railSign)
  const nDoors = Math.max(4, Math.min(9, Math.round((2 * sL) / 0.12)));
  const dw = (2 * sL) / nDoors;
  for (const side of [-1, 1]) {
    for (let i = 0; i < nDoors; i++) {
      const tc = -sL + (i + 0.5) * dw;
      A.fc(s, 0, side * sw, 0, side, (side > 0 ? -tc : tc) - dw * 0.3, (side > 0 ? -tc : tc) + dw * 0.3, Y0 + 0.012, Y0 + 0.075, rgb('#3c434d'), 0, 0.004);
    }
  }
  const truckSign = -railSign;
  if (!boarded) {
    const tL = 0.2, tS = 0.05;
    for (let i = 0; i < nDoors; i++) {
      if (h01(seed + i, 4) > 0.45) continue;
      const tc = -sL + (i + 0.5) * dw;
      const sDist = sw + 0.006 + tL / 2;
      if (sDist + tL / 2 > hS - 0.03) break;
      const s0 = truckSign * sDist;
      A.bx(s, tc, Y0 + 0.014, s0, tS, 0.062, tL, wc(pick([P.white, rgb('#d8d6cf'), rgb('#8a8f94')], h01(seed, i))));
      detail(f, () => A.bx(m, tc, Y0, s0 + truckSign * tL * 0.3, tS * 0.9, 0.014, 0.05, P.steelDark));
    }
  }
  // gatehouse on the truck side and lighting masts clear of the rail siding
  const gl = oppSideSockets.length > 0 ? 0 : -sL - 0.05;
  if (gl > -hL + 0.06) {
    const gateS = truckSign * (oppSideSockets.length > 0 ? hS - 0.06 : hS - 0.1);
    A.bx(s, gl, Y0, gateS, 0.06, 0.05, 0.06, clad);
    detail(f, () => A.bx(m, gl + 0.06, Y0 + 0.03, gateS + truckSign * 0.02, 0.08, 0.006, 0.006, wc(P.red)));
  }
  const mastS = railSign * Math.min(hS - 0.05, Math.max(sw + 0.05, Math.abs(railS) + 0.14));
  for (const ml of [-sL * 0.6, sL * 0.6]) {
    const [mu, mv] = A.uv(ml, mastS);
    lightColumn(f, mu, mv, 0.24, lit);
  }
  // Merged yard lane striping (2x1/1x2/2x2+) & perimeter staging crates (2x2+) on the truck apron
  if ((lot.hu >= 0.9 || lot.hv >= 0.9) && !boarded) {
    detail(f, () => {
      const stripS = truckSign * Math.min(hS - 0.08, sw + 0.28);
      if (Math.abs(stripS) > sw + 0.22) {
        for (let i = -1; i <= 1; i++) {
          const [u0, v0] = A.uv(i * 0.28 - 0.055, stripS - 0.006);
          const [u1, v1] = A.uv(i * 0.28 + 0.055, stripS + 0.006);
          f.flat(s, Math.min(u0, u1), Math.min(v0, v1), Math.max(u0, u1), Math.max(v0, v1), Y0 + 0.002, P.white);
        }
      }
      if (lot.hu >= 0.9 && lot.hv >= 0.9) {
        const [cu, cv] = A.uv(sL - 0.08, truckSign * (hS - 0.09));
        f.box(s, cu, Y0, cv, 0.07, 0.036, 0.05, wc(rgb('#c27d4e')));
      }
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Art Deco motor garage (parking, era 3–4)                                                    */
/* ------------------------------------------------------------------------------------------ */
const DECO_STUCCO: RGB[] = ['#efe3c9', '#e9d9b8', '#f1e6d2', '#e4d6bd'].map(rgb);
const DECO_ACCENT: RGB[] = ['#2f6f6a', '#8c3a2f', '#2f4a7a', '#c08f3a'].map(rgb);

/**
 * 1930s Art Deco motor garage: a cream stucco multi-deck garage with long ribbon openings to each deck, coloured
 * speed-line bands, a rounded front corner, a stepped parapet, a tall sign fin that glows at night, a ramp arch on the
 * street and a petrol forecourt beside it.
 */
export function buildDecoGarage(lot: Lot): void {
  const { f, s, m, lit, wc, seed } = ctx(lot, 113);
  const { hu, hv, r } = lot;

  const bu = Math.min(hu - 0.07, 0.42), bv = Math.min(hv - 0.1, 0.38);
  const u0 = -hu + 0.07, u1 = u0 + 2 * bu, v1 = hv - 0.1, v0 = v1 - 2 * bv;
  const stucco = wc(tintCol(lot, pick(DECO_STUCCO, r(941)), 942, 0.5));
  const accent = wc(pick(DECO_ACCENT, r(943)));
  const decks = Math.min(4, 2 + Math.max(0, lot.level - 1));
  const dH = 0.082;
  const H = decks * dH + 0.03;
  const R = 0.06;
  // forecourt capped beside the garage; paving only round them, grass verges beyond on merged lots
  const fcU0 = u1 + 0.05, fcU1 = Math.min(hu - 0.06, u1 + 0.42);
  hardstand(f, hu, hv, u0 - 0.05, v0 - 0.1, fcU1 + 0.05, hv, wc(P.paving), wc(P.lawn));
  f.rbox(s, u0, v0, u1 - R, v1, Y0, H, stucco, { top: wc(rgb('#838890')) });
  f.rbox(s, u1 - R, v0, u1, v1 - R, Y0, H, stucco, { top: wc(rgb('#838890')) });
  const bayW = (u1 - u0 - 0.24) / 4;
  for (let i = 0; i <= 4; i++) yardPaint(f, u0 + 0.18 + i * bayW - 0.004, v0 + 0.05, u0 + 0.18 + i * bayW + 0.004, v0 + 0.2, Y0 + H, wc(rgb('#e8e2cf')));
  detail(f, () => {
    for (const [i, col] of [rgb('#c8564a'), rgb('#3f78ad')].entries()) {
      const cu = u0 + 0.18 + (i * 2 + 0.5) * bayW;
      f.box(s, cu, Y0 + H, v0 + 0.125, bayW * 0.55, 0.026, 0.1, wc(col), { top: shade(wc(col), 1.12) });
      f.box(s, cu, Y0 + H + 0.026, v0 + 0.115, bayW * 0.5, 0.018, 0.05, wc(rgb('#dfe6ec')));
    }
  });
  // the corner drum stops 2 mm short of the roof: its cap would otherwise share the roof slabs' plane (z-fighting)
  f.cyl(s, u1 - R, Y0, v1 - R, R, H - 0.002, stucco, 10);

  // ribbon openings to each deck on the front and street side (dark, with a lit strip at night)
  for (let k = 0; k < decks; k++) {
    const y0 = Y0 + 0.03 + k * dH, y1 = y0 + dH * 0.45;
    const on = lit > 0 && k > 0;
    f.face(s, (u0 + u1 - R) / 2, v1, 0, 1, -(u1 - R - u0) / 2 + 0.03, (u1 - R - u0) / 2 - 0.01, y0, y1, DARK, 0, 0.004);
    f.face(s, u1, (v0 + v1 - R) / 2, 1, 0, -(v1 - R - v0) / 2 + 0.01, (v1 - R - v0) / 2 - 0.03, y0, y1, DARK, 0, 0.004);
    if (on) f.face(f.b.e, (u0 + u1 - R) / 2, v1, 0, 1, -(u1 - R - u0) / 2 + 0.05, (u1 - R - u0) / 2 - 0.03, y1 - 0.01, y1 - 0.004, rgb('#ffe1a8'), 2.58, 0.006);
  }
  // speed-line bands at the top, wrapping the corner
  for (const by of [H - 0.012, H - 0.024]) {
    f.face(s, (u0 + u1 - R) / 2, v1, 0, 1, -(u1 - R - u0) / 2, (u1 - R - u0) / 2, Y0 + by, Y0 + by + 0.006, accent, 0, 0.003);
    f.face(s, u1, (v0 + v1 - R) / 2, 1, 0, -(v1 - R - v0) / 2, (v1 - R - v0) / 2, Y0 + by, Y0 + by + 0.006, accent, 0, 0.003);
    f.cyl(s, u1 - R, Y0 + by, v1 - R, R + 0.003, 0.006, accent, 10);
  }
  // stepped parapet over the corner and the ramp arch on the street
  f.cyl(s, u1 - R, Y0 + H - 0.002, v1 - R, R * 0.8, 0.032, shade(stucco, 1.03), 10);
  f.cyl(s, u1 - R, Y0 + H + 0.03, v1 - R, R * 0.5, 0.02, shade(stucco, 1.06), 10);
  archFace(f, s, u0 + 0.1, v1, 0, 1, 0, 0.06, Y0, Y0 + 0.075, DARK, 0, 0.006, 6);
  archFace(f, s, u0 + 0.1, v1, 0, 1, 0, 0.07, Y0, Y0 + 0.085, accent, 0, 0.004, 6);

  // the sign fin: a tall slab standing out from the front at the corner, lit at night
  const fu = u1 - R - 0.03, fv = v1 + 0.025;
  f.box(s, fu, Y0 + 0.06, fv, 0.012, H + 0.06, 0.045, accent);
  const on = lit > 0;
  for (const side of [1, -1]) {
    f.face(on ? f.b.e : s, fu + side * 0.006, fv, side, 0, -0.016, 0.016, Y0 + 0.09, Y0 + H + 0.1, on ? rgb('#fff2c8') : shade(stucco, 0.8), on ? 2.86 : 0, 0.002);
  }

  // petrol forecourt beside the garage on wider lots (two pumps under a small canopy + island curb & soffit downlight)
  if (fcU1 - fcU0 > 0.16) {
    const fc = (fcU0 + fcU1) / 2, fcv = hv - 0.2;
    f.rbox(s, fc - 0.09, fcv - 0.06, fc + 0.09, fcv + 0.06, Y0 + 0.11, 0.012, accent);
    for (const pu of [fc - 0.05, fc + 0.05]) {
      f.box(m, pu, Y0, fcv, 0.008, 0.11, 0.008, P.steelDark);
      detail(f, () => f.box(s, pu, Y0 + 0.008, fcv + 0.03, 0.022, 0.05, 0.016, wc(P.red)));
    }
    detail(f, () => {
      f.rbox(s, fc - 0.075, fcv + 0.012, fc + 0.075, fcv + 0.048, Y0, 0.008, wc(P.concrete[2]));
      if (on) f.box(f.b.e, fc, Y0 + 0.106, fcv, 0.028, 0.004, 0.022, LAMP, { e: 2.68 });
    });
  }
  detail(f, () => {
    flagPole(f, u1 - R, v1 - R, Y0 + H + 0.05, 0.08, accent);
    // stair penthouse & roof deck edge coping
    f.rbox(s, u0 + 0.03, v0 + 0.03, u0 + 0.15, v0 + 0.14, Y0 + H, 0.045, shade(stucco, 0.94), { top: accent });
  });
  // Merged 2x2+ rear service/wash bay annex & overflow surface parking
  if (hu >= 0.85 && hv >= 0.85 && v0 - (-hv + 0.08) > 0.28) {
    const rv0 = -hv + 0.08;
    const rv1 = rv0 + 0.2;
    detail(f, () => {
      f.box(s, u0 + 0.17, Y0, (rv0 + rv1) / 2, 0.34, 0.11, rv1 - rv0, stucco, { top: accent });
      f.face(s, u0 + 0.17, rv1, 0, 1, -0.1, 0.1, Y0, Y0 + 0.08, DARK, 0, 0.004);
      if (!(lot.abandoned || lot.damaged || lot.scorched) && u0 + 0.44 <= hu - 0.1) {
        car(f, u0 + 0.44, (rv0 + rv1) / 2, false, pick(P.cars, h01(seed + 19, 0)), Y0);
      }
    });
  }
  void seed;
}

/* ------------------------------------------------------------------------------------------ */
/* Park-and-ride (parking, era 4–5)                                                            */
/* ------------------------------------------------------------------------------------------ */
const PV = rgb('#3f5c87');

/**
 * Park-and-ride car park: an open asphalt lot with painted bays in up to two rows of cars, lighting columns, and a bus
 * shelter at the kerb where commuters change onto the bus. Era 5 rows stand under solar carport canopies (tilted
 * dark-blue panels on steel posts).
 */
export function buildParkAndRide(lot: Lot): void {
  const { f, s, m, lit, wc, seed, boarded } = ctx(lot, 127);
  const { hu, hv, r } = lot;
  // the bays: two rows of at most nine cars (the row is as long as its bays, so cars never bunch at one end)
  const bayW = 0.085;
  const perRow = Math.min(9, Math.floor((2 * hu - 0.16) / bayW));
  const rowL = perRow * bayW;
  const ru0 = -rowL / 2;
  const nRows = hv >= 1.35 ? 3 : 2;
  hardstand(f, hu, hv, ru0 - 0.06, -hv, ru0 + rowL + 0.06, hv, wc(rgb('#595e66')), wc(P.lawn));
  const solar = lot.era >= 5;
  let totalCars = 0;
  for (let k = 0; k < nRows; k++) {
    const rv = -hv + 0.16 + k * 0.42;
    if (rv + 0.16 > hv - 0.08) break;
    detail(f, () => {
      for (let i = 0; i <= perRow; i++) f.flat(s, ru0 + i * bayW - 0.002, rv - 0.06, ru0 + i * bayW + 0.002, rv + 0.06, Y0 + 0.0015, P.white);
      if (k > 0 && hu >= 0.85 && hv >= 0.85) {
        f.flat(s, ru0 - 0.02, rv - 0.23, ru0 + rowL + 0.02, rv - 0.19, Y0 + 0.002, seasonalLawnCol(wc(P.lawn)));
      }
    });
    if (!boarded) {
      for (let i = 0; i < perRow && totalCars < 14; i++) {
        if (h01(seed + i, k) < 0.3) continue;
        car(f, ru0 + (i + 0.5) * bayW, rv, false, pick(P.cars, h01(seed + k, i + 5)), Y0);
        totalCars++;
      }
    }
    if (solar) {
      // tilted canopy over the row, on posts at its back edge
      const cy0 = Y0 + 0.1, cy1 = Y0 + 0.13;
      const cv0 = rv - 0.07, cv1 = rv + 0.07;
      f.quad(s, [ru0, cy1, cv0], [ru0 + rowL, cy1, cv0], [ru0 + rowL, cy0, cv1], [ru0, cy0, cv1], wc(PV));
      f.quad(s, [ru0, cy0, cv1], [ru0 + rowL, cy0, cv1], [ru0 + rowL, cy1, cv0], [ru0, cy1, cv0], wc(P.steel));
      for (let i = 0; i <= Math.min(4, Math.ceil(rowL / 0.4)); i++) {
        const pu = ru0 + 0.01 + (rowL - 0.02) * (i / Math.min(4, Math.ceil(rowL / 0.4)));
        f.box(m, pu, Y0, rv - 0.05, 0.008, cy1 - Y0 - 0.01, 0.008, P.steelDark);
      }
    }
  }
  detail(f, () => {
    // shrubs on the grass verge at the four corners
    for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      if (su > 0 && sv > 0) continue;
      yardShrub(f, su * (hu - 0.055), sv * (hv - 0.07), Y0, 0.034, wc(rgb(su < 0 && sv > 0 ? '#d9745e' : '#4a8a3c')));
    }
  });
  // lighting columns between the rows
  const lv = -hv + 0.16 + (nRows > 1 ? 0.21 : 0.13);
  for (const lu of [ru0 + rowL * 0.25, ru0 + rowL * 0.75]) lightColumn(f, lu, lv, 0.2, lit);

  // the bus shelter at the kerb, with a flag-stop pole
  const bu = Math.min(hu - 0.12, 0.3), bv = hv - 0.08;
  f.rbox(f.b.g, bu - 0.07, bv - 0.025, bu + 0.07, bv - 0.02, Y0, 0.07, rgb('#9fb6c4'));
  f.rbox(s, bu - 0.075, bv - 0.03, bu + 0.075, bv + 0.02, Y0 + 0.07, 0.008, wc(rgb('#59616c')));
  for (const pu of [bu - 0.07, bu + 0.07]) f.box(m, pu, Y0, bv - 0.022, 0.006, 0.07, 0.006, P.steelDark);
  detail(f, () => {
    f.box(s, bu, Y0, bv - 0.012, 0.08, 0.016, 0.012, P.wood);
    // bus shelter glass side windbreak & backlit timetable display (e = 2.65)
    f.rbox(f.b.g, bu + 0.064, bv - 0.02, bu + 0.07, bv + 0.014, Y0, 0.07, rgb('#9fb6c4'));
    f.box(lit > 0 ? f.b.e : s, bu - 0.055, Y0 + 0.02, bv - 0.014, 0.022, 0.036, 0.006, lit > 0 ? rgb('#fff2cc') : P.white, lit > 0 ? { e: 2.65 } : {});
    f.box(m, bu - 0.12, Y0, bv, 0.005, 0.11, 0.005, P.steelDark);
    f.box(s, bu - 0.12, Y0 + 0.11, bv, 0.026, 0.026, 0.005, wc(rgb('#c43a31')));
    if (solar) for (let i = 0; i < 2; i++) f.box(s, ru0 + 0.03 + i * 0.05, Y0, hv - 0.1, 0.02, 0.05, 0.016, wc(rgb('#3d8a52')));
  });
  void r;
}

/** Re-exported so tests can use the container prop colour checks consistently (unused by builders). */
export const _logisticsKit = { container, FLOOR_H };
