/**
 * Civic, transit, military, faith, culture & ruins 3D generators (22 types).
 */
import { HIGHWAY_DECK_H } from '../coords3d.ts';
import {
  ELEV_UNIT,
  FLOOR_H,
  MARGIN,
  P,
  Lot,
  RGB,
  brazier,
  clockFace,
  domeOnDrum,
  fence,
  flagPole,
  fountain,
  isWaterTile,
  lampPost,
  lawn,
  orientedFrame,
  pad,
  portico,
  rgb,
  shade,
  weatherCol,
  windowedBlock,
} from './kit.ts';
import { BRICK, LIME_HI, LIME_LO, TEAL, TEAL_DARK, archFace } from './heroKit.ts';

export type CivicStructureType =
  | 'town_hall'
  | 'mayors_manor'
  | 'hospital'
  | 'school'
  | 'university'
  | 'academy'
  | 'fire_station'
  | 'police_station'
  | 'transit_portal'
  | 'transit_depot'
  | 'metro_station'
  | 'train_station'
  | 'dock'
  | 'ferry_terminal'
  | 'shrine'
  | 'barracks'
  | 'watchtower'
  | 'citadel'
  | 'sea_fort'
  | 'amphitheater'
  | 'mage_tower'
  | 'ruins';

function buildTownHall(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, wc(P.limestone[1]), 0, 0.014);

  if (era <= 1) {
    // Timber-and-stone chieftain longhouse
    const u0 = -hu + 0.09, u1 = hu - 0.09, v0 = -hv + 0.1, v1 = hv - 0.12;
    f.rbox(s, u0, v0, u1, v1, 0.014, FLOOR_H * 1.4, wc(P.timber), { top: wc(P.thatch) });
    f.gable(s, 0, 0.014 + FLOOR_H * 1.4, (v0 + v1) / 2, u1 - u0, v1 - v0, 0.14, wc(P.thatch), true, 0.02);
    if (!boarded) {
      brazier(f, -0.18, v1 + 0.06, 0.014, 0.9, lit > 0);
      brazier(f, 0.18, v1 + 0.06, 0.014, 0.9, lit > 0);
      flagPole(f, 0, v1 - 0.04, 0.014 + FLOOR_H * 1.4 + 0.14, 0.14, civCol);
    }
    return;
  }

  // Neoclassical limestone City Hall: central block + teal copper dome on a drum, columned portico,
  // broad steps and flanking wings (matches ref1_coastal_city.jpg).
  const wall = wc(era >= 5 ? P.marble[0] : LIME_HI);
  const trim = wc(era >= 5 ? P.marble[2] : rgb('#e6dcc6'));
  const domeCol = wc(era >= 5 ? rgb('#38bdf8') : TEAL);
  const cu0 = -0.21, cu1 = 0.21, cv0 = -0.34, cv1 = 0.17;
  // Flanking wings (2 floors, slate hip roofs hidden by parapet)
  for (const side of [-1, 1]) {
    const wu0 = side < 0 ? -hu + 0.04 : cu1 - 0.01;
    const wu1 = side < 0 ? -cu1 + 0.01 : hu - 0.04;
    const wTop = windowedBlock(f, wu0, -0.28, wu1, 0.1, 0.014, 2, {
      wall: wc(LIME_LO),
      trim,
      roof: wc(P.slate),
      bayW: 0.1,
      lit,
      boarded,
      shop: false,
    }, lot.tx * 71 + lot.ty + side);
    // small copper pavilion roof on each wing end
    f.hip(s, (wu0 + wu1) / 2, wTop, -0.09, wu1 - wu0 - 0.05, 0.28, 0.06, wc(TEAL_DARK));
  }
  const topY = windowedBlock(f, cu0, cv0, cu1, cv1, 0.014, 3, {
    wall,
    trim,
    roof: wc(P.slate),
    bayW: 0.1,
    piers: true,
    lit,
    boarded,
    shop: false,
  }, lot.tx * 71 + lot.ty);
  // Portico: six columns + pediment, with a three-tier flight of steps
  f.rbox(s, -0.27, cv1 + 0.02, 0.27, cv1 + 0.2, 0.014, 0.014, shade(trim, 0.88));
  f.rbox(s, -0.25, cv1 + 0.02, 0.25, cv1 + 0.16, 0.028, 0.014, shade(trim, 0.93));
  portico(f, -0.2, 0.2, cv1 + 0.115, 0.095, 0.042, FLOOR_H * 1.9, 6, trim, true, wc(P.copperDark));
  // Dome on drum, scaled up so it reads as the focal point
  const dTop = domeOnDrum(f, 0, (cv0 + cv1) / 2 - 0.02, topY, 0.185, 0.12, trim, domeCol, true, boarded ? 0 : lit);
  clockFace(f, 0, cv1 + 0.004, 0, 1, topY - 0.03, 0.04, lit > 0 && !boarded);
  if (!boarded) {
    // Fountain + lamps + flag on the forecourt
    fountain(f, 0, hv - 0.065, 0.04, 0.014, lit > 0);
    lampPost(f, -hu + 0.07, hv - 0.06, 0.014, 0.09, lit > 0);
    lampPost(f, hu - 0.07, hv - 0.06, 0.014, 0.09, lit > 0);
    lampPost(f, -0.3, hv - 0.06, 0.014, 0.09, lit > 0);
    lampPost(f, 0.3, hv - 0.06, 0.014, 0.09, lit > 0);
    flagPole(f, 0, (cv0 + cv1) / 2 - 0.02, dTop, 0.14, civCol);
  }
}

