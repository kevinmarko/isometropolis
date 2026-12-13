/**
 * NYC architectural style expansion #3 (20 high-craft procedural 3D buildings across D1, D2, D3):
 *
 *  - Low Density (D1, 4 builders):
 *      1. buildNycParkSlopeLimestone — Park Slope Bow-Front Limestone Townhouse
 *      2. buildNycChinatownTenement  — Chinatown Brick Tenement & Noodle Shop
 *      3. buildNycRedHookRowhouse    — Red Hook Federal Brick Rowhouse
 *      4. buildNycQueensBungalow     — Astoria Brick Two-Family Porch House
 *
 *  - Medium Density (D2, 6 builders):
 *      5. buildNycGramercyClub       — Gramercy Park Brick Townhouse Club
 *      6. buildNycFlatironLoft       — Ladies' Mile Beaux-Arts Storefront Loft
 *      7. buildNycAnsoniaHotel       — Upper West Side Beaux-Arts Turret Block (The Ansonia)
 *      8. buildNycBeresfordApt       — Central Park West Twin-Tower Pre-War (The Beresford)
 *      9. buildNycBrooklynWarehouse  — Navy Yard Sawtooth Brick Loft
 *     10. buildNycHudsonSquareLoft   — Hudson Square Industrial Print Loft
 *
 *  - High Density / Real NYC Skyscrapers (D3, 10 builders):
 *     11. buildNyc70Pine             — 70 Pine Street (Cities Service Building)
 *     12. buildNyc40WallStreet       — 40 Wall Street
 *     13. buildNycOneWorldwidePlaza  — One Worldwide Plaza
 *     14. buildNycLeverHouse         — Lever House (390 Park Ave)
 *     15. buildNyc270ParkAve         — 270 Park Avenue (JPMorgan Chase HQ)
 *     16. buildNyc53W53              — 53W53 (Jean Nouvel)
 *     17. buildNyc220CentralParkSouth — 220 Central Park South
 *     18. buildNycSpiralHudsonYards  — The Spiral (66 Hudson Blvd)
 *     19. buildNycOne57              — One57
 *     20. buildNycGEBuilding570Lex   — 570 Lexington Avenue (GE Building)
 */
import type { GeoBatch, RGB } from '../../geoKit.ts';
import { rgb, shade } from '../../geoKit.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  arcadeFront,
  awning,
  bayStack,
  chimneyStack,
  cornice,
  detail,
  lampPost,
  mansard,
  pad,
  pick,
  pitchedRoof,
  plinth,
  steppedGable,
  waterTank,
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
import { fireEscape, nycRoof, nycStreet, nycKerb } from './dressing.ts';

// ------------------------------------------------------------------ PALETTES
const PARK_SLOPE_STONE = rgb('#e4dac4');
const PARK_SLOPE_TRIM = rgb('#efe7d6');
const CHINATOWN_BRICK = rgb('#9c4032');
const CHINATOWN_RED = rgb('#c83428');
const CHINATOWN_GOLD = rgb('#dfae3c');
const REDHOOK_BRICK = rgb('#a54b38');
const REDHOOK_SLATE = rgb('#3f4852');
const QUEENS_BRICK: RGB[] = [rgb('#9d4c3b'), rgb('#8f4638'), rgb('#a85942')];

const GRAMERCY_BRICK = rgb('#8f3f33');
const GRAMERCY_STONE = rgb('#e3dac6');
const FLATIRON_CREAM = rgb('#ebe4d4');
const FLATIRON_COPPER = rgb('#5b9482');
const ANSONIA_CREAM = rgb('#ede5d4');
const ANSONIA_COPPER = rgb('#599684');
const BERESFORD_BUFF = rgb('#cfb68d');
const BERESFORD_STONE = rgb('#e5dac4');
const BERESFORD_COPPER = rgb('#528c7a');
const NAVY_BRICK = rgb('#8a3c30');
const NAVY_STEEL = rgb('#3e464f');
const HUDSON_TERRA = rgb('#b56446');
const HUDSON_BRICK = rgb('#974938');

const PINE70_STONE = rgb('#dfd3bc');
const PINE70_TRIM = rgb('#ece3d0');
const PINE70_GLASS = rgb('#4a5f72');

const WALL40_STONE = rgb('#ddd5c4');
const WALL40_COPPER = rgb('#579481');
const WALL40_GLASS = rgb('#495c6e');

const WWP_GRANITE = rgb('#c6aea0');
const WWP_BRICK = rgb('#a44839');
const WWP_COPPER = rgb('#578f7d');
const WWP_GLASS = rgb('#485d70');

const LEVER_AQUA = rgb('#5c949c');
const LEVER_STEEL = rgb('#cfd7dc');
const LEVER_GLASS = rgb('#5d8c96');

const PARK270_BRONZE = rgb('#6d574a');
const PARK270_BRONZE_HI = rgb('#876b59');
const PARK270_GLASS = rgb('#4a5c6c');

const W53_SLATE = rgb('#505866');
const W53_SILVER = rgb('#bcc5ce');
const W53_GLASS = rgb('#506d86');

const CPS220_STONE = rgb('#ebe4d6');
const CPS220_TRIM = rgb('#f3eee3');
const CPS220_GLASS = rgb('#4e6478');

const SPIRAL_GLASS = rgb('#658fae');
const SPIRAL_SILVER = rgb('#d4dce2');
const SPIRAL_GARDEN = rgb('#558f44');

const ONE57_GLASS = rgb('#5e88ad');
const ONE57_COBALT = rgb('#35567c');
const ONE57_SILVER = rgb('#cbd5de');

const GE570_SALMON = rgb('#cfa084');
const GE570_TERRA = rgb('#e0ba9e');
const GE570_GOLD = rgb('#d4ae52');
const GE570_GLASS = rgb('#4a5c6d');

// ------------------------------------------------------------------ SHARED HELPERS
function safePad(f: Frame, hu: number, hv: number, col: RGB, h = 0.01): void {
  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, col, 0, h);
}

/** Outward-facing pyramid fan from a decreasing-theta Pt2 ring to a single apex (zero degenerate tris). */
function emitPyramid(
  f: Frame,
  bat: GeoBatch,
  ring: readonly Pt2[],
  y0: number,
  apexU: number,
  apexY: number,
  apexV: number,
  col: RGB,
  e = 0
): void {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const b0 = ring[i];
    const b1 = ring[j];
    const c = shade(col, i % 2 === 0 ? 1.0 : 0.92);
    f.tri(bat, [b0[0], y0, b0[1]], [b1[0], y0, b1[1]], [apexU, apexY, apexV], c, e);
  }
}

/** Non-coplanar perimeter parapet + recessed roof membrane cleanly above `yRoof`. Returns membrane Y. */
function emitRoofDeck(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yRoof: number,
  parH: number,
  parTh: number,
  parCol: RGB,
  memCol: RGB
): number {
  const s = f.b.s;
  const ry = yRoof + 0.004;
  const du = u1 - u0;
  const dv = v1 - v0;
  const th = Math.min(parTh, du * 0.14, dv * 0.14);
  f.rbox(s, u0, v1 - th, u1, v1, ry, parH, parCol, { top: shade(parCol, 1.06) });
  f.rbox(s, u0, v0, u1, v0 + th, ry, parH, parCol, { top: shade(parCol, 1.06) });
  if (dv > th * 2 + 0.008) {
    f.rbox(s, u0, v0 + th + 0.002, u0 + th, v1 - th - 0.002, ry, parH, parCol, { top: shade(parCol, 1.06) });
    f.rbox(s, u1 - th, v0 + th + 0.002, u1, v1 - th - 0.002, ry, parH, parCol, { top: shade(parCol, 1.06) });
  }
  if (du > th * 2 + 0.016 && dv > th * 2 + 0.016) {
    f.flat(s, u0 + th + 0.004, v0 + th + 0.004, u1 - th - 0.004, v1 - th - 0.004, ry, memCol);
  }
  return ry;
}

/** Near-only non-emissive skylight muntin grid cleanly above a flat skylight glass box (`yTop + 0.002`). */
function emitSkylightMuntins(
  f: Frame,
  cu: number,
  cv: number,
  skW: number,
  skD: number,
  yTop: number,
  col: RGB
): void {
  detail(f, () => {
    const met = f.b.m;
    const hw = skW * 0.5;
    const hd = skD * 0.5;
    const th = 0.008;
    const mh = 0.006;
    const my = yTop + 0.002;
    f.rbox(met, cu - hw, cv + hd - th, cu + hw, cv + hd, my, mh, col);
    f.rbox(met, cu - hw, cv - hd, cu + hw, cv - hd + th, my, mh, col);
    if (skD > th * 2 + 0.010) {
      const mv0 = cv - hd + th + 0.002;
      const mv1 = cv + hd - th - 0.002;
      f.rbox(met, cu - hw, mv0, cu - hw + th, mv1, my, mh, col);
      f.rbox(met, cu + hw - th, mv0, cu + hw, mv1, my, mh, col);
      if (skW > th * 3 + 0.016) {
        f.rbox(met, cu - th * 0.5, mv0, cu + th * 0.5, mv1, my, mh, col);
      }
    }
  });
}

/** Near-only dark-iron NYC fire-escape balconies + diagonal stair struts on front (+v) facade. */
function emitFrontFireEscape(
  f: Frame,
  uCenter: number,
  vWall: number,
  yStart: number,
  levels: number,
  fh: number,
  spanW: number,
  col: RGB
): void {
  detail(f, () => {
    const met = f.b.m;
    const hw = spanW * 0.5;
    const dep = 0.026;
    for (let k = 0; k < levels; k++) {
      const y = yStart + k * fh;
      f.rbox(met, uCenter - hw, vWall + 0.004, uCenter + hw, vWall + 0.004 + dep, y, 0.006, col);
      f.rbox(met, uCenter - hw, vWall + dep, uCenter + hw, vWall + dep + 0.004, y + 0.006, 0.020, shade(col, 1.1));
      if (k < levels - 1) {
        const dir = k % 2 === 0 ? 1 : -1;
        emitStrut(
          f,
          met,
          [uCenter - dir * hw * 0.65, y + 0.008, vWall + 0.016],
          [uCenter + dir * hw * 0.65, y + fh + 0.002, vWall + 0.016],
          0.0035,
          col
        );
      }
    }
  });
}

// ================================================================== LOW DENSITY (D1)

/**
 * 1. Park Slope Bow-Front Limestone Townhouse:
 * Pale buff Indiana limestone townhouse with faceted projecting 3-story bow bay,
 * elevated brownstone-style stoop with iron rails, bracketed Renaissance cornice & roof skylight.
 */
