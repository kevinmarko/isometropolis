/**
 * Outdoor recreation, coastal resort, extra-big City Zoo (4x4), and extra-big modular
 * Theme Park (4x4 Roller Coaster & Water Park; 3x3 Fairytale Castle Gate, Giant Ferris Wheel,
 * Double-Decker Venetian Carousel Midway & Beach Resort) 3D builders.
 *
 * Grounded in real-world architectural landmarks (Bronx/San Diego Zoo, Hotel del Coronado,
 * Disneyland Castle Gate, London Eye, Volcano Bay Krakatau, Tivoli Gardens Carousel, steel
 * hyper-coasters), using twist-free 3D swept splines & angled struts (`rideKit.ts`), exact
 * `materials3d.ts` steady/pure-hue night emissive bands, `detail()`/`farOnly()` LOD, and
 * strict dark-lot `lit === 0` zero-emissive invariants.
 */
import { rgb, shade, type RGB, type V3 } from '../geoKit.ts';
import {
  FLOOR_H,
  Frame,
  WATER_Y,
  balconyRow,
  bench,
  detail,
  farOnly,
  fence,
  flagPole,
  fountain,
  lampPost,
  mansard,
  pad,
  parapet,
  pitchedRoof,
  plinth,
  smokePuffs,
  stripedAwning,
  timberPiling,
  weatherCol,
  windowedBlock,
  type Lot,
} from './kit.ts';
import { bins, cafeSet, seat, tub } from './tradeDressing.ts';
import { archFace } from './heroKit.ts';
import { emitFestoon, emitSkyBeam, emitStripedCone, emitStrut, emitSweptProfile } from './rideKit.ts';
import {
  compileCustomCoasterSpec,
  computeBishopFrames,
  getCarouselSpec,
  getFerrisWheelSpec,
  getWaterParkSpec,
  normalizeCustomCoasterDesign,
} from './ridePaths.ts';
import { buildNaturistCamp } from './catalog/prideVenues.ts';

export type ParkAttractionStructureType =
  | 'campsite'
  | 'naturist_camp'
  | 'beach_resort'
  | 'zoo'
  | 'theme_park_gate'
  | 'roller_coaster'
  | 'ferris_wheel'
  | 'water_park'
  | 'theme_plaza';

/** Curved-trunk tropical coconut palm with arched fronds (`detail`) and clean cone stand-in (`farOnly`). */
function palmTree(f: Frame, u: number, v: number, y: number, h: number, leanU: number, leanV: number, wc: (c: RGB) => RGB): void {
  const trunkCol = wc(rgb('#8c6742'));
  const frondCol = wc(rgb('#3d8f44'));
  const frondBright = wc(rgb('#52a852'));
  const mid: V3 = [u + leanU * 0.45, y + h * 0.52, v + leanV * 0.45];
  const top: V3 = [u + leanU, y + h, v + leanV];
  emitStrut(f, f.b.s, [u, y, v], mid, 0.022, 0.017, trunkCol, 5);
  emitStrut(f, f.b.s, mid, top, 0.017, 0.012, shade(trunkCol, 1.05), 5);
  detail(f, () => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const ca = Math.cos(a), sa = Math.sin(a);
      const r1 = h * 0.34, r2 = h * 0.62;
      const p1: V3 = [top[0] + ca * r1, top[1] + h * 0.07, top[2] + sa * r1];
      const p2: V3 = [top[0] + ca * r2, top[1] - h * 0.10, top[2] + sa * r2];
      const col = i % 2 === 0 ? frondCol : frondBright;
      emitStrut(f, f.b.s, top, p1, 0.016, 0.022, col, 4);
      emitStrut(f, f.b.s, p1, p2, 0.020, 0.004, shade(col, 0.92), 4);
    }
  });
  farOnly(f, () => {
    f.cyl(f.b.s, top[0], top[1] - 0.03, top[2], h * 0.42, 0.065, frondCol, 6, 0.03);
  });
}

/** Flat-topped African savanna acacia tree (`emitStrut` leaning boughs + wide layered olive canopy). */
function acaciaTree(f: Frame, u: number, v: number, y: number, h: number, wc: (c: RGB) => RGB): void {
  const bark = wc(rgb('#6b523b'));
  const leafA = wc(rgb('#597f3b'));
  const leafB = wc(rgb('#6e9445'));
  const fork: V3 = [u + 0.02, y + h * 0.56, v - 0.01];
  emitStrut(f, f.b.s, [u, y, v], fork, 0.022, 0.015, bark, 5);
  const boughs: Array<[number, number, number]> = [
    [-0.11, h * 0.38, -0.05],
    [0.10, h * 0.42, 0.04],
    [0.01, h * 0.34, 0.09],
  ];
  for (let i = 0; i < boughs.length; i++) {
    const [du, dy, dv] = boughs[i];
    const tip: V3 = [fork[0] + du, fork[1] + dy, fork[2] + dv];
    emitStrut(f, f.b.s, fork, tip, 0.013, 0.008, bark, 4);
    f.cyl(f.b.s, tip[0], tip[1] - 0.015, tip[2], h * 0.52, 0.036, i % 2 === 0 ? leafA : leafB, 8, h * 0.36);
  }
}

/** Glowing glossy turquoise pool/lagoon in `f.b.g` (reflective by day, calm twilight aqua at night `e = 3.24`). */
function glowingPool(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  col: RGB,
  activeLit: number,
  eVal = 3.24
): void {
  f.flat(f.b.g, u0, v0, u1, v1, y, col, activeLit > 0 ? eVal : 0);
}

/** Beach cabana with 4 corner posts, pitched thatch/fabric canopy, twin loungers, and visible hanging corner eave lanterns. */
function beachCabana(
  f: Frame,
  u: number,
  v: number,
  y: number,
  w: number,
  d: number,
  roofCol: RGB,
  postCol: RGB,
  activeLit: number
): void {
  const hw = w * 0.5, hd = d * 0.5, h = 0.128;
  for (const du of [-hw + 0.015, hw - 0.015]) {
    for (const dv of [-hd + 0.015, hd - 0.015]) {
      f.box(f.b.s, u + du, y, v + dv, 0.015, h, 0.015, postCol);
    }
  }
  f.hip(f.b.s, u, y + h, v, w + 0.036, d + 0.036, 0.058, roofCol);
  // Visible warm bamboo lanterns suspended cleanly outside front eaves (never occluded under roof!)
  if (activeLit > 0) {
    for (const su of [-1, 1]) {
      const lu = u + su * (hw - 0.012);
      const lv = v + hd + 0.018;
      f.cyl(f.b.e, lu, y + h - 0.036, lv, 0.013, 0.026, rgb('#ffdc92'), 6, 0.011, undefined, 2.76);
    }
  }
  detail(f, () => {
    f.box(f.b.s, u - w * 0.16, y + 0.004, v, w * 0.26, 0.018, d * 0.56, rgb('#f4ede0'));
    f.box(f.b.s, u + w * 0.16, y + 0.004, v, w * 0.26, 0.018, d * 0.56, rgb('#f4ede0'));
    f.box(f.b.s, u - w * 0.16, y + 0.022, v - d * 0.18, w * 0.22, 0.012, d * 0.14, rgb('#2ba8b8'));
    f.box(f.b.s, u + w * 0.16, y + 0.022, v - d * 0.18, w * 0.22, 0.012, d * 0.14, rgb('#e87848'));
  });
}

// ============================================================================
// 1. OUTDOOR CAMPSITE (`campsite`, 1x1–4x4 draggable pinewoods campground)
// ============================================================================

function buildCampsite(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched, waterSides } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;

  // Compacted earth clearing + split-rail timber entrance fence + bold log trailhead arch
  const clrR = Math.min(hu, hv) * 0.78;
  f.cyl(s, 0, 0.005, 0.02 * hv, clrR, 0.006, wc(rgb('#c4a578')), 12);
  const logCol = wc(rgb('#6e4a2b'));
  const archV = hv - 0.07;
  f.box(s, -0.11, 0.006, archV, 0.024, 0.165, 0.024, logCol);
  f.box(s, 0.11, 0.006, archV, 0.024, 0.165, 0.024, logCol);
  f.box(s, 0, 0.168, archV, 0.28, 0.028, 0.036, wc(rgb('#543822')));
  f.box(s, 0, 0.194, archV, 0.18, 0.02, 0.022, wc(rgb('#d8c49a')));

  // Always-on flickering Stone Campfire (`e = 1.05` neon/flicker band -> NEVER turns off at midnight!)
  const fireU = 0, fireV = 0.04 * hv;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    f.cyl(s, fireU + Math.cos(a) * 0.068, 0.011, fireV + Math.sin(a) * 0.068, 0.018, 0.022, wc(rgb('#7e786e')), 5);
  }
  f.box(s, fireU, 0.012, fireV, 0.075, 0.014, 0.016, wc(rgb('#4d331d')));
  f.box(s, fireU, 0.014, fireV, 0.016, 0.014, 0.075, wc(rgb('#4d331d')));
  if (activeLit > 0) {
    f.cyl(f.b.e, fireU, 0.022, fireV, 0.044, 0.065, rgb('#ff721c'), 6, 0.005, undefined, 1.05);
    f.cyl(f.b.e, fireU, 0.028, fireV, 0.024, 0.045, rgb('#ffd95a'), 5, 0.004, undefined, 1.05);
    smokePuffs(f, fireU, 0.11, fireV, 0.028, 3, rgb('#dcd6ca'));
  }

  // Warm Lantern-Lit A-Frame Tents (4 vibrant canvas hues + steady `e = 2.75` doorway glow!)
  const tentCols = [rgb('#d95b38'), rgb('#2e7d8f'), rgb('#e0a62f'), rgb('#4c8f52')];
  const tentSpots: Array<[number, number, boolean]> =
    Math.min(hu, hv) >= 0.9
      ? [
          [-hu * 0.56, -hv * 0.44, true],
          [hu * 0.54, -hv * 0.42, false],
          [-hu * 0.54, hv * 0.42, false],
          [hu * 0.52, hv * 0.42, true],
        ]
      : [
          [-hu * 0.48, -hv * 0.24, true],
          [hu * 0.48, -hv * 0.16, false],
          [-hu * 0.44, hv * 0.38, false],
        ];
  for (let i = 0; i < tentSpots.length; i++) {
    const [tu, tv, ridgeU] = tentSpots[i];
    const col = wc(tentCols[(i + Math.floor(lot.r(10 + i) * 4)) % tentCols.length]);
    const su = ridgeU ? 0.175 : 0.135;
    const sv = ridgeU ? 0.135 : 0.175;
    f.gable(s, tu, 0.011, tv, su, sv, 0.105, col, ridgeU, 0.006);
    if (activeLit > 0) {
      // Glowing warm tent doorway lantern facing clearing
      const nu = ridgeU ? 0 : tu < 0 ? 1 : -1;
      const nv = ridgeU ? (tv < 0 ? 1 : -1) : 0;
      f.face(
        f.b.e,
        tu + nu * (su * 0.48),
        tv + nv * (sv * 0.48),
        nu,
        nv,
        -0.028,
        0.028,
        0.016,
        0.072,
        rgb('#ffd882'),
        2.75,
        0.005
      );
    }
  }

  // Upgraded Ranger Log Cabin at rear with timber porch deck, posts, plank door, stone chimney & steady warm window (`e = 2.80`)
  const cabV = -hv * 0.58;
  const cabW = Math.min(0.28, hu * 0.52), cabD = Math.min(0.20, hv * 0.36);
  f.box(s, 0, 0.011, cabV, cabW, 0.105, cabD, wc(rgb('#7f5534')));
  // Front timber porch deck + 2 posts under extended gable eave
  const porchV1 = cabV + cabD * 0.5 + 0.065;
  f.rbox(s, -cabW * 0.52, cabV + cabD * 0.5, cabW * 0.52, porchV1, 0.011, 0.014, wc(rgb('#9b6e44')));
  for (const su of [-1, 1]) {
    f.box(s, su * cabW * 0.44, 0.025, porchV1 - 0.012, 0.016, 0.091, 0.016, logCol);
  }
  f.gable(s, 0, 0.116, cabV + 0.03, cabW + 0.04, cabD + 0.10, 0.078, wc(rgb('#3e5a44')), true, 0.014);
  // Plank front door left of glowing cabin window
  f.face(s, -cabW * 0.22, cabV + cabD * 0.5, 0, 1, -0.024, 0.024, 0.026, 0.092, wc(rgb('#54341e')), 0, 0.005);
  f.face(
    activeLit > 0 ? f.b.e : f.b.g,
    cabW * 0.18,
    cabV + cabD * 0.5,
    0,
    1,
    -cabW * 0.18,
    cabW * 0.18,
    0.048,
    0.092,
    activeLit > 0 ? rgb('#ffd980') : rgb('#495c66'),
    activeLit > 0 ? 2.80 : 0,
    0.005
  );
  // Fieldstone side chimney stack + cozy smoke puffs
  const chimU = -cabW * 0.5 - 0.022;
  f.box(s, chimU, 0.011, cabV - cabD * 0.12, 0.042, 0.185, 0.044, wc(rgb('#8c857b')));
  if (activeLit > 0) {
    detail(f, () => {
      smokePuffs(f, chimU, 0.205, cabV - cabD * 0.12, 0.022, 2, rgb('#ded8cc'));
    });
  }

  // Lush evergreen pines (automatic near/far LOD via `f.tree`)
  const pineSpots: Array<[number, number]> = [
    [-hu * 0.80, -hv * 0.78],
    [hu * 0.80, -hv * 0.78],
    [-hu * 0.82, hv * 0.10],
    [hu * 0.82, hv * 0.10],
    [-hu * 0.78, hv * 0.78],
    [hu * 0.78, hv * 0.78],
  ];
  for (let i = 0; i < pineSpots.length; i++) {
    const [tu, tv] = pineSpots[i];
    f.tree(tu, tv, 0.58 + lot.r(20 + i) * 0.24, lot.r(30 + i), true, 0.005);
  }

  // Waterfront canoe dock + warm pier lantern when bordering water
  for (let side = 0; side < 4; side++) {
    if (!waterSides[side]) continue;
    const isU = side === 1 || side === 3;
    const dir = side === 0 || side === 1 ? 1 : -1;
    const pu = isU ? dir * (hu + 0.26) : 0;
    const pv = isU ? 0 : dir * (hv + 0.26);
    const sw = isU ? 0.52 : 0.18, sd = isU ? 0.18 : 0.52;
    f.box(s, pu, 0.022, pv, sw, 0.02, sd, wc(rgb('#946e48')));
    timberPiling(f, pu + (isU ? dir * 0.2 : 0), pv + (isU ? 0 : dir * 0.2), 0.022, Math.min(-0.18, WATER_Y - f.y0 - 0.14), 0.016);
    if (activeLit > 0) {
      f.box(f.b.e, pu + (isU ? dir * 0.2 : 0), 0.044, pv + (isU ? 0 : dir * 0.2), 0.022, 0.036, 0.022, rgb('#ffe08c'), { e: 2.85 });
    }
    break;
  }

  detail(f, () => {
    fence(f, -hu * 0.92, -hv * 0.92, hu * 0.92, hv * 0.92, 0.034, logCol, hu * 0.65, 0.006);
    // Log benches around fire ring & firewood stack by cabin
    f.box(s, fireU - 0.13, 0.011, fireV + 0.05, 0.032, 0.024, 0.11, logCol);
    f.box(s, fireU + 0.13, 0.011, fireV + 0.05, 0.032, 0.024, 0.11, logCol);
    f.box(s, cabW * 0.68, 0.011, cabV, 0.055, 0.034, 0.075, wc(rgb('#8c613b')));
    // Mossy boulders
    f.cyl(s, -hu * 0.32, 0.011, hv * 0.14, 0.032, 0.026, wc(rgb('#7e786e')), 6, 0.022);
    f.cyl(s, hu * 0.36, 0.011, -hv * 0.32, 0.036, 0.028, wc(rgb('#7e786e')), 6, 0.02);
    // Multi-tile timber picnic shelter & festoon string lights from trailhead toward cabin
    if (Math.min(hu, hv) >= 0.9) {
      const psU = hu * 0.42, psV = hv * 0.04;
      for (const du of [-0.09, 0.09]) for (const dv of [-0.07, 0.07]) f.box(s, psU + du, 0.011, psV + dv, 0.016, 0.09, 0.016, logCol);
      f.gable(s, psU, 0.101, psV, 0.22, 0.18, 0.048, wc(rgb('#46634b')), true, 0.01);
      f.box(s, psU, 0.011, psV, 0.11, 0.034, 0.06, wc(rgb('#9b7048')));
      emitFestoon(f, [-hu * 0.32, 0.13, hv * 0.68], [-cabW * 0.4, 0.125, porchV1], 0.03, 4, 0.015, [rgb('#ffe08c'), rgb('#ffb868')], activeLit);
    }
  });

  // Camp life: a picnic table, split firewood, a washing line with towels and a canoe pulled up by the fence.
  detail(f, () => {
    const pu = hu * 0.2, pv = hv * 0.48;
    f.box(s, pu, 0.011, pv, 0.09, 0.024, 0.014, logCol);
    f.box(s, pu, 0.035, pv, 0.13, 0.008, 0.052, wc(rgb('#b07c4c')));
    for (const dv of [-0.046, 0.046]) f.box(s, pu, 0.022, pv + dv, 0.12, 0.007, 0.018, wc(rgb('#9b7048')));
    for (const [dv, dy] of [[-0.026, 0], [0, 0], [0.026, 0], [-0.013, 0.022], [0.013, 0.022]]) {
      f.box(s, -cabW * 0.98, 0.011 + dy, cabV + dv, 0.07, 0.022, 0.022, wc(rgb('#a5774a')), { top: wc(rgb('#c89a66')) });
    }
    const lu0 = -hu * 0.62, lv = hv * 0.08;
    for (const du of [0, 0.19]) f.box(s, lu0 + du, 0.011, lv, 0.009, 0.1, 0.009, logCol);
    f.box(s, lu0 + 0.095, 0.104, lv, 0.19, 0.003, 0.003, wc(rgb('#d8c9a6')));
    for (const [k, col] of [[0.045, rgb('#e0566a')], [0.095, rgb('#f2efe4')], [0.145, rgb('#3f8ab4')]] as const) {
      f.box(s, lu0 + k, 0.058, lv, 0.032, 0.046, 0.005, wc(col));
    }
    const cu = hu * 0.64, cv = hv * 0.3;
    f.box(s, cu, 0.011, cv, 0.052, 0.022, 0.15, wc(rgb('#c84c36')), { top: wc(rgb('#e8d6b0')) });
    for (const sv of [-1, 1]) f.hip(s, cu, 0.011, cv + sv * 0.092, 0.052, 0.036, 0.022, wc(rgb('#c84c36')));
  });
}

// ============================================================================
// 2. SEASIDE BEACH RESORT (`beach_resort`, 3x3 extra-grand Hotel del Coronado)
// ============================================================================

