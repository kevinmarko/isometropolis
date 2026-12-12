/**
 * Classical Mediterranean architectural style — 20 handcrafted, watertight 3D procedural buildings
 * spanning all 3 densities (Low D1, Medium D2, High D3 / Bespoke Classical Mediterranean Towers):
 *
 *  - Low Density (D1, 4):
 *      1. buildMedTuscanVilla        — Tuscan Terracotta & Cypress Villa
 *      2. buildMedCycladicHouse      — Whitewashed Cycladic Blue-Dome House
 *      3. buildMedOsteriaCorner      — Ochre Stucco Pergola Osteria
 *      4. buildMedCatalanTownhouse   — Barcelona Terracotta-Balcony Townhouse
 *
 *  - Medium Density (D2, 6):
 *      5. buildMedPalazzoLoggia      — Florentine Rusticated Stone Palazzo
 *      6. buildMedVenetianCanalHouse — Venetian Arched-Loggia Canal Block
 *      7. buildMedRomanInsula        — Roman Travertine Courtyard Insula
 *      8. buildMedSevillePatioBlock  — Andalusian Tiled-Patio Mansion Block
 *      9. buildMedNeoclassicArcade   — Limestone Colonnade Market Gallery
 *     10. buildMedCampanileResidence — Tuscan Corner-Bell-Tower Residence
 *
 *  - High Density / Age 3 Skyscrapers (D3, 10):
 *     11. buildMedCampanileTower       — Grand Venetian Limestone Campanile Tower
 *     12. buildMedRomanTravertineTower — Colonnaded Roman Travertine Skyscraper
 *     13. buildMedPantheonRotundaTower — Domed Neo-Classical Rotunda Tower
 *     14. buildMedCatalanModernista    — Barcelona Sculpted-Stone Modernista Tower
 *     15. buildMedMediterraneanBelvedere — Tiered Terracotta-Loggia Belvedere Tower
 *     16. buildMedAcropolisCrownTower  — Fluted-Limestone Peristyle Crown Tower
 *     17. buildMedGenoeseLanterna      — Two-Stage Stone Lighthouse-Crown Tower
 *     18. buildMedMarseilleLimestone   — Sunlit Limestone & Terracotta-Fin Tower
 *     19. buildMedMilaneseVelasca      — Cantilevered Upper-Loggia Stone Tower
 *     20. buildMedSolsticePalazzoTower — Terraced Arched-Colonnade Grand Tower
 */
import { RGB, rgb, shade } from '../../geoKit.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  arcadeFront,
  balconyRow,
  chimneyStack,
  cornice,
  detail,
  pad,
  pitchedRoof,
  portico,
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
import { awningStripes, climber, medGarden, medPlaza } from './dressing.ts';

// ---------------------------------------------------------------------------
// Classical Mediterranean Material Palette (all dark tones > 22% luminance)
// ---------------------------------------------------------------------------
const MED_TRAVERTINE = rgb('#ece1cc');
const MED_LIMESTONE = rgb('#e5d6bc');
const MED_MARBLE = rgb('#ece6dc');
const MED_WHITEWASH = rgb('#eae5da');
const MED_SANDSTONE = rgb('#d9c19a');
const MED_OCHRE = rgb('#e2b674');
const MED_SIENNA = rgb('#d48e5b');
const MED_SALMON = rgb('#dc9e82');
const MED_VENETIAN_ROSE = rgb('#cf8574');
const MED_VELASCA_STONE = rgb('#d7b19c');
const MED_TERRACOTTA = rgb('#be6140');
const MED_TERRACOTTA_LIGHT = rgb('#cf7550');
const MED_BRICK_WARM = rgb('#b96348');
const MED_COBALT = rgb('#265ea8');
const MED_AZURE_GLASS = rgb('#578db0');
const MED_COPPER_VERDIGRIS = rgb('#589984');
const MED_CYPRESS = rgb('#35613c');
const MED_OLIVE_GREEN = rgb('#48754b');
const MED_SHUTTER_GREEN = rgb('#3f6b53');
const MED_TIMBER = rgb('#60402b');
const MED_GOLD = rgb('#d9b24c');
const MED_PAVING = rgb('#cfc3ae');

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

/** Bright limestone-framed green terrace / sky-loggia separating cleanly from terrain grass. */
function emitFramedTerrace(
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
  const th = Math.max(0.018, Math.min(0.030, Math.min(u1 - u0, v1 - v0) * 0.11));
  emitParapetFrame(f, u0, v0, u1, v1, y, parapetH, th, frameCol);
  const iu0 = u0 + th + 0.003;
  const iu1 = u1 - th - 0.003;
  const iv0 = v0 + th + 0.003;
  const iv1 = v1 - th - 0.003;
  if (iu1 > iu0 + 0.02 && iv1 > iv0 + 0.02) {
    f.rbox(f.b.s, iu0, iv0, iu1, iv1, y + 0.002, Math.max(0.008, parapetH * 0.45), greenCol);
  }
}

/** Slim Tuscan cypress accent spire inside a stone planter (kept in core or near cleanly). */
function emitCypressPlanter(f: Frame, u: number, v: number, y: number, h: number, stone: RGB, foliage: RGB): void {
  const rPlanter = Math.max(0.020, Math.min(0.032, h * 0.16));
  f.box(f.b.s, u, y, v, rPlanter * 2.1, 0.026, rPlanter * 2.1, stone);
  f.cyl(f.b.s, u, y + 0.028, v, rPlanter * 0.35, 0.016, MED_TIMBER, 6);
  f.cyl(f.b.s, u, y + 0.042, v, rPlanter * 0.78, h * 0.45, foliage, 7, rPlanter * 0.62);
  f.cyl(f.b.s, u, y + 0.042 + h * 0.45 + 0.002, v, rPlanter * 0.60, h * 0.55, shade(foliage, 1.07), 7, 0.003);
}

/** Add near-detail painted Mediterranean shutters flanking windows on +/-v walls. */
function emitMedShutters(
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

/** Watertight terracotta sloped setback skirt around a rectangular step (uses non-degenerate quads). */
function emitTerracottaSkirt(
  f: Frame,
  u0Out: number,
  v0Out: number,
  u1Out: number,
  v1Out: number,
  u0In: number,
  v0In: number,
  u1In: number,
  v1In: number,
  y0: number,
  y1: number,
  col: RGB
): void {
  const outer = rectRing(u0Out, v0Out, u1Out, v1Out);
  const inner = rectRing(u0In, v0In, u1In, v1In);
  emitLoft(f, f.b.s, outer, inner, y0, y1, col, shade(col, 0.92), 0, false);
}

// ============================================================================
// D1 — LOW DENSITY (4 BUILDERS)
// ============================================================================

/**
 * 1. Tuscan Terracotta & Cypress Villa
 * Warm ochre stucco villa with stone ground loggia, green painted shutters,
 * terracotta hipped roof & slim dark-green Tuscan cypresses flanking the front terrace!
 */
export function buildMedTuscanVilla(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const ochre = wc(MED_OCHRE);
  const stone = wc(MED_TRAVERTINE);
  const terra = wc(MED_TERRACOTTA);
  const shutter = wc(MED_SHUTTER_GREEN);
  const cypress = wc(MED_CYPRESS);

  safePad(lot, wc(MED_PAVING));

  // Leave a sunny stone forecourt strip for the loggia and flanking cypress planters
  const forecourt = Math.min(0.11, d * 0.14);
  const bu0 = u0 + 0.020;
  const bu1 = u1 - 0.020;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - forecourt;
  const logDepth = Math.min(0.068, (bv1 - bv0) * 0.16);
  const gH = FLOOR_H * 0.92;

  // Ground story behind stone loggia + upper story spanning full villa footprint
  f.rbox(s, bu0, bv0, bu1, bv1 - logDepth - 0.003, 0.012, gH, ochre);
  const logBays = Math.max(2, Math.min(4, Math.round((bu1 - bu0) / 0.20)));
  const winGlass = dayGlassTint(P.winDay, WARM_LIT, on, 0.15);
  for (let i = 0; i < logBays; i++) {
    const cu = bu0 + ((i + 0.5) / logBays) * (bu1 - bu0);
    f.box(f.b.g, cu, 0.026, bv1 - logDepth, ((bu1 - bu0) / logBays) * 0.50, gH * 0.62, 0.005, winGlass, {
      e: on ? 0.58 : 0,
    });
  }
  const yLogTop = arcadeFront(f, bu0, bu1, bv1 - logDepth, 0.012, gH, logDepth, logBays, stone, shade(stone, 1.04));

  // Upper ochre stucco story
  const yUp = yLogTop + 0.003;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    yUp,
    1,
    { wall: ochre, trim: stone, roof: terra, lit: boarded ? 0 : lit, boarded, floorH: FLOOR_H * 0.90, parapet: false, clutter: false, entrance: false },
    seed + 11
  );
  emitMedShutters(f, bu0, bu1, bv1, 1, yUp + 0.020, yUp + FLOOR_H * 0.72, Math.max(2, logBays), shutter);
  emitMedShutters(f, bu0, bu1, bv0, -1, yUp + 0.020, yUp + FLOOR_H * 0.72, Math.max(2, logBays), shutter);

  // Overhanging terracotta hip roof + stone chimney
  const roofH = Math.max(0.075, Math.min(0.115, Math.min(w, d) * 0.13));
  const yRoofTop = pitchedRoof(f, bu0, bv0, bu1, bv1, yTop + 0.004, roofH, terra, {
    kind: 'hip',
    overhang: 0.018,
    lit: 0,
    seed: seed + 17,
    trim: stone,
  });
  chimneyStack(f, bu0 + (bu1 - bu0) * 0.25, (bv0 + bv1) * 0.5, yRoofTop - 0.03, 0.044, stone);

  // Twin slim Tuscan cypress trees in limestone planters flanking the front loggia
  const cypV = Math.min(v1 - 0.026, bv1 + forecourt * 0.52);
  emitCypressPlanter(f, bu0 + 0.026, cypV, 0.012, 0.18, stone, cypress);
  emitCypressPlanter(f, bu1 - 0.026, cypV, 0.012, 0.19, stone, cypress);
  medGarden(lot);
  climber(f, { side: 1, plane: bu1, half: (bv1 - bv0) / 2 }, -(bv1 - 0.1), yTop - 0.008);
}

/**
 * 2. Whitewashed Cycladic Blue-Dome House
 * Crisp Aegean whitewashed stepped cubic volumes, cobalt-blue dome cap,
 * cobalt window shutters & warm glowing doorway!
 */
