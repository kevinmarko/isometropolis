/**
 * 3D builders for Phase 3 content structures:
 *  1. `fishing_wharf` (1×1, Age I+, coastal/waterfront):
 *     Timber pilings & weathered cedar plank deck projecting toward water, gabled bait/net boathouse
 *     with slate roof, wooden jib crane/hoist, stacked fish crates & drying racks, warm harbor lanterns.
 *  2. `cannery` (2×2, Age II+, industrial food-processing hall):
 *     Red-brick & corrugated-iron waterfront factory hall with sawtooth clerestory roof, tall brick
 *     boiler smokestack, loading dock canopy with crates/barrels, elevated timber water tank, warm
 *     industrial window glow & steady dock floodlamps at night.
 *  3. `commemorative_plaza` (2×2, Age II+, World Expo / Summer Games permanent civic landmark plaza):
 *     Travertine radial-paved ceremonial plaza, stepped central bronze globe/torch monument & fountain
 *     basin, 4 festive banner pylons & classical pergolas, ornamental cypress planters, steady ceremonial
 *     architectural floodlights at night.
 *
 * All three use the merged vertex-color `GeoBatch` architecture with `keepColours`, zero `Math.random()`,
 * zero coplanar overlapping faces, zero vertices in the 7 Hz neon flicker band `[0.90, 2.0]`, and zero
 * emissive vertices whenever `lit === 0`, `abandoned`, `damaged`, or `scorched`.
 */
import { rgb, shade, type GeoBatch, type RGB, type V3 } from '../geoKit.ts';
import { FLOOD_CROWN_E, FLOOD_LAMP_E, FLOOD_WASH_E, floodWash, floodlights } from './landmarks.ts';
import {
  ELEV_UNIT,
  P,
  WATER_Y,
  WIN_DAY,
  cargoCrates,
  detail,
  farOnly,
  isWaterTile,
  keepColours,
  lampPost,
  mooringBollard,
  orientedFrame,
  pad,
  pierPilings,
  pitchedRoof,
  smokePuffs,
  tintCol,
  weatherCol,
  type Frame,
  type Lot,
} from './kit.ts';
import { barrels, crateStack, hoseCoil } from './civicKit.ts';

export type Phase3StructureType = 'fishing_wharf' | 'cannery' | 'commemorative_plaza';

/** Warm industrial / boathouse window schedule tag (strictly inside `[0.23, 0.88]`, never neon `[0.90, 2.0]`). */
export const WINDOW_WARM_E = 0.55;

/* ------------------------------------------------------------------------------------------ */
/* Shared palettes                                                                             */
/* ------------------------------------------------------------------------------------------ */
const CEDAR_DECK = rgb('#a97d54');
const CEDAR_SIDE = rgb('#7d5a3b');
const CEDAR_PLANK = rgb('#8f6845');
const PILING_WOOD = rgb('#5d422d');
const BOATHOUSE_WALLS: readonly RGB[] = [
  rgb('#8c6b48'), // Age I weathered timber
  rgb('#73828a'), // Age II coastal slate-blue clapboard
  rgb('#667b87'), // Age III harbor clapboard
];
const SLATE_ROOF = rgb('#4a5562');
const SLATE_TRIM = rgb('#39414a');
const STONE_APRON = rgb('#a89f8d');
const STONE_DARK = rgb('#8a8272');
const FISH_ICE = rgb('#9fc2cc');
const NET_SAGE = rgb('#567367');
const LANTERN_WARM = rgb('#ffebc2');
const WIN_WARM_TINT = rgb('#ffe1a0');
const GLASS_OFF = rgb('#3a4857');

const BRICK_RED = rgb('#9c4436');
const BRICK_DARK = rgb('#7c3429');
const CORRUGATED_IRON = rgb('#8a9299');
const CORRUGATED_DARK = rgb('#666e75');
const CONCRETE_PAD = rgb('#a8a397');
const ASPHALT_DOCK = rgb('#54585e');
const LIMESTONE_TRIM = rgb('#d4cab4');
const REDWOOD_TANK = rgb('#8a5438');
const TIN_CRATE = rgb('#b98d59');
const TIN_LABEL = rgb('#c85a3a');

const TRAVERTINE = rgb('#dfd6c3');
const TRAVERTINE_DARK = rgb('#bfb39b');
const MARBLE_IVORY = rgb('#efe9dc');
const MARBLE_BRIGHT = rgb('#f5f1e8');
const PLAZA_RAY = rgb('#cbbba0');
const BRONZE_DARK = rgb('#5d482d');
const BRONZE_WARM = rgb('#9e773a');
const GOLD_LEAF = rgb('#deb852');
const GOLD_HI = rgb('#f0d070');
const WATER_AZURE = rgb('#4995b2');
const CYPRESS_DARK = rgb('#2d5a34');
const CYPRESS_MID = rgb('#3b7040');
const CYPRESS_HI = rgb('#4a824a');

