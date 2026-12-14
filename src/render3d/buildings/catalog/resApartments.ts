/**
 * 35 apartment blocks ('apartment'). Registered via this file's RES_APARTMENTS_CATALOG array.
 *
 * Six Age I vernacular blocks (no plate glass, no concrete), fourteen Age II tenements and mansion blocks, and fifteen
 * Age III slabs, towers and megastructures. Every builder is its own massing (no shared whole-building builder).
 *
 * Invariants (see the 700-design catalog brief): merged vertex-colour batches only, everything inside
 * [-hu + 0.02, hu - 0.02] x [-hv + 0.02, hv - 0.02], zero emissive when dark or boarded, residential window glow in the
 * 0.23..0.88 band, steady lanterns at 2.85, neon at 0.9..2.0 only on signs, daytime glass via dayGlassTint, fine props
 * in detail(), crowns kept in the far LOD, salts and hash thirds inside 3450-3499.
 */
import {
  FLOOR_H,
  WIN_DAY,
  arcadeFront,
  balconyRow,
  bayStack,
  bench,
  chimneyStack,
  cornerTurret,
  decoCrown,
  detail,
  emitFrontageProp,
  farOnly,
  hash01,
  lampPost,
  mansard,
  mix,
  pad,
  parapet,
  pick,
  pitchedRoof,
  rgb,
  shade,
  steppedGable,
  stripedAwning,
  waterTank,
  weatherCol,
  windowedBlock,
  type BlockStyle,
  type Lot,
  type RGB,
} from '../kit.ts';
import { WARM_LIT, dayGlassTint, emitStrut } from '../world/shared.ts';
import { archFace } from '../heroKit.ts';
import type { ResidentialExpansionEntry } from '../residentialExpansion.ts';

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
  tall: boolean;
}

function mk(lot: Lot, prime: number): C {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const seed = lot.tx * prime + lot.ty * 47;
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB) => weatherCol(lot, c),
    seed,
    rr: (k: number) => hash01(seed + k * 19, k * 31 + 7, 3450 + (k % 50)),
    bay: 0.1 * Math.max(1, lot.hu * 1.25),
    big: lot.hu > 0.75,
    tall: lot.level >= 3,
  };
}

/** Block style with this file's defaults: own roofs, own doors, no auto clutter, scaled bays. */
function blk(c: C, wall: RGB, trim: RGB, roof: RGB, o: Partial<BlockStyle> = {}): BlockStyle {
  return { wall, trim, roof, lit: c.lit, boarded: c.boarded, clutter: false, entrance: false, parapet: false, bayW: c.bay, ...o };
}

/** Steady lantern (2.85 band); a dull unlit box when dark. */
function lantern(c: C, u: number, v: number, y: number, col: RGB = LANTERN): void {
  const f = c.f;
  if (c.lit > 0) f.box(f.b.e, u, y, v, 0.018, 0.02, 0.018, col, { e: 2.85 });
  else f.box(f.b.s, u, y, v, 0.018, 0.02, 0.018, rgb('#565c64'));
}

/** Door slab proud of the front wall at v = vEdge. */
function door(c: C, u: number, vEdge: number, y: number, w: number, h: number, col: RGB): void {
  c.f.rbox(c.f.b.s, u - w / 2, vEdge + 0.005, u + w / 2, vEdge + 0.013, y, h, col);
}

/** One custom window pane on a vertical plane (lit with the residential schedule when powered). */
function pane(c: C, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, k: number, day: RGB = WIN_DAY, off = 0.004): void {
  const f = c.f;
  const on = c.lit > 0 && hash01(c.seed + k * 13, k * 7 + 3, 3452) < c.lit * 0.85;
  if (on) f.face(f.b.e, cu, cv, nu, nv, t0, t1, y0, y1, mix(day, WARM_PANE, 0.1), 0.5 + hash01(c.seed + k, 5, 3453) * 0.3, off);
  else f.face(f.b.s, cu, cv, nu, nv, t0, t1, y0, y1, day, 0, off);
}

/** Glass box in the glass batch: reflective by day, residential glow at night on some boxes. */
function glassBox(c: C, u0: number, v0: number, u1: number, v1: number, y: number, h: number, base: RGB, k: number): void {
  const on = c.lit > 0 && hash01(c.seed + k * 11, k * 5 + 1, 3454) < c.lit * 0.8;
  const col = dayGlassTint(c.wc(base), WARM_LIT, on, 0.15);
  c.f.rbox(c.f.b.g, u0, v0, u1, v1, y, h, col, on ? { e: 0.55 } : {});
}

/** A run of chimney stacks along a ridge or parapet. */
function stacks(c: C, us: number[], v: number, y: number, col: RGB, h = 0.1, w = 0.036): void {
  for (const u of us) chimneyStack(c.f, u, v, y, h, col, w, false);
}

/** Pitched roof helper that keeps the eaves inside the footprint it is given. */
function roofOver(c: C, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB, o: { kind?: 'gable' | 'hip' | 'clipped_gable'; ridgeU?: boolean; overhang?: number; trim?: RGB; gableWall?: RGB; dormers?: number; chimney?: boolean } = {}): number {
  return pitchedRoof(c.f, u0, v0, u1, v1, y, h, col, {
    kind: o.kind ?? 'gable',
    ridgeU: o.ridgeU,
    overhang: o.overhang ?? 0.02,
    trim: o.trim,
    gableWall: o.gableWall,
    dormers: o.dormers,
    chimney: o.chimney,
    lit: c.lit,
    seed: c.seed,
  });
}

// ============================================================================
// AGE I (minEra 1): vernacular masonry, mud brick and timber. No plate glass, no concrete.
// ============================================================================

// Real reference: Ostia Antica insulae (brick-faced, four to five storeys, shop arcades, timber maeniana balconies). Window layout is generic, not surveyed.
function buildRomanInsula(lot: Lot): void {
  const c = mk(lot, 3461);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b8ab8e')), 0, Y0);
  const brick = c.wc(pick([rgb('#c0714a'), rgb('#b8643f'), rgb('#c97f55')], c.rr(1)));
  const trav = c.wc(rgb('#e6d8b8'));
  const tile = c.wc(rgb('#c4693f'));
  const timber = c.wc(rgb('#8a5e3a'));
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.8, v1 = hv * 0.58;
  const floors = (c.tall ? 5 : 4) + (c.big ? 1 : 0);
  const gH = FLOOR_H * 1.5;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, floors, blk(c, brick, trav, tile, { shop: true, cornice: false, winH: 0.05, wFrac: 0.5 }), c.seed);
  // shop arcade (tabernae) under the first balcony
  const nArc = Math.max(3, Math.round((u1 - u0) / 0.13));
  arcadeFront(f, u0 + 0.01, u1 - 0.01, v1, Y0, 0.1, 0.05, nArc, trav, c.wc(rgb('#9a8a6c')));
  // timber maeniana balconies on the first two upper floors
  for (let k = 0; k < 2 && k < floors - 1; k++) {
    balconyRow(f, u0 + 0.05, u1 - 0.05, v1 + 0.004, Y0 + gH + k * FLOOR_H + 0.02, 0.04, timber, shade(timber, 0.8), false);
  }
  // low hipped terracotta roof
  roofOver(c, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, topY, 0.06, tile, { kind: 'hip', overhang: 0.022 });
  lantern(c, 0, v1 + 0.032, Y0 + 0.088);
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.cyl(f.b.s, u0 + 0.08 + i * 0.045, Y0, v1 + 0.075, 0.014, 0.034, c.wc(rgb('#b8683c')), 6, 0.008);
  });
}

// Real reference: Shibam, Yemen: 16th-century mud-brick tower houses of five to eight storeys with lime-washed top storeys. Window pattern is generic.
function buildShibamTowerHouses(lot: Lot): void {
  const c = mk(lot, 3463);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#c9b58e')), 0, Y0);
  const mud = c.wc(pick([rgb('#b98a5c'), rgb('#c29768'), rgb('#ae8358')], c.rr(1)));
  const lime = c.wc(rgb('#f1e8d2'));
  const cap = c.wc(rgb('#a8825a'));
  const add = (c.tall ? 1 : 0) + (c.big ? 1 : 0);
  const towers: Array<[number, number, number, number, number]> = [
    [-0.52, 0.27, -0.1, 0.5, 5],
    [0.06, 0.27, 0.08, 0.56, 7],
    [0.62, 0.25, -0.2, 0.46, 4],
  ];
  towers.forEach(([cu, hw, cv, hd, fl], i) => {
    const u0 = (cu - hw) * hu, u1 = (cu + hw) * hu, v0 = (cv - hd) * hv, v1 = (cv + hd) * hv;
    const floors = fl + add;
    const y1 = windowedBlock(f, u0, v0, u1, v1, Y0, floors - 1, blk(c, mud, lime, cap, { cornice: false, bands: false, wFrac: 0.38, winH: 0.05, bayW: c.bay * 0.75 }), c.seed + i * 17);
    const yt = windowedBlock(f, u0, v0, u1, v1, y1, 1, blk(c, lime, shade(lime, 0.9), cap, { cornice: false, bands: false, wFrac: 0.5, winH: 0.055, bayW: c.bay * 0.75 }), c.seed + i * 17 + 5);
    parapet(f, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, yt, 0.022, 0.014, lime);
    for (const [mu, mv] of [[u0 + 0.006, v0 + 0.006], [u1 - 0.006, v0 + 0.006], [u0 + 0.006, v1 - 0.006], [u1 - 0.006, v1 - 0.006]]) {
      f.box(f.b.s, mu, yt + 0.022, mv, 0.02, 0.018, 0.02, lime);
    }
    const dc = (u0 + u1) / 2;
    archFace(f, f.b.s, dc, v1, 0, 1, 0, 0.026, Y0 + 0.012, Y0 + 0.085, c.wc(rgb('#4b3322')), 0, 0.006);
    if (i === 1) lantern(c, dc + 0.05, v1 + 0.012, Y0 + 0.07);
  });
  detail(f, () => {
    for (const pu of [-hu * 0.72, hu * 0.78]) {
      f.cyl(f.b.s, pu, Y0, hv * 0.82, 0.007, 0.1, c.wc(rgb('#6e5236')), 5, 0.005);
      f.dome(f.b.s, pu, Y0 + 0.1, hv * 0.82, 0.04, c.wc(rgb('#5e9a42')), 6, 2, 0.5);
    }
  });
}

// Real reference: Cairo and Tunis medina tenements (rab'): jettied upper floors on corbels with timber mashrabiya oriels. Layout is generic.
function buildMedinaMashrabiyaTenement(lot: Lot): void {
  const c = mk(lot, 3465);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#c4b392')), 0, Y0);
  const stone = c.wc(pick([rgb('#dcc9a2'), rgb('#d3bf98'), rgb('#e0cfae')], c.rr(1)));
  const trim = c.wc(rgb('#f0e6cf'));
  const wood = c.wc(rgb('#8c5c36'));
  const roof = c.wc(rgb('#bfae8c'));
  const ov = 0.03;
  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.8, v1 = hv * 0.5;
  const upF = c.tall || c.big ? 3 : 2;
  const y1 = windowedBlock(f, u0, v0, u1, v1, Y0, 1, blk(c, stone, trim, roof, { cornice: false, bands: false, winH: 0.045, wFrac: 0.38 }), c.seed);
  const top = windowedBlock(f, u0 - ov, v0, u1, v1 + ov, y1, upF, blk(c, shade(stone, 1.03), trim, roof, { cornice: false, bands: false, winH: 0.05, wFrac: 0.4 }), c.seed + 9);
  const nb = c.big ? 3 : 2;
  for (let i = 0; i < nb; i++) {
    const uc = u0 - ov + ((i + 0.5) / nb) * (u1 - u0 + ov);
    bayStack(f, uc, v1 + ov, y1 + 0.005, upF, FLOOR_H, Math.min(0.15, ((u1 - u0) / nb) * 0.42), 0.04, wood, trim, shade(wood, 0.7), c.lit, c.seed + i * 3, 0);
  }
  parapet(f, u0 - ov, v0, u1, v1 + ov, top, 0.03, 0.016, trim);
  // roof terrace: whitewashed stair hut with a small dome, water jars
  f.rbox(f.b.s, -hu * 0.5, -hv * 0.6, -hu * 0.2, -hv * 0.25, top, 0.06, trim, { top: shade(trim, 0.9) });
  f.dome(f.b.s, -hu * 0.35, top + 0.06, -hv * 0.425, Math.min(0.045, hu * 0.16), trim, 8, 3, 0.9);
  archFace(f, f.b.s, -hu * 0.35, -hv * 0.25, 0, 1, 0, 0.012, top, top + 0.045, c.wc(rgb('#4b3322')), 0, 0.004);
  detail(f, () => {
    for (let i = 0; i < nb; i++) {
      const uc = u0 - ov + ((i + 0.5) / nb) * (u1 - u0 + ov);
      for (const du of [-0.05, 0.05]) f.box(f.b.s, uc + du, y1 - 0.016, v1 + 0.012, 0.012, 0.02, 0.026, shade(wood, 0.8));
    }
    for (let i = 0; i < 3; i++) f.cyl(f.b.s, hu * 0.3 + i * 0.03, top, -hv * 0.35, 0.012, 0.03, c.wc(rgb('#b87a4c')), 6, 0.007);
  });
  archFace(f, f.b.s, u0 + (u1 - u0) * 0.3, v1, 0, 1, 0, 0.03, Y0 + 0.012, Y0 + 0.09, c.wc(rgb('#43301f')), 0, 0.007);
  lantern(c, u0 + (u1 - u0) * 0.3 + 0.055, v1 + 0.012, Y0 + 0.07);
}

