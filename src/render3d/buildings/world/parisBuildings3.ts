/**
 * Paris architectural style expansion III — 20 handcrafted, watertight 3D procedural buildings
 * spanning all 3 densities (Low D1, Medium D2, High D3 / Age 3 Real-World Parisian Skyscrapers):
 *
 *  - Low Density (D1, 4):
 *      1. buildParisSaintGermainCafe   — Saint-Germain-des-Prés Corner Café
 *      2. buildParisBellevilleRowhouse — Belleville Ochre Courtyard House
 *      3. buildParisIleSaintLouisHouse — Île Saint-Louis Limestone Townhouse
 *      4. buildParisMontparnasseStudio — Montparnasse Glass-Roof Sculptor Studio
 *
 *  - Medium Density (D2, 6):
 *      5. buildParisPlaceVosgesPavilion — Place des Vosges Brick-and-Stone Arcade
 *      6. buildParisBastilleLoft        — Faubourg Saint-Antoine Courtyard Loft
 *      7. buildParisTrocaderoBlock      — Trocadéro Curved Limestone Immeuble
 *      8. buildParisBeaubourgLoft       — Marais Exposed-Steel Gallery Block
 *      9. buildParisAuteuilVilla        — Auteuil Modernist White-Stucco Villa Block
 *     10. buildParisGrandsMoulins       — Paris Rive Gauche Stone Mill Loft
 *
 *  - High Density / Age 3 Skyscrapers (D3, 10):
 *     11. buildParisTourAlto       — Tour Alto (inverted-taper flaring glass tower with scale bands)
 *     12. buildParisTourLandscape  — Tour Landscape (3 staggered white-framed slabs + sky-terraces)
 *     13. buildParisTourAurore     — Tour Aurore (champagne-gold & glass + curved rooftop belvedere)
 *     14. buildParisTourCB21       — Tour CB21 (cruciform 4-wing cross-plan reflective blue-silver tower)
 *     15. buildParisTourAriane     — Tour Ariane (bright silver-white precast geometric waffle-grid tower)
 *     16. buildParisTourAdria      — Tour Adria (paired charcoal-granite & silver-glass monolith + mast)
 *     17. buildParisTourEgee       — Tour Égée (twin curved elliptical glass cylinders + taller central fin)
 *     18. buildParisTourSequana    — Tour Sequana (sweeping faceted silver-blue glass sail-profile tower)
 *     19. buildParisTourManhattan  — Tour Manhattan (S-curved reflective blue-silver mirrored glass tower)
 *     20. buildParisTourLink       — The Link (twin asymmetrical towers + multi-level planted sky-bridges)
 */
import { RGB, rgb, shade } from '../../geoKit.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  arcadeFront,
  balconyRow,
  bayStack,
  chimneyStack,
  cornice,
  detail,
  lampPost,
  pad,
  pitchedRoof,
  stripedAwning,
  windowedBlock,
} from '../kit.ts';
import {
  AMBER_LIT,
  COOL_LIT,
  IRON_DARK,
  Pt2,
  RED_BEACON,
  WARM_LIT,
  clampFloorCount,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitSpireBeacon,
  emitStrut,
  lotMetrics,
  rectRing,
  regularRing,
} from './shared.ts';
import { parisMansard as mansard, plazaCorners, parisKerb } from './dressing.ts';

// ---------------------------------------------------------------------------
// Parisian Material Palette (all dark tones lifted > 22% luminance)
// ---------------------------------------------------------------------------
const PARIS_CREAM = rgb('#e8dfcd');
const PARIS_LIMESTONE = rgb('#e1d5be');
const PARIS_ASHLAR = rgb('#dfd3bc');
const PARIS_OCHRE = rgb('#e2bc82');
const PARIS_ZINC = rgb('#6d8196');
const PARIS_SLATE = rgb('#63768d');
const PARIS_EMERALD = rgb('#1b5b41');
const PARIS_BRASS = rgb('#d6b152');
const PARIS_SHUTTER = rgb('#3f554d');
const PARIS_TERRACOTTA = rgb('#b96142');
const PARIS_BRICK_RED = rgb('#a7483b');
const PARIS_BRICK_ROSE = rgb('#b66651');
const PARIS_WHITE_MOD = rgb('#f0eee8');
const PARIS_COBALT = rgb('#2e65b2');
const PARIS_STEEL_WHITE = rgb('#e4e6e8');
const PARIS_ALUMINUM = rgb('#d7d4cc');
const PARIS_SKY_GREEN = rgb('#48784e');
const PARIS_CHARCOAL_GRANITE = rgb('#525a66');
const PARIS_PORTE_BLUE = rgb('#354f5e');
const PARIS_COBBLE = rgb('#b8b0a2');

const ALTO_GLASS = rgb('#6693b5');
const ALTO_SILVER = rgb('#ddd9d0');
const LANDSCAPE_WHITE = rgb('#e4e8ed');
const LANDSCAPE_GLASS = rgb('#5d89ac');
const AURORE_GOLD = rgb('#d7c194');
const AURORE_GLASS = rgb('#7aa4c0');
const CB21_GLASS = rgb('#5c88ac');
const CB21_SILVER = rgb('#d8d6cf');
const ARIANE_WHITE = rgb('#e4e0d8');
const ARIANE_GLASS = rgb('#547b99');
const ADRIA_GLASS = rgb('#7ca3bd');
const EGEE_GLASS = rgb('#578ba8');
const EGEE_SILVER = rgb('#dedbd2');
const SEQUANA_GLASS = rgb('#6c9ab8');
const SEQUANA_SILVER = rgb('#dad8d0');
const MANHATTAN_GLASS = rgb('#689bc0');
const MANHATTAN_SILVER = rgb('#dedcd5');
const LINK_GLASS = rgb('#6996b6');
const LINK_SILVER = rgb('#e0ddd4');

/** Safe lot-pad keeping every vertex strictly inside [-hu+0.025, hu-0.025] x [-hv+0.025, hv-0.025]. */
function safePad(lot: Lot, col: RGB): void {
  const { f, hu, hv } = lot;
  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, col, 0, 0.01);
}

/** Non-overlapping rectangular parapet frame (zero coplanar corner overlaps). */
function emitParapetFrame(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  h: number,
  thick: number,
  col: RGB
): void {
  const s = f.b.s;
  const th = Math.min(thick, (u1 - u0) * 0.2, (v1 - v0) * 0.2);
  if (th < 0.004) return;
  f.rbox(s, u0, v1 - th, u1, v1, y, h, col);
  f.rbox(s, u0, v0, u1, v0 + th, y, h, col);
  f.rbox(s, u0, v0 + th + 0.001, u0 + th, v1 - th - 0.001, y, h, shade(col, 0.96));
  f.rbox(s, u1 - th, v0 + th + 0.001, u1, v1 - th - 0.001, y, h, shade(col, 0.96));
}

/** Bright-framed sky terrace / green roof separating cleanly from terrain grass with landscaped shrub detail. */
function emitFramedGreenTerrace(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  frameCol: RGB,
  greenCol: RGB,
  parapetH = 0.022
): void {
  const th = Math.max(0.018, Math.min(0.032, Math.min(u1 - u0, v1 - v0) * 0.12));
  emitParapetFrame(f, u0, v0, u1, v1, y, parapetH, th, frameCol);
  const iu0 = u0 + th + 0.003;
  const iu1 = u1 - th - 0.003;
  const iv0 = v0 + th + 0.003;
  const iv1 = v1 - th - 0.003;
  if (iu1 > iu0 + 0.02 && iv1 > iv0 + 0.02) {
    const deckH = Math.max(0.008, parapetH * 0.45);
    const deckY = y + 0.002;
    f.rbox(f.b.s, iu0, iv0, iu1, iv1, deckY, deckH, greenCol);
    detail(f, () => {
      const spanU = iu1 - iu0;
      const spanV = iv1 - iv0;
      const minSpan = Math.min(spanU, spanV);
      // Keep dome radius >= 0.022 so every triangle area satisfies a2 > 1e-8 comfortably
      const baseR = Math.min(0.032, minSpan * 0.30);
      if (baseR < 0.022) return;
      const mY = deckY + deckH + 0.001;
      const cu = (iu0 + iu1) * 0.5;
      const cv = (iv0 + iv1) * 0.5;
      const darkBot = shade(greenCol, 0.78);
      const midBot = shade(greenCol, 0.90);
      const lightBot = shade(greenCol, 1.08);
      if (spanU >= spanV) {
        const offU = Math.min(spanU * 0.25, spanU * 0.5 - baseR - 0.005);
        const offV = Math.max(0, Math.min(spanV * 0.12, spanV * 0.5 - baseR - 0.005));
        if (offU > baseR * 1.08) {
          f.dome(f.b.s, cu - offU, mY, cv - offV, baseR, darkBot, 6, 2, 0.62);
          f.dome(f.b.s, cu + offU, mY, cv + offV, Math.max(0.022, baseR * 0.92), midBot, 6, 2, 0.58);
          if (spanU > baseR * 6.4) {
            f.dome(f.b.s, cu, mY, cv + offV * 0.4, Math.max(0.022, baseR * 0.84), lightBot, 6, 2, 0.55);
          }
        } else {
          f.dome(f.b.s, cu, mY, cv, baseR, darkBot, 6, 2, 0.62);
        }
      } else {
        const offV = Math.min(spanV * 0.25, spanV * 0.5 - baseR - 0.005);
        const offU = Math.max(0, Math.min(spanU * 0.12, spanU * 0.5 - baseR - 0.005));
        if (offV > baseR * 1.08) {
          f.dome(f.b.s, cu - offU, mY, cv - offV, baseR, darkBot, 6, 2, 0.62);
          f.dome(f.b.s, cu + offU, mY, cv + offV, Math.max(0.022, baseR * 0.92), midBot, 6, 2, 0.58);
          if (spanV > baseR * 6.4) {
            f.dome(f.b.s, cu + offU * 0.4, mY, cv, Math.max(0.022, baseR * 0.84), lightBot, 6, 2, 0.55);
          }
        } else {
          f.dome(f.b.s, cu, mY, cv, baseR, darkBot, 6, 2, 0.62);
        }
      }
    });
  }
}

/** Add near-detail wooden shutters flanking bays on front/back wall (strictly proud at +0.006). */
function emitWallShutters(
  f: Frame,
  u0: number,
  u1: number,
  vEdge: number,
  dir: 1 | -1,
  y0: number,
  y1: number,
  bays: number,
  col: RGB
): void {
  detail(f, () => {
    const span = u1 - u0 - 0.03;
    if (span <= 0.08) return;
    const step = span / bays;
    const shW = Math.min(0.018, step * 0.14);
    const shH = Math.max(0.02, y1 - y0);
    for (let i = 0; i < bays; i++) {
      const cu = u0 + 0.015 + (i + 0.5) * step;
      const off = step * 0.34;
      f.box(f.b.s, cu - off, y0, vEdge + dir * 0.007, shW, shH, 0.006, col);
      f.box(f.b.s, cu + off, y0, vEdge + dir * 0.007, shW, shH, 0.006, col);
    }
  });
}

// ============================================================================
// D1 — LOW DENSITY (4 BUILDERS)
// ============================================================================

