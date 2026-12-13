/**
 * Bespoke Brick Art Deco architectural collection (20 handcrafted procedural 3D buildings across D1, D2, D3):
 *
 *  - Low Density (D1, 4 builders):
 *      1. buildDecoSunburstCottage    — Terracotta Art Deco Corner Bungalow
 *      2. buildDecoStreamlineCafe     — Chrome & Glass-Block Streamline Café
 *      3. buildDecoBrickTownhouse     — Stepped-Parapet Brownstone Rowhouse
 *      4. buildDecoMarqueeShop        — Jazz-Age Copper-Marquee Corner Shop
 *
 *  - Medium Density (D2, 6 builders):
 *      5. buildDecoChevronCourt       — Chevron-Frieze Brick Courtyard Block
 *      6. buildDecoStreamlineApt      — Rounded-Corner Streamline Moderne Apartment
 *      7. buildDecoTerracottaExchange — Gilded Terracotta Commercial Exchange
 *      8. buildDecoCopperMansardLoft  — Brick & Verdigris-Copper Loft Hall
 *      9. buildDecoSunburstHotel      — Sandstone & Brass Art Deco Boutique Hotel
 *     10. buildDecoPylonGallery       — Fluted-Pylon Limestone Arcade Block
 *
 *  - High Density / Bespoke Art Deco Skyscrapers (D3, 10 builders):
 *     11. buildDecoGildedZiggurat     — Gilded-Crown Sandstone Ziggurat Tower
 *     12. buildDecoRadiatorSpire      — Obsidian-Brick & Gold Crown Tower
 *     13. buildDecoSunburstBeacon     — Sunburst Copper-Fin Setback Skyscraper
 *     14. buildDecoTwinPylonTower     — Twin-Pylon Limestone Art Deco Spire
 *     15. buildDecoEmeraldSpire       — Terracotta & Verdigris-Copper Cathedral Tower
 *     16. buildDecoStreamlineSlab     — Curved-Prow Streamline Moderne Tower
 *     17. buildDecoOctagonCrown       — Stepped Octagonal Limestone & Brass Tower
 *     18. buildDecoRedBrickCitadel    — Crimson-Brick Buttressed Deco Skyscraper
 *     19. buildDecoAmberLanternTower  — Tiered Amber-Lantern Deco Spire
 *     20. buildDecoGrandDecoExchange  — Monumental Setback Art Deco Pinnacle
 */
import type { GeoBatch, RGB } from '../../geoKit.ts';
import { rgb, shade } from '../../geoKit.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  arcadeFront,
  cornice,
  detail,
  pad,
  plinth,
  uShapeCourtyardBlock,
  windowedBlock,
} from '../kit.ts';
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
import { bladeSign, decoInlay, decoPlaza, decoUrns, panel, parasol, sunburst } from './dressing.ts';

// ------------------------------------------------------------------ PALETTES
const DECO_CREAM = rgb('#efe4cd');
const DECO_SAND = rgb('#dec9a4');
const DECO_LIMESTONE = rgb('#e5dcc8');
const DECO_TERRA = rgb('#c46846');
const DECO_TERRA_SALMON = rgb('#ce8262');
const DECO_BROWNSTONE = rgb('#7e4c3a');
const DECO_CRIMSON = rgb('#a8483f');
const DECO_RUSSET = rgb('#a4513c');
const DECO_BUFF = rgb('#d7be92');
const DECO_OBSIDIAN = rgb('#505763'); // lifted luminance so lit & shaded faces read crisply in daylight
const DECO_BRONZE = rgb('#5b483a');
const DECO_GOLD = rgb('#d9b148');
const DECO_BRASS = rgb('#c89f44');
const DECO_CHAMPAGNE_BRASS = rgb('#c5a558');
const DECO_COPPER = rgb('#589481');
const DECO_CHROME = rgb('#d6dde3');
const DECO_GLASS = rgb('#4a6074');
const DECO_AQUA_GLASS = rgb('#5d8e9a');
const DECO_DARK_ROOF = rgb('#8d8378');

// ------------------------------------------------------------------ SHARED HELPERS
function safePad(f: Frame, hu: number, hv: number, col: RGB, h = 0.01): void {
  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, col, 0, h);
}

/** Outward-facing pyramid fan from a decreasing-theta Pt2 ring to an apex (zero degenerate tris). */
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

/** Chamfered octagonal ring ordered by decreasing theta -> outward normals and +Y cap. */
function chamferedOctRing(hw: number, hd: number, ch: number, cu = 0, cv = 0): Pt2[] {
  const c = Math.max(0.012, Math.min(ch, hw * 0.55, hd * 0.55));
  return [
    [cu + hw - c, cv + hd],
    [cu + hw, cv + hd - c],
    [cu + hw, cv - hd + c],
    [cu + hw - c, cv - hd],
    [cu - hw + c, cv - hd],
    [cu - hw, cv - hd + c],
    [cu - hw, cv + hd - c],
    [cu - hw + c, cv + hd],
  ];
}