export function buildMedCycladicHouse(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, wc } = m;
  const s = f.b.s;

  const white = wc(MED_WHITEWASH);
  const shadowWhite = wc(shade(MED_WHITEWASH, 0.94));
  const cobalt = wc(MED_COBALT);
  const glass = dayGlassTint(rgb('#385775'), WARM_LIT, on, 0.15);

  safePad(lot, wc(MED_TRAVERTINE));

  const bu0 = u0 + 0.018;
  const bu1 = u1 - 0.018;
  const bv0 = v0 + 0.018;
  const bv1 = v1 - 0.022;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Main ground whitewashed cube + lower stepped front sun terrace cube
  const hMain = FLOOR_H * 1.85;
  const splitV = bv0 + bd * 0.64;
  f.rbox(s, bu0, bv0, bu1, splitV, 0.012, hMain, white, { top: shadowWhite });
  const hFront = FLOOR_H * 1.15;
  f.rbox(s, bu0 + bw * 0.06, splitV + 0.004, bu1 - bw * 0.14, bv1, 0.012, hFront, shade(white, 0.99), { top: shadowWhite });

  // Soft whitewashed parapet caps on both stepped cubes
  emitParapetFrame(f, bu0, bv0, bu1, splitV, 0.012 + hMain + 0.002, 0.020, 0.016, white);
  emitParapetFrame(f, bu0 + bw * 0.06, splitV + 0.004, bu1 - bw * 0.14, bv1, 0.012 + hFront + 0.002, 0.018, 0.014, white);

  // Exterior whitewashed Cycladic stair blocks climbing along right flank
  const stU0 = bu1 - bw * 0.13;
  const stU1 = bu1 - 0.004;
  for (let k = 0; k < 4; k++) {
    const sv0 = splitV + 0.010 + k * ((bv1 - splitV - 0.02) / 4);
    const sv1 = sv0 + (bv1 - splitV - 0.02) / 4 - 0.003;
    f.rbox(s, stU0, sv0, stU1, sv1, 0.012, hFront * (1 - k * 0.22), white);
  }

  // Cobalt-blue door & shuttered windows with warm evening glow
  const fMidU = (bu0 + bw * 0.06 + bu1 - bw * 0.14) * 0.5;
  f.box(s, fMidU - bw * 0.14, 0.014, bv1 + 0.005, 0.048, hFront * 0.68, 0.008, cobalt);
  // Lit glazed Cycladic windows on front cube & upper rear cube (varied e avoids all-or-nothing coin flip)
  f.box(f.b.g, fMidU + bw * 0.12, 0.044, bv1 + 0.006, 0.050, 0.048, 0.005, glass, { e: on ? 0.82 : 0 });
  detail(f, () => {
    f.box(s, fMidU + bw * 0.12 - 0.034, 0.044, bv1 + 0.008, 0.016, 0.048, 0.005, cobalt);
    f.box(s, fMidU + bw * 0.12 + 0.034, 0.044, bv1 + 0.008, 0.016, 0.048, 0.005, cobalt);
  });

  // Upper story windows facing +v over the terrace and on +/-u
  const upY = 0.012 + hFront + 0.026;
  const upU = [bu0 + bw * 0.26, bu0 + bw * 0.74];
  for (let wi = 0; wi < upU.length; wi++) {
    const wu = upU[wi];
    f.box(f.b.g, wu, upY, splitV + 0.005, 0.046, 0.042, 0.005, glass, { e: on ? 0.64 + wi * 0.16 : 0 });
    detail(f, () => {
      f.box(s, wu - 0.030, upY, splitV + 0.007, 0.014, 0.042, 0.004, cobalt);
      f.box(s, wu + 0.030, upY, splitV + 0.007, 0.014, 0.042, 0.004, cobalt);
    });
  }
  f.box(f.b.g, bu0 - 0.005, 0.06, (bv0 + splitV) * 0.5, 0.005, 0.048, 0.056, glass, { e: on ? 0.58 : 0 });
  f.box(f.b.g, bu1 + 0.005, 0.06, (bv0 + splitV) * 0.5, 0.005, 0.048, 0.056, glass, { e: on ? 0.72 : 0 });

  // Signature Cycladic whitewashed drum + iconic cobalt-blue Aegean dome cap!
  const domeR = Math.max(0.068, Math.min(0.135, Math.min(bw, splitV - bv0) * 0.32));
  const domeU = bu0 + bw * 0.44;
  const domeV = (bv0 + splitV) * 0.5;
  const yDrum = 0.012 + hMain + 0.003;
  const drumH = 0.048;
  f.cyl(s, domeU, yDrum, domeV, domeR * 1.04, drumH, white, 12);
  // Subtle ring of tiny arched drum windows
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    f.face(
      f.b.g,
      domeU + ca * domeR * 1.04,
      domeV + sa * domeR * 1.04,
      ca,
      sa,
      -0.011,
      0.011,
      yDrum + 0.010,
      yDrum + drumH - 0.010,
      glass,
      on ? 0.60 : 0,
      0.004
    );
  }
  f.cyl(s, domeU, yDrum + drumH + 0.002, domeV, domeR * 1.09, 0.010, white, 12);
  f.dome(s, domeU, yDrum + drumH + 0.014, domeV, domeR, boarded ? shade(cobalt, 0.72) : cobalt, 12, 5, 0.92);
  // White cross/finial atop the Aegean dome
  const yPeak = yDrum + drumH + 0.014 + domeR * 0.92;
  f.cyl(s, domeU, yPeak - 0.002, domeV, 0.006, 0.026, white, 6);
  medGarden(lot, rgb('#2b63b0'));
  climber(f, { side: 1, plane: bu1, half: (bv1 - bv0) / 2 }, -(bv1 - 0.1), hFront - 0.008);
}

/**
 * 3. Ochre Stucco Pergola Osteria
 * Warm burnt-sienna stucco corner osteria with timber vine-pergola patio terrace,
 * terracotta gable roof, warm glazed dining windows & glowing hanging osteria lantern!
 */
export function buildMedOsteriaCorner(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const sienna = wc(MED_SIENNA);
  const stone = wc(MED_TRAVERTINE);
  const terra = wc(MED_TERRACOTTA);
  const timber = wc(MED_TIMBER);
  const vine = wc(MED_OLIVE_GREEN);

  safePad(lot, wc(MED_PAVING));

  // Set back the front (+v) wall to create a cozy timber vine-pergola dining terrace
  const pergD = Math.min(0.16, d * 0.24);
  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - pergD;

  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    2,
    {
      wall: sienna,
      trim: stone,
      roof: terra,
      lit: boarded ? 0 : lit,
      boarded,
      floorH: FLOOR_H * 0.90,
      parapet: false,
      clutter: false,
      entrance: false,
    },
    seed + 19
  );

  // Warm backlit osteria ground-floor storefront glass facing the pergola terrace
  const shopGlass = dayGlassTint(P.winDay, AMBER_LIT, on, 0.14);
  const gWinW = (bu1 - bu0) * 0.72;
  f.box(f.b.g, 0, 0.028, bv1 + 0.006, gWinW, FLOOR_H * 0.68, 0.005, shopGlass, { e: on ? 0.158 : 0 });

  // Timber vine-pergola framing the front patio terrace (zero coplanar overlap with front wall!)
  const pY = 0.012 + FLOOR_H * 0.96;
  const pV0 = bv1 + 0.006;
  const pV1 = v1 - 0.018;
  const pCols = Math.max(3, Math.round((bu1 - bu0) / 0.22));
  for (let i = 0; i <= pCols; i++) {
    const pu = bu0 + 0.014 + (i / pCols) * (bu1 - bu0 - 0.028);
    f.box(s, pu, 0.012, pV1 - 0.008, 0.014, pY - 0.012, 0.014, timber);
  }
  // Longitudinal pergola beam + transverse timber rafters + lush vine canopy slats
  f.rbox(s, bu0 + 0.006, pV1 - 0.016, bu1 - 0.006, pV1, pY, 0.014, timber);
  const rafters = Math.max(4, Math.round((bu1 - bu0) / 0.11));
  for (let i = 0; i <= rafters; i++) {
    const ru = bu0 + 0.012 + (i / rafters) * (bu1 - bu0 - 0.024);
    f.rbox(s, ru - 0.005, pV0, ru + 0.005, pV1 - 0.002, pY + 0.016, 0.008, shade(timber, 1.08));
  }
  // Vine leaf clusters perched cleanly on top of the timber pergola
  if (!boarded) {
    f.rbox(s, bu0 + 0.024, pV0 + 0.012, bu1 - 0.024, pV1 - 0.016, pY + 0.026, 0.014, vine);
  }

  // Hanging warm osteria lantern beneath the pergola (strictly off when !on)
  if (on) {
    f.cyl(f.b.e, 0, pY - 0.026, (pV0 + pV1) * 0.5, 0.012, 0.020, AMBER_LIT, 6, 0.010, AMBER_LIT, 1.25);
  } else {
    f.cyl(f.b.g, 0, pY - 0.026, (pV0 + pV1) * 0.5, 0.012, 0.020, P.winDay, 6, 0.010);
  }

  // Terracotta gable roof & stone kitchen chimney
  const roofH = Math.max(0.080, Math.min(0.125, Math.min(w, d) * 0.14));
  const yPeak = pitchedRoof(f, bu0, bv0, bu1, bv1, yTop + 0.004, roofH, terra, {
    kind: 'gable',
    overhang: 0.016,
    lit: 0,
    seed: seed + 29,
    trim: stone,
  });
  chimneyStack(f, bu1 - (bu1 - bu0) * 0.24, (bv0 + bv1) * 0.5, yPeak - 0.032, 0.044, stone);
  medGarden(lot, rgb('#2b63b0'));
  climber(f, { side: 1, plane: bu1, half: (bv1 - bv0) / 2 }, -(bv1 - 0.11), yTop - 0.008);
}

/**
 * 4. Barcelona Terracotta-Balcony Townhouse
 * Warm salmon-stone Catalan townhouse with wrought-iron balconies, terracotta flower boxes,
 * scalloped Modernista stone front parapet & terracotta tiled roof!
 */
export function buildMedCatalanTownhouse(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, lit, wc, seed } = m;
  const s = f.b.s;

  const salmon = wc(MED_SALMON);
  const cream = wc(MED_TRAVERTINE);
  const terra = wc(MED_TERRACOTTA);
  const cobalt = wc(MED_COBALT);

  safePad(lot, wc(MED_PAVING));

  const bu0 = u0 + 0.018;
  const bu1 = u1 - 0.018;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.036; // space for wrought-iron Catalan balconies
  const bw = bu1 - bu0;

  const fh = FLOOR_H * 0.80;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    3,
    {
      wall: salmon,
      trim: cream,
      roof: terra,
      lit: boarded ? 0 : lit,
      boarded,
      floorH: fh,
      parapet: false,
      clutter: false,
    },
    seed + 31
  );

  // Wrought-iron Barcelona balconies on floors 2 and 3 + tiny terracotta flower boxes in detail()
  for (const fl of [1, 2]) {
    const by = 0.012 + fl * fh + 0.006;
    balconyRow(f, bu0 + 0.018, bu1 - 0.018, bv1, by, 0.024, cream, IRON_DARK, true, 0);
    detail(f, () => {
      const boxes = Math.max(2, Math.round(bw / 0.22));
      for (let i = 0; i < boxes; i++) {
        const cu = bu0 + 0.04 + ((i + 0.5) / boxes) * (bw - 0.08);
        f.box(s, cu, by + 0.007, bv1 + 0.014, 0.032, 0.012, 0.010, terra);
      }
    });
  }

  // Moulded stone cornice + scalloped Catalan Modernista stepped crown parapet with cobalt tile inlays!
  const yCorn = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.003, cream, 0.014, 0.014);
  const py = yCorn + 0.002;
  f.rbox(s, bu0, bv1 - 0.020, bu1, bv1, py, 0.028, cream);
  // Central scalloped Modernista crest rising cleanly above front parapet
  f.box(s, 0, py + 0.030, bv1 - 0.010, bw * 0.42, 0.030, 0.020, cream);
  f.box(s, 0, py + 0.062, bv1 - 0.010, bw * 0.20, 0.022, 0.020, shade(cream, 1.04));
  // Glazed cobalt-blue Catalan ceramic medallion accent on the crest
  f.box(s, 0, py + 0.036, bv1 + 0.004, Math.min(0.056, bw * 0.14), 0.018, 0.006, cobalt);

  // Warm terracotta pitched roof nestled cleanly behind the front parapet
  const roofH = Math.max(0.070, Math.min(0.115, (bv1 - bv0) * 0.14));
  f.hip(s, 0, py + 0.002, (bv0 + bv1 - 0.024) * 0.5, bw - 0.012, bv1 - bv0 - 0.028, roofH, terra);
  medGarden(lot, rgb('#2b63b0'));
  climber(f, { side: 1, plane: bu1, half: (bv1 - bv0) / 2 }, -(bv1 - 0.1), yTop - 0.008);
}

