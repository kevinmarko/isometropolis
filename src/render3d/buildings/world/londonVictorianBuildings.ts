/**
 * Bespoke `london_victorian` London Victorian & Georgian architectural style — 20 handcrafted procedural 3D buildings:
 *  - Low Density (D1, 4):
 *      buildLondonGeorgianTerrace, buildLondonVictorianPub, buildLondonMayfairMews, buildLondonChelseaTownhouse
 *  - Medium Density (D2, 6):
 *      buildLondonKensingtonMansion, buildLondonRedBrickArcade, buildLondonLeadenhallHall,
 *      buildLondonBelgraviaCrescent, buildLondonSohoCornerHouse, buildLondonBloomsburySquareBlock
 *  - High Density / London Skyline & Neo-Gothic Towers (D3, 10):
 *      buildLondonClockSpireTower, buildLondonNeoGothicExchange, buildLondonPortlandStoneTower,
 *      buildLondonGherkinDiagrid, buildLondonShardGlassSpire, buildLondonCheesegraterWedge,
 *      buildLondonWalkieTalkieCurve, buildLondonStPaulDomeTower, buildLondonCanaryClockTower,
 *      buildLondonVictorianIronTower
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
  RED_BEACON,
  WARM_LIT,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitSpireBeacon,
  lotMetrics,
  rectRing,
  regularRing,
} from './shared.ts';

// ------------------------------------------------------------------ LONDON VICTORIAN PALETTE

const LONDON_BRICK = rgb('#9c4a3c');
const TERRACOTTA_RED = rgb('#b5563e');
const STOCK_BRICK = rgb('#b9a07c');
const PORTLAND_STONE = rgb('#e4decb');
const CREAM_STUCCO = rgb('#ede5d2');
const SLATE_ROOF = rgb('#4e5864');
const LEAD_ROOF = rgb('#5c6672');
const COPPER_GREEN = rgb('#5b8f7b');
const PUB_GREEN = rgb('#355846');
const PUB_OXBLOOD = rgb('#6f2c33');
const ROYAL_GLASS = rgb('#53748a');
const IRON_RAIL = rgb('#3c434d');
const CHIMNEY_CLAY = rgb('#b87052');
const GOLD_DIAL = rgb('#e5c158');

function safePad(f: Frame, hu: number, hv: number, col: RGB): void {
  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, col, 0, 0.01);
}

/** Stacked pitched slate mansard with terracotta chimney pots (core so far LOD keeps the silhouette). */
function emitMansardCrown(
  f: Frame,
  hw: number,
  hd: number,
  y: number,
  h: number,
  roofCol: RGB,
  chimneys: number
): number {
  const bot = rectRing(-hw, -hd, hw, hd);
  const top = rectRing(-hw * 0.72, -hd * 0.72, hw * 0.72, hd * 0.72);
  emitLoft(f, f.b.s, bot, top, y, y + h, roofCol, shade(roofCol, 1.08), 0, true);
  const yt = y + h;
  detail(f, () => {
    const nd = hw >= 0.30 ? 3 : 2;
    const span = hw * 1.05;
    for (let i = 0; i < nd; i++) {
      const du = -span * 0.5 + (nd > 1 ? (i / (nd - 1)) * span : 0);
      const dv = hd * 0.84;
      f.box(f.b.s, du, y + h * 0.14, dv, 0.052, h * 0.62, 0.036, PORTLAND_STONE, { top: roofCol, noBottom: true });
    }
  });
  if (chimneys > 0) {
    const step = (hw * 1.1) / Math.max(1, chimneys);
    for (let i = 0; i < chimneys; i++) {
      const cx = -hw * 0.55 + (i + 0.5) * step;
      const cz = -hd * 0.35;
      f.box(f.b.s, cx, yt + 0.002, cz, 0.048, 0.065, 0.040, LONDON_BRICK, { top: PORTLAND_STONE, noBottom: true });
      f.cyl(f.b.s, cx - 0.012, yt + 0.069, cz, 0.009, 0.026, CHIMNEY_CLAY, 6, 0.008);
      f.cyl(f.b.s, cx + 0.012, yt + 0.069, cz, 0.009, 0.026, CHIMNEY_CLAY, 6, 0.008);
    }
  }
  return yt + (chimneys > 0 ? 0.093 : 0);
}