function buildMayorsManor(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn));
  fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.035, wc(P.steelDark), 0.2);

  const u0 = -hu + 0.09, u1 = hu - 0.09, v0 = -hv + 0.09, v1 = hv - 0.12;
  const brick = wc(P.bricks[0]);
  const ivory = wc(P.marble[0]);
  const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 2, {
    wall: brick,
    trim: ivory,
    roof: wc(P.slateDark),
    bayW: 0.14,
    lit,
    boarded,
    parapet: false,
  }, lot.tx * 73 + lot.ty);
  // Mansard slate roof + white cupola dome
  f.rbox(s, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, topY, 0.065, wc(P.slateDark));
  portico(f, -0.18, 0.18, v1 + 0.055, 0.075, 0.008, FLOOR_H * 1.4, 4, ivory, true, wc(P.slate));
  domeOnDrum(f, 0, (v0 + v1) / 2, topY + 0.065, 0.095, 0.045, ivory, wc(P.copper), false, boarded ? 0 : lit);
  if (!boarded) {
    fountain(f, 0, hv - 0.055, 0.055, 0.008, lit > 0);
    flagPole(f, u1 - 0.06, v1 - 0.06, topY + 0.065, 0.12, civCol);
  }
}

function buildHospital(lot: Lot): void {
  const { f, hu, hv, level, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  const white = wc(P.white);
  // Lower 2-story clinical podium + crimson ambulance canopy
  const pTop = windowedBlock(f, u0, v0, u1, v1, 0.008, 2, {
    wall: white,
    trim: wc(P.concrete[1]),
    roof: wc(P.flatRoof[1]),
    bayW: 0.15,
    lit,
    boarded,
  }, lot.tx * 79 + lot.ty);
  f.rbox(s, -0.14, v1, 0.14, v1 + 0.06, 0.008 + FLOOR_H * 0.9, 0.018, wc(P.red));
  // Cerulean glass inpatient tower
  const ins = 0.1;
  const tFl = 3 + level;
  const tTop = windowedBlock(f, u0 + ins, v0 + ins, u1 - ins, v1 - ins - 0.04, pTop, tFl, {
    wall: wc(P.modern[0]),
    trim: wc(P.curtain[0]),
    roof: wc(P.flatRoof[0]),
    win: rgb('#60a5fa'),
    lit,
    boarded,
    piers: true,
  }, lot.tx * 83 + lot.ty);
  // Red medical cross on front facade
  f.face(s, 0, v1 - ins - 0.04, 0, 1, -0.05, 0.05, tTop - 0.12, tTop - 0.08, P.red, 0, 0.008);
  f.face(s, 0, v1 - ins - 0.04, 0, 1, -0.018, 0.018, tTop - 0.15, tTop - 0.05, P.red, 0, 0.008);
  // Rooftop helipad
  f.cyl(s, 0, tTop, 0, 0.14, 0.01, wc(P.concrete[0]), 12);
  f.box(s, 0, tTop + 0.011, 0, 0.09, 0.004, 0.026, P.red);
  f.box(s, 0, tTop + 0.011, 0, 0.026, 0.004, 0.09, P.red);
  if (lit > 0 && !boarded) {
    f.box(f.b.e, -0.1, tTop + 0.014, -0.1, 0.018, 0.015, 0.018, rgb('#ef4444'), { e: 1 });
    f.box(f.b.e, 0.1, tTop + 0.014, 0.1, 0.018, 0.015, 0.018, rgb('#ef4444'), { e: 1 });
  }
}

function buildSchool(lot: Lot): void {
  const { f, hu, hv, r, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.06;
  const brick = wc(BRICK);
  const trim = wc(LIME_HI);
  const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 2, {
    wall: brick,
    trim,
    roof: wc(P.slate),
    bayW: 0.14,
    lit,
    boarded,
    parapet: false,
  }, lot.tx * 89 + lot.ty);
  f.gable(s, 0, topY, (v0 + v1) / 2, u1 - u0, v1 - v0, 0.11, wc(P.slateDark), true, 0.02);
  // Central clock / bell tower
  f.box(s, 0, topY + 0.05, 0, 0.14, 0.16, 0.14, trim);
  f.hip(s, 0, topY + 0.21, 0, 0.16, 0.16, 0.12, wc(TEAL));
  archFace(f, s, 0, v1, 0, 1, 0, 0.05, 0.012, 0.1, trim, 0, 0.0065);
  archFace(f, s, 0, v1, 0, 1, 0, 0.038, 0.012, 0.092, wc(P.door), 0, 0.0085);
  clockFace(f, 0, 0.072, 0, 1, topY + 0.14, 0.032, lit > 0 && !boarded);
  if (!boarded) {
    f.tree(-hu + 0.09, hv - 0.08, 0.5, r(1));
    flagPole(f, hu - 0.1, hv - 0.07, 0.008, 0.16, civCol);
  }
}

function buildUniversity(lot: Lot): void {
  const { f, hu, hv, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.06;
  const wall = wc(P.bricks[0]);
  const trim = wc(P.limestone[2]);
  const topY = windowedBlock(f, u0, v0, u1, v1 - 0.06, 0.008, 3, {
    wall,
    trim,
    roof: wc(P.slate),
    bayW: 0.14,
    piers: true,
    lit,
    boarded,
    parapet: false,
  }, lot.tx * 97 + lot.ty);
  f.gable(s, 0, topY, (v0 + v1 - 0.06) / 2, u1 - u0, v1 - v0 - 0.06, 0.12, wc(P.slateDark), true, 0.02);
  // Copper dome + limestone belfry clocktower
  domeOnDrum(f, -0.14, (v0 + v1 - 0.06) / 2, topY + 0.05, 0.11, 0.06, trim, wc(P.copper), true, boarded ? 0 : lit);
  const btY = topY + 0.04;
  f.box(s, 0.18, btY, 0, 0.13, 0.24, 0.13, trim);
  f.hip(s, 0.18, btY + 0.24, 0, 0.15, 0.15, 0.13, wc(P.copper));
  clockFace(f, 0.18, 0.066, 0, 1, btY + 0.17, 0.032, lit > 0 && !boarded);
  if (!boarded) {
    f.tree(-hu + 0.1, hv - 0.07, 0.52, r(2));
    f.tree(hu - 0.1, hv - 0.07, 0.52, r(3));
  }
}

function buildAcademy(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[1]));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  if (era >= 4) {
    const wall = wc(P.modern[0]);
    const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 2, {
      wall,
      trim: wc(P.steel),
      roof: wc(P.flatRoof[0]),
      win: rgb('#38bdf8'),
      lit,
      boarded,
    }, lot.tx * 101 + lot.ty);
    domeOnDrum(f, 0, 0, topY, Math.min(0.22, (u1 - u0) * 0.3), 0.07, wall, wc(rgb('#2563eb')), false, boarded ? 0 : lit);
  } else {
    // Classical observatory rotunda
    const wall = wc(P.limestone[2]);
    const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 2, {
      wall,
      trim: wc(P.limestone[3]),
      roof: wc(P.slate),
      lit,
      boarded,
    }, lot.tx * 101 + lot.ty);
    domeOnDrum(f, 0, 0, topY, Math.min(0.22, (u1 - u0) * 0.3), 0.09, wall, wc(P.copper), true, boarded ? 0 : lit);
    // Telescope slit hint
    f.box(s, 0.04, topY + 0.22, 0.14, 0.03, 0.03, 0.12, P.steelDark, { rotY: 0.1 });
  }
}

