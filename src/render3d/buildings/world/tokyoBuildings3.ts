/**
 * Tokyo architectural style expansion III (`tokyo_modern`) — 20 handcrafted procedural 3D buildings:
 *  - Low Density (D1, 4): Kagurazaka Black-Cedar Lattice Townhouse, Kichijoji Timber-Trim Corner Bakery,
 *    Asakusa Kawara-Roof Shop House, Nakameguro Riverfront Concrete-and-Wood House
 *  - Medium Density (D2, 6): Roppongi Louvered Glass Art Gallery, Harajuku Faceted Timber-and-Glass Flagship,
 *    Ebisu Garden Red-Brick Residence, Ueno Brutalist-Concrete Cantilever Hall,
 *    Shimbashi Vertical-Sign Mid-Rise Office, Jiyugaoka Stepped-Balcony Boutique Block
 *  - High Density (D3 — Real Tokyo Skyscrapers, 10): Toranomon Hills Station Tower, Tokyo Midtown Yaesu,
 *    Tokyo Midtown Hibiya, Otemachi One Twin Towers, Shin-Marunouchi Building,
 *    Shinjuku Nomura Building, Shinjuku I-Land Tower, Tokyu Kabukicho Tower,
 *    NEC Supertower, GranTokyo Crystal Tower
 */
import { RGB, rgb, shade } from '../../geoKit.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  awning,
  clockFace,
  detail,
  pad,
  pitchedRoof,
  stripedAwning,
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
import { sakuraPlaza, tokyoStreet } from './dressing.ts';

// Safe pad margin strictly inside [-hu + 0.015, hu - 0.015]
const PAD_INSET = 0.032;

// Tokyo architectural palettes (all dark surfaces lifted above ~22% luminance for crisp shading)
const CHARRED_CEDAR = rgb('#524a46');
const CEDAR_NATURAL = rgb('#9c6b42');
const HINOKI_LIGHT = rgb('#c4945e');
const PLASTER_CRISP = rgb('#f1ece2');
const CREAM_STUCCO = rgb('#ede3d2');
const KAWARA_SLATE = rgb('#5a6b82');
const CRIMSON_NOREN = rgb('#b82d32');
const BAKERY_STRIPE = rgb('#c44d38');
const BOARD_CONCRETE = rgb('#b9bec4');
const BRUTAL_CONCRETE = rgb('#9ca2a8');
const GALLERY_WHITE = rgb('#edf1f5');
const GALLERY_GLASS = rgb('#6ba2c2');
const ALUMINUM_SILVER = rgb('#cfd6de');
const EBISU_BRICK = rgb('#9e4d3c');
const EBISU_STONE = rgb('#dfd5c3');
const EBISU_SLATE = rgb('#647388');
const SHIMBASHI_TILE = rgb('#d7cfc0');
const JIYU_WHITE = rgb('#f0ede6');
const TORANOMON_GLASS = rgb('#5b94b8');
const TORANOMON_FRAME = rgb('#d8e0e8');
const YAESU_GLASS = rgb('#70a6c7');
const YAESU_SILVER = rgb('#e4eaf0');
const HIBIYA_STONE = rgb('#d9ccb5');
const HIBIYA_BRONZE = rgb('#78634d');
const HIBIYA_GLASS = rgb('#5c7e96');
const OTEMACHI_GLASS = rgb('#5887a8');
const OTEMACHI_FIN = rgb('#dbe2e8');
const SHINMARU_STONE = rgb('#d7cab3');
const SHINMARU_BRONZE = rgb('#58504a');
const SHINMARU_GLASS = rgb('#4f6b82');
const NOMURA_WHITE = rgb('#e4e8ed');
const NOMURA_GLASS = rgb('#54738a');
const ILAND_SILVER = rgb('#cdd5de');
const ILAND_GLASS = rgb('#5886a6');
const KABUKI_SILVER = rgb('#c5d4e2');
const KABUKI_GLASS = rgb('#629bc2');
const NEC_WHITE = rgb('#e5e9ee');
const NEC_GLASS = rgb('#4f708a');
const GRAN_BLUE_GLASS = rgb('#63a4cc');
const GRAN_SILVER = rgb('#e2e9f0');
const ROOF_MEMBRANE = rgb('#868b92');
const GARDEN_TURF = rgb('#48784e');

const NEON_PALETTE: RGB[] = [
  rgb('#ef4444'),
  rgb('#38bdf8'),
  rgb('#f43f5e'),
  rgb('#f59e0b'),
  rgb('#10b981'),
];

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

/** Curved sweeping front-arc ring (flat back at -hdBack, graceful bow along +v) in decreasing-theta order. */
function curvedFrontRing(hw: number, hdBack: number, hdFront: number, bulge: number, segs = 8): Pt2[] {
  const pts: Pt2[] = [
    [hw, hdFront],
    [hw, -hdBack],
    [-hw, -hdBack],
    [-hw, hdFront],
  ];
  for (let i = 1; i < segs; i++) {
    const t = i / segs;
    const u = -hw + 2 * hw * t;
    const v = hdFront + Math.sin(t * Math.PI) * bulge;
    pts.push([u, v]);
  }
  return pts;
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
    // Recessed dark roof membrane
    f.rbox(s, u0 + th + 0.003, v0 + th + 0.003, u1 - th - 0.003, v1 - th - 0.003, yBase, 0.005, membraneCol);
    // Four non-overlapping parapet coping rails (zero touching corner planes)
    f.rbox(s, u0, v0, u1, v0 + th, yBase, parapetH, frameCol);
    f.rbox(s, u0, v1 - th, u1, v1, yBase, parapetH, frameCol);
    f.rbox(s, u0, v0 + th + 0.002, u0 + th, v1 - th - 0.002, yBase, parapetH, frameCol);
    f.rbox(s, u1 - th, v0 + th + 0.002, u1, v1 - th - 0.002, yBase, parapetH, frameCol);
  }
  return yBase + parapetH;
}

/** Framed rooftop or sky-plaza green terrace with crisp white/silver curb parapet and landscaped shrub mounds. */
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

    // Subtle multi-tone botanical shrub mounds (near-LOD detail) so sky-terraces read as landscaped gardens
    const innerU = inU1 - inU0;
    const innerV = inV1 - inV0;
    const shrubR = Math.min(0.032, innerU * 0.20, innerV * 0.28);
    if (shrubR >= 0.022 && innerU > shrubR * 2.4 && innerV > shrubR * 2.4) {
      const yShrub = yBase + turfH + 0.001;
      const shrubTones: RGB[] = [shade(turfCol, 0.82), shade(turfCol, 1.10), shade(turfCol, 0.94)];
      detail(f, () => {
        const margin = shrubR + 0.005;
        const spanU = innerU - margin * 2;
        const spanV = innerV - margin * 2;
        if (spanU >= spanV && spanU > shrubR * 1.6) {
          const count = spanU > shrubR * 5.2 ? 3 : 2;
          for (let i = 0; i < count; i++) {
            const frac = i / (count - 1);
            const su = inU0 + margin + spanU * frac;
            const sv = (inV0 + inV1) * 0.5 + ((i % 2 === 0 ? -1 : 1) * Math.min(0.012, spanV * 0.25));
            const r = Math.max(0.022, shrubR * (i % 2 === 0 ? 1.0 : 0.88));
            f.dome(s, su, yShrub, sv, r, shrubTones[i % shrubTones.length], 6, 2, 0.78);
          }
        } else if (spanV > shrubR * 1.6) {
          const count = spanV > shrubR * 5.2 ? 3 : 2;
          for (let i = 0; i < count; i++) {
            const frac = i / (count - 1);
            const su = (inU0 + inU1) * 0.5 + ((i % 2 === 0 ? -1 : 1) * Math.min(0.012, spanU * 0.25));
            const sv = inV0 + margin + spanV * frac;
            const r = Math.max(0.022, shrubR * (i % 2 === 0 ? 1.0 : 0.88));
            f.dome(s, su, yShrub, sv, r, shrubTones[i % shrubTones.length], 6, 2, 0.78);
          }
        } else {
          f.dome(s, (inU0 + inU1) * 0.5, yShrub, (inV0 + inV1) * 0.5, shrubR, shrubTones[1], 6, 2, 0.78);
        }
      });
    }
  }
  return yBase + curbH;
}

// ================================================================== LOW DENSITY (D1, 4)

/** 1. Kagurazaka Black-Cedar Lattice Townhouse: charred cedar, plaster upper gable, vertical koshi slats & warm hisashi lantern. */
export function buildTokyoKagurazakaTownhouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const charred = wc(CHARRED_CEDAR);
  const plaster = wc(PLASTER_CRISP);
  const cedar = wc(CEDAR_NATURAL);
  const kawara = wc(KAWARA_SLATE);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[1]), 0, 0.01);

  const wu0 = u0 + 0.02;
  const wu1 = u1 - 0.02;
  const wv0 = v0 + 0.02;
  const wv1 = v1 - 0.055;
  const mw = wu1 - wu0;

  // Ground charred-cedar story
  const y1 = windowedBlock(
    f,
    wu0,
    wv0,
    wu1,
    wv1,
    0.012,
    1,
    {
      wall: charred,
      trim: cedar,
      roof: kawara,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
      blind: [0],
    },
    seed
  );

  // Recessed warm shoji glow panel behind vertical koshi cedar lattice slats on street front (+v)
  f.box(
    f.b.g,
    0,
    0.024,
    wv1 + 0.006,
    mw * 0.72,
    FLOOR_H * 0.74,
    0.006,
    dayGlassTint(P.winDay, AMBER_LIT, on, 0.14),
    { e: on ? 0.68 : 0 }
  );

  // Vertical koshi black-cedar lattice slats offset cleanly in front of shoji pane (near detail -> zero far-LOD shimmer)
  detail(f, () => {
    const slatCount = Math.max(6, Math.min(12, Math.round(mw / 0.06)));
    for (let i = 0; i < slatCount; i++) {
      const su = wu0 + 0.04 + ((mw - 0.08) * i) / (slatCount - 1);
      f.box(s, su, 0.020, wv1 + 0.015, 0.009, FLOOR_H * 0.84, 0.008, shade(charred, 1.08));
    }
  });

  // Traditional projecting hisashi tiled eave above ground lattice
  awning(f, 0, wu0 - 0.008, wu1 + 0.008, wv1 + 0.002, y1 + 0.002, 0.046, kawara, 0.016);

  // Warm paper lantern tucked cleanly under the hisashi eave
  const lu = wu0 + mw * 0.22;
  if (on) {
    f.cyl(f.b.e, lu, y1 - 0.036, wv1 + 0.032, 0.014, 0.028, AMBER_LIT, 8, 0.014, AMBER_LIT, 1.35);
  } else {
    f.cyl(s, lu, y1 - 0.036, wv1 + 0.032, 0.014, 0.028, plaster, 8, 0.014);
  }

  // Crisp white shikkui plaster upper level + kawara gable roof (far LOD)
  const ins = 0.012;
  const y2 = windowedBlock(
    f,
    wu0 + ins,
    wv0 + ins,
    wu1 - ins,
    wv1 - ins,
    y1 + 0.006,
    1,
    {
      wall: plaster,
      trim: charred,
      roof: kawara,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed + 23
  );
  // Subtle wood beam fascia collar beneath roof
  f.rbox(s, wu0 + ins - 0.012, wv0 + ins - 0.012, wu1 - ins + 0.012, wv1 - ins + 0.012, y2 + 0.004, 0.012, cedar);
  pitchedRoof(f, wu0 + ins, wv0 + ins, wu1 - ins, wv1 - ins, y2 + 0.020, Math.min(0.085, w * 0.11), kawara, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.022,
    gableWall: plaster,
    trim: charred,
    lit: boarded ? 0 : lit,
    seed: seed + 31,
  });
  tokyoStreet(lot, 'lantern');
}

