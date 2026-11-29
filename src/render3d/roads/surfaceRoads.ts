/**
 * Surface Road Kits (all 10 RoadStyle values), Roundabout, Toll Booth,
 * Pedestrian Street, Canal, and Road Overlays (crossings, stops, subway stairs,
 * potholes, streetlamps & night light pools).
 */
import { CardinalDir8, RoadStyle, Tile } from '../../types.ts';
import { getEffectiveRoadStyle } from '../../sim/constants.ts';
import { crosswalkSitesAtTile } from '../../sim/pedestrianNet.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { RAIL_GAUGE_HALF, RAIL_TRACK_OFFSET, nearOnly } from './railGeom.ts';
import { ROAD_LIFT, WATER_Y, hash01, tileBaseY } from '../coords3d.ts';
import { GeoBatch, RGB, V3, mix, rgb, shade } from '../geoKit.ts';
import { emitBroadleafTree } from '../vegetation3d.ts';
import { overpassLift, overpassSpanAt } from './overpassGeometry.ts';
import {
  buildRoadSpline,
  computeRoadTileTopology,
  roadWidthSpec,
  surfaceRoadYAt,
} from './splines.ts';

// Shared palette
const C = {
  asphalt: rgb('#495059'),
  asphaltDark: rgb('#3d434b'),
  asphaltHwy: rgb('#383f48'),
  sidewalk: rgb('#c4beb0'),
  sidewalkJoint: rgb('#b8ae9e'),
  curb: rgb('#8f8a80'),
  curbDark: rgb('#8f8778'),
  white: rgb('#f1f5f9'),
  yellow: rgb('#facc15'),
  // Dirt
  dirt: rgb('#b58d5e'),
  dirtGrain: rgb('#a07a50'),
  dirtRut: rgb('#76593a'),
  grassVerge: rgb('#65a43c'),
  grassVergeDark: rgb('#518930'),
  woodFence: rgb('#7a4820'),
  // Cobble
  cobbleBase: rgb('#bdb094'),
  cobbleA: rgb('#d4c5a8'),
  cobbleB: rgb('#b3a386'),
  cobbleC: rgb('#a39376'),
  iron: rgb('#1e293b'),
  lampMetal: rgb('#8b95a3'), // galvanised metal (catenary-era fittings)
  // AD round 3 V1 / AD6: cast-iron slate poles, small dark heads over an always-lit warm lens
  lampPole: rgb('#4b535d'),
  lampHead: rgb('#2f343a'),
  shelterFrame: rgb('#5a6470'),
  shelterRoof: rgb('#9fc4d8'),
  advert: rgb('#eef3f6'),
  // Tree avenue / bike green / 4lane
  medianGrass: rgb('#5a9c39'),
  shrub: rgb('#3b7a32'),
  bikeTrack: rgb('#c45d3c'),
  busLane: rgb('#b8453a'),
  benchWood: rgb('#8b5a2b'),
  // Bus tram
  transitBed: rgb('#7a8390'),
  railSteel: rgb('#d2dbe6'),
  catenaryMetal: rgb('#94a3b8'),
  // Highway
  jerseyBase: rgb('#9aa3ae'),
  jerseyCap: rgb('#e2e8f0'),
  // Lamps & Emissives
  warmLamp: rgb('#fef08a'),
  coolLamp: rgb('#e0f2fe'),
  lampPool: rgb('#c4beb0'), // = sidewalk tone so the pool is invisible by day
  // Roundabout / Flowers / Fountain
  flowerRed: rgb('#e11d48'),
  flowerGold: rgb('#f59e0b'),
  flowerPink: rgb('#f472b6'),
  stone: rgb('#cfc8b8'),
  fountainWater: rgb('#38bdf8'),
  // Toll & Stops & Subway & Crossing
  tollCanopy: rgb('#d97706'),
  boothWhite: rgb('#f8fafc'),
  glassTint: rgb('#93c5fd'),
  busBlue: rgb('#2563eb'),
  tramAmber: rgb('#f59e0b'),
  subwayCyan: rgb('#22d3ee'),
  greenBeacon: rgb('#4ade80'),
  redBeacon: rgb('#ef4444'),
  timberCrossing: rgb('#78451e'),
  // Canal & Pedestrian
  canalStone: rgb('#8d8980'),
  canalCoping: rgb('#d8d2c2'),
  canalWater: rgb('#0e7490'),
  paverA: rgb('#e0d6c3'),
  paverB: rgb('#d2c5ae'),
  paverC: rgb('#c2b298'),
  umbrellaRed: rgb('#e11d48'),
  umbrellaBlue: rgb('#0284c7'),
  leaf: rgb('#46983b'),
};

/**
 * Custom sloped curb/parapet strip along a polyline: emits true sloped quads
 * with zero stair-stepping across sloped tiles.
 */
export function emitSlopedCurb(
  g: GeoBatch,
  pts: V3[],
  offset: number,
  hTop: number,
  hBot: number,
  thick: number,
  sideCol: RGB,
  topCol: RGB = shade(sideCol, 1.08)
): void {
  if (pts.length < 2) return;
  const hw = thick * 0.5;
  const outerHi: V3[] = [];
  const innerHi: V3[] = [];
  const outerLo: V3[] = [];
  const innerLo: V3[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const pPrev = pts[Math.max(0, i - 1)];
    const pNext = pts[Math.min(pts.length - 1, i + 1)];
    let dx = pNext[0] - pPrev[0];
    let dz = pNext[2] - pPrev[2];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const nx = -dz;
    const nz = dx;
    const oOff = offset + hw;
    const iOff = offset - hw;
    outerHi.push([p[0] + nx * oOff, p[1] + hTop, p[2] + nz * oOff]);
    innerHi.push([p[0] + nx * iOff, p[1] + hTop, p[2] + nz * iOff]);
    outerLo.push([p[0] + nx * oOff, p[1] + hBot, p[2] + nz * oOff]);
    innerLo.push([p[0] + nx * iOff, p[1] + hBot, p[2] + nz * iOff]);
  }
  const darkSide = shade(sideCol, 0.88);
  for (let i = 0; i < pts.length - 1; i++) {
    // Top face
    g.quad(innerHi[i], outerHi[i], outerHi[i + 1], innerHi[i + 1], topCol);
    // Outer (+nx) face
    g.quad(outerLo[i], outerLo[i + 1], outerHi[i + 1], outerHi[i], sideCol);
    // Inner (-nx) face
    g.quad(innerLo[i + 1], innerLo[i], innerHi[i], innerHi[i + 1], darkSide);
  }
  // End caps
  g.quad(outerLo[0], outerHi[0], innerHi[0], innerLo[0], darkSide);
  const last = pts.length - 1;
  g.quad(innerLo[last], innerHi[last], outerHi[last], outerLo[last], darkSide);
}

/** Emits a disc / octagon in XZ at (cx, y(px, pz), cz) so discs conform cleanly to terrain slopes. */
function emitDisc(
  g: GeoBatch,
  cx: number,
  y: number | ((px: number, pz: number) => number),
  cz: number,
  r: number,
  seg: number,
  col: RGB,
  e = 0
): void {
  const yFn = typeof y === 'function' ? y : () => y;
  const cy = yFn(cx, cz);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const x0 = cx + Math.cos(a0) * r;
    const z0 = cz + Math.sin(a0) * r;
    const x1 = cx + Math.cos(a1) * r;
    const z1 = cz + Math.sin(a1) * r;
    const p0: V3 = [x0, yFn(x0, z0), z0];
    const p1: V3 = [x1, yFn(x1, z1), z1];
    g.tri([cx, cy, cz], p1, p0, col, e);
  }
}

/** Soft two-step warm light pool: blends with pavement by day, faint glow at night. */
function emitLampPool(
  g: GeoBatch,
  cx: number,
  y: number | ((px: number, pz: number) => number),
  cz: number,
  r: number,
  col: RGB = C.lampPool
): void {
  const yFn = typeof y === 'function' ? y : () => y;
  emitDisc(g, cx, yFn, cz, r, 10, col, 2.025);
  emitDisc(g, cx, (px, pz) => yFn(px, pz) + 0.0004, cz, r * 0.55, 10, col, 2.05);
}

/** Emits a flat annular ring in XZ plane. */
function emitRing(
  g: GeoBatch,
  cx: number,
  y: number,
  cz: number,
  rIn: number,
  rOut: number,
  seg: number,
  col: RGB,
  e = 0
): void {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    const i0: V3 = [cx + c0 * rIn, y, cz + s0 * rIn];
    const o0: V3 = [cx + c0 * rOut, y, cz + s0 * rOut];
    const o1: V3 = [cx + c1 * rOut, y, cz + s1 * rOut];
    const i1: V3 = [cx + c1 * rIn, y, cz + s1 * rIn];
    g.quad(i0, i1, o1, o0, col, e);
  }
}

function emitDashedRibbon(
  g: GeoBatch,
  pts: V3[],
  width: number,
  col: RGB,
  lift: number,
  offset = 0,
  dashLen = 0.14,
  gapLen = 0.12
): void {
  if (pts.length < 2) return;
  const cycle = dashLen + gapLen;
  let distAcc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const segLen = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (segLen < 1e-4) continue;
    let d = 0;
    while (d < segLen) {
      const mod = (distAcc + d) % cycle;
      if (mod < dashLen) {
        const take = Math.min(segLen - d, dashLen - mod);
        const u0 = d / segLen;
        const u1 = (d + take) / segLen;
        const p0: V3 = [a[0] + (b[0] - a[0]) * u0, a[1] + (b[1] - a[1]) * u0, a[2] + (b[2] - a[2]) * u0];
        const p1: V3 = [a[0] + (b[0] - a[0]) * u1, a[1] + (b[1] - a[1]) * u1, a[2] + (b[2] - a[2]) * u1];
        g.ribbon([p0, p1], width, col, lift, offset);
        d += take;
      } else {
        d += Math.min(segLen - d, cycle - mod);
      }
    }
    distAcc += segLen;
  }
}

function emitStreetLamp(
  ctx: ChunkBuildContext,
  x: number,
  y: number,
  z: number,
  height: number,
  style: 'vintage' | 'modern' | 'double' | 'highway',
  armDirX = 0,
  armDirZ = 0,
  poolY?: number | ((px: number, pz: number) => number),
  skipPole = false,
  poleCol?: RGB
): void {
  const solid = ctx.batches.solid;
  const metal = ctx.batches.metal;
  const emis = ctx.batches.emissive;

  if (style === 'vintage') {
    // Cast-iron lantern: plinth, slim shaft, glowing lantern body under a small pointed cap and finial
    solid.cylinder(x, y, z, 0.018, 0.035, C.lampPole, 6);
    metal.cylinder(x, y + 0.035, z, 0.009, height - 0.06, C.lampPole, 6);
    emis.box(x, y + height - 0.045, z, 0.016, 0.024, 0.016, C.warmLamp, { e: 1.0 });
    solid.cylinder(x, y + height - 0.021, z, 0.014, 0.016, C.lampHead, 4, 0);
    solid.box(x, y + height - 0.049, z, 0.019, 0.004, 0.019, C.lampHead);
    if (poolY !== undefined) {
      emitLampPool(emis, x, poolY, z, 0.16);
    }
    return;
  }

  if (style === 'double') {
    metal.cylinder(x, y, z, 0.012, height, C.lampPole, 6);
    const lx = armDirX !== 0 || armDirZ !== 0 ? armDirX : 1;
    const lz = armDirX !== 0 || armDirZ !== 0 ? armDirZ : 0;
    const span = 0.085;
    metal.box(x, y + height - 0.015, z, Math.abs(lx) * span * 2 + 0.012, 0.008, Math.abs(lz) * span * 2 + 0.012, C.lampPole);
    for (const s of [-1, 1]) {
      const hx = x + lx * span * s;
      const hz = z + lz * span * s;
      // Lens body (lit sides read from the iso camera) under a thin dark cap
      emis.box(hx, y + height - 0.03, hz, 0.012, 0.009, 0.012, C.warmLamp, { e: 1.0 });
      solid.box(hx, y + height - 0.021, hz, 0.016, 0.004, 0.016, C.lampHead);
    }
    if (poolY !== undefined) {
      emitLampPool(emis, x, poolY, z, 0.20);
    }
    return;
  }

  // modern / highway single arm: slim cobra head, about 0.6x the old glowing slab
  const col = poleCol ?? (style === 'highway' ? C.catenaryMetal : C.lampPole);
  const bulbCol = style === 'highway' ? C.coolLamp : C.warmLamp;
  if (!skipPole) metal.cylinder(x, y, z, 0.012, height, col, 6);
  const ax = x + armDirX * 0.07;
  const az = z + armDirZ * 0.07;
  metal.box((x + ax) * 0.5, y + height - 0.012, (z + az) * 0.5, Math.abs(armDirX) * 0.14 + 0.012, 0.007, Math.abs(armDirZ) * 0.14 + 0.012, col);
  const hl = 0.022, hw = 0.013;
  const hsx = Math.abs(armDirX) > 0 ? hl : hw, hsz = Math.abs(armDirX) > 0 ? hw : hl;
  emis.box(ax, y + height - 0.021, az, hsx * 0.8, 0.007, hsz * 0.8, bulbCol, { e: 1.0 });
  solid.box(ax, y + height - 0.014, az, hsx, 0.005, hsz, C.lampHead);
  if (poolY !== undefined) {
    emitLampPool(emis, ax, poolY, az, 0.18, style === 'highway' ? C.asphaltHwy : C.lampPool);
  }
}

