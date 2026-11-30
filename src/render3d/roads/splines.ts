/**
 * Pure math, topology, spline, and deck-height helpers for M1 transport geometry,
 * M3 dynamic vehicles/transit, and unit tests.
 *
 * ZERO `three` or DOM imports — runs deterministically in Node/Vitest and browser.
 */
import { elRailRampFraction } from '../../sim/elRailRamps.ts';
import { elRailArms, elRailDeckHeightAt, elRailNodeY } from './elRailProfile.ts';
import { CardinalDir8, MAP_SIZE, RoadStyle, Tile } from '../../types.ts';
import { getMultiTileSize } from '../../sim/constants.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import {
  BRIDGE_DECK_Y,
  HIGHWAY_DECK_H,
  ROAD_LIFT,
  groundHeightAt,
  isWaterTile,
  tileBaseY,
  tileCornerHeights,
} from '../coords3d.ts';

export type Vec3 = [number, number, number];
export type DeckLayer = 'auto' | 'surface' | 'bridge' | 'highway' | 'el_rail';
export type ArmDirName = 'N' | 'E' | 'S' | 'W' | 'NE' | 'SE' | 'SW' | 'NW';

export interface RoadTileTopology {
  tx: number;
  ty: number;
  /** World-space orthogonal arm bitmask: N=1 (0,-1), E=2 (+1,0), S=4 (0,+1), W=8 (-1,0). */
  orthoMask: number;
  /** World-space diagonal bitmask from tile.diagEdges & reciprocal neighbors: NE=1, SE=2, SW=4, NW=8. */
  diagMask: number;
  armCount: number;
  isBend: boolean;
  isStraightNS: boolean;
  isStraightWE: boolean;
  isCulDeSac: boolean;
  railMask: number;
  canalMask: number;
  deckMask: number;
}

export interface RoadSplineResult {
  centerline: Vec3[];
  arms: Array<{ dir: ArmDirName; pts: Vec3[] }>;
  topology: RoadTileTopology;
}

export interface BridgeSpanInfo {
  groupId: number | undefined;
  axis: 'NS' | 'EW';
  spanLen: number;
  indexInSpan: number;
  latMin: number;
  latMax: number;
  isLatPrimary: boolean;
  isStartShore: boolean;
  isEndShore: boolean;
  isStartElevated: boolean;
  isEndElevated: boolean;
  startElevY: number;
  endElevY: number;
  startCoord: { x: number; y: number };
  endCoord: { x: number; y: number };
  towerIndices: number[];
  /** Set when this tile is the bend of an L bridge: the two same-bridge neighbour directions it joins (N=0, E=2, S=4, W=6). */
  cornerArms?: [CardinalDir8, CardinalDir8];
}

export interface CloverleafPaths {
  origin: { x: number; y: number };
  w: number;
  h: number;
  baseY: number;
  upperAxis: 'NS' | 'EW';
  upperDeck: Vec3[];
  lowerDeck: Vec3[];
  loops: Vec3[][];
  slipConnectors: Vec3[][];
  /** Built for ground expressways (ElevatedDeckState.atGrade): single-carriageway flyover centred on the junction. */
  atGrade: boolean;
  /** Geometry centre (the junction tile's centre when atGrade, else the footprint's). */
  centre: { x: number; z: number };
  /** Normalized [u0, u1] intervals along upperDeck where right (+hw, local -x) barrier opens for ramp merges. */
  upperOpenRight?: Array<[number, number]>;
  /** Normalized [u0, u1] intervals along upperDeck where left (-hw, local +x) barrier opens for ramp merges. */
  upperOpenLeft?: Array<[number, number]>;
  /** Normalized [u0, u1] intervals along lowerDeck where +offset (local +z) curb opens for loop merges. */
  lowerOpenPos?: Array<[number, number]>;
  /** Normalized [u0, u1] intervals along lowerDeck where -offset (local -z) curb opens for loop merges. */
  lowerOpenNeg?: Array<[number, number]>;
  /** Exact world [x, z] centres of the cloverleaf loop eyes for landscaping. */
  loopEyes?: Array<[number, number]>;
  /** Clear radius inside each loop eye. */
  loopEyeRadius?: number;
  /** Whether lowerDeck ends inside the interchange on its start/end sides (no connecting street outside). */
  lowerCapStart?: boolean;
  lowerCapEnd?: boolean;
}

export interface RoadWidthSpec {
  kRoad: number;
  kCurb: number;
  hasSidewalk: boolean;
  sidewalkH: number;
  medianHalfW: number;
  barrierHalfW: number;
}

function clampCoord(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(MAP_SIZE - 1e-4, v));
}

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/** Exact terrain triangle Y matching terrain3d.ts:168-174 diagonal split. */
export function terrainTriHeightAt(mesh: TerrainMeshCache, tiles: Tile[][], x: number, z: number): number {
  const cx = clampCoord(x);
  const cz = clampCoord(z);
  const tx = Math.floor(cx);
  const ty = Math.floor(cz);
  const fx = cx - tx;
  const fz = cz - ty;
  const [h00, h10, h11, h01] = tileCornerHeights(mesh, tiles, tx, ty);
  if (Math.abs(h00 - h11) <= Math.abs(h10 - h01)) {
    // Diagonal (0,0)-(1,1): tri (p00, p01, p11) for fz >= fx; tri (p00, p11, p10) for fx > fz
    if (fz >= fx) {
      return h00 + fz * (h01 - h00) + fx * (h11 - h01);
    }
    return h00 + fx * (h10 - h00) + fz * (h11 - h10);
  }
  // Diagonal (1,0)-(0,1): tri (p00, p01, p10) for fx + fz <= 1; tri (p10, p01, p11) for fx + fz > 1
  if (fx + fz <= 1) {
    return h00 + fx * (h10 - h00) + fz * (h01 - h00);
  }
  return h11 + (1 - fx) * (h01 - h11) + (1 - fz) * (h10 - h11);
}

/** Exact road surface height above the rendered piecewise-planar terrain triangles (+ ROAD_LIFT). */
export function surfaceRoadYAt(mesh: TerrainMeshCache, tiles: Tile[][], x: number, z: number): number {
  return terrainTriHeightAt(mesh, tiles, x, z) + ROAD_LIFT;
}

const CORE_ROAD_STRUCTURES = new Set<string>([
  'road',
  'bridge',
  'drawbridge',
  'roundabout',
  'toll_booth',
  'pedestrian_street',
  'gate',
]);

const FRONTAGE_STRUCTURES = new Set<string>([
  'town_hall',
  'dock',
  'airdock',
  'ferry_terminal',
  'cargo_seaport',
  'transit_depot',
  'metro_station',
  'train_station',
  'grand_central',
]);

function isTunnelInterior(t: Tile | undefined): boolean {
  return Boolean(t && t.isTunnel && !t.tunnelTube?.isPortal);
}

function isSurfaceRoadLike(t: Tile | undefined): boolean {
  if (!t || isTunnelInterior(t)) return false;
  return CORE_ROAD_STRUCTURES.has(t.structure);
}

interface InterchangeCrossSpec {
  /** World Y (when upperNS) or world X (when !upperNS) centreline of the lower cross road. */
  crossCenter: number;
  /** Row indices (when upperNS) or column indices (when !upperNS) that connect to external streets. */
  connectIndices: number[];
  /** Whether a road connects on the negative local-X flank (West when upperNS, North when !upperNS). */
  hasNeg: boolean;
  /** Whether a road connects on the positive local-X flank (East when upperNS, South when !upperNS). */
  hasPos: boolean;
  /** Stem side (+1 or -1 in local X) for 3x3 T-interchanges. */
  stemSign: 1 | -1;
}

function resolveInterchangeCrossSpec(
  tiles: Tile[][],
  nt: Tile,
  ox: number,
  oy: number,
  w: number,
  h: number,
  upperNS: boolean,
  dir: CardinalDir8
): InterchangeCrossSpec {
  const isCrossNeighbor = (fx: number, fy: number, bitTowardInterchange: 1 | 2 | 4 | 8): boolean => {
    const f = tiles[fy]?.[fx];
    if (!f || f.structure === 'highway_interchange') return false;
    return isSurfaceRoadLike(f) || isRampConnectedFromDir(f, bitTowardInterchange);
  };
  const isInlineApproach = (fx: number, fy: number, stepOutX: number, stepOutY: number, axisNS: boolean): boolean => {
    const f = tiles[fy]?.[fx];
    if (!f || !isSurfaceRoadLike(f)) return false;
    const beyond = tiles[fy + stepOutY]?.[fx + stepOutX];
    if (beyond && isSurfaceRoadLike(beyond)) return true;
    if (f.roadDir !== undefined) {
      return axisNS ? f.roadDir === 0 || f.roadDir === 4 : f.roadDir === 2 || f.roadDir === 6;
    }
    return false;
  };

  if (w >= 4 && h >= 4) {
    const baseIdx = upperNS ? oy : ox;
    const i0 = baseIdx + 1;
    const i1 = baseIdx + 2;
    const negBit: 1 | 2 | 4 | 8 = upperNS ? 2 : 4;
    const posBit: 1 | 2 | 4 | 8 = upperNS ? 8 : 1;

    const evalIdx = (idx: number) => {
      const nCoord: [number, number] = upperNS ? [ox - 1, idx] : [idx, oy - 1];
      const pCoord: [number, number] = upperNS ? [ox + w, idx] : [idx, oy + h];
      const negHas = isCrossNeighbor(nCoord[0], nCoord[1], negBit);
      const posHas = isCrossNeighbor(pCoord[0], pCoord[1], posBit);
      const negInline =
        negHas && isInlineApproach(nCoord[0], nCoord[1], upperNS ? -1 : 0, upperNS ? 0 : -1, !upperNS);
      const posInline =
        posHas && isInlineApproach(pCoord[0], pCoord[1], upperNS ? 1 : 0, upperNS ? 0 : 1, !upperNS);
      const score = (negHas ? 2 : 0) + (posHas ? 2 : 0) + (negInline ? 3 : 0) + (posInline ? 3 : 0);
      return { negHas, posHas, negInline, posInline, score };
    };

    const e0 = evalIdx(i0);
    const e1 = evalIdx(i1);
    const dualCross = (e0.negInline && e1.negInline) || (e0.posInline && e1.posInline);
    if (dualCross) {
      return {
        crossCenter: baseIdx + 2.0,
        connectIndices: [i0, i1],
        hasNeg: e0.negHas || e1.negHas,
        hasPos: e0.posHas || e1.posHas,
        stemSign: 1,
      };
    }
    if (e0.score === 0 && e1.score === 0) {
      return {
        crossCenter: baseIdx + 2.0,
        connectIndices: [],
        hasNeg: false,
        hasPos: false,
        stemSign: 1,
      };
    }
    const win = e1.score > e0.score ? 1 : 0;
    const winIdx = win === 0 ? i0 : i1;
    const ew = win === 0 ? e0 : e1;
    return {
      crossCenter: winIdx + 0.5,
      connectIndices: [winIdx],
      hasNeg: ew.negHas,
      hasPos: ew.posHas,
      stemSign: 1,
    };
  }

  // 3x3 T-interchange (non-atGrade)
  const midIdx = (upperNS ? oy : ox) + Math.floor((upperNS ? h : w) / 2);
  const negBit: 1 | 2 | 4 | 8 = upperNS ? 2 : 4;
  const posBit: 1 | 2 | 4 | 8 = upperNS ? 8 : 1;
  const nCoord: [number, number] = upperNS ? [ox - 1, midIdx] : [midIdx, oy - 1];
  const pCoord: [number, number] = upperNS ? [ox + w, midIdx] : [midIdx, oy + h];
  const negHas = isCrossNeighbor(nCoord[0], nCoord[1], negBit);
  const posHas = isCrossNeighbor(pCoord[0], pCoord[1], posBit);
  let stemSign: 1 | -1 = dir === 0 || dir === 6 ? -1 : 1;
  if (posHas && !negHas) stemSign = 1;
  else if (negHas && !posHas) stemSign = -1;
  void nt;
  return {
    crossCenter: midIdx + 0.5,
    connectIndices: [midIdx],
    hasNeg: stemSign === -1 && negHas,
    hasPos: stemSign === 1 && posHas,
    stemSign,
  };
}