/* ------------------------------------------------------------------------------------------ */
/* Geometry helper: slanted square strut (open-ended, outward-facing normals)                  */
/* ------------------------------------------------------------------------------------------ */
function emitStrut(f: Frame, bat: GeoBatch, a: V3, b: V3, halfW: number, col: RGB): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  const d: V3 = [dx / len, dy / len, dz / len];
  const ref: V3 = Math.abs(d[1]) > 0.85 ? [1, 0, 0] : [0, 1, 0];
  const cross = (p: V3, q: V3): V3 => [
    p[1] * q[2] - p[2] * q[1],
    p[2] * q[0] - p[0] * q[2],
    p[0] * q[1] - p[1] * q[0],
  ];
  const norm = (p: V3): V3 => {
    const l = Math.hypot(p[0], p[1], p[2]) || 1;
    return [p[0] / l, p[1] / l, p[2] / l];
  };
  const p1 = norm(cross(d, ref));
  const p2 = norm(cross(d, p1));
  const sg: ReadonlyArray<readonly [number, number]> = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ];
  const ring = (c: V3): V3[] =>
    sg.map(
      ([s1, s2]) =>
        [
          c[0] + (p1[0] * s1 + p2[0] * s2) * halfW,
          c[1] + (p1[1] * s1 + p2[1] * s2) * halfW,
          c[2] + (p1[2] * s1 + p2[2] * s2) * halfW,
        ] as V3
    );
  const ra = ring(a);
  const rb = ring(b);
  const mid: V3 = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const A = ra[i];
    const B = ra[j];
    const C = rb[j];
    const D = rb[i];
    const e1: V3 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const e2: V3 = [C[0] - B[0], C[1] - B[1], C[2] - B[2]];
    const n = cross(e1, e2);
    const cx = (A[0] + B[0] + C[0] + D[0]) * 0.25 - mid[0];
    const cy = (A[1] + B[1] + C[1] + D[1]) * 0.25 - mid[1];
    const cz = (A[2] + B[2] + C[2] + D[2]) * 0.25 - mid[2];
    if (n[0] * cx + n[1] * cy + n[2] * cz >= 0) f.quad(bat, A, B, C, D, col);
    else f.quad(bat, B, A, D, C, col);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* 1. Fishing Wharf (1×1, Age I+, coastal/waterfront)                                          */
