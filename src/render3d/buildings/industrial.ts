/**
 * Industrial, resource, utility & infrastructure 3D generators (17 types).
 */
import { ROAD_LIFT, tileCornerHeights } from '../coords3d.ts';
import {
  FLOOR_H,
  MARGIN,
  P,
  Lot,
  RGB,
  WATER_Y,
  car,
  container,
  fence,
  flagPole,
  hvac,
  lampPost,
  neighborLocalSides,
  pad,
  pick,
  rgb,
  shade,
  waterTank,
  weatherCol,
  windowedBlock,
  windowsAround,
} from './kit.ts';

export type IndustrialStructureType =
  | 'farm'
  | 'lumber_camp'
  | 'mine'
  | 'workshop'
  | 'warehouse'
  | 'factory'
  | 'granary'
  | 'forge'
  | 'power_plant'
  | 'recycling_center'
  | 'substation'
  | 'freight_depot'
  | 'parking_garage'
  | 'aqueduct'
  | 'quay'
  | 'wall'
  | 'gate';

function buildFarm(lot: Lot): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a48a54')), 0, 0.007);

  const variant = Math.floor(r(1) * 3);
  // Crop rows on right half
  const cropCol = wc(variant === 1 ? rgb('#65a30d') : rgb('#ca8a04'));
  for (let i = 0; i < 4; i++) {
    const u = 0.06 + i * ((hu - 0.14) / 3.5);
    f.rbox(s, u, -hv + 0.08, u + 0.055, hv - 0.08, 0.007, 0.016, cropCol);
  }

  if (era >= 4 && variant === 2) {
    // Hydroponic greenhouse
    const ghW = hu * 0.72;
    f.rbox(s, -hu + 0.08, -hv + 0.1, -hu + 0.08 + ghW, hv - 0.1, 0.007, 0.04, wc(P.concrete[1]));
    f.barrelU(f.b.g, -hu + 0.08, -hu + 0.08 + ghW, -hv + 0.1, hv - 0.1, 0.047, 0.1, boarded ? rgb('#232a33') : rgb('#86efac'), 8, lit > 0 && !boarded ? 0.45 : 0, wc(P.steel));
  } else if (era === 3 && variant === 1) {
    // Dutch windmill + stone farmhouse
    f.cyl(s, -hu + 0.24, 0.007, -hv + 0.24, 0.11, 0.24, wc(P.limestone[1]), 8, 0.075);
    f.cyl(s, -hu + 0.24, 0.247, -hv + 0.24, 0.082, 0.08, wc(P.terracottaDark), 8, 0);
    // 4 windmill blades on +v side
    f.box(s, -hu + 0.24, 0.21, -hv + 0.34, 0.022, 0.24, 0.008, wc(P.woodLight));
    f.box(s, -hu + 0.24, 0.21, -hv + 0.34, 0.24, 0.022, 0.008, wc(P.woodLight));
    f.rbox(s, -hu + 0.08, 0.04, -0.02, hv - 0.08, 0.007, FLOOR_H, wc(P.stucco[1]));
    f.gable(s, (-hu + 0.06) / 2, 0.007 + FLOOR_H, (0.04 + hv - 0.08) / 2, hu - 0.1, hv - 0.12, 0.08, wc(P.terracotta), true, 0.015);
  } else {
    // Classic red barn + silo
    const bx0 = -hu + 0.07, bx1 = -0.02, bv0 = -hv + 0.12, bv1 = hv - 0.1;
    const bh = FLOOR_H * 1.35;
    f.rbox(s, bx0, bv0, bx1, bv1, 0.007, bh, wc(P.red));
    f.gable(s, (bx0 + bx1) / 2, 0.007 + bh, (bv0 + bv1) / 2, bx1 - bx0, bv1 - bv0, 0.11, wc(P.slateDark), false, 0.02);
    // White barn X-door
    f.face(s, (bx0 + bx1) / 2, bv1, 0, 1, -0.06, 0.06, 0.01, 0.01 + bh * 0.65, wc(P.white), 0, 0.004);
    // Silo
    f.cyl(s, -hu + 0.15, 0.007, bv0 - 0.02, 0.075, 0.24, wc(P.concrete[2]), 10);
    f.dome(s, -hu + 0.15, 0.247, bv0 - 0.02, 0.075, wc(P.steel), 10, 3, 1.0);
  }
  if (!boarded && variant !== 2) f.tree(-hu + 0.1, hv - 0.1, 0.5, r(9));
}