/** Aerodynamic rounded-prow ring (flat rear -v, rounded 5-facet Streamline prow facing +v). */
function prowRing(hw: number, hd: number, cu = 0, cv = 0): Pt2[] {
  const prowStart = hd * 0.25;
  const prowLen = hd * 0.75;
  return [
    [cu + hw * 0.42, cv + prowStart + prowLen * 0.92],
    [cu + hw * 0.86, cv + prowStart + prowLen * 0.55],
    [cu + hw, cv + prowStart],
    [cu + hw, cv - hd],
    [cu - hw, cv - hd],
    [cu - hw, cv + prowStart],
    [cu - hw * 0.86, cv + prowStart + prowLen * 0.55],
    [cu - hw * 0.42, cv + prowStart + prowLen * 0.92],
  ];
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

/** Symmetric 3-step Art Deco geometric front parapet crown standing cleanly above `yRoof`. */
function emitSteppedParapetCrown(
  f: Frame,
  u0: number,
  u1: number,
  vEdge: number,
  yRoof: number,
  maxH: number,
  wallCol: RGB,
  trimCol: RGB,
  accentCol: RGB
): void {
  const s = f.b.s;
  const met = f.b.m;
  const bw = u1 - u0;
  const cu = (u0 + u1) * 0.5;
  const th = 0.026;
  const steps: [number, number][] = [
    [0.72, maxH * 0.36],
    [0.46, maxH * 0.34],
    [0.24, maxH * 0.30],
  ];
  let cy = yRoof + 0.004;
  for (let i = 0; i < steps.length; i++) {
    const [wf, sh] = steps[i];
    const hw = bw * 0.5 * wf;
    f.rbox(s, cu - hw, vEdge - th, cu + hw, vEdge, cy, sh, i === 1 ? trimCol : wallCol, { top: trimCol });
    if (i === 2) {
      detail(f, () => {
        f.rbox(met, cu - hw * 0.65, vEdge, cu + hw * 0.65, vEdge + 0.006, cy + 0.004, sh * 0.72, accentCol);
      });
    }
    cy += sh + 0.002;
  }
}

// ================================================================== LOW DENSITY (D1)

/**
 * 1. Terracotta Art Deco Corner Bungalow:
 * Warm cream stucco & terracotta geometric bungalow with brass-framed corner entry,
 * stepped terracotta parapet & iconic radiating gold-and-terracotta sunburst pediment!
 */
export function buildDecoSunburstCottage(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const cream = wc(DECO_CREAM);
  const terra = wc(DECO_TERRA);
  const gold = wc(DECO_GOLD);
  const glass = wc(DECO_GLASS);
  const roofDark = wc(DECO_DARK_ROOF);

  safePad(f, hu, hv, wc(P.limestone[1]), 0.012);

  const bu0 = u0 + 0.026;
  const bu1 = u1 - 0.026;
  const bv0 = v0 + 0.026;
  const bv1 = v1 - 0.044;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  const fh = FLOOR_H * 1.04;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    2,
    {
      wall: cream,
      trim: terra,
      roof: roofDark,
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

  // Terracotta geometric corner pilasters (near-only fine detail) & brass-trimmed Art Deco doorway
  const pilH = yTop - 0.020;
  detail(f, () => {
    for (const su of [bu0 + 0.014, bu1 - 0.014]) {
      f.box(s, su, 0.016, bv1 + 0.004, 0.024, pilH, 0.014, terra);
    }
  });
  const entW = Math.min(0.12, bw * 0.28);
  f.rbox(s, -entW * 0.62, bv1 + 0.002, entW * 0.62, bv1 + 0.018, 0.014, fh * 0.88, terra, { top: gold });
  f.rbox(
    f.b.g,
    -entW * 0.42,
    bv1 + 0.016,
    entW * 0.42,
    bv1 + 0.022,
    0.022,
    fh * 0.68,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    { e: on ? 0.56 : 0 }
  );
  if (on) {
    f.box(f.b.e, 0, fh * 0.88 + 0.020, bv1 + 0.022, 0.018, 0.012, 0.012, WARM_LIT, { e: 1.25 });
  }

  // Stepped terracotta parapet + radiating Art Deco gold sunburst pediment above street wall!
  const memY = emitRoofDeck(f, bu0, bv0, bu1, bv1, yTop + 0.002, 0.024, 0.024, terra, roofDark);
  emitSteppedParapetCrown(f, bu0 + 0.02, bu1 - 0.02, bv1 - 0.002, yTop + 0.028, 0.095, terra, cream, gold);
  // Radiating sunburst brass rays fanning above the stepped pediment (near-only fine detail)
  detail(f, () => {
    const sunY = yTop + 0.048;
    const sunV = bv1 + 0.004;
    for (const ang of [-0.62, -0.30, 0, 0.30, 0.62]) {
      const rayL = 0.055;
      emitStrut(f, met, [0, sunY, sunV], [Math.sin(ang) * rayL, sunY + Math.cos(ang) * rayL, sunV], 0.0045, gold);
    }
  });
  // Low glazed roof clerestory skylight capped by an opaque terracotta roof slab (+0.002)
  const skV = (bv0 + bv1) * 0.5;
  const skW = bw * 0.26;
  const skD = bd * 0.22;
  f.box(f.b.g, 0, memY + 0.004, skV, skW, 0.018, skD, dayGlassTint(glass, WARM_LIT, on, 0.14), {
    e: on ? 0.32 : 0,
  });
  f.box(s, 0, memY + 0.024, skV, skW + 0.016, 0.008, skD + 0.016, terra, { top: shade(terra, 1.06) });
  decoInlay(f, bu0, bv0, bu1, bv1, memY + 0.002, gold, terra);
  sunburst(f, { side: 0 as const, plane: bv1, half: (bu1 - bu0) / 2 }, 0, FLOOR_H * 0.95, 0.075, gold);
  decoUrns(f, hu, hv, cream);
}

/**
 * 2. Chrome & Glass-Block Streamline Café:
 * Sleek rounded-corner Streamline Moderne corner café with brushed-chrome horizontal speed-bands,
 * cantilevered chrome canopy, aqua glass-block clerestory & crisp glowing Streamline café sign!
 */
export function buildDecoStreamlineCafe(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const cream = wc(DECO_CREAM);
  const chrome = wc(DECO_CHROME);
  const aqua = wc(DECO_AQUA_GLASS);
  const tealTrim = wc(rgb('#2f787d'));
  const neonCol = wc(rgb('#ff9e58'));

  safePad(f, hu, hv, wc(P.concrete[2]), 0.012);

  const hw = (u1 - u0) * 0.44;
  const hd = (v1 - v0) * 0.42;
  const ch = Math.min(0.11, Math.min(hw, hd) * 0.34);

  // Lower streamlined cafe hull (octagonal chamfered corners)
  const baseH = FLOOR_H * 1.12;
  const rBase = chamferedOctRing(hw, hd, ch);
  emitLoft(f, s, rBase, rBase, 0.014, 0.014 + baseH, cream, cream, 0, false);

  // Horizontal aqua glass-block clerestory ribbon wrapping cleanly around the café!
  const glY0 = 0.014 + baseH * 0.24;
  const glY1 = 0.014 + baseH * 0.78;
  const rGlass = chamferedOctRing(hw + 0.004, hd + 0.004, ch + 0.002);
  emitLoft(f, f.b.g, rGlass, rGlass, glY0, glY1, dayGlassTint(aqua, WARM_LIT, on, 0.14), chrome, on ? 0.158 : 0, false);

  // Cantilevered wrap-around brushed-chrome Streamline canopy
  const canY0 = 0.014 + baseH + 0.002;
  const rCan = chamferedOctRing(hw + 0.036, hd + 0.036, ch + 0.016);
  emitLoft(f, met, rCan, rCan, canY0, canY0 + 0.022, wc(rgb('#e8735a')), chrome, 0, true);

  // Upper recessed Streamline stucco clerestory story with 3 crisp chrome horizontal speed-stripes
  const upY0 = canY0 + 0.026;
  const upH = FLOOR_H * 1.15;
  const upHW = hw * 0.82;
  const upHD = hd * 0.82;
  const yUpTop = emitCurtainRingStack(
    f,
    () => chamferedOctRing(upHW, upHD, ch * 0.82),
    upY0,
    upH,
    2,
    cream,
    boarded ? rgb('#27313b') : aqua,
    WARM_LIT,
    on,
    seed,
    wc(rgb('#3f9a9e')),
    true
  );

  // Horizontal chrome speed-band trim ring (near-only fine detail) + curved Streamline vertical fin & glowing café sign!
  detail(f, () => {
    const rBand = chamferedOctRing(upHW + 0.010, upHD + 0.010, ch * 0.84);
    emitLoft(f, met, rBand, rBand, yUpTop - 0.018, yUpTop + 0.004, chrome, chrome, 0, false);
  });
  // Signature vertical Streamline rooftop fin & tiny glowing café neon strip
  const finH = 0.078;
  f.box(met, 0, yUpTop + 0.004, upHD - 0.018, 0.016, finH, 0.055, tealTrim, { top: chrome });
  if (on) {
    f.box(f.b.e, 0, yUpTop + 0.016, upHD + 0.014, 0.022, 0.048, 0.008, neonCol, { e: 1.30 });
  }
  for (const du of [-hw * 0.55, hw * 0.55]) {
    parasol(f, du, 0.012, Math.min(hv - 0.075, hd + 0.075), rgb(du < 0 ? '#3fa6a8' : '#f2b63c'), 0.05);
  }
}

/**
 * 3. Stepped-Parapet Brownstone Rowhouse:
 * Rich brownstone & sandstone Art Deco townhouse with geometric pilasters,
 * gilded brass entry surround & symmetrical stepped brownstone parapet!
 */
export function buildDecoBrickTownhouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const brown = wc(DECO_BROWNSTONE);
  const sand = wc(DECO_SAND);
  const gold = wc(DECO_GOLD);
  const glass = wc(DECO_GLASS);
  const roofDark = wc(DECO_DARK_ROOF);

  safePad(f, hu, hv, wc(P.paving), 0.012);

  const bu0 = u0 + 0.024;
  const bu1 = u1 - 0.024;
  const bv0 = v0 + 0.022;
  const bv1 = v1 - 0.046;
  const bw = bu1 - bu0;

  const fh = FLOOR_H * 0.84;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    3,
    {
      wall: brown,
      trim: sand,
      roof: roofDark,
      floorH: fh,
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

  // Sandstone vertical Art Deco geometric pilasters rising full facade height (near-only fine detail)
  detail(f, () => {
    const pilH = yTop - 0.022;
    for (const frac of [-0.46, -0.16, 0.16, 0.46]) {
      f.box(s, frac * bw, 0.018, bv1 + 0.004, 0.016, pilH, 0.012, sand);
    }
  });

  // Gilded brass & sandstone geometric Deco entry surround + entry steps + warm lantern
  const entW = Math.min(0.13, bw * 0.30);
  f.rbox(s, -entW * 0.68, bv1 + 0.004, entW * 0.68, bv1 + 0.036, 0.012, 0.022, sand);
  f.rbox(met, -entW * 0.58, bv1 + 0.004, entW * 0.58, bv1 + 0.018, 0.034, fh * 0.86, gold);
  f.rbox(
    f.b.g,
    -entW * 0.38,
    bv1 + 0.016,
    entW * 0.38,
    bv1 + 0.022,
    0.036,
    fh * 0.68,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    { e: on ? 0.58 : 0 }
  );
  if (on) {
    f.box(f.b.e, 0, fh * 0.88 + 0.038, bv1 + 0.022, 0.020, 0.012, 0.012, WARM_LIT, { e: 1.25 });
  }

  // Articulated roof + symmetric 3-step Art Deco brownstone & sandstone parapet
  const memY = emitRoofDeck(f, bu0, bv0, bu1, bv1, yTop + 0.002, 0.020, 0.022, sand, roofDark);
  emitSteppedParapetCrown(f, bu0 + 0.014, bu1 - 0.014, bv1 - 0.002, yTop + 0.024, 0.068, brown, sand, gold);
  f.box(s, bu1 - Math.min(0.10, bw * 0.24), memY + 0.004, bv0 + 0.09, 0.065, 0.038, 0.065, shade(brown, 0.90), { top: roofDark });
  decoInlay(f, bu0, bv0, bu1, bv1, memY + 0.002, sand, brown);
  sunburst(f, { side: 0 as const, plane: bv1, half: (bu1 - bu0) / 2 }, 0, FLOOR_H * 0.95, 0.07, gold);
  decoUrns(f, hu, hv, sand);
}

/**
 * 4. Jazz-Age Copper-Marquee Corner Shop:
 * Dark terracotta base, fluted sandstone upper piers, and a dramatic angled
 * copper-and-brass trapezoidal jazz-age theater/shop marquee with subtle illuminated chaser strip!
 */
export function buildDecoMarqueeShop(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const terra = wc(shade(DECO_TERRA, 0.82));
  const sand = wc(DECO_SAND);
  const copper = wc(DECO_COPPER);
  const brass = wc(DECO_BRASS);
  const glass = wc(DECO_GLASS);
  const roofDark = wc(DECO_DARK_ROOF);

  safePad(f, hu, hv, wc(P.concrete[0]), 0.012);

  const bu0 = u0 + 0.020;
  const bu1 = u1 - 0.020;
  const bv0 = v0 + 0.020;
  const bv1 = v1 - 0.056;
  const bw = bu1 - bu0;

  // Ground-floor dark terracotta storefront base + upper fluted sandstone story
  const baseH = FLOOR_H * 1.04;
  plinth(f, bu0, bv0, bu1, bv1, 0.012, baseH, terra, 0.004);
  // Warm shopfront display windows in f.b.g (calibrated shop band)
  f.rbox(
    f.b.g,
    bu0 + 0.03,
    bv1 + 0.004,
    bu1 - 0.03,
    bv1 + 0.010,
    0.022,
    baseH * 0.68,
    dayGlassTint(glass, AMBER_LIT, on, 0.14),
    { e: on ? 0.160 : 0 }
  );

  // Upper 2 fluted sandstone Art Deco floors
  const yUp0 = 0.012 + baseH + 0.004;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    yUp0,
    2,
    {
      wall: sand,
      trim: brass,
      roof: roofDark,
      floorH: FLOOR_H * 0.84,
      piers: true,
      office: true,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      cornice: false,
      entrance: false,
      clutter: false,
    },
    seed
  );

  // Fluted sandstone vertical Deco piers proud of upper facade (near-only fine detail)
  detail(f, () => {
    const pilH = yTop - yUp0 - 0.008;
    for (const frac of [-0.45, -0.18, 0.18, 0.45]) {
      f.box(s, frac * bw, yUp0 + 0.004, bv1 + 0.005, 0.018, pilH, 0.014, shade(sand, 1.06));
    }
  });

  // ICONIC ANGLED JAZZ-AGE COPPER & BRASS TRAPEZOIDAL MARQUEE projecting over street!
  const marY0 = 0.012 + baseH - 0.022;
  const marH = 0.036;
  const marD = Math.min(0.056, hv - 0.024 - bv1);
  if (marD > 0.024) {
    const hwBack = Math.min(bw * 0.44, 0.34);
    const hwFront = hwBack * 0.70;
    const trapRing: Pt2[] = [
      [hwFront, bv1 + marD],
      [hwBack, bv1 + 0.004],
      [-hwBack, bv1 + 0.004],
      [-hwFront, bv1 + marD],
    ];
    emitLoft(f, met, trapRing, trapRing, marY0, marY0 + marH, copper, shade(copper, 1.08), 0, true);
    // Brass crown molding (near-only fine trim) + small glowing marquee chaser light bar on the front bevel
    detail(f, () => {
      f.rbox(met, -hwFront, bv1 + marD - 0.004, hwFront, bv1 + marD + 0.004, marY0 + marH - 0.006, 0.008, brass);
    });
    if (on) {
      f.rbox(f.b.e, -hwFront * 0.82, bv1 + marD + 0.002, hwFront * 0.82, bv1 + marD + 0.007, marY0 + 0.008, 0.014, WARM_LIT, {
        e: 1.28,
      });
    }
  }

  // Articulated copper-trimmed parapet & stepped Deco attic finial
  const memY = emitRoofDeck(f, bu0, bv0, bu1, bv1, yTop + 0.002, 0.022, 0.022, copper, roofDark);
  emitSteppedParapetCrown(f, bu0 + 0.04, bu1 - 0.04, bv1 - 0.002, yTop + 0.026, 0.068, sand, copper, brass);
  f.box(s, 0, memY + 0.004, (bv0 + bv1) * 0.5, bw * 0.28, 0.026, (bv1 - bv0) * 0.24, shade(terra, 0.90), { top: roofDark });
  decoInlay(f, bu0, bv0, bu1, bv1, memY + 0.002, copper, sand);
  bladeSign(f, { side: 0 as const, plane: bv1, half: (bu1 - bu0) / 2 }, (bu1 - bu0) * 0.4, FLOOR_H * 1.9, 0.11, rgb('#e2574c'), on, 0.045);
  decoUrns(f, hu, hv, sand);
}

// ================================================================== MEDIUM DENSITY (D2)

/**
 * 5. Chevron-Frieze Brick Courtyard Block:
 * U-shaped warm russet-brick Art Deco courtyard apartment block with landscaped entry court,
 * bronze lobby canopy & sculpted geometric sandstone chevron frieze band!
 */
export function buildDecoChevronCourt(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const brick = wc(DECO_RUSSET);
  const sand = wc(DECO_SAND);
  const bronze = wc(DECO_BRONZE);
  const gold = wc(DECO_GOLD);
  const glass = wc(DECO_GLASS);
  const roofDark = wc(DECO_DARK_ROOF);

  safePad(f, hu, hv, wc(P.paving), 0.012);

  const bu0 = u0 + 0.018;
  const bu1 = u1 - 0.018;
  const bv0 = v0 + 0.018;
  const bv1 = v1 - 0.018;

  // U-shaped 5-story brick Art Deco courtyard block
  const res = uShapeCourtyardBlock(f, bu0, bv0, bu1, bv1, 0.012, 5, {
    wall: brick,
    trim: sand,
    roof: roofDark,
    piers: true,
    lit: boarded ? 0 : lit,
    boarded,
    parapet: false,
    clutter: false,
    courtyardCol: wc(P.limestone[2]),
    seed,
  });

  // Courtyard bronze lobby canopy & warm lobby glazing at the inner rear court wall
  const [cu0, cv0, cu1, cv1] = res.courtRect;
  const cw = cu1 - cu0;
  const cd = cv1 - cv0;
  if (cw > 0.10 && cd > 0.08) {
    const entW = Math.min(cw * 0.72, 0.22);
    const cMidU = (cu0 + cu1) * 0.5;
    f.rbox(
      f.b.g,
      cMidU - entW * 0.45,
      cv0 + 0.002,
      cMidU + entW * 0.45,
      cv0 + 0.008,
      0.022,
      FLOOR_H * 0.76,
      dayGlassTint(glass, WARM_LIT, on, 0.14),
      { e: on ? 0.56 : 0 }
    );
    f.rbox(met, cMidU - entW * 0.54, cv0 + 0.002, cMidU + entW * 0.54, Math.min(cv1 - 0.01, cv0 + 0.044), 0.012 + FLOOR_H * 0.84, 0.016, bronze, {
      top: gold,
    });
    // Framed green courtyard planter beds
    if (cd > 0.14) {
      f.rbox(s, cu0 + 0.016, cv1 - 0.056, cu1 - 0.016, cv1 - 0.016, 0.020, 0.014, sand);
      f.rbox(s, cu0 + 0.024, cv1 - 0.048, cu1 - 0.024, cv1 - 0.024, 0.034, 0.008, wc(P.hedge));
    }
  }

  // Sculpted sandstone & brass chevron frieze band + stepped parapet crowning the rear pavilion
  const backV1 = bv0 + (bv1 - bv0) * 0.48;
  const memY = emitRoofDeck(f, bu0, bv0, bu1, backV1, res.topY + 0.002, 0.024, 0.022, sand, roofDark);
  // Repeating geometric chevron-tooth sandstone & gold blocks along front of rear pavilion parapet (near-only fine detail)
  const bw = bu1 - bu0;
  detail(f, () => {
    const nChev = Math.max(4, Math.min(9, Math.round(bw / 0.12)));
    for (let i = 0; i < nChev; i++) {
      const ku = bu0 + 0.03 + (i / Math.max(1, nChev - 1)) * (bw - 0.06);
      f.box(s, ku, res.topY + 0.028, backV1 - 0.010, 0.024, 0.026, 0.020, i % 2 === 0 ? sand : shade(sand, 0.90));
      if (i % 2 === 0) {
        f.box(met, ku, res.topY + 0.054, backV1 - 0.010, 0.014, 0.014, 0.014, gold);
      }
    }
  });
  // Recessed penthouse mechanical room on rear pavilion roof
  f.box(s, 0, memY + 0.004, (bv0 + backV1) * 0.5, bw * 0.34, 0.048, (backV1 - bv0) * 0.40, brick, { top: roofDark });
  decoUrns(f, hu, hv, sand);
}

/**
 * 6. Rounded-Corner Streamline Moderne Apartment:
 * Stacked cream-stucco Streamline Moderne apartment block with chamfered rounded corners,
 * continuous horizontal chrome speed-bands & glazed rooftop solarium!
 */
export function buildDecoStreamlineApt(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const cream = wc(DECO_CREAM);
  const chrome = wc(DECO_CHROME);
  const glass = wc(DECO_AQUA_GLASS);
  const roofDark = wc(DECO_DARK_ROOF);

  safePad(f, hu, hv, wc(P.concrete[2]), 0.012);

  const hw = (u1 - u0) * 0.46;
  const hd = (v1 - v0) * 0.45;
  const ch = Math.min(0.13, Math.min(hw, hd) * 0.34);

  // 5-story rounded-corner Streamline apartment block via watertight chamfered-oct stack
  const bodyH = FLOOR_H * 5.0;
  const yTop = emitCurtainRingStack(
    f,
    () => chamferedOctRing(hw, hd, ch),
    0.014,
    bodyH,
    5,
    cream,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    chrome,
    false
  );

  // Bold projecting horizontal Streamline speed-bands wrapping continuously around the rounded corners (near-only fine detail)
  detail(f, () => {
    for (let k = 1; k <= 4; k++) {
      const by = 0.014 + (k / 5) * bodyH - 0.008;
      const rBand = chamferedOctRing(hw + 0.016, hd + 0.016, ch + 0.006);
      emitLoft(f, met, rBand, rBand, by, by + 0.014, k % 2 === 0 ? chrome : wc(rgb('#e58a6c')), chrome, 0, true);
    }
  });

  // Nautical rooftop chrome parapet rail + glazed Streamline solarium penthouse!
  const parY = yTop + 0.004;
  const rPar = chamferedOctRing(hw * 0.96, hd * 0.96, ch * 0.96);
  emitLoft(f, s, rPar, rPar, parY, parY + 0.022, cream, wc(rgb('#7fb0ad')), 0, true);
  const solHW = hw * 0.56;
  const solHD = hd * 0.52;
  const solY0 = parY + 0.025;
  const solH = 0.095;
  const rSol = chamferedOctRing(solHW, solHD, ch * 0.65);
  emitLoft(
    f,
    f.b.g,
    rSol,
    rSol,
    solY0,
    solY0 + solH,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    roofDark,
    on ? 0.40 : 0,
    false
  );
  // Crisp overhanging brushed-chrome solarium roof slab
  const rSolRoof = chamferedOctRing(solHW + 0.022, solHD + 0.022, ch * 0.72);
  emitLoft(f, met, rSolRoof, rSolRoof, solY0 + solH + 0.002, solY0 + solH + 0.018, chrome, wc(rgb('#e58a6c')), 0, true);
  decoUrns(f, hu, hv, cream);
}

/**
 * 7. Gilded Terracotta Commercial Exchange:
 * Monumental terracotta & sandstone commercial exchange with a double-height gilded-bronze
 * grand portal, fluted sandstone vertical piers & stepped terracotta attic!
 */
export function buildDecoTerracottaExchange(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const terra = wc(DECO_TERRA);
  const sand = wc(DECO_LIMESTONE);
  const bronze = wc(DECO_BRONZE);
  const gold = wc(DECO_GOLD);
  const glass = wc(DECO_GLASS);
  const roofDark = wc(DECO_DARK_ROOF);

  safePad(f, hu, hv, wc(P.paving), 0.012);

  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.024;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // 5-story monumental terracotta & sandstone exchange block
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    5,
    {
      wall: terra,
      trim: sand,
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

  // Monumental fluted sandstone vertical piers rising proudly along front & sides (near-only fine detail)
  detail(f, () => {
    const pilH = yTop - 0.020;
    const nPil = Math.max(4, Math.min(7, Math.round(bw / 0.14)));
    for (let i = 0; i <= nPil; i++) {
      const pu = bu0 + 0.018 + (i / nPil) * (bw - 0.036);
      f.box(s, pu, 0.016, bv1 + 0.005, 0.020, pilH, 0.014, sand);
    }
  });

  // ICONIC DOUBLE-HEIGHT GILDED-BRONZE GRAND PORTAL centered on street facade!
  const portW = Math.min(bw * 0.36, 0.28);
  const portH = FLOOR_H * 1.95;
  f.rbox(met, -portW * 0.56, bv1 + 0.004, portW * 0.56, bv1 + 0.022, 0.014, portH, bronze, { top: gold });
  // Gilded stepped brass portal frame + tall warm exchange lobby transom
  f.rbox(met, -portW * 0.46, bv1 + 0.018, portW * 0.46, bv1 + 0.026, 0.020, portH - 0.018, gold);
  f.rbox(
    f.b.g,
    -portW * 0.36,
    bv1 + 0.024,
    portW * 0.36,
    bv1 + 0.030,
    0.024,
    portH - 0.036,
    dayGlassTint(glass, AMBER_LIT, on, 0.14),
    { e: on ? 0.162 : 0 }
  );

  // Stepped terracotta & gilded-brass attic crown + recessed roof deck
  const cornTop = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.002, sand, 0.020, 0.024);
  const memY = emitRoofDeck(f, bu0, bv0, bu1, bv1, cornTop, 0.024, 0.024, terra, roofDark);
  // Stepped attic block with gilded medallion crown
  const attW = bw * 0.68;
  const attD = bd * 0.60;
  f.box(s, 0, memY + 0.004, (bv0 + bv1) * 0.5, attW, 0.088, attD, terra, { top: shade(terra, 0.88) });
  detail(f, () => {
    f.box(met, 0, memY + 0.028, (bv0 + bv1) * 0.5 + attD * 0.5 + 0.005, attW * 0.26, 0.044, 0.008, gold);
  });
  f.box(s, 0, memY + 0.094, (bv0 + bv1) * 0.5, attW * 0.55, 0.032, attD * 0.55, sand, { top: roofDark });
  sunburst(f, { side: 0 as const, plane: bv1, half: (bu1 - bu0) / 2 }, 0, cornTop - 0.075, 0.07, gold, 0.016);
  decoUrns(f, hu, hv, sand);
}

/**
 * 8. Brick & Verdigris-Copper Loft Hall:
 * Rich red-brick Art Deco commercial loft topped by a stepped patinated verdigris-copper
 * Deco mansard crown, four sharp corner Deco finials & glazed skylight monitor!
 */
export function buildDecoCopperMansardLoft(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const brick = wc(DECO_CRIMSON);
  const stone = wc(DECO_LIMESTONE);
  const copper = wc(DECO_COPPER);
  const gold = wc(DECO_GOLD);
  const glass = wc(DECO_GLASS);
  const roofDark = wc(DECO_DARK_ROOF);

  safePad(f, hu, hv, wc(P.concrete[1]), 0.012);

  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.016;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // 5-story red-brick Art Deco commercial loft hall
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    5,
    {
      wall: brick,
      trim: stone,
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

  // Ground-floor bronze-framed Deco shop/lobby bay
  const lobW = Math.min(bw * 0.42, 0.34);
  f.rbox(
    f.b.g,
    -lobW * 0.5,
    bv1 + 0.002,
    lobW * 0.5,
    bv1 + 0.008,
    0.022,
    FLOOR_H * 0.74,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    { e: on ? 0.160 : 0 }
  );

  // Limestone belt cornice + stepped verdigris-copper Deco mansard crown!
  const cornTop = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.002, stone, 0.018, 0.022);
  const manY0 = cornTop + 0.003;
  const manH = 0.125;
  const rBot = rectRing(bu0 + 0.004, bv0 + 0.004, bu1 - 0.004, bv1 - 0.004);
  const rTop = rectRing(bu0 + bw * 0.12, bv0 + bd * 0.12, bu1 - bw * 0.12, bv1 - bd * 0.12);
  emitLoft(f, met, rBot, rTop, manY0, manY0 + manH, copper, shade(copper, 0.88), 0, true);

  // Four sharp corner Deco copper-and-gold finials anchoring the mansard corners!
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      const fu = su < 0 ? bu0 + 0.024 : bu1 - 0.024;
      const fv = sv < 0 ? bv0 + 0.024 : bv1 - 0.024;
      f.box(s, fu, manY0, fv, 0.032, manH * 0.72, 0.032, stone);
      f.cyl(met, fu, manY0 + manH * 0.72, fv, 0.016, 0.075, gold, 4, 0);
    }
  }

  // Raised glazed skylight monitor on top of the copper mansard deck capped by opaque copper roof slab (+0.002)
  const skyY = manY0 + manH + 0.004;
  f.box(met, 0, skyY, 0, bw * 0.44, 0.022, bd * 0.36, shade(copper, 0.85));
  f.box(f.b.g, 0, skyY + 0.024, 0, bw * 0.36, 0.020, bd * 0.28, dayGlassTint(glass, COOL_LIT, on, 0.14), {
    e: on ? 0.148 : 0,
  });
  f.box(met, 0, skyY + 0.046, 0, bw * 0.38, 0.008, bd * 0.30, shade(copper, 0.92), { top: copper });
  sunburst(f, { side: 0 as const, plane: bv1, half: (bu1 - bu0) / 2 }, 0, cornTop - 0.075, 0.068, rgb('#e2c058'), 0.016);
  decoUrns(f, hu, hv, stone);
}

