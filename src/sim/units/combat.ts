import {
  STRUCTURE_DEFS,
  eraWeight,
  getUnitVeterancyRank,
  isMegaWonder,
  isMunicipalVehicleRole,
} from '../constants.ts';
import { unitStyleEra } from '../../render/styleEra.ts';
import { hpVisualCrossed } from '../war/damageBucket.ts';
import { noteElementsTile } from '../elements.ts';
import { armoryAttackMult } from '../war/armorySupply.ts';
import { maybeStartSiegeFire, siegeRoll } from '../war/siegeDamage.ts';
import { recordSiegeFire } from '../war/warEconomyTick.ts';
import { terrainCombatMods } from '../war/terrainCombat.ts';
import { chokepointScore } from '../war/chokepoints.ts';
import { LANDING_SEC, flightSecOf, projectileKindOf } from '../war/shotTiming.ts';
import { deathLandIn, pendingHitHp, stillDying } from '../war/hitHold.ts';
import { pickDefensivePosition } from '../war/aiTerrainTactics.ts';
import { HIGH_GROUND_MAX_DIFF } from '../war/terrainCombatConfig.ts';
import {
  awardWarRelicDrop,
  getActiveRelicModifiers,
  handleStructureDefeatedInCombat,
  isHostileUnit,
  isRampartStructure,
  wasUnitHazardKilled,
} from '../warfare.ts';
import {
  type Civilization,
  MAP_SIZE,
  type MilitaryStance,
  type ProjectileKind,
  type ShotAtBuilding,
  type ShotHit,
  type TerrainCombatMods,
  type Tile,
  type UnitAgent,
  type VisualEffect,
  type WorldContext,
} from '../../types.ts';
import {
  type DeityMods,
  type RelicMods,
  SCAN_COAST,
  SCAN_FOE,
  SCAN_STRUCTURE,
  TERRAIN_SLOWED_ROLES,
  type UnitFrameContext,
  canAwardTripPayout,
  findNearestTile,
  getEffectiveMilitaryStance,
  getFortHpMult,
  hasOtherPaladinNear,
  hasWarRelation,
  inBounds,
  initTripOrigin,
  isHostilePair,
  isMythicBoss,
  isPassableWater,
  isUnitGarrisoned,
  moveUnit,
  noteScanMiss,
  scanHeld,
  throttledScan,
  tileAt,
} from './shared.ts';

/**
 * A combat visual effect. The 3D battle layers (`render3d/fx/`) draw only effects flagged `battle`, plus every
 * projectile, so a tour bus's sparkle or a faith mote is never mistaken for a fight.
 */
function spawnBattleEffect(ctx: WorldContext, effect: Omit<VisualEffect, 'id' | 'battle'>): number {
  // A flying shot lives its flight PLUS its landing (dust, ring, ground light), so the landing plays after it arrives
  // instead of cutting the flight short (see sim/war/shotTiming.ts). Impact-only effects have no kind and are left as is.
  const kind = projectileKindOf(effect);
  const tail = kind && effect.x2 !== undefined ? LANDING_SEC[kind] : 0;
  const spawned = { ...effect, timer: effect.timer + tail, maxTimer: effect.maxTimer + tail, battle: true };
  ctx.spawnEffect(spawned);
  // Seconds until a shot lands (0 for a blow that hits at once): a defeat the shot causes waits this long to show.
  return flightSecOf(spawned);
}

/**
 * The ring a siege shell throws when it lands. It waits for the shell (`flightSec`): a timer above `maxTimer` means
 * "not begun yet" (`hasStarted` in sim/war/shotTiming.ts), so the ring no longer plays while the shell is still in the air.
 */
function spawnSiegeShockwave(ctx: WorldContext, x: number, y: number, color: string, flightSec: number): void {
  const life = 0.38;
  spawnBattleEffect(ctx, { type: 'shockwave', x, y, timer: life + flightSec, maxTimer: life, color });
}

/**
 * What a shot at a building carries so the picture of the building can wait for it: the tile it hits and where that
 * building is drawn from (`VisualEffect.structHit`). The sim has already rewritten the tile; nothing here reads it back.
 */
function shotAtBuilding(tile: Tile): ShotAtBuilding {
  const o = tile.multiTileOrigin;
  return { x: tile.x, y: tile.y, ox: o ? o.x : tile.x, oy: o ? o.y : tile.y };
}

/** What a unit's shot looks like in 3D: arrows, siege stones (shells once the siege engine is a cannon), cannonballs... */
function shotKindFor(u: UnitAgent): ProjectileKind {
  switch (u.role) {
    case 'warship':
      return 'cannonball';
    case 'airship':
      return 'bolt';
    case 'mage':
      return 'spell';
    case 'siege':
      return unitStyleEra(u.era, u.id) >= 3 ? 'shell' : 'stone';
    default:
      return 'arrow';
  }
}

/** A small deterministic 0..1 hash, so volleys look the same on every run without touching the sim's random numbers. */
function volleyHash(a: number, b: number, c: number): number {
  let h = (a * 374761393 + b * 668265263 + c * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) % 100000) / 100000;
}

/**
 * Arrows fly three at a time, spread up to 0.25 tile around the target. Rifle-look shooters add a muzzle puff. `hit` is
 * the hit the volley deals; the first arrow carries it (see `VisualEffect.hit`).
 */
function spawnArrowVolley(
  ctx: WorldContext,
  u: UnitAgent,
  tx: number,
  ty: number,
  life: number,
  color: string,
  hit?: ShotHit
): number {
  let landIn = 0;
  for (let i = 0; i < 3; i++) {
    const spreadX = i === 0 ? 0 : (volleyHash(u.id, ctx.totalTicks, i * 2) - 0.5) * 0.5;
    const spreadY = i === 0 ? 0 : (volleyHash(u.id, ctx.totalTicks, i * 2 + 1) - 0.5) * 0.5;
    const flight = spawnBattleEffect(ctx, {
      type: 'projectile',
      projectileKind: shotKindFor(u),
      x: u.x,
      y: u.y,
      x2: tx + spreadX,
      y2: ty + spreadY,
      timer: life,
      maxTimer: life,
      color,
      hit: i === 0 ? hit : undefined, // one record per volley: the three arrows land together
    });
    if (i === 0) landIn = flight;
  }
  // The only guns in the game are the Age IV rail rifles, so only those puff (a pale vapour, not black powder).
  if (unitStyleEra(u.era, u.id) === 4) {
    spawnBattleEffect(ctx, { type: 'muzzle_smoke', x: u.x, y: u.y, timer: 1.2, maxTimer: 1.2, color: '#e0f2fe' });
  }
  return landIn;
}

// [feat-terrain-combat]
/** The land's effect on one attacker hitting one unit, or null when either stands off the map. */
function terrainModsBetween(ctx: WorldContext, attacker: UnitAgent, target: UnitAgent): TerrainCombatMods | null {
  const from = tileAt(ctx.tiles, attacker.x, attacker.y);
  const to = tileAt(ctx.tiles, target.x, target.y);
  if (!from || !to) return null;
  const holding = target.orderType === 'hold';
  // The chokepoint score only matters to a unit that is holding its ground, so skip the lookup otherwise.
  const choke = holding ? chokepointScore(ctx, to.x, to.y) : 0;
  return terrainCombatMods(attacker.role, from, to, holding, choke);
}

/** Extra attack range, in tiles, an attacker gets from standing above its target (ranged roles only). */
function terrainRangeBonus(ctx: WorldContext, attacker: UnitAgent, target: UnitAgent): number {
  return terrainModsBetween(ctx, attacker, target)?.rangeBonus ?? 0;
}
// [/feat-terrain-combat]

/**
 * Takes hit points off a unit and returns how many it took. A ranged shot carries that number to the health bar
 * (`VisualEffect.hit`), so the bar waits for the shot to land instead of dropping the moment it is fired.
 */
export function damageUnit(
  ctx: WorldContext,
  target: UnitAgent,
  rawAmount: number,
  citadelsByCiv?: Map<number, Tile[]>,
  attacker?: UnitAgent
): number {
  let mult = isUnitGarrisoned(ctx.tiles, target) ? 0.55 : 1;
  // [feat-terrain-combat] High ground, forest cover, bridges and held chokepoints change every hit between two units.
  if (attacker) {
    const m = terrainModsBetween(ctx, attacker, target);
    if (m) mult *= m.attackMult * m.damageTakenMult;
  }
  if (target.civId !== null && citadelsByCiv) {
    const cits = citadelsByCiv.get(target.civId);
    if (cits && cits.some((c) => Math.hypot(c.x + 0.5 - target.x, c.y + 0.5 - target.y) <= 6.5)) {
      mult *= 0.75;
    }
  }
  const relicMods = getActiveRelicModifiers(ctx, target.civId);
  mult *= relicMods.damageTakenMult;
  const dealt = Math.max(1, Math.round(rawAmount * mult));
  target.hp -= dealt;
  return dealt;
}

function getUnitVetDamageMult(u: UnitAgent): number {
  const rank = getUnitVeterancyRank(u.xp ?? 0);
  return rank === 2 ? 1.4 : rank === 1 ? 1.2 : 1.0;
}

/**
 * Takes hit points off a building tile, and tells the renderer only when the building crosses into a different damage
 * look (above 2/3, a third to 2/3, a third or less). Marking the tile on every hit would churn render caches; marking it
 * on the three-step edge redraws the building exactly when its look changes.
 */
