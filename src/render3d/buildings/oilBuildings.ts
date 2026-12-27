/**
 * 3D builders for the oil structures (docs/superpowers/plans/2026-12-21-resource-deposits-phase2-oil.md, Task 8).
 *
 * `oil_derrick` (1x1, Age II+): a concrete pad, a tapering four-leg lattice derrick tower (timber in Age II, steel
 * after), a static pumpjack (Sampson post, walking beam, horsehead, counterweight, gearbox and crank) over a red
 * wellhead, and a small stock tank joined to the wellhead by a pipe.
 * `refinery` (1x1, Age III+): storage tanks with cap rings, a distillation column and a reactor with platform rings,
 * a pipe rack, a control shed and a flare stack whose tip glows.
 *
 * Vertex colours only, kit helpers, no randomness beyond `lot.r`, nothing animates. The near props (lattice, braces,
 * rings, rails, pipes, lamps) sit in `detail()`; `farOnly()` supplies one tapered box for the derrick tower and plain
 * cylinders for the tanks and columns. The flare tip and the derrick beacon use the steady accent band (>= 2.5), never
 * the neon band, and exist only on a powered, cared-for lot.
 */
import { rgb, shade, type GeoBatch, type RGB, type V3 } from '../geoKit.ts';
import { AVIATION_BEACON_EMIS } from '../materials3d.ts';
import { MARGIN, P, detail, farOnly, lampPost, pad, tintCol, weatherCol, BEACON, type Frame, type Lot } from './kit.ts';
import { propBarrel, propFenceRun, propHeap, propLadder, propPallet, propStripes, wallDoor, wallRef, wallWindow } from './industrial.ts';

export type OilStructureType = 'oil_derrick' | 'refinery';

/** Steady accent glow band (flare tip, beacon, shed windows): >= 2.5, never the 7 Hz neon band. */
const GLOW = 2.75;
const FLARE_FLAME = [1, 0.62, 0.2] as RGB;
const SHED_WINDOW = [0.99, 0.9, 0.54] as RGB;

/* ------------------------------------------------------------------------------------------ */
/* Local helpers                                                                               */
/* ------------------------------------------------------------------------------------------ */

/** Slanted square-section prism from `a` to `b` (local u, y, v), half-width `w`. Open ended: the ends sit inside other parts. */
function strut(f: Frame, bat: GeoBatch, a: V3, b: V3, w: number, col: RGB): void {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-5) return;
  const d: V3 = [dx / len, dy / len, dz / len];
  const ref: V3 = Math.abs(d[1]) > 0.85 ? [1, 0, 0] : [0, 1, 0];
  const cross = (p: V3, q: V3): V3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const norm = (p: V3): V3 => {
    const l = Math.hypot(p[0], p[1], p[2]) || 1;
    return [p[0] / l, p[1] / l, p[2] / l];
  };
  const p1 = norm(cross(d, ref));
  const p2 = norm(cross(d, p1));
  const sg: Array<[number, number]> = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  const ring = (c: V3): V3[] => sg.map(([s1, s2]) => [c[0] + (p1[0] * s1 + p2[0] * s2) * w, c[1] + (p1[1] * s1 + p2[1] * s2) * w, c[2] + (p1[2] * s1 + p2[2] * s2) * w] as V3);
  const ra = ring(a), rb = ring(b);
  const mid: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  for (let k = 0; k < 4; k++) {
    const k2 = (k + 1) % 4;
    const A = ra[k], B = ra[k2], C = rb[k2], D = rb[k];
    // Outward is away from the axis; flip the winding when the quad would face inward (see Frame.face for the convention).
    const e1: V3 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const e2: V3 = [C[0] - B[0], C[1] - B[1], C[2] - B[2]];
    const n = cross(e1, e2);
    const cx = (A[0] + B[0] + C[0] + D[0]) / 4 - mid[0];
    const cy = (A[1] + B[1] + C[1] + D[1]) / 4 - mid[1];
    const cz = (A[2] + B[2] + C[2] + D[2]) / 4 - mid[2];
    if (n[0] * cx + n[1] * cy + n[2] * cz >= 0) f.quad(bat, A, B, C, D, col);
    else f.quad(bat, B, A, D, C, col);
  }
}

