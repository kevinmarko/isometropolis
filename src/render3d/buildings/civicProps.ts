/** Shared constants and micro-prop helpers for civic, transit, waterfront, military & sacred 3D builders. */
/**
 * Civic, transit, military, faith, culture & ruins 3D generators (22 types).
 * Upgraded to AD2/AD4 warm limestone/cream/brick/terracotta/slate PBR grammar.
 */
import {
  P,
  Lot,
  RGB,
  V3,
  WIN_DAY,
  detail,
  rgb,
  shade,
} from './kit.ts';
import {
  archFace,
} from './heroKit.ts';
import { ringBand } from './civicKit.ts';


/** Lifted blue slate: the kit's slate reads near-black from the iso camera. */
export const SLATE_ROOF = rgb('#62748f');
export const SLATE_DEEP = rgb('#52627f');
export const HALL_TIMBER = rgb('#8a6342');

export type CivicStructureType =
  | 'town_hall'
  | 'mayors_manor'
  | 'hospital'
  | 'school'
  | 'high_school'
  | 'university'
  | 'academy'
  | 'library'
  | 'campus_dorm'
  | 'science_hall'
  | 'campus_quad'
  | 'campus_field'
  | 'student_union'
  | 'lecture_hall'
  | 'campus_chapel'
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
  | 'ruins'
  | 'courthouse'
  | 'post_office'
  | 'museum'
  | 'service_plaza'
  | 'water_taxi_stop'
  | 'seawall'
  | 'flood_dam'
  | 'cemetery'
  | 'crematorium'
  | 'homeless_shelter'
  | 'mayors_statue';

export const GLASS_DAY = rgb('#86a2b4');
export const GLASS_VAULT = rgb('#9fb7bf');
export const DARK_RECESS = rgb('#1c2026');
export const WARM_GLOW = rgb('#ffcf7a');
export const WARM_LAMP = rgb('#f3e2b0');
export const CREAM_SIGN = rgb('#e8dcc0');

/** Helper: emit a clean non-overlapping stepped masonry stoop with arch doorway on +v wall. */
export function emitFrontEntry(
  f: Lot['f'],
  cu: number,
  wallV: number,
  y: number,
  halfW: number,
  doorH: number,
  trim: RGB,
  doorCol: RGB,
  litGlow = false
): void {
  const s = f.b.s;
  const stoopD = 0.024;
  // Stoop tucked 0.002 inside wall so zero coplanar face overlap with wall/plinth
  f.rbox(s, cu - halfW - 0.018, wallV - 0.002, cu + halfW + 0.018, wallV + stoopD, y, 0.028, shade(trim, 0.9), { top: trim });
  // Protruding arch portal surround
  f.rbox(s, cu - halfW - 0.01, wallV - 0.002, cu + halfW + 0.01, wallV + 0.014, y + 0.028, doorH + 0.014, trim);
  archFace(f, s, cu, wallV + 0.014, 0, 1, 0, halfW, y + 0.028, y + 0.028 + doorH, shade(trim, 1.04), 0, 0.003);
  archFace(
    f,
    litGlow ? f.b.e : s,
    cu,
    wallV + 0.014,
    0,
    1,
    0,
    halfW * 0.78,
    y + 0.028,
    y + 0.022 + doorH,
    litGlow ? WARM_GLOW : doorCol,
    litGlow ? 0.7 : 0,
    0.006
  );
}

/** Place a pitched-roof chimney near the ridge on the non-dormer slope so its base embeds cleanly. */
export function ridgeChimney(
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  col: RGB,
  o: { kind?: 'gable' | 'hip'; ridgeU?: boolean; avoidU?: [number, number] } = {}
): { u: number; v: number; col: RGB } {
  const du = u1 - u0;
  const dv = v1 - v0;
  const um = (u0 + u1) / 2;
  const vm = (v0 + v1) / 2;
  const ridgeU = o.ridgeU ?? du >= dv;
  const isHip = o.kind === 'hip';
  if (ridgeU) {
    const ridgeHalf = isHip ? Math.max(0, (du - dv) / 2) : du / 2;
    let u = isHip
      ? um + Math.min(0.14, Math.max(0.05, ridgeHalf * 0.5))
      : u1 - Math.min(0.18, du * 0.22);
    if (o.avoidU && u >= o.avoidU[0] && u <= o.avoidU[1]) {
      u = Math.min(u1 - 0.08, o.avoidU[1] + 0.06);
    }
    const v = vm - Math.min(0.085, dv * 0.13);
    return { u, v, col };
  }
  const ridgeHalf = isHip ? Math.max(0, (dv - du) / 2) : dv / 2;
  const u = um - Math.min(0.085, du * 0.13);
  const v = isHip
    ? vm - Math.min(0.16, Math.max(0.05, ridgeHalf * 0.45))
    : v0 + Math.min(0.22, dv * 0.24);
  return { u, v, col };
}

