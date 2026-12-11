/**
 * Waterfront (Boardwalk, Marina, Ferry Terminal) & Neighborhood Pocket Park Architectural Styles.
 *
 * Complements `civicStyleCatalog.ts` by multiplying visual variety along coastlines and neighborhood
 * green spaces using deterministic 2D lattice anti-clustering (`stratifiedIndex`) so adjacent
 * boardwalks, marinas, ferry slips, and pocket parks showcase distinct architecture with zero repeats.
 *
 * Invariants:
 *   - Merged vertex-color batches only (f.b.s / f.b.g / f.b.m / f.b.e); zero per-object meshes.
 *   - Strict lot bounds (except over-water piers/pontoons when facing water).
 *   - Zero coplanar face overlaps (distinct Y stacking >= 0.004).
 *   - Strict dark-lot zero-emissive (`activeLit = boarded ? 0 : lit`; zero emissive when 0).
 *   - Steady park/waterfront accent glow at `e = 2.65..3.50` (never flicker band 0.90..2.0 on lamps).
 */
import { rgb, shade, type RGB, type V3 } from '../geoKit.ts';
import {
  FLOOR_H,
  Frame,
  P,
  bench,
  clockFace,
  detail,
  flagPole,
  lampPost,
  pad,
  pitchedRoof,
  weatherCol,
  windowedBlock,
  type Lot,
} from './kit.ts';
import { CIV, parasol } from './civicKit.ts';
import { emitFestoon } from './rideKit.ts';
import { dayGlassTint, COOL_LIT, WARM_LIT } from './world/shared.ts';
import { stratifiedIndex } from './spatialVariety.ts';

export interface StyleDescriptor {
  id: string;
  label: string;
  style: string;
}

const WHITE_TRIM = rgb('#f3f1ea');
const PASTEL_PINK = rgb('#e89999');
const PASTEL_MINT = rgb('#7ec7b4');
const PASTEL_BLUE = rgb('#7cb4df');
const PASTEL_SUN = rgb('#f2cf68');
const TRAVERTINE = rgb('#e5dac3');
const TERRACOTTA = rgb('#c46541');
const COBALT = rgb('#2b5c94');
const THATCH = rgb('#cbb272');
const DRIFTWOOD = rgb('#a9967a');
const CORAL = rgb('#e56c54');
const TURQUOISE = rgb('#34b4c6');
const FALUN_RED = rgb('#9c352a');
const CEDAR = rgb('#b97e4d');
const ZINC = rgb('#59626c');
const OCHRE = rgb('#e0c088');
const GLASS_SEA = rgb('#4f8696');
const BRONZE = rgb('#7d6140');
const WARM_LAMP = rgb('#ffe08c');
const AQUA_POND = rgb('#34bad6');
const FLOWERS: RGB[] = [rgb('#f472b6'), rgb('#facc15'), rgb('#f87171'), rgb('#c084fc'), rgb('#fb923c')];

// ============================================================================
// 1. MARINA ARCHITECTURAL STYLES (4 distinct waterfront clubhouse styles)
// ============================================================================

export const MARINA_STYLES: readonly StyleDescriptor[] = [
  { id: 'marina_new_england', label: 'New England Yacht Club', style: 'Coastal Clapboard' },
  { id: 'marina_mediterranean', label: 'Riviera Harbor Club', style: 'Mediterranean Stucco' },
  { id: 'marina_nordic', label: 'Nordic Timber Boathouse', style: 'Scandinavian Waterfront' },
  { id: 'marina_glass_pavilion', label: 'Glass Yacht Pavilion', style: 'Contemporary Marina' },
];

export function marinaStyleIndex(tx: number, ty: number): number {
  return stratifiedIndex(tx, ty, MARINA_STYLES.length, 581);
}

export function describeMarinaStyle(tx: number, ty: number): StyleDescriptor {
  return MARINA_STYLES[marinaStyleIndex(tx, ty)];
}

/**
 * Draws the landward marina clubhouse & waterfront terrace (occupying [-hu+0.07 .. hu-0.06] x [-hv+0.06 .. 0.04])
 * for styles 1..3. Style 0 stays on the classic New England clapboard builder in `civic.ts`.
 */