// ============================================================================
// D2 — MEDIUM DENSITY (6 BUILDERS)
// ============================================================================

/**
 * 5. Florentine Rusticated Stone Palazzo
 * Heavy rusticated sandstone base, arched ground loggia, rhythmic Renaissance upper stories,
 * bold overhanging stone cornice & low terracotta hip roof.
 */
export function buildMedPalazzoLoggia(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const rustStone = wc(shade(MED_SANDSTONE, 0.90));
  const upperStone = wc(MED_LIMESTONE);
  const trim = wc(MED_TRAVERTINE);
  const terra = wc(MED_TERRACOTTA);

  safePad(lot, wc(MED_PAVING));

  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.016;
  const arcDepth = Math.min(0.088, (bv1 - bv0) * 0.16);
  const gH = FLOOR_H * 1.30;

  // Rusticated base recessed behind arched Florentine ground loggia
  f.rbox(s, bu0, bv0, bu1, bv1 - arcDepth - 0.003, 0.012, gH, rustStone);
  const bays = Math.max(3, Math.min(6, Math.round((bu1 - bu0) / 0.18)));
  const glass = dayGlassTint(P.winDay, WARM_LIT, on, 0.14);
  for (let i = 0; i < bays; i++) {
    const cu = bu0 + ((i + 0.5) / bays) * (bu1 - bu0);
    f.box(f.b.g, cu, 0.028, bv1 - arcDepth, ((bu1 - bu0) / bays) * 0.56, gH * 0.64, 0.005, glass, {
      e: on ? 0.158 : 0,
    });
  }
  const yArc = arcadeFront(f, bu0, bu1, bv1 - arcDepth, 0.012, gH, arcDepth, bays, rustStone, trim);

  // Horizontal rustication bands on the side flanks of the base (near-detail)
  detail(f, () => {
    for (let k = 1; k <= 3; k++) {
      const ry = 0.012 + (k / 4) * gH;
      f.box(s, bu0 - 0.005, ry, (bv0 + bv1 - arcDepth) * 0.5, 0.008, 0.012, bv1 - arcDepth - bv0 - 0.01, shade(rustStone, 0.92));
      f.box(s, bu1 + 0.005, ry, (bv0 + bv1 - arcDepth) * 0.5, 0.008, 0.012, bv1 - arcDepth - bv0 - 0.01, shade(rustStone, 0.92));
    }
  });

  // 3 rhythmic Renaissance piano-nobile upper stories with string courses
  const upperFl = clampFloorCount(lot, 3, 3);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    yArc + 0.003,
    upperFl,
    {
      wall: upperStone,
      trim,
      roof: terra,
      lit: boarded ? 0 : lit,
      boarded,
      bands: true,
      parapet: false,
      clutter: false,
      entrance: false,
    },
    seed + 43
  );

  // Bold overhanging Florentine Renaissance bracketed cornice!
  const yC1 = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.003, shade(trim, 0.96), 0.018, 0.016);
  const yC2 = cornice(f, bu0, bv0, bu1, bv1, yC1 + 0.002, trim, 0.032, 0.018);

  // Low Florentine terracotta hipped roof
  const roofH = Math.max(0.085, Math.min(0.145, Math.min(w, d) * 0.14));
  f.hip(s, (bu0 + bu1) * 0.5, yC2 + 0.003, (bv0 + bv1) * 0.5, bu1 - bu0 + 0.020, bv1 - bv0 + 0.020, roofH, terra);
  medGarden(lot);
  climber(f, { side: 1, plane: bu1, half: (bv1 - bv0) / 2 }, -(bv1 - 0.12), yTop - 0.008);
}

/**
 * 6. Venetian Arched-Loggia Canal Block
 * Rose-terracotta Venetian palazzo with central clustered white-marble loggia bays,
 * crenellated marble roofline parapet, terracotta roof & flared Venetian funnel chimneys!
 */
export function buildMedVenetianCanalHouse(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const rose = wc(MED_VENETIAN_ROSE);
  const marble = wc(MED_MARBLE);
  const terra = wc(MED_TERRACOTTA);
  const glass = dayGlassTint(rgb('#3c5569'), WARM_LIT, on, 0.15);

  safePad(lot, wc(MED_PAVING));

  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.028;
  const bw = bu1 - bu0;

  // White Istrian-stone water-level plinth + 4 rose-terracotta Venetian stories
  const floors = clampFloorCount(lot, 4, 4);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    floors,
    {
      wall: rose,
      trim: marble,
      roof: terra,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      clutter: false,
      bands: true,
    },
    seed + 27
  );

  // Signature central clustered white-marble Venetian loggia spanning floors 2..4!
  const logW = Math.min(0.42, bw * 0.50);
  const logY0 = 0.012 + FLOOR_H;
  const logH = (floors - 1) * FLOOR_H;
  // White marble loggia surround frame proud of the rose facade (+0.008)
  f.box(s, 0, logY0, bv1 + 0.007, logW + 0.026, logH, 0.010, marble);
  // Shimmering Venetian loggia glass bays recessed slightly inside the marble colonnade
  const cols = 4;
  for (let fl = 0; fl < floors - 1; fl++) {
    const fy = logY0 + fl * FLOOR_H + 0.018;
    const fh = FLOOR_H * 0.64;
    f.box(f.b.g, 0, fy, bv1 + 0.014, logW - 0.012, fh, 0.004, glass, { e: on ? 0.58 + fl * 0.11 : 0 });
    // Slender marble loggia colonnettes separating the clustered arches (proud at +0.018)
    for (let c = 0; c <= cols; c++) {
      const cu = -logW * 0.5 + (c / cols) * logW;
      f.cyl(s, cu, fy - 0.004, bv1 + 0.018, 0.0055, fh + 0.008, shade(marble, 1.04), 6);
    }
    // Marble floor balcony balustrade
    f.box(s, 0, logY0 + fl * FLOOR_H, bv1 + 0.018, logW + 0.020, 0.016, 0.010, shade(marble, 0.96));
  }

  // Moulded marble cornice + Venetian crenellated merlon crest along the street front!
  const yCorn = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.003, marble, 0.014, 0.014);
  const merlY = yCorn + 0.002;
  const nMerl = Math.max(4, Math.min(8, Math.round(bw / 0.11)));
  for (let i = 0; i < nMerl; i++) {
    const mu = bu0 + ((i + 0.5) / nMerl) * bw;
    f.box(s, mu, merlY, bv1 - 0.006, (bw / nMerl) * 0.48, 0.026, 0.014, marble);
  }

  // Terracotta hip roof + iconic flared Venetian funnel chimneys (inverted frustum topR > r!)
  const roofH = Math.max(0.08, Math.min(0.13, (bv1 - bv0) * 0.14));
  f.hip(s, 0, merlY + 0.002, (bv0 + bv1 - 0.018) * 0.5, bw - 0.010, bv1 - bv0 - 0.024, roofH, terra);
  for (const cu of [bu0 + bw * 0.22, bu1 - bw * 0.22]) {
    const cv = (bv0 + bv1) * 0.5;
    const chY = merlY + roofH * 0.55;
    f.cyl(s, cu, chY, cv, 0.014, 0.048, rose, 8, 0.014);
    // Flared Venetian terracotta funnel pot!
    f.cyl(s, cu, chY + 0.050, cv, 0.014, 0.034, terra, 8, 0.028, shade(terra, 0.85));
  }
  medGarden(lot);
  climber(f, { side: 1, plane: bu1, half: (bv1 - bv0) / 2 }, -(bv1 - 0.12), yTop * 0.8 - 0.008);
  awningStripes(f, { side: 0, plane: bv1, half: (bu1 - bu0) / 2 }, 0.08, 0.32, FLOOR_H * 0.9, rgb('#c23b3b'), rgb('#f3efe4'), 4, 0.022);
}

/**
 * 7. Roman Travertine Courtyard Insula
 * U-shaped warm travertine & Roman brick courtyard apartment enclosing a sunny inner court
 * with a central travertine fountain & warm terracotta pitched roofs!
 */
export function buildMedRomanInsula(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, lit, wc, seed } = m;
  const s = f.b.s;

  const trav = wc(MED_TRAVERTINE);
  const brick = wc(MED_BRICK_WARM);
  const terra = wc(MED_TERRACOTTA);
  const water = wc(rgb('#4ea4c4'));

  safePad(lot, wc(MED_PAVING));

  const bu0 = u0 + 0.014;
  const bu1 = u1 - 0.014;
  const bv0 = v0 + 0.014;
  const bv1 = v1 - 0.014;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  const rearD = Math.max(0.24, bd * 0.40);
  const wingW = Math.max(0.18, bw * 0.28);
  const rearV1 = bv0 + rearD;
  const wingV0 = rearV1 + 0.004;

  const rearFl = clampFloorCount(lot, 4, 4);
  const sideFl = clampFloorCount(lot, 3, 3);

  const yRear = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    rearV1,
    0.012,
    rearFl,
    { wall: trav, trim: brick, roof: terra, lit: boarded ? 0 : lit, boarded, bands: true, parapet: false, clutter: false, entrance: false },
    seed + 9
  );
  const yLeft = windowedBlock(
    f,
    bu0,
    wingV0,
    bu0 + wingW,
    bv1,
    0.012,
    sideFl,
    { wall: shade(trav, 0.97), trim: brick, roof: terra, lit: boarded ? 0 : lit, boarded, bands: true, parapet: false, clutter: false },
    seed + 23
  );
  const yRight = windowedBlock(
    f,
    bu1 - wingW,
    wingV0,
    bu1,
    bv1,
    0.012,
    sideFl,
    { wall: shade(trav, 0.97), trim: brick, roof: terra, lit: boarded ? 0 : lit, boarded, bands: true, parapet: false, clutter: false },
    seed + 37
  );

  // Warm terracotta hip roofs crowning all 3 wings of the Roman insula
  f.hip(s, (bu0 + bu1) * 0.5, yRear + 0.004, (bv0 + rearV1) * 0.5, bw + 0.012, rearD + 0.012, 0.095, terra);
  f.hip(s, bu0 + wingW * 0.5, yLeft + 0.004, (wingV0 + bv1) * 0.5, wingW + 0.010, bv1 - wingV0 + 0.010, 0.075, terra);
  f.hip(s, bu1 - wingW * 0.5, yRight + 0.004, (wingV0 + bv1) * 0.5, wingW + 0.010, bv1 - wingV0 + 0.010, 0.075, terra);

  // Sunlit Roman courtyard stone entry wall + central travertine fountain basin
  const cU0 = bu0 + wingW + 0.006;
  const cU1 = bu1 - wingW - 0.006;
  if (cU1 - cU0 > 0.16) {
    const cu = (cU0 + cU1) * 0.5;
    const cv = (wingV0 + bv1) * 0.5;
    const fR = Math.min(0.085, (cU1 - cU0) * 0.30, (bv1 - wingV0) * 0.28);
    f.cyl(s, cu, 0.012, cv, fR, 0.022, trav, 10);
    f.cyl(f.b.g, cu, 0.036, cv, fR * 0.80, 0.006, water, 10);
    f.cyl(s, cu, 0.044, cv, fR * 0.22, 0.044, shade(trav, 1.05), 8);
    // Low travertine portal piers at the courtyard street entrance
    f.box(s, cU0 + 0.016, 0.012, bv1 - 0.014, 0.024, 0.068, 0.024, trav);
    f.box(s, cU1 - 0.016, 0.012, bv1 - 0.014, 0.024, 0.068, 0.024, trav);
  }
  medGarden(lot);
  climber(f, { side: 1, plane: bu1, half: (bv1 - bv0) / 2 }, -(bv1 - 0.1), yRight * 0.8 - 0.008);
}

