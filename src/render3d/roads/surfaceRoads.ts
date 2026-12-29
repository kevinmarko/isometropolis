/**
 * Surface Road Kits (all 10 RoadStyle values), Roundabout, Toll Booth,
 * Pedestrian Street, Canal, and Road Overlays (crossings, stops, subway stairs,
 * potholes, streetlamps & night light pools).
 */
import { CardinalDir8, RoadStyle, Tile, getRailCurveGeom } from '../../types.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { getEffectiveRoadStyle } from '../../sim/constants.ts';
import { crosswalkSitesAtTile } from '../../sim/pedestrianNet.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { RAIL_GAUGE_HALF, RAIL_HEAD_CROSSING_Y, RAIL_TRACK_OFFSET, nearOnly } from './railGeom.ts';
import { ROAD_LIFT, WATER_Y, hash01, tileBaseY, tileCornerHeights } from '../coords3d.ts';
import { GeoBatch, RGB, V3, mix, rgb, shade } from '../geoKit.ts';
import { perfOn } from '../perf/perfFlags.ts';
import { valueNoise2, tileShoreSdf } from '../terrainField.ts';
import { emitBroadleafTree, emitFarBroadleaf, seasonalLeafCol } from '../vegetation3d.ts';
import { hasNearbyOverpass, isRailOverRoadOverpassTile, overpassLift, overpassSpanAt } from './overpassGeometry.ts';
import { emitRailOverpassSpan } from './overpassDeck.ts';
import { emitCountryTrack, trackEnv } from './countryTrack.ts';
import {
  buildRoadSpline,
  computeRoadTileTopology,
  roadWidthSpec,
  surfaceRoadYAt,
} from './splines.ts';

// Shared palette
function emitSeasonalRoadTree(ctx: ChunkBuildContext, g: GeoBatch, x: number, y: number, z: number, sc: number, col: RGB): void {
  const snowy = ctx.season === 'Winter' && (ctx.snowyWinter ?? (typeof ctx.state?.getSnowyWinter !== 'function' || ctx.state.getSnowyWinter()));
  const c = seasonalLeafCol(col, ctx.season, snowy, Math.round(x * 7 + z * 13));
  const nearTree = ctx.batches.treeNear && ctx.batches.treeFar ? ctx.batches.treeNear : g;
  const farTree = ctx.batches.treeNear && ctx.batches.treeFar ? ctx.batches.treeFar : null;
  emitBroadleafTree(nearTree, x, y, z, sc, c, false, farTree ? 1 : 0);
  if (farTree && g === ctx.batches.solid) {
    emitFarBroadleaf(farTree, x, y, z, sc, c);
  }
}

const C = {
  asphalt: rgb('#495059'),
  asphaltDark: rgb('#3d434b'),
  asphaltHwy: rgb('#383f48'),
  // Pavement (art pass 2026-12-13): the old flat #c4beb0 read as pale grey next to the coloured buildings. Warmer and
  // about 10 percent darker (sidewalkTone() varies it per stretch), joints a step darker, and a kerb that reads:
  // a light kerbstone lip on top (curbStone) over a dark riser (curbFace).
  sidewalk: rgb('#b2a691'),
  sidewalkJoint: rgb('#978b77'),
  curbStone: rgb('#cdc3ad'),
  curbFace: rgb('#766f64'),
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
  weatheredFence: rgb('#85735a'),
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
  signalPole: rgb('#626e7c'),
  signalHousing: rgb('#d9a426'),
  signalVisor: rgb('#3b434e'),
  oilLamp: rgb('#f59e0b'),
  unlitBulb: rgb('#2c3540'),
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
  lampPool: rgb('#b2a691'), // = sidewalk tone so the pool is invisible by day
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
  tourCrimson: rgb('#c42636'),
  tourGold: rgb('#e0b038'),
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
  // In-place road modifiers (all concrete/steel strictly >= 0.22 linear luminance)
  modSteel: rgb('#828d98'),
  modSteelLight: rgb('#8a95a0'),
  modConcrete: rgb('#cfd5db'),
  modConcreteCap: rgb('#e2e8f0'),
  modLimestone: rgb('#dcd8cc'),
  modLimestoneCurb: rgb('#bfc5cc'),
  // Cool acoustic glass pane (e = 0, zero baked daytime yellow)
  modAcousticGlass: rgb('#8fb0c7'),
  modGrateSoil: rgb('#6c5844'),
  modGrateRim: rgb('#7e8792'),
  modSignRed: rgb('#dc2626'),
  modSignWhite: rgb('#f1f5f9'),
  modSignTruck: rgb('#334155'),
};

/** Base sidewalk colour (shared with the elevated-road entrance apron). */
export const SIDEWALK_BASE: RGB = C.sidewalk;

/** Four close paving tones (cool, warm, light, grey-brown): one is picked per 4x4-tile stretch so a street is not one flat slab. */
const SIDEWALK_TONES: readonly RGB[] = [rgb('#b2a691'), rgb('#aaa08e'), rgb('#b9ab93'), rgb('#ad9f8a')];
/** The same four for old cobbled streets, which keep their lighter, sandier stone. */
const COBBLE_SIDEWALK_TONES: readonly RGB[] = [rgb('#c6b99b'), rgb('#bdb294'), rgb('#cdbf9e'), rgb('#c1b496')];

/** Sidewalk paving tone of the 4x4-tile stretch that tile (tx, ty) belongs to (deterministic, no per-tile noise). */
export function sidewalkTone(tx: number, ty: number, cobble = false): RGB {
  const tones = cobble ? COBBLE_SIDEWALK_TONES : SIDEWALK_TONES;
  return tones[Math.floor(hash01(tx >> 2, ty >> 2, 41) * tones.length) % tones.length];
}

// ---------------------------------------------------------------------------
// Road wear (3D polish pass, design section 2): colour only, no geometry, no new faces. The carriageway vertices a
// tile has just emitted are tinted from a continuous world-space field, so neighbouring tiles share their edge values
// (no seams) and a street reads as one long worn strip rather than a row of identical slabs. Sidewalks, kerbs,
// markings and overlays are emitted outside the tinted range and stay crisp.
//
// Type safety: even the worst case (a street at -4.7 % value inside a junction stain) stays clearly lighter than the
// best avenue (+4.7 %), so a road never reads as another type. The weather shader finds roads by colour
// (materials3d.ts WX_SURFACE), so the wear gives winter snow and wet sheen on carriageways the same soft patchiness
// (a few percent of road mask); it does not leave the road detector.
// ---------------------------------------------------------------------------

/** Broad value swing of +-3.5 %, wavelength ~3.6 tiles. */
export const ROAD_WEAR_AMP = 0.035;
/** Fine value swing of +-1.2 %, wavelength ~1.1 tiles. */
export const ROAD_WEAR_FINE_AMP = 0.012;
/** Aged asphalt bleaches warm grey: r * (1 + w), b * (1 - w) with w in 0..ROAD_WEAR_WARM. */
export const ROAD_WEAR_WARM = 0.012;
/** Up to 5 % darker at a junction centre (oil, tyre scrub), fading out over ROAD_JUNCTION_RADIUS. */
export const ROAD_JUNCTION_STAIN = 0.05;
/** Tiles from a junction centre over which the stain fades to nothing. */
const ROAD_JUNCTION_RADIUS = 0.2;

/** Value multiplier for a carriageway vertex at world (x, z): 1 +- (AMP + FINE_AMP), continuous in x and z. */
export function roadWearFactor(x: number, z: number): number {
  return (
    1 +
    ROAD_WEAR_AMP * (2 * valueNoise2(x * 0.28, z * 0.28, 4101) - 1) +
    ROAD_WEAR_FINE_AMP * (2 * valueNoise2(x * 0.9 + 7, z * 0.9 - 3, 4102) - 1)
  );
}

/** Wear strength of a road style: 1 asphalt, 0.5 cobble, 0 (skipped) for dirt (already hashed per tile) and bike_green. */
/** Darkens outer curb-adjacent carriageway vertices (crown-to-curb gutter shadow, zero extra materials). */
function applyCurbGutterAO(
  g: GeoBatch,
  from: number,
  centerCoord: number,
  isNS: boolean,
  halfW: number
): void {
  const to = g.vertexCount;
  if (to <= from) return;
  const pos = g.pos;
  const col = g.col;
  const edgeThresh = halfW - 0.015;
  for (let i = from; i < to; i++) {
    const coord = isNS ? pos[i * 3] : pos[i * 3 + 2];
    if (Math.abs(coord - centerCoord) >= edgeThresh) {
      col[i * 3] *= 0.86;
      col[i * 3 + 1] *= 0.86;
      col[i * 3 + 2] *= 0.86;
    }
  }
}

function roadWearAmpFor(style: RoadStyle): number {
  if (!perfOn('roadWear') || style === 'dirt' || style === 'bike_green') return 0;
  return style === 'cobble' ? 0.5 : 1;
}

/**
 * Tints the `g` vertices [from, g.vertexCount): the value factor (`roadWearFactor`), a warm shift
 * (`valueNoise2(x * 0.16, z * 0.16, 4103)`) and, when `junction` is given, the junction stain, a radial gradient that
 * peaks at the centre vertex of the hub. `amp` scales every amplitude (1 asphalt, 0.5 cobble); 0 does nothing.
 * Reads positions only, so the result depends on where a vertex is, never on which tile or triangle emitted it.
 */
function applyRoadWear(g: GeoBatch, from: number, amp: number, junction: { cx: number; cz: number } | null): void {
  const to = g.vertexCount;
  if (amp <= 0 || to <= from) return;
  const pos = g.pos;
  const col = g.col;
  for (let i = from; i < to; i++) {
    const x = pos[i * 3];
    const z = pos[i * 3 + 2];
    let f = 1 + (roadWearFactor(x, z) - 1) * amp;
    if (junction) {
      const d = Math.hypot(x - junction.cx, z - junction.cz);
      if (d < ROAD_JUNCTION_RADIUS) {
        const k = 1 - d / ROAD_JUNCTION_RADIUS;
        f *= 1 - ROAD_JUNCTION_STAIN * amp * k * k * (3 - 2 * k);
      }
    }
    const w = ROAD_WEAR_WARM * amp * valueNoise2(x * 0.16, z * 0.16, 4103);
    col[i * 3] *= f * (1 + w);
    col[i * 3 + 1] *= f;
    col[i * 3 + 2] *= f * (1 - w);
  }
}

/**
 * Width of the kerbstone lip along a road edge (tiles) and how far it sits above the sidewalk top. 4.5 mm clears the
 * 2 mm lamp-pool decals on the same sidewalk by more than the 1 mm coplanar probe threshold.
 */
const KERB_LIP_W = 0.022;
const KERB_LIP_LIFT = 0.0045;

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
  topCol: RGB = shade(sideCol, 1.08),
  startTan?: [number, number],
  endTan?: [number, number],
  skipEndCaps = false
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
    if (i === 0 && startTan) {
      dx = startTan[0];
      dz = startTan[1];
    } else if (i === pts.length - 1 && endTan) {
      dx = endTan[0];
      dz = endTan[1];
    }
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
  if (!skipEndCaps) {
    // End caps
    g.quad(outerLo[0], outerHi[0], innerHi[0], innerLo[0], darkSide);
    const last = pts.length - 1;
    g.quad(innerLo[last], innerHi[last], outerHi[last], outerLo[last], darkSide);
  }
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
  emitDisc(g, cx, yFn, cz, r, 10, col, 2.012);
  emitDisc(g, cx, (px, pz) => yFn(px, pz) + 0.0004, cz, r * 0.55, 10, col, 2.026);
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

type P2 = [number, number];

interface TileHeightInfo {
  tx: number;
  ty: number;
  isFlat: boolean;
  diag00_11: boolean;
  flatY: number;
  yAt: (x: number, z: number) => number;
}

/**
 * Per-tile height evaluator matching terrain3d.ts's exact 2-triangle diagonal split.
 * Flat tiles (~94%) take a constant O(1) fast path; sloped tiles evaluate the two
 * affine half-planes inline without repeated map/corner lookups.
 */
function makeTileHeightInfo(mesh: TerrainMeshCache, tiles: Tile[][], tx: number, ty: number): TileHeightInfo {
  const [h00, h10, h11, h01] = tileCornerHeights(mesh, tiles, tx, ty);
  const isFlat =
    Math.abs(h00 - h10) <= 1e-6 &&
    Math.abs(h10 - h11) <= 1e-6 &&
    Math.abs(h11 - h01) <= 1e-6;
  const diag00_11 = Math.abs(h00 - h11) <= Math.abs(h10 - h01);
  const flatY = h00 + ROAD_LIFT;
  const yAt = (x: number, z: number): number => {
    if (x < tx || x > tx + 1 || z < ty || z > ty + 1) {
      return surfaceRoadYAt(mesh, tiles, x, z);
    }
    if (isFlat) return flatY;
    const fx = x - tx;
    const fz = z - ty;
    if (diag00_11) {
      return (
        (fz >= fx
          ? h00 + fz * (h01 - h00) + fx * (h11 - h01)
          : h00 + fx * (h10 - h00) + fz * (h11 - h10)) + ROAD_LIFT
      );
    }
    return (
      (fx + fz <= 1
        ? h00 + fx * (h10 - h00) + fz * (h01 - h00)
        : h11 + (1 - fx) * (h01 - h11) + (1 - fz) * (h10 - h11)) + ROAD_LIFT
    );
  };
  return { tx, ty, isFlat, diag00_11, flatY, yAt };
}

function emitUpTri(g: GeoBatch, a: V3, b: V3, c: V3, col: RGB, e = 0): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  if (Math.hypot(nx, ny, nz) <= 1e-7) return;
  if (ny >= 0) g.tri(a, b, c, col, e);
  else g.tri(a, c, b, col, e);
}

function clipHalfPlane(poly: ReadonlyArray<P2>, evalS: (p: P2) => number, keepNonNeg: boolean): P2[] {
  const n = poly.length;
  if (n < 3) return [];
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const cur = poly[i];
    const prev = poly[(i + n - 1) % n];
    const sc = keepNonNeg ? evalS(cur) : -evalS(cur);
    const sp = keepNonNeg ? evalS(prev) : -evalS(prev);
    const curIn = sc >= -1e-9;
    const prevIn = sp >= -1e-9;
    if (curIn) {
      if (!prevIn) {
        const denom = sp - sc;
        const u = Math.abs(denom) > 1e-12 ? sp / denom : 0;
        out.push([prev[0] + (cur[0] - prev[0]) * u, prev[1] + (cur[1] - prev[1]) * u]);
      }
      out.push(cur);
    } else if (prevIn) {
      const denom = sp - sc;
      const u = Math.abs(denom) > 1e-12 ? sp / denom : 0;
      out.push([prev[0] + (cur[0] - prev[0]) * u, prev[1] + (cur[1] - prev[1]) * u]);
    }
  }
  return out;
}

function emitPolyFan(g: GeoBatch, hi: TileHeightInfo, poly: ReadonlyArray<P2>, lift: number, col: RGB, e = 0): void {
  if (poly.length < 3) return;
  const p0x = poly[0][0], p0z = poly[0][1];
  const a: V3 = [p0x, hi.yAt(p0x, p0z) + lift, p0z];
  let prevX = poly[1][0], prevZ = poly[1][1];
  let prev: V3 = [prevX, hi.yAt(prevX, prevZ) + lift, prevZ];
  for (let i = 2; i < poly.length; i++) {
    const cx = poly[i][0], cz = poly[i][1];
    const cur: V3 = [cx, hi.yAt(cx, cz) + lift, cz];
    emitUpTri(g, a, prev, cur, col, e);
    prev = cur;
  }
}

/**
 * Emits a convex 2D polygon clipped along the tile's terrain diagonal when sloped,
 * guaranteeing zero terrain bleed-through and exact coplanar layer separation everywhere.
 */
function emitConformingPoly(g: GeoBatch, hi: TileHeightInfo, poly: ReadonlyArray<P2>, lift: number, col: RGB, e = 0): void {
  if (poly.length < 3) return;
  if (hi.isFlat) {
    emitPolyFan(g, hi, poly, lift, col, e);
    return;
  }
  const { tx, ty, diag00_11 } = hi;
  const evalS = diag00_11
    ? (p: P2): number => (p[0] - tx) - (p[1] - ty)
    : (p: P2): number => (p[0] - tx) + (p[1] - ty) - 1;
  let hasPos = false;
  let hasNeg = false;
  for (let i = 0; i < poly.length; i++) {
    const s = evalS(poly[i]);
    if (s > 1e-7) hasPos = true;
    else if (s < -1e-7) hasNeg = true;
  }
  if (!hasPos || !hasNeg) {
    emitPolyFan(g, hi, poly, lift, col, e);
    return;
  }
  emitPolyFan(g, hi, clipHalfPlane(poly, evalS, true), lift, col, e);
  emitPolyFan(g, hi, clipHalfPlane(poly, evalS, false), lift, col, e);
}

function emitConformingQuad(
  g: GeoBatch,
  hi: TileHeightInfo,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  lift: number,
  col: RGB,
  e = 0
): void {
  if (x1 - x0 <= 1e-6 || z1 - z0 <= 1e-6) return;
  if (hi.isFlat) {
    const y = hi.flatY + lift;
    g.quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], col, e);
    return;
  }
  emitConformingPoly(g, hi, [[x0, z0], [x0, z1], [x1, z1], [x1, z0]], lift, col, e);
}

function emitConformingDisc(
  g: GeoBatch,
  hi: TileHeightInfo,
  cx: number,
  cz: number,
  r: number,
  seg: number,
  lift: number,
  col: RGB,
  e = 0
): void {
  if (hi.isFlat) {
    emitDisc(g, cx, hi.flatY + lift, cz, r, seg, col, e);
    return;
  }
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const x0 = cx + Math.cos(a0) * r;
    const z0 = cz + Math.sin(a0) * r;
    const x1 = cx + Math.cos(a1) * r;
    const z1 = cz + Math.sin(a1) * r;
    emitConformingPoly(g, hi, [[cx, cz], [x1, z1], [x0, z0]], lift, col, e);
  }
}

/** Inserts an exact vertex where a 2D/3D polyline crosses a sloped tile's diagonal crease. */
function splitPolylineAtTileDiag(hi: TileHeightInfo, pts: ReadonlyArray<P2 | V3>): V3[] {
  if (pts.length === 0) return [];
  const getXZ = (p: P2 | V3): P2 => (p.length === 3 ? [p[0], p[2]] : [p[0], p[1]]);
  if (hi.isFlat) {
    return pts.map((p) => {
      const [x, z] = getXZ(p);
      return [x, hi.flatY, z];
    });
  }
  const { tx, ty, diag00_11 } = hi;
  const evalS = diag00_11
    ? (x: number, z: number): number => (x - tx) - (z - ty)
    : (x: number, z: number): number => (x - tx) + (z - ty) - 1;
  const out: V3[] = [];
  const [x0, z0] = getXZ(pts[0]);
  out.push([x0, hi.yAt(x0, z0), z0]);
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = getXZ(pts[i]);
    const [bx, bz] = getXZ(pts[i + 1]);
    const sa = evalS(ax, az);
    const sb = evalS(bx, bz);
    if ((sa > 1e-6 && sb < -1e-6) || (sa < -1e-6 && sb > 1e-6)) {
      const u = sa / (sa - sb);
      const mx = ax + (bx - ax) * u;
      const mz = az + (bz - az) * u;
      out.push([mx, hi.yAt(mx, mz), mz]);
    }
    out.push([bx, hi.yAt(bx, bz), bz]);
  }
  return out;
}

/**
 * Conforming ribbon: collapses colinear straight polylines to a single quad (2 tris on flat,
 * diagonal-split on slopes) while preserving multi-segment mitered curves on bends.
 */
function emitConformingRibbon(
  g: GeoBatch,
  hi: TileHeightInfo,
  pts: ReadonlyArray<V3>,
  width: number,
  col: RGB,
  lift = 0,
  offset = 0,
  e = 0,
  collapseColinear = true,
  startTan?: [number, number],
  endTan?: [number, number]
): void {
  if (pts.length < 2) return;
  const clean: P2[] = [[pts[0][0], pts[0][2]]];
  for (let i = 1; i < pts.length; i++) {
    const prev = clean[clean.length - 1];
    if (Math.hypot(pts[i][0] - prev[0], pts[i][2] - prev[1]) > 1e-6) {
      clean.push([pts[i][0], pts[i][2]]);
    }
  }
  if (clean.length < 2) return;

  // Collapse colinear interior samples so straight arms/stripes emit 1 quad instead of N-1 quads
  if (collapseColinear && clean.length > 2) {
    const x0 = clean[0][0], z0 = clean[0][1];
    const x1 = clean[clean.length - 1][0], z1 = clean[clean.length - 1][1];
    const ux = x1 - x0, uz = z1 - z0;
    const len = Math.hypot(ux, uz);
    let colinear = len > 1e-6;
    if (colinear) {
      for (let i = 1; i < clean.length - 1; i++) {
        const cross = Math.abs((clean[i][0] - x0) * uz - (clean[i][1] - z0) * ux) / len;
        if (cross > 1e-5) {
          colinear = false;
          break;
        }
      }
    }
    if (colinear) {
      clean.splice(1, clean.length - 2);
    }
  }

  const hw = width * 0.5;
  const left: P2[] = [];
  const right: P2[] = [];
  for (let i = 0; i < clean.length; i++) {
    const p = clean[i];
    const pPrev = clean[Math.max(0, i - 1)];
    const pNext = clean[Math.min(clean.length - 1, i + 1)];
    let dx = pNext[0] - pPrev[0];
    let dz = pNext[1] - pPrev[1];
    if (i === 0 && startTan) {
      dx = startTan[0];
      dz = startTan[1];
    } else if (i === clean.length - 1 && endTan) {
      dx = endTan[0];
      dz = endTan[1];
    }
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const nx = -dz;
    const nz = dx;
    left.push([p[0] + nx * (offset + hw), p[1] + nz * (offset + hw)]);
    right.push([p[0] + nx * (offset - hw), p[1] + nz * (offset - hw)]);
  }
  for (let i = 0; i < clean.length - 1; i++) {
    emitConformingPoly(g, hi, [right[i], left[i], left[i + 1], right[i + 1]], lift, col, e);
  }
}

/** Shared conforming track/bed ribbon helper for street tramways on sloped & diagonal-creased tiles. */
export function emitConformingTrackRibbon(
  g: GeoBatch,
  mesh: TerrainMeshCache,
  tiles: Tile[][],
  tx: number,
  ty: number,
  pts: ReadonlyArray<V3>,
  width: number,
  col: RGB,
  lift: number,
  offset = 0,
  startTan?: [number, number],
  endTan?: [number, number]
): void {
  const hi = makeTileHeightInfo(mesh, tiles, tx, ty);
  emitConformingRibbon(g, hi, pts, width, col, lift, offset, 0, false, startTan, endTan);
}

/**
 * Lane-marking dashes are 0.016-0.024 wide (~0.3 px at zoom 0.55) and 0.14 long on a 0.26 pitch (~3 px): sub-pixel
 * paint that flickers on a slow pan. With `wideCalm` they live in the ground's near-only LOD child (drawn above the
 * terrain LOD zoom, 0.75) and the far view is plain asphalt.
 */
function emitConformingDashedRibbon(
  g: GeoBatch,
  hi: TileHeightInfo,
  pts: ReadonlyArray<V3>,
  width: number,
  col: RGB,
  lift: number,
  offset = 0,
  dashLen = 0.14,
  gapLen = 0.12,
  initialPhase = 0
): void {
  if (perfOn('wideCalm')) nearOnly(g, () => emitDashedRibbonInto(g, hi, pts, width, col, lift, offset, dashLen, gapLen, initialPhase));
  else emitDashedRibbonInto(g, hi, pts, width, col, lift, offset, dashLen, gapLen, initialPhase);
}

function emitDashedRibbonInto(
  g: GeoBatch,
  hi: TileHeightInfo,
  pts: ReadonlyArray<V3>,
  width: number,
  col: RGB,
  lift: number,
  offset = 0,
  dashLen = 0.14,
  gapLen = 0.12,
  initialPhase = 0
): void {
  if (pts.length < 2) return;
  const cycle = dashLen + gapLen;
  let distAcc = initialPhase >= 0 ? initialPhase % cycle : 0;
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
        if (take > 1e-4) {
          const u0 = d / segLen;
          const u1 = (d + take) / segLen;
          const p0: V3 = [a[0] + (b[0] - a[0]) * u0, a[1], a[2] + (b[2] - a[2]) * u0];
          const p1: V3 = [a[0] + (b[0] - a[0]) * u1, b[1], a[2] + (b[2] - a[2]) * u1];
          emitConformingRibbon(g, hi, [p0, p1], width, col, lift, offset);
        }
        d += Math.max(take, 1e-5);
      } else {
        d += Math.max(Math.min(segLen - d, cycle - mod), 1e-5);
      }
    }
    distAcc += segLen;
  }
}