/**
 * 1. Saint-Germain-des-Prés Corner Café
 * Cream limestone townhouse with iconic emerald-green wooden café storefront & striped corner awnings,
 * brass fascia trim, wrought-iron balconettes, zinc mansard attic & terracotta chimney flues.
 */
export function buildParisSaintGermainCafe(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const cream = wc(PARIS_CREAM);
  const trim = wc(shade(PARIS_CREAM, 1.07));
  const emerald = wc(PARIS_EMERALD);
  const brass = wc(PARIS_BRASS);
  const zinc = wc(PARIS_ZINC);
  const brick = wc(PARIS_TERRACOTTA);

  safePad(lot, wc(P.concrete[2]));

  // Pull +v and +u facades inward slightly so corner café awnings & lanterns stay strictly within lot bounds
  const bu0 = u0 + 0.01;
  const bu1 = u1 - 0.044;
  const bv0 = v0 + 0.01;
  const bv1 = v1 - 0.044;
  const gH = FLOOR_H * 1.02;

  // Ground-floor limestone carcass with emerald-green café timber shopfront paneling
  f.rbox(s, bu0, bv0, bu1, bv1, 0.012, gH, cream);
  const shopGlass = dayGlassTint(P.winDay, WARM_LIT, on, 0.14);
  const shopE = on ? 0.160 : 0;

  // Front (+v) & corner (+u) emerald café timber surrounds + recessed shop glazing
  f.rbox(s, bu0 + 0.012, bv1 + 0.002, bu1 - 0.012, bv1 + 0.012, 0.012, gH - 0.008, emerald);
  f.rbox(s, bu1 + 0.002, bv0 + 0.012, bu1 + 0.012, bv1 - 0.012, 0.012, gH - 0.008, shade(emerald, 0.94));

  const frontBays = Math.max(2, Math.round((bu1 - bu0) / 0.16));
  const fSpan = bu1 - bu0 - 0.044;
  for (let i = 0; i < frontBays; i++) {
    const cu = bu0 + 0.022 + ((i + 0.5) / frontBays) * fSpan;
    const gw = (fSpan / frontBays) * 0.72;
    f.box(f.b.g, cu, 0.026, bv1 + 0.015, gw, gH * 0.62, 0.005, shopGlass, { e: shopE });
  }
  const sideBays = Math.max(2, Math.round((bv1 - bv0) / 0.16));
  const sSpan = bv1 - bv0 - 0.044;
  for (let i = 0; i < sideBays; i++) {
    const cv = bv0 + 0.022 + ((i + 0.5) / sideBays) * sSpan;
    const gw = (sSpan / sideBays) * 0.72;
    f.box(f.b.g, bu1 + 0.015, 0.026, cv, 0.005, gH * 0.62, gw, shopGlass, { e: shopE });
  }

  // Brass cornice sign strip + emerald/cream striped awnings on corner fronts
  f.rbox(met, bu0 + 0.006, bv1 + 0.010, bu1 + 0.014, bv1 + 0.018, 0.012 + gH - 0.018, 0.014, brass);
  f.rbox(met, bu1 + 0.010, bv0 + 0.006, bu1 + 0.018, bv1 + 0.010, 0.012 + gH - 0.018, 0.014, shade(brass, 0.94));
  if (!boarded) {
    stripedAwning(f, 0, bu0 + 0.014, bu1 - 0.014, bv1 + 0.012, 0.012 + gH - 0.020, 0.036, emerald, cream, 0.020);
    stripedAwning(f, 1, bv0 + 0.014, bv1 - 0.014, bu1 + 0.012, 0.012 + gH - 0.020, 0.036, emerald, cream, 0.020);
  }

  // Warm corner globe café lantern (strictly dark when !on)
  f.cyl(met, bu1 + 0.024, 0.012, bv1 + 0.024, 0.005, gH * 0.78, IRON_DARK, 6);
  if (on) {
    f.cyl(f.b.e, bu1 + 0.024, 0.012 + gH * 0.78 + 0.002, bv1 + 0.024, 0.011, 0.018, WARM_LIT, 6, 0.009, WARM_LIT, 1.25);
  } else {
    f.cyl(f.b.g, bu1 + 0.024, 0.012 + gH * 0.78 + 0.002, bv1 + 0.024, 0.011, 0.018, P.winDay, 6, 0.009);
  }

  // Upper limestone residential story + wrought-iron balcony rail
  const yUpper = 0.012 + gH + 0.004;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    yUpper,
    1,
    { wall: cream, trim, roof: zinc, lit: boarded ? 0 : lit, boarded, floorH: FLOOR_H * 0.92, parapet: false, clutter: false, entrance: false },
    seed + 13
  );
  balconyRow(f, bu0 + 0.016, bu1 - 0.016, bv1, yUpper + 0.006, 0.024, trim, IRON_DARK, true, 0);
  balconyRow(f, bv0 + 0.016, bv1 - 0.016, bu1, yUpper + 0.006, 0.024, trim, IRON_DARK, true, 1);
  const yCorn = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.003, trim, 0.014, 0.014);

  // Zinc mansard attic + twin Parisian brick chimney stacks
  const manH = Math.max(0.068, Math.min(0.095, (bu1 - bu0) * 0.14));
  const yRoof = mansard(f, bu0 + 0.002, bv0 + 0.002, bu1 - 0.002, bv1 - 0.002, yCorn + 0.002, manH, zinc, boarded ? 0 : lit, seed + 29);
  const chOff = Math.max(0.08, (bu1 - bu0) * 0.24);
  chimneyStack(f, (bu0 + bu1) * 0.5 - chOff, (bv0 + bv1) * 0.5 - 0.02, yRoof + 0.002, 0.038, brick);
  chimneyStack(f, (bu0 + bu1) * 0.5 + chOff, (bv0 + bv1) * 0.5 + 0.02, yRoof + 0.002, 0.036, brick);
}

/**
 * 2. Belleville Ochre Courtyard House
 * Warm ochre-plaster Parisian village townhouse set behind a low stone garden wall,
 * with dark sage shutters, limestone corner quoins, steep slate gable roof with dormers & brick chimney.
 */
export function buildParisBellevilleRowhouse(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const ochre = wc(PARIS_OCHRE);
  const stone = wc(PARIS_LIMESTONE);
  const shutter = wc(PARIS_SHUTTER);
  const slate = wc(PARIS_SLATE);
  const brick = wc(PARIS_TERRACOTTA);

  safePad(lot, wc(PARIS_COBBLE));

  // Small front entry garden wall + iron gate framing a Belleville courtyard
  const frontSetback = Math.min(0.14, d * 0.18);
  const bv0 = v0 + 0.014;
  const bv1 = v1 - frontSetback;
  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;

  const gateHalf = Math.min(0.08, (bu1 - bu0) * 0.18);
  f.rbox(s, bu0, v1 - 0.024, -gateHalf, v1 - 0.008, 0.012, 0.055, stone);
  f.rbox(s, gateHalf, v1 - 0.024, bu1, v1 - 0.008, 0.012, 0.055, stone);
  f.box(s, -gateHalf - 0.008, 0.012, v1 - 0.016, 0.020, 0.070, 0.020, shade(stone, 1.05));
  f.box(s, gateHalf + 0.008, 0.012, v1 - 0.016, 0.020, 0.070, 0.020, shade(stone, 1.05));
  detail(f, () => {
    f.box(f.b.m, 0, 0.014, v1 - 0.016, gateHalf * 1.9, 0.050, 0.006, IRON_DARK);
  });

  // 2-story warm ochre house
  const floors = clampFloorCount(lot, 2, 2);
  const fh = FLOOR_H * 0.90;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    floors,
    { wall: ochre, trim: stone, roof: slate, lit: boarded ? 0 : lit, boarded, floorH: fh, parapet: false, clutter: false },
    seed + 7
  );

  // Limestone corner quoins (strictly proud of wall corners by 0.006)
  detail(f, () => {
    const qH = (yTop - 0.02) / 5;
    for (let k = 0; k < 5; k++) {
      const qy = 0.016 + k * qH;
      const qw = k % 2 === 0 ? 0.026 : 0.018;
      for (const cu of [bu0 - 0.002, bu1 + 0.002]) {
        for (const cv of [bv0 - 0.002, bv1 + 0.002]) {
          f.box(s, cu, qy, cv, qw, qH * 0.72, qw, stone);
        }
      }
    }
  });

  // Dark painted shutters on upper story front & back
  const bays = Math.max(2, Math.round((bu1 - bu0) / 0.16));
  const yUp0 = 0.012 + FLOOR_H + 0.022;
  const yUp1 = yUp0 + FLOOR_H * 0.62;
  emitWallShutters(f, bu0, bu1, bv1, 1, yUp0, yUp1, bays, shutter);
  emitWallShutters(f, bu0, bu1, bv0, -1, yUp0, yUp1, bays, shutter);

  const yCorn = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.003, stone, 0.014, 0.014);

  // Steep blue-slate gable roof + twin dormer windows + brick chimney
  const roofH = Math.max(0.095, Math.min(0.145, Math.min(w, d) * 0.16));
  const roofTop = pitchedRoof(f, bu0, bv0, bu1, bv1, yCorn + 0.002, roofH, slate, {
    kind: 'gable',
    overhang: 0.014,
    lit: boarded ? 0 : lit,
    seed: seed + 41,
    trim: stone,
  });

  // Front slate dormers with residential-band glowing glass panes
  const dormCount = bu1 - bu0 > 0.55 ? 2 : 1;
  const dGlass = dayGlassTint(P.winDay, WARM_LIT, on, 0.14);
  for (let i = 0; i < dormCount; i++) {
    const du = bu0 + ((i + 0.5) / dormCount) * (bu1 - bu0);
    const dv = bv1 - (bv1 - bv0) * 0.16;
    const dy = yTop + 0.024;
    const dh = roofH * 0.52;
    f.box(s, du, dy, dv, 0.056, dh, 0.052, ochre, { top: slate });
    f.box(f.b.g, du, dy + dh * 0.18, dv + 0.029, 0.030, dh * 0.58, 0.005, dGlass, { e: on ? 0.62 : 0 });
  }

  chimneyStack(f, bu0 + (bu1 - bu0) * 0.24, (bv0 + bv1) * 0.5, roofTop - 0.035, 0.052, brick);
  parisKerb(lot);
}

/**
 * 3. Île Saint-Louis Limestone Townhouse
 * 17th-century tall narrow ashlar limestone townhouse with carriage porte-cochère,
 * wrought-iron balconettes, steep zinc mansard & signature cluster of terracotta flue pots.
 */
