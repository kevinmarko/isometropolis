/**
 * Multi-tile & special hero landmarks (7 types):
 * grand_central, cargo_seaport, stadium, opera_house, botanical_dome, airdock, spaceport.
 */
import { HIGHWAY_DECK_H } from '../coords3d.ts';
import {
  ELEV_UNIT,
  FLOOR_H,
  MARGIN,
  P,
  Lot,
  RGB,
  band,
  car,
  clockFace,
  container,
  domeOnDrum,
  flagPole,
  fountain,
  lampPost,
  lawn,
  orientedFrame,
  pad,
  parapet,
  pick,
  rgb,
  shade,
  weatherCol,
  windowedBlock,
} from './kit.ts';
import { LIME_HI, SANDSTONE, TEAL, TEAL_DARK, archFace, gantryCrane, sawtooth } from './heroKit.ts';

export type LandmarkStructureType =
  | 'grand_central'
  | 'cargo_seaport'
  | 'stadium'
  | 'opera_house'
  | 'botanical_dome'
  | 'airdock'
  | 'spaceport';

function buildGrandCentral(lot: Lot): void {
  // Align barrel-vaulted train sheds along incoming rail axis (`u`)
  const alignSwap = (lot.railSides[0] || lot.railSides[2]) && !(lot.railSides[1] || lot.railSides[3]);
  const baseRot = alignSwap ? (lot.f.rot + 1) % 4 : lot.f.rot;
  const { f, hu, hv } = orientedFrame(lot, baseRot);
  const s = f.b.s, m = f.b.m, g = f.b.g, e = f.b.e;
  const { lit, abandoned, damaged, civCol } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Granite terminal plaza
  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, wc(P.limestone[1]), 0, 0.015);

  const u0 = -hu + MARGIN, u1 = hu - MARGIN;
  const shedV0 = -hv + MARGIN, shedV1 = Math.min(0.22, hv * 0.28);
  const headV0 = shedV1, headV1 = hv - MARGIN - 0.06;
  const limestone = wc(LIME_HI);
  const trim = wc(rgb('#e8dfca'));
  const copper = wc(TEAL);
  const copperDark = wc(TEAL_DARK);
  const gold = wc(P.gold);

  // 1. Elevated masonry viaduct substructure & 3 parallel iron-and-glass barrel-vaulted train sheds
  const deckY = Math.max(0.38, HIGHWAY_DECK_H - 0.16); // ~0.42 so barrel crown ~0.68 encloses el_rail (0.58)
  const shedCount = 3;
  const shedSpan = (shedV1 - shedV0) / shedCount;
  // Masonry arcade base under sheds
  f.rbox(s, u0, shedV0, u1, shedV1, 0.015, deckY - 0.015, wc(P.limestone[1]));
  // Dark viaduct portal openings on +u / -u ends
  for (let i = 0; i < shedCount; i++) {
    const sv0 = shedV0 + i * shedSpan + 0.015;
    const sv1 = sv0 + shedSpan - 0.03;
    const svm = (sv0 + sv1) / 2;
    const rise = Math.min(0.24, shedSpan * 0.62);
    // Platform deck + subtle warm amber platform edge strips inside shed
    f.rbox(s, u0 + 0.02, sv0 + 0.02, u1 - 0.02, sv1 - 0.02, deckY, 0.02, wc(P.limestone[3]));
    if (lit > 0 && !boarded) {
      f.rbox(e, u0 + 0.04, svm - 0.025, u1 - 0.04, svm + 0.025, deckY + 0.021, 0.008, rgb('#e5a952'), { e: 0.55 });
      archFace(f, e, u1, svm, 1, 0, 0, shedSpan * 0.4, deckY + 0.02, deckY + rise * 0.95, rgb('#ffcf7a'), 0.7, 0.006);
      archFace(f, e, u0, svm, -1, 0, 0, shedSpan * 0.4, deckY + 0.02, deckY + rise * 0.95, rgb('#ffcf7a'), 0.7, 0.006);
    }
    // Glowing translucent glass barrel vault (fixed barrelU winding!)
    f.barrelU(
      lit > 0 && !boarded ? e : g,
      u0,
      u1,
      sv0,
      sv1,
      deckY + 0.02,
      rise,
      boarded ? rgb('#232a33') : rgb('#d2c590'),
      12,
      lit > 0 && !boarded ? 0.42 : 0,
      wc(P.steelDark)
    );
    // True curved steel arch rib bands along u
    const ribs = 9;
    for (let k = 0; k <= ribs; k++) {
      const ru = u0 + (k / ribs) * (u1 - u0);
      f.barrelU(m, ru - 0.012, ru + 0.012, sv0 - 0.003, sv1 + 0.003, deckY + 0.02, rise + 0.007, P.steelDark, 10);
    }
  }

  // 2. Grand Beaux-Arts limestone headhouse facing +v (avenue) & flanking -u (park plaza)
  const headH = 0.52;
  f.rbox(s, u0, headV0, u1, headV1, 0.015, headH, limestone, { top: copper });
  band(f, u0, headV0, u1, headV1, 0.015, 0.04, 0.01, trim);
  band(f, u0, headV0, u1, headV1, 0.015 + headH * 0.35, 0.02, 0.008, trim);
  band(f, u0, headV0, u1, headV1, 0.015 + headH - 0.034, 0.03, 0.018, trim);
  parapet(f, u0, headV0, u1, headV1, 0.015 + headH, 0.03, 0.02, trim);

  // Giant arched windows on +v front (5 bays) with stone surrounds + glowing entrance arches
  const headW = u1 - u0;
  const nb = 5;
  const glowCol = rgb('#ffd890');
  const glassDay = rgb('#44607a');
  const cvMid = (headV0 + headV1) / 2;
  for (let i = 0; i < nb; i++) {
    const tc = u0 + ((i + 0.5) / nb) * headW;
    const hw = headW / nb * 0.34;
    const on = lit > 0 && !boarded;
    archFace(f, s, tc, headV1, 0, 1, 0, hw + 0.014, 0.1, headH - 0.055, trim, 0, 0.0035);
    archFace(f, on ? e : s, tc, headV1, 0, 1, 0, hw, 0.115, headH - 0.07, on ? glowCol : glassDay, on ? 0.9 : 0, 0.006);
    // mullion + transom
    f.box(s, tc, 0.115, headV1 + 0.007, 0.008, headH - 0.185, 0.006, trim);
    f.box(s, tc, 0.115 + (headH - 0.185) * 0.55, headV1 + 0.007, hw * 2, 0.008, 0.006, trim);
    // ground-floor arcade arch
    archFace(f, on ? e : s, tc, headV1, 0, 1, 0, hw * 0.7, 0.02, 0.1, on ? rgb('#ffcf7a') : rgb('#2a2f36'), on ? 1 : 0, 0.006);
    // pilaster between bays
    if (i < nb - 1) {
      const pu = u0 + ((i + 1) / nb) * headW;
      f.box(s, pu, 0.015, headV1 + 0.012, 0.03, headH - 0.02, 0.024, trim);
    }
  }
  // Flank arched windows on both ends (+u / -u)
  for (const [uu, nu] of [[u1, 1], [u0, -1]] as Array<[number, number]>) {
    const nf = 4;
    const span = headV1 - headV0;
    for (let i = 0; i < nf; i++) {
      const tc = ((i + 0.5) / nf - 0.5) * span * (nu > 0 ? -1 : 1) * -1;
      const hw = span / nf * 0.3;
      const on = lit > 0 && !boarded;
      archFace(f, s, uu, cvMid, nu, 0, tc, hw + 0.01, 0.1, headH - 0.06, trim, 0, 0.0035);
      archFace(f, on ? e : s, uu, cvMid, nu, 0, tc, hw, 0.11, headH - 0.07, on ? glowCol : glassDay, on ? 0.85 : 0, 0.006);
    }
  }

  // Patinated verdigris-copper mansard roof + gilded cresting
  const roofY = 0.015 + headH;
  f.rbox(s, u0 + 0.03, headV0 + 0.03, u1 - 0.03, headV1 - 0.03, roofY, 0.075, copper);
  f.rbox(m, u0 + 0.05, headV0 + 0.05, u1 - 0.05, headV1 - 0.05, roofY + 0.075, 0.008, copperDark);
  // gilded cresting along the front and flanks
  f.rbox(m, u0 + 0.05, headV1 - 0.07, u1 - 0.05, headV1 - 0.058, roofY + 0.083, 0.012, gold);

  // Twin corner verdigris-copper pavilion cupolas/domes
  const cupV = (headV0 + headV1) / 2;
  for (const cu of [u0 + 0.22, u1 - 0.22]) {
    domeOnDrum(f, cu, cupV, roofY + 0.06, 0.115, 0.08, limestone, copper, true, boarded ? 0 : lit);
  }
  // Central sculpted rooftop clock pediment
  f.box(s, 0, roofY, headV1 - 0.06, 0.28, 0.14, 0.1, limestone);
  f.gable(s, 0, roofY + 0.14, headV1 - 0.06, 0.3, 0.12, 0.08, copperDark, false, 0.01);
  clockFace(f, 0, headV1 - 0.01, 0, 1, roofY + 0.08, 0.048, lit > 0 && !boarded);

  // Street-level brass/crimson marquee awnings, globe lamps & yellow taxis
  if (!boarded) {
    f.rbox(s, u0 + 0.06, headV1, u1 - 0.06, headV1 + 0.055, 0.15, 0.018, P.red);
    f.rbox(m, u0 + 0.06, headV1 + 0.05, u1 - 0.06, headV1 + 0.058, 0.152, 0.012, gold);
    for (const lu of [u0 + 0.1, -0.24, 0.24, u1 - 0.1]) {
      lampPost(f, lu, hv - 0.04, 0.015, 0.1, lit > 0);
    }
    car(f, -0.35, hv - 0.035, true, P.yellow, 0.015);
    car(f, 0.32, hv - 0.035, true, P.yellow, 0.015);
    flagPole(f, 0, headV1 - 0.06, roofY + 0.22, 0.12, civCol);
  }
}

