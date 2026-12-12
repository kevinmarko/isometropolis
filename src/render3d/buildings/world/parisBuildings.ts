/**
 * Paris architectural style expansion across all 3 densities (Low D1, Medium D2, High D3 / Age 3 Skyline):
 *  - Low Density (D1): Parisian Corner Boulangerie & Brasserie, Montmartre Artist Atelier House,
 *    Île-de-France Stone Pavillon, Canal Saint-Martin Bistro Row
 *  - Medium Density (D2): Haussmann Corner Rotunda Block, Le Marais Hôtel Particulier,
 *    1930s Parisian Art Deco Brick Immeuble
 *  - High Density (D3 — Age 3): Tour Hekla (La Défense), Tour Majunga (La Défense),
 *    Tour Total Coupole (La Défense), Tour Saint-Gobain (La Défense)
 */
import { RGB, mix, rgb, shade } from '../../geoKit.ts';
import {
  FLOOR_H,
  Lot,
  P,
  awning,
  chimneyStack,
  cornice,
  detail,
  lampPost,
  pad,
  pick,
  pitchedRoof,
  plinth,
  stripedAwning,
  windowedBlock,
} from '../kit.ts';
import {
  AMBER_LIT,
  COOL_LIT,
  MARGIN,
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

const PARIS_CREAM = rgb('#e5dccb');
const PARIS_ZINC = rgb('#687b90');
const PARIS_ZINC_SLATE = rgb('#68778c');
const PARIS_OCHRE = rgb('#dbb785');
const PARIS_MEULIERE = rgb('#b99f80');
const PARIS_BRICK_DECO = rgb('#c27d58');
const PARIS_TERRACOTTA = rgb('#8a635a');
const BISTRO_BURGUNDY = rgb('#7f232c');
const BISTRO_EMERALD = rgb('#1d5e48');
const COPPER_VERDIGRIS = rgb('#5d9a86');
const HEKLA_AMBER = rgb('#b87c4b');
const HEKLA_SILVER = rgb('#cdd4dc');
const HEKLA_GLASS = rgb('#4a5f72');
const MAJUNGA_WHITE = rgb('#e8edf2');
const MAJUNGA_GLASS = rgb('#6292b2');
const MAJUNGA_GREEN = rgb('#4e8246');
const TOTAL_DARK_GLASS = rgb('#34485c');
const TOTAL_RIB = rgb('#d6dde4');
const STGOBAIN_GLASS = rgb('#88bcd4');
const STGOBAIN_CRYSTAL = rgb('#c4e1ef');

// ================================================================== LOW DENSITY (D1)

/** Parisian Corner Boulangerie & Brasserie: limestone corner shop, burgundy/emerald awnings & mansard attic. */
export function buildParisBoulangerie(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const cream = wc(PARIS_CREAM);
  const trim = wc(shade(PARIS_CREAM, 1.07));
  const zinc = wc(PARIS_ZINC);
  const awningCol = wc(lot.r(464) < 0.5 ? BISTRO_BURGUNDY : BISTRO_EMERALD);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  const floors = clampFloorCount(lot, 2, 3);
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.012,
    floors,
    { wall: cream, trim, roof: zinc, lit, boarded, parapet: false, shop: true },
    seed
  );

  // Striped bistro awning + tasteful painted café fascia sign (glows warmly at night without daytime yellow glare)
  stripedAwning(f, 0, u0 + 0.02, u1 - 0.02, v1 + 0.004, 0.012 + FLOOR_H * 0.78, 0.055, awningCol, cream);
  f.box(
    on ? f.b.e : s,
    0,
    0.012 + FLOOR_H * 0.90,
    v1 + 0.014,
    Math.min(0.46, w * 0.65),
    0.024,
    0.008,
    dayGlassTint(awningCol, WARM_LIT, on, 0.16),
    { e: on ? 0.68 : 0 }
  );

  cornice(f, u0, v0, u1, v1, yTop + 0.003, trim, 0.018, 0.018);
  mansard(f, u0, v0, u1, v1, yTop + 0.024, 0.105, zinc, boarded ? 0 : lit, seed);

  detail(f, () => {
    // Sidewalk Parisian café round tables
    const tv = Math.min(hv - 0.03, v1 + 0.04);
    for (const tu of [-w * 0.24, w * 0.24]) {
      f.cyl(s, tu, 0.012, tv, 0.024, 0.026, cream, 6, 0.024);
    }
    if (!boarded) lampPost(f, u0 + 0.04, hv - 0.04, 0.01, 0.085, on);
  });
}

