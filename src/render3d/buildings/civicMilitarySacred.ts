/** Sacred, military, culture, arcane, and ruin 3D builders. */
/**
 * Civic, transit, military, faith, culture & ruins 3D generators (22 types).
 * Upgraded to AD2/AD4 warm limestone/cream/brick/terracotta/slate PBR grammar.
 */
import {
  propBarrel,
  propHoop,
  propLadder,
} from './industrial.ts';
import {
  BEACON,
  P,
  Lot,
  RGB,
  V3,
  brazier,
  car,
  detail,
  domeOnDrum,
  fence,
  flagPole,
  isWaterTile,
  pad,
  portico,
  rgb,
  shade,
  weatherCol,
  windowedBlock,
} from './kit.ts';
import {
  LIME_LO,
  TEAL,
  archFace,
  cargoCrates,
  groundPlaza,
  mooringBollard,
  pitchedRoof,
  plinth,
  timberPiling,
} from './heroKit.ts';
import {
  barrels,
  CIV,
  civicVariant,
  crateStack,
  gardenBed,
  guardian,
  paint,
  signBoard,
  statue,
  stoneLantern,
  wallBanner,
  wallLantern,
} from './civicKit.ts';


import {
  SLATE_ROOF,
  SLATE_DEEP,
  HALL_TIMBER,
  GLASS_DAY,
  DARK_RECESS,
  WARM_GLOW,
  WARM_LAMP,
  CHALK,
  ARMY_OLIVE,
  emitFrontEntry,
  ridgeChimney,
  propWheels,
  propBanners,
  propStoneLantern,
  isCompound,
  paintedRect,
} from './civicProps.ts';

/** Temple B (the `shrine` type, era >= 2): three-tier pagoda on a stylobate, lacquer columns, gold finial. */
function shrinePagoda(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const lacquer = wc(CIV.lacquer);
  const roof = wc(CIV.pagodaRoof);
  const sty = plinth(f, -hu + 0.1, -hv + 0.1, hu - 0.1, hv - 0.1, 0.014, 0.024, wc(P.marble[0]), 0);

  let y = sty;
  let w = Math.min(hu, hv) * 0.42;
  let ridge = y;
  for (let k = 0; k < 3; k++) {
    const wh = k === 0 ? 0.13 : 0.075;
    f.rbox(s, -w, -w, w, w, y, wh, wc(CIV.templeWall));
    for (const a of [-1, 1]) for (const b of [-1, 1]) f.cyl(s, a * (w + 0.004), y, b * (w + 0.004), 0.011, wh, lacquer, 6);
    if (k === 0) {
      archFace(f, on ? f.b.e : s, 0, w, 0, 1, 0, Math.min(0.045, w * 0.3), y, y + 0.1, on ? WARM_GLOW : wc(P.door), on ? 0.85 : 0, 0.005);
    }
    ridge = pitchedRoof(f, -w, -w, w, w, y + wh, 0.07, roof, { kind: 'hip', overhang: 0.04, trim: lacquer });
    y = y + wh + 0.035;
    w *= 0.72;
  }
  f.cyl(f.b.m, 0, ridge - 0.01, 0, 0.007, 0.12, P.gold, 6);
  for (const ry of [0.03, 0.055, 0.08]) f.cyl(f.b.m, 0, ridge - 0.01 + ry, 0, 0.016, 0.006, P.gold, 6);

  // Front gate: two lacquer posts and a double lintel
  const gv = hv - 0.05;
  for (const sg of [-1, 1]) f.box(s, sg * 0.1, 0.014, gv, 0.018, 0.16, 0.018, lacquer);
  f.box(s, 0, 0.174, gv, 0.27, 0.014, 0.022, lacquer, { top: wc(rgb('#2f2a28')) });
  f.box(s, 0, 0.14, gv, 0.2, 0.01, 0.014, lacquer);

  if (!boarded) {
    brazier(f, -hu + 0.12, hv - 0.08, 0.014, 0.85, lit > 0);
    brazier(f, hu - 0.12, hv - 0.08, 0.014, 0.85, lit > 0);
  }
  detail(f, () => {
    for (const side of [-1, 1]) {
      propStoneLantern(f, side * 0.17, hv - 0.05, 0.014, wc(P.limestone[3]));
      // guardian beasts at the steps and banners on the ground-floor front
      guardian(f, side * 0.1, hv - 0.14, 0.038, wc(P.limestone[2]), 0.9);
      wallBanner(f, 0, Math.min(hu, hv) * 0.42, 0, 1, side * 0.1, 0.155, 0.075, lacquer, 0.016);
      gardenBed(f, side * (hu - 0.15), -0.04, 0.038, 0.04, 0.16, wc(rgb('#e8a0b4')), wc(P.limestone[3]));
    }
    // incense burner before the door
    f.cyl(f.b.m, 0, sty, Math.min(hu, hv) * 0.42 + 0.075, 0.022, 0.028, wc(P.copperDark), 8, 0.03);
    f.cyl(s, 0, sty + 0.028, Math.min(hu, hv) * 0.42 + 0.075, 0.022, 0.004, wc(rgb('#cbb89a')), 8);
    // Temple bell on its frame in the side court
    const bu = -hu + 0.055, bv = 0.06;
    for (const dv of [-0.03, 0.03]) f.box(s, bu, 0.014, bv + dv, 0.01, 0.074, 0.01, lacquer);
    f.box(s, bu, 0.088, bv, 0.014, 0.008, 0.08, lacquer);
    f.cyl(f.b.m, bu, 0.052, bv, 0.019, 0.036, wc(P.copperDark), 6, 0.011);
  });
}

