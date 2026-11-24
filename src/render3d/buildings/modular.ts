/**
 * Modular RCI procedural building generators driven by DistrictArchTheme, era, level, and lot footprint.
 * Covers 10 types: house, townhouse, villa, apartment, market, tavern, bank, emporium, office_tower, stock_exchange.
 */
import {
  FLOOR_H,
  MARGIN,
  P,
  Lot,
  RGB,
  band,
  bench,
  car,
  domeOnDrum,
  fence,
  fountain,
  lampPost,
  lawn,
  neighborLocalSides,
  pad,
  pick,
  portico,
  rgb,
  roofClutter,
  roofGarden,
  shade,
  weatherCol,
  windowedBlock,
  windowsAround,
  MatKind,
  curtainTower,
  decoCrown,
  lotMaterialKind,
  lotWalls,
  mansard,
  tintCol,
  beacon,
  glassAllowed,
  jitteredCore,
} from './kit.ts';

export type ModularStructureType =
  | 'house'
  | 'townhouse'
  | 'villa'
  | 'apartment'
  | 'market'
  | 'tavern'
  | 'bank'
  | 'emporium'
  | 'office_tower'
  | 'stock_exchange';

function buildHouse(lot: Lot): void {
  const { f, hu, hv, style, era, level, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn));
  if (!boarded) {
    fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.028, wc(style === 'medieval' ? P.timber : P.woodLight), 0.16);
  }
  const u0 = -hu + 0.1, u1 = hu - 0.1, v0 = -hv + 0.12, v1 = hv - 0.14;
  // Front walkway
  f.rbox(s, -0.04, v1, 0.04, hv - 0.03, 0.008, 0.006, wc(P.paving));

  if (style === 'medieval' || era <= 2) {
    const wall = wc(pick(P.stucco, r(1)));
    const roof = wc(era === 1 ? P.thatch : P.terracotta);
    const h = FLOOR_H * (level >= 2 ? 1.55 : 1.15);
    f.rbox(s, u0, v0, u1, v1, 0.008, h, wall, { top: roof });
    // Timber framing bands
    band(f, u0, v0, u1, v1, 0.008 + h * 0.55, 0.012, 0.005, wc(P.timber));
    f.gable(s, (u0 + u1) / 2, 0.008 + h, (v0 + v1) / 2, u1 - u0, v1 - v0, 0.11, roof, true, 0.02);
    f.box(s, u1 - 0.08, 0.008 + h, v0 + 0.06, 0.04, 0.14, 0.04, wc(P.bricks[0]));
    windowsAround(f, u0, v0, u1, v1, [0.035], lot.tx * 97 + lot.ty, { bays: 2, lit: boarded ? 0 : lit, wFrac: 0.42 });
  } else if (style === 'glass' || era >= 5) {
    // Cantilevered modernist pavilion
    const wall = wc(pick(P.modern, r(2)));
    const trim = wc(P.woodLight);
    const h1 = FLOOR_H * 1.1;
    f.rbox(s, u0, v0, u1 - 0.06, v1, 0.008, h1, wall, { top: trim });
    f.rbox(s, u0 + 0.04, v0 + 0.02, u1 + 0.02, v1 - 0.02, 0.008 + h1, FLOOR_H * 0.95, trim, { top: wc(P.flatRoof[0]) });
    // Large modern glass strip
    f.face(f.b.g, 0, v1, 0, 1, u0 + 0.04, u1 - 0.1, 0.025, 0.008 + h1 * 0.82, boarded ? rgb('#232a33') : P.winDay, lit > 0 && !boarded ? 0.4 : 0, 0.005);
    windowsAround(f, u0 + 0.04, v0 + 0.02, u1 + 0.02, v1 - 0.02, [0.008 + h1 + 0.02], lot.tx * 67 + lot.ty, { bays: 2, lit: boarded ? 0 : lit, wFrac: 0.65 });
    // Solar panel
    f.rbox(f.b.g, u0 + 0.08, v0 + 0.08, u1 - 0.04, v1 - 0.08, 0.008 + h1 + FLOOR_H * 0.95, 0.008, rgb('#1d4ed8'));
  } else {
    // Classical / Brick suburban home with porch & garage wing
    const wall = wc(pick(style === 'brick' ? P.bricks : P.paint, r(3)));
    const roof = wc(r(4) > 0.5 ? P.slate : P.terracottaDark);
    const floors = level >= 3 ? 2 : 1;
    const topY = windowedBlock(f, u0, v0, u1 - 0.05, v1 - 0.04, 0.008, floors, {
      wall,
      trim: wc(P.white),
      roof,
      bayW: 0.16,
      lit,
      boarded,
      cornice: false,
      parapet: false,
    }, lot.tx * 73 + lot.ty);
    if (r(5) > 0.45) f.hip(s, (u0 + u1 - 0.05) / 2, topY, (v0 + v1 - 0.04) / 2, u1 - u0 - 0.03, v1 - v0 - 0.02, 0.1, roof);
    else f.gable(s, (u0 + u1 - 0.05) / 2, topY, (v0 + v1 - 0.04) / 2, u1 - u0 - 0.05, v1 - v0 - 0.04, 0.1, roof, true, 0.02);
    // Front porch + steps
    f.rbox(s, u0 + 0.06, v1 - 0.04, u1 - 0.1, v1 + 0.03, 0.008, 0.02, wc(P.limestone[1]));
    f.rbox(s, u0 + 0.06, v1 - 0.04, u1 - 0.1, v1 + 0.03, 0.008 + FLOOR_H * 0.85, 0.012, roof);
    if (!boarded && r(6) > 0.35) car(f, u1 - 0.04, v1 - 0.02, false, pick(P.cars, r(7)), 0.008);
  }
  if (!boarded) {
    f.tree(-hu + 0.08, hv - 0.09, 0.52, r(8));
    if (hu > 0.6) f.tree(hu - 0.1, -hv + 0.1, 0.58, r(9), r(10) > 0.7);
  }
}