/**
 * 8. Andalusian Tiled-Patio Mansion Block (Seville)
 * Cream limewash mansion with warm ochre pilasters, vibrant azulejo-blue glazed tile cornice stripe,
 * terracotta parapet & asymmetrical colonnaded rooftop mirador tower!
 */
export function buildMedSevillePatioBlock(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const lime = wc(MED_WHITEWASH);
  const ochre = wc(MED_OCHRE);
  const cobalt = wc(MED_COBALT);
  const terra = wc(MED_TERRACOTTA);
  const glass = dayGlassTint(P.winDay, WARM_LIT, on, 0.15);

  safePad(lot, wc(MED_PAVING));

  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.018;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  const floors = clampFloorCount(lot, 3, 3);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    floors,
    { wall: lime, trim: ochre, roof: terra, lit: boarded ? 0 : lit, boarded, parapet: false, clutter: false },
    seed + 41
  );

  // Golden-ochre Andalusian corner pilasters framing the bright limewash facade (proud at +0.008, clear of windows and cornice)
  const wallH = Math.max(0.06, yTop - 0.036);
  for (const cu of [bu0 + 0.008, bu1 - 0.008]) {
    for (const cv of [bv0 + 0.008, bv1 - 0.008]) {
      f.box(s, cu, 0.014, cv, 0.032, wallH, 0.032, ochre);
    }
  }

  // Vibrant azulejo-blue glazed ceramic cornice stripe wrapping all four sides cleanly!
  cornice(f, bu0, bv0, bu1, bv1, yTop - 0.018, cobalt, 0.008, 0.016);
  const yCorn = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.003, ochre, 0.016, 0.014);
  emitParapetFrame(f, bu0, bv0, bu1, bv1, yCorn + 0.002, 0.026, 0.018, terra);

  // Terracotta hipped roof slopes framing an upper mirador deck
  const mirW = Math.max(0.18, Math.min(0.32, bw * 0.34));
  const mirD = Math.max(0.18, Math.min(0.32, bd * 0.34));
  const mirU0 = bu1 - mirW - 0.022;
  const mirU1 = bu1 - 0.022;
  const mirV0 = bv0 + 0.022;
  const mirV1 = bv0 + mirD + 0.022;

  // Low terracotta roof over the main block
  f.rbox(s, bu0 + 0.022, bv0 + 0.022, bu1 - 0.022, bv1 - 0.022, yTop + 0.019, 0.012, shade(terra, 0.92));

  // Asymmetrical Andalusian rooftop Mirador watchtower (open colonnaded loggia + glazed cobalt-and-terracotta pyramid!)
  const mirBaseY = yTop + 0.033;
  const mirH = Math.max(0.14, FLOOR_H * 1.45);
  // Corner piers of the mirador loggia
  for (const mu of [mirU0 + 0.014, mirU1 - 0.014]) {
    for (const mv of [mirV0 + 0.014, mirV1 - 0.014]) {
      f.box(s, mu, mirBaseY, mv, 0.026, mirH, 0.026, ochre);
    }
  }
  // Recessed glowing inner mirador sanctuary core (opaque ochre roof cap on f.b.s with capE = 0!)
  const mirRing = rectRing(mirU0 + 0.030, mirV0 + 0.030, mirU1 - 0.030, mirV1 - 0.030);
  emitLoft(f, f.b.g, mirRing, mirRing, mirBaseY + 0.010, mirBaseY + mirH - 0.012, glass, ochre, on ? 0.62 : 0, true, 0);
  // Azulejo blue frieze band + terracotta & cobalt glazed pyramid roof
  f.rbox(s, mirU0 - 0.004, mirV0 - 0.004, mirU1 + 0.004, mirV1 + 0.004, mirBaseY + mirH + 0.002, 0.016, cobalt);
  const pyrY = mirBaseY + mirH + 0.020;
  f.hip(s, (mirU0 + mirU1) * 0.5, pyrY, (mirV0 + mirV1) * 0.5, mirW + 0.024, mirD + 0.024, 0.095, terra);
  f.cyl(f.b.m, (mirU0 + mirU1) * 0.5, pyrY + 0.094, (mirV0 + mirV1) * 0.5, 0.006, 0.028, MED_GOLD, 6, 0.003);
  medGarden(lot, rgb('#2b63b0'));
  climber(f, { side: 1, plane: bu1, half: (bv1 - bv0) / 2 }, -(bv1 - 0.12), yTop * 0.85 - 0.008);
  awningStripes(f, { side: 0, plane: bv1, half: (bu1 - bu0) / 2 }, -0.3, -0.06, FLOOR_H * 0.9, rgb('#2f6f9f'), rgb('#f3efe4'), 4, 0.04);
}

/**
 * 9. Limestone Colonnade Market Gallery
 * Grand neoclassical travertine market hall with pedimented colonnade portico front,
 * classical roof balustrade & long vaulted ribbed-glass skylight barrel roof!
 */
export function buildMedNeoclassicArcade(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const met = f.b.m;

  const trav = wc(MED_TRAVERTINE);
  const marble = wc(MED_MARBLE);
  const bronze = wc(rgb('#5c4f41'));
  const skyGlass = dayGlassTint(rgb('#75a0be'), WARM_LIT, on, 0.16);

  safePad(lot, wc(MED_PAVING));

  // Set back front slightly so classical portico steps & pediment stay strictly inside lot bounds
  const portDepth = Math.min(0.11, (v1 - v0) * 0.18);
  const bu0 = u0 + 0.018;
  const bu1 = u1 - 0.018;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - portDepth - 0.024;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Main 3-story neoclassical travertine gallery hall
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    3,
    {
      wall: trav,
      trim: marble,
      roof: shade(trav, 0.90),
      lit: boarded ? 0 : lit,
      boarded,
      office: true,
      piers: true,
      parapet: false,
      clutter: false,
      entrance: false,
    },
    seed + 53
  );

  // Grand pedimented limestone colonnade portico projecting cleanly in front of bv1!
  const pSpan = bw * 0.72;
  const pCols = Math.max(4, Math.min(6, Math.round(pSpan / 0.14)));
  portico(f, -pSpan * 0.5, pSpan * 0.5, bv1 + portDepth, portDepth - 0.004, 0.012, FLOOR_H * 2.15, pCols, marble, true, shade(trav, 0.90));

  // Classical stone cornice & balustrade parapet around roof deck
  const yCorn = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.003, marble, 0.016, 0.014);
  emitParapetFrame(f, bu0, bv0, bu1, bv1, yCorn + 0.002, 0.032, 0.020, marble);

  // Long vaulted ribbed-glass market gallery barrel skylight rising cleanly above the balustrade!
  const vU0 = bu0 + 0.034;
  const vU1 = bu1 - 0.034;
  const vV0 = bv0 + bd * 0.16;
  const vV1 = bv1 - bd * 0.16;
  const rise = Math.max(0.085, Math.min(0.15, (vV1 - vV0) * 0.36));
  const vaultY = yTop + 0.022;
  const vaultSeg = 10;
  f.barrelU(f.b.g, vU0, vU1, vV0, vV1, vaultY, rise, skyGlass, vaultSeg, on ? 0.150 : 0);
  // Opaque marble semicircular tympanum ends on f.b.s with e = 0 so marble ends never glow at night
  const vm = (vV0 + vV1) * 0.5;
  const halfV = (vV1 - vV0) * 0.5;
  for (let i = 0; i < vaultSeg; i++) {
    const a0 = (i / vaultSeg) * Math.PI;
    const a1 = ((i + 1) / vaultSeg) * Math.PI;
    const va = vm + Math.cos(a0) * halfV;
    const ya = vaultY + Math.sin(a0) * rise;
    const vb = vm + Math.cos(a1) * halfV;
    const yb = vaultY + Math.sin(a1) * rise;
    f.tri(f.b.s, [vU1, vaultY, vm], [vU1, yb, vb], [vU1, ya, va], marble, 0);
    f.tri(f.b.s, [vU0, vaultY, vm], [vU0, ya, va], [vU0, yb, vb], shade(marble, 0.94), 0);
  }
  // Bronze exterior ribs arching cleanly proud of the glass vault (near-LOD to avoid far-zoom shimmer)
  detail(f, () => {
    const nRibs = Math.max(3, Math.round((vU1 - vU0) / 0.22));
    const rv = halfV + 0.005;
    for (let r = 0; r <= nRibs; r++) {
      const ru = vU0 + (r / nRibs) * (vU1 - vU0);
      for (let k = 0; k < 6; k++) {
        const a0 = (k / 6) * Math.PI;
        const a1 = ((k + 1) / 6) * Math.PI;
        emitStrut(
          f,
          met,
          [ru, vaultY + Math.sin(a0) * (rise + 0.005), vm + Math.cos(a0) * rv],
          [ru, vaultY + Math.sin(a1) * (rise + 0.005), vm + Math.cos(a1) * rv],
          0.004,
          bronze
        );
      }
    }
  });
  medGarden(lot);
}

/**
 * 10. Tuscan Corner-Bell-Tower Residence
 * Warm sandstone villa block with terracotta hip roof, anchored by an asymmetrical
 * square stone loggia bell-tower with open marble belfry & steep terracotta pyramid roof!
 */
export function buildMedCampanileResidence(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const sand = wc(MED_SANDSTONE);
  const trav = wc(MED_TRAVERTINE);
  const terra = wc(MED_TERRACOTTA);
  const bronze = wc(rgb('#78603a'));
  const glass = dayGlassTint(P.winDay, WARM_LIT, on, 0.15);

  safePad(lot, wc(MED_PAVING));

  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.016;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Split plan cleanly: main 3-story residence block on left/rear + taller square bell tower on front-right!
  const tw = Math.max(0.20, Math.min(0.32, Math.min(bw, bd) * 0.36));
  const towerU0 = bu1 - tw;
  const towerV0 = bv1 - tw;

  // Main sandstone residence wing occupying left portion [bu0 .. towerU0 - 0.004]
  const yWing = windowedBlock(
    f,
    bu0,
    bv0,
    towerU0 - 0.004,
    bv1,
    0.012,
    3,
    { wall: sand, trim: trav, roof: terra, lit: boarded ? 0 : lit, boarded, parapet: false, clutter: false },
    seed + 13
  );
  // Rear sandstone wing behind the bell tower [towerU0 .. bu1, bv0 .. towerV0 - 0.004]
  const yRear = windowedBlock(
    f,
    towerU0,
    bv0,
    bu1,
    towerV0 - 0.004,
    0.012,
    3,
    { wall: shade(sand, 0.97), trim: trav, roof: terra, lit: boarded ? 0 : lit, boarded, parapet: false, clutter: false, entrance: false },
    seed + 29
  );
  f.hip(s, (bu0 + towerU0 - 0.004) * 0.5, yWing + 0.004, (bv0 + bv1) * 0.5, towerU0 - bu0 + 0.008, bd + 0.012, 0.085, terra);
  f.hip(s, (towerU0 + bu1) * 0.5, yRear + 0.004, (bv0 + towerV0 - 0.004) * 0.5, tw + 0.008, towerV0 - bv0 + 0.008, 0.070, terra);

  // Asymmetrical Tuscan Square Stone Bell-Tower rising ~50% higher on the front-right corner!
  const shaftH = yWing * 1.32;
  f.rbox(s, towerU0, towerV0, bu1, bv1, 0.012, shaftH, shade(sand, 1.03));
  // Narrow recessed medieval-Tuscan slit windows climbing the tower faces
  for (let lv = 0; lv < 3; lv++) {
    const wy = 0.06 + lv * (shaftH * 0.28);
    f.box(f.b.g, (towerU0 + bu1) * 0.5, wy, bv1 + 0.005, 0.022, 0.052, 0.004, glass, { e: on ? 0.56 + lv * 0.13 : 0 });
    f.box(f.b.g, bu1 + 0.005, wy, (towerV0 + bv1) * 0.5, 0.004, 0.052, 0.022, glass, { e: on ? 0.60 + lv * 0.12 : 0 });
  }
  const yBellBase = 0.012 + shaftH;
  const yCorn = cornice(f, towerU0, towerV0, bu1, bv1, yBellBase + 0.002, trav, 0.014, 0.014);

  // Open 4-corner-pier marble belfry loggia with suspended bronze bell!
  const bellH = 0.115;
  const by0 = yCorn + 0.002;
  for (const cu of [towerU0 + 0.016, bu1 - 0.016]) {
    for (const cv of [towerV0 + 0.016, bv1 - 0.016]) {
      f.box(s, cu, by0, cv, 0.028, bellH, 0.028, trav);
    }
  }
  // Suspended bronze bell inside the open belfry
  const bcu = (towerU0 + bu1) * 0.5;
  const bcv = (towerV0 + bv1) * 0.5;
  f.cyl(f.b.m, bcu, by0 + 0.026, bcv, 0.024, 0.042, bronze, 8, 0.012);
  // Warm interior belfry lantern glow (tiny core box when powered)
  if (on) {
    f.box(f.b.e, bcu, by0 + bellH - 0.024, bcv, 0.018, 0.016, 0.018, WARM_LIT, { e: 1.15 });
  }
  // Belfry entablature + steep terracotta pyramid spire!
  f.rbox(s, towerU0 - 0.006, towerV0 - 0.006, bu1 + 0.006, bv1 + 0.006, by0 + bellH + 0.002, 0.014, trav);
  f.hip(s, bcu, by0 + bellH + 0.018, bcv, tw + 0.024, tw + 0.024, 0.115, terra);
  medGarden(lot);
  climber(f, { side: 1, plane: bu1, half: (bv1 - bv0) / 2 }, -(bv1 - 0.11), yWing * 0.85 - 0.008);
}