/** 2. Kichijoji Timber-Trim Corner Bakery: warm cream stucco, cedar frame, striped cloth awning & standing-seam sloped roof. */
export function buildTokyoKichijojiBakery(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const cream = wc(CREAM_STUCCO);
  const cedar = wc(CEDAR_NATURAL);
  const hinoki = wc(HINOKI_LIGHT);
  const seamRoof = wc(rgb('#4d5e6b'));
  const stripeA = wc(BAKERY_STRIPE);
  const stripeB = wc(PLASTER_CRISP);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.paving), 0, 0.01);

  const wu0 = u0 + 0.018;
  const wu1 = u1 - 0.048;
  const wv0 = v0 + 0.018;
  const wv1 = v1 - 0.052;
  const mw = wu1 - wu0;
  const md = wv1 - wv0;

  // 2-story warm cream stucco bakery & residence
  const yTop = windowedBlock(
    f,
    wu0,
    wv0,
    wu1,
    wv1,
    0.012,
    2,
    {
      wall: cream,
      trim: cedar,
      roof: seamRoof,
      lit,
      boarded,
      shop: true,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
      bands: false,
    },
    seed
  );

  // Natural cedar timber storefront frame wrapping front (+v) and corner (+u)
  const gH = FLOOR_H * 1.45;
  f.box(s, (wu0 + wu1) * 0.5, 0.012 + gH, wv1 + 0.008, mw + 0.016, 0.018, 0.012, cedar);
  f.box(s, wu1 + 0.008, 0.012 + gH, (wv0 + wv1) * 0.5, 0.012, 0.018, md + 0.016, cedar);
  for (const pu of [wu0 + 0.01, wu1 - 0.01]) {
    f.box(s, pu, 0.012, wv1 + 0.008, 0.016, gH, 0.012, hinoki);
  }

  // Luminous warm corner bakery display vitrine
  f.box(
    f.b.g,
    (wu0 + wu1) * 0.5,
    0.036,
    wv1 + 0.007,
    mw * 0.72,
    gH * 0.58,
    0.006,
    dayGlassTint(GALLERY_GLASS, AMBER_LIT, on, 0.14),
    { e: on ? 0.158 : 0 }
  );

  // Crisp striped bakery cloth awnings on street front (+v) & corner (+u)
  stripedAwning(f, 0, wu0 + 0.018, wu1 - 0.018, wv1 + 0.004, 0.012 + gH - 0.004, 0.044, stripeA, stripeB, 0.022);
  stripedAwning(f, 1, wv0 + 0.03, wv1 - 0.02, wu1 + 0.004, 0.012 + gH - 0.004, 0.038, stripeA, stripeB, 0.020);

  // Sloped standing-seam mono-pitch roof (sloping cleanly up from back -v to front +v)
  const rY = yTop + 0.004;
  const rH = Math.min(0.080, Math.min(w, d) * 0.10);
  const ov = 0.020;
  const eu0 = wu0 - ov;
  const eu1 = wu1 + ov;
  const ev0 = wv0 - ov;
  const ev1 = wv1 + ov;
  const th = 0.016;

  // Front clerestory wall & side triangular infill walls (zero degenerate triangles)
  f.quad(s, [wu0, rY, wv1], [wu1, rY, wv1], [wu1, rY + rH, wv1], [wu0, rY + rH, wv1], cream);
  f.tri(s, [wu0, rY, wv0], [wu0, rY, wv1], [wu0, rY + rH, wv1], shade(cream, 0.92));
  f.tri(s, [wu1, rY, wv1], [wu1, rY, wv0], [wu1, rY + rH, wv1], shade(cream, 0.96));

  // Sloped standing-seam roof deck & fascia edges
  const yBackTop = rY + th;
  const yFrontTop = rY + rH + th;
  f.quad(met, [eu0, yFrontTop, ev1], [eu1, yFrontTop, ev1], [eu1, yBackTop, ev0], [eu0, yBackTop, ev0], seamRoof);
  f.quad(met, [eu0, rY + rH, ev1], [eu1, rY + rH, ev1], [eu1, yFrontTop, ev1], [eu0, yFrontTop, ev1], shade(seamRoof, 0.85));
  f.quad(met, [eu1, rY, ev0], [eu0, rY, ev0], [eu0, yBackTop, ev0], [eu1, yBackTop, ev0], shade(seamRoof, 0.85));
  f.quad(met, [eu0, rY, ev0], [eu0, rY + rH, ev1], [eu0, yFrontTop, ev1], [eu0, yBackTop, ev0], shade(seamRoof, 0.9));
  f.quad(met, [eu1, rY + rH, ev1], [eu1, rY, ev0], [eu1, yBackTop, ev0], [eu1, yFrontTop, ev1], shade(seamRoof, 0.9));

  // Crisp standing-seam roof ribs (near detail)
  detail(f, () => {
    const ribs = Math.max(4, Math.min(8, Math.round(mw / 0.11)));
    for (let i = 0; i < ribs; i++) {
      const ru = eu0 + 0.03 + ((eu1 - eu0 - 0.06) * i) / (ribs - 1);
      emitStrut(f, met, [ru, yBackTop + 0.006, ev0 + 0.01], [ru, yFrontTop + 0.006, ev1 - 0.01], 0.004, shade(seamRoof, 1.18));
    }
  });
  tokyoStreet(lot, 'sign');
}

