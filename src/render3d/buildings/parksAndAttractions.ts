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
import { archFace } from './heroKit.ts';
import { emitFestoon, emitSkyBeam, emitStripedCone, emitStrut, emitSweptProfile } from './rideKit.ts';

export type ParkAttractionStructureType =
  | 'campsite'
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

/** Glowing glossy turquoise pool/lagoon in `f.b.g` (reflective by day, crystal aqua at night `e = 3.55`). */
function glowingPool(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  col: RGB,
  activeLit: number,
  eVal = 3.55
): void {
  f.flat(f.b.g, u0, v0, u1, v1, y, col, activeLit > 0 ? eVal : 0);
}

/** Beach cabana with 4 corner posts, pitched thatch/fabric canopy, interior lounger, and warm steady lantern. */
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
  const hw = w * 0.5, hd = d * 0.5, h = 0.125;
  for (const du of [-hw + 0.014, hw - 0.014]) {
    for (const dv of [-hd + 0.014, hd - 0.014]) {
      f.box(f.b.s, u + du, y, v + dv, 0.014, h, 0.014, postCol);
    }
  }
  f.hip(f.b.s, u, y + h, v, w + 0.03, d + 0.03, 0.055, roofCol);
  if (activeLit > 0) {
    f.box(f.b.e, u, y + h - 0.024, v, 0.022, 0.018, 0.022, rgb('#ffe09e'), { e: 2.82 });
  }
  detail(f, () => {
    f.box(f.b.s, u, y + 0.004, v, w * 0.62, 0.018, d * 0.42, rgb('#f4ede0'));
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
  f.cyl(s, 0, 0.005, 0.02 * hv, clrR, 0.006, wc(rgb('#a48a66')), 12);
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

  // Upgraded Ranger Log Cabin at rear with porch overhang & steady warm window (`e = 2.80`)
  const cabV = -hv * 0.58;
  const cabW = Math.min(0.28, hu * 0.52), cabD = Math.min(0.20, hv * 0.36);
  f.box(s, 0, 0.011, cabV, cabW, 0.105, cabD, wc(rgb('#7f5534')));
  f.gable(s, 0, 0.116, cabV, cabW + 0.04, cabD + 0.05, 0.078, wc(rgb('#3e5a44')), true, 0.014);
  f.face(
    activeLit > 0 ? f.b.e : f.b.g,
    0,
    cabV + cabD * 0.5,
    0,
    1,
    -cabW * 0.22,
    cabW * 0.22,
    0.044,
    0.092,
    activeLit > 0 ? rgb('#ffd980') : rgb('#495c66'),
    activeLit > 0 ? 2.80 : 0,
    0.005
  );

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
    timberPiling(f, pu + (isU ? dir * 0.2 : 0), pv + (isU ? 0 : dir * 0.2), -0.05, 0.022, 0.016);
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
  // Ocean-facing grand arched terrace lobby (`+v`, offset proud of windowedBlock's 0.006 plinth!) AND landward arrival porte-cochère (`-v`)
  archFace(f, s, 0, hV1, 0, 1, 0, 0.19 * sc, 0.022, 0.21, creamTrim, 0, 0.0095, 8);
  archFace(f, activeLit > 0 ? f.b.e : f.b.g, 0, hV1, 0, 1, 0, 0.15 * sc, 0.028, 0.19, rgb('#595044'), activeLit > 0 ? 2.82 : 0, 0.0145, 8);
  f.rbox(s, -hu * 0.22, hV0 - 0.06 * sc, hu * 0.22, hV0, 0.022 + FLOOR_H * 0.9, 0.022, redRoof, { top: creamTrim });
  pitchedRoof(f, cU0, hV0, cU1, hV1, yCenter + 0.005, 0.20 * sc, redRoof, { kind: 'hip', trim: creamTrim, overhang: 0.022 });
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
    for (const frac of [0.35, 0.85]) {
      const pv = hv + pierLen * frac;
      timberPiling(f, -pierW * 0.4, pv, -0.06, 0.024, 0.018);
      timberPiling(f, pierW * 0.4, pv, -0.06, 0.024, 0.018);
      if (activeLit > 0) {
        f.box(f.b.e, pierW * 0.42, 0.048, pv, 0.022, 0.038, 0.022, rgb('#ffe08c'), { e: 2.85 });
      }
    }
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
  // Curved glowing watering hole (`f.b.g`, `e = 3.42`)
  f.cyl(s, savCu + 0.18 * sc, 0.014, savCv + 0.16 * sc, 0.26 * sc, 0.006, wc(rgb('#c4aa78')), 10);
  f.cyl(f.b.g, savCu + 0.18 * sc, 0.021, savCv + 0.16 * sc, 0.22 * sc, 0.003, rgb('#3aaec4'), 10, 0.22 * sc, undefined, activeLit > 0 ? 3.42 : 0);
  // Timber Giraffe Barn + Elevated Viewing Deck + 3 Flat-Top Acacia Trees
  f.rbox(s, nwU0 + 0.06, nwV0 + 0.06, nwU0 + 0.42 * sc, nwV0 + 0.34 * sc, 0.014, 0.18 * sc, wc(rgb('#a47144')));
  f.gable(s, nwU0 + 0.24 * sc, 0.014 + 0.18 * sc, nwV0 + 0.20 * sc, 0.40 * sc, 0.32 * sc, 0.10 * sc, wc(rgb('#c49852')), true, 0.015);
  acaciaTree(f, nwU0 + 0.28 * sc, savCv + 0.22 * sc, 0.014, 0.34 * sc, wc);
  acaciaTree(f, savCu + 0.30 * sc, nwV0 + 0.24 * sc, 0.014, 0.32 * sc, wc);
  // Sculpted Giraffes & Elephants (bodies core, legs/necks detail!)
  for (const [gu, gv] of [
    [savCu - 0.16 * sc, savCv - 0.04 * sc],
    [savCu - 0.02 * sc, savCv - 0.16 * sc],
    [savCu + 0.10 * sc, savCv - 0.06 * sc],
  ]) {
    f.box(s, gu, 0.072 * sc, gv, 0.044 * sc, 0.042 * sc, 0.075 * sc, wc(rgb('#dfa646')));
    f.box(s, gu, 0.10 * sc, gv + 0.03 * sc, 0.024 * sc, 0.12 * sc, 0.024 * sc, wc(rgb('#e5b55c')));
    detail(f, () => {
      for (const du of [-0.014, 0.014]) for (const dv of [-0.026, 0.026]) {
        f.box(s, gu + du * sc, 0.014, gv + dv * sc, 0.01 * sc, 0.06 * sc, 0.01 * sc, wc(rgb('#c48c36')));
      }
    });
  }
  for (const [eu, ev] of [
    [savCu - 0.24 * sc, savCv + 0.22 * sc],
    [savCu - 0.08 * sc, savCv + 0.28 * sc],
  ]) {
    f.box(s, eu, 0.056 * sc, ev, 0.076 * sc, 0.072 * sc, 0.11 * sc, wc(rgb('#7e8286')));
    f.box(s, eu, 0.074 * sc, ev + 0.06 * sc, 0.058 * sc, 0.054 * sc, 0.054 * sc, wc(rgb('#888c90')));
    detail(f, () => {
      f.box(s, eu, 0.036 * sc, ev + 0.092 * sc, 0.018 * sc, 0.052 * sc, 0.018 * sc, wc(rgb('#72767a')));
      for (const du of [-0.024, 0.024]) for (const dv of [-0.035, 0.035]) {
        f.box(s, eu + du * sc, 0.014, ev + dv * sc, 0.018 * sc, 0.044 * sc, 0.018 * sc, wc(rgb('#6c7074')));
      }
    });
  }

  // ---- BIOME 2 (NE): PRIDE ROCK CANYON ----
  const neU0 = wHalf + 0.05, neU1 = hu * 0.90;
  const neV0 = -hv * 0.90, neV1 = rotV - wHalf - 0.05;
  f.rbox(s, neU0, neV0, neU1, neV1, 0.008, 0.006, wc(rgb('#c8ae7d')));
  const prCu = (neU0 + neU1) * 0.5, prCv = (neV0 + neV1) * 0.5;
  // 5-Tier Sculpted Sandstone Kopje & Overhanging Pride Rock rising to y = 0.56*sc!
  const rockA = wc(rgb('#c99b63')), rockB = wc(rgb('#b2814b')), rockC = wc(rgb('#dcba84'));
  f.cyl(s, prCu, 0.014, prCv - 0.10 * sc, 0.48 * sc, 0.12 * sc, rockB, 9, 0.42 * sc);
  f.cyl(s, prCu - 0.04 * sc, 0.014 + 0.12 * sc, prCv - 0.14 * sc, 0.36 * sc, 0.14 * sc, rockA, 8, 0.28 * sc);
  f.cyl(s, prCu - 0.08 * sc, 0.014 + 0.26 * sc, prCv - 0.18 * sc, 0.24 * sc, 0.16 * sc, rockC, 7, 0.14 * sc);
  // Overhanging Pride Rock promontory ledge + dark-stone lion den
  f.box(s, prCu - 0.04 * sc, 0.014 + 0.38 * sc, prCv + 0.04 * sc, 0.22 * sc, 0.065 * sc, 0.32 * sc, rockC);
  f.box(s, prCu + 0.16 * sc, 0.014, prCv + 0.08 * sc, 0.14 * sc, 0.10 * sc, 0.14 * sc, wc(rgb('#3d3630')));
  // Cascading Waterfall & Canyon Moat (`f.b.g`, `e = 3.45`)
  glowingPool(f, neU0 + 0.08, prCv + 0.24 * sc, neU1 - 0.08, neV1 - 0.08, 0.019, rgb('#36b6d4'), activeLit, 3.45);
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
  // Deep glowing turquoise Penguin Lagoon (`f.b.g`, `e = 3.55`)
  f.rbox(s, swU0 + 0.08, swV0 + 0.08, swU1 - 0.08, swV1 - 0.08, 0.014, 0.01, wc(rgb('#b8d2e2')));
  glowingPool(f, swU0 + 0.12, swV0 + 0.12, swU1 - 0.12, swV1 - 0.12, 0.026, rgb('#36b8d9'), activeLit, 3.55);
  // Faceted Iceberg Spires rising out of lagoon (subtle ice-blue night uplight `e = 3.35`)
  const iceA = wc(rgb('#eaf6fc')), iceB = wc(rgb('#bedef0'));
  f.cyl(s, pgCu - 0.16 * sc, 0.02, pgCv - 0.08 * sc, 0.20 * sc, 0.30 * sc, iceA, 6, 0.03 * sc, undefined, activeLit > 0 ? 3.35 : 0);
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
  // Colonnaded limestone drum + ribbed glossy Glass Dome (emerald-cyan night glow `e = 3.45`!)
  f.cyl(s, avCu, 0.014, avCv, avR * 1.04, 0.13 * sc, stone, 12);
  f.dome(f.b.g, avCu, 0.014 + 0.13 * sc, avCv, avR, rgb('#6ab8c2'), 12, 5, 0.88);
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

  // Rose-limestone arrival forecourt & Main Street promenade
  pad(f, -hu * 0.96, -hv * 0.96, hu * 0.96, hv * 0.96, rosePlaza, 0, 0.008);
  f.rbox(s, -hu * 0.32, -hv * 0.20, hu * 0.32, hv * 0.94, 0.008, 0.006, wc(rgb('#e8dfd0')));

  // Glowing Turquoise Castle Moat (`f.b.g`, `e = 3.48`) + Lantern Stone Bridge (`e = 2.85`)
  const moatV0 = -hv * 0.22, moatV1 = hv * 0.06;
  f.rbox(s, -hu * 0.90, moatV0, hu * 0.90, moatV1, 0.008, 0.005, castleTrim);
  glowingPool(f, -hu * 0.86, moatV0 + 0.03, -hu * 0.20, moatV1 - 0.03, 0.015, rgb('#30bad8'), activeLit, 3.48);
  glowingPool(f, hu * 0.20, moatV0 + 0.03, hu * 0.86, moatV1 - 0.03, 0.015, rgb('#30bad8'), activeLit, 3.48);
  // Central stone drawbridge span across moat + flanking bridge lanterns
  f.rbox(s, -hu * 0.22, moatV0 - 0.02, hu * 0.22, moatV1 + 0.02, 0.014, 0.016, castleStone);
  f.rbox(s, -hu * 0.22, moatV0 - 0.02, -hu * 0.18, moatV1 + 0.02, 0.03, 0.035, castleTrim);
  f.rbox(s, hu * 0.18, moatV0 - 0.02, hu * 0.22, moatV1 + 0.02, 0.03, 0.035, castleTrim);

  // Central Gilded Star Fountain in Main Street forecourt (`e = 3.55`)
  fountain(f, 0, hv * 0.44, 0.20 * sc, 0.014, activeLit > 0);
  f.cyl(f.b.g, 0, 0.044, hv * 0.44, 0.16 * sc, 0.004, rgb('#34c4e2'), 12, 0.16 * sc, undefined, activeLit > 0 ? 3.55 : 0);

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
  }
  // Overhead Main Street festoon garlands (`e = 2.88`)
  const festCols = [rgb('#ffe28a'), rgb('#ff8c78'), rgb('#70e0ff')];
  emitFestoon(f, [-hu * 0.38, 0.36 * sc, hv * 0.24], [hu * 0.38, 0.36 * sc, hv * 0.24], 0.05 * sc, 5, 0.02 * sc, festCols, activeLit);
  emitFestoon(f, [-hu * 0.38, 0.36 * sc, hv * 0.62], [hu * 0.38, 0.36 * sc, hv * 0.62], 0.05 * sc, 5, 0.02 * sc, festCols, activeLit);

  // Arrival Octagonal Victorian Ticket Kiosks + Welcome Arch (+v)
  for (const su of [-1, 1]) {
    f.cyl(s, su * hu * 0.56, 0.014, hv * 0.86, 0.10 * sc, 0.14 * sc, castleStone, 8);
    f.cyl(s, su * hu * 0.56, 0.014 + 0.14 * sc, hv * 0.86, 0.125 * sc, 0.095 * sc, royalBlue, 8, 0.01);
    if (activeLit > 0) {
      f.face(f.b.e, su * hu * 0.56, hv * 0.86 + 0.10 * sc, 0, 1, -0.045 * sc, 0.045 * sc, 0.06, 0.13 * sc, rgb('#ffe09a'), 2.82, 0.004);
    }
  }
  // Ornate Wrought-Iron & Gold Welcome Entry Arch
  f.box(s, -hu * 0.30, 0.014, hv * 0.90, 0.048 * sc, 0.24 * sc, 0.048 * sc, castleStone);
  f.box(s, hu * 0.30, 0.014, hv * 0.90, 0.048 * sc, 0.24 * sc, 0.048 * sc, castleStone);
  f.box(f.b.m, 0, 0.014 + 0.22 * sc, hv * 0.90, hu * 0.66, 0.036 * sc, 0.036 * sc, gold);
  if (activeLit > 0) {
    f.face(f.b.e, 0, hv * 0.90 + 0.02 * sc, 0, 1, -hu * 0.24, hu * 0.24, 0.014 + 0.225 * sc, 0.014 + 0.252 * sc, rgb('#ffe69a'), 2.92, 0.003);
  }

  // ---- ARTICULATED 7-SPIRE FAIRYTALE CASTLE KEEP (`-0.86*hu..0.86*hu, -0.92*hv..-0.22*hv`) ----
  const kU0 = -hu * 0.84, kU1 = hu * 0.84;
  const kV0 = -hv * 0.90, kV1 = -hv * 0.22;
  // Tier 1 Curtain Wall with stone buttresses, glowing lancets & gilded Gothic Portal Arch
  const t1H = 0.38 * sc;
  plinth(f, kU0, kV0, kU1, kV1, 0.014, 0.045 * sc, castleTrim, 0.01);
  f.rbox(s, kU0, kV0, kU1, kV1, 0.014 + 0.045 * sc, t1H, castleStone);
  parapet(f, kU0, kV0, kU1, kV1, 0.014 + 0.045 * sc + t1H, 0.055 * sc, 0.035 * sc, castleTrim);
  // Deep Gilded Gothic Entry Portal (`e = 2.86`)
  archFace(f, f.b.m, 0, kV1, 0, 1, 0, 0.25 * sc, 0.014, 0.36 * sc, gold, 0, 0.008, 10);
  archFace(
    f,
    activeLit > 0 ? f.b.e : s,
    0,
    kV1,
    0,
    1,
    0,
    0.19 * sc,
    0.018,
    0.32 * sc,
    activeLit > 0 ? rgb('#ffd882') : rgb('#3a332e'),
    activeLit > 0 ? 2.86 : 0,
    0.013,
    10
  );
  // Buttresses & glowing Gothic lancets across Tier 1 front & rear
  for (const su of [-0.62, -0.38, 0.38, 0.62]) {
    const bu = su * hu;
    f.box(s, bu, 0.014, kV1 + 0.018 * sc, 0.065 * sc, t1H + 0.045 * sc, 0.045 * sc, castleTrim);
    if (activeLit > 0) {
      f.box(f.b.e, bu, 0.02, kV1 + 0.045 * sc, 0.04 * sc, 0.022, 0.025 * sc, rgb('#ffd484'), { e: 2.65 });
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
        0.055 * sc,
        0.14 * sc,
        0.34 * sc,
        activeLit > 0 ? rgb('#ffe09e') : rgb('#4b5d6e'),
        activeLit > 0 ? 2.75 : 0,
        0.007,
        6
      );
    }
  }

  // Tier 2 Upper Palace (`-0.52*hu..0.52*hu, -0.82*hv..-0.32*hv`) + Backlit Rose Window / Gold Clock
  const t2Base = 0.014 + 0.045 * sc + t1H;
  const t2H = 0.34 * sc;
  f.rbox(s, -hu * 0.52, -hv * 0.82, hu * 0.52, -hv * 0.32, t2Base, t2H, blush);
  f.gable(s, 0, t2Base + t2H, -hv * 0.57, hu * 1.08, hv * 0.54, 0.22 * sc, royalBlue, true, 0.02);
  // Glowing Gothic Rose Window / Gold Clock on Tier 2 front
  f.cyl(f.b.m, 0, t2Base + t2H * 0.52, -hv * 0.32 + 0.01, 0.11 * sc, 0.022, gold, 10);
  f.face(
    activeLit > 0 ? f.b.e : f.b.g,
    0,
    -hv * 0.32,
    0,
    1,
    -0.085 * sc,
    0.085 * sc,
    t2Base + t2H * 0.26,
    t2Base + t2H * 0.78,
    activeLit > 0 ? rgb('#ffe8a0') : rgb('#557088'),
    activeLit > 0 ? 2.90 : 0,
    0.008
  );

  // Tier 3 — 7 Clustered Cobalt-Blue Conical Spires with Sapphire Night Collar Wash (`e = 3.52`) & Gold Finials!
  const emitTurret = (tu: number, tv: number, y0: number, r: number, hShaft: number, hCone: number, hasFlag = false) => {
    f.cyl(s, tu, y0, tv, r, hShaft, castleStone, 10);
    f.cyl(s, tu, y0 + hShaft, tv, r * 1.14, 0.03 * sc, castleTrim, 10);
    // Sapphire spire collar wash at night (`e = 3.52` pure-hue blue glow!)
    if (activeLit > 0) {
      f.cyl(f.b.e, tu, y0 + hShaft + 0.03 * sc, tv, r * 1.10, 0.035 * sc, rgb('#4c9aff'), 10, r * 1.06, undefined, 3.52);
    }
    f.cyl(s, tu, y0 + hShaft + 0.03 * sc, tv, r * 1.16, hCone, royalBlue, 10, 0.01);
    f.cyl(f.b.m, tu, y0 + hShaft + 0.03 * sc + hCone, tv, 0.014 * sc, 0.10 * sc, gold, 5, 0.002);
    if (hasFlag) flagPole(f, tu, tv, y0 + hShaft + 0.03 * sc + hCone + 0.04 * sc, 0.16 * sc, lot.civCol);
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
    emitTurret(su * hu * 0.34, -hv * 0.56, t2Base, 0.12 * sc, 0.56 * sc, 0.44 * sc);
  }
  // 1 Soaring Central Grand Fairy-Tale Spire (apex ~1.84*sc!)
  emitTurret(0, -hv * 0.62, t2Base + t2H * 0.6, 0.18 * sc, 0.52 * sc, 0.64 * sc, true);

  // Twin soft-feathered celebratory night skybeams rising gracefully behind the castle spires!
  emitSkyBeam(f, [-hu * 0.42, 0.72 * sc, kV0 + 0.14], [-hu * 0.14, 2.35 * sc, kV0 - 0.10], 0.03 * sc, 0.12 * sc, rgb('#ffe0a2'), 0.42, activeLit);
  emitSkyBeam(f, [hu * 0.42, 0.72 * sc, kV0 + 0.14], [hu * 0.14, 2.35 * sc, kV0 - 0.10], 0.03 * sc, 0.12 * sc, rgb('#84c8ff'), 0.42, activeLit);

  detail(f, () => {
    for (const [lu, lv] of [
      [-hu * 0.22, moatV1 + 0.02],
      [hu * 0.22, moatV1 + 0.02],
      [-hu * 0.28, hv * 0.78],
      [hu * 0.28, hv * 0.78],
    ]) {
      if (!boarded) lampPost(f, lu, lv, 0.014, 0.15, activeLit > 0);
    }
  });
}