// ============================================================================
// D3 — HIGH DENSITY / BESPOKE CLASSICAL MEDITERRANEAN TOWERS (10 BUILDERS)
// ============================================================================

/**
 * 11. Grand Venetian Limestone Campanile Tower
 * Tall square warm-brick & Istrian-limestone shaft with recessed vertical pilasters,
 * open colonnaded marble belfry loggia & steep verdigris-copper & terracotta pyramid spire!
 */
export function buildMedCampanileTower(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const brick = wc(MED_BRICK_WARM);
  const marble = wc(MED_MARBLE);
  const copper = wc(MED_COPPER_VERDIGRIS);
  const terra = wc(MED_TERRACOTTA);
  const gold = wc(MED_GOLD);

  safePad(lot, wc(MED_PAVING));
  medPlaza(lot.f, lot.hu, lot.hv);

  // Broad Istrian-marble loggetta base podium
  const podW = Math.min(w * 0.42, lot.hu - 0.03);
  const podD = Math.min(d * 0.42, lot.hv - 0.03);
  const podH = Math.max(0.14, 0.17 * heightScale);
  f.rbox(s, -podW, -podD, podW, podD, 0.012, podH, marble);

  // Tall proud square warm-brick Campanile shaft with vertical pilaster strips!
  const shW = Math.min(w * 0.30, d * 0.30, podW * 0.78);
  const shaftH = Math.max(0.86, 1.04 * heightScale);
  const yShaftTop = emitCurtainRingStack(
    f,
    (t) => rectRing(-shW * (1 - t * 0.04), -shW * (1 - t * 0.04), shW * (1 - t * 0.04), shW * (1 - t * 0.04)),
    0.012 + podH + 0.002,
    shaftH,
    Math.max(8, Math.round(10 * heightScale)),
    brick,
    boarded ? rgb('#27323c') : rgb('#3b4e5e'),
    WARM_LIT,
    on,
    seed + 7,
    marble,
    false
  );

  // Proud vertical Istrian-limestone corner piers & central Venetian pilasters along shaft
  const shTopW = shW * 0.96;
  for (const dir of [-1, 1] as const) {
    for (const frac of [-0.92, -0.32, 0.32, 0.92]) {
      emitStrut(
        f,
        s,
        [frac * shW, 0.014 + podH, dir * (shW + 0.008)],
        [frac * shTopW, yShaftTop, dir * (shTopW + 0.008)],
        0.008,
        marble
      );
      emitStrut(
        f,
        s,
        [dir * (shW + 0.008), 0.014 + podH, frac * shW],
        [dir * (shTopW + 0.008), yShaftTop, frac * shTopW],
        0.008,
        shade(marble, 0.96)
      );
    }
  }

  // Bold cantilevered marble belfry gallery deck + parapet
  const galW = shTopW * 1.12;
  f.rbox(s, -galW, -galW, galW, galW, yShaftTop + 0.003, 0.028, marble);
  const yBel = yShaftTop + 0.033;
  const belH = Math.max(0.16, 0.19 * heightScale);

  // Open colonnaded marble belfry (corner piers + slender columns + glowing inner arched glass core!)
  for (const cu of [-shTopW * 0.88, shTopW * 0.88]) {
    for (const cv of [-shTopW * 0.88, shTopW * 0.88]) {
      f.box(s, cu, yBel, cv, 0.032, belH, 0.032, marble);
    }
  }
  for (const off of [-shTopW * 0.30, shTopW * 0.30]) {
    f.cyl(s, off, yBel, shTopW * 0.88, 0.008, belH, shade(marble, 1.04), 6);
    f.cyl(s, off, yBel, -shTopW * 0.88, 0.008, belH, shade(marble, 1.04), 6);
    f.cyl(s, shTopW * 0.88, yBel, off, 0.008, belH, shade(marble, 1.04), 6);
    f.cyl(s, -shTopW * 0.88, yBel, off, 0.008, belH, shade(marble, 1.04), 6);
  }
  const belCoreRing = rectRing(-shTopW * 0.56, -shTopW * 0.56, shTopW * 0.56, shTopW * 0.56);
  emitLoft(
    f,
    f.b.g,
    belCoreRing,
    belCoreRing,
    yBel + 0.012,
    yBel + belH - 0.012,
    dayGlassTint(rgb('#4d6f8a'), AMBER_LIT, on, 0.14),
    marble,
    on ? 0.162 : 0,
    true,
    0
  );

  // Marble attic cube + steep copper-and-terracotta Venetian pyramid spire + gilded angel finial!
  const yAttic = yBel + belH + 0.003;
  const atticH = Math.max(0.08, 0.095 * heightScale);
  f.rbox(s, -galW * 0.96, -galW * 0.96, galW * 0.96, galW * 0.96, yAttic, atticH, marble);
  const ySpireBase = yAttic + atticH + 0.003;
  const spireH = Math.max(0.28, 0.34 * heightScale);
  // Lower terracotta skirt + steep verdigris-copper spire pyramid!
  const spW = galW * 0.98;
  emitTerracottaSkirt(f, -spW, -spW, spW, spW, -spW * 0.72, -spW * 0.72, spW * 0.72, spW * 0.72, ySpireBase, ySpireBase + spireH * 0.28, terra);
  f.hip(s, 0, ySpireBase + spireH * 0.28 + 0.002, 0, spW * 1.42, spW * 1.42, spireH * 0.72, copper);
  const yTip = ySpireBase + spireH + 0.004;
  f.cyl(met, 0, yTip, 0, 0.012, 0.048, gold, 8, 0.004);
  emitSpireBeacon(f, 0, 0, yTip + 0.050, 0.008, 0.022, on, RED_BEACON);
}

/**
 * 12. Colonnaded Roman Travertine Skyscraper
 * EUR-inspired monumental bright white travertine grid tower with deep rhythmic
 * colonnaded loggia tiers & classical peristyle attic crown!
 */
export function buildMedRomanTravertineTower(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const trav = wc(MED_TRAVERTINE);
  const marble = wc(MED_MARBLE);
  const glass = wc(MED_AZURE_GLASS);

  safePad(lot, wc(MED_PAVING));
  medPlaza(lot.f, lot.hu, lot.hv);

  // Monumental 3-tier stepped Roman travertine monolith
  const hw1 = Math.min(w * 0.42, lot.hu - 0.035);
  const hd1 = Math.min(d * 0.40, lot.hv - 0.035);
  const totalH = Math.max(1.24, 1.50 * heightScale);

  const emitTravertineTier = (hw: number, hd: number, y0: number, h: number, bands: number, sd: number): number => {
    const yT = emitCurtainRingStack(
      f,
      () => rectRing(-hw, -hd, hw, hd),
      y0,
      h,
      bands,
      trav,
      boarded ? rgb('#27323c') : glass,
      WARM_LIT,
      on,
      sd,
      marble,
      true
    );
    // Deep EUR-style rhythmic exterior travertine colonnade piers proud of the glazed grid (+0.011)
    const colsU = Math.max(4, Math.min(7, Math.round((hw * 2) / 0.15)));
    const colsV = Math.max(4, Math.min(7, Math.round((hd * 2) / 0.15)));
    for (let i = 0; i <= colsU; i++) {
      const pu = -hw + (i / colsU) * (hw * 2);
      f.box(s, pu, y0 + 0.002, hd + 0.010, 0.018, h - 0.004, 0.014, marble);
      f.box(s, pu, y0 + 0.002, -hd - 0.010, 0.018, h - 0.004, 0.014, shade(marble, 0.95));
    }
    for (let i = 1; i < colsV; i++) {
      const pv = -hd + (i / colsV) * (hd * 2);
      f.box(s, hw + 0.010, y0 + 0.002, pv, 0.014, h - 0.004, 0.018, shade(marble, 0.97));
      f.box(s, -hw - 0.010, y0 + 0.002, pv, 0.014, h - 0.004, 0.018, shade(marble, 0.93));
    }
    // Bold travertine entablature ledge topping the tier
    const yC = cornice(f, -hw - 0.010, -hd - 0.010, hw + 0.010, hd + 0.010, yT + 0.002, marble, 0.014, 0.018);
    return yC + 0.002;
  };

  const y1 = emitTravertineTier(hw1, hd1, 0.012, totalH * 0.42, Math.max(5, Math.round(6 * heightScale)), seed + 11);
  const y2 = emitTravertineTier(hw1 * 0.84, hd1 * 0.84, y1 + 0.002, totalH * 0.38, Math.max(5, Math.round(5 * heightScale)), seed + 29);
  const y3 = emitTravertineTier(hw1 * 0.66, hd1 * 0.66, y2 + 0.002, totalH * 0.20, 3, seed + 47);

  // Classical crowned attic balustrade + recessed skylight crown
  emitParapetFrame(f, -hw1 * 0.66, -hd1 * 0.66, hw1 * 0.66, hd1 * 0.66, y3 + 0.003, 0.036, 0.022, marble);
  emitSpireBeacon(f, 0, 0, y3 + 0.042, 0.008, 0.022, on, RED_BEACON);
}

/**
 * 13. Domed Neo-Classical Rotunda Tower
 * Octagonal/cylindrical limestone classical drum rising from a colonnaded square travertine podium
 * to a ribbed verdigris-copper dome, luminous oculus lantern & gilded finial!
 */