function hurtStructureTile(ctx: WorldContext, tile: Tile, amount: number): void {
  const before = tile.hp;
  tile.hp -= amount;
  if (hpVisualCrossed(before, tile.hp, tile.maxHp)) ctx.markTileDirty?.(tile.x, tile.y, false);
}

// [feat-war-economy]
/** After a combat hit on a building that still stands: maybe set it on fire, and note it for the war news. */
function afterCombatStructureHit(ctx: WorldContext, tile: Tile, u: UnitAgent): void {
  if (tile.hp <= 0) return;
  const fire = maybeStartSiegeFire(ctx, tile, u.role, siegeRoll(ctx.totalTicks, tile.x, tile.y, u.id));
  if (fire) recordSiegeFire(ctx, tile);
}
// [/feat-war-economy]

/**
 * What a blow is worth to the one who struck it: combat XP, and the promotion it can bring (gold stars, 15% more hit
 * points, a quarter of them healed, a harder hit from then on). `landIn` is how long the shot takes to land
 * (`spawnBattleEffect` returns it): the promotion waits that long, so the stars and the bigger health bar arrive with the
 * hit (and with the body going, or the building changing) instead of while the arrow is still flying. 0 for a blow that
 * hits at once (a sword, a shockwave), and for a context that cannot run things later: those pay at once, as they always
 * did. What the blow is worth is fixed when it is struck; only its arrival waits.
 *
 * A shooter that has died in the meantime is not promoted: it is off the map, and healing it would bring a dead unit
 * back. `serialize()` flushes the queue, so a save made mid-flight keeps the XP.
 */
function grantCombatXp(ctx: WorldContext, u: UnitAgent, gained: number, landIn = 0): void {
  const award = Math.round(gained * getActiveRelicModifiers(ctx, u.civId).xpMult);
  const apply = (): void => {
    const prevRank = getUnitVeterancyRank(u.xp ?? 0);
    const nextXp = Math.min(250, (u.xp ?? 0) + award);
    u.xp = nextXp;
    const nextRank = getUnitVeterancyRank(nextXp);
    if (nextRank > prevRank) {
      u.maxHp = Math.round(u.maxHp * 1.15);
      u.hp = Math.min(u.maxHp, u.hp + Math.round(u.maxHp * 0.25));
    }
  };
  // The shot counts as landed a hair before its timer runs out (`pendingHitHp`'s 1e-9 allowance, as in `deathLandIn`). The
  // wait carries the same allowance, or a delay that rounds to 1e-17 above zero would promote the shooter one step late.
  const wait = landIn - 1e-9;
  if (wait > 0 && ctx.runLater) {
    // independent: a slow shell's XP must not hold back the bounty of an arrow that lands sooner (and the reverse)
    ctx.runLater(
      wait,
      () => {
        if (u.hp > 0) apply();
      },
      { independent: true }
    );
  } else {
    apply();
  }
}

export function findNearestFoe(
  ctx: WorldContext,
  u: UnitAgent,
  maxDist: number
): { foe: UnitAgent | null; dist: number } {
  // Phase 1: Focus-Fire override when unit has an active attack_unit tactical order
  if (u.orderType === 'attack_unit' && u.orderTargetId !== undefined) {
    const focused = ctx.units.find((o) => o.id === u.orderTargetId && o.hp > 0);
    if (focused && (u.isRaider || isHostileUnit(ctx, u.civId, focused))) {
      return { foe: focused, dist: Math.hypot(focused.x - u.x, focused.y - u.y) };
    }
    u.orderType = undefined;
    u.orderTargetId = undefined;
  }

  if (scanHeld(u, SCAN_FOE, maxDist)) return { foe: null, dist: maxDist };
  let foe: UnitAgent | null = null;
  let bestD = maxDist;
  for (const other of ctx.units) {
    if (other.hp <= 0 || other.id === u.id || other.embarkedOn !== undefined) continue;
    if (
      isMunicipalVehicleRole(other.role) ||
      other.role === 'parade_float' ||
      other.role === 'ferry' ||
      other.role === 'cargo_ship' ||
      other.role === 'cruise_ship' ||
      other.role === 'water_taxi' ||
      other.role === 'freight_truck' ||
      other.role === 'tour_bus'
    ) {
      continue;
    }
    if (u.isRaider) {
      if (other.isRaider || isMythicBoss(other.role) || other.civId === null) continue;
    } else {
      if (!isHostileUnit(ctx, u.civId, other)) continue;
    }
    const d = Math.hypot(other.x - u.x, other.y - u.y);
    if (d < bestD) {
      bestD = d;
      foe = other;
    }
  }
  if (foe === null) noteScanMiss(u, SCAN_FOE, maxDist);
  return { foe, dist: bestD };
}

function findNearestHostileStructure(
  ctx: WorldContext,
  civId: number,
  ox: number,
  oy: number,
  radius: number,
  coastalOnly = false
): Tile | null {
  return findNearestTile(ctx.tiles, ox, oy, radius, (t) => {
    if (t.structure === 'none' || t.structure === 'ruins' || t.ownerCivId === null) return false;
    if (!isHostilePair(ctx, civId, t.ownerCivId)) return false;
    if (!coastalOnly) return true;
    return [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].some(([dx, dy]) => inBounds(t.x + dx, t.y + dy) && ctx.tiles[t.y + dy][t.x + dx].elevation === 0);
  });
}

function moveToPatrolOrRally(
  ctx: WorldContext,
  u: UnitAgent,
  civ: Civilization,
  dt: number,
  patrolSpeed: number,
  rallySpeed: number,
  patrolRadius: number,
  rallySpread: number
): void {
  const stance = getEffectiveMilitaryStance(civ);
  if (stance === 'rally' && civ.rallyPoint) {
    const isRanged = u.role === 'archer' || u.role === 'mage' || u.role === 'siege';
    const ringR = isRanged ? rallySpread * 0.65 : rallySpread;
    const angle = (u.id % 8) * (Math.PI / 4);
    u.tx = Math.max(1, Math.min(MAP_SIZE - 2, civ.rallyPoint.x + 0.5 + Math.cos(angle) * ringR));
    u.ty = Math.max(1, Math.min(MAP_SIZE - 2, civ.rallyPoint.y + 0.5 + Math.sin(angle) * ringR));
    moveUnit(ctx, u, dt, rallySpeed, 'land');
    return;
  }

  if (stance === 'guard' && u.stateTimer <= 0) {
    const guardPost = findNearestTile(
      ctx.tiles,
      civ.capital?.x ?? u.x,
      civ.capital?.y ?? u.y,
      20,
      (t) =>
        t.ownerCivId === civ.id &&
        t.buildProgress >= 100 &&
        Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 2.2 &&
        (t.structure === 'citadel' ||
          t.structure === 'watchtower' ||
          t.structure === 'gate' ||
          t.structure === 'barracks' ||
          t.structure === 'town_hall')
    );
    if (guardPost && ctx.rng() < 0.72) {
      u.tx = guardPost.x + 0.5 + (ctx.rng() - 0.5) * 1.4;
      u.ty = guardPost.y + 0.5 + (ctx.rng() - 0.5) * 1.4;
      // [feat-terrain-combat] Computer defenders hold the best ground near their post (high ground, forest for ranged).
      if (civ.id !== ctx.chosenCivId && TERRAIN_SLOWED_ROLES.has(u.role)) {
        const spot = pickDefensivePosition(ctx, { x: guardPost.x, y: guardPost.y }, u.role);
        u.tx = spot.x + 0.5 + (ctx.rng() - 0.5) * 0.6;
        u.ty = spot.y + 0.5 + (ctx.rng() - 0.5) * 0.6;
      }
      u.stateTimer = 3.2;
      moveUnit(ctx, u, dt, patrolSpeed, 'land');
      return;
    }
  }

  if (stance === 'assault' && civ.rallyPoint && u.stateTimer <= 0) {
    const angle = (u.id % 6) * (Math.PI / 3);
    u.tx = Math.max(1, Math.min(MAP_SIZE - 2, civ.rallyPoint.x + 0.5 + Math.cos(angle) * rallySpread));
    u.ty = Math.max(1, Math.min(MAP_SIZE - 2, civ.rallyPoint.y + 0.5 + Math.sin(angle) * rallySpread));
    u.stateTimer = 2.0;
    moveUnit(ctx, u, dt, rallySpeed, 'land');
  } else if (u.stateTimer <= 0 && civ.capital) {
    u.tx = Math.max(2, Math.min(MAP_SIZE - 3, civ.capital.x + (ctx.rng() - 0.5) * patrolRadius));
    u.ty = Math.max(2, Math.min(MAP_SIZE - 3, civ.capital.y + (ctx.rng() - 0.5) * patrolRadius));
    u.stateTimer = 2.8;
    moveUnit(ctx, u, dt, patrolSpeed, 'land');
  } else {
    moveUnit(ctx, u, dt, patrolSpeed, 'land');
  }
}