/** Steep pyramidal or octagonal slate spire with finial. */
function emitGothicSpire(f: Frame, r: number, y: number, h: number, col: RGB, on: boolean, beaconCol: RGB = GOLD_DIAL): number {
  const bot = regularRing(8, r, r, Math.PI / 8);
  const mid = regularRing(8, r * 0.42, r * 0.42, Math.PI / 8);
  const tip = regularRing(8, Math.max(0.012, r * 0.08), Math.max(0.012, r * 0.08), Math.PI / 8);
  emitLoft(f, f.b.s, bot, mid, y, y + h * 0.52, col, shade(col, 1.06), 0, false);
  emitLoft(f, f.b.s, mid, tip, y + h * 0.52, y + h, shade(col, 1.06), shade(col, 1.12), 0, true);
  emitSpireBeacon(f, 0, 0, y + h, Math.max(0.012, r * 0.09), 0.06, on, beaconCol);
  return y + h + 0.06;
}

/** Proud front bay window stack on +V face (inset in Y so zero coplanar overlap). */
function emitFrontBay(f: Frame, u: number, vFront: number, bw: number, bd: number, y0: number, h: number, wallCol: RGB, on: boolean): void {
  const zc = vFront + bd * 0.5 + 0.004;
  f.box(f.b.s, u, y0 + 0.002, zc, bw, h - 0.004, bd, wallCol, { top: PORTLAND_STONE, noBottom: true });
  const glCol = dayGlassTint(ROYAL_GLASS, WARM_LIT, on, 0.14);
  f.box(f.b.g, u, y0 + h * 0.22, zc + bd * 0.5 + 0.004, bw * 0.68, h * 0.54, 0.006, glCol, { e: on ? 0.54 : 0 });
}

// ------------------------------------------------------------------ D1: LOW DENSITY (4)

export function buildLondonGeorgianTerrace(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, STOCK_BRICK);
  const hw = m.w * 0.45, hd = m.d * 0.40;
  // Cream stucco ground plinth
  f.box(f.b.s, 0, 0.012, 0, hw * 2, 0.11, hd * 2, m.wc(CREAM_STUCCO), { top: PORTLAND_STONE, noBottom: true });
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.96, -hd * 0.96, hw * 0.96, hd * 0.96),
    0.124, 0.34 * m.heightScale, 3, m.wc(LONDON_BRICK), ROYAL_GLASS, WARM_LIT, m.on, m.seed, PORTLAND_STONE, false, true
  );
  emitMansardCrown(f, hw * 0.96, hd * 0.96, yTop + 0.002, 0.12, SLATE_ROOF, 2);
  detail(f, () => {
    emitFrontBay(f, -hw * 0.42, hd, hw * 0.36, 0.04, 0.02, 0.24, m.wc(CREAM_STUCCO), m.on);
    emitFrontBay(f, hw * 0.42, hd, hw * 0.36, 0.04, 0.02, 0.24, m.wc(CREAM_STUCCO), m.on);
  });
}

export function buildLondonVictorianPub(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, LEAD_ROOF);
  const hw = m.w * 0.46, hd = m.d * 0.42;
  // Glazed oxblood/bottle-green pub ground floor
  const pubCol = m.seed % 2 === 0 ? PUB_GREEN : PUB_OXBLOOD;
  f.box(f.b.s, 0, 0.012, 0, hw * 2, 0.14, hd * 2, m.wc(pubCol), { top: PORTLAND_STONE, noBottom: true });
  f.box(f.b.g, 0, 0.036, hd + 0.005, hw * 1.45, 0.082, 0.008, dayGlassTint(ROYAL_GLASS, AMBER_LIT, m.on, 0.16), { e: m.on ? 0.62 : 0 });
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.94, -hd * 0.94, hw * 0.94, hd * 0.94),
    0.154, 0.32 * m.heightScale, 3, m.wc(TERRACOTTA_RED), ROYAL_GLASS, AMBER_LIT, m.on, m.seed + 3, PORTLAND_STONE, false, true
  );
  // Corner turret + steep roof
  const yRoof = emitMansardCrown(f, hw * 0.94, hd * 0.94, yTop + 0.002, 0.11, SLATE_ROOF, 2);
  f.cyl(f.b.s, hw * 0.72, 0.154, hd * 0.72, Math.min(hw, hd) * 0.24, yTop - 0.154 + 0.06, m.wc(PORTLAND_STONE), 8);
  f.cyl(f.b.s, hw * 0.72, yTop + 0.062, hd * 0.72, Math.min(hw, hd) * 0.26, 0.12, COPPER_GREEN, 8, 0.01);
  if (m.on && yRoof > 0) {
    detail(f, () => {
      f.box(f.b.e, hw * 0.8, 0.125, hd + 0.012, 0.045, 0.035, 0.012, GOLD_DIAL, { e: 2.85 });
    });
  }
}