/**
 * 9. Sandstone & Brass Art Deco Boutique Hotel:
 * Warm golden-sandstone boutique hotel with symmetrical shoulder setbacks, gleaming gilded-brass
 * spandrel panels & a bright-stone-framed rooftop terrace pergola!
 */
export function buildDecoSunburstHotel(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const met = f.b.m;

  const sand = wc(DECO_SAND);
  const cream = wc(DECO_CREAM);
  const brass = wc(DECO_BRASS);
  const gold = wc(DECO_GOLD);
  const glass = wc(DECO_GLASS);
  const roofDark = wc(DECO_DARK_ROOF);

  safePad(f, hu, hv, wc(P.paving), 0.012);

  const bu0 = u0 + 0.016;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.016;
  const bv1 = v1 - 0.024;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // 4-story broad sandstone boutique hotel base
  const yBase = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    4,
    {
      wall: sand,
      trim: cream,
      roof: roofDark,
      floorH: FLOOR_H * 0.92,
      office: false,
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

  // Gleaming gilded-brass spandrel accent panels & grand hotel brass entrance canopy
  const entW = Math.min(bw * 0.32, 0.24);
  f.rbox(met, -entW * 0.56, bv1 + 0.004, entW * 0.56, Math.min(hv - 0.020, bv1 + 0.044), 0.012 + FLOOR_H * 0.88, 0.018, brass, { top: gold });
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
  // Horizontal brass spandrel bars across floor 2–3 (near-only fine trim)
  detail(f, () => {
    f.rbox(met, bu0 + 0.012, bv1 + 0.002, bu1 - 0.012, bv1 + 0.008, 0.012 + FLOOR_H * 2.02, 0.016, brass);
    f.rbox(met, bu0 + 0.012, bv1 + 0.002, bu1 - 0.012, bv1 + 0.008, 0.012 + FLOOR_H * 3.02, 0.016, brass);
  });

  // Symmetrical 2-story setback penthouse crown with bright cream parapet
  const baseMem = emitRoofDeck(f, bu0, bv0, bu1, bv1, yBase + 0.002, 0.020, 0.020, cream, roofDark);
  const su0 = bu0 + bw * 0.14;
  const su1 = bu1 - bw * 0.14;
  const sv0 = bv0 + bd * 0.10;
  const sv1 = bv1 - bd * 0.16;
  const yTop = windowedBlock(
    f,
    su0,
    sv0,
    su1,
    sv1,
    baseMem + 0.005,
    2,
    {
      wall: cream,
      trim: brass,
      roof: roofDark,
      office: false,
      piers: true,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      cornice: false,
      entrance: false,
      clutter: false,
    },
    seed + 23
  );

  // Rooftop brass-and-timber hotel terrace pergola framed by a bright cream stone parapet!
  const penMem = emitRoofDeck(f, su0, sv0, su1, sv1, yTop + 0.002, 0.022, 0.022, cream, roofDark);
  const pw = (su1 - su0) * 0.62;
  const pd = (sv1 - sv0) * 0.54;
  const pcu = (su0 + su1) * 0.5;
  const pcv = (sv0 + sv1) * 0.5;
  const postH = 0.052;
  detail(f, () => {
    for (const du of [-pw * 0.44, pw * 0.44]) {
      for (const dv of [-pd * 0.44, pd * 0.44]) {
        f.box(met, pcu + du, penMem + 0.004, pcv + dv, 0.012, postH, 0.012, brass);
      }
    }
    // Pergola brass shade beams
    for (let i = 0; i < 4; i++) {
      const bv = pcv - pd * 0.44 + (i / 3) * pd * 0.88;
      f.rbox(met, pcu - pw * 0.48, bv - 0.006, pcu + pw * 0.48, bv + 0.006, penMem + 0.004 + postH, 0.010, gold);
    }
  });
  if (on) {
    f.box(f.b.e, pcu, penMem + postH - 0.004, pcv, 0.016, 0.012, 0.016, WARM_LIT, { e: 1.25 });
  }
  sunburst(f, { side: 0 as const, plane: bv1, half: (bu1 - bu0) / 2 }, 0, 0.03 + FLOOR_H * 0.9, 0.085, gold, 0.048);
  decoUrns(f, hu, hv, cream);
}

/**
 * 10. Fluted-Pylon Limestone Arcade Block:
 * Monumental pale limestone Art Deco gallery & arcade with covered ground colonnade,
 * projecting fluted vertical limestone pylons rising past the parapet & glazed rooftop skylight monitor!
 */
export function buildDecoPylonGallery(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(DECO_LIMESTONE);
  const trim = wc(shade(DECO_LIMESTONE, 1.06));
  const bronze = wc(DECO_BRONZE);
  const glass = wc(DECO_GLASS);
  const roofDark = wc(DECO_DARK_ROOF);

  safePad(f, hu, hv, wc(P.concrete[2]), 0.012);

  const bu0 = u0 + 0.018;
  const bu1 = u1 - 0.018;
  const bv0 = v0 + 0.018;
  const bv1 = v1 - 0.022;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Covered ground-floor Art Deco limestone colonnade arcade + recessed gallery glazing
  const arcD = 0.032;
  const arcH = FLOOR_H * 1.32;
  const nArc = Math.max(3, Math.min(7, Math.round(bw / 0.16)));
  f.rbox(s, bu0, bv0, bu1, bv1 - arcD, 0.012, arcH + 0.026, stone);
  f.rbox(
    f.b.g,
    bu0 + 0.024,
    bv1 - arcD + 0.002,
    bu1 - 0.024,
    bv1 - arcD + 0.008,
    0.026,
    arcH - 0.024,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    { e: on ? 0.162 : 0 }
  );
  const yArcTop = arcadeFront(f, bu0, bu1, bv1 - arcD, 0.012, arcH, arcD, nArc, trim, shade(stone, 0.94));

  // Upper 3.5-story pale limestone gallery block
  const yUp0 = yArcTop + 0.004;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    yUp0,
    4,
    {
      wall: stone,
      trim,
      roof: roofDark,
      floorH: FLOOR_H * 0.94,
      office: true,
      lit: boarded ? 0 : lit,
      boarded,
      parapet: false,
      cornice: false,
      entrance: false,
      clutter: false,
    },
    seed
  );

  // ICONIC PROJECTING FLUTED LIMESTONE PYLONS rising proud of facade & terminating in stepped Deco heads!
  const nPylons = Math.max(4, Math.min(6, Math.round(bw / 0.17)));
  const pyH = yTop - yUp0 + 0.064;
  for (let i = 0; i <= nPylons; i++) {
    const pu = bu0 + 0.020 + (i / nPylons) * (bw - 0.040);
    f.box(s, pu, yUp0 + 0.004, bv1 + 0.007, 0.026, pyH, 0.018, trim, { top: shade(trim, 1.04) });
    // Bronze flute inlay strip on front of each pylon head (near-only fine trim)
    detail(f, () => {
      f.box(met, pu, yTop + 0.008, bv1 + 0.016, 0.010, 0.048, 0.005, bronze);
    });
  }

  // Articulated limestone parapet + raised glazed gallery skylight monitor!
  const memY = emitRoofDeck(f, bu0, bv0, bu1, bv1, yTop + 0.002, 0.024, 0.024, trim, roofDark);
  const skW = bw * 0.54;
  const skD = bd * 0.44;
  f.box(s, 0, memY + 0.004, (bv0 + bv1) * 0.5, skW, 0.028, skD, stone);
  f.prismU(f.b.g, -skW * 0.46, skW * 0.46, (bv0 + bv1) * 0.5 - skD * 0.42, (bv0 + bv1) * 0.5 + skD * 0.42, memY + 0.034, 0.068, dayGlassTint(glass, COOL_LIT, on, 0.14), shade(bronze, 1.08));
  decoInlay(f, bu0, bv0, bu1, bv1, memY + 0.002, rgb('#d9b148'), rgb('#4f8a96'));
  for (const t of [-0.28, 0.28]) {
    const face = { side: 0 as const, plane: bv1, half: (bu1 - bu0) / 2 };
    panel(f, face, t * (bu1 - bu0) - 0.028, t * (bu1 - bu0) + 0.028, yTop - 0.17, yTop - 0.02, rgb('#c23b3b'), 0.0215);
  }
  decoUrns(f, hu, hv, trim);
}

