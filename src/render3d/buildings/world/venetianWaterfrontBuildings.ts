/**
 * Bespoke `venetian_waterfront` Venetian & Mediterranean Waterfront architectural style — 20 procedural 3D buildings:
 *  - Low Density (D1, 4):
 *      buildVenetianOchreCanalHouse, buildVenetianFondacoCottage, buildVenetianRialtoOsteria, buildVenetianBuranoRow
 *  - Medium Density (D2, 6):
 *      buildVenetianGothicPalazzo, buildVenetianPorticoBlock, buildVenetianLoggiaExchange,
 *      buildVenetianDogeResidence, buildVenetianSanMarcoArcade, buildVenetianCanalCourtyard
 *  - High Density / Campaniles & Adriatic Towers (D3, 10):
 *      buildVenetianCampanileBelfry, buildVenetianAdriaticTower, buildVenetianLagoonSpire,
 *      buildVenetianTerracottaBellTower, buildVenetianMarbleLighthouseTower, buildVenetianVenetoArchedTower,
 *      buildVenetianDoganaDomeTower, buildVenetianMuranoGlassTower, buildVenetianLidoColonnadeTower,
 *      buildVenetianGrandCanalCrown
 *
 * Contract invariants upheld across 1x1, 2x2, and 3x3 lots:
 *  - Zero coplanar z-fighting, zero degenerate tris, strict bounds, dark-lot zero-emissive, LOD crown retention.
 */
import type { RGB } from '../../geoKit.ts';
import { rgb, shade } from '../../geoKit.ts';
import { Frame, Lot, detail, pad } from '../kit.ts';
import {
  AMBER_LIT,
  COOL_LIT,
  WARM_LIT,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitSpireBeacon,
  lotMetrics,
  rectRing,
  regularRing,
} from './shared.ts';
import {
  Face,
  arches,
  balcony,
  block,
  bush,
  cone,
  cypress,
  door,
  faces,
  floors,
  front,
  lamp,
  panel,
  parasol,
  patch,
  planter,
  right,
  shutters,
  sillLine,
} from './dressing.ts';

// ------------------------------------------------------------------ VENETIAN WATERFRONT PALETTE

const VENICE_OCHRE = rgb('#dfa656');
const VENICE_CORAL = rgb('#d97a63');
const VENICE_TERRACOTTA = rgb('#d0704d');
const ISTRIAN_STONE = rgb('#efe8d6');
const PINK_MARBLE = rgb('#e5c4be');
const BURANO_TEAL = rgb('#57a6a1');
const BURANO_GOLD = rgb('#e8c152');
const TILE_ROOF = rgb('#b85538');
const TILE_ROOF_WARM = rgb('#c96a44');
const LAGOON_GLASS = rgb('#4e8794');
const COPPER_DOME = rgb('#609882');
const GOLD_ANGEL = rgb('#f0c85a');
const CANAL = rgb('#3f9aa6');
const CANAL_DEEP = rgb('#2f7f8f');
const GONDOLA = rgb('#1d232d');
const POLE_RED = rgb('#c8433a');
const SHUTTER_GREEN = rgb('#2f6a50');
const SHUTTER_BROWN = rgb('#6d442e');
const SHUTTER_BLUE = rgb('#2f5d86');


function safePad(f: Frame, hu: number, hv: number, col: RGB): void {
  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, col, 0, 0.01);
}

/**
 * The waterfront every Venetian lot stands on: a canal along the street edge (and round the right-hand side),
 * a stone quay lip, striped mooring poles and, on most lots, a moored gondola.
 */
function emitQuay(f: Frame, lot: Lot, seed: number, poles = 2): void {
  const { hu, hv } = lot;
  const edge = hv - 0.028;
  const inner = edge - 0.052;
  const sideIn = hu - 0.08;
  const sideOut = hu - 0.028;
  patch(f, -hu + 0.03, inner, sideOut, edge, 0.0126, CANAL);
  patch(f, sideIn, -hv + 0.03, sideOut, inner, 0.0126, CANAL_DEEP);
  detail(f, () => {
    // quay lip
    f.flat(f.b.s, -hu + 0.03, inner - 0.012, sideIn - 0.012, inner, 0.0138, TILE_ROOF_WARM);
    for (let i = 0; i < poles; i++) {
      const u = -hu * 0.62 + i * hu * 0.5 + (i > 0 ? hu * 0.34 : 0);
      cone(f, u, 0.013, inner + 0.008, 0.011, 0.085, i % 2 === 0 ? POLE_RED : SHUTTER_BLUE);
    }
    if (seed % 4 !== 0) {
      // gondola: pointed black hull with a raised ferro at the prow
      const u0 = -hu * 0.34 + (seed % 3) * hu * 0.12;
      const len = Math.min(0.2, hu * 0.36);
      const vc = (inner + edge) / 2 + 0.006;
      const y = 0.02;
      const w = 0.015;
      f.tri(f.b.s, [u0, y + 0.012, vc], [u0 + len * 0.3, y, vc + w], [u0 + len * 0.3, y, vc - w], GONDOLA);
      f.quad(f.b.s, [u0 + len * 0.3, y, vc + w], [u0 + len * 0.72, y, vc + w], [u0 + len * 0.72, y, vc - w], [u0 + len * 0.3, y, vc - w], GONDOLA);
      f.tri(f.b.s, [u0 + len * 0.72, y, vc - w], [u0 + len * 0.72, y, vc + w], [u0 + len, y + 0.022, vc], GONDOLA);
      cone(f, u0 + len * 0.52, y, vc, 0.008, 0.024, POLE_RED);
    }
  });
}