function buildFireStation(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.08;
  const brick = wc(BRICK);
  const white = wc(P.white);
  const topY = windowedBlock(f, u0, v0, u1 - 0.18, v1, 0.008, 2, {
    wall: brick,
    trim: white,
    roof: wc(P.flatRoof[0]),
    bayW: 0.18,
    lit,
    boarded,
  }, lot.tx * 103 + lot.ty);
  // Twin red garage bays
  const midU = (u0 + u1 - 0.18) / 2;
  for (const gu of [midU - 0.13, midU + 0.13]) {
    archFace(f, s, gu, v1, 0, 1, 0, 0.1, 0.0095, 0.15, white, 0, 0.0065);
    archFace(f, s, gu, v1, 0, 1, 0, 0.085, 0.0095, 0.14, P.red, 0, 0.0085);
    f.face(s, gu, v1, 0, 1, -0.08, 0.08, 0.04, 0.045, shade(P.red, 0.7), 0, 0.0095);
    f.face(s, gu, v1, 0, 1, -0.08, 0.08, 0.07, 0.075, shade(P.red, 0.7), 0, 0.0095);
  }
  // Tall hose-drying tower
  const tTop = windowedBlock(f, u1 - 0.18, v0, u1, v0 + 0.22, 0.008, 4, {
    wall: brick,
    trim: white,
    roof: wc(P.slateDark),
    lit,
    boarded,
    parapet: false,
  }, lot.tx * 107 + lot.ty);
  f.hip(s, u1 - 0.09, tTop, v0 + 0.11, 0.2, 0.24, 0.08, wc(P.slateDark));
  if (lit > 0 && !boarded) {
    f.box(f.b.e, u1 - 0.09, tTop + 0.09, v0 + 0.11, 0.026, 0.024, 0.026, P.red, { e: 1 });
  }
  void topY;
}