export function buildShrine(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 1 ? rgb('#93a75c') : P.marble[1]), 0, 0.014);

  if (era <= 1) {
    // trodden earth around the altar, so the stone circle stands on turf rather than a white slab
    detail(f, () => {
      const rr = Math.min(hu, hv) * 0.34;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2, b = ((k + 1) / 8) * Math.PI * 2;
        f.tri(s, [0, 0.0165, 0], [Math.cos(b) * rr, 0.0165, Math.sin(b) * rr], [Math.cos(a) * rr, 0.0165, Math.sin(a) * rr], wc(rgb('#b49a6c')));
      }
    });
    // Megalithic stone circle: 3 solid Stonehenge-style trilithon arches (local polar quads, 100% seated & f.rot-invariant!) + tall baldachin + visible altar hearth
    const on = lit > 0 && !boarded;
    const ringR = Math.min(hu, hv) * 0.56;
    const menhir = wc(LIME_LO);
    const lintelTop = shade(menhir, 0.94);
    const lintelSide = shade(menhir, 0.85);
    for (let p = 0; p < 3; p++) {
      const pairA = (p / 3) * Math.PI * 2 + 0.35;
      const a0 = pairA - 0.24, a1 = pairA + 0.24;
      const mh = 0.132 + p * 0.008;
      const u0 = Math.cos(a0) * ringR, v0 = Math.sin(a0) * ringR;
      const u1 = Math.cos(a1) * ringR, v1 = Math.sin(a1) * ringR;
      f.cyl(s, u0, 0.014, v0, 0.028, mh, menhir, 6, 0.024);
      f.cyl(s, u1, 0.014, v1, 0.028, mh, menhir, 6, 0.024);
      // Rectangular stone lintel slab bridging directly across both upright menhirs (zero floating gap!)
      const dist = Math.hypot(u1 - u0, v1 - v0) || 1;
      const tu = (u1 - u0) / dist, tv = (v1 - v0) / dist;
      const nu = tv, nv = -tu; // outward radial
      const ov = 0.032, hw = 0.026;
      const pu0 = u0 - tu * ov, pv0 = v0 - tv * ov;
      const pu1 = u1 + tu * ov, pv1 = v1 + tv * ov;
      const y0 = 0.014 + mh - 0.004, y1 = y0 + 0.026;
      const A: V3 = [pu0 - nu * hw, y0, pv0 - nv * hw];
      const B: V3 = [pu1 - nu * hw, y0, pv1 - nv * hw];
      const C: V3 = [pu1 + nu * hw, y0, pv1 + nv * hw];
      const D: V3 = [pu0 + nu * hw, y0, pv0 + nv * hw];
      const A1: V3 = [A[0], y1, A[2]];
      const B1: V3 = [B[0], y1, B[2]];
      const C1: V3 = [C[0], y1, C[2]];
      const D1: V3 = [D[0], y1, D[2]];
      f.quad(s, A1, D1, C1, B1, lintelTop);
      f.quad(s, A, B, C, D, shade(lintelSide, 0.9));
      f.quad(s, C, D, D1, C1, lintelSide);
      f.quad(s, A, B, B1, A1, lintelSide);
      f.quad(s, D, A, A1, D1, lintelSide);
      f.quad(s, B, C, C1, B1, lintelSide);
    }
    f.box(s, 0, 0.014, 0, 0.13, 0.048, 0.105, wc(P.limestone[2]));
    // Sacred altar hearth flame clearly visible beneath raised timber baldachin at night
    f.cyl(s, 0, 0.062, 0, 0.034, 0.012, wc(SLATE_DEEP), 8);
    if (on) {
      f.cyl(f.b.e, 0, 0.074, 0, 0.024, 0.018, rgb('#ffd970'), 6, 0.018, undefined, 2.76);
      f.cyl(f.b.e, 0, 0.092, 0, 0.018, 0.038, rgb('#ff7420'), 6, 0.002, undefined, 3.65);
    }
    for (const [pu, pv] of [[-0.08, -0.07], [0.08, -0.07], [-0.08, 0.07], [0.08, 0.07]]) {
      f.cyl(s, pu, 0.014, pv, 0.012, 0.168, wc(P.timber), 6);
    }
    pitchedRoof(f, -0.1, -0.09, 0.1, 0.09, 0.182, 0.075, wc(P.thatch), { kind: 'hip', overhang: 0.018, trim: wc(P.wood) });
    if (!boarded) {
      brazier(f, -hu + 0.12, hv - 0.09, 0.014, 0.85, lit > 0);
      brazier(f, hu - 0.12, hv - 0.09, 0.014, 0.85, lit > 0);
    }
    detail(f, () => {
      for (const du of [-0.042, 0.042]) f.box(s, du, 0.062, 0.022, 0.016, 0.018, 0.016, wc(P.terracotta));
      for (let i = 0; i < 3; i++) f.flat(s, -0.028, hv - 0.2 + i * 0.055, 0.028, hv - 0.165 + i * 0.055, 0.0155, wc(P.limestone[3]));
      // Waymarker stones and lanterns by the path, flower offerings at the altar and ribbons tied on a sacred pole
      for (const side of [-1, 1]) {
        stoneLantern(f, side * 0.085, hv - 0.09, 0.014, lit > 0 && !boarded, wc(LIME_LO));
        gardenBed(f, side * (hu - 0.13), hv - 0.2, 0.014, 0.1, 0.05, wc(rgb('#e8a0b4')), menhir);
        f.cyl(s, side * (hu - 0.09), 0.014, -hv + 0.14, 0.022, 0.06, menhir, 5, 0.012);
        f.cyl(s, side * (hu - 0.15), 0.014, -hv + 0.09, 0.018, 0.038, shade(menhir, 0.9), 5, 0.01);
      }
    });
    return;
  }

  if (civicVariant(lot, 2, 8) === 1) {
    shrinePagoda(lot);
    return;
  }

  const on = lit > 0 && !boarded;
  const marble = wc(P.marble[0]);
  const gold = wc(P.gold);
  // Two-tier stepped stylobate + grand marble entrance step cascade
  const sty1 = plinth(f, -hu + 0.08, -hv + 0.08, hu - 0.08, hv - 0.08, 0.014, 0.02, marble, 0);
  const sty2 = plinth(f, -hu + 0.11, -hv + 0.11, hu - 0.11, hv - 0.11, sty1, 0.018, shade(marble, 0.96), 0);
  for (let j = 0; j < 3; j++) {
    const sw = Math.min(hu - 0.18, 0.13 + j * 0.022);
    f.rbox(s, -sw, hv - 0.11 + j * 0.02, sw, hv - 0.085 + j * 0.02, 0.014, 0.012 * (3 - j), shade(marble, j % 2 === 0 ? 1 : 0.95));
  }

  // Separate U/V cella scaling so 2x1 and 2x2 never crash portico or detach
  const cwU = Math.min(hu - 0.14, hu * 0.48);
  const cwV = Math.min(hv - 0.22, hv * 0.42);
  const cellaH = 0.2;
  f.rbox(s, -cwU, -cwV, cwU, cwV, sty2, cellaH, shade(marble, 0.94));
  // Steady warm sanctuary portal door (`2.58` — stays glowing all night!)
  archFace(
    f,
    on ? f.b.e : s,
    0,
    cwV,
    0,
    1,
    0,
    Math.min(0.052, cwU * 0.35),
    sty2,
    sty2 + 0.145,
    on ? WARM_GLOW : wc(P.door),
    on ? 2.58 : 0,
    0.005
  );

  // Flush classical portico + properly seated pediment medallion, corner & apex acroteria, warm frieze wash (`2.44`)
  const pDepth = Math.min(0.14, Math.max(0.08, hv - 0.09 - cwV));
  const pFront = cwV + pDepth;
  const pHalfU = Math.min(cwU + 0.03, hu - 0.12);
  const pedTop = portico(f, -pHalfU, pHalfU, pFront, pDepth, sty2, 0.165, 4, marble, true, wc(era >= 4 ? TEAL : P.terracotta));
  const pedBase = sty2 + 0.035 + 0.165 + 0.04;
  f.box(f.b.m, 0, pedBase + 0.018, pFront + 0.016, 0.032, 0.032, 0.006, gold);
  f.cyl(f.b.m, 0, pedTop, pFront - 0.006, 0.011, 0.026, gold, 6, 0.002);
  for (const au of [-pHalfU + 0.01, pHalfU - 0.01]) {
    f.cyl(f.b.m, au, pedBase, pFront - 0.006, 0.01, 0.024, gold, 6, 0.002);
  }
  if (on) {
    f.face(f.b.e, 0, pFront + 0.005, 0, 1, -pHalfU, pHalfU, sty2 + 0.21, sty2 + 0.222, WARM_GLOW, 2.44, 0.003);
    for (const side of [-1, 1]) {
      f.face(f.b.e, side * cwU, 0, side, 0, -cwV * 0.35, cwV * 0.35, sty2 + 0.06, sty2 + 0.145, WARM_GLOW, 2.38, 0.004);
    }
  }

  // Grounded dome on drum seated on cella top + gilded dome lantern crown
  const dTop = domeOnDrum(f, 0, 0, sty2 + cellaH, Math.min(cwU, cwV) * 0.72, 0.055, marble, gold, era >= 3, boarded ? 0 : lit);
  if (on) {
    f.cyl(f.b.e, 0, dTop - 0.004, 0, 0.016, 0.022, WARM_LAMP, 8, 0.012, undefined, 2.68);
  }

  if (!boarded) {
    brazier(f, -hu + 0.12, hv - 0.08, 0.014, 0.85, lit > 0);
    brazier(f, hu - 0.12, hv - 0.08, 0.014, 0.85, lit > 0);
  }
  detail(f, () => {
    // Classical pilasters along the marble cella flanks, proud glowing stone-lantern collars (`2.62`) & offering jars
    for (const side of [-1, 1]) {
      for (const pv of [-cwV * 0.55, 0, cwV * 0.55]) {
        f.box(s, side * (cwU + 0.005), sty2, pv, 0.01, cellaH - 0.01, 0.02, marble);
      }
      propStoneLantern(f, side * 0.18, hv - 0.045, 0.014, wc(P.limestone[1]));
      if (on) f.box(f.b.e, side * 0.18, 0.051, hv - 0.045, 0.028, 0.011, 0.028, WARM_LAMP, { e: 2.62 });
      f.cyl(s, side * (pHalfU - 0.01), sty2, pFront + 0.012, 0.012, 0.028, wc(P.terracotta), 6, 0.008);
      // Stone lions flanking the steps, priestly figures on the back corners, side banners and flower beds
      guardian(f, side * Math.min(hu - 0.15, pHalfU + 0.065), hv - 0.14, sty2, wc(P.limestone[1]));
      statue(f, side * (hu - 0.14), -hv + 0.14, sty2, 0.9, gold, marble);
      wallBanner(f, side * cwU, 0, side, 0, side * cwV * 0.3, sty2 + 0.175, 0.11, wc(P.red), 0.016);
      wallBanner(f, side * cwU, 0, side, 0, -side * cwV * 0.3, sty2 + 0.175, 0.11, wc(P.red), 0.016);
      gardenBed(f, side * (hu - 0.045), 0.06, 0.014, 0.034, 0.16, wc(rgb('#e8a0b4')), wc(P.limestone[2]));
    }
  });
}

/** Rail holding four upright spears. */
function propSpearRack(f: Lot['f'], u: number, v: number, y: number, wood: RGB): void {
  f.box(f.b.s, u, y + 0.03, v, 0.07, 0.007, 0.008, wood);
  for (let i = 0; i < 4; i++) {
    const su = u - 0.027 + i * 0.018;
    for (const n of [-1, 1]) f.face(f.b.s, su, v, 0, n, -0.0025, 0.0025, y, y + 0.074, wood, 0, 0.005);
    f.box(f.b.m, su, y + 0.074, v + 0.007, 0.007, 0.014, 0.005, P.steel);
  }
}

/** Straw training dummy on a post. */
function propDummy(f: Lot['f'], u: number, v: number, y: number, wood: RGB, straw: RGB): void {
  f.box(f.b.s, u, y, v, 0.008, 0.03, 0.008, wood);
  f.box(f.b.s, u, y + 0.03, v, 0.026, 0.034, 0.018, straw);
  f.box(f.b.s, u, y + 0.048, v, 0.058, 0.007, 0.007, wood);
  f.box(f.b.s, u, y + 0.064, v, 0.018, 0.018, 0.018, straw);
}