/** Flared Venetian chimney pot. */
function emitVeneChimney(f: Frame, u: number, v: number, y: number, h: number): void {
  block(f, u, y, v, 0.028, h, 0.028, ISTRIAN_STONE);
  block(f, u, y + h, v, 0.052, 0.026, 0.052, TILE_ROOF_WARM, ISTRIAN_STONE);
}

/** Arched street door, white sills and pointed Gothic window heads, plus optional shutters. */
function emitPalazzoFront(
  f: Frame,
  hw: number,
  hd: number,
  y0: number,
  totalH: number,
  bands: number,
  opts: { shutter?: RGB; archAll?: boolean; door?: boolean; base?: number; sides?: number } = {}
): void {
  const rows = floors(y0, totalH, bands);
  const walls: Face[] = faces(hw, hd).slice(0, opts.sides ?? 2);
  const top = rows[rows.length - 1];
  for (const face of walls) {
    arches(f, face, top, ISTRIAN_STONE, 0.038);
    if (opts.archAll && rows.length > 2) arches(f, face, rows[rows.length - 2], ISTRIAN_STONE, 0.028);
    // white Istrian quoin on the outer corner
    panel(f, face, face.side === 0 ? face.half - 0.022 : -face.half, face.side === 0 ? face.half : -face.half + 0.022, y0, y0 + totalH, ISTRIAN_STONE);
    for (let i = 1; i < rows.length; i += 1) sillLine(f, face, rows[i].y, ISTRIAN_STONE, 0.008);
  }
  if (opts.shutter) shutters(f, front(hw, hd), rows.slice(0, rows.length - 1), opts.shutter, rows.length > 3 ? 2 : 1);
  if (opts.door !== false) door(f, front(hw, hd), 0, opts.base ?? 0.012, 0.055, 0.078, SHUTTER_BROWN, ISTRIAN_STONE, true);
}

/** Low hipped terracotta roof with Istrian stone cornice. */
function emitTerracottaHip(f: Frame, hw: number, hd: number, y: number, h: number, roofCol: RGB = TILE_ROOF): number {
  // Pale Istrian stone cornice + true overhanging ridged terracotta hip roof
  f.box(f.b.s, 0, y, 0, hw * 2.04, 0.014, hd * 2.04, ISTRIAN_STONE, { noBottom: true });
  const bot = rectRing(-hw * 1.03, -hd * 1.03, hw * 1.03, hd * 1.03);
  const top = rectRing(-hw * 0.44, -hd * 0.04, hw * 0.44, hd * 0.04);
  emitLoft(f, f.b.s, bot, top, y + 0.014, y + 0.014 + h, roofCol, shade(roofCol, 1.08), 0, true);
  return y + 0.014 + h;
}

/** Ground-floor waterfront portico columns along +V edge. */
function emitWaterfrontPortico(f: Frame, hw: number, hd: number, h: number, col: RGB): void {
  detail(f, () => {
    const n = 4;
    for (let i = 0; i < n; i++) {
      const u = -hw * 0.72 + (i / (n - 1)) * hw * 1.44;
      f.cyl(f.b.s, u, 0.012, hd + 0.016, 0.015, h, col, 6);
    }
    f.box(f.b.s, 0, h + 0.014, hd + 0.016, hw * 1.66, 0.02, 0.04, col, { top: ISTRIAN_STONE });
    // Candy-striped Venetian mooring poles (pali da casada) flanking the portico
    const poleV = hd + 0.028;
    for (const sx of [-1, 1]) {
      const pu = sx * hw * 0.92;
      f.cyl(f.b.s, pu, 0.012, poleV, 0.010, 0.055, TILE_ROOF_WARM, 6);
      f.cyl(f.b.s, pu, 0.068, poleV, 0.010, 0.045, ISTRIAN_STONE, 6);
      f.cyl(f.b.s, pu, 0.114, poleV, 0.010, 0.040, BURANO_TEAL, 6);
    }
  });
}