/** Montmartre Artist Atelier House: ochre-stucco hillside cottage with tall north-facing studio skylight. */
export function buildParisMontmartreAtelier(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const ochre = wc(PARIS_OCHRE);
  const trim = wc(PARIS_CREAM);
  const clay = wc(PARIS_TERRACOTTA);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.012,
    2,
    { wall: ochre, trim, roof: clay, lit, boarded, parapet: false },
    seed
  );

  // Signature tall double-height glazed artist studio loft dormer rising above the front roofline
  const stW = w * 0.64;
  const stD = d * 0.44;
  f.box(s, 0, yTop + 0.004, 0, stW, 0.105, stD, trim, { top: clay });
  f.box(f.b.g, 0, yTop + 0.016, stD * 0.5 + 0.006, stW * 0.84, 0.080, 0.008, dayGlassTint(P.winDay, WARM_LIT, on, 0.16), {
    e: on ? 0.66 : 0,
  });

  // Flanking sloped clay roof shoulders
  pitchedRoof(f, u0, v0, u1, v1, yTop, 0.085, clay, { kind: 'hip', overhang: 0.018, lit: 0, seed, trim });
  detail(f, () => {
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.04, 0.01, 0.08, on);
  });
  parisKerb(lot);
}

/** Île-de-France Meulière Stone Pavillon: cozy French millstone suburban villa with clay hip roof & garden. */
export function buildParisStonePavillon(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const stone = wc(PARIS_MEULIERE);
  const trim = wc(PARIS_CREAM);
  const tileRoof = wc(PARIS_ZINC_SLATE);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn), 0, 0.01);
  const ins = Math.min(0.08, Math.min(w, d) * 0.12);
  const bu0 = u0 + ins;
  const bu1 = u1 - ins;
  const bv0 = v0 + ins;
  const bv1 = v1 - ins;

  plinth(f, bu0, bv0, bu1, bv1, 0.012, 0.028, trim, 0.006);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.042,
    2,
    { wall: stone, trim, roof: tileRoof, lit, boarded, parapet: false },
    seed
  );
  const roofTop = pitchedRoof(f, bu0, bv0, bu1, bv1, yTop, 0.145, tileRoof, {
    kind: 'hip',
    overhang: 0.026,
    lit: boarded ? 0 : lit,
    seed,
    trim,
  });
  detail(f, () => {
    chimneyStack(f, bu0 + 0.10, bv0 + 0.10, roofTop - 0.04, 0.06, stone);
    // Low garden stone entry wall & lantern
    f.box(s, 0, 0.012, hv - 0.03, (u1 - u0) * 0.85, 0.026, 0.014, trim);
    if (!boarded) lampPost(f, bu1 - 0.02, hv - 0.05, 0.01, 0.08, on);
  });
}