/** Square frustum (a tapered box): half-width `b` at `y`, `t` at `y + h`, four sides and a top. */
function taperBox(f: Frame, bat: GeoBatch, u: number, y: number, v: number, b: number, t: number, h: number, col: RGB): void {
  const sides: Array<[number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  for (const [nu, nv] of sides) {
    const tu = nv, tv = -nu;
    f.quad(
      bat,
      [u + nu * b - tu * b, y, v + nv * b - tv * b],
      [u + nu * b + tu * b, y, v + nv * b + tv * b],
      [u + nu * t + tu * t, y + h, v + nv * t + tv * t],
      [u + nu * t - tu * t, y + h, v + nv * t - tv * t],
      col
    );
  }
  f.flat(bat, u - t, v - t, u + t, v + t, y + h, shade(col, 1.08));
}

/* ------------------------------------------------------------------------------------------ */
/* Oil Derrick                                                                                 */
/* ------------------------------------------------------------------------------------------ */

const PUMP_RED = [0.72, 0.22, 0.18] as RGB;

export function buildOilDerrick(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const accent = wc(lot.civCol);

  // Concrete pad with a darker working skirt.
  const padCol = wc(tintCol(lot, P.concrete[1], 200));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  pad(f, u0, v0, u1, v1, padCol, 0, 0.008);
  const deck = 0.008;

  // ---- Lattice derrick tower (rear left): four slanted legs, rings and X braces; one tapered box far away. ----
  const timber = era <= 2;
  const legCol = wc(timber ? P.timber : P.steelDark);
  const braceCol = wc(timber ? P.woodLight : P.steel);
  const tu = -0.12, tv = -0.14;
  const B = 0.1, T = 0.04, H = 0.52;
  const topY = deck + H;
  const spread = (y: number): number => B + (T - B) * ((y - deck) / H);
  detail(f, () => {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        strut(f, m, [tu + sx * B, deck, tv + sz * B], [tu + sx * T, topY, tv + sz * T], 0.009, legCol);
      }
    }
    const lv = [0, 0.28, 0.56, 0.8, 1].map((k) => deck + H * k);
    for (let i = 1; i < lv.length; i++) {
      const sY = spread(lv[i]);
      // Horizontal ring on each face (not at the foot, which sits in the pad).
      const corners: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (let k = 0; k < 4; k++) {
        const [au, av] = corners[k], [bu, bv] = corners[(k + 1) % 4];
        if (i < lv.length - 1) strut(f, m, [tu + au * sY, lv[i], tv + av * sY], [tu + bu * sY, lv[i], tv + bv * sY], 0.0045, braceCol);
      }
      // X braces between the previous level and this one.
      const sP = spread(lv[i - 1]);
      for (let k = 0; k < 4; k++) {
        const [au, av] = corners[k], [bu, bv] = corners[(k + 1) % 4];
        strut(f, m, [tu + au * sP, lv[i - 1], tv + av * sP], [tu + bu * sY, lv[i], tv + bv * sY], 0.003, braceCol);
        strut(f, m, [tu + bu * sP, lv[i - 1], tv + bv * sP], [tu + au * sY, lv[i], tv + av * sY], 0.003, braceCol);
      }
    }
    // Monkey-board and a ladder up the front face.
    const mbY = deck + H * 0.8;
    f.box(m, tu, mbY - 0.004, tv, spread(mbY) * 2 + 0.03, 0.006, spread(mbY) * 2 + 0.03, shade(braceCol, 0.9));
    f.box(m, tu, deck, tv + B + 0.016, 0.012, 0.4, 0.006, shade(braceCol, 0.8));
  });
  farOnly(f, () => taperBox(f, s, tu, deck, tv, B * 1.08, T * 1.1, H, wc(timber ? P.wood : P.steel)));

  // Crown block, mast and beacon at the top (always drawn: the tower's silhouette).
  f.box(m, tu, topY, tv, 0.11, 0.024, 0.11, accent, { top: shade(accent, 1.1) });
  f.box(m, tu, topY + 0.024, tv, 0.008, 0.04, 0.008, wc(P.steelDark));
  if (on) f.box(f.b.e, tu, topY + 0.064, tv, 0.02, 0.02, 0.02, BEACON, { e: AVIATION_BEACON_EMIS });
  else f.box(s, tu, topY + 0.064, tv, 0.02, 0.02, 0.02, wc(shade(BEACON, 0.5)));

  // ---- Static pumpjack (front right), beam along u. ----
  const pu = 0.14, pv = 0.16;
  const sk = deck + 0.012;
  const pumpCol = wc(PUMP_RED);
  f.rbox(s, pu - 0.14, pv - 0.055, pu + 0.14, pv + 0.055, deck, 0.012, wc(P.concrete[3]), { top: wc(P.concrete[2]) });
  // Sampson post: a tapering four-sided post with a bearing block on top.
  taperBox(f, m, pu, sk, pv, 0.034, 0.011, 0.16, wc(P.steelDark));
  f.box(m, pu, sk + 0.16, pv, 0.02, 0.014, 0.05, wc(P.steel));
  farOnly(f, () => {
    // Walking beam: tilted a touch so the horsehead end sits low (near LOD uses animated Pumpjack in KineticInfra3D).
    const beamFront: V3 = [pu - 0.115, sk + 0.172, pv];
    const beamRear: V3 = [pu + 0.115, sk + 0.205, pv];
    strut(f, m, beamFront, beamRear, 0.0085, wc(P.steel));
    // Horsehead at the front end, polished rod down to the wellhead.
    f.box(m, pu - 0.118, sk + 0.1, pv, 0.028, 0.076, 0.028, pumpCol, { top: shade(pumpCol, 1.1) });
    strut(f, m, [pu - 0.118, sk + 0.096, pv], [pu - 0.118, sk + 0.03, pv], 0.0035, wc(P.hvac));
    // Counterweight at the rear end.
    f.box(m, pu + 0.117, sk + 0.13, pv, 0.04, 0.062, 0.04, wc(P.steelDark));
  });
  // Static gearbox housing on the pad; near LOD draws animated beam, crank & pitman arm in KineticInfra3D.
  f.box(m, pu + 0.07, sk, pv, 0.06, 0.06, 0.05, accent, { top: shade(accent, 1.1) });
  // Wellhead (a small red tree) under the horsehead.
  f.box(m, pu - 0.118, sk, pv, 0.034, 0.024, 0.034, pumpCol, { top: shade(pumpCol, 1.1) });
  detail(f, () => {
    f.cyl(m, pu - 0.118, sk + 0.024, pv, 0.009, 0.014, wc(P.steelDark), 6, 0.009);
  });

  // ---- Stock tank (rear right) and the flow pipe to it. ----
  const ku = 0.25, kv = -0.25, kr = 0.065, kh = 0.09;
  const tankCol = wc(tintCol(lot, era <= 2 ? P.wood : P.hvac, 210));
  f.cyl(s, ku, deck, kv, kr, kh, tankCol, 10, kr, shade(tankCol, 0.9));
  f.cyl(s, ku, deck + kh, kv, kr + 0.004, 0.014, shade(tankCol, 0.8), 10, 0.012);
  detail(f, () => {
    f.cyl(m, ku, deck + kh * 0.45, kv, kr + 0.004, 0.008, wc(P.steelDark), 10, kr + 0.004);
    // Flow pipe: wellhead, back across the pad, then into the tank.
    const pipe = wc(P.steelDark);
    f.box(m, pu - 0.118, deck, (pv + kv) / 2, 0.012, 0.012, Math.abs(pv - kv), pipe);
    f.box(m, (pu - 0.118 + ku) / 2, deck, kv, Math.abs(ku - kr - (pu - 0.118)), 0.012, 0.012, pipe);
    // Hatch on the tank roof.
    f.box(m, ku, deck + kh + 0.014, kv, 0.022, 0.01, 0.022, wc(P.steel));
  });

  // ---- Working yard (near only): fence, engine house, drill pipe on trestles, mud pit, drums and crates. ----
  detail(f, () => {
    const post = wc(era <= 2 ? P.timber : P.steelDark);
    propFenceRun(f, -0.425, -0.425, 0.425, -0.425, deck, post);
    propFenceRun(f, -0.425, -0.425, -0.425, 0.425, deck, post);
    propFenceRun(f, 0.425, -0.425, 0.425, 0.3, deck, post);
    propFenceRun(f, -0.425, 0.425, -0.08, 0.425, deck, post);
    propFenceRun(f, 0.14, 0.425, 0.3, 0.425, deck, post);
    // engine house with a tin roof, door, window and drive pipe to the pumpjack
    const eu0 = -0.38, eu1 = -0.18, ev0 = 0.07, ev1 = 0.23;
    const wall = wc(timber ? P.wood : P.hvac);
    f.rbox(s, eu0, ev0, eu1, ev1, deck, 0.08, wall);
    f.rbox(s, eu0 - 0.012, ev0 - 0.012, eu1 + 0.012, ev1 + 0.012, deck + 0.08, 0.016, wc(P.terracottaDark), { top: shade(wc(P.terracottaDark), 1.14) });
    const front = wallRef(eu0, ev0, eu1, ev1, 0);
    wallDoor(f, front, -0.045, deck, 0.062, wc(P.door), wc(P.limestone[2]));
    wallWindow(f, front, 0.042, deck + 0.032, 0.036, 0.028, wc(P.limestone[2]));
    f.cyl(m, eu0 + 0.035, deck + 0.096, ev0 + 0.035, 0.012, 0.075, wc(P.steelDark), 6, 0.01);
    f.hcylU(m, eu1, pu - 0.14, pv, deck + 0.03, 0.006, wc(P.steel), 6, false);
    // drill pipe laid out on trestles along the front
    for (const bu of [-0.34, -0.14]) f.box(s, bu, deck, 0.355, 0.016, 0.018, 0.07, post);
    for (let k = 0; k < 4; k++) f.hcylU(m, -0.38, -0.1, 0.33 + k * 0.017, deck + 0.025, 0.0065, wc(k % 2 ? P.steel : P.copperDark), 5, true);
    // mud pit behind the pumpjack and a tool box
    f.rbox(s, 0.02, -0.38, 0.15, -0.25, deck, 0.016, wc(P.concrete[0]));
    f.flat(s, 0.03, -0.37, 0.14, -0.26, deck + 0.0185, wc(P.slateDark));
    propHeap(f, 0.0, 0.0, deck, 0.022, 0.018, wc(P.gravel));
    // hazard kerb along the pumpjack plinth and a ladder on the stock tank
    propStripes(f, pu, pv + 0.055, 0, 1, -0.14, 0.14, deck, deck + 0.012, 0.0016);
    propLadder(f, ku, kv + kr, 0, 1, deck, deck + kh + 0.012, wc(P.steelDark), 0.004);
    if (!boarded) {
      propBarrel(f, -0.38, -0.02, deck, wc(P.red), 1.1);
      propBarrel(f, -0.335, -0.01, deck, wc(P.copperDark), 1.1);
      propBarrel(f, -0.37, -0.065, deck, wc(P.copperDark), 1.1);
      propPallet(f, 0.3, -0.07, deck, wc(P.woodLight), 2);
    }
  });

  // Yard lamp near the road (steady glow when powered).
  if (!boarded) lampPost(f, 0.38, 0.38, deck, 0.1, on);
}

