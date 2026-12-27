/**
 * Diverse non-high-rise commercial, hospitality, and specialty industrial 3D builders.
 *
 * Art-directed for clear 360° silhouette differentiation, real-world architectural grounding
 * (Parisian bistro, Galleria Vittorio Emanuele II arcade, Galeries Lafayette flagship,
 * historic copper-kettle maltings brewery, honey-timber gambrel joinery mill, Victorian
 * north-light sawtooth textile mill, clean-tech fab campus), exact `materials3d.ts` emissive
 * schedule compliance, clean `detail()` / `farOnly()` LOD, and strict dark-lot zero-emissive.
 */
import { rgb, shade, type RGB } from '../geoKit.ts';
import {
  FLOOR_H,
  P,
  balconyRow,
  barrelRibV,
  bench,
  car,
  cargoCrates,
  chamferedBlock,
  chimneyStack,
  cornice,
  detail,
  farOnly,
  fence,
  flagPole,
  gambrelRoof,
  hvac,
  lampPost,
  lawn,
  mansard,
  pad,
  parapet,
  pick,
  pitchedRoof,
  plinth,
  shopfrontUnits,
  smokePuffs,
  stripedAwning,
  waterTank,
  weatherCol,
  windowRows,
  windowedBlock,
  type Lot,
} from './kit.ts';
import { archFace } from './heroKit.ts';
import { paint, signBoard, stripes } from './civicKit.ts';
import { lorry, propForklift, propHoop, propLadder, propPallet, propRail, propValve } from './industrial.ts';
import {
  back,
 
  bins,
  bladeSign,
  bollards,
  course,
  downpipe,
  drums,
  flowerBed,
  framedWindows,
  front,
  left,
  menuBoard,
  palletStack,
  pilasters,
  right,
  rollerDoor,
  roofDuct,
  roofVents,
  sacks,
  sideDoor,
  tub,
} from './tradeDressing.ts';

export type BusinessStructureType =
  | 'bistro'
  | 'grocer'
  | 'taproom'
  | 'cocktail_bar'
  | 'boutique_arcade'
  | 'department_store'
  | 'food_plant'
  | 'brewery'
  | 'furniture_mill'
  | 'textile_plant'
  | 'electronics_plant'
  | 'business_park'
  | 'showroom'
  | 'data_center'
  | 'logistics_hub'
  | 'pharma_lab'
  | 'auto_plant'
  | 'steel_mill'
  | 'semiconductor_fab';

/** Emits a steady warm mill/flagship clock dial without neon-band flicker (`e = 2.86` when lit). */
function steadyClockDial(
  f: Lot['f'],
  cu: number,
  cv: number,
  nu: number,
  nv: number,
  y: number,
  r: number,
  litOn: boolean
): void {
  const tu = nv, tv = -nu;
  const ringCol = rgb('#4a5058');
  const dialCol = litOn ? rgb('#f2ead8') : rgb('#d8d0c0');
  const handCol = rgb('#2b3038');
  // Backing rim
  f.face(f.b.s, cu, cv, nu, nv, -r * 1.12, r * 1.12, y - r * 1.12, y + r * 1.12, ringCol, 0, 0.005);
  // Illuminated dial face (steady warm band 2.86 when lit)
  f.face(litOn ? f.b.e : f.b.s, cu, cv, nu, nv, -r, r, y - r, y + r, dialCol, litOn ? 2.86 : 0, 0.0085);
  // Crisp hands offset cleanly proud of dial
  f.face(f.b.s, cu + tu * 0, cv + tv * 0, nu, nv, -r * 0.1, r * 0.1, y - r * 0.06, y + r * 0.68, handCol, 0, 0.0115);
  f.face(f.b.s, cu, cv, nu, nv, -r * 0.06, r * 0.56, y - r * 0.08, y + r * 0.08, handCol, 0, 0.0115);
}

// ============================================================================
// COMMERCIAL & HOSPITALITY (6 non-high-rise urban business types)
// ============================================================================

/**
 * 1. Street Bistro (`bistro`): Parisian corner café-bistro with mansard slate/terracotta roof,
 * smoking brick kitchen chimney, wrap-around glazed café bays, striped awning cleanly clear
 * of fascia, limestone trim, planter-framed terrace patio, scaled parasols & warm festoon lights.
 */
function buildBistro(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 73 + lot.ty * 31;

  // Ground sidewalk apron + distinct terrace deck (0.008 -> 0.012, zero overlap)
  pad(f, -hu * 0.95, -hv * 0.95, hu * 0.95, hv * 0.95, wc(rgb('#c9bda8')), 0, 0.008);
  const u0 = -hu * 0.88, u1 = hu * 0.88;
  const vBack = -hv * 0.86, vFront = hv * 0.18;
  f.rbox(f.b.s, -hu * 0.88, vFront + 0.02, hu * 0.88, hv * 0.88, 0.008, 0.004, wc(rgb('#b8a48b')), {
    top: wc(rgb('#c4b096')),
  });

  const wallPal = [rgb('#d9b388'), rgb('#c4684d'), rgb('#e4d6be'), rgb('#cf9166')];
  const awPal = [rgb('#9e2f2b'), rgb('#2f6b4f'), rgb('#2f5378'), rgb('#b8682c')];
  const wall = wc(pick(wallPal, lot.r(11)));
  const awA = wc(pick(awPal, lot.r(12)));
  const awB = wc(rgb('#f4ead5'));
  const trim = wc(rgb('#e6dcc8'));
  const iron = wc(rgb('#4b3d34'));
  const mansardCol = wc(lot.r(13) > 0.45 ? rgb('#4f5d6b') : rgb('#7a4a3d'));

  // Single limestone plinth + ground café hall
  const yBase = 0.008;
  const gH = FLOOR_H * 1.28;
  const pH = 0.032;
  plinth(f, u0, vBack, u1, vFront, yBase, pH, wc(rgb('#aba090')), 0.006);
  const wallY0 = yBase + pH;
  f.rbox(f.b.s, u0, vBack, u1, vFront, wallY0, gH, wall);

  // Wrap-around ground-floor café glazing (front shopfronts + side & rear warm café windows)
  shopfrontUnits(f, u0 + 0.02, u1 - 0.02, vFront, wallY0, gH, seed, {
    units: Math.max(2, Math.round((u1 - u0) / 0.34)),
    lit: activeLit,
    boarded,
    awnings: false,
    fasciaY: wallY0 + gH - 0.012,
  });
  for (const side of [1, 3] as const) {
    windowRows(f, u0, vBack, u1, vFront, side, [wallY0 + 0.02], seed + side * 17, {
      bays: Math.max(2, Math.round((vFront - vBack) / 0.24)),
      winH: gH * 0.56,
      wFrac: 0.68,
      lit: activeLit,
      warm: true,
      noFloors: true,
      col: rgb('#575049'),
      sill: trim,
    });
  }
  windowRows(f, u0, vBack, u1, vFront, 2, [wallY0 + 0.025], seed + 41, {
    bays: Math.max(2, Math.round((u1 - u0) / 0.32)),
    winH: gH * 0.46,
    wFrac: 0.56,
    lit: activeLit,
    warm: true,
    noFloors: true,
    col: rgb('#575049'),
    sill: trim,
  });

  // Belt cornice cleanly separating ground café & upper dining/living floor
  const beltTop = cornice(f, u0, vBack, u1, vFront, wallY0 + gH, trim, 0.014, 0.024);

  // Striped café awning seated clearly BELOW fascia (zero collision!)
  stripedAwning(f, 0, u0 + 0.03, u1 - 0.03, vFront, wallY0 + gH - 0.042, hv * 0.16, awA, awB, 0.02);

  // Framed illuminated bistro signboard cleanly ABOVE belt cornice
  const signW = Math.min(hu * 0.68, (u1 - u0) * 0.48);
  f.box(f.b.s, 0, beltTop + 0.004, vFront + 0.022, signW, 0.034, 0.012, awA);
  f.face(
    activeLit > 0 ? f.b.e : f.b.s,
    0,
    vFront + 0.028,
    0,
    1,
    -signW * 0.42,
    signW * 0.42,
    beltTop + 0.011,
    beltTop + 0.031,
    activeLit > 0 ? rgb('#ffe9b8') : rgb('#e8dcc6'),
    activeLit > 0 ? 2.9 : 0,
    0.002
  );

  // Upper floor(s) + wrought-iron balcony + Parisian mansard roof + smoking kitchen chimney
  const upperFloors = lot.level >= 3 ? 2 : 1;
  const yTop = windowedBlock(f, u0, vBack, u1, vFront, beltTop, upperFloors, {
    wall,
    trim,
    roof: mansardCol,
    lit: activeLit,
    boarded,
    bands: false,
    entrance: false,
    cornice: false,
    parapet: false,
    clutter: false,
    bayW: 0.17,
  }, seed + 9);
  balconyRow(f, u0 + 0.06, u1 - 0.06, vFront, beltTop + 0.006, 0.046, trim, iron, true, 0);
  const cTop = cornice(f, u0, vBack, u1, vFront, yTop, trim, 0.018, 0.022);
  const mTop = mansard(f, u0 + 0.01, vBack + 0.01, u1 - 0.01, vFront - 0.01, cTop + 0.003, 0.145, mansardCol, activeLit, seed + 19);
  chimneyStack(f, u0 + hu * 0.24, vBack + hv * 0.22, mTop - 0.02, 0.11, wc(rgb('#944c3b')), 0.042, activeLit > 0);

  // Core terracotta planter hedges framing the patio entry
  const hedge = wc(rgb('#47823a'));
  const terra = wc(rgb('#9e5a42'));
  for (const [pu0, pu1] of [
    [-hu * 0.86, -hu * 0.26],
    [hu * 0.26, hu * 0.86],
  ]) {
    f.rbox(f.b.s, pu0, hv * 0.80, pu1, hv * 0.88, 0.012, 0.028, terra);
    f.rbox(f.b.s, pu0 + 0.012, hv * 0.808, pu1 - 0.012, hv * 0.872, 0.04, 0.032, hedge);
  }

  // Sidewalk café patio: scaled tables, prominent parasols, warm festoon bulbs & iron fence
  const patV = (vFront + hv * 0.84) * 0.5;
  const spanU = hu * 1.32;
  detail(f, () => {
    fence(f, -hu * 0.88, vFront + 0.04, hu * 0.88, hv * 0.86, 0.042, wc(rgb('#464b52')), hu * 0.48, 0.012);
    const tableUs = hu >= 0.8 ? [-spanU * 0.38, -spanU * 0.13, spanU * 0.13, spanU * 0.38] : [-hu * 0.42, hu * 0.42];
    for (let i = 0; i < tableUs.length; i++) {
      const tu = tableUs[i];
      const tv = patV + (i % 2 === 0 ? 0.04 * hv : -0.05 * hv);
      f.cyl(f.b.m, tu, 0.012, tv, 0.008, 0.052, iron, 5);
      f.cyl(f.b.s, tu, 0.064, tv, 0.068, 0.008, wc(rgb('#f5f0e4')), 8);
      for (const side of [-1, 1]) {
        f.box(f.b.s, tu + side * 0.088, 0.012, tv, 0.028, 0.036, 0.028, iron);
      }
      if (i !== 2 || tableUs.length <= 2) {
        const pCol = i % 2 === 0 ? awA : wc(rgb('#d15b42'));
        f.cyl(f.b.m, tu, 0.072, tv, 0.005, 0.068, iron, 5);
        f.cyl(f.b.s, tu, 0.132, tv, 0.115, 0.036, pCol, 8, 0.014);
      }
    }
    // 4 corner string-light poles + 6 warm festoon globe bulbs
    for (const [lu, lv] of [
      [-hu * 0.82, vFront + 0.08],
      [hu * 0.82, vFront + 0.08],
      [-hu * 0.82, hv * 0.78],
      [hu * 0.82, hv * 0.78],
    ]) {
      f.cyl(f.b.m, lu, 0.012, lv, 0.007, 0.165, iron, 5);
    }
    const bulbBat = activeLit > 0 ? f.b.e : f.b.s;
    for (let i = 0; i < 6; i++) {
      const t = (i + 0.5) / 6;
      const bu = -hu * 0.78 + t * hu * 1.56;
      const bv = i % 2 === 0 ? patV - hv * 0.1 : patV + hv * 0.12;
      f.box(bulbBat, bu, 0.162, bv, 0.018, 0.018, 0.018, activeLit > 0 ? rgb('#ffd88a') : rgb('#d4ccb8'), {
        e: activeLit > 0 ? 2.9 : 0,
      });
    }
    // A-frame wooden sidewalk menu board + twin vintage lamps flanking patio gate
    menuBoard(f, -hu * 0.16, hv * 0.76, 0.012);
    if (!boarded) {
      lampPost(f, -hu * 0.24, hv * 0.84, 0.012, 0.145, activeLit > 0);
      lampPost(f, hu * 0.24, hv * 0.84, 0.012, 0.145, activeLit > 0);
    }
  });
  farOnly(f, () => {
    for (let i = 0; i < 3; i++) {
      const pu = -hu * 0.52 + i * hu * 0.52;
      f.cyl(f.b.s, pu, 0.125, patV, 0.115, 0.036, i % 2 === 0 ? awA : awB, 6, 0.014);
      if (activeLit > 0) {
        f.box(f.b.e, pu, 0.168, patV, 0.024, 0.024, 0.024, rgb('#ffd88a'), { e: 2.9 });
      }
    }
  });

  // What a café needs out of sight and on the corner: hanging sign, rainwater pipes, bins and a bread delivery.
  bladeSign(f, front(vFront), u1 - 0.022, beltTop + 0.04, awA, awB);
  downpipe(f, back(vBack), u0 + 0.014, yBase, beltTop, iron);
  downpipe(f, back(vBack), u1 - 0.014, yBase, beltTop, iron);
  if (!boarded) {
    bins(f, u0 + 0.05, -hv + 0.045, yBase, 2);
    palletStack(f, u1 - 0.07, -hv + 0.052, yBase, 1, wc(rgb('#d8a25a')));
  }
}

/**
 * 2. Corner Grocer (`grocer`): 2-storey neighborhood market shop with street-facing gable,
 * glowing attic market clock, wrap-around lit ground glazing on all 4 walls, emerald-and-cream
 * post-supported market stall canopy with hanging warm lanterns, and core colorful produce stands.
 */
function buildGrocer(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 89 + lot.ty * 43;

  pad(f, -hu * 0.95, -hv * 0.95, hu * 0.95, hv * 0.95, wc(rgb('#c7beae')), 0, 0.008);
  const u0 = -hu * 0.88, u1 = hu * 0.88;
  const v0 = -hv * 0.86, v1 = hv * 0.30;
  f.rbox(f.b.s, -hu * 0.88, v1 + 0.01, hu * 0.88, hv * 0.88, 0.008, 0.004, wc(rgb('#b6a791')), {
    top: wc(rgb('#bfb09a')),
  });

  const wallPal = [rgb('#c96747'), rgb('#e5d2aa'), rgb('#d99f62'), rgb('#87a67d')];
  const wall = wc(pick(wallPal, lot.r(14)));
  const creamTrim = wc(rgb('#efe5ce'));
  const emerald = wc(rgb('#2c7344'));
  const roofCol = wc(lot.r(15) > 0.45 ? rgb('#5b765b') : rgb('#a85c42'));

  const yBase = 0.008;
  const pH = 0.030;
  const gH = FLOOR_H * 1.24;
  plinth(f, u0, v0, u1, v1, yBase, pH, wc(rgb('#9f9688')), 0.006);
  const wallY0 = yBase + pH;
  f.rbox(f.b.s, u0, v0, u1, v1, wallY0, gH, wall);

  // Illuminated shopfronts on +v AND wrapped corner windows on +u, -u, -v (fixes pitch-black night!)
  shopfrontUnits(f, u0 + 0.03, u1 - 0.03, v1, wallY0, gH, seed, {
    units: 3,
    lit: activeLit,
    boarded,
    awnings: false,
    fasciaY: wallY0 + gH - 0.012,
  });
  for (const side of [1, 3] as const) {
    windowRows(f, u0, v0, u1, v1, side, [wallY0 + 0.02], seed + side * 19, {
      bays: Math.max(2, Math.round((v1 - v0) / 0.28)),
      winH: gH * 0.56,
      wFrac: 0.64,
      lit: activeLit,
      warm: true,
      noFloors: true,
      col: rgb('#52564e'),
      sill: creamTrim,
    });
  }
  windowRows(f, u0, v0, u1, v1, 2, [wallY0 + 0.025], seed + 53, {
    bays: 3,
    winH: gH * 0.46,
    wFrac: 0.52,
    lit: activeLit,
    warm: true,
    noFloors: true,
    col: rgb('#52564e'),
    sill: creamTrim,
  });

  const beltTop = cornice(f, u0, v0, u1, v1, wallY0 + gH, creamTrim, 0.015, 0.024);

  // Illuminated Market Signboard cleanly ABOVE belt cornice
  const signW = Math.min(hu * 1.12, (u1 - u0) * 0.72);
  f.box(f.b.s, 0, beltTop + 0.006, v1 + 0.022, signW, 0.046, 0.014, emerald);
  f.face(
    activeLit > 0 ? f.b.e : f.b.s,
    0,
    v1 + 0.029,
    0,
    1,
    -signW * 0.44,
    signW * 0.44,
    beltTop + 0.015,
    beltTop + 0.042,
    activeLit > 0 ? rgb('#fff0c8') : creamTrim,
    activeLit > 0 ? 2.92 : 0,
    0.002
  );

  // Upper residential/loft storey(s) + front-facing street gable + glowing gable market clock
  const upperFloors = lot.level >= 3 ? 2 : 1;
  const yTop = windowedBlock(f, u0, v0, u1, v1, beltTop, upperFloors, {
    wall,
    trim: creamTrim,
    roof: roofCol,
    lit: activeLit,
    boarded,
    bands: false,
    entrance: false,
    cornice: false,
    parapet: false,
    clutter: false,
    bayW: 0.17,
  }, seed + 17);
  const cTop = cornice(f, u0, v0, u1, v1, yTop, creamTrim, 0.016, 0.022);
  pitchedRoof(f, u0, v0, u1, v1, cTop + 0.004, 0.2, roofCol, {
    kind: 'gable',
    ridgeU: false,
    trim: creamTrim,
    gableWall: wall,
    overhang: 0.022,
    chimney: true,
    lit: activeLit,
    seed: seed + 23,
  });
  steadyClockDial(f, 0, v1 + 0.006, 0, 1, cTop + 0.09, 0.048, activeLit > 0);

  // Supported emerald-and-cream market canopy + 3 hanging warm market lanterns
  const canDepth = hv * 0.26;
  const canY = wallY0 + gH - 0.04;
  stripedAwning(f, 0, u0 + 0.02, u1 - 0.02, v1, canY, canDepth, emerald, creamTrim, 0.02);
  for (const pu of [u0 + 0.04, -hu * 0.28, hu * 0.28, u1 - 0.04]) {
    f.box(f.b.s, pu, 0.012, v1 + canDepth - 0.01, 0.014, canY - 0.032, 0.014, creamTrim);
  }
  const lanternBat = activeLit > 0 ? f.b.e : f.b.s;
  for (const lu of [-hu * 0.5, 0, hu * 0.5]) {
    f.box(lanternBat, lu, canY - 0.036, v1 + canDepth * 0.55, 0.022, 0.022, 0.022, activeLit > 0 ? rgb('#ffe29c') : creamTrim, {
      e: activeLit > 0 ? 2.9 : 0,
    });
  }

  // CORE colorful tiered wooden produce stands flanking front entry (stays colorful at wide LOD!)
  const produceCols = [rgb('#d64541'), rgb('#eb8c23'), rgb('#4ba84b'), rgb('#e5c23b')];
  for (const side of [-1, 1]) {
    const su = side * hu * 0.52;
    const sv = v1 + hv * 0.18;
    const sw = hu * 0.48, sd = hv * 0.16;
    f.box(f.b.s, su, 0.012, sv, sw, 0.045, sd, wc(P.woodLight));
    f.box(f.b.s, su, 0.057, sv - sd * 0.22, sw * 0.94, 0.028, sd * 0.48, wc(P.wood));
    for (let b = 0; b < 4; b++) {
      const bx = su - sw * 0.36 + b * (sw * 0.24);
      const col = wc(produceCols[(b + (side > 0 ? 2 : 0)) % produceCols.length]);
      f.box(f.b.s, bx, 0.057, sv + sd * 0.2, sw * 0.21, 0.018, sd * 0.4, col);
      f.box(f.b.s, bx, 0.085, sv - sd * 0.22, sw * 0.2, 0.018, sd * 0.36, wc(produceCols[(b + 1) % produceCols.length]));
    }
  }

  detail(f, () => {
    for (const side of [-1, 1]) {
      f.cyl(f.b.s, side * hu * 0.18, 0.012, v1 + 0.04, 0.026, 0.028, wc(rgb('#9e5a42')), 6);
      f.cyl(f.b.s, side * hu * 0.18, 0.04, v1 + 0.04, 0.03, 0.024, wc(rgb('#47823a')), 6, 0.012);
    }
    cargoCrates(f, u1 + 0.02, -hv * 0.15, 0.008, seed + 5, { scale: 0.85 });
    if (!boarded) lampPost(f, -hu * 0.86, hv * 0.84, 0.012, 0.145, activeLit > 0);
  });

  // Hanging fruit sign, offers board, sacks of produce and the back-of-shop delivery corner.
  bladeSign(f, right(u1, v1 - 0.03), 0, beltTop + 0.04, emerald, creamTrim);
  downpipe(f, back(v0), u0 + 0.014, yBase, beltTop);
  downpipe(f, back(v0), u1 - 0.014, yBase, beltTop);
  if (!boarded) {
    menuBoard(f, -hu * 0.08, hv * 0.82, 0.012, emerald);
    bins(f, u0 + 0.06, -hv + 0.045, yBase, 2);
    palletStack(f, hu * 0.3, -hv + 0.052, yBase, 2, wc(rgb('#c49658')));
    sacks(f, u0 - 0.026, -hv * 0.2, yBase, 2, wc(rgb('#c8a86e')));
  }
}