function buildBeachResort(lot: Lot): void {
  const { f: origF, hu: origHu, hv: origHv, lit, abandoned, damaged, scorched, waterSides } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 173 + lot.ty * 109;

  // Align local +v toward the ocean shore whenever bordering water so:
  //   -v (inland / street side) = Grand Resort Hotel & Lagoon Pool
  //    mid-inland (away from shore) = Elevated Cedar Oceanfront Boardwalk Promenade
  //   +v (shore side) = Wide Golden Sand Beach, Cabanas, Lifeguard Stand & Over-Water Pier!
  const wSide = waterSides.findIndex(Boolean);
  const delta = wSide >= 0 ? wSide : 0;
  const f = delta === 0 ? origF : new Frame(origF.b, origF.cx, origF.cz, origF.y0, (origF.rot + delta) & 3);
  const hu = (delta & 1) === 1 ? origHv : origHu;
  const hv = (delta & 1) === 1 ? origHu : origHv;
  const s = f.b.s;
  const sc = Math.min(hu, hv) / 1.5; // 1.0 on 3x3 default, scales cleanly for legacy 2x2

  // 1. Base Golden Sand Beach across the entire shoreward zone (+v) & resort travertine terrace inland (-v)
  const sandCol = wc(rgb('#f0dfa8'));
  const deckCol = wc(rgb('#e5dbc8'));
  const cedar = wc(rgb('#b88958'));
  const cedarDark = wc(rgb('#8c6239'));
  const whiteWall = wc(rgb('#f4efe4'));
  const creamTrim = wc(rgb('#e6dcc8'));
  const redRoof = wc(rgb('#c44734'));
  const teal = wc(rgb('#2ca4b5'));

  pad(f, -hu * 0.96, -hv * 0.96, hu * 0.96, hv * 0.96, sandCol, 0, 0.008);
  const bwV0 = hv * 0.02;
  const bwV1 = hv * 0.28;
  // Inland travertine hotel terrace (-v up to the boardwalk edge)
  f.rbox(s, -hu * 0.94, -hv * 0.94, hu * 0.94, bwV0, 0.008, 0.014, deckCol);

  // 2. Elevated Atlantic-City / Coronado Cedar Oceanfront Boardwalk (INLAND away from the shoreline!)
  const bwSpan = hu * 1.88;
  const bwMidV = (bwV0 + bwV1) * 0.5;
  const bwDepth = bwV1 - bwV0;
  f.box(s, 0, 0.024, bwMidV, bwSpan, 0.022, bwDepth, cedar, { top: shade(cedar, 1.04) });
  // Support pilings under boardwalk seaward edge + stepped wooden beach stairs down onto the golden sand
  for (let i = 0; i < 6; i++) {
    const pu = -hu * 0.88 + (i / 5) * hu * 1.76;
    f.box(s, pu, 0.008, bwV1 - 0.03, 0.026 * sc, 0.018, 0.026 * sc, cedarDark);
  }
  f.rbox(s, -hu * 0.24, bwV1, hu * 0.24, bwV1 + 0.09 * sc, 0.008, 0.016, cedarDark);
  f.rbox(s, -hu * 0.24, bwV1 + 0.09 * sc, hu * 0.24, bwV1 + 0.16 * sc, 0.008, 0.008, cedar);
  // Warm Boardwalk Lamp Posts + Seaside Festoon String Lights (`e = 2.88`) running inland along the boardwalk!
  if (!boarded) {
    const lpPts: V3[] = [];
    for (let i = 0; i < 5; i++) {
      const lu = -hu * 0.82 + (i / 4) * hu * 1.64;
      lampPost(f, lu, bwV1 - 0.035, 0.046, 0.135 * sc, activeLit > 0);
      lpPts.push([lu, 0.046 + 0.125 * sc, bwV1 - 0.035]);
    }
    const festCols = [rgb('#ffe28a'), rgb('#ff9f68')];
    for (let i = 0; i < lpPts.length - 1; i++) {
      emitFestoon(f, lpPts[i], lpPts[i + 1], 0.025 * sc, 4, 0.016 * sc, festCols, activeLit);
    }
  }

  // 3. Hotel del Coronado Grand Resort Complex (Landward side -v, facing boardwalk & ocean!)
  const hU0 = -hu * 0.90, hU1 = hu * 0.90;
  const hV0 = -hv * 0.90, hV1 = -hv * 0.36;
  const cU0 = -hu * 0.42, cU1 = hu * 0.42;
  const wingGap = 0.058 * sc;

  // Center 4-Storey Grand Victorian-Coastal Pavilion + Oceanfront Balconies + Red Conical Turret
  const yCenter = windowedBlock(f, cU0, hV0, cU1, hV1, 0.022, 4, {
    wall: whiteWall,
    trim: creamTrim,
    roof: redRoof,
    lit: activeLit,
    boarded,
    shop: true,
    awning: null,
    entrance: false,
    cornice: true,
    parapet: false,
    clutter: false,
    bayW: 0.16,
  }, seed);
  for (let fl = 1; fl <= 3; fl++) {
    balconyRow(f, cU0 + 0.05, cU1 - 0.05, hV1, 0.022 + FLOOR_H * (0.5 + fl), 0.055 * sc, creamTrim, whiteWall, true, 0);
  }
  // Ocean-facing grand arched terrace lobby (`+v`, offset proud of windowedBlock's 0.006 plinth!) AND grounded landward arrival porte-cochère (`-v`)
  archFace(f, s, 0, hV1, 0, 1, 0, 0.19 * sc, 0.022, 0.21, creamTrim, 0, 0.0095, 8);
  archFace(f, activeLit > 0 ? f.b.e : f.b.g, 0, hV1, 0, 1, 0, 0.15 * sc, 0.028, 0.19, rgb('#595044'), activeLit > 0 ? 2.82 : 0, 0.0145, 8);
  const pcY = 0.022 + FLOOR_H * 0.9;
  const pcV0 = Math.max(-hv * 0.94, hV0 - 0.075 * sc);
  f.rbox(s, -hu * 0.22, pcV0, hu * 0.22, hV0, pcY, 0.022, redRoof, { top: creamTrim });
  // 4 grounded tapered resort columns supporting the porte-cochère + warm arrival sconces
  for (const cu of [-hu * 0.19, -hu * 0.08, hu * 0.08, hu * 0.19]) {
    f.cyl(s, cu, 0.022, pcV0 + 0.018 * sc, 0.016 * sc, FLOOR_H * 0.9, whiteWall, 6, 0.013 * sc);
  }
  if (activeLit > 0) {
    for (const cu of [-hu * 0.13, hu * 0.13]) {
      f.box(f.b.e, cu, pcY - 0.022, hV0 - 0.012, 0.022 * sc, 0.024 * sc, 0.012 * sc, rgb('#ffe094'), { e: 2.76 });
    }
  }
  pitchedRoof(f, cU0, hV0, cU1, hV1, yCenter + 0.005, 0.20 * sc, redRoof, { kind: 'hip', trim: creamTrim, overhang: 0.022 });
  // Pair of Victorian white-trimmed oceanfront roof dormers on center hip roof
  detail(f, () => {
    for (const du of [-hu * 0.16, hu * 0.08]) {
      const dv = hV1 - 0.075 * sc;
      f.box(s, du, yCenter + 0.032, dv, 0.085 * sc, 0.068 * sc, 0.065 * sc, whiteWall);
      f.gable(s, du, yCenter + 0.032 + 0.068 * sc, dv, 0.098 * sc, 0.08 * sc, 0.036 * sc, redRoof, false, 0.008);
      f.face(activeLit > 0 ? f.b.e : f.b.g, du, dv + 0.0325 * sc, 0, 1, -0.024 * sc, 0.024 * sc, yCenter + 0.044, yCenter + 0.088, activeLit > 0 ? rgb('#ffe29c') : rgb('#4b677a'), activeLit > 0 ? 2.74 : 0, 0.004);
    }
  });
  // Signature Hotel del Coronado Red Queen Anne Conical Corner Turret!
  const turU = cU1 - 0.04 * sc, turV = hV1 - 0.04 * sc;
  f.cyl(s, turU, 0.022, turV, 0.155 * sc, yCenter + 0.08, whiteWall, 10);
  f.cyl(s, turU, yCenter + 0.10, turV, 0.185 * sc, 0.34 * sc, redRoof, 10, 0.012);
  f.cyl(f.b.m, turU, yCenter + 0.44 * sc, turV, 0.014, 0.07 * sc, wc(rgb('#e5c158')), 5, 0.003);
  if (activeLit > 0) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      f.face(f.b.e, turU + Math.cos(a) * 0.155 * sc, turV + Math.sin(a) * 0.155 * sc, Math.cos(a), Math.sin(a), -0.025 * sc, 0.025 * sc, yCenter - 0.02, yCenter + 0.07, rgb('#ffe09e'), 2.82, 0.004);
    }
  }

  // Twin Flanking 3-Storey Terraced Wings cleanly offset by `wingGap` (zero coplanar party walls!)
  for (const [wu0, wu1, sIdx] of [
    [hU0, cU0 - wingGap, 0],
    [cU1 + wingGap, hU1, 1],
  ]) {
    const wv1 = hV1 + hv * 0.24;
    const yW = windowedBlock(f, wu0, hV0 + 0.01, wu1, wv1, 0.022, 3, {
      wall: whiteWall,
      trim: creamTrim,
      roof: redRoof,
      lit: activeLit,
      boarded,
      entrance: false,
      cornice: true,
      parapet: false,
      clutter: false,
      bayW: 0.17,
    }, seed + 31 + sIdx * 19);
    for (let fl = 1; fl <= 2; fl++) {
      balconyRow(f, wu0 + 0.04, wu1 - 0.04, wv1, 0.022 + FLOOR_H * (0.2 + fl), 0.048 * sc, creamTrim, whiteWall, true, 0);
    }
    pitchedRoof(f, wu0, hV0 + 0.01, wu1, wv1, yW + 0.005, 0.15 * sc, redRoof, { kind: 'hip', trim: creamTrim, overhang: 0.02 });
  }

  // 4. Courtyard Lagoon Infinity Pool (`f.b.g`, `e = 3.55`) & Swim-Up Tiki Bar tucked inland behind the boardwalk!
  const pU0 = -hu * 0.40, pU1 = hu * 0.40;
  const pV0 = hV1 + 0.06 * sc, pV1 = bwV0 - 0.05 * sc;
  if (pV1 > pV0 + 0.12) {
    f.rbox(s, pU0 - 0.04, pV0 - 0.04, pU1 + 0.04, pV1 + 0.04, 0.022, 0.014, creamTrim);
    glowingPool(f, pU0, pV0, pU1, pV1, 0.037, rgb('#28c8dc'), activeLit, 3.55);
    f.cyl(s, 0, 0.026, (pV0 + pV1) * 0.5, 0.11 * sc, 0.016, wc(rgb('#d8c8a2')), 10);
    beachCabana(f, 0, (pV0 + pV1) * 0.5, 0.042, 0.16 * sc, 0.14 * sc, wc(rgb('#c49852')), cedarDark, activeLit);
  }

  // 5. Wide Golden Sand Beach (SHORE SIDE: v = bwV1 .. +0.94*hv) — VIP Cabanas, Striped Umbrellas, Lifeguard Stand & Palms!
  for (const [cu, cv] of [
    [-hu * 0.70, hv * 0.46],
    [hu * 0.70, hv * 0.46],
    [-hu * 0.68, hv * 0.78],
    [hu * 0.68, hv * 0.78],
  ]) {
    beachCabana(f, cu, cv, 0.008, 0.25 * sc, 0.22 * sc, teal, whiteWall, activeLit);
  }
  // Classic Red-Roofed Stilted Lifeguard Stand overlooking the ocean shore (`+v`)
  const lgU = hu * 0.34, lgV = hv * 0.80;
  for (const du of [-0.04, 0.04]) for (const dv of [-0.04, 0.04]) f.box(s, lgU + du * sc, 0.008, lgV + dv * sc, 0.014 * sc, 0.095 * sc, 0.014 * sc, cedarDark);
  f.box(s, lgU, 0.103 * sc, lgV, 0.13 * sc, 0.014, 0.13 * sc, cedar);
  f.box(s, lgU, 0.117 * sc, lgV, 0.105 * sc, 0.072 * sc, 0.105 * sc, whiteWall);
  f.box(activeLit > 0 ? f.b.e : f.b.g, lgU, 0.145 * sc, lgV + 0.055 * sc, 0.074 * sc, 0.026 * sc, 0.006, activeLit > 0 ? rgb('#ffe29c') : rgb('#3b688a'), { e: activeLit > 0 ? 2.75 : 0 });
  f.gable(s, lgU, 0.189 * sc, lgV, 0.13 * sc, 0.13 * sc, 0.036 * sc, redRoof, true, 0.01);
  detail(f, () => {
    // Timber access ladder + red rescue ring on lifeguard stand
    for (const lu of [-0.022 * sc, 0.022 * sc]) {
      emitStrut(f, s, [lgU + lu, 0.008, lgV - 0.078 * sc], [lgU + lu, 0.105 * sc, lgV - 0.054 * sc], 0.006 * sc, 0.006 * sc, cedarDark, 4);
    }
    f.box(s, lgU - 0.058 * sc, 0.14 * sc, lgV, 0.01 * sc, 0.03 * sc, 0.03 * sc, redRoof);
  });

  // Orderly rows of vibrant striped umbrellas & sun loungers on the beachfront sand
  const umbCols = [rgb('#d94a3d'), rgb('#2b82c4'), rgb('#f2be35'), rgb('#2ba89d')];
  for (let i = 0; i < 6; i++) {
    const ux = -hu * 0.38 + (i % 3) * hu * 0.38;
    const uv = i < 3 ? hv * 0.54 : hv * 0.78;
    if (Math.hypot(ux - lgU, uv - lgV) < 0.24 * sc) continue;
    f.cyl(s, ux, 0.008, uv, 0.008, 0.105 * sc, whiteWall, 5);
    f.cyl(s, ux, 0.10 * sc, uv, 0.09 * sc, 0.028 * sc, wc(umbCols[i % umbCols.length]), 8, 0.012);
    detail(f, () => {
      f.box(s, ux + 0.062 * sc, 0.008, uv + 0.02 * sc, 0.048 * sc, 0.016, 0.095 * sc, whiteWall);
    });
  }
  // Curved-trunk Coconut Palms framing the boardwalk promenade & beach corners (kept cleanly inside lot bounds)
  for (const [pu, pv, lu, lv] of [
    [-hu * 0.78, bwV1 + 0.06, 0.02, 0.04],
    [hu * 0.78, bwV1 + 0.06, -0.02, 0.04],
    [-hu * 0.36, bwV1 + 0.05, -0.02, 0.05],
    [hu * 0.36, bwV1 + 0.05, 0.02, 0.05],
    [-hu * 0.78, hv * 0.76, 0.02, 0.02],
    [hu * 0.78, hv * 0.76, -0.02, 0.02],
  ]) {
    palmTree(f, pu, pv, 0.008, 0.34 * sc, lu * sc, lv * sc, wc);
  }

  // 6. Over-Water Cedar Pleasure Pier & Sunset Tiki Lounge Pavilion extending straight off the beach (+v) into the ocean!
  if (wSide >= 0) {
    const pierLen = 0.90 * sc;
    const pierW = 0.28 * sc;
    const pcV = hv + pierLen * 0.5;
    f.box(s, 0, 0.024, pcV, pierW, 0.022, pierLen, cedar, { top: shade(cedar, 1.04) });
    for (const frac of [0.20, 0.52, 0.85]) {
      const pv = hv + pierLen * frac;
      const pileBot = Math.min(-0.18, WATER_Y - f.y0 - 0.14);
      timberPiling(f, -pierW * 0.4, pv, 0.024, pileBot, 0.018);
      timberPiling(f, pierW * 0.4, pv, 0.024, pileBot, 0.018);
      if (activeLit > 0 && frac !== 0.52) {
        f.box(f.b.e, pierW * 0.42, 0.048, pv, 0.022, 0.038, 0.022, rgb('#ffe08c'), { e: 2.85 });
      }
    }
    detail(f, () => {
      for (const su of [-1, 1]) {
        const ru = su * (pierW * 0.46);
        f.rbox(s, ru - 0.008 * sc, hv + 0.02, ru + 0.008 * sc, hv + pierLen - 0.24 * sc, 0.088, 0.012, whiteWall);
      }
    });
    beachCabana(f, 0, hv + pierLen - 0.14 * sc, 0.046, 0.24 * sc, 0.24 * sc, wc(rgb('#c49852')), cedarDark, activeLit);
  }

  detail(f, () => {
    // Boardwalk plank dividers & seaward safety railing (gap at center beach stairs)
    const planks = 12;
    for (let i = 1; i < planks; i++) {
      const pu = -hu * 0.94 + (i / planks) * bwSpan;
      f.flat(s, pu - 0.004, bwV0 + 0.01, pu + 0.004, bwV1 - 0.01, 0.0475, cedarDark);
    }
    f.rbox(s, -hu * 0.92, bwV1 - 0.018, -hu * 0.26, bwV1 - 0.006, 0.046, 0.042, cedarDark);
    f.rbox(s, hu * 0.26, bwV1 - 0.018, hu * 0.92, bwV1 - 0.006, 0.046, 0.042, cedarDark);
    // Beached sailboat catamaran on shore sand
    f.box(s, -hu * 0.34, 0.008, hv * 0.86, 0.032 * sc, 0.022, 0.16 * sc, whiteWall);
    f.box(s, -hu * 0.24, 0.008, hv * 0.86, 0.032 * sc, 0.022, 0.16 * sc, whiteWall);
    f.box(s, -hu * 0.29, 0.024, hv * 0.86, 0.11 * sc, 0.008, 0.10 * sc, teal);
  });
}

// ============================================================================
// 3. EXTRA-BIG CITY ZOO (`zoo`, 4x4 Bronx / San Diego Wildlife Park)
// ============================================================================