function buildTownhouse(lot: Lot): void {
  const { f, hu, hv, style, level, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const adjTown = neighborLocalSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h, f.rot, (nt) => nt.structure === 'townhouse');
  const uStart = adjTown[3] ? -hu + 0.01 : -hu + MARGIN;
  const uEnd = adjTown[1] ? hu - 0.01 : hu - MARGIN;
  const v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.04;
  const bays = Math.max(2, Math.round((uEnd - uStart) / 0.42));
  const bayW = (uEnd - uStart) / bays;
  const baseFloors = Math.min(4, 2 + level);

  for (let i = 0; i < bays; i++) {
    const bu0 = uStart + i * bayW + (i === 0 ? 0 : 0.006);
    const bu1 = uStart + (i + 1) * bayW - (i === bays - 1 ? 0 : 0.006);
    const pal = style === 'brick' ? P.brownstone : style === 'glass' ? P.modern : style === 'classical' ? P.stucco : P.paint;
    const wall = wc(tintCol(lot, pick(pal, r(20 + i)), 200 + i * 2));
    const trim = wc(pick(P.limestone, r(30 + i)));
    const roofCol = wc(style === 'medieval' ? P.terracotta : P.slateDark);
    const fl = baseFloors + (i % 2 === 0 && r(40 + i) > 0.6 ? 1 : 0);
    const blind: number[] = [];
    if (i > 0 || adjTown[3]) blind.push(3);
    if (i < bays - 1 || adjTown[1]) blind.push(1);
    const topY = windowedBlock(f, bu0, v0, bu1, v1, 0.008, fl, {
      wall,
      trim,
      roof: roofCol,
      bayW: 0.13,
      lit,
      boarded,
      blind,
      cornice: true,
      parapet: style !== 'medieval',
    }, lot.tx * 131 + lot.ty * 17 + i);
    // Front stoop
    f.rbox(s, (bu0 + bu1) / 2 - 0.055, v1, (bu0 + bu1) / 2 + 0.055, v1 + 0.05, 0.008, 0.032, trim);
    if (style === 'medieval') {
      f.gable(s, (bu0 + bu1) / 2, topY, (v0 + v1) / 2, bu1 - bu0, v1 - v0, 0.1, roofCol, false, 0.01);
    } else if (style === 'classical') {
      mansard(f, bu0 + 0.005, v0 + 0.005, bu1 - 0.005, v1 - 0.005, topY + 0.04, 0.06, roofCol, lit, lot.tx + i);
    } else if (i === 0 && r(50) > 0.65 && !boarded) {
      roofClutter(f, bu0, v0, bu1, v1, topY, lot.tx + i, { tank: false, wall });
    }
  }
  if (!boarded && r(55) > 0.5) lampPost(f, 0, hv - 0.04, 0.008, 0.085, lit > 0);
}