/** Canal Saint-Martin Bistro Row: twin pastel Parisian shop-houses with slate mansard & iron wall lanterns. */
export function buildParisCanalBistro(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, boarded, on, lit, wc, seed } = m;

  const palette: RGB[] = [rgb('#dfd2be'), rgb('#d6dfd5'), rgb('#e4d5c6'), rgb('#d5dbe3')];
  const wallA = wc(pick(palette, lot.r(465)));
  const wallB = wc(pick(palette, (lot.r(466) + 0.37) % 1));
  const trim = wc(PARIS_CREAM);
  const zinc = wc(PARIS_ZINC);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  const midU = (u0 + u1) * 0.5;
  const gap = 0.004;
  if (w >= 0.52) {
    const yL = windowedBlock(f, u0, v0, midU - gap, v1, 0.012, 3, { wall: wallA, trim, roof: zinc, lit, boarded, parapet: false, shop: true }, seed);
    const yR = windowedBlock(f, midU + gap, v0, u1, v1, 0.012, 2, { wall: wallB, trim, roof: zinc, lit, boarded, parapet: false, shop: true }, seed + 17);
    mansard(f, u0, v0, midU - gap, v1, yL + 0.003, 0.095, zinc, boarded ? 0 : lit, seed);
    mansard(f, midU + gap, v0, u1, v1, yR + 0.003, 0.095, zinc, boarded ? 0 : lit, seed + 17);
    awning(f, 0, u0 + 0.02, midU - 0.02, v1 + 0.004, 0.012 + FLOOR_H * 0.78, 0.045, wc(BISTRO_EMERALD));
    awning(f, 0, midU + 0.02, u1 - 0.02, v1 + 0.004, 0.012 + FLOOR_H * 0.78, 0.045, wc(BISTRO_BURGUNDY));
  } else {
    const yAll = windowedBlock(f, u0, v0, u1, v1, 0.012, 3, { wall: wallA, trim, roof: zinc, lit, boarded, parapet: false, shop: true }, seed);
    mansard(f, u0, v0, u1, v1, yAll + 0.003, 0.095, zinc, boarded ? 0 : lit, seed);
    awning(f, 0, u0 + 0.02, u1 - 0.02, v1 + 0.004, 0.012 + FLOOR_H * 0.78, 0.045, wc(BISTRO_BURGUNDY));
  }
  detail(f, () => {
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.04, 0.01, 0.085, on);
  });
}

// ================================================================== MEDIUM DENSITY (D2)

/** Haussmann Corner Rotunda Block: classic Parisian limestone block anchored by a domed cylindrical corner turret! */
export function buildParisCornerRotunda(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const cream = wc(PARIS_CREAM);
  const trim = wc(shade(PARIS_CREAM, 1.07));
  const zinc = wc(PARIS_ZINC);
  const copper = wc(COPPER_VERDIGRIS);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  const floors = Math.max(4, Math.min(6, Math.round(4.4 * Math.min(1.4, heightScale))));
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.012,
    floors,
    { wall: cream, trim, roof: zinc, lit, boarded, parapet: false, shop: true },
    seed
  );
  cornice(f, u0, v0, u1, v1, yTop + 0.003, trim, 0.020, 0.020);
  mansard(f, u0, v0, u1, v1, yTop + 0.026, 0.115, zinc, boarded ? 0 : lit, seed);

  // Iconic cylindrical Parisian corner turret (`rotonde d'angle`) projecting cleanly at (+u, +v) corner!
  const turR = Math.max(0.085, Math.min(w, d) * 0.20);
  const tu = u1 - turR * 0.85;
  const tv = v1 - turR * 0.85;
  const turH = yTop - 0.012 + 0.04;
  f.cyl(s, tu, 0.012, tv, turR, turH, trim, 10, turR, trim);
  // Domed Parisian zinc-and-copper cupola atop the corner turret
  const domeBase = 0.012 + turH + 0.003;
  f.dome(s, tu, domeBase, tv, turR * 1.04, zinc, 10, 4, 1.45);
  f.cyl(met, tu, domeBase + turR * 1.45 + 0.002, tv, 0.010, 0.085, copper, 6, 0.003);
  f.cyl(f.b.g, tu, domeBase - 0.055, tv, turR * 1.03, 0.032, dayGlassTint(P.winDay, WARM_LIT, on, 0.16), 10, turR * 1.03, undefined, on ? 0.62 : 0);
}

