/**
 * Park styles (plazas-and-parks, 2026-11-30): the looks of a `park` lot other than the classic Civic Park
 * (buildings3d.ts `buildParkFurniture`). The style is the tile's `parkStyle` (sim/constants.ts PARK_STYLE_DEFS).
 *
 * Ground: paved styles (town / market square) get stone ground from terrain3d; the others keep the park lawn.
 * Lawn trees: vegetation3d only plants its quadrant park trees for classic and garden; the styles here that want
 * trees plant them themselves (planters, shade trees) where their layout leaves room.
 *
 * All builders scale with the lot (`hu`, `hv`; parks can be up to 4x4), respect the dark-lot rule (only
 * `lampPost` / `fountain` glow, and only when `lit > 0`), and keep sub-pixel props in `detail()`.
 */
import { mix, rgb, shade, type RGB, type V3 } from '../geoKit.ts';
// [review-fix] park dryness (sim/budget.ts steps 1..4) also wilts the planted lawn props of the styled parks
import { getParkDrynessBucket } from '../../sim/budget.ts';
import { emitConifer, seasonalLeafCol } from '../vegetation3d.ts';
import { Frame, P, WATER_Y, bench, detail, emitUrbanTree, fountain, lampPost, pad, parapet, weatherCol, type Lot } from './kit.ts';
import { hasWinterIceRink } from './seasonProps.ts';
import { yardBed, yardPaint, yardShrub } from './industrial.ts';
import { emitFestoon, emitSweptProfile } from './rideKit.ts';
import { beachTowels, buildBeachBoardwalkVariant } from './waterfrontParkStyles.ts';
import { bins, flowerBed, menuBoard, palletStack, sacks, seat, tub } from './tradeDressing.ts';

const RUBBER_RED = rgb('#bd5d4a');
const RUBBER_TEAL = rgb('#468f86');
const COURT_BLUE = rgb('#3f6fa8');
const COURT_GREEN = rgb('#4f8a4c');
const COURT_CLAY = rgb('#c46a3f');
const TRACK = rgb('#b9553a');
const LINE = rgb('#f4f1e8');
const STALL_STRIPES: RGB[] = [rgb('#d94a3a'), rgb('#2f7fc4'), rgb('#f0b429'), rgb('#3f9a52'), rgb('#9b59b6'), rgb('#e8833a')];
const PRODUCE: RGB[] = [rgb('#e5533d'), rgb('#f2a93b'), rgb('#7cb342'), rgb('#f5d547'), rgb('#8e5bb0')];
const FLOWERS: RGB[] = [rgb('#f472b6'), rgb('#facc15'), rgb('#f87171'), rgb('#c084fc'), rgb('#fb923c')];
const DRY_PLANT = rgb('#a39a4a');
const DRY_TURF = rgb('#b2a45a');
/** [review-fix] Mixes a lawn / foliage colour toward its wilted tone by the owner's park dryness (identity at step 0). */
function dried(lot: Lot, col: RGB, target: RGB = DRY_PLANT, k = 1): RGB {
  const b = getParkDrynessBucket(lot.t.ownerCivId);
  return b > 0 ? mix(col, target, Math.min(0.8, b * 0.2 * k)) : col;
}
const LEAF_PLANTER = rgb('#4f9a3a');
const LEAF_SHADE = rgb('#3f8f3a');

/** Square stone planter with a tree, at local (u, v). */
function planterTree(lot: Lot, u: number, v: number, s: number): void {
  const { f } = lot;
  const half = 0.05 * s + 0.02;
  f.box(f.b.s, u, 0.004, v, half * 2, 0.028, half * 2, weatherCol(lot, P.limestone[2]), { top: weatherCol(lot, dried(lot, P.lawnDark, DRY_TURF)) });
  const q = f.p(u, 0.032, v);
  const col = seasonalLeafCol(dried(lot, LEAF_PLANTER), lot.season, lot.season === 'Winter', Math.round(lot.tx * 7 + lot.ty * 13 + u * 11 + v * 17));
  emitUrbanTree(f, q[0], q[1], q[2], 0.62 * s, col, false, true);
}

/** Full-size shade tree standing on the ground at local (u, v). */
function shadeTree(lot: Lot, u: number, v: number, s: number): void {
  const q = lot.f.p(u, 0.004, v);
  const col = seasonalLeafCol(dried(lot, LEAF_SHADE), lot.season, lot.season === 'Winter', Math.round(lot.tx * 11 + lot.ty * 19 + u * 13 + v * 7));
  emitUrbanTree(lot.f, q[0], q[1], q[2], s, col, false, false);
}

/** Thin stone curb around the lot edge (ties a paved style to the street grid). */
function curb(lot: Lot, col: RGB): void {
  const { f, hu, hv } = lot;
  parapet(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, 0, 0.011, 0.022, col);
}

/**
 * Town Square: paved civic square. Darker stone cross bands and a pale compass disk under a central fountain,
 * planter trees at the corners, benches facing the fountain and four lamps.
 */
export function buildTownSquare(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, r } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const k = Math.min(hu, hv) / 0.5;
  curb(lot, wc(P.limestone[3]));
  // Paving pattern: non-overlapping darker stone cross bands + raised compass disk (zero coplanar cross!)
  const band = wc(rgb('#b8795a'));
  const bw = 0.045 * k;
  const dr = 0.23 * k;
  if (hv - 0.03 > dr + 0.01) {
    pad(f, -bw, -hv + 0.03, bw, -dr + 0.01, band, 0.002, 0.004);
    pad(f, -bw, dr - 0.01, bw, hv - 0.03, band, 0.002, 0.004);
  }
  if (hu - 0.03 > dr + 0.01) {
    pad(f, -hu + 0.03, -bw, -dr + 0.01, bw, band, 0.002, 0.004);
    pad(f, dr - 0.01, -bw, hu - 0.03, bw, band, 0.002, 0.004);
  }
  // Layer heights (pad() is at least 0.006 tall): bands top 0.008, outer disk 0.012, inner disk 0.014
  f.cyl(f.b.s, 0, 0.008, 0, 0.24 * k, 0.004, wc(P.limestone[0]), 16);
  f.cyl(f.b.s, 0, 0.012, 0, 0.2 * k, 0.003, wc(rgb('#c99a6e')), 16);
  // flower beds in the four quarters of the square
  for (const [i, [su, sv]] of ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).entries()) {
    const cu = su * hu * 0.5, cv = sv * hv * 0.62;
    yardBed(lot, cu - 0.065 * k, cv - 0.022, cu + 0.065 * k, cv + 0.022, 0.001, 2, 971 + i);
  }
  // Centrepiece: glowing turquoise fountain (replaced cleanly by Winter ice rink when active)
  const activeLit = boarded ? 0 : lit;
  if (!hasWinterIceRink(lot)) {
    fountain(f, 0, 0, 0.15 * k, 0.015, activeLit > 0);
    f.cyl(f.b.g, 0, 0.042, 0, 0.122 * k, 0.004, rgb('#34c0dc'), 14, 0.122 * k, undefined, activeLit > 0 ? 3.50 : 0);
    if (k >= 2) {
      f.box(f.b.s, 0, 0.072, 0, 0.065, 0.055, 0.065, wc(P.limestone[1]));
      f.cyl(f.b.m, 0, 0.127, 0, 0.024, 0.095, wc(P.copper), 6, 0.013);
      if (activeLit > 0) {
        f.box(f.b.e, 0, 0.074, 0.044, 0.024, 0.016, 0.016, rgb('#ffd688'), { e: 2.70 });
      }
    }
  }
  // Planter trees: corners, plus mid-edge ones on bigger squares
  const pu = hu - 0.11, pv = hv - 0.11;
  for (const [u, v] of [[-pu, -pv], [pu, -pv], [-pu, pv], [pu, pv]]) planterTree(lot, u, v, 1);
  if (k >= 2) for (const [u, v] of [[0, -pv], [0, pv], [-pu, 0], [pu, 0]]) planterTree(lot, u, v, 1.1);
  // Benches facing the fountain, lamps on the diagonals (skipped when a Winter skating rink occupies the plaza)
  if (!hasWinterIceRink(lot)) {
    const br = 0.27 * k;
    bench(f, 0, br, true, 0.006);
    bench(f, 0, -br, true, 0.006);
    bench(f, br, 0, false, 0.006);
    bench(f, -br, 0, false, 0.006);
    if (!boarded) {
      const lr = 0.22 * k;
      for (const [u, v] of [[lr, lr], [-lr, lr], [lr, -lr], [-lr, -lr]]) lampPost(f, u, v, 0.006, 0.1, lit > 0);
    }
  }
  // Bollards on the cross band ends and a café table or two
  detail(f, () => {
    for (const [u, v] of [[0, hv - 0.06], [0, -hv + 0.06], [hu - 0.06, 0], [-hu + 0.06, 0]]) {
      f.cyl(f.b.s, u, 0.004, v, 0.008, 0.026, wc(P.steelDark), 5);
    }
    const cu = (r(3) > 0.5 ? 1 : -1) * 0.3 * k, cv = 0.12 * k;
    f.cyl(f.b.s, cu, 0.004, cv, 0.018, 0.022, wc(P.white), 6);
    f.cyl(f.b.s, cu, 0.03, cv, 0.04, 0.004, wc(STALL_STRIPES[Math.floor(r(4) * STALL_STRIPES.length)]), 8, 0.004);
    // Welcoming carved stone garden urns along main entrance & café chairs
    for (const [uu, uv] of [[-0.085, hv - 0.045], [0.085, hv - 0.045]]) {
      f.cyl(f.b.s, uu, 0.006, uv, 0.014, 0.022, wc(P.limestone[1]), 6, 0.018);
      f.cyl(f.b.s, uu, 0.028, uv, 0.016, 0.012, wc(P.hedge), 6, 0.006);
    }
    f.cyl(f.b.s, cu + 0.055, 0.004, cv, 0.01, 0.018, wc(P.steelDark), 5);
    f.cyl(f.b.s, cu - 0.055, 0.004, cv, 0.01, 0.018, wc(P.steelDark), 5);
  });
}