function buildVilla(lot: Lot): void {
  const { f, hu, hv, style, level, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawnDark));
  fence(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, 0.038, wc(P.limestone[1]), 0.18);

  const u0 = -hu + 0.09, u1 = hu - 0.09, v0 = -hv + 0.09, v1 = hv - 0.11;
  const wall = wc(style === 'glass' ? P.modern[0] : style === 'brick' ? P.bricks[4] : pick(P.stucco, r(1)));
  const trim = wc(P.limestone[2]);
  const roof = wc(style === 'glass' ? P.flatRoof[0] : style === 'brick' ? P.slate : P.terracotta);
  const fl = Math.min(3, 1 + Math.ceil(level * 0.7));

  // Main rear pavilion + two courtyard wings (U-shape)
  const backV0 = v0, backV1 = v0 + (v1 - v0) * 0.56;
  const topY = windowedBlock(f, u0, backV0, u1, backV1, 0.008, fl, {
    wall,
    trim,
    roof,
    bayW: 0.15,
    lit,
    boarded,
    parapet: style === 'glass' || lot.era > 3,
  }, lot.tx * 83 + lot.ty);
  // Left & right wings
  const wingW = (u1 - u0) * 0.3;
  const wTop = windowedBlock(f, u0, backV1, u0 + wingW, v1 - 0.04, 0.008, Math.max(1, fl - 1), {
    wall,
    trim,
    roof,
    bayW: 0.14,
    lit,
    boarded,
    parapet: style === 'glass' || lot.era > 3,
  }, lot.tx * 89 + lot.ty);
  windowedBlock(f, u1 - wingW, backV1, u1, v1 - 0.04, 0.008, Math.max(1, fl - 1), {
    wall,
    trim,
    roof,
    bayW: 0.14,
    lit,
    boarded,
    parapet: style === 'glass' || lot.era > 3,
  }, lot.tx * 91 + lot.ty);

  if (style !== 'glass' && lot.era <= 3) {
    f.hip(s, (u0 + u1) / 2, topY, (backV0 + backV1) / 2, u1 - u0 + 0.02, backV1 - backV0 + 0.02, 0.1, roof);
    f.hip(s, u0 + wingW / 2, wTop, (backV1 + v1 - 0.04) / 2, wingW + 0.01, v1 - 0.04 - backV1 + 0.02, 0.07, roof);
    f.hip(s, u1 - wingW / 2, wTop, (backV1 + v1 - 0.04) / 2, wingW + 0.01, v1 - 0.04 - backV1 + 0.02, 0.07, roof);
  }
  // Courtyard stone terrace & swimming pool
  pad(f, u0 + wingW, backV1, u1 - wingW, v1 - 0.03, wc(P.limestone[2]), 0.008, 0.007);
  if (!boarded) {
    const pw = (u1 - u0 - wingW * 2) * 0.65;
    if (pw > 0.08) {
      f.rbox(s, -pw / 2 - 0.01, backV1 + 0.04, pw / 2 + 0.01, v1 - 0.07, 0.014, 0.008, trim);
      f.rbox(f.b.g, -pw / 2, backV1 + 0.05, pw / 2, v1 - 0.08, 0.016, 0.007, P.water);
    }
    f.tree(-hu + 0.07, hv - 0.08, 0.55, r(12), style === 'classical');
    f.tree(hu - 0.07, hv - 0.08, 0.55, r(13), style === 'classical');
  }
}

