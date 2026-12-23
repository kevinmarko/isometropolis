/**
 * VehicleGeoBuilder and 35 flat-shaded multi-part baked BufferGeometry archetypes
 * (+Z forward, +Y up, y = 0 resting on road/rail/sidewalk/waterline).
 */
import * as THREE from 'three';
import { RGB, V3, rgb, shade } from '../geoKit.ts';
import { P } from '../buildings/kit.ts';
import type { ArchetypeId } from './types.ts';
import { createMilitaryGeometries } from './militaryModels.ts';
import {
  buildBusTrailer,
  buildEmuCab,
  buildEmuCar,
  buildFreightLoco,
  buildHopperCar,
  buildSubwayCab,
  buildSubwayCar,
  buildTankCar,
  buildTrainCab,
  buildTrainCoach,
  buildTrainLoco,
  buildTramSection,
  transitGeometry,
} from './transitModels.ts';
import {
  LOOK_BACKPACK,
  LOOK_BAG,
  LOOK_DOG,
  LOOK_HAT,
  LOOK_SEATED,
  LOOK_STROLLER,
  LOOK_UMBRELLA,
  ROLE_ACCENT,
  ROLE_COAT,
  ROLE_DOG,
  ROLE_HAIR,
  ROLE_PLAIN,
  ROLE_SKIN,
  ROLE_TROUSER,
  onlyIn,
  peopleCode,
} from './peopleLook.ts';

export class VehicleGeoBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private emis: number[] = [];
  private tint: number[] = [];
  private limb: number[] = [];

  tri(a: V3, b: V3, c: V3, color: RGB, e = 0, t = 0, limb: readonly [number, number, number] = [0, 0, 0]): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < 3; i++) {
      this.nor.push(nx, ny, nz);
      this.col.push(color[0], color[1], color[2]);
      this.emis.push(e);
      this.tint.push(t);
      this.limb.push(limb[0], limb[1], limb[2]);
    }
  }

  quad(a: V3, b: V3, c: V3, d: V3, color: RGB, e = 0, t = 0, limb: readonly [number, number, number] = [0, 0, 0]): void {
    this.tri(a, b, c, color, e, t, limb);
    this.tri(a, c, d, color, e, t, limb);
  }

  box(
    cx: number,
    y0: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    color: RGB,
    opts: { top?: RGB; side?: RGB; e?: number; t?: number; rotY?: number; limb?: readonly [number, number, number] } = {}
  ): void {
    const hx = sx * 0.5, hz = sz * 0.5, y1 = y0 + sy;
    const r = opts.rotY ?? 0;
    const cr = Math.cos(r), sr = Math.sin(r);
    const P3 = (lx: number, y: number, lz: number): V3 => [cx + lx * cr - lz * sr, y, cz + lx * sr + lz * cr];
    const p000 = P3(-hx, y0, -hz), p100 = P3(hx, y0, -hz), p110 = P3(hx, y0, hz), p010 = P3(-hx, y0, hz);
    const p001 = P3(-hx, y1, -hz), p101 = P3(hx, y1, -hz), p111 = P3(hx, y1, hz), p011 = P3(-hx, y1, hz);
    const top = opts.top ?? color;
    const side = opts.side ?? shade(color, 0.92);
    const e = opts.e ?? 0;
    const t = opts.t ?? 0;
    const limb = opts.limb ?? ([0, 0, 0] as const);
    this.quad(p001, p011, p111, p101, top, e, t, limb);
    this.quad(p010, p110, p111, p011, side, e, t, limb);
    this.quad(p100, p000, p001, p101, side, e, t, limb);
    this.quad(p110, p100, p101, p111, side, e, t, limb);
    this.quad(p000, p010, p011, p001, side, e, t, limb);
    this.quad(p000, p100, p110, p010, shade(side, 0.75), e, t, limb);
  }

  /** Prism whose top face can be narrower and shifted along Z (for sloped windshields, hoods, train noses). */
  taperedBox(
    cx: number,
    y0: number,
    cz: number,
    bx: number,
    bz: number,
    tx: number,
    tz: number,
    h: number,
    zShiftTop: number,
    color: RGB,
    opts: { top?: RGB; side?: RGB; e?: number; t?: number; limb?: readonly [number, number, number] } = {}
  ): void {
    const hbx = bx * 0.5, hbz = bz * 0.5;
    const htx = tx * 0.5, htz = tz * 0.5;
    const y1 = y0 + h;
    const czT = cz + zShiftTop;
    const b00: V3 = [cx - hbx, y0, cz - hbz], b10: V3 = [cx + hbx, y0, cz - hbz];
    const b11: V3 = [cx + hbx, y0, cz + hbz], b01: V3 = [cx - hbx, y0, cz + hbz];
    const t00: V3 = [cx - htx, y1, czT - htz], t10: V3 = [cx + htx, y1, czT - htz];
    const t11: V3 = [cx + htx, y1, czT + htz], t01: V3 = [cx - htx, y1, czT + htz];
    const top = opts.top ?? color;
    const side = opts.side ?? shade(color, 0.9);
    const e = opts.e ?? 0;
    const t = opts.t ?? 0;
    const limb = opts.limb ?? ([0, 0, 0] as const);
    this.quad(t00, t01, t11, t10, top, e, t, limb);
    this.quad(b01, b11, t11, t01, side, e, t, limb);
    this.quad(b10, b00, t00, t10, side, e, t, limb);
    this.quad(b11, b10, t10, t11, side, e, t, limb);
    this.quad(b00, b01, t01, t00, side, e, t, limb);
    this.quad(b00, b10, b11, b01, shade(side, 0.75), e, t, limb);
  }

  /** Wheel / cylinder oriented along the X axis (axle left-right). */
  wheelX(cx: number, cy: number, cz: number, r: number, width: number, color: RGB, seg = 8, t = 0): void {
    const x0 = cx - width * 0.5;
    const x1 = cx + width * 0.5;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const y0 = cy + Math.sin(a0) * r, z0 = cz + Math.cos(a0) * r;
      const y1 = cy + Math.sin(a1) * r, z1 = cz + Math.cos(a1) * r;
      this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1], color, 0, t);
      this.tri([x0, cy, cz], [x0, y1, z1], [x0, y0, z0], shade(color, 0.85), 0, t);
      this.tri([x1, cy, cz], [x1, y0, z0], [x1, y1, z1], shade(color, 0.85), 0, t);
    }
  }

  /** Vertical cylinder along Y. */
  cylinderY(
    cx: number,
    y0: number,
    cz: number,
    rBot: number,
    rTop: number,
    h: number,
    color: RGB,
    seg = 8,
    e = 0,
    t = 0,
    limb: readonly [number, number, number] = [0, 0, 0]
  ): void {
    const y1 = y0 + h;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const b0: V3 = [cx + Math.cos(a0) * rBot, y0, cz + Math.sin(a0) * rBot];
      const b1: V3 = [cx + Math.cos(a1) * rBot, y0, cz + Math.sin(a1) * rBot];
      const t0: V3 = [cx + Math.cos(a0) * rTop, y1, cz + Math.sin(a0) * rTop];
      const t1: V3 = [cx + Math.cos(a1) * rTop, y1, cz + Math.sin(a1) * rTop];
      this.quad(b0, t0, t1, b1, color, e, t, limb);
      if (rTop > 0.0001) this.tri([cx, y1, cz], t1, t0, color, e, t, limb);
    }
  }

  /** Pointed ship hull extruded from y0 (waterline/keel) to y1 (deck), bow at +Z. */
  shipHull(
    len: number,
    beam: number,
    y0: number,
    y1: number,
    bowScale: number,
    sternScale: number,
    color: RGB,
    deckColor: RGB,
    t = 0
  ): void {
    const hl = len * 0.5;
    const hb = beam * 0.5;
    // 5 Z stations: stern (-hl), aftMid (-0.30*hl), mid (0), fwdMid (+0.28*hl), bow (+hl)
    const zs = [-hl, -hl * 0.34, 0, hl * 0.32, hl];
    const ws = [hb * sternScale, hb, hb, hb * 0.82, 0.004];
    const flare = 1.08;
    for (let i = 0; i < zs.length - 1; i++) {
      const z0 = zs[i], z1 = zs[i + 1];
      const w0b = ws[i] * 0.84, w1b = ws[i + 1] * 0.84;
      const w0t = ws[i] * flare * (i === zs.length - 2 ? bowScale : 1), w1t = ws[i + 1] * flare;
      // Right hull side (+X) (CCW seen from outside so normals face outward)
      this.quad([w0b, y0, z0], [w0t, y1, z0], [w1t, y1, z1], [w1b, y0, z1], color, 0, t);
      // Left hull side (-X)
      this.quad([-w1b, y0, z1], [-w1t, y1, z1], [-w0t, y1, z0], [-w0b, y0, z0], shade(color, 0.92), 0, t);
      // Deck top (normal +Y)
      this.quad([-w0t, y1, z0], [-w1t, y1, z1], [w1t, y1, z1], [w0t, y1, z0], deckColor, 0, t);
    }
    // Transom stern
    const ws0 = ws[0] * 0.84, wst = ws[0] * flare;
    this.quad([-ws0, y0, zs[0]], [-wst, y1, zs[0]], [wst, y1, zs[0]], [ws0, y0, zs[0]], shade(color, 0.85), 0, t);
  }

  /** Faceted ellipsoid for airship envelope. */
  ellipsoid(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    color: RGB,
    bandColor: RGB,
    segsU = 12,
    segsV = 8
  ): void {
    for (let j = 0; j < segsV; j++) {
      const p0 = (j / segsV) * Math.PI - Math.PI * 0.5;
      const p1 = ((j + 1) / segsV) * Math.PI - Math.PI * 0.5;
      for (let i = 0; i < segsU; i++) {
        const a0 = (i / segsU) * Math.PI * 2;
        const a1 = ((i + 1) / segsU) * Math.PI * 2;
        const pt = (a: number, p: number): V3 => [
          cx + Math.cos(p) * Math.sin(a) * rx,
          cy + Math.sin(p) * ry,
          cz + Math.cos(p) * Math.cos(a) * rz,
        ];
        const isBand = j >= Math.floor(segsV * 0.4) && j <= Math.floor(segsV * 0.55);
        const c = isBand ? bandColor : color;
        const t = isBand ? 1 : 0;
        if (j === 0) {
          this.tri(pt(a0, p0), pt(a1, p1), pt(a0, p1), c, 0, t);
        } else if (j === segsV - 1) {
          this.tri(pt(a0, p0), pt(a1, p0), pt(a0, p1), c, 0, t);
        } else {
          this.quad(pt(a0, p0), pt(a1, p0), pt(a1, p1), pt(a0, p1), c, 0, t);
        }
      }
    }
  }

  toGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aEmis', new THREE.Float32BufferAttribute(this.emis, 1));
    g.setAttribute('aTint', new THREE.Float32BufferAttribute(this.tint, 1));
    g.setAttribute('aLimb', new THREE.Float32BufferAttribute(this.limb, 3));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

const WHITE = rgb('#ffffff');
const TIRE = rgb('#1d2127');
const CHASSIS = rgb('#262b33');
const HL_COL = rgb('#fff4d6');
const TL_COL = rgb('#ff2424');
const TAXI_SIGN = rgb('#ffe58f');
const WIN_GLASS = P.winDay;

function addHeadAndTailLights(b: VehicleGeoBuilder, w: number, zFront: number, zBack: number, y: number, hlE = 1.9, tlE = 1.6): void {
  const lx = w * 0.34;
  b.box(-lx, y, zFront, w * 0.22, 0.01, 0.007, HL_COL, { e: hlE });
  b.box(lx, y, zFront, w * 0.22, 0.01, 0.007, HL_COL, { e: hlE });
  b.box(-lx, y, zBack, w * 0.22, 0.01, 0.007, TL_COL, { e: tlE });
  b.box(lx, y, zBack, w * 0.22, 0.01, 0.007, TL_COL, { e: tlE });
}

