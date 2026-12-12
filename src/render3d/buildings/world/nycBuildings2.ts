/**
 * NYC architectural style expansion #2 (20 high-craft procedural 3D buildings across D1, D2, D3):
 *
 *  - Low Density (D1, 4 builders):
 *      1. buildNycVictorianFlatbush — Ditmas Park Victorian Porch House
 *      2. buildNycBronxRowhouse     — Bronx Limestone Rowhouse
 *      3. buildNycCornerPub         — Irish Brick Corner Tavern
 *      4. buildNycAutoGarage        — Red-Brick Art Deco Corner Garage & Deli
 *
 *  - Medium Density (D2, 6 builders):
 *      5. buildNycDakotaMansion     — Upper West Side Château (The Dakota)
 *      6. buildNycChelseaBrick      — Chelsea Brick Gallery Loft
 *      7. buildNycArtDecoApt        — Grand Concourse Art Deco Apartment
 *      8. buildNycTribecaCastIron   — TriBeCa Cast-Iron Arcade Loft
 *      9. buildNycHarlemRenaissance — Harlem Renaissance Limestone Block
 *     10. buildNycMeatpackingStudio — Meatpacking Glass-over-Brick Overbuild
 *
 *  - High Density / Age 3 Real-World Skyscrapers (D3, 10 builders):
 *     11. buildNycWoolworth         — Woolworth Building (233 Broadway)
 *     12. buildNycSeagram           — Seagram Building (375 Park Ave)
 *     13. buildNycMetLife           — MetLife Building (200 Park Ave)
 *     14. buildNycHearstTower       — Hearst Tower (300 W 57th St)
 *     15. buildNycOneVanderbilt     — One Vanderbilt (Midtown East)
 *     16. buildNyc30HudsonYards     — 30 Hudson Yards (with The Edge sky-deck)
 *     17. buildNycCentralParkTower  — Central Park Tower (Billionaires' Row)
 *     18. buildNyc111West57         — 111 West 57th Street (Steinway Tower)
 *     19. buildNycBankOfAmerica     — Bank of America Tower (One Bryant Park)
 *     20. buildNyc550Madison        — 550 Madison Avenue (AT&T / Sony Chippendale)
 */
import { RGB, mix, rgb, shade } from '../../geoKit.ts';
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
  cornerTurret,
  detail,
  lampPost,
  mansard,
  pad,
  pick,
  pitchedRoof,
  plinth,
  waterTank,
  windowRows,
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
} from './shared.ts';
import { fireEscape, nycRoof, yellowCab, nycStreet, nycKerb } from './dressing.ts';

// ------------------------------------------------------------------ PALETTES
const FLATBUSH_CLAPBOARD: RGB[] = [rgb('#9eb4a8'), rgb('#e4d6b5'), rgb('#9ab0c4'), rgb('#d4b4a8')];
const BRONX_LIMESTONE = rgb('#e2d9c6');
const BRONX_BRICK = rgb('#974837');
const PUB_GREEN = rgb('#1d4f38');
const PUB_GOLD = rgb('#d4a843');
const PUB_BRICK = rgb('#9a4435');
const GARAGE_BRICK = rgb('#a64534');
const GARAGE_TERRA = rgb('#c96a48');
const GARAGE_CREAM = rgb('#e8dec8');

const DAKOTA_BUFF = rgb('#d4b483');
const DAKOTA_TERRA = rgb('#b98258');
const CHELSEA_BRICK = rgb('#964133');
const CONCOURSE_CREAM = rgb('#e5d5b5');
const CONCOURSE_OCHRE = rgb('#c99a62');
const TRIBECA_IRON = rgb('#e8e4da');
const HARLEM_OCHRE = rgb('#c79458');
const HARLEM_STONE = rgb('#e4dac4');
const MEATPACK_BRICK = rgb('#7b362b');
const MEATPACK_GLASS = rgb('#5d7f99');

const WOOLWORTH_TERRA = rgb('#ece5d4');
const WOOLWORTH_COPPER = rgb('#5a9682');
const WOOLWORTH_GLASS = rgb('#4a5c6c');

const SEAGRAM_BRONZE = rgb('#4d3e36');
const SEAGRAM_GLASS = rgb('#5c4b3f');
const SEAGRAM_GRANITE = rgb('#cfc8c0');
const SEAGRAM_POOL = rgb('#244763');

const METLIFE_STONE = rgb('#d6d2c8');
const METLIFE_GLASS = rgb('#496075');
const METLIFE_LOUVER = rgb('#323a44');

const HEARST_STONE = rgb('#dfd7c5');
const HEARST_STEEL = rgb('#adb7c2');
const HEARST_GLASS = rgb('#567a96');

const VANDY_TERRA = rgb('#e5ded2');
const VANDY_GLASS = rgb('#6c92ad');

const HY30_GLASS = rgb('#4f7899');
const HY30_STEEL = rgb('#35485c');
const HY30_DECK = rgb('#d7dce2');

const CPT_GLASS = rgb('#628dad');
const CPT_SILVER = rgb('#cfd7df');

const W57_TERRA = rgb('#dfd2bc');
const W57_BRONZE = rgb('#8a6a4a');
const W57_GLASS = rgb('#4e6478');

const BOA_GLASS = rgb('#82a8ab');
const BOA_SILVER = rgb('#d4dde0');

const MADISON_GRANITE = rgb('#c89c94');
const MADISON_TRIM = rgb('#d8b0a7');
const MADISON_GLASS = rgb('#363d48');

// ------------------------------------------------------------------ HELPERS
/** Chamfered octagonal ring (decreasing theta -> outward normals & +Y top cap). */
function chamferedOctRing(hw: number, hd: number, ch: number, cu = 0, cv = 0): Pt2[] {
  const c = Math.max(0.01, Math.min(ch, hw * 0.6, hd * 0.6));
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

/** Strict-margin ground pad (always stays inside ±(hu - 0.035) × ±(hv - 0.035)). */
function safePad(f: Frame, hu: number, hv: number, col: RGB, h = 0.01): void {
  pad(f, -hu + 0.035, -hv + 0.035, hu - 0.035, hv - 0.035, col, 0, h);
}

// ================================================================== LOW DENSITY (D1)

/**
 * 1. Ditmas Park Victorian Porch House (Flatbush, Brooklyn):
 * Painted clapboard volume, wrap-around columned front porch, corner turret with conical roof,
 * steep gabled slate roof & brick chimney.
 */
export function buildNycVictorianFlatbush(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const clap = wc(pick(FLATBUSH_CLAPBOARD, lot.r(501)));
  const trim = wc(P.white);
  const slate = wc(rgb('#6a5a72'));
  const deckCol = wc(rgb('#7e6048'));
  const brick = wc(rgb('#8e4434'));

  safePad(f, hu, hv, wc(P.lawn), 0.01);

  // Set back main volume to accommodate wrap-around front & right porch + front-left turret
  const porchD = Math.min(0.11, d * 0.16);
  const sidePorchW = Math.min(0.08, w * 0.11);
  const bu0 = u0 + 0.035;
  const bu1 = u1 - sidePorchW;
  const bv0 = v0 + 0.02;
  const bv1 = v1 - porchD;

  const floors = clampFloorCount(lot, 2, 3);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    floors,
    { wall: clap, trim, roof: slate, lit, boarded, parapet: false, cornice: false, entrance: false, clutter: false },
    seed
  );

  // Wrap-around timber porch deck on +v (front) and +u (right)
  const deckY = 0.012;
  const deckH = 0.026;
  const porchTopY = deckY + deckH;
  const porchRoofY = 0.012 + FLOOR_H * 0.94;
  // Front porch deck
  f.rbox(s, bu0 + 0.01, bv1 + 0.002, u1 - 0.005, v1 - 0.005, deckY, deckH, deckCol, { top: shade(deckCol, 1.08) });
  // Right wrap-around deck (stopping cleanly at bv1 + 0.002 so zero coplanar overlap with front deck)
  f.rbox(s, bu1 + 0.002, bv0 + 0.08, u1 - 0.005, bv1 + 0.002, deckY, deckH, deckCol, { top: shade(deckCol, 1.08) });
  // Front wooden porch steps
  const stepW = Math.min(0.14, (bu1 - bu0) * 0.34);
  f.box(s, 0.03, deckY, Math.min(hv - 0.044, v1 + 0.008), stepW, deckH * 0.55, 0.024, shade(deckCol, 0.92));

  // Wrap-around porch roof canopy (sloped slate fascia)
  f.rbox(s, bu0, bv1 + 0.002, u1, v1, porchRoofY, 0.022, slate, { top: shade(slate, 1.08) });
  f.rbox(s, bu1 + 0.002, bv0 + 0.075, u1, bv1 + 0.002, porchRoofY, 0.022, slate, { top: shade(slate, 1.08) });

  // White porch columns & low spindle railing
  const colH = porchRoofY - porchTopY;
  detail(f, () => {
    const pv = v1 - 0.016;
    const puR = u1 - 0.016;
    const frontCols = [bu0 + 0.025, (bu0 + u1) * 0.5, puR];
    for (const cu of frontCols) {
      f.box(s, cu, porchTopY, pv, 0.014, colH, 0.014, trim);
    }
    f.box(s, puR, porchTopY, bv0 + 0.10, 0.014, colH, 0.014, trim);
    f.box(s, puR, porchTopY, (bv0 + 0.10 + pv) * 0.5, 0.014, colH, 0.014, trim);
    // Low porch rail bars
    f.rbox(s, bu0 + 0.025, pv - 0.005, 0.03 - stepW * 0.55, pv + 0.005, porchTopY + 0.026, 0.008, trim);
    f.rbox(s, 0.03 + stepW * 0.55, pv - 0.005, puR, pv + 0.005, porchTopY + 0.026, 0.008, trim);
    f.rbox(s, puR - 0.005, bv0 + 0.10, puR + 0.005, pv - 0.008, porchTopY + 0.026, 0.008, trim);
  });

  // Guaranteed warm porch lantern when powered
  if (on) {
    f.box(f.b.e, 0.03, porchRoofY - 0.018, bv1 + 0.016, 0.018, 0.018, 0.016, WARM_LIT, { e: 0.92 });
  }

  // Iconic Ditmas Park octagonal corner turret with conical slate roof (strictly within lot bounds)
  const tr = Math.min(0.075, Math.min(w, d) * 0.10);
  const tu = Math.max(-hu + 0.036 + tr * 1.14, bu0 + 0.015);
  const tv = Math.min(hv - 0.036 - tr * 1.14, bv1 - 0.015);
  cornerTurret(f, tu, tv, 0.012, yTop - 0.012 + 0.045, tr, shade(clap, 1.03), trim, slate, boarded ? 0 : lit, seed + 17, true);

  // Steep Victorian gabled slate roof & brick chimney
  const roofTop = pitchedRoof(f, bu0, bv0, bu1, bv1, yTop, 0.155, slate, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.02,
    lit: boarded ? 0 : lit,
    seed: seed + 3,
    trim,
    gableWall: shade(clap, 0.94),
  });
  detail(f, () => {
    chimneyStack(f, bu1 - Math.min(0.11, (bu1 - bu0) * 0.24), bv0 + 0.10, roofTop - 0.06, 0.075, brick);
  });
  nycKerb(lot);
}

/**
 * 2. Bronx Limestone Rowhouse:
 * Pale rusticated limestone bay front, arched stoop stairs, projecting stone cornice parapet,
 * and warm red-brick side & rear walls.
 */
export function buildNycBronxRowhouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const limestone = wc(BRONX_LIMESTONE);
  const stoneTrim = wc(shade(BRONX_LIMESTONE, 1.06));
  const brick = wc(BRONX_BRICK);
  const roof = wc(rgb('#9d958a'));

  safePad(f, hu, hv, wc(P.concrete[1]), 0.01);

  const floors = clampFloorCount(lot, 2, 3);
  const stoopD = Math.min(0.12, d * 0.18);
  const bv1 = v1 - stoopD;
  const splitV = bv1 - Math.min(0.12, (bv1 - v0) * 0.22);

  // Rear & side warm brick body (blind front seam + 0.002 y-step so plinth/fascia never coplanar-overlap limestone front block)
  windowedBlock(
    f,
    u0 + 0.008,
    v0,
    u1 - 0.008,
    splitV,
    0.015,
    floors,
    { wall: brick, trim: limestone, roof, lit, boarded, parapet: true, cornice: false, entrance: false, blind: [0] },
    seed + 5
  );

  // Front pale rusticated limestone facade block (slightly wider by 0.008 so side seams never coplanar-overlap)
  const yFront = windowedBlock(
    f,
    u0,
    splitV,
    u1,
    bv1,
    0.012,
    floors,
    { wall: limestone, trim: stoneTrim, roof, lit, boarded, parapet: false, cornice: false, entrance: false, clutter: false, blind: [2] },
    seed
  );

  // Rusticated stone base course along front (sits cleanly above windowedBlock plinth)
  plinth(f, u0, splitV + 0.004, u1, bv1, 0.012 + 0.030, FLOOR_H * 0.42 - 0.030, shade(limestone, 0.88), 0.008);

  // Projecting polygonal limestone window bay on the left half of front facade
  const bayW = Math.min(0.32, w * 0.42);
  const bayD = Math.min(0.068, hv - bv1 - 0.044);
  if (bayD >= 0.025) {
    bayStack(
      f,
      u0 + bayW * 0.56,
      bv1,
      0.012 + FLOOR_H * 0.44,
      Math.max(1, floors - 1),
      FLOOR_H,
      bayW,
      bayD,
      shade(limestone, 1.03),
      stoneTrim,
      shade(limestone, 0.82),
      boarded ? 0 : lit,
      seed + 23,
      0
    );
  }

  // Arched limestone stoop entrance & stepped sandstone stairs on the right half
  const su = u1 - Math.min(0.18, w * 0.24);
  const sw = Math.min(0.18, w * 0.26);
  const stairDepth = Math.min(0.105, hv - bv1 - 0.036);
  // 3 stepped stoop treads descending toward street (+v)
  const stoopH = FLOOR_H * 0.42;
  for (let st = 0; st < 3; st++) {
    const frac = (st + 1) / 3;
    const sv0 = bv1 + 0.002 + st * (stairDepth / 3);
    const sv1 = bv1 + 0.002 + (st + 1) * (stairDepth / 3);
    f.rbox(s, su - sw * 0.5, sv0, su + sw * 0.5, sv1, 0.012, stoopH * (1 - frac * 0.65), shade(limestone, 0.90 + st * 0.02));
  }
  // Arched stone portal surround & recessed doorway + lit fanlight transom
  const doorY = 0.012 + stoopH;
  const doorH = FLOOR_H * 0.72;
  f.box(s, su - sw * 0.44, doorY, bv1 + 0.010, 0.022, doorH, 0.016, stoneTrim);
  f.box(s, su + sw * 0.44, doorY, bv1 + 0.010, 0.022, doorH, 0.016, stoneTrim);
  f.barrelV(s, su - sw * 0.50, su + sw * 0.50, bv1 + 0.002, bv1 + 0.022, doorY + doorH, sw * 0.22, stoneTrim, 6, 0, shade(stoneTrim, 0.9));
  f.face(s, su, bv1, 0, 1, -sw * 0.30, sw * 0.30, doorY, doorY + doorH * 0.76, wc(P.door), 0, 0.008);
  f.face(f.b.g, su, bv1, 0, 1, -sw * 0.26, sw * 0.26, doorY + doorH * 0.78, doorY + doorH * 0.98, dayGlassTint(P.winDay, WARM_LIT, on, 0.16), on ? 0.58 : 0, 0.009);

  // Projecting classical stone cornice & carved parapet crown along front block
  const cTop = cornice(f, u0, splitV + 0.004, u1, bv1, yFront + 0.003, stoneTrim, 0.024, 0.024);
  f.rbox(s, u0 - 0.004, bv1 - 0.022, u1 + 0.004, bv1 + 0.004, cTop + 0.001, 0.026, stoneTrim);

  detail(f, () => {
    // Wrought-iron stoop cheek rails
    for (const dir of [-1, 1]) {
      f.rbox(met, su + dir * (sw * 0.50) - 0.004, bv1 + 0.006, su + dir * (sw * 0.50) + 0.004, bv1 + stairDepth, 0.012 + stoopH * 0.55, 0.032, IRON_DARK);
    }
    if (!boarded) lampPost(f, Math.max(-hu + 0.055, u0 + 0.02), Math.min(hv - 0.055, v1 - 0.01), 0.01, 0.082, on);
  });
  nycKerb(lot);
}