// Real reference: Edo-period nagaya and machiya (white plaster, dark lattice koshi fronts, grey kawara roofs, shared well in the alley). Generic layout.
function buildEdoNagayaTenement(lot: Lot): void {
  const c = mk(lot, 3467);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#a8a08c')), 0, Y0);
  const plaster = c.wc(rgb('#e8e0cc'));
  const timber = c.wc(rgb('#74543a'));
  const kawara = c.wc(rgb('#7a8794'));
  const u0 = -hu * 0.86, u1 = hu * 0.86;
  const floors = c.tall || c.big ? 3 : 2;
  const rows: Array<[number, number]> = [[hv * 0.18, hv * 0.8], [-hv * 0.8, -hv * 0.18]];
  rows.forEach(([rv0, rv1], r) => {
    const top = windowedBlock(f, u0, rv0, u1, rv1, Y0, floors, blk(c, plaster, timber, kawara, { cornice: false, winH: 0.045, wFrac: 0.5, bayW: c.bay * 0.85 }), c.seed + r * 29);
    roofOver(c, u0 + 0.012, rv0 + 0.012, u1 - 0.012, rv1 - 0.012, top, 0.085, kawara, { kind: 'gable', ridgeU: true, overhang: 0.03, trim: timber });
    // hisashi eave over the lattice shopfront
    f.rbox(f.b.s, u0, rv1, u1, rv1 + 0.03, Y0 + 0.098, 0.008, shade(kawara, 0.9));
    detail(f, () => {
      const n = Math.max(6, Math.round((u1 - u0) / 0.03));
      for (let i = 0; i < n; i++) {
        const x = u0 + 0.02 + ((i + 0.5) / n) * (u1 - u0 - 0.04);
        f.rbox(f.b.s, x - 0.002, rv1 + 0.004, x + 0.002, rv1 + 0.008, Y0 + 0.034, 0.06, timber);
      }
    });
  });
  // alley gate (kido) with a small roof, a shared well and hanging paper lanterns
  const gu = hu * 0.9, gw = hv * 0.15;
  for (const sv of [-1, 1]) f.box(f.b.s, gu, Y0, sv * gw, 0.014, 0.1, 0.014, timber);
  f.rbox(f.b.s, gu - 0.012, -gw - 0.01, gu + 0.012, gw + 0.01, Y0 + 0.1, 0.012, timber);
  f.gable(f.b.s, gu, Y0 + 0.112, 0, 0.04, gw * 2 + 0.05, 0.03, kawara, true, 0.006);
  f.cyl(f.b.s, -hu * 0.25, Y0, 0, 0.022, 0.026, c.wc(rgb('#8f8a80')), 8, 0.022, shade(c.wc(rgb('#8f8a80')), 0.6));
  lantern(c, gu - 0.02, gw + 0.02, Y0 + 0.07, rgb('#ff8a5c'));
  lantern(c, -hu * 0.5, hv * 0.16, Y0 + 0.06, rgb('#ff8a5c'));
}

// Real reference: Tyrolean farmhouses (stucco ground storeys, timber upper storeys, wrap-around balconies, shallow stone-weighted gable roof).
function buildTyroleanFarmhouseFlats(lot: Lot): void {
  const c = mk(lot, 3469);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#86a866')), 0, Y0);
  const stucco = c.wc(rgb('#efe6d2'));
  const wood = c.wc(rgb('#a9773f'));
  const dark = c.wc(rgb('#7d5530'));
  const shingle = c.wc(rgb('#8d8478'));
  const u0 = -hu * 0.74, u1 = hu * 0.74, v0 = -hv * 0.78, v1 = hv * 0.6;
  const y1 = windowedBlock(f, u0, v0, u1, v1, Y0, 2, blk(c, stucco, wood, shingle, { cornice: false, bands: false, wFrac: 0.46, winH: 0.05 }), c.seed);
  const upN = c.tall || c.big ? 3 : 2;
  const top = windowedBlock(f, u0, v0, u1, v1, y1, upN, blk(c, wood, dark, shingle, { cornice: false, wFrac: 0.42, winH: 0.05, win: rgb('#3e5060') }), c.seed + 7);
  for (let k = 0; k < upN; k++) {
    const by = y1 + k * FLOOR_H + 0.02;
    balconyRow(f, u0 + 0.03, u1 - 0.03, v1 + 0.004, by, 0.045, wood, dark, false);
    balconyRow(f, v0 + 0.06, v1 - 0.03, u1 + 0.004, by, 0.04, wood, dark, false, 1);
    balconyRow(f, v0 + 0.06, v1 - 0.03, u0 - 0.004, by, 0.04, wood, dark, false, 3);
  }
  roofOver(c, u0, v0, u1, v1, top, 0.15, shingle, { kind: 'gable', ridgeU: false, overhang: 0.05, trim: dark, gableWall: wood });
  chimneyStack(f, u1 - 0.1, v0 + 0.12, top + 0.05, 0.08, c.wc(rgb('#a8a096')), 0.04, c.lit > 0);
  lantern(c, 0, v1 + 0.016, Y0 + 0.07);
  detail(f, () => {
    // stacked firewood against the left wall, a flower-box row, a garden path
    for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) f.box(f.b.s, u0 - 0.03, Y0 + r * 0.012, v0 + 0.1 + i * 0.026, 0.02, 0.012, 0.022, shade(wood, 0.85 + r * 0.06));
    f.rbox(f.b.s, -0.014, v1 + 0.05, 0.014, hv - 0.03, Y0, 0.003, c.wc(rgb('#b9b3a4')));
  });
}

// Real reference: medieval hospices (Hospices de Beaune, Hospital of St Cross): cloistered hospital block with a chapel and a bell-fleche. Generic plan.
function buildMedievalHospiceBlock(lot: Lot): void {
  const c = mk(lot, 3471);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#a9a58e')), 0, Y0);
  const stone = c.wc(pick([rgb('#cfc6ae'), rgb('#c8bea4'), rgb('#d6ccb4')], c.rr(1)));
  const trim = c.wc(rgb('#ebe4d2'));
  const slate = c.wc(rgb('#5f6d7c'));
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.84, v1 = hv * 0.7;
  const d = Math.max(0.17, (u1 - u0) * 0.24);
  const bd = Math.max(0.17, (v1 - v0) * 0.3);
  const fl = c.tall ? 3 : 2;
  const cw = Math.max(0.12, (u1 - u0) * 0.17);
  const st = blk(c, stone, trim, slate, { cornice: false, winH: 0.05, wFrac: 0.45 });
  // back range: left wing / chapel / right wing
  const bL = windowedBlock(f, u0, v0, -cw, v0 + bd, Y0, fl, { ...st, blind: [1] }, c.seed);
  const bR = windowedBlock(f, cw, v0, u1, v0 + bd, Y0, fl, { ...st, blind: [3] }, c.seed + 3);
  const bC = windowedBlock(f, -cw, v0, cw, v0 + bd, Y0, fl + 1, { ...st, blind: [1, 3], wFrac: 0.3, winH: 0.07 }, c.seed + 5);
  roofOver(c, u0 + 0.01, v0 + 0.01, -cw, v0 + bd - 0.01, bL, 0.1, slate, { ridgeU: true, overhang: 0.016 });
  roofOver(c, cw, v0 + 0.01, u1 - 0.01, v0 + bd - 0.01, bR, 0.1, slate, { ridgeU: true, overhang: 0.016 });
  const rc = roofOver(c, -cw + 0.004, v0 + 0.01, cw - 0.004, v0 + bd - 0.01, bC, 0.15, slate, { ridgeU: false, overhang: 0.014 });
  // bell-fleche on the chapel ridge
  f.cyl(f.b.s, 0, rc, v0 + bd / 2, 0.022, 0.05, trim, 8, 0.02);
  f.cyl(f.b.s, 0, rc + 0.05, v0 + bd / 2, 0.026, 0.1, slate, 8, 0);
  f.cyl(f.b.m, 0, rc + 0.15, v0 + bd / 2, 0.004, 0.035, rgb('#d7b14a'), 4, 0.002);
  // side wings
  const wl = windowedBlock(f, u0, v0 + bd, u0 + d, v1, Y0, fl, { ...st, blind: [2] }, c.seed + 11);
  const wr = windowedBlock(f, u1 - d, v0 + bd, u1, v1, Y0, fl, { ...st, blind: [2] }, c.seed + 13);
  roofOver(c, u0 + 0.01, v0 + bd + 0.002, u0 + d - 0.01, v1 - 0.01, wl, 0.1, slate, { ridgeU: false, overhang: 0.016 });
  roofOver(c, u1 - d + 0.01, v0 + bd + 0.002, u1 - 0.01, v1 - 0.01, wr, 0.1, slate, { ridgeU: false, overhang: 0.016 });
  // cloister walk along the back range, well and lawn in the garth, gate wall with a gap
  arcadeFront(f, u0 + d + 0.01, u1 - d - 0.01, v0 + bd, Y0, 0.07, 0.04, Math.max(3, Math.round((u1 - u0 - 2 * d) / 0.11)), trim, c.wc(rgb('#8a8272')));
  f.rbox(f.b.s, u0 + d + 0.02, v0 + bd + 0.05, u1 - d - 0.02, v1 - 0.04, Y0, 0.004, c.wc(rgb('#7fa860')));
  f.cyl(f.b.s, 0, Y0 + 0.004, (v0 + bd + v1) / 2 + 0.02, 0.022, 0.026, c.wc(rgb('#a29c8c')), 8, 0.022, shade(c.wc(rgb('#8a8272')), 0.6));
  f.rbox(f.b.s, u0 + d, v1 - 0.02, -0.04, v1, Y0, 0.045, stone, { top: trim });
  f.rbox(f.b.s, 0.04, v1 - 0.02, u1 - d, v1, Y0, 0.045, stone, { top: trim });
  lantern(c, 0.055, v1 + 0.008, Y0 + 0.06);
  detail(f, () => bench(f, -hu * 0.3, (v0 + bd + v1) / 2 + 0.05, true, Y0 + 0.004));
}

// ============================================================================
// AGE II (minEra 2-3): tenements, mansion blocks and early-modern blocks.
// ============================================================================

// Real reference: Glasgow sandstone tenements (four storeys, canted bay windows, central close, slate hipped roof with wallhead dormers).
function buildGlasgowBayTenement(lot: Lot): void {
  const c = mk(lot, 3473);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#aaa496')), 0, Y0);
  const sand = c.wc(pick([rgb('#b0583e'), rgb('#d9b98a'), rgb('#c9a070')], c.rr(1)));
  const trim = c.wc(rgb('#efe3c8'));
  const slate = c.wc(rgb('#5f6a76'));
  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.8, v1 = hv * 0.6;
  const fl = (c.tall ? 5 : 4) + (c.big ? 1 : 0);
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, fl, blk(c, sand, trim, slate, { winH: 0.055, wFrac: 0.5 }), c.seed);
  const span = u1 - u0;
  for (const uc of [u0 + span * 0.25, u0 + span * 0.75]) {
    bayStack(f, uc, v1, Y0 + FLOOR_H, fl - 1, FLOOR_H, Math.min(0.15, span * 0.2), 0.04, shade(sand, 1.03), trim, slate, c.lit, c.seed + Math.round(uc * 100), 0);
  }
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.034, Y0 + 0.01, Y0 + 0.09, c.wc(rgb('#3b2c24')), 0, 0.006);
  roofOver(c, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, top, 0.1, slate, { kind: 'hip', overhang: 0.02, dormers: 2 });
  stacks(c, [-span * 0.3, span * 0.3], 0, top + 0.06, shade(sand, 0.85), 0.09);
  lantern(c, 0.06, v1 + 0.012, Y0 + 0.07);
  detail(f, () => {
    f.rbox(f.b.m, u0, v1 + 0.062, u1, v1 + 0.066, Y0, 0.03, IRON);
  });
}

// Real reference: Haussmann-era Paris corner buildings (cream limestone, continuous iron balconies on the 2nd and 5th floors, zinc mansard, domed corner pavilion).
function buildHaussmannCornerFlats(lot: Lot): void {
  const c = mk(lot, 3475);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b4ad9f')), 0, Y0);
  const cream = c.wc(rgb('#e3d7bd'));
  const trim = c.wc(rgb('#f4ecd8'));
  const zinc = c.wc(rgb('#7d8c9a'));
  const u0 = -hu * 0.84, u1 = hu * 0.78, v0 = -hv * 0.8, v1 = hv * 0.58;
  const fl = 5 + (c.big ? 1 : 0);
  const gH = FLOOR_H * 1.5;
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, fl, blk(c, cream, trim, zinc, { shop: true, winH: 0.055 }), c.seed);
  for (const k of [0, 3]) {
    if (k < fl - 1) balconyRow(f, u0 + 0.04, u1 - 0.07, v1 + 0.004, Y0 + gH + k * FLOOR_H + 0.02, 0.04, trim, IRON, true);
  }
  mansard(f, u0, v0, u1, v1, top, 0.1, zinc, c.lit, c.seed);
  cornerTurret(f, u1, v1, Y0 + 0.02, top - Y0 - 0.028, 0.055, cream, trim, c.wc(rgb('#5f8f80')), c.lit, c.seed, false);
  stacks(c, [u0 + 0.1, u0 + 0.2, 0.1], v0 + 0.1, top + 0.1, c.wc(rgb('#a8734f')), 0.06, 0.03);
  stripedAwning(f, 0, u0 + 0.05, u1 - 0.12, v1 + 0.004, Y0 + 0.09, 0.04, c.wc(rgb('#a8423a')), trim);
  lantern(c, u0 + 0.06, v1 + 0.012, Y0 + 0.1);
}

