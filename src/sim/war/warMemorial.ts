/**
 * War Memorial helpers (docs/superpowers/plans/2026-12-20-war-economy-terrain-combat-battle-fx.md, Task 1.5).
 *
 * - `civHasWarMemorial`: does a civ own a finished memorial? The weariness tick uses it to double peace-time decay.
 * - `warMemorialMoodBonus`: the memorial's happiness, 0..WAR_MEMORIAL_HAPPINESS mood points for the civ. The mood is
 *   one number per city, so "+6 within 10 tiles" becomes +6 times the share of the civ's homes (weighted by housing)
 *   that stand within WAR_MEMORIAL_RADIUS tiles of one of its memorials. Overlapping memorials do not stack.
 *
 * Both read one map scan per tick, cached per (tiles, tick), so asking for every civ costs one pass.
 */
import { MAP_SIZE, type Civilization, type Tile, type WorldContext } from '../../types.ts';
import { STRUCTURE_DEFS } from '../constants.ts';
import { WAR_MEMORIAL_HAPPINESS, WAR_MEMORIAL_RADIUS } from './warEconomyConfig.ts';

/** A memorial counts once it is built (construction finished). */
function isFinishedMemorial(t: Tile | undefined): boolean {
  return !!t && t.structure === 'war_memorial' && (t.buildProgress ?? 100) >= 100 && t.ownerCivId !== null;
}

/** True when `civId` owns at least one finished War Memorial. Stops at the first one found. */
export function civHasWarMemorial(tiles: Tile[][], civId: number): boolean {
  for (const row of tiles) {
    if (!row) continue;
    for (const t of row) if (isFinishedMemorial(t) && t.ownerCivId === civId) return true;
  }
  return false;
}

interface MemorialScan {
  tiles: Tile[][];
  tick: number;
  /** Finished memorials per owning civ. */
  memorials: Map<number, Array<{ x: number; y: number }>>;
  /** Mood bonus per civ, filled lazily. */
  bonus: Map<number, number>;
}
const SCAN = new WeakMap<WorldContext, MemorialScan>();

function scanFor(ctx: WorldContext): MemorialScan {
  const tick = typeof ctx.totalTicks === 'number' ? ctx.totalTicks : -1;
  const hit = SCAN.get(ctx);
  if (hit && hit.tiles === ctx.tiles && hit.tick === tick) return hit;
  const memorials = new Map<number, Array<{ x: number; y: number }>>();
  const tiles = ctx.tiles;
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (!isFinishedMemorial(t)) continue;
      const civId = t.ownerCivId as number;
      let list = memorials.get(civId);
      if (!list) memorials.set(civId, (list = []));
      list.push({ x, y });
    }
  }
  const scan: MemorialScan = { tiles, tick, memorials, bonus: new Map() };
  SCAN.set(ctx, scan);
  return scan;
}

/** Forget the cached scan (tests that edit the map within one tick). */
export function invalidateWarMemorialCache(ctx: WorldContext): void {
  SCAN.delete(ctx);
}

/** Finished memorials `civId` owns, from this tick's cached scan. */
export function warMemorialsOf(ctx: WorldContext, civId: number): ReadonlyArray<{ x: number; y: number }> {
  return scanFor(ctx).memorials.get(civId) ?? [];
}

/**
 * Mood points (0..WAR_MEMORIAL_HAPPINESS, whole numbers) the civ's War Memorials add: the full amount when every home
 * is within WAR_MEMORIAL_RADIUS tiles of one, less for a city that sprawls past them, 0 with no memorial or no homes.
 */
export function warMemorialMoodBonus(ctx: WorldContext, civ: Pick<Civilization, 'id'>): number {
  const scan = scanFor(ctx);
  const cached = scan.bonus.get(civ.id);
  if (cached !== undefined) return cached;
  const mems = scan.memorials.get(civ.id);
  let bonus = 0;
  if (mems && mems.length > 0) {
    const r = WAR_MEMORIAL_RADIUS;
    const r2 = r * r;
    let minX = MAP_SIZE, minY = MAP_SIZE, maxX = -1, maxY = -1;
    for (const m of mems) {
      if (m.x < minX) minX = m.x;
      if (m.y < minY) minY = m.y;
      if (m.x > maxX) maxX = m.x;
      if (m.y > maxY) maxY = m.y;
    }
    let total = 0;
    let near = 0;
    const tiles = ctx.tiles;
    for (let y = 0; y < tiles.length; y++) {
      const row = tiles[y];
      if (!row) continue;
      const rowInBox = y >= minY - r && y <= maxY + r;
      for (let x = 0; x < row.length; x++) {
        const t = row[x];
        if (t.ownerCivId !== civ.id) continue;
        const homes = STRUCTURE_DEFS[t.structure]?.housing ?? 0;
        if (homes <= 0) continue;
        total += homes;
        if (!rowInBox || x < minX - r || x > maxX + r) continue;
        for (const m of mems) {
          const dx = x - m.x;
          const dy = y - m.y;
          if (dx * dx + dy * dy <= r2) {
            near += homes;
            break;
          }
        }
      }
    }
    bonus = total > 0 ? Math.round((WAR_MEMORIAL_HAPPINESS * near) / total) : 0;
  }
  scan.bonus.set(civ.id, bonus);
  return bonus;
}
