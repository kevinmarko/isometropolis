/**
 * Paris architectural style expansion II — 20 high-craft, watertight 3D procedural buildings
 * spanning all 3 densities (Low D1, Medium D2, High D3 / Age 3 Real-World Parisian Skyscrapers):
 *
 *  - Low Density (D1, 4):
 *      1. buildParisMaraisTownhouse — Le Marais Half-Timber & Limestone House
 *      2. buildParisBookshop        — Left Bank Librairie & Café
 *      3. buildParisButteCottage    — Butte-aux-Cailles Town Cottage
 *      4. buildParisBrasserie       — Belle Époque Corner Brasserie
 *
 *  - Medium Density (D2, 6):
 *      5. buildParisBeauxArtsBank   — Beaux-Arts Limestone Bank
 *      6. buildParisPassageArcade   — Covered Passage Gallery
 *      7. buildParisOperaImmeuble   — Grands Boulevards Balcony Block
 *      8. buildParisArtNouveau      — 16th Arrondissement Art Nouveau Block
 *      9. buildParisBercyBrick      — Bercy Polychrome Brick Loft
 *     10. buildParisRiveGaucheModern — Paris Rive Gauche Contemporary Block
 *
 *  - High Density / Age 3 Skyscrapers (D3, 10):
 *     11. buildParisTourDuo         — Tours Duo (Jean Nouvel)
 *     12. buildParisTourD2          — Tour D2 (La Défense, diagrid ovoid)
 *     13. buildParisTourCarpeDiem   — Tour Carpe Diem (faceted diamond glass + notched sky garden)
 *     14. buildParisTourTrinity     — Tour Trinity (offset glass blades + exposed elevator spine)
 *     15. buildParisCoeurDefense    — Cœur Défense (twin curved-bow slabs + glazed atrium bridge)
 *     16. buildParisTourAreva       — Tour Areva / Tour Fiat (obsidian-black granite monolith)
 *     17. buildParisTourEqho        — Tour Eqho (curved-lens elliptical tower + sun-shading bands)
 *     18. buildParisTourGranite     — Tour Granite (triangular-prism tower + angled prow spire)
 *     19. buildParisTourT1          — Tour T1 / Engie (curved folded-glass sail + diagonal crest)
 *     20. buildParisTribunal        — Tribunal de Paris (Renzo Piano stacked terraced glass slabs)
 */