// Real reference: Budapest Gangház (bérház): perimeter block round a courtyard with open access galleries (függőfolyosó) and a grand arched gate.
function buildBudapestGanghaz(lot: Lot): void {
  const c = mk(lot, 3477);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b9b3a4')), 0, Y0);
  const ochre = c.wc(pick([rgb('#dcb97a'), rgb('#e0c48c'), rgb('#cfae78')], c.rr(1)));
  const trim = c.wc(rgb('#f4ead0'));
  const roof = c.wc(rgb('#9a958c'));
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.88, v1 = hv * 0.7;
  const d = Math.max(0.16, (u1 - u0) * 0.26);
  const dv = Math.max(0.16, (v1 - v0) * 0.26);
  const fl = 4 + (c.tall ? 1 : 0);
  const st = blk(c, ochre, trim, roof, { parapet: true, winH: 0.055, wFrac: 0.5 });
  const top = windowedBlock(f, u0, v1 - dv, u1, v1, Y0, fl, st, c.seed);
  windowedBlock(f, u0, v0, u1, v0 + dv, Y0, fl, st, c.seed + 3);
  windowedBlock(f, u0, v0 + dv, u0 + d, v1 - dv, Y0, fl, { ...st, blind: [0, 2] }, c.seed + 5);
  windowedBlock(f, u1 - d, v0 + dv, u1, v1 - dv, Y0, fl, { ...st, blind: [0, 2] }, c.seed + 7);
  // open galleries on the courtyard faces
  for (let k = 1; k < fl; k++) {
    const y = Y0 + k * FLOOR_H + 0.02;
    balconyRow(f, u0 + d, u1 - d, v0 + dv + 0.004, y, 0.035, trim, IRON, true, 0);
    balconyRow(f, u0 + d, u1 - d, v1 - dv - 0.004, y, 0.035, trim, IRON, true, 2);
    balconyRow(f, v0 + dv, v1 - dv, u0 + d + 0.004, y, 0.035, trim, IRON, true, 1);
    balconyRow(f, v0 + dv, v1 - dv, u1 - d - 0.004, y, 0.035, trim, IRON, true, 3);
  }
  f.rbox(f.b.s, u0 + d + 0.02, v0 + dv + 0.05, u1 - d - 0.02, v1 - dv - 0.05, Y0, 0.004, c.wc(rgb('#a79f8e')));
  f.tree(0, (v0 + v1) / 2, 0.2, c.rr(2), false, Y0 + 0.004);
  // arched carriage gate and a small attic pediment
  f.rbox(f.b.s, -0.05, v1, 0.05, v1 + 0.012, Y0 + 0.07, 0.016, trim);
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.04, Y0 + 0.01, Y0 + 0.085, c.wc(rgb('#3b2c24')), 0, 0.006);
  f.prismU(f.b.s, -0.15, 0.15, v1 - 0.04, v1 + 0.01, top + 0.02, 0.05, trim, shade(trim, 0.9));
  lantern(c, 0.07, v1 + 0.014, Y0 + 0.07);
}

// Real reference: Prague Art Nouveau / neo-Renaissance tenements (pastel sgraffito facade, copper-capped corner turret, stepped gable, steep tile roof).
function buildPragueTurretTenement(lot: Lot): void {
  const c = mk(lot, 3479);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b0aa9c')), 0, Y0);
  const pastel = c.wc(pick([rgb('#e7c4c8'), rgb('#cfe0c4'), rgb('#f0dcae')], c.rr(1)));
  const trim = c.wc(rgb('#f6efe2'));
  const tiles = c.wc(rgb('#b4573c'));
  const u0 = -hu * 0.78, u1 = hu * 0.78, v0 = -hv * 0.8, v1 = hv * 0.58;
  const fl = 4 + (c.tall ? 1 : 0);
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, fl, blk(c, pastel, trim, tiles, { shop: true, winH: 0.055 }), c.seed);
  cornerTurret(f, u0, v1, Y0 + FLOOR_H, top - Y0 - FLOOR_H - 0.008, 0.05, pastel, trim, c.wc(rgb('#6ea594')), c.lit, c.seed, true);
  roofOver(c, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, top, 0.14, tiles, { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: pastel });
  steppedGable(f, u0 + 0.12, u1 - 0.12, v1, top, 0.1, pastel, trim, 4);
  f.rbox(f.b.s, u1 - 0.018, v1, u1, v1 + 0.005, Y0, top - Y0 - 0.04, trim);
  stripedAwning(f, 0, u0 + 0.12, u1 - 0.04, v1 + 0.004, Y0 + 0.09, 0.04, c.wc(rgb('#2f6d5a')), trim);
  lantern(c, u0 + 0.12, v1 + 0.012, Y0 + 0.1);
}

// Real reference: Odessa courtyard houses with glazed wooden galleries (verandas) and neo-Renaissance street fronts.
function buildOdessaGalleryBlock(lot: Lot): void {
  const c = mk(lot, 3481);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b5ae9c')), 0, Y0);
  const lime = c.wc(rgb('#e8dcc0'));
  const trim = c.wc(rgb('#fffaf0'));
  const roof = c.wc(rgb('#8c8a84'));
  const u0 = -hu * 0.8, u1 = hu * 0.74, v0 = -hv * 0.8, v1 = hv * 0.6;
  const fl = 4 + (c.tall ? 1 : 0);
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, fl, blk(c, lime, trim, roof, { parapet: true, winH: 0.055 }), c.seed);
  for (let k = 1; k <= 2 && k < fl; k++) balconyRow(f, u0 + 0.06, u1 - 0.06, v1 + 0.004, Y0 + k * FLOOR_H + 0.02, 0.04, trim, IRON, true);
  f.prismU(f.b.s, -0.16, 0.16, v1 - 0.04, v1 + 0.01, top + 0.02, 0.05, trim, shade(trim, 0.9));
  // glazed wooden galleries climbing the left flank
  const teal = rgb('#4a8f86');
  for (let k = 1; k < fl; k++) {
    const y = Y0 + k * FLOOR_H;
    f.rbox(f.b.s, u0 - 0.044, v0 + 0.075, u0, v1 - 0.115, y + 0.004, 0.008, c.wc(teal));
    glassBox(c, u0 - 0.04, v0 + 0.08, u0 - 0.004, v1 - 0.12, y + 0.012, 0.075, teal, k);
  }
  detail(f, () => {
    for (let k = 1; k < fl - 1; k++) {
      const y = Y0 + k * FLOOR_H;
      emitStrut(f, f.b.m, [u0 - 0.046, y + 0.012, v0 + 0.09], [u0 - 0.046, y + 0.012 + FLOOR_H, v1 - 0.13], 0.003, IRON);
    }
  });
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.034, Y0 + 0.01, Y0 + 0.09, c.wc(rgb('#3b2c24')), 0, 0.006);
  stacks(c, [-0.2 * hu, 0.25 * hu], -hv * 0.3, top + 0.02, c.wc(rgb('#a8734f')), 0.07, 0.03);
  lantern(c, 0.06, v1 + 0.012, Y0 + 0.07);
}

// Real reference: Marine Drive, Mumbai: Art Deco apartment blocks (pastel stucco, horizontal chajja ribbons, rounded corners, stepped crowns, neon fins).
function buildMumbaiMarineDriveDeco(lot: Lot): void {
  const c = mk(lot, 3483);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#bdb7a8')), 0, Y0);
  const peach = c.wc(pick([rgb('#f3d6bd'), rgb('#f2e0bd'), rgb('#efc9b4')], c.rr(1)));
  const cream = c.wc(rgb('#fbf1e0'));
  const teal = c.wc(rgb('#58b0a6'));
  const coral = c.wc(rgb('#e8826a'));
  const u0 = -hu * 0.84, u1 = hu * 0.8, v0 = -hv * 0.8, v1 = hv * 0.6;
  const fl = 5 + (c.tall ? 1 : 0) + (c.big ? 1 : 0);
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, fl, blk(c, peach, cream, peach, { cornice: false, bands: false, wFrac: 0.7, winH: 0.05 }), c.seed);
  for (let k = 1; k < fl; k++) balconyRow(f, u0 + 0.02, u1 - 0.06, v1 + 0.004, Y0 + k * FLOOR_H + 0.012, 0.04, k % 2 ? teal : coral, cream, false);
  f.cyl(f.b.s, u1, Y0, v1, 0.05, top - Y0 + 0.03, peach, 10, 0.05, cream);
  decoCrown(f, u0 + 0.06, v0 + 0.06, u1 - 0.06, v1 - 0.06, top, peach, cream, c.lit, c.seed, true);
  if (c.lit > 0) f.box(f.b.e, u0 + 0.05, Y0 + 0.2, v1 + 0.012, 0.014, 0.16, 0.012, rgb('#ff5a8a'), { e: 1.2 });
  else f.box(f.b.s, u0 + 0.05, Y0 + 0.2, v1 + 0.012, 0.014, 0.16, 0.012, rgb('#8a6a74'));
  lantern(c, 0, v1 + 0.012, Y0 + 0.1);
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.03, Y0 + 0.01, Y0 + 0.085, c.wc(rgb('#3b4a52')), 0, 0.006);
}

// Real reference: Shanghai lilong (shikumen) lanes: two terraces of grey-brick houses facing a lane, stepped horse-head fire walls, stone-framed gate.
function buildShanghaiLilongBlock(lot: Lot): void {
  const c = mk(lot, 3485);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#a5a093')), 0, Y0);
  const brick = c.wc(pick([rgb('#9a928a'), rgb('#a39a90'), rgb('#948b84')], c.rr(1)));
  const red = c.wc(rgb('#b05a44'));
  const stone = c.wc(rgb('#d8d0c0'));
  const roof = c.wc(rgb('#7a8590'));
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.84, v1 = hv * 0.8;
  const lw = 0.06;
  const fl = 2 + (c.tall ? 1 : 0);
  f.rbox(f.b.s, -lw, v0, lw, v1, Y0, 0.003, c.wc(rgb('#8f8b80')));
  const rowEnd = v1 - 0.05;
  const n = Math.max(2, Math.round((rowEnd - v0) / 0.22));
  for (const [ru0, ru1] of [[u0, -lw - 0.002], [lw + 0.002, u1]] as Array<[number, number]>) {
    const top = windowedBlock(f, ru0, v0, ru1, rowEnd, Y0, fl, blk(c, brick, red, roof, { cornice: false, winH: 0.055, wFrac: 0.45 }), c.seed + (ru0 < 0 ? 0 : 41));
    roofOver(c, ru0 + 0.01, v0 + 0.01, ru1 - 0.01, rowEnd - 0.01, top, 0.08, roof, { kind: 'gable', ridgeU: false, overhang: 0.01, trim: red });
    for (let i = 1; i < n; i++) {
      const vv = v0 + ((rowEnd - v0) * i) / n;
      f.rbox(f.b.s, ru0, vv - 0.006, ru1, vv + 0.006, top, 0.06, brick, { top: stone });
      const w = ru1 - ru0;
      f.rbox(f.b.s, ru0 + w * 0.28, vv - 0.006, ru1 - w * 0.28, vv + 0.006, top + 0.06, 0.03, brick, { top: stone });
    }
  }
  // stone-framed lane gate
  for (const s of [-1, 1]) f.box(f.b.s, s * (lw + 0.02), Y0, rowEnd + 0.02, 0.022, 0.1, 0.022, stone);
  f.rbox(f.b.s, -lw - 0.034, rowEnd + 0.008, lw + 0.034, rowEnd + 0.032, Y0 + 0.1, 0.03, stone, { top: shade(stone, 1.05) });
  f.prismU(f.b.s, -lw - 0.02, lw + 0.02, rowEnd + 0.01, rowEnd + 0.03, Y0 + 0.13, 0.03, red, shade(red, 0.9));
  lantern(c, lw + 0.02, rowEnd + 0.034, Y0 + 0.07);
}

// Real reference: Lower East Side, New York "old-law" tenements (red brick, iron fire escapes, pressed-tin cornice, ground-floor shops, roof water tank).
function buildNycFireEscapeTenement(lot: Lot): void {
  const c = mk(lot, 3487);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#a8a49a')), 0, Y0);
  const brick = c.wc(pick([rgb('#a4473a'), rgb('#9b4a3c'), rgb('#b25a40')], c.rr(1)));
  const stone = c.wc(rgb('#d8cfc0'));
  const tin = c.wc(rgb('#8a7766'));
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.82, v1 = hv * 0.55;
  const fl = 5 + (c.tall ? 1 : 0) + (c.big ? 1 : 0);
  const gH = FLOOR_H * 1.5;
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, fl, blk(c, brick, stone, tin, { shop: true, awning: c.wc(rgb('#2f7d5a')), winH: 0.055 }), c.seed);
  const span = u1 - u0;
  const ew = Math.min(0.2, span * 0.3);
  const escapes = c.big ? [u0 + span * 0.2, u0 + span * 0.7] : [u0 + span * 0.28];
  for (const eu of escapes) {
    for (let k = 0; k < fl - 1; k++) {
      const y = Y0 + gH + k * FLOOR_H + 0.012;
      f.rbox(f.b.m, eu, v1, eu + ew, v1 + 0.035, y, 0.004, IRON);
      detail(f, () => {
        f.rbox(f.b.m, eu, v1 + 0.032, eu + ew, v1 + 0.035, y + 0.004, 0.02, IRON);
        if (k < fl - 2) {
          const x0 = k % 2 ? eu + 0.01 : eu + ew - 0.01;
          const x1 = k % 2 ? eu + ew - 0.01 : eu + 0.01;
          emitStrut(f, f.b.m, [x0, y + 0.004, v1 + 0.02], [x1, y + FLOOR_H, v1 + 0.02], 0.003, IRON);
        }
      });
    }
  }
  parapet(f, u0, v0, u1, v1, top, 0.03, 0.016, stone);
  waterTank(f, u1 - 0.1, v0 + 0.12, top, Math.min(1.1, hu * 1.4));
  f.rbox(f.b.s, u0 + 0.06, v0 + 0.08, u0 + 0.16, v0 + 0.16, top, 0.05, brick, { top: stone });
  if (c.lit > 0) f.box(f.b.e, u1 - 0.1, Y0 + 0.2, v1 + 0.012, 0.014, 0.1, 0.012, rgb('#6aff9a'), { e: 1.1 });
  else f.box(f.b.s, u1 - 0.1, Y0 + 0.2, v1 + 0.012, 0.014, 0.1, 0.012, rgb('#6a8a74'));
  lantern(c, u0 + 0.05, v1 + 0.012, Y0 + 0.07);
}

