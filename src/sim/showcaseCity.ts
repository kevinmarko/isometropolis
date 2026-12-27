import {
  BridgeKind,
  CardinalDir8,
  MAP_SIZE,
  ParkStyle,
  RoadStyle,
  StructureType,
  Tile,
  ZoneCategory,
} from '../types.ts';
import { recalculateTerritories } from './civAi.ts';
import { evaluateCitySystems } from './citySystems.ts';
import { STRUCTURE_DEFS, getStructureDensityTier, getStructureZoneCategory } from './constants.ts';
import { WorldState } from './engine.ts';
import { syncCivTourismForInit } from './tourism.ts';
import { syncCivWorkforceAndDemographicsForInit } from './workforce.ts';

export const SHOWCASE_OFFSET = Math.floor((MAP_SIZE - 128) / 2);

const pt = (x: number, y: number): { x: number; y: number } => ({
  x: x + SHOWCASE_OFFSET,
  y: y + SHOWCASE_OFFSET,
});

function setLot(
  world: WorldState,
  civId: number,
  ox: number,
  oy: number,
  w: number,
  h: number,
  structure: StructureType,
  level: 1 | 2 | 3 = 2,
  districtId: number | null = null
): void {
  const def = STRUCTURE_DEFS[structure];
  const zone: ZoneCategory = getStructureZoneCategory(structure);
  const density = getStructureDensityTier(structure);
  const isSingle = w === 1 && h === 1;
  const wx = ox + SHOWCASE_OFFSET;
  const wy = oy + SHOWCASE_OFFSET;

  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const tx = wx + dx;
      const ty = wy + dy;
      const t = world.tiles[ty]?.[tx];
      if (!t) continue;
      if (t.elevation === 0) t.elevation = 1;
      if (t.terrain === 'water' || t.terrain === 'deep_water' || t.terrain === 'forest' || t.terrain === 'sand') {
        t.terrain = 'grass';
      }
      t.ownerCivId = civId;
      t.structure = structure;
      t.structureEra = 3;
      t.level = level;
      t.zone = zone;
      t.zoneDensity = density;
      t.maxHp = Math.round(def.maxHp * (1 + 3 * 0.35));
      t.hp = t.maxHp;
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.missingUtility = 'none';
      t.waterPipe = true;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.districtId = districtId;
      t.roadStyle = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      if (isSingle) {
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      } else {
        t.multiTileOrigin = { x: wx, y: wy };
        t.multiTileSize = { w, h };
      }
      if (structure === 'metro_station' || structure === 'grand_central') {
        t.subwayTunnel = true;
        t.hasSubwayStation = true;
      }
      world.markTileDirty(tx, ty);
    }
  }
}

function setRoad(
  world: WorldState,
  civId: number,
  tx: number,
  ty: number,
  style: RoadStyle,
  roadDir?: CardinalDir8,
  districtId: number | null = null
): void {
  const wx = tx + SHOWCASE_OFFSET;
  const wy = ty + SHOWCASE_OFFSET;
  const t = world.tiles[wy]?.[wx];
  if (!t) return;
  if (t.elevation === 0) t.elevation = 1;
  if (t.terrain === 'forest' || t.terrain === 'water' || t.terrain === 'deep_water' || t.terrain === 'sand') {
    t.terrain = 'grass';
  }
  t.ownerCivId = civId;
  t.structure = 'road';
  t.structureEra = 3;
  t.level = 2;
  t.zone = 'none';
  t.buildProgress = 100;
  t.roadStyle = style;
  t.roadDir = roadDir;
  t.roadCondition = 100;
  t.powered = true;
  t.watered = true;
  t.waterPipe = true;
  t.missingUtility = 'none';
  t.districtId = districtId;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  world.markTileDirty(wx, wy);
}

/** Lays an E-W bridge deck across already-sculpted water (terrain shallows/deep are preserved). */
function setBridgeSpan(
  world: WorldState,
  civId: number,
  x0: number,
  x1: number,
  ty: number,
  kind: BridgeKind,
  style: RoadStyle,
  groupId: number,
  roadDir: CardinalDir8 = 2
): void {
  const wy = ty + SHOWCASE_OFFSET;
  for (let tx = x0; tx <= x1; tx++) {
    const wx = tx + SHOWCASE_OFFSET;
    const t = world.tiles[wy]?.[wx];
    if (!t) continue;
    t.elevation = 0;
    if (t.terrain !== 'water' && t.terrain !== 'deep_water') t.terrain = 'water';
    t.ownerCivId = civId;
    t.structure = 'bridge';
    t.structureEra = 3;
    t.level = 2;
    t.bridgeKind = kind;
    t.bridgeGroupId = groupId;
    t.roadStyle = style;
    t.roadDir = roadDir;
    t.roadCondition = 100;
    t.buildProgress = 100;
    t.waterPipe = true;
    t.multiTileOrigin = null;
    t.multiTileSize = null;
    world.markTileDirty(wx, wy);
  }
}

// Showcase bounding box (structures cleared + terrain sculpted inside it)
const BX0 = 40;
const BX1 = 86;
const BY0 = 42;
const BY1 = 76;

/** Winding dirt switchback (local bay coords) climbing the western hills to the ridge road at y=43. */
const SHOWCASE_SWITCHBACK: ReadonlyArray<readonly [number, number]> = [
  [49, 62], [48, 62], [47, 62], [47, 61], [47, 60], [47, 59], [46, 59], [45, 59],
  [45, 58], [45, 57], [45, 56], [45, 55], [45, 54], [45, 53], [44, 53], [43, 53],
  [43, 52], [43, 51], [43, 50], [43, 49], [43, 48], [43, 47], [43, 46], [43, 45],
  [43, 44], [43, 43],
];
/** Hilltop hamlet lots (local bay coords) along the ridge road. */
const SHOWCASE_HAMLET: ReadonlyArray<readonly [number, number, StructureType]> = [
  [50, 42, 'villa'], [55, 42, 'villa'], [58, 42, 'park'], [61, 42, 'villa'],
  [62, 42, 'townhouse'], [44, 50, 'villa'], [44, 47, 'park'],
];

/**
 * Land mask for the bay diorama. In the default camera (rotation 0) screen-up is low x+y and
 * screen-right is +x/-y, so: x≤48 = top-left hills, y≤46 = top cliffs, y≥68 = bay along the
 * bottom-left, x 73..83 = harbor basin + strait on the right, x≥84 = far shore at bottom-right.
 */
function isBayLand(x: number, y: number): boolean {
  if (y <= 46) return true; // northern limestone cliffs
  if (x <= 48) return y <= 68; // western terraced hills + cove
  if (x >= 84) return true; // far shore across the strait
  if (x <= 66) return y <= 67; // downtown (seawall at y=67)
  if (x <= 72) return y <= 68; // harbor quarter + bridgehead beach
  return false; // harbor basin & strait
}

function tileHash(x: number, y: number): number {
  return (x * 73 + y * 151 + ((x * y) % 11)) % 10;
}

// ---------------------------------------------------------------------------
// Surrounding landscape: organic coastline, rolling hills, groves and meadows around the diorama
// ---------------------------------------------------------------------------

