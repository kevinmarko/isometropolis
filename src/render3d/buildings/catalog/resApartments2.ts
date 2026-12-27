/**
 * 40 apartment blocks ('apartment'). Registered via this file's RES_APARTMENTS2_CATALOG array.
 *
 * Six Age I vernacular compounds, sixteen Age II philanthropic, mansion and early-modern blocks and eighteen Age III
 * estates and towers. Every builder is its own massing.
 *
 * Invariants (see the 700-design catalog brief): merged vertex-colour batches only, everything inside
 * [-hu + 0.02, hu - 0.02] x [-hv + 0.02, hv - 0.02], zero emissive when dark or boarded, residential window glow in the
 * 0.23..0.88 band, steady lanterns at 2.85, daytime glass via dayGlassTint, fine props in detail(), crowns kept in the
 * far LOD, salts and hash thirds inside 5300-5399.
 */
import {
  FLOOR_H,
  WIN_DAY,
  balconyRow,
  bench,
  detail,
  emitFrontageProp,
  hash01,
  lampPost,
  mix,
  pad,
  parapet,
  pick,
  pitchedRoof,
  rgb,
  shade,
  weatherCol,
  windowedBlock,
  type BlockStyle,
  type Lot,
  type PitchedRoofOpts,
  type RGB,
  type V3,
} from '../kit.ts';
import { WARM_LIT, dayGlassTint, emitLoft, emitStrut, rectRing } from '../world/shared.ts';
import { archFace } from '../heroKit.ts';
import type { ResidentialExpansionEntry } from '../residentialExpansion.ts';
import { dressed, winTrim } from './resTrim.ts';

const Y0 = 0.008;
const LANTERN = rgb('#ffd480');
const WARM_PANE = rgb('#ffcf7a');
const IRON = rgb('#4f5862');
const GREEN = rgb('#5f9a45');
const GREEN_DEEP = rgb('#3f7c35');

interface C {
  lot: Lot;
  f: Lot['f'];
  hu: number;
  hv: number;
  boarded: boolean;
  /** 0 when unpowered or boarded, so nothing below can emit. */
  lit: number;
  wc: (c: RGB) => RGB;
  seed: number;
  rr: (k: number) => number;
  /** Window bay width, scaled so 3x3 lots stay inside the triangle budget. */
  bay: number;
  big: boolean;
  /** 0 on 1x1, 1 on 2x2, 2 on 3x3: extra storeys on larger lots. */
  grow: number;
}

function mk(lot: Lot, prime: number): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const seed = lot.tx * prime + lot.ty * 53;
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB) => weatherCol(lot, c),
    seed,
    rr: (k: number) => hash01(seed + k * 19, k * 31 + 7, 5300 + (k % 50)),
    bay: 0.1 * Math.max(1, lot.hu * 1.3),
    big: lot.hu > 0.75,
    grow: lot.hu > 1.25 ? 2 : lot.hu > 0.75 ? 1 : 0,
  };
}

/** Block style with this file's defaults: no auto cornice, bands, parapet, clutter or doors. */
function blk(c: C, wall: RGB, trim: RGB, roof: RGB, o: Partial<BlockStyle> = {}): BlockStyle {
  return { wall, trim, roof, lit: c.lit, boarded: c.boarded, clutter: false, entrance: false, parapet: false, cornice: false, bands: false, bayW: c.bay, ...o };
}

/** windowedBlock shorthand; returns the roof height. */
function wing(c: C, u0: number, v0: number, u1: number, v1: number, y: number, floors: number, st: BlockStyle, k = 0): number {
  return windowedBlock(c.f, u0, v0, u1, v1, y, floors, st, c.seed + k * 7);
}

/** Steady lantern (2.85 band); a dull unlit box when dark. */
function lantern(c: C, u: number, v: number, y: number, col: RGB = LANTERN): void {
  const f = c.f;
  if (c.lit > 0 && !c.boarded) f.box(f.b.e, u, y, v, 0.018, 0.02, 0.018, col, { e: 2.85 });
  else f.box(f.b.s, u, y, v, 0.018, 0.02, 0.018, rgb('#565c64'));
}

/** One window pane on a vertical plane (residential schedule when powered). */
function pane(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, k: number, day: RGB = WIN_DAY, off = 0.004): void {
  const f = c.f;
  const on = c.lit > 0 && !c.boarded && hash01(c.seed + k * 13, k * 7 + 3, 5352) < c.lit * 0.85;
  if (on) f.face(f.b.e, cu, cv, nu, nv, t0, t1, y0, y1, mix(day, WARM_PANE, 0.1), 0.5 + hash01(c.seed + k, 5, 5353) * 0.3, off);
  else f.face(f.b.s, cu, cv, nu, nv, t0, t1, y0, y1, day, 0, off);
  winTrim(f, cu, cv, nu, nv, t0, t1, y0, y1, off);
}

/** Pitched roof that keeps its eaves inside the footprint it is given plus `overhang`. */
function roofOver(c: C, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB, o: PitchedRoofOpts = {}): number {
  return pitchedRoof(c.f, u0, v0, u1, v1, y, h, col, { overhang: 0.016, ...o, lit: c.lit, seed: c.seed });
}

/** Arched door on a face with outward normal (nu, nv). */
function arch(c: C, cu: number, cv: number, nu: number, nv: number, t: number, hw: number, y0: number, y1: number, col: RGB, off = 0.009): void {
  archFace(c.f, c.f.b.s, cu, cv, nu, nv, t, hw, y0, y1, c.wc(col), 0, off);
}

/** Near-only hedged strip (skipped when boarded). */
function hedge(c: C, u0: number, u1: number, v: number, d = 0.024): void {
  if (c.boarded || u1 - u0 < 0.06) return;
  const f = c.f;
  detail(f, () => {
    f.rbox(f.b.s, u0, v - d / 2, u1, v + d / 2, Y0, 0.022, c.wc(GREEN_DEEP), { top: c.wc(GREEN) });
  });
}

/** Small palm: trunk and a flat crown, near-only. */
function palm(c: C, u: number, v: number, h = 0.11): void {
  const f = c.f;
  detail(f, () => {
    f.cyl(f.b.s, u, Y0, v, 0.007, h, c.wc(rgb('#7a5b3c')), 5, 0.005);
    f.dome(f.b.s, u, Y0 + h, v, 0.038, c.wc(GREEN), 6, 2, 0.5);
  });
}

/** Line of washing across u0..u1 at height y. */
function washing(c: C, u0: number, u1: number, v: number, y: number): void {
  if (c.boarded || u1 - u0 < 0.1) return;
  const f = c.f;
  const cloth = [rgb('#d8483e'), rgb('#f2f0e6'), rgb('#3a7bd5'), rgb('#f2c14e')];
  detail(f, () => {
    f.rbox(f.b.m, u0, v - 0.001, u1, v + 0.001, y + 0.028, 0.002, IRON);
    const n = Math.floor((u1 - u0) / 0.055);
    for (let i = 0; i < n; i++) f.box(f.b.s, u0 + 0.03 + i * 0.055, y, v, 0.028, 0.028, 0.004, cloth[(i + c.seed) % 4]);
  });
}

/** Flat roof that reads as one: a parapet ring with a darker membrane sunk inside it. */
function roofDeck(c: C, u0: number, v0: number, u1: number, v1: number, top: number, wall: RGB, mem: RGB, h = 0.032, th = 0.016): void {
  const f = c.f;
  parapet(f, u0, v0, u1, v1, top, h, th, wall);
  if (u1 - u0 > th * 2 + 0.02 && v1 - v0 > th * 2 + 0.02) f.flat(f.b.s, u0 + th, v0 + th, u1 - th, v1 - th, top + 0.003, mem);
}

/** Stair head with a capping slab and a door. */
function stairHead(c: C, u0: number, v0: number, u1: number, v1: number, top: number, h: number, wall: RGB, cap: RGB): void {
  const f = c.f;
  f.rbox(f.b.s, u0, v0, u1, v1, top, h, wall);
  f.rbox(f.b.s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, top + h - 0.006, 0.016, cap);
  f.face(f.b.s, (u0 + u1) / 2, v1, 0, 1, -0.014, 0.014, top + 0.004, top + Math.min(h - 0.012, 0.056), c.wc(rgb('#3c444c')), 0, 0.002);
}

/** Glazed roof light on a low curb. */
function skylight(c: C, u0: number, v0: number, u1: number, v1: number, top: number, curb: RGB): void {
  const f = c.f;
  const on = c.lit > 0 && !c.boarded;
  f.rbox(f.b.s, u0, v0, u1, v1, top, 0.02, curb);
  f.rbox(f.b.g, u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012, top + 0.02, 0.012, dayGlassTint(c.wc(rgb('#5f879e')), WARM_LIT, on, 0.1), on ? { e: 0.4 } : {});
}

/** Slatted pergola on four posts. */
function pergola(c: C, u0: number, v0: number, u1: number, v1: number, top: number, col: RGB, h = 0.072): void {
  const f = c.f;
  for (const pu of [u0 + 0.006, u1 - 0.006]) for (const pv of [v0 + 0.006, v1 - 0.006]) f.box(f.b.s, pu, top, pv, 0.012, h, 0.012, col);
  const n = Math.max(3, Math.min(8, Math.round((v1 - v0) / 0.042)));
  for (let i = 0; i < n; i++) {
    const v = v0 + (i * (v1 - v0 - 0.012)) / (n - 1);
    f.rbox(f.b.s, u0 - 0.008, v, u1 + 0.008, v + 0.012, top + h, 0.008, col);
  }
}

/** Near-only roof planter. */
function roofPlanter(c: C, u0: number, v0: number, u1: number, v1: number, top: number): void {
  if (c.boarded) return;
  const f = c.f;
  detail(f, () => {
    f.rbox(f.b.s, u0, v0, u1, v1, top, 0.024, c.wc(rgb('#8a5a3c')), { top: c.wc(GREEN) });
  });
}

// ============================================================================
// AGE I (minEra 1): vernacular earth, stone and timber compounds.
// ============================================================================

// Real reference: southern Moroccan ksar villages (Ait Benhaddou): rammed-earth walls, battered corner towers with pale decorated tops. Layout is generic.
function buildKsarTowers(lot: Lot): void {
  const c = mk(lot, 5301);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#d2ab7a')), 0, Y0);
  const earth = c.wc(pick([rgb('#c07a48'), rgb('#b8784e'), rgb('#c98a55')], c.rr(1)));
  const pale = c.wc(rgb('#f0dcb4'));
  const roof = c.wc(rgb('#d8b586'));
  const eu = hu * 0.9, ev = hv * 0.86;
  const tw = Math.min(0.3, hu * 0.4);
  const th = 0.34 + c.grow * 0.09;
  let k = 0;
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      const cu = su * (eu - tw / 2), cv = sv * (ev - tw / 2);
      const t = tw / 2;
      // battered base, straight upper shaft, pale decorated crown with corner merlons
      emitLoft(f, f.b.s, rectRing(cu - t, cv - t, cu + t, cv + t), rectRing(cu - t * 0.8, cv - t * 0.8, cu + t * 0.8, cv + t * 0.8), Y0, Y0 + th * 0.55, earth, earth);
      const s = t * 0.8 - 0.002;
      const top = wing(c, cu - s, cv - s, cu + s, cv + s, Y0 + th * 0.55, 2, blk(c, earth, pale, roof, { wFrac: 0.26, winH: 0.05, floorH: th * 0.2, bayW: s }), k++);
      f.rbox(f.b.s, cu - s - 0.008, cv - s - 0.008, cu + s + 0.008, cv + s + 0.008, top - 0.004, 0.045, pale, { top: earth });
      for (const du of [-s, s]) for (const dv of [-s, s]) f.box(f.b.s, cu + du * 0.86, top + 0.041, cv + dv * 0.86, s * 0.42, 0.045, s * 0.42, pale);
    }
  }
  // curtain wall between the towers, gate in the street side
  const wh = 0.17 + c.grow * 0.03;
  const wall = c.wc(rgb('#b87b4c'));
  const inu = eu - tw, inv = ev - tw;
  f.rbox(f.b.s, -inu, -ev + 0.02, inu, -ev + 0.06, Y0, wh, wall, { top: pale });
  f.rbox(f.b.s, -eu + 0.02, -inv, -eu + 0.06, inv, Y0, wh, wall, { top: pale });
  f.rbox(f.b.s, eu - 0.06, -inv, eu - 0.02, inv, Y0, wh, wall, { top: pale });
  f.rbox(f.b.s, -inu, ev - 0.06, -0.09, ev - 0.02, Y0, wh, wall, { top: pale });
  f.rbox(f.b.s, 0.09, ev - 0.06, inu, ev - 0.02, Y0, wh, wall, { top: pale });
  // gatehouse
  const gt = wing(c, -0.096, ev - 0.11, 0.096, ev - 0.004, Y0, 2, blk(c, earth, pale, roof, { wFrac: 0.3, floorH: wh * 0.62, blind: [0], bayW: 0.08 }), 9);
  parapet(f, -0.096, ev - 0.11, 0.096, ev - 0.004, gt, 0.035, 0.018, pale);
  arch(c, 0, ev - 0.004, 0, 1, 0, 0.05, Y0, Y0 + 0.13, rgb('#4a3020'));
  lantern(c, 0.075, ev + 0.006, Y0 + 0.08);
  // two family houses of different height inside the walls
  const a = wing(c, -inu * 0.82, -inv * 0.9, -0.02, inv * 0.25, Y0, 2 + c.grow, blk(c, shade(earth, 1.06), pale, roof, { wFrac: 0.3, winH: 0.05 }), 12);
  const b = wing(c, 0.04, -inv * 0.6, inu * 0.82, inv * 0.55, Y0, 3 + c.grow, blk(c, shade(earth, 0.96), pale, roof, { wFrac: 0.3, winH: 0.05 }), 15);
  parapet(f, -inu * 0.82, -inv * 0.9, -0.02, inv * 0.25, a, 0.026, 0.014, pale);
  parapet(f, 0.04, -inv * 0.6, inu * 0.82, inv * 0.55, b, 0.026, 0.014, pale);
  palm(c, -inu * 0.4, inv * 0.66, 0.13);
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.cyl(f.b.s, 0.1 + i * 0.035, Y0, inv * 0.75, 0.013, 0.03, c.wc(rgb('#a8603a')), 6, 0.007);
  });
}

// Real reference: Taos Pueblo, New Mexico: multi-family adobe terraces reached by ladders, projecting roof beams. Room layout is generic.
function buildPuebloTerraces(lot: Lot): void {
  const c = mk(lot, 5303);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#d9bc90')), 0, Y0);
  const adobe = c.wc(pick([rgb('#c4875a'), rgb('#b97e56'), rgb('#cc9262')], c.rr(1)));
  const lip = c.wc(rgb('#dca878'));
  const roof = c.wc(rgb('#b88a64'));
  const beam = c.wc(rgb('#6e4a2c'));
  const door = c.wc(rgb('#2f8a9a'));
  const tiers = 3 + c.grow;
  const fh = 0.11;
  const v0 = -hv * 0.86;
  const depth = hv * 1.46;
  let y = Y0;
  for (let t = 0; t < tiers; t++) {
    const v1 = v0 + depth * (1 - t / (tiers + 0.25));
    const u0 = -hu * (0.88 - t * 0.13) + (t % 2 ? 0.05 : 0);
    const u1 = hu * (0.88 - t * 0.17) + (t % 2 ? 0.02 : -0.03);
    const rooms = Math.max(2, (c.big ? 4 : 3) - Math.floor(t / 2));
    const rw = (u1 - u0) / rooms;
    let roofY = y;
    for (let i = 0; i < rooms; i++) {
      const a = u0 + i * rw, b = a + rw;
      // rooms step forward and back so the terrace edge is ragged
      const vf = v1 - ((i + t) % 2 ? 0.06 : 0);
      // every room shares one roof level (the next tier stands on it); the parapet lip varies
      const top = wing(c, a + 0.001, v0 + t * 0.003, b - 0.001, vf, y, 1, blk(c, adobe, lip, roof, { wFrac: 0.3, winH: 0.042, floorH: fh, bayW: Math.max(0.1, rw * 0.5) }), t * 5 + i);
      parapet(f, a + 0.001, v0 + t * 0.003, b - 0.001, vf, top, [0.018, 0.036, 0.046][(i * 2 + t) % 3], 0.016, lip);
      roofY = top;
      const dc = a + rw * (i % 2 ? 0.28 : 0.72);
      f.face(f.b.s, dc, vf, 0, 1, -0.023, 0.023, y + 0.004, y + 0.07, door, 0, 0.0095);
      detail(f, () => {
        for (let q = 0; q < 3; q++) f.box(f.b.s, a + rw * (0.22 + q * 0.28), top - 0.028, vf + 0.014, 0.014, 0.014, 0.026, beam);
      });
    }
    if (t > 0) {
      // ladder from the terrace below, leaning on this tier
      const lu = u0 + (u1 - u0) * (t % 2 ? 0.24 : 0.7);
      const yb = y - fh - 0.02, yt = y + 0.05;
      for (const du of [0, 0.038]) emitStrut(f, f.b.s, [lu + du, yb, v1 + 0.052], [lu + du, yt, v1 + 0.012], 0.004, beam);
      detail(f, () => {
        for (let q = 1; q < 6; q++) f.rbox(f.b.s, lu, v1 + 0.052 - q * 0.0066 - 0.003, lu + 0.038, v1 + 0.052 - q * 0.0066 + 0.003, yb + ((yt - yb) * q) / 6, 0.004, beam);
      });
    }
    y = roofY;
  }
  // beehive ovens and a drying rack in the plaza
  f.dome(f.b.s, -hu * 0.55, Y0, hv * 0.76, 0.05, c.wc(rgb('#b98158')), 8, 3, 1.1);
  f.dome(f.b.s, hu * 0.6, Y0, hv * 0.78, 0.04, c.wc(rgb('#b98158')), 8, 3, 1.1);
  lantern(c, 0, hv * 0.8, Y0 + 0.05);
  detail(f, () => {
    for (const du of [-0.07, 0.07]) f.box(f.b.s, du, Y0, hv * 0.8, 0.008, 0.05, 0.008, beam);
    f.rbox(f.b.s, -0.075, hv * 0.8 - 0.003, 0.075, hv * 0.8 + 0.003, Y0 + 0.042, 0.006, beam);
  });
}

// Real reference: Maharashtrian wada houses of Pune (Vishrambaug Wada): stone plinth, timber galleries, tiled roofs round a court, studded street gate.
function buildPuneWada(lot: Lot): void {
  const c = mk(lot, 5305);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b9ab90')), 0, Y0);
  const lime = c.wc(rgb('#eadcc0'));
  const teak = c.wc(rgb('#7a4a2a'));
  const stone = c.wc(rgb('#8f8578'));
  const tile = c.wc(pick([rgb('#a8462f'), rgb('#b25236')], c.rr(1)));
  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.84, v1 = hv * 0.68;
  const dv = (v1 - v0) * 0.28, du = (u1 - u0) * 0.25;
  const pl = 0.05;
  f.rbox(f.b.s, u0 - 0.03, v0 - 0.03, u1 + 0.03, v1 + 0.03, Y0, pl, stone, { top: shade(stone, 1.15) });
  const y = Y0 + pl;
  const g = c.grow > 1 ? 1 : 0;
  const st = blk(c, lime, teak, tile, { wFrac: 0.62, winH: 0.06, win: rgb('#3d3026') });
  const front = wing(c, u0, v1 - dv, u1, v1, y, 2 + g, st, 1);
  const rear = wing(c, u0, v0, u1, v0 + dv, y, 4 + g, st, 2);
  const left = wing(c, u0, v0 + dv, u0 + du, v1 - dv, y, 3 + g, { ...st, blind: [0, 2] }, 3);
  wing(c, u1 - du, v0 + dv, u1, v1 - dv, y, 3 + g, { ...st, blind: [0, 2] }, 4);
  roofOver(c, u0, v1 - dv, u1, v1, front, 0.09, tile, { kind: 'hip', overhang: 0.03, trim: teak });
  roofOver(c, u0, v0, u1, v0 + dv, rear, 0.11, tile, { kind: 'hip', overhang: 0.03, trim: teak });
  roofOver(c, u0 + 0.004, v0 + dv + 0.04, u0 + du, v1 - dv - 0.04, left + 0.002, 0.07, tile, { kind: 'gable', ridgeU: false, overhang: 0.02, trim: teak, gableWall: lime });
  roofOver(c, u1 - du, v0 + dv + 0.04, u1 - 0.004, v1 - dv - 0.04, left + 0.002, 0.07, tile, { kind: 'gable', ridgeU: false, overhang: 0.02, trim: teak, gableWall: lime });
  // carved timber galleries and posts across every street storey
  const n = Math.max(4, Math.round((u1 - u0) / 0.13));
  for (let k = 1; k < 2 + g; k++) {
    const gy = y + k * FLOOR_H;
    balconyRow(f, u0 + 0.01, u1 - 0.01, v1 + 0.004, gy - 0.004, 0.05, teak, shade(teak, 1.25), false);
    for (let i = 0; i <= n; i++) f.box(f.b.s, u0 + 0.02 + (i / n) * (u1 - u0 - 0.04), gy + 0.02, v1 + 0.046, 0.012, FLOOR_H - 0.03, 0.012, teak);
  }
  f.rbox(f.b.s, u0 + 0.01, v1, u1 - 0.01, v1 + 0.062, y + (2 + g) * FLOOR_H - 0.012, 0.012, shade(tile, 0.9));
  // studded darwaza in a stone frame, with stone steps
  f.rbox(f.b.s, -0.085, v1 + 0.004, -0.06, v1 + 0.026, Y0, 0.17, stone);
  f.rbox(f.b.s, 0.06, v1 + 0.004, 0.085, v1 + 0.026, Y0, 0.17, stone);
  arch(c, 0, v1, 0, 1, 0, 0.056, y, Y0 + 0.165, rgb('#4a2c18'), 0.012);
  f.rbox(f.b.s, -0.07, v1 + 0.03, 0.07, v1 + 0.075, Y0, 0.024, stone);
  lantern(c, -0.11, v1 + 0.02, Y0 + 0.1);
  lantern(c, 0.11, v1 + 0.02, Y0 + 0.1);
  // court: tulsi altar and washing
  const cm = v0 + dv + (v1 - v0 - 2 * dv) / 2;
  f.box(f.b.s, 0, Y0, cm, 0.06, 0.07, 0.06, lime, { top: teak });
  f.dome(f.b.s, 0, Y0 + 0.07, cm, 0.026, c.wc(GREEN), 6, 2, 1.2);
  washing(c, u0 + du + 0.02, u1 - du - 0.02, cm - 0.08, Y0 + 0.2);
}

