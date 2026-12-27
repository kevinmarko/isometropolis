/**
 * Real-time 60 FPS 3D construction site animations:
 *  - Slewing tower cranes (turntable, illuminated cab, A-frame pinnacle, stay cables, concrete
 *    counterweights, triangulated yellow lattice jib) with 4-phase pickup/slew/drop/return cycles
 *  - Sliding red steel trolley, stretching vertical hoist cable with pendulum sway, and striped
 *    hook + slung structural beam (steel girder / precast concrete / timber)
 *  - Climbing exterior rack-and-pinion construction hoist cage tracking the static rail mast
 *  - Stationary-frame concrete mixer with continuously spinning tilted mixing drum (`aLimb` + `aSwing`)
 *  - Tracked mini-excavator with swiveling cab & articulated digging boom/stick/bucket (1 draw call)
 *  - Zero-extra-draw-call patrolling/hammering hard-hat site workers (`DynamicEmitter` `worker` pool)
 *  - Aviation red obstruction beacons, amber perimeter barrier blinkers & welding arc flashes
 *    (strictly dark-lot compliant: `aInstLit = 0` & zero `emitLight` when unpowered/dark)
 *  - Soft rising construction dust puffs, parabolic welding spark showers & 1.5s completion unveil bursts
 *
 * Zero cost when idle: when no construction sites or completion bursts are active (or `cullR <= 0`),
 * every mesh sets `count = 0; visible = false` (0 draw calls, 0 triangles).
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { getMultiTileSize, getStructureDensityTier, isMultiTilePrimary } from '../../sim/constants.ts';
import { isInstantConstructionStructure } from '../../sim/construction.ts';
import { isAbandonedLook } from '../../sim/vacancy.ts';
import { MAP_SIZE, type StructureType, type Tile } from '../../types.ts';
import { rgb, shade, type RGB, type V3 } from '../geoKit.ts';
import { hash01, tileBaseY } from '../coords3d.ts';
import { getNightUniform, getTimeUniform, patchSideShade } from '../materials3d.ts';
import { markUsedRange } from '../instanceUpload.ts';
import {
  computeConstructionLayout,
  resolveConstructionLotRot,
  type ConstructionSiteLayout,
  type CraneAnchorLayout,
} from '../buildings/constructionLayout.ts';
import { packPersonTint } from './peopleLook.ts';
import type { DynamicEmitter } from './types.ts';

export const CONSTRUCTION_ANIM_CFG = {
  craneCap: 192,
  hoistCap: 128,
  mixerCap: 128,
  excavatorCap: 96,
  dustCap: 768,
  sparkCap: 512,
  maxSiteWorkers: 40,
  workerCullMax: 42,
  rescanSec: 0.25,
  burstDurationSec: 1.5,
} as const;

/** Reference jib length for `buildCraneJibGeo()` so uniform scale `jibLen / JIB_REF_LEN` stays crisp. */
const JIB_REF_LEN = 0.85;

/** Exact shader pivot constants for articulated mixer drum & excavator arm joints. */
const MIXER_DRUM_PIVOT_Y = 0.036;
const MIXER_DRUM_PIVOT_Z = 0.004;
const EXC_BOOM_Y = 0.036;
const EXC_BOOM_Z = 0.024;
const EXC_STICK_Y = 0.094;
const EXC_STICK_Z = 0.068;

/** Construction vest colours for patrolling hard-hat site workers. */
const SITE_WORKER_COATS = [
  0xf06a14, // safety orange
  0xf2a30f, // amber hi-vis
  0xc9d62a, // hi-vis lime
  0x2f6fd6, // utility blue
] as const;

/* ========================================================================================== */
/* Procedural Geometry Builder                                                                */
/* ========================================================================================== */

interface AnimGeoBuilder {
  pos: number[];
  nor: number[];
  col: number[];
  emis: number[];
  tint: number[];
  limb: number[];
}

function makeBuilder(): AnimGeoBuilder {
  return { pos: [], nor: [], col: [], emis: [], tint: [], limb: [] };
}

function pushTri(
  b: AnimGeoBuilder,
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
  b: AnimGeoBuilder,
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
  b: AnimGeoBuilder,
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
  b: AnimGeoBuilder,
  p0: V3,
  p1: V3,
  r0: number,
  r1: number,
  c: RGB,
  seg = 4,
  e = 0,
  t = 0,
  limb: readonly [number, number, number] = [0, 0, 0],
  caps = false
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
  const sideDark = shade(c, 0.88);
  for (let i = 0; i < seg; i++) {
    const j = (i + 1) % seg;
    pushQuad(b, ringA[i], ringA[j], ringB[j], ringB[i], i % 2 === 0 ? c : sideDark, e, t, limb);
    if (caps) {
      if (r0 > 0.001) pushTri(b, p0, ringA[j], ringA[i], shade(c, 0.8), e, t, limb);
      if (r1 > 0.001) pushTri(b, p1, ringB[i], ringB[j], shade(c, 1.04), e, t, limb);
    }
  }
}

function pushCylinderY(
  b: AnimGeoBuilder,
  cx: number,
  y0: number,
  cz: number,
  rBot: number,
  rTop: number,
  h: number,
  c: RGB,
  seg = 8,
  e = 0,
  t = 0,
  limb: readonly [number, number, number] = [0, 0, 0]
): void {
  const y1 = y0 + h;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const p0: V3 = [cx + Math.cos(a0) * rBot, y0, cz + Math.sin(a0) * rBot];
    const p1: V3 = [cx + Math.cos(a1) * rBot, y0, cz + Math.sin(a1) * rBot];
    const q0: V3 = [cx + Math.cos(a0) * rTop, y1, cz + Math.sin(a0) * rTop];
    const q1: V3 = [cx + Math.cos(a1) * rTop, y1, cz + Math.sin(a1) * rTop];
    pushQuad(b, p0, q0, q1, p1, i % 2 === 0 ? c : shade(c, 0.9), e, t, limb);
    if (rTop > 0.001) pushTri(b, [cx, y1, cz], q1, q0, shade(c, 1.04), e, t, limb);
    if (rBot > 0.001) pushTri(b, [cx, y0, cz], p0, p1, shade(c, 0.78), e, t, limb);
  }
}

function finalizeGeo(b: AnimGeoBuilder): THREE.BufferGeometry {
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
/* Machinery Geometry Builders                                                                */
/* ========================================================================================== */

/**
 * Slewing tower crane upper assembly at reference jib length `JIB_REF_LEN = 0.85` along `+Z`.
 * Origin `(0, 0, 0)` rests directly on top of the static vertical mast (`cr.wx, cr.wy, cr.wz`).
 */
function buildCraneJibGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const yellow = rgb('#f2f2f2'); // multiplied by per-instance safety yellow/amber `instanceColor` (`t: 1`)
  const yellowDark = rgb('#c8c8c8');
  const steelDark = rgb('#323842');
  const cableGrey = rgb('#4a535e');
  const cabGlass = rgb('#2b4054');
  const cabLamp = rgb('#ffd880');
  const concLight = rgb('#c6c0b2');
  const concMid = rgb('#ada799');
  const safetyRed = rgb('#dc3528');

  // 1. Slewing ring / turntable collar on top of static mast
  pushCylinderY(b, 0, -0.006, 0, 0.028, 0.028, 0.018, steelDark, 8);
  pushBox(b, 0, 0.008, 0, 0.044, 0.012, 0.056, yellow, { t: 1 });

  // 2. Operator cab mounted cleanly on +X side of turntable with warm night interior lamp
  pushBox(b, 0.036, -0.022, 0.024, 0.034, 0.048, 0.048, yellow, { t: 1 });
  // Wrap-around cab windows (emissive warm interior at night, strictly gated by `aInstLit`)
  pushBox(b, 0.037, -0.010, 0.034, 0.036, 0.024, 0.032, cabGlass, { e: 0.92, top: cabLamp });
  // Cab roof cap
  pushBox(b, 0.036, 0.026, 0.024, 0.038, 0.006, 0.052, shade(steelDark, 1.15));

  // 3. A-frame cathead pinnacle tower centered above slewing ring
  const apex: V3 = [0, 0.104, 0];
  const baseCorners: V3[] = [
    [-0.018, 0.016, -0.020],
    [0.018, 0.016, -0.020],
    [0.018, 0.016, 0.022],
    [-0.018, 0.016, 0.022],
  ];
  for (let i = 0; i < 4; i++) {
    pushStrut(b, baseCorners[i], apex, 0.0048, 0.0036, yellow, 4, 0, 1);
  }
  pushBox(b, 0, 0.098, 0, 0.014, 0.010, 0.014, safetyRed);

  // 4. Forward triangulated lattice jib boom along +Z (`0.0 -> JIB_REF_LEN`)
  const jibZ0 = 0.012;
  const jibZ1 = JIB_REF_LEN;
  const halfW = 0.018;
  const botY = 0.012;
  const topY = 0.046;
  // Two lower trolley-rail chords + one upper apex chord
  pushStrut(b, [-halfW, botY, jibZ0], [-halfW, botY, jibZ1], 0.0040, 0.0032, yellow, 4, 0, 1);
  pushStrut(b, [halfW, botY, jibZ0], [halfW, botY, jibZ1], 0.0040, 0.0032, yellow, 4, 0, 1);
  pushStrut(b, [0, topY, jibZ0 + 0.008], [0, topY - 0.008, jibZ1 - 0.015], 0.0044, 0.0030, yellow, 4, 0, 1);

  // Diagonal lattice bracing along 8 bays
  const bays = 8;
  for (let i = 0; i < bays; i++) {
    const za = jibZ0 + (i / bays) * (jibZ1 - jibZ0);
    const zb = jibZ0 + ((i + 1) / bays) * (jibZ1 - jibZ0);
    const ta = topY - (i / bays) * 0.008;
    const tb = topY - ((i + 1) / bays) * 0.008;
    // Bottom cross tie
    pushStrut(b, [-halfW, botY, zb], [halfW, botY, zb], 0.0026, 0.0026, yellowDark, 4, 0, 1);
    // Alternating diagonal web struts on both left and right truss faces
    if (i % 2 === 0) {
      pushStrut(b, [-halfW, botY, za], [0, tb, zb], 0.0026, 0.0026, yellowDark, 4, 0, 1);
      pushStrut(b, [halfW, botY, za], [0, tb, zb], 0.0026, 0.0026, yellowDark, 4, 0, 1);
    } else {
      pushStrut(b, [0, ta, za], [-halfW, botY, zb], 0.0026, 0.0026, yellowDark, 4, 0, 1);
      pushStrut(b, [0, ta, za], [halfW, botY, zb], 0.0026, 0.0026, yellowDark, 4, 0, 1);
    }
  }
  // Nose tip cap
  pushBox(b, 0, botY - 0.003, jibZ1, halfW * 2.1, 0.022, 0.018, safetyRed);

  // 5. Rear counter-jib (`0.0 -> -0.24`) + concrete ballast counterweight slabs
  const cjEnd = -0.24;
  pushStrut(b, [-0.019, 0.014, -0.012], [-0.019, 0.014, cjEnd], 0.0044, 0.0040, yellow, 4, 0, 1);
  pushStrut(b, [0.019, 0.014, -0.012], [0.019, 0.014, cjEnd], 0.0044, 0.0040, yellow, 4, 0, 1);
  pushBox(b, 0, 0.010, -0.125, 0.040, 0.008, 0.225, steelDark);
  // Hoist winch drum housing behind pinnacle
  pushBox(b, 0, 0.018, -0.088, 0.034, 0.026, 0.044, shade(steelDark, 1.2));
  // 3 stacked chamfered concrete counterweight blocks
  pushBox(b, 0, 0.014, -0.165, 0.056, 0.044, 0.024, concLight);
  pushBox(b, 0, 0.014, -0.193, 0.056, 0.044, 0.024, concMid);
  pushBox(b, 0, 0.014, -0.221, 0.056, 0.044, 0.024, concLight);

  // 6. Steel stay cables / pendant tie-rods from pinnacle apex to jib & counter-jib
  pushStrut(b, [0, 0.100, 0.004], [0, topY - 0.004, jibZ1 * 0.48], 0.0020, 0.0020, cableGrey, 4);
  pushStrut(b, [0, 0.100, 0.004], [0, topY - 0.006, jibZ1 * 0.84], 0.0020, 0.0020, cableGrey, 4);
  pushStrut(b, [0, 0.100, -0.004], [-0.015, 0.024, cjEnd + 0.012], 0.0022, 0.0022, cableGrey, 4);
  pushStrut(b, [0, 0.100, -0.004], [0.015, 0.024, cjEnd + 0.012], 0.0022, 0.0022, cableGrey, 4);

  return finalizeGeo(b);
}

