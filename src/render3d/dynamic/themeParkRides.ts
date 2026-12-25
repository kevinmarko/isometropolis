/**
 * Real-time animated 3D Theme Park attractions & riders:
 *  - `ferris_wheel`: Rotating double rim & LED spokes, chasing rim bulbs, 16 upright swinging
 *    panoramic gondolas under gravity, and visible seated passengers inside occupied cabins.
 *  - `roller_coaster`: Twin 4-car articulated hyper-coaster trains with gravity-conserving physics,
 *    station load dwell, 360° inverted loop framing, cheering passengers (`aSwing`), headlights,
 *    and night comet speed trails.
 *  - `theme_plaza`: Rotating Double-Decker Venetian Carousel with galloping brass-pole horses.
 *  - `neon_casino` (`casinoTheme === 'nyny'`): Big Apple yellow taxicab shuttle coaster train.
 *
 * Uses compact `InstancedMesh` batches inside `DynamicLayer3D` with custom shader support for
 * per-instance lighting (`aInstLit === 0` zeroes night emissives cleanly when unpowered/dark),
 * per-instance palette tint (`instanceColor`), dynamic sun shadows, and zero per-frame allocations.
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { isMultiTilePrimary } from '../../sim/constants.ts';
import { MAP_SIZE, type CustomCoasterDesign } from '../../types.ts';
import { rgb, shade, type RGB, type V3 } from '../geoKit.ts';
import { hash01, tileBaseY } from '../coords3d.ts';
import { getLiveWeatherState, getNightUniform, getTimeUniform } from '../materials3d.ts';
import { pedestrianCadenceFactor } from './pedestrians.ts';
import { markUsedRange } from '../instanceUpload.ts';
import {
  ANIMATED_RIDE_STRUCTURES,
  compileCustomCoasterSpec,
  dispatchSpeedFactor,
  ferrisGondolaLocalPos,
  getCarouselSpec,
  getFerrisWheelSpec,
  getNynyCoasterSpec,
  getWaterParkSpec,
  isRideOperating,
  lotDirToWorld,
  lotLocalToWorld,
  normalizeCustomCoasterDesign,
  resolveRideLotFrame,
  THEME_PARK_PALETTES,
  type RideLotFrame,
} from '../buildings/ridePaths.ts';
import type { DynamicEmitter } from './types.ts';

void tileBaseY;

export const RIDE_CFG = {
  wheelCap: 24,
  gondolaCap: 24 * 16,
  coasterCarCap: 28 * 10,
  coasterLeadCap: 28 * 4,
  carouselCap: 24,
  horseCap: 24 * 20,
  tubeCap: 24 * 16,
  bucketCap: 24,
  riderCap: 1280,
  rescanSec: 0.4,
};

interface RideGeoBuilder {
  pos: number[];
  nor: number[];
  col: number[];
  emis: number[];
  tint: number[];
  limb: number[];
}

function makeBuilder(): RideGeoBuilder {
  return { pos: [], nor: [], col: [], emis: [], tint: [], limb: [] };
}

function pushTri(
  b: RideGeoBuilder,
  p0: V3,
  p1: V3,
  p2: V3,
  c: RGB,
  e = 0,
  t = 0,
  limb: readonly [number, number, number] = [0, 0, 0]
): void {
  const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
  const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;
  b.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
  for (let i = 0; i < 3; i++) {
    b.nor.push(nx, ny, nz);
    b.col.push(c[0], c[1], c[2]);
    b.emis.push(e);
    b.tint.push(t);
    b.limb.push(limb[0], limb[1], limb[2]);
  }
}

function pushQuad(
  b: RideGeoBuilder,
  p0: V3,
  p1: V3,
  p2: V3,
  p3: V3,
  c: RGB,
  e = 0,
  t = 0,
  limb: readonly [number, number, number] = [0, 0, 0]
): void {
  pushTri(b, p0, p1, p2, c, e, t, limb);
  pushTri(b, p0, p2, p3, c, e, t, limb);
}

function pushBox(
  b: RideGeoBuilder,
  cx: number,
  y0: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  c: RGB,
  opts: { e?: number; t?: number; top?: RGB; side?: RGB; limb?: readonly [number, number, number] } = {}
): void {
  const hx = sx * 0.5, hz = sz * 0.5, y1 = y0 + sy;
  const p000: V3 = [cx - hx, y0, cz - hz], p100: V3 = [cx + hx, y0, cz - hz];
  const p110: V3 = [cx + hx, y0, cz + hz], p010: V3 = [cx - hx, y0, cz + hz];
  const p001: V3 = [cx - hx, y1, cz - hz], p101: V3 = [cx + hx, y1, cz - hz];
  const p111: V3 = [cx + hx, y1, cz + hz], p011: V3 = [cx - hx, y1, cz + hz];
  const e = opts.e ?? 0;
  const t = opts.t ?? 0;
  const top = opts.top ?? c;
  const side = opts.side ?? shade(c, 0.9);
  const limb = opts.limb ?? ([0, 0, 0] as const);
  pushQuad(b, p001, p011, p111, p101, top, e, t, limb);
  pushQuad(b, p010, p110, p111, p011, side, e, t, limb);
  pushQuad(b, p100, p000, p001, p101, side, e, t, limb);
  pushQuad(b, p110, p100, p101, p111, side, e, t, limb);
  pushQuad(b, p000, p010, p011, p001, side, e, t, limb);
  pushQuad(b, p000, p100, p110, p010, shade(side, 0.78), e, t, limb);
}

function pushStrut(
  b: RideGeoBuilder,
  p0: V3,
  p1: V3,
  r0: number,
  r1: number,
  c: RGB,
  seg = 4,
  e = 0,
  t = 0
): void {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-5) return;
  const tx = dx / len, ty = dy / len, tz = dz / len;
  const ref: V3 = Math.abs(ty) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let nx = ref[1] * tz - ref[2] * ty;
  let ny = ref[2] * tx - ref[0] * tz;
  let nz = ref[0] * ty - ref[1] * tx;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl; ny /= nl; nz /= nl;
  const bx = ty * nz - tz * ny;
  const by = tz * nx - tx * nz;
  const bz = tx * ny - ty * nx;
  const ringA: V3[] = [];
  const ringB: V3[] = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2 + Math.PI / seg;
    const ca = Math.cos(a), sa = Math.sin(a);
    const vx = nx * ca + bx * sa, vy = ny * ca + by * sa, vz = nz * ca + bz * sa;
    ringA.push([p0[0] + vx * r0, p0[1] + vy * r0, p0[2] + vz * r0]);
    ringB.push([p1[0] + vx * r1, p1[1] + vy * r1, p1[2] + vz * r1]);
  }
  const sideDark = shade(c, 0.9);
  for (let i = 0; i < seg; i++) {
    const j = (i + 1) % seg;
    pushQuad(b, ringA[i], ringA[j], ringB[j], ringB[i], i % 2 === 0 ? c : sideDark, e, t);
  }
}

function pushCylinderY(
  b: RideGeoBuilder,
  cx: number,
  y0: number,
  cz: number,
  rBot: number,
  rTop: number,
  h: number,
  c: RGB,
  seg = 12,
  e = 0,
  t = 0
): void {
  const y1 = y0 + h;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const p0: V3 = [cx + Math.cos(a0) * rBot, y0, cz + Math.sin(a0) * rBot];
    const p1: V3 = [cx + Math.cos(a1) * rBot, y0, cz + Math.sin(a1) * rBot];
    const q0: V3 = [cx + Math.cos(a0) * rTop, y1, cz + Math.sin(a0) * rTop];
    const q1: V3 = [cx + Math.cos(a1) * rTop, y1, cz + Math.sin(a1) * rTop];
    pushQuad(b, p0, q0, q1, p1, i % 2 === 0 ? c : shade(c, 0.92), e, t);
    if (rTop > 0.001) pushTri(b, [cx, y1, cz], q1, q0, shade(c, 1.04), e, t);
    if (rBot > 0.001) pushTri(b, [cx, y0, cz], p0, p1, shade(c, 0.78), e, t);
  }
}

function finalizeGeo(b: RideGeoBuilder): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g.setAttribute('aEmis', new THREE.Float32BufferAttribute(b.emis, 1));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(b.tint, 1));
  g.setAttribute('aLimb', new THREE.Float32BufferAttribute(b.limb, 3));
  g.computeBoundingSphere();
  return g;
}

/* ========================================================================================== */
/* Ride Geometry Builders (unit sc = 1)                                                       */
/* ========================================================================================== */

function buildWheelRotorGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const spec = getFerrisWheelSpec(1);
  const { rimOut, rimIn, halfDepth, nCaps, rimSegs } = spec;
  const whiteSteel = rgb('#eef2f6');
  const cobalt = rgb('#265ca8');
  const gold = rgb('#ebb942');
  const ledWhite = rgb('#ffffff');
  const innerHaloCol = rgb('#ffe088');
  const midStarR = (rimOut + rimIn) * 0.56;

  // Swept circular outer and inner rims + DOUBLE-SIDED balanced kinetic LED rings (front AND back!)
  for (const sv of [-halfDepth, halfDepth]) {
    const faceSign = sv > 0 ? 1 : -1;
    for (let i = 0; i < rimSegs; i++) {
      const a0 = (i / rimSegs) * Math.PI * 2;
      const a1 = ((i + 1) / rimSegs) * Math.PI * 2;
      pushStrut(
        b,
        [Math.cos(a0) * rimOut, Math.sin(a0) * rimOut, sv],
        [Math.cos(a1) * rimOut, Math.sin(a1) * rimOut, sv],
        0.025,
        0.025,
        whiteSteel,
        4
      );
      pushStrut(
        b,
        [Math.cos(a0) * rimIn, Math.sin(a0) * rimIn, sv],
        [Math.cos(a1) * rimIn, Math.sin(a1) * rimIn, sv],
        0.017,
        0.017,
        cobalt,
        4
      );
      // Double-sided balanced outer kinetic LED ring (`aEmis = 1.56` -> vibrant saturated glow, zero white blowout!)
      pushStrut(
        b,
        [Math.cos(a0) * (rimOut + 0.024), Math.sin(a0) * (rimOut + 0.024), sv + faceSign * 0.014],
        [Math.cos(a1) * (rimOut + 0.024), Math.sin(a1) * (rimOut + 0.024), sv + faceSign * 0.014],
        0.012,
        0.012,
        ledWhite,
        4,
        1.56,
        1
      );
      // Double-sided warm champagne inner halo (`aEmis = 1.42`)
      pushStrut(
        b,
        [Math.cos(a0) * (rimIn - 0.018), Math.sin(a0) * (rimIn - 0.018), sv + faceSign * 0.012],
        [Math.cos(a1) * (rimIn - 0.018), Math.sin(a1) * (rimIn - 0.018), sv + faceSign * 0.012],
        0.011,
        0.011,
        innerHaloCol,
        4,
        1.42
      );
    }
  }

  // 3D Triangulated diagonal truss lacing linking front & back outer rims + 16-point mid-radius star crown
  for (let i = 0; i < rimSegs; i++) {
    const a0 = (i / rimSegs) * Math.PI * 2;
    const a1 = ((i + 1) / rimSegs) * Math.PI * 2;
    pushStrut(
      b,
      [Math.cos(a0) * rimOut, Math.sin(a0) * rimOut, -halfDepth],
      [Math.cos(a1) * rimOut, Math.sin(a1) * rimOut, halfDepth],
      0.008,
      0.008,
      whiteSteel,
      4
    );
  }

  // 16 Radial spokes (double-sided lit starburst accents) + mid-radius star chevron + gondola mounting axles
  for (let i = 0; i < nCaps; i++) {
    const a = (i / nCaps) * Math.PI * 2;
    const aNext = ((i + 0.5) / nCaps) * Math.PI * 2;
    const rx = Math.cos(a) * rimOut;
    const ry = Math.sin(a) * rimOut;
    for (const sv of [-halfDepth, halfDepth]) {
      const litSpoke = i % 2 === 0;
      pushStrut(
        b,
        [0, 0, sv],
        [rx, ry, sv],
        0.012,
        0.010,
        litSpoke ? ledWhite : whiteSteel,
        4,
        litSpoke ? 1.38 : 0,
        litSpoke ? 1 : 0
      );
      // Decorative starburst chevron linking alternating spokes at mid-radius (`aEmis = 1.36`)
      const sx0 = Math.cos(a) * (midStarR * 0.62);
      const sy0 = Math.sin(a) * (midStarR * 0.62);
      const sx1 = Math.cos(aNext) * (rimIn * 0.94);
      const sy1 = Math.sin(aNext) * (rimIn * 0.94);
      const a2 = ((i + 1) / nCaps) * Math.PI * 2;
      const sx2 = Math.cos(a2) * (midStarR * 0.62);
      const sy2 = Math.sin(a2) * (midStarR * 0.62);
      pushStrut(b, [sx0, sy0, sv], [sx1, sy1, sv], 0.007, 0.007, innerHaloCol, 4, 1.36, 0);
      pushStrut(b, [sx1, sy1, sv], [sx2, sy2, sv], 0.007, 0.007, innerHaloCol, 4, 1.36, 0);
    }
    pushStrut(b, [rx, ry, -halfDepth], [rx, ry, halfDepth], 0.012, 0.012, gold, 4);
  }
  return finalizeGeo(b);
}

function buildFerrisGondolaGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const white = rgb('#eef2f6');
  const chrome = rgb('#cad4df');
  const glassTint = rgb('#8ad0f0');
  const seatCol = rgb('#dfd3b8');
  const warmDome = rgb('#ffe6a6');
  // Twin aerodynamic hanger arms descending from axle pivot (0,0,0) -> ovoid pod crown
  pushStrut(b, [0, 0, -0.036], [0, -0.034, -0.022], 0.007, 0.007, chrome, 4);
  pushStrut(b, [0, 0, 0.036], [0, -0.034, 0.022], 0.007, 0.007, chrome, 4);
  // Sleek 10-sided London-Eye ovoid lower keel & tinted hull
  pushCylinderY(b, 0, -0.130, 0, 0.034, 0.056, 0.014, chrome, 10, 0, 0);
  pushCylinderY(b, 0, -0.116, 0, 0.056, 0.062, 0.022, white, 10, 0, 1);
  // Subtle glazed waist ring leaving wide panoramic window opening for visible riders!
  pushCylinderY(b, 0, -0.094, 0, 0.059, 0.059, 0.009, glassTint, 10, 0.52, 0);
  // Interior bench pads facing each other
  pushBox(b, -0.024, -0.094, 0, 0.022, 0.008, 0.048, seatCol);
  pushBox(b, 0.024, -0.094, 0, 0.022, 0.008, 0.048, seatCol);
  // 4 Slender chrome panoramic window mullions
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    pushBox(b, Math.cos(a) * 0.050, -0.085, Math.sin(a) * 0.050, 0.008, 0.048, 0.008, chrome);
  }
  // Balanced warm interior ceiling diffuser (`aEmis = 0.80`) + sculpted ovoid dome cap
  pushCylinderY(b, 0, -0.041, 0, 0.048, 0.048, 0.007, warmDome, 10, 0.80, 0);
  pushCylinderY(b, 0, -0.035, 0, 0.062, 0.040, 0.020, white, 10, 0, 1);
  pushCylinderY(b, 0, -0.015, 0, 0.040, 0.010, 0.012, white, 10, 0, 1);
  return finalizeGeo(b);
}

function buildCoasterCarGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const darkSteel = rgb('#3a404a');
  const chrome = rgb('#dce2ea');
  const tailLamp = rgb('#ff5c42');
  const stripe = rgb('#ffffff');

  // Rail bogie chassis resting on track spline origin (y = 0..0.022, car forward +Z)
  pushBox(b, 0, 0.004, 0, 0.072, 0.016, 0.118, darkSteel);
  for (const sz of [-0.042, 0.042]) {
    for (const sx of [-0.038, 0.038]) {
      pushBox(b, sx, -0.006, sz, 0.016, 0.020, 0.024, chrome);
    }
  }
  // Open-top aerodynamic coaster shell (sides + front + rear seats, open middle seat well for riders!)
  pushBox(b, 0, 0.020, -0.056, 0.088, 0.044, 0.024, stripe, { t: 1 });
  pushBox(b, -0.040, 0.020, 0.004, 0.014, 0.036, 0.110, stripe, { t: 1 });
  pushBox(b, 0.040, 0.020, 0.004, 0.014, 0.036, 0.110, stripe, { t: 1 });
  pushBox(b, 0, 0.020, 0.054, 0.088, 0.034, 0.028, stripe, { t: 1 });
  pushBox(b, 0, 0.054, 0.024, 0.068, 0.010, 0.012, chrome); // safety restraint bar
  // Sleek side accent LED trim & subtle rear tail glow
  pushBox(b, -0.048, 0.032, 0.004, 0.006, 0.010, 0.092, tailLamp, { e: 1.55 });
  pushBox(b, 0.048, 0.032, 0.004, 0.006, 0.010, 0.092, tailLamp, { e: 1.55 });
  return finalizeGeo(b);
}