/** Le Marais Hôtel Particulier: aristocratic U-shaped limestone courtyard mansion with arched portal & slate roofs. */
export function buildParisHotelParticulier(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const cream = wc(PARIS_CREAM);
  const trim = wc(shade(PARIS_CREAM, 1.08));
  const slate = wc(PARIS_ZINC);
  const gravel = wc(rgb('#d5ccb8'));

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, gravel, 0, 0.01);

  const floors = Math.max(3, Math.min(5, Math.round(3.4 * Math.min(1.4, heightScale))));
  const mainDepth = d * 0.46;
  const mainV1 = v0 + mainDepth;

  // Rear Corps de Logis (main aristocratic wing)
  const yMain = windowedBlock(
    f,
    u0,
    v0,
    u1,
    mainV1,
    0.012,
    floors,
    { wall: cream, trim, roof: slate, lit, boarded, parapet: false, piers: true },
    seed
  );
  mansard(f, u0, v0, u1, mainV1, yMain + 0.004, 0.11, slate, boarded ? 0 : lit, seed);

  // Two symmetric flanking courtyard wings enclosing the gravel cour d'honneur
  const wingW = Math.max(0.14, w * 0.26);
  if (w - wingW * 2 >= 0.14 && v1 - mainV1 >= 0.18) {
    const wv0 = mainV1 + 0.004;
    const yWingL = windowedBlock(f, u0, wv0, u0 + wingW, v1, 0.012, Math.max(2, floors - 1), { wall: cream, trim, roof: slate, lit, boarded, parapet: false }, seed + 7);
    const yWingR = windowedBlock(f, u1 - wingW, wv0, u1, v1, 0.012, Math.max(2, floors - 1), { wall: cream, trim, roof: slate, lit, boarded, parapet: false }, seed + 19);
    mansard(f, u0, wv0, u0 + wingW, v1, yWingL + 0.003, 0.085, slate, boarded ? 0 : lit, seed + 7);
    mansard(f, u1 - wingW, wv0, u1, v1, yWingR + 0.003, 0.085, slate, boarded ? 0 : lit, seed + 19);

    // Street-facing stone carriage screen wall & central ceremonial entrance portal
    f.rbox(s, u0 + wingW + 0.003, v1 - 0.03, u1 - wingW - 0.003, v1, 0.012, FLOOR_H * 0.95, trim);
  }
  detail(f, () => {
    if (!boarded) lampPost(f, 0, hv - 0.04, 0.01, 0.085, on);
  });
}

/** 1930s Parisian Art Deco Brick Immeuble (16e/15e): warm orange-buff brick, projecting bow windows & roof pergola. */
export function buildParisArtDecoImmeuble(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const brick = wc(PARIS_BRICK_DECO);
  const cream = wc(PARIS_CREAM);
  const roof = wc(P.flatRoof[0]);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  const baseFl = 1;
  const yBase = windowedBlock(f, u0, v0, u1, v1, 0.012, baseFl, { wall: cream, trim: shade(cream, 1.06), roof, lit, boarded, parapet: false, shop: true }, seed);
  const mainFl = Math.max(4, Math.min(7, Math.round(4.6 * Math.min(1.4, heightScale))));
  const yMain = windowedBlock(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, yBase + 0.004, mainFl, { wall: brick, trim: cream, roof, lit, boarded, parapet: true }, seed + 11);

  // Geometric Art Deco stepped twin bow-window projections on street front (+v)
  const bowH = (mainFl - 1) * FLOOR_H;
  if (w >= 0.56) {
    for (const side of [-1, 1]) {
      f.box(s, side * w * 0.24, yBase + FLOOR_H * 0.4, v1 + 0.008, w * 0.22, bowH, 0.024, cream);
    }
  }
  // Stepped white rooftop setback penthouse
  const set = Math.min(0.12, Math.min(w, d) * 0.18);
  const yPent = windowedBlock(f, u0 + set, v0 + set, u1 - set, v1 - set, yMain + 0.004, 1, { wall: cream, trim: brick, roof, lit, boarded, parapet: true }, seed + 23);
  f.box(
    f.b.g,
    0,
    yPent + 0.004,
    0,
    Math.max(0.06, (w - set * 2) * 0.5),
    0.020,
    Math.max(0.06, (d - set * 2) * 0.5),
    dayGlassTint(P.winDay, WARM_LIT, on, 0.16),
    { e: on ? 0.58 : 0 }
  );
  parisKerb(lot);
}

