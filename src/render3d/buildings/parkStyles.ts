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
import { rgb, shade, type RGB } from '../geoKit.ts';
import { emitBroadleafTree, emitConifer } from '../vegetation3d.ts';
import { P, bench, detail, fountain, lampPost, pad, parapet, weatherCol, type Lot } from './kit.ts';

const RUBBER_RED = rgb('#c2543f');
const RUBBER_TEAL = rgb('#3c9a8c');
const COURT_BLUE = rgb('#3f6fa8');
const COURT_GREEN = rgb('#4f8a4c');
const COURT_CLAY = rgb('#c46a3f');
const TRACK = rgb('#b9553a');
const LINE = rgb('#f4f1e8');
const STALL_STRIPES: RGB[] = [rgb('#d94a3a'), rgb('#2f7fc4'), rgb('#f0b429'), rgb('#3f9a52'), rgb('#9b59b6'), rgb('#e8833a')];
const PRODUCE: RGB[] = [rgb('#e5533d'), rgb('#f2a93b'), rgb('#7cb342'), rgb('#f5d547'), rgb('#8e5bb0')];
const FLOWERS: RGB[] = [rgb('#f472b6'), rgb('#facc15'), rgb('#f87171'), rgb('#c084fc'), rgb('#fb923c')];
const LEAF_PLANTER = rgb('#4f9a3a');
const LEAF_SHADE = rgb('#3f8f3a');

/** Square stone planter with a tree, at local (u, v). */
function planterTree(lot: Lot, u: number, v: number, s: number): void {
  const { f } = lot;
  const half = 0.05 * s + 0.02;
  f.box(f.b.s, u, 0.004, v, half * 2, 0.028, half * 2, weatherCol(lot, P.limestone[2]), { top: weatherCol(lot, P.lawnDark) });
  const q = f.p(u, 0.032, v);
  emitBroadleafTree(f.b.s, q[0], q[1], q[2], 0.62 * s, LEAF_PLANTER, true);
}

/** Full-size shade tree standing on the ground at local (u, v). */
function shadeTree(lot: Lot, u: number, v: number, s: number): void {
  const q = lot.f.p(u, 0.004, v);
  emitBroadleafTree(lot.f.b.s, q[0], q[1], q[2], s, LEAF_SHADE);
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
  // Paving pattern: darker cross bands and a pale compass disk
  const band = wc(shade(P.paving, 0.86));
  pad(f, -0.045 * k, -hv + 0.03, 0.045 * k, hv - 0.03, band, 0.002, 0.004);
  pad(f, -hu + 0.03, -0.045 * k, hu - 0.03, 0.045 * k, band, 0.002, 0.004);
  // Layer heights (pad() is at least 0.006 tall): bands top 0.008, outer disk 0.010, inner disk 0.011
  f.cyl(f.b.s, 0, 0.004, 0, 0.24 * k, 0.006, wc(P.limestone[0]), 16);
  f.cyl(f.b.s, 0, 0.005, 0, 0.2 * k, 0.006, wc(shade(P.limestone[2], 0.92)), 16);
  // Centrepiece: fountain (larger squares get a statue on a plinth in it)
  fountain(f, 0, 0, 0.15 * k, 0.011, lit > 0 && !boarded);
  if (k >= 2) {
    f.box(f.b.s, 0, 0.07, 0, 0.06, 0.05, 0.06, wc(P.limestone[1]));
    f.cyl(f.b.m, 0, 0.12, 0, 0.022, 0.09, wc(P.copper), 6, 0.012);
  }
  // Planter trees: corners, plus mid-edge ones on bigger squares
  const pu = hu - 0.11, pv = hv - 0.11;
  for (const [u, v] of [[-pu, -pv], [pu, -pv], [-pu, pv], [pu, pv]]) planterTree(lot, u, v, 1);
  if (k >= 2) for (const [u, v] of [[0, -pv], [0, pv], [-pu, 0], [pu, 0]]) planterTree(lot, u, v, 1.1);
  // Benches facing the fountain, lamps on the diagonals
  const br = 0.27 * k;
  bench(f, 0, br, true, 0.006);
  bench(f, 0, -br, true, 0.006);
  bench(f, br, 0, false, 0.006);
  bench(f, -br, 0, false, 0.006);
  if (!boarded) {
    const lr = 0.22 * k;
    for (const [u, v] of [[lr, lr], [-lr, lr], [lr, -lr], [-lr, -lr]]) lampPost(f, u, v, 0.006, 0.1, lit > 0);
  }
  // Bollards on the cross band ends and a café table or two
  detail(f, () => {
    for (const [u, v] of [[0, hv - 0.06], [0, -hv + 0.06], [hu - 0.06, 0], [-hu + 0.06, 0]]) {
      f.cyl(f.b.s, u, 0.004, v, 0.008, 0.026, wc(P.steelDark), 5);
    }
    const cu = (r(3) > 0.5 ? 1 : -1) * 0.3 * k, cv = 0.12 * k;
    f.cyl(f.b.s, cu, 0.004, cv, 0.018, 0.022, wc(P.white), 6);
    f.cyl(f.b.s, cu, 0.03, cv, 0.04, 0.004, wc(STALL_STRIPES[Math.floor(r(4) * STALL_STRIPES.length)]), 8, 0.004);
  });
}

