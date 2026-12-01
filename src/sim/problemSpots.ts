/**
 * Where a city-wide problem actually is on the map, so a "What to Build Next" card can jump there and outline it.
 */
import type { Coord, Tile } from '../types.ts';

export type ProblemKind = 'plague' | 'trash' | 'road' | 'power' | 'water';

/** Trash on a tile from this load up counts as piled (the same line the building inspector's Smart Fix uses). */
export const PILED_TRASH_LOAD = 55;
/** The outline drawn after a jump covers the problem tiles within this many tiles of the target. */
export const PROBLEM_MARK_RADIUS = 12;

const BLOCK = 8;

export function isProblemTile(t: Tile, kind: ProblemKind): boolean {
  if (kind === 'plague') return t.plagueTimer > 0;
  if (kind === 'trash') return (t.wasteLoad ?? 0) >= PILED_TRASH_LOAD;
  return t.missingUtility === kind;
}

/**
 * The tile to jump to: a real problem tile in the middle of the worst area (the 8x8 block holding the most of them,
 * with its 8 neighbours). Undefined when there are none.
 */
export function worstProblemSpot(spots: readonly Coord[]): Coord | undefined {
  if (spots.length === 0) return undefined;
  const counts = new Map<string, number>();
  let bx = 0;
  let by = 0;
  let bestCount = 0;
  for (const s of spots) {
    const x = Math.floor(s.x / BLOCK);
    const y = Math.floor(s.y / BLOCK);
    const key = `${x},${y}`;
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    if (n > bestCount) {
      bestCount = n;
      bx = x;
      by = y;
    }
  }
  const near = spots.filter(
    (s) => Math.abs(Math.floor(s.x / BLOCK) - bx) <= 1 && Math.abs(Math.floor(s.y / BLOCK) - by) <= 1
  );
  const cx = near.reduce((sum, s) => sum + s.x, 0) / near.length;
  const cy = near.reduce((sum, s) => sum + s.y, 0) / near.length;
  const dist = (s: Coord): number => (s.x - cx) ** 2 + (s.y - cy) ** 2;
  const best = near.reduce((a, b) => (dist(b) < dist(a) ? b : a));
  return { x: best.x, y: best.y };
}

/** Keys ("x,y") of the civ's problem tiles around `focus`, for the ground outline. */
export function problemTileKeys(tiles: Tile[][], civId: number, kind: ProblemKind, focus: Coord): Set<string> {
  const keys = new Set<string>();
  for (let y = focus.y - PROBLEM_MARK_RADIUS; y <= focus.y + PROBLEM_MARK_RADIUS; y++) {
    for (let x = focus.x - PROBLEM_MARK_RADIUS; x <= focus.x + PROBLEM_MARK_RADIUS; x++) {
      const t = tiles[y]?.[x];
      if (t && t.ownerCivId === civId && isProblemTile(t, kind)) keys.add(`${x},${y}`);
    }
  }
  return keys;
}