function buildApartment(lot: Lot): void {
  const { f, hu, hv, style, level, density, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const area = lot.w * lot.h;
  const historic = style === 'medieval' || era <= 2;
  // Height falloff from the district core (ref1: low-rise fabric stepping down to the edge).
  const core = jitteredCore(lot);
  const floors = Math.min(
    18,
    Math.round(4 + 12 * core),
    Math.max(3, 2 + level * 2 + density + (area >= 4 ? 3 : 0) + (r(1) > 0.6 ? 1 : 0))
  );
  let mk: MatKind = historic || style === 'pantheon' ? 'brick' : lotMaterialKind(lot);
  // 30% of non-core residential lots become 3-5 floor brownstone rows
  const lowRise = !historic && style !== 'pantheon' && core < 0.6 && r(21) < 0.3;
  if (lowRise) mk = 'brownstone';
  // occasional front setback with forecourt + street tree on small lots
  const sb = !historic && area < 4 && r(17) < 0.3 ? 0.05 : 0;
  // 1x1 non-core lots: ~70% coverage footprint with side gaps and an occasional courtyard tree
  const gap = !historic && area < 2 && core < 0.7 ? 0.05 : 0;
  const u0 = -hu + MARGIN + gap, u1 = hu - MARGIN - gap, v0 = -hv + MARGIN + gap, v1 = hv - MARGIN - gap - sb;
  if (sb > 0 && !boarded) f.tree(hu - 0.1, hv - 0.06, 0.5, r(18));
  if (gap > 0 && !boarded && r(22) < 0.33) f.tree(-hu + 0.09, -hv + 0.09, 0.45, r(23));

  if (historic) {
    // Courtyard insula
    const wall = wc(pick(P.bricks, r(2)));
    const roof = wc(P.terracotta);
    const fl = Math.min(5, floors);
    const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, fl, {
      wall,
      trim: wc(P.limestone[1]),
      roof,
      shop: true,
      awning: pick(P.awnings, r(3)),
      lit,
      boarded,
      parapet: false,
    }, lot.tx * 101 + lot.ty);
    f.hip(s, 0, topY, 0, u1 - u0 + 0.02, v1 - v0 + 0.02, 0.12, roof);
  } else if (mk === 'glass') {
    // Sleek curtain-wall podium + glass tower (setbacks on taller ones)
    const podiumFl = Math.min(3, Math.ceil(floors * 0.25));
    const pTop = windowedBlock(f, u0, v0, u1, v1, 0.008, podiumFl, {
      wall: wc(P.concrete[1]),
      trim: wc(P.steel),
      roof: wc(P.flatRoof[1]),
      shop: true,
      awning: pick(P.awnings, r(4)),
      lit,
      boarded,
    }, lot.tx * 103 + lot.ty);
    const tFl = Math.max(3, floors - podiumFl);
    const ins = (u1 - u0) * 0.09;
    curtainTower(lot, u0 + ins, v0 + ins, u1 - ins, v1 - ins, pTop, tFl, { boarded, setbacks: tFl >= 9 && r(19) < 0.4, needle: tFl >= 13 && r(20) < 0.35 });
  } else if (style === 'pantheon') {
    // Terraced white eco-arcology with planted setbacks
    let cy = 0.008;
    let inset = 0;
    const tiers = area >= 4 ? 3 : 2;
    for (let t = 0; t < tiers; t++) {
      const tu0 = u0 + inset, tu1 = u1 - inset, tv0 = v0 + inset, tv1 = v1 - inset;
      const tierFl = Math.max(2, Math.round(floors / tiers));
      const nextY = windowedBlock(f, tu0, tv0, tu1, tv1, cy, tierFl, {
        wall: wc(P.marble[t % P.marble.length]),
        trim: wc(P.limestone[2]),
        roof: wc(P.greenRoof[0]),
        shop: t === 0,
        lit,
        boarded,
      }, lot.tx * 107 + lot.ty + t);
      if (!boarded) roofGarden(f, tu0 + 0.02, tv0 + 0.02, tu1 - 0.02, tv1 - 0.02, nextY, lot.tx + t);
      cy = nextY;
      inset += Math.min(0.14, (u1 - u0) * 0.14);
    }
  } else {
    // Masonry mid/high-rise: material, tint, setbacks and crown vary per lot (ref1 mix of brick / stone / brownstone)
    const { wall: w0, trim: t0 } = lotWalls(lot, mk);
    const wall = wc(w0);
    const trim = wc(t0);
    const roof = wc(pick(P.flatRoof, r(10)));
    const fl = mk === 'brownstone' ? Math.max(3, Math.min(5, floors)) : floors;
    const setback = (fl >= 7 && r(14) < 0.55) || (area >= 4 && fl >= 7);
    const lowerFl = setback ? Math.max(4, Math.ceil(fl * 0.55)) : fl;
    const topLow = windowedBlock(f, u0, v0, u1, v1, 0.008, lowerFl, {
      wall,
      trim,
      roof,
      shop: true,
      awning: pick(P.awnings, r(11)),
      piers: mk === 'brick' && lowerFl >= 5,
      lit,
      boarded,
    }, lot.tx * 109 + lot.ty);
    let topY = topLow;
    let tu0 = u0, tu1 = u1, tv0 = v0, tv1 = v1;
    if (setback) {
      const ins = (u1 - u0) * 0.15;
      tu0 = u0 + ins; tu1 = u1 - ins; tv0 = v0 + ins; tv1 = v1 - ins;
      topY = windowedBlock(f, tu0, tv0, tu1, tv1, topLow, fl - lowerFl, {
        wall: shade(wall, 1.04),
        trim,
        roof,
        piers: true,
        lit,
        boarded,
      }, lot.tx * 113 + lot.ty);
    }
    if (!boarded) {
      if (fl > 9 && (mk === 'limestone' || mk === 'brick' || mk === 'concrete') && r(24) < 0.2) {
        decoCrown(f, tu0, tv0, tu1, tv1, topY, wall, trim, lit, lot.tx * 7 + lot.ty);
      } else if ((mk === 'brick' || mk === 'brownstone') && !setback && fl <= 9 && r(15) < 0.25) {
        mansard(f, tu0 - 0.002, tv0 - 0.002, tu1 + 0.002, tv1 + 0.002, topY + 0.04, 0.07, wc(P.slate), lit, lot.tx * 3 + lot.ty);
      } else if (r(16) < 0.92) {
        roofClutter(f, tu0, tv0, tu1, tv1, topY, lot.tx * 29 + lot.ty, { green: r(12) < 0.25, tank: r(13) < 0.34, wall });
        if (fl > 12 && lit > 0) beacon(f, (tu0 + tu1) / 2, (tv0 + tv1) / 2, topY + 0.055);
      }
    }
  }
  if (!boarded && area >= 4) {
    lampPost(f, -hu + 0.12, hv - 0.03, 0.008, 0.09, lit > 0);
    lampPost(f, hu - 0.12, hv - 0.03, 0.008, 0.09, lit > 0);
  }
}

