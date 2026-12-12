/**
 * Bespoke `glass_metropolis` architectural collection — 20 handcrafted procedural 3D buildings:
 *  - Low Density (D1, 4): Miesian Cantilevered Glass Pavilion, Corner Skylight-Atrium Espresso Bar,
 *    Bauhaus Ribbon-Window Cube Townhouse, Double-Height Steel & Glass Design Studio
 *  - Medium Density (D2, 6): Vaulted Glass-Atrium Commercial Galleria, Offset Cantilevered Glass Condo Block,
 *    Brushed-Steel Louvered Tech Office, Twin Mid-Rise Glass Blocks with Sky-Bridge,
 *    Faceted Curtain-Wall Terraced Apartment, Stepped-Ribbon Glass Media Center
 *  - High Density (D3 — Bespoke Glass Metropolis Skyscrapers, 10): Silver-Steel Diagrid Crystalline Spire,
 *    Twin Glass Megatowers with Double Sky-Bridge, 60°-Twisting Chamfered Glass Tower,
 *    Dramatically Cantilevered Observation Skyscraper, Razor-Beveled Azure Curtain-Wall Blade,
 *    Shifted Floating Glass-Cube Skyscraper, Cascading Faceted Crystal Setback Tower,
 *    High-Tech Exposed White-Steel Exoskeleton Tower, Swept Angled-Crown Glass & Photovoltaic Tower,
 *    Monumental Split-Atrium Portal Megatower
 */
import { RGB, rgb, shade } from '../../geoKit.ts';
import { Frame, Lot, P, detail, pad } from '../kit.ts';
import {
  AMBER_LIT,
  COOL_LIT,
  Pt2,
  RED_BEACON,
  WARM_LIT,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitSpireBeacon,
  emitStrut,
  lotMetrics,
  rectRing,
  regularRing,
} from './shared.ts';
import { glassPlanters, glassPlaza } from './dressing.ts';

// Safe pad margin strictly inside [-hu + 0.015, hu - 0.015]
const PAD_INSET = 0.032;

// Bespoke Glass Metropolis architectural palettes (dark tones lifted >= 22% luminance)
const TRAVERTINE = rgb('#e3dac8');
const MIES_WHITE = rgb('#e4e8ed');
const STEEL_CHARCOAL = rgb('#505a68');
const ALUMINUM = rgb('#d2dae3');
const SILVER_BRIGHT = rgb('#e5ebf2');
const TITANIUM = rgb('#bec8d4');
const AZURE_GLASS = rgb('#5998c2');
const CRYSTAL_GLASS = rgb('#6cb2d8');
const TEAL_GLASS = rgb('#4a8d9e');
const COBALT_GLASS = rgb('#4a76a8');
const ICE_GLASS = rgb('#7ebcd8');
const SOLAR_PV = rgb('#3c5578');
const ROOF_MEMBRANE = rgb('#8b98a6');
const DECK_WOOD = rgb('#a87c52');
const TERRACE_TURF = rgb('#467850');
const WALKWAY_STONE = rgb('#d4cab8');

/** Chamfered rectangle ring ordered by decreasing theta -> outward normals and +Y top cap. */
function chamferedRectRing(hw: number, hd: number, ch: number, cu = 0, cv = 0): Pt2[] {
  const c = Math.min(ch, hw * 0.44, hd * 0.44);
  return [
    [cu + hw, cv + hd - c],
    [cu + hw, cv - hd + c],
    [cu + hw - c, cv - hd],
    [cu - hw + c, cv - hd],
    [cu - hw, cv - hd + c],
    [cu - hw, cv + hd - c],
    [cu - hw + c, cv + hd],
    [cu + hw - c, cv + hd],
  ];
}

/** Beveled diamond / razor-blade hexagonal ring in decreasing-theta order. */
function bladeHexRing(hw: number, hd: number, tipHalf: number): Pt2[] {
  const th = Math.max(0.014, Math.min(tipHalf, hd * 0.35));
  return [
    [hw, th],
    [hw, -th],
    [0, -hd],
    [-hw, -th],
    [-hw, th],
    [0, hd],
  ];
}

/**
 * Clean 5th-facade articulated flat roof: non-overlapping perimeter parapet + recessed dark membrane.
 * Guaranteed zero coplanar overlap with roof surface below (starts at `y + 0.004`).
 */
function framedRoofCap(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  parapetH: number,
  parapetTh: number,
  frameCol: RGB,
  membraneCol: RGB = ROOF_MEMBRANE
): number {
  const s = f.b.s;
  const du = u1 - u0;
  const dv = v1 - v0;
  const th = Math.min(parapetTh, du * 0.2, dv * 0.2);
  const yBase = y + 0.004;
  if (du > th * 2 + 0.02 && dv > th * 2 + 0.02) {
    f.rbox(s, u0 + th + 0.003, v0 + th + 0.003, u1 - th - 0.003, v1 - th - 0.003, yBase, 0.005, membraneCol);
    f.rbox(s, u0, v0, u1, v0 + th, yBase, parapetH, frameCol);
    f.rbox(s, u0, v1 - th, u1, v1, yBase, parapetH, frameCol);
    f.rbox(s, u0, v0 + th + 0.002, u0 + th, v1 - th - 0.002, yBase, parapetH, frameCol);
    f.rbox(s, u1 - th, v0 + th + 0.002, u1, v1 - th - 0.002, yBase, parapetH, frameCol);
  }
  return yBase + parapetH;
}

/** Framed rooftop or sky-terrace green planter deck with crisp silver/white curb, light walkway strip & botanical shrub mounds. */
function framedGreenDeck(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  curbH: number,
  frameCol: RGB,
  turfCol: RGB
): number {
  const s = f.b.s;
  const du = u1 - u0;
  const dv = v1 - v0;
  const th = Math.min(0.018, du * 0.18, dv * 0.18);
  const yBase = y + 0.004;
  if (du > th * 2 + 0.02 && dv > th * 2 + 0.02) {
    const inU0 = u0 + th + 0.003;
    const inU1 = u1 - th - 0.003;
    const inV0 = v0 + th + 0.003;
    const inV1 = v1 - th - 0.003;
    const turfH = Math.max(0.006, curbH * 0.45);
    f.rbox(s, inU0, inV0, inU1, inV1, yBase, turfH, turfCol);
    f.rbox(s, u0, v0, u1, v0 + th, yBase, curbH, frameCol);
    f.rbox(s, u0, v1 - th, u1, v1, yBase, curbH, frameCol);
    f.rbox(s, u0, v0 + th + 0.002, u0 + th, v1 - th - 0.002, yBase, curbH, frameCol);
    f.rbox(s, u1 - th, v0 + th + 0.002, u1, v1 - th - 0.002, yBase, curbH, frameCol);

    const innerU = inU1 - inU0;
    const innerV = inV1 - inV0;
    const cu = (inU0 + inU1) * 0.5;
    const cv = (inV0 + inV1) * 0.5;
    const walkY = yBase + turfH + 0.002;
    const walkH = 0.004;
    const hasWalkway = innerU > 0.085 && innerV > 0.085;
    const walkAcrossU = innerU >= innerV;
    const walkHalf = hasWalkway ? Math.min(0.020, (walkAcrossU ? innerU : innerV) * 0.13) : 0;

    if (hasWalkway) {
      if (walkAcrossU) {
        f.rbox(s, cu - walkHalf, inV0 + 0.004, cu + walkHalf, inV1 - 0.004, walkY, walkH, WALKWAY_STONE);
      } else {
        f.rbox(s, inU0 + 0.004, cv - walkHalf, inU1 - 0.004, cv + walkHalf, walkY, walkH, WALKWAY_STONE);
      }
    }

    // 2–4 subtle multi-tone botanical shrub mounds (near-LOD detail) flanking the walkway
    const shrubTones: RGB[] = [shade(turfCol, 0.80), shade(turfCol, 1.12), shade(turfCol, 0.92), shade(turfCol, 1.04)];
    const yShrub = yBase + turfH + 0.001;
    detail(f, () => {
      if (hasWalkway && walkAcrossU) {
        const bedW = (innerU - walkHalf * 2 - 0.016) * 0.5;
        const r = Math.min(0.032, bedW * 0.36, innerV * 0.28);
        if (r >= 0.022 && bedW > r * 2.15 && innerV > r * 2.25) {
          const leftU = inU0 + (cu - walkHalf - 0.004 - inU0) * 0.5;
          const rightU = cu + walkHalf + 0.004 + (inU1 - (cu + walkHalf + 0.004)) * 0.5;
          const vSpan = innerV - (r + 0.006) * 2;
          if (vSpan > r * 1.4) {
            const vA = inV0 + r + 0.006;
            const vB = inV1 - r - 0.006;
            f.dome(s, leftU, yShrub, vA, r, shrubTones[0], 6, 2, 0.78);
            f.dome(s, leftU, yShrub, vB, Math.max(0.022, r * 0.88), shrubTones[1], 6, 2, 0.78);
            f.dome(s, rightU, yShrub, vA, Math.max(0.022, r * 0.90), shrubTones[2], 6, 2, 0.78);
            f.dome(s, rightU, yShrub, vB, r, shrubTones[3], 6, 2, 0.78);
          } else {
            f.dome(s, leftU, yShrub, cv, r, shrubTones[0], 6, 2, 0.78);
            f.dome(s, rightU, yShrub, cv, Math.max(0.022, r * 0.92), shrubTones[1], 6, 2, 0.78);
          }
        }
      } else if (hasWalkway) {
        const bedD = (innerV - walkHalf * 2 - 0.016) * 0.5;
        const r = Math.min(0.032, innerU * 0.28, bedD * 0.36);
        if (r >= 0.022 && innerU > r * 2.25 && bedD > r * 2.15) {
          const backV = inV0 + (cv - walkHalf - 0.004 - inV0) * 0.5;
          const frontV = cv + walkHalf + 0.004 + (inV1 - (cv + walkHalf + 0.004)) * 0.5;
          const uSpan = innerU - (r + 0.006) * 2;
          if (uSpan > r * 1.4) {
            const uA = inU0 + r + 0.006;
            const uB = inU1 - r - 0.006;
            f.dome(s, uA, yShrub, backV, r, shrubTones[0], 6, 2, 0.78);
            f.dome(s, uB, yShrub, backV, Math.max(0.022, r * 0.88), shrubTones[1], 6, 2, 0.78);
            f.dome(s, uA, yShrub, frontV, Math.max(0.022, r * 0.90), shrubTones[2], 6, 2, 0.78);
            f.dome(s, uB, yShrub, frontV, r, shrubTones[3], 6, 2, 0.78);
          } else {
            f.dome(s, cu, yShrub, backV, r, shrubTones[0], 6, 2, 0.78);
            f.dome(s, cu, yShrub, frontV, Math.max(0.022, r * 0.92), shrubTones[1], 6, 2, 0.78);
          }
        }
      } else {
        const r = Math.min(0.028, innerU * 0.24, innerV * 0.24);
        if (r >= 0.022 && innerU > r * 2.3 && innerV > r * 2.3) {
          f.dome(s, cu, yShrub, cv, r, shrubTones[1], 6, 2, 0.78);
        }
      }
    });
  }
  return yBase + curbH;
}

