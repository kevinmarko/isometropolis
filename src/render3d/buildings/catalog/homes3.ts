/**
 * 42 more villas and apartment buildings: 21 `villa` and 21 `apartment`, 7 per age each.
 * Registered via this file's HOMES3_CATALOG array. Drawn with the lot-fraction `Pen` from homes2.ts (read its header first).
 *
 * Same invariants as homes2: merged vertex-colour batches, everything inside the lot, zero emissive when unpowered or
 * boarded, authored colours under keepColours, random salts 5050-5099 (design n uses 5050 + n).
 */
import { detail, keepColours, rgb, shade, type Lot } from '../kit.ts';
import type { Pt2 } from '../world/shared.ts';
import type { StructureType } from '../../../types.ts';
import type { ResidentialExpansionEntry } from '../residentialExpansion.ts';
import { Pen, annulus, framing, ngon, palmTree, row, type Col, type Side } from './homes2.ts';
import { dressed } from './resTrim.ts';

const pen = (lot: Lot, n: number, zs?: readonly number[]): Pen => new Pen(lot, 5050 + n, zs);
const GL: Col = '#56748c';

/** A tree-shaped ball or cone of clipped green, for formal gardens. */
function topiary(p: Pen, u: number, v: number, s = 1, cone = false): void {
  if (cone) p.cyl(u, v, 0, 0.026 * s, 0.1 * s, '#3f7c3a', 0.002, undefined, 7);
  else {
    p.cyl(u, v, 0, 0.007 * s, 0.04 * s, '#6a5238', 0.007 * s, undefined, 5);
    p.dome(u, v, 0.034 * s, 0.026 * s, 0.045 * s, '#4a8c3e', 7, 3);
  }
}

// ============================================================================
// VILLAS, AGE I (7)
// ============================================================================

/** 0. Siheyuan (Beijing): grey-brick halls round two courts on a north-south line, main hall raised at the back, red posts and lattice, street gate at the south-east corner. */
const buildSiheyuan = keepColours((lot: Lot): void => {
  const p = pen(lot, 0);
  p.yard('#b9b2a2');
  const br = '#9aa0a2', tl = '#5a646c', rd = '#b23a2e', gn = '#3f7a66';
  const hall = (u0: number, v0: number, u1: number, v1: number, y: number, h: number, ru: boolean, face: Side, bays: number): void => {
    p.box(u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, 0, y, '#cfc9bb');
    p.box(u0, v0, u1, v1, y, h, br);
    p.roof(u0, v0, u1, v1, y + h, h * 0.95, tl, { ridgeU: ru, wall: br, trim: '#737e86', ov: 0.022 });
    const along = face === 0 || face === 2, a = along ? u0 : v0, b = along ? u1 : v1, e = face === 0 ? v1 : face === 1 ? u1 : face === 2 ? v0 : u0;
    p.panel(face, e, a + 0.012, b - 0.012, y, y + h - 0.012, rd, 0.003);
    row(a + 0.016, b - 0.016, bays, (i, x0, x1) => {
      const m = (x0 + x1) / 2, w = x1 - x0;
      if (i === bays >> 1) p.door(face, e, m, '#7a2a22', y, w * 0.6, h * 0.72);
      else p.pane(face, e, m, w * 0.7, y + h * 0.3, h * 0.42, gn, 0.008);
    });
    p.panel(face, e, a + 0.012, b - 0.012, y + h - 0.012, y + h - 0.002, gn, 0.009);
  };
  hall(-0.27, -0.44, 0.27, -0.24, 0.03, 0.15, true, 0, 5);
  hall(-0.45, -0.4, -0.31, -0.26, 0.012, 0.1, true, 0, 2);
  hall(0.31, -0.4, 0.45, -0.26, 0.012, 0.1, true, 0, 2);
  hall(-0.44, -0.2, -0.27, 0.1, 0.018, 0.115, false, 1, 3);
  hall(0.27, -0.2, 0.44, 0.1, 0.018, 0.115, false, 3, 3);
  // inner "hanging flower" gate in the wall between the courts
  p.box(-0.27, 0.095, -0.055, 0.108, 0, 0.1, '#e4ded0', tl);
  p.box(0.055, 0.095, 0.27, 0.108, 0, 0.1, '#e4ded0', tl);
  p.box(-0.05, 0.08, 0.05, 0.125, 0, 0.115, rd);
  p.roof(-0.065, 0.07, 0.065, 0.135, 0.115, 0.055, tl, { ridgeU: true, wall: gn, ov: 0.014 });
  p.panel(0, 0.125, -0.03, 0.03, 0, 0.085, '#7a2a22');
  // street range with its blank back wall, gate at the right end
  p.box(-0.45, 0.3, 0.26, 0.43, 0, 0.115, br);
  p.roof(-0.45, 0.3, 0.26, 0.43, 0.115, 0.1, tl, { ridgeU: true, wall: br, trim: '#737e86', ov: 0.018 });
  for (const u of [-0.36, -0.22, -0.08, 0.06, 0.2]) p.pane(0, 0.43, u, 0.045, 0.075, 0.026, gn);
  p.box(0.27, 0.3, 0.42, 0.44, 0.02, 0.145, br);
  p.box(0.27, 0.3, 0.42, 0.455, 0, 0.02, '#cfc9bb');
  p.roof(0.27, 0.3, 0.42, 0.44, 0.165, 0.11, tl, { ridgeU: true, wall: br, trim: '#737e86', ov: 0.022 });
  p.panel(0, 0.44, 0.292, 0.398, 0.02, 0.15, gn);
  p.panel(0, 0.44, 0.305, 0.385, 0.02, 0.122, rd, 0.01);
  p.lantern(0.283, 0.456, 0.13);
  p.lantern(0.407, 0.456, 0.13);
  for (const u of [-0.45, 0.45]) p.box(u - 0.008, -0.24, u + 0.008, 0.3, 0, 0.1, br, tl);
  // court: crossed paths, trees, fish bowl
  p.pave(-0.24, -0.21, 0.24, 0.07, '#a9a598');
  p.pave(-0.03, -0.21, 0.03, 0.07, '#ddd6c6', 2);
  p.pave(-0.24, -0.08, 0.24, -0.04, '#ddd6c6', 3);
  p.trees([[-0.13, -0.14, 0.5], [0.13, -0.14, 0.5], [-0.32, 0.2, 0.36]]);
  p.cyl(0.13, 0.02, 0, 0.03, 0.036, '#4f7a8a', 0.036, '#3f9ab0', 10);
  p.cyl(-0.13, 0.02, 0, 0.03, 0.036, '#4f7a8a', 0.036, '#3f9ab0', 10);
});

/** 1. Veneto farm villa (Palladian, 1550s): a cube with a columned temple front, and long arcaded farm wings ending in square dovecotes. */
const buildVenetoVilla = keepColours((lot: Lot): void => {
  const p = pen(lot, 1);
  p.yard('#8fae58');
  const wl = '#f0d9a4', wh = '#f8f1de', rf = '#c0694a';
  p.box(-0.17, -0.38, 0.17, -0.02, 0, 0.05, '#d8c69c');
  p.box(-0.17, -0.38, 0.17, -0.02, 0.05, 0.25, wl);
  p.box(-0.176, -0.386, 0.176, -0.014, 0.225, 0.01, wh);
  p.win(-0.17, -0.38, 0.17, -0.02, [1, 3], [0.095, 0.245], { tr: wh, dens: 10, h: 0.06, wf: 0.36 });
  p.roof(-0.17, -0.38, 0.17, -0.02, 0.3, 0.1, rf, { kind: 'hip', ov: 0.022, trim: wh });
  // temple front
  p.box(-0.125, -0.02, 0.125, 0.06, 0, 0.05, '#e4d6b2');
  p.posts(-0.112, 0.045, 0.112, 0.045, 6, 0.05, 0.2, wh, 0.018);
  p.box(-0.13, -0.02, 0.13, 0.064, 0.25, 0.026, wh);
  p.roof(-0.13, -0.16, 0.13, 0.064, 0.276, 0.085, rf, { ridgeU: false, wall: wh, trim: wh, ov: 0.012 });
  p.door(0, -0.02, 0, '#6a4a34', 0.05, 0.05, 0.11);
  for (const s of [-1, 1]) {
    p.pane(0, -0.02, s * 0.068, 0.034, 0.095, 0.07, wh);
    p.lantern(s * 0.035, 0, 0.14);
  }
  for (let k = 0; k < 5; k++) p.box(-0.1, 0.06, 0.1, 0.11 - k * 0.01, k * 0.01, 0.01, '#e4d6b2');
  // barchesse: arcaded farm wings and dovecotes
  for (const s of [-1, 1]) {
    const a = s < 0 ? -0.4 : 0.17, b = s < 0 ? -0.17 : 0.4;
    p.box(a, -0.26, b, -0.08, 0, 0.125, wl);
    p.arches(0, -0.08, a + 0.01, b - 0.01, 4, 0, 0.095, '#6b5138', 0.68);
    p.roof(a, -0.26, b, -0.08, 0.125, 0.075, rf, { ridgeU: true, wall: wl, trim: wh, ov: 0.018 });
    const t = s * 0.415;
    p.box(t - 0.05, -0.29, t + 0.05, -0.07, 0, 0.23, wl);
    p.box(t - 0.056, -0.296, t + 0.056, -0.064, 0.165, 0.01, wh);
    p.pane(0, -0.07, t, 0.04, 0.05, 0.05, wh);
    for (let q = -1; q < 2; q++) p.panel(0, -0.07, t + q * 0.024 - 0.006, t + q * 0.024 + 0.006, 0.19, 0.21, '#6b5138');
    p.pane(1, t + 0.05, -0.18, 0.05, 0.05, 0.05, wh);
    p.roof(t - 0.05, -0.29, t + 0.05, -0.07, 0.23, 0.065, rf, { kind: 'hip', ov: 0.014, trim: wh });
  }
  // gravel court, cypress avenue, vine rows
  p.pave(-0.06, 0.1, 0.06, 0.475, '#dcc796', 2);
  p.pave(-0.36, -0.04, 0.36, 0.13, '#dcc796');
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) p.cyl(s * 0.09, 0.18 + i * 0.075, 0, 0.018, 0.13, '#2f6a3a', 0.003, undefined, 7);
  p.beds(-0.45, 0.17, -0.14, 0.44, 6, ['#6a9a3a', '#7fae48']);
  p.beds(0.14, 0.17, 0.45, 0.44, 6, ['#6a9a3a', '#7fae48']);
});

/** 2. Walauwa (Sri Lankan manor): limewashed rooms round an open middle court under big double-pitched clay roofs, with a pillared verandah on every side. */
const buildWalauwa = keepColours((lot: Lot): void => {
  const p = pen(lot, 2);
  p.yard('#6fae4e');
  const wl = '#f5edd8', rf = '#b5563a', wd = '#6a4630';
  p.box(-0.425, -0.42, 0.425, 0.145, 0, 0.035, '#c9a184', '#b8694c');
  // four ranges round the court (open in the middle)
  const w0: [number, number, number, number][] = [[-0.39, -0.36, 0.39, -0.22], [-0.39, -0.06, 0.39, 0.105], [-0.39, -0.22, -0.2, -0.06], [0.2, -0.22, 0.39, -0.06]];
  for (const [a, b, c, d] of w0) p.box(a, b, c, d, 0.035, 0.12, wl);
  p.win(-0.39, -0.36, 0.39, 0.105, [0, 1, 3], [0.05], { tr: wd, dens: p.by(8, 10, 13), h: 0.066, wf: 0.44 });
  // rooms opening on the court: lit doors and windows on the two walls the street view looks into
  row(-0.19, 0.19, 5, (i, a, b) => (i === 2 ? p.door(0, -0.22, 0, wd, 0.035, 0.05, 0.085) : p.pane(0, -0.22, (a + b) / 2, 0.042, 0.055, 0.066, wd)));
  row(-0.215, -0.065, 2, (_i, a, b) => p.pane(1, -0.2, (a + b) / 2, 0.042, 0.055, 0.066, wd));
  for (const u of [-0.04, 0.04]) p.lantern(u, -0.205, 0.105);
  // roof ring: steep inner pitch, then the flatter skirt over the verandah
  const O: Pt2[] = [[0.43, 0.15], [0.43, -0.43], [-0.43, -0.43], [-0.43, 0.15]], M: Pt2[] = [[0.36, 0.08], [0.36, -0.36], [-0.36, -0.36], [-0.36, 0.08]], T: Pt2[] = [[0.28, 0.0], [0.28, -0.28], [-0.28, -0.28], [-0.28, 0.0]], I: Pt2[] = [[0.21, -0.07], [0.21, -0.21], [-0.21, -0.21], [-0.21, -0.07]];
  const ring = (A: Pt2[], B: Pt2[], y0: number, y1: number, col: Col): void => {
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      p.quad([A[i][0], y0, A[i][1]], [A[j][0], y0, A[j][1]], [B[j][0], y1, B[j][1]], [B[i][0], y1, B[i][1]], shade(p.c(col), 1 - i * 0.03));
    }
  };
  ring(O, O, 0.142, 0.154, '#e8d8b8');
  ring(O, M, 0.154, 0.171, '#cf7650');
  ring(M, T, 0.172, 0.258, rf);
  ring(T, I, 0.258, 0.165, '#c4694a');
  p.tree(0.08, -0.14, 0.6);
  for (const [a, b, c, d] of [[-0.285, -0.005, 0.285, 0.005], [-0.285, -0.285, 0.285, -0.275], [-0.285, -0.275, -0.275, -0.005], [0.275, -0.275, 0.285, -0.005]] as const) p.box(a, b, c, d, 0.254, 0.011, '#8a4630');
  p.posts(-0.415, 0.137, 0.415, 0.137, p.by(8, 10, 12), 0.035, 0.112, wl, 0.016);
  p.posts(0.417, -0.4, 0.417, 0.09, p.by(5, 7, 9), 0.035, 0.112, wl, 0.016);
  p.posts(-0.417, -0.4, -0.417, 0.09, p.by(5, 7, 9), 0.035, 0.112, wl, 0.016);
  p.pave(-0.2, -0.22, 0.2, -0.06, '#7fbf62');
  for (const u of [-0.32, 0.32]) p.lantern(u, 0.148, 0.112);
  p.lantern(0.43, -0.16, 0.112);
  // carriage porch with its own roof
  p.box(-0.1, 0.145, 0.1, 0.27, 0, 0.03, '#c9a184', '#b8694c');
  for (const s of [-1, 1]) p.box(s * 0.082 - 0.016, 0.225, s * 0.082 + 0.016, 0.257, 0.03, 0.12, wl);
  p.roof(-0.1, 0.1, 0.1, 0.262, 0.15, 0.11, rf, { ridgeU: false, wall: wl, trim: '#8a4630', ov: 0.024 });
  p.arch(0, 0.262, 0, 0.07, 0.166, 0.046, '#6f7f86', true);
  p.door(0, 0.105, 0, wd, 0.035, 0.07, 0.09);
  for (const s of [-1, 1]) p.lantern(s * 0.055, 0.25, 0.1);
  // drive, coconut palms, pond
  p.pave(-0.05, 0.27, 0.05, 0.475, '#d9a878');
  p.pave(-0.3, 0.33, 0.3, 0.39, '#d9a878', 2);
  p.water(0.2, 0.41, 0.44, 0.465, '#c9b08a', '#4a9aa8');
  palmTree(p, -0.4, 0.3, 0.32);
  palmTree(p, 0.38, 0.26, 0.36);
  palmTree(p, -0.24, 0.43, 0.28);
  p.shrubs(-0.42, 0.2, -0.16, 0.2, 6, '#e06a3a');
  p.shrubs(0.16, 0.2, 0.3, 0.2, 4, '#d8407a');
});

/** 3. Painted haveli (Shekhawati, Rajasthan): tall merchant's house round two courts, facades covered in coloured mural panels, bracketed balconies and domed roof pavilions. */
const buildHaveli = keepColours((lot: Lot): void => {
  const p = pen(lot, 3, [1, 1.3, 1.45]);
  p.yard('#d8b684');
  const wl = '#f0d6a2', wh = '#f8ecd0', bl = '#5a6c9c', rd = '#b4583e', oc = '#d19a44', ok = '#8a5a34';
  const H = 0.31;
  const parts: [number, number, number, number][] = [[-0.4, 0.06, 0.4, 0.24], [-0.4, -0.42, 0.4, -0.26], [-0.4, -0.26, -0.22, 0.06], [0.22, -0.26, 0.4, 0.06], [-0.22, -0.12, 0.22, -0.02]];
  parts.forEach(([a, b, c, d]) => p.box(a, b, c, d, 0, H, wl, '#e0bd86'));
  p.pave(-0.22, -0.26, 0.22, -0.12, '#c9a06a');
  p.pave(-0.22, -0.02, 0.22, 0.06, '#c9a06a');
  p.box(-0.41, 0.24, 0.41, 0.252, 0.142, 0.012, wh);
  p.box(0.4, -0.42, 0.412, 0.24, 0.142, 0.012, wh);
  // courts: arched rooms below, open gallery above, white rim on the roof edge
  for (const [c0, c1] of [[-0.26, -0.12], [-0.02, 0.06]] as const) {
    p.arches(0, c0, -0.215, 0.215, 5, 0.012, 0.105, '#6f4a34', 0.6);
    p.box(-0.22, c0, 0.22, c0 + 0.014, 0.136, 0.014, wh);
    p.arches(0, c0, -0.215, 0.215, 5, 0.166, 0.098, '#4a6278', 0.62, true);
    p.panel(0, c0, -0.215, 0.215, 0.276, 0.288, rd, 0.003);
    p.arches(1, -0.22, c0 + 0.016, c1 - 0.004, (c1 - c0) * 14, 0.166, 0.098, '#4a6278', 0.6, true);
    p.box(-0.22, c0 + 0.014, -0.208, c1, 0.136, 0.014, wh);
    for (const [a, b, c, d] of [[-0.236, c0 - 0.016, 0.236, c0], [-0.236, c1, 0.236, c1 + 0.016], [-0.236, c0, -0.22, c1], [0.22, c0, 0.236, c1]] as const) p.box(a, b, c, d, H, 0.018, wh);
  }
  // roof: stair hut, low party walls and a shaded sleeping terrace
  p.box(-0.17, -0.385, -0.05, -0.305, H, 0.075, wl, wh);
  p.arch(0, -0.305, -0.11, 0.045, H + 0.004, 0.058, ok);
  for (const u of [-0.2285, 0.2285]) for (const [a, b] of [[-0.408, -0.28], [0.08, 0.13]] as const) p.box(u - 0.005, a, u + 0.005, b, H, 0.014, wh);
  p.box(0.27, -0.2, 0.36, 0.02, H, 0.008, '#d9b27a', '#c98a5c');
  // painted fronts: small framed panels on a cream wall (patterns only)
  const cols = [bl, rd, oc], n = p.by(7, 9, 13);
  const framed = (s: Side, e: number, a: number, b: number, y0: number, y1: number, c: Col): void => {
    p.panel(s, e, a, b, y0, y1, c, 0.003);
    const q = Math.min(0.0045, (b - a) * 0.16);
    p.panel(s, e, a + q, b - q, y0 + 0.006, y1 - 0.006, wh, 0.005);
    p.panel(s, e, a + q * 2, b - q * 2, y0 + 0.012, y1 - 0.012, c, 0.007);
  };
  // a run of three little panels; the middle one in the second colour
  const trio = (s: Side, e: number, a: number, b: number, y0: number, y1: number, i: number): void => row(a, b, 3, (k, x0, x1) => framed(s, e, x0 + (x1 - x0) * 0.1, x1 - (x1 - x0) * 0.1, y0, y1, cols[(i + (k === 1 ? 1 : 0)) % 3]));
  row(-0.39, 0.39, n, (i, a, b) => {
    const m = (a + b) / 2, w = b - a;
    if (Math.abs(m) < 0.1) return;
    if (i % 2) p.arch(0, 0.24, m, w * 0.5, 0.02, 0.08, ok);
    else p.pane(0, 0.24, m, w * 0.36, 0.034, 0.054, wh);
    trio(0, 0.24, a + w * 0.06, b - w * 0.06, 0.107, 0.136, i);
    trio(0, 0.24, a + w * 0.06, b - w * 0.06, 0.262, 0.3, i + 1);
  });
  row(-0.4, 0.22, p.by(6, 8, 10), (i, a, b) => {
    const w = b - a;
    if (i % 2) p.pane(1, 0.4, (a + b) / 2, w * 0.36, 0.034, 0.054, wh);
    else p.arch(1, 0.4, (a + b) / 2, w * 0.46, 0.02, 0.08, ok);
    trio(1, 0.4, a + w * 0.06, b - w * 0.06, 0.107, 0.136, i + 1);
    p.arch(1, 0.4, (a + b) / 2, w * 0.5, 0.165, 0.09, '#3f5a72', true);
    trio(1, 0.4, a + w * 0.06, b - w * 0.06, 0.267, 0.3, i);
  });
  // jharokha balconies on brackets
  for (const u of [-0.29, -0.16, 0.16, 0.29]) {
    p.box(u - 0.042, 0.24, u + 0.042, 0.275, 0.152, 0.024, wh);
    p.box(u - 0.036, 0.24, u + 0.036, 0.27, 0.176, 0.066, wl);
    p.arch(0, 0.27, u, 0.046, 0.18, 0.052, '#3f5a72', true);
    p.box(u - 0.046, 0.24, u + 0.046, 0.282, 0.242, 0.007, wh);
    p.dome(u, 0.25, 0.249, 0.026, 0.03, wh, 8, 3);
  }
  // great gate
  p.box(-0.085, 0.24, 0.085, 0.27, 0, 0.235, wh);
  p.panel(0, 0.27, -0.066, 0.066, 0.02, 0.215, bl, 0.003);
  p.arch(0, 0.27, 0, 0.1, 0.02, 0.17, rd, false, 0.006);
  p.arch(0, 0.27, 0, 0.07, 0.02, 0.13, ok, false, 0.01);
  p.box(-0.1, 0.236, 0.1, 0.33, 0, 0.02, '#c9a678');
  p.box(-0.08, 0.33, 0.08, 0.35, 0, 0.01, '#c9a678');
  p.lantern(-0.075, 0.285, 0.14);
  p.lantern(0.075, 0.285, 0.14);
  p.rim(-0.4, -0.42, 0.4, 0.24, H, 0.022, wh, 0.012);
  // domed pavilions at the roof corners and over the gate
  for (const [u, v, r] of [[-0.35, 0.19, 0.04], [0.35, 0.19, 0.04], [0.35, -0.37, 0.04], [-0.35, -0.37, 0.04], [0, 0.17, 0.052]] as const) {
    p.cyl(u, v, H, r * 1.2, 0.012, wh, r * 1.2, undefined, 8);
    for (const [a, b] of ngon(4, r, undefined, u, v)) p.post(a, b, H + 0.012, 0.06, wh, 0.011);
    p.cyl(u, v, H + 0.072, r * 1.35, 0.01, wh, r * 1.3, undefined, 10);
    p.dome(u, v, H + 0.082, r, r * 1.05, u === 0 ? '#c9563a' : '#e8d3a0', 10, 4);
  }
  p.pave(-0.47, 0.36, 0.47, 0.475, '#c79f6a');
  p.trees([[-0.42, 0.33, 0.42], [0.42, 0.33, 0.4]]);
  p.cyl(0.26, 0.42, 0.002, 0.03, 0.03, '#b98a58', 0.03, '#4a90a0', 10);
});

/** 4. Cotswold gabled manor (Jacobean): honey limestone, three steep equal gables, mullioned windows, diagonal chimneys, clipped yews and a walled forecourt. */
const buildCotswold = keepColours((lot: Lot): void => {
  const p = pen(lot, 4);
  p.yard('#7daa4c');
  const st = '#dcb46c', lt = '#f0d596', rf = '#9a8a6a';
  p.box(-0.4, -0.38, 0.4, -0.08, 0, 0.23, st);
  p.box(-0.406, -0.386, 0.406, -0.074, 0.11, 0.008, lt);
  p.roof(-0.4, -0.38, 0.4, -0.08, 0.23, 0.2, rf, { ridgeU: true, wall: st, trim: lt, ov: 0.012 });
  p.win(-0.4, -0.38, 0.4, -0.08, [1], [0.04, 0.145], { tr: lt, dens: 7, h: 0.05, wf: 0.56 });
  for (const u of [-0.27, 0, 0.27]) {
    const d = u === 0 ? -0.05 : 0;
    p.box(u - 0.1, -0.1, u + 0.1, d, 0, 0.23, st);
    p.box(u - 0.104, -0.096, u + 0.104, d + 0.005, 0.111, 0.009, lt);
    p.roof(u - 0.1, -0.25, u + 0.1, d, 0.23, 0.17, rf, { ridgeU: false, wall: st, trim: lt, ov: 0.008 });
    if (u !== 0) p.pane(0, d, u, 0.13, 0.036, 0.056, lt);
    p.pane(0, d, u, 0.12, 0.14, 0.056, lt);
    p.pane(0, d, u, 0.06, 0.262, 0.045, lt);
    detail(p.f, () => {
      for (const q of [-0.03, 0, 0.03]) {
        p.panel(0, d, u + q - 0.002, u + q + 0.002, 0.14, 0.196, lt, 0.012);
        if (u !== 0) p.panel(0, d, u + q - 0.002, u + q + 0.002, 0.036, 0.092, lt, 0.012);
      }
    });
    p.cyl(u, d - 0.006, 0.405, 0.008, 0.045, lt, 0.002, undefined, 6);
  }
  // two-storey porch
  p.box(-0.05, -0.05, 0.05, 0.03, 0, 0.125, lt);
  p.arch(0, 0.03, 0, 0.052, 0, 0.09, '#4a3626');
  p.rim(-0.05, -0.05, 0.05, 0.03, 0.125, 0.014, st, 0.008);
  p.lantern(0.04, 0.045, 0.09);
  for (const u of [-0.36, -0.13, 0.14, 0.37]) p.stack(u, -0.27, 0.34, 0.16, lt, 0.05, st);
  // forecourt
  p.pave(-0.24, 0.03, 0.24, 0.24, '#d8c08a');
  p.pave(-0.035, 0.24, 0.035, 0.475, '#d8c08a');
  for (const s of [-1, 1]) {
    p.pave(s < 0 ? -0.21 : 0.05, 0.07, s < 0 ? -0.05 : 0.21, 0.21, '#8abb55', 2);
    for (const u of [0.075, 0.185]) for (const v of [0.095, 0.185]) topiary(p, s * u, v, 1.1, true);
    p.box(s < 0 ? -0.46 : 0.05, 0.44, s < 0 ? -0.05 : 0.46, 0.456, 0, 0.045, st, lt);
    p.box(s * 0.06 - 0.014, 0.434, s * 0.06 + 0.014, 0.462, 0, 0.075, lt);
    p.dome(s * 0.06, 0.448, 0.075, 0.014, 0.022, lt, 7, 3);
    p.beds(s < 0 ? -0.45 : 0.28, 0.08, s < 0 ? -0.28 : 0.45, 0.24, 4, ['#c85a7a', '#7f6ac0', '#e0b84a']);
  }
  p.trees([[-0.4, 0.34, 0.6], [0.4, 0.34, 0.6], [0.2, 0.35, 0.4]]);
});