// Real reference: London mansion blocks (red brick and Portland stone, Dutch gables on advanced end pavilions, tall chimneys, entrance canopy).
function buildLondonMansionBlock(lot: Lot): void {
  const c = mk(lot, 3489);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#a9a597')), 0, Y0);
  const brick = c.wc(pick([rgb('#a8523c'), rgb('#b4603f')], c.rr(1)));
  const stone = c.wc(rgb('#efe6d4'));
  const slate = c.wc(rgb('#5f6a76'));
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.8, v1 = hv * 0.5;
  const pav = Math.max(0.17, (u1 - u0) * 0.26);
  const adv = 0.045;
  const fl = 5 + (c.big ? 1 : 0);
  const st = blk(c, brick, stone, slate, { winH: 0.055 });
  const top = windowedBlock(f, u0 + pav, v0, u1 - pav, v1, Y0, fl, { ...st, blind: [1, 3] }, c.seed);
  windowedBlock(f, u0, v0, u0 + pav, v1 + adv, Y0, fl, { ...st, blind: [1] }, c.seed + 3);
  windowedBlock(f, u1 - pav, v0, u1, v1 + adv, Y0, fl, { ...st, blind: [3] }, c.seed + 5);
  roofOver(c, u0 + pav, v0 + 0.01, u1 - pav, v1 - 0.01, top, 0.1, slate, { kind: 'gable', ridgeU: true, overhang: 0.012 });
  for (const [a, b] of [[u0 + 0.02, u0 + pav - 0.02], [u1 - pav + 0.02, u1 - 0.02]]) {
    roofOver(c, a, v0 + 0.01, b, v1 + adv - 0.01, top, 0.12, slate, { kind: 'gable', ridgeU: false, overhang: 0.006, gableWall: brick });
    steppedGable(f, a + 0.02, b - 0.02, v1 + adv, top, 0.09, brick, stone, 3);
    bayStack(f, (a + b) / 2, v1 + adv, Y0 + FLOOR_H, fl - 2, FLOOR_H, Math.min(0.12, (b - a) * 0.5), 0.035, brick, stone, slate, c.lit, c.seed + Math.round(a * 50), 0);
  }
  stacks(c, [u0 + pav + 0.06, 0, u1 - pav - 0.06], 0, top + 0.07, c.wc(rgb('#8c4a38')), 0.1);
  door(c, 0, v1, Y0, 0.05, 0.08, c.wc(rgb('#2f3d48')));
  f.rbox(f.b.s, -0.05, v1, 0.05, v1 + 0.035, Y0 + 0.09, 0.01, stone);
  lantern(c, 0.07, v1 + 0.014, Y0 + 0.07);
}

// Real reference: Edinburgh Old Town "lands" (tall grey sandstone tenements, crow-stepped gables, chimney heads, projecting turnpike stair turret).
function buildEdinburghLand(lot: Lot): void {
  const c = mk(lot, 3491);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#a39f94')), 0, Y0);
  const stone = c.wc(rgb('#b4ad9f'));
  const trim = c.wc(rgb('#d8d2c4'));
  const slate = c.wc(rgb('#5f6a76'));
  const u0 = -hu * 0.62, u1 = hu * 0.62, v0 = -hv * 0.8, v1 = hv * 0.5;
  const fl = 6 + (c.tall ? 1 : 0) + (c.big ? 1 : 0);
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, fl, blk(c, stone, trim, slate, { cornice: false, winH: 0.055, wFrac: 0.48 }), c.seed);
  roofOver(c, u0, v0, u1, v1, top, 0.1, slate, { kind: 'gable', ridgeU: true, overhang: 0.004 });
  const vm = (v0 + v1) / 2;
  for (const s of [-1, 1]) {
    const edge = s > 0 ? u1 : u0;
    const a = s > 0 ? edge - 0.02 : edge - 0.012;
    const b = s > 0 ? edge + 0.012 : edge + 0.02;
    const steps = 4;
    const sh = 0.026;
    for (let k = 0; k < steps; k++) {
      const half = ((v1 - v0) / 2) * (1 - k / steps);
      f.rbox(f.b.s, a, vm - half, b, vm + half, top + k * sh - (k === 0 ? 0.004 : 0), sh + (k === 0 ? 0.004 : 0), stone, { top: trim });
    }
    chimneyStack(f, s * (u1 - 0.03), vm, top + steps * sh - 0.004, 0.07, c.wc(rgb('#8a7e72')), 0.03, false);
  }
  cornerTurret(f, 0, v1, Y0 + 0.02, top - Y0 - 0.068, 0.055, stone, trim, slate, c.lit, c.seed, true);
  archFace(f, f.b.s, u0 + 0.07, v1, 0, 1, 0, 0.026, Y0 + 0.01, Y0 + 0.08, c.wc(rgb('#3b2c24')), 0, 0.006);
  lantern(c, u1 - 0.07, v1 + 0.012, Y0 + 0.07);
}

/** Mono-pitch roof (high edge on `hi`: 0 +v, 1 +u, 2 -v, 3 -u) with its riser and end triangles. */
function shed(c: C, u0: number, v0: number, u1: number, v1: number, y: number, rise: number, hi: 0 | 1 | 2 | 3, col: RGB): void {
  const f = c.f, s = f.b.s, y1 = y + rise, dk = shade(col, 0.8);
  if (hi === 0 || hi === 2) {
    const h0 = hi === 2 ? y1 : y, h1 = hi === 2 ? y : y1;
    f.quad(s, [u0, h1, v1], [u1, h1, v1], [u1, h0, v0], [u0, h0, v0], col);
    if (hi === 2) f.quad(s, [u1, y, v0], [u0, y, v0], [u0, y1, v0], [u1, y1, v0], dk);
    else f.quad(s, [u0, y, v1], [u1, y, v1], [u1, y1, v1], [u0, y1, v1], dk);
    f.tri(s, [u1, y, v1], [u1, y, v0], [u1, hi === 2 ? y1 : y1, hi === 2 ? v0 : v1], dk);
    f.tri(s, [u0, y, v0], [u0, y, v1], [u0, y1, hi === 2 ? v0 : v1], dk);
  } else {
    const h0 = hi === 3 ? y1 : y, h1 = hi === 3 ? y : y1;
    f.quad(s, [u0, h0, v1], [u1, h1, v1], [u1, h1, v0], [u0, h0, v0], col);
    if (hi === 3) f.quad(s, [u0, y, v0], [u0, y, v1], [u0, y1, v1], [u0, y1, v0], dk);
    else f.quad(s, [u1, y, v1], [u1, y, v0], [u1, y1, v0], [u1, y1, v1], dk);
    f.tri(s, [u0, y, v1], [u1, y, v1], [hi === 3 ? u0 : u1, y1, v1], dk);
    f.tri(s, [u1, y, v0], [u0, y, v0], [hi === 3 ? u0 : u1, y1, v0], dk);
  }
}

// Real reference: Madrid corralas (courtyard tenements with wrapped iron galleries, laundry lines, tiled roofs falling away from the patio).
function buildMadridCorrala(lot: Lot): void {
  const c = mk(lot, 3493);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b0a898')), 0, Y0);
  const wall = c.wc(pick([rgb('#c98f63'), rgb('#d0a070'), rgb('#c07a54')], c.rr(1)));
  const trim = c.wc(rgb('#f0e4cc'));
  const tile = c.wc(rgb('#b8603f'));
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.86, v1 = hv * 0.7;
  const d = Math.max(0.15, (u1 - u0) * 0.27);
  const dv = Math.max(0.15, (v1 - v0) * 0.27);
  const fl = 3 + (c.tall ? 1 : 0) + (c.big ? 1 : 0);
  const st = blk(c, wall, trim, tile, { cornice: false, winH: 0.055, win: rgb('#3f6a55') });
  const ty = windowedBlock(f, u0, v1 - dv, u1, v1, Y0, fl, st, c.seed);
  windowedBlock(f, u0, v0, u1, v0 + dv, Y0, fl, st, c.seed + 3);
  windowedBlock(f, u0, v0 + dv, u0 + d, v1 - dv, Y0, fl, { ...st, blind: [0, 2] }, c.seed + 5);
  windowedBlock(f, u1 - d, v0 + dv, u1, v1 - dv, Y0, fl, { ...st, blind: [0, 2] }, c.seed + 7);
  const rise = 0.05;
  shed(c, u0, v1 - dv, u1, v1, ty, rise, 2, tile);
  shed(c, u0, v0, u1, v0 + dv, ty, rise, 0, tile);
  shed(c, u0, v0 + dv, u0 + d, v1 - dv, ty, rise, 1, tile);
  shed(c, u1 - d, v0 + dv, u1, v1 - dv, ty, rise, 3, tile);
  for (let k = 1; k < fl; k++) {
    const y = Y0 + k * FLOOR_H + 0.02;
    balconyRow(f, u0 + d, u1 - d, v0 + dv + 0.004, y, 0.035, trim, IRON, true, 0);
    balconyRow(f, u0 + d, u1 - d, v1 - dv - 0.004, y, 0.035, trim, IRON, true, 2);
    balconyRow(f, v0 + dv, v1 - dv, u0 + d + 0.004, y, 0.035, trim, IRON, true, 1);
    balconyRow(f, v0 + dv, v1 - dv, u1 - d - 0.004, y, 0.035, trim, IRON, true, 3);
  }
  f.rbox(f.b.s, u0 + d + 0.02, v0 + dv + 0.05, u1 - d - 0.02, v1 - dv - 0.05, Y0, 0.004, c.wc(rgb('#a79f8e')));
  const cm = (v0 + v1) / 2;
  f.cyl(f.b.s, 0, Y0 + 0.004, cm, 0.02, 0.024, c.wc(rgb('#a29c8c')), 8, 0.02, shade(c.wc(rgb('#8a8272')), 0.6));
  const cloth = [rgb('#e24a4a'), rgb('#f2f0e6'), rgb('#3a7bd5'), rgb('#f2c14e')];
  detail(f, () => {
    const y = Y0 + 2 * FLOOR_H + 0.03;
    f.rbox(f.b.m, u0 + d + 0.02, cm + 0.03, u1 - d - 0.02, cm + 0.032, y + 0.03, 0.002, IRON);
    const n = Math.max(3, Math.floor((u1 - u0 - 2 * d) / 0.05));
    for (let i = 0; i < n; i++) f.box(f.b.s, u0 + d + 0.04 + i * 0.05, y, cm + 0.031, 0.03, 0.03, 0.004, cloth[i % 4]);
  });
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.036, Y0 + 0.01, Y0 + 0.09, c.wc(rgb('#3b2c24')), 0, 0.006);
  lantern(c, 0.07, v1 + 0.012, Y0 + 0.07);
}

// Real reference: Turin Liberty (Art Nouveau) apartment houses: sage stucco, bow-window turrets with copper domes, whiplash iron balconies, copper mansard.
function buildTurinLibertyBlock(lot: Lot): void {
  const c = mk(lot, 3495);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b3ae9e')), 0, Y0);
  const sage = c.wc(rgb('#cdd9b4'));
  const trim = c.wc(rgb('#f3ecd8'));
  const copper = c.wc(rgb('#5f9a88'));
  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.8, v1 = hv * 0.52;
  const fl = 5 + (c.big ? 1 : 0);
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, fl, blk(c, sage, trim, copper, { winH: 0.055 }), c.seed);
  for (const tu of [u0 + 0.06, u1 - 0.06]) cornerTurret(f, tu, v1, Y0 + 0.02, top - Y0 - 0.028, 0.055, sage, trim, copper, c.lit, c.seed, false);
  for (const k of [1, 3]) if (k < fl) balconyRow(f, u0 + 0.14, u1 - 0.14, v1 + 0.004, Y0 + k * FLOOR_H + 0.02, 0.04, trim, IRON, true);
  mansard(f, u0, v0, u1, v1, top, 0.09, copper, c.lit, c.seed);
  detail(f, () => {
    const n = Math.max(4, Math.round((u1 - u0) / 0.08));
    for (let i = 0; i < n; i++) f.box(f.b.s, u0 + 0.04 + ((i + 0.5) / n) * (u1 - u0 - 0.08), top - 0.075, v1 + 0.006, 0.014, 0.014, 0.004, i % 2 ? c.wc(rgb('#e08aa0')) : c.wc(rgb('#f2c14e')));
  });
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.034, Y0 + 0.01, Y0 + 0.09, c.wc(rgb('#3b2c24')), 0, 0.006);
  lantern(c, 0.07, v1 + 0.012, Y0 + 0.07);
}

// Real reference: Weimar-era Zeilenbau housing estates (Dessau-Torten, Frankfurt, Berlin Siedlungen): white flat-roofed slabs, strip windows, glazed stair towers, coloured doors.
function buildWeimarSiedlungSlabs(lot: Lot): void {
  const c = mk(lot, 3497);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#8cae6c')), 0, Y0);
  const white = c.wc(rgb('#f1ede0'));
  const cap = c.wc(rgb('#8a8f94'));
  const u0 = -hu * 0.86, u1 = hu * 0.86;
  const sd = Math.max(0.2, hv * 0.5);
  const rows = c.big ? 2 : 1;
  const fl = 4 + (c.tall ? 1 : 0);
  const doorCols = [rgb('#c8382f'), rgb('#e2c24a'), rgb('#2f5f9c')];
  for (let r = 0; r < rows; r++) {
    const vc = rows === 1 ? -hv * 0.1 : r === 0 ? -hv * 0.52 : hv * 0.4;
    const v0 = vc - sd / 2, v1 = vc + sd / 2;
    const top = windowedBlock(f, u0, v0, u1, v1, Y0, fl, blk(c, white, shade(white, 0.94), cap, { cornice: false, wFrac: 0.85, winH: 0.045, bayW: c.bay * 1.3 }), c.seed + r * 31);
    f.rbox(f.b.s, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, top + 0.003, 0.012, cap);
    const uc = u0 + (u1 - u0) * 0.35;
    f.rbox(f.b.s, uc - 0.07, v1, uc + 0.07, v1 + 0.045, Y0, top - Y0 + 0.03, white, { top: cap });
    f.rbox(f.b.g, uc - 0.03, v1 + 0.045, uc + 0.03, v1 + 0.049, Y0 + 0.02, top - Y0 - 0.02, dayGlassTint(c.wc(rgb('#5f8fa8')), WARM_LIT, c.lit > 0, 0.15), c.lit > 0 ? { e: 0.5 } : {});
    for (let i = 0; i < 3; i++) door(c, u0 + 0.06 + i * 0.06 + (uc > 0 ? 0 : 0.0), v1, Y0, 0.03, 0.06, c.wc(doorCols[i]));
    for (let k = 1; k < fl; k++) balconyRow(f, u1 - 0.22, u1 - 0.04, v1 + 0.004, Y0 + k * FLOOR_H + 0.015, 0.04, white, shade(white, 0.85), false);
    if (r === 0) lantern(c, uc + 0.09, v1 + 0.01, Y0 + 0.07);
  }
  detail(f, () => {
    for (let i = 0; i < 3; i++) f.tree(u0 + 0.1 + i * (u1 - u0 - 0.2) / 2, hv * 0.82, 0.14, c.rr(3 + i), false, Y0);
  });
}