/** One striped market stall: counter, poles and a gabled canopy, produce crates on the counter. */
function marketStall(lot: Lot, u: number, v: number, col: RGB, alongU: boolean, salt: number): void {
  const { f, r, lit, abandoned, damaged } = lot;
  const activeLit = abandoned || damaged ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const su = alongU ? 0.13 : 0.09, sv = alongU ? 0.09 : 0.13;
  f.box(f.b.s, u, 0.004, v, su * 0.92, 0.032, sv * 0.6, wc(P.woodLight), { top: wc(P.wood) });
  f.gable(f.b.s, u, 0.072, v, su, sv, 0.032, wc(col), alongU, 0.01);
  if (activeLit > 0) {
    // Cozy warm under-canopy stall counter glow (`e = 2.68` steady warm band)
    f.box(f.b.e, u, 0.062, v, su * 0.45, 0.01, sv * 0.32, rgb('#ffe094'), { e: 2.68 });
  }
  detail(f, () => {
    for (const du of [-1, 1]) for (const dv of [-1, 1]) {
      f.box(f.b.m, u + du * su * 0.44, 0.004, v + dv * sv * 0.44, 0.004, 0.07, 0.004, wc(P.steelDark));
    }
    for (let i = 0; i < 3; i++) {
      const o = (i - 1) * 0.034;
      const cu = alongU ? u + o : u, cv = alongU ? v : v + o;
      f.box(f.b.s, cu, 0.036, cv, 0.026, 0.012, 0.022, wc(PRODUCE[Math.floor(r(salt + i) * PRODUCE.length)]));
    }
  });
}

/**
 * Market Square: paved square filled with rows of striped stalls either side of a central aisle, a market cross
 * (lamp column) in the middle and crates by the stalls.
 */
export function buildMarketSquare(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, r } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  curb(lot, wc(P.limestone[3]));
  // Central aisle in darker setts
  pad(f, -0.05, -hv + 0.03, 0.05, hv - 0.03, wc(rgb('#b8795a')), 0.002, 0.004);
  // warm setts under the stall columns
  yardPaint(f, -hu + 0.05, -hv + 0.05, -0.07, hv - 0.05, -0.001, wc(rgb('#c6ab84')));
  yardPaint(f, 0.07, -hv + 0.05, hu - 0.05, hv - 0.05, -0.001, wc(rgb('#c6ab84')));
  // Stall rows: columns either side of the aisle, rows along v
  const stepV = 0.25;
  const rows = Math.max(1, Math.floor((hv * 2 - 0.16) / stepV));
  const v0 = -((rows - 1) * stepV) / 2;
  const colsPerSide = Math.max(1, Math.floor((hu - 0.12) / 0.2));
  let n = 0;
  for (let side = -1; side <= 1; side += 2) {
    for (let c = 0; c < colsPerSide; c++) {
      const u = side * (0.15 + c * 0.2);
      for (let i = 0; i < rows; i++) {
        const v = v0 + i * stepV;
        if (r(40 + n) < 0.12 && rows * colsPerSide > 2) { n++; continue; } // a gap now and then
        const col = STALL_STRIPES[(Math.floor(r(60 + n) * STALL_STRIPES.length) + n) % STALL_STRIPES.length];
        marketStall(lot, u, v, col, true, 80 + n * 3);
        n++;
      }
    }
  }
  // Market cross: stone column with a lamp; crates and barrels near the aisle
  f.box(f.b.s, 0, 0.006, 0, 0.05, 0.016, 0.05, wc(P.limestone[1]));
  f.cyl(f.b.s, 0, 0.022, 0, 0.014, 0.09, wc(P.limestone[2]), 6);
  if (!boarded) lampPost(f, 0, 0, 0.112, 0.06, lit > 0);
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const v = -hv + 0.1 + r(90 + i) * (hv * 2 - 0.2);
      const u = (i % 2 ? 1 : -1) * 0.065;
      if (i < 2) f.box(f.b.s, u, 0.006, v, 0.022, 0.02, 0.022, wc(P.wood));
      else f.cyl(f.b.s, u, 0.006, v, 0.011, 0.024, wc(P.woodLight), 6);
    }
  });
  if (!boarded) {
    lampPost(f, -hu + 0.06, hv - 0.06, 0.006, 0.09, lit > 0);
    lampPost(f, hu - 0.06, -hv + 0.06, 0.006, 0.09, lit > 0);
    // Supported warm overhead market festoon garlands (`e = 2.88` steady warm — zero midnight shutoff!)
    const poleU = Math.min(hu - 0.08, 0.095);
    const festCols = [rgb('#ffe08a'), rgb('#ffb866')];
    for (const fv of [-hv * 0.52, hv * 0.52]) {
      f.cyl(f.b.m, -poleU, 0.006, fv, 0.006, 0.125, wc(P.steelDark), 5);
      f.cyl(f.b.m, poleU, 0.006, fv, 0.006, 0.125, wc(P.steelDark), 5);
      emitFestoon(f, [-poleU, 0.128, fv], [poleU, 0.128, fv], 0.016, 4, 0.013, festCols, lit);
    }
  }
  detail(f, () => {
    // Colorful flower buckets by the market cross
    f.cyl(f.b.s, 0.068, 0.006, 0.04, 0.014, 0.018, wc(rgb('#e4573d')), 6);
    f.cyl(f.b.s, -0.068, 0.006, -0.04, 0.014, 0.018, wc(rgb('#f2c138')), 6);
  });

  // Trading clutter at the edges of the square: sacks, flower tubs, an offers board and the sweeper's bins.
  if (!boarded) {
    sacks(f, -hu + 0.09, -hv + 0.075, 0.006, 3, wc(rgb('#c8a86e')));
    tub(f, -0.085, hv - 0.06, 0.006);
    tub(f, 0.085, hv - 0.06, 0.006);
    menuBoard(f, 0.2, -hv + 0.075, 0.006);
    bins(f, hu - 0.11, hv - 0.06, 0.006, 2);
    palletStack(f, hu - 0.075, hv * 0.1, 0.006, 1, wc(PRODUCE[2]));
  }
}

/**
 * Formal Garden: gravel cross and border walks around four hedge-edged parterres (the lawn trees from
 * vegetation3d stand in them as specimen trees), flower strips, topiary cones and a round lily pool.
 */