/** Emit a sleek suspended glass-and-steel sky-bridge connecting two shafts along u at height y0..y1. */
function emitGlassSkybridge(
  f: Frame,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  y0: number,
  h: number,
  frameCol: RGB,
  glassCol: RGB,
  on: boolean,
  boarded: boolean
): void {
  const s = f.b.s;
  const met = f.b.m;
  const slabH = 0.014;
  const glassY0 = y0 + slabH + 0.002;
  const glassH = Math.max(0.028, h - slabH * 2 - 0.004);
  const topY0 = glassY0 + glassH + 0.002;
  // Bottom floor deck (with underside for suspended sky-bridge)
  f.box(s, (u0 + u1) * 0.5, y0, (v0 + v1) * 0.5, u1 - u0, slabH, v1 - v0, frameCol, { noBottom: false });
  // Luminous glazed bridge tube (calibrated office band emissive 0.162, no glowing +Y top quad!)
  const bridgeGlassRing = rectRing(u0 + 0.003, v0 + 0.005, u1 - 0.003, v1 - 0.005);
  emitLoft(
    f,
    f.b.g,
    bridgeGlassRing,
    bridgeGlassRing,
    glassY0,
    glassY0 + glassH,
    boarded ? rgb('#353e47') : dayGlassTint(glassCol, COOL_LIT, on, 0.14),
    frameCol,
    on ? 0.162 : 0,
    false
  );
  // Roof deck
  f.rbox(s, u0, v0, u1, v1, topY0, slabH, frameCol);
  // Side truss diagonal struts (outside glass by 0.006, near-LOD detail)
  detail(f, () => {
    const midU = (u0 + u1) * 0.5;
    for (const sv of [v0 - 0.004, v1 + 0.004]) {
      emitStrut(f, met, [u0 + 0.006, y0 + 0.008, sv], [midU, topY0 + 0.006, sv], 0.0045, frameCol);
      emitStrut(f, met, [midU, topY0 + 0.006, sv], [u1 - 0.006, y0 + 0.008, sv], 0.0045, frameCol);
    }
  });
}

// ================================================================== LOW DENSITY (D1, 4)

/** 1. Miesian Cantilevered Glass Pavilion: floating crisp white roof plane, floor-to-ceiling glass, dark steel columns & travertine plinth. */
export function buildGlassPavilionVilla(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const trav = wc(TRAVERTINE);
  const white = wc(MIES_WHITE);
  const steel = wc(STEEL_CHARCOAL);
  const glass = wc(CRYSTAL_GLASS);
  const wood = wc(DECK_WOOD);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);

  // Elevated travertine podium plinth
  const plU0 = u0 + 0.014;
  const plU1 = u1 - 0.014;
  const plV0 = v0 + 0.014;
  const plV1 = v1 - 0.014;
  const plH = 0.028;
  f.rbox(s, plU0, plV0, plU1, plV1, 0.012, plH, trav, { top: shade(trav, 1.05) });

  // Recessed floor-to-ceiling residential glass enclosure (lifted pavilion proportion)
  const gY0 = 0.012 + plH + 0.004;
  const gH = 0.27;
  const glU0 = plU0 + w * 0.14;
  const glU1 = plU1 - w * 0.12;
  const glV0 = plV0 + d * 0.12;
  const glV1 = plV1 - d * 0.18;
  const yGlassTop = emitCurtainRingStack(
    f,
    () => rectRing(glU0, glV0, glU1, glV1),
    gY0,
    gH,
    2,
    steel,
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed,
    white,
    false
  );

  // Warm timber interior feature wall peeking through the open terrace flank
  f.rbox(s, plU0 + 0.03, glV0 + 0.03, glU0 - 0.012, glV1 - 0.03, gY0, gH * 0.92, wood);

  // Crisp dark-steel Miesian perimeter I-columns supporting the dramatically cantilevered roof slab
  const colU0 = plU0 + 0.032;
  const colU1 = plU1 - 0.032;
  const colV0 = plV0 + 0.032;
  const colV1 = plV1 - 0.032;
  const colPts: Array<[number, number]> = [
    [colU0, colV0],
    [0, colV0],
    [colU1, colV0],
    [colU0, colV1],
    [0, colV1],
    [colU1, colV1],
  ];
  const roofY = yGlassTop + 0.004;
  for (const [cu, cv] of colPts) {
    f.box(met, cu, gY0, cv, 0.016, roofY - gY0 - 0.002, 0.016, steel);
  }

  // Iconic floating crisp white cantilevered roof plane + recessed 5th facade + crisp clerestory skylight monitor
  const roofSlabH = 0.020;
  f.box(s, (plU0 + plU1) * 0.5, roofY, (plV0 + plV1) * 0.5, plU1 - plU0 + 0.008, roofSlabH, plV1 - plV0 + 0.008, white, { noBottom: false });
  framedRoofCap(f, plU0, plV0, plU1, plV1, roofY + roofSlabH, 0.012, 0.016, white, ROOF_MEMBRANE);

  const monU0 = glU0 + (glU1 - glU0) * 0.16;
  const monU1 = glU1 - (glU1 - glU0) * 0.16;
  const monV0 = glV0 + (glV1 - glV0) * 0.16;
  const monV1 = glV1 - (glV1 - glV0) * 0.16;
  const monY0 = roofY + roofSlabH + 0.011;
  const monH = 0.024;
  const monRing = rectRing(monU0, monV0, monU1, monV1);
  emitLoft(
    f,
    f.b.g,
    monRing,
    monRing,
    monY0,
    monY0 + monH,
    boarded ? rgb('#353e47') : dayGlassTint(glass, WARM_LIT, on, 0.14),
    white,
    on ? 0.156 : 0,
    true
  );
  f.rbox(s, monU0 - 0.008, monV0 - 0.008, monU1 + 0.008, monV1 + 0.008, monY0 + monH + 0.002, 0.006, white);
  glassPlanters(lot.f, lot.hu, lot.hv);
}

/** 2. Corner Skylight-Atrium Espresso Bar: angled glass conservatory bay, brushed aluminum frame & warm interior glow. */
export function buildGlassAtriumCafe(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const alum = wc(ALUMINUM);
  const steel = wc(STEEL_CHARCOAL);
  const glass = wc(ICE_GLASS);
  const wood = wc(DECK_WOOD);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.paving), 0, 0.01);

  // Solid architectural brushed-aluminum rear bar block along (-u, -v)
  const bU0 = u0 + 0.018;
  const bU1 = u1 - 0.018;
  const bV0 = v0 + 0.018;
  const bV1 = v1 - 0.018;
  const splitV = bV0 + (bV1 - bV0) * 0.44;
  const rearH = 0.33;
  const yRearTop = emitCurtainRingStack(
    f,
    () => rectRing(bU0, bV0, bU1, splitV),
    0.012,
    rearH,
    3,
    alum,
    boarded ? rgb('#353e47') : glass,
    AMBER_LIT,
    on,
    seed,
    alum,
    false
  );
  framedRoofCap(f, bU0, bV0, bU1, splitV, yRearTop, 0.020, 0.016, alum, ROOF_MEMBRANE);

  // Angled glass conservatory skylight-atrium bay projecting cleanly on the street front (+v)
  const bayU0 = bU0 + 0.014;
  const bayU1 = bU1 - 0.014;
  const bayV0 = splitV + 0.008;
  const bayV1 = bV1 - 0.012;
  const frontWallH = 0.17;
  const backRidgeH = rearH - 0.012;
  const bayY0 = 0.012;

  // Low timber & stone cafe knee wall along base of conservatory
  f.rbox(s, bayU0, bayV0, bayU1, bayV1, bayY0, 0.036, wood);

  // Glass front & sloped skylight conservatory enclosure (zero degenerate triangles!)
  const glY0 = bayY0 + 0.040;
  const glCol = boarded ? rgb('#353e47') : dayGlassTint(glass, AMBER_LIT, on, 0.14);
  const glE = on ? 0.158 : 0;
  // Front vertical glass wall (+v)
  f.quad(f.b.g, [bayU0, glY0, bayV1], [bayU1, glY0, bayV1], [bayU1, glY0 + frontWallH, bayV1], [bayU0, glY0 + frontWallH, bayV1], glCol, glE);
  // Sloped glass skylight roof plane
  f.quad(
    f.b.g,
    [bayU0, glY0 + frontWallH, bayV1],
    [bayU1, glY0 + frontWallH, bayV1],
    [bayU1, glY0 + backRidgeH, bayV0],
    [bayU0, glY0 + backRidgeH, bayV0],
    shade(glCol, 1.08),
    glE
  );
  // Side trapezoidal glass walls (+u and -u)
  f.quad(f.b.g, [bayU1, glY0, bayV1], [bayU1, glY0, bayV0], [bayU1, glY0 + backRidgeH, bayV0], [bayU1, glY0 + frontWallH, bayV1], shade(glCol, 0.94), glE);
  f.quad(f.b.g, [bayU0, glY0, bayV0], [bayU0, glY0, bayV1], [bayU0, glY0 + frontWallH, bayV1], [bayU0, glY0 + backRidgeH, bayV0], shade(glCol, 0.94), glE);

  // Crisp brushed-aluminum conservatory structural rafters & mullions (near-LOD detail)
  detail(f, () => {
    const ribs = Math.max(4, Math.min(7, Math.round(w / 0.16)));
    for (let i = 0; i < ribs; i++) {
      const ru = bayU0 + ((bayU1 - bayU0) * i) / (ribs - 1);
      emitStrut(f, met, [ru, glY0, bayV1 + 0.006], [ru, glY0 + frontWallH + 0.004, bayV1 + 0.006], 0.005, steel);
      emitStrut(f, met, [ru, glY0 + frontWallH + 0.006, bayV1 + 0.004], [ru, glY0 + backRidgeH + 0.006, bayV0], 0.0055, alum);
    }
    emitStrut(f, met, [bayU0 - 0.004, glY0 + frontWallH + 0.006, bayV1 + 0.006], [bayU1 + 0.004, glY0 + frontWallH + 0.006, bayV1 + 0.006], 0.006, alum);
  });
  void d;
  glassPlanters(lot.f, lot.hu, lot.hv);
}