function addFourWheels(b: VehicleGeoBuilder, w: number, zFront: number, zBack: number, r = 0.011): void {
  const wx = w * 0.46;
  b.wheelX(-wx, r, zFront, r, 0.009, TIRE);
  b.wheelX(wx, r, zFront, r, 0.009, TIRE);
  b.wheelX(-wx, r, zBack, r, 0.009, TIRE);
  b.wheelX(wx, r, zBack, r, 0.009, TIRE);
  const hub = rgb('#aeb6c1');
  for (const hz of [zFront, zBack]) {
    b.wheelX(-wx - 0.0052, r, hz, r * 0.5, 0.002, hub, 6);
    b.wheelX(wx + 0.0052, r, hz, r * 0.5, 0.002, hub, 6);
  }
}

function buildSedan(isTaxi: boolean): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.118, W = 0.058;
  const bodyCol = isTaxi ? P.yellow : WHITE;
  const bodyTint = isTaxi ? 0 : 1;

  // Underbody & 4 wheels
  b.box(0, 0.007, 0, W * 0.92, 0.008, L * 0.95, CHASSIS);
  addFourWheels(b, W, L * 0.28, -L * 0.28, 0.0125);

  // Lower body shell + bumpers
  b.box(0, 0.013, 0, W, 0.018, L, bodyCol, { t: bodyTint });
  b.box(0, 0.014, L * 0.5, W * 0.96, 0.009, 0.006, CHASSIS);
  b.box(0, 0.014, -L * 0.5, W * 0.96, 0.009, 0.006, CHASSIS);
  // Hood and trunk (slightly lower, painted) with glass greenhouse between
  b.taperedBox(0, 0.031, L * 0.3, W * 0.96, L * 0.3, W * 0.9, L * 0.26, 0.005, 0, bodyCol, { t: bodyTint });
  b.taperedBox(0, 0.031, -L * 0.32, W * 0.96, L * 0.24, W * 0.9, L * 0.2, 0.006, 0, bodyCol, { t: bodyTint });
  b.taperedBox(0, 0.031, -0.002, W * 0.88, L * 0.5, W * 0.7, L * 0.34, 0.019, -0.002, WIN_GLASS, { e: 0.35 });
  // Painted roof cap
  b.box(0, 0.049, -0.004, W * 0.68, 0.004, L * 0.3, bodyCol, { t: bodyTint });

  if (isTaxi) {
    b.box(0, 0.021, 0, W + 0.002, 0.004, L * 0.45, CHASSIS);
    b.box(0, 0.053, -0.002, 0.022, 0.008, 0.014, TAXI_SIGN, { e: 2.4 });
  }
  addHeadAndTailLights(b, W, L * 0.5 + 0.002, -L * 0.5 - 0.002, 0.018, 2.1, 1.8);
  return b.toGeometry();
}

function buildVan(isDelivery: boolean): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = isDelivery ? 0.15 : 0.145;
  const W = isDelivery ? 0.066 : 0.064;
  const bodyCol = isDelivery ? rgb('#fef3c7') : WHITE;
  const accentCol = isDelivery ? rgb('#f59e0b') : WHITE;
  const t = isDelivery ? 0 : 1;

  b.box(0, 0.008, 0, W * 0.94, 0.008, L * 0.96, CHASSIS);
  addFourWheels(b, W, L * 0.3, -L * 0.3, 0.012);

  // Main cargo box / van body
  b.box(0, 0.014, -L * 0.08, W, 0.048, L * 0.76, bodyCol, { t });
  if (isDelivery) {
    b.box(0, 0.032, -L * 0.08, W + 0.002, 0.014, L * 0.7, accentCol);
  }
  // Sloped front cab
  b.taperedBox(0, 0.014, L * 0.38, W * 0.96, L * 0.24, W * 0.86, L * 0.16, 0.04, -0.008, accentCol, { t });
  b.taperedBox(0, 0.034, L * 0.39, W * 0.88, L * 0.12, W * 0.82, L * 0.08, 0.016, -0.006, WIN_GLASS, { e: 0.35 });
  addHeadAndTailLights(b, W, L * 0.5 + 0.001, -L * 0.46 - 0.001, 0.02, 2.2, 2.0);
  return b.toGeometry();
}

function buildTruck(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.215, W = 0.074;
  b.box(0, 0.009, 0, W * 0.9, 0.008, L * 0.96, CHASSIS);
  addFourWheels(b, W, L * 0.34, -L * 0.34, 0.013);
  b.wheelX(-W * 0.46, 0.013, -L * 0.14, 0.013, 0.009, TIRE);
  b.wheelX(W * 0.46, 0.013, -L * 0.14, 0.013, 0.009, TIRE);

  // Rear cargo trailer
  b.box(0, 0.018, -L * 0.14, W, 0.058, L * 0.66, rgb('#e8e5dc'));
  b.box(0, 0.076, -L * 0.14, W * 0.94, 0.004, L * 0.62, rgb('#cbd5e1'));
  // Tractor cab (+Z)
  b.box(0, 0.016, L * 0.32, W * 0.94, 0.052, L * 0.26, WHITE, { t: 1 });
  b.box(0, 0.044, L * 0.38, W * 0.86, 0.018, L * 0.12, WIN_GLASS, { e: 0.4 });
  // Amber clearance markers
  b.box(-W * 0.32, 0.069, L * 0.41, 0.008, 0.006, 0.008, TAXI_SIGN, { e: 1.9 });
  b.box(W * 0.32, 0.069, L * 0.41, 0.008, 0.006, 0.008, TAXI_SIGN, { e: 1.9 });
  addHeadAndTailLights(b, W, L * 0.45 + 0.001, -L * 0.47 - 0.001, 0.022, 2.2, 2.0);
  return b.toGeometry();
}

function buildBus(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.245, W = 0.078;
  const cream = rgb('#f5f3ec');
  b.box(0, 0.009, 0, W * 0.9, 0.008, L * 0.95, CHASSIS);
  addFourWheels(b, W, L * 0.31, -L * 0.31, 0.013);

  // Lower skirt (tintable to line color / transit blue)
  b.box(0, 0.015, 0, W, 0.024, L, WHITE, { t: 1 });
  // Upper cream frame
  b.box(0, 0.039, 0, W * 0.98, 0.038, L * 0.98, cream);
  // Continuous cabin windows (glow warm amber at night)
  b.box(0, 0.042, 0, W + 0.001, 0.022, L * 0.86, WIN_GLASS, { e: 0.95 });
  b.box(0, 0.042, L * 0.47, W * 0.86, 0.022, 0.01, WIN_GLASS, { e: 0.95 });
  // Roof & AC pods
  b.box(0, 0.077, 0, W * 0.92, 0.005, L * 0.92, rgb('#e2e8f0'));
  b.box(0, 0.082, -0.02, W * 0.56, 0.008, 0.06, P.hvac);
  b.box(0, 0.082, 0.05, W * 0.5, 0.007, 0.04, P.hvac);
  // Destination sign
  b.box(0, 0.068, L * 0.492, W * 0.54, 0.007, 0.006, TAXI_SIGN, { e: 1.9 });
  addHeadAndTailLights(b, W, L * 0.5 + 0.001, -L * 0.5 - 0.001, 0.022, 2.3, 2.0);
  return b.toGeometry();
}

function buildFireEngine(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.22, W = 0.076;
  const red = rgb('#dc2626');
  const white = rgb('#f8fafc');
  b.box(0, 0.009, 0, W * 0.92, 0.008, L * 0.96, CHASSIS);
  addFourWheels(b, W, L * 0.34, -L * 0.3, 0.013);
  b.wheelX(-W * 0.46, 0.013, -L * 0.14, 0.013, 0.009, TIRE);
  b.wheelX(W * 0.46, 0.013, -L * 0.14, 0.013, 0.009, TIRE);

  b.box(0, 0.016, 0, W, 0.052, L, red);
  b.box(0, 0.034, 0, W + 0.002, 0.01, L * 0.92, white);
  b.box(0, 0.044, L * 0.37, W * 0.86, 0.018, L * 0.2, WIN_GLASS, { e: 0.4 });
  // Silver extension ladder on roof
  b.box(-0.012, 0.07, -0.02, 0.006, 0.01, L * 0.72, rgb('#cbd5e1'));
  b.box(0.012, 0.07, -0.02, 0.006, 0.01, L * 0.72, rgb('#cbd5e1'));
  // [review-fix] Roof light bar: two plain red lenses (no shader strobe). Responding engines flash a glow dot on them
  // from emergencyLights.ts, so a parked engine no longer flashes.
  b.box(-0.016, 0.071, L * 0.32, 0.018, 0.011, 0.016, rgb('#e23a3a'));
  b.box(0.016, 0.071, L * 0.32, 0.018, 0.011, 0.016, rgb('#e23a3a'));
  addHeadAndTailLights(b, W, L * 0.5 + 0.001, -L * 0.5 - 0.001, 0.022, 2.4, 2.0);
  return b.toGeometry();
}

/** `code3` = lights and siren on (responding to a call); patrolling cars run with the light bar dark. */
function buildPoliceCar(code3: boolean): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.14, W = 0.062;
  const black = rgb('#1b1f27');
  const white = rgb('#f8fafc');
  const red = rgb('#ff2424');
  const blue = rgb('#2f6bff');
  b.box(0, 0.007, 0, W * 0.92, 0.008, L * 0.95, CHASSIS);
  addFourWheels(b, W, L * 0.28, -L * 0.28, 0.0125);
  // Black-and-white cruiser: black lower shell, white doors, black hood and trunk
  b.box(0, 0.013, 0, W, 0.018, L, black);
  b.box(0, 0.015, -L * 0.02, W + 0.002, 0.014, L * 0.44, white);
  b.box(0, 0.014, L * 0.5, W * 0.96, 0.009, 0.006, CHASSIS);
  b.box(0, 0.014, -L * 0.5, W * 0.96, 0.009, 0.006, CHASSIS);
  b.taperedBox(0, 0.031, L * 0.3, W * 0.96, L * 0.3, W * 0.9, L * 0.26, 0.005, 0, black);
  b.taperedBox(0, 0.031, -L * 0.32, W * 0.96, L * 0.24, W * 0.9, L * 0.2, 0.006, 0, black);
  b.taperedBox(0, 0.031, -0.002, W * 0.88, L * 0.5, W * 0.7, L * 0.34, 0.019, -0.002, WIN_GLASS, { e: 0.35 });
  b.box(0, 0.049, -0.004, W * 0.68, 0.004, L * 0.3, white);
  // Roof light bar: red and blue halves flash in antiphase (shader emissive band 3.7..4.5 is the opposite phase)
  b.box(-0.013, 0.0545, -0.004, 0.02, 0.0085, 0.011, code3 ? red : rgb('#7f1d1d'), code3 ? { e: 3.2 } : undefined);
  b.box(0.013, 0.0545, -0.004, 0.02, 0.0085, 0.011, code3 ? blue : rgb('#1e3a8a'), code3 ? { e: 3.95 } : undefined);
  b.box(0, 0.0535, -0.004, 0.008, 0.006, 0.013, rgb('#e2e8f0'));
  // Door star
  b.box(0, 0.021, L * 0.1, W + 0.003, 0.006, 0.012, rgb('#facc15'));
  addHeadAndTailLights(b, W, L * 0.5 + 0.002, -L * 0.5 - 0.002, 0.018, 2.1, 1.8);
  return b.toGeometry();
}