/** 5. Thai teak cluster house (Central Plains): several steep-gabled rooms on one raised platform with a tree growing through the middle, stairs, water jars and a canal landing. */
const buildThaiCluster = keepColours((lot: Lot): void => {
  const p = pen(lot, 5);
  p.yard('#78b04c');
  p.water(-0.475, 0.34, 0.475, 0.475, null, '#5a9a86');
  const tk = '#a5593a', lt = '#d9a064', rf = '#b5653c', Y = 0.1;
  p.posts(-0.38, 0.14, 0.38, 0.14, 6, 0, Y, '#6a4630', 0.018);
  p.posts(0.38, -0.36, 0.38, 0.05, 4, 0, Y, '#6a4630', 0.018);
  p.posts(-0.38, -0.36, -0.38, 0.05, 4, 0, Y, '#6a4630', 0.018);
  p.box(-0.42, -0.4, 0.42, 0.18, Y, 0.014, '#8a5638', '#c98f58');
  const room = (u0: number, v0: number, u1: number, v1: number, ru: boolean, h: number): void => {
    const y = Y + 0.014;
    p.box(u0, v0, u1, v1, y, 0.115, tk);
    p.box(u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, y, 0.01, lt);
    p.win(u0, v0, u1, v1, [0, 1, 3], [y + 0.04], { tr: lt, dens: 9, h: 0.05, wf: 0.4 });
    const du = ru ? 0.012 : 0.03, dv = ru ? 0.03 : 0.012;
    p.roof(u0, v0, u1, v1, y + 0.115, h, rf, { ridgeU: ru, wall: tk, trim: '#f0c878', ov: 0.024 });
    // a small point at the ridge and an upturned hook (ngao) at the foot of each bargeboard
    const mid = ru ? (v0 + v1) / 2 : (u0 + u1) / 2, top = y + 0.115 + h;
    for (const e of ru ? [u0 - du, u1 + du] : [v0 - dv, v1 + dv]) p.strut(ru ? [e, top, mid] : [mid, top, e], ru ? [e, top + 0.045, mid] : [mid, top + 0.018, e], 0.0043, '#f0c878');
    const oe = (0.024 * p.z) / (ru ? p.kv : p.ku), hk = 0.018;
    for (const e of ru ? [u0 - du, u1 + du] : [v0 - dv, v1 + dv]) for (const [w, s] of [[ru ? v0 : u0, -1], [ru ? v1 : u1, 1]] as const) {
      const a = w + s * (oe - 0.004), b = w + s * (oe + hk * 0.7), y0 = y + 0.122;
      p.strut(ru ? [e, y0, a] : [a, y0, e], ru ? [e, y0 + 0.008, b] : [b, y0 + 0.008, e], 0.007, '#f0c878');
      p.strut(ru ? [e, y0 + 0.006, b] : [b, y0 + 0.006, e], ru ? [e, y0 + 0.036, b + s * 0.004] : [b + s * 0.004, y0 + 0.036, e], 0.006, '#f0c878');
    }
  };
  room(-0.37, -0.37, 0.02, -0.2, true, 0.19);
  room(0.18, -0.37, 0.36, -0.02, false, 0.2);
  room(-0.37, -0.12, -0.2, 0.12, false, 0.17);
  // open pavilion at the front of the deck
  p.posts(0.2, 0.05, 0.36, 0.05, 2, Y + 0.014, 0.09, lt, 0.012);
  p.posts(0.2, 0.155, 0.36, 0.155, 2, Y + 0.014, 0.09, lt, 0.012);
  p.roof(0.19, 0.04, 0.37, 0.165, Y + 0.104, 0.12, rf, { ridgeU: true, wall: lt, trim: '#f0c878', ov: 0.024 });
  // tree through the deck, rails, stair, jars
  p.cyl(0.05, -0.02, 0, 0.018, 0.26, '#7a5a3c', 0.014, undefined, 7);
  p.dome(0.03, -0.03, 0.22, 0.1, 0.13, '#4f9a3e', 9, 4);
  p.dome(0.09, 0.02, 0.2, 0.07, 0.1, '#64ae48', 8, 4);
  p.box(-0.2, 0.166, 0.0, 0.176, Y + 0.034, 0.012, lt);
  p.posts(-0.19, 0.171, -0.01, 0.171, 5, Y + 0.014, 0.02, lt, 0.008);
  for (let k = 0; k < 6; k++) p.box(0.04, 0.18, 0.14, 0.31 - k * 0.022, k * 0.018, 0.018, '#b87a4a');
  for (let k = 0; k < 4; k++) p.cyl(-0.16 + k * 0.045, 0.07, Y + 0.014, 0.016, 0.036, '#7a4a30', 0.012, '#4a90a0', 8);
  p.lantern(0.03, 0.17, Y + 0.06);
  p.lantern(0.2, 0.15, Y + 0.07);
  // landing and boat
  p.box(0.0, 0.34, 0.18, 0.41, 0.006, 0.02, '#8a5638', '#c98f58');
  p.prism([[-0.08, 0.42], [-0.06, 0.4], [-0.34, 0.4], [-0.38, 0.41], [-0.34, 0.435]], 0.006, 0.026, '#7a4a30', '#c9935c');
  palmTree(p, -0.43, 0.25, 0.32);
  palmTree(p, 0.43, 0.26, 0.28);
  p.shrubs(-0.3, 0.26, -0.05, 0.26, 5, '#e0709a');
  p.shrubs(0.22, 0.29, 0.4, 0.29, 4, '#f0c83a');
});

/** 6. Hausa compound (Kano / Zaria, northern Nigeria): smooth earth walls with moulded relief panels, roof-corner pinnacles, a tall entrance hall and shaded inner yards. */
const buildHausa = keepColours((lot: Lot): void => {
  const p = pen(lot, 6);
  p.yard('#cf9f68');
  const er = '#c98a54', dk = '#a86a3c', wh = '#f0dcb4';
  // pinnacled flat-roofed block
  const block = (u0: number, v0: number, u1: number, v1: number, h: number, c: Col = er): void => {
    p.box(u0, v0, u1, v1, 0, h, c, '#b97c4a');
    p.rim(u0, v0, u1, v1, h, 0.02, c, 0.014);
    for (const u of [u0 + 0.014, (u0 + u1) / 2, u1 - 0.014]) for (const v of [v0 + 0.014, v1 - 0.014]) p.cyl(u, v, h + 0.016, 0.015, 0.05, shade(rgb(er), 1.12), 0.003, undefined, 6);
  };
  block(-0.13, 0.1, 0.13, 0.32, 0.27);
  block(-0.43, -0.42, -0.08, -0.2, 0.17, '#c08048');
  block(0.04, -0.42, 0.43, -0.24, 0.2);
  block(0.26, -0.14, 0.43, 0.12, 0.155, '#d2965e');
  block(-0.43, -0.1, -0.27, 0.12, 0.15);
  // relief facade: raised interlaced bands round the arched door
  p.panel(0, 0.32, -0.112, 0.112, 0.02, 0.25, wh, 0.003);
  p.arch(0, 0.32, 0, 0.09, 0, 0.14, dk, false, 0.008);
  p.arch(0, 0.32, 0, 0.06, 0, 0.11, '#4a3424', false, 0.012);
  detail(p.f, () => {
    for (const s of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const y = 0.04 + k * 0.05;
        p.panel(0, 0.32, s * 0.082 - 0.018, s * 0.082 + 0.018, y, y + 0.006, dk, 0.007);
        p.panel(0, 0.32, s * 0.082 - 0.003, s * 0.082 + 0.003, y + 0.006, y + 0.05, dk, 0.007);
      }
    }
    for (const u of [-0.036, 0, 0.036]) p.panel(0, 0.32, u - 0.012, u + 0.012, 0.175, 0.215, u ? '#b8583a' : '#3f7a80', 0.007);
    p.panel(0, 0.32, -0.06, 0.06, 0.16, 0.166, dk, 0.007);
    p.panel(0, 0.32, -0.06, 0.06, 0.224, 0.23, dk, 0.007);
  });
  p.lantern(0.09, 0.335, 0.1);
  for (const y of [0.09, 0.18]) for (const v of [0.16, 0.25]) p.pane(1, 0.13, v, 0.03, y, 0.034, wh);
  // compound walls with rounded tops
  for (const [a, b, c, d] of [[-0.45, 0.2, -0.13, 0.225], [0.13, 0.2, 0.45, 0.225], [-0.455, -0.3, -0.43, 0.225], [0.43, -0.3, 0.455, 0.225]] as const) p.box(a, b, c, d, 0, 0.095, '#c4854e', wh);
  // openings to the yards
  p.panel(1, 0.43, -0.06, 0.04, 0.05, 0.12, wh, 0.003);
  p.pane(1, 0.43, -0.01, 0.034, 0.066, 0.036, dk, 0.007);
  p.pane(1, 0.43, -0.33, 0.04, 0.1, 0.04, wh);
  for (const u of [-0.34, -0.17]) p.pane(0, -0.2, u, 0.04, 0.08, 0.036, wh);
  p.arch(0, -0.2, -0.255, 0.05, 0, 0.09, '#4a3424');
  p.arch(0, -0.24, 0.235, 0.06, 0, 0.105, '#4a3424');
  for (const u of [0.12, 0.34]) p.pane(0, -0.24, u, 0.04, 0.1, 0.04, wh);
  // round store with a thatch hat, shade tree, pots, forecourt mats
  p.cyl(-0.02, -0.06, 0, 0.055, 0.09, er, 0.055, undefined, 12);
  p.cyl(-0.02, -0.06, 0.09, 0.078, 0.075, '#d9b45e', 0.004, undefined, 12);
  p.trees([[0.14, -0.08, 0.6], [-0.36, 0.36, 0.6], [0.38, 0.38, 0.45]]);
  p.pave(-0.1, 0.33, 0.1, 0.475, '#e0b67c');
  detail(p.f, () => {
    for (let i = 0; i < 4; i++) p.cyl(-0.18 + i * 0.04, 0.02, 0, 0.014, 0.026, '#9a4a2c', 0.009, undefined, 7);
    p.box(0.17, 0.3, 0.29, 0.36, 0.004, 0.004, '#3f7a80');
    p.box(0.18, 0.31, 0.28, 0.35, 0.008, 0.003, '#e0b23a');
  });
});

// ============================================================================
// VILLAS, AGE II (7)
// ============================================================================

/** 7. Tea estate bungalow (hill country, Assam / Ceylon type): one long low house under a red iron roof with verandahs all round, on a knoll above clipped tea terraces. */
const buildTeaBungalow = keepColours((lot: Lot): void => {
  const p = pen(lot, 7);
  p.yard('#6aa344');
  const wl = '#f5ecd6', wh = '#fbf6ea', rf = '#b8483a', gn = '#3f7a5a';
  p.box(-0.45, -0.44, 0.45, 0.06, 0, 0.03, '#8f8468', '#7fb552');
  const y = 0.03;
  p.box(-0.388, -0.36, 0.388, 0.002, y, 0.02, '#a89a80', '#c98a60');
  p.box(-0.34, -0.3, 0.34, -0.045, y + 0.02, 0.152, wl);
  p.win(-0.34, -0.3, 0.34, -0.045, [0, 1, 3], [y + 0.034], { tr: gn, dens: p.by(8, 10, 13), h: 0.08, wf: 0.5 });
  // verandah skirt, then the main hip
  for (const [s, a, b, e] of [[0, -0.395, 0.395, -0.045], [1, -0.36, 0.005, 0.34], [3, -0.36, 0.005, -0.34]] as const) p.lean(s, a, b, e, 0.05, y + 0.162, y + 0.138, shade(rgb(rf), 1.1));
  p.posts(-0.375, -0.006, 0.375, -0.006, p.by(8, 10, 13), y + 0.02, 0.12, wh, 0.01);
  p.posts(0.378, -0.35, 0.378, -0.05, p.by(4, 5, 7), y + 0.02, 0.12, wh, 0.01);
  p.posts(-0.378, -0.35, -0.378, -0.05, p.by(4, 5, 7), y + 0.02, 0.12, wh, 0.01);
  p.box(-0.375, -0.009, -0.06, -0.003, y + 0.045, 0.005, wh);
  p.box(0.06, -0.009, 0.375, -0.003, y + 0.045, 0.005, wh);
  p.roof(-0.34, -0.3, 0.34, -0.045, y + 0.172, 0.12, rf, { kind: 'hip', ridgeU: true, ov: 0.022, trim: wh });
  // projecting porch gable and bay
  p.box(-0.07, -0.05, 0.07, 0.03, y + 0.132, 0.034, wh);
  for (const u of [-0.022, 0.022]) p.pane(0, 0.035, u, 0.034, y + 0.174, 0.03, gn);
  p.roof(-0.07, -0.16, 0.07, 0.035, y + 0.166, 0.09, rf, { ridgeU: false, wall: wh, trim: gn, ov: 0.014 });
  p.posts(-0.06, 0.02, 0.06, 0.02, 2, y, 0.132, wh, 0.014);
  p.entry(-0.045, 0, gn, y + 0.02);
  for (const u of [-0.2, 0.2]) p.stack(u, -0.2, y + 0.24, 0.12, '#a8584a', 0.046);
  for (let k = 0; k < 3; k++) p.box(-0.05, 0.06, 0.05, 0.09 - k * 0.01, k * 0.01, 0.01, '#cfc2a4');
  for (const u of [-0.24, 0.24]) p.lantern(u, 0.01, y + 0.112);
  p.lantern(0.394, -0.18, y + 0.112);
  // tea terraces following the slope, broken by the path
  for (let i = 0; i < 5; i++) {
    const v = 0.12 + i * 0.07, hh = 0.026 - i * 0.0035;
    for (const [a, b] of [[-0.46, -0.045], [0.045, 0.46]] as const) {
      p.box(a, v, b, v + 0.052, 0, hh, '#3f8a3a', i % 2 ? '#5aa83f' : '#4f9c3a');
      detail(p.f, () => {
        for (let k = 1; k < 9; k++) p.box(a + ((b - a) * k) / 9 - 0.003, v - 0.001, a + ((b - a) * k) / 9 + 0.003, v + 0.053, hh, 0.003, '#7cc25a');
      });
    }
  }
  p.pave(-0.03, 0.09, 0.03, 0.475, '#d2a878');
  p.trees([[-0.41, 0.0, 0.5], [0.42, -0.02, 0.45], [0.34, 0.29, 0.5], [-0.28, 0.22, 0.45]]);
  p.shrubs(-0.3, 0.035, -0.12, 0.035, 5, '#e0608a', 0.018);
});

/** 8. Bahay na bato (Philippines, 19th century): stone ground floor, overhanging timber storey ringed with sliding shell-pane windows, and a high hipped tile roof. */
const buildBahayNaBato = keepColours((lot: Lot): void => {
  const p = pen(lot, 8);
  p.yard('#9ab060');
  const st = '#c9b48c', wd = '#8a4a34', cp = '#f3ead0', gn = '#4f7f6a', shell = rgb('#e3e4cf');
  const a = -0.3, b = 0.32, v0 = -0.36, v1 = 0.08;
  p.box(a, v0, b, v1, 0, 0.15, st);
  detail(p.f, () => {
    for (const y of [0.05, 0.1]) {
      p.panel(0, v1, a + 0.004, b - 0.004, y, y + 0.003, '#a8936a', 0.002);
      p.panel(1, b, v0 + 0.004, v1 - 0.004, y, y + 0.003, '#a8936a', 0.002);
    }
  });
  p.arch(0, v1, 0.01, 0.13, 0, 0.125, wd);
  // store rooms below: dark openings behind upright grilles
  const grille = (s: Side, e: number, m: number): void => {
    p.panel(s, e, m - 0.042, m + 0.042, 0.035, 0.112, wd, 0.004);
    p.panel(s, e, m - 0.034, m + 0.034, 0.043, 0.104, '#4a3a30', 0.007);
    detail(p.f, () => {
      for (let k = -2; k < 3; k++) p.panel(s, e, m + k * 0.0135 - 0.002, m + k * 0.0135 + 0.002, 0.043, 0.104, '#b98a62', 0.01);
    });
  };
  for (const u of [-0.2, 0.22]) grille(0, v1, u);
  for (const v of [-0.27, -0.13, 0.0]) grille(1, b, v);
  p.lantern(0.1, v1 + 0.018, 0.1);
  // overhanging upper storey: sill panels, shell windows, fanlight row
  const A = a - 0.035, B = b + 0.035, W0 = v0 - 0.03, W1 = v1 + 0.045;
  p.box(A - 0.006, W0 - 0.006, B + 0.006, W1 + 0.006, 0.15, 0.014, wd);
  p.box(A, W0, B, W1, 0.164, 0.15, cp);
  const bays = (side: Side, e: number, x0: number, x1: number, n: number): void => {
    p.panel(side, e, x0, x1, 0.168, 0.2, gn, 0.003);
    row(x0, x1, n, (i, q0, q1) => {
      const m = (q0 + q1) / 2, w = q1 - q0;
      p.pane(side, e, m, w * 0.88, 0.206, 0.066, wd, 0.006, shell);
      p.pane(side, e, m, w * 0.84, 0.284, 0.018, wd, 0.006, shell);
      p.panel(side, e, q0 - 0.004, q0 + 0.004, 0.166, 0.31, wd, 0.011);
      if (i === n - 1) p.panel(side, e, q1 - 0.004, q1 + 0.004, 0.166, 0.31, wd, 0.011);
      detail(p.f, () => {
        for (let k = 1; k < 5; k++) p.panel(side, e, q0 + (w * k) / 5 - 0.002, q0 + (w * k) / 5 + 0.002, 0.174, 0.196, cp, 0.006);
        // small square lights of the sliding shell panels
        for (let k = 1; k < 6; k++) p.panel(side, e, m + w * 0.88 * (k / 6 - 0.5) - 0.0011, m + w * 0.88 * (k / 6 - 0.5) + 0.0011, 0.206, 0.272, '#a8764e', 0.0105);
        for (let k = 1; k < 4; k++) p.panel(side, e, m - w * 0.44, m + w * 0.44, 0.206 + k * 0.0165 - 0.001, 0.206 + k * 0.0165 + 0.001, '#a8764e', 0.0112);
      });
    });
  };
  bays(0, W1, A + 0.006, B - 0.006, p.by(5, 6, 8));
  bays(1, B, W0 + 0.006, W1 - 0.006, p.by(4, 5, 6));
  p.roof(A, W0, B, W1, 0.314, 0.11, '#9c5440', { kind: 'hip', ridgeU: true, ov: 0.015, trim: '#e0a880' });
  // pale mortared hip and ridge lines
  const oa = (0.015 * p.z) / p.ku, ob = (0.015 * p.z) / p.kv, half = ((W1 - W0) * p.kv) / 2 + 0.015 * p.z, vm = (W0 + W1) / 2, r0 = A - oa + half / p.ku, r1 = B + oa - half / p.ku;
  const e0 = 0.314 + 0.02 / p.z, e1 = e0 + 0.11;
  if (r1 - r0 > 0.02) p.strut([r0, e1, vm], [r1, e1, vm], 0.011, '#d99a78');
  for (const [cu, ru] of [[A - oa, r0], [B + oa, r1]] as const) for (const cv of [W0 - ob, W1 + ob]) p.strut([cu, e0, cv], [ru, e1, vm], 0.008, '#d99a78');
  p.box(-0.06, -0.19, 0.08, -0.09, 0.37, 0.078, cp);
  for (const u of [-0.025, 0.045]) p.pane(0, -0.09, u, 0.045, 0.42, 0.02, wd, 0.006, shell);
  p.pane(1, 0.08, -0.14, 0.06, 0.42, 0.02, wd, 0.006, shell);
  p.roof(-0.06, -0.19, 0.08, -0.09, 0.448, 0.05, '#9c5440', { kind: 'hip', ridgeU: true, ov: 0.022, trim: '#e0a880' });
  // azotea: raised stone terrace with a balustrade and a well
  p.box(-0.45, -0.3, a, 0.0, 0, 0.13, st, '#c98a62');
  p.rim(-0.45, -0.3, a, 0.0, 0.13, 0.03, cp, 0.01);
  for (let k = 0; k < 6; k++) p.box(-0.45, 0.0, -0.38, 0.14 - k * 0.022, k * 0.021, 0.021, st);
  // carriage and garden
  p.pave(-0.06, 0.1, 0.09, 0.475, '#d0bb8c');
  p.bounds(0.05, st, 0.015, 0.16, 0.014);
  palmTree(p, 0.4, 0.28, 0.34);
  palmTree(p, -0.36, 0.33, 0.3);
  p.shrubs(0.14, 0.2, 0.34, 0.2, 5, '#d8408a');
  p.shrubs(-0.28, 0.24, -0.1, 0.24, 5, '#f0a03a');
  p.trees([[0.24, 0.36, 0.45]]);
});

/** 9. Orangery villa: a pale stone house joined to a long glasshouse with a bowed glass roof, citrus trees in tubs down the terrace. */
const buildOrangery = keepColours((lot: Lot): void => {
  const p = pen(lot, 9);
  p.yard('#86b552');
  const wl = '#f2dfb8', wh = '#fbf5e6', sl = '#5f7078', ir = '#e8efe8';
  p.box(-0.44, -0.4, -0.12, 0.0, 0, 0.27, wl);
  p.box(-0.446, -0.406, -0.114, 0.006, 0.128, 0.01, wh);
  p.box(-0.45, -0.41, -0.11, 0.01, 0.262, 0.018, wh);
  p.win(-0.44, -0.4, -0.12, 0, [0, 1, 3], [0.036, 0.158], { tr: wh, dens: p.by(8, 10, 13), h: 0.07, wf: 0.4 });
  p.roof(-0.44, -0.4, -0.12, 0, 0.28, 0.12, sl, { kind: 'hip', trim: wh, ov: 0.004 });
  for (const u of [-0.38, -0.18]) p.stack(u, -0.2, 0.34, 0.12, wl, 0.05);
  p.box(-0.34, 0.0, -0.22, 0.05, 0, 0.125, wh);
  p.arch(0, 0.05, -0.28, 0.06, 0, 0.1, '#3f5f58');
  p.rim(-0.34, 0, -0.22, 0.05, 0.125, 0.022, wh, 0.008);
  p.lantern(-0.225, 0.062, 0.09);
  // glasshouse
  const g0 = -0.12, g1 = 0.44, h0 = -0.3, h1 = -0.03, n = p.by(8, 11, 15);
  p.box(g0, h0, g1, h1, 0, 0.026, wl);
  p.box(g0, h0, g1, h1, 0.026, 0.15, '#a8d0d4');
  row(g0, g1, n, (i, a, b) => {
    p.arch(0, h1, (a + b) / 2, (b - a) * 0.8, 0.03, 0.13, i % 3 === 1 ? '#7fb0a0' : GL, true);
    p.box(a - 0.004, h1, a + 0.004, h1 + 0.012, 0, 0.176, ir);
  });
  for (const v of [-0.25, -0.165, -0.08]) p.arch(1, g1, v, 0.064, 0.03, 0.13, GL, true);
  p.box(g0, h0 - 0.004, g1 + 0.006, h1 + 0.014, 0.176, 0.012, ir);
  p.vault(g0 + 0.004, h0 + 0.01, g1 - 0.006, h1 - 0.004, 0.188, 0.095, '#9cc8d0', '#cfe4e0', 'u', 8);
  detail(p.f, () => {
    for (let k = 0; k <= n; k++) {
      const u = g0 + 0.008 + ((g1 - g0 - 0.018) * k) / n, m = (h0 + h1) / 2, R = (h1 - h0) / 2 - 0.006;
      for (let q = 0; q < 5; q++) {
        const a = (q / 5) * Math.PI, b = ((q + 1) / 5) * Math.PI;
        p.strut([u, 0.19 + Math.sin(a) * 0.098, m + Math.cos(a) * R], [u, 0.19 + Math.sin(b) * 0.098, m + Math.cos(b) * R], 0.003, ir);
      }
    }
  });
  p.box(g0 + 0.01, (h0 + h1) / 2 - 0.012, g1 - 0.012, (h0 + h1) / 2 + 0.012, 0.282, 0.014, ir);
  // terrace, tubs, parterre and round pond
  p.pave(-0.12, -0.01, 0.46, 0.12, '#dccaa0');
  for (let i = 0; i < 6; i++) {
    const u = -0.05 + i * 0.09;
    p.box(u - 0.016, 0.04, u + 0.016, 0.072, 0.003, 0.028, '#e8efe8');
    p.dome(u, 0.056, 0.04, 0.026, 0.05, '#4a9440', 7, 3);
    detail(p.f, () => p.box(u + 0.012, 0.074, u + 0.02, 0.082, 0.052, 0.008, '#f09a2a'));
  }
  p.pave(-0.3, 0.05, -0.26, 0.475, '#dccaa0', 2);
  p.cyl(0.18, 0.28, 0, 0.08, 0.018, wh, 0.08, '#4aa0b8', 16);
  p.cyl(0.18, 0.28, 0.018, 0.014, 0.04, wh, 0.01, undefined, 8);
  for (const [a, b, c, d] of [[-0.1, 0.18, 0.06, 0.22], [0.3, 0.18, 0.45, 0.22], [-0.1, 0.36, 0.06, 0.4], [0.3, 0.36, 0.45, 0.4]] as const) p.hedge(a, b, c, d, 0.026);
  p.beds(-0.09, 0.24, 0.05, 0.34, 3, ['#d85a7a', '#e8c04a', '#8a6ac0']);
  p.beds(0.31, 0.24, 0.44, 0.34, 3, ['#d85a7a', '#e8c04a', '#8a6ac0']);
  p.trees([[-0.41, 0.2, 0.55], [-0.4, 0.38, 0.45]]);
  p.pave(-0.12, 0.41, 0.45, 0.45, '#dccaa0', 3);
});