/** 1. Star Citadel, Coastal Sea Fort, Watchtower, Arcane Sanctum & Town Hall Defensive Volleys. */
export function stepDefensiveVolleys(
  ctx: WorldContext,
  citadelsByCiv: Map<number, Tile[]>,
  dt: number
): void {
  if (ctx.rng() >= dt * 2.2) return;
  const hasWar = ctx.civs.some((c) => c.isAlive && hasWarRelation(c.relations));
  const hasRaiders = ctx.units.some((u) => u.hp > 0 && u.isRaider);
  for (const target of ctx.units) {
    if (target.hp <= 0) continue;
    if (!isMythicBoss(target.role) && !target.isRaider && !(hasWar && target.civId !== null) && !hasRaiders) {
      continue;
    }

    const heavyFort = findNearestTile(
      ctx.tiles,
      target.x,
      target.y,
      8.5,
      (t) =>
        t.buildProgress >= 100 &&
        (t.structure === 'citadel' || t.structure === 'sea_fort') &&
        t.ownerCivId !== null &&
        Boolean(ctx.getCiv(t.ownerCivId)?.isAlive) &&
        isHostileUnit(ctx, t.ownerCivId, target)
    );
    const defender =
      heavyFort ??
      findNearestTile(
        ctx.tiles,
        target.x,
        target.y,
        6.5,
        (t) =>
          t.buildProgress >= 100 &&
          (t.structure === 'watchtower' ||
            t.structure === 'mage_tower' ||
            t.structure === 'town_hall' ||
            t.structure === 'wonder' ||
            isMegaWonder(t.structure)) &&
          t.ownerCivId !== null &&
          Boolean(ctx.getCiv(t.ownerCivId)?.isAlive) &&
          isHostileUnit(ctx, t.ownerCivId, target)
      );
    if (defender) {
      const isCitadel = defender.structure === 'citadel';
      const isSeaFort = defender.structure === 'sea_fort';
      const isArcane = defender.structure === 'mage_tower';
      const relicNavalMult = getActiveRelicModifiers(ctx, defender.ownerCivId).navalAtkMult;
      const baseDmg = isSeaFort
        ? Math.round((target.role === 'warship' || target.role === 'kraken' ? 48 : 32) * relicNavalMult)
        : isCitadel
          ? 30
          : isArcane
            ? 22
            : 16;
      const dealt = damageUnit(ctx, target, baseDmg, citadelsByCiv);
      ctx.spawnEffect({
        type: isCitadel || isSeaFort || isArcane ? 'projectile' : 'lightning',
        x: defender.x + 0.5,
        y: defender.y + 0.25,
        x2: target.x,
        y2: target.y,
        hit: isCitadel || isSeaFort || isArcane ? { unitId: target.id, hp: dealt } : undefined,
        timer: isCitadel || isSeaFort ? 0.34 : isArcane ? 0.28 : 0.22,
        maxTimer: isCitadel || isSeaFort ? 0.34 : isArcane ? 0.28 : 0.22,
        color: isSeaFort ? '#38bdf8' : isCitadel ? '#f97316' : isArcane ? '#c084fc' : '#fde047',
      });
      if (isCitadel || isSeaFort) {
        ctx.spawnEffect({
          type: 'shockwave',
          x: target.x,
          y: target.y,
          timer: 0.3,
          maxTimer: 0.3,
          color: isSeaFort ? '#38bdf8' : '#fb923c',
        });
      }
    }
  }
}

export function stepMythicBossUnit(
  ctx: WorldContext,
  u: UnitAgent,
  under: Tile | null,
  citadelsByCiv: Map<number, Tile[]>,
  dt: number
): void {
  // Boss AI: chase nearest unit (preferring avatar/soldiers/ships) or building/wall
  const isFly = u.role === 'dragon';
  const isKraken = u.role === 'kraken';
  const moveMode = isFly ? 'flying' : isKraken ? 'amphibious' : 'land';
  const guardChosen = isKraken && u.playerSummoned && ctx.getCiv(ctx.chosenCivId)?.deityAspect === 'ocean_sovereign';
  let targetUnit: UnitAgent | null = null;
  let minScore = isKraken ? 11 : 9;
  let minDist = Infinity;
  for (const other of ctx.units) {
    if (other.id === u.id || other.hp <= 0 || isMythicBoss(other.role) || other.isRaider) continue;
    if (guardChosen && other.civId === ctx.chosenCivId) continue;
    const d = Math.hypot(other.x - u.x, other.y - u.y);
    const bonus = isKraken && (other.role === 'warship' || other.role === 'boat') ? 2.5 : 0;
    if (d - bonus < minScore) {
      minScore = d - bonus;
      minDist = d;
      targetUnit = other;
    }
  }

  if (targetUnit && minDist <= 2.2 && u.cooldown <= 0) {
    u.cooldown = isKraken ? 1.25 : 1.3;
    damageUnit(ctx, targetUnit, u.attack, citadelsByCiv);
    ctx.spawnEffect({
      type: isFly ? 'fire_breath' : 'shockwave',
      x: u.x,
      y: u.y,
      x2: targetUnit.x,
      y2: targetUnit.y,
      timer: 0.45,
      maxTimer: 0.45,
      color: isFly ? '#f97316' : isKraken ? '#2dd4bf' : '#a8a29e',
    });
    if (isFly && under && under.elevation > 0 && under.blessedTimer <= 0) {
      under.onFire = Math.max(under.onFire, 4);
      noteElementsTile(ctx, under.x, under.y);
    }
  } else {
    if (u.stateTimer <= 0) {
      if (targetUnit) {
        u.tx = targetUnit.x;
        u.ty = targetUnit.y;
      } else {
        const bldg = findNearestTile(ctx.tiles, u.x, u.y, 24, (t) => {
          if (t.structure === 'none' || t.structure === 'road' || t.structure === 'ruins') return false;
          if (guardChosen && t.ownerCivId === ctx.chosenCivId) return false;
          if (!isKraken) return true;
          return (
            t.elevation <= 1 &&
            [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ].some(([dx, dy]) => inBounds(t.x + dx, t.y + dy) && ctx.tiles[t.y + dy][t.x + dx].elevation <= 1)
          );
        });
        if (bldg) {
          u.tx = bldg.x + 0.5;
          u.ty = bldg.y + 0.5;
        } else {
          u.tx = Math.max(3, Math.min(MAP_SIZE - 4, u.x + (ctx.rng() - 0.5) * 12));
          u.ty = Math.max(3, Math.min(MAP_SIZE - 4, u.y + (ctx.rng() - 0.5) * 12));
        }
      }
      u.stateTimer = 0.8;
    }
    const arrived = moveUnit(ctx, u, dt, isFly ? 4.2 : isKraken ? 3.4 : 2.3, moveMode);
    const hitTile = tileAt(ctx.tiles, u.tx, u.ty);
    const nearHit = hitTile && Math.hypot(hitTile.x + 0.5 - u.x, hitTile.y + 0.5 - u.y) <= 1.9;
    if ((arrived || nearHit) && hitTile && hitTile.structure !== 'none' && hitTile.structure !== 'ruins' && u.cooldown <= 0) {
      u.cooldown = 1.4;
      hurtStructureTile(ctx, hitTile, (u.attack * 1.45) / getFortHpMult(ctx, hitTile.ownerCivId));
      afterCombatStructureHit(ctx, hitTile, u); // [feat-war-economy] siege fires
      if (isFly && hitTile.blessedTimer <= 0) {
        hitTile.onFire = Math.max(hitTile.onFire, 5);
        noteElementsTile(ctx, hitTile.x, hitTile.y);
      }
      ctx.spawnEffect({
        type: isFly ? 'fire_breath' : 'shockwave',
        x: u.x,
        y: u.y,
        x2: hitTile.x + 0.5,
        y2: hitTile.y + 0.5,
        timer: 0.45,
        maxTimer: 0.45,
        color: isFly ? '#ef4444' : isKraken ? '#2dd4bf' : '#cbd5e1',
      });
      if (hitTile.hp <= 0) {
        handleStructureDefeatedInCombat(ctx, hitTile.x, hitTile.y, null, true);
      }
    }
  }
}