// ================================================================== HIGH DENSITY (D3 — AGE 3 SKYSCRAPERS)

/**
 * Tour Hekla (La Défense, Paris — Jean Nouvel, 48 stories, 220 m).
 * Slender faceted prismatic bronze-amber & brushed-silver skyscraper wrapped in signature angled
 * polychrome aluminum brise-soleil chevron fins and crowned by a landscaped open-air sky garden!
 */
export function buildParisTourHekla(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const amber = wc(HEKLA_AMBER);
  const silver = wc(HEKLA_SILVER);
  const glass = wc(HEKLA_GLASS);
  const green = wc(MAJUNGA_GREEN);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Jean Nouvel's dramatic elongated prismatic diamond-lozenge plan tapering gently near the sky garden
  const hw = w * 0.44;
  const hd = Math.min(d * 0.34, hw * 0.78);
  const heklaRing = (t: number): Pt2[] => {
    const scale = 1.0 - t * 0.10;
    const rx = hw * scale;
    const rz = hd * scale;
    return [
      [rx, rz * 0.22],
      [rx * 0.52, -rz],
      [-rx * 0.78, -rz * 0.84],
      [-rx, -rz * 0.16],
      [-rx * 0.48, rz],
      [rx * 0.78, rz * 0.84],
    ];
  };

  const totalH = Math.max(1.16, 1.40 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    heklaRing,
    0.012,
    totalH,
    Math.max(11, Math.round(12 * heightScale)),
    amber,
    boarded ? rgb('#282f37') : glass,
    AMBER_LIT,
    on,
    seed,
    green
  );

  // Signature polychrome amber-and-silver vertical brise-soleil fin ribs along front & back facades!
  const finH = yTop - 0.03;
  for (let i = -2; i <= 2; i++) {
    const fu = (i / 2.8) * hw * 0.65;
    const col = i % 2 === 0 ? amber : silver;
    f.box(met, fu, 0.02, hd * 0.90 + 0.012, 0.011, finH, 0.014, col);
    f.box(met, fu, 0.02, -hd * 0.90 - 0.012, 0.011, finH, 0.014, col);
  }

  // Slanted prismatic sky-garden crown screen framed by bright silver-white parapet beams & greenhouse skylight ridge
  const topRing = heklaRing(1.0);
  const crownRing = heklaRing(1.15);
  const crownY = yTop + 0.11;
  const parapetCol = wc(MAJUNGA_WHITE);
  emitLoft(f, met, topRing, crownRing, yTop + 0.003, crownY, silver, green, 0, true);

  // Crisp bright silver-white perimeter parapet beams & corner posts separating the sky-garden from terrain
  const frameY = crownY + 0.014;
  for (let i = 0; i < crownRing.length; i++) {
    const j = (i + 1) % crownRing.length;
    emitStrut(f, met, [crownRing[i][0], frameY, crownRing[i][1]], [crownRing[j][0], frameY, crownRing[j][1]], 0.010, parapetCol);
    emitStrut(f, met, [crownRing[i][0], crownY + 0.003, crownRing[i][1]], [crownRing[i][0], frameY + 0.004, crownRing[i][1]], 0.008, parapetCol);
  }

  // Subtle glazed greenhouse skylight conservatory ridge centered inside the framed sky-garden
  const scaleRing = (ring: Pt2[], k: number): Pt2[] => ring.map(([u, v]) => [u * k, v * k]);
  const skyBot = scaleRing(crownRing, 0.56);
  const skyTop = scaleRing(crownRing, 0.16);
  const skyPeakY = crownY + 0.052;
  emitLoft(
    f,
    f.b.g,
    skyBot,
    skyTop,
    crownY + 0.004,
    skyPeakY,
    dayGlassTint(glass, AMBER_LIT, on, 0.16),
    dayGlassTint(silver, AMBER_LIT, on, 0.16),
    on ? 0.20 : 0,
    true
  );
  for (let i = 0; i < skyBot.length; i += 2) {
    emitStrut(f, met, [skyBot[i][0], crownY + 0.006, skyBot[i][1]], [skyTop[i][0], skyPeakY + 0.004, skyTop[i][1]], 0.006, parapetCol);
  }
}