import { RGB, mix, rgb, shade } from '../../geoKit.ts';
import {
  FLOOR_H,
  Lot,
  P,
  balconyRow,
  bayStack,
  chimneyStack,
  cornice,
  detail,
  hash01,
  lampPost,
  pad,
  pitchedRoof,
  plinth,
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
// Parisian Material Palette
// ---------------------------------------------------------------------------
const PARIS_CREAM = rgb('#e6ddcc');
const PARIS_LIMESTONE = rgb('#dfd4be');
const PARIS_PLASTER = rgb('#efe5d2');
const PARIS_OAK = rgb('#4a3425');
const PARIS_SLATE = rgb('#5b6b80');
const PARIS_ZINC = rgb('#6b7f94');
const PARIS_BRICK_CHIMNEY = rgb('#a9543e');
const PARIS_LIBRAIRIE_GREEN = rgb('#1d523e');
const PARIS_SHUTTER_SAGE = rgb('#4e6b5c');
const PARIS_BUTTE_OCHRE = rgb('#e7c28e');
const PARIS_TERRACOTTA = rgb('#b95f40');
const PARIS_ROSE_SLATE = rgb('#8a635a');
const PARIS_BRASSERIE_WINE = rgb('#7a1e28');
const PARIS_GOLD = rgb('#d4ac4b');
const PARIS_COPPER_VERDIGRIS = rgb('#5a9883');
const PARIS_ART_NOUVEAU_STONE = rgb('#e8dcc4');
const PARIS_BERCY_OCHRE = rgb('#d3a569');
const PARIS_BERCY_RED = rgb('#9c4135');
const PARIS_RIVE_WHITE = rgb('#eceae4');
const PARIS_ALUMINUM = rgb('#cfd6de');
const PARIS_SKY_GREEN = rgb('#4d8346');
const PARIS_DARK_LOBBY = rgb('#26323e');

const DUO_GLASS = rgb('#5f86a6');
const DUO_SILVER = rgb('#d8dfe6');
const D2_WHITE = rgb('#eef2f6');
const D2_GLASS = rgb('#527c9e');
const CARPE_GLASS = rgb('#7aa6c0');
const CARPE_SILVER = rgb('#d8e2ea');
const TRINITY_GLASS = rgb('#6290b2');
const TRINITY_WHITE = rgb('#e4eaf0');
const COEUR_SILVER = rgb('#dce2e8');
const COEUR_GLASS = rgb('#6288a8');
const COEUR_ATRIUM = rgb('#88b4d0');
const AREVA_OBSIDIAN = rgb('#47566c');
const AREVA_GLASS = rgb('#587799');
const EQHO_GLASS = rgb('#5283ac');
const EQHO_SILVER = rgb('#d1dae2');
const GRANITE_CONCRETE = rgb('#d8dde3');
const GRANITE_GLASS = rgb('#4c7785');
const T1_GLASS = rgb('#75a4c2');
const T1_WHITE = rgb('#e7edf2');
const TRIBUNAL_GLASS = rgb('#8bb7cf');
const TRIBUNAL_WHITE = rgb('#eef1f4');

/** Safe lot-pad helper keeping every vertex strictly inside [-hu+0.03, hu-0.03] × [-hv+0.03, hv-0.03]. */
function safePad(lot: Lot, col: RGB): void {
  const { f, hu, hv } = lot;
  pad(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, col, 0, 0.01);
}

// ============================================================================
// D1 — LOW DENSITY (4 BUILDERS)
// ============================================================================

/**
 * 1. Le Marais Half-Timber & Limestone House
 * Warm cream limestone ground story, dark oak timber-framed upper gables, steep slate roof & twin brick chimneys.
 */
export function buildParisMaraisTownhouse(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const limestone = wc(PARIS_LIMESTONE);
  const trim = wc(shade(PARIS_CREAM, 1.07));
  const plaster = wc(PARIS_PLASTER);
  const oak = wc(PARIS_OAK);
  const slate = wc(PARIS_SLATE);
  const brick = wc(PARIS_BRICK_CHIMNEY);

  safePad(lot, wc(P.concrete[2]));

  // Slightly inset stone ground story so the half-timber upper story jets cleanly over it
  const gu0 = u0 + 0.025;
  const gu1 = u1 - 0.025;
  const gv0 = v0 + 0.025;
  const gv1 = v1 - 0.025;
  const yGround = windowedBlock(
    f,
    gu0,
    gv0,
    gu1,
    gv1,
    0.012,
    1,
    { wall: limestone, trim, roof: slate, lit, boarded, parapet: false, shop: false },
    seed
  );

  // Carved stone portal surround + warm Marais doorway transom lantern (sleek glass in day, warm glow at night)
  const doorW = Math.min(0.14, (gu1 - gu0) * 0.28);
  f.box(s, 0, 0.012, gv1 + 0.008, doorW + 0.028, FLOOR_H * 0.78, 0.010, trim);
  f.box(s, 0, 0.012, gv1 + 0.014, doorW, FLOOR_H * 0.68, 0.006, oak);
  f.box(f.b.g, 0, 0.012 + FLOOR_H * 0.72, gv1 + 0.018, doorW * 0.65, 0.018, 0.006, dayGlassTint(P.winDay, WARM_LIT, on, 0.16), {
    e: on ? 0.68 : 0,
  });

  // Jetted oak bressummer corbel sill + 2-story half-timbered upper body
  const uu0 = u0 + 0.010;
  const uu1 = u1 - 0.010;
  const uv0 = v0 + 0.010;
  const uv1 = v1 - 0.010;
  f.rbox(s, uu0 - 0.004, uv0 - 0.004, uu1 + 0.004, uv1 + 0.004, yGround + 0.002, 0.014, oak);

  const upperFl = clampFloorCount(lot, 2, 2);
  const yUpperBase = yGround + 0.018;
  const yTop = windowedBlock(
    f,
    uu0,
    uv0,
    uu1,
    uv1,
    yUpperBase,
    upperFl,
    { wall: plaster, trim: oak, roof: slate, lit, boarded, parapet: false },
    seed + 19
  );

  // Authentic Le Marais dark oak half-timber framing (vertical posts at +0.007, horizontal rails at +0.011, diagonal braces)
  const upperH = yTop - yUpperBase;
  const bays = Math.max(2, Math.round((uu1 - uu0) / 0.24));
  for (const sideV of [uv1, uv0]) {
    const dir = sideV === uv1 ? 1 : -1;
    // Vertical oak posts (offset strictly proud of wall & windows)
    for (let i = 0; i <= bays; i++) {
      const pu = uu0 + 0.012 + (i / bays) * (uu1 - uu0 - 0.024);
      f.box(s, pu, yUpperBase + 0.002, sideV + dir * 0.007, 0.012, upperH - 0.004, 0.008, oak);
    }
    // Horizontal mid-story oak rail (slightly prouder than posts -> zero coplanar overlap)
    const yMid = yUpperBase + upperH * 0.5;
    f.box(s, 0, yMid - 0.006, sideV + dir * 0.012, uu1 - uu0 - 0.008, 0.012, 0.006, oak);
    f.box(s, 0, yTop - 0.012, sideV + dir * 0.012, uu1 - uu0 - 0.008, 0.012, 0.006, oak);

    // Corner diagonal St. Andrew oak braces
    const span = (uu1 - uu0 - 0.024) / bays;
    emitStrut(f, s, [uu0 + 0.02, yUpperBase + 0.01, sideV + dir * 0.011], [uu0 + 0.02 + span * 0.85, yMid - 0.01, sideV + dir * 0.011], 0.005, oak);
    emitStrut(f, s, [uu1 - 0.02, yUpperBase + 0.01, sideV + dir * 0.011], [uu1 - 0.02 - span * 0.85, yMid - 0.01, sideV + dir * 0.011], 0.005, oak);
  }

  // Steep Parisian slate gable roof + twin brick chimney stacks (kept in far LOD for crisp silhouette)
  const roofH = Math.max(0.14, Math.min(0.24, Math.min(w, d) * 0.22));
  const roofTop = pitchedRoof(f, uu0, uv0, uu1, uv1, yTop + 0.002, roofH, slate, {
    kind: 'gable',
    overhang: 0.016,
    lit: boarded ? 0 : lit,
    seed: seed + 31,
    trim: oak,
  });

  const chimOff = Math.max(0.12, (uu1 - uu0) * 0.28);
  chimneyStack(f, -chimOff, -0.02, roofTop - 0.05, 0.075, brick);
  chimneyStack(f, chimOff, 0.02, roofTop - 0.05, 0.075, brick);
}

/**
 * 2. Left Bank Librairie & Café
 * Forest-green wooden storefront with striped awning & outdoor bookstall plinth, warm cream shuttered upper stories & zinc mansard.
 */
export function buildParisBookshop(lot: Lot): void {
  const { f, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const cream = wc(PARIS_CREAM);
  const trim = wc(shade(PARIS_CREAM, 1.08));
  const zinc = wc(PARIS_ZINC);
  const greenWood = wc(PARIS_LIBRAIRIE_GREEN);
  const shutter = wc(PARIS_SHUTTER_SAGE);
  const bookCols: RGB[] = [wc(PARIS_BRASSERIE_WINE), wc(PARIS_GOLD), wc(rgb('#2c5c8a')), wc(PARIS_TERRACOTTA)];

  safePad(lot, wc(P.concrete[2]));

  // Pull front facade back by 0.035 so striped awning & bouquiniste bookstalls stay strictly inside lot bounds
  const bv1 = v1 - 0.035;
  const floors = clampFloorCount(lot, 3, 3);
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    bv1,
    0.012,
    floors,
    { wall: cream, trim, roof: zinc, lit, boarded, parapet: false, shop: true },
    seed
  );

  // Forest-green painted wooden librairie shopfront surround (pilasters + cornice fascia, proud of wall)
  const gH = FLOOR_H * 1.05;
  const sideW = Math.min(0.055, w * 0.09);
  f.box(s, u0 + sideW * 0.5 + 0.008, 0.012, bv1 + 0.007, sideW, gH, 0.008, greenWood);
  f.box(s, u1 - sideW * 0.5 - 0.008, 0.012, bv1 + 0.007, sideW, gH, 0.008, greenWood);
  f.box(s, 0, 0.012 + gH * 0.84, bv1 + 0.009, w - 0.016, 0.028, 0.010, greenWood);

  // Painted forest-green "LIBRAIRIE" fascia signboard (subtle daytime tint, warm glow at night; never emissive when !on)
  f.box(
    on ? f.b.e : s,
    0,
    0.012 + gH * 0.88,
    bv1 + 0.016,
    Math.min(0.46, w * 0.58),
    0.018,
    0.005,
    dayGlassTint(shade(greenWood, 0.80), WARM_LIT, on, 0.16),
    { e: on ? 0.68 : 0 }
  );

  // Forest-green & cream striped café/bookshop awning
  stripedAwning(f, 0, u0 + 0.025, u1 - 0.025, bv1 + 0.014, 0.012 + gH * 0.78, 0.044, greenWood, cream);

  // Upper floor shuttered French windows accents (near-only detail, proud of wall)
  detail(f, () => {
    const bays = Math.max(2, Math.min(5, Math.round(w / 0.24)));
    for (let fl = 1; fl < floors; fl++) {
      const fy = 0.012 + fl * FLOOR_H + FLOOR_H * 0.22;
      const shH = FLOOR_H * 0.56;
      for (let i = 0; i < bays; i++) {
        const cu = u0 + ((i + 0.5) / bays) * w;
        const offU = Math.min(0.046, (w / bays) * 0.30);
        f.box(s, cu - offU, fy, bv1 + 0.007, 0.014, shH, 0.006, shutter);
        f.box(s, cu + offU, fy, bv1 + 0.007, 0.014, shH, 0.006, shutter);
      }
    }

    // Outdoor Left Bank bouquiniste green wooden bookstall plinths with colorful book rows
    const stallV = Math.min(hv - 0.045, bv1 + 0.032);
    const stallW = Math.min(0.20, w * 0.26);
    for (const side of [-1, 1]) {
      const su = side * (w * 0.27);
      f.box(s, su, 0.012, stallV, stallW, 0.036, 0.028, greenWood);
      for (let k = 0; k < 3; k++) {
        const bu = su + (k - 1) * (stallW * 0.28);
        f.box(s, bu, 0.050, stallV, stallW * 0.22, 0.014, 0.018, bookCols[(k + (side > 0 ? 2 : 0)) % bookCols.length]);
      }
    }
    if (!boarded) lampPost(f, u1 - 0.035, Math.min(hv - 0.04, bv1 + 0.045), 0.01, 0.085, on);
  });

  cornice(f, u0, v0, u1, bv1, yTop + 0.003, trim, 0.018, 0.018);
  mansard(f, u0, v0, u1, bv1, yTop + 0.024, 0.105, zinc, boarded ? 0 : lit, seed + 13);
}

/**
 * 3. Butte-aux-Cailles Town Cottage
 * Warm pastel-ochre stucco cottage with arched window trim, terracotta pitched roof & low stone garden wall.
 */
export function buildParisButteCottage(lot: Lot): void {
  const { f, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const ochre = wc(lot.r(701) < 0.5 ? PARIS_BUTTE_OCHRE : rgb('#e5b996'));
  const trim = wc(PARIS_CREAM);
  const clay = wc(PARIS_ROSE_SLATE);
  const doorWood = wc(PARIS_SHUTTER_SAGE);
  const hedge = wc(P.hedge);

  safePad(lot, wc(P.lawn));

  // Cozy village setback with front garden courtyard
  const insU = Math.min(0.085, w * 0.11);
  const bu0 = u0 + insU;
  const bu1 = u1 - insU;
  const bv0 = v0 + Math.min(0.06, d * 0.08);
  const bv1 = v1 - Math.min(0.14, d * 0.19);
  const bw = bu1 - bu0;

  // Cobblestone garden entry path from street gate to cottage door
  const pathW = Math.min(0.16, bw * 0.28);
  f.rbox(s, -pathW * 0.5, bv1 + 0.004, pathW * 0.5, hv - 0.04, 0.011, 0.005, wc(P.paving));

  plinth(f, bu0, bv0, bu1, bv1, 0.012, 0.026, trim, 0.006);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.040,
    2,
    { wall: ochre, trim, roof: clay, lit, boarded, parapet: false },
    seed
  );

  // Cream arched window trim moldings & wooden cottage entry door with warm glowing porch lantern
  const bays = Math.max(2, Math.min(4, Math.round(bw / 0.24)));
  for (let i = 0; i < bays; i++) {
    const cu = bu0 + ((i + 0.5) / bays) * bw;
    // Upper-story stepped arched crown molding (non-coplanar, proud of facade)
    const wyTop = 0.040 + FLOOR_H * 1.82;
    f.box(s, cu, wyTop, bv1 + 0.008, 0.072, 0.010, 0.008, trim);
    f.box(s, cu, wyTop + 0.011, bv1 + 0.008, 0.044, 0.010, 0.008, trim);
  }
  const dW = Math.min(0.11, bw * 0.22);
  f.box(s, 0, 0.040, bv1 + 0.008, dW + 0.022, FLOOR_H * 0.78, 0.008, trim);
  f.box(s, 0, 0.040, bv1 + 0.014, dW, FLOOR_H * 0.70, 0.005, doorWood);
  f.box(f.b.g, 0, 0.040 + FLOOR_H * 0.75, bv1 + 0.017, dW * 0.55, 0.016, 0.005, dayGlassTint(P.winDay, WARM_LIT, on, 0.16), {
    e: on ? 0.68 : 0,
  });

  // Steep terracotta pitched roof + stucco/brick chimney
  const roofH = Math.max(0.13, Math.min(0.21, Math.min(bw, bv1 - bv0) * 0.25));
  const roofTop = pitchedRoof(f, bu0, bv0, bu1, bv1, yTop + 0.002, roofH, clay, {
    kind: 'gable',
    overhang: 0.020,
    lit: boarded ? 0 : lit,
    seed: seed + 7,
    trim,
  });
  chimneyStack(f, bu0 + bw * 0.22, (bv0 + bv1) * 0.5, roofTop - 0.04, 0.068, clay);

  // Low cream limestone garden wall framing the front courtyard with gate piers & trimmed hedges
  const wallV = hv - 0.042;
  const gateHalf = pathW * 0.5 + 0.012;
  if (u1 - gateHalf > 0.05) {
    f.rbox(s, u0 + 0.01, wallV - 0.010, -gateHalf, wallV + 0.010, 0.012, 0.032, trim);
    f.rbox(s, gateHalf, wallV - 0.010, u1 - 0.01, wallV + 0.010, 0.012, 0.032, trim);
    f.box(s, -gateHalf - 0.010, 0.012, wallV, 0.024, 0.046, 0.024, shade(trim, 1.05));
    f.box(s, gateHalf + 0.010, 0.012, wallV, 0.024, 0.046, 0.024, shade(trim, 1.05));
  }
  detail(f, () => {
    const hedgeV = (bv1 + wallV) * 0.5;
    if (u1 - gateHalf > 0.12) {
      f.rbox(s, bu0 + 0.01, hedgeV - 0.022, -gateHalf - 0.02, hedgeV + 0.022, 0.012, 0.038, hedge);
      f.rbox(s, gateHalf + 0.02, hedgeV - 0.022, bu1 - 0.01, hedgeV + 0.022, 0.012, 0.038, hedge);
    }
  });
  parisKerb(lot);
}

/**
 * 4. Belle Époque Corner Brasserie
 * Burgundy-and-gold canopy wrapping corner entrance, warm glowing brasserie windows, limestone upper floor with wrought-iron balcony & mansard.
 */
export function buildParisBrasserie(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const cream = wc(PARIS_CREAM);
  const trim = wc(shade(PARIS_CREAM, 1.08));
  const zinc = wc(PARIS_ZINC);
  const wine = wc(PARIS_BRASSERIE_WINE);
  const gold = wc(PARIS_GOLD);

  safePad(lot, wc(P.concrete[2]));

  // Inset +u and +v walls slightly so the wrapping corner canopy & balconies stay strictly inside lot bounds
  const bu1 = u1 - 0.032;
  const bv1 = v1 - 0.032;
  const bw = bu1 - u0;
  const bd = bv1 - v0;

  const floors = clampFloorCount(lot, 2, 3);
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    bu1,
    bv1,
    0.012,
    floors,
    { wall: cream, trim, roof: zinc, lit, boarded, parapet: false, shop: true },
    seed
  );

  // Belle Époque mahogany/burgundy paneling & warm glowing corner brasserie windows on both +v and +u
  const gH = FLOOR_H * 1.04;
  const winH = gH * 0.56;
  const winY = 0.012 + gH * 0.16;
  const winBat = f.b.g;
  const winCol = dayGlassTint(P.winDay, WARM_LIT, on, 0.16);
  const winE = on ? 0.72 : 0;

  // Front (+v) brasserie glazing & gilded transom strip
  f.box(s, (u0 + bu1) * 0.5, 0.012, bv1 + 0.006, bw - 0.02, gH * 0.14, 0.008, wine);
  f.box(winBat, (u0 + bu1) * 0.5, winY, bv1 + 0.007, bw - 0.04, winH, 0.006, winCol, { e: winE });
  // Corner right (+u) brasserie glazing
  f.box(s, bu1 + 0.006, 0.012, (v0 + bv1) * 0.5, 0.008, gH * 0.14, bd - 0.02, wine);
  f.box(winBat, bu1 + 0.007, winY, (v0 + bv1) * 0.5, 0.006, winH, bd - 0.04, winCol, { e: winE });

  // Burgundy-and-gold canopy wrapping the (+u, +v) corner cleanly with non-overlapping L-segments
  const canY = 0.012 + gH * 0.80;
  const canD = 0.042;
  // Front canopy arm along +v (runs full width + corner return)
  f.rbox(s, u0 + 0.012, bv1 + 0.004, bu1 + canD, bv1 + canD, canY, 0.022, wine, { top: shade(wine, 0.88) });
  // Gold valance trim along front edge
  f.rbox(met, u0 + 0.010, bv1 + canD + 0.001, bu1 + canD + 0.002, bv1 + canD + 0.007, canY - 0.002, 0.012, gold);
  // Right canopy arm along +u (stops flush before front arm at bv1 + 0.002 -> zero coplanar overlap!)
  f.rbox(s, bu1 + 0.004, v0 + 0.012, bu1 + canD, bv1 + 0.002, canY, 0.022, wine, { top: shade(wine, 0.88) });
  f.rbox(met, bu1 + canD + 0.001, v0 + 0.010, bu1 + canD + 0.007, bv1 + 0.002, canY - 0.002, 0.012, gold);

  // Upper floor continuous wrought-iron balcony wrapping front & corner side
  const balcY = 0.012 + FLOOR_H * 1.08;
  balconyRow(f, u0 + 0.016, bu1 - 0.012, bv1, balcY, 0.026, trim, IRON_DARK, true, 0);
  balconyRow(f, v0 + 0.016, bv1 - 0.012, bu1, balcY, 0.026, trim, IRON_DARK, true, 1);

  cornice(f, u0, v0, bu1, bv1, yTop + 0.003, trim, 0.018, 0.018);
  mansard(f, u0, v0, bu1, bv1, yTop + 0.024, 0.105, zinc, boarded ? 0 : lit, seed + 17);

  detail(f, () => {
    const tv = Math.min(hv - 0.038, bv1 + 0.044);
    for (const tu of [-bw * 0.25, bw * 0.18]) {
      f.cyl(s, tu, 0.012, tv, 0.020, 0.026, cream, 6, 0.020);
    }
    if (!boarded) lampPost(f, Math.min(hu - 0.038, bu1 + 0.040), tv, 0.01, 0.088, on);
  });
  void w;
  void d;
}

// ============================================================================
// D2 — MEDIUM DENSITY (6 BUILDERS)
// ============================================================================

/**
 * 5. Beaux-Arts Limestone Bank
 * Rusticated stone arched base, paired fluted classical columns, triangular pediment & shallow zinc dome.
 */