function buildCargoSeaport(lot: Lot): void {
  const waterIdx = lot.waterWorld.findIndex(Boolean);
  const rot = waterIdx >= 0 ? waterIdx : lot.f.rot;
  const { f, hu, hv } = orientedFrame(lot, rot);
  const s = f.b.s, m = f.b.m;
  const { r, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Concrete deepwater quay apron + dock pilings below WATER_Y along berth edge (+v)
  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.01, wc(P.concrete[2]), 0, 0.032);
  // Yellow/black safety berth stripe
  f.rbox(s, -hu + 0.03, hv - 0.07, hu - 0.03, hv - 0.025, 0.032, 0.006, P.yellow);
  // Timber dock fenders & pilings along +v water edge
  const pileBot = -ELEV_UNIT - 0.16;
  for (let i = -3; i <= 3; i++) {
    const pu = i * (hu * 0.26);
    f.cyl(s, pu, pileBot, hv + 0.02, 0.024, 0.03 - pileBot, wc(P.timber), 6);
    f.cyl(m, pu, 0.032, hv - 0.05, 0.02, 0.045, P.steelDark, 6);
  }

  // Twin blue/orange ship-to-shore gantry cranes straddling the +v berth edge (ref1_coastal_city.jpg)
  const craneBlue = rgb('#2f5f9c'), craneOrange = rgb('#e0802f');
  for (const cu of [-hu * 0.42, hu * 0.42]) {
    gantryCrane(f, cu, 0.032, hv - 0.2, 1.1, craneBlue, craneOrange, 0.62, boarded ? null : wc(pick(P.containers, r(11 + cu))), lit > 0 && !boarded);
  }

  // Rear-left customs warehouse with sawtooth roof (north-light glazing) + corrugated side shed
  const whH = FLOOR_H * 1.7;
  f.rbox(s, -hu + 0.08, -hv + 0.08, -0.02, -0.14, 0.032, whH, wc(SANDSTONE), { top: wc(P.slate) });
  sawtooth(f, -hu + 0.075, -hv + 0.075, -0.015, -0.135, 0.032 + whH, 4, 0.07, wc(rgb('#9e4f35')), rgb('#9fb7bf'));
  for (let i = 0; i < 4; i++) {
    f.face(s, -hu + 0.08, (-hv + 0.08 + -0.14) / 2, -1, 0, -0.1 + i * 0.05, -0.065 + i * 0.05, 0.05, 0.032 + whH * 0.6, shade(wc(SANDSTONE), 0.78), 0, 0.003);
  }
  // Blue corrugated freight shed on the right of the rear row
  const sh0 = 0.06, sh1 = hu - 0.08;
  f.rbox(s, sh0, -hv + 0.08, sh1, -hv + 0.34, 0.032, whH * 0.9, wc(rgb('#d9d6cc')), { top: wc(rgb('#3d6f9c')) });
  f.prismU(s, sh0 - 0.01, sh1 + 0.01, -hv + 0.07, -hv + 0.35, 0.032 + whH * 0.9, 0.06, wc(rgb('#3d6f9c')));
  for (let k = 1; k < 8; k++) {
    const uu = sh0 + (k / 8) * (sh1 - sh0);
    f.face(s, uu, -hv + 0.08, 0, -1, -0.002, 0.002, 0.045, 0.032 + whH * 0.85, shade(rgb('#d9d6cc'), 0.8), 0, 0.002);
  }
  // Portmaster control tower
  const ptTop = windowedBlock(f, -hu + 0.1, -0.02, -hu + 0.3, 0.16, 0.032, 3, {
    wall: wc(LIME_HI),
    trim: wc(P.steel),
    roof: wc(P.flatRoof[0]),
    lit,
    boarded,
  }, lot.tx * 71 + lot.ty);
  f.box(f.b.g, -hu + 0.2, ptTop, 0.07, 0.24, 0.08, 0.24, rgb('#38bdf8'), { e: lit > 0 && !boarded ? 0.65 : 0 });
  if (lot.t.blockaded) f.box(f.b.e, -hu + 0.2, ptTop + 0.09, 0.07, 0.04, 0.03, 0.04, P.red, { e: 1 });

  // Multi-tier colourful shipping container stacks (4 rows x 2 stacks, up to 4 high)
  for (let row = 0; row < 4; row++) {
    for (let stack = 0; stack < 2; stack++) {
      const cu = 0.2 + stack * 0.3;
      const cv = -hv + 0.43 + row * 0.15;
      if (cv > hv - 0.4) continue;
      const tiers = 1 + Math.floor(r(30 + row * 3 + stack) * 4);
      for (let t = 0; t < tiers; t++) {
        container(f, cu, 0.032 + t * 0.072, cv, true, wc(pick(P.containers, r(50 + row * 7 + stack * 3 + t))));
      }
    }
  }
  // Mobile loader + lamp masts at the quay edge
  if (!boarded) {
    for (const lu of [-hu * 0.8, 0, hu * 0.8]) lampPost(f, lu, hv - 0.06, 0.032, 0.12, lit > 0);
  }
}