function buildMarket(lot: Lot): void {
  const { f, hu, hv, style, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.gravel));

  const variant = Math.floor(r(1) * 3);
  if (variant === 0 && style !== 'glass') {
    // Open-air striped market stalls + fountain
    const cols = Math.max(2, Math.round(hu * 2));
    const rows = Math.max(2, Math.round(hv * 2));
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        if (lot.w >= 2 && i === 0 && j === 0) continue;
        const su = -hu + 0.22 + i * ((hu * 2 - 0.44) / Math.max(1, cols - 1));
        const sv = -hv + 0.22 + j * ((hv * 2 - 0.44) / Math.max(1, rows - 1));
        const aw = wc(pick(P.awnings, r(10 + i * 3 + j)));
        f.box(s, su, 0.008, sv, 0.18, 0.045, 0.12, wc(P.woodLight));
        for (const [du, dv] of [[-0.08, -0.05], [0.08, -0.05], [-0.08, 0.05], [0.08, 0.05]]) {
          f.box(s, su + du, 0.053, sv + dv, 0.01, 0.055, 0.01, wc(P.timber));
        }
        f.gable(s, su, 0.108, sv, 0.2, 0.14, 0.045, aw, true, 0.01);
        if (lit > 0 && !boarded) f.box(f.b.e, su, 0.095, sv, 0.03, 0.015, 0.03, rgb('#fde68a'), { e: 1 });
      }
    }
    if (lot.w >= 2 && !boarded) fountain(f, 0, 0, 0.18, 0.008, lit > 0);
  } else if (style === 'glass' || variant === 2) {
    // Glass-vaulted galleria market hall
    const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
    const h = FLOOR_H * 1.4;
    f.rbox(s, u0, v0, u1, v1, 0.008, h, wc(P.limestone[1]));
    windowsAround(f, u0, v0, u1, v1, [0.025], lot.tx * 41 + lot.ty, { wFrac: 0.72, winH: h * 0.65, lit: boarded ? 0 : lit });
    f.barrelU(f.b.g, u0 + 0.02, u1 - 0.02, v0 + 0.04, v1 - 0.04, 0.008 + h, 0.16, boarded ? rgb('#232a33') : rgb('#e5c787'), 10, lit > 0 && !boarded ? 0.65 : 0, wc(P.steelDark));
  } else {
    // Brick covered market hall with clerestory gable
    const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
    const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 2, {
      wall: wc(pick(P.bricks, r(3))),
      trim: wc(P.limestone[2]),
      roof: wc(P.slate),
      shop: true,
      awning: pick(P.awnings, r(4)),
      lit,
      boarded,
      parapet: false,
    }, lot.tx * 43 + lot.ty);
    f.gable(s, 0, topY, 0, u1 - u0, v1 - v0, 0.13, wc(P.terracotta), true, 0.02);
  }
}

