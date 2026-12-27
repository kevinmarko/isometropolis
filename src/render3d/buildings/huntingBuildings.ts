/**
 * 3D builders for the Hunting Lodge (docs/superpowers/plans/2026-12-21-resource-deposits-phase3-fish-game.md, Task 8).
 *
 * `hunting_lodge` (1x1, Age I+): a log cabin on a low stone base with a steep shingled roof, its door on the street
 * side with a pair of antlers mounted over it and one steady lamp beside it, a small stone chimney poking through the
 * back slope, and a yard with a drying rack (a hide and a smaller pelt hanging from the bar) and a woodpile with a
 * chopping stump. Everything is static: no smoke, no flag cloth, no moving parts.
 *
 * The era shifts colour only (log, timber trim, roof covering, stone base and chimney); the shape is the same in every
 * age. Vertex colours only, kit helpers, no randomness beyond `lot.r` (a small per-lot tint). The colours are authored
 * natural materials, so the builder runs under `keepColours` and the city colour grade does not turn the logs blue.
 *
 * Near / far (kit `detail()` / `farOnly()`): the log courses, window, step, antlers, rack, hides, woodpile and chimney
 * cap are near-only. The cabin walls, roof, door, chimney stack and the lamp are always drawn (the silhouette and the
 * night glow). `farOnly()` adds one plain bone-coloured bar over the door in place of the antlers. The lamp is the only
 * emissive piece: a steady-band lens (>= 2.5, never the neon band), drawn only on a powered, cared-for lot.
 */
import { rgb, shade, type GeoBatch, type RGB, type V3 } from '../geoKit.ts';
import { MARGIN, P, detail, farOnly, keepColours, pad, pitchedRoof, tintCol, weatherCol, type Frame, type Lot } from './kit.ts';
import { propFenceRun } from './industrial.ts';

export type HuntingStructureType = 'hunting_lodge';

/** Steady lamp glow: the steady band is >= 2.5, never the 7 Hz neon / window band below it. */
const LAMP_GLOW = 2.75;
const LAMP_LENS = rgb('#fcd98a');
const BONE = rgb('#d9cfb8');
const HIDE = rgb('#b98d5c');
const PELT = rgb('#8a6847');
const PAD_EARTH = rgb('#7d6746');
const WINDOW_PANE = rgb('#2f3a48');

/** Era 1..5 palettes (index = era - 1): only colours change between ages, never the shape. */
const LOG = ['#94683a', '#82583a', '#6f4e34', '#64503e', '#52453b'].map(rgb);
const TIMBER = ['#5c4126', '#4e3626', '#46342a', '#3b3a3a', '#2f3438'].map(rgb);
const ROOF = ['#8a6a38', '#6a4a30', '#54402f', '#4a4f52', '#3b4448'].map(rgb);
const STONE = ['#8c8678', '#85806f', '#7a766d', '#8f908c', '#9aa0a3'].map(rgb);

/* ------------------------------------------------------------------------------------------ */
/* Layout (local u across the lot, v toward the street, y up)                                  */
/* ------------------------------------------------------------------------------------------ */
const DECK = 0.008;
/** Cabin footprint: set toward the back of the lot, ridge along u, door on the +v (street) wall. */
const CU0 = -0.4, CU1 = 0.1, CV0 = -0.42, CV1 = -0.06;
const BASE_H = 0.03;
const WALL_Y = DECK + BASE_H;
const WALL_H = 0.15;
const WALL_TOP = WALL_Y + WALL_H;
const ROOF_H = 0.25;
const COURSES = 5;
const DOOR_U = -0.13;
/** Where the street door stands: local u along the street wall, and the v of that wall. The tests measure what hangs beside it from here. */
export const LODGE_DOOR = { u: DOOR_U, v: CV1 } as const;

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
    // Outward is away from the axis; flip the winding when the quad would face inward.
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