export function buildNycParkSlopeLimestone(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(PARK_SLOPE_STONE);
  const trim = wc(PARK_SLOPE_TRIM);
  const darkRoof = wc(rgb('#585550'));
  const iron = wc(IRON_DARK);
  const doorCol = wc(rgb('#473024'));
  const glass = wc(rgb('#45586b'));

  safePad(f, hu, hv, wc(P.paving), 0.01);

  const frontSetback = Math.min(0.11, d * 0.16);
  const bu0 = u0 + 0.02;
  const bu1 = u1 - 0.02;
  const bv0 = v0 + 0.02;
  const bv1 = v1 - frontSetback;
  const bw = bu1 - bu0;

  // Rusticated garden-level limestone base + 3 upper stories (compact D1 height ~0.39)
  const fh = FLOOR_H * 0.90;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    3,
    {
      wall: stone,
      trim,
      roof: darkRoof,
      floorH: fh,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      cornice: false,
      entrance: false,
      clutter: false,
    },
    seed
  );

  // Projecting faceted 3-story limestone bow-front bay on left-center of street face
  const bayW = Math.min(bw * 0.50, 0.34);
  const bayDepth = Math.min(0.068, hv - 0.032 - bv1);
  const bayCenterU = bu0 + bw * 0.34;
  if (bayDepth > 0.022 && bayW > 0.14) {
    bayStack(
      f,
      bayCenterU,
      bv1 + 0.002,
      0.014,
      3,
      fh,
      bayW,
      bayDepth,
      shade(stone, 1.03),
      trim,
      shade(trim, 0.94),
      boarded ? 0 : lit,
      seed + 19,
      0
    );
  }

  // Park Slope raised stone stoop + parlor entrance on right-center of front face
  const stoopU = bu0 + bw * 0.76;
  const stoopW = Math.min(bw * 0.28, 0.16);
  const stoopD = Math.min(frontSetback - 0.012, 0.085);
  const stoopTopY = 0.012 + 0.066;
  if (stoopD > 0.03) {
    // 3 stepped stone treads rising toward the parlor doorway
    const steps = 3;
    for (let k = 0; k < steps; k++) {
      const sy = 0.012 + (k * 0.064) / steps;
      const sh = 0.064 / steps;
      const sv1 = bv1 + 0.004 + stoopD * (1 - (k / steps) * 0.65);
      f.rbox(s, stoopU - stoopW * 0.5, bv1 + 0.004, stoopU + stoopW * 0.5, sv1, sy, sh, shade(stone, 0.92 + k * 0.03));
    }
    // Wrought-iron stoop rails (near-only)
    detail(f, () => {
      for (const side of [-1, 1]) {
        const ru = stoopU + side * (stoopW * 0.5 + 0.005);
        f.box(met, ru, 0.014, bv1 + stoopD, 0.008, 0.038, 0.008, iron);
        emitStrut(f, met, [ru, 0.048, bv1 + stoopD], [ru, stoopTopY + 0.034, bv1 + 0.010], 0.004, iron);
      }
    });
  }

  // Limestone arched doorway surround, mahogany door & illuminated glass transom
  const doorW = Math.min(stoopW * 0.72, 0.088);
  f.rbox(s, stoopU - doorW * 0.62, bv1 + 0.002, stoopU + doorW * 0.62, bv1 + 0.016, stoopTopY + 0.002, 0.086, trim);
  f.rbox(s, stoopU - doorW * 0.44, bv1 + 0.014, stoopU + doorW * 0.44, bv1 + 0.020, stoopTopY + 0.004, 0.056, doorCol);
  f.rbox(
    f.b.g,
    stoopU - doorW * 0.44,
    bv1 + 0.014,
    stoopU + doorW * 0.44,
    bv1 + 0.020,
    stoopTopY + 0.062,
    0.018,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    { e: on ? 0.58 : 0 }
  );
  if (on) {
    f.box(f.b.e, stoopU + doorW * 0.62, stoopTopY + 0.058, bv1 + 0.022, 0.012, 0.016, 0.012, WARM_LIT, { e: 1.25 });
  }

  // Bold bracketed Renaissance cornice + articulated flat roof & skylight
  const cornTop = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.002, trim, 0.022, 0.026);
  detail(f, () => {
    const nBrk = Math.max(4, Math.min(8, Math.round(bw / 0.11)));
    for (let i = 0; i < nBrk; i++) {
      const ku = bu0 + 0.03 + (i / Math.max(1, nBrk - 1)) * (bw - 0.06);
      f.box(s, ku, yTop - 0.012, bv1 + 0.010, 0.012, 0.014, 0.014, shade(trim, 0.92));
    }
  });
  const memY = emitRoofDeck(f, bu0, bv0, bu1, bv1, cornTop, 0.018, 0.022, trim, darkRoof);
  const skyU = (bu0 + bu1) * 0.5;
  const skyV = (bv0 + bv1) * 0.5;
  const skyW = bw * 0.24;
  const skyD = (bv1 - bv0) * 0.20;
  f.box(f.b.g, skyU, memY + 0.004, skyV, skyW, 0.016, skyD, dayGlassTint(glass, WARM_LIT, on, 0.14), {
    e: on ? 0.32 : 0,
  });
  emitSkylightMuntins(f, skyU, skyV, skyW, skyD, memY + 0.020, iron);
  nycRoof(f, bu0, bv0, bu1, bv1, memY, seed);
}

/**
 * 2. Chinatown Brick Tenement & Noodle Shop:
 * Warm red-brick Lower East Side / Chinatown tenement with bright vermilion & gold shopfront trim,
 * striped/red awning, tiny glowing noodle-shop sign, front fire escape & rooftop wooden water tank.
 */
export function buildNycChinatownTenement(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const brick = wc(CHINATOWN_BRICK);
  const vermilion = wc(CHINATOWN_RED);
  const gold = wc(CHINATOWN_GOLD);
  const trim = wc(rgb('#d8cbb6'));
  const darkRoof = wc(rgb('#837d76'));
  const iron = wc(IRON_DARK);
  const glass = wc(rgb('#465a6e'));

  safePad(f, hu, hv, wc(P.concrete[1]), 0.01);

  const bu0 = u0 + 0.018;
  const bu1 = u1 - 0.018;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.042;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  const fh = FLOOR_H * 0.86;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    3,
    {
      wall: brick,
      trim,
      roof: darkRoof,
      floorH: fh,
      lit: boarded ? 0 : lit,
      boarded,
      bands: false,
      parapet: false,
      cornice: false,
      entrance: false,
      clutter: false,
    },
    seed
  );

  // Chinatown Noodle Shop ground-floor vermilion & gold framed storefront
  const shopH = fh * 0.94;
  const fasciaY = 0.012 + shopH - 0.018;
  f.rbox(s, bu0 + 0.01, bv1 + 0.002, bu1 - 0.01, bv1 + 0.014, fasciaY, 0.022, vermilion, { top: gold });
  // Gold frieze accent strip proud of fascia (near-only fine trim)
  detail(f, () => {
    f.rbox(met, bu0 + 0.02, bv1 + 0.014, bu1 - 0.02, bv1 + 0.018, fasciaY + 0.005, 0.010, gold);
  });
  // Warm illuminated noodle shopfront display glazing in f.b.g (calibrated shop band)
  const paneU0 = bu0 + 0.03;
  const paneU1 = bu1 - 0.03;
  f.rbox(
    f.b.g,
    paneU0,
    bv1 + 0.002,
    paneU1,
    bv1 + 0.008,
    0.024,
    shopH - 0.046,
    dayGlassTint(glass, AMBER_LIT, on, 0.15),
    { e: on ? 0.162 : 0 }
  );
  // Bright vermilion awning with crisp valance over shopfront
  if (!boarded) {
    const awDepth = Math.min(0.044, hv - 0.024 - bv1);
    if (awDepth > 0.02) {
      awning(f, 0, bu0 + 0.025, bu1 - 0.025, bv1 + 0.004, fasciaY - 0.012, awDepth, vermilion, 0.018);
    }
  }
  // Small glowing vertical Chinatown blade sign on right side of facade
  const signU = bu1 - 0.024;
  const signV = Math.min(hv - 0.024, bv1 + 0.036);
  f.box(met, signU, 0.012 + fh * 1.15, signV, 0.010, 0.095, 0.018, vermilion);
  if (on) {
    f.box(f.b.e, signU, 0.012 + fh * 1.20, signV + 0.008, 0.014, 0.075, 0.006, gold, { e: 1.28 });
  }

  // Dark-iron NYC fire escape on upper floors
  emitFrontFireEscape(f, (bu0 + bu1) * 0.5 - bw * 0.08, bv1, 0.012 + fh * 1.12, 2, fh, Math.min(bw * 0.56, 0.36), iron);

  // Projecting brick & stone tenement cornice + parapet + miniature rooftop wooden water tank
  const cornTop = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.002, shade(vermilion, 0.72), 0.018, 0.022);
  const memY = emitRoofDeck(f, bu0, bv0, bu1, bv1, cornTop, 0.020, 0.022, brick, darkRoof);
  // Keep miniature tank in core (crisp NYC tenement silhouette at all zooms, stays <= 0.41!)
  if (bw >= 0.30 && bd >= 0.26) {
    waterTank(f, bu1 - Math.min(0.11, bw * 0.24), bv0 + Math.min(0.11, bd * 0.26), memY + 0.004, 0.46);
  }
  nycRoof(f, bu0, bv0, bu1, bv1, memY, seed);
  fireEscape(f, { side: 0, plane: bv1, half: (bu1 - bu0) / 2 }, bu1 - 0.13, 0.012, yTop, FLOOR_H);
  fireEscape(f, { side: 1, plane: bu1, half: (bv1 - bv0) / 2 }, 0.04, 0.012, yTop, FLOOR_H);
}

/**
 * 3. Red Hook Federal Brick Rowhouse:
 * Warm Flemish red-orange brick rowhouse with crisp white window lintels, Federal fanlight doorway,
 * steep pitched slate roof, stepped brick gable parapet & twin flanking chimneys.
 */
export function buildNycRedHookRowhouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const brick = wc(REDHOOK_BRICK);
  const white = wc(P.white);
  const slate = wc(REDHOOK_SLATE);
  const doorCol = wc(rgb('#264538'));
  const glass = wc(rgb('#465868'));

  safePad(f, hu, hv, wc(P.paving), 0.01);

  const bu0 = u0 + 0.026;
  const bu1 = u1 - 0.026;
  const bv0 = v0 + 0.03;
  const bv1 = v1 - 0.045;
  const bw = bu1 - bu0;

  const floors = clampFloorCount(lot, 2, 2);
  const fh = FLOOR_H * 1.02;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    floors,
    {
      wall: brick,
      trim: white,
      roof: slate,
      floorH: fh,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      cornice: false,
      entrance: false,
      clutter: false,
    },
    seed
  );

  // Federal white stone entry stoop, paneled forest-green door & glowing transom window
  const doorU = bu0 + bw * 0.28;
  const doorW = Math.min(0.082, bw * 0.24);
  f.rbox(s, doorU - doorW * 0.72, bv1 + 0.002, doorU + doorW * 0.72, bv1 + 0.036, 0.012, 0.020, shade(white, 0.90));
  f.rbox(s, doorU - doorW * 0.60, bv1 + 0.002, doorU + doorW * 0.60, bv1 + 0.014, 0.032, 0.088, white);
  f.rbox(s, doorU - doorW * 0.42, bv1 + 0.012, doorU + doorW * 0.42, bv1 + 0.018, 0.034, 0.056, doorCol);
  f.rbox(
    f.b.g,
    doorU - doorW * 0.42,
    bv1 + 0.012,
    doorU + doorW * 0.42,
    bv1 + 0.018,
    0.092,
    0.020,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    { e: on ? 0.58 : 0 }
  );
  if (on) {
    f.box(f.b.e, doorU + doorW * 0.64, 0.095, bv1 + 0.020, 0.012, 0.015, 0.012, WARM_LIT, { e: 1.25 });
  }

  // Steep pitched front-gabled slate roof + iconic stepped Flemish brick gable parapet on street face!
  const roofH = 0.12;
  pitchedRoof(f, bu0, bv0, bu1, bv1, yTop + 0.002, roofH, slate, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.010,
    lit: boarded ? 0 : lit,
    seed: seed + 11,
    trim: white,
    gableWall: shade(brick, 0.96),
  });
  steppedGable(f, bu0 + 0.004, bu1 - 0.004, bv1 + 0.004, yTop + 0.002, roofH, brick, white, 4);

  // Twin Federal brick chimneys flanking the ridge (in core so skyline matches near/far LOD)
  const chY = yTop + roofH * 0.46;
  const chH = roofH * 0.68;
  chimneyStack(f, bu0 + Math.min(0.065, bw * 0.14), bv0 + (bv1 - bv0) * 0.35, chY, chH, shade(brick, 0.92), 0.038);
  chimneyStack(f, bu1 - Math.min(0.065, bw * 0.14), bv0 + (bv1 - bv0) * 0.35, chY, chH, shade(brick, 0.92), 0.038);
  fireEscape(f, { side: 1, plane: bu1, half: (bv1 - bv0) / 2 }, 0, 0.012, yTop, FLOOR_H);
}

/**
 * 4. Astoria Brick Two-Family Porch House:
 * Queens tapestry-brick duplex with deep columned covered front porch, front steps,
 * hipped slate roof, centered gabled attic dormer & brick chimney.
 */