/**
 * 3. Craft Taproom (`taproom`): Heritage brick-and-limestone brewpub with dormered gable roof,
 * copper ridge vent cupola, smoking chimney, gleaming copper brew kettles piped directly into
 * the brewhouse wall with backlit viewing glazing, framed oak tavern sign + gooseneck lamps,
 * and a cedar beer-garden pergola with picnic tables & warm festoons.
 */
function buildTaproom(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty * 53;

  // Ground courtyard, concrete kettle pad (0.024), and cedar beer-garden deck (0.018)
  pad(f, -hu * 0.95, -hv * 0.95, hu * 0.95, hv * 0.95, wc(rgb('#b2a38b')), 0, 0.008);
  const u0 = -hu * 0.88, u1 = hu * 0.36;
  const v0 = -hv * 0.84, v1 = hv * 0.38;
  f.rbox(f.b.s, u1 + 0.04, -hv * 0.78, hu * 0.90, hv * 0.12, 0.008, 0.016, wc(P.concrete[1]));
  f.rbox(f.b.s, u1 + 0.04, hv * 0.18, hu * 0.88, hv * 0.86, 0.008, 0.010, wc(rgb('#9c7852')), {
    top: wc(rgb('#aa855d')),
  });

  const brick = wc(pick([rgb('#a84c38'), rgb('#994333'), rgb('#b35940')], lot.r(18)));
  const limestone = wc(rgb('#dcd0b8'));
  const timber = wc(rgb('#5c3f2c'));
  const slate = wc(rgb('#4f5d6b'));
  const copper = wc(rgb('#d48248'));
  const brass = wc(rgb('#e2b45a'));

  const yBase = 0.008;
  const floors = lot.level >= 3 ? 3 : 2;
  const yTop = windowedBlock(f, u0, v0, u1, v1, yBase, floors, {
    wall: brick,
    trim: limestone,
    roof: slate,
    lit: activeLit,
    boarded,
    shop: true,
    awning: null,
    entrance: false,
    piers: true,
    bands: true,
    cornice: false,
    parapet: false,
    clutter: false,
    bayW: 0.18,
  }, seed);

  // Backlit brewhouse viewing window on +u facing the copper kettles
  const gH = FLOOR_H * 1.45;
  f.face(
    activeLit > 0 ? f.b.e : f.b.g,
    u1,
    -hv * 0.32,
    1,
    0,
    -hv * 0.36,
    hv * 0.36,
    yBase + 0.045,
    yBase + gH - 0.04,
    activeLit > 0 ? rgb('#575049') : rgb('#4b5d68'),
    activeLit > 0 ? 2.86 : 0,
    0.007
  );

  const cTop = cornice(f, u0, v0, u1, v1, yTop, limestone, 0.018, 0.022);
  pitchedRoof(f, u0, v0, u1, v1, cTop + 0.004, 0.19, slate, {
    kind: 'gable',
    trim: limestone,
    gableWall: shade(brick, 0.95),
    overhang: 0.022,
    dormers: 2,
    lit: activeLit,
    seed: seed + 7,
  });

  // Copper ridge vent cupola + smoking brick pub chimney
  const cupU = (u0 + u1) * 0.5 + 0.1 * hu;
  const cupV = (v0 + v1) * 0.5;
  f.box(f.b.s, cupU, cTop + 0.15, cupV, 0.11, 0.075, 0.11, timber);
  f.cyl(f.b.m, cupU, cTop + 0.225, cupV, 0.082, 0.072, copper, 8, 0.008);
  chimneyStack(f, u0 + hu * 0.2, v0 + hv * 0.2, cTop + 0.12, 0.13, brick, 0.042, activeLit > 0);

  // Timber pub awning + tasteful framed oak tavern sign with steady warm lamps & lettering
  const awnY = yBase + gH - 0.036;
  stripedAwning(f, 0, u0 + 0.03, u1 - 0.03, v1, awnY, hv * 0.18, timber, wc(rgb('#785239')), 0.02);
  const sW = (u1 - u0) * 0.62;
  const sCu = (u0 + u1) * 0.5;
  f.box(f.b.s, sCu, yBase + gH + 0.01, v1 + 0.020, sW, 0.046, 0.014, wc(rgb('#3b2d24')));
  f.box(f.b.m, sCu, yBase + gH + 0.014, v1 + 0.024, sW * 0.92, 0.038, 0.008, wc(rgb('#524234')));
  f.face(
    activeLit > 0 ? f.b.e : f.b.s,
    sCu,
    v1 + 0.030,
    0,
    1,
    -sW * 0.38,
    sW * 0.38,
    yBase + gH + 0.022,
    yBase + gH + 0.042,
    activeLit > 0 ? rgb('#ffe29c') : brass,
    activeLit > 0 ? 2.94 : 0,
    0.002
  );
  // Twin warm gooseneck lamps above sign + projecting corner wrought-iron pub sign bracket
  const lampBat = activeLit > 0 ? f.b.e : f.b.s;
  for (const gl of [-sW * 0.28, sW * 0.28]) {
    f.box(lampBat, sCu + gl, yBase + gH + 0.058, v1 + 0.032, 0.016, 0.012, 0.016, activeLit > 0 ? rgb('#ffd88a') : brass, {
      e: activeLit > 0 ? 2.9 : 0,
    });
  }
  f.box(f.b.m, u1 + 0.04, yBase + gH + 0.02, v1 - 0.04, 0.08, 0.008, 0.008, timber);
  f.box(f.b.s, u1 + 0.055, yBase + gH - 0.032, v1 - 0.04, 0.052, 0.048, 0.012, brass);

  // Twin copper brew kettles seated on concrete pad & piped directly into brewhouse wall
  const tankU = u1 + (hu * 0.90 - u1) * 0.52;
  const tr = Math.min(0.12, (hu * 0.90 - u1) * 0.42);
  const tvs = [-hv * 0.52, -hv * 0.14];
  for (const tv of tvs) {
    f.cyl(f.b.m, tankU, 0.024, tv, tr, 0.34, copper, 10);
    f.cyl(f.b.m, tankU, 0.364, tv, tr, 0.075, shade(copper, 1.08), 10, tr * 0.24);
    f.cyl(f.b.m, tankU, 0.18, tv, tr + 0.006, 0.016, brass, 10);
    f.hcylU(f.b.m, u1 - 0.02, tankU, tv, 0.28, 0.022, copper, 8);
    // Warm kettle uplight sconce at base
    f.box(lampBat, tankU - tr * 0.4, 0.024, tv + tr + 0.016, 0.024, 0.022, 0.024, activeLit > 0 ? rgb('#ffd282') : rgb('#6e685e'), {
      e: activeLit > 0 ? 2.92 : 0,
    });
  }
  f.hcylV(f.b.m, tankU, tvs[0], tvs[1], 0.31, 0.018, copper, 8);

  // Core cedar beer-garden pergola + low timber enclosure
  const pgU0 = u1 + 0.08, pgU1 = hu * 0.84;
  const pgV0 = hv * 0.22, pgV1 = hv * 0.82;
  for (const [pu, pv] of [
    [pgU0, pgV0],
    [pgU1, pgV0],
    [pgU0, pgV1],
    [pgU1, pgV1],
  ]) {
    f.box(f.b.s, pu, 0.018, pv, 0.018, 0.145, 0.018, timber);
  }
  f.rbox(f.b.s, pgU0 - 0.015, pgV0 - 0.015, pgU1 + 0.015, pgV0 + 0.015, 0.163, 0.016, timber);
  f.rbox(f.b.s, pgU0 - 0.015, pgV1 - 0.015, pgU1 + 0.015, pgV1 + 0.015, 0.163, 0.016, timber);
  f.rbox(f.b.s, pgU0 - 0.015, pgV0, pgU0 + 0.015, pgV1, 0.168, 0.012, timber);
  f.rbox(f.b.s, pgU1 - 0.015, pgV0, pgU1 + 0.015, pgV1, 0.168, 0.012, timber);

  detail(f, () => {
    fence(f, u1 + 0.04, hv * 0.18, hu * 0.88, hv * 0.86, 0.036, timber, (hu * 0.84 - u1) * 0.5, 0.018);
    // 3 full-scale picnic tables (2 under beer-garden pergola, 1 on front-left patio)
    const pic = (pu: number, pv: number, py: number) => {
      f.box(f.b.s, pu, py + 0.036, pv, 0.14, 0.01, 0.075, wc(P.woodLight));
      f.box(f.b.s, pu, py + 0.018, pv - 0.056, 0.135, 0.008, 0.024, wc(P.wood));
      f.box(f.b.s, pu, py + 0.018, pv + 0.056, 0.135, 0.008, 0.024, wc(P.wood));
      for (const du of [-0.048, 0.048]) f.box(f.b.s, pu + du, py, pv, 0.014, 0.036, 0.064, timber);
    };
    const pgMidU = (pgU0 + pgU1) * 0.5;
    pic(pgMidU, hv * 0.4, 0.018);
    pic(pgMidU, hv * 0.68, 0.018);
    pic(-hu * 0.42, hv * 0.68, 0.008);
    // 4 warm festoon string bulbs under pergola
    for (const [bu, bv] of [
      [pgU0 + 0.08, hv * 0.36],
      [pgU1 - 0.08, hv * 0.36],
      [pgU0 + 0.08, hv * 0.68],
      [pgU1 - 0.08, hv * 0.68],
    ]) {
      f.box(lampBat, bu, 0.152, bv, 0.02, 0.02, 0.02, activeLit > 0 ? rgb('#ffd980') : rgb('#d4ccb8'), {
        e: activeLit > 0 ? 2.92 : 0,
      });
    }
    // Oak barrel keg cluster & hop-vine planter
    for (let i = 0; i < 3; i++) {
      f.cyl(f.b.s, -hu * 0.76 + i * 0.068, 0.008, hv * 0.64, 0.032, 0.064, wc(rgb('#784c2b')), 8);
    }
    if (!boarded) {
      lampPost(f, -hu * 0.84, hv * 0.84, 0.008, 0.14, activeLit > 0);
      lampPost(f, hu * 0.84, hv * 0.84, 0.018, 0.14, activeLit > 0);
    }
  });
  farOnly(f, () => {
    if (activeLit > 0) {
      f.box(f.b.e, (pgU0 + pgU1) * 0.5, 0.17, hv * 0.52, 0.032, 0.028, 0.032, rgb('#ffd980'), { e: 2.92 });
    }
  });

  // Today's taps on a board, the cellar delivery door and empties stacked behind.
  sideDoor(f, left(u0, -hv * 0.18), 0, yBase, timber, { canopy: copper });
  downpipe(f, back(v0), u0 + 0.014, yBase, cTop);
  if (!boarded) {
    menuBoard(f, -hu * 0.1, hv * 0.8, 0.008);
    drums(f, u0 + 0.05, -hv + 0.05, yBase, 3, wc(rgb('#8c5c34')));
    bins(f, u1 - 0.08, -hv + 0.045, yBase, 2);
  }
}

/**
 * 4. Cocktail Lounge (`cocktail_bar`): Art Deco chamfered mid-rise lounge (`office: false`!),
 * champagne limestone trim (killing mustard wasp look), velvet carpet forecourt, bronze theater
 * marquee with pure-hue electric neon (`e = 3.92`), vertical neon blade sign ABOVE marquee, and
 * an illuminated rooftop sky-lounge with teak deck, zinc-roofed sky-bar, glowing central firepit,
 * evergreen planters, and bronze string-lit pergola.
 */
function buildCocktailBar(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 101 + lot.ty * 59;

  // Terrazzo plaza + velvet entrance carpet (0.008 -> 0.012)
  pad(f, -hu * 0.96, -hv * 0.96, hu * 0.96, hv * 0.96, wc(rgb('#7a746c')), 0, 0.008);
  const u0 = -hu * 0.86, u1 = hu * 0.86;
  const v0 = -hv * 0.84, v1 = hv * 0.66;
  f.rbox(f.b.s, -hu * 0.18, v1, hu * 0.18, hv * 0.94, 0.008, 0.004, wc(rgb('#9c3b46')));

  const wall = wc(pick([rgb('#6e4047'), rgb('#565066'), rgb('#7d4c41')], lot.r(21)));
  const champagne = wc(rgb('#d9cbb0'));
  const brass = wc(rgb('#b89452'));
  const bronze = wc(rgb('#463c36'));
  const neonCol = pick([rgb('#ff4b8b'), rgb('#38e8d6'), rgb('#ffb84d')], lot.r(22));
  const loungeLit = activeLit > 0 ? Math.min(0.95, activeLit + 0.15) : 0;

  // Art Deco chamfered 3-storey lounge block (office: false -> warm golden lively windows!)
  const floors = lot.level >= 3 ? 4 : 3;
  const yTop = chamferedBlock(f, u0, v0, u1, v1, 0.008, floors, Math.min(0.14, hu * 0.18), {
    wall,
    trim: champagne,
    roof: wc(rgb('#5a5452')),
    lit: loungeLit,
    boarded,
    shop: true,
    office: false,
    entrance: false,
    cornice: true,
    parapet: false,
    clutter: false,
    bayW: 0.16,
  }, seed);

  // Stepped Art Deco champagne parapet + raised front pediment crest
  parapet(f, u0 + 0.06, v0 + 0.06, u1 - 0.06, v1 - 0.06, yTop, 0.036, 0.026, champagne);
  f.rbox(f.b.s, -hu * 0.36, v1 - 0.09, hu * 0.36, v1 - 0.04, yTop + 0.036, 0.075, champagne);
  f.rbox(f.b.m, -hu * 0.24, v1 - 0.088, hu * 0.24, v1 - 0.038, yTop + 0.085, 0.028, brass);

  // Flat Art Deco Theater Marquee + glowing under-soffit + pure-hue electric neon ribbon (3.92)
  const gH = FLOOR_H * 1.48;
  const mqY = 0.008 + gH * 0.96;
  const mqDepth = hv * 0.22;
  f.rbox(f.b.m, -hu * 0.38, v1, hu * 0.38, v1 + mqDepth, mqY, 0.042, bronze, { top: champagne });
  f.flat(
    activeLit > 0 ? f.b.e : f.b.s,
    -hu * 0.35,
    v1 + 0.01,
    hu * 0.35,
    v1 + mqDepth - 0.01,
    mqY - 0.003,
    activeLit > 0 ? rgb('#ffe29c') : champagne,
    activeLit > 0 ? 2.94 : 0
  );
  f.face(
    activeLit > 0 ? f.b.e : f.b.m,
    0,
    v1 + mqDepth + 0.003,
    0,
    1,
    -hu * 0.34,
    hu * 0.34,
    mqY + 0.011,
    mqY + 0.031,
    activeLit > 0 ? neonCol : brass,
    activeLit > 0 ? 3.92 : 0,
    0.002
  );

  // Vertical Neon Blade Sign cleanly ABOVE marquee (zero collision, readable from both rotations!)
  const bU = u1 - 0.05;
  const bV = v1 + 0.05;
  const bY0 = mqY + 0.08;
  const bY1 = yTop - 0.03;
  if (bY1 > bY0 + 0.06) {
    f.box(f.b.m, bU, bY0, bV, 0.018, bY1 - bY0, 0.075, bronze);
    const nBat = activeLit > 0 ? f.b.e : f.b.m;
    const nE = activeLit > 0 ? 3.92 : 0;
    f.face(nBat, bU + 0.011, bV, 1, 0, -0.022, 0.022, bY0 + 0.02, bY1 - 0.02, activeLit > 0 ? neonCol : brass, nE, 0.002);
    f.face(nBat, bU - 0.011, bV, -1, 0, -0.022, 0.022, bY0 + 0.02, bY1 - 0.02, activeLit > 0 ? neonCol : brass, nE, 0.002);
  }

  // 5th Facade: Illuminated Rooftop Sky-Lounge (teak deck, zinc sky-bar, glowing firepit, planters, pergola)
  const deckY = yTop + 0.012;
  f.rbox(f.b.s, u0 + 0.09, v0 + 0.09, u1 - 0.09, v1 - 0.09, yTop + 0.004, 0.008, wc(rgb('#8a6949')));
  // Back-left Sky-Bar Pavilion with dark zinc flat roof + backlit bottle-wall
  const sbU0 = -hu * 0.62, sbU1 = hu * 0.16, sbV0 = -hv * 0.60, sbV1 = -hv * 0.08;
  f.rbox(f.b.s, sbU0, sbV0, sbU1, sbV1, deckY, 0.135, wall);
  f.rbox(f.b.s, sbU0 - 0.018, sbV0 - 0.018, sbU1 + 0.018, sbV1 + 0.018, deckY + 0.135, 0.02, wc(rgb('#4c545e')), {
    top: champagne,
  });
  f.rbox(f.b.s, sbU0 + 0.04, sbV1, sbU1 - 0.04, sbV1 + 0.048, deckY, 0.042, wc(rgb('#eae4d8')));
  f.face(
    activeLit > 0 ? f.b.e : f.b.s,
    (sbU0 + sbU1) * 0.5,
    sbV1 + 0.003,
    0,
    1,
    -(sbU1 - sbU0) * 0.36,
    (sbU1 - sbU0) * 0.36,
    deckY + 0.048,
    deckY + 0.115,
    activeLit > 0 ? rgb('#ffc978') : rgb('#5a4838'),
    activeLit > 0 ? 2.94 : 0,
    0.002
  );
  // Central Rooftop Firepit (limestone ring + glowing amber hearth core)
  const fpU = hu * 0.12, fpV = hv * 0.24;
  f.cyl(f.b.s, fpU, deckY, fpV, 0.095, 0.03, champagne, 10);
  f.cyl(
    activeLit > 0 ? f.b.e : f.b.s,
    fpU,
    deckY + 0.018,
    fpV,
    0.055,
    0.022,
    activeLit > 0 ? rgb('#ff7b24') : rgb('#4a3c34'),
    8,
    0.032,
    undefined,
    activeLit > 0 ? 1.08 : 0
  );
  // Perimeter evergreen roof planters (crisp green 5th-facade framing at wide LOD!)
  const hedge = wc(rgb('#4a8540'));
  for (const su of [-1, 1]) {
    const px = su * (hu * 0.72);
    f.rbox(f.b.s, px - 0.032, -hv * 0.52, px + 0.032, hv * 0.42, deckY, 0.026, wc(rgb('#785a40')));
    f.rbox(f.b.s, px - 0.024, -hv * 0.49, px + 0.024, hv * 0.39, deckY + 0.026, 0.032, hedge);
  }
  // Back-right bronze lounge pergola + 4 warm overhead string bulbs
  const pgU0 = hu * 0.22, pgU1 = hu * 0.62, pgV0 = -hv * 0.50, pgV1 = hv * 0.10;
  for (const [pu, pv] of [
    [pgU0, pgV0],
    [pgU1, pgV0],
    [pgU0, pgV1],
    [pgU1, pgV1],
  ]) {
    f.box(f.b.m, pu, deckY, pv, 0.014, 0.125, 0.014, brass);
  }
  f.rbox(f.b.m, pgU0, pgV0, pgU1, pgV1, deckY + 0.125, 0.01, bronze);
  const bulbBat = activeLit > 0 ? f.b.e : f.b.s;
  for (const [bu, bv] of [
    [pgU0 + 0.06, pgV0 + 0.08],
    [pgU1 - 0.06, pgV0 + 0.08],
    [pgU0 + 0.06, pgV1 - 0.08],
    [pgU1 - 0.06, pgV1 - 0.08],
  ]) {
    f.box(bulbBat, bu, deckY + 0.112, bv, 0.018, 0.018, 0.018, activeLit > 0 ? rgb('#ffd88a') : champagne, {
      e: activeLit > 0 ? 2.92 : 0,
    });
  }

  detail(f, () => {
    // Velvet banquettes around rooftop firepit + brass bar stools
    f.box(f.b.s, fpU - 0.16, deckY, fpV, 0.052, 0.038, 0.16, wc(rgb('#8f3448')));
    f.box(f.b.s, fpU + 0.16, deckY, fpV, 0.052, 0.038, 0.16, wc(rgb('#2e6b6b')));
    for (let i = 0; i < 3; i++) {
      f.cyl(f.b.m, sbU0 + 0.08 + i * 0.09, deckY, sbV1 + 0.08, 0.018, 0.032, brass, 6);
    }
    // Velvet-rope brass stanchions + twin Art Deco globe lamps
    for (const su of [-1, 1]) {
      f.cyl(f.b.m, su * hu * 0.21, 0.012, hv * 0.88, 0.008, 0.048, brass, 6);
      if (!boarded) lampPost(f, su * hu * 0.44, hv * 0.84, 0.008, 0.15, activeLit > 0);
    }
  });

  // Stage door and bottle crates behind, clipped bays either side of the velvet carpet.
  sideDoor(f, back(v0), -hu * 0.36, 0.008, bronze, { canopy: brass });
  if (!boarded) {
    tub(f, -hu * 0.3, v1 + 0.04, 0.012);
    tub(f, hu * 0.3, v1 + 0.04, 0.012);
    bins(f, hu * 0.3, -hv + 0.048, 0.008, 2);
    menuBoard(f, -hu * 0.6, hv * 0.8, 0.008, bronze);
  }
}