/**
 * 3. Irish Brick Corner Tavern (NYC Corner Pub):
 * Forest-green painted timber ground storefront with glowing amber pub windows & gilt cornice,
 * warm red-brick upper stories & rooftop parapet.
 */
export function buildNycCornerPub(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const pubGreen = wc(PUB_GREEN);
  const gold = wc(PUB_GOLD);
  const brick = wc(PUB_BRICK);
  const trim = wc(P.limestone[1]);
  const roof = wc(rgb('#9d958a'));

  safePad(f, hu, hv, wc(P.concrete[1]), 0.01);

  const bu0 = u0 + 0.012;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.012;
  const bv1 = v1 - 0.016;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Ground-floor forest-green timber pub storefront
  const gH = FLOOR_H * 1.48;
  f.rbox(s, bu0, bv0, bu1, bv1, 0.012, gH, pubGreen);
  // Dark kickplate base plinth
  plinth(f, bu0, bv0, bu1, bv1, 0.012, 0.032, shade(pubGreen, 0.65), 0.008);

  // Glowing amber pub windows wrapping street front (+v) and corner (+u)
  const winY0 = 0.012 + 0.038;
  const winY1 = 0.012 + gH - 0.032;
  const winBat = f.b.g;
  const winCol = dayGlassTint(rgb('#243832'), AMBER_LIT, on, 0.16);
  const winE = on ? 0.58 : 0;
  const frontBays = Math.max(2, Math.min(4, Math.round(bw / 0.24)));
  for (let i = 0; i < frontBays; i++) {
    const t0 = -bw * 0.45 + (i / frontBays) * (bw * 0.90) + 0.014;
    const t1 = -bw * 0.45 + ((i + 1) / frontBays) * (bw * 0.90) - 0.014;
    if (t1 > t0 + 0.02) {
      f.face(winBat, (bu0 + bu1) * 0.5, bv1, 0, 1, t0, t1, winY0, winY1, winCol, winE, 0.007);
    }
  }
  const sideBays = Math.max(2, Math.min(4, Math.round(bd / 0.24)));
  for (let i = 0; i < sideBays; i++) {
    const t0 = -bd * 0.45 + (i / sideBays) * (bd * 0.90) + 0.014;
    const t1 = -bd * 0.45 + ((i + 1) / sideBays) * (bd * 0.90) - 0.014;
    if (t1 > t0 + 0.02) {
      f.face(winBat, bu1, (bv0 + bv1) * 0.5, 1, 0, t0, t1, winY0, winY1, winCol, winE, 0.007);
    }
  }

  // Timber pub fascia cornice & gilt-gold molding band
  const cY = 0.012 + gH;
  f.rbox(s, bu0 - 0.012, bv0 - 0.012, bu1 + 0.012, bv1 + 0.012, cY, 0.022, shade(pubGreen, 0.85));
  f.rbox(met, bu0 - 0.016, bv0 - 0.016, bu1 + 0.016, bv1 + 0.016, cY + 0.022, 0.012, gold);
  // Subtle illuminated gilt tavern sign strip on +v
  if (on) {
    f.box(f.b.e, 0, cY + 0.006, bv1 + 0.016, Math.min(0.42, bw * 0.60), 0.012, 0.006, WARM_LIT, { e: 0.92 });
  }

  // Classic dark-green fabric awning over front entrance (stays strictly inside hv - 0.035)
  const awDepth = Math.min(0.034, hv - bv1 - 0.038);
  if (awDepth >= 0.018 && !boarded) {
    awning(f, 0, bu0 + 0.03, bu1 - 0.03, bv1, cY - 0.022, awDepth, shade(pubGreen, 1.15), 0.018);
  }

  // Red-brick upper apartments (1..2 floors) seated cleanly above the gilt pub cornice
  const upperFl = clampFloorCount(lot, 1, 2);
  const yTop = windowedBlock(
    f,
    bu0 + 0.002,
    bv0 + 0.002,
    bu1 - 0.002,
    bv1 - 0.002,
    cY + 0.036,
    upperFl,
    { wall: brick, trim, roof, lit, boarded, parapet: true, entrance: false },
    seed + 9
  );

  // Rooftop stair bulkhead & brick chimney
  f.rbox(s, bu0 + 0.05, bv0 + 0.05, bu0 + Math.min(0.24, w * 0.32), bv0 + Math.min(0.22, d * 0.30), yTop + 0.004, 0.062, shade(brick, 0.88), { top: roof });
  detail(f, () => {
    chimneyStack(f, bu1 - Math.min(0.11, w * 0.16), bv0 + 0.09, yTop + 0.004, 0.08, brick);
    if (!boarded) lampPost(f, Math.min(hu - 0.05, u1 - 0.005), Math.min(hv - 0.05, v1 - 0.005), 0.01, 0.085, on);
  });
  fireEscape(f, { side: 0, plane: bv1, half: (bu1 - bu0) / 2 }, bu1 - 0.14, 0.03, yTop, FLOOR_H);
  fireEscape(f, { side: 1, plane: bu1, half: (bv1 - bv0) / 2 }, 0.05, 0.03, yTop, FLOOR_H);
}

/**
 * 4. Red-Brick Art Deco Corner Garage & Deli:
 * Terracotta chevron parapet crown, wide dark-frame ground storefront & garage bays,
 * cream geometric pier accents, and a lit corner marquee sign.
 */
export function buildNycAutoGarage(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const brick = wc(GARAGE_BRICK);
  const terra = wc(GARAGE_TERRA);
  const cream = wc(GARAGE_CREAM);
  const frameCol = wc(IRON_DARK);
  const roof = wc(rgb('#b1a898'));

  safePad(f, hu, hv, wc(P.concrete[0]), 0.01);

  const bu0 = u0 + 0.012;
  const bu1 = u1 - 0.016;
  const bv0 = v0 + 0.012;
  const bv1 = v1 - 0.018;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Main 1.5–2 story sturdy brick corner garage & deli block
  const floors = lot.w >= 2 || lot.h >= 2 ? 2 : 1;
  const bodyH = floors === 2 ? FLOOR_H * 2.25 : FLOOR_H * 1.65;
  f.rbox(s, bu0, bv0, bu1, bv1, 0.012, bodyH, brick, { top: roof });
  const yRoof = 0.012 + bodyH;

  // Wide dark-steel-frame ground storefront & service bays on +v and +u
  const bayH = FLOOR_H * 1.12;
  const bayY0 = 0.012 + 0.012;
  const winBat = f.b.g;
  const winCol = dayGlassTint(rgb('#2c3642'), WARM_LIT, on, 0.16);
  const deliWinCol = dayGlassTint(P.winDay, AMBER_LIT, on, 0.16);
  const winE = on ? 0.58 : 0;

  // Front bays (+v): wide garage bay on left + deli storefront on right
  const frontSpan = bw * 0.84;
  f.face(met, 0, bv1, 0, 1, -frontSpan * 0.5, -0.025, bayY0, bayY0 + bayH, frameCol, 0, 0.006);
  f.face(winBat, 0, bv1, 0, 1, -frontSpan * 0.46, -0.04, bayY0 + bayH * 0.52, bayY0 + bayH * 0.90, winCol, winE, 0.009);
  f.face(met, 0, bv1, 0, 1, 0.025, frontSpan * 0.5, bayY0, bayY0 + bayH, frameCol, 0, 0.006);
  f.face(winBat, 0, bv1, 0, 1, 0.04, frontSpan * 0.46, bayY0 + 0.016, bayY0 + bayH * 0.88, deliWinCol, winE, 0.009);

  // Side deli / garage windows on +u
  f.face(met, bu1, 0, 1, 0, -bd * 0.38, bd * 0.38, bayY0, bayY0 + bayH * 0.92, frameCol, 0, 0.006);
  f.face(winBat, bu1, 0, 1, 0, -bd * 0.34, bd * 0.34, bayY0 + 0.02, bayY0 + bayH * 0.84, winCol, winE, 0.009);

  if (floors === 2) {
    windowRows(f, bu0, bv0, bu1, bv1, 0, [0.012 + FLOOR_H * 1.42], seed, { lit, wFrac: 0.64, winH: FLOOR_H * 0.52, sill: cream });
    windowRows(f, bu0, bv0, bu1, bv1, 1, [0.012 + FLOOR_H * 1.42], seed + 7, { lit, wFrac: 0.64, winH: FLOOR_H * 0.52, sill: cream });
  }

  // Cream Art Deco geometric corner & mid piers proud of brick
  const pierW = 0.036;
  const pierH = bodyH + 0.026;
  for (const pu of [bu0 + 0.012, 0, bu1 - 0.012]) {
    f.box(s, pu, 0.012, bv1 + 0.008, pierW, pierH, 0.014, cream);
  }
  f.box(s, bu1 + 0.008, 0.012, bv0 + 0.014, 0.014, pierH, pierW, cream);
  f.box(s, bu1 + 0.008, 0.012, bv1 - 0.014, 0.014, pierH, pierW, cream);

  // Stepped terracotta & cream Art Deco chevron parapet crown
  f.rbox(s, bu0 - 0.008, bv0 - 0.008, bu1 + 0.008, bv1 + 0.008, yRoof + 0.002, 0.022, terra);
  // Front stepped Art Deco chevron crest
  f.rbox(s, -bw * 0.34, bv1 - 0.024, bw * 0.34, bv1 + 0.010, yRoof + 0.024, 0.038, brick);
  f.rbox(s, -bw * 0.22, bv1 - 0.022, bw * 0.22, bv1 + 0.012, yRoof + 0.062, 0.028, terra);
  f.rbox(s, -bw * 0.14, bv1 - 0.020, bw * 0.14, bv1 + 0.014, yRoof + 0.090, 0.018, cream);
  // Decorative cream chevron band on front crest
  f.box(s, 0, yRoof + 0.038, bv1 + 0.014, bw * 0.56, 0.012, 0.006, cream);

  // Lit corner marquee sign box on +v (strictly inside hv - 0.035)
  const marqW = Math.min(0.44, bw * 0.58);
  const marqY = bayY0 + bayH + 0.016;
  const marqV = Math.min(hv - 0.048, bv1 + 0.022);
  f.box(met, 0, marqY, marqV, marqW, 0.036, 0.024, frameCol);
  if (on) {
    f.box(f.b.e, 0, marqY + 0.006, marqV + 0.013, marqW - 0.024, 0.024, 0.004, AMBER_LIT, { e: 0.92 });
  }

  // Rooftop condenser
  detail(f, () => {
    f.box(s, bu0 + w * 0.22, yRoof + 0.024, bv0 + d * 0.24, 0.09, 0.042, 0.08, wc(P.hvac));
    if (!boarded) lampPost(f, Math.min(hu - 0.05, u1 - 0.005), Math.min(hv - 0.05, v1 - 0.005), 0.01, 0.08, on);
  });
  yellowCab(f, -w * 0.22, 0.01, lot.hv - 0.042);
  yellowCab(f, w * 0.26, 0.01, lot.hv - 0.042);
}

// ================================================================== MEDIUM DENSITY (D2)

/**
 * 5. Upper West Side Château (The Dakota):
 * Buff-brick & terracotta apartment block, 4 corner bartizan turrets, steep mansard slate roof
 * with dormers, stone balustrades & verdigris copper cresting.
 */