export function buildNycQueensBungalow(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const brick = wc(pick(QUEENS_BRICK, lot.r(511)));
  const trim = wc(rgb('#efe8d8'));
  const slate = wc(rgb('#3b4652'));
  const concrete = wc(P.concrete[2]);
  const glass = wc(rgb('#465a6e'));

  safePad(f, hu, hv, wc(P.lawn), 0.01);
  // Concrete front walkway strip
  const walkW = Math.min(0.16, w * 0.24);
  f.rbox(s, -walkW * 0.5, v1 - 0.05, walkW * 0.5, hv - 0.028, 0.011, 0.006, concrete);

  const porchD = Math.min(0.115, d * 0.18);
  const bu0 = u0 + 0.028;
  const bu1 = u1 - 0.028;
  const bv0 = v0 + 0.025;
  const bv1 = v1 - porchD;
  const bw = bu1 - bu0;

  const fh = FLOOR_H * 0.98;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    2,
    {
      wall: brick,
      trim,
      roof: slate,
      floorH: fh,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      cornice: false,
      entrance: false,
      clutter: false,
    },
    seed
  );

  // Deep covered full-width Astoria front porch (brick piers + white columns + concrete steps + slate hood)
  const deckY = 0.012;
  const deckH = 0.030;
  const porchTop = deckY + deckH;
  const porchRoofY = 0.012 + fh * 0.96;
  const pv1 = Math.min(hv - 0.036, v1 - 0.004);
  f.rbox(s, bu0 + 0.004, bv1 + 0.004, bu1 - 0.004, pv1, deckY, deckH, concrete, { top: shade(concrete, 1.06) });
  // Front concrete entry steps
  const stepW = Math.min(0.15, bw * 0.30);
  f.rbox(s, -stepW * 0.5, pv1 + 0.002, stepW * 0.5, Math.min(hv - 0.022, pv1 + 0.022), deckY, deckH * 0.55, shade(concrete, 0.94));
  // Low brick porch parapet rails flanking steps
  const railH = 0.034;
  f.rbox(s, bu0 + 0.008, pv1 - 0.016, -stepW * 0.55, pv1 - 0.002, porchTop + 0.002, railH, brick, { top: trim });
  f.rbox(s, stepW * 0.55, pv1 - 0.016, bu1 - 0.008, pv1 - 0.002, porchTop + 0.002, railH, brick, { top: trim });
  // Brick pedestals + pale cream porch columns
  const colY0 = porchTop + railH + 0.003;
  const colH = Math.max(0.02, porchRoofY - colY0);
  for (const cu of [bu0 + 0.026, -stepW * 0.58, stepW * 0.58, bu1 - 0.026]) {
    f.box(s, cu, colY0, pv1 - 0.009, 0.015, colH, 0.015, trim);
  }
  // Sloped slate porch roof canopy
  f.rbox(s, bu0 - 0.006, bv1 + 0.003, bu1 + 0.006, pv1 + 0.008, porchRoofY, 0.022, slate, { top: shade(slate, 1.08) });
  // Guaranteed warm porch transom + lantern
  f.rbox(f.b.g, -0.04, bv1 + 0.002, 0.04, bv1 + 0.008, porchTop + 0.048, 0.024, dayGlassTint(glass, WARM_LIT, on, 0.14), {
    e: on ? 0.58 : 0,
  });
  if (on) {
    f.box(f.b.e, 0, porchRoofY - 0.016, bv1 + 0.022, 0.016, 0.014, 0.016, WARM_LIT, { e: 1.25 });
  }

  // Hipped slate roof + centered front attic dormer + side brick chimney
  const roofH = 0.125;
  pitchedRoof(f, bu0, bv0, bu1, bv1, yTop + 0.002, roofH, slate, {
    kind: 'hip',
    ridgeU: true,
    overhang: 0.018,
    dormers: 1,
    lit: boarded ? 0 : lit,
    seed: seed + 23,
    trim,
    gableWall: trim,
  });
  chimneyStack(f, bu1 - Math.min(0.08, bw * 0.18), bv0 + (bv1 - bv0) * 0.45, yTop + roofH * 0.44, roofH * 0.65, brick, 0.036);
  nycKerb(lot);
}

// ================================================================== MEDIUM DENSITY (D2)

/**
 * 5. Gramercy Park Brick Townhouse Club:
 * Symmetrical Georgian red-brick & cream-limestone club with rusticated ground base,
 * wrought-iron 2nd-floor balcony, classical arched/triangular roof pediment & balustrade.
 */
export function buildNycGramercyClub(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const brick = wc(GRAMERCY_BRICK);
  const stone = wc(GRAMERCY_STONE);
  const trim = wc(shade(GRAMERCY_STONE, 1.05));
  const iron = wc(IRON_DARK);
  const darkRoof = wc(rgb('#837d76'));
  const glass = wc(rgb('#465a6d'));

  safePad(f, hu, hv, wc(P.paving), 0.012);

  const bu0 = u0 + 0.022;
  const bu1 = u1 - 0.022;
  const bv0 = v0 + 0.022;
  const bv1 = v1 - 0.052;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Rusticated limestone ground base + 3 symmetrical Georgian red-brick upper stories
  const baseH = FLOOR_H * 1.25;
  plinth(f, bu0, bv0, bu1, bv1, 0.012, baseH, stone, 0.006);
  // Recessed club portal + lit fanlight + flanking arched lounge windows on ground floor
  const portalW = Math.min(bw * 0.26, 0.18);
  f.rbox(s, -portalW * 0.56, bv1 + 0.008, portalW * 0.56, bv1 + 0.022, 0.014, baseH - 0.012, trim);
  f.rbox(
    f.b.g,
    -portalW * 0.38,
    bv1 + 0.020,
    portalW * 0.38,
    bv1 + 0.026,
    0.024,
    baseH * 0.72,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    { e: on ? 0.56 : 0 }
  );
  for (const side of [-1, 1]) {
    const wu = side * bw * 0.30;
    const ww = Math.min(bw * 0.18, 0.12);
    f.rbox(
      f.b.g,
      wu - ww * 0.5,
      bv1 + 0.008,
      wu + ww * 0.5,
      bv1 + 0.014,
      0.036,
      baseH * 0.55,
      dayGlassTint(glass, WARM_LIT, on, 0.14),
      { e: on ? 0.52 : 0 }
    );
  }

  // Twin Gramercy Park iron lamp posts flanking the private entry walk
  const lampV = Math.min(hv - 0.032, bv1 + 0.036);
  lampPost(f, -portalW * 0.72, lampV, 0.012, 0.088, on);
  lampPost(f, portalW * 0.72, lampV, 0.012, 0.088, on);

  // Upper 3 Georgian red-brick floors
  const yUpper0 = 0.012 + baseH + 0.004;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    yUpper0,
    3,
    {
      wall: brick,
      trim: stone,
      roof: darkRoof,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      cornice: false,
      entrance: false,
      clutter: false,
    },
    seed
  );

  // Limestone corner quoins & projecting 2nd-floor wrought-iron Juliet balcony (near-only fine detail)
  const quoinH = yTop - yUpper0 - 0.008;
  detail(f, () => {
    for (const su of [-1, 1]) {
      const qu = su < 0 ? bu0 + 0.010 : bu1 - 0.010;
      f.box(s, qu, yUpper0 + 0.004, bv1 + 0.004, 0.024, quoinH, 0.014, stone);
    }
  });
  const balW = Math.min(bw * 0.46, 0.34);
  detail(f, () => {
    f.rbox(s, -balW * 0.5, bv1 + 0.004, balW * 0.5, bv1 + 0.030, yUpper0 + 0.002, 0.008, stone);
    f.rbox(met, -balW * 0.5, bv1 + 0.026, balW * 0.5, bv1 + 0.030, yUpper0 + 0.010, 0.024, iron);
    f.rbox(met, -balW * 0.5, bv1 + 0.006, -balW * 0.5 + 0.004, bv1 + 0.026, yUpper0 + 0.010, 0.024, iron);
    f.rbox(met, balW * 0.5 - 0.004, bv1 + 0.006, balW * 0.5, bv1 + 0.026, yUpper0 + 0.010, 0.024, iron);
  });

  // Heavy classical limestone entablature + roof balustrade + centered pediment + skylight lantern
  const cornTop = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.002, trim, 0.022, 0.028);
  const memY = emitRoofDeck(f, bu0, bv0, bu1, bv1, cornTop, 0.026, 0.024, trim, darkRoof);
  // Centered classical street pediment rising above balustrade
  const pedW = Math.min(bw * 0.52, 0.42);
  const pedH = 0.068;
  const pedV0 = bv1 - 0.044;
  const pedV1 = bv1 - 0.004;
  f.prismU(s, -pedW * 0.5, pedW * 0.5, pedV0, pedV1, cornTop + 0.030, pedH, trim, stone);
  // Recessed low club skylight pavilion on roof with muntin framing
  const skyV = (bv0 + bv1) * 0.5 - bd * 0.06;
  const skyW = bw * 0.28;
  const skyD = bd * 0.22;
  f.box(s, 0, memY + 0.004, skyV, bw * 0.34, 0.036, bd * 0.28, stone, { top: darkRoof });
  f.box(
    f.b.g,
    0,
    memY + 0.042,
    skyV,
    skyW,
    0.016,
    skyD,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    { e: on ? 0.32 : 0 }
  );
  emitSkylightMuntins(f, 0, skyV, skyW, skyD, memY + 0.058, iron);
  nycRoof(f, bu0, bv0, bu1, bv1, memY, seed + 1);
}

/**
 * 6. Ladies' Mile Beaux-Arts Storefront Loft:
 * Cream cast-iron & limestone commercial loft with tall ground-floor arcade,
 * projecting cast-iron pilasters, bold intermediate cornice & verdigris-copper mansard crown.
 */
export function buildNycFlatironLoft(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const cream = wc(FLATIRON_CREAM);
  const trim = wc(shade(FLATIRON_CREAM, 1.05));
  const copper = wc(FLATIRON_COPPER);
  const glass = wc(rgb('#4c657c'));
  const darkRoof = wc(rgb('#837d76'));

  safePad(f, hu, hv, wc(P.concrete[2]), 0.01);

  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.036;
  const bw = bu1 - bu0;

  // Ground-floor double-height cast-iron arcade + recessed glowing shop bays
  const arcDepth = 0.028;
  const arcH = FLOOR_H * 1.12;
  const nBays = Math.max(3, Math.min(7, Math.round(bw / 0.16)));
  // Recessed ground glazing behind arcade
  f.rbox(s, bu0, bv0, bu1, bv1 - arcDepth, 0.012, arcH + 0.026, cream);
  f.rbox(
    f.b.g,
    bu0 + 0.02,
    bv1 - arcDepth + 0.002,
    bu1 - 0.02,
    bv1 - arcDepth + 0.008,
    0.028,
    arcH - 0.024,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    { e: on ? 0.162 : 0 }
  );
  const yArcTop = arcadeFront(f, bu0, bu1, bv1 - arcDepth, 0.012, arcH, arcDepth, nBays, trim, shade(cream, 0.94));

  // Upper 4 cream cast-iron loft floors with strong rhythmic piers
  const yUpper0 = yArcTop + 0.004;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    yUpper0,
    4,
    {
      wall: cream,
      trim,
      roof: darkRoof,
      floorH: FLOOR_H * 0.88,
      office: true,
      piers: true,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      cornice: false,
      entrance: false,
      clutter: false,
    },
    seed
  );

  // Projecting Beaux-Arts cast-iron cornice + patinated copper mansard crown with dormers
  const cornTop = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.002, trim, 0.024, 0.028);
  const yManTop = mansard(f, bu0 + 0.006, bv0 + 0.006, bu1 - 0.006, bv1 - 0.006, cornTop + 0.003, 0.115, copper, boarded ? 0 : lit, seed + 17);
  // Crisp raised skylight monitor on top of the mansard deck with muntin frame
  const skyV = (bv0 + bv1) * 0.5;
  const skyW = bw * 0.30;
  const skyD = (bv1 - bv0) * 0.20;
  f.box(s, 0, yManTop + 0.004, skyV, bw * 0.36, 0.024, (bv1 - bv0) * 0.26, shade(copper, 0.88));
  f.box(
    f.b.g,
    0,
    yManTop + 0.030,
    skyV,
    skyW,
    0.016,
    skyD,
    dayGlassTint(glass, COOL_LIT, on, 0.14),
    { e: on ? 0.145 : 0 }
  );
  emitSkylightMuntins(f, 0, skyV, skyW, skyD, yManTop + 0.046, shade(copper, 0.85));
  nycKerb(lot);
}

/**
 * 7. Upper West Side Beaux-Arts Turret Block (The Ansonia):
 * Opulent cream limestone Beaux-Arts apartment hotel crowned by twin corner cylindrical
 * French-chateau turrets with verdigris-copper domes and central copper mansard!
 */