// ================================================================== HIGH DENSITY (D3 — BESPOKE ART DECO SKYSCRAPERS)

/**
 * 11. Gilded-Crown Sandstone Ziggurat Tower:
 * Classic 4-tier stepped pale sandstone ziggurat skyscraper culminating in a
 * glowing 3-tier golden-brass & illuminated-glass stepped Deco pinnacle!
 */
export function buildDecoGildedZiggurat(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const sand = wc(DECO_SAND);
  const cream = wc(DECO_CREAM);
  const gold = wc(DECO_GOLD);
  const brass = wc(DECO_BRASS);
  const champagne = wc(DECO_CHAMPAGNE_BRASS);
  const glass = wc(DECO_GLASS);

  safePad(f, hu, hv, wc(P.concrete[2]), 0.012);
  decoPlaza(lot.f, lot.hu, lot.hv);

  const bw = u1 - u0 - 0.028;
  const bd = v1 - v0 - 0.028;

  // 4 cascading sandstone ziggurat setback tiers
  const tiers: [number, number, number][] = [
    [1.0, 0.34 * heightScale, 4],
    [0.80, 0.42 * heightScale, 5],
    [0.62, 0.40 * heightScale, 5],
    [0.44, 0.30 * heightScale, 4],
  ];
  let cy = 0.014;
  let lastHW = bw * 0.5;
  let lastHD = bd * 0.5;

  for (let t = 0; t < tiers.length; t++) {
    const [sc, rawH, bands] = tiers[t];
    const hw = Math.max(0.11, bw * 0.5 * sc);
    const hd = Math.max(0.11, bd * 0.5 * sc);
    const h = Math.max(0.22, rawH);
    const yEnd = emitCurtainRingStack(
      f,
      () => rectRing(-hw, -hd, hw, hd),
      cy,
      h,
      Math.max(bands, Math.round(bands * heightScale)),
      t % 2 === 0 ? sand : cream,
      boarded ? rgb('#27313b') : glass,
      AMBER_LIT,
      on,
      seed + t * 23,
      champagne,
      true
    );
    // Projecting brass corner Deco ribs on each ziggurat step (near-only fine detail)
    detail(f, () => {
      for (const su of [-1, 1]) {
        for (const sv of [-1, 1]) {
          f.box(met, su * (hw - 0.006), cy + 0.004, sv * (hd - 0.006), 0.015, h - 0.008, 0.015, brass);
        }
      }
    });
    cy = yEnd + 0.004;
    lastHW = hw;
    lastHD = hd;
  }

  // ICONIC 3-TIER GILDED-BRASS & ILLUMINATED GLASS STEPPED ZIGGURAT PINNACLE!
  for (let k = 0; k < 3; k++) {
    const frac = 0.82 - k * 0.22;
    const hw = Math.max(0.044, lastHW * frac);
    const hd = Math.max(0.044, lastHD * frac);
    const th = Math.max(0.068, 0.088 * heightScale);
    const glassH = th - 0.020;
    // Illuminated glass core band in f.b.g + opaque burnished champagne-brass stepped roof cap above (+0.002)
    f.rbox(f.b.g, -hw * 0.90, -hd * 0.90, hw * 0.90, hd * 0.90, cy, glassH, dayGlassTint(glass, AMBER_LIT, on, 0.16), {
      e: on ? 0.42 : 0,
    });
    f.rbox(met, -hw, -hd, hw, hd, cy + glassH + 0.002, 0.020, gold, { top: champagne });
    // Corner gold Deco flutes (near-only fine detail, strictly below glass top to avoid coplanar +Y overlap)
    detail(f, () => {
      for (const su of [-1, 1]) {
        for (const sv of [-1, 1]) {
          f.box(s, su * hw * 0.92, cy, sv * hd * 0.92, 0.014, glassH - 0.002, 0.014, gold);
        }
      }
    });
    cy += glassH + 0.025;
  }
  const spireH = Math.max(0.13, 0.17 * heightScale);
  f.cyl(met, 0, cy, 0, 0.014, spireH, gold, 6, 0);
  emitSpireBeacon(f, 0, 0, cy + spireH - 0.004, 0.013, 0.024, on, WARM_LIT);
}