/** 3. Asakusa Kawara-Roof Shop House: two-tier traditional tile eaves, crimson noren awning & glowing chochin paper lantern. */
export function buildTokyoAsakusaShopHouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const plaster = wc(PLASTER_CRISP);
  const cedar = wc(CEDAR_NATURAL);
  const darkWood = wc(CHARRED_CEDAR);
  const kawara = wc(KAWARA_SLATE);
  const crimson = wc(CRIMSON_NOREN);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[0]), 0, 0.01);

  const wu0 = u0 + 0.018;
  const wu1 = u1 - 0.018;
  const wv0 = v0 + 0.018;
  const wv1 = v1 - 0.056;
  const mw = wu1 - wu0;

  // Ground shop story
  const y1 = windowedBlock(
    f,
    wu0,
    wv0,
    wu1,
    wv1,
    0.012,
    1,
    {
      wall: darkWood,
      trim: cedar,
      roof: kawara,
      lit,
      boarded,
      shop: true,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed
  );

  // Warm shoji shopfront glazing
  f.box(
    f.b.g,
    0,
    0.026,
    wv1 + 0.007,
    mw * 0.68,
    FLOOR_H * 0.72,
    0.006,
    dayGlassTint(P.winDay, AMBER_LIT, on, 0.14),
    { e: on ? 0.158 : 0 }
  );

  // Lower tier projecting kawara hisashi eave skirt wrapping front and sides
  awning(f, 0, wu0 - 0.012, wu1 + 0.012, wv1 + 0.002, y1 + 0.002, 0.048, kawara, 0.020);
  awning(f, 1, wv0 + 0.01, wv1 - 0.01, wu1 + 0.002, y1 + 0.002, 0.024, kawara, 0.014);
  awning(f, 3, wv0 + 0.01, wv1 - 0.01, wu0 - 0.002, y1 + 0.002, 0.024, kawara, 0.014);

  // Crimson noren split curtain hanging under front hisashi eave
  const norenCount = 3;
  for (let i = 0; i < norenCount; i++) {
    const nu = wu0 + mw * (0.24 + i * 0.26);
    f.box(s, nu, y1 - 0.036, wv1 + 0.042, mw * 0.20, 0.030, 0.006, shade(crimson, i === 1 ? 1.04 : 0.94));
  }

  // Signature Asakusa large glowing red/amber paper lantern at entrance
  const lanU = wu1 - mw * 0.18;
  if (on) {
    f.cyl(f.b.e, lanU, y1 - 0.052, wv1 + 0.036, 0.020, 0.042, AMBER_LIT, 8, 0.018, crimson, 1.38);
  } else {
    f.cyl(s, lanU, y1 - 0.052, wv1 + 0.036, 0.020, 0.042, crimson, 8, 0.018, darkWood);
  }
  f.cyl(s, lanU, y1 - 0.056, wv1 + 0.036, 0.013, 0.004, darkWood, 8);
  f.cyl(s, lanU, y1 - 0.009, wv1 + 0.036, 0.013, 0.004, darkWood, 8);

  // Upper 2nd floor white plaster + timber trim + steep second-tier hip-gable kawara roof
  const ins = 0.022;
  const y2 = windowedBlock(
    f,
    wu0 + ins,
    wv0 + ins,
    wu1 - ins,
    wv1 - ins,
    y1 + 0.006,
    1,
    {
      wall: plaster,
      trim: darkWood,
      roof: kawara,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed + 37
  );

  f.rbox(s, wu0 + ins - 0.012, wv0 + ins - 0.012, wu1 - ins + 0.012, wv1 - ins + 0.012, y2 + 0.004, 0.011, cedar);
  pitchedRoof(f, wu0 + ins, wv0 + ins, wu1 - ins, wv1 - ins, y2 + 0.019, Math.min(0.075, w * 0.095), kawara, {
    kind: 'hip',
    ridgeU: true,
    overhang: 0.026,
    trim: darkWood,
    lit: boarded ? 0 : lit,
    seed: seed + 41,
  });
  tokyoStreet(lot, 'lantern');
}

/** 4. Nakameguro Riverfront Concrete-and-Wood House: board-formed concrete cube, recessed cedar terrace & crisp roof deck. */
export function buildTokyoNakameguroHouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const conc = wc(BOARD_CONCRETE);
  const concDark = shade(conc, 0.86);
  const cedar = wc(CEDAR_NATURAL);
  const hinoki = wc(HINOKI_LIGHT);
  const glass = wc(GALLERY_GLASS);
  const turf = wc(GARDEN_TURF);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);

  const wu0 = u0 + 0.022;
  const wu1 = u1 - 0.022;
  const wv0 = v0 + 0.022;
  const wv1 = v1 - 0.024;
  const mw = wu1 - wu0;
  const md = wv1 - wv0;

  // Clean concrete ground floor cube
  const y1 = windowedBlock(
    f,
    wu0,
    wv0,
    wu1,
    wv1,
    0.012,
    1,
    {
      wall: conc,
      trim: concDark,
      roof: ROOF_MEMBRANE,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed
  );

  // Recessed warm cedar entrance alcove on front (+v)
  f.box(s, wu0 + mw * 0.28, 0.014, wv1 + 0.005, mw * 0.34, FLOOR_H * 0.92, 0.006, cedar);
  f.box(
    f.b.g,
    wu1 - mw * 0.28,
    0.022,
    wv1 + 0.006,
    mw * 0.36,
    FLOOR_H * 0.72,
    0.006,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    { e: on ? 0.62 : 0 }
  );

  // Upper level stepped back along front (+v) to carve out a recessed warm cedar terrace!
  const terD = Math.max(0.10, md * 0.30);
  const upperV1 = wv1 - terD;
  const y2 = windowedBlock(
    f,
    wu0,
    wv0,
    wu1,
    upperV1,
    y1 + 0.004,
    2,
    {
      wall: conc,
      trim: concDark,
      roof: ROOF_MEMBRANE,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed + 19
  );

  // Warm cedar terrace deck + architectural concrete framing fins on +u/-u edges + glass balustrade
  f.rbox(s, wu0 + 0.022, upperV1 + 0.006, wu1 - 0.022, wv1 - 0.018, y1 + 0.004, 0.010, hinoki);
  // Side architectural concrete portal cheeks framing the recessed cedar terrace
  f.rbox(s, wu0, upperV1 + 0.004, wu0 + 0.020, wv1, y1 + 0.004, FLOOR_H * 1.15, conc);
  f.rbox(s, wu1 - 0.020, upperV1 + 0.004, wu1, wv1, y1 + 0.004, FLOOR_H * 1.15, conc);
  // Crisp glass terrace railing along street front (+v)
  f.rbox(
    f.b.g,
    wu0 + 0.024,
    wv1 - 0.014,
    wu1 - 0.024,
    wv1 - 0.006,
    y1 + 0.016,
    0.036,
    dayGlassTint(glass, COOL_LIT, on, 0.12),
    { e: 0 }
  );

  // Crisp 5th-facade roof deck with framed planter box & clean parapet
  framedRoofCap(f, wu0, wv0, wu1, upperV1, y2, 0.022, 0.018, conc, ROOF_MEMBRANE);
  if (mw > 0.32 && upperV1 - wv0 > 0.24) {
    framedGreenDeck(f, wu0 + 0.04, wv0 + 0.04, wu0 + mw * 0.48, upperV1 - 0.04, y2 + 0.006, 0.020, conc, turf);
  }
  tokyoStreet(lot, 'sign');
}

// ================================================================== MEDIUM DENSITY (D2, 6)

/** 5. Roppongi Louvered Glass Art Gallery: crisp white steel frame, vertical aluminum louvers & cantilevered upper gallery box. */
export function buildTokyoRoppongiGallery(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const white = wc(GALLERY_WHITE);
  const silver = wc(ALUMINUM_SILVER);
  const glass = wc(GALLERY_GLASS);
  const darkSteel = wc(rgb('#424b57'));

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);

  const scaleH = Math.min(1.25, Math.max(0.95, heightScale));
  const lowerH = 0.24 * scaleH;
  const upperH = 0.28 * scaleH;

  // Recessed lower glazed gallery base
  const lHw = w * 0.38;
  const lHd = d * 0.36;
  const yMid = emitCurtainRingStack(
    f,
    () => rectRing(-lHw, -lHd, lHw, lHd),
    0.012,
    lowerH,
    3,
    darkSteel,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    white,
    true
  );

  // Crisp cantilevered upper gallery box shifting forward (+v) and wider along u (strictly inside [u0,u1]x[v0,v1])
  const uU0 = Math.max(u0 + 0.012, -w * 0.46);
  const uU1 = Math.min(u1 - 0.012, w * 0.46);
  const uV0 = Math.max(v0 + 0.014, -d * 0.38);
  const uV1 = Math.min(v1 - 0.014, d * 0.46);
  const slabY = yMid + 0.004;
  f.rbox(s, uU0, uV0, uU1, uV1, slabY, 0.022, white);

  // Upper gallery curtain-wall core slightly inset behind vertical aluminum louvers
  const coreU0 = uU0 + 0.020;
  const coreU1 = uU1 - 0.020;
  const coreV0 = uV0 + 0.020;
  const coreV1 = uV1 - 0.020;
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(coreU0, coreV0, coreU1, coreV1),
    slabY + 0.026,
    upperH,
    3,
    white,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed + 19,
    white,
    true
  );

  // Vertical architectural aluminum louver blades wrapping the cantilevered upper box (near detail -> zero far-LOD shimmer)
  detail(f, () => {
    const louverH = yTop - (slabY + 0.026);
    const frontCount = Math.max(6, Math.min(14, Math.round((coreU1 - coreU0) / 0.08)));
    for (let i = 0; i < frontCount; i++) {
      const lu = coreU0 + ((coreU1 - coreU0) * i) / (frontCount - 1);
      f.box(met, lu, slabY + 0.026, coreV1 + 0.011, 0.008, louverH, 0.014, silver);
      f.box(met, lu, slabY + 0.026, coreV0 - 0.011, 0.008, louverH, 0.014, silver);
    }
    const sideCount = Math.max(4, Math.min(10, Math.round((coreV1 - coreV0) / 0.10)));
    for (let i = 0; i < sideCount; i++) {
      const lv = coreV0 + ((coreV1 - coreV0) * i) / (sideCount - 1);
      f.box(met, coreU1 + 0.011, slabY + 0.026, lv, 0.014, louverH, 0.008, silver);
      f.box(met, coreU0 - 0.011, slabY + 0.026, lv, 0.014, louverH, 0.008, silver);
    }
  });

  // Crisp overhanging gallery roof canopy + framed skylight monitor
  const roofCapY = yTop + 0.004;
  f.rbox(s, uU0, uV0, uU1, uV1, roofCapY, 0.022, white);
  framedRoofCap(f, uU0 + 0.008, uV0 + 0.008, uU1 - 0.008, uV1 - 0.008, roofCapY + 0.022, 0.018, 0.016, white, ROOF_MEMBRANE);

  // Gallery rooftop glazed skylight lantern capped with opaque non-emissive roof slab
  const skW = (coreU1 - coreU0) * 0.46;
  const skD = (coreV1 - coreV0) * 0.36;
  const skU = (coreU0 + coreU1) * 0.5;
  const skV = (coreV0 + coreV1) * 0.5;
  const skY0 = roofCapY + 0.032;
  const skH = 0.036;
  const skRing = rectRing(skU - skW * 0.5, skV - skD * 0.5, skU + skW * 0.5, skV + skD * 0.5);
  emitLoft(
    f,
    f.b.g,
    skRing,
    skRing,
    skY0,
    skY0 + skH,
    dayGlassTint(glass, COOL_LIT, on, 0.14),
    white,
    on ? 0.155 : 0,
    true
  );
  f.box(s, skU, skY0 + skH + 0.002, skV, skW + 0.010, 0.008, skD + 0.010, white);
  tokyoStreet(lot, 'sign');
}

/** 6. Harajuku Faceted Timber-and-Glass Flagship: Kengo Kuma inspired interlocking cedar lattice wrapping luminous glass boutique. */
export function buildTokyoHarajukuFlagship(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const cedar = wc(CEDAR_NATURAL);
  const hinoki = wc(HINOKI_LIGHT);
  const darkWood = wc(CHARRED_CEDAR);
  const glass = wc(rgb('#78b1cf'));
  const stone = wc(PLASTER_CRISP);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[1]), 0, 0.01);

  const scaleH = Math.min(1.26, Math.max(0.95, heightScale));
  const totalH = 0.54 * scaleH;
  const hw = w * 0.39;
  const hd = d * 0.37;

  // Faceted chamfered glass boutique core
  const ch = Math.min(hw, hd) * 0.22;
  const yTop = emitCurtainRingStack(
    f,
    (t) => chamferedRectRing(hw * (1 - t * 0.06), hd * (1 - t * 0.06), ch),
    0.012,
    totalH,
    5,
    darkWood,
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed,
    stone,
    false
  );

  // Interlocking Kengo Kuma cedar timber diagrid & vertical/horizontal fins outside the chamfered core (near detail)
  detail(f, () => {
    const offV = hd + 0.018;
    const offU = hw + 0.018;
    const cols = 5;
    for (let i = 0; i < cols; i++) {
      const frac = -0.78 + (1.56 * i) / (cols - 1);
      f.box(s, frac * hw, 0.014, offV, 0.011, totalH + 0.02, 0.011, i % 2 === 0 ? hinoki : cedar);
      f.box(s, offU, 0.014, frac * hd, 0.011, totalH + 0.02, 0.011, i % 2 === 0 ? hinoki : cedar);
      f.box(s, -offU, 0.014, frac * hd, 0.011, totalH + 0.02, 0.011, cedar);
    }
    const rows = 4;
    for (let r = 0; r < rows; r++) {
      const ry = 0.07 + ((totalH - 0.08) * r) / (rows - 1);
      f.box(s, 0, ry, offV + 0.014, hw * 1.72, 0.011, 0.011, cedar);
      f.box(s, offU + 0.014, ry, 0, 0.011, 0.011, hd * 1.72, cedar);
    }
    // Sculptural diagonal interlocking timber struts on street facade (+v) — parallel pairs on staggered depth planes (zero overlap!)
    const diagZ1 = offV + 0.024;
    const diagZ2 = offV + 0.032;
    emitStrut(f, s, [-hw * 0.80, 0.03, diagZ1], [hw * 0.35, totalH * 0.65, diagZ1], 0.006, hinoki);
    emitStrut(f, s, [-hw * 0.55, totalH * 0.38, diagZ1], [hw * 0.78, totalH, diagZ1], 0.006, cedar);
    emitStrut(f, s, [hw * 0.80, 0.03, diagZ2], [-hw * 0.35, totalH * 0.65, diagZ2], 0.006, hinoki);
    emitStrut(f, s, [hw * 0.55, totalH * 0.38, diagZ2], [-hw * 0.78, totalH, diagZ2], 0.006, cedar);
  });

  // Cantilevered sculptural timber-trellis crown & framed roof cap
  const topHw = hw * 0.94;
  const topHd = hd * 0.94;
  framedRoofCap(f, -topHw, -topHd, topHw, topHd, yTop, 0.024, 0.018, hinoki, ROOF_MEMBRANE);
  f.box(s, 0, yTop + 0.030, 0, hw * 2.02, 0.014, hd * 2.02, hinoki, { noBottom: false });
  tokyoStreet(lot, 'sign');
}