// Real reference: Iban and Bidayuh longhouses of Sarawak: many family rooms under one roof, open communal veranda, raised on posts.
function buildSarawakLonghouse(lot: Lot): void {
  const c = mk(lot, 5307);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#7f9a58')), 0, Y0);
  const plank = c.wc(rgb('#a0774c'));
  const post = c.wc(rgb('#5e4228'));
  const thatch = c.wc(pick([rgb('#9b8350'), rgb('#8f7a4c'), rgb('#a68d58')], c.rr(1)));
  const bamboo = c.wc(rgb('#d0b878'));
  const u0 = -hu * 0.82, u1 = hu * 0.82;
  const floorY = Y0 + 0.11;
  const houses = c.big ? 2 : 1;
  const span = (hv * 1.72) / houses;
  for (let h = 0; h < houses; h++) {
    const v0 = -hv * 0.86 + h * span;
    const vr = v0 + span * (houses === 1 ? 0.45 : 0.5); // back wall line of the veranda
    const vd = v0 + span * 0.66;
    const v1 = v0 + span * 0.88;
    const np = Math.max(5, Math.round((u1 - u0) / 0.16));
    for (let i = 0; i <= np; i++) {
      const pu = u0 + 0.02 + (i / np) * (u1 - u0 - 0.04);
      for (const pv of [v0 + 0.03, vr, v1 - 0.02]) f.box(f.b.s, pu, Y0, pv, 0.022, floorY - Y0, 0.022, post);
    }
    f.rbox(f.b.s, u0, v0, u1, vd, floorY, 0.022, post, { top: plank });
    f.rbox(f.b.s, u0 + 0.01, vd, u1 - 0.01, v1, floorY + 0.004, 0.012, shade(bamboo, 0.8), { top: bamboo });
    const fl = 1 + (c.grow > 1 ? 1 : 0);
    const top = wing(c, u0 + 0.02, v0 + 0.02, u1 - 0.02, vr, floorY + 0.022, fl, blk(c, plank, post, thatch, { wFrac: 0.36, winH: 0.05, floorH: 0.12 }), h);
    // one roof over rooms and veranda, on veranda posts
    for (let i = 0; i <= np; i += 1) f.box(f.b.s, u0 + 0.025 + (i / np) * (u1 - u0 - 0.05), floorY + 0.022, vd - 0.014, 0.014, top - floorY - 0.024, 0.014, post);
    const rt = roofOver(c, u0 + 0.01, v0 + 0.02, u1 - 0.01, vd - 0.006, top, 0.19, thatch, { kind: 'gable', ridgeU: true, overhang: 0.045, trim: post, gableWall: plank, ridgeCap: false });
    f.rbox(f.b.s, u0 - 0.02, (v0 + vd) / 2 - 0.014, u1 + 0.02, (v0 + vd) / 2 + 0.01, rt - 0.012, 0.02, post);
    for (const s of [-1, 1]) emitStrut(f, f.b.s, [s * (u1 + 0.02), rt - 0.004, (v0 + vd) / 2], [s * (u1 + 0.05), rt + 0.065, (v0 + vd) / 2], 0.007, post);
    // row of family doors along the veranda
    const nd = Math.max(3, Math.round((u1 - u0) / 0.22));
    for (let i = 0; i < nd; i++) {
      const du = u0 + 0.02 + ((i + 0.3) / nd) * (u1 - u0 - 0.04);
      f.rbox(f.b.s, du - 0.02, vr + 0.004, du + 0.02, vr + 0.012, floorY + 0.022, 0.08, shade(post, 1.15));
    }
    lantern(c, u0 + 0.12, vd - 0.04, floorY + 0.09);
    // notched log ladder and woven mats on the drying deck
    emitStrut(f, f.b.s, [u1 * 0.4, Y0 + 0.006, v1 + 0.055], [u1 * 0.4, floorY + 0.014, v1 - 0.006], 0.012, post);
    detail(f, () => {
      for (let i = 0; i < 4; i++) f.rbox(f.b.s, u0 + 0.08 + i * ((u1 - u0 - 0.24) / 3), vd + 0.02, u0 + 0.16 + i * ((u1 - u0 - 0.24) / 3), v1 - 0.02, floorY + 0.017, 0.005, i % 2 ? c.wc(rgb('#b8603c')) : c.wc(rgb('#e0cfa0')));
    });
  }
  palm(c, -hu * 0.9, hv * 0.86, 0.17);
  palm(c, hu * 0.9, hv * 0.84, 0.14);
}

// Real reference: Svaneti (Georgia) villages: tall square stone defence towers beside family houses with wooden balconies and slate roofs.
function buildSvanTowerHouses(lot: Lot): void {
  const c = mk(lot, 5309);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#86a064')), 0, Y0);
  const stone = c.wc(pick([rgb('#c4bba6'), rgb('#bdb29a'), rgb('#ccc3ae')], c.rr(1)));
  const trim = c.wc(rgb('#ded6c2'));
  const slate = c.wc(rgb('#565e66'));
  const wood = c.wc(rgb('#8a5c34'));
  const tower = (u: number, v: number, w: number, h: number, k: number): void => {
    const t = w / 2, s = t * 0.76;
    emitLoft(f, f.b.s, rectRing(u - t, v - t, u + t, v + t), rectRing(u - s, v - s, u + s, v + s), Y0, Y0 + h, stone, stone, 0, false);
    // jettied fighting top with arched openings on every side, then a low gable of slate
    const g = s + 0.016;
    f.rbox(f.b.s, u - g, v - g, u + g, v + g, Y0 + h - 0.006, 0.014, trim);
    f.rbox(f.b.s, u - g + 0.004, v - g + 0.004, u + g - 0.004, v + g - 0.004, Y0 + h + 0.008, 0.09, stone);
    const gi = g - 0.004;
    for (const [nu, nv] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      for (const d of [-0.5, 0.5]) arch(c, u + nu * gi, v + nv * gi, nu, nv, d * gi, gi * 0.26, Y0 + h + 0.028, Y0 + h + 0.078, rgb('#2c2a28'), 0.003);
    }
    roofOver(c, u - gi, v - gi, u + gi, v + gi, Y0 + h + 0.098, 0.06, slate, { kind: 'gable', ridgeU: k % 2 === 0, overhang: 0.018, gableWall: stone });
    for (let i = 1; i <= 2; i++) pane(c, u, v + t - ((t - s) * i) / 3, 0, 1, -0.012, 0.012, Y0 + (h * i) / 3, Y0 + (h * i) / 3 + 0.042, k * 3 + i, WIN_DAY, 0.006);
  };
  const tw = 0.21 + c.grow * 0.04;
  tower(-hu * 0.52, -hv * 0.42, tw, 0.58 + c.grow * 0.14, 0);
  tower(hu * 0.56, -hv * 0.56, tw * 0.92, 0.45 + c.grow * 0.1, 1);
  if (c.big) tower(hu * 0.1, -hv * 0.7, tw * 0.8, 0.7 + c.grow * 0.08, 2);
  const house = (u0: number, v0: number, u1: number, v1: number, fl: number, ridgeU: boolean, k: number): void => {
    const top = wing(c, u0, v0, u1, v1, Y0, fl, blk(c, shade(stone, 0.96), wood, slate, { wFrac: 0.34, winH: 0.05 }), k);
    balconyRow(f, u0 + 0.02, u1 - 0.02, v1 + 0.004, Y0 + (fl - 1) * FLOOR_H + 0.004, 0.055, wood, shade(wood, 0.8), false);
    for (const pu of [u0 + 0.03, (u0 + u1) / 2, u1 - 0.03]) f.box(f.b.s, pu, Y0, v1 + 0.05, 0.012, (fl - 1) * FLOOR_H, 0.012, wood);
    roofOver(c, u0, v0, u1, v1 + 0.02, top, 0.09, slate, { kind: 'gable', ridgeU, overhang: 0.035, trim: wood, gableWall: wood });
    arch(c, (u0 + u1) / 2 - 0.06, v1, 0, 1, 0, 0.026, Y0, Y0 + 0.075, rgb('#4a3020'));
  };
  house(-hu * 0.82, -hv * 0.08, -hu * 0.04, hv * 0.46, 3 + (c.grow > 1 ? 1 : 0), true, 4);
  house(hu * 0.16, -hv * 0.22, hu * 0.8, hv * 0.3, 2 + (c.big ? 1 : 0), false, 6);
  lantern(c, hu * 0.02, hv * 0.52, Y0 + 0.06);
  detail(f, () => {
    f.rbox(f.b.s, -hu * 0.9, hv * 0.78, -hu * 0.1, hv * 0.8, Y0, 0.03, shade(stone, 0.9));
    f.rbox(f.b.s, hu * 0.12, hv * 0.78, hu * 0.9, hv * 0.8, Y0, 0.03, shade(stone, 0.9));
    f.tree(hu * 0.62, hv * 0.62, 0.1, c.rr(4), false, Y0);
  });
}

// Real reference: London galleried coaching inns (the George Inn, Southwark): tiers of open timber galleries round a yard. Plan is generic.
function buildGalleriedYard(lot: Lot): void {
  const c = mk(lot, 5311);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#a89e8c')), 0, Y0);
  const plaster = c.wc(rgb('#efe4cc'));
  const beam = c.wc(rgb('#5a3b26'));
  const tile = c.wc(rgb('#9c4a34'));
  const brick = c.wc(rgb('#b0644a'));
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.82, v1 = hv * 0.76;
  const d = (u1 - u0) * 0.27, db = (v1 - v0) * 0.28;
  const fl = 3 + c.grow;
  const st = blk(c, plaster, beam, tile, { wFrac: 0.5, winH: 0.055 });
  const back = wing(c, u0, v0, u1, v0 + db, Y0, fl + 1, st, 1);
  const lt = wing(c, u0, v0 + db, u0 + d, v1, Y0, fl, { ...st, blind: [2] }, 2);
  wing(c, u1 - d, v0 + db, u1, v1, Y0, fl, { ...st, blind: [2] }, 3);
  roofOver(c, u0 + 0.004, v0, u1 - 0.004, v0 + db, back, 0.12, tile, { kind: 'gable', ridgeU: true, overhang: 0.02, gableWall: plaster, trim: beam });
  for (const [a, b] of [[u0, u0 + d], [u1 - d, u1]]) roofOver(c, a + 0.004, v0 + db + 0.03, b - 0.004, v1, lt, 0.11, tile, { kind: 'gable', ridgeU: false, overhang: 0.018, gableWall: plaster, trim: beam });
  // timber studs on the street gables
  for (const a of [u0, u1 - d]) {
    const n = 4;
    for (let i = 0; i <= n; i++) f.face(f.b.s, a + 0.006 + (i / n) * (d - 0.012), v1, 0, 1, -0.006, 0.006, Y0 + 0.03, lt - 0.004, beam, 0, 0.0095);
    for (let k = 1; k <= fl - 1; k++) f.face(f.b.s, a + d / 2, v1, 0, 1, -d / 2 + 0.004, d / 2 - 0.004, Y0 + k * FLOOR_H - 0.006, Y0 + k * FLOOR_H + 0.006, beam, 0, 0.0095);
  }
  // galleries round the three yard faces
  for (let k = 1; k < fl; k++) {
    const y = Y0 + k * FLOOR_H - 0.002;
    balconyRow(f, u0 + d + 0.052, u1 - d - 0.052, v0 + db + 0.004, y, 0.052, beam, shade(beam, 1.35), false, 0);
    balconyRow(f, v0 + db + 0.004, v1 - 0.02, u0 + d + 0.004, y, 0.046, beam, shade(beam, 1.35), false, 1);
    balconyRow(f, v0 + db + 0.004, v1 - 0.02, u1 - d - 0.004, y, 0.046, beam, shade(beam, 1.35), false, 3);
  }
  for (const s of [-1, 1]) {
    const pu = s < 0 ? u0 + d + 0.046 : u1 - d - 0.046;
    for (let i = 0; i < 4; i++) f.box(f.b.s, pu, Y0, v0 + db + 0.07 + (i / 3) * (v1 - v0 - db - 0.1), 0.014, (fl - 1) * FLOOR_H + 0.02, 0.014, beam);
    f.box(f.b.s, s * (u1 - d / 2), back - 0.06, v0 + db * 0.5, 0.06, 0.2, 0.06, brick);
  }
  arch(c, 0, v0 + db, 0, 1, 0, 0.05, Y0, Y0 + 0.095, rgb('#3c2a1c'));
  lantern(c, 0.08, v0 + db + 0.02, Y0 + 0.08);
  // hanging sign over the yard entrance and a handcart
  f.box(f.b.s, u0 + d + 0.02, Y0, v1 + 0.03, 0.012, 0.19, 0.012, beam);
  f.rbox(f.b.s, u0 + d + 0.026, v1 + 0.024, u0 + d + 0.09, v1 + 0.036, Y0 + 0.17, 0.008, beam);
  f.rbox(f.b.s, u0 + d + 0.038, v1 + 0.026, u0 + d + 0.082, v1 + 0.034, Y0 + 0.115, 0.05, c.wc(rgb('#2f6a50')));
  detail(f, () => {
    const cv = v0 + db + (v1 - v0 - db) * 0.55;
    f.box(f.b.s, 0.02, Y0 + 0.022, cv, 0.07, 0.024, 0.1, c.wc(rgb('#a5713f')));
    for (const s of [-1, 1]) f.hcylU(f.b.s, 0.02 + s * 0.039 - 0.004, 0.02 + s * 0.039 + 0.004, cv, Y0 + 0.022, 0.022, beam, 8);
  });
}

// ============================================================================
// AGE II (minEra 2-3): philanthropic estates, porch houses, courtyard and early-modern blocks.
// ============================================================================

// Real reference: Peabody Trust estates, London (1860s-90s): yellow stock brick blocks with a pale banded base round a paved yard.
function buildPeabodyYard(lot: Lot): void {
  const c = mk(lot, 5313);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#8e8c86')), 0, Y0);
  const stock = c.wc(pick([rgb('#d2b478'), rgb('#c8a96c'), rgb('#d8bc84')], c.rr(1)));
  const pale = c.wc(rgb('#efe8d6'));
  const slate = c.wc(rgb('#59626c'));
  const red = c.wc(rgb('#9c4a38'));
  const fl = 5 + c.grow;
  const st = blk(c, stock, pale, slate, { wFrac: 0.42, winH: 0.06, win: rgb('#3c4a58') });
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.86;
  const d = hu * 0.5;
  const dv = hv * 0.46;
  const blocks: Array<[number, number, number, number, number]> = [
    [-hu * 0.56, v0, hu * 0.56, v0 + dv, fl],
    [u0, v0 + dv + 0.04, u0 + d, hv * 0.82, fl - 1],
    [u1 - d, v0 + dv + 0.04, u1, hv * 0.82, fl - 1],
  ];
  blocks.forEach(([a, b, e, g, n], i) => {
    const top = wing(c, a, b, e, g, Y0, n, st, i);
    // banded pale base course and string below the drying attic
    f.rbox(f.b.s, a - 0.008, b - 0.008, e + 0.008, g + 0.008, Y0 + 0.028, 0.09, pale);
    f.rbox(f.b.s, a - 0.012, b - 0.012, e + 0.012, g + 0.012, top - 0.008, 0.02, red);
    // open drying-loft attic set back under a shallow hip
    const at = wing(c, a + 0.025, b + 0.025, e - 0.025, g - 0.025, top + 0.012, 1, blk(c, stock, red, slate, { wFrac: 0.66, winH: 0.052, win: rgb('#26282c'), lit: c.lit * 0.5 }), i + 10);
    roofOver(c, a + 0.02, b + 0.02, e - 0.02, g - 0.02, at, 0.07, slate, { kind: 'hip', overhang: 0.02 });
    // pedimented centre gable on the yard front
    const um = (a + e) / 2, hw = (e - a) * 0.2;
    f.rbox(f.b.s, um - hw, g - 0.04, um + hw, g + 0.014, top + 0.012, 0.148, stock);
    f.prismU(f.b.s, um - hw - 0.012, um + hw + 0.012, g - 0.046, g + 0.022, top + 0.16, 0.05, pale, pale);
    pane(c, um, g + 0.014, 0, 1, -hw * 0.45, hw * 0.45, top + 0.05, top + 0.11, i + 30);
    arch(c, um, g, 0, 1, 0, 0.034, Y0, Y0 + 0.115, rgb('#33302c'), 0.012);
  });
  lantern(c, -hu * 0.56 + 0.02, v0 + dv + 0.02, Y0 + 0.13);
  detail(f, () => {
    lampPost(f, 0, hv * 0.3, Y0, 0.09, c.lit > 0);
    f.cyl(f.b.s, 0, Y0, hv * 0.62, 0.03, 0.02, pale, 8, 0.03);
    f.tree(0, hv * 0.62, 0.11, c.rr(3), false, Y0 + 0.02);
  });
  washing(c, -d * 0.6, d * 0.6, v0 + dv + 0.07, Y0 + 0.1);
}

// Real reference: Godin's Familistere, Guise (France, 1860s-70s): brick courtyard dwellings whose courts are roofed in glass.
function buildFamilistereAtrium(lot: Lot): void {
  const c = mk(lot, 5315);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b3aa98')), 0, Y0);
  const brick = c.wc(pick([rgb('#b4553c'), rgb('#aa4c36')], c.rr(1)));
  const trim = c.wc(rgb('#efe2c8'));
  const slate = c.wc(rgb('#4f5864'));
  const iron = c.wc(rgb('#e8e4d8'));
  const fl = 4 + c.grow;
  const st = blk(c, brick, trim, slate, { wFrac: 0.44, winH: 0.065 });
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.82, v1 = hv * 0.62;
  const d = (u1 - u0) * 0.22, dv = (v1 - v0) * 0.22;
  const top = wing(c, u0, v1 - dv, u1, v1, Y0, fl, st, 1);
  wing(c, u0, v0, u1, v0 + dv, Y0, fl, st, 2);
  wing(c, u0, v0 + dv, u0 + d, v1 - dv, Y0, fl, { ...st, blind: [0, 2] }, 3);
  wing(c, u1 - d, v0 + dv, u1, v1 - dv, Y0, fl, { ...st, blind: [0, 2] }, 4);
  for (const [a, b, e, g] of [[u0, v1 - dv, u1, v1], [u0, v0, u1, v0 + dv]]) {
    roofOver(c, a, b + 0.006, e, g - 0.006, top, 0.075, slate, { kind: 'hip', overhang: 0.016 });
  }
  for (const a of [u0 + 0.006, u1 - d + 0.006]) roofOver(c, a, v0 + dv + 0.03, a + d - 0.012, v1 - dv - 0.03, top, 0.06, slate, { kind: 'gable', ridgeU: false, overhang: 0.006, gableWall: brick });
  // the great glazed roof over the court, lifted clear on an iron clerestory
  const gu0 = u0 + d - 0.02, gu1 = u1 - d + 0.02, gv0 = v0 + dv - 0.02, gv1 = v1 - dv + 0.02;
  const gy = top + 0.085;
  for (const pu of [gu0 + 0.008, gu1 - 0.008]) for (const pv of [gv0 + 0.008, gv1 - 0.008]) f.box(f.b.s, pu, top, pv, 0.016, gy - top, 0.016, iron);
  const glass = dayGlassTint(c.wc(rgb('#8fc4d0')), WARM_LIT, c.lit > 0, 0.14);
  const e = c.lit > 0 ? 0.32 : 0;
  const um = (gu0 + gu1) / 2, ry = gy + 0.11;
  f.quad(f.b.g, [gu0, gy, gv1], [um, ry, gv1], [um, ry, gv0], [gu0, gy, gv0], glass, e);
  f.quad(f.b.g, [um, ry, gv1], [gu1, gy, gv1], [gu1, gy, gv0], [um, ry, gv0], glass, e);
  f.tri(f.b.g, [gu0, gy, gv1], [gu1, gy, gv1], [um, ry, gv1], glass, e);
  f.tri(f.b.g, [gu1, gy, gv0], [gu0, gy, gv0], [um, ry, gv0], glass, e);
  emitStrut(f, f.b.s, [um, ry + 0.006, gv0], [um, ry + 0.006, gv1], 0.008, iron);
  detail(f, () => {
    for (let i = 0; i <= 4; i++) {
      const v = gv0 + (i / 4) * (gv1 - gv0);
      emitStrut(f, f.b.s, [gu0, gy + 0.006, v], [um, ry + 0.006, v], 0.004, iron);
      emitStrut(f, f.b.s, [um, ry + 0.006, v], [gu1, gy + 0.006, v], 0.004, iron);
    }
  });
  // central clock pediment and doorway on the street front
  f.rbox(f.b.s, -0.11, v1 - 0.04, 0.11, v1 + 0.02, Y0, top - Y0 + 0.09, brick, { top: trim });
  f.prismU(f.b.s, -0.125, 0.125, v1 - 0.046, v1 + 0.028, top + 0.098, 0.055, trim, trim);
  f.face(f.b.s, 0, v1 + 0.02, 0, 1, -0.035, 0.035, top + 0.012, top + 0.082, trim, 0, 0.004);
  if (c.lit > 0) f.face(f.b.e, 0, v1 + 0.02, 0, 1, -0.022, 0.022, top + 0.025, top + 0.069, rgb('#fff0c0'), 2.6, 0.007);
  for (let k = 1; k < fl; k++) pane(c, 0, v1 + 0.02, 0, 1, -0.06, 0.06, Y0 + k * FLOOR_H + 0.02, Y0 + k * FLOOR_H + 0.085, 40 + k);
  arch(c, 0, v1 + 0.02, 0, 1, 0, 0.05, Y0, Y0 + 0.11, rgb('#3a2a20'), 0.006);
  lantern(c, 0.085, v1 + 0.032, Y0 + 0.08);
  hedge(c, u0, -0.14, hv * 0.8);
  hedge(c, 0.14, u1, hv * 0.8);
  detail(f, () => {
    for (const s of [-1, 1]) f.tree(s * hu * 0.56, hv * 0.82, 0.09, c.rr(5), false, Y0);
  });
}

// Real reference: Boundary Estate, Shoreditch (1890s): banded Arts-and-Crafts brick blocks facing a raised garden with a bandstand (Arnold Circus).
function buildBoundaryBandedBlocks(lot: Lot): void {
  const c = mk(lot, 5317);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#a7a294')), 0, Y0);
  const red = c.wc(rgb('#b65b40'));
  const cream = c.wc(rgb('#e8d2a4'));
  const tile = c.wc(pick([rgb('#7d5a48'), rgb('#6d5a50')], c.rr(1)));
  const fl = 4 + c.grow;
  const st = blk(c, red, cream, tile, { wFrac: 0.46, winH: 0.06 });
  const block = (u0: number, v0: number, u1: number, v1: number, n: number, ridgeU: boolean, k: number): void => {
    const top = wing(c, u0, v0, u1, v1, Y0, n, st, k);
    for (let i = 1; i < n; i++) f.rbox(f.b.s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0 + i * FLOOR_H - 0.008, 0.016, cream);
    roofOver(c, u0, v0, u1, v1, top, 0.13, tile, { kind: 'gable', ridgeU, overhang: 0.014, gableWall: red, dormers: ridgeU ? 2 : 0 });
    // tall cross gable breaking the eaves
    if (ridgeU) {
      const um = u0 + (u1 - u0) * 0.3, w = Math.min(0.2, (u1 - u0) * 0.3);
      f.rbox(f.b.s, um - w / 2, v1 - 0.05, um + w / 2, v1 + 0.016, top - 0.004, 0.13, red);
      f.rbox(f.b.s, um - w / 2 - 0.004, v1 - 0.046, um + w / 2 + 0.004, v1 + 0.02, top + 0.056, 0.016, cream);
      f.gable(f.b.s, um, top + 0.128, v1 - 0.03, w + 0.014, 0.11, 0.09, tile, false, 0.008);
      pane(c, um, v1 + 0.016, 0, 1, -w * 0.28, w * 0.28, top + 0.08, top + 0.12, k + 20);
    }
    arch(c, u0 + (u1 - u0) * 0.72, v1, 0, 1, 0, 0.032, Y0, Y0 + 0.085, rgb('#2f5040'));
  };
  block(-hu * 0.86, -hv * 0.84, hu * 0.86, -hv * 0.36, fl, true, 1);
  block(-hu * 0.86, -hv * 0.22, -hu * 0.34, hv * 0.8, fl - 1, false, 2);
  // raised circular garden and bandstand
  const cu = hu * 0.32, cv = hv * 0.34, r = Math.min(hu, hv) * 0.4;
  f.cyl(f.b.s, cu, Y0, cv, r, 0.03, cream, 12, r * 0.94, c.wc(rgb('#7fa45c')));
  f.cyl(f.b.s, cu, Y0 + 0.03, cv, r * 0.66, 0.03, red, 12, r * 0.6, c.wc(rgb('#8db368')));
  const by = Y0 + 0.06;
  for (const [du, dv] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) f.box(f.b.s, cu + du * r * 0.24, by, cv + dv * r * 0.24, 0.012, 0.075, 0.012, c.wc(rgb('#f0ece0')));
  f.hip(f.b.s, cu, by + 0.075, cv, r * 0.72, r * 0.72, 0.065, c.wc(rgb('#3f7f6e')));
  lantern(c, cu, cv, by + 0.04);
  detail(f, () => {
    for (const [du, dv] of [[0.8, 0.2], [-0.2, 0.82], [0.62, -0.62]]) f.tree(cu + du * r, cv + dv * r, 0.1, c.rr(6), false, Y0 + 0.03);
  });
}