function buildZoo(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const seed = lot.tx * 181 + lot.ty * 113;
  const sc = Math.min(hu, hv) / 2.0; // 1.0 on extra-big 4x4 default!

  const stone = wc(rgb('#c9bea8'));
  const timber = wc(rgb('#785334'));
  const boardCol = wc(rgb('#a88256'));
  const hedge = wc(rgb('#467a39'));

  // Ground park lawn + stone perimeter boundary wall & corner hedges
  pad(f, -hu * 0.97, -hv * 0.97, hu * 0.97, hv * 0.97, wc(rgb('#6b9c48')), 0, 0.008);
  parapet(f, -hu * 0.95, -hv * 0.95, hu * 0.95, hv * 0.95, 0.008, 0.042, 0.032, stone);
  // Arrival cobblestone plaza along +v
  f.rbox(s, -hu * 0.90, hv * 0.72, hu * 0.90, hv * 0.94, 0.008, 0.006, wc(rgb('#cfc5b0')));

  // Non-overlapping raised cedar boardwalk cross-walks (central hub + 4 disjoint spokes -> ZERO z-fighting!)
  const hubR = 0.24 * hu;
  f.cyl(s, 0, 0.008, -hv * 0.06, hubR, 0.012, stone, 12);
  const wHalf = 0.068 * hu;
  f.rbox(s, -wHalf, -hv * 0.92, wHalf, -hv * 0.06 - hubR * 0.9, 0.008, 0.008, boardCol);
  f.rbox(s, -wHalf, -hv * 0.06 + hubR * 0.9, wHalf, hv * 0.72, 0.008, 0.008, boardCol);
  f.rbox(s, -hu * 0.92, -hv * 0.06 - wHalf, -hubR * 0.9, -hv * 0.06 + wHalf, 0.008, 0.008, boardCol);
  f.rbox(s, hubR * 0.9, -hv * 0.06 - wHalf, hu * 0.92, -hv * 0.06 + wHalf, 0.008, 0.008, boardCol);

  // Central Safari Rotunda Café Pavilion (`0, -0.06*hv`) with glowing warm lantern core (`e = 2.78`)
  const rotV = -hv * 0.06;
  f.cyl(s, 0, 0.02, rotV, hubR * 0.62, 0.032, wc(rgb('#dcd2be')), 10);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    f.box(s, Math.cos(a) * hubR * 0.52, 0.052, rotV + Math.sin(a) * hubR * 0.52, 0.024 * sc, 0.16 * sc, 0.024 * sc, timber);
  }
  f.cyl(
    activeLit > 0 ? f.b.e : s,
    0,
    0.052,
    rotV,
    hubR * 0.24,
    0.15 * sc,
    activeLit > 0 ? rgb('#ffd882') : stone,
    8,
    hubR * 0.24,
    undefined,
    activeLit > 0 ? 2.78 : 0
  );
  f.cyl(s, 0, 0.052 + 0.16 * sc, rotV, hubR * 0.72, 0.14 * sc, wc(rgb('#538073')), 8, 0.014);

  // Grand Beaux-Arts / Safari Entry Archway + Flanking Visitor Lodge & Gift Pavilion (+v)
  const gateV = hv * 0.82;
  const gSpan = 0.26 * hu;
  for (const su of [-1, 1]) {
    f.box(s, su * gSpan, 0.014, gateV, 0.16 * sc, 0.38 * sc, 0.16 * sc, stone);
    f.hip(s, su * gSpan, 0.014 + 0.38 * sc, gateV, 0.19 * sc, 0.19 * sc, 0.10 * sc, wc(rgb('#b5523b')));
  }
  f.box(s, 0, 0.014 + 0.26 * sc, gateV, gSpan * 2.1, 0.10 * sc, 0.13 * sc, timber);
  f.gable(s, 0, 0.014 + 0.36 * sc, gateV, gSpan * 2.2, 0.18 * sc, 0.09 * sc, wc(rgb('#c49852')), true, 0.012);
  // Glowing golden ZOO Banner Sign (`e = 2.86`)
  f.face(
    activeLit > 0 ? f.b.e : s,
    0,
    gateV + 0.07 * sc,
    0,
    1,
    -gSpan * 0.78,
    gSpan * 0.78,
    0.014 + 0.275 * sc,
    0.014 + 0.345 * sc,
    activeLit > 0 ? rgb('#ffe08a') : rgb('#e8d8b2'),
    activeLit > 0 ? 2.86 : 0,
    0.004
  );
  // Flanking Ticket & Visitor Center lodges
  for (const [lu0, lu1, idx] of [
    [-hu * 0.86, -gSpan - 0.14 * sc, 0],
    [gSpan + 0.14 * sc, hu * 0.86, 1],
  ]) {
    if (lu1 - lu0 > 0.22) {
      const ly = windowedBlock(f, lu0, hv * 0.74, lu1, hv * 0.90, 0.014, 1, {
        wall: wc(rgb('#dfd2b8')),
        trim: timber,
        roof: wc(rgb('#a85038')),
        lit: activeLit,
        boarded,
        entrance: false,
        cornice: false,
        parapet: false,
        clutter: false,
      }, seed + idx * 17);
      pitchedRoof(f, lu0, hv * 0.74, lu1, hv * 0.90, ly + 0.004, 0.09 * sc, wc(rgb('#a85038')), {
        kind: 'hip',
        overhang: 0.015,
      });
    }
  }

  // ---- BIOME 1 (NW): AFRICAN PLAINS SAVANNA ----
  const nwU0 = -hu * 0.90, nwU1 = -wHalf - 0.05;
  const nwV0 = -hv * 0.90, nwV1 = rotV - wHalf - 0.05;
  f.rbox(s, nwU0, nwV0, nwU1, nwV1, 0.008, 0.006, wc(rgb('#9ab259')));
  const savCu = (nwU0 + nwU1) * 0.5, savCv = (nwV0 + nwV1) * 0.5;
  // Curved glowing watering hole (`f.b.g`, `e = 3.24`)
  f.cyl(s, savCu + 0.18 * sc, 0.014, savCv + 0.16 * sc, 0.26 * sc, 0.006, wc(rgb('#c4aa78')), 10);
  f.cyl(f.b.g, savCu + 0.18 * sc, 0.021, savCv + 0.16 * sc, 0.22 * sc, 0.003, rgb('#3aaec4'), 10, 0.22 * sc, undefined, activeLit > 0 ? 3.24 : 0);
  // Timber Giraffe Barn (with tall timber doorway & lantern) + Elevated Viewing Deck + 3 Flat-Top Acacia Trees
  const barnU0 = nwU0 + 0.06, barnU1 = nwU0 + 0.42 * sc, barnV0 = nwV0 + 0.06, barnV1 = nwV0 + 0.34 * sc;
  f.rbox(s, barnU0, barnV0, barnU1, barnV1, 0.014, 0.18 * sc, wc(rgb('#a47144')));
  f.gable(s, (barnU0 + barnU1) * 0.5, 0.014 + 0.18 * sc, (barnV0 + barnV1) * 0.5, 0.40 * sc, 0.32 * sc, 0.10 * sc, wc(rgb('#c49852')), true, 0.015);
  f.face(s, (barnU0 + barnU1) * 0.5, barnV1, 0, 1, -0.055 * sc, 0.055 * sc, 0.016, 0.145 * sc, wc(rgb('#4c3420')), 0, 0.005);
  if (activeLit > 0) {
    f.box(f.b.e, (barnU0 + barnU1) * 0.5, 0.014 + 0.155 * sc, barnV1 + 0.01, 0.026 * sc, 0.022 * sc, 0.012 * sc, rgb('#ffe094'), { e: 2.76 });
  }
  // Elevated timber giraffe-feeding viewing deck projecting along path edge
  detail(f, () => {
    const dkU0 = nwU1 - 0.28 * sc, dkU1 = nwU1 - 0.04, dkV0 = nwV1 - 0.22 * sc, dkV1 = nwV1 - 0.04;
    for (const pu of [dkU0 + 0.02, dkU1 - 0.02]) for (const pv of [dkV0 + 0.02, dkV1 - 0.02]) f.box(s, pu, 0.014, pv, 0.018 * sc, 0.095 * sc, 0.018 * sc, wc(rgb('#785230')));
    f.rbox(s, dkU0, dkV0, dkU1, dkV1, 0.014 + 0.095 * sc, 0.016 * sc, wc(rgb('#b58554')));
    f.rbox(s, dkU0, dkV0, dkU1, dkV0 + 0.014 * sc, 0.014 + 0.155 * sc, 0.012 * sc, wc(rgb('#785230')));
    f.rbox(s, dkU0, dkV0, dkU0 + 0.014 * sc, dkV1, 0.014 + 0.155 * sc, 0.012 * sc, wc(rgb('#785230')));
  });
  acaciaTree(f, nwU0 + 0.28 * sc, savCv + 0.22 * sc, 0.014, 0.34 * sc, wc);
  acaciaTree(f, savCu + 0.30 * sc, nwV0 + 0.24 * sc, 0.014, 0.32 * sc, wc);
  acaciaTree(f, nwU0 + 0.18 * sc, savCv + 0.02 * sc, 0.014, 0.26 * sc, wc);
  // Savanna Giraffes, Elephants & Zebras roam dynamically in `dynamic/landmarksAnim.ts`

  // ---- BIOME 2 (NE): PRIDE ROCK CANYON ----
  const neU0 = wHalf + 0.05, neU1 = hu * 0.90;
  const neV0 = -hv * 0.90, neV1 = rotV - wHalf - 0.05;
  f.rbox(s, neU0, neV0, neU1, neV1, 0.008, 0.006, wc(rgb('#a6835c')));
  const prCu = (neU0 + neU1) * 0.5, prCv = (neV0 + neV1) * 0.5;
  // 5-Tier Sculpted Sandstone Kopje & Overhanging Pride Rock rising to y = 0.56*sc!
  const rockA = wc(rgb('#c99b63')), rockB = wc(rgb('#b2814b')), rockC = wc(rgb('#dcba84'));
  f.cyl(s, prCu, 0.014, prCv - 0.10 * sc, 0.48 * sc, 0.12 * sc, rockB, 9, 0.42 * sc);
  f.cyl(s, prCu - 0.04 * sc, 0.014 + 0.12 * sc, prCv - 0.14 * sc, 0.36 * sc, 0.14 * sc, rockA, 8, 0.28 * sc);
  f.cyl(s, prCu - 0.08 * sc, 0.014 + 0.26 * sc, prCv - 0.18 * sc, 0.24 * sc, 0.16 * sc, rockC, 7, 0.14 * sc);
  // Overhanging Pride Rock promontory ledge + dark-stone lion den shifted clear of waterfall (`prCu - 0.18`)
  f.box(s, prCu - 0.04 * sc, 0.014 + 0.38 * sc, prCv + 0.04 * sc, 0.22 * sc, 0.065 * sc, 0.32 * sc, rockC);
  f.box(s, prCu - 0.18 * sc, 0.014, prCv + 0.08 * sc, 0.14 * sc, 0.10 * sc, 0.14 * sc, wc(rgb('#3d3630')));
  // Cascading Waterfall & Canyon Moat (`f.b.g`, `e = 3.24`)
  glowingPool(f, neU0 + 0.08, prCv + 0.24 * sc, neU1 - 0.08, neV1 - 0.08, 0.019, rgb('#36b6d4'), activeLit, 3.24);
  f.quad(
    f.b.g,
    [prCu + 0.14 * sc, 0.014 + 0.26 * sc, prCv + 0.08 * sc],
    [prCu + 0.26 * sc, 0.014 + 0.26 * sc, prCv + 0.08 * sc],
    [prCu + 0.28 * sc, 0.019, prCv + 0.28 * sc],
    [prCu + 0.12 * sc, 0.019, prCv + 0.28 * sc],
    rgb('#7ae8f8'),
    activeLit > 0 ? 3.52 : 0
  );
  if (activeLit > 0) {
    // Warm amber rock uplight sconce illuminating Pride Rock at night!
    f.box(f.b.e, prCu - 0.04 * sc, 0.018, prCv + 0.18 * sc, 0.06 * sc, 0.022, 0.04 * sc, rgb('#ffbe66'), { e: 2.65 });
  }
  detail(f, () => {
    // Golden Lions resting on Pride Rock ledge
    f.box(s, prCu - 0.04 * sc, 0.014 + 0.445 * sc, prCv + 0.12 * sc, 0.048 * sc, 0.042 * sc, 0.075 * sc, wc(rgb('#d89c3e')));
    f.box(s, prCu - 0.04 * sc, 0.014 + 0.455 * sc, prCv + 0.155 * sc, 0.056 * sc, 0.052 * sc, 0.036 * sc, wc(rgb('#8c5324')));
  });

  // ---- BIOME 3 (SW): GLACIER PENGUIN & SEA LION COVE ----
  const swU0 = -hu * 0.90, swU1 = -wHalf - 0.05;
  const swV0 = rotV + wHalf + 0.05, swV1 = hv * 0.68;
  f.rbox(s, swU0, swV0, swU1, swV1, 0.008, 0.006, wc(rgb('#d7e8f2')));
  const pgCu = (swU0 + swU1) * 0.5, pgCv = (swV0 + swV1) * 0.5;
  // Deep glowing turquoise Penguin Lagoon (`f.b.g`, `e = 3.24`)
  f.rbox(s, swU0 + 0.08, swV0 + 0.08, swU1 - 0.08, swV1 - 0.08, 0.014, 0.01, wc(rgb('#b8d2e2')));
  glowingPool(f, swU0 + 0.12, swV0 + 0.12, swU1 - 0.12, swV1 - 0.12, 0.026, rgb('#36b8d9'), activeLit, 3.24);
  // Faceted Iceberg Spires rising out of lagoon (emit to `f.b.g` glossy ice batch so `e = 3.35` actually glows without bloating `solid.useEmis`!)
  const iceA = wc(rgb('#eaf6fc')), iceB = wc(rgb('#bedef0'));
  f.cyl(f.b.g, pgCu - 0.16 * sc, 0.02, pgCv - 0.08 * sc, 0.20 * sc, 0.30 * sc, iceA, 6, 0.03 * sc, undefined, activeLit > 0 ? 3.35 : 0);
  f.cyl(s, pgCu + 0.14 * sc, 0.02, pgCv + 0.06 * sc, 0.16 * sc, 0.22 * sc, iceB, 6, 0.04 * sc);
  f.cyl(s, pgCu + 0.02 * sc, 0.02, pgCv + 0.18 * sc, 0.18 * sc, 0.05 * sc, iceA, 8, 0.15 * sc);
  detail(f, () => {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const px = pgCu + 0.02 * sc + Math.cos(a) * 0.11 * sc;
      const pz = pgCv + 0.18 * sc + Math.sin(a) * 0.11 * sc;
      f.cyl(s, px, 0.07, pz, 0.016 * sc, 0.048 * sc, rgb('#2a313b'), 6, 0.012 * sc);
      f.box(s, px, 0.076, pz + 0.01 * sc, 0.014 * sc, 0.032 * sc, 0.008 * sc, rgb('#f4f7fa'));
    }
  });

  // ---- BIOME 4 (SE): GRAND VICTORIAN TROPICAL GLASS AVIARY ----
  const seU0 = wHalf + 0.05, seU1 = hu * 0.90;
  const seV0 = rotV + wHalf + 0.05, seV1 = hv * 0.68;
  f.rbox(s, seU0, seV0, seU1, seV1, 0.008, 0.006, wc(rgb('#5c9248')));
  const avCu = (seU0 + seU1) * 0.5, avCv = (seV0 + seV1) * 0.5;
  const avR = Math.min(seU1 - seU0, seV1 - seV0) * 0.44;
  // Colonnaded limestone drum + arched Victorian entrance vestibule + ribbed glossy Glass Dome
  f.cyl(s, avCu, 0.014, avCv, avR * 1.04, 0.13 * sc, stone, 12);
  detail(f, () => {
    const vestU = avCu - avR * 1.04;
    f.box(s, vestU - 0.04 * sc, 0.014, avCv, 0.085 * sc, 0.115 * sc, 0.13 * sc, stone);
    f.gable(s, vestU - 0.04 * sc, 0.014 + 0.115 * sc, avCv, 0.095 * sc, 0.15 * sc, 0.042 * sc, rgb('#5ca8b2'), true, 0.008);
    archFace(f, activeLit > 0 ? f.b.e : f.b.g, vestU - 0.0825 * sc, avCv, -1, 0, 0, 0.038 * sc, 0.02, 0.11 * sc, activeLit > 0 ? rgb('#ffe29c') : rgb('#3b6070'), activeLit > 0 ? 2.74 : 0, 0.005);
  });
  const avGlassDst = f.b.g.sink ?? f.b.g;
  const avDomeStart = avGlassDst.emis.length;
  f.dome(f.b.g, avCu, 0.014 + 0.13 * sc, avCv, avR, rgb('#6ab8c2'), 12, 5, 0.88);
  if (activeLit > 0) {
    for (let i = avDomeStart; i < avGlassDst.emis.length; i++) avGlassDst.emis[i] = 3.22;
    avGlassDst.useEmis = true;
  }
  // Glowing rainforest canopy & emerald uplight core inside dome + golden lantern cupola atop dome
  f.cyl(
    activeLit > 0 ? f.b.e : s,
    avCu,
    0.02,
    avCv,
    avR * 0.62,
    0.22 * sc,
    activeLit > 0 ? rgb('#48d6a8') : wc(rgb('#387a3d')),
    8,
    avR * 0.35,
    undefined,
    activeLit > 0 ? 3.45 : 0
  );
  const avApex = 0.014 + 0.13 * sc + avR * 0.88;
  f.cyl(
    activeLit > 0 ? f.b.e : f.b.g,
    avCu,
    avApex - 0.02,
    avCv,
    avR * 0.20,
    0.075 * sc,
    activeLit > 0 ? rgb('#ffe29c') : rgb('#5e7a84'),
    8,
    avR * 0.20,
    undefined,
    activeLit > 0 ? 2.82 : 0
  );
  f.cyl(f.b.m, avCu, avApex + 0.055 * sc, avCv, avR * 0.24, 0.055 * sc, wc(rgb('#538073')), 8, 0.008);

  detail(f, () => {
    // 10 bronze structural meridian ribs curving over the Tropical Aviary dome
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      let prev: V3 = [avCu + ca * avR * 1.02, 0.014 + 0.13 * sc, avCv + sa * avR * 1.02];
      for (let k = 1; k <= 4; k++) {
        const phi = (k / 4) * (Math.PI * 0.45);
        const rK = Math.cos(phi) * avR * 1.02;
        const yK = 0.014 + 0.13 * sc + Math.sin(phi) * avR * 0.88 * 1.02;
        const next: V3 = [avCu + ca * rK, yK, avCv + sa * rK];
        emitStrut(f, f.b.m, prev, next, 0.009 * sc, 0.008 * sc, wc(rgb('#4d5e58')), 4);
        prev = next;
      }
    }
    // Timber paddock fencing around Savanna
    fence(f, nwU0 + 0.02, nwV0 + 0.02, nwU1 - 0.02, nwV1 - 0.02, 0.042, timber, 0, 0.014);
    // Corner ornamental hedges + 10 warm pathway lamps around the Zoo!
    for (const [cu, cv] of [
      [-hu * 0.88, -hv * 0.88],
      [hu * 0.88, -hv * 0.88],
      [-hu * 0.88, hv * 0.66],
      [hu * 0.88, hv * 0.66],
    ]) {
      f.cyl(s, cu, 0.014, cv, 0.09 * sc, 0.08 * sc, hedge, 7, 0.05 * sc);
    }
    if (!boarded) {
      for (const [lu, lv] of [
        [-wHalf - 0.04, hv * 0.56],
        [wHalf + 0.04, hv * 0.56],
        [-wHalf - 0.04, hv * 0.24],
        [wHalf + 0.04, hv * 0.24],
        [-wHalf - 0.04, -hv * 0.46],
        [wHalf + 0.04, -hv * 0.46],
        [-hu * 0.52, rotV + wHalf + 0.04],
        [hu * 0.52, rotV + wHalf + 0.04],
        [-hu * 0.36, hv * 0.88],
        [hu * 0.36, hv * 0.88],
      ]) {
        lampPost(f, lu, lv, 0.014, 0.145, activeLit > 0);
      }
    }
  });
}

// ============================================================================
// 4. EXTRA-BIG THEME PARK CASTLE GATE (`theme_park_gate`, 3x3 Disneyland Gate)
// ============================================================================