export function buildNycAnsoniaHotel(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const cream = wc(ANSONIA_CREAM);
  const trim = wc(shade(ANSONIA_CREAM, 1.05));
  const copper = wc(ANSONIA_COPPER);
  const copperHi = wc(shade(ANSONIA_COPPER, 1.12));
  const gold = wc(P.gold);
  const glass = wc(rgb('#485e73'));

  safePad(f, hu, hv, wc(P.limestone[1]), 0.012);

  // Inset corners slightly so the twin cylindrical corner turrets stay strictly inside lot bounds
  const tr = Math.min(0.088, Math.min(w, d) * 0.12);
  const bu0 = u0 + tr * 0.72;
  const bu1 = u1 - tr * 0.72;
  const bv0 = v0 + 0.022;
  const bv1 = v1 - tr * 0.72;
  const bw = bu1 - bu0;

  // 4-story cream Beaux-Arts limestone main block
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    4,
    {
      wall: cream,
      trim,
      roof: copper,
      floorH: FLOOR_H * 1.02,
      piers: true,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      cornice: false,
      entrance: false,
      clutter: false,
    },
    seed
  );

  // Projecting Beaux-Arts limestone belt courses & grand street canopy
  f.rbox(s, bu0 - 0.010, bv0 - 0.010, bu1 + 0.010, bv1 + 0.010, 0.012 + FLOOR_H * 1.05, 0.018, trim);
  f.rbox(s, bu0 - 0.010, bv0 - 0.010, bu1 + 0.010, bv1 + 0.010, 0.012 + FLOOR_H * 3.12, 0.018, trim);
  // Central grand hotel marquee & warm illuminated lobby doorway
  const entW = Math.min(bw * 0.28, 0.20);
  f.rbox(met, -entW * 0.56, bv1 + 0.002, entW * 0.56, Math.min(hv - 0.024, bv1 + 0.042), 0.012 + FLOOR_H * 0.85, 0.018, copper);
  f.rbox(
    f.b.g,
    -entW * 0.42,
    bv1 + 0.002,
    entW * 0.42,
    bv1 + 0.008,
    0.022,
    FLOOR_H * 0.72,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    { e: on ? 0.56 : 0 }
  );

  // Main Beaux-Arts cornice + copper mansard crown
  const cornTop = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.002, trim, 0.020, 0.024);
  mansard(f, bu0 + 0.008, bv0 + 0.008, bu1 - 0.008, bv1 - 0.008, cornTop + 0.003, 0.105, copper, boarded ? 0 : lit, seed + 31);

  // ICONIC ANSONIA FEATURE: Twin cylindrical French-chateau corner turrets with bulbous copper domes!
  const turH = yTop + 0.055;
  for (const su of [-1, 1]) {
    const tu = su < 0 ? bu0 + 0.006 : bu1 - 0.006;
    const tv = bv1 - 0.006;
    // Cylindrical limestone drum via watertight curtain stack (10-sided smooth turret!)
    const yTurTop = emitCurtainRingStack(
      f,
      () => regularRing(10, tr, tr, Math.PI / 10, tu, tv),
      0.014,
      turH,
      5,
      cream,
      boarded ? rgb('#27313b') : glass,
      WARM_LIT,
      on,
      seed + (su < 0 ? 41 : 57),
      trim,
      false
    );
    // Projecting turret cornice ring
    f.cyl(s, tu, yTurTop + 0.002, tv, tr * 1.12, 0.018, trim, 10, tr * 1.12, trim);
    // Steep bulbous verdigris-copper chateau dome + gilded lantern finial
    const domeY = yTurTop + 0.022;
    f.dome(met, tu, domeY, tv, tr * 1.04, copperHi, 10, 4, 1.35);
    const finY = domeY + tr * 1.38;
    f.cyl(met, tu, finY - 0.006, tv, 0.012, 0.045, gold, 6, 0);
  }
  nycKerb(lot);
}

/**
 * 8. Central Park West Twin-Tower Pre-War (The Beresford):
 * Warm buff masonry courtyard block topped by 3 iconic stepped corner rooftop towers
 * with patinated green-copper pyramidal caps!
 */
export function buildNycBeresfordApt(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const buff = wc(BERESFORD_BUFF);
  const stone = wc(BERESFORD_STONE);
  const copper = wc(BERESFORD_COPPER);
  const darkRoof = wc(rgb('#837d76'));
  const glass = wc(rgb('#485b6e'));

  safePad(f, hu, hv, wc(P.paving), 0.012);

  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.016;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // 2-story limestone base + 3-story warm buff-masonry courtyard body
  const baseH = FLOOR_H * 1.22;
  plinth(f, bu0, bv0, bu1, bv1, 0.012, baseH, stone, 0.005);
  // Central Park West grand limestone canopy & lobby glass
  const entW = Math.min(bw * 0.24, 0.18);
  f.rbox(
    f.b.g,
    -entW * 0.44,
    bv1 + 0.006,
    entW * 0.44,
    bv1 + 0.012,
    0.022,
    baseH * 0.68,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    { e: on ? 0.56 : 0 }
  );
  f.rbox(met, -entW * 0.54, bv1 + 0.006, entW * 0.54, Math.min(hv - 0.020, bv1 + 0.036), 0.012 + baseH * 0.78, 0.016, shade(copper, 0.85));

  const yBody0 = 0.012 + baseH + 0.004;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    yBody0,
    3,
    {
      wall: buff,
      trim: stone,
      roof: darkRoof,
      floorH: FLOOR_H * 0.94,
      piers: true,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      cornice: false,
      entrance: false,
      clutter: false,
    },
    seed
  );

  // Heavy classical limestone terrace cornice & articulated roof deck
  const cornTop = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.002, stone, 0.020, 0.022);
  const memY = emitRoofDeck(f, bu0, bv0, bu1, bv1, cornTop, 0.020, 0.022, stone, darkRoof);

  // ICONIC BERESFORD SILHOUETTE: 3 stepped corner rooftop towers with green-copper pyramid caps!
  const tw = Math.min(0.15, bw * 0.24);
  const td = Math.min(0.15, bd * 0.24);
  const towerPositions: [number, number][] = [
    [bu0 + tw * 0.5 + 0.026, bv1 - td * 0.5 - 0.026],
    [bu1 - tw * 0.5 - 0.026, bv1 - td * 0.5 - 0.026],
    [bu1 - tw * 0.5 - 0.026, bv0 + td * 0.5 + 0.026],
  ];
  for (let i = 0; i < towerPositions.length; i++) {
    const [tu, tv] = towerPositions[i];
    const tY0 = memY + 0.004;
    const tH1 = 0.105;
    // Lower masonry tower base
    f.box(s, tu, tY0, tv, tw, tH1, td, stone, { top: shade(stone, 1.04) });
    // Glowing octagonal-feel loggia lantern tier
    const tY1 = tY0 + tH1 + 0.003;
    const lw = tw * 0.78;
    const ld = td * 0.78;
    const lH = 0.052;
    f.box(s, tu, tY1, tv, lw, lH, ld, shade(stone, 1.05));
    // Illuminated loggia slots on 4 faces (strictly in f.b.g)
    const glCol = dayGlassTint(glass, WARM_LIT, on, 0.14);
    const glE = on ? 0.44 : 0;
    f.face(f.b.g, tu, tv + ld * 0.5, 0, 1, -lw * 0.30, lw * 0.30, tY1 + 0.010, tY1 + lH - 0.010, glCol, glE, 0.004);
    f.face(f.b.g, tu, tv - ld * 0.5, 0, -1, -lw * 0.30, lw * 0.30, tY1 + 0.010, tY1 + lH - 0.010, glCol, glE, 0.004);
    f.face(f.b.g, tu + lw * 0.5, tv, 1, 0, -ld * 0.30, ld * 0.30, tY1 + 0.010, tY1 + lH - 0.010, glCol, glE, 0.004);
    f.face(f.b.g, tu - lw * 0.5, tv, -1, 0, -ld * 0.30, ld * 0.30, tY1 + 0.010, tY1 + lH - 0.010, glCol, glE, 0.004);
    // Steep verdigris-copper pyramid roof + finial
    const pY0 = tY1 + lH + 0.003;
    const pH = 0.072;
    const pRing = rectRing(tu - lw * 0.54, tv - ld * 0.54, tu + lw * 0.54, tv + ld * 0.54);
    emitPyramid(f, met, pRing, pY0, tu, pY0 + pH, tv, copper);
    f.cyl(met, tu, pY0 + pH - 0.004, tv, 0.009, 0.026, shade(copper, 1.15), 4, 0);
  }
  nycRoof(f, bu0, bv0, bu1, bv1, memY, seed);
}

/**
 * 9. Navy Yard Sawtooth Brick Loft:
 * Robust red-brick industrial loft with dark-steel freight loading canopy, industrial multi-pane windows,
 * and an unmistakable 3-bay angled sawtooth north-light skylight roof!
 */
export function buildNycBrooklynWarehouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const brick = wc(NAVY_BRICK);
  const steel = wc(NAVY_STEEL);
  const trim = wc(rgb('#c5beb2'));
  const roofDark = wc(rgb('#837d76'));
  const glass = wc(rgb('#53748c'));

  safePad(f, hu, hv, wc(P.asphalt), 0.01);

  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.044;
  const bw = bu1 - bu0;

  // 4-story heavy industrial red-brick warehouse loft
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    4,
    {
      wall: brick,
      trim,
      roof: roofDark,
      office: true,
      piers: true,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      cornice: false,
      entrance: false,
      clutter: false,
    },
    seed
  );

  // Ground-floor recessed freight loading dock + cantilevered dark-steel canopy + tie rods
  const dockW = Math.min(bw * 0.62, 0.56);
  const canV1 = Math.min(hv - 0.020, bv1 + 0.042);
  const canY = 0.012 + FLOOR_H * 0.92;
  f.rbox(s, -dockW * 0.48, bv1 + 0.002, dockW * 0.48, bv1 + 0.010, 0.014, FLOOR_H * 0.78, shade(steel, 0.88));
  f.rbox(met, -dockW * 0.52, bv1 + 0.004, dockW * 0.52, canV1, canY, 0.014, steel, { top: shade(steel, 1.12) });
  detail(f, () => {
    for (const side of [-1, 1]) {
      const tu = side * dockW * 0.40;
      emitStrut(f, met, [tu, canY + 0.014, canV1 - 0.008], [tu, canY + 0.056, bv1 + 0.004], 0.004, steel);
    }
  });
  if (on) {
    for (const side of [-1, 1]) {
      f.box(f.b.e, side * dockW * 0.28, canY - 0.010, bv1 + 0.020, 0.016, 0.010, 0.014, WARM_LIT, { e: 1.25 });
    }
  }

  // Brick parapet + ICONIC 3-bay angled sawtooth north-light skylight roof!
  const memY = emitRoofDeck(f, bu0, bv0, bu1, bv1, yTop + 0.002, 0.026, 0.024, brick, roofDark);
  const su0 = bu0 + 0.036;
  const su1 = bu1 - 0.036;
  const sv0 = bv0 + 0.036;
  const sv1 = bv1 - 0.036;
  const nBays = 3;
  const bayD = (sv1 - sv0) / nBays;
  const toothH = Math.min(0.095, bayD * 0.52);
  const toothY0 = memY + 0.005;
  const glCol = dayGlassTint(glass, COOL_LIT, on, 0.14);
  const glE = on ? 0.155 : 0;

  for (let k = 0; k < nBays; k++) {
    const a = sv0 + k * bayD + 0.004;
    const b = sv0 + (k + 1) * bayD - 0.004;
    const ridgeV = a + (b - a) * 0.24;
    // Steep north-light glazed slope (facing -v / sky)
    f.quad(f.b.g, [su1, toothY0, a], [su0, toothY0, a], [su0, toothY0 + toothH, ridgeV], [su1, toothY0 + toothH, ridgeV], glCol, glE);
    // Long opaque industrial slate/tar back slope (facing +v)
    f.quad(s, [su0, toothY0, b], [su1, toothY0, b], [su1, toothY0 + toothH, ridgeV], [su0, toothY0 + toothH, ridgeV], shade(roofDark, 1.08));
    // Triangular end-gable cheeks (zero degenerate quads!)
    f.tri(s, [su1, toothY0, b], [su1, toothY0, a], [su1, toothY0 + toothH, ridgeV], shade(brick, 0.94));
    f.tri(s, [su0, toothY0, a], [su0, toothY0, b], [su0, toothY0 + toothH, ridgeV], shade(brick, 0.90));
  }
}

/**
 * 10. Hudson Square Industrial Print Loft:
 * Terracotta & red-brick commercial printing loft with stepped penthouse setback,
 * bright stone terrace coping, rooftop cedar water tower & stair bulkhead.
 */