function latticeN(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function vnoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = latticeN(ix, iy, seed);
  const b = latticeN(ix + 1, iy, seed);
  const c = latticeN(ix, iy + 1, seed);
  const d = latticeN(ix + 1, iy + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

function fbmN(x: number, y: number, seed: number): number {
  return vnoise(x, y, seed) * 0.55 + vnoise(x * 2.03 + 17.1, y * 2.03 - 9.4, seed + 1) * 0.3 + vnoise(x * 4.1 - 3.3, y * 4.1 + 5.7, seed + 2) * 0.15;
}

function smoothstepN(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

const isWaterT = (t: Tile): boolean => t.terrain === 'water' || t.terrain === 'deep_water';

/**
 * Replaces the generic noise terrain outside the showcase bounding box with a designed landscape that
 * continues the diorama's own coastline, cliffs and strait: the bay opens to the south-west with an
 * organic noise-perturbed shore, headlands and islets; the far shore tapers into a peninsula;
 * wooded rolling hills, meadows and a couple of lakes fill the north and east; the map is ringed by
 * open sea. Tiles with structures and the other realms' starter areas are left untouched.
 */
function shapeSurroundings(world: WorldState, chosenId: number): void {
  const N = MAP_SIZE;
  const OFF = SHOWCASE_OFFSET;
  const bx0 = BX0 + OFF;
  const bx1 = BX1 + OFF;
  const by0 = BY0 + OFF;
  const by1 = BY1 + OFF;
  const keep = world.civs
    .filter((c) => c.id !== chosenId)
    .flatMap((c) => (c.capital ? [c.capital] : []))
    .map((c) => ({ x: c.x, y: c.y }));
  const S = 4242;
  const inBox = (x: number, y: number): boolean => x >= bx0 && x <= bx1 && y >= by0 && y <= by1;
  const frozen = (x: number, y: number): boolean => {
    if (inBox(x, y)) return true;
    const t = world.tiles[y][x];
    if (t.structure !== 'none') return true;
    for (const k of keep) if (Math.hypot(x - k.x, y - k.y) < 15) return true;
    return false;
  };

  // 1. Sea mask --------------------------------------------------------------------------------
  const sea = new Uint8Array(N * N);
  const anchorD = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const t = world.tiles[y][x];
      if (frozen(x, y)) {
        sea[i] = isWaterT(t) ? 1 : 0;
        continue;
      }
      const lx = x - OFF;
      const ly = y - OFF;
      const cx = Math.min(bx1, Math.max(bx0, x));
      const cy = Math.min(by1, Math.max(by0, y));
      const dBox = Math.hypot(x - cx, y - cy);
      anchorD[i] = dBox;
      const anchorSea = isWaterT(world.tiles[cy][cx]);
      // Domain-warped coordinates keep every contour organic
      const wx = lx + (vnoise(lx * 0.045, ly * 0.045, S + 3) - 0.5) * 26;
      const wy = ly + (vnoise(lx * 0.045 + 40, ly * 0.045 - 20, S + 4) - 0.5) * 26;
      const shoreN = (fbmN(lx * 0.07, ly * 0.07, S + 5) - 0.5) * 0.42;
      // Main bay, open to the south-west
      const e = 1 - Math.hypot((wx - 30) / 78, (wy - 108) / 42);
      let v = e + shoreN;
      // Two lakes
      const l1 = 1 - Math.hypot((wx - 138) / 17, (wy - 22) / 10);
      const l2 = 1 - Math.hypot((wx + 42) / 15, (wy + 32) / 9);
      v = Math.max(v, l1 * 0.55 + shoreN * 0.7 - 0.12, l2 * 0.55 + shoreN * 0.7 - 0.12);
      // Islets in the bay
      const i1 = 1 - Math.hypot((wx - 2) / 8, (wy - 100) / 6);
      const i2 = 1 - Math.hypot((wx - 52) / 6, (wy - 124) / 5);
      v = Math.min(v, 0.35 - Math.max(i1, i2) * 0.9 + shoreN * 0.3);
      // Open sea around the map border
      const bd = Math.min(x, y, N - 1 - x, N - 1 - y);
      const borderSea = (9 + (vnoise(x * 0.09, y * 0.09, S + 6) - 0.5) * 9 - bd) / 9;
      v = Math.max(v, borderSea);
      // Continue the diorama's own shoreline outward, fading into the free-form model
      const w = Math.pow(Math.max(0, 1 - dBox / 12), 1.3);
      v = v * (1 - w) + (anchorSea ? 0.7 : -0.7) * w;
      sea[i] = v > 0 ? 1 : 0;
    }
  }
  // Remove one-tile pinches / specks so beaches never get diagonal wedges
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 1; y < N - 1; y++) {
      for (let x = 1; x < N - 1; x++) {
        if (frozen(x, y)) continue;
        const i = y * N + x;
        const n4 = sea[i - 1] + sea[i + 1] + sea[i - N] + sea[i + N];
        if (sea[i] === 1 && n4 <= 1) sea[i] = 0;
        else if (sea[i] === 0 && n4 >= 3) sea[i] = 1;
      }
    }
  }

  // 2. Distance from water for land tiles (chamfer, Chebyshev) ----------------------------------
  const INF = 999;
  const dW = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) dW[i] = sea[i] ? 0 : INF;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      let d = dW[i];
      if (x > 0) d = Math.min(d, dW[i - 1] + 1);
      if (y > 0) d = Math.min(d, dW[i - N] + 1);
      if (x > 0 && y > 0) d = Math.min(d, dW[i - N - 1] + 1);
      if (x < N - 1 && y > 0) d = Math.min(d, dW[i - N + 1] + 1);
      dW[i] = d;
    }
  }
  for (let y = N - 1; y >= 0; y--) {
    for (let x = N - 1; x >= 0; x--) {
      const i = y * N + x;
      let d = dW[i];
      if (x < N - 1) d = Math.min(d, dW[i + 1] + 1);
      if (y < N - 1) d = Math.min(d, dW[i + N] + 1);
      if (x < N - 1 && y < N - 1) d = Math.min(d, dW[i + N + 1] + 1);
      if (x > 0 && y < N - 1) d = Math.min(d, dW[i + N - 1] + 1);
      dW[i] = d;
    }
  }
  // Distance from land for water tiles
  const dL = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) dL[i] = sea[i] ? INF : 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      let d = dL[i];
      if (x > 0) d = Math.min(d, dL[i - 1] + 1);
      if (y > 0) d = Math.min(d, dL[i - N] + 1);
      if (x > 0 && y > 0) d = Math.min(d, dL[i - N - 1] + 1);
      if (x < N - 1 && y > 0) d = Math.min(d, dL[i - N + 1] + 1);
      dL[i] = d;
    }
  }
  for (let y = N - 1; y >= 0; y--) {
    for (let x = N - 1; x >= 0; x--) {
      const i = y * N + x;
      let d = dL[i];
      if (x < N - 1) d = Math.min(d, dL[i + 1] + 1);
      if (y < N - 1) d = Math.min(d, dL[i + N] + 1);
      if (x < N - 1 && y < N - 1) d = Math.min(d, dL[i + N + 1] + 1);
      if (x > 0 && y < N - 1) d = Math.min(d, dL[i + N - 1] + 1);
      dL[i] = d;
    }
  }

  // 3. Elevation field ---------------------------------------------------------------------------
  // Rolling lowlands plus an irregular highland range wrapping the city's north-west. The range follows
  // domain-warped spines (main ridge + spurs) with noise-varied width and crest height, cut by winding
  // valleys, so contours are organic instead of bands parallel to the diorama box. The same field also
  // re-sculpts the box's own hill country (west hills + northern escarpment) so both join seamlessly;
  // the dirt road, ridge road, hamlet and tunnel keep their elevations and the road keeps a drivable grade.
  const SPINES: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
    // Ridges radiate from a summit north-west of the city (spurs and valleys face the city, not a ring)
    [[30, 30], [14, 22], [-12, 16], [-36, -2]],
    [[30, 30], [20, 47], [4, 58], [-20, 74]],
    [[30, 30], [47, 20], [45, -4], [30, -24]],
    [[30, 30], [48, 39], [66, 38], [88, 36], [108, 22]],
    [[30, 30], [38, 40], [43, 52]],
    [[47, 20], [72, 14], [98, 2]],
  ];
  const spineNearest = (px: number, py: number): [number, number] => {
    let best = Infinity;
    let bs = 0;
    for (let k = 0; k < SPINES.length; k++) {
      const sp = SPINES[k];
      let acc = k * 1000;
      for (let j = 0; j + 1 < sp.length; j++) {
        const [ax, ay] = sp[j];
        const [bx, by] = sp[j + 1];
        const vx = bx - ax;
        const vy = by - ay;
        const L2 = vx * vx + vy * vy;
        const u = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / L2));
        const dd = Math.hypot(px - (ax + vx * u), py - (ay + vy * u));
        if (dd < best) {
          best = dd;
          bs = acc + u * Math.sqrt(L2);
        }
        acc += Math.sqrt(L2);
      }
    }
    return [best, bs];
  };
  /** Continuous highland height (elevation units) at local (lx, ly). */
  const highland = (lx: number, ly: number): number => {
    const wx = lx + (vnoise(lx * 0.05, ly * 0.05, S + 31) - 0.5) * 16;
    const wy = ly + (vnoise(lx * 0.05 + 30, ly * 0.05 - 11, S + 32) - 0.5) * 16;
    const [dist, s] = spineNearest(wx, wy);
    // Slightly taller and broader beside the city, lower and patchier farther out
    const near = 1 - smoothstepN(10, 44, Math.hypot(lx - 42, ly - 40));
    const width = 6 + 8 * vnoise(s * 0.08, 3.7, S + 33) + 4 * near; // lobes and rounded spurs
    const dn = dist / width;
    const crest = 1.3 + 2.1 * vnoise(s * 0.1, 9.1, S + 34) + 0.5 * near; // crest height varies along each ridge
    let h = 0.7 + crest * (1 - smoothstepN(0, 1.1, dn));
    // Winding valleys (zero-lines of a smooth noise) notch the flanks into separate spurs
    const vr = Math.abs(vnoise(wx * 0.04, wy * 0.04, S + 35) * 2 - 1);
    h -= 2.1 * (1 - smoothstepN(0, 0.16, vr)) * (0.25 + 0.75 * smoothstepN(0.05, 0.5, dn)) * (1 - 0.6 * near);
    h += (fbmN(lx * 0.09, ly * 0.09, S + 36) - 0.5) * 1.5;
    return h;
  };
  /** Low-frequency warped grove mask: forests come in blobs, not salt-and-pepper. */
  const groveAt = (lx: number, ly: number): number =>
    fbmN(lx * 0.08 + 9 + (vnoise(lx * 0.035, ly * 0.035, S + 40) - 0.5) * 1.4, ly * 0.08 - 4, S + 12);
  // Box hill country (local coords): west hills (x<=48) and the northern escarpment (y<=46)
  const isHighBox = (lx: number, ly: number): boolean => (lx <= 48 && ly <= 68) || ly <= 46;

  const elevA = new Int8Array(N * N).fill(-1); // -1 = tile not re-sculpted here
  const pinned = new Uint8Array(N * N);
  const roadE = new Int8Array(N * N).fill(-1); // grade anchors: hill roads, hamlet lots, tunnel hill
  const pinLocal = (lx: number, ly: number): void => {
    const x = lx + OFF;
    const y = ly + OFF;
    pinned[y * N + x] = 1;
    elevA[y * N + x] = world.tiles[y][x].elevation;
  };
  for (const [sx, sy] of SHOWCASE_SWITCHBACK) {
    pinLocal(sx, sy);
    roadE[(sy + OFF) * N + sx + OFF] = world.tiles[sy + OFF][sx + OFF].elevation;
  }
  for (let x = 44; x <= 62; x++) {
    pinLocal(x, 43);
    roadE[(43 + OFF) * N + x + OFF] = world.tiles[43 + OFF][x + OFF].elevation;
  }
  const anchorLocal = (lx: number, ly: number): void => {
    pinLocal(lx, ly);
    roadE[(ly + OFF) * N + lx + OFF] = world.tiles[ly + OFF][lx + OFF].elevation;
  };
  // Hamlet lots sit on level ground: their surroundings also stay within one level (no sheer lot edges)
  for (const [hx, hy] of SHOWCASE_HAMLET) anchorLocal(hx, hy);
  // Twin-bore tunnel and its portals keep a solid hill mass above them; the harbor cliffs behind the
  // container port (x<=72) keep their designed heights too
  for (let y = 42; y <= 46; y++) for (let x = 63; x <= 72; x++) anchorLocal(x, y);
  // Dramatic limestone cliff: the crest stays at elevation 4 right to the edge above the cliff-foot row,
  // a three-level face dropping straight onto downtown (irregular edge: shoulders at x=50 and x=57)
  for (let x = 50; x <= 57; x++) {
    const edge = x === 50 || x === 57 ? 45 : 46;
    for (let y = 44; y <= edge; y++) {
      world.tiles[y + OFF][x + OFF].elevation = 4;
      pinLocal(x, y);
    }
  }
  // Pinned high ground (ridge road, hamlet, cliff, tunnel) shoulders down into the free field over a
  // noise-varied 1.5..6 tiles per level, so it never reads as a raised strip along the box edge and the
  // escarpment/bluff tops alternate between sheer drops and stepped shelves.
  const pinPts: Array<[number, number, number]> = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (pinned[y * N + x] && elevA[y * N + x] >= 2) pinPts.push([x, y, elevA[y * N + x]]);
  const pinShoulder = (x: number, y: number): number => {
    const fall = 1.5 + 4.5 * vnoise((x - OFF) * 0.21, (y - OFF) * 0.21, S + 38);
    let best = 0;
    for (const [px, py, pe] of pinPts) {
      const dd = Math.abs(px - x) + Math.abs(py - y);
      if (dd > 24) continue;
      best = Math.max(best, pe + 0.3 - Math.hypot(px - x, py - y) / fall);
    }
    return best;
  };

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      if (pinned[i]) continue;
      const t = world.tiles[y][x];
      const lx = x - OFF;
      const ly = y - OFF;
      const box = inBox(x, y);
      if (box) {
        if (isWaterT(t) || t.terrain === 'sand' || !isHighBox(lx, ly)) continue;
      } else if (frozen(x, y) || sea[i]) continue;
      const d = dW[i];
      let e = Math.round(Math.max(highland(lx, ly), pinShoulder(x, y)));
      if (box && ((ly >= 44 && lx >= 58 && lx <= 62) || (lx >= 44 && lx <= 48 && ly >= 47))) {
        // Escarpment / bluff tops above the city: alternate sheer faces with stepped shelves and spurs
        e = Math.min(e, 2 + Math.floor(2.99 * vnoise(lx * 0.37 + 0.5, ly * 0.37, S + 41)));
      }
      if (!box) {
        // Rolling relief: broad wooded hills well back from the shore
        const hillN = fbmN(lx * 0.034, ly * 0.034, S + 11);
        if (d >= 5 && hillN > 0.61) e = Math.max(e, 2);
        if (d >= 9 && hillN > 0.72) e = Math.max(e, 3);
        // Ease down beside the box's lowland (city / far shore) over a few noisy tiles
        const cx = Math.min(bx1, Math.max(bx0, x));
        const cy = Math.min(by1, Math.max(by0, y));
        const anchor = world.tiles[cy][cx];
        if (!isWaterT(anchor) && !isHighBox(cx - OFF, cy - OFF)) {
          const dd = anchorD[i] + (vnoise(lx * 0.15, ly * 0.15, S + 14) - 0.5) * 4;
          e = Math.min(e, 1 + Math.max(0, Math.floor(dd / 2)));
        }
      }
      // Land climbs away from the water: gentle strands in places, sea cliffs in others
      e = Math.min(e, Math.max(1, Math.round(d * (1 + 1.3 * vnoise(lx * 0.08, ly * 0.08, S + 37)))));
      elevA[i] = Math.max(1, Math.min(4, e));
    }
  }
  // Drivable grade: ground hugging the hill roads (and hamlet lots / tunnel hill) stays within one level
  for (let y = 1; y < N - 1; y++) {
    for (let x = 1; x < N - 1; x++) {
      const i = y * N + x;
      if (roadE[i] < 0) continue;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const j = i + dy * N + dx;
          if (pinned[j] || elevA[j] < 0) continue;
          elevA[j] = Math.max(roadE[i] - 1, Math.min(roadE[i] + 1, elevA[j]));
        }
      }
    }
  }
  // Remove one-tile pimples and pits (they read as noise, not landform)
  const elevOf = (j: number): number => (elevA[j] >= 0 ? elevA[j] : isWaterT(world.tiles[(j / N) | 0][j % N]) ? -1 : world.tiles[(j / N) | 0][j % N].elevation);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 1; y < N - 1; y++) {
      for (let x = 1; x < N - 1; x++) {
        const i = y * N + x;
        if (pinned[i] || elevA[i] < 0) continue;
        const nb = [elevOf(i - 1), elevOf(i + 1), elevOf(i - N), elevOf(i + N)].filter((v) => v >= 1);
        if (nb.length < 3) continue;
        const e = elevA[i];
        if (nb.every((v) => v > e)) elevA[i] = Math.min(...nb);
        else if (nb.every((v) => v < e)) elevA[i] = Math.max(...nb);
      }
    }
  }

  // 4. Write tiles -------------------------------------------------------------------------------
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const t = world.tiles[y][x];
      const lx = x - OFF;
      const ly = y - OFF;
      if (inBox(x, y)) {
        // Re-grade shallows so the shelf continues seamlessly across the box edge
        if (isWaterT(t)) {
          t.terrain = dL[i] <= 2 ? 'water' : 'deep_water';
          continue;
        }
        if (pinned[i] || elevA[i] < 0) continue;
        // Re-sculpted box hill country: clustered forest on the slopes, open grass/hill elsewhere
        const e = elevA[i] as 1 | 2 | 3 | 4;
        const grove = groveAt(lx, ly);
        t.elevation = e;
        t.terrain = e >= 2 ? (grove > (e >= 3 ? 0.55 : 0.53) ? 'forest' : 'hill') : grove > 0.6 ? 'forest' : 'grass';
        continue;
      }
      if (frozen(x, y)) continue;
      t.zone = 'none';
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = null;
      if (sea[i]) {
        t.elevation = 0;
        t.terrain = dL[i] <= 2 ? 'water' : 'deep_water';
        t.moisture = 100;
        t.fertility = 0;
        t.watered = true;
        continue;
      }
      const d = dW[i];
      const grove = groveAt(lx, ly);
      const meadow = fbmN(lx * 0.06 - 13, ly * 0.06 + 21, S + 13);
      const elev = Math.max(1, elevA[i]);
      let terrain: Tile['terrain'] = 'grass';
      let node: Tile['resourceNode'] = 'none';
      let amount = 0;
      const sandBand = fbmN(lx * 0.09 + 50, ly * 0.09 + 50, S + 15);
      if (d <= 1 && elev <= 1 && sandBand > 0.4) {
        terrain = 'sand';
      } else if (d <= 2 && elev <= 1 && sandBand > 0.58) {
        terrain = 'sand';
      } else if (elev >= 3) {
        terrain = grove > 0.55 ? 'forest' : 'hill';
      } else if (elev === 2) {
        terrain = grove > 0.53 ? 'forest' : 'hill';
        if (terrain === 'hill' && latticeN(x, y, S + 16) < 0.2) {
          node = latticeN(x, y, S + 17) < 0.3 ? 'gold_ore' : 'stone';
          amount = 110;
        }
      } else if (d >= 3 && grove > 0.6) {
        terrain = 'forest';
      } else if (d >= 3 && meadow > 0.58) {
        terrain = 'fertile';
      }
      if (terrain === 'forest') {
        node = 'timber';
        amount = 80 + Math.floor(latticeN(x, y, S + 18) * 40);
      } else if (terrain === 'fertile' && latticeN(x, y, S + 19) < 0.18) {
        node = 'berries';
        amount = 45;
      }
      t.elevation = elev as 1 | 2 | 3 | 4;
      t.terrain = terrain;
      t.resourceNode = node;
      t.resourceAmount = amount;
      const moistWave = fbmN(lx * 0.055 + 31, ly * 0.055 - 19, S + 21);
      t.moisture =
        terrain === 'sand'
          ? 18
          : terrain === 'fertile' || terrain === 'forest'
            ? Math.round(68 + moistWave * 20)
            : Math.round(Math.max(26, Math.min(82, 54 + (moistWave - 0.5) * 60 + (d <= 3 ? 14 : -6))));
      t.fertility = terrain === 'fertile' ? 88 : terrain === 'forest' ? 72 : terrain === 'grass' ? 60 : terrain === 'sand' ? 24 : 15;
      t.watered = t.moisture >= 45;
    }
  }
}