function buildThemeParkGate(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const seed = lot.tx * 191 + lot.ty * 127;
  const sc = Math.min(hu, hv) / 1.5;

  const rosePlaza = wc(rgb('#dfd2c2'));
  const castleStone = wc(rgb('#efe6d8'));
  const castleTrim = wc(rgb('#d8cbb8'));
  const royalBlue = wc(rgb('#26549c'));
  const gold = wc(rgb('#e6be4c'));
  const blush = wc(rgb('#e5c3b6'));

  // Rose-limestone arrival forecourt, inlaid Main Street promenade & radial 8-point compass mosaic
  pad(f, -hu * 0.96, -hv * 0.96, hu * 0.96, hv * 0.96, rosePlaza, 0, 0.008);
  f.rbox(s, -hu * 0.34, -hv * 0.20, hu * 0.34, hv * 0.94, 0.008, 0.006, wc(rgb('#e9dfd0')));
  // Radial compass rose medallion framing the central forecourt fountain (stepped heights -> zero coplanar!)
  f.cyl(s, 0, 0.014, hv * 0.44, 0.32 * sc, 0.004, wc(rgb('#c89c68')), 8);
  f.cyl(s, 0, 0.018, hv * 0.44, 0.25 * sc, 0.003, wc(rgb('#ede3d2')), 8);

  // Calm Jewel-Turquoise Castle Moat (`e = 3.20` Tier-1 water + `e = 3.38` inner rim cove) + Lantern Drawbridge
  const moatV0 = -hv * 0.22, moatV1 = hv * 0.06;
  f.rbox(s, -hu * 0.90, moatV0, hu * 0.90, moatV1, 0.008, 0.005, castleTrim);
  glowingPool(f, -hu * 0.86, moatV0 + 0.03, -hu * 0.21, moatV1 - 0.03, 0.016, rgb('#2094b8'), activeLit, 3.20);
  glowingPool(f, hu * 0.21, moatV0 + 0.03, hu * 0.86, moatV1 - 0.03, 0.016, rgb('#2094b8'), activeLit, 3.20);
  if (activeLit > 0) {
    // Crisp submerged stone-edge moat cove-light accent strips (`y = 0.019`, clear of moat plane!)
    f.flat(f.b.e, -hu * 0.84, moatV0 + 0.035, -hu * 0.23, moatV0 + 0.06, 0.019, rgb('#62d8f0'), 3.38);
    f.flat(f.b.e, hu * 0.23, moatV0 + 0.035, hu * 0.84, moatV0 + 0.06, 0.019, rgb('#62d8f0'), 3.38);
  }
  // Central stone drawbridge span across moat + ornate crenellated parapet & warm lantern posts
  f.rbox(s, -hu * 0.22, moatV0 - 0.02, hu * 0.22, moatV1 + 0.02, 0.014, 0.016, castleStone);
  f.rbox(s, -hu * 0.22, moatV0 - 0.02, -hu * 0.175, moatV1 + 0.02, 0.030, 0.042, castleTrim);
  f.rbox(s, hu * 0.175, moatV0 - 0.02, hu * 0.22, moatV1 + 0.02, 0.030, 0.042, castleTrim);
  for (const su of [-1, 1]) {
    for (const bv of [moatV0 + 0.02, moatV1 - 0.02]) {
      f.box(s, su * hu * 0.198, 0.072, bv, 0.032 * sc, 0.046 * sc, 0.032 * sc, castleStone);
      if (activeLit > 0) {
        f.cyl(f.b.e, su * hu * 0.198, 0.072 + 0.046 * sc, bv, 0.018 * sc, 0.032 * sc, rgb('#ffdf92'), 6, 0.014 * sc, undefined, 2.78);
      }
    }
  }

  // Central Gilded Star Fountain with Calm Sapphire Basin (`e = 3.22`) & Bright Illuminated Water Plume (`e = 3.44`)
  fountain(f, 0, hv * 0.44, 0.21 * sc, 0.021, activeLit > 0);
  f.cyl(f.b.g, 0, 0.051, hv * 0.44, 0.165 * sc, 0.004, rgb('#229cc2'), 12, 0.165 * sc, undefined, activeLit > 0 ? 3.22 : 0);
  if (activeLit > 0) {
    f.cyl(f.b.e, 0, 0.056, hv * 0.44, 0.038 * sc, 0.14 * sc, rgb('#ffe9a6'), 8, 0.010 * sc, undefined, 2.86);
  }

  // Twin Main Street Victorian Arcades (`±0.38*hu .. ±0.92*hu, v = 0.10*hv .. 0.72*hv`)
  for (const [wu0, wu1, inSide, idx] of [
    [-hu * 0.92, -hu * 0.38, 1 as const, 0],
    [hu * 0.38, hu * 0.92, 3 as const, 1],
  ]) {
    const mv0 = hv * 0.10, mv1 = hv * 0.72;
    const wy = windowedBlock(f, wu0, mv0, wu1, mv1, 0.014, 2, {
      wall: idx === 0 ? blush : wc(rgb('#e8dcc6')),
      trim: castleStone,
      roof: royalBlue,
      lit: activeLit,
      boarded,
      shop: true,
      awning: null,
      entrance: false,
      cornice: true,
      parapet: false,
      clutter: false,
      bayW: 0.16,
    }, seed + idx * 29);
    const inEdge = inSide === 1 ? wu1 : wu0;
    stripedAwning(f, inSide, mv0 + 0.04, mv1 - 0.04, inEdge, 0.014 + FLOOR_H * 1.15, 0.08 * sc, idx === 0 ? rgb('#b83b42') : royalBlue, castleStone, 0.02);
    stripedAwning(f, 0, wu0 + 0.04, wu1 - 0.04, mv1, 0.014 + FLOOR_H * 1.15, 0.08 * sc, idx === 0 ? rgb('#b83b42') : royalBlue, castleStone, 0.02);
    balconyRow(f, mv0 + 0.06, mv1 - 0.06, inEdge, 0.014 + FLOOR_H * 1.48, 0.04 * sc, castleStone, wc(rgb('#3c4450')), true, inSide as 1 | 3);
    mansard(f, wu0 + 0.01, mv0 + 0.01, wu1 - 0.01, mv1 - 0.01, wy + 0.004, 0.14 * sc, royalBlue, activeLit, seed + idx * 41);
    // Gilded roof ridge cresting & warm shopfront glow strip
    f.box(f.b.m, (wu0 + wu1) * 0.5, wy + 0.148 * sc, (mv0 + mv1) * 0.5, 0.018 * sc, 0.032 * sc, (mv1 - mv0) * 0.68, gold);
    if (activeLit > 0) {
      f.box(f.b.e, inEdge + (inSide === 1 ? 0.026 : -0.026), 0.014 + FLOOR_H * 1.02, (mv0 + mv1) * 0.5, 0.016, 0.018, (mv1 - mv0) * 0.72, rgb('#ffe098'), { e: 2.66 });
    }
  }
  // Warm Champagne-Gold & Rose-Amber Main Street Festoon Garlands (`e = 2.86`)
  const festCols = [rgb('#ffe498'), rgb('#ffb27a'), rgb('#fff2cc')];
  emitFestoon(f, [-hu * 0.38, 0.36 * sc, hv * 0.24], [hu * 0.38, 0.36 * sc, hv * 0.24], 0.05 * sc, 5, 0.02 * sc, festCols, activeLit);
  emitFestoon(f, [-hu * 0.38, 0.36 * sc, hv * 0.62], [hu * 0.38, 0.36 * sc, hv * 0.62], 0.05 * sc, 5, 0.02 * sc, festCols, activeLit);

  // Belle Époque Domed Octagonal Ticket Pavilions (360° lit!) + Grand Curved Welcome Arch (+v)
  for (const su of [-1, 1]) {
    const ku = su * hu * 0.56, kv = hv * 0.85;
    f.cyl(s, ku, 0.014, kv, 0.125 * sc, 0.018 * sc, castleTrim, 8);
    f.cyl(s, ku, 0.014 + 0.018 * sc, kv, 0.108 * sc, 0.145 * sc, castleStone, 8);
    f.cyl(s, ku, 0.014 + 0.163 * sc, kv, 0.132 * sc, 0.088 * sc, royalBlue, 8, 0.032 * sc);
    f.cyl(f.b.m, ku, 0.014 + 0.251 * sc, kv, 0.018 * sc, 0.048 * sc, gold, 6, 0.004 * sc);
    // 3-sided arched ticket windows (+v, -v, inward) with crisp dark-glass daytime/unlit fallback + serving sill
    const tkBat = activeLit > 0 ? f.b.e : f.b.g;
    const tkCol = activeLit > 0 ? rgb('#ffe29c') : rgb('#3e5566');
    const tkE = activeLit > 0 ? 2.74 : 0;
    f.face(tkBat, ku, kv + 0.108 * sc, 0, 1, -0.042 * sc, 0.042 * sc, 0.055 * sc, 0.145 * sc, tkCol, tkE, 0.006);
    f.face(tkBat, ku, kv - 0.108 * sc, 0, -1, -0.042 * sc, 0.042 * sc, 0.055 * sc, 0.145 * sc, tkCol, tkE, 0.006);
    f.face(tkBat, ku - su * 0.108 * sc, kv, -su as -1 | 1, 0, -0.042 * sc, 0.042 * sc, 0.055 * sc, 0.145 * sc, tkCol, tkE, 0.006);
    if (activeLit > 0) {
      f.cyl(f.b.e, ku, 0.014 + 0.228 * sc, kv, 0.036 * sc, 0.024 * sc, rgb('#ffe8a0'), 6, 0.032 * sc, undefined, 2.82);
    }
  }
  // Ornate Wrought-Iron & Gold Curved Welcome Entry Arch
  for (const su of [-1, 1]) {
    f.box(s, su * hu * 0.30, 0.014, hv * 0.90, 0.062 * sc, 0.035 * sc, 0.062 * sc, castleTrim);
    f.box(s, su * hu * 0.30, 0.014 + 0.035 * sc, hv * 0.90, 0.048 * sc, 0.225 * sc, 0.048 * sc, castleStone);
    f.cyl(f.b.m, su * hu * 0.30, 0.014 + 0.26 * sc, hv * 0.90, 0.022 * sc, 0.048 * sc, gold, 6, 0.004 * sc);
  }
  f.box(f.b.m, 0, 0.014 + 0.225 * sc, hv * 0.90, hu * 0.66, 0.040 * sc, 0.040 * sc, gold);
  f.box(s, 0, 0.014 + 0.265 * sc, hv * 0.90, hu * 0.34, 0.044 * sc, 0.036 * sc, royalBlue);
  if (activeLit > 0) {
    f.face(f.b.e, 0, hv * 0.90 + 0.021 * sc, 0, 1, -hu * 0.24, hu * 0.24, 0.014 + 0.230 * sc, 0.014 + 0.260 * sc, rgb('#ffe8a0'), 2.86, 0.005);
    f.face(f.b.e, 0, hv * 0.90 - 0.021 * sc, 0, -1, -hu * 0.24, hu * 0.24, 0.014 + 0.230 * sc, 0.014 + 0.260 * sc, rgb('#ffe8a0'), 2.86, 0.005);
  }

  // ---- ARTICULATED 7-SPIRE FAIRYTALE CASTLE KEEP (`-0.84*hu..0.84*hu, -0.90*hv..-0.22*hv`) ----
  const kU0 = -hu * 0.84, kU1 = hu * 0.84;
  const kV0 = -hv * 0.90, kV1 = -hv * 0.22;
  // Tier 1 Curtain Wall with stone buttresses, crenellated battlements, warm wall-wash & gilded Gothic Portal
  const t1H = 0.38 * sc;
  const t1Top = 0.014 + 0.045 * sc + t1H;
  plinth(f, kU0, kV0, kU1, kV1, 0.014, 0.045 * sc, castleTrim, 0.01);
  f.rbox(s, kU0, kV0, kU1, kV1, 0.014 + 0.045 * sc, t1H, castleStone);
  parapet(f, kU0, kV0, kU1, kV1, t1Top, 0.042 * sc, 0.035 * sc, castleTrim);
  // Crenellated merlons crowning front & rear curtain walls
  for (let m = 0; m < 7; m++) {
    const mu = kU0 + 0.14 * sc + (m / 6) * (kU1 - kU0 - 0.28 * sc);
    f.box(s, mu, t1Top + 0.042 * sc, kV1 - 0.018 * sc, 0.075 * sc, 0.036 * sc, 0.034 * sc, castleStone);
    f.box(s, mu, t1Top + 0.042 * sc, kV0 + 0.018 * sc, 0.075 * sc, 0.036 * sc, 0.034 * sc, castleStone);
  }
  // Deep Gilded Gothic Entry Portal (`e = 2.84`) + Wrought-Iron Portcullis Bars
  archFace(f, f.b.m, 0, kV1, 0, 1, 0, 0.26 * sc, 0.014, 0.37 * sc, gold, 0, 0.008, 10);
  archFace(
    f,
    activeLit > 0 ? f.b.e : s,
    0,
    kV1,
    0,
    1,
    0,
    0.195 * sc,
    0.018,
    0.325 * sc,
    activeLit > 0 ? rgb('#ffd882') : rgb('#3a332e'),
    activeLit > 0 ? 2.84 : 0,
    0.014,
    10
  );
  detail(f, () => {
    // Raised Gothic iron portcullis grid across top half of arch
    for (const pu of [-0.11, -0.055, 0, 0.055, 0.11]) {
      f.box(f.b.m, pu * sc, 0.21 * sc, kV1 + 0.018, 0.008 * sc, 0.105 * sc, 0.008 * sc, wc(rgb('#2b323c')));
    }
    f.box(f.b.m, 0, 0.24 * sc, kV1 + 0.018, 0.28 * sc, 0.009 * sc, 0.009 * sc, wc(rgb('#2b323c')));
  });
  // Buttresses + Warm Champagne-Gold Grazing Uplights (`e = 2.40`) + Glowing Gothic Lancets
  for (const su of [-0.62, -0.38, 0.38, 0.62]) {
    const bu = su * hu;
    f.box(s, bu, 0.014, kV1 + 0.018 * sc, 0.068 * sc, t1H + 0.045 * sc, 0.046 * sc, castleTrim);
    if (activeLit > 0) {
      f.box(f.b.e, bu, 0.022, kV1 + 0.048 * sc, 0.052 * sc, 0.028, 0.022 * sc, rgb('#ffd688'), { e: 2.52 });
      // Subtle vertical stone wall-wash bar grazing the curtain wall
      f.face(f.b.e, bu, kV1 + 0.043 * sc, 0, 1, -0.024 * sc, 0.024 * sc, 0.055 * sc, t1H * 0.85, rgb('#ffdea2'), 2.34, 0.005);
    }
  }
  for (const su of [-0.50, 0.50]) {
    const lu = su * hu;
    for (const [pv, nv] of [[kV1, 1 as const], [kV0, -1 as const]]) {
      archFace(
        f,
        activeLit > 0 ? f.b.e : f.b.g,
        lu,
        pv,
        0,
        nv,
        0,
        0.058 * sc,
        0.14 * sc,
        0.34 * sc,
        activeLit > 0 ? rgb('#ffe09e') : rgb('#4b5d6e'),
        activeLit > 0 ? 2.74 : 0,
        0.008,
        6
      );
    }
  }

  // Tier 2 Upper Palace (`-0.52*hu..0.52*hu, -0.82*hv..-0.32*hv`) + TRUE Vertical Gilded Royal Star Clock!
  const t2Base = t1Top;
  const t2H = 0.36 * sc;
  f.rbox(s, -hu * 0.52, -hv * 0.82, hu * 0.52, -hv * 0.32, t2Base, t2H, blush);
  f.gable(s, 0, t2Base + t2H, -hv * 0.57, hu * 1.08, hv * 0.54, 0.23 * sc, royalBlue, true, 0.02);
  // FIXED Royal Star Clock: flush wall-mounted gilded bezel + glowing dial + vertical clock hands (no sticking-out shelf!)
  const clkV = -hv * 0.32;
  const clkY = t2Base + t2H * 0.54;
  f.box(f.b.m, 0, clkY - 0.11 * sc, clkV + 0.008, 0.22 * sc, 0.22 * sc, 0.016, gold);
  f.face(
    activeLit > 0 ? f.b.e : f.b.g,
    0,
    clkV + 0.016,
    0,
    1,
    -0.088 * sc,
    0.088 * sc,
    clkY - 0.088 * sc,
    clkY + 0.088 * sc,
    activeLit > 0 ? rgb('#fff0b4') : rgb('#557088'),
    activeLit > 0 ? 2.86 : 0,
    0.005
  );
  // Crisp dark-gold clock hands & top pediment crown
  f.box(f.b.m, 0, clkY, clkV + 0.024, 0.012 * sc, 0.068 * sc, 0.008, wc(rgb('#2c241c')));
  f.box(f.b.m, 0.028 * sc, clkY - 0.006 * sc, clkV + 0.024, 0.056 * sc, 0.012 * sc, 0.008, wc(rgb('#2c241c')));
  // Side glowing arched palace windows on Tier 2
  for (const su of [-1, 1]) {
    archFace(
      f,
      activeLit > 0 ? f.b.e : f.b.g,
      su * hu * 0.52,
      -hv * 0.57,
      su as -1 | 1,
      0,
      0,
      0.065 * sc,
      t2Base + 0.07 * sc,
      t2Base + 0.27 * sc,
      activeLit > 0 ? rgb('#ffe29c') : rgb('#4b5d6e'),
      activeLit > 0 ? 2.72 : 0,
      0.008,
      6
    );
  }

  // Tier 3 — 7 Clustered Cobalt-Blue Conical Spires with PROUD Exterior Sapphire Collars (`r*1.19`, `e = 3.44`),
  // 4 Gilded Meridian Ribs, Illuminated Turret Lancets & Golden Finials!
  const emitTurret = (tu: number, tv: number, y0: number, r: number, hShaft: number, hCone: number, hasFlag = false) => {
    f.cyl(s, tu, y0, tv, r, hShaft, castleStone, 10);
    // Warm glowing lancet slits on front & sides of turret shaft
    if (activeLit > 0) {
      f.box(f.b.e, tu, y0 + hShaft * 0.55, tv + r + 0.004, r * 0.34, hShaft * 0.26, 0.012, rgb('#ffe09a'), { e: 2.72 });
      f.box(f.b.e, tu, y0 + hShaft * 0.55, tv - r - 0.004, r * 0.34, hShaft * 0.26, 0.012, rgb('#ffe09a'), { e: 2.72 });
    }
    // Corbelled limestone ring
    f.cyl(s, tu, y0 + hShaft, tv, r * 1.15, 0.032 * sc, castleTrim, 10);
    // Conical cobalt-blue spire roof
    const coneY = y0 + hShaft + 0.032 * sc;
    f.cyl(s, tu, coneY, tv, r * 1.16, hCone, royalBlue, 10, 0.01);
    // FIXED Proud Exterior Sapphire Night Collar Ring (`r * 1.21` > `r * 1.16` -> 100% unoccluded!)
    if (activeLit > 0) {
      f.cyl(f.b.e, tu, coneY - 0.004 * sc, tv, r * 1.22, 0.042 * sc, rgb('#4ca4ff'), 10, r * 1.17, undefined, 3.44);
    }
    // 4 Gilded Meridian Ribs running cleanly outside the cone to the golden finial
    detail(f, () => {
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        emitStrut(
          f,
          f.b.m,
          [tu + Math.cos(a) * r * 1.18, coneY + 0.01 * sc, tv + Math.sin(a) * r * 1.18],
          [tu, coneY + hCone, tv],
          0.008 * sc,
          0.004 * sc,
          gold,
          4
        );
      }
    });
    f.cyl(f.b.m, tu, coneY + hCone, tv, 0.015 * sc, 0.11 * sc, gold, 5, 0.002);
    if (hasFlag) flagPole(f, tu, tv, coneY + hCone + 0.04 * sc, 0.18 * sc, lot.civCol);
  };
  // 4 Outer Corner Turrets
  for (const [tu, tv] of [
    [kU0 + 0.04, kV1 - 0.04],
    [kU1 - 0.04, kV1 - 0.04],
    [kU0 + 0.04, kV0 + 0.04],
    [kU1 - 0.04, kV0 + 0.04],
  ]) {
    emitTurret(tu, tv, 0.014, 0.14 * sc, 0.72 * sc, 0.42 * sc);
  }
  // 2 Upper Flanking Belfry Spires
  for (const su of [-1, 1]) {
    emitTurret(su * hu * 0.34, -hv * 0.56, t2Base, 0.125 * sc, 0.56 * sc, 0.44 * sc);
  }
  // 1 Soaring Central Grand Fairy-Tale Spire (apex ~1.88*sc!)
  emitTurret(0, -hv * 0.62, t2Base + t2H * 0.6, 0.185 * sc, 0.52 * sc, 0.66 * sc, true);

  // Twin soft-feathered celebratory night skybeams rising gracefully behind the castle spires
  emitSkyBeam(f, [-hu * 0.42, 0.72 * sc, kV0 + 0.14], [-hu * 0.14, 2.35 * sc, kV0 - 0.10], 0.03 * sc, 0.12 * sc, rgb('#ffe0a2'), 0.36, activeLit);
  emitSkyBeam(f, [hu * 0.42, 0.72 * sc, kV0 + 0.14], [hu * 0.14, 2.35 * sc, kV0 - 0.10], 0.03 * sc, 0.12 * sc, rgb('#84c8ff'), 0.36, activeLit);

  detail(f, () => {
    // 4 Manicured Conical Topiaries in limestone urns along Main Street forecourt
    for (const [tu, tv] of [
      [-hu * 0.30, hv * 0.24],
      [hu * 0.30, hv * 0.24],
      [-hu * 0.30, hv * 0.62],
      [hu * 0.30, hv * 0.62],
    ]) {
      f.cyl(s, tu, 0.014, tv, 0.032 * sc, 0.034 * sc, castleStone, 6);
      f.cyl(s, tu, 0.048 * sc, tv, 0.044 * sc, 0.095 * sc, wc(rgb('#3e8442')), 7, 0.008 * sc);
      f.cyl(s, tu, 0.125 * sc, tv, 0.026 * sc, 0.048 * sc, wc(rgb('#4d9a4c')), 7, 0.005 * sc);
    }
    for (const [lu, lv] of [
      [-hu * 0.22, moatV1 + 0.04],
      [hu * 0.22, moatV1 + 0.04],
      [-hu * 0.28, hv * 0.78],
      [hu * 0.28, hv * 0.78],
    ]) {
      if (!boarded) lampPost(f, lu, lv, 0.014, 0.15, activeLit > 0);
    }
  });
}

// ============================================================================
// 5. CUSTOMIZABLE 3D MEGA ROLLER COASTER (`roller_coaster`, 4x4 Modular Track Engine)
// ============================================================================