/** 10. Stargazer's villa (late Victorian): striped brick house with a round stair tower carrying a green copper observatory dome, its slit open and telescope out. */
const buildObservatory = keepColours((lot: Lot): void => {
  const p = pen(lot, 10);
  p.yard('#7aa850');
  const br = '#b0553c', cr = '#f0dcae', sl = '#5a6872', cu = '#5fa890';
  const top = 0.24;
  p.box(-0.2, -0.38, 0.4, 0.02, 0, top, br);
  for (const y of [0.05, 0.118, 0.19]) p.box(-0.203, -0.383, 0.403, 0.023, y, 0.007, cr);
  p.win(-0.2, -0.38, 0.4, 0.02, [0, 1], [0.06, 0.136], { tr: cr, dens: p.by(7, 9, 12), h: 0.054, wf: 0.44 });
  p.roof(-0.2, -0.38, 0.4, 0.02, top, 0.17, sl, { kind: 'gable', ridgeU: true, wall: br, trim: cr, ov: 0.018 });
  p.box(0.16, 0.0, 0.36, 0.09, 0, top + 0.003, br);
  p.roof(0.16, -0.14, 0.36, 0.09, top + 0.003, 0.13, sl, { ridgeU: false, wall: br, trim: cr, ov: 0.014 });
  p.box(0.18, 0.09, 0.34, 0.125, 0, 0.1, cr);
  p.pane(0, 0.125, 0.26, 0.13, 0.026, 0.056, br);
  p.box(0.172, 0.088, 0.348, 0.133, 0.1, 0.01, sl);
  p.pane(0, 0.09, 0.26, 0.09, 0.14, 0.06, cr);
  p.pane(0, 0.09, 0.26, 0.04, 0.27, 0.045, cr);
  p.stack(0.06, -0.18, 0.36, 0.16, br, 0.054);
  p.stack(0.34, -0.3, 0.3, 0.2, br, 0.054);
  // observatory tower
  const tu = -0.26, tv = -0.1, R = 0.125, H = 0.36;
  const T = ngon(16, R, undefined, tu, tv);
  p.prism(T, 0, H, br, cr);
  for (const y of [0.1, 0.22]) p.cyl(tu, tv, y, R + 0.004, 0.009, cr, R + 0.004, undefined, 16);
  for (const y of [0.034, 0.134, 0.256]) p.ringPanes(T, y, 0.064, 1, 0.4, (i) => i % 2 === 1);
  p.cyl(tu, tv, H, R + 0.026, 0.016, cr, R + 0.03, undefined, 16);
  detail(p.f, () => {
    ngon(20, R + 0.024, undefined, tu, tv).forEach(([u, v]) => p.post(u, v, H + 0.016, 0.026, '#3f4a4e', 0.004));
  });
  p.cyl(tu, tv, H + 0.016, R - 0.012, 0.05, cr, R - 0.012, undefined, 16);
  p.dome(tu, tv, H + 0.066, R, 0.125, cu, 16, 6);
  // open slit: two rails up the front of the dome and the telescope between them
  for (let q = 0; q < 5; q++) {
    const a = (q / 5) * 1.35, b = ((q + 1) / 5) * 1.35, P = (t: number, o: number): [number, number, number] => [tu + 0.05 * Math.cos(t) + o * 0.022 + Math.cos(t) * R * 0.66 * 0.7, H + 0.07 + Math.sin(t) * 0.128, tv + o * -0.022 + 0.05 * Math.cos(t) + Math.cos(t) * R * 0.66 * 0.7];
    p.strut(P(a, 1), P(b, 1), 0.006, cr);
    p.strut(P(a, -1), P(b, -1), 0.006, cr);
    p.strut(P(a, 0), P(b, 0), 0.014, '#33464c');
  }
  p.strut([tu + 0.03, H + 0.1, tv + 0.03], [tu + 0.13, H + 0.19, tv + 0.13], 0.01, '#d9a83a');
  p.strut([tu + 0.12, H + 0.181, tv + 0.12], [tu + 0.14, H + 0.199, tv + 0.14], 0.0165, '#3f4a4e');
  // porch, sundial lawn, rose beds
  p.porch(0, -0.1, 0.12, 0.02, 0.07, 0.02, 0.085, sl, cr, 4, '#b8a88a');
  p.entry(0.02, 0.01, '#2f5f58', 0.02);
  p.pave(-0.02, 0.09, 0.04, 0.475, '#d6c394');
  p.cyl(-0.26, 0.24, 0, 0.09, 0.01, cr, 0.09, '#8dbd5c', 16);
  p.post(-0.26, 0.24, 0.01, 0.035, cr, 0.014);
  p.shrubs(-0.42, 0.36, -0.1, 0.36, 7, '#d0486a');
  p.shrubs(0.1, 0.2, 0.42, 0.2, 7, '#f0d060');
  p.bounds(0.035, br, 0.01, 0.12, 0.012);
  p.trees([[0.34, 0.33, 0.65], [-0.41, -0.36, 0.55], [0.16, 0.38, 0.4], [-0.4, 0.14, 0.38]]);
});

/** 11. Secession villa (Vienna, about 1905): white stepped cubes edged in gold-studded mouldings, flat leaf-green panels, blue tile grid and a corner belvedere. */
const buildSecession = keepColours((lot: Lot): void => {
  const p = pen(lot, 11);
  p.yard('#86b156');
  const wh = '#f7f2e4', gd = '#e0ac3a', gn = '#3f7f62', bl = '#3f5fa0', gy = '#c9c4b6';
  const block = (u0: number, v0: number, u1: number, v1: number, y: number, h: number): void => {
    p.box(u0, v0, u1, v1, y, h, wh, '#b8b4a8');
    p.box(u0 - 0.016, v0 - 0.016, u1 + 0.016, v1 + 0.016, y + h, 0.012, wh, '#c4c0b2');
    p.box(u0 - 0.005, v0 - 0.005, u1 + 0.005, v1 + 0.005, y + h - 0.02, 0.018, gd);
    p.rim(u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, y + h + 0.012, 0.02, wh, 0.012);
  };
  block(-0.4, -0.36, 0.3, 0.02, 0, 0.25);
  block(-0.16, -0.3, 0.14, -0.06, 0.262, 0.11);
  // studio rooflight on a white kerb, tiled roof terrace in front
  p.box(-0.105, -0.27, 0.085, -0.09, 0.384, 0.03, wh, '#e4dcc8');
  p.prism([[0.07, -0.105], [0.07, -0.255], [-0.09, -0.255], [-0.09, -0.105]], 0.414, 0.476, '#a4d2da', wh, [[-0.004, -0.17], [-0.004, -0.19], [-0.016, -0.19], [-0.016, -0.17]]);
  for (const [a, b] of [[0.07, -0.105], [0.07, -0.255], [-0.09, -0.255], [-0.09, -0.105]] as const) p.strut([a, 0.414, b], [-0.01, 0.478, -0.18], 0.005, wh);
  p.box(-0.375, -0.33, -0.2, -0.09, 0.262, 0.012, gd, '#4a7f3a');
  p.box(-0.385, -0.05, 0.165, 0.005, 0.262, 0.004, '#d9a878');
  row(-0.385, 0.165, p.by(8, 10, 14), (i, a, b) => (i % 2 ? p.box(a, -0.05, b, 0.005, 0.266, 0.003, wh, '#efe4cc') : undefined));
  p.box(0.15, -0.35, 0.29, -0.22, 0.262, 0.012, gd, '#4a7f3a');
  block(0.18, -0.2, 0.42, 0.08, 0, 0.36);
  // belvedere: four piers, gold ball lattice reduced to a gilt cap
  for (const [u, v] of [[0.2, -0.18], [0.4, -0.18], [0.2, 0.06], [0.4, 0.06]] as const) p.box(u - 0.016, v - 0.016, u + 0.016, v + 0.016, 0.372, 0.07, wh);
  p.box(0.17, -0.21, 0.43, 0.09, 0.442, 0.014, wh, '#c4c0b2');
  p.cyl(0.3, -0.06, 0.456, 0.07, 0.02, gn, 0.07, undefined, 12);
  p.dome(0.3, -0.06, 0.476, 0.062, 0.062, gd, 12, 5);
  // tall framed windows with tile grids between
  row(-0.38, 0.17, p.by(5, 6, 8), (i, a, b) => {
    const m = (a + b) / 2, w = b - a;
    p.pane(0, 0.02, m, w * 0.52, 0.024, 0.062, gy);
    p.pane(0, 0.02, m, w * 0.52, 0.146, 0.06, gy);
    p.panel(0, 0.02, a + w * 0.1, b - w * 0.1, 0.096, 0.136, i % 2 ? bl : gn, 0.004);
    detail(p.f, () => {
      for (let k = 0; k < 3; k++) p.panel(0, 0.02, a + w * 0.02 - 0.007, a + w * 0.02 + 0.007, 0.15 + k * 0.022, 0.163 + k * 0.022, gd, 0.004);
    });
  });
  p.panel(0, 0.08, 0.205, 0.395, 0.27, 0.32, gn, 0.004);
  detail(p.f, () => {
    for (let k = 0; k < 6; k++) p.panel(0, 0.08, 0.215 + k * 0.03, 0.233 + k * 0.03, 0.282, 0.308, gd, 0.007);
  });
  p.pane(0, 0.08, 0.3, 0.12, 0.15, 0.1, gy);
  p.pane(0, 0.08, 0.3, 0.14, 0.03, 0.08, gy);
  p.win(0.18, -0.2, 0.42, 0.08, [1], [0.03, 0.15, 0.27], { tr: gy, dens: 9, h: 0.075, wf: 0.46 });
  p.win(-0.16, -0.3, 0.14, -0.06, [0], [0.29], { tr: gy, dens: 10, h: 0.056, wf: 0.6 });
  // canopy entrance with two gilded wreath discs
  p.box(-0.17, 0.02, -0.03, 0.09, 0.105, 0.014, wh);
  for (const u of [-0.16, -0.04]) p.box(u - 0.01, 0.065, u + 0.01, 0.085, 0, 0.105, wh);
  p.entry(0.02, -0.1, gn);
  // pergola, square pool, clipped balls in a chequer
  p.pave(-0.13, 0.09, -0.07, 0.475, '#e0d8c2');
  p.water(0.12, 0.2, 0.4, 0.36, '#f0ead8', '#4a9ac0');
  for (let i = 0; i < 4; i++) {
    topiary(p, -0.4 + i * 0.075, 0.18, 1.2);
    topiary(p, -0.4 + i * 0.075, 0.34, 1.2);
    p.box(-0.42 + i * 0.075, 0.24, -0.38 + i * 0.075, 0.28, 0, 0.012, wh, i % 2 ? '#e0b23a' : bl);
  }
  p.bounds(0.04, wh, -0.1, 0.12, 0.012);
  p.trees([[-0.43, -0.4, 0.5], [0.42, 0.42, 0.4], [0.02, 0.4, 0.4]]);
});

/** 12. Steamboat captain's house (lower Mississippi, about 1900): square house wrapped in two storeys of white filigree gallery, twin tin chimneys and a glazed pilot-house on the roof. */
const buildSteamboat = keepColours((lot: Lot): void => {
  const p = pen(lot, 12);
  p.yard('#84ae58');
  const wh = '#fbf6e8', wl = '#e8c878', rf = '#7f8a90', gn = '#3f7a68';
  p.box(-0.31, -0.39, 0.31, 0.13, 0.03, 0.235, wl);
  p.win(-0.31, -0.39, 0.31, 0.13, [0, 1, 3], [0.04, 0.16], { tr: wh, dens: p.by(7, 9, 12), h: 0.082, wf: 0.5 });
  const e = 0.34, f0 = -0.42, f1 = 0.16;
  for (const [y, h] of [[0, 0.03], [0.137, 0.013]] as const) p.box(-e, f0, e, f1, y, h, wh, '#b89468');
  for (const y of [0.03, 0.15]) {
    const hh = y < 0.1 ? 0.107 : 0.112;
    p.posts(-e + 0.012, f1 - 0.012, e - 0.012, f1 - 0.012, p.by(6, 7, 9), y, hh, wh, 0.0095);
    p.posts(e - 0.012, f0 + 0.02, e - 0.012, f1 - 0.06, p.by(5, 6, 8), y, hh, wh, 0.0095);
    p.posts(-e + 0.012, f0 + 0.02, -e + 0.012, f1 - 0.06, p.by(5, 6, 8), y, hh, wh, 0.0095);
    // rail and hanging bead frieze
    for (const q of [0.032, hh - 0.018]) {
      if (y > 0.1 || q > 0.05) p.box(-e + 0.006, f1 - 0.015, e - 0.006, f1 - 0.009, y + q, 0.006, wh);
      p.box(e - 0.015, f0 + 0.01, e - 0.009, f1 - 0.016, y + q, 0.006, wh);
    }
    detail(p.f, () => {
      const n = p.by(28, 36, 44);
      for (let i = 0; i < n; i++) {
        const u = -e + 0.0213 + ((2 * e - 0.0426) * i) / (n - 1);
        p.post(u, f1 - 0.012, y + hh - 0.028, 0.013, i % 2 ? '#d85a4a' : wh, 0.0078);
        if (y > 0.1) p.post(u, f1 - 0.012, y, 0.033, wh, 0.0035);
      }
    });
  }
  p.box(-e - 0.012, f0 - 0.012, e + 0.012, f1 + 0.012, 0.262, 0.014, wh);
  p.roof(-e, f0, e, f1, 0.276, 0.085, rf, { kind: 'hip', ov: 0.01, trim: wh });
  // pilot-house and its gallery
  p.box(-0.1, -0.23, 0.1, -0.03, 0.32, 0.03, wh, '#b89468');
  p.box(-0.066, -0.2, 0.066, -0.06, 0.35, 0.085, wh);
  for (const u of [-0.033, 0.033]) p.pane(0, -0.06, u, 0.05, 0.368, 0.046, gn);
  for (const v of [-0.165, -0.095]) p.pane(1, 0.066, v, 0.05, 0.368, 0.046, gn);
  p.roof(-0.075, -0.21, 0.075, -0.05, 0.435, 0.05, '#c8503c', { kind: 'hip', ov: 0.016, trim: wh });
  p.cyl(0, -0.13, 0.48, 0.007, 0.05, '#e0b23a', 0.002, undefined, 6);
  for (const u of [-0.17, 0.17]) {
    p.cyl(u, -0.13, 0.32, 0.016, 0.17, '#4a5258', 0.016, undefined, 9);
    p.cyl(u, -0.13, 0.49, 0.018, 0.026, '#e0b23a', 0.03, '#4a5258', 9);
  }
  p.entry(0.13, 0, gn, 0.03);
  for (let k = 0; k < 3; k++) p.box(-0.06, f1, 0.06, f1 + 0.05 - k * 0.013, k * 0.01, 0.01, wh);
  p.lantern(0.05, f1 - 0.02, 0.105);
  p.lantern(-0.05, f1 - 0.02, 0.105);
  for (const y of [0.09, 0.212]) {
    for (const u of [-0.2, 0.2]) p.lantern(u, f1 + 0.005, y);
    p.lantern(e + 0.005, -0.12, y);
  }
  // levee garden
  p.pave(-0.045, f1 + 0.05, 0.045, 0.475, '#d8bf90');
  p.fence(-0.46, 0.45, -0.06, 0.45, 0.04, wh);
  p.fence(0.06, 0.45, 0.46, 0.45, 0.04, wh);
  p.trees([[-0.4, 0.3, 0.8], [0.4, 0.32, 0.8], [0.42, -0.4, 0.5]]);
  p.shrubs(-0.3, 0.215, -0.1, 0.215, 6, '#e07a9a');
  p.shrubs(0.1, 0.215, 0.3, 0.215, 6, '#e07a9a');
});

/** 13. Broken-tile mosaic villa (Catalan Modernisme): swelling walls speckled with coloured tile, parabolic arches, a scaly humped roof and a bulb-topped tower. */
const buildTrencadis = keepColours((lot: Lot): void => {
  const p = pen(lot, 13);
  p.yard('#9ab25c');
  const wl = '#f0d9a0', tq = '#3f9a9a', bl = '#3f68b0', or = '#e08a3a', rd = '#c8483a', wh = '#fbf2dc';
  // swelling body: a superellipse-like ring with bulges
  const body: Pt2[] = Array.from({ length: 28 }, (_, i) => {
    const t = Math.PI / 28 - (i / 28) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), k = Math.pow(Math.pow(Math.abs(c), 4) + Math.pow(Math.abs(s), 4), -0.25) * (1 + 0.035 * Math.sin(t * 8));
    return [0.04 + c * k * 0.32, -0.14 + s * k * 0.22];
  });
  const H = 0.25;
  p.prism(body, 0, H, wl, wl);
  p.prism(body.map(([u, v]): Pt2 => [0.04 + (u - 0.04) * 1.035, -0.14 + (v + 0.14) * 1.035]), 0.108, 0.12, wh, wh);
  p.prism(body.map(([u, v]): Pt2 => [0.04 + (u - 0.04) * 1.05, -0.14 + (v + 0.14) * 1.07]), H, H + 0.02, wh, wh);
  p.ringPanes(body, 0.03, 0.062, 1, 0.56, (i) => i % 2 === 0);
  p.ringPanes(body, 0.142, 0.07, 1, 0.62, (i) => i % 2 === 1);
  // tile chips on the facade
  detail(p.f, () => {
    const cs = [tq, bl, or, rd, '#e8c83a', '#6fae6a'];
    body.forEach(([u, v], i) => {
      for (let k = 0; k < 5; k++) p.box(u - 0.007 + (k % 2) * 0.004, v - 0.007, u + 0.007 + (k % 2) * 0.004, v + 0.007, 0.02 + k * 0.045 + (i % 3) * 0.009, 0.014, cs[(i * 2 + k) % 6]);
    });
  });
  // humped, scaly roof: courses of coloured tile along a wavy ridge
  const nu = 14, nv = 8, a0 = -0.27, a1 = 0.35, b0 = -0.36, b1 = 0.08;
  const Y = (i: number, j: number): number => H + 0.02 + Math.pow(Math.sin((j / nv) * Math.PI), 0.7) * (0.11 + 0.035 * Math.sin((i / nu) * Math.PI * 3)) * Math.pow(Math.sin(Math.min(1, Math.max(0.0, i / nu)) * Math.PI) * 0.94 + 0.06, 0.4);
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const u0 = a0 + ((a1 - a0) * i) / nu, u1 = a0 + ((a1 - a0) * (i + 1)) / nu, v0 = b0 + ((b1 - b0) * j) / nv, v1 = b0 + ((b1 - b0) * (j + 1)) / nv;
      const c = [tq, '#56b0a0', bl, '#4a88b8', '#7cc0a0'][(i + j * 3) % 5];
      p.quad([u0, Y(i, j + 1), v1], [u1, Y(i + 1, j + 1), v1], [u1, Y(i + 1, j), v0], [u0, Y(i, j), v0], c);
    }
  }
  p.quad([a0, Y(0, 0) - 0.001, b0], [a0, Y(0, 0) - 0.001, b1], [a0, Y(0, 4), -0.14], [a0, Y(0, 3), -0.2], tq);
  for (let i = 1; i < nu; i += 2) p.dome(a0 + ((a1 - a0) * i) / nu, (b0 + b1) / 2, Y(i, 4) - 0.004, 0.018, 0.026, or, 7, 3);
  // bulb tower
  const tu = -0.33, tv = -0.04;
  p.cyl(tu, tv, 0, 0.088, 0.36, wl, 0.07, undefined, 12);
  p.ringPanes(ngon(12, 0.083, undefined, tu, tv), 0.05, 0.05, 1, 0.5, (i) => i % 3 !== 0);
  p.ringPanes(ngon(12, 0.077, undefined, tu, tv), 0.2, 0.05, 1, 0.5, (i) => i % 3 !== 0);
  p.cyl(tu, tv, 0.36, 0.088, 0.018, tq, 0.094, undefined, 12);
  for (const [u, v] of ngon(8, 0.066, undefined, tu, tv)) p.post(u, v, 0.378, 0.055, wh, 0.014);
  p.cyl(tu, tv, 0.433, 0.085, 0.014, bl, 0.07, undefined, 12);
  p.dome(tu, tv, 0.447, 0.062, 0.1, rd, 12, 6);
  p.cyl(tu, tv, 0.54, 0.012, 0.05, '#e8c83a', 0.002, undefined, 7);
  // parabolic porch, stair, wavy bench, palms
  p.box(-0.06, 0.05, 0.14, 0.13, 0, 0.126, wh);
  for (const u of [-0.018, 0.098]) p.arch(0, 0.13, u, 0.07, 0, 0.1, '#5a3d2e', false);
  p.arch(1, 0.14, 0.09, 0.05, 0, 0.09, '#5a3d2e');
  p.rim(-0.06, 0.05, 0.14, 0.13, 0.126, 0.022, tq, 0.01);
  p.lantern(0.04, 0.145, 0.09);
  p.pave(-0.01, 0.13, 0.09, 0.475, '#e6cf9a');
  for (let i = 0; i < 12; i++) {
    const u = -0.45 + i * 0.034, v = 0.33 + Math.sin(i * 0.9) * 0.03;
    p.box(u, v, u + 0.032, v + 0.028, 0, 0.034, [bl, or, '#e8c83a', rd, tq, wh][i % 6]);
  }
  palmTree(p, 0.38, 0.24, 0.34);
  palmTree(p, -0.4, 0.22, 0.28);
  p.trees([[0.28, 0.38, 0.45], [0.42, -0.41, 0.4]]);
  p.shrubs(0.14, 0.2, 0.32, 0.2, 5, '#d8408a');
});

// ============================================================================
// VILLAS, AGE III (7)
// ============================================================================

/** 14. Bridge villa: one long glass and timber box spanning a planted ravine with a stream running under the living room. */
const buildBridgeVilla = keepColours((lot: Lot): void => {
  const p = pen(lot, 14);
  p.yard('#6fa84a');
  const wd = '#b87a46', wh = '#f4efe2', st = '#a39a88';
  // two rock banks and the stream between
  const bank = (s: number): void => {
    const f = (a: number, b: number, h: number, c: Col): void => {
      const L: Pt2[] = [[s * a, 0.47], [s * (a + 0.05), 0.2], [s * (a - 0.01), -0.1], [s * (a + 0.03), -0.47]], R: Pt2[] = [[s * b, -0.47], [s * b, 0.47]];
      const ring = [...L, ...R];
      p.prism(s > 0 ? [...ring].reverse() : ring, 0, h, st, c);
    };
    f(0.12, 0.47, 0.05, '#7cb552');
    f(0.19, 0.468, 0.1, '#86c058');
  };
  bank(-1);
  bank(1);
  p.water(-0.11, -0.475, 0.11, 0.475, null, '#4aa0b4');
  for (const [u, v] of [[-0.05, 0.3], [0.06, 0.15], [-0.03, -0.3], [0.04, 0.4]] as const) p.cyl(u, v, 0.004, 0.026, 0.022, '#8f897c', 0.014, undefined, 7);
  // the bridge box
  const y = 0.135, h = 0.125, v0 = -0.22, v1 = 0.06;
  p.box(-0.45, v0, 0.45, v1, 0.105, 0.03, wh);
  p.box(-0.45, v0, 0.45, v1, y, h, wd);
  p.pane(0, v1, 0.0, 0.46, y + 0.014, 0.096, wh);
  p.pane(0, v1, -0.34, 0.13, y + 0.014, 0.096, wh);
  p.pane(0, v1, 0.36, 0.1, y + 0.04, 0.05, wh);
  p.pane(1, 0.45, -0.08, 0.2, y + 0.014, 0.096, wh);
  detail(p.f, () => {
    for (let k = 1; k < 8; k++) p.panel(0, v1, -0.23 + k * 0.0575 - 0.002, -0.23 + k * 0.0575 + 0.002, y + 0.014, y + 0.11, wh, 0.012);
  });
  p.box(-0.465, v0 - 0.02, 0.465, v1 + 0.05, y + h, 0.018, wh, '#9ab868');
  p.solar(-0.4, -0.2, -0.1, 0.04, y + h + 0.018, 3);
  p.box(0.05, -0.18, 0.3, 0.0, y + h + 0.018, 0.09, '#4a5a62', '#c9c2b2');
  p.pane(0, 0.0, 0.175, 0.2, y + h + 0.036, 0.056, wh);
  p.pane(1, 0.3, -0.09, 0.12, y + h + 0.036, 0.056, wh);
  // raking struts to the banks
  for (const s of [-1, 1]) for (const v of [v0 + 0.03, v1 - 0.03]) p.strut([s * 0.2, 0.06, v], [s * 0.08, 0.108, v], 0.009, '#4a5a62');
  p.box(-0.12, v1, 0.12, v1 + 0.045, 0.118, 0.012, wh, '#c09058');
  p.box(-0.12, v1 + 0.04, 0.12, v1 + 0.044, 0.13, 0.03, '#a8ccd4');
  p.lantern(-0.24, v1 + 0.02, 0.2);
  p.door(0, v1, -0.248, '#e0a83a', y, 0.04, 0.09);
  // garden on the banks (props sit on the raised ground)
  for (const [u, v, s] of [[-0.38, 0.26, 1], [-0.26, 0.38, 0.8], [0.34, 0.24, 1], [0.4, 0.4, 0.8], [0.3, -0.36, 1], [-0.36, -0.36, 1.1]] as const) {
    p.cyl(u, v, 0.1, 0.012, 0.06, '#7a5a3c', 0.01, undefined, 6);
    p.dome(u, v, 0.145, 0.052 * s, 0.1 * s, '#4f9a40', 8, 4);
  }
  p.box(0.22, 0.12, 0.42, 0.18, 0.1, 0.006, '#d8ccb0', '#4aa8c8');
});

/** 15. Three-drum villa: three round towers of different heights and colours leaning together, ribbon windows curling round them, roof gardens on two. */
const buildDrumVilla = keepColours((lot: Lot): void => {
  const p = pen(lot, 15);
  p.yard('#83b554');
  const wh = '#f6f0e0';
  const drum = (u: number, v: number, r: number, fl: number, c: Col, roof: Col): number => {
    const n = 22, T = ngon(n, r, undefined, u, v), H = fl * 0.115 + 0.012;
    p.prism(T, 0, H, c, roof);
    for (let k = 0; k < fl; k++) {
      p.ringPanes(T, k * 0.115 + 0.032, 0.066, 1, 1.0, (i) => (i + k * 5) % 11 > 7);
      p.cyl(u, v, k * 0.115 + 0.108, r + 0.008, 0.012, wh, r + 0.008, undefined, n);
    }
    annulus(p, n, r + 0.006, r - 0.016, u, v, H - 0.001, 0.028, wh, wh);
    return H;
  };
  const a = drum(-0.17, -0.2, 0.2, 3, '#d8693f', '#b8b0a0');
  const b = drum(0.2, -0.13, 0.17, 2, '#3f8a8a', '#7fb552');
  const c = drum(0.0, 0.1, 0.15, 1, '#e8b84a', '#7fb552');
  p.cyl(-0.17, -0.2, a, 0.075, 0.075, wh, 0.075, '#c9c2b2', 16);
  p.ringPanes(ngon(16, 0.075, undefined, -0.17, -0.2), a + 0.014, 0.05, 1, 0.8);
  p.parasol(-0.05, -0.16, '#f0c84a', a);
  for (const [u, v, y, s] of [[0.24, -0.18, b, 1], [0.14, -0.08, b, 0.7], [-0.05, 0.14, c, 0.7], [0.06, 0.05, c, 0.6]] as const) p.dome(u, v, y - 0.002, 0.036 * s, 0.05 * s, '#4f9a40', 8, 3);
  p.box(-0.055, 0.22, 0.055, 0.3, 0.09, 0.012, wh);
  p.posts(-0.045, 0.29, 0.045, 0.29, 2, 0, 0.09, wh, 0.01);
  p.entry(0.242, 0, '#33505a');
  // round pool, stepping discs, curved wall
  p.cyl(-0.31, 0.26, 0, 0.12, 0.014, '#efe6d0', 0.12, '#3fa8c8', 20);
  p.cyl(0.31, 0.24, 0, 0.09, 0.008, '#efe6d0', 0.09, '#d9caa8', 18);
  p.parasol(0.31, 0.24, '#d8693f', 0.008);
  for (let i = 0; i < 4; i++) p.cyl(0.0, 0.32 + i * 0.042, 0, 0.026, 0.006, '#e8dfca', 0.026, undefined, 10);
  annulus(p, 24, 0.462, 0.446, 0, 0, 0, 0.04, wh, wh, (i) => i < 5 || i > 21 || (i > 7 && i < 20));
  p.trees([[0.41, 0.06, 0.5], [-0.42, 0.04, 0.45], [0.16, 0.4, 0.45], [-0.14, 0.41, 0.4], [0.4, -0.4, 0.5]]);
});