export function buildNycDakotaMansion(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const buff = wc(DAKOTA_BUFF);
  const terra = wc(DAKOTA_TERRA);
  const stone = wc(P.limestone[1]);
  const slate = wc(rgb('#3c4752'));
  const copper = wc(rgb('#5c9684'));

  safePad(f, hu, hv, wc(P.concrete[2]), 0.01);

  const ins = Math.min(0.036, Math.min(w, d) * 0.05);
  const bu0 = u0 + ins;
  const bu1 = u1 - ins;
  const bv0 = v0 + ins;
  const bv1 = v1 - ins;
  const bw = bu1 - bu0;

  const floors = Math.max(3, Math.min(5, Math.round(3.9 * Math.min(1.35, heightScale))));
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    floors,
    { wall: buff, trim: terra, roof: slate, lit, boarded, parapet: false, cornice: false, entrance: false, clutter: false, piers: true },
    seed
  );

  // Carved terracotta horizontal belt courses
  plinth(f, bu0, bv0, bu1, bv1, 0.012, FLOOR_H * 0.92, stone, 0.010);
  if (floors >= 4) {
    plinth(f, bu0, bv0, bu1, bv1, 0.012 + Math.floor(floors * 0.55) * FLOOR_H, 0.018, terra, 0.012);
  }

  // Grand arched porte-cochère entry portal on +v
  const archW = Math.min(0.22, bw * 0.28);
  const archH = FLOOR_H * 0.85;
  f.box(s, -archW * 0.52, 0.012, bv1 + 0.014, 0.026, archH, 0.022, stone);
  f.box(s, archW * 0.52, 0.012, bv1 + 0.014, 0.026, archH, 0.022, stone);
  f.barrelV(s, -archW * 0.62, archW * 0.62, bv1 + 0.002, bv1 + 0.026, 0.012 + archH, archW * 0.22, stone, 6, 0, shade(stone, 0.88));
  f.face(f.b.g, 0, bv1, 0, 1, -archW * 0.34, archW * 0.34, 0.018, 0.012 + archH * 0.9, dayGlassTint(P.door, AMBER_LIT, on, 0.16), on ? 0.58 : 0, 0.012);

  // Four iconic corner bartizan turrets (strictly clamped within lot bounds)
  const tr = Math.min(0.062, Math.min(w, d) * 0.072);
  const maxTU = hu - 0.036 - tr * 1.14;
  const maxTV = hv - 0.036 - tr * 1.14;
  const tuPos = Math.min(maxTU, bu1 - 0.01);
  const tvPos = Math.min(maxTV, bv1 - 0.01);
  const turretY0 = 0.012 + FLOOR_H * 1.2;
  const turretH = yTop - turretY0 + 0.055;
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      cornerTurret(f, su * tuPos, sv * tvPos, turretY0, turretH, tr, shade(buff, 1.03), terra, slate, boarded ? 0 : lit, seed + (su + 2) * 7 + sv * 3, true);
    }
  }

  // Ornate projecting terracotta cornice + stone rooftop balustrade + steep Château mansard roof
  const cTop = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.003, terra, 0.024, 0.024);
  const mansTop = mansard(f, bu0 + 0.006, bv0 + 0.006, bu1 - 0.006, bv1 - 0.006, cTop + 0.002, 0.145, slate, boarded ? 0 : lit, seed + 19);
  // Central Renaissance front roof gable & copper ridge cresting
  f.prismU(s, -bw * 0.22, bw * 0.22, bv1 - 0.08, bv1 - 0.012, cTop + 0.004, 0.135, shade(terra, 1.04), buff);
  f.box(met, 0, mansTop + 0.003, 0, Math.max(0.14, bw * 0.52), 0.020, 0.016, copper);

  detail(f, () => {
    if (!boarded) {
      lampPost(f, -Math.min(hu - 0.055, bu1 - 0.04), Math.min(hv - 0.055, v1 - 0.005), 0.01, 0.085, on);
      lampPost(f, Math.min(hu - 0.055, bu1 - 0.04), Math.min(hv - 0.055, v1 - 0.005), 0.01, 0.085, on);
    }
  });
  nycKerb(lot);
}

/**
 * 6. Chelsea Brick Gallery Loft:
 * Warm industrial red-brick loft with tall gridded studio windows, dark cast-iron ground
 * gallery piers, rooftop cedar water tank & elevator bulkhead.
 */
export function buildNycChelseaBrick(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const brick = wc(CHELSEA_BRICK);
  const iron = wc(IRON_DARK);
  const stone = wc(P.limestone[2]);
  const roof = wc(rgb('#9d958a'));

  safePad(f, hu, hv, wc(P.concrete[1]), 0.01);

  const bu0 = u0 + 0.01;
  const bu1 = u1 - 0.01;
  const bv0 = v0 + 0.01;
  const bv1 = v1 - 0.016;
  const bw = bu1 - bu0;

  // Ground-floor dark cast-iron gallery storefront base
  const gH = FLOOR_H * 1.40;
  f.rbox(s, bu0, bv0, bu1, bv1, 0.012, gH, iron);
  // Tall glowing gallery windows between cast-iron piers on +v and +u
  const galBays = Math.max(2, Math.min(5, Math.round(bw / 0.22)));
  const galBat = f.b.g;
  const galCol = dayGlassTint(rgb('#3a4c5c'), WARM_LIT, on, 0.16);
  for (let i = 0; i < galBays; i++) {
    const t0 = -bw * 0.46 + (i / galBays) * (bw * 0.92) + 0.014;
    const t1 = -bw * 0.46 + ((i + 1) / galBays) * (bw * 0.92) - 0.014;
    if (t1 > t0 + 0.02) {
      f.face(galBat, 0, bv1, 0, 1, t0, t1, 0.036, 0.012 + gH - 0.024, galCol, on ? 0.58 : 0, 0.007);
    }
  }
  f.face(galBat, bu1, 0, 1, 0, -(bv1 - bv0) * 0.40, (bv1 - bv0) * 0.40, 0.036, 0.012 + gH - 0.024, galCol, on ? 0.58 : 0, 0.007);
  // Heavy riveted cast-iron lintel cornice
  const gTop = 0.012 + gH;
  f.rbox(met, bu0 - 0.012, bv0 - 0.012, bu1 + 0.012, bv1 + 0.012, gTop, 0.022, shade(iron, 1.15));

  // Upper red-brick studio loft stories with gridded industrial windows & brick piers
  const upperFl = Math.max(2, Math.min(5, Math.round(2.9 * Math.min(1.35, heightScale))));
  const yTop = windowedBlock(
    f,
    bu0 + 0.002,
    bv0 + 0.002,
    bu1 - 0.002,
    bv1 - 0.002,
    gTop + 0.024,
    upperFl,
    { wall: brick, trim: stone, roof, lit, boarded, parapet: true, entrance: false, piers: true, wFrac: 0.72, winH: FLOOR_H * 0.68 },
    seed + 11
  );

  // Rooftop brick elevator bulkhead + iconic NYC cedar water tank (in lodFar so skyline silhouette stays!)
  f.rbox(s, bu0 + w * 0.08, bv0 + d * 0.08, bu0 + w * 0.42, bv0 + d * 0.42, yTop + 0.004, 0.095, shade(brick, 0.88), { top: roof });
  waterTank(f, bu1 - w * 0.24, bv0 + d * 0.24, yTop + 0.004, Math.min(1.15, Math.max(0.8, Math.min(w, d) * 0.85)));

  detail(f, () => {
    // Sleek steel gallery entrance canopy
    const canD = Math.min(0.034, hv - bv1 - 0.038);
    if (canD >= 0.018) {
      f.rbox(met, -bw * 0.26, bv1 + 0.002, bw * 0.26, bv1 + canD, gTop - 0.014, 0.012, iron);
    }
    if (!boarded) lampPost(f, Math.min(hu - 0.05, u1 - 0.008), Math.min(hv - 0.05, v1 - 0.008), 0.01, 0.085, on);
  });
  fireEscape(f, { side: 0, plane: bv1, half: (bu1 - bu0) / 2 }, bu1 - 0.15, 0.012, yTop, FLOOR_H);
}

/**
 * 7. Grand Concourse Art Deco Apartment (The Bronx):
 * Cream & ochre brick twin wings with rounded Deco corners framing a recessed front entry court,
 * crisp horizontal speed-line bands, and a setback penthouse.
 */
export function buildNycArtDecoApt(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const cream = wc(CONCOURSE_CREAM);
  const ochre = wc(CONCOURSE_OCHRE);
  const terra = wc(rgb('#b56847'));
  const roof = wc(rgb('#b1a898'));

  safePad(f, hu, hv, wc(P.concrete[1]), 0.01);

  const bu0 = u0 + 0.012;
  const bu1 = u1 - 0.012;
  const bv0 = v0 + 0.012;
  const bv1 = v1 - 0.012;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  const floors = Math.max(3, Math.min(5, Math.round(4.0 * Math.min(1.35, heightScale))));
  const wingW = bw * 0.34;
  const courtD = bd * 0.34;
  const vCourt = bv1 - courtD;
  const uL1 = bu0 + wingW;
  const uR0 = bu1 - wingW;

  // Left and right flanking apartment wings (extending forward to bv1)
  const yL = windowedBlock(
    f,
    bu0,
    bv0,
    uL1,
    bv1,
    0.012,
    floors,
    { wall: cream, trim: ochre, roof, lit, boarded, parapet: true, cornice: false, bands: false, entrance: false, clutter: false },
    seed + 3
  );
  windowedBlock(
    f,
    uR0,
    bv0,
    bu1,
    bv1,
    0.012,
    floors,
    { wall: cream, trim: ochre, roof, lit, boarded, parapet: true, cornice: false, bands: false, entrance: false, clutter: false },
    seed + 13
  );

  // Recessed central spine framing the front entry courtyard (offset y +0.003 & back face +0.006 so zero coplanar overlap!)
  const yMid = windowedBlock(
    f,
    uL1,
    bv0 + 0.006,
    uR0,
    vCourt,
    0.015,
    floors,
    { wall: shade(cream, 0.97), trim: terra, roof, lit, boarded, parapet: true, cornice: false, bands: false, entrance: false, clutter: false, blind: [1, 3] },
    seed + 23
  );

  // Rounded Deco corner drums on the outer front corners + horizontal speed-line bands!
  const cr = Math.min(0.048, wingW * 0.24);
  const drumH = yL - 0.012 + 0.020;
  for (const cu of [bu0 + cr * 0.85, bu1 - cr * 0.85]) {
    f.cyl(s, cu, 0.012, bv1 - cr * 0.85, cr, drumH, shade(cream, 1.03), 8, cr, shade(cream, 0.95));
  }

  // Horizontal Art Deco ochre/terracotta speed-line bands wrapping wings
  for (let fl = 1; fl <= floors; fl += 2) {
    const by = 0.012 + fl * FLOOR_H - 0.004;
    if (by < yL - 0.016) {
      f.rbox(s, bu0 - 0.010, bv0 - 0.010, uL1 + 0.008, bv1 + 0.010, by, 0.014, terra);
      f.rbox(s, uR0 - 0.008, bv0 - 0.010, bu1 + 0.010, bv1 + 0.010, by, 0.014, terra);
    }
  }

  // Front recessed courtyard stone paving, Art Deco fluted lobby portal & glazed lobby doors
  f.rbox(s, uL1 + 0.006, vCourt + 0.002, uR0 - 0.006, bv1 - 0.01, 0.012, 0.008, wc(P.paving));
  const lobW = Math.max(0.08, (uR0 - uL1) * 0.62);
  f.box(s, 0, 0.020, vCourt + 0.012, lobW, FLOOR_H * 1.05, 0.020, ochre);
  f.box(f.b.g, 0, 0.026, vCourt + 0.024, lobW * 0.72, FLOOR_H * 0.72, 0.006, dayGlassTint(P.winDay, WARM_LIT, on, 0.16), {
    e: on ? 0.58 : 0,
  });

  // Setback Art Deco rooftop penthouse centered over rear spine
  const penH = FLOOR_H * 1.10;
  const pu0 = bu0 + bw * 0.18;
  const pu1 = bu1 - bw * 0.18;
  const pv0 = bv0 + bd * 0.14;
  const pv1 = Math.max(pv0 + 0.12, vCourt - 0.01);
  f.rbox(s, pu0, pv0, pu1, pv1, Math.max(yL, yMid) + 0.018, penH, shade(cream, 1.04), { top: roof });
  f.rbox(s, pu0 - 0.008, pv0 - 0.008, pu1 + 0.008, pv1 + 0.008, Math.max(yL, yMid) + 0.018 + penH - 0.018, 0.014, terra);
  f.face(
    f.b.g,
    0,
    pv1,
    0,
    1,
    -(pu1 - pu0) * 0.36,
    (pu1 - pu0) * 0.36,
    Math.max(yL, yMid) + 0.036,
    Math.max(yL, yMid) + 0.018 + penH - 0.024,
    dayGlassTint(P.winDay, WARM_LIT, on, 0.16),
    on ? 0.58 : 0,
    0.005
  );
}

/**
 * 8. TriBeCa Cast-Iron Arcade Loft:
 * Wide stone-and-iron arched ground colonnade, crisp vertical pilasters, bold projecting cornice
 * & dark slate mansard attic.
 */
export function buildNycTribecaCastIron(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const iron = wc(TRIBECA_IRON);
  const trim = wc(shade(TRIBECA_IRON, 0.88));
  const stone = wc(P.limestone[1]);
  const slate = wc(rgb('#3e4854'));

  safePad(f, hu, hv, wc(P.concrete[1]), 0.01);

  const bu0 = u0 + 0.012;
  const bu1 = u1 - 0.012;
  const bv0 = v0 + 0.012;
  const bv1 = v1 - 0.012;
  const bw = bu1 - bu0;

  // Ground-floor recessed storefront behind a projecting TriBeCa cast-iron arched colonnade!
  const arcD = Math.min(0.068, d * 0.10);
  const gH = FLOOR_H * 1.35;
  f.rbox(s, bu0, bv0, bu1, bv1 - arcD, 0.012, gH + 0.026, stone);
  // Warm storefront windows recessed behind the arcade
  f.face(f.b.g, 0, bv1 - arcD, 0, 1, -bw * 0.44, bw * 0.44, 0.036, 0.012 + gH - 0.020, dayGlassTint(P.shop, WARM_LIT, on, 0.16), on ? 0.58 : 0, 0.005);
  // Cast-iron ground colonnade piers + arch spandrels + entablature slab
  const nArc = Math.max(3, Math.min(6, Math.round(bw / 0.22)));
  const gTop = arcadeFront(f, bu0, bu1, bv1 - arcD, 0.012, gH, arcD, nArc, iron, trim);

  // Upper cast-iron loft stories flush over the arcade entablature
  const upperFl = Math.max(2, Math.min(5, Math.round(2.9 * Math.min(1.35, heightScale))));
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    gTop + 0.003,
    upperFl,
    { wall: iron, trim, roof: slate, lit, boarded, parapet: false, cornice: false, entrance: false, clutter: false, piers: true, wFrac: 0.68 },
    seed + 19
  );

  // Crisp cast-iron horizontal entablatures per floor
  for (let fl = 1; fl < upperFl; fl++) {
    plinth(f, bu0, bv0, bu1, bv1, gTop + 0.003 + fl * FLOOR_H - 0.005, 0.012, trim, 0.011);
  }

  // Bold projecting Italianate cast-iron cornice + steep dark slate mansard attic
  const cTop = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.003, iron, 0.026, 0.026);
  mansard(f, bu0 + 0.006, bv0 + 0.006, bu1 - 0.006, bv1 - 0.006, cTop + 0.002, 0.105, slate, boarded ? 0 : lit, seed + 29);

  detail(f, () => {
    if (!boarded) lampPost(f, Math.min(hu - 0.05, u1 - 0.006), Math.min(hv - 0.05, v1 - 0.006), 0.01, 0.085, on);
  });
  nycKerb(lot);
}