export function buildLondonMayfairMews(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, STOCK_BRICK);
  const hw = m.w * 0.45, hd = m.d * 0.38;
  // Two-storey pastel/cream mews row with carriage arches
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.30 * m.heightScale, 2, m.wc(CREAM_STUCCO), ROYAL_GLASS, WARM_LIT, m.on, m.seed + 7, PORTLAND_STONE, false, true
  );
  emitMansardCrown(f, hw, hd, yTop + 0.002, 0.10, SLATE_ROOF, 3);
  detail(f, () => {
    for (const s of [-0.45, 0.45]) {
      f.box(f.b.s, s * hw, 0.014, hd + 0.005, hw * 0.38, 0.095, 0.008, PUB_GREEN, { noBottom: true });
    }
  });
}

export function buildLondonChelseaTownhouse(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, PORTLAND_STONE);
  const hw = m.w * 0.42, hd = m.d * 0.40;
  f.box(f.b.s, 0, 0.012, 0, hw * 2, 0.09, hd * 2, m.wc(PORTLAND_STONE), { top: CREAM_STUCCO, noBottom: true });
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.94, -hd * 0.94, hw * 0.94, hd * 0.94),
    0.104, 0.40 * m.heightScale, 3, m.wc(STOCK_BRICK), ROYAL_GLASS, WARM_LIT, m.on, m.seed + 11, PORTLAND_STONE, false, true
  );
  emitMansardCrown(f, hw * 0.94, hd * 0.94, yTop + 0.002, 0.13, SLATE_ROOF, 2);
  detail(f, () => {
    emitFrontBay(f, 0, hd, hw * 0.56, 0.045, 0.11, 0.28, m.wc(PORTLAND_STONE), m.on);
  });
}

// ------------------------------------------------------------------ D2: MEDIUM DENSITY (6)

export function buildLondonKensingtonMansion(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, PORTLAND_STONE);
  const hw = m.w * 0.46, hd = m.d * 0.44;
  f.box(f.b.s, 0, 0.012, 0, hw * 2, 0.12, hd * 2, m.wc(PORTLAND_STONE), { top: CREAM_STUCCO, noBottom: true });
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.95, -hd * 0.95, hw * 0.95, hd * 0.95),
    0.134, 0.62 * m.heightScale, 5, m.wc(TERRACOTTA_RED), ROYAL_GLASS, WARM_LIT, m.on, m.seed + 17, PORTLAND_STONE, false, true
  );
  emitMansardCrown(f, hw * 0.95, hd * 0.95, yTop + 0.002, 0.15, SLATE_ROOF, 3);
  // Twin Dutch-gable pavilions on front corners
  for (const s of [-1, 1]) {
    const px = s * hw * 0.62;
    f.box(f.b.s, px, yTop + 0.004, hd * 0.62, hw * 0.42, 0.12, hd * 0.34, m.wc(PORTLAND_STONE), { top: TERRACOTTA_RED, noBottom: true });
  }
}

