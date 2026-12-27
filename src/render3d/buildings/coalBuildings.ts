/**
 * 3D builder for the Coal Mine (`coal_mine`, 1x1, Age I+): a colliery pithead distinct from the ore `mine`.
 *
 * Eras 1-2: timber A-frame pithead over a planked shaft collar, stone/timber winding shed and boiler chimney.
 * Eras 3-4: riveted oxide-red or dark-steel backlegged colliery headframe with twin winding sheaves, brick winding
 *           engine house, tall boiler stack and coal tubs on narrow-gauge rails.
 * Era 5:    concrete & steel Koepe winding tower with cantilevered motor house, enclosed conveyor gantry and tipple.
 *
 * Every era carries glossy anthracite coal stockpile cones, narrow-gauge track with coal tubs, steady warm work
 * lighting (`e = 2.75`, never neon band) only when `lit > 0 && !boarded`, and animated chimney smoke (`smokePuffs`)
 * only when operating (`lit > 0 && !boarded`).
 */
import { rgb, shade, type GeoBatch, type RGB, type V3 } from '../geoKit.ts';
import {
  MARGIN,
  P,
  detail,
  farOnly,
  keepColours,
  pad,
  pitchedRoof,
  plinth,
  smokePuffs,
  tintCol,
  weatherCol,
  type Frame,
  type Lot,
} from './kit.ts';
import { propBarrel, propFenceRun, propHeap, propStock, wallDoor, wallRef, wallWindow } from './industrial.ts';

export type CoalStructureType = 'coal_mine';

const LAMP_GLOW = 2.75;
const LAMP_LENS = rgb('#fcd98a');
const WIN_LIT = rgb('#ffd890');
const WIN_DAY = rgb('#2b333d');
const COAL_PAD = rgb('#4a4846');
const COAL_PILE = rgb('#383d46');
const COAL_SLACK = rgb('#494d55');
const SPOIL_SHALE = rgb('#555961');
const TIPPLE_CLAD = rgb('#5b5e63');
const HEADFRAME_OXIDE = rgb('#8c382c');
const SMOKE_TINT = rgb('#b9b6b0');
const Y0 = 0.008;