export function buildNycHudsonSquareLoft(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const terra = wc(HUDSON_TERRA);
  const brick = wc(HUDSON_BRICK);
  const stone = wc(rgb('#dfd5c3'));
  const roofDark = wc(rgb('#837d76'));
  const glass = wc(rgb('#4d687d'));

  safePad(f, hu, hv, wc(P.concrete[1]), 0.01);

  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.016;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Heavy 4-story terracotta & brick loft base
  const yBase = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    4,
    {
      wall: brick,
      trim: terra,
      roof: roofDark,
      floorH: FLOOR_H * 0.94,
      office: true,
      piers: true,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      cornice: false,
      entrance: false,
      clutter: false,
    },
    seed
  );

  // Ground-floor recessed printing-loft lobby glazing in f.b.g
  const lobW = Math.min(bw * 0.34, 0.26);
  f.rbox(
    f.b.g,
    -lobW * 0.5,
    bv1 + 0.002,
    lobW * 0.5,
    bv1 + 0.008,
    0.024,
    FLOOR_H * 0.72,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    { e: on ? 0.162 : 0 }
  );

  // Stone setback terrace coping + 1.5-story setback penthouse loft tier
  const baseMemY = emitRoofDeck(f, bu0, bv0, bu1, bv1, yBase + 0.002, 0.022, 0.022, stone, roofDark);
  const su0 = bu0 + bw * 0.13;
  const su1 = bu1 - bw * 0.13;
  const sv0 = bv0 + bd * 0.09;
  const sv1 = bv1 - bd * 0.17;
  const yPenTop = windowedBlock(
    f,
    su0,
    sv0,
    su1,
    sv1,
    baseMemY + 0.005,
    1,
    {
      wall: terra,
      trim: stone,
      roof: roofDark,
      floorH: FLOOR_H * 1.25,
      office: true,
      piers: true,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      cornice: false,
      entrance: false,
      clutter: false,
    },
    seed + 29
  );

  const penMemY = emitRoofDeck(f, su0, sv0, su1, sv1, yPenTop + 0.002, 0.018, 0.020, stone, roofDark);
  // Iconic Hudson Square cedar water tower + glazed mechanical bulkhead (in core)
  const sw = su1 - su0;
  const sd = sv1 - sv0;
  if (sw >= 0.22 && sd >= 0.20) {
    waterTank(f, su1 - Math.min(0.10, sw * 0.24), sv0 + Math.min(0.10, sd * 0.26), penMemY + 0.004, 0.72);
    f.box(s, su0 + sw * 0.30, penMemY + 0.004, sv0 + sd * 0.36, sw * 0.34, 0.046, sd * 0.34, shade(brick, 0.90), { top: roofDark });
  }
  fireEscape(f, { side: 0, plane: bv1, half: (bu1 - bu0) / 2 }, bu1 - 0.14, 0.012, yBase, FLOOR_H);
}

// ================================================================== HIGH DENSITY (D3 — REAL NYC SKYSCRAPERS)

/**
 * 11. 70 Pine Street (Cities Service Building, 1932 — 290 m):
 * Cascading warm buff-limestone Art Deco setbacks rising to a steep limestone pyramid cap,
 * glowing faceted glass lantern pinnacle & tall needle spire!
 */
export function buildNyc70Pine(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(PINE70_STONE);
  const trim = wc(PINE70_TRIM);
  const glass = wc(PINE70_GLASS);
  const silver = wc(rgb('#cdd5dd'));

  safePad(f, hu, hv, wc(P.concrete[2]), 0.012);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  const bu0 = u0 + 0.014;
  const bu1 = u1 - 0.014;
  const bv0 = v0 + 0.014;
  const bv1 = v1 - 0.014;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // 4 cascading Art Deco setback tiers
  const tiers: [number, number, number][] = [
    [1.0, 0.36 * heightScale, 4],
    [0.78, 0.44 * heightScale, 5],
    [0.56, 0.42 * heightScale, 5],
    [0.38, 0.28 * heightScale, 4],
  ];
  let cy = 0.014;
  let lastHW = bw * 0.5;
  let lastHD = bd * 0.5;

  for (let t = 0; t < tiers.length; t++) {
    const [scale, rawH, minBands] = tiers[t];
    const hw = Math.max(0.11, bw * 0.5 * scale);
    const hd = Math.max(0.11, bd * 0.5 * scale);
    const h = Math.max(0.22, rawH);
    const yEnd = emitCurtainRingStack(
      f,
      () => rectRing(-hw, -hd, hw, hd),
      cy,
      h,
      Math.max(minBands, Math.round(minBands * heightScale)),
      t % 2 === 0 ? stone : shade(stone, 1.03),
      boarded ? rgb('#27313b') : glass,
      WARM_LIT,
      on,
      seed + t * 23,
      trim,
      t === 0
    );
    // Crisp Art Deco limestone corner piers proud of each tier
    const pierS = Math.max(0.014, hw * 0.09);
    for (const su of [-1, 1]) {
      for (const sv of [-1, 1]) {
        f.box(s, su * (hw - pierS * 0.3), cy + 0.004, sv * (hd - pierS * 0.3), pierS, h - 0.008, pierS, trim);
      }
    }
    cy = yEnd + 0.004;
    lastHW = hw;
    lastHD = hd;
  }

  // Steep sloped limestone pyramid collar transitioning to the iconic glowing glass lantern pinnacle!
  const collarH = Math.max(0.11, 0.13 * heightScale);
  const botRing = rectRing(-lastHW * 0.96, -lastHD * 0.96, lastHW * 0.96, lastHD * 0.96);
  const lanHW = Math.max(0.055, lastHW * 0.52);
  const lanHD = Math.max(0.055, lastHD * 0.52);
  const lanRing = rectRing(-lanHW, -lanHD, lanHW, lanHD);
  emitLoft(f, s, botRing, lanRing, cy, cy + collarH, trim, trim, 0, false);

  // Glowing faceted glass lantern observatory pinnacle + silver vertical ribs
  const lanY0 = cy + collarH + 0.002;
  const lanH = Math.max(0.14, 0.17 * heightScale);
  const lanTopRing = rectRing(-lanHW * 0.68, -lanHD * 0.68, lanHW * 0.68, lanHD * 0.68);
  emitLoft(
    f,
    f.b.g,
    lanRing,
    lanTopRing,
    lanY0,
    lanY0 + lanH,
    dayGlassTint(glass, WARM_LIT, on, 0.16),
    silver,
    on ? 0.42 : 0,
    false
  );
  // Silver lantern corner ribs (near-only fine detail)
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      emitStrut(
        f,
        met,
        [lanRing[i][0], lanY0, lanRing[i][1]],
        [lanTopRing[i][0], lanY0 + lanH, lanTopRing[i][1]],
        0.006,
        silver
      );
    }
  });
  // Sharp silver pyramid cap + needle spire + beacon
  const capY0 = lanY0 + lanH + 0.002;
  const capH = Math.max(0.10, 0.13 * heightScale);
  emitPyramid(f, met, lanTopRing, capY0, 0, capY0 + capH, 0, silver);
  const spireH = Math.max(0.12, 0.16 * heightScale);
  f.cyl(met, 0, capY0 + capH - 0.004, 0, 0.012, spireH, silver, 6, 0);
  emitSpireBeacon(f, 0, 0, capY0 + capH + spireH - 0.006, 0.013, 0.024, on, RED_BEACON);
}

/**
 * 12. 40 Wall Street (Bank of Manhattan / Trump Building, 1930 — 283 m):
 * Pale Indiana limestone Neo-Gothic setbacks crowned by an unmistakable steep
 * verdigris-copper pyramid roof & soaring spire!
 */
export function buildNyc40WallStreet(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(WALL40_STONE);
  const trim = wc(shade(WALL40_STONE, 1.06));
  const copper = wc(WALL40_COPPER);
  const glass = wc(WALL40_GLASS);

  safePad(f, hu, hv, wc(P.concrete[1]), 0.012);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  const bu0 = u0 + 0.014;
  const bu1 = u1 - 0.014;
  const bv0 = v0 + 0.014;
  const bv1 = v1 - 0.014;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Stepped limestone base + mid-tier + tall Gothic shaft
  const y1 = emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv0, bu1, bv1),
    0.014,
    Math.max(0.32, 0.40 * heightScale),
    Math.max(4, Math.round(4.5 * heightScale)),
    stone,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    trim,
    true
  );

  const hw2 = bw * 0.38;
  const hd2 = bd * 0.38;
  const y2 = emitCurtainRingStack(
    f,
    () => rectRing(-hw2, -hd2, hw2, hd2),
    y1 + 0.004,
    Math.max(0.36, 0.44 * heightScale),
    Math.max(5, Math.round(5.5 * heightScale)),
    shade(stone, 1.02),
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 17,
    trim,
    true
  );

  const hw3 = Math.max(0.11, bw * 0.27);
  const hd3 = Math.max(0.11, bd * 0.27);
  const shaft3H = Math.max(0.42, 0.54 * heightScale);
  const y3 = emitCurtainRingStack(
    f,
    () => rectRing(-hw3, -hd3, hw3, hd3),
    y2 + 0.004,
    shaft3H,
    Math.max(6, Math.round(6.5 * heightScale)),
    trim,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 37,
    trim,
    true
  );

  // Projecting vertical limestone Gothic ribs along the upper shaft (near-only fine detail)
  detail(f, () => {
    const ribW = Math.max(0.011, hw3 * 0.08);
    for (const frac of [-0.45, 0, 0.45]) {
      f.box(s, frac * hw3 * 1.8, y2 + 0.008, hd3 + 0.004, ribW, shaft3H - 0.010, 0.012, trim);
      f.box(s, frac * hw3 * 1.8, y2 + 0.008, -hd3 - 0.004, ribW, shaft3H - 0.010, 0.012, trim);
      f.box(s, hw3 + 0.004, y2 + 0.008, frac * hd3 * 1.8, 0.012, shaft3H - 0.010, ribW, trim);
      f.box(s, -hw3 - 0.004, y2 + 0.008, frac * hd3 * 1.8, 0.012, shaft3H - 0.010, ribW, trim);
    }
  });

  // ICONIC 40 WALL STREET CROWN: Steep patinated green-copper pyramid roof + glowing dormer band + needle spire!
  const pyrY0 = y3 + 0.004;
  const pyrH = Math.max(0.32, 0.42 * heightScale);
  const baseR = rectRing(-hw3 * 1.03, -hd3 * 1.03, hw3 * 1.03, hd3 * 1.03);
  const midR = rectRing(-hw3 * 0.52, -hd3 * 0.52, hw3 * 0.52, hd3 * 0.52);
  emitLoft(f, met, baseR, midR, pyrY0, pyrY0 + pyrH * 0.48, copper, copper, 0, false);
  // Subtle glowing lantern gallery slit mid-pyramid
  const lanY0 = pyrY0 + pyrH * 0.48;
  const lanY1 = lanY0 + pyrH * 0.10;
  emitLoft(f, f.b.g, midR, midR, lanY0, lanY1, dayGlassTint(glass, WARM_LIT, on, 0.16), copper, on ? 0.42 : 0, false);
  emitPyramid(f, met, midR, lanY1, 0, pyrY0 + pyrH, 0, shade(copper, 1.08));

  const spireH = Math.max(0.14, 0.19 * heightScale);
  f.cyl(met, 0, pyrY0 + pyrH - 0.005, 0, 0.012, spireH, shade(copper, 1.15), 6, 0);
  emitSpireBeacon(f, 0, 0, pyrY0 + pyrH + spireH - 0.006, 0.013, 0.024, on, RED_BEACON);
}

/**
 * 13. One Worldwide Plaza (825 Eighth Ave, 1989 — SOM / David Childs, 237 m):
 * Warm granite podium, iconic red-brick masonry skyscraper shaft with stepped shoulders,
 * patinated copper pyramid crown & central glowing glass pyramid lantern ("David's Diamond")!
 */