/** 7. Ebisu Garden Red-Brick Residence: European-inspired Tokyo red-brick mid-rise, stone quoins, pitched slate roof & clock gable. */
export function buildTokyoEbisuBrickBlock(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const brick = wc(EBISU_BRICK);
  const stone = wc(EBISU_STONE);
  const slate = wc(EBISU_SLATE);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.paving), 0, 0.01);

  const wu0 = u0 + 0.020;
  const wu1 = u1 - 0.020;
  const wv0 = v0 + 0.020;
  const wv1 = v1 - 0.022;
  const floors = Math.max(4, Math.min(6, Math.round(4.4 * Math.min(1.25, heightScale))));

  const yTop = windowedBlock(
    f,
    wu0,
    wv0,
    wu1,
    wv1,
    0.012,
    floors,
    {
      wall: brick,
      trim: stone,
      roof: slate,
      lit,
      boarded,
      shop: true,
      office: false,
      parapet: false,
      cornice: true,
      clutter: false,
      entrance: false,
    },
    seed
  );

  // Crisp limestone corner quoins (offset 0.008 past brick walls to prevent coplanar overlap)
  const qFloors = floors * 2;
  const qStep = (yTop - 0.06) / qFloors;
  const corners: Array<[number, number]> = [
    [wu0 - 0.004, wv0 - 0.004],
    [wu1 + 0.004, wv0 - 0.004],
    [wu0 - 0.004, wv1 + 0.004],
    [wu1 + 0.004, wv1 + 0.004],
  ];
  detail(f, () => {
    for (const [cu, cv] of corners) {
      for (let i = 0; i < qFloors; i += 2) {
        f.box(s, cu, 0.045 + i * qStep, cv, 0.022, qStep * 0.72, 0.022, stone);
      }
    }
  });

  // Steep European-Tokyo pitched slate roof (kept in far LOD!)
  const roofH = Math.min(0.16, Math.min(w, d) * 0.18);
  pitchedRoof(f, wu0, wv0, wu1, wv1, yTop + 0.006, roofH, slate, {
    kind: 'hip',
    ridgeU: true,
    overhang: 0.018,
    trim: stone,
    lit: boarded ? 0 : lit,
    seed: seed + 17,
  });

  // Signature Ebisu central limestone clock-gable dormer projecting cleanly at front (+v)
  const gabW = Math.min(0.20, (wu1 - wu0) * 0.34);
  const gabD = 0.055;
  const gabH = Math.min(0.11, roofH * 0.85);
  const gabV1 = wv1 + 0.004;
  const gabV0 = gabV1 - gabD;
  f.rbox(s, -gabW * 0.5, gabV0, gabW * 0.5, gabV1, yTop + 0.006, gabH, stone);
  f.tri(s, [-gabW * 0.56, yTop + 0.006 + gabH, gabV1], [gabW * 0.56, yTop + 0.006 + gabH, gabV1], [0, yTop + 0.006 + gabH + 0.048, gabV1], stone);
  f.tri(s, [gabW * 0.56, yTop + 0.006 + gabH, gabV0], [-gabW * 0.56, yTop + 0.006 + gabH, gabV0], [0, yTop + 0.006 + gabH + 0.048, gabV0], shade(stone, 0.9));
  f.quad(
    s,
    [-gabW * 0.56, yTop + 0.006 + gabH, gabV0],
    [-gabW * 0.56, yTop + 0.006 + gabH, gabV1],
    [0, yTop + 0.006 + gabH + 0.048, gabV1],
    [0, yTop + 0.006 + gabH + 0.048, gabV0],
    slate
  );
  f.quad(
    s,
    [gabW * 0.56, yTop + 0.006 + gabH, gabV1],
    [gabW * 0.56, yTop + 0.006 + gabH, gabV0],
    [0, yTop + 0.006 + gabH + 0.048, gabV0],
    [0, yTop + 0.006 + gabH + 0.048, gabV1],
    shade(slate, 0.9)
  );
  clockFace(f, 0, gabV1 + 0.003, 0, 1, yTop + 0.006 + gabH * 0.56, Math.min(0.032, gabW * 0.24), on);
  tokyoStreet(lot, 'sign');
}

/** 8. Ueno Brutalist-Concrete Cantilever Hall: Maekawa / Le Corbusier bold cantilevered concrete upper volume over piloti gallery. */
export function buildTokyoUenoCultureBlock(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const conc = wc(BRUTAL_CONCRETE);
  const concLight = wc(BOARD_CONCRETE);
  const darkSteel = wc(rgb('#424a54'));
  const glass = wc(rgb('#5c89a6'));

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[0]), 0, 0.01);

  const scaleH = Math.min(1.25, Math.max(0.95, heightScale));
  const pilotiH = 0.17 * scaleH;
  const upperH = 0.34 * scaleH;

  // Recessed dark-framed glazed lobby core tucked inside monumental piloti columns
  const coreHw = w * 0.30;
  const coreHd = d * 0.28;
  emitCurtainRingStack(
    f,
    () => rectRing(-coreHw, -coreHd, coreHw, coreHd),
    0.012,
    pilotiH - 0.016,
    2,
    darkSteel,
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed,
    conc,
    false
  );

  // Monumental sculptural brutalist piloti columns supporting the cantilevered hall
  const colU = Math.min(u1 - 0.055, w * 0.41);
  const colV = Math.min(v1 - 0.055, d * 0.39);
  const colCoords: Array<[number, number]> = [
    [-colU, -colV],
    [0, -colV],
    [colU, -colV],
    [-colU, colV],
    [0, colV],
    [colU, colV],
  ];
  for (const [cu, cv] of colCoords) {
    f.box(s, cu, 0.012, cv, 0.044, pilotiH, 0.044, conc);
  }

  // Deep overhanging transfer girder slab + dramatic cantilevered concrete exhibition hall
  const hallU0 = Math.max(u0 + 0.012, -w * 0.47);
  const hallU1 = Math.min(u1 - 0.012, w * 0.47);
  const hallV0 = Math.max(v0 + 0.012, -d * 0.45);
  const hallV1 = Math.min(v1 - 0.012, d * 0.47);
  const slabY = 0.012 + pilotiH + 0.003;
  f.rbox(s, hallU0, hallV0, hallU1, hallV1, slabY, 0.032, concLight);

  // Brutalist upper concrete mass with deep recessed horizontal ribbon gallery windows
  const massY = slabY + 0.035;
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(hallU0 + 0.008, hallV0 + 0.008, hallU1 - 0.008, hallV1 - 0.008),
    massY,
    upperH,
    3,
    conc,
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed + 29,
    concLight,
    true
  );

  // Bold vertical sculptural brutalist concrete fins along the cantilevered facade
  const finCount = 5;
  const fSpanU = hallU1 - hallU0 - 0.04;
  for (let i = 0; i < finCount; i++) {
    const fu = hallU0 + 0.02 + (fSpanU * i) / (finCount - 1);
    f.box(s, fu, massY, hallV1 + 0.004, 0.022, yTop - massY, 0.018, concLight);
    f.box(s, fu, massY, hallV0 - 0.004, 0.022, yTop - massY, 0.018, concLight);
  }

  // Sculptural concrete deep cornice parapet & rooftop clerestory light-scoop monitor (far LOD)
  const parTop = framedRoofCap(f, hallU0, hallV0, hallU1, hallV1, yTop, 0.036, 0.024, concLight, ROOF_MEMBRANE);
  const monW = (hallU1 - hallU0) * 0.56;
  const monD = (hallV1 - hallV0) * 0.34;
  f.box(s, 0, parTop - 0.022, -0.02, monW, 0.068, monD, conc, { top: concLight });
  f.box(
    f.b.g,
    0,
    parTop - 0.010,
    -0.02 + monD * 0.5 + 0.005,
    monW * 0.84,
    0.040,
    0.006,
    dayGlassTint(glass, COOL_LIT, on, 0.14),
    { e: on ? 0.158 : 0 }
  );
  tokyoStreet(lot, 'sign');
}