export function buildFormalGarden(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, r } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const k = Math.min(hu, hv) / 0.5;
  const gravel = wc(rgb('#d9ccb0'));
  const activeLit = boarded ? 0 : lit;
  const cw = 0.05 * k;
  const bu = hu - 0.06, bv = hv - 0.06, bw = 0.028;
  // Non-overlapping gravel walks: central cross spokes stopping at central hub + 8 disjoint border segments
  const pr = 0.1 * k;
  if (hv - 0.03 > pr + 0.01) {
    pad(f, -cw, -hv + 0.03, cw, -pr + 0.005, gravel, 0.004, 0.005);
    pad(f, -cw, pr - 0.005, cw, hv - 0.03, gravel, 0.004, 0.005);
  }
  if (hu - 0.03 > pr + 0.01) {
    pad(f, -hu + 0.03, -cw, -pr + 0.005, cw, gravel, 0.004, 0.005);
    pad(f, pr - 0.005, -cw, hu - 0.03, cw, gravel, 0.004, 0.005);
  }
  if (bu - bw > cw + 0.01 && bv - bw > cw + 0.01) {
    pad(f, -bu, -bv, -cw - 0.004, -bv + bw, gravel, 0.004, 0.005);
    pad(f, cw + 0.004, -bv, bu, -bv + bw, gravel, 0.004, 0.005);
    pad(f, -bu, bv - bw, -cw - 0.004, bv, gravel, 0.004, 0.005);
    pad(f, cw + 0.004, bv - bw, bu, bv, gravel, 0.004, 0.005);
    pad(f, -bu, -bv + bw + 0.004, -bu + bw, -cw - 0.004, gravel, 0.004, 0.005);
    pad(f, -bu, cw + 0.004, -bu + bw, bv - bw - 0.004, gravel, 0.004, 0.005);
    pad(f, bu - bw, -bv + bw + 0.004, bu, -cw - 0.004, gravel, 0.004, 0.005);
    pad(f, bu - bw, cw + 0.004, bu, bv - bw - 0.004, gravel, 0.004, 0.005);
  }
  // Parterres: hedge frames with flower strips inside
  const hedge = wc(dried(lot, P.hedge, DRY_PLANT, 0.8));
  const i0u = 0.05 * k + 0.02, i1u = bu - bw - 0.02, i0v = 0.05 * k + 0.02, i1v = bv - bw - 0.02;
  if (i1u - i0u > 0.06 && i1v - i0v > 0.06) {
    let q = 0;
    for (const su of [-1, 1]) for (const sv of [-1, 1]) {
      const u0 = su < 0 ? -i1u : i0u, u1 = su < 0 ? -i0u : i1u;
      const v0 = sv < 0 ? -i1v : i0v, v1 = sv < 0 ? -i0v : i1v;
      parapet(f, u0, v0, u1, v1, 0.004, 0.026, 0.018, hedge);
      // flower strips (core: they carry the colour of the garden from afar)
      const fcol = wc(FLOWERS[(Math.floor(r(20 + q) * FLOWERS.length) + q) % FLOWERS.length]);
      const fcol2 = wc(FLOWERS[(Math.floor(r(30 + q) * FLOWERS.length) + q + 2) % FLOWERS.length]);
      const du = (u1 - u0) * 0.18, dv = (v1 - v0) * 0.18;
      pad(f, u0 + du, v0 + dv, u1 - du, v0 + dv + (v1 - v0) * 0.16, fcol, 0.004, 0.012);
      pad(f, u0 + du, v1 - dv - (v1 - v0) * 0.16, u1 - du, v1 - dv, fcol2, 0.004, 0.012);
      q++;
    }
  }
  // Glowing turquoise lily pool in the centre (freezes into a reflective Winter pond or swaps for an ice rink)
  if (!hasWinterIceRink(lot)) {
    f.cyl(f.b.s, 0, 0.009, 0, 0.105 * k, 0.016, lot.season === 'Winter' ? wc(rgb('#8292a1')) : wc(P.limestone[2]), 12, 0.105 * k, lot.season === 'Winter' ? wc(rgb('#c9d6e0')) : undefined);
    if (lot.season === 'Winter') {
      f.cyl(f.b.g, 0, 0.026, 0, 0.088 * k, 0.002, rgb('#76b3d1'), 12, 0.088 * k, undefined, activeLit > 0 ? 3.18 : 0);
    } else {
      f.cyl(f.b.g, 0, 0.026, 0, 0.088 * k, 0.002, rgb('#36bfd8'), 12, 0.088 * k, undefined, activeLit > 0 ? 3.45 : 0);
      detail(f, () => {
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + 0.6;
          const lx = Math.cos(a) * 0.05 * k, lz = Math.sin(a) * 0.05 * k;
          f.cyl(f.b.s, lx, 0.029, lz, 0.013, 0.002, rgb('#6fbf5a'), 6);
          f.box(f.b.s, lx, 0.031, lz, 0.008, 0.005, 0.008, rgb('#f472b6'));
        }
      });
    }
  }
  for (const [u, v] of [[0, bv - 0.07], [0, -bv + 0.07], [bu - 0.07, 0], [-bu + 0.07, 0]]) {
    const q = f.p(u, 0.01, v);
    emitConifer(f.b.s, q[0], q[1], q[2], 0.55, wc(rgb('#2e7242')));
  }
  bench(f, 0.14 * k, 0.075 * k, true, 0.01);
  bench(f, -0.14 * k, -0.075 * k, true, 0.01);
  // Sculpted floral rose-arbour pergola arches straddling BOTH front & back garden walks (core!)
  for (const av of [bv - 0.12, -bv + 0.12]) {
    const aw = 0.08 * k;
    f.box(f.b.s, -aw, 0.01, av, 0.015, 0.115, 0.015, wc(P.woodLight));
    f.box(f.b.s, aw, 0.01, av, 0.015, 0.115, 0.015, wc(P.woodLight));
    f.box(f.b.s, 0, 0.125, av, aw * 2 + 0.032, 0.018, 0.04, wc(P.hedge), { top: rgb('#f472b6') });
  }
  if (!boarded) {
    lampPost(f, 0.095 * k, 0.095 * k, 0.01, 0.09, activeLit > 0);
    lampPost(f, -0.095 * k, -0.095 * k, 0.01, 0.09, activeLit > 0);
    if (k >= 1.5) {
      lampPost(f, 0.095 * k, -0.095 * k, 0.01, 0.09, activeLit > 0);
      lampPost(f, -0.095 * k, 0.095 * k, 0.01, 0.09, activeLit > 0);
    }
    if (activeLit > 0) {
      for (const [lu, lv] of [[cw + 0.02, bv - 0.22], [-cw - 0.02, -bv + 0.22]]) {
        f.cyl(f.b.e, lu, 0.01, lv, 0.01, 0.04, rgb('#ffe08c'), 5, 0.01, undefined, 2.82);
      }
    }
  }
}

/**
 * Playground: soft-surface play areas (red and teal), swings, a slide tower, a climbing dome, a seesaw and a
 * sandpit, two shade trees, benches for parents and a low fence with a gate on the street side.
 */