export function buildParisBeauxArtsBank(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const limestone = wc(PARIS_LIMESTONE);
  const cream = wc(PARIS_CREAM);
  const trim = wc(shade(PARIS_CREAM, 1.08));
  const zinc = wc(PARIS_ZINC);
  const gold = wc(PARIS_GOLD);

  safePad(lot, wc(P.concrete[2]));

  // Pull front facade back to accommodate monumental Beaux-Arts portico cleanly inside lot bounds
  const portDepth = Math.min(0.11, d * 0.14);
  const bv1 = v1 - portDepth;
  const baseH = FLOOR_H * 1.25;

  // Rusticated limestone base with horizontal coursing channels & tall glowing banking-hall arched windows
  plinth(f, u0, v0, u1, bv1, 0.012, 0.028, shade(limestone, 0.92), 0.006);
  const yBaseStart = 0.042;
  f.rbox(s, u0, v0, u1, bv1, yBaseStart, baseH, shade(limestone, 0.95), { top: trim });

  // Horizontal rustication grooves (proud stone ashlar courses on front & sides)
  for (let k = 0; k < 3; k++) {
    const ry = yBaseStart + 0.016 + k * (baseH * 0.28);
    f.box(s, 0, ry, bv1 + 0.005, w - 0.012, 0.012, 0.006, trim);
  }
  // Banking hall tall glazed windows on base
  const hallBays = Math.max(2, Math.min(4, Math.round(w / 0.26)));
  for (let i = 0; i < hallBays; i++) {
    const wu = u0 + ((i + 0.5) / hallBays) * w;
    const ww = Math.min(0.08, (w / hallBays) * 0.48);
    f.box(f.b.g, wu, yBaseStart + 0.022, bv1 + 0.008, ww, baseH * 0.62, 0.005, dayGlassTint(P.winDay, WARM_LIT, on, 0.16), {
      e: on ? 0.62 : 0,
    });
  }

  // Upper piano-nobile banking stories (3–4 floors)
  const upperFl = Math.max(2, Math.min(4, Math.round(2.6 * Math.min(1.4, heightScale))));
  const yUpperStart = yBaseStart + baseH + 0.003;
  const yTop = windowedBlock(
    f,
    u0 + 0.006,
    v0 + 0.006,
    u1 - 0.006,
    bv1 - 0.006,
    yUpperStart,
    upperFl,
    { wall: cream, trim, roof: zinc, lit, boarded, parapet: false },
    seed + 11
  );

  // Monumental Beaux-Arts Portico: stone steps, paired fluted classical columns, entablature & triangular pediment
  const portHalfW = Math.min(w * 0.42, w * 0.5 - 0.03);
  const stepV = v1 - 0.006;
  f.rbox(s, -portHalfW, bv1 + 0.002, portHalfW, stepV, 0.012, 0.022, shade(trim, 0.94));
  f.rbox(s, -portHalfW + 0.01, bv1 + 0.002, portHalfW - 0.01, stepV - 0.012, 0.036, 0.018, trim);

  const colY = 0.056;
  const colH = yTop - colY - 0.036;
  const colV = bv1 + portDepth * 0.62;
  const colR = Math.max(0.014, Math.min(0.026, portHalfW * 0.08));
  // Paired Beaux-Arts columns (two outer pairs framing central entrance)
  const colUs =
    portHalfW >= 0.28
      ? [-portHalfW * 0.84, -portHalfW * 0.62, -portHalfW * 0.22, portHalfW * 0.22, portHalfW * 0.62, portHalfW * 0.84]
      : [-portHalfW * 0.75, -portHalfW * 0.25, portHalfW * 0.25, portHalfW * 0.75];
  for (const cu of colUs) {
    f.cyl(s, cu, colY, colV, colR, colH, trim, 8, colR * 0.92, trim);
    f.box(s, cu, colY + colH - 0.010, colV, colR * 2.5, 0.012, colR * 2.5, shade(trim, 1.05));
  }

  // Entablature & crisp triangular Beaux-Arts pediment
  const entY = colY + colH + 0.002;
  f.rbox(s, -portHalfW - 0.008, bv1 + 0.002, portHalfW + 0.008, stepV - 0.004, entY, 0.034, trim);
  const pedY = entY + 0.036;
  const pedH = Math.min(0.11, portHalfW * 0.32);
  const pedV0 = bv1 + 0.004;
  const pedV1 = stepV - 0.006;
  // Front tympanum triangle & pitched pediment slopes (strictly outward normals)
  f.tri(s, [-portHalfW, pedY, pedV1], [portHalfW, pedY, pedV1], [0, pedY + pedH, pedV1], shade(cream, 0.96));
  f.tri(s, [portHalfW, pedY, pedV0], [-portHalfW, pedY, pedV0], [0, pedY + pedH, pedV0], shade(cream, 0.90));
  f.quad(s, [-portHalfW, pedY, pedV1], [0, pedY + pedH, pedV1], [0, pedY + pedH, pedV0], [-portHalfW, pedY, pedV0], zinc);
  f.quad(s, [0, pedY + pedH, pedV1], [portHalfW, pedY, pedV1], [portHalfW, pedY, pedV0], [0, pedY + pedH, pedV0], shade(zinc, 0.92));
  // Gilded medallion emblem in pediment tympanum
  f.cyl(met, 0, pedY + pedH * 0.28, pedV1 + 0.004, Math.min(0.022, pedH * 0.22), 0.008, gold, 8, Math.min(0.022, pedH * 0.22));

  // Bold cornice + stone balustrade parapet
  cornice(f, u0, v0, u1, bv1, yTop + 0.003, trim, 0.020, 0.018);

  // Shallow Parisian Beaux-Arts zinc dome on drum (far-LOD skyline crown!)
  const domeR = Math.max(0.11, Math.min(w, bv1 - v0) * 0.30);
  const drumY = yTop + 0.026;
  const drumH = Math.max(0.045, domeR * 0.36);
  const domeCv = (v0 + bv1) * 0.5;
  f.cyl(s, 0, drumY, domeCv, domeR * 1.04, drumH, trim, 12, domeR * 1.04, trim);
  f.cyl(
    f.b.g,
    0,
    drumY + drumH * 0.22,
    domeCv,
    domeR * 1.06,
    drumH * 0.45,
    dayGlassTint(P.winDay, WARM_LIT, on, 0.16),
    12,
    domeR * 1.06,
    undefined,
    on ? 0.60 : 0
  );
  const domeBase = drumY + drumH + 0.002;
  f.dome(s, 0, domeBase, domeCv, domeR, zinc, 12, 5, 0.72);
  const domeApex = domeBase + domeR * 0.72;
  f.cyl(met, 0, domeApex + 0.002, domeCv, 0.012, 0.055, gold, 6, 0.003);
}

/**
 * 6. Covered Passage Gallery (Passage Jouffroy / Galerie Vivienne)
 * Two flanking Haussmann cream-stone wings bridged by a dramatic pitched glass-and-iron skylight roof spine.
 */
export function buildParisPassageArcade(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const cream = wc(PARIS_CREAM);
  const trim = wc(shade(PARIS_CREAM, 1.08));
  const zinc = wc(PARIS_ZINC);
  const glass = wc(rgb('#78a6c4'));
  const mosaic = wc(rgb('#d8ceba'));

  safePad(lot, mosaic);

  // Split lot into two Haussmann wings flanking a central pedestrian gallery
  const gapHalf = Math.max(0.095, w * 0.175);
  const leftU1 = -gapHalf;
  const rightU0 = gapHalf;
  const floors = Math.max(3, Math.min(5, Math.round(3.4 * Math.min(1.4, heightScale))));

  const yL = windowedBlock(
    f,
    u0,
    v0,
    leftU1,
    v1,
    0.012,
    floors,
    { wall: cream, trim, roof: zinc, lit, boarded, parapet: false, shop: true },
    seed
  );
  const yR = windowedBlock(
    f,
    rightU0,
    v0,
    u1,
    v1,
    0.012,
    floors,
    { wall: cream, trim, roof: zinc, lit, boarded, parapet: false, shop: true },
    seed + 23
  );
  mansard(f, u0, v0, leftU1, v1, yL + 0.003, 0.095, zinc, boarded ? 0 : lit, seed);
  mansard(f, rightU0, v0, u1, v1, yR + 0.003, 0.095, zinc, boarded ? 0 : lit, seed + 23);

  // Central Covered Passage: stone entrance arch portals at +v & -v + pitched glass-and-iron skylight roof spine!
  const skyY = 0.012 + Math.max(1.8, floors * 0.58) * FLOOR_H;
  const rise = Math.max(0.085, gapHalf * 0.72);
  const pgU0 = leftU1 + 0.003;
  const pgU1 = rightU0 - 0.003;
  const pgV0 = v0 + 0.014;
  const pgV1 = v1 - 0.014;

  // Entrance portal lintel beams at front & back
  const portH = FLOOR_H * 1.15;
  for (const pv of [v1 - 0.012, v0 + 0.012]) {
    f.box(s, 0, 0.012 + portH, pv, (pgU1 - pgU0) - 0.002, 0.028, 0.020, trim);
    f.box(met, 0, 0.012 + portH + 0.030, pv, (pgU1 - pgU0) - 0.006, 0.012, 0.014, IRON_DARK);
  }

  // Opaque interior gallery backing slab below skylight so there are zero see-through gaps
  f.rbox(s, pgU0, pgV0, pgU1, pgV1, skyY - 0.018, 0.016, dayGlassTint(shade(cream, 0.86), WARM_LIT, on, 0.16));

  // Dramatic pitched glass skylight roof spanning between the two wings (ridge runs along v!)
  const skyBat = f.b.g;
  const skyCol = dayGlassTint(glass, WARM_LIT, on, 0.16);
  const skyE = on ? 0.64 : 0;
  // Right slope (+u facing) and left slope (-u facing) — verified outward normals!
  f.quad(skyBat, [pgU1, skyY, pgV1], [pgU1, skyY, pgV0], [0, skyY + rise, pgV0], [0, skyY + rise, pgV1], skyCol, skyE);
  f.quad(skyBat, [pgU0, skyY, pgV0], [pgU0, skyY, pgV1], [0, skyY + rise, pgV1], [0, skyY + rise, pgV0], shade(skyCol, 0.94), skyE);
  // Glazed gable ends at +v and -v
  f.tri(skyBat, [pgU0, skyY, pgV1], [pgU1, skyY, pgV1], [0, skyY + rise, pgV1], shade(skyCol, 0.92), skyE);
  f.tri(skyBat, [pgU1, skyY, pgV0], [pgU0, skyY, pgV0], [0, skyY + rise, pgV0], shade(skyCol, 0.90), skyE);

  // Dark wrought-iron ridge spine & arched skylight ribs proud of glass
  emitStrut(f, met, [0, skyY + rise + 0.007, pgV0], [0, skyY + rise + 0.007, pgV1], 0.007, IRON_DARK);
  const ribN = Math.max(3, Math.round(d / 0.34));
  for (let i = 0; i <= ribN; i++) {
    const rv = pgV0 + (i / ribN) * (pgV1 - pgV0);
    emitStrut(f, met, [pgU0, skyY + 0.006, rv], [0, skyY + rise + 0.007, rv], 0.005, IRON_DARK);
    emitStrut(f, met, [pgU1, skyY + 0.006, rv], [0, skyY + rise + 0.007, rv], 0.005, IRON_DARK);
  }

  // Hanging passage milk-glass globe lantern at entrance (warm glow at night without daytime yellow glare)
  const globeCol = dayGlassTint(wc(rgb('#d8d2c4')), WARM_LIT, on, 0.16);
  f.cyl(f.b.g, 0, 0.012 + portH - 0.022, v1 - 0.012, 0.015, 0.021, globeCol, 8, 0.015, globeCol, on ? 0.74 : 0);
}

/**
 * 7. Grands Boulevards Balcony Block (Opéra Immeuble)
 * Signature Haussmann continuous wrought-iron balconies on the 2nd and 5th floors, steep zinc mansard with oeil-de-boeuf dormer bays.
 */