/** Emits an outward-facing vertical curb riser along (x0,z0)->(x1,z1), hinged at any tile diagonal crease. */
function emitCurbRiserSeg(
  gSolid: GeoBatch,
  hi: TileHeightInfo,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  outNx: number,
  outNz: number,
  h: number,
  bot: number,
  curbC: RGB
): void {
  const dh = h - bot;
  if (dh <= 1e-5) return;
  const pts = splitPolylineAtTileDiag(hi, [[x0, z0], [x1, z1]]);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b[0] - a[0];
    const dz = b[2] - a[2];
    if (Math.hypot(dx, dz) * dh <= 1e-6) continue;
    const aLo: V3 = [a[0], a[1] + bot, a[2]];
    const bLo: V3 = [b[0], b[1] + bot, b[2]];
    const bHi: V3 = [b[0], b[1] + h, b[2]];
    const aHi: V3 = [a[0], a[1] + h, a[2]];
    if (-dz * outNx + dx * outNz >= 0) {
      gSolid.quad(aLo, bLo, bHi, aHi, curbC);
    } else {
      gSolid.quad(bLo, aLo, aHi, bHi, curbC);
    }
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
  poleCol?: RGB,
  powered = true
): void {
  const solid = ctx.batches.solid;
  const metal = ctx.batches.metal;
  const emis = ctx.batches.emissive;

  if (style === 'vintage') {
    // Cast-iron lantern: plinth, slim shaft, glowing lantern body under a small pointed cap and finial.
    // Powered tiles burn bright gas/electric; unpowered historic streets glow softly as dim oil lanterns.
    solid.cylinder(x, y, z, 0.018, 0.035, C.lampPole, 6);
    metal.cylinder(x, y + 0.035, z, 0.009, height - 0.06, C.lampPole, 6);
    if (powered) {
      emis.box(x, y + height - 0.045, z, 0.016, 0.024, 0.016, C.warmLamp, { e: 2.75 });
    } else {
      emis.box(x, y + height - 0.045, z, 0.016, 0.024, 0.016, C.oilLamp, { e: 2.48 });
    }
    solid.cylinder(x, y + height - 0.021, z, 0.014, 0.016, C.lampHead, 4, 0);
    solid.box(x, y + height - 0.049, z, 0.019, 0.004, 0.019, C.lampHead);
    if (powered && poolY !== undefined) {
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
      // Electric lens body: lit when powered, dark unlit glass during a blackout
      if (powered) {
        emis.box(hx, y + height - 0.03, hz, 0.012, 0.009, 0.012, C.warmLamp, { e: 2.75 });
      } else {
        solid.box(hx, y + height - 0.03, hz, 0.012, 0.009, 0.012, C.unlitBulb);
      }
      solid.box(hx, y + height - 0.021, hz, 0.016, 0.004, 0.016, C.lampHead);
    }
    if (powered && poolY !== undefined) {
      emitLampPool(emis, x, poolY, z, 0.20);
    }
    return;
  }

  // modern / highway single arm: slim cobra head, about 0.6x the old glowing slab (electric: off when unpowered)
  const col = poleCol ?? (style === 'highway' ? C.catenaryMetal : C.lampPole);
  const bulbCol = style === 'highway' ? C.coolLamp : C.warmLamp;
  if (!skipPole) metal.cylinder(x, y, z, 0.012, height, col, 6);
  const ax = x + armDirX * 0.07;
  const az = z + armDirZ * 0.07;
  metal.box((x + ax) * 0.5, y + height - 0.012, (z + az) * 0.5, Math.abs(armDirX) * 0.14 + 0.012, 0.007, Math.abs(armDirZ) * 0.14 + 0.012, col);
  const hl = 0.022, hw = 0.013;
  const hsx = Math.abs(armDirX) > 0 ? hl : hw, hsz = Math.abs(armDirX) > 0 ? hw : hl;
  if (powered) {
    emis.box(ax, y + height - 0.021, az, hsx * 0.8, 0.007, hsz * 0.8, bulbCol, { e: 2.75 });
  } else {
    solid.box(ax, y + height - 0.021, az, hsx * 0.8, 0.007, hsz * 0.8, C.unlitBulb);
  }
  solid.box(ax, y + height - 0.014, az, hsx, 0.005, hsz, C.lampHead);
  if (powered && poolY !== undefined) {
    emitLampPool(emis, ax, poolY, az, 0.18, style === 'highway' ? C.asphaltHwy : C.lampPool);
  }
}

const FESTIVE_BULBS: readonly RGB[] = [rgb('#ffd866'), rgb('#ff5964'), rgb('#4be08a'), rgb('#69d2ff')];

/** Winter festive street lights: garland cord + colorful bulbs strung across straight paved streets (near-only). */
function emitWinterFestiveLights(
  ctx: ChunkBuildContext,
  tx: number,
  ty: number,
  axis: 'NS' | 'EW',
  kRoad: number,
  sidewalkH: number,
  yAt: (x: number, z: number) => number,
  powered: boolean
): void {
  const gMetal = ctx.batches.metal;
  const gEmis = ctx.batches.emissive;
  const gSolid = ctx.batches.solid;
  const cx = tx + 0.5;
  const cz = ty + 0.5;
  const off = kRoad + 0.04;
  const base = yAt(cx, cz) + sidewalkH;
  const h = 0.24;
  const acrossX = axis === 'NS';
  const span = off * 2;
  nearOnly(gMetal, () => {
    for (const s of [-1, 1]) {
      const px = acrossX ? cx + s * off : cx;
      const pz = acrossX ? cz : cz + s * off;
      gMetal.box(px, base, pz, 0.014, h, 0.014, C.lampPole, { noBottom: true });
    }
    gMetal.box(cx, base + h - 0.012, cz, acrossX ? span : 0.008, 0.008, acrossX ? 0.008 : span, C.lampPole);
  });
  const bulbs = 5;
  for (let i = 0; i < bulbs; i++) {
    const f = (i + 0.5) / bulbs - 0.5;
    const dip = (0.25 - f * f) * 0.14;
    const bx = acrossX ? cx + f * span : cx;
    const bz = acrossX ? cz : cz + f * span;
    const by = base + h - 0.02 - dip;
    const col = FESTIVE_BULBS[(tx + ty + i) % FESTIVE_BULBS.length];
    if (powered) {
      nearOnly(gEmis, () => gEmis.box(bx, by, bz, 0.018, 0.018, 0.018, col, { e: 2.3 }));
    } else {
      nearOnly(gSolid, () => gSolid.box(bx, by, bz, 0.018, 0.018, 0.018, C.unlitBulb));
    }
  }
}

/**
 * Congestion Pricing: a toll gantry over a straight street where it crosses the cordon ring (sim/ordinanceLooks.ts).
 * Two posts on the sidewalks, a beam across the carriageway and a lit "TOLL" panel (dark when the tile has no power).
 * Near-only geometry: a handful of boxes per crossing, nothing when zoomed out.
 */
function emitTollGantry(
  ctx: ChunkBuildContext,
  tx: number,
  ty: number,
  axis: 'NS' | 'EW',
  kRoad: number,
  sidewalkH: number,
  yAt: (x: number, z: number) => number,
  powered: boolean,
  medianHalfW = 0
): void {
  const gMetal = ctx.batches.metal;
  const gSolid = ctx.batches.solid;
  const gEmis = ctx.batches.emissive;
  const gGround = ctx.batches.ground;
  const cx = tx + 0.5;
  const cz = ty + 0.5;
  const off = kRoad + 0.045;
  const H = 0.36;
  const across = axis === 'NS' ? 'x' : 'z';
  const px = (s: number): number => (across === 'x' ? cx + s * off : cx);
  const pz = (s: number): number => (across === 'x' ? cz : cz + s * off);
  const yL = yAt(px(-1), pz(-1)) + sidewalkH;
  const yR = yAt(px(1), pz(1)) + sidewalkH;
  const beamY = Math.max(yL, yR) + H;
  const span = off * 2 + 0.04;
  const POST = 0.032;
  const BEAM = 0.034;
  // Grounded posts sampled individually on slopes + overhead truss beam
  gMetal.box(px(-1), yL, pz(-1), POST, beamY - yL, POST, C.signalPole, { noBottom: true });
  gMetal.box(px(1), yR, pz(1), POST, beamY - yR, POST, C.signalPole, { noBottom: true });
  gMetal.box(cx, beamY - BEAM, cz, across === 'x' ? span : BEAM, BEAM, across === 'x' ? BEAM : span, C.signalPole);
  gSolid.box(cx, beamY - BEAM - 0.1, cz, across === 'x' ? 0.3 : 0.026, 0.09, across === 'x' ? 0.026 : 0.3, rgb('#1f2a33'));
  // Slope-conforming white toll-line threshold across each carriageway half (splits cleanly around raised medians)
  const emitStrip = (a0: number, a1: number): void => {
    const hw = 0.027;
    const p0: [number, number] = across === 'x' ? [cx + a0, cz - hw] : [cx - hw, cz + a0];
    const p1: [number, number] = across === 'x' ? [cx + a1, cz - hw] : [cx - hw, cz + a1];
    const p2: [number, number] = across === 'x' ? [cx + a1, cz + hw] : [cx + hw, cz + a1];
    const p3: [number, number] = across === 'x' ? [cx + a0, cz + hw] : [cx + hw, cz + a0];
    const lift = 0.0054;
    gGround.quad(
      [p0[0], yAt(p0[0], p0[1]) + lift, p0[1]],
      [p3[0], yAt(p3[0], p3[1]) + lift, p3[1]],
      [p2[0], yAt(p2[0], p2[1]) + lift, p2[1]],
      [p1[0], yAt(p1[0], p1[1]) + lift, p1[1]],
      C.white
    );
  };
  const edge = kRoad * 0.92;
  if (medianHalfW > 0.01 && edge > medianHalfW + 0.04) {
    emitStrip(-edge, -(medianHalfW + 0.015));
    emitStrip(medianHalfW + 0.015, edge);
  } else {
    emitStrip(-edge, edge);
  }
  if (powered) {
    // e = 3.70 uses materials3d.ts true-hue steady wash (no orange blend or neon flicker)
    gEmis.box(cx, beamY - BEAM - 0.093, cz, across === 'x' ? 0.27 : 0.031, 0.064, across === 'x' ? 0.031 : 0.27, rgb('#4de0c8'), { e: 3.7 });
    // Crisp amber top accent bar for daylight & night legibility
    gEmis.box(cx, beamY - BEAM - 0.028, cz, across === 'x' ? 0.27 : 0.031, 0.012, across === 'x' ? 0.031 : 0.27, rgb('#f5c542'), { e: 3.7 });
    nearOnly(gEmis, () => {
      // Camera heads clearly outboard of the sign backing (±0.21 vs ±0.15)
      for (const s of [-0.21, 0.21]) {
        gEmis.box(across === 'x' ? cx + s : cx, beamY - BEAM - 0.022, across === 'x' ? cz : cz + s, 0.024, 0.018, 0.024, rgb('#ff5a4f'), { e: 3.65 });
      }
    });
  } else {
    gSolid.box(cx, beamY - BEAM - 0.093, cz, across === 'x' ? 0.27 : 0.031, 0.076, across === 'x' ? 0.031 : 0.27, rgb('#2a3a3f'));
    nearOnly(gSolid, () => {
      for (const s of [-0.21, 0.21]) {
        gSolid.box(across === 'x' ? cx + s : cx, beamY - BEAM - 0.022, across === 'x' ? cz : cz + s, 0.024, 0.018, 0.024, C.unlitBulb);
      }
    });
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

function emitZebraCrosswalk(
  g: GeoBatch,
  hi: TileHeightInfo,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
  halfWidth: number,
  lift = 0.0060,
  medianGap = 0
): void {
  const rx = -dz;
  const rz = dx;
  const stripes = 5;
  const span = halfWidth * 1.65;
  const step = span / stripes;
  const halfLen = 0.055;
  const halfStripeW = step * 0.26;
  for (let i = 0; i < stripes; i++) {
    const off = -span * 0.5 + (i + 0.5) * step;
    if (medianGap > 0 && Math.abs(off) < medianGap) continue;
    const scx = cx + rx * off;
    const scz = cz + rz * off;
    const poly: P2[] = [
      [scx - dx * halfLen - rx * halfStripeW, scz - dz * halfLen - rz * halfStripeW],
      [scx - dx * halfLen + rx * halfStripeW, scz - dz * halfLen + rz * halfStripeW],
      [scx + dx * halfLen + rx * halfStripeW, scz + dz * halfLen + rz * halfStripeW],
      [scx + dx * halfLen - rx * halfStripeW, scz + dz * halfLen - rz * halfStripeW],
    ];
    emitConformingPoly(g, hi, poly, lift, C.white);
  }
}

function emitOneWayArrow(
  g: GeoBatch,
  hi: TileHeightInfo,
  cx: number,
  cz: number,
  dir: CardinalDir8,
  lift = 0.0038,
  scale = 1
): void {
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

  emitConformingPoly(
    g,
    hi,
    [
      [cx + dx * shaftBack + rx * hw, cz + dz * shaftBack + rz * hw],
      [cx + dx * shaftFront + rx * hw, cz + dz * shaftFront + rz * hw],
      [cx + dx * shaftFront - rx * hw, cz + dz * shaftFront - rz * hw],
      [cx + dx * shaftBack - rx * hw, cz + dz * shaftBack - rz * hw],
    ],
    lift,
    C.white
  );

  emitConformingPoly(
    g,
    hi,
    [
      [cx + dx * shaftFront + rx * headW, cz + dz * shaftFront + rz * headW],
      [cx + dx * tip, cz + dz * tip],
      [cx + dx * shaftFront - rx * headW, cz + dz * shaftFront - rz * headW],
    ],
    lift,
    C.white
  );
}

function emitBikeDiamond(
  g: GeoBatch,
  hi: TileHeightInfo,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
  lift = 0.0038
): void {
  const rx = -dz;
  const rz = dx;
  emitConformingPoly(
    g,
    hi,
    [
      [cx + dx * 0.08, cz + dz * 0.08],
      [cx - rx * 0.055, cz - rz * 0.055],
      [cx - dx * 0.08, cz - dz * 0.08],
      [cx + rx * 0.055, cz + rz * 0.055],
    ],
    lift,
    C.white
  );
  // Inner red cutout look via tiny dark inner diamond (>= 1.2mm above outer white diamond for COPLANAR_STRICT)
  const s = 0.55;
  emitConformingPoly(
    g,
    hi,
    [
      [cx + dx * 0.08 * s, cz + dz * 0.08 * s],
      [cx - rx * 0.055 * s, cz - rz * 0.055 * s],
      [cx - dx * 0.08 * s, cz - dz * 0.08 * s],
      [cx + rx * 0.055 * s, cz + rz * 0.055 * s],
    ],
    lift + 0.0012,
    C.bikeTrack
  );
}

interface BendCurves {
  innerCorner: P2;
  outerCorner: P2;
  outerU1V0: P2;
  outerU0V1: P2;
  sx: number;
  sz: number;
  innerArc: P2[];
  outerArc: P2[];
}

function computeBendCurves(tx: number, ty: number, orthoMask: number, kRoad: number, segs = 6): BendCurves {
  const pivotEast = (orthoMask & 2) !== 0;
  const pivotSouth = (orthoMask & 4) !== 0;
  const sx = pivotEast ? -1 : 1;
  const sz = pivotSouth ? -1 : 1;
  const ox = pivotEast ? tx + 1 : tx;
  const oz = pivotSouth ? ty + 1 : ty;
  const toW = (u: number, v: number): P2 => [ox + sx * u, oz + sz * v];
  const rIn = Math.max(0.06, 0.5 - kRoad);
  const rOut = Math.min(0.94, 0.5 + kRoad);
  const innerArc: P2[] = [];
  const outerArc: P2[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const cu = 1 - t * t;
    const cv = t * (2 - t);
    innerArc.push(toW(rIn * cu, rIn * cv));
    outerArc.push(toW(rOut * cu, rOut * cv));
  }
  return {
    innerCorner: toW(0, 0),
    outerCorner: toW(1, 1),
    outerU1V0: toW(1, 0),
    outerU0V1: toW(0, 1),
    sx,
    sz,
    innerArc,
    outerArc,
  };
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

/** Light kerbstone strip laid on the sidewalk along one road edge a-b, `dist` tiles deep toward the sidewalk side `inward`. */
function emitKerbLip(gGround: GeoBatch, hi: TileHeightInfo, a: P2, b: P2, inward: P2, h: number, dist = KERB_LIP_W): void {
  if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-4) return;
  const a2: P2 = [a[0] + inward[0] * dist, a[1] + inward[1] * dist];
  const b2: P2 = [b[0] + inward[0] * dist, b[1] + inward[1] * dist];
  emitConformingPoly(gGround, hi, [a, b, b2, a2], h + KERB_LIP_LIFT, C.curbStone);
}

function emitCurvedSidewalkAndCurbs(
  ctx: ChunkBuildContext,
  hi: TileHeightInfo,
  pts: ReadonlyArray<V3>,
  kRoad: number,
  kCurb: number,
  h: number,
  col: RGB,
  paved: boolean,
  startTan?: [number, number],
  endTan?: [number, number]
): void {
  if (pts.length < 2) return;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const curbC = paved ? C.curbFace : shade(col, 0.84);
  const bot = -0.02;
  const n = pts.length;
  const tangents: P2[] = new Array(n);
  const normals: P2[] = new Array(n);
  const kappas: number[] = new Array(n).fill(0);

  for (let i = 0; i < n; i++) {
    const pPrev = pts[Math.max(0, i - 1)];
    const pNext = pts[Math.min(n - 1, i + 1)];
    let dx = pNext[0] - pPrev[0];
    let dz = pNext[2] - pPrev[2];
    if (i === 0 && startTan) {
      dx = startTan[0];
      dz = startTan[1];
    } else if (i === n - 1 && endTan) {
      dx = endTan[0];
      dz = endTan[1];
    }
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    tangents[i] = [dx, dz];
    normals[i] = [-dz, dx];
  }
  for (let i = 1; i < n - 1; i++) {
    const ds =
      Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]) +
      Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][2] - pts[i][2]);
    if (ds > 1e-4) {
      const t0 = tangents[i - 1];
      const t1 = tangents[i + 1];
      const cross = t0[0] * t1[1] - t0[1] * t1[0];
      kappas[i] = cross / ds;
    }
  }

  for (const s of [-1, 1] as const) {
    const innerPts: P2[] = [];
    const outerPts: P2[] = [];
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const [nx, nz] = normals[i];
      // Guard against tight U-turn self-intersection: 1 - d * kappa >= 0.14
      const sk = s * kappas[i];
      const maxD = sk > 0.2 ? 0.86 / sk : 10;
      const dIn = Math.min(kRoad, maxD);
      const dOut = Math.max(dIn, Math.min(kCurb, maxD));
      innerPts.push([p[0] + nx * s * dIn, p[2] + nz * s * dIn]);
      outerPts.push([p[0] + nx * s * dOut, p[2] + nz * s * dOut]);
    }
    for (let i = 0; i < n - 1; i++) {
      const i0 = innerPts[i];
      const i1 = innerPts[i + 1];
      const o0 = outerPts[i];
      const o1 = outerPts[i + 1];
      const w0 = Math.hypot(o0[0] - i0[0], o0[1] - i0[1]);
      const w1 = Math.hypot(o1[0] - i1[0], o1[1] - i1[1]);
      if (w0 > 0.005 || w1 > 0.005) {
        emitConformingPoly(gGround, hi, [i0, o0, o1, i1], h, col);
        if (paved && h > 0.002 && w0 > KERB_LIP_W * 2 && w1 > KERB_LIP_W * 2) {
          // kerbstone along the road edge: from the inner point toward the outer one
          const k0 = KERB_LIP_W / w0;
          const k1 = KERB_LIP_W / w1;
          emitConformingPoly(
            gGround,
            hi,
            [i0, i1, [i1[0] + (o1[0] - i1[0]) * k1, i1[1] + (o1[1] - i1[1]) * k1], [i0[0] + (o0[0] - i0[0]) * k0, i0[1] + (o0[1] - i0[1]) * k0]],
            h + KERB_LIP_LIFT,
            C.curbStone
          );
        }
      }
      if (h > 0.002) {
        const [nx, nz] = normals[i];
        emitCurbRiserSeg(gSolid, hi, i0[0], i0[1], i1[0], i1[1], -s * nx, -s * nz, h, bot, curbC);
        emitCurbRiserSeg(gSolid, hi, o0[0], o0[1], o1[0], o1[1], s * nx, s * nz, h, bot, curbC);
      }
    }
  }
}

/**
 * Emits terrain-conforming sidewalk/verge aprons:
 *  - 90° orthogonal bends: homothetic curved inner & outer corner aprons flush with the curved road
 *  - Pure diagonals: triangular corner pads flush with ±kRoad
 *  - Ortho / intersection / straight: greedily merged 3×3 slabs with interior-and-perimeter-only curb risers
 */