function buildPoliceStation(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.06;
  const stone = wc(LIME_LO);
  const navy = wc(rgb('#1e3a8a'));
  const ltrim = wc(LIME_HI);
  const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 2, {
    wall: stone,
    trim: ltrim,
    roof: wc(P.flatRoof[0]),
    bayW: 0.16,
    lit,
    boarded,
  }, lot.tx * 109 + lot.ty);
  const top2 = windowedBlock(f, u0 + 0.1, v0 + 0.08, u1 - 0.1, v1 - 0.08, topY, 1, {
    wall: shade(stone, 0.96),
    trim: ltrim,
    roof: wc(P.flatRoof[1]),
    lit,
    boarded,
  }, lot.tx * 113 + lot.ty);
  // Blue entrance canopy + police beacon mast
  f.rbox(s, -0.15, v1, 0.15, v1 + 0.055, 0.008 + FLOOR_H * 0.9, 0.016, navy);
  f.cyl(m, 0, top2, 0, 0.01, 0.18, P.steel, 6);
  if (lit > 0 && !boarded) {
    f.box(f.b.e, 0, top2 + 0.18, 0, 0.028, 0.022, 0.028, rgb('#3b82f6'), { e: 1 });
  }
}

function buildTransitPortal(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]));

  const conc = wc(P.concrete[2]);
  // Concrete wingwalls + recessed ramp + dark tunnel mouth
  f.rbox(s, -hu + 0.08, -hv + 0.08, -0.2, hv - 0.08, 0.008, 0.22, conc);
  f.rbox(s, 0.2, -hv + 0.08, hu - 0.08, hv - 0.08, 0.008, 0.22, conc);
  f.rbox(s, -0.22, -hv + 0.08, 0.22, 0.06, 0.2, 0.06, shade(conc, 0.9));
  f.rbox(s, -0.18, -hv + 0.12, 0.18, 0.04, 0.008, 0.19, rgb('#0f172a'));
  // Glowing cyan transit portal arch
  if (lit > 0 && !boarded) {
    f.rbox(f.b.e, -0.2, 0.03, 0.2, 0.055, 0.18, 0.028, rgb('#22d3ee'), { e: 1 });
  }
}

function buildTransitDepot(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.12;
  const wall = wc(P.bricks[2]);
  const h = FLOOR_H * 1.9;
  f.rbox(s, u0, v0, u1, v1, 0.008, h, wall);
  // Twin barrel-vaulted bus/tram maintenance bays
  const midU = (u0 + u1) / 2;
  f.barrelV(f.b.g, u0, midU - 0.01, v0, v1, 0.008 + h, 0.09, boarded ? rgb('#232a33') : rgb('#e2c88c'), 8, lit > 0 && !boarded ? 0.55 : 0, wc(P.steelDark));
  f.barrelV(f.b.g, midU + 0.01, u1, v0, v1, 0.008 + h, 0.09, boarded ? rgb('#232a33') : rgb('#e2c88c'), 8, lit > 0 && !boarded ? 0.55 : 0, wc(P.steelDark));
  f.face(s, (u0 + midU) / 2, v1, 0, 1, -0.1, 0.1, 0.012, 0.13, rgb('#1e293b'), 0, 0.005);
  f.face(s, (midU + u1) / 2, v1, 0, 1, -0.1, 0.1, 0.012, 0.13, rgb('#1e293b'), 0, 0.005);
  // Turnaround yellow lane dash
  f.rbox(s, -0.18, hv - 0.08, 0.18, hv - 0.06, 0.008, 0.006, P.yellow);
}