export function buildMedPantheonRotundaTower(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, rSafe, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const trav = wc(MED_TRAVERTINE);
  const marble = wc(MED_MARBLE);
  const copper = wc(MED_COPPER_VERDIGRIS);
  const glass = wc(MED_AZURE_GLASS);
  const gold = wc(MED_GOLD);

  safePad(lot, wc(MED_PAVING));
  medPlaza(lot.f, lot.hu, lot.hv);

  // Grand colonnaded square travertine classical podium base
  const podW = Math.min(w * 0.43, lot.hu - 0.032);
  const podD = Math.min(d * 0.43, lot.hv - 0.032);
  const podH = Math.max(0.28, 0.34 * heightScale);
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-podW, -podD, podW, podD),
    0.012,
    podH,
    3,
    trav,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 5,
    marble,
    false
  );
  // Classical corner marble pilasters & stepped podium cornice
  for (const cu of [-podW - 0.006, podW + 0.006]) {
    for (const cv of [-podD - 0.006, podD + 0.006]) {
      f.box(s, cu, 0.012, cv, 0.028, yPod - 0.010, 0.028, marble);
    }
  }
  const yPodCorn = cornice(f, -podW, -podD, podW, podD, yPod + 0.002, marble, 0.016, 0.018);

  // Tall 12-sided cylindrical classical limestone rotunda shaft
  const drumR = Math.min(rSafe * 0.78, podW * 0.80, podD * 0.80);
  const drumH = Math.max(0.72, 0.86 * heightScale);
  const yDrumStart = yPodCorn + 0.002;
  const yDrumTop = emitCurtainRingStack(
    f,
    (t) => regularRing(12, drumR * (1 - t * 0.05), drumR * (1 - t * 0.05)),
    yDrumStart,
    drumH,
    Math.max(8, Math.round(9 * heightScale)),
    trav,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 23,
    marble,
    false
  );

  // Exterior slender classical marble columns ringing the rotunda drum!
  const rTop = drumR * 0.95;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    emitStrut(
      f,
      s,
      [Math.cos(a) * (drumR + 0.012), yDrumStart + 0.004, Math.sin(a) * (drumR + 0.012)],
      [Math.cos(a) * (rTop + 0.012), yDrumTop, Math.sin(a) * (rTop + 0.012)],
      0.008,
      marble
    );
  }

  // Classical circular entablature ring + ribbed verdigris-copper dome!
  f.cyl(s, 0, yDrumTop + 0.002, 0, rTop * 1.09, 0.028, marble, 14);
  const yDome = yDrumTop + 0.032;
  const domeR = rTop * 0.98;
  const domeScale = 1.15;
  f.dome(s, 0, yDome, 0, domeR, copper, 14, 6, domeScale);

  // Sculpted bronze/copper exterior dome ribs arching cleanly to the oculus (near-LOD)
  detail(f, () => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      for (let k = 0; k < 4; k++) {
        const p0 = (k / 4) * Math.PI * 0.45;
        const p1 = ((k + 1) / 4) * Math.PI * 0.45;
        emitStrut(
          f,
          met,
          [ca * Math.cos(p0) * (domeR + 0.006), yDome + Math.sin(p0) * domeR * domeScale, sa * Math.cos(p0) * (domeR + 0.006)],
          [ca * Math.cos(p1) * (domeR + 0.006), yDome + Math.sin(p1) * domeR * domeScale, sa * Math.cos(p1) * (domeR + 0.006)],
          0.0045,
          shade(copper, 1.12)
        );
      }
    }
  });

  // Luminous oculus lantern cupola (emitLoft routes opaque marble cap onto f.b.s with capE = 0!)
  const yLantern = yDome + domeR * domeScale - 0.012;
  const lantR = domeR * 0.28;
  const lantH = Math.max(0.08, 0.095 * heightScale);
  const lantRing = regularRing(8, lantR, lantR);
  emitLoft(
    f,
    f.b.g,
    lantRing,
    lantRing,
    yLantern,
    yLantern + lantH,
    dayGlassTint(glass, AMBER_LIT, on, 0.14),
    marble,
    on ? 0.160 : 0,
    true,
    0
  );
  f.dome(s, 0, yLantern + lantH + 0.002, 0, lantR * 1.12, copper, 8, 3, 1.05);
  const yTip = yLantern + lantH + 0.004 + lantR * 1.18;
  f.cyl(met, 0, yTip, 0, 0.008, 0.065, gold, 6, 0.003);
  emitSpireBeacon(f, 0, 0, yTip + 0.068, 0.008, 0.022, on, RED_BEACON);
}

/**
 * 14. Barcelona Sculpted-Stone Modernista Tower
 * Warm honey-limestone undulating faceted 12-point organic shaft with sculpted vertical stone ribs,
 * topped by a vibrant terracotta-and-cobalt ceramic mosaic crown & twin sculpted pinnacles!
 */
export function buildMedCatalanModernista(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, rSafe, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const honey = wc(MED_LIMESTONE);
  const terra = wc(MED_TERRACOTTA);
  const cobalt = wc(MED_COBALT);
  const gold = wc(MED_GOLD);
  const glass = wc(rgb('#5c89a6'));

  safePad(lot, wc(MED_PAVING));
  medPlaza(lot.f, lot.hu, lot.hv);

  // Undulating scalloped 12-point Gaudí/Modernista organic flower-wave ring
  const rxBase = Math.min(w * 0.40, rSafe * 0.86);
  const rzBase = Math.min(d * 0.36, rSafe * 0.80);
  const modRing = (t: number, rScale = 1.0): Pt2[] => {
    const k = Math.max(0, Math.min(1, t));
    // Gentle organic swell at mid-height tapering toward crown
    const swell = (0.94 + 0.10 * Math.sin(k * Math.PI) - k * 0.12) * rScale;
    const pts: Pt2[] = [];
    for (let i = 0; i < 12; i++) {
      const a = -(i / 12) * Math.PI * 2;
      const flute = i % 2 === 0 ? 1.06 : 0.90;
      pts.push([Math.cos(a) * rxBase * swell * flute, Math.sin(a) * rzBase * swell * flute]);
    }
    return pts;
  };

  const totalH = Math.max(1.18, 1.40 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    (t) => modRing(t, 1.0),
    0.012,
    totalH,
    Math.max(10, Math.round(12 * heightScale)),
    honey,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 31,
    terra,
    false
  );

  // Sculpted honey-limestone undulating vertical ribs tracing the 6 outer lobes
  const steps = 6;
  for (let st = 0; st < steps; st++) {
    const t0 = st / steps;
    const t1 = (st + 1) / steps;
    const r0 = modRing(t0, 1.03);
    const r1 = modRing(t1, 1.03);
    const y0 = 0.014 + t0 * (yTop - 0.014);
    const y1 = 0.014 + t1 * (yTop - 0.014);
    for (let i = 0; i < 12; i += 2) {
      emitStrut(f, s, [r0[i][0], y0, r0[i][1]], [r1[i][0], y1, r1[i][1]], 0.0085, shade(honey, 1.05));
    }
  }

  // Vibrant Barcelona trencadís terracotta-and-cobalt glazed ceramic crown!
  const yC1 = yTop + 0.003;
  const cH1 = Math.max(0.055, 0.068 * heightScale);
  emitLoft(f, s, modRing(1.0, 1.02), modRing(1.0, 0.88), yC1, yC1 + cH1, cobalt, terra, 0, true);
  const yC2 = yC1 + cH1 + 0.003;
  const cH2 = Math.max(0.055, 0.068 * heightScale);
  emitLoft(f, s, modRing(1.0, 0.82), modRing(1.0, 0.64), yC2, yC2 + cH2, terra, gold, 0, true);

  // Twin sculpted Modernista stone-and-ceramic pinnacles flanking the summit!
  const pinY = yC2 + cH2 + 0.003;
  const pinH = Math.max(0.16, 0.20 * heightScale);
  const pinOff = rxBase * 0.28;
  for (const dir of [-1, 1] as const) {
    const pu = dir * pinOff;
    f.cyl(s, pu, pinY, 0, 0.036, pinH * 0.55, honey, 8, 0.024);
    f.cyl(s, pu, pinY + pinH * 0.55 + 0.002, 0, 0.024, pinH * 0.30, cobalt, 8, 0.014);
    f.dome(met, pu, pinY + pinH * 0.85 + 0.004, 0, 0.018, gold, 8, 3, 1.25);
  }
  emitSpireBeacon(f, pinOff, 0, pinY + pinH * 0.85 + 0.030, 0.008, 0.020, on, RED_BEACON);
}

/**
 * 15. Tiered Terracotta-Loggia Belvedere Tower
 * Stepped limestone & terracotta-skirted setbacks with framed green cypress terrace ledges,
 * crowned at the summit by a colonnaded marble rooftop belvedere temple!
 */
export function buildMedMediterraneanBelvedere(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const lime = wc(MED_LIMESTONE);
  const marble = wc(MED_MARBLE);
  const terra = wc(MED_TERRACOTTA);
  const glass = wc(MED_AZURE_GLASS);
  const green = wc(MED_OLIVE_GREEN);

  safePad(lot, wc(MED_PAVING));
  medPlaza(lot.f, lot.hu, lot.hv);

  const hw = Math.min(w * 0.43, lot.hu - 0.032);
  const hd = Math.min(d * 0.40, lot.hv - 0.032);
  const totalH = Math.max(1.16, 1.38 * heightScale);

  // Tier 1: Broad lower limestone shaft
  const y1 = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    0.012,
    totalH * 0.42,
    Math.max(5, Math.round(6 * heightScale)),
    lime,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 13,
    marble,
    false
  );
  // Terracotta sloped roof skirt + framed green terrace ledge stepping into Tier 2
  const hw2 = hw * 0.80;
  const hd2 = hd * 0.80;
  emitTerracottaSkirt(f, -hw - 0.008, -hd - 0.008, hw + 0.008, hd + 0.008, -hw2 - 0.004, -hd2 - 0.004, hw2 + 0.004, hd2 + 0.004, y1 + 0.002, y1 + 0.044, terra);

  // Tier 2: Mid limestone shaft
  const y2 = emitCurtainRingStack(
    f,
    () => rectRing(-hw2, -hd2, hw2, hd2),
    y1 + 0.046,
    totalH * 0.34,
    Math.max(4, Math.round(5 * heightScale)),
    shade(lime, 1.02),
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 37,
    marble,
    false
  );
  const hw3 = hw * 0.62;
  const hd3 = hd * 0.62;
  emitFramedTerrace(f, -hw2, -hd2, hw2, hd2, y2 + 0.003, marble, green, 0.022);

  // Tier 3: Upper tower shaft
  const y3 = emitCurtainRingStack(
    f,
    () => rectRing(-hw3, -hd3, hw3, hd3),
    y2 + 0.027,
    totalH * 0.24,
    3,
    marble,
    boarded ? rgb('#27323c') : glass,
    AMBER_LIT,
    on,
    seed + 61,
    marble,
    false
  );

  // Iconic colonnaded rooftop Belvedere temple crowning the summit!
  const bW = hw3 * 0.82;
  const bD = hd3 * 0.82;
  const bY = y3 + 0.004;
  const bH = Math.max(0.13, 0.16 * heightScale);
  // 8 slender marble columns ringing a luminous glass belvedere lounge
  const colPts: Pt2[] = [
    [-bW, -bD],
    [0, -bD],
    [bW, -bD],
    [bW, 0],
    [bW, bD],
    [0, bD],
    [-bW, bD],
    [-bW, 0],
  ];
  for (const [cu, cv] of colPts) {
    f.cyl(s, cu, bY, cv, 0.012, bH, marble, 8);
  }
  const belvRing = rectRing(-bW * 0.68, -bD * 0.68, bW * 0.68, bD * 0.68);
  emitLoft(
    f,
    f.b.g,
    belvRing,
    belvRing,
    bY + 0.006,
    bY + bH - 0.006,
    dayGlassTint(glass, AMBER_LIT, on, 0.14),
    marble,
    on ? 0.160 : 0,
    true,
    0
  );
  // Entablature + warm terracotta hipped belvedere pavilion roof + gold finial
  f.rbox(s, -bW - 0.014, -bD - 0.014, bW + 0.014, bD + 0.014, bY + bH + 0.002, 0.018, marble);
  const rH = Math.max(0.09, 0.11 * heightScale);
  f.hip(s, 0, bY + bH + 0.022, 0, (bW + 0.022) * 2, (bD + 0.022) * 2, rH, terra);
  emitSpireBeacon(f, 0, 0, bY + bH + 0.024 + rH, 0.008, 0.022, on, RED_BEACON);
}