export function buildParisOperaImmeuble(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const cream = wc(PARIS_CREAM);
  const trim = wc(shade(PARIS_CREAM, 1.07));
  const zinc = wc(PARIS_ZINC);
  const brick = wc(PARIS_BRICK_CHIMNEY);

  safePad(lot, wc(P.concrete[2]));

  // Inset walls slightly so continuous 2nd- and 5th-floor wrought-iron balconies fit cleanly inside lot bounds
  const bu0 = u0 + 0.022;
  const bu1 = u1 - 0.022;
  const bv0 = v0 + 0.022;
  const bv1 = v1 - 0.022;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  const floors = Math.max(5, Math.min(6, Math.round(5.0 * Math.min(1.25, heightScale))));
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    floors,
    { wall: cream, trim, roof: zinc, lit, boarded, parapet: false, shop: true },
    seed
  );

  // Signature Haussmann continuous wrought-iron *filant* balconies on 2nd floor (étage noble) AND 5th floor!
  const balcFloors = [2, floors - 1];
  for (const fl of balcFloors) {
    const by = 0.012 + fl * FLOOR_H;
    // Continuous stone balcony slab & dark wrought-iron railing on front (+v) and flanking sides (+u, -u)
    balconyRow(f, bu0 + 0.008, bu1 - 0.008, bv1, by, 0.028, trim, IRON_DARK, true, 0);
    balconyRow(f, bv0 + 0.012, bv1 - 0.012, bu1, by, 0.022, trim, IRON_DARK, true, 1);
    balconyRow(f, bv0 + 0.012, bv1 - 0.012, bu0, by, 0.022, trim, IRON_DARK, true, 3);
    // Core far-visible projecting stone string-course band under each balcony
    f.box(s, 0, by - 0.010, bv1 + 0.008, bw + 0.012, 0.011, 0.010, trim);
  }

  // Bold Haussmann modillion cornice & steep zinc mansard roof
  cornice(f, bu0, bv0, bu1, bv1, yTop + 0.003, trim, 0.022, 0.022);
  const mansY = yTop + 0.028;
  const mansH = 0.125;
  const mansTop = mansard(f, bu0, bv0, bu1, bv1, mansY, mansH, zinc, boarded ? 0 : lit, seed + 5);

  // Sculpted stone *oeil-de-boeuf* dormer bays along front mansard slope
  const dormN = Math.max(2, Math.min(5, Math.round(bw / 0.25)));
  const dormV = bv1 - 0.020;
  for (let i = 0; i < dormN; i++) {
    const du = bu0 + ((i + 0.5) / dormN) * bw;
    f.box(s, du, mansY + 0.012, dormV, 0.064, 0.072, 0.036, trim, { top: zinc });
    const dLit = on && (i === 0 || hash01(seed + i * 17, 41, 709) < 0.72);
    f.cyl(f.b.g, du, mansY + 0.024, dormV + 0.021, 0.018, 0.044, dayGlassTint(P.winDay, WARM_LIT, dLit, 0.16), 8, 0.018, undefined, dLit ? 0.62 : 0);
  }

  // Parisian zinc ridge cresting & brick chimney flues
  f.box(met, 0, mansTop + 0.002, 0, Math.max(0.12, bw * 0.62), 0.018, 0.008, IRON_DARK);
  chimneyStack(f, bu0 + bw * 0.18, bv0 + bd * 0.35, mansTop - 0.01, 0.055, brick);
  chimneyStack(f, bu1 - bw * 0.18, bv0 + bd * 0.35, mansTop - 0.01, 0.055, brick);
}

/**
 * 8. 16th Arrondissement Art Nouveau Block (Guimard / Lavirotte inspired)
 * Sculptural projecting stone bay oriels, sweeping curved cornice brow & verdigris copper corner turret dome.
 */
export function buildParisArtNouveau(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(PARIS_ART_NOUVEAU_STONE);
  const trim = wc(shade(PARIS_ART_NOUVEAU_STONE, 1.07));
  const zinc = wc(PARIS_ZINC);
  const copper = wc(PARIS_COPPER_VERDIGRIS);
  const terracotta = wc(PARIS_TERRACOTTA);

  safePad(lot, wc(P.concrete[2]));

  // Pull front wall back slightly so sculptural projecting bay oriels fit cleanly inside lot bounds
  const bv1 = v1 - 0.032;
  const floors = Math.max(4, Math.min(6, Math.round(4.4 * Math.min(1.4, heightScale))));
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    bv1,
    0.012,
    floors,
    { wall: stone, trim, roof: zinc, lit, boarded, parapet: false, shop: true },
    seed
  );

  // Sculptural projecting Art Nouveau stone bay oriel(s) rising from 2nd floor to cornice
  const orielY = 0.012 + FLOOR_H * 1.02;
  const orielFl = Math.max(2, floors - 1);
  const orielW = Math.min(0.26, w * 0.34);
  const orielDepth = Math.min(0.044, d * 0.07);
  if (w >= 0.72) {
    // Left-of-center sculptural oriel (leaves +u, +v corner clean for the verdigris corner turret!)
    bayStack(f, -w * 0.18, bv1, orielY, orielFl, FLOOR_H, orielW, orielDepth, trim, terracotta, copper, boarded ? 0 : lit, seed + 13, 0);
  } else {
    bayStack(f, -w * 0.10, bv1, orielY, orielFl, FLOOR_H, orielW * 0.85, orielDepth * 0.85, trim, terracotta, copper, boarded ? 0 : lit, seed + 13, 0);
  }

  // Sweeping curved Art Nouveau cornice brow + warm terracotta frieze band
  f.box(s, -w * 0.08, yTop - 0.022, bv1 + 0.010, w * 0.68, 0.020, 0.012, terracotta);
  f.box(s, -w * 0.08, yTop + 0.002, bv1 + 0.016, w * 0.74, 0.018, 0.026, trim);
  // Curved arched Art Nouveau eyebrow crest centered over the front facade
  f.barrelV(s, -w * 0.34, w * 0.12, bv1 - 0.02, bv1 + 0.028, yTop + 0.020, 0.055, trim, 8, 0, stone);

  mansard(f, u0, v0, u1, bv1, yTop + 0.022, 0.105, zinc, boarded ? 0 : lit, seed + 29);

  // Signature verdigris copper corner turret dome at (+u, +v) corner (strictly inside lot bounds!)
  const turR = Math.max(0.08, Math.min(w, d) * 0.18);
  const maxTurR = turR * 1.06;
  const tu = u1 - maxTurR - 0.004;
  const tv = v1 - maxTurR - 0.004;
  const turH = yTop - 0.012 + 0.055;
  f.cyl(s, tu, 0.012, tv, turR, turH, trim, 10, turR, trim);
  // Art Nouveau terracotta band & glazed lantern collar at top of corner turret
  const lanY = 0.012 + turH - 0.052;
  f.cyl(f.b.g, tu, lanY, tv, turR * 1.04, 0.036, dayGlassTint(P.winDay, WARM_LIT, on, 0.16), 10, turR * 1.04, undefined, on ? 0.64 : 0);
  const domeBase = 0.012 + turH + 0.003;
  f.dome(s, tu, domeBase, tv, turR * 1.06, copper, 10, 5, 1.48);
  f.cyl(met, tu, domeBase + turR * 1.48 + 0.002, tv, 0.009, 0.080, copper, 6, 0.002);
}

/**
 * 9. Bercy Polychrome Brick Loft
 * Parisian ochre-and-red brick warehouse with cream stone quoins & vaulted industrial skylight roof.
 */
export function buildParisBercyBrick(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const ochreBrick = wc(PARIS_BERCY_OCHRE);
  const redBrick = wc(PARIS_BERCY_RED);
  const cream = wc(PARIS_CREAM);
  const zinc = wc(PARIS_ZINC);
  const glass = wc(rgb('#729cb8'));

  safePad(lot, wc(P.concrete[2]));

  const bu0 = u0 + 0.014;
  const bu1 = u1 - 0.014;
  const bv0 = v0 + 0.014;
  const bv1 = v1 - 0.014;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  const floors = Math.max(3, Math.min(5, Math.round(3.6 * Math.min(1.4, heightScale))));
  plinth(f, bu0, bv0, bu1, bv1, 0.012, 0.032, cream, 0.006);
  const yStart = 0.046;
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    yStart,
    floors,
    { wall: ochreBrick, trim: redBrick, roof: wc(P.flatRoof[0]), lit, boarded, parapet: true, clutter: false, bayW: 0.15 },
    seed
  );

  // Polychrome red-brick horizontal belt courses between stories (proud of wall, non-coplanar)
  for (let fl = 1; fl < floors; fl++) {
    const by = yStart + fl * FLOOR_H - 0.008;
    f.box(s, 0, by, bv1 + 0.007, bw - 0.03, 0.016, 0.008, redBrick);
    f.box(s, 0, by, bv0 - 0.007, bw - 0.03, 0.016, 0.008, redBrick);
    f.box(s, bu1 + 0.007, by, 0, 0.008, 0.016, bd - 0.03, redBrick);
    f.box(s, bu0 - 0.007, by, 0, 0.008, 0.016, bd - 0.03, redBrick);
  }

  // Alternating cream limestone corner quoins at all 4 corners (proud of walls & belts)
  const quoinH = 0.036;
  const quoinSteps = Math.max(4, Math.floor((yTop - yStart) / (quoinH * 1.45)));
  const qSpan = (yTop - yStart - 0.02) / quoinSteps;
  for (let k = 0; k < quoinSteps; k++) {
    const qy = yStart + 0.01 + k * qSpan;
    const wide = k % 2 === 0;
    const qu = wide ? 0.038 : 0.024;
    const qv = wide ? 0.024 : 0.038;
    for (const su of [-1, 1]) {
      for (const sv of [-1, 1]) {
        const cu = su > 0 ? bu1 + 0.010 - qu * 0.45 : bu0 - 0.010 + qu * 0.45;
        const cv = sv > 0 ? bv1 + 0.010 - qv * 0.45 : bv0 - 0.010 + qv * 0.45;
        f.box(s, cu, qy, cv, qu, quoinH * 0.78, qv, cream);
      }
    }
  }

  // Vaulted industrial skylight monitor roof spanning the top of the Bercy brick loft!
  const vaultU0 = bu0 + bw * 0.10;
  const vaultU1 = bu1 - bw * 0.10;
  const vaultV0 = bv0 + bd * 0.16;
  const vaultV1 = bv1 - bd * 0.16;
  const vaultBase = yTop + 0.004;
  const vaultRise = Math.max(0.085, Math.min(0.16, (vaultV1 - vaultV0) * 0.34));

  // Solid base curb + glazed clerestory strip under the vaulted roof
  f.rbox(s, vaultU0, vaultV0, vaultU1, vaultV1, vaultBase, 0.024, redBrick);
  const clerY = vaultBase + 0.026;
  const clerCol = dayGlassTint(glass, WARM_LIT, on, 0.16);
  f.rbox(f.b.g, vaultU0 + 0.004, vaultV0 + 0.004, vaultU1 - 0.004, vaultV1 - 0.004, clerY, 0.026, clerCol, {
    e: on ? 0.62 : 0,
  });

  // Barrel-vaulted zinc & skylight industrial roof with iron rib arches
  const springY = clerY + 0.028;
  f.barrelU(s, vaultU0, vaultU1, vaultV0, vaultV1, springY, vaultRise, zinc, 8, 0, dayGlassTint(glass, WARM_LIT, on, 0.16));
  // Central glazed ridge skylight lantern along the barrel vault apex
  const lanW = (vaultV1 - vaultV0) * 0.24;
  f.rbox(
    f.b.g,
    vaultU0 + 0.02,
    -lanW * 0.5,
    vaultU1 - 0.02,
    lanW * 0.5,
    springY + vaultRise - 0.004,
    0.024,
    dayGlassTint(glass, WARM_LIT, on, 0.16),
    { e: on ? 0.64 : 0 }
  );
  f.box(met, 0, springY + vaultRise + 0.022, 0, vaultU1 - vaultU0 - 0.02, 0.008, lanW + 0.012, IRON_DARK);
}

/**
 * 10. Paris Rive Gauche Contemporary Block
 * Crisp white stone & silver aluminum louver fins with recessed landscaped sky loggias.
 */