/**
 * 12. Obsidian-Brick & Gold Crown Tower (American Radiator Building inspired):
 * Lifted charcoal-slate obsidian masonry (`#3b3f47`) with gleaming gilded-gold vertical fins,
 * gold spandrel accents, gold crown battlements & radiant lantern spire!
 */
export function buildDecoRadiatorSpire(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const obsidian = wc(DECO_OBSIDIAN);
  const obsHi = wc(shade(DECO_OBSIDIAN, 1.18));
  const gold = wc(DECO_GOLD);
  const glass = wc(rgb('#4d5866'));

  safePad(f, hu, hv, wc(P.concrete[0]), 0.012);
  decoPlaza(lot.f, lot.hu, lot.hv);

  const bw = u1 - u0 - 0.028;
  const bd = v1 - v0 - 0.028;

  // 1. Broad obsidian-brick Art Deco base with gold ground portal
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-bw * 0.5, -bd * 0.5, bw * 0.5, bd * 0.5),
    0.014,
    Math.max(0.28, 0.36 * heightScale),
    Math.max(3, Math.round(4 * heightScale)),
    obsidian,
    boarded ? rgb('#272b30') : glass,
    AMBER_LIT,
    on,
    seed,
    gold,
    true
  );

  // 2. Soaring obsidian-brick tower shaft with gleaming gold vertical ribs!
  const hw1 = bw * 0.38;
  const hd1 = bd * 0.38;
  const shaftH = Math.max(0.76, 0.96 * heightScale);
  const yShaft = emitCurtainRingStack(
    f,
    () => rectRing(-hw1, -hd1, hw1, hd1),
    yPod + 0.004,
    shaftH,
    Math.max(9, Math.round(10 * heightScale)),
    obsidian,
    boarded ? rgb('#272b30') : glass,
    AMBER_LIT,
    on,
    seed + 19,
    gold,
    true
  );

  // Gleaming gilded-gold vertical fins rising up all 4 faces of the obsidian shaft (near-only fine detail)
  detail(f, () => {
    const finW = Math.max(0.010, hw1 * 0.065);
    for (const frac of [-0.52, 0, 0.52]) {
      f.box(met, frac * hw1 * 1.5, yPod + 0.008, hd1 + 0.004, finW, shaftH - 0.008, 0.012, gold);
      f.box(met, frac * hw1 * 1.5, yPod + 0.008, -hd1 - 0.004, finW, shaftH - 0.008, 0.012, gold);
      f.box(met, hw1 + 0.004, yPod + 0.008, frac * hd1 * 1.5, 0.012, shaftH - 0.008, finW, gold);
      f.box(met, -hw1 - 0.004, yPod + 0.008, frac * hd1 * 1.5, 0.012, shaftH - 0.008, finW, gold);
    }
  });

  // 3. Stepped obsidian & gold battlement shoulder tier
  const hw2 = hw1 * 0.72;
  const hd2 = hd1 * 0.72;
  const yTier2 = emitCurtainRingStack(
    f,
    () => rectRing(-hw2, -hd2, hw2, hd2),
    yShaft + 0.004,
    Math.max(0.24, 0.30 * heightScale),
    3,
    obsHi,
    boarded ? rgb('#272b30') : glass,
    AMBER_LIT,
    on,
    seed + 41,
    gold,
    true
  );

  // Corner gilded crown obelisks around the shoulder setback
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      const pu = su * hw1 * 0.88;
      const pv = sv * hd1 * 0.88;
      f.box(s, pu, yShaft + 0.004, pv, 0.026, 0.085, 0.026, obsHi);
      f.cyl(met, pu, yShaft + 0.090, pv, 0.015, 0.085, gold, 4, 0);
    }
  }

  // 4. Radiant gilded-gold ribbed crown lantern + opaque cornice cap + gold pyramid spire & beacon!
  const lanY0 = yTier2 + 0.004;
  const lanH = Math.max(0.16, 0.20 * heightScale);
  const lhw = hw2 * 0.68;
  const lhd = hd2 * 0.68;
  f.rbox(f.b.g, -lhw, -lhd, lhw, lhd, lanY0, lanH, dayGlassTint(glass, AMBER_LIT, on, 0.16), { e: on ? 0.44 : 0 });
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      f.box(met, su * lhw, lanY0, sv * lhd, 0.018, lanH - 0.002, 0.018, gold);
    }
  }
  // Opaque gilded crown roof slab cleanly above lantern (+0.002)
  const capSlabY = lanY0 + lanH + 0.002;
  f.rbox(met, -lhw * 1.06, -lhd * 1.06, lhw * 1.06, lhd * 1.06, capSlabY, 0.014, gold, { top: shade(gold, 1.08) });
  const pyrY0 = capSlabY + 0.016;
  const pyrH = Math.max(0.16, 0.22 * heightScale);
  emitPyramid(f, met, rectRing(-lhw * 1.02, -lhd * 1.02, lhw * 1.02, lhd * 1.02), pyrY0, 0, pyrY0 + pyrH, 0, gold);
  emitSpireBeacon(f, 0, 0, pyrY0 + pyrH + 0.002, 0.013, 0.024, on, WARM_LIT);
}

/**
 * 13. Sunburst Copper-Fin Setback Skyscraper:
 * Warm buff-ochre brick Art Deco setback tower crowned by a radiating sunburst fan of
 * patinated copper & bronze vertical crown fins around an illuminated observatory drum!
 */