// ============================================================================
// 5. EXTRA-BIG MEGA ROLLER COASTER (`roller_coaster`, 4x4 Continuous Loop Coaster)
// ============================================================================

function buildRollerCoaster(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const sc = Math.min(hu, hv) / 2.0; // 1.0 on 4x4 default!

  // Landscaped concrete midway apron + lush green turf infield + turquoise Reflecting Pond under the loop!
  pad(f, -hu * 0.96, -hv * 0.96, hu * 0.96, hv * 0.96, wc(rgb('#d2cab8')), 0, 0.008);
  f.rbox(s, -hu * 0.88, -hv * 0.88, hu * 0.88, hv * 0.42, 0.008, 0.005, wc(rgb('#649e46')));
  // Reflecting pond directly beneath the centerpiece 360° vertical loop
  const pondU0 = -0.58 * sc, pondU1 = 0.72 * sc;
  const pondV0 = -0.44 * sc, pondV1 = 0.46 * sc;
  f.rbox(s, pondU0 - 0.05, pondV0 - 0.05, pondU1 + 0.05, pondV1 + 0.05, 0.013, 0.012, wc(rgb('#cfc5b0')));
  glowingPool(f, pondU0, pondV0, pondU1, pondV1, 0.026, rgb('#2ebcd8'), activeLit, 3.50);

  // ---- CONTINUOUS 80-POINT 3D HYPER-COASTER CIRCUIT WITH 360° VERTICAL LOOP ----
  // Piece-wise smooth C1/C2 parametric circuit strictly inside [-1.78*sc, 1.78*sc]^2!
  const pts: V3[] = [];
  const banks: number[] = [];
  const isLoopPt: boolean[] = [];
  const isLiftPt: boolean[] = [];
  const pushPt = (u: number, y: number, v: number, bank = 0, lift = false, loop = false) => {
    pts.push([u * sc, y * sc, v * sc]);
    banks.push(bank);
    isLiftPt.push(lift);
    isLoopPt.push(loop);
  };
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const smooth = (t: number) => t * t * (3 - 2 * t);

  // 1. Station straight (-0.80 -> -1.42, v = 1.24, y = 0.22)
  for (let i = 0; i < 6; i++) {
    const t = i / 6;
    pushPt(lerp(-0.55, -1.40, t), 0.22, 1.24, 0);
  }
  // 2. Sweeping turn onto Lift Hill (-1.40, 1.24) -> (-1.62, 0.80)
  for (let i = 0; i < 6; i++) {
    const t = i / 6;
    const a = t * Math.PI * 0.5;
    pushPt(-1.40 - Math.sin(a) * 0.24, 0.22 + smooth(t) * 0.06, 1.24 - (1 - Math.cos(a)) * 0.44, -0.25 * Math.sin(t * Math.PI));
  }
  // 3. Towering Chain Lift Hill along west edge (-1.64, v: 0.80 -> -1.48, y: 0.28 -> 1.62!)
  for (let i = 0; i < 14; i++) {
    const t = i / 14;
    pushPt(-1.64, lerp(0.28, 1.62, smooth(t)), lerp(0.80, -1.42, t), 0, true, false);
  }
  // 4. Panoramic Crest Turn across north back (-1.64 -> -0.10, v: -1.42 -> -1.60, y: 1.62 -> 1.56)
  for (let i = 0; i < 8; i++) {
    const t = i / 8;
    const a = t * Math.PI;
    pushPt(lerp(-1.64, -0.32, t), 1.62 - Math.sin(a * 0.5) * 0.08, -1.42 - Math.sin(a) * 0.22, 0.35 * Math.sin(a));
  }
  // 5. Swooping First Drop diving toward the Vertical Loop (-0.32, -1.42 -> -0.05, -0.18, y: 1.54 -> 0.26)
  for (let i = 0; i < 10; i++) {
    const t = i / 10;
    pushPt(lerp(-0.32, -0.06, smooth(t)), lerp(1.54, 0.26, smooth(t)), lerp(-1.42, -0.18, t), 0);
  }
  // 6. CENTERPIECE 360° VERTICAL CLOTHOID LOOP (v-y plane with gentle u helical offset -0.06 -> +0.26!)
  const loopSteps = 20;
  const loopCy = 0.72, loopR = 0.46;
  for (let i = 0; i < loopSteps; i++) {
    const t = i / loopSteps;
    const ang = -Math.PI * 0.5 + t * Math.PI * 2;
    const u = lerp(-0.06, 0.26, t);
    const v = -0.18 + Math.cos(ang) * loopR * 0.88;
    const y = loopCy + Math.sin(ang) * loopR;
    pushPt(u, y, v, 0, false, true);
  }
  // 7. Exit Loop & Banked Eastern Airtime Camelback (u: 0.26 -> 1.58, v: -0.18 -> -1.10 -> 0.55)
  for (let i = 0; i < 12; i++) {
    const t = i / 12;
    const u = lerp(0.26, 1.58, smooth(t));
    const v = -0.18 + Math.sin(t * Math.PI) * 0.85 - t * 0.62;
    const y = 0.26 + Math.sin(t * Math.PI) * 0.74;
    pushPt(u, y, v, 0.52 * Math.sin(t * Math.PI));
  }
  // 8. 30° Banked SE Return Helix & Brake Run rejoining Station (1.58, -0.80 -> -0.55, 1.24)
  for (let i = 0; i < 14; i++) {
    const t = i / 14;
    const sT = smooth(t);
    const u = lerp(1.58, -0.55, sT);
    const v = lerp(-0.80, 1.24, Math.pow(t, 0.78)) + Math.sin(t * Math.PI) * 0.34;
    const y = 0.26 + Math.sin(t * Math.PI) * 0.42 * (1 - t * 0.65);
    pushPt(u, Math.max(0.22, y), v, 0.48 * Math.sin(t * Math.PI));
  }

  // Swept continuous crimson spine + silver rail top (`emitSweptProfile`, closedPath: true -> ZERO gaps!)
  const spineCol = wc(rgb('#d9382e'));
  const railTop = wc(rgb('#eef2f6'));
  const trackProfile: Array<[number, number]> = [
    [-0.044 * sc, -0.022 * sc],
    [0.044 * sc, -0.022 * sc],
    [0.044 * sc, 0.022 * sc],
    [-0.044 * sc, 0.022 * sc],
  ];
  emitSweptProfile(f, f.b.m, pts, trackProfile, banks, spineCol, railTop, true);

  // Glowing Continuous Night LED Chase Ribbons along Lift Hill (`3.82` gold-coral) & Vertical Loop (`3.78` electric cyan!)
  if (activeLit > 0) {
    const ledProf: Array<[number, number]> = [
      [-0.048 * sc, -0.026 * sc],
      [0.048 * sc, -0.026 * sc],
      [0.048 * sc, -0.012 * sc],
      [-0.048 * sc, -0.012 * sc],
    ];
    const liftPts = pts.filter((_, i) => isLiftPt[i]);
    if (liftPts.length >= 2) emitSweptProfile(f, f.b.e, liftPts, ledProf, null, rgb('#ffae42'), rgb('#ffae42'), false, 3.82);
    const loopPts = pts.filter((_, i) => isLoopPt[i]);
    if (loopPts.length >= 2) emitSweptProfile(f, f.b.e, loopPts, ledProf, null, rgb('#36ecff'), rgb('#36ecff'), false, 3.78);
  }

  // Structural Angled Twin A-Frame Steel Trestle Legs (`emitStrut`, `#e6dfd3`) on concrete footings
  const steelCol = wc(rgb('#e6dfd3'));
  const footCol = wc(rgb('#a8a095'));
  for (let i = 0; i < pts.length; i += 3) {
    if (isLoopPt[i] && pts[i][1] > 0.65 * sc) continue; // Keep upper vertical loop clean & self-supporting!
    const p = pts[i];
    if (p[1] < 0.24 * sc) continue;
    const spread = Math.min(0.24 * sc, 0.06 * sc + p[1] * 0.11);
    const legA: V3 = [p[0] - spread, 0.014, p[2] - spread * 0.45];
    const legB: V3 = [p[0] + spread, 0.014, p[2] + spread * 0.45];
    const topP: V3 = [p[0], p[1] - 0.02 * sc, p[2]];
    emitStrut(f, f.b.m, legA, topP, 0.022 * sc, 0.016 * sc, steelCol, 4);
    emitStrut(f, f.b.m, legB, topP, 0.022 * sc, 0.016 * sc, steelCol, 4);
    f.box(s, legA[0], 0.008, legA[2], 0.06 * sc, 0.02, 0.06 * sc, footCol);
    f.box(s, legB[0], 0.008, legB[2], 0.06 * sc, 0.02, 0.06 * sc, footCol);
    // Mid-height horizontal tie collar on tall bents
    if (p[1] > 0.72 * sc) {
      const midA: V3 = [(legA[0] + topP[0]) * 0.5, (legA[1] + topP[1]) * 0.5, (legA[2] + topP[2]) * 0.5];
      const midB: V3 = [(legB[0] + topP[0]) * 0.5, (legB[1] + topP[1]) * 0.5, (legB[2] + topP[2]) * 0.5];
      emitStrut(f, f.b.m, midA, midB, 0.012 * sc, 0.012 * sc, shade(steelCol, 0.92), 4);
    }
  }

  // Red summit aviation beacon atop Lift Hill crest (`e = 1.0`)
  const peakIdx = 26;
  const pk = pts[peakIdx];
  f.cyl(f.b.m, pk[0], pk[1] + 0.02 * sc, pk[2], 0.01 * sc, 0.12 * sc, steelCol, 5);
  if (activeLit > 0) {
    f.box(f.b.e, pk[0], pk[1] + 0.13 * sc, pk[2], 0.036 * sc, 0.036 * sc, 0.036 * sc, rgb('#ff3838'), { e: 1.0 });
  }

  // 2 Articulated 4-Car Coaster Trains oriented smoothly along the track (1 on Lift Hill, 1 soaring in Loop!)
  const emitTrain = (startIdx: number, bodyCol: RGB) => {
    for (let c = 0; c < 4; c++) {
      const i0 = (startIdx + c) % pts.length;
      const i1 = (startIdx + c + 1) % pts.length;
      const p0: V3 = [pts[i0][0], pts[i0][1] + 0.036 * sc, pts[i0][2]];
      const p1: V3 = [pts[i1][0], pts[i1][1] + 0.036 * sc, pts[i1][2]];
      emitStrut(f, f.b.s, p0, p1, 0.042 * sc, 0.040 * sc, bodyCol, 4, 0, true);
      if (c === 3 && activeLit > 0) {
        f.box(f.b.e, p1[0], p1[1], p1[2], 0.032 * sc, 0.024 * sc, 0.032 * sc, rgb('#fff0a8'), { e: 2.95 });
      }
    }
  };
  emitTrain(18, wc(rgb('#f2c037'))); // Gold train climbing lift hill
  emitTrain(50, wc(rgb('#2c88e0'))); // Electric blue train soaring through vertical loop!

  // Grand Red-Roofed Gabled Station Pavilion (`v = 1.04..1.52*sc`) + Retro "CYCLONE" Neon Entry Arch!
  const stU0 = -1.30 * sc, stU1 = -0.28 * sc;
  const stV0 = 0.98 * sc, stV1 = 1.54 * sc;
  f.rbox(s, stU0, stV0, stU1, stV1, 0.008, 0.21 * sc, wc(rgb('#e5dbc6')));
  f.gable(s, (stU0 + stU1) * 0.5, 0.218 * sc, (stV0 + stV1) * 0.5, stU1 - stU0 + 0.08 * sc, stV1 - stV0 + 0.08 * sc, 0.16 * sc, spineCol, true, 0.02);
  stripedAwning(f, 0, stU0 + 0.04, stU1 - 0.04, stV1, 0.19 * sc, 0.14 * sc, spineCol, rgb('#f4ede0'), 0.022);
  if (activeLit > 0) {
    f.face(f.b.e, (stU0 + stU1) * 0.5, stV1, 0, 1, -(stU1 - stU0) * 0.36, (stU1 - stU0) * 0.36, 0.06 * sc, 0.15 * sc, rgb('#ffe098'), 2.86, 0.006);
  }
  // Retro "CYCLONE" Neon Entry Arch on +v midway (`u = 0.42*sc, v = 1.72*sc`)
  const arU = 0.42 * sc, arV = 1.72 * sc;
  f.box(s, arU - 0.28 * sc, 0.008, arV, 0.055 * sc, 0.30 * sc, 0.055 * sc, spineCol);
  f.box(s, arU + 0.28 * sc, 0.008, arV, 0.055 * sc, 0.30 * sc, 0.055 * sc, spineCol);
  f.box(s, arU, 0.25 * sc, arV, 0.68 * sc, 0.085 * sc, 0.065 * sc, wc(rgb('#2f3a4a')));
  if (activeLit > 0) {
    f.face(f.b.e, arU, arV + 0.036 * sc, 0, 1, -0.28 * sc, 0.28 * sc, 0.265 * sc, 0.32 * sc, rgb('#ff5440'), 0.98, 0.004);
  }

  detail(f, () => {
    fence(f, -hu * 0.94, -hv * 0.94, hu * 0.94, hv * 0.94, 0.044, wc(rgb('#4d5560')), hu * 0.65, 0.008);
    // Landscaping conifers around coaster infield
    for (const [tu, tv] of [
      [-1.12 * sc, -0.82 * sc],
      [1.18 * sc, -1.25 * sc],
      [-1.18 * sc, 0.32 * sc],
      [1.22 * sc, 0.96 * sc],
    ]) {
      f.tree(tu, tv, 0.56 * sc, 0.4, true, 0.013);
    }
    // Switchback queue railings outside station + warm midway lamps
    for (let r = 0; r < 3; r++) {
      f.rbox(f.b.m, stU1 + 0.12 * sc, stV0 + r * 0.14 * sc, stU1 + 0.48 * sc, stV0 + r * 0.14 * sc + 0.014, 0.038, 0.014, steelCol);
    }
    if (!boarded) {
      for (const [lu, lv] of [
        [-1.35 * sc, 1.72 * sc],
        [-0.20 * sc, 1.72 * sc],
        [1.10 * sc, 1.72 * sc],
        [1.68 * sc, 0.10 * sc],
      ]) {
        lampPost(f, lu, lv, 0.008, 0.15, activeLit > 0);
      }
    }
  });
}