export function buildBarracks(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 137 + lot.ty;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.gravel));
  fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.058, wc(era <= 1 ? HALL_TIMBER : P.limestone[3]), Math.min(0.24, hu * 0.4));

  const u0 = -hu + 0.08, u1 = hu - 0.24;
  const v0 = -hv + 0.08, v1 = 0.06;
  const tU0 = hu - 0.21, tU1 = hu - 0.06;
  const tV0 = -hv + 0.07, tV1 = -hv + 0.22;

  if (era <= 1) {
    const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 1, {
      wall: wc(HALL_TIMBER),
      trim: wc(P.woodLight),
      roof: wc(P.thatch),
      lit,
      boarded,
      parapet: false,
    }, seed);
    pitchedRoof(f, u0, v0, u1, v1, topY, 0.09, wc(P.thatch), {
      kind: 'gable',
      overhang: 0.016,
      trim: wc(P.wood),
      chimney: ridgeChimney(u0, v0, u1, v1, wc(P.limestone[3]), { kind: 'gable' }),
    });
    // Timber watch platform
    f.rbox(s, tU0, tV0, tU1, tV1, 0.008, 0.24, wc(HALL_TIMBER));
    const tRoof = pitchedRoof(f, tU0, tV0, tU1, tV1, 0.248, 0.07, wc(P.thatch), { kind: 'hip', overhang: 0.014, trim: wc(P.wood) });
    if (!boarded) {
      flagPole(f, (tU0 + tU1) / 2, (tV0 + tV1) / 2, tRoof, 0.12, civCol);
      brazier(f, 0.1, hv - 0.12, 0.008, 0.85, lit > 0);
      detail(f, () => {
        propSpearRack(f, -hu + 0.2, hv - 0.17, 0.008, wc(P.timber));
        propDummy(f, -0.1, hv - 0.13, 0.008, wc(P.timber), wc(rgb('#c2a560')));
      });
    }
    return;
  }

  const isModern = era >= 4;
  const stone = wc(isModern ? P.concrete[2] : P.limestone[1]);
  const trim = wc(isModern ? P.steelDark : P.timber);
  const roofCol = wc(isModern ? ARMY_OLIVE : P.terracottaDark);
  // long pitched barrack blocks: one on a single tile, ranked side by side on a bigger post
  const huts = Math.max(1, Math.round((u1 - u0) / 0.56));
  const gap = 0.09;
  const hutW = (u1 - u0 - gap * (huts - 1)) / huts;
  for (let i = 0; i < huts; i++) {
    const a = u0 + (hutW + gap) * i, b = a + hutW;
    const topY = windowedBlock(f, a, v0, b, v1, 0.008, huts > 1 ? 1 : 2, {
      wall: stone,
      trim,
      roof: roofCol,
      lit,
      boarded,
      parapet: false,
      floorH: huts > 1 ? 0.15 : undefined,
    }, seed + i);
    pitchedRoof(f, a, v0, b, v1, topY, huts > 1 ? 0.12 : 0.1, roofCol, {
      kind: 'gable',
      ridgeU: huts > 1 ? false : undefined,
      overhang: 0.015,
      trim,
      gableWall: stone,
      chimney: isModern ? undefined : ridgeChimney(a, v0, b, v1, wc(P.bricks[0]), { kind: 'gable' }),
    });
    if (!isModern && i === huts >> 1) emitFrontEntry(f, (a + b) / 2, v1, 0.008, 0.036, 0.085, wc(P.limestone[2]), wc(P.door));
  }

  // Drilled parade ground with painted edge lines
  const pv0 = v1 + 0.07, pv1 = hv - 0.075, pu = hu - 0.09;
  f.rbox(s, -pu, pv0, pu, pv1, 0.008, 0.004, wc(isModern ? rgb('#8d8a80') : rgb('#a98f6c')));
  paintedRect(f, -pu + 0.03, pv0 + 0.03, pu - 0.03, pv1 - 0.03, 0.0135, 0.012, CHALK);
  if (isCompound(lot)) {
    // Canvas tents on the far side of the square
    for (let i = 0; i < 4; i++) {
      const tv = pv0 + 0.07 + i * 0.16;
      f.prismU(s, -hu + 0.17, -hu + 0.37, tv, tv + 0.11, 0.012, 0.07, wc(isModern ? rgb('#6d7448') : rgb('#d8cba8')));
    }
  }

  // Non-overlapping corner crenellated watch-keep (0.03 gap from main hall)
  const keepH = 0.32;
  f.rbox(s, tU0, tV0, tU1, tV1, 0.008, keepH, stone);
  const kTop = 0.008 + keepH;
  for (const mu of [tU0 + 0.018, tU1 - 0.018]) {
    for (const mv of [tV0 + 0.018, tV1 - 0.018]) {
      f.box(s, mu, kTop, mv, 0.028, 0.028, 0.028, shade(stone, 0.92));
    }
  }
  f.rbox(s, tU0 + 0.025, tV0 + 0.025, tU1 - 0.025, tV1 - 0.025, kTop, 0.012, wc(SLATE_DEEP));

  if (!boarded) {
    flagPole(f, (tU0 + tU1) / 2, (tV0 + tV1) / 2, kTop + 0.012, 0.14, civCol);
    cargoCrates(f, hu - 0.14, hv - 0.14, 0.008, seed + 3, { count: 2, scale: 0.85, barrels: true });
    if (isModern) {
      car(f, -0.14, hv - 0.12, true, wc(P.cars[3]), 0.008);
    } else {
      // Framed archery target easels (two timber legs + board + bullseye)
      for (const tu of [-0.22, -0.12]) {
        const tv = hv - 0.13;
        f.box(s, tu - 0.014, 0.008, tv, 0.007, 0.055, 0.007, wc(P.timber));
        f.box(s, tu + 0.014, 0.008, tv, 0.007, 0.055, 0.007, wc(P.timber));
        f.box(s, tu, 0.028, tv + 0.005, 0.044, 0.044, 0.01, wc(P.woodLight));
        f.box(s, tu, 0.036, tv + 0.011, 0.026, 0.026, 0.004, P.white);
        f.box(s, tu, 0.042, tv + 0.014, 0.012, 0.012, 0.003, P.red);
      }
    }
  }
  if (!boarded) {
    // striped sentry box beside the gate
    const su = 0.228, sv = hv - 0.072;
    f.box(s, su, 0.008, sv, 0.046, 0.074, 0.042, wc(P.white));
    f.cyl(s, su, 0.082, sv, 0.038, 0.03, wc(isModern ? ARMY_OLIVE : P.terracottaDark), 4, 0);
    f.face(s, su, sv + 0.021, 0, 1, -0.013, 0.013, 0.008, 0.06, DARK_RECESS, 0, 0.002);
    detail(f, () => {
      for (const du of [-0.018, 0.018]) f.face(s, su + du, sv + 0.021, 0, 1, -0.004, 0.004, 0.008, 0.082, P.red, 0, 0.002);
      // a squad drilling in two ranks on the parade ground
      const coat = wc(isModern ? rgb('#4c5434') : rgb('#9a3b30'));
      for (let i = 0; i < 6; i++) {
        const mu = 0.0 + (i % 3) * 0.042, mv = pv0 + 0.055 + Math.floor(i / 3) * 0.045;
        f.box(s, mu, 0.012, mv, 0.016, 0.03, 0.012, coat);
        f.box(s, mu, 0.042, mv, 0.011, 0.012, 0.011, wc(isModern ? ARMY_OLIVE : P.steelDark));
      }
    });
    detail(f, () => {
      if (isModern) {
        // Sandbagged gate, olive supply truck and fuel drums
        for (const side of [-1, 1]) {
          const gu = side * (Math.min(0.24, hu * 0.4) / 2 + 0.045);
          f.box(s, gu, 0.008, hv - 0.065, 0.062, 0.016, 0.028, wc(rgb('#a3906a')));
          f.box(s, gu + 0.004, 0.024, hv - 0.065, 0.042, 0.014, 0.024, wc(rgb('#b19e77')));
        }
        const olive = wc(rgb('#5b6340'));
        f.box(s, 0.12, 0.018, hv - 0.17, 0.07, 0.034, 0.042, olive);
        f.box(s, 0.178, 0.018, hv - 0.17, 0.036, 0.028, 0.04, shade(olive, 1.15));
        propWheels(f, 0.14, hv - 0.17, 0.008, 0.042, 0.021);
        propBarrel(f, -hu + 0.08, hv - 0.09, 0.008, olive);
        propBarrel(f, -hu + 0.115, hv - 0.085, 0.008, olive);
      } else {
        propSpearRack(f, -hu + 0.13, hv - 0.22, 0.008, wc(P.timber));
        propDummy(f, 0.1, hv - 0.17, 0.008, wc(P.timber), wc(rgb('#c2a560')));
      }
    });
  }
}