function buildMetroStation(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0, 0.01);

  // Sunken stairwell + Art Nouveau verdigris-iron & glass curved canopy
  f.rbox(s, -0.22, -0.22, 0.22, 0.16, 0.01, 0.04, wc(P.limestone[2]));
  f.rbox(s, -0.16, -0.16, 0.16, 0.14, 0.012, 0.042, rgb('#0f172a'));
  f.barrelV(f.b.g, -0.22, 0.22, -0.22, 0.18, 0.05, 0.13, boarded ? rgb('#232a33') : rgb('#f3d08a'), 10, lit > 0 && !boarded ? 0.85 : 0, wc(P.copperDark));
  // Iron arch rib
  f.rbox(m, -0.23, 0.16, 0.23, 0.19, 0.05, 0.025, wc(P.copperDark));
  // Tall illuminated cyan 'M' transit pylon
  f.cyl(m, hu - 0.14, 0.01, hv - 0.12, 0.018, 0.28, P.steelDark, 8);
  if (lit > 0 && !boarded) {
    f.box(f.b.e, hu - 0.14, 0.29, hv - 0.12, 0.075, 0.075, 0.024, rgb('#22d3ee'), { e: 1 });
    lampPost(f, -hu + 0.14, hv - 0.1, 0.01, 0.09, true);
  }
}

function buildTrainStation(lot: Lot): void {
  const { railSides, lit, abandoned, damaged } = lot;
  const railFront = railSides[0]; // showcase (57,47) has el_rail South at (57,48) -> +v
  const railAlt = railFront ? 0 : railSides.findIndex(Boolean);
  const useSideFrame = !railFront && (railAlt === 1 || railAlt === 3);
  const frameInfo = useSideFrame ? orientedFrame(lot, (lot.f.rot + railAlt) % 4) : { f: lot.f, hu: lot.hu, hv: lot.hv };
  const { f, hu, hv } = frameInfo;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0, 0.012);

  // Stay strictly inside 1x1 bounds (e.g. cliff on N at (57,46)!)
  const brick = wc(P.bricks[0]);
  const stone = wc(P.limestone[2]);
  const hasRail = railFront || railAlt >= 0;
  const railBack = !railFront && railAlt === 2;

  // Headhouse positioned away from incoming viaduct
  const hV0 = railBack ? -0.04 : -hv + 0.06;
  const hV1 = railBack ? hv - 0.06 : hasRail ? 0.04 : 0.14;
  const topY = windowedBlock(f, -hu + 0.06, hV0, hu - 0.06, hV1, 0.012, 2, {
    wall: brick,
    trim: stone,
    roof: wc(P.slate),
    shop: true,
    awning: wc(P.copperDark),
    lit,
    boarded,
    parapet: false,
  }, lot.tx * 127 + lot.ty);
  f.gable(s, 0, topY, (hV0 + hV1) / 2, (hu - 0.06) * 2, hV1 - hV0, 0.12, wc(P.slateDark), true, 0.015);
  clockFace(f, 0, hV1, 0, 1, topY + 0.02, 0.036, lit > 0 && !boarded);

  // Elevated viaduct platform & iron-and-glass barrel canopy meeting el_rail at HIGHWAY_DECK_H (0.58)
  if (hasRail) {
    const pV0 = railBack ? -hv + 0.04 : 0.06;
    const pV1 = railBack ? -0.06 : hv - 0.04;
    const pierV0 = railBack ? -hv + 0.045 : 0.065;
    const pierV1 = railBack ? -0.065 : hv - 0.045;
    // Stone viaduct pier base up to deck height (inset cleanly beneath steel cornice)
    f.rbox(s, -hu + 0.06, pierV0, hu - 0.06, pierV1, 0.012, HIGHWAY_DECK_H - 0.062, stone);
    f.rbox(m, -hu + 0.05, pV0, hu - 0.05, pV1, HIGHWAY_DECK_H - 0.05, 0.03, P.steelDark);
    f.barrelU(f.b.g, -hu + 0.07, hu - 0.07, pV0, pV1, HIGHWAY_DECK_H - 0.02, 0.17, boarded ? rgb('#232a33') : rgb('#f0c87d'), 10, lit > 0 && !boarded ? 0.85 : 0, wc(P.steelDark));
    if (lit > 0 && !boarded) {
      f.rbox(f.b.e, -hu + 0.1, (pV0 + pV1) / 2 - 0.06, hu - 0.1, (pV0 + pV1) / 2 + 0.06, HIGHWAY_DECK_H - 0.018, 0.015, rgb('#fde68a'), { e: 1 });
    }
  }
}