/**
 * 5. Boutique Arcade (`boutique_arcade`): Galleria Vittorio Emanuele II-inspired shopping
 * gallery with twin classical boutique wings, iron-ribbed (`barrelRibV`) glass barrel vault
 * glowing softly at `e = 0.095` (zero white caterpillar!), raised illuminated ridge skylight
 * lantern, and SYMMETRICAL front (+v) AND back (-v) smoked-bronze triumphal arch portals!
 */
function buildBoutiqueArcade(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 107 + lot.ty * 67;

  const naveHalfU = hu * 0.28;
  const wingOutU = hu * 0.84;
  const v0 = -hv * 0.80, v1 = hv * 0.80;

  // Limestone plaza + central marble galleria promenade with inlaid slate-teal mosaic bands
  pad(f, -hu * 0.96, -hv * 0.96, hu * 0.96, hv * 0.96, wc(rgb('#d4c8b2')), 0, 0.008);
  f.rbox(f.b.s, -naveHalfU, -hv * 0.94, naveHalfU, hv * 0.94, 0.008, 0.004, wc(rgb('#e6dfd0')));
  for (let i = -2; i <= 2; i++) {
    const bv = i * hv * 0.36;
    f.rbox(f.b.s, -naveHalfU + 0.02, bv - 0.025, naveHalfU - 0.02, bv + 0.025, 0.012, 0.002, wc(rgb('#4b5e63')));
  }

  const wall = wc(pick([rgb('#e4d9c5'), rgb('#dac7b0'), rgb('#e8dfcf')], lot.r(25)));
  const trim = wc(pick([rgb('#415e5c'), rgb('#43536b'), rgb('#6e4b3c')], lot.r(26)));
  const stoneTrim = wc(rgb('#d8cdb6'));
  const awA = wc(pick([rgb('#9e3438'), rgb('#2f6468'), rgb('#3a557c')], lot.r(27)));
  const awB = wc(rgb('#f2ead8'));

  const yBase = 0.008;
  const gH = FLOOR_H * 1.24;
  const upperFloors = lot.level >= 3 ? 2 : 1;
  let yTop = yBase + gH + FLOOR_H;

  // Twin symmetrical classical boutique wings (left & right of the central galleria nave)
  for (const [wu0, wu1, outSide, sIdx] of [
    [-wingOutU, -naveHalfU, 3 as const, 0],
    [naveHalfU, wingOutU, 1 as const, 1],
  ]) {
    f.rbox(f.b.s, wu0, v0, wu1, v1, yBase, gH, wall);
    // Front boutique shopfront + outer-side boutique vitrines + rear arcade glazing
    shopfrontUnits(f, wu0 + 0.02, wu1 - 0.02, v1, yBase, gH, seed + sIdx * 23, {
      units: 2,
      lit: activeLit,
      boarded,
      awnings: false,
      fasciaY: yBase + gH - 0.012,
    });
    windowRows(f, wu0, v0, wu1, v1, outSide, [yBase + 0.022], seed + sIdx * 31, {
      bays: Math.max(3, Math.round((v1 - v0) / 0.24)),
      winH: gH * 0.56,
      wFrac: 0.66,
      lit: activeLit,
      warm: true,
      noFloors: true,
      col: rgb('#525b63'),
      sill: stoneTrim,
    });
    windowRows(f, wu0, v0, wu1, v1, 2, [yBase + 0.022], seed + sIdx * 43, {
      bays: 2,
      winH: gH * 0.52,
      wFrac: 0.6,
      lit: activeLit,
      warm: true,
      noFloors: true,
      col: rgb('#525b63'),
      sill: stoneTrim,
    });
    const beltY = cornice(f, wu0, v0, wu1, v1, yBase + gH, stoneTrim, 0.013, 0.02);
    stripedAwning(f, 0, wu0 + 0.025, wu1 - 0.025, v1, yBase + gH - 0.04, hv * 0.13, awA, awB, 0.02);
    stripedAwning(f, outSide, v0 + 0.05, v1 - 0.05, outSide === 1 ? wu1 : wu0, yBase + gH - 0.04, Math.min(0.05, hu * 0.07), awA, awB, 0.02);

    yTop = windowedBlock(f, wu0, v0, wu1, v1, beltY, upperFloors, {
      wall,
      trim: stoneTrim,
      roof: wc(rgb('#78756e')),
      lit: activeLit,
      boarded,
      entrance: false,
      bands: false,
      cornice: false,
      parapet: false,
      clutter: false,
      bayW: 0.16,
    }, seed + sIdx * 37);
    const wingCorn = cornice(f, wu0, v0, wu1, v1, yTop, stoneTrim, 0.015, 0.02);
    parapet(f, wu0, v0, wu1, v1, wingCorn, 0.042, 0.024, stoneTrim);

    // Wing roof pitched glass skylight strip + subtle raised illuminated ridge cap (5th facade rhythm)
    const skU = (wu0 + wu1) * 0.5;
    const skW = Math.max(0.12, (wu1 - wu0) * 0.42);
    f.gable(f.b.g, skU, wingCorn + 0.005, (v0 + v1) * 0.5, skW, (v1 - v0) * 0.62, 0.045, wc(rgb('#58788a')), false, 0.005);
    f.rbox(f.b.g, skU - 0.012, v0 + 0.22, skU + 0.012, v1 - 0.22, wingCorn + 0.049, 0.01, wc(rgb('#6b92a6')), {
      e: activeLit > 0 ? 2.48 : 0,
    });
  }

  // Iron-ribbed glazed barrel vault (`e = 0.095` subtle steady glass sheen — fixes white caterpillar!)
  const springY = yTop - 0.01;
  const rise = 0.25;
  const vaultGlass = wc(rgb('#5f879e'));
  f.barrelV(f.b.g, -naveHalfU, naveHalfU, v0 + 0.04, v1 - 0.04, springY, rise, vaultGlass, 10, activeLit > 0 ? 0.095 : 0);
  // Core structural cast-iron ribs (front, mid, back) + detail intermediate ribs
  for (const rv of [v0 + 0.05, 0, v1 - 0.05]) {
    barrelRibV(f, f.b.m, -naveHalfU, naveHalfU, rv - 0.014, rv + 0.014, springY, rise, trim, 10, 0.009, -0.002);
  }
  detail(f, () => {
    for (const rv of [-hv * 0.42, hv * 0.42]) {
      barrelRibV(f, f.b.m, -naveHalfU, naveHalfU, rv - 0.01, rv + 0.01, springY, rise, trim, 10, 0.008, -0.002);
    }
  });
  // Slender raised ridge skylight lantern with warm glowing clerestory strip
  const ridgeY = springY + rise - 0.006;
  f.rbox(f.b.m, -0.042, v0 + 0.08, 0.042, v1 - 0.08, ridgeY + 0.032, 0.014, trim);
  f.rbox(
    f.b.g,
    -0.036,
    v0 + 0.09,
    0.036,
    v1 - 0.09,
    ridgeY,
    0.032,
    vaultGlass,
    { e: activeLit > 0 ? 2.76 : 0 }
  );

  // SYMMETRICAL Front (+v) AND Back (-v) Triumphal Arch Portals (fixes bald rot2 & daytime yellow!)
  for (const [pv, nv] of [
    [v1, 1 as const],
    [v0, -1 as const],
  ]) {
    const wallV0 = nv > 0 ? pv - 0.06 : pv;
    const wallV1 = nv > 0 ? pv : pv + 0.06;
    const archTop = springY + rise + 0.025;
    f.rbox(f.b.s, -naveHalfU - 0.02, wallV0, naveHalfU + 0.02, wallV1, yBase, archTop - yBase, wall);
    f.rbox(f.b.s, -naveHalfU - 0.03, wallV0 - 0.008, naveHalfU + 0.03, wallV1 + 0.008, archTop, 0.024, stoneTrim);
    // Outer stone archivolt + inner smoked-bronze gallery portal (ZERO yellow in daylight, glows warm 2.90 at night!)
    archFace(f, f.b.s, 0, pv, 0, nv, 0, naveHalfU * 0.88, yBase + 0.01, springY + rise * 0.42, trim, 0, 0.006, 8);
    archFace(
      f,
      activeLit > 0 ? f.b.e : f.b.g,
      0,
      pv,
      0,
      nv,
      0,
      naveHalfU * 0.72,
      yBase + 0.015,
      springY + rise * 0.34,
      rgb('#574e44'),
      activeLit > 0 ? 2.9 : 0,
      0.011,
      8
    );
    if (nv > 0) {
      steadyClockDial(f, 0, pv + 0.008, 0, 1, springY + rise * 0.68, 0.048, activeLit > 0);
    }
  }

  detail(f, () => {
    for (const pv of [v1 + 0.052, v0 - 0.052]) {
      for (const su of [-1, 1]) {
        if (!boarded) lampPost(f, su * (naveHalfU + 0.06), pv, 0.008, 0.145, activeLit > 0);
        f.cyl(f.b.s, su * (naveHalfU + 0.16), 0.008, pv, 0.024, 0.03, stoneTrim, 6);
        f.cyl(f.b.s, su * (naveHalfU + 0.16), 0.038, pv, 0.028, 0.034, wc(rgb('#3f7c35')), 6, 0.01);
      }
    }
    bench(f, -naveHalfU * 0.45, hv * 0.88, true, 0.008);
    bench(f, naveHalfU * 0.45, hv * 0.88, true, 0.008);
  });
}

/**
 * 6. Grand Department Store (`department_store`): Galeries Lafayette / Selfridges-inspired
 * 4-storey Beaux-Arts flagship retail palace on a full limestone plaza, wrap-around display
 * shopfronts & awnings on +v, +u, -u plus rear arcade glazing on -v, split front awnings framing
 * a projecting bronze-and-glass flagship marquee & clock crest, 4 symmetrical corner cupolas,
 * and a glowing 12-sided rotunda drum crowned with a ribbed glass dome & illuminated cupola lantern.
 */
function buildDepartmentStore(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 113 + lot.ty * 71;

  // Full dressed-limestone sidewalk plaza
  pad(f, -hu * 0.97, -hv * 0.97, hu * 0.97, hv * 0.97, wc(rgb('#d1c7b3')), 0, 0.008);
  const u0 = -hu * 0.88, u1 = hu * 0.88;
  const v0 = -hv * 0.86, v1 = hv * 0.82;

  const stone = wc(pick([rgb('#e5dbc7'), rgb('#ddd2be'), rgb('#d7cbb5')], lot.r(31)));
  const trim = wc(rgb('#f0e8d6'));
  const roofDark = wc(rgb('#6b727a'));
  const canopy = wc(pick([rgb('#8c2f36'), rgb('#2f556e'), rgb('#385e47')], lot.r(32)));
  const brass = wc(rgb('#cca24e'));
  const bronze = wc(rgb('#444e58'));

  const yBase = 0.008;
  const pH = 0.042;
  const gH = FLOOR_H * 1.38;
  plinth(f, u0, v0, u1, v1, yBase, pH, wc(rgb('#9e9588')), 0.008);
  const wallY0 = yBase + pH;
  f.rbox(f.b.s, u0, v0, u1, v1, wallY0, gH, stone);

  // Front (+v) split display windows & awnings flanking central grand portal (zero collision!)
  shopfrontUnits(f, u0 + 0.03, -hu * 0.30, v1, wallY0, gH, seed, {
    units: 2,
    lit: activeLit,
    boarded,
    awnings: false,
    fasciaY: wallY0 + gH - 0.014,
  });
  shopfrontUnits(f, hu * 0.30, u1 - 0.03, v1, wallY0, gH, seed + 17, {
    units: 2,
    lit: activeLit,
    boarded,
    awnings: false,
    fasciaY: wallY0 + gH - 0.014,
  });
  stripedAwning(f, 0, u0 + 0.04, -hu * 0.30, v1, wallY0 + gH - 0.044, hv * 0.13, canopy, trim, 0.022);
  stripedAwning(f, 0, hu * 0.30, u1 - 0.04, v1, wallY0 + gH - 0.044, hv * 0.13, canopy, trim, 0.022);

  // Side (+u and -u) wrapped flagship display shopfronts & striped awnings
  for (const side of [1, 3] as const) {
    const edge = side === 1 ? u1 : u0;
    shopfrontUnits(f, v0 + 0.04, v1 - 0.04, edge, wallY0, gH, seed + side * 29, {
      units: 4,
      side,
      lit: activeLit,
      boarded,
      awnings: false,
      fasciaY: wallY0 + gH - 0.014,
    });
    stripedAwning(f, side, v0 + 0.05, v1 - 0.05, edge, wallY0 + gH - 0.044, hu * 0.09, canopy, trim, 0.022);
  }
  // Rear (-v) ground-floor display arcade glazing (360° flagship quality!)
  windowRows(f, u0, v0, u1, v1, 2, [wallY0 + 0.02], seed + 61, {
    bays: 6,
    winH: gH * 0.62,
    wFrac: 0.72,
    lit: activeLit,
    warm: true,
    noFloors: true,
    col: rgb('#525b63'),
    sill: trim,
  });

  // Central Grand Portal (strictly below belt cornice, smoked-bronze glass in day -> warm 2.92 at night!)
  for (const su of [-1, 1]) {
    f.box(f.b.s, su * hu * 0.27, wallY0, v1 + 0.012, 0.048, gH - 0.008, 0.03, trim);
  }
  archFace(f, f.b.s, 0, v1, 0, 1, 0, hu * 0.25, wallY0, wallY0 + gH - 0.012, trim, 0, 0.008, 8);
  archFace(
    f,
    activeLit > 0 ? f.b.e : f.b.g,
    0,
    v1,
    0,
    1,
    0,
    hu * 0.2,
    wallY0 + 0.006,
    wallY0 + gH - 0.024,
    rgb('#524c45'),
    activeLit > 0 ? 2.92 : 0,
    0.013,
    8
  );

  // Projecting Beaux-Arts glass-and-bronze Flagship Marquee + warm glowing soffit
  const mqY = wallY0 + gH - 0.026;
  const mqDepth = hv * 0.16;
  f.rbox(f.b.m, -hu * 0.28, v1, hu * 0.28, v1 + mqDepth, mqY, 0.032, bronze, { top: brass });
  f.flat(
    activeLit > 0 ? f.b.e : f.b.s,
    -hu * 0.25,
    v1 + 0.01,
    hu * 0.25,
    v1 + mqDepth - 0.01,
    mqY - 0.003,
    activeLit > 0 ? rgb('#ffe29c') : trim,
    activeLit > 0 ? 2.94 : 0
  );

  // Belt cornice + flagship clock crest
  const beltTop = cornice(f, u0, v0, u1, v1, wallY0 + gH, trim, 0.018, 0.024);
  steadyClockDial(f, 0, v1 + 0.01, 0, 1, beltTop + 0.048, 0.048, activeLit > 0);

  // Commanding 4-storey flagship upper block (office: false -> warm golden department-store windows!)
  const upperFloors = Math.min(4, 3 + (lot.level >= 4 ? 1 : 0));
  const yTop = windowedBlock(f, u0, v0, u1, v1, beltTop, upperFloors, {
    wall: stone,
    trim,
    roof: roofDark,
    lit: activeLit,
    boarded,
    office: false,
    piers: true,
    bands: true,
    entrance: false,
    cornice: false,
    parapet: false,
    clutter: false,
    bayW: 0.145,
  }, seed + 41);

  const cTop = cornice(f, u0, v0, u1, v1, yTop, trim, 0.024, 0.028);
  parapet(f, u0, v0, u1, v1, cTop, 0.052, 0.032, trim);
  // Dark slate-gravel roof deck inset inside parapet (value contrast!)
  f.rbox(f.b.s, u0 + 0.035, v0 + 0.035, u1 - 0.035, v1 - 0.035, cTop + 0.003, 0.005, roofDark);

  // 4 Symmetrical Corner Cupola Pavilions (all 4 corners — looks complete in rot2!)
  const cr = Math.min(0.115, hu * 0.14);
  for (const [cu, cv] of [
    [u0 + cr + 0.04, v1 - cr - 0.04],
    [u1 - cr - 0.04, v1 - cr - 0.04],
    [u0 + cr + 0.04, v0 + cr + 0.04],
    [u1 - cr - 0.04, v0 + cr + 0.04],
  ]) {
    f.cyl(f.b.s, cu, cTop + 0.008, cv, cr, 0.13, stone, 8);
    f.cyl(f.b.s, cu, cTop + 0.138, cv, cr * 1.12, 0.014, trim, 8);
    f.cyl(f.b.s, cu, cTop + 0.152, cv, cr * 1.06, 0.095, canopy, 8, 0.01);
    for (const [nu, nv] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
      f.face(f.b.g, cu + nu * cr, cv + nv * cr, nu, nv, -cr * 0.32, cr * 0.32, cTop + 0.04, cTop + 0.11, rgb('#4d5a66'), activeLit > 0 ? 2.86 : 0, 0.003);
    }
    detail(f, () => {
      f.cyl(f.b.m, cu, cTop + 0.247, cv, 0.012, 0.042, brass, 5, 0.002);
    });
  }

  // Hero Illuminated 12-Sided Rotunda Drum, Ribbed Glass Dome, Lantern Cupola & Flagpole
  const rotR = Math.min(hu, hv) * 0.34;
  f.cyl(f.b.s, 0, cTop + 0.008, 0, rotR, 0.14, stone, 12);
  // 8 cardinal/diagonal glowing clerestory windows around rotunda drum
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const nu = Math.cos(a), nv = Math.sin(a);
    f.face(
      f.b.g,
      nu * rotR,
      nv * rotR,
      nu,
      nv,
      -rotR * 0.17,
      rotR * 0.17,
      cTop + 0.036,
      cTop + 0.116,
      rgb('#4d5a66'),
      activeLit > 0 ? 2.86 : 0,
      0.004
    );
  }
  f.cyl(f.b.s, 0, cTop + 0.148, 0, rotR * 1.06, 0.018, trim, 12);
  const domeBase = cTop + 0.166;
  const domeH = rotR * 0.75;
  f.dome(f.b.g, 0, domeBase, 0, rotR * 0.94, wc(rgb('#78acc2')), 12, 5, 0.75);
  // Glowing glazed cupola lantern atop dome + bronze cap + civ flagpole
  const lanternY = domeBase + domeH - 0.015;
  f.cyl(
    f.b.g,
    0,
    lanternY,
    0,
    rotR * 0.24,
    0.062,
    rgb('#546472'),
    8,
    rotR * 0.24,
    undefined,
    activeLit > 0 ? 2.88 : 0
  );
  f.cyl(f.b.m, 0, lanternY + 0.062, 0, rotR * 0.28, 0.045, bronze, 8, 0.008);
  flagPole(f, 0, 0, lanternY + 0.105, 0.17, lot.civCol);

  // 4 Symmetrical Rooftop Skylights flanking rotunda (subtle steady 0.095 glow)
  for (const [su, sv, sw, sd] of [
    [-hu * 0.5, 0, 0.14, 0.22],
    [hu * 0.5, 0, 0.14, 0.22],
    [0, -hv * 0.5, 0.22, 0.14],
    [0, hv * 0.48, 0.22, 0.14],
  ]) {
    f.box(f.b.g, su, cTop + 0.008, sv, sw, 0.028, sd, wc(rgb('#6c96ab')), { e: activeLit > 0 ? 0.095 : 0 });
  }

  detail(f, () => {
    for (const [lu, lv] of [
      [-hu * 0.34, hv * 0.90],
      [hu * 0.34, hv * 0.90],
      [-hu * 0.92, hv * 0.88],
      [hu * 0.92, hv * 0.88],
    ]) {
      if (!boarded) lampPost(f, lu, lv, 0.008, 0.16, activeLit > 0);
    }
    for (const su of [-1, 1]) {
      f.cyl(f.b.s, su * hu * 0.24, 0.008, hv * 0.90, 0.028, 0.032, trim, 6);
      f.cyl(f.b.s, su * hu * 0.24, 0.04, hv * 0.90, 0.034, 0.038, wc(rgb('#3f7c35')), 6, 0.01);
    }
    bench(f, hu * 0.91, -hv * 0.22, false, 0.008);
    bench(f, hu * 0.91, hv * 0.22, false, 0.008);
  });
}

