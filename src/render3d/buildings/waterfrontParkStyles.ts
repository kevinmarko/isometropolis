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
 *   - Zero coplanar face overlaps (distinct Y stacking >= 0.002..0.004, offset mullions/trim).
 *   - Strict dark-lot zero-emissive (`activeLit = boarded ? 0 : lit`; zero emissive when 0).
 *   - Steady park/waterfront accent glow at `e = 2.65..3.50` (never flicker band 0.90..2.0 on lamps).
 */
import { rgb, shade, type RGB, type V3 } from '../geoKit.ts';
import {
  FLOOR_H,
  Frame,
  P,
  WATER_Y,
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
import { yardPaint } from './industrial.ts';
import { CIV, parasol, smallBoat } from './civicKit.ts';
import { planks, ropeCoil, ropeRail } from './tradeDressing.ts';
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
const THATCH_DARK = rgb('#b49858');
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
const TORCH_FLAME = rgb('#ffbe5c');
const AQUA_POND = rgb('#34bad6');
const PALM_TRUNK = rgb('#8f6b49');
const PALM_FROND = rgb('#3f8f3f');
const PALM_FROND_TIP = rgb('#357a36');
const CYPRESS_GREEN = rgb('#316b3b');
const SEA_OAT_BLADE = rgb('#8fae5a');
const SEA_OAT_HEAD = rgb('#d8c27a');
const ROPE_TAN = rgb('#bfa678');
const KOI_ORANGE = rgb('#f97316');
const LOTUS_PINK = rgb('#f472b6');
const LILY_GREEN = rgb('#5fb34f');
const BAMBOO_GREEN = rgb('#5c9644');
const FLOWERS: RGB[] = [rgb('#f472b6'), rgb('#facc15'), rgb('#f87171'), rgb('#c084fc'), rgb('#fb923c')];
const TOWEL_PALETTE: RGB[] = [rgb('#f07368'), rgb('#59b5e6'), rgb('#fae06b'), rgb('#6ed3b6'), rgb('#d98be3')];

// ============================================================================
// SHARED COASTAL, MARITIME & GARDEN DETAIL HELPERS
// ============================================================================

/** Swaying low-poly coconut palm on sand/esplanade at local (u, v); keep trunk >= 0.14 * s inside lot bounds. */
function coastalPalm(lot: Lot, f: Frame, u: number, v: number, s: number, seed: number): void {
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const trunk = wc(PALM_TRUNK);
  const segs = 3;
  const segH = 0.03 * s;
  const lean = (seed % 2 === 0 ? 1 : -1) * 0.011 * s;
  for (let i = 0; i < segs; i++) {
    const r0 = 0.0092 * s * (1 - i * 0.16);
    const r1 = 0.0092 * s * (1 - (i + 1) * 0.16);
    f.cyl(f.b.s, u + (lean * i) / segs, 0.004 + i * segH, v, r0, segH, trunk, 6, r1);
  }
  const cu = u + lean;
  const topY = 0.004 + segs * segH;
  f.box(f.b.s, cu, topY - 0.002, v, 0.019 * s, 0.012, 0.019 * s, wc(shade(PALM_TRUNK, 0.7)), { noBottom: true });
  const q = f.p(cu, topY, v);
  const fronds = 7;
  const phase = (seed * 0.61) % 1;
  for (let k = 0; k < fronds; k++) {
    const a = ((k + phase) / fronds) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const y0 = topY + 0.002 + k * 0.0035;
    const len = 0.055 * s;
    const mid = 0.012 * s + len * 0.5;
    f.b.s.box(q[0] + dx * mid, y0, q[2] + dz * mid, len, 0.006, 0.014 * s, wc(PALM_FROND), {
      rotY: Math.atan2(dz, dx),
      noBottom: true,
    });
    const tlen = 0.032 * s;
    const tmid = 0.012 * s + len + tlen * 0.5 - 0.004;
    f.b.s.box(q[0] + dx * tmid, y0 - 0.019 * s, q[2] + dz * tmid, tlen, 0.005, 0.0105 * s, wc(PALM_FROND_TIP), {
      rotY: Math.atan2(dz, dx),
      noBottom: true,
    });
  }
}

/** Ceramic terracotta or stone urn planter with coastal cypress spire or rounded greenery. */
function coastalPlanterUrn(
  lot: Lot,
  f: Frame,
  u: number,
  v: number,
  y: number,
  potCol: RGB,
  tallCypress: boolean,
  bloomCol?: RGB
): void {
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  f.cyl(f.b.s, u, y, v, 0.013, 0.022, wc(potCol), 7, 0.018);
  f.cyl(f.b.s, u, y + 0.022, v, 0.019, 0.005, wc(shade(potCol, 0.88)), 7, 0.018);
  if (tallCypress) {
    f.cyl(f.b.s, u, y + 0.027, v, 0.016, 0.068, wc(CYPRESS_GREEN), 7, 0.004);
  } else {
    f.cyl(f.b.s, u, y + 0.027, v, 0.017, 0.016, wc(P.hedge), 7, 0.01);
    if (bloomCol) {
      f.box(f.b.s, u, y + 0.043, v, 0.012, 0.008, 0.012, wc(bloomCol));
    }
  }
}

/** Slender sea-oats dune grass clump with pale golden seed heads along sand/stair edges. */
function seaOatsTuft(lot: Lot, f: Frame, u: number, v: number, seed: number): void {
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  detail(f, () => {
    const blades = 5;
    for (let i = 0; i < blades; i++) {
      const a = ((i + (seed % 3) * 0.3) / blades) * Math.PI * 2;
      const ru = Math.cos(a) * 0.015;
      const rv = Math.sin(a) * 0.015;
      const h = 0.044 + ((i * 7 + seed) % 5) * 0.006;
      f.box(f.b.s, u + ru, 0.004, v + rv, 0.0035, h, 0.0035, wc(SEA_OAT_BLADE));
      f.box(f.b.s, u + ru * 1.28, 0.004 + h - 0.004, v + rv * 1.28, 0.0055, 0.013, 0.0055, wc(SEA_OAT_HEAD));
    }
  });
}

/** Wooden beach sun lounger + colorful towel + white pillow headrest on the sand. */
function sunLoungerSpot(lot: Lot, f: Frame, u: number, v: number, towelCol: RGB, frameCol: RGB): void {
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  detail(f, () => {
    f.box(f.b.s, u, 0.005, v, 0.036, 0.007, 0.072, wc(frameCol));
    f.box(f.b.s, u, 0.012, v + 0.004, 0.03, 0.004, 0.056, wc(towelCol));
    f.box(f.b.s, u, 0.016, v - 0.022, 0.028, 0.013, 0.016, wc(WHITE_TRIM));
  });
}

/** Elevated coastal lifeguard chair on stilts with slatted seat and bright rescue buoy. */
function lifeguardChair(lot: Lot, f: Frame, u: number, v: number, frameCol: RGB, accentCol: RGB): void {
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const fc = wc(frameCol);
  const ac = wc(accentCol);
  detail(f, () => {
    for (const du of [-0.022, 0.022]) {
      for (const dv of [-0.02, 0.02]) {
        f.box(f.b.s, u + du, 0.004, v + dv, 0.007, 0.068, 0.007, fc);
      }
    }
    // Elevated seat platform, armrests, and backrest
    f.box(f.b.s, u, 0.072, v, 0.056, 0.009, 0.052, fc);
    f.box(f.b.s, u, 0.081, v - 0.02, 0.052, 0.038, 0.008, fc);
    f.box(f.b.s, u, 0.082, v + 0.002, 0.044, 0.005, 0.038, ac);
    // Front ladder rungs & rescue buoy hung on side
    f.box(f.b.s, u, 0.024, v + 0.025, 0.036, 0.005, 0.006, fc);
    f.box(f.b.s, u, 0.048, v + 0.025, 0.036, 0.005, 0.006, fc);
    f.box(f.b.s, u + 0.031, 0.054, v, 0.008, 0.026, 0.014, ac);
  });
}

/** Decorative timber surfboard rack with 3 colorful standing boards. */
function surfboardRack(lot: Lot, f: Frame, u: number, v: number, cols: readonly RGB[]): void {
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  detail(f, () => {
    f.box(f.b.s, u, 0.005, v - 0.018, 0.086, 0.01, 0.012, wc(P.wood));
    f.box(f.b.s, u, 0.038, v - 0.018, 0.086, 0.007, 0.008, wc(P.woodLight));
    for (let i = 0; i < 3; i++) {
      const bu = u + (i - 1) * 0.025;
      const col = wc(cols[i % cols.length]);
      f.box(f.b.s, bu, 0.006, v, 0.014, 0.074, 0.024, col);
      f.box(f.b.s, bu, 0.032, v + 0.013, 0.005, 0.04, 0.003, wc(WHITE_TRIM));
    }
  });
}

/** Seaside promenade welcome sign on twin timber posts. */
function seasideSign(lot: Lot, f: Frame, u: number, v: number, y: number, postCol: RGB, boardCol: RGB, accentCol: RGB): void {
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  detail(f, () => {
    for (const du of [-0.028, 0.028]) {
      f.box(f.b.s, u + du, y, v, 0.007, 0.064, 0.007, wc(postCol));
    }
    f.box(f.b.s, u, y + 0.036, v, 0.074, 0.032, 0.009, wc(boardCol));
    f.box(f.b.s, u, y + 0.046, v + 0.006, 0.054, 0.01, 0.003, wc(accentCol));
  });
}

/** Bamboo tiki torch: steady warm flame (`e = 2.80`) ONLY when `on`, unlit wooden cap when `!on`. */
function tikiTorch(lot: Lot, f: Frame, u: number, v: number, y: number, on: boolean): void {
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  detail(f, () => {
    f.cyl(f.b.s, u, y, v, 0.005, 0.078, wc(P.woodLight), 5);
    f.cyl(f.b.s, u, y + 0.074, v, 0.01, 0.018, wc(THATCH_DARK), 6, 0.013);
    if (on) {
      f.box(f.b.e, u, y + 0.092, v, 0.013, 0.02, 0.013, TORCH_FLAME, { e: 2.8 });
    } else {
      f.cyl(f.b.s, u, y + 0.092, v, 0.007, 0.01, wc(P.timber), 5, 0.003);
    }
  });
}

/** Café bistro pedestal table + two flanking stools (near-only detail). */
function bistroTableSet(lot: Lot, f: Frame, u: number, v: number, y: number, topCol: RGB, accentCol: RGB): void {
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  detail(f, () => {
    f.cyl(f.b.m, u, y, v, 0.004, 0.026, P.steelDark, 5);
    f.cyl(f.b.s, u, y + 0.026, v, 0.024, 0.005, wc(topCol), 8);
    f.cyl(f.b.s, u, y + 0.031, v, 0.012, 0.002, wc(accentCol), 8);
    for (const su of [-0.033, 0.033]) {
      f.cyl(f.b.s, u + su, y, v, 0.009, 0.017, wc(CIV.teak), 6);
    }
  });
}

/** Folded canvas sail bag + coiled mooring rope accent on a marina quay. */
function marinaSailAndRope(lot: Lot, f: Frame, u: number, v: number, y: number): void {
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  detail(f, () => {
    f.box(f.b.s, u, y, v, 0.056, 0.016, 0.024, wc(CIV.canvas));
    f.box(f.b.s, u, y + 0.016, v, 0.042, 0.008, 0.018, wc(WHITE_TRIM));
    f.cyl(f.b.s, u + 0.044, y, v + 0.004, 0.016, 0.009, wc(ROPE_TAN), 8, 0.014, wc(shade(ROPE_TAN, 0.8)));
  });
}

/** Brass nautical wind-vane finial atop a marina/ferry roofline. */
function nauticalWindVane(f: Frame, u: number, y: number, v: number, height = 0.056): void {
  detail(f, () => {
    f.cyl(f.b.m, u, y, v, 0.005, height, P.gold, 6, 0.003);
    f.box(f.b.m, u, y + height * 0.72, v, 0.044, 0.005, 0.005, P.gold);
    f.box(f.b.m, u, y + height * 0.72, v, 0.005, 0.005, 0.032, P.gold);
    f.cyl(f.b.m, u, y + height, v, 0.009, 0.01, P.gold, 6, 0.002);
  });
}

// ============================================================================
// 1. MARINA ARCHITECTURAL STYLES (6 distinct waterfront clubhouse styles)
// ============================================================================

export const MARINA_STYLES: readonly StyleDescriptor[] = [
  { id: 'marina_new_england', label: 'New England Yacht Club', style: 'Coastal Clapboard' },
  { id: 'marina_mediterranean', label: 'Riviera Harbor Club', style: 'Mediterranean Stucco' },
  { id: 'marina_nordic', label: 'Nordic Timber Boathouse', style: 'Scandinavian Waterfront' },
  { id: 'marina_glass_pavilion', label: 'Glass Yacht Pavilion', style: 'Contemporary Marina' },
  { id: 'marina_venetian_lagoon', label: 'Venetian Lagoon Boathouse', style: 'Venetian Waterfront' },
  { id: 'marina_art_deco_lido', label: 'Art Deco Lido Yacht Club', style: 'Streamline Moderne' },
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
  const clubMidU = (cu0 + cu1) * 0.5;
  const clubMidV = (cv0 + cv1) * 0.5;
  const terMidU = (tu0 + tu1) * 0.5;
  const terMidV = (cv0 + cv1) * 0.5;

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
    // Harbor master clock on seaward wall & brass wind-vane finial on hip apex
    clockFace(f, clubMidU, cv1 + 0.004, 0, 1, top - 0.028, 0.022, on);
    nauticalWindVane(f, clubMidU, top + 0.088, clubMidV, 0.056);
    // Travertine waterfront café terrace + timber pergola beams + warm lanterns + café tables
    pad(f, tu0, cv0 + 0.03, tu1, cv1, trim, 0.014, 0.006);
    detail(f, () => {
      for (const pu of [tu0 + 0.025, tu1 - 0.025]) {
        for (const pv of [cv0 + 0.05, cv1 - 0.02]) {
          f.box(s, pu, 0.02, pv, 0.014, 0.082, 0.014, trim);
        }
      }
      for (let i = 0; i < 4; i++) {
        const bv = cv0 + 0.05 + ((cv1 - cv0 - 0.07) * i) / 3;
        f.box(s, terMidU, 0.102, bv, tu1 - tu0 - 0.02, 0.01, 0.012, wc(CEDAR));
      }
      // Terrace wall & pergola lanterns (`e = 2.75` ONLY when `on`)
      for (const lu of [tu0 + 0.05, tu1 - 0.05]) {
        if (on) {
          f.box(f.b.e, lu, 0.09, cv1 - 0.02, 0.014, 0.012, 0.014, WARM_LAMP, { e: 2.75 });
        } else {
          f.box(f.b.m, lu, 0.09, cv1 - 0.02, 0.014, 0.012, 0.014, P.steelDark);
        }
      }
      // Terracotta olive/cypress planter urns framing clubhouse doorway & folded sail bag on quay
      coastalPlanterUrn(lot, f, cu0 + 0.035, cv1 + 0.03, 0.014, TERRACOTTA, false, CORAL);
      coastalPlanterUrn(lot, f, cu1 - 0.035, cv1 + 0.03, 0.014, TERRACOTTA, true);
    });
    if (!boarded) {
      parasol(f, tu0 + (tu1 - tu0) * 0.34, terMidV + 0.02, 0.02, wc(TURQUOISE));
      parasol(f, tu0 + (tu1 - tu0) * 0.72, terMidV - 0.06, 0.02, wc(WHITE_TRIM));
      bistroTableSet(lot, f, tu0 + (tu1 - tu0) * 0.68, cv1 - 0.075, 0.02, WHITE_TRIM, COBALT);
      marinaSailAndRope(lot, f, clubMidU - 0.05, cv1 + 0.055, 0.014);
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
    const redMidU = (cu0 + midU - 0.006) * 0.5;
    const cedarMidU = (midU + 0.006 + cu1) * 0.5;
    // Harbor master clock on the red boathouse gable + nautical wind-vane finial
    clockFace(f, redMidU, cv1 + 0.004, 0, 1, t1 + 0.024, 0.02, on);
    nauticalWindVane(f, redMidU, t1 + 0.095, clubMidV, 0.052);
    // Weathered timber quay terrace + Nordic gable trim, timber slipway skids & harbor lanterns
    pad(f, tu0, cv0 + 0.03, tu1, cv1, wc(DRIFTWOOD), 0.014, 0.006);
    detail(f, () => {
      // Crisp white Nordic gable king-post finials & ridge caps
      f.box(s, redMidU, t1 + 0.088, cv1 + 0.012, 0.012, 0.028, 0.01, trim);
      f.box(s, cedarMidU, t2 + 0.078, cv1 + 0.012, 0.012, 0.024, 0.01, trim);
      // Timber boat-slipway skids & wooden rollers projecting onto the quay in front of the cedar boathouse
      for (const su of [-0.042, 0.042]) {
        f.box(s, cedarMidU + su, 0.015, cv1 + 0.05, 0.012, 0.008, 0.088, wc(P.timber));
      }
      for (let i = 0; i < 3; i++) {
        f.box(s, cedarMidU, 0.023, cv1 + 0.024 + i * 0.026, 0.096, 0.005, 0.01, wc(P.woodLight));
      }
      // Warm maritime wall lanterns flanking the red boathouse entry (`e = 2.75` ONLY when `on`)
      for (const du of [-0.055, 0.055]) {
        const lu = redMidU + du;
        if (on) {
          f.box(f.b.e, lu, 0.078, cv1 + 0.012, 0.012, 0.016, 0.012, WARM_LAMP, { e: 2.75 });
        } else {
          f.box(f.b.m, lu, 0.078, cv1 + 0.012, 0.012, 0.016, 0.012, P.steelDark);
        }
      }
    });
    if (!boarded) {
      parasol(f, tu0 + (tu1 - tu0) * 0.42, terMidV - 0.04, 0.02, wc(COBALT));
      bistroTableSet(lot, f, tu0 + (tu1 - tu0) * 0.72, cv0 + 0.11, 0.02, WHITE_TRIM, FALUN_RED);
      bench(f, tu0 + (tu1 - tu0) * 0.56, cv1 - 0.03, true, 0.02);
      marinaSailAndRope(lot, f, redMidU - 0.02, cv1 + 0.052, 0.014);
      flagPole(f, tu1 - 0.02, cv1 + 0.06, 0.014, 0.17, civCol);
    }
    return true;
  }

  if (styleIdx === 4) {
    // Venetian Lagoon Boathouse: ochre stucco + terracotta hip roof, arched stone water-gate frame, striped Venetian café awning & paline poles
    const ochre = wc(OCHRE), terra = wc(TERRACOTTA), white = wc(WHITE_TRIM), red = wc(FALUN_RED), trav = wc(TRAVERTINE);
    const rY = windowedBlock(f, cu0, cv0, cu1, cv1, 0.014, 1, {
      wall: ochre,
      trim: white,
      roof: terra,
      bayW: 0.14,
      lit: activeLit,
      boarded,
      parapet: false,
      clutter: false,
      bands: false,
      entrance: false,
    }, seed + 41);
    pitchedRoof(f, cu0 - 0.016, cv0 - 0.016, cu1 + 0.016, cv1 + 0.016, rY, 0.088, terra, { kind: 'hip', overhang: 0 });
    // Harbor clock dormer pediment, ridge cap & brass nautical wind-vane finial on terracotta hip roof
    f.box(s, clubMidU, rY + 0.088, clubMidV, Math.max(0.08, (cu1 - cu0) * 0.34), 0.010, 0.014, white);
    nauticalWindVane(f, clubMidU, rY + 0.098, clubMidV, 0.056);
    f.box(s, clubMidU, rY + 0.002, cv1 - 0.008, 0.058, 0.046, 0.024, white);
    f.gable(s, clubMidU, rY + 0.048, cv1 - 0.008, 0.064, 0.028, 0.018, terra, false, 0.003);
    clockFace(f, clubMidU, cv1 + 0.006, 0, 1, rY + 0.025, 0.018, on);
    // Arched Istrian-stone water-gate frame proud of seaward boathouse wall (cleanly below windowedBlock cornice)
    const gateW = Math.min(0.15, (cu1 - cu0) * 0.34);
    const gateH = Math.min(0.054, (rY - 0.064) * 0.68);
    f.box(s, clubMidU - gateW * 0.5 - 0.011, 0.014, cv1 + 0.012, 0.022, gateH, 0.020, white);
    f.box(s, clubMidU + gateW * 0.5 + 0.011, 0.014, cv1 + 0.012, 0.022, gateH, 0.020, white);
    f.box(s, clubMidU, 0.014 + gateH, cv1 + 0.013, gateW + 0.050, 0.011, 0.022, white);
    f.box(s, clubMidU, 0.014 + gateH + 0.011, cv1 + 0.012, gateW * 0.72, 0.008, 0.018, trav);
    f.box(s, clubMidU, 0.014 + gateH + 0.001, cv1 + 0.026, 0.016, 0.020, 0.006, white);
    f.box(s, clubMidU, 0.014, cv1 + 0.009, gateW - 0.004, gateH * 0.72, 0.006, wc(P.timber));
    const fanGl = dayGlassTint(GLASS_SEA, WARM_LIT, on, 0.15);
    f.box(f.b.g, clubMidU, 0.014 + gateH * 0.74, cv1 + 0.010, gateW * 0.76, gateH * 0.22, 0.005, fanGl, { e: on ? 0.38 : 0 });
    // Waterfront stone arcade terrace shaded by a striped red-and-cream Venetian café awning + striped paline mooring poles
    pad(f, tu0, cv0, tu1, cv1, trav, 0.014, 0.008);
    const awU0 = tu0 + 0.008, awU1 = tu1 - 0.008;
    const awV0 = cv0 + 0.028, awV1 = cv1 - 0.012;
    const stripes = 5;
    const stW = (awU1 - awU0) / stripes;
    for (let i = 0; i < stripes; i++) {
      const su0 = awU0 + i * stW + 0.001;
      const su1 = awU0 + (i + 1) * stW - 0.001;
      const stCol = i % 2 === 0 ? red : white;
      f.rbox(s, su0, awV0, su1, awV1, 0.106, 0.013, stCol);
      f.rbox(s, su0, awV1, su1, awV1 + 0.006, 0.098, 0.011, stCol);
    }
    detail(f, () => {
      // Venetian limestone columns supporting the striped awning
      for (const pu of [awU0 + 0.012, awU1 - 0.012]) {
        for (const pv of [awV0 + 0.014, awV1 - 0.012]) {
          f.cyl(s, pu, 0.022, pv, 0.008, 0.084, white, 6);
        }
      }
      // Warm soffit lantern under striped awning & flanking water-gate sconces (`e = 2.75` ONLY when `on`)
      if (on) {
        f.box(f.b.e, terMidU, 0.094, terMidV, 0.018, 0.012, 0.018, WARM_LAMP, { e: 2.75 });
      } else {
        f.box(f.b.m, terMidU, 0.094, terMidV, 0.016, 0.010, 0.016, P.steelDark);
      }
      for (const side of [-1, 1]) {
        const lu = clubMidU + side * (gateW * 0.5 + 0.032);
        if (on) {
          f.box(f.b.e, lu, 0.014 + gateH * 0.65, cv1 + 0.018, 0.011, 0.014, 0.010, WARM_LAMP, { e: 2.75 });
        } else {
          f.box(f.b.m, lu, 0.014 + gateH * 0.65, cv1 + 0.018, 0.011, 0.014, 0.010, P.steelDark);
        }
      }
      for (const pu of [tu0 + 0.04, terMidU, tu1 - 0.04]) {
        f.cyl(s, pu, 0.022, cv1 + 0.036, 0.009, 0.042, red, 6);
        f.cyl(s, pu, 0.064, cv1 + 0.036, 0.009, 0.024, white, 6);
        f.cyl(s, pu, 0.088, cv1 + 0.036, 0.009, 0.022, red, 6);
        f.cyl(f.b.m, pu, 0.11, cv1 + 0.036, 0.011, 0.008, P.gold, 6);
      }
      bistroTableSet(lot, f, terMidU, terMidV, 0.022, white, terra);
      coastalPlanterUrn(lot, f, cu1 - 0.024, cv1 + 0.018, 0.014, TRAVERTINE, false, CORAL);
    });
    if (!boarded) {
      lampPost(f, tu1 - 0.02, cv1 + 0.056, 0.014, 0.105, on);
      flagPole(f, cu0 + 0.04, cv1 + 0.048, 0.014, 0.16, civCol);
    }
    return true;
  }

  if (styleIdx === 5) {
    // Art Deco Lido Yacht Club: white stucco, seafoam-teal speed-stripes, streamline chrome speed-rails, nautical mast & deck umbrella
    const white = wc(WHITE_TRIM), teal = wc(TURQUOISE), glCol = dayGlassTint(GLASS_SEA, COOL_LIT, on, 0.14);
    const clubH = FLOOR_H * 1.42;
    f.rbox(s, cu0, cv0, cu1, cv1, 0.014, clubH, white);
    f.rbox(f.b.g, cu0 + 0.024, cv1 - 0.002, cu1 - 0.024, cv1 + 0.004, 0.014 + 0.022, clubH - 0.044, glCol, { e: on ? 0.19 : 0 });
    const rY = 0.014 + clubH;
    // Streamline cantilevered teal cornice band + recessed white upper observation bridge + chrome mast
    f.rbox(s, cu0 - 0.018, cv0 - 0.014, cu1 + 0.018, cv1 + 0.024, rY, 0.018, teal, { top: white });
    f.rbox(s, cu0 + 0.04, cv0 + 0.03, cu1 - 0.04, cv1 - 0.03, rY + 0.018, 0.068, white);
    f.rbox(s, cu0 + 0.034, cv0 + 0.024, cu1 - 0.034, cv1 - 0.024, rY + 0.086, 0.012, teal);
    // Tall streamline brushed-chrome nautical mast with yardarm & steady cyan beacon
    f.cyl(f.b.m, clubMidU, rY + 0.098, clubMidV, 0.007, 0.094, P.steel, 6, 0.002);
    f.box(f.b.m, clubMidU, rY + 0.156, clubMidV, 0.086, 0.005, 0.005, P.steel);
    if (on) {
      f.box(f.b.e, clubMidU, rY + 0.192, clubMidV, 0.015, 0.015, 0.015, rgb('#9cf0ff'), { e: 2.82 });
    } else {
      f.cyl(f.b.m, clubMidU, rY + 0.192, clubMidV, 0.008, 0.010, P.steelDark, 6);
    }
    pad(f, tu0, cv0, tu1, cv1, white, 0.014, 0.008);
    detail(f, () => {
      // Streamline horizontal chrome speed-rails wrapping the upper observation sun-deck perimeter
      const railU0 = cu0 - 0.008, railU1 = cu1 + 0.008, railV0 = cv0 - 0.004, railV1 = cv1 + 0.014;
      for (const ry of [rY + 0.032, rY + 0.044]) {
        f.rbox(f.b.m, railU0, railV1 - 0.003, railU1, railV1 + 0.003, ry, 0.0045, P.steel);
        f.rbox(f.b.m, railU0 - 0.003, railV0, railU0 + 0.003, railV1 - 0.004, ry, 0.0045, P.steel);
        f.rbox(f.b.m, railU1 - 0.003, railV0, railU1 + 0.003, railV1 - 0.004, ry, 0.0045, P.steel);
      }
      for (const su of [railU0, clubMidU, railU1]) {
        f.box(f.b.m, su, rY + 0.018, railV1, 0.005, 0.030, 0.005, P.steelDark);
      }
      for (const sv of [railV0, clubMidV]) {
        f.box(f.b.m, railU0, rY + 0.018, sv, 0.005, 0.030, 0.005, P.steelDark);
        f.box(f.b.m, railU1, rY + 0.018, sv, 0.005, 0.030, 0.005, P.steelDark);
      }
      // Front-facing chrome-bezel nautical portholes on upper bridge + streamline chrome speed stripes
      for (const pu of [clubMidU - 0.044, clubMidU + 0.044]) {
        f.box(f.b.m, pu, rY + 0.036, cv1 - 0.027, 0.028, 0.026, 0.006, P.steel);
        f.box(f.b.g, pu, rY + 0.040, cv1 - 0.023, 0.018, 0.018, 0.004, glCol, { e: on ? 0.19 : 0 });
      }
      for (const sy of [rY + 0.068, rY + 0.078]) {
        f.box(f.b.m, clubMidU, sy, cv1 - 0.027, (cu1 - cu0) * 0.68, 0.004, 0.005, P.steel);
      }
      sunLoungerSpot(lot, f, terMidU - 0.04, terMidV + 0.055, TURQUOISE, WHITE_TRIM);
      sunLoungerSpot(lot, f, terMidU + 0.04, terMidV + 0.055, CORAL, WHITE_TRIM);
    });
    if (!boarded) {
      // Vibrant Art Deco lido deck parasol umbrella shading the white sun-terrace
      parasol(f, terMidU, cv0 + (cv1 - cv0) * 0.34, 0.022, wc(CORAL));
      if (on) {
        f.box(f.b.e, clubMidU, rY + 0.004, cv1 + 0.026, (cu1 - cu0) * 0.72, 0.008, 0.006, rgb('#9cf0ff'), { e: 2.8 });
      }
      flagPole(f, tu1 - 0.025, cv1 + 0.05, 0.014, 0.18, civCol);
      lampPost(f, tu0 + 0.03, cv1 - 0.02, 0.022, 0.10, on);
    }
    return true;
  }

  // Style 3: Contemporary Glass Yacht Pavilion: cantilevered white roof, reflective glazing, steel mullions & deck loungers
  const white = wc(P.white);
  const teak = wc(CIV.teak);
  const glCol = dayGlassTint(GLASS_SEA, COOL_LIT, on, 0.14);
  const glH = FLOOR_H * 1.05;
  const roofY = 0.042 + glH;
  f.rbox(s, cu0, cv0, cu1, cv1, 0.014, 0.028, teak);
  f.rbox(f.b.g, cu0 + 0.012, cv0 + 0.012, cu1 - 0.012, cv1 - 0.012, 0.042, glH, glCol, { e: on ? 0.18 : 0 });
  // Sleek cantilevered white roof slab
  f.rbox(s, cu0 - 0.016, cv0 - 0.014, cu1 + 0.024, cv1 + 0.022, roofY, 0.02, white);
  nauticalWindVane(f, cu0 + 0.07, roofY + 0.02, clubMidV, 0.058);
  // Teak waterfront lounge terrace + sculptural white sail-shade canopy + sleek mullions & loungers
  pad(f, tu0, cv0 + 0.03, tu1, cv1, teak, 0.014, 0.006);
  detail(f, () => {
    // Sleek vertical steel mullions proud of the glass facade (zero coplanar overlap with f.b.g!)
    const mCount = Math.max(3, Math.round((cu1 - cu0) / 0.12));
    for (let i = 0; i <= mCount; i++) {
      const mu = cu0 + 0.018 + ((cu1 - cu0 - 0.036) * i) / mCount;
      f.box(f.b.m, mu, 0.044, cv1 - 0.007, 0.006, glH - 0.004, 0.006, P.steelDark);
      f.box(f.b.m, mu, 0.044, cv0 + 0.007, 0.006, glH - 0.004, 0.006, P.steelDark);
    }
    f.box(f.b.m, clubMidU, 0.042 + glH * 0.52, cv1 - 0.006, cu1 - cu0 - 0.02, 0.006, 0.006, P.steel);
    // Triangular tension sail-shade canopy
    const su0 = tu0 + 0.02, su1 = tu1 - 0.02, sv0 = cv0 + 0.05, sv1 = cv1 - 0.02;
    f.cyl(f.b.m, su0, 0.02, sv0, 0.006, 0.105, P.steel, 5);
    f.cyl(f.b.m, su1, 0.02, sv0, 0.006, 0.095, P.steel, 5);
    f.cyl(f.b.m, (su0 + su1) * 0.5, 0.02, sv1, 0.006, 0.112, P.steel, 5);
    f.tri(s, [su0, 0.122, sv0], [(su0 + su1) * 0.5, 0.128, sv1], [su1, 0.112, sv0], white);
    // Modern teak deck loungers with crisp white cushions under the sail shade
    for (const lu of [tu0 + (tu1 - tu0) * 0.34, tu0 + (tu1 - tu0) * 0.68]) {
      f.box(s, lu, 0.02, terMidV, 0.036, 0.01, 0.076, wc(P.wood));
      f.box(s, lu, 0.03, terMidV + 0.004, 0.03, 0.006, 0.056, white);
      f.box(s, lu, 0.036, terMidV - 0.022, 0.028, 0.012, 0.014, wc(TURQUOISE));
    }
    // Contemporary illuminated terrace bollards (`e = 2.75` ONLY when `on`)
    for (const bu of [tu0 + 0.03, tu1 - 0.03]) {
      f.cyl(f.b.m, bu, 0.02, cv1 - 0.016, 0.007, 0.028, P.steelDark, 6);
      if (on) {
        f.cyl(f.b.e, bu, 0.048, cv1 - 0.016, 0.007, 0.012, WARM_LAMP, 6, 0.007, undefined, 2.75);
      } else {
        f.cyl(f.b.m, bu, 0.048, cv1 - 0.016, 0.007, 0.01, P.steel, 6);
      }
    }
  });
  if (!boarded) {
    marinaSailAndRope(lot, f, cu0 + 0.1, cv1 + 0.052, 0.014);
    flagPole(f, tu1 - 0.02, cv1 + 0.06, 0.014, 0.17, civCol);
    if (on) {
      f.box(f.b.e, clubMidU, roofY - 0.008, cv1 + 0.012, (cu1 - cu0) * 0.6, 0.008, 0.008, WARM_LAMP, { e: 2.75 });
    }
  }
  return true;
}

// ============================================================================
// 2. FERRY TERMINAL ARCHITECTURAL STYLES (4 distinct passenger terminal looks)
// ============================================================================

export const FERRY_STYLES: readonly StyleDescriptor[] = [
  { id: 'ferry_classic_customs', label: 'Maritime Customs Terminal', style: 'Classic Harbor' },
  { id: 'ferry_modern_catamaran', label: 'Glass-Canopy Catamaran Hub', style: 'Contemporary Marine' },
  { id: 'ferry_victorian_slip', label: 'Victorian Brick Ferry Slip', style: 'Heritage Waterfront' },
  { id: 'ferry_nordic_timber', label: 'Nordic Timber & Glass Ferry Pavilion', style: 'Scandinavian Marine' },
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
  const { lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const on = activeLit > 0;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.06, v1 = 0.06;
  const spanU = u1 - u0;
  const midV = (v0 + v1) * 0.5;

  if (styleIdx === 3) {
    // Nordic Timber & Glass Ferry Pavilion: sawtooth glulam cedar roof peaks, weathered copper cladding, timber gangway canopy & harbor seating
    const cedar = wc(CEDAR), copper = wc(P.copper), white = wc(WHITE_TRIM), glCol = dayGlassTint(GLASS_SEA, WARM_LIT, on, 0.14);
    const hallH = FLOOR_H * 1.65;
    f.rbox(s, u0, v0, u1, v1, 0.014, 0.026, wc(P.limestone[2]));
    f.rbox(f.b.g, u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012, 0.04, hallH - 0.026, glCol, { e: on ? 0.21 : 0 });
    const roofY = 0.014 + hallH;
    const bays = Math.max(3, Math.min(5, Math.round(spanU / 0.22)));
    const bW = spanU / bays;
    for (let i = 0; i < bays; i++) {
      const bu0 = u0 + i * bW;
      const bu1 = bu0 + bW - 0.005;
      const bMidU = (bu0 + bu1) * 0.5;
      pitchedRoof(f, bu0, v0 - 0.012, bu1, v1 + 0.018, roofY, 0.068, i % 2 === 0 ? copper : shade(copper, 0.92), { kind: 'gable', ridgeU: false, overhang: 0 });
      f.rbox(s, bMidU - 0.005, v0 - 0.013, bMidU + 0.005, v1 + 0.019, roofY + 0.068, 0.007, white);
      detail(f, () => {
        f.box(s, bu0 + 0.006, 0.042, v1 - 0.002, 0.01, hallH - 0.032, 0.01, cedar);
        f.box(s, bu0 + 0.006, 0.042, v0 + 0.002, 0.01, hallH - 0.032, 0.01, cedar);
      });
    }
    nauticalWindVane(f, 0, roofY + 0.075, midV, 0.056);
    // Sheltered seaward glulam timber gangway canopy + glazed skylight strip projecting cleanly toward boarding pier
    const ganW = Math.min(0.24, spanU * 0.36);
    const canH = roofY - 0.034;
    for (const side of [-1, 1]) {
      f.box(s, side * (ganW * 0.5 - 0.012), 0.014, v1 + 0.078, 0.014, canH - 0.014, 0.014, cedar);
    }
    f.rbox(s, -ganW * 0.5 - 0.014, v1 + 0.004, ganW * 0.5 + 0.014, v1 + 0.094, canH, 0.014, cedar, { top: copper });
    f.rbox(f.b.g, -ganW * 0.36, v1 + 0.022, ganW * 0.36, v1 + 0.076, canH + 0.014, 0.010, glCol, { e: on ? 0.21 : 0 });
    // Timber departure board & warm harbor fascia strip (strictly proud of glass & cleanly above gangway canopy)
    f.rbox(s, u0 - 0.008, v1 + 0.004, u1 + 0.008, v1 + 0.024, roofY - 0.016, 0.014, cedar);
    if (on) {
      f.box(f.b.e, 0, roofY - 0.014, v1 + 0.028, spanU * 0.45, 0.012, 0.006, WARM_LAMP, { e: 2.8 });
    }
    clockFace(f, 0, v1 + 0.028, 0, 1, roofY + 0.026, 0.022, on);
    detail(f, () => {
      // Warm Nordic gangway post lanterns (`e = 2.75` ONLY when `on`)
      for (const side of [-1, 1]) {
        const lu = side * (ganW * 0.5 - 0.012);
        if (on) {
          f.box(f.b.e, lu, canH - 0.022, v1 + 0.090, 0.012, 0.016, 0.010, WARM_LAMP, { e: 2.75 });
        } else {
          f.box(f.b.m, lu, canH - 0.022, v1 + 0.090, 0.012, 0.016, 0.010, P.steelDark);
        }
      }
      // Sheltered cedar harbor waiting benches & evergreen quay planters flanking the gangway entry
      if (!boarded) {
        const seatU = Math.min(hu - 0.14, ganW * 0.5 + 0.095);
        bench(f, -seatU, v1 + 0.044, true, 0.014);
        bench(f, seatU, v1 + 0.044, true, 0.014);
        coastalPlanterUrn(lot, f, -hu + 0.095, v1 + 0.044, 0.014, CEDAR, true);
        coastalPlanterUrn(lot, f, hu - 0.095, v1 + 0.044, 0.014, CEDAR, true);
      }
    });
    return true;
  }

  if (styleIdx === 1) {
    // Modern Glass-Canopy Catamaran Hub: reflective hall, structural roof ribs, skylight ridge, V-columns & arrival board
    const white = wc(P.white);
    const turq = wc(TURQUOISE);
    const glCol = dayGlassTint(GLASS_SEA, COOL_LIT, on, 0.14);
    const glH = FLOOR_H * 1.15;
    const roofY = 0.038 + glH;
    f.rbox(s, u0, v0, u1, v1, 0.014, 0.024, wc(P.concrete[1]));
    f.rbox(f.b.g, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, 0.038, glH, glCol, { e: on ? 0.18 : 0 });
    f.rbox(s, u0 - 0.02, v0 - 0.015, u1 + 0.02, v1 + 0.045, roofY, 0.02, white, { top: turq });
    // Central raised skylight ridge + articulated structural roof ribs cleanly stacked above roof top (roofY + 0.02)
    f.rbox(s, u0 + 0.04, midV - 0.042, u1 - 0.04, midV + 0.042, roofY + 0.02, 0.01, white);
    f.rbox(f.b.g, u0 + 0.055, midV - 0.032, u1 - 0.055, midV + 0.032, roofY + 0.03, 0.016, glCol, { e: on ? 0.2 : 0 });
    const ribN = Math.max(4, Math.round(spanU / 0.14) + 1);
    detail(f, () => {
      for (let i = 0; i < ribN; i++) {
        const ru = u0 - 0.008 + ((spanU + 0.016) * i) / (ribN - 1);
        f.box(f.b.m, ru, roofY + 0.022, v1 + 0.015, 0.01, 0.012, 0.056, P.steel);
        f.box(f.b.m, ru, roofY + 0.022, v0 + 0.015, 0.01, 0.012, 0.056, P.steel);
      }
      // Curtain-wall vertical mullions proud of the front/back glass walls
      for (let i = 0; i < ribN; i++) {
        const mu = u0 + 0.02 + ((spanU - 0.04) * i) / (ribN - 1);
        f.box(f.b.m, mu, 0.04, v1 - 0.004, 0.006, glH - 0.004, 0.006, P.steelDark);
        f.box(f.b.m, mu, 0.04, v0 + 0.004, 0.006, glH - 0.004, 0.006, P.steelDark);
      }
      // Sleek steel V-columns supporting the cantilevered seaward canopy overhang
      const colSpan = Math.min(spanU * 0.38, 0.28);
      for (const cu of [-colSpan, colSpan]) {
        const cv = v1 + 0.026;
        f.cyl(f.b.m, cu, 0.014, cv, 0.012, 0.018, P.steelDark, 6);
        // Paired flaring steel V-arms stepping cleanly outward toward the canopy capital beam
        const lowerH = (roofY - 0.044) * 0.52;
        const upperH = roofY - 0.012 - (0.032 + lowerH);
        for (const dir of [-1, 1]) {
          f.box(f.b.m, cu + dir * 0.01, 0.032, cv, 0.009, lowerH, 0.009, P.steel);
          f.box(f.b.m, cu + dir * 0.02, 0.032 + lowerH, cv, 0.009, upperH, 0.009, P.steel);
        }
        // Capital beam uniting the V-column head cleanly under the cantilevered canopy
        f.box(f.b.m, cu, roofY - 0.012, cv, 0.056, 0.012, 0.014, P.steelDark);
      }
    });
    // Seaward marine arrival/departure LED board (dark housing always; cyan glow `e = 2.80` ONLY when `on`)
    const boardW = Math.min(spanU * 0.56, 0.42);
    f.box(f.b.m, 0, roofY - 0.012, v1 + 0.047, boardW + 0.018, 0.024, 0.007, P.steelDark);
    if (on) {
      f.box(f.b.e, 0, roofY - 0.008, v1 + 0.052, boardW, 0.015, 0.005, rgb('#7ee2ff'), { e: 2.8 });
    } else {
      f.box(s, 0, roofY - 0.008, v1 + 0.052, boardW, 0.015, 0.005, rgb('#2a3642'));
    }
    clockFace(f, 0, v1 - 0.001, 0, 1, 0.038 + FLOOR_H * 0.9, 0.022, on);
    return true;
  }

  // Style 2: Victorian Brick & Copper Ferry Slip: rust brick hall, arched stone entrance, copper cupola & brass finial
  const brick = wc(P.bricks[0]);
  const stone = wc(P.limestone[1]);
  const copper = wc(P.copper);
  const top = windowedBlock(f, u0, v0, u1, v1, 0.014, 1, {
    wall: brick,
    trim: stone,
    roof: copper,
    shop: true,
    awning: null,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
  }, seed);
  pitchedRoof(f, u0, v0, u1, v1, top, 0.095, copper, { kind: 'hip', overhang: 0.016, trim: stone });
  // Arched dressed-stone entrance surround proud of the seaward brick facade (zero coplanar overlap!)
  const archW = Math.min(0.16, spanU * 0.28);
  const archH = Math.min(0.135, (top - 0.014) * 0.68);
  f.box(s, -archW * 0.5 - 0.012, 0.014, v1 + 0.014, 0.024, archH, 0.024, stone);
  f.box(s, archW * 0.5 + 0.012, 0.014, v1 + 0.014, 0.024, archH, 0.024, stone);
  f.box(s, 0, 0.014 + archH, v1 + 0.016, archW + 0.058, 0.022, 0.028, stone);
  // Stepped arch voussoir crown & proud central stone keystone
  f.box(s, 0, 0.014 + archH + 0.022, v1 + 0.015, archW * 0.82, 0.014, 0.024, shade(stone, 0.95));
  f.box(s, 0, 0.014 + archH + 0.004, v1 + 0.032, 0.024, 0.034, 0.008, wc(P.limestone[2]));
  // Recessed dark timber double ferry doors + illuminated fanlight transom
  f.box(s, 0, 0.014, v1 + 0.01, archW - 0.004, archH * 0.72, 0.008, wc(P.door));
  const fanCol = dayGlassTint(GLASS_SEA, WARM_LIT, on, 0.16);
  f.box(f.b.g, 0, 0.014 + archH * 0.74, v1 + 0.011, archW * 0.78, archH * 0.22, 0.007, fanCol, { e: on ? 0.42 : 0 });
  // Octagonal stone & copper clock cupola + gleaming brass finial
  f.cyl(s, 0, top + 0.072, midV, 0.052, 0.055, stone, 8);
  f.cyl(s, 0, top + 0.127, midV, 0.058, 0.045, copper, 8, 0.005);
  nauticalWindVane(f, 0, top + 0.172, midV, 0.068);
  detail(f, () => {
    // Copper ridge cresting bar along the hip apex
    f.box(f.b.m, 0, top + 0.095, midV, spanU * 0.48, 0.01, 0.008, P.gold);
    // Warm Victorian wrought-iron porch lanterns flanking the arched stone entrance (`e = 2.75` ONLY when `on`)
    for (const side of [-1, 1]) {
      const lu = side * (archW * 0.5 + 0.036);
      f.box(f.b.m, lu, 0.014 + archH * 0.74, v1 + 0.024, 0.008, 0.008, 0.02, P.steelDark);
      if (on) {
        f.box(f.b.e, lu, 0.014 + archH * 0.58, v1 + 0.03, 0.015, 0.02, 0.015, WARM_LAMP, { e: 2.75 });
      } else {
        f.box(f.b.m, lu, 0.014 + archH * 0.58, v1 + 0.03, 0.015, 0.02, 0.015, P.steelDark);
      }
      f.cyl(f.b.m, lu, 0.014 + archH * 0.58 + 0.02, v1 + 0.03, 0.012, 0.009, P.steelDark, 6, 0.002);
    }
  });
  clockFace(f, 0, v1 + 0.003, 0, 1, top - 0.016, 0.025, on);
  return true;
}

// ============================================================================
// 3. BEACH BOARDWALK ARCHITECTURAL STYLES (6 distinct coastal boardwalk styles)
// ============================================================================

export const BOARDWALK_STYLES: readonly StyleDescriptor[] = [
  { id: 'boardwalk_classic_surf', label: 'Cedar Surf & Pier Boardwalk', style: 'Coastal Surf' },
  { id: 'boardwalk_victorian_promenade', label: 'Victorian Seaside Promenade', style: 'Victorian Resort' },
  { id: 'boardwalk_mediterranean_esplanade', label: 'Mediterranean Coastal Esplanade', style: 'Riviera Promenade' },
  { id: 'boardwalk_tropical_tiki', label: 'Tropical Tiki & Palms Boardwalk', style: 'Island Resort' },
  { id: 'boardwalk_pacific_cedar', label: 'Pacific Northwest Cedar Pier', style: 'Coastal Timber' },
  { id: 'boardwalk_art_deco_lido', label: 'Art Deco Oceanfront Lido', style: 'Streamline Moderne' },
];

export function boardwalkStyleIndex(tx: number, ty: number): number {
  return stratifiedIndex(tx, ty, BOARDWALK_STYLES.length, 585);
}

export function describeBoardwalkStyle(tx: number, ty: number): StyleDescriptor {
  return BOARDWALK_STYLES[boardwalkStyleIndex(tx, ty)];
}

/** Shared shore-extending timber or dressed-stone pier for boardwalk variants when adjacent to water. */
function boardwalkPier(
  f: Frame,
  hv: number,
  wSide: number,
  deckCol: RGB,
  topCol: RGB,
  postCol: RGB,
  railCol: RGB,
  boarded: boolean,
  on: boolean,
  stoneJetty = false
): void {
  if (wSide === -1) return;
  const pierLen = 0.44;
  const pierW = stoneJetty ? 0.22 : 0.2;
  const pV = hv + pierLen * 0.5;
  const botY = Math.min(-0.2, WATER_Y - f.y0 - 0.14);
  f.box(f.b.s, 0, 0.022, pV, pierW, 0.022, pierLen, deckCol, { top: topCol });
  if (stoneJetty) {
    // Dressed stone seawall jetty foundation & stone parapet coping bollards
    f.box(f.b.s, 0, botY, pV, pierW - 0.018, 0.022 - botY, pierLen - 0.018, postCol);
  } else {
    for (const sA of [-1, 1]) {
      for (const frac of [0.24, 0.54, 0.84]) {
        f.box(f.b.s, sA * (pierW * 0.42), botY, hv + pierLen * frac, 0.024, 0.022 - botY, 0.024, postCol);
      }
    }
  }
  detail(f, () => {
    const railU = pierW * 0.44;
    if (stoneJetty) {
      // Low dressed stone balustrade curbs & stone mooring bollards along the jetty edges
      for (const sA of [-1, 1]) {
        f.box(f.b.s, sA * railU, 0.044, pV - 0.02, 0.022, 0.024, pierLen - 0.08, railCol);
        for (const frac of [0.22, 0.56, 0.9]) {
          f.cyl(f.b.s, sA * railU, 0.044, hv + pierLen * frac, 0.014, 0.036, deckCol, 6, 0.011);
        }
      }
    } else {
      // Articulated timber pier railings & corner mooring bollards
      for (const sA of [-1, 1]) {
        for (const frac of [0.16, 0.46, 0.76]) {
          f.box(f.b.s, sA * railU, 0.044, hv + pierLen * frac, 0.011, 0.042, 0.011, railCol);
        }
        f.box(f.b.s, sA * railU, 0.08, hv + pierLen * 0.46, 0.012, 0.008, pierLen * 0.64, railCol);
        f.cyl(f.b.m, sA * (pierW * 0.36), 0.044, hv + pierLen - 0.035, 0.01, 0.022, P.steelDark, 6);
      }
    }
  });
  if (!boarded) lampPost(f, 0, hv + pierLen - 0.05, 0.044, 0.11, on);
}

/**
 * Draws beach boardwalk architectural styles 1..3 (shore-aligned frame `f` already faces water on `+v`).
 * Style 0 stays on the classic cedar surf boardwalk in `parkStyles.ts`.
 */
/** Striped beach towels laid out on the sand near the surf edge (near-LOD paint quads). */
export function beachTowels(lot: Lot, f: Frame, hu: number, hv: number): void {
  if (lot.abandoned || lot.damaged || lot.scorched) return;
  const cols = [rgb('#e5533d'), rgb('#2f86c9'), rgb('#f2b82e'), rgb('#3aa86a')];
  const n = hu >= 0.7 ? 6 : 4;
  const off = Math.floor(lot.r(988) * cols.length);
  for (let i = 0; i < n; i++) {
    const u = -hu + 0.12 + ((hu * 2 - 0.24) * (i + 0.5)) / n;
    const v = hv - 0.085 - (i % 2) * 0.05;
    yardPaint(f, u - 0.028, v - 0.042, u + 0.028, v + 0.042, 0.003, weatherCol(lot, cols[(i + off) % cols.length]));
    yardPaint(f, u - 0.028, v - 0.008, u + 0.028, v + 0.01, 0.0055, weatherCol(lot, rgb('#fbf4e2')));
  }
}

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
  const bigLot = hu >= 0.7 && hv >= 0.7;
  const pScale = bigLot ? 1.85 : 1.05;
  const palmIn = bigLot ? 0.24 : 0.15;
  const stairW = Math.min(0.32, bwSpanU * 0.44);
  beachTowels(lot, f, hu, hv);
  /** Roped bollards along the seaward edge of the deck (open at the steps), coiled lines, and a dinghy hauled up. */
  const shoreGear = (post: RGB, boatU: number): void => {
    const rv = bwV1 - 0.008;
    ropeRail(f, bwU0 + 0.02, rv, -stairW * 0.5 - 0.02, rv, 0.042, post);
    ropeRail(f, stairW * 0.5 + 0.02, rv, bwU1 - 0.02, rv, 0.042, post);
    ropeCoil(f, bwU1 - 0.07, bwCenterV, 0.042);
    if (!boarded) detail(f, () => smallBoat(f, boatU, hv - 0.085, 0.014, 0.15, 0.06, 1, 'runabout'));
  };

  if (styleIdx === 1) {
    // Victorian Seaside Promenade: white painted timber promenade, scalloped bandstand, pastel striped cabanas & coastal palms
    const deck = wc(rgb('#c8a478'));
    const white = wc(WHITE_TRIM);
    const post = wc(P.limestone[2]);
    // Support pilings under promenade
    const pilCols = Math.max(2, Math.round(bwSpanU / 0.36) + 1);
    for (let i = 0; i < pilCols; i++) {
      const pu = bwU0 + 0.04 + ((bwSpanU - 0.08) * i) / Math.max(1, pilCols - 1);
      f.box(s, pu, 0.002, bwV0 + 0.03, 0.022, 0.018, 0.022, post);
      f.box(s, pu, 0.002, bwV1 - 0.03, 0.022, 0.018, 0.022, post);
    }
    f.box(s, 0, 0.02, bwCenterV, bwSpanU, 0.022, bwDepth, white, { top: deck });
    f.box(s, 0, 0.005, bwV1 + 0.035, stairW, 0.015, 0.065, post);
    // White Victorian railing along landward edge & decorative seaside promenade sign
    detail(f, () => {
      const posts = Math.max(3, Math.round(bwSpanU / 0.24) + 1);
      for (let i = 0; i < posts; i++) {
        const pu = bwU0 + 0.03 + ((bwSpanU - 0.06) * i) / Math.max(1, posts - 1);
        f.box(s, pu, 0.042, bwV0 + 0.016, 0.014, 0.048, 0.014, white);
      }
      f.box(s, 0, 0.084, bwV0 + 0.016, bwSpanU - 0.05, 0.01, 0.016, white);
      // Seaside promenade welcome sign beside the right side of stairs
      const signU = stairW * 0.5 + 0.062;
      if (signU < hu - 0.08) {
        seasideSign(lot, f, signU, bwV1 + 0.032, 0.005, WHITE_TRIM, PASTEL_BLUE, PASTEL_PINK);
      }
    });
    // Octagonal Victorian seaside bandstand pavilion with scalloped awning trim & pastel flag pennant
    const pavU = -hu + Math.min(0.24, hu * 0.44);
    f.cyl(s, pavU, 0.042, bwCenterV, 0.095, 0.018, white, 8);
    detail(f, () => {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        f.box(s, pavU + Math.cos(a) * 0.075, 0.06, bwCenterV + Math.sin(a) * 0.075, 0.01, 0.072, 0.01, white);
      }
      // Crisp scalloped awning valence tabs encircling the bandstand eave
      for (let i = 0; i < 8; i++) {
        const a = ((i + 0.5) / 8) * Math.PI * 2;
        const scCol = i % 2 === 0 ? wc(PASTEL_PINK) : white;
        f.box(s, pavU + Math.cos(a) * 0.094, 0.12, bwCenterV + Math.sin(a) * 0.094, 0.022, 0.012, 0.012, scCol);
      }
    });
    f.cyl(s, pavU, 0.132, bwCenterV, 0.11, 0.058, wc(P.copper), 8, 0.006);
    if (!boarded) {
      // Pastel flag pennant atop the octagonal bandstand spire
      flagPole(f, pavU, bwCenterV, 0.19, 0.085, wc(PASTEL_PINK));
    }
    if (on) f.box(f.b.e, pavU, 0.11, bwCenterV, 0.022, 0.02, 0.022, WARM_LAMP, { e: 2.8 });

    // Row of detailed striped Victorian bathing cabanas with mini boardwalk steps, towels & loungers
    const cabCols = [PASTEL_PINK, PASTEL_MINT, PASTEL_BLUE, PASTEL_SUN];
    const cabN = Math.max(2, Math.min(5, Math.round(hu * 2.3)));
    const cabV = bwV1 + Math.min(0.24, (hv - bwV1) * 0.42);
    for (let i = 0; i < cabN; i++) {
      const cu = -hu + 0.18 + ((hu * 2 - 0.38) * i) / Math.max(1, cabN - 1);
      const col = wc(cabCols[(i + lot.tx + lot.ty) % cabCols.length]);
      const altCol = wc(cabCols[(i + 2 + lot.tx + lot.ty) % cabCols.length]);
      f.box(s, cu, 0.006, cabV, 0.082, 0.072, 0.072, white);
      // Striped door + flanking pastel trim stripes & boardwalk entry step
      f.box(s, cu, 0.006, cabV + 0.039, 0.04, 0.056, 0.006, col);
      f.box(s, cu, 0.004, cabV + 0.052, 0.056, 0.008, 0.022, deck);
      f.gable(s, cu, 0.078, cabV, 0.094, 0.084, 0.032, col, true, 0.006);
      detail(f, () => {
        f.box(s, cu, 0.096, cabV, 0.028, 0.015, 0.086, white);
      });
      // Sun lounger & beach towel placed cleanly seaward of alternating cabanas
      if (cabV + 0.135 < hv - 0.06) {
        sunLoungerSpot(lot, f, cu + 0.015, cabV + 0.115, altCol, WHITE_TRIM);
      }
    }
    // Victorian lifeguard chair overlooking the right surf corner
    const lgU = hu - Math.min(0.14, hu * 0.28);
    const lgV = hv - Math.min(0.16, (hv - bwV1) * 0.26);
    lifeguardChair(lot, f, lgU, lgV, WHITE_TRIM, CORAL);

    // Coastal palms & cypress planters cleanly inside lot bounds + sea-oats along the stair edge
    coastalPalm(lot, f, -hu + palmIn, hv - palmIn, pScale * 0.92, (lot.tx * 7 + lot.ty * 3) & 63);
    if (bigLot) {
      coastalPalm(lot, f, hu - palmIn, bwV1 + 0.16, pScale * 0.88, (lot.tx * 11 + lot.ty * 5 + 1) & 63);
    }
    detail(f, () => {
      for (const side of [-1, 1]) {
        const pu = side * Math.min(hu - 0.09, stairW * 0.5 + 0.035);
        coastalPlanterUrn(lot, f, pu, bwV1 - 0.022, 0.042, WHITE_TRIM, true);
      }
    });
    const vicSignU = stairW * 0.5 + 0.062;
    for (const side of [-1, 1]) {
      const ou = side * (stairW * 0.5 + 0.085);
      if (Math.abs(ou) < hu - 0.08 && Math.abs(ou - vicSignU) > 0.08) {
        seaOatsTuft(lot, f, ou, bwV1 + 0.048, (lot.tx + lot.ty + (side > 0 ? 1 : 2)) & 31);
      }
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
    planks(f, bwU0, bwV0 + 0.012, bwU1, bwV1 - 0.012, 0.0435, wc(rgb('#9a7a55')), 0.065);
    shoreGear(white, -hu * 0.2);
    boardwalkPier(f, hv, wSide, white, deck, post, white, boarded, on, false);
    return true;
  }

  if (styleIdx === 2) {
    // Mediterranean Coastal Esplanade: travertine stone promenade, terracotta urns, Riviera pergola café & dressed stone jetty
    const trav = wc(TRAVERTINE);
    const terra = wc(TERRACOTTA);
    const cobalt = wc(COBALT);
    f.box(s, 0, 0.016, bwCenterV, bwSpanU, 0.026, bwDepth, trav, { top: wc(rgb('#d3a47a')) });
    f.box(s, 0, 0.004, bwV1 + 0.034, Math.min(0.36, bwSpanU * 0.48), 0.014, 0.062, shade(trav, 0.92));
    // Low Mediterranean stone parapet balustrade along landward edge
    f.box(s, 0, 0.042, bwV0 + 0.022, bwSpanU - 0.04, 0.034, 0.028, shade(trav, 0.94), { top: trav });
    // Ceramic terracotta urns with lush Mediterranean greenery spaced along the stone balustrade
    detail(f, () => {
      const urnN = Math.max(3, Math.min(6, Math.round(bwSpanU * 2.2)));
      for (let i = 0; i < urnN; i++) {
        const uu = bwU0 + 0.06 + ((bwSpanU - 0.12) * i) / Math.max(1, urnN - 1);
        coastalPlanterUrn(lot, f, uu, bwV0 + 0.022, 0.076, TERRACOTTA, i % 2 === 0, i % 2 === 1 ? PASTEL_SUN : undefined);
      }
    });
    // Pergola-shaded Riviera café terrace on left half of esplanade + striped bistro tables underneath
    const pgU0 = bwU0 + 0.06, pgU1 = Math.min(0.06, bwU0 + bwSpanU * 0.48);
    if (pgU1 - pgU0 > 0.14) {
      for (const pu of [pgU0, pgU1]) {
        for (const pv of [bwV0 + 0.045, bwV1 - 0.035]) {
          f.cyl(s, pu, 0.042, pv, 0.012, 0.095, trav, 6);
        }
      }
      f.rbox(s, pgU0 - 0.01, bwV0 + 0.035, pgU1 + 0.01, bwV1 - 0.025, 0.137, 0.014, terra);
      // Striped Riviera café tables under the timber/terracotta pergola
      const pgMidU = (pgU0 + pgU1) * 0.5;
      bistroTableSet(lot, f, pgMidU - 0.055, bwCenterV + 0.008, 0.042, WHITE_TRIM, COBALT);
      if (pgU1 - pgU0 > 0.24) {
        bistroTableSet(lot, f, pgMidU + 0.055, bwCenterV + 0.008, 0.042, WHITE_TRIM, TERRACOTTA);
      }
      if (on) f.box(f.b.e, pgMidU, 0.125, bwCenterV, 0.024, 0.014, 0.024, WARM_LAMP, { e: 2.78 });
    }
    // Cobalt & terracotta parasols + colorful beach loungers across the sunlit beach sand
    const uN = Math.max(2, Math.min(5, Math.round(hu * 2.5)));
    const sandV = bwV1 + (hv - bwV1) * 0.5;
    for (let i = 0; i < uN; i++) {
      const uu = -hu + 0.16 + ((hu * 2 - 0.34) * i) / Math.max(1, uN - 1);
      const col = i % 2 === 0 ? cobalt : terra;
      if (!boarded) parasol(f, uu, sandV, 0.006, col);
      sunLoungerSpot(lot, f, uu + 0.052, sandV + 0.014, i % 2 === 0 ? PASTEL_SUN : TURQUOISE, TRAVERTINE);
    }
    // Coastal palms & sea-oats dune tufts framing the Mediterranean beach corners cleanly inside lot bounds
    coastalPalm(lot, f, -hu + palmIn, hv - palmIn, pScale * 0.94, (lot.tx * 5 + lot.ty * 9) & 63);
    if (bigLot) {
      coastalPalm(lot, f, hu - palmIn, hv - palmIn, pScale * 0.96, (lot.tx * 13 + lot.ty * 3 + 1) & 63);
    }
    const medSignU = hu * 0.34;
    for (const side of [-1, 1]) {
      const ou = side * (Math.min(0.36, bwSpanU * 0.48) * 0.5 + 0.07);
      if (Math.abs(ou) < hu - 0.08 && Math.abs(ou - medSignU) > 0.08) {
        seaOatsTuft(lot, f, ou, bwV1 + 0.048, (lot.tx * 3 + lot.ty + (side > 0 ? 4 : 1)) & 31);
      }
    }
    // Lifeguard chair & seaside beach-club sign
    lifeguardChair(lot, f, hu - Math.min(0.14, hu * 0.28), bwV1 + Math.min(0.15, (hv - bwV1) * 0.26), TRAVERTINE, COBALT);
    seasideSign(lot, f, medSignU, bwV1 + 0.032, 0.004, TRAVERTINE, COBALT, TERRACOTTA);

    if (!boarded) {
      lampPost(f, bwU0 + 0.09, bwV1 - 0.03, 0.042, 0.11, on);
      lampPost(f, bwU1 - 0.09, bwV1 - 0.03, 0.042, 0.11, on);
      bench(f, hu * 0.36, bwCenterV, true, 0.042);
    }
    boardwalkPier(f, hv, wSide, trav, shade(trav, 0.96), shade(trav, 0.78), shade(trav, 0.9), boarded, on, true);
    return true;
  }

  if (styleIdx === 4) {
    // Pacific Northwest Cedar Pier: weathered cedar planks, zinc & cedar tidepool pavilion, coastal pine planters, carved pier archway & kayaks
    const cedar = wc(CEDAR), cedarDark = shade(cedar, 0.82), zinc = wc(ZINC), moss = wc(rgb('#5a7a42'));
    const pineA = wc(CYPRESS_GREEN), pineB = wc(rgb('#3c7844')), pineC = wc(rgb('#49884f'));
    pad(f, bwU0, bwV0, bwU1, bwV1, cedar, 0.022, 0.02);
    f.rbox(s, bwU0, bwV1, bwU1, bwV1 + 0.014, 0.022, 0.02, cedarDark);
    f.box(s, 0, 0.005, bwV1 + 0.038, Math.min(0.28, bwSpanU * 0.36), 0.017, 0.052, cedarDark);
    const pavW = Math.min(0.42, bwSpanU * 0.48);
    const pavH = FLOOR_H * 1.15;
    const pavU0 = -pavW * 0.5, pavU1 = pavW * 0.5;
    f.rbox(s, pavU0, bwV0 + 0.018, pavU1, bwV1 - 0.018, 0.042, pavH, cedarDark);
    const glCol = dayGlassTint(GLASS_SEA, WARM_LIT, on, 0.15);
    f.rbox(f.b.g, pavU0 + 0.02, bwV1 - 0.022, pavU1 - 0.02, bwV1 - 0.014, 0.056, pavH * 0.62, glCol, { e: on ? 0.34 : 0 });
    pitchedRoof(f, pavU0 - 0.022, bwV0 + 0.006, pavU1 + 0.022, bwV1 - 0.006, 0.042 + pavH, 0.072, zinc, { kind: 'gable', ridgeU: true, overhang: 0.01 });
    f.box(s, 0, 0.042 + pavH + 0.072, bwCenterV, pavW + 0.044, 0.008, 0.012, wc(WHITE_TRIM));
    // Sculpted coastal pine/cedar planters flanking the boardwalk steps (unmistakable PNW conifer silhouette)
    const planU = Math.min(hu - 0.14, Math.max(0.25, pavW * 0.5 + 0.12));
    const planV = bwV1 + 0.095;
    for (const su of [-planU, planU]) {
      f.box(s, su, 0.004, planV, 0.088, 0.024, 0.088, cedarDark, { top: moss });
      f.cyl(s, su, 0.028, planV, 0.010, 0.052, cedar, 6, 0.007);
      f.cyl(s, su, 0.064, planV, 0.048, 0.040, pineA, 7, 0.018);
      f.cyl(s, su, 0.098, planV, 0.036, 0.036, pineB, 7, 0.012);
      f.cyl(s, su, 0.128, planV, 0.024, 0.032, pineC, 6, 0.004);
    }
    // Carved Pacific Northwest cedar timber pier archway framing the seaward pier approach (strictly inside lot bounds!)
    const archV = hv - 0.075;
    for (const su of [-0.098, 0.098]) {
      f.box(s, su, 0.004, archV, 0.026, 0.152, 0.026, cedar);
      detail(f, () => {
        f.box(s, su, 0.044, archV, 0.032, 0.012, 0.032, cedarDark);
        f.box(s, su, 0.082, archV, 0.032, 0.012, 0.032, wc(TURQUOISE));
        f.box(s, su, 0.118, archV, 0.032, 0.012, 0.032, wc(OCHRE));
      });
    }
    f.box(s, 0, 0.156, archV, 0.268, 0.022, 0.036, cedarDark);
    f.gable(s, 0, 0.178, archV, 0.288, 0.056, 0.036, zinc, true, 0.006);
    if (on) {
      f.box(f.b.e, 0, 0.136, archV, 0.018, 0.020, 0.018, WARM_LAMP, { e: 2.8 });
    } else {
      f.box(f.b.m, 0, 0.136, archV, 0.016, 0.018, 0.016, P.steelDark);
    }
    const sandV = Math.min(hv - 0.16, bwV1 + 0.24);
    detail(f, () => {
      // Weathered cedar rear boardwalk railing
      const rPosts = Math.max(3, Math.round(bwSpanU / 0.26) + 1);
      for (let i = 0; i < rPosts; i++) {
        const pu = bwU0 + 0.03 + ((bwSpanU - 0.06) * i) / Math.max(1, rPosts - 1);
        f.box(s, pu, 0.042, bwV0 + 0.014, 0.012, 0.044, 0.012, cedarDark);
      }
      f.box(s, 0, 0.080, bwV0 + 0.014, bwSpanU - 0.05, 0.009, 0.014, cedar);
      const rackU = Math.min(bwU1 - 0.12, pavU1 + 0.11);
      if (rackU + 0.05 < bwU1) {
        f.box(s, rackU, 0.042, bwCenterV, 0.014, 0.055, 0.072, cedarDark);
        f.box(s, rackU, 0.054, bwCenterV, 0.10, 0.014, 0.022, wc(CORAL));
        f.box(s, rackU, 0.076, bwCenterV, 0.10, 0.014, 0.022, wc(PASTEL_SUN));
      }
      bench(f, -Math.min(bwU1 - 0.12, pavU1 + 0.11), bwCenterV, true, 0.042);
      for (const rx of [-hu + 0.16, hu - 0.16]) {
        f.cyl(s, rx, 0.004, sandV, 0.046, 0.028, wc(P.limestone[3]), 7, 0.032);
        f.cyl(s, rx + 0.032, 0.004, sandV + 0.02, 0.03, 0.02, moss, 6, 0.018);
      }
      if (bigLot) {
        for (const cx of [-hu + 0.18, hu - 0.18]) {
          f.cyl(s, cx, 0.004, hv - 0.18, 0.010, 0.056, cedar, 6, 0.007);
          f.cyl(s, cx, 0.048, hv - 0.18, 0.052, 0.046, pineA, 7, 0.018);
          f.cyl(s, cx, 0.088, hv - 0.18, 0.036, 0.042, pineB, 7, 0.006);
        }
      }
    });
    if (!boarded) {
      lampPost(f, bwU0 + 0.09, bwV1 - 0.024, 0.042, 0.105, on);
      lampPost(f, bwU1 - 0.09, bwV1 - 0.024, 0.042, 0.105, on);
    }
    planks(f, bwU0, bwV0 + 0.012, bwU1, bwV1 - 0.012, 0.0435, shade(cedar, 0.7), 0.065);
    shoreGear(cedarDark, -hu * 0.44);
    boardwalkPier(f, hv, wSide, cedar, cedarDark, cedarDark, cedar, boarded, on, false);
    return true;
  }

  if (styleIdx === 5) {
    // Art Deco Oceanfront Lido: cream terrazzo promenade, turquoise inlay, curved pastel signage fin, lifeguard stand & striped umbrellas
    const cream = wc(WHITE_TRIM), turq = wc(TURQUOISE), coral = wc(CORAL), mint = wc(PASTEL_MINT);
    pad(f, bwU0, bwV0, bwU1, bwV1, cream, 0.022, 0.02);
    f.flat(s, bwU0 + 0.03, bwV0 + 0.04, bwU1 - 0.03, bwV1 - 0.04, 0.044, turq);
    f.flat(s, bwU0 + 0.055, bwV0 + 0.065, bwU1 - 0.055, bwV1 - 0.065, 0.046, cream);
    f.box(s, 0, 0.005, bwV1 + 0.032, Math.min(0.30, bwSpanU * 0.40), 0.017, 0.056, cream);
    const cabW = Math.min(0.42, bwSpanU * 0.46);
    const cabH = FLOOR_H * 1.18;
    const cabTop = 0.046 + cabH;
    f.rbox(s, -cabW * 0.5, bwV0 + 0.02, cabW * 0.5, bwV1 - 0.022, 0.046, cabH, cream);
    // Art Deco glazed front bay windows on cabana
    const lidoGl = dayGlassTint(GLASS_SEA, COOL_LIT, on, 0.15);
    f.rbox(f.b.g, -cabW * 0.34, bwV1 - 0.020, cabW * 0.34, bwV1 - 0.015, 0.064, cabH * 0.56, lidoGl, { e: on ? 0.19 : 0 });
    f.rbox(s, -cabW * 0.5 - 0.016, bwV0 + 0.014, cabW * 0.5 + 0.016, bwV1 - 0.004, cabTop, 0.016, turq, { top: cream });
    // Sculpted stepped & curved Art Deco pastel signage fin rising proudly from cabana roof
    const finBase = cabTop + 0.016;
    f.rbox(s, -cabW * 0.32, bwV0 + 0.032, cabW * 0.32, bwV1 - 0.034, finBase, 0.024, mint);
    f.rbox(s, -cabW * 0.18, bwV0 + 0.038, cabW * 0.18, bwV1 - 0.040, finBase + 0.024, 0.034, coral);
    f.box(s, 0, finBase + 0.058, bwCenterV, 0.038, 0.056, 0.092, cream);
    f.box(s, 0, finBase + 0.114, bwCenterV, 0.032, 0.022, 0.068, turq);
    f.cyl(s, 0, finBase + 0.136, bwCenterV, 0.018, 0.016, coral, 8, 0.004);
    detail(f, () => {
      for (const ry of [finBase + 0.068, finBase + 0.084, finBase + 0.100]) {
        f.box(f.b.m, 0, ry, bwCenterV, 0.044, 0.004, 0.086, P.steel);
      }
    });
    if (on) {
      f.box(f.b.e, 0, cabTop + 0.004, bwV1 - 0.002, cabW * 0.72, 0.008, 0.006, rgb('#9cf0ff'), { e: 2.8 });
      f.box(f.b.e, 0, finBase + 0.062, bwCenterV + 0.049, 0.018, 0.066, 0.006, rgb('#ffb6c1'), { e: 2.8 });
    } else {
      f.box(s, 0, finBase + 0.062, bwCenterV + 0.049, 0.018, 0.066, 0.006, turq);
    }
    const sandV = Math.min(hv - 0.24, bwV1 + 0.20);
    const spotN = bigLot ? 4 : 2;
    for (let i = 0; i < spotN; i++) {
      const su = -hu + 0.2 + ((hu * 2 - 0.4) * i) / Math.max(1, spotN - 1);
      if (!boarded) parasol(f, su, sandV, 0.006, i % 2 === 0 ? coral : mint);
      sunLoungerSpot(lot, f, su + 0.045, sandV + 0.016, i % 2 === 0 ? TURQUOISE : PASTEL_SUN, WHITE_TRIM);
    }
    // Art Deco pastel oceanfront lifeguard stand overlooking the surf + South Beach corner palm
    const lgU = hu - Math.min(0.15, hu * 0.28);
    const lgV = hv - Math.min(0.15, (hv - bwV1) * 0.24);
    lifeguardChair(lot, f, lgU, lgV, WHITE_TRIM, CORAL);
    detail(f, () => {
      // Pastel-mint Art Deco sun canopy over lifeguard stand
      for (const du of [-0.022, 0.022]) {
        f.box(s, lgU + du, 0.081, lgV - 0.020, 0.006, 0.056, 0.006, cream);
      }
      f.box(s, lgU, 0.137, lgV - 0.004, 0.064, 0.009, 0.058, mint, { top: cream });
    });
    coastalPalm(lot, f, -hu + palmIn, hv - palmIn, pScale * 0.92, (lot.tx * 9 + lot.ty * 5) & 63);
    if (!boarded) {
      lampPost(f, bwU0 + 0.09, bwV1 - 0.024, 0.042, 0.11, on);
      lampPost(f, bwU1 - 0.09, bwV1 - 0.024, 0.042, 0.11, on);
    }
    boardwalkPier(f, hv, wSide, cream, wc(TRAVERTINE), wc(P.limestone[2]), turq, boarded, on, true);
    return true;
  }

  // Style 3: Tropical Tiki & Palms Boardwalk: driftwood deck, overhanging thatched tiki bar, twin palm clusters, surfboard rack & bamboo tiki torches
  const drift = wc(DRIFTWOOD);
  const driftDark = wc(shade(DRIFTWOOD, 0.84));
  const thatch = wc(THATCH);
  const thatchDark = wc(THATCH_DARK);
  const coral = wc(CORAL);
  const turq = wc(TURQUOISE);
  // Driftwood pilings & plank deck
  const tPil = Math.max(2, Math.round(bwSpanU / 0.36) + 1);
  for (let i = 0; i < tPil; i++) {
    const pu = bwU0 + 0.04 + ((bwSpanU - 0.08) * i) / Math.max(1, tPil - 1);
    f.box(s, pu, 0.002, bwV0 + 0.03, 0.022, 0.02, 0.022, wc(P.timber));
    f.box(s, pu, 0.002, bwV1 - 0.03, 0.022, 0.02, 0.022, wc(P.timber));
  }
  f.box(s, 0, 0.022, bwCenterV, bwSpanU, 0.02, bwDepth, drift, { top: driftDark });
  f.box(s, 0, 0.006, bwV1 + 0.035, Math.min(0.32, bwSpanU * 0.42), 0.016, 0.064, driftDark);
  // Bamboo back railing + driftwood plank seams
  detail(f, () => {
    const posts = Math.max(3, Math.round(bwSpanU / 0.24) + 1);
    for (let i = 0; i < posts; i++) {
      const pu = bwU0 + 0.03 + ((bwSpanU - 0.06) * i) / Math.max(1, posts - 1);
      f.cyl(s, pu, 0.042, bwV0 + 0.018, 0.007, 0.046, wc(P.woodLight), 5);
    }
    f.box(s, 0, 0.082, bwV0 + 0.018, bwSpanU - 0.06, 0.008, 0.01, wc(ROPE_TAN));
    const planks = Math.max(4, Math.min(14, Math.round(bwSpanU * 5)));
    for (let i = 1; i < planks; i++) {
      const pu = bwU0 + (bwSpanU * i) / planks;
      f.flat(s, pu - 0.003, bwV0 + 0.018, pu + 0.003, bwV1 - 0.018, 0.0436, wc(P.timber));
    }
  });

  // Thatched Tiki Bar Pavilion with overhanging two-tier thatched eaves & bamboo bar stools
  const tkU = -hu + Math.min(0.24, hu * 0.44);
  f.box(s, tkU, 0.042, bwCenterV, 0.15, 0.052, 0.11, wc(CEDAR), { top: drift });
  detail(f, () => {
    for (const du of [-0.065, 0.065]) {
      for (const dv of [-0.045, 0.045]) {
        f.cyl(s, tkU + du, 0.094, bwCenterV + dv, 0.007, 0.044, wc(P.wood), 5);
      }
    }
    // Tiki bar stools along front counter
    for (const du of [-0.042, 0, 0.042]) {
      f.cyl(s, tkU + du, 0.042, bwCenterV + 0.074, 0.01, 0.026, wc(P.woodLight), 6);
    }
  });
  // Overhanging lower thatched eave skirt + upper conical thatch roof crown
  f.cyl(s, tkU, 0.126, bwCenterV, 0.142, 0.024, thatchDark, 8, 0.118);
  f.cyl(s, tkU, 0.15, bwCenterV, 0.122, 0.056, thatch, 8, 0.01);
  if (on) f.box(f.b.e, tkU, 0.112, bwCenterV + 0.055, 0.11, 0.014, 0.008, rgb('#ffbe66'), { e: 2.85 });

  // Bright coral/turquoise/yellow surfboard rack standing right beside the boardwalk stairs
  const rackU = Math.min(hu - 0.14, Math.max(0.2, hu * 0.42));
  surfboardRack(lot, f, rackU, bwV1 + 0.052, [CORAL, TURQUOISE, PASTEL_SUN]);

  // Bamboo tiki torches flanking the boardwalk stairs & beach path (`e = 2.80` when `on`, unlit wooden poles when `!on`)
  const stairHalf = Math.min(0.32, bwSpanU * 0.42) * 0.5;
  tikiTorch(lot, f, -stairHalf - 0.035, bwV1 + 0.055, 0.005, on);
  tikiTorch(lot, f, stairHalf + 0.035, bwV1 + 0.055, 0.005, on);
  if (bigLot) {
    tikiTorch(lot, f, -hu * 0.42, hv - 0.24, 0.005, on);
    tikiTorch(lot, f, hu * 0.42, hv - 0.24, 0.005, on);
  }

  // Twin coconut palm clusters framing the boardwalk & beach corners (cleanly inside lot bounds!)
  const palmBaseSeed = (lot.tx * 17 + lot.ty * 13) & 63;
  coastalPalm(lot, f, -hu + palmIn, hv - palmIn, pScale * 1.0, palmBaseSeed);
  coastalPalm(lot, f, hu - palmIn, hv - palmIn, pScale * 0.92, palmBaseSeed + 1);
  if (bigLot) {
    coastalPalm(lot, f, -hu + palmIn + 0.13, hv - palmIn - 0.07, pScale * 0.78, palmBaseSeed + 2);
    coastalPalm(lot, f, hu - palmIn - 0.13, bwV1 + 0.17, pScale * 0.84, palmBaseSeed + 3);
  }
  // Sea-oats dune tufts along the stair/sand transition edge
  for (const side of [-1, 1]) {
    const ou = side * (stairHalf + 0.095);
    if (Math.abs(ou) < hu - 0.08 && Math.abs(ou - rackU) > 0.08) {
      seaOatsTuft(lot, f, ou, bwV1 + 0.045, (palmBaseSeed + (side > 0 ? 5 : 9)) & 31);
    }
  }

  // Tropical shaded thatch palapas + coral/turquoise parasols + colorful towels/loungers + lifeguard chair
  const spotN = Math.max(2, Math.min(4, Math.round(hu * 2.2)));
  const sandV = bwV1 + (hv - bwV1) * 0.5;
  for (let i = 0; i < spotN; i++) {
    const su = -hu + 0.2 + ((hu * 2 - 0.4) * i) / Math.max(1, spotN - 1);
    if (i % 2 === 0) {
      f.cyl(s, su, 0.006, sandV, 0.006, 0.082, wc(P.wood), 5);
      f.cyl(s, su, 0.078, sandV, 0.068, 0.034, thatch, 8, 0.008);
    } else if (!boarded) {
      parasol(f, su, sandV, 0.006, i % 4 === 1 ? coral : turq);
    }
    sunLoungerSpot(lot, f, su + 0.048, sandV + 0.018, TOWEL_PALETTE[(i + lot.tx) % TOWEL_PALETTE.length], DRIFTWOOD);
  }
  if (bigLot) {
    lifeguardChair(lot, f, hu - 0.2, bwV1 + 0.2, DRIFTWOOD, CORAL);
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
  shoreGear(wc(P.woodLight), 0);
  boardwalkPier(f, hv, wSide, drift, driftDark, wc(P.timber), drift, boarded, on, false);
  return true;
}

// ============================================================================
// 4. NEIGHBORHOOD POCKET PARK ARCHITECTURAL STYLES (9 distinct pocket park looks)
// ============================================================================

export const POCKET_PARK_STYLES: readonly StyleDescriptor[] = [
  { id: 'park_civic_fountain', label: 'Civic Fountain Green', style: 'Classic Neighborhood Park' },
  { id: 'park_victorian_bandstand', label: 'Victorian Bandstand Park', style: 'Heritage Gazebo Green' },
  { id: 'park_zen_koi_pond', label: 'Zen Koi Pond & Footbridge', style: 'Tranquil Water Garden' },
  { id: 'park_amphitheater_pergola', label: 'Neighborhood Pergola Amphitheater', style: 'Community Pocket Park' },
  { id: 'park_community_orchard', label: 'Community Raised-Bed Garden', style: 'Urban Allotment Park' },
  { id: 'park_sculpture_chess', label: 'Sculpture & Chess Terrace', style: 'Modern Pocket Plaza' },
  { id: 'park_dog_agility', label: 'Dog Park & Agility Lawn', style: 'Neighborhood Dog Run' },
  { id: 'park_victorian_conservatory', label: 'Botanical Glass Conservatory', style: 'Victorian Pocket Greenhouse' },
  { id: 'park_heritage_rose_sundial', label: 'Heritage Rose Garden & Sundial', style: 'Botanical Parterre Park' },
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
    // Zen Koi Pond & Arched Timber Footbridge (freezes into a reflective Winter ice pond)
    const frozen = lot.season === 'Winter';
    f.rbox(s, -0.175 * ck, -0.145 * ck, 0.175 * ck, 0.145 * ck, 0.016, 0.012, frozen ? wc(rgb('#8292a1')) : wc(P.limestone[3]), frozen ? { top: wc(rgb('#c9d6e0')) } : {});
    f.flat(f.b.g, -0.155 * ck, -0.125 * ck, 0.155 * ck, 0.125 * ck, 0.029, frozen ? rgb('#76b3d1') : AQUA_POND, on ? (frozen ? 3.18 : 3.45) : 0);
    // Stepped arched cedar footbridge spanning the pond
    f.rbox(s, -0.185 * ck, -0.04 * ck, 0.185 * ck, 0.04 * ck, 0.031, 0.014, wc(CEDAR));
    f.rbox(s, -0.11 * ck, -0.038 * ck, 0.11 * ck, 0.038 * ck, 0.045, 0.01, wc(P.woodLight));
    // Stepping stones leading smoothly onto both ends of the arched cedar bridge (staying well inside r < 0.24)
    for (const su of [-0.212 * ck, 0.212 * ck]) {
      f.cyl(s, su, 0.016, 0, 0.021 * ck, 0.006, frozen ? wc(rgb('#c9d6e0')) : wc(P.limestone[1]), 8);
    }
    detail(f, () => {
      // Sleek cedar footbridge handrails & posts
      for (const sv of [-0.034 * ck, 0.034 * ck]) {
        for (const pu of [-0.14 * ck, 0, 0.14 * ck]) {
          f.box(s, pu, 0.045, sv, 0.008, 0.034, 0.008, wc(P.timber));
        }
        f.box(s, 0, 0.075, sv, 0.29 * ck, 0.007, 0.008, wc(CEDAR));
      }
      if (!frozen) {
        // Floating lily-pad discs & lotus buds (+0.002 above pond surface y=0.029, zero coplanar overlap!)
        const pads: Array<[number, number, boolean]> = [
          [-0.095 * ck, 0.082 * ck, true],
          [-0.045 * ck, 0.092 * ck, false],
          [0.078 * ck, -0.086 * ck, true],
          [0.025 * ck, -0.076 * ck, false],
        ];
        for (const [pu, pv, hasLotus] of pads) {
          f.cyl(s, pu, 0.031, pv, 0.015 * ck, 0.0025, wc(LILY_GREEN), 7);
          if (hasLotus) {
            f.box(s, pu, 0.0335, pv, 0.008, 0.006, 0.008, wc(LOTUS_PINK));
          }
        }
        // Tiny bright orange & white koi swimming cleanly clear of lily pads (+0.002 above pond surface)
        const koi: Array<[number, number, boolean]> = [
          [0.068 * ck, 0.074 * ck, true],
          [-0.088 * ck, -0.078 * ck, false],
          [0.005 * ck, 0.082 * ck, true],
        ];
        for (const [ku, kv, alongU] of koi) {
          f.box(s, ku, 0.031, kv, alongU ? 0.022 : 0.009, 0.003, alongU ? 0.009 : 0.022, wc(KOI_ORANGE));
          f.box(s, ku + (alongU ? 0.008 : 0), 0.034, kv + (alongU ? 0 : 0.008), 0.006, 0.002, 0.006, wc(WHITE_TRIM));
        }
      }
      // Stone toro lantern by pond corner (+u, +v)
      const lu = 0.145 * ck, lv = 0.115 * ck;
      f.cyl(s, lu, 0.028, lv, 0.016, 0.048, wc(P.limestone[2]), 6);
      if (on) f.box(f.b.e, lu, 0.076, lv, 0.02, 0.022, 0.02, WARM_LAMP, { e: 2.75 });
      else f.box(s, lu, 0.076, lv, 0.02, 0.022, 0.02, wc(P.limestone[1]));
      f.cyl(s, lu, 0.098, lv, 0.03, 0.02, wc(P.limestone[2]), 6, 0.005);
      // Bamboo stalk grove & sculpted boxwood garden rock at opposite pond corner (-u, -v)
      const bu = -0.142 * ck, bv = -0.112 * ck;
      f.cyl(s, bu - 0.012, 0.028, bv, 0.005, 0.088, wc(BAMBOO_GREEN), 5);
      f.cyl(s, bu + 0.004, 0.028, bv - 0.01, 0.0045, 0.105, wc(shade(BAMBOO_GREEN, 1.08)), 5);
      f.cyl(s, bu + 0.012, 0.028, bv + 0.006, 0.0045, 0.074, wc(BAMBOO_GREEN), 5);
      f.cyl(s, bu - 0.002, 0.028, bv + 0.02, 0.02, 0.022, wc(P.hedge), 7, 0.013);
    });
    return true;
  }

  if (styleIdx === 3) {
    // Neighborhood Pergola Amphitheater: tiered stone seating arcs, warm wood stage deck, hanging floral planters & festoon lights
    const stageR = 0.11 * ck;
    f.cyl(s, 0, 0.016, 0.04 * ck, stageR, 0.02, wc(TRAVERTINE), 12);
    // Warm cedar wood stage deck inlay cleanly stacked above travertine top (0.036)
    f.cyl(s, 0, 0.037, 0.04 * ck, stageR * 0.8, 0.004, wc(CEDAR), 12);
    // Two concentric semicircular limestone seating tiers + low boxwood hedge arc framing -v half
    for (let i = 0; i < 5; i++) {
      const a = Math.PI + (Math.PI * (i + 0.5)) / 5;
      const r1 = 0.142 * ck, r2 = 0.18 * ck, r3 = 0.214 * ck;
      const u1 = Math.cos(a) * r1, v1 = Math.sin(a) * r1 + 0.02 * ck;
      const u2 = Math.cos(a) * r2, v2 = Math.sin(a) * r2 + 0.02 * ck;
      const u3 = Math.cos(a) * r3, v3 = Math.sin(a) * r3 + 0.02 * ck;
      f.box(s, u1, 0.016, v1, 0.054 * ck, 0.024, 0.03 * ck, wc(P.limestone[1]));
      f.box(s, u2, 0.016, v2, 0.06 * ck, 0.044, 0.032 * ck, wc(P.limestone[2]));
      f.box(s, u3, 0.016, v3, 0.052 * ck, 0.024, 0.024 * ck, wc(P.hedge), { top: wc(rgb('#5c9644')) });
    }
    // Timber pergola framing the pocket stage
    const pu = 0.1 * ck, pv0 = 0.02 * ck, pv1 = 0.14 * ck;
    for (const su of [-pu, pu]) {
      for (const sv of [pv0, pv1]) f.box(s, su, 0.036, sv, 0.016, 0.095, 0.016, wc(CEDAR));
    }
    f.rbox(s, -pu - 0.014, pv0 - 0.01, pu + 0.014, pv1 + 0.01, 0.131, 0.014, wc(P.hedge), { top: wc(rgb('#7fa852')) });
    detail(f, () => {
      // Hanging floral planters under pergola front corners
      for (const su of [-pu + 0.016, pu - 0.016]) {
        f.cyl(f.b.m, su, 0.114, pv0 + 0.008, 0.0025, 0.017, P.steelDark, 4);
        f.cyl(s, su, 0.102, pv0 + 0.008, 0.014, 0.012, wc(TERRACOTTA), 6, 0.01);
        f.box(s, su, 0.114, pv0 + 0.008, 0.016, 0.007, 0.016, wc(LOTUS_PINK));
      }
      // Festoon lantern dots spaced neatly along the pergola front eave (`e = 2.80` ONLY when `on`)
      for (let i = 0; i < 4; i++) {
        const fu = -pu * 0.72 + (pu * 1.44 * i) / 3;
        if (on) {
          f.box(f.b.e, fu, 0.123, pv0 - 0.008, 0.012, 0.01, 0.012, WARM_LAMP, { e: 2.8 });
        } else {
          f.box(f.b.m, fu, 0.123, pv0 - 0.008, 0.01, 0.008, 0.01, P.steelDark);
        }
      }
    });
    if (on) f.box(f.b.e, 0, 0.12, (pv0 + pv1) * 0.5, 0.03, 0.014, 0.024, WARM_LAMP, { e: 2.8 });
    return true;
  }

  if (styleIdx === 4) {
    // Community Orchard & Raised-Bed Garden: 4 varied produce/flower raised beds, mullioned glass greenhouse, pump & potting bench
    const bedOff = 0.115 * ck;
    const bedS = 0.088 * ck;
    const soil = wc(rgb('#6b5038'));
    const cropRows: RGB[] = [rgb('#4f9a3a'), rgb('#68a846'), rgb('#3f7c35'), rgb('#7cb342')];
    let idx = 0;
    for (const su of [-bedOff, bedOff]) {
      for (const sv of [-bedOff, bedOff]) {
        f.box(s, su, 0.016, sv, bedS, 0.026, bedS, wc(CEDAR), { top: soil });
        // 3 distinct varied produce & flower rows per raised bed
        for (let row = -1; row <= 1; row++) {
          const rv = sv + row * (bedS * 0.25);
          const leafCol = wc(cropRows[(idx + row + 4) % cropRows.length]);
          const accent = wc(FLOWERS[(idx * 2 + row + 3 + lot.tx + lot.ty) % FLOWERS.length]);
          f.box(s, su, 0.042, rv, bedS * 0.76, 0.015, bedS * 0.16, leafCol);
          detail(f, () => {
            for (const du of [-bedS * 0.22, 0, bedS * 0.22]) {
              f.box(s, su + du, 0.057, rv, 0.01, 0.007, 0.01, accent);
            }
          });
        }
        idx++;
      }
    }
    // Central miniature community greenhouse with crisp white glazing mullions & ridge beam
    const gw = 0.068 * ck;
    const glCol = dayGlassTint(GLASS_SEA, WARM_LIT, on, 0.15);
    const white = wc(WHITE_TRIM);
    f.box(s, 0, 0.016, 0, gw * 2, 0.024, gw * 2, wc(P.bricks[0]));
    f.box(f.b.g, 0, 0.04, 0, gw * 1.85, 0.068, gw * 1.85, glCol, { e: on ? 0.42 : 0 });
    f.gable(s, 0, 0.108, 0, gw * 2.1, gw * 2.1, 0.042, white, true, 0.008);
    detail(f, () => {
      // Crisp white greenhouse vertical corner/center mullions & top ridge glazing crest (offset proud by 0.003)
      const mh = gw * 0.925;
      for (const mu of [-mh, 0, mh]) {
        f.box(s, mu, 0.042, mh + 0.003, 0.006, 0.064, 0.005, white);
        f.box(s, mu, 0.042, -mh - 0.003, 0.006, 0.064, 0.005, white);
      }
      for (const mv of [-mh, 0, mh]) {
        f.box(s, mh + 0.003, 0.042, mv, 0.005, 0.064, 0.006, white);
        f.box(s, -mh - 0.003, 0.042, mv, 0.005, 0.064, 0.006, white);
      }
      f.box(s, 0, 0.148, 0, gw * 2.08, 0.008, 0.009, white);
      // Rustic cast-iron garden water pump + stone catch basin on +v path edge
      const pv = 0.132 * ck;
      f.cyl(s, 0, 0.016, pv, 0.02, 0.01, wc(P.limestone[2]), 8);
      f.cyl(f.b.m, 0, 0.026, pv, 0.007, 0.046, P.steelDark, 6);
      f.box(f.b.m, 0.012, 0.056, pv, 0.018, 0.005, 0.005, P.steelDark);
      f.box(f.b.m, -0.012, 0.064, pv, 0.016, 0.006, 0.005, P.steel);
      // Miniature wooden tool/potting bench & slatted compost crate on -v path edge
      const tv = -0.132 * ck;
      f.box(s, -0.022 * ck, 0.016, tv, 0.044, 0.026, 0.026, wc(P.wood), { top: wc(P.woodLight) });
      f.box(s, 0.028 * ck, 0.016, tv, 0.032, 0.022, 0.028, wc(CEDAR), { top: soil });
    });
    return true;
  }

  if (styleIdx === 6) {
    // Dog Park & Agility Lawn: timber-fenced woodchip yard, weathered shade bench arbor, A-frame ramp, weave poles, jump hoop & water bowl
    const mulch = wc(rgb('#b89468')), timber = wc(CEDAR), weathered = wc(DRIFTWOOD), blue = wc(COBALT), sun = wc(PASTEL_SUN), white = wc(WHITE_TRIM);
    f.rbox(s, -0.17 * ck, -0.15 * ck, 0.17 * ck, 0.15 * ck, 0.016, 0.008, mulch);
    // Core silhouette: Agility A-frame ramp (back-left), weathered timber shade-bench arbor (back-right) & timber entry gate arch
    f.box(s, -0.072 * ck, 0.024, -0.052 * ck, 0.095 * ck, 0.024, 0.044 * ck, blue);
    f.box(s, -0.072 * ck, 0.048, -0.052 * ck, 0.052 * ck, 0.028, 0.042 * ck, sun);
    // Weathered timber shade bench + slatted sun-arbor canopy in back-right corner
    const shU = 0.068 * ck, shV = -0.092 * ck;
    for (const du of [-0.042 * ck, 0.042 * ck]) {
      for (const dv of [-0.026 * ck, 0.026 * ck]) {
        f.box(s, shU + du, 0.024, shV + dv, 0.008, 0.072, 0.008, weathered);
      }
    }
    f.box(s, shU, 0.096, shV, 0.102 * ck, 0.009, 0.068 * ck, timber, { top: weathered });
    // Front timber dog-park entrance arch spanning the gate opening
    for (const gu of [-0.058 * ck, 0.058 * ck]) {
      f.box(s, gu, 0.024, 0.145 * ck, 0.010, 0.080, 0.010, timber);
    }
    f.box(s, 0, 0.104, 0.145 * ck, 0.132 * ck, 0.012, 0.014, weathered);
    detail(f, () => {
      bench(f, shU, shV, true, 0.024);
      for (const sv of [-0.145 * ck, 0.145 * ck]) {
        for (const su of [-0.16 * ck, -0.06 * ck, 0.06 * ck, 0.16 * ck]) {
          if (sv > 0 && Math.abs(su) < 0.08 * ck) continue;
          f.box(s, su, 0.024, sv, 0.009, 0.036, 0.009, timber);
        }
        if (sv < 0) {
          f.box(s, 0, 0.052, sv, 0.32 * ck, 0.006, 0.007, timber);
        } else {
          f.box(s, -0.11 * ck, 0.052, sv, 0.095 * ck, 0.006, 0.007, timber);
          f.box(s, 0.11 * ck, 0.052, sv, 0.095 * ck, 0.006, 0.007, timber);
        }
      }
      for (const su of [-0.16 * ck, 0.16 * ck]) {
        f.box(s, su, 0.052, 0, 0.007, 0.006, 0.29 * ck, timber);
      }
      // Slalom agility weave poles (4 alternating cobalt & white poles on low timber rail in front-left quadrant)
      f.box(s, -0.075 * ck, 0.024, 0.068 * ck, 0.112 * ck, 0.006, 0.012, weathered);
      for (let i = 0; i < 4; i++) {
        const pu = (-0.120 + i * 0.030) * ck;
        f.cyl(s, pu, 0.030, 0.068 * ck, 0.004, 0.054, i % 2 === 0 ? blue : white, 6);
        f.cyl(s, pu, 0.084, 0.068 * ck, 0.0045, 0.008, i % 2 === 0 ? sun : wc(CORAL), 6);
      }
      // Low agility balance seesaw plank in central lawn clearing
      f.cyl(s, -0.012 * ck, 0.024, 0.016 * ck, 0.009, 0.016, weathered, 5);
      f.box(s, -0.012 * ck, 0.040, 0.016 * ck, 0.082 * ck, 0.007, 0.020 * ck, sun);
      // Agility jump hoop frame on +u
      f.box(s, 0.092 * ck, 0.024, 0.005 * ck, 0.008, 0.072, 0.008, white);
      f.box(s, 0.092 * ck, 0.024, 0.075 * ck, 0.008, 0.072, 0.008, white);
      f.box(s, 0.092 * ck, 0.092, 0.040 * ck, 0.008, 0.008, 0.078 * ck, wc(CORAL));
      // Hydrant & brimming steel drinking water bowl station
      f.cyl(s, 0.020 * ck, 0.024, 0.092 * ck, 0.012, 0.028, wc(CORAL), 6);
      f.cyl(s, 0.020 * ck, 0.052, 0.092 * ck, 0.014, 0.005, wc(CORAL), 6, 0.006);
      f.cyl(f.b.m, 0.060 * ck, 0.024, 0.092 * ck, 0.018, 0.009, P.steel, 8);
      f.cyl(f.b.g, 0.060 * ck, 0.033, 0.092 * ck, 0.014, 0.002, AQUA_POND, 8);
    });
    if (on) {
      f.box(f.b.e, -0.058 * ck, 0.116, 0.145 * ck, 0.014, 0.014, 0.014, WARM_LAMP, { e: 2.8 });
      f.box(f.b.e, 0.058 * ck, 0.116, 0.145 * ck, 0.014, 0.014, 0.014, WARM_LAMP, { e: 2.8 });
    }
    return true;
  }

  if (styleIdx === 7) {
    // Victorian Glass Conservatory Pocket Park: open-arched iron-and-glass greenhouse with visible interior palm greenery & ornate gilded finial
    const white = wc(WHITE_TRIM), stone = wc(P.limestone[1]), glCol = dayGlassTint(GLASS_SEA, WARM_LIT, on, 0.15);
    const frond = wc(PALM_FROND), frondTip = wc(PALM_FROND_TIP), hedge = wc(P.hedge);
    f.rbox(s, -0.17 * ck, -0.15 * ck, 0.17 * ck, 0.15 * ck, 0.016, 0.012, stone);
    // White conservatory perimeter dwarf walls with open front entry portal so interior greenery stays clearly visible
    f.rbox(s, -0.115 * ck, -0.088 * ck, 0.115 * ck, -0.074 * ck, 0.028, 0.020, white);
    f.rbox(s, -0.115 * ck, -0.074 * ck, -0.101 * ck, 0.074 * ck, 0.028, 0.020, white);
    f.rbox(s, 0.101 * ck, -0.074 * ck, 0.115 * ck, 0.074 * ck, 0.028, 0.020, white);
    f.rbox(s, -0.115 * ck, 0.074 * ck, -0.038 * ck, 0.088 * ck, 0.028, 0.020, white);
    f.rbox(s, 0.038 * ck, 0.074 * ck, 0.115 * ck, 0.088 * ck, 0.028, 0.020, white);
    // Interior miniature botanical palm tree & fern greenery visible through open arched conservatory bays
    f.cyl(s, 0, 0.028, 0, 0.024 * ck, 0.022, wc(TERRACOTTA), 9, 0.029 * ck);
    f.cyl(s, 0, 0.050, 0, 0.008 * ck, 0.042 * ck, wc(PALM_TRUNK), 7, 0.005 * ck);
    const palmY = 0.050 + 0.040 * ck;
    f.box(s, 0, palmY, 0, 0.092 * ck, 0.008, 0.022 * ck, frond);
    f.box(s, 0, palmY + 0.009, 0, 0.022 * ck, 0.008, 0.076 * ck, frondTip);
    f.cyl(s, 0, palmY + 0.017, 0, 0.024 * ck, 0.014, frond, 6, 0.008 * ck);
    detail(f, () => {
      for (const side of [-1, 1]) {
        f.cyl(s, side * 0.056 * ck, 0.028, -0.006 * ck, 0.020 * ck, 0.026 * ck, hedge, 7, 0.012 * ck);
        f.box(s, side * 0.056 * ck, 0.028 + 0.026 * ck, -0.006 * ck, 0.010, 0.007, 0.010, side < 0 ? wc(LOTUS_PINK) : wc(PASTEL_SUN));
      }
    });
    // Open cast-iron perimeter columns + upper glazed transom ribbon & corner sidelights (frames the interior palm!)
    const arcH = 0.074 * ck;
    const rY = 0.048 + arcH;
    for (const pu of [-0.108 * ck, 0.108 * ck]) {
      for (const pv of [-0.081 * ck, 0, 0.081 * ck]) {
        f.box(s, pu, 0.048, pv, 0.008, arcH, 0.008, white);
      }
    }
    for (const pu of [-0.038 * ck, 0.038 * ck]) {
      f.box(s, pu, 0.048, 0.081 * ck, 0.008, arcH, 0.008, white);
      f.box(s, pu, 0.048, -0.081 * ck, 0.008, arcH, 0.008, white);
    }
    // Glazed upper conservatory frieze transoms + flanking rear/front glass sidelight panels
    const transY = 0.048 + 0.050 * ck;
    const transH = 0.024 * ck;
    f.rbox(f.b.g, -0.103 * ck, 0.077 * ck, 0.103 * ck, 0.083 * ck, transY, transH, glCol, { e: on ? 0.34 : 0 });
    f.rbox(f.b.g, -0.103 * ck, -0.083 * ck, 0.103 * ck, -0.077 * ck, transY, transH, glCol, { e: on ? 0.34 : 0 });
    f.rbox(f.b.g, -0.111 * ck, -0.076 * ck, -0.105 * ck, 0.076 * ck, transY, transH, glCol, { e: on ? 0.34 : 0 });
    f.rbox(f.b.g, 0.105 * ck, -0.076 * ck, 0.111 * ck, 0.076 * ck, transY, transH, glCol, { e: on ? 0.34 : 0 });
    for (const side of [-1, 1]) {
      const su0 = side < 0 ? -0.102 * ck : 0.044 * ck;
      const su1 = side < 0 ? -0.044 * ck : 0.102 * ck;
      f.rbox(f.b.g, su0, 0.078 * ck, su1, 0.082 * ck, 0.048, 0.049 * ck, glCol, { e: on ? 0.34 : 0 });
      f.rbox(f.b.g, su0, -0.082 * ck, su1, -0.078 * ck, 0.048, 0.049 * ck, glCol, { e: on ? 0.34 : 0 });
    }
    // Conservatory cornice, stepped glazed upper lantern cupola, gable crest & ornate gilded Victorian roof finial
    f.rbox(s, -0.118 * ck, -0.090 * ck, 0.118 * ck, 0.090 * ck, rY, 0.010, white);
    f.rbox(f.b.g, -0.084 * ck, -0.058 * ck, 0.084 * ck, 0.058 * ck, rY + 0.010, 0.040 * ck, glCol, { e: on ? 0.36 : 0 });
    const gableY = rY + 0.010 + 0.040 * ck;
    f.gable(s, 0, gableY, 0, 0.172 * ck, 0.120 * ck, 0.028 * ck, white, true, 0.006);
    const peakY = gableY + 0.028 * ck;
    f.box(f.b.m, 0, peakY, 0, 0.114 * ck, 0.008, 0.006, P.gold);
    f.cyl(f.b.m, 0, peakY + 0.008, 0, 0.014 * ck, 0.012, P.gold, 8);
    f.cyl(f.b.m, 0, peakY + 0.020, 0, 0.006 * ck, 0.036 * ck, P.gold, 6, 0.0015);
    f.box(f.b.m, 0, peakY + 0.032, 0, 0.026 * ck, 0.004, 0.004, P.gold);
    if (on) {
      f.box(f.b.e, 0, rY - 0.016, 0, 0.026 * ck, 0.014 * ck, 0.026 * ck, WARM_LAMP, { e: 2.75 });
    }
    detail(f, () => {
      // Corner eave finials, upper lantern corner mullions & flanking terracotta botanical urns
      for (const fu of [-0.112 * ck, 0.112 * ck]) {
        for (const fv of [-0.084 * ck, 0.084 * ck]) {
          f.cyl(s, fu, rY + 0.010, fv, 0.007, 0.014, white, 6, 0.002);
        }
      }
      for (const mu of [-0.085 * ck, 0, 0.085 * ck]) {
        f.box(s, mu, rY + 0.010, 0.060 * ck, 0.005, 0.040 * ck, 0.005, white);
        f.box(s, mu, rY + 0.010, -0.060 * ck, 0.005, 0.040 * ck, 0.005, white);
      }
      coastalPlanterUrn(lot, f, -0.145 * ck, 0.12 * ck, 0.028, P.terracotta, false, LOTUS_PINK);
      coastalPlanterUrn(lot, f, 0.145 * ck, -0.12 * ck, 0.028, P.terracotta, false, PASTEL_SUN);
    });
    return true;
  }

  if (styleIdx === 8) {
    // Heritage Rose Garden & Sundial: geometric brick-edged rose parterres crowned by 4 trellised corner rose archways framing a brass armillary sundial
    const brick = wc(TERRACOTTA), stone = wc(P.limestone[1]), white = wc(WHITE_TRIM);
    const roseA = wc(CORAL), roseB = wc(PASTEL_PINK), foliage = wc(rgb('#4d8338'));
    f.rbox(s, -0.175 * ck, -0.175 * ck, 0.175 * ck, 0.175 * ck, 0.016, 0.01, stone);
    // Central limestone pedestal & sculpted intersecting brass armillary sundial
    f.cyl(s, 0, 0.026, 0, 0.056 * ck, 0.014, white, 8);
    f.cyl(s, 0, 0.04, 0, 0.024 * ck, 0.062 * ck, stone, 8, 0.018 * ck);
    const dialY = 0.04 + 0.062 * ck;
    f.cyl(f.b.m, 0, dialY, 0, 0.032 * ck, 0.008, P.gold, 8);
    f.box(f.b.m, 0, dialY + 0.008, 0, 0.044 * ck, 0.032 * ck, 0.005, P.gold);
    f.box(f.b.m, 0, dialY + 0.008, 0, 0.005, 0.032 * ck, 0.044 * ck, P.gold);
    f.cyl(f.b.m, 0, dialY + 0.040 * ck, 0, 0.010 * ck, 0.016 * ck, P.gold, 9, 0.002);
    // Cardinal limestone garden stepping stones framing the sundial paths
    detail(f, () => {
      for (const [pu, pv] of [[-0.105 * ck, 0], [0.105 * ck, 0], [0, -0.105 * ck], [0, 0.105 * ck]]) {
        f.cyl(s, pu, 0.026, pv, 0.019 * ck, 0.004, white, 7);
      }
    });
    // 4 brick-edged corner rose parterres each framed by a white trellised rose archway draped in climbing blooms
    for (const su of [-1, 1]) {
      for (const sv of [-1, 1]) {
        const bu = su * 0.105 * ck;
        const bv = sv * 0.105 * ck;
        f.box(s, bu, 0.026, bv, 0.095 * ck, 0.012, 0.095 * ck, brick);
        f.box(s, bu, 0.038, bv, 0.076 * ck, 0.018, 0.076 * ck, foliage);
        // Trellised corner rose archway framing each bed cleanly around the central sundial
        for (const du of [-0.042 * ck, 0.042 * ck]) {
          f.box(s, bu + du, 0.038, bv, 0.006, 0.068, 0.008, white);
        }
        f.box(s, bu, 0.106, bv, 0.096 * ck, 0.008, 0.014, white);
        f.box(s, bu, 0.114, bv, 0.056 * ck, 0.008, 0.014, white);
        f.box(s, bu, 0.122, bv, 0.068 * ck, 0.011, 0.020, foliage);
        detail(f, () => {
          // Fine trellis side crossbars & climbing rose blooms on archway + parterre rose shrubs
          for (const du of [-0.042 * ck, 0.042 * ck]) {
            f.box(s, bu + du, 0.064, bv, 0.008, 0.004, 0.022, white);
            f.box(s, bu + du, 0.086, bv, 0.008, 0.004, 0.022, white);
          }
          f.box(s, bu - 0.018 * ck, 0.133, bv, 0.012, 0.008, 0.012, roseA);
          f.box(s, bu + 0.018 * ck, 0.133, bv, 0.012, 0.008, 0.012, roseB);
          f.cyl(s, bu - 0.018 * ck, 0.056, bv - 0.014 * ck, 0.014 * ck, 0.012, roseA, 6);
          f.cyl(s, bu + 0.018 * ck, 0.056, bv + 0.014 * ck, 0.014 * ck, 0.012, roseB, 6);
          f.cyl(s, bu, 0.058, bv, 0.012 * ck, 0.014, wc(PASTEL_SUN), 6);
        });
      }
    }
    detail(f, () => {
      bench(f, 0, -0.155 * ck, true, 0.026);
      bench(f, 0, 0.155 * ck, true, 0.026);
    });
    if (on) {
      f.box(f.b.e, 0, 0.044, 0.058 * ck, 0.022, 0.012, 0.012, WARM_LAMP, { e: 2.75 });
      f.box(f.b.e, 0, 0.044, -0.058 * ck, 0.022, 0.012, 0.012, WARM_LAMP, { e: 2.75 });
    }
    return true;
  }

  // Style 5: Sculpture & Chess Terrace Pocket Park: checkerboard terrace, multi-part abstract arch sculpture, chess tables & urns
  const tr = 0.175 * ck;
  f.rbox(s, -tr, -tr, tr, tr, 0.016, 0.01, wc(TRAVERTINE));
  // Checkerboard slate inlays cleanly stacked +0.002 above terrace top (0.026)
  const cell = tr * 0.48;
  for (let gx = -1; gx <= 0; gx++) {
    for (let gy = -1; gy <= 0; gy++) {
      if ((gx + gy) % 2 !== 0) continue;
      f.flat(s, gx * cell, gy * cell, (gx + 1) * cell - 0.004, (gy + 1) * cell - 0.004, 0.028, wc(ZINC));
    }
  }
  // Stepped limestone plinth + striking multi-part contemporary bronze-and-gold abstract arch/ribbon sculpture
  f.box(s, 0, 0.026, 0, 0.112 * ck, 0.024, 0.112 * ck, wc(P.limestone[0]));
  f.box(s, 0, 0.05, 0, 0.088 * ck, 0.014, 0.088 * ck, wc(P.limestone[2]));
  const bz = wc(BRONZE);
  const gd = wc(P.gold);
  // Twin asymmetric ascending bronze piers
  f.box(f.b.m, -0.026 * ck, 0.064, -0.008 * ck, 0.022 * ck, 0.118 * ck, 0.024 * ck, bz);
  f.box(f.b.m, 0.026 * ck, 0.064, 0.008 * ck, 0.02 * ck, 0.092 * ck, 0.022 * ck, bz);
  // Sculpted upper bronze-and-gold cantilevered ribbon arch + inner golden crest
  f.box(f.b.m, 0, 0.064 + 0.118 * ck, 0, 0.096 * ck, 0.022 * ck, 0.028 * ck, gd);
  f.box(f.b.m, 0.012 * ck, 0.064 + 0.092 * ck, 0.008 * ck, 0.048 * ck, 0.026 * ck, 0.024 * ck, bz);
  f.cyl(f.b.m, -0.008 * ck, 0.064 + 0.14 * ck, 0, 0.026 * ck, 0.018 * ck, gd, 8, 0.014 * ck);
  if (on) {
    f.box(f.b.e, 0, 0.05, 0.058 * ck, 0.028, 0.014, 0.014, WARM_LAMP, { e: 2.75 });
  } else {
    f.box(f.b.m, 0, 0.05, 0.058 * ck, 0.028, 0.012, 0.012, P.steelDark);
  }
  // Twin neighborhood chess tables with crisp grid tops & stone stools + low corner floral urns
  detail(f, () => {
    for (const [tu, tv] of [[-0.122 * ck, 0.122 * ck], [0.122 * ck, -0.122 * ck]]) {
      f.cyl(s, tu, 0.026, tv, 0.013, 0.028, wc(P.limestone[2]), 6);
      f.box(s, tu, 0.054, tv, 0.046, 0.008, 0.046, wc(WHITE_TRIM));
      // Crisp 2x2 alternating dark-slate chess grid tiles stacked +0.002 above table top (0.062)
      for (const dx of [-0.009, 0.009]) {
        for (const dz of [-0.009, 0.009]) {
          if ((dx > 0) !== (dz > 0)) continue;
          f.flat(s, tu + dx - 0.007, tv + dz - 0.007, tu + dx + 0.007, tv + dz + 0.007, 0.064, wc(ZINC));
        }
      }
      // Flanking stone chess stools tucked neatly inside terrace
      const sSign = tu < 0 ? 1 : -1;
      f.cyl(s, tu + sSign * 0.036, 0.026, tv, 0.011, 0.022, wc(P.limestone[1]), 6);
      f.cyl(s, tu, 0.026, tv - sSign * 0.036, 0.011, 0.022, wc(P.limestone[1]), 6);
    }
    // Low corner floral urns on the two open diagonal terrace corners (clear of park lamps!)
    coastalPlanterUrn(lot, f, -0.145 * ck, -0.145 * ck, 0.026, P.limestone[1], false, LOTUS_PINK);
    coastalPlanterUrn(lot, f, 0.145 * ck, 0.145 * ck, 0.026, P.limestone[1], false, PASTEL_SUN);
  });
  return true;
}