export function buildMarinaClubhouseVariant(
  lot: Lot,
  f: Frame,
  hu: number,
  hv: number,
  styleIdx: number,
  seed: number
): boolean {
  if (styleIdx === 0) return false;
  const s = f.b.s;
  const { lit, abandoned, damaged, scorched, civCol } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const on = activeLit > 0;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const cu0 = -hu + 0.07;
  const cu1 = Math.min(hu * 0.25, hu - 0.3);
  const cv0 = -hv + 0.06;
  const cv1 = 0.04;
  const tu0 = cu1 + 0.03;
  const tu1 = hu - 0.06;

  if (styleIdx === 1) {
    // Mediterranean Riviera Harbor Club: warm ochre stucco, terracotta hip roof, pergola café terrace & turquoise parasols
    const wall = wc(OCHRE);
    const roof = wc(TERRACOTTA);
    const trim = wc(TRAVERTINE);
    const top = windowedBlock(f, cu0, cv0, cu1, cv1, 0.014, 1, {
      wall,
      trim,
      roof,
      bayW: 0.13,
      lit: activeLit,
      boarded,
      parapet: false,
      clutter: false,
    }, seed);
    pitchedRoof(f, cu0, cv0, cu1, cv1, top, 0.088, roof, { kind: 'hip', overhang: 0.018, trim });
    // Travertine waterfront café terrace + timber pergola beams
    pad(f, tu0, cv0 + 0.03, tu1, cv1, trim, 0.014, 0.006);
    detail(f, () => {
      for (const pu of [tu0 + 0.025, tu1 - 0.025]) {
        for (const pv of [cv0 + 0.05, cv1 - 0.02]) {
          f.box(s, pu, 0.02, pv, 0.014, 0.082, 0.014, trim);
        }
      }
      for (let i = 0; i < 4; i++) {
        const bv = cv0 + 0.05 + ((cv1 - cv0 - 0.07) * i) / 3;
        f.box(s, (tu0 + tu1) * 0.5, 0.102, bv, tu1 - tu0 - 0.02, 0.01, 0.012, wc(CEDAR));
      }
    });
    if (!boarded) {
      parasol(f, tu0 + (tu1 - tu0) * 0.34, (cv0 + cv1) * 0.5 + 0.02, 0.02, wc(TURQUOISE));
      parasol(f, tu0 + (tu1 - tu0) * 0.72, (cv0 + cv1) * 0.5 - 0.05, 0.02, wc(WHITE_TRIM));
      flagPole(f, tu1 - 0.02, cv1 + 0.06, 0.014, 0.17, civCol);
    }
    return true;
  }

  if (styleIdx === 2) {
    // Nordic Timber Boathouse Marina: twin falun-red & cedar gabled boathouses with zinc roofs & timber deck
    const red = wc(FALUN_RED);
    const cedar = wc(CEDAR);
    const zinc = wc(ZINC);
    const trim = wc(WHITE_TRIM);
    const midU = (cu0 + cu1) * 0.5;
    const t1 = windowedBlock(f, cu0, cv0, midU - 0.006, cv1, 0.014, 1, {
      wall: red,
      trim,
      roof: zinc,
      bayW: 0.12,
      lit: activeLit,
      boarded,
      parapet: false,
      clutter: false,
    }, seed);
    pitchedRoof(f, cu0, cv0, midU - 0.006, cv1, t1, 0.095, zinc, { kind: 'gable', ridgeU: false, overhang: 0.014, trim, gableWall: red });
    const t2 = windowedBlock(f, midU + 0.006, cv0 + 0.01, cu1, cv1, 0.014, 1, {
      wall: cedar,
      trim,
      roof: zinc,
      bayW: 0.12,
      lit: activeLit,
      boarded,
      parapet: false,
      clutter: false,
    }, seed + 17);
    pitchedRoof(f, midU + 0.006, cv0 + 0.01, cu1, cv1, t2, 0.085, zinc, { kind: 'gable', ridgeU: false, overhang: 0.014, trim, gableWall: cedar });
    // Weathered timber quay terrace + harbor bell frame
    pad(f, tu0, cv0 + 0.03, tu1, cv1, wc(DRIFTWOOD), 0.014, 0.006);
    if (!boarded) {
      parasol(f, tu0 + (tu1 - tu0) * 0.45, (cv0 + cv1) * 0.5, 0.02, wc(COBALT));
      bench(f, tu0 + (tu1 - tu0) * 0.6, cv1 - 0.03, true, 0.02);
      flagPole(f, tu1 - 0.02, cv1 + 0.06, 0.014, 0.17, civCol);
    }
    return true;
  }

  // Style 3: Contemporary Glass Yacht Pavilion: cantilevered white roof, reflective glazing & triangular sail shades
  const white = wc(P.white);
  const teak = wc(CIV.teak);
  const glCol = dayGlassTint(GLASS_SEA, COOL_LIT, on, 0.14);
  f.rbox(s, cu0, cv0, cu1, cv1, 0.014, 0.028, teak);
  f.rbox(f.b.g, cu0 + 0.012, cv0 + 0.012, cu1 - 0.012, cv1 - 0.012, 0.042, FLOOR_H * 1.05, glCol, { e: on ? 0.18 : 0 });
  // Sleek cantilevered white roof slab
  f.rbox(s, cu0 - 0.016, cv0 - 0.014, cu1 + 0.024, cv1 + 0.022, 0.042 + FLOOR_H * 1.05, 0.02, white);
  // Teak waterfront lounge terrace + sculptural white sail-shade canopy
  pad(f, tu0, cv0 + 0.03, tu1, cv1, teak, 0.014, 0.006);
  detail(f, () => {
    const su0 = tu0 + 0.02, su1 = tu1 - 0.02, sv0 = cv0 + 0.05, sv1 = cv1 - 0.02;
    f.cyl(f.b.m, su0, 0.02, sv0, 0.006, 0.105, P.steel, 5);
    f.cyl(f.b.m, su1, 0.02, sv0, 0.006, 0.095, P.steel, 5);
    f.cyl(f.b.m, (su0 + su1) * 0.5, 0.02, sv1, 0.006, 0.112, P.steel, 5);
    f.tri(s, [su0, 0.122, sv0], [(su0 + su1) * 0.5, 0.128, sv1], [su1, 0.112, sv0], white);
  });
  if (!boarded) {
    flagPole(f, tu1 - 0.02, cv1 + 0.06, 0.014, 0.17, civCol);
    if (on) f.box(f.b.e, (cu0 + cu1) * 0.5, 0.036 + FLOOR_H * 1.05, cv1 + 0.012, (cu1 - cu0) * 0.6, 0.008, 0.008, WARM_LAMP, { e: 2.75 });
  }
  return true;
}