export function buildParisIleSaintLouisHouse(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const ashlar = wc(PARIS_ASHLAR);
  const trim = wc(shade(PARIS_CREAM, 1.06));
  const doorBlue = wc(PARIS_PORTE_BLUE);
  const zinc = wc(PARIS_ZINC);
  const flue = wc(PARIS_TERRACOTTA);

  safePad(lot, wc(P.concrete[2]));

  // Narrow aristocratic 17th-century footprint
  const sideInset = Math.max(0.02, (u1 - u0) * 0.08);
  const bu0 = u0 + sideInset;
  const bu1 = u1 - sideInset;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.028;

  const fh = FLOOR_H * 0.78;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    3,
    { wall: ashlar, trim, roof: zinc, lit: boarded ? 0 : lit, boarded, floorH: fh, parapet: false, clutter: false, entrance: false },
    seed + 23
  );

  // Tall 17th-c arched-feel porte-cochère carriage portal + limestone keystone + transom light
  const portW = Math.min(0.16, (bu1 - bu0) * 0.30);
  const portH = fh * 0.92;
  f.box(s, 0, 0.012, bv1 + 0.007, portW + 0.030, portH + 0.014, 0.010, trim);
  f.box(s, 0, 0.012, bv1 + 0.014, portW, portH * 0.80, 0.006, doorBlue);
  f.box(f.b.g, 0, 0.012 + portH * 0.82, bv1 + 0.016, portW * 0.72, portH * 0.14, 0.005, dayGlassTint(P.winDay, WARM_LIT, on, 0.15), {
    e: on ? 0.64 : 0,
  });

  // Iron balconettes on 2nd and 3rd floors
  balconyRow(f, bu0 + 0.016, bu1 - 0.016, bv1, 0.012 + fh + 0.006, 0.020, trim, IRON_DARK, true, 0);
  balconyRow(f, bu0 + 0.016, bu1 - 0.016, bv1, 0.012 + fh * 2 + 0.006, 0.020, trim, IRON_DARK, true, 0);

  // Grand moulded limestone cornice + steep zinc mansard
  const yCorn = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.003, trim, 0.016, 0.014);
  const manH = Math.max(0.068, Math.min(0.092, (bu1 - bu0) * 0.15));
  const yRoof = mansard(f, bu0 + 0.002, bv0 + 0.002, bu1 - 0.002, bv1 - 0.002, yCorn + 0.002, manH, zinc, boarded ? 0 : lit, seed + 51);

  // Masonry chimney stack topped with a cluster of cylindrical Parisian terracotta chimney pots!
  const chU = bu0 + (bu1 - bu0) * 0.25;
  const chV = (bv0 + bv1) * 0.5;
  f.box(s, chU, yRoof + 0.002, chV, 0.068, 0.032, 0.038, ashlar);
  f.box(s, -chU, yRoof + 0.002, chV, 0.068, 0.032, 0.038, ashlar);
  for (const cu of [chU, -chU]) {
    for (const off of [-0.018, 0, 0.018]) {
      f.cyl(s, cu + off, yRoof + 0.036, chV, 0.006, 0.022, flue, 6, 0.005);
    }
  }
}

/**
 * 4. Montparnasse Glass-Roof Sculptor Studio
 * Left Bank brick-and-limestone artist atelier with tall gridded studio glazing
 * and an iconic north-facing sloped studio skylight roof!
 */
export function buildParisMontparnasseStudio(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const brick = wc(PARIS_BRICK_ROSE);
  const stone = wc(PARIS_LIMESTONE);
  const zinc = wc(PARIS_ZINC);
  const iron = wc(IRON_DARK);
  const studioGlass = dayGlassTint(rgb('#5d86a4'), WARM_LIT, on, 0.14);
  const studioE = on ? 0.58 : 0;

  safePad(lot, wc(PARIS_COBBLE));

  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.022;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Brick & limestone studio base (double-height studio core)
  const baseH = FLOOR_H * 2.1;
  f.rbox(s, bu0, bv0, bu1, bv1, 0.012, baseH, brick);
  // Limestone rusticated plinth & corner pilasters
  f.rbox(s, bu0 - 0.005, bv0 - 0.005, bu1 + 0.005, bv1 + 0.005, 0.012, 0.036, stone);
  for (const pu of [bu0 + 0.016, bu1 - 0.016]) {
    for (const pv of [bv0 + 0.016, bv1 - 0.016]) {
      f.box(s, pu, 0.050, pv, 0.044, baseH - 0.042, 0.044, stone);
    }
  }

  // Tall double-height multi-pane artist studio window on front (+v) + side atelier windows
  const winW = bw * 0.72;
  const winH = baseH * 0.68;
  const winY = 0.058;
  f.box(f.b.g, 0, winY, bv1 + 0.005, winW, winH, 0.005, studioGlass, { e: studioE });
  // Crisp iron mullion grid over studio window (strictly proud at +0.010)
  detail(f, () => {
    const cols = Math.max(3, Math.round(winW / 0.11));
    for (let i = 0; i <= cols; i++) {
      const mu = -winW * 0.5 + (i / cols) * winW;
      f.box(met, mu, winY, bv1 + 0.010, 0.007, winH, 0.005, iron);
    }
    for (let r = 0; r <= 3; r++) {
      const my = winY + (r / 3) * winH;
      f.box(met, 0, my - 0.003, bv1 + 0.014, winW + 0.008, 0.006, 0.004, iron);
    }
  });

  // Side studio windows on +u and -u
  for (const dir of [-1, 1] as const) {
    const edge = dir === 1 ? bu1 : bu0;
    f.box(f.b.g, edge + dir * 0.005, winY + 0.01, 0, 0.005, winH * 0.78, bd * 0.56, studioGlass, {
      e: on && (dir === 1 || seed % 2 === 0) ? 0.54 : 0,
    });
  }

  // Stone cornice belt at eaves
  const yEave = 0.012 + baseH;
  const yCorn = cornice(f, bu0, bv0, bu1, bv1, yEave + 0.003, stone, 0.014, 0.014);

  // Iconic asymmetric north-facing sloped studio skylight roof!
  // Steep glass skylight faces +v; gentler opaque zinc slope faces -v; masonry gable ends close +/-u.
  const yRoof = yCorn + 0.002;
  const ridgeH = Math.max(0.11, Math.min(0.18, Math.min(w, d) * 0.20));
  const vRidge = bv0 + bd * 0.62;
  const yPeak = yRoof + ridgeH;

  // Opaque zinc back slope (-v -> ridge)
  f.quad(s, [bu1, yRoof, bv0], [bu0, yRoof, bv0], [bu0, yPeak, vRidge], [bu1, yPeak, vRidge], zinc);
  // Large sloped glass studio skylight (+v -> ridge)
  f.quad(f.b.g, [bu0, yRoof, bv1], [bu1, yRoof, bv1], [bu1, yPeak, vRidge], [bu0, yPeak, vRidge], studioGlass, studioE);
  // Masonry gable end triangles closing +/-u (true triangles -> zero degenerate quads!)
  f.tri(s, [bu1, yRoof, bv1], [bu1, yRoof, bv0], [bu1, yPeak, vRidge], shade(brick, 0.92));
  f.tri(s, [bu0, yRoof, bv0], [bu0, yRoof, bv1], [bu0, yPeak, vRidge], shade(brick, 0.88));

  // Iron skylight glazing rafters sitting cleanly proud of the sloped glass (+0.007)
  const rafters = Math.max(3, Math.round(bw / 0.14));
  for (let i = 0; i <= rafters; i++) {
    const ru = bu0 + 0.008 + (i / rafters) * (bw - 0.016);
    emitStrut(f, met, [ru, yRoof + 0.005, bv1 + 0.005], [ru, yPeak + 0.006, vRidge + 0.004], 0.0045, iron);
  }
  // Ridge cap bar + artist's brick stove flue
  emitStrut(f, met, [bu0 - 0.004, yPeak + 0.006, vRidge], [bu1 + 0.004, yPeak + 0.006, vRidge], 0.006, zinc);
  chimneyStack(f, bu0 + bw * 0.22, bv0 + bd * 0.24, yRoof + ridgeH * 0.42, 0.085, brick);
}

// ============================================================================
// D2 — MEDIUM DENSITY (6 BUILDERS)
// ============================================================================

/**
 * 5. Place des Vosges Brick-and-Stone Arcade
 * Iconic Henry IV red-brick pavilion with cream limestone quoins, ground-floor stone arcade,
 * rhythmic dormered upper stories & tall steep blue-slate hipped roof.
 */
export function buildParisPlaceVosgesPavilion(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const brick = wc(PARIS_BRICK_RED);
  const cream = wc(PARIS_CREAM);
  const slate = wc(PARIS_SLATE);
  const trim = wc(shade(PARIS_CREAM, 1.06));

  safePad(lot, wc(P.concrete[2]));

  const bu0 = u0 + 0.014;
  const bu1 = u1 - 0.014;
  const bv0 = v0 + 0.014;
  const bv1 = v1 - 0.014;
  const arcDepth = Math.min(0.085, (bv1 - bv0) * 0.16);
  const gH = FLOOR_H * 1.24;

  // Ground-floor recessed masonry gallery behind the limestone Place des Vosges arcade
  f.rbox(s, bu0, bv0, bu1, bv1 - arcDepth - 0.003, 0.012, gH, cream);
  const bays = Math.max(3, Math.min(6, Math.round((bu1 - bu0) / 0.18)));
  const shopGlass = dayGlassTint(P.winDay, WARM_LIT, on, 0.16);
  for (let i = 0; i < bays; i++) {
    const cu = bu0 + ((i + 0.5) / bays) * (bu1 - bu0);
    f.box(f.b.g, cu, 0.024, bv1 - arcDepth, ((bu1 - bu0) / bays) * 0.62, gH * 0.68, 0.005, shopGlass, {
      e: on ? 0.160 : 0,
    });
  }
  const yArcTop = arcadeFront(f, bu0, bu1, bv1 - arcDepth, 0.012, gH, arcDepth, bays, cream, trim);

  // 3 red-brick upper stories sitting atop the stone arcade entablature
  const upperFl = clampFloorCount(lot, 3, 3);
  const yUpper = yArcTop + 0.003;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    yUpper,
    upperFl,
    { wall: brick, trim: cream, roof: slate, lit: boarded ? 0 : lit, boarded, parapet: false, clutter: false, entrance: false },
    seed + 33
  );

  // Signature Place des Vosges vertical cream limestone quoins & central bay chainage
  const upperH = yTop - yUpper;
  for (const qu of [bu0 + 0.014, bu1 - 0.014, (bu0 + bu1) * 0.5]) {
    f.box(s, qu, yUpper + 0.004, bv1 + 0.006, 0.028, upperH - 0.008, 0.008, cream);
    f.box(s, qu, yUpper + 0.004, bv0 - 0.006, 0.028, upperH - 0.008, 0.008, cream);
  }
  const yCorn = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.003, cream, 0.018, 0.018);

  // Tall steep royal blue-slate hipped pavilion roof + limestone dormers + brick-and-stone chimneys
  const roofH = Math.max(0.16, Math.min(0.24, Math.min(w, d) * 0.24));
  const yRoofBase = yCorn + 0.002;
  f.hip(s, (bu0 + bu1) * 0.5, yRoofBase, (bv0 + bv1) * 0.5, bu1 - bu0 + 0.014, bv1 - bv0 + 0.014, roofH, slate);

  const dCount = Math.max(2, Math.min(4, Math.round((bu1 - bu0) / 0.24)));
  const dGlass = dayGlassTint(P.winDay, WARM_LIT, on, 0.14);
  for (let i = 0; i < dCount; i++) {
    const du = bu0 + 0.06 + ((i + 0.5) / dCount) * (bu1 - bu0 - 0.12);
    const dv = bv1 - (bv1 - bv0) * 0.14;
    f.box(s, du, yRoofBase + 0.016, dv, 0.048, roofH * 0.44, 0.046, cream, { top: slate });
    f.box(f.b.g, du, yRoofBase + 0.028, dv + 0.026, 0.026, roofH * 0.26, 0.004, dGlass, { e: on ? 0.60 : 0 });
  }

  const chOff = Math.max(0.10, (bu1 - bu0) * 0.26);
  chimneyStack(f, (bu0 + bu1) * 0.5 - chOff, (bv0 + bv1) * 0.5, yRoofBase + roofH * 0.72, 0.072, brick);
  chimneyStack(f, (bu0 + bu1) * 0.5 + chOff, (bv0 + bv1) * 0.5, yRoofBase + roofH * 0.72, 0.072, brick);
  parisKerb(lot);
}