function isInterchangeCrossConnected(
  tiles: Tile[][],
  nt: Tile,
  nx: number,
  ny: number,
  fromDirFromSelf: 1 | 2 | 4 | 8
): boolean {
  if (nt.structure !== 'highway_interchange') return false;
  const ox = nt.multiTileOrigin?.x ?? nx;
  const oy = nt.multiTileOrigin?.y ?? ny;
  const sz = getMultiTileSize(nt);
  const dir = (nt.elevatedDeck?.roadDir ?? nt.roadDir ?? 4) as CardinalDir8;
  const upperNS = dir === 0 || dir === 4;
  const ag = nt.elevatedDeck?.atGrade;
  if (ag) {
    // Ground-expressway interchange: both roads leave it on the junction's row and column; a T has no arm on the
    // side away from its joining road. `side` is the interchange's side facing the approaching tile.
    const ns = fromDirFromSelf === 1 || fromDirFromSelf === 4;
    if (ns ? nx !== ag.x : ny !== ag.y) return false;
    if (ns === upperNS || ag.stem === undefined) return true;
    const side = fromDirFromSelf === 1 ? 4 : fromDirFromSelf === 4 ? 0 : fromDirFromSelf === 2 ? 6 : 2;
    const stemWorld = upperNS ? (ag.stem > 0 ? 2 : 6) : ag.stem > 0 ? 4 : 0;
    return side === stemWorld;
  }
  const spec = resolveInterchangeCrossSpec(tiles, nt, ox, oy, sz.w, sz.h, upperNS, dir);
  if (upperNS) {
    // Self is West of interchange (fromDirFromSelf === 2 -> East) or East of interchange (fromDirFromSelf === 8 -> West)
    if (fromDirFromSelf === 2) return spec.hasNeg && spec.connectIndices.includes(ny);
    if (fromDirFromSelf === 8) return spec.hasPos && spec.connectIndices.includes(ny);
    return false;
  }
  // Self is North of interchange (fromDirFromSelf === 4 -> South) or South of interchange (fromDirFromSelf === 1 -> North)
  if (fromDirFromSelf === 4) return spec.hasNeg && spec.connectIndices.includes(nx);
  if (fromDirFromSelf === 1) return spec.hasPos && spec.connectIndices.includes(nx);
  return false;
}

function isRampConnectedFromDir(nt: Tile, dirFromSelfToNeighbor: 1 | 2 | 4 | 8): boolean {
  if (nt.structure !== 'highway_ramp' && !nt.elevatedDeck?.isRamp) return false;
  if (nt.elevatedDeck?.kind === 'el_rail') return false; // AD9 el-rail ramps carry trains, never a road arm
  const rdir = nt.elevatedDeck?.rampConnectDir;
  if (rdir === undefined) return true;
  // Neighbor's low end is opposite to rampConnectDir
  const oppDir = ((rdir + 4) % 8) as CardinalDir8;
  // dirFromSelfToNeighbor points from self -> neighbor; low-end match means neighbor's low side faces opp(dirFromSelfToNeighbor)
  const dirToCardinal: Record<1 | 2 | 4 | 8, CardinalDir8> = { 1: 4, 2: 6, 4: 0, 8: 2 };
  return oppDir === dirToCardinal[dirFromSelfToNeighbor] || rdir === dirToCardinal[dirFromSelfToNeighbor];
}

function isRailConnectable(t: Tile | undefined): boolean {
  if (!t || isTunnelInterior(t)) return false;
  return (
    t.structure === 'rail_track' ||
    t.structure === 'rail_bridge' ||
    t.structure === 'train_station' ||
    t.structure === 'grand_central' ||
    t.structure === 'freight_depot' ||
    t.structure === 'transit_portal' ||
    Boolean(t.hasRailCrossing) ||
    t.elevatedDeck?.kind === 'el_rail'
  );
}

/**
 * Whether the ground track on `self` draws an arm into the rail-connectable neighbour `nt` at (nx, ny), a step
 * (dx, dy) away. A viaduct standing over a street or open ground is not ground track: a ramp joins along its own
 * axis, and a level deck only where it ends (a T or L at grade). Track passing under a viaduct ignores the deck.
 */
function isGroundRailArm(tiles: Tile[][], self: Tile | undefined, nt: Tile, nx: number, ny: number, dx: number): boolean {
  const d = nt.elevatedDeck;
  if (d?.kind !== 'el_rail' || isRailConnectable({ ...nt, elevatedDeck: undefined })) return true;
  if (d.isRamp) return (d.rampConnectDir === 2 || d.rampConnectDir === 6) === (dx !== 0);
  if (self?.elevatedDeck && !self.elevatedDeck.isRamp) return false;
  return elRailArms(tiles, nx, ny).filter(Boolean).length <= 1;
}

function isCanalWaterConn(t: Tile | undefined): boolean {
  if (!t) return false;
  return (
    isWaterTile(t) ||
    t.structure === 'canal' ||
    t.structure === 'drawbridge' ||
    t.structure === 'dock' ||
    t.structure === 'ferry_terminal' ||
    t.structure === 'cargo_seaport'
  );
}

function popcount4(mask: number): number {
  let c = 0;
  if (mask & 1) c++;
  if (mask & 2) c++;
  if (mask & 4) c++;
  if (mask & 8) c++;
  return c;
}

const DIVIDED_LANE_STYLES = new Set<string>([
  'highway',
  'highway_elevated',
  'one_way',
  'avenue_4lane',
  'tree_avenue',
]);

function orthoAxisOfDir(dir: CardinalDir8 | undefined): 'NS' | 'EW' | null {
  if (dir === 0 || dir === 4) return 'NS';
  if (dir === 2 || dir === 6) return 'EW';
  return null;
}

/**
 * True when orthogonally adjacent surface `road` tiles `self` at (tx, ty) and `nt` at (tx + dx, ty + dy)
 * are parallel side-by-side directional/divided carriageways running along the axis perpendicular to (dx, dy),
 * with no at-grade cross-street traversing the corridor at this row/column.
 */
export function isParallelDividedLanePair(
  tiles: Tile[][],
  self: Tile | undefined,
  tx: number,
  ty: number,
  nt: Tile | undefined,
  dx: number,
  dy: number
): boolean {
  if (!self || !nt) return false;
  if (self.structure !== 'road' || nt.structure !== 'road') return false;
  if (isTunnelInterior(self) || isTunnelInterior(nt)) return false;
  const sStyle = self.roadStyle ?? 'cobble';
  const nStyle = nt.roadStyle ?? 'cobble';
  if (!DIVIDED_LANE_STYLES.has(sStyle) || !DIVIDED_LANE_STYLES.has(nStyle)) return false;

  const stepAxis: 'NS' | 'EW' = dx !== 0 ? 'EW' : 'NS';
  const runAxis: 'NS' | 'EW' = stepAxis === 'EW' ? 'NS' : 'EW';
  if (orthoAxisOfDir(self.roadDir) !== runAxis || orthoAxisOfDir(nt.roadDir) !== runAxis) return false;

  // Require self to continue inline on at least one side along runAxis so isolated 1-tile turn stubs still link
  const rdx = runAxis === 'EW' ? 1 : 0;
  const rdy = runAxis === 'NS' ? 1 : 0;
  const inlineA = tiles[ty - rdy]?.[tx - rdx];
  const inlineB = tiles[ty + rdy]?.[tx + rdx];
  const hasInline =
    isSurfaceRoadLike(inlineA) ||
    isSurfaceRoadLike(inlineB) ||
    Boolean(inlineA && (inlineA.structure === 'highway_ramp' || inlineA.structure === 'highway_interchange' || inlineA.tunnelTube?.isPortal)) ||
    Boolean(inlineB && (inlineB.structure === 'highway_ramp' || inlineB.structure === 'highway_interchange' || inlineB.tunnelTube?.isPortal));
  if (!hasInline) return false;

  // Under an expressway overpass, cross-streets pass underneath via overpassCrossMask, never as an at-grade highway arm.
  if (self.hasOverpass || nt.hasOverpass) return true;

  const isSameParallelLane = (ct: Tile | undefined): boolean =>
    Boolean(
      ct &&
        ct.structure === 'road' &&
        !isTunnelInterior(ct) &&
        DIVIDED_LANE_STYLES.has(ct.roadStyle ?? 'cobble') &&
        orthoAxisOfDir(ct.roadDir) === runAxis
    );

  // Walk past contiguous parallel lanes on both flanks: if a non-parallel road/ramp/interchange meets the corridor
  // at-grade here, keep lateral connectivity open across the crossing row/column.
  const hasExternalCrossOnSide = (sx: number, sy: number, stepX: number, stepY: number, towardBit: 1 | 2 | 4 | 8): boolean => {
    let cx = sx;
    let cy = sy;
    for (let k = 0; k < 4; k++) {
      const f = tiles[cy]?.[cx];
      if (!f) return false;
      if (isSameParallelLane(f)) {
        if (f.hasOverpass) return false;
        cx += stepX;
        cy += stepY;
        continue;
      }
      return (
        isSurfaceRoadLike(f) ||
        isRampConnectedFromDir(f, towardBit) ||
        isInterchangeCrossConnected(tiles, f, cx, cy, towardBit)
      );
    }
    return false;
  };

  const backBit: 1 | 2 | 4 | 8 = dx === 1 ? 8 : dx === -1 ? 2 : dy === 1 ? 1 : 4;
  const fwdBit: 1 | 2 | 4 | 8 = dx === 1 ? 2 : dx === -1 ? 8 : dy === 1 ? 4 : 1;
  if (
    hasExternalCrossOnSide(tx - dx, ty - dy, -dx, -dy, backBit) ||
    hasExternalCrossOnSide(tx + 2 * dx, ty + 2 * dy, dx, dy, fwdBit)
  ) {
    return false;
  }
  return true;
}