/** 3. Bauhaus Ribbon-Window Cube Townhouse: clean white geometric volumes, corner wrap-around steel windows & rooftop parapet terrace. */
export function buildGlassBauhausTownhouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const white = wc(MIES_WHITE);
  const steel = wc(STEEL_CHARCOAL);
  const glass = wc(AZURE_GLASS);
  const turf = wc(TERRACE_TURF);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[1]), 0, 0.01);

  const wu0 = u0 + 0.020;
  const wu1 = u1 - 0.020;
  const wv0 = v0 + 0.020;
  const wv1 = v1 - 0.022;

  // Lower Bauhaus interlocking white prism with wrap-around horizontal ribbon glazing
  const y1 = emitCurtainRingStack(
    f,
    () => rectRing(wu0, wv0, wu1, wv1),
    0.012,
    0.22,
    2,
    white,
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed,
    white,
    false
  );

  // Crisp Bauhaus dark-steel horizontal ribbon window sill bands
  f.rbox(s, wu0 - 0.005, wv0 - 0.005, wu1 + 0.005, wv1 + 0.005, 0.012 + 0.11, 0.010, steel);

  // Offset upper cube penthouse volume tucked to (-u, -v), creating a sunny L-shaped Bauhaus roof terrace
  const pU1 = wu0 + (wu1 - wu0) * 0.68;
  const pV1 = wv0 + (wv1 - wv0) * 0.66;
  const y2 = emitCurtainRingStack(
    f,
    () => rectRing(wu0 + 0.008, wv0 + 0.008, pU1, pV1),
    y1 + 0.004,
    0.10,
    2,
    white,
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed + 23,
    white,
    false
  );

  // Crisp Bauhaus tubular-steel terrace railing & framed green planter along the lower roof terrace
  f.rbox(
    f.b.g,
    wu0 + 0.016,
    wv1 - 0.012,
    wu1 - 0.016,
    wv1 - 0.006,
    y1 + 0.005,
    0.036,
    dayGlassTint(glass, COOL_LIT, on, 0.12),
    { e: 0 }
  );
  f.rbox(s, wu0 + 0.014, wv1 - 0.013, wu1 - 0.014, wv1 - 0.005, y1 + 0.042, 0.006, steel);
  if (w > 0.34 && d > 0.34) {
    framedGreenDeck(f, pU1 + 0.014, wv0 + 0.016, wu1 - 0.016, wv1 - 0.022, y1, 0.018, white, turf);
  }

  // Clean articulated top cube roof cap
  framedRoofCap(f, wu0 + 0.008, wv0 + 0.008, pU1, pV1, y2, 0.020, 0.016, white, ROOF_MEMBRANE);
  glassPlanters(lot.f, lot.hu, lot.hv);
}

/** 4. Double-Height Steel & Glass Design Studio: sawtooth glass-and-steel studio roof with cantilevered mezzanine terrace. */
export function buildGlassLoftStudio(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const steel = wc(STEEL_CHARCOAL);
  const alum = wc(ALUMINUM);
  const glass = wc(CRYSTAL_GLASS);
  const wood = wc(DECK_WOOD);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[1]), 0, 0.01);

  const wu0 = u0 + 0.020;
  const wu1 = u1 - 0.020;
  const wv0 = v0 + 0.020;
  const wv1 = v1 - 0.036;
  const studioH = 0.30;

  // Double-height steel & glass studio volume
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(wu0, wv0, wu1, wv1),
    0.012,
    studioH,
    3,
    steel,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    alum,
    false
  );

  // Cantilevered mezzanine timber terrace balcony projecting cleanly on street front (+v)
  const balY = 0.012 + studioH * 0.48;
  f.box(s, (wu0 + wu1) * 0.5, balY, wv1 + 0.019, wu1 - wu0 - 0.048, 0.014, 0.026, wood, { noBottom: false });
  f.rbox(
    f.b.g,
    wu0 + 0.026,
    wv1 + 0.026,
    wu1 - 0.026,
    wv1 + 0.031,
    balY + 0.016,
    0.034,
    dayGlassTint(glass, COOL_LIT, on, 0.12),
    { e: 0 }
  );

  // Signature 3-bay architectural sawtooth skylight roof (north-light vertical glazing + aluminum metal slopes)
  const bays = 3;
  const spanV = wv1 - wv0;
  const bayD = spanV / bays;
  const toothH = 0.092;
  const rY = yTop + 0.004;
  const glCol = boarded ? rgb('#353e47') : dayGlassTint(glass, COOL_LIT, on, 0.14);
  const glE = on ? 0.58 : 0;

  for (let i = 0; i < bays; i++) {
    const bv0 = wv0 + i * bayD + 0.002;
    const bv1 = wv0 + (i + 1) * bayD - 0.002;
    // Vertical north-light glass face facing +v
    f.quad(f.b.g, [wu0, rY, bv1], [wu1, rY, bv1], [wu1, rY + toothH, bv1], [wu0, rY + toothH, bv1], glCol, glE);
    // Sloped brushed-aluminum metal back roof slope
    f.quad(met, [wu1, rY, bv0], [wu0, rY, bv0], [wu0, rY + toothH, bv1], [wu1, rY + toothH, bv1], alum);
    // Crisp triangular steel end gables (using f.tri -> zero degenerate triangles!)
    f.tri(s, [wu0, rY, bv0], [wu0, rY, bv1], [wu0, rY + toothH, bv1], steel);
    f.tri(s, [wu1, rY, bv1], [wu1, rY, bv0], [wu1, rY + toothH, bv1], shade(steel, 1.08));
  }
  glassPlanters(lot.f, lot.hu, lot.hv);
}

// ================================================================== MEDIUM DENSITY (D2, 6)

/** 5. Vaulted Glass-Atrium Commercial Galleria: twin silver-glass wings bridged by a dramatic pitched/arched central glass skylight atrium. */
export function buildGlassGalleriaBlock(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const silver = wc(SILVER_BRIGHT);
  const alum = wc(ALUMINUM);
  const glass = wc(CRYSTAL_GLASS);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);

  const scaleH = Math.min(1.24, Math.max(0.95, heightScale));
  const wingH = 0.48 * scaleH;
  const wu0 = u0 + 0.014;
  const wu1 = u1 - 0.014;
  const wv0 = v0 + 0.018;
  const wv1 = v1 - 0.018;

  // Twin symmetrical silver-glass galleria wings flanking a central glazed atrium hall
  const atrW = Math.max(0.18, w * 0.28);
  const wingW = (wu1 - wu0 - atrW) * 0.5;
  const lU0 = wu0;
  const lU1 = wu0 + wingW;
  const rU0 = wu1 - wingW;
  const rU1 = wu1;

  const yLeft = emitCurtainRingStack(
    f,
    () => rectRing(lU0, wv0, lU1, wv1),
    0.012,
    wingH,
    4,
    silver,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    silver,
    true
  );
  const yRight = emitCurtainRingStack(
    f,
    () => rectRing(rU0, wv0, rU1, wv1),
    0.012,
    wingH,
    4,
    silver,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed + 29,
    silver,
    true
  );
  const yWingTop = Math.max(yLeft, yRight);
  framedRoofCap(f, lU0, wv0, lU1, wv1, yLeft, 0.022, 0.016, silver, ROOF_MEMBRANE);
  framedRoofCap(f, rU0, wv0, rU1, wv1, yRight, 0.022, 0.016, silver, ROOF_MEMBRANE);

  // Central recessed glazed atrium lobby between the two wings (clean 0.008 clearance on both sides)
  const aU0 = lU1 + 0.008;
  const aU1 = rU0 - 0.008;
  const aV0 = wv0 + 0.018;
  const aV1 = wv1 - 0.018;
  const yAtrBase = emitCurtainRingStack(
    f,
    () => rectRing(aU0, aV0, aU1, aV1),
    0.012,
    wingH * 0.84,
    4,
    alum,
    boarded ? rgb('#353e47') : shade(glass, 1.08),
    WARM_LIT,
    on,
    seed + 53,
    alum,
    true
  );

  // Dramatic vaulted glass skylight canopy rising cleanly above the twin wings (far LOD!)
  const archY0 = yAtrBase + 0.004;
  const archRise = Math.max(0.11, wingH * 0.24) + Math.max(0, yWingTop - yAtrBase);
  const segs = 6;
  const glCol = boarded ? rgb('#353e47') : dayGlassTint(glass, COOL_LIT, on, 0.15);
  const glE = on ? 0.155 : 0;
  const midU = (aU0 + aU1) * 0.5;
  const radU = (aU1 - aU0) * 0.5;

  const arcPt = (k: number): [number, number] => {
    const a = (k / segs) * Math.PI;
    return [midU - Math.cos(a) * radU, archY0 + Math.sin(a) * archRise];
  };
  for (let k = 0; k < segs; k++) {
    const [x0, y0] = arcPt(k);
    const [x1, y1] = arcPt(k + 1);
    // Glass barrel vault segments spanning aV0..aV1
    f.quad(f.b.g, [x0, y0, aV1], [x1, y1, aV1], [x1, y1, aV0], [x0, y0, aV0], shade(glCol, 0.96 + (k % 2) * 0.06), glE);
    // End fan triangles closing the front (+v) and back (-v) vault lunettes
    f.tri(f.b.g, [midU, archY0, aV1], [x1, y1, aV1], [x0, y0, aV1], glCol, glE);
    f.tri(f.b.g, [midU, archY0, aV0], [x0, y0, aV0], [x1, y1, aV0], shade(glCol, 0.9), glE);
  }
  // Crisp structural aluminum arch ribs along the vault (near-LOD detail)
  detail(f, () => {
    const ribV = [aV0, (aV0 + aV1) * 0.5, aV1];
    for (const rv of ribV) {
      for (let k = 0; k < segs; k++) {
        const [x0, y0] = arcPt(k);
        const [x1, y1] = arcPt(k + 1);
        emitStrut(f, met, [x0, y0 + 0.005, rv], [x1, y1 + 0.005, rv], 0.005, alum);
      }
    }
  });
  glassPlanters(lot.f, lot.hu, lot.hv);
}

