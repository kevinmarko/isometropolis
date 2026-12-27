/**
 * Civic, landmark and highway-services expansion (docs/features/civic-landmarks-highways.md):
 * courthouse, post office, museum (2x2), lighthouse, cathedral (2x2), Sky Needle observation tower and the
 * motorway service plaza. Civic types register through civic.ts, landmarks through landmarks.ts.
 *
 * Night rules (same as AD6): anything emissive is gated on `lit > 0 && !boarded`, and lights that must read at
 * night use e = 1. Small props are `detail()` (near LOD only).
 */
import {
  FLOOR_H,
  MARGIN,
  P,
  WIN_DAY,
  bench,
  car,
  clockFace,
  detail,
  domeOnDrum,
  flagPole,
  WATER_Y,
  fountain,
  lampPost,
  localSides,
  orientedFrame,
  pad,
  waterWorldSides,
  portico,
  rgb,
  shade,
  weatherCol,
  windowedBlock,
  type Frame,
  type Lot,
  type RGB,
  type V3,
} from './kit.ts';
import { isAbandonedLook } from '../../sim/vacancy.ts';
import { isCanalOrWaterEdge, isWaterTaxiNavigable } from '../../sim/canalsAndFlood.ts';
import type { Tile } from '../../types.ts';
import { tileBaseY } from '../coords3d.ts';
import { BRICK, LIME_HI, LIME_LO, TEAL, TEAL_DARK, archFace, groundPlaza, pitchedRoof } from './heroKit.ts';
import { floodlights } from './landmarks.ts';
import {
  CIV, barrels, chimneyPot, civicVariant, crateStack, emblemSign, gardenBed, guardian, hoseCoil, pinnacle, roofLantern,
  skylight, statue, urn, wallBanner, wallEmblem,
} from './civicKit.ts';

/** Lifted blue slate: the kit's slate reads near-black from the iso camera. */
const SLATE_ROOF = rgb('#62748f');
const SLATE_DEEP = rgb('#52627f');

const WARM = rgb('#ffd98a');
const LANTERN = rgb('#fff3c4');
const POST_RED = rgb('#b3261e');
const NEEDLE_GREY = rgb('#d3d6d8');
const AQUA_GLOW = rgb('#38c6e0');
const EV_CYAN = rgb('#22d3ee');
const BRONZE = rgb('#7b5e3b');

function isOn(lot: Lot): boolean {
  return lot.lit > 0 && !lot.abandoned && !lot.damaged;
}

/** Flat disc fan facing local +v (or -v) at (cu, y, v): rose windows and clock-like roundels. */
function roundel(f: Frame, cu: number, v: number, dir: 1 | -1, y: number, r: number, cols: RGB[], e: number, seg = 12): void {
  const bat = e > 0 ? f.b.e : f.b.s;
  const c: V3 = [cu, y, v];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const p = (a: number): V3 => [cu + Math.cos(a) * r * dir, y + Math.sin(a) * r, v];
    f.tri(bat, c, p(a0), p(a1), cols[i % cols.length], e);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Courthouse: neoclassical palace of justice, grand staircase, statues, ribbed cupola dome   */
/* ------------------------------------------------------------------------------------------ */
export function buildCourthouse(lot: Lot): void {
  const { f, hu, hv, era, lit } = lot;
  const s = f.b.s, m = f.b.m, e = f.b.e;
  const boarded = lot.abandoned || lot.damaged;
  const on = isOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 131 + lot.ty * 7;
  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.limestone[2]),
    curb: wc(P.limestone[1]),
    h: 0.008,
  });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.12;
  const stone = wc(era <= 2 ? CIV.sandstone : LIME_HI);
  const trim = wc(era <= 2 ? CIV.creamBrickTrim : rgb('#efe8d8'));
  const copper = wc(era >= 5 ? TEAL_DARK : TEAL);
  const gold = wc(P.gold);
  const floors = era >= 4 ? 3 : 2;
  const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, floors, {
    wall: stone,
    trim,
    roof: wc(rgb('#b8795c')),
    bayW: 0.13,
    piers: era >= 3,
    lit,
    boarded,
    entrance: false,
    clutter: false,
  }, seed);

  // Crown balustrade blocks along front & side eaves (distinct elevation above cornice)
  for (const bu of [u0 + 0.032, u1 - 0.032]) {
    f.box(s, bu, topY + 0.003, v1 - 0.025, 0.03, 0.024, 0.03, trim);
    f.box(s, bu, topY + 0.003, v0 + 0.025, 0.03, 0.024, 0.03, trim);
  }
  f.rbox(s, u0 + 0.055, v1 - 0.03, u1 - 0.055, v1 - 0.012, topY + 0.003, 0.018, shade(trim, 0.96));

  // Grand 6-column neoclassical portico + recessed bronze portal + stepped ceremonial staircase
  const ph = Math.min(0.18, (u1 - u0) * 0.42);
  portico(f, -ph, ph, v1 + 0.08, 0.08, plazaY, FLOOR_H * 1.8, 6, trim, true, wc(SLATE_ROOF));
  archFace(f, s, 0, v1, 0, 1, 0, 0.042, plazaY, plazaY + 0.11, wc(P.door), 0, 0.007);
  if (on) {
    archFace(f, e, 0, v1, 0, 1, 0, 0.026, plazaY + 0.068, plazaY + 0.102, WARM, 2.68, 0.01);
  }

  // Stepped square attic pedestal + ribbed copper courtroom dome on colonnaded drum + glowing cupola lantern
  const dr = Math.min(0.112, (u1 - u0) * 0.25);
  const dMidV = (v0 + v1) * 0.5;
  f.box(s, 0, topY + 0.002, dMidV, dr * 2.25, 0.04, dr * 2.25, shade(stone, 0.96), { top: trim });
  const domeTop = domeOnDrum(f, 0, dMidV, topY + 0.042, dr, 0.07, stone, copper, true, boarded ? 0 : lit);
  if (on) {
    // Warm glow inside domeOnDrum's real cupola lantern drum (not floating on spire tip)
    f.cyl(e, 0, domeTop - 0.126, dMidV, dr * 0.245, 0.036, WARM, 8, dr * 0.245, undefined, 2.74);
  }

  detail(f, () => {
    // Gilded Scales-of-Justice relief seated cleanly inside the pediment tympanum (proud of entablature)
    const pedY = plazaY + FLOOR_H * 1.8 + 0.082;
    const pedV = v1 + 0.098;
    f.cyl(m, 0, pedY, pedV, 0.014, 0.008, gold, 8);
    f.box(m, 0, pedY + 0.01, pedV, 0.058, 0.006, 0.006, gold);
    for (const su of [-0.025, 0.025]) {
      f.cyl(m, su, pedY - 0.002, pedV, 0.008, 0.005, gold, 6);
    }
    // Three-step grand marble ceremonial staircase with flanking cheek plinths & bronze eagle/lion statues
    const stV = Math.min(hv - 0.042, v1 + 0.095);
    f.box(s, 0, plazaY + 0.002, stV, ph * 1.88, 0.008, 0.05, shade(trim, 0.92));
    f.box(s, 0, plazaY + 0.01, stV - 0.012, ph * 1.66, 0.008, 0.028, shade(trim, 0.97));
    for (const side of [-1, 1]) {
      const cu = side * (ph + 0.018);
      f.box(s, cu, plazaY + 0.002, stV, 0.028, 0.028, 0.046, trim);
      f.cyl(m, cu, plazaY + 0.03, stV, 0.01, 0.026, wc(BRONZE), 6, 0.006);
      // Trimmed boxwood courtyard planters flanking the stairs
      f.box(s, side * (hu - 0.09), plazaY + 0.002, v1 + 0.05, 0.056, 0.016, 0.042, shade(trim, 0.9));
      f.box(s, side * (hu - 0.09), plazaY + 0.018, v1 + 0.05, 0.044, 0.018, 0.03, wc(P.hedge));
    }
    // Steady warm portico soffit cove light (2.68 band — no flicker)
    if (on) {
      f.box(e, 0, plazaY + FLOOR_H * 1.76, v1 + 0.042, ph * 1.45, 0.007, 0.014, WARM, { e: 2.68 });
    }
    // Roof lanterns at the corners and courtroom skylights either side of the dome
    for (const side of [-1, 1]) {
      skylight(f, side * (dr * 1.15 + 0.085), dMidV, topY + 0.006, 0.075, 0.17, trim);
      roofLantern(f, side * (u1 - 0.11), v0 + 0.11, topY + 0.006, 0.03, stone, copper, 0.035);
      roofLantern(f, side * (u1 - 0.11), v1 - 0.11, topY + 0.006, 0.03, stone, copper, 0.035);
    }
    // Figures of Justice on the forecourt, long crimson banners on both wings and beds below them
    for (const side of [-1, 1]) {
      statue(f, side * (ph + 0.135), hv - 0.055, plazaY, 1.2, gold, stone);
      wallBanner(f, side * (ph + 0.12), v1, 0, 1, 0, Math.min(topY - 0.06, plazaY + 0.25), 0.15, wc(rgb('#8a2f2a')), 0.022);
      gardenBed(f, side * (ph + 0.12), v1 + 0.026, plazaY, 0.1, 0.03, wc(rgb('#d9c9e8')), trim);
    }
  });
  flagPole(f, -ph - 0.065, Math.min(hv - 0.04, v1 + 0.1), plazaY, 0.18, lot.civCol);
  flagPole(f, ph + 0.065, Math.min(hv - 0.04, v1 + 0.1), plazaY, 0.18, rgb('#e9e4d6'));
  lampPost(f, -hu + 0.065, hv - 0.055, plazaY, 0.095, on);
  lampPost(f, hu - 0.065, hv - 0.055, plazaY, 0.095, on);
  floodlights(lot, f, hu, hv, plazaY, 2);
}