export function computeRoadTileTopology(tiles: Tile[][], tx: number, ty: number): RoadTileTopology {
  const safeTx = Number.isFinite(tx) ? tx : 0;
  const safeTy = Number.isFinite(ty) ? ty : 0;
  const self = tiles[safeTy]?.[safeTx];
  const selfTunnelInterior = isTunnelInterior(self);
  const selfIsRamp = self?.structure === 'highway_ramp' || Boolean(self?.elevatedDeck?.isRamp);
  const rampDir = selfIsRamp ? (self?.elevatedDeck?.rampConnectDir ?? inferRampConnectDir(tiles, safeTx, safeTy)) : 2;
  const rampAxisMask =
    !selfIsRamp ? 15 : rampDir === 0 || rampDir === 4 ? 5 : rampDir === 2 || rampDir === 6 ? 10 : 0;
  const rampHighBit =
    !selfIsRamp ? 0 : rampDir === 0 ? 1 : rampDir === 2 ? 2 : rampDir === 4 ? 4 : rampDir === 6 ? 8 : 0;

  const dirs: ReadonlyArray<{ dx: number; dy: number; bit: 1 | 2 | 4 | 8 }> = [
    { dx: 0, dy: -1, bit: 1 }, // N
    { dx: 1, dy: 0, bit: 2 },  // E
    { dx: 0, dy: 1, bit: 4 },  // S
    { dx: -1, dy: 0, bit: 8 }, // W
  ];

  let orthoMask = 0;
  let coreRoadMask = 0;
  let frontageMask = 0;
  let railMask = 0;
  let canalMask = 0;
  let deckMask = 0;

  const selfDeckKind = self?.elevatedDeck?.kind;

  for (const { dx, dy, bit } of dirs) {
    const nx = safeTx + dx;
    const ny = safeTy + dy;
    const nt = tiles[ny]?.[nx];
    if (!nt) continue;

    if (!selfTunnelInterior) {
      if (selfIsRamp) {
        if ((bit & rampAxisMask) !== 0) {
          const isHighConn =
            bit === rampHighBit &&
            (nt.elevatedDeck?.kind === 'highway' ||
              nt.structure === 'highway_interchange' ||
              nt.structure === 'highway_ramp' ||
              nt.structure === 'bridge');
          const roadConn =
            isHighConn ||
            isSurfaceRoadLike(nt) ||
            isRampConnectedFromDir(nt, bit) ||
            isInterchangeCrossConnected(tiles, nt, nx, ny, bit);
          if (roadConn) orthoMask |= bit;
        }
      } else {
        const roadConn =
          (isSurfaceRoadLike(nt) && !isParallelDividedLanePair(tiles, self, safeTx, safeTy, nt, dx, dy)) ||
          isRampConnectedFromDir(nt, bit) ||
          isInterchangeCrossConnected(tiles, nt, nx, ny, bit);
        if (roadConn) coreRoadMask |= bit;
        else if (FRONTAGE_STRUCTURES.has(nt.structure)) frontageMask |= bit;
      }
    }

    if (isRailConnectable(nt) && !selfTunnelInterior && isGroundRailArm(tiles, self, nt, nx, ny, dx)) {
      railMask |= bit;
    }

    if (isCanalWaterConn(nt)) {
      canalMask |= bit;
    }

    if (selfIsRamp) {
      if (
        bit === rampHighBit &&
        (nt.elevatedDeck?.kind === 'highway' ||
          nt.structure === 'highway_interchange' ||
          nt.structure === 'highway_ramp' ||
          nt.structure === 'bridge')
      ) {
        deckMask |= bit;
      }
    } else if (selfDeckKind === 'highway') {
      const nDeck =
        nt.elevatedDeck?.kind === 'highway' ||
        nt.structure === 'highway_ramp' ||
        nt.structure === 'highway_interchange' ||
        (nt.structure === 'bridge' && (nt.bridgeKind === 'suspension' || nt.roadStyle === 'highway' || nt.roadStyle === 'highway_elevated')) ||
        Boolean(nt.tunnelTube?.isPortal && nt.tunnelTube.kind === 'road');
      if (nDeck) deckMask |= bit;
    } else if (selfDeckKind === 'el_rail') {
      const nDeck =
        nt.elevatedDeck?.kind === 'el_rail' ||
        nt.structure === 'train_station' ||
        nt.structure === 'grand_central' ||
        nt.structure === 'rail_bridge' ||
        nt.structure === 'rail_track' ||
        nt.structure === 'transit_portal';
      if (nDeck) deckMask |= bit;
    }
  }

  if (!selfTunnelInterior && !selfIsRamp) {
    orthoMask = coreRoadMask;
    // Only extend a road stub into a frontage building (dock, ferry pier, station, depot) when the road
    // genuinely terminates into it — never sprout side-arms across sidewalks on passing through-streets.
    if (frontageMask !== 0) {
      if (coreRoadMask === 0) {
        for (const bit of [1, 2, 4, 8] as const) {
          if ((frontageMask & bit) !== 0) {
            orthoMask = bit;
            break;
          }
        }
      } else if (popcount4(coreRoadMask) === 1) {
        const oppBit = coreRoadMask === 1 ? 4 : coreRoadMask === 2 ? 8 : coreRoadMask === 4 ? 1 : 2;
        if ((frontageMask & oppBit) !== 0) {
          orthoMask |= oppBit;
        }
      }
    }
  }

  let diagMask = 0;
  if (!selfTunnelInterior && self && (!selfIsRamp || (rampDir & 1) === 1)) {
    const diagDefs: ReadonlyArray<{ dx: number; dy: number; bit: 1 | 2 | 4 | 8; opp: 1 | 2 | 4 | 8 }> = [
      { dx: 1, dy: -1, bit: 1, opp: 4 },  // NE <-> SW
      { dx: 1, dy: 1, bit: 2, opp: 8 },   // SE <-> NW
      { dx: -1, dy: 1, bit: 4, opp: 1 },  // SW <-> NE
      { dx: -1, dy: -1, bit: 8, opp: 2 }, // NW <-> SE
    ];
    const selfDiag = self.diagEdges ?? 0;
    const selfIsRail = self.structure === 'rail_track';
    for (const { dx, dy, bit, opp } of diagDefs) {
      const nt = tiles[safeTy + dy]?.[safeTx + dx];
      if (!nt || isTunnelInterior(nt)) continue;
      const netMatch = selfIsRail ? isRailConnectable(nt) : isSurfaceRoadLike(nt);
      if (!netMatch) continue;
      if ((selfDiag & bit) !== 0 || ((nt.diagEdges ?? 0) & opp) !== 0) {
        diagMask |= bit;
      }
    }
  }

  const orthoCount = popcount4(orthoMask);
  const diagCount = popcount4(diagMask);
  const armCount = orthoCount + diagCount;
  const isStraightNS = orthoMask === 5 && diagMask === 0;
  const isStraightWE = orthoMask === 10 && diagMask === 0;
  const isBend = orthoCount === 2 && diagMask === 0 && !isStraightNS && !isStraightWE;
  const isCulDeSac = armCount <= 1;

  return {
    tx: safeTx,
    ty: safeTy,
    orthoMask,
    diagMask,
    armCount,
    isBend,
    isStraightNS,
    isStraightWE,
    isCulDeSac,
    railMask,
    canalMask,
    deckMask,
  };
}

export function roadWidthSpec(style: RoadStyle, level: 1 | 2 | 3 = 2): RoadWidthSpec {
  switch (style) {
    case 'dirt':
      return { kRoad: 0.24, kCurb: 0.36, hasSidewalk: false, sidewalkH: 0, medianHalfW: 0, barrierHalfW: 0 };
    case 'cobble':
      return {
        kRoad: level >= 3 ? 0.34 : level === 2 ? 0.31 : 0.28,
        kCurb: 0.44,
        hasSidewalk: true,
        sidewalkH: 0.018,
        medianHalfW: 0,
        barrierHalfW: 0,
      };
    case 'street':
    case 'one_way':
      return {
        kRoad: level >= 3 ? 0.34 : level === 2 ? 0.30 : 0.26,
        kCurb: 0.44,
        hasSidewalk: true,
        sidewalkH: 0.016,
        medianHalfW: 0,
        barrierHalfW: 0,
      };
    case 'tree_avenue':
      return {
        kRoad: 0.35,
        kCurb: 0.45,
        hasSidewalk: true,
        sidewalkH: 0.018,
        medianHalfW: 0.068,
        barrierHalfW: 0,
      };
    case 'bike_green':
      return {
        kRoad: 0.19,
        kCurb: 0.45,
        hasSidewalk: false,
        sidewalkH: 0,
        medianHalfW: 0,
        barrierHalfW: 0,
      };
    case 'bus_lane':
      return {
        kRoad: 0.34,
        kCurb: 0.45,
        hasSidewalk: true,
        sidewalkH: 0.016,
        medianHalfW: 0,
        barrierHalfW: 0,
      };
    case 'bus_tram':
      return {
        kRoad: 0.34,
        kCurb: 0.45,
        hasSidewalk: true,
        sidewalkH: 0.018,
        medianHalfW: 0,
        barrierHalfW: 0,
      };
    case 'avenue_4lane':
      return {
        kRoad: 0.38,
        kCurb: 0.46,
        hasSidewalk: true,
        sidewalkH: 0.018,
        medianHalfW: 0.056,
        barrierHalfW: 0,
      };
    case 'highway':
    case 'highway_elevated':
      return {
        kRoad: 0.40,
        kCurb: 0.47,
        hasSidewalk: false,
        sidewalkH: 0,
        medianHalfW: 0,
        barrierHalfW: 0.04,
      };
  }
}