function buildWaterfrontPier(lot: Lot, isFerry: boolean): void {
  const waterIdx = lot.waterWorld.findIndex(Boolean);
  const rot = waterIdx >= 0 ? waterIdx : lot.f.rot;
  const { f, hu, hv } = orientedFrame(lot, rot);
  const s = f.b.s, m = f.b.m;
  const { lit, abandoned, damaged, civCol } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Landward bulkhead apron
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, 0.14, wc(P.limestone[1]), 0, 0.016);
  // Landward pavilion / customs boathouse
  const pavWall = wc(isFerry ? P.white : P.woodLight);
  const pavRoof = wc(isFerry ? P.copper : P.terracottaDark);
  const topY = windowedBlock(f, -hu + 0.08, -hv + 0.08, hu - 0.08, 0.04, 0.016, 1, {
    wall: pavWall,
    trim: wc(P.limestone[2]),
    roof: pavRoof,
    shop: isFerry,
    awning: isFerry ? civCol : null,
    lit,
    boarded,
    parapet: false,
  }, lot.tx * 131 + lot.ty);
  f.gable(s, 0, topY, (-hv + 0.12) / 2, (hu - 0.08) * 2, hv - 0.04, 0.09, pavRoof, true, 0.015);

  // Projecting planked timber pier over the water, anchored with seabed pilings below WATER_Y
  const pierY = -0.18; // ~0.18 above WATER_Y (-0.36 local)
  const pierEnd = hv + 0.44;
  const pierW = isFerry ? 0.24 : 0.18;
  // Steps / gangway from seawall top (y=0.016) down to pierY
  f.rbox(s, -0.12, 0.06, 0.12, 0.22, pierY + 0.05, 0.15, wc(P.wood));
  // Planked pier deck
  f.rbox(s, -pierW, 0.04, pierW, pierEnd, pierY, 0.025, wc(P.woodLight));
  // Pilings sunk below WATER_Y (-ELEV_UNIT - 0.16)
  const pileBot = -ELEV_UNIT - 0.16;
  for (const pv of [0.2, 0.48, 0.76, pierEnd - 0.05]) {
    for (const pu of [-pierW + 0.025, pierW - 0.025]) {
      f.cyl(s, pu, pileBot, pv, 0.022, pierY - pileBot + 0.05, wc(P.timber), 6);
    }
  }
  // Harbor lamps / blockade beacon
  const beaconCol = lot.t.blockaded ? P.red : rgb('#f3e2b0');
  if (!boarded && (lit > 0 || lot.t.blockaded)) {
    f.box(m, -pierW + 0.03, pierY + 0.025, pierEnd - 0.06, 0.012, 0.09, 0.012, P.steelDark);
    f.box(f.b.e, -pierW + 0.03, pierY + 0.115, pierEnd - 0.06, 0.024, 0.02, 0.024, beaconCol, { e: 1 });
  }
  if (!isFerry && !boarded) {
    // Dock crates + small jib crane
    f.box(s, hu - 0.14, 0.016, 0.06, 0.07, 0.05, 0.06, wc(P.wood));
    f.cyl(m, -hu + 0.14, 0.016, 0.06, 0.018, 0.18, P.yellow, 6);
  }
}

function buildShrine(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.marble[1]), 0, 0.014);

  const marble = wc(P.marble[0]);
  const gold = wc(P.gold);
  // Stepped stylobate
  f.rbox(s, -hu + 0.09, -hv + 0.09, hu - 0.09, hv - 0.09, 0.014, 0.035, marble);
  // Inner cella
  const cw = hu * 0.45;
  f.rbox(s, -cw, -cw, cw, cw, 0.049, 0.2, shade(marble, 0.94));
  if (lit > 0 && !boarded) f.face(f.b.e, 0, cw, 0, 1, -0.05, 0.05, 0.06, 0.19, rgb('#fbbf24'), 1, 0.005);
  portico(f, -hu + 0.11, hu - 0.11, hv - 0.1, 0.12, 0.049, 0.18, 4, marble, true, rgb('#1d4ed8'));
  f.dome(s, 0, 0.25, 0, 0.12, gold, 10, 4, 1.0);
  if (!boarded) {
    brazier(f, -hu + 0.12, hv - 0.08, 0.014, 0.85, lit > 0);
    brazier(f, hu - 0.12, hv - 0.08, 0.014, 0.85, lit > 0);
  }
}

function buildBarracks(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.gravel));
  fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.06, wc(P.limestone[3]), 0.18);

  const stone = wc(P.limestone[1]);
  const topY = windowedBlock(f, -hu + 0.08, -hv + 0.08, hu - 0.16, 0.06, 0.008, 2, {
    wall: stone,
    trim: wc(P.timber),
    roof: wc(P.terracottaDark),
    lit,
    boarded,
    parapet: false,
  }, lot.tx * 137 + lot.ty);
  f.gable(s, -0.04, topY, (-hv + 0.14) / 2, hu * 2 - 0.24, hv - 0.02, 0.1, wc(P.terracottaDark), true, 0.015);
  // Corner crenellated watch-post + banner
  f.box(s, hu - 0.12, 0.008, -hv + 0.12, 0.14, 0.34, 0.14, stone);
  if (!boarded) {
    flagPole(f, hu - 0.12, -hv + 0.12, 0.348, 0.14, civCol);
    // Archery targets
    f.cyl(s, -0.18, 0.008, hv - 0.12, 0.035, 0.065, P.red, 8);
  }
}