/** One striped market stall: counter, poles and a gabled canopy, produce crates on the counter. */
function marketStall(lot: Lot, u: number, v: number, col: RGB, alongU: boolean, salt: number): void {
  const { f, r } = lot;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const su = alongU ? 0.13 : 0.09, sv = alongU ? 0.09 : 0.13;
  f.box(f.b.s, u, 0.004, v, su * 0.92, 0.032, sv * 0.6, wc(P.woodLight), { top: wc(P.wood) });
  f.gable(f.b.s, u, 0.072, v, su, sv, 0.032, wc(col), alongU, 0.01);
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
  pad(f, -0.05, -hv + 0.03, 0.05, hv - 0.03, wc(shade(P.paving, 0.84)), 0.002, 0.004);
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
  // Walks: cross + border loop
  pad(f, -0.05 * k, -hv + 0.03, 0.05 * k, hv - 0.03, gravel, 0.004, 0.005);
  pad(f, -hu + 0.03, -0.05 * k, hu - 0.03, 0.05 * k, gravel, 0.004, 0.005);
  const bu = hu - 0.06, bv = hv - 0.06, bw = 0.028;
  pad(f, -bu, -bv, bu, -bv + bw, gravel, 0.004, 0.005);
  pad(f, -bu, bv - bw, bu, bv, gravel, 0.004, 0.005);
  pad(f, -bu, -bv, -bu + bw, bv, gravel, 0.004, 0.005);
  pad(f, bu - bw, -bv, bu, bv, gravel, 0.004, 0.005);
  // Parterres: hedge frames with flower strips inside
  const hedge = wc(P.hedge);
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
  // Lily pool in the centre, topiary cones at the walk ends
  f.cyl(f.b.s, 0, 0.004, 0, 0.1 * k, 0.018, wc(P.limestone[2]), 12);
  f.cyl(f.b.g, 0, 0.023, 0, 0.085 * k, 0.002, P.water, 12, 0.085 * k);
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.6;
      f.cyl(f.b.s, Math.cos(a) * 0.05 * k, 0.026, Math.sin(a) * 0.05 * k, 0.012, 0.002, rgb('#6fbf5a'), 6);
    }
  });
  for (const [u, v] of [[0, bv - 0.07], [0, -bv + 0.07], [bu - 0.07, 0], [-bu + 0.07, 0]]) {
    const q = f.p(u, 0.009, v);
    emitConifer(f.b.s, q[0], q[1], q[2], 0.55, wc(rgb('#2e7242')));
  }
  bench(f, 0.14 * k, 0.075 * k, true, 0.009);
  bench(f, -0.14 * k, -0.075 * k, true, 0.009);
  if (!boarded) {
    lampPost(f, 0.09 * k, 0.09 * k, 0.009, 0.085, lit > 0);
    lampPost(f, -0.09 * k, -0.09 * k, 0.009, 0.085, lit > 0);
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
  // Slide tower + chute (on the red pad)
  {
    const tu = -0.24 * k, tv = 0.12 * k;
    f.box(s, tu, 0.004, tv, 0.05, 0.065, 0.05, wc(rgb('#f2c230')));
    f.gable(s, tu, 0.069, tv, 0.06, 0.06, 0.03, wc(rgb('#d9483b')), true, 0.005);
    for (let i = 0; i < 5; i++) f.box(m, tu + 0.04 + i * 0.016, 0.06 - i * 0.012, tv, 0.018, 0.006, 0.026, wc(rgb('#3b82c4')));
  }
  // Climbing dome (on the teal pad) and a seesaw
  f.dome(m, 0.25 * k, 0.004, -0.2 * k, 0.07, wc(rgb('#e8833a')), 6, 2, 1);
  detail(f, () => {
    const su = 0.07 * k, sv = -0.32 * k;
    f.box(m, su, 0.004, sv, 0.012, 0.018, 0.012, wc(P.steelDark));
    f.box(s, su, 0.022, sv, 0.12, 0.005, 0.016, wc(rgb('#3f9a52')));
  });
  // Shade trees, parents' benches, lamps, low fence with a street-side gate
  shadeTree(lot, hu - 0.12, hv - 0.12, 0.9);
  shadeTree(lot, -hu + 0.12, hv - 0.1, 0.85);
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
    lampPost(f, -0.05 * k, hv - 0.08, 0.004, 0.09, lit > 0);
    lampPost(f, hu - 0.08, -hv + 0.08, 0.004, 0.09, lit > 0);
  }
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
  if (Math.min(hu, hv) >= 1) {
    // Running track around a pitch
    const tu = hu - 0.06, tv = hv - 0.06, lane = 0.09;
    pad(f, -tu, -tv, tu, tv, wc(TRACK), 0.003, 0.004);
    pad(f, -tu + lane, -tv + lane, tu - lane, tv - lane, wc(COURT_GREEN), 0.003, 0.0075); // top 0.0105, above the track's 0.009
    const lc = wc(LINE);
    for (const o of [0.03, 0.06]) {
      f.flat(f.b.s, -tu + o, -tv + o, tu - o, -tv + o + 0.004, 0.0096, lc);
      f.flat(f.b.s, -tu + o, tv - o - 0.004, tu - o, tv - o, 0.0096, lc);
    }
    // pitch markings: halfway line, centre circle hint, goals
    const pu = tu - lane - 0.04, pv = tv - lane - 0.04;
    // centre circle as a white disk with a green disk on it, then the halfway line on top of both
    f.cyl(f.b.s, 0, 0.0105, 0, 0.12, 0.0006, lc, 16);
    f.cyl(f.b.s, 0, 0.0105, 0, 0.112, 0.0012, wc(COURT_GREEN), 16);
    f.flat(f.b.s, -pu, -0.003, pu, 0.003, 0.0122, lc);
    detail(f, () => {
      for (const su of [-1, 1]) {
        f.box(f.b.m, su * pu, 0.008, 0, 0.006, 0.035, Math.min(0.16, pv * 0.35), wc(P.white));
      }
      // a small stand of benches along one side
      for (let i = -2; i <= 2; i++) f.box(f.b.s, i * 0.18, 0.004, hv - 0.03, 0.14, 0.02, 0.03, wc(P.concrete[1]));
    });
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
  if (!boarded) {
    lampPost(f, -hu + 0.04, -hv + 0.04, 0.004, 0.12, lit > 0);
    lampPost(f, hu - 0.04, hv - 0.04, 0.004, 0.12, lit > 0);
  }
}
