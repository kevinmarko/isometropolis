/**
 * Pedestrian network: which road tiles carry a sidewalk and where zebra crossings belong.
 * Pure (no three.js / DOM). The road builder draws zebras from these sites; walkers can use isWalkableRoad.
 */
import { roadWidthSpec } from '../render3d/roads/splines.ts';
import { isDiagonalOverpass, overpassAxis } from './constants.ts';
import type { Tile } from '../types.ts';

export type CrosswalkKind = 'junction' | 'midblock';
export type CrosswalkArm = 'N' | 'E' | 'S' | 'W' | 'C';

export interface CrosswalkSite {
  /** Tile coordinates. */
  x: number;
  y: number;
  /** Axis of the road being crossed (the zebra bars run along it). */
  axis: 'NS' | 'EW';
  kind: CrosswalkKind;
  /** Which edge of the tile a junction crossing sits on; 'C' (tile centre) for mid-block ones. */
  arm: CrosswalkArm;
}

/** A tile with a sidewalk that pedestrians may walk along: surface streets, bridges, pedestrian streets, roundabouts. */
export function isWalkableRoad(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.elevatedDeck || t.isTunnel || t.tunnelTube) return false;
  switch (t.structure) {
    case 'pedestrian_street':
    case 'roundabout':
      return true;
    case 'road':
    case 'bridge':
    case 'drawbridge':
      return roadWidthSpec(t.roadStyle ?? 'cobble', t.level).hasSidewalk && !t.drawbridgeOpen;
    default:
      return false;
  }
}

/**
 * A tile where a street passes under (or over) an expressway on a different level: pedestrians cannot cross at grade
 * and no zebra belongs there. True for the highway overpass tiles (straight or diagonal drags).
 */
export function isGradeSeparatedCrossing(t: Tile | undefined): boolean {
  if (!t) return false;
  return overpassAxis(t) !== null || isDiagonalOverpass(t);
}

/** Tiles on which a zebra may be painted. */
function canHostCrosswalk(t: Tile | undefined): boolean {
  if (!t || !isWalkableRoad(t)) return false;
  if (t.structure !== 'road' && t.structure !== 'roundabout') return false;
  if (t.hasRailCrossing || t.hasOverpass || isGradeSeparatedCrossing(t)) return false;
  return true;
}

const ARMS: ReadonlyArray<{ dx: number; dy: number; bit: number; arm: CrosswalkArm; axis: 'NS' | 'EW' }> = [
  { dx: 0, dy: -1, bit: 1, arm: 'N', axis: 'NS' },
  { dx: 1, dy: 0, bit: 2, arm: 'E', axis: 'EW' },
  { dx: 0, dy: 1, bit: 4, arm: 'S', axis: 'NS' },
  { dx: -1, dy: 0, bit: 8, arm: 'W', axis: 'EW' },
];

function walkableArmMask(tiles: Tile[][], x: number, y: number): number {
  let m = 0;
  for (const a of ARMS) if (isWalkableRoad(tiles[y + a.dy]?.[x + a.dx])) m |= a.bit;
  return m;
}