function emitSidewalkApron(
  ctx: ChunkBuildContext,
  tx: number,
  ty: number,
  hi: TileHeightInfo,
  orthoMask: number,
  diagMask: number,
  kRoad: number,
  kCurb: number,
  sidewalkH: number,
  col: RGB,
  isGrassVerge = false,
  curveCenterline?: V3[],
  startTan?: [number, number],
  endTan?: [number, number],
  armCount = 2
): void {
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const hasN = (orthoMask & 1) !== 0;
  const hasE = (orthoMask & 2) !== 0;
  const hasS = (orthoMask & 4) !== 0;
  const hasW = (orthoMask & 8) !== 0;
  const h = isGrassVerge ? 0.002 : sidewalkH;
  // Pavement gets the kerbstone lip and a dark riser; grass verges and the highway's concrete shoulder keep the plain edge.
  const paved = !isGrassVerge && col !== C.jerseyBase && h > 0.002;
  const curbC = paved ? C.curbFace : shade(col, 0.84);
  const bot = -0.02;

  if (curveCenterline && curveCenterline.length >= 2) {
    void armCount;
    emitCurvedSidewalkAndCurbs(ctx, hi, curveCenterline, kRoad, kCurb, h, col, paved, startTan, endTan);
    return;
  }

  // Case 1: 90° orthogonal bend — curved inner + outer sidewalk aprons with zero bare corner wedges
  const isOrthoBend =
    diagMask === 0 && (orthoMask === 3 || orthoMask === 6 || orthoMask === 12 || orthoMask === 9);
  if (isOrthoBend) {
    const bc = computeBendCurves(tx, ty, orthoMask, kRoad, 6);
    const segs = bc.innerArc.length - 1;
    // Inner corner fan
    for (let i = 0; i < segs; i++) {
      emitConformingPoly(gGround, hi, [bc.innerCorner, bc.innerArc[i], bc.innerArc[i + 1]], h, col);
    }
    // Outer corner fan (convex triangles from outerCorner across outerU1V0 -> outerArc[0..segs] -> outerU0V1)
    const outerChain: P2[] = [bc.outerU1V0, ...bc.outerArc, bc.outerU0V1];
    for (let i = 0; i < outerChain.length - 1; i++) {
      emitConformingPoly(gGround, hi, [bc.outerCorner, outerChain[i], outerChain[i + 1]], h, col);
    }
    if (h > 0.002) {
      for (let i = 0; i < segs; i++) {
        const i0 = bc.innerArc[i], i1 = bc.innerArc[i + 1];
        const o0 = bc.outerArc[i], o1 = bc.outerArc[i + 1];
        const imx = (i0[0] + i1[0]) * 0.5, imz = (i0[1] + i1[1]) * 0.5;
        const omx = (o0[0] + o1[0]) * 0.5, omz = (o0[1] + o1[1]) * 0.5;
        emitCurbRiserSeg(gSolid, hi, i0[0], i0[1], i1[0], i1[1], omx - imx, omz - imz, h, bot, curbC);
        emitCurbRiserSeg(gSolid, hi, o0[0], o0[1], o1[0], o1[1], imx - omx, imz - omz, h, bot, curbC);
      }
      // Outer tile border skirts + connected-edge end caps
      emitCurbRiserSeg(gSolid, hi, bc.outerU1V0[0], bc.outerU1V0[1], bc.outerCorner[0], bc.outerCorner[1], bc.sx, 0, h, bot, curbC);
      emitCurbRiserSeg(gSolid, hi, bc.outerU0V1[0], bc.outerU0V1[1], bc.outerCorner[0], bc.outerCorner[1], 0, bc.sz, h, bot, curbC);
      emitCurbRiserSeg(gSolid, hi, bc.innerCorner[0], bc.innerCorner[1], bc.innerArc[0][0], bc.innerArc[0][1], 0, -bc.sz, h, bot, curbC);
      emitCurbRiserSeg(gSolid, hi, bc.outerArc[0][0], bc.outerArc[0][1], bc.outerU1V0[0], bc.outerU1V0[1], 0, -bc.sz, h, bot, curbC);
      emitCurbRiserSeg(gSolid, hi, bc.innerCorner[0], bc.innerCorner[1], bc.innerArc[segs][0], bc.innerArc[segs][1], -bc.sx, 0, h, bot, curbC);
      emitCurbRiserSeg(gSolid, hi, bc.outerArc[segs][0], bc.outerArc[segs][1], bc.outerU0V1[0], bc.outerU0V1[1], -bc.sx, 0, h, bot, curbC);
    }
    if (paved) {
      // kerbstone along both arcs: the arcs share the pivot (inner corner), so the lip is the arc scaled toward / away from it
      const [pvx, pvz] = bc.innerCorner;
      const rIn = Math.hypot(bc.innerArc[0][0] - pvx, bc.innerArc[0][1] - pvz);
      const rOut = Math.hypot(bc.outerArc[0][0] - pvx, bc.outerArc[0][1] - pvz);
      const kIn = rIn > KERB_LIP_W * 2.5 ? (rIn - KERB_LIP_W) / rIn : 0;
      const kOut = (rOut + KERB_LIP_W) / rOut;
      const scaled = (p: P2, k: number): P2 => [pvx + (p[0] - pvx) * k, pvz + (p[1] - pvz) * k];
      for (let i = 0; i < segs; i++) {
        if (kIn > 0) {
          const a = bc.innerArc[i], b = bc.innerArc[i + 1];
          emitConformingPoly(gGround, hi, [a, b, scaled(b, kIn), scaled(a, kIn)], h + KERB_LIP_LIFT, C.curbStone);
        }
        const c = bc.outerArc[i], d = bc.outerArc[i + 1];
        emitConformingPoly(gGround, hi, [c, d, scaled(d, kOut), scaled(c, kOut)], h + KERB_LIP_LIFT, C.curbStone);
      }
    }
    if (!isGrassVerge && h > 0.002) {
      const midO = bc.outerArc[Math.floor(segs / 2)];
      const jx0 = midO[0] + (bc.outerCorner[0] - midO[0]) * 0.08;
      const jz0 = midO[1] + (bc.outerCorner[1] - midO[1]) * 0.08;
      const jx1 = midO[0] + (bc.outerCorner[0] - midO[0]) * 0.92;
      const jz1 = midO[1] + (bc.outerCorner[1] - midO[1]) * 0.92;
      emitConformingRibbon(gGround, hi, [[jx0, 0, jz0], [jx1, 0, jz1]], 0.012, C.sidewalkJoint, h + 0.0015);
    }
    void kCurb;
    return;
  }

  // Case 2: Pure diagonal street (NE-SW = 5 or NW-SE = 10) — triangular corner pads outside ±kRoad
  if (orthoMask === 0 && (diagMask === 5 || diagMask === 10)) {
    const d = Math.min(0.92, Math.SQRT2 * kRoad);
    const tris: Array<[P2, P2, P2]> =
      diagMask === 5
        ? [
            [[tx, ty], [tx + 1 - d, ty], [tx, ty + 1 - d]],
            [[tx + 1, ty + 1], [tx + d, ty + 1], [tx + 1, ty + d]],
          ]
        : [
            [[tx + 1, ty], [tx + 1, ty + 1 - d], [tx + d, ty]],
            [[tx, ty + 1], [tx, ty + d], [tx + 1 - d, ty + 1]],
          ];
    for (const [cPt, aPt, bPt] of tris) {
      emitConformingPoly(gGround, hi, [cPt, aPt, bPt], h, col);
      if (h > 0.002) {
        const mx = (aPt[0] + bPt[0]) * 0.5;
        const mz = (aPt[1] + bPt[1]) * 0.5;
        emitCurbRiserSeg(gSolid, hi, aPt[0], aPt[1], bPt[0], bPt[1], tx + 0.5 - mx, ty + 0.5 - mz, h, bot, curbC);
        emitCurbRiserSeg(gSolid, hi, cPt[0], cPt[1], aPt[0], aPt[1], cPt[0] - (tx + 0.5), cPt[1] - (ty + 0.5), h, bot, curbC);
        emitCurbRiserSeg(gSolid, hi, cPt[0], cPt[1], bPt[0], bPt[1], cPt[0] - (tx + 0.5), cPt[1] - (ty + 0.5), h, bot, curbC);
        if (paved) {
          // kerbstone along the road edge a-b: the edge scaled toward the corner c, so it stays inside the pad
          const dEdge = Math.abs((bPt[0] - aPt[0]) * (cPt[1] - aPt[1]) - (bPt[1] - aPt[1]) * (cPt[0] - aPt[0])) / (Math.hypot(bPt[0] - aPt[0], bPt[1] - aPt[1]) || 1);
          if (dEdge > KERB_LIP_W * 2.5) {
            const k = 1 - KERB_LIP_W / dEdge;
            const a2: P2 = [cPt[0] + (aPt[0] - cPt[0]) * k, cPt[1] + (aPt[1] - cPt[1]) * k];
            const b2: P2 = [cPt[0] + (bPt[0] - cPt[0]) * k, cPt[1] + (bPt[1] - cPt[1]) * k];
            emitConformingPoly(gGround, hi, [aPt, bPt, b2, a2], h + KERB_LIP_LIFT, C.curbStone);
          }
        }
      }
    }
    void kCurb;
    return;
  }

  // Case 3: Ortho / intersection / straight / cul-de-sac 3×3 grid with greedy rectangle merging
  // A lone tile with no street arm (a stub, just placed) keeps the plain edge: no kerbstone ring around it.
  const lipOn = paved && orthoMask !== 0;
  const cm = Math.max(0.06, 0.5 - kRoad);
  const xGrid = [tx, tx + cm, tx + 1 - cm, tx + 1];
  const zGrid = [ty, ty + cm, ty + 1 - cm, ty + 1];
  const active: boolean[][] = [
    [(diagMask & 8) === 0, !hasN && (diagMask & (8 | 1)) === 0, (diagMask & 1) === 0],
    [!hasW && (diagMask & (4 | 8)) === 0, false, !hasE && (diagMask & (1 | 2)) === 0],
    [(diagMask & 4) === 0, !hasS && (diagMask & (2 | 4)) === 0, (diagMask & 2) === 0],
  ];
  const used: boolean[][] = [
    [false, false, false],
    [false, false, false],
    [false, false, false],
  ];

  for (let rz = 0; rz < 3; rz++) {
    for (let rx = 0; rx < 3; rx++) {
      if (!active[rz][rx] || used[rz][rx]) continue;
      let rxEnd = rx + 1;
      while (rxEnd < 3 && active[rz][rxEnd] && !used[rz][rxEnd]) rxEnd++;
      let rzEnd = rz + 1;
      while (rzEnd < 3) {
        let rowOk = true;
        for (let kx = rx; kx < rxEnd; kx++) {
          if (!active[rzEnd][kx] || used[rzEnd][kx]) {
            rowOk = false;
            break;
          }
        }
        if (!rowOk) break;
        rzEnd++;
      }
      for (let kz = rz; kz < rzEnd; kz++) {
        for (let kx = rx; kx < rxEnd; kx++) used[kz][kx] = true;
      }
      emitConformingQuad(gGround, hi, xGrid[rx], zGrid[rz], xGrid[rxEnd], zGrid[rzEnd], h, col);
    }
  }

  if (h > 0.002) {
    // Horizontal curb risers (interior road edges + outer N/S perimeter skirts, zero internal cell-to-cell walls)
    for (let rz = 0; rz <= 3; rz++) {
      let rx = 0;
      while (rx < 3) {
        let dirZ = 0;
        if (rz === 0) dirZ = active[0][rx] ? -1 : 0;
        else if (rz === 3) dirZ = active[2][rx] ? 1 : 0;
        else if (active[rz - 1][rx] !== active[rz][rx]) dirZ = active[rz - 1][rx] ? 1 : -1;
        if (dirZ === 0) {
          rx++;
          continue;
        }
        let rxEnd = rx + 1;
        while (rxEnd < 3) {
          let nextDirZ = 0;
          if (rz === 0) nextDirZ = active[0][rxEnd] ? -1 : 0;
          else if (rz === 3) nextDirZ = active[2][rxEnd] ? 1 : 0;
          else if (active[rz - 1][rxEnd] !== active[rz][rxEnd]) nextDirZ = active[rz - 1][rxEnd] ? 1 : -1;
          if (nextDirZ !== dirZ) break;
          rxEnd++;
        }
        emitCurbRiserSeg(gSolid, hi, xGrid[rx], zGrid[rz], xGrid[rxEnd], zGrid[rz], 0, dirZ, h, bot, curbC);
        // rows 1 and 2 are the road edges; rows 0 and 3 are the tile border
        if (lipOn && rz > 0 && rz < 3) emitKerbLip(gGround, hi, [xGrid[rx], zGrid[rz]], [xGrid[rxEnd], zGrid[rz]], [0, -dirZ], h);
        rx = rxEnd;
      }
    }
    // Vertical curb risers (interior road edges + outer W/E perimeter skirts, zero internal cell-to-cell walls)
    for (let rx = 0; rx <= 3; rx++) {
      let rz = 0;
      while (rz < 3) {
        let dirX = 0;
        if (rx === 0) dirX = active[rz][0] ? -1 : 0;
        else if (rx === 3) dirX = active[rz][2] ? 1 : 0;
        else if (active[rz][rx - 1] !== active[rz][rx]) dirX = active[rz][rx - 1] ? 1 : -1;
        if (dirX === 0) {
          rz++;
          continue;
        }
        let rzEnd = rz + 1;
        while (rzEnd < 3) {
          let nextDirX = 0;
          if (rx === 0) nextDirX = active[rzEnd][0] ? -1 : 0;
          else if (rx === 3) nextDirX = active[rzEnd][2] ? 1 : 0;
          else if (active[rzEnd][rx - 1] !== active[rzEnd][rx]) nextDirX = active[rzEnd][rx - 1] ? 1 : -1;
          if (nextDirX !== dirX) break;
          rzEnd++;
        }
        emitCurbRiserSeg(gSolid, hi, xGrid[rx], zGrid[rz], xGrid[rx], zGrid[rzEnd], dirX, 0, h, bot, curbC);
        if (lipOn && rx > 0 && rx < 3) emitKerbLip(gGround, hi, [xGrid[rx], zGrid[rz]], [xGrid[rx], zGrid[rzEnd]], [-dirX, 0], h);
        rz = rzEnd;
      }
    }
  }

  // Paving joint lines on concrete/limestone sidewalks (2-tri conforming quads instead of 10-tri boxes)
  if (!isGrassVerge && h > 0.002) {
    const jLift = h + 0.0015;
    const jHalf = 0.006;
    const pad = cm * 0.05;
    // the joint stops short of the kerbstone lip, so the two never share a plane
    const lipGap = lipOn ? KERB_LIP_W + 0.002 : pad;
    if (!hasN && active[0][1]) {
      emitConformingQuad(gGround, hi, tx + 0.5 - jHalf, ty + pad, tx + 0.5 + jHalf, ty + cm - lipGap, jLift, C.sidewalkJoint);
    }
    if (!hasS && active[2][1]) {
      emitConformingQuad(gGround, hi, tx + 0.5 - jHalf, ty + 1 - cm + lipGap, tx + 0.5 + jHalf, ty + 1 - pad, jLift, C.sidewalkJoint);
    }
    if (!hasW && active[1][0]) {
      emitConformingQuad(gGround, hi, tx + pad, ty + 0.5 - jHalf, tx + cm - lipGap, ty + 0.5 + jHalf, jLift, C.sidewalkJoint);
    }
    if (!hasE && active[1][2]) {
      emitConformingQuad(gGround, hi, tx + 1 - cm + lipGap, ty + 0.5 - jHalf, tx + 1 - pad, ty + 0.5 + jHalf, jLift, C.sidewalkJoint);
    }
  }
  void kCurb;
}

function emitWoodenFenceSegment(g: GeoBatch, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, col: RGB = C.woodFence): void {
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
    g.box(px, py, pz, 0.024, 0.088, 0.024, col);
  }
  const mx = (x0 + x1) * 0.5;
  const my = (y0 + y1) * 0.5;
  const mz = (z0 + z1) * 0.5;
  const railCol = shade(col, 1.12);
  g.box(mx, my + 0.036, mz, len, 0.014, 0.014, railCol, { rotY });
  g.box(mx, my + 0.068, mz, len, 0.014, 0.014, railCol, { rotY });
}

function emitRoadOverlays(
  ctx: ChunkBuildContext,
  tx: number,
  ty: number,
  t: Tile,
  hi: TileHeightInfo,
  orthoMask: number,
  kRoad: number,
  sidewalkH: number
): void {
  const { mesh, tiles } = ctx;
  const yAt = hi.yAt;
  const yCenter = yAt(tx + 0.5, ty + 0.5);

  // Potholes on poorly maintained roads (+0.0056 clears paint curbs +0.0052 and sits below zebras +0.0060)
  if ((t.roadCondition ?? 100) < 60 && t.elevation > 0) {
    const g = ctx.batches.ground;
    const dark = rgb('#1f2937');
    emitConformingDisc(g, hi, tx + 0.36, ty + 0.56, 0.055, 7, 0.0056, dark);
    emitConformingDisc(g, hi, tx + 0.64, ty + 0.44, 0.042, 7, 0.0056, dark);
  }

  // Railroad grade crossing (when road crosses rail without overpass)
  if (t.hasRailCrossing && !t.hasOverpass) {
    const solid = ctx.batches.solid;
    const metal = ctx.batches.metal;
    const emis = ctx.batches.emissive;
    const rcg = getRailCurveGeom(t);
    if (rcg) {
      const pts: V3[] = [];
      const segs = 6;
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const mu = 1 - u;
        const wx = tx + mu * mu * rcg.inPt[0] + 2 * mu * u * rcg.ctrlPt[0] + u * u * rcg.outPt[0];
        const wz = ty + mu * mu * rcg.inPt[1] + 2 * mu * u * rcg.ctrlPt[1] + u * u * rcg.outPt[1];
        pts.push([wx, yAt(wx, wz), wz]);
      }
      solid.ribbon(pts, 0.54, C.timberCrossing, 0.014);
      for (const tOff of [-RAIL_TRACK_OFFSET, RAIL_TRACK_OFFSET]) {
        for (const g of [-RAIL_GAUGE_HALF, RAIL_GAUGE_HALF]) {
          metal.ribbon(pts, 0.018, C.railSteel, RAIL_HEAD_CROSSING_Y, tOff + g);
        }
      }
      const midP = pts[3];
      const tdx = rcg.tangent[0];
      const tdz = rcg.tangent[1];
      const nX = -tdz;
      const nZ = tdx;
      const crossRot = Math.atan2(tdz, tdx);
      for (const s of [-1, 1]) {
        const px = Math.max(tx + 0.10, Math.min(tx + 0.90, midP[0] + nX * 0.36 * s));
        const pz = Math.max(ty + 0.10, Math.min(ty + 0.90, midP[2] + nZ * 0.36 * s));
        const py = yAt(px, pz) + sidewalkH;
        metal.cylinder(px, py, pz, 0.014, 0.22, C.catenaryMetal, 6);
        solid.box(px, py + 0.19, pz, 0.09, 0.018, 0.016, C.white, { rotY: crossRot + 0.65 });
        solid.box(px, py + 0.19, pz, 0.09, 0.018, 0.016, C.white, { rotY: crossRot - 0.65 });
        if (t.powered !== false) {
          emis.box(px + tdx * 0.02, py + 0.145, pz + tdz * 0.02, 0.024, 0.024, 0.024, C.redBeacon, { e: 3.85 });
        }
      }
    } else {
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
        const py = yAt(px, pz) + sidewalkH;
        metal.cylinder(px, py, pz, 0.014, 0.22, C.catenaryMetal, 6);
        solid.box(px, py + 0.19, pz, 0.09, 0.018, 0.016, C.white, { rotY: rotY + 0.65 });
        solid.box(px, py + 0.19, pz, 0.09, 0.018, 0.016, C.white, { rotY: rotY - 0.65 });
        if (t.powered !== false) {
          emis.box(px + rx * 0.02, py + 0.145, pz + rz * 0.02, 0.024, 0.024, 0.024, C.redBeacon, { e: 3.85 });
        }
      }
    }
  }

  // Bus / Tram / Tour Bus curbside shelter
  if (t.hasBusStop || t.hasTourBusStop || t.manualStopKind) {
    const isTourBus = t.manualStopKind === 'tour_bus' || Boolean(t.hasTourBusStop);
    const isTram = !isTourBus && t.manualStopKind === 'tram';
    const stopPowered = t.powered !== false;
    const tm = t.tramRouteMask ?? 0;
    let isNS = (orthoMask & 5) !== 0 && (orthoMask & 10) === 0;
    let flip = false;
    let sx: number;
    let sz: number;
    let rotY: number;
    let benchX: number;
    let benchZ: number;
    if (t.curveGeom) {
      const cg = t.curveGeom;
      const midX = tx + 0.25 * cg.inPt[0] + 0.5 * cg.ctrlPt[0] + 0.25 * cg.outPt[0];
      const midZ = ty + 0.25 * cg.inPt[1] + 0.5 * cg.ctrlPt[1] + 0.25 * cg.outPt[1];
      const mNx = -cg.tangent[1];
      const mNz = cg.tangent[0];
      const off = kRoad + 0.08;
      const candPos: [number, number] = [midX + mNx * off, midZ + mNz * off];
      const candNeg: [number, number] = [midX - mNx * off, midZ - mNz * off];
      const outPenalty = (p: [number, number]) =>
        Math.max(0, tx + 0.10 - p[0], p[0] - (tx + 0.90), ty + 0.10 - p[1], p[1] - (ty + 0.90));
      const side = outPenalty(candPos) <= outPenalty(candNeg) ? 1 : -1;
      const chosen = side === 1 ? candPos : candNeg;
      sx = Math.max(tx + 0.10, Math.min(tx + 0.90, chosen[0]));
      sz = Math.max(ty + 0.10, Math.min(ty + 0.90, chosen[1]));
      rotY = Math.atan2(side * mNx, -side * mNz);
      benchX = sx;
      benchZ = sz;
    } else {
      if (tm !== 0) {
        const vert = (tm & 5) !== 0;
        const horiz = (tm & 10) !== 0;
        isNS = vert && (!horiz || (tm & 5) === 5);
        if (vert && horiz) flip = isNS ? (tm & 8) !== 0 : (tm & 1) !== 0;
      }
      sx = isNS ? (flip ? tx + 0.88 : tx + 0.12) : tx + 0.5;
      sz = isNS ? ty + 0.5 : flip ? ty + 0.88 : ty + 0.12;
      rotY = (isNS ? Math.PI * 0.5 : 0) + (flip ? Math.PI : 0);
      benchX = sx;
      benchZ = sz + (isNS ? 0 : flip ? -0.03 : 0.03);
    }
    const sy = yAt(sx, sz) + sidewalkH;
    const solid = ctx.batches.solid;
    const glass = ctx.batches.glass;
    const emis = ctx.batches.emissive;
    const roofCol = isTourBus ? C.tourCrimson : isTram ? C.tramAmber : C.busBlue;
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
    if (isTourBus) {
      // Bold double-stripe Heritage Crimson + Tour Gold fascia crown (vertically & depth separated -> COPLANAR_STRICT === 0)
      solid.box(fx, sy + 0.134, fz, 0.224, 0.008, 0.007, C.tourGold, { rotY });
      solid.box(fx, sy + 0.143, fz, 0.228, 0.010, 0.008, C.tourCrimson, { rotY });
      solid.box(fx, sy + 0.154, fz, 0.222, 0.005, 0.006, C.tourGold, { rotY });
      // Raised curbside Sightseeing Totem / Flagpole (h = 0.19) with illuminated crimson-and-gold pennant sign
      const [pxT, pzT] = at(-0.135, 0.045);
      const pyT = yAt(pxT, pzT) + sidewalkH;
      metal.cylinder(pxT, pyT, pzT, 0.006, 0.19, C.shelterFrame, 6);
      solid.box(pxT, pyT + 0.191, pzT, 0.018, 0.014, 0.018, C.tourGold, { rotY });
      // Crimson-and-gold pennant sign projecting clear of pole & shelter (lit e = 2.75 at night, power-gated)
      const [pnX, pnZ] = at(-0.164, 0.045);
      if (stopPowered) {
        emis.box(pnX, pyT + 0.144, pnZ, 0.042, 0.030, 0.010, C.tourCrimson, { rotY, e: 2.75 });
        emis.box(pnX, pyT + 0.175, pnZ, 0.044, 0.009, 0.012, C.tourGold, { rotY, e: 2.75 });
      } else {
        solid.box(pnX, pyT + 0.144, pnZ, 0.042, 0.030, 0.010, C.tourCrimson, { rotY });
        solid.box(pnX, pyT + 0.175, pnZ, 0.044, 0.009, 0.012, C.tourGold, { rotY });
      }
      solid.box(pnX, pyT + 0.136, pnZ, 0.040, 0.007, 0.012, C.tourGold, { rotY });
    }
    const [bx, bz] = at(0, -0.04);
    glass.box(bx, sy + 0.012, bz, 0.18, 0.105, 0.008, C.glassTint, { rotY, e: stopPowered ? 2.3 : 0 });
    emitBench(solid, benchX, sy, benchZ, rotY);
    const [ax2, az2] = at(0.085, 0.005);
    if (!stopPowered) {
      solid.box(ax2, sy + 0.025, az2, 0.008, 0.085, 0.07, C.unlitBulb, { rotY });
    } else {
      emis.box(ax2, sy + 0.025, az2, 0.008, 0.085, 0.07, C.advert, { rotY, e: 2.85 });
    }
  }

  // Subway entrance stairwell & cyan canopy
  if (t.hasSubwayStation) {
    const sRot = t.subwayStationRot ?? 0;
    const [dxCorner, dzCorner, dxPole, dzPole]: [number, number, number, number] =
      sRot === 1
        ? [0.37, 0.37, -0.05, -0.05]
        : sRot === 2
          ? [-0.37, 0.37, 0.05, -0.05]
          : sRot === 3
            ? [-0.37, -0.37, 0.05, 0.05]
            : [0.37, -0.37, -0.05, 0.05];
    const sx = tx + 0.5 + dxCorner;
    const sz = ty + 0.5 + dzCorner;
    const sy = yAt(sx, sz) + sidewalkH;
    ctx.batches.solid.box(sx, sy, sz, 0.14, 0.03, 0.14, C.stone);
    ctx.batches.solid.box(sx, sy + 0.025, sz, 0.09, 0.018, 0.09, C.iron);
    const subPowered = t.powered !== false;
    ctx.batches.glass.box(sx, sy + 0.09, sz, 0.14, 0.025, 0.14, C.subwayCyan, { e: subPowered ? 2.45 : 0 });
    ctx.batches.metal.cylinder(sx + dxPole, sy + 0.02, sz + dzPole, 0.01, 0.16, C.iron, 6);
    if (subPowered) {
      ctx.batches.emissive.box(sx + dxPole, sy + 0.16, sz + dzPole, 0.045, 0.045, 0.045, C.subwayCyan, { e: 2.65 });
    } else {
      ctx.batches.solid.box(sx + dxPole, sy + 0.16, sz + dzPole, 0.045, 0.045, 0.045, C.unlitBulb);
    }
  }
  void mesh;
  void tiles;
}

type SignalCorner = 'NE' | 'SE' | 'SW' | 'NW';

export interface IntersectionSignalPole {
  /** Local tile U coordinate in [0..1] of the vertical pole base. */
  u: number;
  /** Local tile V coordinate in [0..1] of the vertical pole base. */
  v: number;
  /** Unit horizontal direction of the cantilever mast arm (+1 / -1 along X or Z). */
  armDx: number;
  armDz: number;
  /** Length of the horizontal cantilever mast arm (tile units). */
  armLen: number;
  /** Local tile U coordinate of the hanging 3-aspect signal housing center. */
  headU: number;
  /** Local tile V coordinate of the hanging 3-aspect signal housing center. */
  headV: number;
  /** Traffic axis controlled by this signal head ('NS' faces ±Z, 'EW' faces ±X). */
  axis: 'NS' | 'EW';
  /** Vertical offset above the pole's road surface Y (including sidewalkH) of the housing bottom. */
  housingBaseOffsetY: number;
  /** Height of the 3-aspect vertical signal housing box (Red top, Yellow mid, Green bottom). */
  housingHeight: number;
}

export interface IntersectionSignalLayout {
  tx: number;
  ty: number;
  sidewalkH: number;
  poles: IntersectionSignalPole[];
}

const SIGNAL_POLE_W = 0.013;
const SIGNAL_POLE_H = 0.235;
const SIGNAL_ARM_LEN = 0.165;
const SIGNAL_ARM_THICK = 0.009;
const SIGNAL_ARM_Y = 0.218;
const SIGNAL_HEAD_DIST = 0.135;
const SIGNAL_HEAD_W = 0.020;
const SIGNAL_HEAD_H = 0.056;
const SIGNAL_HEAD_BASE_Y = SIGNAL_ARM_Y - SIGNAL_HEAD_H; // 0.162

function isSignalPavedNeighbor(nt: Tile | undefined): boolean {
  if (!nt) return false;
  if (nt.isTunnel || nt.tunnelTube) return false;
  return (
    (nt.structure === 'road' && nt.roadStyle !== 'dirt') ||
    nt.structure === 'roundabout' ||
    nt.structure === 'toll_booth' ||
    nt.structure === 'bridge' ||
    nt.structure === 'drawbridge'
  );
}

/**
 * Shared deterministic intersection traffic-signal pole & head layout used by BOTH static chunk
 * geometry (`emitTrafficSignalPoles`, near-only metal poles + solid yellow housings) and live
 * glowing R/Y/G lenses (`StreetLife3D`).
 * Returns `null` when the tile is not a signalized paved 3/4-way intersection.
 */