/* ------------------------------------------------------------------------------------------ */
/* Small civic props. Callers wrap them in detail(), so none of them shows in the far view.     */
/* ------------------------------------------------------------------------------------------ */
export const TYRE_DARK = rgb('#23262b');
export const CHALK = rgb('#ece8da');
export const ROAD_YELLOW = rgb('#d8ac2e');
export const BIKE_COLS = [rgb('#a8362c'), rgb('#2f5c8a'), rgb('#2b2f35')];

/** Dark wheels on both long sides of a parked vehicle that runs along u. */
export function propWheels(f: Lot['f'], u: number, v: number, y: number, halfL: number, halfW: number): void {
  for (const du of [-halfL, halfL]) {
    for (const side of [-1, 1]) f.face(f.b.s, u + du, v + side * halfW, 0, side, -0.009, 0.009, y, y + 0.012, TYRE_DARK, 0, 0.0025);
  }
}

/** Three bicycles leaning on a rail that runs along u. */
export function propBikeRack(f: Lot['f'], u: number, v: number, y: number): void {
  f.box(f.b.m, u, y + 0.012, v, 0.06, 0.003, 0.004, P.steelDark);
  for (let k = -1; k <= 1; k++) {
    const bu = u + k * 0.019;
    for (const n of [-1, 1]) {
      f.face(f.b.s, bu, v, n, 0, -0.016, -0.004, y, y + 0.013, TYRE_DARK, 0, 0.0015);
      f.face(f.b.s, bu, v, n, 0, 0.004, 0.016, y, y + 0.013, TYRE_DARK, 0, 0.0015);
      f.face(f.b.s, bu, v, n, 0, -0.01, 0.01, y + 0.015, y + 0.019, BIKE_COLS[k + 1], 0, 0.0015);
    }
  }
}

/** Street railing along u: one top bar on flat posts (much cheaper than a boxed rail). */
export function propRailing(f: Lot['f'], u0: number, u1: number, v: number, y: number, col: RGB, h = 0.028): void {
  if (u1 - u0 < 0.04) return;
  f.box(f.b.m, (u0 + u1) / 2, y + h, v, u1 - u0, 0.005, 0.006, col);
  const n = Math.max(1, Math.round((u1 - u0) / 0.06));
  for (let i = 0; i <= n; i++) {
    const pu = u0 + 0.004 + ((u1 - u0 - 0.008) * i) / n;
    for (const side of [-1, 1]) f.face(f.b.m, pu, v, 0, side, -0.003, 0.003, y, y + h, col, 0, 0.001);
  }
}

/** Notice board / sign on two posts facing the street, with an optional painted panel. */
export function propNotice(f: Lot['f'], u: number, v: number, y: number, board: RGB, paper?: RGB): void {
  for (const du of [-0.02, 0.02]) {
    for (const side of [-1, 1]) f.face(f.b.s, u + du, v, 0, side, -0.003, 0.003, y, y + 0.022, TYRE_DARK, 0, 0.001);
  }
  f.box(f.b.s, u, y + 0.022, v, 0.052, 0.034, 0.008, board);
  if (paper) f.face(f.b.s, u, v + 0.004, 0, 1, -0.018, 0.018, y + 0.028, y + 0.05, paper, 0, 0.0015);
}

/** Red-cross board on two posts. */
export function propCrossSign(f: Lot['f'], u: number, v: number, y: number): void {
  propNotice(f, u, v, y, P.white);
  f.face(f.b.s, u, v + 0.004, 0, 1, -0.005, 0.005, y + 0.026, y + 0.052, P.red, 0, 0.0015);
  f.face(f.b.s, u, v + 0.004, 0, 1, -0.013, -0.005, y + 0.034, y + 0.044, P.red, 0, 0.0015);
  f.face(f.b.s, u, v + 0.004, 0, 1, 0.005, 0.013, y + 0.034, y + 0.044, P.red, 0, 0.0015);
}

