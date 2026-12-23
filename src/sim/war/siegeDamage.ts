import type { CityIncident, Tile, UnitAgent, UnitRole, WorldContext } from '../../types.ts';
import { getMultiTileSize, isCombatUnitRole } from '../constants.ts';
import { isCrisisEnabled } from '../crisisSettings.ts';
import { hpVisualCrossed } from './damageBucket.ts';
import { isRepairDepot, startIncident } from '../incidents.ts';
import { isHostileUnit, isMythicBossRole } from '../warfare.ts';
import {
  REPAIR_DEPOT_RADIUS,
  REPAIR_ENEMY_RADIUS,
  REPAIR_FAR_FRAC,
  REPAIR_NEAR_DEPOT_FRAC,
  SIEGE_FIRE_CHANCE,
  SIEGE_FIRE_CHANCE_DEFAULT,
  SIEGE_FIRE_SEVERE_ROLES,
} from './warEconomyConfig.ts';

/** The primary (origin) tile of a multi-tile building, or the tile itself. */
function primaryTileOf(ctx: WorldContext, tile: Tile): Tile {
  const o = tile.multiTileOrigin;
  if (!o || (o.x === tile.x && o.y === tile.y)) return tile;
  return ctx.tiles[o.y]?.[o.x] ?? tile;
}

/** Maybe set a building on fire after a combat hit. `roll01` comes from `siegeRoll`, so this stays deterministic. */
export function maybeStartSiegeFire(
  ctx: WorldContext,
  tile: Tile,
  attackerRole: UnitRole,
  roll01: number
): CityIncident | null {
  if (!isCrisisEnabled(ctx, 'raids')) return null;
  const t = primaryTileOf(ctx, tile);
  const st = t.structure;
  if (st === 'none' || st === 'ruins' || st === 'wall' || st === 'gate') return null;
  const chance = SIEGE_FIRE_CHANCE[attackerRole] ?? SIEGE_FIRE_CHANCE_DEFAULT;
  if (!(roll01 < chance)) return null;
  const severity = SIEGE_FIRE_SEVERE_ROLES.includes(attackerRole) ? 2 : 1;
  return startIncident(ctx, 'fire', t, severity);
}

/** Deterministic roll in [0, 1) for a siege hit. */
export function siegeRoll(totalTicks: number, x: number, y: number, unitId: number): number {
  let h =
    Math.imul(totalTicks | 0, 0x9e3779b1) ^
    Math.imul(x | 0, 0x85ebca6b) ^
    Math.imul(y | 0, 0xc2b2ae35) ^
    Math.imul((unitId | 0) + 0x165667b1, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 13), 0x297a2d39);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function isBlockingHostile(ctx: WorldContext, civId: number, u: UnitAgent): boolean {
  if (u.hp <= 0) return false;
  if (!isCombatUnitRole(u.role) && !isMythicBossRole(u.role) && !u.isRaider) return false;
  return isHostileUnit(ctx, civId, u);
}

/**
 * Restore hp on civ `civId`'s damaged buildings that are clear of enemies. Returns how many tiles were repaired.
 * A caller that already holds the civ's built tiles (row-major) passes them as `built`, which saves a walk over the map.
 */
export function stepWarRepairs(ctx: WorldContext, civId: number, built?: readonly Tile[]): number {
  // One pass to find the damaged primaries and the civ's depots.
  const damaged: Tile[] = [];
  const depots: Tile[] = [];
  const sort = (t: Tile): void => {
    if (t.ownerCivId !== civId || t.structure === 'none') return;
    if (isRepairDepot(t.structure)) depots.push(t);
    // Every footprint tile counts, not only the origin: sieges hit the NEAREST tile of a big building.
    if (t.hp < t.maxHp && t.structure !== 'ruins') damaged.push(t);
  };
  if (built) built.forEach(sort);
  else for (const row of ctx.tiles) row.forEach(sort);
  if (damaged.length === 0) return 0;

  const hostiles: UnitAgent[] = [];
  for (const u of ctx.units) if (isBlockingHostile(ctx, civId, u)) hostiles.push(u);

  const enemyR2 = REPAIR_ENEMY_RADIUS * REPAIR_ENEMY_RADIUS;
  const depotR2 = REPAIR_DEPOT_RADIUS * REPAIR_DEPOT_RADIUS;
  let repaired = 0;
  for (const t of damaged) {
    const p = primaryTileOf(ctx, t);
    if (t.onFire > 0 || p.onFire > 0) continue;
    const { w, h } = getMultiTileSize(p);
    const cx = p.x + w / 2;
    const cy = p.y + h / 2;
    let blocked = false;
    for (const u of hostiles) {
      const dx = u.x - cx;
      const dy = u.y - cy;
      if (dx * dx + dy * dy <= enemyR2) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    let nearDepot = false;
    for (const d of depots) {
      const dx = d.x - p.x;
      const dy = d.y - p.y;
      if (dx * dx + dy * dy <= depotR2) {
        nearDepot = true;
        break;
      }
    }
    const frac = nearDepot ? REPAIR_NEAR_DEPOT_FRAC : REPAIR_FAR_FRAC;
    const before = t.hp;
    t.hp = Math.min(t.maxHp, t.hp + t.maxHp * frac);
    if (hpVisualCrossed(before, t.hp, t.maxHp)) ctx.markTileDirty?.(t.x, t.y, false);
    repaired++;
  }
  return repaired;
}