export function buildParisRiveGaucheModern(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const white = wc(PARIS_RIVE_WHITE);
  const alu = wc(PARIS_ALUMINUM);
  const darkLobby = wc(PARIS_DARK_LOBBY);
  const glass = wc(rgb('#6b95b4'));
  const green = wc(PARIS_SKY_GREEN);
  const wood = wc(P.woodLight);

  safePad(lot, wc(P.concrete[2]));

  const bu0 = u0 + 0.012;
  const bu1 = u1 - 0.012;
  const bv0 = v0 + 0.012;
  const bv1 = v1 - 0.012;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Recessed glazed ground-floor lobby + crisp white perimeter colonnade piers
  const lobH = FLOOR_H * 1.12;
  f.rbox(f.b.g, bu0 + 0.032, bv0 + 0.032, bu1 - 0.032, bv1 - 0.032, 0.012, lobH, dayGlassTint(darkLobby, WARM_LIT, on, 0.16), {
    e: on ? 0.58 : 0,
  });
  const pierN = Math.max(3, Math.round(bw / 0.24));
  for (let i = 0; i <= pierN; i++) {
    const pu = bu0 + 0.016 + (i / pierN) * (bw - 0.032);
    f.box(s, pu, 0.012, bv1 - 0.014, 0.022, lobH, 0.022, white);
    f.box(s, pu, 0.012, bv0 + 0.014, 0.022, lobH, 0.022, white);
  }
  f.rbox(s, bu0, bv0, bu1, bv1, 0.012 + lobH + 0.002, 0.020, white);

  // Main upper block split into lower & upper tiers separated by a signature recessed landscaped sky loggia!
  const yMidStart = 0.012 + lobH + 0.024;
  const lowerFl = Math.max(2, Math.round(2.1 * Math.min(1.35, heightScale)));
  const yLoggia = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    yMidStart,
    lowerFl,
    { wall: white, trim: alu, roof: white, lit, boarded, parapet: false, clutter: false, entrance: false, bayW: 0.18 },
    seed
  );

  // Recessed landscaped sky-loggia level (warm wood backing + verdant greenery beds + glazed lounge band)
  const logH = FLOOR_H * 1.05;
  f.rbox(s, bu0 + 0.045, bv0 + 0.045, bu1 - 0.045, bv1 - 0.045, yLoggia + 0.002, logH, wood);
  f.rbox(f.b.g, bu0 + 0.055, bv1 - 0.042, bu1 - 0.055, bv1 - 0.034, yLoggia + 0.018, logH * 0.65, dayGlassTint(glass, WARM_LIT, on, 0.16), {
    e: on ? 0.58 : 0,
  });
  // Lush green planter troughs along the sky-loggia edge
  f.rbox(s, bu0 + 0.012, bv1 - 0.032, bu1 - 0.012, bv1 - 0.008, yLoggia + 0.004, 0.034, green);
  f.rbox(s, bu0 + 0.012, bv0 + 0.008, bu1 - 0.012, bv0 + 0.032, yLoggia + 0.004, 0.034, green);
  // Structural corner columns bridging the sky loggia
  for (const su of [bu0 + 0.016, bu1 - 0.016]) {
    for (const sv of [bv0 + 0.016, bv1 - 0.016]) {
      f.box(s, su, yLoggia + 0.002, sv, 0.024, logH, 0.024, white);
    }
  }

  // Upper crisp white block above the sky loggia
  const yUpperStart = yLoggia + logH + 0.004;
  const upperFl = Math.max(2, Math.round(2.1 * Math.min(1.35, heightScale)));
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    yUpperStart,
    upperFl,
    { wall: white, trim: alu, roof: wc(P.flatRoof[0]), lit, boarded, parapet: true, clutter: false, entrance: false, bayW: 0.18 },
    seed + 29
  );

  // Signature vertical brushed-aluminum brise-soleil louver fins proud of the front & back facades
  const finN = Math.max(5, Math.min(11, Math.round(bw / 0.13)));
  const finH1 = yLoggia - yMidStart - 0.01;
  const finH2 = yTop - yUpperStart - 0.01;
  for (let i = 0; i <= finN; i++) {
    const fu = bu0 + 0.016 + (i / finN) * (bw - 0.032);
    f.box(met, fu, yMidStart + 0.005, bv1 + 0.009, 0.007, finH1, 0.010, alu);
    f.box(met, fu, yUpperStart + 0.005, bv1 + 0.009, 0.007, finH2, 0.010, alu);
    if (i % 2 === 0) {
      f.box(met, fu, yUpperStart + 0.005, bv0 - 0.009, 0.007, finH2, 0.010, alu);
    }
  }

  // Rooftop landscaped green terrace + minimalist white architectural pergola
  const pIns = Math.min(0.09, Math.min(bw, bd) * 0.14);
  f.rbox(s, bu0 + pIns, bv0 + pIns, bu1 - pIns, bv1 - pIns, yTop + 0.003, 0.024, green);
  const pergH = 0.068;
  for (const su of [bu0 + pIns + 0.01, bu1 - pIns - 0.01]) {
    for (const sv of [bv0 + pIns + 0.01, bv1 - pIns - 0.01]) {
      f.box(met, su, yTop + 0.028, sv, 0.012, pergH, 0.012, alu);
    }
  }
  f.rbox(s, bu0 + pIns, bv0 + pIns, bu1 - pIns, bv1 - pIns, yTop + 0.028 + pergH + 0.002, 0.014, white);
  parisKerb(lot);
}

// ============================================================================
// D3 — HIGH DENSITY / AGE 3 REAL-WORLD SKYSCRAPERS (10 BUILDERS)
// ============================================================================

/**
 * 11. Tours Duo (Jean Nouvel, Paris 13e — 180 m & 122 m)
 * Iconic pair of dramatic leaning/tilted reflective glass towers angled gracefully away from each other
 * above a terraced riverside plinth — strictly inside lot bounds on 1×1, 2×2, and 3×3 lots!
 */
export function buildParisTourDuo(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const glass = wc(DUO_GLASS);
  const silver = wc(DUO_SILVER);
  const podiumStone = wc(rgb('#c4ccd4'));
  const green = wc(PARIS_SKY_GREEN);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Two-stepped terraced riverside plinth with green landscaped decks
  const pH1 = 0.056;
  const pH2 = 0.044;
  f.rbox(s, -w * 0.47, -d * 0.45, w * 0.47, d * 0.45, 0.012, pH1, podiumStone, { top: green });
  f.rbox(s, -w * 0.41, -d * 0.39, w * 0.41, d * 0.37, 0.012 + pH1 + 0.002, pH2, shade(podiumStone, 1.06), { top: silver });
  const baseY = 0.012 + pH1 + pH2 + 0.006;

  // Mathematical bounds check (strictly inside [-0.46w, +0.46w] × [-0.36d, +0.36d]):
  // Duo 1 (left, taller): cu = -0.18w -> -0.30w (lean -0.12w), tw = 0.155w -> max |u| = 0.455w < 0.5w!
  // Duo 2 (right, shorter): cu = +0.18w -> +0.29w (lean +0.11w), tw = 0.150w -> max |u| = 0.440w < 0.5w!
  // Base inner edges: -0.025w vs +0.030w -> clean 0.055w sky gap widening dramatically upward into Jean Nouvel's V-canyon!
  const h1 = Math.max(1.16, 1.44 * heightScale);
  const h2 = h1 * 0.72;
  const tw1 = w * 0.155;
  const td1 = d * 0.33;
  const tw2 = w * 0.150;
  const td2 = d * 0.30;

  const duo1Ring = (t: number): Pt2[] => {
    const cu = -w * 0.18 - t * w * 0.12;
    return rectRing(cu - tw1, -td1, cu + tw1, td1);
  };
  const duo2Ring = (t: number): Pt2[] => {
    const cu = w * 0.18 + t * w * 0.11;
    return rectRing(cu - tw2, -td2, cu + tw2, td2);
  };

  const yTop1 = emitCurtainRingStack(
    f,
    duo1Ring,
    baseY,
    h1,
    Math.max(10, Math.round(12 * heightScale)),
    silver,
    boarded ? rgb('#252f39') : glass,
    WARM_LIT,
    on,
    seed,
    silver
  );
  const yTop2 = emitCurtainRingStack(
    f,
    duo2Ring,
    baseY,
    h2,
    Math.max(8, Math.round(9 * heightScale)),
    silver,
    boarded ? rgb('#252f39') : shade(glass, 0.92),
    COOL_LIT,
    on,
    seed + 37,
    green
  );

  // Crisp leaning brushed-aluminum edge fins tracing the iconic tilted angles
  emitStrut(f, met, [-w * 0.18 - tw1 - 0.008, baseY, td1], [-w * 0.30 - tw1 - 0.008, yTop1, td1], 0.009, silver);
  emitStrut(f, met, [-w * 0.18 - tw1 - 0.008, baseY, -td1], [-w * 0.30 - tw1 - 0.008, yTop1, -td1], 0.009, silver);
  emitStrut(f, met, [w * 0.18 + tw2 + 0.008, baseY, td2], [w * 0.29 + tw2 + 0.008, yTop2, td2], 0.009, silver);
  emitStrut(f, met, [w * 0.18 + tw2 + 0.008, baseY, -td2], [w * 0.29 + tw2 + 0.008, yTop2, -td2], 0.009, silver);

  // Jean Nouvel's signature cantilevered sky-bar observation wedge crown atop Duo 1
  const crownBot = duo1Ring(1.0);
  const crownTop = duo1Ring(1.04);
  emitLoft(
    f,
    f.b.g,
    crownBot,
    crownTop,
    yTop1 + 0.002,
    yTop1 + 0.075,
    dayGlassTint(shade(glass, 1.10), AMBER_LIT, on, 0.16),
    silver,
    on ? 0.21 : 0,
    true
  );
  // Subtle rooftop crown cap + beacon on Duo 1
  emitSpireBeacon(f, -w * 0.30, 0, yTop1 + 0.078, 0.008, 0.020, on, RED_BEACON);
}

/**
 * 12. Tour D2 (La Défense — Anthony Béchu & Tom Sheehan, 171 m)
 * Distinctive rounded-ovoid tower wrapped in a bold white steel diagrid exoskeleton via `emitStrut`
 * over a watertight glass core, crowned by a sloped terraced sky-garden dome!
 */
export function buildParisTourD2(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, rSafe, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const white = wc(D2_WHITE);
  const glass = wc(D2_GLASS);
  const green = wc(PARIS_SKY_GREEN);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Rounded-ovoid Tour D2 cross-section (12-seg ellipse that swells subtly at mid-height like an egg)
  const segs = 12;
  const rxBase = Math.min(w * 0.38, rSafe * 0.85);
  const rzBase = Math.min(d * 0.30, rSafe * 0.70);
  const bulge = (t: number): number => 0.90 + 0.12 * Math.sin(Math.min(1, Math.max(0, t)) * Math.PI);

  const ovoidRing = (t: number, rScale = 1.0): Pt2[] => {
    const b = bulge(t) * rScale;
    return regularRing(segs, rxBase * b, rzBase * b, 0, 0, 0);
  };

  const totalH = Math.max(1.18, 1.42 * heightScale);
  const yStart = 0.012;
  const yTop = emitCurtainRingStack(
    f,
    (t) => ovoidRing(t, 0.93),
    yStart,
    totalH,
    Math.max(10, Math.round(12 * heightScale)),
    shade(white, 0.94),
    boarded ? rgb('#232e38') : glass,
    COOL_LIT,
    on,
    seed,
    green
  );

  // Bold white steel diagrid exoskeleton wrapping the ovoid core on two concentric non-coplanar shells!
  const tiers = Math.max(6, Math.min(8, Math.round(6.5 * Math.min(1.25, heightScale))));
  const strutR = Math.min(0.0085, rSafe * 0.022);
  for (let lv = 0; lv < tiers; lv++) {
    const t0 = lv / tiers;
    const t1 = (lv + 1) / tiers;
    const y0 = yStart + t0 * (yTop - yStart);
    const y1 = yStart + t1 * (yTop - yStart);
    const rA0 = ovoidRing(t0, 0.995);
    const rA1 = ovoidRing(t1, 0.995);
    const rB0 = ovoidRing(t0, 1.022);
    const rB1 = ovoidRing(t1, 1.022);
    for (let i = 0; i < segs; i++) {
      const iNext = (i + 1) % segs;
      const iPrev = (i + segs - 1) % segs;
      // CW diagonal helix
      emitStrut(f, met, [rA0[i][0], y0, rA0[i][1]], [rA1[iNext][0], y1, rA1[iNext][1]], strutR, white);
      // CCW diagonal helix (strictly proud of CW shell -> zero coplanar z-fighting!)
      emitStrut(f, met, [rB0[i][0], y0, rB0[i][1]], [rB1[iPrev][0], y1, rB1[iPrev][1]], strutR, shade(white, 0.97));
    }
  }

  // Iconic Tour D2 sloped terraced sky-garden dome ("The Cloud") at the summit!
  const crownH = Math.max(0.14, 0.17 * heightScale);
  const gardenBase = ovoidRing(1.0, 0.92);
  const gardenMid = ovoidRing(1.0, 0.66).map(([u, v]) => [u - rxBase * 0.06, v - rzBase * 0.08] as Pt2);
  const gardenPeak = ovoidRing(1.0, 0.24).map(([u, v]) => [u - rxBase * 0.10, v - rzBase * 0.14] as Pt2);

  // Verdant planted sky-garden terrace disc
  emitLoft(f, s, gardenBase, ovoidRing(1.0, 0.86), yTop + 0.002, yTop + 0.028, white, green, 0, true);
  // Sloped white steel & glazed diagrid dome crown rising over the sky garden
  emitLoft(
    f,
    f.b.g,
    ovoidRing(1.0, 0.85),
    gardenMid,
    yTop + 0.030,
    yTop + crownH * 0.62,
    dayGlassTint(shade(glass, 1.12), WARM_LIT, on, 0.16),
    green,
    on ? 0.20 : 0,
    false
  );
  emitLoft(f, met, gardenMid, gardenPeak, yTop + crownH * 0.62 + 0.002, yTop + crownH, white, white, 0, true);
  // Sweeping crown diagrid ribs
  for (let i = 0; i < segs; i += 2) {
    emitStrut(
      f,
      met,
      [gardenBase[i][0], yTop + 0.028, gardenBase[i][1]],
      [gardenPeak[i][0], yTop + crownH + 0.004, gardenPeak[i][1]],
      strutR * 0.9,
      white
    );
  }
}