/**
 * 6. Faubourg Saint-Antoine Courtyard Loft
 * U-shaped Parisian artisan courtyard block with cobblestone entry court,
 * limestone & warm-plaster wings, zinc mansard roofs & central workshop skylight ridge.
 */
export function buildParisBastilleLoft(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const stone = wc(PARIS_LIMESTONE);
  const trim = wc(PARIS_CREAM);
  const zinc = wc(PARIS_ZINC);
  const brick = wc(PARIS_TERRACOTTA);
  const cobble = wc(PARIS_COBBLE);

  safePad(lot, cobble);

  const bu0 = u0 + 0.014;
  const bu1 = u1 - 0.014;
  const bv0 = v0 + 0.014;
  const bv1 = v1 - 0.016;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Rear main artisan wing (4 floors) + two flanking side wings (3 floors) enclosing a sunny court
  const rearDepth = Math.max(0.24, bd * 0.40);
  const wingW = Math.max(0.18, bw * 0.28);
  const rearV1 = bv0 + rearDepth;
  const wingV0 = rearV1 + 0.004; // strictly clear of rear wing front face!

  const rearFloors = clampFloorCount(lot, 4, 4);
  const sideFloors = clampFloorCount(lot, 3, 3);

  const yRearTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    rearV1,
    0.012,
    rearFloors,
    { wall: stone, trim, roof: zinc, lit: boarded ? 0 : lit, boarded, parapet: false, clutter: false, entrance: false },
    seed + 11
  );
  const yLeftTop = windowedBlock(
    f,
    bu0,
    wingV0,
    bu0 + wingW,
    bv1,
    0.012,
    sideFloors,
    { wall: shade(stone, 0.97), trim, roof: zinc, lit: boarded ? 0 : lit, boarded, parapet: false, clutter: false },
    seed + 27
  );
  const yRightTop = windowedBlock(
    f,
    bu1 - wingW,
    wingV0,
    bu1,
    bv1,
    0.012,
    sideFloors,
    { wall: shade(stone, 0.97), trim, roof: zinc, lit: boarded ? 0 : lit, boarded, parapet: false, clutter: false },
    seed + 43
  );

  // Zinc mansard roofs atop all three U-wings
  const yRearRoof = mansard(f, bu0, bv0, bu1, rearV1, yRearTop + 0.003, 0.088, zinc, boarded ? 0 : lit, seed + 61);
  mansard(f, bu0, wingV0, bu0 + wingW, bv1, yLeftTop + 0.003, 0.072, zinc, boarded ? 0 : lit, seed + 67);
  mansard(f, bu1 - wingW, wingV0, bu1, bv1, yRightTop + 0.003, 0.072, zinc, boarded ? 0 : lit, seed + 73);

  // Glazed artisan workshop skylight monitor crowning the rear wing roof
  const skW = Math.max(0.14, bw * 0.48);
  const skD = Math.max(0.08, rearDepth * 0.36);
  const skGlass = dayGlassTint(rgb('#6b93b0'), WARM_LIT, on, 0.16);
  f.prismU(
    f.b.g,
    (bu0 + bu1) * 0.5 - skW * 0.5,
    (bu0 + bu1) * 0.5 + skW * 0.5,
    (bv0 + rearV1) * 0.5 - skD * 0.5,
    (bv0 + rearV1) * 0.5 + skD * 0.5,
    yRearRoof + 0.003,
    0.044,
    skGlass,
    zinc
  );
  chimneyStack(f, bu0 + bw * 0.14, bv0 + rearDepth * 0.5, yRearRoof + 0.003, 0.068, brick);

  // Courtyard entry iron gateway bar + courtyard lantern
  const cMidV = (wingV0 + bv1) * 0.5;
  const courtU0 = bu0 + wingW + 0.006;
  const courtU1 = bu1 - wingW - 0.006;
  if (courtU1 - courtU0 > 0.14) {
    f.rbox(s, courtU0, bv1 - 0.020, courtU1, bv1 - 0.006, 0.012, 0.026, trim);
    lampPost(f, (courtU0 + courtU1) * 0.5, cMidV, 0.012, 0.095, on);
  }
  void w;
  void d;
}

/**
 * 7. Trocadéro Curved Limestone Immeuble
 * Monumental Beaux-Arts cream limestone apartment block with canted central bay stack,
 * continuous 2nd and 5th-floor iron balconies & grand sculpted zinc mansard crown.
 */
export function buildParisTrocaderoBlock(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, lit, wc, seed } = m;
  const s = f.b.s;

  const cream = wc(PARIS_CREAM);
  const trim = wc(shade(PARIS_CREAM, 1.07));
  const zinc = wc(PARIS_ZINC);
  const slate = wc(PARIS_SLATE);

  safePad(lot, wc(P.concrete[2]));

  // Pull front slightly inward so projecting central bow bay & grand balconies stay strictly in lot bounds
  const bu0 = u0 + 0.024;
  const bu1 = u1 - 0.024;
  const bv0 = v0 + 0.018;
  const bv1 = v1 - 0.056;
  const bw = bu1 - bu0;

  // Rusticated ashlar ground story + 4 noble upper limestone floors
  const floors = clampFloorCount(lot, 5, 5);
  const fh = FLOOR_H * 0.94;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    floors,
    {
      wall: cream,
      trim,
      roof: zinc,
      lit: boarded ? 0 : lit,
      boarded,
      floorH: fh,
      parapet: false,
      clutter: false,
      bands: true,
    },
    seed + 37
  );

  // Monumental canted central bay-window bow stack across floors 2..5
  const bayW = Math.min(0.28, bw * 0.36);
  const bayDepth = 0.036;
  bayStack(f, (bu0 + bu1) * 0.5, bv1, 0.012 + fh, floors - 1, fh, bayW, bayDepth, shade(cream, 1.02), trim, zinc, boarded ? 0 : lit, seed + 53, 0);

  // Continuous Haussmann/Trocadéro 2nd-floor & 5th-floor wrought-iron balconies (flanking the central bay on +v, full length on +/-u)
  const bayL = (bu0 + bu1) * 0.5 - bayW * 0.5 - 0.008;
  const bayR = (bu0 + bu1) * 0.5 + bayW * 0.5 + 0.008;
  for (const fl of [1, floors - 1]) {
    const by = 0.012 + fl * fh + 0.006;
    if (bayL > bu0 + 0.04) balconyRow(f, bu0 + 0.010, bayL, bv1, by, 0.024, trim, IRON_DARK, true, 0);
    if (bu1 - 0.04 > bayR) balconyRow(f, bayR, bu1 - 0.010, bv1, by, 0.024, trim, IRON_DARK, true, 0);
    balconyRow(f, bv0 + 0.014, bv1 - 0.014, bu1, by, 0.022, trim, IRON_DARK, true, 1);
    balconyRow(f, bv0 + 0.014, bv1 - 0.014, bu0, by, 0.022, trim, IRON_DARK, true, 3);
  }

  // Deep Beaux-Arts entablature cornice + double-tier mansard roof + sculpted limestone pediment crest
  const yCorn = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.003, trim, 0.018, 0.018);
  const yMan1 = mansard(f, bu0 + 0.002, bv0 + 0.002, bu1 - 0.002, bv1 - 0.002, yCorn + 0.002, 0.086, zinc, boarded ? 0 : lit, seed + 71);
  // Second upper slate lantern tier
  const insetU = Math.min(0.08, bw * 0.16);
  const insetV = Math.min(0.08, (bv1 - bv0) * 0.16);
  const yMan2 = mansard(
    f,
    bu0 + insetU,
    bv0 + insetV,
    bu1 - insetU,
    bv1 - insetV,
    yMan1 + 0.002,
    0.054,
    slate,
    0,
    seed + 79
  );
  // Central Beaux-Arts limestone frontispiece pediment crest
  f.box(s, (bu0 + bu1) * 0.5, yTop + 0.020, bv1 + 0.004, bayW * 0.76, 0.072, 0.018, trim);
  f.dome(s, (bu0 + bu1) * 0.5, yMan2 + 0.002, (bv0 + bv1) * 0.5, Math.min(0.075, bw * 0.12), zinc, 10, 4, 0.85);
}

/**
 * 8. Marais Exposed-Steel Gallery Block
 * Contemporary Parisian Beaubourg/Pompidou-inspired white & cobalt-blue structural steel exoskeleton
 * framing a glazed limestone courtyard gallery loft, with diagonal glass escalator tube & rooftop ducts.
 */