// ============================================================================
// SPECIALTY INDUSTRIAL PLANTS (5 sharply differentiated craft & tech plants)
// ============================================================================

/**
 * 7. Bakery & Cannery (`food_plant`): Warm creamery stucco hall over terracotta dado,
 * stepped terracotta bakehouse clerestory monitor with 360° glowing windows & rotary vents,
 * twin gleaming cream flour silos + grounded elevator shaft + enclosed steel conveyor bridge,
 * permanent tapered brick oven stack (never vanishes at far LOD!), and loading dock + box lorry.
 */
function buildFoodPlant(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 127 + lot.ty * 79;

  // Ground asphalt apron (0.008) -> concrete loading pad (0.014) -> raised dock (0.042)
  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, wc(rgb('#62666b')), 0, 0.008);
  f.rbox(f.b.s, -hu * 0.92, hv * 0.56, hu * 0.92, hv * 0.88, 0.008, 0.006, wc(rgb('#c4bcb0')));

  const u0 = -hu * 0.86, u1 = hu * 0.26;
  const v0 = -hv * 0.78, v1 = hv * 0.56;
  const stucco = wc(rgb('#d9c3a3'));
  const terra = wc(rgb('#a6523b'));
  const creamTrim = wc(rgb('#e8dcc6'));
  const steel = wc(rgb('#9ea8b2'));
  const siloCol = wc(rgb('#ede4d3'));

  // Raised concrete dock platform + dark steel dock bumper
  f.rbox(f.b.s, u0, v1, u1, v1 + 0.08, 0.014, 0.028, wc(rgb('#d2cabf')));
  f.rbox(f.b.m, u0 + 0.02, v1 + 0.078, u1 - 0.02, v1 + 0.088, 0.032, 0.01, wc(rgb('#4a5159')));

  // Terracotta dado plinth + creamery stucco 2F bakehouse hall (entrance: false -> zero residential door!)
  plinth(f, u0, v0, u1, v1, 0.008, 0.055, terra, 0.006);
  const yTop = windowedBlock(f, u0, v0, u1, v1, 0.063, 2, {
    wall: stucco,
    trim: creamTrim,
    roof: wc(rgb('#8f6b56')),
    lit: activeLit,
    boarded,
    bayW: 0.145,
    piers: true,
    bands: true,
    entrance: false,
    cornice: false,
    parapet: false,
    clutter: false,
  }, seed);

  // Two dark steel roll-up loading bay doors on +v + under-canopy floodlamps
  const doorCol = wc(rgb('#353b42'));
  for (const du of [-0.28, 0.26]) {
    const bx = (u0 + u1) * 0.5 + du * (u1 - u0);
    f.face(f.b.s, bx, v1, 0, 1, -0.075, 0.075, 0.042, 0.145, doorCol, 0, 0.005);
    if (activeLit > 0) {
      f.box(f.b.e, bx, 0.156, v1 + 0.018, 0.032, 0.014, 0.016, rgb('#ffe0a3'), { e: 2.86 });
    }
  }
  f.rbox(f.b.m, u0 + 0.03, v1, u1 - 0.03, v1 + 0.09, 0.165, 0.012, wc(rgb('#6b747d')));

  // Projecting cornice + lower pitched terracotta roof + stepped bakehouse clerestory monitor
  const cTop = cornice(f, u0, v0, u1, v1, yTop, creamTrim, 0.016, 0.022);
  pitchedRoof(f, u0, v0, u1, v1, cTop + 0.005, 0.10, terra, {
    kind: 'gable',
    ridgeU: false,
    ridgeCap: false,
    gableWall: stucco,
    trim: creamTrim,
    overhang: 0.018,
  });
  const monMid = (u0 + u1) * 0.5;
  const monHW = Math.max(0.11, hu * 0.18);
  const monY = cTop + 0.055;
  f.rbox(f.b.s, monMid - monHW, v0 + 0.08, monMid + monHW, v1 - 0.08, monY, 0.075, stucco);
  pitchedRoof(f, monMid - monHW, v0 + 0.08, monMid + monHW, v1 - 0.08, monY + 0.075, 0.045, terra, {
    kind: 'gable',
    ridgeU: false,
    gableWall: stucco,
    overhang: 0.012,
  });
  // Glowing monitor clerestory strips on BOTH +u and -u (360° cozy bakehouse glow!)
  for (const side of [1, 3] as const) {
    const edge = side === 1 ? monMid + monHW : monMid - monHW;
    const nu = side === 1 ? 1 : -1;
    for (let i = 0; i < 4; i++) {
      const sv0 = v0 + 0.12 + i * ((v1 - v0 - 0.24) / 4);
      const sv1 = sv0 + ((v1 - v0 - 0.24) / 4) - 0.025;
      f.face(
        f.b.g,
        edge,
        (sv0 + sv1) * 0.5,
        nu,
        0,
        -(sv1 - sv0) * 0.48,
        (sv1 - sv0) * 0.48,
        monY + 0.02,
        monY + 0.06,
        rgb('#546b7a'),
        activeLit > 0 ? 2.78 : 0,
        0.004
      );
    }
  }
  // 3 galvanized rotary oven vents along monitor ridge
  for (let i = -1; i <= 1; i++) {
    const rv = (v0 + v1) * 0.5 + i * (v1 - v0) * 0.24;
    f.cyl(f.b.m, monMid, monY + 0.115, rv, 0.024, 0.032, steel, 8);
    f.dome(f.b.m, monMid, monY + 0.145, rv, 0.032, shade(steel, 1.06), 8, 3, 0.65);
  }

  // Twin gleaming cream flour silos + grounded vertical elevator shaft + enclosed steel conveyor gallery
  const siloU = hu * 0.62;
  const sr = Math.min(0.145, hu * 0.19);
  f.rbox(f.b.s, hu * 0.38, -hv * 0.64, hu * 0.86, hv * 0.36, 0.008, 0.03, wc(rgb('#c4bcb0')));
  for (const sv of [-hv * 0.38, hv * 0.12]) {
    f.cyl(f.b.s, siloU, 0.038, sv, sr, 0.49, siloCol, 12);
    f.cyl(f.b.m, siloU, 0.528, sv, sr * 1.03, 0.11, steel, 12, 0.024);
  }
  const elevV = -hv * 0.13;
  f.box(f.b.s, siloU, 0.038, elevV, 0.11, 0.62, 0.11, wc(rgb('#d8d0c3')));
  f.box(f.b.m, siloU, 0.658, elevV, 0.125, 0.024, 0.125, wc(rgb('#5a646e')));
  f.rbox(f.b.m, u1 - 0.04, elevV - 0.045, siloU + 0.04, elevV + 0.045, 0.49, 0.065, wc(rgb('#8c96a0')), {
    top: wc(rgb('#adb6bf')),
  });

  // PERMANENT tapered brick oven smokestack (core geometry — never vanishes at wide zoom!)
  const stU = u0 + hu * 0.14, stV = v0 + hv * 0.14;
  f.box(f.b.s, stU, 0.008, stV, 0.12, 0.10, 0.12, wc(rgb('#964a36')));
  f.cyl(f.b.s, stU, 0.108, stV, 0.046, 0.60, terra, 10, 0.03);
  f.cyl(f.b.s, stU, 0.42, stV, 0.042, 0.022, creamTrim, 10, 0.041);
  f.cyl(f.b.s, stU, 0.60, stV, 0.036, 0.022, creamTrim, 10, 0.035);
  f.cyl(f.b.m, stU, 0.708, stV, 0.034, 0.018, wc(rgb('#4f575f')), 10, 0.032);
  if (activeLit > 0) {
    smokePuffs(f, stU, 0.735, stV, 0.036, 3, rgb('#f2ece2'));
  }

  detail(f, () => {
    fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.045, wc(rgb('#596169')), hu * 0.85, 0.008);
    for (const sv of [-hv * 0.38, hv * 0.12]) {
      for (const hy of [0.18, 0.32, 0.46]) propHoop(f, siloU, sv, hy, sr + 0.004, 0.012, steel, 12);
    }
    propLadder(f, siloU + 0.056, elevV, 1, 0, 0.04, 0.64, wc(rgb('#525b63')));
    lorry(f, hu * 0.56, hv * 0.72, 0.014, true, wc(rgb('#f0e8da')), terra);
    propPallet(f, u0 + 0.14, v1 + 0.035, 0.042, wc(rgb('#f0e6d2')), 2);
    cargoCrates(f, hu * 0.46, hv * 0.46, 0.008, seed + 13, { scale: 0.75 });
    if (!boarded) lampPost(f, -hu * 0.86, hv * 0.84, 0.014, 0.14, activeLit > 0);
  });
  farOnly(f, () => {
    f.rbox(f.b.s, hu * 0.38, hv * 0.62, hu * 0.82, hv * 0.82, 0.016, 0.018, wc(rgb('#c9b28a')));
  });
}

/**
 * 8. Craft Brewery & Maltings (`brewery`): Historic Bavarian/British gravity brewhouse in
 * deep claret brick & pale sandstone trim, double-height arched copper-kettle windows on BOTH
 * +v & -v (360° amber glow!), copper brewhouse steam cupola, 3-storey maltings oast kiln tower
 * with copper pyramid, illuminated louvered lantern & iconic white wooden cowl, and a 4-tank
 * copper/stainless fermenter battery linked by an overhead copper wort pipe bridge!
 */
function buildBrewery(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 131 + lot.ty * 83;

  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, wc(rgb('#8c8376')), 0, 0.008);
  const brick = wc(rgb('#8f3e31'));
  const sandstone = wc(rgb('#d8c7a9'));
  const slate = wc(rgb('#566370'));
  const copper = wc(rgb('#d88444'));
  const steel = wc(rgb('#bfc7cf'));

  const u0 = -hu * 0.86, u1 = hu * 0.16;
  const v0 = -hv * 0.78, v1 = hv * 0.54;
  f.rbox(f.b.s, u0, v1, u1, v1 + 0.09, 0.008, 0.028, wc(rgb('#b8afa0')));

  // Heritage Brewhouse Hall (blind: [0, 2] so front & rear carry double-height arched kettle windows!)
  plinth(f, u0, v0, u1, v1, 0.008, 0.032, wc(rgb('#a69a88')), 0.006);
  const yTop = windowedBlock(f, u0, v0, u1, v1, 0.04, 2, {
    wall: brick,
    trim: sandstone,
    roof: slate,
    lit: activeLit,
    boarded,
    blind: [0, 2],
    piers: true,
    bands: true,
    entrance: false,
    cornice: false,
    parapet: false,
    clutter: false,
    bayW: 0.16,
  }, seed);

  // Double-height Arched Brewhouse Kettle Windows on BOTH +v AND -v (glowing copper-amber at night!)
  const archSpan = u1 - u0;
  for (const [pv, nv] of [[v1, 1 as const], [v0, -1 as const]]) {
    for (const frac of [-0.24, 0.24]) {
      const au = (u0 + u1) * 0.5 + frac * archSpan;
      archFace(f, f.b.s, au, pv, 0, nv, 0, archSpan * 0.17, 0.065, yTop - 0.035, sandstone, 0, 0.004, 8);
      archFace(
        f,
        f.b.g,
        au,
        pv,
        0,
        nv,
        0,
        archSpan * 0.135,
        0.072,
        yTop - 0.048,
        rgb('#526470'),
        activeLit > 0 ? 2.82 : 0,
        0.008,
        8
      );
    }
  }

  const cTop = cornice(f, u0, v0, u1, v1, yTop, sandstone, 0.018, 0.024);
  pitchedRoof(f, u0, v0, u1, v1, cTop + 0.005, 0.15, slate, {
    kind: 'gable',
    ridgeU: false,
    gableWall: brick,
    trim: sandstone,
    overhang: 0.018,
  });

  // Burnished Copper Brewhouse Steam Cupola straddling hall ridge + gentle steam
  const cupU = (u0 + u1) * 0.5;
  const cupV = -hv * 0.12;
  f.box(f.b.s, cupU, cTop + 0.13, cupV, 0.12, 0.07, 0.12, sandstone);
  f.dome(f.b.m, cupU, cTop + 0.2, cupV, 0.078, copper, 10, 4, 0.72);
  f.cyl(f.b.m, cupU, cTop + 0.25, cupV, 0.02, 0.045, shade(copper, 1.06), 8);
  if (activeLit > 0) smokePuffs(f, cupU, cTop + 0.305, cupV, 0.03, 3, rgb('#f2eee8'));

  // Signature 3-Storey Maltings Oast Kiln Tower with Copper Pyramid, Illuminated Lantern & White Wooden Cowl!
  const kU0 = hu * 0.22, kU1 = hu * 0.84;
  const kV0 = -hv * 0.80, kV1 = -hv * 0.14;
  const kCu = (kU0 + kU1) * 0.5, kCv = (kV0 + kV1) * 0.5;
  const yKiln = windowedBlock(f, kU0, kV0, kU1, kV1, 0.008, 3, {
    wall: brick,
    trim: sandstone,
    roof: copper,
    lit: activeLit,
    boarded,
    bayW: 0.22,
    piers: true,
    entrance: false,
    cornice: false,
    parapet: false,
    clutter: false,
  }, seed + 17);
  const kCorn = cornice(f, kU0, kV0, kU1, kV1, yKiln, sandstone, 0.016, 0.02);
  f.hip(f.b.m, kCu, kCorn + 0.004, kCv, kU1 - kU0 + 0.02, kV1 - kV0 + 0.02, 0.24, copper);
  // Illuminated Louvered Kiln Lantern (all 4 sides glow warm hearth amber 2.84!)
  const lanY = kCorn + 0.20;
  f.box(f.b.s, kCu, lanY, kCv, 0.14, 0.08, 0.14, sandstone);
  for (const [nu, nv] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
    f.face(
      activeLit > 0 ? f.b.e : f.b.s,
      kCu + nu * 0.07,
      kCv + nv * 0.07,
      nu,
      nv,
      -0.052,
      0.052,
      lanY + 0.014,
      lanY + 0.068,
      rgb('#54463c'),
      activeLit > 0 ? 2.82 : 0,
      0.004
    );
  }
  // Iconic White Wooden Malt-Kiln Cowl perched on top (unmistakable brewery silhouette at wide LOD!)
  const cowlCol = wc(rgb('#f0e8d8'));
  f.cyl(f.b.s, kCu, lanY + 0.08, kCv, 0.052, 0.048, cowlCol, 8, 0.036);
  f.box(f.b.s, kCu + 0.018, lanY + 0.122, kCv, 0.095, 0.045, 0.064, cowlCol);
  detail(f, () => {
    f.box(f.b.s, kCu - 0.055, lanY + 0.142, kCv, 0.055, 0.014, 0.008, cowlCol);
  });

  // 360°-Visible 4-Tank Copper & Stainless Fermenter Battery + Overhead Copper Wort Pipe Bridge
  f.rbox(f.b.s, hu * 0.22, hv * 0.02, hu * 0.86, hv * 0.66, 0.008, 0.02, wc(rgb('#b8afa0')));
  const copU = hu * 0.38, stU = hu * 0.68;
  for (const tv of [hv * 0.2, hv * 0.48]) {
    // Gleaming copper mash kettle
    f.cyl(f.b.m, copU, 0.028, tv, 0.082, 0.36, copper, 10);
    f.dome(f.b.m, copU, 0.388, tv, 0.082, shade(copper, 1.1), 10, 4, 0.68);
    // Elevated brushed stainless cylindroconical fermenter
    f.cyl(f.b.m, stU, 0.028, tv, 0.016, 0.085, wc(rgb('#6c7680')), 6, 0.072);
    f.cyl(f.b.m, stU, 0.113, tv, 0.074, 0.35, steel, 10);
    f.dome(f.b.m, stU, 0.463, tv, 0.074, shade(steel, 1.06), 10, 4, 0.65);
  }
  // Overhead copper wort pipe bridge + steel catwalk girder spanning hall -> kettles -> fermenters -> kiln
  f.rbox(f.b.m, u1 - 0.02, hv * 0.30, stU + 0.02, hv * 0.38, 0.32, 0.022, wc(rgb('#6c7680')));
  f.hcylU(f.b.m, u1 - 0.02, stU, hv * 0.22, 0.355, 0.018, copper, 8);
  f.hcylU(f.b.m, u1 - 0.02, stU, hv * 0.46, 0.355, 0.018, copper, 8);
  f.hcylV(f.b.m, copU, kV1 - 0.02, hv * 0.46, 0.355, 0.018, copper, 8);

  detail(f, () => {
    // Low brick & iron courtyard perimeter wall
    fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.044, wc(rgb('#7d382d')), hu * 0.78, 0.008);
    propValve(f, (u1 + copU) * 0.5, hv * 0.22, 0.378);
    propLadder(f, kU0 - 0.005, kCv, -1, 0, 0.04, yKiln, wc(rgb('#4d565e')));
    for (const tv of [hv * 0.2, hv * 0.48]) {
      propHoop(f, stU, tv, 0.24, 0.077, 0.012, wc(rgb('#7e8892')), 10);
      propHoop(f, stU, tv, 0.38, 0.077, 0.012, wc(rgb('#7e8892')), 10);
    }
    // Horizontal stacked oak beer barrels on front dock + dark-green brewery lorry
    for (let i = 0; i < 3; i++) {
      f.hcylU(f.b.s, u0 + 0.06 + i * 0.14, u0 + 0.15 + i * 0.14, v1 + 0.045, 0.056, 0.024, wc(rgb('#7a4e2d')), 8);
    }
    lorry(f, -hu * 0.34, hv * 0.78, 0.008, true, wc(rgb('#9c6e42')), wc(rgb('#355c44')));
    if (!boarded) lampPost(f, hu * 0.22, hv * 0.84, 0.008, 0.14, activeLit > 0);
  });
  farOnly(f, () => {
    f.rbox(f.b.s, u0 + 0.06, v1 + 0.01, u1 - 0.06, v1 + 0.08, 0.038, 0.02, wc(rgb('#8a5a36')));
  });
}

/**
 * 9. Joinery & Furniture Mill (`furniture_mill`): Complete breakaway from brick boxes —
 * honey-cedar board-and-batten timber mill with walnut trim, forest-sage standing-seam metal
 * `gambrelRoof` + glowing ridge skylight monitor, sliding walnut barn doors, 4-legged steel
 * gantry sawdust cyclone with safety ochre collar over a golden sawdust cone, and an open
 * sloped drying canopy displaying CORE bright golden lumber stacks + yellow yard forklift!
 */