/**
 * 13. Tour Carpe Diem (La Défense — Robert A.M. Stern, 162 m)
 * Faceted diamond-textured glass curtain wall rising to an angled notched glass-and-greenery terraced roof crown.
 */
export function buildParisTourCarpeDiem(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const glass = wc(CARPE_GLASS);
  const silver = wc(CARPE_SILVER);
  const green = wc(PARIS_SKY_GREEN);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Faceted diamond-pleated 12-point plan (crisp sawtooth pleats on long facades + chamfered corners!)
  const hw = w * 0.41;
  const hd = d * 0.34;
  const carpeRing = (scale = 1.0): Pt2[] => {
    const rx = hw * scale;
    const rz = hd * scale;
    const pl = rz * 0.14;
    return [
      [rx, rz * 0.62],
      [rx, -rz * 0.62],
      [rx * 0.64, -rz],
      [rx * 0.22, -rz + pl],
      [-rx * 0.22, -rz - pl * 0.5],
      [-rx * 0.64, -rz],
      [-rx, -rz * 0.62],
      [-rx, rz * 0.62],
      [-rx * 0.64, rz],
      [-rx * 0.22, rz - pl],
      [rx * 0.22, rz + pl * 0.5],
      [rx * 0.64, rz],
    ];
  };

  const totalH = Math.max(1.12, 1.36 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    (t) => carpeRing(1.0 - t * 0.04),
    0.012,
    totalH,
    Math.max(11, Math.round(12 * heightScale)),
    silver,
    boarded ? rgb('#27323c') : glass,
    COOL_LIT,
    on,
    seed,
    green
  );

  // Subtle diamond-faceted vertical corner & pleat silver ribs
  const rBase = carpeRing(1.02);
  const rTop = carpeRing(0.98);
  for (const idx of [0, 1, 4, 6, 7, 10]) {
    emitStrut(f, met, [rBase[idx][0], 0.016, rBase[idx][1]], [rTop[idx][0], yTop, rTop[idx][1]], 0.007, silver);
  }

  // Signature angled notched glass-and-greenery terraced roof crown!
  // Step 1: Lower planted sky-garden terrace across the full top
  const notchH = Math.max(0.18, 0.23 * heightScale);
  const rw = hw * 0.92;
  const rd = hd * 0.90;
  f.rbox(s, -rw * 0.90, -rd * 0.85, rw * 0.90, rd * 0.85, yTop + 0.002, 0.022, green);

  // Step 2: Rear-half terraced upper winter garden stepping up toward -v
  const yStep1 = yTop + 0.026;
  emitCurtainRingStack(
    f,
    () => rectRing(-rw * 0.88, -rd * 0.86, rw * 0.88, rd * 0.14),
    yStep1,
    notchH * 0.52,
    2,
    silver,
    boarded ? rgb('#27323c') : mix(glass, silver, 0.25),
    WARM_LIT,
    on,
    seed + 19,
    green
  );

  // Step 3: Tall angled rear glass prow fin soaring to the diagonal crown peak!
  const yStep2 = yStep1 + notchH * 0.52 + 0.014;
  const peakH = notchH * 0.65;
  const prowBot = rectRing(-rw * 0.84, -rd * 0.84, rw * 0.84, -rd * 0.22);
  const prowTop = rectRing(-rw * 0.78, -rd * 0.84, rw * 0.42, -rd * 0.48);
  emitLoft(
    f,
    f.b.g,
    prowBot,
    prowTop,
    yStep2,
    yStep2 + peakH,
    dayGlassTint(mix(glass, silver, 0.26), COOL_LIT, on, 0.16),
    silver,
    on ? 0.21 : 0,
    true
  );
  // Crisp silver diagonal roof edge rails
  emitStrut(f, met, [-rw * 0.84, yStep2, -rd * 0.84], [-rw * 0.78, yStep2 + peakH + 0.006, -rd * 0.84], 0.008, silver);
  emitStrut(f, met, [rw * 0.84, yStep2, -rd * 0.84], [rw * 0.42, yStep2 + peakH + 0.006, -rd * 0.84], 0.008, silver);
}

/**
 * 14. Tour Trinity (La Défense — Cro&Co Architecture, 167 m)
 * Layered offset vertical glass blades with exposed glazed elevator spine & cantilevered sky-balcony tree pockets.
 */
export function buildParisTourTrinity(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const glass = wc(TRINITY_GLASS);
  const white = wc(TRINITY_WHITE);
  const green = wc(PARIS_SKY_GREEN);
  const coreDark = wc(PARIS_DARK_LOBBY);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  const baseH = Math.max(1.16, 1.42 * heightScale);

  // Watertight dark structural core connecting the 3 layered offset vertical blades
  f.rbox(s, -w * 0.16, -d * 0.04, w * 0.16, d * 0.04, 0.012, baseH * 0.76, coreDark);

  // Blade A (Tallest rear blade, shifted left)
  const yA = emitCurtainRingStack(
    f,
    () => rectRing(-w * 0.37, -d * 0.34, w * 0.19, -d * 0.045),
    0.012,
    baseH,
    Math.max(10, Math.round(12 * heightScale)),
    white,
    boarded ? rgb('#252f3a') : glass,
    COOL_LIT,
    on,
    seed,
    white
  );

  // Blade B (Mid-height front-right blade, offset forward and right)
  const yB = emitCurtainRingStack(
    f,
    () => rectRing(-w * 0.03, d * 0.045, w * 0.39, d * 0.32),
    0.012,
    baseH * 0.84,
    Math.max(9, Math.round(10 * heightScale)),
    white,
    boarded ? rgb('#252f3a') : mix(glass, white, 0.18),
    WARM_LIT,
    on,
    seed + 23,
    green
  );

  // Blade C (Lower front-left blade, offset forward and left)
  const yC = emitCurtainRingStack(
    f,
    () => rectRing(-w * 0.41, d * 0.045, -w * 0.15, d * 0.25),
    0.012,
    baseH * 0.66,
    Math.max(7, Math.round(8 * heightScale)),
    white,
    boarded ? rgb('#252f3a') : shade(glass, 0.90),
    COOL_LIT,
    on,
    seed + 47,
    green
  );

  // Signature exposed panoramic glazed elevator spine rising up the front facade notch!
  const elU0 = -w * 0.14;
  const elU1 = -w * 0.04;
  const elV0 = d * 0.24;
  const elV1 = d * 0.36;
  const elH = baseH * 0.92;
  f.rbox(f.b.g, elU0, elV0, elU1, elV1, 0.014, elH, dayGlassTint(mix(glass, white, 0.28), COOL_LIT, on, 0.16), {
    e: on ? 0.21 : 0,
  });
  // Crisp horizontal silver elevator structural frame rings
  const ringN = 6;
  for (let i = 1; i <= ringN; i++) {
    const ry = 0.014 + (i / ringN) * elH;
    f.rbox(met, elU0 - 0.006, elV0 - 0.004, elU1 + 0.006, elV1 + 0.006, ry, 0.010, white);
  }

  // Cantilevered sky-balcony tree pockets tucked into the vertical offset notch between Blade B & Blade C!
  const pocketLevels = [0.26, 0.44, 0.62, 0.78];
  for (let i = 0; i < pocketLevels.length; i++) {
    const py = 0.012 + baseH * pocketLevels[i];
    const pu0 = i % 2 === 0 ? -w * 0.145 : -w * 0.025;
    const pu1 = i % 2 === 0 ? -w * 0.035 : w * 0.12;
    const pv0 = i % 2 === 0 ? d * 0.06 : d * 0.325;
    const pv1 = i % 2 === 0 ? d * 0.22 : d * 0.385;
    f.rbox(s, pu0, pv0, pu1, pv1, py, 0.016, white, { top: green });
    // Sculptural pocket tree canopy
    f.ellipsoid(s, (pu0 + pu1) * 0.5, py + 0.036, (pv0 + pv1) * 0.5, Math.min(0.035, (pu1 - pu0) * 0.38), 0.026, Math.min(0.035, (pv1 - pv0) * 0.38), green, 6, 4);
  }

  // Crown accent & spire beacon atop Blade A
  f.rbox(s, -w * 0.33, -d * 0.30, w * 0.15, -d * 0.08, yA + 0.003, 0.048, white, { top: green });
  emitSpireBeacon(f, -w * 0.09, -d * 0.19, yA + 0.054, 0.008, 0.020, on, RED_BEACON);
  void yB;
  void yC;
}

/**
 * 15. Cœur Défense (La Défense — Jean-Paul Viguier, 161 m)
 * Monumental twin-slab curved-bow silver-glass office towers joined by a translucent-look glazed central atrium bridge!
 */