export function buildLondonRedBrickArcade(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, LEAD_ROOF);
  const hw = m.w * 0.47, hd = m.d * 0.44;
  // Glazed shopping gallery ground level
  f.box(f.b.s, 0, 0.012, 0, hw * 2, 0.16, hd * 2, m.wc(LONDON_BRICK), { top: PORTLAND_STONE, noBottom: true });
  f.box(f.b.g, 0, 0.032, hd + 0.005, hw * 1.6, 0.10, 0.008, dayGlassTint(ROYAL_GLASS, AMBER_LIT, m.on, 0.15), { e: m.on ? 0.58 : 0 });
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.94, -hd * 0.94, hw * 0.94, hd * 0.94),
    0.174, 0.52 * m.heightScale, 4, m.wc(LONDON_BRICK), ROYAL_GLASS, AMBER_LIT, m.on, m.seed + 23, PORTLAND_STONE, true, true
  );
  // Barrel glass roof over central arcade
  const rArc = Math.min(hw, hd) * 0.52;
  emitLoft(
    f, f.b.g,
    rectRing(-hw * 0.72, -rArc, hw * 0.72, rArc),
    rectRing(-hw * 0.68, -rArc * 0.28, hw * 0.68, rArc * 0.28),
    yTop + 0.002, yTop + 0.14, dayGlassTint(ROYAL_GLASS, WARM_LIT, m.on, 0.14), LEAD_ROOF, m.on ? 0.18 : 0, true
  );
}

export function buildLondonLeadenhallHall(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, PORTLAND_STONE);
  const hw = m.w * 0.46, hd = m.d * 0.44;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.56 * m.heightScale, 4, m.wc(CREAM_STUCCO), ROYAL_GLASS, WARM_LIT, m.on, m.seed + 29, PORTLAND_STONE, true, true
  );
  // Ornate Victorian cast-iron & glass cupola crown
  const r = Math.min(hw, hd) * 0.58;
  f.cyl(f.b.s, 0, yTop + 0.002, 0, r, 0.10, m.wc(PUB_OXBLOOD), 10);
  f.dome(f.b.g, 0, yTop + 0.104, 0, r * 0.92, dayGlassTint(ROYAL_GLASS, WARM_LIT, m.on, 0.14), 10, 4, 0.85, m.on ? 0.19 : 0);
  emitSpireBeacon(f, 0, 0, yTop + 0.104 + r * 0.78, 0.016, 0.08, m.on, GOLD_DIAL);
}

export function buildLondonBelgraviaCrescent(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, CREAM_STUCCO);
  const hw = m.w * 0.46, hd = m.d * 0.42;
  const yTop = emitCurtainRingStack(
    f, (t) => rectRing(-hw * (1 - t * 0.04), -hd * (1 - t * 0.04), hw * (1 - t * 0.04), hd * (1 - t * 0.04)),
    0.012, 0.64 * m.heightScale, 5, m.wc(CREAM_STUCCO), ROYAL_GLASS, WARM_LIT, m.on, m.seed + 31, PORTLAND_STONE, false, true
  );
  emitMansardCrown(f, hw * 0.94, hd * 0.94, yTop + 0.002, 0.14, SLATE_ROOF, 4);
  detail(f, () => {
    // Classical portico columns on front
    for (const s of [-0.36, -0.12, 0.12, 0.36]) {
      f.cyl(f.b.s, s * hw, 0.012, hd + 0.025, 0.014, 0.15, m.wc(PORTLAND_STONE), 6);
    }
    f.box(f.b.s, 0, 0.164, hd + 0.025, hw * 0.88, 0.022, 0.05, m.wc(PORTLAND_STONE), { top: CREAM_STUCCO });
  });
}

export function buildLondonSohoCornerHouse(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, LEAD_ROOF);
  const hw = m.w * 0.45, hd = m.d * 0.43;
  f.box(f.b.s, 0, 0.012, 0, hw * 2, 0.14, hd * 2, m.wc(IRON_RAIL), { top: PORTLAND_STONE, noBottom: true });
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.95, -hd * 0.95, hw * 0.95, hd * 0.95),
    0.154, 0.56 * m.heightScale, 4, m.wc(STOCK_BRICK), ROYAL_GLASS, AMBER_LIT, m.on, m.seed + 37, PORTLAND_STONE, false, true
  );
  emitMansardCrown(f, hw * 0.95, hd * 0.95, yTop + 0.002, 0.13, COPPER_GREEN, 2);
}