function buildFurnitureMill(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 139 + lot.ty * 89;

  // Compacted gravel mill yard + darker asphalt truck lane along +v
  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, wc(rgb('#a89a84')), 0, 0.008);
  f.rbox(f.b.s, -hu * 0.90, hv * 0.64, hu * 0.90, hv * 0.92, 0.008, 0.006, wc(rgb('#585d63')));

  const u0 = -hu * 0.86, u1 = hu * 0.24;
  const v0 = -hv * 0.74, v1 = hv * 0.54;
  const cedar = wc(rgb('#b87c4b'));
  const walnut = wc(rgb('#543927'));
  const sageRoof = wc(rgb('#4e6d56'));
  const stone = wc(rgb('#9e9586'));
  const galv = wc(rgb('#b4bec7'));
  const ochre = wc(rgb('#d89a38'));

  // Warm stone plinth + 2-storey honey-cedar timber mill (NO red brick!)
  plinth(f, u0, v0, u1, v1, 0.008, 0.045, stone, 0.006);
  const yTop = windowedBlock(f, u0, v0, u1, v1, 0.053, 2, {
    wall: cedar,
    trim: walnut,
    roof: sageRoof,
    lit: activeLit,
    boarded,
    bayW: 0.16,
    wFrac: 0.68,
    piers: true,
    bands: true,
    entrance: false,
    cornice: false,
    parapet: false,
    clutter: false,
  }, seed);

  // Wide double sliding walnut barn doors on +v revealing cozy glowing woodshop bay
  const barnCu = (u0 + u1) * 0.5;
  f.face(
    activeLit > 0 ? f.b.e : f.b.s,
    barnCu,
    v1,
    0,
    1,
    -0.085,
    0.085,
    0.053,
    0.165,
    rgb('#3a2e24'),
    activeLit > 0 ? 2.80 : 0,
    0.0055
  );
  f.box(f.b.s, barnCu - 0.12, 0.053, v1 + 0.01, 0.085, 0.115, 0.014, walnut);
  f.box(f.b.s, barnCu + 0.12, 0.053, v1 + 0.01, 0.085, 0.115, 0.014, walnut);
  f.rbox(f.b.m, barnCu - 0.2, v1 + 0.008, barnCu + 0.2, v1 + 0.02, 0.17, 0.01, wc(rgb('#5c646c')));

  // Forest-sage standing-seam metal gambrel roof + full-length woodshop skylight monitor
  gambrelRoof(f, u0, v0, u1, v1, yTop + 0.005, 0.19, sageRoof, cedar, 0.016);
  const monMid = (u0 + u1) * 0.5;
  const monHW = Math.max(0.09, hu * 0.12);
  const monY = yTop + 0.145;
  f.rbox(f.b.s, monMid - monHW, v0 + 0.12, monMid + monHW, v1 - 0.12, monY, 0.062, cedar);
  f.rbox(f.b.s, monMid - monHW - 0.012, v0 + 0.10, monMid + monHW + 0.012, v1 - 0.10, monY + 0.062, 0.014, sageRoof);
  for (const [edge, nu] of [[monMid + monHW, 1 as const], [monMid - monHW, -1 as const]]) {
    f.face(
      f.b.g,
      edge,
      (v0 + v1) * 0.5,
      nu,
      0,
      -(v1 - v0) * 0.34,
      (v1 - v0) * 0.34,
      monY + 0.016,
      monY + 0.05,
      rgb('#546c7a'),
      activeLit > 0 ? 2.78 : 0,
      0.004
    );
  }

  // 4-Legged Steel Gantry Sawdust Cyclone & Chip Hopper over a visible golden sawdust cone!
  const cycU = hu * 0.58, cycV = -hv * 0.42;
  const cpR = Math.min(0.14, hu * 0.24, hv * 0.24);
  f.rbox(f.b.s, cycU - cpR, cycV - cpR, cycU + cpR, cycV + cpR, 0.008, 0.016, stone);
  const legCol = wc(rgb('#525b63'));
  for (const du of [-0.095, 0.095]) {
    for (const dv of [-0.095, 0.095]) {
      f.box(f.b.m, cycU + du, 0.024, cycV + dv, 0.018, 0.24, 0.018, legCol);
    }
  }
  f.rbox(f.b.m, cycU - 0.105, cycV - 0.105, cycU + 0.105, cycV + 0.105, 0.23, 0.018, legCol);
  // Golden sawdust heap under gantry
  f.cyl(f.b.s, cycU, 0.024, cycV, 0.095, 0.085, wc(rgb('#d9aa5b')), 8, 0.012);
  // Cyclone body + safety ochre collar + exhaust stack + grounded extraction duct
  f.cyl(f.b.m, cycU, 0.22, cycV, 0.026, 0.2, galv, 10, 0.132);
  f.cyl(f.b.m, cycU, 0.42, cycV, 0.132, 0.16, shade(galv, 1.04), 10);
  f.cyl(f.b.s, cycU, 0.40, cycV, 0.138, 0.036, ochre, 10);
  f.cyl(f.b.m, cycU, 0.58, cycV, 0.042, 0.10, wc(rgb('#68737d')), 8);
  f.hcylU(f.b.m, u1 - 0.02, cycU, cycV, 0.46, 0.026, wc(rgb('#adb8c2')), 8);
  f.box(f.b.m, (u1 + cycU) * 0.5, 0.008, cycV, 0.018, 0.44, 0.018, legCol);

  // 360°-Visible Open Sloped Timber Drying Canopy + CORE Golden Lumber Bunks!
  const shU0 = hu * 0.32, shU1 = hu * 0.88;
  const shV0 = hv * 0.02, shV1 = hv * 0.60;
  for (const pu of [shU0 + 0.02, shU1 - 0.02]) {
    for (const pv of [shV0 + 0.02, (shV0 + shV1) * 0.5, shV1 - 0.02]) {
      f.box(f.b.s, pu, 0.008, pv, 0.02, pu > (shU0 + shU1) * 0.5 ? 0.25 : 0.20, 0.02, walnut);
    }
  }
  // Sloped forest-green metal lean-to roof rising toward outer +u edge so lumber stays lit & visible!
  f.quad(f.b.s, [shU0 - 0.02, 0.21, shV1 + 0.02], [shU1 + 0.02, 0.275, shV1 + 0.02], [shU1 + 0.02, 0.275, shV0 - 0.02], [shU0 - 0.02, 0.21, shV0 - 0.02], sageRoof);
  f.quad(f.b.s, [shU0 - 0.02, 0.202, shV0 - 0.02], [shU1 + 0.02, 0.267, shV0 - 0.02], [shU1 + 0.02, 0.267, shV1 + 0.02], [shU0 - 0.02, 0.202, shV1 + 0.02], shade(sageRoof, 0.78));
  // 2 under-canopy warm timber-yard work lamps
  if (activeLit > 0) {
    for (const lv of [hv * 0.16, hv * 0.46]) {
      f.box(f.b.e, (shU0 + shU1) * 0.5, 0.215, lv, 0.032, 0.014, 0.032, rgb('#ffe09a'), { e: 2.88 });
    }
  }
  // CORE bright golden lumber bunks (under east canopy AND along rear -v edge for 360° visibility!)
  const pine = wc(rgb('#e3ba72'));
  const oak = wc(rgb('#c9904c'));
  for (let i = 0; i < 2; i++) {
    const bv = shV0 + 0.13 + i * 0.28;
    f.box(f.b.s, (shU0 + shU1) * 0.5, 0.008, bv, (shU1 - shU0) * 0.74, 0.042, 0.14, oak);
    f.box(f.b.s, (shU0 + shU1) * 0.5, 0.056, bv, (shU1 - shU0) * 0.72, 0.042, 0.13, pine);
    f.box(f.b.s, (shU0 + shU1) * 0.5, 0.104, bv, (shU1 - shU0) * 0.66, 0.036, 0.12, oak);
  }
  // Rear raw timber stack along -v (visible in rot 0!)
  f.rbox(f.b.s, -hu * 0.68, -hv * 0.90, hu * 0.08, -hv * 0.79, 0.008, 0.045, oak);
  f.rbox(f.b.s, -hu * 0.64, -hv * 0.89, hu * 0.04, -hv * 0.80, 0.058, 0.042, pine);

  detail(f, () => {
    fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.042, walnut, hu * 0.9, 0.008);
    if (hu >= 0.6) propForklift(f, hu * 0.42, hv * 0.72, 0.014, -1, wc(rgb('#e2b23a')));
    propLadder(f, cycU + 0.105, cycV, 1, 0, 0.024, 0.44, legCol);
    propRail(f, cycU - 0.11, cycV - 0.11, cycU + 0.11, cycV + 0.11, 0.248, legCol, 0.024);
    if (!boarded) lampPost(f, -hu * 0.86, hv * 0.84, 0.014, 0.14, activeLit > 0);
  });
}

/**
 * 10. Apparel & Textile Mill (`textile_plant`): Strictly partitioned Victorian brick mill
 * (ZERO sawtooth-through-tower clipping!), 4-bay zinc-and-glass north-light sawtooth with
 * glowing gable-end triangles on BOTH +u and -u (360° luminous rhythm at night!), separate rear
 * boiler house with glowing -v clerestory + cedar fire-sprinkler water tank, 3.5-storey corner
 * brick clock/stair tower with verdigris copper pyramid, and a permanent banded brick smokestack!
 */
function buildTextilePlant(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 149 + lot.ty * 97;

  pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, wc(rgb('#98958e')), 0, 0.008);
  const brick = wc(rgb('#a4483c'));
  const limestone = wc(rgb('#ddd2be'));
  const zinc = wc(rgb('#667582'));
  const glass = wc(rgb('#8ec2d8'));
  const verdigris = wc(rgb('#5a8c7d'));

  // Strictly partitioned two zones: Main Weaving Shed (v >= -0.34*hv) vs Rear Wing (v <= -0.38*hv)
  const u0 = -hu * 0.88, u1 = hu * 0.88;
  const shedV0 = -hv * 0.34, shedV1 = hv * 0.72;
  f.rbox(f.b.s, -hu * 0.6, shedV1, hu * 0.6, hv * 0.84, 0.008, 0.028, wc(rgb('#c4beb2')));

  plinth(f, u0, shedV0, u1, shedV1, 0.008, 0.032, wc(rgb('#9e9589')), 0.006);
  const yTop = windowedBlock(f, u0, shedV0, u1, shedV1, 0.04, 2, {
    wall: brick,
    trim: limestone,
    roof: zinc,
    lit: activeLit,
    boarded,
    bayW: 0.14,
    piers: true,
    bands: true,
    entrance: false,
    cornice: false,
    parapet: false,
    clutter: false,
  }, seed);
  const cTop = cornice(f, u0, shedV0, u1, shedV1, yTop, limestone, 0.016, 0.022);

  // 4-Bay North-Light Sawtooth Roof (explicit per-bay glass + glowing gable-end triangles on +u & -u!)
  const teeth = 4;
  const stU0 = u0 + 0.02, stU1 = u1 - 0.02;
  const stV0 = shedV0 + 0.02, stV1 = shedV1 - 0.02;
  const dv = (stV1 - stV0) / teeth;
  const sawY = cTop + 0.005;
  const sawH = 0.155;
  const slopeDark = shade(zinc, 0.86);
  const glCol = glass;
  const glBat = f.b.g;
  const glE = activeLit > 0 ? 2.42 : 0;

  for (let i = 0; i < teeth; i++) {
    const tv0 = stV0 + i * dv;
    const tv1 = tv0 + dv;
    const peakV = tv1 - dv * 0.12;
    // Sloped zinc back roof
    f.quad(f.b.s, [stU0, sawY, tv0], [stU1, sawY, tv0], [stU1, sawY + sawH, peakV], [stU0, sawY + sawH, peakV], zinc);
    // Steep north-light glazed front face split into 3 bay panes (crisp steady glow!)
    const paneW = (stU1 - stU0) / 3;
    for (let b = 0; b < 3; b++) {
      const pu0 = stU0 + b * paneW + 0.012;
      const pu1 = stU0 + (b + 1) * paneW - 0.012;
      f.quad(glBat, [pu0, sawY + sawH, peakV], [pu1, sawY + sawH, peakV], [pu1, sawY, tv1], [pu0, sawY, tv1], glCol, glE);
    }
    // End-cap solid zinc triangles + inset glowing triangular clerestory windows on BOTH +u and -u!
    f.tri(f.b.s, [stU0, sawY, tv0], [stU0, sawY + sawH, peakV], [stU0, sawY, tv1], slopeDark);
    f.tri(f.b.s, [stU1, sawY, tv1], [stU1, sawY + sawH, peakV], [stU1, sawY, tv0], slopeDark);
    f.tri(
      glBat,
      [stU0 - 0.004, sawY + 0.024, tv0 + dv * 0.22],
      [stU0 - 0.004, sawY + sawH - 0.024, peakV - 0.008],
      [stU0 - 0.004, sawY + 0.024, tv1 - dv * 0.16],
      glCol,
      glE
    );
    f.tri(
      glBat,
      [stU1 + 0.004, sawY + 0.024, tv1 - dv * 0.16],
      [stU1 + 0.004, sawY + sawH - 0.024, peakV - 0.008],
      [stU1 + 0.004, sawY + 0.024, tv0 + dv * 0.22],
      glCol,
      glE
    );
  }

  // Rear Boiler House (v = -0.84*hv .. -0.38*hv — 0.04 clean gap behind sawtooth!)
  const rearV0 = -hv * 0.84, rearV1 = -hv * 0.38;
  const bU0 = -hu * 0.40, bU1 = hu * 0.44;
  const yBoiler = windowedBlock(f, bU0, rearV0, bU1, rearV1, 0.008, 1, {
    wall: shade(brick, 0.94),
    trim: limestone,
    roof: zinc,
    lit: activeLit,
    boarded,
    entrance: false,
    cornice: true,
    parapet: true,
    clutter: false,
  }, seed + 19);
  // Glowing -v boiler clerestory lantern + cedar fire-sprinkler water tank (scaled safely for 1x1+)
  const bW = bU1 - bU0;
  const bD = rearV1 - rearV0;
  const clU0 = bU0 + bW * 0.12;
  const clU1 = bU1 - bW * 0.36;
  const clV0 = rearV0 + bD * 0.22;
  const clV1 = rearV1 - bD * 0.22;
  if (clU1 - clU0 > 0.04 && clV1 - clV0 > 0.04) {
    f.rbox(f.b.s, clU0, clV0, clU1, clV1, yBoiler + 0.005, 0.072, shade(brick, 0.92), { top: zinc });
    const clSpan = (clU1 - clU0) * 0.42;
    f.face(
      activeLit > 0 ? f.b.e : f.b.g,
      (clU0 + clU1) * 0.5,
      clV0,
      0,
      -1,
      -clSpan,
      clSpan,
      yBoiler + 0.02,
      yBoiler + 0.062,
      activeLit > 0 ? rgb('#ffd890') : glass,
      activeLit > 0 ? 2.86 : 0,
      0.004
    );
  }
  waterTank(f, bU1 - Math.min(0.14, bW * 0.22), (rearV0 + rearV1) * 0.5, yBoiler + 0.006, Math.min(0.82, bW * 1.4));

  // Hero Corner Mill Clock/Stair Tower with Verdigris Copper Pyramid (strictly rear-left, ZERO overlap!)
  const tU0 = -hu * 0.88, tU1 = -hu * 0.44;
  const tCu = (tU0 + tU1) * 0.5, tCv = (rearV0 + rearV1) * 0.5;
  const tH = yTop + 0.34;
  f.rbox(f.b.s, tU0, rearV0, tU1, rearV1, 0.008, tH - 0.008, brick);
  const tCorn = cornice(f, tU0, rearV0, tU1, rearV1, tH, limestone, 0.016, 0.022);
  // Illuminated cream clock dials on all 4 upper tower faces (steady warm 2.86 — zero neon flicker!)
  const clkY = tH - 0.095;
  const clkR = Math.min(0.058, (tU1 - tU0) * 0.28);
  steadyClockDial(f, tCu, rearV1, 0, 1, clkY, clkR, activeLit > 0);
  steadyClockDial(f, tCu, rearV0, 0, -1, clkY, clkR, activeLit > 0);
  steadyClockDial(f, tU0, tCv, -1, 0, clkY, clkR, activeLit > 0);
  steadyClockDial(f, tU1, tCv, 1, 0, clkY, clkR, activeLit > 0);
  // Verdigris copper pyramid roof + lightning finial
  f.hip(f.b.s, tCu, tCorn + 0.004, tCv, tU1 - tU0 + 0.02, rearV1 - rearV0 + 0.02, 0.15, verdigris);
  f.cyl(f.b.m, tCu, tCorn + 0.15, tCv, 0.009, 0.075, wc(rgb('#49525a')), 5, 0.002);

  // PERMANENT Tapered Banded Mill Smokestack (rear-right, visible at ALL zoom levels!)
  const smU = hu * 0.66, smV = -hv * 0.60;
  f.box(f.b.s, smU, 0.008, smV, 0.15, 0.15, 0.15, wc(rgb('#8c3b30')));
  f.cyl(f.b.s, smU, 0.158, smV, 0.052, 0.62, wc(rgb('#964136')), 10, 0.032);
  f.cyl(f.b.s, smU, 0.42, smV, 0.047, 0.022, limestone, 10, 0.046);
  f.cyl(f.b.s, smU, 0.62, smV, 0.039, 0.022, limestone, 10, 0.038);
  f.cyl(f.b.m, smU, 0.778, smV, 0.036, 0.02, wc(rgb('#49525a')), 10, 0.034);
  if (activeLit > 0) smokePuffs(f, smU, 0.805, smV, 0.036, 3, rgb('#dcd8d0'));

  detail(f, () => {
    fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.045, wc(rgb('#464e56')), hu * 0.9, 0.008);
    // Colorful stacked fabric bolts & raw cotton bales on front dock
    propPallet(f, -hu * 0.42, shedV1 + 0.06, 0.036, wc(rgb('#d65a62')), 2);
    propPallet(f, -hu * 0.2, shedV1 + 0.06, 0.036, wc(rgb('#4c7aa3')), 2);
    propPallet(f, hu * 0.02, shedV1 + 0.06, 0.036, wc(rgb('#ece5d8')), 2);
    lorry(f, hu * 0.44, hv * 0.82, 0.008, true, wc(rgb('#ece5d8')), wc(rgb('#324c6b')));
    propLadder(f, smU + 0.054, smV, 1, 0, 0.16, 0.74, wc(rgb('#49525a')));
    if (!boarded) lampPost(f, -hu * 0.82, hv * 0.86, 0.008, 0.145, activeLit > 0);
  });
  farOnly(f, () => {
    f.rbox(f.b.s, -hu * 0.48, shedV1 + 0.02, hu * 0.1, shedV1 + 0.1, 0.04, 0.022, wc(rgb('#d65a62')));
  });
}

/**
 * 11. Tech & Appliance Plant (`electronics_plant`): Clean-tech campus on stepped lawn -> concrete
 * plaza -> EV asphalt apron (zero z-fighting!), asymmetric cantilevered cleanroom penthouse,
 * tilted slate-blue solar louver racks (no black-hole bricks!), east terrace twin stainless
 * HEPA scrubbers + cryo cylinder + ducting, corner telemetry dish, and strict cool-lab emissive
 * band `0.205–0.218` (`0.12–0.228` office/lab band — zero warm-shift or neon flicker!).
 */