/** Classic Venetian campanile belfry + pyramid spire. */
function emitCampanileTop(f: Frame, s: number, y: number, hSpire: number, on: boolean): number {
  // Open belfry loggia (4 corner piers + glowing interior lantern)
  const belfryH = 0.16;
  const p = s * 0.74;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      f.box(f.b.s, sx * p, y + 0.002, sz * p, s * 0.36, belfryH, s * 0.36, ISTRIAN_STONE, { top: ISTRIAN_STONE, noBottom: true });
    }
  }
  f.box(f.b.g, 0, y + 0.02, 0, s * 1.05, belfryH - 0.04, s * 1.05, dayGlassTint(LAGOON_GLASS, AMBER_LIT, on, 0.16), { e: on ? 0.62 : 0 });
  const yc = y + belfryH + 0.004;
  f.box(f.b.s, 0, yc, 0, s * 2.08, 0.036, s * 2.08, ISTRIAN_STONE, { top: PINK_MARBLE, noBottom: true });
  // Pyramid spire
  const bot = rectRing(-s * 0.94, -s * 0.94, s * 0.94, s * 0.94);
  const tip = rectRing(-0.016, -0.016, 0.016, 0.016);
  emitLoft(f, f.b.s, bot, tip, yc + 0.038, yc + 0.038 + hSpire, TILE_ROOF_WARM, GOLD_ANGEL, 0, true);
  emitSpireBeacon(f, 0, 0, yc + 0.038 + hSpire, 0.018, 0.07, on, GOLD_ANGEL);
  return yc + 0.038 + hSpire + 0.07;
}

/** Canal, door, arched base windows, lamps and tubbed cypresses for the tall Venetian designs. */
function emitTowerBase(f: Frame, lot: Lot, seed: number, hw: number, hd: number, baseH: number, baseBands: number, on: boolean): void {
  emitQuay(f, lot, seed, 3);
  const rows = floors(0.012, baseH, baseBands);
  for (const face of faces(hw, hd)) {
    arches(f, face, rows[0], ISTRIAN_STONE, 0.034);
    arches(f, face, rows[rows.length - 1], ISTRIAN_STONE);
    sillLine(f, face, rows[1].y, ISTRIAN_STONE);
  }
  door(f, front(hw, hd), 0, 0.012, 0.09, 0.11, SHUTTER_BROWN, ISTRIAN_STONE, true);
  if (hw > 0.5) {
    balcony(f, front(hw, hd), 0, hw * 0.7, rows[1].y - 0.012, ISTRIAN_STONE);
    emitSquare(f, lot, on);
  }
}

/** Planting and lamps on the open corners of a big Venetian lot. */
function emitSquare(f: Frame, lot: Lot, on: boolean): void {
  if (lot.hu < 0.9 || lot.hv < 0.9) return;
  const eu = lot.hu - 0.14;
  const ev = lot.hv - 0.14;
  cypress(f, -eu - 0.05, 0.01, ev, 0.2);
  cypress(f, eu, 0.01, -ev - 0.05, 0.2);
  planter(f, -eu * 0.55, 0.01, ev + 0.01, ISTRIAN_STONE);
  bush(f, eu * 0.55, 0.01, ev + 0.012, 0.028);
  lamp(f, -eu * 0.25, 0.01, ev + 0.005, on, 0.12);
  lamp(f, eu * 0.25, 0.01, ev + 0.005, on, 0.12);
}

// ------------------------------------------------------------------ D1: LOW DENSITY (4)

export function buildVenetianOchreCanalHouse(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.44, hd = m.d * 0.40;
  f.box(f.b.s, 0, 0.012, 0, hw * 2, 0.08, hd * 2, m.wc(ISTRIAN_STONE), { top: ISTRIAN_STONE, noBottom: true });
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.96, -hd * 0.96, hw * 0.96, hd * 0.96),
    0.094, 0.34 * m.heightScale, 3, m.wc(VENICE_OCHRE), LAGOON_GLASS, WARM_LIT, m.on, m.seed, ISTRIAN_STONE, false, true
  );
  emitTerracottaHip(f, hw * 0.98, hd * 0.98, yTop + 0.002, 0.11, TILE_ROOF);
  emitQuay(f, lot, m.seed, 1);
  shutters(f, front(hw * 0.96, hd * 0.96), floors(0.094, 0.34 * m.heightScale, 3), SHUTTER_GREEN, 2);
  door(f, front(hw, hd), 0, 0.012, 0.05, 0.066, SHUTTER_GREEN, ISTRIAN_STONE, true);
  emitVeneChimney(f, -hw * 0.5, -hd * 0.3, yTop + 0.05, 0.06);
}

