/**
 * Ground expressways never meet at grade. When a highway-style road drag makes two expressways cross (X) or one end
 * against the side of another (T), the engine turns the junction into a grade-separated interchange: the 4x4
 * cloverleaf for a crossing, the 3x3 T for a side join, both centred on the junction tile (`elevatedDeck.atGrade`).
 * This file only finds the junctions and their orientation; WorldState.gradeSeparateExpressways builds them.
 */
import { isGroundExpressway, overpassAxis } from './constants.ts';
import type { CardinalDir8, Coord, Tile } from '../types.ts';

export interface ExpresswayJunction {
  x: number;
  y: number;
  kind: 'X' | 'T';
  /** Flyover axis: the dragged road for an X, the through road for a T. */
  upper: 'NS' | 'EW';
  /** T only: the side (world direction from the junction) the joining road comes in from. */
  stemDir?: CardinalDir8;
}

const DIRS: ReadonlyArray<{ d: CardinalDir8; dx: number; dy: number }> = [
  { d: 0, dx: 0, dy: -1 },
  { d: 2, dx: 1, dy: 0 },
  { d: 4, dx: 0, dy: 1 },
  { d: 6, dx: -1, dy: 0 },
];

const axisOf = (d: CardinalDir8): 'NS' | 'EW' => (d === 0 || d === 4 ? 'NS' : 'EW');

function carriesExpresswayAlong(t: Tile | undefined, axis: 'NS' | 'EW'): boolean {
  return isGroundExpressway(t) || overpassAxis(t) === axis;
}

/**
 * An expressway arm leaving the junction towards `d`: the neighbour carries an expressway that runs that way (it
 * continues beyond, or was dragged along that axis). A parallel expressway one tile over is not an arm.
 */
function isArm(tiles: Tile[][], x: number, y: number, dx: number, dy: number, d: CardinalDir8): boolean {
  const axis = axisOf(d);
  const n = tiles[y + dy]?.[x + dx];
  if (!carriesExpresswayAlong(n, axis)) return false;
  if (carriesExpresswayAlong(tiles[y + 2 * dy]?.[x + 2 * dx], axis)) return true;
  const rd = n!.roadDir;
  return rd !== undefined && rd % 2 === 0 && axisOf(rd) === axis;
}

/** Junctions the drag made: its own tiles, plus the tile just past each end (a drag that stops against a road). */
export function findExpresswayJunctions(tiles: Tile[][], drag: Coord[]): ExpresswayJunction[] {
  if (drag.length === 0) return [];
  const key = (x: number, y: number): number => y * 100000 + x;
  const inDrag = new Set(drag.map((c) => key(c.x, c.y)));
  const candidates: Coord[] = [...drag];
  for (const [end, prev] of [
    [drag[drag.length - 1], drag[drag.length - 2]],
    [drag[0], drag[1]],
  ] as const) {
    if (!end || !prev) continue;
    const sx = Math.sign(end.x - prev.x);
    const sy = Math.sign(end.y - prev.y);
    if (sx === 0 || sy === 0) candidates.push({ x: end.x + sx, y: end.y + sy });
  }

  const out: ExpresswayJunction[] = [];
  const seen = new Set<number>();
  for (const c of candidates) {
    const k = key(c.x, c.y);
    if (seen.has(k)) continue;
    seen.add(k);
    if (!isGroundExpressway(tiles[c.y]?.[c.x])) continue;
    const arms = DIRS.filter(({ d, dx, dy }) => isArm(tiles, c.x, c.y, dx, dy, d));
    if (arms.length < 3) continue;
    // It has to join the drag to some other road, not just sit in the middle of the drag
    const armInDrag = arms.map(({ dx, dy }) => inDrag.has(key(c.x + dx, c.y + dy)));
    if (!armInDrag.some(Boolean) || armInDrag.every(Boolean)) continue;
    if (arms.length === 4) {
      // The road dragged through passes over: its arms are the ones in the drag
      const dragArm = arms.find((_a, i) => armInDrag[i])!;
      out.push({ x: c.x, y: c.y, kind: 'X', upper: axisOf(dragArm.d) });
      continue;
    }
    const has = (d: CardinalDir8): boolean => arms.some((a) => a.d === d);
    const upper: 'NS' | 'EW' = has(0) && has(4) ? 'NS' : 'EW';
    const stem = arms.find((a) => axisOf(a.d) !== upper)!;
    out.push({ x: c.x, y: c.y, kind: 'T', upper, stemDir: stem.d });
  }
  return out;
}

/** Footprint origins to try, best first: the 3x3 T centres on the junction; the 4x4 has four ways to hold it. */
export function junctionOrigins(j: ExpresswayJunction): Coord[] {
  if (j.kind === 'T') return [{ x: j.x - 1, y: j.y - 1 }];
  return [
    { x: j.x - 1, y: j.y - 1 },
    { x: j.x - 2, y: j.y - 1 },
    { x: j.x - 1, y: j.y - 2 },
    { x: j.x - 2, y: j.y - 2 },
  ];
}

/**
 * The T's joining side in the interchange's local frame (getCloverleafPaths draws the T loops on local +x): local +x
 * is world east under a north-south flyover and world south under an east-west one.
 */
export function stemLocalSide(j: ExpresswayJunction): 1 | -1 {
  return j.upper === 'NS' ? (j.stemDir === 6 ? -1 : 1) : j.stemDir === 0 ? -1 : 1;
}