/**
 * Skyscraper luffing-jib crane slewing turret & tall A-frame gantry (`(0,0,0)` rests on static mast).
 * Separate from `buildLuffingBoomGeo()` so the lattice boom pitches smoothly up and down.
 */
function buildLuffingTurretGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const yellow = rgb('#f2f2f2');
  const steelDark = rgb('#323842');
  const cabGlass = rgb('#2b4054');
  const cabLamp = rgb('#ffd880');
  const concLight = rgb('#c6c0b2');
  const concMid = rgb('#ada799');
  const safetyRed = rgb('#dc3528');

  // Slewing collar & machinery turntable deck
  pushCylinderY(b, 0, -0.006, 0, 0.030, 0.030, 0.020, steelDark, 8);
  pushBox(b, 0, 0.010, -0.02, 0.050, 0.014, 0.11, yellow, { t: 1 });
  // Boom heel hinge lugs at +Z = 0.018, Y = 0.024
  pushBox(b, -0.018, 0.020, 0.018, 0.010, 0.020, 0.022, steelDark);
  pushBox(b, 0.018, 0.020, 0.018, 0.010, 0.020, 0.022, steelDark);

  // Side-mounted illuminated operator cab
  pushBox(b, 0.039, -0.018, 0.022, 0.034, 0.048, 0.048, yellow, { t: 1 });
  pushBox(b, 0.040, -0.006, 0.032, 0.036, 0.024, 0.032, cabGlass, { e: 0.92, top: cabLamp });
  pushBox(b, 0.039, 0.030, 0.022, 0.038, 0.006, 0.052, shade(steelDark, 1.15));

  // Tall luffing A-frame gantry mast (apex at (0, 0.155, -0.015))
  const apex: V3 = [0, 0.155, -0.015];
  const legs: V3[] = [
    [-0.020, 0.018, -0.040],
    [0.020, 0.018, -0.040],
    [0.020, 0.018, 0.010],
    [-0.020, 0.018, 0.010],
  ];
  for (const l of legs) {
    pushStrut(b, l, apex, 0.0050, 0.0038, yellow, 4, 0, 1);
  }
  pushBox(b, 0, 0.152, -0.015, 0.018, 0.012, 0.018, safetyRed);

  // Rear luffing winch house + heavy counterweight deck
  pushBox(b, 0, 0.016, -0.115, 0.046, 0.010, 0.135, steelDark);
  pushBox(b, 0, 0.026, -0.088, 0.040, 0.032, 0.048, shade(steelDark, 1.22));
  pushBox(b, 0, 0.022, -0.145, 0.062, 0.048, 0.028, concLight);
  pushBox(b, 0, 0.022, -0.178, 0.062, 0.048, 0.028, concMid);

  // Fixed rear gantry backstay tie-rods
  pushStrut(b, [0, 0.152, -0.018], [-0.018, 0.030, -0.172], 0.0024, 0.0024, steelDark, 4);
  pushStrut(b, [0, 0.152, -0.018], [0.018, 0.030, -0.172], 0.0024, 0.0024, steelDark, 4);

  return finalizeGeo(b);
}

/** Pitching luffing lattice jib pivoted at boom heel `(0, 0, 0)` extending along `+Z` to `JIB_REF_LEN`. */
function buildLuffingBoomGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const yellow = rgb('#f2f2f2');
  const yellowDark = rgb('#c8c8c8');
  const safetyRed = rgb('#dc3528');
  const halfW = 0.017;
  const botY = -0.010;
  const topY = 0.026;
  const jibZ0 = 0.0;
  const jibZ1 = JIB_REF_LEN;

  pushStrut(b, [-halfW, botY, jibZ0], [-halfW, botY, jibZ1], 0.0042, 0.0034, yellow, 4, 0, 1);
  pushStrut(b, [halfW, botY, jibZ0], [halfW, botY, jibZ1], 0.0042, 0.0034, yellow, 4, 0, 1);
  pushStrut(b, [0, topY, jibZ0 + 0.006], [0, topY - 0.004, jibZ1 - 0.012], 0.0045, 0.0034, yellow, 4, 0, 1);

  const bays = 8;
  for (let i = 0; i < bays; i++) {
    const za = jibZ0 + (i / bays) * (jibZ1 - jibZ0);
    const zb = jibZ0 + ((i + 1) / bays) * (jibZ1 - jibZ0);
    const ta = topY - (i / bays) * 0.004;
    const tb = topY - ((i + 1) / bays) * 0.004;
    pushStrut(b, [-halfW, botY, zb], [halfW, botY, zb], 0.0026, 0.0026, yellowDark, 4, 0, 1);
    if (i % 2 === 0) {
      pushStrut(b, [-halfW, botY, za], [0, tb, zb], 0.0026, 0.0026, yellowDark, 4, 0, 1);
      pushStrut(b, [halfW, botY, za], [0, tb, zb], 0.0026, 0.0026, yellowDark, 4, 0, 1);
    } else {
      pushStrut(b, [0, ta, za], [-halfW, botY, zb], 0.0026, 0.0026, yellowDark, 4, 0, 1);
      pushStrut(b, [0, ta, za], [halfW, botY, zb], 0.0026, 0.0026, yellowDark, 4, 0, 1);
    }
  }
  // Red head sheave tip + bridle anchor crossbar
  pushBox(b, 0, 0.004, jibZ1, halfW * 2.2, 0.026, 0.022, safetyRed);

  return finalizeGeo(b);
}

/** Framed tinted glass curtain-wall panel hoisted during skyscraper cladding & finishing stages. */
function buildGlassPanelGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const yellow = rgb('#f2be1a');
  const dark = rgb('#262b33');
  const wire = rgb('#4a535e');
  const frameCol = rgb('#c2cbd4');
  const glassCol = rgb('#6bc2e8');

  // Hook block + slings
  pushBox(b, 0, -0.014, 0, 0.020, 0.014, 0.014, yellow);
  pushBox(b, 0, -0.010, 0, 0.021, 0.004, 0.015, dark);
  pushBox(b, 0, -0.026, 0, 0.007, 0.012, 0.007, dark);
  pushStrut(b, [0, -0.025, 0], [0, -0.056, -0.048], 0.0016, 0.0016, wire, 4);
  pushStrut(b, [0, -0.025, 0], [0, -0.056, 0.048], 0.0016, 0.0016, wire, 4);

  // Aluminum spreader bar + framed curtain-wall unit (`0.12` wide x `0.11` tall)
  pushBox(b, 0, -0.058, 0, 0.014, 0.007, 0.118, frameCol);
  pushBox(b, 0, -0.168, 0, 0.010, 0.110, 0.112, glassCol, { t: 1 });
  pushBox(b, 0, -0.172, 0, 0.014, 0.006, 0.118, frameCol);
  pushBox(b, 0, -0.115, -0.056, 0.014, 0.112, 0.007, frameCol);
  pushBox(b, 0, -0.115, 0.056, 0.014, 0.112, 0.007, frameCol);

  return finalizeGeo(b);
}

/** Red steel trolley carriage gliding along the underside of the rotating crane jib. */
function buildTrolleyGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const red = rgb('#d93829');
  const steel = rgb('#2e343d');
  // Main carriage frame hugging the two bottom jib chords
  pushBox(b, 0, -0.006, 0, 0.044, 0.014, 0.048, red);
  // 4 guide rollers gripping jib rails
  pushBox(b, -0.022, 0.004, -0.016, 0.008, 0.009, 0.010, steel);
  pushBox(b, 0.022, 0.004, -0.016, 0.008, 0.009, 0.010, steel);
  pushBox(b, -0.022, 0.004, 0.016, 0.008, 0.009, 0.010, steel);
  pushBox(b, 0.022, 0.004, 0.016, 0.008, 0.009, 0.010, steel);
  // Lower cable pulley sheave
  pushBox(b, 0, -0.014, 0, 0.016, 0.010, 0.020, steel);
  return finalizeGeo(b);
}

/** Unit-length vertical hoist steel wire anchored at `y = 0` extending down to `y = -1.0`. */
function buildCableGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const wire = rgb('#353c46');
  // Twin thin parallel hoist lines for authentic block-and-tackle look
  pushStrut(b, [-0.0032, 0, 0], [-0.0032, -1.0, 0], 0.0018, 0.0018, wire, 4);
  pushStrut(b, [0.0032, 0, 0], [0.0032, -1.0, 0], 0.0018, 0.0018, wire, 4);
  return finalizeGeo(b);
}

/** Crane hook block (yellow-and-black hazard stripes) + twin rigging slings + slung structural beam. */
function buildPayloadGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const yellow = rgb('#f2be1a');
  const dark = rgb('#262b33');
  const wire = rgb('#4a535e');
  const beamBase = rgb('#f2f2f2'); // tinted via `instanceColor` (`t: 1`)

  // Striped hook sheave block at top (`y = 0` connects cleanly to bottom of cable)
  pushBox(b, 0, -0.014, 0, 0.020, 0.014, 0.014, yellow);
  pushBox(b, 0, -0.010, 0, 0.021, 0.004, 0.015, dark);
  // Steel J-hook
  pushBox(b, 0, -0.026, 0, 0.007, 0.012, 0.007, dark);
  pushBox(b, 0, -0.028, 0.005, 0.007, 0.005, 0.012, dark);

  // Twin angled steel rigging slings down to the structural girder
  pushStrut(b, [0, -0.025, 0], [0, -0.058, -0.056], 0.0016, 0.0016, wire, 4);
  pushStrut(b, [0, -0.025, 0], [0, -0.058, 0.056], 0.0016, 0.0016, wire, 4);

  // Slung I-beam / precast girder / timber truss bundle along local Z (`t: 1`)
  // Top flange, web, bottom flange for crisp I-beam silhouette
  pushBox(b, 0, -0.062, 0, 0.024, 0.005, 0.165, beamBase, { t: 1 });
  pushBox(b, 0, -0.074, 0, 0.010, 0.012, 0.162, shade(beamBase, 0.85), { t: 1 });
  pushBox(b, 0, -0.079, 0, 0.024, 0.005, 0.165, beamBase, { t: 1 });

  return finalizeGeo(b);
}