/** Aerodynamic tapered lead coaster car with sculpted nose cone, windscreen visor & twin bright headlamps! */
function buildCoasterLeadCarGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const darkSteel = rgb('#343a44');
  const chrome = rgb('#e2e8f0');
  const visor = rgb('#2b4866');
  const noseLamp = rgb('#fff4bc');
  const stripe = rgb('#ffffff');

  pushBox(b, 0, 0.004, 0.008, 0.072, 0.016, 0.132, darkSteel);
  for (const sz of [-0.042, 0.048]) {
    for (const sx of [-0.038, 0.038]) {
      pushBox(b, sx, -0.006, sz, 0.016, 0.020, 0.024, chrome);
    }
  }
  pushBox(b, 0, 0.020, -0.056, 0.088, 0.046, 0.024, stripe, { t: 1 });
  pushBox(b, -0.040, 0.020, 0.006, 0.015, 0.038, 0.116, stripe, { t: 1 });
  pushBox(b, 0.040, 0.020, 0.006, 0.015, 0.038, 0.116, stripe, { t: 1 });
  // Tapered aerodynamic bullet nose cowling extending forward (`+Z = 0.058..0.102`)
  pushBox(b, 0, 0.020, 0.062, 0.084, 0.034, 0.036, stripe, { t: 1 });
  pushBox(b, 0, 0.020, 0.086, 0.062, 0.026, 0.026, stripe, { t: 1 });
  pushBox(b, 0, 0.021, 0.102, 0.040, 0.018, 0.016, chrome);
  // Swept smoked aero windscreen + safety lap bar
  pushBox(b, 0, 0.052, 0.048, 0.074, 0.014, 0.018, visor);
  pushBox(b, 0, 0.056, 0.022, 0.068, 0.010, 0.012, chrome);
  // Twin glowing nose headlamps (`aEmis = 2.05`)
  pushBox(b, -0.024, 0.032, 0.098, 0.018, 0.014, 0.010, noseLamp, { e: 2.05 });
  pushBox(b, 0.024, 0.032, 0.098, 0.018, 0.014, 0.010, noseLamp, { e: 2.05 });
  return finalizeGeo(b);
}

function buildRideRiderGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const shirt = rgb('#ffffff');
  const skin = rgb('#f2c8a4');
  const hair = rgb('#3a2c24');
  // Seated torso (tinted per rider shirt via instanceColor)
  pushBox(b, 0, 0.018, 0, 0.026, 0.028, 0.020, shirt, { t: 1 });
  // Head + hair cap
  pushBox(b, 0, 0.048, 0.002, 0.018, 0.018, 0.018, skin);
  pushBox(b, 0, 0.062, 0.001, 0.019, 0.007, 0.019, hair);
  // Left & Right cheering arms pivoting at shoulder (`y = 0.042, z = 0`, `aLimb = [amp, 0.042, 0]`)!
  pushBox(b, -0.016, 0.024, 0.004, 0.008, 0.022, 0.008, shirt, { t: 1, limb: [1.0, 0.042, 0.0] });
  pushBox(b, 0.016, 0.024, 0.004, 0.008, 0.022, 0.008, shirt, { t: 1, limb: [1.0, 0.042, 0.0] });
  return finalizeGeo(b);
}

function buildCarouselRotorGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const cSpec = getCarouselSpec(1);
  const { cR, deck1Y, deck2Y, uBase, tentY, lowerCount, upperCount } = cSpec;
  const gold = rgb('#e6ba46');
  const cream = rgb('#f4ece0');
  const crimson = rgb('#cf3636');
  const organGlow = rgb('#ffd87a');
  const bulbGlow = rgb('#ffe696');
  const ribGlow = rgb('#ffdf84');

  // Deck 1 central glowing gilded organ drum + 12 brass poles
  pushCylinderY(b, 0, deck1Y, 0, cR * 0.34, cR * 0.34, 0.27, organGlow, 12, 0.85, 0);
  for (let i = 0; i < lowerCount; i++) {
    const a = (i / lowerCount) * Math.PI * 2;
    pushCylinderY(b, Math.cos(a) * cR * 0.84, deck1Y, Math.sin(a) * cR * 0.84, 0.010, 0.010, 0.27, gold, 5);
  }
  // Deck 2 floor, Baroque balustrade handrail & glowing marquee bulbs (`aEmis = 1.65`)
  pushCylinderY(b, 0, deck2Y, 0, cR * 1.03, cR * 1.03, 0.052, gold, 16);
  pushCylinderY(b, 0, deck2Y + 0.052, 0, cR * 0.88, cR * 0.88, 0.018, cream, 16);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const aNext = ((i + 1) / 16) * Math.PI * 2;
    pushBox(b, Math.cos(a) * cR * 1.04, deck2Y + 0.020, Math.sin(a) * cR * 1.04, 0.022, 0.022, 0.022, bulbGlow, { e: 1.68 });
    // Deck 2 gilded balustrade post + top handrail ring
    pushCylinderY(b, Math.cos(a) * cR * 0.96, deck2Y + 0.052, Math.sin(a) * cR * 0.96, 0.008, 0.008, 0.052, gold, 4);
    pushStrut(
      b,
      [Math.cos(a) * cR * 0.96, deck2Y + 0.104, Math.sin(a) * cR * 0.96],
      [Math.cos(aNext) * cR * 0.96, deck2Y + 0.104, Math.sin(aNext) * cR * 0.96],
      0.008,
      0.008,
      gold,
      4
    );
  }
  // Deck 2 glowing organ drum + 8 brass poles
  pushCylinderY(b, 0, uBase, 0, cR * 0.28, cR * 0.28, 0.22, organGlow, 12, 0.85, 0);
  for (let i = 0; i < upperCount; i++) {
    const a = (i / upperCount) * Math.PI * 2 + 0.2;
    pushCylinderY(b, Math.cos(a) * cR * 0.72, uBase, Math.sin(a) * cR * 0.72, 0.012, 0.012, 0.22, gold, 5);
  }
  // Baroque scalloped crimson & gold rounding board + 16 illuminated cameo medallions + GLOWING gilded canopy ribs!
  pushCylinderY(b, 0, tentY - 0.044, 0, cR * 1.06, cR * 1.06, 0.046, crimson, 16);
  pushCylinderY(b, 0, tentY - 0.010, 0, cR * 1.09, cR * 1.09, 0.016, gold, 16);
  for (let i = 0; i < 16; i++) {
    const a0 = (i / 16) * Math.PI * 2;
    const a1 = ((i + 1) / 16) * Math.PI * 2;
    const aMid = (a0 + a1) * 0.5;
    const col = i % 2 === 0 ? crimson : cream;
    const rBot = cR * 1.10, rTop = 0.085, h = 0.30;
    const b0: V3 = [Math.cos(a0) * rBot, tentY, Math.sin(a0) * rBot];
    const b1: V3 = [Math.cos(a1) * rBot, tentY, Math.sin(a1) * rBot];
    const t0: V3 = [Math.cos(a0) * rTop, tentY + h, Math.sin(a0) * rTop];
    const t1: V3 = [Math.cos(a1) * rTop, tentY + h, Math.sin(a1) * rTop];
    pushQuad(b, b1, b0, t0, t1, col);
    // Warm illuminated cameo panel & marquee bulb on rounding board
    pushBox(b, Math.cos(a0) * cR * 1.10, tentY - 0.024, Math.sin(a0) * cR * 1.10, 0.026, 0.026, 0.026, bulbGlow, { e: 1.72 });
    pushBox(b, Math.cos(aMid) * cR * 1.075, tentY - 0.032, Math.sin(aMid) * cR * 1.075, 0.034, 0.022, 0.016, organGlow, { e: 1.46 });
    // Glowing gilded meridian rib running up the Venetian canopy so the roof sparkles warmly at night!
    pushStrut(
      b,
      [Math.cos(a0) * (rBot + 0.012), tentY + 0.008, Math.sin(a0) * (rBot + 0.012)],
      [Math.cos(a0) * (rTop + 0.010), tentY + h + 0.006, Math.sin(a0) * (rTop + 0.010)],
      0.009,
      0.006,
      ribGlow,
      4,
      1.42
    );
  }
  return finalizeGeo(b);
}

/** Sculpted prancing Baroque Venetian carousel steed with arched neck, head, saddle, sweeping tail & legs! */
function buildCarouselHorseGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const base = rgb('#ffffff');
  const saddle = rgb('#e6ba46');
  const mane = rgb('#d9a83c');
  const hoof = rgb('#3a322c');

  // Sculpted barrel chest & croup
  pushBox(b, 0, -0.018, 0, 0.042, 0.034, 0.088, base, { t: 1 });
  pushBox(b, 0, -0.012, 0.032, 0.038, 0.030, 0.028, base, { t: 1 });
  // Royal gilded saddle & crimson saddle blanket
  pushBox(b, 0, 0.014, -0.004, 0.046, 0.009, 0.040, rgb('#cf3636'));
  pushBox(b, 0, 0.021, -0.004, 0.042, 0.008, 0.028, saddle);
  // Gracefully arched neck, mane crest, sculpted head, snout & ears
  pushStrut(b, [0, 0.008, 0.034], [0, 0.044, 0.052], 0.016, 0.012, base, 5, 0, 1);
  pushStrut(b, [0, 0.012, 0.026], [0, 0.046, 0.044], 0.007, 0.006, mane, 4);
  pushBox(b, 0, 0.038, 0.064, 0.020, 0.018, 0.032, base, { t: 1 }); // head + muzzle
  pushBox(b, -0.007, 0.056, 0.054, 0.005, 0.010, 0.006, base, { t: 1 }); // left ear
  pushBox(b, 0.007, 0.056, 0.054, 0.005, 0.010, 0.006, base, { t: 1 }); // right ear
  // Flowing sweeping tail
  pushStrut(b, [0, 0.008, -0.044], [0, -0.022, -0.068], 0.009, 0.005, mane, 4);
  // Prancing forelegs (raised!) & braced hindlegs
  for (const sx of [-0.015, 0.015]) {
    const raise = sx > 0 ? 0.012 : 0;
    pushStrut(b, [sx, -0.012, 0.030], [sx, -0.036 + raise, 0.050], 0.007, 0.005, base, 4, 0, 1);
    pushStrut(b, [sx, -0.036 + raise, 0.050], [sx, -0.052 + raise, 0.044], 0.005, 0.005, hoof, 4);
    pushStrut(b, [sx, -0.012, -0.032], [sx, -0.048, -0.044], 0.007, 0.005, base, 4, 0, 1);
    pushStrut(b, [sx, -0.048, -0.044], [sx, -0.058, -0.042], 0.005, 0.005, hoof, 4);
  }
  return finalizeGeo(b);
}