/**
 * 9. Harlem Renaissance Limestone Block (Strivers' Row / Sugar Hill):
 * Ochre brick with carved cream limestone belt courses, twin projecting polygonal window bays,
 * arched entry portal, and ornate rooftop cornice.
 */
export function buildNycHarlemRenaissance(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const ochre = wc(HARLEM_OCHRE);
  const stone = wc(HARLEM_STONE);
  const stoneHi = wc(shade(HARLEM_STONE, 1.05));
  const roof = wc(rgb('#9d958a'));

  safePad(f, hu, hv, wc(P.concrete[1]), 0.01);

  const bayD = Math.min(0.062, d * 0.09);
  const bu0 = u0 + 0.01;
  const bu1 = u1 - 0.01;
  const bv0 = v0 + 0.01;
  const bv1 = v1 - bayD - 0.014;
  const bw = bu1 - bu0;

  // Rusticated cream limestone ground floor
  const gH = FLOOR_H * 1.35;
  f.rbox(s, bu0, bv0, bu1, bv1, 0.012, gH, stone);
  windowRows(f, bu0, bv0, bu1, bv1, 0, [0.042], seed + 2, { lit, bays: Math.max(2, Math.round(bw / 0.22)), wFrac: 0.56, winH: FLOOR_H * 0.65 });
  windowRows(f, bu0, bv0, bu1, bv1, 1, [0.042], seed + 4, { lit, bays: Math.max(2, Math.round((bv1 - bv0) / 0.22)), wFrac: 0.56, winH: FLOOR_H * 0.65 });
  // Central arched limestone lobby portal
  const pw = Math.min(0.18, bw * 0.24);
  f.box(s, 0, 0.012, bv1 + 0.012, pw + 0.04, gH - 0.018, 0.018, stoneHi);
  f.face(f.b.g, 0, bv1, 0, 1, -pw * 0.36, pw * 0.36, 0.022, gH - 0.022, dayGlassTint(P.door, WARM_LIT, on, 0.16), on ? 0.58 : 0, 0.023);

  // Carved limestone first-floor belt course
  const gTop = 0.012 + gH;
  plinth(f, bu0, bv0, bu1, bv1, gTop, 0.022, stoneHi, 0.014);

  // Upper ochre-brick apartment block
  const upperFl = Math.max(2, Math.min(4, Math.round(3.1 * Math.min(1.35, heightScale))));
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    gTop + 0.024,
    upperFl,
    { wall: ochre, trim: stone, roof, lit, boarded, parapet: false, cornice: false, entrance: false, clutter: false },
    seed + 15
  );

  // Mid-height carved limestone belt course
  if (upperFl >= 3) {
    plinth(f, bu0, bv0, bu1, bv1, gTop + 0.024 + Math.floor(upperFl * 0.5) * FLOOR_H, 0.016, stoneHi, 0.014);
  }

  // Twin projecting polygonal limestone-trimmed window bays flanking the central portal
  const bayW = Math.min(0.24, bw * 0.28);
  const bayOffset = bw * 0.29;
  for (const dir of [-1, 1]) {
    bayStack(
      f,
      dir * bayOffset,
      bv1,
      gTop + 0.026,
      upperFl,
      FLOOR_H,
      bayW,
      bayD,
      shade(ochre, 1.04),
      stoneHi,
      shade(stone, 0.86),
      boarded ? 0 : lit,
      seed + (dir > 0 ? 31 : 37),
      0
    );
  }

  // Ornate projecting limestone rooftop cornice & carved parapet
  const cTop = cornice(f, bu0, bv0, bu1, bv1, yTop + 0.003, stoneHi, 0.026, 0.028);
  f.rbox(s, bu0 - 0.004, bv0 - 0.004, bu1 + 0.004, bv1 + 0.004, cTop + 0.001, 0.024, stone, { top: roof });
  // Rooftop stair bulkhead
  f.rbox(s, bu0 + w * 0.14, bv0 + d * 0.14, bu0 + w * 0.42, bv0 + d * 0.40, cTop + 0.026, 0.056, shade(ochre, 0.90), { top: roof });
  nycRoof(f, bu0, bv0, bu1, bv1, cTop, seed, wc(rgb('#8a817a')));
}

/**
 * 10. Meatpacking Glass-over-Brick Overbuild:
 * Historic dark red-brick 3-story warehouse base topped by a crisp recessed shadow-gap terrace
 * and cantilevered modern glass & matte black-steel studio loft!
 */
export function buildNycMeatpackingStudio(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const met = f.b.m;

  const brick = wc(MEATPACK_BRICK);
  const steel = wc(rgb('#5f7186'));
  const glass = wc(MEATPACK_GLASS);
  const roof = wc(rgb('#9d958a'));

  safePad(f, hu, hv, wc(P.concrete[0]), 0.01);

  const bu0 = u0 + 0.012;
  const bu1 = u1 - 0.012;
  const bv0 = v0 + 0.012;
  const bv1 = v1 - 0.016;
  const bw = bu1 - bu0;

  // 1. Historic 2-story dark red-brick Meatpacking warehouse base
  const yBase = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    2,
    { wall: brick, trim: steel, roof, lit, boarded, parapet: true, cornice: false, shop: true, entrance: false, clutter: false, piers: true },
    seed
  );

  // Historic riveted iron Meatpacking sidewalk canopy along +v
  const canD = Math.min(0.036, hv - bv1 - 0.038);
  if (canD >= 0.016) {
    f.rbox(met, bu0 + 0.015, bv1 + 0.002, bu1 - 0.015, bv1 + canD, 0.012 + FLOOR_H * 1.25, 0.014, steel);
  }

  // 2. Crisp recessed glass & black-steel terrace reveal floor (shadow gap above the historic brickwork!)
  const revInsU = Math.min(0.10, w * 0.14);
  const revInsV = Math.min(0.10, d * 0.14);
  const revH = FLOOR_H * 0.72;
  const yRev0 = yBase + 0.018;
  const yRevTop = emitCurtainRingStack(
    f,
    () => rectRing(bu0 + revInsU, bv0 + revInsV, bu1 - revInsU, bv1 - revInsV),
    yRev0,
    revH,
    1,
    steel,
    boarded ? rgb('#242c34') : shade(glass, 0.82),
    COOL_LIT,
    on,
    seed + 7,
    steel
  );

  // 3. Dramatic cantilevered modern glass & matte black-steel studio loft stepping cleanly back out!
  // Kept strictly inside [-hu + 0.038, hu - 0.038] × [-hv + 0.038, hv - 0.038]
  const cu0 = Math.max(-hu + 0.042, bu0 - 0.008);
  const cu1 = Math.min(hu - 0.042, bu1 + 0.008);
  const cv0 = Math.max(-hv + 0.042, bv0 + 0.012);
  const cv1 = Math.min(hv - 0.042, bv1 + 0.010);
  const overH = Math.max(FLOOR_H * 1.28, FLOOR_H * 1.80 * Math.min(1.35, heightScale));

  // Crisp black-steel structural floor transfer slab beneath cantilever
  f.rbox(met, cu0, cv0, cu1, cv1, yRevTop + 0.002, 0.018, steel);
  const yOverTop = emitCurtainRingStack(
    f,
    () => rectRing(cu0 + 0.004, cv0 + 0.004, cu1 - 0.004, cv1 - 0.004),
    yRevTop + 0.020,
    overH,
    Math.max(2, Math.round(2.4 * Math.min(1.35, heightScale))),
    steel,
    boarded ? rgb('#252d36') : glass,
    WARM_LIT,
    on,
    seed + 19,
    steel
  );

  // Exposed exterior matte-black steel vertical structural columns proud of the glass overbuild
  const colY0 = yRevTop + 0.020;
  const colH = yOverTop - colY0;
  for (const cu of [cu0 + 0.01, 0, cu1 - 0.01]) {
    f.box(met, cu, colY0, cv1 + 0.004, 0.014, colH, 0.010, steel);
    f.box(met, cu, colY0, cv0 - 0.004, 0.014, colH, 0.010, steel);
  }
  // Crisp thin overhanging rooftop black-steel sun-shade pergola canopy
  f.rbox(met, cu0 - 0.004, cv0 - 0.004, cu1 + 0.004, cv1 + 0.004, yOverTop + 0.003, 0.016, shade(steel, 1.12));
  f.box(f.b.g, 0, yOverTop - 0.012, cv1 + 0.006, bw * 0.55, 0.010, 0.004, dayGlassTint(glass, COOL_LIT, on, 0.16), {
    e: on ? 0.92 : 0,
  });
  nycKerb(lot);
}

// ================================================================== HIGH DENSITY (D3 — AGE 3 SKYSCRAPERS)

/**
 * 11. Woolworth Building (233 Broadway, 1913 — Cass Gilbert, 241 m):
 * Neo-Gothic cream glazed-terracotta "Cathedral of Commerce" with U-shaped winged lower massing,
 * soaring central Gothic shaft with vertical terracotta ribs, corner pinnacles & tall green-copper spire!
 */
export function buildNycWoolworth(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const terra = wc(WOOLWORTH_TERRA);
  const terraHi = wc(shade(WOOLWORTH_TERRA, 1.05));
  const copper = wc(WOOLWORTH_COPPER);
  const glass = wc(WOOLWORTH_GLASS);
  const roof = wc(rgb('#9d958a'));

  safePad(f, hu, hv, wc(P.concrete[2]), 0.01);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  const bu0 = u0 + 0.01;
  const bu1 = u1 - 0.01;
  const bv0 = v0 + 0.01;
  const bv1 = v1 - 0.01;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // 1. Neo-Gothic U-shaped lower massing: broad front Broadway bar + 2 deep rear wings framing a light court
  const baseFloors = Math.max(4, Math.round(4.2 * heightScale));
  const splitV = bv0 + bd * 0.44;
  const wingW = bw * 0.31;

  // Front Broadway bar
  const yBase = windowedBlock(
    f,
    bu0,
    splitV,
    bu1,
    bv1,
    0.012,
    baseFloors,
    { wall: terra, trim: terraHi, roof, lit, boarded, parapet: true, cornice: false, office: true, piers: true, entrance: false, clutter: false, blind: [2] },
    seed
  );
  // Left & right rear wings (inset 0.005 on outer u edges so zero coplanar overlap with front bar sides)
  const wingFloors = Math.max(3, baseFloors - 1);
  const yWing = windowedBlock(
    f,
    bu0 + 0.005,
    bv0,
    bu0 + wingW,
    splitV,
    0.012,
    wingFloors,
    { wall: shade(terra, 0.98), trim: terraHi, roof: copper, lit, boarded, parapet: false, cornice: false, office: true, piers: true, entrance: false, clutter: false, blind: [0] },
    seed + 9
  );
  windowedBlock(
    f,
    bu1 - wingW,
    bv0,
    bu1 - 0.005,
    splitV,
    0.012,
    wingFloors,
    { wall: shade(terra, 0.98), trim: terraHi, roof: copper, lit, boarded, parapet: false, cornice: false, office: true, piers: true, entrance: false, clutter: false, blind: [0] },
    seed + 17
  );
  // Steep Neo-Gothic green-copper pitched roofs on the two rear wings
  pitchedRoof(f, bu0 + 0.008, bv0 + 0.004, bu0 + wingW - 0.004, splitV - 0.004, yWing + 0.003, 0.085, copper, { kind: 'gable', ridgeU: false, overhang: 0.008 });
  pitchedRoof(f, bu1 - wingW + 0.004, bv0 + 0.004, bu1 - 0.008, splitV - 0.004, yWing + 0.003, 0.085, copper, { kind: 'gable', ridgeU: false, overhang: 0.008 });

  // 2. Soaring central Neo-Gothic tower shaft centered on the Broadway front bar
  const tw = Math.min(bw * 0.44, bd * 0.46);
  const td = Math.min(bd * 0.44, bw * 0.46);
  const cv = Math.min(bv1 - td * 0.5 - 0.012, splitV + (bv1 - splitV) * 0.5);
  const shaftH = Math.max(0.75, 0.94 * heightScale);
  const yShaft0 = yBase + 0.018;
  const yShaftTop = emitCurtainRingStack(
    f,
    () => rectRing(-tw * 0.5, cv - td * 0.5, tw * 0.5, cv + td * 0.5),
    yShaft0,
    shaftH,
    Math.max(8, Math.round(9 * heightScale)),
    terra,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 31,
    terraHi
  );

  // Projecting vertical Gothic cream terracotta piers/ribs running up all 4 shaft faces!
  const ribW = Math.max(0.012, tw * 0.07);
  for (const frac of [-0.46, -0.16, 0.16, 0.46]) {
    f.box(s, frac * tw, yShaft0, cv + td * 0.5 + 0.007, ribW, shaftH, 0.012, terraHi);
    f.box(s, frac * tw, yShaft0, cv - td * 0.5 - 0.007, ribW, shaftH, 0.012, terraHi);
    f.box(s, tw * 0.5 + 0.007, yShaft0, cv + frac * td, 0.012, shaftH, ribW, terraHi);
    f.box(s, -tw * 0.5 - 0.007, yShaft0, cv + frac * td, 0.012, shaftH, ribW, terraHi);
  }

  // 3. Gothic setback belfry tier + 4 corner flying-buttress pinnacles
  const bw2 = tw * 0.78;
  const bd2 = td * 0.78;
  const belfryH = Math.max(0.14, 0.18 * heightScale);
  const yBel0 = yShaftTop + 0.003;
  const yBelTop = emitCurtainRingStack(
    f,
    () => rectRing(-bw2 * 0.5, cv - bd2 * 0.5, bw2 * 0.5, cv + bd2 * 0.5),
    yBel0,
    belfryH,
    3,
    terraHi,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 43,
    copper
  );

  // Four Gothic corner pinnacles flanking the pyramidal spire
  const pinR = Math.max(0.014, tw * 0.085);
  const pinH = belfryH * 1.15;
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      const pu = su * (tw * 0.44);
      const pv = cv + sv * (td * 0.44);
      f.cyl(s, pu, yShaftTop + 0.003, pv, pinR, pinH, terraHi, 4, pinR * 0.72);
      f.cyl(met, pu, yShaftTop + 0.003 + pinH, pv, pinR * 0.76, pinH * 0.75, copper, 4, 0.002);
    }
  }

  // 4. Unmistakable tall Neo-Gothic green-copper pyramidal spire & glowing Gothic crown lantern!
  const spireH = Math.max(0.28, 0.36 * heightScale);
  const ySpire0 = yBelTop + 0.002;
  const baseRing = rectRing(-bw2 * 0.48, cv - bd2 * 0.48, bw2 * 0.48, cv + bd2 * 0.48);
  const midRing = rectRing(-bw2 * 0.24, cv - bd2 * 0.24, bw2 * 0.24, cv + bd2 * 0.24);
  const tipRing = rectRing(-0.008, cv - 0.008, 0.008, cv + 0.008);
  emitLoft(f, met, baseRing, midRing, ySpire0, ySpire0 + spireH * 0.52, copper, copper, 0, false);
  // Illuminated Gothic observation gallery ring at mid-spire
  const yLan0 = ySpire0 + spireH * 0.52;
  const yLan1 = yLan0 + spireH * 0.12;
  emitLoft(f, f.b.g, midRing, midRing, yLan0, yLan1, dayGlassTint(glass, WARM_LIT, on, 0.16), copper, on ? 0.58 : 0, false);
  emitLoft(f, met, midRing, tipRing, yLan1, ySpire0 + spireH, shade(copper, 1.08), copper, 0, true);
  emitSpireBeacon(f, 0, cv, ySpire0 + spireH, 0.009, 0.022, on, WARM_LIT);
}