export function buildParisBeaubourgLoft(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const whiteSteel = wc(PARIS_STEEL_WHITE);
  const cobalt = wc(PARIS_COBALT);
  const stone = wc(PARIS_CREAM);
  const glass = wc(rgb('#6b95b3'));
  const redAccent = wc(rgb('#c44135'));

  safePad(lot, wc(P.concrete[2]));

  // Recessed glazed & pale-stone gallery box inside the exposed steel exoskeleton
  const exoGap = 0.032;
  const bu0 = u0 + exoGap + 0.012;
  const bu1 = u1 - exoGap - 0.012;
  const bv0 = v0 + exoGap + 0.012;
  const bv1 = v1 - exoGap - 0.012;
  const totalH = Math.max(0.46, FLOOR_H * 4.5);

  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv0, bu1, bv1),
    0.012,
    totalH,
    4,
    stone,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 19,
    shade(whiteSteel, 0.94),
    false
  );

  // Crisp white structural steel exoskeleton columns & horizontal floor beams on +v and -v
  const cols = Math.max(3, Math.round((bu1 - bu0) / 0.22));
  const colR = 0.008;
  for (const fv of [bv1 + exoGap * 0.72, bv0 - exoGap * 0.72]) {
    for (let i = 0; i <= cols; i++) {
      const cu = bu0 + (i / cols) * (bu1 - bu0);
      f.cyl(met, cu, 0.012, fv, colR, yTop - 0.004, whiteSteel, 6);
    }
    // Horizontal floor beams & diagonal cobalt cross-bracing (strictly offset in v to avoid coplanar overlap with columns)
    const tiers = 4;
    const braceV = fv + (fv > 0 ? 0.013 : -0.013);
    for (let t = 0; t < tiers; t++) {
      const yA = 0.012 + (t / tiers) * (yTop - 0.012);
      const yB = 0.012 + ((t + 1) / tiers) * (yTop - 0.012);
      emitStrut(f, met, [bu0, yB, fv], [bu1, yB, fv], 0.0052, whiteSteel);
      for (let i = 0; i < cols; i++) {
        const ua = bu0 + (i / cols) * (bu1 - bu0);
        const ub = bu0 + ((i + 1) / cols) * (bu1 - bu0);
        if ((i + t) % 2 === 0) {
          emitStrut(f, met, [ua, yA, braceV], [ub, yB, braceV], 0.0042, cobalt);
        } else {
          emitStrut(f, met, [ub, yA, braceV], [ua, yB, braceV], 0.0042, cobalt);
        }
      }
    }
  }

  // Iconic diagonal glazed exterior escalator caterpillar spanning the front exoskeleton!
  const escV = bv1 + exoGap * 0.36;
  const escGlass = dayGlassTint(shade(glass, 1.12), WARM_LIT, on, 0.12);
  emitStrut(f, f.b.g, [bu0 + 0.03, 0.04, escV], [bu1 - 0.03, yTop - 0.04, escV], 0.016, escGlass, on ? 0.158 : 0);

  // Rooftop Beaubourg gallery mechanical funnel ducts (cobalt blue & terracotta red) inside white steel frame
  emitParapetFrame(f, bu0, bv0, bu1, bv1, yTop + 0.003, 0.022, 0.014, whiteSteel);
  const ductCols: RGB[] = [cobalt, cobalt, redAccent, whiteSteel];
  for (let i = 0; i < 4; i++) {
    const du = bu0 + ((i + 0.5) / 4) * (bu1 - bu0);
    f.cyl(met, du, yTop + 0.006, (bv0 + bv1) * 0.5 - 0.02, 0.016, 0.072, ductCols[i], 8);
    f.box(met, du, yTop + 0.078, (bv0 + bv1) * 0.5 - 0.012, 0.032, 0.024, 0.038, ductCols[i]);
  }
  parisKerb(lot);
}

/**
 * 9. Auteuil Modernist White-Stucco Villa Block
 * 1920s Mallet-Stevens / Le Corbusier crisp white stepped geometric terraces,
 * continuous ribbon windows, framed rooftop green terrace & curved concrete solarium.
 */
export function buildParisAuteuilVilla(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const white = wc(PARIS_WHITE_MOD);
  const shadowWhite = wc(shade(PARIS_WHITE_MOD, 0.93));
  const glass = wc(rgb('#4d6f89'));
  const green = wc(PARIS_SKY_GREEN);

  safePad(lot, wc(P.concrete[2]));

  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.018;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Tier 1: Wide 2-story crisp white modernist volume with continuous horizontal ribbon windows
  const h1 = FLOOR_H * 2.15;
  const y1 = emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv0, bu1, bv1),
    0.012,
    h1,
    2,
    white,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 5,
    shadowWhite,
    false
  );

  // Cantilevered white concrete eyebrow terrace slab + framed green terrace on front deck
  f.rbox(s, bu0 - 0.006, bv0 - 0.006, bu1 + 0.006, bv1 + 0.006, y1 + 0.002, 0.014, white);
  const stepV = bv0 + bd * 0.64;
  emitFramedGreenTerrace(f, bu0 + 0.01, stepV + 0.01, bu1 - 0.01, bv1 - 0.01, y1 + 0.018, white, green, 0.022);

  // Tier 2: Stepped-back asymmetric 2-story upper modernist volume
  const h2 = FLOOR_H * 2.0;
  const u2a = bu0 + bw * 0.06;
  const u2b = bu1 - bw * 0.14;
  const y2 = emitCurtainRingStack(
    f,
    () => rectRing(u2a, bv0 + 0.008, u2b, stepV - 0.004),
    y1 + 0.018,
    h2,
    2,
    white,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 29,
    shadowWhite,
    false
  );

  // Iconic Mallet-Stevens tall vertical cylindrical glass-and-concrete stair drum on the right corner!
  const drumR = Math.min(0.095, bw * 0.15, bd * 0.16);
  const drumU = bu1 - drumR - 0.014;
  const drumV = bv0 + drumR + 0.018;
  const drumH = y2 - 0.012 + 0.09;
  f.cyl(s, drumU, 0.012, drumV, drumR, drumH, white, 10);
  // Vertical glass stair slit on the front of the stair tower
  f.box(
    f.b.g,
    drumU,
    0.06,
    drumV + drumR + 0.003,
    drumR * 0.44,
    drumH - 0.10,
    0.005,
    dayGlassTint(glass, WARM_LIT, on, 0.15),
    { e: on ? 0.62 : 0 }
  );

  // Rooftop Le Corbusier curved solarium wind-screen + terrace pipe rail
  const solW = (u2b - u2a) * 0.56;
  f.cyl(s, (u2a + u2b) * 0.5 - solW * 0.15, y2 + 0.003, (bv0 + stepV) * 0.5, Math.min(0.08, solW * 0.36), 0.068, white, 10);
  detail(f, () => {
    emitStrut(f, met, [u2a + 0.01, y2 + 0.028, stepV - 0.012], [u2b - 0.01, y2 + 0.028, stepV - 0.012], 0.0035, IRON_DARK);
  });
  parisKerb(lot);
}

/**
 * 10. Paris Rive Gauche Stone Mill Loft (Grands Moulins)
 * Converted 19th-century stone-and-brick industrial mill with robust masonry piers,
 * crowned by a contemporary glazed rooftop sawtooth loft extension & cylindrical brick chimney.
 */
export function buildParisGrandsMoulins(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(PARIS_LIMESTONE);
  const brick = wc(PARIS_BRICK_ROSE);
  const zinc = wc(PARIS_ZINC);
  const steel = wc(IRON_DARK);
  const skyGlass = dayGlassTint(rgb('#6b95b2'), COOL_LIT, on, 0.15);

  safePad(lot, wc(P.concrete[2]));

  const bu0 = u0 + 0.014;
  const bu1 = u1 - 0.014;
  const bv0 = v0 + 0.014;
  const bv1 = v1 - 0.014;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Heavy rusticated stone plinth + 3 industrial brick-and-stone mill floors
  const floors = clampFloorCount(lot, 3, 3);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    floors,
    {
      wall: stone,
      trim: brick,
      roof: zinc,
      lit: boarded ? 0 : lit,
      boarded,
      office: true,
      piers: true,
      parapet: false,
      clutter: false,
    },
    seed + 17
  );

  // Industrial brick cornice band + parapet rail
  const yCorn = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.003, brick, 0.014, 0.016);

  // Contemporary glazed rooftop sawtooth loft extension (3 north-light shed bays along v!)
  const sawY = yCorn + 0.003;
  const sawH = Math.max(0.11, Math.min(0.16, bd * 0.18));
  const su0 = bu0 + 0.024;
  const su1 = bu1 - 0.024;
  const sv0 = bv0 + 0.024;
  const sv1 = bv1 - 0.024;
  const nBays = 3;
  const bayD = (sv1 - sv0) / nBays;

  for (let b = 0; b < nBays; b++) {
    const aV = sv0 + b * bayD;
    const bV = aV + bayD - 0.003;
    const peakV = aV + bayD * 0.72;
    // Opaque zinc back slope
    f.quad(s, [su1, sawY, aV], [su0, sawY, aV], [su0, sawY + sawH, peakV], [su1, sawY + sawH, peakV], zinc);
    // Steep glowing glass north-light face
    f.quad(
      f.b.g,
      [su0, sawY, bV],
      [su1, sawY, bV],
      [su1, sawY + sawH, peakV],
      [su0, sawY + sawH, peakV],
      skyGlass,
      on ? 0.155 : 0
    );
    // End gables closing +/-u (true triangles -> zero degenerate quads!)
    f.tri(s, [su1, sawY, bV], [su1, sawY, aV], [su1, sawY + sawH, peakV], shade(zinc, 0.88));
    f.tri(s, [su0, sawY, aV], [su0, sawY, bV], [su0, sawY + sawH, peakV], shade(zinc, 0.84));
    // Steel ridge beam
    emitStrut(f, met, [su0, sawY + sawH + 0.004, peakV], [su1, sawY + sawH + 0.004, peakV], 0.004, steel);
  }

  // Tall converted brick industrial mill smokestack on the rear corner
  const stR = Math.min(0.032, bw * 0.06);
  f.cyl(s, bu0 + stR + 0.018, yTop + 0.018, bv0 + stR + 0.018, stR, sawH + 0.11, brick, 8, stR * 0.78);
  f.cyl(s, bu0 + stR + 0.018, yTop + 0.018 + sawH + 0.112, bv0 + stR + 0.018, stR * 0.92, 0.014, stone, 8);
}

// ============================================================================
// D3 — HIGH DENSITY / AGE 3 REAL-WORLD PARISIAN SKYSCRAPERS (10 BUILDERS)
// ============================================================================

/**
 * 11. Tour Alto (La Défense — IF Architectes, 150 m)
 * Iconic inverted-taper flaring glass tower widening gracefully as it rises,
 * clad in stepped overlapping silver-and-glass "fish-scale" horizontal collars!
 */