export function buildDecoSunburstBeacon(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const buff = wc(DECO_BUFF);
  const sand = wc(DECO_CREAM);
  const copper = wc(DECO_COPPER);
  const bronze = wc(DECO_BRONZE);
  const gold = wc(DECO_GOLD);
  const glass = wc(DECO_GLASS);

  safePad(f, hu, hv, wc(P.paving), 0.012);
  decoPlaza(lot.f, lot.hu, lot.hv);

  const bw = u1 - u0 - 0.028;
  const bd = v1 - v0 - 0.028;

  // 3 stepped warm buff-brick Art Deco tiers
  const y1 = emitCurtainRingStack(
    f,
    () => rectRing(-bw * 0.5, -bd * 0.5, bw * 0.5, bd * 0.5),
    0.014,
    Math.max(0.32, 0.40 * heightScale),
    Math.max(4, Math.round(4.5 * heightScale)),
    buff,
    boarded ? rgb('#27313b') : glass,
    AMBER_LIT,
    on,
    seed,
    sand,
    true
  );

  const hw2 = bw * 0.39;
  const hd2 = bd * 0.39;
  const y2 = emitCurtainRingStack(
    f,
    () => rectRing(-hw2, -hd2, hw2, hd2),
    y1 + 0.004,
    Math.max(0.56, 0.72 * heightScale),
    Math.max(7, Math.round(8 * heightScale)),
    buff,
    boarded ? rgb('#27313b') : glass,
    AMBER_LIT,
    on,
    seed + 19,
    sand,
    true
  );

  const hw3 = bw * 0.28;
  const hd3 = bd * 0.28;
  const y3 = emitCurtainRingStack(
    f,
    () => rectRing(-hw3, -hd3, hw3, hd3),
    y2 + 0.004,
    Math.max(0.28, 0.34 * heightScale),
    4,
    sand,
    boarded ? rgb('#27313b') : glass,
    AMBER_LIT,
    on,
    seed + 37,
    copper,
    true
  );

  // ICONIC SUNBURST RADIATING COPPER & BRONZE FIN CROWN around an illuminated drum!
  const drumR = Math.min(hw3, hd3) * 0.76;
  const drumY0 = y3 + 0.004;
  const drumH = Math.max(0.18, 0.24 * heightScale);
  const rDrum = regularRing(8, drumR, drumR, Math.PI / 8);
  emitLoft(
    f,
    f.b.g,
    rDrum,
    rDrum,
    drumY0,
    drumY0 + drumH,
    dayGlassTint(glass, AMBER_LIT, on, 0.16),
    copper,
    on ? 0.42 : 0,
    false
  );

  // 8 radiating copper & bronze vertical sunburst fins projecting outward from the observatory drum!
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const rIn = drumR * 0.96;
    const rOut = drumR * 1.38;
    const finCol = i % 2 === 0 ? copper : bronze;
    const yMid = drumY0 + drumH * 0.62;
    const yPeak = drumY0 + drumH * 1.18;
    // Double-sided narrow triangular fin blade using solid struts + stepped fin cap
    emitStrut(f, met, [ca * rIn, drumY0, sa * rIn], [ca * rOut, yMid, sa * rOut], 0.009, finCol);
    emitStrut(f, met, [ca * rOut, yMid, sa * rOut], [ca * rIn, yPeak, sa * rIn], 0.008, i % 2 === 0 ? gold : copper);
  }

  // Sleek copper conical crown cap + spire beacon
  const capY0 = drumY0 + drumH + 0.002;
  const capH = Math.max(0.18, 0.24 * heightScale);
  emitPyramid(f, met, rDrum, capY0, 0, capY0 + capH, 0, copper);
  emitSpireBeacon(f, 0, 0, capY0 + capH + 0.002, 0.013, 0.024, on, RED_BEACON);
}

/**
 * 14. Twin-Pylon Limestone Art Deco Spire:
 * Broad limestone Art Deco podium splitting into dramatic twin fluted sandstone towers
 * linked near the summit by a high glazed sky-arch bridge & twin brass-tipped pyramid spires!
 */
export function buildDecoTwinPylonTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(DECO_LIMESTONE);
  const sand = wc(DECO_SAND);
  const brass = wc(DECO_BRASS);
  const gold = wc(DECO_GOLD);
  const glass = wc(DECO_GLASS);

  safePad(f, hu, hv, wc(P.concrete[2]), 0.012);
  decoPlaza(lot.f, lot.hu, lot.hv);

  const bw = u1 - u0 - 0.028;
  const bd = v1 - v0 - 0.028;

  // 1. Broad monumental limestone Art Deco podium
  const podH = Math.max(0.32, 0.40 * heightScale);
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-bw * 0.5, -bd * 0.5, bw * 0.5, bd * 0.5),
    0.014,
    podH,
    Math.max(4, Math.round(4.5 * heightScale)),
    stone,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    brass,
    true
  );

  // 2. DRAMATIC TWIN FLUTED SANDSTONE TOWERS rising symmetrically on left (-u) and right (+u)!
  const gapHalf = Math.max(0.055, bw * 0.11);
  const towOuter = bw * 0.46;
  const towW = Math.max(0.14, towOuter - gapHalf);
  const towHD = Math.max(0.14, bd * 0.36);
  const shaftH = Math.max(0.88, 1.12 * heightScale);
  const yTow0 = yPod + 0.005;

  let yTowTop = yTow0 + shaftH;
  for (const side of [-1, 1]) {
    const tu0 = side < 0 ? -gapHalf - towW : gapHalf;
    const tu1 = side < 0 ? -gapHalf : gapHalf + towW;
    const tcu = (tu0 + tu1) * 0.5;
    yTowTop = emitCurtainRingStack(
      f,
      () => rectRing(tu0, -towHD, tu1, towHD),
      yTow0,
      shaftH,
      Math.max(10, Math.round(11 * heightScale)),
      sand,
      boarded ? rgb('#27313b') : glass,
      WARM_LIT,
      on,
      seed + (side < 0 ? 19 : 37),
      stone,
      true
    );
    // Vertical fluted sandstone ribs on each pylon tower (near-only fine detail)
    detail(f, () => {
      f.box(s, tcu, yTow0 + 0.006, towHD + 0.004, 0.016, shaftH - 0.010, 0.012, stone);
      f.box(s, tcu, yTow0 + 0.006, -towHD - 0.004, 0.016, shaftH - 0.010, 0.012, stone);
    });

    // Matching stepped Art Deco brass-tipped pyramid crown on each twin tower!
    const crY0 = yTowTop + 0.004;
    const crH = Math.max(0.12, 0.16 * heightScale);
    const chW = towW * 0.38;
    const chD = towHD * 0.76;
    f.rbox(s, tcu - chW, -chD, tcu + chW, chD, crY0, crH * 0.55, stone, { top: brass });
    const pyrY = crY0 + crH * 0.55 + 0.002;
    emitPyramid(f, met, rectRing(tcu - chW * 0.94, -chD * 0.94, tcu + chW * 0.94, chD * 0.94), pyrY, tcu, pyrY + crH * 0.95, 0, brass);
    f.cyl(met, tcu, pyrY + crH * 0.92, 0, 0.011, 0.095, gold, 6, 0);
    emitSpireBeacon(f, tcu, 0, pyrY + crH * 0.92 + 0.093, 0.013, 0.022, on, RED_BEACON);
  }

  // 3. HIGH ILLUMINATED ART DECO SKY-ARCH BRIDGE linking the twin towers!
  const brY0 = yTow0 + shaftH * 0.72;
  const brH = Math.max(0.11, 0.14 * heightScale);
  const brHD = towHD * 0.58;
  // Glazed sky-bridge gallery spanning strictly between -gapHalf + 0.003 and +gapHalf - 0.003
  f.rbox(
    f.b.g,
    -gapHalf + 0.003,
    -brHD,
    gapHalf - 0.003,
    brHD,
    brY0,
    brH,
    dayGlassTint(glass, AMBER_LIT, on, 0.16),
    { e: on ? 0.42 : 0 }
  );
  // Decorative sandstone & brass sky-arch crown & underside trusses
  f.rbox(s, -gapHalf + 0.002, -brHD - 0.006, gapHalf - 0.002, brHD + 0.006, brY0 + brH + 0.002, 0.018, stone, { top: brass });
  f.rbox(met, -gapHalf + 0.002, -brHD - 0.006, gapHalf - 0.002, brHD + 0.006, brY0 - 0.018, 0.016, brass);
}

/**
 * 15. Terracotta & Verdigris-Copper Cathedral Tower:
 * Warm salmon-terracotta shaft flanked by stepped corner buttresses and crowned by a
 * soaring patinated emerald-verdigris copper lantern spire!
 */
export function buildDecoEmeraldSpire(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const terra = wc(DECO_TERRA_SALMON);
  const terraHi = wc(shade(DECO_TERRA_SALMON, 1.08));
  const copper = wc(DECO_COPPER);
  const emerald = wc(rgb('#4d9d88'));
  const glass = wc(DECO_AQUA_GLASS);

  safePad(f, hu, hv, wc(P.paving), 0.012);
  decoPlaza(lot.f, lot.hu, lot.hv);

  const bw = u1 - u0 - 0.028;
  const bd = v1 - v0 - 0.028;

  // 1. Broad salmon-terracotta cathedral-deco base
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-bw * 0.5, -bd * 0.5, bw * 0.5, bd * 0.5),
    0.014,
    Math.max(0.30, 0.38 * heightScale),
    Math.max(4, Math.round(4.5 * heightScale)),
    terra,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    terraHi,
    false
  );

  // 2. Main salmon-terracotta shaft + dramatic stepped corner terracotta buttresses!
  const hw1 = bw * 0.36;
  const hd1 = bd * 0.36;
  const shaftH = Math.max(0.72, 0.90 * heightScale);
  const yShaft = emitCurtainRingStack(
    f,
    () => rectRing(-hw1, -hd1, hw1, hd1),
    yPod + 0.004,
    shaftH,
    Math.max(8, Math.round(9 * heightScale)),
    terra,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 23,
    copper,
    false
  );

  // 4 Stepped terracotta buttress fins stepping gracefully up the tower corners
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      const bu = su * (hw1 + 0.014);
      const bv = sv * (hd1 + 0.014);
      f.box(s, bu, yPod + 0.004, bv, 0.036, shaftH * 0.58, 0.036, terraHi, { top: copper });
      f.box(s, su * (hw1 + 0.004), yPod + 0.004 + shaftH * 0.58, sv * (hd1 + 0.004), 0.024, shaftH * 0.36, 0.024, terraHi, { top: copper });
    }
  }

  // 3. SOARING PATINATED EMERALD-VERDIGRIS COPPER CATHEDRAL LANTERN SPIRE!
  const octR = Math.min(hw1, hd1) * 0.92;
  const cr1Y0 = yShaft + 0.004;
  const cr1H = Math.max(0.20, 0.26 * heightScale);
  const rOct1 = regularRing(8, octR, octR, Math.PI / 8);
  const rOct2 = regularRing(8, octR * 0.68, octR * 0.68, Math.PI / 8);
  emitLoft(f, met, rOct1, rOct2, cr1Y0, cr1Y0 + cr1H, copper, emerald, 0, false);

  // Glowing emerald-tinted vertical cathedral lantern tier
  const lanY0 = cr1Y0 + cr1H + 0.002;
  const lanH = Math.max(0.18, 0.24 * heightScale);
  emitLoft(
    f,
    f.b.g,
    rOct2,
    rOct2,
    lanY0,
    lanY0 + lanH,
    dayGlassTint(glass, COOL_LIT, on, 0.16),
    emerald,
    on ? 0.42 : 0,
    false
  );
  // 8 crisp copper buttress ribs framing the illuminated emerald lantern (near-only fine detail)
  detail(f, () => {
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 - (i / 8) * Math.PI * 2;
      const pu = Math.cos(a) * (octR * 0.72);
      const pv = Math.sin(a) * (octR * 0.72);
      f.box(met, pu, lanY0, pv, 0.012, lanH + 0.016, 0.012, emerald);
    }
  });

  // Tall steep patinated emerald-copper cathedral spire pyramid + needle + beacon!
  const spY0 = lanY0 + lanH + 0.003;
  const spH = Math.max(0.26, 0.36 * heightScale);
  emitPyramid(f, met, rOct2, spY0, 0, spY0 + spH, 0, emerald);
  emitSpireBeacon(f, 0, 0, spY0 + spH + 0.002, 0.013, 0.024, on, WARM_LIT);
}