/**
 * Tour Majunga (La Défense, Paris — Jean-Paul Viguier, 47 stories, 194 m).
 * Sculpted rounded-triangular / pleated white-and-blue curtain-wall tower punctuated by stacked
 * recessed verdant double-height sky-loggia winter gardens along the facade!
 */
export function buildParisTourMajunga(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { rSafe, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const white = wc(MAJUNGA_WHITE);
  const glass = wc(MAJUNGA_GLASS);
  const green = wc(MAJUNGA_GREEN);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Pinched 6-point rounded-triangular Majunga plan (3 convex tips + 3 softly pinched waists)
  const r = Math.max(0.14, rSafe * 0.88);
  const majungaRing = (pinch: number, scale = 1.0): Pt2[] => {
    const pts: Pt2[] = [];
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 - (i / 6) * Math.PI * 2;
      const rad = (i % 2 === 0 ? r : r * pinch) * scale;
      pts.push([Math.cos(a) * rad, Math.sin(a) * rad]);
    }
    return pts;
  };

  // Stack 4 sleek vertical segments separated by signature green sky-loggia winter-garden notches!
  const segs = 4;
  const segH = Math.max(0.24, 0.29 * heightScale);
  const loggiaH = 0.044;
  let yCur = 0.012;

  for (let i = 0; i < segs; i++) {
    const sc = 1.0 - i * 0.03;
    const ySegTop = emitCurtainRingStack(
      f,
      () => majungaRing(0.74, sc),
      yCur,
      segH,
      4,
      white,
      boarded ? rgb('#27313b') : glass,
      COOL_LIT,
      on,
      seed + i * 19,
      white
    );
    yCur = ySegTop;

    if (i < segs - 1) {
      // Recessed green winter-garden sky-loggia notch + sleek glazed balustrade collar
      emitLoft(f, s, majungaRing(0.68, sc * 0.90), majungaRing(0.68, sc * 0.90), yCur + 0.001, yCur + loggiaH, green, green, 0, true);
      emitLoft(
        f,
        f.b.g,
        majungaRing(0.71, sc * 0.93),
        majungaRing(0.71, sc * 0.93),
        yCur + loggiaH * 0.25,
        yCur + loggiaH * 0.72,
        dayGlassTint(glass, WARM_LIT, on, 0.16),
        undefined,
        on ? 0.20 : 0,
        false
      );
      yCur += loggiaH + 0.002;
    }
  }

  // Sculpted angled white crown parapet + rooftop winter garden framed by silver-white parapet beams & greenhouse skylight ridge
  const crownRing = majungaRing(0.74, 0.86);
  const crownY = yCur + 0.065;
  emitLoft(f, s, majungaRing(0.74, 0.90), crownRing, yCur + 0.002, crownY, white, green, 0, true);

  const met = f.b.m;
  const frameY = crownY + 0.014;
  for (let i = 0; i < crownRing.length; i++) {
    const j = (i + 1) % crownRing.length;
    emitStrut(f, met, [crownRing[i][0], frameY, crownRing[i][1]], [crownRing[j][0], frameY, crownRing[j][1]], 0.010, white);
    emitStrut(f, met, [crownRing[i][0], crownY + 0.003, crownRing[i][1]], [crownRing[i][0], frameY + 0.004, crownRing[i][1]], 0.008, white);
  }

  const skyBot = majungaRing(0.72, 0.52);
  const skyTop = majungaRing(0.72, 0.15);
  const skyPeakY = crownY + 0.052;
  emitLoft(
    f,
    f.b.g,
    skyBot,
    skyTop,
    crownY + 0.004,
    skyPeakY,
    dayGlassTint(glass, COOL_LIT, on, 0.16),
    dayGlassTint(white, COOL_LIT, on, 0.16),
    on ? 0.20 : 0,
    true
  );
  for (let i = 0; i < skyBot.length; i += 2) {
    emitStrut(f, met, [skyBot[i][0], crownY + 0.006, skyBot[i][1]], [skyTop[i][0], skyPeakY + 0.004, skyTop[i][1]], 0.006, white);
  }
}