function buildMedicCart(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.165, W = 0.068;
  const white = rgb('#f8fafc');
  const sky = rgb('#38bdf8');
  const crossRed = rgb('#ef4444');
  b.box(0, 0.008, 0, W * 0.92, 0.008, L * 0.95, CHASSIS);
  addFourWheels(b, W, L * 0.3, -L * 0.3, 0.012);

  b.box(0, 0.015, -L * 0.06, W, 0.048, L * 0.76, white);
  b.box(0, 0.026, -L * 0.06, W + 0.002, 0.009, L * 0.72, sky);
  // Red cross on roof & sides
  b.box(0, 0.064, -0.01, 0.01, 0.003, 0.026, crossRed);
  b.box(0, 0.064, -0.01, 0.026, 0.003, 0.01, crossRed);
  b.box(0, 0.042, -0.01, W + 0.003, 0.007, 0.02, crossRed);
  b.box(0, 0.042, -0.01, W + 0.003, 0.02, 0.007, crossRed);
  // Front cab
  b.taperedBox(0, 0.015, L * 0.38, W * 0.94, L * 0.22, W * 0.86, L * 0.15, 0.038, -0.006, white);
  b.box(0, 0.035, L * 0.4, W * 0.86, 0.015, L * 0.1, WIN_GLASS, { e: 0.4 });
  // [review-fix] Light bar: white and red lenses, unlit (the flash is a glow dot while responding, emergencyLights.ts)
  b.box(-0.014, 0.063, L * 0.24, 0.016, 0.01, 0.014, rgb('#eef2f7'));
  b.box(0.014, 0.063, L * 0.24, 0.016, 0.01, 0.014, rgb('#e23a3a'));
  addHeadAndTailLights(b, W, L * 0.49 + 0.001, -L * 0.44 - 0.001, 0.021, 2.3, 2.0);
  return b.toGeometry();
}

function buildHearse(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.17, W = 0.064;
  // Lifted obsidian-slate body (>22% luminance) with silver coach trim
  const obsidian = rgb('#3a404d');
  const silver = rgb('#cbd5e1');
  const roof = rgb('#4b5563');
  b.box(0, 0.008, 0, W * 0.92, 0.008, L * 0.95, CHASSIS);
  addFourWheels(b, W, L * 0.3, -L * 0.3, 0.012);
  // Lower body shell
  b.box(0, 0.014, 0, W, 0.018, L, obsidian);
  // Silver coach side beltline
  b.box(0, 0.025, 0, W + 0.002, 0.004, L * 0.9, silver);
  // Elongated rear funeral coach cabin + glass
  b.box(0, 0.032, -L * 0.11, W * 0.94, 0.022, L * 0.64, obsidian);
  b.box(0, 0.036, -L * 0.11, W * 0.96, 0.013, L * 0.46, WIN_GLASS, { e: 0.32 });
  // Front sloped hood & windshield
  b.taperedBox(0, 0.032, L * 0.34, W * 0.96, L * 0.28, W * 0.88, L * 0.22, 0.006, 0, obsidian);
  b.taperedBox(0, 0.034, L * 0.18, W * 0.88, L * 0.14, W * 0.78, L * 0.1, 0.017, -0.002, WIN_GLASS, { e: 0.32 });
  // Coach roof, subtle silver landau rails & roof crest
  b.box(0, 0.053, -L * 0.06, W * 0.86, 0.005, L * 0.68, roof);
  b.box(-W * 0.38, 0.057, -L * 0.1, 0.005, 0.003, L * 0.56, silver);
  b.box(W * 0.38, 0.057, -L * 0.1, 0.005, 0.003, L * 0.56, silver);
  b.box(0, 0.058, -L * 0.06, 0.012, 0.004, 0.024, silver);
  addHeadAndTailLights(b, W, L * 0.49 + 0.001, -L * 0.49 - 0.001, 0.019, 2.0, 1.8);
  return b.toGeometry();
}

// [feat-budget-emergency]
/**
 * Repair crew (sim role `repair_crew`): orange public-works utility truck with a white cab, a stowed boom and work
 * bucket, a cable drum on the bed and an amber light bar ([review-fix] unlit lenses; the flash is a glow dot while on a job).
 */
function buildRepairCrew(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.19, W = 0.072;
  const orange = rgb('#f97316');
  const white = rgb('#f8fafc');
  const steel = rgb('#94a3b8');
  const amber = rgb('#fbbf24');
  b.box(0, 0.008, 0, W * 0.92, 0.008, L * 0.95, CHASSIS);
  addFourWheels(b, W, L * 0.32, -L * 0.3, 0.013);
  // Cab (white) and utility bed (orange with white stripe and side lockers)
  b.taperedBox(0, 0.015, L * 0.34, W * 0.96, L * 0.28, W * 0.88, L * 0.2, 0.042, -0.006, white);
  b.box(0, 0.037, L * 0.38, W * 0.88, 0.015, L * 0.12, WIN_GLASS, { e: 0.4 });
  b.box(0, 0.015, -L * 0.14, W, 0.03, L * 0.6, orange);
  b.box(0, 0.026, -L * 0.14, W + 0.002, 0.006, L * 0.56, white);
  b.box(0, 0.032, -L * 0.14, W * 0.98, 0.004, L * 0.58, rgb('#c2410c'));
  // Cable drum and stowed boom with work bucket
  b.wheelX(0, 0.045, -L * 0.3, 0.014, 0.03, rgb('#1f2937'));
  b.box(0, 0.05, -L * 0.06, 0.008, 0.008, L * 0.5, steel);
  b.box(0, 0.046, L * 0.17, 0.02, 0.02, 0.02, amber);
  // [review-fix] Amber light bar on the cab roof: two unlit lenses (the flash is a glow dot while on a job)
  b.box(-0.013, 0.057, L * 0.33, 0.018, 0.009, 0.013, amber);
  b.box(0.013, 0.057, L * 0.33, 0.018, 0.009, 0.013, amber);
  addHeadAndTailLights(b, W, L * 0.5 + 0.001, -L * 0.45 - 0.001, 0.02, 2.3, 2.0);
  return b.toGeometry();
}
// [/feat-budget-emergency]

function buildSanitationTruck(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.205, W = 0.076;
  const green = rgb('#15803d');
  const white = rgb('#f1f5f9');
  const grey = rgb('#cbd5e1');
  const amber = rgb('#fbbf24');
  b.box(0, 0.009, 0, W * 0.9, 0.008, L * 0.96, CHASSIS);
  addFourWheels(b, W, L * 0.34, -L * 0.34, 0.013);
  // Dual rear tandem axles
  b.wheelX(-W * 0.46, 0.013, -L * 0.16, 0.013, 0.009, TIRE);
  b.wheelX(W * 0.46, 0.013, -L * 0.16, 0.013, 0.009, TIRE);

  // Emerald ribbed compactor body + safety stripes
  b.box(0, 0.017, -L * 0.05, W, 0.054, L * 0.52, green);
  b.box(0, 0.036, -L * 0.05, W + 0.002, 0.008, L * 0.48, P.yellow);
  b.box(0, 0.048, -L * 0.05, W + 0.002, 0.004, L * 0.48, white);
  // Sloped rear steel compactor hopper & compaction blade
  b.taperedBox(0, 0.018, -L * 0.40, W * 0.94, L * 0.18, W * 0.86, L * 0.11, 0.046, 0.012, grey);
  b.box(0, 0.014, -L * 0.49, W * 0.78, 0.006, 0.014, CHASSIS);
  // Cab-over white cabin + wrap windshield + chrome bumper + exhaust stack
  b.box(0, 0.016, L * 0.34, W * 0.95, 0.050, L * 0.25, white);
  b.box(0, 0.041, L * 0.41, W * 0.88, 0.018, L * 0.11, WIN_GLASS, { e: 0.4 });
  b.box(0, 0.018, L * 0.47, W * 0.98, 0.008, 0.008, grey);
  b.box(-W * 0.38, 0.022, L * 0.20, 0.007, 0.050, 0.007, grey);
  // Unlit twin amber roof work beacons (emergencyLights.ts flashes while on collection/curbside stops)
  b.box(-0.016, 0.066, L * 0.33, 0.014, 0.008, 0.014, amber);
  b.box(0.016, 0.066, L * 0.33, 0.014, 0.008, 0.014, amber);
  addHeadAndTailLights(b, W, L * 0.47 + 0.001, -L * 0.49 - 0.001, 0.022, 2.2, 2.0);
  return b.toGeometry();
}

function buildDumpTruck(loaded: boolean): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.215, W = 0.078;
  const cabYellow = rgb('#eab308');
  const bedSteel = rgb('#475569');
  const chrome = rgb('#cbd5e1');
  const amber = rgb('#fbbf24');
  b.box(0, 0.009, 0, W * 0.92, 0.009, L * 0.96, CHASSIS);
  // Heavy 6x4 axles (steer + tandem rear)
  addFourWheels(b, W, L * 0.35, -L * 0.35, 0.014);
  b.wheelX(-W * 0.46, 0.014, -L * 0.17, 0.014, 0.01, TIRE);
  b.wheelX(W * 0.46, 0.014, -L * 0.17, 0.014, 0.01, TIRE);

  // Heavy ribbed tipper dump bed + cab guard overhang + hydraulic lift cylinder
  b.box(0, 0.018, -L * 0.11, W, 0.044, L * 0.62, bedSteel, { top: shade(bedSteel, 0.72) });
  for (const rz of [-L * 0.30, -L * 0.12, L * 0.06]) {
    b.box(0, 0.020, rz, W + 0.004, 0.040, 0.012, shade(bedSteel, 1.15));
  }
  b.box(0, 0.062, L * 0.12, W * 0.96, 0.008, 0.022, bedSteel);
  b.box(0, 0.026, L * 0.19, 0.014, 0.026, 0.014, chrome);
  if (loaded) {
    // Mounded sorted waste / fill cargo rising cleanly above dump rails
    b.taperedBox(0, 0.056, -L * 0.10, W * 0.86, L * 0.56, W * 0.64, L * 0.42, 0.024, 0, rgb('#78716c'), {
      top: rgb('#8b6f4e'),
    });
    b.taperedBox(0, 0.062, -L * 0.16, W * 0.64, L * 0.34, W * 0.40, L * 0.22, 0.018, 0, rgb('#64748b'));
  }

  // Vocational yellow cab + hood + windshield + chrome bumper + twin vertical stacks + roof strobe lenses
  b.taperedBox(0, 0.017, L * 0.41, W * 0.94, L * 0.18, W * 0.86, L * 0.15, 0.026, -0.004, cabYellow);
  b.box(0, 0.017, L * 0.28, W * 0.94, 0.048, L * 0.18, cabYellow);
  b.box(0, 0.043, L * 0.35, W * 0.86, 0.017, L * 0.08, WIN_GLASS, { e: 0.4 });
  b.box(0, 0.016, L * 0.50, W * 0.98, 0.009, 0.008, chrome);
  b.box(-W * 0.39, 0.024, L * 0.19, 0.006, 0.052, 0.006, chrome);
  b.box(W * 0.39, 0.024, L * 0.19, 0.006, 0.052, 0.006, chrome);
  b.box(-0.015, 0.065, L * 0.28, 0.014, 0.008, 0.014, amber);
  b.box(0.015, 0.065, L * 0.28, 0.014, 0.008, 0.014, amber);
  b.box(0, 0.017, -L * 0.43, W * 0.92, 0.014, 0.010, bedSteel);
  addHeadAndTailLights(b, W, L * 0.50 + 0.001, -L * 0.453 - 0.001, 0.022, 2.2, 2.0);
  return b.toGeometry();
}

function buildSchoolBus(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.235, W = 0.076;
  const busYellow = rgb('#f59e0b');
  const whiteRoof = rgb('#f8fafc');
  const rubRail = rgb('#1e293b');
  const amber = rgb('#fbbf24');
  const red = rgb('#ef4444');
  b.box(0, 0.009, 0, W * 0.9, 0.008, L * 0.96, CHASSIS);
  addFourWheels(b, W, L * 0.34, -L * 0.32, 0.013);
  // Short conventional hood + grille
  b.taperedBox(0, 0.016, L * 0.42, W * 0.88, L * 0.15, W * 0.78, L * 0.12, 0.024, -0.004, busYellow);
  b.box(0, 0.016, L * 0.495, W * 0.92, 0.008, 0.008, rgb('#cbd5e1'));
  // Long bus coach body + white heat-reflective roof + black rub rails
  b.box(0, 0.016, -L * 0.05, W, 0.048, L * 0.82, busYellow);
  b.box(0, 0.064, -L * 0.05, W * 0.90, 0.005, L * 0.78, whiteRoof);
  b.box(0, 0.027, -L * 0.05, W + 0.002, 0.004, L * 0.80, rubRail);
  b.box(0, 0.036, -L * 0.05, W + 0.002, 0.003, L * 0.80, rubRail);
  // Continuous tinted side & front windows
  b.box(0, 0.042, -L * 0.04, W + 0.002, 0.016, L * 0.72, WIN_GLASS, { e: 0.42 });
  b.box(0, 0.041, L * 0.365, W * 0.86, 0.017, 0.01, WIN_GLASS, { e: 0.42 });
  // Rooftop alternating amber/red stop beacons (flashed while boarding at neighborhoods)
  b.box(-0.016, 0.069, L * 0.30, 0.013, 0.007, 0.012, amber);
  b.box(0.016, 0.069, L * 0.30, 0.013, 0.007, 0.012, red);
  addHeadAndTailLights(b, W, L * 0.50 + 0.001, -L * 0.46 - 0.001, 0.022, 2.2, 2.0);
  return b.toGeometry();
}