/** Exterior yellow/orange caged rack-and-pinion construction hoist riding along the static mast. */
function buildHoistCageGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const orange = rgb('#ec7c1a');
  const yellow = rgb('#f0bd20');
  const darkCage = rgb('#3a424d');
  const floorDeck = rgb('#5b626c');
  const bulb = rgb('#ffe18c');

  // Steel floor platform + underside drive motor box
  pushBox(b, 0, 0, 0, 0.060, 0.008, 0.076, floorDeck);
  pushBox(b, 0, -0.010, -0.010, 0.036, 0.010, 0.030, darkCage);

  // 4 corner cage frame posts + safety roof frame
  const hx = 0.027, hz = 0.035, h = 0.066;
  for (const sx of [-hx, hx]) {
    for (const sz of [-hz, hz]) {
      pushBox(b, sx, 0.008, sz, 0.006, h, 0.006, orange);
    }
  }
  // Mid kick-plate / lower cage panels (safety yellow/orange)
  pushBox(b, 0, 0.008, hz, 0.056, 0.026, 0.004, orange);
  pushBox(b, 0, 0.008, -hz, 0.056, 0.026, 0.004, orange);
  pushBox(b, hx, 0.008, 0, 0.004, 0.026, 0.070, yellow);
  pushBox(b, -hx, 0.008, 0, 0.004, 0.026, 0.070, yellow);

  // Upper mesh wire-frame horizontal rails
  pushBox(b, 0, 0.050, hz, 0.056, 0.004, 0.004, darkCage);
  pushBox(b, 0, 0.050, -hz, 0.056, 0.004, 0.004, darkCage);
  pushBox(b, hx, 0.050, 0, 0.004, 0.004, 0.070, darkCage);
  pushBox(b, -hx, 0.050, 0, 0.004, 0.004, 0.070, darkCage);

  // Roof deck + safety guard rail + warm interior work light (`e: 0.85`, gated by `aInstLit`)
  pushBox(b, 0, 0.074, 0, 0.062, 0.006, 0.078, yellow);
  pushBox(b, 0, 0.064, 0, 0.016, 0.008, 0.016, bulb, { e: 0.88 });

  // Guide-roller mast clamp gripping the static rail behind the cage
  pushBox(b, 0, 0.020, -hz - 0.008, 0.024, 0.044, 0.014, darkCage);

  return finalizeGeo(b);
}

/**
 * Compact wheeled concrete mixer:
 *  - Stationary frame, wheels, axle & orange motor housing (`aLimb = [0, 0, 0]`)
 *  - Tilted mixing drum with protruding axial fins (`aLimb = [1, MIXER_DRUM_PIVOT_Y, MIXER_DRUM_PIVOT_Z]`)
 *    spinning continuously around its tilted axis via `aSwing` in the vertex shader!
 */
function buildMixerGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const frameSteel = rgb('#353c45');
  const tire = rgb('#24272c');
  const rim = rgb('#c2c7ce');
  const motorOrange = rgb('#e55d1c');
  const drumYellow = rgb('#f2a51a');
  const drumStripe = rgb('#d96818');
  const concreteLip = rgb('#c8c2b4');

  // 1. Stationary wheeled frame & motor box
  pushBox(b, 0, 0.014, -0.012, 0.054, 0.007, 0.062, frameSteel);
  // Twin wheels on left/right sides
  pushStrut(b, [-0.032, 0.014, -0.010], [-0.024, 0.014, -0.010], 0.014, 0.014, tire, 8, 0, 0, [0, 0, 0], true);
  pushStrut(b, [0.024, 0.014, -0.010], [0.032, 0.014, -0.010], 0.014, 0.014, tire, 8, 0, 0, [0, 0, 0], true);
  pushStrut(b, [-0.033, 0.014, -0.010], [-0.032, 0.014, -0.010], 0.006, 0.006, rim, 6, 0, 0, [0, 0, 0], true);
  pushStrut(b, [0.032, 0.014, -0.010], [0.033, 0.014, -0.010], 0.006, 0.006, rim, 6, 0, 0, [0, 0, 0], true);
  // Front stabilizer leg & tow bar
  pushBox(b, 0, 0.002, 0.022, 0.026, 0.014, 0.008, frameSteel);
  pushStrut(b, [0, 0.016, 0.020], [0, 0.020, 0.050], 0.003, 0.003, frameSteel, 4);
  // Rear U-yoke & motor housing
  pushBox(b, 0, 0.021, -0.028, 0.036, 0.028, 0.026, motorOrange);
  pushStrut(b, [-0.024, 0.018, -0.006], [-0.024, 0.044, -0.004], 0.0035, 0.0035, frameSteel, 4);
  pushStrut(b, [0.024, 0.018, -0.006], [0.024, 0.044, -0.004], 0.0035, 0.0035, frameSteel, 4);

  // 2. Spinning tilted drum aligned along unit axis `(0, 0.52002, 0.85415)` centered at `(0, MIXER_DRUM_PIVOT_Y, MIXER_DRUM_PIVOT_Z)`
  const drumLimb = [1, MIXER_DRUM_PIVOT_Y, MIXER_DRUM_PIVOT_Z] as const;
  const ay = 0.52002;
  const az = 0.85415;
  const ptAlong = (s: number): V3 => [0, MIXER_DRUM_PIVOT_Y + ay * s, MIXER_DRUM_PIVOT_Z + az * s];

  // Lower cone (back -> belly)
  pushStrut(b, ptAlong(-0.026), ptAlong(0.004), 0.014, 0.026, drumYellow, 8, 0, 0, drumLimb, true);
  // Upper tapered barrel (belly -> mouth)
  pushStrut(b, ptAlong(0.004), ptAlong(0.034), 0.026, 0.016, drumYellow, 8, 0, 0, drumLimb, false);
  // Concrete-dusted rim collar at mouth
  pushStrut(b, ptAlong(0.032), ptAlong(0.038), 0.016, 0.014, concreteLip, 8, 0, 0, drumLimb, true);

  // 4 contrasting axial ribs on the drum exterior so rotation reads crisply at isometric zoom!
  const ny1 = az, nz1 = -ay; // unit vector perpendicular to drum axis in YZ plane
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const rx = ca;
    const ry = sa * ny1;
    const rz = sa * nz1;
    const pA: V3 = [rx * 0.026, MIXER_DRUM_PIVOT_Y + ay * -0.006 + ry * 0.026, MIXER_DRUM_PIVOT_Z + az * -0.006 + rz * 0.026];
    const pB: V3 = [rx * 0.021, MIXER_DRUM_PIVOT_Y + ay * 0.024 + ry * 0.021, MIXER_DRUM_PIVOT_Z + az * 0.024 + rz * 0.021];
    pushStrut(b, pA, pB, 0.0038, 0.0034, drumStripe, 4, 0, 0, drumLimb);
  }

  return finalizeGeo(b);
}

/**
 * Yellow tracked mini-excavator with 4 hierarchical articulation levels in 1 draw call:
 *  - `aLimb.x = 0`: stationary tracked undercarriage
 *  - `aLimb.x = 2`: swiveling upper cab & counterweight
 *  - `aLimb.x = 3`: main articulated boom arm
 *  - `aLimb.x = 4`: dipper stick & toothed digging bucket
 */
function buildExcavatorGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const track = rgb('#282d35');
  const roller = rgb('#4a525d');
  const catYellow = rgb('#efb218');
  const catDark = rgb('#c98f10');
  const glass = rgb('#2b4054');
  const cabLamp = rgb('#ffdf88');
  const steelDark = rgb('#353c46');
  const dirt = rgb('#7f5f3e');

  const cabLimb = [2, 0, 0] as const;
  const boomLimb = [3, EXC_BOOM_Y, EXC_BOOM_Z] as const;
  const stickLimb = [4, EXC_STICK_Y, EXC_STICK_Z] as const;

  // 1. Stationary tracked undercarriage (`aLimb.x = 0`)
  pushBox(b, -0.032, 0.002, 0, 0.018, 0.020, 0.092, track);
  pushBox(b, 0.032, 0.002, 0, 0.018, 0.020, 0.092, track);
  pushBox(b, -0.032, 0.007, 0, 0.020, 0.009, 0.072, roller);
  pushBox(b, 0.032, 0.007, 0, 0.020, 0.009, 0.072, roller);
  pushBox(b, 0, 0.010, 0, 0.050, 0.012, 0.052, steelDark);
  // Front dozer stabilizing blade
  pushBox(b, 0, 0.003, 0.056, 0.078, 0.014, 0.008, catDark);

  // 2. Swiveling upper house & operator cab (`aLimb.x = 2`)
  // Turntable deck + rear engine hood & counterweight
  pushBox(b, 0, 0.023, -0.008, 0.068, 0.024, 0.076, catYellow, { limb: cabLimb });
  pushBox(b, 0, 0.025, -0.044, 0.064, 0.020, 0.016, steelDark, { limb: cabLimb });
  // Exhaust stack
  pushCylinderY(b, -0.020, 0.047, -0.028, 0.0035, 0.0035, 0.020, steelDark, 6, 0, 0, cabLimb);
  // Operator cab (offset slightly to -X side to leave room for boom hinge on centerline/+X)
  pushBox(b, -0.010, 0.047, 0.004, 0.040, 0.036, 0.044, catYellow, { limb: cabLimb });
  // Wrap-around cab glass (warm interior glow at night gated by `aInstLit`)
  pushBox(b, -0.010, 0.054, 0.007, 0.042, 0.021, 0.040, glass, { e: 0.85, top: cabLamp, limb: cabLimb });
  // Cab roof + orange beacon cap
  pushBox(b, -0.010, 0.083, 0.004, 0.044, 0.006, 0.048, catDark, { limb: cabLimb });
  pushBox(b, -0.010, 0.089, -0.004, 0.008, 0.007, 0.008, rgb('#f59e0b'), { e: 1.35, limb: cabLimb });

  // 3. Articulated main boom (`aLimb.x = 3`) from hinge `(0, EXC_BOOM_Y, EXC_BOOM_Z)` to knuckle `(0, EXC_STICK_Y, EXC_STICK_Z)`
  pushStrut(b, [0.014, EXC_BOOM_Y, EXC_BOOM_Z], [0.014, EXC_STICK_Y, EXC_STICK_Z], 0.009, 0.0075, catYellow, 4, 0, 0, boomLimb, true);
  // Hydraulic lift cylinder underneath boom
  pushStrut(b, [0.014, EXC_BOOM_Y - 0.008, EXC_BOOM_Z + 0.008], [0.014, (EXC_BOOM_Y + EXC_STICK_Y) * 0.52, (EXC_BOOM_Z + EXC_STICK_Z) * 0.56], 0.0042, 0.0032, steelDark, 4, 0, 0, boomLimb);

  // 4. Articulated dipper stick & toothed digging bucket (`aLimb.x = 4`)
  const bucketY = 0.034;
  const bucketZ = 0.106;
  pushStrut(b, [0.014, EXC_STICK_Y, EXC_STICK_Z], [0.014, bucketY, bucketZ], 0.0072, 0.0058, catYellow, 4, 0, 0, stickLimb, true);
  // Hydraulic crowd cylinder on top of stick
  pushStrut(b, [0.014, EXC_STICK_Y + 0.008, EXC_STICK_Z - 0.008], [0.014, (EXC_STICK_Y + bucketY) * 0.52, (EXC_STICK_Z + bucketZ) * 0.50], 0.0036, 0.0028, steelDark, 4, 0, 0, stickLimb);
  // Toothed steel scoop bucket + heaped soil
  pushBox(b, 0.014, bucketY - 0.016, bucketZ + 0.006, 0.028, 0.022, 0.026, steelDark, { limb: stickLimb });
  pushBox(b, 0.014, bucketY - 0.008, bucketZ + 0.002, 0.022, 0.010, 0.018, dirt, { limb: stickLimb });
  // Bucket digging teeth
  for (const tx of [-0.008, 0.0, 0.008]) {
    pushBox(b, 0.014 + tx, bucketY - 0.018, bucketZ - 0.009, 0.004, 0.004, 0.008, roller, { limb: stickLimb });
  }

  return finalizeGeo(b);
}