/**
 * Tour Total Coupole (La Défense, Paris — 48 stories, 187 m / 190 m).
 * Iconic "organ-pipe" clustered composition of 5 interlocking stepped octagonal/rectangular glass-and-silver
 * tubular towers rising in staggered heights around a central core!
 */
export function buildParisTourTotal(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { rSafe, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(TOTAL_DARK_GLASS);
  const rib = wc(TOTAL_RIB);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  const baseH = Math.max(1.06, 1.28 * heightScale);
  const tubeR = Math.max(0.065, rSafe * 0.36);
  const off = tubeR * 1.18;

  // 5 "organ-pipe" clustered octagonal glass tubes (central tallest + 4 staggered corner satellites!)
  // Non-overlapping footprints (separation 2*off*0.707 > 2*tubeR*0.8 -> cleanly clustered without coplanar faces!)
  const tubes: Array<{ cu: number; cv: number; hFrac: number; rFrac: number; sOff: number }> = [
    { cu: 0, cv: 0, hFrac: 1.0, rFrac: 1.05, sOff: 0 },
    { cu: off, cv: 0, hFrac: 0.84, rFrac: 0.88, sOff: 11 },
    { cu: -off, cv: 0, hFrac: 0.76, rFrac: 0.88, sOff: 23 },
    { cu: 0, cv: off, hFrac: 0.66, rFrac: 0.86, sOff: 37 },
    { cu: 0, cv: -off, hFrac: 0.91, rFrac: 0.86, sOff: 53 },
  ];

  let maxTop = 0;
  for (const t of tubes) {
    const r = tubeR * t.rFrac;
    // Clamp offset strictly inside lot
    const cu = Math.max(-hu + MARGIN + r + 0.01, Math.min(hu - MARGIN - r - 0.01, t.cu));
    const cv = Math.max(-hv + MARGIN + r + 0.01, Math.min(hv - MARGIN - r - 0.01, t.cv));
    const h = baseH * t.hFrac;
    const yTop = emitCurtainRingStack(
      f,
      () => regularRing(8, r, r, Math.PI / 8, cu, cv),
      0.012,
      h,
      Math.max(7, Math.round((h / FLOOR_H) * 0.78)),
      rib,
      boarded ? rgb('#232b34') : shade(glass, 0.95 + t.hFrac * 0.08),
      COOL_LIT,
      on,
      seed + t.sOff,
      rib
    );
    if (yTop > maxTop) maxTop = yTop;
  }

  // Slender crown communications mast atop central tallest organ pipe
  const spireH = Math.max(0.16, 0.20 * heightScale);
  f.cyl(met, 0, maxTop + 0.003, 0, 0.011, spireH, rib, 6, 0.003);
  emitSpireBeacon(f, 0, 0, maxTop + spireH + 0.005, 0.008, 0.018, on, RED_BEACON);
}

/**
 * Tour Saint-Gobain (La Défense, Paris — Valode & Pistre, 44 stories, 178 m).
 * Crystalline stacked shifting translucent glass cubes topped by a dramatic 40 m tapered crystalline
 * greenhouse sky-garden cap!
 */
export function buildParisTourSaintGobain(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { rSafe, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const glass = wc(STGOBAIN_GLASS);
  const crystal = wc(STGOBAIN_CRYSTAL);
  const silver = wc(HEKLA_SILVER);
  const green = wc(MAJUNGA_GREEN);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  const halfS = Math.max(0.12, rSafe * 0.74);
  const rotBox = (r: number, rot: number, ox: number, oz: number): Pt2[] => {
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    return rectRing(-r, -r, r, r).map(([u, v]) => [ox + u * c - v * sn, oz + u * sn + v * c]);
  };

  // Helper to frame each shifting green sky-garden terrace cap with crisp bright silver-white parapet beams
  const parapetCol = wc(MAJUNGA_WHITE);
  const emitTerraceParapet = (ring: Pt2[], yCap: number): void => {
    const py = yCap + 0.011;
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      emitStrut(f, met, [ring[i][0], py, ring[i][1]], [ring[j][0], py, ring[j][1]], 0.008, parapetCol);
    }
  };

  // 3 stacked slightly shifted crystalline glass blocks (Valode & Pistre shifting-cube silhouette!)
  const ring1 = rotBox(halfS, 0, 0, 0);
  const h1 = Math.max(0.32, 0.38 * heightScale);
  const y1 = emitCurtainRingStack(f, () => ring1, 0.012, h1, 4, silver, boarded ? rgb('#27313b') : glass, COOL_LIT, on, seed, green);
  emitTerraceParapet(ring1, y1);

  const ring2 = rotBox(halfS * 0.94, 0.14, halfS * 0.07, -halfS * 0.05);
  const h2 = Math.max(0.34, 0.40 * heightScale);
  const y2 = emitCurtainRingStack(
    f,
    () => ring2,
    y1 + 0.002,
    h2,
    4,
    crystal,
    boarded ? rgb('#27313b') : mix(glass, crystal, 0.35),
    COOL_LIT,
    on,
    seed + 17,
    green
  );
  emitTerraceParapet(ring2, y2);

  const ring3 = rotBox(halfS * 0.88, -0.10, -halfS * 0.05, halfS * 0.05);
  const h3 = Math.max(0.30, 0.36 * heightScale);
  const y3 = emitCurtainRingStack(
    f,
    () => ring3,
    y2 + 0.002,
    h3,
    4,
    silver,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 31,
    green
  );
  emitTerraceParapet(ring3, y3);

  // Signature 40-meter faceted tapered Saint-Gobain glass greenhouse sky-garden crown with crisp structural skylight ribs!
  const capH = Math.max(0.24, 0.28 * heightScale);
  const capBot = rotBox(halfS * 0.84, -0.10, -halfS * 0.05, halfS * 0.05);
  const capTop = rotBox(halfS * 0.22, 0.25, 0, 0);
  const capYTop = y3 + capH;
  emitLoft(
    f,
    f.b.g,
    capBot,
    capTop,
    y3 + 0.003,
    capYTop,
    dayGlassTint(crystal, COOL_LIT, on, 0.16),
    dayGlassTint(parapetCol, COOL_LIT, on, 0.16),
    on ? 0.21 : 0,
    true
  );
  for (let i = 0; i < capBot.length; i++) {
    const j = (i + 1) % capBot.length;
    emitStrut(f, met, [capBot[i][0], y3 + 0.005, capBot[i][1]], [capTop[i][0], capYTop + 0.004, capTop[i][1]], 0.007, parapetCol);
    emitStrut(f, met, [capTop[i][0], capYTop + 0.006, capTop[i][1]], [capTop[j][0], capYTop + 0.006, capTop[j][1]], 0.007, parapetCol);
  }
  // Crisp metallic crown tip
  f.cyl(met, 0, capYTop + 0.012, 0, 0.010, 0.10, parapetCol, 6, 0.003);
  f.box(s, 0, y3 + 0.004, 0, halfS * 0.50, 0.03, halfS * 0.50, green);
}