function emitBench(g: GeoBatch, cx: number, y: number, cz: number, rotY: number): void {
  g.box(cx, y + 0.022, cz, 0.09, 0.012, 0.04, C.benchWood, { rotY });
  g.box(cx, y + 0.036, cz, 0.09, 0.024, 0.012, C.benchWood, { rotY });
  g.box(cx, y, cz, 0.08, 0.022, 0.032, C.iron, { rotY });
}

function emitSidewalkPlanter(gSolid: GeoBatch, x: number, y: number, z: number, w: number, d: number): void {
  nearOnly(gSolid, () => {
    gSolid.box(x, y, z, w, 0.018, d, C.stone, { noBottom: true });
    gSolid.box(x, y + 0.018, z, w * 0.78, 0.012, d * 0.78, C.shrub, { noBottom: true });
  });
}

function emitSidewalkBench(gSolid: GeoBatch, x: number, y: number, z: number, ns: boolean): void {
  nearOnly(gSolid, () => {
    gSolid.box(x, y + 0.014, z, ns ? 0.028 : 0.086, 0.008, ns ? 0.086 : 0.028, C.benchWood, { noBottom: true });
    gSolid.box(x, y, z, ns ? 0.02 : 0.072, 0.014, ns ? 0.072 : 0.02, C.iron, { noBottom: true });
  });
}

function emitSidewalkBin(gSolid: GeoBatch, x: number, y: number, z: number): void {
  nearOnly(gSolid, () => {
    gSolid.cylinder(x, y, z, 0.014, 0.034, rgb('#3d4a52'), 5, 0.014, C.iron);
  });
}

function emitSidewalkBollard(gSolid: GeoBatch, x: number, y: number, z: number): void {
  nearOnly(gSolid, () => {
    gSolid.cylinder(x, y, z, 0.007, 0.034, C.iron, 5);
  });
}

function emitSidewalkBikeRack(gMetal: GeoBatch, x: number, y: number, z: number, ns: boolean): void {
  nearOnly(gMetal, () => {
    gMetal.box(x, y, z, ns ? 0.018 : 0.074, 0.006, ns ? 0.074 : 0.018, C.lampPole, { noBottom: true });
    for (const off of [-0.024, 0, 0.024]) {
      const bx = x + (ns ? 0 : off);
      const bz = z + (ns ? off : 0);
      gMetal.box(bx, y + 0.006, bz, ns ? 0.014 : 0.004, 0.018, ns ? 0.004 : 0.014, C.lampPole, { noBottom: true });
    }
  });
}

function emitSidewalkKioskOrMailbox(gSolid: GeoBatch, x: number, y: number, z: number, isKiosk: boolean, ns: boolean): void {
  nearOnly(gSolid, () => {
    if (isKiosk) {
      gSolid.box(x, y, z, ns ? 0.032 : 0.048, 0.052, ns ? 0.048 : 0.032, C.shelterFrame, { top: C.tollCanopy, noBottom: true });
    } else {
      gSolid.box(x, y, z, 0.024, 0.036, 0.024, C.busBlue, { top: shade(C.busBlue, 1.12), noBottom: true });
    }
  });
}

function emitSidewalkCafeSet(gSolid: GeoBatch, gMetal: GeoBatch, x: number, y: number, z: number): void {
  nearOnly(gSolid, () => {
    gSolid.box(x, y + 0.02, z, 0.032, 0.005, 0.032, C.paverA, { noBottom: true });
    gSolid.box(x - 0.024, y, z, 0.014, 0.014, 0.014, C.benchWood, { noBottom: true });
    gSolid.box(x + 0.024, y, z, 0.014, 0.014, 0.014, C.benchWood, { noBottom: true });
  });
  nearOnly(gMetal, () => {
    gMetal.box(x, y, z, 0.006, 0.02, 0.006, C.iron, { noBottom: true });
  });
}

/** Straight-run memo for crosswalkSitesAtTile, one per chunk build (the context object is new per build). */
const crosswalkRunMemos = new WeakMap<ChunkBuildContext, Map<number, number>>();
function crosswalkRunMemo(ctx: ChunkBuildContext): Map<number, number> {
  let m = crosswalkRunMemos.get(ctx);
  if (!m) {
    m = new Map();
    crosswalkRunMemos.set(ctx, m);
  }
  return m;
}

function emitZebraCrosswalk(g: GeoBatch, cx: number, y: number, cz: number, dx: number, dz: number, halfWidth: number, medianGap = 0): void {
  const rx = -dz;
  const rz = dx;
  const stripes = 5;
  const span = halfWidth * 1.65;
  const step = span / stripes;
  const rotY = Math.atan2(dz, dx);
  for (let i = 0; i < stripes; i++) {
    const off = -span * 0.5 + (i + 0.5) * step;
    if (medianGap > 0 && Math.abs(off) < medianGap) continue;
    g.box(cx + rx * off, y, cz + rz * off, 0.11, 0.002, step * 0.52, C.white, { rotY, noBottom: true });
  }
}

function emitOneWayArrow(g: GeoBatch, cx: number, y: number, cz: number, dir: CardinalDir8, scale = 1): void {
  const vecs: Record<CardinalDir8, [number, number]> = {
    0: [0, -1],
    1: [Math.SQRT1_2, -Math.SQRT1_2],
    2: [1, 0],
    3: [Math.SQRT1_2, Math.SQRT1_2],
    4: [0, 1],
    5: [-Math.SQRT1_2, Math.SQRT1_2],
    6: [-1, 0],
    7: [-Math.SQRT1_2, -Math.SQRT1_2],
  };
  const [dx, dz] = vecs[dir];
  const rx = -dz;
  const rz = dx;
  const shaftBack = -0.13 * scale;
  const shaftFront = 0.04 * scale;
  const tip = 0.16 * scale;
  const hw = 0.024 * scale;
  const headW = 0.068 * scale;

  const p0: V3 = [cx + dx * shaftBack + rx * hw, y, cz + dz * shaftBack + rz * hw];
  const p1: V3 = [cx + dx * shaftBack - rx * hw, y, cz + dz * shaftBack - rz * hw];
  const p2: V3 = [cx + dx * shaftFront - rx * hw, y, cz + dz * shaftFront - rz * hw];
  const p3: V3 = [cx + dx * shaftFront + rx * hw, y, cz + dz * shaftFront + rz * hw];
  g.quad(p0, p3, p2, p1, C.white);

  const t0: V3 = [cx + dx * shaftFront + rx * headW, y, cz + dz * shaftFront + rz * headW];
  const t1: V3 = [cx + dx * shaftFront - rx * headW, y, cz + dz * shaftFront - rz * headW];
  const t2: V3 = [cx + dx * tip, y, cz + dz * tip];
  g.tri(t0, t2, t1, C.white);
}

function emitBikeDiamond(g: GeoBatch, cx: number, y: number, cz: number, dx: number, dz: number): void {
  const rx = -dz;
  const rz = dx;
  const a: V3 = [cx + dx * 0.08, y, cz + dz * 0.08];
  const b: V3 = [cx + rx * 0.055, y, cz + rz * 0.055];
  const c: V3 = [cx - dx * 0.08, y, cz - dz * 0.08];
  const d: V3 = [cx - rx * 0.055, y, cz - rz * 0.055];
  g.quad(a, d, c, b, C.white);
  // Inner red cutout look via tiny dark inner diamond
  const s = 0.55;
  g.quad(
    [cx + dx * 0.08 * s, y + 0.0005, cz + dz * 0.08 * s],
    [cx - rx * 0.055 * s, y + 0.0005, cz - rz * 0.055 * s],
    [cx - dx * 0.08 * s, y + 0.0005, cz - dz * 0.08 * s],
    [cx + rx * 0.055 * s, y + 0.0005, cz + rz * 0.055 * s],
    C.bikeTrack
  );
}

/**
 * "BUS" as merged strokes on a 3x5 cell grid: [col0, row0, col1, row1] inclusive (row 0 is the far, top edge).
 * ~14 rectangles instead of one quad per painted cell.
 */
const BUS_STROKES: readonly (readonly (readonly [number, number, number, number])[])[] = [
  [[0, 0, 0, 4], [1, 0, 1, 0], [1, 2, 1, 2], [1, 4, 1, 4], [2, 1, 2, 1], [2, 3, 2, 3]], // B
  [[0, 0, 0, 4], [2, 0, 2, 4], [1, 4, 1, 4]], // U
  [[0, 0, 2, 0], [0, 1, 0, 1], [0, 2, 2, 2], [2, 3, 2, 3], [0, 4, 2, 4]], // S
];

/**
 * Paints "BUS" on a lane, reading along the direction of travel (dx, dz): first letter furthest ahead, as a driver
 * reads road text. `hAt` gives the road surface height (plus lift) so the paint follows slopes.
 */
function emitBusText(g: GeoBatch, cx: number, cz: number, dx: number, dz: number, hAt: (x: number, z: number) => number): void {
  const px = 0.0165; // one glyph cell
  const rx = -dz;
  const rz = dx;
  const pitch = 4 * px; // glyph advance (3 cells + 1 gap)
  const p = (aa: number, ll: number): V3 => {
    const x = cx + dx * aa + rx * ll;
    const z = cz + dz * aa + rz * ll;
    return [x, hAt(x, z), z];
  };
  for (let gi = 0; gi < BUS_STROKES.length; gi++) {
    const along0 = (1 - gi) * pitch;
    for (const [c0, r0, c1, r1] of BUS_STROKES[gi]) {
      const a0 = along0 + (2 - r1) * px - px / 2;
      const a1 = along0 + (2 - r0) * px + px / 2;
      const l0 = (c0 - 1) * px - px / 2;
      const l1 = (c1 - 1) * px + px / 2;
      g.quad(p(a0, l0), p(a0, l1), p(a1, l1), p(a1, l0), C.white);
    }
  }
}