/** 6. Offset Cantilevered Glass Condo Block: dramatically shifted alternating glass-and-aluminum floor blocks with recessed balconies. */
export function buildGlassCantileverLoft(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const alum = wc(ALUMINUM);
  const silver = wc(SILVER_BRIGHT);
  const glass = wc(ICE_GLASS);
  const wood = wc(DECK_WOOD);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);

  const scaleH = Math.min(1.24, Math.max(0.95, heightScale));
  const blockH = 0.140 * scaleH;
  const bHw = w * 0.36;
  const bHd = d * 0.35;
  const shiftU = Math.min(w * 0.075, hu - 0.032 - bHw);
  const shiftV = Math.min(d * 0.065, hv - 0.032 - bHd);

  const offsets: Array<[number, number]> = [
    [-shiftU * 0.5, -shiftV * 0.4],
    [shiftU, shiftV * 0.8],
    [-shiftU, shiftV * 0.3],
    [shiftU * 0.6, -shiftV * 0.6],
  ];

  let curY = 0.012;
  let lastU = 0;
  let lastV = 0;
  for (let i = 0; i < offsets.length; i++) {
    const [cu, cv] = offsets[i];
    // Crisp aluminum floor transfer plate separating alternating shifted cubes (zero coplanar overlap!)
    if (i > 0) {
      f.box(s, cu, curY, cv, bHw * 2, 0.014, bHd * 2, silver, { noBottom: false });
      curY += 0.018;
    }
    const yEnd = emitCurtainRingStack(
      f,
      () => rectRing(cu - bHw, cv - bHd, cu + bHw, cv + bHd),
      curY,
      blockH,
      2,
      i % 2 === 0 ? alum : silver,
      boarded ? rgb('#353e47') : glass,
      WARM_LIT,
      on,
      seed + i * 23,
      wood,
      false
    );

    // Recessed warm-wood balcony deck & glass balustrade on the exposed overhang shoulder
    if (i > 0) {
      const balU0 = cu > lastU ? lastU - bHw + 0.018 : cu + bHw + 0.008;
      const balU1 = cu > lastU ? cu - bHw - 0.008 : lastU + bHw - 0.018;
      if (balU1 - balU0 > 0.035) {
        f.rbox(
          f.b.g,
          balU0,
          lastV + bHd - 0.010,
          balU1,
          lastV + bHd - 0.004,
          curY - 0.014,
          0.034,
          dayGlassTint(glass, COOL_LIT, on, 0.12),
          { e: 0 }
        );
      }
    }
    curY = yEnd + 0.004;
    lastU = cu;
    lastV = cv;
  }

  // Crisp top cube parapet & recessed membrane roof
  framedRoofCap(f, lastU - bHw, lastV - bHd, lastU + bHw, lastV + bHd, curY - 0.004, 0.022, 0.016, silver, ROOF_MEMBRANE);
  glassPlanters(lot.f, lot.hu, lot.hv);
}

/** 7. Brushed-Steel Louvered Tech Office: crisp aluminum vertical brise-soleil louvers wrapping azure glass + rooftop solar deck. */
export function buildGlassLouverExchange(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const alum = wc(ALUMINUM);
  const steel = wc(STEEL_CHARCOAL);
  const glass = wc(AZURE_GLASS);
  const pv = wc(SOLAR_PV);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);

  const scaleH = Math.min(1.24, Math.max(0.95, heightScale));
  const totalH = 0.56 * scaleH;
  const hw = w * 0.41;
  const hd = d * 0.38;

  // Sleek azure-glass tech office block
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    0.012,
    totalH,
    5,
    steel,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    alum,
    true
  );

  // Crisp vertical brushed-steel brise-soleil fins around all four facades (near-LOD detail -> zero zoom-0.56 moiré)
  const finH = yTop - 0.012;
  detail(f, () => {
    const frontN = Math.max(7, Math.min(15, Math.round((hw * 2) / 0.09)));
    for (let i = 0; i < frontN; i++) {
      const fu = -hw * 0.94 + (hw * 1.88 * i) / (frontN - 1);
      f.box(met, fu, 0.012, hd + 0.012, 0.008, finH, 0.016, alum);
      f.box(met, fu, 0.012, -hd - 0.012, 0.008, finH, 0.016, alum);
    }
    const sideN = Math.max(5, Math.min(11, Math.round((hd * 2) / 0.10)));
    for (let i = 0; i < sideN; i++) {
      const fv = -hd * 0.90 + (hd * 1.80 * i) / (sideN - 1);
      f.box(met, hw + 0.012, 0.012, fv, 0.016, finH, 0.008, alum);
      f.box(met, -hw - 0.012, 0.012, fv, 0.016, finH, 0.008, alum);
    }
  });
  // Crisp horizontal aluminum tie-band mid-height
  f.rbox(met, -hw - 0.022, -hd - 0.022, hw + 0.022, hd + 0.022, 0.012 + finH * 0.5, 0.012, shade(alum, 1.06));

  // Articulated 5th-facade roof parapet + angled rooftop photovoltaic solar-panel canopy deck (far LOD!)
  const capTop = framedRoofCap(f, -hw, -hd, hw, hd, yTop, 0.024, 0.018, alum, ROOF_MEMBRANE);
  const pvRows = 2;
  const pvW = hw * 1.48;
  const pvD = hd * 0.62;
  for (let r = 0; r < pvRows; r++) {
    const cv = -hd * 0.36 + r * hd * 0.74;
    const vA = cv - pvD * 0.45;
    const vB = cv + pvD * 0.45;
    // Aluminum support stanchions
    f.box(met, -pvW * 0.38, capTop - 0.014, cv, 0.012, 0.036, 0.012, steel);
    f.box(met, pvW * 0.38, capTop - 0.014, cv, 0.012, 0.036, 0.012, steel);
    // Tilted solar array panel (clean angled quad)
    const yLo = capTop + 0.018;
    const yHi = capTop + 0.046;
    f.quad(f.b.g, [-pvW * 0.5, yLo, vB], [pvW * 0.5, yLo, vB], [pvW * 0.5, yHi, vA], [-pvW * 0.5, yHi, vA], pv, 0);
    f.box(s, 0, yLo - 0.004, vB, pvW, 0.006, 0.006, alum);
  }
  glassPlanters(lot.f, lot.hu, lot.hv);
}

/** 8. Twin Mid-Rise Glass Blocks with Sky-Bridge: two sleek 5-story curtain-wall blocks joined high above ground by a suspended glass sky-bridge. */
export function buildGlassSkybridgeDuplex(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const silver = wc(SILVER_BRIGHT);
  const glass = wc(TEAL_GLASS);
  const turf = wc(TERRACE_TURF);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);

  const scaleH = Math.min(1.24, Math.max(0.95, heightScale));
  const hLeft = 0.60 * scaleH;
  const hRight = 0.54 * scaleH;
  const wu0 = u0 + 0.016;
  const wu1 = u1 - 0.016;
  const wv0 = v0 + 0.020;
  const wv1 = v1 - 0.020;

  // Generous central courtyard gap spanned by the suspended sky-bridge
  const gap = Math.max(0.16, w * 0.24);
  const blockW = (wu1 - wu0 - gap) * 0.5;
  const lU0 = wu0;
  const lU1 = wu0 + blockW;
  const rU0 = wu1 - blockW;
  const rU1 = wu1;

  // Landscaped central plaza deck between the two mid-rise blocks
  framedGreenDeck(f, lU1 + 0.012, wv0 + 0.024, rU0 - 0.012, wv1 - 0.024, 0.010, 0.014, silver, turf);

  // Twin sleek curtain-wall blocks
  const yL = emitCurtainRingStack(
    f,
    () => rectRing(lU0, wv0, lU1, wv1),
    0.012,
    hLeft,
    5,
    silver,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    silver,
    true
  );
  const yR = emitCurtainRingStack(
    f,
    () => rectRing(rU0, wv0, rU1, wv1),
    0.012,
    hRight,
    5,
    silver,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed + 37,
    silver,
    true
  );

  // Suspended high-level illuminated glass sky-bridge spanning between lU1 and rU0 (clean 0.005 inset clearance)
  const brY = 0.012 + hRight * 0.62;
  const brD = Math.min(d * 0.34, (wv1 - wv0) * 0.52);
  emitGlassSkybridge(f, lU1 + 0.004, rU0 - 0.004, -brD * 0.5, brD * 0.5, brY, 0.095, silver, glass, on, boarded);

  // Crisp roof parapets & penthouse mechanical cubes
  framedRoofCap(f, lU0, wv0, lU1, wv1, yL, 0.022, 0.016, silver, ROOF_MEMBRANE);
  framedRoofCap(f, rU0, wv0, rU1, wv1, yR, 0.022, 0.016, silver, ROOF_MEMBRANE);
  f.box(s, (lU0 + lU1) * 0.5, yL + 0.010, 0, blockW * 0.48, 0.042, (wv1 - wv0) * 0.42, shade(silver, 0.90));
  glassPlanters(lot.f, lot.hu, lot.hv);
}

/** 9. Faceted Curtain-Wall Terraced Apartment: chamfered octagonal-corner glass residential block with stepped penthouse decks. */
export function buildGlassCrystalTerrace(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const silver = wc(SILVER_BRIGHT);
  const titan = wc(TITANIUM);
  const glass = wc(CRYSTAL_GLASS);
  const turf = wc(TERRACE_TURF);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);

  const scaleH = Math.min(1.24, Math.max(0.95, heightScale));
  const hw1 = w * 0.43;
  const hd1 = d * 0.41;
  const ch1 = Math.min(hw1, hd1) * 0.34;

  // Tier 1: Chamfered octagonal-corner residential curtain-wall base
  const h1 = 0.28 * scaleH;
  const y1 = emitCurtainRingStack(
    f,
    () => chamferedRectRing(hw1, hd1, ch1),
    0.012,
    h1,
    3,
    silver,
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed,
    silver,
    false
  );

  // Crisp white octagonal terrace parapet collar around Tier 1 deck
  const colRing0 = chamferedRectRing(hw1 * 0.99, hd1 * 0.99, ch1);
  emitLoft(f, s, colRing0, colRing0, y1 + 0.004, y1 + 0.026, silver, shade(silver, 1.04), 0, true);

  // Tier 2: Stepped faceted crystal mid-tier with framed green corner planter
  const hw2 = hw1 * 0.78;
  const hd2 = hd1 * 0.78;
  const ch2 = Math.min(hw2, hd2) * 0.34;
  const h2 = 0.22 * scaleH;
  const y2 = emitCurtainRingStack(
    f,
    () => chamferedRectRing(hw2, hd2, ch2),
    y1 + 0.030,
    h2,
    2,
    titan,
    boarded ? rgb('#353e47') : shade(glass, 1.05),
    WARM_LIT,
    on,
    seed + 29,
    silver,
    false
  );

  // Tier 3: Crown glass penthouse jewel + framed green rooftop terrace
  const hw3 = hw2 * 0.72;
  const hd3 = hd2 * 0.72;
  const ch3 = Math.min(hw3, hd3) * 0.32;
  const h3 = 0.12 * scaleH;
  const y3 = emitCurtainRingStack(
    f,
    () => chamferedRectRing(hw3, hd3, ch3),
    y2 + 0.004,
    h3,
    2,
    silver,
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed + 53,
    silver,
    false
  );
  framedGreenDeck(f, -hw3 * 0.68, -hd3 * 0.68, hw3 * 0.68, hd3 * 0.68, y3, 0.020, silver, turf);
  glassPlanters(lot.f, lot.hu, lot.hv);
}