// Real reference: Chicago courtyard apartments (1910s-20s): U-shaped brick three-flats round a street-facing court, sun parlours on the wing ends.
function buildChicagoCourtyard(lot: Lot): void {
  const c = mk(lot, 5319);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#aaa597')), 0, Y0);
  const brick = c.wc(pick([rgb('#c28454'), rgb('#a85c3c'), rgb('#b97a4c')], c.rr(1)));
  const stone = c.wc(rgb('#eee4cc'));
  const roof = c.wc(rgb('#8c8880'));
  const fl = 3 + c.grow;
  const st = blk(c, brick, stone, roof, { wFrac: 0.56, winH: 0.062 });
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.84, v1 = hv * 0.72;
  const d = (u1 - u0) * 0.3, db = (v1 - v0) * 0.34;
  const cren = (a: number, b: number, e: number, g: number, top: number): void => {
    parapet(f, a, b, e, g, top, 0.035, 0.022, brick);
    for (const [pu, pv] of [[a + 0.022, g - 0.011], [e - 0.022, g - 0.011], [(a + e) / 2, g - 0.011]]) f.box(f.b.s, pu, top + 0.035, pv, 0.042, 0.02, 0.026, stone);
  };
  const bt = wing(c, u0, v0, u1, v0 + db, Y0, fl, st, 1);
  cren(u0, v0, u1, v0 + db, bt);
  for (const [a, b] of [[u0, u0 + d], [u1 - d, u1]]) {
    const top = wing(c, a, v0 + db + 0.002, b, v1, Y0, fl, { ...st, blind: [2] }, a < 0 ? 2 : 3);
    cren(a, v0 + db + 0.002, b, v1, top);
    // stacked sun parlours: a glassy bay on each wing end
    const um = (a + b) / 2, w = d * 0.66;
    wing(c, um - w / 2, v1 + 0.004, um + w / 2, v1 + 0.062, Y0, fl - 1, blk(c, stone, shade(stone, 0.9), roof, { wFrac: 0.82, winH: 0.068, bayW: w / 3, blind: [2] }), a < 0 ? 4 : 5);
  }
  // court: lawn, walk, lamps and the main doorway
  f.rbox(f.b.s, u0 + d + 0.02, v0 + db + 0.05, -0.04, v1 + 0.03, Y0, 0.006, c.wc(rgb('#7fa45c')));
  f.rbox(f.b.s, 0.04, v0 + db + 0.05, u1 - d - 0.02, v1 + 0.03, Y0, 0.006, c.wc(rgb('#7fa45c')));
  f.rbox(f.b.s, -0.06, v0 + db, 0.06, v0 + db + 0.014, Y0, 0.14, stone);
  arch(c, 0, v0 + db + 0.014, 0, 1, 0, 0.034, Y0, Y0 + 0.105, rgb('#3c2c20'), 0.004);
  lantern(c, -0.085, v0 + db + 0.02, Y0 + 0.08);
  lantern(c, 0.085, v0 + db + 0.02, Y0 + 0.08);
  detail(f, () => {
    for (const s of [-1, 1]) {
      f.box(f.b.s, s * 0.05, Y0, v1 + 0.04, 0.026, 0.06, 0.026, brick, { top: stone });
      f.tree(s * (u1 - d) * 0.6, v0 + db + (v1 - v0 - db) * 0.55, 0.1, c.rr(3), false, Y0);
    }
    lampPost(f, 0, hv * 0.5, Y0, 0.085, c.lit > 0);
  });
}

// Real reference: New England triple-deckers (Boston, Worcester): timber three-family houses with stacked front porches.
function buildTripleDeckerPorches(lot: Lot): void {
  const c = mk(lot, 5321);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#88a266')), 0, Y0);
  const cols = [rgb('#7fa6b8'), rgb('#d8b25c'), rgb('#a85a50'), rgb('#88a884'), rgb('#cfd2d4')];
  const white = c.wc(rgb('#f4f1e6'));
  const dark = c.wc(rgb('#5a5f66'));
  const tar = c.wc(rgb('#6c6a68'));
  const brick = c.wc(rgb('#9a5744'));
  const path = c.wc(rgb('#b9b2a2'));
  // detached narrow houses with side yards; larger lots take a second row behind
  const per = c.grow > 1 ? 5 : c.big ? 4 : 2;
  const w = (hu * 1.78) / per;
  const hw = Math.min(0.31, w * 0.69);
  const off = c.seed % cols.length;
  const rows: Array<[number, number]> = [];
  if (c.big) {
    const d = Math.min(0.7, hv * 0.62);
    const fv = hv * 0.6;
    rows.push([fv - d - 0.26 - d, fv - d - 0.26], [fv - d, fv]);
  } else rows.push([-hv * 0.82, hv * 0.42]);
  rows.forEach(([rv0, rv1], r) => {
    const front = r === rows.length - 1;
    for (let i = 0; i < per; i++) {
      const k0 = i + r * per;
      const u0 = -hu * 0.89 + i * w + (w - hw) / 2, u1 = u0 + hw;
      const um = (u0 + u1) / 2;
      const wall = c.wc(cols[(off + k0 * 2) % cols.length]);
      const v0 = rv0, v1 = rv1 - (i % 2) * 0.045;
      const fl = 3;
      const top = wing(c, u0, v0, u1, v1, Y0, fl, blk(c, wall, white, dark, { wFrac: 0.44, winH: 0.062, bayW: 0.125 }), k0);
      const kind = (k0 + c.seed) % 4;
      if (kind === 1) roofOver(c, u0, v0, u1, v1, top, 0.13, dark, { kind: 'gable', ridgeU: false, gableWall: wall, trim: white });
      else if (kind === 3) {
        roofOver(c, u0, v0, u1, v1, top, 0.11, c.wc(rgb('#8d4f42')), { kind: 'hip', trim: white });
        f.rbox(f.b.s, um + 0.05, v0 + 0.08, um + 0.09, v0 + 0.12, top + 0.02, 0.12, brick);
      } else {
        // bracketed cornice around a sunken tar roof, a stair head, a skylight and chimneys
        roofDeck(c, u0 - 0.015, v0 - 0.012, u1 + 0.015, v1 + 0.018, top - 0.004, white, tar, 0.028, 0.026);
        const sh = kind === 0 ? u0 + 0.025 : u1 - 0.115;
        stairHead(c, sh, v0 + 0.05, sh + 0.09, v0 + 0.17, top, 0.072, wall, dark);
        if (v1 - v0 > 0.4) skylight(c, um - 0.05, v0 + (v1 - v0) * 0.52, um + 0.05, v0 + (v1 - v0) * 0.72, top + 0.003, white);
        const ch = kind === 0 ? u1 - 0.05 : u0 + 0.02;
        f.rbox(f.b.s, ch, v1 - 0.12, ch + 0.03, v1 - 0.08, top, 0.085, brick, { top: dark });
      }
      // three stacked front porches with posts and rails
      const pd = 0.1, pu0 = u0 + 0.008, pu1 = u1 - 0.008;
      for (let k = 0; k <= fl; k++) {
        const y = Y0 + 0.02 + k * FLOOR_H;
        f.rbox(f.b.s, pu0, v1, pu1, v1 + pd, y, 0.014, white);
        if (k < fl) {
          for (const pu of [pu0 + 0.012, pu1 - 0.012]) f.box(f.b.s, pu, y + 0.014, v1 + pd - 0.012, 0.014, FLOOR_H - 0.014, 0.014, white);
          if (k > 0) f.rbox(f.b.s, pu0 + 0.022, v1 + pd - 0.011, pu1 - 0.022, v1 + pd - 0.005, y + 0.034, 0.008, white);
          f.rbox(f.b.s, pu0 + 0.03, v1 + 0.004, pu0 + 0.066, v1 + 0.01, y + 0.014, 0.068, dark);
        }
      }
      f.gable(f.b.s, (pu0 + pu1) / 2, Y0 + 0.034 + fl * FLOOR_H, v1 + pd / 2, pu1 - pu0 - 0.01, pd - 0.008, 0.045, dark, false, 0.006);
      // wooden front steps
      for (let st = 0; st < 2; st++) f.rbox(f.b.s, pu0 + 0.02, v1 + pd + st * 0.022, pu0 + 0.08, v1 + pd + (st + 1) * 0.022, Y0, 0.02 - st * 0.009, white);
      if (front) {
        if (i === 0 || c.big) lantern(c, pu0 + 0.1, v1 + 0.02, Y0 + 0.08);
        hedge(c, pu0 + 0.11, u1, hv * (c.big ? 0.86 : 0.76));
      }
    }
    // side-yard paths in the gaps between houses
    detail(f, () => {
      for (let i = 1; i < per; i++) {
        const gu = -hu * 0.89 + i * w;
        f.flat(f.b.s, gu - 0.022, rv0, gu + 0.022, rv1, Y0 + 0.002, path);
      }
    });
  });
  detail(f, () => {
    f.tree(-hu * 0.86, hv * 0.8, 0.09, c.rr(2), false, Y0);
    f.tree(hu * 0.86, hv * 0.8, 0.1, c.rr(3), false, Y0);
  });
}

// Real reference: Montreal plexes (Plateau Mont-Royal): flats reached by outdoor iron staircases from the street, each with its own painted cornice.
function buildMontrealStairPlex(lot: Lot): void {
  const c = mk(lot, 5323);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#aca89d')), 0, Y0);
  const walls = [rgb('#b0533c'), rgb('#c9b9a0'), rgb('#8e4438'), rgb('#c47a52')];
  const paints = [rgb('#2f7d6a'), rgb('#3a62b0'), rgb('#d6a22c'), rgb('#7a3a7e')];
  const stone = c.wc(rgb('#e6ddca'));
  const n = c.grow > 1 ? 5 : c.big ? 4 : 2;
  const w = (hu * 1.78) / n;
  const off = c.seed % 4;
  for (let i = 0; i < n; i++) {
    const u0 = -hu * 0.89 + i * w + 0.001, u1 = -hu * 0.89 + (i + 1) * w - 0.001;
    const wall = c.wc(walls[(off + i) % 4]);
    const paint = c.wc(paints[(off + i * 3 + 1) % 4]);
    const v1 = hv * 0.26;
    const fl = 3 + (c.big && i % 2 ? 1 : 0);
    // front flats, then a narrower rear annex that leaves a light court beside each plex
    const vm = v1 - Math.min(0.66, (v1 + hv * 0.82) * 0.64);
    const tar = c.wc([rgb('#66646a'), rgb('#a9a8a2'), rgb('#7d5f52')][(c.seed + i) % 3]);
    const st = blk(c, wall, stone, c.wc(rgb('#8a8680')), { wFrac: 0.44, winH: 0.064 });
    const top = wing(c, u0, vm, u1, v1, Y0, fl, st, i);
    const ru0 = i % 2 ? u0 + w * 0.36 : u0 + 0.01, ru1 = i % 2 ? u1 - 0.01 : u1 - w * 0.36;
    const low = wing(c, ru0, -hv * 0.82, ru1, vm, Y0, fl - 1, st, i + 9);
    roofDeck(c, ru0, -hv * 0.82, ru1, vm, low, wall, tar, 0.026, 0.012);
    skylight(c, ru0 + 0.04, -hv * 0.82 + 0.04, ru0 + 0.11, -hv * 0.82 + 0.11, low + 0.003, stone);
    washing(c, i % 2 ? u0 + 0.01 : ru1 + 0.01, i % 2 ? ru0 - 0.01 : u1 - 0.01, (vm - hv * 0.82) / 2, Y0 + 0.12);
    roofDeck(c, u0, vm, u1, v1 - 0.03, top, wall, tar, 0.03, 0.012);
    const shu = i % 2 ? u1 - 0.13 : u0 + 0.035;
    stairHead(c, shu, vm + 0.035, shu + 0.09, vm + 0.12, top, 0.07, wall, stone);
    if ((i + c.seed) % 2 === 0) {
      // timber roof terrace
      const tu0 = u0 + w * 0.2, tu1 = u1 - w * 0.2, tv0 = v1 - Math.min(0.24, (v1 - vm) * 0.55), tv1 = v1 - 0.06;
      f.flat(f.b.s, tu0, tv0, tu1, tv1, top + 0.006, c.wc(rgb('#b98a55')));
      pergola(c, tu0 + 0.01, tv0 + 0.01, tu1 - 0.01, tv1 - 0.01, top + 0.006, c.wc(rgb('#8a5f38')), 0.062);
    } else {
      const su0 = i % 2 ? u0 + 0.05 : u1 - 0.14;
      skylight(c, su0, v1 - 0.17, su0 + 0.09, v1 - 0.08, top + 0.003, stone);
      f.rbox(f.b.s, (u0 + u1) / 2 - 0.015, vm + 0.16, (u0 + u1) / 2 + 0.015, vm + 0.2, top, 0.08, c.wc(rgb('#8e4438')), { top: stone });
    }
    // ornate false mansard or bracketed cornice, alternating
    f.rbox(f.b.s, u0 + 0.004, v1 - 0.03, u1 - 0.004, v1 + 0.026, top - 0.014, 0.038, paint, { top: shade(paint, 0.85) });
    if (i % 2 === 0) f.prismU(f.b.s, u0 + w * 0.22, u1 - w * 0.22, v1 - 0.03, v1 + 0.02, top + 0.024, 0.075, paint, paint);
    // balcony at the second floor and the outside stair that reaches it
    const by = Y0 + FLOOR_H + 0.004;
    f.rbox(f.b.s, u0 + 0.012, v1, u1 - 0.012, v1 + 0.085, by, 0.012, paint);
    const dir = i % 2 ? -1 : 1;
    const su = (u0 + u1) / 2 - dir * w * 0.24;
    const tu = (u0 + u1) / 2 + dir * w * 0.22;
    const foot: V3 = [su, Y0 + 0.022, hv * 0.8];
    const knee: V3 = [su + (tu - su) * 0.35, by * 0.55, v1 + 0.26];
    const head: V3 = [tu, by + 0.006, v1 + 0.088];
    const seg = (a: V3, b: V3): void => {
      emitStrut(f, f.b.s, a, b, 0.018, IRON);
      detail(f, () => emitStrut(f, f.b.m, [a[0] + 0.02 * dir, a[1] + 0.05, a[2]], [b[0] + 0.02 * dir, b[1] + 0.05, b[2]], 0.004, IRON));
    };
    seg(foot, knee);
    seg(knee, head);
    for (const pu of [u0 + 0.02, u1 - 0.02]) f.box(f.b.s, pu, Y0, v1 + 0.075, 0.012, by - Y0, 0.012, IRON);
    f.rbox(f.b.s, u0 + 0.018, v1 + 0.075, u1 - 0.018, v1 + 0.081, by + 0.038, 0.007, IRON);
    f.rbox(f.b.s, tu - 0.022, v1 + 0.004, tu + 0.022, v1 + 0.012, by + 0.012, 0.075, paint);
    f.rbox(f.b.s, su - 0.022, v1 + 0.004, su + 0.022, v1 + 0.012, Y0 + 0.004, 0.075, paint);
    if (i === 0 || (c.big && i === 2)) lantern(c, tu + 0.04, v1 + 0.018, by + 0.06);
  }
  detail(f, () => {
    for (let i = 0; i < n; i++) emitFrontageProp(f, -hu * 0.89 + (i + 0.78) * w, hv * 0.84, Y0, 'planter');
  });
}

// Real reference: La Boca conventillos, Buenos Aires: corrugated-iron tenements painted in leftover ship paint round a patio, outside stairs.
function buildBocaConventillo(lot: Lot): void {
  const c = mk(lot, 5325);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#9a9284')), 0, Y0);
  const paints = [rgb('#d9483b'), rgb('#eab82e'), rgb('#2f6fb5'), rgb('#3d9a6a'), rgb('#e2822c'), rgb('#63b4c4')];
  const white = c.wc(rgb('#f3efe2'));
  const zinc = c.wc(rgb('#a8adb0'));
  const rust = c.wc(rgb('#a0583a'));
  const off = c.seed % 6;
  const col = (i: number): RGB => c.wc(paints[(off + i) % 6]);
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.84;
  const dv = hv * 0.5, d = hu * 0.5;
  /** A tin section: painted block with vertical corrugation ribs and a mono-pitch tin roof. */
  const tin = (a: number, b: number, e: number, g: number, fl: number, i: number, roofCol: RGB, h: number): void => {
    const top = wing(c, a, b, e, g, Y0, fl, blk(c, col(i), white, zinc, { wFrac: 0.36, winH: 0.058, floorH: h, bayW: c.bay * 1.15 }), i);
    detail(f, () => {
      const rib = shade(col(i), 0.82);
      for (let x = a + 0.012; x < e - 0.008; x += 0.034) f.face(f.b.s, x, g, 0, 1, -0.004, 0.004, Y0 + 0.03, top - 0.004, rib, 0, 0.002);
    });
    const um = (a + e) / 2;
    f.gable(f.b.s, um, top + 0.002, (b + g) / 2, e - a - 0.012, g - b - 0.012, 0.035 + (i % 2) * 0.03, roofCol, i % 2 === 0, 0.012);
  };
  const n = c.big ? 4 : 3;
  const w = (u1 - u0) / n;
  for (let i = 0; i < n; i++) tin(u0 + i * w + 0.001, v0 - (i % 2) * 0.008, u0 + (i + 1) * w - 0.001, v0 + dv, 2 + (i === 1 ? 1 : 0) + c.grow, i, i % 2 ? rust : zinc, 0.11 + (i % 3) * 0.006);
  tin(u0, v0 + dv + 0.03, u0 + d, hv * 0.5, 2 + c.grow, 3, rust, 0.112);
  tin(u1 - d * 0.86, v0 + dv + 0.03, u1, hv * 0.66, 2 + (c.big ? 1 : 0), 5, zinc, 0.118);
  // upper walkway round the patio, its posts, and a steep timber stair
  const wy = Y0 + 0.14;
  const wood = c.wc(rgb('#7a5a3a'));
  f.rbox(f.b.s, u0 + d, v0 + dv, u1 - d * 0.86, v0 + dv + 0.07, wy, 0.012, wood);
  f.rbox(f.b.s, u0 + d + 0.004, v0 + dv + 0.064, u1 - d * 0.86 - 0.004, v0 + dv + 0.07, wy + 0.048, 0.008, col(1));
  for (let i = 0; i <= 3; i++) f.box(f.b.s, u0 + d + 0.012 + (i / 3) * (u1 - d * 0.86 - u0 - d - 0.024), Y0, v0 + dv + 0.064, 0.012, wy + 0.048 - Y0, 0.012, wood);
  const sx = u0 + d + 0.05;
  emitStrut(f, f.b.s, [sx, Y0 + 0.028, v0 + dv + 0.3], [sx, wy, v0 + dv + 0.08], 0.022, col(2));
  washing(c, u0 + d + 0.02, u1 - d * 0.86 - 0.02, v0 + dv + 0.16, Y0 + 0.18);
  lantern(c, 0.06, v0 + dv + 0.09, wy + 0.07);
  detail(f, () => {
    f.cyl(f.b.s, 0.05, Y0, v0 + dv + 0.24, 0.022, 0.038, rust, 8, 0.022);
    emitFrontageProp(f, u0 + d * 0.5, hv * 0.7, Y0, 'cafe');
    lampPost(f, hu * 0.12, hv * 0.78, Y0, 0.09, c.lit > 0);
  });
}

// Real reference: Tel Aviv White City (1930s Bauhaus): white blocks on pilotis, curved balcony bands, a vertical "thermometer" stair window.
function buildTelAvivBauhaus(lot: Lot): void {
  const c = mk(lot, 5327);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#cbbd98')), 0, Y0);
  const white = c.wc(rgb('#f5f2e8'));
  const shadow = c.wc(rgb('#d9d4c4'));
  const roof = c.wc(rgb('#cfc8b4'));
  const fl = 4 + c.grow;
  const u0 = -hu * 0.78, u1 = hu * 0.7, v0 = -hv * 0.76, v1 = hv * 0.4;
  const base = Y0 + 0.1;
  for (const pu of [u0 + 0.04, u0 + (u1 - u0) * 0.33, u0 + (u1 - u0) * 0.66, u1 - 0.04]) for (const pv of [v0 + 0.05, v1 - 0.03]) f.box(f.b.s, pu, Y0, pv, 0.028, base - Y0, 0.028, shadow);
  f.rbox(f.b.s, -0.09, v0 + 0.1, 0.09, v1 - 0.1, Y0, base - Y0 - 0.002, shadow);
  const top = wing(c, u0, v0, u1, v1, base, fl, blk(c, white, shadow, roof, { wFrac: 0.72, winH: 0.046 }), 1);
  /** Rounded balcony footprint bulging out of the street face, open against the wall. */
  const bow = (a: number, b: number, depth: number, grow: number): Array<[number, number]> => {
    const r = Math.min(depth, (b - a) * 0.3);
    return [
      [a - grow, v1 - 0.004], [b + grow, v1 - 0.004], [b + grow, v1 + depth - r], [b - r * 0.3 + grow * 0.7, v1 + depth - r * 0.3 + grow * 0.7],
      [b - r, v1 + depth + grow], [a + r, v1 + depth + grow], [a + r * 0.3 - grow * 0.7, v1 + depth - r * 0.3 + grow * 0.7], [a - grow, v1 + depth - r],
    ];
  };
  const su = u0 + (u1 - u0) * 0.62;
  for (let k = 0; k < fl; k++) {
    const y = base + k * FLOOR_H - 0.006;
    for (const [a, b, depth] of [[u0 + 0.02, su - 0.07, 0.14], [su + 0.07, u1 - 0.008, 0.08]]) {
      emitLoft(f, f.b.s, bow(a, b, depth, 0), bow(a, b, depth, 0), y, y + 0.014, white, white);
      if (k < fl) emitLoft(f, f.b.s, bow(a, b, depth, 0.004), bow(a, b, depth, 0.004), y + 0.0141, y + 0.04, shade(white, 0.95), shadow);
    }
  }
  // stair tower with the tall strip window
  f.rbox(f.b.s, su - 0.058, v1, su + 0.058, v1 + 0.04, base, top - base + 0.08, white, { top: shadow });
  const lit = c.lit > 0;
  f.rbox(f.b.g, su - 0.022, v1 + 0.04, su + 0.022, v1 + 0.046, base + 0.03, top - base + 0.01, dayGlassTint(c.wc(rgb('#557f98')), WARM_LIT, lit, 0.14), lit ? { e: 0.45 } : {});
  detail(f, () => {
    for (let k = 1; k <= fl; k++) f.rbox(f.b.s, su - 0.026, v1 + 0.046, su + 0.026, v1 + 0.05, base + k * FLOOR_H - 0.006, 0.01, white);
  });
  // sunken roof broken into bays: set-back penthouse, pergola terrace, roof light, wash house
  const mem = c.wc(rgb('#9c9a90'));
  roofDeck(c, u0, v0, u1, v1, top, white, mem, 0.028, 0.016);
  const nc = c.grow > 1 ? 3 : 2, nr = c.big ? 2 : 1;
  const cw = (u1 - u0 - 0.06) / nc, rd = (v1 - v0 - 0.06) / nr;
  const bays = [0, 1, 2, 3, 1, 0];
  for (let r = 0; r < nr; r++) {
    for (let i = 0; i < nc; i++) {
      const idx = r * nc + i;
      const a0 = u0 + 0.03 + i * cw, a1 = a0 + cw, p = v0 + 0.03 + r * rd, q = p + rd;
      const kind = bays[idx % 6];
      if (kind === 0) {
        const pv1 = p + rd * 0.62;
        const ph = wing(c, a0 + 0.02, p + 0.02, a1 - 0.03, pv1, top, 1, blk(c, white, shadow, roof, { wFrac: 0.6, winH: 0.05 }), idx + 3);
        roofDeck(c, a0 + 0.02, p + 0.02, a1 - 0.03, pv1, ph, white, mem, 0.022, 0.012);
        f.rbox(f.b.s, a0 + 0.02, pv1, a1 - 0.03, pv1 + 0.05, ph - 0.022, 0.01, white);
        roofPlanter(c, a0 + 0.04, q - 0.07, a1 - 0.06, q - 0.04, top);
      } else if (kind === 1) {
        f.flat(f.b.s, a0 + 0.025, p + 0.025, a1 - 0.025, q - 0.025, top + 0.006, c.wc(rgb('#c69a6a')));
        pergola(c, a0 + 0.05, p + 0.05, a1 - 0.05, p + rd * 0.68, top + 0.006, white);
        roofPlanter(c, a0 + 0.05, q - 0.08, a1 - 0.05, q - 0.05, top + 0.006);
      } else if (kind === 2) {
        // walled light well: its floor sits just above the membrane
        parapet(f, a0 + cw * 0.14, p + rd * 0.14, a1 - cw * 0.14, q - rd * 0.14, top, 0.042, 0.018, white);
        f.flat(f.b.s, a0 + cw * 0.14 + 0.018, p + rd * 0.14 + 0.018, a1 - cw * 0.14 - 0.018, q - rd * 0.14 - 0.018, top + 0.006, c.wc(rgb('#5d6468')));
        skylight(c, a0 + cw * 0.3, p + rd * 0.3, a1 - cw * 0.3, q - rd * 0.3, top + 0.006, white);
      } else {
        stairHead(c, a0 + 0.04, p + 0.04, a0 + 0.17, p + 0.16, top, 0.075, white, shadow);
        for (let k = 0; k < 3; k++) {
          const hu0 = a0 + 0.04 + k * (cw - 0.08) / 3;
          f.rbox(f.b.s, hu0, q - 0.16, hu0 + 0.07, q - 0.09, top + 0.014, 0.012, c.wc(rgb('#38485a')));
          f.cyl(f.b.s, hu0 + 0.035, top, q - 0.19, 0.024, 0.048, white, 8, 0.024, shadow);
        }
      }
    }
  }
  arch(c, su, v1 + 0.046, 0, 1, 0, 0.026, Y0, Y0 + 0.085, rgb('#2c4050'), 0.004);
  f.rbox(f.b.s, su - 0.07, v1 + 0.046, su + 0.07, v1 + 0.11, base - 0.014, 0.01, white);
  lantern(c, su + 0.05, v1 + 0.05, Y0 + 0.06);
  hedge(c, u0, su - 0.1, hv * 0.82, 0.04);
  palm(c, u1 - 0.02, hv * 0.76, 0.16);
  palm(c, -hu * 0.5, -hv * 0.86, 0.14);
}