function buildLumberCamp(lot: Lot): void {
  const { f, hu, hv, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c6239')));

  // Open sawmill shed
  const su0 = -hu + 0.08, su1 = 0.06, sv0 = -hv + 0.1, sv1 = 0.08;
  for (const [pu, pv] of [[su0 + 0.02, sv0 + 0.02], [su1 - 0.02, sv0 + 0.02], [su0 + 0.02, sv1 - 0.02], [su1 - 0.02, sv1 - 0.02]]) {
    f.box(s, pu, 0.008, pv, 0.024, 0.15, 0.024, wc(P.timber));
  }
  f.rbox(s, su0, sv0, su1, sv1, 0.008, 0.04, wc(P.wood));
  f.gable(s, (su0 + su1) / 2, 0.158, (sv0 + sv1) / 2, su1 - su0, sv1 - sv0, 0.09, wc(P.terracottaDark), true, 0.025);
  // Circular saw blade
  f.box(m, (su0 + su1) / 2, 0.055, (sv0 + sv1) / 2, 0.008, 0.075, 0.075, P.steel);
  if (lit > 0 && !boarded) f.box(f.b.e, (su0 + su1) / 2, 0.135, sv1 - 0.02, 0.04, 0.015, 0.02, rgb('#fef08a'), { e: 1 });

  // Stacked log pyramids (hcylU)
  for (let row = 0; row < 3; row++) {
    f.hcylU(s, 0.1, hu - 0.08, -hv + 0.14 + row * 0.055, 0.032, 0.025, wc(P.timber), 7, true);
  }
  f.hcylU(s, 0.1, hu - 0.08, -hv + 0.168, 0.072, 0.025, wc(P.timber), 7, true);
  f.hcylU(s, 0.1, hu - 0.08, -hv + 0.223, 0.072, 0.025, wc(P.timber), 7, true);
  // Milled lumber stack + woodchip cone
  f.rbox(s, -hu + 0.08, 0.15, -0.02, hv - 0.1, 0.008, 0.06, wc(P.woodLight));
  f.cyl(s, hu - 0.18, 0.008, hv - 0.18, 0.11, 0.09, wc(rgb('#d4a359')), 8, 0.005);
  if (!boarded) f.tree(hu - 0.1, hv - 0.09, 0.45, r(3), true);
}

function buildMine(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#475569')));

  // Craggy basalt rock bluff at rear
  const rock = wc(rgb('#334155'));
  f.rbox(s, -hu + 0.06, -hv + 0.06, hu - 0.06, 0.02, 0.008, 0.24, rock);
  f.rbox(s, -hu + 0.12, -hv + 0.1, hu - 0.14, -0.04, 0.248, 0.14, shade(rock, 0.88));
  // Timber-braced adit portal
  f.rbox(s, -0.1, 0.015, 0.1, 0.04, 0.008, 0.13, wc(P.timber));
  f.rbox(s, -0.07, 0.02, 0.07, 0.045, 0.008, 0.105, rgb('#020617'));
  if (lit > 0 && !boarded) f.box(f.b.e, 0, 0.12, 0.048, 0.024, 0.02, 0.015, rgb('#f59e0b'), { e: 1 });

  // Splayed steel A-frame headframe hoist tower
  const hx = 0.08, hz = 0.16;
  f.box(m, hx - 0.08, 0.008, hz, 0.018, 0.34, 0.018, wc(P.steelDark));
  f.box(m, hx + 0.08, 0.008, hz, 0.018, 0.34, 0.018, wc(P.steelDark));
  f.box(m, hx, 0.34, hz, 0.18, 0.022, 0.03, wc(P.steel));
  f.cyl(m, hx, 0.35, hz, 0.055, 0.018, P.yellow, 8);
  // Ore rails + cart
  f.rbox(m, -0.035, 0.04, -0.025, hv - 0.08, 0.008, 0.008, P.steel);
  f.rbox(m, 0.025, 0.04, 0.035, hv - 0.08, 0.008, 0.008, P.steel);
  f.box(m, 0, 0.016, 0.24, 0.07, 0.045, 0.09, wc(P.steelDark));
  f.box(s, 0, 0.061, 0.24, 0.055, 0.018, 0.07, wc(P.gold));
}

function buildWorkshop(lot: Lot): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.08;
  const wall = wc(era <= 2 ? P.limestone[3] : pick(P.bricks, r(1)));
  const roof = wc(era <= 2 ? P.terracotta : P.slate);
  const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, era <= 2 ? 1 : 2, {
    wall,
    trim: wc(P.concrete[1]),
    roof,
    bayW: 0.18,
    lit,
    boarded,
    parapet: era >= 4,
  }, lot.tx * 71 + lot.ty);
  if (era <= 3) {
    f.gable(s, 0, topY, (v0 + v1) / 2, u1 - u0, v1 - v0, 0.11, roof, true, 0.02);
    f.box(s, u0 + 0.08, topY, v0 + 0.08, 0.045, 0.14, 0.045, wc(P.bricks[2]));
  } else {
    hvac(f, -0.1, 0, topY, 0.08, 0.07, 0.035);
    hvac(f, 0.12, -0.05, topY, 0.06, 0.06, 0.028);
  }
  // Loading bay door + yard crates
  f.face(s, 0, v1, 0, 1, -0.1, 0.1, 0.01, 0.095, rgb('#1e293b'), 0, 0.005);
  f.box(s, -hu + 0.14, 0.008, hv - 0.08, 0.07, 0.045, 0.06, wc(P.woodLight));
  f.box(s, hu - 0.14, 0.008, hv - 0.08, 0.06, 0.035, 0.05, wc(P.wood));
}