/**
 * 16. Curved-Prow Streamline Moderne Tower:
 * Stepped aerodynamic rounded-prow cream-and-silver skyscraper wrapped in bold
 * horizontal aluminum speed-fins & crowned by a streamlined dorsal roof fin!
 */
export function buildDecoStreamlineSlab(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const cream = wc(DECO_CREAM);
  const chrome = wc(DECO_CHROME);
  const glass = wc(DECO_AQUA_GLASS);

  safePad(f, hu, hv, wc(P.concrete[2]), 0.012);
  decoPlaza(lot.f, lot.hu, lot.hv);

  const bw = u1 - u0 - 0.028;
  const bd = v1 - v0 - 0.028;

  // 3 stepped aerodynamic curved-prow tiers facing +v
  const tiers: [number, number, number, number][] = [
    [0.44, 0.46, 0.44 * heightScale, 5],
    [0.36, 0.40, 0.56 * heightScale, 6],
    [0.27, 0.33, 0.42 * heightScale, 5],
  ];
  let cy = 0.014;
  let lastHW = bw * 0.27;
  let lastHD = bd * 0.33;

  for (let t = 0; t < tiers.length; t++) {
    const [uw, vd, rawH, bands] = tiers[t];
    const hw = Math.max(0.11, bw * uw);
    const hd = Math.max(0.13, bd * vd);
    const h = Math.max(0.28, rawH);
    const cvShift = -t * bd * 0.05;
    const yEnd = emitCurtainRingStack(
      f,
      () => prowRing(hw, hd, 0, cvShift),
      cy,
      h,
      Math.max(bands, Math.round(bands * heightScale)),
      cream,
      boarded ? rgb('#27313b') : glass,
      WARM_LIT,
      on,
      seed + t * 29,
      chrome,
      false
    );
    // Bold projecting horizontal aluminum Streamline speed-fins wrapping the prow (near-only fine detail)
    detail(f, () => {
      for (const frac of [0.5, 0.96]) {
        const fy = cy + h * frac - 0.008;
        const rFin = prowRing(hw + 0.016, hd + 0.016, 0, cvShift);
        emitLoft(f, met, rFin, rFin, fy, fy + 0.016, chrome, shade(chrome, 1.08), 0, true);
      }
    });
    cy = yEnd + 0.005;
    lastHW = hw;
    lastHD = hd;
  }

  // Streamlined illuminated prow penthouse + opaque overhanging chrome cap + dorsal fin & beacon!
  const penH = Math.max(0.13, 0.17 * heightScale);
  const rPen = prowRing(lastHW * 0.72, lastHD * 0.72, 0, -bd * 0.12);
  emitLoft(
    f,
    f.b.g,
    rPen,
    rPen,
    cy,
    cy + penH,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    chrome,
    on ? 0.162 : 0,
    false
  );
  const rPenCap = prowRing(lastHW * 0.80, lastHD * 0.80, 0, -bd * 0.12);
  emitLoft(f, met, rPenCap, rPenCap, cy + penH + 0.002, cy + penH + 0.020, chrome, shade(chrome, 1.08), 0, true);
  // Aerodynamic dorsal Streamline spire fin rising along the center spine
  const finY0 = cy + penH + 0.022;
  const finH = Math.max(0.16, 0.22 * heightScale);
  f.box(met, 0, finY0, -bd * 0.16, 0.022, finH, lastHD * 0.95, chrome, { top: shade(chrome, 1.08) });
  emitSpireBeacon(f, 0, -bd * 0.16, finY0 + finH + 0.002, 0.013, 0.024, on, RED_BEACON);
}

/**
 * 17. Stepped Octagonal Limestone & Brass Tower:
 * Square limestone & brass Art Deco podium transitioning cleanly to a soaring
 * fluted regular-octagonal shaft & tiered gilded-brass dome!
 */
export function buildDecoOctagonCrown(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const stone = wc(DECO_LIMESTONE);
  const cream = wc(DECO_CREAM);
  const brass = wc(DECO_BRASS);
  const champagne = wc(DECO_CHAMPAGNE_BRASS);
  const gold = wc(DECO_GOLD);
  const glass = wc(DECO_GLASS);

  safePad(f, hu, hv, wc(P.paving), 0.012);
  decoPlaza(lot.f, lot.hu, lot.hv);

  const bw = u1 - u0 - 0.028;
  const bd = v1 - v0 - 0.028;

  // 1. Square limestone & brass Art Deco podium
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-bw * 0.5, -bd * 0.5, bw * 0.5, bd * 0.5),
    0.014,
    Math.max(0.30, 0.38 * heightScale),
    Math.max(3, Math.round(4 * heightScale)),
    stone,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    champagne,
    false
  );

  // 2. Soaring fluted regular-octagonal limestone shaft!
  const octR1 = Math.min(bw, bd) * 0.43;
  const shaft1H = Math.max(0.68, 0.86 * heightScale);
  const yOct1 = emitCurtainRingStack(
    f,
    () => regularRing(8, octR1, octR1, Math.PI / 8),
    yPod + 0.005,
    shaft1H,
    Math.max(8, Math.round(9 * heightScale)),
    cream,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 23,
    champagne,
    false
  );

  // 8 gleaming vertical brass corner flutes running up the octagonal shaft (near-only fine detail)
  detail(f, () => {
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 - (i / 8) * Math.PI * 2;
      const fu = Math.cos(a) * (octR1 + 0.004);
      const fv = Math.sin(a) * (octR1 + 0.004);
      f.box(met, fu, yPod + 0.008, fv, 0.014, shaft1H - 0.008, 0.014, brass);
    }
  });

  // 3. Stepped upper octagonal drum + TIERED CHAMPAGNE-BRASS & GLOWING-GLASS DOME!
  const octR2 = octR1 * 0.74;
  const yOct2 = emitCurtainRingStack(
    f,
    () => regularRing(8, octR2, octR2, Math.PI / 8),
    yOct1 + 0.004,
    Math.max(0.24, 0.30 * heightScale),
    3,
    stone,
    boarded ? rgb('#27313b') : glass,
    AMBER_LIT,
    on,
    seed + 47,
    champagne,
    false
  );

  // Glowing octagonal lantern gallery directly beneath the tiered brass dome
  const lanR = octR2 * 0.80;
  const lanY0 = yOct2 + 0.004;
  const lanH = Math.max(0.11, 0.14 * heightScale);
  const rLan = regularRing(8, lanR, lanR, Math.PI / 8);
  emitLoft(f, f.b.g, rLan, rLan, lanY0, lanY0 + lanH, dayGlassTint(glass, AMBER_LIT, on, 0.16), gold, on ? 0.40 : 0, false);

  // Two-tier stepped burnished champagne-brass octagonal Art Deco dome + bright gold trim & finial needle
  const domeY0 = lanY0 + lanH + 0.003;
  f.cyl(met, 0, domeY0, 0, lanR * 1.06, 0.022, gold, 8, lanR * 1.06, champagne);
  f.dome(met, 0, domeY0 + 0.022, 0, lanR * 0.96, champagne, 8, 4, 1.15);
  const domeTop = domeY0 + 0.022 + lanR * 1.12;
  const mastH = Math.max(0.14, 0.18 * heightScale);
  f.cyl(met, 0, domeTop - 0.006, 0, 0.013, mastH, gold, 6, 0);
  emitSpireBeacon(f, 0, 0, domeTop + mastH - 0.008, 0.013, 0.024, on, WARM_LIT);
}

/**
 * 18. Crimson-Brick Buttressed Deco Skyscraper:
 * Deep warm crimson-red brick Art Deco skyscraper framed by crisp cream-limestone
 * corner buttresses stepping upward to a stepped classical-Deco limestone temple crown!
 */