/** Emits sidewalk corner quadrants & straight shoulder aprons that do not conflict with road arms. */
function emitSidewalkApron(
  ctx: ChunkBuildContext,
  tx: number,
  ty: number,
  orthoMask: number,
  diagMask: number,
  kRoad: number,
  kCurb: number,
  sidewalkH: number,
  col: RGB,
  isGrassVerge = false
): void {
  const { mesh, tiles } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const hasN = (orthoMask & 1) !== 0;
  const hasE = (orthoMask & 2) !== 0;
  const hasS = (orthoMask & 4) !== 0;
  const hasW = (orthoMask & 8) !== 0;

  const clampX = (x: number): number => Math.max(tx, Math.min(tx + 1 - 1e-5, x));
  const clampZ = (z: number): number => Math.max(ty, Math.min(ty + 1 - 1e-5, z));
  const yAt = (x: number, z: number): number => surfaceRoadYAt(mesh, tiles, clampX(x), clampZ(z));

  // Emit 4 corner sidewalk pads when neither adjacent ortho edge blocks them
  // Wait: even on straight/T/4-way intersections, corner pads fit inside [0..0.5-kRoad] x [0..0.5-kRoad] around the tile corners!
  const cornerMargin = Math.max(0.06, 0.5 - kRoad);
  const corners: ReadonlyArray<{ x0: number; x1: number; z0: number; z1: number; diagBit: number }> = [
    { x0: tx, x1: tx + cornerMargin, z0: ty, z1: ty + cornerMargin, diagBit: 8 },         // NW
    { x0: tx + 1 - cornerMargin, x1: tx + 1, z0: ty, z1: ty + cornerMargin, diagBit: 1 }, // NE
    { x0: tx + 1 - cornerMargin, x1: tx + 1, z0: ty + 1 - cornerMargin, z1: ty + 1, diagBit: 2 }, // SE
    { x0: tx, x1: tx + cornerMargin, z0: ty + 1 - cornerMargin, z1: ty + 1, diagBit: 4 }, // SW
  ];

  const emitSlabQuad = (x0: number, z0: number, x1: number, z1: number, h: number, topC: RGB): void => {
    const y00 = yAt(x0, z0);
    const y10 = yAt(x1, z0);
    const y11 = yAt(x1, z1);
    const y01 = yAt(x0, z1);
    if (h <= 0.002) {
      gGround.quad([x0, y00, z0], [x0, y01, z1], [x1, y11, z1], [x1, y10, z0], topC);
      return;
    }
    const curbC = shade(topC, 0.84);
    gGround.quad([x0, y00 + h, z0], [x0, y01 + h, z1], [x1, y11 + h, z1], [x1, y10 + h, z0], topC);
    // 4 vertical curb skirts (outward-facing normals)
    const bot = -0.02;
    gSolid.quad([x1, y10 + bot, z0], [x0, y00 + bot, z0], [x0, y00 + h, z0], [x1, y10 + h, z0], curbC);
    gSolid.quad([x1, y11 + bot, z1], [x1, y10 + bot, z0], [x1, y10 + h, z0], [x1, y11 + h, z1], curbC);
    gSolid.quad([x0, y01 + bot, z1], [x1, y11 + bot, z1], [x1, y11 + h, z1], [x0, y01 + h, z1], curbC);
    gSolid.quad([x0, y00 + bot, z0], [x0, y01 + bot, z1], [x0, y01 + h, z1], [x0, y00 + h, z0], curbC);
  };

  for (const c of corners) {
    if ((diagMask & c.diagBit) !== 0) continue;
    emitSlabQuad(c.x0, c.z0, c.x1, c.z1, isGrassVerge ? 0.002 : sidewalkH, col);
  }

  // Side shoulder strips where an orthogonal direction is NOT connected (on straight / T / dead-end)
  const h = isGrassVerge ? 0.002 : sidewalkH;
  if (!hasN && (diagMask & (8 | 1)) === 0) {
    emitSlabQuad(tx + cornerMargin, ty, tx + 1 - cornerMargin, ty + cornerMargin, h, col);
  }
  if (!hasS && (diagMask & (2 | 4)) === 0) {
    emitSlabQuad(tx + cornerMargin, ty + 1 - cornerMargin, tx + 1 - cornerMargin, ty + 1, h, col);
  }
  if (!hasW && (diagMask & (4 | 8)) === 0) {
    emitSlabQuad(tx, ty + cornerMargin, tx + cornerMargin, ty + 1 - cornerMargin, h, col);
  }
  if (!hasE && (diagMask & (1 | 2)) === 0) {
    emitSlabQuad(tx + 1 - cornerMargin, ty + cornerMargin, tx + 1, ty + 1 - cornerMargin, h, col);
  }

  // Paving joint lines on concrete/limestone sidewalks
  if (!isGrassVerge && h > 0.002) {
    if (!hasN) {
      const ym = yAt(tx + 0.5, ty + cornerMargin * 0.5) + h + 0.0011;
      gGround.box(tx + 0.5, ym, ty + cornerMargin * 0.5, 0.012, 0.0002, cornerMargin * 0.9, C.sidewalkJoint, { noBottom: true });
    }
    if (!hasS) {
      const ym = yAt(tx + 0.5, ty + 1 - cornerMargin * 0.5) + h + 0.0011;
      gGround.box(tx + 0.5, ym, ty + 1 - cornerMargin * 0.5, 0.012, 0.0002, cornerMargin * 0.9, C.sidewalkJoint, { noBottom: true });
    }
    if (!hasW) {
      const ym = yAt(tx + cornerMargin * 0.5, ty + 0.5) + h + 0.0011;
      gGround.box(tx + cornerMargin * 0.5, ym, ty + 0.5, cornerMargin * 0.9, 0.0002, 0.012, C.sidewalkJoint, { noBottom: true });
    }
    if (!hasE) {
      const ym = yAt(tx + 1 - cornerMargin * 0.5, ty + 0.5) + h + 0.0011;
      gGround.box(tx + 1 - cornerMargin * 0.5, ym, ty + 0.5, cornerMargin * 0.9, 0.0002, 0.012, C.sidewalkJoint, { noBottom: true });
    }
  }
  void kCurb;
}

function emitWoodenFenceSegment(g: GeoBatch, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz) || 1;
  const rotY = Math.atan2(dz, dx);
  const posts = 3;
  for (let i = 0; i < posts; i++) {
    const u = i / (posts - 1);
    const px = x0 + dx * u;
    const py = y0 + (y1 - y0) * u;
    const pz = z0 + dz * u;
    g.box(px, py, pz, 0.024, 0.088, 0.024, C.woodFence);
  }
  const mx = (x0 + x1) * 0.5;
  const my = (y0 + y1) * 0.5;
  const mz = (z0 + z1) * 0.5;
  const railCol = shade(C.woodFence, 1.12);
  g.box(mx, my + 0.036, mz, len, 0.014, 0.014, railCol, { rotY });
  g.box(mx, my + 0.068, mz, len, 0.014, 0.014, railCol, { rotY });
}

function emitRoadOverlays(
  ctx: ChunkBuildContext,
  tx: number,
  ty: number,
  t: Tile,
  orthoMask: number,
  kRoad: number,
  sidewalkH: number
): void {
  const { mesh, tiles } = ctx;
  const yCenter = surfaceRoadYAt(mesh, tiles, tx + 0.5, ty + 0.5);

  // Potholes on poorly maintained roads
  if ((t.roadCondition ?? 100) < 60 && t.elevation > 0) {
    const g = ctx.batches.ground;
    const dark = rgb('#1f2937');
    emitDisc(g, tx + 0.36, surfaceRoadYAt(mesh, tiles, tx + 0.36, ty + 0.56) + 0.002, ty + 0.56, 0.055, 7, dark);
    emitDisc(g, tx + 0.64, surfaceRoadYAt(mesh, tiles, tx + 0.64, ty + 0.44) + 0.002, ty + 0.44, 0.042, 7, dark);
  }

  // Railroad grade crossing (when road crosses rail without overpass)
  if (t.hasRailCrossing && !t.hasOverpass) {
    const solid = ctx.batches.solid;
    const metal = ctx.batches.metal;
    const emis = ctx.batches.emissive;
    const roadNS = (orthoMask & 5) !== 0 && (orthoMask & 10) === 0;
    const rx = roadNS ? 1 : 0;
    const rz = roadNS ? 0 : 1;
    const rotY = roadNS ? 0 : Math.PI * 0.5;
    // Timber plank apron across the road
    // AD9: double track across the road (rails flush with a timber plank apron)
    solid.box(tx + 0.5, yCenter + 0.002, ty + 0.5, roadNS ? kRoad * 2 : 0.54, 0.012, roadNS ? 0.54 : kRoad * 2, C.timberCrossing);
    for (const tOff of [-RAIL_TRACK_OFFSET, RAIL_TRACK_OFFSET]) {
      for (const g of [-RAIL_GAUGE_HALF, RAIL_GAUGE_HALF]) {
        const rOff = tOff + g;
        metal.box(tx + 0.5 + rz * rOff, yCenter + 0.012, ty + 0.5 + rx * rOff, roadNS ? 1.0 : 0.02, 0.016, roadNS ? 0.02 : 1.0, C.railSteel);
      }
    }
    // Crossbuck signal posts on opposite corners
    for (const s of [-1, 1]) {
      const px = tx + 0.5 + (roadNS ? 0.36 : 0.22) * s;
      const pz = ty + 0.5 + (roadNS ? 0.22 : 0.36) * s;
      const py = surfaceRoadYAt(mesh, tiles, px, pz) + sidewalkH;
      metal.cylinder(px, py, pz, 0.014, 0.22, C.catenaryMetal, 6);
      solid.box(px, py + 0.19, pz, 0.09, 0.018, 0.016, C.white, { rotY: rotY + 0.65 });
      solid.box(px, py + 0.19, pz, 0.09, 0.018, 0.016, C.white, { rotY: rotY - 0.65 });
      emis.box(px + rx * 0.02, py + 0.145, pz + rz * 0.02, 0.024, 0.024, 0.024, C.redBeacon, { e: 1.0 });
    }
  }

  // Bus / Tram curbside shelter
  if (t.hasBusStop || t.manualStopKind) {
    const isTram = t.manualStopKind === 'tram';
    // The shelter sits on the kerb beside the axis the tram runs along (tramRouteMask: N=1 E=2 S=4 W=8); on a
    // bend it takes the outer kerb, away from the turn. Without a route it follows the street's own axis.
    const tm = t.tramRouteMask ?? 0;
    let isNS = (orthoMask & 5) !== 0 && (orthoMask & 10) === 0;
    let flip = false;
    if (tm !== 0) {
      const vert = (tm & 5) !== 0;
      const horiz = (tm & 10) !== 0;
      isNS = vert && (!horiz || (tm & 5) === 5);
      if (vert && horiz) flip = isNS ? (tm & 8) !== 0 : (tm & 1) !== 0;
    }
    const sx = isNS ? (flip ? tx + 0.88 : tx + 0.12) : tx + 0.5;
    const sz = isNS ? ty + 0.5 : flip ? ty + 0.88 : ty + 0.12;
    const sy = surfaceRoadYAt(mesh, tiles, sx, sz) + sidewalkH;
    const rotY = (isNS ? Math.PI * 0.5 : 0) + (flip ? Math.PI : 0);
    const solid = ctx.batches.solid;
    const glass = ctx.batches.glass;
    const emis = ctx.batches.emissive;
    const roofCol = isTram ? C.tramAmber : C.busBlue;
    // V1 / AD6: slate frame on four posts, glazed roof, route-colour fascia, glazed back wall, lit advert end panel
    const cr = Math.cos(rotY), sr = Math.sin(rotY);
    const at = (lx: number, lz: number): [number, number] => [sx + lx * cr - lz * sr, sz + lx * sr + lz * cr];
    const metal = ctx.batches.metal;
    for (const lx of [-0.095, 0.095]) {
      for (const lz of [-0.045, 0.045]) {
        const [px, pz] = at(lx, lz);
        metal.box(px, sy, pz, 0.008, 0.125, 0.008, C.shelterFrame, { rotY });
      }
    }
    solid.box(sx, sy + 0.125, sz, 0.22, 0.008, 0.11, C.shelterFrame, { rotY });
    glass.box(sx, sy + 0.133, sz, 0.2, 0.005, 0.094, C.shelterRoof, { rotY });
    const [fx, fz] = at(0, 0.0575);
    solid.box(fx, sy + 0.116, fz, 0.22, 0.017, 0.005, roofCol, { rotY });
    const [bx, bz] = at(0, -0.04);
    glass.box(bx, sy + 0.012, bz, 0.18, 0.105, 0.008, C.glassTint, { rotY, e: 2.3 });
    emitBench(solid, sx, sy, sz + (isNS ? 0 : flip ? -0.03 : 0.03), rotY);
    const [ax2, az2] = at(0.085, 0.005);
    emis.box(ax2, sy + 0.025, az2, 0.008, 0.085, 0.07, C.advert, { rotY, e: 2.85 });
  }

  // Subway entrance stairwell & cyan canopy
  if (t.hasSubwayStation) {
    const sx = tx + 0.87;
    const sz = ty + 0.13;
    const sy = surfaceRoadYAt(mesh, tiles, sx, sz) + sidewalkH;
    ctx.batches.solid.box(sx, sy, sz, 0.14, 0.03, 0.14, C.stone);
    ctx.batches.solid.box(sx, sy + 0.025, sz, 0.09, 0.018, 0.09, C.iron);
    ctx.batches.glass.box(sx, sy + 0.09, sz, 0.14, 0.025, 0.14, C.subwayCyan, { e: 2.45 });
    ctx.batches.metal.cylinder(sx - 0.05, sy + 0.02, sz + 0.05, 0.01, 0.16, C.iron, 6);
    ctx.batches.emissive.box(sx - 0.05, sy + 0.16, sz + 0.05, 0.045, 0.045, 0.045, C.subwayCyan, { e: 1.0 });
  }
}

