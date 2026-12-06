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
  fountain,
  lampPost,
  orientedFrame,
  pad,
  waterWorldSides,
  portico,
  rgb,
  roofClutter,
  shade,
  weatherCol,
  windowedBlock,
  type Frame,
  type Lot,
  type RGB,
  type V3,
} from './kit.ts';
import type { Tile } from '../../types.ts';
import { tileBaseY } from '../coords3d.ts';
import { BRICK, LIME_HI, LIME_LO, TEAL, TEAL_DARK, archFace, groundPlaza, pitchedRoof } from './heroKit.ts';
import { floodlights } from './landmarks.ts';
import { CIV, civicVariant, pinnacle } from './civicKit.ts';

const WARM = rgb('#ffd98a');
const LANTERN = rgb('#fff3c4');
const POST_RED = rgb('#b3261e');
const NEEDLE_GREY = rgb('#d3d6d8');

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
/* Courthouse: limestone hall, six-column portico, small copper dome, twin flags                */
/* ------------------------------------------------------------------------------------------ */
export function buildCourthouse(lot: Lot): void {
  const { f, hu, hv, era, lit } = lot;
  const boarded = lot.abandoned || lot.damaged;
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
  const floors = era >= 4 ? 3 : 2;
  const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, floors, {
    wall: stone,
    trim,
    roof: wc(P.slateDark),
    bayW: 0.13,
    piers: era >= 3,
    lit,
    boarded,
    entrance: false,
    clutter: false,
  }, seed);
  const ph = Math.min(0.17, (u1 - u0) * 0.4);
  // Fixed column height: a taller portico on 3-floor halls would land its entablature on a facade ledge
  portico(f, -ph, ph, v1 + 0.08, 0.08, plazaY, FLOOR_H * 1.8, 6, trim, true, wc(P.slate));
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.035, plazaY, plazaY + 0.1, wc(P.door), 0, 0.007);
  // Copper dome over the courtroom + classical balustrade posts, pediment medallion & grand ceremonial steps
  const dr = Math.min(0.085, (u1 - u0) * 0.2);
  domeOnDrum(f, 0, (v0 + v1) / 2, topY, dr, 0.05, stone, wc(era >= 5 ? TEAL_DARK : TEAL), false, boarded ? 0 : lit);
  detail(f, () => {
    // Gilded Scales-of-Justice medallion on portico pediment & ceremonial stone steps
    f.cyl(f.b.m, 0, plazaY + FLOOR_H * 1.8 + 0.042, v1 + 0.084, 0.016, 0.006, P.gold, 8);
    f.box(f.b.s, 0, plazaY + 0.002, Math.min(hv - 0.035, v1 + 0.104), ph * 1.85, 0.012, 0.032, shade(trim, 0.92));
    if (isOn(lot)) {
      f.box(f.b.e, 0, plazaY + FLOOR_H * 1.76, v1 + 0.04, ph * 1.4, 0.006, 0.014, WARM, { e: 0.78 });
    }
  });
  flagPole(f, -ph - 0.06, v1 + 0.1, plazaY, 0.17, lot.civCol);
  flagPole(f, ph + 0.06, v1 + 0.1, plazaY, 0.17, rgb('#e9e4d6'));
  lampPost(f, -hu + 0.07, hv - 0.06, plazaY, 0.09, isOn(lot));
  lampPost(f, hu - 0.07, hv - 0.06, plazaY, 0.09, isOn(lot));
  floodlights(lot, f, hu, hv, plazaY, 2);
}