export function buildPlayground(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const m = f.b.m, s = f.b.s;
  const k = Math.min(hu, hv) / 0.5;
  // Soft surfacing: two big rounded-ish pads
  pad(f, -hu + 0.07, -hv + 0.07, 0.02 * k, hv - 0.2 * k, wc(RUBBER_RED), 0.003, 0.004);
  pad(f, 0.06 * k, -hv + 0.07, hu - 0.07, 0.12 * k, wc(RUBBER_TEAL), 0.003, 0.004);
  // Sandpit with a timber edge
  const sp = { u: 0.25 * k, v: 0.3 * k };
  f.rbox(s, sp.u - 0.09, sp.v - 0.07, sp.u + 0.09, sp.v + 0.07, 0.003, 0.012, wc(P.woodLight), { top: wc(rgb('#e3d3a1')) });
  // Swings (on the red pad)
  {
    const cu = -0.24 * k, cv = -0.2 * k;
    f.box(m, cu, 0.08, cv, 0.18, 0.007, 0.007, wc(P.steel));
    for (const du of [-0.085, 0.085]) {
      f.box(m, cu + du, 0.007, cv - 0.016, 0.006, 0.074, 0.006, wc(rgb('#2f6fb3')));
      f.box(m, cu + du, 0.007, cv + 0.016, 0.006, 0.074, 0.006, wc(rgb('#2f6fb3')));
    }
    detail(f, () => {
      for (const du of [-0.04, 0.02]) {
        f.box(m, cu + du - 0.009, 0.035, cv, 0.002, 0.045, 0.002, wc(P.steelDark));
        f.box(m, cu + du + 0.009, 0.035, cv, 0.002, 0.045, 0.002, wc(P.steelDark));
        f.box(s, cu + du, 0.031, cv, 0.024, 0.004, 0.011, wc(rgb('#f2c230')));
      }
    });
  }
  // Slide tower / 2-Tower Adventure Castle on 2x2+ lots + colorful Tension Shade Sail!
  const activeLit = boarded ? 0 : lit;
  if (k >= 1.5) {
    const tu = -0.26 * k, tv = 0.08 * k;
    f.box(s, tu, 0.01, tv, 0.11, 0.14, 0.11, wc(rgb('#e8b83a')));
    f.gable(s, tu, 0.15, tv, 0.13, 0.13, 0.06, wc(rgb('#d9483b')), true, 0.008);
    f.box(s, tu + 0.24, 0.01, tv - 0.04, 0.09, 0.11, 0.09, wc(rgb('#3f82c4')));
    f.hip(s, tu + 0.24, 0.12, tv - 0.04, 0.11, 0.11, 0.05, wc(rgb('#e8833a')));
    // Rope-and-plank sky bridge linking the 2 play towers
    f.box(s, tu + 0.12, 0.085, tv - 0.02, 0.16, 0.014, 0.055, wc(P.woodLight));
    // Continuous curved playground slide via emitSweptProfile!
    const slPts: V3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      slPts.push([tu + 0.28 + t * 0.18, 0.095 * (1 - t) + 0.016 * t, tv - 0.04 + Math.sin(t * Math.PI * 0.65) * 0.14]);
    }
    emitSweptProfile(f, m, slPts, [[-0.022, 0.012], [-0.014, -0.008], [0.014, -0.008], [0.022, 0.012]], null, wc(rgb('#2d8ce0')), wc(rgb('#54c4f0')), false, 0, false);
    // Colorful Triangular Tension Shade Sail over the play zone!
    const shY = 0.21;
    for (const [pu, pv] of [[tu - 0.14, tv + 0.16], [tu + 0.36, tv + 0.18], [tu + 0.08, tv - 0.24]]) {
      f.cyl(m, pu, 0.01, pv, 0.009, shY, wc(P.steelDark), 5);
    }
    f.tri(s, [tu - 0.14, shY, tv + 0.16], [tu + 0.36, shY - 0.02, tv + 0.18], [tu + 0.08, shY + 0.02, tv - 0.24], wc(rgb('#f2b838')));
    // Covered parent seating pergola with warm night glow (`e = 2.75`)
    const pgU = 0.28 * k, pgV = 0.28 * k;
    for (const du of [-0.09, 0.09]) for (const dv of [-0.06, 0.06]) f.box(s, pgU + du, 0.008, pgV + dv, 0.014, 0.105, 0.014, wc(P.wood));
    f.box(s, pgU, 0.113, pgV, 0.22, 0.014, 0.16, wc(P.woodLight));
    if (activeLit > 0) f.box(f.b.e, pgU, 0.10, pgV, 0.024, 0.016, 0.024, rgb('#ffe08c'), { e: 2.75 });
  } else {
    const tu = -0.24 * k, tv = 0.12 * k;
    f.box(s, tu, 0.004, tv, 0.05, 0.065, 0.05, wc(rgb('#f2c230')));
    f.gable(s, tu, 0.069, tv, 0.06, 0.06, 0.03, wc(rgb('#d9483b')), true, 0.005);
    for (let i = 0; i < 5; i++) f.box(m, tu + 0.04 + i * 0.016, 0.06 - i * 0.012, tv, 0.018, 0.006, 0.026, wc(rgb('#3b82c4')));
  }
  // Climbing dome (scales nicely with k) and a seesaw
  f.dome(m, 0.25 * k, 0.009, -0.2 * k, 0.07 * Math.min(1.4, k), wc(rgb('#e8833a')), 8, 3, 1);
  // Colorful playground carousel spinner + shaded parent pergola bench
  detail(f, () => {
    const su = 0.07 * k, sv = -0.32 * k;
    f.box(m, su, 0.004, sv, 0.012, 0.018, 0.012, wc(P.steelDark));
    f.box(s, su, 0.022, sv, 0.12, 0.005, 0.016, wc(rgb('#3f9a52')));
    const mu = -0.22 * k, mv = 0.34 * k;
    f.cyl(s, mu, 0.004, mv, 0.055, 0.008, wc(rgb('#f2c230')), 8);
    f.cyl(m, mu, 0.012, mv, 0.008, 0.035, wc(rgb('#d9483b')), 6);
    f.cyl(m, mu, 0.036, mv, 0.042, 0.005, wc(rgb('#3b82c4')), 8);
  });
  // Shade trees, parents' benches, lamps, low fence with a street-side gate
  shadeTree(lot, hu - 0.12, hv - 0.12, 0.9);
  shadeTree(lot, -hu + 0.12, hv - 0.1, 0.85);
  if (k >= 1.5) {
    shadeTree(lot, -hu + 0.12, -hv + 0.12, 0.9);
    shadeTree(lot, hu - 0.12, -hv + 0.12, 0.85);
  }
  bench(f, 0.02, hv - 0.09, true, 0.004);
  bench(f, hu - 0.08, -0.02, false, 0.004);
  detail(f, () => {
    const fc = wc(rgb('#5b6b3c'));
    const th = 0.005, h = 0.026, g = 0.14;
    const u0 = -hu + 0.025, u1 = hu - 0.025, v0 = -hv + 0.025, v1 = hv - 0.025;
    f.rbox(s, u0, v1 - th, -g / 2, v1, 0.004, h, fc);
    f.rbox(s, g / 2, v1 - th, u1, v1, 0.004, h, fc);
    f.rbox(s, u0, v0, u1, v0 + th, 0.004, h, fc);
    f.rbox(s, u0, v0, u0 + th, v1, 0.004, h, fc);
    f.rbox(s, u1 - th, v0, u1, v1, 0.004, h, fc);
  });
  if (!boarded) {
    lampPost(f, -0.05 * k, hv - 0.08, 0.004, 0.10, activeLit > 0);
    lampPost(f, hu - 0.08, -hv + 0.08, 0.004, 0.10, activeLit > 0);
    if (k >= 1.5) {
      lampPost(f, -hu + 0.08, -hv + 0.08, 0.004, 0.10, activeLit > 0);
      lampPost(f, hu - 0.08, hv - 0.08, 0.004, 0.10, activeLit > 0);
    }
  }

  // Fence pickets, planting, a bin, hopscotch and a spring rider: the things that make it read as looked after.
  detail(f, () => {
    const post = wc(rgb('#e8e2cc'));
    const n = Math.round((hu * 2 - 0.05) / 0.16);
    for (let i = 0; i <= n; i++) {
      const u = -hu + 0.03 + (i / n) * (hu * 2 - 0.06);
      f.box(s, u, 0.004, -hv + 0.028, 0.007, 0.038, 0.007, post);
      if (Math.abs(u) > 0.08) f.box(s, u, 0.004, hv - 0.028, 0.007, 0.038, 0.007, post);
    }
    // hopscotch squares on the path up from the gate
    for (let i = 0; i < 4; i++) f.flat(s, -0.022, hv - 0.11 - i * 0.042, 0.022, hv - 0.075 - i * 0.042, 0.0042 + i * 0.0001, wc(i % 2 ? rgb('#f2c230') : rgb('#f4ead2')));
    // a spring rider shaped like a small horse
    const ru = 0.4 * k, rv = 0.02 * k;
    f.cyl(m, ru, 0.004, rv, 0.008, 0.022, wc(P.steelDark), 5);
    f.box(s, ru, 0.026, rv, 0.046, 0.018, 0.018, wc(rgb('#c84c36')));
    f.box(s, ru + 0.02, 0.04, rv, 0.014, 0.018, 0.016, wc(rgb('#c84c36')));
  });
  flowerBed(f, -hu + 0.2, -hv + 0.04, -hu + 0.42, -hv + 0.085, 0.004, lot.tx * 3 + lot.ty, wc(P.woodLight));
  bins(f, 0.1, hv - 0.075, 0.004, 1);
}