/** 16. Pinwheel villa: four long single-storey wings spinning out from an open court, each sheltering its own garden, long walls running past the roofs. */
const buildPinwheel = keepColours((lot: Lot): void => {
  const p = pen(lot, 16);
  p.yard('#7fb352');
  const wh = '#f5efe0', br = '#b8623f', wd = '#b87f4a';
  // [u0,v0,u1,v1,height,garden side pane]
  const wing = (u0: number, v0: number, u1: number, v1: number, h: number, c: Col, roof: Col, sides: readonly Side[]): void => {
    p.box(u0, v0, u1, v1, 0.012, h, c);
    for (const s of sides) {
      const al = s === 0 || s === 2, x0 = al ? u0 : v0, x1 = al ? u1 : v1, e = s === 0 ? v1 : s === 1 ? u1 : s === 2 ? v0 : u0, n = Math.max(2, Math.round((x1 - x0) * p.by(9, 11, 14)));
      row(x0 + 0.012, x1 - 0.012, n, (_i, a, b) => p.pane(s, e, (a + b) / 2, (b - a) * 0.88, 0.028, h - 0.034, wh));
    }
    p.box(u0 - 0.03, v0 - 0.03, u1 + 0.03, v1 + 0.03, h + 0.012, 0.018, wh, roof);
  };
  wing(-0.4, -0.4, 0.06, -0.2, 0.125, wd, '#e2d5b8', [0, 3]);
  wing(0.18, -0.4, 0.38, 0.06, 0.155, wh, '#c9c2b0', [1, 3]);
  wing(-0.06, 0.16, 0.36, 0.34, 0.125, wd, '#e2d5b8', [0, 1]);
  wing(-0.38, -0.08, -0.18, 0.34, 0.155, wh, '#c9c2b0', [0, 1, 3]);
  // white roof rims; the front wing is planted with dark sedum beds between gravel paths
  p.rim(-0.43, -0.43, 0.09, -0.17, 0.155, 0.02, wh, 0.016);
  p.rim(-0.09, 0.13, 0.39, 0.37, 0.155, 0.02, wh, 0.016);
  row(-0.065, 0.365, 3, (i, a, b) => p.box(a + 0.008, 0.155, b - 0.008, 0.345, 0.153, 0.014, '#8a7a5c', i % 2 ? '#6f8f3a' : '#4a7a38'));
  // brick blades that slide past each wing
  p.box(-0.46, -0.182, 0.0, -0.166, 0, 0.165, br);
  p.box(0.148, -0.46, 0.164, -0.0, 0, 0.2, br);
  p.box(0.0, 0.124, 0.46, 0.14, 0, 0.165, br);
  p.box(-0.162, -0.02, -0.146, 0.46, 0, 0.2, br);
  // upper studio over the crossing of one wing
  p.box(0.2, -0.32, 0.36, -0.1, 0.185, 0.1, '#46606c', '#c9c2b0');
  p.pane(1, 0.36, -0.21, 0.18, 0.2, 0.064, wh);
  p.pane(0, -0.1, 0.28, 0.12, 0.2, 0.064, wh);
  p.box(0.18, -0.34, 0.38, -0.08, 0.285, 0.014, wh);
  // court: water and one tree
  p.pave(-0.14, -0.16, 0.14, 0.12, '#e0d6c0');
  p.water(-0.1, -0.12, 0.04, 0.08, '#f0ead8', '#3fa0c0');
  p.tree(0.09, 0.0, 0.62);
  p.water(0.1, 0.39, 0.4, 0.46, '#f0ead8', '#3fa8c8');
  p.pave(-0.12, 0.36, 0.06, 0.475, '#d8ccb2');
  p.entry(0.34, -0.03, '#e0a83a', 0.012);
  p.solar(-0.36, -0.38, 0.02, -0.22, 0.155, 3);
  p.trees([[0.43, 0.22, 0.45], [-0.42, 0.42, 0.45], [-0.43, -0.13, 0.4], [0.06, -0.38, 0.45]]);
  p.shrubs(-0.34, 0.42, -0.2, 0.42, 4, '#c85a8a');
  p.car(-0.03, 0.42, false, 1);
});

/** 17. Folded-roof villa: a single sheet of white metal creased like paper, touching the ground at two corners, with glass filling every triangle beneath. */
const buildFoldedRoof = keepColours((lot: Lot): void => {
  const p = pen(lot, 17);
  p.yard('#7db050');
  const wh = '#f3eee0', wd = '#c08a50';
  p.box(-0.4, -0.37, 0.4, 0.1, 0, 0.016, '#d8ccb4');
  // creases: front edge and back edge heights at 7 stations
  const n = 6, us = [-0.44, -0.29, -0.14, 0.02, 0.17, 0.31, 0.44], f = [0.02, 0.27, 0.13, 0.33, 0.15, 0.28, 0.02], b = [0.14, 0.18, 0.3, 0.17, 0.36, 0.16, 0.2];
  const v1 = 0.15, v0 = -0.42, g1 = 0.08, g0 = -0.35, t = 0.02;
  const cs = ['#f6f1e4', '#d8d3c6'];
  for (let i = 0; i < n; i++) {
    const A: [number, number, number] = [us[i], f[i] + t, v1], B: [number, number, number] = [us[i + 1], f[i + 1] + t, v1], C: [number, number, number] = [us[i + 1], b[i + 1] + t, v0], D: [number, number, number] = [us[i], b[i] + t, v0];
    const lo = (P: [number, number, number]): [number, number, number] => [P[0], P[1] - t, P[2]];
    p.tri(A, B, i % 2 ? D : C, cs[i % 2]);
    if (i % 2) p.tri(B, C, D, shade(rgb(cs[1]), 1.07));
    else p.tri(A, C, D, shade(rgb(cs[0]), 0.94));
    p.quad(lo(A), lo(B), B, A, '#e0622f');
    p.quad(lo(C), lo(D), D, C, wh);
    p.tri(lo(B), lo(A), i % 2 ? lo(D) : lo(C), wd);
    if (i % 2) p.tri(lo(C), lo(B), lo(D), wd);
    else p.tri(lo(C), lo(A), lo(D), wd);
    // glass infill set back under the fold
    const mix = (q: number, z: number): number => {
      const s = (v1 - z) / (v1 - v0);
      return f[q] + (b[q] - f[q]) * s - 0.004;
    };
    const ya = mix(i, g1), yb = mix(i + 1, g1), a0 = Math.max(us[i], -0.38), a1 = Math.min(us[i + 1], 0.38);
    const ta = (a0 - us[i]) / (us[i + 1] - us[i]), tb = (a1 - us[i]) / (us[i + 1] - us[i]), h0 = ya + (yb - ya) * ta, h1 = ya + (yb - ya) * tb;
    p.quad([a0, 0.016, g1], [a1, 0.016, g1], [a1, h1 - 0.01, g1], [a0, h0 - 0.01, g1], '#6f98ac');
    p.quad([a1, 0.016, g0], [a0, 0.016, g0], [a0, Math.min(mix(i, g0), 0.2) - 0.03, g0], [a1, Math.min(mix(i + 1, g0), 0.2) - 0.03, g0], '#e6dcc6');
    const m = (a0 + a1) / 2, hm = Math.min(h0, h1);
    if (hm > 0.06) p.pane(0, g1, m, (a1 - a0) * 0.82, 0.026, Math.min(0.09, hm - 0.045), wh);
    if (Math.max(h0, h1) > 0.2 && hm > 0.1) p.pane(0, g1, m, (a1 - a0) * 0.4, 0.128, 0.034, wh);
    p.box(a0 - 0.004, g1 - 0.004, a0 + 0.004, g1 + 0.012, 0.016, Math.max(0.02, h0 - 0.03), wh);
  }
  p.box(0.372, g0 + 0.003, 0.38, g1 - 0.003, 0.016, 0.05, '#e6dcc6');
  p.pane(1, 0.38, -0.16, 0.34, 0.022, 0.042, wh);
  p.door(0, g1, 0.06, '#33505a', 0.016, 0.05, 0.085);
  p.lantern(0.1, g1 + 0.02, 0.1);
  p.stack(0.08, -0.2, 0.2, 0.18, '#46545c', 0.044);
  p.pave(-0.02, 0.1, 0.14, 0.475, '#d8ccb4');
  p.prism([[-0.1, 0.42], [-0.08, 0.22], [-0.38, 0.26], [-0.42, 0.4]], 0, 0.012, '#efe8d6', '#3fa8c8');
  p.trees([[0.4, 0.26, 0.55], [0.26, 0.38, 0.45], [-0.43, 0.2, 0.35]]);
  p.shrubs(0.18, 0.24, 0.32, 0.24, 4, '#e0b23a');
  p.car(0.09, 0.4, false, 2);
});

/** 18. Upside-down ziggurat villa: every floor is larger than the one below, so each terrace shades the glass under it. */
const buildInvertedZiggurat = keepColours((lot: Lot): void => {
  const p = pen(lot, 18);
  p.yard('#7fb254');
  const wh = '#f6f0e2', cs = ['#3f7f88', '#cf6a3f', '#e6b84e'], F = 0.17, top = 3 * F;
  const cu = 0.0, cv = -0.1;
  [[0.25, 0.16], [0.305, 0.215], [0.36, 0.27]].forEach(([a, b], k) => {
    const y = k * F;
    p.box(cu - a, cv - b, cu + a, cv + b, y, F - 0.022, cs[k]);
    for (const s of [0, 1, 3] as const) {
      const al = s === 0, h = al ? a : b, c = al ? cu : cv, e = al ? cv + b : s === 1 ? cu + a : cu - a, n = Math.round(h * p.by(14, 18, 24));
      row(c - h + 0.01, c + h - 0.01, n, (_i, q0, q1) => p.pane(s, e, (q0 + q1) / 2, (q1 - q0) * 0.74, y + 0.024, 0.076, wh));
    }
    const o = 0.014;
    p.box(cu - a - o, cv - b - o, cu + a + o, cv + b + o, y + F - 0.022, 0.022, wh, '#dccfb2');
  });
  // bright raised rim and dark planted beds round the roof court
  p.rim(cu - 0.374, cv - 0.284, cu + 0.374, cv + 0.284, top, 0.026, wh, 0.02);
  for (const [a, b, c, d] of [[0.2, -0.36, 0.34, -0.12], [0.2, -0.08, 0.34, 0.15], [-0.34, 0.05, -0.12, 0.15], [-0.08, 0.05, 0.16, 0.15]] as const) p.box(a, b, c, d, top - 0.002, 0.016, wh, '#4a7f3a');
  // roof court cut into the top
  p.box(-0.17, -0.24, 0.17, 0.02, top, 0.012, '#e6dcc4', '#c09860');
  p.box(-0.14, -0.19, 0.02, -0.05, top + 0.012, 0.006, wh, '#3fa8c8');
  p.parasol(0.1, -0.06, '#c86a3f', top + 0.012);
  p.box(0.06, -0.21, 0.16, -0.12, top + 0.012, 0.07, '#3f7f88', wh);
  p.solar(-0.33, -0.34, -0.19, 0.0, top, 2);
  for (const [u, v] of [[0.27, -0.26], [0.28, 0.02], [-0.26, 0.1], [0.05, 0.1]] as const) p.dome(u, v, top + 0.01, 0.032, 0.04, '#5fa848', 8, 3);
  // slim corner props under the widest floor
  for (const s of [-1, 1]) p.strut([s * 0.3, 0.012, 0.15], [s * 0.34, F * 2, 0.15], 0.008, '#46545c');
  p.pave(-0.38, -0.02, 0.38, 0.235, '#d8ccb2');
  p.entry(cv + 0.16, 0.0, '#e0b04a');
  p.water(-0.42, 0.25, -0.12, 0.42, '#f0ead8', '#3fa8c8');
  p.pave(-0.05, 0.2, 0.05, 0.475, '#d8ccb2', 2);
  p.car(0.2, 0.2, true, 0);
  p.hedge(0.1, 0.43, 0.46, 0.455, 0.035);
  p.trees([[0.22, 0.32, 0.55], [0.4, 0.3, 0.5], [-0.43, -0.42, 0.4], [0.43, -0.42, 0.4]]);
});

/** 19. Great-canopy villa: a vast thin white roof on slim columns, pierced by round openings for trees and light, with loose glass rooms and a long pool in its shade. */
const buildCanopyVilla = keepColours((lot: Lot): void => {
  const p = pen(lot, 19);
  p.yard('#7db24f');
  const wh = '#f8f3e6', wd = '#b87c48';
  p.pave(-0.44, -0.42, 0.44, 0.24, '#e0d4b8');
  const Y = 0.24, r = 0.075;
  // roof as a grid of cells, some with round (octagonal) holes
  const U = [-0.45, -0.15, 0.15, 0.45], V = [-0.43, -0.155, 0.12], VF = V[2], holes = new Set(['0,0', '2,0']);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 2; j++) {
      const a = U[i], b = U[i + 1], c = V[j], d = V[j + 1], mu = (a + b) / 2, mv = (c + d) / 2;
      if (!holes.has(`${i},${j}`)) {
        p.quad([a, Y + 0.02, d], [b, Y + 0.02, d], [b, Y + 0.02, c], [a, Y + 0.02, c], wh);
        p.quad([a, Y, c], [b, Y, c], [b, Y, d], [a, Y, d], wd);
        continue;
      }
      const H = ngon(8, r * 1.35, undefined, mu, mv), sq: Pt2[] = [[b, mv + 0.06], [b, mv - 0.06], [mu + 0.06, c], [mu - 0.06, c], [a, mv - 0.06], [a, mv + 0.06], [mu - 0.06, d], [mu + 0.06, d]];
      for (let k = 0; k < 8; k++) {
        const q = (k + 1) % 8, A = sq[k], B = sq[q], C = H[q], D = H[k];
        p.quad([A[0], Y + 0.02, A[1]], [B[0], Y + 0.02, B[1]], [C[0], Y + 0.02, C[1]], [D[0], Y + 0.02, D[1]], wh);
        p.quad([D[0], Y, D[1]], [C[0], Y, C[1]], [C[0], Y + 0.02, C[1]], [D[0], Y + 0.02, D[1]], '#e8a04a');
      }
      for (const [x, z, k0, k1] of [[b, c, 1, 2], [a, c, 3, 4], [a, d, 5, 6], [b, d, 7, 0]] as const) p.tri([x, Y + 0.02, z], [sq[k0][0], Y + 0.02, sq[k0][1]], [sq[k1][0], Y + 0.02, sq[k1][1]], wh), p.tri([sq[k0][0], Y + 0.02, sq[k0][1]], [x, Y + 0.02, z], [sq[k1][0], Y + 0.02, sq[k1][1]], wh);
    }
  }
  p.box(-0.45, VF, 0.45, VF + 0.006, Y - 0.004, 0.026, wh);
  p.box(0.45, -0.43, 0.456, VF + 0.006, Y - 0.004, 0.026, wh);
  p.box(-0.456, -0.43, -0.45, VF + 0.006, Y - 0.004, 0.026, wh);
  p.box(-0.456, -0.436, 0.456, -0.43, Y - 0.004, 0.026, wh);
  for (const u of [-0.42, -0.14, 0.14, 0.42]) for (const v of [VF - 0.02, -0.4]) p.post(u, v, 0, Y, '#4a555a', 0.011);
  // roof joints and a run of timber sun slats let into the middle of the sheet
  for (const u of [-0.15, 0.15]) p.box(u - 0.003, -0.428, u + 0.003, VF - 0.002, Y + 0.018, 0.005, '#cfc4a8');
  p.box(-0.448, -0.158, 0.448, -0.152, Y + 0.018, 0.0062, '#cfc4a8');
  p.box(-0.42, -0.125, -0.18, 0.09, Y + 0.018, 0.006, '#6a5238');
  row(-0.415, -0.185, p.by(8, 11, 15), (_i, a, b) => p.box(a + (b - a) * 0.2, -0.12, b - (b - a) * 0.2, 0.085, Y + 0.022, 0.012, '#d09a62'));
  // rooms beneath: timber, glass and one coloured box
  const rm = (u0: number, v0: number, u1: number, v1: number, h: number, c: Col): void => {
    p.box(u0, v0, u1, v1, 0.004, h, c);
    for (const s of [0, 1, 3] as const) {
      const al = s === 0, a = al ? u0 : v0, b = al ? u1 : v1, e = al ? v1 : s === 1 ? u1 : u0;
      p.pane(s, e, (a + b) / 2, (b - a) * 0.84, 0.026, h - 0.05, wh);
    }
  };
  rm(-0.08, -0.13, 0.42, 0.055, Y - 0.006, wd);
  rm(-0.4, -0.05, -0.17, 0.215, 0.17, '#c8573a');
  p.rim(-0.4, VF + 0.012, -0.17, 0.215, 0.174, 0.016, wh, 0.012);
  p.box(-0.38, VF + 0.03, -0.19, 0.2, 0.172, 0.01, '#d09a62');
  for (const u of [-0.1, 0.44]) p.lantern(u, VF - 0.004, Y - 0.03);
  p.entry(0.055, 0.17, '#33505a', 0.004);
  // trees through the holes
  for (const [u, v] of [[-0.3, -0.2925], [0.3, -0.2925]] as const) {
    p.cyl(u, v, 0, 0.014, 0.25, '#7a5a3c', 0.012, undefined, 7);
    p.dome(u, v, 0.235, 0.088, 0.13, '#4f9a40', 9, 5);
    p.dome(u + 0.035, v + 0.03, 0.225, 0.062, 0.095, '#68b04a', 8, 4);
  }
  p.solar(-0.12, -0.38, 0.12, -0.16, Y + 0.02, 3);
  for (const u of [0.2, 0.3]) p.box(u, -0.09, u + 0.07, 0.05, Y + 0.018, 0.024, wh, '#8fc4d4');
  // pool from shade to sun
  p.water(-0.1, 0.17, 0.14, 0.43, '#f4ecd8', '#3fa8c8');
  for (const v of [0.3, 0.37]) p.box(0.19, v, 0.27, v + 0.03, 0, 0.012, wh, '#e0b23a');
  p.parasol(0.32, 0.34, '#c8573a');
  p.trees([[-0.4, 0.36, 0.5], [0.43, 0.42, 0.4], [-0.22, 0.4, 0.42]]);
  p.shrubs(-0.36, 0.29, -0.14, 0.29, 5, '#d85a8a');
});

/** 20. Thin-shell vault villa: three parallel catenary vaults of white concrete at different lengths, with full-height arched glass at the ends. */
const buildVaultVilla = keepColours((lot: Lot): void => {
  const p = pen(lot, 20);
  p.yard('#a8ba6a');
  const wh = '#f7f2e5', tl = ['#d8694a', '#e6b24a', '#4a9a92'];
  const S = 12;
  const shell = (u: number, w: number, v0: number, v1: number, h: number, k: number): void => {
    // catenary section, with a visible shell edge and an overhang at the street end
    const X = (q: number): number => u - w + (2 * w * q) / S, H = (q: number): number => {
      const x = (2 * q) / S - 1;
      return h * (1 - (Math.cosh(1.7 * x) - 1) / (Math.cosh(1.7) - 1));
    };
    const th = 0.016, e = v1 + 0.045;
    for (let q = 0; q < S; q++) {
      const a = X(q), b = X(q + 1), ya = H(q), yb = H(q + 1);
      p.quad([a, ya + th, e], [b, yb + th, e], [b, yb + th, v0], [a, ya + th, v0], shade(rgb(wh), q % 2 ? 0.97 : 1));
      p.quad([a, ya, e], [b, yb, e], [b, yb + th, e], [a, ya + th, e], tl[k]);
      p.quad([b, yb, v0], [a, ya, v0], [a, ya + th, v0], [b, yb + th, v0], tl[k]);
      p.quad([b, yb, e], [a, ya, e], [a, ya, v1], [b, yb, v1], tl[k]);
      for (const [z, d] of [[v1, 1], [v0 + 0.02, -1]] as const) {
        const col = d > 0 ? '#5f8498' : '#e4dac4';
        if (d > 0) p.quad([a, 0, z], [b, 0, z], [b, yb, z], [a, ya, z], col);
        else p.quad([b, 0, z], [a, 0, z], [a, ya, z], [b, yb, z], col);
      }
    }
    const n = 4;
    for (let i = 0; i < n; i++) {
      const a = u - w * 0.72 + (w * 1.44 * i) / n, b = a + (w * 1.44) / n, m = (a + b) / 2;
      p.pane(0, v1, m, (b - a) * 0.9, 0.014, 0.085, wh);
      if (i === 1 || i === 2) p.pane(0, v1, m, (b - a) * 0.9, 0.118, h - 0.175, wh);
    }
    p.lantern(u + w * 0.8, v1 + 0.02, 0.03);
  };
  shell(-0.29, 0.155, -0.42, 0.02, 0.26, 0);
  shell(0.03, 0.155, -0.3, 0.14, 0.32, 1);
  shell(0.32, 0.125, -0.42, -0.02, 0.23, 2);
  p.box(-0.14, -0.44, 0.2, -0.32, 0, 0.13, '#d8c8a4', '#8fbf5e');
  // skylight discs along the crowns
  for (const [u, h, a] of [[-0.29, 0.276, -0.3], [0.03, 0.336, -0.2], [0.32, 0.246, -0.32]] as const) for (let i = 0; i < 3; i++) p.cyl(u, a + i * 0.11, h - 0.01, 0.022, 0.024, wh, 0.022, '#8fc4d4', 10);
  // terrace, long pool, cactus garden
  p.pave(-0.45, 0.07, 0.45, 0.24, '#e8d8b4');
  p.water(-0.42, 0.28, 0.06, 0.38, '#f6eeda', '#35a6c4');
  p.pave(0.1, 0.24, 0.2, 0.475, '#e8d8b4', 2);
  p.parasol(-0.32, 0.17, tl[0]);
  p.parasol(0.33, 0.12, tl[2]);
  for (const [u, v, s] of [[0.28, 0.32, 1], [0.38, 0.4, 0.8], [0.42, 0.28, 1.2], [-0.3, 0.44, 0.8]] as const) {
    p.cyl(u, v, 0, 0.016 * s, 0.1 * s, '#4f8f5a', 0.014 * s, undefined, 7);
    p.cyl(u + 0.026 * s, v, 0.04 * s, 0.009 * s, 0.045 * s, '#5aa066', 0.008 * s, undefined, 6);
  }
  palmTree(p, -0.42, 0.44, 0.3);
  palmTree(p, 0.41, 0.12, 0.28);
  p.car(0.15, 0.4, false, 1);
});

// ============================================================================
// APARTMENTS: shared bits
// ============================================================================
/** Storey heights stay close to real size on bigger lots; the storey count grows instead. */
const TA = [1, 1.18, 1.28] as const;
const rect = (u0: number, v0: number, u1: number, v1: number): Pt2[] => [[u1, v1], [u1, v0], [u0, v0], [u0, v1]];
/** Plan ring part-way up a tapering wall. */
const between = (a: readonly Pt2[], b: readonly Pt2[], t: number): Pt2[] => a.map(([u, v], i): Pt2 => [u + (b[i][0] - u) * t, v + (b[i][1] - v) * t]);
const shrink = (r: readonly Pt2[], k: number): Pt2[] => {
  const cu = r.reduce((s, q) => s + q[0], 0) / r.length, cv = r.reduce((s, q) => s + q[1], 0) / r.length;
  return r.map(([u, v]): Pt2 => [cu + (u - cu) * k, cv + (v - cv) * k]);
};
/** Heights of the window rows of `n` storeys starting at `y`. */
const levels = (n: number, fh: number, y = 0): number[] => Array.from({ length: n }, (_, k) => y + k * fh + fh * 0.32);
/** Window rows on an end wall in the same glass as the front, so the end does not outshine the street side at night. */
function endPanes(p: Pen, side: Side, edge: number, a: number, b: number, ys: readonly number[], n: number, wf: number, h: number, tr: Col): void {
  row(a, b, n, (_i, x0, x1) => ys.forEach((y) => p.pane(side, edge, (x0 + x1) / 2, (x1 - x0) * wf, y, h, tr)));
}
/** Roof clutter for flat roofs: stair head, vents and a couple of units. */
function plant(p: Pen, u: number, v: number, y: number, col: Col): void {
  p.box(u - 0.05, v - 0.035, u + 0.05, v + 0.035, y, 0.06, col, '#b8b2a6');
  detail(p.f, () => {
    p.box(u + 0.07, v - 0.025, u + 0.105, v + 0.02, y, 0.026, '#a9afb2');
    p.box(u - 0.1, v - 0.02, u - 0.07, v + 0.015, y, 0.032, '#9aa2a6');
  });
}

// ============================================================================
// APARTMENTS, AGE I (7)
// ============================================================================

/** 21. Tower houses of Old Sana'a (Yemen): brown brick towers with white gypsum friezes at every floor, and arched coloured-glass fanlights in the upper rooms. */
const buildSanaa = keepColours((lot: Lot): void => {
  const p = pen(lot, 21, TA);
  p.yard('#c2a27c');
  const br = ['#a8683f', '#96583a', '#b5764a', '#9e6040'], wh = '#f8f1e0', fh = 0.105, gl = ['#d8583a', '#e8b83a', '#3f8aa0', '#5a9a5a'];
  const T: [number, number, number, number, number][] = [[-0.42, -0.42, -0.1, -0.1, p.by(6, 8, 10)], [-0.04, -0.42, 0.24, -0.16, p.by(5, 7, 8)], [0.16, -0.1, 0.42, 0.16, p.by(5, 6, 8)], [-0.4, -0.02, -0.14, 0.24, p.by(4, 5, 6)], [-0.06, 0.02, 0.12, 0.26, p.by(3, 4, 5)]];
  T.forEach(([a, b, c, d, fl], q) => {
    const H = fl * fh, k = br[q % 4], n = Math.max(2, Math.round((c - a) * p.by(11, 13, 17)));
    // two storeys of dark stone, brick only above
    p.box(a - 0.006, b - 0.006, c + 0.006, d + 0.006, 0, 0.2, '#a59684', '#b8a88e');
    detail(p.f, () => {
      for (const s of [0, 1] as const) for (let j = 1; j < 6; j++) p.panel(s, (s ? c : d) + 0.006, (s ? b : a), (s ? d : c), j * 0.033, j * 0.033 + 0.0025, '#857767', 0.002);
    });
    p.box(a, b, c, d, 0.2, H - 0.2, k, '#cbb694');
    // mafraj: the top sitting room with wide windows and coloured fanlights
    const ma = c - Math.min(0.17, (c - a) * 0.7), mb = b + 0.018, mc = c - 0.018, md = b + Math.min(0.16, (d - b) * 0.62);
    p.box(ma, mb, mc, md, H, 0.092, k, '#cbb694');
    p.box(ma - 0.005, mb - 0.005, mc + 0.005, md + 0.005, H + 0.092, 0.01, wh, '#d8c8a8');
    for (const s of [0, 1] as const) {
      const x0 = s ? mb : ma, x1 = s ? md : mc, e = s ? mc : md;
      row(x0 + 0.008, x1 - 0.008, 2, (j, g0, g1) => {
        p.pane(s, e, (g0 + g1) / 2, (g1 - g0) * 0.74, H + 0.022, 0.034, wh);
        p.arch(s, e, (g0 + g1) / 2, (g1 - g0) * 0.7, H + 0.06, 0.025, gl[(q + j) % 4], true, 0.007);
      });
    }
    p.rim(a, b, c, d, H, 0.026, wh, 0.01);
    for (const [cu, cv] of [[a + 0.01, d - 0.01], [c - 0.01, d - 0.01], [c - 0.01, b + 0.01]] as const) p.box(cu - 0.014, cv - 0.014, cu + 0.014, cv + 0.014, H, 0.05, wh);
    for (const s of [0, 1] as const) {
      const x0 = s ? b : a, x1 = s ? d : c, e = s ? c : d, w = (x1 - x0) / n;
      for (let i = 1; i < fl; i++) {
        const y = i * fh;
        if (i < 2) {
          for (let j = 0; j < n; j++) p.pane(s, e + 0.006, x0 + w * (j + 0.5), w * 0.26, y + 0.036, 0.034, '#c8b89c');
          continue;
        }
        p.panel(s, e, x0 + 0.004, x1 - 0.004, y - 0.004, y + 0.004, wh, 0.003);
        detail(p.f, () => {
          const z = Math.round((x1 - x0) * p.by(30, 40, 54));
          for (let j = 0; j < z; j++) p.panel(s, e, x0 + ((x1 - x0) * (j + 0.2)) / z, x0 + ((x1 - x0) * (j + 0.65)) / z, y + 0.006 + (j % 2) * 0.007, y + 0.012 + (j % 2) * 0.007, wh, 0.003);
        });
        for (let j = 0; j < n; j++) {
          const m = x0 + w * (j + 0.5);
          p.pane(s, e, m, w * 0.44, y + 0.026, 0.034, wh);
          p.arch(s, e, m, w * 0.56, y + 0.063, 0.03, wh, false, 0.004);
          p.arch(s, e, m, w * 0.42, y + 0.065, 0.024, gl[(i + j) % 4], true, 0.007);
        }
      }
    }
    p.door(0, d + 0.006, (a + c) / 2, '#5a3a26', 0, 0.045, 0.07);
    p.lantern((a + c) / 2 + 0.05, d + 0.022, 0.075);
  });
  // garden (bustan) with a mud wall, market awnings
  p.pave(0.2, 0.2, 0.45, 0.44, '#7aa04a');
  p.beds(0.22, 0.23, 0.43, 0.42, 5);
  p.box(0.18, 0.44, 0.46, 0.456, 0, 0.05, '#b98a5c', wh);
  p.box(0.18, 0.2, 0.196, 0.44, 0, 0.05, '#b98a5c', wh);
  p.trees([[-0.43, 0.4, 0.42], [0.1, 0.4, 0.4]]);
  for (const [u, c] of [[-0.3, '#c8503a'], [-0.18, '#e8c04a'], [-0.06, '#3f8aa0']] as const) p.parasol(u, 0.36, c);
});