export function buildParisCoeurDefense(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const silver = wc(COEUR_SILVER);
  const glass = wc(COEUR_GLASS);
  const atrium = wc(COEUR_ATRIUM);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Curved-bow elongated slab ring (10-point sleek bowed tower footprint)
  const bowRing = (cu: number, hw: number, hd: number): Pt2[] => [
    [cu + hw, hd * 0.56],
    [cu + hw, -hd * 0.56],
    [cu + hw * 0.52, -hd * 0.96],
    [cu, -hd],
    [cu - hw * 0.52, -hd * 0.96],
    [cu - hw, -hd * 0.56],
    [cu - hw, hd * 0.56],
    [cu - hw * 0.52, hd * 0.96],
    [cu, hd],
    [cu + hw * 0.52, hd * 0.96],
  ];

  // Low granite & silver-glass base plinth
  const podH = 0.052;
  f.rbox(s, -w * 0.45, -d * 0.42, w * 0.45, d * 0.42, 0.012, podH, shade(silver, 0.88), { top: silver });
  const baseY = 0.012 + podH + 0.003;

  // Twin curved-bow slabs cleanly separated at center for the glazed atrium bridge
  // Left slab: cu = -0.25w, hw = 0.175w -> u in [-0.425w, -0.075w]
  // Right slab: cu = +0.25w, hw = 0.175w -> u in [+0.075w, +0.425w]
  // Central atrium gap: [-0.075w, +0.075w]
  const slabH = Math.max(1.14, 1.38 * heightScale);
  const slabHW = w * 0.175;
  const slabHD = d * 0.38;
  const bands = Math.max(10, Math.round(12 * heightScale));

  const yL = emitCurtainRingStack(
    f,
    () => bowRing(-w * 0.25, slabHW, slabHD),
    baseY,
    slabH,
    bands,
    silver,
    boarded ? rgb('#27313b') : glass,
    COOL_LIT,
    on,
    seed,
    silver
  );
  const yR = emitCurtainRingStack(
    f,
    () => bowRing(w * 0.25, slabHW, slabHD),
    baseY,
    slabH,
    bands,
    silver,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 29,
    silver
  );

  // Translucent-look glazed central atrium bridge joining the twin curved-bow slabs!
  const atU = w * 0.070;
  const atD = d * 0.25;
  const atH = slabH * 0.84;
  const yAtrium = emitCurtainRingStack(
    f,
    () => rectRing(-atU, -atD, atU, atD),
    baseY,
    atH,
    Math.max(8, Math.round(9 * heightScale)),
    shade(silver, 1.04),
    boarded ? rgb('#2b3844') : atrium,
    WARM_LIT,
    on,
    seed + 61,
    atrium
  );

  // Glowing vertical skybridge light spine & horizontal silver truss skybridges across the atrium front
  for (const frac of [0.30, 0.56, 0.82]) {
    const by = baseY + atH * frac;
    f.box(met, 0, by, atD + 0.008, atU * 1.96, 0.016, 0.010, silver);
    f.box(met, 0, by, -atD - 0.008, atU * 1.96, 0.016, 0.010, silver);
  }
  f.box(f.b.g, 0, baseY + 0.04, atD + 0.014, Math.max(0.016, atU * 0.36), atH - 0.08, 0.006, dayGlassTint(atrium, COOL_LIT, on, 0.16), {
    e: on ? 0.21 : 0,
  });

  // Twin curved-cap silver roof crowns & corner cylindrical glass drums atop both slabs
  const crownTop = Math.max(yL, yR);
  for (const side of [-1, 1]) {
    emitLoft(
      f,
      met,
      bowRing(side * w * 0.25, slabHW * 0.86, slabHD * 0.86),
      bowRing(side * w * 0.25, slabHW * 0.72, slabHD * 0.72),
      crownTop + 0.002,
      crownTop + 0.055,
      silver,
      shade(silver, 1.05),
      0,
      true
    );
  }
  emitSpireBeacon(f, -w * 0.25, 0, crownTop + 0.058, 0.008, 0.018, on, RED_BEACON);
  emitSpireBeacon(f, w * 0.25, 0, crownTop + 0.058, 0.008, 0.018, on, RED_BEACON);
  void yAtrium;
}

/**
 * 16. Tour Areva / Tour Fiat (La Défense — SOM, 184 m)
 * Unmistakable monolithic obsidian-black granite tower with crisp recessed square window grid — bold architectural monolith!
 */
export function buildParisTourAreva(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const obsidian = wc(AREVA_OBSIDIAN);
  const obsidianLight = wc(shade(AREVA_OBSIDIAN, 1.28));
  const darkGlass = wc(AREVA_GLASS);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Minimal dark granite plinth
  const hw = w * 0.41;
  const hd = d * 0.26;
  f.rbox(s, -hw - 0.015, -hd - 0.015, hw + 0.015, hd + 0.015, 0.012, 0.036, obsidianLight);

  // Watertight monolithic obsidian-black granite shaft (iconic Stanley Kubrick 2001 monolith proportions!)
  const yStart = 0.050;
  const totalH = Math.max(1.22, 1.48 * heightScale);
  f.rbox(s, -hw, -hd, hw, hd, yStart, totalH, obsidian, { top: obsidianLight });

  // Crisp recessed-look square window grid across all 4 facades (windows grow subtly taller/wider near top like real Tour Areva!)
  const rows = Math.max(9, Math.min(15, Math.round(10 * heightScale)));
  const colsU = Math.max(4, Math.min(7, Math.round((hw * 2) / 0.14)));
  const colsV = Math.max(2, Math.min(4, Math.round((hd * 2) / 0.14)));
  const rowH = (totalH - 0.10) / rows;
  const cellU = (hw * 2 - 0.06) / colsU;
  const cellV = (hd * 2 - 0.06) / colsV;

  // Front (+v) & back (-v) square window matrices (sleek reflective glass in day, real office window-band emissive at night)
  for (let r = 0; r < rows; r++) {
    const t = r / Math.max(1, rows - 1);
    const wy = yStart + 0.05 + r * rowH + rowH * 0.18;
    const wh = rowH * (0.50 + t * 0.14);
    const ww = cellU * (0.48 + t * 0.12);
    for (let c = 0; c < colsU; c++) {
      const wu = -hw + 0.03 + (c + 0.5) * cellU;
      for (const side of [1, -1]) {
        const isLit = on && ((r === rows - 2 && c === 0) || hash01(seed + r * 23 + c * 7, side + 3, 731) < 0.52);
        const litTint = hash01(seed + r, c * 11, 732) < 0.70 ? COOL_LIT : WARM_LIT;
        const col = dayGlassTint(darkGlass, litTint, isLit, 0.16);
        f.box(f.b.g, wu, wy, side * (hd + 0.005), ww, wh, 0.004, col, { e: isLit ? 0.195 : 0 });
      }
    }
    // Side (+u & -u) square window matrices
    const wv = cellV * (0.48 + t * 0.12);
    for (let c = 0; c < colsV; c++) {
      const wvc = -hd + 0.03 + (c + 0.5) * cellV;
      for (const side of [1, -1]) {
        const isLit = on && hash01(seed + r * 19 + c * 13, side + 9, 733) < 0.48;
        const litTint = hash01(seed + r * 7, c * 13, 734) < 0.70 ? COOL_LIT : WARM_LIT;
        const col = dayGlassTint(darkGlass, litTint, isLit, 0.16);
        f.box(f.b.g, side * (hw + 0.005), wy, wvc, 0.004, wh, wv, col, { e: isLit ? 0.195 : 0 });
      }
    }
  }

  // Articulated monolithic granite crown: perimeter parapet framing recessed dark roof membrane + clean mechanical crown penthouse
  const yTop = yStart + totalH;
  const met = f.b.m;
  const parT = Math.max(0.020, Math.min(hw, hd) * 0.16);
  const parH = 0.038;
  const roofMembrane = wc(rgb('#1d232b'));
  // Non-coplanar perimeter parapet walls (+0.003 above shaft top)
  f.rbox(s, -hw, hd - parT, hw, hd, yTop + 0.003, parH, obsidianLight);
  f.rbox(s, -hw, -hd, hw, -hd + parT, yTop + 0.003, parH, obsidianLight);
  f.rbox(s, -hw, -hd + parT + 0.002, -hw + parT, hd - parT - 0.002, yTop + 0.003, parH, obsidianLight);
  f.rbox(s, hw - parT, -hd + parT + 0.002, hw, hd - parT - 0.002, yTop + 0.003, parH, obsidianLight);
  // Recessed dark roof membrane inside the granite parapet
  f.rbox(s, -hw + parT + 0.004, -hd + parT + 0.004, hw - parT - 0.004, hd - parT - 0.004, yTop + 0.003, 0.012, roofMembrane);
  // Clean mechanical crown penthouse (+0.003 above roof membrane top)
  const pentHW = Math.max(0.04, (hw - parT) * 0.56);
  const pentHD = Math.max(0.03, (hd - parT) * 0.52);
  const pentY = yTop + 0.018;
  const pentH = 0.050;
  f.rbox(s, -pentHW, -pentHD, pentHW, pentHD, pentY, pentH, obsidian, { top: obsidianLight });
  // Louvered mechanical grille strips on front & back of penthouse
  const louverCol = shade(obsidianLight, 1.15);
  f.box(met, 0, pentY + 0.010, pentHD + 0.003, pentHW * 1.64, pentH * 0.56, 0.004, louverCol);
  f.box(met, 0, pentY + 0.010, -pentHD - 0.003, pentHW * 1.64, pentH * 0.56, 0.004, louverCol);
  // Crisp metallic mechanical penthouse cap + aviation beacon
  f.rbox(met, -pentHW + 0.006, -pentHD + 0.006, pentHW - 0.006, pentHD - 0.006, pentY + pentH + 0.003, 0.010, louverCol);
  emitSpireBeacon(f, 0, 0, pentY + pentH + 0.016, 0.008, 0.022, on, RED_BEACON);
  void boarded;
}

/**
 * 17. Tour Eqho (La Défense — formerly Tour Descartes, 130 m)
 * Sleek curved-lens elliptical silver-and-blue glass tower tapering smoothly with crisp horizontal sun-shading bands.
 */