/** 9. Shimbashi Vertical-Sign Mid-Rise Office: compact tiled Tokyo office block, stacked balconies, penthouse & vertical neon blade sign. */
export function buildTokyoShimbashiOffice(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const tile = wc(SHIMBASHI_TILE);
  const trim = wc(rgb('#787570'));
  const steel = wc(rgb('#434b56'));
  const glass = wc(rgb('#5c8aa8'));
  const neonCol = NEON_PALETTE[Math.abs(seed) % NEON_PALETTE.length];

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[1]), 0, 0.01);

  const floors = Math.max(5, Math.min(7, Math.round(5.2 * Math.min(1.25, heightScale))));
  const wu0 = u0 + 0.018;
  const wu1 = u1 - Math.max(0.072, w * 0.14); // room on +u for vertical neon blade sign
  const wv0 = v0 + 0.020;
  const wv1 = v1 - 0.052; // room on +v for stacked balconies
  const mw = wu1 - wu0;

  const yTop = windowedBlock(
    f,
    wu0,
    wv0,
    wu1,
    wv1,
    0.012,
    floors,
    {
      wall: tile,
      trim,
      roof: ROOF_MEMBRANE,
      lit,
      boarded,
      shop: true,
      office: true,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed
  );

  // Stacked Tokyo street-side balconies along +v (cleanly offset past wall)
  const gH = FLOOR_H * 1.5;
  for (let fl = 1; fl < floors; fl++) {
    const by = 0.012 + gH + (fl - 1) * FLOOR_H;
    f.box(s, (wu0 + wu1) * 0.5, by, wv1 + 0.022, mw * 0.84, 0.012, 0.032, shade(tile, 0.9));
    f.box(
      f.b.g,
      (wu0 + wu1) * 0.5,
      by + 0.015,
      wv1 + 0.036,
      mw * 0.80,
      0.030,
      0.005,
      dayGlassTint(glass, COOL_LIT, on, 0.12),
      { e: 0 }
    );
  }

  // Iconic Shimbashi projecting vertical neon blade sign mounted on +u flank
  const signU = wu1 + 0.030;
  const signV = wv1 - 0.04;
  const signY0 = 0.012 + gH;
  const signH = Math.max(0.24, yTop - signY0 - 0.02);
  // Steel mounting brackets
  f.box(met, wu1 + 0.012, signY0 + 0.03, signV, 0.020, 0.010, 0.010, steel);
  f.box(met, wu1 + 0.012, signY0 + signH - 0.03, signV, 0.020, 0.010, 0.010, steel);
  // Blade sign housing
  f.box(met, signU, signY0, signV, 0.028, signH, 0.044, steel);
  // Glowing neon panels on both wide sides of the blade (strictly gated by `on`)
  if (on) {
    f.box(f.b.e, signU, signY0 + 0.014, signV + 0.026, 0.020, signH - 0.028, 0.005, neonCol, { e: 1.35 });
    f.box(f.b.e, signU, signY0 + 0.014, signV - 0.026, 0.020, signH - 0.028, 0.005, neonCol, { e: 1.35 });
  } else {
    f.box(s, signU, signY0 + 0.014, signV + 0.026, 0.020, signH - 0.028, 0.005, shade(tile, 0.85));
    f.box(s, signU, signY0 + 0.014, signV - 0.026, 0.020, signH - 0.028, 0.005, shade(tile, 0.85));
  }

  // Articulated 5th-facade roof + recessed mechanical penthouse
  framedRoofCap(f, wu0, wv0, wu1, wv1, yTop, 0.024, 0.018, tile, ROOF_MEMBRANE);
  const phU0 = wu0 + mw * 0.14;
  const phU1 = wu1 - mw * 0.14;
  const phV0 = wv0 + 0.05;
  const phV1 = wv0 + (wv1 - wv0) * 0.52;
  f.rbox(s, phU0, phV0, phU1, phV1, yTop + 0.012, 0.072, shade(tile, 0.92), { top: trim });
  tokyoStreet(lot, 'sign');
}

/** 10. Jiyugaoka Stepped-Balcony Boutique Block: crisp white plaster stepped terraces, glass railings & framed rooftop planters. */
export function buildTokyoJiyugaokaTerrace(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, d, heightScale, boarded, on, lit, wc, seed } = m;

  const white = wc(JIYU_WHITE);
  const warmGray = wc(rgb('#c4bfb6'));
  const glass = wc(rgb('#78b0ce'));
  const turf = wc(GARDEN_TURF);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.paving), 0, 0.01);

  const wu0 = u0 + 0.020;
  const wu1 = u1 - 0.020;
  const wv0 = v0 + 0.020;
  const wv1 = v1 - 0.020;
  const stepD = Math.max(0.085, d * 0.16);
  const scaleH = Math.min(1.22, Math.max(0.95, heightScale));

  // Tier 1: Boutique ground + 2nd floor
  const y1 = windowedBlock(
    f,
    wu0,
    wv0,
    wu1,
    wv1,
    0.012,
    2,
    {
      wall: white,
      trim: warmGray,
      roof: ROOF_MEMBRANE,
      lit,
      boarded,
      shop: true,
      office: false,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed
  );

  // Tier 2: Stepped back along +v with landscaped glass-railed terrace
  const v2 = wv1 - stepD;
  const y2 = windowedBlock(
    f,
    wu0 + 0.016,
    wv0,
    wu1 - 0.016,
    v2,
    y1 + 0.004,
    2,
    {
      wall: white,
      trim: warmGray,
      roof: ROOF_MEMBRANE,
      lit,
      boarded,
      office: false,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed + 23
  );
  // Tier 1 front terrace framed planter & glass railing
  framedGreenDeck(f, wu0 + 0.016, v2 + 0.010, wu1 - 0.016, wv1 - 0.016, y1, 0.018, white, turf);
  f.rbox(
    f.b.g,
    wu0 + 0.016,
    wv1 - 0.010,
    wu1 - 0.016,
    wv1 - 0.004,
    y1 + 0.005,
    0.036,
    dayGlassTint(glass, COOL_LIT, on, 0.12),
    { e: 0 }
  );

  // Tier 3: Top boutique penthouse stepped further back
  const v3 = Math.max(wv0 + 0.18, v2 - stepD);
  const t3Floors = scaleH > 1.12 ? 2 : 1;
  const y3 = windowedBlock(
    f,
    wu0 + 0.036,
    wv0 + 0.012,
    wu1 - 0.036,
    v3,
    y2 + 0.004,
    t3Floors,
    {
      wall: white,
      trim: warmGray,
      roof: ROOF_MEMBRANE,
      lit,
      boarded,
      office: false,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
    },
    seed + 47
  );
  // Tier 2 front terrace planter & glass railing
  if (v2 - v3 > 0.05) {
    framedGreenDeck(f, wu0 + 0.036, v3 + 0.010, wu1 - 0.036, v2 - 0.016, y2, 0.018, white, turf);
    f.rbox(
      f.b.g,
      wu0 + 0.036,
      v2 - 0.010,
      wu1 - 0.036,
      v2 - 0.004,
      y2 + 0.005,
      0.034,
      dayGlassTint(glass, COOL_LIT, on, 0.12),
      { e: 0 }
    );
  }

  // Top roof framed garden deck
  framedGreenDeck(f, wu0 + 0.036, wv0 + 0.012, wu1 - 0.036, v3, y3, 0.022, white, turf);
  tokyoStreet(lot, 'sign');
}

// ================================================================== HIGH DENSITY (D3 — REAL TOKYO SKYSCRAPERS, 10)

/** 11. Toranomon Hills Station Tower: flared terraced glass monolith with dramatic recessed mid-height framed green sky-plaza notch. */
export function buildTokyoToranomonStation(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const frame = wc(TORANOMON_FRAME);
  const glass = wc(TORANOMON_GLASS);
  const turf = wc(GARDEN_TURF);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  const podH = 0.075;
  f.rbox(s, u0 + 0.006, v0 + 0.006, u1 - 0.006, v1 - 0.006, 0.012, podH, shade(frame, 0.88), { top: frame });

  const totalH = Math.max(1.52, 1.85 * heightScale);
  const hw = w * 0.42;
  const hd = d * 0.37;
  const yStart = 0.012 + podH + 0.004;

  // Lower flared monolith shaft (widens slightly upward like OMA's iconic Toranomon profile!)
  const lowH = totalH * 0.44;
  const yLowTop = emitCurtainRingStack(
    f,
    (t) => chamferedRectRing(hw * (0.90 + 0.10 * t), hd * (0.90 + 0.10 * t), Math.min(hw, hd) * 0.14),
    yStart,
    lowH,
    Math.max(6, Math.round(7 * heightScale)),
    frame,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    frame,
    true
  );

  // Dramatic recessed mid-height framed green sky-plaza notch!
  const notchH = Math.max(0.11, totalH * 0.10);
  const nY0 = yLowTop + 0.004;
  // Recessed core behind the open green sky-terrace
  const coreHw = hw * 0.72;
  const coreHd = hd * 0.56;
  emitCurtainRingStack(
    f,
    () => rectRing(-coreHw, -hd * 0.90, coreHw, coreHd - hd * 0.34),
    nY0,
    notchH,
    2,
    shade(frame, 0.84),
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed + 19,
    frame,
    false
  );
  // Crisp white-parapet green sky-garden projecting at the front (+v) of the notch
  framedGreenDeck(f, -hw * 0.88, coreHd - hd * 0.30, hw * 0.88, hd * 0.88, yLowTop, 0.022, frame, turf);
  // Corner structural diagonal V-columns supporting the upper shaft across the sky-plaza
  emitStrut(f, met, [-hw * 0.82, nY0 + 0.01, hd * 0.82], [-hw * 0.68, nY0 + notchH + 0.02, hd * 0.78], 0.014, frame);
  emitStrut(f, met, [hw * 0.82, nY0 + 0.01, hd * 0.82], [hw * 0.68, nY0 + notchH + 0.02, hd * 0.78], 0.014, frame);

  // Upper flared crown monolith tapering cleanly back at top (residential/hotel upper tiers -> warm night mix)
  const upY0 = nY0 + notchH + 0.018;
  const upH = totalH * 0.44;
  const yTop = emitCurtainRingStack(
    f,
    (t) => chamferedRectRing(hw * (1.0 - 0.14 * t), hd * (0.98 - 0.12 * t), Math.min(hw, hd) * 0.14),
    upY0,
    upH,
    Math.max(7, Math.round(8 * heightScale)),
    frame,
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed + 41,
    frame,
    false
  );

  // Top framed crown deck + sculpted diagonal crown lantern
  const topHw = hw * 0.86;
  const topHd = hd * 0.86;
  const capTop = framedRoofCap(f, -topHw, -topHd, topHw, topHd, yTop, 0.032, 0.020, frame, ROOF_MEMBRANE);
  emitLoft(
    f,
    f.b.g,
    rectRing(-topHw * 0.62, -topHd * 0.56, topHw * 0.62, topHd * 0.56),
    rectRing(-topHw * 0.52, -topHd * 0.46, topHw * 0.52, topHd * 0.46),
    capTop + 0.002,
    capTop + 0.068,
    dayGlassTint(glass, COOL_LIT, on, 0.14),
    frame,
    on ? 0.160 : 0,
    true
  );
  emitSpireBeacon(f, 0, 0, capTop + 0.072, 0.009, 0.024, on, RED_BEACON);
}

/** 12. Tokyo Midtown Yaesu: crystalline silver-white-mullion glass tower, stepped upper setback terrace & glowing mechanical crown. */
export function buildTokyoMidtownYaesu(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const silver = wc(YAESU_SILVER);
  const glass = wc(YAESU_GLASS);
  const turf = wc(GARDEN_TURF);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  // Crisp 2-level Yaesu transit podium
  const podH = 0.088;
  f.rbox(s, u0 + 0.006, v0 + 0.006, u1 - 0.006, v1 - 0.006, 0.012, podH, shade(silver, 0.90), { top: silver });

  const totalH = Math.max(1.56, 1.90 * heightScale);
  const hw = w * 0.42;
  const hd = d * 0.36;
  const yStart = 0.012 + podH + 0.004;

  // Main crystalline silver-mullion shaft
  const lowH = totalH * 0.70;
  const yMid = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    yStart,
    lowH,
    Math.max(10, Math.round(11 * heightScale)),
    silver,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    silver,
    true
  );

  // Fine crisp white vertical mullion fins along front & back facades (near detail -> zero far-LOD shimmer)
  detail(f, () => {
    const finN = 6;
    for (let i = 0; i < finN; i++) {
      const fu = -hw * 0.84 + (hw * 1.68 * i) / (finN - 1);
      f.box(met, fu, yStart, hd + 0.008, 0.008, yMid - yStart, 0.009, silver);
      f.box(met, fu, yStart, -hd - 0.008, 0.008, yMid - yStart, 0.009, silver);
    }
  });

  // Asymmetric stepped upper terrace setback (Bulgari Hotel upper floors -> warm residential/hotel night light)
  const uU0 = -hw * 0.92;
  const uU1 = hw * 0.62;
  const uV0 = -hd * 0.88;
  const uV1 = hd * 0.88;
  const upH = totalH * 0.30;
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(uU0, uV0, uU1, uV1),
    yMid + 0.004,
    upH,
    Math.max(4, Math.round(5 * heightScale)),
    silver,
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed + 31,
    silver,
    false
  );

  // Framed green sky-terrace on the stepped-back +u shoulder
  framedGreenDeck(f, uU1 + 0.014, -hd * 0.84, hw - 0.014, hd * 0.84, yMid, 0.022, silver, turf);

  // Glowing louvered mechanical crown box (calibrated office band emissive 0.160)
  const cY0 = yTop + 0.004;
  const cH = 0.092;
  const cRing = rectRing(uU0 + 0.012, uV0 + 0.012, uU1 - 0.012, uV1 - 0.012);
  emitLoft(
    f,
    f.b.g,
    cRing,
    cRing,
    cY0,
    cY0 + cH,
    dayGlassTint(glass, COOL_LIT, on, 0.14),
    silver,
    on ? 0.160 : 0,
    true
  );
  // Crisp silver horizontal crown louver halo bars
  for (let i = 0; i < 3; i++) {
    const ly = cY0 + 0.02 + i * 0.028;
    f.rbox(met, uU0 + 0.004, uV0 + 0.004, uU1 - 0.004, uV1 - 0.004, ly, 0.008, silver);
  }
  const cU = (uU0 + uU1) * 0.5;
  emitSpireBeacon(f, cU, 0, cY0 + cH + 0.004, 0.009, 0.022, on, RED_BEACON);
}