export function buildWatchtower(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.paving),
    curb: wc(P.limestone[2]),
    h: 0.008,
  });

  const on = lit > 0 && !boarded;
  if (era <= 1) {
    // Timber palisade watchtower with mid-deck bracing, notched fighting parapet, thatch roof & lookout signal fire
    const timber = wc(P.timber), wood = wc(P.wood), woodLt = wc(P.woodLight);
    for (const [pu, pv] of [[-0.1, -0.1], [0.1, -0.1], [-0.1, 0.1], [0.1, 0.1]]) {
      f.cyl(s, pu, plazaY, pv, 0.018, 0.28, timber, 6);
    }
    // Horizontal cross-ties & timber mid-deck
    f.box(s, 0, plazaY + 0.13, 0, 0.2, 0.016, 0.2, wood);
    f.box(s, 0, plazaY + 0.275, 0, 0.275, 0.016, 0.275, timber);
    f.box(s, 0, plazaY + 0.291, 0, 0.26, 0.055, 0.26, woodLt);
    // Corner timber shield posts framing a taller, visibly lit sentry gallery
    for (const [pu, pv] of [[-0.12, -0.12], [0.12, -0.12], [-0.12, 0.12], [0.12, 0.12]]) {
      f.box(s, pu, plazaY + 0.346, pv, 0.024, 0.068, 0.024, timber);
    }
    const rTop = pitchedRoof(f, -0.138, -0.138, 0.138, 0.138, plazaY + 0.414, 0.115, wc(P.thatch), {
      kind: 'hip',
      overhang: 0.02,
      trim: wood,
    });
    // Forward-mounted lookout signal fire-basket + corner sconce torches clearly visible below roof eave at night
    if (on) {
      f.cyl(f.b.e, 0, plazaY + 0.354, 0.125, 0.026, 0.016, rgb('#ffd970'), 6, 0.02, undefined, 2.78);
      f.cyl(f.b.e, 0, plazaY + 0.37, 0.125, 0.018, 0.032, rgb('#ff7220'), 6, 0.003, undefined, 3.68);
      for (const sgn of [-1, 1]) {
        f.box(f.b.e, sgn * 0.122, plazaY + 0.358, 0.128, 0.016, 0.018, 0.016, WARM_LAMP, { e: 2.72 });
      }
    }
    if (!boarded) {
      brazier(f, 0.2, 0.2, plazaY, 0.85, lit > 0);
      flagPole(f, 0, 0, rTop, 0.11, civCol);
    }
    detail(f, () => {
      propLadder(f, 0, 0.1, 0, 1, plazaY, plazaY + 0.29, wood, 0.012);
      for (let i = 0; i < 2; i++) f.box(s, -0.22, plazaY + i * 0.018, 0.02, 0.05, 0.017, 0.11 - i * 0.03, wc(i ? P.woodLight : P.wood));
      // Garrison stores in the yard: water barrels, supply crates and a torch post by the ladder
      barrels(f, -hu + 0.11, hv - 0.13, plazaY, 3, wc(P.wood));
      crateStack(f, hu - 0.13, -0.05, plazaY, wc(P.woodLight));
      stoneLantern(f, -0.17, hv - 0.12, plazaY, lit > 0 && !boarded, wc(P.limestone[2]));
      // Sharpened palisade stakes along rear and side perimeter
      for (let k = -2; k <= 2; k++) {
        f.cyl(s, k * 0.12, plazaY, -hv + 0.06, 0.012, 0.068, timber, 5, 0.002);
      }
    });
    return;
  }

  if (era >= 4) {
    // Modern Armored Concrete & Steel Observation Watchtower with grounded entrance vestibule & cool radar-cyan cabin
    const conc = wc(P.concrete[2]);
    f.cyl(s, 0, plazaY, 0, 0.22, 0.07, shade(conc, 0.88), 8, 0.17);
    f.cyl(s, 0, plazaY + 0.07, 0, 0.15, 0.34, conc, 8, 0.13);
    f.rbox(s, -0.046, 0.135, 0.046, 0.202, plazaY, 0.074, shade(conc, 0.92));
    archFace(f, s, 0, 0.202, 0, 1, 0, 0.032, plazaY, plazaY + 0.064, wc(P.steelDark), 0, 0.004);
    const cabY = plazaY + 0.41;
    // Cantilevered armored observation catwalk slab + steel safety rail posts
    f.rbox(s, -0.195, -0.195, 0.195, 0.195, cabY, 0.025, shade(conc, 0.92));
    // Pure-hue cool radar-cyan panoramic cabin glass (`3.26` — stays vivid all night!) + dark steel corner mullions
    f.rbox(on ? f.b.e : f.b.g, -0.155, -0.155, 0.155, 0.155, cabY + 0.025, 0.068, on ? rgb('#6eb8d4') : GLASS_DAY, on ? { e: 3.26 } : {});
    for (const [mu, mv] of [[-0.157, -0.157], [0.157, -0.157], [-0.157, 0.157], [0.157, 0.157]]) {
      f.box(m, mu, cabY + 0.025, mv, 0.014, 0.068, 0.014, P.steelDark);
    }
    f.rbox(s, -0.185, -0.185, 0.185, 0.185, cabY + 0.093, 0.02, P.steelDark);
    // Twin downward security floodlights under roof overhang (`2.72`)
    if (on) {
      for (const sgn of [-1, 1]) {
        f.box(f.b.e, sgn * 0.11, cabY + 0.084, 0.178, 0.036, 0.008, 0.012, WARM_LAMP, { e: 2.72 });
      }
    }
    // Rooftop surveillance radar pedestal + tilted dish + comms mast with steady ruby aviation beacon (`3.85`)
    f.cyl(m, -0.06, cabY + 0.113, -0.04, 0.012, 0.042, P.steel, 6);
    f.box(m, -0.06, cabY + 0.155, -0.04, 0.072, 0.024, 0.012, wc(P.white));
    f.cyl(m, 0.06, cabY + 0.113, 0.04, 0.007, 0.11, P.steelDark, 6, 0.003);
    if (on) {
      f.box(f.b.e, 0.06, cabY + 0.223, 0.04, 0.02, 0.02, 0.02, BEACON, { e: 3.85 });
    }
    detail(f, () => {
      // Catwalk safety handrail + sandbagged bunker entrance
      for (const sgn of [-1, 1]) {
        f.box(m, 0, cabY + 0.046, sgn * 0.19, 0.38, 0.005, 0.005, P.steel);
        f.box(m, sgn * 0.19, cabY + 0.046, 0, 0.005, 0.005, 0.38, P.steel);
      }
      for (const [du, y] of [[-0.036, 0], [0.036, 0], [0, 0.017]]) f.box(s, du, plazaY + y, 0.26, 0.066, 0.016, 0.03, wc(rgb('#a3906a')));
      // Guard post in the yard: striped barrier, a supply locker, fuel drums and the unit's sign
      barrels(f, -hu + 0.11, -0.04, plazaY, 3, wc(rgb('#5b6340')));
      crateStack(f, hu - 0.13, -0.1, plazaY, wc(rgb('#6d7448')));
      f.box(s, 0.19, plazaY, hv - 0.09, 0.012, 0.054, 0.012, wc(P.steelDark));
      for (let i = 0; i < 4; i++) f.box(s, 0.21 + i * 0.045, plazaY + 0.042, hv - 0.09, 0.045, 0.008, 0.008, wc(i % 2 ? P.white : P.red));
      signBoard(f, -0.21, hv - 0.1, 0, 1, -0.055, 0.055, plazaY + 0.03, plazaY + 0.066, wc(rgb('#3d4a36')), P.white, 4, 0.002);
      for (const d of [-0.044, 0.044]) f.box(s, -0.21 + d, plazaY, hv - 0.106, 0.008, 0.066, 0.008, wc(P.steelDark));
    });
    return;
  }

  // Medieval octagonal battered stone tower + grounded masonry vestibule + machicolations + hoarding + glowing torches
  const stone = wc(P.limestone[2]);
  const timber = wc(P.timber);
  f.cyl(s, 0, plazaY, 0, 0.22, 0.08, shade(stone, 0.9), 8, 0.17);
  f.cyl(s, 0, plazaY + 0.08, 0, 0.16, 0.34, stone, 8, 0.14);
  f.rbox(s, -0.046, 0.135, 0.046, 0.202, plazaY, 0.084, shade(stone, 0.92));
  archFace(f, s, 0, 0.202, 0, 1, 0, 0.032, plazaY, plazaY + 0.074, wc(P.door), 0, 0.004);
  // Machicolation stone collar & corbel brackets supporting the overhanging timber fighting gallery
  f.cyl(s, 0, plazaY + 0.378, 0, 0.155, 0.02, shade(stone, 0.94), 8, 0.175);
  for (const [cu, cv, su, sv] of [[0, 0.145, 0.04, 0.055], [0, -0.145, 0.04, 0.055], [0.145, 0, 0.055, 0.04], [-0.145, 0, 0.055, 0.04]]) {
    f.box(s, cu, plazaY + 0.385, cv, su, 0.035, sv, timber);
  }
  f.box(s, 0, plazaY + 0.42, 0, 0.31, 0.085, 0.31, timber);
  // Timber hoarding embrasure shutters & warm inner embrasure light slits on +v and +u faces
  for (const sgn of [-1, 1]) {
    f.box(s, sgn * 0.156, plazaY + 0.445, 0, 0.008, 0.036, 0.12, shade(timber, 0.8));
    f.box(s, 0, plazaY + 0.445, sgn * 0.156, 0.12, 0.036, 0.008, shade(timber, 0.8));
  }
  if (on) {
    f.box(f.b.e, 0, plazaY + 0.455, 0.161, 0.056, 0.016, 0.006, WARM_GLOW, { e: 2.42 });
    f.box(f.b.e, 0.161, plazaY + 0.455, 0, 0.006, 0.016, 0.056, WARM_GLOW, { e: 2.42 });
  }
  const rTop = pitchedRoof(f, -0.158, -0.158, 0.158, 0.158, plazaY + 0.505, 0.18, wc(SLATE_DEEP), {
    kind: 'hip',
    overhang: 0.02,
    trim: timber,
  });
  // Steady candlelit arrow slits (`2.48`) + visible lower gallery torches on +v and +u (`2.74`, clearing roof eave!)
  const slitCol = on ? WARM_GLOW : P.winDay;
  const slitBat = on ? f.b.e : s;
  f.box(slitBat, 0, plazaY + 0.24, 0.132, 0.024, 0.075, 0.036, slitCol, on ? { e: 2.48 } : {});
  f.box(slitBat, 0.132, plazaY + 0.24, 0, 0.036, 0.075, 0.024, slitCol, on ? { e: 2.48 } : {});
  if (on) {
    for (const sgn of [-1, 1]) {
      f.box(f.b.e, sgn * 0.12, plazaY + 0.452, 0.168, 0.016, 0.018, 0.016, WARM_LAMP, { e: 2.74 });
    }
    f.box(f.b.e, 0.168, plazaY + 0.452, 0, 0.016, 0.018, 0.016, WARM_LAMP, { e: 2.74 });
  }
  if (!boarded) {
    brazier(f, Math.min(0.22, hu - 0.12), Math.min(0.22, hv - 0.12), plazaY, 0.85, lit > 0);
    flagPole(f, 0, 0, rTop, 0.12, civCol);
  }
  detail(f, () => {
    propBarrel(f, -0.2, 0.17, plazaY, wc(P.wood));
    barrels(f, -hu + 0.1, -0.08, plazaY, 2, wc(P.wood));
    crateStack(f, hu - 0.11, -0.12, plazaY, wc(P.woodLight));
    for (const side of [-1, 1]) wallLantern(f, side * 0.075, 0.202, 0, 1, 0, plazaY + 0.052, lit > 0 && !boarded);
    signBoard(f, -0.2, hv - 0.1, 0, 1, -0.05, 0.05, plazaY + 0.035, plazaY + 0.07, wc(P.wood), P.white, 4, 0.002);
    for (const d of [-0.04, 0.04]) f.box(s, -0.2 + d, plazaY, hv - 0.106, 0.008, 0.07, 0.008, timber);
    for (const du of [-0.046, 0.046]) f.face(s, du, 0, 0, 1, -0.02, 0.02, plazaY + 0.43, plazaY + 0.49, civCol, 0, 0.162);
  });
}