// Real reference: Heliopolis, Cairo (1900s-20s): sand-coloured apartment blocks with deep arcades, arched loggias, timber eaves and domed corners.
function buildHeliopolisArcades(lot: Lot): void {
  const c = mk(lot, 5329);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#c2b08a')), 0, Y0);
  const sand = c.wc(pick([rgb('#e0bd86'), rgb('#dab27c'), rgb('#e5c794')], c.rr(1)));
  const trim = c.wc(rgb('#f4e6c4'));
  const wood = c.wc(rgb('#6d4a2c'));
  const dome = c.wc(rgb('#c9905a'));
  const shadow = c.wc(rgb('#5c4632'));
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.82, v1 = hv * 0.52;
  const fl = 4 + c.grow;
  const gH = 0.13;
  const st = blk(c, sand, trim, dome, { wFrac: 0.34, winH: 0.066 });
  // street and garden ranges with lower side ranges, leaving an open light court
  const dv = v1 - v0;
  const cf = v1 - dv * 0.37, cb = v0 + dv * 0.27;
  const ds = Math.min(0.42, (u1 - u0) * 0.2);
  const top = wing(c, u0, cf, u1, v1, Y0 + gH, fl - 1, st, 1);
  const back = wing(c, u0, v0, u1, cb, Y0 + gH, fl - 1, st, 2);
  const lowL = wing(c, u0, cb, u0 + ds, cf, Y0 + gH, fl - 2, st, 3);
  wing(c, u1 - ds, cb, u1, cf, Y0 + gH, fl - 2, st, 4);
  const tile = c.wc(rgb('#a4613f'));
  const courts: Array<[number, number]> = [];
  if (c.big) {
    const mw = ds * 0.8;
    const mid = wing(c, -mw / 2, cb, mw / 2, cf, Y0 + gH, fl - 2, st, 5);
    roofDeck(c, -mw / 2, cb, mw / 2, cf, mid, sand, tile);
    skylight(c, -0.05, (cb + cf) / 2 - 0.07, 0.05, (cb + cf) / 2 + 0.07, mid + 0.003, trim);
    courts.push([u0 + ds, -mw / 2], [mw / 2, u1 - ds]);
  } else courts.push([u0 + ds, u1 - ds]);
  for (const [a, b] of courts) {
    const um = (a + b) / 2, vm = (cb + cf) / 2;
    f.flat(f.b.s, a + 0.012, cb + 0.012, b - 0.012, cf - 0.012, Y0 + gH + 0.0015, c.wc(rgb('#d9c9a4')));
    f.cyl(f.b.s, um, Y0 + gH, vm, 0.045, 0.028, trim, 8, 0.045, c.wc(rgb('#4d8fa6')));
    palm(c, um - Math.min(0.12, (b - a) * 0.3), vm, gH + 0.14);
  }
  // open ground arcade: piers, round arches and a shaded back wall
  f.rbox(f.b.s, u0, v0, u1, v1 - 0.09, Y0, gH, sand);
  const n = Math.max(4, Math.round((u1 - u0) / 0.19));
  const bw = (u1 - u0) / n;
  for (let i = 0; i <= n; i++) {
    const pu = u0 + i * bw;
    f.rbox(f.b.s, Math.max(u0, pu - 0.018), v1 - 0.034, Math.min(u1, pu + 0.018), v1 + 0.02, Y0, gH, sand, { top: trim });
  }
  for (let i = 0; i < n; i++) arch(c, u0 + (i + 0.5) * bw, v1 - 0.09, 0, 1, 0, bw * 0.3, Y0, Y0 + 0.11, rgb('#5c4632'), 0.003);
  f.rbox(f.b.s, u0 - 0.01, v1 - 0.04, u1 + 0.01, v1 + 0.03, Y0 + gH - 0.014, 0.024, trim);
  // central arched loggias, one tier per floor
  const lw = (u1 - u0) * 0.4;
  f.rbox(f.b.s, -lw / 2, v1, lw / 2, v1 + 0.03, Y0 + gH + 0.01, (fl - 1) * FLOOR_H + 0.04, trim, { top: dome });
  const na = Math.max(2, Math.round(lw / 0.15));
  for (let k = 0; k < fl - 1; k++) {
    for (let i = 0; i < na; i++) {
      const tc = -lw / 2 + ((i + 0.5) / na) * lw;
      const y = Y0 + gH + 0.018 + k * FLOOR_H;
      const on = c.lit > 0 && !c.boarded && hash01(c.seed + k * 9 + i, 3, 5355) < c.lit * 0.6;
      archFace(f, on ? f.b.e : f.b.s, tc, v1 + 0.03, 0, 1, 0, (lw / na) * 0.33, y, y + 0.085, on ? mix(shadow, WARM_PANE, 0.12) : shadow, on ? 0.45 : 0, 0.004);
    }
    balconyRow(f, -lw / 2 - 0.006, lw / 2 + 0.006, v1 + 0.03, Y0 + gH + 0.008 + k * FLOOR_H, 0.028, wood, shade(wood, 1.3), false);
  }
  // timber eave on the street front; terracotta roofs sunk inside parapets
  f.rbox(f.b.s, u0 - 0.03, v1 - 0.004, u1 + 0.03, v1 + 0.05, top - 0.022, 0.016, wood, { top: dome });
  roofDeck(c, u0, cf, u1, v1, top, sand, tile, 0.034, 0.02);
  roofDeck(c, u0, v0, u1, cb, back, sand, tile, 0.034, 0.02);
  roofDeck(c, u0, cb, u0 + ds, cf, lowL, sand, tile);
  roofDeck(c, u1 - ds, cb, u1, cf, lowL, sand, tile);
  pergola(c, u0 + 0.035, cb + 0.04, u0 + ds - 0.035, cf - 0.04, lowL + 0.003, wood, 0.062);
  skylight(c, u1 - ds + 0.05, cb + 0.05, u1 - 0.05, cf - 0.05, lowL + 0.003, trim);
  const pw = Math.min(0.3, (u1 - u0) * 0.16);
  pergola(c, -pw / 2, cf + 0.035, pw / 2, v1 - 0.04, top + 0.003, wood, 0.065);
  for (const hx of c.big ? [u0 + 0.05, -0.06, u1 - 0.17] : [u0 + 0.05, u1 - 0.17]) {
    stairHead(c, hx, v0 + 0.045, hx + 0.12, v0 + 0.14, back, 0.07, sand, trim);
    f.dome(f.b.s, hx + 0.06, back + 0.08, v0 + 0.092, 0.045, dome, 8, 3, 1);
  }
  if (c.big) {
    // long ranges: skylights, small domed stair heads and tubbed plants between the pergola and towers
    for (const side of [-1, 1]) {
      const inner = pw / 2 + 0.11, outer = u1 - Math.min(0.22, hu * 0.3) - 0.11;
      const n = Math.max(1, Math.round((outer - inner) / 0.3));
      for (let i = 0; i <= n; i++) {
        const x = side * (inner + ((outer - inner) * i) / n);
        if (i % 2 === 0) skylight(c, x - 0.06, cf + (v1 - cf) * 0.3, x + 0.06, cf + (v1 - cf) * 0.64, top + 0.003, trim);
        else {
          stairHead(c, x - 0.055, cf + 0.07, x + 0.055, cf + 0.18, top, 0.07, sand, trim);
          f.dome(f.b.s, x, top + 0.08, cf + 0.125, 0.042, dome, 8, 3, 1);
        }
        roofPlanter(c, x - 0.08, v1 - 0.085, x + 0.08, v1 - 0.055, top);
      }
      const bx = side * u1 * 0.45;
      skylight(c, bx - 0.09, v0 + (cb - v0) * 0.34, bx + 0.09, v0 + (cb - v0) * 0.66, back + 0.003, trim);
    }
  }
  // corner towers under ribbed domes
  const tw = Math.min(0.22, hu * 0.3);
  for (const [a, b] of [[u0 - 0.008, u0 + tw], [u1 - tw, u1 + 0.008]]) {
    const um = (a + b) / 2;
    const tt = wing(c, a, v1 - tw, b, v1 + 0.008, top, 1, blk(c, sand, trim, dome, { wFrac: 0.56, winH: 0.07, floorH: 0.12, bayW: tw / 2 }), a < 0 ? 6 : 7);
    f.rbox(f.b.s, a - 0.012, v1 - tw - 0.012, b + 0.012, v1 + 0.02, tt - 0.006, 0.02, trim);
    f.cyl(f.b.s, um, tt + 0.014, v1 - tw / 2 + 0.004, tw * 0.42, 0.035, sand, 8, tw * 0.42, trim);
    f.dome(f.b.s, um, tt + 0.049, v1 - tw / 2 + 0.004, tw * 0.4, dome, 8, 3, 1.2);
    detail(f, () => f.cyl(f.b.m, um, tt + 0.048 + tw * 0.46, v1 - tw / 2 + 0.004, 0.004, 0.035, c.wc(rgb('#d7b14a')), 4, 0.001));
  }
  lantern(c, 0, v1 + 0.03, Y0 + 0.098);
  palm(c, -hu * 0.62, hv * 0.8, 0.17);
  palm(c, hu * 0.62, hv * 0.8, 0.17);
}

// Real reference: Kotelnicheskaya Embankment Building, Moscow (1938-52): stepped central tower with spire, lower wings, pale stone on a dark base.
function buildStalinSpireResidences(lot: Lot): void {
  const c = mk(lot, 5331);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#9a958a')), 0, Y0);
  const stone = c.wc(rgb('#e4d3b0'));
  const trim = c.wc(rgb('#f5ecd4'));
  const granite = c.wc(rgb('#96594a'));
  const green = c.wc(rgb('#5f8a78'));
  const st = blk(c, stone, trim, green, { wFrac: 0.4, winH: 0.062, piers: true });
  const u1 = hu * 0.9;
  const tw = hu * 0.34, td = hv * 0.4;
  const wl = 5 + c.grow;
  // two wings stepping down, set forward of the tower
  for (const s of [-1, 1]) {
    const a = s < 0 ? -u1 : tw + 0.004, b = s < 0 ? -tw - 0.004 : u1;
    const top = wing(c, a, -hv * 0.4, b, hv * 0.34, Y0, wl, st, s + 2);
    f.rbox(f.b.s, a - 0.006, -hv * 0.4 - 0.006, b + 0.006, hv * 0.34 + 0.006, Y0 + 0.028, 0.08, granite);
    parapet(f, a, -hv * 0.4, b, hv * 0.34, top, 0.034, 0.02, trim);
    // end pavilion with a little spire
    const ea = s < 0 ? -u1 + 0.01 : u1 - 0.17, eb = ea + 0.16;
    const pt = wing(c, ea, hv * 0.04, eb, hv * 0.34 - 0.012, top, 1, blk(c, stone, trim, green, { wFrac: 0.4, winH: 0.06, bayW: 0.06 }), s + 8);
    f.hip(f.b.s, (ea + eb) / 2, pt, (hv * 0.04 + hv * 0.34 - 0.012) / 2, 0.17, hv * 0.3, 0.07, green);
    f.cyl(f.b.m, (ea + eb) / 2, pt + 0.07, (hv * 0.04 + hv * 0.34 - 0.012) / 2, 0.006, 0.08, trim, 4, 0.001);
  }
  // central tower in diminishing tiers
  const t1 = wing(c, -tw, -td, tw, td, Y0, wl + 4, st, 4);
  f.rbox(f.b.s, -tw - 0.008, -td - 0.008, tw + 0.008, td + 0.008, Y0 + 0.028, 0.1, granite);
  parapet(f, -tw, -td, tw, td, t1, 0.03, 0.018, trim);
  for (const du of [-tw + 0.02, tw - 0.02]) for (const dv of [-td + 0.02, td - 0.02]) {
    f.box(f.b.s, du, t1, dv, 0.038, 0.09, 0.038, stone, { top: trim });
    f.cyl(f.b.s, du, t1 + 0.09, dv, 0.022, 0.07, green, 4, 0);
  }
  const t2 = wing(c, -tw * 0.66, -td * 0.7, tw * 0.66, td * 0.7, t1, 2, st, 5);
  parapet(f, -tw * 0.66, -td * 0.7, tw * 0.66, td * 0.7, t2, 0.026, 0.016, trim);
  const t3 = wing(c, -tw * 0.38, -td * 0.42, tw * 0.38, td * 0.42, t2, 1, blk(c, stone, trim, green, { wFrac: 0.5, winH: 0.075, floorH: 0.13, bayW: tw * 0.25 }), 6);
  const r = Math.min(tw * 0.38, td * 0.42) * 0.8;
  f.cyl(f.b.s, 0, t3, 0, r, 0.07, trim, 8, r * 0.86, trim);
  f.cyl(f.b.s, 0, t3 + 0.07, 0, r * 0.7, 0.16, green, 8, r * 0.12);
  f.cyl(f.b.m, 0, t3 + 0.23, 0, 0.008, 0.1, trim, 4, 0.004);
  if (c.lit > 0) f.box(f.b.e, 0, t3 + 0.33, 0, 0.026, 0.026, 0.026, rgb('#ff5a3c'), { e: 2.7 });
  else f.box(f.b.s, 0, t3 + 0.33, 0, 0.026, 0.026, 0.026, c.wc(rgb('#a8483a')));
  // grand arched portal and forecourt
  f.rbox(f.b.s, -0.1, td, 0.1, td + 0.07, Y0, 0.19, stone, { top: trim });
  arch(c, 0, td + 0.07, 0, 1, 0, 0.058, Y0, Y0 + 0.16, rgb('#3c2c24'), 0.005);
  lantern(c, -0.085, td + 0.08, Y0 + 0.1);
  lantern(c, 0.085, td + 0.08, Y0 + 0.1);
  hedge(c, -u1, -0.16, hv * 0.7, 0.05);
  hedge(c, 0.16, u1, hv * 0.7, 0.05);
}

// Real reference: Centro Habana solares (Havana): colonnaded street portico, tall shuttered doors, iron balconies and rooftop add-on rooms.
function buildHavanaPortico(lot: Lot): void {
  const c = mk(lot, 5333);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#a8a294')), 0, Y0);
  const paints = [rgb('#6fbfb4'), rgb('#efb0a0'), rgb('#f0d274'), rgb('#9db8e0'), rgb('#b6d29a')];
  const white = c.wc(rgb('#f4efe0'));
  const shutter = c.wc(rgb('#2f6a58'));
  const roof = c.wc(rgb('#b8a890'));
  const off = c.seed % 5;
  const n = c.big ? 3 : 2;
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.82, v1 = hv * 0.46;
  const w = (u1 - u0) / n;
  const pd = 0.11, ph = 0.17;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * w + 0.001, b = u0 + (i + 1) * w - 0.001;
    const wall = c.wc(paints[(off + i * 2) % 5]);
    const fl = 2 + ((i + c.seed) % 2) + (c.grow > 1 ? 1 : 0);
    const fh = 0.13;
    const top = wing(c, a, v0, b, v1, Y0 + ph, fl, blk(c, wall, white, roof, { wFrac: 0.3, winH: 0.096, floorH: fh, win: rgb('#2a4a44'), bayW: c.bay * 1.2 }), i);
    f.rbox(f.b.s, a, v0, b, v1, Y0, ph, shade(wall, 0.9));
    // portico columns carrying the first floor out over the pavement
    const roofPd = v1 + pd;
    f.rbox(f.b.s, a, v1, b, roofPd, Y0 + ph - 0.022, 0.034, white, { top: roof });
    for (const pu of [a + 0.03, (a + b) / 2, b - 0.03]) {
      f.cyl(f.b.s, pu, Y0, roofPd - 0.022, 0.016, ph - 0.034, white, 6, 0.012);
      f.box(f.b.s, pu, Y0 + ph - 0.034, roofPd - 0.022, 0.038, 0.012, 0.038, white);
    }
    for (const pu of [a + w * 0.3, b - w * 0.3]) f.rbox(f.b.s, pu - 0.028, v1 + 0.004, pu + 0.028, v1 + 0.012, Y0 + 0.008, 0.118, shutter);
    for (let k = 0; k < fl; k++) balconyRow(f, a + 0.02, b - 0.02, v1 + 0.004, Y0 + ph + 0.012 + k * fh, 0.038, white, IRON, k % 2 === 0);
    parapet(f, a, v0, b, v1, top, i % 2 ? 0.05 : 0.032, 0.02, white);
    // barbacoa: a small self-built room on the roof
    if (i !== 1) {
      const rm = wing(c, a + 0.05, v0 + 0.05, a + w * 0.6, v0 + 0.23, top, 1, blk(c, c.wc(paints[(off + i * 2 + 1) % 5]), white, roof, { wFrac: 0.3, winH: 0.045, floorH: 0.085, bayW: 0.1 }), i + 9);
      f.rbox(f.b.s, a + 0.035, v0 + 0.035, a + w * 0.6 + 0.02, v0 + 0.25, rm + 0.002, 0.01, c.wc(rgb('#8a8f94')));
    }
    lantern(c, (a + b) / 2, roofPd - 0.05, Y0 + ph - 0.05);
  }
  washing(c, u0 + 0.1, u1 - 0.1, -0.06, Y0 + ph + 2 * 0.13 + 0.11);
  detail(f, () => {
    emitFrontageProp(f, -hu * 0.4, hv * 0.84, Y0, 'cafe');
    emitFrontageProp(f, hu * 0.45, hv * 0.84, Y0, 'bench');
  });
}

// Real reference: Nikiszowiec, Katowice (1908-19): dark-red brick perimeter blocks with red-painted window surrounds and arched passages.
function buildNikiszowiecArches(lot: Lot): void {
  const c = mk(lot, 5335);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#8f8c80')), 0, Y0);
  const brick = c.wc(pick([rgb('#8a5142'), rgb('#7f4a3e'), rgb('#94584a')], c.rr(1)));
  const red = c.wc(rgb('#d8432f'));
  const tile = c.wc(rgb('#b0543a'));
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.86, v1 = hv * 0.78;
  const d = (u1 - u0) * 0.22, dv = (v1 - v0) * 0.24;
  const fl = 3 + c.grow;
  const st = blk(c, brick, red, tile, { wFrac: 0.48, winH: 0.064, win: rgb('#3a4652') });
  const top = wing(c, u0, v1 - dv, u1, v1, Y0, fl, st, 1);
  wing(c, u0, v0, u1, v0 + dv, Y0, fl, st, 2);
  wing(c, u0, v0 + dv, u0 + d, v1 - dv, Y0, fl - 1, { ...st, blind: [0, 2] }, 3);
  wing(c, u1 - d, v0 + dv, u1, v1 - dv, Y0, fl - 1, { ...st, blind: [0, 2] }, 4);
  const low = top - FLOOR_H;
  for (const [a, b, e, g] of [[u0, v1 - dv, u1, v1], [u0, v0, u1, v0 + dv]]) roofOver(c, a, b + 0.006, e, g - 0.006, top, 0.1, tile, { kind: 'gable', ridgeU: true, overhang: 0.012, gableWall: brick });
  for (const a of [u0 + 0.006, u1 - d + 0.006]) roofOver(c, a, v0 + dv + 0.02, a + d - 0.012, v1 - dv - 0.02, low, 0.07, tile, { kind: 'gable', ridgeU: false, overhang: 0.006, gableWall: brick });
  // tall gabled gatehouse with the arched passage into the court
  const gw = Math.min(0.28, (u1 - u0) * 0.32);
  f.rbox(f.b.s, -gw / 2, v1 - dv + 0.02, gw / 2, v1 + 0.02, Y0, top - Y0 + 0.1, brick);
  f.gable(f.b.s, 0, top + 0.102, v1 - dv / 2 + 0.02, gw + 0.02, dv, 0.13, tile, false, 0.01);
  f.dome(f.b.s, 0, top + 0.23, v1 - 0.02, 0.035, c.wc(rgb('#5a6a62')), 8, 2, 1.3);
  arch(c, 0, v1 + 0.02, 0, 1, 0, gw * 0.36, Y0, Y0 + 0.16, rgb('#e8dcc4'), 0.003);
  arch(c, 0, v1 + 0.02, 0, 1, 0, gw * 0.28, Y0, Y0 + 0.142, rgb('#2a201c'), 0.006);
  for (let k = 1; k < fl; k++) {
    for (const du of [-gw * 0.22, gw * 0.22]) {
      f.face(f.b.s, du, v1 + 0.02, 0, 1, -0.028, 0.028, Y0 + k * FLOOR_H + 0.062, Y0 + k * FLOOR_H + 0.132, red, 0, 0.003);
      pane(c, du, v1 + 0.02, 0, 1, -0.018, 0.018, Y0 + k * FLOOR_H + 0.072, Y0 + k * FLOOR_H + 0.122, k * 3 + (du > 0 ? 1 : 0), WIN_DAY, 0.006);
    }
  }
  // side passages
  arch(c, -hu * 0.56, v1, 0, 1, 0, 0.045, Y0, Y0 + 0.11, rgb('#2a201c'), 0.009);
  arch(c, hu * 0.56, v1, 0, 1, 0, 0.045, Y0, Y0 + 0.11, rgb('#2a201c'), 0.009);
  lantern(c, gw * 0.4, v1 + 0.03, Y0 + 0.11);
  f.rbox(f.b.s, u0 + d + 0.03, v0 + dv + 0.04, u1 - d - 0.03, v1 - dv - 0.04, Y0, 0.005, c.wc(rgb('#7fa45c')));
  detail(f, () => {
    for (const du of [-0.25, 0.3]) f.box(f.b.s, du * hu, top + 0.07, v0 + dv * 0.5, 0.04, 0.09, 0.04, brick, { top: red });
    f.tree(0, v0 + dv + (v1 - v0 - 2 * dv) * 0.4, 0.1, c.rr(2), false, Y0);
  });
}

// Real reference: garden-city cooperative quadrangles (Homesgarth, Letchworth; Waterlow Court, Hampstead): low flats under great roofs round a lawn.
function buildGardenQuadrangle(lot: Lot): void {
  const c = mk(lot, 5337);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#8fae66')), 0, Y0);
  const render = c.wc(pick([rgb('#f0e8d4'), rgb('#ecdfc0')], c.rr(1)));
  const oak = c.wc(rgb('#6e4e34'));
  const tile = c.wc(rgb('#b45a3c'));
  const brick = c.wc(rgb('#a8583e'));
  const fl = 2 + (c.grow > 1 ? 1 : 0);
  const st = blk(c, render, oak, tile, { wFrac: 0.44, winH: 0.052 });
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.84, v1 = hv * 0.7;
  const d = (u1 - u0) * 0.25, dv = (v1 - v0) * 0.28;
  const back = wing(c, u0, v0, u1, v0 + dv, Y0, fl, st, 1);
  roofOver(c, u0, v0 + 0.012, u1, v0 + dv, back, 0.19, tile, { kind: 'hip', overhang: 0.018, dormers: 3 });
  for (const [a, b] of [[u0, u0 + d], [u1 - d, u1]]) {
    const top = wing(c, a, v0 + dv + 0.02, b, v1, Y0, fl, { ...st, blind: [2] }, a < 0 ? 2 : 3);
    roofOver(c, a, v0 + dv + 0.035, b, v1 - 0.002, top, 0.16, tile, { kind: 'gable', ridgeU: false, overhang: 0.016, gableWall: render, trim: oak });
    const um = (a + b) / 2;
    for (let i = -1; i <= 1; i++) f.face(f.b.s, um + i * d * 0.24, v1, 0, 1, -0.006, 0.006, top + 0.006, top + 0.085 - Math.abs(i) * 0.04, oak, 0, 0.022);
    arch(c, um, v1, 0, 1, 0, 0.034, Y0, Y0 + 0.085, rgb('#5a3a24'));
    pane(c, um, v1 + 0.016, 0, 1, -0.02, 0.02, top + 0.02, top + 0.06, a < 0 ? 30 : 31, WIN_DAY, 0.012);
  }
  // cloister walk round the lawn
  const lean = c.wc(rgb('#98492f'));
  const cy = Y0 + 0.09;
  f.rbox(f.b.s, u0 + d + 0.008, v0 + dv, u1 - d - 0.008, v0 + dv + 0.07, cy, 0.016, lean);
  for (let i = 0; i <= 5; i++) f.box(f.b.s, u0 + d + 0.02 + (i / 5) * (u1 - u0 - 2 * d - 0.04), Y0, v0 + dv + 0.058, 0.014, cy - Y0, 0.014, oak);
  // great chimneys
  for (const [pu, pv] of [[u0 + d * 0.5, v0 + dv * 0.5], [u1 - d * 0.5, v0 + dv * 0.5], [u0 + d * 0.5, v1 * 0.4], [u1 - d * 0.5, v1 * 0.4]]) {
    f.box(f.b.s, pu, back - 0.01, pv, 0.045, 0.23, 0.045, brick, { top: oak });
    detail(f, () => f.cyl(f.b.s, pu, back + 0.22, pv, 0.011, 0.028, c.wc(rgb('#c87a50')), 6));
  }
  // lawn, crossing paths and a sundial
  const cm = (v0 + dv + 0.07 + v1) / 2;
  f.rbox(f.b.s, -0.022, v0 + dv + 0.08, 0.022, hv * 0.9, Y0, 0.006, c.wc(rgb('#d4c8a8')));
  f.rbox(f.b.s, u0 + d + 0.02, cm - 0.022, -0.023, cm + 0.022, Y0, 0.006, c.wc(rgb('#d4c8a8')));
  f.rbox(f.b.s, 0.023, cm - 0.022, u1 - d - 0.02, cm + 0.022, Y0, 0.006, c.wc(rgb('#d4c8a8')));
  f.cyl(f.b.s, 0, Y0 + 0.006, cm, 0.022, 0.045, render, 8, 0.012);
  lantern(c, -0.06, v0 + dv + 0.04, cy - 0.028);
  lantern(c, 0.06, v0 + dv + 0.04, cy - 0.028);
  hedge(c, u0, -0.06, hv * 0.86, 0.04);
  hedge(c, 0.06, u1, hv * 0.86, 0.04);
  detail(f, () => {
    for (const s of [-1, 1]) f.tree(s * (hu * 0.3), cm + (v1 - cm) * 0.5, 0.09, c.rr(3), false, Y0);
  });
}