function buildWatchtower(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const stone = wc(P.limestone[2]);
  f.cyl(s, 0, 0.008, 0, 0.22, 0.08, shade(stone, 0.9), 8, 0.17);
  f.cyl(s, 0, 0.088, 0, 0.16, 0.34, stone, 8, 0.14);
  // Projecting machicolated fighting gallery
  f.box(s, 0, 0.428, 0, 0.32, 0.085, 0.32, wc(P.timber));
  f.hip(s, 0, 0.513, 0, 0.34, 0.34, 0.2, wc(P.slateDark));
  if (lit > 0 && !boarded) {
    brazier(f, 0.2, 0.2, 0.008, 0.9, true);
    f.face(f.b.e, 0, 0.15, 0, 1, -0.02, 0.02, 0.32, 0.39, rgb('#fbbf24'), 1, 0.006);
  }
  if (!boarded) flagPole(f, 0, 0, 0.713, 0.12, civCol);
}

function buildCitadel(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, wc(P.slateDark), 0, 0.015);

  const stone = wc(P.limestone[1]);
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.07, v1 = hv - 0.07;
  // Curtain fortress walls + 4 corner bastion turrets
  fence(f, u0, v0, u1, v1, 0.22, stone, 0);
  for (const [cu, cv] of [[u0, v0], [u1, v0], [u0, v1], [u1, v1]]) {
    f.cyl(s, cu, 0.015, cv, 0.1, 0.28, shade(stone, 0.94), 8);
    f.hip(s, cu, 0.295, cv, 0.18, 0.18, 0.08, wc(P.slate));
  }
  // Tall armored command keep
  const kTop = windowedBlock(f, u0 + 0.14, v0 + 0.14, u1 - 0.14, v1 - 0.14, 0.015, 4, {
    wall: shade(stone, 1.04),
    trim: wc(P.limestone[3]),
    roof: wc(P.slateDark),
    lit,
    boarded,
  }, lot.tx * 139 + lot.ty);
  f.cyl(m, 0, kTop + 0.02, 0.12, 0.015, 0.12, P.steelDark, 6);
  if (!boarded) flagPole(f, 0, 0, kTop, 0.18, civCol);
}

function buildSeaFort(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // CRITICAL: if placed on water tile (elevation === 0), base sits at 0 while WATER_Y is -0.02!
  const onWater = isWaterTile(lot.t) || lot.t.elevation === 0;
  const baseBot = onWater ? -0.14 : -0.02;
  const deckY = 0.14;
  const granite = wc(P.concrete[3]);
  // Battered granite breakwater plinth
  f.rbox(s, -hu + 0.05, -hv + 0.05, hu - 0.05, hv - 0.05, baseBot, deckY - baseBot, granite);
  // Casemate gun-deck walls
  const u0 = -hu + 0.11, u1 = hu - 0.11, v0 = -hv + 0.11, v1 = hv - 0.11;
  f.rbox(s, u0, v0, u1, v1, deckY, 0.15, wc(P.limestone[1]));
  // Naval cannon barrels
  for (const [cu, cv] of [[0, v1 + 0.04], [0, v0 - 0.04], [u1 + 0.04, 0], [u0 - 0.04, 0]]) {
    f.box(m, cu, deckY + 0.09, cv, 0.035, 0.025, 0.06, P.steelDark);
  }
  // Striped lighthouse beacon tower
  const lhY = deckY + 0.15;
  f.cyl(s, 0, lhY, 0, 0.11, 0.14, wc(P.white), 10, 0.095);
  f.cyl(s, 0, lhY + 0.14, 0, 0.095, 0.12, civCol, 10, 0.08);
  if (!boarded && lit > 0) {
    f.cyl(s, 0, lhY + 0.26, 0, 0.075, 0.02, P.steelDark, 10);
    f.box(f.b.e, 0, lhY + 0.28, 0, 0.09, 0.065, 0.09, rgb('#fbbf24'), { e: 1 });
  }
  f.dome(s, 0, lhY + 0.345, 0, 0.085, wc(P.copper), 10, 3, 1.1);
}