/** Parked ambulance, nose toward +u. */
export function propAmbulance(f: Lot['f'], u: number, v: number, y: number, body: RGB): void {
  f.box(f.b.s, u, y + 0.004, v, 0.095, 0.032, 0.04, body);
  f.box(f.b.s, u, y + 0.018, v, 0.097, 0.008, 0.042, P.red);
  f.box(f.b.g, u + 0.032, y + 0.024, v, 0.026, 0.014, 0.043, WIN_DAY);
  propWheels(f, u, v, y, 0.03, 0.02);
}

/** Street hydrant. */
export function propHydrant(f: Lot['f'], u: number, v: number, y: number): void {
  f.cyl(f.b.s, u, y, v, 0.009, 0.022, P.red, 6);
  f.box(f.b.s, u, y + 0.022, v, 0.012, 0.007, 0.012, ROAD_YELLOW);
}

/** Painted ground line, a hair above the surface at height y. */
export function propLine(f: Lot['f'], u0: number, v0: number, u1: number, v1: number, y: number, col: RGB): void {
  f.flat(f.b.s, u0, v0, u1, v1, y + 0.0015, col);
}

/** Chalk hopscotch grid running toward the street. */
export function propHopscotch(f: Lot['f'], u: number, v0: number, y: number): void {
  for (let i = 0; i < 4; i++) {
    const v = v0 + i * 0.018;
    const du = i % 2 ? 0.01 : 0;
    propLine(f, u - 0.008 - du, v, u + 0.008 - du, v + 0.014, y, CHALK);
    if (du) propLine(f, u - 0.008 + du, v, u + 0.008 + du, v + 0.014, y, CHALK);
  }
}

/** Pair of hanging cloth banners with a gold badge on a street facade; wallV is the facade plane. */
export function propBanners(f: Lot['f'], u: number, wallV: number, y0: number, col: RGB, off = 0.017, h = 0.1): void {
  for (const side of [-1, 1]) {
    f.face(f.b.s, side * u, wallV, 0, 1, -0.017, 0.017, y0, y0 + h, col, 0, off);
    f.face(f.b.s, side * u, wallV, 0, 1, -0.008, 0.008, y0 + h * 0.5, y0 + h * 0.72, P.gold, 0, off + 0.003);
  }
}

/** Litter bin. */
export function propBin(f: Lot['f'], u: number, v: number, y: number): void {
  f.cyl(f.b.s, u, y, v, 0.01, 0.024, P.steelDark, 5);
}

/** Rail signal on a short post: dark head with a red and a green lens (unlit paint). */
export function propSignal(f: Lot['f'], u: number, v: number, y: number): void {
  f.box(f.b.m, u, y, v, 0.008, 0.07, 0.008, P.steelDark);
  f.box(f.b.s, u, y + 0.07, v, 0.024, 0.042, 0.016, TYRE_DARK);
  f.face(f.b.s, u, v + 0.008, 0, 1, -0.006, 0.006, y + 0.094, y + 0.106, P.red, 0, 0.0015);
  f.face(f.b.s, u, v + 0.008, 0, 1, -0.006, 0.006, y + 0.076, y + 0.088, rgb('#3f9b52'), 0, 0.0015);
}

/** Red-and-white lifebuoy on a post, facing the street/water side. */
export function propLifebuoy(f: Lot['f'], u: number, v: number, y: number): void {
  f.box(f.b.s, u, y, v, 0.008, 0.052, 0.008, P.steelDark);
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2;
    const at = (a: number, r: number): V3 => [u + Math.cos(a) * r, y + 0.04 + Math.sin(a) * r, v + 0.0075];
    f.quad(f.b.s, at(a0, 0.009), at(a0, 0.019), at(a1, 0.019), at(a1, 0.009), i % 2 ? P.white : P.red);
  }
}