export function buildVenetianFondacoCottage(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.44, hd = m.d * 0.41;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.32 * m.heightScale, 2, m.wc(VENICE_CORAL), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 5, ISTRIAN_STONE, false, true
  );
  emitTerracottaHip(f, hw, hd, yTop + 0.002, 0.12, TILE_ROOF_WARM);
  emitWaterfrontPortico(f, hw * 0.9, hd * 0.94, 0.12, m.wc(ISTRIAN_STONE));
  emitQuay(f, lot, m.seed + 1, 1);
  arches(f, front(hw, hd), floors(0.012, 0.32 * m.heightScale, 2)[1], ISTRIAN_STONE);
  shutters(f, right(hw, hd), floors(0.012, 0.32 * m.heightScale, 2), SHUTTER_GREEN, 2);
  emitVeneChimney(f, hw * 0.42, -hd * 0.28, yTop + 0.05, 0.065);
}

export function buildVenetianRialtoOsteria(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.45, hd = m.d * 0.42;
  // Ground floor waterfront cafe with awning
  f.box(f.b.s, 0, 0.012, 0, hw * 2, 0.13, hd * 2, m.wc(ISTRIAN_STONE), { top: PINK_MARBLE, noBottom: true });
  f.box(f.b.g, 0, 0.032, hd + 0.005, hw * 1.45, 0.075, 0.008, dayGlassTint(LAGOON_GLASS, AMBER_LIT, m.on, 0.16), { e: m.on ? 0.6 : 0 });
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.94, -hd * 0.94, hw * 0.94, hd * 0.94),
    0.144, 0.30 * m.heightScale, 2, m.wc(VENICE_TERRACOTTA), LAGOON_GLASS, AMBER_LIT, m.on, m.seed + 9, ISTRIAN_STONE, false, true
  );
  emitTerracottaHip(f, hw * 0.96, hd * 0.96, yTop + 0.002, 0.10, TILE_ROOF);
  emitQuay(f, lot, m.seed + 2, 1);
  detail(f, () => {
    const cafe = front(hw, hd + 0.008);
    for (let i = 0; i < 4; i++) {
      const a = -hw * 0.8 + i * hw * 0.4;
      f.quad(f.b.s, [a, 0.112, cafe.plane + 0.05], [a + hw * 0.4, 0.112, cafe.plane + 0.05], [a + hw * 0.4, 0.14, hd + 0.004], [a, 0.14, hd + 0.004], i % 2 === 0 ? SHUTTER_GREEN : ISTRIAN_STONE);
    }
  });
  if (!m.boarded) parasol(f, hw * 0.62, 0.012, hd + 0.045, POLE_RED, 0.034);
}

export function buildVenetianBuranoRow(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.45, hd = m.d * 0.39;
  const col = m.seed % 3 === 0 ? BURANO_TEAL : m.seed % 3 === 1 ? BURANO_GOLD : VENICE_CORAL;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.36 * m.heightScale, 3, m.wc(col), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 13, ISTRIAN_STONE, false, true
  );
  emitTerracottaHip(f, hw, hd, yTop + 0.002, 0.11, TILE_ROOF_WARM);
  emitQuay(f, lot, m.seed + 3, 1);
  const trim = m.seed % 3 === 0 ? BURANO_GOLD : m.seed % 3 === 1 ? BURANO_TEAL : SHUTTER_BLUE;
  shutters(f, front(hw, hd), floors(0.012, 0.36 * m.heightScale, 3).slice(1), trim, 2);
  // painted doors in the neighbouring houses' colours
  door(f, front(hw, hd), -hw * 0.45, 0.012, 0.045, 0.062, trim, ISTRIAN_STONE);
  door(f, front(hw, hd), hw * 0.45, 0.012, 0.045, 0.062, SHUTTER_GREEN, ISTRIAN_STONE);
  emitVeneChimney(f, hw * 0.3, -hd * 0.3, yTop + 0.045, 0.062);
}

// ------------------------------------------------------------------ D2: MEDIUM DENSITY (6)