/* ------------------------------------------------------------------------------------------ */
function buildFishingWharfRaw(lot: Lot): void {
  const waterIdx = lot.waterWorld.findIndex(Boolean);
  const rot = lot.userRotated ? lot.f.rot : waterIdx >= 0 ? waterIdx : lot.f.rot;
  const frontIsWater = lot.waterWorld[rot];
  const onWater = isWaterTile(lot.t);
  const { f, hu, hv } = orientedFrame(lot, rot);
  const s = f.b.s;
  const m = f.b.m;
  const g = f.b.g;
  const e = f.b.e;
  const boarded = lot.abandoned || lot.damaged || lot.scorched || lot.t.terrain === 'scorched';
  const on = lot.lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const eraIdx = Math.max(0, Math.min(BOATHOUSE_WALLS.length - 1, lot.era - 1));
  const seed = lot.tx * 137 + lot.ty * 31;

  const sc = Math.min(1, Math.min(hu, hv) / 0.5);
  const k = (val: number): number => val * sc;

  const deckCol = wc(tintCol(lot, CEDAR_DECK, 301));
  const deckSide = wc(tintCol(lot, CEDAR_SIDE, 303));
  const plankCol = wc(CEDAR_PLANK);
  const pilingCol = wc(PILING_WOOD);
  const wallCol = wc(tintCol(lot, BOATHOUSE_WALLS[eraIdx], 305));
  const roofCol = wc(SLATE_ROOF);
  const trimCol = wc(SLATE_TRIM);
  const apronCol = wc(STONE_APRON);
  const apronDark = wc(STONE_DARK);

  // Landward stone apron (-v) + cantilevered weathered cedar plank wharf deck (+v toward water).
  // Strictly inside [-0.47, 0.47] in both u and v.
  const apronBaseY = onWater ? Math.max(0, WATER_Y - lot.y0 + 0.02) : 0;
  const apronH = 0.024;
  const apronTop = apronBaseY + apronH;
  const wharfBotY = onWater ? WATER_Y - 0.16 - lot.y0 : frontIsWater ? -ELEV_UNIT - 0.16 : 0;
  const deckY = apronTop;
  const deckThick = 0.024;
  const deckTop = deckY + deckThick;

  // Stone landward apron (-0.46..0.06)
  f.rbox(s, -k(0.46), -k(0.46), k(0.46), k(0.06), apronBaseY, apronH, apronDark, { top: apronCol });
  if (onWater) {
    pierPilings(f, -k(0.43), -k(0.43), k(0.43), k(0.04), apronBaseY, true, {
      botY: wharfBotY,
      step: 0.22,
      r: k(0.018),
      col: pilingCol,
      crossBrace: true,
    });
  }

  // Timber pilings supporting the seaward cedar wharf deck (v = 0.07..0.46)
  pierPilings(f, -k(0.43), k(0.08), k(0.43), k(0.45), deckY, true, {
    botY: wharfBotY,
    step: 0.18,
    r: k(0.019),
    col: pilingCol,
    crossBrace: frontIsWater || onWater,
  });

  // Cedar plank wharf deck projecting toward water (disjoint from apron at v = 0.062..0.465)
  f.rbox(s, -k(0.455), k(0.062), k(0.455), k(0.465), deckY, deckThick, deckSide, { top: deckCol });

  // Raised timber edge stringers & weathered deck planks (near detail; strictly above deckTop)
  detail(f, () => {
    f.rbox(s, -k(0.45), k(0.435), k(0.45), k(0.46), deckTop, 0.014, pilingCol, { top: deckSide });
    for (let i = 0; i < 5; i++) {
      const pv = k(0.095 + i * 0.066);
      f.rbox(s, -k(0.43), pv, k(0.43), pv + k(0.014), deckTop, 0.003, plankCol);
    }
  });

  // Mooring bollards at seaward wharf corners
  mooringBollard(f, -k(0.39), k(0.415), deckTop, 0.9 * sc);
  mooringBollard(f, k(0.39), k(0.415), deckTop, 0.9 * sc);

  // ---- Gabled Bait & Net Boathouse (back-left quadrant, on apronTop) ----
  const bu0 = -k(0.42);
  const bu1 = k(0.11);
  const bv0 = -k(0.42);
  const bv1 = k(0.02);
  const plinthH = 0.024;
  const wallY = apronTop + plinthH;
  const wallH = 0.175;
  const wallTop = wallY + wallH;

  f.rbox(s, bu0 - k(0.01), bv0 - k(0.01), bu1 + k(0.01), bv1 + k(0.01), apronTop, plinthH, apronDark, {
    top: apronCol,
  });
  f.rbox(s, bu0, bv0, bu1, bv1, wallY, wallH, wallCol, { top: shade(wallCol, 0.9) });
  pitchedRoof(f, bu0, bv0, bu1, bv1, wallTop, 0.135, roofCol, {
    kind: 'gable',
    ridgeU: false,
    overhang: k(0.024),
    trim: trimCol,
    gableWall: shade(wallCol, 0.96),
  });

  // Double boathouse doors facing +v (waterfront), strictly proud of bv1
  const doorU = (bu0 + bu1) * 0.5;
  f.box(s, doorU, wallY, bv1 + k(0.007), k(0.18), 0.125, k(0.012), trimCol);
  f.box(s, doorU, wallY, bv1 + k(0.010), k(0.145), 0.112, k(0.012), wc(P.door));
  // Side bait-shop window on +u wall (warm glow when lit, dark glass when dark)
  const winV = (bv0 + bv1) * 0.5;
  f.face(
    on ? g : g,
    bu1,
    winV,
    1,
    0,
    -k(0.07),
    k(0.07),
    wallY + 0.055,
    wallY + 0.13,
    on ? WIN_WARM_TINT : WIN_DAY,
    on ? WINDOW_WARM_E : 0,
    0.005
  );
  // Rear gable window on -v wall
  f.face(
    g,
    doorU,
    bv0,
    0,
    -1,
    -k(0.065),
    k(0.065),
    wallY + 0.06,
    wallY + 0.125,
    on ? WIN_WARM_TINT : WIN_DAY,
    on ? WINDOW_WARM_E : 0,
    0.005
  );

  // Small brick stove chimney on the rear roof slope (static cap, no smoke on dark/boarded lots)
  detail(f, () => {
    const chU = bu0 + k(0.11);
    const chV = bv0 + k(0.12);
    f.box(s, chU, wallTop + 0.04, chV, k(0.054), 0.13, k(0.054), wc(BRICK_RED), { top: wc(BRICK_DARK) });
    f.box(s, chU, wallTop + 0.17, chV, k(0.066), 0.012, k(0.066), wc(LIMESTONE_TRIM));
  });

  // ---- Wooden Jib Crane / Hoist (seaward +u wharf corner) ----
  const crU = k(0.29);
  const crV = k(0.24);
  f.box(s, crU, deckTop, crV, k(0.085), 0.024, k(0.085), apronDark, { top: apronCol });
  f.cyl(s, crU, deckTop + 0.024, crV, k(0.019), 0.185, pilingCol, 6, k(0.016));
  const jibTip: V3 = [crU - k(0.02), deckTop + 0.275, crV + k(0.185)];
  emitStrut(f, s, [crU, deckTop + 0.12, crV], jibTip, k(0.011), deckSide);
  emitStrut(f, m, [crU, deckTop + 0.205, crV], jibTip, k(0.0045), wc(P.steelDark));
  detail(f, () => {
    // Hoist cable & hanging fish basket strictly inside lot (v <= 0.44)
    f.cyl(m, jibTip[0], deckTop + 0.125, jibTip[2], k(0.0035), 0.15, wc(P.steelDark), 5);
    f.box(s, jibTip[0], deckTop + 0.085, jibTip[2], k(0.055), 0.04, k(0.055), deckCol, { top: wc(FISH_ICE) });
  });

  // ---- Stacked Fish Crates, Brine Barrels & Net Drying Rack ----
  cargoCrates(f, -k(0.23), k(0.23), deckTop, seed + 11, { count: 3, scale: 1.05 * sc, barrels: true });
  detail(f, () => {
    // Open ice-packed fish trays near the boathouse doors
    for (let i = 0; i < 2; i++) {
      f.box(s, -k(0.03) + i * k(0.075), deckTop, k(0.175), k(0.062), 0.026, k(0.048), deckCol, {
        top: wc(FISH_ICE),
      });
    }
    // Timber net & fish drying rack on landward +u yard (u = 0.19..0.41, v = -0.34..-0.14)
    const rU0 = k(0.20);
    const rU1 = k(0.41);
    const rV = -k(0.24);
    for (const pu of [rU0, rU1]) {
      f.box(s, pu, apronTop, rV, k(0.016), 0.145, k(0.016), pilingCol);
    }
    f.box(s, (rU0 + rU1) * 0.5, apronTop + 0.132, rV, rU1 - rU0 + k(0.024), 0.014, k(0.014), deckSide);
    if (!boarded) {
      // Draped fishing net (disjoint thin volume, never coplanar with posts)
      f.box(s, (rU0 + rU1) * 0.5, apronTop + 0.036, rV + k(0.012), rU1 - rU0 - k(0.032), 0.094, k(0.006), wc(NET_SAGE));
    }
  });

  // ---- Working-quay dressing: fish sign, cork floats, rope coils, an upturned dinghy and stores ----
  detail(f, () => {
    // Painted fish shop sign in the front gable
    const fy = wallTop + 0.045;
    const fv = bv1 + 0.006;
    const fishCol = wc(rgb('#e2b84a'));
    f.quad(s, [doorU - k(0.05), fy, fv], [doorU - k(0.012), fy - 0.022, fv], [doorU + k(0.035), fy, fv], [doorU - k(0.012), fy + 0.022, fv], fishCol);
    f.tri(s, [doorU + k(0.035), fy, fv], [doorU + k(0.062), fy - 0.02, fv], [doorU + k(0.062), fy + 0.02, fv], fishCol);
    // Weathervane fish on the ridge
    f.cyl(m, doorU, wallTop + 0.135, bv1 - k(0.05), k(0.004), 0.05, wc(P.steelDark), 4);
    f.box(m, doorU, wallTop + 0.172, bv1 - k(0.05), k(0.055), 0.012, k(0.006), wc(P.copper));
    if (boarded) return;
    // Cork floats strung along the side and back walls
    for (let i = 0; i < 3; i++) {
      const col = wc(i % 2 ? rgb('#e9e4d6') : rgb('#d24a3a'));
      f.box(s, bu1 + k(0.012), wallY + 0.028 + (i % 2) * 0.012, bv0 + k(0.07 + i * 0.05), k(0.018), 0.022, k(0.022), col);
      f.box(s, bu0 + k(0.08 + i * 0.07), wallY + 0.03 + (i % 2) * 0.012, bv0 - k(0.012), k(0.022), 0.022, k(0.018), col);
    }
    // Upturned dinghy on trestles at the back of the apron
    const boatCol = wc(rgb('#3f7f9a'));
    for (const du of [-0.07, 0.07]) f.box(s, k(0.29 + du), apronTop, -k(0.39), k(0.016), 0.02, k(0.08), pilingCol);
    f.prismU(s, k(0.18), k(0.4), -k(0.435), -k(0.345), apronTop + 0.02, 0.042, boatCol);
    f.box(s, k(0.29), apronTop + 0.06, -k(0.39), k(0.2), 0.008, k(0.012), wc(rgb('#e9e4d6')));
    hoseCoil(f, k(0.16), k(0.36), deckTop, k(0.026), wc(rgb('#c6ad78')));
    hoseCoil(f, -k(0.12), k(0.36), deckTop, k(0.022), wc(rgb('#c6ad78')));
    barrels(f, k(0.24), -k(0.1), apronTop, 2, wc(rgb('#7c5a3a')));
    crateStack(f, k(0.36), -k(0.04), apronTop, wc(CEDAR_DECK));
    // Lobster pots stacked by the back door side
    for (const [du, dy] of [[0, 0], [0.055, 0], [0.027, 0.028]]) {
      f.box(s, -k(0.33) + k(du), deckTop + dy, k(0.12), k(0.048), 0.027, k(0.038), wc(NET_SAGE), { top: wc(rgb('#c6ad78')) });
    }
  });

  // ---- Steady Warm Harbor Lantern Accents (`FLOOD_LAMP_E`, zero neon flicker) ----
  if (!boarded) {
    // Boathouse doorway bracket lantern
    const lu = doorU + k(0.115);
    const lv = bv1 + k(0.02);
    f.box(m, lu, wallY + 0.135, bv1 + k(0.01), k(0.008), 0.008, k(0.02), wc(P.steelDark));
    if (on) {
      f.box(e, lu, wallY + 0.105, lv, k(0.02), 0.03, k(0.02), LANTERN_WARM, { e: FLOOD_LAMP_E });
    } else {
      f.box(s, lu, wallY + 0.105, lv, k(0.02), 0.03, k(0.02), GLASS_OFF);
    }
    // Wharf-head lantern post on seaward-left edge
    lampPost(f, -k(0.38), k(0.32), deckTop, 0.11, on);
  }
}