function buildCart(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.105, W = 0.054;
  const wheelWood = rgb('#5c4028');
  addFourWheels(b, W, L * 0.28, -L * 0.28, 0.013);
  b.box(0, 0.014, 0, W * 0.86, 0.014, L * 0.86, P.wood);
  // Canvas canopy
  b.taperedBox(0, 0.028, -0.004, W * 0.84, L * 0.72, W * 0.62, L * 0.68, 0.026, 0, WHITE, { t: 1 });
  b.box(-W * 0.28, 0.018, L * 0.46, 0.006, 0.006, 0.025, wheelWood);
  b.box(W * 0.28, 0.018, L * 0.46, 0.006, 0.006, 0.025, wheelWood);
  return b.toGeometry();
}

function buildFreightCar(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.34, W = 0.105;
  b.box(0, 0.006, 0, W * 0.84, 0.016, L * 0.96, P.steelDark);
  for (const bz of [-L * 0.3, L * 0.3]) {
    b.wheelX(-W * 0.39, 0.011, bz - 0.024, 0.011, 0.008, TIRE);
    b.wheelX(W * 0.39, 0.011, bz - 0.024, 0.011, 0.008, TIRE);
    b.wheelX(-W * 0.39, 0.011, bz + 0.024, 0.011, 0.008, TIRE);
    b.wheelX(W * 0.39, 0.011, bz + 0.024, 0.011, 0.008, TIRE);
  }
  // Stacked containers (bottom tinted, top fixed contrast color)
  b.box(0, 0.022, -L * 0.22, W * 0.86, 0.042, L * 0.44, WHITE, { t: 1 });
  b.box(0, 0.022, L * 0.23, W * 0.86, 0.042, L * 0.44, P.containers[1]);
  b.box(0, 0.064, 0, W * 0.86, 0.042, L * 0.48, P.containers[2]);
  return b.toGeometry();
}

function buildFerry(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.66, W = 0.25;
  // Pointed-bow navy/teal hull & white deck
  b.shipHull(L, W, -0.01, 0.048, 0.88, 0.72, rgb('#1e3a5f'), rgb('#cbd5e1'));
  // White lower & upper passenger decks
  b.box(0, 0.048, -0.02, W * 0.72, 0.056, L * 0.62, rgb('#f4f2ec'));
  b.box(0, 0.062, -0.02, W * 0.74, 0.014, L * 0.63, WHITE, { t: 1 });
  b.box(0, 0.078, -0.02, W * 0.73, 0.018, L * 0.56, WIN_GLASS, { e: 0.95 });
  // Second deck cabin
  b.box(0, 0.104, -0.03, W * 0.58, 0.044, L * 0.44, rgb('#f8fafc'));
  b.box(0, 0.122, -0.03, W * 0.59, 0.015, L * 0.38, WIN_GLASS, { e: 0.95 });
  // Pilothouse & mast
  b.box(0, 0.148, 0.04, W * 0.42, 0.034, 0.1, rgb('#e2e8f0'));
  b.box(0, 0.16, 0.075, W * 0.38, 0.014, 0.04, WIN_GLASS, { e: 0.95 });
  b.cylinderY(0, 0.182, 0.03, 0.007, 0.005, 0.042, P.steel);
  // Twin red funnels with dark caps
  for (const fx of [-W * 0.16, W * 0.16]) {
    b.box(fx, 0.122, -L * 0.2, 0.028, 0.05, 0.034, P.red);
    b.box(fx, 0.168, -L * 0.2, 0.03, 0.008, 0.036, rgb('#1e293b'));
  }
  // Bow & mast navigation lights
  b.box(0, 0.224, 0.03, 0.014, 0.012, 0.014, HL_COL, { e: 2.3 });
  b.box(0, 0.052, L * 0.42, 0.016, 0.012, 0.016, HL_COL, { e: 2.0 });
  return b.toGeometry();
}

function buildCargoShip(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 1.42, W = 0.41;
  // Red lower waterline hull + dark slate upper gunwale + steel cargo deck
  b.shipHull(L, W, -0.02, 0.042, 0.9, 0.82, P.red, rgb('#28323e'));
  b.box(0, 0.058, -L * 0.1, W * 1.12, 0.008, L * 0.7, WHITE);
  b.shipHull(L * 0.99, W * 1.01, 0.042, 0.095, 0.92, 0.84, rgb('#28323e'), rgb('#475569'));

  // 2x3x2 colorful stacked shipping containers matching ref1 & ref3
  const cols = P.containers;
  let ci = 0;
  for (let row = 0; row < 3; row++) {
    const cz = -0.14 + row * 0.22;
    for (let side = -1; side <= 1; side += 2) {
      const cx = side * 0.078;
      for (let tier = 0; tier < 2; tier++) {
        const y0 = 0.095 + tier * 0.068;
        b.box(cx, y0, cz, 0.125, 0.064, 0.195, cols[(ci++) % cols.length]);
      }
    }
  }

  // White 4-tier aft bridge superstructure & funnel
  b.box(0, 0.095, -L * 0.36, W * 0.68, 0.125, 0.22, rgb('#f2f0ea'));
  b.box(0, 0.22, -L * 0.35, W * 0.78, 0.032, 0.14, rgb('#f8fafc'));
  b.box(0, 0.23, -L * 0.33, W * 0.74, 0.016, 0.15, WIN_GLASS, { e: 0.9 });
  b.box(0, 0.15, -L * 0.34, W * 0.58, 0.014, 0.225, WIN_GLASS, { e: 0.85 });
  // Red/black funnel
  b.box(0, 0.22, -L * 0.42, 0.07, 0.072, 0.075, P.red);
  b.box(0, 0.292, -L * 0.42, 0.072, 0.018, 0.077, rgb('#1e293b'));
  // Foremast & beacon
  b.cylinderY(0, 0.095, L * 0.36, 0.01, 0.007, 0.13, P.steel);
  b.box(0, 0.225, L * 0.36, 0.016, 0.014, 0.016, HL_COL, { e: 2.2 });
  return b.toGeometry();
}

function buildBoat(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.32, W = 0.13;
  b.shipHull(L, W, -0.01, 0.036, 0.9, 0.7, rgb('#8a5a36'), rgb('#eae6dc'));
  b.box(0, 0.036, -0.03, W * 0.5, 0.025, 0.09, rgb('#f8fafc'));
  // Mast
  b.cylinderY(0, 0.036, 0.01, 0.006, 0.004, 0.22, rgb('#cbd5e1'));
  // Triangular mainsail & jib (tintable sail)
  b.tri([0, 0.068, 0.005], [0, 0.245, 0.005], [0.006, 0.07, -0.11], WHITE, 0, 1);
  b.tri([0, 0.245, 0.005], [0, 0.068, 0.005], [-0.006, 0.07, -0.11], shade(WHITE, 0.94), 0, 1);
  b.tri([0, 0.06, 0.015], [0, 0.21, 0.015], [0.004, 0.055, 0.13], WHITE, 0, 1);
  b.tri([0, 0.21, 0.015], [0, 0.06, 0.015], [-0.004, 0.055, 0.13], shade(WHITE, 0.94), 0, 1);
  b.box(0, 0.256, 0.01, 0.01, 0.01, 0.01, HL_COL, { e: 1.8 });
  return b.toGeometry();
}

function buildAirship(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const hullCol = rgb('#e2e8f0');
  b.ellipsoid(0, 0.16, 0, 0.14, 0.11, 0.42, hullCol, WHITE, 12, 8);
  // Tail fins
  b.box(0, 0.16, -0.35, 0.012, 0.22, 0.11, rgb('#94a3b8'));
  b.box(0, 0.16, -0.35, 0.26, 0.012, 0.11, rgb('#94a3b8'));
  // Suspended gondola with glowing windows
  b.box(0, 0.015, 0.02, 0.062, 0.044, 0.18, rgb('#475569'));
  b.box(0, 0.028, 0.02, 0.065, 0.016, 0.14, WIN_GLASS, { e: 0.9 });
  // Nav strobes
  b.box(0, 0.27, 0.0, 0.016, 0.014, 0.016, rgb('#ff2424'), { e: 2.4 });
  b.box(0, 0.16, 0.425, 0.016, 0.014, 0.016, HL_COL, { e: 2.4 });
  return b.toGeometry();
}

const SKIN_COL = rgb('#f2caa0');
const SHOE_COL = rgb('#26292e');
const TROUSER_COL = rgb('#344154');
const DENIM_COL = rgb('#2c4466');
const BELT_COL = rgb('#3b2c24');
const HAIR_DARK = rgb('#4a3325');
const LEATHER_DARK = rgb('#4e3222');
const STEEL_LIGHT = rgb('#cbd5e1');
const STEEL_MID = rgb('#64748b');
const GOLD_COL = rgb('#eab308');
const CREAM_ROBE = rgb('#f4efe6');

export interface HumanoidOpts {
  robe?: boolean;
  coatCol?: RGB;
  coatTint?: number;
  trouserCol?: RGB;
  hairCol?: RGB;
  helmet?: 'none' | 'safety' | 'mortarboard' | 'circlet' | 'steel' | 'hood' | 'wizard';
  prop?: 'none' | 'briefcase' | 'wrench' | 'ledger' | 'staff' | 'spear_shield' | 'bow_quiver' | 'mage_staff';
  /**
   * Civilian v2 figure with 8 per-instance looks (peopleLook.ts). When omitted the classic figure is
   * built exactly as before, so existing callers (soldier, archer, mage, militaryModels.ts) don't shift.
   * `helmet` / `prop` are ignored in v2; the civilian builders add their own headgear and props.
   */
  looks?: CivilianLooks;
}

/**
 * Shared humanoid body. Default (no `looks`): the classic soldier-compatible figure, unchanged.
 * With `looks`: the civilian v2 figure (inverted-taper torso, hair styles, per-look arms/legs).
 */