/** Mirrored pair of antlers (a curving main beam of two struts and two tines each) mounted on the wall plane `v`. */
function antlers(f: Frame, bat: GeoBatch, u: number, y: number, v: number, col: RGB): void {
  for (const s of [-1, 1]) {
    const beam: V3[] = [[u + s * 0.012, y, v], [u + s * 0.036, y + 0.011, v], [u + s * 0.05, y + 0.026, v]];
    strut(f, bat, beam[0], beam[1], 0.0034, col);
    strut(f, bat, beam[1], beam[2], 0.003, col);
    // Two tines rising from the beam.
    strut(f, bat, [u + s * 0.026, y + 0.0065, v], [u + s * 0.03, y + 0.024, v], 0.0026, col);
    strut(f, bat, [u + s * 0.043, y + 0.0185, v], [u + s * 0.04, y + 0.033, v], 0.0024, col);
  }
}

function drawLodge(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const k = Math.max(0, Math.min(4, era - 1));
  const logCol = wc(tintCol(lot, LOG[k], 211));
  const timber = wc(tintCol(lot, TIMBER[k], 213));
  const roofCol = wc(tintCol(lot, ROOF[k], 215));
  const stone = wc(tintCol(lot, STONE[k], 217));
  const chink = shade(logCol, 0.9);
  const door = shade(timber, 0.72);
  const um = (CU0 + CU1) / 2, vm = (CV0 + CV1) / 2;

  // ---- Yard: packed earth. ----
  pad(f, -hu + MARGIN, -hv + MARGIN, hu - MARGIN, hv - MARGIN, wc(PAD_EARTH), 0, DECK);

  // ---- Cabin: stone base, log walls, steep roof. ----
  f.rbox(s, CU0 - 0.012, CV0 - 0.012, CU1 + 0.012, CV1 + 0.012, DECK, BASE_H, stone, { top: shade(stone, 1.06) });
  f.rbox(s, CU0, CV0, CU1, CV1, WALL_Y, WALL_H, chink);
  pitchedRoof(f, CU0, CV0, CU1, CV1, WALL_TOP, ROOF_H, roofCol, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.026,
    trim: timber,
    gableWall: shade(logCol, 0.97),
  });

  // Log courses (near only): the front and back walls carry the long logs, the end walls the short ones, each one
  // sticking out a little past the corner like a notched cabin. The walls underneath are the darker chinking colour.
  detail(f, () => {
    const pitch = WALL_H / COURSES;
    const rh = pitch * 0.8;
    const lo = 0.01;
    for (let c = 0; c < COURSES; c++) {
      const y = WALL_Y + c * pitch + (pitch - rh) / 2;
      // Alternate which pair of walls pokes past the corner, as real notched corners do.
      const longU = c % 2 === 0 ? lo : 0;
      const longV = c % 2 === 0 ? 0 : lo;
      const top = shade(logCol, 1.08);
      f.rbox(s, CU0 - longU, CV1, CU1 + longU, CV1 + 0.008, y, rh, logCol, { top });
      f.rbox(s, CU0 - longU, CV0 - 0.008, CU1 + longU, CV0, y, rh, logCol, { top });
      f.rbox(s, CU1, CV0 - longV, CU1 + 0.008, CV1 + longV, y, rh, shade(logCol, 0.94), { top });
      f.rbox(s, CU0 - 0.008, CV0 - longV, CU0, CV1 + longV, y, rh, shade(logCol, 0.94), { top });
    }
  });

  // ---- Door (always drawn: the street front): timber surround, dark leaf, a stone step. ----
  f.box(s, DOOR_U, WALL_Y, CV1 + 0.0055, 0.09, 0.1, 0.011, timber);
  f.box(s, DOOR_U, WALL_Y, CV1 + 0.0075, 0.066, 0.09, 0.015, door);
  detail(f, () => {
    f.box(s, DOOR_U, DECK, CV1 + 0.03, 0.1, 0.018, 0.034, stone, { top: shade(stone, 1.08) });
    // Latch plate on the leaf.
    f.box(m, DOOR_U + 0.021, WALL_Y + 0.045, CV1 + 0.0165, 0.01, 0.01, 0.003, wc(P.steelDark));
    // A small window with shutters, left of the door.
    const wu = -0.3;
    f.box(s, wu, WALL_Y + 0.048, CV1 + 0.0065, 0.054, 0.046, 0.013, timber);
    f.box(s, wu, WALL_Y + 0.05, CV1 + 0.0085, 0.038, 0.032, 0.016, wc(WINDOW_PANE));
    for (const sx of [-1, 1]) f.box(s, wu + sx * 0.04, WALL_Y + 0.046, CV1 + 0.0075, 0.02, 0.05, 0.012, shade(timber, 1.12));
  });

  // ---- Trophy over the door: a skull plate with antlers (near); one plain bone bar when seen from far away. ----
  detail(f, () => {
    f.box(s, DOOR_U, WALL_Y + 0.108, CV1 + 0.0075, 0.03, 0.022, 0.014, wc(BONE), { top: shade(wc(BONE), 1.05) });
    antlers(f, s, DOOR_U, WALL_Y + 0.108, CV1 + 0.016, wc(BONE));
  });
  farOnly(f, () => f.box(s, DOOR_U, WALL_Y + 0.112, CV1 + 0.0075, 0.1, 0.022, 0.014, wc(BONE)));

  // ---- Doorway lamp: one steady lantern on a bracket beside the door (the only glow). ----
  if (!boarded) {
    const lu = DOOR_U + 0.07;
    f.box(m, lu, WALL_Y + 0.093, CV1 + 0.008, 0.007, 0.007, 0.016, wc(P.steelDark));
    if (on) f.box(f.b.e, lu, WALL_Y + 0.062, CV1 + 0.015, 0.018, 0.03, 0.018, LAMP_LENS, { e: LAMP_GLOW });
    else f.box(s, lu, WALL_Y + 0.062, CV1 + 0.015, 0.018, 0.03, 0.018, rgb('#8b9096'));
  }

  // ---- Chimney: a small stone stack through the back slope, static (no smoke). ----
  const cu = um + 0.15, cv = vm - 0.07, cw = 0.056;
  const stackBase = WALL_TOP + ROOF_H * 0.4;
  const stackTop = WALL_TOP + ROOF_H + 0.07;
  f.box(s, cu, stackBase, cv, cw, stackTop - stackBase, cw, stone, { top: shade(stone, 0.85) });
  detail(f, () => {
    f.box(s, cu, stackTop, cv, cw + 0.014, 0.01, cw + 0.014, shade(stone, 1.08), { top: shade(stone, 0.8) });
    f.cyl(m, cu, stackTop + 0.01, cv, 0.011, 0.016, wc(P.steelDark), 6, 0.009);
  });

  // ---- Side and back windows, a woodshed lean-to, the path, pines behind and a rail fence (near only). ----
  detail(f, () => {
    const pane = wc(WINDOW_PANE);
    // shuttered window in the +u gable wall and two in the back wall
    f.box(s, CU1 + 0.0095, WALL_Y + 0.046, vm, 0.012, 0.052, 0.062, timber);
    f.box(s, CU1 + 0.0115, WALL_Y + 0.052, vm, 0.015, 0.038, 0.044, pane);
    for (const bu of [um - 0.12, um + 0.1]) {
      f.box(s, bu, WALL_Y + 0.046, CV0 - 0.0095, 0.062, 0.052, 0.012, timber);
      f.box(s, bu, WALL_Y + 0.052, CV0 - 0.0115, 0.044, 0.038, 0.015, pane);
    }
    // lean-to log store against the back half of the +u wall
    const lu1 = CU1 + 0.12;
    for (const pv of [CV0 + 0.02, vm - 0.05]) f.box(s, lu1, DECK, pv, 0.012, 0.085, 0.012, timber);
    f.quad(s, [CU1 + 0.008, DECK + 0.135, CV0], [CU1 + 0.008, DECK + 0.135, vm - 0.03], [lu1 + 0.02, DECK + 0.088, vm - 0.03], [lu1 + 0.02, DECK + 0.088, CV0], shade(roofCol, 1.1));
    for (let i = 0; i < 3; i++) f.hcylU(s, CU1 + 0.014, lu1 - 0.012, CV0 + 0.05 + i * 0.036, DECK + 0.02, 0.018, shade(logCol, 1.1 - i * 0.08), 6, true);
    // flagstones from the road to the step
    for (let i = 0; i < 6; i++) f.flat(s, DOOR_U - 0.026 + (i % 2) * 0.014, CV1 + 0.065 + i * 0.065, DOOR_U + 0.026 + (i % 2) * 0.014, CV1 + 0.11 + i * 0.065, DECK + 0.0035, shade(stone, 1.05));
    // rail fence along the sides and the road, open at the path
    const e = hu - MARGIN - 0.012;
    propFenceRun(f, -e, -e, -e, e, DECK, timber);
    propFenceRun(f, e, -e, e, e, DECK, timber);
    propFenceRun(f, -e, e, DOOR_U - 0.09, e, DECK, timber);
    propFenceRun(f, DOOR_U + 0.09, e, e, e, DECK, timber);
    // two pines at the back of the clearing
    f.tree(0.32, -0.31, 0.34, lot.r(231), true, DECK);
    f.tree(0.36, -0.1, 0.24, lot.r(232), true, DECK);
  });

  // ---- Yard props (near only): woodpile and stump on the left, drying rack on the right. ----
  detail(f, () => {
    // Woodpile: three rows of split logs lying along u, ends staggered so no two cut faces share a plane.
    const logs = wc(tintCol(lot, LOG[k], 219));
    const r = 0.016;
    const rows: Array<Array<[number, number]>> = [
      [[0.17, 0], [0.204, 1], [0.238, 2]],
      [[0.187, 3], [0.221, 4]],
      [[0.204, 5]],
    ];
    rows.forEach((row, ri) => {
      const yc = DECK + r + ri * 0.028;
      for (const [v, n] of row) {
        const col = shade(logs, 0.92 + 0.04 * ((n * 7) % 3));
        f.hcylU(s, -0.4 + n * 0.0045, -0.19 - n * 0.0035, v, yc, r, col, 6, true);
      }
    });
    // Chopping stump just in front of the pile.
    f.cyl(s, -0.3, DECK, 0.34, 0.024, 0.032, shade(logs, 0.8), 6, 0.022, wc(P.woodLight));

    // Drying rack: two posts, a top bar and a lower stretcher, a large hide and a smaller pelt hanging from the bar.
    const ru0 = 0.14, ru1 = 0.36, rv = 0.17;
    const post = timber;
    for (const pu of [ru0, ru1]) f.box(s, pu, DECK, rv, 0.016, 0.165, 0.016, post);
    f.box(s, (ru0 + ru1) / 2, DECK + 0.145, rv, ru1 - ru0 + 0.03, 0.014, 0.012, shade(post, 1.15));
    f.box(s, (ru0 + ru1) / 2, DECK + 0.03, rv, ru1 - ru0 - 0.016, 0.01, 0.01, shade(post, 1.15));
    if (!boarded) {
      f.box(s, 0.19, DECK + 0.04, rv, 0.07, 0.105, 0.006, wc(HIDE), { top: shade(wc(HIDE), 0.8) });
      f.box(s, 0.285, DECK + 0.075, rv, 0.045, 0.07, 0.006, wc(PELT), { top: shade(wc(PELT), 0.8) });
    }
  });
}

/** The Hunting Lodge: a log cabin with a steep roof, antlers over the door, a drying rack, a woodpile and a small chimney. */
export const buildHuntingLodge = keepColours(drawLodge);

export const HUNTING_BUILDERS: Record<HuntingStructureType, (lot: Lot) => void> = {
  hunting_lodge: buildHuntingLodge,
};