const RAMP_DIR_STEPS: Record<CardinalDir8, [number, number]> = {
  0: [0, -1],
  1: [1, -1],
  2: [1, 0],
  3: [1, 1],
  4: [0, 1],
  5: [-1, 1],
  6: [-1, 0],
  7: [-1, -1],
};

function inferRampConnectDir(tiles: Tile[][], tx: number, ty: number): CardinalDir8 {
  const dirs: ReadonlyArray<{ dx: number; dy: number; dir: CardinalDir8 }> = [
    { dx: 0, dy: -1, dir: 0 },
    { dx: 1, dy: 0, dir: 2 },
    { dx: 0, dy: 1, dir: 4 },
    { dx: -1, dy: 0, dir: 6 },
  ];
  for (const d of dirs) {
    const nt = tiles[ty + d.dy]?.[tx + d.dx];
    if (nt && (nt.elevatedDeck?.kind === 'highway' || nt.structure === 'highway_interchange' || nt.structure === 'bridge')) {
      return d.dir;
    }
  }
  return 2;
}

export function getRampHeightAt(
  mesh: TerrainMeshCache,
  tiles: Tile[][],
  tx: number,
  ty: number,
  fx: number,
  fz: number
): number {
  const safeTx = Number.isFinite(tx) ? Math.floor(tx) : 0;
  const safeTy = Number.isFinite(ty) ? Math.floor(ty) : 0;
  const sfx = Number.isFinite(fx) ? fx : 0.5;
  const sfz = Number.isFinite(fz) ? fz : 0.5;
  const t = tiles[safeTy]?.[safeTx];
  if (!t) return ROAD_LIFT;
  const dir = t.elevatedDeck?.rampConnectDir ?? inferRampConnectDir(tiles, safeTx, safeTy);
  let s = 0.5;
  if (dir === 0) s = 1 - sfz;
  else if (dir === 2) s = sfx;
  else if (dir === 4) s = sfz;
  else if (dir === 6) s = 1 - sfx;
  else if (dir === 1) s = (sfx + (1 - sfz)) * 0.5;
  else if (dir === 3) s = (sfx + sfz) * 0.5;
  else if (dir === 5) s = ((1 - sfx) + sfz) * 0.5;
  else if (dir === 7) s = ((1 - sfx) + (1 - sfz)) * 0.5;

  const base = tileBaseY(t);
  const lowY = Math.max(base + ROAD_LIFT, surfaceRoadYAt(mesh, tiles, safeTx + 0.5, safeTy + 0.5));
  let highY = base + HIGHWAY_DECK_H;
  const [hdx, hdy] = RAMP_DIR_STEPS[dir];
  const highNt = tiles[safeTy + hdy]?.[safeTx + hdx];
  if (highNt) {
    if ((highNt.elevatedDeck?.kind === 'highway' && !highNt.elevatedDeck.isRamp) || highNt.structure === 'highway_interchange') {
      highY = tileBaseY(highNt) + HIGHWAY_DECK_H;
    } else if (highNt.structure === 'bridge') {
      highY = Math.max(BRIDGE_DECK_Y, base + HIGHWAY_DECK_H);
    }
  }
  const k = smoothstep01(s);
  return lowY + (highY - lowY) * k;
}

function isBridgeLike(t: Tile | undefined): boolean {
  return Boolean(t && (t.structure === 'bridge' || t.structure === 'rail_bridge' || t.structure === 'drawbridge'));
}

function isElevatedHighwayAbutment(t: Tile | undefined, tiles?: Tile[][], dirFromBridgeToTile?: CardinalDir8): boolean {
  if (!t) return false;
  if (t.elevatedDeck?.kind === 'highway' && !t.elevatedDeck.isRamp) return true;
  if (t.structure === 'highway_interchange') return true;
  if (t.structure === 'highway_ramp' || t.elevatedDeck?.isRamp) {
    if (!tiles || dirFromBridgeToTile === undefined) return true;
    const rDir = t.elevatedDeck?.rampConnectDir ?? inferRampConnectDir(tiles, t.x, t.y);
    const towardBridge = ((dirFromBridgeToTile + 4) % 8) as CardinalDir8;
    return rDir === towardBridge;
  }
  return false;
}

export function getBridgeSpanInfo(tiles: Tile[][], tx: number, ty: number): BridgeSpanInfo {
  const self = tiles[ty]?.[tx];
  const groupId = self?.bridgeGroupId;

  const matches = (nt: Tile | undefined): boolean => {
    if (!isBridgeLike(nt)) return false;
    if (groupId !== undefined || nt?.bridgeGroupId !== undefined) {
      return nt?.bridgeGroupId === groupId;
    }
    return nt?.structure === self?.structure;
  };

  // Determine longitudinal span axis
  let ewLen = 1;
  let xMin = tx;
  while (xMin > 0 && matches(tiles[ty]?.[xMin - 1])) { xMin--; ewLen++; }
  let xMax = tx;
  while (xMax + 1 < MAP_SIZE && matches(tiles[ty]?.[xMax + 1])) { xMax++; ewLen++; }

  let nsLen = 1;
  let yMin = ty;
  while (yMin > 0 && matches(tiles[yMin - 1]?.[tx])) { yMin--; nsLen++; }
  let yMax = ty;
  while (yMax + 1 < MAP_SIZE && matches(tiles[yMax + 1]?.[tx])) { yMax++; nsLen++; }

  let axis: 'NS' | 'EW' = 'EW';
  if (ewLen > nsLen) {
    axis = 'EW';
  } else if (nsLen > ewLen) {
    axis = 'NS';
  } else {
    // Tied (e.g. 1x1 or 2x2): check roadDir, orthogonal road/rail approaches, or adjacent shore tiles
    const dir = self?.roadDir;
    if (dir === 0 || dir === 4) axis = 'NS';
    else if (dir === 2 || dir === 6) axis = 'EW';
    else {
      const nN = tiles[ty - 1]?.[tx];
      const nS = tiles[ty + 1]?.[tx];
      const nE = tiles[ty]?.[tx + 1];
      const nW = tiles[ty]?.[tx - 1];
      const isBridgeApproachRoad = (nt: Tile | undefined): boolean =>
        Boolean(
          nt &&
            (nt.structure === 'road' ||
              nt.structure === 'pedestrian_street' ||
              nt.structure === 'roundabout' ||
              nt.structure === 'toll_booth' ||
              nt.structure === 'gate' ||
              nt.structure === 'highway_ramp' ||
              isElevatedHighwayAbutment(nt) ||
              (self?.structure === 'rail_bridge' && isRailConnectable(nt)))
        );
      const nsRoad = isBridgeApproachRoad(nN) || isBridgeApproachRoad(nS);
      const ewRoad = isBridgeApproachRoad(nE) || isBridgeApproachRoad(nW);
      if (nsRoad && !ewRoad) axis = 'NS';
      else if (ewRoad && !nsRoad) axis = 'EW';
      else {
        const isWaterLike = (nt: Tile | undefined): boolean =>
          !nt || isWaterTile(nt) || nt.structure === 'canal';
        const nsLand = !isWaterLike(nN) || !isWaterLike(nS);
        const ewLand = !isWaterLike(nE) || !isWaterLike(nW);
        if (nsLand && !ewLand) axis = 'NS';
      }
    }
  }

  let spanLen: number;
  let indexInSpan: number;
  let startCoord: { x: number; y: number };
  let endCoord: { x: number; y: number };
  let latMin: number;
  let latMax: number;
  let isLatPrimary: boolean;
  let beforeTile: Tile | undefined;
  let afterTile: Tile | undefined;

  if (axis === 'EW') {
    spanLen = ewLen;
    indexInSpan = tx - xMin;
    startCoord = { x: xMin, y: ty };
    endCoord = { x: xMax, y: ty };
    latMin = ty;
    latMax = ty;
    while (latMin > 0 && matches(tiles[latMin - 1]?.[tx])) latMin--;
    while (latMax + 1 < MAP_SIZE && matches(tiles[latMax + 1]?.[tx])) latMax++;
    isLatPrimary = ty === latMin;
    beforeTile = tiles[ty]?.[xMin - 1];
    afterTile = tiles[ty]?.[xMax + 1];
  } else {
    spanLen = nsLen;
    indexInSpan = ty - yMin;
    startCoord = { x: tx, y: yMin };
    endCoord = { x: tx, y: yMax };
    latMin = tx;
    latMax = tx;
    while (latMin > 0 && matches(tiles[ty]?.[latMin - 1])) latMin--;
    while (latMax + 1 < MAP_SIZE && matches(tiles[ty]?.[latMax + 1])) latMax++;
    isLatPrimary = tx === latMin;
    beforeTile = tiles[yMin - 1]?.[tx];
    afterTile = tiles[yMax + 1]?.[tx];
  }

  // Why: the axis above comes from run lengths, so an L bridge's bend tile gets the long leg's axis and the short
  // leg looks unattached. A tile joined to exactly one bridge neighbour on each axis is a corner, whatever the lengths.
  let cornerArms: [CardinalDir8, CardinalDir8] | undefined;
  {
    const ns: CardinalDir8[] = [];
    const ew: CardinalDir8[] = [];
    if (matches(tiles[ty - 1]?.[tx])) ns.push(0);
    if (matches(tiles[ty + 1]?.[tx])) ns.push(4);
    if (matches(tiles[ty]?.[tx + 1])) ew.push(2);
    if (matches(tiles[ty]?.[tx - 1])) ew.push(6);
    // A filled inside diagonal means a wide deck's edge/end tile, not a bend.
    const diag = tiles[ty + (ns[0] === 0 ? -1 : 1)]?.[tx + (ew[0] === 2 ? 1 : -1)];
    if (ns.length === 1 && ew.length === 1 && !matches(diag)) cornerArms = [ns[0], ew[0]];
  }

  const isStartShore = Boolean(beforeTile && !isWaterTile(beforeTile));
  const isEndShore = Boolean(afterTile && !isWaterTile(afterTile));
  const startDirToBefore: CardinalDir8 = axis === 'EW' ? 6 : 0;
  const endDirToAfter: CardinalDir8 = axis === 'EW' ? 2 : 4;
  const isStartElevated = isElevatedHighwayAbutment(beforeTile, tiles, startDirToBefore);
  const isEndElevated = isElevatedHighwayAbutment(afterTile, tiles, endDirToAfter);

  const startElevY = beforeTile
    ? tileBaseY(beforeTile) + (isStartElevated ? HIGHWAY_DECK_H : ROAD_LIFT)
    : BRIDGE_DECK_Y;
  const endElevY = afterTile
    ? tileBaseY(afterTile) + (isEndElevated ? HIGHWAY_DECK_H : ROAD_LIFT)
    : BRIDGE_DECK_Y;

  const towerIndices: number[] = [];
  if (spanLen >= 5) {
    const i0 = Math.min(spanLen - 1, Math.floor(spanLen * 0.22));
    const i1 = Math.min(spanLen - 1, Math.floor(spanLen * 0.78));
    towerIndices.push(i0);
    if (i1 !== i0) towerIndices.push(i1);
  } else if (spanLen >= 2) {
    towerIndices.push(Math.floor((spanLen - 1) / 2));
  } else {
    towerIndices.push(0);
  }

  return {
    groupId,
    axis,
    spanLen,
    indexInSpan,
    latMin,
    latMax,
    isLatPrimary,
    isStartShore,
    isEndShore,
    isStartElevated,
    isEndElevated,
    startElevY,
    endElevY,
    startCoord,
    endCoord,
    towerIndices,
    cornerArms,
  };
}