// ============================================================================
// 2. FERRY TERMINAL ARCHITECTURAL STYLES (3 distinct passenger terminal looks)
// ============================================================================

export const FERRY_STYLES: readonly StyleDescriptor[] = [
  { id: 'ferry_classic_customs', label: 'Maritime Customs Terminal', style: 'Classic Harbor' },
  { id: 'ferry_modern_catamaran', label: 'Glass-Canopy Catamaran Hub', style: 'Contemporary Marine' },
  { id: 'ferry_victorian_slip', label: 'Victorian Brick Ferry Slip', style: 'Heritage Waterfront' },
];

export function ferryStyleIndex(tx: number, ty: number): number {
  return stratifiedIndex(tx, ty, FERRY_STYLES.length, 583);
}

export function describeFerryTerminalStyle(tx: number, ty: number): StyleDescriptor {
  return FERRY_STYLES[ferryStyleIndex(tx, ty)];
}

/**
 * Draws alternate landward ferry terminal pavilions (occupying [-hu+0.07 .. hu-0.07] x [-hv+0.06 .. 0.06])
 * for styles 1..2. Style 0 stays on the classic marble/teal customs house in `civic.ts`.
 */
export function buildFerryPavilionVariant(
  lot: Lot,
  f: Frame,
  hu: number,
  hv: number,
  styleIdx: number,
  seed: number
): boolean {
  if (styleIdx === 0) return false;
  const s = f.b.s;
  const { lit, abandoned, damaged, scorched, civCol } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const on = activeLit > 0;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.06, v1 = 0.06;

  if (styleIdx === 1) {
    // Modern Glass-Canopy Catamaran Terminal: reflective glass hall + sweeping cantilevered roof + cyan departure strip
    const white = wc(P.white);
    const glCol = dayGlassTint(GLASS_SEA, COOL_LIT, on, 0.14);
    f.rbox(s, u0, v0, u1, v1, 0.014, 0.024, wc(P.concrete[1]));
    f.rbox(f.b.g, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, 0.038, FLOOR_H * 1.15, glCol, { e: on ? 0.18 : 0 });
    f.rbox(s, u0 - 0.02, v0 - 0.015, u1 + 0.02, v1 + 0.045, 0.038 + FLOOR_H * 1.15, 0.02, white, { top: wc(TURQUOISE) });
    if (on) {
      f.box(f.b.e, 0, 0.034 + FLOOR_H * 1.15, v1 + 0.046, (u1 - u0) * 0.52, 0.014, 0.008, rgb('#7ee2ff'), { e: 2.8 });
    }
    clockFace(f, 0, v1 - 0.004, 0, 1, 0.038 + FLOOR_H * 0.9, 0.022, on);
    return true;
  }

  // Style 2: Victorian Brick & Copper Ferry Slip: rust brick hall, copper hip roof & octagonal clock cupola
  const brick = wc(P.bricks[0]);
  const stone = wc(P.limestone[1]);
  const copper = wc(P.copper);
  const top = windowedBlock(f, u0, v0, u1, v1, 0.014, 1, {
    wall: brick,
    trim: stone,
    roof: copper,
    shop: true,
    awning: civCol,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
  }, seed);
  pitchedRoof(f, u0, v0, u1, v1, top, 0.095, copper, { kind: 'hip', overhang: 0.016, trim: stone });
  const midV = (v0 + v1) * 0.5;
  f.cyl(s, 0, top + 0.072, midV, 0.052, 0.055, stone, 8);
  f.cyl(s, 0, top + 0.127, midV, 0.058, 0.045, copper, 8, 0.005);
  clockFace(f, 0, v1, 0, 1, top - 0.016, 0.025, on);
  return true;
}