/**
 * Builds a handcrafted SimCity 3000-style sunlit coastal metropolis ("New Simtropolis Bay"):
 * - Top-left: stepped green terraces (elev 2→3→4) with limestone cliff faces, conifers and a
 *   winding dirt switchback road climbing to a hilltop hamlet
 * - Twin-bore highway tunnel through the northern cliffs feeding a 4x4 cloverleaf, then a
 *   2-tile-wide elevated highway sweeping down the east side of downtown and out across a long
 *   suspension bridge over the strait to the far shore (bottom-right)
 * - Dense brick/limestone downtown with towers, domed City Hall by the waterfront promenade,
 *   Grand Central fed by an el-rail masonry viaduct, metro/tram/bus/ferry lines
 * - Container harbor (cargo seaport, quays, docks, ferry terminal) plus a steel truss bridge
 * - Turquoise shallows, deep-water bay wrapping south & west, sand coves and seawall quays
 */
export function createShowcaseMetropolis(): WorldState {
  const world = new WorldState('living_pantheon', 3000);
  world.infiniteMana = true;
  world.worldName = 'New Simtropolis Bay';
  world.dayTime = 0.38;
  world.autoCycleDay = true;
  // A mature city: Year 42, first month of Summer, on both clocks. The calendar keeps the world's year length
  // (the ~1 h default); the pace clock (the year on the HUD, and gameplay gates written in years) also says Year 42.
  world.setCalendarDate(42, 4);
  world.paceYear = 42;
  world.paceMonth = 4;
  world.paceMonthTick = 0;
  world.faith = 480;
  world.maxFaith = 500;

  const chosen = world.getChosenCiv();
  chosen.name = 'Simtropolis';
  chosen.era = 3;
  chosen.gold = 5400;
  chosen.wood = 950;
  chosen.stone = 950;
  chosen.food = 1400;
  chosen.knowledge = 360;
  chosen.capital = pt(52, 62);
  chosen.cities = [pt(52, 62)];

  // Clear chosen civ's starter village outside the showcase bay and any structures inside the bay
  const W_BX0 = BX0 + SHOWCASE_OFFSET;
  const W_BX1 = BX1 + SHOWCASE_OFFSET;
  const W_BY0 = BY0 + SHOWCASE_OFFSET;
  const W_BY1 = BY1 + SHOWCASE_OFFSET;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const inBay = x >= W_BX0 && x <= W_BX1 && y >= W_BY0 && y <= W_BY1;
      const t = world.tiles[y][x];
      if (inBay || t.ownerCivId === chosen.id || t.structure === 'ruins') {
        if (t.structure !== 'none') world.destroyStructureAt(x, y, false);
        if (t.ownerCivId === chosen.id) t.ownerCivId = null;
        t.ruinArtifactSeed = undefined;
        t.excavated = undefined;
      }
    }
  }
  world.units = world.units.filter(
    (u) => u.civId !== chosen.id && (u.x < W_BX0 || u.x > W_BX1 || u.y < W_BY0 || u.y > W_BY1)
  );

  // 1. Sculpt the Coastal Diorama Terrain (in local bay coords shifted by SHOWCASE_OFFSET)
  for (let y = BY0; y <= BY1; y++) {
    for (let x = BX0; x <= BX1; x++) {
      const t: Tile = world.tiles[y + SHOWCASE_OFFSET][x + SHOWCASE_OFFSET];
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      t.subwayTunnel = false;
      t.hasSubwayStation = false;
      t.waterPipe = false;
      t.hasRailCrossing = false;
      t.hasWaterfall = false;
      t.pollution = 0;
      t.roadDir = undefined;
      t.roadStyle = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.districtId = null;

      if (!isBayLand(x, y)) {
        // Water: turquoise shallows within 2 tiles of any shore, deep navy beyond
        let nearShore = false;
        for (let dy = -2; dy <= 2 && !nearShore; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < BX0 || nx > BX1 || ny < BY0 || ny > BY1) continue;
            if (isBayLand(nx, ny)) {
              nearShore = true;
              break;
            }
          }
        }
        t.elevation = 0;
        t.terrain = nearShore ? 'water' : 'deep_water';
        t.ownerCivId = null;
        continue;
      }

      t.ownerCivId = chosen.id;
      t.fertility = 82;
      const h = tileHash(x, y);
      let elev: 1 | 2 | 3 | 4 = 1;
      let sand = false;

      if (y <= 46) {
        // Northern limestone escarpment: e4 crest, e3 shelf, 2-step cliff down to the e1 city
        if (x <= 48) elev = 4;
        else if (x >= 73) {
          if (y <= 43) elev = 4;
          else if (y <= 45) elev = 3;
          else sand = true; // beach cove beneath the harbor cliffs
        } else elev = y <= 43 ? 4 : 3;
      } else if (x <= 48) {
        // Western terraced hills
        if (y >= 67 && x >= 45) sand = true; // sheltered sandy cove (2-tile strand under a grass bluff)
        else if (y >= 65) elev = x <= 44 ? 3 : 2; // sea cliffs dropping into the bay
        else if (y <= 54) elev = x >= 47 ? 3 : 4; // high bluff: 3→1 limestone cliff face onto downtown
        else elev = x >= 47 ? 2 : x >= 44 ? 3 : 4; // stepped terraces 2→3→4
      } else {
        // Flat coastal plain
        if (x >= 67 && x <= 72 && (y >= 67 || (y >= 65 && x >= 71))) sand = true; // bridgehead beach: 2-tile strand, grass behind
        else if (x === 84 && y >= 66) sand = true; // far shore beach
      }

      if (sand) {
        t.elevation = 1;
        t.terrain = 'sand';
      } else if (elev >= 3) {
        t.elevation = elev;
        t.terrain = h < 4 ? 'forest' : 'hill';
      } else if (elev === 2) {
        t.elevation = 2;
        t.terrain = h < 3 ? 'forest' : 'grass';
      } else {
        t.elevation = 1;
        t.terrain = x >= 85 && (y >= 73 || h < 2) ? 'forest' : 'grass';
      }
    }
  }

  shapeSurroundings(world, chosen.id);

  // Districts: brick Art Deco downtown + Mediterranean harbor/far-shore quarter
  const downtown = world.createDistrict(chosen.id, 'Midtown Deco Core');
  downtown.archTheme = 'brick_art_deco';
  downtown.specialization = 'general';
  const harborDist = world.createDistrict(chosen.id, 'Bayshore District');
  harborDist.archTheme = 'classical_mediterranean';
  const D = downtown.id;
  const H = harborDist.id;

  for (let y = 47; y <= BY1; y++) {
    for (let x = 49; x <= BX1; x++) {
      if (!isBayLand(x, y)) continue;
      const t = world.tiles[y + SHOWCASE_OFFSET][x + SHOWCASE_OFFSET];
      t.districtId = x <= 64 ? D : H;
      t.waterPipe = true;
    }
  }

  const hRoad = (y: number, x0: number, x1: number, style: RoadStyle, dir: CardinalDir8) => {
    for (let x = x0; x <= x1; x++) setRoad(world, chosen.id, x, y, style, dir, x <= 64 ? D : H);
  };
  const vRoad = (x: number, y0: number, y1: number, style: RoadStyle, dir: CardinalDir8) => {
    for (let y = y0; y <= y1; y++) setRoad(world, chosen.id, x, y, style, dir, x <= 64 ? D : H);
  };

  // 2. Varied Downtown Street Grid
  // Avenues (N-S): x=50 street, x=54 one-way, x=59 4-lane avenue, x=62 street, x=64 green bikeway
  vRoad(50, 48, 66, 'street', 4);
  vRoad(54, 48, 66, 'one_way', 4);
  vRoad(59, 48, 66, 'avenue_4lane', 4);
  vRoad(62, 48, 66, 'street', 4);
  vRoad(64, 51, 66, 'bike_green', 4);
  vRoad(68, 47, 61, 'street', 4); // harbor quarter spine
  // Streets (E-W): y=48 cobbled old town, y=52 crosstown (under highway, over truss bridge),
  // y=56 grand avenue to the port, y=60 bus/tram boulevard, y=64 one-way, y=66 tree-lined promenade
  hRoad(48, 49, 63, 'cobble', 2);
  hRoad(52, 49, 72, 'street', 2);
  hRoad(56, 49, 72, 'avenue_4lane', 2);
  hRoad(60, 49, 64, 'bus_tram', 2);
  hRoad(64, 49, 64, 'one_way', 6);
  hRoad(66, 49, 66, 'tree_avenue', 2);
  hRoad(50, 69, 72, 'street', 2); // container port lane

  // Fountain roundabout at the Grand Avenue × Central Avenue crossroads
  setLot(world, chosen.id, 59, 56, 1, 1, 'roundabout', 2, D);

  // Winding dirt switchback climbing the western terraces to a hilltop hamlet
  const switchback = SHOWCASE_SWITCHBACK;
  for (let i = 0; i < switchback.length; i++) {
    const [sx, sy] = switchback[i];
    const nxt = switchback[i + 1];
    const dir: CardinalDir8 = nxt ? (nxt[0] !== sx ? 6 : 0) : 2;
    setRoad(world, chosen.id, sx, sy, 'dirt', dir, null);
  }
  for (let x = 44; x <= 62; x++) setRoad(world, chosen.id, x, 43, 'dirt', 2, null); // ridge road

  // Far shore: bayside street + bridgehead connectors
  vRoad(85, 47, 61, 'street', 4);
  vRoad(85, 64, 74, 'street', 4);
  setRoad(world, chosen.id, 84, 52, 'street', 2, H);

  // 3. Twin-Bore Highway Tunnel through the northern cliffs (x = 65..66, y = 42..46)
  for (let y = 42; y <= 46; y++) {
    for (const x of [65, 66]) {
      const wx = x + SHOWCASE_OFFSET;
      const wy = y + SHOWCASE_OFFSET;
      const tt = world.tiles[wy][wx];
      const isPortalTile = y === 42 || y === 46;
      const dir: CardinalDir8 = x === 65 ? 4 : 0;
      tt.ownerCivId = chosen.id;
      tt.elevation = y === 46 ? 2 : 4;
      tt.terrain = isPortalTile ? 'grass' : 'forest';
      tt.structure = 'road';
      tt.roadStyle = 'highway';
      tt.roadDir = dir;
      tt.isTunnel = true;
      tt.tunnelTube = {
        kind: 'road',
        groupId: 901,
        axis: 'NS',
        roadStyle: 'highway',
        roadDir: dir,
        ownerCivId: chosen.id,
        isPortal: isPortalTile,
        portalDir: y === 42 ? 0 : y === 46 ? 4 : undefined,
      };
      tt.buildProgress = 100;
      tt.waterPipe = true;
    }
  }

  // 4. 4x4 Cloverleaf Interchange at the tunnel mouth (64..67, 47..50)
  const cloverOrigin = pt(64, 47);
  const cloverId = cloverOrigin.y * MAP_SIZE + cloverOrigin.x;
  for (let dy = 0; dy < 4; dy++) {
    for (let dx = 0; dx < 4; dx++) {
      const cx = cloverOrigin.x + dx;
      const cy = cloverOrigin.y + dy;
      const ct = world.tiles[cy][cx];
      ct.ownerCivId = chosen.id;
      ct.terrain = 'grass';
      ct.elevation = 1;
      ct.structure = 'highway_interchange';
      ct.structureEra = 3;
      ct.level = 2;
      ct.buildProgress = 100;
      ct.multiTileOrigin = { x: cloverOrigin.x, y: cloverOrigin.y };
      ct.multiTileSize = { w: 4, h: 4 };
      ct.elevatedDeck = { kind: 'highway', interchangeId: cloverId, roadDir: 4 };
      ct.districtId = H;
      ct.waterPipe = true;
    }
  }

  // 5. Bridges: long Suspension highway bridge over the strait + Steel Truss crosstown bridge
  setBridgeSpan(world, chosen.id, 73, 83, 62, 'suspension', 'highway', 810, 6);
  setBridgeSpan(world, chosen.id, 73, 83, 63, 'suspension', 'highway', 810, 2);
  setBridgeSpan(world, chosen.id, 73, 83, 52, 'steel_truss', 'street', 811, 2);
  // Far-shore approach: the first landing tile stays part of the suspension span (deck eases onto land)
  // so the deck can descend gently over the whole crossing instead of diving at the beach.
  for (const ay of [62, 63]) {
    const at = world.tiles[ay + SHOWCASE_OFFSET][84 + SHOWCASE_OFFSET];
    at.structure = 'bridge';
    at.structureEra = 3;
    at.level = 2;
    at.bridgeKind = 'suspension';
    at.bridgeGroupId = 810;
    at.roadStyle = 'highway';
    at.roadDir = ay === 62 ? 6 : 2;
    at.roadCondition = 100;
    at.buildProgress = 100;
    at.ownerCivId = chosen.id;
    at.waterPipe = true;
    at.multiTileOrigin = null;
    at.multiTileSize = null;
    world.markTileDirty(84 + SHOWCASE_OFFSET, ay + SHOWCASE_OFFSET);
  }
  // Far-shore highway landing
  for (let x = 85; x <= 86; x++) {
    setRoad(world, chosen.id, x, 62, 'highway', 6, H);
    setRoad(world, chosen.id, x, 63, 'highway', 2, H);
  }

  // 6. Grand Central + Civic Core + Brick/Limestone Skyline
  type LotSpec = readonly [number, number, StructureType, 1 | 2 | 3];
  const placeLots = (specs: readonly LotSpec[], districtId: number | null) => {
    for (const [lx, ly, st, lvl] of specs) setLot(world, chosen.id, lx, ly, 1, 1, st, lvl, districtId);
  };

  // Multi-tile landmarks
  setLot(world, chosen.id, 57, 61, 2, 2, 'grand_central', 3, D);
  setLot(world, chosen.id, 71, 47, 2, 2, 'cargo_seaport', 3, H);
  setLot(world, chosen.id, 69, 49, 2, 1, 'freight_depot', 2, H);
  // Utilities overhaul: a wind turbine on the bluff strip, a water tower at each end of it, a sewage plant, a landfill at the bluff's west end
  // one turbine only: a longer row adds enough MW to flip gridCrisesScale / showcasePacing (razor-thin grid margin); re-add the row once power is tuned
  setLot(world, chosen.id, 62, 46, 1, 1, 'wind_turbine', 3, D);
  setLot(world, chosen.id, 48, 46, 1, 1, 'water_tower', 3, D);
  setLot(world, chosen.id, 64, 46, 1, 1, 'water_tower', 3, D);
  // a sewage plant keeps the showcase's wastewater treated (untreated sewage costs health once the sewage rules land)
  setLot(world, chosen.id, 54, 44, 2, 2, 'sewage_plant', 3, D);
  setLot(world, chosen.id, 44, 44, 3, 3, 'landfill', 2, D);
  world.tiles[44 + SHOWCASE_OFFSET][44 + SHOWCASE_OFFSET].landfillFill = 62;
  setLot(world, chosen.id, 51, 50, 2, 2, 'university', 3, D);
  setLot(world, chosen.id, 52, 54, 2, 2, 'office_tower', 3, D);
  setLot(world, chosen.id, 51, 58, 2, 2, 'apartment', 3, D);
  setLot(world, chosen.id, 55, 50, 2, 2, 'museum', 3, D);
  setLot(world, chosen.id, 55, 57, 2, 2, 'office_tower', 3, D);
  setLot(world, chosen.id, 60, 50, 2, 2, 'office_tower', 3, D);
  setLot(world, chosen.id, 60, 57, 2, 2, 'office_tower', 3, D);
  setLot(world, chosen.id, 60, 61, 2, 2, 'office_tower', 3, D);
  setLot(world, chosen.id, 69, 57, 2, 2, 'university', 3, H);
  setLot(world, chosen.id, 69, 60, 2, 2, 'opera_house', 3, H);

  placeLots(
    [
      // Cliff-foot row (y=47) + train station at the head of the el-rail viaduct
      [49, 47, 'villa', 2], [50, 47, 'townhouse', 2], [51, 47, 'townhouse', 2], [52, 47, 'villa', 2],
      [53, 47, 'park', 2], [54, 47, 'townhouse', 2], [55, 47, 'apartment', 2], [56, 47, 'townhouse', 2],
      [57, 47, 'train_station', 3], [58, 47, 'apartment', 2], [59, 47, 'park', 2], [60, 47, 'townhouse', 2],
      [61, 47, 'villa', 2], [62, 47, 'apartment', 2], [63, 47, 'park', 2],
      // West edge strip (x=49) against the bluffs
      [49, 49, 'villa', 2], [49, 50, 'townhouse', 2], [49, 51, 'park', 2], [49, 53, 'townhouse', 2],
      [49, 54, 'substation', 2], [49, 55, 'aqueduct', 2], [49, 57, 'power_plant', 3], [49, 58, 'warehouse', 2],
      [49, 59, 'factory', 2], [49, 61, 'townhouse', 2], [49, 63, 'park', 2], [49, 65, 'villa', 2],
      // Block x51..53
      [51, 49, 'townhouse', 3], [52, 49, 'townhouse', 3], [53, 49, 'apartment', 3], [53, 50, 'school', 3],
      [53, 51, 'academy', 3],
      [51, 53, 'apartment', 3], [52, 53, 'apartment', 3], [53, 53, 'office_tower', 2], [51, 54, 'metro_station', 2],
      [51, 55, 'townhouse', 3],
      [51, 57, 'bank', 3], [52, 57, 'apartment', 3], [53, 57, 'apartment', 3], [53, 58, 'emporium', 3],
      [53, 59, 'townhouse', 3],
      // Domed City Hall on its plaza by the waterfront promenade
      [51, 61, 'park', 2], [52, 61, 'park', 2], [53, 61, 'park', 2], [51, 62, 'park', 2],
      [52, 62, 'town_hall', 3], [53, 62, 'park', 2], [51, 63, 'police_station', 2], [52, 63, 'park', 2],
      [53, 63, 'mayors_manor', 3],
      // Block x55..58 (x=57 kept open beneath the masonry viaduct)
      [55, 49, 'apartment', 3], [56, 49, 'townhouse', 3], [58, 49, 'apartment', 3], [58, 50, 'school', 3],
      [58, 51, 'academy', 3],
      [55, 53, 'apartment', 3], [56, 53, 'townhouse', 3], [58, 53, 'office_tower', 3], [55, 54, 'metro_station', 2],
      [56, 54, 'emporium', 3], [58, 54, 'apartment', 3], [55, 55, 'bank', 3], [56, 55, 'apartment', 3],
      [58, 55, 'park', 2],
      [58, 57, 'office_tower', 3], [58, 58, 'bank', 3], [55, 59, 'apartment', 3], [56, 59, 'apartment', 3],
      [58, 59, 'emporium', 3],
      [55, 61, 'hospital', 3], [56, 61, 'apartment', 3], [55, 62, 'apartment', 3], [56, 62, 'office_tower', 3],
      [55, 63, 'townhouse', 3], [56, 63, 'park', 2], [57, 63, 'park', 2], [58, 63, 'park', 2],
      // Block x60..61
      [60, 49, 'apartment', 3], [61, 49, 'metro_station', 2],
      [60, 53, 'apartment', 3], [61, 53, 'apartment', 3], [60, 54, 'office_tower', 3], [61, 54, 'metro_station', 2],
      [60, 55, 'stock_exchange', 3], [61, 55, 'emporium', 3],
      [60, 59, 'bank', 3], [61, 59, 'office_tower', 3],
      [60, 63, 'apartment', 3], [61, 63, 'emporium', 3],
      // Column x=63
      [63, 49, 'apartment', 3], [63, 50, 'highway_ramp', 2], [63, 51, 'townhouse', 3],
      [63, 53, 'apartment', 3], [63, 54, 'metro_station', 2], [63, 55, 'office_tower', 3],
      [63, 57, 'police_station', 2], [63, 58, 'office_tower', 3], [63, 59, 'apartment', 3],
      [63, 61, 'fire_station', 2], [63, 62, 'apartment', 3], [63, 63, 'office_tower', 3],
      // Row y=65 between the one-way and the promenade
      [51, 65, 'park', 2], [52, 65, 'tavern', 3], [53, 65, 'apartment', 3], [55, 65, 'apartment', 3],
      [56, 65, 'tavern', 3], [57, 65, 'park', 2], [58, 65, 'apartment', 3], [60, 65, 'apartment', 3],
      [61, 65, 'metro_station', 2], [63, 65, 'park', 2],
    ],
    D
  );

  // Seawall quays + downtown ferry pier along the bay (y=67)
  for (let x = 49; x <= 66; x++) {
    if (x === 55) setLot(world, chosen.id, x, 67, 1, 1, 'ferry_terminal', 2, D);
    else if (x === 60) setLot(world, chosen.id, x, 67, 1, 1, 'dock', 2, D);
    else setLot(world, chosen.id, x, 67, 1, 1, 'quay', 2, x <= 64 ? D : H);
  }

  // Highway corridor greens + harbor quarter (x=65..72)
  placeLots(
    [
      [67, 51, 'highway_ramp', 2], [67, 53, 'park', 2], [67, 54, 'parking_garage', 2], [67, 55, 'park', 2],
      [67, 57, 'apartment', 3], [67, 58, 'park', 2], [67, 59, 'substation', 2], [67, 60, 'park', 2],
      [67, 61, 'townhouse', 2],
      [65, 64, 'park', 2], [66, 64, 'park', 2], [65, 65, 'park', 2], [66, 65, 'aqueduct', 2],
      // Container port
      [69, 47, 'warehouse', 2], [70, 47, 'warehouse', 2], [69, 48, 'warehouse', 2], [70, 48, 'factory', 2],
      [71, 49, 'parking_garage', 2], [72, 49, 'quay', 2],
      [69, 51, 'transit_depot', 2], [70, 51, 'workshop', 3], [71, 51, 'warehouse', 2], [72, 51, 'dock', 2],
      [69, 53, 'office_tower', 3], [70, 53, 'bank', 3], [71, 53, 'emporium', 3], [72, 53, 'ferry_terminal', 2],
      [69, 54, 'apartment', 3], [70, 54, 'apartment', 3], [71, 54, 'townhouse', 3], [72, 54, 'quay', 2],
      [69, 55, 'workshop', 3], [70, 55, 'apartment', 3], [71, 55, 'office_tower', 3], [72, 55, 'quay', 2],
      [71, 57, 'villa', 2], [72, 57, 'quay', 2],
      [71, 58, 'apartment', 3], [72, 58, 'quay', 2],
      [69, 59, 'townhouse', 3], [70, 59, 'apartment', 3], [71, 59, 'park', 2], [72, 59, 'quay', 2],
      [71, 60, 'tavern', 3], [72, 60, 'quay', 2],
      [71, 61, 'park', 2], [72, 61, 'quay', 2],
      // Far shore village (x=84..86); x=86 y=52..61 left open as a development tract
      [86, 48, 'villa', 2], [86, 50, 'park', 2], [84, 48, 'quay', 2], [84, 54, 'park', 2],
      [84, 57, 'ferry_terminal', 2], [84, 59, 'quay', 2], [84, 60, 'dock', 2],
      [86, 65, 'villa', 2], [86, 66, 'townhouse', 2], [86, 67, 'apartment', 2], [86, 68, 'park', 2],
      [86, 69, 'townhouse', 2], [86, 70, 'villa', 2], [86, 71, 'apartment', 2],
    ],
    H
  );

  // Hilltop hamlet along the ridge road
  placeLots(
    SHOWCASE_HAMLET.map(([hx, hy, st]) => [hx, hy, st, 2] as const),
    null
  );

  // 7. Elevated Highway decks (2 lanes): N-S down the east side of downtown, then E-W to the bridge
  for (let y = 51; y <= 61; y++) {
    for (const x of [65, 66]) {
      const ht = world.tiles[y + SHOWCASE_OFFSET][x + SHOWCASE_OFFSET];
      ht.ownerCivId = chosen.id;
      if (ht.terrain === 'forest') ht.terrain = 'grass';
      ht.elevatedDeck = {
        kind: 'highway',
        roadDir: x === 65 ? 4 : 0,
        partnerOffset: { x: x === 65 ? 1 : -1, y: 0 },
      };
      ht.waterPipe = true;
    }
  }
  for (let x = 65; x <= 72; x++) {
    for (const y of [62, 63]) {
      const ht = world.tiles[y + SHOWCASE_OFFSET][x + SHOWCASE_OFFSET];
      ht.ownerCivId = chosen.id;
      if (ht.terrain === 'forest' || ht.terrain === 'sand') ht.terrain = 'grass';
      ht.elevatedDeck = {
        kind: 'highway',
        roadDir: y === 62 ? 6 : 2,
        partnerOffset: { x: 0, y: y === 62 ? 1 : -1 },
      };
      ht.waterPipe = true;
    }
  }
  // Ramps descending from the cloverleaf onto surface streets
  world.tiles[50 + SHOWCASE_OFFSET][63 + SHOWCASE_OFFSET].elevatedDeck = { kind: 'highway', isRamp: true, rampConnectDir: 2 };
  world.tiles[51 + SHOWCASE_OFFSET][67 + SHOWCASE_OFFSET].elevatedDeck = { kind: 'highway', isRamp: true, rampConnectDir: 0 };

  // 8. Elevated masonry el-rail viaduct: train station (57,47) → Grand Central (57,61)
  for (let y = 48; y <= 60; y++) {
    const rt = world.tiles[y + SHOWCASE_OFFSET][57 + SHOWCASE_OFFSET];
    rt.ownerCivId = chosen.id;
    rt.elevatedDeck = { kind: 'el_rail', roadDir: 4 };
    rt.waterPipe = true;
  }

  // 9. Subsurface subway network
  for (let x = 51; x <= 63; x++) world.tiles[54 + SHOWCASE_OFFSET][x + SHOWCASE_OFFSET].subwayTunnel = true;
  for (let y = 49; y <= 65; y++) world.tiles[y + SHOWCASE_OFFSET][61 + SHOWCASE_OFFSET].subwayTunnel = true;
  for (let x = 58; x <= 61; x++) world.tiles[62 + SHOWCASE_OFFSET][x + SHOWCASE_OFFSET].subwayTunnel = true;

  // 10. Recompute Territories & Systems, then Register Multi-Modal Transit Lines & Units
  recalculateTerritories(world);
  evaluateCitySystems(world);

  world.createTransitLine({
    civId: chosen.id,
    name: 'Cyan Crosstown Metro',
    mode: 'metro',
    color: '#22d3ee',
    from: pt(51, 54),
    to: pt(63, 54),
    stops: [pt(55, 54), pt(61, 54)],
    fleetSize: 3,
  });
  world.createTransitLine({
    civId: chosen.id,
    name: 'Magenta Harbor Subway',
    mode: 'metro',
    color: '#f472b6',
    from: pt(61, 49),
    to: pt(61, 65),
    stops: [pt(61, 54), pt(58, 62)],
    fleetSize: 3,
  });
  world.createTransitLine({
    civId: chosen.id,
    name: 'Grand Central Streetcar',
    mode: 'tram',
    color: '#34d399',
    from: pt(49, 60),
    to: pt(64, 60),
    stops: [pt(55, 60), pt(59, 60)],
    fleetSize: 2,
  });
  world.createTransitLine({
    civId: chosen.id,
    name: 'Truss Bridge Express Bus',
    mode: 'bus',
    color: '#fb7185',
    from: pt(50, 52),
    to: pt(85, 52),
    stops: [pt(59, 52), pt(68, 52)],
    fleetSize: 3,
  });
  world.createTransitLine({
    civId: chosen.id,
    name: 'Bayview El',
    mode: 'el_rail',
    color: '#a78bfa',
    from: pt(57, 47),
    to: pt(57, 61),
    fleetSize: 2,
  });
  world.createTransitLine({
    civId: chosen.id,
    name: 'Bayshore Ferry',
    mode: 'ferry',
    color: '#38bdf8',
    from: pt(55, 68),
    to: pt(83, 57),
    fleetSize: 2,
  });

  // Live harbor ships & transit fleet
  world.spawnUnit({
    role: 'cargo_ship',
    civId: chosen.id,
    x: 79.4 + SHOWCASE_OFFSET,
    y: 49.2 + SHOWCASE_OFFSET,
    tx: 74 + SHOWCASE_OFFSET,
    ty: 48 + SHOWCASE_OFFSET,
    state: 'move',
    homeX: 71 + SHOWCASE_OFFSET,
    homeY: 47 + SHOWCASE_OFFSET,
    carryType: 'gold',
    carryAmount: 24,
    hp: 160,
    maxHp: 160,
    attack: 4,
    cooldown: 0,
    era: 3,
    animPhase: 0.2,
    stateTimer: 4,
  });
  world.spawnUnit({
    role: 'ferry',
    civId: chosen.id,
    x: 62.3 + SHOWCASE_OFFSET,
    y: 69.4 + SHOWCASE_OFFSET,
    tx: 83 + SHOWCASE_OFFSET,
    ty: 57 + SHOWCASE_OFFSET,
    state: 'move',
    homeX: 55 + SHOWCASE_OFFSET,
    homeY: 67 + SHOWCASE_OFFSET,
    carryType: 'none',
    carryAmount: 0,
    hp: 110,
    maxHp: 110,
    attack: 0,
    cooldown: 0,
    era: 3,
    animPhase: 1.1,
    stateTimer: 3,
  });
  world.spawnUnit({
    role: 'tram',
    civId: chosen.id,
    x: 56.4 + SHOWCASE_OFFSET,
    y: 60.1 + SHOWCASE_OFFSET,
    tx: 64 + SHOWCASE_OFFSET,
    ty: 60 + SHOWCASE_OFFSET,
    state: 'move',
    homeX: 49 + SHOWCASE_OFFSET,
    homeY: 60 + SHOWCASE_OFFSET,
    carryType: 'none',
    carryAmount: 0,
    hp: 90,
    maxHp: 90,
    attack: 0,
    cooldown: 0,
    era: 3,
    animPhase: 0.4,
    stateTimer: 2,
  });
  world.spawnUnit({
    role: 'bus',
    civId: chosen.id,
    x: 77.2 + SHOWCASE_OFFSET,
    y: 52.1 + SHOWCASE_OFFSET,
    tx: 85 + SHOWCASE_OFFSET,
    ty: 52 + SHOWCASE_OFFSET,
    state: 'move',
    homeX: 50 + SHOWCASE_OFFSET,
    homeY: 52 + SHOWCASE_OFFSET,
    carryType: 'none',
    carryAmount: 0,
    hp: 80,
    maxHp: 80,
    attack: 0,
    cooldown: 0,
    era: 3,
    animPhase: 0.9,
    stateTimer: 2,
  });

  // Guarantee clean initial utility state across showcase city
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      if (t.ownerCivId === chosen.id && t.structure !== 'none') {
        t.powered = true;
        t.watered = true;
        t.missingUtility = 'none';
        t.waterPipe = true;
        t.buildProgress = 100;
      }
    }
  }

  chosen.residents = 880;
  world.infiniteMana = false;
  world.recalculatePopAndCap();

  // Seed curated Maritime exhibition in Midtown Museum (55,50) + 1 unslotted vault relic + countryside ruins
  const museumPt = pt(55, 50);
  chosen.archaeology = {
    artifacts: [
      {
        id: 'art-showcase-mar-1',
        name: 'Amphora of Tides',
        theme: 'sunken_maritime',
        source: 'ruins',
        discoveredTick: 0,
        slottedAt: { x: museumPt.x, y: museumPt.y, structure: 'museum' },
      },
      {
        id: 'art-showcase-mar-2',
        name: 'Sunken Brass Sextant',
        theme: 'sunken_maritime',
        source: 'tunnel',
        discoveredTick: 0,
        slottedAt: { x: museumPt.x, y: museumPt.y, structure: 'museum' },
      },
      {
        id: 'art-showcase-mar-3',
        name: 'Nautilus Harbor Compass',
        theme: 'sunken_maritime',
        source: 'ruins',
        discoveredTick: 0,
        slottedAt: { x: museumPt.x, y: museumPt.y, structure: 'museum' },
      },
      {
        id: 'art-showcase-vault-1',
        name: 'Helios Diadem',
        theme: 'ancient_solar',
        source: 'tunnel',
        discoveredTick: 0,
      },
    ],
    slots: [],
    activeSetCount: 0,
    totalTourismBonus: 0,
    totalLoreBonus: 0,
    totalFaithBonus: 0,
    tunnelTilesExcavated: 14,
    lastTunnelArtifactTileCount: 12,
  };

  for (const [rx, ry, rSeed] of [
    [28, 48, 9101],
    [94, 44, 9102],
    [96, 68, 9103],
    [60, 26, 9104],
  ] as const) {
    const rt = world.tiles[ry + SHOWCASE_OFFSET]?.[rx + SHOWCASE_OFFSET];
    if (
      rt &&
      rt.elevation >= 1 &&
      rt.elevation <= 2 &&
      rt.terrain !== 'water' &&
      rt.terrain !== 'deep_water' &&
      rt.structure === 'none' &&
      rt.ownerCivId === null
    ) {
      rt.structure = 'ruins';
      rt.hp = STRUCTURE_DEFS.ruins.maxHp;
      rt.maxHp = STRUCTURE_DEFS.ruins.maxHp;
      rt.buildProgress = 100;
      rt.ruinArtifactSeed = rSeed;
      rt.excavated = undefined;
    }
  }

  styleShowcaseParks(world.tiles);
  world.rebuildTradeRoutes();
  syncCivWorkforceAndDemographicsForInit(world, chosen);
  syncCivTourismForInit(world, chosen);
  evaluateCitySystems(world);
  world.markAllRenderDirty();
  // Prevent startup dilemma modal blur & street festival bunting when showcase metropolis loads
  for (const dilemmaId of ['worlds_fair', 'grand_festival', 'merchant_armada']) {
    if (!world.resolvedDilemmaIds.includes(dilemmaId)) world.resolvedDilemmaIds.push(dilemmaId);
  }
  if (world.activeDilemma && !world.resolvedDilemmaIds.includes(world.activeDilemma.id)) {
    world.resolvedDilemmaIds.push(world.activeDilemma.id);
  }
  for (const d of world.pendingDilemmas) {
    if (!world.resolvedDilemmaIds.includes(d.id)) world.resolvedDilemmaIds.push(d.id);
  }
  world.activeDilemma = null;
  world.pendingDilemmas = [];
  world.pendingPetition = null;
  chosen.festivalTimer = 0;
  world.festivalTimer = 0;
  world.addChronicle(
    'New Simtropolis Bay stands ready: terraced limestone hills, a tunnel-fed cloverleaf, a sweeping elevated highway onto the strait suspension bridge, Grand Central and a busy container harbor await your command.',
    'good',
    chosen.capital
  );
  return world;
}