export function buildNycOneWorldwidePlaza(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const granite = wc(WWP_GRANITE);
  const brick = wc(WWP_BRICK);
  const trim = wc(rgb('#e2d6c4'));
  const copper = wc(WWP_COPPER);
  const glass = wc(WWP_GLASS);

  safePad(f, hu, hv, wc(P.paving), 0.012);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  const bu0 = u0 + 0.014;
  const bu1 = u1 - 0.014;
  const bv0 = v0 + 0.014;
  const bv1 = v1 - 0.014;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // 1. Warm pinkish-tan granite podium base
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv0, bu1, bv1),
    0.014,
    Math.max(0.24, 0.30 * heightScale),
    Math.max(3, Math.round(3.5 * heightScale)),
    granite,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    trim,
    true
  );

  // 2. Iconic red-brick main skyscraper shaft with clean chamfered corner step-ins
  const hw1 = bw * 0.42;
  const hd1 = bd * 0.42;
  const yShaft1 = emitCurtainRingStack(
    f,
    () => rectRing(-hw1, -hd1, hw1, hd1),
    yPod + 0.004,
    Math.max(0.66, 0.84 * heightScale),
    Math.max(8, Math.round(9 * heightScale)),
    brick,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 19,
    trim,
    true
  );

  // 3. Upper red-brick setback shoulder tier
  const hw2 = hw1 * 0.82;
  const hd2 = hd1 * 0.82;
  const yShaft2 = emitCurtainRingStack(
    f,
    () => rectRing(-hw2, -hd2, hw2, hd2),
    yShaft1 + 0.004,
    Math.max(0.22, 0.28 * heightScale),
    Math.max(3, Math.round(3.5 * heightScale)),
    shade(brick, 1.04),
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 37,
    trim,
    true
  );

  // Limestone crown cornice band
  const cornY = yShaft2 + 0.003;
  f.rbox(s, -hw2 - 0.010, -hd2 - 0.010, hw2 + 0.010, hd2 + 0.010, cornY, 0.022, trim);

  // 4. Stepped patinated-copper pyramid frustum + ICONIC central glowing glass pyramid lantern ("David's Diamond")!
  const pyrY0 = cornY + 0.024;
  const frustH = Math.max(0.14, 0.18 * heightScale);
  const rBot = rectRing(-hw2 * 0.96, -hd2 * 0.96, hw2 * 0.96, hd2 * 0.96);
  const rMid = rectRing(-hw2 * 0.46, -hd2 * 0.46, hw2 * 0.46, hd2 * 0.46);
  emitLoft(f, met, rBot, rMid, pyrY0, pyrY0 + frustH, copper, shade(copper, 1.06), 0, true);

  // Glowing glass pyramid lantern atop the copper frustum
  const diaY0 = pyrY0 + frustH + 0.003;
  const diaH = Math.max(0.15, 0.19 * heightScale);
  const diaRing = rectRing(-hw2 * 0.42, -hd2 * 0.42, hw2 * 0.42, hd2 * 0.42);
  emitPyramid(f, f.b.g, diaRing, diaY0, 0, diaY0 + diaH, 0, dayGlassTint(glass, WARM_LIT, on, 0.16), on ? 0.40 : 0);
  // Crisp bronze corner ribs framing the glass pyramid (near-only fine detail)
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      emitStrut(f, met, [diaRing[i][0], diaY0, diaRing[i][1]], [0, diaY0 + diaH, 0], 0.0055, shade(copper, 0.85));
    }
  });
  emitSpireBeacon(f, 0, 0, diaY0 + diaH + 0.002, 0.013, 0.022, on, WARM_LIT);
}

/**
 * 14. Lever House (390 Park Ave, 1952 — SOM / Gordon Bunshaft):
 * Iconic blue-green stainless-mullioned horizontal glass slab floating perpendicularly
 * over an elevated 2-story courtyard podium with an open landscaped garden court!
 */
export function buildNycLeverHouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const aqua = wc(LEVER_AQUA);
  const steel = wc(LEVER_STEEL);
  const glass = wc(LEVER_GLASS);
  const plaza = wc(rgb('#d8d4ca'));
  const garden = wc(rgb('#4f8f42'));

  // 1. Pale terrazzo Park Ave ground plaza
  const plazaH = 0.016;
  safePad(f, hu, hv, plaza, plazaH);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  const bu0 = u0 + 0.014;
  const bu1 = u1 - 0.014;
  const bv0 = v0 + 0.014;
  const bv1 = v1 - 0.014;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Open ground-level courtyard garden framed by bright limestone coping (strictly clear of pilotis)
  const ctU0 = bu0 + bw * 0.24;
  const ctU1 = bu1 - bw * 0.24;
  const ctV0 = bv0 + bd * 0.30;
  const ctV1 = bv1 - bd * 0.22;
  if (ctU1 - ctU0 > 0.14 && ctV1 - ctV0 > 0.12) {
    f.rbox(s, ctU0, ctV0, ctU1, ctV1, plazaH + 0.002, 0.016, shade(plaza, 1.06));
    f.rbox(s, ctU0 + 0.014, ctV0 + 0.014, ctU1 - 0.014, ctV1 - 0.014, plazaH + 0.018, 0.008, garden, { top: shade(garden, 1.08) });
    f.dome(s, (ctU0 + ctU1) * 0.5, plazaH + 0.026, (ctV0 + ctV1) * 0.5, Math.min(0.055, (ctU1 - ctU0) * 0.22), shade(garden, 0.88), 7, 3, 1.1);
  }

  // Stainless-steel ground pilotis columns supporting the floating 2-story courtyard podium
  const stiltH = Math.max(0.11, 0.13 * heightScale);
  const colS = 0.018;
  for (const cu of [bu0 + 0.024, (bu0 + bu1) * 0.5, bu1 - 0.024]) {
    f.box(met, cu, plazaH + 0.002, bv1 - 0.024, colS, stiltH, colS, steel);
    f.box(met, cu, plazaH + 0.002, bv0 + 0.024, colS, stiltH, colS, steel);
  }
  // Recessed glass ground lobby core under the rear wing
  f.rbox(
    f.b.g,
    bu0 + bw * 0.14,
    bv0 + 0.02,
    bu1 - bw * 0.14,
    bv0 + bd * 0.26,
    plazaH + 0.002,
    stiltH - 0.004,
    dayGlassTint(glass, COOL_LIT, on, 0.14),
    { e: on ? 0.160 : 0 }
  );

  // 2. Floating 2-story horizontal blue-green glass courtyard podium (U-frame + front bar around open court!)
  const podY0 = plazaH + stiltH + 0.003;
  const podH = Math.max(0.18, 0.22 * heightScale);
  const wingW = bw * 0.22;
  const barD = bd * 0.24;
  // Rear bar (spans full width)
  const yPodRear = emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv0, bu1, bv0 + barD),
    podY0,
    podH,
    2,
    steel,
    boarded ? rgb('#27313b') : aqua,
    COOL_LIT,
    on,
    seed,
    shade(steel, 0.92),
    true
  );
  // Front bar (spans full width)
  emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv1 - barD, bu1, bv1),
    podY0,
    podH,
    2,
    steel,
    boarded ? rgb('#27313b') : aqua,
    COOL_LIT,
    on,
    seed + 7,
    shade(steel, 0.92),
    true
  );
  // Left & right side connecting bars (inset slightly in v to stay non-coplanar with front/rear bars)
  const sideV0 = bv0 + barD + 0.004;
  const sideV1 = bv1 - barD - 0.004;
  if (sideV1 - sideV0 > 0.06) {
    emitCurtainRingStack(
      f,
      () => rectRing(bu0 + 0.004, sideV0, bu0 + wingW, sideV1),
      podY0,
      podH,
      2,
      steel,
      boarded ? rgb('#27313b') : aqua,
      COOL_LIT,
      on,
      seed + 13,
      shade(steel, 0.92),
      true
    );
    emitCurtainRingStack(
      f,
      () => rectRing(bu1 - wingW, sideV0, bu1 - 0.004, sideV1),
      podY0,
      podH,
      2,
      steel,
      boarded ? rgb('#27313b') : aqua,
      COOL_LIT,
      on,
      seed + 19,
      shade(steel, 0.92),
      true
    );
  }

  // 3. ICONIC LEVER HOUSE SLAB: Slender vertical blue-green glass slab rising perpendicularly from the left/rear side!
  const slabU0 = bu0 + 0.018;
  const slabU1 = bu0 + Math.max(0.24, bw * 0.38);
  const slabV0 = bv0 + 0.018;
  const slabV1 = bv1 - 0.018;
  const slabY0 = yPodRear + 0.005;
  // Subtle recessed dark-steel neck ("shadow floor") separating podium and floating slab
  const neckH = 0.048;
  f.rbox(met, slabU0 + 0.018, slabV0 + 0.018, slabU1 - 0.018, slabV1 - 0.018, slabY0, neckH, shade(steel, 0.65));

  const shaftY0 = slabY0 + neckH + 0.003;
  const shaftH = Math.max(0.88, 1.08 * heightScale);
  const ySlabTop = emitCurtainRingStack(
    f,
    () => rectRing(slabU0, slabV0, slabU1, slabV1),
    shaftY0,
    shaftH,
    Math.max(10, Math.round(11 * heightScale)),
    steel,
    boarded ? rgb('#27313b') : glass,
    COOL_LIT,
    on,
    seed + 37,
    steel,
    true
  );

  // Crisp stainless-steel vertical mullions along the long side faces of the Lever slab (near-only fine detail)
  detail(f, () => {
    const nMul = Math.max(4, Math.min(9, Math.round((slabV1 - slabV0) / 0.14)));
    for (let i = 1; i < nMul; i++) {
      const mv = slabV0 + (i / nMul) * (slabV1 - slabV0);
      f.box(met, slabU1 + 0.004, shaftY0 + 0.004, mv, 0.008, shaftH - 0.008, 0.009, shade(steel, 1.08));
      f.box(met, slabU0 - 0.004, shaftY0 + 0.004, mv, 0.008, shaftH - 0.008, 0.009, shade(steel, 1.08));
    }
  });

  // Clean recessed dark-steel mechanical penthouse screen atop the slab
  const mechH = Math.max(0.075, 0.095 * heightScale);
  f.rbox(met, slabU0 + 0.022, slabV0 + 0.026, slabU1 - 0.022, slabV1 - 0.026, ySlabTop + 0.004, mechH, shade(steel, 0.80), {
    top: shade(steel, 0.95),
  });
  emitSpireBeacon(f, (slabU0 + slabU1) * 0.5, (slabV0 + slabV1) * 0.5, ySlabTop + mechH + 0.006, 0.013, 0.020, on, RED_BEACON);
}

/**
 * 15. 270 Park Avenue (JPMorgan Chase HQ — Foster + Partners, 423 m):
 * Monumental splayed bronze fan-column base lifting the tower over a sunlit plaza,
 * rising in 5 dramatic telescopic bronze-diagrid stepped setbacks!
 */
export function buildNyc270ParkAve(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const bronze = wc(PARK270_BRONZE);
  const bronzeHi = wc(PARK270_BRONZE_HI);
  const glass = wc(PARK270_GLASS);
  const plaza = wc(rgb('#d4cfc6'));

  const plazaH = 0.016;
  safePad(f, hu, hv, plaza, plazaH);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.016;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // 1. ICONIC SPLAYED BRONZE FAN-COLUMN BASE lifting the tower above a glowing glass atrium!
  const fanH = Math.max(0.22, 0.26 * heightScale);
  const fanY0 = plazaH + 0.002;
  const deckY = fanY0 + fanH;

  // Recessed illuminated glass lobby atrium inside the fan columns
  f.rbox(
    f.b.g,
    bu0 + bw * 0.18,
    bv0 + bd * 0.18,
    bu1 - bw * 0.18,
    bv1 - bd * 0.18,
    fanY0,
    fanH - 0.004,
    dayGlassTint(glass, WARM_LIT, on, 0.15),
    { e: on ? 0.162 : 0 }
  );

  // Heavy bronze fan-column base piers + splayed V-struts fanning out to the transfer deck!
  const pierCenters = [-bw * 0.28, bw * 0.28];
  for (const pu of pierCenters) {
    for (const pv of [bv0 + 0.045, bv1 - 0.045]) {
      f.box(met, pu, fanY0, pv, 0.032, 0.036, 0.032, bronze);
      // 3-way bronze fan struts rising to the perimeter deck
      emitStrut(f, met, [pu, fanY0 + 0.030, pv], [pu - bw * 0.19, deckY, pv], 0.011, bronzeHi);
      emitStrut(f, met, [pu, fanY0 + 0.030, pv], [pu, deckY, pv], 0.011, bronzeHi);
      emitStrut(f, met, [pu, fanY0 + 0.030, pv], [pu + bw * 0.19, deckY, pv], 0.011, bronzeHi);
    }
  }
  // Bold bronze transfer deck slab
  f.rbox(met, bu0, bv0, bu1, bv1, deckY, 0.026, bronze, { top: bronzeHi });

  // 2. Five telescopic stepped bronze-and-glass tiers with exterior diamond diagrid bracing!
  const tiers: [number, number, number, number][] = [
    [1.0, 0.96, 0.42 * heightScale, 5],
    [0.82, 0.84, 0.38 * heightScale, 4],
    [0.64, 0.72, 0.36 * heightScale, 4],
    [0.46, 0.58, 0.32 * heightScale, 4],
    [0.30, 0.44, 0.24 * heightScale, 3],
  ];
  let cy = deckY + 0.030;
  let topHW = bw * 0.5;
  let topHD = bd * 0.5;

  for (let t = 0; t < tiers.length; t++) {
    const [su, sv, rawH, bands] = tiers[t];
    const hw = Math.max(0.09, bw * 0.5 * su);
    const hd = Math.max(0.09, bd * 0.5 * sv);
    const h = Math.max(0.18, rawH);
    const yEnd = emitCurtainRingStack(
      f,
      () => rectRing(-hw, -hd, hw, hd),
      cy,
      h,
      Math.max(bands, Math.round(bands * heightScale)),
      bronze,
      boarded ? rgb('#272b30') : glass,
      WARM_LIT,
      on,
      seed + t * 29,
      bronzeHi,
      true
    );
    // Exterior bronze diamond diagrid X-bracing proud of front (+v) and back (-v) faces (near-only fine detail)
    detail(f, () => {
      for (const faceSign of [-1, 1]) {
        const fv = faceSign * (hd + 0.008);
        emitStrut(f, met, [-hw + 0.012, cy + 0.006, fv], [hw - 0.012, yEnd - 0.006, fv], 0.0065, bronzeHi);
        emitStrut(f, met, [hw - 0.012, cy + 0.006, fv], [-hw + 0.012, yEnd - 0.006, fv], 0.0065, bronzeHi);
      }
    });
    cy = yEnd + 0.004;
    topHW = hw;
    topHD = hd;
  }

  // Luminous bronze-framed top crown gallery + aviation beacon
  const crownH = Math.max(0.09, 0.11 * heightScale);
  f.rbox(
    f.b.g,
    -topHW * 0.90,
    -topHD * 0.90,
    topHW * 0.90,
    topHD * 0.90,
    cy,
    crownH,
    dayGlassTint(glass, AMBER_LIT, on, 0.16),
    { e: on ? 0.40 : 0 }
  );
  f.rbox(met, -topHW * 0.96, -topHD * 0.96, topHW * 0.96, topHD * 0.96, cy + crownH + 0.002, 0.020, bronzeHi, { top: s ? bronze : bronzeHi });
  emitSpireBeacon(f, 0, 0, cy + crownH + 0.024, 0.013, 0.024, on, RED_BEACON);
}