export function getIntersectionSignalLayout(
  tiles: Tile[][],
  tx: number,
  ty: number
): IntersectionSignalLayout | null {
  const row = tiles[ty];
  if (!row || ty <= 0 || ty >= tiles.length - 1 || tx <= 0 || tx >= row.length - 1) return null;
  const t = row[tx];
  if (!t || (t.structure !== 'road' && t.structure !== 'toll_booth')) return null;

  const rawStyle: RoadStyle = getEffectiveRoadStyle(t);
  if (
    t.roadStyle === 'dirt' ||
    t.roadStyle === 'highway' ||
    t.roadStyle === 'highway_elevated' ||
    rawStyle === 'dirt' ||
    rawStyle === 'highway' ||
    rawStyle === 'highway_elevated'
  ) {
    return null;
  }
  if (t.isTunnel || t.tunnelTube || t.elevatedDeck || t.hasOverpass || t.curveGeom) return null;
  if (isRailOverRoadOverpassTile(t)) return null;
  if (hasNearbyOverpass(tiles, tx, ty) && overpassLift(tiles, tx + 0.5, ty + 0.5) > 0.01) return null;

  let deg = 0;
  if (isSignalPavedNeighbor(tiles[ty - 1]?.[tx])) deg++;
  if (isSignalPavedNeighbor(tiles[ty + 1]?.[tx])) deg++;
  if (isSignalPavedNeighbor(row[tx - 1])) deg++;
  if (isSignalPavedNeighbor(row[tx + 1])) deg++;
  if (deg < 3) return null;

  const selfDiag = t.diagEdges ?? 0;
  const diagBlocked: Record<SignalCorner, boolean> = {
    NE: (selfDiag & 1) !== 0 || ((tiles[ty - 1]?.[tx + 1]?.diagEdges ?? 0) & 4) !== 0,
    SE: (selfDiag & 2) !== 0 || ((tiles[ty + 1]?.[tx + 1]?.diagEdges ?? 0) & 8) !== 0,
    SW: (selfDiag & 4) !== 0 || ((tiles[ty + 1]?.[tx - 1]?.diagEdges ?? 0) & 1) !== 0,
    NW: (selfDiag & 8) !== 0 || ((tiles[ty - 1]?.[tx - 1]?.diagEdges ?? 0) & 2) !== 0,
  };

  const subwayBlocked: SignalCorner | null = t.hasSubwayStation
    ? t.subwayStationRot === 1
      ? 'SE'
      : t.subwayStationRot === 2
        ? 'SW'
        : t.subwayStationRot === 3
          ? 'NW'
          : 'NE'
    : null;

  const isToll = t.structure === 'toll_booth';
  const style: RoadStyle = rawStyle;
  const spec = isToll ? null : roadWidthSpec(style, t.level);
  const sidewalkH = isToll ? 0.004 : spec!.sidewalkH;

  // Per-style corner insets keeping zero overlap with lamps, corner furniture, trees, and crosswalks
  const insetU = isToll
    ? 0.1
    : style === 'avenue_4lane'
      ? 0.06
      : style === 'cobble'
        ? 0.045
        : style === 'tree_avenue'
          ? 0.08
          : style === 'street' || style === 'one_way'
            ? 0.11
            : 0.1;
  const insetV = style === 'cobble' && !isToll ? 0.055 : insetU;

  const cornerUV = (q: SignalCorner): [number, number] => {
    switch (q) {
      case 'NE':
        return [1 - insetU, insetV];
      case 'SE':
        return [1 - insetU, 1 - insetV];
      case 'SW':
        return [insetU, 1 - insetV];
      case 'NW':
        return [insetU, insetV];
    }
  };

  // Preferred [NS-controlling pole corner, EW-controlling pole corner] + safe fallback corner when subway occupies one
  const primaryNS: SignalCorner = !isToll && style === 'one_way' ? 'NW' : 'NE';
  const primaryEW: SignalCorner = !isToll && style === 'one_way' ? 'SE' : 'SW';
  const fallbackCorner: SignalCorner | null =
    !isToll && style === 'cobble'
      ? null
      : !isToll && style === 'one_way'
        ? 'SW'
        : !isToll && style === 'avenue_4lane'
          ? 'NW'
          : 'SE';

  const isFree = (q: SignalCorner, used: SignalCorner | null): boolean =>
    q !== used && q !== subwayBlocked && !diagBlocked[q];

  const makePole = (q: SignalCorner, axis: 'NS' | 'EW'): IntersectionSignalPole => {
    const [u, v] = cornerUV(q);
    // Cantilever mast arm extends inward over the approaching carriageway, staying strictly inside [0..1]
    const armDx = axis === 'NS' ? (q === 'NE' || q === 'SE' ? -1 : 1) : 0;
    const armDz = axis === 'EW' ? (q === 'SW' || q === 'SE' ? -1 : 1) : 0;
    return {
      u,
      v,
      armDx,
      armDz,
      armLen: SIGNAL_ARM_LEN,
      headU: u + armDx * SIGNAL_HEAD_DIST,
      headV: v + armDz * SIGNAL_HEAD_DIST,
      axis,
      housingBaseOffsetY: sidewalkH + SIGNAL_HEAD_BASE_Y,
      housingHeight: SIGNAL_HEAD_H,
    };
  };

  const poles: IntersectionSignalPole[] = [];
  let usedCorner: SignalCorner | null = null;

  const qNS = isFree(primaryNS, null)
    ? primaryNS
    : fallbackCorner && isFree(fallbackCorner, null)
      ? fallbackCorner
      : null;
  if (qNS) {
    poles.push(makePole(qNS, 'NS'));
    usedCorner = qNS;
  }

  const qEW = isFree(primaryEW, usedCorner)
    ? primaryEW
    : fallbackCorner && isFree(fallbackCorner, usedCorner)
      ? fallbackCorner
      : null;
  if (qEW) {
    poles.push(makePole(qEW, 'EW'));
  }

  if (poles.length === 0) return null;
  return { tx, ty, sidewalkH, poles };
}

/**
 * Emits lifted slate-steel traffic signal poles & cantilever mast arms in `nearOnly(metal)`
 * and crisp municipal signal-yellow 3-aspect housings with dark-slate recessed visors in
 * `nearOnly(solid)` (zero far-LOD cost, zero static emissives, zero coplanar overlaps).
 */
function emitTrafficSignalPoles(
  ctx: ChunkBuildContext,
  tx: number,
  ty: number,
  yAt: (x: number, z: number) => number
): void {
  const layout = getIntersectionSignalLayout(ctx.tiles, tx, ty);
  if (!layout) return;
  const gMetal = ctx.batches.metal;
  const gSolid = ctx.batches.solid;
  nearOnly(gMetal, () => {
    for (let i = 0; i < layout.poles.length; i++) {
      const p = layout.poles[i];
      const px = tx + p.u;
      const pz = ty + p.v;
      const baseY = yAt(px, pz) + layout.sidewalkH;

      // Vertical pole (10 tris)
      gMetal.box(px, baseY, pz, SIGNAL_POLE_W, SIGNAL_POLE_H, SIGNAL_POLE_W, C.signalPole, { noBottom: true });

      // Cantilever mast arm reaching out from the pole face (10 tris; narrower & lower than pole top -> zero coplanar)
      const armOffset = SIGNAL_POLE_W * 0.5 + p.armLen * 0.5;
      const ax = px + p.armDx * armOffset;
      const az = pz + p.armDz * armOffset;
      const armSx = p.armDx !== 0 ? p.armLen : SIGNAL_ARM_THICK;
      const armSz = p.armDz !== 0 ? p.armLen : SIGNAL_ARM_THICK;
      gMetal.box(ax, baseY + SIGNAL_ARM_Y, az, armSx, SIGNAL_ARM_THICK, armSz, C.signalPole, { noBottom: true });
    }
  });
  nearOnly(gSolid, () => {
    for (let i = 0; i < layout.poles.length; i++) {
      const p = layout.poles[i];
      const px = tx + p.u;
      const pz = ty + p.v;
      const baseY = yAt(px, pz) + layout.sidewalkH;

      // Hanging municipal signal-yellow 3-aspect vertical housing box beneath the arm (10 tris)
      const hx = tx + p.headU;
      const hz = ty + p.headV;
      gSolid.box(hx, baseY + SIGNAL_HEAD_BASE_Y, hz, SIGNAL_HEAD_W, SIGNAL_HEAD_H, SIGNAL_HEAD_W, C.signalHousing, {
        top: shade(C.signalHousing, 1.08),
        noBottom: true,
      });

      // Recessed dark-slate visor/faceplate band proud by 1.5mm on the ±facing lens faces (> 1mm COPLANAR_STRICT margin)
      const visSx = p.axis === 'NS' ? SIGNAL_HEAD_W - 0.004 : SIGNAL_HEAD_W + 0.003;
      const visSz = p.axis === 'NS' ? SIGNAL_HEAD_W + 0.003 : SIGNAL_HEAD_W - 0.004;
      gSolid.box(hx, baseY + SIGNAL_HEAD_BASE_Y + 0.003, hz, visSx, SIGNAL_HEAD_H - 0.006, visSz, C.signalVisor, {
        noBottom: true,
      });
    }
  });
}