function buildRollerCoaster(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const sc = Math.min(hu, hv) / 2.0; // 1.0 on 4x4 default!

  // Resolve per-lot custom coaster blueprint (falls back to civ saved blueprint -> classic Cyclone!)
  const civ = lot.state?.getCiv?.(lot.t.ownerCivId);
  const design = normalizeCustomCoasterDesign(lot.t.customCoaster ?? civ?.themeParkMiniGame?.customCoaster);
  const spec = compileCustomCoasterSpec(design, sc);
  const { pts, banks, isLiftPt, isLoopPt, isLaunchPt, isHoldPt, isStationPt, loopAxles } = spec;
  const trackFrames = computeBishopFrames(pts, banks, true, isLoopPt, loopAxles);

  const isWoodie = design.archetype === 'wooden_cyclone';
  const isLaunch = design.archetype === 'lsm_launch';
  const isDive = design.archetype === 'dive_drop';
  const spineCol = wc(rgb(design.trackHex));
  const railTop = wc(isWoodie ? rgb('#d8b482') : rgb('#eef2f6'));
  const steelCol = wc(rgb(design.supportHex));
  const footCol = wc(rgb('#a49c90'));
  const rockCol = wc(rgb('#756e66'));
  const cedar = wc(rgb('#8c6038'));

  // Landscaped concrete midway apron + lush green turf infield + gravel promenade accents
  pad(f, -hu * 0.96, -hv * 0.96, hu * 0.96, hv * 0.96, wc(rgb('#d2cab8')), 0, 0.008);
  f.rbox(s, -hu * 0.88, -hv * 0.88, hu * 0.88, hv * 0.44, 0.008, 0.005, wc(rgb('#5d9644')));

  // Sculpted Rock-Rimmed Splash Lagoon (Tier-1 sapphire `e = 3.20` + bright fountain geyser `e = 3.46`)
  if (design.hasSplashPool) {
    const lcU = Math.max(-0.55 * sc, Math.min(0.65 * sc, spec.splashCenter[0]));
    const lcV = Math.max(-0.45 * sc, Math.min(0.32 * sc, spec.splashCenter[1]));
    const pondU0 = lcU - 0.56 * sc, pondU1 = lcU + 0.56 * sc;
    const pondV0 = lcV - 0.38 * sc, pondV1 = lcV + 0.38 * sc;
    f.rbox(s, pondU0 - 0.055, pondV0 - 0.055, pondU1 + 0.055, pondV1 + 0.055, 0.013, 0.012, wc(rgb('#cfc5b0')));
    glowingPool(f, pondU0, pondV0, pondU1, pondV1, 0.026, rgb('#1d8db2'), activeLit, 3.20);
    if (activeLit > 0) {
      f.flat(f.b.e, pondU0 + 0.02, pondV0 + 0.02, pondU1 - 0.02, pondV0 + 0.05, 0.029, rgb('#60e4fa'), 3.38);
      f.flat(f.b.e, pondU0 + 0.02, pondV1 - 0.05, pondU1 - 0.02, pondV1 - 0.02, 0.029, rgb('#60e4fa'), 3.38);
    }
    // Natural limestone boulders & animated-look shimmering splash geyser plume
    for (const [bu, bv, br] of [
      [pondU0 - 0.03, pondV0 + 0.06, 0.095],
      [pondU1 + 0.02, pondV0 + 0.10, 0.085],
      [pondU0 + 0.14, pondV1 + 0.03, 0.075],
      [pondU1 - 0.12, pondV1 + 0.02, 0.080],
    ]) {
      f.cyl(s, bu, 0.013, bv, br * sc, 0.055 * sc, rockCol, 7, br * 0.62 * sc);
    }
    f.cyl(
      activeLit > 0 ? f.b.e : f.b.g,
      lcU,
      0.028,
      lcV,
      0.042 * sc,
      0.13 * sc,
      rgb('#7ef0ff'),
      8,
      0.014 * sc,
      undefined,
      activeLit > 0 ? 3.46 : 0
    );
  }

  // ---- ARCHETYPE-DRIVEN 3D TRACK SPLINE (3-Rail Tubular Steel OR Laminated Timber Bed!) ----
  if (isWoodie) {
    // Wide laminated timber track deck + side catwalk planks
    const woodDeckProf: Array<[number, number]> = [
      [-0.062 * sc, -0.026 * sc],
      [0.062 * sc, -0.026 * sc],
      [0.062 * sc, 0.010 * sc],
      [-0.062 * sc, 0.010 * sc],
    ];
    emitSweptProfile(f, s, pts, woodDeckProf, banks, spineCol, railTop, true, 0, true, trackFrames);
    // Twin sleek beveled brushed-steel running rails atop timber deck (45° angled ridge -> zero coplanar!)
    for (const side of [-0.040 * sc, 0.040 * sc]) {
      const stripProf: Array<[number, number]> = [
        [side - 0.010 * sc, 0.015 * sc],
        [side, 0.025 * sc],
        [side + 0.010 * sc, 0.015 * sc],
      ];
      emitSweptProfile(f, f.b.m, pts, stripProf, banks, wc(rgb('#dce2ea')), wc(rgb('#f0f4f8')), true, 0, false, trackFrames);
    }
  } else {
    // 3-Rail Steel Box/Triangular Spine (B&M wide box for Dive, sleek tubular triangular truss for Steel/LSM!)
    const halfW = isDive ? 0.056 * sc : 0.044 * sc;
    const spineProf: Array<[number, number]> = isDive
      ? [
          [-halfW * 0.72, -0.036 * sc],
          [halfW * 0.72, -0.036 * sc],
          [halfW * 0.72, 0.006 * sc],
          [-halfW * 0.72, 0.006 * sc],
        ]
      : [
          [0, -0.040 * sc],
          [halfW * 0.88, 0.004 * sc],
          [-halfW * 0.88, 0.004 * sc],
        ];
    emitSweptProfile(f, f.b.m, pts, spineProf, banks, spineCol, shade(spineCol, 1.12), true, 0, true, trackFrames);
    // Twin elevated metallic silver running rails (sleek angled tubular cap -> zero bottom coplanar with box spine!)
    for (const side of [-halfW, halfW]) {
      const railProf: Array<[number, number]> = [
        [side - 0.011 * sc, 0.011 * sc],
        [side, 0.024 * sc],
        [side + 0.011 * sc, 0.011 * sc],
      ];
      emitSweptProfile(f, f.b.m, pts, railProf, banks, shade(spineCol, 0.92), railTop, true, 0, false, trackFrames);
    }
    // Cross-ties joining tubular rails along the spine (`detail`)
    detail(f, () => {
      for (let i = 0; i < pts.length; i += 2) {
        const p = pts[i];
        const r = trackFrames.rights[i];
        const u = trackFrames.ups[i];
        const a: V3 = [p[0] - r[0] * halfW + u[0] * 0.008 * sc, p[1] - r[1] * halfW + u[1] * 0.008 * sc, p[2] - r[2] * halfW + u[2] * 0.008 * sc];
        const b: V3 = [p[0] + r[0] * halfW + u[0] * 0.008 * sc, p[1] + r[1] * halfW + u[1] * 0.008 * sc, p[2] + r[2] * halfW + u[2] * 0.008 * sc];
        emitStrut(f, f.b.m, a, b, 0.008 * sc, 0.008 * sc, shade(spineCol, 0.88), 4);
      }
    });
  }

  // ---- CHAIN LIFT EVACUATION CATWALK, LSM LAUNCH STATORS & DIVE HOLD DECK ----
  detail(f, () => {
    const liftSide = 0.088 * sc;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const r = trackFrames.rights[i];
      const u = trackFrames.ups[i];
      if (isLiftPt[i]) {
        const pNext = pts[(i + 1) % pts.length];
        if (isLiftPt[(i + 1) % pts.length]) {
          const rN = trackFrames.rights[(i + 1) % pts.length];
          const cwA: V3 = [p[0] + r[0] * liftSide, p[1] - 0.005 * sc, p[2] + r[2] * liftSide];
          const cwB: V3 = [pNext[0] + rN[0] * liftSide, pNext[1] - 0.005 * sc, pNext[2] + rN[2] * liftSide];
          emitStrut(f, f.b.m, cwA, cwB, 0.018 * sc, 0.018 * sc, shade(steelCol, 0.84), 4);
          // Safety handrail along outer lift stair edge
          emitStrut(f, f.b.m, [cwA[0], cwA[1] + 0.055 * sc, cwA[2]], [cwB[0], cwB[1] + 0.055 * sc, cwB[2]], 0.006 * sc, 0.006 * sc, railTop, 4);
        }
      } else if (isLaunchPt[i]) {
        // Electromagnetic LSM stator fin modules flanking the launch trench!
        for (const side of [-0.068 * sc, 0.068 * sc]) {
          const fx = p[0] + r[0] * side;
          const fy = p[1] + 0.012 * sc;
          const fz = p[2] + r[2] * side;
          f.box(
            activeLit > 0 ? f.b.e : f.b.m,
            fx,
            fy,
            fz,
            0.022 * sc,
            0.036 * sc,
            0.028 * sc,
            activeLit > 0 ? rgb('#36f0ff') : wc(rgb('#385878')),
            { e: activeLit > 0 ? 3.72 : 0 }
          );
        }
      } else if (isHoldPt[i]) {
        // Dive Coaster elevated cantilevered holding-brake inspection platform
        f.box(f.b.m, p[0] + r[0] * 0.11 * sc, p[1] - 0.02 * sc, p[2] + r[2] * 0.11 * sc, 0.095 * sc, 0.020 * sc, 0.095 * sc, steelCol);
      }
      void u;
    }
  });

  // ---- FULL-CIRCUIT DOUBLE-SIDED NIGHT LIGHTING SPECTACLE (`lightingMode`, strictly `activeLit > 0`) ----
  if (activeLit > 0) {
    const ledBase = isDive ? 0.072 * sc : 0.058 * sc;
    const ledOut = ledBase + 0.014 * sc;
    const ledRightProf: Array<[number, number]> = [
      [ledBase, 0.002 * sc],
      [ledOut, -0.010 * sc],
      [ledOut, 0.014 * sc],
    ];
    const ledLeftProf: Array<[number, number]> = [
      [-ledOut, -0.010 * sc],
      [-ledBase, 0.002 * sc],
      [-ledOut, 0.014 * sc],
    ];
    if (design.lightingMode === 'vintage_bulbs') {
      // Classic Coney Island warm 2700K incandescent chase bulbs along BOTH track rails!
      for (let i = 0; i < pts.length; i += 2) {
        const p = pts[i];
        const r = trackFrames.rights[i];
        const u = trackFrames.ups[i];
        for (const side of [-0.068 * sc, 0.068 * sc]) {
          f.box(
            f.b.e,
            p[0] + r[0] * side + u[0] * 0.014 * sc,
            p[1] + r[1] * side + u[1] * 0.014 * sc,
            p[2] + r[2] * side + u[2] * 0.014 * sc,
            0.022 * sc,
            0.022 * sc,
            0.022 * sc,
            rgb('#ffe296'),
            { e: 2.86 }
          );
        }
      }
    } else {
      const baseCol =
        design.lightingMode === 'launch_surge'
          ? rgb('#32ecff')
          : design.lightingMode === 'spotlight_crown'
            ? rgb('#ffd87a')
            : rgb('#ff8452');
      const baseE = design.lightingMode === 'launch_surge' ? 3.60 : 3.48;
      // Full-circuit double-sided accent neon rails so ZERO 70% dark track stretches exist at night!
      emitSweptProfile(f, f.b.e, pts, ledRightProf, null, baseCol, baseCol, true, baseE, true, trackFrames);
      emitSweptProfile(f, f.b.e, pts, ledLeftProf, null, baseCol, baseCol, true, baseE, true, trackFrames);

      // Highlight lift hill in warm golden amber & vertical loops in vibrant sapphire-cyan!
      const emitSubGlow = (mask: readonly boolean[], col: RGB, eVal: number) => {
        let start = -1;
        for (let i = 0; i <= pts.length; i++) {
          const on = i < pts.length && mask[i];
          if (on && start < 0) start = i;
          if (!on && start >= 0) {
            if (i - start >= 2) {
              const subPts = pts.slice(start, i);
              const subFr = { rights: trackFrames.rights.slice(start, i), ups: trackFrames.ups.slice(start, i) };
              const hiR: Array<[number, number]> = [[0.064 * sc, 0.016 * sc], [0.078 * sc, 0.008 * sc], [0.078 * sc, 0.024 * sc]];
              const hiL: Array<[number, number]> = [[-0.078 * sc, 0.008 * sc], [-0.064 * sc, 0.016 * sc], [-0.078 * sc, 0.024 * sc]];
              emitSweptProfile(f, f.b.e, subPts, hiR, null, col, col, false, eVal, true, subFr);
              emitSweptProfile(f, f.b.e, subPts, hiL, null, col, col, false, eVal, true, subFr);
            }
            start = -1;
          }
        }
      };
      emitSubGlow(isLiftPt, rgb('#ffbe4a'), 3.66);
      emitSubGlow(isLoopPt, rgb('#36f0ff'), 3.72);
      if (isLaunch) emitSubGlow(isLaunchPt, rgb('#ff42a8'), 3.76);
    }

    // Subtle upward architectural skybeams illuminating the crest / loop crown
    const pkBeam = pts[spec.peakIdx];
    const beamStrength = design.lightingMode === 'spotlight_crown' ? 0.34 : 0.22;
    const beamCol = design.lightingMode === 'launch_surge' ? rgb('#52e8ff') : rgb('#ffe29c');
    emitSkyBeam(f, [pkBeam[0], 0.04, pkBeam[2]], [pkBeam[0], pkBeam[1] + 0.55 * sc, pkBeam[2]], 0.03 * sc, 0.14 * sc, beamCol, beamStrength, activeLit);
    if (design.lightingMode === 'spotlight_crown') {
      emitSkyBeam(f, [0.08 * sc, 0.04, -0.18 * sc], [0.08 * sc, 1.85 * sc, -0.18 * sc], 0.03 * sc, 0.15 * sc, rgb('#82ccff'), 0.30, activeLit);
    }
  }

  // ---- STRUCTURAL SUPPORTS: NORMAL-ALIGNED STEEL A-FRAMES OR DENSE WOODEN LATTICE TRESTLE ----
  const supportStep = isWoodie ? 2 : 3;
  for (let i = 0; i < pts.length; i += supportStep) {
    if (isStationPt[i]) continue;
    if (design.hasTunnel && Math.abs(i - spec.tunnelIdx) <= 2) continue;
    if (design.hasHeadchopper && Math.abs(i - spec.headchopperIdx) <= 1) continue;
    const p = pts[i];
    if (p[1] < 0.24 * sc) continue;
    // Project local track `right` horizontally so bents sit cleanly perpendicular to the rail!
    const r = trackFrames.rights[i];
    const hLen = Math.hypot(r[0], r[2]);
    const hRx = hLen > 0.05 ? r[0] / hLen : 1;
    const hRz = hLen > 0.05 ? r[2] / hLen : 0;

    if (isLoopPt[i]) {
      // Only brace lower loop shoulders (keep upper 360° arch clean & self-supporting!)
      if (p[1] > 0.68 * sc) continue;
      const spread = 0.20 * sc;
      const legA: V3 = [Math.max(-hu * 0.90, Math.min(hu * 0.90, p[0] - hRx * spread)), 0.014, Math.max(-hv * 0.90, Math.min(hv * 0.90, p[2] - hRz * spread))];
      const legB: V3 = [Math.max(-hu * 0.90, Math.min(hu * 0.90, p[0] + hRx * spread)), 0.014, Math.max(-hv * 0.90, Math.min(hv * 0.90, p[2] + hRz * spread))];
      const topP: V3 = [p[0], p[1] - 0.036 * sc, p[2]];
      emitStrut(f, f.b.m, legA, topP, 0.024 * sc, 0.017 * sc, steelCol, 4);
      emitStrut(f, f.b.m, legB, topP, 0.024 * sc, 0.017 * sc, steelCol, 4);
      f.box(s, legA[0], 0.008, legA[2], 0.068 * sc, 0.024, 0.068 * sc, footCol);
      f.box(s, legB[0], 0.008, legB[2], 0.068 * sc, 0.024, 0.068 * sc, footCol);
      continue;
    }

    if (isWoodie) {
      // Authentic Coney Island Cyclone whitewashed timber lattice bent!
      const bW = Math.min(0.18 * sc, 0.075 * sc + p[1] * 0.065);
      const tW = 0.064 * sc;
      const bA: V3 = [Math.max(-hu * 0.90, Math.min(hu * 0.90, p[0] - hRx * bW)), 0.014, Math.max(-hv * 0.90, Math.min(hv * 0.90, p[2] - hRz * bW))];
      const bB: V3 = [Math.max(-hu * 0.90, Math.min(hu * 0.90, p[0] + hRx * bW)), 0.014, Math.max(-hv * 0.90, Math.min(hv * 0.90, p[2] + hRz * bW))];
      const tA: V3 = [p[0] - hRx * tW, p[1] - 0.042 * sc, p[2] - hRz * tW];
      const tB: V3 = [p[0] + hRx * tW, p[1] - 0.042 * sc, p[2] + hRz * tW];
      emitStrut(f, s, bA, tA, 0.017 * sc, 0.014 * sc, steelCol, 4);
      emitStrut(f, s, bB, tB, 0.017 * sc, 0.014 * sc, steelCol, 4);
      emitStrut(f, s, tA, tB, 0.012 * sc, 0.012 * sc, shade(steelCol, 0.92), 4);
      // Multi-bay horizontal ledgers & diagonal timber X-bracing
      const bays = Math.max(1, Math.min(4, Math.floor(p[1] / (0.34 * sc))));
      for (let b = 0; b < bays; b++) {
        const f0 = b / bays, f1 = (b + 1) / bays;
        const l0: V3 = [bA[0] + (tA[0] - bA[0]) * f0, bA[1] + (tA[1] - bA[1]) * f0, bA[2] + (tA[2] - bA[2]) * f0];
        const r0: V3 = [bB[0] + (tB[0] - bB[0]) * f0, bB[1] + (tB[1] - bB[1]) * f0, bB[2] + (tB[2] - bB[2]) * f0];
        const l1: V3 = [bA[0] + (tA[0] - bA[0]) * f1, bA[1] + (tA[1] - bA[1]) * f1, bA[2] + (tA[2] - bA[2]) * f1];
        const r1: V3 = [bB[0] + (tB[0] - bB[0]) * f1, bB[1] + (tB[1] - bB[1]) * f1, bB[2] + (tB[2] - bB[2]) * f1];
        if (b > 0) emitStrut(f, s, l0, r0, 0.010 * sc, 0.010 * sc, shade(steelCol, 0.90), 4);
        if (b % 2 === 0) emitStrut(f, s, l0, r1, 0.008 * sc, 0.008 * sc, shade(steelCol, 0.86), 4);
        else emitStrut(f, s, r0, l1, 0.008 * sc, 0.008 * sc, shade(steelCol, 0.86), 4);
      }
      f.box(s, bA[0], 0.008, bA[2], 0.052 * sc, 0.023, 0.052 * sc, footCol);
      f.box(s, bB[0], 0.008, bB[2], 0.052 * sc, 0.023, 0.052 * sc, footCol);
    } else {
      // True track-normal Steel A-Frame / V-Bent with chamfered concrete footers & tie collar
      const spread = Math.min(0.24 * sc, 0.07 * sc + p[1] * 0.105);
      const legA: V3 = [Math.max(-hu * 0.90, Math.min(hu * 0.90, p[0] - hRx * spread)), 0.014, Math.max(-hv * 0.90, Math.min(hv * 0.90, p[2] - hRz * spread))];
      const legB: V3 = [Math.max(-hu * 0.90, Math.min(hu * 0.90, p[0] + hRx * spread)), 0.014, Math.max(-hv * 0.90, Math.min(hv * 0.90, p[2] + hRz * spread))];
      const topP: V3 = [p[0], p[1] - 0.036 * sc, p[2]];
      const legR = isDive ? 0.028 * sc : 0.022 * sc;
      emitStrut(f, f.b.m, legA, topP, legR, legR * 0.72, steelCol, 5);
      emitStrut(f, f.b.m, legB, topP, legR, legR * 0.72, steelCol, 5);
      f.box(s, legA[0], 0.008, legA[2], 0.068 * sc, 0.022, 0.068 * sc, footCol);
      f.box(s, legB[0], 0.008, legB[2], 0.068 * sc, 0.022, 0.068 * sc, footCol);
      if (p[1] > 0.68 * sc) {
        const midA: V3 = [(legA[0] + topP[0]) * 0.5, (legA[1] + topP[1]) * 0.5, (legA[2] + topP[2]) * 0.5];
        const midB: V3 = [(legB[0] + topP[0]) * 0.5, (legB[1] + topP[1]) * 0.5, (legB[2] + topP[2]) * 0.5];
        emitStrut(f, f.b.m, midA, midB, 0.013 * sc, 0.013 * sc, shade(steelCol, 0.92), 4);
      }
    }
  }

  // Red summit aviation beacon atop tallest peak (`e = 1.0`)
  const pk = pts[spec.peakIdx];
  f.cyl(f.b.m, pk[0], pk[1] + 0.02 * sc, pk[2], 0.01 * sc, 0.13 * sc, steelCol, 5);
  if (activeLit > 0) {
    f.box(f.b.e, pk[0], pk[1] + 0.14 * sc, pk[2], 0.038 * sc, 0.038 * sc, 0.038 * sc, rgb('#ff3838'), { e: 3.85 });
  }

  // ---- TRACK-INTEGRATED SCENERY ENVELOPES: TUNNEL & HEADCHOPPER PORTAL ARCH ----
  if (design.hasTunnel) {
    const ti = spec.tunnelIdx;
    const tp = pts[ti];
    const tR = trackFrames.rights[ti];
    const tT = trackFrames.tangents[ti];
    const tHLen = Math.hypot(tT[0], tT[2]);
    if (tp[1] < 0.72 * sc && tHLen > 0.2) {
      const fU = tT[0] / tHLen, fV = tT[2] / tHLen;
      const rU = -fV, rV = fU;
      const tunCol = wc(isWoodie ? rgb('#78543a') : rgb('#525864'));
      const archHalfW = 0.17 * sc;
      const archH = 0.25 * sc;
      // 4 arched tunnel ribs spanning smoothly along the track (wide clearance -> zero train clipping!)
      for (const along of [-0.24 * sc, -0.08 * sc, 0.08 * sc, 0.24 * sc]) {
        const cx = tp[0] + fU * along;
        const cz = tp[2] + fV * along;
        const baseY = Math.max(0.014, tp[1] - 0.12 * sc);
        const topY = tp[1] + archH;
        const pL0: V3 = [cx - rU * archHalfW, baseY, cz - rV * archHalfW];
        const pL1: V3 = [cx - rU * archHalfW, topY - 0.06 * sc, cz - rV * archHalfW];
        const pMid: V3 = [cx, topY, cz];
        const pR1: V3 = [cx + rU * archHalfW, topY - 0.06 * sc, cz + rV * archHalfW];
        const pR0: V3 = [cx + rU * archHalfW, baseY, cz + rV * archHalfW];
        emitStrut(f, s, pL0, pL1, 0.026 * sc, 0.024 * sc, tunCol, 4);
        emitStrut(f, s, pL1, pMid, 0.024 * sc, 0.022 * sc, tunCol, 4);
        emitStrut(f, s, pMid, pR1, 0.022 * sc, 0.024 * sc, tunCol, 4);
        emitStrut(f, s, pR1, pR0, 0.024 * sc, 0.026 * sc, tunCol, 4);
        if (activeLit > 0 && Math.abs(along) > 0.20 * sc) {
          // Warm portal entrance sconces on front & back ribs
          f.box(f.b.e, pMid[0], pMid[1] + 0.014 * sc, pMid[2], 0.044 * sc, 0.022 * sc, 0.044 * sc, isLaunch ? rgb('#36f0ff') : rgb('#ffe296'), { e: isLaunch ? 3.66 : 2.82 });
        }
      }
      // Roof shell planks connecting front & back tunnel ribs
      const rA = -0.25 * sc, rB = 0.25 * sc;
      for (const sgn of [-1, 1]) {
        const l0: V3 = [tp[0] + fU * rA + rU * sgn * archHalfW, tp[1] + archH - 0.06 * sc, tp[2] + fV * rA + rV * sgn * archHalfW];
        const l1: V3 = [tp[0] + fU * rB + rU * sgn * archHalfW, tp[1] + archH - 0.06 * sc, tp[2] + fV * rB + rV * sgn * archHalfW];
        const m0: V3 = [tp[0] + fU * rA, tp[1] + archH, tp[2] + fV * rA];
        const m1: V3 = [tp[0] + fU * rB, tp[1] + archH, tp[2] + fV * rB];
        emitStrut(f, s, l0, l1, 0.024 * sc, 0.024 * sc, shade(tunCol, 0.92), 4);
        emitStrut(f, s, m0, m1, 0.024 * sc, 0.024 * sc, shade(tunCol, 1.05), 4);
      }
    }
    void tR;
  }

  if (design.hasHeadchopper) {
    const hi = spec.headchopperIdx;
    const hp = pts[hi];
    const hT = trackFrames.tangents[hi];
    const hLen = Math.hypot(hT[0], hT[2]);
    if (hp[1] < 1.05 * sc && hLen > 0.2) {
      const fU = hT[0] / hLen, fV = hT[2] / hLen;
      const rU = -fV, rV = fU;
      const span = 0.20 * sc;
      const topY = hp[1] + 0.24 * sc;
      const pL: V3 = [Math.max(-hu * 0.88, Math.min(hu * 0.88, hp[0] - rU * span)), 0.014, Math.max(-hv * 0.88, Math.min(hv * 0.88, hp[2] - rV * span))];
      const pR: V3 = [Math.max(-hu * 0.88, Math.min(hu * 0.88, hp[0] + rU * span)), 0.014, Math.max(-hv * 0.88, Math.min(hv * 0.88, hp[2] + rV * span))];
      const tL: V3 = [pL[0], topY, pL[2]];
      const tR: V3 = [pR[0], topY, pR[2]];
      emitStrut(f, f.b.m, pL, tL, 0.028 * sc, 0.024 * sc, spineCol, 5);
      emitStrut(f, f.b.m, pR, tR, 0.028 * sc, 0.024 * sc, spineCol, 5);
      emitStrut(f, f.b.m, tL, tR, 0.026 * sc, 0.026 * sc, wc(rgb('#2c3646')), 4);
      if (activeLit > 0) {
        emitStrut(f, f.b.e, [tL[0], topY + 0.026 * sc, tL[2]], [tR[0], topY + 0.026 * sc, tR[2]], 0.014 * sc, 0.014 * sc, rgb('#ffe088'), 4, 3.56);
      }
    }
  }

  // ---- OPEN DRIVE-THROUGH TIMBER-TRUSSED STATION PAVILION (ZERO TRAIN CLIPPING!) ----
  // Track passes cleanly through the open center channel (`v = 1.15..1.33*sc`) between north & south boarding platforms!
  const stU0 = -1.28 * sc, stU1 = -0.34 * sc;
  const stV0 = 0.96 * sc, stV1 = 1.52 * sc;
  const stMidU = (stU0 + stU1) * 0.5;
  const stMidV = (stV0 + stV1) * 0.5;
  const roofY = 0.42 * sc; // Generous open tunnel headroom above train (`0.22 + 0.08 = 0.30*sc`)!

  // North & South Boarding Platforms flanking the open track channel (track runs unobstructed through middle!)
  f.rbox(s, stU0, stV0, stU1, 1.13 * sc, 0.008, 0.185 * sc, wc(rgb('#e5dbc6')));
  f.rbox(s, stU0, 1.35 * sc, stU1, stV1, 0.008, 0.185 * sc, wc(rgb('#e5dbc6')));
  // Subtle yellow boarding safety strips along platform edges
  f.rbox(s, stU0 + 0.02, 1.11 * sc, stU1 - 0.02, 1.13 * sc, 0.193 * sc, 0.006, wc(rgb('#f0c238')));
  f.rbox(s, stU0 + 0.02, 1.35 * sc, stU1 - 0.02, 1.37 * sc, 0.193 * sc, 0.006, wc(rgb('#f0c238')));
  // 8 Open Pavilion Support Columns (4 north, 4 south -> zero solid end walls!)
  for (let k = 0; k < 4; k++) {
    const cu = stU0 + 0.06 * sc + (k / 3) * (stU1 - stU0 - 0.12 * sc);
    f.box(s, cu, 0.193 * sc, stV0 + 0.04 * sc, 0.036 * sc, roofY - 0.193 * sc, 0.036 * sc, isWoodie ? cedar : steelCol);
    f.box(s, cu, 0.193 * sc, stV1 - 0.04 * sc, 0.036 * sc, roofY - 0.193 * sc, 0.036 * sc, isWoodie ? cedar : steelCol);
  }
  // Soaring Gabled Station Roof Canopy + Striped Front Awning + Warm Interior Station Hearth Glow (`e = 2.78`)
  f.rbox(s, stU0 - 0.03 * sc, stV0 - 0.03 * sc, stU1 + 0.03 * sc, stV1 + 0.03 * sc, roofY, 0.024 * sc, wc(rgb('#423a34')));
  f.gable(s, stMidU, roofY + 0.024 * sc, stMidV, stU1 - stU0 + 0.10 * sc, stV1 - stV0 + 0.10 * sc, 0.18 * sc, spineCol, true, 0.02);
  stripedAwning(f, 0, stU0 + 0.04, stU1 - 0.04, stV1, 0.34 * sc, 0.14 * sc, spineCol, rgb('#f4ede0'), 0.022);
  if (activeLit > 0) {
    // 3 Warm hanging station bay lanterns under roof + glowing south ticket window strip
    for (const lu of [stU0 + 0.18 * sc, stMidU, stU1 - 0.18 * sc]) {
      f.cyl(f.b.e, lu, roofY - 0.036 * sc, stMidV, 0.024 * sc, 0.032 * sc, rgb('#ffe296'), 6, 0.020 * sc, undefined, 2.82);
    }
    f.face(f.b.e, stMidU, stV1, 0, 1, -(stU1 - stU0) * 0.36, (stU1 - stU0) * 0.36, 0.07 * sc, 0.15 * sc, rgb('#ffe098'), 2.74, 0.008);
    f.face(f.b.e, stMidU, stV0, 0, -1, -(stU1 - stU0) * 0.34, (stU1 - stU0) * 0.34, 0.07 * sc, 0.15 * sc, rgb('#ffe098'), 2.74, 0.008);
  }
  // Cantilevered Glazed Operator Control Booth overlooking station exit
  const opU = stU1 + 0.10 * sc, opV = 1.46 * sc;
  f.box(s, opU, 0.008, opV, 0.16 * sc, 0.24 * sc, 0.16 * sc, wc(rgb('#dfd4be')));
  f.box(activeLit > 0 ? f.b.e : f.b.g, opU, 0.248 * sc, opV, 0.175 * sc, 0.088 * sc, 0.175 * sc, activeLit > 0 ? rgb('#ffe6a0') : rgb('#5e7c94'), { e: activeLit > 0 ? 2.78 : 0 });
  f.hip(s, opU, 0.336 * sc, opV, 0.21 * sc, 0.21 * sc, 0.065 * sc, spineCol);

  // Grand Art-Deco Illuminated Coaster Entry Marquee Portal on +v midway (`u = 0.56*sc, v = 1.72*sc`)
  const arU = 0.56 * sc, arV = 1.72 * sc;
  f.box(s, arU - 0.32 * sc, 0.008, arV, 0.062 * sc, 0.32 * sc, 0.062 * sc, spineCol);
  f.box(s, arU + 0.32 * sc, 0.008, arV, 0.062 * sc, 0.32 * sc, 0.062 * sc, spineCol);
  f.box(s, arU, 0.26 * sc, arV, 0.78 * sc, 0.10 * sc, 0.072 * sc, wc(rgb('#2b3545')));
  f.box(f.b.m, arU, 0.36 * sc, arV, 0.48 * sc, 0.036 * sc, 0.044 * sc, wc(rgb('#e6ba46')));
  if (activeLit > 0) {
    f.face(f.b.e, arU, arV + 0.038 * sc, 0, 1, -0.32 * sc, 0.32 * sc, 0.275 * sc, 0.342 * sc, rgb('#ff6848'), 0.98, 0.006);
    f.face(f.b.e, arU, arV - 0.038 * sc, 0, -1, -0.32 * sc, 0.32 * sc, 0.275 * sc, 0.342 * sc, rgb('#ff6848'), 0.98, 0.006);
  }

  detail(f, () => {
    fence(f, -hu * 0.94, -hv * 0.94, hu * 0.94, hv * 0.94, 0.044, wc(rgb('#4d5560')), hu * 0.65, 0.008);
    // Clearance-checked landscaping conifers around coaster perimeter/infield (clear of tracks AND support legs!)
    const candidateTrees: Array<[number, number]> = [
      [-1.12 * sc, -0.86 * sc],
      [1.22 * sc, -1.28 * sc],
      [-1.12 * sc, 0.30 * sc],
      [1.26 * sc, 1.06 * sc],
      [-0.78 * sc, -1.28 * sc],
    ];
    for (const [tu, tv] of candidateTrees) {
      let clear = true;
      for (let i = 0; i < pts.length; i += 2) {
        if (Math.hypot(pts[i][0] - tu, pts[i][2] - tv) < 0.42 * sc) {
          clear = false;
          break;
        }
      }
      if (clear) f.tree(tu, tv, 0.56 * sc, 0.4, true, 0.013);
    }
    // Shaded timber switchback queue pergola beside station
    const qU0 = stU1 + 0.24 * sc, qU1 = stU1 + 0.74 * sc;
    for (const qu of [qU0, qU1]) {
      for (const qv of [1.02 * sc, 1.44 * sc]) {
        f.box(s, qu, 0.008, qv, 0.022 * sc, 0.22 * sc, 0.022 * sc, cedar);
      }
    }
    for (let r = 0; r < 4; r++) {
      const qv = 1.04 * sc + r * 0.125 * sc;
      f.rbox(f.b.m, qU0 + 0.02, qv, qU1 - 0.02, qv + 0.014, 0.042, 0.014, steelCol);
      f.box(s, (qU0 + qU1) * 0.5, 0.22 * sc, qv, qU1 - qU0 + 0.04, 0.014 * sc, 0.026 * sc, cedar);
    }
    if (!boarded) {
      for (const [lu, lv] of [
        [-1.38 * sc, 1.72 * sc],
        [-0.20 * sc, 1.72 * sc],
        [1.28 * sc, 1.72 * sc],
        [1.68 * sc, 0.10 * sc],
      ]) {
        lampPost(f, lu, lv, 0.008, 0.15, activeLit > 0);
      }
    }
  });
}