export function buildDecoRedBrickCitadel(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const crimson = wc(DECO_CRIMSON);
  const cream = wc(DECO_CREAM);
  const stone = wc(DECO_LIMESTONE);
  const brass = wc(DECO_BRASS);
  const glass = wc(DECO_GLASS);

  safePad(f, hu, hv, wc(P.concrete[1]), 0.012);
  decoPlaza(lot.f, lot.hu, lot.hv);

  const bw = u1 - u0 - 0.028;
  const bd = v1 - v0 - 0.028;

  // 1. Limestone-trimmed crimson-brick Art Deco base
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-bw * 0.5, -bd * 0.5, bw * 0.5, bd * 0.5),
    0.014,
    Math.max(0.28, 0.36 * heightScale),
    Math.max(3, Math.round(4 * heightScale)),
    crimson,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    cream,
    false
  );

  // 2. Main crimson-brick citadel shaft framed by bold stepped cream-limestone corner buttresses!
  const hw1 = bw * 0.39;
  const hd1 = bd * 0.39;
  const shaftH = Math.max(0.76, 0.96 * heightScale);
  const yShaft = emitCurtainRingStack(
    f,
    () => rectRing(-hw1, -hd1, hw1, hd1),
    yPod + 0.004,
    shaftH,
    Math.max(9, Math.round(10 * heightScale)),
    crimson,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 23,
    cream,
    false
  );

  // Crisp cream-limestone corner buttresses stepping gracefully up all 4 corners!
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      f.box(s, su * (hw1 + 0.012), yPod + 0.004, sv * (hd1 + 0.012), 0.042, shaftH * 0.52, 0.042, cream, { top: stone });
      f.box(s, su * (hw1 + 0.004), yPod + 0.004 + shaftH * 0.52, sv * (hd1 + 0.004), 0.030, shaftH * 0.42, 0.030, cream, { top: stone });
    }
  }

  // 3. STEPPED CLASSICAL-DECO LIMESTONE TEMPLE CROWN with glowing colonnaded core!
  const temY0 = yShaft + 0.004;
  const temH = Math.max(0.18, 0.24 * heightScale);
  const thw = hw1 * 0.74;
  const thd = hd1 * 0.74;
  // Illuminated temple cella core in f.b.g
  f.rbox(
    f.b.g,
    -thw * 0.84,
    -thd * 0.84,
    thw * 0.84,
    thd * 0.84,
    temY0,
    temH,
    dayGlassTint(glass, AMBER_LIT, on, 0.16),
    { e: on ? 0.42 : 0 }
  );
  // Classical limestone perimeter temple columns (strictly below cella top to avoid coplanar +Y overlap)
  for (const frac of [-0.88, -0.30, 0.30, 0.88]) {
    f.box(s, frac * thw, temY0, thd, 0.018, temH - 0.002, 0.018, cream);
    f.box(s, frac * thw, temY0, -thd, 0.018, temH - 0.002, 0.018, cream);
    f.box(s, thw, temY0, frac * thd, 0.018, temH - 0.002, 0.018, cream);
    f.box(s, -thw, temY0, frac * thd, 0.018, temH - 0.002, 0.018, cream);
  }
  // Stepped temple entablature + ziggurat limestone roof pyramid + brass finial!
  const entY = temY0 + temH + 0.002;
  f.rbox(s, -thw - 0.012, -thd - 0.012, thw + 0.012, thd + 0.012, entY, 0.024, cream, { top: stone });
  const z1Y = entY + 0.026;
  f.rbox(s, -thw * 0.72, -thd * 0.72, thw * 0.72, thd * 0.72, z1Y, 0.044, stone, { top: cream });
  const z2Y = z1Y + 0.046;
  const capH = Math.max(0.11, 0.15 * heightScale);
  emitPyramid(f, s, rectRing(-thw * 0.64, -thd * 0.64, thw * 0.64, thd * 0.64), z2Y, 0, z2Y + capH, 0, cream);
  f.cyl(met, 0, z2Y + capH - 0.004, 0, 0.011, 0.075, brass, 6, 0);
  emitSpireBeacon(f, 0, 0, z2Y + capH + 0.070, 0.013, 0.022, on, RED_BEACON);
}

/**
 * 19. Tiered Amber-Lantern Deco Spire:
 * Sleek sandstone & bronze Art Deco tower crowned by a dramatic stacked 3-tier
 * illuminated amber-glass & brass Art Deco beacon crown!
 */
export function buildDecoAmberLanternTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const sand = wc(DECO_SAND);
  const bronze = wc(DECO_BRONZE);
  const brass = wc(DECO_BRASS);
  const gold = wc(DECO_GOLD);
  const glass = wc(DECO_GLASS);

  safePad(f, hu, hv, wc(P.paving), 0.012);
  decoPlaza(lot.f, lot.hu, lot.hv);

  const bw = u1 - u0 - 0.028;
  const bd = v1 - v0 - 0.028;

  // 1. Stepped bronze-and-sandstone base + tall Art Deco shaft
  const y1 = emitCurtainRingStack(
    f,
    () => rectRing(-bw * 0.5, -bd * 0.5, bw * 0.5, bd * 0.5),
    0.014,
    Math.max(0.28, 0.36 * heightScale),
    Math.max(3, Math.round(4 * heightScale)),
    bronze,
    boarded ? rgb('#272b30') : glass,
    AMBER_LIT,
    on,
    seed,
    sand,
    false
  );

  const hw1 = bw * 0.39;
  const hd1 = bd * 0.39;
  const y2 = emitCurtainRingStack(
    f,
    () => rectRing(-hw1, -hd1, hw1, hd1),
    y1 + 0.004,
    Math.max(0.72, 0.90 * heightScale),
    Math.max(8, Math.round(9.5 * heightScale)),
    sand,
    boarded ? rgb('#272b30') : glass,
    AMBER_LIT,
    on,
    seed + 23,
    brass,
    false
  );

  // 2. ICONIC STACKED 3-TIER ILLUMINATED AMBER-GLASS & BRASS DECO BEACON CROWN!
  let cy = y2 + 0.005;
  let lastR = Math.min(hw1, hd1) * 0.88;
  for (let tier = 0; tier < 3; tier++) {
    const r = lastR * (tier === 0 ? 1.0 : 0.76);
    const th = Math.max(0.11, (0.145 - tier * 0.018) * heightScale);
    const ring = regularRing(8, r, r, Math.PI / 8);
    // Glowing amber-tinted glass lantern drum in f.b.g (calibrated warm amber glow)
    emitLoft(
      f,
      f.b.g,
      ring,
      ring,
      cy,
      cy + th,
      dayGlassTint(glass, AMBER_LIT, on, 0.16),
      gold,
      on ? 0.42 : 0,
      false
    );
    // 8 vertical brass mullion cage ribs (near-only fine detail) + stepped brass collar ring
    detail(f, () => {
      for (let i = 0; i < 8; i++) {
        const a = Math.PI / 8 - (i / 8) * Math.PI * 2;
        f.box(met, Math.cos(a) * (r + 0.003), cy, Math.sin(a) * (r + 0.003), 0.012, th - 0.002, 0.012, brass);
      }
    });
    const rCol = regularRing(8, r * 1.06, r * 1.06, Math.PI / 8);
    emitLoft(f, met, rCol, rCol, cy + th, cy + th + 0.018, gold, shade(gold, 1.08), 0, true);
    cy += th + 0.021;
    lastR = r;
  }

  // Pointed gilded-brass Deco spire needle + beacon
  const spH = Math.max(0.16, 0.22 * heightScale);
  emitPyramid(f, met, regularRing(8, lastR * 0.86, lastR * 0.86, Math.PI / 8), cy, 0, cy + spH, 0, gold);
  emitSpireBeacon(f, 0, 0, cy + spH + 0.002, 0.013, 0.024, on, WARM_LIT);
}

/**
 * 20. Monumental Setback Art Deco Pinnacle (Grand Deco Exchange):
 * Broad rusticated pale-limestone podium with colonnaded street base, soaring vertical-pier
 * sandstone shaft, monumental triple "wedding-cake" silver-and-limestone crown & tall silver mast!
 */
export function buildDecoGrandDecoExchange(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(DECO_LIMESTONE);
  const sand = wc(DECO_SAND);
  const silver = wc(DECO_CHROME);
  const glass = wc(DECO_GLASS);

  safePad(f, hu, hv, wc(P.concrete[2]), 0.012);
  decoPlaza(lot.f, lot.hu, lot.hv);

  const bw = u1 - u0 - 0.028;
  const bd = v1 - v0 - 0.028;

  // 1. Broad monumental limestone podium with projecting silver-trimmed entrance arcade
  const podH = Math.max(0.32, 0.40 * heightScale);
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-bw * 0.5, -bd * 0.5, bw * 0.5, bd * 0.5),
    0.014,
    podH,
    Math.max(4, Math.round(4.5 * heightScale)),
    stone,
    boarded ? rgb('#27313b') : glass,
    COOL_LIT,
    on,
    seed,
    silver,
    true
  );

  // 2. Rhythmic vertical-pier sandstone main tower shaft
  const hw1 = bw * 0.40;
  const hd1 = bd * 0.40;
  const shaftH = Math.max(0.76, 0.96 * heightScale);
  const yShaft = emitCurtainRingStack(
    f,
    () => rectRing(-hw1, -hd1, hw1, hd1),
    yPod + 0.005,
    shaftH,
    Math.max(9, Math.round(10 * heightScale)),
    sand,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 23,
    stone,
    true
  );

  // Monumental rhythmic vertical limestone piers proud of all 4 shaft faces (near-only fine detail)
  detail(f, () => {
    const pierW = Math.max(0.012, hw1 * 0.075);
    for (const frac of [-0.62, -0.22, 0.22, 0.62]) {
      f.box(s, frac * hw1 * 1.45, yPod + 0.008, hd1 + 0.005, pierW, shaftH - 0.010, 0.014, stone);
      f.box(s, frac * hw1 * 1.45, yPod + 0.008, -hd1 - 0.005, pierW, shaftH - 0.010, 0.014, stone);
      f.box(s, hw1 + 0.005, yPod + 0.008, frac * hd1 * 1.45, 0.014, shaftH - 0.010, pierW, stone);
      f.box(s, -hw1 - 0.005, yPod + 0.008, frac * hd1 * 1.45, 0.014, shaftH - 0.010, pierW, stone);
    }
  });

  // 3. MONUMENTAL TRIPLE "WEDDING-CAKE" STEPPED ART DECO CROWN + TALL SILVER MAST!
  const crownTiers: [number, number][] = [
    [0.80, 0.16 * heightScale],
    [0.58, 0.15 * heightScale],
    [0.38, 0.14 * heightScale],
  ];
  let cy = yShaft + 0.005;
  let lastHW = hw1;
  let lastHD = hd1;

  for (let k = 0; k < crownTiers.length; k++) {
    const [sc, rawH] = crownTiers[k];
    const hw = Math.max(0.055, hw1 * sc);
    const hd = Math.max(0.055, hd1 * sc);
    const ch = Math.max(0.11, rawH);
    const rTier = chamferedOctRing(hw, hd, Math.min(hw, hd) * 0.28);
    emitLoft(f, s, rTier, rTier, cy, cy + ch * 0.58, stone, silver, 0, false);
    // Glowing recessed crown glass band on each wedding-cake tier
    const rGl = chamferedOctRing(hw * 0.94, hd * 0.94, Math.min(hw, hd) * 0.26);
    emitLoft(
      f,
      f.b.g,
      rGl,
      rGl,
      cy + ch * 0.58,
      cy + ch * 0.88,
      dayGlassTint(glass, COOL_LIT, on, 0.16),
      silver,
      on ? 0.42 : 0,
      false
    );
    // Crisp brushed-silver Deco setback crown cornice
    const rTop = chamferedOctRing(hw * 1.04, hd * 1.04, Math.min(hw, hd) * 0.28);
    emitLoft(f, met, rTop, rTop, cy + ch * 0.88, cy + ch, silver, shade(silver, 1.06), 0, true);
    cy += ch + 0.003;
    lastHW = hw;
    lastHD = hd;
  }

  // Tall silver mooring mast & aviation beacon!
  const mastBaseH = Math.max(0.07, 0.09 * heightScale);
  f.cyl(met, 0, cy, 0, Math.min(lastHW, lastHD) * 0.54, mastBaseH, silver, 8, Math.min(lastHW, lastHD) * 0.28, silver);
  const mastH = Math.max(0.24, 0.34 * heightScale);
  f.cyl(met, 0, cy + mastBaseH - 0.004, 0, 0.015, mastH, shade(silver, 1.08), 6, 0);
  emitSpireBeacon(f, 0, 0, cy + mastBaseH + mastH - 0.006, 0.013, 0.026, on, RED_BEACON);
}