/**
 * 12. Seagram Building (375 Park Ave, 1958 — Mies van der Rohe & Philip Johnson, 157 m):
 * Dark-bronze Miesian curtain-wall slab set cleanly back on a pale granite plaza plinth
 * with flanking dark-blue reflecting pools, vertical bronze I-beam mullions, recessed lobby stilts & dark crown!
 */
export function buildNycSeagram(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const bronze = wc(SEAGRAM_BRONZE);
  const bronzeHi = wc(shade(SEAGRAM_BRONZE, 1.25));
  const glass = wc(SEAGRAM_GLASS);
  const granite = wc(SEAGRAM_GRANITE);
  const poolCol = wc(SEAGRAM_POOL);

  // 1. Iconic elevated pale-granite Park Avenue plaza plinth + crisp entry steps along +v
  const plazaH = 0.024;
  safePad(f, hu, hv, granite, plazaH);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));
  // Subtle front plaza step lip (inside bounds)
  f.rbox(s, -w * 0.24, hv - 0.052, w * 0.24, hv - 0.036, 0.002, plazaH * 0.5, shade(granite, 0.92));

  // 2. Tower footprint set cleanly back in the rear 56% of the granite plaza!
  const tu0 = u0 + w * 0.06;
  const tu1 = u1 - w * 0.06;
  const tv0 = v0 + 0.015;
  const tv1 = v0 + d * 0.56;
  const tw = tu1 - tu0;

  // Two flanking dark-blue reflecting pools on the open front granite forecourt
  const poolV0 = tv1 + Math.min(0.05, d * 0.07);
  const poolV1 = v1 - 0.022;
  if (poolV1 - poolV0 > 0.06) {
    const poolGap = Math.max(0.06, w * 0.14);
    for (const [pu0, pu1] of [
      [tu0 + 0.01, -poolGap * 0.5],
      [poolGap * 0.5, tu1 - 0.01],
    ]) {
      if (pu1 - pu0 > 0.06) {
        // Low granite pool coping rim + reflective dark-blue water sheet
        f.rbox(s, pu0, poolV0, pu1, poolV1, plazaH + 0.002, 0.014, shade(granite, 0.86));
        f.flat(f.b.g, pu0 + 0.012, poolV0 + 0.012, pu1 - 0.012, poolV1 - 0.012, plazaH + 0.017, poolCol);
      }
    }
  }

  // 3. Recessed double-height Miesian lobby on dark-bronze perimeter stilts
  const stiltH = Math.max(0.11, 0.13 * heightScale);
  const nCols = Math.max(4, Math.min(7, Math.round(tw / 0.24)));
  const colS = Math.max(0.018, tw * 0.032);
  const lobIns = Math.max(colS + 0.014, Math.min(0.10, Math.min(tw, tv1 - tv0) * 0.16));
  f.rbox(f.b.g, tu0 + lobIns, tv0 + lobIns, tu1 - lobIns, tv1 - lobIns, plazaH + 0.002, stiltH - 0.004, dayGlassTint(shade(glass, 0.7), WARM_LIT, on, 0.16), {
    e: on ? 0.58 : 0,
  });
  // Perimeter dark-bronze structural pilotis columns
  for (let i = 0; i <= nCols; i++) {
    const cu = tu0 + colS * 0.5 + (i / nCols) * (tw - colS);
    f.box(met, cu, plazaH + 0.002, tv1 - colS * 0.5, colS, stiltH, colS, bronze);
    f.box(met, cu, plazaH + 0.002, tv0 + colS * 0.5, colS, stiltH, colS, bronze);
  }

  // 4. Watertight dark-bronze & warm-amber Miesian curtain-wall slab
  const yShaft0 = plazaH + stiltH + 0.003;
  const shaftH = Math.max(1.02, 1.24 * heightScale);
  const yRoof = emitCurtainRingStack(
    f,
    () => rectRing(tu0, tv0, tu1, tv1),
    yShaft0,
    shaftH,
    Math.max(11, Math.round(12 * heightScale)),
    bronze,
    boarded ? rgb('#262220') : glass,
    AMBER_LIT,
    on,
    seed,
    bronze
  );

  // Iconic Miesian vertical bronze I-beam mullions proud of the front & rear curtain wall!
  const nMul = Math.max(5, Math.min(11, Math.round(tw / 0.15)));
  const mulW = Math.max(0.009, tw * 0.014);
  for (let i = 1; i < nMul; i++) {
    const mu = tu0 + (i / nMul) * tw;
    f.box(met, mu, yShaft0, tv1 + 0.006, mulW, shaftH, 0.010, bronzeHi);
    f.box(met, mu, yShaft0, tv0 - 0.006, mulW, shaftH, 0.010, bronzeHi);
  }

  // 5. Crisp bronze louvered top mechanical crown + articulated Miesian roof (recessed membrane, perimeter parapet & stepped penthouse)
  const crownH = Math.max(0.11, 0.13 * heightScale);
  const cu0 = tu0 + 0.006;
  const cu1 = tu1 - 0.006;
  const cv0 = tv0 + 0.006;
  const cv1 = tv1 - 0.006;
  const crownY0 = yRoof + 0.002;
  const crownTopY = crownY0 + crownH;
  f.rbox(met, cu0, cv0, cu1, cv1, crownY0, crownH, shade(bronze, 0.84), { top: shade(bronze, 0.74) });

  // Perimeter bronze parapet (non-coplanar, +0.003 vertical offset above crown top)
  const cw = cu1 - cu0;
  const cd = cv1 - cv0;
  const parW = Math.min(0.022, Math.min(cw, cd) * 0.09);
  const parH = 0.018;
  const roofY = crownTopY + 0.003;
  f.rbox(met, cu0, cv1 - parW, cu1, cv1, roofY, parH, bronzeHi);
  f.rbox(met, cu0, cv0, cu1, cv0 + parW, roofY, parH, bronzeHi);
  f.rbox(met, cu0, cv0 + parW + 0.001, cu0 + parW, cv1 - parW - 0.001, roofY, parH, bronzeHi);
  f.rbox(met, cu1 - parW, cv0 + parW + 0.001, cu1, cv1 - parW - 0.001, roofY, parH, bronzeHi);

  // Recessed dark roof membrane strictly inside parapet (+0.003 above crown top)
  f.flat(s, cu0 + parW + 0.004, cv0 + parW + 0.004, cu1 - parW - 0.004, cv1 - parW - 0.004, roofY, wc(rgb('#2a2c30')));

  // Stepped dark-bronze mechanical penthouse block (+0.003 above roof membrane)
  const penY0 = roofY + 0.003;
  const penH = Math.max(0.036, 0.042 * heightScale);
  const penU0 = cu0 + cw * 0.22;
  const penU1 = cu1 - cw * 0.22;
  const penV0 = cv0 + cd * 0.24;
  const penV1 = cv1 - cd * 0.24;
  f.rbox(met, penU0, penV0, penU1, penV1, penY0, penH, shade(bronze, 0.78), { top: shade(bronze, 0.88) });
  const pen2Y0 = penY0 + penH + 0.003;
  const pen2H = Math.max(0.022, 0.026 * heightScale);
  f.rbox(met, cu0 + cw * 0.32, cv0 + cd * 0.34, cu1 - cw * 0.32, cv1 - cd * 0.34, pen2Y0, pen2H, shade(bronze, 0.86), { top: bronzeHi });
  emitSpireBeacon(f, 0, (tv0 + tv1) * 0.5, pen2Y0 + pen2H + 0.003, 0.009, 0.018, on, RED_BEACON);
}

/**
 * 13. MetLife Building (200 Park Ave / Pan Am Building, 1963 — 246 m):
 * Wide chamfered octagonal modernist slab via `emitCurtainRingStack`, bold pale precast vertical
 * mullions, distinct mid-height dark mechanical louver band & flat mechanical crown!
 */
export function buildNycMetLife(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(METLIFE_STONE);
  const stoneHi = wc(shade(METLIFE_STONE, 1.06));
  const glass = wc(METLIFE_GLASS);
  const louver = wc(METLIFE_LOUVER);

  safePad(f, hu, hv, wc(P.concrete[1]), 0.01);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  // 1. Broad Park Avenue podium base
  const podHW = w * 0.47;
  const podHD = d * 0.45;
  const podH = Math.max(0.16, 0.21 * heightScale);
  const yPodTop = emitCurtainRingStack(
    f,
    () => rectRing(-podHW, -podHD, podHW, podHD),
    0.012,
    podH,
    3,
    stone,
    boarded ? rgb('#252d36') : shade(glass, 0.85),
    WARM_LIT,
    on,
    seed,
    shade(stone, 0.92)
  );

  // 2. Wide elongated chamfered octagonal slab (signature Pan Am / MetLife silhouette!)
  const hw = w * 0.46;
  const hd = Math.min(d * 0.30, hw * 0.68);
  const ch = Math.min(hw * 0.26, hd * 0.52);

  // Lower octagonal shaft
  const halfShaftH = Math.max(0.48, 0.58 * heightScale);
  const yLow0 = yPodTop + 0.003;
  const yMid0 = emitCurtainRingStack(
    f,
    () => chamferedOctRing(hw, hd, ch),
    yLow0,
    halfShaftH,
    Math.max(5, Math.round(6 * heightScale)),
    stone,
    boarded ? rgb('#27313b') : glass,
    COOL_LIT,
    on,
    seed + 11,
    stone
  );

  // 3. Unmistakable mid-height recessed dark mechanical louver belt
  const beltH = Math.max(0.062, 0.072 * heightScale);
  const beltRing = chamferedOctRing(hw * 0.96, hd * 0.96, ch * 0.96);
  emitLoft(f, met, beltRing, beltRing, yMid0 + 0.001, yMid0 + beltH, louver, louver, 0, true);

  // 4. Upper octagonal shaft
  const yUp0 = yMid0 + beltH + 0.002;
  const yTop = emitCurtainRingStack(
    f,
    () => chamferedOctRing(hw, hd, ch),
    yUp0,
    halfShaftH,
    Math.max(5, Math.round(6 * heightScale)),
    stone,
    boarded ? rgb('#27313b') : glass,
    COOL_LIT,
    on,
    seed + 29,
    stone
  );

  // Bold pale precast vertical mullions along the wide flat front & rear faces (between chamfers)
  const flatHalfW = hw - ch - 0.015;
  const nFins = Math.max(4, Math.min(9, Math.round((flatHalfW * 2) / 0.14)));
  const finW = Math.max(0.010, hw * 0.028);
  const totalShaftH = yTop - yLow0;
  for (let i = 0; i <= nFins; i++) {
    const fu = -flatHalfW + (i / nFins) * (flatHalfW * 2);
    f.box(s, fu, yLow0, hd + 0.006, finW, totalShaftH, 0.010, stoneHi);
    f.box(s, fu, yLow0, -hd - 0.006, finW, totalShaftH, 0.010, stoneHi);
  }

  // 5. Flat mechanical rooftop crown + illuminated signature roof-fascia signage band!
  const crownH = Math.max(0.075, 0.095 * heightScale);
  const crRing = chamferedOctRing(hw * 0.88, hd * 0.84, ch * 0.84);
  emitLoft(f, s, crRing, crRing, yTop + 0.002, yTop + crownH, shade(stone, 0.90), shade(stone, 0.85), 0, true);
  if (on) {
    // Illuminated MetLife crown letters band on wide front & rear faces
    const signW = flatHalfW * 1.15;
    const signCol = dayGlassTint(stoneHi, COOL_LIT, on, 0.16);
    f.box(f.b.e, 0, yTop + crownH * 0.42, hd * 0.84 + 0.006, signW, crownH * 0.34, 0.006, signCol, { e: 0.92 });
    f.box(f.b.e, 0, yTop + crownH * 0.42, -hd * 0.84 - 0.006, signW, crownH * 0.34, 0.006, signCol, { e: 0.92 });
  }
  emitSpireBeacon(f, 0, 0, yTop + crownH + 0.003, 0.009, 0.020, on, RED_BEACON);
}

/**
 * 14. Hearst Tower (300 W 57th St, 2006 — Norman Foster over 1928 Joseph Urban base, 182 m):
 * Historic 6-story cast-stone Art Deco landmark base crowned by a faceted triangular steel-diagrid
 * glass tower built with watertight glass core + `emitStrut` X-diagrid exoskeleton!
 */