function buildAmphitheater(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));

  const stone = wc(P.limestone[1]);
  const arenaR = Math.min(hu, hv) * 0.72;
  // Sunken terracotta orchestra floor
  f.cyl(s, 0, 0.008, 0.06, arenaR * 0.55, 0.008, wc(P.terracotta), 14);
  // 3 stepped semicircular seating tiers around rear/sides
  const segs = 12;
  for (let tier = 0; tier < 3; tier++) {
    const r0 = arenaR * (0.55 + tier * 0.14);
    const r1 = r0 + arenaR * 0.14;
    const h = 0.04 + tier * 0.045;
    for (let i = 0; i < segs; i++) {
      const a = Math.PI + ((i + 0.5) / segs) * Math.PI;
      f.box(s, Math.cos(a) * ((r0 + r1) / 2), 0.008, 0.06 + Math.sin(a) * ((r0 + r1) / 2), 0.11, h, 0.11, shade(stone, 1 - tier * 0.05), { rotY: -a });
    }
  }
  // Columned skene stage wall on front edge (+v)
  f.rbox(s, -arenaR * 0.85, hv - 0.14, arenaR * 0.85, hv - 0.06, 0.008, 0.18, stone);
  portico(f, -arenaR * 0.65, arenaR * 0.65, hv - 0.13, 0.06, 0.008, 0.14, 4, wc(P.marble[0]), true, wc(P.terracotta));
  if (lit > 0 && !boarded) brazier(f, 0, 0.06, 0.016, 0.85, true);
}

function buildMageTower(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#1e1b4b')), 0, 0.01);

  const obs = wc(rgb('#312e81'));
  if (!boarded && lit > 0) {
    f.rbox(f.b.e, -0.22, -0.22, 0.22, 0.22, 0.012, 0.006, rgb('#38bdf8'), { e: 1 });
  }
  // Tall octagonal spire
  f.cyl(s, 0, 0.015, 0, 0.22, 0.14, obs, 8, 0.18);
  f.cyl(s, 0, 0.155, 0, 0.17, 0.42, shade(obs, 1.15), 8, 0.13);
  if (!boarded && lit > 0) {
    for (const [nu, nv] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
      f.face(f.b.e, nu * 0.14, nv * 0.14, nu, nv, -0.025, 0.025, 0.24, 0.44, rgb('#a78bfa'), 1, 0.015);
    }
    // Floating cyan mana crystal
    f.box(f.b.e, 0, 0.68, 0, 0.085, 0.11, 0.085, rgb('#22d3ee'), { e: 1, rotY: 0.78 });
  }
  // Crown prongs
  for (const [pu, pv] of [[-0.12, 0], [0.12, 0], [0, -0.12], [0, 0.12]]) {
    f.box(s, pu, 0.56, pv, 0.03, 0.12, 0.03, wc(P.gold));
  }
}

function buildRuins(lot: Lot): void {
  const { f, hu, hv, r } = lot;
  const s = f.b.s;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b655a')), 0, 0.008);

  const stone = wc(rgb('#78716c'));
  if (lot.t.breached) {
    // Breached rampart gap + scorched lane + smoldering embers
    f.rbox(s, -hu + 0.06, -0.1, -0.16, 0.1, 0.008, 0.22, stone);
    f.rbox(s, 0.16, -0.1, hu - 0.06, 0.1, 0.008, 0.18, shade(stone, 0.9));
    f.rbox(s, -0.15, -hv + 0.04, 0.15, hv - 0.04, 0.008, 0.008, rgb('#292524'));
    f.box(f.b.e, -0.04, 0.018, 0.02, 0.05, 0.022, 0.05, rgb('#f97316'), { e: 1 });
    return;
  }

  // Weathered broken columns & stone arch stubs + overgrown wild tree
  f.rbox(s, -hu + 0.08, -hv + 0.08, hu - 0.12, -hv + 0.18, 0.008, 0.18, stone);
  f.rbox(s, -hu + 0.08, -hv + 0.08, -hu + 0.18, 0.06, 0.008, 0.14, shade(stone, 0.92));
  f.cyl(s, 0.14, 0.008, 0.14, 0.035, 0.16, P.limestone[1], 8);
  f.cyl(s, -0.08, 0.008, 0.18, 0.035, 0.09, P.limestone[2], 8);
  f.tree(0.18, -0.02, 0.55, r(3));
}

export const CIVIC_BUILDERS: Record<CivicStructureType, (lot: Lot) => void> = {
  town_hall: buildTownHall,
  mayors_manor: buildMayorsManor,
  hospital: buildHospital,
  school: buildSchool,
  university: buildUniversity,
  academy: buildAcademy,
  fire_station: buildFireStation,
  police_station: buildPoliceStation,
  transit_portal: buildTransitPortal,
  transit_depot: buildTransitDepot,
  metro_station: buildMetroStation,
  train_station: buildTrainStation,
  dock: (lot) => buildWaterfrontPier(lot, false),
  ferry_terminal: (lot) => buildWaterfrontPier(lot, true),
  shrine: buildShrine,
  barracks: buildBarracks,
  watchtower: buildWatchtower,
  citadel: buildCitadel,
  sea_fort: buildSeaFort,
  amphitheater: buildAmphitheater,
  mage_tower: buildMageTower,
  ruins: buildRuins,
};