/** Phase 5: Invasion Raider AI (Warbands & Corsair Raider Fleets). */
export function stepRaiderUnit(
  ctx: WorldContext,
  u: UnitAgent,
  citadelsByCiv: Map<number, Tile[]>,
  dt: number
): void {
  const isNaval = u.role === 'warship';
  const isRanged = u.role === 'archer' || u.role === 'siege' || u.role === 'warship' || u.role === 'ranger';
  const atkRange = isNaval ? 5.0 : u.role === 'siege' ? 5.4 : isRanged ? 4.4 : 1.75;
  const moveSpd = isNaval ? 3.2 : u.role === 'sapper' ? 3.3 : u.role === 'siege' ? 1.9 : 2.9;
  const { foe, dist: bestD } = findNearestFoe(ctx, u, 28);
  if (foe && (u.role !== 'sapper' || bestD <= 2.4)) {
    if (bestD <= atkRange + terrainRangeBonus(ctx, u, foe)) {
      if (u.cooldown <= 0) {
        u.cooldown = u.role === 'siege' ? 1.7 : 1.15;
        const dealt = damageUnit(ctx, foe, u.attack, citadelsByCiv, u);
        ctx.spawnEffect({
          type: isRanged ? 'projectile' : 'spark',
          x: isRanged ? u.x : foe.x,
          y: isRanged ? u.y : foe.y,
          x2: isRanged ? foe.x : undefined,
          y2: isRanged ? foe.y : undefined,
          hit: isRanged ? { unitId: foe.id, hp: dealt } : undefined,
          timer: 0.32,
          maxTimer: 0.32,
          color: '#ef4444',
        });
      }
    } else {
      if (isNaval) {
        const fw = findNearestTile(ctx.tiles, foe.x, foe.y, 4, (t) => isPassableWater(t));
        if (fw) {
          u.tx = fw.x + 0.5;
          u.ty = fw.y + 0.5;
        }
      } else {
        u.tx = foe.x;
        u.ty = foe.y;
      }
      moveUnit(ctx, u, dt, moveSpd, isNaval ? 'water' : 'land');
    }
    return;
  }

  const bldg = findNearestTile(ctx.tiles, u.x, u.y, 72, (t) => {
    if (t.structure === 'none' || t.structure === 'road' || t.structure === 'ruins' || t.ownerCivId === null) {
      return false;
    }
    if (u.role === 'sapper' && (t.structure === 'wall' || t.structure === 'gate')) return true;
    if (!isNaval) return true;
    return (
      t.structure === 'sea_fort' ||
      [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => inBounds(t.x + dx, t.y + dy) && ctx.tiles[t.y + dy][t.x + dx].elevation === 0)
    );
  });
  if (bldg) {
    const db = Math.hypot(bldg.x + 0.5 - u.x, bldg.y + 0.5 - u.y);
    if (db <= atkRange) {
      if (u.cooldown <= 0) {
        u.cooldown = u.role === 'siege' ? 1.7 : 1.15;
        const structMult =
          u.role === 'sapper'
            ? bldg.structure === 'wall' || bldg.structure === 'gate'
              ? 3.5
              : 2.2
            : u.role === 'siege'
              ? 2.4
              : 1.2;
        hurtStructureTile(ctx, bldg, (u.attack * structMult) / getFortHpMult(ctx, bldg.ownerCivId));
        afterCombatStructureHit(ctx, bldg, u); // [feat-war-economy] siege fires
        const raidShot: Omit<VisualEffect, 'id'> = {
          type: isRanged ? 'projectile' : 'shockwave',
          x: isRanged ? u.x : bldg.x + 0.5,
          y: isRanged ? u.y : bldg.y + 0.5,
          x2: isRanged ? bldg.x + 0.5 : undefined,
          y2: isRanged ? bldg.y + 0.5 : undefined,
          structHit: isRanged ? shotAtBuilding(bldg) : undefined,
          timer: 0.35,
          maxTimer: 0.35,
          color: '#f97316',
        };
        ctx.spawnEffect(raidShot);
        if (bldg.hp <= 0) {
          handleStructureDefeatedInCombat(
            ctx,
            bldg.x,
            bldg.y,
            null,
            u.role === 'sapper' || u.role === 'siege',
            flightSecOf(raidShot)
          );
        }
      }
    } else if (isNaval) {
      const sw = findNearestTile(ctx.tiles, bldg.x, bldg.y, 4, (t) => isPassableWater(t));
      if (sw) {
        u.tx = sw.x + 0.5;
        u.ty = sw.y + 0.5;
        moveUnit(ctx, u, dt, moveSpd, 'water');
      }
    } else {
      u.tx = bldg.x + 0.5;
      u.ty = bldg.y + 0.5;
      moveUnit(ctx, u, dt, moveSpd, 'land');
    }
  }
}

interface MilitaryStepParams {
  ctx: WorldContext;
  u: UnitAgent;
  civ: Civilization;
  dt: number;
  citadelsByCiv: Map<number, Tile[]>;
  combatMult: number;
  stance: MilitaryStance;
  holdingOrder: boolean;
  assaultScan: number;
}

function resolveTargetStructure(
  p: MilitaryStepParams,
  maxR: number,
  coastalOnly = false
): Tile | null {
  const { ctx, u, civ, holdingOrder } = p;
  if (u.orderType === 'attack_tile' && u.orderX !== undefined && u.orderY !== undefined) {
    const ot = tileAt(ctx.tiles, u.orderX, u.orderY);
    if (
      ot &&
      ot.structure !== 'none' &&
      ot.structure !== 'ruins' &&
      ot.ownerCivId !== null &&
      isHostilePair(ctx, civ.id, ot.ownerCivId)
    ) {
      return ot;
    }
    u.orderType = undefined;
  }
  if (holdingOrder) return null;
  return throttledScan(u, coastalOnly ? SCAN_COAST : SCAN_STRUCTURE, maxR, () =>
    findNearestHostileStructure(ctx, civ.id, u.x, u.y, maxR, coastalOnly)
  );
}

function tryAssaultHostileStructure(
  p: MilitaryStepParams,
  attackRange: number,
  cd: number,
  structMult: number,
  moveSpd: number,
  fxColor: string,
  ranged: boolean,
  forceWhenIdle = false
): boolean {
  const { ctx, u, civ, dt, combatMult, stance, holdingOrder } = p;
  if (holdingOrder) return false;
  if (!forceWhenIdle && stance !== 'assault' && u.orderType !== 'attack_tile') return false;
  const targetBldg = resolveTargetStructure(p, 48, false);
  if (!targetBldg) return false;
  const db = Math.hypot(targetBldg.x + 0.5 - u.x, targetBldg.y + 0.5 - u.y);
  if (db <= attackRange) {
    if (u.cooldown <= 0) {
      u.cooldown = cd;
      const isWallOrGate = targetBldg.structure === 'wall' || targetBldg.structure === 'gate';
      const breachBonus =
        isWallOrGate && u.role === 'sapper' ? 1.6 : isWallOrGate && u.role === 'siege' ? 1.2 : 1.0;
      hurtStructureTile(
        ctx,
        targetBldg,
        (u.attack * structMult * breachBonus * combatMult) / getFortHpMult(ctx, targetBldg.ownerCivId)
      );
      afterCombatStructureHit(ctx, targetBldg, u); // [feat-war-economy] siege fires
      const destroyed = targetBldg.hp <= 0;
      const landIn = spawnBattleEffect(ctx, {
        type: ranged ? 'projectile' : u.role === 'sapper' ? 'shockwave' : 'spark',
        projectileKind: ranged ? shotKindFor(u) : undefined,
        x: ranged ? u.x : targetBldg.x + 0.5,
        y: ranged ? u.y : targetBldg.y + 0.5,
        x2: ranged ? targetBldg.x + 0.5 : undefined,
        y2: ranged ? targetBldg.y + 0.5 : undefined,
        structHit: ranged ? shotAtBuilding(targetBldg) : undefined,
        timer: 0.32,
        maxTimer: 0.32,
        color: fxColor,
      });
      grantCombatXp(ctx, u, destroyed ? 32 : 14, landIn);
      if (destroyed) {
        handleStructureDefeatedInCombat(
          ctx,
          targetBldg.x,
          targetBldg.y,
          civ.id,
          u.role === 'sapper' || u.role === 'siege',
          landIn
        );
      }
    }
  } else {
    u.tx = targetBldg.x + 0.5;
    u.ty = targetBldg.y + 0.5;
    moveUnit(ctx, u, dt, moveSpd, 'land');
  }
  return true;
}