export function buildVenetianGothicPalazzo(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.46, hd = m.d * 0.43;
  f.box(f.b.s, 0, 0.012, 0, hw * 2, 0.12, hd * 2, m.wc(ISTRIAN_STONE), { top: PINK_MARBLE, noBottom: true });
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.96, -hd * 0.96, hw * 0.96, hd * 0.96),
    0.134, 0.58 * m.heightScale, 4, m.wc(PINK_MARBLE), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 19, ISTRIAN_STONE, false, true
  );
  // Roofline battlements/crenellations
  emitTerracottaHip(f, hw * 0.92, hd * 0.92, yTop + 0.002, 0.10, TILE_ROOF);
  emitWaterfrontPortico(f, hw * 0.92, hd * 0.92, 0.12, m.wc(ISTRIAN_STONE));
  emitQuay(f, lot, m.seed + 4);
  emitPalazzoFront(f, hw * 0.96, hd * 0.96, 0.134, 0.58 * m.heightScale, 4, { archAll: true, door: false });
  const piano = floors(0.134, 0.58 * m.heightScale, 4)[1];
  balcony(f, front(hw * 0.96, hd * 0.96), 0, hw * 0.9, piano.y - 0.012, ISTRIAN_STONE);
}

export function buildVenetianPorticoBlock(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.46, hd = m.d * 0.43;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.50 * m.heightScale, 4, m.wc(VENICE_OCHRE), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 23, ISTRIAN_STONE, false, true
  );
  // Roof terrace (*altana*) + parapet on one end and lower pitched terracotta ridge to break the uniform roof plateau
  emitTerracottaHip(f, hw * 0.62, hd * 0.94, yTop + 0.002, 0.095, TILE_ROOF_WARM);
  f.rbox(f.b.s, hw * 0.64, -hd * 0.86, hw * 0.94, hd * 0.86, yTop + 0.002, 0.018, m.wc(ISTRIAN_STONE));
  emitWaterfrontPortico(f, hw * 0.9, hd * 0.92, 0.14, m.wc(ISTRIAN_STONE));
  emitQuay(f, lot, m.seed + 5);
  emitPalazzoFront(f, hw, hd, 0.012, 0.50 * m.heightScale, 4, { shutter: SHUTTER_GREEN, door: false });
  emitVeneChimney(f, -hw * 0.35, -hd * 0.3, yTop + 0.045, 0.072);
}

export function buildVenetianLoggiaExchange(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.46, hd = m.d * 0.44;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.52 * m.heightScale, 4, m.wc(ISTRIAN_STONE), LAGOON_GLASS, AMBER_LIT, m.on, m.seed + 27, PINK_MARBLE, true, true
  );
  // Byzantine-Venetian copper dome
  emitTerracottaHip(f, hw * 0.92, hd * 0.92, yTop + 0.002, 0.14);
  detail(f, () => {
    f.box(f.b.s, 0, yTop + 0.09, 0, 0.096, 0.07, 0.096, ISTRIAN_STONE);
    f.dome(f.b.s, 0, yTop + 0.16, 0, 0.062, COPPER_DOME, 8, 3, 0.9);
  });
  emitQuay(f, lot, m.seed + 6);
  emitPalazzoFront(f, hw, hd, 0.012, 0.52 * m.heightScale, 4, { door: false });
  // ground-floor loggia: white piers and pointed arches
  const arcadeRow = floors(0.012, 0.52 * m.heightScale, 4)[0];
  for (const face of faces(hw, hd)) arches(f, face, arcadeRow, ISTRIAN_STONE, 0.03);
  door(f, front(hw, hd), 0, 0.012, 0.07, 0.08, SHUTTER_BROWN, ISTRIAN_STONE, true);
}

export function buildVenetianDogeResidence(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.46, hd = m.d * 0.44;
  // White stone arcaded base + pink marble upper piano nobile
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.24 * m.heightScale, 2, m.wc(ISTRIAN_STONE), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 31, ISTRIAN_STONE, false, true
  );
  const y2 = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.98, -hd * 0.98, hw * 0.98, hd * 0.98),
    y1 + 0.002, 0.38 * m.heightScale, 3, m.wc(PINK_MARBLE), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 35, ISTRIAN_STONE, false, true
  );
  emitTerracottaHip(f, hw * 0.94, hd * 0.94, y2 + 0.002, 0.09, TILE_ROOF);
  emitQuay(f, lot, m.seed + 7);
  emitPalazzoFront(f, hw * 0.98, hd * 0.98, y1 + 0.002, 0.38 * m.heightScale, 3, { archAll: true, door: false });
  for (const face of faces(hw, hd)) arches(f, face, floors(0.012, 0.24 * m.heightScale, 2)[1], PINK_MARBLE, 0.022);
  balcony(f, front(hw * 0.98, hd * 0.98), 0, hw * 0.8, y1 + 0.004, ISTRIAN_STONE);
  door(f, front(hw, hd), 0, 0.012, 0.06, 0.074, SHUTTER_BROWN, ISTRIAN_STONE, true);
}