/**
 * 16. 53W53 (Jean Nouvel, 2019 — 320 m):
 * Tapered dark-steel-and-silver diagrid crystalline monolith splitting cleanly into
 * 3 sharp, staggered, angled triangular peaks!
 */
export function buildNyc53W53(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const slate = wc(W53_SLATE);
  const silver = wc(W53_SILVER);
  const glass = wc(W53_GLASS);

  safePad(f, hu, hv, wc(P.concrete[0]), 0.012);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  const hw0 = Math.max(0.22, (u1 - u0) * 0.45);
  const hd0 = Math.max(0.20, (v1 - v0) * 0.42);

  // Tapered main crystalline body via smooth lofted curtain stack
  const bodyH = Math.max(0.95, 1.24 * heightScale);
  const yBody0 = 0.014;
  const ringAt = (t: number): Pt2[] => {
    const su = 1 - t * 0.24;
    const sv = 1 - t * 0.30;
    return rectRing(-hw0 * su, -hd0 * sv, hw0 * su, hd0 * sv);
  };

  const yBodyTop = emitCurtainRingStack(
    f,
    ringAt,
    yBody0,
    bodyH,
    Math.max(11, Math.round(13 * heightScale)),
    slate,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    silver,
    false
  );

  // Iconic Jean Nouvel asymmetric black-and-silver diagrid exoskeleton crisscrossing the tapered shaft (near-only fine detail)
  detail(f, () => {
    const nDiag = 4;
    for (let k = 0; k < nDiag; k++) {
      const t0 = k / nDiag;
      const t1 = (k + 1) / nDiag;
      const rA = ringAt(t0);
      const rB = ringAt(t1);
      const ya = yBody0 + t0 * bodyH + 0.006;
      const yb = yBody0 + t1 * bodyH - 0.006;
      for (let side = 0; side < 4; side++) {
        const next = (side + 1) % 4;
        const a0 = rA[side];
        const a1 = rA[next];
        const b0 = rB[side];
        const b1 = rB[next];
        // Outward radial nudge by 1.025 so struts sit cleanly proud of curtain wall
        emitStrut(f, met, [a0[0] * 1.025, ya, a0[1] * 1.025], [b1[0] * 1.025, yb, b1[1] * 1.025], 0.0065, silver);
        emitStrut(f, met, [a1[0] * 1.025, ya, a1[1] * 1.025], [b0[0] * 1.025, yb, b0[1] * 1.025], 0.0065, shade(slate, 1.25));
      }
    }
  });

  // ICONIC 3 SHARP ANGLED TRIANGULAR CRYSTALLINE PEAKS rising from the summit!
  const hwT = hw0 * 0.76;
  const hdT = hd0 * 0.70;
  const peakBaseY = yBodyTop + 0.004;
  // 3 disjoint sub-footprints along u so zero coplanar faces between the 3 peaks!
  const peaks: [number, number, number, number, number, number][] = [
    // [uMin, uMax, vMin, vMax, peakH, apexShiftU]
    [-hwT * 0.96, -hwT * 0.24, -hdT * 0.88, hdT * 0.84, 0.42 * heightScale, -hwT * 0.46],
    [-hwT * 0.18, hwT * 0.46, -hdT * 0.92, hdT * 0.92, 0.68 * heightScale, hwT * 0.10],
    [hwT * 0.52, hwT * 0.96, -hdT * 0.80, hdT * 0.76, 0.30 * heightScale, hwT * 0.68],
  ];

  let highestApexY = peakBaseY;
  let highestApexU = 0;

  for (let p = 0; p < peaks.length; p++) {
    const [pu0, pu1, pv0, pv1, rawPH, apexU] = peaks[p];
    const pH = Math.max(0.20, rawPH);
    const pRing = rectRing(pu0, pv0, pu1, pv1);
    const apexV = (pv0 + pv1) * 0.5 + (p === 1 ? -0.02 : 0.015);
    const apexY = peakBaseY + pH;
    // Alternating crystalline glass & slate-steel faces using f.tri (zero degenerate triangles!)
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const b0 = pRing[i];
      const b1 = pRing[j];
      const isGlassFace = i % 2 === 0;
      if (isGlassFace) {
        f.tri(
          f.b.g,
          [b0[0], peakBaseY, b0[1]],
          [b1[0], peakBaseY, b1[1]],
          [apexU, apexY, apexV],
          dayGlassTint(glass, WARM_LIT, on, 0.15),
          on ? 0.42 : 0
        );
      } else {
        f.tri(met, [b0[0], peakBaseY, b0[1]], [b1[0], peakBaseY, b1[1]], [apexU, apexY, apexV], shade(slate, 1.10));
      }
      // Crisp silver ridge edge rib running to the sharp apex (near-only fine detail)
      detail(f, () => {
        emitStrut(f, met, [b0[0], peakBaseY, b0[1]], [apexU, apexY, apexV], 0.0055, silver);
      });
    }
    if (apexY > highestApexY) {
      highestApexY = apexY;
      highestApexU = apexU;
    }
  }
  emitSpireBeacon(f, highestApexU, -0.02, highestApexY + 0.003, 0.013, 0.022, on, RED_BEACON);
}

/**
 * 17. 220 Central Park South (Robert A.M. Stern, 2019 — 290 m):
 * Stately pale Alabama limestone neoclassical skyscraper with lower park-facing Villa wing,
 * rhythmic projecting vertical pilasters, classical setbacks & illuminated lantern crown!
 */
export function buildNyc220CentralParkSouth(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(CPS220_STONE);
  const trim = wc(CPS220_TRIM);
  const glass = wc(CPS220_GLASS);
  const bronze = wc(rgb('#5b5046'));

  safePad(f, hu, hv, wc(P.paving), 0.012);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  const bu0 = u0 + 0.014;
  const bu1 = u1 - 0.014;
  const bv0 = v0 + 0.014;
  const bv1 = v1 - 0.014;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // 1. Lower Park-facing neoclassical Villa wing at front (+v)
  const splitV = bv0 + bd * 0.62;
  const villaH = Math.max(0.32, 0.40 * heightScale);
  const yVilla = emitCurtainRingStack(
    f,
    () => rectRing(bu0 + 0.01, splitV + 0.006, bu1 - 0.01, bv1),
    0.014,
    villaH,
    Math.max(4, Math.round(4.5 * heightScale)),
    stone,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    trim,
    false
  );
  cornice(f, bu0 + 0.01, splitV + 0.006, bu1 - 0.01, bv1, yVilla + 0.002, trim, 0.016, 0.022);

  // 2. Soaring slender pale Alabama limestone main tower rising behind the Villa
  const tu0 = bu0 + bw * 0.14;
  const tu1 = bu1 - bw * 0.14;
  const tv0 = bv0;
  const tv1 = splitV;
  const tw = tu1 - tu0;
  const td = tv1 - tv0;
  const tcu = (tu0 + tu1) * 0.5;
  const tcv = (tv0 + tv1) * 0.5;

  const shaft1H = Math.max(0.86, 1.08 * heightScale);
  const yShaft1 = emitCurtainRingStack(
    f,
    () => rectRing(tu0, tv0, tu1, tv1),
    0.014,
    shaft1H,
    Math.max(10, Math.round(11 * heightScale)),
    stone,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 19,
    trim,
    false
  );

  // Rhythmic projecting vertical Alabama limestone pilasters up shaft faces (near-only fine detail)
  detail(f, () => {
    const nPil = Math.max(3, Math.min(6, Math.round(tw / 0.14)));
    const pilW = Math.max(0.012, tw * 0.036);
    for (let i = 0; i <= nPil; i++) {
      const pu = tu0 + 0.014 + (i / nPil) * (tw - 0.028);
      f.box(s, pu, 0.018, tv1 + 0.004, pilW, shaft1H - 0.008, 0.012, trim);
      f.box(s, pu, 0.018, tv0 - 0.004, pilW, shaft1H - 0.008, 0.012, trim);
    }
  });
  // Intermediate classical string cornice
  cornice(f, tu0, tv0, tu1, tv1, yShaft1 + 0.002, trim, 0.018, 0.024);

  // 3. Classical setback upper penthouse tier
  const hw2 = tw * 0.40;
  const hd2 = td * 0.40;
  const yShaft2 = emitCurtainRingStack(
    f,
    () => rectRing(tcu - hw2, tcv - hd2, tcu + hw2, tcv + hd2),
    yShaft1 + 0.028,
    Math.max(0.28, 0.34 * heightScale),
    Math.max(3, Math.round(4 * heightScale)),
    trim,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 41,
    trim,
    false
  );

  // 4. Neoclassical illuminated colonnaded lantern crown + low bronze hipped roof cap
  const lanY0 = yShaft2 + 0.004;
  const lanH = Math.max(0.11, 0.14 * heightScale);
  const lhw = hw2 * 0.78;
  const lhd = hd2 * 0.78;
  f.rbox(
    f.b.g,
    tcu - lhw,
    tcv - lhd,
    tcu + lhw,
    tcv + lhd,
    lanY0,
    lanH,
    dayGlassTint(glass, WARM_LIT, on, 0.16),
    { e: on ? 0.40 : 0 }
  );
  // Classical corner lantern piers (strictly below glass top to avoid coplanar +Y overlap)
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      f.box(s, tcu + su * lhw, lanY0, tcv + sv * lhd, 0.018, lanH - 0.002, 0.018, trim);
    }
  }
  const capY0 = lanY0 + lanH + 0.003;
  f.rbox(s, tcu - lhw - 0.012, tcv - lhd - 0.012, tcu + lhw + 0.012, tcv + lhd + 0.012, capY0, 0.018, trim);
  const capRing = rectRing(tcu - lhw * 0.96, tcv - lhd * 0.96, tcu + lhw * 0.96, tcv + lhd * 0.96);
  emitPyramid(f, met, capRing, capY0 + 0.020, tcu, capY0 + 0.085, tcv, bronze);
  emitSpireBeacon(f, tcu, tcv, capY0 + 0.086, 0.013, 0.020, on, WARM_LIT);
}

/**
 * 18. The Spiral (66 Hudson Blvd — BIG, 2022 — 314 m):
 * Crisp silver-and-blue glass skyscraper wrapped by a spiraling sequence of green
 * landscaped sky-terraces framed by bright silver parapets!
 */