/**
 * 16. Fluted-Limestone Peristyle Crown Tower (Acropolis Crown)
 * Crisp white-marble vertical fluted classical skyscraper topped by a dramatic
 * sunlit freestanding marble peristyle colonnade & classical temple pediment crown!
 */
export function buildMedAcropolisCrownTower(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const marble = wc(MED_MARBLE);
  const trav = wc(MED_TRAVERTINE);
  const glass = wc(MED_AZURE_GLASS);

  safePad(lot, wc(MED_PAVING));
  medPlaza(lot.f, lot.hu, lot.hv);

  // Stepped classical marble crepidoma stylobate base
  const hw = Math.min(w * 0.39, lot.hu - 0.036);
  const hd = Math.min(d * 0.35, lot.hv - 0.036);
  f.rbox(s, -hw - 0.024, -hd - 0.024, hw + 0.024, hd + 0.024, 0.012, 0.030, trav);
  f.rbox(s, -hw - 0.012, -hd - 0.012, hw + 0.012, hd + 0.012, 0.044, 0.028, marble);

  // Tall crisp white-marble shaft with deep vertical fluting ribs
  const shaftH = Math.max(1.06, 1.30 * heightScale);
  const yShaftStart = 0.074;
  const yShaftTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    yShaftStart,
    shaftH,
    Math.max(10, Math.round(12 * heightScale)),
    marble,
    boarded ? rgb('#27323c') : glass,
    COOL_LIT,
    on,
    seed + 19,
    marble,
    true
  );

  // Rhythmic vertical white-marble classical flutes standing cleanly proud of the curtain wall (near-LOD to avoid far-zoom shimmer)
  detail(f, () => {
    const flU = Math.max(5, Math.min(8, Math.round((hw * 2) / 0.11)));
    const flV = Math.max(4, Math.min(7, Math.round((hd * 2) / 0.11)));
    for (let i = 0; i <= flU; i++) {
      const pu = -hw + (i / flU) * (hw * 2);
      f.box(s, pu, yShaftStart + 0.002, hd + 0.009, 0.012, shaftH - 0.004, 0.010, marble);
      f.box(s, pu, yShaftStart + 0.002, -hd - 0.009, 0.012, shaftH - 0.004, 0.010, shade(marble, 0.95));
    }
    for (let i = 1; i < flV; i++) {
      const pv = -hd + (i / flV) * (hd * 2);
      f.box(s, hw + 0.009, yShaftStart + 0.002, pv, 0.010, shaftH - 0.004, 0.012, shade(marble, 0.97));
      f.box(s, -hw - 0.009, yShaftStart + 0.002, pv, 0.010, shaftH - 0.004, 0.012, shade(marble, 0.93));
    }
  });

  // Dramatic sunlit classical Acropolis marble peristyle colonnade crown!
  const yPerBase = yShaftTop + 0.003;
  f.rbox(s, -hw - 0.016, -hd - 0.016, hw + 0.016, hd + 0.016, yPerBase, 0.024, marble);
  const colY = yPerBase + 0.026;
  const colH = Math.max(0.18, 0.22 * heightScale);
  const pColsU = 5;
  const pColsV = 4;
  for (let i = 0; i < pColsU; i++) {
    const cu = -hw * 0.94 + (i / (pColsU - 1)) * (hw * 1.88);
    f.cyl(s, cu, colY, hd * 0.92, 0.013, colH, marble, 8);
    f.cyl(s, cu, colY, -hd * 0.92, 0.013, colH, shade(marble, 0.95), 8);
  }
  for (let j = 1; j < pColsV - 1; j++) {
    const cv = -hd * 0.92 + (j / (pColsV - 1)) * (hd * 1.84);
    f.cyl(s, hw * 0.94, colY, cv, 0.013, colH, shade(marble, 0.97), 8);
    f.cyl(s, -hw * 0.94, colY, cv, 0.013, colH, shade(marble, 0.94), 8);
  }
  // Luminous recessed classical glass cella sanctuary inside the colonnade (opaque marble cap, capE = 0!)
  const cellaRing = rectRing(-hw * 0.66, -hd * 0.62, hw * 0.66, hd * 0.62);
  emitLoft(
    f,
    f.b.g,
    cellaRing,
    cellaRing,
    colY + 0.008,
    colY + colH - 0.008,
    dayGlassTint(glass, AMBER_LIT, on, 0.14),
    marble,
    on ? 0.160 : 0,
    true,
    0
  );

  // Monumental entablature architrave + triangular Acropolis temple pediment roof!
  const yEnt = colY + colH + 0.002;
  f.rbox(s, -hw - 0.018, -hd - 0.018, hw + 0.018, hd + 0.018, yEnt, 0.032, marble);
  const pedH = Math.max(0.085, Math.min(0.14, hw * 0.34));
  f.gable(s, 0, yEnt + 0.034, 0, (hw + 0.014) * 2, (hd + 0.014) * 2, pedH, shade(marble, 0.94), false, 0.008);
  emitSpireBeacon(f, 0, 0, yEnt + 0.036 + pedH, 0.008, 0.022, on, RED_BEACON);
}

/**
 * 17. Two-Stage Stone Lighthouse-Crown Tower (Genoese Lanterna)
 * Inspired by Genoa's iconic Lanterna: broad battered rusticated limestone lower tower (~52% height)
 * topped by a cantilevered corbelled gallery terrace, stepping sharply into a slender upper stone shaft
 * & glowing multi-faceted glass lighthouse lantern crown!
 */
export function buildMedGenoeseLanterna(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(MED_LIMESTONE);
  const trav = wc(MED_TRAVERTINE);
  const copper = wc(MED_COPPER_VERDIGRIS);
  const glass = wc(rgb('#6b9bb8'));

  safePad(lot, wc(MED_PAVING));
  medPlaza(lot.f, lot.hu, lot.hv);

  // Stage 1: Broad gently battered (tapered) rusticated limestone lower tower (~52% of height)
  const hw1 = Math.min(w * 0.38, d * 0.38, lot.hu - 0.036);
  const h1 = Math.max(0.72, 0.88 * heightScale);
  const y1 = emitCurtainRingStack(
    f,
    (t) => {
      const k = 1.0 - t * 0.14;
      return rectRing(-hw1 * k, -hw1 * k, hw1 * k, hw1 * k);
    },
    0.012,
    h1,
    Math.max(7, Math.round(8 * heightScale)),
    stone,
    boarded ? rgb('#27323c') : shade(glass, 0.85),
    WARM_LIT,
    on,
    seed + 17,
    trav,
    false
  );

  // Cantilevered corbelled Genoese marble gallery terrace + parapet battlement!
  const topW1 = hw1 * 0.86;
  const galW = topW1 * 1.15;
  emitLoft(f, s, rectRing(-topW1, -topW1, topW1, topW1), rectRing(-galW, -galW, galW, galW), y1 + 0.002, y1 + 0.044, trav, trav, 0, true);
  emitParapetFrame(f, -galW, -galW, galW, galW, y1 + 0.046, 0.028, 0.020, shade(trav, 1.04));

  // Stage 2: Sharply inset slender upper limestone tower shaft (~33% of height)
  const hw2 = hw1 * 0.56;
  const h2 = Math.max(0.46, 0.56 * heightScale);
  const y2Start = y1 + 0.048;
  const y2 = emitCurtainRingStack(
    f,
    (t) => {
      const k = 1.0 - t * 0.08;
      return rectRing(-hw2 * k, -hw2 * k, hw2 * k, hw2 * k);
    },
    y2Start,
    h2,
    Math.max(5, Math.round(6 * heightScale)),
    shade(stone, 1.03),
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 43,
    trav,
    false
  );

  // Upper corbelled lighthouse gallery deck
  const topW2 = hw2 * 0.92;
  const gal2W = topW2 * 1.18;
  emitLoft(f, s, rectRing(-topW2, -topW2, topW2, topW2), rectRing(-gal2W, -gal2W, gal2W, gal2W), y2 + 0.002, y2 + 0.036, trav, trav, 0, true);
  emitParapetFrame(f, -gal2W, -gal2W, gal2W, gal2W, y2 + 0.038, 0.022, 0.016, trav);

  // Iconic multi-faceted glowing glass lighthouse lantern + verdigris-copper cupola dome!
  const lantY = y2 + 0.040;
  const lantR = topW2 * 0.78;
  const lantH = Math.max(0.14, 0.17 * heightScale);
  const lantRing = regularRing(10, lantR, lantR);
  emitLoft(
    f,
    f.b.g,
    lantRing,
    lantRing,
    lantY,
    lantY + lantH,
    dayGlassTint(shade(glass, 1.15), AMBER_LIT, on, 0.12),
    copper,
    on ? 0.164 : 0,
    false
  );
  // Slender bronze lighthouse glazing mullions (near-LOD to avoid far-zoom shimmer)
  detail(f, () => {
    for (let i = 0; i < 10; i += 2) {
      emitStrut(f, met, [lantRing[i][0] * 1.03, lantY, lantRing[i][1] * 1.03], [lantRing[i][0] * 1.03, lantY + lantH, lantRing[i][1] * 1.03], 0.004, IRON_DARK);
    }
  });
  const yCup = lantY + lantH + 0.002;
  f.dome(s, 0, yCup, 0, lantR * 1.08, copper, 10, 4, 1.05);
  emitSpireBeacon(f, 0, 0, yCup + lantR * 1.15, 0.009, 0.026, on, RED_BEACON);
}

/**
 * 18. Sunlit Limestone & Terracotta-Fin Tower (Marseille)
 * Contemporary Mediterranean high-rise with pale travertine slabs, luminous azure glass,
 * dramatic vertical warm-terracotta brise-soleil fins & terraced louvered sky-canopy!
 */
export function buildMedMarseilleLimestone(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const trav = wc(MED_TRAVERTINE);
  const terra = wc(MED_TERRACOTTA);
  const terraLight = wc(MED_TERRACOTTA_LIGHT);
  const glass = wc(MED_AZURE_GLASS);
  const green = wc(MED_OLIVE_GREEN);

  safePad(lot, wc(MED_PAVING));
  medPlaza(lot.f, lot.hu, lot.hv);

  // Crisp stepped contemporary sunlit slab
  const hw = Math.min(w * 0.42, lot.hu - 0.036);
  const hd = Math.min(d * 0.34, lot.hv - 0.036);
  const hLower = Math.max(0.84, 1.02 * heightScale);
  const hUpper = Math.max(0.32, 0.40 * heightScale);

  const y1 = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    0.012,
    hLower,
    Math.max(9, Math.round(10 * heightScale)),
    trav,
    boarded ? rgb('#27323c') : glass,
    COOL_LIT,
    on,
    seed + 23,
    trav,
    true
  );

  // Rhythmic vertical warm-terracotta brise-soleil sun-shading fins standing proud on +/-v faces (near-LOD)
  detail(f, () => {
    const nFins = Math.max(5, Math.min(9, Math.round((hw * 2) / 0.11)));
    for (let i = 0; i <= nFins; i++) {
      const fu = -hw + (i / nFins) * (hw * 2);
      const finCol = i % 2 === 0 ? terra : terraLight;
      f.box(s, fu, 0.016, hd + 0.011, 0.011, hLower - 0.010, 0.016, finCol);
      f.box(s, fu, 0.016, -hd - 0.011, 0.011, hLower - 0.010, 0.016, shade(finCol, 0.94));
    }
  });

  // Asymmetric stepped-back upper sunlit penthouse shaft + framed Mediterranean sky-terrace
  const splitU = -hw * 0.22;
  emitFramedTerrace(f, -hw + 0.006, -hd + 0.006, splitU - 0.006, hd - 0.006, y1 + 0.003, trav, green, 0.024);

  const y2 = emitCurtainRingStack(
    f,
    () => rectRing(splitU + 0.004, -hd * 0.90, hw, hd * 0.90),
    y1 + 0.003,
    hUpper,
    Math.max(4, Math.round(4 * heightScale)),
    trav,
    boarded ? rgb('#27323c') : shade(glass, 1.08),
    WARM_LIT,
    on,
    seed + 59,
    trav,
    true
  );

  // Terracotta vertical sun fins continuing on the upper offset crown (near-LOD) + structural corner canopy posts
  detail(f, () => {
    const upFins = Math.max(3, Math.round((hw - splitU) / 0.12));
    for (let i = 0; i <= upFins; i++) {
      const fu = splitU + 0.01 + (i / upFins) * (hw - splitU - 0.01);
      f.box(s, fu, y1 + 0.006, hd * 0.90 + 0.011, 0.010, hUpper + 0.032, 0.016, terra);
      f.box(s, fu, y1 + 0.006, -hd * 0.90 - 0.011, 0.010, hUpper + 0.032, 0.016, shade(terra, 0.94));
    }
  });
  for (const cu of [splitU + 0.022, hw - 0.022]) {
    for (const cv of [-hd * 0.82, hd * 0.82]) {
      f.box(s, cu, y2 + 0.002, cv, 0.018, 0.030, 0.018, terra);
    }
  }
  f.rbox(s, splitU, -hd * 0.94, hw + 0.010, hd * 0.94, y2 + 0.034, 0.018, trav);
  emitSpireBeacon(f, (splitU + hw) * 0.5, 0, y2 + 0.054, 0.008, 0.022, on, RED_BEACON);
}