export function buildLondonBloomsburySquareBlock(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, PORTLAND_STONE);
  const hw = m.w * 0.46, hd = m.d * 0.44;
  const yTop = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.58 * m.heightScale, 4, m.wc(LONDON_BRICK), ROYAL_GLASS, WARM_LIT, m.on, m.seed + 41, PORTLAND_STONE, false, true
  );
  emitMansardCrown(f, hw, hd, yTop + 0.002, 0.14, SLATE_ROOF, 4);
}

// ------------------------------------------------------------------ D3: LONDON SKYLINE & NEO-GOTHIC TOWERS (10)

export function buildLondonClockSpireTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, PORTLAND_STONE);
  const hw = m.w * 0.44, hd = m.d * 0.44;
  // Palace podium
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.36 * m.heightScale, 3, m.wc(STOCK_BRICK), ROYAL_GLASS, WARM_LIT, m.on, m.seed + 43, PORTLAND_STONE, true, true
  );
  // Square Neo-Gothic clock shaft
  const s = Math.min(hw, hd) * 0.62;
  const y2 = emitCurtainRingStack(
    f, () => rectRing(-s, -s, s, s),
    y1 + 0.002, 0.88 * m.heightScale, 7, m.wc(PORTLAND_STONE), ROYAL_GLASS, AMBER_LIT, m.on, m.seed + 47, PORTLAND_STONE, true, true
  );
  // Clock belfry chamber with four glowing dials
  f.box(f.b.s, 0, y2 + 0.002, 0, s * 2.1, 0.16, s * 2.1, m.wc(PORTLAND_STONE), { top: SLATE_ROOF, noBottom: true });
  const dialC = m.on ? GOLD_DIAL : CREAM_STUCCO;
  const dialE = m.on ? 1.55 : 0;
  const dialB = m.on ? f.b.e : f.b.s;
  f.box(dialB, 0, y2 + 0.032, s * 1.05 + 0.006, s * 1.1, 0.10, 0.008, dialC, { e: dialE });
  f.box(dialB, 0, y2 + 0.032, -(s * 1.05 + 0.006), s * 1.1, 0.10, 0.008, dialC, { e: dialE });
  f.box(dialB, s * 1.05 + 0.006, y2 + 0.032, 0, 0.008, 0.10, s * 1.1, dialC, { e: dialE });
  f.box(dialB, -(s * 1.05 + 0.006), y2 + 0.032, 0, 0.008, 0.10, s * 1.1, dialC, { e: dialE });
  emitGothicSpire(f, s * 1.02, y2 + 0.164, 0.34 * m.heightScale, SLATE_ROOF, m.on, GOLD_DIAL);
}

export function buildLondonNeoGothicExchange(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, LEAD_ROOF);
  const hw = m.w * 0.46, hd = m.d * 0.44;
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.48 * m.heightScale, 4, m.wc(TERRACOTTA_RED), ROYAL_GLASS, WARM_LIT, m.on, m.seed + 53, PORTLAND_STONE, true, true
  );
  const y2 = emitCurtainRingStack(
    f, (t) => rectRing(-hw * (0.76 - t * 0.08), -hd * (0.76 - t * 0.08), hw * (0.76 - t * 0.08), hd * (0.76 - t * 0.08)),
    y1 + 0.002, 0.72 * m.heightScale, 6, m.wc(LONDON_BRICK), ROYAL_GLASS, AMBER_LIT, m.on, m.seed + 59, PORTLAND_STONE, true, true
  );
  emitGothicSpire(f, Math.min(hw, hd) * 0.58, y2 + 0.002, 0.30 * m.heightScale, COPPER_GREEN, m.on, RED_BEACON);
}

export function buildLondonPortlandStoneTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, PORTLAND_STONE);
  const hw = m.w * 0.45, hd = m.d * 0.44;
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.42 * m.heightScale, 3, m.wc(PORTLAND_STONE), ROYAL_GLASS, WARM_LIT, m.on, m.seed + 61, PORTLAND_STONE, true, true
  );
  const y2 = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.78, -hd * 0.78, hw * 0.78, hd * 0.78),
    y1 + 0.002, 0.74 * m.heightScale, 6, m.wc(CREAM_STUCCO), ROYAL_GLASS, COOL_LIT, m.on, m.seed + 67, PORTLAND_STONE, true, true
  );
  const y3 = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.52, -hd * 0.52, hw * 0.52, hd * 0.52),
    y2 + 0.002, 0.30 * m.heightScale, 3, m.wc(PORTLAND_STONE), ROYAL_GLASS, WARM_LIT, m.on, m.seed + 71, COPPER_GREEN, true, true
  );
  f.dome(f.b.s, 0, y3 + 0.002, 0, Math.min(hw, hd) * 0.46, COPPER_GREEN, 10, 4, 0.85);
  emitSpireBeacon(f, 0, 0, y3 + Math.min(hw, hd) * 0.42, 0.016, 0.08, m.on, RED_BEACON);
}