/** Slanted square-section prism from `a` to `b`, half-width `w`. Ends sit inside adjacent solids. */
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
  const ring = (c: V3): V3[] =>
    sg.map(([s1, s2]) => [
      c[0] + (p1[0] * s1 + p2[0] * s2) * w,
      c[1] + (p1[1] * s1 + p2[1] * s2) * w,
      c[2] + (p1[2] * s1 + p2[2] * s2) * w,
    ] as V3);
  const ra = ring(a), rb = ring(b);
  const mid: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  for (let k = 0; k < 4; k++) {
    const k2 = (k + 1) % 4;
    const A = ra[k], B = ra[k2], C = rb[k2], D = rb[k];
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

function drawCoalMine(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, r } = lot;
  const s = f.b.s;
  const m = f.b.m;
  const e = f.b.e;
  const boarded = abandoned || damaged || lot.scorched;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;

  // Compacted dark coal-earth yard pad
  pad(f, u0, v0, u1, v1, wc(COAL_PAD), 0, Y0);

  const timber = wc(tintCol(lot, P.timber, 231));
  const woodLt = wc(P.woodLight);
  const stone = wc(P.limestone[3]);
  const brick = wc(tintCol(lot, P.bricks[0], 233));
  const slate = wc(P.slate);
  const slateDk = wc(P.slateDark);
  const steel = wc(P.steel);
  const steelDk = wc(P.steelDark);
  const conc = wc(P.concrete[2]);
  const coal = wc(COAL_PILE);
  const slack = wc(COAL_SLACK);
  const spoilShale = wc(SPOIL_SHALE);
  const tippleClad = wc(TIPPLE_CLAD);

  // Shaft & headframe position (right-centre, clear of track & engine shed)
  const hx = hu * 0.34;
  const hz = -hv * 0.14;

  if (era <= 2) {
    // ---- Age I-II: Timber A-frame pithead, stone-based winding shed, small boiler stack ----
    f.rbox(s, hx - 0.08, hz - 0.07, hx + 0.08, hz + 0.07, Y0, 0.052, timber, { top: shade(timber, 0.8) });
    const top = Y0 + 0.34;
    const bw = 0.055;
    const tw = 0.028;
    detail(f, () => {
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        strut(f, s, [hx + su * bw, Y0, hz + sv * bw], [hx + su * tw, top, hz + sv * tw], 0.0085, timber);
      }
      for (const sv of [-1, 1]) {
        strut(f, s, [hx - tw, top - 0.018, hz + sv * tw], [hx - 0.22, Y0, hz + sv * 0.05], 0.0085, timber);
      }
    });
    farOnly(f, () => f.rbox(s, hx - 0.048, hz - 0.045, hx + 0.048, hz + 0.045, Y0 + 0.052, 0.29, timber));
    f.rbox(s, hx - 0.052, hz - 0.048, hx + 0.052, hz + 0.048, top, 0.014, timber);
    const wy = top + 0.014 + 0.044;
    farOnly(f, () => f.hcylV(s, hz - 0.01, hz + 0.01, hx, wy, 0.044, woodLt, 10, true));
    f.hcylV(m, hz - 0.026, hz + 0.026, hx, wy, 0.007, steelDk, 6, true);
    // Bearing pillow blocks & vertical shaft drop cable
    for (const k of [-1, 1]) {
      f.box(m, hx, top + 0.0145, hz + k * 0.022, 0.018, 0.040, 0.010, steelDk);
    }
    f.cyl(m, hx - 0.020, 0.08, hz, 0.003, wy - 0.08, steelDk, 5, 0.003);

    // Winding shed (-u)
    const eu0 = u0 + 0.04;
    const eu1 = Math.min(eu0 + 0.22, hx - 0.25);
    const ev0 = hz - 0.11;
    const ev1 = hz + 0.11;
    const eb = plinth(f, eu0, ev0, eu1, ev1, Y0, 0.016, stone, 0.004);
    f.rbox(s, eu0, ev0, eu1, ev1, eb, 0.14, shade(timber, 1.15));
    pitchedRoof(f, eu0, ev0, eu1, ev1, eb + 0.14, 0.06, wc(P.terracottaDark), {
      kind: 'gable',
      ridgeU: true,
      overhang: 0.012,
      trim: timber,
      gableWall: shade(timber, 1.12),
    });
    f.face(on ? e : s, eu1, hz, 1, 0, -0.022, 0.022, eb + 0.035, eb + 0.105, on ? WIN_LIT : WIN_DAY, on ? 0.55 : 0, 0.004);
    detail(f, () => {
      strut(f, m, [hx, wy + 0.04, hz], [eu1 + 0.004, eb + 0.11, hz], 0.002, steelDk);
    });

    // Small stone boiler chimney behind the shed
    const cu = (eu0 + eu1) * 0.5;
    const cv = ev0 - 0.07;
    const ch = 0.34;
    f.cyl(s, cu, Y0, cv, 0.038, ch, stone, 8, 0.026);
    f.cyl(m, cu, Y0 + ch, cv, 0.029, 0.012, steelDk, 8);
    if (on) smokePuffs(f, cu, Y0 + ch + 0.014, cv, 0.026, 3, SMOKE_TINT, 6, 3);

    // Timber coal tipple & screening trestle with loading chute over the narrow-gauge track
    const tipU0 = -0.02;
    const tipU1 = 0.1;
    const tipV0 = 0.035;
    const tipV1 = 0.155;
    const tipBaseY = Y0 + 0.095;
    const tipH = 0.09;
    f.rbox(s, tipU0, tipV0, tipU1, tipV1, tipBaseY, tipH, shade(timber, 1.08));
    pitchedRoof(f, tipU0, tipV0, tipU1, tipV1, tipBaseY + tipH, 0.04, wc(P.terracottaDark), {
      kind: 'gable',
      ridgeU: false,
      overhang: 0.01,
      trim: timber,
      gableWall: shade(timber, 1.04),
    });
    detail(f, () => {
      for (const bu of [tipU0 + 0.012, tipU1 - 0.012]) {
        for (const bv of [tipV0 + 0.012, tipV1 - 0.012]) {
          f.box(s, bu, Y0, bv, 0.014, tipBaseY - Y0, 0.014, timber);
        }
      }
      strut(f, s, [tipU0 + 0.012, Y0 + 0.008, tipV1 - 0.012], [tipU1 - 0.012, tipBaseY - 0.006, tipV1 - 0.012], 0.005, timber);
      strut(f, s, [tipU1 - 0.012, Y0 + 0.008, tipV0 + 0.012], [tipU0 + 0.012, tipBaseY - 0.006, tipV0 + 0.012], 0.005, timber);
      strut(f, s, [tipU1 - 0.004, tipBaseY + 0.035, 0.095], [hx - 0.01, Y0 + 0.068, 0.095], 0.015, woodLt);
      strut(f, s, [hx - 0.045, Y0 + 0.11, hz + 0.045], [tipU1 - 0.01, tipBaseY + 0.065, tipV0 + 0.025], 0.012, timber);
    });
    farOnly(f, () => {
      f.rbox(s, tipU0 + 0.008, tipV0 + 0.008, tipU1 - 0.008, tipV1 - 0.008, Y0, tipBaseY - Y0, timber);
    });
  } else if (era <= 4) {
    // ---- Age III-IV: Riveted oxide-red / dark-steel colliery headframe + brick engine house + tall stack ----
    const frameCol = wc(r(235) < 0.55 ? HEADFRAME_OXIDE : steelDk);
    f.rbox(s, hx - 0.078, hz - 0.068, hx + 0.078, hz + 0.068, Y0, 0.068, steelDk, { top: slate });
    const H = 0.43;
    const top = Y0 + H;
    const bw = 0.052;
    const tw = 0.03;
    detail(f, () => {
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        strut(f, m, [hx + su * bw, Y0, hz + sv * bw], [hx + su * tw, top, hz + sv * tw], 0.007, frameCol);
      }
      for (const sv of [-1, 1]) {
        strut(f, m, [hx - tw, top - 0.02, hz + sv * tw], [hx - 0.24, Y0, hz + sv * 0.06], 0.008, frameCol);
      }
      for (const t of [0.42, 0.76]) {
        const w = bw + (tw - bw) * t;
        f.rbox(m, hx - w - 0.004, hz - w - 0.004, hx + w + 0.004, hz + w + 0.004, Y0 + H * t, 0.008, frameCol);
      }
    });
    farOnly(f, () => f.rbox(m, hx - 0.045, hz - 0.045, hx + 0.045, hz + 0.045, Y0 + 0.068, H - 0.068, frameCol));
    f.rbox(m, hx - 0.05, hz - 0.045, hx + 0.05, hz + 0.045, top, 0.012, frameCol);
    const wy = top + 0.012 + 0.05;
    farOnly(f, () => {
      for (const k of [-1, 1]) {
        f.hcylV(m, hz + k * 0.024 - 0.005, hz + k * 0.024 + 0.005, hx, wy, 0.05, steel, 10, true);
      }
    });
    f.hcylV(m, hz - 0.04, hz + 0.04, hx, wy, 0.008, steelDk, 6, true);
    // Bearing pedestals & vertical twin hoist drop cables
    for (const k of [-1, 1]) {
      f.box(m, hx, top + 0.0125, hz + k * 0.036, 0.020, 0.046, 0.010, steelDk);
      f.cyl(m, hx - 0.024, 0.08, hz + k * 0.024, 0.003, wy - 0.08, steelDk, 5, 0.003);
    }
    detail(f, () => {
      f.box(m, hx + 0.036, top + 0.012, hz + 0.032, 0.008, 0.008, 0.008, steelDk);
      f.box(on ? e : s, hx + 0.036, top + 0.02, hz + 0.032, 0.016, 0.012, 0.016, on ? LAMP_LENS : rgb('#7d8288'), on ? { e: LAMP_GLOW } : {});
    });

    // Brick winding engine house (-u)
    const eu0 = u0 + 0.03;
    const eu1 = Math.min(eu0 + 0.21, hx - 0.26);
    const ev0 = hz - 0.115;
    const ev1 = hz + 0.115;
    const eH = 0.2;
    const eb = plinth(f, eu0, ev0, eu1, ev1, Y0, 0.016, stone, 0.004);
    f.rbox(s, eu0, ev0, eu1, ev1, eb, eH, brick);
    for (const k of [-1, 0, 1]) {
      const wv = hz + k * 0.065;
      f.face(on ? e : s, eu1, wv, 1, 0, -0.016, 0.016, eb + 0.045, eb + 0.145, on ? WIN_LIT : WIN_DAY, on ? 0.55 : 0, 0.003);
      detail(f, () => f.face(s, eu1, wv, 1, 0, -0.021, 0.021, eb + 0.145, eb + 0.16, stone, 0, 0.006));
    }
    pitchedRoof(f, eu0, ev0, eu1, ev1, eb + eH, 0.065, slate, {
      kind: 'gable',
      ridgeU: true,
      overhang: 0.012,
      trim: stone,
      gableWall: brick,
    });
    detail(f, () => {
      for (const k of [-1, 1]) {
        strut(f, m, [hx, wy + 0.048, hz + k * 0.024], [eu1 + 0.004, eb + 0.165, hz + k * 0.03], 0.0016, steelDk);
      }
    });

    // Boiler house + tall tapered brick chimney
    const bv1 = ev0 - 0.028;
    const bv0 = Math.max(v0 + 0.03, bv1 - 0.16);
    if (bv1 - bv0 > 0.07) {
      f.rbox(s, eu0, bv0, eu1, bv1, Y0, 0.105, shade(brick, 0.92));
      pitchedRoof(f, eu0, bv0, eu1, bv1, Y0 + 0.105, 0.036, slateDk, {
        kind: 'gable',
        ridgeU: false,
        overhang: 0.008,
        trim: stone,
        gableWall: shade(brick, 0.92),
      });
    }
    const cu = Math.min(eu1 + 0.045, eu0 + 0.24);
    const cv = bv0 + 0.055;
    const ch = 0.52;
    f.cyl(s, cu, Y0, cv, 0.04, ch, brick, 8, 0.027);
    f.cyl(m, cu, Y0 + ch, cv, 0.031, 0.014, steelDk, 8);
    if (on) smokePuffs(f, cu, Y0 + ch + 0.016, cv, 0.032, 3, SMOKE_TINT, 6, 3);

    // Corrugated-steel screening tipple house on steel bents with angled chute onto the coal tubs
    const tipU0 = -0.03;
    const tipU1 = 0.105;
    const tipV0 = 0.04;
    const tipV1 = 0.19;
    const tipBaseY = Y0 + 0.095;
    const tipH = 0.14;
    f.rbox(s, tipU0, tipV0, tipU1, tipV1, tipBaseY, tipH - 0.014, tippleClad);
    f.rbox(m, tipU0 - 0.004, tipV0 - 0.004, tipU1 + 0.004, tipV1 + 0.004, tipBaseY + tipH - 0.014, 0.014, frameCol);
    f.face(on ? e : s, (tipU0 + tipU1) * 0.5, tipV1, 0, 1, -0.026, 0.026, tipBaseY + 0.045, tipBaseY + 0.095, on ? WIN_LIT : WIN_DAY, on ? 0.55 : 0, 0.003);
    pitchedRoof(f, tipU0, tipV0, tipU1, tipV1, tipBaseY + tipH, 0.046, slateDk, {
      kind: 'gable',
      ridgeU: false,
      overhang: 0.01,
      trim: frameCol,
      gableWall: tippleClad,
    });
    detail(f, () => {
      for (const bu of [tipU0 + 0.012, tipU1 - 0.012]) {
        for (const bv of [tipV0 + 0.012, tipV1 - 0.012]) {
          f.box(m, bu, Y0, bv, 0.014, tipBaseY - Y0, 0.014, steelDk);
        }
      }
      strut(f, m, [tipU0 + 0.012, Y0 + 0.008, tipV1 - 0.012], [tipU1 - 0.012, tipBaseY - 0.008, tipV1 - 0.012], 0.0045, steelDk);
      strut(f, m, [tipU1 - 0.012, Y0 + 0.008, tipV1 - 0.012], [tipU0 + 0.012, tipBaseY - 0.008, tipV1 - 0.012], 0.0045, steelDk);
      // Tapered bottom hopper under the screening house
      f.cyl(m, 0.038, Y0 + 0.052, 0.115, 0.018, 0.043, steelDk, 6, 0.036);
      // Angled coal chute feeding onto narrow-gauge tubs & enclosed shaft-to-tipple conveyor bridge
      strut(f, m, [tipU1 - 0.004, tipBaseY + 0.05, 0.115], [hx - 0.01, Y0 + 0.072, 0.115], 0.016, steel);
      f.box(m, hx - 0.012, Y0 + 0.068, 0.115, 0.014, 0.018, 0.042, frameCol);
      strut(f, m, [hx - 0.045, Y0 + 0.118, hz + 0.045], [tipU1 - 0.008, tipBaseY + 0.098, tipV0 + 0.025], 0.016, tippleClad);
    });
    farOnly(f, () => {
      f.rbox(m, tipU0 + 0.008, tipV0 + 0.008, tipU1 - 0.008, tipV1 - 0.008, Y0, tipBaseY - Y0, steelDk);
    });
  } else {
    // ---- Age V: Concrete & steel Koepe shaft tower + enclosed conveyor gantry + coal tipple bunker ----
    const tw = 0.085;
    const shaftH = 0.45;
    f.rbox(s, hx - tw, hz - tw, hx + tw, hz + tw, Y0, shaftH, conc, { top: shade(conc, 1.08) });
    // Cantilevered Koepe motor penthouse
    f.rbox(s, hx - tw - 0.025, hz - tw - 0.015, hx + tw + 0.025, hz + tw + 0.015, Y0 + shaftH, 0.085, steel, { top: slateDk });
    f.face(on ? e : s, hx, hz + tw + 0.015, 0, 1, -0.065, 0.065, Y0 + shaftH + 0.022, Y0 + shaftH + 0.062, on ? WIN_LIT : WIN_DAY, on ? 0.6 : 0, 0.003);
    // Rooftop maintenance gantry + beacon
    f.box(m, hx, Y0 + shaftH + 0.085, hz, 0.14, 0.014, 0.11, steelDk);
    if (on) f.box(e, hx + 0.055, Y0 + shaftH + 0.099, hz - 0.035, 0.016, 0.02, 0.016, LAMP_LENS, { e: LAMP_GLOW });

    // Coal washery & tipple bunker (-u)
    const bu0 = u0 + 0.03;
    const bu1 = bu0 + 0.21;
    const bv0 = hz - 0.1;
    const bv1 = hz + 0.1;
    f.rbox(m, bu0, bv0, bu1, bv1, Y0, 0.2, steelDk, { top: slate });
    f.rbox(s, bu0 + 0.015, bv0 + 0.015, bu1 - 0.015, bv1 - 0.015, Y0 + 0.2, 0.055, conc, { top: shade(conc, 1.06) });
    f.face(on ? e : s, bu1, hz, 1, 0, -0.04, 0.04, Y0 + 0.12, Y0 + 0.165, on ? WIN_LIT : WIN_DAY, on ? 0.52 : 0, 0.003);

    // Inclined enclosed conveyor gantry from shaft collar to washery roof
    strut(f, m, [hx - tw, Y0 + 0.09, hz], [bu1, Y0 + 0.215, hz], 0.022, steel);
    detail(f, () => {
      strut(f, m, [hx - 0.14, Y0, hz], [hx - 0.14, Y0 + 0.145, hz], 0.008, steelDk);
    });

    // Vent stack with clean steam/smoke when running
    const cu = bu0 + 0.055;
    const cv = bv0 - 0.055;
    f.cyl(m, cu, Y0, cv, 0.028, 0.34, steelDk, 8, 0.022);
    if (on) smokePuffs(f, cu, Y0 + 0.345, cv, 0.024, 3, SMOKE_TINT, 6, 3);
  }

  // ---- Terraced dark coal & shale spoil heap (gob pile) ----
  const pileU = u1 - 0.14;
  const pileV = v0 + 0.14;
  f.cyl(s, pileU, Y0, pileV, 0.12, 0.135, coal, 10, 0.024);
  detail(f, () => {
    f.cyl(s, pileU + 0.014, Y0 + 0.095, pileV - 0.014, 0.068, 0.062, spoilShale, 8, 0.012);
    f.cyl(s, pileU - 0.125, Y0, pileV + 0.032, 0.078, 0.088, slack, 8, 0.014);
    f.cyl(s, pileU + 0.01, Y0, pileV + 0.11, 0.048, 0.048, spoilShale, 7, 0.012);
    // Low timber coal-bunker retaining planks anchoring the back and outer corner of the spoil heap
    f.rbox(s, pileU - 0.125, pileV - 0.137, pileU + 0.121, pileV - 0.123, Y0, 0.028, timber);
    f.rbox(s, pileU + 0.123, pileV - 0.137, pileU + 0.137, pileV + 0.105, Y0, 0.028, timber);
  });
  farOnly(f, () => {
    f.cyl(s, pileU - 0.115, Y0, pileV + 0.03, 0.068, 0.072, slack, 6, 0.014);
  });

  // ---- Narrow-gauge coal-tub track from shaft toward street ----
  const t0 = hz + 0.075;
  const t1 = v1 - 0.04;
  if (t1 - t0 > 0.14) {
    detail(f, () => {
      for (let tv = t0 + 0.02; tv < t1 - 0.02; tv += 0.048) {
        f.box(s, hx, Y0, tv, 0.068, 0.005, 0.012, timber);
      }
    });
    for (const k of [-1, 1]) {
      f.rbox(m, hx + k * 0.02 - 0.003, t0, hx + k * 0.02 + 0.003, t1, Y0 + 0.005, 0.006, steel);
    }
    const nT = 3;
    for (let i = 0; i < nT; i++) {
      const tv = t0 + 0.045 + (i * (t1 - t0 - 0.09)) / (nT - 1);
      f.box(m, hx, Y0 + 0.011, tv, 0.042, 0.03, 0.052, steelDk, { top: coal });
    }
  }

  // ---- Steady yard work lamp beside the track (only glow outside engine windows & smoke) ----
  const lampU = hx - 0.085;
  const lampV = v1 - 0.075;
  f.box(m, lampU, Y0, lampV, 0.01, 0.095, 0.01, steelDk);
  if (on) {
    f.box(e, lampU, Y0 + 0.095, lampV, 0.022, 0.02, 0.022, LAMP_LENS, { e: LAMP_GLOW });
  } else {
    f.box(s, lampU, Y0 + 0.095, lampV, 0.022, 0.02, 0.022, rgb('#7d8288'));
  }

  // ---- Pit props / timber stack in front-left yard (near detail) ----
  detail(f, () => {
    const px = u0 + 0.14;
    const pz = v1 - 0.11;
    for (let i = 0; i < 3; i++) {
      f.hcylU(s, px - 0.06, px + 0.06, pz + i * 0.022, Y0 + 0.01, 0.01, woodLt, 5, true);
    }
    f.box(s, px + 0.11, Y0, pz + 0.02, 0.046, 0.032, 0.04, timber);

    // boundary fence with the pit gate on the road side
    const post = era <= 2 ? timber : steelDk;
    propFenceRun(f, u0 + 0.012, v0 + 0.012, u1 - 0.012, v0 + 0.012, Y0, post);
    propFenceRun(f, u0 + 0.012, v0 + 0.012, u0 + 0.012, v1 - 0.012, Y0, post);
    propFenceRun(f, u1 - 0.012, v0 + 0.16, u1 - 0.012, v1 - 0.012, Y0, post);
    propFenceRun(f, u0 + 0.012, v1 - 0.012, hx - 0.11, v1 - 0.012, Y0, post);
    propFenceRun(f, hx + 0.09, v1 - 0.012, u1 - 0.012, v1 - 0.012, Y0, post);
    // lamp room / weigh office beside the track, with coal heaped for the carts
    const ou0 = u1 - 0.17, ou1 = u1 - 0.035, ov0 = v1 - 0.2, ov1 = v1 - 0.08;
    f.rbox(s, ou0, ov0, ou1, ov1, Y0, 0.075, era <= 2 ? shade(timber, 1.15) : brick);
    f.rbox(s, ou0 - 0.01, ov0 - 0.01, ou1 + 0.01, ov1 + 0.01, Y0 + 0.075, 0.016, slateDk);
    const front = wallRef(ou0, ov0, ou1, ov1, 0);
    wallDoor(f, front, -0.032, Y0, 0.056, shade(timber, 0.8), stone);
    wallWindow(f, front, 0.032, Y0 + 0.03, 0.03, 0.026, stone);
    propHeap(f, hu * 0.34 - 0.14, v1 - 0.17, Y0, 0.044, 0.036, coal);
    propHeap(f, hu * 0.34 - 0.18, v1 - 0.11, Y0, 0.03, 0.022, slack);
    propStock(f, u0 + 0.17, v1 - 0.175, Y0, 0.16, timber);
    if (!boarded) {
      propBarrel(f, u0 + 0.06, v1 - 0.19, Y0, steelDk, 1.1);
      propBarrel(f, u0 + 0.06, v1 - 0.23, Y0, timber, 1.1);
    }
  });
}

/** Dedicated colliery builder for `coal_mine` (keepColours preserves anthracite & oxide-red tones). */
export const buildCoalMine = keepColours(drawCoalMine);

export const COAL_BUILDERS: Record<CoalStructureType, (lot: Lot) => void> = {
  coal_mine: buildCoalMine,
};