// Real reference: Isokon Building (Lawn Road Flats), Hampstead, 1934: streamlined block with cantilevered access decks, solid parapets and a stair tower.
function buildIsokonDecks(lot: Lot): void {
  const c = mk(lot, 5339);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#86a562')), 0, Y0);
  const blush = c.wc(pick([rgb('#efdccb'), rgb('#e9e2d2'), rgb('#f2d8c4')], c.rr(1)));
  const white = c.wc(rgb('#f7f4ec'));
  const roof = c.wc(rgb('#c8c0b0'));
  const door = c.wc(rgb('#3f6a7a'));
  const fl = 4 + c.grow;
  const u0 = -hu * 0.72, u1 = hu * 0.66, v0 = -hv * 0.66, v1 = hv * 0.08;
  const top = wing(c, u0, v0, u1, v1, Y0, fl, blk(c, blush, white, roof, { wFrac: 0.3, winH: 0.05, blind: [0] }), 1);
  // long access decks with deep white parapets, curving out at the free end
  for (let k = 0; k < fl; k++) {
    const y = Y0 + k * FLOOR_H + 0.018;
    if (k > 0) {
      f.rbox(f.b.s, u0, v1, u1 + 0.03, v1 + 0.12, y - 0.018, 0.016, white, { top: roof });
      f.rbox(f.b.s, u0, v1 + 0.106, u1 + 0.008, v1 + 0.122, y - 0.0018, 0.042, white);
      f.cyl(f.b.s, u1 + 0.008, y - 0.0018, v1 + 0.062, 0.06, 0.047, white, 10, 0.06, roof);
    }
    const nd = Math.max(3, Math.round((u1 - u0) / 0.17));
    for (let i = 0; i < nd; i++) {
      const du = u0 + ((i + 0.28) / nd) * (u1 - u0);
      f.rbox(f.b.s, du - 0.016, v1 + 0.004, du + 0.016, v1 + 0.01, y - 0.002, 0.072, door);
      pane(c, du + 0.055, v1, 0, 1, -0.022, 0.022, y + 0.022, y + 0.066, k * 17 + i);
    }
  }
  // the long diagonal stair climbing the face
  for (let k = 0; k < fl - 1; k++) {
    const y = Y0 + k * FLOOR_H + 0.016;
    const a = u0 + (u1 - u0) * (0.08 + 0.18 * k * (4 / fl));
    emitStrut(f, f.b.s, [a, y + 0.012, v1 + 0.15], [a + 0.2, y + FLOOR_H + 0.012, v1 + 0.15], 0.018, white);
  }
  // rounded stair tower, taller than the block
  const tu = u0 + 0.01, r = Math.min(0.11, hu * 0.2);
  f.rbox(f.b.s, tu - r, v0 + 0.04, tu + 0.02, v1 + 0.04, Y0, top - Y0 + 0.13, white, { top: roof });
  f.cyl(f.b.s, tu + 0.02, Y0, v1 + 0.04 - r, r, top - Y0 + 0.13, white, 10, r, roof);
  for (let k = 0; k < fl; k++) pane(c, tu + 0.02 + r * 0.98, v1 + 0.04 - r, 1, 0, -0.018, 0.018, Y0 + k * FLOOR_H + 0.03, Y0 + k * FLOOR_H + 0.1, 70 + k, WIN_DAY, 0.005);
  parapet(f, tu + 0.14, v0, u1, v1, top, 0.028, 0.016, white);
  const pt = wing(c, u1 - 0.3, v0 + 0.04, u1 - 0.04, v1 - 0.04, top, 1, blk(c, white, white, roof, { wFrac: 0.7, winH: 0.052, floorH: 0.09 }), 9);
  f.rbox(f.b.s, u1 - 0.32, v0 + 0.02, u1 - 0.02, v1 - 0.02, pt + 0.002, 0.012, white, { top: roof });
  // entrance canopy, lawn path and trees
  f.rbox(f.b.s, u1 - 0.12, v1 + 0.11, u1 - 0.01, v1 + 0.2, Y0 + 0.088, 0.012, white);
  lantern(c, u1 - 0.065, v1 + 0.17, Y0 + 0.066);
  detail(f, () => {
    f.box(f.b.m, u1 - 0.02, Y0, v1 + 0.19, 0.008, 0.08, 0.008, IRON);
    f.tree(-hu * 0.6, hv * 0.62, 0.12, c.rr(2), false, Y0);
    f.tree(hu * 0.1, hv * 0.74, 0.1, c.rr(3), false, Y0);
    f.tree(hu * 0.7, hv * 0.6, 0.11, c.rr(4), false, Y0);
  });
}

// Real reference: Neapolitan palazzi with open staircases (Palazzo dello Spagnolo, Sanfelice stair): tiers of arches fill the back of the courtyard.
function buildNeapolitanStairPalazzo(lot: Lot): void {
  const c = mk(lot, 5341);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#8a8884')), 0, Y0);
  const ochre = c.wc(pick([rgb('#e0a45a'), rgb('#d89050'), rgb('#e8b868')], c.rr(1)));
  const stucco = c.wc(rgb('#f4e6c6'));
  const rosso = c.wc(rgb('#b25440'));
  const dark = c.wc(rgb('#4a3424'));
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.84, v1 = hv * 0.7;
  const d = (u1 - u0) * 0.24;
  const fl = 4 + c.grow;
  const fh = FLOOR_H * 1.08;
  const st = blk(c, rosso, stucco, c.wc(rgb('#c0a078')), { wFrac: 0.34, winH: 0.074, floorH: fh });
  const vb = v0 + (v1 - v0) * 0.3;
  for (const [a, b] of [[u0, u0 + d], [u1 - d, u1]]) {
    const top = wing(c, a, v0, b, v1, Y0, fl, st, a < 0 ? 1 : 2);
    parapet(f, a, v0, b, v1, top, 0.03, 0.018, stucco);
    for (let k = 1; k < fl; k++) balconyRow(f, a + 0.03, b - 0.03, v1 + 0.004, Y0 + k * fh + 0.004, 0.038, stucco, IRON, true);
    f.rbox(f.b.s, a + 0.04, v0 + 0.05, a + 0.12, v0 + 0.15, top, 0.06, ochre, { top: stucco });
  }
  // the stair screen: ochre piers, stacked arches and a pale zigzag of flights
  const a = u0 + d + 0.004, b = u1 - d - 0.004;
  const H = fl * fh + 0.04;
  f.rbox(f.b.s, a, v0, b, vb - 0.03, Y0, H, ochre, { top: stucco });
  const bays = 3;
  const bw = (b - a) / bays;
  for (let i = 0; i <= bays; i++) {
    const pu = a + i * bw;
    f.rbox(f.b.s, Math.max(a, pu - 0.012), vb - 0.03, Math.min(b, pu + 0.012), vb + 0.012, Y0, H + 0.02, stucco);
  }
  for (let k = 0; k < fl; k++) {
    const y = Y0 + k * fh;
    for (let i = 0; i < bays; i++) arch(c, a + (i + 0.5) * bw, vb - 0.03, 0, 1, 0, bw * 0.34, y + 0.012, y + fh - 0.006, rgb('#4a3424'), 0.003);
    f.rbox(f.b.s, a, vb - 0.028, b, vb + 0.002, y + fh, 0.012, stucco);
    // sloping flight across the outer bays, alternating direction
    const s = k % 2 ? -1 : 1;
    const mid = (a + b) / 2;
    emitStrut(f, f.b.s, [mid - s * bw * 1.4, y + 0.022, vb + 0.02], [mid + s * bw * 1.4, y + fh, vb + 0.02], 0.009, stucco);
    if (c.lit > 0 && !c.boarded && k % 2 === 0) f.box(f.b.e, mid, y + fh - 0.028, vb - 0.012, 0.016, 0.016, 0.016, LANTERN, { e: 2.85 });
  }
  f.prismU(f.b.s, -bw * 0.7, bw * 0.7, vb - 0.035, vb + 0.016, Y0 + H + 0.02, 0.07, stucco, stucco);
  // street portal wall closing the court
  const gh = fh + 0.05;
  f.rbox(f.b.s, a, v1 - 0.06, -0.07, v1 - 0.02, Y0, gh, ochre, { top: stucco });
  f.rbox(f.b.s, 0.07, v1 - 0.06, b, v1 - 0.02, Y0, gh, ochre, { top: stucco });
  for (const s of [-1, 1]) f.box(f.b.s, s * 0.074, Y0, v1 - 0.04, 0.026, gh + 0.03, 0.062, stucco);
  f.rbox(f.b.s, -0.096, v1 - 0.068, 0.096, v1 - 0.012, Y0 + gh + 0.03, 0.02, stucco);
  lantern(c, 0, v1 - 0.04, Y0 + gh - 0.01);
  detail(f, () => {
    f.cyl(f.b.s, 0, Y0, (vb + v1) / 2, 0.03, 0.028, dark, 8, 0.03, c.wc(rgb('#4fa0b8')));
    emitFrontageProp(f, u0 + 0.1, hv * 0.82, Y0, 'planter');
    emitFrontageProp(f, u1 - 0.1, hv * 0.82, Y0, 'planter');
  });
}

// Real reference: Riga Art Nouveau apartment houses on Alberta iela (1900s): pale facades with tall sculpted gables, big oriels and a spired corner.
function buildRigaNouveauGables(lot: Lot): void {
  const c = mk(lot, 5343);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#a29e92')), 0, Y0);
  const body = c.wc(pick([rgb('#b8cdd8'), rgb('#d8c8a0'), rgb('#c4d4b8')], c.rr(1)));
  const white = c.wc(rgb('#f6f2e6'));
  const roof = c.wc(rgb('#4f6a68'));
  const mask = c.wc(rgb('#d8d0bc'));
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.8, v1 = hv * 0.52;
  const fl = 5 + c.grow;
  const top = wing(c, u0, v0, u1, v1, Y0, fl, blk(c, body, white, roof, { wFrac: 0.46, winH: 0.072, cornice: true }), 1);
  f.rbox(f.b.s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, Y0 + 0.028, 0.085, c.wc(rgb('#8f877a')));
  roofOver(c, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.05, top, 0.11, roof, { kind: 'hip', overhang: 0.004 });
  const span = u1 - u0;
  /** Shaped gable: a pedestal, an arched shoulder and a finial, standing proud on the street wall. */
  const gable = (um: number, w: number, h: number): void => {
    f.rbox(f.b.s, um - w / 2, v1 - 0.03, um + w / 2, v1 + 0.02, top - 0.004, h * 0.5, white);
    f.rbox(f.b.s, um - w * 0.34, v1 - 0.028, um + w * 0.34, v1 + 0.022, top - 0.004 + h * 0.5, h * 0.24, body);
    f.barrelV(f.b.s, um - w * 0.34, um + w * 0.34, v1 - 0.026, v1 + 0.024, top - 0.004 + h * 0.74, h * 0.26, white, 8, 0, white);
    for (const s of [-1, 1]) f.box(f.b.s, um + s * w * 0.46, top - 0.004 + h * 0.5, v1 - 0.004, 0.022, h * 0.3, 0.032, mask);
    f.cyl(f.b.s, um, top + h - 0.008, v1 - 0.002, 0.008, 0.05, mask, 6, 0.002);
    pane(c, um, v1 + 0.022, 0, 1, -w * 0.16, w * 0.16, top + h * 0.2, top + h * 0.66, Math.round(um * 100), WIN_DAY, 0.004);
  };
  gable(u0 + span * 0.27, span * 0.28, 0.24);
  gable(u0 + span * 0.62, span * 0.18, 0.16);
  // full-height oriels with carved masks between floors
  for (const um of [u0 + span * 0.27, u0 + span * 0.62]) {
    const w = Math.min(0.17, span * 0.16);
    const ot = wing(c, um - w / 2, v1, um + w / 2, v1 + 0.052, Y0 + FLOOR_H + 0.01, fl - 2, blk(c, white, body, roof, { wFrac: 0.7, winH: 0.074, bayW: w / 2, blind: [2] }), Math.round(um * 50) + 20);
    f.hip(f.b.s, um, ot, v1 + 0.026, w + 0.016, 0.068, 0.04, roof);
    detail(f, () => {
      for (let k = 1; k < fl - 1; k++) f.box(f.b.s, um, Y0 + k * FLOOR_H + 0.012, v1 + 0.062, 0.022, 0.018, 0.01, mask);
    });
  }
  // corner tower with a tall pointed spire
  const tw = Math.min(0.2, hu * 0.3);
  const tt = wing(c, u1 - tw, v1 - tw, u1 + 0.012, v1 + 0.012, Y0, fl + 1, blk(c, shade(body, 1.04), white, roof, { wFrac: 0.42, winH: 0.072, bayW: tw / 2 }), 40);
  const tm = u1 - tw / 2 + 0.006, tv = v1 - tw / 2 + 0.006;
  f.rbox(f.b.s, u1 - tw - 0.014, v1 - tw - 0.014, u1 + 0.026, v1 + 0.026, tt - 0.008, 0.026, white);
  emitLoft(f, f.b.s, rectRing(u1 - tw, v1 - tw, u1 + 0.012, v1 + 0.012), rectRing(tm - tw * 0.16, tv - tw * 0.16, tm + tw * 0.16, tv + tw * 0.16), tt + 0.018, tt + 0.14, roof, roof);
  f.cyl(f.b.s, tm, tt + 0.14, tv, tw * 0.2, 0.2, roof, 6, 0.003);
  arch(c, -hu * 0.02, v1, 0, 1, 0, 0.042, Y0, Y0 + 0.11, rgb('#4a3428'), 0.012);
  lantern(c, -hu * 0.02 + 0.07, v1 + 0.02, Y0 + 0.09);
  hedge(c, u0, -0.14, hv * 0.8);
  detail(f, () => {
    emitFrontageProp(f, hu * 0.45, hv * 0.8, Y0, 'bench');
  });
}

// ============================================================================
// AGE III (minEra 4-5): estates, megastructures and towers.
// ============================================================================

// Real reference: The Interlace, Singapore (OMA, 2013): long apartment bars stacked crosswise over courtyards.
function buildInterlacedBars(lot: Lot): void {
  const c = mk(lot, 5345);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#8fae6c')), 0, Y0);
  const white = c.wc(rgb('#e9e6dd'));
  const grey = c.wc(rgb('#aab2b8'));
  const green = c.wc(rgb('#6f9c4c'));
  const bronze = c.wc(rgb('#b08a62'));
  const layers = 4 + c.grow;
  const fh = 0.092;
  let y = Y0;
  const L = 0.86;
  const bw = 0.24;
  for (let i = 0; i < layers; i++) {
    const alongU = i % 2 === 0;
    let top = y;
    for (const s of [-1, 1]) {
      // each bar slides along and across so the ends jut past the layer below
      const off = s * (0.6 - (i % 3) * 0.13);
      const slide = ((i + (s > 0 ? 1 : 0)) % 3 - 1) * 0.09;
      const len = L - Math.abs(slide) - (i === layers - 1 && s > 0 ? 0.26 : 0);
      const a = alongU ? (slide - len) * hu : (off - bw / 2) * hu;
      const b = alongU ? (slide + len) * hu : (off + bw / 2) * hu;
      const d = alongU ? (off - bw / 2) * hv : (slide - len) * hv;
      const e = alongU ? (off + bw / 2) * hv : (slide + len) * hv;
      const wall = i % 2 ? grey : white;
      top = wing(c, a, d, b, e, y, 2, blk(c, wall, bronze, wall, { wFrac: 0.74, winH: 0.055, floorH: fh, bayW: c.bay * 1.1 }), i * 2 + (s > 0 ? 1 : 0));
      // planted roof inside a pale rim
      f.rbox(f.b.s, a + 0.028, d + 0.028, b - 0.028, e - 0.028, top + 0.002, 0.012, green);
      parapet(f, a, d, b, e, top, 0.022, 0.014, white);
      detail(f, () => {
        if (alongU) for (let q = 0; q < 3; q++) f.dome(f.b.s, a + 0.08 + q * ((b - a - 0.16) / 2), top + 0.014, (d + e) / 2, 0.024, c.wc(GREEN_DEEP), 6, 2, 1.1);
        else for (let q = 0; q < 3; q++) f.dome(f.b.s, (a + b) / 2, top + 0.014, d + 0.08 + q * ((e - d - 0.16) / 2), 0.024, c.wc(GREEN_DEEP), 6, 2, 1.1);
      });
    }
    y = top;
  }
  // courtyard pool under the stack
  const lit = c.lit > 0 && !c.boarded;
  f.rbox(f.b.s, -hu * 0.25, -hv * 0.2, hu * 0.25, hv * 0.2, Y0, 0.012, white);
  f.flat(lit ? f.b.e : f.b.s, -hu * 0.22, -hv * 0.17, hu * 0.22, hv * 0.17, Y0 + 0.014, c.wc(rgb('#4fb4d4')), lit ? 2.6 : 0);
  lantern(c, hu * 0.3, hv * 0.5, Y0 + 0.05);
  palm(c, -hu * 0.2, hv * 0.34, 0.12);
  palm(c, hu * 0.22, -hv * 0.32, 0.12);
}

// Real reference: Aqua Tower, Chicago (Studio Gang, 2009): a plain glazed shaft wrapped in wavy concrete balcony slabs that change every floor.
function buildWaveSlabTower(lot: Lot): void {
  const c = mk(lot, 5347);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b5b2a8')), 0, Y0);
  const white = c.wc(rgb('#f1eee6'));
  const glass = c.wc(rgb('#4f7c96'));
  const stone = c.wc(rgb('#b8ae9c'));
  const green = c.wc(rgb('#6f9c4c'));
  // garden-roofed podium
  const pt = wing(c, -hu * 0.86, -hv * 0.84, hu * 0.86, hv * 0.62, Y0, 2, blk(c, stone, white, stone, { wFrac: 0.7, winH: 0.064 }), 1);
  f.rbox(f.b.s, -hu * 0.8, -hv * 0.78, hu * 0.8, hv * 0.56, pt + 0.002, 0.01, green);
  parapet(f, -hu * 0.86, -hv * 0.84, hu * 0.86, hv * 0.62, pt, 0.03, 0.018, white);
  const a = hu * 0.42, b = hv * 0.36, vc = -hv * 0.14;
  const fl = 12 + c.grow * 3;
  const top = wing(c, -a, vc - b, a, vc + b, pt, fl, blk(c, glass, shade(glass, 1.2), white, { wFrac: 0.86, winH: 0.074, bayW: c.bay * 0.95 }), 2);
  /** Balcony footprint: a rectangle whose edges swell and pinch with a travelling wave. */
  const wave = (k: number): Array<[number, number]> => {
    const pts: Array<[number, number]> = [];
    const n = 6;
    const amp = (s: number): number => 0.016 + 0.06 * Math.max(0, Math.sin(s * 5.3 + k * 0.72)) * Math.max(0.35, Math.min(1, hu));
    for (let i = 0; i < n; i++) { const t = i / n; pts.push([-a + 2 * a * t, vc - b - amp(t)]); }
    for (let i = 0; i < n; i++) { const t = i / n; pts.push([a + amp(1 + t), vc - b + 2 * b * t]); }
    for (let i = 0; i < n; i++) { const t = i / n; pts.push([a - 2 * a * t, vc + b + amp(2 + t)]); }
    for (let i = 0; i < n; i++) { const t = i / n; pts.push([-a - amp(3 + t), vc + b - 2 * b * t]); }
    return pts;
  };
  for (let k = 1; k <= fl; k++) {
    const r = wave(k);
    emitLoft(f, f.b.s, r, r, pt + k * FLOOR_H - 0.004, pt + k * FLOOR_H + 0.012, white, white);
  }
  // roof crown: plant screen and a pool
  f.rbox(f.b.s, -a * 0.6, vc - b * 0.6, a * 0.15, vc + b * 0.6, top + 0.012, 0.09, white, { top: stone });
  const lit = c.lit > 0 && !c.boarded;
  f.flat(lit ? f.b.e : f.b.s, a * 0.28, vc - b * 0.6, a * 0.86, vc + b * 0.6, top + 0.016, c.wc(rgb('#4fb4d4')), lit ? 2.6 : 0);
  f.rbox(f.b.s, -0.12, hv * 0.62, 0.12, hv * 0.76, Y0 + 0.1, 0.012, white);
  for (const s of [-1, 1]) f.box(f.b.s, s * 0.11, Y0, hv * 0.74, 0.012, 0.1, 0.012, IRON);
  lantern(c, 0, hv * 0.7, Y0 + 0.078);
  detail(f, () => {
    for (const du of [-0.62, -0.3, 0.3, 0.62]) f.tree(du * hu, hv * 0.36, 0.07, c.rr(3), false, pt + 0.012);
    for (const s of [-1, 1]) f.tree(s * hu * 0.6, hv * 0.8, 0.09, c.rr(4), false, Y0);
  });
}