export function buildParisTourAlto(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(ALTO_GLASS);
  const silver = wc(ALTO_SILVER);
  const green = wc(PARIS_SKY_GREEN);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Flaring chamfered elliptical-octagonal footprint: slim at street, bold and wide near summit!
  const rxTop = Math.min(w * 0.43, lot.hu - 0.035);
  const rzTop = Math.min(d * 0.38, lot.hv - 0.035);
  const rxBot = rxTop * 0.62;
  const rzBot = rzTop * 0.62;

  const altoRing = (t: number, extraScale = 1.0): Pt2[] => {
    const k = Math.max(0, Math.min(1, t));
    // Smooth outward flare curve
    const flare = Math.pow(k, 0.85);
    const rx = (rxBot + (rxTop - rxBot) * flare) * extraScale;
    const rz = (rzBot + (rzTop - rzBot) * flare) * extraScale;
    return [
      [rx, rz * 0.56],
      [rx, -rz * 0.56],
      [rx * 0.62, -rz],
      [-rx * 0.62, -rz],
      [-rx, -rz * 0.56],
      [-rx, rz * 0.56],
      [-rx * 0.62, rz],
      [rx * 0.62, rz],
    ];
  };

  const totalH = Math.max(1.22, 1.46 * heightScale);
  const yStart = 0.012;
  const yTop = emitCurtainRingStack(
    f,
    (t) => altoRing(t, 0.96),
    yStart,
    totalH,
    Math.max(11, Math.round(13 * heightScale)),
    silver,
    boarded ? rgb('#27323c') : glass,
    COOL_LIT,
    on,
    seed + 3,
    silver,
    true
  );

  // Iconic overlapping horizontal "fish-scale" flaring silver-and-glass bands (near-LOD to avoid far-zoom shimmer)
  detail(f, () => {
    const scaleTiers = 6;
    for (let k = 1; k < scaleTiers; k++) {
      const t = k / scaleTiers;
      const yBand = yStart + t * (yTop - yStart);
      const rIn = altoRing(t, 0.985);
      const rOut = altoRing(t, 1.028);
      emitLoft(f, met, rIn, rOut, yBand - 0.014, yBand + 0.008, silver, shade(silver, 1.06), 0, false);
    }
  });

  // Crisp metallic silver parapet rim + recessed sage-emerald landscaped terrace + glowing glass belvedere crown
  emitLoft(f, met, altoRing(1.0, 0.96), altoRing(1.0, 0.94), yTop + 0.002, yTop + 0.024, silver, shade(silver, 1.04), 0, true);
  // Perimeter silver coping rim framing the recessed botanical terrace cleanly
  const copeR = altoRing(1.0, 0.91);
  for (let i = 0; i < copeR.length; i++) {
    const j = (i + 1) % copeR.length;
    emitStrut(f, met, [copeR[i][0], yTop + 0.030, copeR[i][1]], [copeR[j][0], yTop + 0.030, copeR[j][1]], 0.005, shade(silver, 1.05));
  }
  emitLoft(f, f.b.s, altoRing(1.0, 0.84), altoRing(1.0, 0.83), yTop + 0.0255, yTop + 0.031, shade(silver, 0.95), green, 0, true);
  // Subtle dark-botanical shrub mounds inside the recessed terrace ring (near-LOD detail)
  detail(f, () => {
    const ringClear = Math.min(rxTop, rzTop) * 0.19;
    const moundR = Math.min(0.030, ringClear * 0.42);
    if (moundR >= 0.022) {
      const mY = yTop + 0.032;
      f.dome(f.b.s, rxTop * 0.74, mY, 0, moundR, shade(green, 0.78), 6, 2, 0.62);
      f.dome(f.b.s, -rxTop * 0.74, mY, 0, moundR * 0.96, shade(green, 0.88), 6, 2, 0.60);
      f.dome(f.b.s, 0, mY, rzTop * 0.74, moundR * 0.92, shade(green, 1.05), 6, 2, 0.58);
    }
  });
  const crownH = Math.max(0.08, 0.095 * heightScale);
  emitLoft(
    f,
    f.b.g,
    altoRing(1.0, 0.64),
    altoRing(1.0, 0.58),
    yTop + 0.033,
    yTop + 0.033 + crownH,
    dayGlassTint(shade(glass, 1.12), COOL_LIT, on, 0.12),
    silver,
    on ? 0.160 : 0,
    true,
    0
  );
  emitSpireBeacon(f, 0, 0, yTop + 0.035 + crownH, 0.009, 0.024, on, RED_BEACON);
}

/**
 * 12. Tour Landscape (La Défense — Dominique Perrault, 101 m)
 * Three staggered bright-white-framed glass slabs stepping cleanly at distinct heights,
 * each crowned by a crisp white-parapet-framed verdant sky-terrace!
 */
export function buildParisTourLandscape(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const white = wc(LANDSCAPE_WHITE);
  const glass = wc(LANDSCAPE_GLASS);
  const green = wc(PARIS_SKY_GREEN);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  const hw = w * 0.44;
  const hd = d * 0.40;
  const gap = Math.max(0.014, w * 0.024);
  const slabW = (hw * 2 - gap * 2) / 3;

  // Three staggered slabs: left (medium), center (tallest), right (low-medium), offset in v!
  const slabs: Array<{ u0: number; u1: number; v0: number; v1: number; hMul: number; sd: number }> = [
    { u0: -hw, u1: -hw + slabW, v0: -hd * 0.72, v1: hd * 0.94, hMul: 0.80, sd: 11 },
    { u0: -slabW * 0.5, u1: slabW * 0.5, v0: -hd * 0.96, v1: hd * 0.78, hMul: 1.00, sd: 29 },
    { u0: hw - slabW, u1: hw, v0: -hd * 0.60, v1: hd * 0.88, hMul: 0.66, sd: 47 },
  ];

  const baseH = Math.max(1.16, 1.32 * heightScale);
  let maxTop = 0;

  for (const sl of slabs) {
    const h = baseH * sl.hMul;
    const yT = emitCurtainRingStack(
      f,
      () => rectRing(sl.u0, sl.v0, sl.u1, sl.v1),
      0.012,
      h,
      Math.max(7, Math.round(10 * sl.hMul * heightScale)),
      white,
      boarded ? rgb('#27323c') : glass,
      WARM_LIT,
      on,
      seed + sl.sd,
      white,
      false
    );
    // Crisp bright-white Perrault exterior corner structural fins (near-LOD to prevent far-zoom shimmer)
    detail(f, () => {
      for (const cu of [sl.u0 - 0.005, sl.u1 + 0.005]) {
        for (const cv of [sl.v0 - 0.005, sl.v1 + 0.005]) {
          f.box(met, cu, 0.012, cv, 0.010, yT - 0.010, 0.010, white);
        }
      }
    });
    // Framed verdant sky-terrace atop every slab!
    emitFramedGreenTerrace(f, sl.u0 + 0.006, sl.v0 + 0.006, sl.u1 - 0.006, sl.v1 - 0.006, yT + 0.003, white, green, 0.026);
    if (yT + 0.029 > maxTop) maxTop = yT + 0.029;
  }

  // Recessed glazed connector bridges tying the 3 staggered slabs together (opaque white roof lid, capE = 0!)
  const linkH = baseH * 0.54;
  const halfLinkW = (gap - 0.004) * 0.5;
  const halfLinkD = hd * 0.36;
  for (const cx of [-slabW * 0.5 - gap * 0.5, slabW * 0.5 + gap * 0.5]) {
    const bRing = rectRing(cx - halfLinkW, -halfLinkD, cx + halfLinkW, halfLinkD);
    emitLoft(
      f,
      f.b.g,
      bRing,
      bRing,
      0.014,
      0.014 + linkH,
      dayGlassTint(shade(glass, 0.92), WARM_LIT, on, 0.12),
      white,
      on ? 0.160 : 0,
      true,
      0
    );
  }

  emitSpireBeacon(f, 0, -hd * 0.1, maxTop + 0.004, 0.008, 0.022, on, RED_BEACON);
}

/**
 * 13. Tour Aurore (La Défense — Viguier, 131 m)
 * Champagne-gold & azure-silver chamfered skyscraper topped by an iconic
 * luminous curved elliptical rooftop belvedere pavilion!
 */
export function buildParisTourAurore(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const gold = wc(AURORE_GOLD);
  const glass = wc(AURORE_GLASS);
  const silver = wc(PARIS_ALUMINUM);
  const green = wc(PARIS_SKY_GREEN);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  const hw = w * 0.39;
  const hd = d * 0.32;
  const chamRing = (scale = 1.0): Pt2[] => {
    const rx = hw * scale;
    const rz = hd * scale;
    return [
      [rx, rz * 0.68],
      [rx, -rz * 0.68],
      [rx * 0.72, -rz],
      [-rx * 0.72, -rz],
      [-rx, -rz * 0.68],
      [-rx, rz * 0.68],
      [-rx * 0.72, rz],
      [rx * 0.72, rz],
    ];
  };

  const totalH = Math.max(1.16, 1.38 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    () => chamRing(1.0),
    0.012,
    totalH,
    Math.max(10, Math.round(12 * heightScale)),
    gold,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 7,
    silver,
    false
  );

  // Champagne-gold anodized vertical chamfer ribs (near-LOD to avoid far-zoom shimmer)
  detail(f, () => {
    const ribRing = chamRing(1.022);
    for (let i = 0; i < ribRing.length; i++) {
      emitStrut(f, met, [ribRing[i][0], 0.014, ribRing[i][1]], [ribRing[i][0], yTop, ribRing[i][1]], 0.006, gold);
    }
  });

  // Luminous curved elliptical rooftop belvedere pavilion!
  const belvRx = hw * 0.92;
  const belvRz = hd * 0.88;
  const belvH = Math.max(0.14, 0.165 * heightScale);
  const deckBase = regularRing(12, belvRx, belvRz);
  emitLoft(f, met, deckBase, regularRing(12, belvRx * 0.96, belvRz * 0.96), yTop + 0.003, yTop + 0.022, gold, shade(gold, 1.05), 0, true);
  emitLoft(f, f.b.s, regularRing(12, belvRx * 0.90, belvRz * 0.90), regularRing(12, belvRx * 0.89, belvRz * 0.89), yTop + 0.0235, yTop + 0.028, gold, green, 0, true);
  // Curved glowing glass belvedere drum
  const pavBase = regularRing(12, belvRx * 0.82, belvRz * 0.82);
  const pavTop = regularRing(12, belvRx * 0.86, belvRz * 0.86);
  emitLoft(
    f,
    f.b.g,
    pavBase,
    pavTop,
    yTop + 0.030,
    yTop + 0.030 + belvH,
    dayGlassTint(shade(glass, 1.12), AMBER_LIT, on, 0.12),
    gold,
    on ? 0.164 : 0,
    false
  );
  // Sculptural floating champagne-gold oval canopy halo + slender gold mullion ribs
  const yCanopy = yTop + 0.032 + belvH;
  emitLoft(f, met, regularRing(12, belvRx * 0.98, belvRz * 0.98), regularRing(12, belvRx * 0.92, belvRz * 0.92), yCanopy, yCanopy + 0.026, gold, silver, 0, true);
  detail(f, () => {
    for (let i = 0; i < 12; i += 2) {
      emitStrut(f, met, [pavBase[i][0] * 1.04, yTop + 0.029, pavBase[i][1] * 1.04], [pavTop[i][0] * 1.04, yCanopy, pavTop[i][1] * 1.04], 0.0055, gold);
    }
  });
  emitSpireBeacon(f, 0, 0, yCanopy + 0.028, 0.008, 0.022, on, RED_BEACON);
}

/**
 * 14. Tour CB21 (La Défense — 187 m)
 * Iconic cruciform 4-wing cross-plan reflective blue-silver glass skyscraper
 * with proud aluminum wing-end piers, stepped mechanical crown & slender spire mast!
 */
export function buildParisTourCB21(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(CB21_GLASS);
  const silver = wc(CB21_SILVER);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  const rx = Math.min(w * 0.43, lot.hu - 0.03);
  const rz = Math.min(d * 0.43, lot.hv - 0.03);
  const armU = rx * 0.36;
  const armV = rz * 0.36;

  // Watertight 12-vertex cruciform cross polygon in strict decreasing-theta order (outward normals!)
  const crossRing = (scale = 1.0): Pt2[] => {
    const X = rx * scale;
    const Z = rz * scale;
    const a = armU * scale;
    const b = armV * scale;
    return [
      [X, b],
      [X, -b],
      [a, -b],
      [a, -Z],
      [-a, -Z],
      [-a, -b],
      [-X, -b],
      [-X, b],
      [-a, b],
      [-a, Z],
      [a, Z],
      [a, b],
    ];
  };

  const totalH = Math.max(1.36, 1.62 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    () => crossRing(1.0),
    0.012,
    totalH,
    Math.max(12, Math.round(14 * heightScale)),
    silver,
    boarded ? rgb('#27323c') : glass,
    COOL_LIT,
    on,
    seed + 23,
    silver,
    true
  );

  // Crisp silver-aluminum vertical spine piers at the 4 wing tips (near-LOD to avoid far-zoom shimmer)
  detail(f, () => {
    for (const [cu, cv] of [
      [rx + 0.006, 0],
      [-rx - 0.006, 0],
      [0, rz + 0.006],
      [0, -rz - 0.006],
    ]) {
      f.box(met, cu, 0.014, cv, 0.014, yTop - 0.014, 0.014, silver);
    }
  });

  // Stepped cruciform rooftop penthouse + tall La Défense broadcast mast
  const crH = Math.max(0.08, 0.095 * heightScale);
  emitLoft(f, f.b.s, crossRing(0.68), crossRing(0.62), yTop + 0.003, yTop + 0.003 + crH, silver, shade(silver, 1.06), 0, true);
  const mastBase = yTop + 0.005 + crH;
  const mastH = Math.max(0.14, 0.18 * heightScale);
  f.cyl(met, 0, mastBase, 0, 0.018, mastH * 0.45, silver, 8, 0.010);
  f.cyl(met, 0, mastBase + mastH * 0.45 + 0.002, 0, 0.010, mastH * 0.55, shade(silver, 1.05), 6, 0.004);
  emitSpireBeacon(f, 0, 0, mastBase + mastH + 0.004, 0.009, 0.024, on, RED_BEACON);
}