export const buildFishingWharf = keepColours(buildFishingWharfRaw);

/* ------------------------------------------------------------------------------------------ */
/* 2. Waterfront Cannery (2×2, Age II+, industrial food-processing hall)                       */
/* ------------------------------------------------------------------------------------------ */
function buildCanneryRaw(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const m = f.b.m;
  const g = f.b.g;
  const e = f.b.e;
  const boarded = abandoned || damaged || lot.scorched || lot.t.terrain === 'scorched';
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 151 + lot.ty * 53;

  const sc = Math.min(1, Math.min(hu, hv));
  const k = (val: number): number => val * sc;

  const brick = wc(tintCol(lot, BRICK_RED, 321));
  const brickDark = wc(BRICK_DARK);
  const iron = wc(CORRUGATED_IRON);
  const ironDark = wc(CORRUGATED_DARK);
  const conc = wc(CONCRETE_PAD);
  const asphalt = wc(ASPHALT_DOCK);
  const trim = wc(LIMESTONE_TRIM);
  const woodTank = wc(REDWOOD_TANK);

  // 1. Industrial yard concrete pad & front loading apron (strictly inside [-0.95, 0.95])
  const padH = 0.020;
  pad(f, -k(0.95), -k(0.95), k(0.95), k(0.95), conc, 0, padH);
  // Front asphalt truck apron resting cleanly on top of padH (no bottom face)
  f.rbox(s, -k(0.88), k(0.52), k(0.88), k(0.90), padH, 0.006, asphalt, { top: shade(asphalt, 1.06) });

  // 2. Main Red-Brick & Corrugated-Iron Factory Hall (u: -0.86..0.44, v: -0.84..0.28)
  const hu0 = -k(0.86);
  const hu1 = k(0.44);
  const hv0 = -k(0.84);
  const hv1 = k(0.28);
  const plinthH = 0.052;
  const wallY = padH + plinthH;
  const wallH = 0.36;
  const wallTop = wallY + wallH;

  // Foundation stone plinth
  f.rbox(s, hu0 - k(0.018), hv0 - k(0.018), hu1 + k(0.018), hv1 + k(0.018), padH, plinthH, shade(conc, 0.84), {
    top: trim,
  });
  // Main brick hall walls
  f.rbox(s, hu0, hv0, hu1, hv1, wallY, wallH, brick, { top: ironDark });

  // Limestone horizontal belt course & upper eaves cornice (strictly proud of brick walls)
  const beltY = wallY + 0.185;
  f.rbox(s, hu0 - k(0.012), hv0 - k(0.012), hu1 + k(0.012), hv1 + k(0.012), beltY, 0.022, trim, {
    top: shade(trim, 1.06),
  });
  // Projecting brick pilasters on +v, -v, and -u walls (proud by 0.014, split cleanly below/above belt course)
  const pilUs = [hu0 + k(0.05), hu0 + k(0.45), hu0 + k(0.85), hu1 - k(0.05)];
  for (const pu of pilUs) {
    for (const pv of [hv0 - k(0.014), hv1 + k(0.014)]) {
      f.box(s, pu, wallY, pv, k(0.055), beltY - wallY, k(0.018), brickDark);
      f.box(s, pu, beltY + 0.022, pv, k(0.055), wallTop - (beltY + 0.022), k(0.018), brickDark);
    }
  }
  for (const pv of [hv0 + k(0.06), hv0 + k(0.40), hv0 + k(0.74), hv1 - k(0.06)]) {
    f.box(s, hu0 - k(0.014), wallY, pv, k(0.018), beltY - wallY, k(0.055), brickDark);
    f.box(s, hu0 - k(0.014), beltY + 0.022, pv, k(0.018), wallTop - (beltY + 0.022), k(0.055), brickDark);
  }

  // Industrial factory windows (upper & lower bands) with warm night glow (`WINDOW_WARM_E = 0.55`)
  const winCol = on ? WIN_WARM_TINT : WIN_DAY;
  const winEmis = on ? WINDOW_WARM_E : 0;
  // Upper-story windows on front (+v) and rear (-v) facades
  for (let i = 0; i < 3; i++) {
    const cu = hu0 + k(0.25 + i * 0.40);
    f.face(g, cu, hv1, 0, 1, -k(0.11), k(0.11), beltY + 0.045, wallTop - 0.032, winCol, winEmis, 0.005);
    f.face(g, cu, hv0, 0, -1, -k(0.11), k(0.11), beltY + 0.045, wallTop - 0.032, winCol, winEmis, 0.005);
    // Lower-story windows on rear (-v)
    f.face(g, cu, hv0, 0, -1, -k(0.11), k(0.11), wallY + 0.04, beltY - 0.025, winCol, winEmis, 0.005);
  }
  // West (-u) facade factory windows (two tiers)
  for (let i = 0; i < 3; i++) {
    const cv = hv0 + k(0.23 + i * 0.34);
    f.face(g, hu0, cv, -1, 0, -k(0.10), k(0.10), wallY + 0.04, beltY - 0.025, winCol, winEmis, 0.005);
    f.face(g, hu0, cv, -1, 0, -k(0.10), k(0.10), beltY + 0.045, wallTop - 0.032, winCol, winEmis, 0.005);
  }

  // 3. Sawtooth Clerestory Roof (4 corrugated-iron teeth with glazed +v clerestory skylights)
  const sawN = 4;
  const sawH = 0.145;
  const su0 = hu0 + k(0.02);
  const su1 = hu1 - k(0.02);
  const sv0 = hv0 + k(0.02);
  const sv1 = hv1 - k(0.02);
  const sawDv = (sv1 - sv0) / sawN;
  const roofBaseY = wallTop + 0.004;
  // Low parapet curb rim framing the sawtooth bay on east/west edges
  f.rbox(s, hu0, hv0, hu0 + k(0.02), hv1, wallTop, 0.036, brickDark, { top: trim });
  f.rbox(s, hu1 - k(0.02), hv0, hu1, hv1, wallTop, 0.036, brickDark, { top: trim });

  for (let i = 0; i < sawN; i++) {
    const va = sv0 + i * sawDv;
    const vb = va + sawDv - k(0.004);
    const slopeCol = shade(iron, i % 2 === 0 ? 1.02 : 0.94);
    // Sloped corrugated iron back slope (rises from va to vb)
    f.quad(s, [su1, roofBaseY, va], [su0, roofBaseY, va], [su0, roofBaseY + sawH, vb], [su1, roofBaseY + sawH, vb], slopeCol);
    // Vertical glazed clerestory face on +v side of each tooth
    f.face(
      g,
      (su0 + su1) * 0.5,
      vb,
      0,
      1,
      -(su1 - su0) * 0.48,
      (su1 - su0) * 0.48,
      roofBaseY + 0.012,
      roofBaseY + sawH - 0.012,
      winCol,
      winEmis,
      0.002
    );
    // East & west triangular gable end walls closing each sawtooth bay
    f.tri(s, [su1, roofBaseY, va], [su1, roofBaseY + sawH, vb], [su1, roofBaseY, vb], ironDark);
    f.tri(s, [su0, roofBaseY, va], [su0, roofBaseY, vb], [su0, roofBaseY + sawH, vb], ironDark);
    // Ridge metal flashing cap
    detail(f, () => {
      f.rbox(m, su0, vb - k(0.01), su1, vb + k(0.006), roofBaseY + sawH, 0.01, ironDark);
    });
  }

  // 4. East Boiler House Annex & Tall Brick Smokestack (u: 0.48..0.88, v: -0.82..-0.20)
  const bx0 = k(0.48);
  const bx1 = k(0.88);
  const bvA = -k(0.82);
  const bvB = -k(0.20);
  const boilerH = 0.24;
  f.rbox(s, bx0, bvA, bx1, bvB, padH, boilerH, brickDark, { top: ironDark });
  pitchedRoof(f, bx0, bvA, bx1, bvB, padH + boilerH, 0.075, iron, {
    kind: 'gable',
    ridgeU: false,
    overhang: k(0.016),
    trim: ironDark,
    gableWall: brickDark,
  });
  // Boiler-house arched east window
  f.face(g, bx1, (bvA + bvB) * 0.5, 1, 0, -k(0.11), k(0.11), padH + 0.09, padH + 0.19, winCol, winEmis, 0.005);

  // Tall tapering brick boiler smokestack rising from heavy square plinth at (0.70, -0.56)
  const stU = k(0.70);
  const stV = -k(0.56);
  const stackBaseH = 0.28;
  f.box(s, stU, padH, stV, k(0.17), stackBaseH, k(0.17), brick, { top: trim });
  const shaftY = padH + stackBaseH;
  const shaftH = 0.60;
  f.cyl(s, stU, shaftY, stV, k(0.072), shaftH, brick, 8, k(0.048), brickDark);
  // Limestone crown band & iron flue collar
  const crownY = shaftY + shaftH;
  f.cyl(s, stU, crownY, stV, k(0.062), 0.032, trim, 8, k(0.064), shade(trim, 0.85));
  detail(f, () => {
    for (const frac of [0.35, 0.68]) {
      const rBand = k(0.072 - frac * 0.024) + k(0.006);
      f.cyl(m, stU, shaftY + shaftH * frac, stV, rBand, 0.012, wc(P.steelDark), 8, rBand);
    }
  });
  // Animated rising boiler steam/smoke plume ONLY when active & lit (zero emissive on dark/abandoned/damaged/scorched lots)
  if (on) {
    smokePuffs(f, stU, crownY + 0.036, stV, k(0.048), 4, rgb('#d9d7d0'), 7, 4);
  }

  // 5. Elevated Redwood Water Tank on Steel Trestle (u: 0.70, v: 0.08)
  const wtU = k(0.70);
  const wtV = k(0.08);
  f.box(s, wtU, padH, wtV, k(0.24), 0.026, k(0.24), shade(conc, 0.85), { top: conc });
  const legBase = padH + 0.026;
  const legH = 0.22;
  for (const [su, sv] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    f.box(m, wtU + su * k(0.078), legBase, wtV + sv * k(0.078), k(0.016), legH, k(0.016), wc(P.steelDark));
  }
  const tankY = legBase + legH;
  f.cyl(s, wtU, tankY, wtV, k(0.115), 0.165, woodTank, 10, k(0.115), shade(woodTank, 0.88));
  detail(f, () => {
    for (const dy of [0.035, 0.085, 0.135]) {
      f.cyl(m, wtU, tankY + dy, wtV, k(0.12), 0.008, wc(P.steelDark), 10, k(0.12));
    }
  });
  f.cyl(m, wtU, tankY + 0.165, wtV, k(0.128), 0.068, ironDark, 10, k(0.006));

  // 6. Front Loading Dock Platform, Canopy, Freight Bays & Crates/Barrels (v: 0.28..0.52)
  const dockY = padH + 0.006;
  const dockH = 0.056;
  const dockTop = dockY + dockH;
  f.rbox(s, hu0 + k(0.04), hv1 + k(0.018), hu1 - k(0.04), k(0.51), dockY, dockH, shade(conc, 0.82), { top: conc });

  // Three corrugated steel loading bay doors on front brick wall (proud of hv1)
  for (let i = 0; i < 3; i++) {
    const du = hu0 + k(0.25 + i * 0.40);
    f.face(m, du, hv1, 0, 1, -k(0.11), k(0.11), dockTop + 0.004, beltY - 0.014, ironDark, 0, 0.005);
  }

  // Loading dock canopy supported by steel posts
  const canY = beltY - 0.002;
  const canFrontY = canY - 0.024;
  for (const cu of [hu0 + k(0.08), hu0 + k(0.45), hu0 + k(0.85), hu1 - k(0.08)]) {
    f.box(m, cu, dockTop, k(0.48), k(0.018), canFrontY - dockTop, k(0.018), wc(P.steelDark));
  }
  f.quad(
    m,
    [hu0 + k(0.02), canFrontY, k(0.54)],
    [hu1 - k(0.02), canFrontY, k(0.54)],
    [hu1 - k(0.02), canY, hv1 + k(0.022)],
    [hu0 + k(0.02), canY, hv1 + k(0.022)],
    iron
  );
  // Canopy front fascia trim
  f.rbox(m, hu0 + k(0.02), k(0.532), hu1 - k(0.02), k(0.548), canFrontY - 0.012, 0.016, ironDark);

  // Steady warm loading-dock overhead lamps (`FLOOD_LAMP_E`, dark when unlit/boarded/scorched)
  if (!boarded) {
    for (let i = 0; i < 3; i++) {
      const lu = hu0 + k(0.25 + i * 0.40);
      if (on) {
        f.box(e, lu, canFrontY - 0.024, k(0.49), k(0.044), 0.012, k(0.024), LANTERN_WARM, { e: FLOOD_LAMP_E });
      } else {
        f.box(s, lu, canFrontY - 0.024, k(0.49), k(0.044), 0.012, k(0.024), GLASS_OFF);
      }
    }
    // Two front yard industrial lamp posts
    lampPost(f, -k(0.84), k(0.82), padH + 0.006, 0.14, on);
    lampPost(f, k(0.84), k(0.82), padH + 0.006, 0.14, on);
  }

  // Crates, canned-fish pallets & barrels on loading dock and side yard
  cargoCrates(f, hu0 + k(0.18), k(0.40), dockTop, seed + 17, { count: 3, scale: 1.15 * sc, barrels: true });
  cargoCrates(f, hu1 - k(0.18), k(0.40), dockTop, seed + 29, { count: 3, scale: 1.1 * sc, barrels: true });
  detail(f, () => {
    // Stacked tinned-goods shipping crates near east water tank apron
    for (let i = 0; i < 3; i++) {
      const cu = k(0.58 + (i % 2) * 0.14);
      const cv = k(0.32 + Math.floor(i / 2) * 0.12);
      f.box(s, cu, padH, cv, k(0.09), 0.068, k(0.09), wc(TIN_CRATE), { top: wc(TIN_LABEL) });
    }
  });
}