export function emitSurfaceRoadTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;

  const rawStyle: RoadStyle = getEffectiveRoadStyle(t);
  const style: RoadStyle = rawStyle === 'highway_elevated' ? 'highway' : rawStyle;
  const spec = roadWidthSpec(style, t.level);

  const spline = buildRoadSpline(tiles, mesh, tx, ty, { samplesPerTile: 5, layer: 'surface' });
  const topo = spline.topology;
  const clampX = (x: number): number => Math.max(tx, Math.min(tx + 1 - 1e-5, x));
  const clampZ = (z: number): number => Math.max(ty, Math.min(ty + 1 - 1e-5, z));
  const yAt = (x: number, z: number): number => surfaceRoadYAt(mesh, tiles, clampX(x), clampZ(z));

  // Pick carriageway base colors
  let surfaceCol = C.asphalt;
  if (style === 'dirt') surfaceCol = mix(C.dirt, C.dirtGrain, hash01(tx, ty, 3) * 0.65);
  else if (style === 'cobble') surfaceCol = C.cobbleBase;
  else if (style === 'one_way') surfaceCol = C.asphaltDark;
  else if (style === 'bike_green') surfaceCol = C.bikeTrack;
  else if (style === 'avenue_4lane') surfaceCol = C.asphaltDark;
  else if (style === 'highway') surfaceCol = C.asphaltHwy;

  // 1. Sidewalks / Verges
  if (style === 'dirt') {
    emitSidewalkApron(ctx, tx, ty, topo.orthoMask, topo.diagMask, spec.kRoad, spec.kCurb, 0, C.grassVerge, true);
  } else if (style === 'bike_green') {
    emitSidewalkApron(ctx, tx, ty, topo.orthoMask, topo.diagMask, spec.kRoad, spec.kCurb, 0, C.grassVergeDark, true);
  } else if (spec.hasSidewalk) {
    const swCol = style === 'cobble' ? rgb('#dfd4be') : C.sidewalk;
    emitSidewalkApron(ctx, tx, ty, topo.orthoMask, topo.diagMask, spec.kRoad, spec.kCurb, spec.sidewalkH, swCol, false);
  } else if (style === 'highway') {
    // Concrete shoulder apron
    emitSidewalkApron(ctx, tx, ty, topo.orthoMask, topo.diagMask, spec.kRoad, spec.kCurb, 0.012, C.jerseyBase, false);
  }

  // 2. Road Surface Ribbons (Bends, Straights, Arms, Cul-de-sac)
  const yMid = yAt(tx + 0.5, ty + 0.5);
  if (topo.isBend) {
    gGround.ribbon(spline.centerline, spec.kRoad * 2, surfaceCol, 0);
    if (style === 'street' || style === 'tree_avenue' || style === 'avenue_4lane') {
      emitDashedRibbon(gGround, spline.centerline, 0.024, C.white, 0.002);
    } else if (style === 'bike_green') {
      gGround.ribbon(spline.centerline, 0.018, C.white, 0.002, spec.kRoad - 0.015);
      gGround.ribbon(spline.centerline, 0.018, C.white, 0.002, -(spec.kRoad - 0.015));
      emitDashedRibbon(gGround, spline.centerline, 0.018, C.white, 0.002);
    } else if (style === 'dirt') {
      gGround.ribbon(spline.centerline, 0.055, C.dirtRut, 0.0015, 0.09);
      gGround.ribbon(spline.centerline, 0.055, C.dirtRut, 0.0015, -0.09);
    } else if (style === 'bus_lane') {
      gGround.ribbon(spline.centerline, spec.kRoad * 0.5, C.busLane, 0.0015, spec.kRoad * 0.5);
      gGround.ribbon(spline.centerline, spec.kRoad * 0.5, C.busLane, 0.0015, -spec.kRoad * 0.5);
      emitDashedRibbon(gGround, spline.centerline, 0.02, C.white, 0.002);
    } else if (style === 'bus_tram' && !t.tramRouteMask) {
      // (A tram line on this street draws its own double track: roads/tramway.ts)
      gGround.ribbon(spline.centerline, 0.28, C.transitBed, 0.0015);
      gMetal.ribbon(spline.centerline, 0.016, C.railSteel, 0.0035, 0.062);
      gMetal.ribbon(spline.centerline, 0.016, C.railSteel, 0.0035, -0.062);
    } else if (style === 'highway') {
      gGround.ribbon(spline.centerline, 0.022, C.white, 0.002, spec.kRoad - 0.03);
      gGround.ribbon(spline.centerline, 0.022, C.white, 0.002, -(spec.kRoad - 0.03));
      emitDashedRibbon(gGround, spline.centerline, 0.022, C.white, 0.002, 0.2);
      emitDashedRibbon(gGround, spline.centerline, 0.022, C.white, 0.002, -0.2);
      emitSlopedCurb(gSolid, spline.centerline, 0, 0.048, -0.005, 0.065, C.jerseyBase, C.jerseyCap);
    }
  } else {
    // Central hub octagon so ortho + diag arms join seamlessly
    emitDisc(gGround, tx + 0.5, yMid, ty + 0.5, spec.kRoad * 1.06, 8, surfaceCol);
    if (topo.isCulDeSac && style !== 'highway') {
      const bulbR = Math.min(0.38, Math.max(spec.kRoad * 1.25, 0.32));
      emitDisc(gGround, tx + 0.5, yMid + 0.0005, ty + 0.5, bulbR, 12, surfaceCol);
      if (style === 'dirt') {
        emitDisc(gGround, tx + 0.5, yMid + 0.0015, ty + 0.5, bulbR * 0.45, 8, C.dirtRut);
      } else if (style === 'tree_avenue' || style === 'bike_green') {
        emitDisc(gGround, tx + 0.5, yMid + 0.006, ty + 0.5, 0.12, 8, C.medianGrass);
        if ((t.elevatedDeck && !t.elevatedDeck.isRamp) || overpassLift(tiles, tx + 0.5, ty + 0.5) > 0.01) {
          gSolid.dome(tx + 0.5, yMid + 0.006, ty + 0.5, 0.075, C.shrub, 7, 3, 0.85);
        } else {
          emitBroadleafTree(gSolid, tx + 0.5, yMid + 0.006, ty + 0.5, 0.65, C.leaf);
        }
      }
    }
    for (const arm of spline.arms) {
      gGround.ribbon(arm.pts, spec.kRoad * 2, surfaceCol, 0);
    }
    if (spline.arms.length === 0) {
      gGround.ribbon(spline.centerline, spec.kRoad * 2, surfaceCol, 0);
    }
  }

  // 3. Style-Specific Details
  const isIntersection = topo.armCount >= 3 || (topo.armCount === 2 && !topo.isStraightNS && !topo.isStraightWE);
  const straightAxis: 'NS' | 'EW' | null =
    topo.isStraightNS || ((topo.orthoMask & 5) !== 0 && (topo.orthoMask & 10) === 0 && topo.diagMask === 0)
      ? 'NS'
      : topo.isStraightWE || ((topo.orthoMask & 10) !== 0 && (topo.orthoMask & 5) === 0 && topo.diagMask === 0)
        ? 'EW'
        : null;
  const isTrueStraight = topo.armCount === 2 && !topo.isBend && !topo.isCulDeSac && (topo.orthoMask === 5 || topo.orthoMask === 10);
  const propNS = topo.orthoMask === 5;
  const underOverpass = overpassLift(tiles, tx + 0.5, ty + 0.5) > 0.01;
  const underViaduct = Boolean(t.elevatedDeck && !t.elevatedDeck.isRamp);
  const underOverhead = underOverpass || underViaduct;
  const hasPropBlocker = !!(
    t.hasBusStop ||
    t.manualStopKind ||
    t.hasSubwayStation ||
    t.hasRailCrossing ||
    underOverpass
  );
  const propYAt = (px: number, pz: number): number => yAt(px, pz) + spec.sidewalkH - 0.002;
  const crosswalkSites_ = spec.hasSidewalk ? crosswalkSitesAtTile(tiles, tx, ty, crosswalkRunMemo(ctx)) : [];
  const hasMidblockZebra = crosswalkSites_.some((s) => s.kind === 'midblock');

  if (style === 'dirt') {
    if (!topo.isBend) {
      for (const arm of spline.arms) {
        gGround.ribbon(arm.pts, 0.055, C.dirtRut, 0.0015, 0.085);
        gGround.ribbon(arm.pts, 0.055, C.dirtRut, 0.0015, -0.085);
      }
    }
    // Wooden post-and-rail fences on open orthogonal edges
    if ((topo.orthoMask & 1) === 0) {
      emitWoodenFenceSegment(gSolid, tx + 0.1, yAt(tx + 0.1, ty + 0.06), ty + 0.06, tx + 0.9, yAt(tx + 0.9, ty + 0.06), ty + 0.06);
    }
    if ((topo.orthoMask & 4) === 0) {
      emitWoodenFenceSegment(gSolid, tx + 0.1, yAt(tx + 0.1, ty + 0.94), ty + 0.94, tx + 0.9, yAt(tx + 0.9, ty + 0.94), ty + 0.94);
    }
    if ((topo.orthoMask & 8) === 0) {
      emitWoodenFenceSegment(gSolid, tx + 0.06, yAt(tx + 0.06, ty + 0.1), ty + 0.1, tx + 0.06, yAt(tx + 0.06, ty + 0.9), ty + 0.9);
    }
    if ((topo.orthoMask & 2) === 0) {
      emitWoodenFenceSegment(gSolid, tx + 0.94, yAt(tx + 0.94, ty + 0.1), ty + 0.1, tx + 0.94, yAt(tx + 0.94, ty + 0.9), ty + 0.9);
    }
    // Grass tufts
    for (let i = 0; i < 3; i++) {
      const side = i % 2 === 0 ? -0.37 : 0.37;
      const gx = tx + 0.25 + hash01(tx, ty, 50 + i) * 0.5;
      const gz = ty + 0.5 + side;
      gSolid.box(gx, yAt(gx, gz), gz, 0.04, 0.025, 0.04, C.grassVergeDark);
    }
  } else if (style === 'cobble') {
    // Micro-paver stone grid across carriageway (matches ref2 #2)
    const cobbleCols = [C.cobbleA, C.cobbleB, C.cobbleC];
    const grid = 5;
    const cellW = (spec.kRoad * 1.8) / grid;
    for (let gz = 0; gz < grid; gz++) {
      for (let gx = 0; gx < grid; gx++) {
        const px = tx + 0.5 - spec.kRoad * 0.9 + (gx + 0.5) * cellW;
        const pz = ty + 0.5 - spec.kRoad * 0.9 + (gz + 0.5) * cellW;
        const py = yAt(px, pz) + 0.002;
        const cc = cobbleCols[Math.floor(hash01(tx * 7 + gx, ty * 7 + gz, 9) * cobbleCols.length)];
        gGround.box(px, py, pz, cellW * 0.78, 0.002, cellW * 0.78, cc, { noBottom: true });
      }
    }
    // 4 vintage cast-iron streetlamps on sidewalk corners
    for (const [cxOff, czOff] of [
      [0.11, 0.11],
      [0.89, 0.11],
      [0.89, 0.89],
      [0.11, 0.89],
    ]) {
      const lx = tx + cxOff;
      const lz = ty + czOff;
      const ly = yAt(lx, lz) + spec.sidewalkH;
      emitStreetLamp(ctx, lx, ly, lz, 0.22, 'vintage', 0, 0, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + spec.sidewalkH + 0.002);
    }
    if (isTrueStraight && !t.tramRouteMask && !hasPropBlocker) {
      const sgn = hash01(tx, ty, 304) < 0.5 ? -1 : 1;
      const sOff = sgn * (spec.kRoad + (0.5 - spec.kRoad) * 0.56);
      const along = 0.34 + hash01(tx, ty, 305) * 0.32;
      const px = propNS ? tx + 0.5 + sOff : tx + along;
      const pz = propNS ? ty + along : ty + 0.5 + sOff;
      const py = propYAt(px, pz);
      const hc = hash01(tx, ty, 306);
      if (hc < 0.34) {
        emitSidewalkPlanter(gSolid, px, py, pz, 0.044, 0.044);
        if (hc < 0.17) {
          const ox = propNS ? tx + 0.5 - sOff : tx + 0.5;
          const oz = propNS ? ty + 0.5 : ty + 0.5 - sOff;
          emitSidewalkBollard(gSolid, ox, propYAt(ox, oz), oz);
        }
      } else if (hc < 0.64) {
        emitSidewalkBench(gSolid, px, py, pz, propNS);
      } else if (hc < 0.86) {
        emitSidewalkKioskOrMailbox(gSolid, px, py, pz, hc < 0.74, propNS);
      } else {
        emitSidewalkBikeRack(gMetal, px, py, pz, propNS);
      }
    }
  } else if (style === 'street') {
    if (!topo.isBend) {
      for (const arm of spline.arms) {
        emitDashedRibbon(gGround, arm.pts, 0.024, C.white, 0.002);
      }
    }
    if ((tx + ty) % 2 === 0 && !underOverpass) {
      const lx = tx + 0.11, lz = ty + 0.11;
      const ly = yAt(lx, lz) + spec.sidewalkH;
      emitStreetLamp(ctx, lx, ly, lz, 0.22, 'modern', 1, 1, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + spec.sidewalkH + 0.002);
    }
    // Sidewalk street tree (in a tree pit) or bench on straight blocks; deterministic and sparse
    const hv = hash01(tx, ty, 91);
    const sgn91 = hash01(tx, ty, 92) < 0.5 ? -1 : 1;
    if (topo.armCount === 2 && !topo.isBend && (topo.orthoMask === 5 || topo.orthoMask === 10)) {
      if (hv < 0.2 && !underOverpass) {
        const ns = topo.orthoMask === 5;
        const off = sgn91 * (spec.kRoad + (0.5 - spec.kRoad) * 0.5);
        const along = 0.3 + hash01(tx, ty, 93) * 0.4;
        const px = ns ? tx + 0.5 + off : tx + along;
        const pz = ns ? ty + along : ty + 0.5 + off;
        const py = yAt(px, pz) + spec.sidewalkH;
        if (hv < 0.12) {
          gSolid.box(px, py, pz, 0.075, 0.006, 0.075, C.curbDark);
          gSolid.box(px, py + 0.006, pz, 0.05, 0.004, 0.05, C.dirtRut);
          gSolid.cylinder(px, py + 0.006, pz, 0.008, 0.06, C.woodFence, 5);
          gSolid.cylinder(px, py + 0.05, pz, 0.052, 0.08, C.shrub, 7, 0.012, C.medianGrass);
        } else {
          const lx = ns ? 0.03 : 0.11;
          const lz = ns ? 0.11 : 0.03;
          gSolid.box(px, py + 0.016, pz, lx, 0.008, lz, C.benchWood);
          gSolid.box(px + (ns ? -sgn91 * 0.012 : 0), py + 0.024, pz + (ns ? 0 : -sgn91 * 0.012), ns ? 0.008 : lx, 0.014, ns ? lz : 0.008, C.benchWood);
          gSolid.box(px - (ns ? 0 : 0.04), py, pz - (ns ? 0.04 : 0), 0.008, 0.016, 0.008, C.iron);
          gSolid.box(px + (ns ? 0 : 0.04), py, pz + (ns ? 0.04 : 0), 0.008, 0.016, 0.008, C.iron);
        }
      }
    }
    // Extra street life on straight blocks: alternate-tile sidewalk tree + paired low sidewalk furniture (planter/bench/bin/bollard/mailbox/hydrant)
    if (!topo.isBend && ((topo.armCount === 2 && (topo.orthoMask === 5 || topo.orthoMask === 10)) || (topo.armCount === 1 && straightAxis !== null))) {
      const ns2 = straightAxis === 'NS' || topo.orthoMask === 5;
      const sg = hv < 0.2 ? sgn91 : (hash01(tx, ty, 101) < 0.5 ? -1 : 1);
      const sOff = sg * (topo.armCount === 1 ? 0.41 : spec.kRoad + (0.5 - spec.kRoad) * 0.6);
      if ((tx + ty) % 2 === 0) {
        if (topo.armCount === 2 && !underOverhead) {
          const al = 0.25 + hash01(tx, ty, 102) * 0.5;
          const qx = ns2 ? tx + 0.5 + sOff : tx + al;
          const qz = ns2 ? ty + al : ty + 0.5 + sOff;
          const canopy = [rgb('#4f8a3c'), rgb('#6aa448'), rgb('#3f7c35')][Math.floor(hash01(tx, ty, 103) * 3)];
          emitBroadleafTree(gSolid, qx, yAt(qx, qz) + spec.sidewalkH, qz, 0.45, canopy);
        }
        if (!hasPropBlocker && !t.tramRouteMask && hash01(tx, ty, 106) < 0.96) {
          const oppOff = -sOff;
          const alF = 0.28 + hash01(tx, ty, 107) * 0.52;
          const fx = ns2 ? tx + 0.5 + oppOff : tx + alF;
          const fz = ns2 ? ty + alF : ty + 0.5 + oppOff;
          const fy = propYAt(fx, fz);
          const hf = hash01(tx, ty, 108);
          if (hf < 0.30) emitSidewalkPlanter(gSolid, fx, fy, fz, 0.04, 0.04);
          else if (hf < 0.56) emitSidewalkBench(gSolid, fx, fy, fz, ns2);
          else if (hf < 0.74) emitSidewalkBin(gSolid, fx, fy, fz);
          else if (hf < 0.88) emitSidewalkBollard(gSolid, fx, fy, fz);
          else emitSidewalkKioskOrMailbox(gSolid, fx, fy, fz, false, ns2);
        }
      } else if (!hasPropBlocker && !t.tramRouteMask) {
        const hv2 = hash01(tx, ty, 104);
        const al = 0.24 + hash01(tx, ty, 105) * 0.56;
        const qx = ns2 ? tx + 0.5 - sOff : tx + al;
        const qz = ns2 ? ty + al : ty + 0.5 - sOff;
        const qy = propYAt(qx, qz);
        if (hv2 < 0.26) {
          gSolid.cylinder(qx, qy, qz, 0.012, 0.03, rgb('#c0392b'), 6);
          gSolid.box(qx, qy + 0.03, qz, 0.014, 0.006, 0.014, rgb('#c0392b'));
        } else if (hv2 < 0.48) {
          emitSidewalkBin(gSolid, qx, qy, qz);
        } else if (hv2 < 0.64) {
          for (let b = 0; b < 3; b++) {
            const bx = qx + (ns2 ? 0 : (b - 1) * 0.07);
            const bz = qz + (ns2 ? (b - 1) * 0.07 : 0);
            emitSidewalkBollard(gSolid, bx, propYAt(bx, bz), bz);
          }
        } else if (hv2 < 0.82) {
          emitSidewalkPlanter(gSolid, qx, qy, qz, 0.04, 0.04);
        } else if (hv2 < 0.96) {
          emitSidewalkBench(gSolid, qx, qy, qz, ns2);
        }
      }
    }
    // Corner bend street furniture on a free outer sidewalk quadrant (clear of road arms and NW lamp)
    if (topo.armCount === 2 && topo.isBend && topo.diagMask === 0 && !t.tramRouteMask && !hasPropBlocker && hash01(tx, ty, 312) < 0.85) {
      let cxOff = 0, czOff = 0;
      if ((topo.orthoMask & 6) === 0) {
        cxOff = 0.89; czOff = 0.89;
      } else if ((topo.orthoMask & 12) === 0) {
        cxOff = 0.11; czOff = 0.89;
      } else if ((topo.orthoMask & 3) === 0) {
        cxOff = 0.89; czOff = 0.11;
      }
      if (cxOff > 0) {
        const px = tx + cxOff, pz = ty + czOff;
        const py = propYAt(px, pz);
        const hc = hash01(tx, ty, 313);
        if (hc < 0.4) emitSidewalkPlanter(gSolid, px, py, pz, 0.04, 0.04);
        else if (hc < 0.72) emitSidewalkBin(gSolid, px, py, pz);
        else emitSidewalkBollard(gSolid, px, py, pz);
      }
    }
    // Sparse parked car at the kerb on straight blocks
    if (topo.armCount === 2 && !topo.isBend && (topo.orthoMask === 5 || topo.orthoMask === 10) && hash01(tx, ty, 77) < 0.22) {
      const ns = topo.orthoMask === 5;
      const side = hash01(tx, ty, 78) < 0.5 ? -1 : 1;
      const off = side * (spec.kRoad - 0.055);
      const along = 0.3 + hash01(tx, ty, 79) * 0.4;
      const cx = ns ? tx + 0.5 + off : tx + along;
      const cz = ns ? ty + along : ty + 0.5 + off;
      const cy = yAt(cx, cz) + 0.004;
      const carCols = [rgb('#b8433a'), rgb('#3f6fa8'), rgb('#e3dfd4'), rgb('#2f3a46'), rgb('#d1a43a'), rgb('#4f8a5a')];
      const col = carCols[Math.floor(hash01(tx, ty, 80) * carCols.length)];
      const lx = ns ? 0.075 : 0.16;
      const lz = ns ? 0.16 : 0.075;
      gSolid.box(cx, cy, cz, lx, 0.035, lz, col);
      gSolid.box(cx, cy + 0.035, cz, ns ? lx * 0.9 : lx * 0.5, 0.03, ns ? lz * 0.5 : lz * 0.9, shade(col, 0.8));
    }
    // Intersection corner street furniture (non-lamp corner, clear of crosswalks & tram cap)
    if (isIntersection && topo.diagMask === 0 && !t.tramRouteMask && !hasPropBlocker) {
      const hs = hash01(tx, ty, 311);
      const px = tx + 0.89, pz = ty + 0.89;
      const py = propYAt(px, pz);
      if (hs < 0.35) emitSidewalkBin(gSolid, px, py, pz);
      else if (hs < 0.65) emitSidewalkBollard(gSolid, px, py, pz);
      else emitSidewalkKioskOrMailbox(gSolid, px, py, pz, false, true);
    }
  } else if (style === 'one_way') {
    const dir = t.roadDir ?? (straightAxis === 'NS' ? 4 : 2);
    for (const arm of spline.arms) {
      gGround.ribbon(arm.pts, 0.016, C.white, 0.002, spec.kRoad - 0.02);
      gGround.ribbon(arm.pts, 0.016, C.white, 0.002, -(spec.kRoad - 0.02));
      emitDashedRibbon(gGround, arm.pts, 0.018, C.white, 0.002);
    }
    // Directional arrows aligned to t.roadDir (4-lane arrows for lv >= 3, dual parallel for lv <= 2)
    const isNS = dir === 0 || dir === 4;
    const rx = isNS ? 1 : 0;
    const rz = isNS ? 0 : 1;
    const dx = dir === 2 ? 1 : dir === 6 ? -1 : 0;
    const dz = dir === 4 ? 1 : dir === 0 ? -1 : 0;
    const laneOffsets = t.level >= 3 ? [-0.21, -0.07, 0.07, 0.21] : [-0.14, 0.14];
    const rowOffsets = t.level >= 3 ? [-0.22, 0.22] : [0];
    for (const rOff of hasMidblockZebra ? [] : rowOffsets) {
      for (const lOff of laneOffsets) {
        const ax = tx + 0.5 + rx * lOff + dx * rOff;
        const az = ty + 0.5 + rz * lOff + dz * rOff;
        emitOneWayArrow(gGround, ax, yAt(ax, az) + 0.003, az, dir, t.level >= 3 ? 0.65 : 0.9);
      }
    }
    if ((tx + ty) % 2 === 0) {
      const lx = tx + 0.89, lz = ty + 0.11;
      const ly = yAt(lx, lz) + spec.sidewalkH;
      emitStreetLamp(ctx, lx, ly, lz, 0.22, 'modern', -1, 1, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + spec.sidewalkH + 0.002);
    }
    if (isTrueStraight && !hasPropBlocker) {
      const sgn = hash01(tx, ty, 315) < 0.5 ? -1 : 1;
      const sOff = sgn * (spec.kRoad + (0.5 - spec.kRoad) * 0.56);
      const along = 0.32 + hash01(tx, ty, 316) * 0.36;
      const px = propNS ? tx + 0.5 + sOff : tx + along;
      const pz = propNS ? ty + along : ty + 0.5 + sOff;
      const py = propYAt(px, pz);
      const ho = hash01(tx, ty, 317);
      if (ho < 0.32) emitSidewalkPlanter(gSolid, px, py, pz, 0.044, 0.044);
      else if (ho < 0.6) {
        emitSidewalkBench(gSolid, px, py, pz, propNS);
        const bx = propNS ? px : tx + 0.26, bz = propNS ? ty + 0.26 : pz;
        emitSidewalkBin(gSolid, bx, propYAt(bx, bz), bz);
      } else if (ho < 0.82) emitSidewalkBikeRack(gMetal, px, py, pz, propNS);
      else emitSidewalkKioskOrMailbox(gSolid, px, py, pz, ho > 0.9, propNS);
    }
  } else if (style === 'tree_avenue') {
    if (!topo.isBend) {
      for (const arm of spline.arms) {
        emitDashedRibbon(gGround, arm.pts, 0.016, C.white, 0.002, 0.21);
        emitDashedRibbon(gGround, arm.pts, 0.016, C.white, 0.002, -0.21);
      }
    }
    // Curbed grassy median along straight segments (low manicured hedge domes when under a viaduct/overpass)
    if (straightAxis === 'NS') {
      gSolid.box(tx + 0.5, yMid, ty + 0.5, spec.medianHalfW * 2, 0.021, 0.94, C.curb, { top: C.medianGrass });
      if (underOverhead) {
        gSolid.dome(tx + 0.5, yMid + 0.021, ty + 0.25, 0.062, C.shrub, 7, 3, 0.85);
        gSolid.dome(tx + 0.5, yMid + 0.021, ty + 0.75, 0.062, C.shrub, 7, 3, 0.85);
      } else {
        emitBroadleafTree(gSolid, tx + 0.5, yMid + 0.021, ty + 0.25, 0.62, C.leaf);
        emitBroadleafTree(gSolid, tx + 0.5, yMid + 0.021, ty + 0.75, 0.62, shade(C.leaf, 1.06));
      }
    } else if (straightAxis === 'EW') {
      gSolid.box(tx + 0.5, yMid, ty + 0.5, 0.94, 0.021, spec.medianHalfW * 2, C.curb, { top: C.medianGrass });
      if (underOverhead) {
        gSolid.dome(tx + 0.25, yMid + 0.021, ty + 0.5, 0.062, C.shrub, 7, 3, 0.85);
        gSolid.dome(tx + 0.75, yMid + 0.021, ty + 0.5, 0.062, C.shrub, 7, 3, 0.85);
      } else {
        emitBroadleafTree(gSolid, tx + 0.25, yMid + 0.021, ty + 0.5, 0.62, C.leaf);
        emitBroadleafTree(gSolid, tx + 0.75, yMid + 0.021, ty + 0.5, 0.62, shade(C.leaf, 1.06));
      }
    }
    // Sidewalk trees on corners (only when clear overhead)
    if (!underOverhead) {
      for (const [cxOff, czOff] of [
        [0.09, 0.25],
        [0.91, 0.75],
      ]) {
        const lx = tx + (straightAxis === 'EW' ? czOff : cxOff);
        const lz = ty + (straightAxis === 'EW' ? cxOff : czOff);
        emitBroadleafTree(gSolid, lx, yAt(lx, lz) + spec.sidewalkH, lz, 0.58, shade(C.leaf, 0.94));
      }
    }
    if ((tx + ty) % 2 === 0 && !underOverpass) {
      const ly = yMid + 0.021;
      emitStreetLamp(ctx, tx + 0.5, ly, ty + 0.5, 0.24, 'double', straightAxis === 'EW' ? 0 : 1, straightAxis === 'EW' ? 1 : 0, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + 0.0225);
    }
  } else if (style === 'bus_lane') {
    if (!topo.isBend) {
      for (const arm of spline.arms) {
        // Terracotta lane each side of a white dashed centre line.
        gGround.ribbon(arm.pts, spec.kRoad * 0.5, C.busLane, 0.0015, spec.kRoad * 0.5);
        gGround.ribbon(arm.pts, spec.kRoad * 0.5, C.busLane, 0.0015, -spec.kRoad * 0.5);
        emitDashedRibbon(gGround, arm.pts, 0.02, C.white, 0.002);
      }
    }
    // "BUS" paint every fourth tile along a straight run (one marking per lane, facing its own direction of travel).
    if (isTrueStraight && !underOverpass && (tx + ty) % 4 === 0) {
      const ns = topo.orthoMask === 5;
      const dx = ns ? 0 : 1;
      const dz = ns ? 1 : 0;
      const busY = (x: number, z: number): number => yAt(x, z) + 0.003;
      const off = spec.kRoad * 0.5;
      const lx = ns ? off : 0;
      const lz = ns ? 0 : off;
      emitBusText(gGround, tx + 0.5 + lx, ty + 0.5 + lz, dx, dz, busY);
      emitBusText(gGround, tx + 0.5 - lx, ty + 0.5 - lz, -dx, -dz, busY);
    }
  } else if (style === 'bus_tram') {
    if (!topo.isBend) {
      for (const arm of spline.arms) {
        if (!t.tramRouteMask) {
          gGround.ribbon(arm.pts, 0.27, C.transitBed, 0.0015);
          gMetal.ribbon(arm.pts, 0.016, C.railSteel, 0.0035, 0.062);
          gMetal.ribbon(arm.pts, 0.016, C.railSteel, 0.0035, -0.062);
        }
        emitDashedRibbon(gGround, arm.pts, 0.016, C.white, 0.002, 0.24);
        emitDashedRibbon(gGround, arm.pts, 0.016, C.white, 0.002, -0.24);
      }
    }
    // Overhead catenary poles & cross/contact wires (skipped under low expressway overpass ramps)
    const isNS = straightAxis === 'NS';
    const poleH = underViaduct ? 0.24 : 0.30;
    const wireY = yMid + (underViaduct ? 0.23 : 0.28);
    if ((isNS || straightAxis === 'EW') && !t.tramRouteMask && !underOverpass) {
      const p0x = isNS ? tx + 0.11 : tx + 0.5;
      const p0z = isNS ? ty + 0.5 : ty + 0.11;
      const p1x = isNS ? tx + 0.89 : tx + 0.5;
      const p1z = isNS ? ty + 0.5 : ty + 0.89;
      gMetal.cylinder(p0x, yAt(p0x, p0z) + spec.sidewalkH, p0z, 0.013, poleH, C.catenaryMetal, 6);
      gMetal.cylinder(p1x, yAt(p1x, p1z) + spec.sidewalkH, p1z, 0.013, poleH, C.catenaryMetal, 6);
      // Cross-span wire
      gMetal.box(tx + 0.5, wireY, ty + 0.5, isNS ? 0.80 : 0.01, 0.009, isNS ? 0.01 : 0.80, C.catenaryMetal);
      // Longitudinal contact wire
      gMetal.box(tx + 0.5, wireY - 0.012, ty + 0.5, isNS ? 0.012 : 1.0, 0.009, isNS ? 1.0 : 0.012, C.catenaryMetal);
      if ((tx + ty) % 2 === 0) {
        const py0 = yAt(p0x, p0z) + spec.sidewalkH;
        emitStreetLamp(ctx, p0x, py0, p0z, 0.22, 'modern', isNS ? 1 : 0, isNS ? 0 : 1, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + spec.sidewalkH + 0.002, true, C.catenaryMetal);
      }
    }
    // Grounded transit sidewalk furniture (clear of [0.40..0.60] catenary/shelter zone; emits even with tramRouteMask)
    if (isTrueStraight && !hasPropBlocker) {
      const sgn = hash01(tx, ty, 320) < 0.5 ? -1 : 1;
      const sOff = sgn * 0.425;
      const px0 = propNS ? tx + 0.5 + sOff : tx + 0.24;
      const pz0 = propNS ? ty + 0.24 : ty + 0.5 + sOff;
      const hb = hash01(tx, ty, 321);
      if (hb < 0.55) emitSidewalkBench(gSolid, px0, propYAt(px0, pz0), pz0, propNS);
      else emitSidewalkPlanter(gSolid, px0, propYAt(px0, pz0), pz0, 0.042, 0.042);
      if (hb < 0.75) {
        const px1 = propNS ? tx + 0.5 - sOff : tx + 0.76;
        const pz1 = propNS ? ty + 0.76 : ty + 0.5 - sOff;
        if (hb < 0.4) emitSidewalkKioskOrMailbox(gSolid, px1, propYAt(px1, pz1), pz1, true, propNS);
        else emitSidewalkBin(gSolid, px1, propYAt(px1, pz1), pz1);
      }
    }
  } else if (style === 'bike_green') {
    if (!topo.isBend) {
      for (const arm of spline.arms) {
        gGround.ribbon(arm.pts, 0.018, C.white, 0.002, spec.kRoad - 0.015);
        gGround.ribbon(arm.pts, 0.018, C.white, 0.002, -(spec.kRoad - 0.015));
        emitDashedRibbon(gGround, arm.pts, 0.018, C.white, 0.002);
      }
    }
    const isNS = straightAxis !== 'EW';
    // White bicycle priority diamonds
    if (straightAxis) {
      const dx = isNS ? 0 : 1;
      const dz = isNS ? 1 : 0;
      const rx = -dz;
      const rz = dx;
      emitBikeDiamond(gGround, tx + 0.5 + rx * 0.09 + dx * 0.24, yMid + 0.003, ty + 0.5 + rz * 0.09 + dz * 0.24, dx, dz);
      emitBikeDiamond(gGround, tx + 0.5 - rx * 0.09 - dx * 0.24, yMid + 0.003, ty + 0.5 - rz * 0.09 - dz * 0.24, -dx, -dz);
    }
    // Landscaped green verges with trees (or low shrubs under viaducts), shrubs & wooden benches
    const vergePts: Array<[number, number, boolean]> = isNS
      ? [
          [tx + 0.14, ty + 0.22, true],
          [tx + 0.86, ty + 0.78, true],
          [tx + 0.16, ty + 0.72, false],
          [tx + 0.84, ty + 0.28, false],
        ]
      : [
          [tx + 0.22, ty + 0.14, true],
          [tx + 0.78, ty + 0.86, true],
          [tx + 0.72, ty + 0.16, false],
          [tx + 0.28, ty + 0.84, false],
        ];
    for (const [vx, vz, isTree] of vergePts) {
      const vy = yAt(vx, vz) + 0.002;
      if (isTree && !underOverhead) {
        emitBroadleafTree(gSolid, vx, vy, vz, 0.64, C.leaf);
      } else {
        gSolid.dome(vx, vy, vz, 0.065, C.shrub, 7, 3, 0.85);
      }
    }
    if (!underOverpass) {
      const bx = isNS ? tx + 0.18 : tx + 0.5;
      const bz = isNS ? ty + 0.5 : ty + 0.18;
      emitBench(gSolid, bx, yAt(bx, bz) + 0.003, bz, isNS ? Math.PI * 0.5 : 0);
    }
  } else if (style === 'avenue_4lane') {
    if (!topo.isBend) {
      for (const arm of spline.arms) {
        emitDashedRibbon(gGround, arm.pts, 0.018, C.white, 0.002, 0.22);
        emitDashedRibbon(gGround, arm.pts, 0.018, C.white, 0.002, -0.22);
      }
    }
    if (straightAxis === 'NS') {
      gSolid.box(tx + 0.5, yMid, ty + 0.5, spec.medianHalfW * 2, 0.021, 0.92, C.curb, { top: C.medianGrass });
      if ((tx + ty) % 2 === 0) {
        if (underOverhead) gSolid.dome(tx + 0.5, yMid + 0.021, ty + 0.5, 0.065, C.shrub, 7, 3, 0.85);
        else emitBroadleafTree(gSolid, tx + 0.5, yMid + 0.021, ty + 0.5, 0.58, C.leaf);
      }
    } else if (straightAxis === 'EW') {
      gSolid.box(tx + 0.5, yMid, ty + 0.5, 0.92, 0.021, spec.medianHalfW * 2, C.curb, { top: C.medianGrass });
      if ((tx + ty) % 2 === 0) {
        if (underOverhead) gSolid.dome(tx + 0.5, yMid + 0.021, ty + 0.5, 0.065, C.shrub, 7, 3, 0.85);
        else emitBroadleafTree(gSolid, tx + 0.5, yMid + 0.021, ty + 0.5, 0.58, C.leaf);
      }
    }
    if ((tx + ty) % 2 === 1 && !underOverpass) {
      const ly = yMid + 0.021;
      emitStreetLamp(ctx, tx + 0.5, ly, ty + 0.5, 0.25, 'double', straightAxis === 'EW' ? 0 : 1, straightAxis === 'EW' ? 1 : 0, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + 0.0225);
    }
    // Slim avenue sidewalk furniture inside [0.023..0.087] / [0.913..0.977] (half-width <= 0.028)
    if (!hasPropBlocker) {
      if (isTrueStraight) {
        const edge = hash01(tx, ty, 324) < 0.5 ? 0.055 : 0.945;
        const along = hash01(tx, ty, 325) < 0.5 ? 0.3 : 0.7;
        const px = propNS ? tx + edge : tx + along;
        const pz = propNS ? ty + along : ty + edge;
        const py = propYAt(px, pz);
        const ha = hash01(tx, ty, 326);
        if (ha < 0.35) emitSidewalkPlanter(gSolid, px, py, pz, propNS ? 0.036 : 0.052, propNS ? 0.052 : 0.036);
        else if (ha < 0.65) emitSidewalkBench(gSolid, propNS ? tx + edge : tx + 0.5, propYAt(propNS ? tx + edge : tx + 0.5, propNS ? ty + 0.5 : ty + edge), propNS ? ty + 0.5 : ty + edge, propNS);
        else if (ha < 0.85) {
          emitSidewalkBin(gSolid, px, py, pz);
          const bx = propNS ? tx + edge : tx + (along < 0.5 ? 0.38 : 0.62);
          const bz = propNS ? ty + (along < 0.5 ? 0.38 : 0.62) : ty + edge;
          emitSidewalkBollard(gSolid, bx, propYAt(bx, bz), bz);
        } else emitSidewalkBikeRack(gMetal, px, py, pz, propNS);
      } else if (isIntersection && topo.diagMask === 0) {
        const px = tx + 0.945, pz = ty + 0.945;
        const py = propYAt(px, pz);
        if (hash01(tx, ty, 327) < 0.5) emitSidewalkBollard(gSolid, px, py, pz);
        else emitSidewalkBin(gSolid, px, py, pz);
      }
    }
  } else if (style === 'highway') {
    // An overpass ramp runs over this tile: its deck carries the median/barriers and nothing may poke through it
    const underRamp = overpassLift(tiles, tx + 0.5, ty + 0.5) > 0.01;
    if (!topo.isBend) {
      for (const arm of spline.arms) {
        gGround.ribbon(arm.pts, 0.02, C.white, 0.002, spec.kRoad - 0.028);
        gGround.ribbon(arm.pts, 0.02, C.white, 0.002, -(spec.kRoad - 0.028));
        emitDashedRibbon(gGround, arm.pts, 0.02, C.white, 0.002, 0.20);
        emitDashedRibbon(gGround, arm.pts, 0.02, C.white, 0.002, -0.20);
      }
      if (straightAxis && !underRamp) {
        emitSlopedCurb(gSolid, spline.centerline, 0, 0.048, -0.005, 0.068, C.jerseyBase, C.jerseyCap);
      }
    }
    // Outer concrete Jersey parapets on open orthogonal edges (omitted under overpassDeck, which carries its own)
    if (!underRamp) {
      if ((topo.orthoMask & 1) === 0) {
        emitSlopedCurb(gSolid, [[tx, yAt(tx, ty + 0.06), ty + 0.06], [tx + 1, yAt(tx + 1, ty + 0.06), ty + 0.06]], 0, 0.044, -0.01, 0.06, C.jerseyBase, C.jerseyCap);
      }
      if ((topo.orthoMask & 4) === 0) {
        emitSlopedCurb(gSolid, [[tx, yAt(tx, ty + 0.94), ty + 0.94], [tx + 1, yAt(tx + 1, ty + 0.94), ty + 0.94]], 0, 0.044, -0.01, 0.06, C.jerseyBase, C.jerseyCap);
      }
      if ((topo.orthoMask & 8) === 0) {
        emitSlopedCurb(gSolid, [[tx + 0.06, yAt(tx + 0.06, ty), ty], [tx + 0.06, yAt(tx + 0.06, ty + 1), ty + 1]], 0, 0.044, -0.01, 0.06, C.jerseyBase, C.jerseyCap);
      }
      if ((topo.orthoMask & 2) === 0) {
        emitSlopedCurb(gSolid, [[tx + 0.94, yAt(tx + 0.94, ty), ty], [tx + 0.94, yAt(tx + 0.94, ty + 1), ty + 1]], 0, 0.044, -0.01, 0.06, C.jerseyBase, C.jerseyCap);
      }
    }
    if ((tx + ty) % 2 === 0 && !underRamp) {
      emitStreetLamp(ctx, tx + 0.5, yMid + 0.048, ty + 0.5, 0.28, 'highway', straightAxis === 'EW' ? 0 : 1, straightAxis === 'EW' ? 1 : 0, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + 0.004);
    }
  }

  // 3b. Zebra crosswalks (every sidewalk style): junction arms + mid-block, from the pedestrian network.
  {
    const inset = style === 'avenue_4lane' ? 0.1 : 0.11;
    const hw = spec.kRoad * (style === 'avenue_4lane' ? 0.88 : 0.86);
    for (const site of crosswalkSites_) {
      if (site.kind === 'midblock') {
        const ns = site.axis === 'NS';
        const cxm = tx + 0.5;
        const czm = ty + 0.5;
        emitZebraCrosswalk(gGround, cxm, yAt(cxm, czm) + 0.003, czm, ns ? 0 : 1, ns ? 1 : 0, hw, spec.medianHalfW > 0 ? spec.medianHalfW + 0.03 : 0);
      } else if (site.arm === 'N') emitZebraCrosswalk(gGround, tx + 0.5, yAt(tx + 0.5, ty + inset) + 0.003, ty + inset, 0, -1, hw);
      else if (site.arm === 'S') emitZebraCrosswalk(gGround, tx + 0.5, yAt(tx + 0.5, ty + 1 - inset) + 0.003, ty + 1 - inset, 0, 1, hw);
      else if (site.arm === 'W') emitZebraCrosswalk(gGround, tx + inset, yAt(tx + inset, ty + 0.5) + 0.003, ty + 0.5, -1, 0, hw);
      else if (site.arm === 'E') emitZebraCrosswalk(gGround, tx + 1 - inset, yAt(tx + 1 - inset, ty + 0.5) + 0.003, ty + 0.5, 1, 0, hw);
    }
  }

  // 4. Shared Overlays (crossings, stops, subway, potholes)
  emitRoadOverlays(ctx, tx, ty, t, topo.orthoMask, spec.kRoad, spec.sidewalkH);
}