function hash3(a: number, b: number, c: number): number {
  let h = (Math.imul(a + 7, 374761393) ^ Math.imul(b + 13, 668265263) ^ Math.imul(c + 3, 1103515245)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** A plain straight street tile with exactly the two walkable arms of its axis and no diagonals. */
function isStraightHost(tiles: Tile[][], x: number, y: number, axisMask: number): boolean {
  const t = tiles[y]?.[x];
  if (!t || t.structure !== 'road' || !canHostCrosswalk(t)) return false;
  if (t.diagEdges) return false;
  return walkableArmMask(tiles, x, y) === axisMask;
}

const MIN_RUN = 4;
const MID_SPACING = 5;

/** Indices (within a straight run of `len` tiles) that get a mid-block zebra: the middle, then every 5 tiles. */
function midblockIndices(len: number, sx: number, sy: number, ns: boolean): number[] {
  if (len < MIN_RUN) return [];
  const jitter = (hash3(sx, sy, ns ? 1 : 2) % 3) - 1;
  const mid = Math.max(1, Math.min(len - 2, Math.floor(len / 2) + (len >= 6 ? jitter : 0)));
  const out: number[] = [];
  for (let i = mid; i >= 1; i -= MID_SPACING) out.push(i);
  for (let i = mid + MID_SPACING; i <= len - 2; i += MID_SPACING) out.push(i);
  return out;
}

/** Crosswalk sites belonging to a single tile. Pure; agrees with crosswalkSites() over the same tile grid. */
export function crosswalkSitesAtTile(
  tiles: Tile[][],
  x: number,
  y: number,
  runMemo?: Map<number, number>
): CrosswalkSite[] {
  const t = tiles[y]?.[x];
  if (!t || !canHostCrosswalk(t)) return [];
  const mask = walkableArmMask(tiles, x, y);
  const count = (mask & 1 ? 1 : 0) + (mask & 2 ? 1 : 0) + (mask & 4 ? 1 : 0) + (mask & 8 ? 1 : 0);
  const out: CrosswalkSite[] = [];

  const straightNS = mask === 5;
  const straightEW = mask === 10;
  if (t.structure === 'roundabout' || count >= 3 || (count === 2 && !straightNS && !straightEW)) {
    for (const a of ARMS) if (mask & a.bit) out.push({ x, y, axis: a.axis, kind: 'junction', arm: a.arm });
    return out;
  }
  if ((!straightNS && !straightEW) || t.diagEdges) return out;
  if (t.hasBusStop || t.manualStopKind || t.hasSubwayStation) return out;

  // Mid-block: locate this tile's straight run along its axis.
  const ns = straightNS;
  const dx = ns ? 0 : 1;
  const dy = ns ? 1 : 0;
  const axisMask = ns ? 5 : 10;
  // runMemo (one per chunk build): tile -> its run's start + length, so a run is walked once, not once per tile.
  const memoKey = (y * 4096 + x) * 2 + (ns ? 1 : 0);
  let sx = x;
  let sy = y;
  let len = 0;
  const memo = runMemo?.get(memoKey);
  if (memo !== undefined) {
    const start = memo >> 10;
    len = memo & 1023;
    if (ns) sy = start;
    else sx = start;
  } else {
    while (isStraightHost(tiles, sx - dx, sy - dy, axisMask)) {
      sx -= dx;
      sy -= dy;
    }
    for (let cx = sx, cy = sy; isStraightHost(tiles, cx, cy, axisMask); cx += dx, cy += dy) len++;
    if (runMemo) {
      const packed = ((ns ? sy : sx) << 10) | len;
      for (let k = 0, cx = sx, cy = sy; k < len; k++, cx += dx, cy += dy) runMemo.set((cy * 4096 + cx) * 2 + (ns ? 1 : 0), packed);
    }
  }
  const idx = ns ? y - sy : x - sx;
  if (midblockIndices(len, sx, sy, ns).includes(idx)) {
    out.push({ x, y, axis: ns ? 'NS' : 'EW', kind: 'midblock', arm: 'C' });
  }
  return out;
}

let cacheTiles: Tile[][] | null = null;
let cacheVersion: number | undefined;
let cacheSites: CrosswalkSite[] = [];

/** All crosswalk sites on the map. Pass a version (e.g. renderDirtyVersion) to reuse results while tiles are unchanged. */
export function crosswalkSites(tiles: Tile[][], version?: number): CrosswalkSite[] {
  if (version !== undefined && cacheTiles === tiles && cacheVersion === version) return cacheSites;
  const out: CrosswalkSite[] = [];
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    for (let x = 0; x < row.length; x++) {
      const st = row[x].structure;
      if (st !== 'road' && st !== 'roundabout') continue;
      for (const site of crosswalkSitesAtTile(tiles, x, y)) out.push(site);
    }
  }
  if (version !== undefined) {
    cacheTiles = tiles;
    cacheVersion = version;
    cacheSites = out;
  }
  return out;
}