export const buildCannery = keepColours(buildCanneryRaw);

/* ------------------------------------------------------------------------------------------ */
/* 3. Commemorative Plaza (2×2, Age II+, World Expo / Summer Games civic landmark plaza)       */
/* ------------------------------------------------------------------------------------------ */
function emitCypressPlanter(f: Frame, u: number, v: number, y: number, sc: number, wc: (c: RGB) => RGB): void {
  const s = f.b.s;
  const k = (val: number): number => val * sc;
  const pH = 0.046;
  f.box(s, u, y, v, k(0.14), pH, k(0.14), wc(TRAVERTINE_DARK), { top: wc(MARBLE_IVORY) });
  // Formal dark-emerald Italian cypress spire (trunk + 3 stacked tapered cones, strictly inside planter)
  f.cyl(s, u, y + pH, v, k(0.012), 0.036, wc(P.timber), 5);
  f.cyl(s, u, y + pH + 0.032, v, k(0.046), 0.095, wc(CYPRESS_DARK), 7, k(0.034));
  f.cyl(s, u, y + pH + 0.127, v, k(0.038), 0.088, wc(CYPRESS_MID), 7, k(0.022));
  f.cyl(s, u, y + pH + 0.215, v, k(0.024), 0.075, wc(CYPRESS_HI), 7, k(0.003));
}