// Real reference: Copenhagen / Norrebro yellow-brick apartment blocks with bays, red tile roof with Kvist dormers, rear "baghus" wing and bike racks.
function buildCopenhagenYellowBrickFlats(lot: Lot): void {
  const c = mk(lot, 3499);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b5b0a2')), 0, Y0);
  const yellow = c.wc(pick([rgb('#dcc07a'), rgb('#e0c888'), rgb('#d4b872')], c.rr(1)));
  const trim = c.wc(rgb('#f3ead6'));
  const tile = c.wc(rgb('#b5503a'));
  const u0 = -hu * 0.84, u1 = hu * 0.84;
  const vf0 = -hv * 0.1, v1 = hv * 0.6;
  const fl = 5 + (c.tall ? 1 : 0);
  const gH = FLOOR_H * 1.5;
  const top = windowedBlock(f, u0, vf0, u1, v1, Y0, fl, blk(c, yellow, trim, tile, { shop: true, awning: c.wc(rgb('#8a2f2f')), winH: 0.055 }), c.seed);
  const span = u1 - u0;
  for (const uc of [u0 + span * 0.25, u0 + span * 0.75]) bayStack(f, uc, v1, Y0 + gH, fl - 1, FLOOR_H, Math.min(0.14, span * 0.18), 0.04, yellow, trim, tile, c.lit, c.seed + Math.round(uc * 90), 0);
  roofOver(c, u0 + 0.01, vf0 + 0.01, u1 - 0.01, v1 - 0.01, top, 0.13, tile, { kind: 'gable', ridgeU: true, overhang: 0.012, dormers: 3, chimney: true });
  // rear baghus wing along the left side
  const bw = Math.min(0.3, span * 0.4);
  const bt = windowedBlock(f, u0, -hv * 0.8, u0 + bw, vf0, Y0, 3, blk(c, shade(yellow, 0.95), trim, tile, { winH: 0.05 }), c.seed + 9);
  roofOver(c, u0 + 0.01, -hv * 0.8 + 0.01, u0 + bw - 0.01, vf0 - 0.01, bt, 0.07, tile, { kind: 'hip', overhang: 0.012 });
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.034, Y0 + 0.01, Y0 + 0.09, c.wc(rgb('#3b2c24')), 0, 0.006);
  emitFrontageProp(f, u0 + 0.12, v1 + 0.075, Y0, 'rack');
  emitFrontageProp(f, u1 - 0.12, v1 + 0.075, Y0, 'rack');
  lantern(c, 0.07, v1 + 0.012, Y0 + 0.1);
}

// ============================================================================
// AGE III (minEra 4-5): slabs, towers and megastructures.
// ============================================================================

// Real reference: Le Corbusier's Unite d'Habitation (Marseille 1952): beton brut slab on massive pilotis, loggia grid with coloured side walls, roof terrace with pool, crche and ventilation stack.
function buildUniteSlabOnPilotis(lot: Lot): void {
  const c = mk(lot, 3501);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#8fae78')), 0, Y0);
  const conc = c.wc(rgb('#bab4a4'));
  const frame = c.wc(rgb('#a39d8d'));
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.34, v1 = hv * 0.34;
  const ys = Y0 + 0.13;
  const fl = 7 + (c.tall ? 2 : 0) + (c.big ? 1 : 0);
  const n = Math.max(4, Math.round((u1 - u0) / 0.2));
  for (let i = 0; i <= n; i++) {
    const x = u0 + 0.04 + (i / n) * (u1 - u0 - 0.08);
    for (const vv of [v0 + 0.05, v1 - 0.05]) f.cyl(f.b.s, x, Y0, vv, 0.026, 0.13, conc, 8, 0.02, frame);
  }
  const top = windowedBlock(f, u0, v0, u1, v1, ys, fl, blk(c, conc, frame, frame, { cornice: false, bands: false, wFrac: 0.5, winH: 0.05 }), c.seed);
  const cols = Math.max(4, Math.round((u1 - u0) / 0.16));
  const cw = (u1 - u0) / cols;
  const paint = [rgb('#c8382f'), rgb('#e2b43a'), rgb('#2f5f9c'), rgb('#3a8a5a'), rgb('#f0ece0')];
  for (let k = 0; k < fl; k++) {
    for (let i = 0; i < cols; i++) {
      const col = paint[(i * 3 + k) % 5];
      f.face(f.b.s, 0, v1, 0, 1, u0 + i * cw + 0.006, u0 + (i + 1) * cw - 0.006, ys + k * FLOOR_H + 0.012, ys + k * FLOOR_H + 0.1, c.wc(col), 0, 0.002);
    }
    if (k > 0) f.rbox(f.b.s, u0, v1, u1, v1 + 0.022, ys + k * FLOOR_H - 0.004, 0.01, frame);
  }
  for (let i = 0; i <= cols; i += 2) f.rbox(f.b.s, u0 + i * cw - 0.005, v1, u0 + i * cw + 0.005, v1 + 0.022, ys + 0.03, fl * FLOOR_H - 0.04, frame);
  parapet(f, u0, v0, u1, v1, top, 0.02, 0.015, frame);
  // roof terrace: paddling pool, creche vault, vent block and tapered chimney
  f.rbox(f.b.s, u0 + 0.1, v0 + 0.05, u0 + 0.3, v0 + 0.14, top, 0.012, frame);
  f.rbox(f.b.g, u0 + 0.112, v0 + 0.062, u0 + 0.288, v0 + 0.128, top + 0.014, 0.008, dayGlassTint(c.wc(rgb('#38b6d4')), WARM_LIT, c.lit > 0, 0.1), c.lit > 0 ? { e: 3.0 } : {});
  f.barrelU(f.b.s, u1 - 0.34, u1 - 0.1, v0 + 0.04, v1 - 0.05, top, 0.035, c.wc(rgb('#e2b43a')), 8, 0, shade(conc, 0.9));
  f.rbox(f.b.s, -0.1, v0 + 0.05, 0.06, v1 - 0.06, top, 0.05, conc, { top: frame });
  f.cyl(f.b.s, u0 + 0.4, top, 0, 0.03, 0.09, conc, 8, 0.016, frame);
  lantern(c, 0, v1 + 0.02, Y0 + 0.1);
}

// Real reference: Soviet Khrushchyovka (series 1-464, 1-335): five-storey prefabricated panel block with stair entrances, loggia balconies and a shallow roof.
function buildKhrushchyovkaPanelBlock(lot: Lot): void {
  const c = mk(lot, 3503);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#9aa07e')), 0, Y0);
  const panel = c.wc(rgb('#c9c6bd'));
  const seam = c.wc(rgb('#9a978f'));
  const roof = c.wc(rgb('#7d848a'));
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.3, v1 = hv * 0.22;
  const fl = 5 + (c.big ? 1 : 0);
  const top = windowedBlock(f, u0, v0, u1, v1, Y0, fl, blk(c, panel, shade(panel, 0.92), roof, { cornice: false, wFrac: 0.5, winH: 0.055 }), c.seed);
  roofOver(c, u0, v0, u1, v1, top, 0.035, roof, { kind: 'gable', ridgeU: true, overhang: 0.02 });
  const ent = Math.max(2, Math.round((u1 - u0) / 0.4));
  for (let i = 0; i < ent; i++) {
    const x = u0 + ((i + 0.5) / ent) * (u1 - u0);
    f.rbox(f.b.s, x - 0.05, v1, x + 0.05, v1 + 0.04, Y0 + 0.09, 0.008, panel);
    door(c, x, v1, Y0, 0.04, 0.075, c.wc(rgb('#4a5a6a')));
    for (let k = 1; k < fl; k++) balconyRow(f, x + 0.06, x + 0.14, v1 + 0.004, Y0 + k * FLOOR_H + 0.015, 0.03, shade(panel, 0.95), c.wc(rgb('#6aa0b0')), false);
    if (i === 0) lantern(c, x + 0.06, v1 + 0.012, Y0 + 0.08);
  }
  detail(f, () => {
    const nj = Math.max(6, Math.round((u1 - u0) / 0.12));
    for (let j = 1; j < nj; j++) {
      const x = u0 + (j / nj) * (u1 - u0);
      f.rbox(f.b.s, x - 0.0015, v1, x + 0.0015, v1 + 0.005, Y0 + 0.03, fl * FLOOR_H - 0.03, seam);
    }
    // yard: sandpit, swing frame, laundry poles, benches, poplars
    const yv = hv * 0.62;
    f.rbox(f.b.s, -hu * 0.5, yv - 0.04, -hu * 0.5 + 0.1, yv + 0.04, Y0, 0.008, c.wc(rgb('#d8c48a')));
    for (const du of [0, 0.08]) f.box(f.b.m, hu * 0.1 + du, Y0, yv, 0.006, 0.06, 0.006, IRON);
    f.rbox(f.b.m, hu * 0.1, yv - 0.003, hu * 0.1 + 0.08, yv + 0.003, Y0 + 0.06, 0.006, IRON);
    for (const du of [-0.06, 0.06]) f.box(f.b.m, hu * 0.6 + du, Y0, yv, 0.006, 0.08, 0.006, IRON);
    f.rbox(f.b.m, hu * 0.6 - 0.06, yv - 0.001, hu * 0.6 + 0.06, yv + 0.001, Y0 + 0.07, 0.003, IRON);
    bench(f, -hu * 0.2, yv + 0.04, true, Y0);
    f.tree(-hu * 0.8, yv, 0.18, c.rr(2), false, Y0);
    f.tree(hu * 0.85, yv - 0.05, 0.18, c.rr(3), false, Y0);
  });
}

// Real reference: Cumbernauld Town Centre (Scotland, 1960s): a stepped concrete megastructure bridging the main road, with deck walkways and tiers of flats.
function buildCumbernauldMegastructure(lot: Lot): void {
  const c = mk(lot, 3505);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#9a9a8e')), 0, Y0);
  const conc = c.wc(rgb('#a9a89e'));
  const dark = c.wc(rgb('#8a8a82'));
  const u0 = -hu * 0.9, u1 = hu * 0.9, v0 = -hv * 0.4, v1 = hv * 0.4;
  const g = 0.09;
  const pf = 2, sf = 2 + (c.tall ? 1 : 0), t2 = 2, t3 = 1 + (c.big ? 1 : 0);
  const st = blk(c, conc, dark, dark, { cornice: false, bands: false, wFrac: 0.5, winH: 0.05 });
  // road through the megastructure
  f.rbox(f.b.s, -g, -hv + 0.02, g, hv - 0.02, Y0, 0.004, c.wc(rgb('#4a4d52')));
  for (let i = 0; i < 6; i++) f.rbox(f.b.s, -0.004, -hv + 0.06 + i * ((2 * hv - 0.12) / 6), 0.004, -hv + 0.06 + i * ((2 * hv - 0.12) / 6) + 0.04, Y0 + 0.004, 0.0015, c.wc(rgb('#f0ece0')));
  const pTop = windowedBlock(f, u0, v0, -g, v1, Y0, pf, st, c.seed);
  windowedBlock(f, g, v0, u1, v1, Y0, pf, st, c.seed + 5);
  const sTop = windowedBlock(f, u0, v0, u1, v1, pTop, sf, { ...st, bands: true }, c.seed + 9);
  const w2 = hu * 0.12;
  const t2Top = windowedBlock(f, u0 + w2, v0, u1 - w2, v1, sTop, t2, { ...st, bands: true }, c.seed + 13);
  const w3 = hu * 0.32;
  const t3Top = windowedBlock(f, u0 + w3, v0 + 0.02, u1 - w3, v1 - 0.02, t2Top, t3, { ...st, bands: true, parapet: true }, c.seed + 17);
  // deck walkways on each tier
  balconyRow(f, u0 + 0.04, -g - 0.02, v1 + 0.004, Y0 + FLOOR_H + 0.015, 0.045, conc, dark, false);
  balconyRow(f, g + 0.02, u1 - 0.04, v1 + 0.004, Y0 + FLOOR_H + 0.015, 0.045, conc, dark, false);
  balconyRow(f, u0 + 0.04, u1 - 0.04, v1 + 0.004, pTop + 0.015, 0.045, conc, dark, false);
  balconyRow(f, u0 + w2 + 0.04, u1 - w2 - 0.04, v1 + 0.004, sTop + 0.015, 0.045, conc, dark, false);
  parapet(f, u0, v0, u0 + w2, v1, sTop, 0.02, 0.012, conc);
  parapet(f, u1 - w2, v0, u1, v1, sTop, 0.02, 0.012, conc);
  f.rbox(f.b.s, u0 + w3 + 0.04, v0 + 0.06, u0 + w3 + 0.12, v0 + 0.14, t3Top, 0.05, conc, { top: dark });
  f.cyl(f.b.s, u1 - w3 - 0.06, t3Top, 0, 0.026, 0.1, conc, 8, 0.016, dark);
  lantern(c, -g - 0.02, v1 + 0.02, Y0 + 0.08);
  detail(f, () => {
    lampPost(f, g - 0.02, v1 + 0.06, Y0, 0.09, c.lit > 0);
    lampPost(f, -g + 0.02, -v1 - 0.06, Y0, 0.09, c.lit > 0);
  });
}