export function emitSurfaceRoadTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;

  const rawStyle: RoadStyle = getEffectiveRoadStyle(t);
  const style: RoadStyle = rawStyle === 'highway_elevated' ? 'highway' : rawStyle;
  const spec = roadWidthSpec(style, t.level);

  const isCurveRoad = Boolean(t.curveGeom);
  const spline = buildRoadSpline(tiles, mesh, tx, ty, { samplesPerTile: isCurveRoad ? 8 : 5, layer: 'surface' });
  const topo = spline.topology;
  const hi = makeTileHeightInfo(mesh, tiles, tx, ty);
  const yAt = hi.yAt;

  // Evaluate overpass proximity once per tile (fast-paths >95% of tiles with no nearby overpass)
  const nearOverpass = hasNearbyOverpass(tiles, tx, ty);
  const underRailOverpass = isRailOverRoadOverpassTile(t);
  const underOverpass = underRailOverpass || (nearOverpass && overpassLift(tiles, tx + 0.5, ty + 0.5) > 0.01);
  const underViaduct = Boolean(t.elevatedDeck && !t.elevatedDeck.isRamp);
  const underOverhead = underOverpass || underViaduct;

  // Pick carriageway base colors
  let surfaceCol = C.asphalt;
  if (style === 'dirt') surfaceCol = mix(C.dirt, C.dirtGrain, hash01(tx, ty, 3) * 0.65);
  else if (style === 'cobble') surfaceCol = C.cobbleBase;
  else if (style === 'one_way') surfaceCol = C.asphaltDark;
  else if (style === 'bike_green') surfaceCol = C.bikeTrack;
  else if (style === 'avenue_4lane') surfaceCol = C.asphaltDark;
  else if (style === 'highway') surfaceCol = C.asphaltHwy;
  // Road wear: every carriageway emit below is followed by applyRoadWear over exactly the vertices it added
  const wearAmp = roadWearAmpFor(style);
  const wearJunction = wearAmp > 0 && topo.armCount >= 3 ? { cx: tx + 0.5, cz: ty + 0.5 } : null;

  const curvePtsForSidewalk = isCurveRoad && spline.startTan && spline.endTan ? spline.centerline : undefined;

  // 1. Sidewalks / Verges
  // [gfxRoads] a dirt road is one country-track strip over the natural terrain: no apron, ribbons or decals
  const countryTrack = style === 'dirt' && perfOn('gfxRoads');
  if (countryTrack) {
    const snowy = ctx.snowyWinter ?? (typeof ctx.state?.getSnowyWinter !== 'function' || ctx.state.getSnowyWinter());
    const inland = t.terrain === 'sand' && tileShoreSdf(ctx.tiles, ctx.mesh, tx, ty) < -5.5; // the terrain's beach rule
    emitCountryTrack(gGround, hi, trackEnv(t, ctx.state?.climate, ctx.season, snowy, inland), spline, isCurveRoad);
  } else if (style === 'dirt') {
    emitSidewalkApron(ctx, tx, ty, hi, topo.orthoMask, topo.diagMask, spec.kRoad, spec.kCurb, 0, C.grassVerge, true, curvePtsForSidewalk, spline.startTan, spline.endTan, topo.armCount);
  } else if (style === 'bike_green') {
    emitSidewalkApron(ctx, tx, ty, hi, topo.orthoMask, topo.diagMask, spec.kRoad, spec.kCurb, 0, C.grassVergeDark, true, curvePtsForSidewalk, spline.startTan, spline.endTan, topo.armCount);
  } else if (spec.hasSidewalk) {
    const swCol = sidewalkTone(tx, ty, style === 'cobble');
    emitSidewalkApron(ctx, tx, ty, hi, topo.orthoMask, topo.diagMask, spec.kRoad, spec.kCurb, spec.sidewalkH, swCol, false, curvePtsForSidewalk, spline.startTan, spline.endTan, topo.armCount);
  } else if (style === 'highway') {
    // Concrete shoulder apron
    emitSidewalkApron(ctx, tx, ty, hi, topo.orthoMask, topo.diagMask, spec.kRoad, spec.kCurb, 0.012, C.jerseyBase, false, curvePtsForSidewalk, spline.startTan, spline.endTan, topo.armCount);
  }

  const isIntersection = topo.armCount >= 3 || (topo.armCount === 2 && !topo.isStraightNS && !topo.isStraightWE);
  const straightAxis: 'NS' | 'EW' | null =
    isCurveRoad
      ? null
      : topo.isStraightNS || ((topo.orthoMask & 5) !== 0 && (topo.orthoMask & 10) === 0 && topo.diagMask === 0)
        ? 'NS'
        : topo.isStraightWE || ((topo.orthoMask & 10) !== 0 && (topo.orthoMask & 5) === 0 && topo.diagMask === 0)
          ? 'EW'
          : null;
  const isTrueStraight =
    !isCurveRoad &&
    topo.armCount === 2 &&
    !topo.isBend &&
    !topo.isCulDeSac &&
    topo.diagMask === 0 &&
    (topo.orthoMask === 5 || topo.orthoMask === 10);
  const propNS = topo.orthoMask === 5;
  const fullStraightPts: V3[] | null = isTrueStraight
    ? propNS
      ? [[tx + 0.5, hi.flatY, ty], [tx + 0.5, hi.flatY, ty + 1]]
      : [[tx, hi.flatY, ty + 0.5], [tx + 1, hi.flatY, ty + 0.5]]
    : null;

  // 2. Road Surface Ribbons (Curves, Bends, Fast-Path Straights, Arms, Cul-de-sac)
  const yMid = yAt(tx + 0.5, ty + 0.5);
  const hasTollGantry = ((t.ordLook ?? 0) & 2) !== 0 && isTrueStraight && !underOverhead && spec.hasSidewalk;
  if (hasTollGantry) {
    emitTollGantry(ctx, tx, ty, propNS ? 'NS' : 'EW', spec.kRoad, spec.sidewalkH, yAt, t.powered !== false, spec.medianHalfW);
  } else if (ctx.season === 'Winter' && isTrueStraight && !underOverhead && spec.hasSidewalk && ((tx + ty) & 1) === 0) {
    emitWinterFestiveLights(ctx, tx, ty, propNS ? 'NS' : 'EW', spec.kRoad, spec.sidewalkH, yAt, t.powered !== false);
  }
  const isOrthoBend =
    !isCurveRoad &&
    topo.isBend &&
    topo.diagMask === 0 &&
    (topo.orthoMask === 3 || topo.orthoMask === 6 || topo.orthoMask === 12 || topo.orthoMask === 9);

  if (countryTrack) {
    // surface already drawn above
  } else if (isCurveRoad && spline.startTan && spline.endTan) {
    const cg = t.curveGeom!;
    const phase0 = cg.s0 ?? 0;
    const seq = cg.seq ?? (tx + ty);
    const sTan = spline.startTan;
    const eTan = spline.endTan;
    const wearFrom = gGround.vertexCount;
    emitConformingRibbon(gGround, hi, spline.centerline, spec.kRoad * 2, surfaceCol, 0, 0, 0, false, sTan, eTan);
    for (const arm of spline.arms) {
      emitConformingRibbon(gGround, hi, arm.pts, spec.kRoad * 2, surfaceCol, 0);
    }
    applyRoadWear(gGround, wearFrom, wearAmp, wearJunction);

    const midPt = spline.centerline[Math.floor(spline.centerline.length / 2)] ?? [tx + 0.5, yMid, ty + 0.5];
    const mTx = cg.tangent[0];
    const mTz = cg.tangent[1];
    const mNx = -mTz;
    const mNz = mTx;

    if (style === 'street') {
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.024, C.white, 0.0025, 0, 0.14, 0.12, phase0);
      if (seq % 2 === 0 && !underOverpass) {
        const lx = midPt[0] + mNx * (spec.kRoad + 0.055);
        const lz = midPt[2] + mNz * (spec.kRoad + 0.055);
        const ly = yAt(lx, lz) + spec.sidewalkH;
        emitStreetLamp(ctx, lx, ly, lz, 0.22, 'modern', -mNx, -mNz, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + spec.sidewalkH + 0.002, false, undefined, t.powered !== false);
      }
    } else if (style === 'tree_avenue') {
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.016, C.white, 0.0025, 0.21, 0.14, 0.12, phase0);
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.016, C.white, 0.0025, -0.21, 0.14, 0.12, phase0);
      emitSlopedCurb(gSolid, spline.centerline, 0, 0.021, -0.004, spec.medianHalfW * 2, C.curb, C.medianGrass, sTan, eTan, true);
      if (seq % 2 === 0) {
        if (underOverhead) {
          gSolid.dome(midPt[0], midPt[1] + 0.021, midPt[2], 0.062, C.shrub, 7, 3, 0.85);
        } else {
          emitSeasonalRoadTree(ctx, gSolid, midPt[0], midPt[1] + 0.021, midPt[2], 0.62, C.leaf);
        }
      } else if (!underOverpass) {
        emitStreetLamp(ctx, midPt[0], midPt[1] + 0.021, midPt[2], 0.24, 'double', mNx, mNz, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + 0.0225, false, undefined, t.powered !== false);
      }
      if (!underOverhead && seq % 2 === 1) {
        const side = seq % 4 === 1 ? 1 : -1;
        const lx = midPt[0] + mNx * side * (spec.kRoad + 0.05);
        const lz = midPt[2] + mNz * side * (spec.kRoad + 0.05);
        emitSeasonalRoadTree(ctx, gSolid, lx, yAt(lx, lz) + spec.sidewalkH, lz, 0.56, shade(C.leaf, 0.94));
      }
    } else if (style === 'avenue_4lane') {
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.018, C.white, 0.0025, 0.22, 0.14, 0.12, phase0);
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.018, C.white, 0.0025, -0.22, 0.14, 0.12, phase0);
      emitSlopedCurb(gSolid, spline.centerline, 0, 0.021, -0.004, spec.medianHalfW * 2, C.curb, C.medianGrass, sTan, eTan, true);
      if (seq % 2 === 0) {
        if (underOverhead) gSolid.dome(midPt[0], midPt[1] + 0.021, midPt[2], 0.065, C.shrub, 7, 3, 0.85);
        else emitSeasonalRoadTree(ctx, gSolid, midPt[0], midPt[1] + 0.021, midPt[2], 0.58, C.leaf);
      } else if (!underOverpass) {
        emitStreetLamp(ctx, midPt[0], midPt[1] + 0.021, midPt[2], 0.25, 'double', mNx, mNz, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + 0.0225, false, undefined, t.powered !== false);
      }
    } else if (style === 'one_way') {
      emitConformingRibbon(gGround, hi, spline.centerline, 0.016, C.white, 0.0025, spec.kRoad - 0.02, 0, false, sTan, eTan);
      emitConformingRibbon(gGround, hi, spline.centerline, 0.016, C.white, 0.0025, -(spec.kRoad - 0.02), 0, false, sTan, eTan);
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.018, C.white, 0.0025, 0, 0.14, 0.12, phase0);
      const arrowDir = t.roadDir ?? 2;
      const rev =
        ((arrowDir === 0 || arrowDir === 7 || arrowDir === 1 ? -1 : arrowDir === 4 || arrowDir === 3 || arrowDir === 5 ? 1 : 0) * mTz +
          (arrowDir === 2 || arrowDir === 1 || arrowDir === 3 ? 1 : arrowDir === 6 || arrowDir === 7 || arrowDir === 5 ? -1 : 0) * mTx) < 0;
      const adx = rev ? -mTx : mTx;
      const adz = rev ? -mTz : mTz;
      const arx = -adz;
      const arz = adx;
      for (const lOff of [-0.14, 0.14]) {
        const ax = midPt[0] + arx * lOff;
        const az = midPt[2] + arz * lOff;
        emitConformingPoly(
          gGround,
          hi,
          [
            [ax - adx * 0.10 + arx * 0.022, az - adz * 0.10 + arz * 0.022],
            [ax + adx * 0.04 + arx * 0.022, az + adz * 0.04 + arz * 0.022],
            [ax + adx * 0.04 - arx * 0.022, az + adz * 0.04 - arz * 0.022],
            [ax - adx * 0.10 - arx * 0.022, az - adz * 0.10 - arz * 0.022],
          ],
          0.0050,
          C.white
        );
        emitConformingPoly(
          gGround,
          hi,
          [
            [ax + adx * 0.04 + arx * 0.06, az + adz * 0.04 + arz * 0.06],
            [ax + adx * 0.14, az + adz * 0.14],
            [ax + adx * 0.04 - arx * 0.06, az + adz * 0.04 - arz * 0.06],
          ],
          0.0050,
          C.white
        );
      }
      if (seq % 2 === 0 && !underOverpass) {
        const lx = midPt[0] + mNx * (spec.kRoad + 0.055);
        const lz = midPt[2] + mNz * (spec.kRoad + 0.055);
        emitStreetLamp(ctx, lx, yAt(lx, lz) + spec.sidewalkH, lz, 0.22, 'modern', -mNx, -mNz, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + spec.sidewalkH + 0.002, false, undefined, t.powered !== false);
      }
    } else if (style === 'bike_green') {
      emitConformingRibbon(gGround, hi, spline.centerline, 0.018, C.white, 0.0025, spec.kRoad - 0.015, 0, false, sTan, eTan);
      emitConformingRibbon(gGround, hi, spline.centerline, 0.018, C.white, 0.0025, -(spec.kRoad - 0.015), 0, false, sTan, eTan);
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.018, C.white, 0.0025, 0, 0.14, 0.12, phase0);
      if (seq % 2 === 0 && !underOverhead) {
        const lx = midPt[0] + mNx * 0.34;
        const lz = midPt[2] + mNz * 0.34;
        emitSeasonalRoadTree(ctx, gSolid, lx, yAt(lx, lz) + 0.002, lz, 0.60, C.leaf);
      }
    } else if (style === 'dirt') {
      emitConformingRibbon(gGround, hi, spline.centerline, 0.055, C.dirtRut, 0.0018, 0.09, 0, false, sTan, eTan);
      emitConformingRibbon(gGround, hi, spline.centerline, 0.055, C.dirtRut, 0.0018, -0.09, 0, false, sTan, eTan);
    } else if (style === 'bus_lane') {
      emitConformingRibbon(gGround, hi, spline.centerline, spec.kRoad * 0.5, C.busLane, 0.0018, spec.kRoad * 0.5, 0, false, sTan, eTan);
      emitConformingRibbon(gGround, hi, spline.centerline, spec.kRoad * 0.5, C.busLane, 0.0018, -spec.kRoad * 0.5, 0, false, sTan, eTan);
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.02, C.white, 0.0025, 0, 0.14, 0.12, phase0);
    } else if (style === 'bus_tram') {
      if (!t.tramRouteMask) {
        emitConformingRibbon(gGround, hi, spline.centerline, 0.28, C.transitBed, 0.0018, 0, 0, false, sTan, eTan);
        emitConformingRibbon(gMetal, hi, spline.centerline, 0.016, C.railSteel, 0.004, 0.062, 0, false, sTan, eTan);
        emitConformingRibbon(gMetal, hi, spline.centerline, 0.016, C.railSteel, 0.004, -0.062, 0, false, sTan, eTan);
      }
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.016, C.white, 0.0025, 0.24, 0.14, 0.12, phase0);
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.016, C.white, 0.0025, -0.24, 0.14, 0.12, phase0);
    } else if (style === 'highway') {
      emitConformingRibbon(gGround, hi, spline.centerline, 0.022, C.white, 0.0025, spec.kRoad - 0.03, 0, false, sTan, eTan);
      emitConformingRibbon(gGround, hi, spline.centerline, 0.022, C.white, 0.0025, -(spec.kRoad - 0.03), 0, false, sTan, eTan);
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.022, C.white, 0.0025, 0.2, 0.14, 0.12, phase0);
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.022, C.white, 0.0025, -0.2, 0.14, 0.12, phase0);
      if (!underOverpass) {
        emitSlopedCurb(gSolid, spline.centerline, 0, 0.048, -0.005, 0.065, C.jerseyBase, C.jerseyCap, sTan, eTan, true);
        emitSlopedCurb(gSolid, spline.centerline, spec.kRoad + 0.03, 0.044, -0.01, 0.055, C.jerseyBase, C.jerseyCap, sTan, eTan, true);
        emitSlopedCurb(gSolid, spline.centerline, -(spec.kRoad + 0.03), 0.044, -0.01, 0.055, C.jerseyBase, C.jerseyCap, sTan, eTan, true);
        if (seq % 2 === 0) {
          emitStreetLamp(ctx, midPt[0], midPt[1] + 0.048, midPt[2], 0.28, 'highway', mNx, mNz, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + 0.004, false, undefined, t.powered !== false);
        }
      }
    } else if (style === 'cobble' && seq % 2 === 0 && !underOverpass) {
      for (const s of [-1, 1]) {
        const lx = midPt[0] + mNx * s * (spec.kRoad + 0.055);
        const lz = midPt[2] + mNz * s * (spec.kRoad + 0.055);
        emitStreetLamp(ctx, lx, yAt(lx, lz) + spec.sidewalkH, lz, 0.22, 'vintage', 0, 0, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + spec.sidewalkH + 0.002, false, undefined, t.powered !== false);
      }
    }
  } else if (topo.isBend) {
    const wearFrom = gGround.vertexCount;
    if (isOrthoBend) {
      const bc = computeBendCurves(tx, ty, topo.orthoMask, spec.kRoad, 6);
      for (let i = 0; i < bc.innerArc.length - 1; i++) {
        emitConformingPoly(
          gGround,
          hi,
          [bc.innerArc[i], bc.outerArc[i], bc.outerArc[i + 1], bc.innerArc[i + 1]],
          0,
          surfaceCol
        );
      }
    } else {
      emitConformingRibbon(gGround, hi, spline.centerline, spec.kRoad * 2, surfaceCol, 0);
    }
    applyRoadWear(gGround, wearFrom, wearAmp, wearJunction);

    if (style === 'street') {
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.024, C.white, 0.0025);
    } else if (style === 'tree_avenue') {
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.016, C.white, 0.0025, 0.21);
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.016, C.white, 0.0025, -0.21);
    } else if (style === 'avenue_4lane') {
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.018, C.white, 0.0025, 0.22);
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.018, C.white, 0.0025, -0.22);
    } else if (style === 'one_way') {
      emitConformingRibbon(gGround, hi, spline.centerline, 0.016, C.white, 0.0025, spec.kRoad - 0.02);
      emitConformingRibbon(gGround, hi, spline.centerline, 0.016, C.white, 0.0025, -(spec.kRoad - 0.02));
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.018, C.white, 0.0025);
    } else if (style === 'bike_green') {
      emitConformingRibbon(gGround, hi, spline.centerline, 0.018, C.white, 0.0025, spec.kRoad - 0.015);
      emitConformingRibbon(gGround, hi, spline.centerline, 0.018, C.white, 0.0025, -(spec.kRoad - 0.015));
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.018, C.white, 0.0025);
    } else if (style === 'dirt') {
      emitConformingRibbon(gGround, hi, spline.centerline, 0.055, C.dirtRut, 0.0018, 0.09);
      emitConformingRibbon(gGround, hi, spline.centerline, 0.055, C.dirtRut, 0.0018, -0.09);
    } else if (style === 'bus_lane') {
      emitConformingRibbon(gGround, hi, spline.centerline, spec.kRoad * 0.5, C.busLane, 0.0018, spec.kRoad * 0.5);
      emitConformingRibbon(gGround, hi, spline.centerline, spec.kRoad * 0.5, C.busLane, 0.0018, -spec.kRoad * 0.5);
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.02, C.white, 0.0025);
    } else if (style === 'bus_tram') {
      if (!t.tramRouteMask) {
        emitConformingRibbon(gGround, hi, spline.centerline, 0.28, C.transitBed, 0.0018);
        emitConformingRibbon(gMetal, hi, spline.centerline, 0.016, C.railSteel, 0.004, 0.062);
        emitConformingRibbon(gMetal, hi, spline.centerline, 0.016, C.railSteel, 0.004, -0.062);
      }
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.016, C.white, 0.0025, 0.24);
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.016, C.white, 0.0025, -0.24);
    } else if (style === 'highway') {
      emitConformingRibbon(gGround, hi, spline.centerline, 0.022, C.white, 0.0025, spec.kRoad - 0.03);
      emitConformingRibbon(gGround, hi, spline.centerline, 0.022, C.white, 0.0025, -(spec.kRoad - 0.03));
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.022, C.white, 0.0025, 0.2);
      emitConformingDashedRibbon(gGround, hi, spline.centerline, 0.022, C.white, 0.0025, -0.2);
      if (!underOverpass) {
        emitSlopedCurb(gSolid, splitPolylineAtTileDiag(hi, spline.centerline), 0, 0.048, -0.005, 0.065, C.jerseyBase, C.jerseyCap);
      }
    }
  } else if (isTrueStraight) {
    // Fast path: 1 single carriageway rectangle (2 tris on flat instead of 24; 2x2 on cobble so centreline height probes see baseY)
    const x0 = propNS ? tx + 0.5 - spec.kRoad : tx;
    const x1 = propNS ? tx + 0.5 + spec.kRoad : tx + 1;
    const z0 = propNS ? ty : ty + 0.5 - spec.kRoad;
    const z1 = propNS ? ty + 1 : ty + 0.5 + spec.kRoad;
    const wearFrom = gGround.vertexCount;
    if (style === 'cobble') {
      emitConformingQuad(gGround, hi, x0, z0, tx + 0.5, ty + 0.5, 0, surfaceCol);
      emitConformingQuad(gGround, hi, tx + 0.5, z0, x1, ty + 0.5, 0, surfaceCol);
      emitConformingQuad(gGround, hi, x0, ty + 0.5, tx + 0.5, z1, 0, surfaceCol);
      emitConformingQuad(gGround, hi, tx + 0.5, ty + 0.5, x1, z1, 0, surfaceCol);
    } else if (style !== 'dirt' && style !== 'bike_green') {
      // Split left/right across the crown so outer curb-adjacent vertices get subtle gutter contact AO
      if (propNS) {
        emitConformingQuad(gGround, hi, x0, z0, tx + 0.5, z1, 0, surfaceCol);
        emitConformingQuad(gGround, hi, tx + 0.5, z0, x1, z1, 0, surfaceCol);
      } else {
        emitConformingQuad(gGround, hi, x0, z0, x1, ty + 0.5, 0, surfaceCol);
        emitConformingQuad(gGround, hi, x0, ty + 0.5, x1, z1, 0, surfaceCol);
      }
      applyCurbGutterAO(gGround, wearFrom, propNS ? tx + 0.5 : ty + 0.5, propNS, spec.kRoad);
    } else {
      emitConformingQuad(gGround, hi, x0, z0, x1, z1, 0, surfaceCol);
    }
    applyRoadWear(gGround, wearFrom, wearAmp, wearJunction);
  } else {
    // Central hub octagon so ortho + diag arms join seamlessly
    const hubWearFrom = gGround.vertexCount;
    emitConformingDisc(gGround, hi, tx + 0.5, ty + 0.5, spec.kRoad * 1.06, 8, 0, surfaceCol);
    const hasBulb = topo.isCulDeSac && style !== 'highway';
    const bulbR = Math.min(0.38, Math.max(spec.kRoad * 1.25, 0.32));
    if (hasBulb) emitConformingDisc(gGround, hi, tx + 0.5, ty + 0.5, bulbR, 12, 0.0005, surfaceCol);
    // Wear the hub and bulb now, before the rut / median discs go on top of them
    applyRoadWear(gGround, hubWearFrom, wearAmp, wearJunction);
    if (hasBulb) {
      if (style === 'dirt') {
        emitConformingDisc(gGround, hi, tx + 0.5, ty + 0.5, bulbR * 0.45, 8, 0.0018, C.dirtRut);
      } else if (style === 'tree_avenue' || style === 'bike_green') {
        emitConformingDisc(gGround, hi, tx + 0.5, ty + 0.5, 0.12, 8, 0.0062, C.medianGrass);
        if (underOverhead) {
          gSolid.dome(tx + 0.5, yMid + 0.0062, ty + 0.5, 0.075, C.shrub, 7, 3, 0.85);
        } else {
          emitSeasonalRoadTree(ctx, gSolid, tx + 0.5, yMid + 0.0062, ty + 0.5, 0.65, C.leaf);
        }
      }
    }
    const armWearFrom = gGround.vertexCount;
    for (const arm of spline.arms) {
      emitConformingRibbon(gGround, hi, arm.pts, spec.kRoad * 2, surfaceCol, 0);
    }
    if (spline.arms.length === 0) {
      emitConformingRibbon(gGround, hi, spline.centerline, spec.kRoad * 2, surfaceCol, 0);
    }
    applyRoadWear(gGround, armWearFrom, wearAmp, wearJunction);
  }

  // 3. Style-Specific Details
  const hasPropBlocker = !!(
    t.hasBusStop ||
    t.manualStopKind ||
    t.hasSubwayStation ||
    t.hasRailCrossing ||
    underOverpass
  );
  const propWideLift = t.hasWideSidewalks && topo.armCount < 3 ? 0.0068 : 0;
  const propYAt = (px: number, pz: number): number => yAt(px, pz) + spec.sidewalkH + propWideLift - 0.002;
  const crosswalkSites_ = spec.hasSidewalk && !isCurveRoad ? crosswalkSitesAtTile(tiles, tx, ty, crosswalkRunMemo(ctx)) : [];
  const hasMidblockZebra = crosswalkSites_.some((s) => s.kind === 'midblock');
  const markingLines: ReadonlyArray<V3[]> = fullStraightPts ? [fullStraightPts] : spline.arms.map((a) => a.pts);

  if (!isCurveRoad) {
  if (countryTrack) {
    // A weathered field fence along one side of a few three-tile stretches, never a continuous pair of dark lines
    if ((topo.orthoMask === 5 || topo.orthoMask === 10) && hash01(Math.floor(tx / 3), Math.floor(ty / 3), 53) < 0.2) {
      const x0 = tx + 0.04, z0 = ty + 0.04;
      if (topo.orthoMask === 5) {
        emitWoodenFenceSegment(gSolid, x0, yAt(x0, z0), z0, x0, yAt(x0, ty + 0.96), ty + 0.96, C.weatheredFence);
      } else {
        emitWoodenFenceSegment(gSolid, x0, yAt(x0, z0), z0, tx + 0.96, yAt(tx + 0.96, z0), z0, C.weatheredFence);
      }
    }
  } else if (style === 'dirt') {
    if (!topo.isBend) {
      for (const pts of markingLines) {
        emitConformingRibbon(gGround, hi, pts, 0.055, C.dirtRut, 0.0018, 0.085);
        emitConformingRibbon(gGround, hi, pts, 0.055, C.dirtRut, 0.0018, -0.085);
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
    // Micro-paver stone grid across carriageway (2-tri conforming quads at +0.004 instead of 10-tri boxes)
    const cobbleCols = [C.cobbleA, C.cobbleB, C.cobbleC];
    const grid = 5;
    const cellW = (spec.kRoad * 1.8) / grid;
    const halfPaver = cellW * 0.39;
    const bendPivot: P2 | null = isOrthoBend
      ? [(topo.orthoMask & 2) !== 0 ? tx + 1 : tx, (topo.orthoMask & 4) !== 0 ? ty + 1 : ty]
      : null;
    const rIn = Math.max(0.06, 0.5 - spec.kRoad);
    const rOut = Math.min(0.94, 0.5 + spec.kRoad);
    for (let gz = 0; gz < grid; gz++) {
      for (let gx = 0; gx < grid; gx++) {
        const px = tx + 0.5 - spec.kRoad * 0.9 + (gx + 0.5) * cellW;
        const pz = ty + 0.5 - spec.kRoad * 0.9 + (gz + 0.5) * cellW;
        if (bendPivot) {
          const dPivot = Math.hypot(px - bendPivot[0], pz - bendPivot[1]);
          if (dPivot < rIn + halfPaver + 0.005 || dPivot > rOut - halfPaver - 0.005) continue;
        }
        const cc = cobbleCols[Math.floor(hash01(tx * 7 + gx, ty * 7 + gz, 9) * cobbleCols.length)];
        emitConformingQuad(gGround, hi, px - halfPaver, pz - halfPaver, px + halfPaver, pz + halfPaver, 0.004, cc);
      }
    }
    // 4 vintage cast-iron streetlamps on sidewalk corners
    if (!underOverpass) {
      for (const [cxOff, czOff] of [
        [0.11, 0.11],
        [0.89, 0.11],
        [0.89, 0.89],
        [0.11, 0.89],
      ]) {
        const lx = tx + cxOff;
        const lz = ty + czOff;
        const ly = yAt(lx, lz) + spec.sidewalkH;
        emitStreetLamp(ctx, lx, ly, lz, 0.22, 'vintage', 0, 0, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + spec.sidewalkH + 0.002, false, undefined, t.powered !== false);
      }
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
      for (const pts of markingLines) {
        emitConformingDashedRibbon(gGround, hi, pts, 0.024, C.white, 0.0025);
      }
    }
    if ((tx + ty) % 2 === 0 && !underOverpass) {
      const lx = tx + 0.11, lz = ty + 0.11;
      const ly = yAt(lx, lz) + spec.sidewalkH;
      emitStreetLamp(ctx, lx, ly, lz, 0.22, 'modern', 1, 1, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + spec.sidewalkH + 0.002, false, undefined, t.powered !== false);
    }
    // Sidewalk street tree (in a tree pit) or bench on straight blocks; deterministic and sparse
    const hv = hash01(tx, ty, 91);
    const sgn91 = hash01(tx, ty, 92) < 0.5 ? -1 : 1;
    if (topo.armCount === 2 && !topo.isBend && (topo.orthoMask === 5 || topo.orthoMask === 10)) {
      if (hv < 0.2 && !underOverpass && !t.hasStreetTrees && !t.hasWideSidewalks) {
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
        if (topo.armCount === 2 && !underOverhead && !t.hasStreetTrees) {
          const al = 0.25 + hash01(tx, ty, 102) * 0.5;
          const qx = ns2 ? tx + 0.5 + sOff : tx + al;
          const qz = ns2 ? ty + al : ty + 0.5 + sOff;
          const canopy = [rgb('#4f8a3c'), rgb('#6aa448'), rgb('#3f7c35')][Math.floor(hash01(tx, ty, 103) * 3)];
          emitSeasonalRoadTree(ctx, gSolid, qx, yAt(qx, qz) + spec.sidewalkH, qz, 0.45, canopy);
        }
        if (!hasPropBlocker && !t.tramRouteMask && !t.hasWideSidewalks && hash01(tx, ty, 106) < 0.96) {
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
      } else if (!hasPropBlocker && !t.tramRouteMask && !t.hasWideSidewalks) {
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
    if (
      !t.noStreetParking &&
      !t.hasBikeLane &&
      !t.hasBusLane &&
      topo.armCount === 2 &&
      !topo.isBend &&
      (topo.orthoMask === 5 || topo.orthoMask === 10) &&
      hash01(tx, ty, 77) < 0.22
    ) {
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
    if (!topo.isBend) {
      const owEdgeOff = t.noStreetParking ? Math.max(0.04, spec.kRoad - 0.050) : spec.kRoad - 0.02;
      for (const pts of markingLines) {
        emitConformingRibbon(gGround, hi, pts, 0.016, C.white, 0.0025, owEdgeOff);
        emitConformingRibbon(gGround, hi, pts, 0.016, C.white, 0.0025, -owEdgeOff);
        emitConformingDashedRibbon(gGround, hi, pts, 0.018, C.white, 0.0025);
      }
    }
    // Directional arrows aligned to t.roadDir (4-lane arrows for lv >= 3, dual parallel for lv <= 2)
    if (!topo.isBend) {
      const isNS = dir === 0 || dir === 4;
      const rx = isNS ? 1 : 0;
      const rz = isNS ? 0 : 1;
      const dx = dir === 2 ? 1 : dir === 6 ? -1 : 0;
      const dz = dir === 4 ? 1 : dir === 0 ? -1 : 0;
      const laneOffsets =
        t.level >= 3
          ? [-0.21, -0.07, 0.07, 0.21]
          : spec.kRoad <= 0.27 && t.noStreetParking
            ? [-0.12, 0.12]
            : [-0.14, 0.14];
      const rowOffsets = t.level >= 3 ? [-0.22, 0.22] : [0];
      for (const rOff of hasMidblockZebra ? [] : rowOffsets) {
        for (const lOff of laneOffsets) {
          const ax = tx + 0.5 + rx * lOff + dx * rOff;
          const az = ty + 0.5 + rz * lOff + dz * rOff;
          emitOneWayArrow(gGround, hi, ax, az, dir, 0.0050, t.level >= 3 ? 0.65 : 0.9);
        }
      }
    }
    if ((tx + ty) % 2 === 0 && !underOverpass) {
      const lx = tx + 0.89, lz = ty + 0.11;
      const ly = yAt(lx, lz) + spec.sidewalkH;
      emitStreetLamp(ctx, lx, ly, lz, 0.22, 'modern', -1, 1, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + spec.sidewalkH + 0.002, false, undefined, t.powered !== false);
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
      for (const pts of markingLines) {
        emitConformingDashedRibbon(gGround, hi, pts, 0.016, C.white, 0.0025, 0.21);
        emitConformingDashedRibbon(gGround, hi, pts, 0.016, C.white, 0.0025, -0.21);
      }
    }
    // Sloped curbed grassy median along straight segments (alternate trees & lamps on even/odd tiles so canopies never hide streetlamps)
    const medianTreeTile = (tx + ty) % 2 === 1;
    if (straightAxis === 'NS') {
      const medPts = splitPolylineAtTileDiag(hi, [[tx + 0.5, ty + 0.03], [tx + 0.5, ty + 0.97]]);
      emitSlopedCurb(gSolid, medPts, 0, 0.021, -0.004, spec.medianHalfW * 2, C.curb, C.medianGrass);
      if (medianTreeTile || underOverhead) {
        const yT0 = yAt(tx + 0.5, ty + 0.25) + 0.021;
        const yT1 = yAt(tx + 0.5, ty + 0.75) + 0.021;
        if (underOverhead) {
          gSolid.dome(tx + 0.5, yT0, ty + 0.25, 0.062, C.shrub, 7, 3, 0.85);
          gSolid.dome(tx + 0.5, yT1, ty + 0.75, 0.062, C.shrub, 7, 3, 0.85);
        } else {
          emitSeasonalRoadTree(ctx, gSolid, tx + 0.5, yT0, ty + 0.25, 0.62, C.leaf);
          emitSeasonalRoadTree(ctx, gSolid, tx + 0.5, yT1, ty + 0.75, 0.62, shade(C.leaf, 1.06));
        }
      }
    } else if (straightAxis === 'EW') {
      const medPts = splitPolylineAtTileDiag(hi, [[tx + 0.03, ty + 0.5], [tx + 0.97, ty + 0.5]]);
      emitSlopedCurb(gSolid, medPts, 0, 0.021, -0.004, spec.medianHalfW * 2, C.curb, C.medianGrass);
      if (medianTreeTile || underOverhead) {
        const yT0 = yAt(tx + 0.25, ty + 0.5) + 0.021;
        const yT1 = yAt(tx + 0.75, ty + 0.5) + 0.021;
        if (underOverhead) {
          gSolid.dome(tx + 0.25, yT0, ty + 0.5, 0.062, C.shrub, 7, 3, 0.85);
          gSolid.dome(tx + 0.75, yT1, ty + 0.5, 0.062, C.shrub, 7, 3, 0.85);
        } else {
          emitSeasonalRoadTree(ctx, gSolid, tx + 0.25, yT0, ty + 0.5, 0.62, C.leaf);
          emitSeasonalRoadTree(ctx, gSolid, tx + 0.75, yT1, ty + 0.5, 0.62, shade(C.leaf, 1.06));
        }
      }
    }
    // Sidewalk trees on straight segments only (never inside 3-way/4-way intersection crosswalks or turn lanes)
    if (straightAxis && !underOverhead) {
      for (const [cxOff, czOff] of [
        [0.09, 0.25],
        [0.91, 0.75],
      ]) {
        const lx = tx + (straightAxis === 'EW' ? czOff : cxOff);
        const lz = ty + (straightAxis === 'EW' ? cxOff : czOff);
        emitSeasonalRoadTree(ctx, gSolid, lx, yAt(lx, lz) + spec.sidewalkH, lz, 0.58, shade(C.leaf, 0.94));
      }
    }
    if (Boolean(straightAxis) && (tx + ty) % 2 === 0 && !underOverpass) {
      const ly = yMid + 0.021;
      emitStreetLamp(ctx, tx + 0.5, ly, ty + 0.5, 0.24, 'double', straightAxis === 'EW' ? 0 : 1, straightAxis === 'EW' ? 1 : 0, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + 0.0225, false, undefined, t.powered !== false);
    }
  } else if (style === 'bus_lane') {
    if (!topo.isBend) {
      for (const pts of markingLines) {
        // Terracotta lane each side of a white dashed centre line.
        emitConformingRibbon(gGround, hi, pts, spec.kRoad * 0.5, C.busLane, 0.0018, spec.kRoad * 0.5);
        emitConformingRibbon(gGround, hi, pts, spec.kRoad * 0.5, C.busLane, 0.0018, -spec.kRoad * 0.5);
        emitConformingDashedRibbon(gGround, hi, pts, 0.02, C.white, 0.0025);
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
      for (const pts of markingLines) {
        if (!t.tramRouteMask) {
          emitConformingRibbon(gGround, hi, pts, 0.27, C.transitBed, 0.0018);
          emitConformingRibbon(gMetal, hi, pts, 0.016, C.railSteel, 0.004, 0.062);
          emitConformingRibbon(gMetal, hi, pts, 0.016, C.railSteel, 0.004, -0.062);
        }
        emitConformingDashedRibbon(gGround, hi, pts, 0.016, C.white, 0.0025, 0.24);
        emitConformingDashedRibbon(gGround, hi, pts, 0.016, C.white, 0.0025, -0.24);
      }
    }
    // Overhead catenary poles & cross/contact wires (skipped under low expressway overpass ramps)
    const isNS = straightAxis === 'NS';
    const poleH = underViaduct ? 0.24 : 0.30;
    if ((isNS || straightAxis === 'EW') && !t.tramRouteMask && !underOverpass) {
      const p0x = isNS ? tx + 0.11 : tx + 0.5;
      const p0z = isNS ? ty + 0.5 : ty + 0.11;
      const p1x = isNS ? tx + 0.89 : tx + 0.5;
      const p1z = isNS ? ty + 0.5 : ty + 0.89;
      const yFoot0 = yAt(p0x, p0z) + spec.sidewalkH;
      const yFoot1 = yAt(p1x, p1z) + spec.sidewalkH;
      const yHighFoot = Math.max(yFoot0, yFoot1);
      const wireY = Math.max(yMid, yHighFoot - spec.sidewalkH) + (underViaduct ? 0.23 : 0.28);
      gMetal.cylinder(p0x, yFoot0, p0z, 0.013, poleH + Math.max(0, yFoot1 - yFoot0), C.catenaryMetal, 6);
      gMetal.cylinder(p1x, yFoot1, p1z, 0.013, poleH + Math.max(0, yFoot0 - yFoot1), C.catenaryMetal, 6);
      // Cross-span wire
      gMetal.box(tx + 0.5, wireY, ty + 0.5, isNS ? 0.80 : 0.01, 0.009, isNS ? 0.01 : 0.80, C.catenaryMetal);
      // Longitudinal contact wire
      gMetal.box(tx + 0.5, wireY - 0.012, ty + 0.5, isNS ? 0.012 : 1.0, 0.009, isNS ? 1.0 : 0.012, C.catenaryMetal);
      if ((tx + ty) % 2 === 0) {
        emitStreetLamp(ctx, p0x, yFoot0, p0z, 0.22, 'modern', isNS ? 1 : 0, isNS ? 0 : 1, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + spec.sidewalkH + 0.002, true, C.catenaryMetal, t.powered !== false);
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
      for (const pts of markingLines) {
        emitConformingRibbon(gGround, hi, pts, 0.018, C.white, 0.0025, spec.kRoad - 0.015);
        emitConformingRibbon(gGround, hi, pts, 0.018, C.white, 0.0025, -(spec.kRoad - 0.015));
        emitConformingDashedRibbon(gGround, hi, pts, 0.018, C.white, 0.0025);
      }
    }
    const isNS = straightAxis !== 'EW';
    // White bicycle priority diamonds
    if (straightAxis) {
      const dx = isNS ? 0 : 1;
      const dz = isNS ? 1 : 0;
      const rx = -dz;
      const rz = dx;
      emitBikeDiamond(gGround, hi, tx + 0.5 + rx * 0.09 + dx * 0.24, ty + 0.5 + rz * 0.09 + dz * 0.24, dx, dz);
      emitBikeDiamond(gGround, hi, tx + 0.5 - rx * 0.09 - dx * 0.24, ty + 0.5 - rz * 0.09 - dz * 0.24, -dx, -dz);
    }
    // Landscaped green verges with trees (straight segments only so junctions stay clear), shrubs & wooden benches
    if (straightAxis) {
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
          emitSeasonalRoadTree(ctx, gSolid, vx, vy, vz, 0.64, C.leaf);
        } else {
          gSolid.dome(vx, vy, vz, 0.065, C.shrub, 7, 3, 0.85);
        }
      }
      if (!underOverpass && !topo.isBend) {
        const bx = isNS ? tx + 0.18 : tx + 0.5;
        const bz = isNS ? ty + 0.5 : ty + 0.18;
        emitBench(gSolid, bx, yAt(bx, bz) + 0.003, bz, isNS ? Math.PI * 0.5 : 0);
      }
    }
  } else if (style === 'avenue_4lane') {
    if (!topo.isBend) {
      for (const pts of markingLines) {
        emitConformingDashedRibbon(gGround, hi, pts, 0.018, C.white, 0.0025, 0.22);
        emitConformingDashedRibbon(gGround, hi, pts, 0.018, C.white, 0.0025, -0.22);
      }
    }
    if (straightAxis === 'NS') {
      const medPts = splitPolylineAtTileDiag(hi, [[tx + 0.5, ty + 0.04], [tx + 0.5, ty + 0.96]]);
      emitSlopedCurb(gSolid, medPts, 0, 0.021, -0.004, spec.medianHalfW * 2, C.curb, C.medianGrass);
      if ((tx + ty) % 2 === 0) {
        if (underOverhead) gSolid.dome(tx + 0.5, yMid + 0.021, ty + 0.5, 0.065, C.shrub, 7, 3, 0.85);
        else emitSeasonalRoadTree(ctx, gSolid, tx + 0.5, yMid + 0.021, ty + 0.5, 0.58, C.leaf);
      }
    } else if (straightAxis === 'EW') {
      const medPts = splitPolylineAtTileDiag(hi, [[tx + 0.04, ty + 0.5], [tx + 0.96, ty + 0.5]]);
      emitSlopedCurb(gSolid, medPts, 0, 0.021, -0.004, spec.medianHalfW * 2, C.curb, C.medianGrass);
      if ((tx + ty) % 2 === 0) {
        if (underOverhead) gSolid.dome(tx + 0.5, yMid + 0.021, ty + 0.5, 0.065, C.shrub, 7, 3, 0.85);
        else emitSeasonalRoadTree(ctx, gSolid, tx + 0.5, yMid + 0.021, ty + 0.5, 0.58, C.leaf);
      }
    }
    if (Boolean(straightAxis) && (tx + ty) % 2 === 1 && !underOverpass) {
      const ly = yMid + 0.021;
      emitStreetLamp(ctx, tx + 0.5, ly, ty + 0.5, 0.25, 'double', straightAxis === 'EW' ? 0 : 1, straightAxis === 'EW' ? 1 : 0, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + 0.0225, false, undefined, t.powered !== false);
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
    const underRamp = underOverpass;
    if (!topo.isBend) {
      for (const pts of markingLines) {
        emitConformingRibbon(gGround, hi, pts, 0.02, C.white, 0.0025, spec.kRoad - 0.028);
        emitConformingRibbon(gGround, hi, pts, 0.02, C.white, 0.0025, -(spec.kRoad - 0.028));
        emitConformingDashedRibbon(gGround, hi, pts, 0.02, C.white, 0.0025, 0.20);
        emitConformingDashedRibbon(gGround, hi, pts, 0.02, C.white, 0.0025, -0.20);
      }
      if (straightAxis && !underRamp) {
        const cPts = splitPolylineAtTileDiag(hi, fullStraightPts ?? spline.centerline);
        emitSlopedCurb(gSolid, cPts, 0, 0.048, -0.005, 0.068, C.jerseyBase, C.jerseyCap);
      }
    }
    // Outer concrete Jersey parapets on open orthogonal edges (omitted under overpassDeck, which carries its own)
    if (!underRamp && !isOrthoBend) {
      if ((topo.orthoMask & 1) === 0) {
        emitSlopedCurb(gSolid, splitPolylineAtTileDiag(hi, [[tx, ty + 0.06], [tx + 1, ty + 0.06]]), 0, 0.044, -0.01, 0.06, C.jerseyBase, C.jerseyCap);
      }
      if ((topo.orthoMask & 4) === 0) {
        emitSlopedCurb(gSolid, splitPolylineAtTileDiag(hi, [[tx, ty + 0.94], [tx + 1, ty + 0.94]]), 0, 0.044, -0.01, 0.06, C.jerseyBase, C.jerseyCap);
      }
      if ((topo.orthoMask & 8) === 0) {
        emitSlopedCurb(gSolid, splitPolylineAtTileDiag(hi, [[tx + 0.06, ty], [tx + 0.06, ty + 1]]), 0, 0.044, -0.01, 0.06, C.jerseyBase, C.jerseyCap);
      }
      if ((topo.orthoMask & 2) === 0) {
        emitSlopedCurb(gSolid, splitPolylineAtTileDiag(hi, [[tx + 0.94, ty], [tx + 0.94, ty + 1]]), 0, 0.044, -0.01, 0.06, C.jerseyBase, C.jerseyCap);
      }
    } else if (!underRamp && isOrthoBend) {
      const bc = computeBendCurves(tx, ty, topo.orthoMask, spec.kRoad + 0.03, 6);
      emitSlopedCurb(gSolid, splitPolylineAtTileDiag(hi, bc.innerArc), 0, 0.044, -0.01, 0.055, C.jerseyBase, C.jerseyCap);
      emitSlopedCurb(gSolid, splitPolylineAtTileDiag(hi, bc.outerArc), 0, 0.044, -0.01, 0.055, C.jerseyBase, C.jerseyCap);
    }
    if (Boolean(straightAxis) && (tx + ty) % 2 === 0 && !underRamp && !topo.isBend) {
      emitStreetLamp(ctx, tx + 0.5, yMid + 0.048, ty + 0.5, 0.28, 'highway', straightAxis === 'EW' ? 0 : 1, straightAxis === 'EW' ? 1 : 0, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + 0.004, false, undefined, t.powered !== false);
    }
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
        emitZebraCrosswalk(gGround, hi, cxm, czm, ns ? 0 : 1, ns ? 1 : 0, hw, 0.0060, spec.medianHalfW > 0 ? spec.medianHalfW + 0.03 : 0);
      } else if (site.arm === 'N') emitZebraCrosswalk(gGround, hi, tx + 0.5, ty + inset, 0, -1, hw);
      else if (site.arm === 'S') emitZebraCrosswalk(gGround, hi, tx + 0.5, ty + 1 - inset, 0, 1, hw);
      else if (site.arm === 'W') emitZebraCrosswalk(gGround, hi, tx + inset, ty + 0.5, -1, 0, hw);
      else if (site.arm === 'E') emitZebraCrosswalk(gGround, hi, tx + 1 - inset, ty + 0.5, 1, 0, hw);
    }
  }

  // 4. Shared Overlays (crossings, stops, subway, potholes)
  emitRoadOverlays(ctx, tx, ty, t, hi, topo.orthoMask, spec.kRoad, spec.sidewalkH);

  // Trim intersection arms so lane/curb overlays stop cleanly at corner returns (zero center X self-z-fighting)
  const outerArmStub = (pts: V3[], trim: number): V3[] | null => {
    if (pts.length < 2) return null;
    const p0 = pts[0];
    const p1 = pts[pts.length - 1];
    const dx = p1[0] - p0[0];
    const dz = p1[2] - p0[2];
    const len = Math.hypot(dx, dz);
    if (len <= trim + 0.04) return null;
    const frac = trim / len;
    const sx = p0[0] + dx * frac;
    const sz = p0[2] + dz * frac;
    return [[sx, yAt(sx, sz), sz], ...pts.filter((p) => Math.hypot(p[0] - p0[0], p[2] - p0[2]) > trim + 0.01)];
  };
  const armTrim = Math.min(0.32, spec.kRoad);

  // Shared lift separation when very narrow roads (< 0.22) could force overlay overlap
  const tightRoad = spec.kRoad < 0.22;
  const busLift = 0.0034;
  const busEdgeLift = tightRoad ? 0.0046 : 0.0034;
  const bikeLift = tightRoad ? 0.0058 : 0.0040;
  const bikeBufLift = tightRoad ? 0.0070 : 0.0040;
  const npCurbLift = tightRoad ? 0.0082 : 0.0048;
  const npAmberLift = tightRoad ? 0.0094 : 0.0052;

  // 4b. Dedicated Curbside Bus Lane Overlay (when `t.hasBusLane` is toggled without changing roadStyle)
  if (t.hasBusLane && style !== 'bus_lane' && style !== 'bus_tram' && style !== 'highway') {
    const busRed = rgb('#a83c30');
    const laneW = t.noStreetParking ? 0.076 : 0.088;
    const laneOff =
      t.noStreetParking && t.hasBikeLane
        ? Math.max(0.085, spec.kRoad - 0.166)
        : t.noStreetParking
          ? Math.max(0.085, spec.kRoad - 0.084)
          : t.hasBikeLane
            ? Math.max(0.085, spec.kRoad - 0.148)
            : Math.max(0.085, spec.kRoad - 0.055);
    const edgeOff = Math.max(0.02, laneOff - laneW * 0.5 - 0.007);
    if (isCurveRoad || topo.isBend) {
      emitConformingRibbon(gGround, hi, spline.centerline, laneW, busRed, busLift, laneOff, 0, false, spline.startTan, spline.endTan);
      emitConformingRibbon(gGround, hi, spline.centerline, laneW, busRed, busLift, -laneOff, 0, false, spline.startTan, spline.endTan);
      emitConformingRibbon(gGround, hi, spline.centerline, 0.011, C.white, busEdgeLift, edgeOff, 0, false, spline.startTan, spline.endTan);
      emitConformingRibbon(gGround, hi, spline.centerline, 0.011, C.white, busEdgeLift, -edgeOff, 0, false, spline.startTan, spline.endTan);
    } else if (fullStraightPts) {
      emitConformingRibbon(gGround, hi, fullStraightPts, laneW, busRed, busLift, laneOff);
      emitConformingRibbon(gGround, hi, fullStraightPts, laneW, busRed, busLift, -laneOff);
      emitConformingRibbon(gGround, hi, fullStraightPts, 0.011, C.white, busEdgeLift, edgeOff);
      emitConformingRibbon(gGround, hi, fullStraightPts, 0.011, C.white, busEdgeLift, -edgeOff);
    } else {
      for (const arm of spline.arms) {
        const stub = outerArmStub(arm.pts, armTrim);
        if (!stub) continue;
        emitConformingRibbon(gGround, hi, stub, laneW, busRed, busLift, laneOff);
        emitConformingRibbon(gGround, hi, stub, laneW, busRed, busLift, -laneOff);
      }
    }
  }

  // 4c. No Street Parking Curb Stripe (when `t.noStreetParking` is toggled without changing roadStyle)
  if (t.noStreetParking && style !== 'highway' && style !== 'dirt' && style !== 'bike_green') {
    const noParkCrimson = rgb('#df3f35');
    const noParkAmber = rgb('#f4c438');
    const curbW = 0.022;
    const amberW = 0.012;
    const curbOff = Math.max(0.08, spec.kRoad - 0.011);
    const innerOff = Math.max(0.055, spec.kRoad - 0.034);
    if (isCurveRoad || topo.isBend) {
      emitConformingRibbon(gGround, hi, spline.centerline, curbW, noParkCrimson, npCurbLift, curbOff, 0, false, spline.startTan, spline.endTan);
      emitConformingRibbon(gGround, hi, spline.centerline, curbW, noParkCrimson, npCurbLift, -curbOff, 0, false, spline.startTan, spline.endTan);
      emitConformingRibbon(gGround, hi, spline.centerline, amberW, noParkAmber, npAmberLift, innerOff, 0, false, spline.startTan, spline.endTan);
      emitConformingRibbon(gGround, hi, spline.centerline, amberW, noParkAmber, npAmberLift, -innerOff, 0, false, spline.startTan, spline.endTan);
    } else if (fullStraightPts) {
      emitConformingRibbon(gGround, hi, fullStraightPts, curbW, noParkCrimson, npCurbLift, curbOff);
      emitConformingRibbon(gGround, hi, fullStraightPts, curbW, noParkCrimson, npCurbLift, -curbOff);
      emitConformingRibbon(gGround, hi, fullStraightPts, amberW, noParkAmber, npAmberLift, innerOff);
      emitConformingRibbon(gGround, hi, fullStraightPts, amberW, noParkAmber, npAmberLift, -innerOff);
    } else {
      for (const arm of spline.arms) {
        const stub = outerArmStub(arm.pts, armTrim);
        if (!stub) continue;
        emitConformingRibbon(gGround, hi, stub, curbW, noParkCrimson, npCurbLift, curbOff);
        emitConformingRibbon(gGround, hi, stub, curbW, noParkCrimson, npCurbLift, -curbOff);
        emitConformingRibbon(gGround, hi, stub, amberW, noParkAmber, npAmberLift, innerOff);
        emitConformingRibbon(gGround, hi, stub, amberW, noParkAmber, npAmberLift, -innerOff);
      }
    }
  }

  // 4a. Protected Emerald-Green Cycleway Overlay (when `t.hasBikeLane` is painted onto a street without changing roadStyle)
  if (t.hasBikeLane && style !== 'bike_green' && style !== 'highway') {
    const emerald = rgb('#10b981');
    const laneW = t.noStreetParking ? 0.056 : 0.068;
    const laneOff = t.noStreetParking
      ? Math.max(0.08, spec.kRoad - 0.074)
      : Math.max(0.08, spec.kRoad - 0.052);
    const bufOff = Math.max(0.02, laneOff - laneW * 0.5 - 0.007);
    if (isCurveRoad || topo.isBend) {
      emitConformingRibbon(gGround, hi, spline.centerline, laneW, emerald, bikeLift, laneOff, 0, false, spline.startTan, spline.endTan);
      emitConformingRibbon(gGround, hi, spline.centerline, laneW, emerald, bikeLift, -laneOff, 0, false, spline.startTan, spline.endTan);
      emitConformingRibbon(gGround, hi, spline.centerline, 0.012, C.white, bikeBufLift, bufOff, 0, false, spline.startTan, spline.endTan);
      emitConformingRibbon(gGround, hi, spline.centerline, 0.012, C.white, bikeBufLift, -bufOff, 0, false, spline.startTan, spline.endTan);
    } else if (fullStraightPts) {
      emitConformingRibbon(gGround, hi, fullStraightPts, laneW, emerald, bikeLift, laneOff);
      emitConformingRibbon(gGround, hi, fullStraightPts, laneW, emerald, bikeLift, -laneOff);
      emitConformingRibbon(gGround, hi, fullStraightPts, 0.012, C.white, bikeBufLift, bufOff);
      emitConformingRibbon(gGround, hi, fullStraightPts, 0.012, C.white, bikeBufLift, -bufOff);
      if (bufOff >= 0.06) {
        const bollardR = t.hasBusLane && t.noStreetParking && spec.kRoad < 0.28 ? 0.007 : 0.008;
        nearOnly(gSolid, () => {
          for (const along of [0.24, 0.76]) {
            for (const side of [-1, 1]) {
              const bx = propNS ? tx + 0.5 + side * bufOff : tx + along;
              const bz = propNS ? ty + along : ty + 0.5 + side * bufOff;
              gSolid.cylinder(bx, yAt(bx, bz) + bikeLift, bz, bollardR, 0.042, emerald, 6);
            }
          }
        });
      }
    } else {
      for (const arm of spline.arms) {
        const stub = outerArmStub(arm.pts, armTrim);
        if (!stub) continue;
        emitConformingRibbon(gGround, hi, stub, laneW, emerald, bikeLift, laneOff);
        emitConformingRibbon(gGround, hi, stub, laneW, emerald, bikeLift, -laneOff);
      }
    }
  }

  // 4b. Intersection traffic signal poles (nearOnly metal) & yellow housings (nearOnly solid, zero static emissives)
  emitTrafficSignalPoles(ctx, tx, ty, hi.yAt);

  // 5. Non-highway grade-separated rail-over-road overpass span
  if (underRailOverpass) {
    emitRailOverpassSpan(ctx, tx, ty, t);
  }

  // 4c..4f. In-place road modifiers (independent of roadStyle; cleanly clear of intersections & crosswalks)
  if (
    !countryTrack &&
    (t.hasWideSidewalks || t.hasStreetTrees || t.hasSoundBarriers || t.heavyTrafficBan)
  ) {
    emitRoadModifiers(
      ctx,
      tx,
      ty,
      t,
      style,
      spec,
      topo,
      hi,
      spline,
      isCurveRoad,
      isTrueStraight,
      propNS,
      isOrthoBend,
      underOverhead,
      hasPropBlocker
    );
  }
}

/** Emits a sloped rectangular prism between two 3D base endpoints (horizontal thickness `thick`). */
function emitSlopedBarSpan(
  g: GeoBatch,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  yBotA: number,
  yTopA: number,
  yBotB: number,
  yTopB: number,
  thick: number,
  sideCol: RGB,
  topCol: RGB = sideCol,
  e = 0
): void {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return;
  const nx = (-dz / len) * thick * 0.5;
  const nz = (dx / len) * thick * 0.5;
  const aLBot: V3 = [ax + nx, yBotA, az + nz];
  const aRBot: V3 = [ax - nx, yBotA, az - nz];
  const aLTop: V3 = [ax + nx, yTopA, az + nz];
  const aRTop: V3 = [ax - nx, yTopA, az - nz];
  const bLBot: V3 = [bx + nx, yBotB, bz + nz];
  const bRBot: V3 = [bx - nx, yBotB, bz - nz];
  const bLTop: V3 = [bx + nx, yTopB, bz + nz];
  const bRTop: V3 = [bx - nx, yTopB, bz - nz];
  const darkSide = shade(sideCol, 0.9);
  g.quad(aRTop, aLTop, bLTop, bRTop, topCol, e);
  g.quad(aLBot, bLBot, bLTop, aLTop, sideCol, e);
  g.quad(bRBot, aRBot, aRTop, bRTop, darkSide, e);
  g.quad(aRBot, aRTop, aLTop, aLBot, darkSide, e);
  g.quad(bLBot, bLTop, bRTop, bRBot, darkSide, e);
}

/**
 * Emits a sleek acoustic sound barrier span: brushed-steel H-posts (#828d98),
 * bright concrete kick-wall (#cfd5db), glossy opaque cool glass upper pane (ctx.batches.glass, e=0),
 * and brushed-steel top rail (#8a95a0). Shared by surface roads and bridges.
 */
export function emitAcousticBarrierSpan(
  ctx: ChunkBuildContext,
  ax: number,
  az: number,
  yBaseA: number,
  bx: number,
  bz: number,
  yBaseB: number,
  withMidPost = true
): void {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 0.08) return;
  const ux = dx / len;
  const uz = dz / len;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gGlass = ctx.batches.glass;

  const postW = 0.022;
  const postH = 0.255;
  const kickTop = 0.084;
  const glassBot = 0.086;
  const glassTop = 0.241;
  const railBot = 0.243;
  const railTop = 0.255;

  const stations: number[] = withMidPost && len >= 0.56 ? [0, 0.5, 1] : [0, 1];
  const rotY = Math.atan2(ux, uz);
  for (const s of stations) {
    const px = ax + dx * s;
    const pz = az + dz * s;
    const py = yBaseA + (yBaseB - yBaseA) * s;
    gMetal.box(px, py - 0.004, pz, postW, postH + 0.004, postW, C.modSteel, {
      top: C.modSteelLight,
      rotY,
      noBottom: true,
    });
  }

  const gap = postW * 0.5 + 0.002;
  for (let i = 0; i < stations.length - 1; i++) {
    const s0 = stations[i];
    const s1 = stations[i + 1];
    const segLen = (s1 - s0) * len;
    if (segLen <= gap * 2 + 0.02) continue;
    const d0 = s0 * len + gap;
    const d1 = s1 * len - gap;
    const u0 = d0 / len;
    const u1 = d1 / len;
    const x0 = ax + ux * d0;
    const z0 = az + uz * d0;
    const x1 = ax + ux * d1;
    const z1 = az + uz * d1;
    const y0 = yBaseA + (yBaseB - yBaseA) * u0;
    const y1 = yBaseA + (yBaseB - yBaseA) * u1;

    // Bright concrete kick-wall (#cfd5db >= 0.22 lin lum)
    emitSlopedBarSpan(gSolid, x0, z0, x1, z1, y0 - 0.004, y0 + kickTop, y1 - 0.004, y1 + kickTop, 0.016, C.modConcrete, C.modConcreteCap);
    // Cool glossy opaque acoustic glass upper panel (e = 0, zero baked daytime yellow)
    emitSlopedBarSpan(gGlass, x0, z0, x1, z1, y0 + glassBot, y0 + glassTop, y1 + glassBot, y1 + glassTop, 0.009, C.modAcousticGlass, C.modAcousticGlass, 0);
    // Brushed-steel top rail (#8a95a0 >= 0.22 lin lum)
    emitSlopedBarSpan(gMetal, x0, z0, x1, z1, y0 + railBot, y0 + railTop, y1 + railBot, y1 + railTop, 0.016, C.modSteelLight, C.modConcreteCap);
  }
}

/** Emits a vertical oriented octagonal disc centered at (cx, cy, cz) facing unit (fx, fz). */
function emitVerticalOctDisc(
  g: GeoBatch,
  cx: number,
  cy: number,
  cz: number,
  fx: number,
  fz: number,
  radius: number,
  halfThick: number,
  col: RGB
): void {
  const fl = Math.hypot(fx, fz) || 1;
  const nx = fx / fl;
  const nz = fz / fl;
  const ux = -nz;
  const uz = nx;
  const segs = 8;
  const frontC: V3 = [cx + nx * halfThick, cy, cz + nz * halfThick];
  const backC: V3 = [cx - nx * halfThick, cy, cz - nz * halfThick];
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2 + Math.PI / segs;
    const a1 = ((i + 1) / segs) * Math.PI * 2 + Math.PI / segs;
    const c0 = Math.cos(a0) * radius;
    const s0 = Math.sin(a0) * radius;
    const c1 = Math.cos(a1) * radius;
    const s1 = Math.sin(a1) * radius;
    const f0: V3 = [frontC[0] + ux * c0, frontC[1] + s0, frontC[2] + uz * c0];
    const f1: V3 = [frontC[0] + ux * c1, frontC[1] + s1, frontC[2] + uz * c1];
    const b0: V3 = [backC[0] + ux * c0, backC[1] + s0, backC[2] + uz * c0];
    const b1: V3 = [backC[0] + ux * c1, backC[1] + s1, backC[2] + uz * c1];
    g.tri(frontC, f0, f1, col);
    g.tri(backC, b1, b0, shade(col, 0.92));
    g.quad(f0, b0, b1, f1, shade(col, 0.88));
  }
}

/** Emits a vertical oriented octagonal prohibit ring at offset `faceOff` along both front & back sign faces. */
function emitVerticalOctRingBothSides(
  g: GeoBatch,
  cx: number,
  cy: number,
  cz: number,
  fx: number,
  fz: number,
  rIn: number,
  rOut: number,
  faceOff: number,
  col: RGB
): void {
  const fl = Math.hypot(fx, fz) || 1;
  const nx = fx / fl;
  const nz = fz / fl;
  const ux = -nz;
  const uz = nx;
  const segs = 8;
  for (const sgn of [1, -1] as const) {
    const ox = cx + nx * faceOff * sgn;
    const oz = cz + nz * faceOff * sgn;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2 + Math.PI / segs;
      const a1 = ((i + 1) / segs) * Math.PI * 2 + Math.PI / segs;
      const c0 = Math.cos(a0);
      const s0 = Math.sin(a0);
      const c1 = Math.cos(a1);
      const s1 = Math.sin(a1);
      const i0: V3 = [ox + ux * c0 * rIn, cy + s0 * rIn, oz + uz * c0 * rIn];
      const o0: V3 = [ox + ux * c0 * rOut, cy + s0 * rOut, oz + uz * c0 * rOut];
      const o1: V3 = [ox + ux * c1 * rOut, cy + s1 * rOut, oz + uz * c1 * rOut];
      const i1: V3 = [ox + ux * c1 * rIn, cy + s1 * rIn, oz + uz * c1 * rIn];
      if (sgn > 0) g.quad(i0, o0, o1, i1, col);
      else g.quad(i0, i1, o1, o0, col);
    }
  }
}

/** Emits an oriented vertical rectangle (thin plate facing `±(fx, fz)`) centered at (cx, cy, cz). */
function emitVerticalPlateBothSides(
  g: GeoBatch,
  cx: number,
  cy: number,
  cz: number,
  fx: number,
  fz: number,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  faceOff: number,
  col: RGB,
  rotRad = 0
): void {
  const fl = Math.hypot(fx, fz) || 1;
  const nx = fx / fl;
  const nz = fz / fl;
  const ux = -nz;
  const uz = nx;
  const cr = Math.cos(rotRad);
  const sr = Math.sin(rotRad);
  const pt = (u: number, v: number, sgn: number): V3 => {
    const ru = u * cr - v * sr;
    const rv = u * sr + v * cr;
    return [cx + nx * faceOff * sgn + ux * ru, cy + rv, cz + nz * faceOff * sgn + uz * ru];
  };
  g.quad(pt(u0, v0, 1), pt(u1, v0, 1), pt(u1, v1, 1), pt(u0, v1, 1), col);
  g.quad(pt(u0, v0, -1), pt(u0, v1, -1), pt(u1, v1, -1), pt(u1, v0, -1), col);
}

/**
 * Emits a compact regulatory "NO TRUCKS" curbside signpost:
 * thin brushed-steel pole + circular white sign face with red prohibit ring,
 * dark-slate truck silhouette bar, and red diagonal prohibit slash.
 * Shared by surface roads and bridges.
 */
export function emitNoTrucksSign(
  ctx: ChunkBuildContext,
  sx: number,
  baseY: number,
  sz: number,
  facingX: number,
  facingZ: number
): void {
  const gMetal = ctx.batches.metal;
  const gSolid = ctx.batches.solid;
  const poleH = 0.22;
  const signY = baseY + poleH;

  // Brushed-steel pole (#828d98 >= 0.22 lin lum)
  gMetal.box(sx, baseY - 0.002, sz, 0.011, poleH - 0.04, 0.011, C.modSteel, {
    top: C.modSteelLight,
    noBottom: true,
  });

  // White circular sign face (always visible silhouette)
  emitVerticalOctDisc(gSolid, sx, signY, sz, facingX, facingZ, 0.056, 0.0055, C.modSignWhite);
  // Crisp red outer prohibit ring (+2mm proud on both faces)
  emitVerticalOctRingBothSides(gSolid, sx, signY, sz, facingX, facingZ, 0.041, 0.055, 0.0076, C.modSignRed);

  // Readable close-up detail: dark-slate truck silhouette bar + red diagonal slash (staggered planes)
  nearOnly(gSolid, () => {
    // Cargo box (left) + cab (right)
    emitVerticalPlateBothSides(gSolid, sx, signY, sz, facingX, facingZ, -0.028, 0.010, -0.010, 0.016, 0.0094, C.modSignTruck);
    emitVerticalPlateBothSides(gSolid, sx, signY, sz, facingX, facingZ, 0.012, 0.028, -0.010, 0.006, 0.0094, C.modSignTruck);
    // Red diagonal prohibit slash across the truck silhouette (+1.8mm proud of truck)
    emitVerticalPlateBothSides(gSolid, sx, signY, sz, facingX, facingZ, -0.042, 0.042, -0.006, 0.006, 0.0112, C.modSignRed, -Math.PI * 0.25);
  });
}

function emitRoadModifiers(
  ctx: ChunkBuildContext,
  tx: number,
  ty: number,
  t: Tile,
  style: RoadStyle,
  spec: { kRoad: number; kCurb: number; hasSidewalk: boolean; sidewalkH: number; medianHalfW: number },
  topo: { orthoMask: number; diagMask: number; armCount: number; isBend: boolean },
  hi: TileHeightInfo,
  spline: { centerline: V3[]; startTan?: [number, number]; endTan?: [number, number] },
  isCurveRoad: boolean,
  isTrueStraight: boolean,
  propNS: boolean,
  isOrthoBend: boolean,
  underOverhead: boolean,
  hasPropBlocker: boolean
): void {
  const gSolid = ctx.batches.solid;
  const gGround = ctx.batches.ground;
  const gMetal = ctx.batches.metal;
  const yAt = hi.yAt;

  const baseEdgeH = spec.hasSidewalk ? spec.sidewalkH : style === 'highway' ? 0.012 : 0.002;
  const hasLaneOverlay = Boolean(t.hasBikeLane || t.hasBusLane || t.noStreetParking);
  const promOverhang = t.noStreetParking ? -0.004 : hasLaneOverlay ? 0.006 : Math.min(0.026, spec.kRoad * 0.085);
  const promTopH = baseEdgeH + 0.0068; // clears KERB_LIP_LIFT (0.0045) by 2.3 mm
  const activeEdgeH = t.hasWideSidewalks && (isTrueStraight || isCurveRoad) ? promTopH : baseEdgeH;

  // 4c. Widened limestone/concrete pedestrian promenade sidewalks (independent of roadStyle)
  if (t.hasWideSidewalks && topo.armCount < 3) {
    const outerInset = 0.006;
    const roadEdgeDist = Math.max(0.055, spec.kRoad - promOverhang);
    if (isTrueStraight) {
      const stripW = Math.max(0.04, 0.5 - outerInset - roadEdgeDist);
      for (const side of [-1, 1] as const) {
        const innerDist = roadEdgeDist;
        const outerDist = 0.5 - outerInset;
        const midDist = (innerDist + outerDist) * 0.5;
        const x0 = propNS ? tx + 0.5 + side * midDist : tx + 0.006;
        const x1 = propNS ? tx + 0.5 + side * midDist : tx + 0.994;
        const z0 = propNS ? ty + 0.006 : ty + 0.5 + side * midDist;
        const z1 = propNS ? ty + 0.994 : ty + 0.5 + side * midDist;
        emitSlopedBarSpan(
          gSolid,
          x0,
          z0,
          x1,
          z1,
          yAt(x0, z0) - 0.002,
          yAt(x0, z0) + promTopH,
          yAt(x1, z1) - 0.002,
          yAt(x1, z1) + promTopH,
          stripW,
          C.modLimestoneCurb,
          C.modLimestone
        );
        // Subtle bevel curb riser along the road-facing lip
        const curbOff = innerDist + 0.011;
        const cx0 = propNS ? tx + 0.5 + side * curbOff : tx + 0.006;
        const cx1 = propNS ? tx + 0.5 + side * curbOff : tx + 0.994;
        const cz0 = propNS ? ty + 0.006 : ty + 0.5 + side * curbOff;
        const cz1 = propNS ? ty + 0.994 : ty + 0.5 + side * curbOff;
        emitSlopedBarSpan(
          gSolid,
          cx0,
          cz0,
          cx1,
          cz1,
          yAt(cx0, cz0) + promTopH,
          yAt(cx0, cz0) + promTopH + 0.0032,
          yAt(cx1, cz1) + promTopH,
          yAt(cx1, cz1) + promTopH + 0.0032,
          0.02,
          C.modConcrete,
          C.modConcreteCap
        );
        // Close-up promenade bench & brushed-steel bollard accents on non-intersection spans
        if (!hasPropBlocker && style !== 'highway') {
          nearOnly(gSolid, () => {
            const propDist = Math.min(0.455, innerDist + stripW * 0.55);
            if (side === ((tx + ty) % 2 === 0 ? -1 : 1) && style !== 'bus_tram') {
              const bx = propNS ? tx + 0.5 + side * propDist : tx + 0.5;
              const bz = propNS ? ty + 0.5 : ty + 0.5 + side * propDist;
              emitSidewalkBench(gSolid, bx, yAt(bx, bz) + promTopH, bz, propNS);
            }
            for (const along of [0.38, 0.62]) {
              const lx = propNS ? tx + 0.5 + side * (innerDist + 0.018) : tx + along;
              const lz = propNS ? ty + along : ty + 0.5 + side * (innerDist + 0.018);
              gSolid.cylinder(lx, yAt(lx, lz) + promTopH + 0.0032, lz, 0.0075, 0.036, C.modSteel, 6);
            }
          });
        }
      }
    } else if (isCurveRoad && spline.centerline.length >= 2) {
      const stripW = Math.max(0.04, Math.min(0.20, 0.49 - roadEdgeDist));
      const midOff = roadEdgeDist + stripW * 0.5;
      emitConformingRibbon(gGround, hi, spline.centerline, stripW, C.modLimestone, promTopH, midOff, 0, false, spline.startTan, spline.endTan);
      emitConformingRibbon(gGround, hi, spline.centerline, stripW, C.modLimestone, promTopH, -midOff, 0, false, spline.startTan, spline.endTan);
      emitConformingRibbon(gGround, hi, spline.centerline, 0.02, C.modConcreteCap, promTopH + 0.0032, roadEdgeDist + 0.01, 0, false, spline.startTan, spline.endTan);
      emitConformingRibbon(gGround, hi, spline.centerline, 0.02, C.modConcreteCap, promTopH + 0.0032, -(roadEdgeDist + 0.01), 0, false, spline.startTan, spline.endTan);
    }
  }

  // 4d. Street trees in neat stone/earth tree grates (skipping 3-/4-way intersections & under overheads)
  if (t.hasStreetTrees && topo.armCount < 3 && !underOverhead && !t.hasRailCrossing && !t.hasSubwayStation) {
    const emitTreeInGrate = (px: number, pz: number, grateW: number, treeScale: number): void => {
      const gBase = yAt(px, pz) + activeEdgeH; // seated cleanly on sidewalk/promenade (no floating gap!)
      const gRimH = 0.011;
      gSolid.box(px, gBase, pz, grateW, gRimH, grateW, C.modGrateRim, { top: C.modConcrete });
      const soilW = grateW * 0.72;
      gSolid.box(px, gBase + gRimH, pz, soilW, 0.003, soilW, C.modGrateSoil, { noBottom: true });
      nearOnly(gMetal, () => {
        const barY = gBase + gRimH + 0.003;
        gMetal.box(px, barY, pz, grateW * 0.70, 0.0025, 0.007, C.modSteel, { noBottom: true });
        gMetal.box(px, barY + 0.0025, pz, 0.007, 0.0025, grateW * 0.70, C.modSteel, { noBottom: true });
      });
      emitSeasonalRoadTree(ctx, gSolid, px, gBase + gRimH + 0.003, pz, treeScale, C.leaf);
    };

    const availW = Math.max(0.055, 0.5 - spec.kRoad);
    if (isTrueStraight) {
      if (style === 'highway') {
        // Highway Jersey parapet fills [0.41..0.47]; skip grates when parapet/barrier fills margin
      } else {
        const grateW = Math.min(0.082, availW * 0.64);
        const edgeDist = Math.min(spec.kCurb - grateW * 0.5, Math.max(spec.kRoad + grateW * 0.5 + 0.010, 0.5 - availW * 0.50));
        const alongs: readonly number[] = hasPropBlocker ? [0.25] : [0.25, 0.75];
        for (const along of alongs) {
          for (const side of [-1, 1] as const) {
            const px = propNS ? tx + 0.5 + side * edgeDist : tx + along;
            const pz = propNS ? ty + along : ty + 0.5 + side * edgeDist;
            emitTreeInGrate(px, pz, grateW, 0.48);
          }
        }
      }
    } else if (isCurveRoad && spline.centerline.length >= 2) {
      const midPt = spline.centerline[Math.floor(spline.centerline.length / 2)];
      const prevPt = spline.centerline[Math.max(0, Math.floor(spline.centerline.length / 2) - 1)];
      const nextPt = spline.centerline[Math.min(spline.centerline.length - 1, Math.floor(spline.centerline.length / 2) + 1)];
      let dx = nextPt[0] - prevPt[0];
      let dz = nextPt[2] - prevPt[2];
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl;
      dz /= dl;
      const nx = -dz;
      const nz = dx;
      const grateW = Math.min(0.092, availW * 0.68);
      const off = Math.min(0.45 - grateW * 0.5, spec.kRoad + availW * 0.5);
      for (const side of [-1, 1] as const) {
        const px = Math.max(tx + 0.06, Math.min(tx + 0.94, midPt[0] + nx * side * off));
        const pz = Math.max(ty + 0.06, Math.min(ty + 0.94, midPt[2] + nz * side * off));
        emitTreeInGrate(px, pz, grateW, 0.46);
      }
    } else if (isOrthoBend) {
      // Single neat street tree tucked safely on the outer corner apron of a 90° bend
      const bc = computeBendCurves(tx, ty, topo.orthoMask, spec.kRoad, 4);
      const px = bc.outerCorner[0] + bc.sx * 0.14;
      const pz = bc.outerCorner[1] + bc.sz * 0.14;
      emitTreeInGrate(px, pz, 0.095, 0.48);
    }
  }

  // 4e. Acoustic sound barriers along outer road/highway edges (grounded skirt, no median doubling, seamless runs)
  if (t.hasSoundBarriers && topo.armCount < 3) {
    // Ground skirt down past bare grass when barEdgeDist sits outside kCurb without wide sidewalks
    const barBaseOff = t.hasWideSidewalks ? activeEdgeH : -0.008;
    const barEdgeDist = 0.484; // 0.016 inside tile border -> clears highway Jersey parapet, trees, lamps & cars
    if (isTrueStraight) {
      const prevRunT = propNS ? ctx.tiles[ty - 1]?.[tx] : ctx.tiles[ty]?.[tx - 1];
      const nextRunT = propNS ? ctx.tiles[ty + 1]?.[tx] : ctx.tiles[ty]?.[tx + 1];
      const a0 = prevRunT?.hasSoundBarriers ? 0.0 : 0.024;
      const a1 = nextRunT?.hasSoundBarriers ? 1.0 : 0.976;
      for (const side of [-1, 1] as const) {
        // Skip interior median barrier when adjacent tile is a flush parallel road with sound barriers
        const latT = propNS ? ctx.tiles[ty]?.[tx + side] : ctx.tiles[ty + side]?.[tx];
        if (latT && latT.structure === 'road' && latT.hasSoundBarriers) continue;
        const x0 = propNS ? tx + 0.5 + side * barEdgeDist : tx + a0;
        const x1 = propNS ? tx + 0.5 + side * barEdgeDist : tx + a1;
        const z0 = propNS ? ty + a0 : ty + 0.5 + side * barEdgeDist;
        const z1 = propNS ? ty + a1 : ty + 0.5 + side * barEdgeDist;
        emitAcousticBarrierSpan(
          ctx,
          x0,
          z0,
          yAt(x0, z0) + barBaseOff,
          x1,
          z1,
          yAt(x1, z1) + barBaseOff,
          true
        );
      }
    } else if (isCurveRoad && spline.centerline.length >= 2) {
      const off = Math.min(0.478, spec.kRoad + 0.072);
      const pts = spline.centerline;
      const n = pts.length;
      for (const side of [-1, 1] as const) {
        const p0 = pts[0];
        const p1 = pts[n - 1];
        const t0 = spline.startTan ?? [pts[1][0] - p0[0], pts[1][2] - p0[2]];
        const t1 = spline.endTan ?? [p1[0] - pts[n - 2][0], p1[2] - pts[n - 2][2]];
        const l0 = Math.hypot(t0[0], t0[1]) || 1;
        const l1 = Math.hypot(t1[0], t1[1]) || 1;
        const ax = Math.max(tx + 0.02, Math.min(tx + 0.98, p0[0] + (-t0[1] / l0) * side * off));
        const az = Math.max(ty + 0.02, Math.min(ty + 0.98, p0[2] + (t0[0] / l0) * side * off));
        const bx = Math.max(tx + 0.02, Math.min(tx + 0.98, p1[0] + (-t1[1] / l1) * side * off));
        const bz = Math.max(ty + 0.02, Math.min(ty + 0.98, p1[2] + (t1[0] / l1) * side * off));
        emitAcousticBarrierSpan(ctx, ax, az, yAt(ax, az) + barBaseOff, bx, bz, yAt(bx, bz) + barBaseOff, true);
      }
    } else if (isOrthoBend) {
      // Only line the two non-connected outer border edges so cars turning the bend never clip barriers
      const eOff = 0.016;
      if ((topo.orthoMask & 1) === 0) {
        emitAcousticBarrierSpan(ctx, tx + 0.03, ty + eOff, yAt(tx + 0.03, ty + eOff) + barBaseOff, tx + 0.97, ty + eOff, yAt(tx + 0.97, ty + eOff) + barBaseOff, true);
      }
      if ((topo.orthoMask & 4) === 0) {
        emitAcousticBarrierSpan(ctx, tx + 0.03, ty + 1 - eOff, yAt(tx + 0.03, ty + 1 - eOff) + barBaseOff, tx + 0.97, ty + 1 - eOff, yAt(tx + 0.97, ty + 1 - eOff) + barBaseOff, true);
      }
      if ((topo.orthoMask & 8) === 0) {
        emitAcousticBarrierSpan(ctx, tx + eOff, ty + 0.03, yAt(tx + eOff, ty + 0.03) + barBaseOff, tx + eOff, ty + 0.97, yAt(tx + eOff, ty + 0.97) + barBaseOff, true);
      }
      if ((topo.orthoMask & 2) === 0) {
        emitAcousticBarrierSpan(ctx, tx + 1 - eOff, ty + 0.03, yAt(tx + 1 - eOff, ty + 0.03) + barBaseOff, tx + 1 - eOff, ty + 0.97, yAt(tx + 1 - eOff, ty + 0.97) + barBaseOff, true);
      }
    }
  }

  // 4f. Heavy Traffic / Truck Ban regulatory signpost & far-readable red-white curb marker strip
  if (t.heavyTrafficBan && !t.hasSubwayStation) {
    if (isTrueStraight) {
      // Subtle red-white curb marker strip (visible even at far zoom; skip on highway where Jersey parapet buries it)
      if (style !== 'highway') {
        const stripLift = t.hasWideSidewalks ? promTopH + 0.0040 : baseEdgeH + 0.0062;
        const stripDist = Math.min(0.455, spec.kRoad + 0.028);
        for (const side of [-1, 1] as const) {
          const segs: ReadonlyArray<[number, number, RGB]> = [
            [0.32, 0.44, C.modSignRed],
            [0.44, 0.56, C.modSignWhite],
            [0.56, 0.68, C.modSignRed],
          ];
          for (const [a0, a1, col] of segs) {
            const sx0 = propNS ? tx + 0.5 + side * stripDist : tx + a0;
            const sx1 = propNS ? tx + 0.5 + side * stripDist : tx + a1;
            const sz0 = propNS ? ty + a0 : ty + 0.5 + side * stripDist;
            const sz1 = propNS ? ty + a1 : ty + 0.5 + side * stripDist;
            emitConformingRibbon(gGround, hi, [[sx0, 0, sz0], [sx1, 0, sz1]], 0.018, col, stripLift);
          }
        }
      }
      // Curbside "NO TRUCKS" signpost at mid-span (0.50) clear of street tree canopies at 0.25/0.75 & opposite promenade bench
      if ((tx + ty) % 2 === 0 || topo.armCount === 1) {
        const benchSide = (tx + ty) % 2 === 0 ? -1 : 1;
        const signSide = t.hasWideSidewalks ? -benchSide : benchSide;
        const signOff = Math.min(0.452, spec.kRoad + (t.hasWideSidewalks ? 0.036 : 0.048));
        const signX = propNS ? tx + 0.5 + signSide * signOff : tx + 0.50;
        const signZ = propNS ? ty + 0.50 : ty + 0.5 + signSide * signOff;
        const signBaseY = yAt(signX, signZ) + (style === 'highway' ? Math.max(activeEdgeH, 0.044) : activeEdgeH);
        emitNoTrucksSign(ctx, signX, signBaseY, signZ, propNS ? 0 : 1, propNS ? 1 : 0);
      }
    } else if (isCurveRoad && spline.centerline.length >= 2) {
      const p0 = spline.centerline[Math.floor(spline.centerline.length * 0.25)];
      const p1 = spline.centerline[Math.floor(spline.centerline.length * 0.75)];
      let dx = p1[0] - p0[0];
      let dz = p1[2] - p0[2];
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl;
      dz /= dl;
      const signOff = Math.min(0.448, spec.kRoad + 0.048);
      const signX = Math.max(tx + 0.08, Math.min(tx + 0.92, p0[0] + -dz * signOff));
      const signZ = Math.max(ty + 0.08, Math.min(ty + 0.92, p0[2] + dx * signOff));
      emitNoTrucksSign(ctx, signX, yAt(signX, signZ) + activeEdgeH, signZ, dx, dz);
    }
  }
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
  gGround.quad([tx, baseY, ty], [tx, baseY, ty + 1], [tx + 1, baseY, ty + 1], [tx + 1, baseY, ty], sidewalkTone(tx, ty));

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
    emitSeasonalRoadTree(ctx, gSolid, txTree, baseY + 0.016, tzTree, 0.54, C.leaf);
  }

  // Road wear: the asphalt approach stubs and rotary ring are carriageway; the apron, islands, zebras and lane dashes
  // are emitted outside the tinted ranges and stay crisp. The ring is always drawn as plain asphalt, whatever road style
  // the tile remembers, so it wears like asphalt. No junction stain: nothing here is within 0.2 tile of the centre.
  const wearAmp = roadWearAmpFor('street');

  // Approach stubs & zebra crosswalks on N/E/S/W
  const approachStub = 0.24;
  const stubWearFrom = gGround.vertexCount;
  gGround.box(cx, baseY + 0.001, ty + approachStub * 0.5, 0.44, 0.002, approachStub, C.asphaltDark, { noBottom: true });
  gGround.box(cx, baseY + 0.001, ty + 1 - approachStub * 0.5, 0.44, 0.002, approachStub, C.asphaltDark, { noBottom: true });
  gGround.box(tx + approachStub * 0.5, baseY + 0.001, cz, approachStub, 0.002, 0.44, C.asphaltDark, { noBottom: true });
  gGround.box(tx + 1 - approachStub * 0.5, baseY + 0.001, cz, approachStub, 0.002, 0.44, C.asphaltDark, { noBottom: true });
  applyRoadWear(gGround, stubWearFrom, wearAmp, null);

  const hi = makeTileHeightInfo(ctx.mesh, ctx.tiles, tx, ty);
  for (const site of crosswalkSitesAtTile(ctx.tiles, tx, ty)) {
    if (site.arm === 'N') emitZebraCrosswalk(gGround, hi, cx, ty + 0.075, 0, -1, 0.20, 0.0038);
    else if (site.arm === 'S') emitZebraCrosswalk(gGround, hi, cx, ty + 0.925, 0, 1, 0.20, 0.0038);
    else if (site.arm === 'W') emitZebraCrosswalk(gGround, hi, tx + 0.075, cz, -1, 0, 0.20, 0.0038);
    else if (site.arm === 'E') emitZebraCrosswalk(gGround, hi, tx + 0.925, cz, 1, 0, 0.20, 0.0038);
  }

  // Circular asphalt rotary ring + dashed lane circle
  const ringWearFrom = gGround.vertexCount;
  emitRing(gGround, cx, baseY + 0.002, cz, 0.205, 0.425, 20, C.asphaltDark);
  applyRoadWear(gGround, ringWearFrom, wearAmp, null);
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
  emitDisc(gGlass, cx, baseY + 0.056, cz, 0.09, 12, C.fountainWater, t.powered !== false ? 2.25 : 0);
  gSolid.cylinder(cx, baseY + 0.05, cz, 0.028, 0.06, C.stone, 8);
  gSolid.cylinder(cx, baseY + 0.105, cz, 0.055, 0.02, C.stone, 10);
  gSolid.cylinder(cx, baseY + 0.125, cz, 0.012, 0.04, C.fountainWater);
  // Glowing finial orb: warm electric when powered, soft oil lantern on unpowered cobble roundabouts, dark otherwise
  if (t.powered !== false) {
    gEmis.box(cx, baseY + 0.165, cz, 0.022, 0.022, 0.022, C.warmLamp, { e: 2.75 });
  } else if ((t.roadStyle ?? 'cobble') === 'cobble') {
    gEmis.box(cx, baseY + 0.165, cz, 0.022, 0.022, 0.022, C.oilLamp, { e: 2.48 });
  } else {
    gSolid.box(cx, baseY + 0.165, cz, 0.022, 0.022, 0.022, C.unlitBulb);
  }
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

  // Full concrete toll plaza apron + asphalt lanes. Road wear tints the asphalt apron only (always drawn as plain
  // asphalt, whatever road style the tile remembers); the island, booths, barriers and canopy are emitted after it.
  const wearFrom = gGround.vertexCount;
  gGround.quad([tx, baseY, ty], [tx, baseY, ty + 1], [tx + 1, baseY, ty + 1], [tx + 1, baseY, ty], C.asphaltDark);
  applyRoadWear(gGround, wearFrom, roadWearAmpFor('street'), null);
  gGround.box(cx, baseY + 0.002, cz, isNS ? 0.94 : 0.24, 0.004, isNS ? 0.24 : 0.94, sidewalkTone(tx, ty), { noBottom: true });

  // Toll booths (2 booths flanking center/outer islands)
  for (const off of [-0.28, 0, 0.28]) {
    const bx = cx + (isNS ? off : 0);
    const bz = cz + (isNS ? 0 : off);
    gSolid.box(bx, baseY + 0.004, bz, 0.08, 0.022, 0.14, C.jerseyCap, { rotY });
    if (off !== 0) {
      gSolid.box(bx, baseY + 0.026, bz, 0.065, 0.095, 0.11, C.boothWhite, { rotY });
      gGlass.box(bx, baseY + 0.065, bz, 0.068, 0.04, 0.07, C.glassTint, { rotY, e: t.powered !== false ? 2.35 : 0 });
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

  // Glowing green toll status beacons (electric: off when unpowered)
  if (t.powered !== false) {
    gEmis.box(cx + (isNS ? -0.14 : 0), baseY + 0.205, cz + (isNS ? 0 : -0.14), 0.032, 0.032, 0.032, C.greenBeacon, { e: 2.65 });
    gEmis.box(cx + (isNS ? 0.14 : 0), baseY + 0.205, cz + (isNS ? 0 : 0.14), 0.032, 0.032, 0.032, C.greenBeacon, { e: 2.65 });
  } else {
    gSolid.box(cx + (isNS ? -0.14 : 0), baseY + 0.205, cz + (isNS ? 0 : -0.14), 0.032, 0.032, 0.032, C.unlitBulb);
    gSolid.box(cx + (isNS ? 0.14 : 0), baseY + 0.205, cz + (isNS ? 0 : 0.14), 0.032, 0.032, 0.032, C.unlitBulb);
  }

  emitTrafficSignalPoles(ctx, tx, ty, () => baseY);
}

export function emitPedestrianStreetTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { mesh, tiles } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gEmis = ctx.batches.emissive;
  const hi = makeTileHeightInfo(mesh, tiles, tx, ty);
  const yAt = hi.yAt;
  const pStyle = t.plazaStyle ?? 'cobble_plaza';
  const powered = t.powered !== false && t.missingUtility !== 'power';

  // Mosaic plaza pavers (4x4 checkerboard pattern, conforming across sloped diagonal creases)
  const paverCols =
    pStyle === 'night_market_street'
      ? [rgb('#6c615a'), rgb('#837062'), rgb('#9a644e')]
      : pStyle === 'cafe_promenade'
        ? [rgb('#cdb695'), rgb('#dac8aa'), rgb('#b89577')]
        : [C.paverA, C.paverB, C.paverC];
  const N = 4;
  const wearFrom = gGround.vertexCount;
  for (let pz = 0; pz < N; pz++) {
    for (let px = 0; px < N; px++) {
      const x0 = tx + px / N;
      const x1 = tx + (px + 1) / N;
      const z0 = ty + pz / N;
      const z1 = ty + (pz + 1) / N;
      const col = paverCols[(px + pz + tx + ty) % paverCols.length];
      emitConformingQuad(gGround, hi, x0, z0, x1, z1, 0, col);
    }
  }
  // Road wear on the pavers only (bollards, stalls and overlays come after): paved stone wears like cobble, half strength
  applyRoadWear(gGround, wearFrom, roadWearAmpFor('cobble'), null);

  // Car-free cast-iron bollards along edges bordering driveable roads (never blocking adjacent pedestrian plazas)
  const isDriveableAdj = (nx: number, ny: number): boolean => {
    const nt = tiles[ny]?.[nx];
    if (!nt) return false;
    return (
      nt.structure === 'road' ||
      nt.structure === 'roundabout' ||
      nt.structure === 'bridge' ||
      nt.structure === 'toll_booth'
    );
  };
  const emitBollardPlinth = (bx: number, bz: number): void => {
    const by = yAt(bx, bz);
    gSolid.box(bx, by, bz, 0.036, 0.01, 0.036, C.stone);
  };
  const emitBollardPost = (bx: number, bz: number): void => {
    const by = yAt(bx, bz);
    gMetal.cylinder(bx, by + 0.01, bz, 0.012, 0.048, C.iron, 5);
    gMetal.box(bx, by + 0.058, bz, 0.022, 0.008, 0.022, rgb('#c9a24d'));
  };
  const offsets = [0.22, 0.5, 0.78];
  const nDrv = isDriveableAdj(tx, ty - 1);
  const sDrv = isDriveableAdj(tx, ty + 1);
  const wDrv = isDriveableAdj(tx - 1, ty);
  const eDrv = isDriveableAdj(tx + 1, ty);
  const emitSide = (fn: (bx: number, bz: number) => void): void => {
    if (nDrv) for (const ox of offsets) fn(tx + ox, ty + 0.075);
    if (sDrv) for (const ox of offsets) fn(tx + ox, ty + 0.925);
    if (wDrv) for (const oz of offsets) fn(tx + 0.075, ty + oz);
    if (eDrv) for (const oz of offsets) fn(tx + 0.925, ty + oz);
  };
  nearOnly(gSolid, () => emitSide(emitBollardPlinth));
  nearOnly(gMetal, () => emitSide(emitBollardPost));

  if (pStyle === 'night_market_street') {
    // Flanking colorful night-market vendor stalls (leaving central walkway clear)
    const stallColors: readonly RGB[] = [
      rgb('#d94632'),
      rgb('#ea8c1e'),
      rgb('#0ea5a4'),
      rgb('#d946ef'),
      rgb('#eab308'),
    ];
    const hasStopOrSubway = Boolean(t.hasSubwayStation || t.hasBusStop || t.manualStopKind);
    if (!hasStopOrSubway) {
      const stalls: ReadonlyArray<readonly [number, number, number]> = [
        [tx + 0.21, ty + 0.24, 0],
        [tx + 0.79, ty + 0.76, 1],
      ];
      for (const [sx, sz, sIdx] of stalls) {
        const sy = yAt(sx, sz);
        const roofCol = stallColors[(tx + ty * 3 + sIdx * 2) % stallColors.length];
        // Wooden vendor counter & dark framing posts
        gSolid.box(sx, sy, sz, 0.2, 0.055, 0.14, rgb('#6e4a2e'), { top: rgb('#a37952') });
        for (const px of [-0.085, 0.085]) {
          for (const pz of [-0.055, 0.055]) {
            gMetal.box(sx + px, sy + 0.055, sz + pz, 0.014, 0.1, 0.014, C.iron);
          }
        }
        // Bright market canopy + night menu lantern strip
        gSolid.box(sx, sy + 0.155, sz, 0.24, 0.022, 0.18, roofCol, { top: shade(roofCol, 1.1) });
        if (powered) {
          gEmis.box(sx, sy + 0.115, sz, 0.16, 0.018, 0.11, rgb('#ffdf8a'), { e: 2.65 });
        }
      }
    }

    // Overhead catenary string-light poles & glowing festive lanterns spanning diagonally across street
    const ax = tx + 0.14;
    const az = ty + 0.14;
    const bx = tx + 0.86;
    const bz = ty + 0.86;
    const ay = yAt(ax, az);
    const by = yAt(bx, bz);
    gMetal.cylinder(ax, ay, az, 0.012, 0.3, C.iron, 6);
    gMetal.cylinder(bx, by, bz, 0.012, 0.3, C.iron, 6);

    const spanTopA = ay + 0.285;
    const spanTopB = by + 0.285;
    const mx = (ax + bx) * 0.5;
    const mz = (az + bz) * 0.5;
    const my = (spanTopA + spanTopB) * 0.5 - 0.032;
    gMetal.box(mx, my + 0.01, mz, 0.01, 0.008, Math.hypot(bx - ax, bz - az), C.iron);
    const lanternPalette: readonly RGB[] = [rgb('#ff5938'), rgb('#ffbe3b'), rgb('#ffe999')];
    for (let k = 0; k < 5; k++) {
      const f = (k + 0.5) / 5;
      const lx = ax + (bx - ax) * f;
      const lz = az + (bz - az) * f;
      const sag = 4 * f * (1 - f) * 0.042;
      const ly = spanTopA + (spanTopB - spanTopA) * f - sag - 0.016;
      const lCol = lanternPalette[(k + tx + ty) % lanternPalette.length];
      if (powered) {
        gEmis.box(lx, ly, lz, 0.03, 0.036, 0.03, lCol, { e: 2.68 });
      } else {
        gSolid.box(lx, ly, lz, 0.03, 0.036, 0.03, shade(lCol, 0.55));
      }
    }
    emitBench(gSolid, tx + 0.24, yAt(tx + 0.24, ty + 0.78), ty + 0.78, 0);
  } else if (pStyle === 'cafe_promenade') {
    // Twin café umbrella patio clusters, terracotta planters, and overhead warm fairy lights
    if ((tx + ty) % 2 === 0) {
      const px = tx + 0.22;
      const pz = ty + 0.22;
      const py = yAt(px, pz);
      gSolid.box(px, py, pz, 0.14, 0.032, 0.14, C.stone, { top: C.medianGrass });
      emitSeasonalRoadTree(ctx, gSolid, px, py + 0.032, pz, 0.48, C.leaf);
    }
    const patios: ReadonlyArray<readonly [number, number, RGB]> = [
      [tx + 0.72, ty + 0.28, C.umbrellaRed],
      [tx + 0.72, ty + 0.72, C.umbrellaBlue],
    ];
    for (const [ux, uz, uCol] of patios) {
      const uy = yAt(ux, uz);
      gMetal.cylinder(ux, uy, uz, 0.009, 0.14, C.iron, 5);
      gSolid.dome(ux, uy + 0.11, uz, 0.098, uCol, 8, 2, 0.55);
      emitSidewalkCafeSet(gSolid, gMetal, ux, uy - 0.002, uz);
    }
    if (!t.hasSubwayStation && !t.hasBusStop && !t.manualStopKind) {
      emitSidewalkPlanter(gSolid, tx + 0.24, yAt(tx + 0.24, ty + 0.52) - 0.002, ty + 0.52, 0.09, 0.055);
    }
    emitBench(gSolid, tx + 0.25, yAt(tx + 0.25, ty + 0.78), ty + 0.78, 0);
    // Warm overhead fairy-light bulbs
    for (const [px, pz] of [
      [tx + 0.15, ty + 0.85],
      [tx + 0.85, ty + 0.15],
    ] as const) {
      const py = yAt(px, pz);
      gMetal.cylinder(px, py, pz, 0.01, 0.24, C.iron, 5);
    }
    for (let k = 0; k < 4; k++) {
      const f = (k + 0.5) / 4;
      const fx = tx + 0.15 + 0.7 * f;
      const fz = ty + 0.85 - 0.7 * f;
      const fy = yAt(fx, fz) + 0.23 - 4 * f * (1 - f) * 0.03;
      if (powered) {
        gEmis.box(fx, fy, fz, 0.02, 0.02, 0.02, rgb('#ffe99a'), { e: 2.62 });
      }
    }
  } else {
    // Classic Cobblestone Plaza: Planter box + tree on alternating tiles
    if ((tx + ty) % 2 === 0) {
      const px = tx + 0.24, pz = ty + 0.24;
      const py = yAt(px, pz);
      gSolid.box(px, py, pz, 0.16, 0.03, 0.16, C.stone, { top: C.medianGrass });
      emitSeasonalRoadTree(ctx, gSolid, px, py + 0.03, pz, 0.52, C.leaf);
    }
    // Café umbrella + bistro table & stools
    if (hash01(tx, ty, 33) > 0.35) {
      const ux = tx + 0.72, uz = ty + 0.68;
      const uy = yAt(ux, uz);
      gMetal.cylinder(ux, uy, uz, 0.009, 0.14, C.iron, 5);
      gSolid.dome(ux, uy + 0.11, uz, 0.095, (tx + ty) % 2 === 0 ? C.umbrellaRed : C.umbrellaBlue, 8, 2, 0.55);
      emitSidewalkCafeSet(gSolid, gMetal, ux, uy - 0.002, uz);
    }
    // Odd-tile market stall / flower planter / bike rack (clear of tree at even tiles, lamp at 0.82/0.18, subway at 0.87/0.13)
    if ((tx + ty) % 2 === 1 && !t.hasSubwayStation && !t.hasBusStop && !t.manualStopKind) {
      const px = tx + 0.26, pz = ty + 0.26;
      const py = yAt(px, pz) - 0.002;
      const hp = hash01(tx, ty, 331);
      if (hp < 0.4) emitSidewalkPlanter(gSolid, px, py, pz, 0.08, 0.05);
      else if (hp < 0.75) emitSidewalkKioskOrMailbox(gSolid, px, py, pz, true, false);
      else emitSidewalkBikeRack(gMetal, px, py, pz, false);
    }
    // Bench & warm pedestrian streetlamp
    emitBench(gSolid, tx + 0.25, yAt(tx + 0.25, ty + 0.76), ty + 0.76, 0);
  }

  // Warm pedestrian globe streetlamp on all styles
  emitStreetLamp(ctx, tx + 0.82, yAt(tx + 0.82, ty + 0.18), ty + 0.18, 0.20, 'vintage', 0, 0, (px, pz) => surfaceRoadYAt(mesh, tiles, px, pz) + 0.002, false, undefined, powered);

  emitRoadOverlays(ctx, tx, ty, t, hi, 0, 0.35, 0);
}

export function emitCanalTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles } = ctx;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gGlass = ctx.batches.glass;
  const gEmis = ctx.batches.emissive;

  const topo = computeRoadTileTopology(tiles, tx, ty);
  const m = topo.canalMask; // N=1, E=2, S=4, W=8
  const baseY = tileBaseY(t);
  const wallTop = baseY + 0.058;
  const wallBot = Math.min(WATER_Y - 0.15, baseY - 0.15);
  const rimW = 0.132;
  const isVenetian = t.canalStyle === 'venetian' || (!t.canalStyle && t.structureEra <= 2);
  const wallCol = isVenetian ? rgb('#a58b74') : C.canalStone;
  const copingCol = isVenetian ? rgb('#e6dcc9') : C.canalCoping;

  // Recessed visible canal water surface above land quad when elevation >= 1
  if (t.elevation > 0) {
    const wy = baseY + 0.016;
    gGlass.quad([tx, wy, ty], [tx, wy, ty + 1], [tx + 1, wy, ty + 1], [tx + 1, wy, ty], C.canalWater, 2.08);
  }

  // Retaining walls & dressed ashlar coping only on non-water-connected edges
  const emitBankWall = (cx: number, cz: number, sx: number, sz: number): void => {
    const h = wallTop - wallBot;
    gSolid.box(cx, wallBot, cz, sx, h, sz, wallCol, { top: copingCol });
    // Coping lip slightly wider and stepped cleanly above wallTop
    gSolid.box(cx, wallTop - 0.016, cz, sx + 0.022, 0.02, sz + 0.022, copingCol);
  };

  if ((m & 1) === 0) emitBankWall(tx + 0.5, ty + rimW * 0.5, 1.0, rimW);
  if ((m & 4) === 0) emitBankWall(tx + 0.5, ty + 1 - rimW * 0.5, 1.0, rimW);
  if ((m & 8) === 0) emitBankWall(tx + rimW * 0.5, ty + 0.5, rimW, 1.0);
  if ((m & 2) === 0) emitBankWall(tx + 1 - rimW * 0.5, ty + 0.5, rimW, 1.0);

  // Near-LOD wrought-iron waterside railings & Venetian pali da casada mooring poles
  nearOnly(gMetal, () => {
    const railH = 0.044;
    if ((m & 1) === 0) {
      gMetal.box(tx + 0.5, wallTop + railH, ty + 0.115, 0.9, 0.008, 0.008, C.iron);
      gMetal.box(tx + 0.18, wallTop, ty + 0.115, 0.01, railH, 0.01, C.iron);
      gMetal.box(tx + 0.82, wallTop, ty + 0.115, 0.01, railH, 0.01, C.iron);
    }
    if ((m & 4) === 0) {
      gMetal.box(tx + 0.5, wallTop + railH, ty + 0.885, 0.9, 0.008, 0.008, C.iron);
      gMetal.box(tx + 0.18, wallTop, ty + 0.885, 0.01, railH, 0.01, C.iron);
      gMetal.box(tx + 0.82, wallTop, ty + 0.885, 0.01, railH, 0.01, C.iron);
    }
    if ((m & 8) === 0) {
      gMetal.box(tx + 0.115, wallTop + railH, ty + 0.5, 0.008, 0.008, 0.9, C.iron);
    }
    if ((m & 2) === 0) {
      gMetal.box(tx + 0.885, wallTop + railH, ty + 0.5, 0.008, 0.008, 0.9, C.iron);
    }
  });
  nearOnly(gSolid, () => {
    if (isVenetian && (tx + ty) % 2 === 1) {
      const poleCol = (tx + ty) % 4 === 1 ? rgb('#b91c1c') : rgb('#1d4ed8');
      if ((m & 1) === 0) {
        gSolid.cylinder(tx + 0.72, wallBot, ty + 0.165, 0.014, wallTop - wallBot + 0.095, poleCol, 6);
        gSolid.cylinder(tx + 0.72, wallTop + 0.045, ty + 0.165, 0.016, 0.025, rgb('#f8fafc'), 6);
      } else if ((m & 8) === 0) {
        gSolid.cylinder(tx + 0.165, wallBot, ty + 0.72, 0.014, wallTop - wallBot + 0.095, poleCol, 6);
        gSolid.cylinder(tx + 0.165, wallTop + 0.045, ty + 0.72, 0.016, 0.025, rgb('#f8fafc'), 6);
      }
    }
  });

  // Corner mooring bollards & canal lanterns on dry banks
  if ((m & 1) === 0 && (m & 8) === 0) {
    gSolid.cylinder(tx + 0.08, wallTop + 0.004, ty + 0.08, 0.022, 0.045, C.iron, 6);
  }
  if ((m & 4) === 0 && (m & 2) === 0) {
    gSolid.cylinder(tx + 0.92, wallTop + 0.004, ty + 0.92, 0.022, 0.045, C.iron, 6);
  }
  if (t.hasBikeLane) {
    const gGround = ctx.batches.ground;
    const emerald = rgb('#10b981');
    const stripY = wallTop + 0.0045;
    if ((m & 1) === 0) gGround.box(tx + 0.5, stripY, ty + 0.065, 0.96, 0.003, 0.065, emerald, { noBottom: true });
    if ((m & 4) === 0) gGround.box(tx + 0.5, stripY, ty + 0.935, 0.96, 0.003, 0.065, emerald, { noBottom: true });
    if ((m & 8) === 0) gGround.box(tx + 0.065, stripY, ty + 0.5, 0.065, 0.003, 0.96, emerald, { noBottom: true });
    if ((m & 2) === 0) gGround.box(tx + 0.935, stripY, ty + 0.5, 0.065, 0.003, 0.96, emerald, { noBottom: true });
  }
  if ((tx + ty) % 2 === 0) {
    const canalLit = t.powered !== false;
    const lampCol = canalLit ? C.warmLamp : C.oilLamp;
    const lampE = canalLit ? 2.55 : 0.95;
    if ((m & 1) === 0) {
      gSolid.cylinder(tx + 0.5, wallTop + 0.004, ty + 0.06, 0.011, 0.16, C.iron, 6);
      gEmis.box(tx + 0.5, wallTop + 0.164, ty + 0.06, 0.032, 0.032, 0.032, lampCol, { e: lampE });
    } else if ((m & 8) === 0) {
      gSolid.cylinder(tx + 0.06, wallTop + 0.004, ty + 0.5, 0.011, 0.16, C.iron, 6);
      gEmis.box(tx + 0.06, wallTop + 0.164, ty + 0.5, 0.032, 0.032, 0.032, lampCol, { e: lampE });
    }
  }
}