/* ------------------------------------------------------------------------------------------ */
/* Post office: Beaux-Arts clock sorting hall or modern parcel hub, lockers, loading bay, van */
/* ------------------------------------------------------------------------------------------ */
export function buildPostOffice(lot: Lot): void {
  const { f, hu, hv, era, lit } = lot;
  const s = f.b.s, m = f.b.m, e = f.b.e;
  const boarded = lot.abandoned || lot.damaged;
  const on = isOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty * 13;
  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.paving),
    curb: wc(P.limestone[2]),
    h: 0.008,
  });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN + 0.05, v1 = hv - MARGIN - 0.11;
  const modern = era >= 4;
  const red = wc(POST_RED);
  const trim = wc(CIV.creamBrickTrim);
  const gold = wc(P.gold);
  const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, 2, {
    wall: wc(modern ? CIV.concrete : civicVariant(lot, 2, 21) === 1 ? CIV.creamBrick : BRICK),
    trim,
    roof: wc(modern ? rgb('#b8684e') : P.slateDark),
    bayW: 0.13,
    piers: true,
    lit,
    boarded,
    entrance: false,
    clutter: false,
    parapet: modern,
  }, seed);

  if (!modern) {
    // Classic Beaux-Arts Post Office: pitched slate roof, street-facing clock gable, stone corner quoins & entrance portico
    const ridgeY = pitchedRoof(f, u0, v0, u1, v1, topY, 0.11, wc(SLATE_DEEP), {
      kind: 'gable',
      ridgeU: false,
      overhang: 0.016,
      trim,
    });
    // Ornamental gilded ridge cresting & finial on the clock gable
    f.box(m, 0, ridgeY + 0.002, (v0 + v1) * 0.5, 0.012, 0.014, (v1 - v0) * 0.85, wc(P.steelDark));
    f.cyl(m, 0, ridgeY + 0.012, v1 - 0.01, 0.008, 0.036, gold, 6, 0.002);
    clockFace(f, 0, v1 + 0.008, 0, 1, topY + 0.046, 0.028, on);
    // Projecting stone entrance hood with arched transom & gilded post-horn plaque
    f.rbox(s, -0.095, v1 + 0.002, 0.095, v1 + 0.048, plazaY + 0.105, 0.018, trim);
    for (const su of [-0.08, 0.08]) {
      f.cyl(s, su, plazaY + 0.002, v1 + 0.038, 0.01, 0.103, trim, 6);
    }
    if (on) {
      archFace(f, e, 0, v1 + 0.003, 0, 1, 0, 0.034, plazaY + 0.068, plazaY + 0.1, WARM, 2.72, 0.004);
    }
  } else {
    // Modern Central Parcel Hub: pure crimson sign band (3.35), cantilevered canopy, ribbed skylight & parapet accent
    const signW = (u1 - u0) * 0.72;
    f.box(on ? e : s, 0, topY - 0.046, v1 + 0.01, signW, 0.028, 0.012, red, { e: on ? 3.35 : 0 });
    f.box(m, 0, topY - 0.032, v1 + 0.018, 0.056, 0.014, 0.006, gold);
    // Crisp crimson front parapet coping trim framing the modern roofline
    f.rbox(s, u0 - 0.004, v1 - 0.016, u1 + 0.004, v1 + 0.004, topY + 0.02, 0.012, red);
    // Cantilevered steel-and-glass entrance canopy over the lobby
    f.rbox(s, -0.15, v1 + 0.002, 0.15, v1 + 0.062, plazaY + 0.098, 0.014, red, { top: wc(P.white) });
    if (on) {
      f.rbox(e, -0.13, v1 + 0.008, 0.13, v1 + 0.054, plazaY + 0.093, 0.005, rgb('#f4f7ff'), { e: 2.66 });
    }
    // Rooftop sorting skylight monitor (steady soft warm glow 2.22, zero office-schedule blackout!) + dark steel frame ribs
    const skMidV = (v0 + v1) * 0.5;
    f.rbox(on ? e : f.b.g, -0.16, skMidV - 0.07, 0.16, skMidV + 0.07, topY + 0.004, 0.026, wc(rgb('#9cb8c7')), {
      e: on ? 2.22 : 0,
    });
    detail(f, () => {
      for (const ru of [-0.1, 0, 0.1]) {
        f.rbox(m, ru - 0.005, skMidV - 0.072, ru + 0.005, skMidV + 0.072, topY + 0.004, 0.03, wc(P.steelDark));
      }
    });
    f.box(m, u1 - 0.09, topY + 0.004, v0 + 0.09, 0.065, 0.03, 0.055, wc(P.steel));
  }

  detail(f, () => {
    // Rear covered parcel loading apron with stacked shipping crates & mail roll-cages
    f.rbox(s, u0 + 0.05, -hv + 0.03, u1 - 0.05, v0 - 0.014, plazaY + 0.002, 0.016, shade(trim, 0.88));
    f.rbox(m, u0 + 0.06, -hv + 0.034, u1 - 0.06, v0 - 0.016, plazaY + 0.08, 0.009, wc(P.steelDark));
    for (const lu of [u0 + 0.12, 0, u1 - 0.12]) {
      f.box(s, lu, plazaY + 0.018, -hv + 0.048, 0.036, 0.026, 0.028, wc(rgb('#b88958')));
    }
    // Two iconic red pillar boxes + modern curbside self-service parcel locker bank
    for (const pu of [-0.21, 0.21]) {
      f.cyl(s, pu, plazaY + 0.002, v1 + 0.072, 0.013, 0.044, red, 8);
      f.dome(s, pu, plazaY + 0.046, v1 + 0.072, 0.013, red, 8, 2, 0.6);
      f.box(m, pu, plazaY + 0.036, v1 + 0.085, 0.012, 0.005, 0.004, wc(P.steelDark));
    }
    if (modern) {
      // Self-service smart parcel locker kiosk on left forecourt
      f.box(s, -hu + 0.11, plazaY + 0.002, v1 + 0.05, 0.08, 0.054, 0.026, wc(P.white), { top: red });
      if (on) f.box(e, -hu + 0.11, plazaY + 0.034, v1 + 0.064, 0.016, 0.014, 0.003, EV_CYAN, { e: 3.35 });
    }
    if (modern) {
      for (const du of [-1, 1]) {
        f.box(s, du * (u1 - 0.1), topY + 0.004, v1 - 0.13, 0.075, 0.03, 0.06, wc(P.steel), { top: wc(P.steelDark) });
        skylight(f, du * (u1 - 0.12), v0 + 0.14, topY + 0.006, 0.09, 0.07, wc(P.white));
      }
    } else {
      for (const du of [-1, 1]) chimneyPot(f, du * (u1 - 0.09), v0 + 0.13, topY + 0.02, 0.1, wc(BRICK), trim);
    }
    // Big envelope shield, the post sign by the kerb and stacked parcels waiting at the door
    wallEmblem(f, modern ? -(u1 - u0) * 0.3 : 0, v1, 0, 1, 0, plazaY + (modern ? 0.152 : 0.158), 0.03, 'post', 0.022);
    emblemSign(f, 0.13, hv - 0.06, plazaY, 'post', 0.022);
    crateStack(f, u1 - 0.07, v1 + 0.032, plazaY, wc(rgb('#b88958')));
    for (const du of [0, 0.032]) f.box(s, -0.14 + du, plazaY + 0.002, v1 + 0.038, 0.026, 0.02 + du * 0.2, 0.024, wc(rgb('#a97b4c')));
    // Gilded postal horn/envelope emblem + steady warm porch lantern sconces (2.75 band)
    f.box(m, 0, plazaY + FLOOR_H * 1.18, v1 + 0.014, 0.054, 0.022, 0.008, gold);
    if (on) {
      for (const side of [-1, 1]) {
        f.box(e, side * 0.115, plazaY + 0.064, v1 + 0.014, 0.013, 0.018, 0.013, WARM, { e: 2.75 });
      }
    }
  });
  car(f, hu - 0.14, hv - 0.06, true, red, plazaY);
  if (!modern) bench(f, -hu + 0.12, hv - 0.06, true, plazaY);
  lampPost(f, -hu + 0.06, hv - 0.055, plazaY, 0.09, on);
}