export function buildVenetianSanMarcoArcade(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.47, hd = m.d * 0.42;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.54 * m.heightScale, 4, m.wc(ISTRIAN_STONE), LAGOON_GLASS, AMBER_LIT, m.on, m.seed + 41, ISTRIAN_STONE, true, true
  );
  // Three low Byzantine domes along the ridge
  const r = Math.min(hw * 0.26, hd * 0.42);
  for (const s of [-0.56, 0, 0.56]) {
    f.dome(f.b.s, s * hw, yTop + 0.002, 0, r, COPPER_DOME, 8, 3, 0.85);
    cone(f, s * hw, yTop + r * 0.83, 0, 0.012, 0.055, GOLD_ANGEL);
  }
  emitQuay(f, lot, m.seed + 8);
  const rows = floors(0.012, 0.54 * m.heightScale, 4);
  for (const face of faces(hw, hd)) {
    arches(f, face, rows[0], PINK_MARBLE, 0.034);
    arches(f, face, rows[rows.length - 1], PINK_MARBLE);
    panel(f, face, -hw * 0.98 * (face.side === 0 ? 1 : hd / hw), hw * 0.98 * (face.side === 0 ? 1 : hd / hw), rows[1].y - 0.026, rows[1].y - 0.004, PINK_MARBLE);
    panel(f, face, -face.half * 0.98, face.half * 0.98, yTop - 0.02, yTop - 0.004, VENICE_TERRACOTTA);
  }
  door(f, front(hw, hd), 0, 0.012, 0.075, 0.088, SHUTTER_BROWN, PINK_MARBLE, true);
}

export function buildVenetianCanalCourtyard(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.46, hd = m.d * 0.43;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.63 * m.heightScale, 4, m.wc(VENICE_CORAL), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 47, ISTRIAN_STONE, false, true
  );
  // Real recessed central courtyard well framed by terracotta wings (distinct silhouette vs solid hip roofs)
  const rim = Math.min(hw, hd) * 0.34;
  f.rbox(f.b.s, -hw + 0.004, -hd + 0.004, hw - 0.004, -hd + rim, yTop + 0.002, 0.036, m.wc(TILE_ROOF_WARM));
  f.rbox(f.b.s, -hw + 0.004, hd - rim, hw - 0.004, hd - 0.004, yTop + 0.002, 0.036, m.wc(TILE_ROOF_WARM));
  f.rbox(f.b.s, -hw + 0.004, -hd + rim, -hw + rim, hd - rim, yTop + 0.002, 0.032, m.wc(TILE_ROOF));
  f.rbox(f.b.s, hw - rim, -hd + rim, hw - 0.004, hd - rim, yTop + 0.002, 0.032, m.wc(TILE_ROOF));
  f.flat(f.b.s, -hw + rim + 0.004, -hd + rim + 0.004, hw - rim - 0.004, hd - rim - 0.004, yTop + 0.003, m.wc(ISTRIAN_STONE));
  emitQuay(f, lot, m.seed + 9);
  emitPalazzoFront(f, hw, hd, 0.012, 0.63 * m.heightScale, 4, { door: true });
  shutters(f, front(hw, hd), floors(0.012, 0.63 * m.heightScale, 4).slice(1, 2), SHUTTER_GREEN);
  emitVeneChimney(f, -hw * 0.65, -hd * 0.65, yTop + 0.038, 0.055);
  cypress(f, -lot.hu + 0.07, 0.012, hd + 0.03, 0.12);
}

// ------------------------------------------------------------------ D3: CAMPANILES & ADRIATIC TOWERS (10)

export function buildVenetianCampanileBelfry(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.42, hd = m.d * 0.42;
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.30 * m.heightScale, 2, m.wc(ISTRIAN_STONE), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 53, ISTRIAN_STONE, true, true
  );
  const s = Math.min(hw, hd) * 0.62;
  const y2 = emitCurtainRingStack(
    f, () => rectRing(-s, -s, s, s),
    y1 + 0.002, 0.94 * m.heightScale, 7, m.wc(VENICE_TERRACOTTA), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 57, ISTRIAN_STONE, true, true
  );
  emitCampanileTop(f, s, y2, 0.36 * m.heightScale, m.on);
  emitTowerBase(f, lot, m.seed, hw, hd, 0.30 * m.heightScale, 2, m.on);
  for (const face of faces(s, s)) {
    arches(f, face, floors(y1 + 0.002, 0.94 * m.heightScale, 7)[6], ISTRIAN_STONE);
    panel(f, face, -s * 0.9, s * 0.9, y2 - 0.022, y2 - 0.002, ISTRIAN_STONE);
  }
}