// Real reference: Moshe Safdie's Habitat 67 (Montreal): staggered precast concrete cubes, each roof a neighbour's garden terrace.
function buildHabitatStackedCubes(lot: Lot): void {
  const c = mk(lot, 3507);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#8fae78')), 0, Y0);
  const conc = c.wc(rgb('#d0cbbd'));
  const white = c.wc(rgb('#f3f0e6'));
  const green = c.wc(rgb('#6ba04a'));
  const s = 0.17 * Math.max(1, hu * 0.9);
  const gap = 0.014;
  const n = Math.max(3, Math.floor((2 * hu * 0.86) / (s + gap)));
  const m = Math.max(3, Math.floor((2 * hv * 0.8) / (s + gap)));
  const hc = s * 0.8;
  let idx = 0;
  for (let j = 0; j < m; j++) {
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * (n * (s + gap)) ;
      const z = ((j + 0.5) / m - 0.5) * (m * (s + gap)) - 0.0;
      const back = 1 - j / Math.max(1, m - 1);
      const mid = 1 - Math.abs(i - (n - 1) / 2) / Math.max(1, n / 2);
      const lvl = Math.max(1, Math.min(4, 1 + Math.round(back * 2 + mid * 0.8 + c.rr(10 + ((i * 7 + j * 3) % 30)) * 0.9 - 0.4)));
      for (let k = 0; k < lvl; k++) {
        const sh = k % 2 ? Math.min(0.03, (hu * 0.86 - Math.abs(x) - s / 2 - 0.02)) : 0;
        const cx = x + (sh > 0 ? sh * (i % 2 ? 1 : -1) : 0);
        const y = Y0 + k * hc;
        const isTop = k === lvl - 1;
        f.rbox(f.b.s, cx - s / 2, z - s / 2, cx + s / 2, z + s / 2, y, hc, k % 2 ? white : conc, { top: green });
        pane(c, cx, z + s / 2, 0, 1, -s * 0.3, s * 0.12, y + hc * 0.3, y + hc * 0.72, idx++);
        pane(c, cx + s / 2, z, 1, 0, -s * 0.28, s * 0.28, y + hc * 0.3, y + hc * 0.72, idx++);
        if (isTop) parapet(f, cx - s / 2, z - s / 2, cx + s / 2, z + s / 2, y + hc, 0.012, 0.008, white);
      }
    }
  }
  lantern(c, 0, hv * 0.8, Y0 + 0.02);
}

// Real reference: Stefano Boeri's Bosco Verticale (Milan): two residential towers of different heights with deep balconies planted with trees and shrubs.
function buildForestBalconyTowers(lot: Lot): void {
  const c = mk(lot, 3509);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#7fa860')), 0, Y0);
  const white = c.wc(rgb('#e2e0d8'));
  const trim = c.wc(rgb('#cfcdc4'));
  const fa = 8 + (c.tall ? 3 : 0) + (c.big ? 2 : 0);
  const towers: Array<[number, number, number, number, number]> = [
    [-hu * 0.78, -hu * 0.08, -hv * 0.5, hv * 0.3, fa],
    [hu * 0.08, hu * 0.78, -hv * 0.3, hv * 0.5, fa - 3],
  ];
  let idx = 0;
  towers.forEach(([u0, u1, v0, v1, fl], t) => {
    const top = windowedBlock(f, u0, v0, u1, v1, Y0, fl, blk(c, white, trim, trim, { cornice: false, bands: false, wFrac: 0.7, winH: 0.06 }), c.seed + t * 23);
    for (let k = 1; k < fl; k++) {
      const y = Y0 + k * FLOOR_H + 0.01;
      const pu = u0 + (u1 - u0) * (k % 2 ? 0.28 : 0.62);
      const pv = v0 + (v1 - v0) * (k % 2 ? 0.62 : 0.28);
      f.rbox(f.b.s, pu - 0.05, v1, pu + 0.05, v1 + 0.035, y, 0.006, trim);
      f.rbox(f.b.s, u1, pv - 0.05, u1 + 0.035, pv + 0.05, y, 0.006, trim);
      detail(f, () => {
        f.dome(f.b.s, pu, y + 0.006, v1 + 0.02, 0.026, idx % 2 ? GREEN : GREEN_DEEP, 6, 2, 1.2);
        f.dome(f.b.s, u1 + 0.02, y + 0.006, pv, 0.026, idx % 3 ? GREEN_DEEP : GREEN, 6, 2, 1.2);
      });
      idx++;
    }
    farOnly(f, () => {
      f.face(f.b.s, (u0 + u1) / 2, v1, 0, 1, -(u1 - u0) * 0.4, (u1 - u0) * 0.4, Y0 + 0.15, top - 0.04, GREEN, 0, 0.02);
      f.face(f.b.s, u1, (v0 + v1) / 2, 1, 0, -(v1 - v0) * 0.4, (v1 - v0) * 0.4, Y0 + 0.15, top - 0.04, GREEN_DEEP, 0, 0.02);
    });
    parapet(f, u0, v0, u1, v1, top, 0.02, 0.012, trim);
    f.rbox(f.b.s, u0 + 0.014, v0 + 0.014, u1 - 0.014, v1 - 0.014, top, 0.012, shade(GREEN_DEEP, 0.9), { top: GREEN });
    for (const [du, dv] of [[0.3, 0.3], [0.7, 0.55], [0.45, 0.8]]) {
      f.dome(f.b.s, u0 + (u1 - u0) * du, top + 0.012, v0 + (v1 - v0) * dv, 0.03, GREEN_DEEP, 6, 2, 1.3);
    }
    lantern(c, (u0 + u1) / 2, v1 + 0.012, Y0 + 0.06);
  });
}

// Real reference: Park Hill, Sheffield (1961): "streets in the sky" deck-access blocks, stepping with the slope, brick infill graded from dark red to cream.
function buildParkHillDeckAccess(lot: Lot): void {
  const c = mk(lot, 3511);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#8fa07a')), 0, Y0);
  const frame = c.wc(rgb('#cbc6b8'));
  const tiers = [c.wc(rgb('#a8452f')), c.wc(rgb('#d08a3f')), c.wc(rgb('#e8d49a')), c.wc(rgb('#efe6c0'))];
  const add = (c.tall ? 3 : 0) + (c.big ? 2 : 0);
  const segs: Array<[number, number, number, number, number]> = [
    [-0.9, -0.31, -0.3, 0.3, 6 + add],
    [-0.3, 0.3, -0.15, 0.45, 9 + add],
    [0.31, 0.9, -0.3, 0.3, 5 + add],
  ];
  segs.forEach(([a, b, va, vb, fl], si) => {
    const su0 = a * hu, su1 = b * hu, sv0 = va * hv, sv1 = vb * hv;
    let y = Y0;
    let rem = fl;
    let t = 0;
    while (rem > 0) {
      const n = Math.min(3, rem);
      const last = rem - n === 0;
      y = windowedBlock(f, su0, sv0, su1, sv1, y, n, blk(c, tiers[Math.min(3, t)], frame, frame, { cornice: false, bands: false, parapet: last, wFrac: 0.55, winH: 0.05 }), c.seed + si * 31 + t * 7);
      if (!last) balconyRow(f, su0 + 0.01, su1 - 0.01, sv1 + 0.004, y + 0.012, 0.04, frame, shade(frame, 0.8), false);
      rem -= n;
      t++;
    }
    f.rbox(f.b.s, su0 + 0.04, sv0 + 0.04, su0 + 0.1, sv0 + 0.1, y, 0.04, frame, { top: shade(frame, 0.9) });
  });
  lantern(c, 0, hv * 0.45 + 0.02, Y0 + 0.06);
}

/** Pointed (prow) balcony: a triangular slab with solid rails, seen from both sides. side 0 +v, 1 +u. */
function prow(c: C, side: 0 | 1, t: number, w: number, edge: number, d: number, y: number, col: RGB): void {
  const f = c.f, s = f.b.s, yt = y + 0.006, yr = yt + 0.022, dk = shade(col, 0.82);
  const P = (tt: number, n: number, yy: number): [number, number, number] => (side === 0 ? [tt, yy, edge + n] : [edge + n, yy, tt]);
  const a = P(t - w / 2, 0, yt), b = P(t + w / 2, 0, yt), tip = P(t, d, yt);
  if (side === 0) f.tri(s, b, a, tip, col);
  else f.tri(s, a, b, tip, col);
  const wall = (p: [number, number, number], q: [number, number, number]): void => {
    f.quad(s, [p[0], y + 0.006, p[2]], [q[0], y + 0.006, q[2]], [q[0], yr, q[2]], [p[0], yr, p[2]], dk);
    f.quad(s, [q[0], y + 0.006, q[2]], [p[0], y + 0.006, p[2]], [p[0], yr, p[2]], [q[0], yr, q[2]], dk);
  };
  wall(a, tip);
  wall(tip, b);
}

// Real reference: the Barbican Estate, London (1960s-70s): tall towers with pointed prow balconies, terrace blocks with barrel-vaulted roofs, podium and lake.
function buildBarbicanProwTowers(lot: Lot): void {
  const c = mk(lot, 3513);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#a8a496')), 0, Y0);
  const conc = c.wc(rgb('#b2aa9c'));
  const dark = c.wc(rgb('#8c8578'));
  const tu0 = hu * 0.05, tu1 = hu * 0.62, tv0 = -hv * 0.62, tv1 = -hv * 0.08;
  const tf = 10 + (c.tall ? 3 : 0) + (c.big ? 2 : 0);
  const top = windowedBlock(f, tu0, tv0, tu1, tv1, Y0, tf, blk(c, conc, dark, dark, { cornice: false, bands: false, wFrac: 0.35, winH: 0.055, bayW: c.bay * 0.9, parapet: true }), c.seed);
  for (let k = 1; k < tf; k++) {
    const y = Y0 + k * FLOOR_H + 0.01;
    for (const q of [0.28, 0.72]) {
      prow(c, 0, tu0 + (tu1 - tu0) * q, (tu1 - tu0) * 0.34, tv1, 0.04, y, conc);
      prow(c, 1, tv0 + (tv1 - tv0) * q, (tv1 - tv0) * 0.34, tu1, 0.04, y, conc);
    }
  }
  f.rbox(f.b.s, tu0 + 0.05, tv0 + 0.05, tu1 - 0.05, tv1 - 0.05, top, 0.05, dark, { top: conc });
  // terrace block with a barrel-vaulted roof
  const bu0 = -hu * 0.86, bu1 = hu * 0.0, bv0 = hv * 0.1, bv1 = hv * 0.6;
  const bt = windowedBlock(f, bu0, bv0, bu1, bv1, Y0, 4 + (c.big ? 1 : 0), blk(c, conc, dark, dark, { cornice: false, wFrac: 0.45, winH: 0.05 }), c.seed + 7);
  f.barrelU(f.b.s, bu0 + 0.01, bu1 - 0.01, bv0 + 0.01, bv1 - 0.01, bt, 0.05, c.wc(rgb('#8a9a92')), 10, 0, shade(conc, 0.9));
  balconyRow(f, bu0 + 0.04, bu1 - 0.04, bv1 + 0.004, Y0 + FLOOR_H + 0.015, 0.04, conc, dark, false);
  // lake with a paved walk
  f.rbox(f.b.s, hu * 0.08, hv * 0.16, hu * 0.84, hv * 0.8, Y0, 0.01, c.wc(rgb('#cfc9ba')));
  f.rbox(f.b.g, hu * 0.08 + 0.03, hv * 0.16 + 0.03, hu * 0.84 - 0.03, hv * 0.8 - 0.03, Y0 + 0.012, 0.006, c.wc(rgb('#4fa9c9')));
  lantern(c, bu1 - 0.05, bv1 + 0.02, Y0 + 0.08);
  detail(f, () => bench(f, hu * 0.46, hv * 0.86, true, Y0));
}

// Real reference: Bjarke Ingels Group, 8 House (Copenhagen): a ring block whose roofs slope as green ramps from a low front wing up to a tall back wing around a courtyard.
function buildSlopedCourtyardRamp(lot: Lot): void {
  const c = mk(lot, 3515);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#a4aa94')), 0, Y0);
  const white = c.wc(rgb('#ece9e0'));
  const trim = c.wc(rgb('#d4d0c4'));
  const green = c.wc(rgb('#6ba04a'));
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.86, v1 = hv * 0.78;
  const d = Math.max(0.17, (u1 - u0) * 0.24);
  const dv = Math.max(0.16, (v1 - v0) * 0.22);
  const hi = 7 + (c.tall ? 1 : 0) + (c.big ? 1 : 0), lo = 3;
  const st = blk(c, white, trim, trim, { cornice: false, bands: false, parapet: true, wFrac: 0.7, winH: 0.055 });
  const yHi = windowedBlock(f, u0, v0, u1, v0 + dv, Y0, hi, st, c.seed);
  const yLo = windowedBlock(f, u0, v1 - dv, u1, v1, Y0, lo, st, c.seed + 3);
  const va = v0 + dv, vb = v1 - dv;
  const hAt = (v: number): number => yHi + ((yLo - yHi) * (v - va)) / (vb - va);
  const nc = Math.max(3, Math.round((vb - va) / c.bay));
  let idx = 0;
  const wingFace = (a: number, nu: number): void => {
    const wall = c.wc(white);
    if (nu > 0) f.quad(f.b.s, [a, Y0, vb], [a, Y0, va], [a, yHi, va], [a, yLo, vb], wall);
    else f.quad(f.b.s, [a, Y0, va], [a, Y0, vb], [a, yLo, vb], [a, yHi, va], wall);
    for (let j = 0; j < nc; j++) {
      const vj = va + ((j + 0.5) / nc) * (vb - va);
      const w = ((vb - va) / nc) * 0.55;
      for (let k = 0; ; k++) {
        const y0 = Y0 + k * FLOOR_H + 0.03;
        if (y0 + 0.055 > hAt(vj) - 0.03) break;
        pane(c, a, vj, nu, 0, -w / 2, w / 2, y0, y0 + 0.055, idx++);
      }
    }
  };
  for (const [a0, a1] of [[u0, u0 + d], [u1 - d, u1]] as Array<[number, number]>) {
    f.quad(f.b.s, [a0, yLo, vb], [a1, yLo, vb], [a1, yHi, va], [a0, yHi, va], green);
    const m = (a0 + a1) / 2;
    f.quad(f.b.s, [m - 0.02, yLo + 0.003, vb], [m + 0.02, yLo + 0.003, vb], [m + 0.02, yHi + 0.003, va], [m - 0.02, yHi + 0.003, va], c.wc(rgb('#f2efe6')));
    if (a0 === u0) {
      wingFace(a0, -1);
      wingFace(a1, 1);
    } else {
      wingFace(a0, -1);
      wingFace(a1, 1);
    }
  }
  f.rbox(f.b.s, u0 + d + 0.02, va + 0.04, u1 - d - 0.02, vb - 0.04, Y0, 0.004, c.wc(rgb('#bdb7a4')));
  f.tree(0, (va + vb) / 2, 0.22, c.rr(2), false, Y0 + 0.004);
  lantern(c, 0.06, v1 + 0.012, Y0 + 0.05);
}