function buildCommemorativePlazaRaw(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const m = f.b.m;
  const g = f.b.g;
  const e = f.b.e;
  const boarded = abandoned || damaged || lot.scorched || lot.t.terrain === 'scorched';
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const wash = (emis: number, draw: (bat: GeoBatch) => void, from: GeoBatch = s): void => {
    if (!on) draw(from);
    else floodWash(lot, emis, draw, from);
  };

  const sc = Math.min(1, Math.min(hu, hv));
  const k = (val: number): number => val * sc;

  const trav = wc(TRAVERTINE);
  const travDark = wc(TRAVERTINE_DARK);
  const ivory = wc(MARBLE_IVORY);
  const marble = wc(MARBLE_BRIGHT);
  const rayCol = wc(PLAZA_RAY);
  const bronzeDark = wc(BRONZE_DARK);
  const bronze = wc(BRONZE_WARM);
  const gold = wc(GOLD_LEAF);
  const goldHi = wc(GOLD_HI);
  const bannerCol = wc(lot.civCol);

  // 1. Travertine Radial-Paved Ceremonial Plaza Slab (strictly inside [-0.95, 0.95])
  const outerH = 0.024;
  const insetH = 0.006;
  const deckY = outerH + insetH;
  f.rbox(s, -k(0.95), -k(0.95), k(0.95), k(0.95), 0, outerH, travDark, { top: trav });
  f.rbox(s, -k(0.90), -k(0.90), k(0.90), k(0.90), outerH, insetH, trav, { top: ivory });

  // Disjoint compass-rose radial paving spokes radiating outside central fountain (r = 0.45..0.84)
  detail(f, () => {
    // Cardinal spokes (N, S, E, W)
    f.rbox(s, -k(0.055), k(0.45), k(0.055), k(0.86), deckY, 0.004, rayCol);
    f.rbox(s, -k(0.055), -k(0.86), k(0.055), -k(0.45), deckY, 0.004, rayCol);
    f.rbox(s, k(0.45), -k(0.055), k(0.86), k(0.055), deckY, 0.004, rayCol);
    f.rbox(s, -k(0.86), -k(0.055), -k(0.45), k(0.055), deckY, 0.004, rayCol);
    // Diagonal medallion inlays pointing toward the 4 corner banner pylons
    for (const su of [-1, 1]) {
      for (const sv of [-1, 1]) {
        const du = su * k(0.46);
        const dv = sv * k(0.46);
        f.box(s, du, deckY, dv, k(0.11), 0.004, k(0.11), rayCol);
      }
    }
  });

  // Ground ceremonial floodlights along front edge (strictly disabled on dark/boarded/scorched lots)
  if (on) {
    floodlights(lot, f, k(0.86), k(0.86), deckY, 4);
  }

  // 2. Stepped Central Fountain Basin & Bronze Globe / Torch Monument
  const rimR = k(0.41);
  const rimH = 0.044;
  const basinTop = deckY + rimH;

  wash(FLOOD_WASH_E, (bat) => {
    f.cyl(bat, 0, deckY, 0, rimR, rimH, trav, 12, rimR, marble);
  });
  // Azure reflecting water basin sitting cleanly on basinTop
  f.cyl(g, 0, basinTop, 0, k(0.355), 0.006, wc(WATER_AZURE), 12, k(0.355));
  // Steady underwater fountain uplights (FLOOD_LAMP_E, zero neon flicker)
  if (on) {
    detail(f, () => {
      for (const [du, dv] of [
        [0.24, 0],
        [-0.24, 0],
        [0, 0.24],
        [0, -0.24],
      ]) {
        f.box(e, k(du), basinTop + 0.006, k(dv), k(0.032), 0.006, k(0.032), rgb('#a6ecff'), { e: FLOOD_LAMP_E });
      }
    });
  }

  // Stepped central marble monument plinth rising from the fountain basin
  const p1Y = basinTop + 0.006;
  const p1H = 0.068;
  const p2Y = p1Y + p1H;
  const p2H = 0.088;
  const p3Y = p2Y + p2H;
  const p3H = 0.215;
  const pedTop = p3Y + p3H;

  wash(FLOOD_WASH_E, (bat) => {
    f.cyl(bat, 0, p1Y, 0, k(0.205), p1H, travDark, 8, k(0.195), trav);
    f.cyl(bat, 0, p2Y, 0, k(0.145), p2H, ivory, 8, k(0.135), marble);
    f.cyl(bat, 0, p3Y, 0, k(0.088), p3H, marble, 8, k(0.078), ivory);
  });
  // Gilded bronze capital collar supporting the armillary globe
  const capH = 0.032;
  const globeBaseY = pedTop + capH;
  wash(
    FLOOD_CROWN_E,
    (bat) => {
      f.cyl(bat, 0, pedTop, 0, k(0.108), capH, bronze, 8, k(0.118), gold);
    },
    m
  );

  // Central World Expo Bronze Armillary Globe & Ceremonial Olympic Torch Crown
  const globeR = k(0.115);
  const globeCy = globeBaseY + globeR + 0.012;
  // Short cradle stem connecting capital to globe bottom
  f.cyl(m, 0, globeBaseY, 0, k(0.032), 0.024, bronzeDark, 8, k(0.028));
  wash(
    FLOOD_CROWN_E,
    (bat) => {
      f.ellipsoid(bat, 0, globeCy, 0, globeR, globeR, globeR, bronze, 10, 6);
      // Equatorial gilded ring strictly outside globeR
      f.cyl(bat, 0, globeCy - 0.012, 0, globeR + k(0.022), 0.024, gold, 12, globeR + k(0.022), goldHi);
    },
    m
  );
  // Armillary meridian ribs (near detail)
  detail(f, () => {
    const ringR = globeR + k(0.024);
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2;
      const a1 = ((i + 1) / 8) * Math.PI * 2;
      emitStrut(
        f,
        m,
        [Math.cos(a0) * ringR, globeCy + Math.sin(a0) * ringR, 0],
        [Math.cos(a1) * ringR, globeCy + Math.sin(a1) * ringR, 0],
        k(0.008),
        gold
      );
    }
  });
  farOnly(f, () => {
    f.cyl(m, 0, globeCy - globeR, 0, globeR * 1.05, globeR * 2, gold, 6);
  });

  // Ceremonial Torch Finial atop the globe (steady warm glow `FLOOD_LAMP_E`, dark bronze when unlit/boarded)
  const torchBaseY = globeCy + globeR + 0.004;
  f.cyl(m, 0, torchBaseY, 0, k(0.024), 0.056, bronzeDark, 6, k(0.044), gold);
  if (on) {
    f.cyl(e, 0, torchBaseY + 0.056, 0, k(0.036), 0.068, LANTERN_WARM, 6, k(0.008), LANTERN_WARM, FLOOD_LAMP_E);
  } else {
    f.cyl(m, 0, torchBaseY + 0.056, 0, k(0.034), 0.052, bronze, 6, k(0.008));
  }

  // 3. Four Festive Corner Banner Pylons (`(±0.72, ±0.72)`)
  const pylonOff = k(0.72);
  const pylonShaftH = 0.34;
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      const pu = su * pylonOff;
      const pv = sv * pylonOff;
      wash(FLOOD_WASH_E, (bat) => {
        f.box(bat, pu, deckY, pv, k(0.16), 0.042, k(0.16), travDark, { top: trav });
        f.box(bat, pu, deckY + 0.042, pv, k(0.105), pylonShaftH, k(0.105), marble, { top: ivory });
      });
      // Gilded bronze capital & orb finial
      const capY = deckY + 0.042 + pylonShaftH;
      f.box(m, pu, capY, pv, k(0.125), 0.028, k(0.125), bronze, { top: gold });
      f.cyl(m, pu, capY + 0.028, pv, k(0.026), 0.044, goldHi, 6, k(0.006));

      // Festive vertical realm banner hung proud on the inward-facing side of each pylon
      if (!boarded) {
        const bU = pu - su * k(0.062);
        f.box(s, bU, deckY + 0.11, pv, k(0.012), 0.23, k(0.064), bannerCol, { top: gold });
        // Steady architectural lantern sconce on pylon base (`FLOOD_LAMP_E`)
        const lV = pv - sv * k(0.072);
        if (on) {
          f.box(e, pu, deckY + 0.048, lV, k(0.032), 0.022, k(0.02), LANTERN_WARM, { e: FLOOD_LAMP_E });
        } else {
          f.box(s, pu, deckY + 0.048, lV, k(0.032), 0.022, k(0.02), GLASS_OFF);
        }
      }
    }
  }

  // 4. Classical Pergola Colonnades along Rear (-v) and Side (±u) Edges
  // Rear (-v) pergola colonnade spanning u = -0.44..0.44 at v = -0.76
  const pergH = 0.22;
  const pergTop = deckY + pergH;
  wash(FLOOD_WASH_E, (bat) => {
    for (const cu of [-k(0.42), -k(0.14), k(0.14), k(0.42)]) {
      f.cyl(bat, cu, deckY, -k(0.76), k(0.026), pergH, marble, 8, k(0.022));
    }
    f.rbox(bat, -k(0.48), -k(0.82), k(0.48), -k(0.70), pergTop, 0.032, ivory, { top: marble });
  });
  // Side (±u) classical pergolas spanning v = -0.36..0.36 at u = ±0.76
  wash(FLOOD_WASH_E, (bat) => {
    for (const su of [-1, 1]) {
      const cu = su * k(0.76);
      for (const cv of [-k(0.34), 0, k(0.34)]) {
        f.cyl(bat, cu, deckY, cv, k(0.025), pergH, marble, 8, k(0.021));
      }
      f.rbox(bat, cu - k(0.058), -k(0.40), cu + k(0.058), k(0.40), pergTop, 0.032, ivory, { top: marble });
    }
  });
  // Overhead pergola cross-rafters (near detail)
  detail(f, () => {
    for (let i = 0; i < 5; i++) {
      const ru = -k(0.38) + i * k(0.19);
      f.box(s, ru, pergTop + 0.032, -k(0.76), k(0.022), 0.016, k(0.16), bronze);
    }
    for (const su of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const rv = -k(0.30) + i * k(0.20);
        f.box(s, su * k(0.76), pergTop + 0.032, rv, k(0.15), 0.016, k(0.022), bronze);
      }
    }
  });

  // 5. Ornamental Cypress Planters flanking front grand entrance (+v) and rear corners
  emitCypressPlanter(f, -k(0.36), k(0.76), deckY, sc, wc);
  emitCypressPlanter(f, k(0.36), k(0.76), deckY, sc, wc);
  detail(f, () => {
    emitCypressPlanter(f, -k(0.56), -k(0.76), deckY, sc * 0.85, wc);
    emitCypressPlanter(f, k(0.56), -k(0.76), deckY, sc * 0.85, wc);
  });
}

export const buildCommemorativePlaza = keepColours(buildCommemorativePlazaRaw);

export const PHASE3_BUILDERS: Record<Phase3StructureType, (lot: Lot) => void> = {
  fishing_wharf: buildFishingWharf,
  cannery: buildCannery,
  commemorative_plaza: buildCommemorativePlaza,
};