function buildElectronicsPlant(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 157 + lot.ty * 103;

  // Strictly stepped grounds: lawn (0..0.008) < concrete plaza (0.008..0.014) < EV asphalt (0.014..0.018)
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6aa448')));
  pad(f, -hu * 0.90, -hv * 0.90, hu * 0.90, hv * 0.90, wc(rgb('#cfd5dc')), 0.008, 0.006);
  f.rbox(f.b.s, -hu * 0.86, hv * 0.62, hu * 0.86, hv * 0.88, 0.014, 0.004, wc(rgb('#545b63')));

  const precast = wc(rgb('#e6eaee'));
  const teal = wc(rgb('#3b7f87'));
  const roofMem = wc(rgb('#c6cdd4'));
  const steel = wc(rgb('#c2cad2'));
  const u0 = -hu * 0.86, u1 = hu * 0.86;
  const v0 = -hv * 0.82, v1 = hv * 0.58;

  // 2-Storey Cleanroom Fab Podium (`office: true`, `entrance: false`)
  const y1 = windowedBlock(f, u0, v0, u1, v1, 0.014, 2, {
    wall: precast,
    trim: teal,
    roof: roofMem,
    win: rgb('#6b97a8'),
    lit: activeLit,
    boarded,
    office: true,
    piers: true,
    entrance: false,
    cornice: false,
    parapet: false,
    clutter: false,
    bayW: 0.145,
  }, seed);
  parapet(f, u0, v0, u1, v1, y1, 0.036, 0.028, teal);

  // Double-height glazed reception lobby + cantilevered white/teal steel blade canopy + clean-dock bay
  f.face(
    activeLit > 0 ? f.b.e : f.b.g,
    -hu * 0.12,
    v1,
    0,
    1,
    -hu * 0.28,
    hu * 0.28,
    0.02,
    0.014 + FLOOR_H * 1.15,
    activeLit > 0 ? rgb('#e2f2f8') : rgb('#6b97a8'),
    activeLit > 0 ? 0.215 : 0,
    0.010
  );
  f.rbox(f.b.m, -hu * 0.44, v1, hu * 0.20, v1 + hv * 0.14, 0.014 + FLOOR_H * 1.12, 0.018, precast, { top: teal });
  f.face(f.b.s, hu * 0.56, v1, 0, 1, -hu * 0.18, hu * 0.18, 0.02, 0.14, wc(rgb('#525d66')), 0, 0.009);

  // Flanking concrete hedge planters framing reception plaza
  for (const su of [-1, 1]) {
    const px = -hu * 0.12 + su * hu * 0.36;
    f.rbox(f.b.s, px - 0.06, hv * 0.64, px + 0.06, hv * 0.84, 0.018, 0.024, wc(rgb('#dce1e6')));
    f.rbox(f.b.s, px - 0.048, hv * 0.655, px + 0.048, hv * 0.825, 0.042, 0.028, wc(rgb('#4a7d44')));
  }

  // Offset 3rd-Storey Cleanroom R&D Penthouse + Cantilevered White Wing-Roof + 4-Sided Cool-Lab LED Reveal
  const pU0 = -hu * 0.76, pU1 = hu * 0.26;
  const pV0 = -hv * 0.72, pV1 = hv * 0.28;
  const y2 = windowedBlock(f, pU0, pV0, pU1, pV1, y1, 1, {
    wall: precast,
    trim: teal,
    roof: roofMem,
    win: rgb('#7aa6b8'),
    lit: activeLit,
    boarded,
    office: true,
    entrance: false,
    cornice: false,
    parapet: false,
    clutter: false,
    bayW: 0.14,
  }, seed + 23);
  // Cantilevered white wing-roof fascia projecting +0.075 past all 4 penthouse walls
  f.rbox(f.b.s, pU0 - 0.075, pV0 - 0.075, pU1 + 0.075, pV1 + 0.075, y2, 0.028, wc(rgb('#f0f3f6')), { top: roofMem });
  parapet(f, pU0 - 0.075, pV0 - 0.075, pU1 + 0.075, pV1 + 0.075, y2 + 0.028, 0.024, 0.022, teal);

  // 4-Sided Cool-Lab Architectural LED Reveal tucked cleanly under overhang (exact 0.218 cool office band!)
  if (activeLit > 0) {
    const ledCol = rgb('#b8e6f0');
    const ledY0 = y2 - 0.016, ledY1 = y2 - 0.002;
    const emitEdge = (cu: number, cv: number, nu: number, nv: number, span: number) => {
      const seg = span / 3;
      for (let i = 0; i < 3; i++) {
        const t0 = -span * 0.5 + i * seg + 0.02;
        const t1 = t0 + seg - 0.04;
        f.face(f.b.e, cu, cv, nu, nv, t0, t1, ledY0, ledY1, ledCol, 3.72, 0.008);
      }
    };
    emitEdge((pU0 + pU1) * 0.5, pV1, 0, 1, pU1 - pU0);
    emitEdge((pU0 + pU1) * 0.5, pV0, 0, -1, pU1 - pU0);
    emitEdge(pU1, (pV0 + pV1) * 0.5, 1, 0, pV1 - pV0);
    emitEdge(pU0, (pV0 + pV1) * 0.5, -1, 0, pV1 - pV0);
  }

  // Tilted Slate-Blue Solar Louver Array on penthouse roof (lifted luminance #47668a/#5c7da3 — no black holes!)
  const solarY = y2 + 0.034;
  const solCol = wc(rgb('#47668a'));
  const solEdge = wc(rgb('#c8d0d8'));
  for (const rowV of [pV0 + (pV1 - pV0) * 0.34, pV0 + (pV1 - pV0) * 0.70]) {
    const su0 = pU0 + 0.18, su1 = pU1 - 0.06;
    const svF = rowV + 0.09, svB = rowV - 0.09;
    f.quad(f.b.g, [su0, solarY + 0.01, svF], [su1, solarY + 0.01, svF], [su1, solarY + 0.072, svB], [su0, solarY + 0.072, svB], solCol);
    f.quad(f.b.m, [su0, solarY + 0.072, svB], [su1, solarY + 0.072, svB], [su1, solarY + 0.078, svB - 0.008], [su0, solarY + 0.078, svB - 0.008], solEdge);
    detail(f, () => {
      for (const lx of [su0 + 0.04, (su0 + su1) * 0.5, su1 - 0.04]) {
        f.box(f.b.m, lx, solarY, svB + 0.01, 0.012, 0.068, 0.012, wc(rgb('#5c6670')));
      }
    });
  }

  // East Cleanroom Mechanical Terrace: Twin Stainless HEPA Scrubbers + Cryo Cylinder + Overhead Ducting
  const mBase = y1 + 0.006;
  const scU = hu * 0.58;
  for (const sv of [-hv * 0.46, -hv * 0.08]) {
    f.cyl(f.b.m, scU, mBase, sv, 0.068, 0.24, steel, 10);
    f.dome(f.b.m, scU, mBase + 0.24, sv, 0.068, wc(rgb('#dde3e9')), 10, 4, 0.65);
    f.hcylU(f.b.m, pU1 - 0.02, scU, sv, mBase + 0.16, 0.022, wc(rgb('#9aa4ae')), 8);
  }
  // Tall white cryogenic nitrogen cylinder
  f.cyl(f.b.s, scU, mBase, hv * 0.28, 0.048, 0.29, wc(rgb('#eef2f6')), 10);
  f.dome(f.b.s, scU, mBase + 0.29, hv * 0.28, 0.048, wc(rgb('#eef2f6')), 10, 3, 0.7);
  f.hcylV(f.b.m, scU, -hv * 0.46, hv * 0.28, mBase + 0.16, 0.018, wc(rgb('#9aa4ae')), 8);

  // Corner Telemetry / Satellite Dish on penthouse roof
  const dU = pU0 + 0.12, dV = pV0 + 0.12;
  f.cyl(f.b.m, dU, solarY, dV, 0.014, 0.085, wc(rgb('#68737d')), 6);
  f.cyl(f.b.s, dU, solarY + 0.075, dV, 0.016, 0.048, wc(rgb('#eef2f6')), 8, 0.075);

  detail(f, () => {
    // Slim vertical architectural brise-soleil sun fins on +v and -u podium facades
    for (let i = 0; i < 6; i++) {
      const fu = u0 + 0.12 + i * ((u1 - u0 - 0.24) / 5);
      f.box(f.b.m, fu, 0.014 + FLOOR_H * 1.25, v1 + 0.016, 0.014, FLOOR_H * 0.85, 0.022, i % 2 === 0 ? wc(rgb('#d8dfe6')) : teal);
    }
    for (const sv of [-hv * 0.46, -hv * 0.08]) {
      propHoop(f, scU, sv, mBase + 0.1, 0.071, 0.012, teal, 10);
      propHoop(f, scU, sv, mBase + 0.2, 0.071, 0.012, teal, 10);
    }
    hvac(f, pU1 - 0.14, pV0 + 0.12, solarY, 0.11, 0.09, 0.045);
    car(f, -hu * 0.62, hv * 0.76, true, wc(rgb('#dce6ee')), 0.018);
    car(f, hu * 0.56, hv * 0.76, true, wc(rgb('#3b7f87')), 0.018);
    if (!boarded) lampPost(f, -hu * 0.84, hv * 0.84, 0.014, 0.14, activeLit > 0);
  });
}

// ============================================================================
// COMMERCIAL PARKS, TECH COMPANIES & MODERN INDUSTRIAL PARKS (6 new types)
// ============================================================================

/**
 * 12. Corporate Business Park (`business_park`): Landscaped U-shaped low/mid-rise
 * commercial-park headquarters framing a front entry courtyard with fountain, timber canopy,
 * ribbon-glass corporate wings, and framed rooftop pergola terrace.
 */
function buildBusinessPark(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty * 53;

  const y0 = 0.008;
  // Landscaped business-park lawn margin + clean central paved campus apron (non-overlapping bands)
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b8f5e')), 0, y0);
  const u0 = -hu * 0.84, u1 = hu * 0.84;
  const v0 = -hv * 0.82, v1 = hv * 0.82;
  f.rbox(f.b.s, u0, v0, u1, v1, y0, 0.006, wc(rgb('#c5bfb2')));
  const y1 = y0 + 0.006;

  const wallPal = [rgb('#d8d2c6'), rgb('#c8b6a2'), rgb('#ccd6dc'), rgb('#b87458')];
  const glassPal = [rgb('#487694'), rgb('#3d6a78'), rgb('#547e96')];
  const wall = wc(pick(wallPal, lot.r(71)));
  const glass = wc(pick(glassPal, lot.r(72)));
  const trim = wc(rgb('#e6e2da'));
  const roofMem = wc(rgb('#4f575f'));

  // Main rear corporate spine (2–3 floors) + two projecting side office wings forming a courtyard
  const fl = Math.min(3, 1 + lot.level);
  const spineV1 = -hv * 0.08;
  const spineTop = windowedBlock(f, u0 + 0.03, v0 + 0.03, u1 - 0.03, spineV1, y1, fl, {
    wall,
    trim,
    roof: roofMem,
    win: glass,
    bayW: 0.14,
    wFrac: 0.72,
    office: true,
    piers: true,
    lit: activeLit,
    boarded,
    clutter: false,
  }, seed);

  // Two lower flanking wings projecting forward on left and right
  const wingFl = Math.max(1, fl - 1);
  const wingW = (u1 - u0) * 0.28;
  const wingV0 = spineV1 + 0.008;
  const wingV1 = hv * 0.56;
  const leftTop = windowedBlock(f, u0 + 0.03, wingV0, u0 + 0.03 + wingW, wingV1, y1, wingFl, {
    wall: shade(wall, 0.96),
    trim,
    roof: roofMem,
    win: glass,
    bayW: 0.14,
    wFrac: 0.7,
    office: true,
    lit: activeLit,
    boarded,
    clutter: false,
  }, seed + 19);
  const rightTop = windowedBlock(f, u1 - 0.03 - wingW, wingV0, u1 - 0.03, wingV1, y1, wingFl, {
    wall: shade(wall, 0.96),
    trim,
    roof: roofMem,
    win: glass,
    bayW: 0.14,
    wFrac: 0.7,
    office: true,
    lit: activeLit,
    boarded,
    clutter: false,
  }, seed + 37);

  // Glazed central lobby drum + vertical metallic mullions + cantilevered entry canopy between wings
  const lobW = (u1 - u0) * 0.24;
  const lobH = FLOOR_H * 1.15;
  f.rbox(f.b.g, -lobW * 0.5, spineV1 + 0.008, lobW * 0.5, spineV1 + 0.14, y1, lobH, glass, {
    e: activeLit > 0 ? 0.18 : 0,
  });
  f.rbox(f.b.m, -lobW * 0.62, spineV1 + 0.008, lobW * 0.62, spineV1 + 0.18, y1 + lobH + 0.003, 0.016, trim);
  detail(f, () => {
    for (const frac of [-0.46, -0.16, 0.16, 0.46]) {
      f.box(f.b.m, frac * lobW, y1, spineV1 + 0.144, 0.008, lobH, 0.008, wc(rgb('#525b64')));
    }
    f.rbox(f.b.m, -lobW * 0.14, spineV1 + 0.142, lobW * 0.14, spineV1 + 0.166, y1, lobH * 0.62, wc(rgb('#3a4650')));
  });

  // Framed rooftop green sky-deck on left wing, timber pergola + skylight on right wing, & mechanical penthouse on main spine
  const pU0 = -hu * 0.36, pU1 = hu * 0.36;
  const pV0 = v0 + 0.12, pV1 = spineV1 - 0.1;
  if (pU1 - pU0 > 0.12 && pV1 - pV0 > 0.08) {
    f.rbox(f.b.s, pU0, pV0, pU1, pV1, spineTop + 0.004, 0.055, wc(rgb('#6b757e')), { top: trim });
  }
  // Crisp white-parapet green terrace on left wing
  parapet(f, u0 + 0.05, wingV0 + 0.02, u0 + 0.01 + wingW, wingV1 - 0.02, leftTop + 0.004, 0.018, 0.014, trim);
  f.rbox(f.b.s, u0 + 0.068, wingV0 + 0.038, u0 - 0.008 + wingW, wingV1 - 0.038, leftTop + 0.004, 0.008, wc(rgb('#5b8c52')));
  // Articulated right-wing rooftop pergola & central skylight (eliminates bare flat slab!)
  const rwU0 = u1 - 0.03 - wingW + 0.03, rwU1 = u1 - 0.06;
  const rwV0 = wingV0 + 0.03, rwV1 = wingV1 - 0.03;
  parapet(f, u1 - 0.01 - wingW, wingV0 + 0.02, u1 - 0.05, wingV1 - 0.02, rightTop + 0.004, 0.018, 0.014, trim);
  if (rwU1 - rwU0 > 0.09 && rwV1 - rwV0 > 0.12) {
    const skV0 = rwV0 + 0.03, skV1 = (rwV0 + rwV1) * 0.5 - 0.01;
    f.rbox(f.b.g, rwU0 + 0.02, skV0, rwU1 - 0.02, skV1, rightTop + 0.006, 0.022, glass, { e: activeLit > 0 ? 2.48 : 0 });
    detail(f, () => {
      const pgV0 = (rwV0 + rwV1) * 0.5 + 0.02, pgV1 = rwV1 - 0.02;
      if (pgV1 - pgV0 > 0.07) {
        const cedar = wc(rgb('#a4764c'));
        const py = rightTop + 0.005;
        for (const pu of [rwU0 + 0.02, rwU1 - 0.02]) {
          for (const pv of [pgV0, pgV1]) f.box(f.b.s, pu, py, pv, 0.009, 0.046, 0.009, cedar);
        }
        for (let k = 0; k < 3; k++) {
          const rv = pgV0 + (k / 2) * (pgV1 - pgV0);
          f.rbox(f.b.s, rwU0 + 0.015, rv - 0.004, rwU1 - 0.015, rv + 0.004, py + 0.046, 0.006, cedar);
        }
      }
    });
  }

  // Courtyard water feature (bright steady aqua night glow) + steady corporate monument sign
  const courtV = (wingV0 + wingV1) * 0.5 + 0.04;
  f.cyl(f.b.s, 0, y1, courtV, 0.075, 0.018, trim, 10);
  f.cyl(f.b.g, 0, y1 + 0.019, courtV, 0.058, 0.005, rgb('#3cb8d4'), 10, 0.058, undefined, activeLit > 0 ? 3.58 : 0);

  // Monument entrance sign by curb
  f.rbox(f.b.s, -hu * 0.42, hv * 0.66, -hu * 0.12, hv * 0.72, y1, 0.055, wc(rgb('#3c4650')));
  if (activeLit > 0) {
    f.face(f.b.e, -hu * 0.27, hv * 0.72, 0, 1, -hu * 0.12, hu * 0.12, y1 + 0.018, y1 + 0.042, rgb('#86e0f7'), 3.72, 0.004);
  }

  detail(f, () => {
    if (!boarded) {
      // Clipped hedge planters & café tables on left wing green sky-deck + courtyard benches & bollards
      const lwMid = u0 + 0.03 + wingW * 0.5;
      f.box(f.b.s, lwMid, leftTop + 0.012, wingV0 + 0.08, wingW * 0.5, 0.018, 0.036, wc(rgb('#467a3e')));
      f.cyl(f.b.s, lwMid, leftTop + 0.012, wingV1 - 0.1, 0.022, 0.022, trim, 6);
      for (const sgn of [-1, 1]) {
        bench(f, sgn * 0.12, courtV, false, y1);
        f.box(f.b.s, sgn * hu * 0.16, y1, hv * 0.76, 0.036, 0.022, 0.036, trim);
        f.box(f.b.s, sgn * hu * 0.16, y1 + 0.022, hv * 0.76, 0.026, 0.018, 0.026, wc(rgb('#467a3e')));
      }
      car(f, hu * 0.42, hv * 0.68, true, wc(rgb('#d8dde4')), y1);
      lampPost(f, -hu * 0.52, hv * 0.72, y1, 0.11, activeLit > 0);
      lampPost(f, hu * 0.52, hv * 0.72, y1, 0.11, activeLit > 0);
      flagPole(f, hu * 0.24, hv * 0.68, y1, 0.18, lot.civCol);
    }
  });
}

/**
 * 13. Retail & Auto Showroom (`showroom`): Double-height glazed corner commercial-park
 * showroom with curved/cantilevered forecourt canopy, illuminated branding pylon, and display plaza.
 */
function buildShowroom(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const y0 = 0.008;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8d8a84')), 0, y0);
  // Display apron in lighter concrete
  f.rbox(f.b.s, -hu * 0.88, hv * 0.14, hu * 0.88, hv * 0.86, y0, 0.005, wc(rgb('#ded6c6')));
  const y1 = y0 + 0.005;

  const accentPal = [rgb('#c83e36'), rgb('#2b6cb0'), rgb('#d68b28'), rgb('#2d8a68')];
  const accent = wc(pick(accentPal, lot.r(73)));
  const silver = wc(rgb('#e0e6ec'));
  const cladding = wc(rgb('#b8c2cc')); // lifted architectural aluminum cladding (art-director contrast polish)
  const slate = wc(rgb('#4f7088'));
  const glass = wc(rgb('#5c8ea8'));

  // Rear service & office solid box + front double-height glazed gallery pavilion
  const u0 = -hu * 0.82, u1 = hu * 0.82;
  const vBack = -hv * 0.82, vMid = -hv * 0.14, vFront = hv * 0.34;
  const hHall = FLOOR_H * 1.95;

  f.rbox(f.b.s, u0, vBack, u1, vMid, y0, hHall, cladding, { top: wc(rgb('#c6b99c')) });
  // Articulated 5th-facade parapet + centered skylight lantern (strictly disjoint from flanking HVAC zones!)
  parapet(f, u0 + 0.01, vBack + 0.01, u1 - 0.01, vMid - 0.01, y0 + hHall + 0.004, 0.022, 0.016, silver);
  const skHalfU = Math.min(hu * 0.34, (u1 - u0) * 0.28);
  f.rbox(f.b.g, -skHalfU, vBack + 0.11, skHalfU, vMid - 0.11, y0 + hHall + 0.006, 0.026, glass, {
    e: activeLit > 0 ? 2.48 : 0,
  });
  // Recessed side service-bay doors on +u and -u of the rear service wing
  const srvV = (vBack + vMid) * 0.5;
  const srvSpan = Math.min(0.11, (vMid - vBack) * 0.32);
  for (const [edge, nu] of [[u1, 1 as const], [u0, -1 as const]]) {
    f.face(f.b.s, edge, srvV, nu, 0, -srvSpan, srvSpan, y0 + 0.01, y0 + FLOOR_H * 1.05, wc(rgb('#343b42')), 0, 0.005);
  }
  // Glazed showroom hall cleanly forward of service block
  f.rbox(f.b.g, u0 + 0.02, vMid + 0.008, u1 - 0.02, vFront, y0, hHall * 0.92, glass, {
    e: activeLit > 0 ? 0.2 : 0,
  });
  // Crisp vertical aluminum mullions + framed dark-steel entrance portal vestibule + dramatic cantilevered fascia
  const roofY = y0 + hHall * 0.92 + 0.004;
  f.rbox(f.b.m, u0 - 0.02, vMid + 0.004, u1 + 0.02, vFront + 0.16, roofY, 0.032, silver);
  f.rbox(f.b.s, u0 - 0.02, vFront + 0.162, u1 + 0.02, vFront + 0.174, roofY + 0.005, 0.018, accent);
  const portW = Math.min(0.12, (u1 - u0) * 0.22);
  f.rbox(f.b.m, -portW * 0.5, vFront + 0.004, portW * 0.5, vFront + 0.036, y1, FLOOR_H * 1.12, slate);
  detail(f, () => {
    const mulN = Math.max(4, Math.round((u1 - u0) / 0.18));
    for (let i = 0; i <= mulN; i++) {
      const mu = u0 + 0.03 + (i / mulN) * (u1 - u0 - 0.06);
      if (Math.abs(mu) < portW * 0.55) continue;
      f.box(f.b.m, mu, y1, vFront + 0.005, 0.009, roofY - y1 - 0.004, 0.009, silver);
    }
    for (const sideU of [u0 + 0.015, u1 - 0.015]) {
      f.box(f.b.m, sideU, y1, (vMid + vFront) * 0.5, 0.009, roofY - y1 - 0.004, 0.009, silver);
    }
  });

  // Cantilever support columns on display apron
  for (const cu of [u0 + 0.08, 0, u1 - 0.08]) {
    f.cyl(f.b.m, cu, y1, vFront + 0.12, 0.014, roofY - y1, silver, 8);
  }

  // Tall corner illuminated showroom pylon sign
  const pU = hu * 0.72, pV = hv * 0.7;
  f.rbox(f.b.s, pU - 0.04, pV - 0.028, pU + 0.04, pV + 0.028, y1, 0.28, slate);
  f.rbox(f.b.s, pU - 0.044, pV - 0.032, pU + 0.044, pV + 0.032, y1 + 0.282, 0.024, accent);
  if (activeLit > 0) {
    f.face(f.b.e, pU, pV + 0.029, 0, 1, -0.032, 0.032, y1 + 0.16, y1 + 0.26, rgb('#fff2c4'), 2.85, 0.004);
  }

  detail(f, () => {
    if (!boarded) {
      // Display vehicles / showcase items, forecourt bollards, planters & dealer flag
      car(f, -hu * 0.44, hv * 0.62, true, accent, y1);
      car(f, -hu * 0.06, hv * 0.62, true, silver, y1);
      car(f, hu * 0.3, hv * 0.62, true, wc(rgb('#2f6494')), y1);
      for (const bu of [-hu * 0.66, -hu * 0.24, hu * 0.14]) {
        f.cyl(f.b.m, bu, y1, hv * 0.82, 0.008, 0.032, silver, 6);
      }
      f.box(f.b.s, -hu * 0.72, y1, hv * 0.76, 0.056, 0.024, 0.056, silver);
      f.box(f.b.s, -hu * 0.72, y1 + 0.024, hv * 0.76, 0.044, 0.018, 0.044, wc(rgb('#467a3e')));
      flagPole(f, -hu * 0.78, hv * 0.46, y1, 0.18, accent);
      // Disjoint flanking rooftop HVAC units strictly clear of centered skylight & parapet
      const clearSpan = (u1 - 0.04) - (skHalfU + 0.03);
      if (clearSpan > 0.08 && vMid - vBack > 0.18) {
        const hvU = skHalfU + 0.03 + clearSpan * 0.5;
        const hvW = Math.min(0.11, clearSpan * 0.72);
        const hvD = Math.min(0.1, (vMid - vBack - 0.1) * 0.5);
        hvac(f, -hvU, srvV, y0 + hHall + 0.004, hvW, hvD, 0.042);
        hvac(f, hvU, srvV, y0 + hHall + 0.004, hvW, hvD, 0.042);
      }
    }
  });
  detail(f, () => {
    // a coloured band along the canopy roof, the dealer's name on the pylon and bay lines on the apron
    paint(f, u0 + 0.02, vFront + 0.06, u1 - 0.02, vFront + 0.11, roofY + 0.0345, accent);
    signBoard(f, pU, pV + 0.028, 0, 1, -0.032, 0.032, y1 + 0.075, y1 + 0.135, silver, accent, 3);
    stripes(f, -hu * 0.64, hu * 0.5, hv * 0.52, hv * 0.72, y1 + 0.0025, 4, 0.012, silver);
  });

  // Workshop windows and doors round the service block, plus planting at the edge of the display apron.
  const rearH = y0 + hHall;
  framedWindows(f, right(u1, srvV), -(vMid - vBack) * 0.4, (vMid - vBack) * 0.4, rearH - 0.068, rearH - 0.03, 3, activeLit, { frame: silver, seed: 3 });
  framedWindows(f, left(u0, srvV), -(vMid - vBack) * 0.4, (vMid - vBack) * 0.4, rearH - 0.068, rearH - 0.03, 3, activeLit, { frame: silver, seed: 4 });
  framedWindows(f, back(vBack), u0 + 0.05, u1 - 0.05, rearH - 0.068, rearH - 0.03, 5, activeLit, { frame: silver, seed: 5 });
  rollerDoor(f, back(vBack), -hu * 0.34, y0, 0.13, 0.095, wc(rgb('#8c969e')), slate);
  sideDoor(f, back(vBack), hu * 0.4, y0, accent, { canopy: accent });
  downpipe(f, back(vBack), u0 + 0.012, y0, rearH);
  downpipe(f, back(vBack), u1 - 0.012, y0, rearH);
  flowerBed(f, -hu * 0.88, hv * 0.88, -hu * 0.56, hv * 0.93, y0, 17);
  if (!boarded) bins(f, hu * 0.04, -hv + 0.045, y0, 2);
}