/** Seven-segment digit in a flat face on the plane v = edge (blue on a white wall). */
function digit(c: C, d: number, uc: number, edge: number, y: number, w: number, h: number, col: RGB): void {
  const SEG: Record<number, string> = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
  const t = w * 0.2;
  const hh = h / 2;
  const f = c.f;
  const bar = (u0: number, u1: number, y0: number, y1: number): void => f.face(f.b.s, 0, edge, 0, 1, u0, u1, y0, y1, col, 0, 0.007);
  for (const s of SEG[d % 10]) {
    if (s === 'a') bar(uc - w / 2, uc + w / 2, y + h - t, y + h);
    if (s === 'g') bar(uc - w / 2, uc + w / 2, y + hh - t / 2, y + hh + t / 2);
    if (s === 'd') bar(uc - w / 2, uc + w / 2, y, y + t);
    if (s === 'b') bar(uc + w / 2 - t, uc + w / 2, y + hh, y + h);
    if (s === 'c') bar(uc + w / 2 - t, uc + w / 2, y, y + hh);
    if (s === 'f') bar(uc - w / 2, uc - w / 2 + t, y + hh, y + h);
    if (s === 'e') bar(uc - w / 2, uc - w / 2 + t, y, y + hh);
  }
}

// Real reference: Korean apartment complexes (danji), e.g. Seoul and Gangnam estates: identical white towers with blue crown bands and big painted building numbers.
function buildSeoulDanjiTowers(lot: Lot): void {
  const c = mk(lot, 3517);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#98ad84')), 0, Y0);
  const white = c.wc(rgb('#eceef0'));
  const blue = c.wc(rgb('#2f5f9c'));
  const n = c.big ? 3 : 2;
  const gapU = 0.05;
  const tw = (2 * hu * 0.86 - (n - 1) * gapU) / n;
  const base = 10 + (c.tall ? 3 : 0) + (c.big ? 3 : 0);
  const v0 = -hv * 0.45, v1 = hv * 0.2;
  for (let k = 0; k < n; k++) {
    const u0 = -hu * 0.86 + k * (tw + gapU), u1 = u0 + tw;
    const fl = base + (k === 1 ? 2 : 0);
    const top = windowedBlock(f, u0, v0, u1, v1, Y0, fl, blk(c, white, shade(white, 0.9), blue, { cornice: false, bands: false, wFrac: 0.55, winH: 0.055, bayW: c.bay * 0.9 }), c.seed + k * 19);
    f.rbox(f.b.s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, top - 0.07, 0.06, blue, { top: shade(blue, 1.2) });
    const uc = (u0 + u1) / 2;
    const dw = Math.min(0.03, tw * 0.18);
    const dy = top - 0.2;
    digit(c, 1, uc - dw * 1.5, v1, dy, dw, 0.06, blue);
    digit(c, 0, uc, v1, dy, dw, 0.06, blue);
    digit(c, k + 1, uc + dw * 1.5, v1, dy, dw, 0.06, blue);
    if (c.lit > 0) f.box(f.b.e, uc, top - 0.035, v1 + 0.009, tw * 0.5, 0.008, 0.004, rgb('#8ad0ff'), { e: 1.3 });
    f.rbox(f.b.s, uc - 0.04, v0 + 0.04, uc + 0.04, v0 + 0.1, top, 0.03, blue, { top: shade(blue, 1.3) });
    door(c, uc, v1, Y0, 0.05, 0.07, c.wc(rgb('#3a4a5a')));
  }
  lantern(c, 0, v1 + 0.012, Y0 + 0.08);
  detail(f, () => {
    f.tree(-hu * 0.7, hv * 0.62, 0.16, c.rr(2), false, Y0);
    f.tree(hu * 0.7, hv * 0.64, 0.16, c.rr(3), false, Y0);
    bench(f, 0, hv * 0.6, true, Y0);
  });
}

// Real reference: Lisbon infill terraces (azulejo-tiled facades in pastel pink, yellow and blue, wrought-iron balconies, terracotta hip roofs at stepped heights).
function buildLisbonPastelInfill(lot: Lot): void {
  const c = mk(lot, 3519);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#b9b3a4')), 0, Y0);
  const trim = c.wc(rgb('#f6f2ea'));
  const tile = c.wc(rgb('#c4693f'));
  const cols = [c.wc(rgb('#e8b4b8')), c.wc(rgb('#f0d58a')), c.wc(rgb('#9fc7d4'))];
  const off = Math.floor(c.rr(1) * 3);
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.7, v1 = hv * 0.55;
  const fr = [0.34, 0.36, 0.3];
  const fls = [4, 5, 3];
  const span = u1 - u0 - 2 * 0.012;
  let x = u0;
  for (let i = 0; i < 3; i++) {
    const x0 = x, x1 = x + span * fr[i];
    x = x1 + 0.012;
    const fl = fls[i] + (c.tall ? 1 : 0);
    const wall = i === 1 ? c.wc(rgb('#f4f1e6')) : cols[(i + off) % 3];
    const top = windowedBlock(f, x0, v0, x1, v1, Y0, fl, blk(c, wall, trim, tile, { blind: [1, 3], winH: 0.055, bayW: c.bay * 0.8, shop: i === 2, awning: i === 2 ? c.wc(rgb('#2f6d5a')) : null }), c.seed + i * 13);
    roofOver(c, x0 + 0.004, v0 + 0.01, x1 - 0.004, v1 - 0.01, top, 0.06 + i * 0.01, tile, { kind: 'hip', overhang: 0.01 });
    for (let k = 1; k <= 2 && k < fl; k++) balconyRow(f, x0 + 0.03, x1 - 0.03, v1 + 0.004, Y0 + (i === 2 ? FLOOR_H * 0.5 : 0) + k * FLOOR_H + 0.02, 0.035, trim, IRON, true);
    if (i === 1) {
      const nc = 8, nr = fl * 4;
      const cw = (x1 - x0) / nc;
      const rh = (fl * FLOOR_H - 0.03) / nr;
      detail(f, () => {
        for (let r = 0; r < nr; r++) {
          for (let q = 0; q < nc; q++) {
            if ((q + r) % 2) continue;
            f.face(f.b.s, 0, v1, 0, 1, x0 + q * cw, x0 + (q + 1) * cw, Y0 + 0.03 + r * rh, Y0 + 0.03 + (r + 1) * rh, c.wc(rgb('#3f6fb0')), 0, 0.002);
          }
        }
      });
    }
    if (i !== 2) door(c, (x0 + x1) / 2, v1, Y0, 0.036, 0.07, c.wc(rgb('#3b2c24')));
    if (i === 0) lantern(c, (x0 + x1) / 2 + 0.04, v1 + 0.012, Y0 + 0.08);
  }
}

// Real reference: Vancouver podium-and-point-tower condominiums (townhouse base, rooftop amenity garden, slender glazed tower with glass balconies).
function buildVancouverPodiumTower(lot: Lot): void {
  const c = mk(lot, 3521);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#9aab88')), 0, Y0);
  const brick = c.wc(rgb('#9a6a54'));
  const trim = c.wc(rgb('#dfe6ea'));
  const grey = c.wc(rgb('#c4c7ca'));
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.8, v1 = hv * 0.6;
  const pt = windowedBlock(f, u0, v0, u1, v1, Y0, 3, blk(c, brick, trim, grey, { parapet: true, cornice: false, winH: 0.06 }), c.seed);
  f.rbox(f.b.s, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, pt, 0.01, shade(GREEN_DEEP, 0.9), { top: GREEN });
  f.rbox(f.b.s, u1 - 0.24, v0 + 0.06, u1 - 0.06, v0 + 0.14, pt + 0.01, 0.01, trim);
  f.rbox(f.b.g, u1 - 0.228, v0 + 0.072, u1 - 0.072, v0 + 0.128, pt + 0.022, 0.006, dayGlassTint(c.wc(rgb('#38b6d4')), WARM_LIT, c.lit > 0, 0.1), c.lit > 0 ? { e: 3.0 } : {});
  // townhouse stoops along the front
  const nu = Math.max(3, Math.round((u1 - u0) / 0.16));
  for (let i = 0; i < nu; i++) {
    const x = u0 + ((i + 0.5) / nu) * (u1 - u0);
    f.rbox(f.b.s, x - 0.03, v1, x + 0.03, v1 + 0.03, Y0, 0.014, trim);
    door(c, x, v1, Y0 + 0.014, 0.03, 0.06, c.wc(pick([rgb('#2f5f9c'), rgb('#c8382f'), rgb('#2f3d48')], c.rr(5 + (i % 5)))));
  }
  const tu0 = -hu * 0.38, tu1 = hu * 0.38, tv0 = -hv * 0.55, tv1 = hv * 0.1;
  const tf = 10 + (c.tall ? 4 : 0) + (c.big ? 3 : 0);
  const tt = windowedBlock(f, tu0, tv0, tu1, tv1, pt + 0.01, tf, blk(c, c.wc(rgb('#6f93ac')), trim, grey, { cornice: false, bands: false, wFrac: 0.8, winH: 0.065, bayW: c.bay * 0.8 }), c.seed + 9);
  for (let k = 1; k < tf; k += 2) glassBox(c, tu0 + 0.03, tv1, tu1 - 0.03, tv1 + 0.03, pt + 0.01 + k * FLOOR_H + 0.012, 0.03, rgb('#8fc4dc'), k);
  parapet(f, tu0, tv0, tu1, tv1, tt, 0.02, 0.012, trim);
  glassBox(c, tu0 + 0.05, tv0 + 0.05, tu1 - 0.05, tv1 - 0.05, tt, 0.06, rgb('#8fc4dc'), 99);
  lantern(c, 0, v1 + 0.03, Y0 + 0.07);
}

// Co-living pixel tower: stacked two-storey modules, each shifted and coloured differently, with a glass lounge crown (generic, not a specific building).
function buildColivingPixelTower(lot: Lot): void {
  const c = mk(lot, 3523);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#a5aa98')), 0, Y0);
  const white = c.wc(rgb('#f2f0ea'));
  const grey = c.wc(rgb('#b8bcc0'));
  const cols = [rgb('#f2a65a'), rgb('#5fb7a8'), rgb('#f2d36b'), rgb('#e8e6e0'), rgb('#c76f8a'), rgb('#7aa6d8')];
  const nm = 4 + (c.tall ? 1 : 0) + (c.big ? 1 : 0);
  const hw = hu * 0.45, hd = hv * 0.4;
  let y = Y0;
  let lastU = 0, lastV = 0;
  for (let m = 0; m < nm; m++) {
    const du = (c.rr(10 + m) * 2 - 1) * hu * 0.28;
    const dv = (c.rr(20 + m) * 2 - 1) * hv * 0.25;
    const cu = Math.abs(du - lastU) < 0.04 ? du + 0.05 * hu : du;
    const cv = Math.abs(dv - lastV) < 0.04 ? dv + 0.05 * hv : dv;
    lastU = cu;
    lastV = cv;
    const w = hw * (0.8 + 0.25 * c.rr(30 + m));
    const d = hd * (0.85 + 0.2 * c.rr(40 + m));
    const o: Partial<BlockStyle> = { cornice: false, bands: false, wFrac: 0.7, winH: 0.06 };
    if (m === 0) Object.assign(o, { shop: true, awning: c.wc(rgb('#5fb7a8')) });
    y = windowedBlock(f, cu - w, cv - d, cu + w, cv + d, y, 2, blk(c, c.wc(cols[(m + Math.floor(c.rr(2) * 6)) % 6]), white, grey, o), c.seed + m * 11);
    if (m === nm - 1) {
      parapet(f, cu - w, cv - d, cu + w, cv + d, y, 0.02, 0.012, white);
      glassBox(c, cu - w * 0.5, cv - d * 0.5, cu + w * 0.2, cv + d * 0.4, y, 0.06, rgb('#8fc4dc'), 77);
      for (let i = 0; i < 4; i++) f.box(f.b.m, cu + w * 0.45, y, cv - d * 0.6 + i * d * 0.35, 0.006, 0.04, 0.006, IRON);
      lantern(c, cu + w * 0.45, cv + d * 0.1, y + 0.04);
    }
  }
}

// Real reference: solarpunk stepped terrace housing: each terrace carries tilted PV rows and a planted strip, with a vertical-axis wind turbine on the crown.
function buildSolarTerraceBlock(lot: Lot): void {
  const c = mk(lot, 3525);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#90b078')), 0, Y0);
  const white = c.wc(rgb('#eeece4'));
  const trim = c.wc(rgb('#d4cfc2'));
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.8, v1 = hv * 0.7;
  const T = 3 + (c.big ? 1 : 0);
  const sl = (v1 - v0) / T;
  const panel = c.wc(rgb('#2a3f66'));
  let topAll = Y0;
  for (let j = 0; j < T; j++) {
    const a = v1 - (j + 1) * sl, b = v1 - j * sl;
    const fl = 2 + j * 2 + (c.tall ? 1 : 0);
    const blind = j < T - 1 ? [2] : [];
    const top = windowedBlock(f, u0, a, u1, b, Y0, fl, blk(c, white, trim, trim, { blind, parapet: true, cornice: false, wFrac: 0.6, winH: 0.055 }), c.seed + j * 17);
    topAll = top;
    // planted strip along the front edge, PV rows behind it
    f.rbox(f.b.s, u0 + 0.025, b - 0.05, u1 - 0.025, b - 0.025, top, 0.01, shade(GREEN_DEEP, 0.9), { top: GREEN });
    const rows = Math.max(1, Math.floor((b - a - 0.1) / 0.075));
    for (let r = 0; r < rows; r++) {
      const vf = b - 0.07 - r * 0.075;
      const vb = vf - 0.045;
      const ps = u0 + 0.05, pe = u1 - 0.05;
      const nStrip = 3;
      for (let q = 0; q < nStrip; q++) {
        const qa = ps + ((pe - ps) * q) / nStrip + 0.003, qb = ps + ((pe - ps) * (q + 1)) / nStrip - 0.003;
        f.quad(f.b.s, [qa, top + 0.012, vf], [qb, top + 0.012, vf], [qb, top + 0.034, vb], [qa, top + 0.034, vb], q % 2 ? panel : shade(panel, 1.25));
      }
      detail(f, () => f.rbox(f.b.m, ps, vb - 0.004, pe, vb, top, 0.03, IRON));
    }
    if (j > 0) balconyRow(f, u0 + 0.04, u1 - 0.04, b + 0.004, Y0 + FLOOR_H + 0.015, 0.03, trim, IRON, true);
  }
  // vertical-axis wind turbine on the highest terrace
  const tu = hu * 0.5, tv = v0 + sl * 0.5;
  f.cyl(f.b.m, tu, topAll, tv, 0.006, 0.12, rgb('#c9ced2'), 6, 0.005);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    f.box(f.b.m, tu + Math.cos(a) * 0.02, topAll + 0.04, tv + Math.sin(a) * 0.02, 0.012, 0.08, 0.004, rgb('#e8ecef'), { rotY: a });
  }
  detail(f, () => {
    const n = 4;
    for (let i = 0; i < n; i++) f.rbox(f.b.s, u0 + 0.06 + i * 0.1, v1 + 0.004, u0 + 0.075 + i * 0.1, v1 + 0.016, Y0 + 0.03, 0.2, shade(GREEN, 0.9));
  });
  lantern(c, 0, v1 + 0.012, Y0 + 0.07);
}