/** One fenced ball court centred at (u, v): coloured surface, white lines, hoops or a net, corner posts. */
function court(lot: Lot, u: number, v: number, cu: number, cv: number, kind: number): void {
  const { f } = lot;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s, m = f.b.m;
  const surf = kind === 0 ? COURT_BLUE : kind === 1 ? COURT_GREEN : COURT_CLAY;
  pad(f, u - cu, v - cv, u + cu, v + cv, wc(surf), 0.003, 0.004);
  // Lines (core: the markings are what make it read as a court from afar)
  const lc = wc(LINE), y = 0.0096, t = 0.006; // court surface top is 0.009 (pad min height 0.006)
  f.flat(s, u - cu + 0.02, v - cv + 0.02, u + cu - 0.02, v - cv + 0.02 + t, y, lc);
  f.flat(s, u - cu + 0.02, v + cv - 0.02 - t, u + cu - 0.02, v + cv - 0.02, y, lc);
  f.flat(s, u - cu + 0.02, v - cv + 0.02, u - cu + 0.02 + t, v + cv - 0.02, y, lc);
  f.flat(s, u + cu - 0.02 - t, v - cv + 0.02, u + cu - 0.02, v + cv - 0.02, y, lc);
  f.flat(s, u - cu + 0.02, v - t / 2, u + cu - 0.02, v + t / 2, y, lc);
  // painted key / service boxes in a second colour, butting up to the end lines
  const key = wc(rgb(kind === 0 ? '#e07b45' : kind === 1 ? '#4f9a5c' : '#4f8a5a'));
  const ke = cv - 0.02 - t;
  yardPaint(f, u - cu * 0.3, v - ke, u + cu * 0.3, v - ke + cv * 0.34, y, key);
  yardPaint(f, u - cu * 0.3, v + ke - cv * 0.34, u + cu * 0.3, v + ke, y, key);
  detail(f, () => {
    if (kind === 0) {
      // basketball: hoop at each end (along v)
      for (const sv of [-1, 1]) {
        const hv = v + sv * (cv - 0.035);
        f.box(m, u, 0.004, hv, 0.006, 0.075, 0.006, wc(P.steelDark));
        f.box(s, u, 0.06, hv - sv * 0.008, 0.04, 0.028, 0.004, wc(P.white));
        f.cyl(m, u, 0.064, hv - sv * 0.022, 0.011, 0.003, wc(rgb('#e8622a')), 8);
      }
    } else {
      // tennis / five-a-side: a net across the middle, posts at its ends
      f.box(s, u, 0.007, v, cu * 2 - 0.03, 0.022, 0.003, wc(rgb('#f1f5f9')));
      for (const su of [-1, 1]) f.box(m, u + su * (cu - 0.015), 0.004, v, 0.006, 0.03, 0.006, wc(P.steelDark));
    }
    // chain-link fence suggested by posts and a top rail (a solid wall would read as a building)
    const fu = cu + 0.012, fv = cv + 0.012, fh = 0.05, fc = wc(rgb('#7c8a93'));
    for (const [a, b] of [[-fu, -fv], [fu, -fv], [-fu, fv], [fu, fv], [0, -fv], [0, fv], [-fu, 0], [fu, 0]]) {
      f.box(m, u + a, 0.004, v + b, 0.005, fh, 0.005, fc);
    }
    f.rbox(m, u - fu, v - fv, u + fu, v - fv + 0.003, 0.004 + fh, 0.003, fc);
    f.rbox(m, u - fu, v + fv - 0.003, u + fu, v + fv, 0.004 + fh, 0.003, fc);
    f.rbox(m, u - fu, v - fv, u - fu + 0.003, v + fv, 0.004 + fh, 0.003, fc);
    f.rbox(m, u + fu - 0.003, v - fv, u + fu, v + fv, 0.004 + fh, 0.003, fc);
  });
}

/**
 * Sports Courts: one ball court per tile (basketball, five-a-side or clay tennis by lot), and on lots at least
 * 2 tiles across, a running track around a playing field instead.
 */