/* ------------------------------------------------------------------------------------------ */
/* Refinery                                                                                    */
/* ------------------------------------------------------------------------------------------ */

interface TankSpec {
  u: number;
  v: number;
  r: number;
  h: number;
}

export function buildRefinery(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const accent = wc(lot.civCol);
  const modern = era >= 4;

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  pad(f, u0, v0, u1, v1, wc(tintCol(lot, P.concrete[2], 200)), 0, 0.008);
  const deck = 0.008;

  // ---- Storage tanks (front row): two in Age III, three after. ----
  const tanks: TankSpec[] = [
    { u: -0.24, v: 0.22, r: 0.115, h: 0.15 },
    { u: 0.04, v: 0.27, r: 0.095, h: 0.13 },
  ];
  if (modern) tanks.push({ u: 0.3, v: 0.2, r: 0.075, h: 0.1 });
  const tankCol = wc(tintCol(lot, modern ? P.white : rgb('#bdb8a8'), 210));
  const roofCol = wc(P.slateDark);
  for (const t of tanks) {
    detail(f, () => {
      f.cyl(s, t.u, deck, t.v, t.r, t.h, tankCol, 12, t.r, shade(tankCol, 0.92));
      // Cone roof, a civ-coloured band, and a top cap ring.
      f.cyl(s, t.u, deck + t.h, t.v, t.r + 0.004, 0.02, roofCol, 12, t.r * 0.18);
      f.cyl(m, t.u, deck + t.h * 0.5, t.v, t.r + 0.004, 0.012, accent, 12, t.r + 0.004);
      f.cyl(m, t.u, deck + t.h - 0.02, t.v, t.r + 0.006, 0.007, wc(P.steel), 12, t.r + 0.006);
      // Access stair on the side facing the road.
      f.box(m, t.u + t.r * 0.7, deck, t.v + t.r * 0.7, 0.012, t.h, 0.012, wc(P.steelDark));
    });
    farOnly(f, () => f.cyl(s, t.u, deck, t.v, t.r, t.h + 0.02, tankCol, 8, t.r, shade(tankCol, 0.92)));
  }
  if (!modern) {
    // Age III: a small pump house where the third tank goes later.
    f.box(s, 0.3, deck, 0.2, 0.14, 0.07, 0.11, wc(P.stucco[0]), { top: wc(P.slate) });
  }

  // ---- Distillation column and reactor (rear left), with platform rings and a ladder. ----
  const colCol = wc(tintCol(lot, modern ? P.modern[1] : P.steel, 220));
  const columns: TankSpec[] = [
    { u: -0.27, v: -0.24, r: 0.052, h: 0.46 },
    { u: -0.1, v: -0.28, r: 0.035, h: 0.3 },
  ];
  for (const c of columns) {
    detail(f, () => {
      f.cyl(s, c.u, deck, c.v, c.r, c.h, colCol, 12, c.r, shade(colCol, 0.92));
      f.dome(s, c.u, deck + c.h, c.v, c.r, shade(colCol, 0.96), 12, 3, 1);
      for (const k of [0.3, 0.55, 0.8]) {
        f.cyl(m, c.u, deck + c.h * k, c.v, c.r + 0.018, 0.006, wc(P.steelDark), 12, c.r + 0.018);
      }
      if (modern) f.cyl(m, c.u, deck + c.h * 0.42, c.v, c.r + 0.003, 0.014, accent, 12, c.r + 0.003);
      f.box(m, c.u + c.r + 0.008, deck, c.v, 0.008, c.h * 0.85, 0.014, wc(P.steelDark));
    });
    farOnly(f, () => f.cyl(s, c.u, deck, c.v, c.r, c.h + 0.03, colCol, 8, c.r * 0.9, shade(colCol, 0.92)));
  }

  // ---- Pipe rack across the middle with links to the column and tanks. ----
  detail(f, () => {
    const post = wc(P.steelDark);
    const pipeA = wc(P.steel);
    const pipeB = wc(P.red);
    for (const pu of [-0.36, -0.12, 0.12, 0.36]) {
      f.box(m, pu, deck, -0.02, 0.012, 0.063, 0.012, post);
      f.box(m, pu, deck + 0.063, -0.02, 0.016, 0.008, 0.05, post);
    }
    f.hcylU(m, -0.4, 0.4, -0.032, deck + 0.09, 0.009, pipeA, 8, true);
    f.hcylU(m, -0.4, 0.4, -0.008, deck + 0.088, 0.007, pipeB, 8, true);
    // Ground links from the rack to the column base and to each tank.
    f.box(m, -0.2, deck, -0.13, 0.01, 0.01, 0.22, pipeA);
    f.box(m, -0.3, deck, 0.04, 0.01, 0.01, 0.13, pipeA);
    f.box(m, 0.04, deck, 0.08, 0.01, 0.01, 0.2, pipeA);
    // Knockout drum on saddles near the flare.
    f.hcylU(m, 0.2, 0.34, -0.14, deck + 0.026, 0.02, wc(P.hvac), 8, true);
    for (const su of [0.23, 0.31]) f.box(m, su, deck, -0.14, 0.012, 0.012, 0.03, post);
  });

  // ---- Control shed (rear middle) with warm windows. ----
  const shedU = 0.12, shedV = -0.31;
  f.box(s, shedU, deck, shedV, 0.14, 0.07, 0.08, wc(P.stucco[3]), { top: wc(P.slate) });
  if (on) {
    f.box(f.b.e, shedU - 0.03, deck + 0.03, shedV + 0.042, 0.03, 0.02, 0.004, SHED_WINDOW, { e: GLOW });
    f.box(f.b.e, shedU + 0.03, deck + 0.03, shedV + 0.042, 0.03, 0.02, 0.004, SHED_WINDOW, { e: GLOW });
  } else {
    f.box(s, shedU - 0.03, deck + 0.03, shedV + 0.042, 0.03, 0.02, 0.004, wc(P.winDay));
    f.box(s, shedU + 0.03, deck + 0.03, shedV + 0.042, 0.03, 0.02, 0.004, wc(P.winDay));
  }

  // ---- Flare stack (rear right): always drawn, the refinery's far silhouette. ----
  const fu = 0.34, fv = -0.31;
  f.box(m, fu, deck, fv, 0.05, 0.02, 0.05, wc(P.steelDark), { top: wc(P.steel) });
  const stackH = 0.6;
  f.cyl(m, fu, deck + 0.02, fv, 0.012, stackH, wc(P.steel), 8, 0.008);
  const tipY = deck + 0.02 + stackH;
  f.cyl(m, fu, tipY, fv, 0.014, 0.008, wc(P.steelDark), 8, 0.014);
  if (on) {
    // Compact pilot ember inside burner collar (near-LOD dynamic flare owns the tall plume); tall static flame at far LOD.
    f.cyl(f.b.e, fu, tipY + 0.008, fv, 0.010, 0.010, FLARE_FLAME, 6, 0.004, undefined, GLOW);
    farOnly(f, () => f.cyl(f.b.e, fu, tipY + 0.008, fv, 0.012, 0.048, FLARE_FLAME, 6, 0.002, undefined, GLOW));
  } else f.cyl(s, fu, tipY + 0.008, fv, 0.012, 0.05, wc(P.steelDark), 6, 0.002);
  detail(f, () => {
    f.box(m, fu + 0.016, deck + 0.02, fv, 0.007, stackH * 0.8, 0.007, wc(P.steelDark));
    f.cyl(m, fu, deck + 0.02 + stackH * 0.45, fv, 0.02, 0.006, wc(P.steelDark), 8, 0.02);
  });

  // ---- Tank bund, perimeter fence, tank ladders and a drum store (near only). ----
  detail(f, () => {
    const post = wc(P.steelDark);
    const bund = wc(P.concrete[0]);
    f.rbox(s, -0.385, 0.375, 0.39, 0.39, deck, 0.026, bund);
    f.rbox(s, -0.385, 0.08, -0.37, 0.375, deck, 0.026, bund);
    propStripes(f, 0, 0.39, 0, 1, -0.385, 0.385, deck + 0.004, deck + 0.02, 0.0016);
    propFenceRun(f, -0.43, -0.43, 0.43, -0.43, deck, post);
    propFenceRun(f, -0.43, -0.43, -0.43, 0.43, deck, post);
    propFenceRun(f, 0.43, -0.43, 0.43, 0.43, deck, post);
    for (const t of tanks.slice(0, 2)) propLadder(f, t.u, t.v + t.r, 0, 1, deck, deck + t.h + 0.008, post, 0.008);
    if (!boarded) {
      for (const [bu, bv, red] of [[-0.02, -0.39, 0], [-0.065, -0.39, 1], [-0.04, -0.35, 0]]) propBarrel(f, bu, bv, deck, wc(red ? P.red : P.copperDark), 1.1);
    }
  });

  // Walkway lamps along the yard edge (steady glow when powered).
  if (!boarded) {
    detail(f, () => {
      lampPost(f, -0.4, -0.1, deck, 0.1, on);
      lampPost(f, 0.4, 0.0, deck, 0.1, on);
    });
  }
}

export const OIL_BUILDERS: Record<OilStructureType, (lot: Lot) => void> = {
  oil_derrick: buildOilDerrick,
  refinery: buildRefinery,
};