/**
 * Stateless bridge deck height evaluator reusing a precomputed `BridgeSpanInfo` so bridge/terrain builders
 * do not re-walk the span on every sample point.
 */
export function getBridgeDeckHeightWithInfo(
  mesh: TerrainMeshCache,
  tiles: Tile[][],
  tx: number,
  ty: number,
  fx: number,
  fz: number,
  info: BridgeSpanInfo
): number {
  const t = tiles[ty]?.[tx];
  if (!t) return BRIDGE_DECK_Y;
  const fAxis = info.axis === 'EW' ? fx : fz;
  const s = Math.max(0, Math.min(1, (info.indexInSpan + fAxis) / Math.max(1, info.spanLen)));

  // Sample exact abutment ground/deck heights at the tile boundary seam
  let hStart = info.startElevY;
  if (info.isStartShore && !info.isStartElevated) {
    const ax = info.axis === 'EW' ? info.startCoord.x - 1e-5 : tx + 0.5;
    const az = info.axis === 'NS' ? info.startCoord.y - 1e-5 : ty + 0.5;
    hStart = surfaceRoadYAt(mesh, tiles, ax, az);
  }
  let hEnd = info.endElevY;
  if (info.isEndShore && !info.isEndElevated) {
    const ax = info.axis === 'EW' ? info.endCoord.x + 1 : tx + 0.5;
    const az = info.axis === 'NS' ? info.endCoord.y + 1 : ty + 0.5;
    hEnd = surfaceRoadYAt(mesh, tiles, ax, az);
  }

  // Drawbridge on canal (elevation > 0)
  if (t.structure === 'drawbridge' && t.elevation > 0) {
    const deckH = tileBaseY(t) + 0.08;
    const rampEdge = Math.min(0.35, 0.35 / Math.max(1, info.spanLen));
    if (info.isStartShore && s < rampEdge) {
      return hStart + (deckH - hStart) * smoothstep01(s / rampEdge);
    }
    if (info.isEndShore && s > 1 - rampEdge) {
      return hEnd + (deckH - hEnd) * smoothstep01((1 - s) / rampEdge);
    }
    return deckH;
  }

  // Elevated suspension bridge (e.g. showcase West abutment at 0.9202, East shore at 0.3522)
  if (info.isStartElevated || info.isEndElevated) {
    const highY = Math.max(hStart, hEnd);
    if (info.isStartElevated && info.isEndElevated) {
      return highY;
    }
    if (info.spanLen >= 5) {
      // One long, gentle, monotone descent over the whole crossing (peak grade ~1.25x the average, ~6% on
      // the showcase strait) instead of a level main span with two steep side spans. Half smoothstep /
      // half linear keeps the join with the abutment nearly flat but never starves the middle of slope.
      const k = 0.5 * smoothstep01(s) + 0.5 * s;
      return hStart + (hEnd - hStart) * k;
    }
    const lastTowerS = (info.towerIndices[info.towerIndices.length - 1] + 0.8) / Math.max(1, info.spanLen);
    const firstTowerS = (info.towerIndices[0] + 0.5) / Math.max(1, info.spanLen);
    if (info.isStartElevated && !info.isEndElevated) {
      // Flat/cambered through both towers, smoothly descending after last tower to east shore
      const rampStart = Math.min(0.8, Math.max(0.6, lastTowerS - 0.02));
      if (s <= rampStart) {
        return highY;
      }
      const kl = (s - rampStart) / Math.max(0.05, 1 - rampStart);
      const k = 0.5 * smoothstep01(kl) + 0.5 * kl;
      return highY + (hEnd - highY) * k;
    }
    // End elevated, start surface
    const rampEnd = Math.max(0.2, Math.min(0.4, firstTowerS + 0.02));
    if (s >= rampEnd) {
      return highY;
    }
    const kl = s / Math.max(0.05, rampEnd);
    const k = 0.5 * smoothstep01(kl) + 0.5 * kl;
    return hStart + (highY - hStart) * k;
  }

  // Standard water bridge (steel_truss, stone_arch, causeway, wooden_trestle, drawbridge, rail_bridge)
  const targetMid = Math.max(BRIDGE_DECK_Y, (info.isStartShore ? hStart : 0) + 0.068, (info.isEndShore ? hEnd : 0) + 0.068);
  const rampW = Math.min(0.45, 1.0 / Math.max(1, info.spanLen));
  let y = targetMid;
  if (info.isStartShore && s < rampW) {
    y = hStart + (targetMid - hStart) * smoothstep01(s / rampW);
  } else if (info.isEndShore && s > 1 - rampW) {
    y = hEnd + (targetMid - hEnd) * smoothstep01((1 - s) / rampW);
  }
  const camber = t.bridgeKind === 'causeway' ? 0 : Math.sin(s * Math.PI) * 0.025;
  return y + camber;
}

/**
 * Deterministic deck top Y at continuous world (x, z) for M1 geometry and M3 vehicles/trains.
 */
/** Deck height on an el-rail ramp tile at world (x, z): surface track level at the low end, viaduct deck at the top. */
export function elRailRampHeightAt(mesh: TerrainMeshCache, tiles: Tile[][], x: number, z: number): number {
  const tx = Math.floor(x);
  const ty = Math.floor(z);
  const t = tiles[ty]?.[tx];
  const d = t?.elevatedDeck;
  if (!t || !d) return surfaceRoadYAt(mesh, tiles, x, z);
  // One straight incline between two fixed heights: the ground track at the ramp's foot and the deck at its head.
  // The ground in between (a bank, a step in the terrain) never bends it, and it does not twist across its width.
  const down = d.rampConnectDir ?? 4;
  const ux = down === 2 ? 1 : down === 6 ? -1 : 0;
  const uz = down === 4 ? 1 : down === 0 ? -1 : 0;
  const step = d.rampStep ?? 0;
  const len = d.rampLen ?? 1;
  const footX = tx + ux * step;
  const footY = ty + uz * step;
  const low = surfaceRoadYAt(mesh, tiles, footX + 0.5 + ux * 0.4999, footY + 0.5 + uz * 0.4999);
  const headX = footX - ux * len;
  const headY = footY - uz * len;
  const head = tiles[headY]?.[headX];
  const high =
    head?.elevatedDeck?.kind === 'el_rail' && !head.elevatedDeck.isRamp
      ? elRailNodeY(mesh, tiles, headX, headY)
      : Math.max(tileBaseY(t), groundHeightAt(mesh, tiles, tx + 0.5, ty + 0.5)) + HIGHWAY_DECK_H;
  return low + (high - low) * elRailRampFraction(t, x - tx, z - ty);
}

export function getRoadDeckHeightAt(
  mesh: TerrainMeshCache,
  tiles: Tile[][],
  x: number,
  z: number,
  layer: DeckLayer = 'auto'
): number {
  const cx = clampCoord(x);
  const cz = clampCoord(z);
  const tx = Math.floor(cx);
  const ty = Math.floor(cz);
  const fx = cx - tx;
  const fz = cz - ty;
  const t = tiles[ty]?.[tx];
  if (!t) return ROAD_LIFT;

  // AD9 el-rail ramp (sim/elRailRamps.ts): eased slope from ground track up to the viaduct deck, on every layer
  if (t.elevatedDeck?.kind === 'el_rail' && t.elevatedDeck.isRamp) {
    return elRailRampHeightAt(mesh, tiles, cx, cz);
  }

  if (layer === 'surface') {
    return surfaceRoadYAt(mesh, tiles, cx, cz);
  }

  let resolved: Exclude<DeckLayer, 'auto'> = 'surface';
  if (layer !== 'auto') {
    resolved = layer;
  } else if (
    t.structure === 'highway_interchange' ||
    t.structure === 'highway_ramp' ||
    t.elevatedDeck?.kind === 'highway'
  ) {
    resolved = 'highway';
  } else if (t.elevatedDeck?.kind === 'el_rail') {
    resolved = 'el_rail';
  } else if (isBridgeLike(t)) {
    resolved = 'bridge';
  } else if (t.tunnelTube?.isPortal) {
    // Check if portal meets an elevated highway/interchange outside
    const pDir = t.tunnelTube.portalDir ?? 4;
    const odx = pDir === 2 ? 1 : pDir === 6 ? -1 : 0;
    const odz = pDir === 4 ? 1 : pDir === 0 ? -1 : 0;
    const nt = tiles[ty + odz]?.[tx + odx];
    if (nt && (nt.elevatedDeck?.kind === 'highway' || nt.structure === 'highway_interchange')) {
      return tileBaseY(nt) + HIGHWAY_DECK_H;
    }
    return surfaceRoadYAt(mesh, tiles, cx, cz);
  }

  if (resolved === 'highway' || resolved === 'el_rail') {
    if (t.structure === 'highway_ramp' || t.elevatedDeck?.isRamp) {
      return getRampHeightAt(mesh, tiles, tx, ty, fx, fz);
    }
    if (t.structure === 'highway_interchange') {
      return tileBaseY(t) + HIGHWAY_DECK_H;
    }
    if (t.elevatedDeck?.kind === 'el_rail') return elRailDeckHeightAt(mesh, tiles, cx, cz);
    return Math.max(tileBaseY(t), groundHeightAt(mesh, tiles, cx, cz)) + HIGHWAY_DECK_H;
  }

  if (resolved === 'bridge') {
    return getBridgeDeckHeightWithInfo(mesh, tiles, tx, ty, fx, fz, getBridgeSpanInfo(tiles, tx, ty));
  }

  return surfaceRoadYAt(mesh, tiles, cx, cz);
}