export function buildNycHearstTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(HEARST_STONE);
  const stoneTrim = wc(shade(HEARST_STONE, 1.06));
  const steel = wc(HEARST_STEEL);
  const glass = wc(HEARST_GLASS);
  const roof = wc(rgb('#9d958a'));

  safePad(f, hu, hv, wc(P.concrete[1]), 0.01);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  // 1. Historic 1928 6-story cast-stone Art Deco landmark base (Joseph Urban)
  const bu0 = u0 + 0.008;
  const bu1 = u1 - 0.008;
  const bv0 = v0 + 0.008;
  const bv1 = v1 - 0.008;
  const baseFloors = Math.max(3, Math.round(3.0 * Math.min(1.5, heightScale)));
  const yBase = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.012,
    baseFloors,
    { wall: stone, trim: stoneTrim, roof, lit, boarded, parapet: false, cornice: false, office: true, piers: true, entrance: false, clutter: false },
    seed
  );
  const yBaseCap = cornice(f, bu0, bv0, bu1, bv1, yBase + 0.003, stoneTrim, 0.022, 0.022);
  // Sculpted Art Deco base corner finials
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      f.box(s, su * (bu1 - 0.026), yBaseCap + 0.001, sv * (bv1 - 0.026), 0.042, 0.036, 0.042, stoneTrim);
    }
  }

  // 2. Recessed glass atrium transition collar
  const tw = Math.min(w, d) * 0.36;
  const td = tw;
  const collarH = Math.max(0.06, 0.08 * heightScale);
  const yCol0 = yBaseCap + 0.003;
  const yShaft0 = emitCurtainRingStack(
    f,
    () => rectRing(-tw * 0.88, -td * 0.88, tw * 0.88, td * 0.88),
    yCol0,
    collarH,
    1,
    shade(steel, 0.72),
    boarded ? rgb('#27313b') : shade(glass, 0.75),
    WARM_LIT,
    on,
    seed + 5,
    steel
  );

  // 3. Watertight blue-silver glass tower core
  const tiers = 4;
  const tierH = Math.max(0.24, 0.29 * heightScale);
  const shaftH = tiers * tierH;
  const yShaftTop = emitCurtainRingStack(
    f,
    () => rectRing(-tw, -td, tw, td),
    yShaft0 + 0.002,
    shaftH,
    tiers * 3,
    shade(steel, 0.88),
    boarded ? rgb('#27313b') : glass,
    COOL_LIT,
    on,
    seed + 19,
    steel
  );

  // 4. Norman Foster's iconic structural steel triangular diagrid exoskeleton via `emitStrut`!
  // Offset proud by +0.011 outside the glass core (strictly inside lot bounds: tw + 0.022 < hu - 0.035)
  const du = tw + 0.011;
  const dv = td + 0.011;
  const ht = Math.max(0.006, Math.min(0.010, tw * 0.028));
  for (let k = 0; k < tiers; k++) {
    const ya = yShaft0 + 0.002 + k * tierH;
    const yb = ya + tierH;
    // Horizontal ring beam at each diagrid tier base
    emitStrut(f, met, [-du, ya, dv], [du, ya, dv], ht, steel);
    emitStrut(f, met, [du, ya, -dv], [-du, ya, -dv], ht, steel);
    emitStrut(f, met, [du, ya, dv], [du, ya, -dv], ht, steel);
    emitStrut(f, met, [-du, ya, -dv], [-du, ya, dv], ht, steel);
    // Triangular V / diamond diagrid bracing on all 4 faces (2 diamonds per face per tier)
    const faces: Array<[number, number, number, number]> = [
      [-du, dv, du, dv],
      [du, dv, du, -dv],
      [du, -dv, -du, -dv],
      [-du, -dv, -du, dv],
    ];
    for (const [ax, az, bx, bz] of faces) {
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      emitStrut(f, met, [ax, ya, az], [mx, yb, mz], ht, steel);
      emitStrut(f, met, [bx, ya, bz], [mx, yb, mz], ht, steel);
      emitStrut(f, met, [mx, ya, mz], [ax, yb, az], ht, steel);
      emitStrut(f, met, [mx, ya, mz], [bx, yb, bz], ht, steel);
    }
  }
  // Top diagrid ring beam
  const yTopRing = yShaft0 + 0.002 + shaftH;
  emitStrut(f, met, [-du, yTopRing, dv], [du, yTopRing, dv], ht, steel);
  emitStrut(f, met, [du, yTopRing, -dv], [-du, yTopRing, -dv], ht, steel);
  emitStrut(f, met, [du, yTopRing, dv], [du, yTopRing, -dv], ht, steel);
  emitStrut(f, met, [-du, yTopRing, -dv], [-du, yTopRing, dv], ht, steel);

  // 5. Faceted chamfered glass & steel diagrid crown
  const crownH = Math.max(0.11, 0.14 * heightScale);
  const cBot = chamferedOctRing(tw, td, tw * 0.30);
  const cTop = chamferedOctRing(tw * 0.72, td * 0.72, tw * 0.24);
  emitLoft(f, f.b.g, cBot, cTop, yShaftTop + 0.002, yShaftTop + crownH, dayGlassTint(glass, COOL_LIT, on, 0.16), steel, on ? 0.20 : 0, true);
  emitSpireBeacon(f, 0, 0, yShaftTop + crownH + 0.003, 0.009, 0.020, on, RED_BEACON);
}

/**
 * 15. One Vanderbilt (Midtown East, 2020 — KPF, 427 m):
 * 4 interlocking tapered cream-terracotta & crystalline-glass quadrant shafts stepping cleanly
 * inward at staggered diagonal terraces up to a gleaming crystalline sloped crown & illuminated spire!
 */
export function buildNycOneVanderbilt(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const terra = wc(VANDY_TERRA);
  const glass = wc(VANDY_GLASS);
  const crownGlass = wc(rgb('#a4c8dc'));

  safePad(f, hu, hv, wc(P.concrete[2]), 0.01);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  const hw = Math.min(w, d) * 0.41;

  // Helper to emit a tapered rectangular quadrant prism topped with a sharp diagonal sloped roof toward center (0,0)
  const emitQuadShaft = (
    su: -1 | 1,
    sv: -1 | 1,
    uOut0: number,
    vOut0: number,
    uOut1: number,
    vOut1: number,
    h: number,
    diagH: number,
    bands: number,
    qSeed: number
  ): number => {
    // Pinwheel inner offset by 0.003 so adjacent quadrants never share coplanar faces on outer planes
    const uIn = su * 0.002;
    const vIn = sv * 0.002;
    const ringFn = (t: number): Pt2[] => {
      const uo = uOut0 + (uOut1 - uOut0) * t;
      const vo = vOut0 + (vOut1 - vOut0) * t;
      const x0 = Math.min(uIn, su * uo);
      const x1 = Math.max(uIn, su * uo);
      const z0 = Math.min(vIn, sv * vo);
      const z1 = Math.max(vIn, sv * vo);
      return rectRing(x0, z0, x1, z1);
    };
    const yTop = emitCurtainRingStack(
      f,
      ringFn,
      0.012,
      h,
      bands,
      terra,
      boarded ? rgb('#26313b') : glass,
      COOL_LIT,
      on,
      qSeed,
      terra
    );

    // Diagonal sloped crystalline terrace crown sloping cleanly UP toward inner corner (uIn, vIn)
    const x0 = Math.min(uIn, su * uOut1);
    const x1 = Math.max(uIn, su * uOut1);
    const z0 = Math.min(vIn, sv * vOut1);
    const z1 = Math.max(vIn, sv * vOut1);
    const y0 = yTop + 0.002;
    const yHi = y0 + diagH;
    // Height at each corner: highest at inner corner (uIn, vIn), mid at adjacent corners, lowest at outer corner
    const cornerY = (x: number, z: number): number => {
      const inU = Math.abs(x - uIn) < 0.005 ? 1 : 0;
      const inV = Math.abs(z - vIn) < 0.005 ? 1 : 0;
      return y0 + diagH * (inU + inV) * 0.5;
    };
    const pA: [number, number, number] = [x1, cornerY(x1, z1), z1];
    const pB: [number, number, number] = [x1, cornerY(x1, z0), z0];
    const pC: [number, number, number] = [x0, cornerY(x0, z0), z0];
    const pD: [number, number, number] = [x0, cornerY(x0, z1), z1];
    // 4 vertical perimeter skirt walls (watertight!)
    const capBat = f.b.g;
    const capCol = dayGlassTint(crownGlass, COOL_LIT, on, 0.16);
    const capE = on ? 0.20 : 0;
    const ringBot: Array<[number, number]> = [
      [x1, z1],
      [x1, z0],
      [x0, z0],
      [x0, z1],
    ];
    const ringTop = [pA, pB, pC, pD];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const b0 = ringBot[i];
      const b1 = ringBot[j];
      const t0 = ringTop[i];
      const t1 = ringTop[j];
      const hi0 = t0[1] > y0 + 1e-4;
      const hi1 = t1[1] > y0 + 1e-4;
      const sideCol = shade(capCol, i % 2 === 0 ? 1.0 : 0.92);
      if (hi0 && hi1) {
        f.quad(capBat, [b0[0], y0, b0[1]], [b1[0], y0, b1[1]], t1, t0, sideCol, capE);
      } else if (hi1) {
        f.tri(capBat, [b0[0], y0, b0[1]], [b1[0], y0, b1[1]], t1, sideCol, capE);
      } else if (hi0) {
        f.tri(capBat, [b0[0], y0, b0[1]], [b1[0], y0, b1[1]], t0, sideCol, capE);
      }
    }
    // Sloped top crystalline terrace plane (split along inner-to-outer diagonal)
    f.tri(met, pA, pB, pC, shade(terra, 1.06));
    f.tri(met, pA, pC, pD, shade(terra, 1.02));
    return yHi;
  };

  // Four interlocking spiral-ascending shafts (distinct slight outer radii so outer seams never coplanar-overlap!)
  const h1 = Math.max(0.72, 0.88 * heightScale);
  const h2 = Math.max(0.92, 1.12 * heightScale);
  const h3 = Math.max(1.12, 1.36 * heightScale);
  const h4 = Math.max(1.32, 1.60 * heightScale);
  const diag = Math.max(0.11, 0.14 * heightScale);

  emitQuadShaft(1, 1, hw, hw, hw * 0.78, hw * 0.78, h1, diag, Math.max(6, Math.round(7 * heightScale)), seed + 3);
  emitQuadShaft(-1, 1, hw - 0.005, hw - 0.005, hw * 0.72, hw * 0.72, h2, diag * 1.05, Math.max(8, Math.round(9 * heightScale)), seed + 13);
  emitQuadShaft(-1, -1, hw - 0.010, hw - 0.010, hw * 0.66, hw * 0.66, h3, diag * 1.1, Math.max(9, Math.round(11 * heightScale)), seed + 23);
  const yPeak = emitQuadShaft(1, -1, hw - 0.015, hw - 0.015, hw * 0.60, hw * 0.60, h4, diag * 1.25, Math.max(11, Math.round(13 * heightScale)), seed + 33);

  // Solid central structural spine tying the 4 shafts watertightly + gleaming crystalline spire!
  const spineR = Math.max(0.032, hw * 0.22);
  f.cyl(s, 0, 0.012, 0, spineR, yPeak - 0.02, terra, 8, spineR * 0.75);
  // Gleaming illuminated crown lantern & tapered One Vanderbilt spire
  const crownH = Math.max(0.14, 0.18 * heightScale);
  f.cyl(f.b.g, 0, yPeak - 0.015, 0, spineR * 0.72, crownH, dayGlassTint(crownGlass, COOL_LIT, on, 0.16), 8, spineR * 0.34, terra, on ? 0.58 : 0);
  const spireH = Math.max(0.32, 0.42 * heightScale);
  const ySpire0 = yPeak - 0.015 + crownH;
  f.cyl(met, 0, ySpire0, 0, spineR * 0.28, spireH, shade(terra, 1.08), 8, 0.004);
  emitSpireBeacon(f, 0, 0, ySpire0 + spireH, 0.009, 0.022, on, COOL_LIT);
}

/**
 * 16. 30 Hudson Yards (2019 — KPF, 387 m):
 * Sleek angled blue-glass curtain-wall supertall featuring the unmistakable cantilevered triangular
 * **Edge** observation sky-deck jutting cleanly out near the upper third (strictly within lot bounds!),
 * topped by a dramatic slanted glass crown.
 */
export function buildNyc30HudsonYards(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const glass = wc(HY30_GLASS);
  const steel = wc(HY30_STEEL);
  const deckCol = wc(HY30_DECK);

  safePad(f, hu, hv, wc(P.concrete[2]), 0.01);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  // Position main shaft slightly toward -v so the dramatic triangular Edge sky-deck cantilevers boldly toward +v
  // while keeping EVERY vertex strictly inside [-hu + 0.035, hu - 0.035] × [-hv + 0.035, hv - 0.035]!
  const hw = w * 0.34;
  const vBack = -d * 0.44;
  const vFront = d * 0.14;
  const maxDeckTipV = hv - 0.042;

  // 1. Sleek podium base
  const podH = Math.max(0.14, 0.18 * heightScale);
  const yPodTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw * 1.12, vBack - 0.01, hw * 1.12, vFront + 0.04),
    0.012,
    podH,
    2,
    steel,
    boarded ? rgb('#252d36') : shade(glass, 0.85),
    COOL_LIT,
    on,
    seed,
    steel
  );

  // 2. Main angled blue-glass curtain-wall shaft (subtle outward lean toward +v as it climbs!)
  const shaftH = Math.max(1.12, 1.38 * heightScale);
  const yShaft0 = yPodTop + 0.002;
  const leanV = Math.min(0.06, d * 0.07);
  const yShaftTop = emitCurtainRingStack(
    f,
    (t) => {
      const vf = vFront + leanV * t;
      const vb = vBack + leanV * 0.35 * t;
      const curHW = hw * (1 - 0.06 * t);
      return rectRing(-curHW, vb, curHW, vf);
    },
    yShaft0,
    shaftH,
    Math.max(12, Math.round(13 * heightScale)),
    steel,
    boarded ? rgb('#242d36') : glass,
    COOL_LIT,
    on,
    seed + 13,
    steel
  );

  // 3. Unmistakable cantilevered triangular **Edge** observation sky-deck at ~74% height!
  const edgeT = 0.74;
  const yEdge = yShaft0 + shaftH * edgeT;
  const vfEdge = vFront + leanV * edgeT;
  const hwEdge = hw * (1 - 0.06 * edgeT);
  const deckBaseHalfU = hwEdge * 0.78;
  const deckTipV = Math.min(maxDeckTipV, vfEdge + Math.max(0.16, d * 0.30));
  const deckThick = Math.max(0.024, 0.030 * heightScale);
  const wedgeDrop = Math.max(0.10, 0.13 * heightScale);

  // Solid tapered structural steel underside cantilever wedge (watertight & grounded!)
  const pL: [number, number, number] = [-deckBaseHalfU, yEdge, vfEdge + 0.002];
  const pR: [number, number, number] = [deckBaseHalfU, yEdge, vfEdge + 0.002];
  const pTip: [number, number, number] = [0, yEdge, deckTipV];
  const pLTop: [number, number, number] = [-deckBaseHalfU, yEdge + deckThick, vfEdge + 0.002];
  const pRTop: [number, number, number] = [deckBaseHalfU, yEdge + deckThick, vfEdge + 0.002];
  const pTipTop: [number, number, number] = [0, yEdge + deckThick, deckTipV];
  const pBotL: [number, number, number] = [-deckBaseHalfU * 0.70, yEdge - wedgeDrop, vfEdge + 0.002];
  const pBotR: [number, number, number] = [deckBaseHalfU * 0.70, yEdge - wedgeDrop, vfEdge + 0.002];

  // Underside wedge faces (outward normals)
  f.tri(met, pBotL, pBotR, pTip, shade(steel, 0.78));
  f.tri(met, pL, pBotL, pTip, shade(steel, 0.86));
  f.tri(met, pBotR, pR, pTip, shade(steel, 0.90));
  // Crisp deck fascia rim + pale outdoor sky-deck surface
  f.quad(s, pL, pTip, pTipTop, pLTop, shade(deckCol, 0.92));
  f.quad(s, pTip, pR, pRTop, pTipTop, shade(deckCol, 0.96));
  f.tri(s, pLTop, pTipTop, pRTop, deckCol);

  // Angled frameless glass guardrail around the Edge prow + glowing perimeter strip when powered
  const railH = Math.max(0.026, 0.032 * heightScale);
  const pLRail: [number, number, number] = [-deckBaseHalfU, yEdge + deckThick + railH, vfEdge + 0.002];
  const pRRail: [number, number, number] = [deckBaseHalfU, yEdge + deckThick + railH, vfEdge + 0.002];
  const pTipRail: [number, number, number] = [0, yEdge + deckThick + railH, deckTipV];
  const railBat = f.b.g;
  const railCol = dayGlassTint(shade(glass, 1.15), COOL_LIT, on, 0.16);
  const railE = on ? 0.58 : 0;
  f.quad(railBat, pLTop, pTipTop, pTipRail, pLRail, railCol, railE);
  f.quad(railBat, pTipTop, pRTop, pRRail, pTipRail, railCol, railE);

  // 4. Dramatic slanted angled blue-glass crown rising sharply toward -v
  const topHW = hw * 0.94;
  const topVf = vFront + leanV;
  const topVb = vBack + leanV * 0.35;
  const crownH = Math.max(0.24, 0.30 * heightScale);
  const yC0 = yShaftTop + 0.002;
  const yCPeak = yC0 + crownH;
  // Slanted top glass plane sloping from front (+v) up to high rear (-v) ridge
  f.quad(f.b.g, [-topHW, yC0, topVf], [topHW, yC0, topVf], [topHW, yCPeak, topVb], [-topHW, yCPeak, topVb], shade(glass, 1.12));
  // Rear vertical glass wall & triangular left/right gable walls (watertight!)
  f.quad(s, [topHW, yC0, topVb], [-topHW, yC0, topVb], [-topHW, yCPeak, topVb], [topHW, yCPeak, topVb], steel);
  f.tri(s, [topHW, yC0, topVf], [topHW, yC0, topVb], [topHW, yCPeak, topVb], shade(glass, 0.95));
  f.tri(s, [-topHW, yC0, topVb], [-topHW, yC0, topVf], [-topHW, yCPeak, topVb], shade(glass, 0.88));
  if (on) {
    // Crisp illuminated diagonal crown accent edge
    emitStrut(f, f.b.e, [-topHW * 0.94, yCPeak + 0.006, topVb + 0.004], [topHW * 0.94, yCPeak + 0.006, topVb + 0.004], 0.007, COOL_LIT, 0.92);
  }
  emitSpireBeacon(f, 0, topVb + 0.02, yCPeak + 0.012, 0.008, 0.018, on, RED_BEACON);
}