/**
 * 14. Tech Hub & Data Center (`data_center`): Sleek clean-tech hyperscale cloud & R&D
 * campus with ribbed silver-slate server block, glazed front innovation bridge, rooftop chiller
 * bank + solar PV array, and cool cyan architectural status strip.
 */
function buildDataCenter(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const y0 = 0.008;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#90928c')), 0, y0);

  const shell = wc(rgb('#c8d2dc'));
  const darkRib = wc(rgb('#4d5866'));
  const glass = wc(rgb('#3c728c'));
  const cyan = rgb('#4ce0ff');

  // Main fortified windowless server hall
  const u0 = -hu * 0.84, u1 = hu * 0.84;
  const v0 = -hv * 0.8, v1 = hv * 0.28;
  const hallH = FLOOR_H * (1.8 + Math.min(2, lot.level) * 0.55);
  f.rbox(f.b.s, u0, v0, u1, v1, y0, hallH, shell, { top: wc(rgb('#8d9fae')) });

  // Vertical ribbed cooling louver fins on outer walls
  const ribN = Math.max(4, Math.round((u1 - u0) / 0.14));
  for (let i = 0; i < ribN; i++) {
    const ru = u0 + 0.05 + (i + 0.5) * ((u1 - u0 - 0.1) / ribN);
    f.box(f.b.m, ru, y0 + 0.02, v1 + 0.012, 0.018, hallH - 0.05, 0.016, darkRib);
  }

  // Front glazed R&D & network operations wing
  const opsH = FLOOR_H * 1.45;
  const opsV0 = v1 + 0.025, opsV1 = hv * 0.66;
  f.rbox(f.b.g, -hu * 0.58, opsV0, hu * 0.58, opsV1, y0, opsH, glass, {
    e: activeLit > 0 ? 0.19 : 0,
  });
  f.rbox(f.b.m, -hu * 0.62, opsV0 - 0.01, hu * 0.62, opsV1 + 0.02, y0 + opsH + 0.004, 0.02, shell);

  // Cool cyan steady architectural accent line along upper parapet (bright pure-hue 3.85, zero flicker)
  if (activeLit > 0) {
    f.rbox(f.b.e, u0 + 0.04, v1 + 0.014, u1 - 0.04, v1 + 0.026, y0 + hallH - 0.036, 0.014, cyan, { e: 3.85 });
  }

  // Rooftop chiller row + solar panel array cleanly elevated on roof
  const roofY = y0 + hallH + 0.005;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, roofY, 0.024, 0.018, shell);
  for (let i = 0; i < 3; i++) {
    const cu = u0 + 0.16 + i * ((u1 - u0 - 0.32) / 2);
    f.rbox(f.b.m, cu - 0.06, v0 + 0.08, cu + 0.06, v0 + 0.24, roofY, 0.055, wc(rgb('#7c8894')));
  }
  // Solar PV panel bank on front half of roof
  f.rbox(f.b.g, u0 + 0.08, v0 + 0.3, u1 - 0.08, v1 - 0.08, roofY + 0.006, 0.014, wc(rgb('#264266')));

  detail(f, () => {
    // Wrap vertical cooling louver fins onto +u/-u side walls, ops-wing mullions/canopy, chiller fans & backup generator
    const sideN = Math.max(3, Math.round((v1 - v0) / 0.18));
    for (let i = 0; i < sideN; i++) {
      const rv = v0 + 0.06 + (i + 0.5) * ((v1 - v0 - 0.12) / sideN);
      f.box(f.b.m, u0 - 0.012, y0 + 0.02, rv, 0.014, hallH - 0.05, 0.016, darkRib);
      f.box(f.b.m, u1 + 0.012, y0 + 0.02, rv, 0.014, hallH - 0.05, 0.016, darkRib);
    }
    for (const mu of [-hu * 0.38, -hu * 0.14, hu * 0.14, hu * 0.38]) {
      f.box(f.b.m, mu, y0, opsV1 + 0.004, 0.009, opsH, 0.008, shell);
    }
    f.rbox(f.b.m, -hu * 0.24, opsV1 + 0.004, hu * 0.24, opsV1 + 0.055, y0 + opsH * 0.72, 0.01, darkRib);
    for (let i = 0; i < 3; i++) {
      const cu = u0 + 0.16 + i * ((u1 - u0 - 0.32) / 2);
      f.cyl(f.b.m, cu, roofY + 0.055, v0 + 0.16, 0.036, 0.012, darkRib, 8);
    }
    // Backup generator enclosure on side apron + security bollards
    if (hv * 0.76 - opsV1 > 0.08) {
      for (const bu of [-hu * 0.2, 0, hu * 0.2]) f.cyl(f.b.m, bu, y0, opsV1 + 0.07, 0.008, 0.032, shell, 6);
    }
    if (u1 - hu * 0.62 > 0.12) {
      f.rbox(f.b.m, hu * 0.64, opsV0, u1 - 0.02, opsV1 - 0.02, y0, 0.062, wc(rgb('#6b7784')));
    }
    // Perimeter security fence + lamps
    fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, 0.035, darkRib, 0.24, y0);
    if (!boarded) {
      lampPost(f, -hu * 0.72, hv * 0.78, y0, 0.11, activeLit > 0);
      lampPost(f, hu * 0.72, hv * 0.78, y0, 0.11, activeLit > 0);
    }
  });
  detail(f, () => {
    // the operator's sign over the ops wing and clipped planting along the frontage
    signBoard(f, 0, opsV1 + 0.02, 0, 1, -0.11, 0.11, y0 + opsH - 0.052, y0 + opsH - 0.008, darkRib, cyan, 4);
    for (const su of [-1, 1]) paint(f, su * hu * 0.75 - 0.075, hv * 0.72, su * hu * 0.75 + 0.075, hv * 0.86, y0 + 0.0025, wc(rgb('#6d9448')));
  });

  // The back of the hall: louvre panels, loading bay, staff entrance and rainwater pipes.
  pilasters(f, back(v0), u0 + 0.06, -hu * 0.24, y0 + 0.02, y0 + hallH - 0.04, 5, darkRib, 0.016);
  pilasters(f, back(v0), hu * 0.3, u1 - 0.06, y0 + 0.02, y0 + hallH - 0.04, 5, darkRib, 0.016);
  rollerDoor(f, back(v0), -hu * 0.04, y0, 0.12, 0.1, wc(rgb('#8c969e')), darkRib);
  sideDoor(f, back(v0), hu * 0.18, y0, darkRib, { canopy: darkRib });
  downpipe(f, back(v0), u0 + 0.012, y0, y0 + hallH);
  downpipe(f, back(v0), u1 - 0.012, y0, y0 + hallH);
  roofDuct(f, u0 + 0.06, v0 + 0.262, u1 - 0.06, v0 + 0.29, roofY);
}

/**
 * 15. Fulfillment & Cold-Storage Hub (`logistics_hub`): Wide modern industrial-park
 * fulfillment warehouse with insulated concrete walls, color-coded logistics band, multi-bay
 * dock levelers, backed-in semi trailers, cold-chain condenser row, and glass dispatch office.
 */
function buildLogisticsHub(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const y0 = 0.008;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7f848a')), 0, y0);

  const stripePal = [rgb('#d97724'), rgb('#2968a8'), rgb('#2b7d5e'), rgb('#b83c32')];
  const stripe = wc(pick(stripePal, lot.r(74)));
  const wall = wc(rgb('#d8dce0'));
  const roofCol = wc(rgb('#c2b7a0'));
  const dockDark = wc(rgb('#2a3036'));

  // Main fulfillment warehouse box sitting on rear 62% of parcel; front 38% is truck court
  const u0 = -hu * 0.88, u1 = hu * 0.88;
  const v0 = -hv * 0.86, v1 = hv * 0.2;
  const whH = FLOOR_H * 1.9;
  f.rbox(f.b.s, u0, v0, u1, v1, y0, whH, wall, { top: roofCol });

  // Signature logistics horizontal fascia band proud of +v wall
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.012, y0 + whH - 0.048, 0.032, stripe);

  // Loading dock doors + yellow bumper seals + cantilevered rain canopy
  const bays = Math.max(3, Math.round((u1 - u0) / 0.28));
  const baySpan = (u1 - u0 - 0.28) / bays;
  const dockStartU = u0 + 0.22;
  for (let i = 0; i < bays; i++) {
    const bu = dockStartU + (i + 0.5) * baySpan;
    f.face(f.b.s, bu, v1, 0, 1, -baySpan * 0.32, baySpan * 0.32, y0 + 0.01, y0 + 0.095, dockDark, 0, 0.006);
  }
  f.rbox(f.b.m, dockStartU - 0.02, v1 + 0.008, u1 - 0.04, v1 + 0.075, y0 + 0.11, 0.012, wc(rgb('#4d555e')));

  // Corner glazed dispatch office mezzanine on left front corner
  f.rbox(f.b.g, u0 + 0.02, v1 + 0.014, u0 + 0.2, v1 + 0.11, y0, FLOOR_H * 1.15, wc(rgb('#4c7a96')), {
    e: activeLit > 0 ? 0.19 : 0,
  });
  f.rbox(f.b.s, u0 + 0.01, v1 + 0.01, u0 + 0.21, v1 + 0.12, y0 + FLOOR_H * 1.15 + 0.003, 0.014, stripe);

  // Rooftop skylights + framed perimeter parapet + cold-storage chiller units (5th-facade polish)
  const roofY = y0 + whH + 0.005;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, roofY, 0.022, 0.016, wc(rgb('#e2e6ea')));
  for (let i = 0; i < 3; i++) {
    const su = u0 + 0.18 + i * ((u1 - u0 - 0.36) / 2);
    f.rbox(f.b.g, su - 0.055, v0 + 0.12, su + 0.055, v1 - 0.12, roofY, 0.022, wc(rgb('#88b2cc')));
  }

  // Far-LOD readable yard floodlight beacon
  if (activeLit > 0) {
    f.box(f.b.e, u0 + 0.08, y0 + 0.18, hv * 0.78, 0.028, 0.014, 0.028, rgb('#fff0c2'), { e: 2.8 });
  }

  detail(f, () => {
    f.cyl(f.b.m, u0 + 0.08, y0, hv * 0.78, 0.008, 0.175, wc(rgb('#788088')), 6);
    if (!boarded) {
      lorry(f, dockStartU + baySpan * 0.5, v1 + 0.19, y0, false, stripe, wc(rgb('#dce2e8')));
      if (bays >= 3) lorry(f, dockStartU + baySpan * 2.5, v1 + 0.19, y0, false, wc(rgb('#dce2e8')), stripe);
      propPallet(f, u1 - 0.12, hv * 0.7, y0, wc(rgb('#c49658')));
      propForklift(f, -hu * 0.25, hv * 0.68, y0, 1, wc(rgb('#e2a628')));
    }
  });
  detail(f, () => {
    // dock lane lines in the truck court
    stripes(f, dockStartU, u1 - 0.04, v1 + 0.12, hv * 0.82, y0 + 0.0025, bays + 1, 0.012, wc(rgb('#f0c84c')));
  });

  // Slatted dock doors, panel joints, staff entrance with office windows and goods waiting to load.
  for (let i = 0; i < bays; i++) {
    const bu = dockStartU + (i + 0.5) * baySpan;
    rollerDoor(f, front(v1 + 0.0045), bu, y0 + 0.006, baySpan * 0.58, 0.074, wc(rgb('#8c969e')), dockDark);
  }
  const midV = (v0 + v1) / 2, halfV = (v1 - v0) / 2;
  const joint = wc(rgb('#aab0b6'));
  pilasters(f, back(v0), u0 + 0.02, u1 - 0.02, y0, y0 + whH - 0.012, 7, joint);
  pilasters(f, left(u0, midV), -halfV + 0.02, halfV - 0.02, y0, y0 + whH - 0.012, 4, joint);
  framedWindows(f, right(u1, midV), -halfV + 0.04, halfV - 0.13, y0 + 0.035, y0 + 0.08, 3, activeLit, { frame: stripe, seed: 7 });
  sideDoor(f, right(u1, midV), halfV - 0.065, y0, stripe, { canopy: stripe });
  course(f, back(v0), u0, u1, y0 + whH - 0.048, 0.03, stripe, 0.008);
  downpipe(f, right(u1, midV), -halfV + 0.012, y0, y0 + whH);
  downpipe(f, left(u0, midV), halfV - 0.01, y0, y0 + whH);
  if (!boarded) {
    palletStack(f, u1 - 0.05, v1 + 0.06, y0, 2, wc(rgb('#c49658')));
    bollards(f, -hu * 0.5, hu * 0.7, hv * 0.9, y0, 5);
  }
}

/**
 * 16. Biotech & Pharma Lab (`pharma_lab`): Crisp white aluminum & glass life-sciences
 * cleanroom campus with twin stainless bioreactor tanks, arched glass research wing, and
 * landscaped industrial-park buffer.
 */
function buildPharmaLab(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 83 + lot.ty * 47;

  const y0 = 0.008;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b9468')), 0, y0);
  f.rbox(f.b.s, -hu * 0.84, -hv * 0.82, hu * 0.84, hv * 0.82, y0, 0.006, wc(rgb('#cfd4d8')));
  const y1 = y0 + 0.006;

  const white = wc(rgb('#eef2f6'));
  const teal = wc(rgb('#2c9492'));
  const glass = wc(rgb('#528ea6'));
  const steel = wc(rgb('#bfc8d2'));

  // Main 2-storey white lab block on left/center
  const u0 = -hu * 0.8, u1 = hu * 0.26;
  const v0 = -hv * 0.76, v1 = hv * 0.44;
  const labTop = windowedBlock(f, u0, v0, u1, v1, y1, Math.min(3, 1 + lot.level), {
    wall: white,
    trim: teal,
    roof: wc(rgb('#5e6b74')),
    win: glass,
    bayW: 0.14,
    wFrac: 0.72,
    office: true,
    lit: activeLit,
    boarded,
    clutter: false,
  }, seed);

  // Rooftop air-handling unit & glass skylight atrium
  f.rbox(f.b.s, u0 + 0.08, v0 + 0.08, u1 - 0.08, v0 + 0.28, labTop + 0.004, 0.06, wc(rgb('#d4dce2')), { top: white });
  f.rbox(f.b.g, u0 + 0.1, v0 + 0.34, u1 - 0.1, v1 - 0.1, labTop + 0.004, 0.032, glass, {
    e: activeLit > 0 ? 0.18 : 0,
  });

  // East sterile bioreactor tank pad (3 gleaming stainless vessels + overhead pipe bridge)
  const tankU = hu * 0.56;
  f.rbox(f.b.s, hu * 0.32, -hv * 0.68, hu * 0.8, hv * 0.32, y1, 0.016, wc(rgb('#8c96a0')));
  for (const tv of [-hv * 0.46, -hv * 0.12, hv * 0.16]) {
    f.cyl(f.b.m, tankU, y1 + 0.017, tv, 0.064, 0.22, steel, 10);
    f.dome(f.b.m, tankU, y1 + 0.237, tv, 0.064, white, 10, 4, 0.7);
  }
  f.hcylU(f.b.m, u1 - 0.01, tankU, -hv * 0.12, y1 + 0.17, 0.018, teal, 8);

  // Clean glass entrance vestibule + steady green-teal bio accent
  f.rbox(f.b.g, -hu * 0.48, v1 + 0.008, hu * 0.06, hv * 0.66, y1, FLOOR_H * 1.1, glass, {
    e: activeLit > 0 ? 0.2 : 0,
  });
  f.rbox(f.b.s, -hu * 0.52, v1 + 0.006, hu * 0.1, hv * 0.68, y1 + FLOOR_H * 1.1 + 0.003, 0.018, teal);
  if (activeLit > 0) {
    f.face(f.b.e, -hu * 0.21, hv * 0.68, 0, 1, -0.1, 0.1, y1 + FLOOR_H * 1.1 + 0.006, y1 + FLOOR_H * 1.1 + 0.018, rgb('#78f2e4'), 2.9, 0.004);
  }

  detail(f, () => {
    if (!boarded) {
      car(f, hu * 0.48, hv * 0.66, true, white, y1);
      lampPost(f, -hu * 0.68, hv * 0.72, y1, 0.11, activeLit > 0);
      lampPost(f, hu * 0.68, hv * 0.72, y1, 0.11, activeLit > 0);
    }
  });
}

/**
 * 17. Auto & Machinery Assembly Plant (`auto_plant`): Wide-span industrial assembly hall
 * with twin north-light monitor ridges, steel stamping bay, dual paint-shop vent stacks,
 * glazed engineering office, and finished vehicle staging rows on the front apron.
 */