/** 3D Toroidal resort inner tube floating on the Water Park Lazy River & Wave Pool! */
function buildInnerTubeGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const base = rgb('#ffffff');
  const ringR = 0.058;
  const tubeR = 0.022;
  const segs = 12;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const p0: V3 = [Math.cos(a0) * ringR, 0.014, Math.sin(a0) * ringR];
    const p1: V3 = [Math.cos(a1) * ringR, 0.014, Math.sin(a1) * ringR];
    // Alternating colored + bright white tropical stripe segments around torus
    pushStrut(b, p0, p1, tubeR, tubeR, base, 6, 0, i % 3 === 0 ? 0 : 1);
  }
  return finalizeGeo(b);
}

/** Polynesian wood-staved yellow & red Tipping Splash Bucket pivoting smoothly around local X! */
function buildTippingBucketGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const yellow = rgb('#f2c037');
  const red = rgb('#e03e36');
  const rimAqua = rgb('#6ef0ff');
  // Bucket pivots at origin `(0, 0, 0)` with opening at `+Y` (tips toward `+Z` when rotating around `+X`)
  pushCylinderY(b, 0, -0.045, 0, 0.088, 0.125, 0.145, yellow, 10);
  pushCylinderY(b, 0, 0.005, 0, 0.106, 0.112, 0.028, red, 10);
  pushCylinderY(b, 0, 0.072, 0, 0.120, 0.126, 0.024, red, 10);
  // Sparkling water fill surface inside bucket top
  pushCylinderY(b, 0, 0.092, 0, 0.114, 0.114, 0.006, rimAqua, 10, 1.35);
  return finalizeGeo(b);
}

/* ========================================================================================== */
/* Ride Material with Per-Instance Lighting (`aInstLit`) & Animation                          */
/* ========================================================================================== */

function createRideMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.54,
    metalness: 0.22,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = getNightUniform();
    shader.uniforms.uTime = getTimeUniform();
    shader.uniforms.uWindowGlow = { value: new THREE.Color('#ffd480') };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aEmis;\nattribute float aTint;\nattribute vec3 aLimb;\nattribute float aSwing;\nattribute float aInstLit;\nvarying float vEmis;\nvarying float vInstLit;\nvarying vec3 vLocalPos;'
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vEmis = aEmis;
vInstLit = aInstLit;
vLocalPos = position;
if (abs(aLimb.x) > 0.001) {
  // Excited coaster arm raise: 0 = down at lap, 1 = raised upward in cheer!
  float ang = -aSwing * aLimb.x * 2.15;
  float dc = cos(ang);
  float ds = sin(ang);
  float py = transformed.y - aLimb.y;
  float pz = transformed.z - aLimb.z;
  transformed.y = aLimb.y + py * dc - pz * ds;
  transformed.z = aLimb.z + py * ds + pz * dc;
}`
      )
      .replace(
        '#include <color_vertex>',
        `#if defined( USE_COLOR_ALPHA )
\tvColor = vec4( 1.0 );
#elif defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
\tvColor = vec3( 1.0 );
#endif
#ifdef USE_COLOR
\tvColor *= color;
#endif
#ifdef USE_INSTANCING_COLOR
\tvColor.xyz *= mix( vec3( 1.0 ), instanceColor.xyz, aTint );
#endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uNight;\nuniform float uTime;\nuniform vec3 uWindowGlow;\nvarying float vEmis;\nvarying float vInstLit;\nvarying vec3 vLocalPos;'
      )
      .replace(
        'vec3 totalEmissiveRadiance = emissive;',
        `float rNightOn = smoothstep(0.0, 0.30, uNight) * step(0.5, vInstLit);
vec3 rEmisOut = vec3(0.0);
if (vEmis > 0.01 && vEmis <= 1.05) {
  rEmisOut = uWindowGlow * (vEmis * rNightOn * 1.95);
} else if (vEmis > 1.05) {
  float kAng = atan(vLocalPos.y, vLocalPos.x);
  float kRad = length(vLocalPos.xy);
  float kineticWave = 0.78 + 0.22 * sin(kAng * 4.0 - uTime * 3.4 + kRad * 5.2 + vEmis * 2.7);
  rEmisOut = vColor.rgb * ((vEmis - 0.85) * rNightOn * 1.38 * kineticWave);
}
vec3 totalEmissiveRadiance = emissive + rEmisOut;`
      );
  };
  mat.customProgramCacheKey = () => 'iso-theme-ride-v2';
  return mat;
}