function buildTavern(lot: Lot): void {
  const { f, hu, hv, style, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const u0 = -hu + MARGIN + 0.02, u1 = hu - MARGIN - 0.02, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.08;
  const warmLit = boarded ? 0 : Math.max(lit, lit > 0 ? 0.88 : 0);
  const wall = wc(style === 'medieval' ? P.stucco[0] : style === 'glass' ? P.modern[1] : pick(P.bricks, r(1)));
  const trim = wc(style === 'medieval' ? P.timber : P.limestone[1]);
  const roof = wc(style === 'medieval' ? P.terracottaDark : P.slateDark);
  const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 2, {
    wall,
    trim,
    roof,
    shop: true,
    awning: pick(P.awnings, r(2)),
    lit: warmLit,
    boarded,
    parapet: style !== 'medieval',
  }, lot.tx * 59 + lot.ty);
  if (style === 'medieval') {
    f.gable(s, 0, topY, (v0 + v1) / 2, u1 - u0, v1 - v0, 0.14, roof, false, 0.02);
    f.box(s, u1 - 0.08, topY, v0 + 0.08, 0.045, 0.16, 0.045, wc(P.bricks[0]));
  } else if (style === 'brick' || r(3) > 0.5) {
    mansard(f, u0, v0, u1, v1, topY + 0.04, 0.06, wc(P.slate), lit, lot.tx);
  } else if (!boarded) {
    roofClutter(f, u0, v0, u1, v1, topY, lot.tx * 3 + lot.ty, { wall });
  }
  // Glowing tavern sign & outdoor beer-garden tables
  if (!boarded) {
    if (lit > 0) f.box(f.b.e, 0, 0.008 + FLOOR_H * 1.4, v1 + 0.02, 0.12, 0.04, 0.015, rgb('#f59e0b'), { e: 1 });
    bench(f, -0.14, hv - 0.06, true, 0.008);
    bench(f, 0.14, hv - 0.06, true, 0.008);
    lampPost(f, u0 + 0.04, hv - 0.04, 0.008, 0.085, lit > 0);
  }
}

function buildBank(lot: Lot): void {
  const { f, hu, hv, style, level, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[1]), 0, 0.012);

  const u0 = -hu + MARGIN + 0.02, u1 = hu - MARGIN - 0.02, v0 = -hv + MARGIN + 0.02, v1 = hv - MARGIN - 0.08;
  const wall = wc(style === 'glass' ? P.slate : pick(P.marble, r(1)));
  const trim = wc(P.limestone[2]);

  if (style === 'glass') {
    const fl = 3 + level * 2;
    const topY = windowedBlock(f, u0, v0, u1, v1, 0.012, fl, {
      wall: wc(P.steelDark),
      trim: wc(P.steel),
      roof: wc(P.flatRoof[0]),
      win: rgb('#60a5fa'),
      lit,
      boarded,
      piers: true,
    }, lot.tx * 61 + lot.ty);
    f.rbox(s, u0 + 0.1, v0 + 0.1, u1 - 0.1, v1 - 0.1, topY, 0.09, wc(P.steel));
  } else {
    // Classical marble temple bank with portico + verdigris copper dome
    const fl = 2 + Math.min(2, level);
    const topY = windowedBlock(f, u0, v0, u1, v1, 0.012, fl, {
      wall,
      trim,
      roof: wc(P.limestone[0]),
      bayW: 0.15,
      lit,
      boarded,
      piers: true,
    }, lot.tx * 61 + lot.ty);
    portico(f, -Math.min(0.28, (u1 - u0) * 0.36), Math.min(0.28, (u1 - u0) * 0.36), v1 + 0.055, 0.08, 0.012, FLOOR_H * 1.35, 4, trim, true, wc(P.copper));
    domeOnDrum(f, 0, (v0 + v1) / 2, topY, Math.min(0.18, (u1 - u0) * 0.25), 0.07, wall, wc(P.copper), true, boarded ? 0 : lit);
  }
}