/* ========================================================================================== */
/* Shared Instanced Material & Depth Material (`aInstLit`, `aLimb`, `aSwing`, `aEmis`, `aTint`)*/
/* ========================================================================================== */

const ARTICULATION_GLSL_HELPERS = /* glsl */ `
vec3 caRotX(vec3 v, float ang) {
  float c = cos(ang);
  float s = sin(ang);
  return vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
}
vec3 caRotY(vec3 v, float ang) {
  float c = cos(ang);
  float s = sin(ang);
  return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
}
vec3 caRotAxis(vec3 v, vec3 k, float ang) {
  float c = cos(ang);
  float s = sin(ang);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}
`;

const ARTICULATION_NORMAL_GLSL = /* glsl */ `
if (aLimb.x > 0.5) {
  if (aLimb.x < 1.5) {
    objectNormal = caRotAxis(objectNormal, vec3(0.0, 0.52002, 0.85415), aSwing);
  } else {
    float excCabYaw = sin(aSwing) * 0.62;
    float excBoomPitch = 0.24 * cos(aSwing * 2.0) - 0.08;
    float excStickCurl = 0.42 * sin(aSwing * 2.0 + 0.45);
    if (aLimb.x > 3.5) objectNormal = caRotX(objectNormal, excStickCurl);
    if (aLimb.x > 2.5) objectNormal = caRotX(objectNormal, excBoomPitch);
    objectNormal = caRotY(objectNormal, excCabYaw);
  }
}
`;

const ARTICULATION_POS_GLSL = /* glsl */ `
if (aLimb.x > 0.5) {
  if (aLimb.x < 1.5) {
    vec3 pv = vec3(0.0, aLimb.y, aLimb.z);
    transformed = pv + caRotAxis(transformed - pv, vec3(0.0, 0.52002, 0.85415), aSwing);
  } else {
    float excCabYaw = sin(aSwing) * 0.62;
    float excBoomPitch = 0.24 * cos(aSwing * 2.0) - 0.08;
    float excStickCurl = 0.42 * sin(aSwing * 2.0 + 0.45);
    if (aLimb.x > 3.5) {
      vec3 sp = vec3(0.0, ${EXC_STICK_Y.toFixed(4)}, ${EXC_STICK_Z.toFixed(4)});
      transformed = sp + caRotX(transformed - sp, excStickCurl);
    }
    if (aLimb.x > 2.5) {
      vec3 bp = vec3(0.0, ${EXC_BOOM_Y.toFixed(4)}, ${EXC_BOOM_Z.toFixed(4)});
      transformed = bp + caRotX(transformed - bp, excBoomPitch);
    }
    transformed = caRotY(transformed, excCabYaw);
  }
}
`;

function createConstructionMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.56,
    metalness: 0.24,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = getNightUniform();
    shader.uniforms.uTime = getTimeUniform();
    shader.uniforms.uWindowGlow = { value: new THREE.Color('#ffd480') };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aEmis;
attribute float aTint;
attribute vec3 aLimb;
attribute float aSwing;
attribute float aInstLit;
varying float vEmis;
varying float vInstLit;
${ARTICULATION_GLSL_HELPERS}`
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
${ARTICULATION_NORMAL_GLSL}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vEmis = aEmis;
vInstLit = aInstLit;
${ARTICULATION_POS_GLSL}`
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
        `#include <common>
uniform float uNight;
uniform float uTime;
uniform vec3 uWindowGlow;
varying float vEmis;
varying float vInstLit;`
      )
      .replace(
        'vec3 totalEmissiveRadiance = emissive;',
        `float cNightOn = smoothstep(0.0, 0.30, uNight) * step(0.5, vInstLit);
vec3 cEmisOut = vec3(0.0);
if (vEmis > 0.01 && vEmis <= 1.05) {
  cEmisOut = uWindowGlow * (vEmis * cNightOn * 2.1);
} else if (vEmis > 1.05) {
  cEmisOut = vColor.rgb * ((vEmis - 1.0) * cNightOn * 1.85);
}
vec3 totalEmissiveRadiance = emissive + cEmisOut;`
      );
    patchSideShade(shader);
  };
  mat.customProgramCacheKey = () => 'iso-construction-machinery-v1-side';
  return mat;
}