export function buildCitadel(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 139 + lot.ty;

  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, wc(SLATE_DEEP), 0, 0.015);

  const isModern = era >= 4;
  const stone = wc(isModern ? P.concrete[2] : P.limestone[1]);
  const bR = Math.min(0.085, hu * 0.17, hv * 0.17);
  // Keep all bastions & turrets strictly inside [-hu + 0.03 .. hu - 0.03, -hv + 0.03 .. hv - 0.03]
  const bu0 = -hu + 0.035 + bR, bu1 = hu - 0.035 - bR;
  const bv0 = -hv + 0.035 + bR, bv1 = hv - 0.035 - bR;
  const wallH = 0.21;

  // Thick battered curtain walls with crenellated stone merlons, gatehouse bartizan turrets & warm lantern
  const on = lit > 0 && !boarded;
  const gateHW = Math.min(0.09, hu * 0.18);
  const wallTop = 0.015 + wallH;
  const merlonCol = shade(stone, 0.96);
  f.rbox(s, bu0, bv0 - 0.022, bu1, bv0 + 0.022, 0.015, wallH, stone);
  f.rbox(s, bu0 - 0.022, bv0, bu0 + 0.022, bv1, 0.015, wallH, stone);
  f.rbox(s, bu1 - 0.022, bv0, bu1 + 0.022, bv1, 0.015, wallH, stone);
  f.rbox(s, bu0, bv1 - 0.022, -gateHW, bv1 + 0.022, 0.015, wallH, stone);
  f.rbox(s, gateHW, bv1 - 0.022, bu1, bv1 + 0.022, 0.015, wallH, stone);
  // Battlement merlons marching along curtain walls
  const nMerl = Math.max(3, Math.round((bu1 - bu0) / 0.12));
  for (let i = 1; i < nMerl; i++) {
    const u = bu0 + (i / nMerl) * (bu1 - bu0);
    f.box(s, u, wallTop, bv0 - 0.014, 0.036, 0.026, 0.016, merlonCol);
    if (Math.abs(u) > gateHW + 0.04) f.box(s, u, wallTop, bv1 + 0.014, 0.036, 0.026, 0.016, merlonCol);
  }
  const nMerlV = Math.max(3, Math.round((bv1 - bv0) / 0.12));
  for (let i = 1; i < nMerlV; i++) {
    const v = bv0 + (i / nMerlV) * (bv1 - bv0);
    f.box(s, bu0 - 0.014, wallTop, v, 0.016, 0.026, 0.036, merlonCol);
    f.box(s, bu1 + 0.014, wallTop, v, 0.016, 0.026, 0.036, merlonCol);
  }
  // Gatehouse bridge lintel + twin flanking bartizan turrets + warm portcullis arch glow (medieval) or tactical cyan (modern)
  f.rbox(s, -gateHW, bv1 - 0.024, gateHW, bv1 + 0.024, 0.14, wallH - 0.125 + 0.038, shade(stone, 0.92));
  const medLitArch = on && !isModern;
  archFace(
    f,
    medLitArch ? f.b.e : s,
    0,
    bv1 + 0.024,
    0,
    1,
    0,
    gateHW * 0.72,
    0.015,
    0.14,
    medLitArch ? rgb('#e6a85c') : DARK_RECESS,
    medLitArch ? 2.4 : 0,
    0.004
  );
  if (on) {
    f.box(f.b.e, 0, 0.148, bv1 + 0.03, 0.024, 0.016, 0.014, isModern ? rgb('#78c8e8') : WARM_LAMP, { e: isModern ? 3.26 : 2.56 });
  }
  for (const sgn of [-1, 1]) {
    const tu = sgn * (gateHW + 0.022);
    f.cyl(s, tu, 0.015, bv1 + 0.012, 0.028, wallH + 0.055, shade(stone, 0.94), 8);
    if (!isModern) {
      f.cyl(s, tu, wallTop + 0.055, bv1 + 0.012, 0.034, 0.05, wc(SLATE_ROOF), 8, 0.002);
    } else {
      f.cyl(s, tu, wallTop + 0.055, bv1 + 0.012, 0.032, 0.014, wc(SLATE_DEEP), 8);
    }
    if (on) {
      f.box(f.b.e, tu, 0.16, bv1 + 0.042, 0.013, 0.036, 0.012, isModern ? rgb('#78c8e8') : WARM_GLOW, { e: isModern ? 3.26 : 2.48 });
    }
  }

  // 4 corner octagonal bastions with crenellated parapet collars + proud diagonal bastion torches / cool modern floodlights
  for (const [cu, cv] of [[bu0, bv0], [bu1, bv0], [bu0, bv1], [bu1, bv1]]) {
    f.cyl(s, cu, 0.015, cv, bR, 0.26, shade(stone, 0.94), 8);
    f.cyl(s, cu, 0.258, cv, bR * 1.09, 0.018, shade(stone, 0.88), 8);
    if (isModern) {
      f.cyl(s, cu, 0.276, cv, bR * 1.05, 0.024, wc(SLATE_DEEP), 8);
      if (on) f.box(f.b.e, cu, 0.301, cv, 0.022, 0.012, 0.022, rgb('#b8dcff'), { e: 3.3 });
    } else {
      f.cyl(s, cu, 0.276, cv, bR * 1.08, 0.095, wc(SLATE_ROOF), 8, 0.002);
      if (on) {
        const su = Math.sign(cu) || 1, sv = Math.sign(cv) || 1;
        f.box(f.b.e, cu + su * bR * 0.68, 0.242, cv + sv * bR * 0.68, 0.018, 0.02, 0.018, WARM_LAMP, { e: 2.7 });
      }
    }
  }

  // Central armored command keep (clears curtain walls & bastions)
  const kU0 = -Math.max(0.18, hu - 0.06 - bR * 2);
  const kU1 = -kU0;
  const kV0 = -Math.max(0.18, hv - 0.06 - bR * 2);
  const kV1 = -kV0;
  const kTop = windowedBlock(f, kU0, kV0, kU1, kV1, 0.015, 4, {
    wall: shade(stone, 1.04),
    trim: wc(P.limestone[3]),
    roof: wc(SLATE_DEEP),
    piers: true,
    parapet: isModern,
    lit,
    boarded,
  }, seed);

  if (isModern) {
    // Modern Command Citadel: armored rooftop communications radome + cool-cyan command slits + steady ruby beacon (`3.85`)
    const cmdW = Math.min(0.14, (kU1 - kU0) * 0.44);
    const cmdD = Math.min(0.14, (kV1 - kV0) * 0.44);
    f.box(s, 0, kTop, 0, cmdW, 0.036, cmdD, wc(P.concrete[2]));
    if (on) {
      f.face(f.b.e, 0, cmdD * 0.5, 0, 1, -cmdW * 0.36, cmdW * 0.36, kTop + 0.012, kTop + 0.026, rgb('#78c8e8'), 3.24, 0.003);
      f.face(f.b.e, cmdW * 0.5, 0, 1, 0, -cmdD * 0.36, cmdD * 0.36, kTop + 0.012, kTop + 0.026, rgb('#78c8e8'), 3.24, 0.003);
    }
    f.dome(s, -0.025, kTop + 0.036, -0.015, 0.052, wc(P.white), 10, 4, 0.9);
    f.cyl(m, 0.045, kTop + 0.036, 0.03, 0.01, 0.13, P.steelDark, 6);
    if (on) f.box(f.b.e, 0.045, kTop + 0.166, 0.03, 0.02, 0.02, 0.02, BEACON, { e: 3.85 });
    if (!boarded) flagPole(f, -0.045, 0.035, kTop + 0.036, 0.15, civCol);
  } else {
    // Historic Stone Keep: steep pitched slate roof + 4 corner bartizan keep pinnacles + golden finial & standard
    const kW = kU1 - kU0 - 0.02, kD = kV1 - kV0 - 0.02;
    f.hip(s, 0, kTop, 0, kW, kD, 0.11, wc(SLATE_ROOF));
    for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const pu = su * (kW * 0.44), pv = sv * (kD * 0.44);
      f.cyl(s, pu, kTop, pv, 0.024, 0.055, shade(stone, 0.96), 6);
      f.cyl(s, pu, kTop + 0.055, pv, 0.03, 0.055, wc(SLATE_ROOF), 6, 0.002);
    }
    if (on) f.box(f.b.e, 0, kTop + 0.11, 0, 0.022, 0.022, 0.022, WARM_LAMP, { e: 2.68 });
    if (!boarded) flagPole(f, 0, -0.01, kTop + 0.11, 0.15, civCol);
  }
  detail(f, () => {
    // Portcullis in the gate arch, regimental banners on the curtain wall and a pair of guns outside
    const gv = bv1 + 0.024;
    const bar = gateHW * 0.4;
    for (const du of [-bar, -bar / 3, bar / 3, bar]) f.face(m, du, gv, 0, 1, -0.003, 0.003, 0.015, 0.108, P.steel, 0, 0.007);
    for (const y of [0.05, 0.085]) f.face(m, 0, gv, 0, 1, -bar - 0.004, bar + 0.004, y, y + 0.005, P.steel, 0, 0.009);
    if (boarded) return;
    propBanners(f, gateHW + 0.055, bv1 + 0.022, 0.085, civCol, 0.004, 0.105);
    for (const side of [-1, 1]) {
      const gu = side * (gateHW + 0.13);
      f.box(s, gu, 0.015, hv - 0.065, 0.034, 0.018, 0.036, wc(P.timber));
      f.hcylV(m, hv - 0.082, hv - 0.034, gu, 0.042, 0.01, P.steelDark, 6);
    }
  });
}