/* ------------------------------------------------------------------------------------------ */
/* Museum (2x2): Beaux-Arts galleries, ribbed skylights, ceremonial stairs, sculpture garden  */
/* ------------------------------------------------------------------------------------------ */
export function buildMuseum(lot: Lot): void {
  const { f, hu, hv, era, lit } = lot;
  const s = f.b.s, m = f.b.m, g = f.b.g, e = f.b.e;
  const boarded = lot.abandoned || lot.damaged;
  const on = isOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 151 + lot.ty * 3;
  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.limestone[2]),
    curb: wc(P.limestone[3]),
    h: 0.01,
  });
  const u0 = -hu + 0.12, u1 = hu - 0.12, v0 = -hv + 0.12, v1 = hv - 0.44;
  const stone = wc(LIME_HI);
  const trim = wc(rgb('#f1ebdd'));
  const copper = wc(TEAL);
  const gold = wc(P.gold);
  const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, 2, {
    wall: stone,
    trim,
    roof: wc(rgb('#b08466')),
    bayW: 0.24,
    piers: true,
    lit,
    boarded,
    entrance: false,
    clutter: false,
  }, seed);

  // Raised central Beaux-Arts rotunda pavilion
  const pu = Math.min(0.34, (u1 - u0) * 0.25);
  const pv0 = v0 + 0.16, pv1 = v1 - 0.08;
  const pTop = windowedBlock(f, -pu, pv0, pu, pv1, topY, 1, {
    wall: shade(stone, 0.97),
    trim,
    roof: wc(rgb('#b08466')),
    bayW: 0.14,
    lit,
    boarded,
    entrance: false,
    clutter: false,
  }, seed + 5);

  // Twin ribbed glass-and-iron gallery skylights crowning the wing roofs (steady soft warm 2.18 glow — no office-schedule bloom!)
  const skyGlass = boarded ? rgb('#283038') : rgb('#9ec2cc');
  for (const side of [-1, 1]) {
    const wu0 = side < 0 ? u0 + 0.08 : pu + 0.07;
    const wu1 = side < 0 ? -pu - 0.07 : u1 - 0.08;
    if (wu1 - wu0 > 0.14) {
      const sv0 = v0 + 0.14, sv1 = v1 - 0.14;
      f.rbox(s, wu0, sv0, wu1, sv1, topY + 0.002, 0.022, trim);
      f.barrelU(on ? e : g, wu0 + 0.015, wu1 - 0.015, sv0 + 0.015, sv1 - 0.015, topY + 0.024, 0.056, skyGlass, 8, on ? 2.18 : 0, skyGlass);
      detail(f, () => {
        for (let k = 0; k < 4; k++) {
          const ru = wu0 + 0.02 + (k / 3) * (wu1 - wu0 - 0.04);
          f.barrelU(m, ru - 0.005, ru + 0.005, sv0 + 0.012, sv1 - 0.012, topY + 0.024, 0.059, wc(TEAL_DARK), 8);
        }
      });
    }
  }

  // Central dome: jeweled crystal dome (Age 5+) or ribbed verdigris copper Beaux-Arts dome + lit cupola lantern
  const dMidV = (pv0 + pv1) * 0.5;
  const glassDome = era >= 5;
  if (glassDome) {
    f.cyl(s, 0, pTop + 0.002, dMidV, 0.185, 0.028, trim, 14);
    if (on) {
      f.cyl(e, 0, pTop + 0.008, dMidV, 0.189, 0.016, WARM, 14, 0.189, undefined, 2.38);
    }
    f.dome(on ? e : s, 0, pTop + 0.03, dMidV, 0.175, boarded ? rgb('#3a424a') : rgb('#b2d6de'), 14, 5, 0.92, on ? 2.16 : 0);
    f.cyl(m, 0, pTop + 0.03 + 0.16, dMidV, 0.014, 0.04, gold, 8, 0.003);
    detail(f, () => {
      // Mid-height iron tension ring + vertical mullion stanchions framing the crystal cupola
      f.cyl(m, 0, pTop + 0.03 + 0.078, dMidV, 0.156, 0.008, wc(TEAL_DARK), 14, 0.156);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        f.box(m, Math.cos(a) * 0.178, pTop + 0.03, dMidV + Math.sin(a) * 0.178, 0.008, 0.078, 0.008, wc(TEAL_DARK));
      }
    });
  } else {
    const dTop = domeOnDrum(f, 0, dMidV, pTop, 0.165, 0.08, stone, copper, true, boarded ? 0 : lit);
    if (on) {
      // Glow inside domeOnDrum's real cupola lantern drum (not floating on the gold finial tip)
      f.cyl(e, 0, dTop - 0.126, dMidV, 0.04, 0.036, WARM, 8, 0.04, undefined, 2.74);
    }
  }

  // Deep 8-column neoclassical portico + grand 4-step ceremonial staircase with marble cheek walls
  const ph = Math.min(0.38, (u1 - u0) * 0.31);
  portico(f, -ph, ph, v1 + 0.16, 0.16, plazaY, FLOOR_H * 2.0, 8, trim, true, wc(TEAL_DARK));
  archFace(f, s, 0, v1, 0, 1, 0, 0.052, plazaY, plazaY + 0.14, wc(P.door), 0, 0.007);
  if (on) {
    archFace(f, e, 0, v1, 0, 1, 0, 0.034, plazaY + 0.075, plazaY + 0.132, WARM, 2.68, 0.01);
  }

  detail(f, () => {
    // 4-step ceremonial staircase + marble cheek walls + bronze tripod braziers
    for (let j = 0; j < 3; j++) {
      const sw = ph * (1.76 + j * 0.12);
      f.box(s, 0, plazaY + 0.002 + (2 - j) * 0.007, v1 + 0.175 + j * 0.024, sw, 0.007, 0.026, shade(trim, j % 2 === 0 ? 0.98 : 0.92));
    }
    for (const side of [-1, 1]) {
      const cu = side * (ph + 0.024);
      f.box(s, cu, plazaY + 0.002, v1 + 0.2, 0.036, 0.034, 0.08, trim);
      f.cyl(m, cu, plazaY + 0.036, v1 + 0.22, 0.014, 0.026, wc(BRONZE), 6, 0.022);
      if (on) f.box(e, cu, plazaY + 0.062, v1 + 0.22, 0.018, 0.014, 0.018, WARM, { e: 2.8 });
    }
    // Exhibition banners hanging on gilded crossbars
    for (const bu of [-ph - 0.1, -ph - 0.22, ph + 0.1, ph + 0.22]) {
      f.box(s, bu, plazaY + 0.06, v1 + 0.008, 0.038, 0.115, 0.004, lot.civCol);
      f.box(m, bu, plazaY + 0.175, v1 + 0.009, 0.048, 0.006, 0.006, gold);
    }
    // Roof corner parapet urns
    for (const xu of [u0 + 0.06, u1 - 0.06]) {
      f.box(s, xu, topY + 0.003, v1 - 0.04, 0.028, 0.024, 0.028, trim);
      f.cyl(s, xu, topY + 0.027, v1 - 0.04, 0.014, 0.026, shade(trim, 1.04), 6, 0.007);
    }
    // Stone lions at the stair cheeks and flower parterres beneath the exhibition banners
    for (const side of [-1, 1]) {
      guardian(f, side * (ph + 0.085), v1 + 0.215, plazaY, trim, 1.3);
      gardenBed(f, side * (ph + 0.16), v1 + 0.038, plazaY, 0.2, 0.045, wc(rgb('#c9566a')), trim);
      urn(f, side * (hu - 0.09), v1 + 0.04, plazaY, trim, 1.4);
    }
    // Flanking forecourt bronze museum sculptures + clipped boxwood parterre hedges
    if (!boarded) {
      for (const side of [-1, 1]) {
        const su = side * (ph + 0.19);
        const sv = hv - 0.21;
        f.box(s, su, plazaY + 0.002, sv, 0.076, 0.044, 0.076, trim);
        f.cyl(m, su, plazaY + 0.046, sv, 0.018, 0.095, wc(P.copper), 8, 0.006);
        f.box(m, su, plazaY + 0.102, sv, 0.054, 0.016, 0.016, gold);
        // Parterre hedge framing the forecourt sides
        f.rbox(s, side * (hu - 0.24) - 0.06, hv - 0.34, side * (hu - 0.24) + 0.06, hv - 0.14, plazaY + 0.002, 0.024, wc(P.hedge));
      }
      if (on) {
        f.box(e, 0, plazaY + FLOOR_H * 1.96, v1 + 0.08, ph * 1.55, 0.008, 0.02, WARM, { e: 2.68 });
      }
    }
  });
  // Subtle illuminated turquoise forecourt fountain basin aligned with KineticInfra3D (0, hv - 0.15, 0.08, 0.013)
  fountain(f, 0, hv - 0.15, 0.085, plazaY + 0.003, on);
  if (on) {
    f.cyl(e, 0, plazaY + 0.03, hv - 0.15, 0.068, 0.003, shade(AQUA_GLOW, 0.8), 12, 0.068, undefined, 3.16);
  }
  for (const lu of [-hu + 0.1, hu - 0.1]) {
    lampPost(f, lu, hv - 0.09, plazaY, 0.105, on);
    f.tree(lu, hv - 0.24, 0.72, 0.9, false, plazaY);
  }
  bench(f, -0.24, hv - 0.12, true, plazaY);
  bench(f, 0.24, hv - 0.12, true, plazaY);
  floodlights(lot, f, hu, hv, plazaY, 4);
}