function buildWarehouse(lot: Lot): void {
  const { f, hu, hv, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.1;
  const midU = (u0 + u1) / 2;
  const wall = wc(r(1) > 0.45 ? P.concrete[2] : P.bricks[2]);
  const roof = wc(P.slate);
  const h = FLOOR_H * 1.85;

  // Twin corrugated gable bays
  for (const [bu0, bu1] of [[u0, midU - 0.015], [midU + 0.015, u1]]) {
    f.rbox(s, bu0, v0, bu1, v1, 0.008, h, wall, { top: roof });
    f.gable(s, (bu0 + bu1) / 2, 0.008 + h, (v0 + v1) / 2, bu1 - bu0, v1 - v0, 0.09, roof, false, 0.015);
    // Roll-up bay doors
    f.face(s, (bu0 + bu1) / 2, v1, 0, 1, -(bu1 - bu0) * 0.28, (bu1 - bu0) * 0.28, 0.012, 0.12, rgb('#1e293b'), 0, 0.005);
    windowsAround(f, bu0, v0, bu1, v1, [0.008 + h * 0.72], lot.tx * 31 + lot.ty, { bays: 2, wFrac: 0.65, winH: 0.032, lit: boarded ? 0 : lit });
  }
  if (!boarded) {
    container(f, -hu + 0.18, 0.008, hv - 0.07, true, pick(P.containers, r(2)));
    waterTank(f, u1 - 0.1, v0 + 0.1, 0.008 + h, 0.8);
  }
}

function buildFactory(lot: Lot): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  fence(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, 0.032, wc(P.steelDark), 0.2);

  const u0 = -hu + MARGIN + 0.02, u1 = hu - MARGIN - 0.02, v0 = -hv + MARGIN + 0.02, v1 = hv - MARGIN - 0.04;
  if (era >= 5) {
    // High-tech clean gigafactory
    const wall = wc(P.modern[0]);
    const h = FLOOR_H * 2.4;
    f.rbox(s, u0, v0, u1, v1 - 0.08, 0.008, h, wall, { top: wc(P.flatRoof[2]) });
    f.rbox(f.b.g, u0 + 0.06, v0 + 0.06, u1 - 0.06, v1 - 0.14, 0.008 + h, 0.01, rgb('#1d4ed8'));
    if (lit > 0 && !boarded) {
      f.rbox(f.b.e, u0 - 0.004, v1 - 0.08, u1 + 0.004, v1 - 0.072, 0.008 + h - 0.04, 0.02, rgb('#38bdf8'), { e: 1 });
    }
    f.cyl(m, u1 - 0.1, 0.008 + h, v0 + 0.1, 0.055, 0.18, wc(P.steel), 10);
    f.cyl(m, u1 - 0.24, 0.008 + h, v0 + 0.1, 0.055, 0.18, wc(P.steel), 10);
  } else if (era === 4 && r(1) > 0.45) {
    // Chemical refinery: Horton spheres + distillation columns + pipe rack
    f.rbox(s, u0, v0, -0.04, 0.04, 0.008, FLOOR_H * 1.6, wc(P.concrete[1]));
    f.ellipsoid(m, 0.18, 0.11, -0.14, 0.11, 0.1, 0.11, wc(P.white), 10, 6);
    f.ellipsoid(m, 0.18, 0.11, 0.14, 0.1, 0.095, 0.1, wc(P.white), 10, 6);
    f.cyl(m, -0.16, 0.008, 0.22, 0.05, 0.48, wc(P.steel), 10);
    f.cyl(m, -0.02, 0.008, 0.22, 0.045, 0.4, wc(P.steelDark), 10);
    // Flare stack
    f.cyl(m, u1 - 0.08, 0.008, v0 + 0.08, 0.02, 0.56, P.steelDark, 8);
    if (lit > 0 && !boarded) f.box(f.b.e, u1 - 0.08, 0.57, v0 + 0.08, 0.026, 0.032, 0.026, rgb('#f97316'), { e: 1 });
  } else {
    // Classic brick sawtooth foundry + tall banded smokestacks
    const wall = wc(pick(P.bricks, r(2)));
    const h = FLOOR_H * 2.1;
    f.rbox(s, u0, v0 + 0.08, u1, v1, 0.008, h, wall, { top: wc(P.slateDark) });
    const bays = 3;
    const bw = (u1 - u0) / bays;
    for (let i = 0; i < bays; i++) {
      const bu0 = u0 + i * bw, bu1 = bu0 + bw;
      f.prismU(s, bu0, bu1, v0 + 0.08, v1, 0.008 + h, 0.09, wc(P.slate), wall);
      // Northlight glazing strip
      f.face(f.b.g, (bu0 + bu1) / 2, v0 + 0.08, 0, -1, -bw * 0.35, bw * 0.35, 0.008 + h + 0.01, 0.008 + h + 0.06, P.winDay, lit > 0 && !boarded ? 0.5 : 0, 0.005);
    }
    windowsAround(f, u0, v0 + 0.08, u1, v1, [0.06, 0.06 + FLOOR_H], lot.tx * 73 + lot.ty, { wFrac: 0.6, lit: boarded ? 0 : lit });
    // Twin tall banded smokestacks
    for (const sx of [u0 + 0.08, u0 + 0.22]) {
      f.cyl(s, sx, 0.008, v0 + 0.06, 0.045, 0.52, wc(P.bricks[0]), 10, 0.03);
      f.cyl(s, sx, 0.45, v0 + 0.06, 0.036, 0.04, wc(P.white), 10, 0.033);
    }
  }
}