/** 13. Tokyo Midtown Hibiya: curved sweeping bronze-and-glass upper facade rising gracefully above a warm stone classical podium. */
export function buildTokyoMidtownHibiya(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(HIBIYA_STONE);
  const bronze = wc(HIBIYA_BRONZE);
  const glass = wc(HIBIYA_GLASS);
  const turf = wc(GARDEN_TURF);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  // Warm stone classical 3-story Hibiya podium (referencing the historic Sanshin Building)
  const podH = 0.24 * Math.min(1.25, heightScale);
  const pU0 = u0 + 0.010;
  const pU1 = u1 - 0.010;
  const pV0 = v0 + 0.010;
  const pV1 = v1 - 0.010;
  const yPodTop = emitCurtainRingStack(
    f,
    () => rectRing(pU0, pV0, pU1, pV1),
    0.012,
    podH,
    3,
    stone,
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed,
    stone,
    false
  );

  // Classical podium colonnade pilasters on street front (+v)
  const colN = 6;
  for (let i = 0; i < colN; i++) {
    const cu = pU0 + 0.03 + ((pU1 - pU0 - 0.06) * i) / (colN - 1);
    f.box(s, cu, 0.012, pV1 + 0.008, 0.018, yPodTop - 0.012, 0.012, shade(stone, 1.05));
  }
  // Framed green podium terrace along the front edge
  framedGreenDeck(f, pU0 + 0.016, pV1 - Math.max(0.08, d * 0.14), pU1 - 0.016, pV1 - 0.014, yPodTop, 0.020, stone, turf);

  // Sweeping curved bronze-and-glass main tower rising gracefully above the stone podium!
  const hw = w * 0.40;
  const hdBack = d * 0.34;
  const hdFront = d * 0.18;
  const bulge = Math.min(d * 0.18, hv - 0.04 - hdFront);
  const towerH = Math.max(1.26, 1.56 * heightScale);

  const yTop = emitCurtainRingStack(
    f,
    (t) => curvedFrontRing(hw * (1 - 0.08 * t), hdBack * (1 - 0.06 * t), hdFront, bulge * (1 - 0.12 * t), 8),
    yPodTop + 0.005,
    towerH,
    Math.max(11, Math.round(13 * heightScale)),
    bronze,
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed + 29,
    bronze,
    false
  );

  // Graceful curved rooftop bronze crown fin halo
  const crownBase = curvedFrontRing(hw * 0.88, hdBack * 0.88, hdFront * 0.94, bulge * 0.82, 8);
  const crownTop = curvedFrontRing(hw * 0.82, hdBack * 0.82, hdFront * 0.88, bulge * 0.76, 8);
  emitLoft(f, met, crownBase, crownTop, yTop + 0.004, yTop + 0.072, bronze, shade(bronze, 1.15), 0, true);
  emitSpireBeacon(f, 0, -0.02, yTop + 0.076, 0.009, 0.022, on, RED_BEACON);
}

/** 14. Otemachi One Twin Towers: paired crisp aluminum-fin curtain-wall slabs of staggered height over a planted green podium. */
export function buildTokyoOtemachiOne(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const fin = wc(OTEMACHI_FIN);
  const glass = wc(OTEMACHI_GLASS);
  const turf = wc(GARDEN_TURF);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  // Planted Otemachi One forest-garden podium
  const podH = 0.095;
  f.rbox(s, u0 + 0.008, v0 + 0.008, u1 - 0.008, v1 - 0.008, 0.012, podH, shade(fin, 0.86), { top: fin });
  const yPodTop = 0.012 + podH;
  // Framed green garden strip along front plaza of podium
  const gardenV0 = v1 - Math.max(0.11, d * 0.22);
  framedGreenDeck(f, u0 + 0.018, gardenV0, u1 - 0.018, v1 - 0.018, yPodTop, 0.020, fin, turf);

  // Paired staggered twin curtain-wall slabs (clean 0.036 central courtyard separation -> zero z-fighting)
  const gap = Math.max(0.036, w * 0.06);
  const slabW = (w * 0.86 - gap) * 0.5;
  const leftU0 = -gap * 0.5 - slabW;
  const leftU1 = -gap * 0.5;
  const rightU0 = gap * 0.5;
  const rightU1 = gap * 0.5 + slabW;

  const sV0 = Math.max(v0 + 0.024, -d * 0.42);
  const sV1 = Math.min(gardenV0 - 0.014, d * 0.26);
  const baseH = Math.max(1.38, 1.72 * heightScale);

  const towers: Array<{ a: number; b: number; h: number; offV: number; sOff: number }> = [
    { a: leftU0, b: leftU1, h: baseH, offV: 0, sOff: 0 },
    { a: rightU0, b: rightU1, h: baseH * 0.80, offV: 0.016, sOff: 37 },
  ];

  let leftCrownTop = yPodTop + baseH + 0.095;
  for (let ti = 0; ti < towers.length; ti++) {
    const tw = towers[ti];
    const vA = sV0 + tw.offV;
    const vB = sV1 + tw.offV;
    const yT = emitCurtainRingStack(
      f,
      () => rectRing(tw.a, vA, tw.b, vB),
      yPodTop + 0.004,
      tw.h,
      Math.max(10, Math.round((tw.h / 0.13))),
      fin,
      boarded ? rgb('#353e47') : glass,
      COOL_LIT,
      on,
      seed + tw.sOff,
      fin,
      true
    );

    // Crisp aluminum vertical fins along front & back of each slab (near detail -> zero far-LOD shimmer)
    detail(f, () => {
      const finCount = 4;
      for (let i = 0; i < finCount; i++) {
        const fu = tw.a + 0.018 + ((tw.b - tw.a - 0.036) * i) / (finCount - 1);
        f.box(met, fu, yPodTop + 0.004, vB + 0.008, 0.008, yT - yPodTop - 0.004, 0.008, fin);
        f.box(met, fu, yPodTop + 0.004, vA - 0.008, 0.008, yT - yPodTop - 0.004, 0.008, fin);
      }
    });

    // Crisp recessed parapet roof & glazed mechanical crown band capped with separate opaque metallic roof slab
    const capY = framedRoofCap(f, tw.a, vA, tw.b, vB, yT, 0.028, 0.018, fin, ROOF_MEMBRANE);
    const crY0 = capY + 0.002;
    const crH = 0.036;
    const crRing = rectRing(tw.a + 0.026, vA + 0.026, tw.b - 0.026, vB - 0.026);
    emitLoft(
      f,
      f.b.g,
      crRing,
      crRing,
      crY0,
      crY0 + crH,
      dayGlassTint(glass, COOL_LIT, on, 0.14),
      fin,
      on ? 0.158 : 0,
      true
    );
    f.rbox(met, tw.a + 0.020, vA + 0.020, tw.b - 0.020, vB - 0.020, crY0 + crH + 0.002, 0.008, fin);
    if (ti === 0) {
      leftCrownTop = crY0 + crH + 0.010;
    }
  }
  emitSpireBeacon(f, (leftU0 + leftU1) * 0.5, (sV0 + sV1) * 0.5, leftCrownTop + 0.002, 0.009, 0.022, on, RED_BEACON);
}