/**
 * 19. Cantilevered Upper-Loggia Stone Tower (Milanese Torre Velasca)
 * Iconic Torre Velasca silhouette: slim warm rose-limestone lower shaft flaring dramatically
 * outward on 45° diagonal stone corbel struts into a wider cantilevered upper residential block
 * crowned by a steep terracotta hipped roof & central rooftop pavilion!
 */
export function buildMedMilaneseVelasca(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const stone = wc(MED_VELASCA_STONE);
  const trim = wc(MED_TRAVERTINE);
  const terra = wc(MED_TERRACOTTA);
  const glass = wc(rgb('#4d687d'));

  safePad(lot, wc(MED_PAVING));
  medPlaza(lot.f, lot.hu, lot.hv);

  // Slim lower Torre Velasca shaft (~56% of height)
  const hwLow = Math.min(w * 0.28, lot.hu - 0.04);
  const hdLow = Math.min(d * 0.26, lot.hv - 0.04);
  const hwTop = Math.min(w * 0.41, lot.hu - 0.03);
  const hdTop = Math.min(d * 0.37, lot.hv - 0.03);

  const hLow = Math.max(0.72, 0.86 * heightScale);
  const hFlare = Math.max(0.11, 0.13 * heightScale);
  const hUpper = Math.max(0.36, 0.44 * heightScale);

  const yLow = emitCurtainRingStack(
    f,
    () => rectRing(-hwLow, -hdLow, hwLow, hdLow),
    0.012,
    hLow,
    Math.max(7, Math.round(9 * heightScale)),
    stone,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 11,
    trim,
    false
  );

  // Iconic outward-flaring transition corbel waist + dramatic 45° exterior diagonal stone struts!
  const yFlareEnd = yLow + hFlare;
  emitLoft(
    f,
    s,
    rectRing(-hwLow, -hdLow, hwLow, hdLow),
    rectRing(-hwTop, -hdTop, hwTop, hdTop),
    yLow + 0.002,
    yFlareEnd,
    shade(stone, 0.94),
    trim,
    0,
    true
  );

  // Diagonal Milanese stone corbel buttress struts all around the overhang!
  const strutsU = 4;
  for (let i = 0; i <= strutsU; i++) {
    const frac = -1 + (i / strutsU) * 2;
    emitStrut(f, s, [frac * hwLow * 0.92, yLow - 0.04, hdLow + 0.008], [frac * hwTop * 0.94, yFlareEnd + 0.006, hdTop + 0.008], 0.0095, trim);
    emitStrut(f, s, [frac * hwLow * 0.92, yLow - 0.04, -hdLow - 0.008], [frac * hwTop * 0.94, yFlareEnd + 0.006, -hdTop - 0.008], 0.0095, shade(trim, 0.95));
  }
  for (const frac of [-0.6, 0, 0.6]) {
    emitStrut(f, s, [hwLow + 0.008, yLow - 0.04, frac * hdLow * 0.92], [hwTop + 0.008, yFlareEnd + 0.006, frac * hdTop * 0.94], 0.0095, shade(trim, 0.97));
    emitStrut(f, s, [-hwLow - 0.008, yLow - 0.04, frac * hdLow * 0.92], [-hwTop - 0.008, yFlareEnd + 0.006, frac * hdTop * 0.94], 0.0095, shade(trim, 0.93));
  }

  // Wider cantilevered upper residential loggia block (`office: false` -> warm evening residential glow!)
  const yUpper = emitCurtainRingStack(
    f,
    () => rectRing(-hwTop, -hdTop, hwTop, hdTop),
    yFlareEnd + 0.003,
    hUpper,
    Math.max(4, Math.round(5 * heightScale)),
    shade(stone, 1.03),
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 47,
    trim,
    false
  );

  // Steep Italian terracotta hipped roof + central Velasca rooftop penthouse lantern!
  const roofH = Math.max(0.11, 0.14 * heightScale);
  f.hip(s, 0, yUpper + 0.003, 0, (hwTop + 0.012) * 2, (hdTop + 0.012) * 2, roofH, terra);
  const pentW = hwTop * 0.42;
  const pentD = hdTop * 0.42;
  const pentY = yUpper + roofH * 0.56;
  f.rbox(s, -pentW, -pentD, pentW, pentD, pentY, 0.085, stone);
  emitSpireBeacon(f, 0, 0, pentY + 0.088, 0.008, 0.022, on, RED_BEACON);
}

/**
 * 20. Terraced Arched-Colonnade Grand Tower (Solstice Palazzo Tower)
 * Flagship Classical Mediterranean skyscraper: monumental colonnaded sandstone podium,
 * stepped travertine tiers with framed cypress-green sky-loggias & corner cypress spires,
 * topped by an arched upper colonnade & ribbed verdigris-copper dome with gilded finial!
 */
export function buildMedSolsticePalazzoTower(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const trav = wc(MED_TRAVERTINE);
  const sand = wc(MED_SANDSTONE);
  const marble = wc(MED_MARBLE);
  const copper = wc(MED_COPPER_VERDIGRIS);
  const gold = wc(MED_GOLD);
  const cypress = wc(MED_CYPRESS);
  const green = wc(MED_OLIVE_GREEN);
  const glass = wc(MED_AZURE_GLASS);

  safePad(lot, wc(MED_PAVING));
  medPlaza(lot.f, lot.hu, lot.hv);

  const hw1 = Math.min(w * 0.44, lot.hu - 0.032);
  const hd1 = Math.min(d * 0.42, lot.hv - 0.032);
  const totalH = Math.max(1.42, 1.72 * heightScale);

  // Tier 1: Monumental sandstone & travertine colonnaded grand base (~38% height)
  const y1 = emitCurtainRingStack(
    f,
    () => rectRing(-hw1, -hd1, hw1, hd1),
    0.012,
    totalH * 0.36,
    Math.max(5, Math.round(6 * heightScale)),
    sand,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 5,
    trav,
    false
  );
  // Grand corner sandstone pilasters on base
  for (const cu of [-hw1 - 0.006, hw1 + 0.006]) {
    for (const cv of [-hd1 - 0.006, hd1 + 0.006]) {
      f.box(s, cu, 0.012, cv, 0.032, y1 - 0.010, 0.032, marble);
    }
  }

  // First sky-loggia terrace framed in bright marble with lush olive-green deck & corner cypress spires!
  emitFramedTerrace(f, -hw1, -hd1, hw1, hd1, y1 + 0.003, marble, green, 0.026);
  const hw2 = hw1 * 0.78;
  const hd2 = hd1 * 0.78;
  if (hw1 - hw2 > 0.045) {
    const cu = (hw1 + hw2) * 0.5;
    const cv = (hd1 + hd2) * 0.5;
    emitCypressPlanter(f, cu, cv, y1 + 0.014, 0.13, marble, cypress);
    emitCypressPlanter(f, -cu, cv, y1 + 0.014, 0.13, marble, cypress);
    emitCypressPlanter(f, cu, -cv, y1 + 0.014, 0.13, marble, cypress);
    emitCypressPlanter(f, -cu, -cv, y1 + 0.014, 0.13, marble, cypress);
  }

  // Tier 2: Mid travertine palazzo shaft (~34% height)
  const y2 = emitCurtainRingStack(
    f,
    () => rectRing(-hw2, -hd2, hw2, hd2),
    y1 + 0.030,
    totalH * 0.32,
    Math.max(5, Math.round(6 * heightScale)),
    trav,
    boarded ? rgb('#27323c') : glass,
    WARM_LIT,
    on,
    seed + 29,
    marble,
    false
  );

  // Second framed green terrace stepping into the upper sanctuary tower
  emitFramedTerrace(f, -hw2, -hd2, hw2, hd2, y2 + 0.003, marble, green, 0.024);
  const hw3 = hw1 * 0.56;
  const hd3 = hd1 * 0.56;

  // Tier 3: Upper marble sanctuary shaft (~22% height)
  const y3 = emitCurtainRingStack(
    f,
    () => rectRing(-hw3, -hd3, hw3, hd3),
    y2 + 0.029,
    totalH * 0.22,
    Math.max(4, Math.round(4 * heightScale)),
    marble,
    boarded ? rgb('#27323c') : shade(glass, 1.08),
    AMBER_LIT,
    on,
    seed + 53,
    marble,
    false
  );

  // Crown colonnade drum + ribbed verdigris-copper classical dome + gilded finial!
  const drumR = Math.min(hw3, hd3) * 0.86;
  const drumY = y3 + 0.003;
  const drumH = Math.max(0.11, 0.135 * heightScale);
  f.cyl(s, 0, drumY, 0, drumR * 1.08, 0.018, marble, 12);
  // Luminous glazed upper colonnade core ringed by 10 marble columns (opaque marble cap on f.b.s with capE = 0!)
  const colRing = regularRing(10, drumR * 0.82, drumR * 0.82);
  emitLoft(
    f,
    f.b.g,
    colRing,
    colRing,
    drumY + 0.020,
    drumY + 0.020 + drumH,
    dayGlassTint(glass, AMBER_LIT, on, 0.14),
    marble,
    on ? 0.160 : 0,
    true,
    0
  );
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    f.cyl(s, Math.cos(a) * drumR, drumY + 0.020, Math.sin(a) * drumR, 0.011, drumH, marble, 6);
  }
  const yDomeBase = drumY + 0.020 + drumH + 0.002;
  f.cyl(s, 0, yDomeBase, 0, drumR * 1.08, 0.018, marble, 12);
  f.dome(s, 0, yDomeBase + 0.020, 0, drumR, copper, 12, 5, 1.18);

  // Gilded summit cupola finial & aviation beacon
  const ySummit = yDomeBase + 0.020 + drumR * 1.18;
  f.cyl(met, 0, ySummit - 0.004, 0, drumR * 0.20, 0.056, gold, 8, drumR * 0.14);
  f.cyl(met, 0, ySummit + 0.054, 0, 0.008, 0.085, gold, 6, 0.003);
  emitSpireBeacon(f, 0, 0, ySummit + 0.142, 0.009, 0.024, on, RED_BEACON);
}