// Real reference: Mirador building, Sanchinarro, Madrid (MVRDV, 2005): stacked "neighbourhoods" in different finishes framing a great open sky plaza.
function buildSkyWindowBlock(lot: Lot): void {
  const c = mk(lot, 5349);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b9b2a0')), 0, Y0);
  const grey = c.wc(rgb('#9a9c9e'));
  const white = c.wc(rgb('#e8e5dc'));
  const slate = c.wc(rgb('#5a6068'));
  const orange = c.wc(rgb('#e2702c'));
  const terra = c.wc(rgb('#b8684c'));
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.4, v1 = hv * 0.22;
  const g = c.grow;
  const ua = u0 + (u1 - u0) * 0.34, ub = u0 + (u1 - u0) * 0.7;
  const piece = (a: number, b: number, y: number, fl: number, wall: RGB, wf: number, k: number): number =>
    wing(c, a, v0, b, v1, y, fl, blk(c, wall, shade(wall, 1.12), slate, { wFrac: wf, winH: 0.052 }), k);
  // base neighbourhood
  const base = piece(u0, u1, Y0, 4 + g, grey, 0.4, 1);
  // two shoulders either side of the opening
  const l1 = piece(u0, ua, base, 2, white, 0.66, 2);
  const l2 = piece(u0, ua, l1, 3 + g, slate, 0.34, 3);
  const r1 = piece(ub, u1, base, 3, terra, 0.3, 4);
  const r2 = piece(ub, u1, r1, 2 + g, white, 0.8, 5);
  const bridgeY = Math.max(l2, r2) + 0.001;
  if (l2 < bridgeY - 0.004) f.rbox(f.b.s, u0, v0, ua, v1, l2, bridgeY - l2, slate);
  if (r2 < bridgeY - 0.004) f.rbox(f.b.s, ub, v0, u1, v1, r2, bridgeY - r2, white);
  const t = piece(u0, u1, bridgeY, 3, grey, 0.55, 6);
  parapet(f, u0, v0, u1, v1, t, 0.03, 0.018, white);
  // sky plaza floor with trees, and the orange stair that snakes up the face
  f.rbox(f.b.s, ua, v0 + 0.02, ub, v1 - 0.02, base + 0.002, 0.012, c.wc(rgb('#6f9c4c')));
  f.rbox(f.b.s, ua, v1 - 0.018, ub, v1 - 0.008, base + 0.014, 0.03, orange);
  const sw = 0.03;
  f.rbox(f.b.s, ua - 0.07, v1, ua - 0.07 + sw, v1 + 0.018, Y0, l1 - Y0, orange);
  f.rbox(f.b.s, ua - 0.07 + sw, v1, ua - 0.004, v1 + 0.018, l1 - 0.04, 0.04, orange);
  f.rbox(f.b.s, ua - 0.034, v1, ua - 0.004, v1 + 0.018, l1, bridgeY - l1, orange);
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.tree(ua + 0.08 + i * ((ub - ua - 0.16) / 2), (v0 + v1) / 2, 0.07, c.rr(i), false, base + 0.014);
  });
  f.rbox(f.b.s, -0.08, v1, 0.08, v1 + 0.09, Y0 + 0.095, 0.012, orange);
  arch(c, 0, v1, 0, 1, 0, 0.045, Y0, Y0 + 0.085, rgb('#343c46'), 0.009);
  lantern(c, 0.065, v1 + 0.07, Y0 + 0.07);
  hedge(c, u0, -0.14, hv * 0.62, 0.05);
  hedge(c, 0.14, u1, hv * 0.62, 0.05);
  detail(f, () => {
    for (const s of [-1, 1]) f.tree(s * hu * 0.55, hv * 0.78, 0.09, c.rr(5), false, Y0);
  });
}

// Real reference: Les Espaces d'Abraxas, Noisy-le-Grand (Ricardo Bofill, 1982): precast-concrete classicism, giant columns and a monumental arch.
function buildColossalColumnCourt(lot: Lot): void {
  const c = mk(lot, 5351);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b6ac9e')), 0, Y0);
  const rose = c.wc(rgb('#d8a890'));
  const sand = c.wc(rgb('#e6cdac'));
  const blue = c.wc(rgb('#6f8ea6'));
  const roof = c.wc(rgb('#c4a890'));
  const fl = 8 + c.grow * 2;
  const st = blk(c, rose, sand, roof, { wFrac: 0.34, winH: 0.064 });
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.84;
  const d = hu * 0.42;
  const top = wing(c, u0, v0, u1, v0 + hv * 0.42, Y0, fl, st, 1);
  // stepped theatre wings
  for (const [a, b, k] of [[u0, u0 + d, 2], [u1 - d, u1, 3]]) {
    const vm = v0 + hv * 0.42;
    wing(c, a, vm + 0.002, b, hv * 0.02, Y0, fl - 2, { ...st, blind: [2] }, k);
    wing(c, a + 0.012, hv * 0.022, b - 0.012, hv * 0.34, Y0, fl - 4, { ...st, blind: [2] }, k + 2);
  }
  // giant engaged columns in blue glass with heavy capitals, and a two-step cornice
  const n = Math.max(3, Math.round((u1 - u0 - 2 * d) / 0.17));
  const face = v0 + hv * 0.42;
  const lit = c.lit > 0 && !c.boarded;
  for (let i = 0; i < n; i++) {
    const pu = u0 + d + ((i + 0.5) / n) * (u1 - u0 - 2 * d);
    const r = Math.min(0.045, ((u1 - u0 - 2 * d) / n) * 0.3);
    f.box(f.b.s, pu, Y0, face + 0.02, r * 2.6, 0.11, r * 2 + 0.02, sand);
    f.cyl(lit ? f.b.g : f.b.s, pu, Y0 + 0.11, face + r * 0.6, r, top - Y0 - 0.18, dayGlassTint(blue, WARM_LIT, lit, 0.12), 8, r, sand, lit ? 0.3 : 0);
    for (let k = 3; k < fl; k += 3) f.cyl(f.b.s, pu, Y0 + k * FLOOR_H, face + r * 0.6, r * 1.14, 0.014, sand, 8, r * 1.14);
    f.box(f.b.s, pu, top - 0.075, face + 0.026, r * 2.9, 0.045, r * 2 + 0.03, sand);
  }
  f.rbox(f.b.s, u0 - 0.014, v0 - 0.014, u1 + 0.014, face + 0.066, top - 0.028, 0.034, sand, { top: roof });
  f.rbox(f.b.s, u0 + 0.03, v0 + 0.03, u1 - 0.03, face + 0.02, top + 0.006, 0.05, rose, { top: sand });
  f.prismU(f.b.s, -0.2, 0.2, face - 0.02, face + 0.07, top + 0.056, 0.1, sand, sand);
  // the freestanding arch block at the front of the court
  const av0 = hv * 0.44, av1 = hv * 0.66;
  const aw = Math.min(0.34, hu * 0.42);
  const ah = 0.34 + c.grow * 0.09;
  for (const s of [-1, 1]) wing(c, s < 0 ? -aw : aw * 0.45, av0, s < 0 ? -aw * 0.45 : aw, av1, Y0, 3 + c.grow, blk(c, sand, rose, roof, { wFrac: 0.3, floorH: (ah - 0.03) / (3 + c.grow), winH: 0.06, bayW: aw * 0.27 }), s + 9);
  const ay = Y0 + ah - 0.006;
  f.rbox(f.b.s, -aw - 0.012, av0 - 0.012, aw + 0.012, av1 + 0.012, ay, 0.09, rose, { top: sand });
  f.rbox(f.b.s, -aw - 0.022, av0 - 0.022, aw + 0.022, av1 + 0.022, ay + 0.09, 0.022, sand, { top: roof });
  arch(c, 0, av1 + 0.012, 0, 1, 0, aw * 0.45, ay + 0.001, ay + 0.078, rgb('#8a6a5a'), 0.003);
  lantern(c, -aw * 0.72, av1 + 0.02, Y0 + 0.09);
  lantern(c, aw * 0.72, av1 + 0.02, Y0 + 0.09);
  detail(f, () => {
    f.cyl(f.b.s, 0, Y0, hv * 0.22, 0.06, 0.022, sand, 10, 0.06, c.wc(rgb('#4fa0b8')));
    for (const s of [-1, 1]) f.tree(s * hu * 0.7, hv * 0.76, 0.09, c.rr(2), false, Y0);
  });
}

// Real reference: La Muralla Roja, Calpe (Ricardo Bofill, 1973): a red casbah of stepped towers, open stairs, lilac courts and a rooftop pool.
function buildRedCasbah(lot: Lot): void {
  const c = mk(lot, 5353);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#c9b296')), 0, Y0);
  const red = c.wc(rgb('#c8493c'));
  const rose = c.wc(rgb('#e8837a'));
  const lilac = c.wc(rgb('#a89ccc'));
  const sky = c.wc(rgb('#7fb4d8'));
  const h = 0.11 + c.grow * 0.025;
  // cells on a 4x4 grid: height in storeys (0 = open court), wall colour
  const map = [
    [4, 5, 5, 3],
    [5, 2, 3, 4],
    [3, 3, 0, 5],
    [2, 0, 3, 2],
  ];
  const cu = (hu * 1.72) / 4, cv = (hv * 1.64) / 4;
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) {
      const lv = map[j][i];
      const a = -hu * 0.86 + i * cu, b = a + cu, d = -hv * 0.84 + j * cv, e = d + cv;
      if (lv === 0) {
        f.rbox(f.b.s, a + 0.004, d + 0.004, b - 0.004, e - 0.004, Y0, 0.012, lilac);
        continue;
      }
      const wall = (i + j) % 3 === 0 ? rose : red;
      const top = wing(c, a + 0.0015, d + 0.0015, b - 0.0015, e - 0.0015, Y0, lv, blk(c, wall, red, rose, { wFrac: 0.24, winH: 0.05, floorH: h, bayW: cu * 0.5, win: rgb('#3a2c44') }), j * 4 + i);
      parapet(f, a + 0.0015, d + 0.0015, b - 0.0015, e - 0.0015, top, (i * 3 + j) % 2 ? 0.05 : 0.026, 0.018, wall);
      // tall slot window through the parapet storey
      if ((i + j * 2) % 3 === 0) f.face(f.b.s, (a + b) / 2, e - 0.0015, 0, 1, -0.012, 0.012, top - h * 1.4, top - 0.02, lilac, 0, 0.0095);
    }
  }
  // open stairs climbing through the courts
  for (const [i, j] of [[2, 2], [1, 3]]) {
    const a = -hu * 0.86 + i * cu, d = -hv * 0.84 + j * cv;
    const steps = 7;
    for (let s = 0; s < steps; s++) f.rbox(f.b.s, a + cu * 0.12, d + cv * 0.08 + s * (cv * 0.8 / steps), a + cu * 0.55, d + cv * 0.08 + (s + 1) * (cv * 0.8 / steps), Y0 + 0.012, (steps - s) * 0.028, sky);
    f.rbox(f.b.s, a + cu * 0.62, d + cv * 0.16, a + cu * 0.88, d + cv * 0.5, Y0 + 0.012, 0.1, lilac, { top: sky });
    lantern(c, a + cu * 0.75, d + cv * 0.66, Y0 + 0.07);
  }
  // cross-shaped rooftop pool on the back tower
  const pu = -hu * 0.86 + cu * 2, pv = -hv * 0.84 + cv * 0.5;
  const ptop = Y0 + 5 * h + 0.025;
  const lit = c.lit > 0 && !c.boarded;
  const water = c.wc(rgb('#3fb0d0'));
  f.rbox(f.b.s, pu - cu * 0.66, pv - cv * 0.4, pu + cu * 0.66, pv + cv * 0.4, ptop + 0.052, 0.012, rose);
  f.flat(lit ? f.b.e : f.b.s, pu - cu * 0.56, pv - cv * 0.14, pu + cu * 0.56, pv + cv * 0.14, ptop + 0.066, water, lit ? 2.6 : 0);
  f.flat(lit ? f.b.e : f.b.s, pu - cu * 0.16, pv - cv * 0.34, pu + cu * 0.16, pv - cv * 0.14, ptop + 0.066, water, lit ? 2.6 : 0);
  f.flat(lit ? f.b.e : f.b.s, pu - cu * 0.16, pv + cv * 0.14, pu + cu * 0.16, pv + cv * 0.34, ptop + 0.066, water, lit ? 2.6 : 0);
  palm(c, hu * 0.9, hv * 0.88, 0.13);
}

// Real reference: Brunswick Centre, Bloomsbury (Patrick Hodgkinson, 1972): two stepped A-section terraces over a shopping street, with vent towers.
function buildAFrameStreetTerraces(lot: Lot): void {
  const c = mk(lot, 5355);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#bcae94')), 0, Y0);
  const cream = c.wc(rgb('#ece3cc'));
  const shadow = c.wc(rgb('#c6bca4'));
  const teal = c.wc(rgb('#3f7f86'));
  const lit = c.lit > 0 && !c.boarded;
  const v0 = -hv * 0.84, v1 = hv * 0.76;
  const tiers = 4 + c.grow;
  const half = hu * 0.31;
  for (const s of [-1, 1]) {
    const um = s * hu * 0.57;
    const base = wing(c, um - half, v0, um + half, v1, Y0, 2, blk(c, cream, shadow, shadow, { shop: true, wFrac: 0.5 }), s + 2);
    let y = base;
    for (let t = 0; t < tiers; t++) {
      const w = half * (1 - (t + 1) * (0.72 / tiers));
      const top = wing(c, um - w, v0 + 0.012 + t * 0.006, um + w, v1 - 0.012 - t * 0.02, y, 1, blk(c, cream, shadow, shadow, { wFrac: 0.62, winH: 0.05, floorH: 0.08 }), t * 2 + s + 20);
      // sloping conservatory glazing on both flanks of each step
      const step = half * (0.72 / tiers);
      const glass = dayGlassTint(c.wc(rgb('#7aa8b8')), WARM_LIT, lit, 0.14);
      const za = v0 + 0.03, zb = v1 - 0.03 - t * 0.02;
      for (const d of [-1, 1]) {
        const ui = um + d * w, uo = um + d * (w + step * 0.82);
        if (d > 0) f.quad(f.b.g, [uo, y + 0.006, zb], [uo, y + 0.006, za], [ui + 0.003, y + 0.06, za], [ui + 0.003, y + 0.06, zb], glass, lit ? 0.32 : 0);
        else f.quad(f.b.g, [uo, y + 0.006, za], [uo, y + 0.006, zb], [ui - 0.003, y + 0.06, zb], [ui - 0.003, y + 0.06, za], glass, lit ? 0.32 : 0);
      }
      y = top;
    }
    parapet(f, um - half * 0.28, v0 + 0.05, um + half * 0.28, v1 - tiers * 0.03 - 0.02, y, 0.022, 0.012, cream);
    // paired concrete vent towers
    for (const pv of [v0 + 0.14, v1 * 0.35]) f.box(f.b.s, um, y, pv, 0.07, 0.11, 0.07, cream, { top: teal });
  }
  // raised street between the terraces
  f.rbox(f.b.s, -hu * 0.2, v0, hu * 0.2, v1, Y0, 0.01, c.wc(rgb('#d8cdb4')));
  for (const s of [-1, 1]) f.rbox(f.b.s, s * hu * 0.26 - 0.03, v0 + 0.02, s * hu * 0.26 + 0.03, v1 - 0.02, Y0 + 0.11, 0.012, teal);
  lantern(c, 0, v1 - 0.06, Y0 + 0.06);
  detail(f, () => {
    for (let i = 0; i < 3; i++) {
      const pv = v0 + 0.14 + i * ((v1 - v0 - 0.3) / 2);
      lampPost(f, -hu * 0.12, pv, Y0 + 0.01, 0.085, c.lit > 0);
      emitFrontageProp(f, hu * 0.08, pv + 0.08, Y0 + 0.01, 'cafe');
    }
  });
}

// Real reference: Keeling House, Bethnal Green (Denys Lasdun, 1957): four separate maisonette wings clustered round a service core, joined by bridges.
function buildButterflyCluster(lot: Lot): void {
  const c = mk(lot, 5357);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#8fae6c')), 0, Y0);
  const conc = c.wc(rgb('#bcb6a8'));
  const pale = c.wc(rgb('#e4dfd0'));
  const core = c.wc(rgb('#8c887e'));
  const red = c.wc(rgb('#b85a44'));
  const fl = 9 + c.grow * 3;
  const wu = hu * 0.3, wv = hv * 0.26;
  let k = 0;
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      // front wings splay wider than the back ones, giving the butterfly plan
      const cu = su * hu * (sv > 0 ? 0.56 : 0.42), cv = sv * hv * 0.5;
      const top = wing(c, cu - wu, cv - wv, cu + wu, cv + wv, Y0, fl - (sv > 0 ? 1 : 0), blk(c, conc, pale, core, { wFrac: 0.62, winH: 0.05 }), k++);
      for (let y = 2; y < fl - 1; y += 2) f.rbox(f.b.s, cu - wu - 0.01, cv - wv - 0.01, cu + wu + 0.01, cv + wv + 0.01, Y0 + y * FLOOR_H - 0.008, 0.016, pale);
      parapet(f, cu - wu, cv - wv, cu + wu, cv + wv, top, 0.026, 0.016, pale);
      f.rbox(f.b.s, cu - wu * 0.4, cv - wv * 0.4, cu + wu * 0.4, cv + wv * 0.4, top, 0.06, core, { top: pale });
    }
  }
  // the lift and stair core, taller, with a finned plant room
  const a = hu * 0.14, b = hv * 0.14;
  const H = fl * FLOOR_H + 0.14;
  f.rbox(f.b.s, -a, -b, a, b, Y0, H, core, { top: pale });
  for (let i = -2; i <= 2; i++) f.rbox(f.b.s, i * a * 0.34 - 0.008, -b - 0.014, i * a * 0.34 + 0.008, b + 0.014, Y0 + H - 0.05, 0.11, pale);
  for (let y = 2; y < fl; y += 2) {
    const yy = Y0 + y * FLOOR_H - 0.004;
    for (const su of [-1, 1]) for (const sv of [-1, 1]) {
      emitStrut(f, f.b.s, [su * a * 0.8, yy, sv * b * 0.8], [su * hu * (sv > 0 ? 0.32 : 0.2), yy, sv * hv * 0.28], 0.016, red);
    }
  }
  for (let y = 1; y < fl; y++) pane(c, 0, b, 0, 1, -0.02, 0.02, Y0 + y * FLOOR_H + 0.02, Y0 + y * FLOOR_H + 0.07, y + 50, WIN_DAY, 0.016);
  arch(c, 0, b, 0, 1, 0, 0.038, Y0, Y0 + 0.09, rgb('#343c46'), 0.022);
  lantern(c, 0.06, b + 0.03, Y0 + 0.07);
  detail(f, () => {
    f.tree(0, hv * 0.76, 0.1, c.rr(2), false, Y0);
    f.tree(-hu * 0.88, 0, 0.09, c.rr(3), false, Y0);
    f.tree(hu * 0.88, 0, 0.09, c.rr(4), false, Y0);
  });
}

// Real reference: Byker Wall, Newcastle (Ralph Erskine, 1970s-82): a long curving wall of flats with patterned brick outside and timber balconies inside.
function buildBykerWallEstate(lot: Lot): void {
  const c = mk(lot, 5359);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#8aa866')), 0, Y0);
  const buff = c.wc(rgb('#dcb478'));
  const red = c.wc(rgb('#b0503c'));
  const dark = c.wc(rgb('#7a4438'));
  const roof = c.wc(rgb('#4f8a86'));
  const stains = [rgb('#3f7f96'), rgb('#c8442f'), rgb('#4f8a4a'), rgb('#8a5a34')];
  const nseg = 5;
  const u0 = -hu * 0.9, w = (hu * 1.8) / nseg;
  const fls = [4, 6, 7, 6, 4];
  const zs = [-0.3, -0.48, -0.56, -0.5, -0.34];
  for (let i = 0; i < nseg; i++) {
    const a = u0 + i * w, b = a + w;
    const v0 = zs[i] * hv - hv * 0.26, v1 = zs[i] * hv + hv * 0.14;
    const fl = fls[i] + c.grow - 1;
    const top = wing(c, a + 0.001, v0, b - 0.001, v1, Y0, fl, blk(c, i % 2 ? buff : shade(buff, 1.05), dark, roof, { wFrac: 0.34, winH: 0.046 }), i);
    // banded brickwork on the outer wall
    f.rbox(f.b.s, a + 0.0045, v0 - 0.006, b - 0.0045, v1 + 0.002, Y0 + 0.028, FLOOR_H * 1.5, red);
    if (i % 2 === 0) f.face(f.b.s, (a + b) / 2, v0, 0, -1, -w * 0.3, w * 0.3, top - FLOOR_H * 1.4, top - 0.02, dark, 0, 0.0015);
    // mono-pitch roof falling to the sheltered side
    const rz = 0.07;
    f.quad(f.b.s, [a, top + 0.006, v1 + 0.024], [b, top + 0.006, v1 + 0.024], [b, top + rz, v0 - 0.01], [a, top + rz, v0 - 0.01], shade(roof, 1 - (i % 2) * 0.1));
    f.quad(f.b.s, [b, top, v0 - 0.01], [a, top, v0 - 0.01], [a, top + rz, v0 - 0.01], [b, top + rz, v0 - 0.01], dark);
    for (const [pu, pa, pb] of [[a, v0 - 0.01, v1 + 0.024], [b, v1 + 0.024, v0 - 0.01]]) {
      f.tri(f.b.s, [pu, top, pa], [pu, top, pb], [pu, top + (pb < pa ? rz : 0.006), pb], buff);
    }
    const stain = c.wc(stains[(i + c.seed) % 4]);
    for (let k = 1; k < fl; k++) balconyRow(f, a + 0.02, b - 0.02, v1 + 0.004, Y0 + k * FLOOR_H + 0.006, 0.048, shade(stain, 0.8), stain, false);
    for (const pu of [a + 0.024, b - 0.024]) f.box(f.b.s, pu, Y0, v1 + 0.045, 0.01, (fl - 1) * FLOOR_H + 0.04, 0.01, stain);
  }
  // low family houses and gardens in the shelter of the wall
  const n = c.big ? 4 : 2;
  for (let i = 0; i < n; i++) {
    const a = u0 + 0.06 + i * ((hu * 1.68) / n);
    const b = a + (hu * 1.68) / n - 0.12;
    const stain = c.wc(stains[(i + 1 + c.seed) % 4]);
    const top = wing(c, a, hv * 0.34, b, hv * 0.6, Y0, 2, blk(c, red, stain, roof, { wFrac: 0.46, floorH: 0.09 }), i + 20);
    f.gable(f.b.s, (a + b) / 2, top + 0.002, hv * 0.47, b - a, hv * 0.26, 0.07, stain, i % 2 === 0, 0.014);
    hedge(c, a, b, hv * 0.76, 0.03);
  }
  lantern(c, 0, hv * 0.2, Y0 + 0.07);
  detail(f, () => {
    f.box(f.b.m, 0, Y0, hv * 0.2, 0.007, 0.07, 0.007, IRON);
    f.tree(-hu * 0.62, hv * 0.14, 0.1, c.rr(2), false, Y0);
    f.tree(hu * 0.55, hv * 0.18, 0.11, c.rr(3), false, Y0);
  });
}

// Real reference: Kanchanjunga Apartments, Mumbai (Charles Correa, 1983): a white square tower with deep double-height corner terraces and coloured reveals.
function buildCornerVerandahTower(lot: Lot): void {
  const c = mk(lot, 5361);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b8b2a2')), 0, Y0);
  const white = c.wc(rgb('#eeebe0'));
  const slab = c.wc(rgb('#d8d4c6'));
  const roof = c.wc(rgb('#c4c0b2'));
  const tints = [rgb('#d8502f'), rgb('#e6b02c'), rgb('#3a8a6a'), rgb('#3f6fae')];
  const a = Math.min(0.62 * hu, 0.66), b = Math.min(0.6 * hv, 0.64);
  const fl = 14 + c.grow * 3;
  // core: the plus-shaped part that is always enclosed
  const ca = a * 0.46, cb = b * 0.46;
  const top = wing(c, -ca, -b, ca, b, Y0, fl, blk(c, white, slab, roof, { wFrac: 0.34, winH: 0.05, bayW: c.bay * 0.95, blind: [1, 3] }), 1);
  for (const s of [-1, 1]) wing(c, s < 0 ? -a : ca, -cb, s < 0 ? -ca : a, cb, Y0, fl, blk(c, white, slab, roof, { wFrac: 0.34, winH: 0.05, bayW: c.bay * 0.95, blind: [s < 0 ? 1 : 3] }), s + 5);
  // corners: enclosed rooms alternate with two-storey open terraces
  let q = 0;
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      const u0 = su < 0 ? -a : ca + 0.002, u1 = su < 0 ? -ca - 0.002 : a;
      const v0 = sv < 0 ? -b : cb + 0.002, v1 = sv < 0 ? -cb - 0.002 : b;
      const tint = c.wc(tints[(q + c.seed) % 4]);
      let y = Y0;
      if (q % 2) y = wing(c, u0, v0, u1, v1, Y0, 2, blk(c, white, slab, roof, { wFrac: 0.6, winH: 0.055 }), q + 40);
      let k = 0;
      while (y + 4 * FLOOR_H + 0.04 <= top) {
        // terrace floor on the roof below, coloured back walls and a room slung two storeys up
        f.rbox(f.b.s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, y + 0.002, 0.02, shade(slab, 0.86), { top: slab });
        f.face(f.b.s, su * ca, (v0 + v1) / 2, su, 0, -(v1 - v0) / 2, (v1 - v0) / 2, y + 0.022, y + 2 * FLOOR_H, tint, 0, 0.0035);
        f.face(f.b.s, (u0 + u1) / 2, sv * cb, 0, sv, -(u1 - u0) / 2, (u1 - u0) / 2, y + 0.022, y + 2 * FLOOR_H, shade(tint, 0.82), 0, 0.0035);
        pane(c, su * ca, (v0 + v1) / 2, su, 0, -0.03, 0.03, y + 0.035, y + 0.15, q * 30 + k, WIN_DAY, 0.008);
        detail(f, () => {
          f.box(f.b.s, su < 0 ? u0 + 0.02 : u1 - 0.02, y + 0.022, sv < 0 ? v0 + 0.02 : v1 - 0.02, 0.016, 2 * FLOOR_H - 0.022, 0.016, white);
        });
        y = wing(c, u0, v0, u1, v1, y + 2 * FLOOR_H, 2, blk(c, white, slab, roof, { wFrac: 0.6, winH: 0.055 }), q * 7 + k);
        k++;
      }
      q++;
    }
  }
  parapet(f, -ca, -b, ca, b, top, 0.035, 0.018, white);
  f.rbox(f.b.s, -ca * 0.7, -cb * 0.8, ca * 0.7, cb * 0.8, top, 0.09, white, { top: roof });
  arch(c, 0, b, 0, 1, 0, 0.04, Y0, Y0 + 0.09, rgb('#3c2c24'), 0.009);
  f.rbox(f.b.s, -0.09, b, 0.09, b + 0.07, Y0 + 0.096, 0.012, c.wc(tints[c.seed % 4]));
  lantern(c, 0.07, b + 0.04, Y0 + 0.07);
  palm(c, -hu * 0.72, hv * 0.78, 0.18);
  palm(c, hu * 0.72, hv * 0.78, 0.15);
}