/**
 * 17. Central Park Tower (Billionaires' Row, 2020 — Adrian Smith + Gordon Gill, 472 m):
 * Ultra-tall slender blue-steel glass skyscraper with signature upper-shaft cantilever step-out
 * (strictly inside lot bounds!), crisp silver horizontal fins & glowing vertical crown bands!
 */
export function buildNycCentralParkTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const glass = wc(CPT_GLASS);
  const silver = wc(CPT_SILVER);
  const darkSlot = wc(rgb('#2a3644'));

  safePad(f, hu, hv, wc(P.concrete[2]), 0.01);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  const hd = Math.max(0.13, Math.min(w, d) * 0.25);
  const uLeft = -Math.min(w * 0.34, hu - 0.045);
  const uMidR = Math.min(w * 0.16, hu - 0.045);
  const uCantR = Math.min(w * 0.38, hu - 0.045); // Cantilever step-out toward +u, strictly inside bounds!

  // 1. Sleek Nordstrom glass & limestone podium
  const podH = Math.max(0.14, 0.18 * heightScale);
  const yPodTop = emitCurtainRingStack(
    f,
    () => rectRing(uLeft - 0.02, -hd * 1.15, uCantR, hd * 1.15),
    0.012,
    podH,
    3,
    silver,
    boarded ? rgb('#252d36') : shade(glass, 0.85),
    WARM_LIT,
    on,
    seed,
    silver
  );

  // 2. Lower slender residential shaft (offset slightly toward -u before the famous cantilever!)
  const lowH = Math.max(0.42, 0.52 * heightScale);
  const yLow0 = yPodTop + 0.002;
  const yCant0 = emitCurtainRingStack(
    f,
    () => rectRing(uLeft, -hd, uMidR, hd),
    yLow0,
    lowH,
    Math.max(5, Math.round(6 * heightScale)),
    silver,
    boarded ? rgb('#26313b') : glass,
    COOL_LIT,
    on,
    seed + 9,
    silver
  );

  // 3. Signature Central Park Tower cantilever transfer band & soaring stepped-out upper shaft!
  f.rbox(met, uLeft - 0.004, -hd - 0.004, uCantR + 0.004, hd + 0.004, yCant0 + 0.002, 0.020, silver);
  const midH = Math.max(0.56, 0.70 * heightScale);
  const yMidTop = emitCurtainRingStack(
    f,
    () => rectRing(uLeft, -hd, uCantR, hd),
    yCant0 + 0.024,
    midH,
    Math.max(7, Math.round(8 * heightScale)),
    silver,
    boarded ? rgb('#26313b') : shade(glass, 1.04),
    COOL_LIT,
    on,
    seed + 19,
    silver
  );

  // Recessed dark wind-relief slot + crisp silver satin-steel horizontal belt fins
  const slotH = Math.max(0.036, 0.044 * heightScale);
  const slotRing = rectRing(uLeft + 0.014, -hd + 0.014, uCantR - 0.014, hd - 0.014);
  emitLoft(f, s, slotRing, slotRing, yMidTop + 0.001, yMidTop + slotH, darkSlot, darkSlot, 0, true);

  // 4. Terraced upper supertall spire tiers stepping gently inward from the cantilevered side
  const up1H = Math.max(0.36, 0.44 * heightScale);
  const uStep1R = uLeft + (uCantR - uLeft) * 0.82;
  const yUp1Top = emitCurtainRingStack(
    f,
    () => rectRing(uLeft + 0.006, -hd * 0.94, uStep1R, hd * 0.94),
    yMidTop + slotH + 0.002,
    up1H,
    Math.max(5, Math.round(5 * heightScale)),
    silver,
    boarded ? rgb('#26313b') : shade(glass, 1.08),
    COOL_LIT,
    on,
    seed + 31,
    silver
  );

  const up2H = Math.max(0.24, 0.30 * heightScale);
  const uStep2R = uLeft + (uCantR - uLeft) * 0.64;
  const yCrownTop = emitCurtainRingStack(
    f,
    () => rectRing(uLeft + 0.012, -hd * 0.86, uStep2R, hd * 0.86),
    yUp1Top + 0.002,
    up2H,
    3,
    silver,
    boarded ? rgb('#26313b') : shade(glass, 1.12),
    COOL_LIT,
    on,
    seed + 41,
    silver
  );

  // Crisp silver horizontal satin-steel fins at terrace transitions
  f.rbox(met, uLeft - 0.006, -hd - 0.006, uCantR + 0.006, hd + 0.006, yCant0 + 0.024 + midH * 0.5, 0.012, silver);
  f.rbox(met, uLeft, -hd * 0.98, uStep1R + 0.006, hd * 0.98, yUp1Top - 0.004, 0.012, silver);

  // 5. Iconic glowing vertical crown light bands along the parapet & top tier (strictly gated on `on`)
  const crownU0 = uLeft + 0.012;
  const crownU1 = uStep2R;
  const crownHD = hd * 0.86;
  const parH = Math.max(0.065, 0.08 * heightScale);
  f.rbox(met, crownU0, -crownHD, crownU1, crownHD, yCrownTop + 0.002, parH, silver, { top: shade(silver, 0.92) });
  if (on) {
    const bandY0 = yUp1Top + 0.01;
    const bandH = yCrownTop + parH - bandY0;
    const bandCol = dayGlassTint(silver, COOL_LIT, on, 0.16);
    for (const frac of [0.22, 0.50, 0.78]) {
      const bu = crownU0 + frac * (crownU1 - crownU0);
      f.box(f.b.e, bu, bandY0, crownHD + 0.005, 0.010, bandH, 0.006, bandCol, { e: 0.92 });
      f.box(f.b.e, bu, bandY0, -crownHD - 0.005, 0.010, bandH, 0.006, bandCol, { e: 0.92 });
    }
  }
  emitSpireBeacon(f, (crownU0 + crownU1) * 0.5, 0, yCrownTop + parH + 0.004, 0.008, 0.018, on, RED_BEACON);
}

/**
 * 18. 111 West 57th Street (Steinway Tower, 2021 — SHoP Architects, 435 m):
 * Ultra-slender feathered cream-terracotta & bronze setback blade stepping gracefully in 6 crisp
 * ascending setbacks on the front (+v) face up to a razor-thin illuminated bronze crown!
 */
export function buildNyc111West57(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const terra = wc(W57_TERRA);
  const bronze = wc(W57_BRONZE);
  const glass = wc(W57_GLASS);

  safePad(f, hu, hv, wc(P.concrete[2]), 0.01);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  // 1. Historic Steinway Hall limestone podium base
  const podHW = w * 0.42;
  const podHD = d * 0.42;
  const podH = Math.max(0.14, 0.17 * heightScale);
  const yPodTop = emitCurtainRingStack(
    f,
    () => rectRing(-podHW, -podHD, podHW, podHD),
    0.012,
    podH,
    3,
    terra,
    boarded ? rgb('#27313b') : shade(glass, 0.8),
    WARM_LIT,
    on,
    seed,
    terra
  );

  // 2. Ultra-slender feathered blade: sheer vertical on -v, gracefully stepping inward on +v in 6 crisp steps!
  const bladeHW = Math.max(0.085, Math.min(w, d) * 0.18);
  const vBack = -d * 0.40;
  const steps = 6;
  const stepH = Math.max(0.22, 0.28 * heightScale);
  let yCur = yPodTop + 0.003;

  for (let i = 0; i < steps; i++) {
    const frac = i / steps;
    // Front edge steps cleanly back from +d*0.38 down to -d*0.18, creating the unmistakable Steinway feathered stair!
    const vFront = d * (0.38 - frac * 0.56);
    const curHW = bladeHW * (1 - frac * 0.12);
    const yNext = emitCurtainRingStack(
      f,
      () => rectRing(-curHW, vBack, curHW, vFront),
      yCur,
      stepH,
      3,
      i % 2 === 0 ? terra : mix(terra, bronze, 0.35),
      boarded ? rgb('#27313b') : glass,
      WARM_LIT,
      on,
      seed + i * 17,
      bronze
    );

    // Feathered bronze & terracotta side pilasters along the ±u edges
    f.box(met, curHW + 0.005, yCur, (vBack + vFront) * 0.5, 0.008, stepH, (vFront - vBack) * 0.92, bronze);
    f.box(met, -curHW - 0.005, yCur, (vBack + vFront) * 0.5, 0.008, stepH, (vFront - vBack) * 0.92, bronze);

    // Crisp bronze terrace coping on each setback ledge
    if (i < steps - 1) {
      const nextVFront = d * (0.38 - ((i + 1) / steps) * 0.56);
      f.rbox(met, -curHW - 0.004, nextVFront + 0.004, curHW + 0.004, vFront + 0.004, yNext + 0.001, 0.012, bronze);
    }
    yCur = yNext + 0.002;
  }

  // 3. Razor-thin glowing bronze-and-glass Steinway crown!
  const crownHW = bladeHW * 0.84;
  const crownVf = vBack + Math.max(0.08, d * 0.15);
  const crownH = Math.max(0.20, 0.25 * heightScale);
  const yCrownTop = emitCurtainRingStack(
    f,
    () => rectRing(-crownHW, vBack, crownHW, crownVf),
    yCur,
    crownH,
    3,
    bronze,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 99,
    bronze
  );
  // Crisp bronze vertical crown fins & glazed summit lantern
  for (const dir of [-1, 1]) {
    f.box(met, dir * (crownHW + 0.005), yCur, (vBack + crownVf) * 0.5, 0.008, crownH + 0.025, (crownVf - vBack) * 0.94, shade(bronze, 1.15));
  }
  f.box(
    f.b.g,
    0,
    yCrownTop + 0.002,
    (vBack + crownVf) * 0.5,
    crownHW * 1.4,
    0.026,
    (crownVf - vBack) * 0.62,
    dayGlassTint(glass, WARM_LIT, on, 0.16),
    { e: on ? 0.58 : 0 }
  );
  emitSpireBeacon(f, 0, (vBack + crownVf) * 0.5, yCrownTop + 0.030, 0.007, 0.018, on, RED_BEACON);
}

/**
 * 19. Bank of America Tower (One Bryant Park, 2009 — CookFox, 366 m):
 * Faceted crystalline asymmetric angled-facet pale silver-green glass prism via `emitCurtainRingStack`
 * & `emitLoft`, with crisp diagonal crown facets & tall offset spire!
 */