/** 15. Shin-Marunouchi Building: classic stone colonnade 3-story historic base + tall bronze/slate vertical-fin tower with illuminated crown. */
export function buildTokyoShinMarunouchi(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(SHINMARU_STONE);
  const bronze = wc(SHINMARU_BRONZE);
  const glass = wc(SHINMARU_GLASS);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  // Historic 3-story Marunouchi stone colonnade lower base (Michael Hopkins design)
  const baseH = 0.25 * Math.min(1.25, heightScale);
  const bU0 = u0 + 0.010;
  const bU1 = u1 - 0.010;
  const bV0 = v0 + 0.010;
  const bV1 = v1 - 0.010;
  const yBaseTop = emitCurtainRingStack(
    f,
    () => rectRing(bU0, bV0, bU1, bV1),
    0.012,
    baseH,
    3,
    stone,
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed,
    stone,
    false
  );

  // Stone classical colonnade pilasters + bold stone cornice belt
  const colN = 6;
  for (let i = 0; i < colN; i++) {
    const cu = bU0 + 0.024 + ((bU1 - bU0 - 0.048) * i) / (colN - 1);
    f.box(s, cu, 0.012, bV1 + 0.008, 0.018, yBaseTop - 0.012, 0.012, shade(stone, 1.06));
    f.box(s, cu, 0.012, bV0 - 0.008, 0.018, yBaseTop - 0.012, 0.012, shade(stone, 0.96));
  }
  f.rbox(s, bU0 - 0.006, bV0 - 0.006, bU1 + 0.006, bV1 + 0.006, yBaseTop + 0.003, 0.022, shade(stone, 1.04));

  // Tall refined dark-bronze & slate vertical-fin glass tower rising cleanly above the stone base
  const tHw = w * 0.36;
  const tHd = d * 0.33;
  const towerH = Math.max(1.28, 1.58 * heightScale);
  const yStart = yBaseTop + 0.028;
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-tHw, -tHd, tHw, tHd),
    yStart,
    towerH,
    Math.max(11, Math.round(13 * heightScale)),
    bronze,
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed + 31,
    bronze,
    true
  );

  // Signature dense bronze vertical gothic-modernist fins rising past the roofline into pinnacles (near detail -> zero far-LOD shimmer)
  detail(f, () => {
    const finN = 7;
    const finH = yTop - yStart + 0.075;
    for (let i = 0; i < finN; i++) {
      const fu = -tHw * 0.90 + (tHw * 1.80 * i) / (finN - 1);
      f.box(met, fu, yStart, tHd + 0.008, 0.009, finH, 0.010, shade(bronze, 1.15));
      f.box(met, fu, yStart, -tHd - 0.008, 0.009, finH, 0.010, shade(bronze, 1.15));
    }
    const sideFinN = 5;
    for (let i = 0; i < sideFinN; i++) {
      const fv = -tHd * 0.85 + (tHd * 1.70 * i) / (sideFinN - 1);
      f.box(met, tHw + 0.008, yStart, fv, 0.010, finH, 0.009, shade(bronze, 1.10));
      f.box(met, -tHw - 0.008, yStart, fv, 0.010, finH, 0.009, shade(bronze, 1.10));
    }
  });

  // Illuminated lantern crown gallery framed by the rising vertical bronze fins
  const cY0 = yTop + 0.004;
  const cH = 0.070;
  const cRing = rectRing(-tHw * 0.86, -tHd * 0.86, tHw * 0.86, tHd * 0.86);
  emitLoft(
    f,
    f.b.g,
    cRing,
    cRing,
    cY0,
    cY0 + cH,
    dayGlassTint(glass, WARM_LIT, on, 0.14),
    bronze,
    on ? 0.164 : 0,
    true
  );
  f.rbox(met, -tHw * 0.94, -tHd * 0.94, tHw * 0.94, tHd * 0.94, cY0 + cH + 0.003, 0.016, shade(bronze, 1.2));
  emitSpireBeacon(f, 0, 0, cY0 + cH + 0.022, 0.009, 0.024, on, RED_BEACON);
}

/** 16. Shinjuku Nomura Building: bright crisp white horizontal-ribbed chamfered modernist tower slab. */
export function buildTokyoShinjukuNomura(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const white = wc(NOMURA_WHITE);
  const glass = wc(NOMURA_GLASS);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  const podH = 0.068;
  f.rbox(s, u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012, 0.012, podH, shade(white, 0.90), { top: white });

  // Crisp bright-white chamfered slab tower (Yasui Architects)
  const hw = w * 0.43;
  const hd = Math.min(d * 0.30, hw * 0.72);
  const ch = Math.min(hw, hd) * 0.24;
  const towerH = Math.max(1.50, 1.84 * heightScale);
  const yStart = 0.012 + podH + 0.004;

  const yTop = emitCurtainRingStack(
    f,
    () => chamferedRectRing(hw, hd, ch),
    yStart,
    towerH,
    Math.max(13, Math.round(15 * heightScale)),
    white,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    white,
    true
  );

  // Signature projecting crisp white horizontal sun-shade spandrel ribs wrapping the chamfered slab (near detail -> zero far-LOD shimmer)
  detail(f, () => {
    const ribCount = Math.max(8, Math.round(towerH / 0.16));
    const ribRing = chamferedRectRing(hw + 0.010, hd + 0.010, ch);
    for (let i = 1; i < ribCount; i++) {
      const ry = yStart + (towerH * i) / ribCount;
      emitLoft(f, s, ribRing, ribRing, ry, ry + 0.014, white, shade(white, 1.04), 0, true);
    }
  });

  // Tall bright white modernist parapet & recessed observation deck + helipad roof
  const capRing = chamferedRectRing(hw + 0.008, hd + 0.008, ch);
  emitLoft(f, s, capRing, capRing, yTop + 0.004, yTop + 0.058, white, shade(white, 1.06), 0, true);
  // Dark inset roof membrane pad & twin mechanical penthouse blocks
  f.rbox(s, -hw * 0.72, -hd * 0.66, hw * 0.72, hd * 0.66, yTop + 0.062, 0.006, ROOF_MEMBRANE);
  f.box(s, -hw * 0.28, yTop + 0.070, 0, hw * 0.34, 0.042, hd * 0.56, shade(white, 0.94));
  f.box(s, hw * 0.28, yTop + 0.070, 0, hw * 0.34, 0.042, hd * 0.56, shade(white, 0.94));
  emitSpireBeacon(f, 0, 0, yTop + 0.114, 0.009, 0.024, on, RED_BEACON);
}

/** 17. Shinjuku I-Land Tower: sleek silver curtain-wall tower anchored by a signature cylindrical corner glass drum. */
export function buildTokyoShinjukuILand(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const silver = wc(ILAND_SILVER);
  const glass = wc(ILAND_GLASS);
  const accentRed = wc(rgb('#c83834')); // Subtle nod to Shinjuku I-Land's famous LOVE plaza sculpture!

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  const podH = 0.064;
  f.rbox(s, u0 + 0.010, v0 + 0.010, u1 - 0.010, v1 - 0.010, 0.012, podH, shade(silver, 0.88), { top: silver });

  // Main sleek silver rectangular tower shifted slightly toward (-u, -v) to leave room for corner cylindrical drum
  const tU0 = -w * 0.42;
  const tU1 = w * 0.28;
  const tV0 = -d * 0.40;
  const tV1 = d * 0.24;
  const towerH = Math.max(1.42, 1.72 * heightScale);
  const yStart = 0.012 + podH + 0.004;

  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(tU0, tV0, tU1, tV1),
    yStart,
    towerH,
    Math.max(11, Math.round(13 * heightScale)),
    silver,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    silver,
    true
  );

  // Signature cylindrical corner glass drum at (+u, +v) — cleanly separated by 0.008 radial reveal
  const drumR = Math.min(w, d) * 0.19;
  const drumU = Math.min(u1 - drumR - 0.018, tU1 + drumR * 0.48);
  const drumV = Math.min(v1 - drumR - 0.018, tV1 + drumR * 0.48);
  const drumH = towerH * 0.78;
  const yDrumTop = emitCurtainRingStack(
    f,
    () => regularRing(12, drumR, drumR, 0, drumU, drumV),
    yStart,
    drumH,
    Math.max(9, Math.round(10 * heightScale)),
    shade(silver, 1.04),
    boarded ? rgb('#353e47') : shade(glass, 1.06),
    COOL_LIT,
    on,
    seed + 43,
    silver,
    true
  );

  // Domed/conical metallic cap atop the cylindrical corner drum
  const dBase = regularRing(12, drumR * 0.96, drumR * 0.96, 0, drumU, drumV);
  const dTip = regularRing(12, drumR * 0.22, drumR * 0.22, 0, drumU, drumV);
  emitLoft(f, met, dBase, dTip, yDrumTop + 0.004, yDrumTop + 0.056, silver, shade(silver, 1.15), 0, true);

  // Tiny crimson plaza accent sculpture near front-left entrance (near detail)
  detail(f, () => {
    f.box(s, tU0 + 0.06, 0.012 + podH + 0.003, v1 - 0.065, 0.036, 0.036, 0.014, accentRed);
  });

  // Main tower rooftop parapet + louvered crown cap + spire beacon
  const capTop = framedRoofCap(f, tU0, tV0, tU1, tV1, yTop, 0.030, 0.020, silver, ROOF_MEMBRANE);
  const cU = (tU0 + tU1) * 0.5;
  const cV = (tV0 + tV1) * 0.5;
  f.box(met, cU, capTop + 0.002, cV, (tU1 - tU0) * 0.54, 0.044, (tV1 - tV0) * 0.52, shade(silver, 0.92));
  emitSpireBeacon(f, cU, cV, capTop + 0.048, 0.009, 0.024, on, RED_BEACON);
}