export function buildSeaFort(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Ground cleanly at 0 on land tiles; extend below WATER_Y (-0.02) only when placed on water
  const onWater = isWaterTile(lot.t) || lot.t.elevation === 0;
  const baseBot = onWater ? -0.16 : 0;
  const deckY = 0.14;
  const rLimit = Math.min(hu, hv);
  const granite = wc(P.concrete[3]);

  // Battered octagonal granite breakwater + coping rim + fender pilings on water
  const bwR = rLimit - 0.05;
  const bwTopR = rLimit - 0.085;
  f.cyl(s, 0, baseBot, 0, bwR, deckY - baseBot, granite, 8, bwTopR);
  f.cyl(s, 0, deckY, 0, bwTopR + 0.005, 0.018, wc(P.limestone[2]), 8);
  if (onWater) {
    for (const [pu, pv] of [[-bwR + 0.02, 0.14], [bwR - 0.02, 0.14], [-bwR + 0.02, -0.14], [bwR - 0.02, -0.14]]) {
      timberPiling(f, pu, pv, deckY + 0.02, -0.2, 0.016, wc(P.timber));
    }
  } else {
    mooringBollard(f, -bwTopR * 0.65, bwTopR * 0.65, deckY + 0.018, 0.85);
    mooringBollard(f, bwTopR * 0.65, bwTopR * 0.65, deckY + 0.018, 0.85);
  }

  // Octagonal limestone casemate gun-deck + merlons
  const caseY = deckY + 0.018;
  const rCase = rLimit - 0.15;
  const caseH = 0.145;
  f.cyl(s, 0, caseY, 0, rCase, caseH, wc(P.limestone[1]), 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    f.box(s, Math.cos(a) * (rCase - 0.022), caseY + caseH, Math.sin(a) * (rCase - 0.022), 0.032, 0.026, 0.032, wc(P.limestone[2]));
  }

  // Properly oriented naval cannon barrels anchored directly into casemate walls (zero floating!)
  const gunY = caseY + 0.085;
  for (const sign of [-1, 1]) {
    f.box(s, 0, gunY - 0.006, sign * (rCase - 0.01), 0.048, 0.036, 0.022, DARK_RECESS);
    f.hcylV(m, sign * (rCase - 0.04), sign * (rCase + 0.042), 0, gunY, 0.013, P.steelDark, 8);
    f.box(s, sign * (rCase - 0.01), gunY - 0.006, 0, 0.022, 0.036, 0.048, DARK_RECESS);
    f.hcylU(m, sign * (rCase - 0.04), sign * (rCase + 0.042), 0, gunY, 0.013, P.steelDark, 8);
  }

  // Striped octagonal lighthouse tower with UNCONDITIONAL lantern housing (dome never floats!)
  const lhY = caseY + caseH;
  f.cyl(s, 0, lhY, 0, 0.11, 0.13, wc(P.white), 8, 0.095);
  f.cyl(s, 0, lhY + 0.13, 0, 0.095, 0.11, civCol, 8, 0.08);
  const galY = lhY + 0.24;
  f.cyl(m, 0, galY, 0, 0.096, 0.02, P.steelDark, 8);
  // Always emit glazed lantern & mullions so copper dome stays grounded when lit === 0 or boarded
  const isLit = !boarded && lit > 0;
  f.cyl(isLit ? f.b.e : f.b.g, 0, galY + 0.02, 0, 0.068, 0.065, isLit ? WARM_GLOW : GLASS_DAY, 8, 0.068, undefined, isLit ? 0.9 : 0);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    f.box(m, Math.cos(a) * 0.068, galY + 0.02, Math.sin(a) * 0.068, 0.01, 0.065, 0.01, P.steelDark);
  }
  f.dome(s, 0, galY + 0.085, 0, 0.085, wc(P.copper), 10, 3, 1.1);
  if (!boarded) flagPole(f, 0, 0, galY + 0.085 + 0.09, 0.09, civCol);
  detail(f, () => {
    // Gallery railing around the lantern, shot piles and powder kegs on the gun deck
    const ry = galY + 0.02;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      f.box(m, Math.cos(a) * 0.09, ry, Math.sin(a) * 0.09, 0.005, 0.026, 0.005, P.steelDark);
    }
    propHoop(f, 0, 0, ry + 0.026, 0.092, 0.005, P.steelDark, 8);
    if (boarded) return;
    const dr = (rCase + bwTopR) / 2;
    for (const [i, a] of [0.8, 2.36, 3.9].entries()) {
      const cu = Math.cos(a) * dr, cv = Math.sin(a) * dr;
      if (i === 1) {
        propBarrel(f, cu, cv, caseY, wc(P.wood));
      } else {
        for (const [du, y] of [[-0.009, 0], [0.009, 0], [0, 0.015]]) f.box(m, cu + du, caseY + y, cv, 0.016, 0.015, 0.016, P.steelDark);
      }
    }
  });
}

export function buildAmphitheater(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.limestone[2]),
    curb: wc(P.limestone[1]),
    h: 0.008,
    lamps: !boarded,
    lit: lit > 0,
  });

  const stone = wc(P.limestone[1]);
  const arenaR = Math.min(hu, hv) * 0.76;
  const centerV = hv * 0.08;

  // Sunken terracotta orchestra floor + inlaid marble center rosette medallion
  f.cyl(s, 0, plazaY, centerV, arenaR * 0.42, 0.008, wc(P.terracotta), 16);
  f.cyl(s, 0, plazaY + 0.008, centerV, arenaR * 0.21, 0.003, wc(P.marble[0]), 12);

  // Non-overlapping radial arc wedge tiers (zero coplanar/box interpenetration, zero degenerate tris)
  const segs = 12;
  const tiers = 3;
  const rBase = arenaR * 0.42;
  const rStep = (arenaR * 0.9 - rBase) / tiers;
  const tierHeights = [0.04, 0.085, 0.13];

  const pt = (r: number, a: number, y: number): V3 => [Math.cos(a) * r, y, centerV + Math.sin(a) * r];

  for (let tier = 0; tier < tiers; tier++) {
    const rIn = rBase + tier * rStep;
    const rOut = rIn + rStep;
    const yPrev = tier === 0 ? plazaY : plazaY + tierHeights[tier - 1];
    const yTop = plazaY + tierHeights[tier];
    const col = shade(stone, 1 - tier * 0.05);
    const riserCol = shade(col, 0.88);
    const sideCol = shade(col, 0.84);

    for (let i = 0; i < segs; i++) {
      const a0 = Math.PI + (i / segs) * Math.PI;
      const a1 = Math.PI + ((i + 1) / segs) * Math.PI;
      f.quad(s, pt(rIn, a0, yPrev), pt(rIn, a1, yPrev), pt(rIn, a1, yTop), pt(rIn, a0, yTop), riserCol);
      f.quad(s, pt(rOut, a0, yTop), pt(rIn, a0, yTop), pt(rIn, a1, yTop), pt(rOut, a1, yTop), col);
      if (tier === tiers - 1) {
        f.quad(s, pt(rOut, a1, plazaY), pt(rOut, a0, plazaY), pt(rOut, a0, yTop), pt(rOut, a1, yTop), riserCol);
      }
      if (i === 0) {
        f.quad(s, pt(rOut, a0, plazaY), pt(rIn, a0, plazaY), pt(rIn, a0, yTop), pt(rOut, a0, yTop), sideCol);
      }
      if (i === segs - 1) {
        f.quad(s, pt(rIn, a1, plazaY), pt(rOut, a1, plazaY), pt(rOut, a1, yTop), pt(rIn, a1, yTop), sideCol);
      }
    }
  }

  // Outer buttress pilasters + upper semicircular marble peristyle colonnade crowning the top cavea rim
  const outerR = rBase + tiers * rStep;
  const rimR = outerR - rStep * 0.35;
  const rimY = plazaY + tierHeights[2];
  const marble = wc(P.marble[0]);
  const on = lit > 0 && !boarded;
  for (let i = 1; i < 8; i++) {
    const a = Math.PI + (i / 8) * Math.PI;
    f.cyl(s, Math.cos(a) * outerR, plazaY, centerV + Math.sin(a) * outerR, 0.014, tierHeights[2], wc(P.limestone[2]), 6);
    // Upper peristyle marble column standing cleanly on the top seating gallery
    f.cyl(s, Math.cos(a) * rimR, rimY, centerV + Math.sin(a) * rimR, 0.011, 0.068, marble, 8);
    // Subtle warm finial lanterns crowning both ends of the semicircular marble peristyle at night
    if (on && (i === 1 || i === 7)) {
      const lu = Math.cos(a) * rimR, lv = centerV + Math.sin(a) * rimR;
      f.cyl(f.b.m, lu, rimY + 0.083, lv, 0.008, 0.012, wc(P.copperDark), 6);
      f.box(f.b.e, lu, rimY + 0.095, lv, 0.016, 0.016, 0.016, WARM_LAMP, { e: 2.66 });
    }
  }
  // Smooth continuous curved marble architrave ring via local polar quads (100% tangent & f.rot-invariant!)
  const archSegs = 12;
  const aStart = Math.PI + (1 / 8) * Math.PI;
  const aEnd = Math.PI + (7 / 8) * Math.PI;
  const arIn = rimR - 0.014, arOut = rimR + 0.014;
  const ay0 = rimY + 0.068, ay1 = rimY + 0.083;
  const archTop = shade(marble, 0.98), archSide = shade(marble, 0.9), archBot = shade(marble, 0.84);
  for (let i = 0; i < archSegs; i++) {
    const a0 = aStart + (i / archSegs) * (aEnd - aStart);
    const a1 = aStart + ((i + 1) / archSegs) * (aEnd - aStart);
    f.quad(s, pt(arOut, a0, ay1), pt(arIn, a0, ay1), pt(arIn, a1, ay1), pt(arOut, a1, ay1), archTop);
    f.quad(s, pt(arIn, a0, ay0), pt(arOut, a0, ay0), pt(arOut, a1, ay0), pt(arIn, a1, ay0), archBot);
    f.quad(s, pt(arIn, a0, ay0), pt(arIn, a1, ay0), pt(arIn, a1, ay1), pt(arIn, a0, ay1), archSide);
    f.quad(s, pt(arOut, a1, ay0), pt(arOut, a0, ay0), pt(arOut, a0, ay1), pt(arOut, a1, ay1), archSide);
    if (i === 0) f.quad(s, pt(arOut, a0, ay0), pt(arIn, a0, ay0), pt(arIn, a0, ay1), pt(arOut, a0, ay1), archSide);
    if (i === archSegs - 1) f.quad(s, pt(arIn, a1, ay0), pt(arOut, a1, ay0), pt(arOut, a1, ay1), pt(arIn, a1, ay1), archSide);
  }

  // Unburied skene backdrop wall + forward marble proscenium colonnade + warm stage footlights
  const skV0 = hv - 0.11, skV1 = hv - 0.05;
  const skHW = arenaR * 0.78;
  f.rbox(s, -skHW, skV0, skHW, skV1, plazaY, 0.16, stone);
  pitchedRoof(f, -skHW, skV0, skHW, skV1, plazaY + 0.16, 0.055, wc(era >= 4 ? P.copperDark : P.terracotta), {
    kind: 'gable',
    overhang: 0.012,
    trim: marble,
  });
  // Street-side arched entrance on skene +v face with warm recessed doorway lantern + orchestra stage arch
  archFace(f, s, 0, skV1, 0, 1, 0, 0.045, plazaY, plazaY + 0.1, wc(P.door), 0, 0.004);
  if (on) {
    archFace(f, f.b.e, 0, skV1, 0, 1, 0, 0.026, plazaY + 0.042, plazaY + 0.088, rgb('#ffdc98'), 2.38, 0.006);
    archFace(f, f.b.e, 0, skV0, 0, -1, 0, 0.034, plazaY + 0.01, plazaY + 0.095, rgb('#ffdc98'), 2.55, 0.004);
  }
  // Four marble proscenium columns cleanly in front of skene (orchestra side, zero overlap)
  for (let i = 0; i < 4; i++) {
    const cu = -skHW * 0.72 + (i / 3) * (skHW * 1.44);
    f.cyl(s, cu, plazaY, skV0 - 0.032, 0.013, 0.13, marble, 8);
  }
  f.rbox(s, -skHW * 0.82, skV0 - 0.048, skHW * 0.82, skV0 - 0.014, plazaY + 0.13, 0.024, marble);
  // Warm stage footlights illuminating the marble proscenium colonnade at night
  if (on) {
    for (const fu of [-skHW * 0.5, 0, skHW * 0.5]) {
      f.box(f.b.e, fu, plazaY + 0.008, skV0 - 0.054, 0.022, 0.01, 0.012, WARM_LAMP, { e: 2.66 });
    }
    brazier(f, 0, centerV, plazaY + 0.011, 0.85, true);
  }
  detail(f, () => {
    // Statues over the stage colonnade, gilded frieze medallion, radial stair risers, festival banners & Mediterranean hedges
    const mStat = wc(P.marble[1]);
    for (const du of [-skHW * 0.55, 0, skHW * 0.55]) {
      f.cyl(s, du, plazaY + 0.154, skV0 - 0.031, 0.011, 0.034, mStat, 5, 0.007);
      f.box(s, du, plazaY + 0.188, skV0 - 0.031, 0.012, 0.012, 0.012, mStat);
    }
    f.box(f.b.m, 0, plazaY + 0.138, skV0 - 0.049, skHW * 0.85, 0.008, 0.005, wc(P.gold));
    // Radial stone stair aisles ascending cleanly along each radius (local polar quads, 100% f.rot-invariant!)
    const stairCol = shade(marble, 0.94), stairSide = shade(marble, 0.86);
    for (const ang of [Math.PI * 1.25, Math.PI * 1.5, Math.PI * 1.75]) {
      for (let tier = 0; tier < tiers; tier++) {
        const sr0 = rBase + tier * rStep + 0.004;
        const sr1 = sr0 + rStep - 0.008;
        const da = 0.012 / ((sr0 + sr1) * 0.5);
        const a0 = ang - da, a1 = ang + da;
        const sy0 = plazaY + tierHeights[tier] + 0.001, sy1 = sy0 + 0.008;
        f.quad(s, pt(sr1, a0, sy1), pt(sr0, a0, sy1), pt(sr0, a1, sy1), pt(sr1, a1, sy1), stairCol);
        f.quad(s, pt(sr0, a0, sy0), pt(sr0, a1, sy0), pt(sr0, a1, sy1), pt(sr0, a0, sy1), stairSide);
        f.quad(s, pt(sr1, a1, sy0), pt(sr1, a0, sy0), pt(sr1, a0, sy1), pt(sr1, a1, sy1), stairSide);
        f.quad(s, pt(sr1, a0, sy0), pt(sr0, a0, sy0), pt(sr0, a0, sy1), pt(sr1, a0, sy1), stairSide);
        f.quad(s, pt(sr0, a1, sy0), pt(sr1, a1, sy0), pt(sr1, a1, sy1), pt(sr0, a1, sy1), stairSide);
      }
    }
    if (boarded) return;
    propBanners(f, skHW * 0.6, skV1, plazaY + 0.055, wc(P.red), 0.005, 0.09);
    for (const side of [-1, 1]) {
      f.cyl(s, side * 0.085, plazaY, hv - 0.032, 0.012, 0.032, wc(P.terracotta), 6, 0.009);
      f.box(s, side * (hu - 0.08), plazaY, -hv + 0.08, 0.06, 0.024, 0.06, wc(P.hedge));
    }
  });
}