/**
 * 15. Tour Ariane (La Défense — Jean de Mailly, 152 m)
 * Iconic sculptural bright silver-white precast geometric waffle-grid facade tower
 * with deep vertical fins, stepped modular coffered bands & rooftop mechanical crown!
 */
export function buildParisTourAriane(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const white = wc(ARIANE_WHITE);
  const glass = wc(ARIANE_GLASS);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  const hw = w * 0.37;
  const hd = d * 0.37;
  const totalH = Math.max(1.24, 1.46 * heightScale);

  // Recessed dark-blue glass & silver core
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    0.012,
    totalH,
    Math.max(11, Math.round(13 * heightScale)),
    shade(white, 0.92),
    boarded ? rgb('#27323c') : glass,
    COOL_LIT,
    on,
    seed + 31,
    white,
    true
  );

  // Deep sculptural bright-white precast geometric waffle-grid ribs proud of the glass facade (near-LOD)
  detail(f, () => {
    const cols = Math.max(4, Math.min(6, Math.round((hw * 2) / 0.16)));
    for (const dir of [-1, 1] as const) {
      // Vertical waffle fins on +/-v (proud at +0.010)
      for (let i = 0; i <= cols; i++) {
        const pu = -hw + (i / cols) * (hw * 2);
        f.box(s, pu, 0.014, dir * (hd + 0.009), 0.016, yTop - 0.014, 0.012, white);
      }
      // Vertical waffle fins on +/-u (proud at +0.010; skip corner indices already framed by +/-v)
      for (let i = 1; i < cols; i++) {
        const pv = -hd + (i / cols) * (hd * 2);
        f.box(s, dir * (hw + 0.009), 0.014, pv, 0.012, yTop - 0.014, 0.016, shade(white, 0.96));
      }
    }

    // Horizontal precast geometric coffer bands strictly prouder (+0.018) than vertical fins -> zero coplanar overlap!
    const bands = 6;
    for (let b = 1; b <= bands; b++) {
      const by = 0.014 + (b / bands) * (yTop - 0.032);
      f.rbox(s, -hw - 0.019, hd + 0.016, hw + 0.019, hd + 0.022, by, 0.016, shade(white, 1.03));
      f.rbox(s, -hw - 0.019, -hd - 0.022, hw + 0.019, -hd - 0.016, by, 0.016, shade(white, 0.95));
      f.rbox(s, hw + 0.016, -hd - 0.015, hw + 0.022, hd + 0.015, by, 0.016, shade(white, 0.98));
      f.rbox(s, -hw - 0.022, -hd - 0.015, -hw - 0.016, hd + 0.015, by, 0.016, shade(white, 0.94));
    }
  });

  // Sculptural recessed rooftop crown pavilion & beacon
  emitParapetFrame(f, -hw, -hd, hw, hd, yTop + 0.003, 0.036, 0.024, white);
  f.rbox(met, -hw * 0.56, -hd * 0.56, hw * 0.56, hd * 0.56, yTop + 0.006, 0.068, shade(white, 0.92));
  emitSpireBeacon(f, 0, 0, yTop + 0.076, 0.008, 0.022, on, RED_BEACON);
}

/**
 * 16. Tour Adria (La Défense — Michel Macary & Aymeric Zublena, 155 m)
 * Sleek paired polished charcoal-granite (`#525a66`) & bright silver-glass monolith
 * united by a recessed glazing slot and crowned by an angled brushed-steel mast!
 */
export function buildParisTourAdria(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const granite = wc(PARIS_CHARCOAL_GRANITE);
  const silver = wc(PARIS_ALUMINUM);
  const glass = wc(ADRIA_GLASS);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  const hw = w * 0.42;
  const hd = d * 0.34;
  const gap = Math.max(0.018, w * 0.028);

  const hMain = Math.max(1.26, 1.48 * heightScale);
  const hBlade = Math.max(1.36, 1.60 * heightScale);

  // Left volume: polished charcoal-granite monolithic slab
  const yMain = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, -gap * 0.5, hd),
    0.012,
    hMain,
    Math.max(11, Math.round(13 * heightScale)),
    granite,
    boarded ? rgb('#27323c') : shade(glass, 0.86),
    WARM_LIT,
    on,
    seed + 41,
    shade(granite, 1.12),
    true
  );

  // Right volume: slightly taller bright silver-aluminum & reflective glass blade
  const yBlade = emitCurtainRingStack(
    f,
    () => rectRing(gap * 0.5, -hd * 0.88, hw, hd * 0.88),
    0.012,
    hBlade,
    Math.max(12, Math.round(14 * heightScale)),
    silver,
    boarded ? rgb('#27323c') : glass,
    COOL_LIT,
    on,
    seed + 59,
    silver,
    true
  );

  // Recessed glazed atrium slot uniting the granite and silver monoliths cleanly inside the gap (opaque silver roof lid, capE = 0!)
  const slotRing = rectRing(-gap * 0.5 + 0.002, -hd * 0.72, gap * 0.5 - 0.002, hd * 0.72);
  emitLoft(
    f,
    f.b.g,
    slotRing,
    slotRing,
    0.014,
    0.014 + yMain - 0.024,
    dayGlassTint(shade(glass, 1.06), COOL_LIT, on, 0.12),
    silver,
    on ? 0.160 : 0,
    true,
    0
  );

  // Crisp silver rooftop crown frame on the blade + slender mast & red aviation beacon
  const bladeCenterU = (gap * 0.5 + hw) * 0.5;
  emitParapetFrame(f, gap * 0.5, -hd * 0.88, hw, hd * 0.88, yBlade + 0.003, 0.032, 0.018, silver);
  f.cyl(met, bladeCenterU, yBlade + 0.006, 0, 0.014, 0.16 * heightScale, silver, 8, 0.005);
  emitSpireBeacon(f, bladeCenterU, 0, yBlade + 0.008 + 0.16 * heightScale, 0.008, 0.022, on, RED_BEACON);
}

/**
 * 17. Tour Égée (La Défense — Michel Andrault & Nicolas Ayoub, 155 m)
 * Twin curved elliptical glass cylinders united by a taller angled central glass fin!
 */
export function buildParisTourEgee(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(EGEE_GLASS);
  const silver = wc(EGEE_SILVER);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Twin curved elliptical cylinders separated cleanly left & right along u
  const sep = w * 0.205;
  const rx = w * 0.195;
  const rz = d * 0.30;
  const hCyl = Math.max(1.18, 1.38 * heightScale);
  const hFin = Math.max(1.36, 1.60 * heightScale);

  const yLeft = emitCurtainRingStack(
    f,
    () => regularRing(8, rx, rz, 0, -sep, 0),
    0.012,
    hCyl,
    Math.max(9, Math.min(18, Math.round(10 * heightScale))),
    silver,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 13,
    silver,
    false
  );

  const yRight = emitCurtainRingStack(
    f,
    () => regularRing(8, rx, rz, 0, sep, 0),
    0.012,
    hCyl,
    Math.max(9, Math.min(18, Math.round(10 * heightScale))),
    silver,
    boarded ? rgb('#27323c') : shade(glass, 0.95),
    WARM_LIT,
    on,
    seed + 37,
    silver,
    false
  );

  // Taller angled central glass fin soaring cleanly through the spine between the twin cylinders!
  const finW = Math.max(0.05, Math.min(w * 0.13, sep * 0.66));
  const finD = d * 0.41;
  const finRing = (t: number): Pt2[] => {
    const k = Math.max(0, Math.min(1, t));
    const dvFront = finD * (1.0 - k * 0.14);
    const dvBack = -finD * (0.92 - k * 0.08);
    return rectRing(-finW * 0.5, dvBack, finW * 0.5, dvFront);
  };

  const yFin = emitCurtainRingStack(
    f,
    finRing,
    0.012,
    hFin,
    Math.max(12, Math.round(14 * heightScale)),
    shade(silver, 1.05),
    boarded ? rgb('#27323c') : shade(glass, 1.12),
    WARM_LIT,
    on,
    seed + 71,
    silver,
    false
  );

  // Sculptural sloped silver fin crest & rooftop beacon
  const crestH = Math.max(0.08, 0.10 * heightScale);
  emitLoft(
    f,
    met,
    finRing(1.0),
    rectRing(-finW * 0.44, -finD * 0.80, finW * 0.44, finD * 0.25),
    yFin + 0.002,
    yFin + 0.002 + crestH,
    silver,
    shade(silver, 1.06),
    0,
    true
  );
  // Rooftop mechanical caps on twin cylinders
  f.cyl(met, -sep, yLeft + 0.003, 0, rx * 0.62, 0.032, silver, 10);
  f.cyl(met, sep, yRight + 0.003, 0, rx * 0.62, 0.032, silver, 10);
  emitSpireBeacon(f, 0, -finD * 0.25, yFin + 0.004 + crestH, 0.008, 0.022, on, RED_BEACON);
}

/**
 * 18. Tour Sequana (Issy-les-Moulineaux — Arquitectonica, 100 m)
 * Sweeping faceted silver-blue glass sail-profile tower tapering into sharp prows
 * with crisp exterior aluminum ribs & a diagonal sweeping sail crown!
 */