/** 10. Stepped-Ribbon Glass Media Center: horizontal projecting white-steel slab ribbons wrapping recessed curved/chamfered blue glass. */
export function buildGlassWaveFacadeBlock(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const white = wc(MIES_WHITE);
  const glass = wc(COBALT_GLASS);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);

  const scaleH = Math.min(1.24, Math.max(0.95, heightScale));
  const totalH = 0.58 * scaleH;
  const hw = w * 0.41;
  const hd = d * 0.37;
  const ch = Math.min(hw, hd) * 0.30;

  // Recessed chamfered cobalt-blue curtain-wall media core
  const yTop = emitCurtainRingStack(
    f,
    () => chamferedRectRing(hw * 0.90, hd * 0.90, ch * 0.9),
    0.012,
    totalH,
    5,
    shade(white, 0.88),
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    white,
    true
  );

  // Signature undulating projecting horizontal white-steel wave-ribbon slabs wrapping outside the recessed glass!
  const ribbons = 6;
  for (let i = 0; i < ribbons; i++) {
    const t = i / (ribbons - 1);
    const ry = 0.012 + 0.055 + t * (totalH - 0.065);
    // Gentle sculptural horizontal wave modulation (strictly within lot bounds)
    const wave = 1.0 + Math.sin(t * Math.PI * 2.0) * 0.07;
    const rHw = Math.min(hu - 0.024, hw * 1.01 * wave);
    const rHd = Math.min(hv - 0.024, hd * 1.01 * (2.0 - wave));
    const ring = chamferedRectRing(rHw, rHd, ch);
    emitLoft(f, s, ring, ring, ry, ry + 0.018, white, shade(white, 1.04), 0, true);
  }

  // Sculpted cantilevered media crown roof deck + glowing rooftop studio lantern capped with separate opaque roof slab
  const capRing = chamferedRectRing(hw * 0.96, hd * 0.96, ch);
  emitLoft(f, s, capRing, capRing, yTop + 0.004, yTop + 0.032, white, ROOF_MEMBRANE, 0, true);
  const lanY0 = yTop + 0.038;
  const lanH = 0.044;
  const lanHw = hw * 0.53;
  const lanHd = hd * 0.44;
  const lanRing = rectRing(-lanHw, -lanHd, lanHw, lanHd);
  emitLoft(
    f,
    f.b.g,
    lanRing,
    lanRing,
    lanY0,
    lanY0 + lanH,
    boarded ? rgb('#353e47') : dayGlassTint(glass, COOL_LIT, on, 0.14),
    white,
    on ? 0.158 : 0,
    true
  );
  f.box(s, 0, lanY0 + lanH + 0.002, 0, hw * 1.10, 0.008, hd * 0.92, white);
  glassPlanters(lot.f, lot.hu, lot.hv);
}

// ================================================================== HIGH DENSITY (D3 — BESPOKE GLASS METROPOLIS SKYSCRAPERS, 10)

/** 11. Silver-Steel Diagrid Crystalline Spire: tapered chamfered azure-glass tower wrapped in crisp silver diagrid X-struts to a sharp spire! */
export function buildGlassDiagridSpire(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const silver = wc(SILVER_BRIGHT);
  const glass = wc(AZURE_GLASS);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  glassPlaza(lot.f, lot.hu, lot.hv);

  const podH = 0.072;
  const baseR = Math.min(w, d) * 0.42;
  const podRing = chamferedRectRing(baseR, baseR, baseR * 0.28);
  emitLoft(f, s, podRing, podRing, 0.012, 0.012 + podH, shade(silver, 0.88), silver, 0, true);

  const shaftH = Math.max(1.38, 1.66 * heightScale);
  const yStart = 0.012 + podH + 0.004;
  const ringAt = (t: number, expand = 0): Pt2[] => {
    const r = baseR * (0.94 - 0.44 * t) + expand;
    return chamferedRectRing(r, r, r * 0.28);
  };

  // Tapered crystalline azure-glass shaft
  const yTop = emitCurtainRingStack(
    f,
    (t) => ringAt(t, 0),
    yStart,
    shaftH,
    Math.max(12, Math.round(14 * heightScale)),
    silver,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    silver,
    true
  );

  // Crisp silver-steel external diagrid X-bracing wrapping all 4 major faces (near-LOD detail -> zero zoom-0.56 moiré)
  detail(f, () => {
    const diagTiers = Math.max(5, Math.min(9, Math.round(shaftH / 0.26)));
    for (let ti = 0; ti < diagTiers; ti++) {
      const t0 = ti / diagTiers;
      const t1 = (ti + 1) / diagTiers;
      const y0 = yStart + t0 * shaftH;
      const y1 = yStart + t1 * shaftH;
      const r0 = ringAt(t0, 0.014);
      const r1 = ringAt(t1, 0.014);
      // Connect major wide edges (indices 0, 2, 4, 6) with crisp X-diagrids
      for (let e = 0; e < 8; e += 2) {
        const n = (e + 1) % 8;
        emitStrut(f, met, [r0[e][0], y0, r0[e][1]], [r1[n][0], y1, r1[n][1]], 0.0065, silver);
        emitStrut(f, met, [r0[n][0], y0, r0[n][1]], [r1[e][0], y1, r1[e][1]], 0.0065, silver);
      }
    }
  });

  // Faceted crystalline glass & steel spire crown tapering smoothly to a needle tip (far LOD!)
  const crownH = Math.max(0.28, 0.30 * Math.min(1.4, heightScale));
  const cBase = ringAt(1, 0);
  const cMid = chamferedRectRing(baseR * 0.22, baseR * 0.22, baseR * 0.06);
  const cTip = chamferedRectRing(0.012, 0.012, 0.003);
  emitLoft(
    f,
    f.b.g,
    cBase,
    cMid,
    yTop + 0.004,
    yTop + 0.004 + crownH * 0.55,
    boarded ? rgb('#353e47') : dayGlassTint(glass, COOL_LIT, on, 0.16),
    silver,
    on ? 0.165 : 0,
    false
  );
  emitLoft(f, met, cMid, cTip, yTop + 0.004 + crownH * 0.55, yTop + 0.004 + crownH, silver, shade(silver, 1.15), 0, true);
  f.cyl(met, 0, yTop + 0.006 + crownH, 0, 0.008, 0.14, silver, 6, 0.003);
  emitSpireBeacon(f, 0, 0, yTop + 0.148 + crownH, 0.009, 0.024, on, RED_BEACON);
}

/** 12. Twin Glass Megatowers with Double Sky-Bridge: paired tall tapered curtain-wall towers linked by TWO illuminated glass sky-bridges! */
export function buildGlassTwinSkybridge(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const silver = wc(SILVER_BRIGHT);
  const glass = wc(CRYSTAL_GLASS);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  glassPlaza(lot.f, lot.hu, lot.hv);

  const podH = 0.078;
  f.rbox(s, u0 + 0.008, v0 + 0.008, u1 - 0.008, v1 - 0.008, 0.012, podH, shade(silver, 0.88), { top: silver });

  const gap = Math.max(0.14, w * 0.22);
  const tW = (w * 0.88 - gap) * 0.5;
  const tHd = Math.min(d * 0.36, tW * 1.15);
  const towerH = Math.max(1.42, 1.70 * heightScale);
  const yStart = 0.012 + podH + 0.004;

  const leftC = -(gap * 0.5 + tW * 0.5);
  const rightC = gap * 0.5 + tW * 0.5;

  const towerTops: number[] = [];
  for (let side = 0; side < 2; side++) {
    const cu = side === 0 ? leftC : rightC;
    const h = side === 0 ? towerH : towerH * 0.94;
    const yT = emitCurtainRingStack(
      f,
      (t) => {
        const shrink = 1 - 0.16 * t;
        const hw = tW * 0.5 * shrink;
        const hd = tHd * shrink;
        return chamferedRectRing(hw, hd, Math.min(hw, hd) * 0.24, cu, 0);
      },
      yStart,
      h,
      Math.max(12, Math.round(14 * heightScale)),
      silver,
      boarded ? rgb('#353e47') : glass,
      COOL_LIT,
      on,
      seed + side * 41,
      silver,
      true
    );
    towerTops.push(yT);

    // Tapered crystalline metallic spire cap atop each twin tower
    const topHw = tW * 0.5 * 0.84;
    const topHd = tHd * 0.84;
    const c0 = chamferedRectRing(topHw, topHd, Math.min(topHw, topHd) * 0.24, cu, 0);
    const c1 = chamferedRectRing(0.014, 0.014, 0.004, cu, 0);
    emitLoft(f, met, c0, c1, yT + 0.004, yT + 0.14, silver, shade(silver, 1.15), 0, true);
    emitSpireBeacon(f, cu, 0, yT + 0.146, 0.008, 0.022, on, RED_BEACON);
  }

  // TWO dramatic illuminated glass sky-bridges connecting the twin towers at 42% and 76% height!
  const brFracs = [0.42, 0.76];
  for (const frac of brFracs) {
    const shrink = 1 - 0.16 * frac;
    const halfW = tW * 0.5 * shrink;
    const brU0 = leftC + halfW + 0.004;
    const brU1 = rightC - halfW - 0.004;
    const brY = yStart + towerH * frac;
    const brHd = tHd * shrink * 0.44;
    if (brU1 - brU0 > 0.03) {
      emitGlassSkybridge(f, brU0, brU1, -brHd, brHd, brY, 0.095, silver, glass, on, boarded);
    }
  }
}

