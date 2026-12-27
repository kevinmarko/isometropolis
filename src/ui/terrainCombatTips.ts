// [feat-terrain-combat] Task 2.6 (Agent F): plain-language lines for the tile inspector and unit tooltips.
import { copyTilePlain } from '../sim/tileShape.ts';
import type { ElevationLevel, TerrainCombatMods, Tile, UnitAgent, UnitRole, WorldContext } from '../types.ts';
import { chokepointScore } from '../sim/war/chokepoints.ts';
import { terrainCombatMods } from '../sim/war/terrainCombat.ts';
import { terrainSpeedMult } from '../sim/war/terrainMovement.ts';

/** Speed at or below this is the forest penalty (cavalry/paladin 0.6, siege 0.5); the slope penalty is 0.85. */
const FOREST_SPEED_CEILING = 0.6;

/** A multiplier as a whole-number percent change, e.g. 1.3 -> 30, 0.75 -> -25. Non-finite values count as no change. */
function percentChange(mult: number): number {
  if (!Number.isFinite(mult)) return 0;
  return Math.round((mult - 1) * 100);
}

/**
 * Plain-language lines for what the land does to one unit, e.g.
 * ["On high ground: +30% attack, +2 range", "Slowed by forest"]. Returns [] when nothing applies.
 *
 * `speedMult` has no cause attached, so it is told apart by size: 0.6 or lower is the forest penalty ("Slowed by
 * forest"), anything else below 1 is the uphill step penalty ("Slowed on steep ground"). Above 1 is the siege road
 * bonus ("Faster on roads"). Values that are not finite numbers are ignored.
 */
export function describeTerrainCombat(mods: TerrainCombatMods, speedMult: number): string[] {
  const lines: string[] = [];
  const attackPct = percentChange(mods.attackMult);
  const range = Number.isFinite(mods.rangeBonus) ? Math.max(0, Math.round(mods.rangeBonus)) : 0;
  if (attackPct > 0 || (attackPct === 0 && range > 0)) {
    const parts: string[] = [];
    if (attackPct > 0) parts.push(`+${attackPct}% attack`);
    if (range > 0) parts.push(`+${range} range`);
    lines.push(`On high ground: ${parts.join(', ')}`);
  } else if (attackPct < 0) {
    lines.push(`Attacking uphill: ${attackPct}% attack`);
  }

  const takenPct = percentChange(mods.damageTakenMult);
  if (takenPct < 0) lines.push(`In cover: takes ${-takenPct}% less damage`);
  else if (takenPct > 0) lines.push(`Exposed on a bridge: takes ${takenPct}% more damage`);

  const speedPct = percentChange(speedMult);
  if (speedPct < 0 && speedMult > 0) {
    lines.push(speedMult <= FOREST_SPEED_CEILING + 1e-9 ? 'Slowed by forest' : 'Slowed on steep ground');
  } else if (speedPct > 0) {
    lines.push('Faster on roads');
  }
  return lines;
}

/** Roles the tile inspector explains terrain for. */
const MILITARY_ROLES: ReadonlySet<UnitRole> = new Set<UnitRole>([
  'soldier', 'archer', 'ranger', 'cavalry', 'sapper', 'siege', 'mage', 'paladin', 'warship', 'airship',
]);

export function isTerrainTipRole(role: UnitRole): boolean {
  return MILITARY_ROLES.has(role);
}

/**
 * Terrain lines for a military unit standing on `tile`, as the tile inspector shows them. What is compared:
 * - Defence ("In cover", "Exposed on a bridge"): this tile as the defender's ground, hit by a ranged attacker at the
 *   same height (so forest cover counts, and a `hold` order on a narrow pass earns its bonus).
 * - Attack ("On high ground"): the unit standing on this tile as the attacker, against flat, bare land at normal ground level (elevation 1),
 *   so a hill one level up reads +15% attack, +1 range, exactly what it gets against a foe on level ground.
 * - Speed: a step that starts and ends on this tile (forest, road); the uphill step penalty needs a real step, so it
 *   never shows here.
 * Returns [] for non-military units or when nothing applies.
 */
export function terrainLinesForUnit(ctx: WorldContext, unit: UnitAgent, tile: Tile): string[] {
  if (!isTerrainTipRole(unit.role)) return [];
  const holding = unit.orderType === 'hold';
  const choke = chokepointScore(ctx, tile.x, tile.y);
  const defence = terrainCombatMods('archer', tile, tile, holding, choke);
  const flat: Tile = { ...copyTilePlain(tile), terrain: 'grass', elevation: 1 as ElevationLevel, bridgeKind: undefined };
  const attack = terrainCombatMods(unit.role, tile, flat, false, 0);
  const mods: TerrainCombatMods = {
    attackMult: attack.attackMult,
    rangeBonus: attack.rangeBonus,
    damageTakenMult: defence.damageTakenMult,
  };
  return describeTerrainCombat(mods, terrainSpeedMult(unit.role, tile, tile));
}

/** Text for the inspector's "Terrain Effects" row: the lines for the first military unit in `units`, or '' when none apply. */
export function terrainEffectsText(ctx: WorldContext, units: readonly UnitAgent[], tile: Tile): string {
  const unit = units.find((u) => isTerrainTipRole(u.role));
  return unit ? terrainLinesForUnit(ctx, unit, tile).join(' · ') : '';
}