/** 18. Tokyu Kabukicho Tower: fountain-like tiered shimmering silver-blue sculpted stepped setback crown + subtle vertical neon accent. */
export function buildTokyoKabukichoTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const silver = wc(KABUKI_SILVER);
  const glass = wc(KABUKI_GLASS);
  const accentPink = rgb('#f43f8e');
  const accentCyan = rgb('#38bdf8');

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  // Vibrant Shinjuku entertainment podium
  const podH = 0.14 * Math.min(1.25, heightScale);
  const pU0 = u0 + 0.008;
  const pU1 = u1 - 0.008;
  const pV0 = v0 + 0.008;
  const pV1 = v1 - 0.008;
  const yPodTop = emitCurtainRingStack(
    f,
    () => rectRing(pU0, pV0, pU1, pV1),
    0.012,
    podH,
    2,
    shade(silver, 0.85),
    boarded ? rgb('#353e47') : glass,
    WARM_LIT,
    on,
    seed,
    silver,
    false
  );

  // Subtle vertical neon entertainment accent bar on podium front corner (strictly gated by `on`)
  if (on) {
    f.box(f.b.e, pU1 - 0.024, 0.022, pV1 + 0.008, 0.012, podH - 0.016, 0.006, accentPink, { e: 1.32 });
    f.box(f.b.e, pU0 + 0.024, 0.022, pV1 + 0.008, 0.012, podH - 0.016, 0.006, accentCyan, { e: 1.32 });
  }

  // Three fountain-like cascading shimmering silver-blue sculpted setback tiers (Yuko Nagayama design)
  const towerH = Math.max(1.42, 1.76 * heightScale);
  const tiers: Array<{ wF: number; dF: number; hF: number; shiftU: number; sOff: number }> = [
    { wF: 0.40, dF: 0.36, hF: 0.44, shiftU: 0, sOff: 11 },
    { wF: 0.33, dF: 0.31, hF: 0.32, shiftU: -0.02 * w, sOff: 27 },
    { wF: 0.25, dF: 0.24, hF: 0.24, shiftU: 0.02 * w, sOff: 43 },
  ];

  let curY = yPodTop + 0.004;
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    const thw = w * t.wF;
    const thd = d * t.dF;
    const th = towerH * t.hF;
    const cu = t.shiftU;
    const yEnd = emitCurtainRingStack(
      f,
      (u) => chamferedRectRing(thw * (1 - 0.05 * u), thd * (1 - 0.05 * u), Math.min(thw, thd) * 0.16, cu, 0),
      curY,
      th,
      Math.max(3, Math.round((th / 0.11))),
      shade(silver, 0.96 + i * 0.04),
      boarded ? rgb('#353e47') : shade(glass, 0.95 + i * 0.06),
      WARM_LIT,
      on,
      seed + t.sOff,
      silver,
      false
    );

    // Sculpted fountain-spray shimmering metallic crown collar at the top of each setback tier
    const collarR0 = chamferedRectRing(thw * 0.97, thd * 0.97, Math.min(thw, thd) * 0.16, cu, 0);
    const collarR1 = chamferedRectRing(thw * 1.03, thd * 1.03, Math.min(thw, thd) * 0.16, cu, 0);
    emitLoft(f, met, collarR0, collarR1, yEnd + 0.003, yEnd + 0.032, shade(silver, 1.12), shade(silver, 1.18), 0, true);
    curY = yEnd + 0.036;
  }

  // Sculptural stepped silver-white fountain crest fins rising at the apex (far LOD!)
  const topCu = tiers[2].shiftU;
  const finSpan = w * 0.20;
  for (let k = -2; k <= 2; k++) {
    const hFin = 0.095 - Math.abs(k) * 0.018;
    f.box(met, topCu + k * (finSpan * 0.24), curY + 0.002, 0, 0.012, hFin, d * 0.18, shade(silver, 1.16));
  }
  emitSpireBeacon(f, topCu, 0, curY + 0.102, 0.009, 0.024, on, RED_BEACON);
}

/** 19. NEC Supertower: iconic 3-tier Nikken Sekkei tower featuring a giant open rectangular wind-avenue portal punched through its middle! */
export function buildTokyoNECSupertower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const white = wc(NEC_WHITE);
  const glass = wc(NEC_GLASS);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  const totalH = Math.max(1.48, 1.82 * heightScale);
  const hw = w * 0.43;
  const hd = Math.min(d * 0.34, hw * 0.84);

  // Tier 1 (Lower broad office slab)
  const t1H = totalH * 0.34;
  const y1Top = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    0.012,
    t1H,
    Math.max(5, Math.round(6 * heightScale)),
    white,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    white,
    true
  );

  // Tier 2: Giant open rectangular WIND-AVENUE PORTAL punched straight through the center!
  const portalH = Math.max(0.18, totalH * 0.16);
  const legW = hw * 0.42;
  const legY0 = y1Top + 0.004;
  // Left & right structural glass-and-concrete legs framing the huge central open sky void
  const yLegL = emitCurtainRingStack(
    f,
    () => rectRing(-hw * 0.96, -hd * 0.92, -hw * 0.96 + legW, hd * 0.92),
    legY0,
    portalH,
    2,
    white,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed + 17,
    white,
    true
  );
  const yLegR = emitCurtainRingStack(
    f,
    () => rectRing(hw * 0.96 - legW, -hd * 0.92, hw * 0.96, hd * 0.92),
    legY0,
    portalH,
    2,
    white,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed + 29,
    white,
    true
  );
  const portalTop = Math.max(yLegL, yLegR);

  // Crisp angled white atrium roof-deck floor inside the open wind-avenue void
  f.rbox(s, -hw * 0.96 + legW + 0.006, -hd * 0.86, hw * 0.96 - legW - 0.006, hd * 0.86, y1Top + 0.004, 0.012, shade(white, 0.92));

  // Heavy transfer bridge truss spanning directly across the top of the wind-avenue portal
  const bridgeY0 = portalTop + 0.004;
  const bridgeH = 0.044;
  f.rbox(s, -hw * 0.98, -hd * 0.94, hw * 0.98, hd * 0.94, bridgeY0, bridgeH, white, { top: shade(white, 1.05) });

  // Tier 3 (Mid-upper sleek recessed shaft rising above the portal bridge)
  const t3Hw = hw * 0.90;
  const t3Hd = hd * 0.84;
  const t3H = totalH * 0.28;
  const y3Top = emitCurtainRingStack(
    f,
    () => rectRing(-t3Hw, -t3Hd, t3Hw, t3Hd),
    bridgeY0 + bridgeH + 0.004,
    t3H,
    Math.max(4, Math.round(5 * heightScale)),
    white,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed + 53,
    white,
    true
  );

  // Tier 4 (Slender executive upper tower setback)
  const t4Hw = hw * 0.74;
  const t4Hd = hd * 0.72;
  const t4H = totalH * 0.22;
  const y4Top = emitCurtainRingStack(
    f,
    () => rectRing(-t4Hw, -t4Hd, t4Hw, t4Hd),
    y3Top + 0.004,
    t4H,
    Math.max(3, Math.round(4 * heightScale)),
    white,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed + 71,
    white,
    true
  );

  // Crisp parapet & rooftop twin microwave/comms mast
  const capTop = framedRoofCap(f, -t4Hw, -t4Hd, t4Hw, t4Hd, y4Top, 0.028, 0.018, white, ROOF_MEMBRANE);
  f.cyl(met, 0, capTop + 0.002, 0, 0.012, 0.11, shade(white, 0.86), 8, 0.006);
  emitSpireBeacon(f, 0, 0, capTop + 0.114, 0.009, 0.022, on, RED_BEACON);
}

/** 20. GranTokyo Crystal Tower: razor-crisp clear-blue glass slab with dramatic vertical luminous rooftop blade fin! */
export function buildTokyoGrandTokyoNorth(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const silver = wc(GRAN_SILVER);
  const glass = wc(GRAN_BLUE_GLASS);

  pad(f, -hu + PAD_INSET, -hv + PAD_INSET, hu - PAD_INSET, hv - PAD_INSET, wc(P.concrete[2]), 0, 0.01);
  sakuraPlaza(lot.f, lot.hu, lot.hv);

  // Tokyo Station-front transparent glass entry canopy podium
  const podH = 0.070;
  f.rbox(s, u0 + 0.010, v0 + 0.010, u1 - 0.010, v1 - 0.010, 0.012, podH, shade(silver, 0.90), { top: silver });

  // Razor-crisp rectangular crystal-blue glass slab (Helmut Jahn / Murphy/Jahn design)
  const hw = w * 0.43;
  const hd = Math.min(d * 0.28, hw * 0.68);
  const towerH = Math.max(1.52, 1.88 * heightScale);
  const yStart = 0.012 + podH + 0.004;

  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    yStart,
    towerH,
    Math.max(13, Math.round(15 * heightScale)),
    silver,
    boarded ? rgb('#353e47') : glass,
    COOL_LIT,
    on,
    seed,
    silver,
    true
  );

  // Sleek stainless steel corner vertical accents (near detail -> zero far-LOD shimmer)
  detail(f, () => {
    for (const su of [-hw - 0.007, hw + 0.007]) {
      for (const sv of [-hd - 0.007, hd + 0.007]) {
        f.box(met, su, yStart, sv, 0.010, yTop - yStart, 0.010, silver);
      }
    }
  });

  // Articulated crisp silver roof deck
  const capTop = framedRoofCap(f, -hw, -hd, hw, hd, yTop, 0.026, 0.018, silver, ROOF_MEMBRANE);

  // Signature GranTokyo dramatic vertical luminous crystal blade fin rising cleanly above the roof (far LOD!)
  const finH = Math.max(0.24, 0.26 * Math.min(1.5, heightScale));
  const finW = hw * 1.88;
  const finTh = 0.026;
  // Crisp silver steel blade frame posts + top rail
  f.box(met, -finW * 0.5, capTop + 0.003, 0, 0.018, finH, finTh + 0.006, silver);
  f.box(met, finW * 0.5, capTop + 0.003, 0, 0.018, finH, finTh + 0.006, silver);
  f.box(met, 0, capTop + 0.003 + finH, 0, finW + 0.020, 0.018, finTh + 0.008, silver);
  // Translucent sky-blue crystal fin pane (calibrated office band emissive 0.165, no glowing +Y top quad!)
  const finPaneHw = (finW - 0.022) * 0.5;
  const finPaneHd = finTh * 0.325;
  const finPaneRing = rectRing(-finPaneHw, -finPaneHd, finPaneHw, finPaneHd);
  emitLoft(
    f,
    f.b.g,
    finPaneRing,
    finPaneRing,
    capTop + 0.006,
    capTop + finH,
    boarded ? rgb('#353e47') : dayGlassTint(glass, COOL_LIT, on, 0.16),
    silver,
    on ? 0.165 : 0,
    false
  );
  emitSpireBeacon(f, 0, 0, capTop + 0.024 + finH, 0.009, 0.024, on, RED_BEACON);
}