export function buildLondonGherkinDiagrid(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, LEAD_ROOF);
  const rBase = m.rSafe * 0.90;
  // Iconic bullet-profile circular glass tower
  const yTop = emitCurtainRingStack(
    f, (t) => {
      const bulge = 0.84 + Math.sin(t * Math.PI * 0.88) * 0.24 - t * t * 0.32;
      const r = Math.max(0.06, rBase * bulge);
      return regularRing(12, r, r, t * 0.35);
    },
    0.012, 1.38 * m.heightScale, 11, m.wc(IRON_RAIL), ROYAL_GLASS, COOL_LIT, m.on, m.seed + 73, LEAD_ROOF, true, false
  );
  const rCap = Math.max(0.06, rBase * 0.56);
  f.dome(f.b.g, 0, yTop + 0.002, 0, rCap, dayGlassTint(ROYAL_GLASS, COOL_LIT, m.on, 0.16), 12, 4, 0.95, m.on ? 0.19 : 0);
  emitSpireBeacon(f, 0, 0, yTop + rCap * 0.95, 0.015, 0.06, m.on, RED_BEACON);
}

export function buildLondonShardGlassSpire(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, LEAD_ROOF);
  const rBase = m.rSafe * 0.94;
  const yTop = emitCurtainRingStack(
    f, (t) => {
      const r = Math.max(0.045, rBase * (1 - t * 0.80));
      return regularRing(8, r, r, Math.PI / 8);
    },
    0.012, 1.56 * m.heightScale, 12, m.wc(PORTLAND_STONE), ROYAL_GLASS, COOL_LIT, m.on, m.seed + 79, ROYAL_GLASS, true, false
  );
  // Open glass pinnacle shards
  const rTip = Math.max(0.045, rBase * 0.20);
  emitLoft(
    f, f.b.g,
    regularRing(8, rTip, rTip, Math.PI / 8),
    regularRing(8, 0.014, 0.014, Math.PI / 8),
    yTop + 0.002, yTop + 0.26 * m.heightScale, dayGlassTint(ROYAL_GLASS, COOL_LIT, m.on, 0.15), COOL_LIT, m.on ? 0.20 : 0, true
  );
  emitSpireBeacon(f, 0, 0, yTop + 0.26 * m.heightScale, 0.014, 0.06, m.on, RED_BEACON);
}

export function buildLondonCheesegraterWedge(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, LEAD_ROOF);
  const hw = m.w * 0.44, hd = m.d * 0.42;
  // Asymmetric tapering wedge (vertical back, sloped front)
  const yTop = emitCurtainRingStack(
    f, (t) => rectRing(-hw * 0.94, -hd * 0.92, hw * 0.94, hd * (0.92 - t * 0.95)),
    0.012, 1.40 * m.heightScale, 10, m.wc(IRON_RAIL), ROYAL_GLASS, COOL_LIT, m.on, m.seed + 83, LEAD_ROOF, true, false
  );
  emitSpireBeacon(f, 0, -hd * 0.45, yTop, 0.016, 0.08, m.on, RED_BEACON);
}