function buildStadium(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, wc(P.paving), 0, 0.012);

  const R = Math.min(hu, hv) - 0.08;
  const stone = wc(P.limestone[1]);
  // Sunken emerald soccer pitch + red running track
  f.cyl(s, 0, 0.012, 0, R * 0.68, 0.008, wc(rgb('#b91c1c')), 16);
  f.rbox(s, -R * 0.44, -R * 0.3, R * 0.44, R * 0.3, 0.02, 0.006, wc(rgb('#16a34a')));
  f.rbox(s, -0.006, -R * 0.28, 0.006, R * 0.28, 0.026, 0.004, P.white);

  // 16-sided stepped travertine bowl + cantilevered canopy ring
  const segs = 16;
  const wallU = f.odd ? 0.36 : 0.24, wallV = f.odd ? 0.24 : 0.36;
  const seatU = f.odd ? 0.32 : 0.16, seatV = f.odd ? 0.16 : 0.32;
  const canU = f.odd ? 0.38 : 0.28, canV = f.odd ? 0.28 : 0.38;
  const pilU = f.odd ? 0.08 : 0.04, pilV = f.odd ? 0.04 : 0.08;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const rotY = a - (f.rot * Math.PI) / 2;
    f.box(s, ca * R * 0.84, 0.012, sa * R * 0.84, wallU, 0.24, wallV, stone, { rotY });
    // Tiered seating
    f.box(s, ca * R * 0.72, 0.012, sa * R * 0.72, seatU, 0.14, seatV, wc(P.concrete[2]), { rotY });
    // Canopy roof wedge
    f.box(s, ca * R * 0.82, 0.255, sa * R * 0.82, canU, 0.022, canV, wc(P.white), { rotY });
    if (lit > 0 && !boarded && i % 2 === 0) {
      f.box(f.b.e, ca * R * 0.96, 0.12, sa * R * 0.96, pilU, 0.08, pilV, rgb('#fde68a'), { e: 1, rotY });
    }
  }
  // North-end LED scoreboard + 4 corner floodlight masts
  if (!boarded) {
    f.box(s, 0, 0.27, -R * 0.86, 0.42, 0.14, 0.03, P.steelDark);
    if (lit > 0) f.box(f.b.e, 0, 0.28, -R * 0.84, 0.36, 0.1, 0.032, rgb('#38bdf8'), { e: 1 });
    for (const [fu, fv] of [[-R * 0.75, -R * 0.75], [R * 0.75, -R * 0.75], [-R * 0.75, R * 0.75], [R * 0.75, R * 0.75]]) {
      f.cyl(m, fu, 0.012, fv, 0.018, 0.56, P.steel, 6);
      if (lit > 0) f.box(f.b.e, fu, 0.57, fv, 0.09, 0.055, 0.09, rgb('#fef9c3'), { e: 1 });
    }
  }
}

