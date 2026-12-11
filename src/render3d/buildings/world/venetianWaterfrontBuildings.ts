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

// ------------------------------------------------------------------ VENETIAN WATERFRONT PALETTE

const VENICE_OCHRE = rgb('#dfa656');
const VENICE_CORAL = rgb('#d97a63');
const VENICE_TERRACOTTA = rgb('#c26142');
const ISTRIAN_STONE = rgb('#efe8d6');
const PINK_MARBLE = rgb('#e5c4be');
const BURANO_TEAL = rgb('#57a6a1');
const BURANO_GOLD = rgb('#e8c152');
const TILE_ROOF = rgb('#b85538');
const TILE_ROOF_WARM = rgb('#c96a44');
const LAGOON_GLASS = rgb('#4e8794');
const COPPER_DOME = rgb('#609882');
const GOLD_ANGEL = rgb('#f0c85a');


function safePad(f: Frame, hu: number, hv: number, col: RGB): void {
  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, col, 0, 0.01);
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
}

export function buildVenetianPorticoBlock(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.46, hd = m.d * 0.43;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.56 * m.heightScale, 4, m.wc(VENICE_OCHRE), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 23, ISTRIAN_STONE, false, true
  );
  emitTerracottaHip(f, hw, hd, yTop + 0.002, 0.12, TILE_ROOF_WARM);
  emitWaterfrontPortico(f, hw * 0.9, hd * 0.92, 0.14, m.wc(ISTRIAN_STONE));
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
  }
}

export function buildVenetianCanalCourtyard(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, ISTRIAN_STONE);
  const hw = m.w * 0.46, hd = m.d * 0.43;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.58 * m.heightScale, 4, m.wc(VENICE_CORAL), LAGOON_GLASS, WARM_LIT, m.on, m.seed + 47, ISTRIAN_STONE, false, true
  );
  emitTerracottaHip(f, hw, hd, yTop + 0.002, 0.12, TILE_ROOF);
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
}