/* ------------------------------------------------------------------------------------------ */
/* Post office: brick sorting hall, clock gable (or modern red fascia), pillar boxes, van       */
/* ------------------------------------------------------------------------------------------ */
export function buildPostOffice(lot: Lot): void {
  const { f, hu, hv, era, lit } = lot;
  const s = f.b.s;
  const boarded = lot.abandoned || lot.damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty * 13;
  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.paving),
    curb: wc(P.limestone[2]),
    h: 0.008,
  });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.1;
  const modern = era >= 4;
  const red = wc(POST_RED);
  const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, 2, {
    wall: wc(modern ? CIV.concrete : civicVariant(lot, 2, 21) === 1 ? CIV.creamBrick : BRICK),
    trim: wc(CIV.creamBrickTrim),
    roof: wc(modern ? CIV.concreteDark : P.slateDark),
    bayW: 0.13,
    lit,
    boarded,
    clutter: modern,
    parapet: modern,
  }, seed);
  if (!modern) {
    // Gable end to the street with the post-office clock in it
    pitchedRoof(f, u0, v0, u1, v1, topY, 0.1, wc(P.slateDark), { kind: 'gable', ridgeU: false, overhang: 0.016, trim: wc(CIV.creamBrickTrim) });
    clockFace(f, 0, v1 + 0.006, 0, 1, topY + 0.04, 0.024, isOn(lot));
  } else {
    // Red fascia sign band across the front, lit at night
    const on = isOn(lot);
    f.box(on ? f.b.e : s, 0, topY - 0.05, v1 + 0.009, (u1 - u0) * 0.62, 0.024, 0.01, red, { e: on ? 0.95 : 0 });
  }
  detail(f, () => {
    // Two red pillar boxes by the door, gilded postal emblem & warm porch lantern sconces
    for (const pu of [-0.2, 0.2]) {
      f.cyl(s, pu, plazaY, v1 + 0.07, 0.012, 0.042, red, 8);
      f.dome(s, pu, plazaY + 0.042, v1 + 0.07, 0.012, red, 8, 2, 0.6);
    }
    f.box(f.b.m, 0, plazaY + FLOOR_H * 1.05, v1 + 0.01, 0.048, 0.02, 0.008, P.gold);
    if (isOn(lot)) {
      for (const side of [-1, 1]) {
        f.box(f.b.e, side * 0.085, plazaY + 0.095, v1 + 0.012, 0.012, 0.016, 0.012, WARM, { e: 0.88 });
      }
    }
  });
  car(f, hu - 0.14, hv - 0.06, true, red, plazaY);
  bench(f, -hu + 0.12, hv - 0.06, true, plazaY);
}

/* ------------------------------------------------------------------------------------------ */
/* Museum (2x2): classical galleries, central pavilion + dome, deep portico, forecourt fountain */
/* ------------------------------------------------------------------------------------------ */
export function buildMuseum(lot: Lot): void {
  const { f, hu, hv, era, lit } = lot;
  const s = f.b.s;
  const boarded = lot.abandoned || lot.damaged;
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
  const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, 2, {
    wall: stone,
    trim,
    roof: wc(P.slate),
    bayW: 0.26,
    piers: true,
    lit,
    boarded,
    entrance: false,
    clutter: false,
  }, seed);
  // Raised central pavilion on the roof
  const pu = Math.min(0.32, (u1 - u0) * 0.24);
  const pv0 = v0 + 0.18, pv1 = v1 - 0.1;
  const pTop = windowedBlock(f, -pu, pv0, pu, pv1, topY, 1, {
    wall: shade(stone, 0.97),
    trim,
    roof: wc(P.slate),
    bayW: 0.14,
    lit,
    boarded,
    entrance: false,
    clutter: false,
  }, seed + 5);
  if (!boarded) {
    // top-lit galleries: rows of skylights on the main roof around the pavilion (rooftops pass)
    roofClutter(f, u0, v0, u1, v1, topY, seed + 91, { fillOnly: true, kit: 'civic', era, reserve: [[-pu - 0.03, pv0 - 0.03, pu + 0.03, pv1 + 0.03]] });
  }
  const glassDome = era >= 5;
  if (glassDome) {
    // Modern glass dome over the atrium
    f.cyl(s, 0, pTop, (pv0 + pv1) / 2, 0.17, 0.02, trim, 14);
    f.dome(f.b.g, 0, pTop + 0.02, (pv0 + pv1) / 2, 0.16, rgb('#a9c3c8'), 14, 4, 0.9);
  } else {
    domeOnDrum(f, 0, (pv0 + pv1) / 2, pTop, 0.15, 0.07, stone, wc(TEAL), true, boarded ? 0 : lit);
  }
  // Deep eight-column portico flush with the front wall
  const ph = Math.min(0.36, (u1 - u0) * 0.3);
  portico(f, -ph, ph, v1 + 0.16, 0.16, plazaY, FLOOR_H * 2.0, 8, trim, true, wc(TEAL_DARK));
  archFace(f, s, 0, v1, 0, 1, 0, 0.045, plazaY, plazaY + 0.13, wc(P.door), 0, 0.007);
  // Exhibition banners in the civ colour, classical roof parapet urns & forecourt bronze sculptures
  detail(f, () => {
    for (const bu of [-ph - 0.1, -ph - 0.22, ph + 0.1, ph + 0.22]) {
      f.box(s, bu, plazaY + 0.06, v1 + 0.006, 0.036, 0.11, 0.004, lot.civCol);
    }
    // Limestone corner balustrade urns crowning the main museum facade
    for (const xu of [u0 + 0.06, u1 - 0.06]) {
      f.box(s, xu, topY + 0.002, v1 - 0.04, 0.026, 0.022, 0.026, trim);
      f.cyl(s, xu, topY + 0.024, v1 - 0.04, 0.013, 0.024, shade(trim, 1.04), 6, 0.007);
    }
    // Flanking forecourt bronze museum sculptures on marble plinths
    if (!boarded) {
      for (const side of [-1, 1]) {
        const su = side * (ph + 0.16);
        const sv = hv - 0.2;
        f.box(s, su, plazaY + 0.002, sv, 0.068, 0.042, 0.068, trim);
        f.cyl(f.b.m, su, plazaY + 0.044, sv, 0.016, 0.088, wc(P.copper), 6, 0.006);
        f.box(f.b.m, su, plazaY + 0.095, sv, 0.048, 0.014, 0.014, P.gold);
      }
      if (isOn(lot)) {
        f.box(f.b.e, 0, plazaY + FLOOR_H * 1.96, v1 + 0.08, ph * 1.5, 0.008, 0.02, WARM, { e: 0.78 });
      }
    }
  });
  fountain(f, 0, hv - 0.15, 0.08, plazaY, isOn(lot));
  for (const lu of [-hu + 0.1, hu - 0.1]) {
    lampPost(f, lu, hv - 0.1, plazaY, 0.1, isOn(lot));
    f.tree(lu, hv - 0.24, 0.7, 0.9, false, plazaY);
  }
  bench(f, -0.22, hv - 0.12, true, plazaY);
  bench(f, 0.22, hv - 0.12, true, plazaY);
  floodlights(lot, f, hu, hv, plazaY, 4);
}