function createConstructionDepthMaterial(): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 aLimb;
attribute float aSwing;
${ARTICULATION_GLSL_HELPERS}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
${ARTICULATION_POS_GLSL}`
      );
  };
  mat.customProgramCacheKey = () => 'iso-construction-machinery-depth-v1';
  return mat;
}

/* ========================================================================================== */
/* Billboard Particle Batch (Dust Puffs, Welding Sparks, Celebratory Unveil Glints)           */
/* ========================================================================================== */

const PARTICLE_KIND = { dust: 0, spark: 1, glint: 2 } as const;

const PARTICLE_VERT = /* glsl */ `
attribute vec3 aCenter;
attribute vec4 aParam;   // sizeX, sizeY, alpha, kind + seed
attribute vec3 aColor;
varying vec2 vUv;
varying vec4 vParam;
varying vec3 vColor;
void main() {
  vUv = position.xy;
  vParam = aParam;
  vColor = aColor;
  vec4 mv = viewMatrix * vec4(aCenter, 1.0);
  mv.xy += position.xy * aParam.xy;
  gl_Position = projectionMatrix * mv;
}`;

const PARTICLE_FRAG = /* glsl */ `
varying vec2 vUv;
varying vec4 vParam;
varying vec3 vColor;
void main() {
  float kind = floor(vParam.w);
  vec2 uv = vUv;
  float d = length(uv);
  float a = 0.0;
  if (kind < 0.5) {
    // Soft billowing dust puff
    a = 1.0 - smoothstep(0.12, 1.0, d);
    a *= a;
  } else if (kind < 1.5) {
    // Hot arc-welding spark dot
    a = 1.0 - smoothstep(0.22, 1.0, d);
  } else {
    // Celebratory 4-point completion glint
    float core = 1.0 - smoothstep(0.0, 0.42, d);
    float rayX = (1.0 - smoothstep(0.0, 0.18, abs(uv.y))) * (1.0 - smoothstep(0.0, 1.0, abs(uv.x)));
    float rayY = (1.0 - smoothstep(0.0, 0.18, abs(uv.x))) * (1.0 - smoothstep(0.0, 1.0, abs(uv.y)));
    a = clamp(core + (rayX + rayY) * 0.72, 0.0, 1.0);
  }
  gl_FragColor = vec4(vColor, a * vParam.z);
  if (gl_FragColor.a < 0.004) discard;
}`;

class ConstructionParticleBatch {
  public readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly center: THREE.InstancedBufferAttribute;
  private readonly param: THREE.InstancedBufferAttribute;
  private readonly color: THREE.InstancedBufferAttribute;
  private readonly mat: THREE.ShaderMaterial;
  public count = 0;

  constructor(
    parent: THREE.Object3D,
    name: string,
    private readonly cap: number,
    blending: THREE.Blending,
    renderOrder: number
  ) {
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.center = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.param = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aCenter', this.center);
    this.geo.setAttribute('aParam', this.param);
    this.geo.setAttribute('aColor', this.color);
    this.geo.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = renderOrder;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  public begin(): void {
    this.count = 0;
  }

  public add(
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    alpha: number,
    kind: number,
    seed: number,
    r: number,
    g: number,
    b: number
  ): void {
    if (this.count >= this.cap || alpha <= 0.003) return;
    const i = this.count++;
    const c = this.center.array as Float32Array;
    const p = this.param.array as Float32Array;
    const k = this.color.array as Float32Array;
    c[i * 3] = x;
    c[i * 3 + 1] = y;
    c[i * 3 + 2] = z;
    p[i * 4] = sx;
    p[i * 4 + 1] = sy;
    p[i * 4 + 2] = alpha > 1 ? 1 : alpha;
    p[i * 4 + 3] = kind + Math.min(0.099, seed * 0.1);
    k[i * 3] = r;
    k[i * 3 + 1] = g;
    k[i * 3 + 2] = b;
  }

  public commit(): void {
    const n = this.count;
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      markUsedRange(this.center, n);
      markUsedRange(this.param, n);
      markUsedRange(this.color, n);
    }
  }

  public hide(): void {
    this.count = 0;
    this.geo.instanceCount = 0;
    this.mesh.visible = false;
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}

/* ========================================================================================== */
/* Instanced Machinery Pool & Site Caching                                                    */
/* ========================================================================================== */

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
  parent: THREE.Object3D,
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

interface CachedSite {
  tx: number;
  ty: number;
  structure: StructureType;
  w: number;
  h: number;
  level: number;
  density: number;
  progress: number;
  rot: number;
  y0: number;
  lit: number;
  seed: number;
  layout: ConstructionSiteLayout;
}

interface CompletionBurst {
  cx: number;
  cz: number;
  y0: number;
  hu: number;
  hv: number;
  targetH: number;
  age: number;
  startTimeSec: number;
  duration: number;
  seed: number;
  justSpawned: boolean;
}

function isSiteLit(t: Tile): number {
  const unpowered = t.missingUtility === 'power' || t.missingUtility === 'road' || t.powered === false;
  if (unpowered || isAbandonedLook(t)) return 0;
  return 1;
}

function smoothstep01(x: number): number {
  const c = x < 0 ? 0 : x > 1 ? 1 : x;
  return c * c * (3 - 2 * c);
}

function fract(x: number): number {
  return x - Math.floor(x);
}

/* ========================================================================================== */
/* ConstructionAnim3D                                                                         */
/* ========================================================================================== */

export class ConstructionAnim3D {
  private readonly group = new THREE.Group();
  private readonly mat = createConstructionMaterial();
  private readonly depthMat = createConstructionDepthMaterial();

  private readonly craneJibPool: InstPool;
  private readonly luffingTurretPool: InstPool;
  private readonly luffingBoomPool: InstPool;
  private readonly trolleyPool: InstPool;
  private readonly cablePool: InstPool;
  private readonly payloadPool: InstPool;
  private readonly glassPanelPool: InstPool;
  private readonly hoistCagePool: InstPool;
  private readonly mixerPool: InstPool;
  private readonly excavatorPool: InstPool;
  private readonly dustBatch: ConstructionParticleBatch;
  private readonly sparkBatch: ConstructionParticleBatch;

  private sites: CachedSite[] = [];
  private completionBursts: CompletionBurst[] = [];
  private scannedVersion = -1;
  private scannedTiles: unknown = null;
  private lastScanSec = -Infinity;
  private disposed = false;

  // Pre-allocated math & scratch storage (zero per-frame heap allocations)
  private readonly _mat = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _scale = new THREE.Vector3();
  private readonly _col = new THREE.Color();
  private readonly _down = new THREE.Vector3(0, -1, 0);
  private readonly _dir = new THREE.Vector3();
  private readonly _workerSiteIdx: number[] = [];
  private readonly _workerSiteDist2: number[] = [];

  // Telemetry getters for tests and debugging
  private _lastCraneCount = 0;
  private _lastLuffingCraneCount = 0;
  private _lastGlassPayloadCount = 0;
  private _lastHoistCount = 0;
  private _lastMixerCount = 0;
  private _lastExcavatorCount = 0;
  private _lastWorkerCount = 0;
  private _lastDustCount = 0;
  private _lastSparkCount = 0;
  private _lastBurstCount = 0;

  constructor(parent: THREE.Group) {
    this.group.name = 'construction-anim-3d';
    parent.add(this.group);

    this.craneJibPool = createInstPool(
      this.group,
      'dyn-crane-jibs',
      buildCraneJibGeo(),
      this.mat,
      this.depthMat,
      CONSTRUCTION_ANIM_CFG.craneCap
    );
    this.luffingTurretPool = createInstPool(
      this.group,
      'dyn-luffing-turrets',
      buildLuffingTurretGeo(),
      this.mat,
      this.depthMat,
      CONSTRUCTION_ANIM_CFG.craneCap
    );
    this.luffingBoomPool = createInstPool(
      this.group,
      'dyn-luffing-booms',
      buildLuffingBoomGeo(),
      this.mat,
      this.depthMat,
      CONSTRUCTION_ANIM_CFG.craneCap
    );
    this.trolleyPool = createInstPool(
      this.group,
      'dyn-crane-trolleys',
      buildTrolleyGeo(),
      this.mat,
      this.depthMat,
      CONSTRUCTION_ANIM_CFG.craneCap
    );
    this.cablePool = createInstPool(
      this.group,
      'dyn-crane-cables',
      buildCableGeo(),
      this.mat,
      this.depthMat,
      CONSTRUCTION_ANIM_CFG.craneCap * 2
    );
    this.payloadPool = createInstPool(
      this.group,
      'dyn-crane-payloads',
      buildPayloadGeo(),
      this.mat,
      this.depthMat,
      CONSTRUCTION_ANIM_CFG.craneCap
    );
    this.glassPanelPool = createInstPool(
      this.group,
      'dyn-crane-glass-panels',
      buildGlassPanelGeo(),
      this.mat,
      this.depthMat,
      CONSTRUCTION_ANIM_CFG.craneCap
    );
    this.hoistCagePool = createInstPool(
      this.group,
      'dyn-hoist-cages',
      buildHoistCageGeo(),
      this.mat,
      this.depthMat,
      CONSTRUCTION_ANIM_CFG.hoistCap
    );
    this.mixerPool = createInstPool(
      this.group,
      'dyn-concrete-mixers',
      buildMixerGeo(),
      this.mat,
      this.depthMat,
      CONSTRUCTION_ANIM_CFG.mixerCap
    );
    this.excavatorPool = createInstPool(
      this.group,
      'dyn-excavators',
      buildExcavatorGeo(),
      this.mat,
      this.depthMat,
      CONSTRUCTION_ANIM_CFG.excavatorCap
    );
    this.dustBatch = new ConstructionParticleBatch(
      this.group,
      'dyn-construction-dust',
      CONSTRUCTION_ANIM_CFG.dustCap,
      THREE.NormalBlending,
      6
    );
    this.sparkBatch = new ConstructionParticleBatch(
      this.group,
      'dyn-construction-sparks',
      CONSTRUCTION_ANIM_CFG.sparkCap,
      THREE.AdditiveBlending,
      7
    );
  }

  public get activeSiteCount(): number {
    return this.sites.length;
  }

  public get lastCraneCount(): number {
    return this._lastCraneCount;
  }

  public get lastLuffingCraneCount(): number {
    return this._lastLuffingCraneCount;
  }

  public get lastGlassPayloadCount(): number {
    return this._lastGlassPayloadCount;
  }

  public get lastHoistCount(): number {
    return this._lastHoistCount;
  }

  public get lastMixerCount(): number {
    return this._lastMixerCount;
  }

  public get lastExcavatorCount(): number {
    return this._lastExcavatorCount;
  }

  public get lastWorkerCount(): number {
    return this._lastWorkerCount;
  }

  public get lastDustCount(): number {
    return this._lastDustCount;
  }

  public get lastSparkCount(): number {
    return this._lastSparkCount;
  }

  public get lastBurstCount(): number {
    return this._lastBurstCount;
  }

  public invalidate(): void {
    this.scannedTiles = null;
    this.scannedVersion = -1;
    this.lastScanSec = -Infinity;
    this.sites.length = 0;
    this.completionBursts.length = 0;
  }

  private emitInstance(pool: InstPool, mat: THREE.Matrix4, colorHex: number, lit: number, swing: number): void {
    const idx = pool.count;
    if (idx >= pool.cap) return;
    pool.count = idx + 1;
    pool.mesh.setMatrixAt(idx, mat);
    pool.mesh.setColorAt(idx, this._col.setHex(colorHex));
    pool.litArr[idx] = lit;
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

  private hideAll(): void {
    for (const pool of [
      this.craneJibPool,
      this.luffingTurretPool,
      this.luffingBoomPool,
      this.trolleyPool,
      this.cablePool,
      this.payloadPool,
      this.glassPanelPool,
      this.hoistCagePool,
      this.mixerPool,
      this.excavatorPool,
    ]) {
      pool.count = 0;
      pool.mesh.count = 0;
      pool.mesh.visible = false;
    }
    this.dustBatch.hide();
    this.sparkBatch.hide();
    this._lastCraneCount = 0;
    this._lastLuffingCraneCount = 0;
    this._lastGlassPayloadCount = 0;
    this._lastHoistCount = 0;
    this._lastMixerCount = 0;
    this._lastExcavatorCount = 0;
    this._lastWorkerCount = 0;
    this._lastDustCount = 0;
    this._lastSparkCount = 0;
    this._lastBurstCount = 0;
  }

  /**
   * Check each cached site's live `buildProgress` on the same tile grid:
   *  - If it reached `>= 100` (with same structure), spawn a 1.5s completion unveil burst & remove site.
   *  - If bulldozed/changed, remove site.
   *  - If `buildProgress` or `lit` changed, update live without waiting for a full map rescan.
   */
  private syncLiveCachedSites(state: WorldState, timeSec: number): void {
    const tiles = state.tiles;
    for (let i = this.sites.length - 1; i >= 0; i--) {
      const s = this.sites[i];
      const t = tiles[s.ty]?.[s.tx];
      if (!t || t.structure !== s.structure || !isMultiTilePrimary(t)) {
        this.sites.splice(i, 1);
        continue;
      }
      if (t.buildProgress >= 100) {
        this.completionBursts.push({
          cx: s.layout.cx,
          cz: s.layout.cz,
          y0: s.layout.y0,
          hu: s.layout.hu,
          hv: s.layout.hv,
          targetH: s.layout.targetH,
          age: 0,
          startTimeSec: timeSec,
          duration: CONSTRUCTION_ANIM_CFG.burstDurationSec,
          seed: s.seed,
          justSpawned: true,
        });
        this.sites.splice(i, 1);
        continue;
      }
      s.lit = isSiteLit(t);
      if (Math.abs(t.buildProgress - s.progress) >= 0.5 || t.level !== s.level) {
        s.progress = t.buildProgress;
        s.level = t.level;
        s.layout = computeConstructionLayout(
          s.structure,
          s.w,
          s.h,
          s.level,
          s.density,
          s.progress,
          s.tx,
          s.ty,
          s.rot,
          s.y0
        );
      }
    }
  }

  private rescan(state: WorldState): void {
    const out: CachedSite[] = [];
    const tiles = state.tiles;
    const rows = tiles.length || MAP_SIZE;
    for (let y = 0; y < rows; y++) {
      const row = tiles[y];
      if (!row) continue;
      const cols = row.length;
      for (let x = 0; x < cols; x++) {
        const t = row[x];
        if (
          t.structure === 'none' ||
          t.buildProgress >= 100 ||
          !isMultiTilePrimary(t) ||
          isInstantConstructionStructure(t.structure)
        ) {
          continue;
        }
        const sz = getMultiTileSize(t);
        const density = t.zoneDensity || getStructureDensityTier(t.structure);
        const rot = resolveConstructionLotRot(tiles, t, x, y, sz.w, sz.h);
        const y0 = tileBaseY(t);
        const layout = computeConstructionLayout(
          t.structure,
          sz.w,
          sz.h,
          t.level,
          density,
          t.buildProgress,
          x,
          y,
          rot,
          y0
        );
        out.push({
          tx: x,
          ty: y,
          structure: t.structure,
          w: sz.w,
          h: sz.h,
          level: t.level,
          density,
          progress: t.buildProgress,
          rot,
          y0,
          lit: isSiteLit(t),
          seed: hash01(x, y, 509),
          layout,
        });
      }
    }
    this.sites = out;
  }

  private updateCrane(
    site: CachedSite,
    cr: CraneAnchorLayout,
    craneIdx: number,
    timeSec: number
  ): void {
    const layout = site.layout;
    const period = cr.craneKind === 'heavy' ? 17.5 : cr.craneKind === 'tower' ? 15.5 : 13.5;
    const u = fract(timeSec / period + cr.phaseOffset / (Math.PI * 2));

    const yawPickup = cr.baseYaw - cr.sweepArc * 0.5;
    const yawDrop = cr.baseYaw + cr.sweepArc * 0.5;
    const trolleyPickup = 0.78;
    const trolleyDrop = 0.46;

    const jibScale = Math.max(0.35, cr.jibLen / JIB_REF_LEN);
    const trolleyY = cr.wy + 0.006 * jibScale;
    const cableTopY = trolleyY - 0.008 * jibScale;

    const pickupHookY = layout.y0 + 0.085;
    const dropHookY = layout.y0 + Math.max(0.085, layout.topFrame + 0.045);
    const travelHookY = Math.min(
      cableTopY - 0.06,
      Math.max(dropHookY + 0.10, cableTopY - 0.22 * jibScale)
    );

    let yaw = yawPickup;
    let trolleyFrac = trolleyPickup;
    let hookY = travelHookY;
    let pendTilt = 0;

    if (u < 0.16) {
      // Phase A: Pickup dwell (lower -> hook -> hoist up)
      yaw = yawPickup;
      trolleyFrac = trolleyPickup;
      if (u < 0.06) {
        const k = smoothstep01(u / 0.06);
        hookY = travelHookY + (pickupHookY - travelHookY) * k;
      } else if (u < 0.10) {
        hookY = pickupHookY;
      } else {
        const k = smoothstep01((u - 0.10) / 0.06);
        hookY = pickupHookY + (travelHookY - pickupHookY) * k;
      }
    } else if (u < 0.52) {
      // Phase B: Loaded slew from staging edge over the building deck + slide trolley inward
      const t = (u - 0.16) / 0.36;
      const k = smoothstep01(t);
      yaw = yawPickup + (yawDrop - yawPickup) * k;
      trolleyFrac = trolleyPickup + (trolleyDrop - trolleyPickup) * k;
      hookY = travelHookY;
      // Smooth pendulum lag proportional to slew velocity sin(pi * t)
      pendTilt = -0.11 * Math.sin(t * Math.PI);
    } else if (u < 0.68) {
      // Phase C: Drop-off dwell over building deck (lower -> release -> hoist)
      yaw = yawDrop;
      trolleyFrac = trolleyDrop;
      if (u < 0.58) {
        const k = smoothstep01((u - 0.52) / 0.06);
        hookY = travelHookY + (dropHookY - travelHookY) * k;
      } else if (u < 0.62) {
        hookY = dropHookY;
      } else {
        const k = smoothstep01((u - 0.62) / 0.06);
        hookY = dropHookY + (travelHookY - dropHookY) * k;
      }
    } else {
      // Phase D: Unloaded return slew back to staging pickup edge
      const t = (u - 0.68) / 0.32;
      const k = smoothstep01(t);
      yaw = yawDrop + (yawPickup - yawDrop) * k;
      trolleyFrac = trolleyDrop + (trolleyPickup - trolleyDrop) * k;
      hookY = travelHookY;
      pendTilt = 0.09 * Math.sin(t * Math.PI);
    }

    // 1. Crane upper jib assembly (non-uniform boost on compact cranes keeps cab & boom legible from isometric range)
    const compactCross = cr.craneKind === 'compact' ? Math.max(0.75, jibScale * 1.4) : jibScale;
    this._pos.set(cr.wx, cr.wy, cr.wz);
    this._euler.set(0, yaw, 0, 'YXZ');
    this._quat.setFromEuler(this._euler);
    this._scale.set(compactCross, compactCross, jibScale);
    this._mat.compose(this._pos, this._quat, this._scale);
    const craneHex =
      craneIdx > 0
        ? 0xe87d1a // staggered twin crane: vivid amber-orange accent
        : cr.craneKind === 'heavy'
          ? 0xf0ad14
          : cr.craneKind === 'tower'
            ? 0xf4c218
            : 0xd97706;
    this.emitInstance(this.craneJibPool, this._mat, craneHex, site.lit, 0);

    // 2. Red trolley riding along underside of jib boom at `cr + jibDir * trolleyDist`
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = fz;
    const rz = -fx;
    const trolleyDist = cr.jibLen * trolleyFrac;
    const trx = cr.wx + fx * trolleyDist;
    const trz = cr.wz + fz * trolleyDist;

    this._pos.set(trx, trolleyY, trz);
    this._euler.set(0, yaw, 0, 'YXZ');
    this._quat.setFromEuler(this._euler);
    this._scale.set(jibScale, jibScale, jibScale);
    this._mat.compose(this._pos, this._quat, this._scale);
    this.emitInstance(this.trolleyPool, this._mat, 0xffffff, site.lit, 0);

    // 3. Vertical steel hoist wire hanging from trolley to hook (with subtle lateral pendulum tilt)
    const cableLen = Math.max(0.035, cableTopY - hookY);
    this._pos.set(trx, cableTopY, trz);
    this._euler.set(0, yaw, pendTilt, 'YXZ');
    this._quat.setFromEuler(this._euler);
    this._scale.set(1, cableLen, 1);
    this._mat.compose(this._pos, this._quat, this._scale);
    this.emitInstance(this.cablePool, this._mat, 0xffffff, site.lit, 0);

    // 4. Striped crane hook block + slung girder payload positioned at exact cable bottom tip
    // Local (0, -cableLen, 0) rotated by roll `pendTilt` around local Z goes to (sin(pendTilt)*cableLen, -cos(pendTilt)*cableLen, 0)
    const sinP = Math.sin(pendTilt);
    const cosP = Math.cos(pendTilt);
    const hookWx = trx + rx * (sinP * cableLen);
    const hookWy = cableTopY - cosP * cableLen;
    const hookWz = trz + rz * (sinP * cableLen);

    const payloadScale = cr.craneKind === 'heavy' ? 1.12 : cr.craneKind === 'tower' ? 1.0 : 0.82;
    const payloadHex =
      layout.tier === 'large'
        ? 0xb5452e // rust-red structural steel I-beam
        : layout.tier === 'medium'
          ? 0xc4bfb4 // precast concrete girder
          : 0xba884e; // warm timber truss bundle

    this._pos.set(hookWx, hookWy, hookWz);
    this._euler.set(0, yaw + 0.35, pendTilt, 'YXZ');
    this._quat.setFromEuler(this._euler);
    this._scale.set(payloadScale, payloadScale, payloadScale);
    this._mat.compose(this._pos, this._quat, this._scale);
    this.emitInstance(this.payloadPool, this._mat, payloadHex, site.lit, 0);
  }

  private updateLuffingCrane(
    site: CachedSite,
    cr: CraneAnchorLayout,
    craneIdx: number,
    timeSec: number
  ): void {
    const layout = site.layout;
    const period = 16.5;
    const u = fract(timeSec / period + cr.phaseOffset / (Math.PI * 2));

    const yawPickup = cr.baseYaw - cr.sweepArc * 0.5;
    const yawDrop = cr.baseYaw + cr.sweepArc * 0.5;
    const pitchLow = cr.luffMinPitch ?? 0.45;
    const pitchHigh = cr.luffMaxPitch ?? 1.10;
    const jibScale = Math.max(0.4, cr.jibLen / JIB_REF_LEN);

    const pickupHookY = layout.y0 + 0.095;
    const dropHookY = layout.y0 + Math.max(0.095, layout.topFrame + 0.06);

    let yaw = yawPickup;
    let pitch = pitchLow;
    let hookY = pickupHookY;
    let pendTilt = 0;

    if (u < 0.16) {
      yaw = yawPickup;
      pitch = pitchLow;
      const tipY = cr.wy + 0.022 * jibScale + Math.sin(pitch) * cr.jibLen;
      const travelY = Math.min(tipY - 0.08, Math.max(dropHookY + 0.12, tipY - 0.24 * jibScale));
      if (u < 0.06) {
        hookY = travelY + (pickupHookY - travelY) * smoothstep01(u / 0.06);
      } else if (u < 0.10) {
        hookY = pickupHookY;
      } else {
        hookY = pickupHookY + (travelY - pickupHookY) * smoothstep01((u - 0.10) / 0.06);
      }
    } else if (u < 0.52) {
      const t = (u - 0.16) / 0.36;
      const k = smoothstep01(t);
      yaw = yawPickup + (yawDrop - yawPickup) * k;
      pitch = pitchLow + (pitchHigh - pitchLow) * k;
      const tipY = cr.wy + 0.022 * jibScale + Math.sin(pitch) * cr.jibLen;
      hookY = Math.min(tipY - 0.08, Math.max(dropHookY + 0.12, tipY - 0.24 * jibScale));
      pendTilt = -0.10 * Math.sin(t * Math.PI);
    } else if (u < 0.68) {
      yaw = yawDrop;
      pitch = pitchHigh;
      const tipY = cr.wy + 0.022 * jibScale + Math.sin(pitch) * cr.jibLen;
      const travelY = Math.min(tipY - 0.08, Math.max(dropHookY + 0.12, tipY - 0.24 * jibScale));
      if (u < 0.58) {
        hookY = travelY + (dropHookY - travelY) * smoothstep01((u - 0.52) / 0.06);
      } else if (u < 0.62) {
        hookY = dropHookY;
      } else {
        hookY = dropHookY + (travelY - dropHookY) * smoothstep01((u - 0.62) / 0.06);
      }
    } else {
      const t = (u - 0.68) / 0.32;
      const k = smoothstep01(t);
      yaw = yawDrop + (yawPickup - yawDrop) * k;
      pitch = pitchHigh + (pitchLow - pitchHigh) * k;
      const tipY = cr.wy + 0.022 * jibScale + Math.sin(pitch) * cr.jibLen;
      hookY = Math.min(tipY - 0.08, Math.max(dropHookY + 0.12, tipY - 0.24 * jibScale));
      pendTilt = 0.08 * Math.sin(t * Math.PI);
    }

    const craneHex = craneIdx > 0 ? 0xe87d1a : 0xf0ad14;

    // 1. Slewing turret + tall A-frame gantry
    this._pos.set(cr.wx, cr.wy, cr.wz);
    this._euler.set(0, yaw, 0, 'YXZ');
    this._quat.setFromEuler(this._euler);
    this._scale.set(jibScale, jibScale, jibScale);
    this._mat.compose(this._pos, this._quat, this._scale);
    this.emitInstance(this.luffingTurretPool, this._mat, craneHex, site.lit, 0);

    // 2. Pitching luffing lattice boom anchored at boom heel
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = fz;
    const rz = -fx;
    const heelX = cr.wx + fx * (0.018 * jibScale);
    const heelY = cr.wy + 0.022 * jibScale;
    const heelZ = cr.wz + fz * (0.018 * jibScale);

    this._pos.set(heelX, heelY, heelZ);
    this._euler.set(-pitch, yaw, 0, 'YXZ');
    this._quat.setFromEuler(this._euler);
    this._scale.set(jibScale, jibScale, jibScale);
    this._mat.compose(this._pos, this._quat, this._scale);
    this.emitInstance(this.luffingBoomPool, this._mat, craneHex, site.lit, 0);

    // Exact world-space boom tip & A-frame gantry apex
    const reachH = Math.cos(pitch) * cr.jibLen;
    const tipX = heelX + fx * reachH;
    const tipY = heelY + Math.sin(pitch) * cr.jibLen;
    const tipZ = heelZ + fz * reachH;

    const apX = cr.wx + fx * (-0.015 * jibScale);
    const apY = cr.wy + 0.155 * jibScale;
    const apZ = cr.wz + fz * (-0.015 * jibScale);

    // 3. Live topping-lift bridle cable from A-frame apex to pitching boom tip
    this._dir.set(tipX - apX, tipY - apY, tipZ - apZ);
    const bridleLen = this._dir.length();
    if (bridleLen > 0.01) {
      this._dir.divideScalar(bridleLen);
      this._pos.set(apX, apY, apZ);
      this._quat.setFromUnitVectors(this._down, this._dir);
      this._scale.set(0.85, bridleLen, 0.85);
      this._mat.compose(this._pos, this._quat, this._scale);
      this.emitInstance(this.cablePool, this._mat, 0xffffff, site.lit, 0);
    }

    // 4. Vertical hoist wire hanging straight from boom tip to hook
    const cableLen = Math.max(0.04, tipY - hookY);
    this._pos.set(tipX, tipY, tipZ);
    this._euler.set(0, yaw, pendTilt, 'YXZ');
    this._quat.setFromEuler(this._euler);
    this._scale.set(1, cableLen, 1);
    this._mat.compose(this._pos, this._quat, this._scale);
    this.emitInstance(this.cablePool, this._mat, 0xffffff, site.lit, 0);

    // 5. Stage-aware slung payload: curtain-wall glass panel in cladding/finishing, steel I-beam in framing
    const sinP = Math.sin(pendTilt);
    const cosP = Math.cos(pendTilt);
    const hookWx = tipX + rx * (sinP * cableLen);
    const hookWy = tipY - cosP * cableLen;
    const hookWz = tipZ + rz * (sinP * cableLen);

    this._pos.set(hookWx, hookWy, hookWz);
    this._euler.set(0, yaw + 0.35, pendTilt, 'YXZ');
    this._quat.setFromEuler(this._euler);
    this._scale.set(1.06, 1.06, 1.06);
    this._mat.compose(this._pos, this._quat, this._scale);

    if (layout.stage === 'cladding' || layout.stage === 'finishing') {
      this.emitInstance(this.glassPanelPool, this._mat, 0x7fd4f5, site.lit, 0);
    } else {
      this.emitInstance(this.payloadPool, this._mat, 0xb5452e, site.lit, 0);
    }
  }

  private updateHoist(site: CachedSite, timeSec: number): void {
    const hoist = site.layout.hoist;
    if (!hoist.enabled) return;
    const u = fract(timeSec / 9.5 + site.seed * 0.91);
    let frac = 0;
    if (u < 0.16) {
      frac = 0;
    } else if (u < 0.52) {
      frac = smoothstep01((u - 0.16) / 0.36);
    } else if (u < 0.66) {
      frac = 1;
    } else {
      frac = 1 - smoothstep01((u - 0.66) / 0.34);
    }
    const localY = hoist.minY + (hoist.maxY - hoist.minY) * frac;
    this._pos.set(hoist.wx, site.layout.y0 + localY, hoist.wz);
    this._euler.set(0, hoist.facingYaw, 0, 'YXZ');
    this._quat.setFromEuler(this._euler);
    this._scale.set(1, 1, 1);
    this._mat.compose(this._pos, this._quat, this._scale);
    this.emitInstance(this.hoistCagePool, this._mat, 0xffffff, site.lit, 0);
  }

  private updateMixer(site: CachedSite, timeSec: number): void {
    const m = site.layout.mixer;
    if (!m.enabled) return;
    this._pos.set(m.wx, m.wy, m.wz);
    this._euler.set(0, m.yaw, 0, 'YXZ');
    this._quat.setFromEuler(this._euler);
    const mixScale = site.layout.tier === 'small' ? 1.22 : 1.32;
    this._scale.set(mixScale, mixScale, mixScale);
    this._mat.compose(this._pos, this._quat, this._scale);
    const spin = timeSec * 4.2 + site.seed * Math.PI * 2;
    this.emitInstance(this.mixerPool, this._mat, 0xffffff, site.lit, spin);

    // Subtle cement dust puffs rising from spinning drum mouth
    for (let k = 0; k < 2; k++) {
      const life = fract(timeSec * 0.42 + site.seed * 3.7 + k * 0.5);
      const fade = Math.sin(life * Math.PI);
      const px = m.wx + Math.sin(m.yaw) * 0.025 + Math.cos(timeSec + k * 2.1) * 0.015 * life;
      const py = m.wy + 0.055 + life * 0.085;
      const pz = m.wz + Math.cos(m.yaw) * 0.025 + Math.sin(timeSec + k * 2.1) * 0.015 * life;
      const sz = 0.024 + life * 0.036;
      this.dustBatch.add(px, py, pz, sz, sz, fade * 0.28, PARTICLE_KIND.dust, k * 0.3, 0.80, 0.77, 0.70);
    }
  }

  private updateExcavator(site: CachedSite, timeSec: number): void {
    const ex = site.layout.excavator;
    if (!ex.enabled) return;
    this._pos.set(ex.wx, ex.wy, ex.wz);
    this._euler.set(0, ex.yaw, 0, 'YXZ');
    this._quat.setFromEuler(this._euler);
    const excScale = site.layout.tier === 'large' ? 1.65 : 1.45;
    this._scale.set(excScale, excScale, excScale);
    this._mat.compose(this._pos, this._quat, this._scale);
    const cyclePhase = timeSec * 1.05 + site.seed * Math.PI * 2;
    this.emitInstance(this.excavatorPool, this._mat, 0xffffff, site.lit, cyclePhase);

    // Digging earth dust puffs kicking up near bucket scoop zone
    const scoopYaw = ex.yaw + Math.sin(cyclePhase) * 0.62;
    const bx = ex.wx + Math.sin(scoopYaw) * 0.095;
    const bz = ex.wz + Math.cos(scoopYaw) * 0.095;
    for (let k = 0; k < 3; k++) {
      const life = fract(timeSec * 0.55 + site.seed * 5.3 + k * 0.333);
      const fade = Math.sin(life * Math.PI);
      const ang = k * 2.1 + site.seed * 6.28;
      const px = bx + Math.cos(ang) * (0.018 + life * 0.045);
      const py = ex.wy + 0.024 + life * 0.11;
      const pz = bz + Math.sin(ang) * (0.018 + life * 0.045);
      const sz = 0.032 + life * 0.055;
      this.dustBatch.add(px, py, pz, sz, sz, fade * 0.38, PARTICLE_KIND.dust, k * 0.25, 0.74, 0.64, 0.49);
    }
  }

  private updateSiteDustAndSparks(
    site: CachedSite,
    timeSec: number,
    nightFactor: number,
    emitter?: DynamicEmitter
  ): void {
    const layout = site.layout;

    // 1. Ambient site dust puffs rising around active footprint
    const puffCount = layout.tier === 'large' ? 4 : layout.tier === 'medium' ? 3 : 2;
    const dOrig = layout.dustOrigin;
    for (let k = 0; k < puffCount; k++) {
      const life = fract(timeSec * 0.28 + site.seed * 7.1 + k / puffCount);
      const fade = Math.sin(life * Math.PI);
      const ang = site.seed * 6.28 + k * 2.094 + life * 0.65;
      const r = dOrig.radius * (0.42 + 0.48 * hash01(site.tx + k, site.ty, 91));
      const px = dOrig.wx + Math.cos(ang) * r;
      const py = dOrig.wy + life * 0.16;
      const pz = dOrig.wz + Math.sin(ang) * r;
      const sz = 0.040 + life * 0.070;
      this.dustBatch.add(px, py, pz, sz, sz, fade * 0.24, PARTICLE_KIND.dust, k * 0.2, 0.79, 0.73, 0.62);
    }

    // 2. Intermittent arc-welding sparks & blue-white arc flash on steel erection floors
    for (let wIdx = 0; wIdx < layout.weldZones.length; wIdx++) {
      const wz = layout.weldZones[wIdx];
      const cycle = fract(timeSec * 0.36 + site.seed * 2.3 + wIdx * 0.41);
      const activeArc = cycle < 0.58;

      const flicker = 0.5 + 0.5 * Math.sin(timeSec * 46.0 + wIdx * 11.3 + site.seed * 19.0);
      // Blue-white arc flash dot during active welding bursts (strictly gated on `site.lit > 0`)
      if (activeArc && emitter && site.lit > 0 && flicker > 0.25) {
        const gain = (0.95 + 1.35 * nightFactor) * (0.75 + 0.55 * flicker);
        emitter.emitLight(wz.wx, wz.wy + 0.015, wz.wz, 0.95 * gain, 1.75 * gain, 2.9 * gain, 0.056 + 0.026 * flicker);
      }

      // Parabolic shower of crackling golden-orange & blue-white sparks (full burst during arc, trailing embers between passes)
      const sparkCount = activeArc ? 5 : 2;
      for (let s = 0; s < sparkCount; s++) {
        const sl = fract(timeSec * 1.45 + site.seed * 4.7 + wIdx * 0.31 + s / sparkCount);
        const az = site.seed * 6.28 + wIdx * 1.9 + s * 1.37;
        const speed = 0.075 + 0.065 * hash01(site.tx + s, site.ty + wIdx, 313);
        const px = wz.wx + Math.cos(az) * speed * sl;
        const py = wz.wy + 0.02 + 0.042 * sl - 0.19 * sl * sl;
        const pz = wz.wz + Math.sin(az) * speed * sl;
        const alpha = (1 - sl) * (activeArc ? 0.65 + 0.35 * flicker : 0.42);
        const sz = (0.011 + 0.008 * (1 - sl)) * (1 + 0.25 * nightFactor);
        if (activeArc && s === 0 && sl < 0.32) {
          // Hot blue-white core spark near torch tip
          this.sparkBatch.add(px, py, pz, sz * 1.25, sz * 1.25, alpha, PARTICLE_KIND.spark, s * 0.15, 0.72, 0.92, 1.0);
        } else {
          // Cascading golden-orange sparks
          this.sparkBatch.add(px, py, pz, sz, sz, alpha, PARTICLE_KIND.spark, s * 0.15, 1.0, 0.68 - 0.35 * sl, 0.16);
        }
      }
    }

    // 3. Safety & aviation obstruction beacons + night halogen site work lamps (strictly gated on `site.lit > 0`)
    if (emitter && site.lit > 0) {
      for (let bIdx = 0; bIdx < layout.beacons.length; bIdx++) {
        const bc = layout.beacons[bIdx];
        if (bc.kind === 'red') {
          const pulse = Math.sin(timeSec * 3.2 + bc.phase);
          if (pulse > -0.15) {
            const k = (0.75 + 1.15 * nightFactor) * (0.7 + 0.3 * Math.max(0, pulse));
            emitter.emitLight(bc.wx, bc.wy, bc.wz, 2.8 * k, 0.22 * k, 0.16 * k, 0.042 + 0.026 * nightFactor);
          }
        } else {
          const blink = Math.sin(timeSec * 4.5 + bc.phase);
          if (blink > -0.1) {
            const k = 0.65 + 1.05 * nightFactor;
            emitter.emitLight(bc.wx, bc.wy, bc.wz, 2.5 * k, 1.4 * k, 0.18 * k, 0.032 + 0.018 * nightFactor);
          }
        }
      }
      // Warm portable construction floodlights illuminating active decks & excavation pits at dusk/night
      if (nightFactor > 0.15) {
        const lk = nightFactor * 1.45;
        const deckY = layout.y0 + (layout.stage === 'excavation' ? 0.055 : layout.topFrame + 0.035);
        emitter.emitLight(layout.cx, deckY, layout.cz, 2.2 * lk, 1.68 * lk, 0.85 * lk, layout.tier === 'large' ? 0.075 : 0.052);
        if (layout.tier === 'large' && layout.workerWaypoints.length >= 4) {
          const wp = layout.workerWaypoints[3];
          emitter.emitLight(wp.wx, wp.wy + 0.04, wp.wz, 2.0 * lk, 1.55 * lk, 0.8 * lk, 0.058);
        }
      }
    }
  }

  private emitWorkersForSite(site: CachedSite, timeSec: number, emitter: DynamicEmitter, budgetLeft: number): number {
    const wps = site.layout.workerWaypoints;
    if (wps.length < 2 || budgetLeft <= 0) return 0;

    const desired =
      site.layout.tier === 'large'
        ? site.layout.isMega || wps.length >= 5
          ? 3
          : 2
        : site.layout.tier === 'medium'
          ? 2
          : site.w * site.h >= 2 || site.layout.stage === 'framing'
            ? 2
            : 1;
    const count = Math.min(desired, budgetLeft);
    const hasUpperDeck = wps.length >= 5;

    for (let i = 0; i < count; i++) {
      // Assign 1 upper-deck worker on Medium/Large sites when upper waypoints are available
      const isUpper = hasUpperDeck && i === count - 1;
      const pA = isUpper ? wps[3] : wps[i % 3];
      const pB = isUpper ? wps[4] : wps[(i + 1) % 3];

      const period = 5.4 + hash01(site.tx, site.ty, 701 + i) * 2.8;
      const u = fract(timeSec / period + site.seed * 1.7 + i * 0.37);

      // Ping-pong patrol with hammering/working dwell pauses at each endpoint
      let t = 0;
      let dir = 1;
      let working = false;
      if (u < 0.34) {
        t = smoothstep01(u / 0.34);
        dir = 1;
      } else if (u < 0.50) {
        t = 1;
        dir = 1;
        working = true;
      } else if (u < 0.84) {
        t = 1 - smoothstep01((u - 0.50) / 0.34);
        dir = -1;
      } else {
        t = 0;
        dir = -1;
        working = true;
      }

      const wx = pA.wx + (pB.wx - pA.wx) * t;
      const wy = pA.wy + (pB.wy - pA.wy) * t;
      const wz = pA.wz + (pB.wz - pA.wz) * t;

      let dx = (pB.wx - pA.wx) * dir;
      let dz = (pB.wz - pA.wz) * dir;
      if (working) {
        // Face inward toward the building center while hammering/inspecting
        dx = site.layout.cx - wx;
        dz = site.layout.cz - wz;
      }
      if (dx * dx + dz * dz < 1e-6) {
        dx = 0;
        dz = 1;
      }

      const swing = working
        ? Math.sin(timeSec * 11.5 + i * 2.3 + site.seed * 6.28) * 0.85
        : Math.sin(timeSec * 8.4 + i * 1.9 + site.seed * 6.28);

      const h = (site.tx * 17 + site.ty * 31 + i * 13) >>> 0;
      const coat = SITE_WORKER_COATS[h % SITE_WORKER_COATS.length];
      const skin = (h >> 2) & 7;
      const hair = (h >> 5) & 7;
      const look = (h >> 1) & 7; // 0/4 wrench, 1/5 toolbox, 2/6 plank over shoulder, 3/7 clipboard
      const tint = packPersonTint(coat, skin, hair, look);

      emitter.emitVehicle('worker', wx, wy, wz, dx, 0, dz, tint, 1.0, swing);
    }
    return count;
  }

  private updateCompletionBursts(dt: number, timeSec: number, tx: number, tz: number, cull2: number): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    for (let i = this.completionBursts.length - 1; i >= 0; i--) {
      const b = this.completionBursts[i];
      if (b.justSpawned) {
        b.justSpawned = false;
      } else {
        const byClock = timeSec >= b.startTimeSec ? timeSec - b.startTimeSec : b.age + safeDt;
        b.age = Math.max(b.age + safeDt, byClock);
      }
      if (b.age >= b.duration) {
        this.completionBursts.splice(i, 1);
        continue;
      }
      if ((b.cx - tx) ** 2 + (b.cz - tz) ** 2 > cull2) continue;

      const t = Math.max(0, Math.min(1, b.age / b.duration));
      const ringR = Math.max(b.hu, b.hv) * (0.78 + t * 0.52);

      // Expanding settling dust ring around completed building footprint
      const dustN = 12;
      const dustAlpha = (1 - t) * (1 - t) * 0.56;
      for (let k = 0; k < dustN; k++) {
        const ang = (k / dustN) * Math.PI * 2 + b.seed * 6.28 + t * 0.25;
        const px = b.cx + Math.cos(ang) * ringR;
        const py = b.y0 + 0.03 + Math.sin(t * Math.PI) * 0.14;
        const pz = b.cz + Math.sin(ang) * ringR;
        const sz = 0.048 + t * 0.075;
        this.dustBatch.add(px, py, pz, sz, sz, dustAlpha, PARTICLE_KIND.dust, k * 0.08, 0.84, 0.78, 0.66);
      }

      // Warm golden celebratory unveil glints drifting up around the facade
      const glintN = 10;
      const glintFade = (1 - t) * (0.55 + 0.45 * Math.sin(t * Math.PI));
      for (let k = 0; k < glintN; k++) {
        const ang = (k / glintN) * Math.PI * 2 + b.seed * 3.14 + t * 0.8;
        const r = Math.max(b.hu, b.hv) * (0.55 + 0.35 * ((k % 3) * 0.5));
        const px = b.cx + Math.cos(ang) * r;
        const py = b.y0 + 0.08 + b.targetH * (0.18 + 0.75 * ((k * 0.29 + t) % 1));
        const pz = b.cz + Math.sin(ang) * r;
        const twinkle = 0.65 + 0.35 * Math.sin(t * 16.0 + k * 2.1);
        const sz = (0.028 + 0.018 * twinkle) * (1 - t * 0.45);
        this.sparkBatch.add(px, py, pz, sz, sz, glintFade * 0.85 * twinkle, PARTICLE_KIND.glint, k * 0.09, 1.0, 0.86, 0.42);
      }
    }
  }

  public update(
    state: WorldState,
    dt: number,
    timeSec: number,
    nightFactor: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter?: DynamicEmitter
  ): void {
    if (this.disposed) return;

    const safeTime = Number.isFinite(timeSec) ? timeSec : 0;
    const version = state.renderDirtyVersion ?? 0;

    if (this.scannedTiles !== state.tiles) {
      // New world / map reload: clear stale bursts and scan immediately
      this.completionBursts.length = 0;
      this.scannedTiles = state.tiles;
      this.scannedVersion = version;
      this.lastScanSec = safeTime;
      this.rescan(state);
    } else {
      // Same map: detect completions & live progress changes BEFORE any throttled rescan
      if (this.sites.length > 0) {
        this.syncLiveCachedSites(state, safeTime);
      }
      if (
        version !== this.scannedVersion &&
        (safeTime - this.lastScanSec >= CONSTRUCTION_ANIM_CFG.rescanSec || safeTime <= this.lastScanSec)
      ) {
        this.scannedVersion = version;
        this.lastScanSec = safeTime;
        this.rescan(state);
      }
    }

    // Zero-cost idle / culled fast path (0 draw calls, 0 triangles!)
    if (cullR <= 0 || (this.sites.length === 0 && this.completionBursts.length === 0)) {
      this.hideAll();
      return;
    }

    // Reset per-frame cursors
    this.craneJibPool.count = 0;
    this.luffingTurretPool.count = 0;
    this.luffingBoomPool.count = 0;
    this.trolleyPool.count = 0;
    this.cablePool.count = 0;
    this.payloadPool.count = 0;
    this.glassPanelPool.count = 0;
    this.hoistCagePool.count = 0;
    this.mixerPool.count = 0;
    this.excavatorPool.count = 0;
    this.dustBatch.begin();
    this.sparkBatch.begin();

    const cull2 = (cullR + 4) * (cullR + 4);
    const workerCull = Math.min(cullR, CONSTRUCTION_ANIM_CFG.workerCullMax);
    const workerCull2 = workerCull * workerCull;
    this._workerSiteIdx.length = 0;
    this._workerSiteDist2.length = 0;

    for (let i = 0; i < this.sites.length; i++) {
      const site = this.sites[i];
      const dx = site.layout.cx - targetX;
      const dz = site.layout.cz - targetZ;
      const dist2 = dx * dx + dz * dz;
      if (dist2 > cull2) continue;

      const cranes = site.layout.cranes;
      for (let c = 0; c < cranes.length; c++) {
        if (cranes[c].isLuffing) {
          this.updateLuffingCrane(site, cranes[c], c, safeTime);
        } else {
          this.updateCrane(site, cranes[c], c, safeTime);
        }
      }
      this.updateHoist(site, safeTime);
      this.updateMixer(site, safeTime);
      this.updateExcavator(site, safeTime);
      this.updateSiteDustAndSparks(site, safeTime, nightFactor, emitter);

      if (emitter && dist2 <= workerCull2) {
        this._workerSiteIdx.push(i);
        this._workerSiteDist2.push(dist2);
      }
    }

    // Emit site workers for closest construction sites (capped at 40 so builder units keep pool headroom)
    let workersEmitted = 0;
    if (emitter && this._workerSiteIdx.length > 0) {
      const n = this._workerSiteIdx.length;
      // Simple insertion sort by distance when multiple sites compete (typically tiny N, zero alloc)
      for (let a = 1; a < n; a++) {
        const keyIdx = this._workerSiteIdx[a];
        const keyD = this._workerSiteDist2[a];
        let b = a - 1;
        while (b >= 0 && this._workerSiteDist2[b] > keyD) {
          this._workerSiteIdx[b + 1] = this._workerSiteIdx[b];
          this._workerSiteDist2[b + 1] = this._workerSiteDist2[b];
          b--;
        }
        this._workerSiteIdx[b + 1] = keyIdx;
        this._workerSiteDist2[b + 1] = keyD;
      }
      for (let k = 0; k < n && workersEmitted < CONSTRUCTION_ANIM_CFG.maxSiteWorkers; k++) {
        const site = this.sites[this._workerSiteIdx[k]];
        workersEmitted += this.emitWorkersForSite(
          site,
          safeTime,
          emitter,
          CONSTRUCTION_ANIM_CFG.maxSiteWorkers - workersEmitted
        );
      }
    }

    // Update & render 1.5s completion unveil bursts
    if (this.completionBursts.length > 0) {
      this.updateCompletionBursts(dt, safeTime, targetX, targetZ, cull2);
    }

    this._lastCraneCount = this.craneJibPool.count + this.luffingTurretPool.count;
    this._lastLuffingCraneCount = this.luffingTurretPool.count;
    this._lastGlassPayloadCount = this.glassPanelPool.count;
    this._lastHoistCount = this.hoistCagePool.count;
    this._lastMixerCount = this.mixerPool.count;
    this._lastExcavatorCount = this.excavatorPool.count;
    this._lastWorkerCount = workersEmitted;
    this._lastDustCount = this.dustBatch.count;
    this._lastSparkCount = this.sparkBatch.count;
    this._lastBurstCount = this.completionBursts.length;

    // Commit only active prefixes to GPU
    this.commitPool(this.craneJibPool);
    this.commitPool(this.luffingTurretPool);
    this.commitPool(this.luffingBoomPool);
    this.commitPool(this.trolleyPool);
    this.commitPool(this.cablePool);
    this.commitPool(this.payloadPool);
    this.commitPool(this.glassPanelPool);
    this.commitPool(this.hoistCagePool);
    this.commitPool(this.mixerPool);
    this.commitPool(this.excavatorPool);
    this.dustBatch.commit();
    this.sparkBatch.commit();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const pool of [
      this.craneJibPool,
      this.luffingTurretPool,
      this.luffingBoomPool,
      this.trolleyPool,
      this.cablePool,
      this.payloadPool,
      this.glassPanelPool,
      this.hoistCagePool,
      this.mixerPool,
      this.excavatorPool,
    ]) {
      pool.mesh.dispose();
      pool.mesh.removeFromParent();
      pool.geo.dispose();
    }
    this.dustBatch.dispose();
    this.sparkBatch.dispose();
    this.mat.dispose();
    this.depthMat.dispose();
    this.sites.length = 0;
    this.completionBursts.length = 0;
    this.scannedTiles = null;
    this.group.removeFromParent();
    this.group.clear();
  }
}