function buildOperaHouse(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, g = f.b.g, e = f.b.e;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  // Harbor reflecting pool base + stepped travertine podium
  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, wc(P.water), 0, 0.01);
  f.rbox(s, -hu + 0.08, -hv + 0.08, hu - 0.08, hv - 0.12, 0.01, 0.09, wc(P.limestone[2]));
  // Crimson-carpet grand front staircase
  f.rbox(s, -0.24, hv - 0.2, 0.24, hv - 0.04, 0.01, 0.045, wc(P.red));
  f.rbox(s, -0.2, hv - 0.24, 0.2, hv - 0.1, 0.055, 0.049, wc(P.red));

  // Soaring overlapping ivory acoustic shell sails + warm glowing foyer curtains
  const ivory = wc(rgb('#fffdf8'));
  const shells: Array<[number, number, number, number, number, number]> = [
    [-0.22, 0.22, -0.35, 0.05, 0.44, 0.1],
    [-0.36, 0.36, -0.1, 0.34, 0.54, 0.1],
    [-0.28, 0.28, 0.18, 0.54, 0.38, 0.1],
  ];
  for (const [su0, su1, sv0, sv1, rise, baseY] of shells) {
    f.barrelV(s, su0, su1, sv0, sv1, baseY, rise, ivory, 10, 0, ivory);
    if (lit > 0 && !boarded) {
      f.face(e, (su0 + su1) / 2, sv1, 0, 1, (su0 - su1) * 0.34, (su1 - su0) * 0.34, baseY + 0.02, baseY + rise * 0.65, rgb('#fde08d'), 1, 0.008);
    } else {
      f.face(g, (su0 + su1) / 2, sv1, 0, 1, (su0 - su1) * 0.34, (su1 - su0) * 0.34, baseY + 0.02, baseY + rise * 0.65, P.winDay, 0, 0.008);
    }
  }
  if (!boarded) {
    fountain(f, -hu + 0.18, hv - 0.14, 0.1, 0.01, lit > 0);
    lampPost(f, hu - 0.16, hv - 0.08, 0.01, 0.09, lit > 0);
  }
}