export function buildParisTourEqho(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, rSafe, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(EQHO_GLASS);
  const silver = wc(EQHO_SILVER);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Sleek 14-point curved-lens elliptical plan (elongated eye/lens silhouette tapering gently upward)
  const segs = 14;
  const ruMax = Math.min(w * 0.42, rSafe * 0.90);
  const rvMax = Math.min(d * 0.27, rSafe * 0.64);
  const lensRing = (t: number, rScale = 1.0): Pt2[] => {
    const taper = 1.0 - Math.max(0, t - 0.45) * 0.22;
    const ru = ruMax * taper * rScale;
    const rv = rvMax * taper * rScale;
    const pts: Pt2[] = [];
    for (let i = 0; i < segs; i++) {
      const a = -(i / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Slight lens pinch near the horizontal tips (|ca| -> 1)
      const lensV = sa * (1.0 - 0.16 * ca * ca);
      pts.push([ca * ru, lensV * rv]);
    }
    return pts;
  };

  const totalH = Math.max(1.12, 1.36 * heightScale);
  const bands = Math.max(10, Math.round(12 * heightScale));
  const yStart = 0.012;
  const yTop = emitCurtainRingStack(
    f,
    (t) => lensRing(t, 0.95),
    yStart,
    totalH,
    bands,
    silver,
    boarded ? rgb('#25313c') : glass,
    COOL_LIT,
    on,
    seed,
    silver
  );

  // Crisp projecting horizontal brushed-aluminum sun-shading eyebrow bands wrapping the curved lens!
  const finCount = Math.max(5, Math.floor(bands / 2));
  for (let k = 1; k <= finCount; k++) {
    const t = k / (finCount + 0.5);
    const fy = yStart + t * totalH;
    emitLoft(f, met, lensRing(t, 0.985), lensRing(t, 1.032), fy, fy + 0.014, silver, shade(silver, 1.06), 0, true);
  }

  // Recessed elliptical crown drum, glowing sky-collar & slender silver communications mast
  const crownBot = lensRing(1.0, 0.80);
  const crownTop = lensRing(1.0, 0.72);
  emitLoft(f, met, crownBot, crownTop, yTop + 0.002, yTop + 0.058, silver, shade(silver, 1.04), 0, true);
  emitLoft(
    f,
    f.b.g,
    lensRing(1.0, 0.82),
    lensRing(1.0, 0.80),
    yTop + 0.016,
    yTop + 0.036,
    dayGlassTint(glass, COOL_LIT, on, 0.16),
    undefined,
    on ? 0.21 : 0,
    false
  );
  const mastH = Math.max(0.14, 0.17 * heightScale);
  f.cyl(met, 0, yTop + 0.060, 0, 0.010, mastH, silver, 6, 0.003);
  emitSpireBeacon(f, 0, 0, yTop + 0.060 + mastH + 0.002, 0.008, 0.018, on, RED_BEACON);
}

/**
 * 18. Tour Granite (Société Générale, La Défense — Christian de Portzamparc, 184 m)
 * Distinctive triangular-prism glass & concrete-fin tower rising to a sharp angled prow spire!
 */
export function buildParisTourGranite(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const concrete = wc(GRANITE_CONCRETE);
  const glass = wc(GRANITE_GLASS);
  const silver = wc(DUO_SILVER);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Bold chamfered-tip triangular prism pointing its architectural prow toward +v (strictly inside lot bounds!)
  const hw = w * 0.42;
  const hd = d * 0.42;
  const triRing = (scale = 1.0, prowShiftV = 0): Pt2[] => {
    const rx = hw * scale;
    const rz = hd * scale;
    const pv = prowShiftV;
    // Decreasing theta order -> outward normals & +Y top cap
    return [
      [rx * 0.11, rz + pv],
      [rx, -rz * 0.76 + pv],
      [rx * 0.88, -rz * 0.90 + pv],
      [-rx * 0.88, -rz * 0.90 + pv],
      [-rx, -rz * 0.76 + pv],
      [-rx * 0.11, rz + pv],
    ];
  };

  const totalH = Math.max(1.16, 1.40 * heightScale);
  const yStart = 0.012;
  const yTop = emitCurtainRingStack(
    f,
    (t) => triRing(1.0 - t * 0.08),
    yStart,
    totalH,
    Math.max(11, Math.round(12 * heightScale)),
    concrete,
    boarded ? rgb('#242f36') : glass,
    COOL_LIT,
    on,
    seed,
    concrete
  );

  // Signature pale architectural concrete structural fins tracing the three sharp triangular edges & faces
  const bRing = triRing(1.03);
  const tRing = triRing(0.95);
  for (const idx of [0, 1, 4, 5]) {
    emitStrut(f, f.b.s, [bRing[idx][0], yStart + 0.01, bRing[idx][1]], [tRing[idx][0], yTop, tRing[idx][1]], 0.010, concrete);
  }
  // Mid-face vertical concrete fins along the two dramatic converging triangular facades
  for (const side of [-1, 1]) {
    emitStrut(
      f,
      f.b.s,
      [side * hw * 0.56, yStart + 0.01, hd * 0.16],
      [side * hw * 0.51, yTop, hd * 0.15],
      0.008,
      shade(concrete, 1.04)
    );
  }

  // Portzamparc's unmistakable sharp angled triangular glass-and-concrete prow spire!
  const spireH = Math.max(0.24, 0.30 * heightScale);
  const spireBot = triRing(0.91, 0);
  const spireTip = triRing(0.14, hd * 0.32);
  emitLoft(
    f,
    f.b.g,
    spireBot,
    spireTip,
    yTop + 0.002,
    yTop + spireH,
    dayGlassTint(mix(glass, silver, 0.22), COOL_LIT, on, 0.16),
    concrete,
    on ? 0.21 : 0,
    true
  );
  // Razor-sharp concrete prow spine rib climbing to the spire needle
  const tipV = hd * 0.14 + hd * 0.32;
  emitStrut(f, met, [0, yTop + 0.002, hd * 0.94], [0, yTop + spireH + 0.01, tipV], 0.010, concrete);
  f.cyl(met, 0, yTop + spireH + 0.004, tipV * 0.85, 0.009, 0.12, silver, 6, 0.002);
  emitSpireBeacon(f, 0, tipV * 0.85, yTop + spireH + 0.126, 0.008, 0.018, on, RED_BEACON);
}

/**
 * 19. Tour T1 / Engie (La Défense — Valode & Pistre, 185 m)
 * Curved folded-glass sail tower sweeping upward into a dramatic diagonal soaring sail crest along the roofline!
 */
export function buildParisTourT1(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(T1_GLASS);
  const white = wc(T1_WHITE);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Curved folded-glass sail cross-section: smoothly bowed front arc + crisp folded angular back facade
  const hw = w * 0.42;
  const hd = d * 0.32;
  const sailRing = (t: number, rScale = 1.0): Pt2[] => {
    const sc = (1.0 - t * 0.07) * rScale;
    const rx = hw * sc;
    const rz = hd * sc;
    return [
      [rx, rz * 0.18],
      [rx * 0.86, -rz * 0.72],
      [rx * 0.14, -rz],
      [-rx * 0.82, -rz * 0.82],
      [-rx, -rz * 0.10],
      [-rx * 0.74, rz * 0.68],
      [-rx * 0.18, rz * 0.98],
      [rx * 0.46, rz * 0.86],
    ];
  };

  const totalH = Math.max(1.16, 1.40 * heightScale);
  const yStart = 0.012;
  const yTop = emitCurtainRingStack(
    f,
    (t) => sailRing(t),
    yStart,
    totalH,
    Math.max(11, Math.round(12 * heightScale)),
    white,
    boarded ? rgb('#27333e') : glass,
    COOL_LIT,
    on,
    seed,
    white
  );

  // Subtle folded vertical aluminum sail ribs along the curved facade
  const r0 = sailRing(0, 1.02);
  const r1 = sailRing(1, 1.02);
  for (const idx of [0, 2, 4, 6]) {
    emitStrut(f, met, [r0[idx][0], yStart + 0.01, r0[idx][1]], [r1[idx][0], yTop, r1[idx][1]], 0.007, white);
  }

  // Dramatic Valode & Pistre diagonal soaring folded-glass sail crest sweeping from low -u up to high +u!
  const crestLow = 0.036;
  const crestHigh = Math.max(0.24, 0.31 * heightScale);
  const topRing = sailRing(1.0, 0.98);
  const n = topRing.length;
  const crestY = (pt: Pt2): number => {
    const uNorm = Math.min(1, Math.max(0, (pt[0] / (hw * 0.92) + 1) * 0.5));
    return yTop + 0.002 + crestLow + uNorm * uNorm * (crestHigh - crestLow);
  };

  const sailBat = f.b.g;
  const sailCol = dayGlassTint(mix(glass, white, 0.24), COOL_LIT, on, 0.16);
  const sailE = on ? 0.21 : 0;

  // Watertight sloped sail crest perimeter walls & sloped faceted roof deck
  let cu = 0;
  let cv = 0;
  for (let i = 0; i < n; i++) {
    cu += topRing[i][0];
    cv += topRing[i][1];
  }
  cu /= n;
  cv /= n;
  const cy = crestY([cu, cv]);

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const p0 = topRing[i];
    const p1 = topRing[j];
    const y0Top = crestY(p0);
    const y1Top = crestY(p1);
    f.quad(
      sailBat,
      [p0[0], yTop + 0.002, p0[1]],
      [p1[0], yTop + 0.002, p1[1]],
      [p1[0], y1Top, p1[1]],
      [p0[0], y0Top, p0[1]],
      shade(sailCol, i % 2 === 0 ? 1.0 : 0.93),
      sailE
    );
    // Sloped cap triangle (decreasing-theta order -> upward outward normal)
    f.tri(f.b.s, [cu, cy, cv], [p0[0], y0Top, p0[1]], [p1[0], y1Top, p1[1]], white);
    // Crisp brushed-aluminum soaring sail edge rail
    emitStrut(f, met, [p0[0], y0Top + 0.005, p0[1]], [p1[0], y1Top + 0.005, p1[1]], 0.007, white);
  }

  // Aviation beacon at the highest soaring sail crest point
  const apexPt = topRing[0];
  emitSpireBeacon(f, apexPt[0], apexPt[1], crestY(apexPt) + 0.010, 0.008, 0.020, on, RED_BEACON);
}

/**
 * 20. Tribunal de Paris (Renzo Piano, Batignolles — 160 m)
 * Iconic stacked terraced glass-box slabs stepping progressively smaller with lush green planted sky-terraces on every step!
 */
export function buildParisTribunal(lot: Lot): void {
  const { f } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const glass = wc(TRIBUNAL_GLASS);
  const white = wc(TRIBUNAL_WHITE);
  const green = wc(PARIS_SKY_GREEN);
  const darkLobby = wc(PARIS_DARK_LOBBY);

  safePad(lot, wc(P.concrete[2]));
  plazaCorners(lot.f, lot.hu, lot.hv, PARIS_CREAM);

  // Monumental glazed judicial podium with crisp Renzo Piano white colonnade
  const podH = Math.max(0.11, 0.13 * heightScale);
  const podU = w * 0.46;
  const podV = d * 0.43;
  f.rbox(f.b.g, -podU + 0.024, -podV + 0.024, podU - 0.024, podV - 0.024, 0.012, podH, dayGlassTint(darkLobby, WARM_LIT, on, 0.16), {
    e: on ? 0.20 : 0,
  });
  const colN = Math.max(4, Math.round(w / 0.24));
  for (let i = 0; i <= colN; i++) {
    const cu = -podU + 0.014 + (i / colN) * (podU * 2 - 0.028);
    f.box(s, cu, 0.012, podV - 0.010, 0.014, podH, 0.014, white);
    f.box(s, cu, 0.012, -podV + 0.010, 0.014, podH, 0.014, white);
  }
  f.rbox(s, -podU, -podV, podU, podV, 0.012 + podH + 0.002, 0.018, white, { top: green });

  // Renzo Piano's 3 iconic progressively stepping stacked crystal glass-box slabs with verdant sky-terraces!
  const slabs: Array<{ uHalf: number; v0: number; v1: number; hFrac: number; bands: number; sOff: number }> = [
    { uHalf: w * 0.43, v0: -d * 0.37, v1: d * 0.35, hFrac: 0.36, bands: 4, sOff: 0 },
    { uHalf: w * 0.36, v0: -d * 0.32, v1: d * 0.24, hFrac: 0.33, bands: 4, sOff: 23 },
    { uHalf: w * 0.29, v0: -d * 0.27, v1: d * 0.13, hFrac: 0.31, bands: 4, sOff: 47 },
  ];

  const stackH = Math.max(1.06, 1.32 * heightScale);
  let yCur = 0.012 + podH + 0.022;

  for (let i = 0; i < slabs.length; i++) {
    const sl = slabs[i];
    const sh = stackH * sl.hFrac;
    const ySlabTop = emitCurtainRingStack(
      f,
      () => rectRing(-sl.uHalf, sl.v0, sl.uHalf, sl.v1),
      yCur,
      sh,
      Math.max(3, Math.round(sl.bands * Math.min(1.3, heightScale))),
      white,
      boarded ? rgb('#27323c') : mix(glass, white, i * 0.08),
      i % 2 === 0 ? COOL_LIT : WARM_LIT,
      on,
      seed + sl.sOff,
      green
    );

    // Subtle external white Renzo Piano vertical structural fins on the short sides (+u & -u)
    const finV = (sl.v0 + sl.v1) * 0.5;
    for (const side of [-1, 1]) {
      f.box(met, side * (sl.uHalf + 0.008), yCur + 0.008, finV, 0.008, sh - 0.012, 0.014, white);
    }

    // Crisp white overhang cornice collar + planted sky-terrace greenery strip on every step!
    f.rbox(s, -sl.uHalf - 0.008, sl.v0 - 0.008, sl.uHalf + 0.008, sl.v1 + 0.008, ySlabTop + 0.002, 0.016, white, { top: green });

    if (i < slabs.length - 1) {
      const next = slabs[i + 1];
      // Lush planted sky-terrace trees/shrubs on the exposed front terrace step (between next.v1 and sl.v1)
      const terV = (next.v1 + sl.v1) * 0.5;
      const terSpan = sl.v1 - next.v1;
      if (terSpan > 0.04) {
        const treeN = Math.max(2, Math.min(4, Math.round((sl.uHalf * 2) / 0.22)));
        for (let k = 0; k < treeN; k++) {
          const tu = -sl.uHalf * 0.72 + (k / Math.max(1, treeN - 1)) * (sl.uHalf * 1.44);
          f.ellipsoid(s, tu, ySlabTop + 0.036, terV, Math.min(0.034, sl.uHalf * 0.14), 0.024, Math.min(0.028, terSpan * 0.34), green, 6, 4);
        }
      }
      // Subtle glazed terrace soffit strip under the next stacked glass box
      f.rbox(f.b.g, -next.uHalf + 0.01, next.v1 + 0.004, next.uHalf - 0.01, next.v1 + 0.012, ySlabTop + 0.020, 0.010, dayGlassTint(glass, WARM_LIT, on, 0.16), {
        e: on ? 0.20 : 0,
      });
    }

    yCur = ySlabTop + 0.022;
  }

  // Renzo Piano's crisp floating white solar/louvre roof canopy atop the highest glass box + aviation beacon
  const topSl = slabs[slabs.length - 1];
  const canopyH = 0.038;
  for (const su of [-topSl.uHalf * 0.76, topSl.uHalf * 0.76]) {
    for (const sv of [topSl.v0 + 0.03, topSl.v1 - 0.03]) {
      f.box(met, su, yCur + 0.002, sv, 0.012, canopyH, 0.012, white);
    }
  }
  f.rbox(s, -topSl.uHalf - 0.010, topSl.v0 - 0.010, topSl.uHalf + 0.010, topSl.v1 + 0.010, yCur + canopyH + 0.004, 0.014, white);
  emitSpireBeacon(f, 0, (topSl.v0 + topSl.v1) * 0.5, yCur + canopyH + 0.020, 0.008, 0.020, on, RED_BEACON);
}