/** Alias exported for M3 & unit test convenience. */
export const getDeckHeightAt = getRoadDeckHeightAt;

/**
 * Unit right-hand lateral offset vector `(rx, rz) = (-dz, dx)` scaled by lane half-offset:
 * `±0.16` on surface roads, `±0.18` on 2-wide elevated highways, `0` on center.
 */
export function getLaneOffset(
  dx: number,
  dz: number,
  kind: 'surface' | 'highway_2wide' | 'center',
  side: 1 | -1 = 1
): [number, number] {
  if (kind === 'center') return [0, 0];
  const sx = Number.isFinite(dx) ? dx : 0;
  const sz = Number.isFinite(dz) ? dz : 0;
  const rawLen = Math.hypot(sx, sz);
  const ux = rawLen > 1e-8 ? sx / rawLen : 0;
  const uz = rawLen > 1e-8 ? sz / rawLen : 1;
  const rx = -uz;
  const rz = ux;
  const dist = kind === 'highway_2wide' ? 0.18 : 0.16;
  return [rx * dist * side + 0, rz * dist * side + 0];
}

function sampleSegment(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  samples: number,
  yFn: (x: number, z: number) => number
): Vec3[] {
  const out: Vec3[] = [];
  const n = Math.max(2, samples);
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const x = x0 + (x1 - x0) * u;
    const z = z0 + (z1 - z0) * u;
    out.push([x, yFn(x, z), z]);
  }
  return out;
}

function sampleQuadBezier(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  samples: number,
  yFn: (x: number, z: number) => number
): Vec3[] {
  const out: Vec3[] = [];
  const n = Math.max(3, samples);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const mt = 1 - t;
    const x = mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0];
    const z = mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1];
    out.push([x, yFn(x, z), z]);
  }
  return out;
}

export function buildRoadSpline(
  tiles: Tile[][],
  mesh: TerrainMeshCache,
  tx: number,
  ty: number,
  opts?: { samplesPerTile?: number; layer?: DeckLayer }
): RoadSplineResult {
  const safeTx = Number.isFinite(tx) ? tx + 0 : 0;
  const safeTy = Number.isFinite(ty) ? ty + 0 : 0;
  const samples = Math.max(3, opts?.samplesPerTile ?? 5);
  const layer = opts?.layer ?? 'auto';
  const topo = computeRoadTileTopology(tiles, safeTx, safeTy);
  const t = tiles[safeTy]?.[safeTx];
  const isRamp = Boolean(t && (t.structure === 'highway_ramp' || t.elevatedDeck?.isRamp));
  const isElevDeck = Boolean(
    t && !isRamp && (t.elevatedDeck?.kind === 'highway' || t.elevatedDeck?.kind === 'el_rail')
  );
  const useElevDeck = isElevDeck && (layer === 'auto' || layer === 'highway' || layer === 'el_rail');

  const cx = safeTx + 0.5;
  const cz = safeTy + 0.5;

  if (isRamp && layer !== 'surface') {
    const dir = t!.elevatedDeck?.rampConnectDir ?? inferRampConnectDir(tiles, safeTx, safeTy);
    const dirVecs: Record<CardinalDir8, [number, number]> = {
      0: [0, -1],
      1: [1, -1],
      2: [1, 0],
      3: [1, 1],
      4: [0, 1],
      5: [-1, 1],
      6: [-1, 0],
      7: [-1, -1],
    };
    const [dx, dz] = dirVecs[dir];
    const centerline: Vec3[] = [];
    for (let i = 0; i <= samples; i++) {
      const u = i / samples;
      const fx = Math.max(0, Math.min(1, 0.5 + dx * (u - 0.5)));
      const fz = Math.max(0, Math.min(1, 0.5 + dz * (u - 0.5)));
      const y = getRampHeightAt(mesh, tiles, safeTx, safeTy, fx, fz);
      centerline.push([safeTx + fx, y, safeTy + fz]);
    }
    const armPairs: Record<CardinalDir8, [ArmDirName, ArmDirName]> = {
      0: ['S', 'N'],
      1: ['SW', 'NE'],
      2: ['W', 'E'],
      3: ['NW', 'SE'],
      4: ['N', 'S'],
      5: ['NE', 'SW'],
      6: ['E', 'W'],
      7: ['SE', 'NW'],
    };
    const [lowArm, highArm] = armPairs[dir];
    const halfSamples = Math.max(2, Math.ceil(samples / 2));
    const sampleArm = (fxEnd: number, fzEnd: number): Vec3[] => {
      const out: Vec3[] = [];
      for (let i = 0; i <= halfSamples; i++) {
        const u = i / halfSamples;
        const fx = 0.5 + (fxEnd - 0.5) * u;
        const fz = 0.5 + (fzEnd - 0.5) * u;
        out.push([safeTx + fx, getRampHeightAt(mesh, tiles, safeTx, safeTy, fx, fz), safeTy + fz]);
      }
      return out;
    };
    const arms: Array<{ dir: ArmDirName; pts: Vec3[] }> = [
      { dir: lowArm, pts: sampleArm(Math.max(0, Math.min(1, 0.5 - dx * 0.5)), Math.max(0, Math.min(1, 0.5 - dz * 0.5))) },
      { dir: highArm, pts: sampleArm(Math.max(0, Math.min(1, 0.5 + dx * 0.5)), Math.max(0, Math.min(1, 0.5 + dz * 0.5))) },
    ];
    return { centerline, arms, topology: topo };
  }

  const effectiveLayer: DeckLayer =
    useElevDeck && layer === 'auto' ? (t!.elevatedDeck!.kind as 'highway' | 'el_rail') : layer;
  const clampTileX = (x: number): number =>
    Number.isFinite(x) ? Math.max(safeTx, Math.min(safeTx + 1 - 1e-5, x)) : safeTx + 0.5;
  const clampTileZ = (z: number): number =>
    Number.isFinite(z) ? Math.max(safeTy, Math.min(safeTy + 1 - 1e-5, z)) : safeTy + 0.5;
  const yFn = (x: number, z: number): number =>
    getRoadDeckHeightAt(mesh, tiles, clampTileX(x), clampTileZ(z), effectiveLayer);
  const mask = useElevDeck
    ? topo.deckMask
    : t?.structure === 'rail_track'
      ? topo.railMask
      : topo.orthoMask;
  const activeDiagMask = useElevDeck ? 0 : topo.diagMask;

  const edgePts: Record<'N' | 'E' | 'S' | 'W' | 'NE' | 'SE' | 'SW' | 'NW', [number, number]> = {
    N: [cx, safeTy],
    E: [safeTx + 1, cz],
    S: [cx, safeTy + 1],
    W: [safeTx, cz],
    NE: [safeTx + 1, safeTy],
    SE: [safeTx + 1, safeTy + 1],
    SW: [safeTx, safeTy + 1],
    NW: [safeTx, safeTy],
  };

  const arms: Array<{ dir: ArmDirName; pts: Vec3[] }> = [];
  const halfSamples = Math.max(2, Math.ceil(samples / 2));

  const orthoBits: ReadonlyArray<[number, ArmDirName]> = [
    [1, 'N'],
    [2, 'E'],
    [4, 'S'],
    [8, 'W'],
  ];
  for (const [bit, dir] of orthoBits) {
    if ((mask & bit) !== 0) {
      arms.push({ dir, pts: sampleSegment(cx, cz, edgePts[dir][0], edgePts[dir][1], halfSamples, yFn) });
    }
  }

  const diagBits: ReadonlyArray<[number, ArmDirName]> = [
    [1, 'NE'],
    [2, 'SE'],
    [4, 'SW'],
    [8, 'NW'],
  ];
  for (const [bit, dir] of diagBits) {
    if ((activeDiagMask & bit) !== 0) {
      arms.push({ dir, pts: sampleSegment(cx, cz, edgePts[dir][0], edgePts[dir][1], halfSamples, yFn) });
    }
  }

  let centerline: Vec3[] = [];
  const orthoCount = popcount4(mask);
  const fallbackDir = (useElevDeck ? t?.elevatedDeck?.roadDir : undefined) ?? t?.roadDir ?? 2;

  if (orthoCount === 2 && activeDiagMask === 0) {
    if (mask === 5) {
      centerline = sampleSegment(cx, safeTy, cx, safeTy + 1, samples, yFn);
    } else if (mask === 10) {
      centerline = sampleSegment(safeTx, cz, safeTx + 1, cz, samples, yFn);
    } else {
      // 90-degree bend
      const active = orthoBits.filter(([b]) => (mask & b) !== 0).map(([, d]) => d);
      centerline = sampleQuadBezier(edgePts[active[0]], [cx, cz], edgePts[active[1]], samples + 1, yFn);
    }
  } else if (orthoCount === 0 && activeDiagMask === 5) {
    centerline = sampleSegment(safeTx, safeTy + 1, safeTx + 1, safeTy, samples, yFn); // SW -> NE
  } else if (orthoCount === 0 && activeDiagMask === 10) {
    centerline = sampleSegment(safeTx, safeTy, safeTx + 1, safeTy + 1, samples, yFn); // NW -> SE
  } else if (arms.length === 1) {
    const a = arms[0];
    const ep = edgePts[a.dir];
    centerline = sampleSegment(ep[0], ep[1], cx, cz, halfSamples, yFn);
  } else if (arms.length === 0) {
    if (fallbackDir === 0 || fallbackDir === 4) centerline = sampleSegment(cx, safeTy + 0.15, cx, safeTy + 0.85, samples, yFn);
    else centerline = sampleSegment(safeTx + 0.15, cz, safeTx + 0.85, cz, samples, yFn);
  } else {
    // 3-way or 4-way or mixed: use primary axis
    const hasNS = (mask & 5) === 5;
    const hasWE = (mask & 10) === 10;
    if (hasWE || (!hasNS && (fallbackDir === 2 || fallbackDir === 6))) {
      centerline = sampleSegment(safeTx, cz, safeTx + 1, cz, samples, yFn);
    } else {
      centerline = sampleSegment(cx, safeTy, cx, safeTy + 1, samples, yFn);
    }
  }

  return { centerline, arms, topology: topo };
}