/** 13. 60°-Twisting Chamfered Glass Tower: gracefully rotating octagonal silver-blue glass prism with illuminated crown ring! */
export function buildGlassTwistingPrism(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const silver = wc(SILVER_BRIGHT);
  const glass = wc(ICE_GLASS);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  glassPlaza(lot.f, lot.hu, lot.hv);

  // Strictly bounded radius so every rotated vertex stays comfortably inside [-hu + 0.02, hu - 0.02]
  const baseR = Math.min(w, d) * 0.41;
  const podH = 0.072;
  const podRing = regularRing(8, baseR * 1.02, baseR * 1.02, Math.PI / 8);
  emitLoft(f, s, podRing, podRing, 0.012, 0.012 + podH, shade(silver, 0.88), silver, 0, true);

  const towerH = Math.max(1.44, 1.72 * heightScale);
  const yStart = 0.012 + podH + 0.004;
  const totalTwist = Math.PI / 3; // 60 degrees smooth sculptural twist!

  const twistRing = (t: number, rScale = 1): Pt2[] => {
    const r = baseR * (0.98 - 0.18 * t) * rScale;
    const rot = Math.PI / 8 + t * totalTwist;
    return regularRing(8, r, r, rot);
  };

  const yTop = emitCurtainRingStack(
    f,
    (t) => twistRing(t, 1),
    yStart,
    towerH,
    Math.max(13, Math.round(15 * heightScale)),
    silver,
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed,
    silver,
    false
  );

  // Spiraling silver corner rib highlights accentuating the 60° twist (near-LOD detail -> zero zoom-0.56 moiré)
  detail(f, () => {
    const segs = 10;
    for (let corner = 0; corner < 8; corner += 2) {
      for (let k = 0; k < segs; k++) {
        const t0 = k / segs;
        const t1 = (k + 1) / segs;
        const p0 = twistRing(t0, 1.03)[corner];
        const p1 = twistRing(t1, 1.03)[corner];
        emitStrut(f, met, [p0[0], yStart + t0 * towerH, p0[1]], [p1[0], yStart + t1 * towerH, p1[1]], 0.006, silver);
      }
    }
  });

  // Illuminated octagonal glass crown ring + sculpted silver halo cap (far LOD!)
  const cY0 = yTop + 0.004;
  const cH = 0.088;
  const cBot = twistRing(1, 0.96);
  const cTop = twistRing(1.04, 0.88);
  emitLoft(
    f,
    f.b.g,
    cBot,
    cTop,
    cY0,
    cY0 + cH,
    boarded ? rgb('#353e47') : dayGlassTint(glass, COOL_LIT, on, 0.16),
    silver,
    on ? 0.164 : 0,
    true
  );
  const haloBot = twistRing(1.04, 0.96);
  emitLoft(f, met, haloBot, haloBot, cY0 + cH + 0.003, cY0 + cH + 0.022, silver, shade(silver, 1.15), 0, true);
  emitSpireBeacon(f, 0, 0, cY0 + cH + 0.026, 0.009, 0.024, on, RED_BEACON);
}

/** 14. Dramatically Cantilevered Observation Skyscraper: slender glass shaft supporting an asymmetric cantilevered sky-deck wing & beacon! */
export function buildGlassCantileverCrown(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const silver = wc(SILVER_BRIGHT);
  const steel = wc(STEEL_CHARCOAL);
  const glass = wc(AZURE_GLASS);
  const turf = wc(TERRACE_TURF);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  glassPlaza(lot.f, lot.hu, lot.hv);

  // Sleek podium plinth
  const podH = 0.074;
  f.rbox(s, u0 + 0.010, v0 + 0.010, u1 - 0.010, v1 - 0.010, 0.012, podH, shade(silver, 0.86), { top: silver });

  // Slender offset main shaft positioned cleanly on the -u side of the lot
  const sU0 = Math.max(u0 + 0.022, -w * 0.42);
  const sU1 = Math.min(u1 - 0.022, w * 0.10);
  const sV0 = -d * 0.34;
  const sV1 = d * 0.34;
  const towerH = Math.max(1.36, 1.64 * heightScale);
  const yStart = 0.012 + podH + 0.004;

  // Lower shaft up to the cantilevered sky-wing
  const lowH = towerH * 0.68;
  const yMid = emitCurtainRingStack(
    f,
    () => rectRing(sU0, sV0, sU1, sV1),
    yStart,
    lowH,
    Math.max(9, Math.round(10 * heightScale)),
    silver,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    silver,
    true
  );

  // Dramatic asymmetric cantilevered observation sky-wing jutting far out to +u (strictly within u1 - 0.018!)
  const wingU0 = sU0;
  const wingU1 = Math.min(u1 - 0.018, w * 0.45);
  const wingV0 = -d * 0.36;
  const wingV1 = d * 0.36;
  const trussY = yMid + 0.004;
  const trussH = 0.036;
  // Bold structural underside steel transfer slab & diagonal knee-brace struts back to main shaft!
  f.box(s, (wingU0 + wingU1) * 0.5, trussY, (wingV0 + wingV1) * 0.5, wingU1 - wingU0, trussH, wingV1 - wingV0, steel, { noBottom: false, top: silver });
  const braceDrop = Math.min(0.28, lowH * 0.28);
  for (const bv of [wingV0 + 0.03, wingV1 - 0.03]) {
    emitStrut(f, met, [sU1 + 0.006, trussY - braceDrop, bv], [wingU1 - 0.03, trussY, bv], 0.014, silver);
  }

  // Cantilevered glass observation wing stories
  const wingH = towerH * 0.24;
  const yWingTop = emitCurtainRingStack(
    f,
    () => rectRing(wingU0 + 0.004, wingV0 + 0.004, wingU1 - 0.004, wingV1 - 0.004),
    trussY + trussH + 0.004,
    wingH,
    Math.max(3, Math.round(4 * heightScale)),
    silver,
    boarded ? rgb('#353e47') : shade(glass, 1.08),
    COOL_LIT,
    on,
    seed + 37,
    silver,
    true
  );

  // Framed sky-garden observation deck on the cantilevered +u wing roof
  framedGreenDeck(f, sU1 + 0.016, wingV0 + 0.022, wingU1 - 0.020, wingV1 - 0.022, yWingTop, 0.024, silver, turf);

  // Upper crown spire box rising above the original -u core shaft
  const crownH = towerH * 0.16;
  const yCrownTop = emitCurtainRingStack(
    f,
    () => rectRing(sU0 + 0.012, sV0 + 0.012, sU1 - 0.012, sV1 - 0.012),
    yWingTop + 0.004,
    crownH,
    2,
    silver,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed + 61,
    silver,
    true
  );
  const cU = (sU0 + sU1) * 0.5;
  f.cyl(met, cU, yCrownTop + 0.004, 0, 0.011, 0.16, silver, 8, 0.004);
  emitSpireBeacon(f, cU, 0, yCrownTop + 0.168, 0.009, 0.024, on, RED_BEACON);
}

/** 15. Razor-Beveled Azure Curtain-Wall Blade: sleek diamond/rhomboid glass skyscraper tapering smoothly to a knife-edge diagonal crown! */
export function buildGlassBladeMonolith(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const silver = wc(SILVER_BRIGHT);
  const glass = wc(AZURE_GLASS);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  glassPlaza(lot.f, lot.hu, lot.hv);

  const hw = w * 0.44;
  const hd = Math.min(d * 0.36, hw * 0.82);
  const podH = 0.068;
  const podRing = bladeHexRing(hw, hd, hd * 0.18);
  emitLoft(f, s, podRing, podRing, 0.012, 0.012 + podH, shade(silver, 0.88), silver, 0, true);

  const shaftH = Math.max(1.40, 1.68 * heightScale);
  const yStart = 0.012 + podH + 0.004;

  // Sleek beveled diamond/blade glass prism tapering gently upward
  const ringAt = (t: number): Pt2[] => {
    const sU = 1 - 0.12 * t;
    const sV = 1 - 0.22 * t;
    return bladeHexRing(hw * sU, hd * sV, Math.max(0.016, hd * 0.16 * sV));
  };
  const yTop = emitCurtainRingStack(
    f,
    ringAt,
    yStart,
    shaftH,
    Math.max(13, Math.round(15 * heightScale)),
    silver,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    silver,
    true
  );

  // Dramatic razor-sloped diagonal blade crown (planar cut ascending cleanly from -u to +u, ZERO degenerate triangles!)
  const topRing = ringAt(1);
  const crownBaseY = yTop + 0.004;
  const crownRise = Math.max(0.28, 0.30 * Math.min(1.45, heightScale));
  const topHw = hw * 0.88;
  const yAtU = (u: number): number => crownBaseY + 0.036 + ((u + topHw) / (2 * topHw)) * crownRise;

  const glCol = boarded ? rgb('#353e47') : dayGlassTint(glass, COOL_LIT, on, 0.16);
  const glE = on ? 0.165 : 0;
  const n = topRing.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = topRing[i];
    const b = topRing[j];
    f.quad(
      f.b.g,
      [a[0], crownBaseY, a[1]],
      [b[0], crownBaseY, b[1]],
      [b[0], yAtU(b[0]), b[1]],
      [a[0], yAtU(a[0]), a[1]],
      shade(glCol, i % 2 === 0 ? 1.04 : 0.94),
      glE
    );
  }
  // Crisp silver diagonal knife-edge ridge frame along the angled crown rim (near-LOD detail)
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = topRing[i];
      const b = topRing[j];
      emitStrut(f, met, [a[0], yAtU(a[0]) + 0.004, a[1]], [b[0], yAtU(b[0]) + 0.004, b[1]], 0.007, silver);
    }
  });
  // Planar sloped metallic cap closing the diagonal crown (center at u=0, v=0)
  const cy = yAtU(0);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = topRing[i];
    const b = topRing[j];
    f.tri(met, [0, cy, 0], [a[0], yAtU(a[0]), a[1]], [b[0], yAtU(b[0]), b[1]], shade(silver, 1.06));
  }
  emitSpireBeacon(f, topHw - 0.015, 0, yAtU(topHw) + 0.010, 0.009, 0.024, on, RED_BEACON);
}