// ============================================================================
// 6. EXTRA-BIG GIANT OBSERVATION FERRIS WHEEL (`ferris_wheel`, 3x3 London Eye / Flyer)
// ============================================================================

function buildFerrisWheel(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const sc = Math.min(hu, hv) / 1.5; // 1.0 on 3x3 default!

  const stone = wc(rgb('#dcd2c0'));
  const limestone = wc(rgb('#e9dfd0'));
  const granite = wc(rgb('#b8b0a4'));
  const cedar = wc(rgb('#a47a4c'));
  const whiteSteel = wc(rgb('#eef2f6'));
  const cobalt = wc(rgb('#265ca8'));
  const gold = wc(rgb('#e6ba46'));
  const hedge = wc(rgb('#3f7f3e'));

  // Stepped Travertine Viewing Promenade + Reclaimed Landscaped Rear & Side Planter Gardens!
  pad(f, -hu * 0.96, -hv * 0.96, hu * 0.96, hv * 0.96, stone, 0, 0.008);
  f.cyl(s, 0, 0.008, 0.02 * hv, 1.18 * sc, 0.008, limestone, 16);
  f.rbox(s, -hu * 0.78, -hv * 0.36, hu * 0.78, hv * 0.42, 0.016, 0.014, cedar);

  // 4 Curbed Perimeter Landscaped Planter Beds (reclaiming rear concrete desert + framing approach!)
  const planterBeds: Array<[number, number, number, number]> = [
    [-hu * 0.90, -hv * 0.90, -hu * 0.24, -hv * 0.56],
    [hu * 0.24, -hv * 0.90, hu * 0.90, -hv * 0.56],
    [-hu * 0.92, -hv * 0.42, -hu * 0.78, hv * 0.42],
    [hu * 0.78, -hv * 0.42, hu * 0.92, hv * 0.42],
  ];
  for (const [pu0, pv0, pu1, pv1] of planterBeds) {
    f.rbox(s, pu0, pv0, pu1, pv1, 0.008, 0.024, granite);
    f.rbox(s, pu0 + 0.028, pv0 + 0.028, pu1 - 0.028, pv1 - 0.028, 0.032, 0.022, hedge);
  }

  // Twin Octagonal Stepped Reflecting Basins (Tier-1 sapphire `e = 3.20`) with Bronze Fountain Bowls & Plumes (`e = 3.44`)!
  for (const su of [-1, 1]) {
    const fu = su * hu * 0.63;
    const fv = hv * 0.69;
    f.cyl(s, fu, 0.008, fv, 0.32 * sc, 0.018, limestone, 8);
    f.cyl(f.b.g, fu, 0.026, fv, 0.275 * sc, 0.005, rgb('#1d8ab0'), 8, 0.275 * sc, undefined, activeLit > 0 ? 3.20 : 0);
    // Tiered bronze fountain bowl + crisp bright plume
    f.cyl(f.b.m, fu, 0.031, fv, 0.072 * sc, 0.032 * sc, wc(rgb('#78644c')), 8, 0.095 * sc);
    f.cyl(
      activeLit > 0 ? f.b.e : f.b.g,
      fu,
      0.063 * sc,
      fv,
      0.026 * sc,
      0.11 * sc,
      rgb('#84f0ff'),
      8,
      0.008 * sc,
      undefined,
      activeLit > 0 ? 3.44 : 0
    );
  }

  // Monumental Wheel Geometry (double-sided kinetic LED rim & upright glass pods animate in `dynamic/themeParkRides.ts`!)
  const wheelSpec = getFerrisWheelSpec(sc);
  const { hubY, halfDepth } = wheelSpec;

  // 4 True Diagonal Steel A-Frame Pylon Legs + K-Bracing anchored on Chamfered Granite Piers with Uplight Shoes (`e = 2.40`)
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      const baseP: V3 = [su * 0.72 * sc, 0.030, sv * 0.36 * sc];
      const hubP: V3 = [0, hubY, sv * (halfDepth + 0.08 * sc)];
      // Chamfered 2-tier granite anchor pier
      f.box(s, baseP[0], 0.030, baseP[2], 0.22 * sc, 0.055 * sc, 0.22 * sc, granite);
      f.box(s, baseP[0], 0.085 * sc, baseP[2], 0.16 * sc, 0.085 * sc, 0.16 * sc, limestone);
      if (activeLit > 0) {
        // Warm grazing pier shoe uplight
        f.box(f.b.e, baseP[0], 0.172 * sc, baseP[2], 0.12 * sc, 0.018 * sc, 0.12 * sc, rgb('#ffe09a'), { e: 2.42 });
      }
      emitStrut(f, f.b.m, [baseP[0], 0.16 * sc, baseP[2]], hubP, 0.054 * sc, 0.036 * sc, whiteSteel, 6);
    }
    // Horizontal cross-beam & K-brace tying front & back A-frame legs
    const tieY = 0.58 * sc;
    const tieU = su * 0.44 * sc;
    emitStrut(f, f.b.m, [tieU, tieY, -0.28 * sc], [tieU, tieY, 0.28 * sc], 0.024 * sc, 0.024 * sc, cobalt, 4);
    emitStrut(f, f.b.m, [tieU, tieY, -0.26 * sc], [su * 0.24 * sc, 0.90 * sc, 0], 0.015 * sc, 0.015 * sc, whiteSteel, 4);
    emitStrut(f, f.b.m, [tieU, tieY, 0.26 * sc], [su * 0.24 * sc, 0.90 * sc, 0], 0.015 * sc, 0.015 * sc, whiteSteel, 4);
  }
  // Subtle structural skybeam grazing the wheel hub from rear granite piers
  emitSkyBeam(f, [-0.66 * sc, 0.18 * sc, -0.34 * sc], [0, hubY + 0.35 * sc, 0], 0.025 * sc, 0.11 * sc, rgb('#ffe0a2'), 0.26, activeLit);
  emitSkyBeam(f, [0.66 * sc, 0.18 * sc, -0.34 * sc], [0, hubY + 0.35 * sc, 0], 0.025 * sc, 0.11 * sc, rgb('#84ccff'), 0.26, activeLit);

  // Central Hub Axle & Double-Sided Concentric Starburst Medallion (`e = 2.68`, balanced non-blowout!)
  f.hcylV(f.b.m, -halfDepth - 0.13 * sc, halfDepth + 0.13 * sc, 0, hubY, 0.135 * sc, cobalt, 12);
  for (const sv of [-1, 1]) {
    const vStart = sv * (halfDepth + 0.135 * sc);
    const vMid = sv * (halfDepth + 0.158 * sc);
    const vTip = sv * (halfDepth + 0.178 * sc);
    emitStrut(f, f.b.m, [0, hubY, vStart], [0, hubY, vMid], 0.106 * sc, 0.102 * sc, gold, 12, 0, true);
    if (activeLit > 0) {
      emitStrut(f, f.b.e, [0, hubY, vMid + sv * 0.004 * sc], [0, hubY, vTip], 0.078 * sc, 0.074 * sc, rgb('#ffe69a'), 12, 2.68, true);
    }
  }

  // Two-Step Curved Boarding Deck + Twin Stone Staircases + Framed Glass Balustrades
  f.rbox(s, -0.58 * sc, -0.28 * sc, 0.58 * sc, 0.36 * sc, 0.030, 0.055 * sc, limestone);
  f.rbox(s, -0.50 * sc, -0.24 * sc, 0.50 * sc, 0.30 * sc, 0.030 + 0.055 * sc, 0.068 * sc, wc(rgb('#d8ccb6')));
  // Twin access stairs flanking south front of boarding deck
  for (const su of [-1, 1]) {
    f.box(s, su * 0.38 * sc, 0.030, 0.40 * sc, 0.20 * sc, 0.044 * sc, 0.10 * sc, limestone);
    f.box(s, su * 0.38 * sc, 0.030, 0.34 * sc, 0.20 * sc, 0.088 * sc, 0.08 * sc, limestone);
  }
  // Framed glass safety balustrades along boarding terrace edges
  f.box(f.b.g, 0, 0.153 * sc, 0.29 * sc, 0.44 * sc, 0.042 * sc, 0.010 * sc, rgb('#8ec8e4'));
  f.box(f.b.m, 0, 0.195 * sc, 0.29 * sc, 0.46 * sc, 0.009 * sc, 0.014 * sc, whiteSteel);
  f.box(f.b.g, 0, 0.153 * sc, -0.23 * sc, 0.94 * sc, 0.042 * sc, 0.010 * sc, rgb('#8ec8e4'));
  f.box(f.b.m, 0, 0.195 * sc, -0.23 * sc, 0.96 * sc, 0.009 * sc, 0.014 * sc, whiteSteel);

  // Singapore-Flyer Swept Cantilevered Boarding Wing Canopy with visible illuminated fascia & hanging entrance lanterns!
  f.box(f.b.m, -0.22 * sc, 0.030, 0.48 * sc, 0.022 * sc, 0.21 * sc, 0.022 * sc, whiteSteel);
  f.box(f.b.m, 0.22 * sc, 0.030, 0.48 * sc, 0.022 * sc, 0.21 * sc, 0.022 * sc, whiteSteel);
  f.rbox(s, -0.34 * sc, 0.36 * sc, 0.34 * sc, 0.56 * sc, 0.24 * sc, 0.022 * sc, whiteSteel);
  if (activeLit > 0) {
    // Visible front & side illuminated canopy fascia strips (replacing hidden upward-facing soffit quad!) + 2 hanging warm lanterns
    f.face(f.b.e, 0, 0.56 * sc, 0, 1, -0.30 * sc, 0.30 * sc, 0.244 * sc, 0.258 * sc, rgb('#ffe6a4'), 2.74, 0.005);
    f.face(f.b.e, 0.34 * sc, 0.46 * sc, 1, 0, -0.08 * sc, 0.08 * sc, 0.244 * sc, 0.258 * sc, rgb('#ffe6a4'), 2.74, 0.005);
    f.face(f.b.e, -0.34 * sc, 0.46 * sc, -1, 0, -0.08 * sc, 0.08 * sc, 0.244 * sc, 0.258 * sc, rgb('#ffe6a4'), 2.74, 0.005);
    for (const lu of [-0.14 * sc, 0.14 * sc]) {
      f.cyl(f.b.e, lu, 0.212 * sc, 0.51 * sc, 0.018 * sc, 0.026 * sc, rgb('#ffe498'), 6, 0.014 * sc, undefined, 2.78);
    }
  }

  // Wiener-Riesenrad Illuminated Octagonal Ticket Rotunda (360° glowing arched windows `e = 2.68` + cobalt dome!)
  const tkV = 0.80 * sc;
  f.cyl(s, 0, 0.008, tkV, 0.24 * sc, 0.024 * sc, granite, 8);
  f.cyl(s, 0, 0.032 * sc, tkV, 0.21 * sc, 0.165 * sc, wc(rgb('#f2e8d6')), 8);
  f.cyl(s, 0, 0.197 * sc, tkV, 0.245 * sc, 0.022 * sc, gold, 8);
  f.cyl(s, 0, 0.219 * sc, tkV, 0.23 * sc, 0.115 * sc, cobalt, 8, 0.065 * sc);
  f.cyl(
    activeLit > 0 ? f.b.e : f.b.g,
    0,
    0.334 * sc,
    tkV,
    0.055 * sc,
    0.048 * sc,
    activeLit > 0 ? rgb('#ffe89e') : rgb('#6e90a8'),
    8,
    0.055 * sc,
    undefined,
    activeLit > 0 ? 2.86 : 0
  );
  f.cyl(f.b.m, 0, 0.382 * sc, tkV, 0.065 * sc, 0.048 * sc, gold, 8, 0.006 * sc);
  // 6 arched ticket windows wrapping the rotunda cleanly (dark glass fallback when unlit!)
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    const wx = Math.cos(a) * 0.216 * sc;
    const wz = tkV + Math.sin(a) * 0.216 * sc;
    f.box(activeLit > 0 ? f.b.e : f.b.g, wx, 0.072 * sc, wz, 0.048 * sc, 0.095 * sc, 0.048 * sc, activeLit > 0 ? rgb('#ffe098') : rgb('#3e5566'), { e: activeLit > 0 ? 2.68 : 0 });
  }
  emitFestoon(f, [-hu * 0.82, 0.24 * sc, hv * 0.88], [hu * 0.82, 0.24 * sc, hv * 0.88], 0.045 * sc, 7, 0.02 * sc, [rgb('#ffe292'), rgb('#ffd084')], activeLit);

  detail(f, () => {
    // Ornamental rear & perimeter trees + warm bollard lights reclaiming rear slab
    for (const [tu, tv] of [
      [-hu * 0.64, -hv * 0.74],
      [hu * 0.64, -hv * 0.74],
      [-hu * 0.84, -hv * 0.20],
      [hu * 0.84, -hv * 0.20],
    ]) {
      f.tree(tu, tv, 0.46 * sc, 0.35, false, 0.054);
    }
    for (const [lu, lv] of [
      [-hu * 0.82, hv * 0.88],
      [hu * 0.82, hv * 0.88],
      [-hu * 0.82, -hv * 0.84],
      [hu * 0.82, -hv * 0.84],
    ]) {
      if (!boarded) lampPost(f, lu, lv, 0.008, 0.155, activeLit > 0);
    }
    // 8 warm garden bollard lamps lining walkways & rear promenade
    for (const [bu, bv] of [
      [-hu * 0.28, -hv * 0.50],
      [hu * 0.28, -hv * 0.50],
      [-hu * 0.72, 0.0],
      [hu * 0.72, 0.0],
      [-hu * 0.36, hv * 0.48],
      [hu * 0.36, hv * 0.48],
      [-hu * 0.24, hv * 0.90],
      [hu * 0.24, hv * 0.90],
    ]) {
      f.cyl(f.b.m, bu, 0.008, bv, 0.012 * sc, 0.068 * sc, wc(rgb('#38404c')), 6);
      if (activeLit > 0) {
        f.cyl(f.b.e, bu, 0.076 * sc, bv, 0.015 * sc, 0.022 * sc, rgb('#ffe094'), 6, 0.015 * sc, undefined, 2.74);
      }
    }
    bench(f, -0.58 * sc, hv * 0.42, true, 0.030);
    bench(f, 0.58 * sc, hv * 0.42, true, 0.030);
    bench(f, -0.46 * sc, -hv * 0.48, true, 0.016);
    bench(f, 0.46 * sc, -hv * 0.48, true, 0.016);
  });
}