function catmullRom2D(pts: Array<[number, number]>, samplesPerSeg: number): Array<[number, number]> {
  if (pts.length < 3) return pts.slice();
  const out: Array<[number, number]> = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const fx =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const fz =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([fx, fz]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Expressway overpass (a ground expressway tile with hasOverpass): how far its deck rises over the cross road. */
export const OVERPASS_LIFT = 0.34;
/** The deck comes back to grade over this much of each approach tile. */
export const OVERPASS_RAMP = 0.9;

export function getCloverleafPaths(tile: Tile, _mesh: TerrainMeshCache, tiles: Tile[][]): CloverleafPaths {
  const ox = tile.multiTileOrigin?.x ?? tile.x;
  const oy = tile.multiTileOrigin?.y ?? tile.y;
  const sz = getMultiTileSize(tile);
  const w = sz.w;
  const h = sz.h;
  const baseY = tileBaseY(tile);
  const upperY = baseY + HIGHWAY_DECK_H;
  const lowerY = baseY + ROAD_LIFT;
  const dir = (tile.elevatedDeck?.roadDir ?? tile.roadDir ?? 4) as CardinalDir8;
  const upperNS = dir === 0 || dir === 4;
  const ag = tile.elevatedDeck?.atGrade;
  const crossSpec = ag ? null : resolveInterchangeCrossSpec(tiles, tile, ox, oy, w, h, upperNS, dir);
  const cx = ag ? ag.x + 0.5 : upperNS ? ox + w * 0.5 : crossSpec!.crossCenter;
  const cz = ag ? ag.y + 0.5 : upperNS ? crossSpec!.crossCenter : oy + h * 0.5;

  const toWorld = (lx: number, lz: number): [number, number] =>
    upperNS ? [cx + lx, cz + lz] : [cx - lz, cz + lx];

  // Upper flyover along local Z; lower cross along local X
  const upperDeck: Vec3[] = [];
  const lowerDeck: Vec3[] = [];
  const loops: Vec3[][] = [];
  const slipConnectors: Vec3[][] = [];
  const upperOpenRight: Array<[number, number]> = [];
  const upperOpenLeft: Array<[number, number]> = [];
  const lowerOpenPos: Array<[number, number]> = [];
  const lowerOpenNeg: Array<[number, number]> = [];
  const loopEyes: Array<[number, number]> = [];
  let loopEyeRadius = 0.095;
  let lowerCapStart = false;
  let lowerCapEnd = false;

  const [x0Extent, x1Extent] = upperNS ? [ox - cx, ox + w - cx] : [oy - cz, oy + h - cz];
  const [z0Extent, z1Extent] = upperNS ? [oy - cz, oy + h - cz] : [cx - ox - w, cx - ox];
  let lxStart = x0Extent;
  let lxEnd = x1Extent;

  if (ag) {
    // Footprint extent in local coords: the junction need not sit in the middle of a 4x4
    const PLATEAU = 0.5;
    const RAMP = Math.max(0.01, Math.min(-z0Extent, z1Extent) - PLATEAU);
    const elevatedPast = (lz: number): boolean => {
      const [wx, wz] = toWorld(0, lz);
      const nt = tiles[Math.floor(wz)]?.[Math.floor(wx)];
      return Boolean(nt && (nt.structure === 'highway_ramp' || (nt.elevatedDeck?.kind === 'highway' && nt.structure !== 'highway_interchange')));
    };
    const keepUp = [elevatedPast(z0Extent - 0.5), elevatedPast(z1Extent + 0.5)];
    // 8 samples a tile, so the junction centre, plateau ends and ramp feet fall on samples
    const steps = Math.max(2, Math.round((z1Extent - z0Extent) * 8));
    for (let i = 0; i <= steps; i++) {
      const lz = z0Extent + ((z1Extent - z0Extent) * i) / steps;
      const fall = keepUp[lz < 0 ? 0 : 1] ? 0 : smoothstep01((Math.abs(lz) - PLATEAU) / RAMP);
      const [ux, uz] = toWorld(0, lz);
      upperDeck.push([ux, upperY + (lowerY - upperY) * fall, uz]);
    }
    // The lower road crosses the whole footprint (X), or only comes in from the joining side to just under the
    // flyover (T)
    const stem = ag.stem;
    lxStart = stem === 1 ? 0.2 : x0Extent;
    lxEnd = stem === -1 ? -0.2 : x1Extent;
    lowerCapStart = stem === 1;
    lowerCapEnd = stem === -1;
    const lowerSteps = Math.max(4, Math.round((lxEnd - lxStart) * 8));
    for (let i = 0; i <= lowerSteps; i++) {
      const [lx, lz] = toWorld(lxStart + ((lxEnd - lxStart) * i) / lowerSteps, 0);
      lowerDeck.push([lx, lowerY, lz]);
    }
  } else {
    const deckSteps = 16;
    for (let i = 0; i <= deckSteps; i++) {
      const lz = z0Extent + ((z1Extent - z0Extent) * i) / deckSteps;
      const [ux, uz] = toWorld(0, lz);
      upperDeck.push([ux, upperY, uz]);
    }
    if (w >= 4 && h >= 4) {
      lxStart = crossSpec!.hasNeg ? x0Extent : Math.max(x0Extent + 0.35, -1.52);
      lxEnd = crossSpec!.hasPos ? x1Extent : Math.min(x1Extent - 0.35, 1.52);
      lowerCapStart = !crossSpec!.hasNeg;
      lowerCapEnd = !crossSpec!.hasPos;
    } else {
      const st = crossSpec!.stemSign;
      if (st > 0) {
        lxStart = -0.22;
        lxEnd = crossSpec!.hasPos ? x1Extent : Math.min(x1Extent - 0.16, 1.34);
        lowerCapStart = true;
        lowerCapEnd = !crossSpec!.hasPos;
      } else {
        lxStart = crossSpec!.hasNeg ? x0Extent : Math.max(x0Extent + 0.16, -1.34);
        lxEnd = 0.22;
        lowerCapStart = !crossSpec!.hasNeg;
        lowerCapEnd = true;
      }
    }
    const lowerSteps = 16;
    for (let i = 0; i <= lowerSteps; i++) {
      const lx = lxStart + ((lxEnd - lxStart) * i) / lowerSteps;
      const [wx, wz] = toWorld(lx, 0);
      lowerDeck.push([wx, lowerY, wz]);
    }
  }

  const pushInterval = (arr: Array<[number, number]>, a: number, b: number): void => {
    const lo = Math.max(0, Math.min(1, Math.min(a, b)));
    const hi = Math.max(0, Math.min(1, Math.max(a, b)));
    if (hi - lo > 1e-3) arr.push([lo, hi]);
  };
  const upperU = (lz: number): number => (lz - z0Extent) / Math.max(1e-6, z1Extent - z0Extent);
  const lowerU = (lx: number): number => (lx - lxStart) / Math.max(1e-6, lxEnd - lxStart);

  if (w >= 4 && h >= 4) {
    // 4 classic 270-degree cloverleaf loop ramps, one per quadrant (mirror-symmetric around (cx, cz)).
    // Each loop merges tangentially out of/into the flyover gore and lower cross-road gore with zero stub caps,
    // oriented clockwise for true right-hand-drive traffic (NW/SE ascend lower->upper; NE/SW descend upper->lower).
    const LOOP_R = ag ? 0.28 : 0.30;
    const LANE_U = ag ? 0.68 : 1.08;
    const LANE_V = ag ? 0.58 : 0.44;
    const uMerge = ag ? 0.30 : 0.76;
    const vMergeStart = 0.14;
    const vMergeDone = 0.46;
    const vLowMerge = ag ? 0.24 : 0.22;
    const uLowMergeDone = ag ? 0.46 : 0.96;
    const ccU = LANE_U + LOOP_R;
    const ccV = LANE_V + LOOP_R;
    loopEyeRadius = ag ? 0.085 : 0.12;

    interface LoopSample {
      u: number;
      v: number;
      /** 0 = upperY, 1 = lowerY; exact endpoints 0 and 1, recessed 1.5mm inside deck overlap zones. */
      gradeFrac: number;
      recessUpper: boolean;
      recessLower: boolean;
    }
    const quadSamples: LoopSample[] = [];
    const legASteps = 6;
    for (let i = 0; i <= legASteps; i++) {
      const f = i / legASteps;
      const v = vMergeStart + (ccV - vMergeStart) * f;
      const tOut = smoothstep01((v - vMergeStart) / (vMergeDone - vMergeStart));
      const u = uMerge + (LANE_U - uMerge) * tOut;
      quadSamples.push({
        u,
        v,
        gradeFrac: v <= vMergeDone ? 0 : smoothstep01((v - vMergeDone) / Math.max(0.05, ccV - vMergeDone)) * 0.06,
        recessUpper: i > 0 && v < vMergeDone,
        recessLower: false,
      });
    }
    const arcSegs = 24;
    for (let i = 1; i <= arcSegs; i++) {
      const f = i / arcSegs;
      const th = Math.PI - 1.5 * Math.PI * f;
      quadSamples.push({
        u: ccU + Math.cos(th) * LOOP_R,
        v: ccV + Math.sin(th) * LOOP_R,
        gradeFrac: 0.06 + 0.91 * smoothstep01(Math.min(1, f / 0.92)),
        recessUpper: false,
        recessLower: false,
      });
    }
    const legBSteps = 6;
    for (let i = 1; i <= legBSteps; i++) {
      const f = i / legBSteps;
      const u = ccU + (uLowMergeDone - ccU) * f;
      const tIn = smoothstep01(f);
      const v = LANE_V + (vLowMerge - LANE_V) * tIn;
      quadSamples.push({
        u,
        v,
        gradeFrac: i === legBSteps ? 1 : 0.97 + 0.03 * smoothstep01(f),
        recessUpper: false,
        recessLower: i < legBSteps && v < 0.43,
      });
    }

    for (const [sx, szSign] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      loopEyes.push(toWorld(ccU * sx, ccV * szSign));
      const pts: Vec3[] = quadSamples.map((s) => {
        let y = upperY + (lowerY - upperY) * s.gradeFrac;
        if (s.recessUpper) y -= 0.0015;
        else if (s.recessLower) y -= 0.0012;
        const [wx, wz] = toWorld(s.u * sx, s.v * szSign);
        return [wx, y, wz];
      });
      // Clockwise right-hand-drive travel: NW (-1,-1) and SE (+1,+1) climb lower->upper; NE and SW descend upper->lower.
      if (sx * szSign > 0) pts.reverse();
      loops.push(pts);

      // Open flyover & lower-road barriers across each loop's merge gore
      const uGapA = upperU(vMergeStart * szSign);
      const uGapB = upperU((vMergeDone + 0.04) * szSign);
      if (sx < 0) pushInterval(upperOpenRight, uGapA, uGapB);
      else pushInterval(upperOpenLeft, uGapA, uGapB);

      const lGapA = lowerU((uLowMergeDone - 0.04) * sx);
      const lGapB = lowerU((ccU - 0.04) * sx);
      if (szSign > 0) pushInterval(lowerOpenPos, lGapA, lGapB);
      else pushInterval(lowerOpenNeg, lGapA, lGapB);
    }

    // Detect adjacent highway_ramp tiles along the 4x4 perimeter whose rampConnectDir points INTO this interchange,
    // and emit tangential elevated slip connectors merging smoothly into the outer flyover lane.
    const fcx = ox + w * 0.5;
    const fcz = oy + h * 0.5;
    const toFootWorld = (fx: number, fz: number): [number, number] =>
      upperNS ? [fcx + fx, fcz + fz] : [fcx - fz, fcz + fx];
    const footToUpperLz = (fz: number): number =>
      upperNS ? fcz + fz - cz : cx - (fcx - fz);

    const checkRampPointingIn = (fx: number, fz: number, expectedFootDir: 'posX' | 'negX' | 'posZ' | 'negZ'): boolean => {
      const [wx, wz] = toFootWorld(fx, fz);
      const rx = Math.floor(wx);
      const rz = Math.floor(wz);
      const nt = tiles[rz]?.[rx];
      if (!nt || (nt.structure !== 'highway_ramp' && !(nt.elevatedDeck?.isRamp && nt.elevatedDeck.kind !== 'el_rail'))) {
        return false;
      }
      const rDir = nt.elevatedDeck?.rampConnectDir ?? inferRampConnectDir(tiles, rx, rz);
      const expDir: CardinalDir8 =
        expectedFootDir === 'posX'
          ? upperNS ? 2 : 4
          : expectedFootDir === 'negX'
            ? upperNS ? 6 : 0
            : expectedFootDir === 'negZ'
              ? upperNS ? 0 : 2
              : upperNS ? 4 : 6;
      return rDir === expDir;
    };

    const slipSpecs: ReadonlyArray<{
      checkFoot: [number, number];
      expectDir: 'posX' | 'negX' | 'posZ' | 'negZ';
      side: 'right' | 'left';
      openFz: [number, number];
      ctrlFoot: Array<[number, number]>;
    }> = [
      {
        // West-South perimeter ramp climbing +fx (e.g. showcase (63, 50) -> merges tangentially into SB lane)
        checkFoot: [-2.5, 1.5],
        expectDir: 'posX',
        side: 'right',
        openFz: [1.58, 1.95],
        ctrlFoot: [
          [-2.02, 1.5],
          [-1.62, 1.51],
          [-1.22, 1.58],
          [-0.90, 1.72],
          [-0.68, 1.88],
          [-0.64, 1.99],
        ],
      },
      {
        // South-East perimeter ramp climbing -fz (e.g. showcase (67, 51) -> S-curves tangentially into NB lane)
        checkFoot: [1.5, 2.5],
        expectDir: 'negZ',
        side: 'left',
        openFz: [1.34, 1.76],
        ctrlFoot: [
          [1.5, 2.02],
          [1.49, 1.88],
          [1.30, 1.73],
          [0.96, 1.58],
          [0.70, 1.45],
          [0.64, 1.34],
        ],
      },
      {
        // East-North perimeter ramp climbing -fx (-> merges tangentially into NB lane)
        checkFoot: [2.5, -1.5],
        expectDir: 'negX',
        side: 'left',
        openFz: [-1.95, -1.58],
        ctrlFoot: [
          [2.02, -1.5],
          [1.62, -1.51],
          [1.22, -1.58],
          [0.90, -1.72],
          [0.68, -1.88],
          [0.64, -1.99],
        ],
      },
      {
        // North-West perimeter ramp climbing +fz (-> S-curves tangentially into SB lane)
        checkFoot: [-1.5, -2.5],
        expectDir: 'posZ',
        side: 'right',
        openFz: [-1.76, -1.34],
        ctrlFoot: [
          [-1.5, -2.02],
          [-1.49, -1.88],
          [-1.30, -1.73],
          [-0.96, -1.58],
          [-0.70, -1.45],
          [-0.64, -1.34],
        ],
      },
      {
        // West-North perimeter ramp climbing +fx (oriented perimeter -> flyover)
        checkFoot: [-2.5, -1.5],
        expectDir: 'posX',
        side: 'right',
        openFz: [-1.95, -1.52],
        ctrlFoot: [
          [-2.02, -1.5],
          [-1.62, -1.51],
          [-1.22, -1.58],
          [-0.90, -1.72],
          [-0.68, -1.86],
          [-0.64, -1.96],
        ],
      },
      {
        // East-South perimeter ramp climbing -fx (oriented perimeter -> flyover)
        checkFoot: [2.5, 1.5],
        expectDir: 'negX',
        side: 'left',
        openFz: [1.52, 1.95],
        ctrlFoot: [
          [2.02, 1.5],
          [1.62, 1.51],
          [1.22, 1.58],
          [0.90, 1.72],
          [0.68, 1.86],
          [0.64, 1.96],
        ],
      },
      {
        // South-West perimeter ramp climbing -fz (oriented perimeter -> flyover)
        checkFoot: [-1.5, 2.5],
        expectDir: 'negZ',
        side: 'right',
        openFz: [1.34, 1.76],
        ctrlFoot: [
          [-1.5, 2.02],
          [-1.49, 1.88],
          [-1.30, 1.73],
          [-0.96, 1.58],
          [-0.70, 1.45],
          [-0.64, 1.34],
        ],
      },
      {
        // North-East perimeter ramp climbing +fz (oriented perimeter -> flyover)
        checkFoot: [1.5, -2.5],
        expectDir: 'posZ',
        side: 'left',
        openFz: [-1.76, -1.34],
        ctrlFoot: [
          [1.5, -2.02],
          [1.49, -1.88],
          [1.30, -1.73],
          [0.96, -1.58],
          [0.70, -1.45],
          [0.64, -1.34],
        ],
      },
    ];

    for (const spec of ag ? [] : slipSpecs) {
      if (checkRampPointingIn(spec.checkFoot[0], spec.checkFoot[1], spec.expectDir)) {
        const dense = catmullRom2D(spec.ctrlFoot, 4);
        slipConnectors.push(
          dense.map(([fx, fz], idx) => {
            const [wx, wz] = toFootWorld(fx, fz);
            const insideFlyover = Math.abs(fx) < 0.96 && idx > 0;
            return [wx, insideFlyover ? upperY - 0.0015 : upperY, wz];
          })
        );
        const u0 = upperU(footToUpperLz(spec.openFz[0]));
        const u1 = upperU(footToUpperLz(spec.openFz[1]));
        if (spec.side === 'right') pushInterval(upperOpenRight, u0, u1);
        else pushInterval(upperOpenLeft, u0, u1);
      }
    }
  } else {
    // 3x3 T-interchange: 2 directional curved ramp connectors joining the stem road smoothly into the flyover.
    const halfCtrl: Array<[number, number]> = ag
      ? [
          [1.18, 0.1],
          [1.22, 0.48],
          [1.04, 0.9],
          [0.72, 1.06],
          [0.4, 0.56],
          [0.3, 0.18],
        ]
      : [
          [1.16, 0.12],
          [1.24, 0.48],
          [1.16, 0.9],
          [0.92, 1.16],
          [0.78, 0.92],
          [0.74, 0.52],
        ];
    const sxSign: 1 | -1 = ag ? (ag.stem ?? 1) : crossSpec!.stemSign;
    for (const szSign of [-1, 1] as const) {
      const ctrl = halfCtrl.map(([px, pz]): [number, number] => [px * sxSign, pz * szSign]);
      const dense = catmullRom2D(ctrl, 4);
      const pts: Vec3[] = dense.map(([lx, lz], idx) => {
        const u = idx / Math.max(1, dense.length - 1);
        let y = lowerY + (upperY - lowerY) * smoothstep01(u);
        if (idx > 0 && idx < dense.length - 1 && (u < 0.15 || u > 0.85)) y -= 0.0012;
        const [wx, wz] = toWorld(lx, lz);
        return [wx, y, wz];
      });
      // One ramp climbs onto the flyover, the opposite ramp descends onto the joining stem
      if (sxSign * szSign < 0) pts.reverse();
      loops.push(pts);

      const uGap0 = upperU((ag ? 0.1 : 0.42) * szSign);
      const uGap1 = upperU((ag ? 0.58 : 0.98) * szSign);
      if (sxSign < 0) pushInterval(upperOpenRight, uGap0, uGap1);
      else pushInterval(upperOpenLeft, uGap0, uGap1);

      const lGap0 = lowerU(0.88 * sxSign);
      const lGap1 = lowerU(1.28 * sxSign);
      if (szSign > 0) pushInterval(lowerOpenPos, lGap0, lGap1);
      else pushInterval(lowerOpenNeg, lGap0, lGap1);
    }
  }

  return {
    origin: { x: ox, y: oy },
    w,
    h,
    baseY,
    upperAxis: upperNS ? 'NS' : 'EW',
    upperDeck,
    lowerDeck,
    loops,
    slipConnectors,
    atGrade: Boolean(ag),
    centre: { x: cx, z: cz },
    upperOpenRight,
    upperOpenLeft,
    lowerOpenPos,
    lowerOpenNeg,
    loopEyes,
    loopEyeRadius,
    lowerCapStart,
    lowerCapEnd,
  };
}