function buildEmporium(lot: Lot): void {
  const { f, hu, hv, style, level, r, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  const fl = Math.min(6, 2 + level + (lot.w >= 2 ? 1 : 0));
  const wall = wc(style === 'glass' ? P.modern[0] : pick(P.limestone, r(1)));
  const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, fl, {
    wall,
    trim: wc(P.limestone[3]),
    roof: wc(P.slate),
    shop: true,
    awning: pick(P.awnings, r(2)),
    piers: true,
    lit,
    boarded,
  }, lot.tx * 67 + lot.ty);

  // Glass galleria barrel skylight + corner lanterns
  const skU = (u1 - u0) * 0.62, skV = (v1 - v0) * 0.56;
  f.barrelU(f.b.g, -skU / 2, skU / 2, -skV / 2, skV / 2, topY, 0.11, boarded ? rgb('#232a33') : rgb('#d9b87a'), 10, lit > 0 && !boarded ? 0.55 : 0, wc(P.copperDark));
  if (style === 'glass' && !boarded) {
    f.cyl(f.b.m, 0, topY + 0.11, 0, 0.015, 0.14, P.steel, 6);
    if (lit > 0) f.box(f.b.e, 0, topY + 0.25, 0, 0.035, 0.025, 0.035, rgb('#38bdf8'), { e: 1 });
  } else {
    domeOnDrum(f, 0, 0, topY, Math.min(0.14, (u1 - u0) * 0.18), 0.05, wall, wc(P.copper), false, boarded ? 0 : lit);
  }
}