/**
 * Arched Venice/Amsterdam-style masonry pedestrian footbridge over a canal or narrow waterway.
 * Keeps clear navigation headroom below the arch crown for gondolas and water taxis.
 */
export function emitCanalFootbridgeTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles } = ctx;
  const gSolid = ctx.batches.solid;
  const gGlass = ctx.batches.glass;
  const gEmis = ctx.batches.emissive;

  const baseY = tileBaseY(t);
  const topo = computeRoadTileTopology(tiles, tx, ty);
  const m = topo.canalMask;
  const wallTop = baseY + 0.056;
  const wallBot = Math.min(WATER_Y - 0.15, baseY - 0.15);
  const rimW = 0.125;

  if (t.elevation > 0) {
    const wy = baseY + 0.016;
    gGlass.quad([tx, wy, ty], [tx, wy, ty + 1], [tx + 1, wy, ty + 1], [tx + 1, wy, ty], C.canalWater, 2.08);
    // Side walls only on dry edges
    const bankH = wallTop - wallBot;
    if ((m & 1) === 0) gSolid.box(tx + 0.5, wallBot, ty + rimW * 0.5, 1.0, bankH, rimW, C.canalStone, { top: C.canalCoping });
    if ((m & 4) === 0) gSolid.box(tx + 0.5, wallBot, ty + 1 - rimW * 0.5, 1.0, bankH, rimW, C.canalStone, { top: C.canalCoping });
    if ((m & 8) === 0) gSolid.box(tx + rimW * 0.5, wallBot, ty + 0.5, rimW, bankH, 1.0, C.canalStone, { top: C.canalCoping });
    if ((m & 2) === 0) gSolid.box(tx + 1 - rimW * 0.5, wallBot, ty + 0.5, rimW, bankH, 1.0, C.canalStone, { top: C.canalCoping });
  }

  // Span along X (rot === 1, crossing N-S canal) or along Z (rot === 0, crossing E-W canal)
  const spanX = (t.buildingRot ?? 0) % 2 === 1;
  const stoneWarm = rgb('#d4cbb8');
  const stoneTrim = rgb('#eae3d2');
  const brickArch = rgb('#a6634b');
  const deckW = 0.34;
  const crownLift = 0.145;
  const waterRef = t.elevation > 0 ? baseY + 0.02 : WATER_Y;

  // Stone abutments at both bank ends
  const emitSpanBox = (along: number, botY: number, h: number, len: number, width: number, col: RGB, topCol?: RGB): void => {
    const cx = spanX ? tx + along : tx + 0.5;
    const cz = spanX ? ty + 0.5 : ty + along;
    const sx = spanX ? len : width;
    const sz = spanX ? width : len;
    gSolid.box(cx, botY, cz, sx, h, sz, col, topCol ? { top: topCol } : undefined);
  };

  // Abutment piers (avoid overlapping canal bank walls by extending down to waterRef - 0.08)
  emitSpanBox(0.08, waterRef - 0.08, 0.135, 0.16, deckW + 0.04, C.canalStone, stoneTrim);
  emitSpanBox(0.92, waterRef - 0.08, 0.135, 0.16, deckW + 0.04, C.canalStone, stoneTrim);

  // Stepped arch segments (7 non-overlapping steps forming a clean Venetian/Amsterdam humpback arch)
  const steps = 7;
  for (let i = 0; i < steps; i++) {
    const u = (i + 0.5) / steps; // 0..1 across tile
    const archCurve = Math.sin(u * Math.PI);
    const stepTop = waterRef + 0.065 + archCurve * crownLift;
    const stepLen = 0.84 / steps;
    const along = 0.08 + stepLen * (i + 0.5);
    const deckThick = 0.042;
    emitSpanBox(along, stepTop - deckThick, deckThick, stepLen + 0.008, deckW, brickArch, stoneWarm);
    // Low stone parapet walls flanking both sides of the footbridge deck
    const paraH = 0.046;
    const offset = deckW * 0.5 - 0.022;
    const px = spanX ? tx + along : tx + 0.5 - offset;
    const pz = spanX ? ty + 0.5 - offset : ty + along;
    const qx = spanX ? tx + along : tx + 0.5 + offset;
    const qz = spanX ? ty + 0.5 + offset : ty + along;
    const sx = spanX ? stepLen + 0.006 : 0.036;
    const sz = spanX ? 0.036 : stepLen + 0.006;
    gSolid.box(px, stepTop, pz, sx, paraH, sz, stoneTrim);
    gSolid.box(qx, stepTop, qz, sx, paraH, sz, stoneTrim);
  }

  // Warm crown lanterns on the middle parapet piers
  const crownY = waterRef + 0.065 + crownLift + 0.046;
  const lit = t.powered !== false;
  const lCol = lit ? C.warmLamp : C.oilLamp;
  const lEmis = lit ? 2.55 : 0.9;
  const sideOff = deckW * 0.5 - 0.022;
  for (const sgn of [-1, 1]) {
    const lx = spanX ? tx + 0.5 : tx + 0.5 + sgn * sideOff;
    const lz = spanX ? ty + 0.5 + sgn * sideOff : ty + 0.5;
    gSolid.cylinder(lx, crownY, lz, 0.009, 0.095, C.iron, 6);
    gEmis.box(lx, crownY + 0.096, lz, 0.024, 0.026, 0.024, lCol, { e: lEmis });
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
  const hi = makeTileHeightInfo(mesh, tiles, tx, ty);
  const col =
    style === 'highway'
      ? C.asphaltHwy
      : style === 'dirt'
        ? C.dirt
        : style === 'cobble'
          ? C.cobbleBase
          : style === 'one_way' || style === 'avenue_4lane'
            ? C.asphaltDark
            : C.asphalt;
  if (spec.hasSidewalk) {
    emitSidewalkApron(ctx, tx, ty, hi, mask, 0, spec.kRoad, spec.kCurb, spec.sidewalkH, sidewalkTone(tx, ty), false);
  } else if (style === 'highway') {
    emitSidewalkApron(ctx, tx, ty, hi, mask, 0, spec.kRoad, spec.kCurb, 0.012, C.jerseyBase, false);
  }

  const gGround = ctx.batches.ground;
  // Road wear on the carriageway only (the stripes below are emitted after, outside the tinted range)
  const wearAmp = roadWearAmpFor(style);
  if (mask === 5 || mask === 10) {
    const isNS = mask === 5;
    const wearFrom = gGround.vertexCount;
    if (isNS) {
      if (style !== 'dirt' && style !== 'bike_green' && style !== 'cobble') {
        emitConformingQuad(gGround, hi, tx + 0.5 - spec.kRoad, ty, tx + 0.5, ty + 1, 0, col);
        emitConformingQuad(gGround, hi, tx + 0.5, ty, tx + 0.5 + spec.kRoad, ty + 1, 0, col);
        applyCurbGutterAO(gGround, wearFrom, tx + 0.5, true, spec.kRoad);
      } else {
        emitConformingQuad(gGround, hi, tx + 0.5 - spec.kRoad, ty, tx + 0.5 + spec.kRoad, ty + 1, 0, col);
      }
    } else {
      if (style !== 'dirt' && style !== 'bike_green' && style !== 'cobble') {
        emitConformingQuad(gGround, hi, tx, ty + 0.5 - spec.kRoad, tx + 1, ty + 0.5, 0, col);
        emitConformingQuad(gGround, hi, tx, ty + 0.5, tx + 1, ty + 0.5 + spec.kRoad, 0, col);
        applyCurbGutterAO(gGround, wearFrom, ty + 0.5, false, spec.kRoad);
      } else {
        emitConformingQuad(gGround, hi, tx, ty + 0.5 - spec.kRoad, tx + 1, ty + 0.5 + spec.kRoad, 0, col);
      }
    }
    applyRoadWear(gGround, wearFrom, wearAmp, null);
    const linePts: V3[] = isNS
      ? [[tx + 0.5, hi.flatY, ty], [tx + 0.5, hi.flatY, ty + 1]]
      : [[tx, hi.flatY, ty + 0.5], [tx + 1, hi.flatY, ty + 0.5]];
    if (style === 'highway') {
      emitConformingDashedRibbon(gGround, hi, linePts, 0.02, C.white, 0.0025, 0.2);
      emitConformingDashedRibbon(gGround, hi, linePts, 0.02, C.white, 0.0025, -0.2);
    } else if (style !== 'dirt' && style !== 'cobble') {
      emitConformingDashedRibbon(gGround, hi, linePts, 0.024, C.white, 0.0025);
    }
    return;
  }

  const armCount = (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1) + ((mask >> 3) & 1);
  const wearJunction = wearAmp > 0 && armCount >= 3 ? { cx: tx + 0.5, cz: ty + 0.5 } : null;
  let wearFrom = gGround.vertexCount;
  emitConformingDisc(gGround, hi, tx + 0.5, ty + 0.5, spec.kRoad * 1.06, 8, 0, col);
  applyRoadWear(gGround, wearFrom, wearAmp, wearJunction);
  for (const a of arms) {
    if ((mask & a.bit) === 0) continue;
    const pts: V3[] = [
      [tx + 0.5, hi.flatY, ty + 0.5],
      [tx + 0.5 + a.dx * 0.5, hi.flatY, ty + 0.5 + a.dy * 0.5],
    ];
    wearFrom = gGround.vertexCount;
    emitConformingRibbon(gGround, hi, pts, spec.kRoad * 2, col, 0);
    applyRoadWear(gGround, wearFrom, wearAmp, wearJunction);
    if (style === 'highway') {
      emitConformingDashedRibbon(gGround, hi, pts, 0.02, C.white, 0.0025, 0.2);
      emitConformingDashedRibbon(gGround, hi, pts, 0.02, C.white, 0.0025, -0.2);
    } else if (style !== 'dirt' && style !== 'cobble') {
      emitConformingDashedRibbon(gGround, hi, pts, 0.024, C.white, 0.0025);
    }
  }
}