// ============================================================================
// 7. EXTRA-BIG VOLCANIC RESORT WATER PARK (`water_park`, 4x4 Volcano Bay)
// ============================================================================

function buildWaterPark(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const sc = Math.min(hu, hv) / 2.0; // 1.0 on extra-big 4x4 default!
  const wpSpec = getWaterParkSpec(sc);

  const deck = wc(rgb('#e2d6be'));
  const coping = wc(rgb('#d4c8b0'));
  const basaltDark = wc(rgb('#5f5650'));
  const rock = wc(rgb('#6b6058'));
  const rockLight = wc(rgb('#84786e'));
  const cedar = wc(rgb('#8c6038'));
  const thatch = wc(rgb('#c89c56'));
  const steelCol = wc(rgb('#b8c2cc'));

  // Resort travertine deck base
  pad(f, -hu * 0.96, -hv * 0.96, hu * 0.96, hv * 0.96, deck, 0, 0.008);

  // ---- FRONT ZERO-ENTRY WAVE POOL (`e = 3.18` deep twilight sapphire + `e = 3.24` submerged cove rim!) ----
  const wpU0 = -1.68 * sc, wpU1 = 1.68 * sc;
  const wpV0 = 0.28 * sc, wpV1 = 1.48 * sc;
  f.rbox(s, wpU0 - 0.055, wpV0 - 0.055, wpU1 + 0.055, wpV1 + 0.055, 0.008, 0.012, coping);
  glowingPool(f, wpU0, wpV0, wpU1, wpV1, 0.022, rgb('#1c84ae'), activeLit, 3.18);
  if (activeLit > 0) {
    // Crisp submerged perimeter cove-light ribbons (y = 0.025, clear of water plane -> zero z-fighting!)
    f.flat(f.b.e, wpU0 + 0.02, wpV0 + 0.02, wpU1 - 0.02, wpV0 + 0.06, 0.025, rgb('#60e4fa'), 3.24);
    f.flat(f.b.e, wpU0 + 0.02, wpV0 + 0.06, wpU0 + 0.06, wpV1 - 0.02, 0.025, rgb('#60e4fa'), 3.24);
    f.flat(f.b.e, wpU1 - 0.06, wpV0 + 0.06, wpU1 - 0.02, wpV1 - 0.02, 0.025, rgb('#60e4fa'), 3.24);
  }
  // Sloped golden-sand zero-entry beach apron along +v edge of Wave Pool
  f.rbox(s, wpU0, wpV1, wpU1, 1.84 * sc, 0.008, 0.010, wc(rgb('#ecdba8')));

  // ---- CONTINUOUS LOOPING LAZY RIVER (`e = 3.16` deep lagoon sapphire + `e = 3.24` inner island cove!) ----
  const lrU0 = -1.72 * sc, lrU1 = 1.72 * sc;
  const lrV0 = -1.72 * sc, lrV1 = 0.14 * sc;
  f.rbox(s, lrU0 - 0.045, lrV0 - 0.045, lrU1 + 0.045, lrV1 + 0.045, 0.008, 0.012, coping);
  glowingPool(f, lrU0, lrV0, lrU1, lrV1, 0.021, rgb('#1c80a8'), activeLit, 3.16);
  // Central Organic Terraced Slide Island raised cleanly ABOVE Lazy River water (`y = 0.022..0.056`)
  const isU0 = -1.16 * sc, isU1 = 1.16 * sc;
  const isV0 = -1.24 * sc, isV1 = -0.26 * sc;
  f.rbox(s, isU0 - 0.04, isV0 - 0.04, isU1 + 0.04, isV1 + 0.04, 0.014, 0.020, coping);
  f.rbox(s, isU0, isV0, isU1, isV1, 0.034, 0.022, wc(rgb('#629c46')), { top: wc(rgb('#72ab52')) });
  if (activeLit > 0) {
    // Crisp aqua island shoreline cove glow strip along south lazy river channel
    f.flat(f.b.e, isU0 + 0.06, isV1 + 0.045, isU1 - 0.06, isV1 + 0.085, 0.024, rgb('#5cdff8'), 3.24);
  }
  // 3 Arched Cedar Footbridges crossing the Lazy River onto Slide Island
  f.barrelU(s, -0.22 * sc, 0.22 * sc, isV1 - 0.04, lrV1 + 0.04, 0.044, 0.088 * sc, cedar, 8);
  f.barrelV(s, lrU0 - 0.04, isU0 + 0.04, -0.92 * sc, -0.58 * sc, 0.044, 0.078 * sc, cedar, 8);
  f.barrelV(s, isU1 - 0.04, lrU1 + 0.04, -0.92 * sc, -0.58 * sc, 0.044, 0.078 * sc, cedar, 8);

  // ---- 5-TIER BASALT KRAKATAU VOLCANO, GLOWING LAVA GROTTO & 3-STEP CASCADING WATERFALL ----
  const { twU, twV, bucketPivot } = wpSpec;
  f.cyl(s, twU, 0.056, twV, 0.66 * sc, 0.14 * sc, basaltDark, 9, 0.56 * sc);
  f.cyl(s, twU, 0.196 * sc, twV, 0.54 * sc, 0.18 * sc, rock, 9, 0.42 * sc);
  f.cyl(s, twU - 0.18 * sc, 0.056, twV + 0.12 * sc, 0.36 * sc, 0.34 * sc, rockLight, 7, 0.18 * sc);
  f.cyl(s, twU + 0.24 * sc, 0.056, twV - 0.14 * sc, 0.34 * sc, 0.40 * sc, basaltDark, 7, 0.15 * sc);
  f.cyl(s, twU + 0.16 * sc, 0.056, twV + 0.20 * sc, 0.26 * sc, 0.24 * sc, rock, 7, 0.13 * sc);
  // Warm Volcanic Lava Grotto Cavern recessed on lower front basalt shoulder (`e = 2.46`)
  archFace(
    f,
    activeLit > 0 ? f.b.e : s,
    twU - 0.24 * sc,
    twV + 0.44 * sc,
    0,
    1,
    0,
    0.12 * sc,
    0.06,
    0.24 * sc,
    activeLit > 0 ? rgb('#ff7432') : rgb('#2c2422'),
    activeLit > 0 ? 2.46 : 0,
    0.012,
    8
  );
  if (activeLit > 0) {
    // Subtle warm lava-grotto night uplights on basalt mid-terrace shoulders (powered-only, clear of waterfall & grotto)
    const midTerraceY = 0.056 + 0.14 * sc;
    f.box(f.b.e, twU - 0.38 * sc, midTerraceY, twV + 0.40 * sc, 0.075 * sc, 0.024 * sc, 0.048 * sc, rgb('#ff8438'), { e: 2.48 });
    f.box(f.b.e, twU + 0.34 * sc, midTerraceY, twV + 0.43 * sc, 0.075 * sc, 0.024 * sc, 0.048 * sc, rgb('#ff8438'), { e: 2.48 });
  }
  // 3-Step Cascading Turquoise Waterfall spilling down volcanic ledges into Lazy River (`e = 3.44`)
  const wfBat = activeLit > 0 ? f.b.e : f.b.g;
  const wfE = activeLit > 0 ? 3.44 : 0;
  f.quad(wfBat, [twU - 0.11 * sc, 0.36 * sc, twV + 0.34 * sc], [twU + 0.11 * sc, 0.36 * sc, twV + 0.34 * sc], [twU + 0.14 * sc, 0.20 * sc, twV + 0.44 * sc], [twU - 0.14 * sc, 0.20 * sc, twV + 0.44 * sc], rgb('#7cf0ff'), wfE);
  f.quad(wfBat, [twU - 0.14 * sc, 0.20 * sc, twV + 0.44 * sc], [twU + 0.14 * sc, 0.20 * sc, twV + 0.44 * sc], [twU + 0.17 * sc, 0.08 * sc, isV1 + 0.01], [twU - 0.17 * sc, 0.08 * sc, isV1 + 0.01], rgb('#8ef4ff'), wfE);
  f.quad(wfBat, [twU - 0.17 * sc, 0.08 * sc, isV1 + 0.01], [twU + 0.17 * sc, 0.08 * sc, isV1 + 0.01], [twU + 0.20 * sc, 0.025, isV1 + 0.09 * sc], [twU - 0.20 * sc, 0.025, isV1 + 0.09 * sc], rgb('#aaf8ff'), wfE);

  // ---- OPEN-FRAME 3-DECK POLYNESIAN SLIDE TOWER WITH 100% VISIBLE EXTERIOR LANTERNS ----
  const pOff = 0.24 * sc;
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      f.box(s, twU + su * pOff, 0.26 * sc, twV + sv * pOff, 0.048 * sc, 0.90 * sc, 0.048 * sc, cedar);
    }
  }
  const deckYs = [0.46 * sc, 0.78 * sc, 1.10 * sc];
  for (const dy of deckYs) {
    f.rbox(s, twU - pOff - 0.065 * sc, twV - pOff - 0.065 * sc, twU + pOff + 0.065 * sc, twV + pOff + 0.065 * sc, dy, 0.032 * sc, wc(rgb('#b58454')));
    // 4 visible exterior warm bamboo deck lanterns mounted cleanly OUTSIDE each deck corner!
    if (activeLit > 0) {
      for (const su of [-1, 1]) {
        for (const sv of [-1, 1]) {
          f.cyl(
            f.b.e,
            twU + su * (pOff + 0.078 * sc),
            dy + 0.012 * sc,
            twV + sv * (pOff + 0.078 * sc),
            0.018 * sc,
            0.038 * sc,
            rgb('#ffe08e'),
            6,
            0.015 * sc,
            undefined,
            2.78
          );
        }
      }
    }
  }
  // Exposed timber X-bracing between decks (front & back faces)
  for (const sv of [-1, 1]) {
    emitStrut(f, s, [twU - pOff, 0.48 * sc, twV + sv * pOff], [twU + pOff, 0.78 * sc, twV + sv * pOff], 0.016 * sc, 0.016 * sc, cedar, 4);
    emitStrut(f, s, [twU + pOff, 0.48 * sc, twV + sv * pOff], [twU - pOff, 0.78 * sc, twV + sv * pOff], 0.016 * sc, 0.016 * sc, cedar, 4);
    emitStrut(f, s, [twU - pOff, 0.80 * sc, twV + sv * pOff], [twU + pOff, 1.10 * sc, twV + sv * pOff], 0.016 * sc, 0.016 * sc, cedar, 4);
    emitStrut(f, s, [twU + pOff, 0.80 * sc, twV + sv * pOff], [twU - pOff, 1.10 * sc, twV + sv * pOff], 0.016 * sc, 0.016 * sc, cedar, 4);
  }
  // Timber cradle bracket holding the dynamically-animated Tipping Splash Bucket (bucket animates in `themeParkRides.ts`!)
  emitStrut(f, s, [twU - pOff, 0.84 * sc, twV + pOff], [bucketPivot[0] - 0.06 * sc, bucketPivot[1], bucketPivot[2]], 0.014 * sc, 0.012 * sc, cedar, 4);
  emitStrut(f, s, [twU, 0.84 * sc, twV + pOff], [bucketPivot[0] + 0.06 * sc, bucketPivot[1], bucketPivot[2]], 0.014 * sc, 0.012 * sc, cedar, 4);

  // Overhanging Multi-Tier Polynesian Pagoda Roof + 8 Hanging Outer Eave Lanterns + Summit Tiki Brazier!
  f.hip(s, twU, 1.16 * sc, twV, 0.86 * sc, 0.86 * sc, 0.24 * sc, thatch);
  f.hip(s, twU, 1.34 * sc, twV, 0.48 * sc, 0.48 * sc, 0.16 * sc, wc(rgb('#d15734')));
  f.cyl(f.b.m, twU, 1.50 * sc, twV, 0.042 * sc, 0.042 * sc, wc(rgb('#4d3c30')), 8, 0.056 * sc);
  if (activeLit > 0) {
    // 8 visible hanging lanterns dangling cleanly OUTSIDE lower pagoda eaves!
    for (const [lu, lv] of [
      [-0.44, -0.44], [0.44, -0.44], [-0.44, 0.44], [0.44, 0.44],
      [0, -0.46], [0, 0.46], [-0.46, 0], [0.46, 0],
    ]) {
      f.cyl(f.b.e, twU + lu * sc, 1.115 * sc, twV + lv * sc, 0.022 * sc, 0.042 * sc, rgb('#ffe088'), 6, 0.018 * sc, undefined, 2.82);
    }
    // Flickering golden-orange summit volcanic tiki brazier flame (`e = 1.04`)
    f.cyl(f.b.e, twU, 1.542 * sc, twV, 0.036 * sc, 0.088 * sc, rgb('#ff8626'), 7, 0.008 * sc, undefined, 1.04);
  }

  // ---- 4 CONTINUOUS SWEPT WATERSLIDES (EXACT SHARED `getWaterParkSpec(sc)` PATHS!) ----
  const tubeProf: Array<[number, number]> = [
    [-0.048 * sc, -0.025 * sc],
    [0.048 * sc, -0.025 * sc],
    [0.056 * sc, 0.032 * sc],
    [0, 0.062 * sc],
    [-0.056 * sc, 0.032 * sc],
  ];
  const flumeProf: Array<[number, number]> = [
    [-0.065 * sc, 0.035 * sc],
    [-0.045 * sc, -0.025 * sc],
    [0.045 * sc, -0.025 * sc],
    [0.065 * sc, 0.035 * sc],
  ];
  const s1Pts = wpSpec.slides[0].pts;
  const s2Pts = wpSpec.slides[1].pts;
  const s3Pts = wpSpec.slides[2].pts;
  const s4Pts = wpSpec.slides[3].pts;

  // Slide 1: Crimson 400° Helical Spiral Tube + 7 EXTERIOR Glowing LED Collar Hoops (`e = 3.52`!)
  for (let i = 5; i < s1Pts.length - 1; i += 5) {
    const p = s1Pts[i];
    emitStrut(f, f.b.m, [p[0], 0.02, p[2]], [p[0], p[1] - 0.022 * sc, p[2]], 0.019 * sc, 0.016 * sc, steelCol, 4);
  }
  emitSweptProfile(f, s, s1Pts, tubeProf, null, wc(rgb('#e03e36')), wc(rgb('#f0584e')), false);
  if (activeLit > 0) {
    // Glowing exterior collar rings wrapping cleanly OUTSIDE the crimson tube!
    for (let i = 2; i < s1Pts.length - 2; i += 4) {
      const a = s1Pts[i];
      const b = s1Pts[Math.min(s1Pts.length - 1, i + 1)];
      const segMid: V3 = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5 + 0.014 * sc, (a[2] + b[2]) * 0.5];
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const dl = Math.hypot(d[0], d[1], d[2]) || 1;
      const hx = (d[0] / dl) * 0.022 * sc, hy = (d[1] / dl) * 0.022 * sc, hz = (d[2] / dl) * 0.022 * sc;
      emitStrut(f, f.b.e, [segMid[0] - hx, segMid[1] - hy, segMid[2] - hz], [segMid[0] + hx, segMid[1] + hy, segMid[2] + hz], 0.068 * sc, 0.068 * sc, rgb('#ff745c'), 8, 3.52);
    }
  }

  // Slide 2: Sunshine-Yellow Camelback Speed Flume + Sparkling Water Trough + exterior guide accents
  for (let i = 4; i < s2Pts.length - 1; i += 4) {
    const p = s2Pts[i];
    emitStrut(f, f.b.m, [p[0], 0.02, p[2]], [p[0], p[1] - 0.022 * sc, p[2]], 0.019 * sc, 0.016 * sc, steelCol, 4);
    if (activeLit > 0) {
      f.cyl(f.b.e, p[0], p[1] - 0.036 * sc, p[2], 0.028 * sc, 0.018 * sc, rgb('#ffe264'), 6, 0.028 * sc, undefined, 3.48);
    }
  }
  emitSweptProfile(f, s, s2Pts, flumeProf, null, wc(rgb('#f5b82e')), wc(rgb('#52e0f5')), false, 0, false);

  // Slide 3: Emerald Raft Tornado Funnel Slide + Tangent-Aligned Wide Funnel Cone + Exterior LED Rings!
  for (let i = 5; i < s3Pts.length - 1; i += 5) {
    const p = s3Pts[i];
    emitStrut(f, f.b.m, [p[0], 0.02, p[2]], [p[0], p[1] - 0.022 * sc, p[2]], 0.019 * sc, 0.016 * sc, steelCol, 4);
  }
  emitSweptProfile(f, s, s3Pts, tubeProf, null, wc(rgb('#26a874')), wc(rgb('#3cc48e')), false);
  const fC = wpSpec.funnelCenter;
  const fT = wpSpec.funnelTangent;
  const fStart: V3 = [fC[0] - fT[0] * 0.16 * sc, fC[1] - fT[1] * 0.16 * sc, fC[2] - fT[2] * 0.16 * sc];
  const fEnd: V3 = [fC[0] + fT[0] * 0.22 * sc, fC[1] + fT[1] * 0.22 * sc, fC[2] + fT[2] * 0.22 * sc];
  emitStrut(f, s, fStart, fEnd, 0.075 * sc, 0.25 * sc, wc(rgb('#1e997a')), 10);
  if (activeLit > 0) {
    const rimStart: V3 = [fEnd[0] - fT[0] * 0.03 * sc, fEnd[1] - fT[1] * 0.03 * sc, fEnd[2] - fT[2] * 0.03 * sc];
    emitStrut(f, f.b.e, rimStart, fEnd, 0.258 * sc, 0.264 * sc, rgb('#48f8b8'), 10, 3.52);
  }

  // Slide 4: Cobalt Kids' Curved Splash Slide (grounded steel support columns + aqua night accents!)
  for (let i = 3; i < s4Pts.length - 1; i += 3) {
    const p = s4Pts[i];
    emitStrut(f, f.b.m, [p[0], 0.02, p[2]], [p[0], p[1] - 0.022 * sc, p[2]], 0.017 * sc, 0.014 * sc, steelCol, 4);
    if (activeLit > 0) {
      f.cyl(f.b.e, p[0], p[1] - 0.034 * sc, p[2], 0.025 * sc, 0.016 * sc, rgb('#66dcff'), 6, 0.025 * sc, undefined, 3.48);
    }
  }
  emitSweptProfile(f, s, s4Pts, flumeProf, null, wc(rgb('#2f7cd4')), wc(rgb('#64d4f8')), false, 0, false);
  // Glowing splashdown foam rings at slide exits
  for (const pts of [s1Pts, s2Pts, s3Pts, s4Pts]) {
    const end = pts[pts.length - 1];
    f.cyl(f.b.g, end[0], 0.025, end[2], 0.11 * sc, 0.004, rgb('#aef6ff'), 10, 0.11 * sc, undefined, activeLit > 0 ? 3.46 : 0);
  }

  // ---- TROPICAL RESORT PLACEMAKING: CABANAS, TIKI BAR, LIFEGUARD CHAIR, PALMS & 8 TIKI TORCHES ----
  for (const [cu, cv] of [
    [-1.42 * sc, 1.66 * sc],
    [1.42 * sc, 1.66 * sc],
    [-1.44 * sc, -1.52 * sc],
    [1.44 * sc, -1.52 * sc],
  ]) {
    beachCabana(f, cu, cv, 0.018, 0.30 * sc, 0.24 * sc, thatch, cedar, activeLit);
  }
  // Thatched Surf-Shack Tiki Bar on West Pool Deck (`u = -1.78*sc, v = 0.92*sc`)
  const tbU = -1.78 * sc, tbV = 0.92 * sc;
  f.box(s, tbU, 0.008, tbV, 0.18 * sc, 0.095 * sc, 0.42 * sc, cedar);
  f.box(s, tbU, 0.103 * sc, tbV, 0.22 * sc, 0.016 * sc, 0.45 * sc, wc(rgb('#d8ba86')));
  for (const dv of [-0.17 * sc, 0.17 * sc]) {
    f.box(s, tbU - 0.06 * sc, 0.119 * sc, tbV + dv, 0.018 * sc, 0.11 * sc, 0.018 * sc, cedar);
    f.box(s, tbU + 0.06 * sc, 0.119 * sc, tbV + dv, 0.018 * sc, 0.11 * sc, 0.018 * sc, cedar);
  }
  f.hip(s, tbU, 0.228 * sc, tbV, 0.28 * sc, 0.52 * sc, 0.08 * sc, thatch);
  if (activeLit > 0) {
    f.face(f.b.e, tbU + 0.10 * sc, tbV, 1, 0, -0.17 * sc, 0.17 * sc, 0.12 * sc, 0.21 * sc, rgb('#ffe08c'), 2.74, 0.005);
  }
  // Stilted Wooden Lifeguard Chair on East Wave Pool Deck (`u = 1.78*sc, v = 0.94*sc`)
  const lgU = 1.78 * sc, lgV = 0.94 * sc;
  for (const du of [-0.04 * sc, 0.04 * sc]) {
    for (const dv of [-0.04 * sc, 0.04 * sc]) {
      f.box(s, lgU + du, 0.008, lgV + dv, 0.012 * sc, 0.13 * sc, 0.012 * sc, rgb('#f4f1e8'));
    }
  }
  f.box(s, lgU, 0.138 * sc, lgV, 0.10 * sc, 0.016 * sc, 0.10 * sc, wc(rgb('#e03e36')));
  f.box(s, lgU + 0.04 * sc, 0.154 * sc, lgV, 0.016 * sc, 0.065 * sc, 0.095 * sc, wc(rgb('#e03e36')));

  for (const [pu, pv, lu, lv] of [
    [-1.78 * sc, 0.36 * sc, 0.05, 0.04],
    [1.78 * sc, 0.36 * sc, -0.05, 0.04],
    [-1.78 * sc, -0.92 * sc, 0.05, -0.04],
    [1.78 * sc, -0.92 * sc, -0.05, -0.04],
    [-0.96 * sc, -1.06 * sc, 0.04, 0.04],
    [0.96 * sc, -1.06 * sc, -0.04, 0.04],
    [-1.08 * sc, -0.34 * sc, -0.04, 0.05],
    [1.08 * sc, -0.34 * sc, 0.04, 0.05],
  ]) {
    palmTree(f, pu, pv, 0.02, 0.36 * sc, lu * sc, lv * sc, wc);
  }
  // 8 Carved Warm Tiki Torches circling the pools & island (`e = 1.04` flickering flame band!)
  for (const [tu, tv] of [
    [-0.86 * sc, 1.64 * sc],
    [0.86 * sc, 1.64 * sc],
    [-0.28 * sc, 0.20 * sc],
    [0.28 * sc, 0.20 * sc],
    [-1.76 * sc, 0.14 * sc],
    [1.76 * sc, 0.14 * sc],
    [-0.76 * sc, -1.78 * sc],
    [0.76 * sc, -1.78 * sc],
  ]) {
    f.cyl(s, tu, 0.016, tv, 0.014 * sc, 0.13 * sc, cedar, 5);
    if (activeLit > 0) {
      f.cyl(f.b.e, tu, 0.144 * sc, tv, 0.026 * sc, 0.048 * sc, rgb('#ff8424'), 6, 0.005, undefined, 1.04);
    }
  }

  detail(f, () => {
    // 6 Resort beach lounger + colorful striped umbrella clusters along zero-entry beach!
    // (Floating inner tubes & slide riders are dynamically animated in `dynamic/themeParkRides.ts`!)
    const uCols = [rgb('#e4573d'), rgb('#2a84c6'), rgb('#f2c138'), rgb('#2ba89d'), rgb('#e8688c'), rgb('#46b868')];
    for (let i = 0; i < 6; i++) {
      const ux = (-1.04 + i * 0.415) * sc;
      f.box(s, ux - 0.045 * sc, 0.018, 1.67 * sc, 0.052 * sc, 0.014 * sc, 0.12 * sc, rgb('#f4ede0'));
      f.box(s, ux + 0.045 * sc, 0.018, 1.67 * sc, 0.052 * sc, 0.014 * sc, 0.12 * sc, rgb('#f4ede0'));
      f.cyl(s, ux, 0.018, 1.68 * sc, 0.007, 0.10 * sc, rgb('#f4f1e8'), 5);
      emitStripedCone(f, s, ux, 0.112 * sc, 1.68 * sc, 0.088 * sc, 0.008 * sc, 0.028 * sc, 8, wc(uCols[i]), rgb('#f7f2e8'));
    }
  });
}