function createRideDepthMaterial(): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aLimb;\nattribute float aSwing;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
if (abs(aLimb.x) > 0.001) {
  float ang = -aSwing * aLimb.x * 2.15;
  float dc = cos(ang);
  float ds = sin(ang);
  float py = transformed.y - aLimb.y;
  float pz = transformed.z - aLimb.z;
  transformed.y = aLimb.y + py * dc - pz * ds;
  transformed.z = aLimb.z + py * ds + pz * dc;
}`
      );
  };
  mat.customProgramCacheKey = () => 'iso-theme-ride-depth-v1';
  return mat;
}

interface DiscoveredRide {
  tx: number;
  ty: number;
  kind: 'ferris_wheel' | 'roller_coaster' | 'theme_plaza' | 'water_park' | 'nyny';
  ownerCivId: number | null;
  frame: RideLotFrame;
  sc: number;
  operating: boolean;
  phase: number;
  occupancy: number;
  customCoaster?: CustomCoasterDesign;
}

interface InstPool {
  mesh: THREE.InstancedMesh;
  geo: THREE.BufferGeometry;
  litArr: Float32Array;
  litAttr: THREE.InstancedBufferAttribute;
  swingArr: Float32Array;
  swingAttr: THREE.InstancedBufferAttribute;
  count: number;
  cap: number;
}

function createInstPool(
  parent: THREE.Group,
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.MeshStandardMaterial,
  depthMat: THREE.MeshDepthMaterial,
  cap: number
): InstPool {
  const litArr = new Float32Array(cap);
  const litAttr = new THREE.InstancedBufferAttribute(litArr, 1);
  litAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aInstLit', litAttr);

  const swingArr = new Float32Array(cap);
  const swingAttr = new THREE.InstancedBufferAttribute(swingArr, 1);
  swingAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aSwing', swingAttr);

  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.customDepthMaterial = depthMat;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const c = new THREE.Color(0xffffff);
  mesh.setColorAt(0, c);
  if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.visible = false;
  parent.add(mesh);

  return { mesh, geo, litArr, litAttr, swingArr, swingAttr, count: 0, cap };
}

const RIDER_SHIRT_HEX = ['#e2463c', '#2d8ce0', '#f2be36', '#3cb878', '#b85cd6', '#f28035', '#f4f0e6', '#38bdf8'];
const HORSE_HEX = ['#f7f2e6', '#d65a44', '#3d7ec4', '#e8b842'];
const TUBE_HEX = ['#ff5c96', '#ffda38', '#48e69a', '#ff8038', '#42c8ff', '#c66cff'];

export class ThemeParkRides3D {
  private readonly mat = createRideMaterial();
  private readonly depthMat = createRideDepthMaterial();
  private readonly wheelPool: InstPool;
  private readonly gondolaPool: InstPool;
  private readonly coasterPool: InstPool;
  private readonly coasterLeadPool: InstPool;
  private readonly carouselPool: InstPool;
  private readonly horsePool: InstPool;
  private readonly tubePool: InstPool;
  private readonly bucketPool: InstPool;
  private readonly riderPool: InstPool;

  private rides: DiscoveredRide[] = [];
  private scannedVersion = -1;
  private scannedTiles: unknown = null;
  private lastScanSec = -Infinity;
  private disposed = false;

  // Pre-allocated scratch objects (zero per-frame allocations)
  private readonly _mat = new THREE.Matrix4();
  private readonly _quatScratch = new THREE.Quaternion();
  private readonly _basis = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _scale = new THREE.Vector3();
  private readonly _col = new THREE.Color();
  private readonly _vx = new THREE.Vector3();
  private readonly _vy = new THREE.Vector3();
  private readonly _vz = new THREE.Vector3();
  private readonly _trailPts = new Float32Array(8 * 3);

  /** Frame telemetry exposed for automated tests & debug inspection. */
  public lastRideCount = 0;
  public lastGondolaCount = 0;
  public lastCoasterCarCount = 0;
  public lastTubeCount = 0;
  public lastRiderCount = 0;

  constructor(parent: THREE.Group) {
    this.wheelPool = createInstPool(parent, 'dyn-ferris-wheels', buildWheelRotorGeo(), this.mat, this.depthMat, RIDE_CFG.wheelCap);
    this.gondolaPool = createInstPool(parent, 'dyn-ferris-gondolas', buildFerrisGondolaGeo(), this.mat, this.depthMat, RIDE_CFG.gondolaCap);
    this.coasterPool = createInstPool(parent, 'dyn-coaster-cars', buildCoasterCarGeo(), this.mat, this.depthMat, RIDE_CFG.coasterCarCap);
    this.coasterLeadPool = createInstPool(parent, 'dyn-coaster-leads', buildCoasterLeadCarGeo(), this.mat, this.depthMat, RIDE_CFG.coasterLeadCap);
    this.carouselPool = createInstPool(parent, 'dyn-carousel-rotors', buildCarouselRotorGeo(), this.mat, this.depthMat, RIDE_CFG.carouselCap);
    this.horsePool = createInstPool(parent, 'dyn-carousel-horses', buildCarouselHorseGeo(), this.mat, this.depthMat, RIDE_CFG.horseCap);
    this.tubePool = createInstPool(parent, 'dyn-water-tubes', buildInnerTubeGeo(), this.mat, this.depthMat, RIDE_CFG.tubeCap);
    this.bucketPool = createInstPool(parent, 'dyn-water-buckets', buildTippingBucketGeo(), this.mat, this.depthMat, RIDE_CFG.bucketCap);
    this.riderPool = createInstPool(parent, 'dyn-ride-riders', buildRideRiderGeo(), this.mat, this.depthMat, RIDE_CFG.riderCap);
  }

  public invalidate(): void {
    this.scannedTiles = null;
  }

  public get rideCount(): number {
    return this.rides.length;
  }

  private emitInstance(pool: InstPool, mat: THREE.Matrix4, colorHex: string, lit: boolean, swing: number): void {
    const idx = pool.count;
    if (idx >= pool.cap) return;
    pool.count = idx + 1;
    pool.mesh.setMatrixAt(idx, mat);
    pool.mesh.setColorAt(idx, this._col.set(colorHex));
    pool.litArr[idx] = lit ? 1 : 0;
    pool.swingArr[idx] = swing;
  }

  private commitPool(pool: InstPool): void {
    const count = pool.count;
    pool.mesh.count = count;
    pool.mesh.visible = count > 0;
    if (count > 0) {
      markUsedRange(pool.mesh.instanceMatrix, count);
      markUsedRange(pool.litAttr, count);
      markUsedRange(pool.swingAttr, count);
      if (pool.mesh.instanceColor) markUsedRange(pool.mesh.instanceColor, count);
    }
  }

  private rescan(state: WorldState): void {
    const out: DiscoveredRide[] = [];
    const tiles = state.tiles;
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = tiles[y];
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = row[x];
        if (!ANIMATED_RIDE_STRUCTURES.has(t.structure) || !isMultiTilePrimary(t)) continue;
        if (t.buildProgress < 100) continue;
        let kind: DiscoveredRide['kind'] | null = null;
        if (t.structure === 'ferris_wheel') kind = 'ferris_wheel';
        else if (t.structure === 'roller_coaster') kind = 'roller_coaster';
        else if (t.structure === 'theme_plaza') kind = 'theme_plaza';
        else if (t.structure === 'water_park') kind = 'water_park';
        else if (t.structure === 'neon_casino') {
          const isNyny = t.casinoTheme === 'nyny';
          if (isNyny) kind = 'nyny';
        }
        if (!kind) continue;

        const frame = resolveRideLotFrame(tiles, t, x, y);
        const sc =
          kind === 'roller_coaster' || kind === 'water_park'
            ? Math.min(frame.hu, frame.hv) / 2.0
            : kind === 'nyny'
              ? 1.0
              : Math.min(frame.hu, frame.hv) / 1.5;
        const civ = state.getCiv(t.ownerCivId);
        const pop = civ?.population ?? 400;
        const tpRating = civ?.themeParkMiniGame?.rating ?? 50;
        const occupancy = Math.max(0.45, Math.min(0.95, 0.55 + Math.min(0.25, pop / 4000) + tpRating * 0.002));
        const customCoaster =
          kind === 'roller_coaster'
            ? t.customCoaster ?? civ?.themeParkMiniGame?.customCoaster
            : undefined;

        out.push({
          tx: x,
          ty: y,
          kind,
          ownerCivId: t.ownerCivId,
          frame,
          sc,
          operating: isRideOperating(t),
          phase: hash01(x, y, 71) * Math.PI * 2,
          occupancy,
          customCoaster,
        });
      }
    }
    this.rides = out;
  }

  /** Compose world basis from right, up, forward unit vectors, position `(px, py, pz)` and uniform scale `sc`. */
  private composeBasis(rx: number, ry: number, rz: number, ux: number, uy: number, uz: number, fx: number, fy: number, fz: number, px: number, py: number, pz: number, sc: number): THREE.Matrix4 {
    this._vx.set(rx, ry, rz);
    this._vy.set(ux, uy, uz);
    this._vz.set(fx, fy, fz);
    this._basis.makeBasis(this._vx, this._vy, this._vz);
    this._pos.set(px, py, pz);
    this._scale.set(sc, sc, sc);
    this._quatScratch.setFromRotationMatrix(this._basis);
    this._mat.compose(this._pos, this._quatScratch, this._scale);
    return this._mat;
  }

  public update(
    state: WorldState,
    timeSec: number,
    nightFactor: number,
    tx: number,
    tz: number,
    cullR: number,
    emitter?: DynamicEmitter
  ): void {
    if (this.disposed) return;
    const version = state.renderDirtyVersion ?? 0;
    if (
      this.scannedTiles !== state.tiles ||
      (version !== this.scannedVersion && (timeSec - this.lastScanSec >= RIDE_CFG.rescanSec || timeSec <= this.lastScanSec))
    ) {
      this.scannedTiles = state.tiles;
      this.scannedVersion = version;
      this.lastScanSec = timeSec;
      this.rescan(state);
    }

    this.wheelPool.count = 0;
    this.gondolaPool.count = 0;
    this.coasterPool.count = 0;
    this.coasterLeadPool.count = 0;
    this.carouselPool.count = 0;
    this.horsePool.count = 0;
    this.tubePool.count = 0;
    this.bucketPool.count = 0;
    this.riderPool.count = 0;
    let activeRides = 0;

    if (cullR > 0 && this.rides.length > 0) {
      const cull2 = (cullR + 4) ** 2;
      const dis = state.activeDisaster;
      const severeImpact =
        (dis?.kind === 'hurricane' || dis?.kind === 'blizzard' || dis?.kind === 'earthquake') &&
        dis.stage === 'impact';
      for (let rIdx = 0; rIdx < this.rides.length; rIdx++) {
        const ride = this.rides[rIdx];
        const { frame: fr, sc, operating, phase, kind } = ride;
        if ((fr.cx - tx) ** 2 + (fr.cz - tz) ** 2 > cull2) continue;
        activeRides++;

        const civ = state.getCiv(ride.ownerCivId);
        const mini = civ?.themeParkMiniGame;
        const palette = THEME_PARK_PALETTES[mini?.palette ?? 'classic_crimson'];
        const thrillHalt = severeImpact && (kind === 'ferris_wheel' || kind === 'roller_coaster' || kind === 'nyny');
        const speedMult = operating && !thrillHalt ? dispatchSpeedFactor(mini?.dispatchMode) * palette.speedMult : 0;

        if (kind === 'ferris_wheel') {
          this.updateFerrisWheel({ ...ride, operating: operating && !thrillHalt }, timeSec, nightFactor, palette, speedMult, emitter);
        } else if (kind === 'roller_coaster') {
          this.updateCycloneCoaster({ ...ride, operating: operating && !thrillHalt }, timeSec, nightFactor, palette, speedMult, emitter);
        } else if (kind === 'theme_plaza') {
          this.updateCarousel(ride, timeSec, nightFactor, palette, speedMult, emitter);
        } else if (kind === 'water_park') {
          this.updateWaterPark(state, ride, timeSec, nightFactor, speedMult, emitter);
        } else if (kind === 'nyny') {
          this.updateNynyCoaster({ ...ride, operating: operating && !thrillHalt }, timeSec, nightFactor, speedMult, emitter);
        }
        void phase;
        void sc;
      }
    }

    this.lastRideCount = activeRides;
    this.lastGondolaCount = this.gondolaPool.count;
    this.lastCoasterCarCount = this.coasterPool.count + this.coasterLeadPool.count;
    this.lastTubeCount = this.tubePool.count;
    this.lastRiderCount = this.riderPool.count;

    this.commitPool(this.wheelPool);
    this.commitPool(this.gondolaPool);
    this.commitPool(this.coasterPool);
    this.commitPool(this.coasterLeadPool);
    this.commitPool(this.carouselPool);
    this.commitPool(this.horsePool);
    this.commitPool(this.tubePool);
    this.commitPool(this.bucketPool);
    this.commitPool(this.riderPool);
  }

  private updateFerrisWheel(
    ride: DiscoveredRide,
    timeSec: number,
    nightFactor: number,
    palette: (typeof THEME_PARK_PALETTES)['classic_crimson'],
    speedMult: number,
    emitter?: DynamicEmitter
  ): void {
    const { frame: fr, sc, operating, phase, occupancy } = ride;
    const spec = getFerrisWheelSpec(1);
    const wheelAngle = operating ? timeSec * 0.16 * speedMult + phase : phase;
    const ca = Math.cos(wheelAngle);
    const sa = Math.sin(wheelAngle);

    // Rotate wheel around local Z (lot V): local X' = ca*U + sa*Y, Y' = -sa*U + ca*Y, Z' = V
    const [hubX, hubY, hubZ] = lotLocalToWorld(fr, 0, spec.hubY * sc, 0);
    const rx = ca * fr.Ux, ry = sa, rz = ca * fr.Uz;
    const ux = -sa * fr.Ux, uy = ca, uz = -sa * fr.Uz;
    this.composeBasis(rx, ry, rz, ux, uy, uz, fr.Vx, 0, fr.Vz, hubX, hubY, hubZ, sc);
    this.emitInstance(this.wheelPool, this._mat, palette.ferrisWheelAccent, operating, 0);

    // Chasing outer rim jewel bulbs at night
    if (operating && nightFactor > 0.2 && emitter) {
      const lCol = new THREE.Color(palette.ledHex);
      for (let k = 0; k < 4; k++) {
        const a = wheelAngle + (k / 4) * Math.PI * 2 + timeSec * 1.4;
        const pu = Math.cos(a) * (spec.rimOut + 0.03) * sc;
        const py = (spec.hubY + Math.sin(a) * (spec.rimOut + 0.03)) * sc;
        const [lx, ly, lz] = lotLocalToWorld(fr, pu, py, (spec.halfDepth + 0.02) * sc);
        emitter.emitLight(lx, ly, lz, lCol.r, lCol.g, lCol.b, 0.22);
      }
    }

    // 16 Gravity-stabilized upright gondolas + visible seated passengers inside occupied cabins!
    const gondColors = ['#e0463c', '#2d8ce0', '#f2be36', '#3cb878', '#a858d6', '#f27835'];
    for (let i = 0; i < spec.nCaps; i++) {
      const lp = ferrisGondolaLocalPos(spec, wheelAngle, i);
      const [gx, gy, gz] = lotLocalToWorld(fr, lp[0] * sc, lp[1] * sc, lp[2] * sc);
      // Gentle cabin breeze sway only while running (0 when stopped!)
      const sway = operating ? Math.sin(timeSec * 1.55 + i * 0.85 + phase) * 0.038 : 0;
      const cs = Math.cos(sway);
      const ss = Math.sin(sway);
      // Pivot gravity orientation: right ~ cs*U + ss*Y, up ~ -ss*U + cs*Y, fwd = V
      this.composeBasis(cs * fr.Ux, ss, cs * fr.Uz, -ss * fr.Ux, cs, -ss * fr.Uz, fr.Vx, 0, fr.Vz, gx, gy, gz, sc);
      const gColor = gondColors[i % gondColors.length];
      this.emitInstance(this.gondolaPool, this._mat, gColor, operating, sway);

      // Show riders seated inside occupied cabins while operating (up to 2 riders facing each other!)
      if (operating) {
        const roll = hash01(ride.tx * 17 + i, ride.ty, 91);
        if (roll < occupancy) {
          const seatCount = roll < occupancy * 0.55 ? 2 : 1;
          for (let seat = 0; seat < seatCount; seat++) {
            const sideSign = seat === 0 ? -1 : 1;
            const seatOff = 0.018 * sideSign;
            const sx = gx + (fr.Ux * cs * seatOff + fr.Vx * 0.008 * sideSign) * sc;
            const sy = gy - 0.105 * sc;
            const sz = gz + (fr.Uz * cs * seatOff + fr.Vz * 0.008 * sideSign) * sc;
            // Face sideways toward cabin center (`-sideSign * U`)
            this.composeBasis(
              sideSign * fr.Vz,
              0,
              -sideSign * fr.Vx,
              0,
              1,
              0,
              -sideSign * fr.Ux,
              0,
              -sideSign * fr.Uz,
              sx,
              sy,
              sz,
              sc * 0.92
            );
            const shirt = RIDER_SHIRT_HEX[(i * 3 + seat + ride.tx) % RIDER_SHIRT_HEX.length];
            const lookWave = 0.08 + 0.1 * Math.max(0, Math.sin(timeSec * 1.8 + i + seat));
            this.emitInstance(this.riderPool, this._mat, shirt, operating, lookWave);
          }
        }
      }
    }
  }

  private updateCycloneCoaster(
    ride: DiscoveredRide,
    timeSec: number,
    nightFactor: number,
    palette: (typeof THEME_PARK_PALETTES)['classic_crimson'],
    speedMult: number,
    emitter?: DynamicEmitter
  ): void {
    const { frame: fr, sc, operating, phase, occupancy } = ride;
    const design = ride.customCoaster ? normalizeCustomCoasterDesign(ride.customCoaster) : null;
    const spec = compileCustomCoasterSpec(design, 1);
    const carSpacing = 0.155;
    const nCars = 4;

    // Respect custom coaster train liveries when customized; otherwise honor Mini-Park Studio palette!
    const trainColors = design
      ? [design.trainHex, design.trainAccentHex ?? palette.coasterTrainB]
      : [palette.coasterTrainA, palette.coasterTrainB];
    for (let tr = 0; tr < 2; tr++) {
      const cycleOffset = tr * spec.cycleDurationSec * 0.5 + (phase / (Math.PI * 2)) * spec.cycleDurationSec;
      const headRes = operating
        ? spec.sampleAtTime(timeSec + cycleOffset, speedMult)
        : { sample: spec.sampleAtDistance(tr === 0 ? 0.15 : spec.totalLength * 0.42), s: tr === 0 ? 0.15 : spec.totalLength * 0.42, dwelling: true, excitement: 0 };

      for (let c = 0; c < nCars; c++) {
        const carArcS = headRes.s - c * carSpacing;
        const sam = spec.sampleAtDistance(carArcS);
        // Hover bogies cleanly atop track centerline (+0.024 along Bishop `up` normal!)
        const lu = sam.pos[0] + sam.up[0] * 0.024;
        const ly = sam.pos[1] + sam.up[1] * 0.024;
        const lv = sam.pos[2] + sam.up[2] * 0.024;
        const [wx, wy, wz] = lotLocalToWorld(fr, lu * sc, ly * sc, lv * sc);
        const wRight = lotDirToWorld(fr, sam.right[0], sam.right[1], sam.right[2]);
        const wUp = lotDirToWorld(fr, sam.up[0], sam.up[1], sam.up[2]);
        const wFwd = lotDirToWorld(fr, sam.tangent[0], sam.tangent[1], sam.tangent[2]);

        this.composeBasis(
          wRight[0], wRight[1], wRight[2],
          wUp[0], wUp[1], wUp[2],
          wFwd[0], wFwd[1], wFwd[2],
          wx, wy, wz,
          sc
        );
        // Aerodynamic bullet lead car at nose (`c === 0`) + articulated trailing cars (`c > 0`)!
        this.emitInstance(c === 0 ? this.coasterLeadPool : this.coasterPool, this._mat, trainColors[tr], operating, headRes.excitement);

        // Two cheering passengers riding inside each car (arms wave up via `aSwing` on big drops & 360° loop!)
        if (operating && hash01(ride.tx + tr * 7 + c, ride.ty, 53) < Math.max(0.7, occupancy)) {
          for (const sideSign of [-1, 1]) {
            const px = wx + (wRight[0] * 0.017 * sideSign + wUp[0] * 0.008) * sc;
            const py = wy + (wRight[1] * 0.017 * sideSign + wUp[1] * 0.008) * sc;
            const pz = wz + (wRight[2] * 0.017 * sideSign + wUp[2] * 0.008) * sc;
            this.composeBasis(
              wRight[0], wRight[1], wRight[2],
              wUp[0], wUp[1], wUp[2],
              wFwd[0], wFwd[1], wFwd[2],
              px + wUp[0] * 0.004 * sc, py + wUp[1] * 0.004 * sc, pz + wUp[2] * 0.004 * sc,
              sc * 0.88
            );
            const cheer = Math.min(1, headRes.excitement * (0.75 + 0.25 * Math.sin(timeSec * 9.0 + c * 1.1 + sideSign)));
            const shirt = RIDER_SHIRT_HEX[(tr * 4 + c * 2 + (sideSign > 0 ? 1 : 0)) % RIDER_SHIRT_HEX.length];
            this.emitInstance(this.riderPool, this._mat, shirt, operating, cheer);
          }
        }
      }

      // Exhilarating night headlight streak trail, LSM launch surge & Dive hold spotlight
      if (operating && nightFactor > 0.2 && emitter && (headRes.excitement > 0.35 || headRes.sample.isLaunch || headRes.sample.isHold)) {
        const trailCol = new THREE.Color(headRes.sample.isLaunch ? '#36f2ff' : trainColors[tr]);
        for (let k = 0; k < 6; k++) {
          const ts = headRes.s - k * 0.14;
          const tSam = spec.sampleAtDistance(ts);
          const p = lotLocalToWorld(
            fr,
            (tSam.pos[0] + tSam.up[0] * 0.036) * sc,
            (tSam.pos[1] + tSam.up[1] * 0.036) * sc,
            (tSam.pos[2] + tSam.up[2] * 0.036) * sc
          );
          this._trailPts[k * 3] = p[0];
          this._trailPts[k * 3 + 1] = p[1];
          this._trailPts[k * 3 + 2] = p[2];
        }
        emitter.emitTrailFromPoints(this._trailPts, 6, trailCol.r, trailCol.g, trailCol.b, (headRes.sample.isLaunch ? 0.042 : 0.030) * sc);
        const noseP = lotLocalToWorld(
          fr,
          (headRes.sample.pos[0] + headRes.sample.up[0] * 0.05) * sc,
          (headRes.sample.pos[1] + headRes.sample.up[1] * 0.05) * sc,
          (headRes.sample.pos[2] + headRes.sample.up[2] * 0.05) * sc
        );
        emitter.emitLight(noseP[0], noseP[1], noseP[2], trailCol.r, trailCol.g, trailCol.b, headRes.sample.isLaunch ? 0.30 : 0.22);
      }
    }

    if (operating && nightFactor > 0.2 && emitter) {
      const loopChaseCol = new THREE.Color(palette.ledHex);
      const loopAccentCol = new THREE.Color(trainColors[0]);
      const loopSamples = spec.samples.filter((s) => s.isLoop);
      if (loopSamples.length >= 4) {
        const idxA = Math.floor(timeSec * 6.5 * speedMult) % loopSamples.length;
        const idxB = (idxA + Math.floor(loopSamples.length * 0.5)) % loopSamples.length;
        for (const [li, col] of [
          [loopSamples[idxA], loopChaseCol],
          [loopSamples[idxB], loopAccentCol],
        ] as const) {
          const [lx, ly, lz] = lotLocalToWorld(fr, li.pos[0] * sc, (li.pos[1] + 0.04) * sc, li.pos[2] * sc);
          emitter.emitLight(lx, ly, lz, col.r, col.g, col.b, 0.22);
        }
      }
    }
  }

  private updateNynyCoaster(
    ride: DiscoveredRide,
    timeSec: number,
    nightFactor: number,
    speedMult: number,
    emitter?: DynamicEmitter
  ): void {
    const { frame: fr, sc, operating, phase } = ride;
    const spec = getNynyCoasterSpec();
    const tUse = operating ? timeSec * Math.max(0.5, speedMult) + phase : 0;
    const pose = spec.sampleShuttle(tUse);
    for (let c = 0; c < 2; c++) {
      const offS = Math.max(0.08, Math.min(spec.totalLength - 0.08, pose.s - c * 0.135));
      const pSam = c === 0 ? pose : spec.sampleAtS(offS);
      const [wx, wy, wz] = lotLocalToWorld(fr, (pSam.pos[0] + pSam.up[0] * 0.022) * sc, (pSam.pos[1] + pSam.up[1] * 0.022) * sc, (pSam.pos[2] + pSam.up[2] * 0.022) * sc);
      const wRight = lotDirToWorld(fr, pSam.right[0], pSam.right[1], pSam.right[2]);
      const wUp = lotDirToWorld(fr, pSam.up[0], pSam.up[1], pSam.up[2]);
      const wFwd = lotDirToWorld(fr, pose.tangent[0], pose.tangent[1], pose.tangent[2]);
      this.composeBasis(
        wRight[0], wRight[1], wRight[2],
        wUp[0], wUp[1], wUp[2],
        wFwd[0], wFwd[1], wFwd[2],
        wx, wy, wz,
        sc * 0.85
      );
      this.emitInstance(this.coasterPool, this._mat, '#ffd433', operating, pose.excitement);
    }
    if (operating && nightFactor > 0.25 && emitter && pose.excitement > 0.4) {
      const [lx, ly, lz] = lotLocalToWorld(fr, pose.pos[0] * sc, (pose.pos[1] + 0.05) * sc, pose.pos[2] * sc);
      emitter.emitLight(lx, ly, lz, 1.0, 0.88, 0.35, 0.20);
    }
  }

  private updateCarousel(
    ride: DiscoveredRide,
    timeSec: number,
    nightFactor: number,
    palette: (typeof THEME_PARK_PALETTES)['classic_crimson'],
    speedMult: number,
    emitter?: DynamicEmitter
  ): void {
    const { frame: fr, sc, operating, phase } = ride;
    const spec = getCarouselSpec(1);
    const rotAng = operating ? timeSec * 0.36 * speedMult + phase : phase;
    const ca = Math.cos(rotAng);
    const sa = Math.sin(rotAng);
    const [cx, cy, cz] = lotLocalToWorld(fr, 0, 0, 0);
    const canopyHex = palette.coasterTrainA === '#f2c037' ? '#cf3636' : palette.coasterTrainA;

    // Carousel spinning deck + brass poles + striped canopy (positive rotAng advances cos*U + sin*V identically to horses!)
    this.composeBasis(
      ca * fr.Ux + sa * fr.Vx, 0, ca * fr.Uz + sa * fr.Vz,
      0, 1, 0,
      -sa * fr.Ux + ca * fr.Vx, 0, -sa * fr.Uz + ca * fr.Vz,
      cx, cy, cz,
      sc
    );
    this.emitInstance(this.carouselPool, this._mat, canopyHex, operating, 0);

    if (operating && nightFactor > 0.2 && emitter) {
      const carCol = new THREE.Color(palette.ledHex);
      for (let k = 0; k < 2; k++) {
        const a = rotAng + k * Math.PI;
        const [lx, ly, lz] = lotLocalToWorld(fr, Math.cos(a) * spec.cR * 0.9 * sc, spec.tentY * sc, Math.sin(a) * spec.cR * 0.9 * sc);
        emitter.emitLight(lx, ly, lz, carCol.r, carCol.g, carCol.b, 0.16);
      }
    }

    // 12 Lower + 8 Upper prancing horses bobbing along their rotating brass poles + seated riders!
    const emitRing = (count: number, radius: number, baseH: number, amp: number, angOffset: number, horseScale: number) => {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + rotAng + angOffset;
        const pu = Math.cos(a) * radius * sc;
        const pv = Math.sin(a) * radius * sc;
        const gallop = operating ? Math.sin(rotAng * 3.0 + i * 1.15) * amp * sc : (i % 2 === 0 ? -amp * 0.5 : amp * 0.5) * sc;
        const hy = (baseH + gallop) * sc;
        const [hx, hyW, hz] = lotLocalToWorld(fr, pu, hy, pv);
        // Tangent along counterclockwise circle = (-sin(a), 0, cos(a))
        const txL = -Math.sin(a), tzL = Math.cos(a);
        const [wTx, , wTz] = lotDirToWorld(fr, txL, 0, tzL);
        const [wRx, , wRz] = lotDirToWorld(fr, Math.cos(a), 0, Math.sin(a));
        this.composeBasis(wRx, 0, wRz, 0, 1, 0, wTx, 0, wTz, hx, hyW, hz, sc * horseScale);
        this.emitInstance(this.horsePool, this._mat, HORSE_HEX[(i + (horseScale < 1 ? 1 : 0)) % HORSE_HEX.length], operating, 0);

        // Seat cheerful riders atop ~65% of galloping steeds when operating!
        if (operating && hash01(ride.tx * 13 + i, ride.ty + (horseScale < 1 ? 19 : 3), 77) < Math.max(0.65, ride.occupancy)) {
          this.composeBasis(
            wRx, 0, wRz,
            0, 1, 0,
            wTx, 0, wTz,
            hx, hyW + 0.018 * sc * horseScale, hz,
            sc * horseScale * 0.86
          );
          const shirt = RIDER_SHIRT_HEX[(i * 3 + ride.tx + (horseScale < 1 ? 2 : 0)) % RIDER_SHIRT_HEX.length];
          const gentleWave = 0.14 + 0.14 * Math.max(0, Math.sin(timeSec * 2.5 + i));
          this.emitInstance(this.riderPool, this._mat, shirt, operating, gentleWave);
        }
      }
    };
    emitRing(spec.lowerCount, spec.cR * 0.84, spec.deck1Y + 0.12, 0.025, 0, 1.0);
    emitRing(spec.upperCount, spec.cR * 0.72, spec.uBase + 0.095, 0.020, 0.2, 0.86);
  }

  /** Live Water Park animations: Lazy River inner tubes, Wave Pool swimmers, plunging slide riders & Tipping Splash Bucket! */
  private updateWaterPark(
    state: WorldState,
    ride: DiscoveredRide,
    timeSec: number,
    nightFactor: number,
    speedMult: number,
    emitter?: DynamicEmitter
  ): void {
    const { frame: fr, sc, operating, phase, occupancy } = ride;
    const liveWx = getLiveWeatherState();
    const season = state.season ?? 'Summer';
    const rainLvl = season === 'Winter' ? 0 : liveWx.rain;
    const snowLvl = season === 'Winter' ? liveWx.snow : 0;
    const wpAllowed = pedestrianCadenceFactor(season, nightFactor, rainLvl, snowLvl, state.activeDisaster).waterParkAllowed;
    const wpOperating = operating && wpAllowed;
    const wpSpec = getWaterParkSpec(1);

    // 1. Animated Polynesian Tipping Splash Bucket pivoting forward every 9s!
    const tip = wpOperating
      ? wpSpec.sampleBucketTip(timeSec * Math.max(0.75, speedMult) + phase * 1.4)
      : { tiltRad: 0, splashing: false, splashIntensity: 0 };
    const [bx, by, bz] = lotLocalToWorld(fr, wpSpec.bucketPivot[0] * sc, wpSpec.bucketPivot[1] * sc, wpSpec.bucketPivot[2] * sc);
    const ct = Math.cos(tip.tiltRad);
    const st = Math.sin(tip.tiltRad);
    // Rotate bucket forward around local U axis (tilt top `+Y` toward `+V`!)
    const upU = lotDirToWorld(fr, 0, ct, st);
    const fwdU = lotDirToWorld(fr, 0, -st, ct);
    const rightU = lotDirToWorld(fr, 1, 0, 0);
    this.composeBasis(
      rightU[0], rightU[1], rightU[2],
      upU[0], upU[1], upU[2],
      fwdU[0], fwdU[1], fwdU[2],
      bx, by, bz,
      sc
    );
    this.emitInstance(this.bucketPool, this._mat, '#f2c037', wpOperating, 0);

    // No outdoor swimmers, tubes, or splash cascades during freezing winter, storms, or deep night
    if (!wpAllowed) return;

    // Shimmering aqua waterfall cascade streak when the bucket tips!
    if (wpOperating && tip.splashing && emitter) {
      for (let k = 0; k < 6; k++) {
        const f = k / 5;
        const sp = lotLocalToWorld(
          fr,
          wpSpec.bucketPivot[0] * sc,
          (wpSpec.bucketPivot[1] - f * 0.72) * sc,
          (wpSpec.bucketPivot[2] + 0.14 + f * 0.26) * sc
        );
        this._trailPts[k * 3] = sp[0];
        this._trailPts[k * 3 + 1] = sp[1];
        this._trailPts[k * 3 + 2] = sp[2];
      }
      emitter.emitTrailFromPoints(this._trailPts, 6, 0.56, 0.94, 1.0, 0.055 * sc * tip.splashIntensity);
      if (nightFactor > 0.15) {
        const [sx, sy, sz] = lotLocalToWorld(fr, wpSpec.bucketPivot[0] * sc, 0.18 * sc, (wpSpec.bucketPivot[2] + 0.36) * sc);
        emitter.emitLight(sx, sy, sz, 0.45, 0.92, 1.0, 0.26 * tip.splashIntensity);
      }
    }

    // 2. 8 Toroidal Inner Tubes floating peacefully around the continuous Lazy River loop + seated swimmers!
    const riverTubes = 8;
    for (let i = 0; i < riverTubes; i++) {
      const p01 = operating
        ? (timeSec * 0.022 * speedMult + i / riverTubes + phase / (Math.PI * 2)) % 1
        : (i / riverTubes + 0.08) % 1;
      const sam = wpSpec.sampleRiver(p01);
      const bob = operating ? Math.sin(timeSec * 2.4 + i * 1.1) * 0.005 : 0;
      const [wx, wy, wz] = lotLocalToWorld(fr, sam.pos[0] * sc, (sam.pos[1] + bob) * sc, sam.pos[2] * sc);
      const wFwd = lotDirToWorld(fr, sam.tangent[0], 0, sam.tangent[2]);
      const fLen = Math.hypot(wFwd[0], wFwd[2]) || 1;
      const fx = wFwd[0] / fLen, fz = wFwd[2] / fLen;
      const rx = -fz, rz = fx;
      this.composeBasis(rx, 0, rz, 0, 1, 0, fx, 0, fz, wx, wy, wz, sc);
      this.emitInstance(this.tubePool, this._mat, TUBE_HEX[(i + ride.tx) % TUBE_HEX.length], operating, 0);

      if (operating && hash01(ride.tx + i * 5, ride.ty, 61) < Math.max(0.75, occupancy)) {
        this.composeBasis(rx, 0, rz, 0, 1, 0, fx, 0, fz, wx, wy + 0.004 * sc, wz, sc * 0.85);
        this.emitInstance(this.riderPool, this._mat, RIDER_SHIRT_HEX[(i * 2 + ride.tx) % RIDER_SHIRT_HEX.length], operating, 0.12);
      }
    }

    // 3. 3 Wave Pool Bobbing Inner Tubes & Swimmers riding rolling surf waves!
    const waveAnchors: ReadonlyArray<readonly [number, number]> = [
      [-0.78, 0.86],
      [0.12, 1.04],
      [0.92, 0.78],
    ];
    for (let i = 0; i < waveAnchors.length; i++) {
      const [au, av] = waveAnchors[i];
      const waveY = operating ? 0.025 + Math.sin(timeSec * 2.6 - av * 3.2 + i) * 0.009 : 0.025;
      const driftU = operating ? Math.sin(timeSec * 0.7 + i * 2.1) * 0.08 : 0;
      const [wx, wy, wz] = lotLocalToWorld(fr, (au + driftU) * sc, waveY * sc, av * sc);
      this.composeBasis(fr.Ux, 0, fr.Uz, 0, 1, 0, fr.Vx, 0, fr.Vz, wx, wy, wz, sc);
      this.emitInstance(this.tubePool, this._mat, TUBE_HEX[(i + 3) % TUBE_HEX.length], operating, 0);
      if (operating) {
        this.composeBasis(fr.Ux, 0, fr.Uz, 0, 1, 0, fr.Vx, 0, fr.Vz, wx, wy + 0.004 * sc, wz, sc * 0.85);
        this.emitInstance(this.riderPool, this._mat, RIDER_SHIRT_HEX[(i + 4) % RIDER_SHIRT_HEX.length], operating, 0.35 + 0.25 * Math.sin(timeSec * 3.2 + i));
      }
    }

    // 4. Plunging Waterslide Riders swooshing down the open Speed Flume (Slide 2) & Kids' Splash Slide (Slide 4)
    //    plus splash-down bursts at the exits of ALL 4 slides!
    if (operating) {
      for (const slIdx of [1, 3]) {
        const frac = ((timeSec * 0.18 * speedMult + slIdx * 0.37 + phase * 0.15) % 1.35);
        if (frac <= 1.0) {
          const sl = wpSpec.sampleSlide(slIdx, frac);
          const [wx, wy, wz] = lotLocalToWorld(fr, sl.pos[0] * sc, (sl.pos[1] + 0.012) * sc, sl.pos[2] * sc);
          const wFwd = lotDirToWorld(fr, sl.tangent[0], sl.tangent[1], sl.tangent[2]);
          const fLen = Math.hypot(wFwd[0], wFwd[1], wFwd[2]) || 1;
          const fx = wFwd[0] / fLen, fy = wFwd[1] / fLen, fz = wFwd[2] / fLen;
          const rx = -fz, rz = fx;
          const rLen = Math.hypot(rx, rz) || 1;
          this.composeBasis(rx / rLen, 0, rz / rLen, 0, 1, 0, fx, fy, fz, wx, wy, wz, sc * 0.88);
          this.emitInstance(this.riderPool, this._mat, RIDER_SHIRT_HEX[(slIdx * 3 + ride.tx) % RIDER_SHIRT_HEX.length], operating, 0.92);
        } else if (frac < 1.18 && emitter) {
          const exitP = wpSpec.sampleSlide(slIdx, 1.0).pos;
          const [ex, ey, ez] = lotLocalToWorld(fr, exitP[0] * sc, (exitP[1] + 0.04) * sc, exitP[2] * sc);
          emitter.emitLight(ex, ey, ez, 0.55, 0.96, 1.0, 0.20);
        }
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const pool of [
      this.wheelPool,
      this.gondolaPool,
      this.coasterPool,
      this.coasterLeadPool,
      this.carouselPool,
      this.horsePool,
      this.tubePool,
      this.bucketPool,
      this.riderPool,
    ]) {
      pool.mesh.dispose();
      pool.mesh.removeFromParent();
      pool.geo.dispose();
    }
    this.mat.dispose();
    this.depthMat.dispose();
  }
}