export function emitRoundaboutTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gGlass = ctx.batches.glass;
  const gEmis = ctx.batches.emissive;

  const baseY = tileBaseY(t) + ROAD_LIFT;
  const cx = tx + 0.5;
  const cz = ty + 0.5;

  // Full limestone plaza apron
  gGround.quad([tx, baseY, ty], [tx, baseY, ty + 1], [tx + 1, baseY, ty + 1], [tx + 1, baseY, ty], C.sidewalk);

  // 4 corner planted islands with stone curb, shrubs & broadleaf trees (ref2 #8)
  const cornerPts: ReadonlyArray<[number, number, number, number]> = [
    [tx, ty, 1, 1],
    [tx + 1, ty, -1, 1],
    [tx + 1, ty + 1, -1, -1],
    [tx, ty + 1, 1, -1],
  ];
  for (const [kx, kz, sx, sz] of cornerPts) {
    const p0: V3 = [kx, baseY + 0.016, kz];
    const p1: V3 = [kx + sx * 0.24, baseY + 0.016, kz];
    const p2: V3 = [kx + sx * 0.14, baseY + 0.016, kz + sz * 0.14];
    const p3: V3 = [kx, baseY + 0.016, kz + sz * 0.24];
    if (sx * sz > 0) gGround.quad(p0, p3, p2, p1, C.medianGrass);
    else gGround.quad(p0, p1, p2, p3, C.medianGrass);
    const txTree = kx + sx * 0.10;
    const tzTree = kz + sz * 0.10;
    emitBroadleafTree(gSolid, txTree, baseY + 0.016, tzTree, 0.54, C.leaf);
  }

  // Approach stubs & zebra crosswalks on N/E/S/W
  const approachStub = 0.24;
  gGround.box(cx, baseY + 0.001, ty + approachStub * 0.5, 0.44, 0.002, approachStub, C.asphaltDark, { noBottom: true });
  gGround.box(cx, baseY + 0.001, ty + 1 - approachStub * 0.5, 0.44, 0.002, approachStub, C.asphaltDark, { noBottom: true });
  gGround.box(tx + approachStub * 0.5, baseY + 0.001, cz, approachStub, 0.002, 0.44, C.asphaltDark, { noBottom: true });
  gGround.box(tx + 1 - approachStub * 0.5, baseY + 0.001, cz, approachStub, 0.002, 0.44, C.asphaltDark, { noBottom: true });

  for (const site of crosswalkSitesAtTile(ctx.tiles, tx, ty)) {
    if (site.arm === 'N') emitZebraCrosswalk(gGround, cx, baseY + 0.003, ty + 0.075, 0, -1, 0.20);
    else if (site.arm === 'S') emitZebraCrosswalk(gGround, cx, baseY + 0.003, ty + 0.925, 0, 1, 0.20);
    else if (site.arm === 'W') emitZebraCrosswalk(gGround, tx + 0.075, baseY + 0.003, cz, -1, 0, 0.20);
    else if (site.arm === 'E') emitZebraCrosswalk(gGround, tx + 0.925, baseY + 0.003, cz, 1, 0, 0.20);
  }

  // Circular asphalt rotary ring + dashed lane circle
  emitRing(gGround, cx, baseY + 0.002, cz, 0.205, 0.425, 20, C.asphaltDark);
  const dashSegs = 16;
  for (let i = 0; i < dashSegs; i += 2) {
    const a0 = (i / dashSegs) * Math.PI * 2;
    const a1 = ((i + 0.8) / dashSegs) * Math.PI * 2;
    const r0 = 0.305, r1 = 0.325;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    gGround.quad(
      [cx + c0 * r0, baseY + 0.0035, cz + s0 * r0],
      [cx + c1 * r0, baseY + 0.0035, cz + s1 * r0],
      [cx + c1 * r1, baseY + 0.0035, cz + s1 * r1],
      [cx + c0 * r1, baseY + 0.0035, cz + s0 * r1],
      C.white
    );
  }

  // Central curbed flowerbed + colorful blooms
  gSolid.cylinder(cx, baseY, cz, 0.205, 0.022, C.stone, 16, 0.205, C.medianGrass);
  const flowerCols = [C.flowerRed, C.flowerGold, C.flowerPink];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const fx = cx + Math.cos(a) * 0.155;
    const fz = cz + Math.sin(a) * 0.155;
    gSolid.box(fx, baseY + 0.022, fz, 0.032, 0.018, 0.032, flowerCols[i % flowerCols.length]);
  }

  // Central tiered stone fountain
  gSolid.cylinder(cx, baseY + 0.02, cz, 0.11, 0.035, C.stone, 12);
  emitDisc(gGlass, cx, baseY + 0.056, cz, 0.09, 12, C.fountainWater, 2.25);
  gSolid.cylinder(cx, baseY + 0.05, cz, 0.028, 0.06, C.stone, 8);
  gSolid.cylinder(cx, baseY + 0.105, cz, 0.055, 0.02, C.stone, 10);
  gSolid.cylinder(cx, baseY + 0.125, cz, 0.012, 0.04, C.fountainWater);
  // Make sure emissive vertex has e > 0 by adding a subtle glowing finial orb on top
  gEmis.box(cx, baseY + 0.165, cz, 0.022, 0.022, 0.022, C.warmLamp, { e: 2.75 });
}