export function buildMageTower(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Weathered slate & dark limestone arcane observatory (zero banned/indigo hexes!)
  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.limestone[3]),
    curb: wc(SLATE_DEEP),
    h: 0.01,
  });

  const slateDark = wc(SLATE_DEEP);
  const slate = wc(SLATE_ROOF);
  const stone = wc(P.limestone[2]);

  const isLit = !boarded && lit > 0;
  const gold = wc(P.gold);
  const copper = wc(P.copper);
  const tealOrb = rgb('#4ce4d4');

  // Stepped octagonal basalt plinth + lower sanctum with 3 flying buttresses & solid front Gothic portal bay
  f.cyl(s, 0, plazaY, 0, 0.255, 0.032, slateDark, 8, 0.235);
  const sancY = plazaY + 0.032;
  f.cyl(s, 0, sancY, 0, 0.21, 0.16, slate, 8, 0.18);
  for (const [bu, bv, su, sv] of [[0, -0.2, 0.034, 0.072], [0.2, 0, 0.072, 0.034], [-0.2, 0, 0.072, 0.034]]) {
    f.box(s, bu, sancY, bv, su, 0.145, sv, stone);
    f.cyl(m, bu * 1.06, sancY + 0.145, bv * 1.06, 0.016, 0.044, copper, 6, 0.002);
  }
  // Solid Gothic entrance portal bay wider than archFace (0.098 > 0.076) flanked by twin copper pinnacles
  f.box(s, 0, sancY, 0.2, 0.098, 0.14, 0.076, stone);
  for (const sgn of [-1, 1]) {
    f.cyl(m, sgn * 0.04, sancY + 0.14, 0.226, 0.012, 0.038, copper, 6, 0.002);
  }
  archFace(f, s, 0, 0.238, 0, 1, 0, 0.038, sancY, sancY + 0.11, wc(P.door), 0, 0.003);
  if (isLit) {
    archFace(f, f.b.e, 0, 0.238, 0, 1, 0, 0.022, sancY + 0.052, sancY + 0.1, WARM_GLOW, 2.52, 0.006);
  }

  // Corbelled observation gallery collar with burnished gold molding & 4 corner arcane spirelets
  const galY = sancY + 0.16;
  f.cyl(s, 0, galY, 0, 0.215, 0.024, stone, 8);
  f.cyl(m, 0, galY + 0.024, 0, 0.22, 0.008, gold, 8);
  for (const [su, sv] of [[-0.145, -0.145], [0.145, -0.145], [-0.145, 0.145], [0.145, 0.145]]) {
    f.cyl(s, su, galY + 0.032, sv, 0.016, 0.055, stone, 6);
    f.cyl(m, su, galY + 0.087, sv, 0.02, 0.048, copper, 6, 0.002);
  }

  // Upper tapered octagonal spire + proud full-height steady arcane lantern-lit lancet windows (`2.50`, clear of octagon vertices!)
  const spY = galY + 0.032;
  const spH = 0.35;
  f.cyl(s, 0, spY, 0, 0.165, spH, slateDark, 8, 0.12);
  const lancetCol = isLit ? WARM_GLOW : P.winDay;
  const lancetBat = isLit ? f.b.e : s;
  for (const [nu, nv] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
    f.box(
      lancetBat,
      nu * 0.138,
      spY + 0.05,
      nv * 0.138,
      nu === 0 ? 0.03 : 0.052,
      0.19,
      nv === 0 ? 0.03 : 0.052,
      lancetCol,
      isLit ? { e: 2.5 } : {}
    );
  }

  // Grounded gilded celestial armillary crown cradling blazing pure-hue astral turquoise-gold orb (`3.42` + `2.76` core!)
  const crownY = spY + spH;
  f.cyl(s, 0, crownY, 0, 0.138, 0.024, stone, 8);
  f.cyl(m, 0, crownY + 0.024, 0, 0.142, 0.006, gold, 8);
  const prongY = crownY + 0.03;
  for (const [pu, pv] of [[-0.088, 0], [0.088, 0], [0, -0.088], [0, 0.088]]) {
    f.box(m, pu, prongY, pv, 0.022, 0.125, 0.022, gold);
  }
  // Cross-cradle arms + gilded equatorial armillary hoop encircling the orb
  f.box(m, 0, prongY + 0.068, 0, 0.185, 0.014, 0.016, copper);
  f.box(m, 0, prongY + 0.068, 0, 0.016, 0.014, 0.185, copper);
  f.cyl(m, 0, prongY, 0, 0.015, 0.068, copper, 6);
  f.cyl(m, 0, prongY + 0.082, 0, 0.102, 0.01, gold, 12, 0.102);
  // Blazing pure-hue astral turquoise crystal orb + golden finial star atop the crown
  f.ellipsoid(
    isLit ? f.b.e : f.b.g,
    0,
    prongY + 0.092,
    0,
    0.054,
    0.068,
    0.054,
    isLit ? tealOrb : GLASS_DAY,
    10,
    6,
    isLit ? 3.42 : 0
  );
  if (isLit) {
    f.box(f.b.e, 0, prongY + 0.162, 0, 0.022, 0.022, 0.022, rgb('#ffe89a'), { e: 2.76 });
  }

  if (!boarded) {
    brazier(f, -0.24, 0.24, plazaY, 0.85, lit > 0);
    brazier(f, 0.24, 0.24, plazaY, 0.85, lit > 0);
  }
  detail(f, () => {
    // Glowing inlaid bronze-and-teal astrolabe rune ring + luminous grown teal crystal clusters
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * Math.PI * 2;
      const cu = Math.cos(a) * 0.32, cv = Math.sin(a) * 0.32;
      f.flat(isLit ? f.b.e : s, cu - 0.02, cv - 0.02, cu + 0.02, cv + 0.02, plazaY + 0.002, isLit ? rgb('#52d8c8') : wc(P.copperDark), isLit ? 3.22 : 0);
    }
    if (boarded) return;
    const crystal = isLit ? rgb('#5ae0d0') : wc(rgb('#5fb7ad'));
    const cBat = isLit ? f.b.e : m;
    for (const [du, dv, h] of [[0, 0, 0.088], [0.026, 0.012, 0.054], [-0.022, 0.018, 0.042]]) {
      f.cyl(cBat, -hu + 0.11 + du, plazaY, hv - 0.12 + dv, 0.016, h, crystal, 4, 0, undefined, isLit ? 3.18 : 0);
    }
  });
}