/* ------------------------------------------------------------------------------------------ */
/* Cathedral (2x2): nave + transept, twin west towers with spires, rose window, apse, flèche    */
/* ------------------------------------------------------------------------------------------ */
export function buildCathedral(lot: Lot): void {
  const { f, hu, hv, era, lit } = lot;
  const s = f.b.s;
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
  const slate = wc(P.slateDark);
  // Staggered storey heights: nave 0.155, transept 0.145, towers 0.15 keep every ledge on its own plane
  const floorH = 0.15;

  // Nave (long axis along v, west front at +v)
  const nu = 0.22 * hu, nv0 = -0.6 * hv, nv1 = 0.46 * hv;
  const naveTop = windowedBlock(f, -nu, nv0, nu, nv1, plazaY, 2, {
    wall: stone,
    trim,
    roof: slate,
    bayW: 0.12,
    winH: floorH * 0.75, // absolute height: tall lancet windows
    floorH: floorH + 0.005,
    parapet: false,
    entrance: false,
    clutter: false,
    lit,
    boarded,
  }, seed);
  const naveRidge = pitchedRoof(f, -nu, nv0, nu, nv1, naveTop, 0.2, slate, { kind: 'gable', ridgeU: false, overhang: 0.012, trim });
  // Transept crossing the nave
  const tu = 0.42 * hu, tv0 = -0.28 * hv, tv1 = -0.04 * hv;
  const trTop = windowedBlock(f, -tu, tv0, tu, tv1, plazaY, 2, {
    wall: stone,
    trim,
    roof: slate,
    bayW: 0.12,
    winH: floorH * 0.75, // absolute height: tall lancet windows
    floorH: floorH - 0.005,
    parapet: false,
    entrance: false,
    clutter: false,
    lit,
    boarded,
  }, seed + 3);
  pitchedRoof(f, -tu, tv0, tu, tv1, trTop, 0.2, slate, { kind: 'gable', ridgeU: true, overhang: 0.012, trim });
  // Apse: half-drum behind the nave with a conical roof
  const ar = nu * 0.92;
  // Drum stops 12 mm under the nave roof: clear of both the flat top (naveTop) and the cornice ledge (naveTop - 0.004)
  const apseTop = naveTop - 0.012;
  f.cyl(s, 0, plazaY, nv0, ar, apseTop - plazaY, stone, 12);
  f.cyl(s, 0, apseTop, nv0, ar + 0.012, 0.15, slate, 12, 0.01);
  // Flèche over the crossing
  const cv = (tv0 + tv1) / 2;
  f.cyl(s, 0, naveRidge - 0.04, cv, 0.03, 0.08, trim, 6);
  pinnacle(f, 0, naveRidge + 0.04, cv, 0.032, era >= 3 ? 0.26 : 0.16, slate);
  // Twin west towers with spires (taller from Age III)
  const twH = era >= 3 ? 4 : 3;
  const tw = 0.1 * hu, twv0 = nv1 - 0.1, twv1 = nv1 + 0.1;
  const spireH = era >= 3 ? 0.42 : 0.26;
  for (const sgn of [-1, 1]) {
    const cu = sgn * (nu + tw * 0.35);
    const tTop = windowedBlock(f, cu - tw, twv0, cu + tw, twv1, plazaY, twH, {
      wall: stone,
      trim,
      roof: slate,
      bayW: 0.08,
      floorH,
      parapet: true,
      entrance: false,
      clutter: false,
      lit,
      boarded,
    }, seed + 7 + sgn);
    pinnacle(f, cu, tTop, (twv0 + twv1) / 2, tw * 1.05, spireH, slate);
    detail(f, () => {
      for (const du of [-1, 1]) for (const dv of [-1, 1]) {
        pinnacle(f, cu + du * (tw - 0.01), tTop, (twv0 + twv1) / 2 + dv * 0.09, 0.012, 0.07, trim);
      }
    });
  }
  // West front: great door + rose window (stained glass glows at night)
  archFace(f, s, 0, nv1, 0, 1, 0, 0.055, plazaY, plazaY + 0.16, wc(P.door), 0, 0.007);
  const roseCols = [rgb('#c84f4f'), rgb('#4f6fc8'), rgb('#e0b24a'), rgb('#5b9f6e')];
  roundel(f, 0, nv1 + 0.006, 1, naveTop - 0.06, Math.min(0.07, nu * 0.55), on ? roseCols : roseCols.map((c) => shade(c, 0.5)), on ? 0.95 : 0);
  // Flying-buttress piers along the nave (near detail)
  detail(f, () => {
    for (let v = nv0 + 0.08; v < tv0 - 0.04; v += 0.14) {
      for (const sgn of [-1, 1]) f.box(s, sgn * (nu + 0.03), plazaY, v, 0.03, (naveTop - plazaY) * 0.8, 0.026, trim);
    }
    for (let v = tv1 + 0.08; v < twv0 - 0.04; v += 0.14) {
      for (const sgn of [-1, 1]) f.box(s, sgn * (nu + 0.03), plazaY, v, 0.03, (naveTop - plazaY) * 0.8, 0.026, trim);
    }
  });
  // Cathedral close: trees and lamps
  for (const sgn of [-1, 1]) {
    f.tree(sgn * (hu - 0.16), -hv + 0.2, 0.8, 1, false, plazaY);
    lampPost(f, sgn * 0.3, hv - 0.08, plazaY, 0.1, on);
  }
  floodlights(lot, f, hu, hv, plazaY, 4);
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
  const abandoned = t.missingUtility === 'road' || t.missingUtility === 'job' || t.plagueTimer > 0;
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
    y: tileBaseY(t) + LH_BASE_Y + lighthouseTowerH(era) + 0.014 + 0.031,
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
  const s = f.b.s;
  const boarded = lot.abandoned || lot.damaged;
  const on = isOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, wc(rgb('#a39a8a')), 0, 0.01);
  const baseY = LH_BASE_Y;
  const off = LH_SEA_OFFSET;
  const [du, dv] = seaDir >= 0 ? [0, 1] : [0, -1];
  const tu = du * off, tv = dv * off;
  const h = lighthouseTowerH(era);
  const r0 = 0.1, r1 = 0.068;
  // Tower skin radius at height y above baseY (the shaft starts on the 0.03 plinth)
  const rAt = (y: number): number => r0 + (r1 - r0) * ((y - 0.03) / (h - 0.03));
  const white = wc(era <= 1 ? CIV.sandstone : P.white);
  // Plinth + tapered tower
  f.cyl(s, tu, baseY, tv, r0 + 0.025, 0.03, wc(P.limestone[3]), 12);
  f.cyl(s, tu, baseY + 0.03, tv, r0, h - 0.03, white, 12, r1);
  if (era >= 2) {
    // Two red day-mark bands proud of the tapered skin
    const red = wc(rgb('#c0392b'));
    for (const k of [0.32, 0.66]) {
      const yb = h * k, bh = h * 0.13;
      f.cyl(s, tu, baseY + yb, tv, rAt(yb) + 0.004, bh, red, 12, rAt(yb + bh) + 0.004);
    }
  }
  const gy = baseY + h;
  // Gallery deck, lantern room, cap
  f.cyl(s, tu, gy, tv, r1 + 0.03, 0.014, wc(P.steelDark), 12);
  const ly = gy + 0.014;
  if (era <= 1) {
    // Ancient beacon: an open fire basket
    f.cyl(f.b.m, tu, ly, tv, 0.05, 0.03, wc(P.steelDark), 8, 0.06);
    if (on) f.cyl(f.b.e, tu, ly + 0.03, tv, 0.035, 0.04, rgb('#ffb347'), 8, 0.005, undefined, 1);
  } else {
    if (on) f.cyl(f.b.e, tu, ly, tv, 0.048, 0.062, LANTERN, 10, 0.048, undefined, 1);
    else f.cyl(f.b.g, tu, ly, tv, 0.048, 0.062, WIN_DAY, 10);
    f.cyl(s, tu, ly + 0.062, tv, 0.056, 0.01, wc(P.steelDark), 10);
    f.dome(s, tu, ly + 0.072, tv, 0.05, wc(rgb('#a8332a')), 10, 2, 0.8);
    detail(f, () => f.cyl(f.b.m, tu, ly + 0.11, tv, 0.004, 0.04, P.steelDark, 4));
  }
  detail(f, () => {
    // Gallery railing posts
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      f.box(f.b.m, tu + Math.cos(a) * (r1 + 0.026), gy + 0.014, tv + Math.sin(a) * (r1 + 0.026), 0.004, 0.022, 0.004, P.steelDark);
    }
  });
  // Keeper's cottage on the landward side
  const cu = -du * 0.17, cv = -dv * 0.17;
  const along = du !== 0; // cottage long axis perpendicular to the sea direction
  const hw = along ? 0.09 : 0.16, hd = along ? 0.16 : 0.09;
  const cTop = windowedBlock(f, cu - hw, cv - hd, cu + hw, cv + hd, baseY, 1, {
    wall: wc(P.white),
    trim: wc(rgb('#2f4f6f')),
    roof: wc(P.slate),
    bayW: 0.1,
    lit: lot.lit,
    boarded,
    parapet: false,
    clutter: false,
  }, lot.tx * 61 + lot.ty);
  pitchedRoof(f, cu - hw, cv - hd, cu + hw, cv + hd, cTop, 0.07, wc(P.slate), { kind: 'gable', ridgeU: !along, overhang: 0.012 });
  if (on) {
    // Faint warm pool on the gallery so the lamp reads from far away
    detail(f, () => f.cyl(f.b.e, tu, gy + 0.015, tv, r1 + 0.012, 0.003, WARM, 10, r1 + 0.012, undefined, 0.9));
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Sky Needle: concrete shaft on a glass podium, saucer deck with lit restaurant band, mast     */
/* ------------------------------------------------------------------------------------------ */
export function buildObservationTower(lot: Lot): void {
  const { f, hu, hv, lit } = lot;
  const s = f.b.s;
  const boarded = lot.abandoned || lot.damaged;
  const on = isOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.paving),
    curb: wc(P.limestone[2]),
    h: 0.008,
  });
  // Low glass podium (ticket hall)
  const pu = hu - 0.14, pv = hv - 0.16;
  const podTop = windowedBlock(f, -pu, -pv, pu, pv - 0.04, plazaY, 1, {
    wall: wc(NEEDLE_GREY),
    trim: wc(P.white),
    roof: wc(rgb('#b9bdc0')),
    win: WIN_DAY,
    bayW: 0.09,
    wFrac: 0.85,
    lit,
    boarded,
    clutter: false,
  }, lot.tx * 43 + lot.ty);
  // Tapering shaft with three fins
  const shaftH = 0.98;
  const concrete = wc(NEEDLE_GREY);
  f.cyl(s, 0, podTop, 0, 0.055, shaftH, concrete, 10, 0.036);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.3;
    f.box(s, Math.cos(a) * 0.06, podTop, Math.sin(a) * 0.06, 0.05, shaftH * 0.42, 0.016, shade(concrete, 0.94), { rotY: -a });
  }
  // Saucer: lower disc, restaurant band, upper disc, roof dome
  const dy = podTop + shaftH;
  f.cyl(s, 0, dy, 0, 0.11, 0.02, concrete, 14, 0.17);
  if (on) f.cyl(f.b.e, 0, dy + 0.02, 0, 0.165, 0.045, WARM, 14, 0.165, undefined, 1);
  else f.cyl(f.b.g, 0, dy + 0.02, 0, 0.165, 0.045, WIN_DAY, 14);
  f.cyl(s, 0, dy + 0.065, 0, 0.18, 0.016, wc(P.white), 14, 0.12);
  f.dome(s, 0, dy + 0.081, 0, 0.1, wc(P.white), 12, 2, 0.5);
  // Antenna mast + aviation beacon
  detail(f, () => {
    f.cyl(f.b.m, 0, dy + 0.13, 0, 0.007, 0.26, P.steel, 5, 0.003);
  });
  if (on) f.box(f.b.e, 0, dy + 0.39, 0, 0.018, 0.018, 0.018, rgb('#ff5a3c'), { e: 1 });
  // Forecourt
  for (const sgn of [-1, 1]) {
    lampPost(f, sgn * (hu - 0.08), hv - 0.07, plazaY, 0.09, on);
    bench(f, sgn * 0.2, hv - 0.08, true, plazaY);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Motorway service plaza: pump canopy, shop, price pylon, parked cars and a lorry              */
/* ------------------------------------------------------------------------------------------ */
export function buildServicePlaza(lot: Lot): void {
  const { f, hu, hv, lit } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = lot.abandoned || lot.damaged;
  const on = isOn(lot);
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt), 0, 0.008);
  const y = 0.008;
  // Shop / café at the back
  const shopTop = windowedBlock(f, -hu + 0.06, -hv + 0.06, hu - 0.06, -hv + 0.3, y, 1, {
    wall: wc(rgb('#e8e6e1')),
    trim: lot.civCol,
    roof: wc(rgb('#9a9ea3')),
    shop: true,
    awning: lot.civCol,
    bayW: 0.1,
    lit,
    boarded,
    clutter: true,
  }, lot.tx * 29 + lot.ty);
  void shopTop;
  // Pump canopy: four columns, slab, civ-colour fascia (lit underside edge at night)
  const cu0 = -0.26, cu1 = 0.26, cv0 = -0.08, cv1 = 0.24, cy = y + 0.11;
  for (const pu of [cu0 + 0.03, cu1 - 0.03]) for (const pv of [cv0 + 0.03, cv1 - 0.03]) {
    f.box(m, pu, y, pv, 0.014, cy - y, 0.014, wc(P.white));
  }
  f.rbox(s, cu0, cv0, cu1, cv1, cy, 0.022, lot.civCol, { top: wc(P.white) });
  if (on) f.rbox(f.b.e, cu0 + 0.01, cv0 + 0.01, cu1 - 0.01, cv1 - 0.01, cy - 0.004, 0.004, rgb('#f4f7ff'), { e: 0.95 });
  // Pump islands (near detail)
  detail(f, () => {
    for (const pu of [-0.12, 0.12]) {
      f.rbox(s, pu - 0.03, cv0 + 0.06, pu + 0.03, cv1 - 0.06, y, 0.008, wc(P.limestone[2]));
      for (const pv of [cv0 + 0.1, cv1 - 0.1]) f.box(m, pu, y + 0.008, pv, 0.02, 0.045, 0.014, wc(rgb('#dfe3e8')));
    }
  });
  // Price pylon at the highway edge
  const py = y;
  f.box(m, hu - 0.08, py, hv - 0.06, 0.012, 0.16, 0.012, P.steelDark);
  if (on) f.box(f.b.e, hu - 0.08, py + 0.16, hv - 0.06, 0.06, 0.07, 0.012, rgb('#ffe9a8'), { e: 1 });
  else f.box(s, hu - 0.08, py + 0.16, hv - 0.06, 0.06, 0.07, 0.012, lot.civCol);
  // Customers: two cars at the pumps and a lorry in the truck bay
  car(f, -0.12, 0.08, false, rgb('#3d6fb6'), y);
  car(f, 0.12, 0.02, false, rgb('#d9d4c7'), y);
  detail(f, () => {
    f.box(m, -hu + 0.16, y, hv - 0.09, 0.26, 0.07, 0.07, rgb('#e9e9e4'));
    f.box(m, -hu + 0.33, y, hv - 0.09, 0.07, 0.06, 0.068, rgb('#b8352b'));
  });
}