export function addHumanoidBase(b: VehicleGeoBuilder, opts: HumanoidOpts): void {
  if (opts.looks) {
    addCivilianFigure(b, opts, opts.looks);
    return;
  }
  const coatCol = opts.coatCol ?? WHITE;
  const coatTint = opts.coatTint ?? 1;
  const trouserCol = opts.trouserCol ?? TROUSER_COL;
  const hairCol = opts.hairCol ?? HAIR_DARK;
  const leftLegLimb: readonly [number, number, number] = [1.0, 0.040, 0.002];
  const rightLegLimb: readonly [number, number, number] = [-1.0, 0.040, 0.002];
  const leftArmLimb: readonly [number, number, number] = [-0.85, 0.073, 0];
  const rightArmLimb: readonly [number, number, number] = [0.85, 0.073, 0];

  // Shoes & legs (minY === 0)
  b.box(-0.008, 0.000, 0.002, 0.011, 0.008, 0.016, SHOE_COL, { limb: leftLegLimb });
  b.box(0.008, 0.000, 0.002, 0.011, 0.008, 0.016, SHOE_COL, { limb: rightLegLimb });
  b.box(-0.008, 0.008, 0, 0.010, 0.034, 0.012, trouserCol, { limb: leftLegLimb });
  b.box(0.008, 0.008, 0, 0.010, 0.034, 0.012, trouserCol, { limb: rightLegLimb });

  if (opts.robe) {
    // Robe skirt + upper tunic
    b.taperedBox(0, 0.014, 0, 0.038, 0.026, 0.030, 0.020, 0.030, 0, coatCol, { t: coatTint });
    b.taperedBox(0, 0.044, 0, 0.030, 0.020, 0.028, 0.018, 0.032, 0, coatCol, { t: coatTint });
    b.box(0, 0.043, 0, 0.032, 0.005, 0.021, BELT_COL);
  } else {
    // Coat / tunic torso + belt
    b.taperedBox(0, 0.040, 0, 0.032, 0.019, 0.029, 0.017, 0.036, 0, coatCol, { t: coatTint });
    b.box(0, 0.041, 0, 0.033, 0.006, 0.020, BELT_COL);
  }

  // Contralateral arms & hands
  b.box(-0.019, 0.050, 0, 0.009, 0.024, 0.010, coatCol, { t: coatTint, limb: leftArmLimb });
  b.box(-0.019, 0.043, 0, 0.008, 0.007, 0.009, SKIN_COL, { limb: leftArmLimb });
  b.box(0.019, 0.050, 0, 0.009, 0.024, 0.010, coatCol, { t: coatTint, limb: rightArmLimb });
  b.box(0.019, 0.043, 0, 0.008, 0.007, 0.009, SKIN_COL, { limb: rightArmLimb });

  // Neck & head
  b.box(0, 0.076, 0, 0.010, 0.004, 0.010, SKIN_COL);
  b.box(0, 0.080, 0, 0.021, 0.020, 0.021, SKIN_COL);

  // Headgear / hair
  if (opts.helmet === 'safety') {
    b.box(0, 0.096, 0.001, 0.025, 0.004, 0.027, rgb('#e2b23a'));
    b.taperedBox(0, 0.100, 0, 0.023, 0.023, 0.017, 0.017, 0.008, 0, rgb('#eab308'));
  } else if (opts.helmet === 'mortarboard') {
    b.box(0, 0.095, -0.001, 0.022, 0.006, 0.022, hairCol);
    b.box(0, 0.101, 0, 0.030, 0.004, 0.030, rgb('#1e293b'));
    b.box(0.013, 0.096, 0.011, 0.004, 0.006, 0.004, GOLD_COL);
  } else if (opts.helmet === 'circlet') {
    b.box(0, 0.096, -0.001, 0.022, 0.007, 0.022, hairCol);
    b.box(0, 0.096, 0, 0.023, 0.004, 0.023, GOLD_COL);
  } else if (opts.helmet === 'steel') {
    b.box(0, 0.094, 0, 0.024, 0.007, 0.024, STEEL_MID);
    b.taperedBox(0, 0.101, 0, 0.023, 0.023, 0.016, 0.016, 0.007, 0, STEEL_LIGHT);
  } else if (opts.helmet === 'hood') {
    b.taperedBox(0, 0.093, -0.002, 0.024, 0.025, 0.019, 0.020, 0.011, -0.002, coatCol, { t: coatTint });
  } else if (opts.helmet === 'wizard') {
    b.box(0, 0.096, 0, 0.034, 0.004, 0.034, coatCol, { t: coatTint });
    b.cylinderY(0, 0.100, -0.001, 0.013, 0.002, 0.026, coatCol, 6, 0, coatTint);
  } else {
    b.box(0, 0.096, -0.001, 0.022, 0.008, 0.022, hairCol);
  }

  // Accessories / props
  if (opts.prop === 'briefcase') {
    b.box(0.023, 0.026, 0.002, 0.007, 0.017, 0.022, LEATHER_DARK, { limb: rightArmLimb });
  } else if (opts.prop === 'wrench') {
    b.box(0.020, 0.044, 0.012, 0.005, 0.006, 0.022, STEEL_LIGHT, { limb: rightArmLimb });
  } else if (opts.prop === 'ledger') {
    b.box(-0.021, 0.043, 0.009, 0.012, 0.005, 0.016, rgb('#f4ebdc'), { limb: leftArmLimb });
  } else if (opts.prop === 'staff') {
    b.cylinderY(0.022, 0.004, 0.006, 0.0025, 0.0025, 0.096, GOLD_COL, 6, 0, 0, rightArmLimb);
    b.box(0.022, 0.098, 0.006, 0.009, 0.009, 0.009, GOLD_COL, { limb: rightArmLimb });
  } else if (opts.prop === 'spear_shield') {
    // Kite shield on left arm + upright spear on right arm
    b.taperedBox(-0.024, 0.038, 0.006, 0.005, 0.022, 0.005, 0.026, 0.028, 0, coatCol, { t: coatTint, limb: leftArmLimb });
    b.box(-0.026, 0.048, 0.006, 0.003, 0.014, 0.014, STEEL_LIGHT, { limb: leftArmLimb });
    b.cylinderY(0.022, 0.012, 0.006, 0.0022, 0.0022, 0.092, LEATHER_DARK, 6, 0, 0, rightArmLimb);
    b.cylinderY(0.022, 0.104, 0.006, 0.0045, 0.0005, 0.016, STEEL_LIGHT, 4, 0, 0, rightArmLimb);
  } else if (opts.prop === 'bow_quiver') {
    // Back quiver + curved bow on left arm
    b.box(-0.005, 0.046, -0.013, 0.011, 0.028, 0.009, LEATHER_DARK);
    b.box(-0.022, 0.036, 0.010, 0.004, 0.036, 0.006, rgb('#92400e'), { limb: leftArmLimb });
    b.box(-0.022, 0.036, 0.007, 0.002, 0.036, 0.002, CREAM_ROBE, { limb: leftArmLimb });
  } else if (opts.prop === 'mage_staff') {
    b.cylinderY(0.022, 0.004, 0.006, 0.0025, 0.0025, 0.095, LEATHER_DARK, 6, 0, 0, rightArmLimb);
    b.box(0.022, 0.099, 0.006, 0.011, 0.013, 0.011, rgb('#c084fc'), { e: 1.6, limb: rightArmLimb });
  }
}

// ---------------------------------------------------------------------------------------------
// Civilian figure v2: one mesh, 8 looks (see peopleLook.ts). Skin, hair, trousers and accents
// come from per-instance palettes; optional parts carry a hide mask and collapse in the shader.
// ---------------------------------------------------------------------------------------------

type Limb = readonly [number, number, number];
export type HairStyle = 'short' | 'long' | 'bald';
export type ArmPose = 'swing' | 'fwd';

/** Per-look body configuration for a civilian mesh (8 entries each, indexed by look). */
export interface CivilianLooks {
  hair: readonly HairStyle[];
  armR: readonly ArmPose[];
  armL: readonly ArmPose[];
  /** Looks drawn in the seated pose (thighs forward, shins down; seat contact at SEAT_HIP_Y). */
  seated?: readonly number[];
}

/** Hide mask: hidden in every look where `vis(look)` is false. */
function hideWhere(vis: (look: number) => boolean): number {
  let m = 0;
  for (let l = 0; l < 8; l++) if (!vis(l)) m |= 1 << l;
  return m;
}
const ALL_HIDDEN = 0xff;

const CIV_LEG_L: Limb = [1.0, 0.040, 0.002];
const CIV_LEG_R: Limb = [-1.0, 0.040, 0.002];
const CIV_ARM_L: Limb = [-0.85, 0.0705, 0];
const CIV_ARM_R: Limb = [0.85, 0.0705, 0];
const CIV_SHOULDER_X = 0.0195;
const CIV_SHOULDER_Y = 0.0705;
const CIV_SLEEVE = 0.0235;
const CIV_HAND = 0.0068;
/** Bottom of a hanging (swing-pose) hand. */
const CIV_HAND_Y0 = CIV_SHOULDER_Y - CIV_SLEEVE - CIV_HAND;
const CIV_ARM_FWD = (40 * Math.PI) / 180;
const PROP_DARK = rgb('#2c2d33');

/** Centre of a forward-posed hand (side -1 = left, +1 = right) for props held in front. */
function civHandFwd(side: number): V3 {
  const reach = CIV_SLEEVE + CIV_HAND * 0.5;
  return [side * CIV_SHOULDER_X, CIV_SHOULDER_Y - Math.cos(CIV_ARM_FWD) * reach, Math.sin(CIV_ARM_FWD) * reach];
}

interface PartOpts {
  top?: RGB;
  side?: RGB;
  t?: number;
  limb?: Limb;
}

/** Oriented box: centre plus three right-handed half-extent axis vectors (same face order as box()). */
function obox(b: VehicleGeoBuilder, c: V3, ex: V3, ey: V3, ez: V3, color: RGB, opts: PartOpts = {}): void {
  const P3 = (sx: number, sy: number, sz: number): V3 => [
    c[0] + sx * ex[0] + sy * ey[0] + sz * ez[0],
    c[1] + sx * ex[1] + sy * ey[1] + sz * ez[1],
    c[2] + sx * ex[2] + sy * ey[2] + sz * ez[2],
  ];
  const p000 = P3(-1, -1, -1), p100 = P3(1, -1, -1), p110 = P3(1, -1, 1), p010 = P3(-1, -1, 1);
  const p001 = P3(-1, 1, -1), p101 = P3(1, 1, -1), p111 = P3(1, 1, 1), p011 = P3(-1, 1, 1);
  const top = opts.top ?? color;
  const side = opts.side ?? shade(color, 0.92);
  const t = opts.t ?? 0;
  const limb = opts.limb ?? ([0, 0, 0] as const);
  b.quad(p001, p011, p111, p101, top, 0, t, limb);
  b.quad(p010, p110, p111, p011, side, 0, t, limb);
  b.quad(p100, p000, p001, p101, side, 0, t, limb);
  b.quad(p110, p100, p101, p111, side, 0, t, limb);
  b.quad(p000, p010, p011, p001, side, 0, t, limb);
  b.quad(p000, p100, p110, p010, shade(side, 0.75), 0, t, limb);
}

/** Square-section rod from a to c (leashes, shafts, planks). */
function rod(b: VehicleGeoBuilder, a: V3, c: V3, th: number, color: RGB, opts: PartOpts = {}): void {
  const d: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  const u: V3 = [d[0] / len, d[1] / len, d[2] / len];
  const ref: V3 = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  // x = ref × u (normalised), z = x × u  => (x, u, z) right-handed
  let x: V3 = [ref[1] * u[2] - ref[2] * u[1], ref[2] * u[0] - ref[0] * u[2], ref[0] * u[1] - ref[1] * u[0]];
  const xl = Math.hypot(x[0], x[1], x[2]) || 1;
  x = [x[0] / xl, x[1] / xl, x[2] / xl];
  const z: V3 = [x[1] * u[2] - x[2] * u[1], x[2] * u[0] - x[0] * u[2], x[0] * u[1] - x[1] * u[0]];
  const h = th * 0.5;
  obox(
    b,
    [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2],
    [x[0] * h, x[1] * h, x[2] * h],
    [u[0] * len * 0.5, u[1] * len * 0.5, u[2] * len * 0.5],
    [z[0] * h, z[1] * h, z[2] * h],
    color,
    opts
  );
}

/** Static arm angled forward from the shoulder (sleeve + hand). */
function armForward(b: VehicleGeoBuilder, side: number, sleeveCol: RGB, sleeveT: number, mask: number): void {
  const ca = Math.cos(CIV_ARM_FWD), sa = Math.sin(CIV_ARM_FWD);
  const down: V3 = [0, -ca, sa];
  const at = (dist: number): V3 => [side * CIV_SHOULDER_X, CIV_SHOULDER_Y + down[1] * dist, down[2] * dist];
  const axes = (hx: number, hy: number, hz: number): [V3, V3, V3] => [[hx, 0, 0], [0, ca * hy, -sa * hy], [0, sa * hz, ca * hz]];
  const [sx, sy, sz] = axes(0.0039, CIV_SLEEVE * 0.5, 0.0044);
  obox(b, at(CIV_SLEEVE * 0.5), sx, sy, sz, sleeveCol, { t: sleeveT });
  const [hx, hy, hz] = axes(0.0036, CIV_HAND * 0.5, 0.0041);
  obox(b, at(CIV_SLEEVE + CIV_HAND * 0.5), hx, hy, hz, WHITE, { t: peopleCode(ROLE_SKIN, mask) });
}