/** Short stone lantern (unlit) for temple paths. */
export function propStoneLantern(f: Lot['f'], u: number, v: number, y: number, col: RGB): void {
  f.box(f.b.s, u, y, v, 0.012, 0.034, 0.012, col);
  f.box(f.b.s, u, y + 0.034, v, 0.026, 0.018, 0.026, shade(col, 0.82));
  f.cyl(f.b.s, u, y + 0.052, v, 0.022, 0.016, col, 4, 0);
}

/* Large roof and yard shapes that name a service from the isometric view: all zooms, a few quads each. */

export const COURT_BLUE = rgb('#3f6f9a');
export const TRACK_CLAY = rgb('#b4603f');
export const POLICE_BLUE = rgb('#27487f');
export const ARMY_OLIVE = rgb('#56603c');

/** A 2x2-or-larger service lot: the building steps back to leave a real yard in front of it. */
export function isCompound(lot: Lot): boolean {
  return lot.hu >= 0.8 && lot.hv >= 0.8;
}

/** Four non-overlapping painted lines around a rectangle. */
export function paintedRect(f: Lot['f'], u0: number, v0: number, u1: number, v1: number, y: number, w: number, col: RGB): void {
  f.flat(f.b.s, u0, v0, u1, v0 + w, y, col);
  f.flat(f.b.s, u0, v1 - w, u1, v1, y, col);
  f.flat(f.b.s, u0, v0 + w, u0 + w, v1 - w, y, col);
  f.flat(f.b.s, u1 - w, v0 + w, u1, v1 - w, y, col);
}

/** Coloured sports court with a white boundary, halfway line and centre spot. Returns its surface height. */
export function sportsCourt(f: Lot['f'], u0: number, v0: number, u1: number, v1: number, y: number, col: RGB): number {
  f.rbox(f.b.s, u0, v0, u1, v1, y, 0.006, shade(col, 0.82), { top: col });
  const top = y + 0.006;
  paintedRect(f, u0 + 0.018, v0 + 0.018, u1 - 0.018, v1 - 0.018, top + 0.0015, 0.01, CHALK);
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  f.flat(f.b.s, um - 0.005, v0 + 0.028, um + 0.005, v1 - 0.028, top + 0.0015, CHALK);
  f.cyl(f.b.s, um, top, vm, Math.min(0.045, (v1 - v0) * 0.16), 0.003, CHALK, 8);
  return top;
}

/** Flat upward stadium shape: half-length `hl` along u between two semicircles of radius `r`. */
export function ovalFlat(f: Lot['f'], cu: number, cv: number, hl: number, r: number, y: number, col: RGB): void {
  const pts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 5; i++) {
    const a = -Math.PI / 2 + (i / 5) * Math.PI;
    pts.push([cu + hl + Math.cos(a) * r, y, cv - Math.sin(a) * r]);
  }
  for (let i = 0; i <= 5; i++) {
    const a = Math.PI / 2 + (i / 5) * Math.PI;
    pts.push([cu - hl + Math.cos(a) * r, y, cv - Math.sin(a) * r]);
  }
  for (let i = 0; i < pts.length; i++) f.tri(f.b.s, [cu, y, cv], pts[i], pts[(i + 1) % pts.length], col);
}

/** Clay running track around a grass infield. */
export function runningTrack(f: Lot['f'], u0: number, v0: number, u1: number, v1: number, y: number, clay: RGB, grass: RGB): void {
  const r = Math.min((v1 - v0) / 2, (u1 - u0) / 2.6);
  const hl = (u1 - u0) / 2 - r;
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  ovalFlat(f, cu, cv, hl, r, y + 0.003, clay);
  ovalFlat(f, cu, cv, hl, r * 0.56, y + 0.0048, grass);
}

/** Red cross on a white roof pad, readable from above. `r` is the half-size of the cross. */
export function roofCross(f: Lot['f'], u: number, v: number, y: number, r: number, white: RGB, nightLit = false): void {
  const s = f.b.s;
  const redBat = nightLit ? f.b.e : s;
  // Pure-hue steady wash (3.24 -> vE=0.24, well below the 0.84 night bloom threshold) so the cross reads crisp red without blooming into a bright disc.
  const redE = nightLit ? 3.24 : 0;
  const pr = r * 1.35;
  f.rbox(s, u - pr, v - pr, u + pr, v + pr, y, 0.008, white);
  const t = r * 0.36, top = y + 0.0095;
  f.flat(redBat, u - t, v - r, u + t, v + r, top, P.red, redE);
  f.flat(redBat, u - r, v - t, u - t, v + t, top, P.red, redE);
  f.flat(redBat, u + t, v - t, u + r, v + t, top, P.red, redE);
}