/**
 * Gives the showcase's parks styles that fit their surroundings (plazas-and-parks, 2026-11-30), so the demo
 * city shows the park styles: among offices and shops a town or market square, among homes a playground or a
 * formal garden, elsewhere classic parks and the odd sports court. Deterministic (tile hash); every tile of a
 * multi-tile park takes its origin's choice.
 */
function styleShowcaseParks(tiles: Tile[][]): void {
  const N = tiles.length;
  const hash = (x: number, y: number): number => {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const pick = (x: number, y: number): ParkStyle => {
    let commercial = 0, residential = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const n = tiles[y + dy]?.[x + dx];
        if (!n) continue;
        if (n.zone === 'residential') residential++;
        else if (n.structure !== 'none' && n.structure !== 'road' && n.structure !== 'park') commercial++; // shops, offices, civic
      }
    }
    const r = hash(x, y);
    if (commercial >= 3 && commercial >= residential) return r < 0.6 ? 'town_square' : 'market_square';
    if (residential >= 5) return r < 0.45 ? 'playground' : r < 0.8 ? 'garden' : 'classic';
    return r < 0.75 ? 'classic' : 'sports';
  };
  // One style per connected cluster of park tiles: adjacent 1x1 parks form one big park, and mixing styles
  // across it reads as a patchwork. Clusters of 3+ tiles take a style that repeats well tile by tile (each tile
  // is its own lot, so a repeated town square would show a grid of fountains).
  const seen = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      if (seen[y * N + x] || tiles[y][x].structure !== 'park') continue;
      const comp: Tile[] = [];
      const stack = [y * N + x];
      seen[y * N + x] = 1;
      let lots = 0;
      while (stack.length) {
        const k = stack.pop()!;
        const cx = k % N, cy = (k / N) | 0;
        const t = tiles[cy][cx];
        comp.push(t);
        if (!t.multiTileOrigin || (t.multiTileOrigin.x === cx && t.multiTileOrigin.y === cy)) lots++;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= N || ny >= N || seen[ny * N + nx] || tiles[ny][nx].structure !== 'park') continue;
          seen[ny * N + nx] = 1;
          stack.push(ny * N + nx);
        }
      }
      const style: ParkStyle = lots >= 3 ? (hash(x, y) < 0.5 ? 'garden' : 'classic') : pick(x, y);
      for (const t of comp) t.parkStyle = style === 'classic' ? undefined : style;
    }
  }
}