// ============================================================================
// 3. BEACH BOARDWALK ARCHITECTURAL STYLES (4 distinct coastal boardwalk styles)
// ============================================================================

export const BOARDWALK_STYLES: readonly StyleDescriptor[] = [
  { id: 'boardwalk_classic_surf', label: 'Cedar Surf & Pier Boardwalk', style: 'Coastal Surf' },
  { id: 'boardwalk_victorian_promenade', label: 'Victorian Seaside Promenade', style: 'Victorian Resort' },
  { id: 'boardwalk_mediterranean_esplanade', label: 'Mediterranean Coastal Esplanade', style: 'Riviera Promenade' },
  { id: 'boardwalk_tropical_tiki', label: 'Tropical Tiki & Palms Boardwalk', style: 'Island Resort' },
];

export function boardwalkStyleIndex(tx: number, ty: number): number {
  return stratifiedIndex(tx, ty, BOARDWALK_STYLES.length, 585);
}

export function describeBoardwalkStyle(tx: number, ty: number): StyleDescriptor {
  return BOARDWALK_STYLES[boardwalkStyleIndex(tx, ty)];
}

/** Shared shore-extending timber or stone pier for boardwalk variants when adjacent to water. */
function boardwalkPier(
  f: Frame,
  hv: number,
  wSide: number,
  deckCol: RGB,
  topCol: RGB,
  postCol: RGB,
  boarded: boolean,
  on: boolean
): void {
  if (wSide === -1) return;
  const pierLen = 0.44;
  const pierW = 0.2;
  const pV = hv + pierLen * 0.5;
  f.box(f.b.s, 0, 0.022, pV, pierW, 0.022, pierLen, deckCol, { top: topCol });
  for (const sA of [-1, 1]) {
    for (const frac of [0.28, 0.82]) {
      f.box(f.b.s, sA * (pierW * 0.42), -0.2, hv + pierLen * frac, 0.024, 0.222, 0.024, postCol);
    }
  }
  if (!boarded) lampPost(f, 0, hv + pierLen - 0.05, 0.044, 0.11, on);
}

/**
 * Draws beach boardwalk architectural styles 1..3 (shore-aligned frame `f` already faces water on `+v`).
 * Style 0 stays on the classic cedar surf boardwalk in `parkStyles.ts`.
 */