/** 16. Shifted Floating Glass-Cube Skyscraper: 4 vertically stacked, alternatingly offset glass-and-steel cubes with bright parapet terraces! */
export function buildGlassStackedCubes(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const silver = wc(SILVER_BRIGHT);
  const alum = wc(ALUMINUM);
  const glass = wc(CRYSTAL_GLASS);
  const turf = wc(TERRACE_TURF);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  glassPlaza(lot.f, lot.hu, lot.hv);

  const totalH = Math.max(1.38, 1.66 * heightScale);
  const cubeH = totalH * 0.235;
  const baseHw = w * 0.34;
  const baseHd = d * 0.34;
  const maxOffU = Math.min(w * 0.08, hu - 0.028 - baseHw);
  const maxOffV = Math.min(d * 0.08, hv - 0.028 - baseHd);

  const cubes: Array<{ cu: number; cv: number; scale: number; sOff: number }> = [
    { cu: -maxOffU * 0.5, cv: -maxOffV * 0.4, scale: 1.02, sOff: 0 },
    { cu: maxOffU * 0.9, cv: maxOffV * 0.7, scale: 0.96, sOff: 19 },
    { cu: -maxOffU * 0.85, cv: maxOffV * 0.4, scale: 0.90, sOff: 41 },
    { cu: maxOffU * 0.55, cv: -maxOffV * 0.6, scale: 0.84, sOff: 67 },
  ];

  let curY = 0.012;
  let lastCube = cubes[0];
  let lastHw = baseHw;
  let lastHd = baseHd;

  for (let i = 0; i < cubes.length; i++) {
    const cb = cubes[i];
    const hw = Math.min(baseHw * cb.scale, hu - 0.025 - Math.abs(cb.cu));
    const hd = Math.min(baseHd * cb.scale, hv - 0.025 - Math.abs(cb.cv));

    // Clean transfer collar slab between cubes prevents any coplanar top/bottom overlap!
    if (i > 0) {
      f.box(s, cb.cu, curY, cb.cv, hw * 2, 0.018, hd * 2, silver, { noBottom: false });
      curY += 0.022;
    }

    const yEnd = emitCurtainRingStack(
      f,
      () => rectRing(cb.cu - hw, cb.cv - hd, cb.cu + hw, cb.cv + hd),
      curY,
      cubeH,
      Math.max(3, Math.round(cubeH / 0.11)),
      i % 2 === 0 ? silver : alum,
      boarded ? rgb('#353e47') : shade(glass, 0.96 + i * 0.03),
      WARM_LIT,
      on,
      seed + cb.sOff,
      silver,
      false
    );

    // Bright white parapet frame around top of each cube terrace
    if (i === cubes.length - 1) {
      framedGreenDeck(f, cb.cu - hw, cb.cv - hd, cb.cu + hw, cb.cv + hd, yEnd, 0.026, silver, turf);
    } else {
      framedRoofCap(f, cb.cu - hw, cb.cv - hd, cb.cu + hw, cb.cv + hd, yEnd, 0.020, 0.016, silver, ROOF_MEMBRANE);
    }

    curY = yEnd + 0.026;
    lastCube = cb;
    lastHw = hw;
    lastHd = hd;
  }

  emitSpireBeacon(f, lastCube.cu, lastCube.cv, curY + 0.008, 0.009, 0.024, on, RED_BEACON);
  void lastHw;
  void lastHd;
}

/** 17. Cascading Faceted Crystal Setback Tower: sculptural 4-tier asymmetric crystalline setbacks with crisp aluminum ridge frames & spire! */
export function buildGlassSteppedCrystal(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const silver = wc(SILVER_BRIGHT);
  const glass = wc(ICE_GLASS);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  glassPlaza(lot.f, lot.hu, lot.hv);

  const totalH = Math.max(1.44, 1.74 * heightScale);
  const baseHw = w * 0.43;
  const baseHd = d * 0.41;

  // 4 sculptural cascading asymmetric setback crystal tiers stepping gracefully toward the (-u, -v) pinnacle!
  const tiers: Array<{ wF: number; dF: number; hF: number; cuF: number; cvF: number; sOff: number }> = [
    { wF: 1.0, dF: 1.0, hF: 0.32, cuF: 0.0, cvF: 0.0, sOff: 0 },
    { wF: 0.80, dF: 0.82, hF: 0.27, cuF: -0.07, cvF: -0.05, sOff: 23 },
    { wF: 0.60, dF: 0.62, hF: 0.23, cuF: -0.12, cvF: -0.09, sOff: 47 },
    { wF: 0.40, dF: 0.42, hF: 0.18, cuF: -0.16, cvF: -0.12, sOff: 71 },
  ];

  let curY = 0.012;
  let lastCu = 0;
  let lastCv = 0;
  let lastHw = baseHw * 0.4;
  let lastHd = baseHd * 0.4;

  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    const hw = baseHw * t.wF;
    const hd = baseHd * t.dF;
    const cu = baseHw * t.cuF;
    const cv = baseHd * t.cvF;
    const ch = Math.min(hw, hd) * 0.26;
    const h = totalH * t.hF;

    const yEnd = emitCurtainRingStack(
      f,
      () => chamferedRectRing(hw, hd, ch, cu, cv),
      curY,
      h,
      Math.max(3, Math.round(h / 0.11)),
      silver,
      boarded ? rgb('#353e47') : shade(glass, 0.94 + i * 0.04),
      COOL_LIT,
      on,
      seed + t.sOff,
      silver,
      true
    );

    // Crisp beveled aluminum crystal collar rim capping each cascading setback tier
    const r0 = chamferedRectRing(hw, hd, ch, cu, cv);
    const r1 = chamferedRectRing(hw * 0.94, hd * 0.94, ch * 0.94, cu, cv);
    emitLoft(f, met, r0, r1, yEnd + 0.004, yEnd + 0.030, silver, shade(silver, 1.12), 0, true);

    curY = yEnd + 0.034;
    lastCu = cu;
    lastCv = cv;
    lastHw = hw;
    lastHd = hd;
  }

  // Faceted crystal pyramid crown + slender silver needle spire (far LOD!)
  const pBase = chamferedRectRing(lastHw * 0.90, lastHd * 0.90, Math.min(lastHw, lastHd) * 0.24, lastCu, lastCv);
  const pTip = chamferedRectRing(0.012, 0.012, 0.003, lastCu, lastCv);
  const pyrH = Math.max(0.18, 0.20 * Math.min(1.4, heightScale));
  emitLoft(
    f,
    f.b.g,
    pBase,
    pTip,
    curY,
    curY + pyrH,
    boarded ? rgb('#353e47') : dayGlassTint(glass, COOL_LIT, on, 0.16),
    silver,
    on ? 0.164 : 0,
    true
  );
  f.cyl(met, lastCu, curY + pyrH + 0.002, lastCv, 0.008, 0.15, silver, 6, 0.003);
  emitSpireBeacon(f, lastCu, lastCv, curY + pyrH + 0.154, 0.009, 0.024, on, RED_BEACON);
}

/** 18. High-Tech Exposed White-Steel Exoskeleton Tower: crisp white external structural mega-frame + cross-bracing wrapping deep blue-teal curtain glass! */
export function buildGlassExoskeletonTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const white = wc(MIES_WHITE);
  const steel = wc(STEEL_CHARCOAL);
  const glass = wc(TEAL_GLASS);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  glassPlaza(lot.f, lot.hu, lot.hv);

  const hw = w * 0.39;
  const hd = d * 0.36;
  const towerH = Math.max(1.40, 1.68 * heightScale);

  // Recessed deep blue-teal high-tech curtain-wall glass core
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    0.012,
    towerH,
    Math.max(13, Math.round(15 * heightScale)),
    steel,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    white,
    true
  );

  // Crisp exposed white-steel external structural exoskeleton mega-columns & mega-bays (offset +0.022 outside glass!)
  const exU = hw + 0.022;
  const exV = hd + 0.022;
  const exH = yTop - 0.012 + 0.055;

  // 4 monumental corner mega-columns + 4 mid-face steel columns
  const colPts: Array<[number, number]> = [
    [-exU, -exV],
    [exU, -exV],
    [-exU, exV],
    [exU, exV],
    [0, -exV],
    [0, exV],
    [-exU, 0],
    [exU, 0],
  ];
  for (const [cu, cv] of colPts) {
    f.box(met, cu, 0.012, cv, 0.022, exH, 0.022, white);
  }

  // Mega-brace structural cross-X bays wrapping all 4 exterior sides (staggered depth planes -> zero coplanar overlap!)
  const megaBays = 4;
  for (let b = 0; b < megaBays; b++) {
    const y0 = 0.012 + (towerH * b) / megaBays;
    const y1 = 0.012 + (towerH * (b + 1)) / megaBays;
    // Horizontal white mega-belt ring beams at top of each mega-bay (cleanly separated at corners)
    f.box(met, 0, y1 - 0.008, exV, exU * 2 - 0.028, 0.018, 0.016, white);
    f.box(met, 0, y1 - 0.008, -exV, exU * 2 - 0.028, 0.018, 0.016, white);
    f.box(met, exU, y1 - 0.006, 0, 0.016, 0.014, exV * 2 - 0.032, white);
    f.box(met, -exU, y1 - 0.006, 0, 0.016, 0.014, exV * 2 - 0.032, white);

    // Bold exterior X cross-bracing struts (near-LOD detail -> zero zoom-0.56 moiré, staggered depth planes -> zero overlap)
    detail(f, () => {
      for (const sign of [-1, 1]) {
        const svA = sign * (exV - 0.003);
        const svB = sign * (exV + 0.002);
        emitStrut(f, met, [-exU + 0.012, y0 + 0.012, svA], [exU - 0.012, y1 - 0.012, svA], 0.0055, white);
        emitStrut(f, met, [exU - 0.012, y0 + 0.012, svB], [-exU + 0.012, y1 - 0.012, svB], 0.0055, white);

        const suA = sign * (exU - 0.003);
        const suB = sign * (exU + 0.002);
        emitStrut(f, met, [suA, y0 + 0.012, -exV + 0.012], [suA, y1 - 0.012, exV - 0.012], 0.0055, white);
        emitStrut(f, met, [suB, y0 + 0.012, exV - 0.012], [suB, y1 - 0.012, -exV + 0.012], 0.0055, white);
      }
    });
  }

  // Open high-tech rooftop structural portal frame + rooftop glass pavilion & twin masts
  const capTop = framedRoofCap(f, -hw, -hd, hw, hd, yTop, 0.024, 0.018, white, ROOF_MEMBRANE);
  // Top roof exoskeleton crown bridge trusses (staggered height by 0.003 at corners)
  emitStrut(f, met, [-exU, 0.012 + exH, exV], [exU, 0.012 + exH, exV], 0.009, white);
  emitStrut(f, met, [-exU, 0.012 + exH, -exV], [exU, 0.012 + exH, -exV], 0.009, white);
  emitStrut(f, met, [-exU, 0.012 + exH + 0.003, -exV + 0.012], [-exU, 0.012 + exH + 0.003, exV - 0.012], 0.008, white);
  emitStrut(f, met, [exU, 0.012 + exH + 0.003, -exV + 0.012], [exU, 0.012 + exH + 0.003, exV - 0.012], 0.008, white);
  // Rooftop twin high-tech comms masts
  for (const mu of [-hw * 0.36, hw * 0.36]) {
    f.cyl(met, mu, capTop + 0.002, 0, 0.009, 0.18, white, 6, 0.004);
    emitSpireBeacon(f, mu, 0, capTop + 0.184, 0.008, 0.022, on, RED_BEACON);
  }
  void s;
}