/** 22. Wikala lodgings (Mamluk and Ottoman Cairo): striped stone merchants' inn round a court, storerooms below, rows of turned-wood bay windows for the tenants above. */
const buildWikala = keepColours((lot: Lot): void => {
  const p = pen(lot, 22, TA);
  p.yard('#d3b98c');
  const cr = '#f0dcae', rd = '#c47a4e', wd = '#7a4e30', fl = p.by(4, 5, 6), fh = 0.115, H = fl * fh + 0.01, G = 0.13;
  const R: [number, number, number, number][] = [[-0.43, 0.1, 0.43, 0.32], [-0.43, -0.43, 0.43, -0.23], [-0.43, -0.23, -0.23, 0.1], [0.23, -0.23, 0.43, 0.1]];
  for (const [a, b, c, d] of R) p.box(a, b, c, d, 0, H, cr, '#dcc294');
  for (const [a, b, c, d] of R) p.rim(a, b, c, d, H, 0.03, cr, 0.012);
  // striped courses on the outer faces
  for (let k = 0; k < fl * 4; k++) {
    const y = 0.012 + k * (H / (fl * 4)), h = H / (fl * 8);
    p.panel(0, 0.32, -0.43, 0.43, y, y + h, rd, 0.002);
    p.panel(1, 0.43, -0.43, 0.32, y, y + h, rd, 0.002);
  }
  // ground arches, then projecting lattice bays joined in vertical pairs
  const n = p.by(7, 9, 12);
  row(-0.42, 0.42, n, (i, a, b) => {
    const m = (a + b) / 2, w = b - a;
    if (i === n >> 1) return;
    p.arch(0, 0.32, m, w * 0.6, 0, 0.09, wd, false, 0.006);
    for (let k = 1; k < fl; k++) {
      const y = G + (k - 1) * fh;
      p.box(m - w * 0.34, 0.32, m + w * 0.34, 0.345, y, fh - 0.02, i % 2 ? wd : '#8e5e3a');
      // no lintel: the gate portal stands at the same depth as the bays beside it
      p.pane(0, 0.345, m, w * 0.5, y + 0.03, 0.046, '#a87448', undefined, undefined, true);
    }
    p.box(m - w * 0.38, 0.32, m + w * 0.38, 0.356, G + (fl - 1) * fh - 0.014, 0.012, '#5a3a26');
  });
  row(-0.42, 0.3, p.by(6, 8, 10), (i, a, b) => {
    const m = (a + b) / 2, w = b - a;
    p.arch(1, 0.43, m, w * 0.56, 0, 0.09, wd, false, 0.006);
    for (let k = 1; k < fl; k++) if ((i + k) % 2) p.pane(1, 0.43, m, w * 0.5, G + (k - 1) * fh + 0.026, 0.05, wd);
      else {
        p.box(0.43, m - w * 0.32, 0.452, m + w * 0.32, G + (k - 1) * fh, fh - 0.03, wd);
        p.pane(1, 0.452, m, w * 0.46, G + (k - 1) * fh + 0.026, 0.044, '#a87448');
      }
  });
  // tall recessed portal
  p.box(-0.075, 0.312, 0.075, 0.35, 0, H * 0.84, cr);
  p.arch(0, 0.35, 0, 0.11, 0, H * 0.74, rd, false, 0.003);
  p.arch(0, 0.35, 0, 0.076, 0, H * 0.62, '#e8cf9a', false, 0.006);
  p.panel(0, 0.35, -0.032, 0.032, 0, 0.12, '#4f3222', 0.01);
  p.pane(0, 0.35, 0, 0.04, 0.19, 0.06, wd, 0.01);
  p.lantern(-0.058, 0.365, 0.12);
  p.lantern(0.058, 0.365, 0.12);
  // court: arcades and a basin; roof: wind catchers and washing
  for (let k = 0; k < fl; k++) p.arches(0, -0.23, -0.22, 0.22, 6, k * fh + 0.01, 0.086, k ? GL : '#5a3a26', 0.7, k > 0);
  for (let k = 0; k < fl; k++) p.arches(1, -0.23, -0.21, 0.09, 4, k * fh + 0.01, 0.086, k ? GL : '#5a3a26', 0.7, k > 0);
  p.cyl(0, -0.07, 0, 0.05, 0.03, '#e8dcc0', 0.05, '#4a9ab0', 8);
  for (const [u, v] of [[-0.34, -0.33], [0.34, -0.33], [-0.3, 0.2]] as const) p.sheet(u - 0.035, v - 0.05, u + 0.035, v + 0.05, H, [0.03, 0.03, 0.1, 0.1], wd, cr, 0.006);
  p.laundry(-0.05, 0.2, 0.21, H);
  p.pave(-0.47, 0.37, 0.47, 0.475, '#b99a6c');
  p.parasol(-0.28, 0.42, '#c8503a');
  p.parasol(0.2, 0.42, '#3f8a8a');
  p.parasol(0.34, 0.42, '#e0b23a');
});

/** 23. Harbour stair flats (Procida, Bay of Naples): cube-like pastel dwellings piled up the slope, big arched loggias, outside stairs and fishing boats on the quay. */
const buildProcida = keepColours((lot: Lot): void => {
  const p = pen(lot, 23, TA);
  p.yard('#c9b697');
  const cs = ['#f2c2b0', '#f5dc8e', '#a8cfe0', '#f3ead6', '#efa98a', '#c2dcae', '#f0c878'], fh = 0.105, n = p.by(5, 7, 9);
  // three terraces of houses, tallest at the back
  const tiers: [number, number, number, number][] = [[-0.45, -0.24, p.by(4, 6, 7), 0], [-0.24, -0.02, p.by(3, 4, 5), 2], [-0.02, 0.18, p.by(2, 3, 3), 4]];
  tiers.forEach(([v0, v1, fl0, sh], t) => {
    row(-0.46 + (t % 2) * 0.03, 0.44 + (t % 2) * 0.02, n - (t === 1 ? 1 : 0), (i, a, b) => {
      const m = (a + b) / 2, w = b - a, fl = Math.max(1, fl0 + [0, 1, 0, -1, 1, 0, 1, -1, 0][(i + t * 2) % 9]), H = fl * fh + 0.008 + ((i * 3 + t) % 4) * 0.008, c = cs[(i * 2 + sh + (i >> 2)) % 7], e = v1 + 0.004 + ((i + t) % 3) * 0.012;
      p.box(a, v0, b, e, 0, H, c, '#e8dfca');
      p.rim(a, v0, b, e, H, 0.018, '#fbf5e6', 0.017);
      for (let k = 0; k < fl; k++) {
        const y = k * fh;
        if (y + 0.1 < (t === 2 ? 0 : t === 1 ? p.by(1, 2, 2) * fh : p.by(2, 3, 4) * fh)) continue;
        if ((i + k + t) % 2 === 0) {
          p.arch(0, e, m, w * 0.66, y + 0.012, 0.082, '#fbf5e6', false, 0.003);
          p.arch(0, e, m, w * 0.54, y + 0.012, 0.074, '#5a7488', true, 0.007);
          if (k) p.balcony(0, a + w * 0.12, b - w * 0.12, e, y + 0.004, 0.031, '#fbf5e6', '#6a7a80');
        } else for (const s of [-0.22, 0.22]) p.pane(0, e, m + s * w, w * 0.2, y + 0.032, 0.044, ['#3f7a5a', '#33608a'][i % 2]);
      }
      if ((i + t) % 3 === 0) {
        p.vault(a + 0.012, v0 + 0.02, b - 0.012, v0 + 0.13, H, 0.05, '#fbf5e6', c, 'v', 7);
      }
      if (t === 2 && i % 2 === 0) p.door(0, e, m - w * 0.3, '#3f7a5a');
      if (t === 2) p.lantern(b - 0.012, e + 0.014, 0.075);
      if (b > 0.4) p.win(a, v0, b, e, [1], levels(fl, fh), { tr: '#fbf5e6', dens: p.by(7, 8, 11), h: 0.044, wf: 0.34 });
    });
  });
  // outside stairs climbing from the quay
  for (const [s0, c] of [[-0.3, '#f3ead6'], [0.12, '#f2c2b0']] as const) for (let k = 0; k < 6; k++) p.box(s0 + k * 0.022, 0.206, s0 + 0.15, 0.246, k * 0.017, 0.017, c, '#e8dfca');
  p.pave(-0.47, 0.25, 0.47, 0.35, '#ddcfae');
  p.water(-0.477, 0.36, 0.477, 0.477, null, '#2f8aa8');
  p.box(-0.47, 0.35, 0.47, 0.36, 0, 0.02, '#a89c84');
  [[-0.34, '#d8503a'], [-0.12, '#3f7fb0'], [0.12, '#f0ece0'], [0.34, '#e0a83a']].forEach(([u, c], i) => {
    const x = u as number, q = 0.395 + (i % 2) * 0.03;
    p.prism([[x + 0.06, q + 0.018], [x + 0.06, q - 0.018], [x - 0.06, q - 0.018], [x - 0.085, q], [x - 0.06, q + 0.018]], 0.006, 0.03, c as string, '#8a6440');
    p.box(x + 0.012, q - 0.012, x + 0.045, q + 0.012, 0.03, 0.024, '#fbf5e6');
  });
  p.parasol(-0.05, 0.3, '#d8503a');
  p.parasol(0.32, 0.3, '#3f7fb0');
  detail(p.f, () => {
    for (let i = 0; i < 5; i++) p.cyl(-0.42 + i * 0.03, 0.31, 0.003, 0.014, 0.014, i % 2 ? '#d98a3a' : '#5a8a7a', 0.012, undefined, 6);
  });
});

/** 24. Square tulou (Hakka, Fujian): one huge rammed-earth square four storeys high, tiny outer windows high up, deep stepped tile roofs and timber galleries inside. */
const buildSquareTulou = keepColours((lot: Lot): void => {
  const p = pen(lot, 24, TA);
  p.yard('#86a85a');
  const er = '#d9a868', tl = '#565e63', wd = '#8a5a38', fl = p.by(4, 5, 6), fh = 0.1, H = fl * fh, o = 0.4, i0 = 0.22, cv = -0.05;
  p.box(-o - 0.012, cv - o - 0.012, o + 0.012, cv + o + 0.012, 0, 0.05, '#a39a88');
  const sideBox = (a: number, b: number, c: number, d: number, h: number): number => p.box(a, b, c, d, 0, h, er);
  sideBox(-o, cv + i0, o, cv + o, H);
  sideBox(-o, cv - o, o, cv - i0, H + 0.05);
  sideBox(-o, cv - i0, -i0, cv + i0, H);
  sideBox(i0, cv - i0, o, cv + i0, H);
  // roofs: the side ranges run on into the front and back slopes and die there, leaving clean valleys
  const R = { wall: er, trim: '#7a8286', ov: 0.02 } as const, in0 = 0.086;
  p.roof(-o + 0.028, cv - i0 - in0, -i0, cv + i0 + in0, H, 0.096, tl, { ...R, ridgeU: false });
  p.roof(i0, cv - i0 - in0, o - 0.028, cv + i0 + in0, H, 0.096, tl, { ...R, ridgeU: false });
  for (const s of [1, 3] as const) p.lean(s, cv - i0 + 0.014, cv + i0 - 0.014, s === 1 ? o - 0.026 : -o + 0.026, 0.048, H + 0.01, H - 0.01, tl);
  p.roof(-o, cv + i0, o, cv + o, H + 0.012, 0.115, tl, { ...R, ridgeU: true });
  p.roof(-o, cv - o, o, cv - i0, H + 0.05, 0.13, tl, { ...R, ridgeU: true });
  // small windows only on the top storeys
  const n = p.by(7, 9, 13);
  for (const s of [0, 1] as const) {
    const e = s ? o : cv + o, a = s ? cv - o : -o;
    for (let k = 2; k < fl; k++) for (let i = 0; i < n; i++) p.pane(s, e, a + ((i + 0.5) * 2 * o) / n, (o / n) * (k === fl - 1 ? 0.66 : 0.42), k * fh + 0.03, k === fl - 1 ? 0.036 : 0.028, '#efd9ac');
    detail(p.f, () => {
      for (let k = 1; k < fl; k++) p.panel(s, e, a + 0.004, a + 2 * o - 0.004, k * fh, k * fh + 0.0025, '#b98a50', 0.002);
    });
  }
  // inner timber galleries
  for (const [s, e, a, b] of [[0, cv - i0, -i0, i0], [1, -i0, cv - i0, cv + i0]] as const) {
    for (let k = 1; k < fl; k++) {
      if (s === 0) p.box(a, e, b, e + 0.03, k * fh, 0.012, wd);
      else p.box(e, a + 0.03, e + 0.03, b, k * fh, 0.012, wd);
      row(a + 0.02, b - 0.01, p.by(5, 7, 9), (_i, x0, x1) => p.pane(s, e, (x0 + x1) / 2, (x1 - x0) * 0.6, k * fh + 0.028, 0.044, wd));
    }
    row(a + 0.02, b - 0.01, p.by(3, 4, 5), (_i, x0, x1) => p.door(s, e, (x0 + x1) / 2, wd));
  }
  p.pave(-i0, cv - i0, i0, cv + i0, '#b8ad98');
  p.cyl(0.08, cv + 0.02, 0, 0.03, 0.03, '#8f8778', 0.03, '#4a8a9a', 8);
  p.box(-0.1, cv - 0.06, 0.02, cv + 0.05, 0.002, 0.08, '#e4d2aa');
  p.roof(-0.1, cv - 0.06, 0.02, cv + 0.05, 0.082, 0.05, tl, { ridgeU: true, wall: '#e4d2aa', trim: '#7a8286', ov: 0.018 });
  // one stone-framed gate
  p.panel(0, cv + o + 0.012, -0.075, 0.075, 0, 0.17, '#cfc6b2', 0.004);
  p.arch(0, cv + o + 0.012, 0, 0.09, 0, 0.14, '#5f3a2a', false, 0.009);
  p.lantern(-0.062, cv + o + 0.03, 0.12);
  p.lantern(0.062, cv + o + 0.03, 0.12);
  // drying ground, pond, tea rows
  p.pave(-0.3, 0.37, 0.12, 0.44, '#c9bb9a');
  p.water(0.2, 0.39, 0.45, 0.46, '#b5a98f', '#5a9a8a');
  detail(p.f, () => {
    for (let i = 0; i < 4; i++) p.cyl(-0.24 + i * 0.09, 0.405, 0.004, 0.026, 0.006, i % 2 ? '#e0a83a' : '#c8503a', 0.026, undefined, 9);
  });
  p.trees([[-0.43, 0.41, 0.45]]);
});

/** 25. Amazigh kasbah of stacked towers (Atlas valleys, southern Morocco): battered earth towers crowded round a small court, pierced brick relief along the tops, stepped corner horns. */
const buildKasbah = keepColours((lot: Lot): void => {
  const p = pen(lot, 25, TA);
  p.yard('#d2a878');
  const c = ['#c9804e', '#bd7244', '#d6925c', '#c47a4a'], lt = '#efc48c', fh = 0.105;
  const tower = (u0: number, v0: number, u1: number, v1: number, fl: number, q: number, tall: boolean): void => {
    const B = rect(u0, v0, u1, v1), T = shrink(B, tall ? 0.84 : 0.95), H = fl * fh + 0.02, k = c[q % 4];
    p.prism(B, 0, H, k, '#b98a5c', T);
    for (let i = 1; i < fl; i++) {
      const y = i * fh + 0.03, Q = between(B, T, (y - 0.008) / H), up = i >= fl - (tall ? 3 : 2);
      if (i === fl - 1 && tall) continue;
      // blind walls low down with a few slits; small deep windows only on the upper floors
      for (const s of [0, 1] as const) {
        const e = s ? Q[0][0] : Q[0][1], x0 = s ? Q[1][1] : Q[2][0], x1 = s ? Q[0][1] : Q[0][0], n = Math.max(1, Math.round((x1 - x0) * p.by(6, 7, 9)));
        row(x0, x1, n, (j, a0, a1) => {
          const m = (a0 + a1) / 2;
          if (up) p.pane(s, e, m, 0.024, y, 0.034, lt, 0.009, rgb('#5f4436'));
          else if ((i + j + s) % 2 === 0) p.panel(s, e, m - 0.006, m + 0.006, y + 0.004, y + 0.034, '#5a3a28', 0.011);
        });
      }
    }
    // relief band near the top: raised diamonds and slots
    const y0 = H - (tall ? 0.085 : 0.04), a = between(B, T, y0 / H);
    detail(p.f, () => {
      for (const s of [0, 1] as const) {
        const e = s ? a[0][0] : a[0][1], x0 = s ? a[1][1] : a[2][0], x1 = s ? a[0][1] : a[0][0], n = Math.max(4, Math.round((x1 - x0) * p.by(26, 32, 40)));
        for (let j = 0; j < n; j++) for (let r = 0; r < (tall ? 3 : 1); r++) p.panel(s, e, x0 + ((x1 - x0) * (j + 0.18 + (r % 2) * 0.2)) / n, x0 + ((x1 - x0) * (j + 0.6 + (r % 2) * 0.2)) / n, y0 + r * 0.022, y0 + r * 0.022 + 0.014, r === 1 ? lt : '#8a5432', 0.012);
      }
    });
    // stepped horns on the corners
    for (const [cu, cv] of T) {
      const su = Math.sign((u0 + u1) / 2 - cu), sv = Math.sign((v0 + v1) / 2 - cv);
      const h = (w: number, hh: number): void => {
        const a0 = cu, a1 = cu + su * w, b0 = cv, b1 = cv + sv * w;
        p.box(Math.min(a0, a1), Math.min(b0, b1), Math.max(a0, a1), Math.max(b0, b1), H, hh, k, lt);
      };
      h(0.042, 0.022);
      h(0.026, 0.05);
    }
  };
  tower(-0.44, -0.44, -0.2, -0.2, p.by(6, 7, 9), 0, true);
  tower(0.2, -0.44, 0.44, -0.2, p.by(5, 6, 8), 1, true);
  tower(0.2, 0.0, 0.44, 0.24, p.by(5, 6, 7), 2, true);
  tower(-0.44, 0.02, -0.22, 0.24, p.by(4, 5, 6), 3, true);
  tower(-0.2, -0.42, 0.2, -0.22, p.by(4, 5, 6), 2, false);
  tower(-0.42, -0.2, -0.24, 0.02, p.by(3, 4, 5), 1, false);
  tower(0.24, -0.2, 0.42, 0.0, p.by(3, 4, 5), 3, false);
  tower(-0.22, 0.06, 0.2, 0.22, p.by(2, 3, 3), 0, false);
  p.box(-0.075, 0.2, 0.075, 0.25, 0, 0.2, c[2], lt);
  p.arch(0, 0.25, 0, 0.1, 0, 0.15, lt, false, 0.003);
  p.arch(0, 0.25, 0, 0.076, 0, 0.13, '#4f3222', false, 0.007);
  p.lantern(-0.058, 0.265, 0.11);
  p.lantern(0.058, 0.265, 0.11);
  p.pave(-0.2, -0.2, 0.2, 0.05, '#b98a5a');
  p.tree(0, -0.08, 0.4);
  // palm garden and channel
  p.pave(-0.05, 0.26, 0.05, 0.475, '#e0bd8c');
  p.beds(-0.44, 0.3, -0.12, 0.44, 4);
  p.pave(0.12, 0.31, 0.45, 0.45, '#8aa84e');
  p.water(0.12, 0.36, 0.45, 0.385, '#c9a878', '#4a9aa8');
  palmTree(p, 0.2, 0.42, 0.34);
  palmTree(p, 0.38, 0.32, 0.4);
  palmTree(p, -0.42, 0.36, 0.32);
});

/** 26. Great timbered lodging house (Lower Saxon guild-hall type): six jettied half-timbered storeys, each stepping out over the last, under a towering gable of attic floors. */
const buildGuildLodging = keepColours((lot: Lot): void => {
  const p = pen(lot, 26, TA);
  p.yard('#a89a84');
  const pl = '#f2e2bd', ok = '#5f3a28', rf = '#a5482f', st = '#b3a48a', fl = p.by(4, 5, 6), fh = 0.112;
  const bands = ['#b8483a', '#3f6f5a', '#d9a23a', '#3f5f8a'];
  let u0 = -0.29, u1 = 0.29, v0 = -0.4, v1 = 0.1, y = 0;
  for (let k = 0; k < fl; k++) {
    const h = fh - 0.014;
    p.box(u0, v0, u1, v1, y, h, k ? pl : st);
    if (k) {
      framing(p, 0, v1, u0, u1, y, y + h, p.by(8, 10, 14), ok);
      framing(p, 1, u1, v0, v1, y, y + h, p.by(8, 10, 13), ok);
      p.panel(0, v1, u0 + 0.004, u1 - 0.004, y + 0.006, y + 0.026, bands[k % 4], 0.004);
      p.panel(1, u1, v0 + 0.004, v1 - 0.004, y + 0.006, y + 0.026, bands[k % 4], 0.004);
    }
    const n = p.by(6, 8, 11);
    row(u0 + 0.01, u1 - 0.01, n, (i, a, b) => {
      if (k || Math.abs((a + b) / 2) > 0.06) p.pane(0, v1, (a + b) / 2, (b - a) * (k ? 0.62 : 0.5), y + 0.034, 0.05, k ? '#fbf3dc' : ok, 0.009);
      else if (i === n >> 1) p.arch(0, v1, 0, 0.1, 0, 0.09, ok);
    });
    row(v0 + 0.01, v1 - 0.01, p.by(5, 7, 10), (_i, a, b) => p.pane(1, u1, (a + b) / 2, (b - a) * 0.56, y + 0.034, 0.05, k ? '#fbf3dc' : ok, 0.009));
    y += h;
    if (k < fl - 1) {
      u0 -= 0.018;
      u1 += 0.018;
      v1 += 0.02;
      v0 -= 0.006;
      p.box(u0, v0, u1, v1, y, 0.014, ok);
      y += 0.014;
    }
  }
  const rh = 0.42;
  p.roof(u0, v0, u1, v1, y, rh, rf, { ridgeU: false, wall: pl, trim: ok, ov: 0.016 });
  // attic floors in the gable
  for (let k = 0; k < 3; k++) {
    const t = (k * 0.105 + 0.02) / rh, hw = ((u1 - u0) / 2) * (1 - t) - 0.05, m = Math.max(1, Math.round(hw * p.by(12, 14, 18)));
    if (hw < 0.03) continue;
    p.panel(0, v1, -hw - 0.03, hw + 0.03, y + k * 0.105 + 0.008, y + k * 0.105 + 0.022, bands[(k + 1) % 4], 0.004);
    row(-hw, hw, m, (_i, a, b) => p.pane(0, v1, (a + b) / 2, Math.min(0.07, (b - a) * 0.6), y + k * 0.105 + 0.036, 0.044, ok, 0.007));
  }
  // rows of roof hatches on the long slope
  for (let r = 0; r < 2; r++) row(v0 + 0.05, v1 - 0.04, 4 - r, (_i, a, b) => {
    const m = (a + b) / 2, e = u1 * (1 - (r * 0.12 + 0.03) / rh) + 0.006, yy = y + r * 0.12 + 0.05;
    p.box(e - 0.09, m - 0.025, e, m + 0.025, yy - 0.02, 0.055, pl);
    p.lean(1, m - 0.032, m + 0.032, e - 0.075, 0.09, yy + 0.07, yy + 0.034, '#c8674a');
    p.pane(1, e, m, 0.03, yy - 0.004, 0.032, ok);
  });
  p.stack(-0.1, -0.22, y + 0.24, 0.24, '#a4553c', 0.05);
  p.lantern(-0.075, 0.12, 0.09);
  p.lantern(0.075, 0.12, 0.09);
  // market square
  p.pave(-0.47, 0.24, 0.47, 0.475, '#c4b69c');
  for (const [u, k] of [[-0.34, 0], [-0.16, 1], [0.16, 2], [0.34, 3]] as const) {
    p.posts(u - 0.05, 0.36, u + 0.05, 0.36, 2, 0.003, 0.07, ok, 0.008);
    p.posts(u - 0.05, 0.42, u + 0.05, 0.42, 2, 0.003, 0.055, ok, 0.008);
    p.box(u - 0.05, 0.375, u + 0.05, 0.41, 0.003, 0.03, '#b88a58', bands[(k + 2) % 4]);
    p.lean(0, u - 0.06, u + 0.06, 0.35, 0.085, 0.09, 0.066, bands[k]);
  }
  p.cyl(0, 0.36, 0.003, 0.045, 0.03, '#a59a84', 0.045, '#4a9ab0', 8);
  p.trees([[-0.42, -0.4, 0.45], [0.43, 0.2, 0.4]]);
});