/* ------------------------------------------------------------------------------------------ */
/* Cathedral (2x2): Gothic nave & transept, arched flying buttresses, triple portals & roses  */
/* ------------------------------------------------------------------------------------------ */
export function buildCathedral(lot: Lot): void {
  const { f, hu, hv, era, lit } = lot;
  const s = f.b.s, m = f.b.m, e = f.b.e;
  const boarded = lot.abandoned || lot.damaged;
  const on = isOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 173 + lot.ty * 11;
  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.limestone[1]),
    curb: wc(P.limestone[3]),
    h: 0.01,
  });
  const stone = wc(era <= 2 ? CIV.sandstone : LIME_LO);
  const trim = wc(era <= 2 ? CIV.sandstoneDark : LIME_HI);
  const slate = wc(SLATE_DEEP);
  const gold = wc(P.gold);
  // Staggered storey heights: nave 0.155, transept 0.145, towers 0.15 keep every ledge on its own plane
  const floorH = 0.15;

  // Nave (long axis along v, west front at +v — side 0 blinded behind westwork frontispiece)
  const nu = 0.22 * hu, nv0 = -0.6 * hv, nv1 = 0.46 * hv;
  const naveTop = windowedBlock(f, -nu, nv0, nu, nv1, plazaY, 2, {
    wall: stone,
    trim,
    roof: slate,
    bayW: 0.12,
    winH: floorH * 0.75, // absolute height: tall lancet windows
    floorH: floorH + 0.005,
    parapet: false,
    blind: [0],
    entrance: false,
    clutter: false,
    lit,
    boarded,
  }, seed);
  const naveRidge = pitchedRoof(f, -nu, nv0, nu, nv1, naveTop, 0.21, slate, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.012,
    trim,
    gableWall: stone,
  });
  // Decorative gilded Gothic ridge cresting along the nave roof spine
  f.box(m, 0, naveRidge + 0.002, (nv0 + nv1) * 0.5, 0.01, 0.014, (nv1 - nv0) * 0.88, wc(P.steelDark));

  // Transept crossing the nave + limestone gable tympana carrying stained-glass transept rose windows
  const tu = 0.42 * hu, tv0 = -0.28 * hv, tv1 = -0.04 * hv;
  const trTop = windowedBlock(f, -tu, tv0, tu, tv1, plazaY, 2, {
    wall: stone,
    trim,
    roof: slate,
    bayW: 0.12,
    winH: floorH * 0.75,
    floorH: floorH - 0.005,
    parapet: false,
    entrance: false,
    clutter: false,
    lit,
    boarded,
  }, seed + 3);
  pitchedRoof(f, -tu, tv0, tu, tv1, trTop, 0.2, slate, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.012,
    trim,
    gableWall: stone,
  });
  const cv = (tv0 + tv1) / 2;

  // Semicircular choir apse with radiating stone buttress ribs & conical slate roof
  const ar = nu * 0.92;
  const apseTop = naveTop - 0.012;
  f.cyl(s, 0, plazaY, nv0, ar, apseTop - plazaY, stone, 12);
  f.cyl(s, 0, apseTop, nv0, ar + 0.014, 0.16, slate, 12, 0.01);
  f.cyl(m, 0, apseTop + 0.158, nv0, 0.006, 0.042, gold, 5, 0.002);

  // Ornate gilded Gothic crossing flèche spire with steady warm lantern louvers (`e = 2.68`) & golden cross
  f.cyl(s, 0, naveRidge - 0.04, cv, 0.036, 0.055, trim, 8);
  f.cyl(on ? e : s, 0, naveRidge + 0.015, cv, 0.028, 0.042, on ? WARM : wc(P.steelDark), 8, 0.028, undefined, on ? 2.68 : 0);
  const flecheH = era >= 3 ? 0.28 : 0.18;
  pinnacle(f, 0, naveRidge + 0.057, cv, 0.034, flecheH, slate);
  const crossY = naveRidge + 0.057 + flecheH;
  f.cyl(m, 0, crossY - 0.005, cv, 0.005, 0.055, gold, 5, 0.002);
  f.box(m, 0, crossY + 0.026, cv, 0.032, 0.006, 0.006, gold);

  // Twin west belfry towers: solid Gothic masonry shafts articulated with recessed candlelit lancets & belfry arches
  const twH = era >= 3 ? 4 : 3;
  const tw = 0.105 * hu, twv0 = nv1 - 0.1, twv1 = nv1 + 0.1;
  const twMidV = (twv0 + twv1) / 2;
  const spireH = era >= 3 ? 0.44 : 0.28;
  const lancetDay = wc(rgb('#384452'));
  const louverDay = wc(P.steelDark);
  for (const sgn of [-1, 1]) {
    const cu = sgn * (nu + tw * 0.35);
    const tTop = windowedBlock(f, cu - tw, twv0, cu + tw, twv1, plazaY, twH, {
      wall: stone,
      trim,
      roof: slate,
      bayW: 0.08,
      floorH,
      parapet: true,
      blind: [0, 1, 2, 3],
      entrance: false,
      clutter: false,
      lit,
      boarded,
    }, seed + 7 + sgn);
    pinnacle(f, cu, tTop, twMidV, tw * 1.05, spireH, slate);
    f.cyl(m, cu, tTop + spireH - 0.006, twMidV, 0.005, 0.042, gold, 5, 0.001);
    // Tall lower Gothic lancet arches + upper belfry arches on front (+v) and outer flank (±u)
    const outU = cu + sgn * tw;
    const lanBat = on ? e : s;
    const lanCol = on ? WARM : lancetDay;
    const belCol = on ? WARM : louverDay;
    archFace(f, lanBat, cu, twv1, 0, 1, 0, tw * 0.24, plazaY + 0.145, tTop - 0.145, lanCol, on ? 2.26 : 0, 0.005);
    archFace(f, lanBat, outU, twMidV, sgn, 0, 0, tw * 0.24, plazaY + 0.145, tTop - 0.145, lanCol, on ? 2.26 : 0, 0.005);
    archFace(f, lanBat, cu, twv1, 0, 1, 0, tw * 0.38, tTop - 0.115, tTop - 0.024, belCol, on ? 2.54 : 0, 0.005);
    archFace(f, lanBat, outU, twMidV, sgn, 0, 0, tw * 0.38, tTop - 0.115, tTop - 0.024, belCol, on ? 2.54 : 0, 0.005);
    detail(f, () => {
      for (const du of [-1, 1]) for (const dv of [-1, 1]) {
        pinnacle(f, cu + du * (tw - 0.01), tTop, twMidV + dv * 0.09, 0.013, 0.08, trim);
      }
    });
  }

  // Projecting central Westwork frontispiece bridging between the twin towers, carrying grand portal & unobstructed west rose
  const wfU = nu - tw * 0.65 - 0.004;
  const wfV0 = nv1 + 0.004;
  const wfV1 = twv1 - 0.02;
  const wfTop = naveTop + 0.065;
  f.rbox(s, -wfU, wfV0, wfU, wfV1, plazaY, wfTop - plazaY, stone, { top: slate });
  f.rbox(s, -wfU - 0.004, wfV0 - 0.002, wfU + 0.004, wfV1 + 0.006, wfTop, 0.014, trim);
  // Central recessed Gothic portal + warm lit tympanum + carved pointed gable lintel
  archFace(f, s, 0, wfV1, 0, 1, 0, Math.min(0.064, wfU * 0.46), plazaY, plazaY + 0.165, wc(P.door), 0, 0.004);
  if (on) {
    archFace(f, e, 0, wfV1, 0, 1, 0, Math.min(0.038, wfU * 0.28), plazaY + 0.088, plazaY + 0.152, WARM, 2.66, 0.008);
  }
  f.box(s, 0, plazaY + 0.165, wfV1 + 0.012, Math.min(0.14, wfU * 1.12), 0.014, 0.018, trim);
  // Enlarged unobstructed west stained-glass rose window (pure chromatic 3.38 — ruby/cobalt/amber/emerald!)
  const roseCols = [rgb('#d64545'), rgb('#456ed6'), rgb('#ebb53d'), rgb('#48a868')];
  const roseR = Math.min(0.082, wfU * 0.56);
  const roseY = naveTop - 0.035;
  f.box(s, 0, roseY - roseR - 0.012, wfV1 + 0.005, roseR * 2.2, 0.012, 0.012, trim);
  roundel(f, 0, wfV1 + 0.009, 1, roseY, roseR, on ? roseCols : roseCols.map((c) => shade(c, 0.5)), on ? 3.38 : 0);

  // Twin stained-glass transept rose windows lifted cleanly into the solid limestone gable tympana (pure chromatic 3.35)
  const trRoseR = Math.min(0.052, (tv1 - tv0) * 0.28);
  for (const sgn of [-1, 1]) {
    const xFace = sgn * (tu + 0.006);
    const nSegs = 8;
    const trRoseY = trTop + 0.062;
    for (let i = 0; i < nSegs; i++) {
      const a0 = (i / nSegs) * Math.PI * 2;
      const a1 = ((i + 1) / nSegs) * Math.PI * 2;
      const col = on ? roseCols[i % roseCols.length] : shade(roseCols[i % roseCols.length], 0.5);
      const p0: V3 = [xFace, trRoseY, cv];
      const p1: V3 = [xFace, trRoseY + Math.sin(a0) * trRoseR, cv + Math.cos(a0) * trRoseR];
      const p2: V3 = [xFace, trRoseY + Math.sin(a1) * trRoseR, cv + Math.cos(a1) * trRoseR];
      if (sgn > 0) f.tri(on ? e : s, p0, p2, p1, col, on ? 3.35 : 0);
      else f.tri(on ? e : s, p0, p1, p2, col, on ? 3.35 : 0);
    }
  }

  // Arched Gothic flying buttresses (stepped outer piers + spanning stone flyer arches + crocket pinnacles), parvis stairs & cloister gardens
  detail(f, () => {
    const buttressH = (naveTop - plazaY) * 0.84;
    const flyerY = plazaY + buttressH - 0.03;
    const buttressVs: number[] = [];
    for (let v = nv0 + 0.09; v < tv0 - 0.05; v += 0.14) buttressVs.push(v);
    for (let v = tv1 + 0.09; v < twv0 - 0.05; v += 0.14) buttressVs.push(v);
    for (const v of buttressVs) {
      for (const sgn of [-1, 1]) {
        const pierU = sgn * (nu + 0.072);
        // Outer stepped buttress pier
        f.box(s, pierU, plazaY, v, 0.036, buttressH, 0.028, trim);
        // Upper & lower spanning flyer bridges linking pier to nave clerestory (true open flying-buttress gap!)
        f.box(s, sgn * (nu + 0.036), flyerY, v, 0.056, 0.022, 0.02, shade(trim, 0.94));
        f.box(s, sgn * (nu + 0.036), flyerY - 0.085, v, 0.056, 0.018, 0.02, shade(trim, 0.9));
        // Carved pinnacle finial crowning each flying buttress pier
        pinnacle(f, pierU, plazaY + buttressH, v, 0.018, 0.068, trim);
      }
    }
    // Radiating apse buttress piers around the choir hemicycle
    for (let k = 1; k <= 5; k++) {
      const a = Math.PI + (k / 6) * Math.PI;
      const au = Math.cos(a) * (ar + 0.018);
      const av = nv0 + Math.sin(a) * (ar + 0.018);
      f.box(s, au, plazaY, av, 0.024, (apseTop - plazaY) * 0.88, 0.024, trim, { rotY: -a });
    }
    // Flanking west-tower aisle portals + grand 3-step ceremonial parvis stairs
    for (const sgn of [-1, 1]) {
      const cu = sgn * (nu + tw * 0.35);
      archFace(f, s, cu, twv1, 0, 1, 0, tw * 0.42, plazaY, plazaY + 0.115, wc(P.door), 0, 0.006);
    }
    const parvisW = (nu + tw) * 1.65;
    for (let j = 0; j < 3; j++) {
      f.box(s, 0, plazaY + 0.002 + (2 - j) * 0.006, twv1 + 0.035 + j * 0.026, parvisW + j * 0.06, 0.006, 0.026, shade(trim, j % 2 === 0 ? 0.98 : 0.92));
    }
    // Carved saints on plinths at the parvis corners, urns by the steps and blooms in the close gardens
    for (const sgn of [-1, 1]) {
      statue(f, sgn * 0.5, hv - 0.1, plazaY, 1.5, wc(P.copper), trim);
      urn(f, sgn * (parvisW / 2 + 0.07), twv1 + 0.05, plazaY, trim, 1.6);
      if (!boarded) {
        for (let k = 0; k < 5; k++) {
          const bv = 0.1 + (k / 4) * (hv - 0.42);
          f.box(s, sgn * (hu - 0.125), plazaY + 0.03, bv, 0.026, 0.018, 0.026, wc(k % 2 ? rgb('#c9566a') : rgb('#d9c9e8')));
          f.box(s, sgn * (hu - 0.305), plazaY + 0.03, bv, 0.026, 0.018, 0.026, wc(k % 2 ? rgb('#e3b23c') : rgb('#c9566a')));
        }
      }
    }
    // Manicured cathedral close cloister garden beds & stone bollards framing the wide stone parvis
    if (!boarded) {
      for (const sgn of [-1, 1]) {
        const gu0 = sgn < 0 ? -hu + 0.09 : hu - 0.34;
        const gu1 = sgn < 0 ? -hu + 0.34 : hu - 0.09;
        f.rbox(s, gu0, 0.04, gu1, hv - 0.24, plazaY + 0.002, 0.016, shade(trim, 0.9));
        f.rbox(s, gu0 + 0.022, 0.062, gu1 - 0.022, hv - 0.262, plazaY + 0.018, 0.012, wc(P.lawn));
        f.rbox(s, gu0 + 0.055, 0.12, gu1 - 0.055, hv - 0.32, plazaY + 0.03, 0.018, wc(P.hedge));
        // Carved stone bollards framing the front entrance parvis
        for (const bu of [0.18, 0.34]) {
          f.cyl(s, sgn * bu, plazaY + 0.002, hv - 0.06, 0.012, 0.036, trim, 6);
        }
      }
    }
  });

  // Cathedral close: specimen trees, benches, steady warm gothic lamp standards & 4 grounded westwork stone-wash uplights
  for (const sgn of [-1, 1]) {
    f.tree(sgn * (hu - 0.16), -hv + 0.2, 0.8, 1, false, plazaY);
    f.tree(sgn * (hu - 0.18), hv - 0.14, 0.62, 2, false, plazaY);
    lampPost(f, sgn * 0.28, hv - 0.08, plazaY, 0.11, on);
    bench(f, sgn * 0.48, hv - 0.1, true, plazaY);
    // Grounded steady architectural uplight fixtures tucked against westwork & twin tower plinths (zero floating sidewalk lights!)
    for (const [fu, fv] of [
      [sgn * (nu + tw * 1.08), twv1 + 0.012],
      [sgn * (wfU - 0.018), wfV1 + 0.012],
    ]) {
      f.box(m, fu, plazaY, fv, 0.024, 0.012, 0.016, wc(P.steelDark));
      if (on) f.box(e, fu, plazaY + 0.012, fv, 0.018, 0.008, 0.012, WARM, { e: 2.66 });
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Lighthouse: tapered tower on the water side, lantern room, keeper's cottage                  */
/* ------------------------------------------------------------------------------------------ */
/* Shared by the model and the rotating beam (render3d/dynamic/lighthouseBeams.ts) so the two never drift apart. */
const LH_BASE_Y = 0.01;
/** How far the tower sits from the lot centre, towards the sea. */
const LH_SEA_OFFSET = 0.15;
function lighthouseTowerH(era: number): number {
  return era >= 3 ? 0.62 : era >= 2 ? 0.54 : 0.44;
}
/** World direction (0=+Z, 1=+X, 2=-Z, 3=-X) of the first water side, or -1 inland. */
function lighthouseSeaDir(waterWorld: boolean[]): number {
  return waterWorld.findIndex(Boolean);
}
const WORLD_DIR_VEC: Array<[number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];

export interface LighthouseBeacon {
  /** World position of the lantern centre. */
  x: number;
  y: number;
  z: number;
  /** World direction the tower faces (towards the sea). */
  seaDir: number;
}

/**
 * Where a lighthouse's lantern is, if its rotating beam should be shining: finished, Age II+ (Age I has an open
 * fire basket), on the shore, and lit by the same rule the model uses (powered, staffed, not badly damaged).
 */
export function lighthouseBeacon(t: Tile, tiles: Tile[][], civEra?: number): LighthouseBeacon | null {
  if (t.structure !== 'lighthouse' || t.buildProgress < 100) return null;
  const era = t.structureEra || civEra || 1;
  if (era < 2) return null;
  const unpowered = t.missingUtility === 'power' || t.missingUtility === 'road' || t.powered === false;
  const abandoned = isAbandonedLook(t);
  const damaged = t.maxHp > 0 && t.hp < t.maxHp * 0.45;
  if (unpowered || abandoned || damaged) return null;
  const seaDir =
    t.buildingRot !== undefined
      ? t.buildingRot
      : lighthouseSeaDir(waterWorldSides(tiles, t.x, t.y, 1, 1));
  if (seaDir < 0) return null;
  const [dx, dz] = WORLD_DIR_VEC[seaDir];
  return {
    x: t.x + 0.5 + dx * LH_SEA_OFFSET,
    y: tileBaseY(t) + LH_BASE_Y + lighthouseTowerH(era) + 0.014 + 0.035,
    z: t.y + 0.5 + dz * LH_SEA_OFFSET,
    seaDir,
  };
}

export function buildLighthouse(lot: Lot): void {
  const { era } = lot;
  // Face the frame towards the sea, so local +v is always the water side (inland: keep the street frame and
  // put the tower at the back, as before)
  const seaDir = lot.userRotated ? lot.f.rot : lighthouseSeaDir(lot.waterWorld);
  const { f, hu, hv } = seaDir >= 0 ? orientedFrame(lot, seaDir) : { f: lot.f, hu: lot.hu, hv: lot.hv };
  const s = f.b.s, m = f.b.m, e = f.b.e, g = f.b.g;
  const boarded = lot.abandoned || lot.damaged;
  const on = isOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const granite = wc(rgb('#7e7870'));
  const graniteDark = wc(rgb('#5d5852'));
  const red = wc(rgb('#c0392b'));
  const gold = wc(P.gold);

  // Coastal granite headland base + perimeter breakwater boulders
  pad(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, wc(rgb('#9b9585')), 0, 0.01);
  const baseY = LH_BASE_Y;
  const off = LH_SEA_OFFSET;
  const [du, dv] = seaDir >= 0 ? [0, 1] : [0, -1];
  const tu = du * off, tv = dv * off;
  const h = lighthouseTowerH(era);
  const r0 = 0.104, r1 = 0.068;
  const rAt = (y: number): number => r0 + (r1 - r0) * ((y - 0.034) / (h - 0.034));
  const white = wc(era <= 1 ? CIV.sandstone : P.white);

  // Stepped granite foundation plinth + tapered lighthouse shaft
  f.cyl(s, tu, baseY, tv, r0 + 0.038, 0.018, graniteDark, 10);
  f.cyl(s, tu, baseY + 0.018, tv, r0 + 0.022, 0.018, granite, 12);
  f.cyl(s, tu, baseY + 0.036, tv, r0, h - 0.036, white, 12, r1);
  if (era >= 2) {
    // Two crisp crimson day-mark bands proud of the tapered skin
    for (const k of [0.32, 0.66]) {
      const yb = h * k, bh = h * 0.13;
      f.cyl(s, tu, baseY + yb, tv, rAt(yb) + 0.004, bh, red, 12, rAt(yb + bh) + 0.004);
    }
  }
  // Arched seaward/landward entrance door + recessed stairwell porthole slits
  archFace(f, s, tu, tv - dv * (r0 + 0.002), 0, -dv, 0, 0.022, baseY + 0.036, baseY + 0.095, wc(P.door), 0, 0.004);
  const gy = baseY + h;
  // Corbelled stone gallery deck + iron railing + brass-ribbed Fresnel lantern room
  f.cyl(s, tu, gy - 0.016, tv, r1 + 0.014, 0.012, granite, 12, r1 + 0.032);
  f.cyl(s, tu, gy - 0.004, tv, r1 + 0.034, 0.018, wc(P.steelDark), 12);
  const ly = gy + 0.014;
  if (era <= 1) {
    f.cyl(m, tu, ly, tv, 0.052, 0.03, wc(P.steelDark), 8, 0.064);
    if (on) f.cyl(e, tu, ly + 0.03, tv, 0.036, 0.044, rgb('#ffb347'), 8, 0.005, undefined, 2.85);
  } else {
    // Unobstructed warm Fresnel lens core (`e = 2.95` — heroic coastal beacon glow, no flicker!) inside brass cage
    if (on) f.cyl(e, tu, ly, tv, 0.054, 0.07, LANTERN, 12, 0.054, undefined, 2.95);
    else f.cyl(g, tu, ly, tv, 0.054, 0.07, WIN_DAY, 12);
    f.cyl(s, tu, ly + 0.07, tv, 0.062, 0.011, wc(P.steelDark), 10);
    f.dome(s, tu, ly + 0.081, tv, 0.056, red, 10, 3, 0.85);
    f.cyl(m, tu, ly + 0.125, tv, 0.005, 0.046, gold, 5, 0.002);
    detail(f, () => {
      // 6 slim brass lantern mullions outside the Fresnel cylinder & wind-vane bar
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        f.box(m, tu + Math.cos(a) * 0.058, ly, tv + Math.sin(a) * 0.058, 0.004, 0.07, 0.004, gold);
      }
      f.box(m, tu, ly + 0.156, tv, 0.036, 0.005, 0.005, gold);
    });
  }
  detail(f, () => {
    // Open perimeter gallery handrail posts & 8 tangent top rail bars (zero solid disc slicing across the Fresnel lens!)
    const railR = r1 + 0.028;
    const chord = 2 * railR * Math.sin(Math.PI / 8) + 0.004;
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2;
      const aMid = ((i + 0.5) / 8) * Math.PI * 2;
      f.box(m, tu + Math.cos(a0) * railR, gy + 0.014, tv + Math.sin(a0) * railR, 0.004, 0.024, 0.004, P.steelDark);
      f.box(m, tu + Math.cos(aMid) * railR * Math.cos(Math.PI / 8), gy + 0.036, tv + Math.sin(aMid) * railR * Math.cos(Math.PI / 8), 0.004, 0.004, chord, P.steelDark, { rotY: -aMid });
    }
    // Spiral stairwell portholes wrapped around 3 sides (warm residential-band 0.72 so ONLY the Fresnel lantern sits >= 0.99)
    const slitSpec: Array<[number, number]> = [[0.24, 0], [0.52, 2.1], [0.78, 4.2]];
    for (const [frac, ang] of slitSpec) {
      const py = baseY + h * frac;
      const pr = rAt(h * frac) + 0.005;
      f.box(on ? e : s, tu + Math.cos(ang) * pr, py, tv + Math.sin(ang) * pr, 0.007, 0.022, 0.014, on ? WARM : wc(P.steelDark), { rotY: -ang, e: on ? 0.72 : 0 });
    }
    // Seaward breakwater granite boulders framing the headland
    for (const [ru, rv, rs] of [
      [-0.32, dv * 0.34, 0.065],
      [0.32, dv * 0.32, 0.058],
      [-0.24, dv * 0.4, 0.044],
      [0.24, dv * 0.39, 0.048],
    ]) {
      f.box(s, ru, baseY, rv, rs, rs * 0.55, rs * 0.85, graniteDark, { rotY: ru * 4 });
    }
    // Keeper's stores, rope coils and a picket rail round the yard
    barrels(f, 0.27, -dv * 0.12, baseY, 3);
    crateStack(f, -0.27, -dv * 0.12, baseY);
    hoseCoil(f, 0.24, dv * 0.1, baseY, 0.026, wc(rgb('#c6ad78')));
    hoseCoil(f, -0.24, dv * 0.14, baseY, 0.022, wc(rgb('#c6ad78')));
    for (const fu of [-0.23, 0.23]) f.box(s, fu, baseY + 0.016, -dv * 0.42, 0.11, 0.006, 0.005, white);
    // Keeper's oil shed & upturned coastal wooden skiff beside the cottage
    f.box(s, -hu + 0.1, baseY, -dv * 0.34, 0.075, 0.055, 0.065, white, { top: red });
    f.box(s, hu - 0.12, baseY + 0.01, dv * 0.02, 0.045, 0.022, 0.12, wc(P.woodLight), { rotY: 0.25 });
    // White picket fence corner posts around the cottage yard
    for (const fu of [-0.28, -0.18, 0.18, 0.28]) {
      f.box(s, fu, baseY, -dv * 0.42, 0.01, 0.026, 0.01, white);
    }
  });
  // Keeper's cottage on the landward side + brick chimney
  const cu = -du * 0.17, cv = -dv * 0.17;
  const along = du !== 0;
  const hw = along ? 0.095 : 0.165, hd = along ? 0.165 : 0.095;
  const cTop = windowedBlock(f, cu - hw, cv - hd, cu + hw, cv + hd, baseY, 1, {
    wall: wc(P.white),
    trim: wc(rgb('#2f4f6f')),
    roof: wc(SLATE_ROOF),
    bayW: 0.1,
    lit: lot.lit,
    boarded,
    parapet: false,
    clutter: false,
  }, lot.tx * 61 + lot.ty);
  pitchedRoof(f, cu - hw, cv - hd, cu + hw, cv + hd, cTop, 0.072, wc(SLATE_ROOF), { kind: 'gable', ridgeU: !along, overhang: 0.012 });
  f.box(s, cu + hw * 0.52, cTop + 0.02, cv, 0.028, 0.075, 0.028, wc(BRICK));
  if (on) {
    detail(f, () => f.cyl(e, tu, gy + 0.015, tv, r1 + 0.012, 0.003, WARM, 10, r1 + 0.012, undefined, 2.7));
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Sky Needle: glazed atrium, reflecting pool, swept flying buttresses, glass lift & Sky Pod  */
/* ------------------------------------------------------------------------------------------ */
export function buildObservationTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const s = f.b.s, m = f.b.m, g = f.b.g, e = f.b.e;
  const boarded = lot.abandoned || lot.damaged;
  const on = isOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const concrete = wc(NEEDLE_GREY);
  const steel = wc(P.steel);
  const darkSteel = wc(P.steelDark);
  const white = wc(P.white);
  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.paving),
    curb: wc(P.limestone[2]),
    h: 0.008,
  });

  // Circular reflecting pool moat framing the arrival atrium (refined subtle 3.14 aqua shimmer at night)
  f.cyl(s, 0, plazaY + 0.002, 0, Math.min(hu, hv) - 0.08, 0.014, wc(P.limestone[1]), 16);
  f.cyl(on ? e : s, 0, plazaY + 0.016, 0, Math.min(hu, hv) - 0.1, 0.004, shade(AQUA_GLOW, 0.72), 16, Math.min(hu, hv) - 0.1, undefined, on ? 3.14 : 0);
  // Entrance bridge across the reflecting ring on +v street side
  f.rbox(s, -0.09, 0.16, 0.09, hv - 0.04, plazaY + 0.004, 0.02, wc(P.limestone[0]));

  // Sculpted glazed octagonal arrival atrium podium (steady warm 2.22 lobby glow at midnight!)
  const podR = Math.min(hu, hv) - 0.18;
  f.cyl(s, 0, plazaY + 0.02, 0, podR, 0.016, concrete, 8);
  f.cyl(on ? e : g, 0, plazaY + 0.036, 0, podR - 0.014, 0.082, boarded ? rgb('#242b34') : rgb('#8eb4c6'), 8, podR - 0.014, undefined, on ? 2.22 : 0);
  f.cyl(s, 0, plazaY + 0.118, 0, podR + 0.015, 0.018, white, 8, podR - 0.02);
  const podTop = plazaY + 0.136;

  // Fluted tapering concrete core shaft + 3 dramatic sweeping Space-Needle flying buttresses + mid-waist tension ring
  const shaftH = 1.04;
  f.cyl(s, 0, podTop, 0, 0.06, shaftH, concrete, 12, 0.038);
  f.cyl(s, 0, podTop + shaftH * 0.28, 0, 0.096, 0.016, white, 12, 0.092);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.35;
    // Lower sweeping buttress leg (wide stance -> mid waist) + upper fin (waist -> saucer soffit)
    f.box(s, Math.cos(a) * 0.112, podTop, Math.sin(a) * 0.112, 0.082, shaftH * 0.28, 0.022, shade(concrete, 0.92), { rotY: -a });
    f.box(s, Math.cos(a) * 0.072, podTop + shaftH * 0.28, Math.sin(a) * 0.072, 0.052, shaftH * 0.36, 0.018, shade(concrete, 0.96), { rotY: -a });
    f.box(m, Math.cos(a) * 0.048, podTop + shaftH * 0.64, Math.sin(a) * 0.048, 0.026, shaftH * 0.34, 0.012, steel, { rotY: -a });
    if (on) {
      // Subtle warm architectural uplight spine tracing each buttress edge at night
      f.box(e, Math.cos(a) * 0.155, podTop + 0.01, Math.sin(a) * 0.155, 0.008, shaftH * 0.26, 0.008, WARM, { rotY: -a, e: 2.24 });
    }
  }
  // External panoramic glass elevator shaft & glowing cab on +v street side
  f.box(m, 0, podTop, 0.056, 0.024, shaftH - 0.04, 0.016, darkSteel);
  f.box(on ? e : g, 0, podTop + shaftH * 0.56, 0.062, 0.022, 0.055, 0.018, on ? WARM : WIN_DAY, { e: on ? 2.75 : 0 });

  // Double-deck Sky Pod: ribbed under-saucer truss, 360° panoramic warm Sky Lounge, upper open-air Skywalk deck
  const dy = podTop + shaftH;
  f.cyl(s, 0, dy - 0.012, 0, 0.085, 0.024, shade(concrete, 0.9), 16, 0.165);
  f.cyl(s, 0, dy + 0.012, 0, 0.185, 0.014, white, 16, 0.188);
  // Panoramic Sky Lounge ring (steady warm 2.70 band — no neon flicker!)
  if (on) f.cyl(e, 0, dy + 0.026, 0, 0.172, 0.048, WARM, 16, 0.172, undefined, 2.7);
  else f.cyl(g, 0, dy + 0.026, 0, 0.172, 0.048, WIN_DAY, 16);
  // Mid deck + upper open-air Skywalk observation deck + civ accent ring
  f.cyl(s, 0, dy + 0.074, 0, 0.195, 0.018, white, 16, 0.155);
  f.cyl(s, 0, dy + 0.092, 0, 0.152, 0.012, lot.civCol, 16, 0.152);
  // Upper crown dome & telecom radome collar
  f.dome(s, 0, dy + 0.104, 0, 0.108, white, 14, 3, 0.55);

  detail(f, () => {
    // 8 panoramic lounge mullions + Skywalk safety railing posts + brass telescopes
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      f.box(m, Math.cos(a) * 0.175, dy + 0.026, Math.sin(a) * 0.175, 0.006, 0.048, 0.006, darkSteel);
      f.box(m, Math.cos(a) * 0.146, dy + 0.104, Math.sin(a) * 0.146, 0.005, 0.022, 0.005, steel);
    }
    // Tiered telecom broadcast mast with radome collar
    f.cyl(m, 0, dy + 0.162, 0, 0.016, 0.055, steel, 8, 0.011);
    f.cyl(s, 0, dy + 0.217, 0, 0.022, 0.024, white, 8, 0.022);
    f.cyl(m, 0, dy + 0.241, 0, 0.008, 0.22, steel, 6, 0.003);
    // Entrance cantilever marquee over the bridge
    f.rbox(s, -0.095, podR - 0.01, 0.095, podR + 0.085, plazaY + 0.095, 0.012, lot.civCol, { top: white });
  });
  // Steady ruby aviation beacon at spire tip (3.85 pure red) + refined saucer accent ring (3.22)
  if (on) {
    f.box(e, 0, dy + 0.462, 0, 0.022, 0.022, 0.022, rgb('#ff3c2e'), { e: 3.85 });
    f.cyl(e, 0, dy + 0.014, 0, 0.188, 0.006, lot.civCol, 16, 0.188, undefined, 3.22);
  }
  for (const sgn of [-1, 1]) {
    lampPost(f, sgn * (hu - 0.075), hv - 0.065, plazaY, 0.095, on);
    bench(f, sgn * 0.22, hv - 0.075, true, plazaY);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Motorway service plaza: petrol canopy, EV supercharger oasis, café patio, totem, semi      */
/* ------------------------------------------------------------------------------------------ */
export function buildServicePlaza(lot: Lot): void {
  const { f, hu, hv, lit } = lot;
  const s = f.b.s, m = f.b.m, e = f.b.e;
  const boarded = lot.abandoned || lot.damaged;
  const on = isOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt), 0, 0.008);
  const y = 0.008;

  // Travel Café & Mart at the back + outdoor patio terrace
  const shopTop = windowedBlock(f, -hu + 0.06, -hv + 0.05, hu - 0.18, -hv + 0.3, y, 1, {
    wall: wc(rgb('#eae8e3')),
    trim: lot.civCol,
    roof: wc(rgb('#9aa0a6')),
    shop: true,
    awning: lot.civCol,
    bayW: 0.1,
    lit,
    boarded,
    clutter: false,
  }, lot.tx * 29 + lot.ty);
  // Illuminated rooftop café sign box + HVAC
  f.box(on ? e : s, -0.06, shopTop + 0.004, -hv + 0.285, 0.22, 0.028, 0.014, lot.civCol, { e: on ? 2.68 : 0 });
  f.box(m, -hu + 0.14, shopTop + 0.004, -hv + 0.14, 0.06, 0.026, 0.05, wc(P.steel));

  // Swept petrol pump canopy with illuminated fascia stripe & bright under-canopy downlights
  const cu0 = -0.32, cu1 = 0.16, cv0 = -0.07, cv1 = 0.24, cy = y + 0.115;
  for (const pu of [cu0 + 0.035, cu1 - 0.035]) {
    for (const pv of [cv0 + 0.035, cv1 - 0.035]) {
      f.box(m, pu, y, pv, 0.016, cy - y, 0.016, wc(P.white));
      f.box(s, pu, y, pv, 0.028, 0.024, 0.028, wc(P.yellow));
    }
  }
  f.rbox(s, cu0, cv0, cu1, cv1, cy, 0.024, lot.civCol, { top: wc(P.white) });
  if (on) {
    // Balanced warm-white downlight panel under canopy (2.58) + accent trim band
    f.rbox(e, cu0 + 0.015, cv0 + 0.015, cu1 - 0.015, cv1 - 0.015, cy - 0.005, 0.005, rgb('#f4f8ff'), { e: 2.58 });
    f.rbox(e, cu0 - 0.004, cv1, cu1 + 0.004, cv1 + 0.005, cy + 0.006, 0.008, WARM, { e: 2.68 });
  }

  // Dedicated EV Supercharger Island with solar shade canopy & cyan night fascia on the +u wing
  const evU0 = 0.23, evU1 = hu - 0.06, evV0 = -0.06, evV1 = 0.22;
  f.rbox(s, evU0, evV0, evU1, evV1, y, 0.007, wc(P.limestone[2]));
  f.box(m, (evU0 + evU1) * 0.5, y + 0.007, evV0 + 0.03, 0.014, 0.095, 0.014, wc(P.steelDark));
  f.box(m, (evU0 + evU1) * 0.5, y + 0.007, evV1 - 0.03, 0.014, 0.095, 0.014, wc(P.steelDark));
  f.rbox(s, evU0 - 0.01, evV0 - 0.01, evU1 + 0.01, evV1 + 0.01, y + 0.102, 0.012, wc(rgb('#26456b')), { top: wc(rgb('#2f5585')) });
  if (on) {
    f.rbox(e, evU0 - 0.008, evV1 + 0.008, evU1 + 0.008, evV1 + 0.014, y + 0.096, 0.008, EV_CYAN, { e: 3.22 });
  }

  detail(f, () => {
    // Detailed petrol pump islands with fuel dispensers & hose booms
    for (const pu of [-0.18, 0.02]) {
      f.rbox(s, pu - 0.032, cv0 + 0.055, pu + 0.032, cv1 - 0.055, y, 0.009, wc(P.limestone[2]));
      for (const pv of [cv0 + 0.095, cv1 - 0.095]) {
        f.box(m, pu, y + 0.009, pv, 0.024, 0.048, 0.016, wc(rgb('#e5e8ec')), { top: lot.civCol });
        if (on) f.box(e, pu, y + 0.036, pv + 0.009, 0.014, 0.01, 0.003, rgb('#fef08a'), { e: 2.7 });
      }
    }
    // 3 sleek EV Fast-Charger pedestals with glowing cyan status LEDs (`e = 3.45`)
    for (let k = 0; k < 3; k++) {
      const pv = evV0 + 0.045 + k * 0.09;
      const pu = (evU0 + evU1) * 0.5;
      f.box(s, pu, y + 0.007, pv, 0.024, 0.05, 0.018, wc(P.white), { top: wc(P.steelDark) });
      if (on) f.box(e, pu, y + 0.044, pv + 0.01, 0.016, 0.009, 0.003, EV_CYAN, { e: 3.45 });
    }
    // Outdoor café patio with picnic table & striped parasol in the back-right corner
    const ptu = hu - 0.11, ptv = -hv + 0.17;
    f.rbox(s, ptu - 0.055, ptv - 0.09, ptu + 0.055, ptv + 0.09, y, 0.006, wc(P.limestone[1]));
    f.box(s, ptu, y + 0.006, ptv, 0.048, 0.018, 0.038, wc(P.woodLight));
    f.cyl(m, ptu, y + 0.024, ptv, 0.004, 0.056, wc(P.steelDark), 5);
    f.cyl(s, ptu, y + 0.074, ptv, 0.048, 0.016, lot.civCol, 8, 0.004);
    // Landscaped corner buffer hedge + painted stall stripes
    f.rbox(s, -hu + 0.03, hv - 0.055, -hu + 0.18, hv - 0.025, y, 0.024, wc(P.hedge));
  });

  // Tall illuminated highway brand & multi-row fuel price totem pylon (`e = 2.66`)
  f.box(m, hu - 0.075, y, hv - 0.06, 0.016, 0.18, 0.016, P.steelDark);
  if (on) f.box(e, hu - 0.075, y + 0.18, hv - 0.06, 0.072, 0.088, 0.016, rgb('#ffe9a8'), { e: 2.66 });
  else f.box(s, hu - 0.075, y + 0.18, hv - 0.06, 0.072, 0.088, 0.016, lot.civCol);
  f.box(s, hu - 0.075, y + 0.268, hv - 0.06, 0.076, 0.022, 0.018, lot.civCol);

  // Customers: 2 cars at pumps, 1 EV at chargers, and a grounded sleeper semi-truck in the freight bay
  car(f, -0.18, 0.08, false, rgb('#3d6fb6'), y);
  car(f, 0.02, 0.02, false, rgb('#d9d4c7'), y);
  car(f, evU0 - 0.05, 0.08, false, rgb('#22a085'), y);
  detail(f, () => {
    // Horizontal fuel-price row dividers across the totem board
    for (const ry of [y + 0.208, y + 0.238]) {
      f.box(m, hu - 0.075, ry, hv - 0.06, 0.074, 0.005, 0.019, P.steelDark);
    }
    // Grounded chassis/wheel undercarriage beneath the semi-truck trailer and sleeper cab
    f.box(s, -hu + 0.21, y, hv - 0.11, 0.30, 0.014, 0.058, rgb('#23262b'));
    f.box(m, -hu + 0.17, y + 0.014, hv - 0.11, 0.24, 0.066, 0.068, rgb('#ecece6'));
    f.box(m, -hu + 0.33, y + 0.014, hv - 0.11, 0.072, 0.056, 0.066, rgb('#b8352b'));
    f.box(s, -hu + 0.355, y + 0.04, hv - 0.11, 0.028, 0.022, 0.068, wc(rgb('#263240')));
  });
}