function addCivilianFigure(b: VehicleGeoBuilder, opts: HumanoidOpts, L: CivilianLooks): void {
  const seated = new Set(L.seated ?? []);
  const coatCol = opts.coatCol ?? WHITE;
  const coatCode = (m = 0): number => peopleCode(opts.coatTint === 0 ? ROLE_PLAIN : ROLE_COAT, m);
  const trCol = opts.trouserCol ?? WHITE;
  const trCode = (m = 0): number => peopleCode(opts.trouserCol ? ROLE_PLAIN : ROLE_TROUSER, m);
  const stand = hideWhere((l) => !seated.has(l));
  const sit = hideWhere((l) => seated.has(l));

  // Standing legs + shoes (minY === 0), contralateral swing
  if (stand !== ALL_HIDDEN) {
    for (const [sx, limb] of [[-1, CIV_LEG_L], [1, CIV_LEG_R]] as const) {
      b.box(sx * 0.0062, 0, 0.0025, 0.0095, 0.0075, 0.0165, SHOE_COL, { t: peopleCode(ROLE_PLAIN, stand), limb });
      b.box(sx * 0.0062, 0.0075, 0, 0.0092, 0.033, 0.0115, trCol, { t: trCode(stand), limb });
    }
  }
  // Seated legs: thighs forward from the seat, shins down, feet together
  if (sit !== ALL_HIDDEN) {
    b.box(0, 0.034, 0.009, 0.021, 0.009, 0.024, trCol, { t: trCode(sit) });
    b.box(0, 0.017, 0.0195, 0.020, 0.019, 0.010, trCol, { t: trCode(sit), top: shade(trCol, 0.9) });
    b.box(0, 0.011, 0.023, 0.021, 0.0065, 0.016, SHOE_COL, { t: peopleCode(ROLE_PLAIN, sit) });
  }

  if (opts.robe) {
    b.taperedBox(0, 0.012, 0, 0.036, 0.025, 0.028, 0.019, 0.032, 0, coatCol, { t: coatCode() });
    b.taperedBox(0, 0.044, 0, 0.028, 0.019, 0.0315, 0.0185, 0.028, 0, coatCol, { t: coatCode() });
    b.box(0, 0.042, 0, 0.0295, 0.005, 0.0205, BELT_COL, { t: peopleCode(ROLE_PLAIN) });
  } else {
    // Shoulders wider than hips (inverted taper) so the silhouette reads as a person, not a pin
    b.taperedBox(0, 0.038, 0, 0.026, 0.0165, 0.0315, 0.0185, 0.034, 0, coatCol, { t: coatCode() });
  }

  // Arms: swinging (with hands) and/or static forward poses, per look
  for (const side of [-1, 1] as const) {
    const poses = side < 0 ? L.armL : L.armR;
    const limb = side < 0 ? CIV_ARM_L : CIV_ARM_R;
    const mSwing = hideWhere((l) => poses[l] === 'swing');
    const mFwd = hideWhere((l) => poses[l] === 'fwd');
    if (mSwing !== ALL_HIDDEN) {
      b.box(side * CIV_SHOULDER_X, CIV_SHOULDER_Y - CIV_SLEEVE, 0, 0.0078, CIV_SLEEVE + 0.0005, 0.0088, coatCol, { t: coatCode(mSwing), limb });
      b.box(side * CIV_SHOULDER_X, CIV_HAND_Y0, 0, 0.0072, CIV_HAND, 0.0082, WHITE, { t: peopleCode(ROLE_SKIN, mSwing), limb });
    }
    if (mFwd !== ALL_HIDDEN) armForward(b, side, coatCol, coatCode(mFwd), mFwd);
  }

  // Head (slightly large, miniature charm) + hair
  b.box(0, 0.072, 0, 0.021, 0.022, 0.020, WHITE, { t: peopleCode(ROLE_SKIN) });
  const hTop = hideWhere((l) => L.hair[l] !== 'bald');
  const hShort = hideWhere((l) => L.hair[l] === 'short');
  const hLong = hideWhere((l) => L.hair[l] === 'long');
  if (hTop !== ALL_HIDDEN) b.box(0, 0.0895, -0.001, 0.0232, 0.007, 0.0222, WHITE, { t: peopleCode(ROLE_HAIR, hTop) });
  if (hShort !== ALL_HIDDEN) b.box(0, 0.0785, -0.0094, 0.0228, 0.0145, 0.004, WHITE, { t: peopleCode(ROLE_HAIR, hShort) });
  if (hLong !== ALL_HIDDEN) b.box(0, 0.063, -0.0098, 0.0236, 0.030, 0.005, WHITE, { t: peopleCode(ROLE_HAIR, hLong) });
}

function addUmbrella(b: VehicleGeoBuilder, mask: number): void {
  const h = civHandFwd(1);
  const apex: V3 = [0.005, 0.1215, 0.009];
  rod(b, [h[0], h[1] - 0.003, h[2]], apex, 0.0022, PROP_DARK, { t: peopleCode(ROLE_PLAIN, mask) });
  // Canopy: a shallow 7-panel cone (one triangle per panel; same winding as cylinderY sides)
  const seg = 7, r = 0.033, cy = 0.109;
  const tip: V3 = [apex[0], cy + 0.0125, apex[2]];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const b0: V3 = [apex[0] + Math.cos(a0) * r, cy, apex[2] + Math.sin(a0) * r];
    const b1: V3 = [apex[0] + Math.cos(a1) * r, cy, apex[2] + Math.sin(a1) * r];
    b.tri(b0, tip, b1, i % 2 ? shade(WHITE, 0.9) : WHITE, 0, peopleCode(ROLE_ACCENT, mask));
  }
}

function addDogOnLeash(b: VehicleGeoBuilder, mask: number): void {
  const dogT = peopleCode(ROLE_DOG, mask);
  const dx = 0.031;
  b.box(dx, 0.0095, 0.041, 0.0085, 0.009, 0.022, WHITE, { t: dogT });
  b.box(dx, 0.0145, 0.055, 0.0085, 0.0095, 0.0095, WHITE, { t: dogT });
  rod(b, [dx, 0.016, 0.031], [dx, 0.026, 0.025], 0.0026, WHITE, { t: dogT });
  // Front and hind leg pairs swing in opposition with the owner's stride
  b.box(dx, 0, 0.047, 0.0085, 0.0098, 0.0035, WHITE, { t: dogT, limb: [1.0, 0.0098, 0.047] });
  b.box(dx, 0, 0.034, 0.0085, 0.0098, 0.0035, WHITE, { t: dogT, limb: [-1.0, 0.0098, 0.034] });
  rod(b, civHandFwd(1), [dx, 0.021, 0.0535], 0.0013, PROP_DARK, { t: peopleCode(ROLE_PLAIN, mask) });
}

function addStroller(b: VehicleGeoBuilder, mask: number): void {
  const acc = peopleCode(ROLE_ACCENT, mask);
  const pl = peopleCode(ROLE_PLAIN, mask);
  const h = civHandFwd(1);
  const hz = h[2] + 0.002;
  b.box(0, h[1] - 0.0015, hz, 0.036, 0.003, 0.003, PROP_DARK, { t: pl });
  b.box(0, 0.015, 0.043, 0.020, 0.0155, 0.026, WHITE, { t: acc });
  b.taperedBox(0, 0.0305, 0.0365, 0.020, 0.013, 0.016, 0.007, 0.011, -0.002, shade(WHITE, 0.82), { t: acc });
  b.box(0, 0, 0.034, 0.022, 0.0085, 0.0075, TIRE, { t: pl });
  b.box(0, 0, 0.052, 0.022, 0.0085, 0.0075, TIRE, { t: pl });
}

/** Bag carried in a swinging hand (side -1 left, +1 right). */
function addHandBag(b: VehicleGeoBuilder, side: number, mask: number, role = ROLE_ACCENT, col: RGB = WHITE, sz = [0.0048, 0.0125, 0.0135]): void {
  b.box(side * (CIV_SHOULDER_X + 0.0005), CIV_HAND_Y0 - sz[1] + 0.0025, 0.001, sz[0], sz[1], sz[2], col, {
    t: peopleCode(role, mask),
    limb: side < 0 ? CIV_ARM_L : CIV_ARM_R,
  });
}

function addBackpack(b: VehicleGeoBuilder, mask: number, role = ROLE_ACCENT): void {
  b.box(0, 0.045, -0.0128, 0.0205, 0.0235, 0.0085, WHITE, { t: peopleCode(role, mask) });
}

const S = 'short', LG = 'long', BALD = 'bald', SW = 'swing', FW = 'fwd';

/**
 * Pedestrian looks: 0 casual, 1 handbag, 2 cap, 3 umbrella, 4 backpack, 5 backpack + long hair,
 * 6 handbag + cap, 7 seated. (Dog and stroller live in the commuter mesh: there are ~4x fewer
 * commuters on screen, so their hidden triangles cost less there.)
 */
export const PEDESTRIAN_LOOKS: CivilianLooks = {
  hair: [S, LG, S, LG, S, LG, S, LG],
  armR: [SW, SW, SW, FW, SW, SW, SW, FW],
  armL: [SW, SW, SW, SW, SW, SW, SW, FW],
  seated: [LOOK_SEATED],
};

function buildPedestrian(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  addHumanoidBase(b, { looks: PEDESTRIAN_LOOKS });
  addHandBag(b, -1, onlyIn(LOOK_BAG, 6));
  // Cap: crown + forward brim
  b.box(0, 0.0935, -0.001, 0.0244, 0.0068, 0.0236, WHITE, { t: peopleCode(ROLE_ACCENT, onlyIn(LOOK_HAT, 6)) });
  b.box(0, 0.0935, 0.0135, 0.0205, 0.0026, 0.0095, WHITE, { t: peopleCode(ROLE_ACCENT, onlyIn(LOOK_HAT, 6)) });
  addUmbrella(b, onlyIn(LOOK_UMBRELLA));
  addBackpack(b, onlyIn(LOOK_BACKPACK, 5));
  return b.toGeometry();
}

/**
 * Commuter looks: 0-2 briefcase (2 + fedora), 3 umbrella, 4 backpack, 5 dog walker, 6 stroller,
 * 7 seated + newspaper. Looks 5-6 drop the shirt and tie: pedestrians.ts dresses them casually.
 */
export const COMMUTER_LOOKS: CivilianLooks = {
  hair: [S, LG, S, LG, S, LG, S, LG],
  armR: [SW, SW, SW, FW, SW, FW, FW, FW],
  armL: [SW, SW, SW, SW, SW, SW, FW, FW],
  seated: [LOOK_SEATED],
};

function buildCommuter(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  addHumanoidBase(b, { looks: COMMUTER_LOOKS });
  // Shirt front + tie under the suit jacket
  const office = onlyIn(0, 1, 2, 3, 4, 7);
  b.box(0, 0.058, 0.0086, 0.009, 0.0135, 0.0022, CREAM_ROBE, { t: peopleCode(ROLE_PLAIN, office) });
  b.box(0, 0.0515, 0.0098, 0.0032, 0.0175, 0.0014, WHITE, { t: peopleCode(ROLE_ACCENT, office) });
  addHandBag(b, 1, onlyIn(0, 1, 2), ROLE_PLAIN, LEATHER_DARK, [0.0062, 0.0165, 0.021]);
  addHandBag(b, -1, onlyIn(LOOK_UMBRELLA), ROLE_PLAIN, LEATHER_DARK, [0.0062, 0.0165, 0.021]);
  // Fedora
  const felt = rgb('#2f2b29');
  b.box(0, 0.0935, -0.001, 0.0225, 0.0095, 0.0215, felt, { t: peopleCode(ROLE_PLAIN, onlyIn(LOOK_HAT)) });
  b.box(0, 0.0925, -0.001, 0.034, 0.0022, 0.032, shade(felt, 1.15), { t: peopleCode(ROLE_PLAIN, onlyIn(LOOK_HAT)) });
  addUmbrella(b, onlyIn(LOOK_UMBRELLA));
  addBackpack(b, onlyIn(LOOK_BACKPACK), ROLE_PLAIN);
  addDogOnLeash(b, onlyIn(LOOK_DOG));
  addStroller(b, onlyIn(LOOK_STROLLER));
  // Newspaper across the lap when seated
  b.box(0, 0.0465, 0.017, 0.03, 0.0018, 0.0145, rgb('#ece7dc'), { t: peopleCode(ROLE_PLAIN, onlyIn(LOOK_SEATED)) });
  return b.toGeometry();
}