function stepWarshipUnit(p: MilitaryStepParams): void {
  const { ctx, u, civ, dt, citadelsByCiv, combatMult, stance, holdingOrder, assaultScan } = p;
  const { foe, dist: bestD } = findNearestFoe(ctx, u, holdingOrder ? 5.2 + HIGH_GROUND_MAX_DIFF : Math.max(14, assaultScan));
  if (foe) {
    if (bestD <= 5.0 + terrainRangeBonus(ctx, u, foe)) {
      if (u.cooldown <= 0) {
        u.cooldown = 1.2;
        const dealt = damageUnit(ctx, foe, Math.round((u.attack + (eraWeight(civ.era) - 1) * 7) * combatMult), citadelsByCiv, u);
        const landIn = spawnBattleEffect(ctx, {
          type: 'projectile',
          projectileKind: shotKindFor(u),
          x: u.x,
          y: u.y,
          x2: foe.x,
          y2: foe.y,
          hit: { unitId: foe.id, hp: dealt },
          timer: 0.34,
          maxTimer: 0.34,
          color: '#f97316',
        });
        grantCombatXp(ctx, u, foe.hp <= 0 || isMythicBoss(foe.role) ? 35 : 15, landIn);
      }
      return;
    }
    if (!holdingOrder) {
      const foeWater = findNearestTile(ctx.tiles, foe.x, foe.y, 4, (t) => isPassableWater(t));
      if (foeWater) {
        u.tx = foeWater.x + 0.5;
        u.ty = foeWater.y + 0.5;
        moveUnit(ctx, u, dt, 2.8 + eraWeight(civ.era) * 0.45, 'water');
        return;
      }
    }
  }

  const hostileCoast = resolveTargetStructure(p, Math.max(14, assaultScan), true);
  if (hostileCoast) {
    const dc = Math.hypot(hostileCoast.x + 0.5 - u.x, hostileCoast.y + 0.5 - u.y);
    if (dc <= 5.0) {
      if (u.cooldown <= 0) {
        u.cooldown = 1.3;
        hurtStructureTile(ctx, hostileCoast, (u.attack * 1.5 * combatMult) / getFortHpMult(ctx, hostileCoast.ownerCivId));
        afterCombatStructureHit(ctx, hostileCoast, u); // [feat-war-economy] siege fires
        const destroyed = hostileCoast.hp <= 0;
        const landIn = spawnBattleEffect(ctx, {
          type: 'projectile',
          projectileKind: shotKindFor(u),
          x: u.x,
          y: u.y,
          x2: hostileCoast.x + 0.5,
          y2: hostileCoast.y + 0.5,
          structHit: shotAtBuilding(hostileCoast),
          timer: 0.34,
          maxTimer: 0.34,
          color: '#f97316',
        });
        grantCombatXp(ctx, u, destroyed ? 32 : 14, landIn);
        if (destroyed) {
          handleStructureDefeatedInCombat(ctx, hostileCoast.x, hostileCoast.y, civ.id, false, landIn);
        }
      }
      return;
    }
    if (!holdingOrder) {
      const shoreWater = findNearestTile(
        ctx.tiles,
        hostileCoast.x,
        hostileCoast.y,
        4,
        (t) => isPassableWater(t)
      );
      if (shoreWater) {
        u.tx = shoreWater.x + 0.5;
        u.ty = shoreWater.y + 0.5;
        moveUnit(ctx, u, dt, 2.6 + eraWeight(civ.era) * 0.45, 'water');
        return;
      }
    }
  }

  if (holdingOrder) return;
  initTripOrigin(u);
  if (stance === 'rally' && civ.rallyPoint) {
    const rw = findNearestTile(ctx.tiles, civ.rallyPoint.x, civ.rallyPoint.y, 4, (t) => isPassableWater(t));
    if (rw) {
      u.tx = rw.x + 0.5;
      u.ty = rw.y + 0.5;
      moveUnit(ctx, u, dt, 2.6 + civ.era * 0.45, 'water');
    }
    return;
  }
  if (u.state === 'idle') {
    if (u.stateTimer > 0) return;
    const patrolWater =
      findNearestTile(
        ctx.tiles,
        u.homeX,
        u.homeY,
        14,
        (t) =>
          isPassableWater(t) &&
          Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) >= 3.2 &&
          Math.hypot(t.x + 0.5 - u.lastPayoutX!, t.y + 0.5 - u.lastPayoutY!) >= 3.0
      ) ??
      findNearestTile(
        ctx.tiles,
        u.x,
        u.y,
        14,
        (t) =>
          isPassableWater(t) &&
          Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) >= 3.2 &&
          Math.hypot(t.x + 0.5 - u.lastPayoutX!, t.y + 0.5 - u.lastPayoutY!) >= 3.0
      );
    if (patrolWater) {
      u.tx = patrolWater.x + 0.5;
      u.ty = patrolWater.y + 0.5;
      u.state = 'patrol';
      u.stateTimer = 6.0;
    } else {
      u.stateTimer = 1.5;
      return;
    }
  } else if (u.stateTimer <= 0) {
    u.state = 'idle';
    u.stateTimer = 0.6;
    return;
  }
  if (moveUnit(ctx, u, dt, 2.6 + eraWeight(civ.era) * 0.45, 'water')) {
    if (canAwardTripPayout(u, stance)) {
      civ.gold += 4 + eraWeight(civ.era) * 2;
      civ.knowledge += 1.0;
    }
    u.state = 'idle';
    u.stateTimer = 0.8;
  }
}

function stepAirshipUnit(p: MilitaryStepParams): void {
  const { ctx, u, civ, dt, citadelsByCiv, combatMult, stance, holdingOrder, assaultScan } = p;
  const { foe, dist: bestD } = findNearestFoe(ctx, u, holdingOrder ? 5.6 + HIGH_GROUND_MAX_DIFF : Math.max(13, assaultScan));
  if (foe) {
    if (bestD <= 5.5 + terrainRangeBonus(ctx, u, foe)) {
      if (u.cooldown <= 0) {
        u.cooldown = 1.05;
        const dealt = damageUnit(ctx, foe, Math.round((u.attack + (eraWeight(civ.era) - 1) * 7) * combatMult), citadelsByCiv, u);
        const landIn = spawnBattleEffect(ctx, {
          type: 'projectile',
          projectileKind: shotKindFor(u),
          x: u.x,
          y: u.y,
          x2: foe.x,
          y2: foe.y,
          hit: { unitId: foe.id, hp: dealt },
          timer: 0.3,
          maxTimer: 0.3,
          color: unitStyleEra(u.era, u.id) >= 5 ? '#a78bfa' : '#38bdf8',
        });
        grantCombatXp(ctx, u, foe.hp <= 0 || isMythicBoss(foe.role) ? 35 : 15, landIn);
        spawnBattleEffect(ctx, {
          type: 'spark',
          x: foe.x,
          y: foe.y,
          timer: 0.25,
          maxTimer: 0.25,
          color: unitStyleEra(u.era, u.id) >= 5 ? '#c4b5fd' : '#7dd3fc',
        });
      }
    } else if (!holdingOrder) {
      u.tx = foe.x;
      u.ty = foe.y;
      moveUnit(ctx, u, dt, 3.8 + (eraWeight(civ.era) - 1) * 0.4, 'flying');
    }
    return;
  }

  const targetBldg = resolveTargetStructure(p, Math.max(14, assaultScan), false);
  if (targetBldg) {
    const db = Math.hypot(targetBldg.x + 0.5 - u.x, targetBldg.y + 0.5 - u.y);
    if (db <= 5.5) {
      if (u.cooldown <= 0) {
        u.cooldown = 1.2;
        hurtStructureTile(ctx, targetBldg, (u.attack * 1.6 * combatMult) / getFortHpMult(ctx, targetBldg.ownerCivId));
        afterCombatStructureHit(ctx, targetBldg, u); // [feat-war-economy] siege fires
        const destroyed = targetBldg.hp <= 0;
        const landIn = spawnBattleEffect(ctx, {
          type: 'projectile',
          projectileKind: shotKindFor(u),
          x: u.x,
          y: u.y,
          x2: targetBldg.x + 0.5,
          y2: targetBldg.y + 0.5,
          structHit: shotAtBuilding(targetBldg),
          timer: 0.32,
          maxTimer: 0.32,
          color: '#38bdf8',
        });
        grantCombatXp(ctx, u, destroyed ? 32 : 14, landIn);
        if (destroyed) {
          handleStructureDefeatedInCombat(ctx, targetBldg.x, targetBldg.y, civ.id, false, landIn);
        }
      }
    } else if (!holdingOrder) {
      u.tx = targetBldg.x + 0.5;
      u.ty = targetBldg.y + 0.5;
      moveUnit(ctx, u, dt, 3.8 + (eraWeight(civ.era) - 1) * 0.4, 'flying');
    }
    return;
  }

  if (holdingOrder) return;
  initTripOrigin(u);
  if (stance === 'rally' && civ.rallyPoint) {
    u.tx = civ.rallyPoint.x + 0.5;
    u.ty = civ.rallyPoint.y + 0.5;
    moveUnit(ctx, u, dt, 3.8 + (eraWeight(civ.era) - 1) * 0.4, 'flying');
    return;
  }
  if (u.state === 'idle') {
    if (u.stateTimer > 0) return;
    const hub = findNearestTile(
      ctx.tiles,
      u.x,
      u.y,
      44,
      (t) =>
        t.buildProgress >= 100 &&
        (t.structure === 'airdock' ||
          t.structure === 'town_hall' ||
          t.structure === 'market' ||
          t.structure === 'emporium') &&
        Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 5 &&
        Math.hypot(t.x + 0.5 - u.lastPayoutX!, t.y + 0.5 - u.lastPayoutY!) >= 3.0 &&
        (t.ownerCivId === civ.id ||
          (t.ownerCivId !== null &&
            (civ.relations[t.ownerCivId] === 'trade' || civ.relations[t.ownerCivId] === 'alliance')))
    );
    if (hub) {
      u.tx = hub.x + 0.5;
      u.ty = hub.y + 0.5;
      u.state = 'move';
      u.stateTimer = 8.0;
    } else if (civ.capital) {
      const ang = ctx.rng() * Math.PI * 2;
      const rad = 5 + ctx.rng() * 6;
      u.tx = Math.max(3, Math.min(MAP_SIZE - 4, u.x + Math.cos(ang) * rad));
      u.ty = Math.max(3, Math.min(MAP_SIZE - 4, u.y + Math.sin(ang) * rad));
      u.state = 'move';
      u.stateTimer = 6.0;
    } else {
      u.stateTimer = 1.5;
      return;
    }
  } else if (u.stateTimer <= 0) {
    u.state = 'idle';
    u.stateTimer = 0.8;
    return;
  }
  if (moveUnit(ctx, u, dt, 3.8 + (eraWeight(civ.era) - 1) * 0.4, 'flying')) {
    if (canAwardTripPayout(u, stance)) {
      civ.gold += 10 + eraWeight(civ.era) * 3;
      civ.knowledge += 2;
    }
    u.state = 'idle';
    u.stateTimer = 0.8;
  }
}