// Real reference: Torre Velasca, Milan (BBPR, 1958): a tower whose upper storeys cantilever outward on diagonal struts, in the manner of a medieval keep.
function buildVelascaMushroomTower(lot: Lot): void {
  const c = mk(lot, 3527);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#aaa496')), 0, Y0);
  const pink = c.wc(rgb('#d9ad98'));
  const trim = c.wc(rgb('#efe0d0'));
  const strut = c.wc(rgb('#c4917a'));
  const roof = c.wc(rgb('#8a7464'));
  const u0 = -hu * 0.5, u1 = hu * 0.5, v0 = -hv * 0.5, v1 = hv * 0.5;
  const ou = hu * 0.84, ov = hv * 0.84;
  const sf = 7 + (c.tall ? 2 : 0) + (c.big ? 2 : 0);
  const y1 = windowedBlock(f, u0, v0, u1, v1, Y0, sf, blk(c, pink, trim, roof, { cornice: false, bands: false, wFrac: 0.45, winH: 0.05 }), c.seed);
  const ns = 4;
  for (let i = 0; i < ns; i++) {
    const t = (i + 0.5) / ns;
    const xu = u0 + (u1 - u0) * t, xv = v0 + (v1 - v0) * t;
    emitStrut(f, f.b.s, [xu, y1 - 0.2, v1 + 0.002], [-ou + (2 * ou) * t, y1, ov], 0.008, strut);
    emitStrut(f, f.b.s, [xu, y1 - 0.2, v0 - 0.002], [-ou + (2 * ou) * t, y1, -ov], 0.008, strut);
    emitStrut(f, f.b.s, [u1 + 0.002, y1 - 0.2, xv], [ou, y1, -ov + (2 * ov) * t], 0.008, strut);
    emitStrut(f, f.b.s, [u0 - 0.002, y1 - 0.2, xv], [-ou, y1, -ov + (2 * ov) * t], 0.008, strut);
  }
  const top = windowedBlock(f, -ou, -ov, ou, ov, y1, 3, blk(c, pink, trim, roof, { cornice: false, wFrac: 0.5, winH: 0.055 }), c.seed + 5);
  roofOver(c, -ou + 0.02, -ov + 0.02, ou - 0.02, ov - 0.02, top, 0.08, roof, { kind: 'hip', overhang: 0.016 });
  door(c, 0, v1, Y0, 0.06, 0.08, c.wc(rgb('#3b2c24')));
  lantern(c, 0.06, v1 + 0.012, Y0 + 0.07);
}

// Real reference: Trellick Tower, London (Erno Goldfinger, 1972): a concrete slab with a separate lift and service tower joined by bridges, boiler house on top.
function buildTrellickServiceTowerSlab(lot: Lot): void {
  const c = mk(lot, 3529);
  const { f, hu, hv } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, c.wc(rgb('#a8a496')), 0, Y0);
  const conc = c.wc(rgb('#b8b2a4'));
  const dark = c.wc(rgb('#7a7468'));
  const accent = c.wc(rgb('#d9843a'));
  const su0 = -hu * 0.82, su1 = hu * 0.5, sv0 = -hv * 0.3, sv1 = hv * 0.3;
  const tu0 = hu * 0.6, tu1 = hu * 0.88;
  const fl = 9 + (c.tall ? 3 : 0) + (c.big ? 2 : 0);
  const top = windowedBlock(f, su0, sv0, su1, sv1, Y0, fl, blk(c, conc, dark, dark, { cornice: false, parapet: true, wFrac: 0.6, winH: 0.05 }), c.seed);
  for (let k = 1; k < fl; k++) balconyRow(f, su0 + 0.03, su1 - 0.03, sv1 + 0.004, Y0 + k * FLOOR_H + 0.015, 0.035, conc, dark, false);
  const tt = windowedBlock(f, tu0, sv0, tu1, sv1, Y0, fl + 1, blk(c, conc, dark, dark, { cornice: false, bands: false, wFrac: 0.25, winH: 0.07, bayW: c.bay * 0.6 }), c.seed + 9);
  f.rbox(f.b.s, tu0 - 0.02, sv0 - 0.02, tu1 + 0.02, sv1 + 0.02, tt, 0.07, accent, { top: dark });
  for (let k = 3; k < fl; k += 3) {
    const y = Y0 + k * FLOOR_H;
    f.rbox(f.b.s, su1, -0.04, tu0, 0.04, y, 0.07, conc, { top: dark });
    pane(c, (su1 + tu0) / 2, 0.04, 0, 1, -(tu0 - su1) * 0.35, (tu0 - su1) * 0.35, y + 0.02, y + 0.05, k);
  }
  f.rbox(f.b.s, su0 + 0.05, sv0 + 0.05, su0 + 0.15, sv0 + 0.12, top, 0.05, dark, { top: conc });
  f.cyl(f.b.s, su1 - 0.1, top, 0, 0.024, 0.08, conc, 8, 0.016, dark);
  door(c, (su0 + su1) / 2, sv1, Y0, 0.06, 0.08, accent);
  lantern(c, (su0 + su1) / 2 + 0.07, sv1 + 0.012, Y0 + 0.08);
}

// ============================================================================
// Registry
// ============================================================================
export const RES_APARTMENTS_CATALOG: readonly ResidentialExpansionEntry[] = [
  { id: 'roman_insula_arcade_flats', label: 'Roman Insula with Shop Arcade', style: 'Roman Imperial', fn: buildRomanInsula, structures: ['apartment'], minEra: 1, maxEra: 3 },
  { id: 'shibam_mud_tower_houses', label: 'Shibam Mud-Brick Tower Houses', style: 'Hadhrami Mud-Brick', fn: buildShibamTowerHouses, structures: ['apartment'], minEra: 1, maxEra: 3 },
  { id: 'medina_mashrabiya_tenement', label: 'Medina Tenement with Mashrabiya', style: 'Islamic Medina', fn: buildMedinaMashrabiyaTenement, structures: ['apartment'], minEra: 1, maxEra: 3 },
  { id: 'edo_nagaya_tenement', label: 'Edo-Period Nagaya Tenement', style: 'Edo Japanese Timber', fn: buildEdoNagayaTenement, structures: ['apartment'], minEra: 1, maxEra: 3 },
  { id: 'tyrolean_farmhouse_flats', label: 'Tyrolean Farmhouse Flats', style: 'Alpine Vernacular', fn: buildTyroleanFarmhouseFlats, structures: ['apartment'], minEra: 1, maxEra: 3 },
  { id: 'medieval_hospice_cloister', label: 'Medieval Hospice Cloister Block', style: 'Medieval Almshouse', fn: buildMedievalHospiceBlock, structures: ['apartment'], minEra: 1, maxEra: 3 },
  { id: 'glasgow_bay_close_tenement', label: 'Glasgow Bay-Window Close Tenement', style: 'Scottish Victorian Tenement', fn: buildGlasgowBayTenement, structures: ['apartment'], minEra: 2 },
  { id: 'haussmann_corner_dome_flats', label: 'Haussmann Corner Flats with Domed Pavilion', style: 'Second Empire Paris', fn: buildHaussmannCornerFlats, structures: ['apartment'], minEra: 3 },
  { id: 'budapest_ganghaz_courtyard', label: 'Budapest Gangház Gallery Courtyard', style: 'Hungarian Bérház', fn: buildBudapestGanghaz, structures: ['apartment'], minEra: 3 },
  { id: 'prague_turret_tenement', label: 'Prague Turret Tenement', style: 'Bohemian Art Nouveau', fn: buildPragueTurretTenement, structures: ['apartment'], minEra: 2 },
  { id: 'odessa_gallery_block', label: 'Odessa Glazed-Gallery Block', style: 'Black Sea Courtyard House', fn: buildOdessaGalleryBlock, structures: ['apartment'], minEra: 2 },
  { id: 'mumbai_marine_drive_deco', label: 'Mumbai Marine Drive Art Deco Flats', style: 'Indian Art Deco', fn: buildMumbaiMarineDriveDeco, structures: ['apartment'], minEra: 3 },
  { id: 'shanghai_lilong_shikumen', label: 'Shanghai Shikumen Lilong Lane', style: 'Shanghai Lilong', fn: buildShanghaiLilongBlock, structures: ['apartment'], minEra: 2 },
  { id: 'nyc_fire_escape_tenement', label: 'Lower East Side Fire-Escape Tenement', style: 'New York Old-Law Tenement', fn: buildNycFireEscapeTenement, structures: ['apartment'], minEra: 2 },
  { id: 'london_mansion_block', label: 'London Red-Brick Mansion Block', style: 'Edwardian Mansion Flats', fn: buildLondonMansionBlock, structures: ['apartment'], minEra: 3 },
  { id: 'edinburgh_old_town_land', label: 'Edinburgh Crow-Stepped Old Town Land', style: 'Scots Baronial Tenement', fn: buildEdinburghLand, structures: ['apartment'], minEra: 2 },
  { id: 'madrid_corrala_courtyard', label: 'Madrid Corrala Laundry Courtyard', style: 'Castizo Courtyard Housing', fn: buildMadridCorrala, structures: ['apartment'], minEra: 2 },
  { id: 'turin_liberty_bow_block', label: 'Turin Liberty Bow-Window Block', style: 'Italian Liberty', fn: buildTurinLibertyBlock, structures: ['apartment'], minEra: 3 },
  { id: 'weimar_siedlung_slabs', label: 'Weimar Siedlung Flat-Roof Slabs', style: 'New Objectivity Housing', fn: buildWeimarSiedlungSlabs, structures: ['apartment'], minEra: 3 },
  { id: 'copenhagen_yellow_brick_flats', label: 'Copenhagen Yellow-Brick Courtyard Flats', style: 'Danish Urban Block', fn: buildCopenhagenYellowBrickFlats, structures: ['apartment'], minEra: 3 },
  { id: 'unite_pilotis_slab', label: 'Unité-Style Slab on Pilotis', style: 'Brutalist Slab', fn: buildUniteSlabOnPilotis, structures: ['apartment'], minEra: 4 },
  { id: 'khrushchyovka_panel_block', label: 'Soviet Khrushchyovka Panel Block', style: 'Soviet Prefab', fn: buildKhrushchyovkaPanelBlock, structures: ['apartment'], minEra: 4 },
  { id: 'cumbernauld_megastructure', label: 'Cumbernauld Road-Bridging Megastructure', style: 'New Town Megastructure', fn: buildCumbernauldMegastructure, structures: ['apartment'], minEra: 4 },
  { id: 'habitat_stacked_cubes', label: 'Habitat Stacked-Cube Terraces', style: 'Modular Terrace Housing', fn: buildHabitatStackedCubes, structures: ['apartment'], minEra: 5 },
  { id: 'forest_balcony_twin_towers', label: 'Twin Forest-Balcony Towers', style: 'Vertical Forest', fn: buildForestBalconyTowers, structures: ['apartment'], minEra: 5 },
  { id: 'park_hill_deck_access', label: 'Park Hill Streets-in-the-Sky Decks', style: 'Deck-Access Brutalism', fn: buildParkHillDeckAccess, structures: ['apartment'], minEra: 4 },
  { id: 'barbican_prow_towers', label: 'Barbican Prow-Balcony Tower and Terraces', style: 'Barbican Brutalism', fn: buildBarbicanProwTowers, structures: ['apartment'], minEra: 4 },
  { id: 'sloped_courtyard_ramp_block', label: 'Sloped-Roof Courtyard Ramp Block', style: 'Danish Superstructure', fn: buildSlopedCourtyardRamp, structures: ['apartment'], minEra: 5 },
  { id: 'seoul_danji_towers', label: 'Seoul Danji Numbered Towers', style: 'Korean Apartment Complex', fn: buildSeoulDanjiTowers, structures: ['apartment'], minEra: 4 },
  { id: 'lisbon_pastel_infill', label: 'Lisbon Azulejo Pastel Infill', style: 'Portuguese Infill Terrace', fn: buildLisbonPastelInfill, structures: ['apartment'], minEra: 4 },
  { id: 'vancouver_podium_tower', label: 'Vancouver Podium and Glass Point Tower', style: 'Pacific Condo Tower', fn: buildVancouverPodiumTower, structures: ['apartment'], minEra: 5 },
  { id: 'coliving_pixel_tower', label: 'Co-Living Pixel-Module Tower', style: 'Modular Co-Living', fn: buildColivingPixelTower, structures: ['apartment'], minEra: 5 },
  { id: 'solar_terrace_block', label: 'Solar Terrace Block with Wind Turbine', style: 'Solarpunk Terrace', fn: buildSolarTerraceBlock, structures: ['apartment'], minEra: 5 },
  { id: 'velasca_mushroom_tower', label: 'Velasca-Style Cantilevered Mushroom Tower', style: 'Italian Neo-Medieval Modern', fn: buildVelascaMushroomTower, structures: ['apartment'], minEra: 4 },
  { id: 'trellick_service_tower_slab', label: 'Trellick-Style Slab with Service Tower', style: 'Brutalist Slab', fn: buildTrellickServiceTowerSlab, structures: ['apartment'], minEra: 4 },
];