export function buildBeachBoardwalkVariant(
  lot: Lot,
  f: Frame,
  hu: number,
  hv: number,
  wSide: number
): boolean {
  const styleIdx = boardwalkStyleIndex(lot.tx, lot.ty);
  if (styleIdx === 0) return false;
  const s = f.b.s;
  const { lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const on = activeLit > 0;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const bwDepth = Math.min(0.28, hv * 0.52);
  const bwU0 = -hu + 0.02, bwU1 = hu - 0.02;
  const bwV0 = -hv + 0.02, bwV1 = bwV0 + bwDepth;
  const bwCenterV = (bwV0 + bwV1) * 0.5;
  const bwSpanU = bwU1 - bwU0;

  if (styleIdx === 1) {
    // Victorian Seaside Promenade: white painted timber promenade, pastel bathing cabanas & octagonal seaside bandstand
    const deck = wc(rgb('#d9ceb8'));
    const white = wc(WHITE_TRIM);
    const post = wc(P.limestone[2]);
    f.box(s, 0, 0.02, bwCenterV, bwSpanU, 0.022, bwDepth, white, { top: deck });
    f.box(s, 0, 0.005, bwV1 + 0.035, Math.min(0.32, bwSpanU * 0.44), 0.015, 0.065, post);
    // White Victorian railing along landward edge
    detail(f, () => {
      const posts = Math.max(3, Math.round(bwSpanU / 0.24) + 1);
      for (let i = 0; i < posts; i++) {
        const pu = bwU0 + 0.03 + ((bwSpanU - 0.06) * i) / Math.max(1, posts - 1);
        f.box(s, pu, 0.042, bwV0 + 0.016, 0.014, 0.048, 0.014, white);
      }
      f.box(s, 0, 0.084, bwV0 + 0.016, bwSpanU - 0.05, 0.01, 0.016, white);
    });
    // Octagonal Victorian seaside pavilion kiosk on left boardwalk
    const pavU = -hu + Math.min(0.24, hu * 0.44);
    f.cyl(s, pavU, 0.042, bwCenterV, 0.095, 0.018, white, 8);
    detail(f, () => {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        f.box(s, pavU + Math.cos(a) * 0.075, 0.06, bwCenterV + Math.sin(a) * 0.075, 0.01, 0.072, 0.01, white);
      }
    });
    f.cyl(s, pavU, 0.132, bwCenterV, 0.11, 0.058, wc(P.copper), 8, 0.006);
    if (on) f.box(f.b.e, pavU, 0.11, bwCenterV, 0.022, 0.02, 0.022, WARM_LAMP, { e: 2.8 });

    // Row of pastel Victorian striped bathing cabanas on the golden sand!
    const cabCols = [PASTEL_PINK, PASTEL_MINT, PASTEL_BLUE, PASTEL_SUN];
    const cabN = Math.max(2, Math.min(5, Math.round(hu * 2.4)));
    const cabV = bwV1 + Math.min(0.22, (hv - bwV1) * 0.44);
    for (let i = 0; i < cabN; i++) {
      const cu = -hu + 0.16 + ((hu * 2 - 0.32) * i) / Math.max(1, cabN - 1);
      const col = wc(cabCols[(i + lot.tx + lot.ty) % cabCols.length]);
      f.box(s, cu, 0.006, cabV, 0.082, 0.072, 0.072, white);
      f.box(s, cu, 0.006, cabV + 0.036, 0.044, 0.058, 0.006, col);
      f.gable(s, cu, 0.078, cabV, 0.094, 0.084, 0.032, col, true, 0.006);
    }
    if (!boarded) {
      const lampN = Math.max(2, Math.min(5, Math.round(bwSpanU * 1.5) + 1));
      const pts: V3[] = [];
      for (let i = 0; i < lampN; i++) {
        const lu = bwU0 + 0.08 + ((bwSpanU - 0.16) * i) / Math.max(1, lampN - 1);
        lampPost(f, lu, bwV1 - 0.026, 0.042, 0.115, on);
        pts.push([lu, 0.15, bwV1 - 0.026]);
      }
      for (let i = 0; i < pts.length - 1; i++) {
        emitFestoon(f, pts[i], pts[i + 1], 0.018, 4, 0.014, [WARM_LAMP, PASTEL_PINK], activeLit);
      }
    }
    boardwalkPier(f, hv, wSide, white, deck, post, boarded, on);
    return true;
  }

  if (styleIdx === 2) {
    // Mediterranean Coastal Esplanade: travertine stone promenade, terracotta pergola café, cobalt/terracotta umbrellas & stone jetty
    const trav = wc(TRAVERTINE);
    const terra = wc(TERRACOTTA);
    const cobalt = wc(COBALT);
    f.box(s, 0, 0.016, bwCenterV, bwSpanU, 0.026, bwDepth, trav, { top: shade(trav, 1.03) });
    f.box(s, 0, 0.004, bwV1 + 0.034, Math.min(0.36, bwSpanU * 0.48), 0.014, 0.062, shade(trav, 0.92));
    // Low Mediterranean stone parapet wall along landward edge
    f.box(s, 0, 0.042, bwV0 + 0.022, bwSpanU - 0.04, 0.034, 0.028, shade(trav, 0.94), { top: trav });
    // Pergola-shaded café terrace on left half of esplanade
    const pgU0 = bwU0 + 0.06, pgU1 = Math.min(0.06, bwU0 + bwSpanU * 0.48);
    if (pgU1 - pgU0 > 0.14) {
      for (const pu of [pgU0, pgU1]) {
        for (const pv of [bwV0 + 0.045, bwV1 - 0.035]) {
          f.cyl(s, pu, 0.042, pv, 0.012, 0.095, trav, 6);
        }
      }
      f.rbox(s, pgU0 - 0.01, bwV0 + 0.035, pgU1 + 0.01, bwV1 - 0.025, 0.137, 0.014, terra);
      if (on) f.box(f.b.e, (pgU0 + pgU1) * 0.5, 0.125, bwCenterV, 0.024, 0.014, 0.024, WARM_LAMP, { e: 2.78 });
    }
    // Cobalt & terracotta parasols across the sunlit beach sand
    const uN = Math.max(2, Math.min(5, Math.round(hu * 2.5)));
    const sandV = bwV1 + (hv - bwV1) * 0.52;
    for (let i = 0; i < uN; i++) {
      const uu = -hu + 0.15 + ((hu * 2 - 0.3) * i) / Math.max(1, uN - 1);
      const col = i % 2 === 0 ? cobalt : terra;
      if (!boarded) parasol(f, uu, sandV, 0.006, col);
      detail(f, () => {
        f.box(s, uu + 0.048, 0.006, sandV + 0.012, 0.036, 0.012, 0.068, wc(WHITE_TRIM));
      });
    }
    if (!boarded) {
      lampPost(f, bwU0 + 0.09, bwV1 - 0.03, 0.042, 0.11, on);
      lampPost(f, bwU1 - 0.09, bwV1 - 0.03, 0.042, 0.11, on);
      bench(f, hu * 0.36, bwCenterV, true, 0.042);
    }
    boardwalkPier(f, hv, wSide, trav, shade(trav, 0.94), shade(trav, 0.8), boarded, on);
    return true;
  }

  // Style 3: Tropical Tiki & Palms Boardwalk: driftwood deck, thatched tiki bar pavilion, bright beach cabanas & lantern string
  const drift = wc(DRIFTWOOD);
  const driftDark = wc(shade(DRIFTWOOD, 0.84));
  const thatch = wc(THATCH);
  const coral = wc(CORAL);
  const turq = wc(TURQUOISE);
  f.box(s, 0, 0.022, bwCenterV, bwSpanU, 0.02, bwDepth, drift, { top: driftDark });
  f.box(s, 0, 0.006, bwV1 + 0.035, Math.min(0.32, bwSpanU * 0.42), 0.016, 0.064, driftDark);
  // Thatched Tiki Bar Pavilion on the boardwalk
  const tkU = -hu + Math.min(0.24, hu * 0.44);
  f.box(s, tkU, 0.042, bwCenterV, 0.15, 0.052, 0.11, wc(CEDAR), { top: drift });
  detail(f, () => {
    for (const du of [-0.065, 0.065]) {
      for (const dv of [-0.045, 0.045]) {
        f.cyl(s, tkU + du, 0.094, bwCenterV + dv, 0.007, 0.044, wc(P.wood), 5);
      }
    }
  });
  f.cyl(s, tkU, 0.136, bwCenterV, 0.125, 0.062, thatch, 8, 0.012);
  if (on) f.box(f.b.e, tkU, 0.114, bwCenterV + 0.055, 0.11, 0.014, 0.008, rgb('#ffbe66'), { e: 2.85 });

  // Tropical shaded thatch cabanas + coral/turquoise beach spots on the sand
  const spotN = Math.max(2, Math.min(4, Math.round(hu * 2.2)));
  const sandV = bwV1 + (hv - bwV1) * 0.52;
  for (let i = 0; i < spotN; i++) {
    const su = -hu + 0.17 + ((hu * 2 - 0.34) * i) / Math.max(1, spotN - 1);
    if (i % 2 === 0) {
      // Mini thatched palapa umbrella
      f.cyl(s, su, 0.006, sandV, 0.006, 0.082, wc(P.wood), 5);
      f.cyl(s, su, 0.078, sandV, 0.068, 0.034, thatch, 8, 0.008);
    } else if (!boarded) {
      parasol(f, su, sandV, 0.006, i % 4 === 1 ? coral : turq);
    }
    detail(f, () => {
      f.box(s, su + 0.045, 0.006, sandV + 0.02, 0.032, 0.011, 0.062, i % 2 === 0 ? turq : coral);
    });
  }
  if (!boarded) {
    const lampN = Math.max(2, Math.min(5, Math.round(bwSpanU * 1.6) + 1));
    const pts: V3[] = [];
    for (let i = 0; i < lampN; i++) {
      const lu = bwU0 + 0.08 + ((bwSpanU - 0.16) * i) / Math.max(1, lampN - 1);
      lampPost(f, lu, bwV1 - 0.026, 0.042, 0.11, on);
      pts.push([lu, 0.145, bwV1 - 0.026]);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      emitFestoon(f, pts[i], pts[i + 1], 0.018, 4, 0.014, [WARM_LAMP, CORAL], activeLit);
    }
  }
  boardwalkPier(f, hv, wSide, drift, driftDark, wc(P.timber), boarded, on);
  return true;
}