export function buildRuins(lot: Lot): void {
  const { f, hu, hv, r, lit } = lot;
  const s = f.b.s;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[3]), 0, 0.008);
  const stone = wc(P.limestone[3]);

  if (lot.t.ruinKind === 'archaeological_park') {
    const sandPath = wc(rgb('#c8b693'));
    const timber = wc(P.timber);
    const canopy = wc(rgb('#dfd2b5'));
    const postRope = wc(rgb('#a16207'));
    pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, wc(P.lawnDark), 0.008, 0.005);
    // Preserved L-wall & column remains with non-overlapping interpretive gravel paths
    pad(f, -0.07, -hv + 0.06, 0.07, hv - 0.06, sandPath, 0.013, 0.005);
    pad(f, -hu + 0.06, -0.07, -0.07, 0.07, sandPath, 0.013, 0.005);
    pad(f, 0.07, -0.07, hu - 0.06, 0.07, sandPath, 0.013, 0.005);
    f.rbox(s, -hu + 0.1, -hv + 0.1, -0.04, -hv + 0.19, 0.013, 0.125, stone);
    f.rbox(s, -hu + 0.1, -hv + 0.19, -hu + 0.19, -0.04, 0.013, 0.105, shade(stone, 0.94));
    f.cyl(s, 0.17, 0.013, -0.17, 0.034, 0.16, wc(P.limestone[1]), 8);
    // Shade awning & excavation viewing deck on +u/-v quadrant
    for (const [ax, az] of [[0.11, 0.11], [0.33, 0.11], [0.11, 0.31], [0.33, 0.31]] as const) {
      f.box(s, ax, 0.013, az, 0.016, 0.145, 0.016, timber);
    }
    f.box(s, 0.22, 0.158, 0.21, 0.26, 0.014, 0.24, canopy);
    // Interpretive placard lectern
    f.box(s, -0.14, 0.013, 0.16, 0.016, 0.055, 0.016, timber);
    f.box(s, -0.14, 0.068, 0.16, 0.072, 0.012, 0.046, wc(P.limestone[2]));
    // Post-and-rope stanchions framing the relic perimeter (non-overlapping rail ends)
    detail(f, () => {
      for (const [px, pz] of [[-0.28, 0.28], [-0.08, 0.28], [-0.28, 0.08]] as const) {
        f.box(s, px, 0.013, pz, 0.014, 0.042, 0.014, postRope);
      }
      f.box(s, -0.18, 0.046, 0.28, 0.186, 0.006, 0.006, canopy);
      f.box(s, -0.28, 0.046, 0.18, 0.006, 0.006, 0.186, canopy);
    });
    if (lit > 0) {
      f.box(f.b.e, -hu + 0.15, 0.018, -hv + 0.22, 0.022, 0.014, 0.022, WARM_LAMP, { e: 2.75 });
      f.box(f.b.e, 0.17, 0.018, -0.12, 0.022, 0.014, 0.022, WARM_LAMP, { e: 2.75 });
    }
    return;
  }

  if (lot.t.breached) {
    // Stepped broken rampart bastions + angled rubble + scorched lane + charred timber + embers
    f.rbox(s, -hu + 0.06, -0.1, -0.15, 0.1, 0.008, 0.21, stone);
    f.rbox(s, -hu + 0.06, -0.1, -0.22, 0.04, 0.218, 0.055, shade(stone, 0.92));
    f.rbox(s, 0.15, -0.1, hu - 0.06, 0.1, 0.008, 0.17, shade(stone, 0.9));
    f.box(s, -0.14, 0.008, 0.18, 0.07, 0.036, 0.05, shade(stone, 0.85), { rotY: 0.45 });
    f.box(s, 0.16, 0.008, -0.18, 0.06, 0.03, 0.045, shade(stone, 0.88), { rotY: -0.35 });
    f.rbox(s, -0.14, -hv + 0.04, 0.14, hv - 0.04, 0.008, 0.008, shade(P.asphalt, 0.55));
    f.hcylU(s, -0.12, 0.08, -0.06, 0.024, 0.016, shade(P.timber, 0.45), 6);
    f.box(f.b.e, -0.04, 0.016, 0.03, 0.055, 0.022, 0.055, rgb('#ff8a24'), { e: 1 });
    return;
  }

  if (lot.t.terrain === 'scorched' || lot.t.ruinKind === 'collapsed') {
    // Freshly burned-down building skeleton: 4-value contrast with PBR-safe (>=22% lum) albedos.
    const ashDark = rgb('#3f3a36');
    const ashLight = rgb('#8c857c');
    const sootWall = rgb('#4d443f');
    const rawBrick = rgb('#8c5342');
    const charTimber = rgb('#3a332f');
    pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, ashDark, 0.008, 0.006);
    // Offset pale wood-ash drift pad so the floor reads clearly in daylight & moonlight
    pad(f, -hu + 0.11, -hv + 0.11, hu - 0.13, hv - 0.12, ashLight, 0.014, 0.004);
    // Taller stepped corner shell + broken chimney/gable pier on back-left corner with notched window gap
    f.rbox(s, -hu + 0.06, -hv + 0.06, -hu + 0.16, -hv + 0.15, 0.014, 0.256, sootWall);
    f.rbox(s, -hu + 0.16, -hv + 0.06, -0.02, -hv + 0.14, 0.014, 0.166, sootWall);
    // Snapped lower course with exposed raw interior brick cap
    f.rbox(s, -0.02, -hv + 0.06, 0.14, -hv + 0.14, 0.014, 0.078, sootWall);
    f.rbox(s, -0.02, -hv + 0.06, 0.14, -hv + 0.14, 0.092, 0.014, rawBrick);
    // Left return wall with notched window sill gap
    f.rbox(s, -hu + 0.06, -hv + 0.15, -hu + 0.14, -0.02, 0.014, 0.076, sootWall);
    f.rbox(s, -hu + 0.06, -0.02, -hu + 0.14, 0.13, 0.014, 0.146, sootWall);
    f.rbox(s, -hu + 0.06, -0.02, -hu + 0.14, 0.13, 0.16, 0.014, rawBrick);
    // Opposite low shattered front-right corner stub
    f.rbox(s, 0.09, hv - 0.15, hu - 0.07, hv - 0.07, 0.014, 0.078, shade(rawBrick, 0.85));
    // Tiered central collapse rubble heap (soot base -> exposed brick slab -> pale ash chunks)
    f.box(s, 0.02, 0.018, 0.02, 0.25, 0.034, 0.23, sootWall, { rotY: 0.22 });
    f.box(s, -0.03, 0.052, -0.01, 0.16, 0.026, 0.15, rawBrick, { rotY: -0.38 });
    // Fallen charred roof beams at staggered non-coplanar heights
    f.hcylU(s, -0.19, 0.15, -0.04, 0.082, 0.015, charTimber, 6);
    f.hcylV(s, -0.14, 0.17, 0.08, 0.096, 0.014, shade(charTimber, 1.25), 6);
    detail(f, () => {
      for (let i = 0; i < 6; i++) {
        const cu = -0.25 + r(660 + i) * 0.5;
        const cv = -0.22 + r(665 + i) * 0.44;
        const col = i % 3 === 0 ? ashLight : i % 3 === 1 ? rawBrick : shade(sootWall, 1.1);
        f.box(s, cu, 0.018, cv, 0.044, 0.024, 0.034, col, { rotY: r(670 + i) * 1.8 });
      }
    });
    return;
  }

  // Stepped broken L-wall ashlar courses + stone lintel arch stub + fallen column drum + overgrown shrubs/tree
  f.rbox(s, -hu + 0.08, -hv + 0.08, hu - 0.14, -hv + 0.18, 0.008, 0.13, stone);
  f.rbox(s, -hu + 0.08, -hv + 0.08, -0.02, -hv + 0.18, 0.138, 0.075, shade(stone, 0.95));
  f.rbox(s, -hu + 0.08, -hv + 0.18, -hu + 0.18, 0.06, 0.008, 0.11, shade(stone, 0.92));
  // Broken pier + stone lintel beam
  f.rbox(s, -hu + 0.08, 0.06, -hu + 0.18, 0.15, 0.008, 0.16, shade(stone, 0.94));
  f.rbox(s, -hu + 0.07, -hv + 0.14, -hu + 0.19, 0.16, 0.168, 0.034, wc(P.limestone[2]));
  // Standing broken columns + fallen drum
  f.cyl(s, 0.15, 0.008, 0.14, 0.036, 0.17, wc(P.limestone[1]), 8);
  f.cyl(s, -0.07, 0.008, 0.16, 0.034, 0.095, wc(P.limestone[2]), 8);
  f.hcylU(s, 0.01, 0.14, 0.28, 0.008 + 0.03, 0.03, wc(P.limestone[2]), 8);
  // Grass and moss reclaiming the floor
  for (const [mu0, mv0, mu1, mv1] of [[-0.06, -0.14, 0.2, -0.03], [-0.3, 0.2, -0.04, 0.34], [0.2, 0.02, 0.34, 0.2]]) paint(f, mu0, mv0, mu1, mv1, 0.0105, wc(rgb('#8d9b5a')));
  // Mossy rubble & wild tree
  f.dome(s, -0.18, 0.008, 0.25, 0.042, P.hedge, 6, 2, 0.9);
  f.box(s, 0.24, 0.008, 0.26, 0.055, 0.026, 0.045, shade(stone, 0.86), { rotY: 0.4 });
  f.tree(0.18, -0.02, 0.52, r(3));
  detail(f, () => {
    // Excavation grid stakes & plank walkway once funded
    if (lot.t.excavated) {
      const stakeCol = wc(P.timber);
      for (const [sx, sz] of [[-0.24, -0.2], [0.24, -0.2], [-0.24, 0.22], [0.24, 0.22]] as const) {
        f.box(s, sx, 0.008, sz, 0.016, 0.068, 0.016, stakeCol);
      }
      f.box(s, 0, 0.012, 0.18, 0.42, 0.008, 0.048, shade(stakeCol, 1.15));
    }
    // Scattered fallen ashlar and weed tufts
    for (let i = 0; i < 3; i++) {
      const cu = -0.26 + r(640 + i) * 0.3, cv = -0.1 + i * 0.09;
      f.box(s, cu, 0.008, cv, 0.03, 0.018, 0.024, shade(stone, 0.9), { rotY: r(643 + i) * 1.5 });
    }
    for (let i = 0; i < 3; i++) f.cyl(s, 0.06 + r(646 + i) * 0.22, 0.008, 0.22 + i * 0.05, 0.016, 0.026, wc(P.hedge), 4, 0);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* AD6 civic alternative designs (docs/art-direction/ad6_civic_waterfront.md)                   */
/* Each keeps its type's identity cue (flag/clock, red bays, blue lamp, red cross, bell, dome,   */
/* sanctuary glow) and changes massing + palette, so repeats read as siblings, not clones.      */
/* ------------------------------------------------------------------------------------------ */