/** 27. Homes in the town wall: a stone curtain wall with two round towers, dwellings built against and on top of it, and the gate still in use. */
const buildTownWall = keepColours((lot: Lot): void => {
  const p = pen(lot, 27, TA);
  p.yard('#8aaa56');
  const st = '#b5a88f', dk = '#978b75', H = p.by(3, 4, 4) * 0.1, v0 = -0.16, v1 = 0.06, cs = ['#f0d9a0', '#e5a884', '#f3ead4', '#c9d3b0', '#e8c078'], rf = ['#a94f38', '#8a4a38', '#b8603f'];
  p.box(-0.46, v0, 0.46, v1, 0, H, st, '#a39880');
  // corbelled wall-walk and battlements
  p.box(-0.462, v1, 0.462, v1 + 0.022, H - 0.03, 0.036, dk, '#a39880');
  const m = p.by(14, 20, 26);
  for (let i = 0; i < m; i++) {
    const u = -0.45 + (0.9 * (i + 0.5)) / m;
    if (Math.abs(u) > 0.11) p.box(u - 0.2 / m, v1 + 0.008, u + 0.2 / m, v1 + 0.02, H + 0.006, 0.03, st);
  }
  // homes on top of the wall
  const n = p.by(5, 7, 9);
  row(-0.31, 0.31, n, (i, a, b) => {
    const c = cs[i % 5], fl = 1 + ((i * 2 + 1) % 3), h = fl * 0.1 + 0.02, w = b - a, q = (a + b) / 2;
    p.box(a, v0 - 0.12, b, v1 - 0.045, H, h, c);
    for (let k = 0; k < fl; k++) p.pane(0, v1 - 0.045, q, w * 0.5, H + k * 0.1 + 0.036, 0.046, '#6a4a34');
    p.roof(a, v0 - 0.12, b, v1 - 0.045, H + h, 0.1, rf[i % 3], { ridgeU: i % 2 === 0, wall: c, trim: '#6a4a34', ov: 0.01 + (i % 2) * 0.004 });
    if (i % 2) p.stack(a + 0.03, v0 - 0.05, H + h + 0.06, 0.11, '#a4553c', 0.036);
    if (i === n - 1) p.win(a, v0 - 0.12, b, v1 - 0.045, [1], levels(fl, 0.1, H), { tr: '#6a4a34', dens: 7, h: 0.044, wf: 0.4 });
  });
  p.box(-0.31, v0 - 0.12, 0.31, v0, 0, H, dk);
  // windows knocked through the wall
  row(-0.32, 0.32, p.by(6, 9, 12), (i, a, b) => {
    const q = (a + b) / 2;
    if (Math.abs(q) < 0.12) return;
    for (let k = 1; k < H / 0.1; k++) if ((i + k) % 3) p.pane(0, v1, q, 0.032, k * 0.1 + 0.02, 0.042, '#e8dcc0');
  });
  // lean-to cottages against the foot
  row(-0.31, -0.12, 2, (i, a, b) => {
    p.box(a, v1, b, v1 + 0.12, 0, 0.1, cs[(i + 1) % 5]);
    p.lean(0, a + 0.001, b - 0.001, v1 + 0.02, 0.115, 0.17, 0.1, rf[i]);
    p.door(0, v1 + 0.12, a + 0.03, ['#3f6f5a', '#8a3a34'][i]);
    p.pane(0, v1 + 0.12, b - 0.035, 0.036, 0.036, 0.04, '#6a4a34');
  });
  row(0.13, 0.32, 2, (i, a, b) => {
    p.box(a, v1, b, v1 + 0.12, 0, 0.1, cs[(i + 3) % 5]);
    p.lean(0, a + 0.001, b - 0.001, v1 + 0.02, 0.115, 0.17, 0.1, rf[i + 1]);
    p.door(0, v1 + 0.12, a + 0.03, ['#33507a', '#c08a3a'][i]);
    p.pane(0, v1 + 0.12, b - 0.035, 0.036, 0.036, 0.04, '#6a4a34');
  });
  // gate
  p.box(-0.1, v1 - 0.005, 0.1, v1 + 0.05, 0, H + 0.03, st, '#a39880');
  p.arch(0, v1 + 0.05, 0, 0.13, 0, 0.19, '#d8ccb2', false, 0.003);
  p.arch(0, v1 + 0.05, 0, 0.1, 0, 0.17, '#3f3128', false, 0.007);
  for (const u of [-0.05, 0.05]) p.pane(0, v1 + 0.05, u, 0.03, 0.24, 0.045, '#e8dcc0');
  for (const u of [-0.08, -0.03, 0.03, 0.08]) p.box(u - 0.014, v1 + 0.034, u + 0.014, v1 + 0.05, H + 0.03, 0.03, st);
  p.lantern(-0.085, v1 + 0.065, 0.13);
  p.lantern(0.085, v1 + 0.065, 0.13);
  // round towers with cone roofs
  [-0.385, 0.385].forEach((u, i) => {
    const h = H + 0.173 + i * 0.056, T = ngon(14, 0.088, undefined, u, 0.02);
    p.prism(T, 0, h, st, dk);
    for (let y = 0.05; y < h - 0.07; y += 0.1) p.ringPanes(T, y, 0.042, 1, 0.42, (e) => (e + Math.round(y * 10)) % 2 === 0);
    p.cyl(u, 0.02, h - 0.02, 0.092, 0.03, dk, 0.1, undefined, 14);
    p.cyl(u, 0.02, h + 0.01, 0.106, 0.16, rf[i], 0.003, undefined, 14);
  });
  // moat garden
  p.pave(-0.045, v1 + 0.05, 0.045, 0.475, '#cdbd98', 2);
  p.water(-0.47, 0.32, -0.07, 0.4, '#a89c84', '#4a93a0');
  p.water(0.07, 0.32, 0.47, 0.4, '#a89c84', '#4a93a0');
  p.beds(-0.44, 0.21, -0.12, 0.29, 3);
  p.beds(0.12, 0.21, 0.44, 0.29, 3);
  p.trees([[-0.3, 0.44, 0.42], [0.24, 0.44, 0.42], [0.42, 0.44, 0.36], [-0.42, -0.36, 0.6], [0.42, -0.38, 0.6], [0.05, -0.41, 0.45]]);
});

// ============================================================================
// APARTMENTS, AGE II (7)
// ============================================================================

/** 28. Model dwellings (Victorian philanthropic housing): tall striped-brick tenement with open iron galleries running the full width and a tiled stair tower in the middle. */
const buildModelDwellings = keepColours((lot: Lot): void => {
  const p = pen(lot, 28, TA);
  p.yard('#a49a8a');
  const br = '#c9a45e', rd = '#a8472f', ir = '#2f6a5c', wh = '#f3e8cc', fl = p.by(5, 7, 8), fh = 0.105, H = fl * fh + 0.012, v0 = -0.36, v1 = 0.06;
  p.box(-0.42, v0, 0.42, v1, 0, H, br, '#8f887a');
  for (let k = 0; k <= fl; k++) p.box(-0.424, v0 - 0.004, 0.424, v1 + 0.004, k * fh - (k ? 0.002 : 0) + (k === fl ? 0.006 : 0), 0.014, rd, k === fl ? '#a59c8c' : rd);
  for (const s of [1, 3] as const) endPanes(p, s, s === 1 ? 0.42 : -0.42, v0 + 0.006, v1 - 0.006, levels(fl, fh, 0.004), p.by(3, 5, 7), 0.4, 0.054, wh);
  const n = p.by(3, 4, 6);
  for (const s of [-1, 1]) {
    const a = s < 0 ? -0.42 : 0.07, b = s < 0 ? -0.07 : 0.42;
    for (let k = 0; k < fl; k++) {
      const y = k * fh;
      if (k) {
        p.box(a + 0.004, v1 + 0.004, b - 0.004, v1 + 0.07, y + 0.012, 0.009, '#8a9290');
        p.box(a + 0.004, v1 + 0.064, b - 0.004, v1 + 0.07, y + 0.05, 0.006, ir);
        detail(p.f, () => {
          const q = p.by(18, 26, 36);
          for (let i = 0; i < q; i++) p.post(a + 0.01 + ((b - a - 0.02) * i) / (q - 1), v1 + 0.067, y + 0.021, 0.03, ir, 0.003);
        });
      }
      row(a + 0.006, b - 0.006, n, (i, x0, x1) => {
        p.pane(0, v1, x0 + (x1 - x0) * 0.32, (x1 - x0) * 0.36, y + 0.036, 0.05, wh);
        p.door(0, v1, x0 + (x1 - x0) * 0.74, ['#2f6a5c', '#8a3a30', '#33507a'][(i + k) % 3], y + 0.021, 0.034, 0.07);
      });
    }
    p.posts(a + 0.012, v1 + 0.067, b - 0.012, v1 + 0.067, n, 0, fl * fh - 0.03, ir, 0.009);
    p.box(a, v1, b, v1 + 0.078, fl * fh - 0.03, 0.012, ir, '#7f8a8a');
  }
  for (let k = 1; k < fl; k++) for (const u of k % 2 ? [-0.36, -0.13, 0.26] : [-0.25, 0.14, 0.37]) p.lantern(u, v1 + 0.082, k * fh + 0.074);
  // stair tower with open arches
  p.box(-0.07, v1, 0.07, v1 + 0.12, 0, H + 0.08, rd);
  for (let k = 0; k < fl; k++) p.arch(0, v1 + 0.12, 0, 0.08, k * fh + 0.02, 0.074, k ? '#5d7788' : '#3f3128', k > 0);
  p.box(-0.076, v1 - 0.03, 0.076, v1 + 0.126, H + 0.08, 0.014, wh);
  p.roof(-0.07, v1 - 0.03, 0.07, v1 + 0.12, H + 0.094, 0.1, '#5a656e', { ridgeU: false, wall: rd, trim: wh, ov: 0.01 });
  p.lantern(0.056, v1 + 0.135, 0.095);
  for (const u of [-0.34, -0.2, 0.2, 0.34]) p.stack(u, -0.15, H, 0.13, rd, 0.07);
  p.rim(-0.42, v0, 0.42, v1 - 0.03, H + 0.008, 0.026, wh, 0.012);
  // yard: playground, washing, railings
  p.pave(-0.44, 0.2, 0.44, 0.42, '#bdb3a2');
  p.laundry(-0.4, -0.18, 0.27);
  p.laundry(-0.4, -0.18, 0.35);
  p.posts(0.18, 0.3, 0.34, 0.3, 3, 0, 0.09, '#c8503a', 0.009);
  p.box(0.175, 0.296, 0.345, 0.304, 0.09, 0.008, '#c8503a');
  p.fence(-0.46, 0.45, -0.06, 0.45, 0.045, '#3f4a4e', 0.006);
  p.fence(0.06, 0.45, 0.46, 0.45, 0.045, '#3f4a4e', 0.006);
  p.trees([[-0.06, 0.34, 0.45], [0.41, 0.4, 0.42], [0.1, 0.4, 0.35]]);
});

/** 29. Converted cotton mill: long brick mill with huge multi-pane windows, a stair tower carrying the old water tank, saw-tooth weaving sheds and a tall chimney. */
const buildMillLofts = keepColours((lot: Lot): void => {
  const p = pen(lot, 29, TA);
  p.yard('#b0a792');
  const br = '#a94a34', cr = '#e8cf9c', fl = p.by(4, 5, 6), fh = 0.125, H = fl * fh + 0.01, v0 = -0.42, v1 = -0.06, wh = '#eef0ea';
  p.box(-0.44, v0, 0.3, v1, 0, H, br, '#8f8a80');
  const n = p.by(8, 11, 15), m = p.by(4, 5, 7);
  row(-0.43, 0.29, n, (_i, a, b) => {
    const q = (a + b) / 2, w = b - a;
    for (let k = 0; k < fl; k++) p.pane(0, v1, q, w * 0.66, k * fh + 0.028, 0.076, wh);
    p.box(a - 0.006, v1, a + 0.006, v1 + 0.012, 0, H, shade(rgb(br), 0.9));
    detail(p.f, () => {
      for (let k = 0; k < fl; k++) {
        p.panel(0, v1, q - w * 0.33, q + w * 0.33, k * fh + 0.064, k * fh + 0.067, wh, 0.0115);
        p.panel(0, v1, q - 0.002, q + 0.002, k * fh + 0.028, k * fh + 0.104, wh, 0.013);
      }
    });
  });
  row(v0 + 0.01, v1 - 0.01, m, (_i, a, b) => {
    for (let k = 0; k < fl; k++) p.pane(1, 0.3, (a + b) / 2, (b - a) * 0.6, k * fh + 0.028, 0.076, wh);
  });
  p.box(-0.448, v0 - 0.008, 0.308, v1 + 0.02, H, 0.018, cr, '#8f8a80');
  p.box(-0.443, v0 - 0.003, 0.303, v1 + 0.014, H - fh - 0.004, 0.009, cr);
  // glazed penthouses and roof garden
  const R0 = H + 0.018;
  p.rim(-0.448, v0 - 0.008, 0.308, v1 + 0.02, R0, 0.016, cr, 0.014);
  p.box(-0.42, -0.255, 0.24, -0.085, R0 - 0.002, 0.008, '#a8764a', '#c9945e');
  for (const [a, b] of [[-0.41, -0.16], [-0.03, 0.2]] as const) {
    p.box(a, -0.4, b, -0.27, R0, 0.085, '#46545c');
    row(a + 0.008, b - 0.008, p.by(3, 4, 5), (_i, c, d) => p.pane(0, -0.27, (c + d) / 2, (d - c) * 0.84, R0 + 0.014, 0.056, wh));
    p.pane(1, b, -0.335, 0.1, R0 + 0.014, 0.056, wh);
    p.box(a - 0.012, -0.41, b + 0.012, -0.255, R0 + 0.085, 0.012, wh, '#d8cdb2');
    for (const q of [0.3, 0.7]) p.box(a + (b - a) * q - 0.03, -0.365, a + (b - a) * q + 0.03, -0.3, R0 + 0.095, 0.014, wh, '#8fc4d4');
  }
  // planters, trees in tubs and tables on the deck
  for (const [a, b] of [[-0.41, -0.29], [-0.24, -0.12], [-0.07, 0.05], [0.1, 0.22]] as const) {
    p.box(a, -0.125, b, -0.092, R0 + 0.006, 0.026, cr, '#4f8a3a');
    for (const q of [0.25, 0.75]) p.dome(a + (b - a) * q, -0.108, R0 + 0.026, 0.018, 0.034, '#5fa848', 7, 3);
  }
  p.box(-0.13, -0.38, -0.06, -0.28, R0 + 0.006, 0.026, cr, '#4f8a3a');
  p.dome(-0.095, -0.33, R0 + 0.026, 0.036, 0.075, '#4f9a40', 8, 4);
  p.parasol(-0.3, -0.19, '#e0b23a', R0 + 0.006);
  p.parasol(0.08, -0.19, '#d8603f', R0 + 0.006);
  p.lantern(-0.17, -0.19, R0 + 0.03);
  p.lantern(0.2, -0.17, R0 + 0.03);
  // tower with tank
  const tH = H + 0.17;
  p.box(0.27, -0.2, 0.44, -0.02, 0, tH, br);
  for (let k = 0; k < fl; k++) {
    p.arch(0, -0.02, 0.355, 0.07, k * fh + 0.024, 0.08, k ? '#5d7788' : '#3f3128', k > 0);
    p.pane(1, 0.44, -0.11, 0.07, k * fh + 0.03, 0.07, wh);
  }
  p.arch(0, -0.02, 0.355, 0.07, H + 0.04, 0.09, '#5d7788', true);
  p.box(0.262, -0.208, 0.448, -0.012, tH, 0.018, cr);
  p.box(0.276, -0.194, 0.434, -0.026, tH + 0.018, 0.09, '#4f6f7a', '#6f8f98');
  detail(p.f, () => {
    for (let k = 1; k < 5; k++) {
      p.panel(0, -0.026, 0.276 + k * 0.0316 - 0.002, 0.276 + k * 0.0316 + 0.002, tH + 0.02, tH + 0.106, '#a9c0c4', 0.003);
      p.panel(1, 0.434, -0.194 + k * 0.0336 - 0.002, -0.194 + k * 0.0336 + 0.002, tH + 0.02, tH + 0.106, '#a9c0c4', 0.003);
    }
  });
  p.lantern(0.3, 0.0, 0.1);
  // sawtooth sheds: studios
  const s = p.by(4, 5, 7);
  row(-0.44, 0.1, s, (i, a, b) => {
    p.sheet(a, 0.02, b, 0.24, 0, [0.09, 0.17, 0.17, 0.09], '#6f7a80', br, 0.002, 1, 0.01);
    p.pane(0, 0.24, (a + b) / 2, (b - a) * 0.6, 0.024, 0.05, wh);
    if (i === s - 1) row(0.03, 0.23, 3, (_q, c, d) => p.pane(1, b, (c + d) / 2, (d - c) * 0.8, 0.05, 0.09, wh));
  });
  // chimney and mill pond
  p.cyl(0.36, 0.13, 0, 0.042, 0.06, cr, 0.042, undefined, 10);
  p.cyl(0.36, 0.13, 0.06, 0.034, H + 0.22, br, 0.022, undefined, 10);
  p.cyl(0.36, 0.13, H + 0.27, 0.041, 0.026, cr, 0.041, '#3f3a36', 9);
  p.water(-0.44, 0.32, 0.12, 0.44, '#b8a98a', '#4a93a8');
  p.pave(0.16, 0.2, 0.46, 0.46, '#c6baa0');
  p.car(0.24, 0.36, false, 0);
  p.car(0.32, 0.36, false, 2);
  p.trees([[0.42, 0.4, 0.45], [0.42, 0.24, 0.4], [-0.44, 0.28, 0.32], [-0.16, 0.28, 0.32]]);
});

/** 30. Garden-court flats (American 1920s): a deep U of buff and red brick round a planted forecourt, bay windows, stepped limestone parapets and an arched gateway. */
const buildGardenCourt = keepColours((lot: Lot): void => {
  const p = pen(lot, 30, TA);
  p.yard('#7fae52');
  const br = '#b8603f', cr = '#f0dcb0', fl = p.by(4, 5, 6), fh = 0.108, H = fl * fh + 0.02, gn = '#3f6a58';
  p.box(-0.43, -0.43, 0.43, -0.19, 0, H, br, '#a39a8a');
  p.box(-0.43, -0.19, -0.19, 0.32, 0, H, br, '#a39a8a');
  p.box(0.19, -0.19, 0.43, 0.32, 0, H, br, '#a39a8a');
  // limestone base, parapet and gablets
  for (const [a, b, c, d] of [[-0.436, -0.436, 0.436, -0.184], [-0.435, -0.2, -0.185, 0.326], [0.185, -0.2, 0.435, 0.326]] as const) {
    p.box(a, b, c, d, 0, 0.026, cr);
    p.box(a, b, c, d, H - 0.004, 0.012, cr, '#a39a8a');
  }
  const lv = levels(fl, fh, 0.004);
  p.win(0.19, -0.43, 0.43, 0.32, [1], lv, { tr: cr, dens: p.by(8, 10, 14), h: 0.056, wf: 0.44 });
  p.win(-0.43, -0.19, -0.19, 0.32, [1, 3], lv, { tr: cr, dens: p.by(8, 10, 14), h: 0.056, wf: 0.44 });
  p.win(-0.19, -0.43, 0.19, -0.19, [0], lv, { tr: cr, dens: p.by(8, 10, 14), h: 0.056, wf: 0.44 });
  // canted bays on both street ends and at the head of the court
  const bay = (u: number, v: number, w: number): void => {
    const B: Pt2[] = [[u + w, v - 0.004], [u - w, v - 0.004], [u - w * 0.6, v + 0.05], [u + w * 0.6, v + 0.05]];
    const R: Pt2[] = [B[3], B[0], B[1], B[2]];
    p.prism(R, 0, H - 0.05, cr, gn);
    for (let k = 0; k < fl; k++) if (lv[k] + 0.06 < H - 0.05) p.ringPanes(R, lv[k], 0.056, 1.5, 0.7, (e) => e === 1);
  };
  for (const s of [-1, 1]) {
    bay(s * 0.31, 0.32, 0.075);
    p.pane(0, 0.32, s * 0.215, 0.03, lv[1], 0.05, cr);
    p.box(s * 0.31 - 0.07, 0.3, s * 0.31 + 0.07, 0.326, H + 0.008, 0.034, br, cr);
    p.box(s * 0.31 - 0.035, 0.3, s * 0.31 + 0.035, 0.328, H + 0.042, 0.028, br, cr);
  }
  bay(-0.1, -0.19, 0.055);
  bay(0.1, -0.19, 0.055);
  p.box(-0.05, -0.21, 0.05, -0.18, H + 0.008, 0.05, br, cr);
  p.box(-0.04, -0.19, 0.04, -0.12, 0, 0.12, cr);
  p.arch(0, -0.12, 0, 0.05, 0, 0.095, gn);
  p.lantern(-0.05, -0.11, 0.09);
  p.lantern(0.05, -0.11, 0.09);
  plant(p, -0.3, -0.05, H + 0.008, br);
  plant(p, 0.3, -0.05, H + 0.008, br);
  p.cyl(0, -0.34, H + 0.008, 0.045, 0.02, '#6a5038', 0.045, undefined, 9);
  for (const [u, v] of ngon(4, 0.034, undefined, 0, -0.34)) p.post(u, v, H + 0.02, 0.05, '#4a4038', 0.008);
  p.cyl(0, -0.34, H + 0.07, 0.044, 0.075, '#8a5f3e', 0.044, undefined, 10);
  p.cyl(0, -0.34, H + 0.145, 0.05, 0.035, '#5f6a70', 0.003, undefined, 10);
  // court garden and gateway
  p.pave(-0.03, -0.12, 0.03, 0.475, '#dccba4', 2);
  p.pave(-0.15, 0.07, 0.15, 0.13, '#dccba4', 3);
  p.cyl(0, 0.1, 0.006, 0.055, 0.02, cr, 0.055, '#4aa0b8', 12);
  p.cyl(0, 0.1, 0.02, 0.01, 0.045, cr, 0.006, undefined, 6);
  p.trees([[-0.11, 0.0, 0.42], [0.11, 0.0, 0.42], [-0.11, 0.22, 0.42], [0.11, 0.22, 0.42]]);
  for (const s of [-1, 1]) {
    p.box(s < 0 ? -0.19 : 0.05, 0.3, s < 0 ? -0.05 : 0.19, 0.314, 0, 0.06, br, cr);
    p.box(s * 0.05 - 0.014, 0.292, s * 0.05 + 0.014, 0.322, 0, 0.13, cr);
    p.hedge(s < 0 ? -0.45 : 0.06, 0.42, s < 0 ? -0.06 : 0.45, 0.45, 0.035);
  }
  p.box(-0.064, 0.296, 0.064, 0.318, 0.13, 0.026, br, cr);
});

/** 31. X-plan brick flats (interwar): four wings meeting at a stepped central lift tower, every room on a corner, brick chevrons at the top. */
const buildStarFlats = keepColours((lot: Lot): void => {
  const p = pen(lot, 31, TA);
  p.yard('#82b056');
  const br = '#a85038', dk = '#7f3f30', cr = '#efd9a6', fl = p.by(5, 7, 9), fh = 0.106, H = fl * fh + 0.012, cv = -0.02;
  const wing = (a: number, L: number, w: number): Pt2[] => {
    const c = Math.cos(a), s = Math.sin(a), P = (x: number, y: number): Pt2 => [x * c - y * s, cv + x * s + y * c];
    return [P(L, w), P(L, -w), P(0.0, -w), P(0.0, w)];
  };
  const w = 0.13;
  for (let q = 0; q < 4; q++) {
    const a = (q * Math.PI) / 2, L = q === 1 ? 0.35 : 0.41, W = wing(a, L, w), hh = H - (q % 2) * 0.004;
    p.prism(W, 0, hh, br, '#a89e8c');
    p.prism(shrink(W, 1.03), 0, 0.022 + (q % 2) * 0.002, cr, cr);
    for (let k = 0; k < fl; k++) {
      p.ringPanes(W, k * fh + 0.034, 0.056, 3, 0.56, (e) => e === 2);
      if (k) p.prism(shrink(W, 1.012), k * fh + (q % 2) * 0.001, k * fh + 0.007, dk, dk);
    }
    p.prism(shrink(W, 1.025), hh, hh + 0.018, cr, '#a89e8c');
    // balcony stack across the tip of each wing
    const c = Math.cos(a), s = Math.sin(a), T = (x: number, y: number): Pt2 => [x * c - y * s, cv + x * s + y * c];
    for (let k = 1; k < fl; k++) p.prism([T(L + 0.05, 0.07), T(L + 0.05, -0.07), T(L - 0.01, -0.07), T(L - 0.01, 0.07)], k * fh + 0.008, k * fh + 0.034, cr, '#c9b48a');
  }
  // stepped tower
  const oct = (r: number): Pt2[] => ngon(8, r, undefined, 0, cv);
  p.prism(oct(0.16), 0, H + 0.1, br, '#a89e8c');
  p.ringPanes(oct(0.16), H + 0.03, 0.056, 1, 0.6);
  p.prism(oct(0.17), H + 0.1, H + 0.114, cr, '#a89e8c');
  p.prism(oct(0.115), H + 0.114, H + 0.19, br, cr);
  p.ringPanes(oct(0.115), H + 0.13, 0.044, 1, 0.5);
  p.prism(oct(0.12), H + 0.19, H + 0.204, cr, cr);
  p.prism(oct(0.075), H + 0.204, H + 0.31, '#5f8f88', '#5f8f88', oct(0.012));
  p.cyl(0, cv, H + 0.3, 0.005, 0.09, '#d9b24a', 0.002, undefined, 5);
  // entrance at the foot of the front wing
  p.box(-0.05, 0.32, 0.05, 0.4, 0, 0.1, cr, br);
  p.entry(0.4, 0, dk);
  p.pave(-0.03, 0.4, 0.03, 0.475, '#d9c8a2');
  for (const g of [-1, 1]) {
    p.pave(g < 0 ? -0.44 : 0.17, 0.15, g < 0 ? -0.17 : 0.44, 0.4, '#d9c8a2');
    p.pave(g < 0 ? -0.41 : 0.2, 0.18, g < 0 ? -0.2 : 0.41, 0.37, '#8fbf58', 2);
    p.cyl(g * 0.305, 0.275, 0.006, 0.05, 0.014, cr, 0.05, g < 0 ? '#d0506a' : '#4aa0b8', 12);
    p.trees([[g * 0.22, 0.2, 0.42], [g * 0.39, 0.35, 0.42], [g * 0.3, -0.28, 0.6], [g * 0.4, -0.38, 0.5]]);
  }
  p.hedge(-0.46, 0.44, -0.05, 0.46, 0.03);
  p.hedge(0.05, 0.44, 0.46, 0.46, 0.03);
});

/** 32. White corner flats (Casablanca, 1930s): streamlined white block with a great rounded corner, deep shaded loggias, stepped roof terraces and cedar pergolas. */
const buildCasablanca = keepColours((lot: Lot): void => {
  const p = pen(lot, 32, TA);
  p.yard('#c9b89a');
  const wh = '#f8f3e6', wd = '#8a5a38', tq = '#3f9a92', fh = 0.108;
  const plan = (o: number): Pt2[] => {
    const r = 0.24, a = 0.42 - o, b = 0.34 - o, cu = a - r, cv = b - r, R: Pt2[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = Math.PI / 2 - (i / 8) * (Math.PI / 2);
      R.push([cu + Math.cos(t) * r, cv + Math.sin(t) * r]);
    }
    R.push([a, -0.42], [-0.42, -0.42], [-0.42, b]);
    return R;
  };
  const f0 = p.by(4, 6, 8), tiers: [number, number, number][] = [[0, f0, 0], [0.09, 1, f0], [0.18, 1, f0 + 1]];
  for (const [o, n, k0] of tiers) {
    const P = plan(o), y0 = k0 * fh;
    p.prism(P, y0, y0 + n * fh, wh, '#e4d6b8');
    for (let k = 0; k < n; k++) {
      const y = y0 + k * fh;
      p.ringPanes(P, y + 0.03, 0.062, 1, 0.86, (e) => e > 7);
      p.ringPanes(P, y + 0.034, 0.054, 5, 0.5, (e) => e < 8 || e === 9 || e === 10);
      // continuous curved balcony with a solid parapet
      if (k0 + k > 0 && o === 0) {
        const B = P.map(([u, v], i): Pt2 => (i <= 8 ? [u + Math.cos(Math.PI / 2 - (i / 8) * (Math.PI / 2)) * 0.035, v + Math.sin(Math.PI / 2 - (i / 8) * (Math.PI / 2)) * 0.035] : i === 9 ? [u + 0.035, -0.2] : i === 10 ? [-0.2, -0.2] : [-0.2, v + 0.035]));
        p.prism(B, y - 0.004, y + 0.03, wh, '#d8ccb0');
      }
    }
    const top = y0 + n * fh;
    p.prism(P.map(([u, v]): Pt2 => [u * 1.012, v * 1.012]), top, top + 0.02, wh, '#dccfae');
  }
  // tall fin and flag-free mast at the hinge of the curve
  const top = (f0 + 2) * fh + 0.02;
  p.box(-0.2, 0.32, -0.16, 0.385, 0, f0 * fh + 0.16, wh, tq);
  p.box(-0.26, 0.335, -0.22, 0.375, 0, f0 * fh + 0.08, tq, wh);
  p.box(-0.2, -0.3, 0.0, -0.1, top, 0.07, wh, '#c9bda2');
  p.posts(0.06, -0.08, 0.2, -0.08, 3, top, 0.05, wd, 0.008);
  p.posts(0.06, -0.3, 0.2, -0.3, 3, top, 0.05, wd, 0.008);
  detail(p.f, () => {
    for (let i = 0; i < 6; i++) p.box(0.05, -0.31 + i * 0.046, 0.21, -0.302 + i * 0.046, top + 0.05, 0.008, wd);
  });
  // shops under an awning along the pavement
  p.box(-0.42, 0.34, 0.16, 0.4, 0.09, 0.01, tq, wh);
  for (const u of [-0.34, -0.1, 0.04]) p.lantern(u, 0.385, 0.068);
  p.door(0, 0.34, -0.3, wd, 0, 0.05, 0.075);
  p.pave(-0.47, 0.41, 0.47, 0.475, '#a89a80');
  for (const [u, v] of [[-0.41, 0.43], [-0.06, 0.43], [0.3, 0.41], [0.43, 0.22], [0.43, -0.15]] as const) palmTree(p, u, v, 0.3);
});