// ============================================================================
// 4. NEIGHBORHOOD POCKET PARK ARCHITECTURAL STYLES (6 distinct pocket park looks)
// ============================================================================

export const POCKET_PARK_STYLES: readonly StyleDescriptor[] = [
  { id: 'park_civic_fountain', label: 'Civic Fountain Green', style: 'Classic Neighborhood Park' },
  { id: 'park_victorian_bandstand', label: 'Victorian Bandstand Park', style: 'Heritage Gazebo Green' },
  { id: 'park_zen_koi_pond', label: 'Zen Koi Pond & Footbridge', style: 'Tranquil Water Garden' },
  { id: 'park_amphitheater_pergola', label: 'Neighborhood Pergola Amphitheater', style: 'Community Pocket Park' },
  { id: 'park_community_orchard', label: 'Community Raised-Bed Garden', style: 'Urban Allotment Park' },
  { id: 'park_sculpture_chess', label: 'Sculpture & Chess Terrace', style: 'Modern Pocket Plaza' },
];

export function pocketParkStyleIndex(tx: number, ty: number, variant = 0): number {
  return (((variant | 0) + stratifiedIndex(tx, ty, POCKET_PARK_STYLES.length, 601)) % POCKET_PARK_STYLES.length + POCKET_PARK_STYLES.length) % POCKET_PARK_STYLES.length;
}