function buildGranary(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  if (era <= 2) {
    const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
    const h = FLOOR_H * 1.7;
    f.rbox(s, u0, v0, u1, v1, 0.008, h, wc(P.limestone[1]));
    f.gable(s, 0, 0.008 + h, 0, u1 - u0, v1 - v0, 0.12, wc(P.terracotta), true, 0.02);
    f.box(s, u0 + 0.08, 0.008, v1 + 0.03, 0.07, 0.045, 0.05, wc(P.thatch));
  } else {
    // Battery of tall cylindrical concrete/galvanized silos + elevated conveyor gallery
    const cols = lot.w >= 2 ? 4 : 2;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < 2; j++) {
        const su = -hu + 0.22 + i * ((hu * 2 - 0.44) / Math.max(1, cols - 1));
        const sv = -0.14 + j * 0.24;
        f.cyl(s, su, 0.008, sv, 0.095, 0.42, wc(P.concrete[2]), 12);
        f.dome(s, su, 0.428, sv, 0.095, wc(P.steel), 12, 3, 0.9);
      }
    }
    // Elevated headhouse conveyor gallery
    f.rbox(m, -hu + 0.14, -0.06, hu - 0.14, 0.06, 0.45, 0.065, wc(P.steelDark));
    // Truck receiving shed
    f.rbox(s, -hu + 0.1, hv - 0.2, hu - 0.1, hv - 0.06, 0.008, 0.12, wc(P.concrete[1]));
    if (lit > 0 && !boarded) f.box(f.b.e, 0, 0.51, 0, 0.06, 0.02, 0.04, rgb('#fef08a'), { e: 1 });
  }
}

function buildForge(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#2c3036')));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.1;
  const basalt = wc(rgb('#3b3f46'));
  f.rbox(s, u0, v0, u1, v1, 0.008, FLOOR_H * 1.8, basalt, { top: wc(P.slateDark) });
  f.gable(s, 0, 0.008 + FLOOR_H * 1.8, (v0 + v1) / 2, u1 - u0, v1 - v0, 0.12, wc(P.slateDark), true, 0.02);
  // Tapered square iron-banded furnace chimney
  f.cyl(s, -hu + 0.18, 0.008, v0 + 0.12, 0.1, 0.48, basalt, 4, 0.06);
  // Blazing furnace mouth + glowing molten trough
  if (lit > 0 && !boarded) {
    f.face(f.b.e, 0, v1, 0, 1, -0.09, 0.09, 0.02, 0.14, rgb('#f97316'), 1, 0.006);
    f.rbox(f.b.e, -0.05, v1, 0.05, hv - 0.07, 0.008, 0.015, rgb('#fde047'), { e: 1 });
  } else {
    f.face(s, 0, v1, 0, 1, -0.09, 0.09, 0.02, 0.14, rgb('#1e293b'), 0, 0.006);
  }
  // Outdoor anvil on oak stump
  f.cyl(s, hu - 0.16, 0.008, hv - 0.12, 0.04, 0.045, wc(P.timber), 8);
  f.box(m, hu - 0.16, 0.053, hv - 0.12, 0.07, 0.03, 0.035, P.steelDark);
}