// Real reference: Valley, Amsterdam Zuidas (MVRDV, 2021): three towers with a smooth glass outer face and a craggy stone valley of planted terraces within.
function buildCraggyValleyTowers(lot: Lot): void {
  const c = mk(lot, 5363);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#bdb4a0')), 0, Y0);
  const stone = c.wc(rgb('#dccdb0'));
  const stone2 = c.wc(rgb('#c9b898'));
  const glass = c.wc(rgb('#4c7088'));
  const trim = c.wc(rgb('#efe6d2'));
  const green = c.wc(rgb('#6f9c4c'));
  const pt = wing(c, -hu * 0.88, -hv * 0.86, hu * 0.88, hv * 0.76, Y0, 2, blk(c, stone2, trim, stone, { wFrac: 0.74, winH: 0.066 }), 1);
  f.rbox(f.b.s, -hu * 0.82, -hv * 0.8, hu * 0.82, hv * 0.7, pt + 0.002, 0.01, green);
  parapet(f, -hu * 0.88, -hv * 0.86, hu * 0.88, hv * 0.76, pt, 0.028, 0.016, trim);
  const base = pt + 0.012;
  const towers: Array<[number, number, number, number, number]> = [
    // outer corner (u, v), reach toward the valley (du, dv), storeys
    [-0.8, -0.78, 0.74, 0.7, 12],
    [0.8, -0.78, -0.66, 0.66, 9],
    [-0.8, 0.66, 0.6, -0.58, 7],
  ];
  towers.forEach(([ou, ov, du, dv, n], t) => {
    const steps = Math.ceil((n + c.grow * 2) / 2);
    let y = base;
    for (let s = 0; s < steps; s++) {
      const shrink = 1 - (s / steps) * 0.55;
      const jag = (hash01(c.seed + t * 31 + s, 9, 5356) - 0.5) * 0.16;
      const eu = ou + du * Math.max(0.3, shrink + jag), ev = ov + dv * Math.max(0.3, shrink - jag);
      const a = Math.min(ou, eu) * hu, b = Math.max(ou, eu) * hu, d = Math.min(ov, ev) * hv, e = Math.max(ov, ev) * hv;
      const h = 2 * 0.095 + 0.025;
      wing(c, a, d, b, e, y, 2, blk(c, s % 2 ? stone : stone2, trim, stone, { wFrac: 0.68, winH: 0.056, floorH: 0.095, bayW: c.bay * 0.9 }), t * 13 + s);
      // glass skin on the two outward faces
      const lit = c.lit > 0 && !c.boarded && hash01(c.seed + t * 7 + s, 2, 5357) < 0.6;
      const tintCol = dayGlassTint(glass, WARM_LIT, lit, 0.14);
      const nu = ou < 0 ? -1 : 1, nv = ov < 0 ? -1 : 1;
      f.face(f.b.g, nu < 0 ? a : b, (d + e) / 2, nu, 0, -(e - d) / 2 + 0.012, (e - d) / 2 - 0.012, y + 0.02, y + h - 0.02, tintCol, lit ? 0.3 : 0, 0.0095);
      f.face(f.b.g, (a + b) / 2, nv < 0 ? d : e, 0, nv, -(b - a) / 2 + 0.012, (b - a) / 2 - 0.012, y + 0.02, y + h - 0.02, tintCol, lit ? 0.3 : 0, 0.0095);
      y += h;
      // planters on each ledge
      const pu = eu * hu - Math.sign(du) * 0.04, pv = ev * hv - Math.sign(dv) * 0.04;
      f.ellipsoid(f.b.s, pu, y + 0.022, pv, 0.027, 0.024, 0.027, green, 6, 3);
    }
    f.rbox(f.b.s, (ou + du * 0.08) * hu - 0.02, (ov + dv * 0.08) * hv - 0.02, (ou + du * 0.08) * hu + 0.02, (ov + dv * 0.08) * hv + 0.02, y, 0.11, trim);
  });
  lantern(c, hu * 0.3, hv * 0.5, pt + 0.06);
  arch(c, hu * 0.3, hv * 0.76, 0, 1, 0, 0.055, Y0, Y0 + 0.13, rgb('#3a3028'), 0.012);
  detail(f, () => {
    for (const [du, dv] of [[0.5, 0.45], [0.2, 0.3], [0.68, 0.2]]) f.tree(du * hu, dv * hv, 0.08, c.rr(3), false, pt + 0.012);
  });
}

// Real reference: shipping-container student housing (Keetwonen, Amsterdam): coloured steel boxes stacked in bond, glazed ends, open galleries.
function buildContainerStudentStacks(lot: Lot): void {
  const c = mk(lot, 5365);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#9c988c')), 0, Y0);
  const cols = [rgb('#c8462f'), rgb('#2f6fa8'), rgb('#e0a52c'), rgb('#3f8a5c'), rgb('#dcd8cc'), rgb('#7a5a9a')];
  const steel = c.wc(rgb('#4a5058'));
  const ch = 0.1;
  const cw = 0.14 * Math.max(1, hu * 1.05);
  const len = hv * 0.62;
  const n = Math.max(4, Math.floor((hu * 1.66) / cw));
  const w = (hu * 1.66) / n;
  const hmax = 5 + c.grow;
  const u0 = -hu * 0.86;
  for (let i = 0; i < n; i++) {
    const h = Math.max(2, hmax - ((i * 3 + c.seed) % 3));
    for (let k = 0; k < h; k++) {
      // bond: alternate storeys slide forward and back
      const v0 = -hv * 0.82 + (k % 2) * 0.07;
      const v1 = v0 + len;
      const a = u0 + i * w + 0.005, b = u0 + (i + 1) * w - 0.005;
      const col = c.wc(cols[(i * 2 + k * 3 + c.seed) % cols.length]);
      const y = Y0 + k * ch;
      f.rbox(f.b.s, a, v0, b, v1, y, ch - 0.004, col, { top: shade(col, 1.08) });
      pane(c, (a + b) / 2, v1, 0, 1, -w * 0.3, w * 0.3, y + 0.018, y + ch - 0.022, i * 11 + k);
      pane(c, (a + b) / 2, v0, 0, -1, -w * 0.3, w * 0.3, y + 0.018, y + ch - 0.022, i * 11 + k + 100);
      detail(f, () => {
        for (const s of [-1, 1]) f.face(f.b.s, (a + b) / 2, v1, 0, 1, s * w * 0.36 - 0.004, s * w * 0.36 + 0.004, y + 0.004, y + ch - 0.008, shade(col, 0.7), 0, 0.002);
      });
    }
  }
  // open access galleries and two stair towers across the yard face
  const gv = -hv * 0.82 + len + 0.09;
  for (let k = 1; k < hmax - 1; k++) {
    const y = Y0 + k * ch - 0.008;
    f.rbox(f.b.s, u0, gv, u0 + n * w, gv + 0.055, y, 0.008, steel);
    f.rbox(f.b.m, u0, gv + 0.049, u0 + n * w, gv + 0.053, y + 0.036, 0.004, steel);
  }
  for (let i = 0; i <= 4; i++) f.box(f.b.s, u0 + 0.01 + (i / 4) * (n * w - 0.02), Y0, gv + 0.047, 0.01, (hmax - 2) * ch + 0.04, 0.01, steel);
  for (const s of [-1, 1]) {
    const su = s * hu * 0.5;
    f.rbox(f.b.s, su - 0.045, gv + 0.058, su + 0.045, gv + 0.14, Y0, (hmax - 1) * ch, c.wc(cols[s < 0 ? 2 : 0]), { top: steel });
    for (let k = 0; k < hmax - 1; k++) pane(c, su, gv + 0.14, 0, 1, -0.014, 0.014, Y0 + k * ch + 0.025, Y0 + k * ch + 0.07, 200 + k + s);
  }
  lantern(c, 0, gv + 0.06, Y0 + 0.07);
  detail(f, () => {
    for (let i = 0; i < 4; i++) emitFrontageProp(f, -hu * 0.3 + i * hu * 0.2, hv * 0.82, Y0, 'rack');
    bench(f, 0, hv * 0.66, true, Y0);
  });
}

// Real reference: L'Arbre Blanc, Montpellier (Sou Fujimoto, 2019): a white tower bristling with long cantilevered balconies and shade pergolas.
function buildBranchingBalconyTower(lot: Lot): void {
  const c = mk(lot, 5367);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#c6bfaa')), 0, Y0);
  const white = c.wc(rgb('#f4f2ea'));
  const shade1 = c.wc(rgb('#dcd8cc'));
  const a = hu * 0.34, b = hv * 0.3;
  const fl = 13 + c.grow * 3;
  const top = wing(c, -a, -b, a, b, Y0, fl, blk(c, white, shade1, shade1, { wFrac: 0.6, winH: 0.064, bayW: c.bay * 0.9 }), 1);
  const reach = Math.min(0.24, hu * 0.42);
  for (let k = 1; k < fl; k++) {
    const y = Y0 + k * FLOOR_H + 0.002;
    f.rbox(f.b.s, -a - 0.012, -b - 0.012, a + 0.012, b + 0.012, y - 0.008, 0.012, white);
    for (let q = 0; q < 4; q++) {
      const h = hash01(c.seed + k * 17 + q, 4, 5358);
      if (h < 0.22) continue;
      const len = reach * (0.45 + hash01(c.seed + k + q * 29, 6, 5359) * 0.55);
      const along = q < 2 ? a : b;
      const t = (((k * 0.37 + q * 0.21) % 1) - 0.5) * along * 1.4;
      const w = Math.min(0.11, along * 0.6);
      const sgn = q % 2 ? -1 : 1;
      const edge = q < 2 ? b : a;
      const n0 = sgn * (edge + 0.012), n1 = sgn * (edge + 0.012 + len);
      const lo = Math.min(n0, n1), hi = Math.max(n0, n1);
      if (q < 2) f.rbox(f.b.s, t - w / 2, lo, t + w / 2, hi, y - 0.0035, 0.009, white, { top: shade1 });
      else f.rbox(f.b.s, lo, t - w / 2, hi, t + w / 2, y - 0.0035, 0.009, white, { top: shade1 });
      detail(f, () => {
        const end = n1 - sgn * 0.008;
        for (const s of [-1, 1]) {
          const pu = q < 2 ? t + s * (w / 2 - 0.008) : end;
          const pv = q < 2 ? end : t + s * (w / 2 - 0.008);
          f.box(f.b.m, pu, y + 0.0055, pv, 0.005, 0.03, 0.005, IRON);
        }
      });
    }
  }
  parapet(f, -a, -b, a, b, top, 0.03, 0.016, white);
  // roof bar pergola
  for (const su of [-1, 1]) for (const sv of [-1, 1]) f.box(f.b.s, su * a * 0.7, top, sv * b * 0.7, 0.014, 0.09, 0.014, white);
  for (let i = 0; i < 6; i++) f.rbox(f.b.s, -a * 0.85, -b * 0.78 + i * b * 0.3, a * 0.85, -b * 0.78 + i * b * 0.3 + 0.014, top + 0.09, 0.01, white);
  const lit = c.lit > 0 && !c.boarded;
  f.rbox(f.b.g, -a + 0.01, b + 0.004, a - 0.01, b + 0.008, Y0 + 0.012, 0.074, dayGlassTint(c.wc(rgb('#5f8ea4')), WARM_LIT, lit, 0.14), lit ? { e: 0.4 } : {});
  lantern(c, 0, b + 0.09, Y0 + 0.05);
  detail(f, () => {
    f.cyl(f.b.s, -hu * 0.55, Y0, hv * 0.66, 0.08, 0.008, c.wc(rgb('#4fa0b8')), 12, 0.08);
    for (const [du, dv] of [[0.7, 0.7], [0.5, 0.82], [-0.8, -0.7], [0.78, -0.72]]) f.tree(du * hu, dv * hv, 0.09, c.rr(2), false, Y0);
  });
}

// Real reference: Sky Habitat, Singapore (Safdie Architects, 2015): two stepping towers joined by planted sky bridges with a rooftop-level pool.
function buildSkyBridgeSteppedPair(lot: Lot): void {
  const c = mk(lot, 5369);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b9b6a8')), 0, Y0);
  const cream = c.wc(rgb('#e6e0d0'));
  const sand = c.wc(rgb('#c9bda4'));
  const green = c.wc(rgb('#6f9c4c'));
  const bridge = c.wc(rgb('#f2efe6'));
  const tiers = 5 + c.grow;
  const inner = hu * 0.3;
  const th = 2 * FLOOR_H + 0.025;
  const widths: number[] = [];
  for (const s of [-1, 1]) {
    let y = Y0;
    for (let t = 0; t < tiers; t++) {
      // both towers step back on the outside and the front as they rise
      const outer = hu * (0.88 - (0.4 * t) / tiers);
      const a = s < 0 ? -outer : inner, b = s < 0 ? -inner : outer;
      const d = -hv * 0.62, e = hv * (0.66 - (0.74 * t) / tiers);
      y = wing(c, a, d, b, e, y, 2, blk(c, t % 2 ? sand : cream, shade(sand, 0.9), sand, { wFrac: 0.66, winH: 0.058 }), t * 2 + (s > 0 ? 1 : 0));
      // the exposed ledge is a garden
      const eNext = hv * (0.66 - (0.74 * (t + 1)) / tiers);
      f.rbox(f.b.s, a + 0.02, Math.max(d + 0.02, eNext + 0.014), b - 0.02, e - 0.016, y + 0.002, 0.016, green);
      f.rbox(f.b.s, a - 0.004, e - 0.012, b + 0.004, e + 0.006, y - 0.004, 0.03, bridge);
      widths[t] = e;
    }
    f.box(f.b.s, s * (inner + 0.07), y, -hv * 0.4, 0.09, 0.08, 0.14, cream, { top: sand });
  }
  // two sky bridges across the gap, the upper one carrying the pool
  const lit = c.lit > 0 && !c.boarded;
  const deck = (t: number, pool: boolean): void => {
    const y = Y0 + t * th - 0.04;
    const d = -hv * 0.54, e = -hv * 0.3;
    f.rbox(f.b.s, -inner, d, inner, e, y, 0.042, bridge);
    if (pool) f.flat(lit ? f.b.e : f.b.s, -inner + 0.03, d + 0.025, inner - 0.03, e - 0.025, y + 0.044, c.wc(rgb('#3fb0d0')), lit ? 2.6 : 0);
    else {
      f.rbox(f.b.s, -inner + 0.02, d + 0.02, inner - 0.02, e - 0.02, y + 0.044, 0.012, green);
      detail(f, () => {
        for (let i = -1; i <= 1; i++) f.dome(f.b.s, i * inner * 0.55, y + 0.054, (d + e) / 2, 0.022, c.wc(GREEN_DEEP), 6, 2, 1.1);
      });
    }
  };
  deck(Math.floor(tiers / 2), false);
  deck(tiers - 1, true);
  f.rbox(f.b.s, -0.022, -hv * 0.6, 0.022, hv * 0.86, Y0, 0.008, c.wc(rgb('#d8d0bc')));
  f.flat(lit ? f.b.e : f.b.s, -inner + 0.04, -hv * 0.1, -0.04, hv * 0.4, Y0 + 0.012, c.wc(rgb('#3fb0d0')), lit ? 2.6 : 0);
  lantern(c, 0.07, hv * 0.3, Y0 + 0.05);
  palm(c, inner * 0.55, hv * 0.5, 0.14);
  palm(c, inner * 0.5, hv * 0.05, 0.12);
  hedge(c, -hu * 0.86, -0.07, hv * 0.86, 0.04);
  hedge(c, 0.07, hu * 0.86, hv * 0.86, 0.04);
}

// Real reference: VitraHaus, Weil am Rhein (Herzog & de Meuron, 2010): long gable-shaped "houses" stacked across one another, here as homes.
function buildStackedGableHouses(lot: Lot): void {
  const c = mk(lot, 5371);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#a9b88a')), 0, Y0);
  const char = c.wc(rgb('#5c6168'));
  const white = c.wc(rgb('#f0ede4'));
  const larch = c.wc(rgb('#c08a54'));
  const skins = [char, white, larch];
  const lit = c.lit > 0 && !c.boarded;
  const bodyH = 0.17;
  const roofH = 0.085;
  /** One extruded gabled house: walls, pitched roof and a fully glazed end. */
  const house = (um: number, vm: number, len: number, wid: number, y: number, alongU: boolean, i: number): void => {
    const col = skins[(i + c.seed) % 3];
    const trim = col === white ? char : white;
    const a = alongU ? um - len / 2 : um - wid / 2, b = alongU ? um + len / 2 : um + wid / 2;
    const d = alongU ? vm - wid / 2 : vm - len / 2, e = alongU ? vm + wid / 2 : vm + len / 2;
    f.rbox(f.b.s, a, d, b, e, y, bodyH, col);
    f.gable(f.b.s, um, y + bodyH, vm, b - a, e - d, roofH, shade(col, 0.88), alongU, 0.006);
    const glass = dayGlassTint(c.wc(rgb('#5a86a0')), WARM_LIT, lit, 0.15);
    const hw = wid * 0.4;
    for (const s of [-1, 1]) {
      const cu = alongU ? (s < 0 ? a : b) : um, cv = alongU ? vm : (s < 0 ? d : e);
      const nu = alongU ? s : 0, nv = alongU ? 0 : s;
      const on = lit && hash01(c.seed + i * 5 + s, 8, 5360) < 0.75;
      f.face(f.b.g, cu, cv, nu, nv, -hw, hw, y + 0.022, y + bodyH - 0.012, glass, on ? 0.32 : 0, 0.0095);
      f.face(f.b.s, cu, cv, nu, nv, -0.004, 0.004, y + 0.022, y + bodyH - 0.012, trim, 0, 0.013);
      f.face(f.b.s, cu, cv, nu, nv, -hw, hw, y + bodyH * 0.52, y + bodyH * 0.52 + 0.01, trim, 0, 0.013);
    }
    // a few square windows down the long flanks
    const n = Math.max(2, Math.floor(len / 0.2));
    for (let q = 0; q < n; q++) {
      const t = -len / 2 + ((q + 0.5) / n) * len;
      for (const s of [-1, 1]) pane(c, alongU ? um + t : um + s * wid / 2, alongU ? vm + s * wid / 2 : vm + t, alongU ? 0 : s, alongU ? s : 0, -0.028, 0.028, y + 0.045, y + 0.115, i * 23 + q * 2 + (s > 0 ? 1 : 0));
    }
  };
  const W = Math.min(0.3, hu * 0.56);
  const step = bodyH + 0.012;
  const layers = 4 + c.grow;
  let n = 0;
  for (let k = 0; k < layers; k++) {
    const alongU = k % 2 === 1;
    const y = Y0 + k * step;
    const top = k === layers - 1;
    for (const s of top ? [1] : [-1, 1]) {
      const off = s * (0.5 - (k % 3) * 0.1) * (alongU ? hv : hu);
      const len = (alongU ? hu : hv) * (1.58 - (k % 2) * 0.12 - k * 0.04);
      const slide = ((k + (s > 0 ? 1 : 0)) % 3 - 1) * 0.06 * (alongU ? hu : hv);
      if (alongU) house(slide, off, len, W, y, true, n++);
      else house(off, slide, len, W, y, false, n++);
    }
  }
  // posts under the overhanging ends, and a forecourt light
  for (const s of [-1, 1]) f.box(f.b.s, s * hu * 0.5, Y0, hv * 0.82, 0.02, step - 0.006, 0.02, white);
  lantern(c, 0, hv * 0.72, Y0 + 0.08);
  detail(f, () => {
    f.box(f.b.m, 0, Y0, hv * 0.72, 0.007, 0.08, 0.007, IRON);
    f.tree(-hu * 0.02, hv * 0.02, 0.1, c.rr(2), false, Y0);
    for (const s of [-1, 1]) f.tree(s * hu * 0.86, hv * 0.84, 0.08, c.rr(3), false, Y0);
  });
}

// Real reference: WoZoCo, Amsterdam-Osdorp (MVRDV, 1997): a slender block with big wooden boxes of flats cantilevered off one face.
function buildCantileverBoxFlats(lot: Lot): void {
  const c = mk(lot, 5373);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#8fae6c')), 0, Y0);
  const dark = c.wc(rgb('#6a625a'));
  const trim = c.wc(rgb('#e8e2d2'));
  const larch = c.wc(rgb('#cf9a5c'));
  const tints = [rgb('#e0563c'), rgb('#f0c23c'), rgb('#3f9ac0'), rgb('#62b05a'), rgb('#e88ab0'), rgb('#f2efe6')];
  const lit = c.lit > 0 && !c.boarded;
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.62, v1 = -hv * 0.1;
  const fl = 7 + c.grow * 2;
  const top = wing(c, u0, v0, u1, v1, Y0, fl, blk(c, dark, trim, dark, { wFrac: 0.82, winH: 0.048 }), 1);
  // cantilevered boxes: each two bays wide, one or two storeys, staggered over the face
  const cols = c.big ? 5 : 3;
  const cw = (u1 - u0) / cols;
  for (let i = 0; i < cols; i++) {
    let k = 2 + ((i * 2 + c.seed) % 3);
    let q = 0;
    while (k + 2 <= fl) {
      const tall = (i + q) % 2 === 0 ? 2 : 1;
      const a = u0 + i * cw + 0.016, b = u0 + (i + 1) * cw - 0.016;
      const reach = hv * 0.34 + ((i + q * 2) % 3) * hv * 0.1;
      const y = Y0 + k * FLOOR_H - 0.004;
      const h = tall * FLOOR_H - 0.014;
      f.rbox(f.b.s, a, v1 - 0.004, b, v1 + reach, y, h, larch, { top: shade(larch, 0.85) });
      for (let t = 0; t < tall; t++) {
        pane(c, (a + b) / 2, v1 + reach, 0, 1, -(b - a) * 0.34, (b - a) * 0.34, y + t * FLOOR_H + 0.018, y + t * FLOOR_H + 0.072, i * 31 + k + t, WIN_DAY, 0.008);
        pane(c, b, v1 + reach / 2, 1, 0, -reach * 0.3, reach * 0.3, y + t * FLOOR_H + 0.018, y + t * FLOOR_H + 0.072, i * 37 + k + t, WIN_DAY, 0.004);
      }
      // coloured glass balcony tray under the box front
      const col = c.wc(tints[(i + q * 2 + c.seed) % tints.length]);
      f.rbox(f.b.s, a + 0.012, v1 + reach, b - 0.012, v1 + reach + 0.032, y + 0.004, 0.034, col, { top: trim });
      k += tall + 2;
      q++;
    }
  }
  parapet(f, u0, v0, u1, v1, top, 0.026, 0.016, trim);
  f.rbox(f.b.s, u0 + 0.08, v0 + 0.04, u0 + 0.24, v1 - 0.04, top, 0.07, larch, { top: dark });
  // glazed lobby, path and pond
  f.rbox(f.b.g, -0.12, v1 + 0.01, 0.12, v1 + 0.07, Y0, 0.1, dayGlassTint(c.wc(rgb('#6fa0b8')), WARM_LIT, lit, 0.15), lit ? { e: 0.42 } : {});
  f.rbox(f.b.s, -0.14, v1, 0.14, v1 + 0.09, Y0 + 0.102, 0.012, trim);
  lantern(c, 0.14, v1 + 0.1, Y0 + 0.05);
  f.cyl(f.b.s, hu * 0.5, Y0, hv * 0.66, Math.min(hu, hv) * 0.18, 0.008, c.wc(rgb('#4fa0b8')), 12);
  detail(f, () => {
    for (const du of [-0.72, -0.44, -0.16]) f.tree(du * hu, hv * 0.74, 0.09, c.rr(2), false, Y0);
  });
}