export function buildVenetianAdriaticTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.45, hd = m.d * 0.44;
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.46 * m.heightScale, 4, m.wc(ISTRIAN_STONE), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 61, PINK_MARBLE, true, true
  );
  const y2 = emitCurtainRingStack(
    f, (t) => rectRing(-hw * (0.78 - t * 0.10), -hd * (0.78 - t * 0.10), hw * (0.78 - t * 0.10), hd * (0.78 - t * 0.10)),
    y1 + 0.002, 0.88 * m.heightScale, 7, m.wc(VENICE_OCHRE), LAGOON_GLASS, AMBER_LIT, m.on, m.seed + 67, ISTRIAN_STONE, true, true
  );
  emitTerracottaHip(f, hw * 0.68, hd * 0.68, y2 + 0.002, 0.16, TILE_ROOF_WARM);
  emitTowerBase(f, lot, m.seed + 1, hw, hd, 0.46 * m.heightScale, 4, m.on);
}

export function buildVenetianLagoonSpire(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const r = m.rSafe * 0.86;
  const y1 = emitCurtainRingStack(
    f, (t) => regularRing(10, r * (1 - t * 0.25), r * (1 - t * 0.25), 0),
    0.012, 1.24 * m.heightScale, 10, m.wc(ISTRIAN_STONE), LAGOON_GLASS, COOL_LIT, m.on, m.seed + 71, COPPER_DOME, true, true
  );
  emitLoft(f, f.b.s, regularRing(10, r * 0.76, r * 0.76, 0), regularRing(10, r * 0.12, r * 0.12, 0), y1 + 0.002, y1 + 0.22, TILE_ROOF_WARM, TILE_ROOF_WARM, 0, true);
  emitSpireBeacon(f, 0, 0, y1 + 0.222, 0.016, 0.09, m.on, GOLD_ANGEL);
  emitQuay(f, lot, m.seed + 2, 3);
  emitSquare(f, lot, m.on);
}

export function buildVenetianTerracottaBellTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.44, hd = m.d * 0.44;
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.50 * m.heightScale, 4, m.wc(VENICE_CORAL), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 73, ISTRIAN_STONE, false, true
  );
  const s = Math.min(hw, hd) * 0.66;
  const y2 = emitCurtainRingStack(
    f, () => rectRing(-s, -s, s, s),
    y1 + 0.002, 0.78 * m.heightScale, 6, m.wc(VENICE_TERRACOTTA), LAGOON_GLASS, AMBER_LIT, m.on, m.seed + 79, ISTRIAN_STONE, false, true
  );
  emitCampanileTop(f, s, y2, 0.30 * m.heightScale, m.on);
  emitTowerBase(f, lot, m.seed + 3, hw, hd, 0.50 * m.heightScale, 4, m.on);
}

export function buildVenetianMarbleLighthouseTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const r = m.rSafe * 0.88;
  const y1 = emitCurtainRingStack(
    f, (t) => regularRing(8, r * (1 - t * 0.32), r * (1 - t * 0.32), Math.PI / 8),
    0.012, 1.18 * m.heightScale, 9, m.wc(ISTRIAN_STONE), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 83, ISTRIAN_STONE, true, true
  );
  const rLan = r * 0.52;
  f.cyl(f.b.g, 0, y1 + 0.002, 0, rLan, 0.16, dayGlassTint(LAGOON_GLASS, GOLD_ANGEL, m.on, 0.18), 8, rLan, undefined, m.on ? 0.65 : 0);
  emitLoft(f, f.b.s, regularRing(8, rLan * 1.08, rLan * 1.08, 0), regularRing(8, rLan * 0.14, rLan * 0.14, 0), y1 + 0.164, y1 + 0.30, TILE_ROOF_WARM, TILE_ROOF_WARM, 0, true);
  emitSpireBeacon(f, 0, 0, y1 + 0.302, 0.018, 0.08, m.on, GOLD_ANGEL);
  emitQuay(f, lot, m.seed + 4, 3);
  emitSquare(f, lot, m.on);
}

export function buildVenetianVenetoArchedTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.45, hd = m.d * 0.44;
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.56 * m.heightScale, 4, m.wc(PINK_MARBLE), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 89, ISTRIAN_STONE, true, true
  );
  const y2 = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.76, -hd * 0.76, hw * 0.76, hd * 0.76),
    y1 + 0.002, 0.76 * m.heightScale, 6, m.wc(ISTRIAN_STONE), LAGOON_GLASS, AMBER_LIT, m.on, m.seed + 97, TILE_ROOF, true, true
  );
  emitTerracottaHip(f, hw * 0.76, hd * 0.76, y2 + 0.002, 0.18, TILE_ROOF);
  emitTowerBase(f, lot, m.seed + 5, hw, hd, 0.56 * m.heightScale, 4, m.on);
}

export function buildVenetianDoganaDomeTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.44, hd = m.d * 0.44;
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.74 * m.heightScale, 6, m.wc(ISTRIAN_STONE), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 101, ISTRIAN_STONE, true, true
  );
  const r = Math.min(hw, hd) * 0.68;
  const y2 = emitCurtainRingStack(
    f, () => regularRing(12, r, r, 0),
    y1 + 0.002, 0.36 * m.heightScale, 3, m.wc(PINK_MARBLE), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 103, ISTRIAN_STONE, true, true
  );
  f.dome(f.b.s, 0, y2 + 0.002, 0, r * 0.95, COPPER_DOME, 12, 5, 1.15);
  emitSpireBeacon(f, 0, 0, y2 + r * 1.1, 0.02, 0.09, m.on, GOLD_ANGEL);
  emitTowerBase(f, lot, m.seed + 6, hw, hd, 0.74 * m.heightScale, 6, m.on);
}

export function buildVenetianMuranoGlassTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const r = m.rSafe * 0.88;
  // Twisted lagoon-glass pavilion tower
  const yTop = emitCurtainRingStack(
    f, (t) => regularRing(8, r * (0.96 - t * 0.22), r * (0.96 - t * 0.22), t * 0.55),
    0.012, 1.34 * m.heightScale, 11, m.wc(BURANO_TEAL), LAGOON_GLASS, COOL_LIT, m.on, m.seed + 107, COPPER_DOME, true, false
  );
  f.dome(f.b.g, 0, yTop + 0.002, 0, r * 0.68, dayGlassTint(LAGOON_GLASS, COOL_LIT, m.on, 0.16), 8, 4, 0.9, m.on ? 0.19 : 0);
  emitQuay(f, lot, m.seed + 7, 3);
  emitSquare(f, lot, m.on);
}

export function buildVenetianLidoColonnadeTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.45, hd = m.d * 0.44;
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.40 * m.heightScale, 3, m.wc(VENICE_OCHRE), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 109, ISTRIAN_STONE, false, true
  );
  const y2 = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.80, -hd * 0.80, hw * 0.80, hd * 0.80),
    y1 + 0.002, 0.64 * m.heightScale, 5, m.wc(ISTRIAN_STONE), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 113, PINK_MARBLE, false, true
  );
  const y3 = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.56, -hd * 0.56, hw * 0.56, hd * 0.56),
    y2 + 0.002, 0.34 * m.heightScale, 3, m.wc(VENICE_CORAL), LAGOON_GLASS, AMBER_LIT, m.on, m.seed + 127, TILE_ROOF, false, true
  );
  emitTerracottaHip(f, hw * 0.58, hd * 0.58, y3 + 0.002, 0.14, TILE_ROOF_WARM);
  emitTowerBase(f, lot, m.seed + 8, hw, hd, 0.40 * m.heightScale, 3, m.on);
}

export function buildVenetianGrandCanalCrown(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.46, hd = m.d * 0.44;
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.62 * m.heightScale, 5, m.wc(PINK_MARBLE), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 131, ISTRIAN_STONE, true, true
  );
  const y2 = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.72, -hd * 0.72, hw * 0.72, hd * 0.72),
    y1 + 0.002, 0.68 * m.heightScale, 6, m.wc(ISTRIAN_STONE), LAGOON_GLASS, AMBER_LIT, m.on, m.seed + 137, ISTRIAN_STONE, true, true
  );
  emitLoft(f, f.b.s, rectRing(-hw * 0.56, -hd * 0.56, hw * 0.56, hd * 0.56), rectRing(-hw * 0.08, -hd * 0.08, hw * 0.08, hd * 0.08), y2 + 0.002, y2 + 0.26, TILE_ROOF_WARM, TILE_ROOF_WARM, 0, true);
  emitSpireBeacon(f, 0, 0, y2 + 0.262, 0.018, 0.11, m.on, GOLD_ANGEL);
  emitTowerBase(f, lot, m.seed + 9, hw, hd, 0.62 * m.heightScale, 5, m.on);
}