/** Worker looks: hair short 0-3 / long 4-7; props wrench, toolbox, shoulder plank, clipboard. */
export const WORKER_LOOKS: CivilianLooks = {
  hair: [S, S, S, S, LG, LG, LG, LG],
  armR: [SW, SW, FW, FW, SW, SW, FW, FW],
  armL: [SW, SW, SW, SW, SW, SW, SW, SW],
};

function buildWorker(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  addHumanoidBase(b, { trouserCol: DENIM_COL, looks: WORKER_LOOKS });
  // Reflective vest band + hard hat
  b.box(0, 0.052, 0, 0.0322, 0.0045, 0.0196, rgb('#fde047'), { t: peopleCode(ROLE_PLAIN) });
  const hat = rgb('#f2b51d');
  b.box(0, 0.0915, 0.0012, 0.0265, 0.0035, 0.028, shade(hat, 0.92), { t: peopleCode(ROLE_PLAIN) });
  b.taperedBox(0, 0.095, 0, 0.0245, 0.0245, 0.017, 0.017, 0.009, 0, hat, { t: peopleCode(ROLE_PLAIN) });
  // Wrench (swinging right hand)
  b.box(CIV_SHOULDER_X, CIV_HAND_Y0 - 0.002, 0.008, 0.0045, 0.0055, 0.02, STEEL_LIGHT, { t: peopleCode(ROLE_PLAIN, onlyIn(0, 4)), limb: CIV_ARM_R });
  // Toolbox (swinging left hand)
  addHandBag(b, -1, onlyIn(1, 5), ROLE_PLAIN, rgb('#c2410c'), [0.0075, 0.012, 0.021]);
  // Plank over the shoulder, steadied by the forward right hand
  const hp = civHandFwd(1);
  rod(b, [hp[0] - 0.002, hp[1] + 0.001, hp[2] + 0.016], [hp[0] - 0.004, 0.094, -0.036], 0.0052, P.woodLight, { t: peopleCode(ROLE_PLAIN, onlyIn(2, 6)) });
  // Clipboard held in front
  b.box(hp[0] - 0.006, hp[1] - 0.004, hp[2] + 0.004, 0.014, 0.017, 0.0024, rgb('#efe6d2'), { t: peopleCode(ROLE_PLAIN, onlyIn(3, 7)) });
  return b.toGeometry();
}

/** Scholar looks: hair varies; ledger (even looks) or scroll (odd looks). */
export const SCHOLAR_LOOKS: CivilianLooks = {
  hair: [S, S, LG, LG, S, LG, S, LG],
  armR: [SW, SW, SW, SW, SW, SW, SW, SW],
  armL: [SW, SW, SW, SW, SW, SW, SW, SW],
};

function buildScholar(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  addHumanoidBase(b, { robe: true, looks: SCHOLAR_LOOKS });
  // Mortarboard + gold tassel
  const navy = rgb('#1e293b');
  b.box(0, 0.0895, -0.001, 0.0226, 0.0068, 0.0222, navy, { t: peopleCode(ROLE_PLAIN) });
  b.box(0, 0.0963, 0, 0.031, 0.0032, 0.031, navy, { t: peopleCode(ROLE_PLAIN) });
  b.box(0.0135, 0.0905, 0.0125, 0.0028, 0.0062, 0.0028, GOLD_COL, { t: peopleCode(ROLE_PLAIN) });
  // Ledger in the left hand / scroll in the right hand
  b.box(-CIV_SHOULDER_X - 0.0015, CIV_HAND_Y0 - 0.002, 0.006, 0.0105, 0.0045, 0.015, rgb('#f4ebdc'), { t: peopleCode(ROLE_PLAIN, onlyIn(0, 2, 4, 6)), limb: CIV_ARM_L, top: rgb('#7c2d12') });
  rod(b, [CIV_SHOULDER_X, CIV_HAND_Y0 + 0.002, -0.006], [CIV_SHOULDER_X, CIV_HAND_Y0 + 0.002, 0.014], 0.0042, rgb('#efe2c4'), { t: peopleCode(ROLE_PLAIN, onlyIn(1, 3, 5, 7)), limb: CIV_ARM_R });
  return b.toGeometry();
}

/** Priest looks: short / long / bald; staff in most looks, an open book held forward in 4-5. */
export const PRIEST_LOOKS: CivilianLooks = {
  hair: [S, LG, BALD, S, LG, BALD, S, BALD],
  armR: [SW, SW, SW, SW, FW, FW, SW, SW],
  armL: [SW, SW, SW, SW, FW, FW, SW, SW],
};

function buildPriest(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  addHumanoidBase(b, { robe: true, coatCol: CREAM_ROBE, coatTint: 0, looks: PRIEST_LOOKS });
  // Tintable ceremonial stole + gold circlet
  b.box(0, 0.022, 0.0108, 0.0095, 0.05, 0.0035, WHITE, { t: peopleCode(ROLE_COAT) });
  b.box(0, 0.0885, 0, 0.0226, 0.0038, 0.0216, GOLD_COL, { t: peopleCode(ROLE_PLAIN) });
  // Staff + finial in the swinging right hand
  const staffMask = onlyIn(0, 1, 2, 3, 6, 7);
  b.cylinderY(CIV_SHOULDER_X + 0.003, 0.004, 0.006, 0.0025, 0.0025, 0.094, GOLD_COL, 5, 0, peopleCode(ROLE_PLAIN, staffMask), CIV_ARM_R);
  b.box(CIV_SHOULDER_X + 0.003, 0.098, 0.006, 0.0085, 0.0085, 0.0085, GOLD_COL, { t: peopleCode(ROLE_PLAIN, staffMask), limb: CIV_ARM_R });
  // Open book held in both forward hands
  const hb = civHandFwd(1);
  b.box(0, hb[1] + 0.001, hb[2] + 0.002, 0.026, 0.003, 0.016, rgb('#f6efe0'), { t: peopleCode(ROLE_PLAIN, onlyIn(4, 5)), side: rgb('#7c2d12') });
  return b.toGeometry();
}

function buildAvatar(): THREE.BufferGeometry {
  // Radiant champion: civ-tinted tunic and cape (classic 0..1 tint, not the looks scheme), golden armour
  const b = new VehicleGeoBuilder();
  const wingLimb: Limb = [0.65, -0.095, 0];
  const glow = rgb('#fef08a');
  const legL: Limb = [0.9, 0.046, 0.002];
  const legR: Limb = [-0.9, 0.046, 0.002];
  const armL: Limb = [-0.7, 0.084, 0];
  const armR: Limb = [0.7, 0.084, 0];
  // Greaves + sabatons (minY === 0)
  for (const [x, limb] of [[-0.010, legL], [0.010, legR]] as const) {
    b.box(x, 0, 0.002, 0.013, 0.010, 0.019, shade(GOLD_COL, 0.78), { limb });
    b.box(x, 0.010, 0, 0.012, 0.038, 0.014, GOLD_COL, { limb });
  }
  // Tunic skirt, breastplate, cape
  b.taperedBox(0, 0.030, 0, 0.040, 0.026, 0.033, 0.022, 0.022, 0, WHITE, { t: 1 });
  b.taperedBox(0, 0.052, 0, 0.033, 0.021, 0.042, 0.024, 0.032, 0, GOLD_COL, { top: shade(GOLD_COL, 1.08) });
  b.taperedBox(0, 0.020, -0.0145, 0.046, 0.004, 0.038, 0.004, 0.064, 0.001, WHITE, { t: 1, side: shade(WHITE, 0.82) });
  // Arms + radiant greatsword with a gold guard
  b.box(-0.0265, 0.050, 0, 0.011, 0.034, 0.012, GOLD_COL, { limb: armL });
  b.box(0.0265, 0.050, 0, 0.011, 0.034, 0.012, GOLD_COL, { limb: armR });
  b.box(0.027, 0.056, 0.016, 0.005, 0.075, 0.009, glow, { e: 1.2, limb: armR });
  b.box(0.027, 0.058, 0.016, 0.004, 0.003, 0.02, GOLD_COL, { limb: armR });
  // Face, golden hair, crown, floating halo
  b.box(0, 0.084, 0, 0.022, 0.022, 0.021, rgb('#f3d2a8'));
  b.box(0, 0.1, -0.002, 0.0235, 0.0075, 0.0225, rgb('#e9c46a'));
  b.box(0, 0.088, -0.0105, 0.0235, 0.016, 0.004, rgb('#e9c46a'));
  b.taperedBox(0, 0.104, 0, 0.022, 0.021, 0.026, 0.025, 0.007, 0, GOLD_COL);
  b.cylinderY(0, 0.124, 0, 0.019, 0.019, 0.004, glow, 10, 1.2);
  // Swept luminous wings
  b.tri([-0.012, 0.088, -0.012], [-0.076, 0.135, -0.026], [-0.045, 0.065, -0.020], glow, 1.2, 0, wingLimb);
  b.tri([-0.012, 0.088, -0.012], [-0.045, 0.065, -0.020], [-0.076, 0.135, -0.026], glow, 1.2, 0, wingLimb);
  b.tri([0.012, 0.088, -0.012], [0.076, 0.135, -0.026], [0.045, 0.065, -0.020], glow, 1.2, 0, wingLimb);
  b.tri([0.012, 0.088, -0.012], [0.045, 0.065, -0.020], [0.076, 0.135, -0.026], glow, 1.2, 0, wingLimb);
  return b.toGeometry();
}

function buildParadeFloat(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  addFourWheels(b, 0.10, 0.06, -0.06, 0.014);
  b.box(0, 0.014, 0, 0.105, 0.028, 0.17, WHITE, { t: 1 });
  b.box(0, 0.042, 0, 0.095, 0.012, 0.155, GOLD_COL);
  // Festive pavilion pillars & canopy
  for (const [px, pz] of [[-0.038, -0.058], [0.038, -0.058], [-0.038, 0.058], [0.038, 0.058]]) {
    b.box(px, 0.054, pz, 0.010, 0.050, 0.010, rgb('#f43f5e'));
  }
  b.taperedBox(0, 0.104, 0, 0.102, 0.16, 0.072, 0.12, 0.024, 0, rgb('#38bdf8'));
  b.box(0, 0.128, 0, 0.022, 0.018, 0.022, GOLD_COL, { e: 0.9 });
  return b.toGeometry();
}

/** The six stripes of the rainbow flag in order, red first (= the outside of an arch, the top of a flag). */
const PRIDE_STRIPES = ['#e0322f', '#f08a24', '#f4d433', '#2f9e4f', '#2b62c4', '#7a3fa0'].map((h) => rgb(h));

/** The five stripes of the transgender pride flag, outside in. */
const TRANS_STRIPES = ['#5bcefa', '#f5a9b8', '#ffffff', '#f5a9b8', '#5bcefa'].map((h) => rgb(h));
/** The arrow of the Progress Pride flag, from the outer edge to the hoist. */
const PROGRESS_ARROW = ['#1f1d1f', '#7a4a22', '#5bcefa', '#f5a9b8', '#ffffff'].map((h) => rgb(h));

/** Someone dancing on a float with both arms up. */
function addFloatDancer(b: VehicleGeoBuilder, x: number, z: number, skin: RGB, top: RGB, legs: RGB, turn: number): void {
  const y = 0.052;
  b.box(x, y, z, 0.010, 0.022, 0.008, legs, { rotY: turn });
  b.box(x, y + 0.022, z, 0.013, 0.02, 0.009, top, { rotY: turn });
  b.box(x, y + 0.043, z, 0.009, 0.011, 0.009, skin, { rotY: turn, top: rgb('#3a2a22') });
  for (const k of [-1, 1]) b.box(x + k * 0.0085 * Math.cos(turn), y + 0.036, z + k * 0.0085 * Math.sin(turn), 0.0035, 0.024, 0.0035, skin);
}