export function emitTollBoothTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gGlass = ctx.batches.glass;
  const gEmis = ctx.batches.emissive;

  const baseY = tileBaseY(t) + ROAD_LIFT;
  const topo = computeRoadTileTopology(ctx.tiles, tx, ty);
  const isNS =
    topo.orthoMask !== 0
      ? (topo.orthoMask & 5) !== 0 && (topo.orthoMask & 10) === 0
      : (t.roadDir ?? 0) === 0 || t.roadDir === 4;
  const rotY = isNS ? 0 : Math.PI * 0.5;
  const cx = tx + 0.5;
  const cz = ty + 0.5;

  // Full concrete toll plaza apron + asphalt lanes
  gGround.quad([tx, baseY, ty], [tx, baseY, ty + 1], [tx + 1, baseY, ty + 1], [tx + 1, baseY, ty], C.asphaltDark);
  gGround.box(cx, baseY + 0.002, cz, isNS ? 0.94 : 0.24, 0.004, isNS ? 0.24 : 0.94, C.sidewalk, { noBottom: true });

  // Toll booths (2 booths flanking center/outer islands)
  for (const off of [-0.28, 0, 0.28]) {
    const bx = cx + (isNS ? off : 0);
    const bz = cz + (isNS ? 0 : off);
    gSolid.box(bx, baseY + 0.004, bz, 0.08, 0.022, 0.14, C.jerseyCap, { rotY });
    if (off !== 0) {
      gSolid.box(bx, baseY + 0.026, bz, 0.065, 0.095, 0.11, C.boothWhite, { rotY });
      gGlass.box(bx, baseY + 0.065, bz, 0.068, 0.04, 0.07, C.glassTint, { rotY, e: 2.35 });
    }
  }

  // Barrier arms
  for (const laneOff of [-0.14, 0.14]) {
    const ax = cx + (isNS ? laneOff : 0.05);
    const az = cz + (isNS ? 0.05 : laneOff);
    gSolid.box(ax, baseY + 0.045, az, isNS ? 0.16 : 0.016, 0.014, isNS ? 0.016 : 0.16, C.redBeacon);
  }

  // Steel gantry columns & orange overhead canopy
  for (const side of [-0.42, 0.42]) {
    const px = cx + (isNS ? side : 0);
    const pz = cz + (isNS ? 0 : side);
    gMetal.cylinder(px, baseY, pz, 0.02, 0.21, C.iron, 6);
  }
  gSolid.box(cx, baseY + 0.19, cz, isNS ? 0.94 : 0.24, 0.05, isNS ? 0.24 : 0.94, C.tollCanopy, { top: shade(C.tollCanopy, 1.12) });

  // Glowing green toll status beacons
  gEmis.box(cx + (isNS ? -0.14 : 0), baseY + 0.205, cz + (isNS ? 0 : -0.14), 0.032, 0.032, 0.032, C.greenBeacon, { e: 1.0 });
  gEmis.box(cx + (isNS ? 0.14 : 0), baseY + 0.205, cz + (isNS ? 0 : 0.14), 0.032, 0.032, 0.032, C.greenBeacon, { e: 1.0 });
}