function buildPowerPlant(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  if (era >= 5) {
    // Tokamak fusion plant: glowing cyan/violet torus + energy pylons
    const base = wc(P.modern[2]);
    f.rbox(s, u0, v0, u1, v1, 0.008, 0.12, base);
    f.cyl(s, 0, 0.128, 0, 0.34, 0.12, wc(P.steel), 16, 0.32);
    const active = lit > 0 && !boarded;
    f.cyl(active ? f.b.e : s, 0, 0.248, 0, 0.28, 0.04, active ? rgb('#22d3ee') : rgb('#334155'), 16, 0.28, undefined, active ? 1 : 0);
    f.dome(f.b.g, 0, 0.248, 0, 0.2, rgb('#818cf8'), 14, 4, 0.85);
    for (const [pu, pv] of [[u0 + 0.08, v0 + 0.08], [u1 - 0.08, v0 + 0.08], [u0 + 0.08, v1 - 0.08], [u1 - 0.08, v1 - 0.08]]) {
      f.cyl(m, pu, 0.128, pv, 0.025, 0.32, P.steel, 6, 0.012);
      if (lit > 0 && !boarded) f.box(f.b.e, pu, 0.448, pv, 0.032, 0.032, 0.032, rgb('#a78bfa'), { e: 1 });
    }
  } else if (era === 4) {
    // Nuclear fission containment dome + turbine hall + switchyard
    f.rbox(s, u0, 0.04, 0.02, v1, 0.008, FLOOR_H * 2.2, wc(P.concrete[0]));
    windowsAround(f, u0, 0.04, 0.02, v1, [0.06, 0.06 + FLOOR_H], lot.tx * 79 + lot.ty, { lit: boarded ? 0 : lit });
    const dR = Math.min(0.24, (u1 - u0) * 0.28);
    f.cyl(s, 0.16, 0.008, -0.1, dR, 0.26, wc(P.concrete[2]), 14);
    f.dome(s, 0.16, 0.268, -0.1, dR, wc(P.concrete[3]), 14, 4, 1.0);
    // Hyperbolic cooling tower
    const cx = -0.18, cz = -0.16;
    f.cyl(s, cx, 0.008, cz, 0.16, 0.18, wc(P.concrete[1]), 14, 0.11);
    f.cyl(s, cx, 0.188, cz, 0.11, 0.14, wc(P.concrete[2]), 14, 0.1);
    f.cyl(s, cx, 0.328, cz, 0.1, 0.1, wc(P.concrete[3]), 14, 0.125);
  } else {
    // Coal / thermal brick turbine hall + twin hyperbolic cooling towers + tall smokestacks
    const hallH = FLOOR_H * 2.4;
    f.rbox(s, u0, 0.02, u1, v1, 0.008, hallH, wc(P.bricks[0]), { top: wc(P.slateDark) });
    windowsAround(f, u0, 0.02, u1, v1, [0.05, 0.05 + FLOOR_H], lot.tx * 83 + lot.ty, { bays: 4, wFrac: 0.62, lit: boarded ? 0 : lit });
    // Twin hyperbolic cooling towers
    for (const cx of [-hu * 0.42, hu * 0.42]) {
      f.cyl(s, cx, 0.008, -hv * 0.36, 0.15, 0.16, wc(P.concrete[1]), 12, 0.105);
      f.cyl(s, cx, 0.168, -hv * 0.36, 0.105, 0.13, wc(P.concrete[2]), 12, 0.095);
      f.cyl(s, cx, 0.298, -hv * 0.36, 0.095, 0.09, wc(P.concrete[3]), 12, 0.12);
    }
    // Tall banded smokestack
    f.cyl(s, 0, 0.008, -hv * 0.42, 0.05, 0.62, wc(P.bricks[1]), 10, 0.032);
    f.cyl(s, 0, 0.54, -hv * 0.42, 0.038, 0.045, P.red, 10, 0.035);
    if (lit > 0 && !boarded) f.box(f.b.e, 0, 0.63, -hv * 0.42, 0.022, 0.022, 0.022, P.red, { e: 1 });
  }
}

function buildRecyclingCenter(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  const h = FLOOR_H * 1.8;
  f.rbox(s, u0, v0, 0.06, v1 - 0.08, 0.008, h, wc(P.modern[1]), { top: wc(P.greenRoof[0]) });
  f.rbox(f.b.g, u0 + 0.06, v0 + 0.06, 0.0, v1 - 0.14, 0.008 + h, 0.01, rgb('#2563eb'));
  // 3 color-coded sorting silos
  const siloCols: RGB[] = [rgb('#2563eb'), rgb('#16a34a'), rgb('#eab308')];
  for (let i = 0; i < 3; i++) {
    f.cyl(s, 0.2, 0.008, -hv + 0.18 + i * 0.18, 0.07, 0.22, wc(siloCols[i]), 10);
  }
  // Inclined conveyor & baled cubes
  f.box(m, 0.12, 0.08, hv - 0.16, 0.22, 0.02, 0.06, wc(P.steelDark), { rotY: 0.25 });
  if (!boarded) {
    f.box(s, -0.18, 0.008, hv - 0.1, 0.06, 0.04, 0.05, rgb('#3b82f6'));
    f.box(s, -0.09, 0.008, hv - 0.1, 0.06, 0.04, 0.05, rgb('#22c55e'));
    if (lit > 0) lampPost(f, u1 - 0.08, hv - 0.06, 0.008, 0.09, true);
  }
}

function buildSubstation(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#64748b')));
  fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.045, wc(P.steel), 0.18);

  // Twin transformer units with ceramic insulators + gantry busbars
  for (const tu of [-0.18, 0.18]) {
    f.box(s, tu, 0.008, -0.06, 0.2, 0.16, 0.18, wc(P.steelDark));
    for (const iu of [-0.05, 0.05]) {
      f.cyl(f.b.g, tu + iu, 0.168, -0.06, 0.022, 0.09, rgb('#38bdf8'), 8);
    }
  }
  // Steel gantry H-frames
  f.box(m, -0.26, 0.008, 0.18, 0.024, 0.28, 0.024, P.steel);
  f.box(m, 0.26, 0.008, 0.18, 0.024, 0.28, 0.024, P.steel);
  f.box(m, 0, 0.27, 0.18, 0.56, 0.022, 0.022, P.steel);
  if (lit > 0 && !boarded) {
    f.box(f.b.e, 0, 0.295, 0.18, 0.035, 0.025, 0.035, rgb('#22c55e'), { e: 1 });
  }
}