function stepArcherOrRangerUnit(p: MilitaryStepParams): void {
  const { ctx, u, civ, dt, citadelsByCiv, combatMult, stance, holdingOrder, assaultScan } = p;
  const isRanger = u.role === 'ranger';
  const garrisoned = isUnitGarrisoned(ctx.tiles, u);
  const baseFire = isRanger ? 4.8 : 4.2;
  const fireRange = garrisoned ? baseFire + 2.4 : baseFire;
  const searchRange = holdingOrder ? fireRange + HIGH_GROUND_MAX_DIFF : Math.max(garrisoned ? 13 : 10.5, assaultScan);
  const garrisonMult = garrisoned ? 1.35 : 1.0;
  const { foe, dist: bestD } = findNearestFoe(ctx, u, searchRange);
  if (foe) {
    if (bestD <= fireRange + terrainRangeBonus(ctx, u, foe)) {
      if (u.cooldown <= 0) {
        u.cooldown = isRanger ? 0.92 : 1.05;
        const monsterHunterMult =
          isRanger && (isMythicBoss(foe.role) || foe.isRaider) ? 1.35 : 1.0;
        const dealt = damageUnit(
          ctx,
          foe,
          Math.round((u.attack + (eraWeight(civ.era) - 1) * (isRanger ? 5 : 4)) * combatMult * garrisonMult * monsterHunterMult),
          citadelsByCiv,
          u
        );
        const landIn = spawnArrowVolley(
          ctx,
          u,
          foe.x,
          foe.y,
          0.26,
          isRanger ? '#34d399' : civ.era >= 3 ? '#38bdf8' : '#fde047',
          { unitId: foe.id, hp: dealt }
        );
        grantCombatXp(ctx, u, foe.hp <= 0 || isMythicBoss(foe.role) ? 35 : 15, landIn);
      }
    } else if (!holdingOrder) {
      u.tx = foe.x;
      u.ty = foe.y;
      moveUnit(ctx, u, dt, isRanger ? 3.5 : 2.95, 'land');
    }
  } else if (
    tryAssaultHostileStructure(
      p,
      baseFire,
      isRanger ? 1.05 : 1.15,
      0.95,
      isRanger ? 3.5 : 2.95,
      isRanger ? '#34d399' : civ.era >= 3 ? '#38bdf8' : '#fde047',
      true
    )
  ) {
    // Handled by assault order
  } else if (holdingOrder) {
    // Stay stationed
  } else if (stance === 'rally' && civ.rallyPoint) {
    moveToPatrolOrRally(ctx, u, civ, dt, isRanger ? 2.9 : 2.4, isRanger ? 3.5 : 2.95, 10, 1.8);
  } else {
    // Phase 4: Station on or patrol along connected Walls / Gates / Towers / Citadels!
    if (garrisoned && u.stateTimer <= 0) {
      const curX = Math.floor(u.x);
      const curY = Math.floor(u.y);
      const adjRamparts: Tile[] = [];
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nt = ctx.tiles[curY + dy]?.[curX + dx];
        if (nt && nt.ownerCivId === civ.id && nt.buildProgress >= 100 && isRampartStructure(nt.structure)) {
          adjRamparts.push(nt);
        }
      }
      if (adjRamparts.length > 0 && ctx.rng() < 0.65) {
        const pick = adjRamparts[Math.floor(ctx.rng() * adjRamparts.length)];
        u.tx = pick.x + 0.5;
        u.ty = pick.y + 0.5;
        u.stateTimer = 3.2;
      } else {
        u.stateTimer = 3.5;
      }
    } else if (!garrisoned && u.stateTimer <= 0) {
      const post = findNearestTile(
        ctx.tiles,
        civ.capital?.x ?? u.x,
        civ.capital?.y ?? u.y,
        16,
        (t) =>
          t.ownerCivId === civ.id &&
          t.buildProgress >= 100 &&
          isRampartStructure(t.structure)
      );
      if (post) {
        u.tx = post.x + 0.5;
        u.ty = post.y + 0.5;
        u.stateTimer = 4.0;
      }
    }
    moveUnit(ctx, u, dt, isRanger ? 3.0 : 2.4, 'land');
  }
}

function stepSapperUnit(p: MilitaryStepParams): void {
  const { ctx, u, civ, dt, citadelsByCiv, combatMult, holdingOrder, assaultScan } = p;
  // Combat Engineers: prioritize hostile fortifications (3.5x wall breach!), else repair damaged friendly walls/forts!
  const nearWall = !holdingOrder
    ? findNearestTile(
        ctx.tiles,
        u.x,
        u.y,
        Math.max(16, assaultScan),
        (t) =>
          t.ownerCivId !== null &&
          isHostilePair(ctx, civ.id, t.ownerCivId) &&
          (t.structure === 'wall' ||
            t.structure === 'gate' ||
            t.structure === 'watchtower' ||
            t.structure === 'citadel' ||
            t.structure === 'sea_fort')
      )
    : null;
  if (nearWall) {
    const dw = Math.hypot(nearWall.x + 0.5 - u.x, nearWall.y + 0.5 - u.y);
    if (dw <= 1.85) {
      if (u.cooldown <= 0) {
        u.cooldown = 1.25;
        hurtStructureTile(ctx, nearWall, (u.attack * 3.5 * combatMult) / getFortHpMult(ctx, nearWall.ownerCivId));
        const destroyed = nearWall.hp <= 0;
        grantCombatXp(ctx, u, destroyed ? 40 : 18);
        spawnBattleEffect(ctx, {
          type: 'shockwave',
          x: nearWall.x + 0.5,
          y: nearWall.y + 0.5,
          timer: 0.42,
          maxTimer: 0.42,
          color: '#f97316',
        });
        if (destroyed) {
          handleStructureDefeatedInCombat(ctx, nearWall.x, nearWall.y, civ.id, true);
        }
      }
    } else {
      u.tx = nearWall.x + 0.5;
      u.ty = nearWall.y + 0.5;
      moveUnit(ctx, u, dt, 3.3, 'land');
    }
    return;
  }

  const { foe, dist: bestD } = findNearestFoe(ctx, u, holdingOrder ? 1.8 : 7.5);
  if (foe) {
    if (bestD <= 1.65) {
      if (u.cooldown <= 0) {
        u.cooldown = 1.1;
        damageUnit(ctx, foe, Math.round((u.attack + (eraWeight(civ.era) - 1) * 5) * combatMult), citadelsByCiv, u);
        grantCombatXp(ctx, u, foe.hp <= 0 ? 30 : 12);
        spawnBattleEffect(ctx, {
          type: 'spark',
          x: foe.x,
          y: foe.y,
          timer: 0.3,
          maxTimer: 0.3,
          color: '#fb923c',
        });
      }
    } else if (!holdingOrder) {
      u.tx = foe.x;
      u.ty = foe.y;
      moveUnit(ctx, u, dt, 3.2, 'land');
    }
    return;
  }

  if (tryAssaultHostileStructure(p, 1.8, 1.2, 2.4, 3.2, '#f97316', false)) {
    return;
  }

  // Field Engineering: repair damaged friendly fortifications or seal breached walls!
  if (!holdingOrder) {
    const repairSite = findNearestTile(
      ctx.tiles,
      u.x,
      u.y,
      18,
      (t) =>
        t.ownerCivId === civ.id &&
        ((t.breached && t.structure === 'ruins') ||
          (t.buildProgress >= 100 && isRampartStructure(t.structure) && t.hp < t.maxHp))
    );
    if (repairSite) {
      const dr = Math.hypot(repairSite.x + 0.5 - u.x, repairSite.y + 0.5 - u.y);
      if (dr <= 1.6) {
        if (repairSite.breached && repairSite.structure === 'ruins') {
          const restoreSt = repairSite.breachedGate ? 'gate' : 'wall';
          const fortDef = STRUCTURE_DEFS[restoreSt];
          repairSite.breached = false;
          repairSite.breachedGate = undefined;
          repairSite.structure = restoreSt;
          repairSite.structureEra = civ.era;
          repairSite.maxHp = Math.round(fortDef.maxHp * (1 + (eraWeight(civ.era) - 1) * 0.35));
          repairSite.hp = Math.round(repairSite.maxHp * 0.55);
          repairSite.buildProgress = 100;
          ctx.markTileDirty?.(repairSite.x, repairSite.y);
          ctx.spawnEffect({
            type: 'spark',
            x: repairSite.x + 0.5,
            y: repairSite.y + 0.5,
            timer: 0.55,
            maxTimer: 0.55,
            color: '#38bdf8',
            label: 'SEALED!',
          });
        } else {
          repairSite.hp = Math.min(repairSite.maxHp, repairSite.hp + 28 * dt);
        }
      } else {
        u.tx = repairSite.x + 0.5;
        u.ty = repairSite.y + 0.5;
        moveUnit(ctx, u, dt, 3.1, 'land');
      }
      return;
    }
    moveToPatrolOrRally(ctx, u, civ, dt, 2.5, 3.1, 10, 1.5);
  }
}