// Real reference: BedZED, Hackbridge (ZEDfactory, 2002): terraced flats with curved south glazing, solar roofs and colourful rotating wind cowls.
function buildWindCowlEcoTerraces(lot: Lot): void {
  const c = mk(lot, 5375);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#98a878')), 0, Y0);
  const brick = c.wc(rgb('#c8a060'));
  const timber = c.wc(rgb('#8a6440'));
  const white = c.wc(rgb('#f0ece0'));
  const pv = c.wc(rgb('#2f4470'));
  const sedum = c.wc(rgb('#8a9a4a'));
  const cowls = [rgb('#e24a32'), rgb('#f2c22e'), rgb('#2f86c0'), rgb('#4aa862')];
  const lit = c.lit > 0 && !c.boarded;
  const rows = c.grow > 1 ? 3 : 2;
  const depth = (hv * 1.66) / rows;
  const fl = 3 + (c.big ? 1 : 0);
  for (let r = 0; r < rows; r++) {
    const v0 = -hv * 0.84 + r * depth, v1 = v0 + depth * 0.62;
    const u0 = -hu * (r % 2 ? 0.74 : 0.86), u1 = hu * (r % 2 ? 0.86 : 0.74);
    const top = wing(c, u0, v0, u1, v1, Y0, fl - (r === rows - 1 ? 1 : 0), blk(c, r % 2 ? timber : brick, white, sedum, { wFrac: 0.4, winH: 0.056 }), r);
    // curved sun-space glazing stepping out from the ground storeys
    const glass = dayGlassTint(c.wc(rgb('#7ab0c0')), WARM_LIT, lit, 0.14);
    const gv = v1 + depth * 0.22;
    const yk = Y0 + FLOOR_H * 1.5;
    f.quad(f.b.g, [u0 + 0.02, Y0 + 0.012, gv], [u1 - 0.02, Y0 + 0.012, gv], [u1 - 0.02, yk, gv - 0.018], [u0 + 0.02, yk, gv - 0.018], glass, lit ? 0.3 : 0);
    f.quad(f.b.g, [u0 + 0.02, yk, gv - 0.018], [u1 - 0.02, yk, gv - 0.018], [u1 - 0.02, yk + 0.07, v1 + 0.008], [u0 + 0.02, yk + 0.07, v1 + 0.008], glass, lit ? 0.3 : 0);
    const nm = Math.max(3, Math.round((u1 - u0) / 0.14));
    for (let i = 0; i <= nm; i++) {
      const x = u0 + 0.02 + (i / nm) * (u1 - u0 - 0.04);
      f.box(f.b.s, Math.max(u0 + 0.026, Math.min(u1 - 0.026, x)), Y0, gv + 0.004, 0.012, yk - Y0, 0.008, white);
      detail(f, () => emitStrut(f, f.b.s, [x, yk + 0.004, gv - 0.012], [x, yk + 0.075, v1 + 0.012], 0.004, white));
    }
    // sloping solar roof over a sedum deck
    const vm = v0 + (v1 - v0) * 0.55;
    f.quad(f.b.s, [u0 + 0.02, top + 0.012, v1 - 0.012], [u1 - 0.02, top + 0.012, v1 - 0.012], [u1 - 0.02, top + 0.085, vm], [u0 + 0.02, top + 0.085, vm], pv);
    f.quad(f.b.s, [u1 - 0.02, top + 0.012, vm], [u0 + 0.02, top + 0.012, vm], [u0 + 0.02, top + 0.085, vm], [u1 - 0.02, top + 0.085, vm], white);
    f.tri(f.b.s, [u1 - 0.02, top + 0.012, v1 - 0.012], [u1 - 0.02, top + 0.012, vm], [u1 - 0.02, top + 0.085, vm], white);
    f.tri(f.b.s, [u0 + 0.02, top + 0.012, vm], [u0 + 0.02, top + 0.012, v1 - 0.012], [u0 + 0.02, top + 0.085, vm], white);
    // wind cowls: a stack, a bright hood and its vane
    const nc = Math.max(3, Math.round((u1 - u0) / 0.25));
    for (let i = 0; i < nc; i++) {
      const x = u0 + ((i + 0.5) / nc) * (u1 - u0);
      const col = c.wc(cowls[(i + r + c.seed) % 4]);
      const cv = v0 + (v1 - v0) * 0.24;
      f.cyl(f.b.s, x, top, cv, 0.018, 0.075, white, 6, 0.018);
      f.cyl(f.b.s, x, top + 0.075, cv, 0.036, 0.042, col, 8, 0.026, col);
      f.rbox(f.b.s, x - 0.006, cv - 0.075, x + 0.006, cv - 0.028, top + 0.082, 0.044, col);
    }
    lantern(c, u0 + 0.03, gv + 0.024, Y0 + 0.05);
    hedge(c, u0 + 0.08, u1 - 0.02, v0 + depth * 0.93, 0.03);
  }
  // high-level footbridge linking the terraces
  const bx = hu * 0.2;
  const by = Y0 + 2 * FLOOR_H + 0.02;
  f.rbox(f.b.s, bx - 0.025, -hv * 0.84 + depth * 0.62, bx + 0.025, -hv * 0.84 + depth, by, 0.016, timber);
}

// Real reference: Genex Tower / Western City Gate, Belgrade (Mihajlo Mitrovic, 1977): two unequal brutalist towers bridged at the top under a round crown.
function buildCityGateTowers(lot: Lot): void {
  const c = mk(lot, 5377);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#aaa596')), 0, Y0);
  const conc = c.wc(rgb('#c2bbaa'));
  const rib = c.wc(rgb('#958e7e'));
  const roof = c.wc(rgb('#8a857a'));
  const rust = c.wc(rgb('#b06a40'));
  const fl = 13 + c.grow * 3;
  const w = hu * 0.36, d = hv * 0.36;
  const xc = hu * 0.48;
  const wl = wing(c, -xc - w, -d, -xc + w, d, Y0, fl, blk(c, conc, rib, roof, { wFrac: 0.66, winH: 0.05 }), 1);
  const wr = wing(c, xc - w, -d, xc + w, d, Y0, fl - 3, blk(c, shade(conc, 0.95), rib, roof, { wFrac: 0.66, winH: 0.05 }), 2);
  for (const [s, top] of [[-1, wl], [1, wr]]) {
    const um = s * xc;
    // round-shouldered service core standing proud of each tower's outer face
    const cu = um + s * w;
    f.rbox(f.b.s, Math.min(cu, cu + s * 0.07), -d * 0.5, Math.max(cu, cu + s * 0.07), d * 0.5, Y0, top - Y0 + 0.09, rib, { top: conc });
    for (const vv of [-d * 0.5, d * 0.5]) f.cyl(f.b.s, cu + s * 0.035, Y0, vv, 0.034, top - Y0 + 0.11, conc, 8, 0.034, rib);
    for (let y = 3; y < fl - 4; y += 3) f.rbox(f.b.s, um - w - 0.014, -d - 0.014, um + w + 0.014, d + 0.014, Y0 + y * FLOOR_H - 0.008, 0.018, rust);
    parapet(f, um - w, -d, um + w, d, top, 0.04, 0.02, conc);
  }
  // the bridge at the shorter tower's roof
  const by = wr - 2 * FLOOR_H;
  wing(c, -xc + w + 0.002, -d * 0.55, xc - w - 0.002, d * 0.55, by, 2, blk(c, conc, rib, roof, { wFrac: 0.82, winH: 0.064, blind: [1, 3] }), 3);
  f.rbox(f.b.s, -xc + w, -d * 0.62, xc - w, d * 0.62, by - 0.022, 0.022, rib);
  // round restaurant crown on the taller tower
  const r = Math.min(w, d) * 1.02;
  const lit = c.lit > 0 && !c.boarded;
  f.cyl(f.b.s, -xc, wl, 0, r * 0.4, 0.07, rib, 8, r * 0.4);
  f.cyl(f.b.s, -xc, wl + 0.07, 0, r * 0.7, 0.03, conc, 12, r, conc);
  f.cyl(lit ? f.b.g : f.b.s, -xc, wl + 0.1, 0, r * 0.95, 0.07, dayGlassTint(c.wc(rgb('#567f98')), WARM_LIT, lit, 0.15), 12, r * 0.95, rib, lit ? 0.45 : 0);
  f.cyl(f.b.s, -xc, wl + 0.17, 0, r, 0.025, conc, 12, r * 0.8, roof);
  f.cyl(f.b.m, -xc, wl + 0.19, 0, 0.007, 0.13, rib, 4, 0.003);
  if (lit) f.box(f.b.e, -xc, wl + 0.32, 0, 0.022, 0.022, 0.022, rgb('#ff5a3c'), { e: 2.7 });
  // low shop base across the gate
  const st = wing(c, -xc + w + 0.004, d * 0.62, xc - w - 0.004, hv * 0.66, Y0, 1, blk(c, rust, rib, roof, { shop: true, blind: [1, 3] }), 4);
  parapet(f, -xc + w + 0.004, d * 0.62, xc - w - 0.004, hv * 0.66, st, 0.02, 0.012, conc);
  lantern(c, 0, hv * 0.69, Y0 + 0.1);
  detail(f, () => {
    for (const du of [-0.6, -0.2, 0.2, 0.6]) emitFrontageProp(f, du * hu, hv * 0.82, Y0, 'planter');
    lampPost(f, -hu * 0.8, hv * 0.8, Y0, 0.09, c.lit > 0);
    lampPost(f, hu * 0.8, hv * 0.8, Y0, 0.09, c.lit > 0);
  });
}

// Real reference: the Yick Cheong "Monster Building", Quarry Bay, Hong Kong (1960s): a dense E-shaped wall of flats with patched paint, cages and roof shacks.
function buildDenseEComb(lot: Lot): void {
  const c = mk(lot, 5379);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#8c8a86')), 0, Y0);
  const paints = [rgb('#d9b8a8'), rgb('#b9cbb4'), rgb('#e2d4a6'), rgb('#aec2d2'), rgb('#cfc8ba')];
  const trim = c.wc(rgb('#e6e2d8'));
  const roof = c.wc(rgb('#9a968e'));
  const cage = c.wc(rgb('#6a7076'));
  const tin = c.wc(rgb('#6f9a8c'));
  const lit = c.lit > 0 && !c.boarded;
  const fl = 11 + c.grow * 2;
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.86, vb = -hv * 0.4, v1 = hv * 0.66;
  const col = (i: number): RGB => c.wc(paints[(i + c.seed) % paints.length]);
  const style = (i: number): BlockStyle => blk(c, col(i), trim, roof, { wFrac: 0.6, winH: 0.052, bayW: c.bay * 0.95 });
  // back spine and three teeth
  const ta = wing(c, u0, v0, u1, vb, Y0, fl, style(0), 1);
  const tw = (u1 - u0) * 0.22;
  const teeth: Array<[number, number]> = [[u0, u0 + tw], [-tw / 2, tw / 2], [u1 - tw, u1]];
  const tops: number[] = [];
  teeth.forEach(([a, b], i) => {
    tops[i] = wing(c, a, vb + 0.002, b, v1, Y0, fl - (i === 1 ? 2 : 1), { ...style(i + 1), blind: [2] }, i + 2);
    // patches of different paint and clusters of air conditioners and window cages
    detail(f, () => {
      for (let q = 0; q < fl - 2; q++) {
        const h = hash01(c.seed + i * 41 + q, 12, 5361);
        const x = a + 0.03 + hash01(c.seed + i + q * 7, 13, 5362) * (b - a - 0.06);
        const y = Y0 + q * FLOOR_H + 0.028;
        if (h < 0.4) f.box(f.b.s, x, y, v1 + 0.012, 0.03, 0.022, 0.018, trim);
        else if (h < 0.7) f.box(f.b.m, x, y, v1 + 0.014, 0.044, 0.05, 0.022, cage);
        else f.face(f.b.s, x, v1, 0, 1, -0.022, 0.022, y - 0.02, y, col(q), 0, 0.009);
      }
    });
    parapet(f, a, vb + 0.002, b, v1, tops[i], 0.03, 0.016, trim);
    // rooftop shacks of corrugated sheet
    f.rbox(f.b.s, a + 0.03, vb + 0.08, b - 0.04, vb + 0.2, tops[i], 0.07, col(i + 3));
    f.gable(f.b.s, (a + b - 0.01) / 2, tops[i] + 0.072, vb + 0.14, b - a - 0.066, 0.132, 0.03, tin, true, 0.008);
    // ground-floor shop sign in neon
    const signCols = [rgb('#ff4a6a'), rgb('#3ad8c0'), rgb('#ffb02c')];
    const sc = signCols[(i + c.seed) % 3];
    if (lit) f.rbox(f.b.e, a + 0.02, v1 + 0.006, b - 0.02, v1 + 0.03, Y0 + 0.094, 0.03, sc, { e: 1.2 });
    else f.rbox(f.b.s, a + 0.02, v1 + 0.006, b - 0.02, v1 + 0.03, Y0 + 0.094, 0.03, mix(sc, cage, 0.65));
  });
  parapet(f, u0, v0, u1, vb, ta, 0.03, 0.016, trim);
  for (const du of [-0.55, 0.05, 0.6]) {
    f.cyl(f.b.s, du * hu, ta, (v0 + vb) / 2, 0.04, 0.085, tin, 8, 0.04, shade(tin, 1.2));
  }
  washing(c, u0 + tw + 0.01, -tw / 2 - 0.01, vb + 0.16, Y0 + 3 * FLOOR_H);
  washing(c, tw / 2 + 0.01, u1 - tw - 0.01, vb + 0.24, Y0 + 5 * FLOOR_H);
  lantern(c, -tw, v1 - 0.04, Y0 + 0.08);
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.box(f.b.s, -hu * 0.5 + i * hu * 0.33, Y0, hv * 0.8, 0.05, 0.03, 0.036, col(i), { top: trim });
  });
}

/** Yard props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  a2_ksar_towers: 'urn well crates wash',
  a2_pueblo_terraces: 'urn wash crates wood',
  a2_pune_wada: 'urn pump pots wash',
  a2_sarawak_longhouse: 'fish coop urn wash crates',
  a2_svan_towers: 'wood hay well cart',
  a2_galleried_yard: 'barrel cart crates bench hay',
  a2_peabody_yard: 'wash bench pump bins',
  a2_familistere_atrium: 'bench lamp planter cafe',
  a2_boundary_bandstand: 'bench bench lamp flowers',
  a2_chicago_courtyard: 'bins bike bench flowers',
  a2_triple_decker: 'bins wash bench mail bike',
  a2_montreal_stairs: 'bike bins bench pots',
  a2_boca_conventillo: 'wash pots barrel cafe',
  a2_telaviv_bauhaus: 'planter cafe bike bench',
  a2_heliopolis_arcades: 'cafe lamp planter urn',
  a2_stalin_spire: 'lamp topiary bench bollards',
  a2_havana_portico: 'cafe lamp bike pots',
  a2_nikiszowiec_arches: 'bench wash coop bins',
  a2_garden_quadrangle: 'bench birdbath flowers rack',
  a2_isokon_decks: 'planter bench bike rack',
  a2_naples_stair: 'wash vending crates cafe',
  a2_riga_gables: 'lamp bench cafe bike',
  a2_interlaced_bars: 'rack planter sandbox bench',
  a2_wave_tower: 'parasol planter lamp bench',
  a2_sky_window: 'planter bench rack lamp',
  a2_colossal_columns: 'lamp planter bench bollards',
  a2_red_casbah: 'urn cafe wash pots',
  a2_aframe_street: 'bike bins bbq bench',
  a2_butterfly_cluster: 'rack swing planter bench',
  a2_byker_wall: 'sandbox swing bench veg bins',
  a2_corner_verandah_tower: 'cafe vending bins bike',
  a2_craggy_valley: 'planter rocks bench rack',
  a2_container_students: 'rack picnic bbq vending bins',
  a2_branching_balconies: 'planter bench rack parasol',
  a2_sky_bridge_pair: 'bench planter lamp rack',
  a2_stacked_gable_houses: 'bike planter bench bins sandbox',
  a2_cantilever_boxes: 'planter rack parasol bench',
  a2_wind_cowl_terraces: 'veg rack butt sandbox',
  a2_city_gate_towers: 'lamp bollards planter bench',
  a2_dense_e_comb: 'bins rack swing bench',
};

export const RES_APARTMENTS2_CATALOG: readonly ResidentialExpansionEntry[] = dressed<ResidentialExpansionEntry>([
  { id: 'a2_ksar_towers', label: 'Atlas Ksar Family Towers', style: 'Rammed-Earth Ksar', fn: buildKsarTowers, structures: ['apartment'], minEra: 1 },
  { id: 'a2_pueblo_terraces', label: 'Adobe Ladder-Terrace Pueblo', style: 'Pueblo Adobe', fn: buildPuebloTerraces, structures: ['apartment'], minEra: 1 },
  { id: 'a2_pune_wada', label: 'Pune Wada Timber-Gallery Lodgings', style: 'Maharashtrian Wada', fn: buildPuneWada, structures: ['apartment'], minEra: 1 },
  { id: 'a2_sarawak_longhouse', label: 'Sarawak Riverside Longhouse', style: 'Iban Longhouse', fn: buildSarawakLonghouse, structures: ['apartment'], minEra: 1 },
  { id: 'a2_svan_towers', label: 'Svan Stone Watchtower Homes', style: 'Caucasus Highland', fn: buildSvanTowerHouses, structures: ['apartment'], minEra: 1 },
  { id: 'a2_galleried_yard', label: 'Galleried Coaching-Yard Lodgings', style: 'Tudor Galleried Yard', fn: buildGalleriedYard, structures: ['apartment'], minEra: 1 },
  { id: 'a2_peabody_yard', label: 'Peabody Stock-Brick Yard Estate', style: 'Victorian Philanthropic', fn: buildPeabodyYard, structures: ['apartment'], minEra: 2 },
  { id: 'a2_familistere_atrium', label: 'Glass-Roofed Atrium Familistere', style: 'Social Palace', fn: buildFamilistereAtrium, structures: ['apartment'], minEra: 2 },
  { id: 'a2_boundary_bandstand', label: 'Banded-Brick Blocks round a Bandstand', style: 'Arts and Crafts Estate', fn: buildBoundaryBandedBlocks, structures: ['apartment'], minEra: 3 },
  { id: 'a2_chicago_courtyard', label: 'Chicago Sun-Parlour Courtyard Flats', style: 'Chicago Courtyard', fn: buildChicagoCourtyard, structures: ['apartment'], minEra: 3 },
  { id: 'a2_triple_decker', label: 'New England Triple-Decker Porches', style: 'Triple-Decker', fn: buildTripleDeckerPorches, structures: ['apartment'], minEra: 2 },
  { id: 'a2_montreal_stairs', label: 'Montreal Outside-Staircase Plexes', style: 'Plateau Plex', fn: buildMontrealStairPlex, structures: ['apartment'], minEra: 2 },
  { id: 'a2_boca_conventillo', label: 'La Boca Painted-Tin Conventillo', style: 'Port Conventillo', fn: buildBocaConventillo, structures: ['apartment'], minEra: 2 },
  { id: 'a2_telaviv_bauhaus', label: 'White City Bow-Balcony Block', style: 'Levantine Bauhaus', fn: buildTelAvivBauhaus, structures: ['apartment'], minEra: 3 },
  { id: 'a2_heliopolis_arcades', label: 'Heliopolis Domed Arcade Mansions', style: 'Neo-Moorish', fn: buildHeliopolisArcades, structures: ['apartment'], minEra: 3 },
  { id: 'a2_stalin_spire', label: 'Riverbank Spire Residences', style: 'Socialist Classicism', fn: buildStalinSpireResidences, structures: ['apartment'], minEra: 3 },
  { id: 'a2_havana_portico', label: 'Havana Portico Rooftop Solar', style: 'Caribbean Portico', fn: buildHavanaPortico, structures: ['apartment'], minEra: 2 },
  { id: 'a2_nikiszowiec_arches', label: 'Silesian Red-Window Arch Block', style: 'Miners\' Estate', fn: buildNikiszowiecArches, structures: ['apartment'], minEra: 3 },
  { id: 'a2_garden_quadrangle', label: 'Garden-City Great-Roof Quadrangle', style: 'Garden City', fn: buildGardenQuadrangle, structures: ['apartment'], minEra: 3 },
  { id: 'a2_isokon_decks', label: 'Streamlined Access-Deck Flats', style: 'Modern Movement', fn: buildIsokonDecks, structures: ['apartment'], minEra: 3 },
  { id: 'a2_naples_stair', label: 'Neapolitan Open-Stair Palazzo', style: 'Neapolitan Baroque', fn: buildNeapolitanStairPalazzo, structures: ['apartment'], minEra: 2 },
  { id: 'a2_riga_gables', label: 'Riga Sculpted-Gable Mansions', style: 'Art Nouveau', fn: buildRigaNouveauGables, structures: ['apartment'], minEra: 3 },
  { id: 'a2_interlaced_bars', label: 'Crosswise-Stacked Garden Bars', style: 'Stacked Block Village', fn: buildInterlacedBars, structures: ['apartment'], minEra: 5 },
  { id: 'a2_wave_tower', label: 'Rippled-Balcony Garden Tower', style: 'Wave Slab Modern', fn: buildWaveSlabTower, structures: ['apartment'], minEra: 5 },
  { id: 'a2_sky_window', label: 'Sky-Plaza Window Block', style: 'Neighbourhood Collage', fn: buildSkyWindowBlock, structures: ['apartment'], minEra: 5 },
  { id: 'a2_colossal_columns', label: 'Giant-Column Theatre Estate', style: 'Postmodern Classicism', fn: buildColossalColumnCourt, structures: ['apartment'], minEra: 4 },
  { id: 'a2_red_casbah', label: 'Red Stair-Maze Casbah', style: 'Mediterranean Postmodern', fn: buildRedCasbah, structures: ['apartment'], minEra: 4 },
  { id: 'a2_aframe_street', label: 'A-Frame Terraces over a Shopping Street', style: 'Megastructure Terrace', fn: buildAFrameStreetTerraces, structures: ['apartment'], minEra: 4 },
  { id: 'a2_butterfly_cluster', label: 'Butterfly Maisonette Cluster', style: 'Cluster Block', fn: buildButterflyCluster, structures: ['apartment'], minEra: 4 },
  { id: 'a2_byker_wall', label: 'Timber-Balcony Shelter Wall', style: 'Community Architecture', fn: buildBykerWallEstate, structures: ['apartment'], minEra: 4 },
  { id: 'a2_corner_verandah_tower', label: 'Corner-Terrace Climate Tower', style: 'Tropical Modernism', fn: buildCornerVerandahTower, structures: ['apartment'], minEra: 4 },
  { id: 'a2_craggy_valley', label: 'Craggy Valley Terrace Towers', style: 'Geological Modern', fn: buildCraggyValleyTowers, structures: ['apartment'], minEra: 5 },
  { id: 'a2_container_students', label: 'Container Student Village', style: 'Modular Reuse', fn: buildContainerStudentStacks, structures: ['apartment'], minEra: 5 },
  { id: 'a2_branching_balconies', label: 'White Tree Balcony Tower', style: 'Biomimetic Tower', fn: buildBranchingBalconyTower, structures: ['apartment'], minEra: 5 },
  { id: 'a2_sky_bridge_pair', label: 'Stepped Pair with Sky Gardens', style: 'Sky-Bridge Condo', fn: buildSkyBridgeSteppedPair, structures: ['apartment'], minEra: 5 },
  { id: 'a2_stacked_gable_houses', label: 'Criss-Cross Stacked Gable Homes', style: 'Stacked House Modern', fn: buildStackedGableHouses, structures: ['apartment'], minEra: 5 },
  { id: 'a2_cantilever_boxes', label: 'Cantilevered Timber-Box Flats', style: 'Dutch Experimental', fn: buildCantileverBoxFlats, structures: ['apartment'], minEra: 4 },
  { id: 'a2_wind_cowl_terraces', label: 'Wind-Cowl Solar Terraces', style: 'Zero-Carbon Housing', fn: buildWindCowlEcoTerraces, structures: ['apartment'], minEra: 5 },
  { id: 'a2_city_gate_towers', label: 'Bridged City-Gate Towers', style: 'Brutalist Gateway', fn: buildCityGateTowers, structures: ['apartment'], minEra: 4 },
  { id: 'a2_dense_e_comb', label: 'Crowded E-Comb Mega-Tenement', style: 'High-Density Vernacular', fn: buildDenseEComb, structures: ['apartment'], minEra: 4 },
], YARDS);