/** 19. Swept Angled-Crown Glass & Photovoltaic Tower: dramatic steeply sloped diagonal glass sail crown facing the sun! */
export function buildGlassSlopedSolarSail(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const silver = wc(SILVER_BRIGHT);
  const glass = wc(CRYSTAL_GLASS);
  const pv = wc(SOLAR_PV);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  glassPlaza(lot.f, lot.hu, lot.hv);

  const podH = 0.068;
  f.rbox(s, u0 + 0.010, v0 + 0.010, u1 - 0.010, v1 - 0.010, 0.012, podH, shade(silver, 0.88), { top: silver });

  const hw = w * 0.41;
  const hd = d * 0.37;
  const shaftH = Math.max(1.32, 1.60 * heightScale);
  const yStart = 0.012 + podH + 0.004;

  // Sleek rectangular glass shaft curving slightly inward near top
  const yTop = emitCurtainRingStack(
    f,
    (t) => rectRing(-hw * (1 - 0.05 * t), -hd, hw * (1 - 0.05 * t), hd),
    yStart,
    shaftH,
    Math.max(11, Math.round(13 * heightScale)),
    silver,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    silver,
    true
  );

  // Dramatic steeply sloped diagonal photovoltaic glass sail crown rising from front (+v) to tall rear peak (-v)!
  const topHw = hw * 0.95;
  const cY0 = yTop + 0.004;
  const frontH = 0.045;
  const backH = Math.max(0.38, 0.42 * Math.min(1.45, heightScale));
  const yFront = cY0 + frontH;
  const yBack = cY0 + backH;

  const glCol = boarded ? rgb('#353e47') : dayGlassTint(glass, COOL_LIT, on, 0.15);
  const glE = on ? 0.152 : 0;

  // Front (+v) low luminous transom & tall rear (-v) glazed crown wall
  f.quad(f.b.g, [-topHw, cY0, hd], [topHw, cY0, hd], [topHw, yFront, hd], [-topHw, yFront, hd], glCol, glE);
  f.quad(f.b.g, [topHw, cY0, -hd], [-topHw, cY0, -hd], [-topHw, yBack, -hd], [topHw, yBack, -hd], shade(glCol, 0.94), glE);
  // Steeply angled side trapezoidal glass walls (+u and -u)
  f.quad(f.b.g, [topHw, cY0, hd], [topHw, cY0, -hd], [topHw, yBack, -hd], [topHw, yFront, hd], shade(glCol, 0.98), glE);
  f.quad(f.b.g, [-topHw, cY0, -hd], [-topHw, cY0, hd], [-topHw, yFront, hd], [-topHw, yBack, -hd], shade(glCol, 0.92), glE);

  // Swept solar-photovoltaic sloped sail deck closing the angled crown (zero z-fighting!)
  f.quad(f.b.g, [-topHw, yFront, hd], [topHw, yFront, hd], [topHw, yBack, -hd], [-topHw, yBack, -hd], pv, 0);

  // Crisp silver perimeter frame & photovoltaic mullion grid bars (near-LOD detail -> zero zoom-0.56 moiré)
  detail(f, () => {
    const pvCols = 5;
    for (let i = 0; i < pvCols; i++) {
      const pu = -topHw + (topHw * 2 * i) / (pvCols - 1);
      emitStrut(f, met, [pu, yFront + 0.006, hd], [pu, yBack + 0.006, -hd], 0.006, silver);
    }
    const pvRows = 4;
    for (let r = 0; r < pvRows; r++) {
      const t = r / (pvRows - 1);
      const rv = hd - t * (hd * 2);
      const ry = yFront + t * (yBack - yFront) + 0.006;
      emitStrut(f, met, [-topHw, ry, rv], [topHw, ry, rv], 0.006, silver);
    }
  });

  // Slender architectural blade fin & beacon along the high rear solar ridge (-hd)
  emitSpireBeacon(f, 0, -hd + 0.02, yBack + 0.012, 0.009, 0.026, on, RED_BEACON);
}

/** 20. Monumental Split-Atrium Portal Megatower: twin curving/stepped curtain-wall legs merging at top into a giant crowned sky-bridge portal! */
export function buildGlassHelixPortal(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const silver = wc(SILVER_BRIGHT);
  const glass = wc(COBALT_GLASS);
  const crystal = wc(CRYSTAL_GLASS);
  const turf = wc(TERRACE_TURF);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  glassPlaza(lot.f, lot.hu, lot.hv);

  // Monumental granite & glass split-atrium plaza plinth
  const podH = 0.078;
  f.rbox(s, u0 + 0.008, v0 + 0.008, u1 - 0.008, v1 - 0.008, 0.012, podH, shade(silver, 0.88), { top: silver });
  const yStart = 0.012 + podH + 0.004;

  const totalH = Math.max(1.48, 1.78 * heightScale);
  const legH = totalH * 0.72;
  const hw = w * 0.43;
  const hd = Math.min(d * 0.35, hw * 0.86);

  // Framed landscaped courtyard garden centered directly beneath the monumental split portal arch
  const midGapBase = Math.max(0.14, hw * 0.56);
  framedGreenDeck(f, -midGapBase * 0.44, -hd * 0.72, midGapBase * 0.44, hd * 0.72, 0.012 + podH, 0.018, silver, turf);

  // Twin gracefully inward-leaning chamfered glass legs rising on left (-u) and right (+u)
  const legW = (hw * 2 - midGapBase) * 0.5;
  const legInnerBase = midGapBase * 0.5;
  const leanIn = Math.min(legInnerBase * 0.42, 0.09);

  const leftLegRing = (t: number): Pt2[] => {
    const shift = t * leanIn;
    const x0 = -hw + shift * 0.75;
    const x1 = -legInnerBase + shift;
    const cu = (x0 + x1) * 0.5;
    const lhw = (x1 - x0) * 0.5;
    const lhd = hd * (1 - 0.12 * t);
    return chamferedRectRing(lhw, lhd, Math.min(lhw, lhd) * 0.22, cu, 0);
  };
  const rightLegRing = (t: number): Pt2[] => {
    const shift = t * leanIn;
    const x0 = legInnerBase - shift;
    const x1 = hw - shift * 0.75;
    const cu = (x0 + x1) * 0.5;
    const lhw = (x1 - x0) * 0.5;
    const lhd = hd * (1 - 0.12 * t);
    return chamferedRectRing(lhw, lhd, Math.min(lhw, lhd) * 0.22, cu, 0);
  };

  const yLegL = emitCurtainRingStack(
    f,
    leftLegRing,
    yStart,
    legH,
    Math.max(10, Math.round(11 * heightScale)),
    silver,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    silver,
    true
  );
  const yLegR = emitCurtainRingStack(
    f,
    rightLegRing,
    yStart,
    legH,
    Math.max(10, Math.round(11 * heightScale)),
    silver,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed + 37,
    silver,
    true
  );
  const yLegsTop = Math.max(yLegL, yLegR);

  // Subtle mid-height translucent sky-bridge bracing the split atrium halfway up
  const midT = 0.46;
  const midInner = legInnerBase - midT * leanIn;
  if (midInner > 0.024) {
    emitGlassSkybridge(f, -midInner + 0.004, midInner - 0.004, -hd * 0.34, hd * 0.34, yStart + legH * midT, 0.075, silver, crystal, on, boarded);
  }

  // Monumental unified sky-bridge portal crown spanning seamlessly across both merged legs!
  const crownHw = hw - leanIn * 0.75;
  const crownHd = hd * 0.88;
  const bridgeSlabY = yLegsTop + 0.004;
  const bridgeSlabH = 0.036;
  const slabRing = chamferedRectRing(crownHw, crownHd, Math.min(crownHw, crownHd) * 0.20);
  emitLoft(f, s, slabRing, slabRing, bridgeSlabY, bridgeSlabY + bridgeSlabH, silver, shade(silver, 1.08), 0, true);

  // Upper merged crystalline portal crown stories
  const crownH = totalH * 0.26;
  const yCrownTop = emitCurtainRingStack(
    f,
    (t) => chamferedRectRing(crownHw * (1 - 0.14 * t), crownHd * (1 - 0.14 * t), Math.min(crownHw, crownHd) * 0.22),
    bridgeSlabY + bridgeSlabH + 0.004,
    crownH,
    Math.max(3, Math.round(4 * heightScale)),
    silver,
    boarded ? rgb('#353e47') : crystal,
    COOL_LIT,
    on,
    seed + 73,
    silver,
    true
  );

  // Illuminated sculpted twin-fin rooftop halo crown & central spire beacon (far LOD!)
  const finHw = crownHw * 0.82;
  const finHd = crownHd * 0.80;
  const cY = yCrownTop + 0.004;
  emitLoft(
    f,
    f.b.g,
    chamferedRectRing(finHw, finHd, Math.min(finHw, finHd) * 0.22),
    chamferedRectRing(finHw * 0.88, finHd * 0.88, Math.min(finHw, finHd) * 0.20),
    cY,
    cY + 0.072,
    boarded ? rgb('#353e47') : dayGlassTint(crystal, COOL_LIT, on, 0.16),
    silver,
    on ? 0.164 : 0,
    true
  );
  f.cyl(met, 0, cY + 0.074, 0, 0.011, 0.18, silver, 8, 0.004);
  emitSpireBeacon(f, 0, 0, cY + 0.256, 0.009, 0.026, on, RED_BEACON);
  void legW;
}