function buildFreightDepot(lot: Lot): void {
  const { f, hu, hv, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));

  // Dual rail tracks running along local u
  for (const rv of [-0.16, 0.04]) {
    f.rbox(s, -hu + 0.03, rv - 0.055, hu - 0.03, rv + 0.055, 0.008, 0.008, wc(P.gravel));
    f.rbox(m, -hu + 0.03, rv - 0.03, hu - 0.03, rv - 0.02, 0.016, 0.012, P.steelDark);
    f.rbox(m, -hu + 0.03, rv + 0.02, hu - 0.03, rv + 0.03, 0.016, 0.012, P.steelDark);
  }
  // Overhead orange/yellow gantry bridge crane straddling tracks
  const cu = -0.15;
  for (const lv of [-0.26, 0.16]) {
    f.box(m, cu - 0.16, 0.008, lv, 0.028, 0.34, 0.028, P.yellow);
    f.box(m, cu + 0.16, 0.008, lv, 0.028, 0.34, 0.028, P.yellow);
    f.box(m, cu, 0.34, lv, 0.36, 0.03, 0.03, P.yellow);
  }
  f.box(m, cu, 0.34, -0.05, 0.06, 0.035, 0.46, P.red);
  // Stacked shipping containers
  container(f, 0.35, 0.008, -0.16, true, wc(pick(P.containers, r(1))));
  container(f, 0.35, 0.078, -0.16, true, wc(pick(P.containers, r(2))));
  container(f, 0.35, 0.008, 0.04, true, wc(pick(P.containers, r(3))));
  // Small dispatch office
  const oTop = windowedBlock(f, -hu + 0.08, hv - 0.22, -hu + 0.42, hv - 0.05, 0.008, 1, {
    wall: wc(P.concrete[1]),
    trim: wc(P.steel),
    roof: wc(P.slate),
    lit,
    boarded,
  }, lot.tx * 53 + lot.ty);
  if (lit > 0 && !boarded) lampPost(f, 0, hv - 0.06, 0.008, 0.09, true);
  void oTop;
}