function buildBotanicalDome(lot: Lot): void {
  const { f, hu, hv, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, g = f.b.g;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  lawn(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, wc(P.lawn));

  const stone = wc(P.limestone[2]);
  const domeGlass = boarded ? rgb('#232a33') : rgb('#6ee7b7');
  const domeSpecs: Array<[number, number, number, number]> = [
    [0, -0.05, Math.min(0.46, hu * 0.48), 1.05],
    [-hu * 0.46, hv * 0.35, 0.24, 1.0],
    [hu * 0.46, hv * 0.35, 0.24, 1.0],
  ];
  for (const [du, dv, dr, hs] of domeSpecs) {
    f.cyl(s, du, 0.008, dv, dr * 1.04, 0.07, stone, 12);
    f.dome(g, du, 0.078, dv, dr, domeGlass, 12, 5, hs);
    if (lit > 0 && !boarded) {
      f.rbox(f.b.e, du - dr * 0.45, dv - dr * 0.45, du + dr * 0.45, dv + dr * 0.45, 0.079, 0.01, rgb('#34d399'), { e: 1 });
    }
  }
  // Outdoor koi pond & trees
  f.rbox(g, -0.22, hv - 0.28, 0.22, hv - 0.08, 0.01, 0.008, P.water);
  if (!boarded) {
    f.tree(-hu + 0.14, -hv + 0.16, 0.65, r(1));
    f.tree(hu - 0.14, -hv + 0.16, 0.65, r(2));
  }
}

function buildAirdock(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt), 0, 0.01);

  // Glowing landing circle ring
  if (lit > 0 && !boarded) {
    f.rbox(f.b.e, -hu * 0.6, hv * 0.15, hu * 0.6, hv * 0.65, 0.011, 0.006, rgb('#38bdf8'), { e: 1 });
  }
  // Dirigible hangar barrel vault + concourse
  f.rbox(s, -hu + 0.08, -hv + 0.08, hu - 0.08, 0.04, 0.01, 0.06, wc(P.concrete[1]));
  f.barrelU(f.b.m, -hu + 0.08, hu - 0.08, -hv + 0.08, 0.04, 0.07, 0.2, wc(P.steel), 10, 0, wc(P.steelDark));
  // Tall air-traffic control spire + twin mooring pylons
  f.cyl(s, hu - 0.14, 0.01, hv - 0.14, 0.055, 0.42, wc(P.modern[0]), 10, 0.045);
  f.box(f.b.g, hu - 0.14, 0.43, hv - 0.14, 0.14, 0.065, 0.14, rgb('#38bdf8'), { e: lit > 0 && !boarded ? 0.7 : 0 });
  for (const mu of [-hu + 0.14, 0]) {
    f.cyl(m, mu, 0.01, hv - 0.14, 0.018, 0.24, P.steel, 6);
    if (lit > 0 && !boarded) f.box(f.b.e, mu, 0.25, hv - 0.14, 0.026, 0.02, 0.026, rgb('#a78bfa'), { e: 1 });
  }
}