/** 33. Seafront grand apartments (Riviera, about 1900): creamy palace of flats with domed corner turrets, striped awnings, a mansard full of dormers and a palm promenade. */
const buildSeafront = keepColours((lot: Lot): void => {
  const p = pen(lot, 33, TA);
  p.yard('#e3d2a8');
  const wl = '#f6dfb4', wh = '#fdf7e8', sl = '#64808c', pk = '#e88a78', fl = p.by(4, 5, 7), fh = 0.11, H = fl * fh + 0.016, v0 = -0.42, v1 = 0.06;
  p.box(-0.38, v0, 0.38, v1, 0, H, wl);
  const n = p.by(7, 9, 13);
  row(-0.3, 0.3, n, (i, a, b) => {
    const m = (a + b) / 2, w = b - a;
    for (let k = 0; k < fl; k++) {
      const y = k * fh;
      p.pane(0, v1, m, w * 0.46, y + (k ? 0.018 : 0.026), k ? 0.074 : 0.066, wh);
      if (k) {
        p.balcony(0, a + w * 0.1, b - w * 0.1, v1, y + 0.004, 0.028, wh, '#5a6a74');
        if ((i + k) % 2) p.lean(0, m - w * 0.36, m + w * 0.36, v1, 0.036, y + 0.1, y + 0.084, i % 3 ? pk : '#f4c65a');
      }
    }
  });
  for (const s of [1, 3] as const) endPanes(p, s, s === 1 ? 0.38 : -0.38, v0 + 0.006, v1 - 0.1, levels(fl, fh), p.by(3, 4, 6), 0.42, 0.062, wh);
  p.box(-0.39, v0 - 0.01, 0.39, v1 + 0.03, H, 0.018, wh);
  // mansard floor
  const M = rect(-0.375, v0 + 0.005, 0.375, v1 + 0.012), N = rect(-0.33, v0 + 0.05, 0.33, v1 - 0.035);
  p.prism(M, H + 0.018, H + 0.13, sl, '#8fa4ac', N);
  row(-0.29, 0.29, n - 2, (_i, a, b) => {
    const m = (a + b) / 2;
    p.box(m - 0.022, v1 - 0.07, m + 0.022, v1 + 0.008, H + 0.018, 0.076, wh, sl);
    p.pane(0, v1 + 0.008, m, 0.03, H + 0.034, 0.046, sl);
  });
  for (const u of [-0.2, 0, 0.2]) p.stack(u, -0.2, H + 0.13, 0.07, '#d98a68', 0.04);
  // turrets
  for (const u of [-0.375, 0.375]) {
    const T = ngon(14, 0.075, undefined, u, v1 - 0.03);
    p.prism(T, 0, H + 0.137, wl, wh);
    for (let k = 0; k < fl; k++) p.ringPanes(T, k * fh + 0.024, 0.068, 1, 0.56, (e) => e % 2 === 0);
    p.ringPanes(T, H + 0.04, 0.06, 1, 0.56, (e) => e % 2 === 0);
    for (let k = 1; k <= fl; k++) p.cyl(u, v1 - 0.03, k * fh - 0.004, 0.08, 0.01, wh, 0.08, undefined, 14);
    p.cyl(u, v1 - 0.03, H + 0.13, 0.086, 0.016, wh, 0.086, undefined, 14);
    p.dome(u, v1 - 0.03, H + 0.146, 0.076, 0.1, pk, 14, 5);
    p.cyl(u, v1 - 0.03, H + 0.24, 0.016, 0.03, wh, 0.016, undefined, 7);
    p.cyl(u, v1 - 0.03, H + 0.27, 0.012, 0.05, '#e0b23a', 0.002, undefined, 7);
  }
  // glazed entrance canopy, terrace cafe
  p.box(-0.08, v1, 0.08, v1 + 0.09, 0.1, 0.01, '#8fbcc8', '#b8d8dc');
  p.posts(-0.07, v1 + 0.08, 0.07, v1 + 0.08, 2, 0, 0.1, '#5a6a74', 0.008);
  p.entry(v1, 0, '#5a3a2a');
  p.pave(-0.46, 0.17, 0.46, 0.3, '#f0dfba');
  for (let i = 0; i < 6; i++) if (i !== 2 && i !== 3) p.parasol(-0.36 + i * 0.145, 0.2, i % 2 ? pk : '#f4c65a');
  // promenade, balustrade, beach and sea
  p.box(-0.47, 0.3, 0.47, 0.312, 0, 0.035, wh);
  p.water(-0.477, 0.4, 0.477, 0.477, null, '#2f9ac0');
  detail(p.f, () => {
    for (let i = 0; i < 7; i++) p.parasol(-0.4 + i * 0.13, 0.36, i % 2 ? '#f6f1e2' : '#3f8ac0');
  });
  for (const u of [-0.42, -0.21, 0.21, 0.42]) palmTree(p, u, 0.265, 0.3);
});

/** 34. Sun-balcony block (1930s sanatorium modern): a slim white slab of south-facing balconies with coloured ceilings, fanned end wing, roof deck with cot beds and pine garden. */
const buildSunBlock = keepColours((lot: Lot): void => {
  const p = pen(lot, 34, TA);
  p.yard('#86ac58');
  const wh = '#faf5e8', cs = ['#f0c040', '#e8763f', '#4aa0b0'], fl = p.by(5, 7, 8), fh = 0.106, H = fl * fh, v0 = -0.34, v1 = -0.14, D = 0.03;
  // main slab
  p.box(-0.44, v0, 0.26, v1, 0, H, wh, '#cbc3b2');
  const n = p.by(7, 10, 14);
  for (let k = 0; k < fl; k++) {
    const y = k * fh;
    row(-0.43, 0.25, n, (_i, a, b) => p.pane(0, v1, (a + b) / 2, (b - a) * 0.78, y + 0.012, 0.07, '#e8e0cc'));
    if (k) {
      // shallow sun balconies: thin slab, coloured front, fine white handrail
      p.box(-0.44, v1, 0.26, v1 + D, y - 0.007, 0.01, wh);
      p.box(-0.44, v1 + D - 0.004, 0.26, v1 + D, y + 0.003, 0.018, cs[k % 3]);
      p.box(-0.44, v1 + D - 0.003, 0.26, v1 + D - 0.001, y + 0.031, 0.004, wh);
    }
  }
  for (let i = 0; i <= 3; i++) {
    const u = -0.44 + (0.7 * i) / 3;
    p.box(u - 0.005, v1 - 0.004, u + 0.005, v1 + D + 0.002, 0, H - 0.003, '#e8e0cc');
  }
  p.box(-0.45, v0 - 0.01, 0.27, v1 + D + 0.006, H, 0.014, wh, '#d8c8a4');
  // open roof deck with its canopy
  p.posts(-0.4, v1 - 0.06, 0.22, v1 - 0.06, 6, H + 0.014, 0.07, wh, 0.008);
  p.box(-0.42, v0 + 0.01, 0.24, v1 - 0.05, H + 0.084, 0.012, wh, '#cbc3b2');
  p.box(-0.42, v0 + 0.012, 0.24, v0 + 0.06, H + 0.014, 0.07, cs[2]);
  detail(p.f, () => {
    for (let i = 0; i < 8; i++) p.box(-0.383 + i * 0.075, v1 - 0.035, -0.351 + i * 0.075, v1 + 0.026, H + 0.014, 0.012, cs[i % 2], wh);
  });
  // rounded stair tower, all glass
  const T = ngon(16, 0.085, undefined, 0.31, -0.22);
  p.prism(T, 0, H + 0.11, wh, cs[0]);
  for (let k = 0; k < fl; k++) p.ringPanes(T, k * fh + 0.012, 0.086, 1, 0.78);
  p.cyl(0.31, -0.22, H + 0.11, 0.094, 0.014, wh, 0.094, cs[0], 16);
  // lower wing swung towards the sun
  const f2 = Math.max(2, fl - 3), W: Pt2[] = [[0.46, 0.14], [0.4, -0.2], [0.24, -0.16], [0.29, 0.18]];
  p.prism(W, 0, f2 * fh, wh, '#8fb468');
  for (let k = 0; k < f2; k++) p.ringPanes(W, k * fh + 0.03, 0.054, 4, 0.7, (e) => e === 1);
  p.prism(shrink(W, 1.03), f2 * fh, f2 * fh + 0.014, wh, '#8fb468');
  p.box(-0.12, v1 + D + 0.002, 0.04, v1 + 0.13, 0.082, 0.012, cs[1], wh);
  p.posts(-0.11, v1 + 0.12, 0.03, v1 + 0.12, 2, 0, 0.082, wh, 0.01);
  p.entry(v1, -0.04, '#3f6f7a');
  // garden of curved paths, pines, sun lawn
  p.cyl(-0.2, 0.2, 0, 0.17, 0.008, '#e6d9b8', 0.17, '#e6d9b8', 24);
  p.cyl(-0.2, 0.2, 0.008, 0.135, 0.005, '#9ac464', 0.135, '#9ac464', 24);
  p.cyl(-0.2, 0.2, 0.013, 0.05, 0.012, wh, 0.05, '#4aa8c0', 14);
  p.pave(-0.07, 0.02, -0.01, 0.475, '#e6d9b8');
  p.trees([[-0.43, 0.06, 0.6], [-0.42, 0.36, 0.7], [0.12, 0.1, 0.6], [0.2, 0.36, 0.75], [0.42, 0.34, 0.65], [0.06, 0.38, 0.5]], true);
  for (const [u, k] of [[-0.29, 0], [-0.2, 1], [-0.11, 2]] as const) p.parasol(u, 0.29, cs[k], 0.013);
});

// ============================================================================
// APARTMENTS, AGE III (7)
// ============================================================================

/** 35. Gasholder flats: a drum of apartments built inside the restored iron guide frame of a Victorian gasworks, columns and lattice girders standing free around it. */
const buildGasholder = keepColours((lot: Lot): void => {
  const p = pen(lot, 35, TA);
  p.yard('#a8a294');
  const ir = '#b8483a', wh = '#efe6d2', fl = p.by(5, 7, 9), fh = 0.106, H = fl * fh, cv = -0.03, n = 24, R = 0.345, F = 0.425;
  const T = ngon(n, R, undefined, 0, cv);
  p.prism(T, 0, H, '#6f7f88', '#8fb468');
  for (let k = 0; k < fl; k++) {
    p.ringPanes(T, k * fh + 0.016, 0.072, 1, 0.8, (i) => (i * 2 + k) % 7 === 0);
    p.cyl(0, cv, k * fh + 0.094, R + 0.016, 0.01, k % 2 ? '#d9a04a' : wh, R + 0.016, undefined, n);
  }
  // hollow light well and roof garden
  annulus(p, n, R + 0.01, R - 0.03, 0, cv, H + 0.004, 0.03, wh, wh);
  annulus(p, 16, 0.12, 0.095, 0, cv, H, 0.05, wh, wh);
  p.cyl(0, cv, H, 0.094, 0.012, '#3f5562', 0.094, '#5f8498', 16);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    if (i % 2) p.dome(Math.cos(a) * 0.21, cv + Math.sin(a) * 0.21, H - 0.002, 0.036, 0.045, '#4f9a40', 8, 3);
    else p.box(Math.cos(a) * 0.21 - 0.03, cv + Math.sin(a) * 0.21 - 0.03, Math.cos(a) * 0.21 + 0.03, cv + Math.sin(a) * 0.21 + 0.03, H, 0.014, '#a87c50', i % 4 ? '#e0b84a' : '#c8586a');
  }
  // guide frame: columns, three tiers of girders, cross lattice
  const m = 12, C = ngon(m, F, undefined, 0, cv), top = H + 0.12;
  C.forEach(([u, v], i) => {
    const [a, b] = C[(i + 1) % m];
    p.cyl(u, v, 0, 0.018, 0.03, wh, 0.018, undefined, 7);
    p.cyl(u, v, 0.03, 0.011, top - 0.03, ir, 0.009, undefined, 7);
    p.cyl(u, v, top, 0.015, 0.026, '#e0b24a', 0.004, undefined, 7);
    for (const y of [top / 3, (2 * top) / 3, top - 0.012]) {
      p.strut([u, y, v], [a, y, b], 0.0048, ir);
      p.strut([u, y - 0.032, v], [a, y - 0.032, b], 0.0036, ir);
      detail(p.f, () => {
        for (let q = 0; q < 4; q++) {
          const s = q / 4, t = (q + 1) / 4;
          p.strut([u + (a - u) * s, y - (q % 2 ? 0 : 0.032), v + (b - v) * s], [u + (a - u) * t, y - (q % 2 ? 0.032 : 0), v + (b - v) * t], 0.0024, ir);
        }
      });
    }
  });
  p.box(-0.06, cv + R - 0.02, 0.06, 0.4, 0, 0.09, '#3f5562', wh);
  p.entry(0.4, 0, '#e0b24a');
  p.pave(-0.05, 0.41, 0.05, 0.475, '#d8ccb2');
  p.trees([[-0.42, 0.4, 0.45], [0.42, 0.4, 0.45], [-0.43, -0.43, 0.4], [0.43, -0.43, 0.4]]);
  p.water(0.12, 0.42, 0.34, 0.46, '#efe6d2', '#4aa0b4');
});

/** 36. Ziggurat garden flats: seven or more storeys stepping back on every side, each ledge a planted terrace, with a glass lantern on top. */
const buildZigguratFlats = keepColours((lot: Lot): void => {
  const p = pen(lot, 36, TA);
  p.yard('#8ab35a');
  const c = '#f0e4c8', gr = ['#5a9a42', '#6fae4a', '#4a8a4a'], fl = p.by(6, 8, 10), fh = 0.108, cv = -0.03;
  let y = 0;
  for (let k = 0; k < fl; k++) {
    const h = 0.43 * (1 - (k / fl) * 0.78), hv = 0.41 * (1 - (k / fl) * 0.78), step = (0.43 * 0.78) / fl;
    p.box(-h, cv - hv, h, cv + hv, y, fh - 0.012, k % 2 ? '#e2c9a0' : '#d8b98a');
    for (const s of [0, 1, 3] as const) {
      const e = s === 0 ? cv + hv : s === 1 ? h : -h, H2 = s === 0 ? h : hv, m = s === 0 ? 0 : cv, n = Math.max(2, Math.round(H2 * p.by(18, 22, 30)));
      row(m - H2 + 0.012, m + H2 - 0.012, n, (_i, a, b) => p.pane(s, e, (a + b) / 2, (b - a) * 0.8, y + 0.018, 0.064, '#f8f2e0'));
    }
    p.box(-h - 0.012, cv - hv - 0.012, h + 0.012, cv + hv + 0.012, y + fh - 0.012, 0.012, c, '#d8c49a');
    // planting along the ledge
    const w = Math.min(0.03, step * 0.7);
    if (k < fl - 1) {
      const hh = [0.022, 0.03, 0.018][k % 3];
      p.box(-h + 0.004, cv + hv - w, h - 0.004, cv + hv + 0.004, y + fh, hh, gr[k % 3]);
      p.box(h - w, cv - hv + 0.004, h + 0.004, cv + hv - w - 0.001, y + fh, hh, gr[(k + 1) % 3]);
      p.box(-h - 0.004, cv - hv + 0.004, -h + w, cv + hv - w - 0.001, y + fh, hh, gr[(k + 2) % 3]);
      detail(p.f, () => {
        const q = Math.round(h * p.by(12, 16, 22));
        for (let i = 0; i < q; i++) {
          const u = -h + 0.02 + ((2 * h - 0.04) * (i + 0.5)) / q;
          p.box(u - 0.01, cv + hv + 0.004, u + 0.01, cv + hv + 0.014, y + fh - 0.008 - (i % 3) * 0.008, 0.026 + (i % 3) * 0.008, gr[(i + k) % 3]);
          if (i % 4 === 1) p.dome(u, cv + hv - w * 0.4, y + fh + hh - 0.004, 0.016, 0.03, ['#d85a80', '#e8b83a'][i % 2], 6, 3);
        }
      });
    }
    y += fh;
  }
  const t = 0.43 * 0.22;
  p.box(-t * 0.7, cv - t * 0.7, t * 0.7, cv + t * 0.7, y, 0.07, '#7fb0bc');
  p.pane(0, cv + t * 0.7, 0, t * 1.2, y + 0.01, 0.05, '#f8f2e0');
  p.pane(1, t * 0.7, cv, t * 1.2, y + 0.01, 0.05, '#f8f2e0');
  p.prism(rect(-t * 0.8, cv - t * 0.8, t * 0.8, cv + t * 0.8), y + 0.07, y + 0.17, '#a8ccd4', '#f8f2e0', shrink(rect(-t, cv - t, t, cv + t), 0.05));
  // entrance cut and plaza
  p.box(-0.07, cv + 0.36, 0.07, cv + 0.44, 0, 0.12, '#c8693f', gr[1]);
  p.entry(cv + 0.44, 0, '#33505a');
  p.pave(-0.06, 0.41, 0.06, 0.475, '#e0d2ae');
  p.water(-0.44, 0.415, -0.12, 0.46, '#f0e4c8', '#4aa8bc');
  p.trees([[0.2, 0.435, 0.32], [0.32, 0.435, 0.32], [0.44, 0.435, 0.32]]);
});

/** 37. Three-wing tower: slender curved-ended wings at 120 degrees round a core, stepping down at different heights so each wing gets a roof garden. */
const buildYTower = keepColours((lot: Lot): void => {
  const p = pen(lot, 37, TA);
  p.yard('#88b45c');
  const wh = '#f6f0e2', cs = ['#d9714a', '#e6b84e', '#4a94a0'], fh = 0.105, cv = -0.04, base = p.by(8, 11, 14);
  const F = [base, base - 2, base - 4];
  // wing 0 at the back, 1 right-front, 2 left-front, so the steps face the street
  [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6].forEach((a, q) => {
    const L = q ? 0.44 : 0.4, w = 0.1, c = Math.cos(a), s = Math.sin(a), P = (x: number, y: number): Pt2 => [x * c - y * s, cv + x * s + y * c];
    const ring = (g: number): Pt2[] => {
      const r: Pt2[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = Math.PI / 2 - (i / 6) * Math.PI;
        r.push(P(L - w + Math.cos(t) * (w + g), Math.sin(t) * (w + g)));
      }
      r.push(P(g * 0.5, -w - g), P(g * 0.5, w + g));
      return r;
    };
    const R = ring(0), S = ring(0.02), fl = F[q], H = fl * fh;
    p.prism(R, 0, H, cs[q], '#9ac266');
    for (let k = 0; k < fl; k++) {
      const y = k * fh;
      p.ringPanes(R, y + 0.022, 0.06, 1, 0.84, (e) => e >= 6);
      p.ringPanes(R, y + 0.022, 0.06, 4, 0.7, (e) => e < 6 || e === 7);
      if (k) p.prism(S, y - 0.006 + q * 0.001, y + 0.008 + q * 0.001, wh, wh);
    }
    p.prism(S, H, H + 0.022, wh, '#9ac266');
    const G = P(L - w * 1.2, 0), G2 = P(L * 0.5, 0.03);
    p.dome(G[0], G[1], H + 0.018, 0.04, 0.055, '#4f9a40', 8, 4);
    p.dome(G2[0], G2[1], H + 0.018, 0.028, 0.04, '#6fae4a', 7, 3);
  });
  const C = ngon(12, 0.125, undefined, 0, cv), top = base * fh + 0.1;
  p.prism(C, 0, top, wh, '#c8c0ae');
  for (let k = base - 4; k < base; k++) p.ringPanes(C, k * fh + 0.022, 0.06, 1, 0.5);
  p.cyl(0, cv, top, 0.135, 0.016, wh, 0.135, '#4a94a0', 12);
  p.cyl(0, cv, top + 0.016, 0.05, 0.04, '#8a9498', 0.05, undefined, 10);
  p.cyl(0, cv, top + 0.056, 0.005, 0.11, '#8a9498', 0.002, undefined, 5);
  // podium canopy between the near wings
  p.cyl(0, 0.13, 0.09, 0.1, 0.014, wh, 0.1, '#e6b84e', 18);
  for (const u of [-0.06, 0.06]) p.post(u, 0.19, 0, 0.09, '#5a666c', 0.01);
  p.entry(0.095, 0.0, '#33505a');
  p.pave(-0.05, 0.2, 0.05, 0.475, '#ddd0b2');
  p.cyl(-0.25, 0.37, 0, 0.09, 0.012, wh, 0.09, '#4aa8c0', 18);
  p.pave(0.14, 0.33, 0.42, 0.45, '#c8804f');
  for (const u of [0.17, 0.39]) p.box(u - 0.003, 0.36, u + 0.003, 0.42, 0, 0.05, wh);
  p.trees([[-0.42, 0.36, 0.45], [0.43, 0.29, 0.4], [-0.38, -0.32, 0.6], [0.38, -0.32, 0.6], [-0.24, -0.4, 0.5], [0.24, -0.4, 0.5]]);
});

/** 38. Giant-window block: a thick picture-frame of flats around one enormous opening, with a shared garden terrace and trees standing in the hole. */
const buildFrameBlock = keepColours((lot: Lot): void => {
  const p = pen(lot, 38, TA);
  p.yard('#bdb6a6');
  const wh = '#f7f1e2', c = '#d86a45', c2 = '#efc456', fh = 0.106, lo = p.by(2, 3, 4), gap = p.by(4, 4, 5), hi = p.by(2, 3, 3), fl = lo + gap + hi, H = fl * fh, v0 = -0.3, v1 = 0.04, a = 0.2;
  const lvl = levels(fl, fh);
  p.box(-0.43, v0, 0.43, v1, 0, lo * fh, wh, '#c89a60');
  p.box(-0.43, v0, -a, v1, lo * fh, gap * fh, wh);
  p.box(a, v0, 0.43, v1, lo * fh, gap * fh, wh);
  p.box(-0.43, v0, 0.43, v1, (lo + gap) * fh, hi * fh, wh, '#b8b0a0');
  // bright lining inside the void
  p.box(-a, v0 + 0.004, -a + 0.012, v1 - 0.004, lo * fh, gap * fh, c);
  p.box(a - 0.012, v0 + 0.004, a, v1 - 0.004, lo * fh, gap * fh, c);
  p.box(-a + 0.012, v0 + 0.004, a - 0.012, v1 - 0.004, (lo + gap) * fh - 0.012, 0.012, c);
  // facade: alternating windows and coloured loggia boxes
  const n = p.by(8, 12, 16);
  row(-0.42, 0.42, n, (i, x0, x1) => {
    const m = (x0 + x1) / 2, w = x1 - x0;
    for (let k = 0; k < fl; k++) {
      if (k >= lo && k < lo + gap && Math.abs(m) < a + 0.01) continue;
      const q = (i * 3 + k * 5) % 7;
      if (k && q < 2) {
        p.box(m - w * 0.42, v1, m + w * 0.42, v1 + 0.036, k * fh + 0.008, 0.088, q ? c2 : c);
        p.pane(0, v1 + 0.036, m, w * 0.64, k * fh + 0.022, 0.058, wh);
      } else p.pane(0, v1, m, w * 0.6, lvl[k] - 0.008, 0.062, '#d8cfb8');
    }
  });
  endPanes(p, 1, 0.43, v0 + 0.008, v1 - 0.008, lvl, p.by(3, 4, 5), 0.6, 0.056, '#d8cfb8');
  for (let k = 1; k < gap; k++) row(v0 + 0.02, v1 - 0.02, 3, (_i, x0, x1) => p.pane(1, -a + 0.012, (x0 + x1) / 2, (x1 - x0) * 0.6, (lo + k) * fh + 0.02, 0.056, wh));
  // terrace in the sky
  const Y = lo * fh;
  p.box(-a + 0.012, v1 - 0.012, a - 0.012, v1 - 0.004, Y, 0.028, '#a8ccd4');
  for (const [u, v, s] of [[-0.11, -0.12, 1], [0.09, -0.17, 1.2], [0.13, -0.04, 0.8]] as const) {
    p.cyl(u, v, Y, 0.009, 0.08, '#7a5a3c', 0.008, undefined, 6);
    p.dome(u, v, Y + 0.06, 0.05 * s, 0.1 * s, '#4f9a40', 8, 4);
  }
  p.parasol(0, -0.05, c2, Y);
  for (const [u, v, y] of [[-0.16, 0.015, 0.034], [-0.055, 0.015, 0.034], [0.055, 0.015, 0.034], [0.16, 0.015, 0.034], [-0.03, -0.1, 0.05], [0.04, -0.2, 0.06]] as const) p.lantern(u, v, Y + y);
  for (const u of [-0.12, 0, 0.12]) p.lantern(u, -0.06, (lo + gap) * fh - 0.036);
  // roof
  p.rim(-0.43, v0, 0.43, v1, H, 0.022, wh, 0.012);
  p.solar(-0.38, v0 + 0.05, -0.02, v1 - 0.05, H, 3);
  plant(p, 0.22, -0.13, H, wh);
  // plaza
  p.box(-0.1, v1, 0.1, v1 + 0.09, 0.094, 0.012, c);
  p.posts(-0.09, v1 + 0.08, 0.09, v1 + 0.08, 2, 0, 0.094, '#5a666c', 0.009);
  p.entry(v1, 0, '#33505a');
  p.pave(-0.46, 0.15, 0.46, 0.46, '#e2d6bc');
  for (let i = 0; i < 6; i++) p.pave(-0.4 + i * 0.14, 0.15, -0.36 + i * 0.14, 0.46, '#cbbd9e', 2);
  p.water(-0.42, 0.26, -0.12, 0.4, '#f0e6cc', '#4aa8c0');
  p.trees([[0.2, 0.26, 0.5], [0.34, 0.26, 0.5], [0.2, 0.4, 0.5], [0.34, 0.4, 0.5]]);
});