function buildParkingGarage(lot: Lot): void {
  const { f, hu, hv, level, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  const decks = Math.min(5, 2 + level);
  const deckH = 0.085;
  const conc = wc(P.concrete[1]);
  const dark = rgb('#1e2530');

  for (let k = 0; k < decks; k++) {
    const dy = 0.008 + k * deckH;
    // Recessed dark shadowed car bay interior
    f.rbox(s, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, dy, deckH - 0.022, dark);
    // Concrete floor slab + safety barrier wall
    f.rbox(s, u0, v0, u1, v1, dy + deckH - 0.022, 0.026, conc, { top: wc(P.asphalt) });
    if (lit > 0 && !boarded && k < decks - 1) {
      f.face(f.b.e, 0, v1, 0, 1, -(u1 - u0) * 0.35, (u1 - u0) * 0.35, dy + 0.035, dy + 0.048, rgb('#fde68a'), 1, 0.005);
    }
  }
  // Corner & mid perimeter columns
  for (const cu of [u0 + 0.015, 0, u1 - 0.015]) {
    for (const cv of [v0 + 0.015, v1 - 0.015]) {
      f.box(s, cu, 0.008, cv, 0.032, decks * deckH, 0.032, shade(conc, 0.92));
    }
  }
  // Rooftop cars + illuminated blue 'P' sign
  const roofY = 0.008 + decks * deckH + 0.004;
  if (!boarded) {
    car(f, -0.15, 0.08, false, P.cars[0], roofY);
    car(f, 0.14, -0.1, false, P.cars[2], roofY);
    f.box(s, u1 - 0.08, roofY, v1 - 0.08, 0.02, 0.11, 0.09, rgb('#1d4ed8'));
    if (lit > 0) f.box(f.b.e, u1 - 0.075, roofY + 0.045, v1 - 0.08, 0.024, 0.055, 0.055, rgb('#60a5fa'), { e: 1 });
  }
}

function buildAqueduct(lot: Lot): void {
  const { f, hu, hv, era, tiles, tx, ty, mesh, y0, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Sample true sloped corners (aqueduct is NON_PAD_STRUCTURES: isPad === 0)
  const corners = mesh ? tileCornerHeights(mesh, tiles, tx, ty) : [y0, y0, y0, y0];
  const minLocalY = lot.t.elevation === 0 ? WATER_Y - y0 - 0.14 : Math.min(...corners) - y0 - 0.06;

  const conn = neighborLocalSides(tiles, tx, ty, lot.w, lot.h, f.rot, (nt) =>
    nt.structure === 'aqueduct' || nt.structure === 'canal' || nt.structure === 'bridge' || nt.structure === 'rail_bridge' || !!nt.waterPipe
  );
  const anyNS = conn[0] || conn[2];
  const anyEW = conn[1] || conn[3];
  const chanY = 0.32;

  if (era >= 4) {
    // Pressurized municipal water main: galvanised pipe lying on the ground (saddled where terrain drops
    // away) with flange bands, a valve + teal hand-wheel at crossings; isolated tile = pale water tower.
    const pipeCol = wc(rgb('#8d99a4'));
    const flangeCol = wc(rgb('#5f7380'));
    const steel = wc(P.steel);
    if (!anyNS && !anyEW) {
      // Elevated municipal water tower (kept low enough to clear park trees)
      const legTop = 0.22;
      for (const [lu, lv] of [[-0.12, -0.12], [0.12, -0.12], [-0.12, 0.12], [0.12, 0.12]]) {
        f.box(m, lu, minLocalY, lv, 0.026, legTop - minLocalY, 0.026, steel);
      }
      f.cyl(s, 0, legTop, 0, 0.19, 0.13, wc(P.modern[1]), 12);
      f.dome(s, 0, legTop + 0.13, 0, 0.19, wc(rgb('#c9d0d6')), 12, 4, 0.8);
    } else {
      const pipeY = 0.06;
      const r = 0.032, yc = pipeY + r;
      const edge = 0.5 - 0.012;
      const runs: [boolean, number, number, boolean][] = [
        [conn[0], 0, hv, false],
        [conn[2], -hv, 0, false],
        [conn[1], 0, hu, true],
        [conn[3], -hu, 0, true],
      ];
      for (const [on, a0, a1, alongU] of runs) {
        if (!on) continue;
        if (alongU) {
          f.hcylU(m, a0, a1, 0, yc, r, pipeCol, 8, false);
          f.hcylU(m, a0 === 0 ? 0 : -edge, a0 === 0 ? 0.02 : -edge + 0.02, 0, yc, 0.038, flangeCol, 8, false);
          f.hcylU(m, a0 === 0 ? edge - 0.02 : -0.02, a0 === 0 ? edge : 0, 0, yc, 0.038, flangeCol, 8, false);
        } else {
          f.hcylV(m, a0, a1, 0, yc, r, pipeCol, 8, false);
          f.hcylV(m, a0 === 0 ? 0 : -edge, a0 === 0 ? 0.02 : -edge + 0.02, 0, yc, 0.038, flangeCol, 8, false);
          f.hcylV(m, a0 === 0 ? edge - 0.02 : -0.02, a0 === 0 ? edge : 0, 0, yc, 0.038, flangeCol, 8, false);
        }
      }
      // Saddle block only where the ground falls away more than 0.1 below the pipe
      if (pipeY - minLocalY > 0.1) {
        f.box(s, 0, minLocalY, 0, 0.07, yc - r - minLocalY, 0.07, wc(P.concrete[1]));
      }
      if (anyNS && anyEW) {
        f.box(m, 0, yc + r, 0, 0.05, 0.05, 0.05, wc(rgb('#6e7f8c')));
        f.cyl(m, 0, yc + r + 0.05, 0, 0.018, 0.008, wc(rgb('#3d8fa6')), 8);
      }
    }
    void lit;
    return;
  }

  // Roman limestone stone arcade
  const stone = wc(P.limestone[1]);
  const stoneDark = wc(P.limestone[3]);
  const emitSpan = (uA: number, uB: number, vA: number, vB: number, alongU: boolean): void => {
    const len = alongU ? uB - uA : vB - vA;
    // Piers down to minLocalY so they never float on sloped hills
    if (alongU) {
      for (const pu of [uA + 0.06, uB - 0.06]) {
        f.box(s, pu, minLocalY, (vA + vB) / 2, 0.11, chanY - minLocalY, 0.16, stone);
      }
    } else {
      for (const pv of [vA + 0.06, vB - 0.06]) {
        f.box(s, (uA + uB) / 2, minLocalY, pv, 0.16, chanY - minLocalY, 0.11, stone);
      }
    }
    // Upper channel trough + azure water
    f.rbox(s, uA, vA, uB, vB, chanY, 0.075, stoneDark);
    f.rbox(f.b.g, uA + 0.01, vA + 0.03, uB - 0.01, vB - 0.03, chanY + 0.068, 0.012, boarded ? rgb('#334155') : P.water);
    void len;
  };

  // Central pier always grounded
  f.box(s, 0, minLocalY, 0, 0.18, chanY - minLocalY, 0.18, stone);
  f.rbox(s, -0.09, -0.09, 0.09, 0.09, chanY, 0.078, stoneDark);
  if (conn[0] || (!anyNS && !anyEW)) emitSpan(-0.08, 0.08, 0, hv, false);
  if (conn[2] || (!anyNS && !anyEW)) emitSpan(-0.08, 0.08, -hv, 0, false);
  if (conn[1]) emitSpan(0, hu, -0.08, 0.08, true);
  if (conn[3]) emitSpan(-hu, 0, -0.08, 0.08, true);
  if (!anyNS && !anyEW) {
    // Isolated aqueduct gets a Roman castellum water-tower tank
    f.cyl(s, 0, chanY + 0.075, 0, 0.16, 0.12, stone, 10);
    f.dome(s, 0, chanY + 0.195, 0, 0.16, wc(P.terracotta), 10, 3, 0.8);
  }
}

function buildQuay(lot: Lot): void {
  const { f, hu, hv, waterSides, lit, abandoned, damaged } = lot;
  const m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  // Sit flush atop terrain3d seawall pad without clipping seawall coping
  pad(f, -hu + 0.01, -hv + 0.01, hu - 0.01, hv - 0.01, wc(P.paving), 0, 0.014);
  pad(f, -hu + 0.07, -hv + 0.07, hu - 0.07, hv - 0.07, wc(P.limestone[2]), 0.014, 0.008);

  const emitEdgeProps = (side: number): void => {
    const pos = [-0.28, 0, 0.28];
    for (let i = 0; i < pos.length; i++) {
      const t = pos[i];
      const u = side === 1 ? hu - 0.06 : side === 3 ? -hu + 0.06 : t;
      const v = side === 0 ? hv - 0.06 : side === 2 ? -hv + 0.06 : t;
      f.cyl(m, u, 0.022, v, 0.018, 0.045, P.steelDark, 8);
      if (i === 1 && !boarded) {
        if (lot.t.blockaded) {
          f.box(m, u, 0.022, v, 0.01, 0.09, 0.01, P.steelDark);
          f.box(f.b.e, u, 0.112, v, 0.022, 0.018, 0.022, P.red, { e: 1 });
        } else {
          lampPost(f, u, v, 0.022, 0.085, lit > 0);
        }
      }
    }
  };
  for (let d = 0; d < 4; d++) {
    if (waterSides[d]) emitEdgeProps(d);
  }
}

function buildWall(lot: Lot): void {
  const { f, hu, hv, era, tiles, tx, ty, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const conn = neighborLocalSides(tiles, tx, ty, lot.w, lot.h, f.rot, (nt) =>
    nt.structure === 'wall' || nt.structure === 'gate' || nt.structure === 'citadel' || nt.structure === 'barracks'
  );
  const anyConn = conn.some(Boolean);
  const wallCol = wc(era === 1 ? P.timber : era >= 4 ? P.concrete[2] : P.limestone[1]);
  const trimCol = wc(era === 1 ? P.wood : era >= 4 ? P.steelDark : P.limestone[3]);
  const wH = era === 1 ? 0.22 : era >= 4 ? 0.34 : 0.28;
  const th = 0.11;

  // Central bastion pier
  f.box(s, 0, 0, 0, th * 1.4, wH + 0.04, th * 1.4, trimCol);

  const emitSeg = (u0: number, v0: number, u1: number, v1: number, alongU: boolean): void => {
    f.rbox(s, u0, v0, u1, v1, 0, wH, wallCol, { top: trimCol });
    if (era >= 2 && era <= 3) {
      // Crenellated merlons
      const steps = 3;
      for (let i = 0; i < steps; i++) {
        const t = -0.5 + (i + 0.5) / steps;
        if (alongU) f.box(s, (u0 + u1) / 2 + t * (u1 - u0), wH, (v0 + v1) / 2, 0.06, 0.04, th, trimCol);
        else f.box(s, (u0 + u1) / 2, wH, (v0 + v1) / 2 + t * (v1 - v0), th, 0.04, 0.06, trimCol);
      }
    } else if (era >= 5 && lit > 0 && !abandoned && !damaged) {
      f.rbox(f.b.e, u0, v0, u1, v1, wH, 0.018, rgb('#38bdf8'), { e: 1 });
    }
  };

  if (conn[0]) emitSeg(-th / 2, 0, th / 2, hv, false);
  if (conn[2]) emitSeg(-th / 2, -hv, th / 2, 0, false);
  if (conn[1] || !anyConn) emitSeg(0, -th / 2, hu, th / 2, true);
  if (conn[3] || !anyConn) emitSeg(-hu, -th / 2, 0, th / 2, true);
}

function buildGate(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  // Roadway slab passing cleanly underneath at ROAD_LIFT
  f.rbox(s, -0.22, -hv, 0.22, hv, 0, ROAD_LIFT, wc(P.asphalt));

  const wallCol = wc(era === 1 ? P.timber : era >= 4 ? P.concrete[2] : P.limestone[1]);
  const roofCol = wc(era <= 3 ? P.terracottaDark : P.slateDark);
  const tH = era === 1 ? 0.28 : 0.4;
  // Twin flanking gatehouse towers
  for (const tu of [-hu + 0.14, hu - 0.14]) {
    f.box(s, tu, 0, 0, 0.24, tH, 0.26, wallCol);
    f.hip(s, tu, tH, 0, 0.26, 0.28, 0.11, roofCol);
    if (lit > 0 && !abandoned && !damaged) {
      f.face(f.b.e, tu, 0.13, 0, 1, -0.025, 0.025, tH * 0.55, tH * 0.72, rgb('#fbbf24'), 1, 0.004);
    }
  }
  // Overhead gatehouse arch bridge spanning road
  f.rbox(s, -hu + 0.14, -0.11, hu - 0.14, 0.11, 0.21, 0.12, wallCol);
  f.rbox(s, -hu + 0.14, -0.12, hu - 0.14, 0.12, 0.33, 0.035, wc(P.limestone[3]));
  if (!abandoned && !damaged) flagPole(f, hu - 0.14, 0, tH + 0.09, 0.14, civCol);
}

export const INDUSTRIAL_BUILDERS: Record<IndustrialStructureType, (lot: Lot) => void> = {
  farm: buildFarm,
  lumber_camp: buildLumberCamp,
  mine: buildMine,
  workshop: buildWorkshop,
  warehouse: buildWarehouse,
  factory: buildFactory,
  granary: buildGranary,
  forge: buildForge,
  power_plant: buildPowerPlant,
  recycling_center: buildRecyclingCenter,
  substation: buildSubstation,
  freight_depot: buildFreightDepot,
  parking_garage: buildParkingGarage,
  aqueduct: buildAqueduct,
  quay: buildQuay,
  wall: buildWall,
  gate: buildGate,
};