export function buildSportsCourts(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, r } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  if (Math.min(hu, hv) < 1) {
    // bushes in the corners outside the court fence
    detail(f, () => {
      yardShrub(f, -hu + 0.045, hv - 0.045, 0.004, 0.034, wc(rgb('#3f8f3a')));
      yardShrub(f, hu - 0.045, hv - 0.045, 0.004, 0.03, wc(rgb('#d96f62')));
      yardShrub(f, hu - 0.045, -hv + 0.045, 0.004, 0.034, wc(rgb('#3f8f3a')));
    });
  }
  if (Math.min(hu, hv) >= 1) {
    // Running track around a 6-stripe mowed stadium playing field!
    const activeLit = boarded ? 0 : lit;
    const tu = hu - 0.06, tv = hv - 0.06, lane = 0.09;
    pad(f, -tu, -tv, tu, tv, wc(TRACK), 0.003, 0.004);
    const fu0 = -tu + lane, fu1 = tu - lane, fv0 = -tv + lane, fv1 = tv - lane;
    // 6 alternating mowed turf stripes (non-overlapping bands at top = 0.011)
    const stripeW = (fu1 - fu0) / 6;
    const turfA = wc(dried(lot, rgb('#4b8747'), DRY_TURF)), turfB = wc(dried(lot, rgb('#55944f'), DRY_TURF));
    for (let i = 0; i < 6; i++) {
      f.rbox(f.b.s, fu0 + i * stripeW, fv0, fu0 + (i + 1) * stripeW, fv1, 0.009, 0.0025, i % 2 === 0 ? turfA : turfB);
    }
    const lc = wc(LINE);
    for (const o of [0.03, 0.06]) {
      f.flat(f.b.s, -tu + o, -tv + o, tu - o, -tv + o + 0.004, 0.0096, lc);
      f.flat(f.b.s, -tu + o, tv - o - 0.004, tu - o, tv - o, 0.0096, lc);
    }
    // Complete pitch markings: perimeter touchlines, halfway line, centre circle, and BOTH penalty boxes!
    const pu = fu1 - 0.04, pv = fv1 - 0.04;
    const ly = 0.0132;
    f.flat(f.b.s, -pu, -pv, pu, -pv + 0.005, ly, lc);
    f.flat(f.b.s, -pu, pv - 0.005, pu, pv, ly, lc);
    f.flat(f.b.s, -pu, -pv + 0.006, -pu + 0.005, pv - 0.006, ly, lc);
    f.flat(f.b.s, pu - 0.005, -pv + 0.006, pu, pv - 0.006, ly, lc);
    // Penalty boxes at each end
    const pbW = pu * 0.28, pbH = pv * 0.48;
    for (const su of [-1, 1]) {
      const px0 = su < 0 ? -pu + 0.006 : pu - pbW;
      const px1 = su < 0 ? -pu + pbW : pu - 0.006;
      f.flat(f.b.s, px0, -pbH, px1, -pbH + 0.005, ly, lc);
      f.flat(f.b.s, px0, pbH - 0.005, px1, pbH, ly, lc);
      const edgeX = su < 0 ? px1 - 0.005 : px0;
      f.flat(f.b.s, edgeX, -pbH + 0.006, edgeX + 0.005, pbH - 0.006, ly, lc);
    }
    // Centre circle & halfway line
    f.cyl(f.b.s, 0, 0.012, 0, 0.13, 0.001, lc, 16);
    f.cyl(f.b.s, 0, 0.012, 0, 0.118, 0.0016, turfA, 16);
    f.flat(f.b.s, -0.003, -pv + 0.006, 0.003, pv - 0.006, 0.014, lc);
    // 3D white goals with net frames + tiered concrete bleachers + glowing LED scoreboard!
    detail(f, () => {
      const gw = Math.min(0.18, pv * 0.36);
      for (const su of [-1, 1]) {
        const gx = su * pu;
        f.box(f.b.m, gx, 0.012, -gw * 0.5, 0.008, 0.05, 0.008, wc(P.white));
        f.box(f.b.m, gx, 0.012, gw * 0.5, 0.008, 0.05, 0.008, wc(P.white));
        f.box(f.b.m, gx, 0.06, 0, 0.008, 0.008, gw + 0.008, wc(P.white));
        f.box(f.b.s, gx + su * 0.022, 0.012, 0, 0.04, 0.046, gw, wc(rgb('#e6ecec')));
      }
      // Tiered concrete spectator bleachers along both sidelines
      for (let tier = 0; tier < 3; tier++) {
        f.box(f.b.s, 0, 0.008 + tier * 0.016, -hv + 0.036 - tier * 0.01, hu * 0.72, 0.015, 0.026, tier === 2 ? wc(lot.civCol) : wc(P.concrete[1]));
      }
      for (let i = -2; i <= 2; i++) f.box(f.b.s, i * 0.18, 0.008, hv - 0.032, 0.14, 0.022, 0.032, wc(P.concrete[1]));
    });
    // Glowing LED Scoreboard (`e = 0.96` when lit)
    f.box(f.b.m, hu - 0.038, 0.008, 0, 0.022, 0.11, 0.14, wc(P.steelDark));
    f.face(
      activeLit > 0 ? f.b.e : f.b.s,
      hu - 0.05,
      0,
      -1,
      0,
      -0.055,
      0.055,
      0.045,
      0.105,
      activeLit > 0 ? rgb('#ffcf4a') : rgb('#26303d'),
      activeLit > 0 ? 0.96 : 0,
      0.004
    );
    // 4 Tall Corner Athletic Stadium Floodlight Masts (`h = 0.40`, multi-lamp banks at `e = 2.95`!)
    for (const [fu, fv] of [
      [-hu + 0.04, -hv + 0.04],
      [hu - 0.04, -hv + 0.04],
      [-hu + 0.04, hv - 0.04],
      [hu - 0.04, hv - 0.04],
    ]) {
      f.cyl(f.b.m, fu, 0.008, fv, 0.012, 0.38, wc(P.steel), 6, 0.008);
      f.box(f.b.m, fu, 0.38, fv, 0.085, 0.042, 0.024, wc(P.steelDark));
      if (activeLit > 0) {
        f.box(f.b.e, fu, 0.384, fv, 0.075, 0.034, 0.03, rgb('#fff4d6'), { e: 2.95 });
      }
    }
  } else {
    const cellsU = Math.max(1, Math.round(hu * 2)), cellsV = Math.max(1, Math.round(hv * 2));
    const cw = (hu * 2) / cellsU, ch = (hv * 2) / cellsV;
    let n = 0;
    for (let i = 0; i < cellsU; i++) {
      for (let j = 0; j < cellsV; j++) {
        const u = -hu + cw * (i + 0.5), v = -hv + ch * (j + 0.5);
        court(lot, u, v, cw / 2 - 0.09, ch / 2 - 0.05, Math.floor(r(10 + n) * 3));
        n++;
      }
    }
  }
  if (!boarded && Math.min(hu, hv) < 1) {
    lampPost(f, -hu + 0.04, -hv + 0.04, 0.004, 0.15, lit > 0);
    lampPost(f, hu - 0.04, hv - 0.04, 0.004, 0.15, lit > 0);
  }

  // Spectator benches, kit and a bin along the fence on a single court; corner flags on the big pitch.
  if (Math.min(hu, hv) < 1) {
    for (const sv of [-0.17, 0.17]) seat(f, -hu + 0.034, sv * (hv / 0.5), 0.004, false, wc(lot.civCol));
    if (!boarded) {
      bins(f, -hu + 0.035, hv * 0.62, 0.004, 1);
      detail(f, () => {
        // ball cage and two sports bags beside the home bench
        f.box(f.b.m, hu - 0.032, 0.004, 0.1, 0.034, 0.03, 0.05, wc(P.steelDark));
        for (const dv of [-0.012, 0.012]) f.box(f.b.s, hu - 0.032, 0.034, 0.1 + dv, 0.022, 0.018, 0.022, wc(rgb('#e8833a')));
        for (const [bv, col] of [[-0.06, rgb('#2f6fb3')], [-0.11, rgb('#c84c36')]] as const) {
          f.box(f.b.s, hu - 0.035, 0.004, bv, 0.026, 0.018, 0.038, wc(col));
        }
      });
    }
  } else if (!boarded) {
    detail(f, () => {
      for (const su of [-1, 1]) {
        for (const sv of [-1, 1]) {
          const cu = su * (hu - 0.19), cv = sv * (hv - 0.19);
          f.box(f.b.m, cu, 0.012, cv, 0.006, 0.07, 0.006, wc(P.white));
          f.box(f.b.s, cu + 0.018, 0.058, cv, 0.03, 0.022, 0.004, wc(lot.civCol));
        }
      }
    });
  }
}

const CEDAR_DECK = rgb('#b98c5a');
const CEDAR_POST = rgb('#7b5837');
const LIFEGUARD_RED = rgb('#d63e34');
const UMBRELLA_COLS: RGB[] = [
  rgb('#e4573d'),
  rgb('#2a84c6'),
  rgb('#f2c138'),
  rgb('#2ba89d'),
  rgb('#e87c41'),
];
const TOWEL_COLS: RGB[] = [
  rgb('#f07368'),
  rgb('#59b5e6'),
  rgb('#fae06b'),
  rgb('#6ed3b6'),
  rgb('#d98be3'),
];

/** Beach umbrella + wooden lounger/towel pair on the golden sand. */
function beachUmbrellaSpot(lot: Lot, u: number, v: number, idx: number): void {
  const { f } = lot;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const col = wc(UMBRELLA_COLS[idx % UMBRELLA_COLS.length]);
  const towel = wc(TOWEL_COLS[(idx + 2) % TOWEL_COLS.length]);
  // Umbrella pole and tapered octagonal parasol
  f.cyl(f.b.s, u, 0.004, v, 0.005, 0.102, wc(P.white), 6);
  f.cyl(f.b.s, u, 0.094, v, 0.072, 0.024, col, 8, 0.01);
  f.cyl(f.b.s, u, 0.118, v, 0.014, 0.008, wc(P.white), 6, 0.003);
  // Beach towel + low wooden sun lounger beside the umbrella
  detail(f, () => {
    f.box(f.b.s, u + 0.056, 0.005, v + 0.014, 0.036, 0.008, 0.076, towel);
    f.box(f.b.s, u + 0.056, 0.013, v - 0.014, 0.032, 0.014, 0.018, wc(P.white));
  });
}

const PALM_TRUNK = rgb('#8f6b49');
const PALM_FROND = rgb('#3f8f3f');
const PALM_FROND_TIP = rgb('#357a36');
const SEA_OAT_BLADE = rgb('#8fae5a');
const SEA_OAT_HEAD = rgb('#d8c27a');

/**
 * Coconut palm on the sand at local (u, v): a leaning three-section trunk and a crown of drooping fronds (flat boxes
 * radiating at world angles, each a hair higher than the last so no two tops share a plane). Reaches ~0.082 * s from
 * its trunk, so keep trunks that far inside the lot.
 */
function palmTree(lot: Lot, u: number, v: number, s: number, seed: number): void {
  const { f } = lot;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const trunk = wc(PALM_TRUNK);
  const segs = 3;
  const segH = 0.03 * s;
  const lean = (seed % 2 === 0 ? 1 : -1) * 0.011 * s;
  for (let i = 0; i < segs; i++) {
    const r0 = 0.0095 * s * (1 - i * 0.16);
    const r1 = 0.0095 * s * (1 - (i + 1) * 0.16);
    f.cyl(f.b.s, u + (lean * i) / segs, 0.004 + i * segH, v, r0, segH, trunk, 6, r1);
  }
  const cu = u + lean;
  const topY = 0.004 + segs * segH;
  // Coconut cluster hub (top a hair above the first fronds)
  f.box(f.b.s, cu, topY - 0.002, v, 0.02 * s, 0.0125, 0.02 * s, wc(shade(PALM_TRUNK, 0.7)), { noBottom: true });
  const q = f.p(cu, topY, v);
  const fronds = 7;
  const phase = (seed * 0.61) % 1;
  for (let k = 0; k < fronds; k++) {
    const a = ((k + phase) / fronds) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const y0 = topY + 0.002 + k * 0.0035;
    const len = 0.058 * s;
    const mid = 0.012 * s + len * 0.5;
    f.b.s.box(q[0] + dx * mid, y0, q[2] + dz * mid, len, 0.006, 0.015 * s, wc(PALM_FROND), { rotY: Math.atan2(dz, dx), noBottom: true });
    // Drooping tip, a step lower and further out
    const tlen = 0.034 * s;
    const tmid = 0.012 * s + len + tlen * 0.5 - 0.004;
    f.b.s.box(q[0] + dx * tmid, y0 - 0.02 * s, q[2] + dz * tmid, tlen, 0.005, 0.011 * s, wc(PALM_FROND_TIP), { rotY: Math.atan2(dz, dx), noBottom: true });
  }
}