/**
 * [feat-pride] A Pride float: a white flatbed with flower trim, an arch over the deck, people dancing and a flag at the
 * back. One kind has the rainbow arch and a Progress flag, the other the colours of the transgender flag on both.
 */
function buildPrideFloat(trans = false): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const cols = trans ? TRANS_STRIPES : PRIDE_STRIPES;
  const n = cols.length;
  addFourWheels(b, 0.10, 0.06, -0.06, 0.014);
  b.box(0, 0.014, 0, 0.105, 0.028, 0.17, WHITE, { t: 1 });
  b.box(0, 0.042, 0, 0.098, 0.010, 0.162, rgb('#f7f3ea'));
  // a skirt in the colours round the flatbed, front to back, and flower balls along both edges of the deck
  const step = 0.162 / n;
  for (let i = 0; i < n; i++) {
    for (const x of [-0.0535, 0.0535]) b.box(x, 0.012, 0.081 - (i + 0.5) * step, 0.004, 0.034, step, cols[i]);
    for (const x of [-0.047, 0.047]) b.box(x, 0.052, 0.079 - (i + 0.5) * 0.158 / n, 0.013, 0.011, 0.017, cols[i]);
  }
  // the arch spans the deck in nested bands, seen from the front and the back
  const steps = 8;
  const zF = 0.02;
  const zB = -0.004;
  const y0 = 0.054;
  const band = 0.0312 / n;
  for (let s = 0; s < n; s++) {
    const ro = 0.05 - s * band;
    const ri = ro - band;
    for (let k = 0; k < steps; k++) {
      const a0 = (k / steps) * Math.PI;
      const a1 = ((k + 1) / steps) * Math.PI;
      const p = (r: number, a: number, z: number): [number, number, number] => [Math.cos(a) * r, y0 + Math.sin(a) * r * 1.6, z];
      b.quad(p(ri, a0, zF), p(ro, a0, zF), p(ro, a1, zF), p(ri, a1, zF), cols[s], 0.12);
      b.quad(p(ro, a0, zB), p(ri, a0, zB), p(ri, a1, zB), p(ro, a1, zB), cols[s], 0.12);
      if (s === 0) b.quad(p(ro, a0, zF), p(ro, a0, zB), p(ro, a1, zB), p(ro, a1, zF), cols[0]);
      if (s === n - 1) b.quad(p(ri, a0, zB), p(ri, a0, zF), p(ri, a1, zF), p(ri, a1, zB), cols[n - 1]);
    }
  }
  // dancers: two in front of the arch, two behind it
  addFloatDancer(b, -0.02, 0.054, rgb('#8a5a3c'), trans ? rgb('#f4d433') : rgb('#ffffff'), rgb('#3b4a78'), 0.3);
  addFloatDancer(b, 0.021, 0.05, rgb('#e8b48c'), rgb('#e0559a'), rgb('#4a4f5a'), -0.4);
  addFloatDancer(b, -0.022, -0.034, rgb('#c98a5e'), rgb('#2f9e9a'), rgb('#e9e2d2'), 0.8);
  addFloatDancer(b, 0.018, -0.038, rgb('#5c3a28'), rgb('#f08a24'), rgb('#6a4a8a'), 0);
  // the flag at the back, first stripe on top
  const fz = -0.072;
  const h = 0.057;
  const top = 0.178;
  b.box(0, 0.052, fz, 0.006, 0.13, 0.006, WHITE);
  for (let s = 0; s < n; s++) b.box(0.041, top - ((s + 1) * h) / n, fz, 0.076, h / n, 0.003, cols[s]);
  if (!trans) {
    PROGRESS_ARROW.forEach((col, i) => {
      const half = (h / 2) * (1 - i * 0.18);
      const tip = 0.003 + 0.042 - i * 0.0078;
      const my = top - h / 2;
      const d = 0.0021 + i * 0.0006;
      b.tri([0.003, my - half, fz + d], [tip, my, fz + d], [0.003, my + half, fz + d], col);
      b.tri([0.003, my + half, fz - d], [tip, my, fz - d], [0.003, my - half, fz - d], col);
    });
  }
  return b.toGeometry();
}

/**
 * [feat-pride] The long rainbow flag people carry flat between them at the head of a Pride parade: six stripes along its
 * length (red on the right-hand side of the march), sagging a little between the bearers. The bearers are ordinary people.
 */
function buildPrideBanner(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const W = 0.24;
  const L = 0.56;
  const n = 8;
  const y = (i: number, s: number): number => 0.072 + 0.006 * Math.cos((i / n) * Math.PI * 6) - 0.012 * (1 - Math.abs(s - 3) / 3);
  for (let s = 0; s < 6; s++) {
    const x0 = W / 2 - (s * W) / 6;
    const x1 = W / 2 - ((s + 1) * W) / 6;
    for (let i = 0; i < n; i++) {
      const z0 = -L / 2 + (i * L) / n;
      const z1 = -L / 2 + ((i + 1) * L) / n;
      b.quad([x0, y(i, s), z0], [x1, y(i, s + 1), z0], [x1, y(i + 1, s + 1), z1], [x0, y(i + 1, s), z1], PRIDE_STRIPES[s]);
      b.quad([x0, y(i + 1, s) - 0.002, z1], [x1, y(i + 1, s + 1) - 0.002, z1], [x1, y(i, s + 1) - 0.002, z0], [x0, y(i, s) - 0.002, z0], PRIDE_STRIPES[s]);
    }
  }
  return b.toGeometry();
}

function buildWildlife(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const fawn = rgb('#9c6b43');
  const belly = rgb('#dfd2bb');
  const antler = rgb('#5c4028');
  const legFL: readonly [number, number, number] = [0.85, 0.028, 0.022];
  const legFR: readonly [number, number, number] = [-0.85, 0.028, 0.022];
  const legBL: readonly [number, number, number] = [-0.85, 0.028, -0.022];
  const legBR: readonly [number, number, number] = [0.85, 0.028, -0.022];

  // 4 slender deer legs (minY === 0)
  b.box(-0.010, 0, 0.022, 0.007, 0.029, 0.007, fawn, { limb: legFL });
  b.box(0.010, 0, 0.022, 0.007, 0.029, 0.007, fawn, { limb: legFR });
  b.box(-0.010, 0, -0.022, 0.007, 0.029, 0.007, fawn, { limb: legBL });
  b.box(0.010, 0, -0.022, 0.007, 0.029, 0.007, fawn, { limb: legBR });

  // Deer body + cream underbelly + white tail
  b.box(0, 0.028, 0, 0.028, 0.022, 0.062, fawn);
  b.box(0, 0.027, 0, 0.024, 0.006, 0.054, belly);
  b.box(0, 0.040, -0.033, 0.009, 0.010, 0.009, belly);

  // Neck, head, ears & branching antlers
  b.taperedBox(0, 0.044, 0.028, 0.016, 0.016, 0.013, 0.013, 0.022, 0.008, fawn);
  b.box(0, 0.062, 0.040, 0.014, 0.013, 0.022, fawn);
  b.box(-0.008, 0.075, 0.036, 0.004, 0.016, 0.004, antler);
  b.box(0.008, 0.075, 0.036, 0.004, 0.016, 0.004, antler);
  b.box(-0.012, 0.084, 0.036, 0.009, 0.004, 0.004, antler);
  b.box(0.012, 0.084, 0.036, 0.009, 0.004, 0.004, antler);
  return b.toGeometry();
}

/** Visual scale per archetype so vehicles read against 1-tile lanes at zoom 2-3. */
const ARCHETYPE_SCALE: Partial<Record<ArchetypeId, number>> = {
  sedan: 1.5, taxi: 1.5, van: 1.5, delivery_van: 1.5, cart: 1.5,
  truck: 1.35, bus: 1.35, bus_trailer: 1.35, fire_engine: 1.35, police_car: 1.5, police_car_code3: 1.5, medic_cart: 1.4, sanitation_truck: 1.35, dump_truck: 1.38, dump_truck_loaded: 1.38, school_bus: 1.35,
  // [feat-budget-emergency]
  repair_crew: 1.35,
  // [/feat-budget-emergency]
  hearse: 1.42,
  pride_float: 2.0, pride_float_trans: 2.0, // read next to people and cars from the usual zoom
  tram: 1.15, ferry: 1.9, cargo_ship: 1.75, boat: 1.6,
  pedestrian: 1.18, commuter: 1.18, worker: 1.18, scholar: 1.18, priest: 1.18,
};
/** Archetypes whose aLimb pivots (y,z in model space) must be scaled together with the positions. */
const SCALE_LIMB_PIVOTS = new Set<ArchetypeId>(['pedestrian', 'commuter', 'worker', 'scholar', 'priest']);

export function createArchetypeGeometries(): Record<ArchetypeId, THREE.BufferGeometry> {
  const raw = createRawGeometries();
  for (const id of Object.keys(raw) as ArchetypeId[]) {
    const k = ARCHETYPE_SCALE[id];
    if (k && k !== 1) {
      raw[id].scale(k, k, k);
      if (SCALE_LIMB_PIVOTS.has(id)) {
        const al = raw[id].getAttribute('aLimb') as THREE.BufferAttribute;
        for (let i = 0; i < al.count; i++) al.setXYZ(i, al.getX(i), al.getY(i) * k, al.getZ(i) * k);
        al.needsUpdate = true;
      }
      raw[id].computeBoundingSphere();
      raw[id].computeBoundingBox();
    }
  }
  return raw;
}

function createRawGeometries(): Record<ArchetypeId, THREE.BufferGeometry> {
  return {
    sedan: buildSedan(false),
    taxi: buildSedan(true),
    van: buildVan(false),
    delivery_van: buildVan(true),
    truck: buildTruck(),
    bus: buildBus(),
    fire_engine: buildFireEngine(),
    police_car: buildPoliceCar(false),
    police_car_code3: buildPoliceCar(true),
    medic_cart: buildMedicCart(),
    sanitation_truck: buildSanitationTruck(),
    cart: buildCart(),
    tram: transitGeometry(() => new VehicleGeoBuilder(), buildTramSection),
    train_loco: transitGeometry(() => new VehicleGeoBuilder(), buildTrainLoco),
    train_coach: transitGeometry(() => new VehicleGeoBuilder(), buildTrainCoach),
    freight_car: buildFreightCar(),
    ferry: buildFerry(),
    cargo_ship: buildCargoShip(),
    boat: buildBoat(),
    airship: buildAirship(),
    pedestrian: buildPedestrian(),
    commuter: buildCommuter(),
    worker: buildWorker(),
    scholar: buildScholar(),
    priest: buildPriest(),
    avatar: buildAvatar(),
    parade_float: buildParadeFloat(),
    pride_float: buildPrideFloat(),
    pride_float_trans: buildPrideFloat(true),
    pride_banner: buildPrideBanner(),
    wildlife: buildWildlife(),
    ...createMilitaryGeometries(() => new VehicleGeoBuilder()),
    train_cab: transitGeometry(() => new VehicleGeoBuilder(), buildTrainCab),
    emu_cab: transitGeometry(() => new VehicleGeoBuilder(), buildEmuCab),
    emu_car: transitGeometry(() => new VehicleGeoBuilder(), buildEmuCar),
    freight_loco: transitGeometry(() => new VehicleGeoBuilder(), buildFreightLoco),
    tank_car: transitGeometry(() => new VehicleGeoBuilder(), buildTankCar),
    hopper_car: transitGeometry(() => new VehicleGeoBuilder(), buildHopperCar),
    bus_trailer: transitGeometry(() => new VehicleGeoBuilder(), buildBusTrailer),
    subway_cab: transitGeometry(() => new VehicleGeoBuilder(), buildSubwayCab),
    subway_car: transitGeometry(() => new VehicleGeoBuilder(), buildSubwayCar),
    // [feat-budget-emergency]
    repair_crew: buildRepairCrew(),
    // [/feat-budget-emergency]
    hearse: buildHearse(),
    dump_truck: buildDumpTruck(false),
    dump_truck_loaded: buildDumpTruck(true),
    school_bus: buildSchoolBus(),
  };
}