/** Return N/E/S/W adjacency booleans across a multi-tile footprint using a custom neighbor predicate. */
function matchingWorldSides(
  tiles: Tile[][],
  tx: number,
  ty: number,
  w: number,
  h: number,
  pred: (t: Tile | undefined) => boolean
): [boolean, boolean, boolean, boolean] {
  const H = tiles.length;
  const W = tiles[0]?.length ?? 0;
  let n = false;
  let e = false;
  let s = false;
  let west = false;
  for (let dx = 0; dx < w; dx++) {
    if (ty - 1 >= 0 && pred(tiles[ty - 1]?.[tx + dx])) n = true;
    if (ty + h < H && pred(tiles[ty + h]?.[tx + dx])) s = true;
  }
  for (let dy = 0; dy < h; dy++) {
    if (tx + w < W && pred(tiles[ty + dy]?.[tx + w])) e = true;
    if (tx - 1 >= 0 && pred(tiles[ty + dy]?.[tx - 1])) west = true;
  }
  return [n, e, s, west];
}

/**
 * Water Taxi Landing (`water_taxi_stop`): canalside stone promenade, timber floating pier projecting toward the
 * adjacent canal/river, striped shelter awning, destination board, and warm dockside globe lantern.
 */
export function buildWaterTaxiStop(lot: Lot): void {
  const { f, hu, hv, lit } = lot;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const m = f.b.m;
  const e = f.b.e;
  const active = lit > 0 && !lot.abandoned && !lot.damaged && !lot.scorched;
  const waterSides = matchingWorldSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h, isWaterTaxiNavigable);
  const wLocal = localSides(waterSides, f.rot);
  const waterDir = wLocal.findIndex(Boolean);
  const orientRot = waterDir >= 0 ? (f.rot + waterDir) % 4 : f.rot;
  const of = waterDir >= 0 ? orientedFrame(lot, orientRot).f : f;

  // Paved canalside plaza apron
  const y = 0.008;
  pad(of, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8beab')), 0, y);
  // Timber landing jetty extending slightly toward the water edge (+v)
  of.rbox(s, -0.34, 0.08, 0.34, hv, y, 0.026, wc(P.timber), { top: wc(P.woodLight) });
  detail(of, () => {
    for (const pu of [-0.28, 0.28]) {
      of.cyl(s, pu, y - 0.06, hv - 0.03, 0.022, 0.11, wc(P.timber), 6);
    }
    // Striped Venetian mooring posts
    const pCol = (lot.tx + lot.ty) % 2 === 0 ? rgb('#b91c1c') : rgb('#1d4ed8');
    of.cyl(s, -0.38, y - 0.06, hv - 0.02, 0.018, 0.16, pCol, 6);
    of.cyl(s, 0.38, y - 0.06, hv - 0.02, 0.018, 0.16, pCol, 6);
  });

  // Passenger shelter canopy & ticket kiosk
  of.rbox(s, -0.26, -0.22, 0.26, 0.02, y, 0.016, wc(rgb('#b8b09e')));
  for (const pu of [-0.2, 0.2]) {
    of.box(m, pu, y + 0.016, -0.1, 0.018, 0.13, 0.018, wc(P.steelDark));
  }
  const awningCol = lot.era <= 2 ? rgb('#b8382f') : rgb('#0e7490');
  of.box(s, 0, y + 0.146, -0.09, 0.48, 0.02, 0.26, wc(awningCol), { top: wc(rgb('#f1f5f9')) });
  of.box(s, -0.28, y + 0.016, -0.26, 0.1, 0.075, 0.08, wc(rgb('#e6dfd0')), { top: wc(awningCol) });

  detail(of, () => {
    // Stop sign with a boat, waiting benches, a rope coil, mooring posts and a flower border
    of.box(m, 0.34, y, -0.14, 0.008, 0.11, 0.008, wc(P.steelDark));
    of.box(s, 0.34, y + 0.11, -0.14, 0.085, 0.052, 0.01, wc(rgb('#1f4f7a')));
    of.quad(s, [0.312, y + 0.135, -0.134], [0.325, y + 0.12, -0.134], [0.357, y + 0.12, -0.134], [0.372, y + 0.135, -0.134], wc(rgb('#f1f5f9')));
    of.tri(s, [0.338, y + 0.137, -0.134], [0.362, y + 0.137, -0.134], [0.338, y + 0.156, -0.134], wc(rgb('#f1f5f9')));
    bench(of, -0.08, -0.14, true, y + 0.016);
    bench(of, 0.12, -0.14, true, y + 0.016);
    hoseCoil(of, -0.24, 0.14, y + 0.026, 0.026, wc(rgb('#c6ad78')));
    for (const pu of [-0.33, 0.33]) of.box(s, pu, y + 0.026, 0.3, 0.012, 0.05, 0.012, wc(P.timber));
    gardenBed(of, -0.12, -0.36, y, 0.26, 0.05, wc(rgb('#e3b23c')), wc(P.limestone[2]), 4);
  });

  // Warm dockside globe lantern
  of.cyl(m, 0.31, y, 0.24, 0.012, 0.17, P.steelDark, 6);
  if (active) {
    of.box(e, 0.31, y + 0.17, 0.24, 0.036, 0.036, 0.036, WARM, { e: 2.55 });
  } else {
    of.box(s, 0.31, y + 0.17, 0.24, 0.036, 0.036, 0.036, rgb('#334155'));
  }
}

