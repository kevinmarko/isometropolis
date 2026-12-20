// [feat-terrain-combat] Task 2.3 (Agent C): narrow passes, cached per 16×16 chunk. Stub until implemented.
import type { Coord, WorldContext } from '../../types.ts';
import { CHOKEPOINT_MIN_SCORE } from './terrainCombatConfig.ts';

/** 1 - (passable land neighbours of 8) / 8 for a land tile; 0 for water or off-map. Cached. */
export function chokepointScore(_ctx: WorldContext, _x: number, _y: number): number {
  return 0;
}

/** Forget cached scores for these chunk indexes (from `dirtyChunksOf`), or for the whole map. */
export function invalidateChokepoints(_ctx: WorldContext, _dirtyChunks: readonly number[] | 'all'): void {}

/** Tiles the civ owns whose score is at least `minScore`. */
export function findChokepoints(_ctx: WorldContext, _civId: number, _minScore = CHOKEPOINT_MIN_SCORE): Coord[] {
  return [];
}