export function buildNycBankOfAmerica(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(BOA_GLASS);
  const silver = wc(BOA_SILVER);

  safePad(f, hu, hv, wc(P.concrete[2]), 0.01);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  const hw = w * 0.40;
  const hd = d * 0.40;

  // Asymmetric 6-sided crystalline ring (decreasing theta -> outward normals & +Y top cap)
  const crystalRing = (t: number): Pt2[] => {
    const sc = 1 - 0.16 * t;
    const fold = 0.24 + 0.22 * t; // Diagonal corner fold sharpens as tower climbs!
    return [
      [hw * (0.96 - fold * 0.35) * sc, hd * 0.96 * sc],
      [hw * 0.98 * sc, -hd * (0.28 + 0.12 * t) * sc],
      [hw * (0.48 - 0.10 * t) * sc, -hd * 0.98 * sc],
      [-hw * 0.92 * sc, -hd * (0.86 - 0.08 * t) * sc],
      [-hw * 0.98 * sc, hd * (0.34 - 0.10 * t) * sc],
      [-hw * (0.36 + 0.08 * t) * sc, hd * 0.98 * sc],
    ];
  };

  // 1. Double-height crystalline lobby base
  const podH = Math.max(0.14, 0.18 * heightScale);
  const yPodTop = emitCurtainRingStack(
    f,
    () => crystalRing(0),
    0.012,
    podH,
    2,
    silver,
    boarded ? rgb('#27313b') : shade(glass, 0.85),
    COOL_LIT,
    on,
    seed,
    silver
  );

  // 2. Main faceted silver-green crystalline glass prism
  const shaftH = Math.max(1.06, 1.30 * heightScale);
  const yShaftTop = emitCurtainRingStack(
    f,
    crystalRing,
    yPodTop + 0.002,
    shaftH,
    Math.max(11, Math.round(12 * heightScale)),
    silver,
    boarded ? rgb('#27313b') : glass,
    COOL_LIT,
    on,
    seed + 17,
    silver
  );

  // 3. Asymmetric angled crystalline faceted crown (two crisp slanted faces rising to an offset apex!)
  const baseRing = crystalRing(1.0);
  const crownH = Math.max(0.24, 0.30 * heightScale);
  const yC0 = yShaftTop + 0.002;
  // Offset spire peak near the high northwest/rear facet (vertex 3 -> [-u, -v])
  const apexU = baseRing[3][0] * 0.42;
  const apexV = baseRing[3][1] * 0.42;
  const yApex = yC0 + crownH;

  // Height of each perimeter vertex around the sculpted asymmetric parapet
  const ringTop: Array<[number, number, number]> = baseRing.map(([pu, pv], idx) => {
    const hFrac = idx === 3 ? 0.92 : idx === 2 || idx === 4 ? 0.62 : idx === 1 || idx === 5 ? 0.30 : 0.12;
    return [pu, yC0 + crownH * hFrac, pv];
  });

  const crownBat = f.b.g;
  const crownCol = dayGlassTint(shade(glass, 1.1), COOL_LIT, on, 0.16);
  const crownE = on ? 0.20 : 0;

  for (let i = 0; i < baseRing.length; i++) {
    const j = (i + 1) % baseRing.length;
    const b0 = baseRing[i];
    const b1 = baseRing[j];
    const t0 = ringTop[i];
    const t1 = ringTop[j];
    // Vertical crystalline parapet skirt
    f.quad(crownBat, [b0[0], yC0, b0[1]], [b1[0], yC0, b1[1]], t1, t0, shade(crownCol, i % 2 === 0 ? 1.0 : 0.92), crownE);
    // Slanted crystalline roof facet meeting cleanly at offset apex (decreasing-theta order -> +Y outward normal!)
    f.tri(met, [apexU, yApex, apexV], t0, t1, shade(silver, 0.96 + (i % 3) * 0.04));
  }

  // 4. Tall iconic offset Bank of America spire + illuminated spire collar & beacon!
  const spireH = Math.max(0.42, 0.54 * heightScale);
  const spireR = Math.max(0.014, hw * 0.055);
  f.cyl(met, apexU, yApex - 0.02, apexV, spireR, spireH, silver, 8, 0.003);
  if (on) {
    // Glowing vertical crystalline spire collar cleanly proud of tapered mast
    const colCol = dayGlassTint(silver, COOL_LIT, on, 0.16);
    f.cyl(f.b.e, apexU, yApex + 0.02, apexV, spireR * 1.32, spireH * 0.34, colCol, 8, spireR * 1.32, colCol, 0.92);
  }
  emitSpireBeacon(f, apexU, apexV, yApex - 0.02 + spireH, 0.009, 0.022, on, RED_BEACON);
}

/**
 * 20. 550 Madison Avenue (AT&T / Sony Building, 1984 — Philip Johnson & John Burgee, 197 m):
 * Iconic postmodern pinkish Stony Creek granite skyscraper with monumental tall arched ground
 * entrance portal, punched-grid granite shaft, and unmistakable **Chippendale broken-pediment**
 * split curved/angled crown with central circular oculus cutout!
 */
export function buildNyc550Madison(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const granite = wc(MADISON_GRANITE);
  const granHi = wc(MADISON_TRIM);
  const granDark = wc(shade(MADISON_GRANITE, 0.84));
  const glass = wc(MADISON_GLASS);
  const roof = wc(rgb('#9d958a'));

  safePad(f, hu, hv, wc(P.concrete[2]), 0.01);
  nycStreet(lot.f, lot.hu, lot.hv, rgb('#b9b4aa'));

  const hw = Math.min(w * 0.31, hu - 0.08);
  const hd = Math.min(d * 0.25, hw * 0.78);

  // 1. Monumental 7-story postmodern arched ground entrance portal base!
  const baseH = Math.max(0.22, 0.27 * heightScale);
  const baseY0 = 0.012;
  // Solid recessed dark-glass & granite lobby core behind the monumental front arcade
  const arcDepth = Math.max(0.045, hd * 0.24);
  f.rbox(s, -hw, -hd, hw, hd - arcDepth, baseY0, baseH, granite);
  f.face(f.b.g, 0, hd - arcDepth, 0, 1, -hw * 0.72, hw * 0.72, baseY0 + 0.01, baseY0 + baseH - 0.03, dayGlassTint(glass, WARM_LIT, on, 0.16), on ? 0.58 : 0, 0.005);

  // Monumental front granite piers framing the soaring central Roman arch & flanking narrow slots
  const archR = Math.min(hw * 0.34, baseH * 0.52);
  const archSpringY = baseY0 + baseH - archR - 0.028;
  // Two broad outer corner granite piers + two inner arch piers
  const outerPierW = hw * 0.22;
  f.rbox(s, -hw, hd - arcDepth, -hw + outerPierW, hd, baseY0, baseH, granite);
  f.rbox(s, hw - outerPierW, hd - arcDepth, hw, hd, baseY0, baseH, granite);
  f.rbox(s, -archR - hw * 0.16, hd - arcDepth, -archR, hd, baseY0, baseH, granite);
  f.rbox(s, archR, hd - arcDepth, archR + hw * 0.16, hd, baseY0, baseH, granite);
  // Flat entablatures spanning the narrow flanking slots
  f.rbox(s, -hw + outerPierW, hd - arcDepth, -archR - hw * 0.16, hd, baseY0 + baseH - 0.036, 0.036, granHi);
  f.rbox(s, archR + hw * 0.16, hd - arcDepth, hw - outerPierW, hd, baseY0 + baseH - 0.036, 0.036, granHi);

  // Sculpted semicircular Roman arch spandrel spanning [-archR, +archR] above archSpringY
  const archSegs = 8;
  const archTopY = baseY0 + baseH;
  for (let i = 0; i < archSegs; i++) {
    const a0 = Math.PI - (i / archSegs) * Math.PI;
    const a1 = Math.PI - ((i + 1) / archSegs) * Math.PI;
    const uA = Math.cos(a0) * archR;
    const yA = archSpringY + Math.sin(a0) * archR;
    const uB = Math.cos(a1) * archR;
    const yB = archSpringY + Math.sin(a1) * archR;
    // Front (+v) arch spandrel quad from curve up to lintel
    f.quad(s, [uA, yA, hd], [uB, yB, hd], [uB, archTopY, hd], [uA, archTopY, hd], granHi);
    // Arch soffit underside facing inward
    f.quad(s, [uA, yA, hd - arcDepth], [uB, yB, hd - arcDepth], [uB, yB, hd], [uA, yA, hd], granDark);
    // Top cap
    f.quad(s, [uA, archTopY, hd], [uB, archTopY, hd], [uB, archTopY, hd - arcDepth], [uA, archTopY, hd - arcDepth], granHi);
  }
  // Bold granite belt cornice crowning the monumental base
  const yShaft0 = cornice(f, -hw, -hd, hw, hd, archTopY + 0.002, granHi, 0.018, 0.022);

  // 2. Classic slender punched-grid pinkish-granite shaft (~1.4× taller, targeting 1.65–1.85 * heightScale total!)
  const shaftFloors = Math.max(10, Math.round(11.0 * heightScale));
  const yShaftTop = windowedBlock(
    f,
    -hw,
    -hd,
    hw,
    hd,
    yShaft0 + 0.002,
    shaftFloors,
    {
      wall: granite,
      trim: granHi,
      roof,
      win: glass,
      lit,
      boarded,
      parapet: false,
      cornice: false,
      office: true,
      piers: true,
      entrance: false,
      clutter: false,
      wFrac: 0.56,
    },
    seed + 13
  );
  const yPed0 = cornice(f, -hw, -hd, hw, hd, yShaftTop + 0.003, granHi, 0.022, 0.024);

  // 3. Unmistakable **Chippendale broken-pediment crown** with central circular oculus cutout!
  const pedH = Math.max(0.20, 0.25 * heightScale);
  const notchR = hw * 0.24; // Central circular Chippendale oculus radius
  const pedHalfD = hd * 0.94;
  const yBaseP = yPed0 + 0.002;
  const yPeak = yBaseP + pedH;
  const oculusCY = yPeak - notchR * 0.65;

  // Build left (-1) and right (+1) symmetrical broken-pediment wings with concave circular inner oculus edge!
  const curveSegs = 6;
  for (const side of [-1, 1] as const) {
    const uOuter = side * hw;
    const uInnerTop = side * notchR;
    // Lower solid granite plinth block beneath the circular notch curve (from yBaseP up to oculusCY - notchR * 0.35)
    const yNotchBot = Math.max(yBaseP + 0.03, oculusCY - notchR * 0.85);
    // Wait: make the lower solid pediment wall span continuously across left & right below the circular cutout,
    // and only split into left/right wings above yNotchBot!
    const u0W = Math.min(uOuter, uInnerTop);
    const u1W = Math.max(uOuter, uInnerTop);
    // Sloped outer pediment edge from (uOuter, yBaseP) up to (uInnerTop, yPeak)
    // Split into clean watertight quads between outer slope and inner circular oculus curve!
    // Front (+v) & rear (-v) pediment wing faces:
    const fCol = granHi;
    const rCol = shade(granite, 0.90);
    const sCol = shade(granite, 0.95);
    const topCol = shade(granHi, 1.06);

    // Outer sloped triangle/trapezoid wing (from uOuter to uInnerTop)
    // At x = uOuter: height is yBaseP .. yBaseP + pedH * 0.24 (eave cheek)
    // At x = uInnerTop: height is yBaseP .. yPeak
    const yEave = yBaseP + pedH * 0.24;
    if (side === -1) {
      // Front face (+v)
      f.quad(s, [uOuter, yBaseP, pedHalfD], [uInnerTop, yBaseP, pedHalfD], [uInnerTop, yPeak, pedHalfD], [uOuter, yEave, pedHalfD], fCol);
      // Back face (-v)
      f.quad(s, [uInnerTop, yBaseP, -pedHalfD], [uOuter, yBaseP, -pedHalfD], [uOuter, yEave, -pedHalfD], [uInnerTop, yPeak, -pedHalfD], rCol);
      // Outer side cheek (-u)
      f.quad(s, [uOuter, yBaseP, -pedHalfD], [uOuter, yBaseP, pedHalfD], [uOuter, yEave, pedHalfD], [uOuter, yEave, -pedHalfD], sCol);
      // Sloped top coping
      f.quad(s, [uOuter, yEave, pedHalfD], [uInnerTop, yPeak, pedHalfD], [uInnerTop, yPeak, -pedHalfD], [uOuter, yEave, -pedHalfD], topCol);
      // Inner vertical return down to oculus rim
      f.quad(s, [uInnerTop, yBaseP, pedHalfD], [uInnerTop, yBaseP, -pedHalfD], [uInnerTop, yPeak, -pedHalfD], [uInnerTop, yPeak, pedHalfD], granDark);
    } else {
      // Front face (+v)
      f.quad(s, [uInnerTop, yBaseP, pedHalfD], [uOuter, yBaseP, pedHalfD], [uOuter, yEave, pedHalfD], [uInnerTop, yPeak, pedHalfD], fCol);
      // Back face (-v)
      f.quad(s, [uOuter, yBaseP, -pedHalfD], [uInnerTop, yBaseP, -pedHalfD], [uInnerTop, yPeak, -pedHalfD], [uOuter, yEave, -pedHalfD], rCol);
      // Outer side cheek (+u)
      f.quad(s, [uOuter, yBaseP, pedHalfD], [uOuter, yBaseP, -pedHalfD], [uOuter, yEave, -pedHalfD], [uOuter, yEave, pedHalfD], sCol);
      // Sloped top coping
      f.quad(s, [uInnerTop, yPeak, pedHalfD], [uOuter, yEave, pedHalfD], [uOuter, yEave, -pedHalfD], [uInnerTop, yPeak, -pedHalfD], topCol);
      // Inner vertical return
      f.quad(s, [uInnerTop, yBaseP, -pedHalfD], [uInnerTop, yBaseP, pedHalfD], [uInnerTop, yPeak, pedHalfD], [uInnerTop, yPeak, -pedHalfD], granDark);
    }
    void u0W;
    void u1W;
    void yNotchBot;
  }

  // Curved lower saddle forming the circular Chippendale oculus cutout between -notchR and +notchR!
  for (let i = 0; i < curveSegs; i++) {
    // Bottom semicircle from left (-notchR) down to nadir and up to right (+notchR)
    const a0 = Math.PI + (i / curveSegs) * Math.PI;
    const a1 = Math.PI + ((i + 1) / curveSegs) * Math.PI;
    const uA = Math.cos(a0) * notchR;
    const yA = Math.max(yBaseP + 0.025, oculusCY + Math.sin(a0) * notchR * 0.65);
    const uB = Math.cos(a1) * notchR;
    const yB = Math.max(yBaseP + 0.025, oculusCY + Math.sin(a1) * notchR * 0.65);
    // Front (+v) & Back (-v) saddle wall under the circular oculus
    f.quad(s, [uA, yBaseP, pedHalfD], [uB, yBaseP, pedHalfD], [uB, yB, pedHalfD], [uA, yA, pedHalfD], granHi);
    f.quad(s, [uB, yBaseP, -pedHalfD], [uA, yBaseP, -pedHalfD], [uA, yA, -pedHalfD], [uB, yB, -pedHalfD], shade(granite, 0.90));
    // Concave curved oculus trough top face!
    f.quad(s, [uA, yA, pedHalfD], [uB, yB, pedHalfD], [uB, yB, -pedHalfD], [uA, yA, -pedHalfD], shade(granHi, 1.04));
  }

  // Subtle architectural glazed night uplight inside the Chippendale circular oculus cutout (dark glass by day, warm glow at night)
  f.box(
    f.b.g,
    0,
    Math.max(yBaseP + 0.035, oculusCY - notchR * 0.58),
    0,
    notchR * 0.90,
    0.018,
    pedHalfD * 1.3,
    dayGlassTint(glass, WARM_LIT, on, 0.16),
    { e: on ? 0.58 : 0 }
  );
}
