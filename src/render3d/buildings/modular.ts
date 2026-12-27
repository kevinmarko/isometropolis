/**
 * Modular RCI procedural building generators driven by DistrictArchTheme, era, level, and lot footprint.
 * Covers 10 types: house, townhouse, villa, apartment, market, tavern, bank, emporium, office_tower, stock_exchange.
 */
import {
  FLOOR_H,
  MARGIN,
  P,
  Lot,
  Frame,
  RGB,
  awning,
  balconyRow,
  band,
  bayStack,
  beacon,
  bench,
  brazier,
  car,
  cargoCrates,
  chamferedBlock,
  chimneyStack,
  coreFactor,
  hash01,
  clockFace,
  cornice,
  cornerSide,
  cornerTurret,
  gambrelRoof,
  steppedGable,
  lum,
  curtainTower,
  detail,
  farOnly,
  decoCrown,
  domeOnDrum,
  fence,
  fountain,
  glassAllowed,
  groundPlaza,
  hShapeBlock,
  hvac,
  jitteredCore,
  lShapeBlock,
  lampPost,
  lawn,
  lotMaterialKind,
  lotWalls,
  mansard,
  octRoofCrown,
  mix,
  neighborLocalSides,
  pad,
  parapet,
  pick,
  pitchedRoof,
  plinth,
  portico,
  rgb,
  roofClutter,
  roofDeck,
  roofGarden,
  rowYs,
  shade,
  SIDE_N,
  PASTEL_ROW,
  terracottaRoof,
  tintCol,
  uShapeCourtyardBlock,
  weatherCol,
  windowedBlock,
  windowRows,
  windowsAround,
  MatKind,
  emitFrontageProp,
  barrelRibU,
  barrelRibV,
} from './kit.ts';
import { cropBed, groundRect } from './homeVariants.ts';
import { archFace } from './heroKit.ts';

export type ModularStructureType =
  | 'house'
  | 'townhouse'
  | 'villa'
  | 'apartment'
  | 'market'
  | 'tavern'
  | 'bank'
  | 'emporium'
  | 'office_tower'
  | 'stock_exchange';

const MUTED_GLASS = rgb('#86a2b4');
/** Brighter local roof coverings: the shared greys read as dull slabs from the iso camera. */
const SLATE = rgb('#60789a');
const SLATE_DARK = rgb('#556a88');
const FLAT_ROOF: RGB[] = ['#b6a78c', '#c2b294', '#a8977e', '#ccbc9e'].map(rgb);
/** Villa roofs step through warm and cool coverings so neighbouring eras do not share one grey-blue hat. */
const VILLA_ROOFS: RGB[] = ['#bf6a47', '#5f8a78', '#a24d38', '#6a82a4', '#9a7448'].map(rgb);
const BRONZE = shade(P.gold, 0.72);

const SHRUBS = [rgb('#3f7c35'), rgb('#4f8f3a'), rgb('#5c9a42'), rgb('#2f6f3a')];
/** AD5 front-door colours (painted timber). */
const DOORS = [rgb('#3b2c24'), rgb('#2f5d45'), rgb('#7a2a2a'), rgb('#273a5c'), rgb('#26282b'), rgb('#c99a2e')];
/** AD5 balcony panel colours for modern blocks (terracotta, sage, ochre, glass-blue, white). */
const BALCONY_PANELS = [rgb('#c07a52'), rgb('#9fb79a'), rgb('#d9b25a'), rgb('#8fb0c4'), rgb('#ece8df')];
const BLOOMS = [rgb('#d65a7a'), rgb('#e8c23a'), rgb('#e8e2d6'), rgb('#c8503a'), rgb('#8a6ad0')];

/** Near-only wrought-iron fire-escape balcony & ladder stack on brick/brownstone apartment fronts. */
function ironFireEscape(f: Frame, uc: number, vEdge: number, yBase: number, floors: number, fh: number): void {
  const levels = Math.min(Math.max(1, floors), 5);
  detail(f, () => {
    for (let k = 0; k < levels; k++) {
      const fy = yBase + k * fh;
      f.rbox(f.b.m, uc - 0.072, vEdge + 0.009, uc + 0.072, vEdge + 0.035, fy, 0.005, P.steelDark);
      f.rbox(f.b.m, uc - 0.072, vEdge + 0.031, uc + 0.072, vEdge + 0.035, fy + 0.005, 0.018, P.steelDark);
    }
    if (levels >= 2) {
      f.box(f.b.m, uc + 0.048, yBase + 0.005, vEdge + 0.024, 0.006, (levels - 1) * fh + 0.018, 0.006, P.steelDark);
      f.box(f.b.m, uc + 0.062, yBase + 0.005, vEdge + 0.024, 0.006, (levels - 1) * fh + 0.018, 0.006, P.steelDark);
    }
  });
}

/** Small foundation planting: low shrubs flanking the door + a flowerbed strip (cheap: domes + 1 quad). */
function gardenBeds(lot: Lot, u0: number, u1: number, v: number, doorU = 0, avoid: [number, number][] = []): void {
  const { f, r } = lot;
  const blocked = (a: number, b: number): boolean => avoid.some(([x0, x1]) => a <= x1 + 0.004 && b >= x0 - 0.004);
  const n = Math.max(2, Math.min(5, Math.round((u1 - u0) / 0.12)));
  for (let i = 0; i < n; i++) {
    const u = u0 + ((i + 0.5) / n) * (u1 - u0);
    if (Math.abs(u - doorU) < 0.09) continue;
    const rr = 0.02 + r(120 + i) * 0.016;
    if (blocked(u - rr, u + rr)) continue;
    f.dome(f.b.s, u, 0.008, v + (r(130 + i) - 0.5) * 0.012, rr, pick(SHRUBS, r(140 + i)), 6, 2, 0.9);
  }
  if (r(150) > 0.35 && u1 - u0 >= 0.1) {
    const primary = r(151) > 0.5 ? u1 - 0.1 : u0 + 0.02;
    const alt = r(151) > 0.5 ? u0 + 0.02 : u1 - 0.1;
    const bu = !blocked(primary, primary + 0.08) ? primary : !blocked(alt, alt + 0.08) ? alt : NaN;
    if (Number.isFinite(bu)) {
      f.rbox(f.b.s, bu, v - 0.012, bu + 0.08, v + 0.012, 0.008, 0.009, rgb('#6b4a32'), { top: pick(BLOOMS, r(152)) });
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Fine facade and site detail, near view only. Shared with archetypes.ts. Salts 600-629.       */
/* Wall layers (distance out from the wall plane): panes 0.004, trims 0.0055, timber braces and */
/* brick courses 0.007, shutters 0.0082, keystones and quoins 0.0096, signs 0.0137.             */
/* ------------------------------------------------------------------------------------------ */
export type Side = 0 | 1 | 2 | 3;
/** One wall of a block: centre point, outward normal, width. `t` runs along it, `d` out from it. */
export interface Wall {
  cu: number;
  cv: number;
  nu: number;
  nv: number;
  w: number;
}
export interface WinRow {
  y: number;
  bays: number;
  wFrac?: number;
  winH?: number;
}
export interface WinTrim {
  sill?: RGB;
  shutters?: RGB;
  /** Flower boxes under the panes (replace the sill). */
  boxes?: boolean;
  /** Keystone over each pane. */
  key?: RGB;
  /** Tangent positions to leave bare (a door or bay window stands there). */
  skip?: (t: number) => boolean;
}

const LAMP_ON = rgb('#ffd48a');
const LAMP_OFF = rgb('#6d6a60');
const AC_BODY = rgb('#c8ccd0');

/** True when the building is occupied and in repair (flowers, washing, shop goods). */
export function lived(lot: Lot): boolean {
  return !lot.abandoned && !lot.damaged;
}

export function wallOf(u0: number, v0: number, u1: number, v1: number, side: Side = 0): Wall {
  const [nu, nv] = SIDE_N[side];
  return {
    cu: side === 1 ? u1 : side === 3 ? u0 : (u0 + u1) / 2,
    cv: side === 0 ? v1 : side === 2 ? v0 : (v0 + v1) / 2,
    nu,
    nv,
    w: side % 2 === 0 ? u1 - u0 : v1 - v0,
  };
}

function wallBox(f: Frame, bat: Frame['b']['s'], w: Wall, t0: number, t1: number, y0: number, y1: number, d0: number, d1: number, col: RGB, top?: RGB, e = 0): void {
  const ua = w.cu + w.nv * t0 + w.nu * d0, va = w.cv - w.nu * t0 + w.nv * d0;
  const ub = w.cu + w.nv * t1 + w.nu * d1, vb = w.cv - w.nu * t1 + w.nv * d1;
  f.rbox(bat, Math.min(ua, ub), Math.min(va, vb), Math.max(ua, ub), Math.max(va, vb), y0, y1 - y0, col, { top: top ?? col, e });
}

function wallPane(f: Frame, bat: Frame['b']['s'], w: Wall, t0: number, t1: number, y0: number, y1: number, d: number, col: RGB): void {
  f.face(bat, w.cu, w.cv, w.nu, w.nv, t0, t1, y0, y1, col, 0, d);
}

/** Sills or flower boxes, shutters and keystones lined up with a row of kit windows. */
export function windowTrim(lot: Lot, w: Wall, row: WinRow, o: WinTrim): void {
  const { f } = lot;
  const bw = w.w / row.bays;
  const hw = (bw * (row.wFrac ?? 0.62)) / 2;
  const wh = row.winH ?? FLOOR_H * 0.62;
  const sw = Math.min(hw * 0.8, bw / 2 - hw - 0.003);
  const bloom = pick(BLOOMS, lot.r(600));
  detail(f, () => {
    for (let i = 0; i < row.bays; i++) {
      const c = -w.w / 2 + (i + 0.5) * bw;
      if (o.skip?.(c)) continue;
      if (o.boxes && lived(lot)) {
        wallBox(f, f.b.s, w, c - hw, c + hw, row.y - 0.019, row.y - 0.0085, -0.001, 0.0145, P.wood, bloom);
      } else if (o.sill) {
        wallPane(f, f.b.s, w, c - hw - 0.003, c + hw + 0.003, row.y - 0.0085, row.y - 0.001, 0.0108, o.sill);
        const ua = w.cu + w.nv * (c - hw - 0.003), va = w.cv - w.nu * (c - hw - 0.003);
        const ub = w.cu + w.nv * (c + hw + 0.003) + w.nu * 0.0108, vb = w.cv - w.nu * (c + hw + 0.003) + w.nv * 0.0108;
        f.flat(f.b.s, Math.min(ua, ub), Math.min(va, vb), Math.max(ua, ub), Math.max(va, vb), row.y - 0.001, shade(o.sill, 1.08));
      }
      if (o.shutters && sw >= 0.007) {
        for (const side of [-1, 1]) {
          const m = c + side * (hw + 0.0015 + sw / 2);
          if (!o.skip?.(m)) wallPane(f, f.b.s, w, m - sw / 2, m + sw / 2, row.y, row.y + wh, 0.0082, o.shutters);
        }
      }
      if (o.key) wallPane(f, f.b.s, w, c - 0.0065, c + 0.0065, row.y + wh - 0.001, row.y + wh + 0.014, 0.0096, o.key);
    }
  });
}

/** Small flat hood over a front door; `y` is the door head. */
export function doorHood(lot: Lot, w: Wall, t: number, y: number, col: RGB, hw = 0.022): void {
  detail(lot.f, () => wallBox(lot.f, lot.f.b.s, w, t - hw - 0.012, t + hw + 0.012, y + 0.006, y + 0.0135, -0.001, 0.028, col, shade(col, 1.12)));
}

/** Wall lantern with an iron cap; glows only on a powered, occupied building. */
export function wallLantern(lot: Lot, w: Wall, t: number, y: number): void {
  const { f } = lot;
  const on = lot.lit > 0 && lived(lot);
  detail(f, () => {
    wallBox(f, on ? f.b.e : f.b.s, w, t - 0.0055, t + 0.0055, y, y + 0.0155, 0.002, 0.0128, on ? LAMP_ON : LAMP_OFF, undefined, on ? 2.76 : 0);
    wallBox(f, f.b.m, w, t - 0.0075, t + 0.0075, y + 0.0157, y + 0.0195, -0.001, 0.0148, P.steelDark);
  });
}

export function drainpipe(lot: Lot, w: Wall, t: number, y0: number, y1: number, col: RGB = P.steelDark): void {
  detail(lot.f, () => wallBox(lot.f, lot.f.b.m, w, t - 0.004, t + 0.004, y0, y1, -0.001, 0.0143, col));
}

export function eaveGutter(lot: Lot, w: Wall, y: number, col: RGB = P.steelDark): void {
  detail(lot.f, () => wallBox(lot.f, lot.f.b.m, w, -w.w / 2 - 0.007, w.w / 2 + 0.007, y - 0.0115, y - 0.0045, -0.001, 0.013, col));
}

/** Alternating long and short corner stones up both ends of a wall. */
export function quoins(lot: Lot, w: Wall, y0: number, y1: number, col: RGB): void {
  detail(lot.f, () => {
    for (let k = 0; k < 9 && y0 + k * 0.03 + 0.019 <= y1; k++) {
      const q = k % 2 ? 0.018 : 0.029;
      const y = y0 + k * 0.03;
      wallPane(lot.f, lot.f.b.s, w, -w.w / 2 - 0.002, -w.w / 2 + q, y, y + 0.019, 0.0096, col);
      wallPane(lot.f, lot.f.b.s, w, w.w / 2 - q, w.w / 2 + 0.002, y, y + 0.019, 0.0096, col);
    }
  });
}

/** Contrasting brick "soldier course" running along a wall. */
export function brickCourse(lot: Lot, w: Wall, y: number, col: RGB): void {
  detail(lot.f, () => wallPane(lot.f, lot.f.b.s, w, -w.w / 2 + 0.006, w.w / 2 - 0.006, y, y + 0.009, 0.007, col));
}

/** Diagonal timber braces in both end panels of a half-timbered wall. */
export function timberBraces(lot: Lot, w: Wall, y0: number, y1: number, col: RGB): void {
  const { f } = lot;
  const lean = Math.min(0.045, w.w * 0.2);
  const pt = (t: number, y: number): [number, number, number] => [w.cu + w.nv * t + w.nu * 0.007, y, w.cv - w.nu * t + w.nv * 0.007];
  detail(f, () => {
    const a = -w.w / 2 + 0.008, b = w.w / 2 - 0.017;
    f.quad(f.b.s, pt(a, y0), pt(a + 0.009, y0), pt(a + lean + 0.009, y1), pt(a + lean, y1), col);
    f.quad(f.b.s, pt(b, y0), pt(b + 0.009, y0), pt(b - lean + 0.009, y1), pt(b - lean, y1), col);
  });
}

/** Painted sign board with a few pale "letters". */
export function shopSign(lot: Lot, w: Wall, t: number, y: number, halfW: number, col: RGB, ink: RGB = P.limestone[2], d = 0.0137): void {
  const { f } = lot;
  detail(f, () => {
    wallPane(f, f.b.s, w, t - halfW, t + halfW, y, y + 0.019, d, col);
    const n = Math.max(2, Math.min(6, Math.floor((halfW * 2 - 0.012) / 0.013)));
    for (let i = 0; i < n; i++) {
      const c = t + (i - (n - 1) / 2) * 0.013;
      wallPane(f, f.b.s, w, c - 0.004, c + 0.004, y + 0.005, y + 0.014, d + 0.0014, ink);
    }
  });
}

interface EntryRoof { topY: number; depth: number }

/** Name board over a shop-height entrance. On a single-storey block the cornice covers that band, so mount it on the cornice. */
function nameBoard(lot: Lot, w: Wall, roof: EntryRoof | null, halfW: number, col: RGB, ink: RGB): void {
  if (roof && roof.topY < 0.2) {
    shopSign(lot, w, 0, roof.topY - 0.031, halfW, col, ink, (Math.max(w.w, roof.depth) > 0.4 ? 0.026 : 0.016) + 0.0012);
  } else {
    shopSign(lot, w, 0, 0.008 + FLOOR_H * 1.5 - 0.01, halfW, col, ink);
  }
}

/** Hanging sign on an iron bracket, seen edge-on from the street. */
export function hangingSign(lot: Lot, w: Wall, t: number, y: number, col: RGB): void {
  const { f } = lot;
  detail(f, () => {
    wallBox(f, f.b.m, w, t - 0.002, t + 0.002, y, y + 0.0045, -0.001, 0.039, P.steelDark);
    wallBox(f, f.b.s, w, t - 0.0042, t + 0.0042, y - 0.031, y - 0.001, 0.01, 0.035, col, shade(col, 1.15));
  });
}

/** Wall-mounted air-conditioner. */
export function acUnit(lot: Lot, w: Wall, t: number, y: number): void {
  const { f } = lot;
  detail(f, () => {
    wallBox(f, f.b.m, w, t - 0.0135, t + 0.0135, y, y + 0.0185, -0.001, 0.017, AC_BODY);
    wallPane(f, f.b.m, w, t - 0.0075, t + 0.0075, y + 0.004, y + 0.014, 0.0184, P.steelDark);
  });
}

export function satDish(lot: Lot, u: number, y: number, v: number): void {
  const { f } = lot;
  detail(f, () => {
    f.box(f.b.m, u, y, v, 0.0045, 0.019, 0.0045, P.steelDark);
    f.cyl(f.b.m, u, y + 0.017, v, 0.003, 0.0085, AC_BODY, 6, 0.0155, shade(AC_BODY, 0.82));
  });
}

export function skylight(lot: Lot, u: number, y: number, v: number): void {
  const { f } = lot;
  detail(f, () => {
    f.rbox(f.b.s, u - 0.027, v - 0.02, u + 0.027, v + 0.02, y, 0.0093, P.concrete[1]);
    f.flat(f.b.g, u - 0.021, v - 0.014, u + 0.021, v + 0.014, y + 0.0112, P.winDay);
  });
}

/** Roof or balcony planter with two shrubs. */
export function roofPlanter(lot: Lot, u: number, y: number, v: number): void {
  const { f } = lot;
  if (!lived(lot)) return;
  detail(f, () => {
    f.rbox(f.b.s, u - 0.032, v - 0.012, u + 0.032, v + 0.012, y, 0.0132, P.wood, { top: rgb('#4d3a28') });
    f.dome(f.b.s, u - 0.015, y + 0.0132, v, 0.012, pick(SHRUBS, lot.r(601)), 5, 2, 1.1);
    f.dome(f.b.s, u + 0.015, y + 0.0132, v, 0.01, pick(SHRUBS, lot.r(602)), 5, 2, 1.1);
  });
}

/** Firewood stack; `alongU` sets its long axis, the pale log ends face `end` (+1 / -1) across it. */
export function woodpile(lot: Lot, u: number, y: number, v: number, alongU: boolean, end: 1 | -1): void {
  const { f } = lot;
  const log = rgb('#6e4f33'), cut = rgb('#c9a372');
  detail(f, () => {
    const sz = (l: number, d: number): [number, number] => (alongU ? [l, d] : [d, l]);
    const [a, b] = sz(0.07, 0.028), [c, d] = sz(0.048, 0.025);
    f.box(f.b.s, u, y, v, a, 0.0175, b, log);
    f.box(f.b.s, u, y + 0.0175, v, c, 0.0162, d, shade(log, 1.1));
    const nu = alongU ? 0 : end, nv = alongU ? end : 0;
    const cu = u + nu * 0.014, cv = v + nv * 0.014;
    for (const t of [-0.023, 0, 0.023]) f.face(f.b.s, cu, cv, nu, nv, t - 0.0065, t + 0.0065, y + 0.003, y + 0.015, cut, 0, 0.0014);
  });
}

/** Two posts, a line and the day's washing. */
export function washingLine(lot: Lot, u0: number, u1: number, v: number, y = 0.008): void {
  const { f } = lot;
  if (!lived(lot)) return;
  const cloth = [rgb('#e9e6dd'), rgb('#7f9cc0'), rgb('#c4604c'), rgb('#d9c27a')];
  detail(f, () => {
    f.box(f.b.s, u0, y, v, 0.007, 0.064, 0.007, P.wood);
    f.box(f.b.s, u1, y, v, 0.007, 0.064, 0.007, P.wood);
    f.rbox(f.b.s, u0, v - 0.0012, u1, v + 0.0012, y + 0.056, 0.0025, rgb('#d8d2c4'));
    for (let i = 0; i < 3; i++) {
      const c = u0 + ((i + 0.7) / 3.4) * (u1 - u0);
      const col = pick(cloth, lot.r(603 + i));
      const drop = 0.02 + lot.r(606 + i) * 0.012;
      f.face(f.b.s, c, v, 0, 1, -0.013, 0.013, y + 0.057 - drop, y + 0.057, col, 0, 0.0022);
      f.face(f.b.s, c, v, 0, -1, -0.013, 0.013, y + 0.057 - drop, y + 0.057, col, 0, 0.0022);
    }
  });
}

/** Small pavement table with two stools. */
export function pavementTable(lot: Lot, u: number, y: number, v: number, top: RGB): void {
  const { f } = lot;
  if (!lived(lot)) return;
  detail(f, () => {
    f.box(f.b.m, u, y, v, 0.006, 0.0225, 0.006, P.steelDark);
    f.box(f.b.s, u, y + 0.0225, v, 0.028, 0.0045, 0.028, top);
    f.box(f.b.s, u - 0.026, y, v, 0.012, 0.0145, 0.012, P.wood);
    f.box(f.b.s, u + 0.026, y, v, 0.012, 0.0145, 0.012, P.wood);
  });
}

/** Barrel with a crate beside it (along u). */
export function barrelAndCrate(lot: Lot, u: number, y: number, v: number): void {
  const { f } = lot;
  if (!lived(lot)) return;
  detail(f, () => {
    f.cyl(f.b.s, u, y, v, 0.0135, 0.031, P.wood, 6, 0.0125, shade(P.wood, 1.2));
    f.box(f.b.s, u + 0.032, y, v, 0.027, 0.024, 0.027, P.woodLight, { top: shade(P.woodLight, 1.14) });
  });
}


/* ------------------------------------------------------------------------------------------ */
/* Backs, sides and back yards, near view only. Shared with the other home / shop files.        */
/* Salts 630-669.                                                                              */
/* ------------------------------------------------------------------------------------------ */

/** A back or side door standing proud of the wall, with a lintel and a stone step. `y0` is its sill. */
export function backDoor(lot: Lot, w: Wall, t: number, y0: number, leaf: RGB, lintel: RGB = P.limestone[1]): void {
  const { f } = lot;
  detail(f, () => {
    wallBox(f, f.b.s, w, t - 0.018, t + 0.018, y0, y0 + 0.058, -0.001, 0.0125, leaf);
    wallBox(f, f.b.s, w, t - 0.026, t + 0.026, y0 + 0.06, y0 + 0.07, -0.001, 0.022, lintel, shade(lintel, 1.08));
    wallBox(f, f.b.s, w, t - 0.025, t + 0.025, y0, y0 + 0.007, 0.013, 0.03, P.concrete[2]);
  });
}

/** The working side of a wall: a full-height rain pipe at one end and a meter box low down. */
export function wallServices(lot: Lot, w: Wall, y0: number, y1: number, end: 1 | -1 = 1): void {
  const { f } = lot;
  if (y1 - y0 < 0.06 || w.w < 0.12) return;
  detail(f, () => {
    const t = end * (w.w / 2 - 0.016);
    wallBox(f, f.b.m, w, t - 0.0045, t + 0.0045, y0, y1, -0.001, 0.015, P.steelDark);
    wallBox(f, f.b.m, w, -t - 0.012, -t + 0.012, y0 + 0.02, y0 + 0.046, -0.001, 0.0135, AC_BODY);
  });
}

/**
 * The delivery side of a shop, market or office: a ribbed roller door under a canopy, wall coolers, rain pipes
 * and a few goods stacked against the wall. Stays within 0.045 of the wall, so it fits the narrow rear margin.
 */
export function loadingBay(lot: Lot, w: Wall, y0: number, o: { goods?: boolean; canopy?: RGB; coolers?: boolean; pipeTop?: number } = {}): void {
  const { f } = lot;
  if (!lived(lot) || w.w < 0.3) return;
  const t = (lot.r(647) - 0.5) * Math.max(0, w.w - 0.34);
  const canopy = o.canopy ?? P.steelDark;
  detail(f, () => {
    wallBox(f, f.b.m, w, t - 0.045, t + 0.045, y0, y0 + 0.064, -0.001, 0.0125, P.concrete[2]);
    for (const k of [0, 1, 2]) wallPane(f, f.b.m, w, t - 0.042, t + 0.042, y0 + 0.013 + k * 0.018, y0 + 0.016 + k * 0.018, 0.0142, P.steelDark);
    wallBox(f, f.b.s, w, t - 0.056, t + 0.056, y0 + 0.07, y0 + 0.078, -0.001, 0.034, canopy, shade(canopy, 1.2));
    if (o.coolers ?? lot.era >= 4) {
      for (const c of [t - 0.028, t + 0.028]) {
        wallBox(f, f.b.m, w, c - 0.017, c + 0.017, y0 + 0.094, y0 + 0.118, -0.001, 0.018, AC_BODY);
        wallPane(f, f.b.m, w, c - 0.009, c + 0.009, y0 + 0.099, y0 + 0.113, 0.0195, P.steelDark);
      }
    }
    if (o.goods) {
      const side = t > 0 ? -1 : 1;
      const c = t + side * 0.08;
      wallBox(f, f.b.s, w, c - 0.02, c + 0.02, y0, y0 + 0.0306, 0.002, 0.038, P.woodLight, shade(P.woodLight, 1.14));
      wallBox(f, f.b.s, w, c - 0.012, c + 0.014, y0 + 0.0306, y0 + 0.052, 0.006, 0.032, P.wood, shade(P.wood, 1.2));
      wallBox(f, f.b.s, w, c + side * 0.034 - 0.012, c + side * 0.034 + 0.012, y0, y0 + 0.0226, 0.002, 0.03, P.wood, shade(P.wood, 1.2));
    }
    const top = (o.pipeTop ?? y0 + 0.14) - 0.0017;
    for (const e of [-w.w / 2 + 0.014, w.w / 2 - 0.014]) wallBox(f, f.b.m, w, e - 0.0045, e + 0.0045, y0, top, -0.001, 0.0173, P.steelDark);
  });
}

/** Flat pilasters standing on the bay lines of a wall (`bays` must match the wall's windows). */
export function pilasters(lot: Lot, w: Wall, y0: number, y1: number, bays: number, col: RGB, half = 0.007): void {
  const { f } = lot;
  if (y1 - y0 < 0.05) return;
  detail(f, () => {
    for (let i = 0; i <= bays; i++) {
      // 2.5 mm short of the corner, so no pilaster face lies in the plane of the next wall
      const c = Math.max(-w.w / 2 + half + 0.0025, Math.min(w.w / 2 - half - 0.0025, -w.w / 2 + (i / bays) * w.w));
      wallBox(f, f.b.s, w, c - half, c + half, y0, y1, -0.001, 0.0095, col, shade(col, 1.08));
    }
  });
}

/** Where a back door goes along a wall of width `w`: somewhere off centre, clear of both ends. */
export function rear0(lot: Lot, w: number): number {
  return (lot.r(633) - 0.5) * Math.max(0, w - 0.14);
}

/** The back of a house or block: a back door off centre, a rain pipe and a meter box. `eave` is the wall top. */
export function dressRear(lot: Lot, w: Wall, eave: number, o: { y0?: number; leaf?: RGB } = {}): void {
  if (!lived(lot) || w.w < 0.18) return;
  const y0 = o.y0 ?? 0.008;
  const t = rear0(lot, w.w);
  backDoor(lot, w, t, y0, o.leaf ?? pick(DOORS, lot.r(634)));
  wallServices(lot, w, y0, eave - 0.012, t >= 0 ? 1 : -1);
}

const YARD_SOIL = rgb('#6b4a32');
const YARD_LEAF = rgb('#5c9a42');
const SHED_WOOD: RGB[] = ['#8a6a4a', '#6f7f6a', '#7d5a46', '#8d877a'].map(rgb);
const SHED_ROOF: RGB[] = ['#5a4a40', '#4f5862', '#8a4a38'].map(rgb);
const BIN_COLS: RGB[] = ['#3f6b45', '#3a4c6b', '#4a4d52', '#7a4a30'].map(rgb);

export type YardProp = 'shed' | 'bins' | 'bike' | 'patio' | 'veg' | 'wood' | 'wash' | 'barrels' | 'coop' | 'jars' | 'butt' | 'planters';

/** What people of each age keep out the back. */
export function yardKinds(era: number): YardProp[] {
  if (era <= 1) return ['wood', 'coop', 'barrels', 'veg', 'wash'];
  if (era === 2) return ['jars', 'veg', 'wash', 'wood', 'coop'];
  if (era === 3) return ['shed', 'veg', 'wash', 'butt', 'wood', 'barrels'];
  if (era === 4) return ['shed', 'wash', 'bins', 'patio', 'veg', 'bike'];
  return ['patio', 'planters', 'bike', 'bins', 'butt'];
}

/** One yard object inside a `w` x `d` patch centred on (u, v). Everything stays under 0.075 tall. */
export function yardProp(lot: Lot, kind: YardProp, u: number, v: number, w: number, d: number, salt: number, y = 0.008): void {
  const { f } = lot;
  if (!lived(lot) || w < 0.05 || d < 0.04) return;
  const s = f.b.s;
  const k = (n: number): number => hash01(lot.tx * 29 + salt, lot.ty * 31 + n, 631);
  detail(f, () => {
    switch (kind) {
      case 'shed': {
        const hw = Math.min(0.045, w / 2 - 0.006), hd = Math.min(0.034, d / 2 - 0.006);
        if (hw < 0.025 || hd < 0.018) return;
        const wood = pick(SHED_WOOD, k(1));
        f.rbox(s, u - hw, v - hd, u + hw, v + hd, y, 0.05, wood);
        f.rbox(s, u - hw - 0.006, v - hd - 0.006, u + hw + 0.006, v + hd + 0.006, y + 0.05, 0.008, pick(SHED_ROOF, k(2)));
        f.face(s, u - hw * 0.35, v + hd, 0, 1, -0.012, 0.012, y, y + 0.038, shade(wood, 0.62), 0, 0.0025);
        break;
      }
      case 'bins': {
        for (const [i, du] of [[0, -0.018], [1, 0.018]] as const) {
          const c = pick(BIN_COLS, k(3 + i));
          f.box(s, u + du, y, v, 0.026, 0.03, 0.026, c);
          f.box(s, u + du, y + 0.031, v, 0.03, 0.006, 0.03, shade(c, 1.25));
        }
        break;
      }
      case 'bike': {
        const frame = pick([rgb('#b8382f'), rgb('#2f6f8f'), rgb('#26282b'), rgb('#c99a2e')], k(5));
        for (const du of [-0.021, 0.021]) {
          for (const nv of [1, -1] as const) {
            f.face(s, u + du, v, 0, nv, -0.013, 0.013, y + 0.001, y + 0.027, P.steelDark, 0, 0.0016);
            f.face(s, u + du, v, 0, nv, -0.0065, 0.0065, y + 0.0075, y + 0.0205, P.concrete[2], 0, 0.003);
          }
        }
        f.box(s, u, y + 0.02, v, 0.044, 0.005, 0.004, frame);
        f.box(s, u - 0.008, y + 0.025, v, 0.005, 0.012, 0.004, frame);
        f.box(s, u + 0.021, y + 0.027, v, 0.004, 0.014, 0.016, P.steelDark);
        break;
      }
      case 'patio': {
        const hw = Math.min(0.062, w / 2 - 0.004), hd = Math.min(0.048, d / 2 - 0.004);
        f.rbox(s, u - hw, v - hd, u + hw, v + hd, y, 0.0045, P.limestone[1]);
        f.box(f.b.m, u, y + 0.0045, v, 0.006, 0.022, 0.006, P.steelDark);
        f.box(s, u, y + 0.0265, v, 0.03, 0.0045, 0.03, P.concrete[2]);
        for (const du of [-1, 1]) {
          const cu = u + du * Math.min(0.028, hw - 0.008);
          f.box(s, cu, y + 0.0045, v, 0.014, 0.015, 0.016, P.woodLight);
          f.box(s, cu + du * 0.008, y + 0.0195, v, 0.003, 0.016, 0.016, P.woodLight);
        }
        break;
      }
      case 'veg': {
        const hw = Math.min(0.065, w / 2 - 0.006), hd = Math.min(0.045, d / 2 - 0.004);
        f.rbox(s, u - hw, v - hd, u + hw, v + hd, y, 0.008, YARD_SOIL);
        for (let i = 0; i < 3; i++) {
          const cu = u - hw + ((i + 0.5) / 3) * hw * 2;
          f.rbox(s, cu - 0.008, v - hd + 0.006, cu + 0.008, v + hd - 0.006, y + 0.008, 0.012, shade(YARD_LEAF, 0.8 + 0.2 * i), { top: shade(YARD_LEAF, 1.05 + 0.15 * i) });
        }
        break;
      }
      case 'wood':
        woodpile(lot, u, y, v, true, k(6) < 0.5 ? 1 : -1);
        break;
      case 'wash': {
        const hw = Math.min(0.075, w / 2 - 0.004);
        if (hw > 0.035) washingLine(lot, u - hw, u + hw, v, y);
        break;
      }
      case 'barrels':
        barrelAndCrate(lot, u - 0.016, y, v);
        break;
      case 'coop': {
        const hw = Math.min(0.03, w / 2 - 0.02), hd = Math.min(0.024, d / 2 - 0.006);
        if (hw < 0.015 || hd < 0.012) return;
        f.rbox(s, u - hw - 0.016, v - hd, u + hw - 0.016, v + hd, y, 0.03, P.wood);
        f.gable(s, u - 0.016, y + 0.03, v, hw * 2 + 0.008, hd * 2 + 0.006, 0.018, P.thatch, true, 0.003);
        for (let i = 0; i < 2; i++) {
          const hu = u + hw + 0.004 + i * 0.008, hv = v - 0.012 + i * 0.022;
          const c = k(7 + i) < 0.5 ? P.white : rgb('#a0623a');
          f.box(s, hu, y, hv, 0.013, 0.011, 0.01, c);
          f.box(s, hu + 0.006, y + 0.008, hv, 0.006, 0.01, 0.006, c);
        }
        break;
      }
      case 'jars': {
        for (let i = 0; i < 3; i++) {
          const ju = u - 0.026 + i * 0.025, jv = v + (i === 1 ? 0.012 : -0.006);
          const h = 0.028 + k(8 + i) * 0.012;
          f.cyl(s, ju, y, jv, 0.012, h, shade(P.terracottaDark, 0.95 + i * 0.12), 6, 0.006, P.terracottaDark);
        }
        break;
      }
      case 'butt': {
        f.cyl(s, u, y, v, 0.021, 0.042, P.wood, 8, 0.019, rgb('#3a5a6a'));
        f.cyl(s, u, y + 0.01, v, 0.022, 0.005, P.steelDark, 8, 0.022, P.steelDark);
        break;
      }
      default: {
        for (let i = 0; i < 2; i++) {
          const pu = u + (i ? 0.027 : -0.027);
          f.box(s, pu, y, v, 0.034, 0.018, 0.03, P.concrete[2], { top: YARD_SOIL });
          f.dome(s, pu, y + 0.018, v, 0.016, pick(SHRUBS, k(11 + i)), 5, 2, 1.2);
        }
      }
    }
  });
}

/**
 * Fills the strip behind (or beside) a building with a row of yard objects suited to its age. Nothing is built
 * on a strip too thin to hold anything; neighbouring lots start the list at different places.
 */
export function backYard(lot: Lot, u0: number, v0: number, u1: number, v1: number, o: { era?: number; max?: number; y?: number; salt?: number; kinds?: YardProp[] } = {}): void {
  const width = u1 - u0, depth = v1 - v0;
  if (!lived(lot) || width < 0.12 || depth < 0.05) return;
  const salt = o.salt ?? 0;
  const kinds = o.kinds ?? yardKinds(o.era ?? lot.era);
  const n = Math.max(1, Math.min(o.max ?? 4, Math.floor(width / 0.16)));
  const step = width / n;
  const start = Math.floor(hash01(lot.tx + salt, lot.ty, 632) * kinds.length);
  for (let i = 0; i < n; i++) {
    yardProp(lot, kinds[(start + i) % kinds.length], u0 + (i + 0.5) * step, (v0 + v1) / 2, step, depth, salt * 7 + i, o.y ?? 0.008);
  }
}

/* ---------------- M1 non-flat roof crowns (local Frame coords, core silhouette in lodFar) ---------------- */


function mansardPenthouse(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  wall: RGB,
  trim: RGB,
  roofCol: RGB,
  lit: number,
  seed: number,
  boarded: boolean
): void {
  const du = u1 - u0, dv = v1 - v0;
  if (du < 0.14 || dv < 0.14) return;
  const my = mansard(f, u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, y, 0.072, roofCol, boarded ? 0 : lit, seed);
  if (du >= 0.34 && dv >= 0.34) {
    const pu0 = u0 + du * 0.22, pu1 = u1 - du * 0.22, pv0 = v0 + dv * 0.22, pv1 = v1 - dv * 0.22;
    const ph = FLOOR_H * 0.65;
    f.rbox(f.b.s, pu0, pv0, pu1, pv1, my + 0.002, ph, wall, { top: trim });
    windowsAround(f, pu0, pv0, pu1, pv1, [my + 0.002 + ph * 0.22], seed + 7, {
      winH: FLOOR_H * 0.38,
      lit: boarded ? 0 : lit,
      noFloors: true,
      sill: null,
    });
    pitchedRoof(f, pu0, pv0, pu1, pv1, my + 0.002 + ph, Math.min(0.055, (pv1 - pv0) * 0.22), roofCol, {
      kind: 'hip',
      overhang: 0.012,
      trim,
    });
  }
  if (!boarded && du > 0.24 && dv > 0.24) {
    chimneyStack(f, u1 - 0.055, v0 + 0.06, y + 0.045, 0.065, P.bricks[0], 0.03);
  }
}

function vaultedAtriumCrown(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  trim: RGB,
  frameCol: RGB,
  lit: number,
  boarded: boolean
): void {
  const du = u1 - u0, dv = v1 - v0;
  if (du < 0.18 || dv < 0.18) return;
  const ins = Math.max(0.035, Math.min(du, dv) * 0.16);
  const au0 = u0 + ins, au1 = u1 - ins, av0 = v0 + ins, av1 = v1 - ins;
  if (au1 - au0 < 0.1 || av1 - av0 < 0.1) return;
  const cy = y + 0.003;
  f.rbox(f.b.s, au0, av0, au1, av1, cy, 0.024, trim);
  const gCol = boarded ? rgb('#232a33') : MUTED_GLASS;
  const gEmis = lit > 0 && !boarded ? 2.52 : 0;
  const sy = cy + 0.024;
  if (au1 - au0 >= av1 - av0) {
    const rise = Math.min(0.085, (av1 - av0) * 0.3);
    f.barrelU(f.b.g, au0 + 0.01, au1 - 0.01, av0 + 0.01, av1 - 0.01, sy, rise, gCol, 8, gEmis, frameCol);
    detail(f, () => {
      for (const frac of [0.25, 0.5, 0.75]) {
        const ru = au0 + 0.01 + frac * (au1 - au0 - 0.02);
        barrelRibU(f, f.b.m, ru - 0.005, ru + 0.005, av0 + 0.01, av1 - 0.01, sy, rise, frameCol, 8);
      }
    });
  } else {
    const rise = Math.min(0.085, (au1 - au0) * 0.3);
    f.barrelV(f.b.g, au0 + 0.01, au1 - 0.01, av0 + 0.01, av1 - 0.01, sy, rise, gCol, 8, gEmis, frameCol);
    detail(f, () => {
      for (const frac of [0.25, 0.5, 0.75]) {
        const rv = av0 + 0.01 + frac * (av1 - av0 - 0.02);
        barrelRibV(f, f.b.m, au0 + 0.01, au1 - 0.01, rv - 0.005, rv + 0.005, sy, rise, frameCol, 8);
      }
    });
  }
}

function pitchedGableCrown(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  wall: RGB,
  trim: RGB,
  roofCol: RGB,
  lit: number,
  seed: number,
  boarded: boolean,
  clipped = false
): void {
  const du = u1 - u0, dv = v1 - v0;
  if (du < 0.14 || dv < 0.14) return;
  const h = Math.min(0.13, Math.min(du, dv) * 0.28);
  const kind = clipped ? 'clipped_gable' : du > dv * 1.15 ? 'gable' : 'hip';
  pitchedRoof(f, u0, v0, u1, v1, y, h, roofCol, {
    kind,
    ridgeU: du >= dv,
    overhang: 0.014,
    gableWall: wall,
    trim,
    dormers: du >= 0.38 && dv >= 0.32 ? 2 : 0,
    lit: boarded ? 0 : lit,
    seed,
    chimney: !boarded && du >= 0.28 && dv >= 0.28,
  });
}

function steppedPergolaCrown(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  wall: RGB,
  trim: RGB,
  woodCol: RGB,
  lit: number,
  boarded: boolean
): void {
  const du = u1 - u0, dv = v1 - v0;
  if (du < 0.18 || dv < 0.18) return;
  const deckY = y + 0.003;
  f.rbox(f.b.s, u0 + 0.025, v0 + 0.025, u1 - 0.025, v1 - 0.025, deckY, 0.008, trim);
  const baseY = deckY + 0.008;
  if (du >= 0.24 && dv >= 0.24) {
    const pv1 = v0 + dv * 0.48;
    const pu0 = u0 + 0.04, pu1 = u1 - 0.04, pv0 = v0 + 0.035;
    const ph = FLOOR_H * 0.85;
    f.rbox(f.b.s, pu0, pv0, pu1, pv1, baseY, ph, wall);
    windowsAround(f, pu0, pv0, pu1, pv1, [baseY + ph * 0.22], Math.round((u0 + v0) * 100), {
      winH: FLOOR_H * 0.44,
      lit: boarded ? 0 : lit,
      noFloors: true,
      sill: null,
    }, [0, 1, 3]);
    f.rbox(f.b.s, pu0 - 0.01, pv0 - 0.01, pu1 + 0.01, pv1 + 0.012, baseY + ph, 0.01, shade(trim, 0.9));
    // Timber pergola framing front terrace
    const gv0 = v0 + dv * 0.52, gv1 = v1 - 0.042;
    const gu0 = u0 + 0.045, gu1 = u1 - 0.045;
    if (gv1 - gv0 > 0.06 && gu1 - gu0 > 0.1) {
      const postH = FLOOR_H * 0.68;
      const strH = 0.008;
      for (const pu of [gu0 + 0.008, gu1 - 0.008]) {
        for (const pv of [gv0 + 0.008, gv1 - 0.008]) {
          f.box(f.b.s, pu, baseY, pv, 0.012, postH, 0.012, woodCol);
        }
        f.rbox(f.b.s, pu - 0.006, gv0, pu + 0.006, gv1, baseY + postH, strH, woodCol);
      }
      for (let b = 0; b < 4; b++) {
        const bv = gv0 + 0.008 + (b / 3) * (gv1 - gv0 - 0.016);
        f.rbox(f.b.s, gu0, bv - 0.006, gu1, bv + 0.006, baseY + postH + strH, 0.009, woodCol);
      }
      if (!boarded) {
        f.rbox(f.b.s, gu0 + 0.02, gv1 - 0.024, gu1 - 0.02, gv1 - 0.004, baseY, 0.016, shade(woodCol, 0.85), { top: P.hedge });
        if (lit > 0) {
          const bv2 = gv0 + 0.008 + (2 / 3) * (gv1 - gv0 - 0.016);
          const ly = baseY + postH + strH + 0.009;
          detail(f, () => {
            for (const lu of [gu0 + (gu1 - gu0) * 0.3, gu0 + (gu1 - gu0) * 0.7]) {
              f.box(f.b.e, lu, ly, bv2, 0.012, 0.009, 0.008, rgb('#ffd890'), { e: 2.80 });
            }
          });
          farOnly(f, () => {
            f.flat(f.b.e, (gu0 + gu1) / 2 - 0.015, bv2 - 0.004, (gu0 + gu1) / 2 + 0.015, bv2 + 0.004, ly + 0.002, rgb('#ffd890'), 2.80);
          });
        }
      }
    }
  } else if (!boarded) {
    const seed = Math.abs(Math.round((u0 * 37 + v0 * 53 + y * 19) * 100));
    roofClutter(f, u0, v0, u1, v1, baseY, seed, { wall, lit: boarded ? 0 : lit, boarded, use: 'office' });
  }
}

function gabledMechPenthouse(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  wall: RGB,
  trim: RGB,
  roofCol: RGB,
  lit: number,
  boarded: boolean,
  beaconTop = false
): void {
  const du = u1 - u0, dv = v1 - v0;
  if (du < 0.16 || dv < 0.16) return;
  const pw = Math.max(0.11, du * 0.54), pd = Math.max(0.11, dv * 0.50);
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  const pu0 = um - pw / 2, pu1 = um + pw / 2, pv0 = vm - pd / 2, pv1 = vm + pd / 2;
  const baseY = y + 0.003;
  const ph = FLOOR_H * 0.82;
  f.rbox(f.b.s, pu0, pv0, pu1, pv1, baseY, ph, wall);
  f.face(f.b.s, um, pv1, 0, 1, -pw * 0.34, pw * 0.34, baseY + ph * 0.22, baseY + ph * 0.72, P.steelDark, 0, 0.003);
  f.face(f.b.s, pu1, vm, 1, 0, -pd * 0.34, pd * 0.34, baseY + ph * 0.22, baseY + ph * 0.72, P.steelDark, 0, 0.003);
  const rTop = pitchedRoof(f, pu0, pv0, pu1, pv1, baseY + ph, Math.min(0.06, pd * 0.26), roofCol, {
    kind: 'gable',
    ridgeU: pw >= pd,
    overhang: 0.012,
    gableWall: trim,
    trim,
  });
  if (beaconTop && !boarded && lit > 0) beacon(f, um, vm, rTop, 0.045);
}

const CROWN_GLASS_SPANDREL = rgb('#3a444d');
const CROWN_GLASS_MULLION = rgb('#cfd6dc');
const CROWN_GLASS_BASE = rgb('#86a2b4');
const CROWN_GLASS_TOP = rgb('#c3d6e0');
const CROWN_GLASS_BOT = rgb('#667f93');

function glassCrownTower(
  lot: Lot,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  floors: number,
  crownKind: 'vault' | 'pergola' | 'slope' | 'mech' | 'skylight',
  o: { boarded?: boolean; lit?: number; seed?: number; needle?: boolean } = {}
): number {
  const f = lot.f;
  const s = f.b.s;
  const boarded = !!o.boarded;
  const lit = boarded ? 0 : o.lit ?? lot.lit;
  const seed = o.seed ?? lot.tx * 37 + lot.ty;
  const baseTint = tintCol(lot, CROWN_GLASS_BASE, 170, 0.8);
  const h = floors * FLOOR_H + 0.03;
  f.rbox(s, u0, v0, u1, v1, y, h, boarded ? rgb('#232a33') : CROWN_GLASS_SPANDREL, { top: FLAT_ROOF[2] });
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, y, 0.03, shade(P.concrete[1], 0.8));
  const ys = rowYs(y, floors, FLOOR_H, 0.036);
  const rowCol = (r: number, rows: number): RGB => {
    if (boarded) return rgb('#232a33');
    const tt = r / Math.max(1, rows - 1);
    if (tt > 0.78) return mix(baseTint, CROWN_GLASS_TOP, Math.min(1, (tt - 0.78) / 0.22) * 0.9);
    if (tt < 0.18) return mix(CROWN_GLASS_BOT, baseTint, tt / 0.18);
    return baseTint;
  };
  for (let d = 0; d < 4; d++) {
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    const bays = Math.max(2, Math.round(width / 0.1));
    windowRows(f, u0, v0, u1, v1, d, ys, seed, { bays, wFrac: 0.84, winH: FLOOR_H * 0.7, lit, glass: true, rowCol, office: true });
    if (!boarded) {
      const [nu, nv] = SIDE_N[d];
      const cu = d === 1 ? u1 : d === 3 ? u0 : (u0 + u1) / 2;
      const cv = d === 0 ? v1 : d === 2 ? v0 : (v0 + v1) / 2;
      const bw = width / bays;
      // near-only, like the curtain tower's: sub-pixel lines at wide zoom read as moire stripes
      detail(f, () => {
        for (let i = 0; i <= bays; i++) {
          const c = -width / 2 + i * bw;
          f.face(s, cu, cv, nu, nv, c - 0.0035, c + 0.0035, y + 0.03, y + h - 0.013, CROWN_GLASS_MULLION, 0, 0.0075);
        }
      });
    }
  }
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, y + h - 0.012, 0.016, P.concrete[2]);
  const cy = y + h;
  const um = (u0 + u1) / 2;
  if (crownKind === 'slope') {
    const sh = Math.min(0.11, (v1 - v0) * 0.26);
    const ins = 0.018;
    const a0 = u0 + ins, a1 = u1 - ins, b0 = v0 + ins, b1 = v1 - ins;
    const gCol = boarded ? rgb('#232a33') : MUTED_GLASS;
    const gEmis = lit > 0 && !boarded ? 2.52 : 0;
    f.quad(s, [a1, cy + 0.003, b0], [a0, cy + 0.003, b0], [a0, cy + 0.003 + sh, b0], [a1, cy + 0.003 + sh, b0], P.steelDark);
    f.tri(s, [a1, cy + 0.003, b1], [a1, cy + 0.003, b0], [a1, cy + 0.003 + sh, b0], P.steel);
    f.tri(s, [a0, cy + 0.003, b0], [a0, cy + 0.003, b1], [a0, cy + 0.003 + sh, b0], P.steel);
    f.quad(f.b.g, [a0, cy + 0.003, b1], [a1, cy + 0.003, b1], [a1, cy + 0.003 + sh, b0], [a0, cy + 0.003 + sh, b0], gCol, gEmis);
    if (!boarded && lit > 0 && (floors >= 10 || o.needle)) beacon(f, um, b0 + 0.03, cy + 0.003 + sh, o.needle ? 0.18 : 0.06);
    return cy + 0.003 + sh;
  }
  parapet(f, u0, v0, u1, v1, cy, 0.026, 0.015, P.concrete[2]);
  if (crownKind === 'vault') {
    vaultedAtriumCrown(f, u0, v0, u1, v1, cy, P.concrete[1], P.steelDark, lit, boarded);
    if (!boarded && lit > 0 && (floors >= 10 || o.needle)) beacon(f, u1 - 0.04, v0 + 0.04, cy, o.needle ? 0.22 : 0.07);
  } else if (crownKind === 'pergola') {
    steppedPergolaCrown(f, u0, v0, u1, v1, cy, P.concrete[1], P.steel, P.woodLight, lit, boarded);
    if (!boarded && lit > 0 && (floors >= 10 || o.needle)) beacon(f, um, v0 + 0.05, cy + 0.011 + FLOOR_H * 0.85 + 0.01, o.needle ? 0.18 : 0.06);
  } else if (crownKind === 'skylight') {
    const sw = (u1 - u0) * 0.52, sd = (v1 - v0) * 0.52;
    const vm = (v0 + v1) / 2;
    f.rbox(f.b.m, um - sw / 2, vm - sd / 2, um + sw / 2, vm + sd / 2, cy + 0.003, 0.012, P.steelDark);
    f.rbox(f.b.g, um - sw * 0.44, vm - sd * 0.44, um + sw * 0.44, vm + sd * 0.44, cy + 0.015, 0.02, boarded ? rgb('#232a33') : MUTED_GLASS, { e: lit > 0 && !boarded ? 2.48 : 0 });
  } else {
    gabledMechPenthouse(f, u0, v0, u1, v1, cy, P.concrete[1], P.steel, SLATE, lit, boarded, floors >= 10 || !!o.needle);
  }
  return cy;
}

/** What a house variant exposes to the shared finishing pass. */
interface HouseFront {
  /** Main street wall (gutter, downpipe, corner stones). */
  w: Wall;
  eave: number;
  trim: RGB;
  /** Window rows to trim, ground floor first. */
  rows: [Wall, WinRow, ((t: number) => boolean)?][];
  /** Lantern positions: wall, tangent, height. */
  lamps?: [Wall, number, number][];
  /** Door hood where the variant has none: wall, tangent, door head. */
  hood?: [Wall, number, number];
  /** Downpipe position on `w`; omit for none. */
  pipe?: number;
}

/**
 * Age and level dressing for a house front. Level 1 gets sills (shutters on old timber houses), level 2
 * adds shutters, a door lantern and rainwater goods, level 3 adds flower boxes and masonry ornament.
 * Boarded houses stay bare.
 */
/* ------------------------------------------------------------------------------------------ */
/* Roof accents: the street slope of a house is most of what the player sees                   */
/* ------------------------------------------------------------------------------------------ */

/**
 * A gable rising out of the street-side slope of a pitched roof (ridge along u), with an attic window and
 * bargeboards. `vEave`/`yEave` is the eave edge of that slope and `run`/`rise` its pitch, so the valleys lie
 * exactly on the main roof. Near-only and always below the main ridge.
 */
function frontGable(lot: Lot, uc: number, halfW: number, gr: number, o: { vEave: number; yEave: number; run: number; rise: number; wall: RGB; roof: RGB; trim: RGB }): void {
  if (!lived(lot)) return;
  const { f } = lot;
  const s = f.b.s;
  detail(f, () => {
    const at = (v: number): number => o.yEave + o.rise * ((o.vEave - v) / o.run);
    const vw = o.vEave - 0.006, vo = o.vEave + 0.006;
    const yw = at(vw), yo = at(vo);
    const apex = yw + gr;
    const vBack = o.vEave - ((apex - o.yEave) * o.run) / o.rise;
    const l = uc - halfW, r = uc + halfW, ol = l - 0.01, orr = r + 0.01;
    f.tri(s, [l, yw, vw], [r, yw, vw], [uc, apex - 0.004, vw], o.wall);
    f.tri(s, [ol, yo, vo], [uc, apex + 0.004, vo], [uc, apex + 0.004, vBack], shade(o.roof, 0.9));
    f.tri(s, [uc, apex + 0.004, vo], [orr, yo, vo], [uc, apex + 0.004, vBack], shade(o.roof, 1.08));
    // bargeboards along the rake
    f.quad(s, [ol, yo, vo], [ol + 0.014, yo, vo], [uc, apex - 0.008, vo], [uc, apex + 0.004, vo], o.trim);
    f.quad(s, [orr - 0.014, yo, vo], [orr, yo, vo], [uc, apex + 0.004, vo], [uc, apex - 0.008, vo], o.trim);
    const wy = yw + gr * 0.16;
    f.face(s, uc, vw, 0, 1, -halfW * 0.36, halfW * 0.36, wy - 0.004, wy + gr * 0.4 + 0.004, o.trim, 0, 0.0025);
    f.face(f.b.g, uc, vw, 0, 1, -halfW * 0.26, halfW * 0.26, wy, wy + gr * 0.4, P.winDay, 0, 0.0045);
  });
}

/** Half-timbering on a street gable: attic window, king post, collar beam and two struts. */
function gableTimbers(lot: Lot, uc: number, v: number, y: number, halfW: number, h: number, timber: RGB): void {
  if (!lived(lot)) return;
  const { f } = lot;
  const s = f.b.s;
  detail(f, () => {
    const beam = y + h * 0.2;
    const halfAt = (yy: number): number => halfW * (1 - (yy - y) / h);
    const bw = halfAt(beam + 0.012) - 0.012;
    f.face(s, uc, v, 0, 1, -bw, bw, beam, beam + 0.012, timber, 0, 0.0055);
    const wy = beam + 0.022, wh = h * 0.24;
    f.face(s, uc, v, 0, 1, -0.034, 0.034, wy - 0.008, wy + wh + 0.008, timber, 0, 0.004);
    f.face(f.b.g, uc, v, 0, 1, -0.024, 0.024, wy, wy + wh, P.winDay, 0, 0.007);
    f.face(s, uc, v, 0, 1, -0.004, 0.004, wy + wh + 0.008, y + h * 0.82, timber, 0, 0.0055);
    for (const e of [-1, 1]) {
      const a = e * halfW * 0.56, b = e * halfW * 0.16;
      const lo = beam + 0.012, hi = y + h * 0.56;
      const q: [number, number, number][] = [[uc + a - 0.008, lo, v + 0.0046], [uc + a + 0.008, lo, v + 0.0046], [uc + b + 0.008, hi, v + 0.0046], [uc + b - 0.008, hi, v + 0.0046]];
      f.quad(s, q[0], q[1], q[2], q[3], timber);
    }
  });
}

function dressHouse(lot: Lot, h: HouseFront): void {
  const { level, era, style, r } = lot;
  if (!lived(lot)) return;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const old = style === 'medieval' || era <= 2;
  const paint = wc(old ? pick([P.timber, P.wood, DOORS[1], DOORS[2]], r(614)) : pick(DOORS, r(614)));
  const ys = h.rows.map(([, row]) => row.y);
  const lowest = Math.min(...ys), highest = Math.max(...ys);
  for (const [w, row, skip] of h.rows) {
    windowTrim(lot, w, row, {
      sill: row.y === lowest ? h.trim : undefined,
      shutters: level >= 2 || old ? paint : undefined,
      boxes: level >= 3 && row.y === highest,
      key: level >= 3 && style === 'classical' && !old && row.y === lowest ? wc(P.limestone[2]) : undefined,
      skip,
    });
  }
  if (level >= 2) {
    if (h.hood) doorHood(lot, h.hood[0], h.hood[1], h.hood[2], old ? wc(P.timber) : h.trim);
    for (const [w, t, y] of h.lamps ?? []) wallLantern(lot, w, t, y);
    if (!old) {
      eaveGutter(lot, h.w, h.eave);
      if (h.pipe !== undefined) drainpipe(lot, h.w, h.pipe, 0.008, h.eave - 0.0115);
    }
  }
  if (level >= 3 && !old) {
    if (style === 'classical') quoins(lot, h.w, 0.04, h.eave - 0.03, wc(P.limestone[2]));
    else if (style === 'brick' || era === 4) brickCourse(lot, h.w, h.eave - 0.024, wc(shade(P.bricks[2], 0.82)));
  }
}

function buildHouse(lot: Lot): void {
  const { f, hu, hv, style, era, level, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn));
  if (!boarded) {
    fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.028, wc(style === 'medieval' ? P.timber : P.woodLight), 0.16);
  }
  // Cap detached house footprint so wide/deep lots keep visible green lawns & front/side gardens instead of barracks slabs
  const capW = Math.min((hu - 0.1) * 2, 0.78);
  const capD = Math.min((hv - 0.13) * 2, 0.64);
  const u0 = -capW / 2, u1 = capW / 2;
  const v1 = Math.min(hv - 0.15, capD / 2), v0 = v1 - capD;
  // Front stone walkway (ends short of front fence rail at hv - 0.03)
  f.rbox(s, -0.04, v1, 0.04, hv - 0.036, 0.008, 0.006, wc(P.paving));

  // AD5: one of several house types per style (was one massing per style)
  const hv2 = r(160);
  const suburban = style !== 'medieval' && era > 2 && style !== 'glass' && era < 5;
  const modern = !(style === 'medieval' || era <= 2) && (style === 'glass' || era >= 5);
  const avoidFront: [number, number][] = [[-0.045, 0.045]];
  const addAvoid = (span: [number, number] | null): void => {
    if (span) avoidFront.push(span);
  };
  if ((style === 'medieval' || era <= 2) && hv2 < 0.45) {
    jettiedHouse(lot, u0, v0, u1, v1);
  } else if (suburban && hv2 < 0.2) {
    crossGableHouse(lot, u0, v0, u1, v1);
  } else if (suburban && hv2 < 0.38) {
    addAvoid(foursquareHouse(lot, u0, v0, u1, v1));
  } else if (suburban && hv2 < 0.54) {
    addAvoid(bungalowHouse(lot, u0, v0, u1, v1));
  } else if (suburban && hv2 < 0.7) {
    duplexHouse(lot, u0, v0, u1, v1);
  } else if (suburban && style === 'classical' && hv2 < 0.86) {
    mediterraneanHouse(lot, u0, v0, u1, v1);
  } else if (suburban && hv2 < 0.86) {
    // AD5 round 4: Victorian and Dutch-colonial (non-classical streets; classical gets Victorian below)
    if (hv2 < 0.79) queenAnneHouse(lot, u0, v0, u1, v1);
    else gambrelHouse(lot, u0, v0, u1, v1);
  } else if (suburban && style === 'classical' && hv2 < 0.90) {
    queenAnneHouse(lot, u0, v0, u1, v1);
  } else if (suburban && style === 'classical' && hv2 < 0.95) {
    gambrelHouse(lot, u0, v0, u1, v1);
  } else if (modern && hv2 < 0.34) {
    addAvoid(boxStackHouse(lot, u0, v0, u1, v1));
  } else if (modern && hv2 < 0.67) {
    addAvoid(shedRoofHouse(lot, u0, v0, u1, v1));
  } else if (modern && hv2 < 0.84) {
    addAvoid(aFrameHouse(lot, u0, v0, u1, v1));
  } else if (style === 'medieval' || era <= 2) {
    const wall = wc(pick(P.stucco, r(1)));
    const roof = wc(era === 1 ? P.thatch : terracottaRoof(lot));
    const timber = wc(P.timber);
    const h = FLOOR_H * (level >= 2 ? 1.55 : 1.15);
    const bodyBase = 0.008;
    const pTop = plinth(f, u0, v0, u1, v1, bodyBase, 0.024, wc(P.concrete[3]), 0.004);
    f.rbox(s, u0, v0, u1, v1, bodyBase, h, wall, { top: roof });
    // Timber bressummer beam + corner framing posts (clear of plinth & eave collar)
    band(f, u0, v0, u1, v1, bodyBase + h * 0.56, 0.012, 0.005, timber);
    const postH = Math.max(0.02, bodyBase + h - 0.005 - pTop);
    for (const [pu, pv] of [[u0 + 0.004, v0 + 0.004], [u1 - 0.004, v0 + 0.004], [u0 + 0.004, v1 - 0.004], [u1 - 0.004, v1 - 0.004]]) {
      f.box(s, pu, pTop, pv, 0.014, postH, 0.014, timber);
    }
    // Front door & step
    f.rbox(s, -0.035, v1 - 0.002, 0.035, v1 + 0.024, bodyBase, 0.014, wc(P.concrete[2]));
    f.face(s, 0, v1, 0, 1, -0.024, 0.024, pTop, pTop + 0.056, wc(P.door), 0, 0.004);
    const winYs = level >= 2 ? [pTop + 0.006, bodyBase + h * 0.62] : [pTop + 0.006];
    windowsAround(f, u0, v0, u1, v1, winYs, lot.tx * 97 + lot.ty, { bays: 2, lit: boarded ? 0 : lit, wFrac: 0.42, winH: FLOOR_H * 0.44 });
    pitchedRoof(f, u0, v0, u1, v1, bodyBase + h, 0.11, roof, {
      kind: 'gable',
      ridgeU: true,
      overhang: 0.024,
      gableWall: wall,
      trim: timber,
      dormers: level >= 2 ? 1 : 0,
      lit: boarded ? 0 : lit,
      seed: lot.tx * 97 + lot.ty,
      chimney: { u: u1 - 0.08, v: v0 + 0.07, col: wc(P.bricks[0]) },
    });
    // a cross gable breaks up the street slope (over the door when there is no dormer in the way)
    frontGable(lot, level >= 2 ? (u0 + u1) / 2 - 0.2 : 0, 0.085, 0.075, {
      vEave: v1 + 0.024, yEave: bodyBase + h + 0.014, run: (v1 - v0) / 2 + 0.024, rise: 0.11, wall, roof, trim: timber,
    });
    dressRear(lot, wallOf(u0, v0, u1, v1, 2), bodyBase + h);
    const w = wallOf(u0, v0, u1, v1);
    dressHouse(lot, {
      w,
      eave: bodyBase + h,
      trim: timber,
      rows: winYs.map((y) => [w, { y, bays: 2, wFrac: 0.42, winH: FLOOR_H * 0.44 }]),
      hood: [w, 0 - (u0 + u1) / 2, pTop + 0.056],
      lamps: [[w, 0.038 - (u0 + u1) / 2, pTop + 0.03]],
    });
    if (level >= 2 && !boarded) timberBraces(lot, w, pTop + 0.004, bodyBase + h * 0.56, timber);
    if (!boarded) {
      // Timber lintel over the cottage door + raised kitchen herb bed beside the front walk
      detail(f, () => {
        f.box(s, 0, pTop + 0.058, v1 + 0.004, 0.062, 0.009, 0.01, timber);
        if (u1 - 0.06 > 0.14) {
          const hu0 = 0.09, hu1 = Math.min(u1 - 0.03, 0.25);
          f.rbox(s, hu0, v1 + 0.018, hu1, v1 + 0.056, bodyBase, 0.011, timber, { top: wc(rgb('#52402b')) });
          f.dome(s, (hu0 + hu1) / 2 - 0.026, bodyBase + 0.011, v1 + 0.037, 0.014, wc(SHRUBS[0]), 5, 2, 0.85);
          f.dome(s, (hu0 + hu1) / 2 + 0.026, bodyBase + 0.011, v1 + 0.037, 0.013, wc(SHRUBS[2]), 5, 2, 0.85);
        }
      });
    }
  } else if (style === 'glass' || era >= 5) {
    // Cantilevered modernist pavilion with muted charcoal photovoltaic array
    const wall = wc(pick(P.modern, r(2)));
    const trim = wc(P.woodLight);
    const h1 = FLOOR_H * 1.1;
    const base = 0.008;
    const pTop = plinth(f, u0, v0, u1 - 0.06, v1, base, 0.022, wc(P.concrete[2]), 0.004);
    f.rbox(s, u0, v0, u1 - 0.06, v1, base, h1, wall, { top: trim });
    const upY = base + h1;
    dressRear(lot, wallOf(u0, v0, u1 - 0.06, v1, 2), upY);
    const upH = FLOOR_H * 0.95;
    f.rbox(s, u0 + 0.04, v0 + 0.02, u1 + 0.01, v1 - 0.02, upY, upH, trim, { top: wc(FLAT_ROOF[0]) });
    // Front door & dark-steel framed modern glass strip
    f.face(s, u1 - 0.085, v1, 0, 1, -0.022, 0.022, pTop, pTop + 0.056, wc(P.door), 0, 0.004);
    f.face(f.b.g, 0, v1, 0, 1, u0 + 0.04, u1 - 0.12, pTop + 0.004, base + h1 * 0.84, boarded ? rgb('#232a33') : P.winDay, lit > 0 && !boarded ? 0.4 : 0, 0.005);
    for (const mu of [u0 + 0.04, (u0 + u1 - 0.08) / 2, u1 - 0.12]) {
      f.box(f.b.m, mu, pTop + 0.004, v1 + 0.003, 0.007, base + h1 * 0.84 - (pTop + 0.004), 0.007, P.steelDark);
    }
    windowsAround(f, u0 + 0.04, v0 + 0.02, u1 + 0.01, v1 - 0.02, [upY + 0.022], lot.tx * 67 + lot.ty, { bays: 2, lit: boarded ? 0 : lit, wFrac: 0.62 });
    const roofY = upY + upH;
    const mr = r(217);
    if (mr < 0.35) {
      parapet(f, u0 + 0.04, v0 + 0.02, u1 + 0.01, v1 - 0.02, roofY, 0.018, 0.012, wc(P.concrete[2]));
      // Opaque matte dark-slate photovoltaic array framed by slim steel rails (never dark-blue flat f.b.g pool)
      const pw = (u1 - 0.035) - (u0 + 0.075);
      const pd = (v1 - 0.075) - (v0 + 0.075);
      const su0 = u0 + 0.075 + pw * 0.12, su1 = u1 - 0.035 - pw * 0.12;
      const sv0 = v0 + 0.075 + pd * 0.14, sv1 = v1 - 0.075 - pd * 0.14;
      f.rbox(f.b.m, su0, sv0, su1, sv1, roofY + 0.002, 0.006, P.steel);
      f.rbox(s, su0 + 0.006, sv0 + 0.006, su1 - 0.006, sv1 - 0.006, roofY + 0.008, 0.006, boarded ? rgb('#363d44') : wc(rgb('#4c5968')));
      detail(f, () => {
        const top = roofY + 0.0145;
        const joint = (a0: number, c0: number, a1: number, c1: number): void => f.quad(f.b.m, [a0, top, c1], [a1, top, c1], [a1, top, c0], [a0, top, c0], P.steel);
        for (let k = 1; k < 4; k++) {
          const uu = su0 + (k / 4) * (su1 - su0);
          joint(uu - 0.003, sv0 + 0.008, uu + 0.003, sv1 - 0.008);
        }
        joint(su0 + 0.008, (sv0 + sv1) / 2 - 0.003, su1 - 0.008, (sv0 + sv1) / 2 + 0.003);
        // roof hatch and vent beside the array
        f.rbox(s, u0 + 0.065, sv1 - 0.07, u0 + 0.065 + pw * 0.09, sv1, roofY + 0.002, 0.016, wc(P.concrete[2]));
      });
    } else if (mr < 0.70) {
      // Sloped standing-seam shed roof with warm cedar fascia overhang
      parapet(f, u0 + 0.04, v0 + 0.02, u1 + 0.01, v1 - 0.02, roofY, 0.014, 0.012, wc(P.concrete[2]));
      const su0 = u0 + 0.06, su1 = u1 - 0.01, sv0 = v0 + 0.04, sv1 = v1 - 0.04;
      const yL = roofY + 0.014, yH = roofY + 0.062;
      const sCol = boarded ? rgb('#3d454c') : wc(rgb('#556473'));
      f.quad(s, [su0, yL, sv1], [su1, yL, sv1], [su1, yH, sv0], [su0, yH, sv0], sCol);
      f.quad(s, [su1, roofY + 0.002, sv0], [su0, roofY + 0.002, sv0], [su0, yH, sv0], [su1, yH, sv0], trim);
      f.tri(s, [su1, roofY + 0.002, sv1], [su1, roofY + 0.002, sv0], [su1, yH, sv0], shade(wall, 0.92));
      f.tri(s, [su0, roofY + 0.002, sv0], [su0, roofY + 0.002, sv1], [su0, yH, sv0], shade(wall, 0.92));
      detail(f, () => {
        const yAt = (v: number): number => yL + 0.003 + ((sv1 - v) / (sv1 - sv0)) * (yH - yL);
        const du = su1 - su0;
        for (const k of [0.16, 0.56]) {
          const a = su0 + du * k, b = a + du * 0.26, vF = sv1 - (sv1 - sv0) * 0.28, vB = sv0 + (sv1 - sv0) * 0.3;
          f.quad(f.b.g, [a, yAt(vF), vF], [b, yAt(vF), vF], [b, yAt(vB), vB], [a, yAt(vB), vB], P.winDay);
        }
      });
    } else {
      // Timber pergola roof terrace
      parapet(f, u0 + 0.04, v0 + 0.02, u1 + 0.01, v1 - 0.02, roofY, 0.016, 0.012, wc(P.concrete[2]));
      const deckY = roofY + 0.003;
      const pu0 = u0 + 0.07, pu1 = u1 - 0.02, pv0 = v0 + 0.05, pv1 = v1 - 0.05;
      f.rbox(s, pu0, pv0, pu1, pv1, deckY, 0.006, trim);
      const postH = FLOOR_H * 0.62;
      const strH = 0.008;
      for (const pu of [pu0 + 0.012, pu1 - 0.012]) {
        for (const pv of [pv0 + 0.012, pv1 - 0.012]) {
          f.box(s, pu, deckY + 0.006, pv, 0.01, postH, 0.01, trim);
        }
        f.rbox(s, pu - 0.005, pv0, pu + 0.005, pv1, deckY + 0.006 + postH, strH, trim);
      }
      for (let b = 0; b < 4; b++) {
        const bv = pv0 + 0.012 + (b / 3) * (pv1 - pv0 - 0.024);
        f.rbox(s, pu0, bv - 0.005, pu1, bv + 0.005, deckY + 0.006 + postH + strH, 0.009, trim);
      }
      if (!boarded) f.rbox(s, pu0 + 0.02, pv1 - 0.024, pu1 - 0.02, pv1 - 0.004, deckY + 0.006, 0.014, shade(trim, 0.85), { top: P.hedge });
    }
    if (!boarded) {
      const front = wallOf(u0, v0, u1 - 0.06, v1);
      if (level >= 2) {
        wallLantern(lot, wallOf(u0, v0, u1, v1), u1 - 0.048 - (u0 + u1) / 2, pTop + 0.034);
        acUnit(lot, wallOf(u0, v0, u1 - 0.06, v1, 3), 0.06, base + 0.045);
      }
      if (level >= 3) {
        roofPlanter(lot, front.cu - 0.1, 0.008, v1 + 0.03);
        satDish(lot, u1 - 0.05, roofY, v0 + 0.07);
      }
    }
  } else {
    // Classical / Brick suburban home with columned front porch, articulated roof & driveway
    const wall = wc(pick(style === 'brick' ? P.bricks : P.paint, r(3)));
    const roof = wc(pick(P.roofTiles, r(4)));
    const trim = wc(P.white);
    const floors = level >= 3 ? 2 : 1;
    const bu1 = u1 - 0.05, bv1 = v1 - 0.04;
    const topY = windowedBlock(f, u0, v0, bu1, bv1, 0.008, floors, {
      wall,
      trim,
      roof,
      bayW: 0.16,
      lit,
      boarded,
      cornice: false,
      parapet: false,
      entrance: false,
    }, lot.tx * 73 + lot.ty);
    pitchedRoof(f, u0, v0, bu1, bv1, topY, 0.14, roof, {
      kind: r(5) > 0.68 ? 'clipped_gable' : r(5) > 0.35 ? 'hip' : 'gable',
      ridgeU: true,
      overhang: 0.032,
      gableWall: wall,
      trim,
      dormers: floors >= 2 ? 2 : bu1 - u0 > 0.44 ? 1 : 0,
      lit: boarded ? 0 : lit,
      seed: lot.tx * 73 + lot.ty,
      chimney: { u: bu1 - 0.07, v: v0 + 0.06, col: wc(P.bricks[0]) },
    });
    frontGable(lot, (u0 + bu1) / 2 - (floors >= 2 || bu1 - u0 <= 0.44 ? 0 : 0.2), 0.08, 0.085, {
      vEave: bv1 + 0.032, yEave: topY + 0.014, run: (bv1 - v0) / 2 + 0.032, rise: 0.14, wall, roof, trim,
    });
    dressRear(lot, wallOf(u0, v0, bu1, bv1, 2), topY);
    // Front door & grounded porch with supporting columns, 2-step stair & sloped porch canopy
    const pu0 = u0 + 0.06, pu1 = u1 - 0.1;
    const porchFloorTop = 0.028;
    const porchRoofY = 0.008 + FLOOR_H * 0.85;
    f.rbox(s, pu0, bv1, pu1, v1 + 0.03, 0.008, 0.02, wc(P.limestone[1]));
    f.rbox(s, (pu0 + pu1) / 2 - 0.045, v1 + 0.03, (pu0 + pu1) / 2 + 0.045, v1 + 0.052, 0.008, 0.011, wc(P.limestone[2]));
    f.face(s, (pu0 + pu1) / 2, bv1, 0, 1, -0.022, 0.022, porchFloorTop, porchFloorTop + 0.056, wc(P.door), 0, 0.008);
    const colH = porchRoofY - porchFloorTop;
    for (const cu of [pu0 + 0.015, (pu0 + pu1) / 2, pu1 - 0.015]) {
      f.box(s, cu, porchFloorTop, v1 + 0.018, 0.014, colH, 0.014, trim);
    }
    // Sloped lean-to porch roof (eave at v1 + 0.042, ledger at bv1 + 0.012)
    const prU0 = pu0 - 0.008, prU1 = pu1 + 0.008, prV0 = bv1 + 0.012, prV1 = v1 + 0.044;
    const prYLo = porchRoofY, prYHi = porchRoofY + 0.032;
    f.quad(s, [prU0, prYLo, prV1], [prU1, prYLo, prV1], [prU1, prYHi, prV0], [prU0, prYHi, prV0], shade(roof, 1.05));
    f.tri(s, [prU1, prYLo, prV1], [prU1, prYLo, prV0], [prU1, prYHi, prV0], trim);
    f.tri(s, [prU0, prYLo, prV0], [prU0, prYLo, prV1], [prU0, prYHi, prV0], trim);
    f.rbox(s, prU0, prV1 - 0.008, prU1, prV1, prYLo - 0.008, 0.008, trim);
    if (!boarded && r(6) > 0.35) {
      pad(f, u1 - 0.085, v1 - 0.075, u1 + 0.005, v1 + 0.035, wc(P.paving), 0.008, 0.006);
      car(f, u1 - 0.04, v1 - 0.02, false, pick(P.cars, r(7)), 0.014);
      avoidFront.push([u1 - 0.09, u1 + 0.01]);
    }
    const w = wallOf(u0, v0, bu1, bv1);
    const dt = (pu0 + pu1) / 2 - w.cu;
    const bays = Math.max(1, Math.round((bu1 - u0) / 0.16));
    const rows: HouseFront['rows'] = [[w, { y: 0.04, bays }, (t) => Math.abs(t - dt) < 0.05]];
    if (floors >= 2) rows.push([w, { y: 0.138, bays }]);
    dressHouse(lot, { w, eave: topY, trim, rows, lamps: [[w, dt + 0.036, porchFloorTop + 0.036]], pipe: -w.w / 2 + 0.008 });
  }
  const oldAge = style === 'medieval' || era <= 2;
  if (!boarded) {
    // the back yard: what a household of this age keeps behind the house (the rear tree keeps its corner)
    const treeBack = hu > 0.6 || hv - v1 > 0.16;
    backYard(lot, -hu + 0.05, -hv + 0.045, treeBack ? hu - 0.17 : hu - 0.05, v0 - 0.034, { era: modern ? 5 : oldAge ? Math.min(2, era) : Math.max(3, era) });
    if (oldAge && r(611) < 0.6) woodpile(lot, -hu + 0.064, 0.008, -hv + 0.3 + r(612) * 0.08, false, -1);
    // Place front-corner and rear/side yard trees cleanly outside the capped house footprint
    const frontTreeU = Math.min(-hu + 0.09, u0 - 0.04);
    f.tree(Math.max(-hu + 0.08, frontTreeU), hv - 0.09, 0.48, r(8));
    if (hu > 0.6 || hv - v1 > 0.16) {
      f.tree(hu - 0.09, -hv + 0.09, 0.50, r(9), r(10) > 0.7);
    }
    if (style !== 'glass' && lot.era > 2) gardenBeds(lot, u0 + 0.02, u1 - 0.02, v1 + 0.065, (u0 + u1) / 2 - 0.02, avoidFront);
  }
}

/** Old-town / early-era half-timbered house with a jettied (overhanging) upper storey and street gable. */
function jettiedHouse(lot: Lot, u0: number, v0: number, u1: number, v1: number): void {
  const { f, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const oldTown = lot.district === 'oldtown';
  const ground = wc(pick(oldTown ? P.oldTown : P.stucco, r(171)));
  const upper = wc(mix(pick(P.stucco, r(172)), P.white, 0.35));
  const timber = wc(P.timber);
  const roof = wc(lot.era === 1 && !oldTown ? P.thatch : pick(P.oldTownRoof, r(173)));
  const seed = lot.tx * 97 + lot.ty;
  const y0 = 0.008;
  const h1 = FLOOR_H * 1.02, h2 = FLOOR_H * 0.98;
  const gv1 = v1 - 0.02;
  const pTop = plinth(f, u0, v0, u1, gv1, y0, 0.022, wc(P.concrete[3]), 0.004);
  f.rbox(s, u0, v0, u1, gv1, y0, h1, ground);
  // jetty: upper storey oversails the front by 0.02 and the sides by 0.012, on a timber bressummer
  const ju0 = u0 - 0.012, ju1 = u1 + 0.012;
  const y1 = y0 + h1;
  f.rbox(s, ju0, v0, ju1, v1, y1, 0.014, timber);
  f.rbox(s, ju0, v0, ju1, v1, y1 + 0.014, h2, upper);
  dressRear(lot, wallOf(u0, v0, u1, gv1, 2), y0 + h1);
  windowsAround(f, u0, v0, u1, gv1, [pTop + 0.008], seed, { bays: 2, lit: boarded ? 0 : lit, wFrac: 0.42, winH: FLOOR_H * 0.44 }, [1, 2, 3]);
  windowRows(f, u0, v0, u1, gv1, 0, [pTop + 0.008], seed, { bays: 3, lit: boarded ? 0 : lit, wFrac: 0.45, winH: FLOOR_H * 0.44 });
  windowsAround(f, ju0, v0, ju1, v1, [y1 + 0.03], seed + 3, { bays: 2, lit: boarded ? 0 : lit, wFrac: 0.4, winH: FLOOR_H * 0.42 });
  // door (centre bay of the ground floor is a door, not a window: draw it proud of the pane)
  f.face(s, 0, gv1, 0, 1, -0.022, 0.022, pTop, pTop + 0.06, wc(pick(DOORS, r(174))), 0, 0.006);
  const gw = wallOf(u0, v0, u1, gv1);
  const dt = -gw.cu;
  dressHouse(lot, {
    w: gw,
    eave: y1,
    trim: timber,
    rows: [
      [gw, { y: pTop + 0.008, bays: 3, wFrac: 0.45, winH: FLOOR_H * 0.44 }, (t) => Math.abs(t - dt) < 0.06],
      [wallOf(ju0, v0, ju1, v1), { y: y1 + 0.03, bays: 2, wFrac: 0.4, winH: FLOOR_H * 0.42 }],
    ],
    hood: [gw, dt, pTop + 0.06],
    lamps: [[gw, dt + 0.036, pTop + 0.032]],
  });
  if (lot.level >= 2 && !boarded) timberBraces(lot, wallOf(ju0, v0, ju1, v1), y1 + 0.016, y1 + 0.012 + h2, timber);
  // close studding on the upper storey (near-only)
  detail(f, () => {
    const n = Math.max(4, Math.round((ju1 - ju0) / 0.05));
    for (let k = 0; k <= n; k++) {
      const t = -((ju1 - ju0) / 2) + (k / n) * (ju1 - ju0);
      f.face(s, (ju0 + ju1) / 2, v1, 0, 1, t - 0.004, t + 0.004, y1 + 0.016, y1 + 0.014 + h2 - 0.002, timber, 0, 0.0025);
    }
  });
  pitchedRoof(f, ju0, v0, ju1, v1, y1 + 0.014 + h2, 0.14, roof, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.022,
    gableWall: upper,
    trim: timber,
    lit: boarded ? 0 : lit,
    seed,
    chimney: { u: ju1 - 0.06, v: v0 + 0.07, col: wc(P.bricks[0]) },
  });
  gableTimbers(lot, (ju0 + ju1) / 2, v1, y1 + 0.014 + h2 + 0.008, (ju1 - ju0) / 2 - 0.012, 0.132, timber);
  if (!boarded && lot.level >= 2) {
    detail(f, () => {
      // eyebrow dormer on the long side slope
      const du = ju1 + 0.022 - (ju0 + ju1) / 2;
      const dU = ju1 - (ju1 - ju0) * 0.22;
      const dY = y1 + 0.014 + h2 + 0.014 + 0.14 * ((ju1 + 0.022 - dU) / du) - 0.02;
      const dv = (v0 + v1) / 2 + 0.03;
      f.box(s, dU, dY, dv, 0.064, 0.05, 0.07, upper);
      f.gable(s, dU, dY + 0.05, dv, 0.064, 0.07, 0.028, roof, true, 0.008);
      f.face(f.b.g, dU + 0.032, dv, 1, 0, -0.022, 0.022, dY + 0.018, dY + 0.042, P.winDay, 0, 0.003);
    });
  }
}

/** Suburban L-plan cottage: side-gabled main range + street-facing gable wing with a bay window. */
function crossGableHouse(lot: Lot, u0: number, v0: number, u1: number, v1: number): void {
  const { f, r, lit, abandoned, damaged, style, level } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const wall = wc(pick(style === 'brick' ? P.bricks : r(175) < 0.5 ? PASTEL_ROW : P.paint, r(176)));
  const roof = wc(pick(P.roofTiles, r(177)));
  const trim = wc(P.white);
  const fl = level >= 3 ? 2 : 1;
  const seed = lot.tx * 61 + lot.ty;
  const flip = r(178) < 0.5;
  const vm = v0 + (v1 - v0) * 0.52;
  const topM = windowedBlock(f, u0, v0, u1, vm, 0.008, fl, { wall, trim, roof, bayW: 0.16, lit, boarded, cornice: false, parapet: false, entrance: false, clutter: false }, seed);
  dressRear(lot, wallOf(u0, v0, u1, vm, 2), topM);
  const ww = (u1 - u0) * 0.42;
  const wu0 = flip ? u1 - ww : u0 + 0.003, wu1 = flip ? u1 - 0.003 : u0 + ww;
  const topW = windowedBlock(f, wu0, vm + 0.002, wu1, v1, 0.008, fl, { wall, trim, roof, bayW: 0.14, lit, boarded, cornice: false, parapet: false, entrance: false, clutter: false, blind: [2] }, seed + 3);
  pitchedRoof(f, u0, v0, u1, vm, topM, 0.11, roof, {
    kind: 'gable', ridgeU: true, overhang: 0.022, gableWall: wall, trim, dormers: fl >= 2 ? 0 : 1, lit: boarded ? 0 : lit, seed,
    chimney: { u: flip ? u0 + 0.07 : u1 - 0.07, v: v0 + 0.06, col: wc(P.bricks[0]) },
  });
  pitchedRoof(f, wu0, vm + 0.002, wu1, v1, topW, 0.09, roof, { kind: 'gable', ridgeU: false, overhang: 0.018, gableWall: wall, trim });
  // bay window on the gable wing
  if (!boarded && wu1 - wu0 > 0.2) bayStack(f, (wu0 + wu1) / 2, v1, 0.036, fl, (topW - 0.05) / fl, Math.min(0.16, (wu1 - wu0) * 0.6), 0.03, shade(wall, 0.97), trim, roof, lit, seed);
  // porch in the re-entrant corner: door on the main range + flat canopy on two posts
  const pa = flip ? u0 + 0.03 : wu1 + 0.02, pb = flip ? wu0 - 0.02 : u1 - 0.03;
  if (pb - pa > 0.1) {
    const pc = (pa + pb) / 2;
    f.face(s, pc, vm, 0, 1, -0.022, 0.022, 0.036, 0.094, wc(pick(DOORS, r(179))), 0, 0.005);
    f.rbox(s, pa, vm, pb, vm + 0.07, 0.008, 0.016, wc(P.limestone[1]));
    f.rbox(s, pa - 0.004, vm + 0.004, pb + 0.004, vm + 0.08, 0.008 + FLOOR_H * 0.85, 0.01, roof, { top: shade(roof, 1.06) });
    detail(f, () => {
      for (const cu of [pa + 0.012, pb - 0.012]) f.box(s, cu, 0.024, vm + 0.066, 0.012, FLOOR_H * 0.85 - 0.016, 0.012, trim);
    });
  }
  const w = wallOf(u0, v0, u1, vm);
  const dt = (pa + pb) / 2 - w.cu;
  const underWing = (t: number): boolean => w.cu + t > wu0 - 0.04 && w.cu + t < wu1 + 0.04;
  const bays = Math.max(1, Math.round((u1 - u0) / 0.16));
  const rows: HouseFront['rows'] = [[w, { y: 0.04, bays }, (t) => underWing(t) || Math.abs(t - dt) < 0.05]];
  if (fl >= 2) rows.push([w, { y: 0.138, bays }, underWing]);
  dressHouse(lot, { w, eave: topM, trim, rows, lamps: pb - pa > 0.1 ? [[w, dt + 0.036, 0.066]] : [], pipe: flip ? -w.w / 2 + 0.008 : w.w / 2 - 0.008 });
}

/** Two-storey hipped "foursquare" with a bay-window stack, attached garage and driveway. */
function foursquareHouse(lot: Lot, u0: number, v0: number, u1: number, v1: number): [number, number] | null {
  const { f, r, lit, abandoned, damaged, style } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const wall = wc(tintCol(lot, pick(style === 'brick' ? P.bricks : style === 'classical' ? P.stucco : P.paint, r(181)), 182));
  const roof = wc(pick(P.roofTiles, r(183)));
  const trim = wc(r(184) < 0.6 ? P.white : P.limestone[2]);
  const seed = lot.tx * 67 + lot.ty * 3;
  const gw = Math.min(0.2, (u1 - u0) * 0.32);
  const flip = r(185) < 0.5;
  const bu0 = flip ? u0 + gw + 0.004 : u0, bu1 = flip ? u1 : u1 - gw - 0.004;
  const bv1 = v1 - 0.03;
  const top = windowedBlock(f, bu0, v0, bu1, bv1, 0.008, 2, { wall, trim, roof, bayW: 0.15, lit, boarded, cornice: false, parapet: false, entrance: false, clutter: false }, seed);
  dressRear(lot, wallOf(bu0, v0, bu1, bv1, 2), top);
  pitchedRoof(f, bu0, v0, bu1, bv1, top, 0.1, roof, {
    kind: 'hip', overhang: 0.028, trim, dormers: 1, lit: boarded ? 0 : lit, seed, chimney: { u: (bu0 + bu1) / 2 + 0.06, v: v0 + 0.07, col: wc(P.bricks[0]) },
  });
  const bw = Math.min(0.15, (bu1 - bu0) * 0.38);
  const bc = flip ? bu1 - 0.03 - bw / 2 : bu0 + 0.03 + bw / 2;
  if (!boarded) bayStack(f, bc, bv1, 0.036, 2, (top - 0.06) / 2, bw, 0.032, shade(wall, 0.97), trim, roof, lit, seed);
  // front door + flat hood on brackets
  const dc = flip ? bu0 + (bu1 - bu0) * 0.32 : bu1 - (bu1 - bu0) * 0.32;
  f.face(s, dc, bv1, 0, 1, -0.022, 0.022, 0.036, 0.094, wc(pick(DOORS, r(186))), 0, 0.005);
  f.rbox(s, dc - 0.04, bv1, dc + 0.04, bv1 + 0.035, 0.1, 0.01, trim);
  f.rbox(s, dc - 0.04, bv1, dc + 0.04, bv1 + 0.04, 0.008, 0.014, wc(P.limestone[1]));
  // garage with its own low gable and a panelled door
  const gu0 = flip ? u0 : u1 - gw, gu1 = flip ? u0 + gw : u1;
  const gv0 = v0 + 0.12;
  const gh = FLOOR_H * 0.95;
  f.rbox(s, gu0, gv0, gu1, bv1, 0.008, gh, shade(wall, 0.96));
  pitchedRoof(f, gu0, gv0, gu1, bv1, 0.008 + gh, 0.06, roof, { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: shade(wall, 0.96), trim });
  f.face(s, (gu0 + gu1) / 2, bv1, 0, 1, -gw * 0.36, gw * 0.36, 0.01, 0.01 + gh * 0.72, wc(r(187) < 0.5 ? P.white : shade(trim, 0.9)), 0, 0.004);
  detail(f, () => {
    for (let k = 1; k < 4; k++) f.face(s, (gu0 + gu1) / 2, bv1, 0, 1, -gw * 0.36, gw * 0.36, 0.01 + k * gh * 0.18, 0.012 + k * gh * 0.18, shade(trim, 0.8), 0, 0.0055);
  });
  const w = wallOf(bu0, v0, bu1, bv1);
  const dt = dc - w.cu;
  const underBay = (t: number): boolean => Math.abs(w.cu + t - bc) < bw / 2 + 0.02;
  const bays = Math.max(1, Math.round((bu1 - bu0) / 0.15));
  dressHouse(lot, {
    w,
    eave: top,
    trim,
    rows: [[w, { y: 0.04, bays }, (t) => underBay(t) || Math.abs(t - dt) < 0.05], [w, { y: 0.138, bays }, underBay]],
    lamps: [[w, dt + 0.036, 0.066]],
    pipe: flip ? -w.w / 2 + 0.008 : w.w / 2 - 0.008,
  });
  if (!boarded) {
    pad(f, gu0 + 0.01, bv1, gu1 - 0.01, lot.hv - 0.036, wc(P.paving), 0.008, 0.004); // ends short of the fence rail (hv - 0.03)
    if (r(188) < 0.6) car(f, (gu0 + gu1) / 2, bv1 + 0.06, false, pick(P.cars, r(189)), 0.012);
    return [gu0 + 0.01, gu1 - 0.01];
  }
  return null;
}

/** Wide single-storey bungalow: low hip roof, full-width porch on posts, side carport with a car. */
function bungalowHouse(lot: Lot, u0: number, v0: number, u1: number, v1: number): [number, number] | null {
  const { f, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const wall = wc(tintCol(lot, pick(r(191) < 0.5 ? PASTEL_ROW : P.paint, r(192)), 193));
  const roof = wc(pick(P.roofTiles, r(194)));
  const trim = wc(P.white);
  const seed = lot.tx * 71 + lot.ty * 5;
  const cw = Math.min(0.17, (u1 - u0) * 0.26);
  const flip = r(195) < 0.5;
  const bu0 = flip ? u0 + cw + 0.01 : u0, bu1 = flip ? u1 : u1 - cw - 0.01;
  const bv0 = v0 + 0.02, bv1 = v1 - 0.06;
  const top = windowedBlock(f, bu0, bv0, bu1, bv1, 0.008, 1, { wall, trim, roof, bayW: 0.13, wFrac: 0.55, floorH: FLOOR_H * 1.05, lit, boarded, cornice: false, parapet: false, entrance: false, clutter: false }, seed);
  dressRear(lot, wallOf(bu0, bv0, bu1, bv1, 2), top);
  pitchedRoof(f, bu0, bv0, bu1, bv1, top, 0.07, roof, { kind: 'hip', overhang: 0.034, trim, lit: boarded ? 0 : lit, seed, chimney: { u: (bu0 + bu1) / 2, v: bv0 + 0.07, col: wc(P.bricks[2]) } });
  // full-width porch: deck, slab roof on posts, door
  const py = 0.008 + FLOOR_H * 0.82;
  f.rbox(s, bu0 + 0.02, bv1, bu1 - 0.02, bv1 + 0.07, 0.008, 0.014, wc(P.woodLight));
  f.rbox(s, bu0 + 0.016, bv1 + 0.003, bu1 - 0.016, bv1 + 0.076, py, 0.01, shade(roof, 0.95), { top: roof });
  f.face(s, (bu0 + bu1) / 2, bv1, 0, 1, -0.022, 0.022, 0.022, 0.08, wc(pick(DOORS, r(196))), 0, 0.008);
  detail(f, () => {
    const n = Math.max(2, Math.round((bu1 - bu0) / 0.16));
    for (let i = 0; i <= n; i++) f.box(s, bu0 + 0.03 + (i / n) * (bu1 - bu0 - 0.06), 0.022, bv1 + 0.064, 0.01, py - 0.022, 0.01, trim);
  });
  if (!boarded) {
    detail(f, () => {
      const c = (bu0 + bu1) / 2, vf = bv1 + 0.078, vb = bv1 + 0.01;
      const yb = py + 0.011, apex = yb + 0.045, g = 0.075;
      f.tri(s, [c - g, yb, vf], [c + g, yb, vf], [c, apex, vf], trim);
      f.quad(s, [c - g - 0.008, yb, vf + 0.006], [c, apex + 0.006, vf + 0.006], [c, apex + 0.006, vb], [c - g - 0.008, yb, vb], shade(roof, 0.9));
      f.quad(s, [c, apex + 0.006, vf + 0.006], [c + g + 0.008, yb, vf + 0.006], [c + g + 0.008, yb, vb], [c, apex + 0.006, vb], shade(roof, 1.08));
      f.face(s, c, vf, 0, 1, -0.018, 0.018, yb + 0.006, yb + 0.022, shade(wall, 0.9), 0, 0.003);
    });
  }
  const w = wallOf(bu0, bv0, bu1, bv1);
  dressHouse(lot, {
    w,
    eave: top,
    trim,
    rows: [[w, { y: 0.04, bays: Math.max(1, Math.round((bu1 - bu0) / 0.13)), wFrac: 0.55, winH: FLOOR_H * 1.05 * 0.62 }, (t) => Math.abs(t) < 0.05]],
    lamps: [[w, 0.036, 0.052]],
  });
  if (lot.level >= 2) pavementTable(lot, bu0 + 0.075, 0.022, bv1 + 0.034, trim);
  // carport: slab on four posts, car underneath
  const cu0 = flip ? u0 : u1 - cw, cu1 = flip ? u0 + cw : u1;
  f.rbox(s, cu0, bv0 + 0.1, cu1, v1, py + 0.004, 0.01, shade(trim, 0.9), { top: shade(roof, 0.9) });
  for (const pu of [cu0 + 0.01, cu1 - 0.01]) for (const pv of [bv0 + 0.11, v1 - 0.01]) f.box(s, pu, 0.008, pv, 0.01, py - 0.004, 0.01, trim);
  if (!boarded) {
    pad(f, cu0 + 0.004, bv0 + 0.1, cu1 - 0.004, lot.hv - 0.036, wc(P.paving), 0.008, 0.004);
    if (r(197) < 0.7) car(f, (cu0 + cu1) / 2, v1 - 0.06, false, pick(P.cars, r(198)), 0.014);
    return [cu0 + 0.004, cu1 - 0.004];
  }
  return null;
}

/** Classical / Mediterranean house: white stucco, terracotta hip roof, arched loggia and a belvedere tower. */
function mediterraneanHouse(lot: Lot, u0: number, v0: number, u1: number, v1: number): void {
  const { f, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const wall = wc(pick([P.stucco[3], P.stucco[0], P.stucco[5], P.marble[0]], r(201)));
  const roof = wc(pick(P.oldTownRoof, r(202)));
  const trim = wc(P.limestone[2]);
  const seed = lot.tx * 79 + lot.ty * 11;
  const bv1 = v1 - 0.03;
  const top = windowedBlock(f, u0, v0, u1, bv1, 0.008, 2, { wall, trim, roof, bayW: 0.15, wFrac: 0.4, lit, boarded, cornice: false, parapet: false, entrance: false, clutter: false }, seed);
  dressRear(lot, wallOf(u0, v0, u1, bv1, 2), top);
  pitchedRoof(f, u0, v0, u1, bv1, top, 0.075, roof, { kind: 'hip', overhang: 0.03, trim, lit: boarded ? 0 : lit, seed });
  // arched ground-floor loggia: three dark arches across the front (proud of the windows) with limestone pilasters
  const n = 3;
  const span = (u1 - u0) * 0.62;
  for (let i = 0; i < n; i++) {
    const tc = -span / 2 + ((i + 0.5) / n) * span;
    archFace(f, s, 0, bv1, 0, 1, tc, Math.min(0.04, span / n / 2 - 0.012), 0.036, 0.008 + FLOOR_H * 0.92, wc(shade(P.door, 1.25)), 0, 0.006, 6);
  }
  detail(f, () => {
    for (let i = 0; i <= n; i++) {
      const pu = -span / 2 + (i / n) * span;
      f.box(s, pu, 0.012, bv1 + 0.008, 0.014, FLOOR_H * 0.94, 0.012, trim);
    }
    if (!boarded && lit > 0) {
      f.box(f.b.e, 0, 0.008 + FLOOR_H * 0.72, bv1 + 0.009, 0.014, 0.014, 0.008, LAMP_ON, { e: 2.74 });
    }
    // Wrought-iron Juliet balcony rail at upper centre window
    f.rbox(f.b.m, -0.042, bv1 + 0.009, 0.042, bv1 + 0.02, 0.132, 0.004, P.steelDark);
    f.rbox(f.b.m, -0.042, bv1 + 0.016, 0.042, bv1 + 0.02, 0.136, 0.018, P.steelDark);
  });
  // belvedere tower at a back corner, one storey above the eaves
  const flip = r(203) < 0.5;
  const tw = Math.min(0.15, (u1 - u0) * 0.3);
  const tu0 = flip ? u1 - tw - 0.02 : u0 + 0.02, tu1 = tu0 + tw;
  const tv0 = v0 + 0.02, tv1 = tv0 + tw;
  const tTop = top + 0.075 + 0.03;
  f.rbox(s, tu0, tv0, tu1, tv1, top - 0.02, tTop - top + 0.02, wall);
  windowsAround(f, tu0, tv0, tu1, tv1, [tTop - FLOOR_H * 0.62], seed + 3, { bays: 1, wFrac: 0.5, winH: FLOOR_H * 0.45, lit: boarded ? 0 : lit }, [0, 1, 3]);
  pitchedRoof(f, tu0, tv0, tu1, tv1, tTop, 0.05, roof, { kind: 'hip', overhang: 0.016, trim });
  const w = wallOf(u0, v0, u1, bv1);
  dressHouse(lot, {
    w,
    eave: top,
    trim,
    rows: [[w, { y: 0.138, bays: Math.max(1, Math.round((u1 - u0) / 0.15)), wFrac: 0.4 }]],
    lamps: [[w, span / 6, 0.068]],
  });
  if (lot.level >= 2) roofPlanter(lot, u0 + 0.06, 0.008, bv1 + 0.032);
}

/** Semi-detached pair: two mirrored halves in different colours under one roof, bays at the outer ends. */
function duplexHouse(lot: Lot, u0: number, v0: number, u1: number, v1: number): void {
  const { f, r, lit, abandoned, damaged, style } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const pal = style === 'brick' ? P.bricks : PASTEL_ROW;
  const wallA = wc(pick(pal, r(205))), wallB = wc(pick(pal, (r(205) + 0.37) % 1));
  const roof = wc(pick(P.roofTiles, r(206)));
  const trim = wc(P.white);
  const seed = lot.tx * 83 + lot.ty * 13;
  const um = (u0 + u1) / 2;
  const bv1 = v1 - 0.04;
  const fl = lot.level >= 2 ? 2 : 1;
  const tA = windowedBlock(f, u0, v0, um - 0.006, bv1, 0.008, fl, { wall: wallA, trim, roof, bayW: 0.14, lit, boarded, blind: [1], cornice: false, parapet: false, entrance: false, clutter: false }, seed);
  windowedBlock(f, um + 0.006, v0, u1, bv1, 0.008, fl, { wall: wallB, trim, roof, bayW: 0.14, lit, boarded, blind: [3], cornice: false, parapet: false, entrance: false, clutter: false }, seed + 7);
  dressRear(lot, wallOf(u0, v0, um - 0.006, bv1, 2), tA);
  dressRear(lot, wallOf(um + 0.006, v0, u1, bv1, 2), tA);
  pitchedRoof(f, u0, v0, u1, bv1, tA, 0.1, roof, { kind: r(207) < 0.5 ? 'gable' : 'hip', ridgeU: true, overhang: 0.024, gableWall: shade(trim, 0.95), trim, dormers: 2, lit: boarded ? 0 : lit, seed, chimney: { u: um, v: (v0 + bv1) / 2 - 0.03, col: wc(P.bricks[0]) } });
  // doors side by side at the party wall, shared hood; bay windows at the outer ends
  for (const [dc, k] of [[um - 0.05, 0], [um + 0.05, 1]] as [number, number][]) {
    f.face(s, dc, bv1, 0, 1, -0.02, 0.02, 0.036, 0.092, wc(pick(DOORS, r(208 + k))), 0, 0.006);
  }
  f.rbox(s, um - 0.085, bv1, um + 0.085, bv1 + 0.034, 0.1, 0.01, shade(roof, 0.95), { top: roof });
  f.rbox(s, um - 0.085, bv1, um + 0.085, bv1 + 0.04, 0.008, 0.014, wc(P.limestone[1]));
  if (!boarded && um - u0 > 0.26) {
    const bw = Math.min(0.13, (um - u0) * 0.42);
    const fh = (tA - 0.05) / fl;
    bayStack(f, u0 + 0.03 + bw / 2, bv1, 0.036, fl, fh, bw, 0.028, shade(wallA, 0.97), trim, roof, lit, seed);
    bayStack(f, u1 - 0.03 - bw / 2, bv1, 0.036, fl, fh, bw, 0.028, shade(wallB, 0.97), trim, roof, lit, seed + 5);
  }
  const w = wallOf(u0, v0, u1, bv1);
  const rows: HouseFront['rows'] = [];
  const bayHalf = um - u0 > 0.26 ? Math.min(0.13, (um - u0) * 0.42) / 2 : -1;
  for (const [a, b] of [[u0, um - 0.006], [um + 0.006, u1]]) {
    const half = wallOf(a, v0, b, bv1);
    const bays = Math.max(1, Math.round((b - a) / 0.14));
    const underBay = (t: number): boolean => bayHalf > 0 && (Math.abs(half.cu + t - (u0 + 0.03 + bayHalf)) < bayHalf + 0.012 || Math.abs(half.cu + t - (u1 - 0.03 - bayHalf)) < bayHalf + 0.012);
    rows.push([half, { y: 0.04, bays }, (t) => underBay(t) || Math.abs(half.cu + t - um) < 0.09]);
    if (fl >= 2) rows.push([half, { y: 0.138, bays }, underBay]);
  }
  dressHouse(lot, { w, eave: tA, trim, rows, lamps: [[w, -0.096, 0.062], [w, 0.096, 0.062]], pipe: w.w / 2 - 0.008 });
}

/** Modern house: white render ground box with a timber-clad upper box cantilevered toward the street. */
function boxStackHouse(lot: Lot, u0: number, v0: number, u1: number, v1: number): [number, number] | null {
  const { f, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const render = wc(pick(P.modern, r(211)));
  const clad = wc(pick([rgb('#8a6a4a'), rgb('#a07a52'), rgb('#4a4440'), rgb('#6e5a48')], r(212)));
  const seed = lot.tx * 89 + lot.ty * 3;
  const flip = r(213) < 0.5;
  const h1 = FLOOR_H * 1.05, h2 = FLOOR_H * 0.98;
  const y0 = 0.008;
  // ground box
  const g0 = flip ? u0 + 0.1 : u0, g1 = flip ? u1 : u1 - 0.1;
  const pTop = plinth(f, g0, v0 + 0.02, g1, v1 - 0.06, y0, 0.016, wc(P.concrete[2]), 0.004);
  f.rbox(s, g0, v0 + 0.02, g1, v1 - 0.06, y0, h1, render, { top: wc(FLAT_ROOF[1]) });
  dressRear(lot, wallOf(g0, v0 + 0.02, g1, v1 - 0.06, 2), y0 + h1, { leaf: clad });
  windowRows(f, g0, v0 + 0.02, g1, v1 - 0.06, 0, [pTop + 0.004], seed, { bays: Math.max(2, Math.round((g1 - g0) / 0.12)), wFrac: 0.9, winH: h1 - 0.04, lit: boarded ? 0 : lit, glass: true, noFloors: true });
  windowsAround(f, g0, v0 + 0.02, g1, v1 - 0.06, [pTop + 0.01], seed + 1, { bays: 2, wFrac: 0.6, lit: boarded ? 0 : lit }, [1, 2, 3]);
  // upper timber box, shifted across and cantilevered 0.05 toward the street
  const a0 = flip ? u0 : u0 + 0.1, a1 = flip ? u1 - 0.1 : u1;
  const b0 = v0 + 0.08, b1 = v1 - 0.01;
  const y1 = y0 + h1;
  f.rbox(s, a0, b0, a1, b1, y1, h2, clad, { top: shade(FLAT_ROOF[0], 0.95) });
  windowRows(f, a0, b0, a1, b1, 0, [y1 + 0.015], seed + 2, { bays: 1, wFrac: 0.6, winH: h2 - 0.03, lit: boarded ? 0 : lit, glass: true, noFloors: true });
  windowsAround(f, a0, b0, a1, b1, [y1 + 0.02], seed + 3, { bays: 2, wFrac: 0.45, lit: boarded ? 0 : lit }, [1, 3]);
  const br = r(216);
  const topY = y1 + h2;
  if (br < 0.48) {
    parapet(f, a0, b0, a1, b1, topY, 0.012, 0.008, shade(clad, 0.85));
  } else if (br < 0.76) {
    // Raised glazed clerestory monitor + overhanging roof canopy
    const mu0 = a0 + 0.035, mu1 = a1 - 0.035, mv0 = b0 + 0.035, mv1 = b1 - 0.035;
    if (mu1 - mu0 > 0.08 && mv1 - mv0 > 0.06) {
      f.rbox(s, mu0, mv0, mu1, mv1, topY + 0.002, 0.038, render);
      for (const sd of [0, 2]) {
        windowRows(f, mu0, mv0, mu1, mv1, sd, [topY + 0.008], seed + 9, { bays: 2, wFrac: 0.72, winH: 0.024, lit: boarded ? 0 : lit * 0.65, glass: true, sill: null, noFloors: true });
      }
      f.rbox(s, mu0 - 0.012, mv0 - 0.012, mu1 + 0.012, mv1 + 0.012, topY + 0.04, 0.009, shade(clad, 0.85));
      detail(f, () => {
        const du = mu1 - mu0;
        for (const k of [0.14, 0.44]) f.rbox(f.b.g, mu0 + du * k, mv0 + 0.03, mu0 + du * (k + 0.2), mv1 - 0.03, topY + 0.049, 0.008, P.winDay);
        f.rbox(f.b.m, mu1 - du * 0.22, mv0 + 0.04, mu1 - du * 0.08, mv0 + 0.1, topY + 0.049, 0.018, P.steel);
      });
    } else {
      parapet(f, a0, b0, a1, b1, topY, 0.012, 0.008, shade(clad, 0.85));
    }
  } else {
    // Inward-sloping butterfly roof
    const bm = (b0 + b1) / 2;
    const yL = topY + 0.003, yH = yL + 0.038;
    const mCol = wc(rgb('#56788a'));
    f.quad(s, [a0, yH, b1], [a1, yH, b1], [a1, yL, bm], [a0, yL, bm], mCol);
    f.quad(s, [a0, yL, bm], [a1, yL, bm], [a1, yH, b0], [a0, yH, b0], shade(mCol, 0.92));
    f.tri(s, [a1, yL, b1], [a1, yL, bm], [a1, yH, b1], shade(clad, 0.94));
    f.tri(s, [a1, yL, bm], [a1, yL, b0], [a1, yH, b0], shade(clad, 0.94));
    f.tri(s, [a0, yL, bm], [a0, yL, b1], [a0, yH, b1], shade(clad, 0.9));
    f.tri(s, [a0, yL, b0], [a0, yL, bm], [a0, yH, b0], shade(clad, 0.9));
    // solar panels lying on the street half of the butterfly (near-only)
    detail(f, () => {
      const yAt = (v: number): number => yL + 0.004 + ((v - bm) / (b1 - bm)) * (yH - yL);
      const vF = b1 - (b1 - bm) * 0.18, vB = bm + (b1 - bm) * 0.22;
      const pw = (a1 - a0 - 0.1) / 3;
      for (let i = 0; i < 3; i++) {
        const a = a0 + 0.05 + i * pw, b = a + pw * 0.88;
        f.quad(s, [a, yAt(vF), vF], [b, yAt(vF), vF], [b, yAt(vB), vB], [a, yAt(vB), vB], rgb('#2f4a78'));
      }
    });
  }
  if (br < 0.48) {
    // roof terrace: timber deck with a planted strip inside the parapet
    groundRect(f, a0 + 0.03, b0 + 0.03, a1 - 0.03, b1 - 0.03, wc(P.woodLight), 1, topY + 0.002);
    cropBed(f, a0 + 0.05, b0 + 0.05, a0 + (a1 - a0) * 0.38, b1 - 0.05, wc(rgb('#7a5838')), rgb('#5c9a42'), 3, topY + 0.006);
  }
  detail(f, () => {
    // vertical board joints on the timber box
    const n = Math.max(4, Math.round((a1 - a0) / 0.03));
    for (let i = 1; i < n; i++) {
      const t = -(a1 - a0) / 2 + (i / n) * (a1 - a0);
      f.face(s, (a0 + a1) / 2, b1, 0, 1, t - 0.0015, t + 0.0015, y1 + 0.002, y1 + 0.012, shade(clad, 0.8), 0, 0.002);
    }
  });
  // Recessed cedar pivot front door + steel entry hood + stone step bridging to front walk
  f.face(s, 0, v1 - 0.06, 0, 1, -0.022, 0.022, pTop, pTop + 0.064, wc(P.wood), 0, 0.0068);
  detail(f, () => {
    f.rbox(f.b.m, -0.038, v1 - 0.056, 0.038, v1 - 0.026, pTop + 0.068, 0.007, P.steelDark);
    if (!boarded && lit > 0) {
      f.box(f.b.e, 0, pTop + 0.064, v1 - 0.044, 0.018, 0.004, 0.008, LAMP_ON, { e: 2.74 });
    }
  });
  if (!boarded) {
    f.rbox(s, -0.04, v1 - 0.058, 0.04, v1 - 0.002, y0, 0.006, wc(P.paving));
  }
  if (!boarded && lot.level >= 2) {
    // air-conditioner on the timber box, then a dish and a roof garden on the finest ones
    acUnit(lot, wallOf(a0, b0, a1, b1, flip ? 3 : 1), flip ? 0.07 : -0.07, y1 + 0.05);
    wallLantern(lot, wallOf(g0, v0 + 0.02, g1, v1 - 0.06), flip ? -(g1 - g0) / 2 + 0.014 : (g1 - g0) / 2 - 0.014, pTop + 0.05);
    if (lot.level >= 3) {
      if (br < 0.48) satDish(lot, a0 + 0.06, topY, b0 + 0.06);
      roofPlanter(lot, (g0 + g1) / 2 - 0.05, y1, v0 + 0.05);
      roofPlanter(lot, (g0 + g1) / 2 + 0.05, y1, v0 + 0.05);
    }
  }
  if (!boarded) {
    // driveway on the open side only (clear of the centre walkway)
    const du0 = flip ? u0 + 0.005 : u1 - 0.1;
    const du1 = flip ? u0 + 0.1 : u1 - 0.005;
    pad(f, du0, v1 - 0.06, du1, lot.hv - 0.036, wc(P.limestone[2]), 0.008, 0.004);
    if (r(214) < 0.6) car(f, flip ? u0 + 0.05 : u1 - 0.05, v1 - 0.02, false, pick(P.cars, r(215)), 0.012);
    return [du0, du1];
  }
  return null;
}

/** Modern house with a single steep mono-pitch (shed) roof in dark standing-seam metal and a clerestory. */
function shedRoofHouse(lot: Lot, u0: number, v0: number, u1: number, v1: number): [number, number] | null {
  const { f, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const wall = wc(pick([P.modern[0], P.modern[3], rgb('#3a3632'), rgb('#c9b89a')], r(221)));
  const metal = wc(pick([rgb('#4e7884'), rgb('#8a8c62'), rgb('#96603e')], r(222)));
  const seed = lot.tx * 97 + lot.ty * 7;
  const bv0 = v0 + 0.02, bv1 = v1 - 0.05;
  const y0 = 0.008;
  const hLow = FLOOR_H * 1.2, hHigh = FLOOR_H * 2.1;
  const pTop = plinth(f, u0, bv0, u1, bv1, y0, 0.016, wc(P.concrete[2]), 0.004);
  f.rbox(s, u0, bv0, u1, bv1, y0, hLow, wall);
  dressRear(lot, wallOf(u0, bv0, u1, bv1, 2), y0 + hLow);
  windowRows(f, u0, bv0, u1, bv1, 0, [pTop + 0.004], seed, { bays: Math.max(2, Math.round((u1 - u0) / 0.13)), wFrac: 0.8, winH: hLow - 0.04, lit: boarded ? 0 : lit, glass: true, noFloors: true });
  windowsAround(f, u0, bv0, u1, bv1, [pTop + 0.01], seed + 1, { bays: 2, wFrac: 0.5, lit: boarded ? 0 : lit }, [1, 3]);
  // back wall rises to the high eave; side walls are trapezoids; roof slopes down toward the street
  const yL = y0 + hLow, yH = y0 + hHigh;
  const ov = 0.025;
  if (r(223) < 0.45) {
    // Split clerestory shed monitor
    const vm = (bv0 + bv1) / 2;
    const yMid = yL + 0.036;
    const yHighTop = yH + 0.008;
    // front lower slope bv1 -> vm
    f.tri(s, [u1, yL, bv1], [u1, yL, vm], [u1, yMid, vm], shade(wall, 0.95));
    f.tri(s, [u0, yL, vm], [u0, yL, bv1], [u0, yMid, vm], shade(wall, 0.9));
    f.quad(s, [u0 - ov, yL + 0.002, bv1 + ov], [u1 + ov, yL + 0.002, bv1 + ov], [u1 + ov, yMid + 0.004, vm], [u0 - ov, yMid + 0.004, vm], metal);
    // rear raised wing vm -> bv0 with clerestory glazing facing +v
    const yClr = yMid + 0.038;
    f.quad(s, [u0, yMid, vm], [u1, yMid, vm], [u1, yClr, vm], [u0, yClr, vm], wall);
    const clrLit = boarded ? 0 : lit * 0.55;
    f.face(clrLit > 0 ? f.b.e : f.b.g, (u0 + u1) / 2, vm, 0, 1, -(u1 - u0) * 0.38, (u1 - u0) * 0.38, yMid + 0.006, yClr - 0.004, boarded ? rgb('#232a33') : P.winDay, clrLit, 0.004);
    f.quad(s, [u1, yL, bv0], [u0, yL, bv0], [u0, yHighTop, bv0], [u1, yHighTop, bv0], wall);
    f.quad(s, [u1, yL, vm], [u1, yL, bv0], [u1, yHighTop, bv0], [u1, yClr, vm], shade(wall, 0.95));
    f.quad(s, [u0, yL, bv0], [u0, yL, vm], [u0, yClr, vm], [u0, yHighTop, bv0], shade(wall, 0.9));
    f.quad(s, [u0 - ov, yClr + 0.002, vm + 0.01], [u1 + ov, yClr + 0.002, vm + 0.01], [u1 + ov, yHighTop + 0.006, bv0 - ov * 0.4], [u0 - ov, yHighTop + 0.006, bv0 - ov * 0.4], shade(metal, 0.94));
  } else {
    f.quad(s, [u1, yL, bv0], [u0, yL, bv0], [u0, yH, bv0], [u1, yH, bv0], wall);
    f.tri(s, [u1, yL, bv1], [u1, yL, bv0], [u1, yH, bv0], shade(wall, 0.95));
    f.tri(s, [u0, yL, bv0], [u0, yL, bv1], [u0, yH, bv0], shade(wall, 0.9));
    f.quad(s, [u0 - ov, yL + 0.002, bv1 + ov], [u1 + ov, yL + 0.002, bv1 + ov], [u1 + ov, yH + 0.006, bv0 - ov * 0.4], [u0 - ov, yH + 0.006, bv0 - ov * 0.4], metal);
    // a row of solar panels and a roof light lying on the slope (near-only)
    detail(f, () => {
      const front = bv1 + ov, back = bv0 - ov * 0.4;
      const yAt = (v: number): number => yL + 0.005 + ((front - v) / (front - back)) * (yH + 0.004 - yL);
      const lay = (a: number, b: number, vF: number, vB: number, col: RGB): void => {
        f.quad(s, [a, yAt(vF), vF], [b, yAt(vF), vF], [b, yAt(vB), vB], [a, yAt(vB), vB], col);
      };
      const vF = front - (front - back) * 0.2, vB = back + (front - back) * 0.3;
      const pw = (u1 - u0) / 5;
      for (let i = 0; i < 3; i++) lay(u0 + 0.05 + i * pw * 1.08, u0 + 0.05 + i * pw * 1.08 + pw, vF, vB, rgb('#2f4a78'));
      lay(u1 - 0.14, u1 - 0.06, back + (front - back) * 0.45, back + (front - back) * 0.15, rgb('#dbe8ec'));
    });
  }
  // dark slatted soffit band under the low eave (near-only)
  detail(f, () => {
    for (let k = 0; k < 6; k++) f.face(s, (u0 + u1) / 2, bv1, 0, 1, -(u1 - u0) / 2 + 0.02 + k * ((u1 - u0 - 0.04) / 6), -(u1 - u0) / 2 + 0.02 + (k + 0.5) * ((u1 - u0 - 0.04) / 6), yL - 0.03, yL - 0.012, shade(metal, 0.8), 0, 0.006);
  });
  // Modern cedar pivot front door + slim steel canopy + entry step bridging to front walk
  f.face(s, 0, bv1, 0, 1, -0.022, 0.022, pTop, pTop + 0.064, wc(P.wood), 0, 0.0068);
  detail(f, () => {
    f.rbox(f.b.m, -0.038, bv1 + 0.004, 0.038, bv1 + 0.032, pTop + 0.068, 0.007, P.steelDark);
    if (!boarded && lit > 0) {
      f.box(f.b.e, 0, pTop + 0.064, bv1 + 0.016, 0.018, 0.004, 0.008, LAMP_ON, { e: 2.74 });
    }
  });
  if (!boarded) {
    f.rbox(s, -0.04, bv1 + 0.002, 0.04, v1 - 0.002, y0, 0.006, wc(P.paving));
  }
  if (!boarded && lot.level >= 2) {
    wallLantern(lot, wallOf(u0, bv0, u1, bv1), -(u1 - u0) / 2 + 0.012, pTop + 0.05);
    acUnit(lot, wallOf(u0, bv0, u1, bv1, 1), 0.08, y0 + 0.05);
    if (lot.level >= 3) {
      drainpipe(lot, wallOf(u0, bv0, u1, bv1), (u1 - u0) / 2 - 0.008, y0, yL - 0.002);
      roofPlanter(lot, u1 - 0.1, 0.008, bv1 + 0.03);
    }
  }
  if (!boarded) {
    pad(f, u0 + 0.04, bv1, u0 + 0.14, lot.hv - 0.036, wc(P.paving), 0.008, 0.004);
    return [u0 + 0.04, u0 + 0.14];
  }
  return null;
}

/** AD5 round 4: Victorian "painted lady" body colours and contrasting trims. */
const QA_BODY: RGB[] = ['#9fb39a', '#c98f8a', '#d6b45a', '#7f97ad', '#a99bb8', '#e9d2ad', '#8fae9e'].map(rgb);
const QA_TRIM: RGB[] = ['#f2f0ea', '#7a2a2a', '#2f5d45', '#efe3c9', '#3b4a5c'].map(rgb);

/**
 * Queen Anne Victorian: two-storey body under a steep hip roof, a projecting front gable bay with a
 * patterned (accent-coloured) gable, an octagonal corner turret with a witch's-hat cone, a spindle
 * porch between them and tall brick chimneys. Polychrome paint: body / contrasting trim / accent.
 */
function queenAnneHouse(lot: Lot, u0: number, v0: number, u1: number, v1: number): void {
  const { f, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const L = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const body = wc(tintCol(lot, pick(QA_BODY, r(231)), 232, 0.8));
  const trim = wc(pick(QA_TRIM, r(233)));
  const accent = wc(pick(QA_BODY, r(238)));
  const roof = wc(pick([SLATE, SLATE_DARK, rgb('#8a5670'), rgb('#587a5c'), P.roofTiles[3]], r(235)));
  const seed = lot.tx * 101 + lot.ty * 13;
  const flip = r(236) < 0.5;
  const vb = v1 - 0.13;
  const top = windowedBlock(f, u0, v0, u1, vb, 0.008, 2, { wall: body, trim, roof, bayW: 0.13, wFrac: 0.42, lit: L, boarded, cornice: false, parapet: false, entrance: false, clutter: false }, seed);
  dressRear(lot, wallOf(u0, v0, u1, vb, 2), top);
  pitchedRoof(f, u0, v0, u1, vb, top, 0.14, roof, {
    kind: 'hip', overhang: 0.022, trim, dormers: 0, lit: L, seed,
    chimney: { u: flip ? u0 + 0.08 : u1 - 0.08, v: v0 + 0.07, col: wc(P.bricks[2]), h: 0.2 },
  });
  // projecting front gable bay (two storeys) on one side
  const bw = Math.min(0.2, (u1 - u0) * 0.36);
  const fu0 = flip ? u0 + 0.003 : u1 - bw, fu1 = flip ? u0 + bw : u1 - 0.003;
  const fTop = windowedBlock(f, fu0, vb + 0.002, fu1, v1 - 0.02, 0.008, 2, { wall: body, trim, roof, bayW: 0.1, wFrac: 0.5, lit: L, boarded, cornice: false, parapet: false, entrance: false, clutter: false, blind: [2] }, seed + 3);
  pitchedRoof(f, fu0, vb + 0.002, fu1, v1 - 0.02, fTop, 0.12, roof, { kind: 'gable', ridgeU: false, overhang: 0.016, gableWall: accent, trim });
  // fish-scale band across the gable foot (near-only)
  detail(f, () => {
    for (let k = 0; k < 3; k++) f.face(s, (fu0 + fu1) / 2, v1 - 0.02, 0, 1, -(fu1 - fu0) * (0.4 - k * 0.1), (fu1 - fu0) * (0.4 - k * 0.1), fTop + 0.012 + k * 0.022, fTop + 0.018 + k * 0.022, trim, 0, 0.003);
  });
  // corner turret on the other front corner, rising past the eaves into a witch's-hat cone
  const tr = Math.min(0.058, (u1 - u0) * 0.1);
  const tu = flip ? u1 - tr - 0.004 : u0 + tr + 0.004;
  cornerTurret(f, tu, vb + 0.012, 0.008, top + 0.05 - 0.008, tr, body, trim, roof, L, seed, true);
  // spindle porch between turret and gable bay: deck, posts, roof slab with a little pediment over the steps
  const pa = flip ? fu1 + 0.01 : tu + tr + 0.012, pb = flip ? tu - tr - 0.012 : fu0 - 0.01;
  if (pb - pa > 0.1) {
    const py = 0.008 + FLOOR_H * 0.85;
    const pc = (pa + pb) / 2;
    f.rbox(s, pa, vb, pb, vb + 0.075, 0.008, 0.016, wc(P.woodLight), { top: shade(wc(P.woodLight), 1.05) });
    f.rbox(s, pa - 0.004, vb + 0.002, pb + 0.004, vb + 0.082, py, 0.01, trim, { top: roof });
    pitchedRoof(f, pc - 0.045, vb + 0.03, pc + 0.045, vb + 0.082, py + 0.01, 0.035, roof, { kind: 'gable', ridgeU: false, overhang: 0.004, gableWall: trim, trim });
    f.face(s, pc, vb, 0, 1, -0.02, 0.02, 0.024, 0.086, wc(pick(DOORS, r(237))), 0, 0.005);
    f.rbox(s, pc - 0.03, vb + 0.075, pc + 0.03, vb + 0.1, 0.008, 0.008, wc(P.limestone[1]));
    detail(f, () => {
      const n = Math.max(2, Math.round((pb - pa) / 0.07));
      for (let i = 0; i <= n; i++) f.box(s, pa + 0.008 + (i / n) * (pb - pa - 0.016), 0.024, vb + 0.07, 0.008, py - 0.024, 0.008, trim);
      // spindle rail
      f.rbox(s, pa + 0.004, vb + 0.068, pc - 0.035, vb + 0.074, 0.05, 0.005, trim);
      f.rbox(s, pc + 0.035, vb + 0.068, pb - 0.004, vb + 0.074, 0.05, 0.005, trim);
    });
  }
  const bay = wallOf(fu0, vb + 0.002, fu1, v1 - 0.02);
  const bays = Math.max(1, Math.round((fu1 - fu0) / 0.1));
  dressHouse(lot, {
    w: bay,
    eave: fTop,
    trim,
    rows: [[bay, { y: 0.04, bays, wFrac: 0.5 }], [bay, { y: 0.138, bays, wFrac: 0.5 }]],
    lamps: pb - pa > 0.1 ? [[wallOf(u0, v0, u1, vb), (pa + pb) / 2 + 0.034 - (u0 + u1) / 2, 0.056]] : [],
    pipe: flip ? -bay.w / 2 + 0.008 : bay.w / 2 - 0.008,
  });
}

/** Dutch-colonial gambrel cottage barn reds, greys and creams with white or black trim. */
const GAMBREL_WALLS: RGB[] = ['#8a3a2e', '#c9d3d6', '#efe3c9', '#9fb3a0', '#d6c08f', '#e9e8e4', '#7f97ad'].map(rgb);

/**
 * Dutch-colonial house: one storey of clapboard under a gambrel ("barn") roof whose steep lower slopes
 * hold a full-width shed dormer on the street side, a pedimented door hood, an outside brick end
 * chimney and a low sunroom wing at the other end.
 */
function gambrelHouse(lot: Lot, u0: number, v0: number, u1: number, v1: number): void {
  const { f, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const L = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const wall = wc(tintCol(lot, pick(GAMBREL_WALLS, r(241)), 242, 0.7));
  const dark = lum(wall) < 0.25;
  const trim = wc(dark || r(243) < 0.7 ? P.white : rgb('#26282b'));
  const roof = wc(pick([SLATE, rgb('#8a6450'), rgb('#96744e'), P.roofTiles[5], rgb('#557a70')], r(244)));
  const seed = lot.tx * 103 + lot.ty * 17;
  const flip = r(245) < 0.5;
  const sw = Math.min(0.13, (u1 - u0) * 0.22);
  const bu0 = flip ? u0 + sw + 0.004 : u0 + 0.04, bu1 = flip ? u1 - 0.04 : u1 - sw - 0.004;
  const bv0 = v0 + 0.03, bv1 = v1 - 0.05;
  const top = windowedBlock(f, bu0, bv0, bu1, bv1, 0.008, 1, { wall, trim, roof, bayW: 0.12, wFrac: 0.42, floorH: FLOOR_H * 1.1, lit: L, boarded, cornice: false, parapet: false, entrance: false, clutter: false }, seed);
  dressRear(lot, wallOf(bu0, bv0, bu1, bv1, 2), top);
  const h = Math.min(0.17, (bv1 - bv0) * 0.5);
  const ridge = gambrelRoof(f, bu0, bv0, bu1, bv1, top, h, roof, wall, 0.014);
  // full-width shed dormer standing on the front lower slope, its face just behind the wall line
  const hd = (bv1 - bv0) / 2;
  const yk = top + h * 0.62, vk1 = bv1 - hd * 0.2;
  const du0 = bu0 + 0.05, du1 = bu1 - 0.05, dv = bv1 - 0.008;
  if (du1 - du0 > 0.12) {
    f.rbox(s, du0, vk1 - 0.02, du1, dv, top, yk - 0.004 - top, wall, { top: shade(roof, 1.08) });
    windowRows(f, du0, vk1 - 0.02, du1, dv, 0, [top + 0.026], seed + 5, { bays: Math.max(2, Math.round((du1 - du0) / 0.09)), wFrac: 0.5, winH: 0.036, lit: L, noFloors: true });
    // dormer eave lip
    f.rbox(s, du0 - 0.006, dv - 0.004, du1 + 0.006, dv + 0.012, yk - 0.006, 0.006, shade(roof, 0.92));
  }
  // door with pedimented hood + stoop
  const dc = (bu0 + bu1) / 2 + (flip ? -0.04 : 0.04);
  f.face(s, dc, bv1, 0, 1, -0.022, 0.022, 0.03, 0.092, wc(pick(DOORS, r(246))), 0, 0.005);
  f.rbox(s, dc - 0.045, bv1, dc + 0.045, bv1 + 0.04, 0.008, 0.012, wc(P.limestone[1]));
  pitchedRoof(f, dc - 0.04, bv1, dc + 0.04, bv1 + 0.03, 0.1, 0.03, trim, { kind: 'gable', ridgeU: true, overhang: 0.004, gableWall: trim, trim });
  // outside end chimney (brick) on the far gable, clear of the wall plane + stone cap & twin clay pots
  const cu = flip ? bu1 + 0.024 : bu0 - 0.024;
  f.rbox(s, cu - 0.02, (bv0 + bv1) / 2 - 0.035, cu + 0.02, (bv0 + bv1) / 2 + 0.035, 0.008, ridge - 0.008 + 0.03, wc(P.bricks[1]), { top: shade(wc(P.bricks[1]), 0.8) });
  detail(f, () => {
    const chTop = ridge + 0.03;
    f.rbox(s, cu - 0.024, (bv0 + bv1) / 2 - 0.039, cu + 0.024, (bv0 + bv1) / 2 + 0.039, chTop, 0.006, trim);
    for (const dv of [-0.014, 0.014]) {
      f.cyl(s, cu, chTop + 0.006, (bv0 + bv1) / 2 + dv, 0.008, 0.022, wc(P.terracottaDark), 6);
    }
  });
  // sunroom wing: low glazed box with a flat roof & trim parapet coping at the other end
  const su0 = flip ? u0 + 0.01 : bu1 + 0.004, su1 = flip ? bu0 - 0.004 : u1 - 0.01;
  if (su1 - su0 > 0.06) {
    const sv0 = bv0 + 0.05, sv1 = bv1 - 0.02;
    f.rbox(s, su0, sv0, su1, sv1, 0.008, FLOOR_H * 0.85, trim, { top: wc(FLAT_ROOF[1]) });
    windowsAround(f, su0, sv0, su1, sv1, [0.024], seed + 7, { bays: 2, wFrac: 0.8, winH: FLOOR_H * 0.6, lit: L, glass: true, noFloors: true }, [0, flip ? 3 : 1]);
    detail(f, () => parapet(f, su0, sv0, su1, sv1, 0.008 + FLOOR_H * 0.85, 0.01, 0.006, trim));
  }
  if (!boarded) gardenBeds(lot, bu0 + 0.02, bu1 - 0.02, bv1 + 0.03, dc);
  const w = wallOf(bu0, bv0, bu1, bv1);
  const dt = dc - w.cu;
  dressHouse(lot, {
    w,
    eave: top,
    trim,
    rows: [[w, { y: 0.04, bays: Math.max(1, Math.round((bu1 - bu0) / 0.12)), wFrac: 0.42, winH: FLOOR_H * 1.1 * 0.62 }, (t) => Math.abs(t - dt) < 0.05]],
    lamps: [[w, dt + 0.036, 0.058]],
    pipe: flip ? -w.w / 2 + 0.008 : w.w / 2 - 0.008,
  });
}

/**
 * Modern A-frame cabin: a steep two-slope roof down to a low stone base, the street gable fully glazed
 * in a timber frame (warm glow at night), a timber deck with a rail, a stove-pipe flue and a woodpile.
 */
function aFrameHouse(lot: Lot, u0: number, v0: number, u1: number, v1: number): [number, number] | null {
  const { f, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const L = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const roof = wc(pick([rgb('#56707e'), rgb('#94503a'), rgb('#587a54'), rgb('#90603e'), rgb('#4a6488')], r(251)));
  const timber = wc(pick([rgb('#9a7650'), rgb('#b08a5a'), rgb('#7a5a3c')], r(252)));
  const seed = lot.tx * 107 + lot.ty * 19;
  const w = Math.min(0.46, u1 - u0 - 0.08);
  const um = (u0 + u1) / 2 + (r(253) - 0.5) * (u1 - u0 - w - 0.04);
  const a0 = um - w / 2, a1 = um + w / 2;
  const b0 = v0 + 0.04, b1 = Math.min(v1 - 0.06, b0 + 0.44);
  const y0 = 0.008;
  // low fieldstone base
  f.rbox(s, a0 + 0.01, b0, a1 - 0.01, b1, y0, 0.02, wc(P.concrete[3]), { top: wc(P.concrete[1]) });
  const yb = y0 + 0.02;
  const yA = yb + w * 0.78;
  const ov = 0.03;
  // slopes (ridge along v, running past both gables)
  f.quad(s, [a1, yb, b1 + ov], [a1, yb, b0 - ov], [um, yA, b0 - ov], [um, yA, b1 + ov], roof);
  f.quad(s, [a0, yb, b0 - ov], [a0, yb, b1 + ov], [um, yA, b1 + ov], [um, yA, b0 - ov], shade(roof, 0.88));
  // back gable (timber) and glazed street gable in a timber frame
  f.tri(s, [a1 - 0.006, yb, b0 + 0.006], [a0 + 0.006, yb, b0 + 0.006], [um, yA - 0.008, b0 + 0.006], timber);
  f.tri(s, [a0 + 0.006, yb, b1 - 0.006], [a1 - 0.006, yb, b1 - 0.006], [um, yA - 0.008, b1 - 0.006], timber);
  const isLit = L > 0 && hash01(seed, 1, 254) < 0.4 + L * 0.5;
  const gIn = 0.022;
  const gy0 = yb + 0.01, gy1 = yA - 0.008 - gIn * 1.9;
  const ga0 = a0 + 0.006 + gIn * 1.3, ga1 = a1 - 0.006 - gIn * 1.3;
  f.tri(isLit ? f.b.e : f.b.g, [ga0, gy0, b1 - 0.003], [ga1, gy0, b1 - 0.003], [um, gy1, b1 - 0.003], rgb('#5d7a8c'), isLit ? 0.72 : 0);
  detail(f, () => {
    // mullions + transom
    for (const t of [-0.33, 0, 0.33]) {
      const mu = um + t * (ga1 - ga0) * 0.5;
      const mh = (gy1 - gy0) * (1 - Math.abs(t));
      f.box(s, mu, gy0, b1 - 0.002, 0.006, mh, 0.004, timber);
    }
    f.box(s, um, gy0 + (gy1 - gy0) * 0.45, b1 - 0.002, (ga1 - ga0) * 0.55, 0.006, 0.004, timber);
    // stove pipe on the right slope
    f.cyl(f.b.m, um + w * 0.18, yb + (yA - yb) * 0.6, (b0 + b1) / 2 - 0.06, 0.008, 0.11, P.steelDark, 6);
    // woodpile against the back gable
    f.rbox(s, a0 + 0.05, b0 - 0.04, a0 + 0.15, b0 - 0.008, y0, 0.03, wc(P.wood), { top: wc(P.woodLight) });
  });
  // deck in front of the glazed gable, with a rail
  const dv1 = Math.min(lot.hv - 0.05, b1 + 0.1);
  f.rbox(s, a0 - 0.02, b1, a1 + 0.02, dv1, y0, 0.014, timber, { top: shade(timber, 1.08) });
  detail(f, () => {
    f.rbox(s, a0 - 0.02, dv1 - 0.005, um - 0.04, dv1, 0.022, 0.024, shade(timber, 0.85));
    f.rbox(s, um + 0.04, dv1 - 0.005, a1 + 0.02, dv1, 0.022, 0.024, shade(timber, 0.85));
  });
  if (!boarded) {
    // gravel path from the deck to the house walkway (which starts at v1), never over it
    let span: [number, number] | null = null;
    if (v1 - 0.002 - dv1 > 0.02) {
      pad(f, um - 0.035, dv1, um + 0.035, v1 - 0.002, wc(P.gravel), 0.008, 0.004);
      span = [um - 0.035, um + 0.035];
    }
    lot.f.tree(a1 + 0.08 < lot.hu - 0.05 ? a1 + 0.08 : a0 - 0.08, b0 + 0.08, 0.5, r(255), true);
    if (lot.level >= 2 && dv1 - b1 > 0.05) {
      pavementTable(lot, a0 + 0.06, 0.022, (b1 + dv1) / 2, timber);
      if (lot.level >= 3) roofPlanter(lot, a1 - 0.04, 0.022, b1 + 0.022);
    }
    return span;
  }
  return null;
}

function buildTownhouse(lot: Lot): void {
  const { f, hu, hv, style, level, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const adjTown = neighborLocalSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h, f.rot, (nt) => nt.structure === 'townhouse');
  const uStart = adjTown[3] ? -hu + 0.01 : -hu + MARGIN;
  const uEnd = adjTown[1] ? hu - 0.01 : hu - MARGIN;
  const v1 = hv - MARGIN - 0.055;
  // Cap rowhouse depth so even 1x1 & 2x1 lots form crisp street-front terraces with leafy back gardens,
  // never long boxy sheds extruded across the entire depth of the block.
  const v0 = Math.max(-hv + MARGIN, v1 - 0.62);
  const hasRearGarden = v0 - (-hv + MARGIN) > 0.14;
  if (hasRearGarden) {
    pad(f, -hu + 0.02, v0 - 0.014, hu - 0.02, hv - 0.02, wc(P.paving));
    lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, v0 - 0.022, wc(P.lawn));
    if (!boarded) {
      fence(
        f,
        -hu + 0.03,
        -hv + 0.03,
        hu - 0.03,
        v0 - 0.032,
        0.028,
        wc(style === 'medieval' ? P.timber : P.woodLight),
        0
      );
    }
  } else {
    pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  }
  const oldTown = lot.district === 'oldtown';
  // AD5: a whole terrace row shares a palette family: brownstone/brick, or a painted pastel row
  // keyed on a 3x3-tile block (not the lot) so neighbouring lots along one street share the palette family
  const pastelRow = !oldTown && style !== 'medieval' && style !== 'glass' && hash01(Math.floor(lot.tx / 3), Math.floor(lot.ty / 3), 170) < 0.3;
  // Old town: narrow 3-bay-wide burgher houses, each its own colour and gable (district identity)
  const bays = Math.max(2, Math.round((uEnd - uStart) / (oldTown ? 0.29 : 0.33)));
  const bayW = (uEnd - uStart) / bays;
  const baseFloors = Math.min(4, 2 + level);
  // corner shop: the end unit on a street corner gets a shopfront ground floor
  const corner = boarded ? -1 : cornerSide(lot);

  for (let i = 0; i < bays; i++) {
    const bu0 = uStart + i * bayW + (i === 0 ? 0 : 0.006);
    const bu1 = uStart + (i + 1) * bayW - (i === bays - 1 ? 0 : 0.006);
    const hb = (salt: number): number => hash01(lot.tx * 7 + i, lot.ty, salt);
    const pal = oldTown ? P.oldTown : pastelRow ? PASTEL_ROW : style === 'brick' ? P.brownstone : style === 'glass' ? P.modern : style === 'classical' ? P.stucco : i % 2 === 0 ? P.stucco : P.bricks;
    const wall = wc(tintCol(lot, pick(pal, oldTown || pastelRow ? hb(205) : r(20 + i)), 200 + i * 2));
    const trim = wc(oldTown ? pick(P.limestone, r(30 + i)) : pastelRow ? P.white : style === 'medieval' ? P.timber : pick(P.limestone, r(30 + i)));
    const roofCol = wc(oldTown ? pick(P.oldTownRoof, hb(206)) : style === 'medieval' ? pick(P.oldTownRoof, hb(208)) : style === 'glass' ? pick(P.roofTones, r(60 + i)) : pick(P.roofTiles, r(60 + i)));
    const fl = oldTown ? Math.max(2, Math.min(4, baseFloors - 1 + Math.floor(hb(207) * 3))) : baseFloors + (i % 2 === 0 && r(40 + i) > 0.6 ? 1 : 0);
    const blind: number[] = [];
    if (i > 0 || adjTown[3]) blind.push(3);
    if (i < bays - 1 || adjTown[1]) blind.push(1);
    // AD5 roof per unit: medieval/old town = gable; classical = flat (12% bay roll) or lot-coherent mansard / clerestory / stepped balustrade / conservatory / terrace; others mix
    const rk = hb(208);
    const crk = r(208);
    const roofKind: 'gable' | 'mansard' | 'flat' | 'frontGable' | 'deck' | 'hip' | 'gambrel' | 'steppedDeco' | 'butterfly' | 'shedClerestory' =
      style === 'medieval' || oldTown ? 'gable'
        : style === 'classical' ? (rk >= 0.92 ? 'flat' : crk < 0.34 ? 'mansard' : crk < 0.56 ? 'frontGable' : crk < 0.74 ? 'hip' : crk < 0.88 ? 'deck' : 'shedClerestory')
          : style === 'brick' ? (rk < 0.10 ? 'flat' : rk < 0.38 ? 'frontGable' : rk < 0.58 ? 'gambrel' : rk < 0.78 ? 'mansard' : rk < 0.90 ? 'steppedDeco' : 'deck')
            : style === 'glass' ? (rk < 0.26 ? 'butterfly' : rk < 0.54 ? 'deck' : rk < 0.76 ? 'mansard' : rk < 0.90 ? 'steppedDeco' : 'flat')
              : rk < 0.12 ? 'flat' : rk < 0.38 ? 'frontGable' : rk < 0.58 ? 'gambrel' : rk < 0.78 ? 'mansard' : rk < 0.90 ? 'hip' : 'deck';
    // AD5 round 4: brick rows turn about half their street gables into Dutch crow-stepped gables
    const stepGable = roofKind === 'frontGable' && (style === 'brick' || lot.district === 'portFringe') && hb(214) < 0.55;
    const isShop = (corner === 1 && i === bays - 1) || (corner === 3 && i === 0);
    const flatTop = roofKind === 'flat' || roofKind === 'deck' || roofKind === 'shedClerestory';
    const topY = windowedBlock(f, bu0, v0, bu1, v1, 0.008, fl, {
      wall,
      trim,
      roof: roofCol,
      bayW: 0.13,
      lit,
      boarded,
      blind,
      entrance: false,
      shop: isShop,
      shopUnits: isShop,
      shopSides: isShop ? [0, corner] : undefined,
      awningSides: isShop ? [corner] : undefined,
      cornice: style !== 'medieval' && !oldTown,
      parapet: style !== 'medieval' && !oldTown && (flatTop || roofKind === 'mansard' || roofKind === 'steppedDeco'),
      clutter: false,
      era: lot.era,
      style,
      use: 'residential',
    }, lot.tx * 131 + lot.ty * 17 + i);
    const um = (bu0 + bu1) / 2;
    if (!isShop) {
      // 2-tier front stoop with wrought-iron railings & front door
      f.rbox(s, um - 0.055, v1, um + 0.055, v1 + 0.05, 0.008, 0.016, shade(trim, 0.92));
      f.rbox(s, um - 0.048, v1, um + 0.048, v1 + 0.034, 0.024, 0.016, trim);
      f.face(s, um, v1, 0, 1, -0.02, 0.02, 0.04, 0.04 + 0.054, wc(pick(DOORS, hb(209))), 0, 0.005);
      detail(f, () => {
        for (const su of [um - 0.048, um + 0.048]) {
          f.box(f.b.m, su, 0.024, v1 + 0.044, 0.006, 0.036, 0.006, P.steelDark);
          f.box(f.b.m, su, 0.054, v1 + 0.024, 0.006, 0.005, 0.042, P.steelDark);
        }
      });
    }
    // Parts of the front already taken, so the finishing pass below leaves them clear
    let frontBay: [number, number] | null = null;
    let frontIron = false;
    // Projecting canted bay-window stack (brick / classical / painted rows) or wrought-iron balconies
    const bayOk = style !== 'medieval' && !oldTown && fl >= 2 && bu1 - bu0 > 0.26 && !boarded;
    const bayRoll = hb(210);
    if (bayOk && bayRoll < (style === 'brick' || style === 'classical' || pastelRow ? 0.45 : 0.2)) {
      const bw = Math.min(0.15, (bu1 - bu0) * 0.42);
      const bc = Math.min(bu1 - 0.03 - bw / 2, um + 0.055 + bw / 2);
      const y0b = isShop ? 0.008 + FLOOR_H * 1.5 : 0.04;
      const nb = isShop ? fl - 1 : fl - 1;
      const fhB = (topY - 0.03 - y0b) / Math.max(1, nb);
      if (nb >= 1 && fhB > 0.06) frontBay = [bc, bw / 2];
      if (nb >= 1 && fhB > 0.06) bayStack(f, bc, v1, y0b, nb, fhB, bw, 0.03, shade(wall, 0.97), trim, roofKind === 'mansard' ? wc(SLATE) : shade(roofCol, 0.9), boarded ? 0 : lit, lot.tx * 3 + i);
    } else if (bayOk && (style === 'classical' || pastelRow) && bayRoll < 0.8) {
      balconyRow(f, bu0 + 0.03, bu1 - 0.03, v1, 0.008 + (isShop ? FLOOR_H * 1.5 : FLOOR_H), 0.026, shade(trim, 0.95), P.steelDark, true);
      frontIron = true;
    } else if (!isShop && !boarded && style !== 'glass' && fl >= 2 && bu1 - bu0 > 0.22 && hb(216) < 0.65) {
      // Painted window flowerbox with colorful blooms on upper floor (near-only, proud of sills)
      frontIron = true;
      detail(f, () => {
        const fw = Math.min(0.14, (bu1 - bu0) * 0.5);
        const fy = 0.008 + FLOOR_H + 0.012;
        f.rbox(s, um - fw / 2, v1 + 0.009, um + fw / 2, v1 + 0.025, fy, 0.011, wc(P.wood));
        f.rbox(s, um - fw * 0.44, v1 + 0.011, um + fw * 0.44, v1 + 0.023, fy + 0.011, 0.007, P.hedge, {
          top: wc(pick(BLOOMS, hb(217))),
        });
      });
    }
    // Corner side-street upper articulation (disjoint from front balconies by >= 0.05)
    if (corner >= 0 && ((corner === 1 && i === bays - 1) || (corner === 3 && i === 0)) && style !== 'medieval' && !oldTown && !boarded && fl >= 2 && v1 - v0 > 0.34) {
      const sideEdge = corner === 1 ? bu1 : bu0;
      const sideRoll = hb(219);
      const y0s = isShop ? 0.008 + FLOOR_H * 1.5 : 0.04;
      const fhS = (topY - 0.03 - y0s) / Math.max(1, fl - 1);
      if (sideRoll < 0.45 && fhS > 0.06) {
        const bwS = Math.min(0.15, (v1 - v0) * 0.36);
        bayStack(f, (v0 + v1) / 2, sideEdge, y0s, fl - 1, fhS, bwS, 0.028, shade(wall, 0.96), trim, roofKind === 'mansard' ? wc(SLATE) : shade(roofCol, 0.9), boarded ? 0 : lit, lot.tx * 7 + i * 11, corner as 1 | 3);
      } else if ((style === 'classical' || pastelRow) && sideRoll < 0.85) {
        balconyRow(f, v0 + 0.05, v1 - 0.05, sideEdge, 0.008 + (isShop ? FLOOR_H * 1.5 : FLOOR_H), 0.026, shade(trim, 0.95), P.steelDark, true, corner as 1 | 3);
      }
    }
    if (!boarded) {
      // Finishing pass: level 2 adds a door hood, lantern and downpipe, level 3 richer window dressing
      const w = wallOf(bu0, v0, bu1, v1);
      const early = oldTown || style === 'medieval' || lot.era <= 2;
      const modern = !early && (style === 'glass' || lot.era >= 5);
      const rowY = 0.008 + (isShop ? FLOOR_H * 1.5 : FLOOR_H) + 0.025;
      const row: WinRow = { y: rowY, bays: Math.max(1, Math.round((bu1 - bu0) / 0.13)) };
      const clear = (tt: number): boolean => frontBay !== null && Math.abs(w.cu + tt - frontBay[0]) < frontBay[1] + 0.016;
      if (fl >= 2 && !modern) {
        windowTrim(lot, w, row, {
          shutters: early || (level >= 2 && (pastelRow || (style !== 'classical' && hb(600) < 0.6))) ? wc(pick(early ? [P.timber, DOORS[1], DOORS[2]] : DOORS, hb(601))) : undefined,
          boxes: level >= 3 && !frontIron,
          key: level >= 2 && style === 'classical' && !early ? wc(P.limestone[2]) : undefined,
          skip: clear,
        });
      }
      if (early && level >= 2 && fl >= 2) timberBraces(lot, w, 0.125, 0.205, wc(P.timber));
      if (!isShop && level >= 2) {
        doorHood(lot, w, um - w.cu, 0.094, early ? wc(P.timber) : trim, 0.02);
        wallLantern(lot, w, um - w.cu + 0.034, 0.064);
      }
      if (!early && level >= 2) drainpipe(lot, w, w.w / 2 - 0.008, 0.04, topY - 0.053);
      if (modern && level >= 2 && fl >= 3) {
        const bw = w.w / row.bays;
        acUnit(lot, w, -w.w / 2 + bw * 0.5, rowY + FLOOR_H - 0.021);
        if (level >= 3 && row.bays > 1) acUnit(lot, w, -w.w / 2 + bw * 1.5, rowY + 2 * FLOOR_H - 0.021 - (fl >= 4 ? 0 : FLOOR_H));
      }
      if (level >= 3 && !early && fl >= 3) {
        if (style === 'brick' || lot.era === 4) brickCourse(lot, w, rowY + FLOOR_H * 0.62 + 0.01, wc(shade(P.bricks[2], 0.82)));
        else if (style === 'classical' && i % 2 === 0) quoins(lot, w, 0.13, topY - 0.06, wc(P.limestone[2]));
      }
      if (isShop && level >= 2) hangingSign(lot, w, -w.w / 2 + 0.016, 0.145, wc(pick(P.awnings, hb(602))));
      if (modern && level >= 3 && flatTop && i === 0) satDish(lot, bu0 + 0.045, topY, v0 + 0.045);
      if (early && hasRearGarden && i === 0 && v0 - (-hv + 0.03) > 0.14) washingLine(lot, bu0 + 0.04, Math.min(bu1 - 0.03, bu0 + 0.28), v0 - 0.072);
    }
    if (!boarded) {
      // the back of each house: kitchen door and rain pipe; an end wall that shows gets a floor band
      const rear = wallOf(bu0, v0, bu1, v1, 2);
      const t = (hb(641) - 0.5) * Math.max(0, rear.w - 0.12);
      backDoor(lot, rear, t, 0.008, wc(pick(DOORS, hb(642))), trim);
      drainpipe(lot, rear, (t >= 0 ? 1 : -1) * (rear.w / 2 - 0.018), 0.008, topY - 0.064);
    }
    if (roofKind === 'gable') {
      // old town alternates street-facing gables with the odd side gable (saw-edge skyline)
      const sideGable = (oldTown || style === 'medieval') && hb(211) < 0.3;
      const ovGable = (adjTown[1] || adjTown[3]) ? 0.002 : 0.0055;
      pitchedRoof(f, bu0, v0, bu1, v1, topY, sideGable ? 0.085 : 0.1, roofCol, {
        kind: 'gable',
        ridgeU: sideGable,
        overhang: ovGable,
        gableWall: wall,
        trim,
        dormers: 1,
        lit: boarded ? 0 : lit,
        seed: lot.tx + i,
        chimney: { u: bu1 - 0.045, v: v0 + 0.06, col: wc(P.bricks[0]) },
      });
    } else if (roofKind === 'mansard') {
      // seated on the parapet coping (the old +0.04 left a visible gap under the slate)
      mansard(f, bu0 + 0.005, v0 + 0.005, bu1 - 0.005, v1 - 0.005, topY + 0.016, 0.07, style === 'classical' ? roofCol : wc(SLATE), boarded ? 0 : lit, lot.tx + i);
      chimneyStack(f, bu1 - 0.045, v0 + 0.06, topY + 0.05, 0.07, wc(P.bricks[0]), 0.032);
    } else if (roofKind === 'frontGable' && stepGable) {
      const gh = Math.min(0.15, (bu1 - bu0) * 0.55);
      pitchedRoof(f, bu0, v0, bu1, v1, topY, gh, wc(pick([SLATE, P.roofTiles[3], P.roofTiles[1]], hb(212))), {
        kind: 'gable', ridgeU: false, overhang: 0.002, gableWall: wall, trim, ridgeCap: false, dormers: 0, lit: boarded ? 0 : lit, seed: lot.tx + i,
        chimney: { u: bu1 - 0.045, v: v0 + 0.06, col: wc(P.bricks[0]) },
      });
      steppedGable(f, adjTown[3] ? bu0 + 0.004 : bu0, adjTown[1] ? bu1 - 0.004 : bu1, v1, topY - 0.003, gh, wall, wc(P.limestone[2]), hb(215) < 0.5 ? 4 : 5);
    } else if (roofKind === 'frontGable') {
      const ovF = (adjTown[1] || adjTown[3] || bays > 1) ? 0.002 : 0.008;
      pitchedRoof(f, bu0, v0, bu1, v1, topY, 0.11, wc(pick(P.roofTiles, hb(212))), {
        kind: hb(213) < 0.3 ? 'clipped_gable' : 'gable',
        ridgeU: false,
        overhang: ovF,
        gableWall: wall,
        trim,
        dormers: 0,
        lit: boarded ? 0 : lit,
        seed: lot.tx + i,
        chimney: { u: bu1 - 0.045, v: v0 + 0.06, col: wc(P.bricks[0]) },
      });
    } else if (roofKind === 'hip') {
      const ovH = (adjTown[1] || adjTown[3]) ? 0.002 : 0.006;
      pitchedRoof(f, bu0, v0, bu1, v1, topY, 0.09, roofCol, {
        kind: 'hip',
        overhang: ovH,
        trim,
        dormers: 1,
        lit: boarded ? 0 : lit,
        seed: lot.tx + i,
        chimney: { u: bu1 - 0.045, v: v0 + 0.06, col: wc(P.bricks[0]) },
      });
    } else if (roofKind === 'gambrel') {
      const ovG = (adjTown[1] || adjTown[3]) ? 0.002 : bays > 1 ? 0.003 : 0.01;
      gambrelRoof(f, bu0, v0, bu1, v1, topY, 0.095, roofCol, wall, ovG);
      chimneyStack(f, bu1 - 0.045, v0 + 0.06, topY + 0.04, 0.065, wc(P.bricks[0]), 0.03);
    } else if (roofKind === 'steppedDeco') {
      const wSpan = bu1 - bu0;
      if (wSpan > 0.16) {
        f.rbox(s, bu0 + 0.025, v1 - 0.024, bu1 - 0.025, v1 + 0.002, topY + 0.016, 0.032, wall, { top: trim });
        f.rbox(s, um - wSpan * 0.24, v1 - 0.025, um + wSpan * 0.24, v1 + 0.001, topY + 0.048, 0.034, trim);
      }
      // Warm residential roof terrace deck + slim timber pergola + planters + brick chimney
      if (!boarded && bu1 - bu0 > 0.18 && v1 - v0 > 0.2) {
        f.rbox(s, bu0 + 0.045, v0 + 0.055, bu1 - 0.045, v1 - 0.055, topY + 0.003, 0.010, wc(P.woodLight), { top: wc(shade(P.woodLight, 1.06)) });
        chimneyStack(f, bu1 - 0.045, v0 + 0.055, topY + 0.003, 0.068, wc(P.bricks[0]), 0.03);
        detail(f, () => {
          const p0 = bu0 + 0.06, p1 = bu1 - 0.06, q0 = v0 + 0.09, q1 = v1 - 0.075;
          if (p1 - p0 > 0.08 && q1 - q0 > 0.08) {
            const py = topY + 0.013, ph = 0.044;
            for (const pu of [p0, p1]) {
              for (const pv of [q0, q1]) f.box(s, pu, py, pv, 0.007, ph, 0.007, wc(P.wood));
              f.rbox(s, pu - 0.004, q0, pu + 0.004, q1, py + ph, 0.005, wc(P.wood));
            }
            for (let k = 0; k < 3; k++) {
              const rv = q0 + (k / 2) * (q1 - q0);
              f.rbox(s, p0 - 0.004, rv - 0.004, p1 + 0.004, rv + 0.004, py + ph + 0.005, 0.005, wc(P.woodLight));
            }
            f.box(s, p0 + 0.02, py, q1 - 0.015, 0.026, 0.014, 0.022, wc(P.wood), { top: wc(P.hedge) });
          }
        });
      }
    } else if (roofKind === 'shedClerestory') {
      const a0 = bu0 + 0.016, a1 = bu1 - 0.016, b0 = v0 + 0.02, b1 = v1 - 0.02;
      const yL = topY + 0.003, yH = yL + 0.066;
      const mCol = style === 'classical' ? roofCol : wc(SLATE);
      f.quad(s, [a1, yL, b0], [a0, yL, b0], [a0, yH, b0], [a1, yH, b0], wall);
      f.tri(s, [a1, yL, b1], [a1, yL, b0], [a1, yH, b0], wall);
      f.tri(s, [a0, yL, b0], [a0, yL, b1], [a0, yH, b0], shade(wall, 0.92));
      f.quad(s, [a0, yL, b1], [a1, yL, b1], [a1, yH, b0], [a0, yH, b0], mCol);
      // Glazed clerestory ribbon along the raised rear wall & skylight inset on the slope
      const clEmis = !boarded && lit > 0 ? 0.62 : 0;
      const clBat = clEmis > 0 ? f.b.e : f.b.g;
      const cw = (a1 - a0) * 0.74;
      if (cw > 0.06) {
        f.face(clBat, (a0 + a1) / 2, b0, 0, -1, -cw / 2, cw / 2, yL + 0.022, yH - 0.012, boarded ? rgb('#232a33') : P.winDay, clEmis, 0.003);
        const s0 = b0 + (b1 - b0) * 0.25, s1 = b0 + (b1 - b0) * 0.65;
        const sy0 = yH + (yL - yH) * 0.25 + 0.004, sy1 = yH + (yL - yH) * 0.65 + 0.004;
        f.quad(f.b.g, [(a0 + a1) / 2 - cw * 0.36, sy1, s1], [(a0 + a1) / 2 + cw * 0.36, sy1, s1], [(a0 + a1) / 2 + cw * 0.36, sy0, s0], [(a0 + a1) / 2 - cw * 0.36, sy0, s0], boarded ? rgb('#232a33') : MUTED_GLASS, !boarded && lit > 0 ? 2.48 : 0);
      }
      chimneyStack(f, bu1 - 0.045, v0 + 0.06, yL + 0.02, 0.07, wc(P.bricks[0]), 0.032);
    } else if (roofKind === 'butterfly') {
      const a0 = bu0 + 0.008, a1 = bu1 - 0.008, b0 = v0 + 0.008, b1 = v1 - 0.008;
      const bm = (b0 + b1) / 2;
      const yL = topY + 0.003, yH = yL + 0.042;
      const mCol = wc(P.steelDark);
      f.quad(s, [a0, yH, b1], [a1, yH, b1], [a1, yL, bm], [a0, yL, bm], mCol);
      f.quad(s, [a0, yL, bm], [a1, yL, bm], [a1, yH, b0], [a0, yH, b0], shade(mCol, 0.92));
      f.tri(s, [a1, yL, b1], [a1, yL, bm], [a1, yH, b1], wall);
      f.tri(s, [a1, yL, bm], [a1, yL, b0], [a1, yH, b0], wall);
      f.tri(s, [a0, yL, bm], [a0, yL, b1], [a0, yH, b1], shade(wall, 0.92));
      f.tri(s, [a0, yL, b0], [a0, yL, bm], [a0, yH, b0], shade(wall, 0.92));
    } else if (roofKind === 'deck') {
      if (!boarded) roofDeck(f, bu0 + 0.03, v0 + 0.03, bu1 - 0.03, v1 - 0.03, topY, lot.tx * 5 + i, { lit: boarded ? 0 : lit, boarded });
    } else if (!boarded) {
      if (bu1 - bu0 >= 0.26) {
        roofClutter(f, bu0, v0, bu1, v1, topY, lot.tx + i, { tank: false, wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'residential', floors: fl });
      } else {
        chimneyStack(f, bu1 - 0.04, v0 + 0.06, topY, 0.075, wc(P.bricks[0]), 0.032);
      }
    }
    if (!boarded && !oldTown) {
      const fv = hv - 0.035; // inside [v1 + 0.022 .. hv - 0.024] (v1 = hv - 0.10)
      if (isShop && bu1 - bu0 > 0.26) {
        const pu = Math.abs(um) < 0.06 ? (um >= 0 ? Math.min(bu1 - 0.05, 0.08) : Math.max(bu0 + 0.05, -0.08)) : um;
        emitFrontageProp(f, pu, fv, 0.008, hb(223) < 0.5 ? 'cafe' : 'planter', wc(P.wood));
      } else if (!isShop && bu1 - bu0 > 0.3 && hb(224) < 0.65) {
        const pu = um - 0.095;
        if (Math.abs(pu) > 0.055 && pu > bu0 + 0.03) {
          emitFrontageProp(f, pu, fv, 0.008, hb(225) < 0.45 ? 'kiosk' : 'planter', wc(P.wood));
        }
      }
    }
    if (hasRearGarden && !boarded) {
      detail(f, () => {
        // Low garden hedge dividers between rowhouse rear yards + compact stone rear terrace
        if (i > 0 && v0 - (-hv + 0.04) > 0.14) {
          f.rbox(s, bu0 - 0.008, -hv + 0.04, bu0 + 0.004, v0 - 0.036, 0.008, 0.022, wc(P.hedge));
        }
        if (v0 - (-hv + 0.05) > 0.12 && bu1 - bu0 > 0.18) {
          f.rbox(s, bu0 + 0.03, v0 - 0.085, bu1 - 0.03, v0 - 0.026, 0.008, 0.005, wc(P.limestone[1]));
        }
      });
      if (v0 - (-hv + 0.05) > 0.14 && bu1 - bu0 > 0.18) {
        // each household keeps its own things at the bottom of the garden
        const kinds = yardKinds(lot.era);
        const first = Math.floor(hb(643) * kinds.length);
        for (const [n, pu] of [[0, bu0 + 0.075], [1, bu1 - 0.075]] as const) {
          if (n === 1 && bu1 - bu0 < 0.26) continue;
          yardProp(lot, kinds[(first + n * 2 + i) % kinds.length], pu, -hv + 0.095, 0.12, 0.09, i * 3 + n);
        }
      }
      if (i % 2 === 0 || bays <= 3) {
        const gy = (-hv + 0.05 + (v0 - 0.04)) * 0.5;
        if (v0 - (-hv + 0.05) > 0.14) {
          f.tree(um, gy, 0.40 + (i % 2) * 0.06, hb(221));
        }
      }
    }
  }
  if (!boarded && r(55) > 0.5) lampPost(f, 0, hv - 0.04, 0.008, 0.085, lit > 0);
}

function buildVilla(lot: Lot): void {
  const { f, hu, hv, style, level, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawnDark));
  fence(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, 0.038, wc(P.limestone[1]), 0.18);

  const u0 = -hu + 0.09, u1 = hu - 0.09, v0 = -hv + 0.09, v1 = hv - 0.11;
  const wall = wc(style === 'glass' ? P.modern[0] : style === 'brick' ? P.bricks[4] : pick(P.stucco, r(1)));
  const trim = wc(P.limestone[2]);
  const roof = wc(style === 'glass' ? FLAT_ROOF[0] : pick(VILLA_ROOFS, (r(14) + lot.era * 0.21) % 1));
  const fl = Math.min(3, 1 + Math.ceil(level * 0.7));
  const isModern = style === 'glass' || (lot.era >= 5 && style !== 'classical' && style !== 'brick');

  // Main rear pavilion + two courtyard wings (U-shape with non-overlapping blind abutments)
  const backV0 = v0, backV1 = v0 + (v1 - v0) * 0.54;
  const mainFh = fl === 1 ? FLOOR_H * 1.12 : FLOOR_H;
  const topY = windowedBlock(f, u0, backV0, u1, backV1, 0.008, fl, {
    wall,
    trim,
    roof,
    bayW: 0.15,
    lit,
    boarded,
    floorH: mainFh,
    entrance: false,
    cornice: isModern,
    parapet: isModern,
    clutter: false, // villa places its own roofClutter below (avoid duplicate coplanar roof garden)
  }, lot.tx * 83 + lot.ty);
  // Left & right wings inset on outer u by 0.003, offset +0.002 from backV1, blind: [2]
  const wingW = (u1 - u0) * 0.3;
  const wingFl = Math.max(1, fl - 1);
  const wingFh = wingFl === fl ? FLOOR_H * 0.86 : FLOOR_H;
  const wV0 = backV1 + 0.002, wV1 = v1 - 0.04;
  const wTop = windowedBlock(f, u0 + 0.003, wV0, u0 + wingW, wV1, 0.008, wingFl, {
    wall: shade(wall, 0.98),
    trim,
    roof,
    bayW: 0.14,
    lit,
    boarded,
    floorH: wingFh,
    blind: [2],
    entrance: false,
    cornice: isModern,
    parapet: isModern,
    era: lot.era,
    style,
    use: 'residential',
  }, lot.tx * 89 + lot.ty);
  windowedBlock(f, u1 - wingW, wV0, u1 - 0.003, wV1, 0.008, wingFl, {
    wall: shade(wall, 0.98),
    trim,
    roof,
    bayW: 0.14,
    lit,
    boarded,
    floorH: wingFh,
    blind: [2],
    entrance: false,
    cornice: isModern,
    parapet: isModern,
    era: lot.era,
    style,
    use: 'residential',
  }, lot.tx * 91 + lot.ty);

  if (!isModern) {
    pitchedRoof(f, u0, backV0, u1, backV1, topY, 0.1, roof, {
      kind: 'hip',
      overhang: 0.022,
      trim,
      dormers: fl >= 2 ? 1 : 0,
      lit: boarded ? 0 : lit,
      seed: lot.tx * 83 + lot.ty,
      chimney: { u: u1 - 0.09, v: backV0 + 0.06, col: wc(P.bricks[0]) },
    });
    chimneyStack(f, u0 + 0.09, backV0 + 0.06, topY + 0.04, 0.085, wc(P.bricks[0]), 0.036);
    pitchedRoof(f, u0 + 0.003, wV0, u0 + wingW, wV1, wTop, 0.068, roof, { kind: 'hip', overhang: 0.014, trim });
    pitchedRoof(f, u1 - wingW, wV0, u1 - 0.003, wV1, wTop, 0.068, roof, { kind: 'hip', overhang: 0.014, trim });
    // 4-column courtyard loggia arcade along backV1
    const cSpan = u1 - wingW - (u0 + wingW) - 0.04;
    if (cSpan > 0.12) {
      const lU0 = -cSpan / 2, lU1 = cSpan / 2;
      for (let k = 0; k < 4; k++) {
        const cu = lU0 + (k / 3) * cSpan;
        f.cyl(s, cu, 0.015, backV1 + 0.036, 0.011, FLOOR_H * 0.72, trim, 6);
      }
      f.rbox(s, lU0 - 0.01, backV1 + 0.004, lU1 + 0.01, backV1 + 0.048, 0.015 + FLOOR_H * 0.72, 0.014, roof, { top: shade(roof, 1.06) });
    }
  } else {
    // Modernist villa accents: wood soffit bands, pergola & roof garden/HVAC
    band(f, u0, backV0, u1, backV1, topY - 0.01, 0.012, 0.018, wc(P.woodLight));
    if (!boarded) {
      roofClutter(f, u0, backV0, u1, backV1, topY, lot.tx * 5 + lot.ty, { green: r(11) > 0.4, tank: false, wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'residential', floors: fl });
      // Timber pergola over courtyard edge
      const pW = Math.min(0.18, (u1 - u0 - wingW * 2) * 0.7);
      if (pW > 0.08) {
        const wood = wc(P.woodLight);
        const postH = FLOOR_H * 0.68;
        const strH = 0.008;
        for (const pu of [-pW / 2, pW / 2]) {
          f.box(s, pu, 0.015, backV1 + 0.045, 0.012, postH, 0.012, wood);
          f.rbox(s, pu - 0.006, backV1, pu + 0.006, backV1 + 0.055, 0.015 + postH, strH, wood);
        }
        for (let b = 0; b < 4; b++) {
          const bv = backV1 + 0.01 + (b / 3) * 0.04;
          f.rbox(s, -pW / 2 - 0.01, bv - 0.005, pW / 2 + 0.01, bv + 0.005, 0.015 + postH + strH, 0.009, wood);
        }
      }
    }
  }
  if (!boarded) {
    // the house itself: a double door under a hood facing the court, floor band and pipes round the back
    const court = wallOf(u0, backV0, u1, backV1, 0);
    for (const t of [-0.018, 0.018]) backDoor(lot, court, t, 0.015, wc(pick(DOORS, r(635))), trim);
    const rear = wallOf(u0, backV0, u1, backV1, 2);
    backDoor(lot, rear, (r(636) - 0.5) * (rear.w - 0.2), 0.008, wc(pick(DOORS, r(637))), trim);
    wallServices(lot, rear, 0.008, topY - 0.012, r(636) >= 0.5 ? 1 : -1);
    if (fl < 2) pilasters(lot, rear, 0.008, topY - 0.02, 3, trim);
    if (!isModern && lot.era >= 2 && r(638) < 0.55) {
      // a little cupola with its own cap on the main roof
      const cv = (backV0 + backV1) / 2, cy = topY + 0.075;
      detail(f, () => {
        f.box(s, 0, cy, cv, 0.06, 0.053, 0.06, wall);
        for (const side of [0, 1, 2, 3] as const) {
          const [nu, nv] = SIDE_N[side];
          f.face(s, nu * 0.03, cv + nv * 0.03, nu, nv, -0.011, 0.011, cy + 0.018, cy + 0.042, rgb('#2c3138'), 0, 0.002);
        }
        f.box(s, 0, cy + 0.053, cv, 0.076, 0.007, 0.076, trim);
        f.dome(s, 0, cy + 0.06, cv, 0.034, shade(roof, 1.1), 8, 3, 0.9);
        f.box(f.b.m, 0, cy + 0.09, cv, 0.005, 0.02, 0.005, BRONZE);
      });
    }
  }
  // Courtyard stone terrace, walkway & swimming pool
  pad(f, u0 + wingW + 0.002, backV1 + 0.002, u1 - wingW - 0.002, v1 - 0.03, wc(P.limestone[2]), 0.008, 0.007);
  f.rbox(s, -0.045, v1 - 0.03, 0.045, hv - 0.025, 0.008, 0.006, trim);
  // Stone gate piers flanking front fence gap
  for (const gu of [-0.11, 0.11]) f.box(s, gu, 0.008, hv - 0.028, 0.04, 0.056, 0.04, trim);
  detail(f, () => {
    // stone urns beside the path, planted while the house is lived in
    for (const gu of [-0.085, 0.085]) {
      f.cyl(s, gu, 0.008, v1 - 0.012, 0.012, 0.022, trim, 6, 0.018, shade(trim, 0.8));
      if (!boarded) f.dome(s, gu, 0.03, v1 - 0.012, 0.015, pick(SHRUBS, r(639)), 5, 2, 1.3);
    }
  });
  if (!boarded) {
    const pw = (u1 - u0 - wingW * 2) * 0.65;
    if (pw > 0.08) {
      f.rbox(s, -pw / 2 - 0.01, backV1 + 0.055, pw / 2 + 0.01, v1 - 0.065, 0.015, 0.007, trim);
      f.rbox(f.b.g, -pw / 2, backV1 + 0.065, pw / 2, v1 - 0.075, 0.016, 0.008, P.water, { e: lit > 0 ? 3.24 : 0 });
    }
    f.tree(-hu + 0.1, hv - 0.1, 0.5, r(12), style === 'classical');
    f.tree(hu - 0.1, hv - 0.1, 0.5, r(13), style === 'classical');
    // wing fronts: window dressing that grows with the level
    const shutter = wc(pick(DOORS, r(615)));
    for (const [a, b, outer] of [[u0 + 0.003, u0 + wingW, -1], [u1 - wingW, u1 - 0.003, 1]]) {
      const w = wallOf(a, wV0, b, wV1);
      const bays = Math.max(1, Math.round((b - a) / 0.14));
      const upperY = 0.008 + wingFh + 0.025;
      if (!isModern) {
        windowTrim(lot, w, { y: 0.04, bays }, { sill: trim, shutters: level >= 2 ? shutter : undefined });
        if (wingFl >= 2) windowTrim(lot, w, { y: upperY, bays }, { shutters: level >= 2 ? shutter : undefined, boxes: level >= 3 });
        if (level >= 3) {
          if (style === 'brick') brickCourse(lot, w, 0.04 + FLOOR_H * 0.62 + 0.01, wc(shade(P.bricks[2], 0.82)));
          else quoins(lot, w, 0.04, wTop - 0.01, wc(P.limestone[0]));
        }
        if (level >= 2) drainpipe(lot, w, outer * (w.w / 2 - 0.008), 0.036, wTop - 0.012);
      } else if (level >= 2) {
        wallLantern(lot, w, -outer * (w.w / 2 - 0.016), 0.07);
        if (level >= 3) acUnit(lot, wallOf(a, wV0, b, wV1, outer < 0 ? 3 : 1), 0, 0.075);
      }
    }
    if (level >= 2) {
      const on = lit > 0;
      detail(f, () => {
        // lanterns on the gate piers
        for (const gu of [-0.11, 0.11]) f.box(on ? f.b.e : s, gu, 0.064, hv - 0.028, 0.018, 0.019, 0.018, on ? LAMP_ON : LAMP_OFF, on ? { e: 2.76 } : undefined);
      });
      const side = u1 - wingW - 0.032;
      roofPlanter(lot, -side + 0.006, 0.015, v1 - 0.05);
      roofPlanter(lot, side - 0.006, 0.015, v1 - 0.05);
      if (level >= 3 && pw > 0.08) {
        const lv = (backV1 + v1) / 2;
        detail(f, () => {
          // sun loungers and a parasol beside the pool
          for (const dv of [-0.034, 0.034]) f.box(s, -side, 0.015, lv + dv, 0.022, 0.01, 0.048, wc(P.white));
          f.box(f.b.m, side - 0.008, 0.015, lv, 0.005, 0.052, 0.005, P.steelDark);
          f.cyl(s, side - 0.008, 0.06, lv, 0.03, 0.018, wc(pick(P.awnings, r(616))), 6, 0.002);
        });
      }
    }
    if (isModern && level >= 3) satDish(lot, u1 - 0.07, topY, backV0 + 0.07);
  }
}

/**
 * Street-front finishing for an apartment block built from kit floors (shop ground floor, then FLOOR_H
 * storeys up to `topY`): lanterns and a downpipe, air-conditioners from the industrial age on, window
 * boxes on older fronts, and at level 3 corner stones or a brick course.
 */
function dressApartmentFront(lot: Lot, w: Wall, topY: number, o: { piers?: boolean; podium?: boolean } = {}): void {
  const { level, era, style, r } = lot;
  if (!lived(lot) || w.w < 0.14) return;
  const base = 0.008, gH = FLOOR_H * 1.5;
  const upper = Math.round((topY - base - gH - 0.025) / FLOOR_H);
  if (level >= 2) {
    wallLantern(lot, w, -w.w / 2 + 0.014, base + 0.078);
    wallLantern(lot, w, w.w / 2 - 0.03, base + 0.078);
  }
  if (upper < 1) return;
  const glassy = style === 'glass';
  if (!glassy && !o.podium) drainpipe(lot, w, w.w / 2 - 0.009, base + 0.04, topY - 0.054);
  const bays = Math.max(1, Math.round(w.w / 0.1));
  const bw = w.w / bays;
  const rowY = (k: number): number => base + gH + k * FLOOR_H + 0.025;
  if (era >= 4 || glassy) {
    const used = new Set<string>();
    const first = Math.floor(r(617) * bays);
    for (let j = 0; j < level + 1 && !o.podium; j++) {
      const i = (first + j * 3) % bays, k = (j + Math.floor(r(618) * upper)) % upper;
      if (used.has(`${i}:${k}`)) continue;
      used.add(`${i}:${k}`);
      acUnit(lot, w, -w.w / 2 + (i + 0.5) * bw, rowY(k) - 0.021);
    }
  } else if (level >= 2) {
    const phase = r(619) < 0.5 ? 0 : 1;
    windowTrim(lot, w, { y: rowY(0), bays }, { boxes: true, skip: (tt) => (Math.round((tt + w.w / 2) / bw - 0.5) + phase) % 2 === 1 });
  }
  const classical = style === 'classical' || style === 'pantheon';
  if (classical && level >= 2 && !o.podium && upper >= 2) {
    windowTrim(lot, w, { y: rowY(upper >= 3 ? 1 : 0), bays }, { key: weatherCol(lot, P.limestone[2]) });
  }
  if (level >= 3 && !o.podium) {
    if (classical && !o.piers && upper < 5) quoins(lot, w, rowY(0) - 0.012, topY - 0.06, weatherCol(lot, P.limestone[0]));
    else if (style === 'brick' || era === 4) brickCourse(lot, w, rowY(0) + FLOOR_H * 0.62 + 0.01, weatherCol(lot, shade(P.bricks[2], 0.8)));
    if (upper >= 2 && !glassy) windowTrim(lot, w, { y: rowY(upper - 1), bays }, { boxes: true, skip: (tt) => Math.round((tt + w.w / 2) / bw - 0.5) % 3 !== 1 });
  }
}

/** The service side of a block of flats: stairwell doors, rain pipes to the roof and a floor band. */
function dressFlatsRear(lot: Lot, w: Wall, topY: number, band: RGB): void {
  // the pinned art-deco look keeps its exact geometry
  if (!lived(lot) || w.w < 0.2 || (lot.theme === 'brick_art_deco' && lot.level === 3)) return;
  const doors = w.w >= 0.5 ? [-w.w * 0.27, w.w * 0.27] : [(lot.r(644) - 0.5) * (w.w - 0.14)];
  const leaf = pick(DOORS, lot.r(645));
  for (const t of doors) backDoor(lot, w, t, 0.008, leaf);
  const h = Math.min(topY - 0.02, 0.008 + FLOOR_H * 6);
  detail(lot.f, () => {
    // rain pipes: two on the corners and, on a wide block, one up the middle
    const mid = w.w >= 0.5 ? [(lot.r(646) - 0.5) * 0.1] : [];
    for (const t of [-w.w / 2 + 0.014, w.w / 2 - 0.014, ...mid]) wallBox(lot.f, lot.f.b.m, w, t - 0.004, t + 0.004, 0.008, h, -0.0022, 0.0158, P.steelDark);
  });
  detail(lot.f, () => {
    wallBox(lot.f, lot.f.b.m, w, doors[0] + 0.036, doors[0] + 0.066, 0.024, 0.05, -0.001, 0.0135, AC_BODY);
    wallBox(lot.f, lot.f.b.s, w, -w.w / 2 + 0.002, w.w / 2 - 0.002, 0.008 + FLOOR_H - 0.004, 0.008 + FLOOR_H + 0.005, -0.001, 0.0085, band, shade(band, 1.08));
  });
}

function buildApartment(lot: Lot): void {
  const { f, hu, hv, style, level, density, era, r, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const area = lot.w * lot.h;
  const historic = style === 'medieval' || era <= 2;
  const core = jitteredCore(lot);
  const floors = Math.min(
    18,
    Math.round(4 + 12 * core),
    Math.max(3, 2 + level * 2 + density + (area >= 4 ? 3 : 0) + (r(1) > 0.6 ? 1 : 0))
  );
  let mk: MatKind = historic || style === 'pantheon' ? 'brick' : lotMaterialKind(lot);
  const lowRise = !historic && style !== 'pantheon' && core < 0.6 && r(21) < 0.3;
  if (lowRise) mk = 'brownstone';
  const sb = !historic && area < 4 && r(17) < 0.3 ? 0.05 : 0;
  const gap = !historic && area < 2 && core < 0.7 ? 0.05 : 0;
  const u0 = -hu + MARGIN + gap, u1 = hu - MARGIN - gap, v0 = -hv + MARGIN + gap, v1 = hv - MARGIN - gap - sb;
  if (sb > 0 && !boarded) f.tree(hu - 0.1, hv - 0.08, 0.48, r(18));
  if (gap > 0 && !boarded && r(22) < 0.33) f.tree(-hu + 0.1, -hv + 0.1, 0.44, r(23));

  const arch = r(26);
  const seed = lot.tx * 101 + lot.ty;
  const preservePinnedDeco = lot.theme === 'brick_art_deco' && lot.level === 3;
  const allowNewCrown = !preservePinnedDeco && (lot.level >= 3 || floors >= 4);
  const corner = boarded || preservePinnedDeco ? -1 : cornerSide(lot);
  const aptCtx = { era: lot.era, style, use: 'residential' as const, legacyClutter: preservePinnedDeco };

  if (historic) {
    // Articulated perimeter courtyard insula (non-overlapping 4 wings + terracotta pitched roofs)
    const wall = wc(pick(P.bricks, r(2)));
    const trim = wc(P.limestone[1]);
    const roof = wc(terracottaRoof(lot));
    const fl = Math.min(5, floors);
    const du = u1 - u0, dv = v1 - v0;
    const wD = Math.min(du, dv) * 0.32;
    if (du > 0.64 && dv > 0.64) {
      const fTop = windowedBlock(f, u0, v1 - wD, u1, v1, 0.008, fl, {
        wall, trim, roof, shop: true, shopUnits: true, awning: pick(P.awnings, r(3)), lit, boarded, cornice: false, parapet: false,
      }, seed);
      const bTop = windowedBlock(f, u0, v0, u1, v0 + wD, 0.008, fl, {
        wall, trim, roof, entrance: false, lit, boarded, cornice: false, parapet: false,
      }, seed + 5);
      const sideFl = Math.max(1, fl - 1);
      const sideFh = sideFl === fl ? FLOOR_H * 0.86 : FLOOR_H;
      const sv0 = v0 + wD + 0.006, sv1 = v1 - wD - 0.006;
      const sTopL = windowedBlock(f, u0 + 0.003, sv0, u0 + wD, sv1, 0.008, sideFl, {
        wall: shade(wall, 0.98), trim, roof, lit, boarded, blind: [0, 2], floorH: sideFh, cornice: false, parapet: false,
      }, seed + 11);
      windowedBlock(f, u1 - wD, sv0, u1 - 0.003, sv1, 0.008, sideFl, {
        wall: shade(wall, 0.98), trim, roof, lit, boarded, blind: [0, 2], floorH: sideFh, cornice: false, parapet: false,
      }, seed + 17);
      pitchedRoof(f, u0, v1 - wD, u1, v1, fTop, 0.09, roof, { kind: 'hip', overhang: 0.016, trim, dormers: 2, lit: boarded ? 0 : lit, seed, chimney: { u: u1 - 0.08, v: v1 - wD * 0.5, col: wc(P.bricks[0]) } });
      pitchedRoof(f, u0, v0, u1, v0 + wD, bTop, 0.09, roof, { kind: 'hip', overhang: 0.016, trim, chimney: { u: u0 + 0.08, v: v0 + wD * 0.5, col: wc(P.bricks[0]) } });
      pitchedRoof(f, u0 + 0.003, sv0, u0 + wD, sv1, sTopL, 0.06, roof, { kind: 'gable', ridgeU: false, overhang: 0.01, trim, gableWall: wall });
      pitchedRoof(f, u1 - wD, sv0, u1 - 0.003, sv1, sTopL, 0.06, roof, { kind: 'gable', ridgeU: false, overhang: 0.01, trim, gableWall: wall });
      groundPlaza(f, u0 + wD + 0.004, sv0 + 0.002, u1 - wD - 0.004, sv1 - 0.002, 0.008, { col: wc(P.lawn), curb: trim, benches: !boarded });
      if (!boarded && du > 0.8) f.tree(0, 0, 0.45, r(29));
      if (!boarded && !preservePinnedDeco && du - wD * 2 > 0.24) {
        const wu = du > 0.8 ? u0 + wD + 0.09 : 0;
        detail(f, () => {
          // Carved stone insula courtyard well with iron cross-hoop
          f.cyl(f.b.s, wu, 0.019, 0, 0.026, 0.026, trim, 8, 0.026, rgb('#2c3a44'));
          f.box(f.b.m, wu - 0.022, 0.045, 0, 0.005, 0.036, 0.005, P.steelDark);
          f.box(f.b.m, wu + 0.022, 0.045, 0, 0.005, 0.036, 0.005, P.steelDark);
          f.rbox(f.b.m, wu - 0.025, -0.004, wu + 0.025, 0.004, 0.079, 0.005, P.steelDark);
        });
      }
      dressApartmentFront(lot, wallOf(u0, v1 - wD, u1, v1), fTop);
      dressFlatsRear(lot, wallOf(u0, v0, u1, v1, 2), fTop, trim);
    } else {
      const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, fl, {
        wall, trim, roof, shop: true, shopUnits: true, awning: pick(P.awnings, r(3)), lit, boarded, cornice: false, parapet: false,
      }, seed);
      pitchedRoof(f, u0, v0, u1, v1, topY, 0.11, roof, {
        kind: r(4) > 0.45 ? 'clipped_gable' : 'hip',
        overhang: 0.022,
        gableWall: wall,
        trim,
        dormers: 2,
        lit: boarded ? 0 : lit,
        seed,
        chimney: true,
      });
      dressApartmentFront(lot, wallOf(u0, v0, u1, v1), topY);
      dressFlatsRear(lot, wallOf(u0, v0, u1, v1, 2), topY, trim);
    }
  } else if (mk === 'glass') {
    const podiumFl = Math.min(3, Math.ceil(floors * 0.25));
    const tFl = Math.max(3, floors - podiumFl);
    const useGlassCrown = allowNewCrown && r(39) < 0.55;
    const crownKind = r(40) < 0.5 ? 'vault' : 'pergola';
    if (arch >= 0.78 && u1 - u0 > 0.65) {
      // Chamfered podium + asymmetric offset curtain tower with roof garden terrace
      const pTop = chamferedBlock(f, u0, v0, u1, v1, 0.008, podiumFl, 0.1, {
        wall: wc(P.concrete[1]), trim: wc(P.steel), roof: wc(FLAT_ROOF[1]), shop: true, lit, boarded,
      }, seed + 3);
      dressApartmentFront(lot, wallOf(u0 + 0.1, v0, u1 - 0.1, v1), pTop, { podium: true });
      dressFlatsRear(lot, wallOf(u0 + 0.1, v0, u1 - 0.1, v1, 2), pTop, wc(P.steel));
      if (!preservePinnedDeco && !boarded) {
        // Slim cantilevered steel & glass residential entry canopy with steady warm soffit strip
        const cw = Math.min(0.2, (u1 - u0 - 0.24) * 0.48);
        if (cw > 0.08) {
          detail(f, () => {
            const cy = 0.008 + FLOOR_H * 1.12;
            f.rbox(f.b.m, -cw / 2, v1 + 0.004, cw / 2, v1 + 0.044, cy, 0.008, P.steelDark);
            if (lit > 0) f.box(f.b.e, 0, cy - 0.004, v1 + 0.026, cw * 0.78, 0.004, 0.008, rgb('#ffe3a8'), { e: 2.78 });
          });
        }
      }
      const ins = (u1 - u0) * 0.1;
      const offV1 = Math.max(v0 + ins + 0.28, v1 - (v1 - v0) * 0.26);
      if (useGlassCrown) {
        glassCrownTower(lot, u0 + ins, v0 + ins, u1 - ins, offV1, pTop, tFl, crownKind, { boarded, lit, seed, needle: tFl >= 13 && r(20) < 0.35 });
      } else {
        curtainTower(lot, u0 + ins, v0 + ins, u1 - ins, offV1, pTop, tFl, { boarded, setbacks: tFl >= 9 && r(19) < 0.4, needle: tFl >= 13 && r(20) < 0.35 });
      }
      if (!boarded && v1 - offV1 > 0.14) roofGarden(f, u0 + ins + 0.02, offV1 + 0.02, u1 - ins - 0.02, v1 - 0.04, pTop, lot.tx + 7, { lit: boarded ? 0 : lit, boarded, legacy: preservePinnedDeco });
    } else if (arch >= 0.28 && arch < 0.54 && u1 - u0 > 0.64) {
      // L-shaped podium + corner plaza + glass tower
      const l = lShapeBlock(f, u0, v0, u1, v1, 0.008, podiumFl, {
        wall: wc(P.concrete[1]), trim: wc(P.steel), roof: wc(FLAT_ROOF[1]), shop: true, lit, boarded, flipU: r(27) > 0.5, courtyardCol: wc(P.limestone[2]), seed, ...aptCtx,
        ...(preservePinnedDeco ? {} : { clutter: false }),
      });
      if (!boarded) {
        const cu = (l.courtRect[0] + l.courtRect[2]) / 2, cv = (l.courtRect[1] + l.courtRect[3]) / 2;
        f.tree(cu, cv, 0.44, r(28));
      }
      dressApartmentFront(lot, wallOf(l.wingRect[0], l.wingRect[1], l.wingRect[2], l.wingRect[3]), l.wingTopY, { podium: true });
      if (l.mainRect[1] <= v0 + 0.002) dressFlatsRear(lot, wallOf(l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], 2), l.topY, wc(P.steel));
      if (!preservePinnedDeco && !boarded) {
        const wm = (l.wingRect[0] + l.wingRect[2]) / 2;
        const cw = Math.min(0.18, (l.wingRect[2] - l.wingRect[0]) * 0.46);
        if (cw > 0.08) {
          detail(f, () => {
            const cy = 0.008 + FLOOR_H * 1.12;
            f.rbox(f.b.m, wm - cw / 2, l.wingRect[3] + 0.004, wm + cw / 2, l.wingRect[3] + 0.044, cy, 0.008, P.steelDark);
            if (lit > 0) f.box(f.b.e, wm, cy - 0.004, l.wingRect[3] + 0.026, cw * 0.78, 0.004, 0.008, rgb('#ffe3a8'), { e: 2.78 });
          });
        }
      }
      const ins = 0.06;
      if (useGlassCrown) {
        glassCrownTower(lot, l.mainRect[0] + ins, l.mainRect[1] + ins, l.mainRect[2] - ins, l.mainRect[3] - ins, l.topY, tFl, crownKind, { boarded, lit, seed });
      } else {
        curtainTower(lot, l.mainRect[0] + ins, l.mainRect[1] + ins, l.mainRect[2] - ins, l.mainRect[3] - ins, l.topY, tFl, { boarded, setbacks: tFl >= 9 && r(19) < 0.4 });
      }
    } else {
      const pTop = windowedBlock(f, u0, v0, u1, v1, 0.008, podiumFl, {
        wall: wc(P.concrete[1]),
        trim: wc(P.steel),
        roof: wc(FLAT_ROOF[1]),
        shop: true,
        awning: pick(P.awnings, r(4)),
        awningSides: corner >= 0 ? [corner] : undefined,
        lit,
        boarded,
        ...aptCtx,
        ...(preservePinnedDeco ? {} : { clutter: false }),
      }, lot.tx * 103 + lot.ty);
      dressApartmentFront(lot, wallOf(u0, v0, u1, v1), pTop, { podium: true });
      dressFlatsRear(lot, wallOf(u0, v0, u1, v1, 2), pTop, wc(P.steel));
      const ins = (u1 - u0) * 0.09;
      if (lot.level >= 3 && !boarded) for (const side of [-1, 1]) roofPlanter(lot, side * (u1 - u0) * 0.25, pTop, v1 - ins / 2);
      if (useGlassCrown) {
        glassCrownTower(lot, u0 + ins, v0 + ins, u1 - ins, v1 - ins, pTop, tFl, crownKind, { boarded, lit, seed, needle: tFl >= 13 && r(20) < 0.35 });
      } else {
        curtainTower(lot, u0 + ins, v0 + ins, u1 - ins, v1 - ins, pTop, tFl, { boarded, setbacks: tFl >= 9 && r(19) < 0.4, needle: tFl >= 13 && r(20) < 0.35 });
      }
    }
  } else if (style === 'pantheon') {
    let cy = 0.008;
    let inset = 0;
    const tiers = area >= 4 ? 3 : 2;
    for (let t = 0; t < tiers; t++) {
      const tu0 = u0 + inset, tu1 = u1 - inset, tv0 = v0 + inset, tv1 = v1 - inset;
      const tierFl = Math.max(2, Math.round(floors / tiers));
      const nextY = windowedBlock(f, tu0, tv0, tu1, tv1, cy, tierFl, {
        wall: wc(P.marble[t % P.marble.length]), trim: wc(P.limestone[2]), roof: wc(P.greenRoof[0]), shop: t === 0, lit, boarded, clutter: false,
      }, lot.tx * 107 + lot.ty + t);
      if (!boarded) roofGarden(f, tu0 + 0.02, tv0 + 0.02, tu1 - 0.02, tv1 - 0.02, nextY, lot.tx + t, { lit: boarded ? 0 : lit, boarded, legacy: preservePinnedDeco });
      if (t === 0) dressApartmentFront(lot, wallOf(tu0, tv0, tu1, tv1), nextY);
      if (t === 0) dressFlatsRear(lot, wallOf(tu0, tv0, tu1, tv1, 2), nextY, wc(P.limestone[2]));
      cy = nextY;
      inset += Math.min(0.14, (u1 - u0) * 0.14);
    }
  } else {
    // Masonry mid/high-rise with courtyard, L-shape, H/U-shape, chamfered, and asymmetric podium variety
    const { wall: w0, trim: t0 } = lotWalls(lot, mk);
    const wall = wc(w0);
    const trim = wc(t0);
    const roof = wc(pick(FLAT_ROOF, r(10)));
    const fl = mk === 'brownstone' ? Math.max(3, Math.min(5, floors)) : floors;
    const awningCol = pick(P.awnings, r(11));
    const cRoll = r(35);
    const crownRoofCol = wc(mk === 'limestone' ? P.copper : style === 'classical' ? P.terracotta : SLATE);
    const cornerSides = corner >= 0 ? [0, corner] : undefined;
    const cornerAwnings = corner >= 0 ? [corner] : undefined;

    if (area >= 2 && arch < 0.28) {
      // Multi-tile Perimeter Courtyard Insula
      const du = u1 - u0, dv = v1 - v0;
      const wD = Math.min(du, dv) * 0.28;
      const crownOn = allowNewCrown && cRoll < 0.78;
      const noParapet = crownOn && cRoll < 0.54;
      const fTop = windowedBlock(f, u0, v1 - wD, u1, v1, 0.008, fl, {
        wall, trim, roof, shop: true, shopUnits: true, shopSides: cornerSides, awningSides: cornerAwnings, awning: awningCol, piers: mk === 'brick', lit, boarded,
        parapet: !noParapet, clutter: !crownOn, ...aptCtx,
      }, seed);
      const bTop = windowedBlock(f, u0, v0, u1, v0 + wD, 0.008, fl, {
        wall, trim, roof, piers: mk === 'brick', lit, boarded,
        ...(preservePinnedDeco ? {} : { entrance: false }),
        parapet: !noParapet, clutter: !crownOn, ...aptCtx,
      }, seed + 7);
      const sv0 = v0 + wD + (preservePinnedDeco ? 0.002 : 0.006), sv1 = v1 - wD - (preservePinnedDeco ? 0.002 : 0.006);
      const sTopL = windowedBlock(f, u0 + 0.003, sv0, u0 + wD, sv1, 0.008, Math.max(2, fl - 1), {
        wall: shade(wall, 0.98), trim, roof, lit, boarded, blind: [0, 2],
        parapet: !noParapet, clutter: !crownOn, ...aptCtx,
      }, seed + 13);
      windowedBlock(f, u1 - wD, sv0, u1 - 0.003, sv1, 0.008, Math.max(2, fl - 1), {
        wall: shade(wall, 0.98), trim, roof, lit, boarded, blind: [0, 2],
        parapet: !noParapet, clutter: !crownOn, ...aptCtx,
      }, seed + 19);
      groundPlaza(f, u0 + wD + 0.004, sv0 + 0.002, u1 - wD - 0.004, sv1 - 0.002, 0.008, {
        col: wc(P.limestone[2]), curb: trim, fountain: !boarded, benches: !boarded, lit: !boarded && lit > 0,
      });
      if (!preservePinnedDeco && !boarded && (mk === 'brick' || mk === 'brownstone') && fl >= 4 && fl <= 8 && u1 - u0 > 0.5 && r(193) < 0.45) {
        ironFireEscape(f, (u0 + u1) / 2, v1, 0.008 + FLOOR_H * 1.5, fl - 1, FLOOR_H);
      }
      dressApartmentFront(lot, wallOf(u0, v1 - wD, u1, v1), fTop, { piers: mk === 'brick' });
      dressFlatsRear(lot, wallOf(u0, v0, u1, v1, 2), fTop, trim);
      if (crownOn) {
        if (cRoll < 0.28) {
          mansardPenthouse(f, u0, v1 - wD, u1, v1, fTop, wall, trim, crownRoofCol, lit, seed, boarded);
          mansardPenthouse(f, u0, v0, u1, v0 + wD, bTop, wall, trim, crownRoofCol, lit, seed + 5, boarded);
          mansard(f, u0 + 0.006, sv0 + 0.004, u0 + wD - 0.003, sv1 - 0.004, sTopL, 0.055, crownRoofCol, boarded ? 0 : lit, seed + 13);
          mansard(f, u1 - wD + 0.003, sv0 + 0.004, u1 - 0.006, sv1 - 0.004, sTopL, 0.055, crownRoofCol, boarded ? 0 : lit, seed + 19);
        } else if (cRoll < 0.54) {
          pitchedGableCrown(f, u0, v1 - wD, u1, v1, fTop, wall, trim, crownRoofCol, lit, seed, boarded);
          pitchedGableCrown(f, u0, v0, u1, v0 + wD, bTop, wall, trim, crownRoofCol, lit, seed + 5, boarded);
          pitchedGableCrown(f, u0 + 0.003, sv0, u0 + wD, sv1, sTopL, wall, trim, crownRoofCol, lit, seed + 13, boarded, true);
          pitchedGableCrown(f, u1 - wD, sv0, u1 - 0.003, sv1, sTopL, wall, trim, crownRoofCol, lit, seed + 19, boarded, true);
        } else {
          steppedPergolaCrown(f, u0, v1 - wD, u1, v1, fTop, wall, trim, wc(P.woodLight), lit, boarded);
          gabledMechPenthouse(f, u0, v0, u1, v0 + wD, bTop, wall, trim, crownRoofCol, lit, boarded, fl > 12);
        }
      } else if (!boarded) {
        roofClutter(f, u0, v1 - wD, u1, v1, fTop, seed, { wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'residential', floors: fl, legacy: preservePinnedDeco });
        roofClutter(f, u0, v0, u1, v0 + wD, bTop, seed + 3, { green: r(12) < 0.3, wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'residential', floors: fl, legacy: preservePinnedDeco });
      }
    } else if (arch < 0.54) {
      // L-Shape Wing + Pocket Forecourt
      const useDeco = fl > 9 && (mk === 'limestone' || mk === 'brick') && r(24) < 0.3;
      const crownOn = allowNewCrown && !useDeco && cRoll < 0.8;
      const noParapet = crownOn && cRoll < 0.55;
      const l = lShapeBlock(f, u0, v0, u1, v1, 0.008, fl, {
        wall, trim, roof, shop: true, shopUnits: true, awning: awningCol, piers: mk === 'brick' && fl >= 5, lit, boarded, flipU: r(27) > 0.5, seed, ...aptCtx,
        ...((crownOn || (useDeco && !preservePinnedDeco)) ? { clutter: false, parapet: !noParapet } : {}),
      });
      if (!boarded) {
        groundPlaza(f, l.courtRect[0], l.courtRect[1], l.courtRect[2], l.courtRect[3], 0.008, {
          col: wc(P.limestone[2]), curb: trim, benches: true, lamps: true, lit: lit > 0,
        });
        const cu = (l.courtRect[0] + l.courtRect[2]) / 2, cv = (l.courtRect[1] + l.courtRect[3]) / 2;
        if (l.courtRect[2] - l.courtRect[0] > 0.18) f.tree(cu, cv, 0.45, r(31));
        if ((mk === 'brick' || mk === 'brownstone') && fl >= 4 && fl <= 8 && l.wingRect[2] - l.wingRect[0] > 0.24 && r(193) < 0.5) {
          ironFireEscape(f, (l.wingRect[0] + l.wingRect[2]) / 2, v1, 0.008 + FLOOR_H * 1.5, fl - 2, FLOOR_H);
        }
      }
      dressApartmentFront(lot, wallOf(l.wingRect[0], l.wingRect[1], l.wingRect[2], l.wingRect[3]), l.wingTopY, { piers: mk === 'brick' && fl >= 5 });
      if (l.mainRect[1] <= v0 + 0.002) dressFlatsRear(lot, wallOf(l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], 2), l.topY, trim);
      if (useDeco && !boarded) {
        decoCrown(f, l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], l.topY, wall, trim, lit, seed);
      } else if (crownOn) {
        if (cRoll < 0.24) {
          mansardPenthouse(f, l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], l.topY, wall, trim, crownRoofCol, lit, seed, boarded);
          mansard(f, l.wingRect[0] + 0.004, l.wingRect[1] + 0.004, l.wingRect[2] - 0.004, l.wingRect[3] - 0.004, l.wingTopY, 0.055, crownRoofCol, boarded ? 0 : lit, seed + 17);
        } else if (cRoll < 0.48) {
          vaultedAtriumCrown(f, l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], l.topY, trim, P.steelDark, lit, boarded);
          gabledMechPenthouse(f, l.wingRect[0], l.wingRect[1], l.wingRect[2], l.wingRect[3], l.wingTopY, wall, trim, crownRoofCol, lit, boarded);
        } else if (cRoll < 0.68) {
          pitchedGableCrown(f, l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], l.topY, wall, trim, crownRoofCol, lit, seed, boarded);
          pitchedGableCrown(f, l.wingRect[0], l.wingRect[1], l.wingRect[2], l.wingRect[3], l.wingTopY, wall, trim, crownRoofCol, lit, seed + 17, boarded, true);
        } else {
          steppedPergolaCrown(f, l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], l.topY, wall, trim, wc(P.woodLight), lit, boarded);
          gabledMechPenthouse(f, l.wingRect[0], l.wingRect[1], l.wingRect[2], l.wingRect[3], l.wingTopY, wall, trim, crownRoofCol, lit, boarded);
        }
      } else if (!boarded) {
        roofClutter(f, l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], l.topY, seed, { green: r(12) < 0.25, tank: r(13) < 0.34, wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'residential', floors: fl, legacy: preservePinnedDeco });
      }
    } else if (arch < 0.78) {
      // H-Shape (large) or U-Shape Courtyard (1x1)
      const crownOn = allowNewCrown && cRoll < 0.89;
      const noParapet = crownOn && cRoll < 0.55;
      if (area >= 2 || u1 - u0 > 0.76) {
        const h = hShapeBlock(f, u0, v0, u1, v1, 0.008, fl, {
          wall, trim, roof, shop: true, shopUnits: true, awning: awningCol, piers: mk === 'brick', lit, boarded, seed, ...aptCtx,
          ...(crownOn ? { clutter: false, parapet: !noParapet } : {}),
        });
        const wW = (u1 - u0) * 0.31;
        dressApartmentFront(lot, wallOf(u0, v0, u0 + wW, v1), h.topY, { piers: mk === 'brick' });
        dressFlatsRear(lot, wallOf(u0, v0, u0 + wW, v1, 2), h.topY, trim);
        dressApartmentFront(lot, wallOf(u1 - wW, v0, u1, v1), h.topY, { piers: mk === 'brick' });
        dressFlatsRear(lot, wallOf(u1 - wW, v0, u1, v1, 2), h.topY, trim);
        if (!boarded) {
          groundPlaza(f, u0 + wW + 0.004, v1 - (v1 - v0) * 0.22 + 0.004, u1 - wW - 0.004, v1, 0.008, {
            col: wc(P.limestone[2]), curb: trim, planters: true, lamps: true, lit: lit > 0,
          });
          if ((mk === 'brick' || mk === 'brownstone') && fl >= 4 && fl <= 8 && wW > 0.24 && r(193) < 0.5) {
            ironFireEscape(f, u0 + wW / 2, v1, 0.008 + FLOOR_H * 1.5, fl - 1, FLOOR_H);
          }
        }
        if (crownOn) {
          if (cRoll < 0.28) {
            mansardPenthouse(f, u0, v0, u0 + wW, v1, h.topY, wall, trim, crownRoofCol, lit, seed + 5, boarded);
            mansardPenthouse(f, u1 - wW, v0, u1, v1, h.topY, wall, trim, crownRoofCol, lit, seed + 9, boarded);
          } else if (cRoll < 0.55) {
            pitchedGableCrown(f, u0, v0, u0 + wW, v1, h.topY, wall, trim, crownRoofCol, lit, seed + 5, boarded);
            pitchedGableCrown(f, u1 - wW, v0, u1, v1, h.topY, wall, trim, crownRoofCol, lit, seed + 9, boarded);
          } else {
            vaultedAtriumCrown(f, u0, v0, u0 + wW, v1, h.topY, trim, P.steelDark, lit, boarded);
            steppedPergolaCrown(f, u1 - wW, v0, u1, v1, h.topY, wall, trim, wc(P.woodLight), lit, boarded);
          }
        } else if (!boarded) {
          roofClutter(f, u0, v0, u0 + wW, v1, h.topY, seed + 5, { wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'residential', floors: fl, legacy: preservePinnedDeco });
          roofClutter(f, u1 - wW, v0, u1, v1, h.topY, seed + 9, { tank: r(13) < 0.4, wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'residential', floors: fl, legacy: preservePinnedDeco });
        }
      } else {
        const uRes = uShapeCourtyardBlock(f, u0, v0, u1, v1, 0.008, fl, {
          wall, trim, roof, shop: true, shopUnits: true, awning: awningCol, piers: mk === 'brick', lit, boarded, seed, ...aptCtx,
          ...(crownOn ? { clutter: false, parapet: !noParapet } : {}),
        });
        if (!boarded) {
          groundPlaza(f, uRes.courtRect[0], uRes.courtRect[1], uRes.courtRect[2], uRes.courtRect[3], 0.008, {
            col: wc(P.limestone[2]), curb: trim, planters: true, benches: true,
          });
        }
        dressApartmentFront(lot, wallOf(u0, v0, uRes.courtRect[0], v1), uRes.topY, { piers: mk === 'brick' });
        dressFlatsRear(lot, wallOf(u0, v0, uRes.courtRect[0], v1, 2), uRes.topY, trim);
        dressApartmentFront(lot, wallOf(uRes.courtRect[2], v0, u1, v1), uRes.topY, { piers: mk === 'brick' });
        dressFlatsRear(lot, wallOf(uRes.courtRect[2], v0, u1, v1, 2), uRes.topY, trim);
        const bv1 = v0 + (v1 - v0) * 0.48;
        if (crownOn) {
          if (cRoll < 0.12) {
            mansardPenthouse(f, u0, v0, u1, bv1, uRes.topY, wall, trim, crownRoofCol, lit, seed + 7, boarded);
          } else if (cRoll < 0.48) {
            vaultedAtriumCrown(f, u0, v0, u1, bv1, uRes.topY, trim, P.steelDark, lit, boarded);
          } else if (cRoll < 0.64) {
            pitchedGableCrown(f, u0, v0, u1, bv1, uRes.topY, wall, trim, crownRoofCol, lit, seed + 7, boarded, true);
          } else if (cRoll < 0.72) {
            steppedPergolaCrown(f, u0, v0, u1, bv1, uRes.topY, wall, trim, wc(P.woodLight), lit, boarded);
          } else if (u1 - u0 > 0.24 && bv1 - v0 > 0.24) {
            const cw1 = (u1 - u0) * 0.62, cd1 = (bv1 - v0) * 0.62;
            const cw2 = cw1 * 0.6, cd2 = cd1 * 0.6;
            const um = (u0 + u1) / 2, vm = (v0 + bv1) / 2;
            f.rbox(f.b.s, um - cw1 / 2, vm - cd1 / 2, um + cw1 / 2, vm + cd1 / 2, uRes.topY + 0.003, 0.036, wall, { top: trim });
            f.rbox(f.b.s, um - cw2 / 2, vm - cd2 / 2, um + cw2 / 2, vm + cd2 / 2, uRes.topY + 0.039, 0.036, shade(wall, 1.04), { top: trim });
            if (!preservePinnedDeco) {
              windowsAround(f, um - cw1 / 2, vm - cd1 / 2, um + cw1 / 2, vm + cd1 / 2, [uRes.topY + 0.011], seed + 47, {
                winH: 0.018, lit: boarded ? 0 : lit, noFloors: true, sill: null,
              });
              if (!boarded && u1 - u0 > 0.4) {
                roofPlanter(lot, u0 + 0.055, uRes.topY + 0.003, vm);
                roofPlanter(lot, u1 - 0.055, uRes.topY + 0.003, vm);
              }
            }
          } else {
            gabledMechPenthouse(f, u0, v0, u1, bv1, uRes.topY, wall, trim, crownRoofCol, lit, boarded);
          }
        } else if (!boarded) {
          roofClutter(f, u0, v0, u1, bv1, uRes.topY, seed + 7, { green: r(12) < 0.25, wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'residential', floors: fl, legacy: preservePinnedDeco });
        }
      }
    } else {
      // Corner-Chamfered / Asymmetric Offset Podium-Terrace
      const lowerFl = fl >= 6 ? Math.max(2, Math.ceil(fl * 0.45)) : fl;
      const topUsesCrown = allowNewCrown && fl < 6;
      const topLow = windowedBlock(f, u0, v0, u1, v1, 0.008, lowerFl, {
        wall, trim, roof, shop: true, shopUnits: true, shopSides: cornerSides, awningSides: cornerAwnings, awning: awningCol, piers: mk === 'brick' && lowerFl >= 5, lit, boarded, ...aptCtx,
        ...(topUsesCrown ? { clutter: false, parapet: cRoll >= 0.30 } : fl >= 6 && !preservePinnedDeco ? { clutter: false } : {}),
      }, lot.tx * 109 + lot.ty);
      let topY = topLow;
      let chamferTop = false;
      // AD5: modern render / concrete blocks get stacked balconies with coloured panels on the street face
      if (!boarded && (mk === 'concrete' || mk === 'painted') && lowerFl >= 3 && r(190) < 0.55) {
        const panel = pick(BALCONY_PANELS, r(191));
        const cols = Math.max(2, Math.round((u1 - u0) / 0.28));
        const cw = (u1 - u0) / cols;
        for (let c = 0; c < cols; c++) {
          if ((c + Math.floor(r(192) * 2)) % 2 === 1) continue;
          for (let k = 1; k < lowerFl; k++) {
            balconyRow(f, u0 + c * cw + 0.02, u0 + (c + 1) * cw - 0.02, v1, 0.008 + FLOOR_H * 1.5 + (k - 1) * FLOOR_H, 0.032, shade(trim, 0.95), panel, false);
          }
        }
        if ((corner === 1 || corner === 3) && v1 - v0 > 0.34) {
          const sEdge = corner === 1 ? u1 : u0;
          for (let k = 1; k < lowerFl; k += 2) {
            balconyRow(f, v0 + 0.05, v1 - 0.05, sEdge, 0.008 + FLOOR_H * 1.5 + (k - 1) * FLOOR_H, 0.03, shade(trim, 0.95), panel, false, corner as 1 | 3);
          }
        }
      } else if (!boarded && (mk === 'brick' || mk === 'brownstone') && lowerFl >= 3 && u1 - u0 > 0.34 && r(193) < 0.58) {
        // SimCity 3000 urban brick touch: wrought-iron fire-escape balcony stack on upper residential floors
        ironFireEscape(f, (u0 + u1) / 2 + (r(194) - 0.5) * (u1 - u0) * 0.35, v1, 0.008 + FLOOR_H * 1.5, lowerFl - 1, FLOOR_H);
      }
      dressApartmentFront(lot, wallOf(u0, v0, u1, v1), topLow, { piers: mk === 'brick' && lowerFl >= 5 });
      dressFlatsRear(lot, wallOf(u0, v0, u1, v1, 2), topLow, trim);
      let tu0 = u0, tu1 = u1, tv0 = v0, tv1 = v1;
      if (fl >= 6) {
        const remFl = fl - lowerFl;
        if (r(28) > 0.5) {
          const ins = (u1 - u0) * 0.12;
          tu0 = u0 + ins; tu1 = u1 - ins; tv0 = v0 + ins; tv1 = v1 - ins;
          chamferTop = true;
          topY = chamferedBlock(f, tu0, tv0, tu1, tv1, topLow, remFl, (tu1 - tu0) * 0.16, {
            wall: shade(wall, 1.04), trim, roof, piers: true, lit, boarded,
          }, lot.tx * 113 + lot.ty);
        } else {
          // Asymmetric offset tower pushed toward -v leaving front roof terrace
          const ins = (u1 - u0) * 0.1;
          tu0 = u0 + ins; tu1 = u1 - ins; tv0 = v0 + 0.04; tv1 = Math.max(tv0 + 0.26, v1 - (v1 - v0) * 0.28);
          topY = windowedBlock(f, tu0, tv0, tu1, tv1, topLow, remFl, {
            wall: shade(wall, 1.04), trim, roof, piers: true, lit, boarded, ...aptCtx,
            ...(allowNewCrown ? { clutter: false, parapet: cRoll >= 0.30 } : {}),
          }, lot.tx * 113 + lot.ty);
          if (!boarded && v1 - tv1 > 0.14) roofGarden(f, u0 + 0.03, tv1 + 0.02, u1 - 0.03, v1 - 0.03, topLow, lot.tx + 11, { lit: boarded ? 0 : lit, boarded, legacy: preservePinnedDeco });
        }
      }
      if (preservePinnedDeco) {
        if (!boarded) {
          if (fl > 9 && (mk === 'limestone' || mk === 'brick' || mk === 'concrete') && r(24) < 0.25) {
            decoCrown(f, tu0, tv0, tu1, tv1, topY, wall, trim, lit, lot.tx * 7 + lot.ty);
          } else if ((mk === 'brick' || mk === 'brownstone') && fl < 6 && r(15) < 0.3) {
            mansard(f, tu0 - 0.002, tv0 - 0.002, tu1 + 0.002, tv1 + 0.002, topY + 0.04, 0.07, wc(SLATE), lit, lot.tx * 3 + lot.ty);
          } else if (chamferTop && tu1 - tu0 > 0.6) {
            octRoofCrown(f, tu0, tv0, tu1, tv1, topY, (tu1 - tu0) * 0.16, roof, lot.tx * 29 + lot.ty, lit);
          } else if (r(16) < 0.92) {
            roofClutter(f, tu0, tv0, tu1, tv1, topY, lot.tx * 29 + lot.ty, { green: r(12) < 0.25, tank: r(13) < 0.34, wall, legacy: true, use: 'residential' });
            if (fl > 12 && lit > 0) beacon(f, (tu0 + tu1) / 2, (tv0 + tv1) / 2, topY, 0.08);
          }
        }
      } else if (allowNewCrown) {
        if (fl > 9 && (mk === 'limestone' || mk === 'brick' || mk === 'concrete') && r(24) < 0.25) {
          if (!boarded) decoCrown(f, tu0, tv0, tu1, tv1, topY, wall, trim, lit, lot.tx * 7 + lot.ty);
        } else if (chamferTop) {
          if (tu1 - tu0 > 0.36 && r(36) < 0.6) {
            octRoofCrown(f, tu0, tv0, tu1, tv1, topY, (tu1 - tu0) * 0.16, roof, lot.tx * 29 + lot.ty, boarded ? 0 : lit);
          } else {
            const um = (tu0 + tu1) / 2, vm = (tv0 + tv1) / 2;
            const pR = Math.min(tu1 - tu0, tv1 - tv0) * 0.42;
            f.cyl(f.b.s, um, topY + 0.002, vm, pR, 0.09, crownRoofCol, 8, 0.01);
            if (!boarded && fl > 12 && lit > 0) beacon(f, um, vm, topY + 0.092, 0.045);
          }
        } else if (cRoll < 0.20) {
          mansardPenthouse(f, tu0, tv0, tu1, tv1, topY, wall, trim, crownRoofCol, lit, seed + 3, boarded);
        } else if (cRoll < 0.48) {
          vaultedAtriumCrown(f, tu0, tv0, tu1, tv1, topY, trim, P.steelDark, lit, boarded);
        } else if (cRoll < 0.74) {
          steppedPergolaCrown(f, tu0, tv0, tu1, tv1, topY, wall, trim, wc(P.woodLight), lit, boarded);
        } else if (cRoll < 0.90 && tu1 - tu0 > 0.24 && tv1 - tv0 > 0.24) {
          // Stepped penthouse crown (3 distinct horizontal tiers)
          const cw1 = (tu1 - tu0) * 0.64, cd1 = (tv1 - tv0) * 0.64;
          const cw2 = cw1 * 0.62, cd2 = cd1 * 0.62;
          const um = (tu0 + tu1) / 2, vm = (tv0 + tv1) / 2;
          f.rbox(f.b.s, um - cw1 / 2, vm - cd1 / 2, um + cw1 / 2, vm + cd1 / 2, topY + 0.003, 0.036, wall, { top: trim });
          f.rbox(f.b.s, um - cw2 / 2, vm - cd2 / 2, um + cw2 / 2, vm + cd2 / 2, topY + 0.039, 0.036, shade(wall, 1.04), { top: trim });
          windowsAround(f, um - cw1 / 2, vm - cd1 / 2, um + cw1 / 2, vm + cd1 / 2, [topY + 0.011], seed + 43, {
            winH: 0.018, lit: boarded ? 0 : lit, noFloors: true, sill: null,
          });
        } else if (!boarded) {
          roofClutter(f, tu0, tv0, tu1, tv1, topY, lot.tx * 29 + lot.ty, { green: r(12) < 0.25, tank: r(13) < 0.34, wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'residential', floors: fl });
        }
      } else if (!boarded) {
        if ((mk === 'brick' || mk === 'brownstone') && fl < 6 && r(15) < 0.3) {
          mansard(f, tu0 - 0.002, tv0 - 0.002, tu1 + 0.002, tv1 + 0.002, topY + 0.016, 0.07, wc(SLATE), lit, lot.tx * 3 + lot.ty);
        } else if (chamferTop && tu1 - tu0 > 0.6) {
          octRoofCrown(f, tu0, tv0, tu1, tv1, topY, (tu1 - tu0) * 0.16, roof, lot.tx * 29 + lot.ty, lit);
        } else {
          roofClutter(f, tu0, tv0, tu1, tv1, topY, lot.tx * 29 + lot.ty, { green: r(12) < 0.25, tank: r(13) < 0.34, wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'residential', floors: fl });
          if (fl > 12 && lit > 0) beacon(f, (tu0 + tu1) / 2, (tv0 + tv1) / 2, topY, 0.08);
        }
      }
    }
  }
  if (!boarded && area >= 4) {
    lampPost(f, -hu + 0.12, hv - 0.03, 0.008, 0.09, lit > 0);
    lampPost(f, hu - 0.12, hv - 0.03, 0.008, 0.09, lit > 0);
  }
  if (!preservePinnedDeco && !boarded) {
    const fv = hv - 0.031;
    emitFrontageProp(f, -hu + 0.22, fv, 0.008, r(195) < 0.45 ? 'planter' : r(195) < 0.78 ? 'bench' : 'rack', wc(P.wood));
    if (area >= 2 && sb === 0) {
      emitFrontageProp(f, hu - 0.22, fv, 0.008, r(196) < 0.5 ? 'cafe' : 'planter', wc(P.wood));
    }
  }
}

/** Fruit, greens, bread and pottery colours for market goods. */
const PRODUCE = [rgb('#c8432f'), rgb('#e0a12c'), rgb('#6f9a3a'), rgb('#b9772f'), rgb('#8a4a78')];

/** Small flag on a stick; the stick's foot at `y` must sit on or in a roof. */
function pennant(lot: Lot, u: number, y: number, v: number, col: RGB): void {
  const { f } = lot;
  if (!lived(lot)) return;
  detail(f, () => {
    f.box(f.b.m, u, y, v, 0.005, 0.052, 0.005, P.steelDark);
    f.face(f.b.s, u, v, 0, 1, 0.0028, 0.034, y + 0.032, y + 0.052, col, 0, 0.0006);
    f.face(f.b.s, u, v, 0, -1, -0.034, -0.0028, y + 0.032, y + 0.052, col, 0, 0.0006);
  });
}

function buildMarket(lot: Lot): void {
  const { f, hu, hv, style, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.gravel),
    curb: wc(P.limestone[1]),
  });

  const variant = Math.floor(r(1) * 3);
  // Era-aware base market (era 1 rustic, era 2 guild stone/terracotta, era 3 Victorian iron/brick, era 4 modernist canopy, era 5 eco-glass)
  const eraOneRustic = lot.era <= 1 && style !== 'pantheon';
  const eraFourModern = lot.era === 4 && style !== 'pantheon' && style !== 'medieval';
  const eraFiveEco = lot.era >= 5 && style !== 'pantheon' && style !== 'medieval';
  if (variant <= 1 && style !== 'glass' && (eraFourModern || eraFiveEco)) {
    // Era 4 mid-century terrazzo canopy pavilion / Era 5 eco-glass-and-timber market hall with sedum roof margin
    const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
    const h = FLOOR_H * (eraFiveEco ? 1.52 : 1.32);
    const pTop = plinth(f, u0, v0, u1, v1, 0.011, 0.022, wc(eraFiveEco ? P.limestone[1] : P.concrete[2]), 0.005);
    const wall = wc(eraFiveEco ? rgb('#c89f72') : P.concrete[1]);
    const trim = wc(eraFiveEco ? P.steelDark : rgb('#e8e4da'));
    f.rbox(s, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, 0.011, h, wall);
    windowsAround(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, [pTop + 0.012], lot.tx * 47 + lot.ty, {
      wFrac: eraFiveEco ? 0.8 : 0.66,
      winH: h - 0.055,
      lit: boarded ? 0 : lit,
      sill: trim,
    });
    const slabY = 0.011 + h;
    // Wide cantilevered canopy slab with era-appropriate roof finish
    f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.02, slabY, 0.022, trim, {
      top: eraFiveEco ? wc(rgb('#557f52')) : wc(FLAT_ROOF[1]),
    });
    if (eraFiveEco) {
      // Crisp parapet framing the sedum roof + steel curb grounding the glazed ridge skylight monitor
      parapet(f, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.02, slabY + 0.022, 0.026, 0.018, wc(rgb('#e8e4da')));
      const skW = Math.min(0.24, (v1 - v0) * 0.42);
      const gEmis = !boarded && lit > 0 ? 2.52 : 0;
      f.rbox(f.b.m, u0 + 0.075, -skW / 2 - 0.004, u1 - 0.075, skW / 2 + 0.004, slabY + 0.022, 0.008, P.steelDark);
      f.rbox(f.b.g, u0 + 0.08, -skW / 2, u1 - 0.08, skW / 2, slabY + 0.030, 0.042, boarded ? rgb('#232a33') : MUTED_GLASS, gEmis > 0 ? { e: gEmis } : {});
      f.rbox(f.b.m, u0 + 0.075, -skW / 2 - 0.004, u1 - 0.075, skW / 2 + 0.004, slabY + 0.072, 0.008, P.steelDark);
    } else {
      // Era 4 mid-century raised clerestory fascia bar
      const cw = Math.min(0.2, (v1 - v0) * 0.35);
      f.rbox(s, u0 + 0.06, -cw / 2, u1 - 0.06, cw / 2, slabY + 0.024, 0.048, wc(P.concrete[3]));
      windowsAround(f, u0 + 0.06, -cw / 2, u1 - 0.06, cw / 2, [slabY + 0.036], lot.tx * 53 + lot.ty, {
        wFrac: 0.78,
        winH: 0.026,
        lit: boarded ? 0 : lit * 0.7,
        sill: null,
        noFloors: true,
      }, [0, 2]);
    }
    if (!boarded && lit > 0) {
      for (const lu of [u0 + 0.14, 0, u1 - 0.14]) {
        if (Math.abs(lu) > u1 - 0.04) continue;
        f.box(f.b.e, lu, slabY - 0.004, v1 + 0.006, 0.055, 0.004, 0.016, rgb('#ffe3a8'), { e: 2.75 });
      }
    }
    if (!boarded) {
      emitFrontageProp(f, -hu + 0.16, hv - 0.031, 0.011, 'planter', eraFiveEco ? wc(P.wood) : wc(P.concrete[2]));
      emitFrontageProp(f, hu - 0.16, hv - 0.031, 0.011, 'rack', wc(P.steelDark));
      const front = wallOf(u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02);
      shopSign(lot, front, 0, slabY - 0.01, Math.min(0.14, front.w * 0.25), eraFiveEco ? wc(rgb('#2f6f4f')) : wc(pick(P.awnings, r(624))));
    }
  } else if (variant === 0 && style !== 'glass' && lot.era <= 3) {
    // Open-air striped market stalls with cargo crates & ridge-attached lanterns
    const cols = Math.max(2, Math.round(hu * 2));
    const rows = Math.max(2, Math.round(hv * 2));
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        if (lot.w >= 2 && i === 0 && j === 0) continue;
        const su = -hu + 0.22 + i * ((hu * 2 - 0.44) / Math.max(1, cols - 1));
        const sv = -hv + 0.22 + j * ((hv * 2 - 0.44) / Math.max(1, rows - 1));
        const aw = wc(pick(P.awnings, r(10 + i * 3 + j)));
        // Stone/timber stall counter
        f.box(s, su, 0.011, sv, 0.18, 0.045, 0.12, wc(P.woodLight), { top: wc(P.wood) });
        for (const [du, dv] of [[-0.08, -0.05], [0.08, -0.05], [-0.08, 0.05], [0.08, 0.05]]) {
          f.box(s, su + du, 0.056, sv + dv, 0.01, 0.055, 0.01, lot.era >= 3 ? P.steelDark : wc(P.timber));
        }
        // Ridge beam + pitched canopy (eave overhang + valance)
        f.box(s, su, 0.111, sv, 0.17, 0.008, 0.01, lot.era >= 3 ? P.steelDark : wc(P.timber));
        pitchedRoof(f, su - 0.095, sv - 0.065, su + 0.095, sv + 0.065, 0.111, 0.042, aw, {
          kind: 'gable',
          ridgeU: true,
          overhang: 0.01,
          thickness: 0.008,
          trim: lot.era >= 3 ? P.steelDark : shade(aw, 0.8),
          gableWall: shade(aw, 0.85),
          ridgeCap: false,
        });
        // Hanging warm lantern mounted directly onto ridge beam underside (zero floating)
        if (lit > 0 && !boarded) {
          f.box(f.b.m, su, 0.103, sv, 0.008, 0.012, 0.008, P.steelDark);
          f.box(f.b.e, su, 0.091, sv, 0.022, 0.014, 0.022, rgb('#ffd890'), { e: 2.78 });
        }
        if (!boarded && (i + j) % 2 === 0) {
          cargoCrates(f, su + 0.05, sv + 0.075, 0.011, lot.tx * 17 + i * 5 + j, { count: 2, scale: 0.72, barrels: false });
        }
        if (!boarded) {
          // goods on the counter; richer markets add sacks, then pennants on the canopies
          detail(f, () => {
            for (const [k, du] of [[0, -0.044], [1, 0.044]]) {
              f.box(s, su + du, 0.056, sv, 0.052, 0.0135, 0.078, wc(P.wood), { top: wc(pick(PRODUCE, (r(622) + (i + j * 2 + k) * 0.21) % 1)) });
            }
            if (lot.level >= 2) f.box(s, su - 0.052, 0.011, sv + 0.078, 0.03, 0.031, 0.026, wc(P.thatch), { top: wc(shade(P.thatch, 1.15)) });
          });
          if (lot.level >= 3 && (i + j) % 2 === 1) pennant(lot, su, 0.148, sv, aw);
        }
      }
    }
    if (!boarded) {
      // a hawker's barrow and baskets at the back, bunting strung over the aisle
      detail(f, () => {
        for (let i = 0; i < 3; i++) {
          const bu = -hu + 0.1 + i * 0.052;
          f.cyl(s, bu, 0.011, -hv + 0.07, 0.019, 0.022, wc(P.thatch), 6, 0.022, wc(pick(PRODUCE, (r(628) + i * 0.23) % 1)));
        }
        const bu = hu - 0.14, bv = -hv + 0.075;
        f.box(s, bu, 0.028, bv, 0.09, 0.02, 0.05, wc(P.wood), { top: wc(pick(PRODUCE, r(629))) });
        for (const dv of [-0.028, 0.028]) f.box(s, bu - 0.02, 0.011, bv + dv, 0.032, 0.032, 0.007, P.steelDark);
        f.box(s, bu + 0.064, 0.036, bv, 0.04, 0.006, 0.008, wc(P.timber));
        const by = 0.128;
        for (const pu of [-hu + 0.06, hu - 0.06]) f.box(s, pu, 0.011, 0, 0.008, by - 0.008, 0.008, wc(P.timber));
        f.rbox(s, -hu + 0.06, -0.0012, hu - 0.06, 0.0012, by - 0.002, 0.0026, P.steelDark);
        const n = Math.round((hu * 2 - 0.16) / 0.055);
        for (let i = 0; i < n; i++) {
          const cu = -hu + 0.09 + (i / Math.max(1, n - 1)) * (hu * 2 - 0.18);
          const col = wc(pick(PRODUCE, (i * 0.21) % 1));
          f.tri(s, [cu - 0.012, by - 0.002, 0.0016], [cu, by - 0.028, 0.0016], [cu + 0.012, by - 0.002, 0.0016], col);
          f.tri(s, [cu + 0.012, by - 0.002, -0.0016], [cu, by - 0.028, -0.0016], [cu - 0.012, by - 0.002, -0.0016], col);
        }
      });
      if (lot.w >= 2 && lot.era >= 2) fountain(f, 0, 0, 0.17, 0.011, lit > 0);
      else if (lot.w >= 2 && lot.era <= 1) brazier(f, 0, 0, 0.011, 1.0, lit > 0);
      bench(f, -hu + 0.12, hv - 0.05, true, 0.011);
      if (lot.era <= 1) brazier(f, hu - 0.1, hv - 0.05, 0.011, 0.75, lit > 0);
      else lampPost(f, hu - 0.1, hv - 0.05, 0.011, 0.085, lit > 0);
    }
  } else if (eraOneRustic) {
    // Era 1 timber-post & thatch covered trading pavilion (scales across 1x1..2x2 lots with trade stalls & baskets)
    const u0 = -hu + MARGIN + 0.03, u1 = hu - MARGIN - 0.03, v0 = -hv + MARGIN + 0.03, v1 = hv - MARGIN - 0.06;
    const h = FLOOR_H * 1.18;
    const timber = wc(P.timber);
    const pTop = plinth(f, u0, v0, u1, v1, 0.011, 0.024, wc(P.concrete[3]), 0.004);
    const colsU = Math.max(3, Math.round((u1 - u0) / 0.34) + 1);
    const colsV = Math.max(2, Math.round((v1 - v0) / 0.45) + 1);
    for (let iu = 0; iu < colsU; iu++) {
      const pu = u0 + 0.02 + (iu / (colsU - 1)) * (u1 - u0 - 0.04);
      for (let iv = 0; iv < colsV; iv++) {
        const pv = v0 + 0.02 + (iv / (colsV - 1)) * (v1 - v0 - 0.04);
        f.box(s, pu, pTop, pv, 0.022, h - 0.024, 0.022, timber);
      }
    }
    // Perimeter timber tie-beams under the thatch eave
    f.rbox(s, u0 + 0.01, v1 - 0.03, u1 - 0.01, v1 - 0.012, 0.011 + h - 0.022, 0.018, timber);
    f.rbox(s, u0 + 0.01, v0 + 0.012, u1 - 0.01, v0 + 0.03, 0.011 + h - 0.022, 0.018, timber);
    // Wattle-and-timber trade counters + woven produce baskets
    const nStalls = Math.max(2, Math.round((u1 - u0) / 0.42));
    for (let i = 0; i < nStalls; i++) {
      const su0 = u0 + 0.05 + (i / nStalls) * (u1 - u0 - 0.1);
      const su1 = su0 + ((u1 - u0 - 0.1) / nStalls) * 0.78;
      f.rbox(s, su0, v0 + 0.05, su1, v0 + 0.16, pTop, 0.042, wc(P.woodLight), { top: wc(P.wood) });
      if (!boarded) {
        detail(f, () => {
          const bm = (su0 + su1) / 2;
          f.cyl(s, bm - 0.04, pTop + 0.042, v0 + 0.1, 0.022, 0.02, wc(P.thatch), 6, 0.026, wc(BLOOMS[i % BLOOMS.length]));
          f.cyl(s, bm + 0.04, pTop + 0.042, v0 + 0.1, 0.022, 0.02, wc(P.thatch), 6, 0.026, wc(SHRUBS[i % SHRUBS.length]));
        });
      }
    }
    pitchedRoof(f, u0, v0, u1, v1, 0.011 + h, 0.14, wc(P.thatch), {
      kind: 'gable',
      ridgeU: true,
      overhang: 0.028,
      gableWall: timber,
      trim: timber,
    });
    frontGable(lot, 0, 0.11, 0.085, { vEave: v1 + 0.028, yEave: 0.011 + h + 0.014, run: (v1 - v0) / 2 + 0.028, rise: 0.14, wall: timber, roof: wc(P.thatch), trim: wc(P.woodLight) });
    if (!boarded) {
      detail(f, () => {
        const ridge = 0.011 + h + 0.14 + 0.014;
        for (const e of [-1, 1]) {
          const lu = (u0 + u1) / 2 + e * (u1 - u0) * 0.24;
          f.box(s, lu, ridge - 0.012, (v0 + v1) / 2, 0.075, 0.045, 0.06, timber);
          f.gable(s, lu, ridge + 0.033, (v0 + v1) / 2, 0.075, 0.06, 0.028, wc(P.thatch), true, 0.008);
        }
      });
    }
    brazier(f, 0, v1 + 0.035, 0.011, 0.85, !boarded && lit > 0);
    if (!boarded) {
      detail(f, () => {
        cargoCrates(f, u1 - 0.09, v1 - 0.06, pTop, lot.tx * 13 + lot.ty, { count: 3, scale: 0.74, barrels: true });
        if (hu > 0.65) cargoCrates(f, u0 + 0.09, v1 - 0.06, pTop, lot.tx * 17 + lot.ty + 3, { count: 3, scale: 0.74, barrels: true });
        if (lot.level >= 2) {
          // wares hung from the front tie-beam
          const n = Math.max(3, Math.round((u1 - u0) / 0.16));
          for (let i = 0; i < n; i++) {
            const hu2 = u0 + 0.08 + (i / (n - 1)) * (u1 - u0 - 0.16);
            f.box(s, hu2, 0.011 + h - 0.052, v1 - 0.021, 0.022, 0.031, 0.014, wc(pick(PRODUCE, (r(623) + i * 0.23) % 1)));
          }
        }
      });
      if (lot.level >= 3) {
        barrelAndCrate(lot, u0 + 0.05, 0.011, v1 + 0.03);
        pennant(lot, u0 + 0.01, 0.011 + h + 0.125, (v0 + v1) / 2, wc(pick(P.awnings, r(624))));
        pennant(lot, u1 - 0.01, 0.011 + h + 0.125, (v0 + v1) / 2, wc(pick(P.awnings, r(624))));
      }
    }
  } else if (style === 'glass' || (variant === 2 && lot.era >= 3)) {
    // Glass-vaulted galleria or twin-clerestory butterfly market hall with steel arch ribs
    const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
    const h = FLOOR_H * 1.45;
    const pTop = plinth(f, u0, v0, u1, v1, 0.011, 0.028, wc(P.concrete[3]), 0.005);
    f.rbox(s, u0, v0, u1, v1, 0.011, h, wc(P.limestone[1]));
    windowsAround(f, u0, v0, u1, v1, [pTop + 0.004], lot.tx * 41 + lot.ty, { wFrac: 0.72, winH: h - 0.05, lit: boarded ? 0 : lit, sill: wc(P.limestone[2]) });
    // Corner masonry piers (stop 0.004 clear of box top under cornice)
    for (const [pu, pv] of [[u0 + 0.01, v0 + 0.01], [u1 - 0.01, v0 + 0.01], [u0 + 0.01, v1 - 0.01], [u1 - 0.01, v1 - 0.01]]) {
      f.box(s, pu, pTop, pv, 0.024, h - 0.032, 0.024, wc(P.limestone[2]));
    }
    const roofY = cornice(f, u0, v0, u1, v1, 0.011 + h, wc(P.limestone[2]), 0.018, 0.02);
    const gCol = boarded ? rgb('#232a33') : MUTED_GLASS;
    const gEmis = lit > 0 && !boarded ? 2.52 : 0;
    const mrGlass = r(5);
    if (mrGlass < 0.36) {
      f.barrelU(f.b.g, u0 + 0.02, u1 - 0.02, v0 + 0.04, v1 - 0.04, roofY, 0.15, gCol, 10, gEmis, wc(P.steelDark));
      // Structural steel arch ribs along galleria vault
      for (const frac of [0.25, 0.5, 0.75]) {
        const ru = u0 + 0.02 + frac * (u1 - u0 - 0.04);
        barrelRibU(f, f.b.m, ru - 0.008, ru + 0.008, v0 + 0.04, v1 - 0.04, roofY, 0.15, P.steelDark, 10);
      }
    } else if (mrGlass < 0.68) {
      // Butterfly glass skylight + raised central steel clerestory monitor + truss ribs
      const a0 = u0 + 0.02, a1 = u1 - 0.02, b0 = v0 + 0.03, b1 = v1 - 0.03;
      const bm = (b0 + b1) / 2;
      const yL = roofY + 0.003, yH = yL + 0.085;
      f.quad(f.b.g, [a0, yH, b1], [a1, yH, b1], [a1, yL, bm], [a0, yL, bm], gCol, gEmis);
      f.quad(f.b.g, [a0, yL, bm], [a1, yL, bm], [a1, yH, b0], [a0, yH, b0], shade(gCol, 0.94), gEmis);
      f.tri(s, [a1, yL, b1], [a1, yL, bm], [a1, yH, b1], wc(P.steelDark));
      f.tri(s, [a1, yL, bm], [a1, yL, b0], [a1, yH, b0], wc(P.steelDark));
      f.tri(s, [a0, yL, bm], [a0, yL, b1], [a0, yH, b1], wc(P.steelDark));
      f.tri(s, [a0, yL, b0], [a0, yL, bm], [a0, yH, b0], wc(P.steelDark));
      f.rbox(f.b.m, a0 + 0.03, bm - 0.035, a1 - 0.03, bm + 0.035, yL, 0.062, P.steelDark);
      for (const sd of [0, 2]) {
        windowRows(f, a0 + 0.03, bm - 0.035, a1 - 0.03, bm + 0.035, sd, [yL + 0.012], lot.tx * 43 + lot.ty, {
          bays: Math.max(2, Math.round((a1 - a0) / 0.14)),
          wFrac: 0.72,
          winH: 0.034,
          lit: boarded ? 0 : lit * 0.65,
          sill: null,
          noFloors: true,
        });
      }
      for (const frac of [0.25, 0.5, 0.75]) {
        const ru = a0 + frac * (a1 - a0);
        f.quad(f.b.m, [ru - 0.006, yH + 0.003, b1], [ru + 0.006, yH + 0.003, b1], [ru + 0.006, yL + 0.003, bm], [ru - 0.006, yL + 0.003, bm], P.steelDark);
        f.quad(f.b.m, [ru - 0.006, yL + 0.003, bm], [ru + 0.006, yL + 0.003, bm], [ru + 0.006, yH + 0.003, b0], [ru - 0.006, yH + 0.003, b0], P.steelDark);
      }
    } else {
      // Hipped steel-and-glass market pavilion + glazed pyramid lantern
      const a0 = u0 + 0.02, a1 = u1 - 0.02, b0 = v0 + 0.02, b1 = v1 - 0.02;
      const um = (a0 + a1) / 2, vm = (b0 + b1) / 2;
      f.rbox(s, a0, b0, a1, b1, roofY + 0.003, 0.014, wc(FLAT_ROOF[1]));
      const pw = (a1 - a0) * 0.68, pd = (b1 - b0) * 0.68;
      const py = roofY + 0.017, pTopY = py + 0.115;
      f.tri(f.b.g, [um - pw / 2, py, vm + pd / 2], [um + pw / 2, py, vm + pd / 2], [um, pTopY, vm], gCol, gEmis);
      f.tri(f.b.g, [um + pw / 2, py, vm + pd / 2], [um + pw / 2, py, vm - pd / 2], [um, pTopY, vm], shade(gCol, 0.94), gEmis);
      f.tri(f.b.g, [um + pw / 2, py, vm - pd / 2], [um - pw / 2, py, vm - pd / 2], [um, pTopY, vm], shade(gCol, 0.9), gEmis);
      f.tri(f.b.g, [um - pw / 2, py, vm - pd / 2], [um - pw / 2, py, vm + pd / 2], [um, pTopY, vm], shade(gCol, 0.92), gEmis);
      // Stepped steel mullion purlin rings + lantern finial cap + front lamp
      f.rbox(f.b.m, um - pw * 0.42, vm - pd * 0.42, um + pw * 0.42, vm + pd * 0.42, py + 0.022, 0.008, P.steelDark);
      f.rbox(f.b.m, um - pw * 0.34, vm - pd * 0.34, um + pw * 0.34, vm + pd * 0.34, py + 0.045, 0.008, P.steelDark);
      f.rbox(f.b.m, um - pw * 0.25, vm - pd * 0.25, um + pw * 0.25, vm + pd * 0.25, py + 0.068, 0.008, P.steelDark);
      f.rbox(f.b.m, um - pw * 0.16, vm - pd * 0.16, um + pw * 0.16, vm + pd * 0.16, py + 0.091, 0.008, P.steelDark);
      f.box(f.b.m, um, pTopY - 0.004, vm, 0.036, 0.024, 0.036, P.steelDark);
      f.box(f.b.m, um, pTopY + 0.02, vm, 0.014, 0.03, 0.014, P.steel);
    }
    awning(f, 0, -0.14, 0.14, v1, pTop + 0.065, 0.048, wc(P.steelDark), 0.018);
    if (!boarded && lit > 0) {
      f.box(f.b.e, 0, pTop + 0.056, v1 + 0.052, 0.16, 0.012, 0.004, rgb('#ffe3a8'), { e: 2.80 });
    }
    if (!boarded) {
      emitFrontageProp(f, -hu + 0.18, hv - 0.031, 0.011, 'planter', wc(P.wood));
      emitFrontageProp(f, hu - 0.18, hv - 0.031, 0.011, 'rack', wc(P.wood));
      const front = wallOf(u0, v0, u1, v1);
      loadingBay(lot, wallOf(u0, v0, u1, v1, 2), 0.011, { goods: true, canopy: wc(pick(P.awnings, r(624))), coolers: false, pipeTop: 0.011 + h - 0.004 });
      shopSign(lot, front, 0, pTop + 0.093, 0.11, wc(pick(P.awnings, r(624))));
      // goods trays against the front, then lanterns and a cafe corner
      detail(f, () => {
        for (const [k, tu] of [[0, u0 + 0.1], [1, u0 + 0.19], [2, u1 - 0.1]]) {
          f.box(s, tu, 0.011, v1 + 0.024, 0.07, 0.028, 0.034, wc(P.woodLight), { top: wc(pick(PRODUCE, (r(622) + k * 0.31) % 1)) });
        }
      });
      if (lot.level >= 2) {
        wallLantern(lot, front, -0.17, pTop + 0.07);
        wallLantern(lot, front, 0.17, pTop + 0.07);
      }
      if (lot.level >= 3) {
        pavementTable(lot, u1 - 0.22, 0.011, v1 + 0.032, wc(P.white));
        roofPlanter(lot, u0 + 0.31, 0.011, v1 + 0.022);
      }
    }
  } else {
    // Brick covered market hall with arcade bays & varied roof crowns
    const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
    const h = FLOOR_H * 1.65;
    const wall = wc(pick(P.bricks, r(3)));
    const trim = wc(P.limestone[2]);
    const pTop = plinth(f, u0, v0, u1, v1, 0.011, 0.032, wc(P.concrete[3]), 0.005);
    f.rbox(s, u0, v0, u1, v1, 0.011, h, wall, { top: wc(SLATE) });
    // Arched market arcade bays on all 4 facades (clear of plinth)
    const archH = h - 0.05;
    for (const [side, span] of [[0, u1 - u0], [1, v1 - v0], [2, u1 - u0], [3, v1 - v0]] as const) {
      const bays = Math.max(2, Math.round(span / 0.24));
      const bw = span / bays;
      for (let i = 0; i < bays; i++) {
        const tc = -span / 2 + (i + 0.5) * bw;
        const hw = Math.min(0.06, bw * 0.34);
        const isLit = !boarded && lit > 0;
        const cu = side === 1 ? u1 : side === 3 ? u0 : (u0 + u1) / 2;
        const cv = side === 0 ? v1 : side === 2 ? v0 : (v0 + v1) / 2;
        const nu = side === 1 ? 1 : side === 3 ? -1 : 0;
        const nv = side === 0 ? 1 : side === 2 ? -1 : 0;
        archFace(f, f.b.g, cu, cv, nu, nv, tc, hw, pTop + 0.004, pTop + archH, P.shop, isLit ? 0.195 : 0, 0.004, 6);
      }
    }
    for (const [pu, pv] of [[u0 + 0.01, v0 + 0.01], [u1 - 0.01, v0 + 0.01], [u0 + 0.01, v1 - 0.01], [u1 - 0.01, v1 - 0.01]]) {
      f.box(s, pu, pTop, pv, 0.028, h - 0.036, 0.028, trim);
    }
    const cTop = cornice(f, u0, v0, u1, v1, 0.011 + h, trim, 0.018, 0.022);
    const roofCol = wc(terracottaRoof(lot));
    const mr = r(5);
    if (mr < 0.35) {
      // Hipped roof + central cupola lantern
      pitchedRoof(f, u0, v0, u1, v1, cTop, 0.11, roofCol, { kind: 'hip', overhang: 0.022, trim });
      const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
      f.rbox(s, um - 0.06, vm - 0.06, um + 0.06, vm + 0.06, cTop + 0.08, 0.05, trim);
      const cupLit = !boarded && lit > 0;
      for (const [cu, cv, nu, nv] of [[um, vm + 0.06, 0, 1], [um + 0.06, vm, 1, 0], [um, vm - 0.06, 0, -1], [um - 0.06, vm, -1, 0]] as const) {
        f.face(f.b.g, cu, cv, nu, nv, -0.028, 0.028, cTop + 0.094, cTop + 0.122, P.winDay, cupLit ? 2.55 : 0, 0.003);
      }
      f.dome(s, um, cTop + 0.13, vm, 0.052, wc(P.copper), 8, 4, 0.9);
      frontGable(lot, um, 0.1, 0.065, { vEave: v1 + 0.022, yEave: cTop + 0.014, run: (v1 - v0) / 2 + 0.022, rise: 0.11, wall, roof: roofCol, trim });
    } else if (mr < 0.65) {
      // Dutch stepped gable hall
      const gh = 0.12;
      pitchedRoof(f, u0, v0, u1, v1, cTop, gh, wc(SLATE), { kind: 'gable', ridgeU: false, overhang: 0.01, gableWall: wall, trim });
      steppedGable(f, u0, u1, v1, cTop - 0.003, gh, wall, trim, 4);
    } else {
      pitchedRoof(f, u0, v0, u1, v1, cTop, 0.11, roofCol, { kind: 'gable', ridgeU: true, overhang: 0.024, gableWall: wall, trim, ridgeCap: false });
      frontGable(lot, (u0 + u1) / 2, 0.1, 0.065, { vEave: v1 + 0.024, yEave: cTop + 0.014, run: (v1 - v0) / 2 + 0.024, rise: 0.11, wall, roof: roofCol, trim });
      // Raised clerestory monitor along ridge
      const mV = Math.min(0.14, (v1 - v0) * 0.3);
      const mTop = cTop + 0.075;
      f.rbox(s, u0 + 0.06, -mV / 2, u1 - 0.06, mV / 2, mTop, 0.055, trim);
      windowsAround(f, u0 + 0.06, -mV / 2, u1 - 0.06, mV / 2, [mTop + 0.008], lot.tx * 19, { wFrac: 0.72, winH: 0.036, lit: boarded ? 0 : lit, sill: null }, [0, 2]);
      pitchedRoof(f, u0 + 0.06, -mV / 2, u1 - 0.06, mV / 2, mTop + 0.055, 0.045, roofCol, { kind: 'gable', ridgeU: true, overhang: 0.014, trim });
    }
    if (!boarded) {
      awning(f, 0, u0 + 0.04, u1 - 0.04, v1, pTop + 0.075, 0.046, wc(pick(P.awnings, r(4))), 0.02);
      if (lit > 0) {
        f.box(f.b.e, 0, pTop + 0.066, v1 + 0.05, Math.min(0.24, (u1 - u0) * 0.42), 0.012, 0.004, rgb('#ffe3a8'), { e: 2.80 });
      }
      cargoCrates(f, u1 - 0.1, v1 + 0.028, 0.011, lot.tx * 7 + lot.ty, { count: 2, scale: 0.58 });
      loadingBay(lot, wallOf(u0, v0, u1, v1, 2), 0.011, { goods: true, canopy: wc(pick(P.awnings, r(4))), coolers: false, pipeTop: 0.011 + h - 0.004 });
      bench(f, u0 + 0.12, hv - 0.045, true, 0.011);
      const front = wallOf(u0, v0, u1, v1);
      shopSign(lot, front, 0, pTop + 0.101, Math.min(0.13, front.w * 0.22), wc(pick(P.awnings, r(624))));
      const arches = Math.max(2, Math.round(front.w / 0.24));
      const aw = front.w / arches;
      detail(f, () => {
        for (let i = 0; i < arches; i++) {
          const tc = -front.w / 2 + (i + 0.5) * aw;
          f.face(s, front.cu, v1, 0, 1, tc - 0.01, tc + 0.01, pTop + archH - 0.012, pTop + archH + 0.01, trim, 0, 0.0096);
        }
      });
      if (lot.level >= 2) {
        for (let i = 1; i < arches; i++) wallLantern(lot, front, -front.w / 2 + i * aw, pTop + 0.045);
        barrelAndCrate(lot, u0 + 0.03, 0.011, v1 + 0.028);
      }
      if (lot.level >= 3) {
        quoins(lot, front, pTop + 0.15, 0.011 + h - 0.004, trim);
        pavementTable(lot, 0, 0.011, hv - 0.04, trim);
      }
    }
  }
}

function buildTavern(lot: Lot): void {
  const { f, hu, hv, r, lit, abandoned, damaged } = lot;
  // Era-aware style resolution (1 rustic, 2 medieval guild, 3 brick/Victorian, 4-5 modern/glass unless pantheon)
  const eraOneRustic = lot.era <= 1 && lot.style !== 'pantheon';
  const style = eraOneRustic
    ? 'medieval'
    : lot.style === 'pantheon'
      ? 'pantheon'
      : lot.era === 2
        ? (lot.style === 'glass' ? 'medieval' : lot.style)
        : lot.era >= 5
          ? 'glass'
          : lot.era === 4 && lot.style === 'medieval'
            ? 'glass'
            : lot.style;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const u0 = -hu + MARGIN + 0.02, u1 = hu - MARGIN - 0.02, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.06;
  const warmLit = boarded ? 0 : Math.max(lit, lit > 0 ? 0.88 : 0);
  const wall = wc(style === 'medieval' ? P.stucco[0] : style === 'glass' ? P.modern[1] : pick(P.bricks, r(1)));
  const trim = wc(style === 'medieval' ? P.timber : style === 'glass' ? P.steelDark : P.limestone[1]);
  const roof = wc(eraOneRustic ? P.thatch : style === 'medieval' ? P.terracottaDark : pick(P.roofTones, r(7)));
  const awCol = wc(pick(P.awnings, r(2)));

  // L-shaped compound massing: 2-floor main hall + 1.5-floor side taproom wing + front-right beer garden patio
  const tr = r(3);
  const useMansard = style !== 'medieval' && style !== 'glass' && (style === 'brick' ? tr < 0.42 : tr < 0.38);
  const usePergola = style === 'glass' || (!useMansard && style !== 'medieval' && tr >= 0.72);
  const usePitched = style === 'medieval' || (!useMansard && !usePergola);
  const l = lShapeBlock(f, u0, v0, u1, v1, 0.008, 2, {
    wall,
    trim,
    roof,
    shop: true,
    awning: eraOneRustic ? null : awCol,
    piers: style !== 'medieval',
    lit: warmLit,
    boarded,
    floorH: FLOOR_H,
    wingFrac: 0.46,
    clutter: false,
    parapet: usePergola,
    seed: lot.tx * 59 + lot.ty,
  });

  if (style === 'medieval') {
    // Timber framing accents on main hall & pitched gable roofs + chimney
    band(f, l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], 0.008 + FLOOR_H * 1.5, 0.012, 0.004, trim);
    pitchedRoof(f, l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], l.topY, 0.13, roof, {
      kind: 'gable',
      ridgeU: true,
      overhang: 0.022,
      gableWall: wall,
      trim,
      dormers: 1,
      lit: warmLit,
      seed: lot.tx * 59 + lot.ty,
      chimney: { u: l.mainRect[2] - 0.07, v: l.mainRect[1] + 0.06, col: wc(eraOneRustic ? P.concrete[3] : P.bricks[0]) },
    });
    pitchedRoof(f, l.wingRect[0], l.wingRect[1], l.wingRect[2], l.wingRect[3], l.wingTopY, 0.075, roof, {
      kind: 'gable',
      ridgeU: false,
      overhang: 0.014,
      gableWall: wall,
      trim,
    });
  } else if (usePergola) {
    // Modern timber soffit & rooftop dining pergola terrace + wing terrace garden
    band(f, l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], l.topY - 0.014, 0.012, 0.016, wc(P.woodLight));
    steppedPergolaCrown(f, l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], l.topY, wall, trim, wc(P.woodLight), warmLit, boarded);
    if (!boarded) roofGarden(f, l.wingRect[0] + 0.02, l.wingRect[1] + 0.02, l.wingRect[2] - 0.02, l.wingRect[3] - 0.02, l.wingTopY, lot.tx * 11 + lot.ty);
  } else if (useMansard) {
    mansard(f, l.mainRect[0] + 0.004, l.mainRect[1] + 0.004, l.mainRect[2] - 0.004, l.mainRect[3] - 0.004, l.topY, 0.06, wc(SLATE), warmLit, lot.tx);
    chimneyStack(f, l.mainRect[2] - 0.07, l.mainRect[1] + 0.06, l.topY + 0.04, 0.08, wc(P.bricks[0]), 0.036);
    pitchedRoof(f, l.wingRect[0], l.wingRect[1], l.wingRect[2], l.wingRect[3], l.wingTopY, 0.06, wc(SLATE), {
      kind: 'hip',
      overhang: 0.012,
      trim,
    });
  } else if (usePitched) {
    pitchedRoof(f, l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], l.topY, 0.105, wc(P.terracottaDark), {
      kind: r(4) < 0.5 ? 'hip' : 'clipped_gable',
      ridgeU: true,
      overhang: 0.018,
      gableWall: wall,
      trim,
      dormers: 1,
      lit: warmLit,
      seed: lot.tx * 59 + lot.ty,
      chimney: { u: l.mainRect[2] - 0.07, v: l.mainRect[1] + 0.06, col: wc(P.bricks[0]) },
    });
    pitchedRoof(f, l.wingRect[0], l.wingRect[1], l.wingRect[2], l.wingRect[3], l.wingTopY, 0.065, wc(P.terracottaDark), {
      kind: 'hip',
      overhang: 0.012,
      trim,
    });
  }

  // Freestanding timber & wrought-iron tavern signpost at patio entrance (clear of wing awning & cornice)
  const postU = l.courtRect[0] + 0.04;
  const postV = hv - 0.045;
  f.box(s, postU, 0.008, postV, 0.012, 0.122, 0.012, wc(P.timber));
  f.rbox(f.b.m, postU + 0.006, postV - 0.004, postU + 0.054, postV + 0.004, 0.114, 0.007, P.steelDark);
  f.box(f.b.m, postU + 0.018, 0.11, postV, 0.004, 0.004, 0.004, P.steelDark);
  f.box(f.b.m, postU + 0.042, 0.11, postV, 0.004, 0.004, 0.004, P.steelDark);
  f.box(s, postU + 0.03, 0.082, postV, 0.036, 0.028, 0.008, wc(P.timber));
  if (lit > 0 && !boarded) {
    f.face(f.b.e, postU + 0.03, postV + 0.004, 0, 1, -0.013, 0.013, 0.086, 0.106, rgb('#e8d5a8'), 2.80, 0.001);
    f.face(f.b.e, postU + 0.03, postV - 0.004, 0, -1, -0.013, 0.013, 0.086, 0.106, rgb('#e8d5a8'), 2.80, 0.001);
  }

  if (!boarded) {
    const cu = (l.courtRect[0] + l.courtRect[2]) / 2;
    const cv = (l.courtRect[1] + l.courtRect[3]) / 2;
    groundPlaza(f, l.courtRect[0], l.courtRect[1], l.courtRect[2], l.courtRect[3], 0.008, {
      col: wc(P.limestone[2]),
      curb: wc(P.limestone[1]),
      planters: true,
    });
    // Timber beer-garden table + benches + harbor lamp + parasol (detail)
    f.box(s, cu, 0.019, cv, 0.05, 0.024, 0.036, wc(P.wood), { top: wc(P.woodLight) });
    if (lot.era >= 3) {
      detail(f, () => {
        f.cyl(f.b.m, cu, 0.043, cv, 0.004, 0.045, P.steelDark, 4);
        f.cyl(s, cu, 0.082, cv, 0.048, 0.016, awCol, 6, 0.002);
      });
    }
    bench(f, cu, cv + 0.038, true, 0.019);
    bench(f, cu, cv - 0.038, true, 0.019);
    lampPost(f, l.courtRect[2] - 0.04, hv - 0.04, 0.008, 0.085, lit > 0);
    // Warm beer-garden festoon string lights stretched across the courtyard (near-only)
    if (l.courtRect[2] - l.courtRect[0] > 0.14) {
      detail(f, () => {
        const fy = 0.098;
        const fu0 = l.courtRect[0] + 0.04, fu1 = l.courtRect[2] - 0.04;
        f.rbox(f.b.m, fu0, cv - 0.002, fu1, cv + 0.002, fy, 0.003, P.steelDark);
        for (let b = 0; b < 3; b++) {
          const bu = fu0 + ((b + 0.5) / 3) * (fu1 - fu0);
          f.box(lit > 0 ? f.b.e : s, bu, fy - 0.009, cv, 0.009, 0.009, 0.009, lit > 0 ? LAMP_ON : LAMP_OFF, lit > 0 ? { e: 2.80 } : undefined);
        }
      });
    }

    // Taproom wing: hanging sign and barrels; level 2 adds a name board and lanterns, level 3 flowers
    const [wu0, wv0, wu1, wv1] = l.wingRect;
    const wing = wallOf(wu0, wv0, wu1, wv1);
    const hall = wallOf(l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3]);
    const early = style === 'medieval';
    hangingSign(lot, wing, -wing.w / 2 + 0.014, 0.162, awCol);
    barrelAndCrate(lot, wu0 + 0.035, 0.008, wv1 + 0.028);
    if (lot.level >= 2) {
      nameBoard(lot, wing, { topY: l.wingTopY, depth: wv1 - wv0 }, Math.min(0.09, wing.w * 0.3), wc(shade(P.wood, 0.8)), rgb('#e8c56a'));
      wallLantern(lot, wing, -wing.w / 2 + 0.034, 0.088);
      wallLantern(lot, wing, wing.w / 2 - 0.018, 0.088);
      barrelAndCrate(lot, wu1 - 0.075, 0.008, wv1 + 0.028);
    }
    // upper windows of the hall that look onto the beer garden
    const hallBays = Math.max(1, Math.round(hall.w / 0.1));
    const overCourt = (tt: number): boolean => hall.cu + tt < l.courtRect[0] + 0.02 || hall.cu + tt > l.courtRect[2] - 0.02;
    windowTrim(lot, hall, { y: 0.19, bays: hallBays }, {
      shutters: early || lot.level >= 2 ? wc(early ? P.wood : DOORS[1 + Math.floor(r(625) * 3)]) : undefined,
      boxes: lot.level >= 3,
      skip: overCourt,
    });
    if (early) timberBraces(lot, wing, 0.04, 0.15, trim);
    if (lot.level >= 3) {
      pavementTable(lot, cu, 0.019, l.courtRect[3] - 0.03, wc(P.woodLight));
      if (lot.era >= 4) acUnit(lot, wallOf(l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], 2), 0.1, 0.12);
    }
    if (early) woodpile(lot, hall.cu, 0.008, l.mainRect[1] - 0.025, true, -1);
    // the back of the house: kitchen door, rain pipes, beer barrels stacked and the cellar hatch
    const rear = wallOf(l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], 2);
    if (rear.w > 0.24) {
      backDoor(lot, rear, -rear.w * 0.3, 0.008, wc(pick(DOORS, r(648))), trim);
      for (const e of [-1, 1]) drainpipe(lot, rear, e * (rear.w / 2 - 0.019), 0.008, l.topY - 0.058);
      detail(f, () => {
        for (const [t, y] of [[0.02, 0.008], [0.05, 0.008], [0.08, 0.008], [0.035, 0.0395], [0.065, 0.0395]] as const) {
          f.cyl(s, rear.cu - Math.min(t + rear.w * 0.06, rear.w / 2 - 0.03), y, rear.cv - 0.019, 0.0135, 0.031, wc(P.wood), 6, 0.0125, wc(shade(P.wood, 1.25)));
        }
        wallBox(f, f.b.s, rear, -0.04, 0.0, 0.008, 0.022, 0.002, 0.04, wc(P.timber), wc(shade(P.timber, 1.3)));
      });
    }
  }
}

/** Cloth banner hanging from an iron rod, with a gold device. */
export function banner(lot: Lot, w: Wall, t: number, y0: number, y1: number, col: RGB): void {
  const { f } = lot;
  if (!lived(lot)) return;
  detail(f, () => {
    wallBox(f, f.b.m, w, t - 0.017, t + 0.017, y1, y1 + 0.0045, -0.001, 0.0165, P.steelDark);
    wallPane(f, f.b.s, w, t - 0.0135, t + 0.0135, y0, y1, 0.0152, col);
    wallPane(f, f.b.s, w, t - 0.006, t + 0.006, y1 - 0.024, y1 - 0.012, 0.0166, P.gold);
  });
}

/** Free-standing flagpole on a small stone base. */
function flagpole(lot: Lot, u: number, y: number, v: number, col: RGB): void {
  const { f } = lot;
  if (!lived(lot)) return;
  detail(f, () => {
    f.box(f.b.s, u, y, v, 0.022, 0.012, 0.022, P.limestone[1]);
    f.box(f.b.m, u, y + 0.012, v, 0.0055, 0.2, 0.0055, P.steel);
    f.face(f.b.s, u, v, 0, 1, 0.003, 0.05, y + 0.176, y + 0.208, col, 0, 0.0007);
    f.face(f.b.s, u, v, 0, -1, -0.05, -0.003, y + 0.176, y + 0.208, col, 0, 0.0007);
  });
}

function buildBank(lot: Lot): void {
  const { f, hu, hv, level, r, lit, abandoned, damaged } = lot;
  // Era-aware bank styling across eras 1..5 (matches market/tavern; pantheon keeps its marble design)
  const eraOneRustic = lot.era <= 1 && lot.style !== 'pantheon';
  const eraFourModern = lot.era === 4 && lot.style !== 'pantheon';
  const style = eraOneRustic
    ? 'medieval'
    : lot.style === 'pantheon'
      ? 'pantheon'
      : lot.era === 2
        ? (lot.style === 'glass' ? 'medieval' : lot.style)
        : lot.era === 3 || eraFourModern
          ? 'brick'
          : lot.era >= 5
            ? 'glass'
            : lot.style;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[1]), 0, 0.012);

  // Set back multi-tile banks inside a civic forecourt so they read as sculpted palaces rather than flat block slabs
  const insetU = hu > 0.65 ? (hu - 0.5) * 0.34 : 0;
  const insetV = hv > 0.65 ? (hv - 0.5) * 0.34 : 0;
  const u0 = -hu + MARGIN + 0.02 + insetU, u1 = hu - MARGIN - 0.02 - insetU;
  const v0 = -hv + MARGIN + 0.02 + insetV * 0.7, v1 = hv - MARGIN - 0.08 - insetV * 1.1;
  const trim = wc(eraFourModern ? P.steelDark : P.limestone[2]);

  const br = r(6);
  if (style === 'glass') {
    // Era 5 crisp modern podium & dark-steel colonnaded banking hall + muted slate-glass curtain tower / atrium skylight
    const pTop = windowedBlock(f, u0, v0, u1, v1, 0.012, 2, {
      wall: wc(P.modern[1]),
      trim: wc(P.steelDark),
      roof: wc(FLAT_ROOF[0]),
      win: P.winDay,
      shop: true,
      piers: true,
      office: true,
      lit,
      boarded,
      clutter: false,
    }, lot.tx * 61 + lot.ty);
    awning(f, 0, -0.18, 0.18, v1, 0.012 + FLOOR_H * 1.15, 0.05, P.steelDark, 0.015);
    if (!boarded && lit > 0) {
      f.box(f.b.e, 0, 0.012 + FLOOR_H * 1.15 - 0.009, v1 + 0.054, 0.2, 0.012, 0.004, rgb('#ffe3a8'), { e: 2.80 });
    }
    const ins = (u1 - u0) * 0.14;
    const insV2 = (v1 - v0) * 0.14;
    const execFl = 2 + level * 2 + (lot.w * lot.h >= 4 ? 2 : 0);
    const bankCrown = br < 0.5 ? 'skylight' : br < 0.75 ? 'vault' : 'slope';
    glassCrownTower(lot, u0 + ins, v0 + insV2, u1 - ins, v1 - insV2, pTop, execFl, bankCrown, {
      boarded,
      lit,
      seed: lot.tx * 61 + lot.ty,
    });
    if (!boarded) {
      const front = wallOf(u0, v0, u1, v1);
      loadingBay(lot, wallOf(u0, v0, u1, v1, 2), 0.012, { coolers: true, pipeTop: pTop - 0.012 });
      shopSign(lot, front, 0, 0.012 + FLOOR_H * 1.5 - 0.01, 0.09, P.steelDark, rgb('#e8c56a'));
      if (level >= 2) {
        wallLantern(lot, front, -0.21, 0.1);
        wallLantern(lot, front, 0.21, 0.1);
        for (const side of [-1, 1]) roofPlanter(lot, front.cu + side * front.w * 0.3, pTop, v1 - insV2 / 2);
      }
      if (level >= 3) {
        // stainless bollards guarding the entrance and a pair of flags
        detail(f, () => {
          for (let i = -3; i <= 3; i++) f.box(f.b.m, i * 0.07, 0.012, v1 + 0.062, 0.011, 0.028, 0.011, P.steel);
        });
        flagpole(lot, -hu + 0.07, 0.012, v1 + 0.04, wc(pick(P.awnings, r(626))));
      }
    }
  } else if (style === 'brick') {
    // Beaux-Arts / Art Deco brick & limestone bank (Era 4: modernist concrete/limestone + dark-steel flat parapet)
    const wall = wc(eraFourModern ? P.concrete[1] : pick(P.bricks, r(1)));
    const pTop = plinth(f, u0, v0, u1, v1, 0.012, 0.034, wc(eraFourModern ? P.concrete[2] : P.limestone[3]), 0.007);
    const gH = FLOOR_H * 1.45;
    f.rbox(s, u0, v0, u1, v1, 0.012, gH, wc(P.limestone[1]));
    for (const [side, span] of [[0, u1 - u0], [1, v1 - v0], [2, u1 - u0], [3, v1 - v0]] as const) {
      const bays = Math.max(2, Math.round(span / 0.2));
      const bw = span / bays;
      for (let i = 0; i < bays; i++) {
        const tc = -span / 2 + (i + 0.5) * bw;
        const hw = Math.min(0.05, bw * 0.32);
        const isLit = !boarded && lit > 0;
        const cu = side === 1 ? u1 : side === 3 ? u0 : (u0 + u1) / 2;
        const cv = side === 0 ? v1 : side === 2 ? v0 : (v0 + v1) / 2;
        const nu = side === 1 ? 1 : side === 3 ? -1 : 0;
        const nv = side === 0 ? 1 : side === 2 ? -1 : 0;
        archFace(f, f.b.g, cu, cv, nu, nv, tc, hw, pTop + 0.004, 0.012 + gH - 0.015, P.winDay, isLit ? 0.195 : 0, 0.004, 6);
      }
    }
    const bandTop = cornice(f, u0, v0, u1, v1, 0.012 + gH, trim, 0.014, 0.018);
    const upperFl = 1 + Math.min(3, level + (lot.w * lot.h >= 4 ? 1 : 0));
    const stepU = hu > 0.65 ? (u1 - u0) * 0.12 : 0.004;
    const stepV = hv > 0.65 ? (v1 - v0) * 0.12 : 0.004;
    const cu0 = u0 + stepU, cu1 = u1 - stepU, cv0 = v0 + stepV, cv1 = v1 - stepV;
    const topY = windowedBlock(f, cu0, cv0, cu1, cv1, bandTop, upperFl, {
      wall,
      trim,
      roof: wc(eraFourModern ? FLAT_ROOF[1] : SLATE),
      bayW: 0.14,
      lit,
      boarded,
      piers: true,
      office: true,
      parapet: eraFourModern || br < 0.4,
      clutter: false,
    }, lot.tx * 61 + lot.ty);
    const wP = Math.min(0.28, (u1 - u0) * 0.34);
    portico(f, -wP, wP, v1 + 0.055, 0.075, 0.012, FLOOR_H * 1.25, 4, trim, true, wc(P.copper));
    // Grand recessed bronze double doors behind the bank portico
    detail(f, () => {
      f.face(f.b.m, 0, v1, 0, 1, -0.036, 0.036, pTop + 0.004, 0.012 + FLOOR_H * 1.02, BRONZE, 0, 0.0085);
      f.face(f.b.m, 0, v1, 0, 1, -0.0035, 0.0035, pTop + 0.006, 0.012 + FLOOR_H * 1.0, P.gold, 0, 0.0105);
    });
    for (const sgn of [-1, 1]) {
      const lu = sgn * (wP + 0.045);
      const lv = v1 + 0.05;
      f.box(f.b.m, lu, 0.012, lv, 0.018, 0.052, 0.018, P.steelDark);
      if (!boarded && lit > 0) {
        f.box(f.b.e, lu, 0.064, lv, 0.022, 0.022, 0.022, rgb('#ffe3a8'), { e: 2.80 });
      } else {
        f.box(s, lu, 0.064, lv, 0.022, 0.022, 0.022, rgb('#8b9096'));
      }
      f.box(s, lu, 0.086, lv, 0.016, 0.005, 0.016, P.steelDark);
    }
    const um = (cu0 + cu1) / 2, vm = (cv0 + cv1) / 2;
    if (!boarded) {
      // keystoned arches, then carved window heads and civic banners as the bank grows
      const base = wallOf(u0, v0, u1, v1);
      const front = wallOf(cu0, cv0, cu1, cv1);
      const rear = wallOf(u0, v0, u1, v1, 2);
      backDoor(lot, rear, 0, 0.012, BRONZE, trim);
      for (const e of [-1, 1]) drainpipe(lot, rear, e * (rear.w / 2 - 0.012), 0.012, 0.012 + gH - 0.004);
      for (const side of [1, 2, 3] as const) {
        const w = wallOf(cu0, cv0, cu1, cv1, side);
        pilasters(lot, w, bandTop, topY - 0.012, Math.max(1, Math.round(w.w / 0.14)), trim, 0.006);
      }
      const arches = Math.max(2, Math.round(base.w / 0.2));
      detail(f, () => {
        for (let i = 0; i < arches; i++) {
          const tc = -base.w / 2 + (i + 0.5) * (base.w / arches);
          if (Math.abs(base.cu + tc) > wP + 0.03) f.face(s, base.cu, v1, 0, 1, tc - 0.009, tc + 0.009, 0.012 + gH - 0.028, 0.012 + gH - 0.006, trim, 0, 0.0096);
        }
      });
      const bays = Math.max(1, Math.round(front.w / 0.14));
      if (level >= 2) windowTrim(lot, front, { y: bandTop + FLOOR_H + 0.025, bays }, { sill: trim, key: trim });
      if (level >= 3) {
        windowTrim(lot, front, { y: bandTop + FLOOR_H * 2 + 0.025, bays }, { key: trim });
        for (const side of [-1, 1]) banner(lot, front, side * (front.w / 2 - 0.045), bandTop + 0.03, bandTop + 0.13, wc(pick(P.awnings, r(626))));
      }
    }
    if (eraFourModern || br < 0.4) {
      // Stepped Deco parapet + glazed skylight pyramid
      f.rbox(s, cu0 + 0.03, cv1 - 0.024, cu1 - 0.03, cv1 + 0.002, topY + 0.016, 0.024, trim);
      const pw = (cu1 - cu0) * 0.44, pd = (cv1 - cv0) * 0.44;
      f.rbox(f.b.m, um - pw / 2, vm - pd / 2, um + pw / 2, vm + pd / 2, topY + 0.003, 0.012, P.steelDark);
      const py = topY + 0.015, pTopY = py + 0.055;
      const gCol = boarded ? rgb('#232a33') : MUTED_GLASS;
      const gEmis = !boarded && lit > 0 ? 2.52 : 0;
      f.tri(f.b.g, [um - pw * 0.45, py, vm + pd * 0.45], [um + pw * 0.45, py, vm + pd * 0.45], [um, pTopY, vm], gCol, gEmis);
      f.tri(f.b.g, [um + pw * 0.45, py, vm + pd * 0.45], [um + pw * 0.45, py, vm - pd * 0.45], [um, pTopY, vm], shade(gCol, 0.94), gEmis);
      f.tri(f.b.g, [um + pw * 0.45, py, vm - pd * 0.45], [um - pw * 0.45, py, vm - pd * 0.45], [um, pTopY, vm], shade(gCol, 0.9), gEmis);
      f.tri(f.b.g, [um - pw * 0.45, py, vm - pd * 0.45], [um - pw * 0.45, py, vm + pd * 0.45], [um, pTopY, vm], shade(gCol, 0.92), gEmis);
    } else if (br < 0.72) {
      mansard(f, cu0 + 0.004, cv0 + 0.004, cu1 - 0.004, cv1 - 0.004, topY, 0.065, wc(SLATE), boarded ? 0 : lit, lot.tx * 61 + lot.ty);
      f.rbox(s, um - 0.05, vm - 0.05, um + 0.05, vm + 0.05, topY + 0.065 + 0.002, 0.03, trim);
      const cupLit = !boarded && lit > 0;
      for (const [cu, cv, nu, nv] of [[um, vm + 0.05, 0, 1], [um + 0.05, vm, 1, 0], [um, vm - 0.05, 0, -1], [um - 0.05, vm, -1, 0]] as const) {
        f.face(f.b.g, cu, cv, nu, nv, -0.024, 0.024, topY + 0.073, topY + 0.092, P.winDay, cupLit ? 2.55 : 0, 0.003);
      }
      f.dome(s, um, topY + 0.097, vm, 0.044, wc(P.copper), 8, 4, 0.85);
    } else {
      pitchedRoof(f, cu0, cv0, cu1, cv1, topY, 0.095, wc(P.copper), { kind: 'hip', overhang: 0.016, trim });
      f.rbox(s, um - 0.045, vm - 0.045, um + 0.045, vm + 0.045, topY + 0.065, 0.032, trim);
      const cupLit = !boarded && lit > 0;
      for (const [cu, cv, nu, nv] of [[um, vm + 0.045, 0, 1], [um + 0.045, vm, 1, 0], [um, vm - 0.045, 0, -1], [um - 0.045, vm, -1, 0]] as const) {
        f.face(f.b.g, cu, cv, nu, nv, -0.022, 0.022, topY + 0.072, topY + 0.091, P.winDay, cupLit ? 2.55 : 0, 0.003);
      }
      f.dome(s, um, topY + 0.097, vm, 0.04, wc(P.copper), 8, 4, 0.9);
    }
  } else if (style === 'medieval') {
    if (eraOneRustic) {
      // Era 1 fieldstone & heavy-timber stronghouse with thatch roof & twin iron braziers (no anachronistic slate or clock)
      const wall = wc(P.concrete[3]);
      const timber = wc(P.timber);
      const topY = windowedBlock(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1, 0.012, 2, {
        wall,
        trim: timber,
        roof: wc(P.thatch),
        bayW: 0.18,
        wFrac: 0.34,
        floorH: FLOOR_H * 0.85,
        piers: true,
        lit,
        boarded,
        cornice: false,
        parapet: false,
        entrance: false,
        clutter: false,
      }, lot.tx * 61 + lot.ty);
      pitchedRoof(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1, topY, 0.145, wc(P.thatch), {
        kind: 'gable',
        ridgeU: false,
        overhang: 0.024,
        gableWall: timber,
        trim: timber,
        chimney: { u: u1 - 0.08, v: v0 + 0.08, col: wc(P.concrete[2]) },
      });
      gableTimbers(lot, (u0 + u1) / 2, v1, topY + 0.008, (u1 - u0 - 0.04) / 2 - 0.012, 0.135, wc(P.stucco[0]));
      archFace(f, s, 0, v1, 0, 1, 0, 0.046, 0.038, 0.012 + FLOOR_H * 0.82, wc(P.door), 0, 0.006, 6);
      const bOff = Math.min(u1 - 0.05, 0.12);
      brazier(f, -bOff, v1 + 0.036, 0.012, 0.85, !boarded && lit > 0);
      brazier(f, bOff, v1 + 0.036, 0.012, 0.85, !boarded && lit > 0);
      // iron straps on the strong door; shuttered slits, then goods in pledge and a lord's colours
      detail(f, () => {
        for (const sy of [0.05, 0.075]) f.face(s, 0, v1, 0, 1, -0.04, 0.04, sy, sy + 0.007, P.steelDark, 0, 0.0076);
      });
      if (!boarded) {
        const front = wallOf(u0 + 0.02, v0 + 0.02, u1 - 0.02, v1);
        timberBraces(lot, front, 0.045, 0.012 + FLOOR_H * 0.8, timber);
        if (level >= 2) {
          for (const side of [-1, 1]) banner(lot, front, side * 0.085, 0.07, 0.15, wc(pick(P.awnings, r(626))));
          barrelAndCrate(lot, u0 + 0.06, 0.012, v1 + 0.035);
        }
        if (level >= 3) {
          barrelAndCrate(lot, u1 - 0.11, 0.012, v1 + 0.035);
          pennant(lot, front.cu, topY + 0.13, v1 - 0.02, wc(pick(P.awnings, r(626))));
        }
      }
    } else {
      // Warm dressed limestone guildhall with stone buttresses, terracotta/slate pitched roof, stepped gable, or hipped bellcote
      const wall = wc(P.limestone[1]);
      const roofTile = wc(lot.era === 2 ? terracottaRoof(lot) : SLATE);
      const fl = 2 + Math.min(1, level);
      const topY = windowedBlock(f, u0, v0, u1, v1, 0.012, fl, {
        wall,
        trim,
        roof: roofTile,
        bayW: 0.15,
        lit,
        boarded,
        piers: true,
        cornice: false,
        parapet: false,
        clutter: false,
      }, lot.tx * 61 + lot.ty);
      if (br < 0.45) {
        pitchedRoof(f, u0, v0, u1, v1, topY, 0.13, roofTile, {
          kind: 'gable',
          ridgeU: false,
          overhang: 0.022,
          gableWall: wall,
          trim,
          chimney: { u: u1 - 0.08, v: v0 + 0.08, col: wc(P.limestone[3]) },
        });
        clockFace(f, 0, v1, 0, 1, topY + 0.055, 0.036, !boarded && lit > 0);
      } else if (br < 0.75) {
        pitchedRoof(f, u0, v0, u1, v1, topY, 0.12, roofTile, {
          kind: 'gable',
          ridgeU: false,
          overhang: 0.012,
          gableWall: wall,
          trim,
          dormers: 2,
          lit: boarded ? 0 : lit,
          seed: lot.tx * 61 + lot.ty,
          chimney: { u: u1 - 0.08, v: v0 + 0.08, col: wc(P.limestone[3]) },
        });
        steppedGable(f, u0, u1, v1, topY - 0.003, 0.12, wall, trim, 4);
        clockFace(f, 0, v1 + 0.004, 0, 1, topY + 0.048, 0.032, !boarded && lit > 0);
      } else {
        pitchedRoof(f, u0, v0, u1, v1, topY, 0.115, roofTile, {
          kind: 'hip',
          overhang: 0.022,
          trim,
          dormers: 2,
          lit: boarded ? 0 : lit,
          seed: lot.tx * 61 + lot.ty,
          chimney: { u: u1 - 0.08, v: v0 + 0.08, col: wc(P.limestone[3]) },
        });
        const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
        f.rbox(s, um - 0.04, vm - 0.04, um + 0.04, vm + 0.04, topY + 0.085, 0.045, wall);
        pitchedRoof(f, um - 0.04, vm - 0.04, um + 0.04, vm + 0.04, topY + 0.13, 0.035, wc(P.copper), { kind: 'hip', overhang: 0.008, trim });
        clockFace(f, um, vm + 0.04, 0, 1, topY + 0.108, 0.022, !boarded && lit > 0);
      }
      archFace(f, s, 0, v1, 0, 1, 0, 0.05, 0.04, 0.012 + FLOOR_H * 0.9, wc(P.door), 0, 0.005, 6);
      if (!boarded) {
        const front = wallOf(u0, v0, u1, v1);
        const bays = Math.max(1, Math.round(front.w / 0.15));
        windowTrim(lot, front, { y: 0.012 + FLOOR_H + 0.025, bays }, { sill: trim, key: level >= 2 ? trim : undefined });
        if (level >= 2) {
          wallLantern(lot, front, -0.075, 0.075);
          wallLantern(lot, front, 0.075, 0.075);
        }
        if (level >= 3) for (const side of [-1, 1]) banner(lot, front, side * (front.w / 2 - 0.05), 0.1, 0.215, wc(pick(P.awnings, r(626))));
        // stone buttresses between the side and back windows, and a small door to the strong room
        for (const side of [1, 2, 3] as const) {
          const w = wallOf(u0, v0, u1, v1, side);
          pilasters(lot, w, 0.012, topY - 0.035, Math.max(1, Math.round(w.w / 0.3)), wc(P.limestone[0]), 0.012);
        }
        // the strong-room door sits mid-bay, clear of the buttresses
        const back = wallOf(u0, v0, u1, v1, 2);
        backDoor(lot, back, -back.w / 2 + back.w / Math.max(1, Math.round(back.w / 0.3)) / 2, 0.012, wc(P.door), trim);
      }
    }
  } else {
    // Classical marble temple bank with deeper stylobate, portico + verdigris copper dome or temple pedimented roof
    const wall = wc(pick(P.marble, r(1)));
    const fl = 2 + Math.min(2, level) + (lot.w * lot.h >= 4 ? 1 : 0);
    const styTop = plinth(f, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, 0.012, 0.036, wc(P.limestone[3]), 0.008);
    const usePediment = br >= 0.55;
    const topY = windowedBlock(f, u0, v0, u1, v1, styTop, fl, {
      wall,
      trim,
      roof: wc(P.limestone[0]),
      bayW: 0.15,
      lit,
      boarded,
      piers: true,
      office: true,
      parapet: !usePediment,
      clutter: false,
    }, lot.tx * 61 + lot.ty);
    portico(f, -Math.min(0.32, (u1 - u0) * 0.36), Math.min(0.32, (u1 - u0) * 0.36), v1 + 0.055, 0.08, 0.012, FLOOR_H * 1.45, 4, trim, true, wc(P.copper));
    detail(f, () => {
      f.face(f.b.m, 0, v1, 0, 1, -0.04, 0.04, styTop + 0.004, styTop + FLOOR_H * 1.02, BRONZE, 0, 0.0085);
      f.face(f.b.m, 0, v1, 0, 1, -0.004, 0.004, styTop + 0.006, styTop + FLOOR_H * 1.0, P.gold, 0, 0.0105);
    });
    if (usePediment) {
      const pH = Math.min(0.13, (u1 - u0) * 0.24);
      pitchedRoof(f, u0, v0, u1, v1, topY, pH, wc(P.copper), {
        kind: 'gable',
        ridgeU: false,
        overhang: 0.02,
        gableWall: wall,
        trim,
        dormers: 2,
        lit: boarded ? 0 : lit,
        seed: lot.tx * 61 + lot.ty,
      });
      const vm = (v0 + v1) / 2;
      const cupY = topY + pH * 0.78;
      const cupH = pH * 0.22 + 0.058;
      const cupTop = cupY + cupH;
      f.rbox(s, -0.055, vm - 0.055, 0.055, vm + 0.055, cupY, cupH, wall, { top: trim });
      const cupLit = !boarded && lit > 0;
      const winY0 = cupTop - 0.028, winY1 = cupTop - 0.006;
      for (const [cu, cv, nu, nv] of [[0, vm + 0.055, 0, 1], [0.055, vm, 1, 0], [0, vm - 0.055, 0, -1], [-0.055, vm, -1, 0]] as const) {
        f.face(f.b.g, cu, cv, nu, nv, -0.026, 0.026, winY0, winY1, P.winDay, cupLit ? 2.55 : 0, 0.003);
      }
      f.dome(s, 0, cupTop, vm, 0.048, wc(P.copper), 8, 4, 0.95);
    } else {
      const domeR = Math.min(0.28, Math.min(u1 - u0, v1 - v0) * 0.25);
      domeOnDrum(f, 0, (v0 + v1) / 2, topY, domeR, 0.07, wall, wc(P.copper), true, boarded ? 0 : lit);
    }
    if (!boarded) {
      // carved window heads beside the portico; lanterns, then banners and flags
      const front = wallOf(u0, v0, u1, v1);
      const bays = Math.max(1, Math.round(front.w / 0.15));
      // the colonnade carries on round the sides and back as flat pilasters
      for (const side of [1, 2, 3] as const) {
        const w = wallOf(u0, v0, u1, v1, side);
        pilasters(lot, w, styTop, topY - 0.022, Math.max(1, Math.round(w.w / 0.15)), trim);
      }
      const colonnade = Math.min(0.32, (u1 - u0) * 0.36);
      const hidden = (tt: number): boolean => Math.abs(front.cu + tt) < colonnade + 0.02;
      windowTrim(lot, front, { y: styTop + FLOOR_H + 0.025, bays }, { sill: trim, key: trim, skip: hidden });
      if (level >= 2) {
        windowTrim(lot, front, { y: styTop + FLOOR_H * 2 + 0.025, bays }, { key: trim, skip: hidden });
        if (colonnade + 0.04 < front.w / 2) {
          wallLantern(lot, front, -colonnade - 0.03, styTop + 0.07);
          wallLantern(lot, front, colonnade + 0.03, styTop + 0.07);
        }
      }
      if (level >= 3) {
        for (const side of [-1, 1]) banner(lot, front, side * (front.w / 2 - 0.03), styTop + 0.11, styTop + 0.23, wc(pick(P.awnings, r(626))));
        flagpole(lot, -hu + 0.06, 0.012, v1 + 0.045, wc(pick(P.awnings, r(627))));
      }
      for (const pu of [-hu + 0.12, hu - 0.12]) {
        f.box(s, pu, 0.012, hv - 0.05, 0.048, 0.02, 0.048, trim);
        f.box(s, pu, 0.032, hv - 0.05, 0.038, 0.016, 0.038, P.hedge);
        lampPost(f, pu * 0.72, hv - 0.04, 0.012, 0.085, lit > 0);
      }
      if (insetU > 0.12) {
        f.tree(-hu + 0.14, -hv + 0.14, 0.46, r(15));
        f.tree(hu - 0.14, -hv + 0.14, 0.46, r(16));
      }
    }
  }
  if (!boarded && (style === 'brick' || style === 'glass')) {
    emitFrontageProp(f, -hu + 0.16, hv - 0.035, 0.012, 'planter', trim);
    emitFrontageProp(f, hu - 0.16, hv - 0.035, 0.012, style === 'glass' ? 'rack' : 'planter', trim);
  }
}

function buildEmporium(lot: Lot): void {
  const { f, hu, hv, style, level, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));

  const frontPlaza = hv > 0.65 ? 0.14 : 0;
  const sideInset = hu > 0.65 ? (hu - 0.5) * 0.16 : 0;
  const u0 = -hu + MARGIN + sideInset, u1 = hu - MARGIN - sideInset;
  const v0 = -hv + MARGIN + (hv > 0.65 ? 0.06 : 0), v1 = hv - MARGIN - frontPlaza;
  const fl = Math.min(7, 2 + level + (lot.w * lot.h >= 4 ? 2 : lot.w >= 2 || lot.h >= 2 ? 1 : 0));
  const wall = wc(style === 'glass' ? P.modern[0] : style === 'brick' ? pick(P.bricks, r(1)) : pick(P.limestone, r(1)));
  const trim = wc(P.limestone[3]);
  const awCol = wc(pick(P.awnings, r(2)));

  // 2-floor grand retail podium with awnings on both +v and +u street fronts
  const podiumFl = Math.min(2, fl);
  const eRoof = r(3);
  const medievalEmp = style === 'medieval' || lot.era <= 2;
  const noCrownParapet = medievalEmp || (style === 'classical' && eRoof < 0.32);
  const pTop = windowedBlock(f, u0, v0, u1, v1, 0.008, podiumFl, {
    wall,
    trim,
    roof: wc(SLATE),
    shop: true,
    awning: awCol,
    awningSides: [0, 1],
    piers: true,
    lit,
    boarded,
    clutter: false,
    ...(fl <= podiumFl && noCrownParapet ? { parapet: false } : {}),
  }, lot.tx * 67 + lot.ty);

  let topY = pTop;
  let cu0 = u0, cu1 = u1, cv0 = v0, cv1 = v1;
  if (fl > podiumFl) {
    // Generous wedding-cake setback on multi-tile lots so 2x2+ emporiums read as sculpted department stores, not flat slabs
    const insU = hu > 0.65 ? Math.min(0.42, (u1 - u0) * 0.2) : Math.min(0.05, (u1 - u0) * 0.08);
    const insV = hv > 0.65 ? Math.min(0.42, (v1 - v0) * 0.2) : Math.min(0.05, (v1 - v0) * 0.08);
    cu0 = u0 + insU; cu1 = u1 - insU; cv0 = v0 + insV; cv1 = v1 - insV;
    topY = windowedBlock(f, cu0, cv0, cu1, cv1, pTop, fl - podiumFl, {
      wall: shade(wall, 1.03),
      trim,
      roof: wc(SLATE),
      piers: true,
      lit,
      boarded,
      clutter: false,
      parapet: !noCrownParapet,
    }, lot.tx * 71 + lot.ty);
  }

  // Non-intersecting roof crown tailored by style/era
  const skU = (cu1 - cu0) * 0.62, skV = (cv1 - cv0) * 0.54;
  const cxMid = (cu0 + cu1) / 2, czMid = (cv0 + cv1) / 2;
  if (medievalEmp) {
    pitchedRoof(f, cu0, cv0, cu1, cv1, topY, Math.min(0.14, (cv1 - cv0) * 0.26), wc(lot.era <= 1 ? P.thatch : terracottaRoof(lot)), {
      kind: eRoof < 0.5 ? 'hip' : 'gable',
      overhang: 0.018,
      gableWall: wall,
      trim,
      dormers: 2,
      lit: boarded ? 0 : lit,
      seed: lot.tx * 71 + lot.ty,
    });
    if (cu1 - cu0 >= cv1 - cv0) {
      const rise = Math.min(0.14, (cv1 - cv0) * 0.26);
      frontGable(lot, (cu0 + cu1) / 2, Math.min(0.075, (cu1 - cu0) * 0.1), rise * 0.62, {
        vEave: cv1 + 0.018, yEave: topY + 0.014, run: (cv1 - cv0) / 2 + 0.018, rise,
        wall, roof: wc(lot.era <= 1 ? P.thatch : terracottaRoof(lot)), trim,
      });
    }
  } else if (style === 'glass') {
    const gCol = boarded ? rgb('#232a33') : MUTED_GLASS;
    const gEmis = lit > 0 && !boarded ? 2.52 : 0;
    if (eRoof < 0.5) {
      f.rbox(s, cxMid - skU / 2 - 0.015, czMid - skV / 2 - 0.015, cxMid + skU / 2 + 0.015, czMid + skV / 2 + 0.015, topY + 0.003, 0.025, trim);
      f.barrelU(f.b.g, cxMid - skU / 2, cxMid + skU / 2, czMid - skV / 2, czMid + skV / 2, topY + 0.028, 0.1, gCol, 10, gEmis, P.steelDark);
      for (const frac of [0.25, 0.5, 0.75]) {
        const ru = cxMid - skU / 2 + frac * skU;
        barrelRibU(f, f.b.m, ru - 0.007, ru + 0.007, czMid - skV / 2, czMid + skV / 2, topY + 0.028, 0.1, P.steelDark, 10);
      }
      if (!boarded) {
        if (fl >= 5 && lit > 0) beacon(f, cxMid, topY > pTop ? cv0 + 0.06 : czMid - skV / 2 - 0.04, topY + 0.003, 0.08);
        else hvac(f, cu1 - 0.08, cv0 + 0.07, topY + 0.003, 0.06, 0.05, 0.03);
      }
    } else {
      // Butterfly glass conservatory + front pergola terrace
      const a0 = cxMid - skU / 2, a1 = cxMid + skU / 2, b0 = cv0 + 0.04, b1 = czMid + 0.02;
      if (b1 - b0 > 0.12 && a1 - a0 > 0.14) {
        const bm = (b0 + b1) / 2;
        const yL = topY + 0.014, yH = yL + 0.055;
        f.rbox(s, a0, b0, a1, b1, topY + 0.003, 0.011, trim);
        f.quad(f.b.g, [a0, yH, b1], [a1, yH, b1], [a1, yL, bm], [a0, yL, bm], gCol, gEmis);
        f.quad(f.b.g, [a0, yL, bm], [a1, yL, bm], [a1, yH, b0], [a0, yH, b0], shade(gCol, 0.94), gEmis);
        f.tri(s, [a1, yL, b1], [a1, yL, bm], [a1, yH, b1], P.steelDark);
        f.tri(s, [a1, yL, bm], [a1, yL, b0], [a1, yH, b0], P.steelDark);
        f.tri(s, [a0, yL, bm], [a0, yL, b1], [a0, yH, b1], P.steelDark);
        f.tri(s, [a0, yL, b0], [a0, yL, bm], [a0, yH, b0], P.steelDark);
      }
      if (cv1 - (czMid + 0.04) > 0.08 && cu1 - cu0 > 0.2) {
        const gu0 = cu0 + 0.05, gu1 = cu1 - 0.05, gv0 = czMid + 0.04, gv1 = cv1 - 0.035;
        const wood = wc(P.woodLight);
        const postH = FLOOR_H * 0.58;
        const strH = 0.008;
        for (const pu of [gu0 + 0.01, gu1 - 0.01]) {
          for (const pv of [gv0 + 0.01, gv1 - 0.01]) {
            f.box(s, pu, topY + 0.003, pv, 0.01, postH, 0.01, wood);
          }
          f.rbox(s, pu - 0.005, gv0, pu + 0.005, gv1, topY + 0.003 + postH, strH, wood);
        }
        for (let b = 0; b < 3; b++) {
          const bv = gv0 + 0.01 + (b / 2) * (gv1 - gv0 - 0.02);
          f.rbox(s, gu0, bv - 0.005, gu1, bv + 0.005, topY + 0.003 + postH + strH, 0.009, wood);
        }
      }
    }
  } else if (style === 'brick' && eRoof < 0.28) {
    // Stepped Art Deco belvedere penthouse & terrace crown (distinct non-barrel/non-glass silhouette)
    const pw1 = (cu1 - cu0) * 0.64, pd1 = (cv1 - cv0) * 0.6;
    const pw2 = pw1 * 0.58, pd2 = pd1 * 0.58;
    f.rbox(s, cxMid - pw1 / 2, czMid - pd1 / 2, cxMid + pw1 / 2, czMid + pd1 / 2, topY + 0.003, 0.034, wall, { top: trim });
    f.rbox(s, cxMid - pw2 / 2, czMid - pd2 / 2, cxMid + pw2 / 2, czMid + pd2 / 2, topY + 0.037, 0.036, shade(wall, 1.05), { top: trim });
    windowsAround(f, cxMid - pw1 / 2, czMid - pd1 / 2, cxMid + pw1 / 2, czMid + pd1 / 2, [topY + 0.011], lot.tx * 71 + lot.ty, {
      winH: 0.018, lit: boarded ? 0 : lit, noFloors: true, sill: null,
    });
  } else if (style === 'brick' && eRoof < 0.46) {
    // Stepped Art Deco parapet + lit clerestory skylight monitor
    const wSpan = cu1 - cu0;
    f.rbox(s, cu0 + 0.025, cv1 - 0.024, cu1 - 0.025, cv1 + 0.002, topY + 0.016, 0.026, wall, { top: trim });
    f.rbox(s, cxMid - wSpan * 0.25, cv1 - 0.022, cxMid + wSpan * 0.25, cv1 + 0.002, topY + 0.042, 0.022, trim);
    f.rbox(s, cxMid - skU / 2, czMid - skV / 2, cxMid + skU / 2, czMid + skV / 2, topY + 0.003, 0.022, trim);
    f.barrelU(f.b.g, cxMid - skU / 2 + 0.01, cxMid + skU / 2 - 0.01, czMid - skV / 2 + 0.01, czMid + skV / 2 - 0.01, topY + 0.025, 0.06, boarded ? rgb('#232a33') : MUTED_GLASS, 8, lit > 0 && !boarded ? 2.52 : 0, P.steelDark);
  } else if (style === 'classical' && eRoof < 0.32) {
    // Dome-free classical mansard skirt + central balustrade lantern
    const my = mansard(f, cu0 + 0.004, cv0 + 0.004, cu1 - 0.004, cv1 - 0.004, topY, 0.072, wc(SLATE), boarded ? 0 : lit, lot.tx * 71 + lot.ty);
    const lR = Math.min(0.11, Math.min(cu1 - cu0, cv1 - cv0) * 0.22);
    f.rbox(s, cxMid - lR, czMid - lR, cxMid + lR, czMid + lR, my + 0.002, 0.03, trim, { top: wc(P.copper) });
    windowsAround(f, cxMid - lR, czMid - lR, cxMid + lR, czMid + lR, [my + 0.009], lot.tx * 73 + lot.ty, {
      bays: 1, winH: 0.016, lit: boarded ? 0 : lit, noFloors: true, sill: null,
    });
  } else if (eRoof < 0.64) {
    // Galleria barrel vault with limestone end pediments (no domeOnDrum)
    const gCol = boarded ? rgb('#232a33') : MUTED_GLASS;
    f.barrelU(f.b.g, cxMid - skU / 2, cxMid + skU / 2, czMid - skV / 2, czMid + skV / 2, topY + 0.003, 0.1, gCol, 10, lit > 0 && !boarded ? 2.52 : 0, wc(P.copperDark));
    for (const frac of [0.33, 0.67]) {
      const ru = cxMid - skU / 2 + frac * skU;
      barrelRibU(f, f.b.m, ru - 0.007, ru + 0.007, czMid - skV / 2, czMid + skV / 2, topY + 0.003, 0.1, wc(P.copperDark), 10);
    }
  } else if (eRoof >= 0.84) {
    // Stepped rooftop pavilion & clerestory skylight lantern crown
    const pw1 = (cu1 - cu0) * 0.62, pd1 = (cv1 - cv0) * 0.58;
    const pw2 = pw1 * 0.56, pd2 = pd1 * 0.56;
    f.rbox(s, cxMid - pw1 / 2, czMid - pd1 / 2, cxMid + pw1 / 2, czMid + pd1 / 2, topY + 0.003, 0.034, wall, { top: trim });
    windowsAround(f, cxMid - pw1 / 2, czMid - pd1 / 2, cxMid + pw1 / 2, czMid + pd1 / 2, [topY + 0.011], lot.tx * 73 + lot.ty, {
      winH: 0.018, lit: boarded ? 0 : lit, noFloors: true, sill: null,
    });
    f.rbox(s, cxMid - pw2 / 2, czMid - pd2 / 2, cxMid + pw2 / 2, czMid + pd2 / 2, topY + 0.037, 0.036, trim, { top: wc(P.copper) });
    f.rbox(f.b.g, cxMid - pw2 * 0.36, czMid - pd2 * 0.36, cxMid + pw2 * 0.36, czMid + pd2 * 0.36, topY + 0.073, 0.016, boarded ? rgb('#232a33') : MUTED_GLASS, { e: !boarded && lit > 0 ? 2.52 : 0 });
  } else {
    // Attic plinth + verdigris copper dome scaled proportionally to the upper block
    const dR = Math.min(0.28, Math.min(cu1 - cu0, cv1 - cv0) * 0.24);
    f.rbox(s, cxMid - dR * 1.25, czMid - dR * 1.25, cxMid + dR * 1.25, czMid + dR * 1.25, topY + 0.003, 0.032, trim);
    domeOnDrum(f, cxMid, czMid, topY + 0.035, dR, 0.05 + (dR - 0.14) * 0.25, wall, wc(P.copper), false, boarded ? 0 : lit);
  }

  // Podium roof terrace clutter where the tower doesn't sit on it
  if (!boarded && fl > podiumFl) {
    const ring = [[u0, v0, u1, cv0 - 0.004], [u0, cv1 + 0.004, u1, v1]];
    for (const [a, b, c, d] of ring) {
      if (c - a > 0.2 && d - b > 0.1) roofClutter(f, a, b, c, d, pTop, lot.tx * 3 + lot.ty + (b > 0 ? 1 : 0), { green: r(12) < 0.55, wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'commercial', floors: fl });
    }
  }
  // Grand front entrance marquee + street furniture
  if (!boarded) {
    awning(f, 0, -0.14, 0.14, v1, 0.008 + FLOOR_H * 1.15, 0.052, wc(P.steelDark), 0.016);
    if (lit > 0) {
      f.box(f.b.e, 0, 0.008 + FLOOR_H * 1.15 - 0.009, v1 + 0.056, 0.18, 0.012, 0.004, rgb('#ffe3a8'), { e: 2.80 });
    }
    lampPost(f, -hu + 0.08, hv - 0.04, 0.008, 0.085, lit > 0);
    lampPost(f, hu - 0.08, hv - 0.04, 0.008, 0.085, lit > 0);
    if (frontPlaza > 0.1) {
      f.tree(-hu + 0.18, hv - 0.09, 0.44, r(18));
      f.tree(hu - 0.18, hv - 0.09, 0.44, r(19));
      emitFrontageProp(f, -0.22, hv - 0.036, 0.008, 'bench', wc(P.wood));
      emitFrontageProp(f, 0.22, hv - 0.036, 0.008, 'planter', wc(P.wood));
    } else {
      emitFrontageProp(f, -hu + 0.18, hv - 0.031, 0.008, 'planter', wc(P.wood));
      emitFrontageProp(f, hu - 0.18, hv - 0.031, 0.008, 'rack', wc(P.wood));
    }
    // Department-store dressing: name board, then store banners and lanterns, then roof flags and tables
    const front = wallOf(u0, v0, u1, v1);
    const brand = wc(pick(P.awnings, r(626)));
    // goods come in at the back; a floor band ties the back and sides together
    loadingBay(lot, wallOf(u0, v0, u1, v1, 2), 0.008, { goods: true, canopy: shade(brand, 0.85), pipeTop: pTop - 0.012 });
    if (fl > podiumFl) {
      // the store's tall sign on the upper block and its colours down the side walls
      const upper = wallOf(cu0, cv0, cu1, cv1);
      const sy0 = pTop + 0.02, sy1 = Math.min(topY - 0.02, pTop + 0.2);
      if (sy1 - sy0 > 0.08 && !medievalEmp) {
        detail(f, () => {
          const t = upper.w / 2 - 0.03;
          wallBox(f, f.b.s, upper, t - 0.007, t + 0.007, sy0, sy1, -0.001, 0.036, brand, wc(P.limestone[2]));
          for (let y = sy0 + 0.012; y + 0.014 < sy1; y += 0.024) wallBox(f, f.b.s, upper, t - 0.0085, t + 0.0085, y, y + 0.012, 0.01, 0.03, wc(P.limestone[2]));
        });
      }
      for (const side of [1, 3] as const) {
        const w = wallOf(cu0, cv0, cu1, cv1, side);
        if (level >= 2 && w.w > 0.24) banner(lot, w, 0, pTop + 0.025, Math.min(topY - 0.06, pTop + 0.16), brand);
      }
    }
    shopSign(lot, front, 0, 0.008 + FLOOR_H * 1.5 - 0.01, 0.12, wc(shade(brand, 0.8)));
    const early = medievalEmp;
    if (early) {
      hangingSign(lot, front, -front.w / 2 + 0.03, 0.15, brand);
      barrelAndCrate(lot, u0 + 0.05, 0.008, v1 + 0.03);
      timberBraces(lot, front, 0.185, 0.27, wc(P.timber));
    }
    if (level >= 2) {
      wallLantern(lot, front, -0.18, 0.092);
      wallLantern(lot, front, 0.18, 0.092);
      if (fl > podiumFl) {
        const upper = wallOf(cu0, cv0, cu1, cv1);
        for (const side of [-1, 1]) banner(lot, upper, side * upper.w * 0.3, pTop + 0.025, Math.min(topY - 0.06, pTop + 0.16), brand);
      }
    }
    if (level >= 3) {
      pavementTable(lot, u1 - 0.1, 0.008, v1 + 0.032, wc(P.white));
      pavementTable(lot, u0 + 0.14, 0.008, v1 + 0.032, wc(P.white));
      for (const pu of [u0 + 0.035, u1 - 0.035]) pennant(lot, pu, pTop, v1 - 0.03, brand);
    }
  }
}

function buildOfficeTower(lot: Lot): void {
  const { f, hu, hv, style, level, density, r, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  const area = lot.w * lot.h;
  const core = jitteredCore(lot);
  let totalFl = Math.min(22, Math.round(6 + 16 * core), 5 + level * 3 + density * 2 + (area >= 4 ? 4 : 0));
  const gr = r(61);
  let mk: MatKind =
    style === 'glass'
      ? gr < 0.4 && glassAllowed(lot) ? 'glass' : gr < 0.62 ? 'limestone' : gr < 0.86 ? 'brick' : 'concrete'
      : style === 'pantheon' ? 'limestone' : lotMaterialKind(lot);
  if (mk === 'painted') mk = 'limestone';
  if (mk === 'brownstone') mk = 'brick';

  let arch = r(75);
  // Hero downtown towers: in the dense core, ~half of masonry (non-glass) office lots rise 14-19 storeys as
  // stepped limestone/brick setback towers (archetype 4) so the core has a readable skyline, not glass slabs.
  if (mk !== 'glass' && !boarded && coreFactor(lot) > 0.4 && hash01(lot.tx, lot.ty, 977) < 0.5) {
    totalFl = Math.max(totalFl, 14 + Math.floor(r(88) * 6));
    arch = 0.85 + r(89) * 0.1;
  }
  const seed = lot.tx * 73 + lot.ty;
  const awCol = pick(P.awnings, r(5));
  const preservePinnedDeco = lot.theme === 'brick_art_deco' && lot.level === 3;
  const allowNewCrown = !preservePinnedDeco && (lot.level >= 3 || totalFl >= 7);
  const offCtx = { era: lot.era, style, use: 'office' as const, legacyClutter: preservePinnedDeco };
  // Where the finishing pass below puts the entrance dressing and the low-roof equipment
  let entries: Wall[] = [wallOf(u0, v0, u1, v1)];
  let ledge: number | null = null;
  let entryRoof: EntryRoof | null = null;
  // Walls that reach the back of the lot, for the service doors (null: the block steps in here)
  let rears: Wall[] | null = null;

  if (mk === 'glass') {
    const podiumFl = 2;
    const tFl = Math.max(3, totalFl - podiumFl);
    const useGlassCrown = allowNewCrown && r(91) < 0.55;
    const gCrownKind = (['vault', 'slope', 'mech', 'pergola'] as const)[Math.floor(r(93) * 4) % 4];

    if (area >= 4 && arch >= 0.5 && arch < 0.72 && r(76) > 0.5) {
      // H-shape corporate complex with glazed central atrium spine
      const wall = wc(P.concrete[1]);
      const trim = wc(P.steel);
      const roof = wc(FLAT_ROOF[0]);
      const h = hShapeBlock(f, u0, v0, u1, v1, 0.008, podiumFl, {
        wall, trim, roof, shop: true, office: true, lit, boarded, seed, ...offCtx,
        ...(preservePinnedDeco ? {} : { clutter: false }),
      });
      const wW = (u1 - u0) * 0.31;
      entries = [wallOf(u0, v0, u0 + wW, v1)];
      if (useGlassCrown) {
        glassCrownTower(lot, u0 + 0.03, v0 + 0.03, u0 + wW - 0.03, v1 - 0.03, h.topY, tFl, gCrownKind, { boarded, lit, seed: seed + 1 });
        glassCrownTower(lot, u1 - wW + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, h.topY, Math.max(3, tFl - 2), 'vault', { boarded, lit, seed: seed + 17 });
      } else {
        curtainTower(lot, u0 + 0.03, v0 + 0.03, u0 + wW - 0.03, v1 - 0.03, h.topY, tFl, { boarded, seed: seed + 1, setbacks: r(70) < 0.4 });
        curtainTower(lot, u1 - wW + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, h.topY, Math.max(3, tFl - 2), { boarded, seed: seed + 17 });
      }
      if (!boarded) {
        groundPlaza(f, u0 + wW + 0.004, v1 - (v1 - v0) * 0.22 + 0.004, u1 - wW - 0.004, v1, 0.008, {
          col: wc(P.limestone[2]), curb: trim, fountain: true, lamps: true, lit: lit > 0,
        });
      }
    } else if (area >= 4) {
      // Twin curtain-wall slabs + framed steel/glass skybridge
      const pTop = windowedBlock(f, u0, v0, u1, v1, 0.008, podiumFl, {
        wall: wc(P.concrete[1]), trim: wc(P.steel), roof: wc(FLAT_ROOF[0]), shop: true, office: true, lit, boarded, ...offCtx,
        ...(preservePinnedDeco ? {} : { clutter: false }),
      }, lot.tx * 71 + lot.ty);
      ledge = pTop;
      const gap = 0.08;
      if (useGlassCrown) {
        glassCrownTower(lot, u0 + 0.06, v0 + 0.08, -gap, v1 - 0.08, pTop, tFl, gCrownKind, { boarded, lit, seed: lot.tx * 37 + lot.ty + 1 });
        glassCrownTower(lot, gap, v0 + 0.08, u1 - 0.06, v1 - 0.08, pTop, Math.max(3, tFl - 2), gCrownKind === 'slope' ? 'vault' : 'slope', { boarded, lit, seed: lot.tx * 37 + lot.ty + 17, needle: totalFl >= 14 });
      } else {
        curtainTower(lot, u0 + 0.06, v0 + 0.08, -gap, v1 - 0.08, pTop, tFl, { boarded, seed: lot.tx * 37 + lot.ty + 1, setbacks: r(70) < 0.4 });
        curtainTower(lot, gap, v0 + 0.08, u1 - 0.06, v1 - 0.08, pTop, Math.max(3, tFl - 2), { boarded, seed: lot.tx * 37 + lot.ty + 17, needle: totalFl >= 14 });
      }
      // Framed skybridge (steel soffit, roof cap, mullions & muted glass)
      const sbY = pTop + Math.floor(tFl * 0.55) * FLOOR_H;
      const sbH = FLOOR_H * 0.9;
      f.rbox(f.b.m, -gap - 0.004, -0.125, gap + 0.004, 0.125, sbY - 0.012, 0.012, P.steelDark);
      f.rbox(f.b.g, -gap - 0.004, -0.12, gap + 0.004, 0.12, sbY, sbH, boarded ? rgb('#232a33') : MUTED_GLASS, { e: lit > 0 && !boarded ? 2.52 : 0 });
      f.rbox(f.b.m, -gap - 0.004, -0.125, gap + 0.004, 0.125, sbY + sbH, 0.012, P.steelDark);
      for (const mu of [-gap * 0.5, 0, gap * 0.5]) {
        f.box(f.b.m, mu, sbY, 0.122, 0.007, sbH, 0.007, P.steelDark);
        f.box(f.b.m, mu, sbY, -0.122, 0.007, sbH, 0.007, P.steelDark);
      }
    } else if (arch < 0.25) {
      // Chamfered podium + curtain tower
      const pTop = chamferedBlock(f, u0, v0, u1, v1, 0.008, podiumFl, (u1 - u0) * 0.15, {
        wall: wc(P.concrete[1]), trim: wc(P.steel), roof: wc(FLAT_ROOF[0]), shop: true, office: true, lit, boarded,
      }, seed + 5);
      entries = [wallOf(u0 + (u1 - u0) * 0.15, v0, u1 - (u1 - u0) * 0.15, v1)];
      const ins = 0.08;
      if (useGlassCrown) {
        glassCrownTower(lot, u0 + ins, v0 + ins, u1 - ins, v1 - ins, pTop, tFl, gCrownKind, { boarded, lit, seed: lot.tx * 37 + lot.ty + 3, needle: tFl >= 13 && r(72) < 0.5 });
      } else {
        curtainTower(lot, u0 + ins, v0 + ins, u1 - ins, v1 - ins, pTop, tFl, {
          boarded, seed: lot.tx * 37 + lot.ty + 3, needle: tFl >= 13 && r(72) < 0.5, setbacks: tFl >= 8 && r(73) < 0.35,
        });
      }
    } else if (arch >= 0.72) {
      // Full podium + asymmetric offset curtain tower + front podium roof terrace
      const pTop = windowedBlock(f, u0, v0, u1, v1, 0.008, podiumFl, {
        wall: wc(P.concrete[1]), trim: wc(P.steel), roof: wc(FLAT_ROOF[0]), shop: true, office: true, lit, boarded, ...offCtx,
        ...(preservePinnedDeco ? {} : { clutter: false }),
      }, lot.tx * 71 + lot.ty);
      const ins = 0.06;
      const offV1 = Math.max(v0 + ins + 0.3, v1 - (v1 - v0) * 0.26);
      if (useGlassCrown) {
        glassCrownTower(lot, u0 + ins, v0 + ins, u1 - ins, offV1, pTop, tFl, gCrownKind, { boarded, lit, seed: lot.tx * 37 + lot.ty + 9, needle: tFl >= 13 && r(72) < 0.45 });
      } else {
        curtainTower(lot, u0 + ins, v0 + ins, u1 - ins, offV1, pTop, tFl, {
          boarded, seed: lot.tx * 37 + lot.ty + 9, needle: tFl >= 13 && r(72) < 0.45,
        });
      }
      if (!boarded && v1 - offV1 > 0.14) {
        roofGarden(f, u0 + 0.03, offV1 + 0.02, u1 - 0.03, v1 - 0.03, pTop, lot.tx + 15, { lit: boarded ? 0 : lit, boarded, legacy: preservePinnedDeco });
      }
    } else {
      const pTop = windowedBlock(f, u0, v0, u1, v1, 0.008, podiumFl, {
        wall: wc(P.concrete[1]), trim: wc(P.steel), roof: wc(FLAT_ROOF[0]), shop: true, office: true, lit, boarded, ...offCtx,
        ...(preservePinnedDeco ? {} : { clutter: false }),
      }, lot.tx * 71 + lot.ty);
      ledge = pTop;
      const ins = 0.06;
      if (useGlassCrown) {
        glassCrownTower(lot, u0 + ins, v0 + ins, u1 - ins, v1 - ins, pTop, tFl, gCrownKind, { boarded, lit, seed: lot.tx * 37 + lot.ty + 3, needle: tFl >= 13 && r(72) < 0.5 });
      } else {
        curtainTower(lot, u0 + ins, v0 + ins, u1 - ins, v1 - ins, pTop, tFl, {
          boarded, seed: lot.tx * 37 + lot.ty + 3, needle: tFl >= 13 && r(72) < 0.5, setbacks: tFl >= 8 && r(73) < 0.35,
        });
      }
    }
  } else {
    // Masonry skyscraper with 4 distinct architectural archetypes
    const { wall: w0, trim: t0 } = lotWalls(lot, mk, 63);
    const wall = wc(w0);
    const trim = wc(t0);
    const roof = wc(FLAT_ROOF[0]);
    const cRoll = r(92);
    const crownRoofCol = wc(mk === 'limestone' ? P.copper : SLATE);

    if (arch < 0.25) {
      // Archetype 1: Full-lot podium + Octagonal Chamfered Shaft + Crown
      const pFl = Math.max(2, Math.round(totalFl * 0.22));
      const y1 = windowedBlock(f, u0, v0, u1, v1, 0.008, pFl, {
        wall, trim, roof, shop: true, awning: awCol, piers: true, office: true, lit, boarded, ...offCtx,
      }, seed);
      ledge = y1;
      const ins = Math.min(0.12, (u1 - u0) * 0.12);
      const sFl = Math.max(3, totalFl - pFl);
      const cu0 = u0 + ins, cu1 = u1 - ins, cv0 = v0 + ins, cv1 = v1 - ins;
      const y2 = chamferedBlock(f, cu0, cv0, cu1, cv1, y1, sFl, (cu1 - cu0) * 0.18, {
        wall: shade(wall, 1.04), trim, roof, piers: true, office: true, lit, boarded,
      }, seed + 11);
      if (preservePinnedDeco) {
        if (!boarded) {
          if (totalFl > 9 && cu1 - cu0 > 0.22) {
            decoCrown(f, cu0 + 0.03, cv0 + 0.03, cu1 - 0.03, cv1 - 0.03, y2, wall, trim, lit, lot.tx * 11 + lot.ty);
          } else {
            roofClutter(f, cu0 + 0.02, cv0 + 0.02, cu1 - 0.02, cv1 - 0.02, y2, seed + 19, { wall, legacy: true, use: 'office' });
          }
        }
      } else if (allowNewCrown) {
        if (totalFl > 9 && cu1 - cu0 > 0.22 && r(94) < 0.4) {
          if (!boarded) decoCrown(f, cu0 + 0.03, cv0 + 0.03, cu1 - 0.03, cv1 - 0.03, y2, wall, trim, lit, lot.tx * 11 + lot.ty);
        } else if (cu1 - cu0 > 0.36 && cRoll < 0.42) {
          octRoofCrown(f, cu0, cv0, cu1, cv1, y2, (cu1 - cu0) * 0.18, roof, seed + 19, boarded ? 0 : lit);
        } else if (cRoll < 0.74) {
          const um = (cu0 + cu1) / 2, vm = (cv0 + cv1) / 2;
          const pR = Math.min(cu1 - cu0, cv1 - cv0) * 0.42;
          f.cyl(f.b.s, um, y2 + 0.002, vm, pR, 0.1, crownRoofCol, 8, 0.01);
          if (!boarded && totalFl > 12 && lit > 0) beacon(f, um, vm, y2 + 0.102, 0.045);
        } else {
          gabledMechPenthouse(f, cu0, cv0, cu1, cv1, y2, wall, trim, crownRoofCol, lit, boarded, totalFl > 12);
        }
      } else if (!boarded) {
        if (totalFl > 9 && cu1 - cu0 > 0.22) {
          decoCrown(f, cu0 + 0.03, cv0 + 0.03, cu1 - 0.03, cv1 - 0.03, y2, wall, trim, lit, lot.tx * 11 + lot.ty);
        } else {
          roofClutter(f, cu0 + 0.02, cv0 + 0.02, cu1 - 0.02, cv1 - 0.02, y2, seed + 19, { wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'office', floors: totalFl });
        }
      }
    } else if (arch < 0.5) {
      // Archetype 2: L-Shape Tower + Corner Public Plaza
      const pFl = 2;
      const l = lShapeBlock(f, u0, v0, u1, v1, 0.008, pFl, {
        wall, trim, roof, shop: true, awning: awCol, piers: true, office: true, lit, boarded, flipU: r(77) > 0.5, seed, ...offCtx,
        ...(preservePinnedDeco ? {} : { clutter: false }),
      });
      if (!boarded) {
        groundPlaza(f, l.courtRect[0], l.courtRect[1], l.courtRect[2], l.courtRect[3], 0.008, {
          col: wc(P.limestone[2]), curb: trim, fountain: area >= 2, benches: true, lamps: true, lit: lit > 0,
        });
        if (area < 2 && l.courtRect[2] - l.courtRect[0] > 0.16) {
          f.tree((l.courtRect[0] + l.courtRect[2]) / 2, (l.courtRect[1] + l.courtRect[3]) / 2, 0.44, r(78));
        }
      }
      entries = [wallOf(l.wingRect[0], l.wingRect[1], l.wingRect[2], l.wingRect[3])];
      rears = l.mainRect[1] <= v0 + 0.002 ? [wallOf(l.mainRect[0], l.mainRect[1], l.mainRect[2], l.mainRect[3], 2)] : [];
      entryRoof = { topY: l.wingTopY, depth: l.wingRect[3] - l.wingRect[1] };
      const remFl = Math.max(3, totalFl - pFl);
      const wingFl = Math.max(2, Math.round(remFl * 0.62));
      const mU0 = l.mainRect[0] + 0.04, mV0 = l.mainRect[1] + 0.04, mU1 = l.mainRect[2] - 0.04, mV1 = l.mainRect[3] - 0.04;
      const wU0 = l.wingRect[0] + 0.03, wV0 = l.wingRect[1] + 0.042, wU1 = l.wingRect[2] - 0.03, wV1 = l.wingRect[3] - 0.04;
      const useDeco = totalFl > 9 && mU1 - mU0 > 0.18 && mV1 - mV0 > 0.18 && r(25) < (allowNewCrown ? 0.35 : 0.5);
      const crownOn = allowNewCrown && !useDeco && cRoll < 0.85;
      const noParapet = crownOn && cRoll < 0.52;
      const yMain = windowedBlock(f, mU0, mV0, mU1, mV1, l.topY, remFl, {
        wall: shade(wall, 1.03), trim, roof, piers: true, office: true, lit, boarded, ...offCtx,
        ...((crownOn || (useDeco && !preservePinnedDeco)) ? { clutter: false, parapet: !noParapet } : {}),
      }, seed + 13);
      if (wU1 - wU0 > 0.14 && wV1 - wV0 > 0.14) {
        const wV0Safe = Math.max(mV1 + 0.003, wV0);
        const yWing = windowedBlock(f, wU0, wV0Safe, wU1, wV1, l.wingTopY, wingFl, {
          wall: shade(wall, 0.99), trim, roof, piers: true, office: true, lit, boarded, blind: [2], ...offCtx,
          ...(crownOn ? { clutter: false, parapet: !noParapet } : {}),
        }, seed + 23);
        if (crownOn) {
          if (cRoll < 0.52) pitchedGableCrown(f, wU0, wV0Safe, wU1, wV1, yWing, wall, trim, crownRoofCol, lit, seed + 23, boarded, true);
          else steppedPergolaCrown(f, wU0, wV0Safe, wU1, wV1, yWing, wall, trim, wc(P.woodLight), lit, boarded);
        } else if (!boarded) {
          roofClutter(f, wU0, wV0Safe, wU1, wV1, yWing, seed + 29, { green: style === 'pantheon', wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'office', floors: totalFl, legacy: preservePinnedDeco });
        }
      }
      if (useDeco && !boarded) {
        decoCrown(f, mU0, mV0, mU1, mV1, yMain, wall, trim, lit, lot.tx * 11 + lot.ty);
      } else if (crownOn) {
        if (cRoll < 0.26) mansardPenthouse(f, mU0, mV0, mU1, mV1, yMain, wall, trim, crownRoofCol, lit, seed + 31, boarded);
        else if (cRoll < 0.52) pitchedGableCrown(f, mU0, mV0, mU1, mV1, yMain, wall, trim, crownRoofCol, lit, seed + 31, boarded);
        else if (cRoll < 0.72) vaultedAtriumCrown(f, mU0, mV0, mU1, mV1, yMain, trim, P.steelDark, lit, boarded);
        else gabledMechPenthouse(f, mU0, mV0, mU1, mV1, yMain, wall, trim, crownRoofCol, lit, boarded, totalFl > 12);
      } else if (!boarded) {
        roofClutter(f, mU0, mV0, mU1, mV1, yMain, seed + 31, { tank: r(13) < 0.34, wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'office', floors: totalFl, legacy: preservePinnedDeco });
        if (totalFl > 12 && lit > 0) beacon(f, (mU0 + mU1) / 2, (mV0 + mV1) / 2, yMain, 0.08);
      }
    } else if (arch < 0.72) {
      // Archetype 3: H-Shape Complex (2x2) or U-Shape Entry Forecourt Podium (1x1)
      if (area >= 4) {
        const hFl = Math.max(4, Math.round(totalFl * 0.65));
        const h = hShapeBlock(f, u0, v0, u1, v1, 0.008, hFl, {
          wall, trim, roof, shop: true, awning: awCol, piers: true, office: true, lit, boarded, bridgeFloors: Math.max(2, Math.round(hFl * 0.45)), seed, ...offCtx,
          ...(preservePinnedDeco ? {} : { clutter: false }),
        });
        const wW = (u1 - u0) * 0.31;
        entries = [wallOf(u0, v0, u0 + wW, v1), wallOf(u1 - wW, v0, u1, v1)];
        const capFl = Math.max(2, totalFl - hFl);
        const crownOn = allowNewCrown && cRoll < 0.85;
        const noParapet = crownOn && cRoll < 0.52;
        const lCap = windowedBlock(f, u0 + 0.03, v0 + 0.04, u0 + wW - 0.03, v1 - 0.04, h.topY, capFl, {
          wall: shade(wall, 1.05), trim, roof, piers: true, office: true, lit, boarded, ...offCtx,
          ...(crownOn ? { clutter: false, parapet: !noParapet } : {}),
        }, seed + 17);
        const rCap = windowedBlock(f, u1 - wW + 0.03, v0 + 0.04, u1 - 0.03, v1 - 0.04, h.topY, Math.max(1, capFl - 1), {
          wall: shade(wall, 1.05), trim, roof, piers: true, office: true, lit, boarded, ...offCtx,
          ...(crownOn ? { clutter: false, parapet: !noParapet } : {}),
        }, seed + 23);
        if (!boarded) {
          groundPlaza(f, u0 + wW + 0.004, v1 - (v1 - v0) * 0.22 + 0.004, u1 - wW - 0.004, v1, 0.008, {
            col: wc(P.limestone[2]), curb: trim, fountain: true, lamps: true, lit: lit > 0,
          });
        }
        if (crownOn) {
          if (cRoll < 0.26) {
            mansardPenthouse(f, u0 + 0.03, v0 + 0.04, u0 + wW - 0.03, v1 - 0.04, lCap, wall, trim, crownRoofCol, lit, seed + 29, boarded);
            mansardPenthouse(f, u1 - wW + 0.03, v0 + 0.04, u1 - 0.03, v1 - 0.04, rCap, wall, trim, crownRoofCol, lit, seed + 37, boarded);
          } else if (cRoll < 0.52) {
            pitchedGableCrown(f, u0 + 0.03, v0 + 0.04, u0 + wW - 0.03, v1 - 0.04, lCap, wall, trim, crownRoofCol, lit, seed + 29, boarded);
            pitchedGableCrown(f, u1 - wW + 0.03, v0 + 0.04, u1 - 0.03, v1 - 0.04, rCap, wall, trim, crownRoofCol, lit, seed + 37, boarded);
          } else if (cRoll < 0.72) {
            vaultedAtriumCrown(f, u0 + 0.03, v0 + 0.04, u0 + wW - 0.03, v1 - 0.04, lCap, trim, P.steelDark, lit, boarded);
            vaultedAtriumCrown(f, u1 - wW + 0.03, v0 + 0.04, u1 - 0.03, v1 - 0.04, rCap, trim, P.steelDark, lit, boarded);
          } else {
            gabledMechPenthouse(f, u0 + 0.03, v0 + 0.04, u0 + wW - 0.03, v1 - 0.04, lCap, wall, trim, crownRoofCol, lit, boarded, totalFl > 12);
            steppedPergolaCrown(f, u1 - wW + 0.03, v0 + 0.04, u1 - 0.03, v1 - 0.04, rCap, wall, trim, wc(P.woodLight), lit, boarded);
          }
        } else if (!boarded) {
          roofClutter(f, u0 + 0.03, v0 + 0.04, u0 + wW - 0.03, v1 - 0.04, lCap, seed + 29, { wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'office', floors: totalFl, legacy: preservePinnedDeco });
          roofClutter(f, u1 - wW + 0.03, v0 + 0.04, u1 - 0.03, v1 - 0.04, rCap, seed + 37, { wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'office', floors: totalFl, legacy: preservePinnedDeco });
        }
      } else {
        const uRes = uShapeCourtyardBlock(f, u0, v0, u1, v1, 0.008, 2, {
          wall, trim, roof, shop: true, awning: awCol, piers: true, office: true, lit, boarded, seed, ...offCtx,
          ...(preservePinnedDeco ? {} : { clutter: false }),
        });
        if (!boarded) {
          groundPlaza(f, uRes.courtRect[0], uRes.courtRect[1], uRes.courtRect[2], uRes.courtRect[3], 0.008, {
            col: wc(P.limestone[2]), curb: trim, planters: true, lamps: true, lit: lit > 0,
          });
        }
        entries = [wallOf(u0, v0, uRes.courtRect[0], v1), wallOf(uRes.courtRect[2], v0, u1, v1)];
        entryRoof = { topY: uRes.wingTopY, depth: v1 - uRes.courtRect[1] };
        const remFl = Math.max(3, totalFl - 2);
        const ins = Math.min(0.14, (u1 - u0) * 0.14);
        const bv1 = v0 + (v1 - v0) * 0.48;
        const ru0 = u0 + ins, rv0 = v0 + 0.04, ru1 = u1 - ins, rv1 = Math.max(v0 + 0.24, bv1 - 0.02);
        const useDeco = totalFl > 9 && r(25) < (allowNewCrown ? 0.35 : 0.45);
        const crownOn = allowNewCrown && !useDeco && cRoll < 0.85;
        const noParapet = crownOn && cRoll < 0.52;
        const y2 = windowedBlock(f, ru0, rv0, ru1, rv1, uRes.topY, remFl, {
          wall: shade(wall, 1.04), trim, roof, piers: true, office: true, lit, boarded, ...offCtx,
          ...((crownOn || (useDeco && !preservePinnedDeco)) ? { clutter: false, parapet: !noParapet } : {}),
        }, seed + 19);
        if (useDeco && !boarded) {
          decoCrown(f, ru0, rv0, ru1, rv1, y2, wall, trim, lit, lot.tx * 11 + lot.ty);
        } else if (crownOn) {
          if (cRoll < 0.26) mansardPenthouse(f, ru0, rv0, ru1, rv1, y2, wall, trim, crownRoofCol, lit, seed + 41, boarded);
          else if (cRoll < 0.52) pitchedGableCrown(f, ru0, rv0, ru1, rv1, y2, wall, trim, crownRoofCol, lit, seed + 41, boarded, true);
          else if (cRoll < 0.72) vaultedAtriumCrown(f, ru0, rv0, ru1, rv1, y2, trim, P.steelDark, lit, boarded);
          else gabledMechPenthouse(f, ru0, rv0, ru1, rv1, y2, wall, trim, crownRoofCol, lit, boarded, totalFl > 12);
        } else if (!boarded) {
          roofClutter(f, ru0, rv0, ru1, rv1, y2, seed + 41, { wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'office', floors: totalFl, legacy: preservePinnedDeco });
        }
      }
    } else {
      // Archetype 4: Asymmetric Offset Tower + Podium Roof Terrace (or Classic Setback)
      const pFl = Math.max(2, Math.ceil(totalFl * 0.3));
      const y1 = windowedBlock(f, u0, v0, u1, v1, 0.008, pFl, {
        wall, trim, roof, shop: true, awning: awCol, piers: true, office: true, lit, boarded, clutter: false, baseCourse: !preservePinnedDeco,
      }, seed);
      const ins = Math.min(0.12, (u1 - u0) * 0.13);
      const offV1 = Math.max(v0 + 0.28, v1 - (v1 - v0) * 0.28);
      const t2Fl = Math.max(2, Math.ceil((totalFl - pFl) * 0.6));
      const t3Fl = Math.max(1, totalFl - pFl - t2Fl);
      const y2 = windowedBlock(f, u0 + ins, v0 + 0.04, u1 - ins, offV1, y1, t2Fl, {
        wall: shade(wall, 1.03), trim, roof, piers: true, office: true, lit, boarded, clutter: false,
      }, lot.tx * 79 + lot.ty);
      const ins2 = Math.min(0.22, (u1 - u0) * 0.22);
      const tu0 = u0 + ins2, tu1 = u1 - ins2, tv0 = v0 + 0.07, tv1 = Math.max(tv0 + 0.18, offV1 - 0.06);
      const useDeco = totalFl > 9 && tu1 - tu0 > 0.14 && tv1 - tv0 > 0.14 && r(25) < (allowNewCrown ? 0.35 : 0.45);
      const crownOn = allowNewCrown && !useDeco && cRoll < 0.85;
      const noParapet = crownOn && cRoll < 0.52;
      const y3 = windowedBlock(f, tu0, tv0, tu1, tv1, y2, t3Fl, {
        wall: shade(wall, 1.06), trim, roof, piers: true, office: true, lit, boarded, ...offCtx,
        ...((crownOn || (useDeco && !preservePinnedDeco)) ? { clutter: false, parapet: !noParapet } : {}),
      }, lot.tx * 83 + lot.ty);
      if (!boarded && v1 - offV1 > 0.14) {
        roofGarden(f, u0 + 0.03, offV1 + 0.02, u1 - 0.03, v1 - 0.03, y1, lot.tx + 7, { lit: boarded ? 0 : lit, boarded, legacy: preservePinnedDeco });
        bench(f, 0, v1 - 0.06, true, y1 + 0.012);
      }
      if (useDeco && !boarded) {
        decoCrown(f, tu0, tv0, tu1, tv1, y3, wall, trim, lit, lot.tx * 11 + lot.ty);
      } else if (crownOn) {
        if (cRoll < 0.26) mansardPenthouse(f, tu0, tv0, tu1, tv1, y3, wall, trim, crownRoofCol, lit, lot.tx * 13 + lot.ty, boarded);
        else if (cRoll < 0.52) pitchedGableCrown(f, tu0, tv0, tu1, tv1, y3, wall, trim, crownRoofCol, lit, lot.tx * 13 + lot.ty, boarded);
        else if (cRoll < 0.72) vaultedAtriumCrown(f, tu0, tv0, tu1, tv1, y3, trim, P.steelDark, lit, boarded);
        else gabledMechPenthouse(f, tu0, tv0, tu1, tv1, y3, wall, trim, crownRoofCol, lit, boarded, totalFl > 12);
      } else if (!boarded) {
        roofClutter(f, tu0, tv0, tu1, tv1, y3, lot.tx * 13 + lot.ty, { tank: r(13) < 0.34, wall, lit: boarded ? 0 : lit, boarded, era: lot.era, style, use: 'office', floors: totalFl, legacy: preservePinnedDeco });
        if (totalFl > 12 && lit > 0) beacon(f, (tu0 + tu1) / 2, (tv0 + tv1) / 2, y3, 0.08);
      }
      if (!boarded && style === 'pantheon') roofGarden(f, u0 + ins, v0 + 0.04, u1 - ins, offV1, y2, lot.tx, { lit: boarded ? 0 : lit, boarded, legacy: preservePinnedDeco });
    }
  }
  if (!preservePinnedDeco && !boarded) {
    const fv = hv - 0.031;
    emitFrontageProp(f, -hu + 0.18, fv, 0.008, r(197) < 0.5 ? 'planter' : 'rack', wc(P.limestone[2]));
    if (area >= 2) emitFrontageProp(f, hu - 0.18, fv, 0.008, r(198) < 0.5 ? 'bench' : 'planter', wc(P.limestone[2]));
  }
  if (boarded) return;
  const modern = mk === 'glass' || lot.era >= 5;
  // (the pinned art-deco look keeps its exact geometry)
  for (const w of preservePinnedDeco ? [] : rears ?? entries.filter((e) => e.nv === 1 && e.cv >= v1 - 0.002).map((e) => ({ ...e, cv: v0, nv: -1 }))) {
    loadingBay(lot, w, 0.008, { pipeTop: 0.008 + FLOOR_H * 2 - 0.012, canopy: modern ? P.steelDark : wc(shade(P.wood, 0.8)) });
  }
  // Entrance and low-roof finishing: name plate; level 2 lanterns and roof plant; level 3 banners or bollards
  const brand = wc(pick(P.awnings, r(626)));
  for (const w of entries) {
    if (w.w < 0.16) continue;
    nameBoard(lot, w, entryRoof, Math.min(0.085, w.w * 0.3), modern ? P.steelDark : wc(shade(P.wood, 0.8)), rgb('#e8c56a'));
    if (level >= 2) {
      const reach = Math.min(0.12, w.w / 2 - 0.02);
      wallLantern(lot, w, -reach, 0.09);
      wallLantern(lot, w, reach, 0.09);
    }
    if (level >= 3) {
      if (modern) {
        detail(f, () => {
          for (let i = -2; i <= 2; i++) f.box(f.b.m, w.cu + i * 0.06, 0.008, w.cv + 0.046, 0.011, 0.028, 0.011, P.steel);
        });
      } else if (!preservePinnedDeco && !(entryRoof && entryRoof.topY < 0.2)) {
        for (const side of [-1, 1]) banner(lot, w, side * (w.w / 2 - 0.05), 0.19, 0.29, brand);
      }
    }
  }
  if (ledge !== null && level >= 2 && !preservePinnedDeco) {
    for (const side of [-1, 1]) roofPlanter(lot, side * (u1 - u0) * 0.28, ledge, v1 - 0.036);
    if (modern) satDish(lot, u0 + 0.036, ledge, v0 + 0.036);
    if (level >= 3) skylight(lot, u1 - 0.036, ledge, 0);
  }
}

function buildStockExchange(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[1]), 0, 0.015);

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.06;
  const marble = wc(P.marble[0]);
  const stoneWall = wc(P.limestone[1]);
  const stoneTrim = wc(P.limestone[3]);
  const bronze = wc(BRONZE);
  const copper = wc(P.copper);

  // Rusticated stone plinth + dressed warm limestone/marble classical podium + 6-column portico
  const styTop = plinth(f, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, 0.015, 0.036, wc(P.concrete[3]), 0.006);
  const pTop = windowedBlock(f, u0, v0, u1, v1, styTop, 2, {
    wall: marble,
    trim: stoneTrim,
    roof: wc(SLATE),
    win: P.winDay,
    bayW: 0.16,
    lit,
    boarded,
    piers: true,
    office: true,
    clutter: false,
  }, lot.tx * 91 + lot.ty);
  const porticoHalfW = hu < 0.7 ? 0.21 : Math.min(0.32, (u1 - u0) * 0.38);
  portico(f, -porticoHalfW, porticoHalfW, v1 + 0.055, 0.08, 0.015, FLOOR_H * 1.55, 6, marble, true, copper);

  // Carved stone & muted bronze entablature frieze around mezzanine
  band(f, u0, v0, u1, v1, styTop + FLOOR_H * 1.02, 0.022, 0.014, stoneTrim);
  f.rbox(m, u0 - 0.016, v0 - 0.016, u1 + 0.016, v1 + 0.016, styTop + FLOOR_H * 1.07, 0.008, bronze);

  // Upper warm granite/limestone & muted bronze financial tower
  const ins = Math.min(0.18, (u1 - u0) * 0.2);
  const tTop = windowedBlock(f, u0 + ins, v0 + ins, u1 - ins, v1 - ins, pTop, 6 + lot.level * 2, {
    wall: stoneWall,
    trim: stoneTrim,
    roof: wc(SLATE),
    win: P.winDay,
    lit,
    boarded,
    piers: true,
    office: true,
    clutter: false,
  }, lot.tx * 97 + lot.ty);
  decoCrown(f, u0 + ins, v0 + ins, u1 - ins, v1 - ins, tTop, stoneWall, mix(stoneTrim, bronze, 0.35), boarded ? 0 : lit, lot.tx * 5 + lot.ty);

  // Gilt lettering on the portico frieze and rooftop lights around the tower
  const friezeY = 0.05 + FLOOR_H * 1.55;
  detail(f, () => {
    for (let i = -4; i <= 4; i++) f.face(s, i * 0.034, v1 + 0.06, 0, 1, -0.011, 0.011, friezeY + 0.01, friezeY + 0.03, P.gold, 0, 0.0016);
  });
  const front = wallOf(u0, v0, u1, v1);
  for (const su of [u0 + ins / 2, u1 - ins / 2]) skylight(lot, su, pTop, 0);
  if (!boarded) {
    if (lot.level >= 2) {
      for (const side of [-1, 1]) {
        if (porticoHalfW + 0.06 < front.w / 2) wallLantern(lot, front, side * (porticoHalfW + 0.045), styTop + 0.07);
        roofPlanter(lot, side * (front.w * 0.28), pTop, v1 - ins / 2);
      }
      // share-price ticker along the side of the hall
      const on = lit > 0;
      const ticker = wallOf(u0, v0, u1, v1, 1);
      detail(f, () => {
        const n = Math.floor((ticker.w - 0.08) / 0.034);
        for (let i = 0; i < n; i++) {
          const tt = -ticker.w / 2 + 0.05 + i * 0.034;
          f.face(on ? f.b.e : s, ticker.cu, ticker.cv, ticker.nu, ticker.nv, tt, tt + 0.024, styTop + 0.062, styTop + 0.078, lot.r(627 + (i % 3)) < 0.6 ? rgb('#7be08a') : rgb('#ffb454'), on ? 3.62 : 0, 0.0155);
        }
      });
    }
    if (lot.level >= 3) {
      for (const side of [-1, 1]) {
        if (porticoHalfW + 0.1 < front.w / 2) banner(lot, front, side * (front.w / 2 - 0.045), styTop + 0.115, styTop + 0.23, wc(P.awnings[2]));
      }
      satDish(lot, u0 + 0.05, pTop, v0 + 0.05);
      flagpole(lot, -hu + 0.055, 0.015, v1 + 0.04, wc(P.awnings[2]));
    }
  }

  // Forecourt granite plinth + multi-part bronze bull sculpture + twin lamps & planters
  if (!boarded) {
    const bu = hu - 0.11, bv = hv - 0.075;
    f.box(s, bu, 0.015, bv, 0.075, 0.026, 0.052, wc(P.concrete[3]));
    // Multi-part bronze bull (torso, shoulder hump, neck/head, twin horns)
    f.box(m, bu, 0.041, bv, 0.044, 0.024, 0.022, bronze);
    f.box(m, bu - 0.012, 0.047, bv, 0.022, 0.022, 0.024, bronze);
    f.box(m, bu - 0.028, 0.052, bv, 0.016, 0.016, 0.016, bronze);
    f.box(m, bu - 0.032, 0.066, bv - 0.009, 0.01, 0.006, 0.004, P.gold);
    f.box(m, bu - 0.032, 0.066, bv + 0.009, 0.01, 0.006, 0.004, P.gold);
    lampPost(f, -hu + 0.12, hv - 0.05, 0.015, 0.09, lit > 0);
    lampPost(f, -hu + 0.24, hv - 0.05, 0.015, 0.09, lit > 0);
    f.box(s, -hu + 0.18, 0.015, hv - 0.05, 0.048, 0.016, 0.038, stoneTrim);
    f.box(s, -hu + 0.18, 0.031, hv - 0.05, 0.038, 0.014, 0.028, P.hedge);
  }
}

export const MODULAR_BUILDERS: Record<ModularStructureType, (lot: Lot) => void> = {
  house: buildHouse,
  townhouse: buildTownhouse,
  villa: buildVilla,
  apartment: buildApartment,
  market: buildMarket,
  tavern: buildTavern,
  bank: buildBank,
  emporium: buildEmporium,
  office_tower: buildOfficeTower,
  stock_exchange: buildStockExchange,
};