// ============================================================================
// 8. EXTRA-BIG GRAND MIDWAY & DOUBLE-DECKER CAROUSEL (`theme_plaza`, 3x3 Tivoli)
// ============================================================================

function buildThemePlaza(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const sc = Math.min(hu, hv) / 1.5; // 1.0 on 3x3 default!

  const cream = wc(rgb('#f4ece0'));
  const limestone = wc(rgb('#e5dbc8'));
  const crimson = wc(rgb('#cf3636'));
  const gold = wc(rgb('#e6ba46'));
  const teal = wc(rgb('#2a8c99'));
  const hedge = wc(rgb('#3f8240'));

  // Patterned cream cobble promenade + 12-Spoke Tivoli Radial Sunburst Inlay + Perimeter Limestone Flowerbeds!
  pad(f, -hu * 0.96, -hv * 0.96, hu * 0.96, hv * 0.96, wc(rgb('#ded3be')), 0, 0.008);
  f.cyl(s, 0, 0.008, 0, 1.06 * sc, 0.005, wc(rgb('#c48464')), 12);
  f.cyl(s, 0, 0.013, 0, 0.92 * sc, 0.004, wc(rgb('#ebe2d2')), 12);
  // 4 Curbed Tivoli Perimeter Flowerbeds reclaiming bare plaza edges
  for (const [fu0, fv0, fu1, fv1] of [
    [-hu * 0.36, -hv * 0.94, hu * 0.36, -hv * 0.80],
    [-hu * 0.94, -hv * 0.32, -hu * 0.80, hv * 0.32],
    [hu * 0.80, -hv * 0.32, hu * 0.94, hv * 0.32],
  ]) {
    f.rbox(s, fu0, fv0, fu1, fv1, 0.008, 0.026, limestone);
    f.rbox(s, fu0 + 0.025, fv0 + 0.025, fu1 - 0.025, fv1 - 0.025, 0.034, 0.024, hedge);
  }

  // ---- DOUBLE-DECKER VENETIAN CAROUSEL FIXED BASE + DYNAMIC ROTOR IN `themeParkRides.ts` ----
  const cSpec = getCarouselSpec(sc);
  const { cR, deck1Y, tentY, cupY } = cSpec;
  // Crimson-and-gold stepped carousel plinth + fixed central structural column
  f.cyl(s, 0, 0.017, 0, cR * 1.06, 0.033 * sc, crimson, 16);
  f.cyl(s, 0, 0.050 * sc, 0, cR, 0.022 * sc, gold, 16);
  f.cyl(f.b.m, 0, deck1Y, 0, 0.088 * sc, tentY + 0.16 * sc - deck1Y, gold, 10);
  // Crown cupola glass beacon & Civ Pennant atop apex
  f.cyl(
    activeLit > 0 ? f.b.e : f.b.g,
    0,
    cupY,
    0,
    0.098 * sc,
    0.088 * sc,
    activeLit > 0 ? rgb('#ffe498') : rgb('#6e90a8'),
    8,
    0.098 * sc,
    undefined,
    activeLit > 0 ? 2.88 : 0
  );
  f.cyl(f.b.m, 0, cupY + 0.088 * sc, 0, 0.115 * sc, 0.095 * sc, gold, 8, 0.008);
  flagPole(f, 0, 0, cupY + 0.165 * sc, 0.18 * sc, lot.civCol);

  // ---- 3 DISTINCT 360°-LIT CARNIVAL CORNER BOOTHS + UPGRADED HIGH-STRIKER BELL TOWER ----
  const booth = (bu: number, bv: number, colA: RGB, colB: RGB, neonCol: RGB, inDirU: -1 | 1, inDirV: -1 | 1) => {
    f.box(s, bu, 0.008, bv, 0.34 * sc, 0.024 * sc, 0.26 * sc, limestone);
    f.box(s, bu, 0.032 * sc, bv, 0.32 * sc, 0.14 * sc, 0.24 * sc, cream);
    emitStripedCone(f, s, bu, 0.172 * sc, bv, 0.24 * sc, 0.02 * sc, 0.125 * sc, 8, colA, colB);
    f.cyl(f.b.m, bu, 0.297 * sc, bv, 0.016 * sc, 0.042 * sc, gold, 6, 0.004 * sc);
    // 360° 3-sided counter windows with crisp framed daytime/unlit fallback + serving shelf!
    const winBat = activeLit > 0 ? f.b.e : f.b.g;
    const winCol = activeLit > 0 ? rgb('#ffe29c') : rgb('#3a4f5e');
    const winE = activeLit > 0 ? 2.84 : 0;
    f.face(winBat, bu, bv + 0.12 * sc, 0, 1, -0.11 * sc, 0.11 * sc, 0.072 * sc, 0.148 * sc, winCol, winE, 0.006);
    f.face(winBat, bu, bv - 0.12 * sc, 0, -1, -0.11 * sc, 0.11 * sc, 0.072 * sc, 0.148 * sc, winCol, winE, 0.006);
    f.face(winBat, bu + inDirU * 0.16 * sc, bv, inDirU, 0, -0.075 * sc, 0.075 * sc, 0.072 * sc, 0.148 * sc, winCol, winE, 0.006);
    detail(f, () => {
      // Projecting wood serving shelves along front & back counters
      f.box(s, bu, 0.064 * sc, bv + 0.134 * sc, 0.24 * sc, 0.012 * sc, 0.024 * sc, wc(rgb('#9b6d42')));
      f.box(s, bu, 0.064 * sc, bv - 0.134 * sc, 0.24 * sc, 0.012 * sc, 0.024 * sc, wc(rgb('#9b6d42')));
    });
    // Painted/neon fascia crest facing plaza & street (stays visible by day too!)
    const signBat = activeLit > 0 ? f.b.e : s;
    const signE = activeLit > 0 ? 0.98 : 0;
    f.face(signBat, bu, bv + inDirV * 0.125 * sc, 0, inDirV, -0.11 * sc, 0.11 * sc, 0.168 * sc, 0.198 * sc, neonCol, signE, 0.006);
    f.face(signBat, bu, bv - inDirV * 0.125 * sc, 0, (-inDirV) as -1 | 1, -0.11 * sc, 0.11 * sc, 0.168 * sc, 0.198 * sc, neonCol, signE, 0.006);
  };
  // NW Popcorn & Cotton Candy Pavilion + Tethered Balloon Cluster!
  const nwU = -hu * 0.68, nwV = -hv * 0.68;
  booth(nwU, nwV, rgb('#e8568a'), cream, rgb('#ff78b8'), 1, 1);
  detail(f, () => {
    const bCols = [rgb('#ff5278'), rgb('#ffd448'), rgb('#46d0ff'), rgb('#68e48c')];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const bx = nwU + 0.21 * sc + Math.cos(a) * 0.045 * sc;
      const bz = nwV + 0.08 * sc + Math.sin(a) * 0.045 * sc;
      const by = 0.24 * sc + (i % 2) * 0.036 * sc;
      emitStrut(f, f.b.m, [nwU + 0.20 * sc, 0.12 * sc, nwV + 0.08 * sc], [bx, by, bz], 0.003, 0.003, rgb('#dcd6c8'), 4);
      f.cyl(s, bx, by, bz, 0.030 * sc, 0.038 * sc, wc(bCols[i]), 7, 0.020 * sc);
    }
  });
  // NE Ring-Toss Prize Pavilion
  booth(hu * 0.68, -hv * 0.68, teal, gold, rgb('#ffe068'), -1, 1);
  // SE Waffle & Gelato Patisserie + Bistro Parasol Table
  const seU = hu * 0.68, seV = hv * 0.68;
  booth(seU, seV, rgb('#e07a34'), cream, rgb('#ffc84a'), -1, -1);
  detail(f, () => {
    const tu = seU - 0.26 * sc, tv = seV + 0.04 * sc;
    f.cyl(s, tu, 0.008, tv, 0.045 * sc, 0.046 * sc, cream, 8);
    f.cyl(s, tu, 0.054 * sc, tv, 0.007 * sc, 0.095 * sc, gold, 5);
    emitStripedCone(f, s, tu, 0.145 * sc, tv, 0.095 * sc, 0.01 * sc, 0.03 * sc, 8, crimson, cream);
  });

  // SW High-Striker Bell Tower with Glowing Vertical Strength Gauge (`e = 2.88`) & Golden Bell (`e = 2.92`)!
  const hsU = -hu * 0.68, hsV = hv * 0.68;
  f.box(s, hsU, 0.008, hsV, 0.18 * sc, 0.044 * sc, 0.18 * sc, crimson);
  f.box(s, hsU, 0.052 * sc, hsV, 0.068 * sc, 0.37 * sc, 0.052 * sc, cream);
  if (activeLit > 0) {
    // Illuminated vertical strength-meter bar visible from front & back!
    f.face(f.b.e, hsU, hsV + 0.026 * sc, 0, 1, -0.020 * sc, 0.020 * sc, 0.08 * sc, 0.39 * sc, rgb('#ffc848'), 2.88, 0.005);
    f.face(f.b.e, hsU, hsV - 0.026 * sc, 0, -1, -0.020 * sc, 0.020 * sc, 0.08 * sc, 0.39 * sc, rgb('#ffc848'), 2.88, 0.005);
  }
  f.cyl(
    activeLit > 0 ? f.b.e : f.b.m,
    hsU,
    0.422 * sc,
    hsV,
    0.058 * sc,
    0.052 * sc,
    activeLit > 0 ? rgb('#ffe66c') : gold,
    8,
    0.036 * sc,
    undefined,
    activeLit > 0 ? 2.92 : 0
  );

  // ---- 8 ORNAMENTAL TIVOLI LAMP COLUMNS + WARM CHAMPAGNE-GOLD & ROSE-AMBER FESTOONS ----
  const poleR = 1.06 * sc;
  const poleH = 0.35 * sc;
  const festCols = [rgb('#ffe292'), rgb('#ff9e78'), rgb('#fff0c8')];
  const polePts: V3[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const pu = Math.cos(a) * poleR, pv = Math.sin(a) * poleR;
    // Decorative planter plinth + wrought column + warm opal globe lantern!
    f.cyl(s, pu, 0.008, pv, 0.044 * sc, 0.034 * sc, limestone, 6);
    f.cyl(f.b.m, pu, 0.042 * sc, pv, 0.016 * sc, poleH - 0.034 * sc, wc(rgb('#2f3942')), 6);
    f.cyl(
      activeLit > 0 ? f.b.e : f.b.g,
      pu,
      poleH * 0.72,
      pv,
      0.028 * sc,
      0.038 * sc,
      activeLit > 0 ? rgb('#ffe49a') : rgb('#d8d2c6'),
      6,
      0.024 * sc,
      undefined,
      activeLit > 0 ? 2.76 : 0
    );
    f.cyl(f.b.m, pu, 0.008 + poleH, pv, 0.024 * sc, 0.028 * sc, gold, 6);
    const topP: V3 = [pu, 0.008 + poleH, pv];
    polePts.push(topP);
    const rimP: V3 = [Math.cos(a) * cR * 1.02, tentY - 0.01 * sc, Math.sin(a) * cR * 1.02];
    emitFestoon(f, topP, rimP, 0.05 * sc, 4, 0.018 * sc, festCols, activeLit);
  }
  for (let i = 0; i < 8; i++) {
    emitFestoon(f, polePts[i], polePts[(i + 1) % 8], 0.06 * sc, 5, 0.018 * sc, festCols, activeLit);
  }

  detail(f, () => {
    // 4 Sculpted Tivoli perimeter topiaries
    for (const [tu, tv] of [
      [-hu * 0.24, -hv * 0.87],
      [hu * 0.24, -hv * 0.87],
      [-hu * 0.87, 0.0],
      [hu * 0.87, 0.0],
    ]) {
      f.cyl(s, tu, 0.058, tv, 0.048 * sc, 0.11 * sc, wc(rgb('#3c8442')), 7, 0.010 * sc);
    }
    for (const [lu, lv] of [
      [-hu * 0.28, hv * 0.88],
      [hu * 0.28, hv * 0.88],
      [-hu * 0.88, hv * 0.28],
      [hu * 0.88, hv * 0.28],
    ]) {
      if (!boarded) lampPost(f, lu, lv, 0.008, 0.145, activeLit > 0);
    }
    bench(f, -hu * 0.40, hv * 0.88, true, 0.008);
    bench(f, hu * 0.40, hv * 0.88, true, 0.008);
  });

  // Places to sit and snack between the carousel and the light poles.
  if (!boarded) {
    const pr = cR + 0.24 * sc;
    for (const sd of [-1, 1]) {
      seat(f, sd * pr, -0.3 * sc, 0.008, false, teal);
      seat(f, sd * pr, 0.3 * sc, 0.008, false, teal);
      seat(f, sd * 0.3 * sc, pr, 0.008, true, teal);
      cafeSet(f, sd * 1.08 * sc, 0.62 * sc, 0.008, cream, crimson, sd < 0 ? crimson : gold);
      cafeSet(f, sd * 0.66 * sc, 1.18 * sc, 0.008, cream, teal);
      tub(f, sd * 0.16 * sc, pr + 0.04 * sc, 0.008, limestone, hedge);
      tub(f, sd * 1.2 * sc, 0.8 * sc, 0.008, limestone, hedge);
      bins(f, sd * 0.56 * sc, -1.0 * sc, 0.008, 2);
    }
    detail(f, () => {
      // a balloon seller's cart by the entrance
      const bu = 0.9 * sc, bv = 1.2 * sc;
      f.box(s, bu, 0.028, bv, 0.08, 0.05, 0.05, crimson, { top: gold });
      for (const du of [-0.028, 0.028]) f.box(s, bu + du, 0.008, bv, 0.012, 0.022, 0.062, wc(rgb('#3b4248')));
      for (const [du, dy, col] of [[-0.03, 0.19, crimson], [0.02, 0.22, gold], [0.04, 0.17, teal]] as const) {
        f.box(s, bu + du * 0.5, 0.078, bv, 0.003, dy - 0.078, 0.003, cream);
        f.dome(s, bu + du, dy, bv, 0.026, col, 6, 2, 1.1);
      }
    });
  }
}

export const PARK_ATTRACTION_BUILDERS: Record<ParkAttractionStructureType, (lot: Lot) => void> = {
  campsite: buildCampsite,
  naturist_camp: buildNaturistCamp,
  beach_resort: buildBeachResort,
  zoo: buildZoo,
  theme_park_gate: buildThemeParkGate,
  roller_coaster: buildRollerCoaster,
  ferris_wheel: buildFerrisWheel,
  water_park: buildWaterPark,
  theme_plaza: buildThemePlaza,
};