function buildOfficeTower(lot: Lot): void {
  const { f, hu, hv, style, level, density, r, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  const area = lot.w * lot.h;
  const core = jitteredCore(lot);
  const totalFl = Math.min(22, Math.round(6 + 16 * core), 5 + level * 3 + density * 2 + (area >= 4 ? 4 : 0));
  const gr = r(61);
  let mk: MatKind =
    style === 'glass'
      ? gr < 0.4 && glassAllowed(lot) ? 'glass' : gr < 0.62 ? 'limestone' : gr < 0.86 ? 'brick' : 'concrete'
      : style === 'pantheon' ? 'limestone' : lotMaterialKind(lot);
  if (mk === 'painted') mk = 'limestone';
  if (mk === 'brownstone') mk = 'brick';

  if (mk === 'glass') {
    // Sleek curtain-wall skyscraper (twin towers on 2x2+)
    const podiumFl = 2;
    const pTop = windowedBlock(f, u0, v0, u1, v1, 0.008, podiumFl, {
      wall: wc(P.concrete[1]),
      trim: wc(P.steel),
      roof: wc(P.flatRoof[0]),
      shop: true,
      lit,
      boarded,
    }, lot.tx * 71 + lot.ty);
    if (area >= 4) {
      const gap = 0.08;
      curtainTower(lot, u0 + 0.06, v0 + 0.08, -gap, v1 - 0.08, pTop, totalFl - podiumFl, { boarded, seed: lot.tx * 37 + lot.ty + 1, setbacks: r(70) < 0.4 });
      curtainTower(lot, gap, v0 + 0.08, u1 - 0.06, v1 - 0.08, pTop, totalFl - podiumFl - 2, { boarded, seed: lot.tx * 37 + lot.ty + 17, needle: totalFl >= 14 });
      // Skybridge
      const sbY = pTop + Math.floor((totalFl - podiumFl) * 0.55) * FLOOR_H;
      f.rbox(f.b.g, -gap - 0.004, -0.12, gap + 0.004, 0.12, sbY, FLOOR_H * 0.9, boarded ? rgb('#232a33') : rgb('#6f93b3'), { e: lit > 0 && !boarded ? 0.6 : 0 });
    } else {
      const ins = 0.06;
      const tFl = totalFl - podiumFl;
      curtainTower(lot, u0 + ins, v0 + ins, u1 - ins, v1 - ins, pTop, tFl, {
        boarded,
        seed: lot.tx * 37 + lot.ty + 3,
        needle: tFl >= 13 && r(72) < 0.5,
        setbacks: tFl >= 8 && r(73) < 0.35,
      });
    }
  } else {
    // Stepped Art Deco / Limestone / Brick skyscraper (matches ref1_coastal_city.jpg)
    const { wall: w0, trim: t0 } = lotWalls(lot, mk, 63);
    const wall = wc(w0);
    const trim = wc(t0);
    const roof = wc(P.flatRoof[0]);
    const t1Fl = Math.max(3, Math.ceil(totalFl * 0.45));
    const t2Fl = Math.max(2, Math.ceil(totalFl * 0.35));
    const t3Fl = Math.max(1, totalFl - t1Fl - t2Fl);

    const y1 = windowedBlock(f, u0, v0, u1, v1, 0.008, t1Fl, {
      wall,
      trim,
      roof,
      shop: true,
      awning: pick(P.awnings, r(5)),
      piers: true,
      office: true,
      lit,
      boarded,
    }, lot.tx * 73 + lot.ty);
    const ins1 = Math.min(0.16, (u1 - u0) * 0.15);
    const y2 = windowedBlock(f, u0 + ins1, v0 + ins1, u1 - ins1, v1 - ins1, y1, t2Fl, {
      wall: shade(wall, 1.03),
      trim,
      roof,
      piers: true,
      office: true,
      lit,
      boarded,
    }, lot.tx * 79 + lot.ty);
    const ins2 = Math.min(0.28, (u1 - u0) * 0.27);
    const y3 = windowedBlock(f, u0 + ins2, v0 + ins2, u1 - ins2, v1 - ins2, y2, t3Fl, {
      wall: shade(wall, 1.06),
      trim,
      roof,
      piers: true,
      office: true,
      lit,
      boarded,
    }, lot.tx * 83 + lot.ty);
    // Art Deco stepped crown (3 tiers, gold finial) on tall towers, flat roof + clutter on shorter ones
    const cw = u1 - u0 - ins2 * 2, cd = v1 - v0 - ins2 * 2;
    if (totalFl > 9 && cw > 0.14 && cd > 0.14 && r(25) < 0.45) {
      decoCrown(f, u0 + ins2, v0 + ins2, u1 - ins2, v1 - ins2, y3, wall, trim, boarded ? 0 : lit, lot.tx * 11 + lot.ty);
    } else if (!boarded) {
      roofClutter(f, u0 + ins2, v0 + ins2, u1 - ins2, v1 - ins2, y3, lot.tx * 13 + lot.ty, { tank: r(13) < 0.34, wall });
      if (totalFl > 12 && lit > 0) beacon(f, (u0 + u1) / 2, (v0 + v1) / 2, y3 + 0.055);
    }
    if (!boarded && style === 'pantheon') roofGarden(f, u0 + ins1, v0 + ins1, u1 - ins1, v1 - ins1, y2, lot.tx);
  }
}

function buildStockExchange(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.marble[1]), 0, 0.015);

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.06;
  const marble = wc(P.marble[0]);
  const obs = wc(rgb('#1e293b'));
  const gold = wc(P.gold);

  // Classical podium + 6-column portico
  const pTop = windowedBlock(f, u0, v0, u1, v1, 0.015, 2, {
    wall: marble,
    trim: gold,
    roof: wc(P.slate),
    bayW: 0.16,
    lit,
    boarded,
    piers: true,
  }, lot.tx * 91 + lot.ty);
  portico(f, -Math.min(0.32, (u1 - u0) * 0.38), Math.min(0.32, (u1 - u0) * 0.38), v1 + 0.055, 0.08, 0.015, FLOOR_H * 1.4, 6, marble, true, gold);
  // Illuminated ticker ribbon band around podium mezzanine
  if (lit > 0 && !boarded) {
    f.rbox(f.b.e, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, 0.015 + FLOOR_H * 1.05, 0.022, rgb('#4ade80'), { e: 1 });
  }
  // Stepped obsidian & gold exchange tower behind
  const ins = Math.min(0.18, (u1 - u0) * 0.2);
  const tTop = windowedBlock(f, u0 + ins, v0 + ins, u1 - ins, v1 - ins, pTop, 6 + lot.level * 2, {
    wall: obs,
    trim: gold,
    roof: obs,
    win: rgb('#fbbf24'),
    lit,
    boarded,
    piers: true,
  }, lot.tx * 97 + lot.ty);
  decoCrown(f, u0 + ins, v0 + ins, u1 - ins, v1 - ins, tTop, obs, gold, boarded ? 0 : lit, lot.tx * 5 + lot.ty);
  // Forecourt golden bull pedestal
  if (!boarded) {
    f.box(s, hu - 0.16, 0.015, hv - 0.08, 0.07, 0.03, 0.05, marble);
    f.box(f.b.m, hu - 0.16, 0.045, hv - 0.08, 0.05, 0.03, 0.028, gold);
  }
}

export const MODULAR_BUILDERS: Record<ModularStructureType, (lot: Lot) => void> = {
  house: buildHouse,
  townhouse: buildTownhouse,
  villa: buildVilla,
  apartment: buildApartment,
  market: buildMarket,
  tavern: buildTavern,
  bank: buildBank,
  emporium: buildEmporium,
  office_tower: buildOfficeTower,
  stock_exchange: buildStockExchange,
};