export function emitPedestrianStreetTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { mesh, tiles } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const clampX = (x: number): number => Math.max(tx, Math.min(tx + 1 - 1e-5, x));
  const clampZ = (z: number): number => Math.max(ty, Math.min(ty + 1 - 1e-5, z));
  const yAt = (x: number, z: number): number => surfaceRoadYAt(mesh, tiles, clampX(x), clampZ(z));

  // Mosaic plaza pavers (4x4 checkerboard pattern)
  const paverCols = [C.paverA, C.paverB, C.paverC];
  const N = 4;
  for (let pz = 0; pz < N; pz++) {
    for (let px = 0; px < N; px++) {
      const x0 = tx + px / N;
      const x1 = tx + (px + 1) / N;
      const z0 = ty + pz / N;
      const z1 = ty + (pz + 1) / N;
      const col = paverCols[(px + pz + tx + ty) % paverCols.length];
      gGround.quad([x0, yAt(x0, z0), z0], [x0, yAt(x0, z1), z1], [x1, yAt(x1, z1), z1], [x1, yAt(x1, z0), z0], col);
    }
  }

  // Planter box + tree on alternating tiles
  if ((tx + ty) % 2 === 0) {
    const px = tx + 0.24, pz = ty + 0.24;
    const py = yAt(px, pz);
    gSolid.box(px, py, pz, 0.16, 0.03, 0.16, C.stone, { top: C.medianGrass });
    emitBroadleafTree(gSolid, px, py + 0.03, pz, 0.52, C.leaf);
  }
  // Café umbrella + bistro table & stools
  if (hash01(tx, ty, 33) > 0.35) {
    const ux = tx + 0.72, uz = ty + 0.68;
    const uy = yAt(ux, uz);
    ctx.batches.metal.cylinder(ux, uy, uz, 0.009, 0.14, C.iron, 5);
    gSolid.dome(ux, uy + 0.11, uz, 0.095, (tx + ty) % 2 === 0 ? C.umbrellaRed : C.umbrellaBlue, 8, 2, 0.55);
    emitSidewalkCafeSet(gSolid, ctx.batches.metal, ux, uy - 0.002, uz);
  }
  // Odd-tile market stall / flower planter / bike rack (clear of tree at even tiles, lamp at 0.82/0.18, subway at 0.87/0.13)
  if ((tx + ty) % 2 === 1 && !t.hasSubwayStation && !t.hasBusStop && !t.manualStopKind) {
    const px = tx + 0.26, pz = ty + 0.26;
    const py = yAt(px, pz) - 0.002;
    const hp = hash01(tx, ty, 331);
    if (hp < 0.4) emitSidewalkPlanter(gSolid, px, py, pz, 0.08, 0.05);
    else if (hp < 0.75) emitSidewalkKioskOrMailbox(gSolid, px, py, pz, true, false);
    else emitSidewalkBikeRack(ctx.batches.metal, px, py, pz, false);
  }
  // Bench & warm pedestrian streetlamp (pool sampled at lamp's own XZ so sloped tiles stay grounded)
  emitBench(gSolid, tx + 0.25, yAt(tx + 0.25, ty + 0.76), ty + 0.76, 0);
  emitStreetLamp(ctx, tx + 0.82, yAt(tx + 0.82, ty + 0.18), ty + 0.18, 0.20, 'vintage', 0, 0, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + 0.002);

  emitRoadOverlays(ctx, tx, ty, t, 0, 0.35, 0);
}