/** 39. Mural estate: three plain concrete point blocks turned into the neighbourhood's landmark by full-height abstract paintings, with a sports court and gardens between. */
const buildMuralEstate = keepColours((lot: Lot): void => {
  const p = pen(lot, 39, TA);
  p.yard('#86b25a');
  const co = '#d8d2c4', wh = '#f4efe2', fh = 0.104;
  const block = (u0: number, v0: number, u1: number, v1: number, fl: number, q: number): void => {
    const H = fl * fh + 0.01, w = u1 - u0, d = v1 - v0;
    p.box(u0, v0, u1, v1, 0, H, co, '#a9a498');
    // flats face the street
    const n = p.by(3, 4, 5);
    row(u0 + 0.008, u1 - 0.008, n, (i, a, b) => {
      for (let k = 0; k < fl; k++) {
        p.pane(0, v1, (a + b) / 2, (b - a) * 0.72, k * fh + 0.026, 0.06, wh);
        if (k && i % 2 === q % 2) p.balcony(0, a + 0.003, b - 0.003, v1, k * fh + 0.004, 0.034, wh, ['#e0703f', '#3f8aa0', '#e0b23a'][(k + q) % 3]);
      }
    });
    // abstract mural on the blind gable, drawn as stacked shapes
    const S = (t0: number, t1: number, y0: number, y1: number, c: Col, o: number): void => p.panel(1, u1, v0 + d * t0, v0 + d * t1, y0 * H, y1 * H, c, o);
    if (q === 0) {
      // a big sun rising over three broad waves
      S(0.04, 0.96, 0.02, 0.98, '#8cc0e6', 0.003);
      p.arch(1, u1, v0 + d * 0.5, d * 0.8, H * 0.4, H * 0.4, '#f8e2a0', false, 0.005);
      p.arch(1, u1, v0 + d * 0.5, d * 0.62, H * 0.4, H * 0.365, '#f6b23c', false, 0.008);
      [['#f4efe2', 0.44], ['#3fa0b8', 0.42], ['#f4efe2', 0.3], ['#e8763f', 0.28], ['#f4efe2', 0.16], ['#2f7fb0', 0.14]].forEach(([c, y], i) => {
        const o = 0.011 + i * 0.003, m = (i >> 1) % 2 ? 3 : 2, t = Number(y);
        S(0.04, 0.96, 0.02, t, String(c), o);
        for (let j = 0; j < m; j++) p.arch(1, u1, v0 + d * (0.04 + (0.92 * (j + 0.5)) / m), (d * 0.92) / m, H * (t - 0.03), H * 0.075, String(c), false, o + 0.0015);
      });
    } else if (q === 1) {
      S(0.04, 0.96, 0.02, 0.98, '#e8b04a', 0.003);
      for (let i = 0; i < 5; i++) p.arch(1, u1, v0 + d * 0.5, d * (0.88 - i * 0.17), H * 0.02, H * (0.92 - i * 0.17), ['#c84a3f', '#f4efe2', '#3f8a7a', '#f0c8a0', '#2f4f7a'][i], false, 0.005 + i * 0.003);
    } else {
      S(0.04, 0.96, 0.02, 0.98, '#3f8a7a', 0.003);
      for (let i = 0; i < 9; i++) for (let j = 0; j < 4; j++) if ((i * 3 + j * 2) % 5 < 3) S(0.08 + j * 0.22, 0.27 + j * 0.22, 0.05 + i * 0.1, 0.135 + i * 0.1, ['#f4efe2', '#e8763f', '#f0c040', '#d84a7a'][(i + j * 3) % 4], 0.006);
    }
    p.rim(u0, v0, u1, v1, H, 0.02, wh, 0.012);
    p.box(u0 + w * 0.3, v0 + d * 0.25, u0 + w * 0.7, v0 + d * 0.6, H, 0.055, co, '#8f8a80');
    p.solar(u0 + w * 0.1, v0 + d * 0.66, u1 - w * 0.1, v1 - 0.025, H, 1);
    p.box((u0 + u1) / 2 - 0.05, v1, (u0 + u1) / 2 + 0.05, v1 + 0.05, 0.088, 0.01, ['#e0703f', '#3f8aa0', '#e0b23a'][q]);
    p.entry(v1, (u0 + u1) / 2, '#33505a');
  };
  block(-0.44, -0.44, -0.2, -0.2, p.by(8, 11, 13), 0);
  block(0.02, -0.4, 0.26, -0.16, p.by(6, 9, 11), 1);
  block(-0.28, 0.02, -0.04, 0.24, p.by(5, 7, 9), 2);
  // court, playground and allotments
  p.pave(0.1, 0.0, 0.44, 0.22, '#c8653f');
  p.pave(0.12, 0.02, 0.42, 0.2, '#3f8aa0', 2);
  p.pave(0.265, 0.02, 0.275, 0.2, wh, 3);
  for (const u of [0.115, 0.425]) {
    p.post(u, 0.11, 0, 0.1, '#5a666c', 0.008);
    p.box(u - 0.006, 0.085, u + 0.006, 0.135, 0.085, 0.036, wh);
  }
  p.beds(0.1, 0.29, 0.3, 0.42, 4, ['#5f9a45', '#e0b84a', '#86b04a']);
  p.cyl(-0.38, 0.12, 0, 0.055, 0.01, '#e6cf9a', 0.055, '#ecd8a4', 12);
  p.posts(-0.42, 0.12, -0.34, 0.12, 2, 0.01, 0.08, '#e0703f', 0.008);
  p.box(-0.424, 0.116, -0.336, 0.124, 0.088, 0.007, '#e0703f');
  p.pave(-0.47, 0.34, 0.04, 0.39, '#d6cab0');
  p.trees([[-0.42, 0.28, 0.5], [0.42, 0.34, 0.55], [0.38, -0.34, 0.6], [0.36, -0.12, 0.45], [-0.08, -0.26, 0.45], [-0.3, 0.43, 0.42], [-0.1, 0.43, 0.42]]);
});

/** 40. Rooftop-farm block: brick perimeter flats with a greenhouse, crop beds, beehives and rain tanks covering the whole roof, and a glazed farm shop below. */
const buildRoofFarm = keepColours((lot: Lot): void => {
  const p = pen(lot, 40, TA);
  p.yard('#b5ad9c');
  const br = '#c07a50', wh = '#f4eddc', dk = '#46565c', fl = p.by(4, 6, 7), fh = 0.108, H = fl * fh + 0.014;
  // L-shaped main mass with a lower front corner
  p.box(-0.43, -0.42, 0.43, -0.12, 0, H, br, '#8a6a48');
  p.box(-0.43, -0.12, -0.12, 0.28, 0, H, br, '#8a6a48');
  const lh = 2 * fh + 0.014;
  p.box(-0.12, -0.12, 0.43, 0.28, 0, lh, '#e6d6b4', '#7fb052');
  const n = p.by(3, 4, 6), face = (s: Side, e: number, a: number, b: number, k0: number, m: number): void => {
    row(a + 0.008, b - 0.008, m, (i, x0, x1) => {
      for (let k = k0; k < fl; k++) {
        p.pane(s, e, (x0 + x1) / 2, (x1 - x0) * ((i + k) % 2 ? 0.7 : 0.44), k * fh + 0.028, 0.064, wh);
        if (k > k0 && (i + k) % 3 === 0 && s === 0) p.balcony(0, x0 + 0.004, x1 - 0.004, e, k * fh + 0.004, 0.04, wh, dk);
      }
    });
  };
  face(0, 0.28, -0.43, -0.12, 1, n);
  face(0, -0.12, -0.12, 0.43, 2, n * 2 - 1);
  face(1, 0.43, -0.42, -0.12, 0, n);
  face(1, -0.12, -0.12, 0.28, 2, n + 1);
  // farm shop glazing and awning
  row(-0.1, 0.42, p.by(5, 7, 9), (i, a, b) => {
    p.pane(0, 0.28, (a + b) / 2, (b - a) * 0.86, 0.014, 0.08, dk);
    p.pane(0, 0.28, (a + b) / 2, (b - a) * 0.6, fh + 0.028, 0.06, dk);
    p.lean(0, a + 0.003, b - 0.003, 0.28, 0.06, 0.118, 0.094, i % 2 ? '#5a9a4a' : wh);
  });
  row(-0.1, 0.26, p.by(4, 5, 7), (_i, a, b) => p.pane(1, 0.43, (a + b) / 2, (b - a) * 0.6, fh + 0.028, 0.06, dk));
  p.entry(0.28, -0.27, '#33505a');
  p.lantern(-0.21, 0.3, 0.09);
  // roof farm: greenhouse at the back, beds on the arm, orchard on the low roof
  p.rim(-0.43, -0.42, 0.43, -0.12, H, 0.02, wh, 0.01);
  p.box(-0.1, -0.39, 0.39, -0.17, H, 0.07, '#a8d0d0');
  p.roof(-0.1, -0.39, 0.39, -0.17, H + 0.07, 0.085, '#bfe0dc', { ridgeU: true, wall: '#a8d0d0', trim: wh, ov: 0.004 });
  row(-0.1, 0.39, p.by(6, 9, 12), (i, a, b) => {
    p.pane(0, -0.17, (a + b) / 2, (b - a) * 0.7, H + 0.01, 0.05, i % 2 ? '#6fae5a' : wh);
    p.box(a - 0.003, -0.17, a + 0.003, -0.158, H, 0.076, wh);
  });
  for (let i = 0; i < 7; i++) {
    const v = -0.1 + i * 0.05;
    p.box(-0.41, v, -0.15, v + 0.03, H, 0.018, '#7a5638', ['#5f9a45', '#a5c04a', '#c8586a', '#3f8a4a', '#e0b23a', '#7fb052', '#8a6ac0'][i]);
  }
  p.rim(-0.43, -0.12, -0.12, 0.28, H, 0.02, wh, 0.01);
  for (const [u, k] of [[-0.38, 0], [-0.28, 1], [-0.19, 2]] as const) p.cyl(u, -0.29, H, k === 1 ? 0.045 : 0.034, 0.11 - (k % 2) * 0.03, '#4f8aa8', k === 1 ? 0.045 : 0.034, '#7fb4c8', 10);
  for (const [u, v] of [[-0.04, -0.03], [0.1, 0.1], [0.24, -0.03], [0.36, 0.12], [-0.03, 0.18], [0.24, 0.2]] as const) {
    p.cyl(u, v, lh, 0.008, 0.05, '#7a5a3c', 0.007, undefined, 5);
    p.dome(u, v, lh + 0.036, 0.044, 0.075, '#4f9a40', 8, 4);
    detail(p.f, () => p.box(u + 0.03, v + 0.02, u + 0.042, v + 0.032, lh + 0.06, 0.012, '#e0503a'));
  }
  detail(p.f, () => {
    for (let i = 0; i < 4; i++) p.box(0.38, -0.08 + i * 0.035, 0.405, -0.056 + i * 0.035, lh, 0.034, ['#f0c040', '#f4eddc', '#4a94a0', '#e8763f'][i]);
  });
  p.rim(-0.12, -0.12, 0.43, 0.28, lh, 0.016, wh, 0.01);
  // street: market crates, cargo bikes, trees
  p.pave(-0.47, 0.36, 0.47, 0.475, '#cfc4aa');
  for (let i = 0; i < 6; i++) p.box(-0.06 + i * 0.08, 0.36, -0.015 + i * 0.08, 0.385, 0.004, 0.026, '#a87c50', ['#e0503a', '#7fb052', '#f0c040'][i % 3]);
  p.trees([[-0.4, 0.42, 0.45], [-0.2, 0.42, 0.45], [0.06, 0.43, 0.4], [0.3, 0.43, 0.4], [0.44, 0.41, 0.4]]);
});

/** 41. Honeycomb flats: hexagonal concrete balconies stacked like cells across both street faces, some filled with planting, some with bright awning colours. */
const buildHoneycomb = keepColours((lot: Lot): void => {
  const p = pen(lot, 41, TA);
  p.yard('#8ab45c');
  const wh = '#f8f2e2', cs = ['#f0b83a', '#e8803a', '#f6d27a', '#d9603f'], fl = p.by(5, 7, 9), fh = 0.108, b0 = 0.03, H = b0 + fl * fh + 0.03, u1 = 0.36, v1 = 0.12, u0 = -0.42, v0 = -0.4, D = 0.045;
  p.box(u0, v0, u1, v1, 0, H, '#7a6a58', '#b8b0a0');
  const comb = (s: Side, e: number, a: number, b: number, n: number): void => {
    const w = (b - a) / (n + 0.5);
    const P = (t: number, y: number, d: number): [number, number, number] => (s === 0 ? [t, y, e + d] : [e + d, y, t]);
    for (let k = 0; k < fl; k++) {
      for (let i = 0; i < n; i++) {
        const m = a + w * (i + 0.5 + (k % 2) * 0.5), y0 = b0 + k * fh, q = (i * 5 + k * 3) % 7;
        // hexagon corners: bottom point, lower sides, upper sides, top point
        const X: [number, number][] = [[m, y0], [m + w / 2, y0 + fh * 0.28], [m + w / 2, y0 + fh], [m, y0 + fh * 1.28], [m - w / 2, y0 + fh], [m - w / 2, y0 + fh * 0.28]];
        p.pane(s, e, m, w * 0.76, y0 + fh * 0.34, fh * 0.6, null, 0.004);
        for (const [c, d] of [[0, 1], [5, 0], [1, 2], ...(i === 0 ? [[4, 5]] : []), ...(k === fl - 1 ? [[2, 3], [3, 4]] : [])] as [number, number][]) p.strut(P(X[c][0], X[c][1], D * 0.5), P(X[d][0], X[d][1], D * 0.5), Math.abs(X[c][0] - X[d][0]) < 1e-6 ? 0.0055 : 0.0078, wh);
        // balcony front: colour, planting or clear
        const f = (y: number, h: number, c: Col): void => {
          const t0 = m - w / 2 + 0.006, t1 = m + w / 2 - 0.006;
          if (s === 0) p.box(t0, e + D * 0.42, t1, e + D * 0.62, y, h, c);
          else p.box(e + D * 0.42, t0, e + D * 0.62, t1, y, h, c);
        };
        if (q < 4) f(y0 + fh * 0.28, fh * 0.26, cs[q]);
        else if (q === 4) f(y0 + fh * 0.28, fh * 0.34, '#5a9a42');
        else f(y0 + fh * 0.28, fh * 0.1, wh);
      }
    }
  };
  comb(0, v1, u0 + 0.01, u1 - 0.01, p.by(6, 9, 12));
  comb(1, u1, v0 + 0.01, v1 - 0.01, p.by(4, 6, 8));
  // white piers close the half cells at the corner and at both outer ends
  const hu = (u1 - u0 - 0.02) / (p.by(6, 9, 12) + 0.5) / 2, hv = (v1 - v0 - 0.02) / (p.by(4, 6, 8) + 0.5) / 2;
  p.box(u1 - 0.01 - hu, v1 - 0.01 - hv, u1 + 0.031, v1 + 0.031, 0, H + 0.004, wh);
  p.box(u0 - 0.004, v1 - 0.02, u0 + 0.01 + hu, v1 + 0.031, 0, H + 0.004, wh);
  p.box(u1 - 0.02, v0 - 0.004, u1 + 0.031, v0 + 0.01 + hv, 0, H + 0.004, wh);
  p.box(u0 - 0.008, v0 - 0.008, u1 + 0.036, v1 + 0.036, H, 0.02, wh, '#d9ccb0');
  p.rim(u0 - 0.008, v0 - 0.008, u1 + 0.036, v1 + 0.036, H + 0.02, 0.022, wh, 0.018);
  for (const [a, b, c, d] of [[-0.4, -0.05, -0.12, 0.125], [0.11, -0.12, 0.365, 0.125], [-0.1, -0.38, 0.07, -0.2]] as const) p.box(a, b, c, d, H + 0.018, 0.018, wh, '#4a7f3a');
  // hexagonal roof rooms and garden
  for (const [u, v, r, h, c] of [[-0.22, -0.2, 0.11, 0.1, cs[0]], [0.02, -0.1, 0.08, 0.06, cs[1]], [0.18, -0.26, 0.09, 0.13, wh]] as const) {
    const X = ngon(6, r, undefined, u, v);
    p.prism(X, H + 0.02, H + 0.02 + h, c, '#efe6d0');
    if (h > 0.08) p.ringPanes(X, H + 0.036, 0.05, 1, 0.74);
  }
  for (const [u, v] of [[-0.33, 0.04], [-0.2, 0.06], [0.18, 0.04], [0.29, -0.03], [0.29, 0.07], [-0.02, -0.29]] as const) p.dome(u, v, H + 0.03, 0.034, 0.048, '#4f9a40', 8, 3);
  // lobby and hexagon garden beds
  p.box(-0.12, v1 + 0.03, 0.06, v1 + 0.11, 0.096, 0.012, cs[0], wh);
  p.posts(-0.11, v1 + 0.1, 0.05, v1 + 0.1, 2, 0, 0.096, '#5a666c', 0.009);
  p.entry(v1 + 0.002, -0.03, '#33505a');
  p.pave(-0.07, v1 + 0.03, 0.01, 0.475, '#e0d4b6');
  for (const [u, v, c] of [[-0.34, 0.27, '#5fa04a'], [-0.2, 0.37, '#e0b84a'], [-0.36, 0.42, '#c8586a'], [0.14, 0.3, '#4aa8c0'], [0.3, 0.38, '#5fa04a']] as const) p.cyl(u, v, 0, 0.066, 0.016, wh, 0.066, c, 6);
  p.trees([[-0.34, 0.27, 0.4], [0.3, 0.38, 0.45], [0.44, 0.14, 0.4], [0.43, -0.3, 0.45], [0.16, 0.44, 0.35]]);
});

// ============================================================================
// Registry
// ============================================================================
const V: readonly StructureType[] = ['villa'];
const A: readonly StructureType[] = ['apartment'];

/** Yard props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  beijing_siheyuan: 'urn bench birdbath',
  veneto_farm_villa: 'urn hay cart veg barrel',
  walauwa_manor: 'urn well bench',
  shekhawati_painted_haveli: 'urn pots cart',
  cotswold_gabled_manor: 'birdbath bench topiary well',
  thai_teak_cluster_house: 'urn pots fish',
  hausa_relief_compound: 'urn coop crates',
  tea_planters_bungalow: 'parasol bench birdbath',
  bahay_na_bato: 'urn pots bench cart',
  orangery_villa: 'topiary urn birdbath bench',
  stargazers_villa: 'telescope bench birdbath',
  secession_villa: 'lamp topiary bench',
  steamboat_captains_house: 'bench barrel flowers lamp',
  broken_tile_mosaic_villa: 'urn bench pots parasol',
  ravine_bridge_villa: 'rocks planter parasol bbq',
  three_drum_villa: 'planter parasol bike bench',
  pinwheel_court_villa: 'parasol planter bbq rocks',
  folded_roof_villa: 'parasol planter bbq rocks bench',
  upside_down_ziggurat_villa: 'planter parasol bench',
  great_canopy_villa: 'parasol planter bbq',
  thin_shell_vault_villa: 'planter rocks parasol bench',
  sanaa_tower_houses: 'urn crates pots',
  cairo_wikala_lodgings: 'urn crates cart barrel',
  procida_harbour_flats: 'fish barrel crates pots',
  hakka_square_tulou: 'urn wash coop crates',
  atlas_kasbah_towers: 'urn well crates',
  timbered_guild_lodgings: 'barrel cart crates bench',
  town_wall_dwellings: 'well barrel veg wash',
  iron_gallery_model_dwellings: 'wash bins bench pump',
  cotton_mill_lofts: 'bike pallets cafe bins',
  garden_court_flats: 'bench birdbath flowers rack',
  x_plan_brick_flats: 'bench bins rack sandbox',
  casablanca_corner_flats: 'cafe lamp planter vending',
  seafront_grand_apartments: 'parasol lamp bench planter',
  sun_balcony_block: 'planter rack bench sandbox',
  gasholder_ring_flats: 'rack planter bench cafe',
  ziggurat_garden_flats: 'planter bench rack veg',
  three_wing_tower: 'rack planter bench lamp',
  giant_window_block: 'planter bench rack bollards',
  mural_estate: 'swing sandbox bins bench',
  rooftop_farm_block: 'veg crates rack butt',
  honeycomb_flats: 'bench planter rack lamp',
};

export const HOMES3_CATALOG: readonly ResidentialExpansionEntry[] = dressed<ResidentialExpansionEntry>([
  { id: 'beijing_siheyuan', label: 'Beijing Siheyuan', style: 'Northern Chinese Courtyard House', fn: buildSiheyuan, structures: V, minEra: 1 },
  { id: 'veneto_farm_villa', label: 'Veneto Farm Villa', style: 'Palladian (Veneto)', fn: buildVenetoVilla, structures: V, minEra: 1 },
  { id: 'walauwa_manor', label: 'Walauwa Courtyard Manor', style: 'Sri Lankan Walauwa', fn: buildWalauwa, structures: V, minEra: 1 },
  { id: 'shekhawati_painted_haveli', label: 'Shekhawati Painted Haveli', style: 'Rajasthani Haveli', fn: buildHaveli, structures: V, minEra: 1 },
  { id: 'cotswold_gabled_manor', label: 'Cotswold Gabled Manor', style: 'Jacobean Cotswold Stone', fn: buildCotswold, structures: V, minEra: 1 },
  { id: 'thai_teak_cluster_house', label: 'Thai Teak Cluster House', style: 'Central Thai Raised House', fn: buildThaiCluster, structures: V, minEra: 1 },
  { id: 'hausa_relief_compound', label: 'Hausa Relief-Wall Compound', style: 'Hausa Earthen (Kano and Zaria)', fn: buildHausa, structures: V, minEra: 1 },
  { id: 'tea_planters_bungalow', label: 'Tea Estate Bungalow', style: 'Hill-Country Verandah Bungalow', fn: buildTeaBungalow, structures: V, minEra: 2 },
  { id: 'bahay_na_bato', label: 'Bahay na Bato', style: 'Filipino Stone and Timber', fn: buildBahayNaBato, structures: V, minEra: 2 },
  { id: 'orangery_villa', label: 'Orangery Villa', style: 'Neoclassical with Glasshouse', fn: buildOrangery, structures: V, minEra: 2 },
  { id: 'stargazers_villa', label: 'Stargazer\'s Villa', style: 'Victorian with Observatory', fn: buildObservatory, structures: V, minEra: 2 },
  { id: 'secession_villa', label: 'Secession Villa', style: 'Vienna Secession', fn: buildSecession, structures: V, minEra: 3 },
  { id: 'steamboat_captains_house', label: 'Steamboat Captain\'s House', style: 'Mississippi Steamboat Gothic', fn: buildSteamboat, structures: V, minEra: 2 },
  { id: 'broken_tile_mosaic_villa', label: 'Broken-Tile Mosaic Villa', style: 'Catalan Modernisme', fn: buildTrencadis, structures: V, minEra: 3 },
  { id: 'ravine_bridge_villa', label: 'Ravine Bridge Villa', style: 'Contemporary Span House', fn: buildBridgeVilla, structures: V, minEra: 4 },
  { id: 'three_drum_villa', label: 'Three-Drum Villa', style: 'Contemporary Cylinders', fn: buildDrumVilla, structures: V, minEra: 4 },
  { id: 'pinwheel_court_villa', label: 'Pinwheel Court Villa', style: 'Mid-Century Pinwheel Plan', fn: buildPinwheel, structures: V, minEra: 4 },
  { id: 'folded_roof_villa', label: 'Folded-Roof Villa', style: 'Contemporary Folded Plate', fn: buildFoldedRoof, structures: V, minEra: 5 },
  { id: 'upside_down_ziggurat_villa', label: 'Upside-Down Ziggurat Villa', style: 'Contemporary Stepped Overhang', fn: buildInvertedZiggurat, structures: V, minEra: 5 },
  { id: 'great_canopy_villa', label: 'Great-Canopy Villa', style: 'Tropical Contemporary', fn: buildCanopyVilla, structures: V, minEra: 5 },
  { id: 'thin_shell_vault_villa', label: 'Thin-Shell Vault Villa', style: 'Concrete Shell Modern', fn: buildVaultVilla, structures: V, minEra: 4 },
  { id: 'sanaa_tower_houses', label: 'Sana\'a Tower Houses', style: 'Old Sana\'a Brick and Gypsum', fn: buildSanaa, structures: A, minEra: 1 },
  { id: 'cairo_wikala_lodgings', label: 'Cairo Wikala Lodgings', style: 'Mamluk and Ottoman Cairo', fn: buildWikala, structures: A, minEra: 1 },
  { id: 'procida_harbour_flats', label: 'Procida Harbour Stair Flats', style: 'Bay of Naples Vernacular', fn: buildProcida, structures: A, minEra: 1 },
  { id: 'hakka_square_tulou', label: 'Hakka Square Tulou', style: 'Fujian Rammed Earth', fn: buildSquareTulou, structures: A, minEra: 1 },
  { id: 'atlas_kasbah_towers', label: 'Atlas Kasbah Towers', style: 'Amazigh Earthen (Southern Morocco)', fn: buildKasbah, structures: A, minEra: 1 },
  { id: 'timbered_guild_lodgings', label: 'Great Timbered Lodging House', style: 'Lower Saxon Half-Timber', fn: buildGuildLodging, structures: A, minEra: 1 },
  { id: 'town_wall_dwellings', label: 'Homes in the Town Wall', style: 'Medieval European Town Wall', fn: buildTownWall, structures: A, minEra: 1 },
  { id: 'iron_gallery_model_dwellings', label: 'Iron-Gallery Model Dwellings', style: 'Victorian Philanthropic Housing', fn: buildModelDwellings, structures: A, minEra: 2 },
  { id: 'cotton_mill_lofts', label: 'Cotton Mill Lofts', style: 'Industrial Mill Conversion', fn: buildMillLofts, structures: A, minEra: 3 },
  { id: 'garden_court_flats', label: 'Garden-Court Flats', style: 'American Courtyard Apartments', fn: buildGardenCourt, structures: A, minEra: 2 },
  { id: 'x_plan_brick_flats', label: 'X-Plan Brick Flats', style: 'Interwar Brick Expressionism', fn: buildStarFlats, structures: A, minEra: 3 },
  { id: 'casablanca_corner_flats', label: 'Casablanca Corner Flats', style: 'Moroccan Art Deco', fn: buildCasablanca, structures: A, minEra: 3 },
  { id: 'seafront_grand_apartments', label: 'Seafront Grand Apartments', style: 'Riviera Belle Epoque', fn: buildSeafront, structures: A, minEra: 2 },
  { id: 'sun_balcony_block', label: 'Sun-Balcony Block', style: 'Early Modern Health Architecture', fn: buildSunBlock, structures: A, minEra: 3 },
  { id: 'gasholder_ring_flats', label: 'Gasholder Ring Flats', style: 'Industrial Frame Reuse', fn: buildGasholder, structures: A, minEra: 4 },
  { id: 'ziggurat_garden_flats', label: 'Ziggurat Garden Flats', style: 'Contemporary Stepped Terraces', fn: buildZigguratFlats, structures: A, minEra: 4 },
  { id: 'three_wing_tower', label: 'Three-Wing Tower', style: 'Contemporary Y-Plan', fn: buildYTower, structures: A, minEra: 5 },
  { id: 'giant_window_block', label: 'Giant-Window Block', style: 'Contemporary Urban Frame', fn: buildFrameBlock, structures: A, minEra: 5 },
  { id: 'mural_estate', label: 'Mural Estate', style: 'Painted Social Housing', fn: buildMuralEstate, structures: A, minEra: 4 },
  { id: 'rooftop_farm_block', label: 'Rooftop-Farm Block', style: 'Urban Agriculture Housing', fn: buildRoofFarm, structures: A, minEra: 5 },
  { id: 'honeycomb_flats', label: 'Honeycomb Flats', style: 'Contemporary Hexagonal Facade', fn: buildHoneycomb, structures: A, minEra: 5 },
], YARDS);