function stepSiegeUnit(p: MilitaryStepParams): void {
  const { ctx, u, civ, dt, citadelsByCiv, combatMult, holdingOrder, assaultScan } = p;
  const { foe, dist: bestD } = findNearestFoe(ctx, u, holdingOrder ? 5.6 + HIGH_GROUND_MAX_DIFF : Math.max(12, assaultScan));
  if (foe) {
    if (bestD <= 5.6 + terrainRangeBonus(ctx, u, foe)) {
      if (u.cooldown <= 0) {
        u.cooldown = 1.85;
        const dealt = damageUnit(ctx, foe, Math.round((u.attack + (eraWeight(civ.era) - 1) * 8) * combatMult), citadelsByCiv, u);
        const landIn = spawnBattleEffect(ctx, {
          type: 'projectile',
          projectileKind: shotKindFor(u),
          x: u.x,
          y: u.y,
          x2: foe.x,
          y2: foe.y,
          hit: { unitId: foe.id, hp: dealt },
          timer: 0.42,
          maxTimer: 0.42,
          color: '#fb923c',
        });
        grantCombatXp(ctx, u, foe.hp <= 0 || isMythicBoss(foe.role) ? 35 : 16, landIn);
        spawnSiegeShockwave(ctx, foe.x, foe.y, '#fb923c', 0.42);
      }
    } else if (!holdingOrder) {
      u.tx = foe.x;
      u.ty = foe.y;
      moveUnit(ctx, u, dt, 1.85, 'land');
    }
    return;
  }

  const targetBldg = resolveTargetStructure(p, Math.max(16, assaultScan), false);
  if (targetBldg) {
    const db = Math.hypot(targetBldg.x + 0.5 - u.x, targetBldg.y + 0.5 - u.y);
    if (db <= 5.6) {
      if (u.cooldown <= 0) {
        u.cooldown = 1.85;
        const wallMult = targetBldg.structure === 'wall' || targetBldg.structure === 'gate' ? 2.6 : 2.2;
        hurtStructureTile(ctx, targetBldg, (u.attack * wallMult * combatMult) / getFortHpMult(ctx, targetBldg.ownerCivId));
        afterCombatStructureHit(ctx, targetBldg, u); // [feat-war-economy] siege fires
        const destroyed = targetBldg.hp <= 0;
        const landIn = spawnBattleEffect(ctx, {
          type: 'projectile',
          projectileKind: shotKindFor(u),
          x: u.x,
          y: u.y,
          x2: targetBldg.x + 0.5,
          y2: targetBldg.y + 0.5,
          structHit: shotAtBuilding(targetBldg),
          timer: 0.42,
          maxTimer: 0.42,
          color: '#fb923c',
        });
        grantCombatXp(ctx, u, destroyed ? 35 : 16, landIn);
        spawnSiegeShockwave(ctx, targetBldg.x + 0.5, targetBldg.y + 0.5, '#f97316', 0.42);
        if (destroyed) {
          handleStructureDefeatedInCombat(ctx, targetBldg.x, targetBldg.y, civ.id, true, landIn);
        }
      }
    } else if (!holdingOrder) {
      u.tx = targetBldg.x + 0.5;
      u.ty = targetBldg.y + 0.5;
      moveUnit(ctx, u, dt, 1.85, 'land');
    }
    return;
  }

  if (!holdingOrder) {
    moveToPatrolOrRally(ctx, u, civ, dt, 1.85, 2.0, 8, 2.0);
  }
}

function stepMageUnit(p: MilitaryStepParams): void {
  const { ctx, u, civ, dt, citadelsByCiv, combatMult, stance, holdingOrder, assaultScan } = p;
  // Heal wounded friendly units nearby
  for (const ally of ctx.units) {
    if (ally.civId === u.civId && ally.id !== u.id && ally.hp > 0 && ally.hp < ally.maxHp) {
      if (Math.hypot(ally.x - u.x, ally.y - u.y) <= 3.0) {
        ally.hp = Math.min(ally.maxHp, ally.hp + 7 * dt);
      }
    }
  }

  const garrisoned = isUnitGarrisoned(ctx.tiles, u);
  const fireRange = garrisoned ? 6.8 : 4.6;
  const searchRange = holdingOrder ? fireRange + HIGH_GROUND_MAX_DIFF : Math.max(garrisoned ? 12.5 : 10.5, assaultScan);
  const garrisonMult = garrisoned ? 1.35 : 1.0;
  const { foe, dist: bestD } = findNearestFoe(ctx, u, searchRange);
  if (foe) {
    if (bestD <= fireRange + terrainRangeBonus(ctx, u, foe)) {
      if (u.cooldown <= 0) {
        u.cooldown = 1.15;
        const dealt = damageUnit(
          ctx,
          foe,
          Math.round((u.attack + (eraWeight(civ.era) - 1) * 6) * combatMult * garrisonMult),
          citadelsByCiv,
          u
        );
        const landIn = spawnBattleEffect(ctx, {
          type: 'projectile',
          projectileKind: shotKindFor(u),
          x: u.x,
          y: u.y,
          x2: foe.x,
          y2: foe.y,
          hit: { unitId: foe.id, hp: dealt },
          timer: 0.3,
          maxTimer: 0.3,
          color: '#c084fc',
        });
        grantCombatXp(ctx, u, foe.hp <= 0 || isMythicBoss(foe.role) ? 35 : 15, landIn);
        spawnBattleEffect(ctx, {
          type: 'spark',
          x: foe.x,
          y: foe.y,
          timer: 0.3,
          maxTimer: 0.3,
          color: '#e879f9',
        });
      }
    } else if (!holdingOrder) {
      u.tx = foe.x;
      u.ty = foe.y;
      moveUnit(ctx, u, dt, 2.65, 'land');
    }
  } else if (tryAssaultHostileStructure(p, 4.6, 1.2, 1.05, 2.65, '#c084fc', true)) {
    // Handled by assault order
  } else {
    civ.knowledge += 0.9 * dt;
    if (holdingOrder) {
      // Hold station
    } else if (stance === 'rally' && civ.rallyPoint) {
      moveToPatrolOrRally(ctx, u, civ, dt, 2.5, 2.65, 8, 1.6);
    } else if (!garrisoned) {
      if (u.stateTimer <= 0) {
        const spire = findNearestTile(
          ctx.tiles,
          civ.capital?.x ?? u.x,
          civ.capital?.y ?? u.y,
          20,
          (t) =>
            t.ownerCivId === civ.id &&
            t.buildProgress >= 100 &&
            Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 1.5 &&
            (t.structure === 'citadel' ||
              t.structure === 'watchtower' ||
              t.structure === 'gate' ||
              t.structure === 'mage_tower' ||
              t.structure === 'academy' ||
              t.structure === 'town_hall')
        );
        if (spire) {
          u.tx = spire.x + 0.5;
          u.ty = spire.y + 0.5;
          u.stateTimer = 2.8;
        } else if (civ.capital) {
          u.tx = Math.max(2, Math.min(MAP_SIZE - 3, civ.capital.x + (ctx.rng() - 0.5) * 7));
          u.ty = Math.max(2, Math.min(MAP_SIZE - 3, civ.capital.y + (ctx.rng() - 0.5) * 7));
          u.stateTimer = 2.6;
        }
      }
      moveUnit(ctx, u, dt, 2.5, 'land');
    }
  }
}