export function buildLondonWalkieTalkieCurve(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, PORTLAND_STONE);
  const hw = m.w * 0.42, hd = m.d * 0.40;
  // Top-heavy flaring profile (narrower base, wider sky-garden top)
  const yTop = emitCurtainRingStack(
    f, (t) => {
      const flare = 0.78 + t * 0.24;
      return rectRing(-hw * flare, -hd * flare, hw * flare, hd * flare);
    },
    0.012, 1.32 * m.heightScale, 10, m.wc(PORTLAND_STONE), ROYAL_GLASS, WARM_LIT, m.on, m.seed + 89, COPPER_GREEN, true, false
  );
  // Sky-garden glass dome on top
  f.box(f.b.g, 0, yTop + 0.002, 0, hw * 1.7, 0.12, hd * 1.6, dayGlassTint(ROYAL_GLASS, WARM_LIT, m.on, 0.15), { e: m.on ? 0.19 : 0 });
}

export function buildLondonStPaulDomeTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, PORTLAND_STONE);
  const hw = m.w * 0.45, hd = m.d * 0.44;
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.56 * m.heightScale, 4, m.wc(PORTLAND_STONE), ROYAL_GLASS, WARM_LIT, m.on, m.seed + 97, PORTLAND_STONE, true, true
  );
  const rDrum = Math.min(hw, hd) * 0.68;
  const y2 = emitCurtainRingStack(
    f, () => regularRing(12, rDrum, rDrum, 0),
    y1 + 0.002, 0.46 * m.heightScale, 4, m.wc(CREAM_STUCCO), ROYAL_GLASS, WARM_LIT, m.on, m.seed + 101, PORTLAND_STONE, true, true
  );
  f.dome(f.b.s, 0, y2 + 0.002, 0, rDrum * 0.96, LEAD_ROOF, 12, 5, 1.05);
  emitSpireBeacon(f, 0, 0, y2 + rDrum * 1.02, 0.018, 0.12, m.on, GOLD_DIAL);
}

export function buildLondonCanaryClockTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, PORTLAND_STONE);
  const hw = m.w * 0.42, hd = m.d * 0.42;
  // One Canada Square inspired obelisk + pyramid crown
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 1.30 * m.heightScale, 10, m.wc(PORTLAND_STONE), ROYAL_GLASS, COOL_LIT, m.on, m.seed + 103, LEAD_ROOF, true, false
  );
  const bot = rectRing(-hw * 0.96, -hd * 0.96, hw * 0.96, hd * 0.96);
  const tip = rectRing(-0.02, -0.02, 0.02, 0.02);
  emitLoft(f, f.b.m, bot, tip, y1 + 0.002, y1 + 0.28 * m.heightScale, LEAD_ROOF, PORTLAND_STONE, 0, true);
  emitSpireBeacon(f, 0, 0, y1 + 0.28 * m.heightScale, 0.016, 0.08, m.on, RED_BEACON);
}

export function buildLondonVictorianIronTower(lot: Lot): void {
  const m = lotMetrics(lot);
  const f = lot.f;
  safePad(f, lot.hu, lot.hv, STOCK_BRICK);
  const hw = m.w * 0.44, hd = m.d * 0.44;
  // Gothic Revival brick-and-iron hotel tower (St Pancras inspired)
  const y1 = emitCurtainRingStack(
    f, () => rectRing(-hw, -hd, hw, hd),
    0.012, 0.62 * m.heightScale, 5, m.wc(LONDON_BRICK), ROYAL_GLASS, WARM_LIT, m.on, m.seed + 107, SLATE_ROOF, false, true
  );
  const y2 = emitCurtainRingStack(
    f, () => rectRing(-hw * 0.62, -hd * 0.62, hw * 0.62, hd * 0.62),
    y1 + 0.002, 0.56 * m.heightScale, 5, m.wc(TERRACOTTA_RED), ROYAL_GLASS, AMBER_LIT, m.on, m.seed + 109, SLATE_ROOF, false, true
  );
  emitGothicSpire(f, Math.min(hw, hd) * 0.58, y2 + 0.002, 0.34 * m.heightScale, SLATE_ROOF, m.on, GOLD_DIAL);
  // Corner turrets on podium
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      f.cyl(f.b.s, sx * hw * 0.82, y1 + 0.002, sz * hd * 0.82, Math.min(hw, hd) * 0.14, 0.16, m.wc(LONDON_BRICK), 6);
      f.cyl(f.b.s, sx * hw * 0.82, y1 + 0.164, sz * hd * 0.82, Math.min(hw, hd) * 0.16, 0.12, SLATE_ROOF, 6, 0.008);
    }
  }
}