// ============================================================================
// 6. EXTRA-BIG GIANT OBSERVATION FERRIS WHEEL (`ferris_wheel`, 3x3 London Eye)
// ============================================================================

function buildFerrisWheel(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const sc = Math.min(hu, hv) / 1.5; // 1.0 on 3x3 default!

  // Grand stone-and-cedar boarding promenade + twin flanking glowing reflecting pools (`e = 3.50`)
  pad(f, -hu * 0.96, -hv * 0.96, hu * 0.96, hv * 0.96, wc(rgb('#dcd2c0')), 0, 0.008);
  f.rbox(s, -hu * 0.84, -hv * 0.42, hu * 0.84, hv * 0.48, 0.008, 0.016, wc(rgb('#b89264')));
  for (const su of [-1, 1]) {
    const pU0 = su < 0 ? -hu * 0.88 : hu * 0.36;
    const pU1 = su < 0 ? -hu * 0.36 : hu * 0.88;
    f.rbox(s, pU0, hv * 0.52, pU1, hv * 0.86, 0.008, 0.012, wc(rgb('#cfc5b2')));
    glowingPool(f, pU0 + 0.03, hv * 0.55, pU1 - 0.03, hv * 0.83, 0.022, rgb('#2ebed9'), activeLit, 3.50);
  }

  // Monumental Wheel Geometry: Hub y = 1.24*sc, Outer Rim R = 1.02*sc (apex ~2.30*sc!)
  const hubY = 1.24 * sc;
  const rimOut = 1.02 * sc;
  const rimIn = 0.86 * sc;
  const halfDepth = 0.14 * sc;
  const whiteSteel = wc(rgb('#eef2f6'));
  const cobalt = wc(rgb('#265ca8'));
  const gold = wc(rgb('#ebb942'));

  // 4 True Diagonal Steel A-Frame Pylon Legs (`emitStrut`) anchored on chamfered limestone piers
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      const baseP: V3 = [su * 0.72 * sc, 0.024, sv * 0.36 * sc];
      const hubP: V3 = [0, hubY, sv * (halfDepth + 0.08 * sc)];
      f.box(s, baseP[0], 0.024, baseP[2], 0.18 * sc, 0.12 * sc, 0.18 * sc, wc(rgb('#c8beb0')));
      emitStrut(f, f.b.m, [baseP[0], 0.12 * sc, baseP[2]], hubP, 0.052 * sc, 0.036 * sc, whiteSteel, 6);
    }
    // Horizontal cross-beam tie between front & back piers
    emitStrut(f, f.b.m, [su * 0.42 * sc, 0.62 * sc, -0.28 * sc], [su * 0.42 * sc, 0.62 * sc, 0.28 * sc], 0.024 * sc, 0.024 * sc, cobalt, 4);
  }
  // Central Hub Axle & Radiant Starburst Hub Cap (`e = 2.95`)
  f.hcylV(f.b.m, 0, -halfDepth - 0.12 * sc, halfDepth + 0.12 * sc, hubY, 0.13 * sc, cobalt, 12);
  if (activeLit > 0) {
    for (const sv of [-1, 1]) {
      f.cyl(f.b.e, 0, hubY - 0.02, sv * (halfDepth + 0.13 * sc), 0.11 * sc, 0.04, rgb('#ffe68a'), 10, 0.11 * sc, undefined, 2.95);
    }
  }

  // Smooth 24-Segment Twin Concentric Swept Circular Rims (`emitSweptProfile` -> ZERO flat planks!)
  const rimSegs = 24;
  const makeCircle = (radius: number, vOff: number): V3[] => {
    const arr: V3[] = [];
    for (let i = 0; i < rimSegs; i++) {
      const a = (i / rimSegs) * Math.PI * 2;
      arr.push([Math.cos(a) * radius, hubY + Math.sin(a) * radius, vOff]);
    }
    return arr;
  };
  const rimProf: Array<[number, number]> = [
    [-0.026 * sc, -0.026 * sc],
    [0.026 * sc, -0.026 * sc],
    [0.026 * sc, 0.026 * sc],
    [-0.026 * sc, 0.026 * sc],
  ];
  const innerProf: Array<[number, number]> = [
    [-0.018 * sc, -0.018 * sc],
    [0.018 * sc, -0.018 * sc],
    [0.018 * sc, 0.018 * sc],
    [-0.018 * sc, 0.018 * sc],
  ];
  for (const sv of [-halfDepth, halfDepth]) {
    emitSweptProfile(f, f.b.m, makeCircle(rimOut, sv), rimProf, null, whiteSteel, whiteSteel, true);
    emitSweptProfile(f, f.b.m, makeCircle(rimIn, sv), innerProf, null, cobalt, cobalt, true);
  }

  // Concentric Full-Ring LED Lightshow at Night (pure-hue Jewel Outer Arcs `3.85` + Golden Inner Halo `2.85`)
  if (activeLit > 0) {
    const ledColors = [rgb('#38eaff'), rgb('#ff549c'), rgb('#ffcf4a'), rgb('#44f0a8')];
    for (let q = 0; q < 4; q++) {
      const arc: V3[] = [];
      for (let i = 0; i <= 6; i++) {
        const a = ((q * 6 + i) / 24) * Math.PI * 2;
        arc.push([Math.cos(a) * (rimOut + 0.022 * sc), hubY + Math.sin(a) * (rimOut + 0.022 * sc), halfDepth + 0.016 * sc]);
      }
      emitSweptProfile(f, f.b.e, arc, innerProf, null, ledColors[q], ledColors[q], false, 3.85);
    }
    emitSweptProfile(f, f.b.e, makeCircle(rimIn - 0.018 * sc, halfDepth + 0.012 * sc), innerProf, null, rgb('#ffdc7a'), rgb('#ffdc7a'), true, 2.85);
  }

  // 16 True Radial Spokes (Front & Back) + 16 Upright Panoramic Glazed Capsules (lit warm `2.72` at night!)
  const gondCols = [rgb('#e0463c'), rgb('#2d8ce0'), rgb('#f2be36'), rgb('#3cb878'), rgb('#a858d6'), rgb('#f27835')];
  const nCaps = 16;
  for (let i = 0; i < nCaps; i++) {
    const a = (i / nCaps) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const rx = ca * rimOut, ry = hubY + sa * rimOut;
    // Main radial spokes (every spoke on core for crisp wheel silhouette, glowing LED ribs on 8!)
    for (const sv of [-halfDepth, halfDepth]) {
      const spokeCol = activeLit > 0 && i % 2 === 0 && sv > 0 ? rgb('#62e8ff') : whiteSteel;
      const spokeBat = activeLit > 0 && i % 2 === 0 && sv > 0 ? f.b.e : f.b.m;
      const spokeE = activeLit > 0 && i % 2 === 0 && sv > 0 ? 3.65 : 0;
      emitStrut(f, spokeBat, [0, hubY, sv], [rx, ry, sv], 0.012 * sc, 0.010 * sc, spokeCol, 4, spokeE);
    }
    // Transverse capsule axle linking front & back rims
    emitStrut(f, f.b.m, [rx, ry, -halfDepth], [rx, ry, halfDepth], 0.012 * sc, 0.012 * sc, gold, 4);
    // Upright Panoramic Glazed Capsule suspended beneath axle (glossy sky glass day, warm champagne `2.72` night!)
    const capCol = wc(gondCols[i % gondCols.length]);
    const cy = ry - 0.08 * sc;
    f.cyl(s, rx, cy - 0.03 * sc, 0, 0.056 * sc, 0.032 * sc, capCol, 8);
    f.cyl(
      f.b.g,
      rx,
      cy + 0.002 * sc,
      0,
      0.052 * sc,
      0.056 * sc,
      activeLit > 0 ? rgb('#ffe29c') : rgb('#78b4d0'),
      8,
      0.052 * sc,
      undefined,
      activeLit > 0 ? 2.72 : 0
    );
    f.dome(s, rx, cy + 0.058 * sc, 0, 0.056 * sc, capCol, 8, 3, 0.52);
  }

  // Victorian Boarding Platform + Ticket Pavilion with Blue/Cream Striped Awning & Neon Marquee (`e = 0.98`)
  f.rbox(s, -0.52 * sc, -0.26 * sc, 0.52 * sc, 0.34 * sc, 0.024, 0.12 * sc, wc(rgb('#d8ccb6')));
  const tkU0 = -0.32 * sc, tkU1 = 0.32 * sc, tkV0 = 0.62 * sc, tkV1 = 0.96 * sc;
  f.rbox(s, tkU0, tkV0, tkU1, tkV1, 0.008, 0.16 * sc, wc(rgb('#f0e6d2')));
  f.hip(s, 0, 0.168 * sc, (tkV0 + tkV1) * 0.5, 0.72 * sc, 0.42 * sc, 0.10 * sc, cobalt);
  stripedAwning(f, 0, tkU0 + 0.02, tkU1 - 0.02, tkV1, 0.145 * sc, 0.10 * sc, cobalt, rgb('#f4ede0'), 0.02);
  if (activeLit > 0) {
    f.face(f.b.e, 0, tkV1 + 0.015, 0, 1, -0.26 * sc, 0.26 * sc, 0.168 * sc, 0.215 * sc, rgb('#54e4ff'), 0.98, 0.004);
  }
  emitFestoon(f, [-hu * 0.82, 0.22 * sc, hv * 0.88], [hu * 0.82, 0.22 * sc, hv * 0.88], 0.04 * sc, 7, 0.02 * sc, [rgb('#ffe28a'), rgb('#68e4ff')], activeLit);

  detail(f, () => {
    for (const [lu, lv] of [
      [-hu * 0.82, hv * 0.88],
      [hu * 0.82, hv * 0.88],
      [-hu * 0.82, -hv * 0.82],
      [hu * 0.82, -hv * 0.82],
    ]) {
      if (!boarded) lampPost(f, lu, lv, 0.008, 0.15, activeLit > 0);
    }
    bench(f, -0.60 * sc, hv * 0.42, true, 0.024);
    bench(f, 0.60 * sc, hv * 0.42, true, 0.024);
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

  const deck = wc(rgb('#e2d6be'));
  const coping = wc(rgb('#d4c8b0'));
  const rock = wc(rgb('#6b6058'));
  const rockLight = wc(rgb('#82766c'));
  const cedar = wc(rgb('#8c6038'));
  const thatch = wc(rgb('#c89c56'));

  // Resort travertine deck base
  pad(f, -hu * 0.96, -hv * 0.96, hu * 0.96, hv * 0.96, deck, 0, 0.008);

  // ---- FRONT ZERO-ENTRY WAVE POOL (`v = 0.26*sc .. 1.66*sc`) ----
  const wpU0 = -1.68 * sc, wpU1 = 1.68 * sc;
  const wpV0 = 0.28 * sc, wpV1 = 1.48 * sc;
  f.rbox(s, wpU0 - 0.05, wpV0 - 0.05, wpU1 + 0.05, wpV1 + 0.05, 0.008, 0.012, coping);
  glowingPool(f, wpU0, wpV0, wpU1, wpV1, 0.022, rgb('#24c6e0'), activeLit, 3.55);
  // Sloped golden-sand zero-entry beach apron along +v edge of Wave Pool
  f.rbox(s, wpU0, wpV1, wpU1, 1.84 * sc, 0.008, 0.009, wc(rgb('#ecdba8')));

  // ---- CONTINUOUS LOOPING LAZY RIVER (`v = -1.72*sc .. 0.16*sc`) ----
  const lrU0 = -1.72 * sc, lrU1 = 1.72 * sc;
  const lrV0 = -1.72 * sc, lrV1 = 0.14 * sc;
  f.rbox(s, lrU0 - 0.04, lrV0 - 0.04, lrU1 + 0.04, lrV1 + 0.04, 0.008, 0.012, coping);
  glowingPool(f, lrU0, lrV0, lrU1, lrV1, 0.021, rgb('#28bdd8'), activeLit, 3.50);
  // Central Slide Island raised cleanly ABOVE Lazy River water (`y = 0.022 -> 0.048`, zero z-fighting!)
  const isU0 = -1.16 * sc, isU1 = 1.16 * sc;
  const isV0 = -1.24 * sc, isV1 = -0.26 * sc;
  f.rbox(s, isU0, isV0, isU1, isV1, 0.014, 0.036, wc(rgb('#6da44b')), { top: wc(rgb('#78b054')) });
  // 3 Arched Cedar Footbridges crossing the Lazy River onto Slide Island
  f.barrelU(s, -0.22 * sc, 0.22 * sc, isV1 - 0.04, lrV1 + 0.04, 0.042, 0.085 * sc, cedar, 8);
  f.barrelV(s, lrU0 - 0.04, isU0 + 0.04, -0.92 * sc, -0.58 * sc, 0.042, 0.075 * sc, cedar, 8);
  f.barrelV(s, isU1 - 0.04, lrU1 + 0.04, -0.92 * sc, -0.58 * sc, 0.042, 0.075 * sc, cedar, 8);

  // ---- VOLCANIC GROTTO & OPEN-FRAME 3-DECK POLYNESIAN SLIDE TOWER (`0, -0.78*sc`) ----
  // Replaces bare brown monolith with sculpted Krakatau rocky grotto + exposed cedar decks + pagoda roof!
  const twU = 0, twV = -0.78 * sc;
  f.cyl(s, twU, 0.05, twV, 0.56 * sc, 0.24 * sc, rock, 9, 0.44 * sc);
  f.cyl(s, twU - 0.14 * sc, 0.05, twV + 0.10 * sc, 0.34 * sc, 0.32 * sc, rockLight, 7, 0.18 * sc);
  // Glowing Waterfall cascading down front of volcanic grotto into Lazy River
  f.quad(
    f.b.g,
    [twU - 0.12 * sc, 0.30 * sc, twV + 0.38 * sc],
    [twU + 0.12 * sc, 0.30 * sc, twV + 0.38 * sc],
    [twU + 0.18 * sc, 0.022, isV1 + 0.06 * sc],
    [twU - 0.18 * sc, 0.022, isV1 + 0.06 * sc],
    rgb('#7ae8f8'),
    activeLit > 0 ? 3.58 : 0
  );
  // 4 Heavy Open-Frame Cedar Corner Posts + Exposed Diagonal X-Bracing + 3 Launch Decks (`0.46, 0.78, 1.10`)
  const pOff = 0.24 * sc;
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      f.box(s, twU + su * pOff, 0.26 * sc, twV + sv * pOff, 0.046 * sc, 0.90 * sc, 0.046 * sc, cedar);
    }
  }
  const deckYs = [0.46 * sc, 0.78 * sc, 1.10 * sc];
  for (const dy of deckYs) {
    f.rbox(s, twU - pOff - 0.06 * sc, twV - pOff - 0.06 * sc, twU + pOff + 0.06 * sc, twV + pOff + 0.06 * sc, dy, 0.032 * sc, wc(rgb('#b58454')));
  }
  // Exposed timber X-bracing between decks
  emitStrut(f, s, [twU - pOff, 0.48 * sc, twV + pOff], [twU + pOff, 0.78 * sc, twV + pOff], 0.016 * sc, 0.016 * sc, cedar, 4);
  emitStrut(f, s, [twU + pOff, 0.48 * sc, twV + pOff], [twU - pOff, 0.78 * sc, twV + pOff], 0.016 * sc, 0.016 * sc, cedar, 4);
  emitStrut(f, s, [twU - pOff, 0.80 * sc, twV + pOff], [twU + pOff, 1.10 * sc, twV + pOff], 0.016 * sc, 0.016 * sc, cedar, 4);
  emitStrut(f, s, [twU + pOff, 0.80 * sc, twV + pOff], [twU - pOff, 1.10 * sc, twV + pOff], 0.016 * sc, 0.016 * sc, cedar, 4);

  // Overhanging Multi-Tier Polynesian Pagoda Roof + Warm Under-Eave Glow (`e = 2.82`)
  f.hip(s, twU, 1.16 * sc, twV, 0.84 * sc, 0.84 * sc, 0.24 * sc, thatch);
  f.hip(s, twU, 1.34 * sc, twV, 0.46 * sc, 0.46 * sc, 0.16 * sc, wc(rgb('#d15734')));
  if (activeLit > 0) {
    f.box(f.b.e, twU, 1.13 * sc, twV, 0.24 * sc, 0.03, 0.24 * sc, rgb('#ffe08c'), { e: 2.82 });
  }
  // Giant Yellow/Red Tipping Splash Bucket on front face (`y = 0.88*sc`)
  f.cyl(s, twU - 0.18 * sc, 0.86 * sc, twV + 0.32 * sc, 0.095 * sc, 0.14 * sc, wc(rgb('#f2c037')), 8, 0.125 * sc);
  f.cyl(s, twU - 0.18 * sc, 0.90 * sc, twV + 0.32 * sc, 0.11 * sc, 0.03 * sc, wc(rgb('#e03e36')), 8, 0.115 * sc);

  // ---- 4 CONTINUOUS SWEPT WATERSLIDES (`emitSweptProfile` -> ZERO floating Lego blocks!) ----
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
  const steelCol = wc(rgb('#b8c2cc'));

  // Slide 1: Crimson 400° Helical Spiral Tube (-u side, y: 1.10 -> 0.04 into Wave Pool!)
  const s1Pts: V3[] = [];
  for (let i = 0; i <= 26; i++) {
    const t = i / 26;
    const a = t * Math.PI * 2.15 + Math.PI * 0.8;
    const r = (0.42 + t * 0.22) * sc;
    const u = (-0.72 * sc + Math.cos(a) * r) * (1 - t * 0.15);
    const v = -0.58 * sc + t * 1.25 * sc + Math.sin(a) * r * 0.65;
    const y = (1.10 * (1 - t) + 0.072 * t) * sc;
    s1Pts.push([u, y, v]);
    if (i > 0 && i < 25 && i % 5 === 0) emitStrut(f, f.b.m, [u, 0.02, v], [u, y - 0.02 * sc, v], 0.018 * sc, 0.016 * sc, steelCol, 4);
  }
  emitSweptProfile(f, s, s1Pts, tubeProf, null, wc(rgb('#e03e36')), wc(rgb('#f0584e')), false);
  if (activeLit > 0) emitSweptProfile(f, f.b.e, s1Pts, [[-0.055 * sc, 0.015 * sc], [0.055 * sc, 0.015 * sc]], null, rgb('#ff6654'), rgb('#ff6654'), false, 3.70, false);

  // Slide 2: Sunshine-Yellow Twin-Lane Camelback Speed Flume diving straight into the Wave Pool!
  const s2Pts: V3[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const y = (0.78 * (1 - t) + 0.072 * t + Math.sin(t * Math.PI * 2) * 0.08 * (1 - t)) * sc;
    const v = (-0.48 + t * 1.15) * sc;
    s2Pts.push([0.14 * sc, Math.max(0.072 * sc, y), v]);
    if (i > 0 && i < 13 && i % 4 === 0) emitStrut(f, f.b.m, [0.14 * sc, 0.02, v], [0.14 * sc, y - 0.02 * sc, v], 0.018 * sc, 0.016 * sc, steelCol, 4);
  }
  emitSweptProfile(f, s, s2Pts, flumeProf, null, wc(rgb('#f5b82e')), wc(rgb('#52e0f5')), false, 0, false);

  // Slide 3: Emerald Raft Tornado Funnel Slide (+u side -> iconic wide funnel cone into Lazy River!)
  const s3Pts: V3[] = [];
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    const a = -t * Math.PI * 1.35;
    const u = (0.32 + Math.sin(t * Math.PI * 0.85) * 0.85) * sc;
    const v = (-0.72 + t * 1.18 + Math.cos(a) * 0.16) * sc;
    const y = (1.10 * (1 - t) + 0.075 * t) * sc;
    s3Pts.push([u, y, v]);
    if (i > 0 && i < 17 && i % 5 === 0) emitStrut(f, f.b.m, [u, 0.02, v], [u, y - 0.02 * sc, v], 0.018 * sc, 0.016 * sc, steelCol, 4);
  }
  emitSweptProfile(f, s, s3Pts, tubeProf, null, wc(rgb('#26a874')), wc(rgb('#3cc48e')), false);
  // Wide Tornado Funnel Cone midway along Slide 3
  const fMid = s3Pts[9];
  emitStrut(f, s, [fMid[0] - 0.14 * sc, fMid[1] + 0.08 * sc, fMid[2] - 0.10 * sc], [fMid[0] + 0.18 * sc, fMid[1] - 0.04 * sc, fMid[2] + 0.14 * sc], 0.07 * sc, 0.24 * sc, wc(rgb('#1e997a')), 10);

  // Slide 4: Cobalt Kids' Curved Splash Slide (front-left of tower into Lazy River!)
  const s4Pts: V3[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const a = t * Math.PI * 1.25;
    s4Pts.push([(-0.28 - Math.sin(a) * 0.36) * sc, (0.48 * (1 - t) + 0.075 * t) * sc, (-0.48 + t * 0.62) * sc]);
  }
  emitSweptProfile(f, s, s4Pts, flumeProf, null, wc(rgb('#2f7cd4')), wc(rgb('#64d4f8')), false, 0, false);

  // 4 Thatched VIP Cabanas + 8 Tropical Coconut Palms + Flickering Tiki Torches (`e = 1.02`)
  for (const [cu, cv] of [
    [-1.42 * sc, 1.66 * sc],
    [1.42 * sc, 1.66 * sc],
    [-1.44 * sc, -1.52 * sc],
    [1.44 * sc, -1.52 * sc],
  ]) {
    beachCabana(f, cu, cv, 0.016, 0.30 * sc, 0.24 * sc, thatch, cedar, activeLit);
  }
  for (const [pu, pv, lu, lv] of [
    [-1.78 * sc, 0.36 * sc, 0.05, 0.04],
    [1.78 * sc, 0.36 * sc, -0.05, 0.04],
    [-1.78 * sc, -0.92 * sc, 0.05, -0.04],
    [1.78 * sc, -0.92 * sc, -0.05, -0.04],
    [-0.96 * sc, -1.06 * sc, 0.04, 0.04],
    [0.96 * sc, -1.06 * sc, -0.04, 0.04],
  ]) {
    palmTree(f, pu, pv, 0.02, 0.36 * sc, lu * sc, lv * sc, wc);
  }
  if (activeLit > 0) {
    for (const [tu, tv] of [
      [-0.86 * sc, 1.64 * sc],
      [0.86 * sc, 1.64 * sc],
      [-0.28 * sc, 0.18 * sc],
      [0.28 * sc, 0.18 * sc],
    ]) {
      f.cyl(s, tu, 0.016, tv, 0.012 * sc, 0.12 * sc, cedar, 5);
      f.cyl(f.b.e, tu, 0.13 * sc, tv, 0.024 * sc, 0.042 * sc, rgb('#ff8424'), 6, 0.005, undefined, 1.02);
    }
  }

  detail(f, () => {
    // Colorful beach umbrellas along zero-entry wave beach + floating inner tubes
    const uCols = [rgb('#e4573d'), rgb('#2a84c6'), rgb('#f2c138'), rgb('#2ba89d')];
    for (let i = 0; i < 4; i++) {
      const ux = (-0.96 + i * 0.64) * sc;
      f.cyl(s, ux, 0.017, 1.68 * sc, 0.007, 0.095 * sc, rgb('#f4f1e8'), 5);
      f.cyl(s, ux, 0.105 * sc, 1.68 * sc, 0.08 * sc, 0.026 * sc, wc(uCols[i]), 8, 0.01);
    }
    for (const [tu, tv, c] of [
      [-0.55 * sc, 0.88 * sc, rgb('#ff689c')],
      [0.42 * sc, 0.72 * sc, rgb('#ffdc42')],
      [0.92 * sc, 1.08 * sc, rgb('#54e498')],
    ] as const) {
      f.cyl(s, tu, 0.024, tv, 0.055 * sc, 0.02, c, 8);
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
  const crimson = wc(rgb('#cf3636'));
  const gold = wc(rgb('#e6ba46'));
  const teal = wc(rgb('#2a8c99'));

  // Patterned cream cobble promenade + octagonal inlaid terracotta/slate central ring
  pad(f, -hu * 0.96, -hv * 0.96, hu * 0.96, hv * 0.96, wc(rgb('#ded3be')), 0, 0.008);
  f.cyl(s, 0, 0.008, 0, 0.94 * sc, 0.006, wc(rgb('#b87458')), 8);
  f.cyl(s, 0, 0.014, 0, 0.84 * sc, 0.004, wc(rgb('#e8dfd0')), 8);

  // ---- DOUBLE-DECKER VENETIAN CAROUSEL (Center 0, 0, R = 0.62*sc, apex ~1.12*sc!) ----
  const cR = 0.62 * sc;
  // Crimson-and-gold stepped carousel deck
  f.cyl(s, 0, 0.018, 0, cR * 1.04, 0.032 * sc, crimson, 16);
  f.cyl(s, 0, 0.050 * sc, 0, cR, 0.022 * sc, gold, 16);
  const deck1Y = 0.072 * sc;
  // Deck 1: Glowing golden central organ drum (`e = 2.82`) + 12 brass poles & prancing painted horses!
  f.cyl(
    activeLit > 0 ? f.b.e : s,
    0,
    deck1Y,
    0,
    cR * 0.34,
    0.27 * sc,
    activeLit > 0 ? rgb('#ffd87a') : gold,
    12,
    cR * 0.34,
    undefined,
    activeLit > 0 ? 2.82 : 0
  );
  const horseCols = [rgb('#f7f2e6'), rgb('#d65a44'), rgb('#3d7ec4'), rgb('#e8b842')];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const pu = Math.cos(a) * cR * 0.84, pv = Math.sin(a) * cR * 0.84;
    f.cyl(f.b.m, pu, deck1Y, pv, 0.010 * sc, 0.27 * sc, gold, 5);
    // Prancing horse figure staggered up/down along brass pole!
    const hy = deck1Y + (i % 2 === 0 ? 0.095 : 0.145) * sc;
    f.box(s, pu, hy, pv, 0.052 * sc, 0.046 * sc, 0.088 * sc, wc(horseCols[i % horseCols.length]));
  }
  // Deck 2 Floor + Scalloped Gold-and-Ivory Frieze chased with 16 Warm Marquee Bulbs (`e = 2.92`!)
  const deck2Y = deck1Y + 0.27 * sc;
  f.cyl(s, 0, deck2Y, 0, cR * 1.02, 0.052 * sc, gold, 16);
  f.cyl(s, 0, deck2Y + 0.052 * sc, 0, cR * 0.86, 0.018 * sc, cream, 16);
  if (activeLit > 0) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      f.box(f.b.e, Math.cos(a) * cR * 1.03, deck2Y + 0.02 * sc, Math.sin(a) * cR * 1.03, 0.022 * sc, 0.022 * sc, 0.022 * sc, rgb('#ffe68c'), { e: 2.92 });
    }
  }
  // Deck 2 Upper Drum (`e = 2.82`) + 8 Gilded Columns & Upper Horses
  const uBase = deck2Y + 0.07 * sc;
  f.cyl(
    activeLit > 0 ? f.b.e : s,
    0,
    uBase,
    0,
    cR * 0.28,
    0.22 * sc,
    activeLit > 0 ? rgb('#ffd87a') : gold,
    12,
    cR * 0.28,
    undefined,
    activeLit > 0 ? 2.82 : 0
  );
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const pu = Math.cos(a) * cR * 0.72, pv = Math.sin(a) * cR * 0.72;
    f.cyl(f.b.m, pu, uBase, pv, 0.012 * sc, 0.22 * sc, gold, 5);
    f.box(s, pu, uBase + (i % 2 === 0 ? 0.07 : 0.11) * sc, pv, 0.044 * sc, 0.04 * sc, 0.074 * sc, wc(horseCols[(i + 1) % horseCols.length]));
  }
  // 16-Wedge CRISP ALTERNATING CRIMSON & CREAM STRIPED TENT CANOPY (`emitStripedCone` -> NO red puck!)
  const tentY = uBase + 0.22 * sc;
  f.cyl(s, 0, tentY - 0.028 * sc, 0, cR * 1.05, 0.036 * sc, gold, 16);
  emitStripedCone(f, s, 0, tentY, 0, cR * 1.08, 0.08 * sc, 0.30 * sc, 16, crimson, cream);
  if (activeLit > 0) {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      f.box(f.b.e, Math.cos(a) * cR * 1.07, tentY - 0.018 * sc, Math.sin(a) * cR * 1.07, 0.024 * sc, 0.024 * sc, 0.024 * sc, rgb('#ffe68c'), { e: 2.95 });
    }
  }
  // Glowing Glass Lantern Cupola + Gold Spire & Civ Pennant!
  const cupY = tentY + 0.29 * sc;
  f.cyl(
    activeLit > 0 ? f.b.e : f.b.g,
    0,
    cupY,
    0,
    0.095 * sc,
    0.085 * sc,
    activeLit > 0 ? rgb('#ffe498') : rgb('#6e90a8'),
    8,
    0.095 * sc,
    undefined,
    activeLit > 0 ? 2.88 : 0
  );
  f.cyl(f.b.m, 0, cupY + 0.085 * sc, 0, 0.11 * sc, 0.09 * sc, gold, 8, 0.008);
  flagPole(f, 0, 0, cupY + 0.16 * sc, 0.17 * sc, lot.civCol);

  // ---- 4 CARNIVAL MIDWAY CORNER BOOTHS + HIGH-STRIKER BELL TOWER ----
  const booth = (bu: number, bv: number, colA: RGB, colB: RGB, neonCol: RGB) => {
    f.box(s, bu, 0.008, bv, 0.32 * sc, 0.14 * sc, 0.22 * sc, cream);
    emitStripedCone(f, s, bu, 0.148 * sc, bv, 0.22 * sc, 0.02 * sc, 0.12 * sc, 8, colA, colB);
    if (activeLit > 0) {
      f.face(f.b.e, bu, bv + 0.112 * sc, 0, 1, -0.11 * sc, 0.11 * sc, 0.06 * sc, 0.13 * sc, rgb('#ffe29c'), 2.85, 0.003);
      f.face(f.b.e, bu, bv + 0.118 * sc, 0, 1, -0.10 * sc, 0.10 * sc, 0.148 * sc, 0.18 * sc, neonCol, 0.98, 0.004);
    }
  };
  booth(-hu * 0.68, -hv * 0.68, rgb('#e8568a'), cream, rgb('#ff6cb8')); // NW Cotton Candy & Popcorn
  booth(hu * 0.68, -hv * 0.68, teal, gold, rgb('#48e8ff')); // NE Ring Toss & Balloons
  booth(hu * 0.68, hv * 0.68, rgb('#e07a34'), cream, rgb('#ffc84a')); // SE Funnel Cake & Sweets
  // SW High-Striker Bell Tower + mini glowing star fountain
  const hsU = -hu * 0.68, hsV = hv * 0.68;
  f.box(s, hsU, 0.008, hsV, 0.14 * sc, 0.04 * sc, 0.14 * sc, crimson);
  f.box(s, hsU, 0.048 * sc, hsV, 0.055 * sc, 0.36 * sc, 0.042 * sc, cream);
  f.cyl(
    activeLit > 0 ? f.b.e : f.b.m,
    hsU,
    0.40 * sc,
    hsV,
    0.052 * sc,
    0.045 * sc,
    activeLit > 0 ? rgb('#ffe46a') : gold,
    8,
    0.032 * sc,
    undefined,
    activeLit > 0 ? 2.90 : 0
  );

  // ---- 8 CARNIVAL POLES WITH RADIATING FESTOON GARLANDS (`emitFestoon`, `e = 2.88`!) ----
  const poleR = 1.04 * sc;
  const poleH = 0.34 * sc;
  const festCols = [rgb('#ffe28a'), rgb('#ff7466'), rgb('#5ee4ff'), rgb('#68f09c')];
  const polePts: V3[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const pu = Math.cos(a) * poleR, pv = Math.sin(a) * poleR;
    f.cyl(f.b.m, pu, 0.008, pv, 0.016 * sc, poleH, cream, 6);
    f.cyl(f.b.m, pu, 0.008 + poleH, pv, 0.024 * sc, 0.028 * sc, gold, 6);
    const topP: V3 = [pu, 0.008 + poleH, pv];
    polePts.push(topP);
    // Spoke festoon radiating from pole to Carousel tent cornice!
    const rimP: V3 = [Math.cos(a) * cR * 1.02, tentY - 0.01 * sc, Math.sin(a) * cR * 1.02];
    emitFestoon(f, topP, rimP, 0.05 * sc, 4, 0.018 * sc, festCols, activeLit);
  }
  for (let i = 0; i < 8; i++) {
    emitFestoon(f, polePts[i], polePts[(i + 1) % 8], 0.06 * sc, 5, 0.018 * sc, festCols, activeLit);
  }

  detail(f, () => {
    for (const [lu, lv] of [
      [-hu * 0.28, hv * 0.88],
      [hu * 0.28, hv * 0.88],
      [-hu * 0.88, 0],
      [hu * 0.88, 0],
    ]) {
      if (!boarded) lampPost(f, lu, lv, 0.008, 0.145, activeLit > 0);
    }
    bench(f, -hu * 0.42, hv * 0.86, true, 0.008);
    bench(f, hu * 0.42, hv * 0.86, true, 0.008);
  });
}

export const PARK_ATTRACTION_BUILDERS: Record<ParkAttractionStructureType, (lot: Lot) => void> = {
  campsite: buildCampsite,
  beach_resort: buildBeachResort,
  zoo: buildZoo,
  theme_park_gate: buildThemeParkGate,
  roller_coaster: buildRollerCoaster,
  ferris_wheel: buildFerrisWheel,
  water_park: buildWaterPark,
  theme_plaza: buildThemePlaza,
};