function buildSpaceport(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, wc(P.concrete[1]), 0, 0.014);

  // Vehicle Assembly Hangar (left rear)
  const vabH = 0.46;
  f.rbox(s, -hu + 0.08, -hv + 0.08, -0.04, 0.08, 0.014, vabH, wc(P.white), { top: wc(P.slate) });
  f.rbox(s, -hu + 0.075, -hv + 0.075, -0.035, 0.085, vabH * 0.72, 0.04, civCol);
  f.face(s, (-hu + 0.04) / 2, 0.08, 0, 1, -0.1, 0.1, 0.02, vabH * 0.68, rgb('#0f172a'), 0, 0.005);

  // Twin white LOX spheres + radar dish
  f.ellipsoid(s, -hu + 0.16, 0.1, hv - 0.18, 0.08, 0.075, 0.08, wc(P.white), 10, 6);
  f.ellipsoid(s, -hu + 0.34, 0.1, hv - 0.18, 0.08, 0.075, 0.08, wc(P.white), 10, 6);

  // Concrete flame-trench launch pad + red umbilical gantry + orbital rocket
  const lu = hu * 0.42, lv = 0.02;
  f.box(s, lu, 0.014, lv, 0.42, 0.06, 0.42, wc(P.concrete[3]));
  // Red steel umbilical gantry tower
  f.box(m, lu - 0.13, 0.074, lv - 0.08, 0.065, 0.68, 0.065, P.red);
  f.box(m, lu - 0.06, 0.56, lv - 0.04, 0.14, 0.022, 0.03, P.red);
  // Multi-stage white/black orbital rocket + 2 side boosters
  f.cyl(s, lu, 0.074, lv, 0.045, 0.52, wc(P.white), 12);
  f.cyl(s, lu, 0.594, lv, 0.045, 0.14, wc(P.white), 12, 0.002);
  f.cyl(s, lu - 0.06, 0.074, lv + 0.04, 0.024, 0.34, wc(P.concrete[0]), 8, 0.008);
  f.cyl(s, lu + 0.06, 0.074, lv + 0.04, 0.024, 0.34, wc(P.concrete[0]), 8, 0.008);
  if (lit > 0 && !boarded) {
    f.box(f.b.e, lu - 0.13, 0.76, lv - 0.08, 0.028, 0.024, 0.028, P.red, { e: 1 });
    f.box(f.b.e, lu, 0.078, lv, 0.18, 0.014, 0.18, rgb('#f97316'), { e: 1 });
  }
}

export const LANDMARK_BUILDERS: Record<LandmarkStructureType, (lot: Lot) => void> = {
  grand_central: buildGrandCentral,
  cargo_seaport: buildCargoSeaport,
  stadium: buildStadium,
  opera_house: buildOperaHouse,
  botanical_dome: buildBotanicalDome,
  airdock: buildAirdock,
  spaceport: buildSpaceport,
};