/** Clump of sea oats (slender dune grass with pale seed heads) at local (u, v). */
function seaOatsClump(lot: Lot, u: number, v: number, seed: number): void {
  const { f } = lot;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  detail(f, () => {
    const blades = 5;
    for (let i = 0; i < blades; i++) {
      const a = ((i + (seed % 3) * 0.3) / blades) * Math.PI * 2;
      const ru = Math.cos(a) * 0.016;
      const rv = Math.sin(a) * 0.016;
      const h = 0.046 + ((i * 7 + seed) % 5) * 0.006;
      f.box(f.b.s, u + ru, 0.004, v + rv, 0.0035, h, 0.0035, wc(SEA_OAT_BLADE));
      f.box(f.b.s, u + ru * 1.3, 0.004 + h - 0.004, v + rv * 1.3, 0.0055, 0.014, 0.0055, wc(SEA_OAT_HEAD));
    }
  });
}

/** Elevated coastal lifeguard lookout booth on timber stilts. */
function lifeguardTower(lot: Lot, u: number, v: number): void {
  const { f } = lot;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const postCol = wc(CEDAR_POST);
  const bodyW = 0.11;
  const bodyD = 0.11;
  // Four corner stilts
  for (const du of [-1, 1]) {
    for (const dv of [-1, 1]) {
      f.box(f.b.s, u + du * 0.044, 0.004, v + dv * 0.044, 0.014, 0.096, 0.014, postCol);
    }
  }
  // Elevated lookout deck + cabin + red coastal roof
  const activeLit = lot.abandoned || lot.damaged ? 0 : lot.lit;
  f.box(f.b.s, u, 0.10, v, bodyW + 0.036, 0.014, bodyD + 0.036, wc(CEDAR_DECK));
  f.box(f.b.s, u, 0.114, v, bodyW, 0.076, bodyD, wc(P.white));
  f.box(
    activeLit > 0 ? f.b.e : f.b.g,
    u,
    0.146,
    v + bodyD * 0.5 + 0.002,
    bodyW * 0.72,
    0.028,
    0.004,
    activeLit > 0 ? rgb('#ffe29c') : rgb('#365f82'),
    { e: activeLit > 0 ? 2.75 : 0 }
  );
  f.gable(f.b.s, u, 0.19, v, bodyW + 0.028, bodyD + 0.028, 0.036, wc(LIFEGUARD_RED), true, 0.012);
  detail(f, () => {
    // Red lifeguard rescue buoy accent on the front handrail
    f.box(f.b.s, u - 0.042, 0.122, v + bodyD * 0.5 + 0.014, 0.022, 0.022, 0.008, wc(LIFEGUARD_RED));
  });
}

/**
 * Beach Boardwalk: raised cedar timber promenade along the landward edge, golden sand beachfront
 * with striped umbrellas, sun loungers, a stilted lifeguard tower, a beachfront surf/snack kiosk,
 * sand volleyball on wider lots, warm evening string lamps, and a wooden pleasure pier whenever
 * a side faces water.
 */