/** Large five-point badge star on a blue roof deck. */
export function roofStar(f: Lot['f'], u: number, v: number, y: number, r: number): void {
  const pt = (i: number): [number, number, number] => {
    const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
    const rr = i % 2 === 0 ? r : r * 0.44;
    return [u + Math.cos(a) * rr, y, v - Math.sin(a) * rr];
  };
  for (let i = 0; i < 10; i++) f.tri(f.b.s, [u, y, v], pt(i), pt(i + 1), CHALK);
}

/** Blue and white chequered band around the eaves: the police marking. */
export function chequerBand(f: Lot['f'], u0: number, v0: number, u1: number, v1: number, y: number, out: number): void {
  const h = 0.03;
  ringBand(f, u0, v0, u1, v1, y, h, out, POLICE_BLUE);
  const sides: Array<[number, number, number, number, number]> = [
    [(u0 + u1) / 2, v1 + out, 0, 1, u1 - u0],
    [(u0 + u1) / 2, v0 - out, 0, -1, u1 - u0],
    [u1 + out, (v0 + v1) / 2, 1, 0, v1 - v0],
    [u0 - out, (v0 + v1) / 2, -1, 0, v1 - v0],
  ];
  for (const [cu, cv, nu, nv, len] of sides) {
    const n = Math.max(3, Math.round(len / 0.06)) | 1;
    const w = len / n;
    for (let i = 0; i < n; i += 2) {
      f.face(f.b.s, cu, cv, nu, nv, -len / 2 + i * w, -len / 2 + (i + 1) * w, y + 0.002, y + h - 0.002, P.white, 0, 0.0015);
    }
  }
}

/** White patrol car with a blue side stripe and a red / blue light bar. Nose along +u (alongU) or +v. */
export function policeCar(f: Lot['f'], u: number, v: number, y: number, alongU: boolean, lit: boolean): void {
  const L = 0.092, W = 0.044;
  const box = (bat: Lot['f']['b']['s'], t: number, h: number, len: number, wide: number, dy: number, col: RGB, e = 0): void => {
    f.box(bat, alongU ? u + t : u, y + dy, alongU ? v : v + t, alongU ? len : wide, h, alongU ? wide : len, col, e > 0 ? { e } : {});
  };
  box(f.b.s, 0, 0.022, L, W, 0.006, P.white);
  box(f.b.s, 0, 0.008, L + 0.003, W + 0.003, 0.012, POLICE_BLUE);
  box(f.b.g, -0.006, 0.016, L * 0.5, W * 0.86, 0.028, WIN_DAY);
  box(f.b.s, -0.006, 0.006, L * 0.42, W * 0.9, 0.044, P.white);
  detail(f, () => {
    const on = lit ? f.b.e : f.b.s;
    for (const [side, col] of [[-1, P.red], [1, rgb('#3f6fd0')]] as Array<[number, RGB]>) {
      f.box(on, alongU ? u - 0.006 : u + side * 0.009, y + 0.05, alongU ? v + side * 0.009 : v - 0.006, 0.012, 0.007, 0.016, col, lit ? { e: 0.8 } : {});
    }
    if (alongU) propWheels(f, u, v, y, 0.028, 0.022);
  });
}

/** Fire engine backed up to its bay, nose to the street (+v), with a white ladder on top. */
export function fireEngine(f: Lot['f'], u: number, v: number, y: number): void {
  const s = f.b.s;
  f.box(s, u, y + 0.012, v - 0.018, 0.064, 0.036, 0.084, P.red);
  f.box(s, u, y + 0.012, v + 0.044, 0.064, 0.048, 0.036, P.red, { top: P.white });
  f.box(f.b.g, u, y + 0.038, v + 0.064, 0.052, 0.016, 0.003, WIN_DAY);
  f.box(f.b.m, u, y + 0.048, v - 0.022, 0.03, 0.009, 0.092, P.white);
  for (const dv of [-0.042, 0.036]) f.box(s, u, y, v + dv, 0.072, 0.017, 0.022, TYRE_DARK);
}