function buildAutoPlant(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const y0 = 0.008;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7c7f80')), 0, y0);

  const bodyCol = wc(pick([rgb('#8399ab'), rgb('#a88a70'), rgb('#749498')], lot.r(75)));
  const trim = wc(rgb('#d2d8de'));
  const accent = wc(pick([rgb('#c94a34'), rgb('#d69324'), rgb('#2e6ea6')], lot.r(76)));

  // Expansive main assembly hall
  const u0 = -hu * 0.88, u1 = hu * 0.88;
  const v0 = -hv * 0.86, v1 = hv * 0.24;
  const hallH = FLOOR_H * 2.15;
  f.rbox(f.b.s, u0, v0, u1, v1, y0, hallH, bodyCol, { top: wc(rgb('#a49c8a')) });

  // Twin elevated rooftop clerestory monitors running along U
  const roofY = y0 + hallH + 0.004;
  for (const mv of [v0 + (v1 - v0) * 0.28, v0 + (v1 - v0) * 0.72]) {
    f.rbox(f.b.s, u0 + 0.06, mv - 0.08, u1 - 0.06, mv + 0.08, roofY, 0.052, trim, { top: wc(rgb('#b4654c')) });
    f.face(f.b.g, 0, mv + 0.08, 0, 1, -(u1 - u0) * 0.44, (u1 - u0) * 0.44, roofY + 0.01, roofY + 0.044, wc(rgb('#78a6c4')), activeLit > 0 ? 0.2 : 0, 0.004);
  }

  // Dual paint-shop exhaust stacks at rear corners
  for (const su of [u0 + 0.14, u0 + 0.34]) {
    chimneyStack(f, su, v0 + 0.12, roofY, 0.22, wc(rgb('#8b939c')), 0.045, !boarded && activeLit > 0);
  }

  // High-visibility safety stripe + wide overhead roll-up assembly bay doors
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.012, y0 + hallH - 0.045, 0.028, accent);
  for (const du of [-hu * 0.48, 0, hu * 0.48]) {
    f.face(f.b.s, du, v1, 0, 1, -0.1, 0.1, y0 + 0.01, y0 + 0.12, wc(rgb('#2b3138')), 0, 0.005);
  }

  // Front glazed engineering office annex on right side
  f.rbox(f.b.g, hu * 0.32, v1 + 0.02, hu * 0.84, hv * 0.56, y0, FLOOR_H * 1.25, wc(rgb('#4d7d99')), {
    e: activeLit > 0 ? 0.19 : 0,
  });
  f.rbox(f.b.s, hu * 0.3, v1 + 0.016, hu * 0.86, hv * 0.58, y0 + FLOOR_H * 1.25 + 0.003, 0.016, trim);

  detail(f, () => {
    if (!boarded) {
      // Finished vehicles staged on the front delivery apron
      car(f, -hu * 0.64, hv * 0.66, true, accent, y0);
      car(f, -hu * 0.34, hv * 0.66, true, trim, y0);
      car(f, -hu * 0.04, hv * 0.66, true, wc(rgb('#366fa1')), y0);
      lampPost(f, -hu * 0.8, hv * 0.8, y0, 0.12, activeLit > 0);
      lampPost(f, hu * 0.8, hv * 0.8, y0, 0.12, activeLit > 0);
    }
  });
  detail(f, () => {
    // test lane and parking bays on the delivery apron
    stripes(f, -hu * 0.79, hu * 0.11, hv * 0.55, hv * 0.77, y0 + 0.0025, 4, 0.012, trim);
    paint(f, -hu * 0.82, v1 + 0.09, hu * 0.24, v1 + 0.105, y0 + 0.0025, wc(rgb('#f0c84c')));
  });

  // Slatted assembly doors, sheet-metal ribs, a high window band and the staff door.
  for (const du of [-hu * 0.48, 0, hu * 0.48]) {
    rollerDoor(f, front(v1 + 0.0045), du, y0 + 0.004, 0.18, 0.1, wc(rgb('#77828c')), accent);
  }
  const midV = (v0 + v1) / 2, halfV = (v1 - v0) / 2;
  const rib = shade(bodyCol, 0.82);
  pilasters(f, back(v0), u0 + 0.02, u1 - 0.02, y0, y0 + hallH * 0.6, 9, rib);
  pilasters(f, left(u0, midV), -halfV + 0.02, halfV - 0.02, y0, y0 + hallH * 0.6, 5, rib);
  pilasters(f, right(u1, midV), -halfV + 0.02, halfV - 0.14, y0, y0 + hallH * 0.6, 4, rib);
  framedWindows(f, back(v0), u0 + 0.05, u1 - 0.05, y0 + hallH * 0.68, y0 + hallH * 0.82, 6, activeLit, { frame: trim, seed: 9 });
  framedWindows(f, left(u0, midV), -halfV + 0.05, halfV - 0.05, y0 + hallH * 0.68, y0 + hallH * 0.82, 3, activeLit, { frame: trim, seed: 10 });
  framedWindows(f, right(u1, midV), -halfV + 0.05, halfV - 0.05, y0 + hallH * 0.68, y0 + hallH * 0.82, 3, activeLit, { frame: trim, seed: 11 });
  sideDoor(f, right(u1, midV), halfV - 0.065, y0, accent, { canopy: accent });
  downpipe(f, right(u1, midV), -halfV + 0.012, y0, y0 + hallH);
  downpipe(f, left(u0, midV), halfV - 0.01, y0, y0 + hallH);
  if (!boarded) {
    palletStack(f, hu * 0.86, v1 + 0.08, y0, 2, wc(rgb('#a8b2bc')));
    drums(f, -hu * 0.82, v1 + 0.08, y0, 3, accent);
  }
}

/**
 * 18. Steel Mill & Rolling Works (`steel_mill`): Heavy industrial rolling hall, twin
 * blast furnace towers, cowper hot-blast stoves, slag crane bay, and molten furnace glow.
 */
function buildSteelMill(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const y0 = 0.008;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b6e72')), 0, y0);
  const millSteel = wc(rgb('#535b64'));
  const roofCol = wc(rgb('#3b424a'));
  const rustTrim = wc(rgb('#b85228'));

  // Main long-span rolling mill shed + stepped clerestory monitor
  const hallH = FLOOR_H * 2.2;
  f.rbox(f.b.s, -hu + 0.08, -hv * 0.12, hu * 0.35, hv * 0.52, y0, hallH, millSteel, { top: roofCol });
  f.rbox(f.b.s, -hu + 0.14, hv * 0.05, hu * 0.28, hv * 0.32, y0 + hallH, 0.06, rustTrim, { top: roofCol });
  if (activeLit > 0) {
    f.box(f.b.e, -hu * 0.3, y0 + hallH + 0.025, hv * 0.18, hu * 0.65, 0.02, 0.01, rgb('#ff9f43'), { e: 0.35 });
  }

  // Twin blast furnace towers & cowper stove domes on East yard
  const bx = hu * 0.58;
  for (const [bz, fh] of [
    [-hv * 0.36, 0.38],
    [hv * 0.18, 0.3],
  ] as const) {
    f.cyl(f.b.m, bx, y0, bz, 0.12, fh, rustTrim, 10);
    f.cyl(f.b.m, bx, y0 + fh, bz, 0.08, 0.06, millSteel, 8);
    f.cyl(f.b.s, bx - 0.12, y0, bz + 0.06, 0.05, fh * 0.72, millSteel, 8);
    if (activeLit > 0) {
      f.box(f.b.e, bx, y0 + 0.05, bz + 0.122, 0.08, 0.04, 0.01, rgb('#ff6b2c'), { e: 2.6 });
    }
  }
  chimneyStack(f, -hu * 0.74, -hv * 0.54, y0, 0.36, rustTrim, 0.052, !boarded && activeLit > 0);

  detail(f, () => {
    // Coiled steel rolls & iron ore bunkers staged outside
    for (let k = -1; k <= 1; k++) {
      f.cyl(f.b.m, -hu * 0.45 + k * 0.16, y0, hv * 0.72, 0.042, 0.06, wc(rgb('#cbd5e1')), 8);
    }
    cargoCrates(f, hu * 0.5, hv * 0.68, y0, 1, { count: 3 });
    lampPost(f, -hu * 0.8, hv * 0.8, y0, 0.12, activeLit > 0);
  });

  // Corrugated walls and works windows on the mill, charging bays, a rail spur, an overhead crane over the
  // slab yard, coil and plate stock, and a gatehouse with its fence.
  const mu0 = -hu + 0.08, mu1 = hu * 0.35, mv0 = -hv * 0.12, mv1 = hv * 0.52;
  const mcu = (mu0 + mu1) / 2, mhu = (mu1 - mu0) / 2, mcv = (mv0 + mv1) / 2, mhv = (mv1 - mv0) / 2;
  const rib = wc(rgb('#69737e'));
  pilasters(f, front(mv1, mcu), -mhu + 0.03, mhu - 0.03, y0, y0 + hallH - 0.012, 9, rib);
  pilasters(f, back(mv0, mcu), -mhu + 0.03, mhu - 0.03, y0, y0 + hallH - 0.012, 9, rib);
  pilasters(f, left(mu0, mcv), -mhv + 0.03, mhv - 0.03, y0, y0 + hallH - 0.012, 6, rib);
  framedWindows(f, back(mv0 - 0.012, mcu), -mhu + 0.08, mhu - 0.08, y0 + hallH * 0.58, y0 + hallH * 0.76, 5, activeLit, { frame: rustTrim, seed: 13 });
  framedWindows(f, left(mu0 - 0.012, mcv), -mhv + 0.06, mhv - 0.06, y0 + hallH * 0.58, y0 + hallH * 0.76, 4, activeLit, { frame: rustTrim, seed: 14 });
  for (const du of [-0.34, 0.02, 0.38]) rollerDoor(f, front(mv1 + 0.0065, mcu), du, y0, 0.2, 0.14, wc(rgb('#2b3138')), rustTrim);
  roofVents(f, y0 + hallH, [[mu0 + 0.14, mv0 + 0.05], [mcu, mv0 + 0.05], [mu1 - 0.14, mv0 + 0.05]]);
  detail(f, () => {
    // Rail spur across the yard, with sleepers
    const rail = wc(rgb('#2e3338'));
    for (let i = 0; i < 6; i++) f.box(f.b.s, -hu * 0.62 + i * hu * 0.255, y0, -hv * 0.52, 0.03, 0.006, 0.13, wc(rgb('#5a463a')));
    for (const dv of [-0.04, 0.04]) f.box(f.b.m, hu * 0.045, y0 + 0.006, -hv * 0.52 + dv, hu * 1.39, 0.008, 0.012, rail); // stops short of the chimney
    // Gantry crane over the slab yard
    const yellow = wc(rgb('#e2a628'));
    for (const cu of [-hu * 0.66, hu * 0.14]) {
      for (const cv of [-hv * 0.78, -hv * 0.3]) f.box(f.b.m, cu, y0, cv, 0.026, 0.24, 0.026, yellow);
      f.box(f.b.m, cu, y0 + 0.24, -hv * 0.54, 0.03, 0.022, hv * 0.52, yellow);
    }
    f.box(f.b.m, -hu * 0.26, y0 + 0.262, -hv * 0.54, hu * 0.84, 0.03, 0.04, yellow);
    f.box(f.b.m, -hu * 0.34, y0 + 0.242, -hv * 0.54, 0.07, 0.02, 0.06, rail);
    f.box(f.b.m, -hu * 0.34, y0 + 0.13, -hv * 0.54, 0.005, 0.112, 0.005, rail);
    f.box(f.b.s, -hu * 0.34, y0 + 0.108, -hv * 0.54, 0.16, 0.022, 0.05, rustTrim);
    // Rolled slabs in stacks, and finished coils on their sides
    for (const [su, n] of [[-hu * 0.52, 3], [-hu * 0.1, 2]]) {
      for (let k = 0; k < n; k++) f.box(f.b.s, su, y0 + k * 0.026, -hv * 0.72, 0.2, 0.022, 0.1, wc(k % 2 ? rgb('#8c6a5a') : rgb('#9aa4ae')));
    }
    for (let i = 0; i < 3; i++) f.hcylV(f.b.m, hv * 0.62, hv * 0.72, -hu * 0.8 + i * 0.1, y0 + 0.04, 0.038, wc(rgb('#aab4c0')), 6);
    // Hot-blast main from the furnaces into the mill
    f.hcylU(f.b.m, mu1 - 0.01, bx - 0.14, hv * 0.3, y0 + 0.17, 0.028, rustTrim, 8);
    f.box(f.b.m, (mu1 + bx - 0.14) / 2, y0, hv * 0.3, 0.02, 0.145, 0.02, millSteel);
    // Gatehouse
    f.rbox(f.b.s, hu * 0.56, hv * 0.62, hu * 0.74, hv * 0.76, y0, 0.085, wc(rgb('#c9bfa8')), { top: roofCol });
  });
  framedWindows(f, front(hv * 0.76, hu * 0.65), -0.07, 0.07, y0 + 0.03, y0 + 0.064, 2, activeLit, { frame: rustTrim, seed: 15 });
  sideDoor(f, left(hu * 0.56, hv * 0.69), 0, y0, rustTrim, { width: 0.038, height: 0.064 });
  detail(f, () => fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, 0.045, wc(rgb('#3d454e')), 0.34, y0));
}

/**
 * 19. Semiconductor Cleanroom Fab (`semiconductor_fab`): Zero-smog ultra-clean white &
 * cyan-glazed wafer fabrication campus with rooftop HEPA filtration pods & solar arrays.
 */
function buildSemiconductorFab(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const y0 = 0.008;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#cbd5e1')), 0, y0);
  const cleanWhite = wc(rgb('#f1f5f9'));
  const cyanAccent = wc(rgb('#06b6d4'));
  const glass = wc(rgb('#38bdf8'));
  const darkMetal = wc(rgb('#334155'));

  // Main ISO cleanroom fabrication block
  const fabH = FLOOR_H * 1.9;
  f.rbox(f.b.s, -hu * 0.82, -hv * 0.72, hu * 0.82, hv * 0.38, y0, fabH, cleanWhite, { top: wc(rgb('#e2e8f0')) });
  // Signature glowing cyan cleanroom band + frosted glass curtain vestibule
  f.rbox(f.b.s, -hu * 0.84, -hv * 0.74, hu * 0.84, hv * 0.4, y0 + fabH - 0.04, 0.036, darkMetal);
  if (activeLit > 0) {
    f.box(f.b.e, 0, y0 + fabH - 0.022, hv * 0.405, hu * 1.56, 0.02, 0.008, cyanAccent, { e: 2.62 });
  }
  f.rbox(f.b.g, -hu * 0.54, hv * 0.38, hu * 0.14, hv * 0.66, y0, FLOOR_H * 1.35, glass, {
    e: activeLit > 0 ? 0.22 : 0,
  });

  // Rooftop HEPA cleanroom air handlers & angled solar PV rows
  hvac(f, -hu * 0.45, -hv * 0.35, y0 + fabH, 0.24, 0.18, 0.055, wc(rgb('#d8e0e6')));
  hvac(f, -hu * 0.45, hv * 0.08, y0 + fabH, 0.22, 0.16, 0.05, wc(rgb('#d8e0e6')));
  for (const rz of [-hv * 0.4, -hv * 0.05]) {
    f.box(f.b.s, hu * 0.34, y0 + fabH + 0.02, rz, hu * 0.62, 0.016, 0.22, wc(rgb('#1e3a8a')));
  }

  detail(f, () => {
    // Ultrapure nitrogen / wafer gas spheres on concrete pad + sleek EVs
    f.cyl(f.b.m, hu * 0.55, y0, hv * 0.6, 0.055, 0.14, cleanWhite, 10);
    f.dome(f.b.m, hu * 0.55, y0 + 0.14, hv * 0.6, 0.055, cleanWhite, 10, 4, 0.7);
    if (!boarded) {
      car(f, -hu * 0.62, hv * 0.74, true, cyanAccent, y0);
      lampPost(f, -hu * 0.76, hv * 0.8, y0, 0.11, activeLit > 0);
      lampPost(f, hu * 0.76, hv * 0.8, y0, 0.11, activeLit > 0);
    }
  });

  // Strip windows and panel joints round the clean room, a proper lobby, the gas yard and pipe rack behind,
  // roof ducting between the air handlers, and a planted staff car park.
  const fu = hu * 0.82, fv0 = -hv * 0.72, fv1 = hv * 0.38;
  const midV = (fv0 + fv1) / 2, halfV = (fv1 - fv0) / 2;
  const joint = wc(rgb('#b9c6d4'));
  for (const w of [right(fu, midV), left(-fu, midV)]) {
    pilasters(f, w, -halfV + 0.04, halfV - 0.04, y0, y0 + fabH - 0.045, 6, joint, 0.012, 0.006);
    framedWindows(f, w, -halfV + 0.1, halfV - 0.1, y0 + 0.05, y0 + 0.1, 3, activeLit, { frame: darkMetal, glass: rgb('#3c728c'), wFrac: 0.56, seed: 16 });
  }
  pilasters(f, back(fv0), -fu + 0.05, fu - 0.05, y0, y0 + fabH - 0.045, 9, joint, 0.012, 0.006);
  framedWindows(f, back(fv0), -fu + 0.12, fu - 0.12, y0 + 0.05, y0 + 0.1, 5, activeLit, { frame: darkMetal, glass: rgb('#3c728c'), wFrac: 0.56, seed: 17 });
  framedWindows(f, front(fv1), hu * 0.2, fu - 0.04, y0 + 0.05, y0 + 0.1, 4, activeLit, { frame: darkMetal, glass: rgb('#3c728c'), seed: 18 });
  sideDoor(f, front(hv * 0.66, -hu * 0.2), 0, y0, darkMetal, { width: 0.11, height: 0.095, canopy: cyanAccent, frame: cleanWhite });
  pilasters(f, front(hv * 0.66, -hu * 0.2), -hu * 0.32, hu * 0.32, y0, y0 + FLOOR_H * 1.35, 6, cleanWhite, 0.008, 0.006);
  roofDuct(f, -hu * 0.34, -hv * 0.3, -hu * 0.02, -hv * 0.25, y0 + fabH);
  roofDuct(f, -hu * 0.08, -hv * 0.6, -hu * 0.03, hv * 0.24, y0 + fabH + 0.001);
  roofVents(f, y0 + fabH, [[-hu * 0.66, -hv * 0.6], [-hu * 0.52, -hv * 0.6]]);
  detail(f, () => {
    for (const su of [hu * 0.69, hu * 0.83]) {
      f.cyl(f.b.m, su, y0, hv * 0.6, 0.05, 0.12, cleanWhite, 8);
      f.dome(f.b.m, su, y0 + 0.12, hv * 0.6, 0.05, cyanAccent, 8, 2, 0.7);
    }
    f.hcylU(f.b.m, hu * 0.3, hu * 0.84, hv * 0.52, y0 + 0.07, 0.01, cyanAccent, 6);
    // Pipe rack along the back wall
    for (let i = 0; i < 5; i++) f.box(f.b.m, -hu * 0.64 + i * hu * 0.32, y0, -hv * 0.84, 0.014, 0.1, 0.05, darkMetal);
    f.hcylU(f.b.m, -hu * 0.7, hu * 0.7, -hv * 0.855, y0 + 0.11, 0.012, cyanAccent, 6);
    f.hcylU(f.b.m, -hu * 0.7, hu * 0.7, -hv * 0.818, y0 + 0.105, 0.009, wc(rgb('#e2b42c')), 6);
    stripes(f, -hu * 0.84, -hu * 0.34, hv * 0.67, hv * 0.81, y0 + 0.0025, 5, 0.01, wc(rgb('#f8fafc')));
    if (!boarded) {
      car(f, -hu * 0.47, hv * 0.74, true, wc(rgb('#2f6494')), y0);
      car(f, -hu * 0.77, hv * 0.74, true, darkMetal, y0);
    }
  });
  flowerBed(f, -hu * 0.84, hv * 0.44, -hu * 0.6, hv * 0.52, y0, 21);
  flowerBed(f, hu * 0.2, hv * 0.44, hu * 0.46, hv * 0.52, y0, 22);
  if (!boarded) {
    for (let i = 0; i < 2; i++) tub(f, hu * 0.02 + i * 0.14, hv * 0.76, y0, wc(rgb('#8c96a0')));
  }
}

export const BUSINESS_BUILDERS: Record<BusinessStructureType, (lot: Lot) => void> = {
  bistro: buildBistro,
  grocer: buildGrocer,
  taproom: buildTaproom,
  cocktail_bar: buildCocktailBar,
  boutique_arcade: buildBoutiqueArcade,
  department_store: buildDepartmentStore,
  food_plant: buildFoodPlant,
  brewery: buildBrewery,
  furniture_mill: buildFurnitureMill,
  textile_plant: buildTextilePlant,
  electronics_plant: buildElectronicsPlant,
  business_park: buildBusinessPark,
  showroom: buildShowroom,
  data_center: buildDataCenter,
  logistics_hub: buildLogisticsHub,
  pharma_lab: buildPharmaLab,
  auto_plant: buildAutoPlant,
  steel_mill: buildSteelMill,
  semiconductor_fab: buildSemiconductorFab,
};