export function describePocketParkStyle(tx: number, ty: number, variant = 0): StyleDescriptor {
  return POCKET_PARK_STYLES[pocketParkStyleIndex(tx, ty, variant)];
}

/**
 * Draws the focal centerpiece of neighborhood pocket parks for styles 2..5 (leaving styles 0..1 to the
 * classic fountain & Victorian bandstand in `buildings3d.ts`). Keeps outer tree quadrants (`r > 0.25`)
 * clear for `vegetation3d.ts` lawn trees so trees frame the park without clipping.
 */
export function buildPocketParkCenterpiece(lot: Lot, styleIdx: number, ck: number): boolean {
  if (styleIdx <= 1) return false;
  const { f, lit, abandoned, damaged, scorched } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const on = activeLit > 0;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  if (styleIdx === 2) {
    // Zen Koi Pond & Arched Timber Footbridge + Japanese stone toro lantern
    f.rbox(s, -0.175 * ck, -0.145 * ck, 0.175 * ck, 0.145 * ck, 0.016, 0.012, wc(P.limestone[3]));
    f.flat(f.b.g, -0.155 * ck, -0.125 * ck, 0.155 * ck, 0.125 * ck, 0.029, AQUA_POND, on ? 3.45 : 0);
    // Stepped arched cedar footbridge spanning the pond
    f.rbox(s, -0.19 * ck, -0.04 * ck, 0.19 * ck, 0.04 * ck, 0.031, 0.014, wc(CEDAR));
    f.rbox(s, -0.11 * ck, -0.038 * ck, 0.11 * ck, 0.038 * ck, 0.045, 0.01, wc(P.woodLight));
    detail(f, () => {
      // Stone toro lantern by pond corner
      const lu = 0.145 * ck, lv = 0.115 * ck;
      f.cyl(s, lu, 0.028, lv, 0.016, 0.048, wc(P.limestone[2]), 6);
      if (on) f.box(f.b.e, lu, 0.076, lv, 0.02, 0.022, 0.02, WARM_LAMP, { e: 2.75 });
      else f.box(s, lu, 0.076, lv, 0.02, 0.022, 0.02, wc(P.limestone[1]));
      f.cyl(s, lu, 0.098, lv, 0.03, 0.02, wc(P.limestone[2]), 6, 0.005);
    });
    return true;
  }

  if (styleIdx === 3) {
    // Neighborhood Pergola Amphitheater: tiered stone seating arcs around a sunny pocket stage + vine pergola
    const stageR = 0.11 * ck;
    f.cyl(s, 0, 0.016, 0.04 * ck, stageR, 0.02, wc(TRAVERTINE), 12);
    // Two concentric semicircular limestone seating tiers on -v half
    for (let i = 0; i < 5; i++) {
      const a = Math.PI + (Math.PI * (i + 0.5)) / 5;
      const r1 = 0.145 * ck, r2 = 0.185 * ck;
      const u1 = Math.cos(a) * r1, v1 = Math.sin(a) * r1 + 0.02 * ck;
      const u2 = Math.cos(a) * r2, v2 = Math.sin(a) * r2 + 0.02 * ck;
      f.box(s, u1, 0.016, v1, 0.055 * ck, 0.024, 0.032 * ck, wc(P.limestone[1]));
      f.box(s, u2, 0.016, v2, 0.062 * ck, 0.046, 0.034 * ck, wc(P.limestone[2]));
    }
    // Timber pergola framing the pocket stage
    const pu = 0.1 * ck, pv0 = 0.02 * ck, pv1 = 0.14 * ck;
    for (const su of [-pu, pu]) {
      for (const sv of [pv0, pv1]) f.box(s, su, 0.036, sv, 0.016, 0.095, 0.016, wc(CEDAR));
    }
    f.rbox(s, -pu - 0.014, pv0 - 0.01, pu + 0.014, pv1 + 0.01, 0.131, 0.014, wc(P.hedge), { top: wc(rgb('#7fa852')) });
    if (on) f.box(f.b.e, 0, 0.12, (pv0 + pv1) * 0.5, 0.03, 0.014, 0.024, WARM_LAMP, { e: 2.8 });
    return true;
  }

  if (styleIdx === 4) {
    // Community Orchard & Raised-Bed Garden: 4 colorful timber raised planter beds + central glass potting arbor
    const bedOff = 0.115 * ck;
    const bedS = 0.088 * ck;
    const soil = wc(rgb('#6b5038'));
    let idx = 0;
    for (const su of [-bedOff, bedOff]) {
      for (const sv of [-bedOff, bedOff]) {
        f.box(s, su, 0.016, sv, bedS, 0.026, bedS, wc(CEDAR), { top: soil });
        const bloom = FLOWERS[(idx + lot.tx + lot.ty) % FLOWERS.length];
        f.box(s, su, 0.042, sv, bedS * 0.72, 0.018, bedS * 0.72, wc(P.hedge), { top: bloom });
        idx++;
      }
    }
    // Central miniature community greenhouse / potting pavilion
    const gw = 0.068 * ck;
    const glCol = dayGlassTint(GLASS_SEA, WARM_LIT, on, 0.15);
    f.box(s, 0, 0.016, 0, gw * 2, 0.024, gw * 2, wc(P.bricks[0]));
    f.box(f.b.g, 0, 0.04, 0, gw * 1.85, 0.068, gw * 1.85, glCol, { e: on ? 0.42 : 0 });
    f.gable(s, 0, 0.108, 0, gw * 2.1, gw * 2.1, 0.042, wc(WHITE_TRIM), true, 0.008);
    return true;
  }

  // Style 5: Sculpture & Chess Terrace Pocket Park: checkerboard terrace, bronze ribbon sculpture & stone chess tables
  const tr = 0.175 * ck;
  f.rbox(s, -tr, -tr, tr, tr, 0.016, 0.01, wc(TRAVERTINE));
  // Checkerboard slate inlays cleanly stacked +0.003 above terrace
  const cell = tr * 0.48;
  for (let gx = -1; gx <= 0; gx++) {
    for (let gy = -1; gy <= 0; gy++) {
      if ((gx + gy) % 2 !== 0) continue;
      f.flat(s, gx * cell, gy * cell, (gx + 1) * cell - 0.004, (gy + 1) * cell - 0.004, 0.028, wc(ZINC));
    }
  }
  // Uplighted bronze civic sculpture on stepped limestone plinth
  f.box(s, 0, 0.026, 0, 0.11 * ck, 0.036, 0.11 * ck, wc(P.limestone[0]));
  f.cyl(f.b.m, 0, 0.062, 0, 0.032 * ck, 0.15 * ck, wc(BRONZE), 6, 0.014 * ck);
  f.box(f.b.m, 0, 0.155 * ck, 0, 0.095 * ck, 0.026 * ck, 0.026 * ck, wc(P.gold));
  if (on) {
    f.box(f.b.e, 0, 0.062, 0.062 * ck, 0.028, 0.014, 0.014, WARM_LAMP, { e: 2.75 });
  }
  // Twin neighborhood chess tables on opposite corners of the terrace
  detail(f, () => {
    for (const [tu, tv] of [[-0.125 * ck, 0.125 * ck], [0.125 * ck, -0.125 * ck]]) {
      f.cyl(s, tu, 0.026, tv, 0.014, 0.028, wc(P.limestone[2]), 6);
      f.box(s, tu, 0.054, tv, 0.044, 0.008, 0.044, wc(WHITE_TRIM), { top: wc(ZINC) });
    }
  });
  return true;
}