export function emitCanalTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles } = ctx;
  const gSolid = ctx.batches.solid;
  const gGlass = ctx.batches.glass;
  const gEmis = ctx.batches.emissive;

  const topo = computeRoadTileTopology(tiles, tx, ty);
  const m = topo.canalMask; // N=1, E=2, S=4, W=8
  const baseY = tileBaseY(t);
  const wallTop = baseY + 0.055;
  const wallBot = Math.min(WATER_Y - 0.15, baseY - 0.15);
  const rimW = 0.13;

  // Recessed visible canal water surface above land quad when elevation >= 1
  if (t.elevation > 0) {
    const wy = baseY + 0.016;
    gGlass.quad([tx, wy, ty], [tx, wy, ty + 1], [tx + 1, wy, ty + 1], [tx + 1, wy, ty], C.canalWater, 2.08);
  }

  // Retaining walls & stone coping only on non-water-connected edges
  const emitBankWall = (cx: number, cz: number, sx: number, sz: number): void => {
    const h = wallTop - wallBot;
    gSolid.box(cx, wallBot, cz, sx, h, sz, C.canalStone, { top: C.canalCoping });
    // Coping lip slightly wider
    gSolid.box(cx, wallTop - 0.018, cz, sx + 0.02, 0.022, sz + 0.02, C.canalCoping);
  };

  if ((m & 1) === 0) emitBankWall(tx + 0.5, ty + rimW * 0.5, 1.0, rimW);
  if ((m & 4) === 0) emitBankWall(tx + 0.5, ty + 1 - rimW * 0.5, 1.0, rimW);
  if ((m & 8) === 0) emitBankWall(tx + rimW * 0.5, ty + 0.5, rimW, 1.0);
  if ((m & 2) === 0) emitBankWall(tx + 1 - rimW * 0.5, ty + 0.5, rimW, 1.0);

  // Corner mooring bollards & canal lanterns on dry banks
  if ((m & 1) === 0 && (m & 8) === 0) {
    gSolid.cylinder(tx + 0.08, wallTop, ty + 0.08, 0.022, 0.045, C.iron, 6);
  }
  if ((m & 4) === 0 && (m & 2) === 0) {
    gSolid.cylinder(tx + 0.92, wallTop, ty + 0.92, 0.022, 0.045, C.iron, 6);
  }
  if ((tx + ty) % 2 === 0) {
    if ((m & 1) === 0) {
      gSolid.cylinder(tx + 0.5, wallTop, ty + 0.06, 0.011, 0.16, C.iron, 6);
      gEmis.box(tx + 0.5, wallTop + 0.16, ty + 0.06, 0.032, 0.032, 0.032, C.warmLamp, { e: 1.0 });
    } else if ((m & 8) === 0) {
      gSolid.cylinder(tx + 0.06, wallTop, ty + 0.5, 0.011, 0.16, C.iron, 6);
      gEmis.box(tx + 0.06, wallTop + 0.16, ty + 0.5, 0.032, 0.032, 0.032, C.warmLamp, { e: 1.0 });
    }
  }
}

/**
 * The street under an expressway overpass: a plain straight crossing on the cross axis, in the style of the street
 * it joins, with kerbs and centre line. No lamps or furniture, which would stand up through the deck
 * (emitOverpassDeck in overpassDeck.ts draws the highway above).
 */
export function emitOverpassUnderpass(ctx: ChunkBuildContext, tx: number, ty: number, _t: Tile): void {
  const { tiles, mesh } = ctx;
  const span = overpassSpanAt(tiles, tx, ty);
  if (!span) return;
  const mask = span.crossMask;
  if (mask === 0) return;
  const arms: ReadonlyArray<{ bit: number; dx: number; dy: number }> = [
    { bit: 1, dx: 0, dy: -1 },
    { bit: 2, dx: 1, dy: 0 },
    { bit: 4, dx: 0, dy: 1 },
    { bit: 8, dx: -1, dy: 0 },
  ];
  // Take the style of the street it joins (an expressway, when this is a highway passing over another)
  let style: RoadStyle = 'street';
  for (const a of arms) {
    const n = tiles[ty + a.dy]?.[tx + a.dx];
    if ((mask & a.bit) !== 0 && n && n.structure === 'road') {
      style = getEffectiveRoadStyle(n);
      break;
    }
  }
  if (style === 'highway_elevated') style = 'highway';
  const spec = roadWidthSpec(style, 2);
  const col =
    style === 'highway' ? C.asphaltHwy : style === 'dirt' ? C.dirt : style === 'cobble' ? C.cobbleBase : style === 'one_way' || style === 'avenue_4lane' ? C.asphaltDark : C.asphalt;
  if (spec.hasSidewalk) {
    emitSidewalkApron(ctx, tx, ty, mask, 0, spec.kRoad, spec.kCurb, spec.sidewalkH, C.sidewalk, false);
  } else if (style === 'highway') {
    emitSidewalkApron(ctx, tx, ty, mask, 0, spec.kRoad, spec.kCurb, 0.012, C.jerseyBase, false);
  }
  const yMid = surfaceRoadYAt(mesh, tiles, tx + 0.5, ty + 0.5);
  emitDisc(ctx.batches.ground, tx + 0.5, yMid, ty + 0.5, spec.kRoad * 1.06, 8, col);
  for (const a of arms) {
    if ((mask & a.bit) === 0) continue;
    const pts: V3[] = [];
    for (let i = 0; i <= 4; i++) {
      const x = tx + 0.5 + a.dx * 0.5 * (i / 4);
      const z = ty + 0.5 + a.dy * 0.5 * (i / 4);
      pts.push([x, surfaceRoadYAt(mesh, tiles, x, z), z]);
    }
    ctx.batches.ground.ribbon(pts, spec.kRoad * 2, col, 0);
    if (style === 'highway') {
      emitDashedRibbon(ctx.batches.ground, pts, 0.02, C.white, 0.002, 0.2);
      emitDashedRibbon(ctx.batches.ground, pts, 0.02, C.white, 0.002, -0.2);
    } else if (style !== 'dirt' && style !== 'cobble') {
      emitDashedRibbon(ctx.batches.ground, pts, 0.024, C.white, 0.002);
    }
  }
}