export function buildNycSpiralHudsonYards(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const glass = wc(SPIRAL_GLASS);
  const silver = wc(SPIRAL_SILVER);
  const garden = wc(SPIRAL_GARDEN);
  const shrubCol = wc(rgb('#3f7a38'));

  safePad(f, hu, hv, wc(P.concrete[2]), 0.012);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.016;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // 6 spiraling setback tiers: each tier shifts/trims a successive edge (+v, +u, -v, -u, +v, +u)
  // leaving a bright-parapet landscaped green sky-terrace wrapping up the tower!
  let curU0 = bu0;
  let curU1 = bu1;
  let curV0 = bv0;
  let curV1 = bv1;
  let cy = 0.014;
  const stepU = bw * 0.085;
  const stepV = bd * 0.085;
  const nTiers = 6;
  const tierH = Math.max(0.20, 0.25 * heightScale);

  for (let t = 0; t < nTiers; t++) {
    const yEnd = emitCurtainRingStack(
      f,
      () => rectRing(curU0, curV0, curU1, curV1),
      cy,
      tierH,
      Math.max(2, Math.round(2.5 * heightScale)),
      silver,
      boarded ? rgb('#27313b') : glass,
      COOL_LIT,
      on,
      seed + t * 19,
      silver,
      true
    );

    // Compute next tier bounds by carving the spiraling sky-terrace strip along edge `t % 4`
    let nU0 = curU0;
    let nU1 = curU1;
    let nV0 = curV0;
    let nV1 = curV1;
    let tU0 = curU0;
    let tU1 = curU1;
    let tV0 = curV0;
    let tV1 = curV1;

    const edge = t % 4;
    if (edge === 0 && curV1 - curV0 > stepV * 3.2) {
      nV1 = curV1 - stepV;
      tV0 = nV1 + 0.004;
      tV1 = curV1 - 0.004;
      tU0 = curU0 + 0.004;
      tU1 = curU1 - 0.004;
    } else if (edge === 1 && curU1 - curU0 > stepU * 3.2) {
      nU1 = curU1 - stepU;
      tU0 = nU1 + 0.004;
      tU1 = curU1 - 0.004;
      tV0 = curV0 + 0.004;
      tV1 = curV1 - 0.004;
    } else if (edge === 2 && curV1 - curV0 > stepV * 3.2) {
      nV0 = curV0 + stepV;
      tV0 = curV0 + 0.004;
      tV1 = nV0 - 0.004;
      tU0 = curU0 + 0.004;
      tU1 = curU1 - 0.004;
    } else if (curU1 - curU0 > stepU * 3.2) {
      nU0 = curU0 + stepU;
      tU0 = curU0 + 0.004;
      tU1 = nU0 - 0.004;
      tV0 = curV0 + 0.004;
      tV1 = curV1 - 0.004;
    }

    // Bright silver-framed green landscaped sky-terrace on the exposed setback shelf!
    if (t < nTiers - 1 && tU1 - tU0 > 0.032 && tV1 - tV0 > 0.032) {
      const ty = yEnd + 0.004;
      // Bright silver perimeter planter/parapet frame so green terrace separates cleanly from ground grass
      f.rbox(s, tU0, tV0, tU1, tV1, ty, 0.022, silver, { top: shade(silver, 1.08) });
      if (tU1 - tU0 > 0.05 && tV1 - tV0 > 0.05) {
        f.rbox(s, tU0 + 0.012, tV0 + 0.012, tU1 - 0.012, tV1 - 0.012, ty + 0.023, 0.008, garden, { top: shade(garden, 1.06) });
        const mu = (tU0 + tU1) * 0.5;
        const mv = (tV0 + tV1) * 0.5;
        const sr = Math.min(0.028, Math.min(tU1 - tU0, tV1 - tV0) * 0.30);
        f.dome(s, mu, ty + 0.031, mv, sr, shrubCol, 6, 2, 1.15);
      }
    }

    curU0 = nU0;
    curU1 = nU1;
    curV0 = nV0;
    curV1 = nV1;
    cy = yEnd + 0.005;
  }

  // Bright silver cantilevered crown mechanical screen & beacon
  const crownH = Math.max(0.10, 0.13 * heightScale);
  f.rbox(met, curU0 + 0.010, curV0 + 0.010, curU1 - 0.010, curV1 - 0.010, cy, crownH, shade(silver, 0.92), { top: silver });
  emitSpireBeacon(f, (curU0 + curU1) * 0.5, (curV0 + curV1) * 0.5, cy + crownH + 0.003, 0.013, 0.024, on, RED_BEACON);
}

/**
 * 19. One57 (Christian de Portzamparc, 2014 — 306 m):
 * Tall, slender blue-silver Billionaires' Row curtain-wall slab with dark-cobalt vertical
 * waterfall stripe accents and a sweeping curved/stepped sloped waterfall crown!
 */
export function buildNycOne57(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(ONE57_GLASS);
  const cobalt = wc(ONE57_COBALT);
  const silver = wc(ONE57_SILVER);

  safePad(f, hu, hv, wc(P.concrete[1]), 0.012);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  // Slender Billionaires' Row slab footprint
  const bw = (u1 - u0) * 0.72;
  const bd = (v1 - v0) * 0.58;
  const tu0 = -bw * 0.5;
  const tu1 = bw * 0.5;
  const tv0 = -bd * 0.5;
  const tv1 = bd * 0.5;

  // 1. Sleek podium + tall slender blue-silver curtain-wall slab
  const shaftH = Math.max(1.22, 1.56 * heightScale);
  const yShaft0 = 0.014;
  const yShaftTop = emitCurtainRingStack(
    f,
    () => rectRing(tu0, tv0, tu1, tv1),
    yShaft0,
    shaftH,
    Math.max(13, Math.round(15 * heightScale)),
    silver,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    silver,
    false
  );

  // Signature One57 dark-cobalt vertical waterfall accent stripes proud of front & back facades (near-only fine detail)
  detail(f, () => {
    const stripeFracs = [-0.34, -0.10, 0.14, 0.36];
    for (let i = 0; i < stripeFracs.length; i++) {
      const su = stripeFracs[i] * bw;
      const sw = Math.max(0.018, bw * 0.075);
      const sY0 = yShaft0 + shaftH * (0.12 + (i % 2) * 0.10);
      const sH = shaftH * (0.76 - (i % 2) * 0.12);
      f.box(met, su, sY0, tv1 + 0.005, sw, sH, 0.010, cobalt);
      f.box(met, su, sY0, tv0 - 0.005, sw, sH, 0.010, cobalt);
    }
  });

  // 2. ICONIC SWEEPING CURVED WATERFALL SLOPED CROWN curving gracefully from rear spine to front!
  const crownSteps = 5;
  const crownTotalH = Math.max(0.30, 0.40 * heightScale);
  const stepH = crownTotalH / crownSteps;
  let cy = yShaftTop + 0.004;

  for (let k = 0; k < crownSteps; k++) {
    const frac0 = k / crownSteps;
    const frac1 = (k + 1) / crownSteps;
    // Quadratic waterfall curve receding from +v (front) toward -v (tall rear spine)
    const vFront0 = tv1 - bd * 0.72 * (frac0 * frac0);
    const vFront1 = tv1 - bd * 0.72 * (frac1 * frac1);
    const r0 = rectRing(tu0 + 0.004, tv0 + 0.004, tu1 - 0.004, vFront0);
    const r1 = rectRing(tu0 + 0.004, tv0 + 0.004, tu1 - 0.004, vFront1);
    const isLast = k === crownSteps - 1;
    emitLoft(
      f,
      f.b.g,
      r0,
      r1,
      cy,
      cy + stepH,
      dayGlassTint(k % 2 === 0 ? glass : cobalt, WARM_LIT, on, 0.14),
      silver,
      on ? 0.40 : 0,
      isLast
    );
    // Crisp silver curved edge ribs along left and right edges of the waterfall slope (near-only fine detail)
    detail(f, () => {
      emitStrut(f, met, [tu0 + 0.002, cy, vFront0], [tu0 + 0.002, cy + stepH, vFront1], 0.006, silver);
      emitStrut(f, met, [tu1 - 0.002, cy, vFront0], [tu1 - 0.002, cy + stepH, vFront1], 0.006, silver);
    });
    cy += stepH;
  }
  emitSpireBeacon(f, 0, tv0 + bd * 0.14, cy + 0.004, 0.013, 0.022, on, RED_BEACON);
}

/**
 * 20. 570 Lexington Avenue (General Electric / RCA Victor Building, 1931 — 195 m):
 * Warm salmon-buff Art Deco brick shaft rising to an unmistakable octagonal
 * Gothic-Deco terracotta & gilded-brass filigree crown!
 */
export function buildNycGEBuilding570Lex(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const salmon = wc(GE570_SALMON);
  const terra = wc(GE570_TERRA);
  const gold = wc(GE570_GOLD);
  const glass = wc(GE570_GLASS);

  safePad(f, hu, hv, wc(P.paving), 0.012);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  const bu0 = u0 + 0.014;
  const bu1 = u1 - 0.014;
  const bv0 = v0 + 0.014;
  const bv1 = v1 - 0.014;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // 1. Broad salmon-buff Art Deco brick podium
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv0, bu1, bv1),
    0.014,
    Math.max(0.28, 0.36 * heightScale),
    Math.max(3, Math.round(4 * heightScale)),
    salmon,
    boarded ? rgb('#27313b') : glass,
    AMBER_LIT,
    on,
    seed,
    terra,
    false
  );

  // 2. Slender square-chamfered salmon-brick Art Deco shaft with vertical piers
  const hw1 = Math.max(0.14, bw * 0.34);
  const hd1 = Math.max(0.14, bd * 0.34);
  const shaftH = Math.max(0.76, 0.96 * heightScale);
  const yShaft = emitCurtainRingStack(
    f,
    () => rectRing(-hw1, -hd1, hw1, hd1),
    yPod + 0.004,
    shaftH,
    Math.max(9, Math.round(10 * heightScale)),
    salmon,
    boarded ? rgb('#27313b') : glass,
    AMBER_LIT,
    on,
    seed + 23,
    terra,
    false
  );

  // Projecting vertical salmon-terracotta Deco ribs (near-only fine detail)
  detail(f, () => {
    const ribW = Math.max(0.011, hw1 * 0.09);
    for (const frac of [-0.55, 0, 0.55]) {
      f.box(s, frac * hw1 * 1.6, yPod + 0.008, hd1 + 0.004, ribW, shaftH - 0.010, 0.012, terra);
      f.box(s, frac * hw1 * 1.6, yPod + 0.008, -hd1 - 0.004, ribW, shaftH - 0.010, 0.012, terra);
      f.box(s, hw1 + 0.004, yPod + 0.008, frac * hd1 * 1.6, 0.012, shaftH - 0.010, ribW, terra);
      f.box(s, -hw1 - 0.004, yPod + 0.008, frac * hd1 * 1.6, 0.012, shaftH - 0.010, ribW, terra);
    }
  });

  // 3. ICONIC 570 LEXINGTON OCTAGONAL GOTHIC-DECO FILIGREE CROWN!
  const octR = Math.min(hw1, hd1) * 0.94;
  const crown1Y0 = yShaft + 0.004;
  const crown1H = Math.max(0.18, 0.24 * heightScale);
  const yCrown1 = emitCurtainRingStack(
    f,
    () => regularRing(8, octR, octR, Math.PI / 8),
    crown1Y0,
    crown1H,
    3,
    terra,
    boarded ? rgb('#27313b') : glass,
    AMBER_LIT,
    on,
    seed + 47,
    gold,
    false
  );

  // Glowing octagonal Gothic-Deco lancet filigree lantern surrounded by 8 pointed terracotta & gold pinnacles!
  const lanY0 = yCrown1 + 0.004;
  const lanH = Math.max(0.18, 0.24 * heightScale);
  const lanR = octR * 0.66;
  const lanRingBot = regularRing(8, lanR, lanR, Math.PI / 8);
  const lanRingTop = regularRing(8, lanR * 0.72, lanR * 0.72, Math.PI / 8);
  emitLoft(
    f,
    f.b.g,
    lanRingBot,
    lanRingTop,
    lanY0,
    lanY0 + lanH,
    dayGlassTint(glass, AMBER_LIT, on, 0.16),
    gold,
    on ? 0.42 : 0,
    false
  );
  // 8 soaring Gothic-Deco filigree corner buttress fins rising past the lantern rim!
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 - (i / 8) * Math.PI * 2;
    const fu = Math.cos(a) * (octR * 0.84);
    const fv = Math.sin(a) * (octR * 0.84);
    f.cyl(s, fu, crown1Y0 + crown1H * 0.5, fv, 0.013, crown1H * 0.5 + lanH * 0.85, terra, 4, 0.009);
    f.cyl(met, fu, lanY0 + lanH * 0.85, fv, 0.011, 0.065, gold, 4, 0);
  }
  // Steep gilded-brass & terracotta filigree spire peak + beacon
  const peakY0 = lanY0 + lanH + 0.002;
  const peakH = Math.max(0.15, 0.20 * heightScale);
  emitPyramid(f, met, lanRingTop, peakY0, 0, peakY0 + peakH, 0, gold);
  emitSpireBeacon(f, 0, 0, peakY0 + peakH + 0.002, 0.013, 0.024, on, WARM_LIT);
}