export function stepMilitaryUnit(
  ctx: WorldContext,
  u: UnitAgent,
  civ: Civilization,
  relicMods: RelicMods,
  deityMods: DeityMods,
  frame: UnitFrameContext
): void {
  const { dt, forgedCivs, paladinsByCiv, citadelsByCiv } = frame;
  const forgeMult = forgedCivs.has(civ.id) ? 1.25 : 1.0;
  const valorMult = hasOtherPaladinNear(paladinsByCiv.get(civ.id), u) ? 1.15 : 1.0;
  const supplyMult = u.inSupply === false ? 0.8 : 1.0;
  const relicAtkMult = u.role === 'warship' ? relicMods.navalAtkMult : relicMods.landAtkMult;
  const armoryMult = armoryAttackMult(civ.warEconomy?.armorySupply ?? 1); // [feat-war-economy]
  const combatMult =
    armoryMult *
    forgeMult *
    getUnitVetDamageMult(u) *
    valorMult *
    supplyMult *
    relicAtkMult *
    deityMods.combatAtkMult;
  const stance = getEffectiveMilitaryStance(civ);
  const holdingOrder = u.orderType === 'hold';
  const assaultScan = holdingOrder ? 0 : stance === 'assault' ? 48 : 0;

  // Phase 1: Tactical Move Order (march to ordered waypoint / rampart, engaging only immediate blockers)
  if (u.orderType === 'move' && u.orderX !== undefined && u.orderY !== undefined) {
    const distOrder = Math.hypot(u.orderX - u.x, u.orderY - u.y);
    if (distOrder <= 0.32) {
      u.x = u.orderX;
      u.y = u.orderY;
      u.orderType = undefined;
      u.stateTimer = 4.5;
    } else {
      u.tx = u.orderX;
      u.ty = u.orderY;
      const moveMode = u.role === 'warship' ? 'water' : u.role === 'airship' ? 'flying' : 'land';
      const marchSpeed =
        u.role === 'cavalry'
          ? 4.2
          : u.role === 'ranger'
            ? 3.6
            : u.role === 'airship'
              ? 4.0
              : u.role === 'siege'
                ? 1.95
                : 3.1;
      if (moveUnit(ctx, u, dt, marchSpeed, moveMode)) {
        u.orderType = undefined;
        u.stateTimer = 4.0;
      }
      return;
    }
  }

  const p: MilitaryStepParams = {
    ctx,
    u,
    civ,
    dt,
    citadelsByCiv,
    combatMult,
    stance,
    holdingOrder,
    assaultScan,
  };

  if (u.role === 'warship') {
    stepWarshipUnit(p);
    return;
  }
  if (u.role === 'airship') {
    stepAirshipUnit(p);
    return;
  }
  if (u.role === 'archer' || u.role === 'ranger') {
    stepArcherOrRangerUnit(p);
    return;
  }
  if (u.role === 'sapper') {
    stepSapperUnit(p);
    return;
  }
  if (u.role === 'paladin') {
    const { foe, dist: bestD } = findNearestFoe(ctx, u, holdingOrder ? 1.9 : Math.max(11, assaultScan));
    if (foe) {
      if (bestD <= 1.8) {
        if (u.cooldown <= 0) {
          u.cooldown = 0.95;
          damageUnit(ctx, foe, Math.round((u.attack + (eraWeight(civ.era) - 1) * 7) * combatMult), citadelsByCiv, u);
          grantCombatXp(ctx, u, foe.hp <= 0 || isMythicBoss(foe.role) ? 35 : 16);
          spawnBattleEffect(ctx, {
            type: 'shockwave',
            x: foe.x,
            y: foe.y,
            timer: 0.34,
            maxTimer: 0.34,
            color: '#fde047',
          });
        }
      } else if (!holdingOrder) {
        u.tx = foe.x;
        u.ty = foe.y;
        moveUnit(ctx, u, dt, 3.35, 'land');
      }
    } else if (!holdingOrder && !tryAssaultHostileStructure(p, 1.8, 1.0, 1.35, 3.35, '#fde047', false)) {
      moveToPatrolOrRally(ctx, u, civ, dt, 2.7, 3.3, 10, 1.3);
    }
    return;
  }
  if (u.role === 'cavalry') {
    const { foe, dist: bestD } = findNearestFoe(ctx, u, holdingOrder ? 1.85 : Math.max(11, assaultScan));
    if (foe) {
      if (bestD <= 1.75 && u.cooldown <= 0) {
        u.cooldown = 0.95;
        damageUnit(ctx, foe, Math.round((u.attack + (eraWeight(civ.era) - 1) * 6) * combatMult), citadelsByCiv, u);
        grantCombatXp(ctx, u, foe.hp <= 0 || isMythicBoss(foe.role) ? 35 : 15);
        spawnBattleEffect(ctx, {
          type: 'spark',
          x: foe.x,
          y: foe.y,
          timer: 0.32,
          maxTimer: 0.32,
          color: '#fbbf24',
        });
      } else if (!holdingOrder) {
        u.tx = foe.x;
        u.ty = foe.y;
        moveUnit(ctx, u, dt, 4.3, 'land');
      }
    } else if (!holdingOrder && !tryAssaultHostileStructure(p, 1.8, 1.0, 1.15, 4.2, '#fbbf24', false)) {
      moveToPatrolOrRally(ctx, u, civ, dt, 3.6, 4.0, 12, 1.5);
    }
    return;
  }
  if (u.role === 'siege') {
    stepSiegeUnit(p);
    return;
  }
  if (u.role === 'mage') {
    stepMageUnit(p);
    return;
  }
  if (u.role === 'soldier') {
    const { foe, dist: bestD } = findNearestFoe(ctx, u, holdingOrder ? 1.65 : Math.max(9, assaultScan));

    if (foe) {
      if (bestD <= 1.55 && u.cooldown <= 0) {
        u.cooldown = 1.1;
        damageUnit(ctx, foe, Math.round((u.attack + (eraWeight(civ.era) - 1) * 6) * combatMult), citadelsByCiv, u);
        grantCombatXp(ctx, u, foe.hp <= 0 || isMythicBoss(foe.role) ? 35 : 15);
        spawnBattleEffect(ctx, {
          type: 'spark',
          x: foe.x,
          y: foe.y,
          timer: 0.35,
          maxTimer: 0.35,
          color: '#f87171',
        });
      } else if (!holdingOrder) {
        u.tx = foe.x;
        u.ty = foe.y;
        moveUnit(ctx, u, dt, 3.0, 'land');
      }
    } else if (!holdingOrder && !tryAssaultHostileStructure(p, 1.6, 1.1, 1.05, 3.0, '#f87171', false)) {
      moveToPatrolOrRally(ctx, u, civ, dt, 2.3, 2.9, 10, 1.4);
    }
  }
}

/**
 * What a dead unit is worth to the player: the bounty on a mythic boss (gold, lore, faith, the SLAYN! label, the chronicle
 * line and a champion relic), the reward for an invasion leader, a raider's gold and faith. Runs when the unit's body
 * goes, `landIn` seconds from now: the sim removes a unit the moment the lethal shot is fired, but the shot is still
 * flying and the body is still drawn (`dyingUnits`), so a bounty paid at once would pop up before the arrow arrived.
 * `landIn` is 0 for a unit that fell to a blow that hit at once, or in a context that cannot run things later: then it
 * pays out immediately, as it always did.
 *
 * A unit is collected once (it leaves `ctx.units` in the same step), so a second shot cannot pay it twice. A boss that
 * burned or sickened to death has no shot in the air and its line is written at once. The avatar's slot is cleared at
 * once too: that is bookkeeping nobody sees.
 */
function payOutKill(ctx: WorldContext, u: UnitAgent, landIn: number): void {
  const whenBodyGoes = (run: () => void): void => {
    if (landIn > 0 && ctx.runLater) ctx.runLater(landIn, run);
    else run();
  };
  const x = u.x;
  const y = u.y;
  if (isMythicBoss(u.role)) {
    const isKraken = u.role === 'kraken';
    const bossTitle =
      u.role === 'dragon' ? 'Elder Fire Drake' : isKraken ? 'Abyssal Sea Kraken' : 'Colossal Behemoth';
    if (u.playerSummoned && wasUnitHazardKilled(u)) {
      ctx.addChronicle(`The summoned ${bossTitle} perished in natural hazards (no spoils awarded).`, 'info', {
        x: Math.floor(x),
        y: Math.floor(y),
      });
      return;
    }
    const goldReward = isKraken ? 140 : 120;
    const loreReward = isKraken ? 100 : 90;
    const faithReward = u.playerSummoned && !ctx.infiniteMana ? 25 : isKraken ? 65 : 60;
    const dropsRelic = !u.playerSummoned;
    whenBodyGoes(() => {
      const chosen = ctx.getCiv(ctx.chosenCivId);
      if (chosen) {
        chosen.gold += goldReward;
        chosen.knowledge += loreReward;
      }
      ctx.addFaith(faithReward);
      ctx.spawnEffect({
        type: 'shockwave',
        x,
        y,
        timer: 1.0,
        maxTimer: 1.0,
        color: isKraken ? '#2dd4bf' : '#fbbf24',
        label: `SLAYN! +${faithReward} ⚡`,
      });
      ctx.addChronicle(
        `The ${bossTitle} was vanquished! (+${faithReward} Faith, +${goldReward} Gold, +${loreReward} Lore)`,
        'good',
        { x: Math.floor(x), y: Math.floor(y) }
      );
      if (dropsRelic) awardWarRelicDrop(ctx, x, y, bossTitle);
    });
  } else if (u.isInvasionLeader) {
    const leaderTitle = u.role === 'warship' ? 'Corsair Fleet Admiral' : 'Iron Horde Warlord';
    whenBodyGoes(() => {
      const chosen = ctx.getCiv(ctx.chosenCivId);
      if (chosen) {
        chosen.gold += 55;
        chosen.knowledge += 35;
      }
      ctx.addFaith(25);
      awardWarRelicDrop(ctx, x, y, leaderTitle);
    });
  } else if (u.isRaider) {
    whenBodyGoes(() => {
      const chosen = ctx.getCiv(ctx.chosenCivId);
      if (chosen) chosen.gold += 8;
      ctx.addFaith(4);
    });
  } else if (u.role === 'avatar') {
    const c = ctx.getCiv(u.civId);
    if (c && c.avatarUnitId === u.id) c.avatarUnitId = null;
  }
}

/** 3. Collect Dead Units, Award Boss Bounties & Drop Champion War Relics. */
export function collectDeadUnitsAndBounties(ctx: WorldContext): void {
  // A unit a shot has killed is out of the sim at once (nobody targets it, it counts for no population), but the shot is
  // still in the air: keep the body in `dyingUnits` for the renderers until that shot touches down, so it does not vanish
  // before the arrow reaches it. What the kill is worth waits for the same moment (`payOutKill`), so the bounty, its label
  // and its chronicle line arrive as the body goes. Display bookkeeping only: the sim never reads the list back.
  const inAir = pendingHitHp(ctx.effects);
  if (ctx.dyingUnits && ctx.dyingUnits.length > 0) {
    ctx.dyingUnits = ctx.dyingUnits.filter((d) => stillDying(d, inAir));
  }
  const alive: UnitAgent[] = [];
  let diedCount = 0;
  for (const u of ctx.units) {
    if (u.hp > 0) {
      alive.push(u);
      continue;
    }
    diedCount++;
    let landIn = 0;
    if (stillDying(u, inAir)) {
      u.state = 'idle'; // it stands where it fell hit, it does not keep walking in place while the shot arrives
      (ctx.dyingUnits ??= []).push(u);
      landIn = deathLandIn(u, ctx.effects);
    }
    payOutKill(ctx, u, landIn);
  }
  ctx.units = alive;
  if (diedCount > 0) {
    ctx.recalculatePopAndCap();
  }
}