/**
 * Coastal Seawall (`seawall`): reinforced concrete/granite floodwall with wave-breaker riprap on water sides
 * and a walkable stone promenade crest.
 */
export function buildSeawall(lot: Lot): void {
  const { f, hu, hv, lit } = lot;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const m = f.b.m;
  const e = f.b.e;
  const active = lit > 0 && !lot.abandoned && !lot.damaged && !lot.scorched;
  const waterSides = matchingWorldSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h, isCanalOrWaterEdge);
  const wLocal = localSides(waterSides, f.rot);
  const waterDir = wLocal.findIndex(Boolean);
  const primaryDir = waterDir >= 0 ? waterDir : 0;
  const of = orientedFrame(lot, (f.rot + primaryDir) % 4).f;

  // Frame `f` already anchors at lot.y0; keep seawall skirt and promenade deck in local Y.
  const base = -0.08;
  const wallH = 0.22;
  // Concrete levee footing & angled granite revetment wall along primary seaward edge
  of.rbox(s, -hu, -hv, hu, hv, base, 0.1, wc(rgb('#8c9298')));
  of.rbox(s, -hu, 0.02, hu, hv * 0.72, base + 0.1, wallH - 0.1, wc(rgb('#b8b5ab')), { top: wc(rgb('#dbd6c9')) });
  // Walkable inner crest coping + safety rail
  of.rbox(s, -hu + 0.14, -hv * 0.65, hu - 0.14, 0.02, base + 0.1, 0.06, wc(rgb('#cfc8b6')));

  // Continuous granite revetment wings on any secondary water sides (strictly disjoint from primary wall)
  const hasSecPlusU = wLocal[(primaryDir + 1) % 4];
  const hasSecBack = wLocal[(primaryDir + 2) % 4];
  const hasSecMinusU = wLocal[(primaryDir + 3) % 4];
  if (hasSecPlusU) {
    of.rbox(s, hu - 0.138, -hv, hu, 0.018, base + 0.1, wallH - 0.1, wc(rgb('#b8b5ab')), { top: wc(rgb('#dbd6c9')) });
  }
  if (hasSecMinusU) {
    of.rbox(s, -hu, -hv, -hu + 0.138, 0.018, base + 0.1, wallH - 0.1, wc(rgb('#b8b5ab')), { top: wc(rgb('#dbd6c9')) });
  }
  if (hasSecBack) {
    of.rbox(s, -hu + 0.142, -hv, hu - 0.142, -hv + 0.17, base + 0.1, wallH - 0.1, wc(rgb('#b8b5ab')), { top: wc(rgb('#dbd6c9')) });
  }

  detail(of, () => {
    of.box(m, 0, base + wallH + 0.025, 0.34, hu * 1.9, 0.01, 0.01, P.steelDark);
    for (const pu of [-0.36, 0, 0.36]) {
      of.box(m, pu, base + wallH, 0.34, 0.014, 0.028, 0.014, P.steelDark);
    }
    // Wave-breaker armored riprap stones on primary and any secondary seaward toes
    for (let k = -2; k <= 2; k++) {
      const rx = k * 0.18;
      const rh = 0.055 + ((Math.abs(k) * 17 + lot.tx + lot.ty) % 3) * 0.014;
      of.box(s, rx, base + 0.01, hv - 0.07, 0.12, rh, 0.1, wc(rgb('#78756e')));
    }
    if (hasSecPlusU) {
      of.box(s, hu - 0.055, base + 0.01, -0.24, 0.09, 0.06, 0.12, wc(rgb('#78756e')));
    }
    if (hasSecMinusU) {
      of.box(s, -hu + 0.055, base + 0.01, -0.24, 0.09, 0.06, 0.12, wc(rgb('#78756e')));
    }
    // Powered waterfront promenade bollards
    for (const lu of [-0.32, 0.32]) {
      of.cyl(m, lu, base + 0.16, -0.06, 0.012, 0.075, P.steelDark, 6);
      if (active) {
        of.box(e, lu, base + 0.236, -0.06, 0.024, 0.022, 0.024, WARM, { e: 2.65 });
      } else {
        of.box(s, lu, base + 0.236, -0.06, 0.024, 0.022, 0.024, rgb('#334155'));
      }
    }
  });
}