export function buildParisTourSequana(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(SEQUANA_GLASS);
  const silver = wc(SEQUANA_SILVER);
  const green = wc(PARIS_SKY_GREEN);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Faceted curved boat/sail lens 8-point plan tapering gracefully upward
  const rxBase = Math.min(w * 0.44, lot.hu - 0.03);
  const rzBase = Math.min(d * 0.30, lot.hv - 0.03);

  const sailRing = (t: number, scale = 1.0): Pt2[] => {
    const k = Math.max(0, Math.min(1, t));
    const rx = rxBase * (1.0 - k * 0.10) * scale;
    const rz = rzBase * (1.0 - k * 0.14) * scale;
    const shift = k * rxBase * 0.08;
    return [
      [shift + rx, 0],
      [shift + rx * 0.56, -rz * 0.84],
      [shift, -rz],
      [shift - rx * 0.56, -rz * 0.84],
      [shift - rx, 0],
      [shift - rx * 0.56, rz * 0.84],
      [shift, rz],
      [shift + rx * 0.56, rz * 0.84],
    ];
  };

  const totalH = Math.max(1.14, 1.30 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    (t) => sailRing(t, 1.0),
    0.012,
    totalH,
    Math.max(10, Math.round(12 * heightScale)),
    silver,
    boarded ? rgb('#27323c') : glass,
    COOL_LIT,
    on,
    seed + 17,
    silver,
    true
  );

  // Crisp exterior brushed-aluminum sail ribs sweeping up the faceted flanks & sharp prows (near-LOD)
  detail(f, () => {
    const r0 = sailRing(0, 1.022);
    const r1 = sailRing(1, 1.022);
    for (let i = 0; i < r0.length; i++) {
      emitStrut(f, met, [r0[i][0], 0.014, r0[i][1]], [r1[i][0], yTop, r1[i][1]], 0.006, silver);
    }
  });

  // Sloped sail-crest skylight crown rising toward the +u prow!
  const crestH = Math.max(0.14, 0.18 * heightScale);
  const baseR = sailRing(1.0, 0.94);
  const crownGlass = dayGlassTint(shade(glass, 1.12), COOL_LIT, on, 0.12);
  const crownE = on ? 0.162 : 0;

  // Height varies smoothly from 0.03 at -u tail to crestH at +u prow (every quad has non-zero edge heights!)
  const topYOf = (u: number): number => {
    const frac = Math.max(0, Math.min(1, (u + rxBase) / (2 * rxBase)));
    return yTop + 0.03 + frac * crestH;
  };
  for (let i = 0; i < baseR.length; i++) {
    const j = (i + 1) % baseR.length;
    const a = baseR[i];
    const b = baseR[j];
    const yA = topYOf(a[0]);
    const yB = topYOf(b[0]);
    f.quad(f.b.g, [a[0], yTop + 0.002, a[1]], [b[0], yTop + 0.002, b[1]], [b[0], yB, b[1]], [a[0], yA, a[1]], crownGlass, crownE);
    emitStrut(f, met, [a[0], yA + 0.004, a[1]], [b[0], yB + 0.004, b[1]], 0.0055, silver);
  }
  // Sloped top deck triangles meeting cleanly at center
  const cu = rxBase * 0.08;
  const cY = topYOf(cu);
  for (let i = 0; i < baseR.length; i++) {
    const j = (i + 1) % baseR.length;
    const a = baseR[i];
    const b = baseR[j];
    f.tri(f.b.s, [cu, cY, 0], [a[0], topYOf(a[0]), a[1]], [b[0], topYOf(b[0]), b[1]], green);
  }
  emitSpireBeacon(f, baseR[0][0] * 0.92, 0, topYOf(baseR[0][0]) + 0.006, 0.008, 0.022, on, RED_BEACON);
}

/**
 * 19. Tour Manhattan (La Défense — Michel Herbert & Roger Saubot, 110 m)
 * Iconic S-curved reflective blue-silver mirrored glass skyscraper with undulating
 * horizontal spandrel profile & stepped curved penthouse!
 */
export function buildParisTourManhattan(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(MANHATTAN_GLASS);
  const silver = wc(MANHATTAN_SILVER);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Iconic S-curved ribbon 12-vertex plan (strictly decreasing theta order -> outward normals!)
  const rx = Math.min(w * 0.43, lot.hu - 0.03);
  const rz = Math.min(d * 0.36, lot.hv - 0.03);
  const amp = rz * 0.34;
  const thick = rz * 0.46;

  const sCurveRing = (scale = 1.0, out = 0): Pt2[] => {
    const X = rx * scale + out;
    const A = amp * scale;
    const T = thick * scale + out;
    // Upper edge (+v) sweeps left->right along S-wave, lower edge (-v) sweeps right->left (decreasing theta!)
    const sY = (uNorm: number): number => Math.sin(uNorm * Math.PI * 0.95) * A;
    return [
      [X, sY(1.0) + T * 0.72],
      [X, sY(1.0) - T * 0.72],
      [X * 0.55, sY(0.55) - T],
      [0, sY(0.0) - T],
      [-X * 0.55, sY(-0.55) - T],
      [-X, sY(-1.0) - T * 0.72],
      [-X, sY(-1.0) + T * 0.72],
      [-X * 0.55, sY(-0.55) + T],
      [0, sY(0.0) + T],
      [X * 0.55, sY(0.55) + T],
    ];
  };

  const totalH = Math.max(1.16, 1.36 * heightScale);
  const yStart = 0.012;
  const yTop = emitCurtainRingStack(
    f,
    () => sCurveRing(1.0, 0),
    yStart,
    totalH,
    Math.max(11, Math.round(13 * heightScale)),
    silver,
    boarded ? rgb('#27323c') : glass,
    COOL_LIT,
    on,
    seed + 61,
    silver,
    true
  );

  // Undulating bright-silver horizontal ribbon spandrel collars accentuating the S-curve silhouette (near-LOD)
  detail(f, () => {
    const collars = 5;
    for (let c = 1; c <= collars; c++) {
      const yc = yStart + (c / (collars + 0.5)) * (yTop - yStart);
      emitLoft(f, met, sCurveRing(1.0, 0.012), sCurveRing(1.0, 0.012), yc, yc + 0.014, silver, shade(silver, 1.05), 0, false);
    }
  });

  // Stepped S-curved rooftop mechanical crown + twin silver masts
  const pentH = Math.max(0.075, 0.09 * heightScale);
  emitLoft(f, f.b.s, sCurveRing(0.70), sCurveRing(0.66), yTop + 0.003, yTop + 0.003 + pentH, silver, shade(silver, 1.04), 0, true);
  f.cyl(met, -rx * 0.34, yTop + 0.005 + pentH, -amp * 0.3, 0.008, 0.11 * heightScale, silver, 6, 0.004);
  f.cyl(met, rx * 0.34, yTop + 0.005 + pentH, amp * 0.3, 0.008, 0.13 * heightScale, silver, 6, 0.004);
  emitSpireBeacon(f, rx * 0.34, amp * 0.3, yTop + 0.007 + pentH + 0.13 * heightScale, 0.008, 0.022, on, RED_BEACON);
}

/**
 * 20. The Link (La Défense — Philippe Chiambaretta / PCA-STREAM, 244 m)
 * Iconic twin asymmetrical glass skyscrapers linked across a dramatic central canyon
 * by multi-level planted sky-bridges ("links") with glazed corridors & framed green sky-gardens!
 */
export function buildParisTourLink(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(LINK_GLASS);
  const silver = wc(LINK_SILVER);
  const green = wc(PARIS_SKY_GREEN);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Twin asymmetrical towers (Taller Arche Tower on -u, Shorter Seine Tower on +u) separated by sky-bridge canyon
  const hw = w * 0.44;
  const hd = d * 0.36;
  const canyonHalf = Math.max(0.055, w * 0.105);

  const hTall = Math.max(1.48, 1.78 * heightScale);
  const hShort = Math.max(1.16, 1.38 * heightScale);

  const tallU0 = -hw;
  const tallU1 = -canyonHalf;
  const shortU0 = canyonHalf;
  const shortU1 = hw;

  const yTall = emitCurtainRingStack(
    f,
    (t) => rectRing(tallU0 + t * 0.014, -hd, tallU1, hd),
    0.012,
    hTall,
    Math.max(13, Math.round(15 * heightScale)),
    silver,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 19,
    silver,
    false
  );

  const yShort = emitCurtainRingStack(
    f,
    (t) => rectRing(shortU0, -hd * 0.90, shortU1 - t * 0.014, hd * 0.90),
    0.012,
    hShort,
    Math.max(10, Math.round(12 * heightScale)),
    silver,
    boarded ? rgb('#27323c') : shade(glass, 0.94),
    WARM_LIT,
    on,
    seed + 53,
    silver,
    false
  );

  // Three dramatic multi-level planted sky-bridges ("The Links") spanning cleanly across the central canyon!
  const brU0 = tallU1 + 0.003;
  const brU1 = shortU0 - 0.003;
  const brGlass = dayGlassTint(shade(glass, 1.10), WARM_LIT, on, 0.12);
  const bridgeFracs = [0.30, 0.60, 0.88];
  const brH = Math.max(0.075, 0.088 * heightScale);

  for (let i = 0; i < bridgeFracs.length; i++) {
    const by = 0.012 + bridgeFracs[i] * (yShort - 0.08);
    const bDepth = hd * (0.68 - i * 0.06);
    // Silver structural truss belly
    f.rbox(met, brU0, -bDepth, brU1, bDepth, by, 0.016, silver);
    // Luminous glazed link corridor (opaque silver lid on f.b.s with capE = 0!)
    const linkRing = rectRing(brU0, -bDepth + 0.004, brU1, bDepth - 0.004);
    emitLoft(f, f.b.g, linkRing, linkRing, by + 0.018, by + brH - 0.004, brGlass, silver, on ? 0.160 : 0, true, 0);
    // Silver diagonal link struts on +/-v faces (near-LOD)
    detail(f, () => {
      emitStrut(f, met, [brU0, by + 0.016, bDepth + 0.004], [brU1, by + brH - 0.004, bDepth + 0.004], 0.0045, silver);
      emitStrut(f, met, [brU0, by + 0.016, -bDepth - 0.004], [brU1, by + brH - 0.004, -bDepth - 0.004], 0.0045, silver);
    });
    // Bright-silver framed verdant green sky-garden deck atop every link!
    emitFramedGreenTerrace(f, brU0, -bDepth, brU1, bDepth, by + brH, silver, green, 0.020);
  }

  // Framed sky-gardens & architectural silver roof crowns atop both towers
  emitFramedGreenTerrace(f, tallU0 + 0.018, -hd + 0.006, tallU1 - 0.006, hd - 0.006, yTall + 0.003, silver, green, 0.028);
  emitFramedGreenTerrace(f, shortU0 + 0.006, -hd * 0.90 + 0.006, shortU1 - 0.018, hd * 0.90 - 0.006, yShort + 0.003, silver, green, 0.026);

  // Tall sculptural white-silver rooftop portal frame & aviation beacon atop Arche Tower
  const crownU0 = tallU0 + 0.024;
  const crownU1 = tallU1 - 0.010;
  const crownH = Math.max(0.085, 0.10 * heightScale);
  f.box(met, crownU0, yTall + 0.032, -hd * 0.72, 0.016, crownH, 0.016, silver);
  f.box(met, crownU0, yTall + 0.032, hd * 0.72, 0.016, crownH, 0.016, silver);
  f.box(met, crownU1, yTall + 0.032, -hd * 0.72, 0.016, crownH, 0.016, silver);
  f.box(met, crownU1, yTall + 0.032, hd * 0.72, 0.016, crownH, 0.016, silver);
  f.rbox(met, crownU0 - 0.008, -hd * 0.76, crownU1 + 0.008, hd * 0.76, yTall + 0.032 + crownH + 0.002, 0.018, silver);
  emitSpireBeacon(f, (crownU0 + crownU1) * 0.5, 0, yTall + 0.054 + crownH, 0.009, 0.024, on, RED_BEACON);
}