export function buildBeachBoardwalk(lot: Lot): void {
  const { f: origF, hu: origHu, hv: origHv, lit, abandoned, damaged, r, waterSides } = lot;
  // Align local +v toward the ocean shore whenever adjacent to water so the raised boardwalk sits
  // inland (away from the shoreline at -hv) and the golden sand beach & pleasure pier meet the water (+hv)!
  const wSide = waterSides.findIndex(Boolean);
  const delta = wSide >= 0 ? wSide : 0;
  const f = delta === 0 ? origF : new Frame(origF.b, origF.cx, origF.cz, origF.y0, (origF.rot + delta) & 3);
  const hu = (delta & 1) === 1 ? origHv : origHu;
  const hv = (delta & 1) === 1 ? origHu : origHv;
  if (buildBeachBoardwalkVariant(lot, f, hu, hv, wSide)) return;
  const alignedLot: Lot = delta === 0 ? lot : { ...lot, f, hu, hv, waterSides: [wSide >= 0, false, false, false] };
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const deckCol = wc(CEDAR_DECK);
  const deckDark = wc(shade(CEDAR_DECK, 0.84));
  const postCol = wc(CEDAR_POST);

  beachTowels(lot, f, hu, hv);

  // Landward raised cedar boardwalk promenade along the back edge (-hv side)
  const bwDepth = Math.min(0.28, hv * 0.52);
  const bwU0 = -hu + 0.02;
  const bwU1 = hu - 0.02;
  const bwV0 = -hv + 0.02;
  const bwV1 = bwV0 + bwDepth;
  const bwCenterV = (bwV0 + bwV1) * 0.5;
  const bwSpanU = bwU1 - bwU0;

  // Support pilings under the boardwalk (y = 0.002..0.022)
  const pilingCols = Math.max(2, Math.round(bwSpanU / 0.36) + 1);
  for (let i = 0; i < pilingCols; i++) {
    const pu = bwU0 + 0.04 + ((bwSpanU - 0.08) * i) / Math.max(1, pilingCols - 1);
    f.box(f.b.s, pu, 0.002, bwV0 + 0.03, 0.024, 0.02, 0.024, postCol);
    f.box(f.b.s, pu, 0.002, bwV1 - 0.03, 0.024, 0.02, 0.024, postCol);
  }
  // Raised cedar deck (y = 0.022..0.042)
  f.box(f.b.s, 0, 0.022, bwCenterV, bwSpanU, 0.02, bwDepth, deckCol, { top: deckCol });
  // Stepped wooden transition stair onto the sand (y = 0.006..0.022)
  f.box(f.b.s, 0, 0.006, bwV1 + 0.036, Math.min(0.32, bwSpanU * 0.42), 0.016, 0.068, deckDark);

  // Subtle plank accent strips & timber back railing
  detail(f, () => {
    const planks = Math.max(4, Math.min(18, Math.round(bwSpanU * 6)));
    for (let i = 1; i < planks; i++) {
      const pu = bwU0 + (bwSpanU * i) / planks;
      f.flat(f.b.s, pu - 0.004, bwV0 + 0.015, pu + 0.004, bwV1 - 0.015, 0.0436, deckDark);
    }
    // Landward wooden railing posts & top bar
    for (let i = 0; i < pilingCols; i++) {
      const pu = bwU0 + 0.04 + ((bwSpanU - 0.08) * i) / Math.max(1, pilingCols - 1);
      f.box(f.b.s, pu, 0.042, bwV0 + 0.018, 0.014, 0.048, 0.014, postCol);
    }
    f.box(f.b.s, 0, 0.082, bwV0 + 0.018, bwSpanU - 0.06, 0.012, 0.016, deckDark);
  });

  // Beachfront Snack & Surf Kiosk standing on the left boardwalk end
  const kioskU = -hu + Math.min(0.22, hu * 0.42);
  const kioskV = bwCenterV;
  f.box(f.b.s, kioskU, 0.042, kioskV, 0.14, 0.058, 0.11, wc(P.woodLight), { top: wc(P.white) });
  f.gable(f.b.s, kioskU, 0.128, kioskV, 0.165, 0.135, 0.034, wc(UMBRELLA_COLS[Math.floor(r(12) * UMBRELLA_COLS.length)]), true, 0.012);
  detail(f, () => {
    for (const du of [-0.062, 0.062]) {
      for (const dv of [-0.046, 0.046]) {
        f.box(f.b.s, kioskU + du, 0.1, kioskV + dv, 0.009, 0.03, 0.009, postCol);
      }
    }
  });
  if (lit > 0 && !boarded) {
    // Steady warm counter strip (`e = 2.85`, replacing 1.0 neon flicker!)
    f.box(f.b.e, kioskU, 0.118, kioskV + 0.056, 0.11, 0.012, 0.008, rgb('#ffd98a'), { e: 2.85 });
  }

  // Lifeguard tower overlooking the water on the right sand corner
  const lgU = hu - Math.min(0.18, hu * 0.34);
  const lgV = bwV1 + Math.min(0.19, (hv - bwV1) * 0.36);
  lifeguardTower(alignedLot, lgU, lgV);

  // Beachfront umbrellas & sun loungers across the golden sand apron
  const sandV0 = bwV1 + 0.12;
  const sandV1 = hv - 0.12;
  const sandCenterV = (sandV0 + sandV1) * 0.5;
  // Sand volleyball fits any lot of two tiles or more (a 2x1 turned either way, 2x2 and up)
  const hasVolleyball = hu >= 0.48 && hv >= 0.48 && hu * hv >= 0.45;
  if (hasVolleyball) {
    // Sand Volleyball Court on the central-left stretch of wide beach lots
    const vcU = -hu * 0.28;
    const vcV = sandCenterV;
    const vcW = Math.min(0.46, hu * 0.44);
    const vcD = Math.min(0.28, (sandV1 - sandV0) * 0.62);
    const lc = wc(LINE);
    f.flat(f.b.s, vcU - vcW * 0.5, vcV - vcD * 0.5, vcU + vcW * 0.5, vcV - vcD * 0.5 + 0.008, 0.007, lc);
    f.flat(f.b.s, vcU - vcW * 0.5, vcV + vcD * 0.5 - 0.008, vcU + vcW * 0.5, vcV + vcD * 0.5, 0.007, lc);
    f.flat(f.b.s, vcU - vcW * 0.5, vcV - vcD * 0.5 + 0.009, vcU - vcW * 0.5 + 0.008, vcV + vcD * 0.5 - 0.009, 0.007, lc);
    f.flat(f.b.s, vcU + vcW * 0.5 - 0.008, vcV - vcD * 0.5 + 0.009, vcU + vcW * 0.5, vcV + vcD * 0.5 - 0.009, 0.007, lc);
    // Volleyball net posts & net band
    f.cyl(f.b.s, vcU, 0.004, vcV - vcD * 0.52, 0.007, 0.105, postCol, 6);
    f.cyl(f.b.s, vcU, 0.004, vcV + vcD * 0.52, 0.007, 0.105, postCol, 6);
    f.box(f.b.s, vcU, 0.068, vcV, 0.006, 0.032, vcD * 1.02, wc(P.white));
  }

  // Place striped beach umbrellas & sun loungers in clean sand zones
  const cols = Math.max(2, Math.min(5, Math.round(hu * 2.4)));
  const rows = Math.max(1, Math.min(3, Math.round((sandV1 - sandV0) * 1.9)));
  let spotIdx = Math.floor(r(7) * 5);
  for (let rIdx = 0; rIdx < rows; rIdx++) {
    const sv = rows === 1 ? sandCenterV : sandV0 + ((sandV1 - sandV0) * (rIdx + 0.5)) / rows;
    for (let cIdx = 0; cIdx < cols; cIdx++) {
      const su = -hu + 0.16 + ((hu * 2 - 0.34) * cIdx) / Math.max(1, cols - 1);
      // Skip overlapping the lifeguard tower or volleyball court
      if (Math.hypot(su - lgU, sv - lgV) < 0.24) continue;
      if (hasVolleyball && su < hu * 0.08 && Math.abs(sv - sandCenterV) < 0.24) continue;
      beachUmbrellaSpot(alignedLot, su, sv, spotIdx++);
    }
  }

  // Palm trees on the sand: tall swaying coconut palms framing the boardwalk transition & beach corners.
  // Trunks stay >= 0.24 inside larger lots (or >= 0.14 on 1x1) so crowns stay cleanly within lot bounds.
  {
    const bigLot = hu >= 0.7 && hv >= 0.7;
    const pScale = bigLot ? 2.05 : 1.15;
    const palmIn = bigLot ? 0.24 : 0.14;
    const palmV = hv - palmIn;
    const palms: Array<[number, number, number]> = [[-hu + palmIn, palmV, pScale]];
    if (hu >= 0.7 || hv >= 0.7) {
      palms.push([hu - palmIn, palmV, pScale * 1.05]);
      palms.push([-hu + palmIn, bwV1 + 0.16, pScale * 0.95]);
      palms.push([hu * 0.42, bwV1 + 0.16, pScale * 0.92]);
    }
    if (hu >= 1.4) palms.push([hu * 0.5, sandCenterV + 0.12, pScale * 0.95]);
    if (hu >= 1.9) palms.push([-hu * 0.62, palmV - 0.02, pScale * 0.9]);
    for (let i = 0; i < palms.length; i++) {
      const [pu, pv, ps] = palms[i];
      // keep clear of the lifeguard tower
      if (Math.hypot(pu - lgU, pv - lgV) < 0.26) continue;
      palmTree(alignedLot, pu, pv, ps, Math.floor(r(20 + i) * 97));
    }
    // Sea oats where the stair meets the dunes: tufts either side of the boardwalk steps, plus the sand edge
    const oatV = bwV1 + 0.05;
    const stairHalf = Math.min(0.32, bwSpanU * 0.42) * 0.5 + 0.05;
    const oatCount = Math.max(2, Math.min(8, Math.round(hu * 3)));
    for (let i = 0; i < oatCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const step = Math.floor(i / 2);
      const ou = side * (stairHalf + 0.06 + step * 0.17);
      if (Math.abs(ou) > hu - 0.08) continue;
      if (Math.hypot(ou - lgU, oatV - lgV) < 0.12) continue;
      seaOatsClump(alignedLot, ou, oatV, i + Math.floor(r(30 + i) * 11));
    }
  }

  // Warm boardwalk lamp posts + catenary seaside festoon garlands (`e = 2.88`)
  if (!boarded) {
    const lampCount = Math.max(2, Math.min(5, Math.round(bwSpanU * 1.6) + 1));
    const lampPts: V3[] = [];
    for (let i = 0; i < lampCount; i++) {
      const lu = bwU0 + 0.08 + ((bwSpanU - 0.16) * i) / Math.max(1, lampCount - 1);
      lampPost(f, lu, bwV1 - 0.028, 0.042, 0.115, lit > 0);
      lampPts.push([lu, 0.15, bwV1 - 0.028]);
    }
    const festCols = [rgb('#ffe08c'), rgb('#ff9f68')];
    for (let i = 0; i < lampPts.length - 1; i++) {
      emitFestoon(f, lampPts[i], lampPts[i + 1], 0.018, 4, 0.014, festCols, lit);
    }
  }

  // Coastal shade tree near the boardwalk corner on larger lots
  if (hu >= 0.7 || hv >= 0.7) {
    shadeTree(alignedLot, hu - 0.14, bwV0 + 0.09, 0.72);
  }

  // Wooden Pleasure Pier extending straight off the ocean shore edge (+v in shore-aligned frame)
  if (wSide !== -1) {
    const pierLen = 0.44;
    const pierW = 0.2;
    const pU = 0;
    const pV = hv + pierLen * 0.5;
    // Timber deck & pilings reaching down into the coastal water
    const botY = Math.min(-0.2, WATER_Y - f.y0 - 0.14);
    f.box(f.b.s, pU, 0.022, pV, pierW, 0.022, pierLen, deckCol, { top: deckDark });
    for (const sA of [-1, 1]) {
      for (const frac of [0.28, 0.82]) {
        const pu = sA * (pierW * 0.42);
        const pv = hv + pierLen * frac;
        f.box(f.b.s, pu, botY, pv, 0.024, 0.022 - botY, 0.024, postCol);
      }
    }
    if (!boarded) {
      lampPost(f, 0, hv + pierLen - 0.05, 0.044, 0.11, lit > 0);
    }
  }
  // Beachfront painted surfboard rack beside the boardwalk!
  detail(f, () => {
    const ru = hu * 0.42;
    const rv = bwV1 + 0.05;
    const surfCols = [rgb('#ef4444'), rgb('#38bdf8'), rgb('#facc15')];
    for (let i = 0; i < 3; i++) {
      f.box(f.b.s, ru + (i - 1) * 0.024, 0.006, rv, 0.014, 0.072, 0.028, wc(surfCols[i]));
    }
  });
}