/**
 * Delta Flood Dam (`flood_dam`): heavy reinforced spillway piers, hydro turbine intake, control house, and
 * status beacon (radial storm gates animate in kineticInfra.ts).
 */
export function buildFloodDam(lot: Lot): void {
  const { f, hu, hv, y0, lit } = lot;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  const m = f.b.m;
  const e = f.b.e;
  const active = lit > 0 && !lot.abandoned && !lot.damaged && !lot.scorched;
  const base = Math.min(0, WATER_Y - 0.06 - y0);
  const topH = 0.28;

  // Submerged spillway sill
  f.rbox(s, -hu, -hv * 0.35, hu, hv * 0.35, base - 0.04, 0.09, wc(rgb('#6b7280')));
  // Flanking massive concrete abutment piers
  for (const su of [-hu + 0.11, hu - 0.11]) {
    f.box(s, su, base, 0, 0.2, topH, 0.56, wc(rgb('#b5b8bc')), { top: wc(rgb('#d6dae0')) });
  }
  // Overhead maintenance bridge gantry spanning between the two piers
  f.box(s, 0, base + topH - 0.055, 0, hu * 1.9, 0.055, 0.22, wc(rgb('#cbd5e1')));
  f.box(m, 0, base + topH, -0.09, hu * 1.9, 0.025, 0.016, P.steelDark);
  f.box(m, 0, base + topH, 0.09, hu * 1.9, 0.025, 0.016, P.steelDark);
  // Gatehouse cabin on left pier + warning beacon
  f.box(s, -hu + 0.11, base + topH, -0.05, 0.14, 0.085, 0.18, wc(rgb('#e2e8f0')), { top: wc(rgb('#475569')) });
  if (active) {
    f.box(e, -hu + 0.11, base + topH + 0.09, -0.05, 0.028, 0.024, 0.028, AQUA_GLOW, { e: 2.6 });
  }
  detail(f, () => {
    // Stepped downstream concrete buttresses & aerated spillway whitewater apron
    for (const su of [-hu + 0.11, hu - 0.11]) {
      f.box(s, su, base + 0.02, 0.32, 0.14, 0.14, 0.08, wc(rgb('#9aa0a8')), { top: wc(rgb('#cbd5e1')) });
      f.box(s, su, base + 0.02, -0.32, 0.14, 0.14, 0.08, wc(rgb('#9aa0a8')), { top: wc(rgb('#cbd5e1')) });
    }
    f.rbox(s, -hu + 0.22, 0.17, hu - 0.22, 0.29, base + 0.05, 0.014, wc(rgb('#e0f2fe')));
    // Gantry work lights along maintenance bridge
    for (const lu of [-0.14, 0.18]) {
      f.cyl(m, lu, base + topH, 0.09, 0.008, 0.055, P.steelDark, 5);
      if (active) {
        f.box(e, lu, base + topH + 0.055, 0.09, 0.018, 0.018, 0.018, WARM, { e: 2.65 });
      }
    }
  });
}
