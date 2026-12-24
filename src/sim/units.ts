import { findShortestGridPath, isRailTile } from './citySystems.ts';
import { isElevatedDeckOverhead } from './elRailPlacement.ts';
import { isElRailDeck } from './elRailRamps.ts';
import { RAIL_GROUND, type RailPath, findRailRoute, visitRailNetwork } from './railRouting.ts';
import {
  ROAD_STYLE_DEFS,
  STRUCTURE_DEFS,
  getEffectiveRoadStyle,
  getMultiTileSize,
  getUnitVeterancyRank,
  isCombatUnitRole,
  isMegaWonder,
  isMultiTile,
  isMultiTilePrimary,
  isMunicipalVehicleRole,
  isViaductStation,
  eraWeight,
} from './constants.ts';
import { isTransitPriority } from './roadSpec.ts';
import { landfillFillBucket } from './utilities/waste.ts';
import { unitStyleEra } from '../render/styleEra.ts';
import { hpVisualCrossed } from './war/damageBucket.ts';
import {
  collectCruiseBerthCandidates,
  findCargoShipTargets,
  findCruiseShipTargets,
  isNavigableWater,
  isRoadPassable,
} from './maritime.ts';
import { findWaterTaxiNetwork, isWaterTaxiNavigable } from './canalsAndFlood.ts';
import { isPortDelivery, recordFreightDeliveryProfit } from './exportContracts.ts';
import { hasRefinedFuelSupply } from './businessEcosystem.ts';
import { getDrawbridgeLiftPhase, unitsWaitingAtBridge } from '../render3d/dynamic/drawbridgeState.ts';
import { getDeityModifiers } from './pantheon.ts';
import { builderProgressPerSecond } from './construction.ts';
import { isNonHostileRelation } from './regional.ts';
import { getSeasonalModifiers } from './seasons.ts';
import { StructureCensus, getRealtimeStructureCensus } from './structureCensus.ts';
import { noteElementsTile } from './elements.ts';
import { cemeteryLotCapacity, hasDeathcareRoadAccess, isHearseHome } from './deathcare.ts';
import { excavateRuinsTile, isUnexploredRuin } from './tourism.ts';
import { isNightlifeVenue } from './nightlife.ts';
import { isReservedDeposit } from './mineSites.ts';
import {
  FISH_MIN_CATCH,
  boatOriginDock,
  findShoalFor,
  fishStock,
  isFishShoal,
  takeCatch,
  waterLineClear,
} from './fishing.ts';
import { noteFoodLanded } from './foodSources.ts';
import {
  HUNTER_SPEED,
  HUNT_GET_AWAY_RANGE,
  HUNT_HOME_RANGE,
  HUNT_LOOK_EVERY_S,
  HUNT_REST_S,
  HUNT_STRIKE_RANGE,
  HUNT_TRIP_LIMIT_S,
  HUNT_WORK_S,
  huntFoodFor,
  nearestDeer,
} from './hunting.ts';
import { advanceResponse, distanceToFootprint, isHeld } from './incidents.ts';
import { stepParadeFloat } from './spectacles.ts';
// [feat-budget-emergency]
import { responderDriveMult } from './emergencyResponse.ts';
// [/feat-budget-emergency]
import { type StreetGoal, clearStreetRoute, driveAlongStreets, isWaitingForBridge } from './responderPath.ts'; // [review-fix]
// [feat-war-economy]
import { armoryAttackMult } from './war/armorySupply.ts';
import { maybeStartSiegeFire, siegeRoll } from './war/siegeDamage.ts';
import { recordSiegeFire } from './war/warEconomyTick.ts';
import { terrainCombatMods } from './war/terrainCombat.ts';
import { terrainSpeedMult } from './war/terrainMovement.ts';
import { chokepointScore } from './war/chokepoints.ts';
import { LANDING_SEC, flightSecOf, projectileKindOf } from './war/shotTiming.ts';
import { deathLandIn, pendingHitHp, stillDying } from './war/hitHold.ts';
import { pickDefensivePosition } from './war/aiTerrainTactics.ts';
import { HIGH_GROUND_MAX_DIFF } from './war/terrainCombatConfig.ts';
// [/feat-war-economy]
import {
  awardWarRelicDrop,
  collectSupplyHubsByCiv,
  evaluateNavalBlockades,
  findNearestWallBreach,
  findNextRampartStep,
  getActiveRelicModifiers,
  handleStructureDefeatedInCombat,
  isHostileUnit,
  isRampartCapableRole,
  isRampartStructure,
  markUnitHazardKilled,
  updateUnitSupplyRealtime,
  wasUnitHazardKilled,
} from './warfare.ts';
import {
  Civilization,
  Coord,
  MAP_SIZE,
  MilitaryStance,
  Tile,
  TransitLine,
  UnitAgent,
  WorldContext,
  VisualEffect,
  ProjectileKind,
  ShotHit,
  ShotAtBuilding,
  type TerrainCombatMods,
  type StructureType,
  type UnitRole,
} from '../types.ts';

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

/** Seconds an idle cargo ship with no reachable trade target waits before searching again. */
export const CARGO_SHIP_RETRY_S = 2.0;

function tileAt(tiles: Tile[][], fx: number, fy: number): Tile | null {
  const tx = Math.floor(fx);
  const ty = Math.floor(fy);
  if (!inBounds(tx, ty)) return null;
  return tiles[ty][tx];
}

function isPassableLand(t: Tile | null): boolean {
  if (!t) return false;
  if (t.terrain === 'lava' || t.structure === 'canal') return false;
  if (t.structure === 'drawbridge' && t.drawbridgeOpen) return false;
  if (t.elevation === 0 && !isRoadPassable(t) && t.structure !== 'sea_fort') return false;
  if (t.elevation >= 3 && !isRoadPassable(t) && !t.isTunnel && !t.tunnelTube) return false;
  return true;
}

function isPassableWater(t: Tile | null): boolean {
  return isNavigableWater(t);
}

function areCivsNonHostile(ctx: WorldContext, civA: number | null, civB: number | null): boolean {
  if (civA === null || civB === null) return false;
  if (civA === civB) return true;
  const a = ctx.getCiv(civA);
  const b = ctx.getCiv(civB);
  if (!a || !b || !a.isAlive || !b.isAlive) return false;
  return isNonHostileRelation(a.relations[civB]) && isNonHostileRelation(b.relations[civA]);
}

function getFortHpMult(ctx: WorldContext, ownerCivId: number | null): number {
  const def = ctx.getCiv(ownerCivId);
  if (!def) return 1.0;
  return (
    getDeityModifiers(
      def.deityAspect,
      def.deityPerkTier ?? 1,
      (def.festivalTimer ?? 0) > 0
    ).fortHpMult * getActiveRelicModifiers(ctx, ownerCivId).fortHpMult
  );
}

function isMythicBoss(role: UnitAgent['role']): boolean {
  return role === 'dragon' || role === 'behemoth' || role === 'kraken';
}

function isBlockedByWall(ctx: WorldContext, u: UnitAgent, t: Tile | null): boolean {
  if (!t || t.buildProgress < 100 || t.breached) return false;
  if (t.ownerCivId !== null && !ctx.getCiv(t.ownerCivId)?.isAlive) return false;
  if (t.structure === 'wall' || t.structure === 'citadel' || t.structure === 'sea_fort') {
    return isMythicBoss(u.role) || Boolean(u.isRaider) || isHostilePair(ctx, u.civId, t.ownerCivId);
  }
  if (t.structure === 'gate') {
    if (isMythicBoss(u.role) || Boolean(u.isRaider) || isHostilePair(ctx, u.civId, t.ownerCivId)) return true;
    if (u.civId === null || t.ownerCivId === null) return true;
    if (u.civId === t.ownerCivId) return false;
    const owner = ctx.getCiv(t.ownerCivId);
    const rel = owner?.relations[u.civId];
    return rel !== 'trade' && rel !== 'alliance';
  }
  return false;
}

/** Takes the level of the next tile of `route`, noting the tiles where the train runs under a viaduct. */
function followRailLevels(u: UnitAgent, tiles: Tile[][], route: RailPath): void {
  u.railLevel = route.levels[1];
  for (let i = 0; i < 2; i++) {
    const p = route.path[i];
    if (!isElRailDeck(tiles[p.y]?.[p.x])) continue;
    const idx = p.y * MAP_SIZE + p.x;
    const rest = (u.railUnder ?? []).filter((n) => n !== idx);
    // The last few are enough to cover the length of the train.
    if (route.levels[i] === RAIL_GROUND) rest.push(idx);
    u.railUnder = rest.length > 0 ? rest.slice(-4) : undefined;
  }
}

function stepUnitAlongTransitLine(
  ctx: WorldContext,
  u: UnitAgent,
  civ: Civilization,
  line: TransitLine,
  speed: number,
  dt: number,
  sparkColor: string,
  stopGold: number
): void {
  const path = line.path!;
  const maxIdx = path.length - 1;
  let dir: 1 | -1 = u.routeDir === -1 ? -1 : 1;
  let idx =
    typeof u.routeWaypointIdx === 'number'
      ? Math.max(0, Math.min(maxIdx, Math.round(u.routeWaypointIdx)))
      : 0;
  const target = path[idx];
  const targetTile = ctx.tiles[target.y]?.[target.x];
  const curTile = tileAt(ctx.tiles, u.x, u.y);
  if (
    targetTile?.structure === 'drawbridge' &&
    targetTile.drawbridgeOpen &&
    curTile !== targetTile &&
    u.role !== 'train' &&
    u.role !== 'freight_train'
  ) {
    u.animPhase += dt * 3;
    return;
  }
  u.tx = target.x + 0.5;
  u.ty = target.y + 0.5;
  u.state = dir > 0 ? 'move' : 'return';
  const dx = u.tx - u.x;
  const dy = u.ty - u.y;
  const d = Math.hypot(dx, dy);
  const effectiveSpeed = CALM_SIM_ROLES.has(u.role) ? speed * CALM_SIM_PACE : speed;
  const step = effectiveSpeed * dt;
  u.animPhase += dt * (CALM_SIM_ROLES.has(u.role) ? 5.2 : 8);
  if (d <= step + 0.05) {
    u.x = u.tx;
    u.y = u.ty;
    const isStop = Boolean(
      line.stops?.some((s) => s.x === target.x && s.y === target.y)
    );
    idx += dir;
    if (idx > maxIdx) {
      if (line.loop && maxIdx >= 2) {
        idx = 1;
        dir = 1;
      } else {
        idx = Math.max(0, maxIdx - 1);
        dir = -1;
      }
      civ.gold += stopGold;
      ctx.spawnEffect({
        type: 'spark',
        x: u.x,
        y: u.y,
        timer: 0.45,
        maxTimer: 0.45,
        color: sparkColor,
      });
    } else if (idx < 0) {
      if (line.loop && maxIdx >= 2) {
        idx = Math.max(0, maxIdx - 1);
        dir = -1;
      } else {
        idx = Math.min(maxIdx, 1);
        dir = 1;
      }
      civ.gold += stopGold;
      ctx.spawnEffect({
        type: 'spark',
        x: u.x,
        y: u.y,
        timer: 0.45,
        maxTimer: 0.45,
        color: sparkColor,
      });
    } else if (isStop) {
      civ.gold += u.role === 'tour_bus' ? stopGold : stopGold * 0.35;
      if (u.role === 'tour_bus') {
        ctx.spawnEffect({
          type: 'spark',
          x: u.x,
          y: u.y,
          timer: 0.4,
          maxTimer: 0.4,
          color: sparkColor,
        });
      }
    }
    u.routeWaypointIdx = idx;
    u.routeDir = dir;
  } else if (d > 0.001) {
    u.x += (dx / d) * step;
    u.y += (dy / d) * step;
  }
}

export function isUnitGarrisoned(tiles: Tile[][], u: UnitAgent): boolean {
  if (!isRampartCapableRole(u.role)) return false;
  const t = tileAt(tiles, u.x, u.y);
  return Boolean(
    t &&
      t.buildProgress >= 100 &&
      t.ownerCivId === u.civId &&
      isRampartStructure(t.structure)
  );
}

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
): void {
  for (let i = 0; i < 3; i++) {
    const spreadX = i === 0 ? 0 : (volleyHash(u.id, ctx.totalTicks, i * 2) - 0.5) * 0.5;
    const spreadY = i === 0 ? 0 : (volleyHash(u.id, ctx.totalTicks, i * 2 + 1) - 0.5) * 0.5;
    spawnBattleEffect(ctx, {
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
  }
  // The only guns in the game are the Age IV rail rifles, so only those puff (a pale vapour, not black powder).
  if (unitStyleEra(u.era, u.id) === 4) {
    spawnBattleEffect(ctx, { type: 'muzzle_smoke', x: u.x, y: u.y, timer: 1.2, maxTimer: 1.2, color: '#e0f2fe' });
  }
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

/** Roles that walk on land and feel forest and slopes (vehicles, civilians and water or air units do not). */
const TERRAIN_SLOWED_ROLES: ReadonlySet<UnitRole> = new Set<UnitRole>([
  'soldier', 'archer', 'ranger', 'cavalry', 'sapper', 'siege', 'mage', 'paladin',
]);
// [/feat-terrain-combat]

/**
 * Takes hit points off a unit and returns how many it took. A ranged shot carries that number to the health bar
 * (`VisualEffect.hit`), so the bar waits for the shot to land instead of dropping the moment it is fired.
 */
function damageUnit(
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

function grantCombatXp(ctx: WorldContext, u: UnitAgent, gained: number): void {
  const xpMult = getActiveRelicModifiers(ctx, u.civId).xpMult;
  const prevRank = getUnitVeterancyRank(u.xp ?? 0);
  const nextXp = Math.min(250, (u.xp ?? 0) + Math.round(gained * xpMult));
  u.xp = nextXp;
  const nextRank = getUnitVeterancyRank(nextXp);
  if (nextRank > prevRank) {
    u.maxHp = Math.round(u.maxHp * 1.15);
    u.hp = Math.min(u.maxHp, u.hp + Math.round(u.maxHp * 0.25));
  }
}

export function getEffectiveMilitaryStance(civ: Civilization): MilitaryStance {
  return civ.militaryStance ?? (civ.rallyPoint ? 'rally' : 'guard');
}

function stepEscapeUnpassableLand(
  ctx: WorldContext,
  u: UnitAgent,
  cur: Tile,
  nextTile: Tile | null,
  nx: number,
  ny: number,
  step: number
): boolean {
  // If spawned on an unroaded mountain (elevation >= 3), allow walking downhill off it onto lower dry land,
  // while never climbing up onto higher mountains or wading into water/lava/canals.
  if (cur.elevation >= 3 && cur.terrain !== 'lava' && cur.structure !== 'canal') {
    if (
      nextTile &&
      nextTile.terrain !== 'lava' &&
      nextTile.structure !== 'canal' &&
      nextTile.elevation > 0 &&
      nextTile.elevation <= cur.elevation &&
      !(nextTile.structure === 'drawbridge' && nextTile.drawbridgeOpen) &&
      !isBlockedByWall(ctx, u, nextTile)
    ) {
      u.x = nx;
      u.y = ny;
      return true;
    }
  }
  // A land unit already on a drawbridge when it opened carries on along the deck, or off it, the way it was heading.
  if (
    cur.structure === 'drawbridge' &&
    cur.drawbridgeOpen &&
    nextTile &&
    (nextTile.structure === 'drawbridge' || isPassableLand(nextTile)) &&
    !isBlockedByWall(ctx, u, nextTile)
  ) {
    u.x = nx;
    u.y = ny;
    return true;
  }
  // On water, canal, lava, or an open drawbridge: only allow escaping onto an adjacent passable land tile,
  // NEVER stepping water-to-water across open oceans!
  let bestLand: Tile | null = null;
  let bestDist = Infinity;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const adj = ctx.tiles[cur.y + dy]?.[cur.x + dx] ?? null;
      if (!isPassableLand(adj) || isBlockedByWall(ctx, u, adj)) continue;
      const dAdj = Math.hypot(adj!.x + 0.5 - u.x, adj!.y + 0.5 - u.y);
      if (dAdj < bestDist) {
        bestDist = dAdj;
        bestLand = adj;
      }
    }
  }
  if (!bestLand) return false;
  const ldx = bestLand.x + 0.5 - u.x;
  const ldy = bestLand.y + 0.5 - u.y;
  const ld = Math.hypot(ldx, ldy);
  if (ld <= 0.001) return false;
  const ex = u.x + (ldx / ld) * step;
  const ey = u.y + (ldy / ld) * step;
  const et = tileAt(ctx.tiles, ex, ey);
  if (et === cur || (isPassableLand(et) && !isBlockedByWall(ctx, u, et))) {
    u.x = ex;
    u.y = ey;
    return true;
  }
  return false;
}

const CALM_SIM_PACE = 0.34;
const CALM_SIM_ROLES: ReadonlySet<UnitRole> = new Set<UnitRole>([
  'villager',
  'builder',
  'trader',
  'scholar',
  'priest',
  'bus',
  'tram',
  'tour_bus',
  'train',
  'freight_train',
  'sanitation_truck',
  'dump_truck',
  'school_bus',
  'hearse',
  'delivery_van',
  'water_taxi',
  'ferry',
  'cargo_ship',
  'cruise_ship',
  'boat',
  'freight_truck',
  'airship',
]);

function moveUnit(
  ctx: WorldContext,
  u: UnitAgent,
  dt: number,
  baseSpeed: number,
  mode: 'land' | 'water' | 'flying' | 'amphibious'
): boolean {
  const { tiles } = ctx;
  const dx = u.tx - u.x;
  const dy = u.ty - u.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.14) {
    u.x = u.tx;
    u.y = u.ty;
    return true;
  }

  if (mode === 'water' && heldAtBridge.has(u)) return false; // waiting for a drawbridge to rise
  unitsWaitingAtBridge.delete(u);

  const cur = tileAt(tiles, u.x, u.y);
  let speed = CALM_SIM_ROLES.has(u.role) ? baseSpeed * CALM_SIM_PACE : baseSpeed;
  if (mode === 'land' && cur) {
    if (isRoadPassable(cur)) {
      const owner = u.civId !== null ? ctx.getCiv(u.civId) : undefined;
      const transitBoost = owner?.ordinances?.transit_subsidy ? 1.25 : 1.0;
      const rStyle =
        cur.structure === 'gate' || cur.structure === 'drawbridge'
          ? 'cobble'
          : getEffectiveRoadStyle(cur);
      const sDef = ROAD_STYLE_DEFS[rStyle];
      const cobbleLevelMult = 1.55 + Math.max(0, (cur.level ?? 1) - 1) * 0.15;
      let tierMult =
        rStyle === 'cobble'
          ? Math.max(sDef.speedMult, cobbleLevelMult)
          : sDef.speedMult + (rStyle === 'dirt' ? Math.max(0, (cur.level ?? 1) - 1) * 0.1 : 0);
      const isEmergencySiren =
        u.role === 'fire_engine' ||
        u.role === 'police_car' ||
        u.role === 'medic_cart' ||
        // [feat-budget-emergency]
        u.role === 'repair_crew';
        // [/feat-budget-emergency]
      const isBusOrEmergency =
        u.role === 'bus' ||
        u.role === 'school_bus' ||
        u.role === 'tram' ||
        u.role === 'tour_bus' ||
        isEmergencySiren ||
        u.role === 'sanitation_truck' ||
        u.role === 'dump_truck' ||
        u.role === 'hearse';
      const isActiveWalker =
        u.role === 'villager' ||
        u.role === 'builder' ||
        u.role === 'scholar' ||
        u.role === 'priest' ||
        u.role === 'trader';
      if (rStyle === 'bus_tram' && isBusOrEmergency) {
        tierMult = 2.25;
      } else if (rStyle === 'bike_green' && isActiveWalker) {
        tierMult = 1.35;
      }
      if (isActiveWalker) {
        tierMult = Math.min(tierMult, rStyle === 'bike_green' ? 1.35 : 1.25);
      }
      if (isEmergencySiren) {
        tierMult *= 1.25;
      }
      const skipJamPenalty = isEmergencySiren || ((rStyle === 'bus_tram' || isTransitPriority(cur)) && isBusOrEmergency);
      const jamPenalty = skipJamPenalty
        ? 1.0
        : Math.max(0.75, 1 - Math.max(0, (cur.trafficLoad ?? 0) - 65) * 0.006);
      speed *= tierMult * transitBoost * jamPenalty;
    } else if (cur.structure === 'pedestrian_street' && isMunicipalVehicleRole(u.role)) {
      speed *= 1.15;
    } else if (
      u.civId !== null &&
      cur.ownerCivId === u.civId &&
      cur.buildProgress >= 100 &&
      isRampartCapableRole(u.role) &&
      isRampartStructure(cur.structure)
    ) {
      speed *= 1.45;
    } else if (u.role === 'ranger' && cur.elevation >= 2) {
      speed *= 1.25;
    }
    if (cur.blessedTimer > 0) speed *= 1.35;
    // [feat-terrain-combat] Forest, slopes and roads slow or speed up marching troops (look one step ahead).
    if (TERRAIN_SLOWED_ROLES.has(u.role)) {
      const ahead = tileAt(tiles, u.x + (dx / d) * 0.6, u.y + (dy / d) * 0.6);
      if (ahead) speed *= terrainSpeedMult(u.role, cur, ahead);
    }
  } else if (mode === 'amphibious' && cur) {
    if (cur.elevation > 0) speed *= 0.6;
    if (cur.blessedTimer > 0) speed *= 1.2;
  } else if (mode === 'flying' && cur && cur.blessedTimer > 0) {
    speed *= 1.25;
  }

  if (u.civId !== null && isCombatUnitRole(u.role)) {
    speed *= getActiveRelicModifiers(ctx, u.civId).speedMult;
    if (u.inSupply === false) {
      speed *= 0.8;
    }
  }

  let dirX = dx / d;
  let dirY = dy / d;

  // Phase 4: Connected Rampart Walk along orthogonal Walls / Gates / Towers / Citadels
  if (
    mode === 'land' &&
    d > 1.05 &&
    u.civId !== null &&
    isRampartCapableRole(u.role) &&
    cur &&
    cur.ownerCivId === u.civId &&
    isRampartStructure(cur.structure)
  ) {
    const rampStep = findNextRampartStep(ctx, u, u.civId, u.tx, u.ty);
    if (rampStep) {
      const rdx = rampStep.x + 0.5 - u.x;
      const rdy = rampStep.y + 0.5 - u.y;
      const rd = Math.hypot(rdx, rdy);
      if (rd > 0.08) {
        dirX = rdx / rd;
        dirY = rdy / rd;
      }
    }
  }
  const isCivilianWalker =
    u.role === 'villager' ||
    u.role === 'builder' ||
    u.role === 'trader' ||
    u.role === 'priest' ||
    u.role === 'scholar' ||
    u.role === 'parade_float' ||
    isMunicipalVehicleRole(u.role);
  if (mode === 'land' && isCivilianWalker && d > 2.6 && cur) {
    let bestRoadDist = d - 0.35;
    let bestStepX: number | null = null;
    let bestStepY: number | null = null;
    for (const [ox, oy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const rt = tileAt(tiles, cur.x + ox + 0.5, cur.y + oy + 0.5);
      if (!rt) continue;
      const serviceCanUsePlaza =
        (u.role === 'fire_engine' ||
          u.role === 'police_car' ||
          u.role === 'medic_cart' ||
          // [feat-budget-emergency]
          u.role === 'repair_crew' ||
          // [/feat-budget-emergency]
          u.role === 'sanitation_truck' ||
          u.role === 'dump_truck' ||
          u.role === 'school_bus' ||
          u.role === 'hearse' ||
          u.role === 'parade_float') &&
        rt.structure === 'pedestrian_street';
      // A raised drawbridge is still the way to go (they wait at it), unless it has stayed up too long
      if (rt.structure === 'drawbridge' && rt.drawbridgeOpen && !isWorthWaitingFor(rt)) continue;
      if (
        !isRoadPassable(rt) &&
        rt.structure !== 'transit_depot' &&
        rt.structure !== 'metro_station' &&
        !serviceCanUsePlaza
      ) {
        continue;
      }
      if (isBlockedByWall(ctx, u, rt)) continue;
      const rx = rt.x + 0.5;
      const ry = rt.y + 0.5;
      const rem = Math.hypot(u.tx - rx, u.ty - ry);
      if (rem < bestRoadDist) {
        bestRoadDist = rem;
        bestStepX = rx;
        bestStepY = ry;
      }
    }
    if (bestStepX !== null && bestStepY !== null) {
      const sdx = bestStepX - u.x;
      const sdy = bestStepY - u.y;
      const sd = Math.hypot(sdx, sdy);
      if (sd > 0.08) {
        dirX = sdx / sd;
        dirY = sdy / sd;
      }
    }
  }

  const step = Math.min(d, speed * dt);
  const nx = u.x + dirX * step;
  const ny = u.y + dirY * step;
  const nextTile = tileAt(tiles, nx, ny);

  if (mode === 'flying') {
    u.x = Math.max(0.5, Math.min(MAP_SIZE - 0.5, nx));
    u.y = Math.max(0.5, Math.min(MAP_SIZE - 0.5, ny));
  } else if (mode === 'water') {
    if (isPassableWater(nextTile) && !isBlockedByWall(ctx, u, nextTile)) {
      u.x = nx;
      u.y = ny;
    } else {
      return true;
    }
  } else if (mode === 'amphibious') {
    const passableAmp = nextTile !== null && nextTile.terrain !== 'lava' && nextTile.elevation <= 1;
    if (passableAmp && !isBlockedByWall(ctx, u, nextTile)) {
      u.x = nx;
      u.y = ny;
    } else if (isBlockedByWall(ctx, u, nextTile) && nextTile) {
      u.tx = nextTile.x + 0.5;
      u.ty = nextTile.y + 0.5;
      return true;
    } else {
      const altX = u.x + (-dy / d) * step * 0.85;
      const altY = u.y + (dx / d) * step * 0.85;
      const altTile = tileAt(tiles, altX, altY);
      if (altTile && altTile.terrain !== 'lava' && altTile.elevation <= 1 && !isBlockedByWall(ctx, u, altTile)) {
        u.x = altX;
        u.y = altY;
      } else {
        return true;
      }
    }
  } else {
    const blockedWall = isBlockedByWall(ctx, u, nextTile);
    if (!blockedWall && isPassableLand(nextTile)) {
      u.x = nx;
      u.y = ny;
    } else if (!blockedWall && cur && !isPassableLand(cur) && stepEscapeUnpassableLand(ctx, u, cur, nextTile, nx, ny, step)) {
      // Escaped water / mountain onto adjacent passable land
    } else if (!blockedWall && cur && nextTile?.drawbridgeOpen && isPassableLand(cur) && isWorthWaitingFor(nextTile)) {
      // Stand at the end of a raised drawbridge until it is down, rather than turning aside
      unitsWaitingAtBridge.add(u);
      return false;
    } else if (blockedWall && nextTile && isMythicBoss(u.role)) {
      u.tx = nextTile.x + 0.5;
      u.ty = nextTile.y + 0.5;
      return true;
    } else {
      // Phase 4: If blocked by an intact enemy wall, funnel through any nearby carved Wall Breach!
      if (blockedWall) {
        const breach = findNearestWallBreach(ctx, u.x, u.y, 7);
        if (breach) {
          const bdx = breach.x + 0.5 - u.x;
          const bdy = breach.y + 0.5 - u.y;
          const bd = Math.hypot(bdx, bdy);
          if (bd > 0.1) {
            const bx = u.x + (bdx / bd) * step;
            const by = u.y + (bdy / bd) * step;
            const bt = tileAt(tiles, bx, by);
            if (isPassableLand(bt) && !isBlockedByWall(ctx, u, bt)) {
              u.x = bx;
              u.y = by;
              u.animPhase += dt * 7.5;
              return false;
            }
          }
        }
      }
      // Nudge tangentially around ponds/lava/hostile walls
      const altX = u.x + (-dy / d) * step * 0.8;
      const altY = u.y + (dx / d) * step * 0.8;
      const altTile = tileAt(tiles, altX, altY);
      if (isPassableLand(altTile) && !isBlockedByWall(ctx, u, altTile)) {
        u.x = altX;
        u.y = altY;
      } else {
        return true;
      }
    }
  }

  u.animPhase += dt * 7.5;
  return false;
}

/**
 * Whether an idle villager of `civ` walks to this tile to work: a finished work building of a civ it is not at war
 * with, or bare ground with a berry, timber, stone or gold-ore node left in it. Coal and oil never count: a seam is
 * dug only by a Coal Mine, a field pumped only by an Oil Derrick, and villagers carry neither. That also covers the
 * deposit under a standing mine or derrick.
 */
export function isVillagerWorkSite(ctx: WorldContext, civ: Civilization, t: Tile, needFood: boolean): boolean {
  return (
    (t.ownerCivId !== null &&
      areCivsNonHostile(ctx, civ.id, t.ownerCivId) &&
      t.buildProgress >= 100 &&
      ((needFood && t.structure === 'farm') ||
        t.structure === 'farm' ||
        t.structure === 'lumber_camp' ||
        t.structure === 'mine' ||
        t.structure === 'workshop' ||
        t.structure === 'factory' ||
        t.structure === 'office_tower' ||
        t.structure === 'market' ||
        t.structure === 'emporium' ||
        t.structure === 'food_plant' ||
        t.structure === 'brewery' ||
        t.structure === 'furniture_mill' ||
        t.structure === 'textile_plant' ||
        t.structure === 'electronics_plant' ||
        t.structure === 'logistics_hub' ||
        t.structure === 'pharma_lab' ||
        t.structure === 'auto_plant' ||
        t.structure === 'department_store' ||
        t.structure === 'boutique_arcade' ||
        t.structure === 'business_park' ||
        t.structure === 'showroom' ||
        t.structure === 'data_center' ||
        t.structure === 'grocer' ||
        t.structure === 'bistro' ||
        t.structure === 'taproom' ||
        t.structure === 'cocktail_bar')) ||
    (t.elevation > 0 && t.resourceNode !== 'none' && !isReservedDeposit(t) && t.resourceAmount > 0)
  );
}

function findNearestTile(
  tiles: Tile[][],
  ox: number,
  oy: number,
  radius: number,
  pred: (t: Tile) => boolean
): Tile | null {
  // Same answer as a row-major scan of the square keeping the first strictly nearer hit: least distance, ties to
  // the least (y, x). Rows and columns go outward from the origin and stop once a leg alone exceeds the best
  // distance (hypot is never below either leg), and `pred` (pure) only runs on tiles that could still win.
  const minX = Math.max(0, Math.floor(ox - radius));
  const maxX = Math.min(MAP_SIZE - 1, Math.ceil(ox + radius));
  const minY = Math.max(0, Math.floor(oy - radius));
  const maxY = Math.min(MAP_SIZE - 1, Math.ceil(oy + radius));
  if (!(minX <= maxX && minY <= maxY)) return null;
  const cx = Math.min(maxX, Math.max(minX, Math.floor(ox)));
  const cy = Math.min(maxY, Math.max(minY, Math.floor(oy)));
  let best: Tile | null = null;
  let bestDist = Infinity;
  let bestX = 0;
  let bestY = 0;

  for (let step = 0; ; step++) {
    let scanned = false;
    for (let side = 0; side < 2; side++) {
      const y = side === 0 ? cy + step : cy - 1 - step;
      if (y < minY || y > maxY) continue;
      const dy = y + 0.5 - oy;
      if (Math.abs(dy) > bestDist) continue; // rows farther out on this side are farther still
      scanned = true;
      const row = tiles[y];
      for (let dir = 0; dir < 2; dir++) {
        const inc = dir === 0 ? 1 : -1;
        for (let x = dir === 0 ? cx : cx - 1; x >= minX && x <= maxX; x += inc) {
          const dx = x + 0.5 - ox;
          if (Math.abs(dx) > bestDist) break;
          const t = row[x];
          let d: number;
          if (best === null) {
            if (!pred(t)) continue;
            d = Math.hypot(dx, dy);
          } else {
            d = Math.hypot(dx, dy);
            if (d > bestDist || (d === bestDist && (y > bestY || (y === bestY && x > bestX)))) continue;
            if (!pred(t)) continue;
          }
          best = t;
          bestDist = d;
          bestX = x;
          bestY = y;
        }
      }
    }
    if (!scanned) break;
  }
  return best;
}

function findDropoff(ctx: WorldContext, civ: Civilization, ox: number, oy: number): { x: number; y: number } {
  const drop = findNearestTile(
    ctx.tiles,
    ox,
    oy,
    22,
    (t) =>
      t.ownerCivId === civ.id &&
      t.buildProgress >= 100 &&
      (t.structure === 'town_hall' ||
        t.structure === 'market' ||
        t.structure === 'warehouse' ||
        t.structure === 'emporium')
  );
  if (drop) return { x: drop.x + 0.5, y: drop.y + 0.5 };
  if (civ.capital) return { x: civ.capital.x + 0.5, y: civ.capital.y + 0.5 };
  return { x: ox, y: oy };
}

function isHostilePair(ctx: WorldContext, civA: number | null, civB: number | null): boolean {
  if (civA === null || civB === null || civA === civB) return false;
  const a = ctx.getCiv(civA);
  const b = ctx.getCiv(civB);
  if (!a || !b || !a.isAlive || !b.isAlive) return false;
  return a.relations[civB] === 'war' || b.relations[civA] === 'war';
}

function initTripOrigin(u: UnitAgent): void {
  if (u.lastPayoutX === undefined || u.lastPayoutY === undefined) {
    u.lastPayoutX = u.x;
    u.lastPayoutY = u.y;
  }
}

function canAwardTripPayout(u: UnitAgent, stance?: MilitaryStance): boolean {
  if (stance === 'rally') return false;
  if (Math.hypot(u.tx - u.x, u.ty - u.y) > 0.35) return false;
  if (
    u.lastPayoutX !== undefined &&
    u.lastPayoutY !== undefined &&
    Math.hypot(u.x - u.lastPayoutX, u.y - u.lastPayoutY) < 1.0
  ) {
    return false;
  }
  u.lastPayoutX = u.x;
  u.lastPayoutY = u.y;
  return true;
}

/**
 * [feat-resource-deposits-fish-game] One frame of a player boat whose trip starts from a dock with a shoal in reach
 * (`boatOriginDock`). Every trip starts and ends at that dock's water `dock`: out to the best shoal (or, when every
 * shoal there is below the minimum catch, today's nearest random water), a short pause to fish, and back. The flat
 * trip pay is paid on the way home exactly as today, plus the catch. A boat idle away from the dock's water first
 * sails back to it; if it has no straight water line to it, this returns false and today's idle code runs for the
 * frame. Kept out of `stepServiceVehicles` so that closure stays under V8's optimizable bytecode size.
 */
function stepFishingBoat(
  ctx: WorldContext,
  u: UnitAgent,
  civ: Civilization,
  dock: { x: number; y: number },
  dt: number
): boolean {
  const wx = dock.x + 0.5;
  const wy = dock.y + 0.5;
  if (u.state === 'idle') {
    if (u.stateTimer > 0) return true;
    if (Math.hypot(u.x - wx, u.y - wy) > 0.35) {
      if (!waterLineClear(ctx.tiles, Math.floor(u.x), Math.floor(u.y), dock.x, dock.y)) return false;
      u.tx = wx;
      u.ty = wy;
      u.state = 'move';
      return true;
    }
    const shoal = findShoalFor(ctx, dock.x, dock.y);
    const spot =
      shoal ??
      findNearestTile(
        ctx.tiles,
        u.x,
        u.y,
        18,
        (t) =>
          isPassableWater(t) &&
          Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) >= 3.2 &&
          Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) < 14 &&
          waterLineClear(ctx.tiles, dock.x, dock.y, t.x, t.y)
      );
    if (spot) {
      u.tx = spot.x + 0.5;
      u.ty = spot.y + 0.5;
      u.state = 'move';
    } else {
      u.stateTimer = 1.8;
    }
    return true;
  }
  if (u.state === 'work') {
    // Fishing: bob in place for the pause, then take the catch and head home to the dock's water.
    u.animPhase += dt * 2.5;
    if (u.stateTimer > 0) return true;
    const here = tileAt(ctx.tiles, u.x, u.y);
    const caught = here && isFishShoal(here) && here.structure === 'none' ? takeCatch(here, civ.era) : 0;
    if (caught > 0) {
      u.carryType = 'food';
      u.carryAmount = caught;
    }
    u.lastPayoutX = u.x;
    u.lastPayoutY = u.y;
    u.tx = wx;
    u.ty = wy;
    u.state = 'return';
    return true;
  }
  if (!moveUnit(ctx, u, dt, 2.2 + eraWeight(civ.era) * 0.45, 'water')) return true;
  if (u.state === 'move') {
    if (Math.hypot(u.tx - u.x, u.ty - u.y) <= 0.35) {
      if (Math.hypot(u.x - wx, u.y - wy) <= 0.35) {
        // Back at the dock's water without a trip (an old boat moving to its dock): no pay.
        u.lastPayoutX = u.x;
        u.lastPayoutY = u.y;
        u.state = 'idle';
        u.stateTimer = 1.0;
        return true;
      }
      const here = tileAt(ctx.tiles, u.x, u.y);
      if (here && isFishShoal(here) && here.structure === 'none' && fishStock(here) >= FISH_MIN_CATCH) {
        u.state = 'work';
        u.stateTimer = 1.5;
        return true;
      }
      u.lastPayoutX = u.x;
      u.lastPayoutY = u.y;
      if (waterLineClear(ctx.tiles, Math.floor(u.x), Math.floor(u.y), dock.x, dock.y)) {
        u.tx = wx;
        u.ty = wy;
        u.state = 'return';
        return true;
      }
      // No straight water home to the dock (a trip today's code started): today's way home.
      const homeWater = findNearestTile(ctx.tiles, u.homeX, u.homeY, 3, (t) => isPassableWater(t));
      if (homeWater && Math.hypot(homeWater.x + 0.5 - u.x, homeWater.y + 0.5 - u.y) >= 3.0) {
        u.tx = homeWater.x + 0.5;
        u.ty = homeWater.y + 0.5;
        u.state = 'return';
        return true;
      }
    }
    u.state = 'idle';
    u.stateTimer = 1.0;
    return true;
  }
  if (u.state === 'return' && canAwardTripPayout(u)) {
    civ.food += 6 + eraWeight(civ.era) * 2;
    civ.gold += 7 + eraWeight(civ.era) * 3;
    civ.knowledge += 1.5;
    if (u.carryType === 'food' && u.carryAmount > 0) {
      // The catch, on top of the flat pay.
      civ.food += u.carryAmount;
      noteFoodLanded(civ, 'fish', u.carryAmount);
      u.carryType = 'none';
      u.carryAmount = 0;
    }
  }
  u.state = 'idle';
  u.stateTimer = 1.0;
  return true;
}

/**
 * [feat-resource-deposits-fish-game] True when a straight walk from (ax, ay) to (bx, by) stays on passable land all the
 * way. Hunters do not path-find: `moveUnit` steps them straight at their deer and stops them at the first tile it cannot
 * enter (a river, a lake, a canal), so a deer on the far side of water is not a deer they can walk to.
 */
function landLineClear(ctx: WorldContext, ax: number, ay: number, bx: number, by: number): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.5));
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    if (!isPassableLand(tileAt(ctx.tiles, ax + (bx - ax) * f, ay + (by - ay) * f))) return false;
  }
  return true;
}

/** The live `wildlife` unit with this id, or null (gone, killed, or never a deer). */
function liveDeerById(ctx: WorldContext, id: number | undefined): UnitAgent | null {
  if (id === undefined) return null;
  const units = ctx.units;
  for (let i = 0; i < units.length; i++) {
    const d = units[i];
    if (d.id === id) return d.role === 'wildlife' && d.hp > 0 ? d : null;
  }
  return null;
}

/** The hunter is at its lodge with nothing to do: it rests `restS` seconds, then looks for a deer again. */
function hunterRests(u: UnitAgent, hx: number, hy: number, restS: number): void {
  u.carryType = 'none';
  u.carryAmount = 0;
  u.huntTargetId = undefined;
  u.huntClock = undefined;
  u.tx = hx;
  u.ty = hy;
  u.state = 'idle';
  u.stateTimer = restS;
}

/** The trip is dropped, with nothing paid: whatever it carried is left behind and it walks home on a fresh clock. */
function hunterDropsTrip(u: UnitAgent, hx: number, hy: number): void {
  u.carryType = 'none';
  u.carryAmount = 0;
  u.huntTargetId = undefined;
  u.huntClock = 0;
  u.tx = hx;
  u.ty = hy;
  u.state = 'return';
}

/** A hunter with no lodge to work from (pulled down, captured, or not the player's): it is one of the civ's villagers now. */
function hunterRetires(u: UnitAgent, civ: Civilization): void {
  u.role = 'villager';
  u.carryType = 'none';
  u.carryAmount = 0;
  u.huntTargetId = undefined;
  u.huntClock = undefined;
  u.state = 'idle';
  u.stateTimer = 0.5;
  if (civ.capital) {
    u.homeX = civ.capital.x;
    u.homeY = civ.capital.y;
  }
}

/**
 * [feat-resource-deposits-fish-game] One frame of a Hunting Lodge's hunter (the player's only; true = handled). The trip:
 * idle at the lodge and look for the nearest deer it can walk to within HUNT_RANGE every HUNT_LOOK_EVERY_S, walk to it
 * (`move`), work over it HUNT_WORK_S (`work`), take it (its hit points go to 0 and the end-of-frame sweep removes it, as
 * for any death) and carry `huntFoodFor` food home (`return`). The meat is paid ONCE, on arrival, and the carry is zeroed
 * as it is paid (so it cannot be paid twice); the pay is food only. A deer that has gone, one that cannot be reached, a
 * trip of HUNT_TRIP_LIMIT_S or a lodge that is gone end the trip with no payout. Kept out of `stepServiceVehicles` so
 * that closure stays under V8's optimizable bytecode size; the numbers and the pure choices are in hunting.ts.
 */
export function stepHunter(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): boolean {
  const lodge = tileAt(ctx.tiles, u.homeX + 0.5, u.homeY + 0.5);
  if (
    !civ.isAlive ||
    !lodge ||
    lodge.structure !== 'hunting_lodge' ||
    lodge.buildProgress < 100 ||
    lodge.ownerCivId !== civ.id
  ) {
    hunterRetires(u, civ);
    return true;
  }
  const hx = u.homeX + 0.5;
  const hy = u.homeY + 0.5;

  if (u.state === 'idle') {
    if (u.stateTimer > 0) return true;
    if (Math.hypot(hx - u.x, hy - u.y) > 2 * HUNT_HOME_RANGE) {
      // Not at its lodge (a trip it did not finish): walk home first.
      u.huntClock = 0;
      u.tx = hx;
      u.ty = hy;
      u.state = 'return';
      return true;
    }
    const deer = nearestDeer(ctx, u.homeX, u.homeY, u.x, u.y, (d) => landLineClear(ctx, u.x, u.y, d.x, d.y));
    if (!deer) {
      u.stateTimer = HUNT_LOOK_EVERY_S;
      return true;
    }
    u.huntTargetId = deer.id;
    u.huntClock = 0;
    u.tx = deer.x;
    u.ty = deer.y;
    u.state = 'move';
    return true;
  }

  // Out on a trip: the clock runs. At the limit the trip is dropped (a hunter already walking home empty-handed is put
  // at its door, so nothing can leave it stranded).
  const clock = (Number.isFinite(u.huntClock) ? (u.huntClock as number) : 0) + dt;
  u.huntClock = clock;
  if (clock >= HUNT_TRIP_LIMIT_S) {
    if (u.state === 'return' && !(u.carryAmount > 0)) {
      u.x = hx;
      u.y = hy;
      hunterRests(u, hx, hy, HUNT_LOOK_EVERY_S);
    } else {
      hunterDropsTrip(u, hx, hy);
    }
    return true;
  }

  if (u.state === 'move' || u.state === 'work') {
    const deer = liveDeerById(ctx, u.huntTargetId);
    const reach = u.state === 'work' ? HUNT_GET_AWAY_RANGE : Infinity;
    if (!deer || Math.hypot(deer.x - u.x, deer.y - u.y) > reach) {
      // The deer is gone (killed, removed) or has got away: another deer in range, or home empty-handed.
      const next = nearestDeer(ctx, u.homeX, u.homeY, u.x, u.y, (d) => landLineClear(ctx, u.x, u.y, d.x, d.y));
      if (next) {
        u.huntTargetId = next.id;
        u.tx = next.x;
        u.ty = next.y;
        u.state = 'move';
      } else {
        hunterDropsTrip(u, hx, hy);
      }
      return true;
    }
    if (u.state === 'work') {
      u.animPhase += dt * 6;
      deer.state = 'idle'; // the deer stands still while it is being worked over
      deer.stateTimer = Math.max(deer.stateTimer, 0.5);
      if (u.stateTimer > 0) return true;
      deer.hp = 0; // dead: the sweep at the end of the frame takes it off the list like any other death
      u.carryType = 'food';
      u.carryAmount = huntFoodFor(civ.era);
      u.huntTargetId = undefined;
      u.tx = hx;
      u.ty = hy;
      u.state = 'return';
      return true;
    }
    u.tx = deer.x;
    u.ty = deer.y;
    if (Math.hypot(deer.x - u.x, deer.y - u.y) <= HUNT_STRIKE_RANGE) {
      u.state = 'work';
      u.stateTimer = HUNT_WORK_S;
      return true;
    }
    // `moveUnit` also answers true when it cannot go on (water, lava, a wall): the deer is out of reach.
    if (moveUnit(ctx, u, dt, HUNTER_SPEED, 'land') && Math.hypot(deer.x - u.x, deer.y - u.y) > HUNT_STRIKE_RANGE) {
      hunterDropsTrip(u, hx, hy);
    }
    return true;
  }

  // 'return': home, with the meat or without.
  u.tx = hx;
  u.ty = hy;
  const blocked = Math.hypot(hx - u.x, hy - u.y) > HUNT_HOME_RANGE && moveUnit(ctx, u, dt, HUNTER_SPEED, 'land');
  if (Math.hypot(hx - u.x, hy - u.y) <= HUNT_HOME_RANGE) {
    const food = u.carryType === 'food' && Number.isFinite(u.carryAmount) ? u.carryAmount : 0;
    if (food > 0) {
      civ.food += food;
      noteFoodLanded(civ, 'game', food);
      hunterRests(u, hx, hy, HUNT_REST_S); // zeroes the carry: it cannot be paid twice
    } else {
      hunterRests(u, hx, hy, 0.5);
    }
  } else if (blocked && u.carryAmount > 0) {
    hunterDropsTrip(u, hx, hy); // no way home with the meat: it is left where it lies
  }
  return true;
}

function completeBlueprintTile(ctx: WorldContext, bp: Tile): void {
  if (isMultiTile(bp) && bp.multiTileOrigin) {
    const { w: mw, h: mh } = getMultiTileSize(bp);
    for (let sy = 0; sy < mh; sy++) {
      for (let sx = 0; sx < mw; sx++) {
        const sib = ctx.tiles[bp.multiTileOrigin.y + sy]?.[bp.multiTileOrigin.x + sx];
        if (sib && sib.structure === bp.structure) {
          sib.buildProgress = 100;
          ctx.markTileDirty?.(sib.x, sib.y, false, 'progress');
        }
      }
    }
  } else {
    ctx.markTileDirty?.(bp.x, bp.y, false, 'progress');
  }
  ctx.recalculatePopAndCap();
}

/**
 * Advances a realtime construction site by `delta`, keeping multi-tile siblings synced and marking tiles dirty
 * whenever progress crosses a 10% visual stage bucket or finishes at 100%.
 */
function advanceBlueprintTile(ctx: WorldContext, bp: Tile, delta: number): boolean {
  const orig =
    isMultiTile(bp) && bp.multiTileOrigin
      ? ctx.tiles[bp.multiTileOrigin.y]?.[bp.multiTileOrigin.x]
      : undefined;
  const target = orig && orig.structure === bp.structure ? orig : bp;
  const prev = Math.max(target.buildProgress, bp.buildProgress);
  const next = Math.min(100, prev + delta);
  target.buildProgress = next;
  bp.buildProgress = next;
  if (next >= 100) {
    completeBlueprintTile(ctx, target);
    return true;
  }
  if (((prev / 10) | 0) !== ((next / 10) | 0)) {
    if (isMultiTile(target) && target.multiTileOrigin) {
      const { w: mw, h: mh } = getMultiTileSize(target);
      for (let sy = 0; sy < mh; sy++) {
        for (let sx = 0; sx < mw; sx++) {
          const sib = ctx.tiles[target.multiTileOrigin.y + sy]?.[target.multiTileOrigin.x + sx];
          if (sib && sib.structure === target.structure) {
            sib.buildProgress = next;
            ctx.markTileDirty?.(sib.x, sib.y, false, 'progress');
          }
        }
      }
    } else {
      ctx.markTileDirty?.(target.x, target.y, false, 'progress');
    }
  }
  return false;
}

function tryVillagerFerryCrossing(ctx: WorldContext, civ: Civilization, u: UnitAgent): boolean {
  const curDist = Math.hypot(u.tx - u.x, u.ty - u.y);
  const nearFerry = ctx.transitLines.find((l) => {
    if (l.mode !== 'ferry' || !l.path || l.path.length < 2) return false;
    if (
      !areCivsNonHostile(ctx, civ.id, ctx.tiles[l.from.y]?.[l.from.x]?.ownerCivId ?? l.civId) ||
      !areCivsNonHostile(ctx, civ.id, ctx.tiles[l.to.y]?.[l.to.x]?.ownerCivId ?? l.civId)
    ) {
      return false;
    }
    const nearFrom = Math.hypot(l.from.x + 0.5 - u.x, l.from.y + 0.5 - u.y) <= 6;
    const toDist = Math.hypot(l.to.x + 0.5 - u.tx, l.to.y + 0.5 - u.ty);
    if (nearFrom && toDist <= 14 && toDist + 1.0 < curDist) return true;
    const nearTo = Math.hypot(l.to.x + 0.5 - u.x, l.to.y + 0.5 - u.y) <= 6;
    const fromDist = Math.hypot(l.from.x + 0.5 - u.tx, l.from.y + 0.5 - u.ty);
    return nearTo && fromDist <= 14 && fromDist + 1.0 < curDist;
  });
  if (!nearFerry) return false;
  const destEnd =
    Math.hypot(nearFerry.from.x + 0.5 - u.x, nearFerry.from.y + 0.5 - u.y) <= 6
      ? nearFerry.to
      : nearFerry.from;
  u.x = destEnd.x + 0.5;
  u.y = destEnd.y + 0.5;
  return true;
}

function measureWaterReach(ctx: WorldContext, start: Tile, limit = 24): number {
  const seen = new Set<number>([start.y * MAP_SIZE + start.x]);
  const q: Tile[] = [start];
  let head = 0;
  while (head < q.length && seen.size < limit) {
    const cur = q[head++];
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!inBounds(nx, ny)) continue;
      const key = ny * MAP_SIZE + nx;
      if (seen.has(key)) continue;
      const nt = ctx.tiles[ny][nx];
      if (isPassableWater(nt)) {
        seen.add(key);
        q.push(nt);
      }
    }
  }
  return seen.size;
}

function findBestPortWater(
  ctx: WorldContext,
  homePort: Tile,
  pw: number,
  ph: number,
  goalX?: number,
  goalY?: number
): Tile | null {
  const candidates: Tile[] = [];
  for (let dy = -1; dy <= ph; dy++) {
    for (let dx = -1; dx <= pw; dx++) {
      if (dx >= 0 && dx < pw && dy >= 0 && dy < ph) continue;
      const nx = homePort.x + dx;
      const ny = homePort.y + dy;
      if (inBounds(nx, ny) && isPassableWater(ctx.tiles[ny][nx])) {
        candidates.push(ctx.tiles[ny][nx]);
      }
    }
  }
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  if (goalX !== undefined && goalY !== undefined) {
    for (const cand of candidates) {
      if (cand.x === goalX && cand.y === goalY) return cand;
      const p = findShortestGridPath(
        { x: cand.x, y: cand.y },
        { x: goalX, y: goalY },
        (px, py) => isPassableWater(ctx.tiles[py]?.[px] ?? null),
        160
      );
      if (p && p.length >= 2) return cand;
    }
  }
  let best = candidates[0];
  let bestScore = -1;
  for (const cand of candidates) {
    const reach = measureWaterReach(ctx, cand, 24);
    if (reach > bestScore) {
      bestScore = reach;
      best = cand;
      if (reach >= 24) break;
    }
  }
  return best;
}

function clearCargoShipCache(u: UnitAgent): void {
  u.cachedPath = undefined;
  u.cachedPathIdx = undefined;
  u.cachedGoalKey = undefined;
}

function stepCargoShipUnit(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
  const homePort = ctx.tiles[u.homeY]?.[u.homeX];
  if (!homePort || (homePort.structure !== 'cargo_seaport' && homePort.structure !== 'cargo_quay')) {
    u.hp = 0;
    return;
  }
  if (homePort.blockaded) {
    u.stateTimer = 1.0;
    return;
  }
  if ((u.berthTimer ?? 0) > 0) {
    u.berthTimer = Math.max(0, (u.berthTimer ?? 0) - dt);
    u.animPhase += dt * 2;
    return;
  }
  const fuelMult = hasRefinedFuelSupply(civ) ? 1.1 : 1.0;
  const speed =
    (2.5 + eraWeight(civ.era) * 0.35) *
    (civ.deityAspect === 'ocean_sovereign' ? 1.15 : 1.0) *
    fuelMult *
    CALM_SIM_PACE;
  const { w: pw, h: ph } = getMultiTileSize(homePort);

  const curX = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.x)));
  const curY = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.y)));
  if (!isPassableWater(ctx.tiles[curY]?.[curX])) {
    const pwTile = findBestPortWater(ctx, homePort, pw, ph, u.railDestX, u.railDestY);
    if (pwTile) {
      u.x = pwTile.x + 0.5;
      u.y = pwTile.y + 0.5;
      clearCargoShipCache(u);
    }
  }

  if (u.state === 'idle' || u.railDestX === undefined || u.railDestY === undefined) {
    if (u.state === 'idle' && u.stateTimer > 0) return;
    clearCargoShipCache(u);
    const targets = findCargoShipTargets(ctx, civ.id, { x: homePort.x, y: homePort.y });
    if (targets.length > 0) {
      const picked = targets[u.id % targets.length];
      u.railDestX = picked.x;
      u.railDestY = picked.y;
      u.state = 'move';
    } else {
      u.railDestX = undefined;
      u.railDestY = undefined;
      u.state = 'idle';
      u.stateTimer = CARGO_SHIP_RETRY_S;
    }
    return;
  }

  const destX = u.railDestX;
  const destY = u.railDestY;
  let curTileX = Math.floor(u.x);
  let curTileY = Math.floor(u.y);
  if (u.state === 'move') {
    let touchesHostilePort = false;
    let partnerCivId = 0;
    for (const [adx, ady] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const pt = ctx.tiles[destY + ady]?.[destX + adx];
      if (
        pt &&
        pt.ownerCivId !== null &&
        pt.ownerCivId !== civ.id &&
        (pt.structure === 'dock' ||
          pt.structure === 'cargo_seaport' ||
          pt.structure === 'ferry_terminal')
      ) {
        if (areCivsNonHostile(ctx, civ.id, pt.ownerCivId)) {
          partnerCivId = pt.ownerCivId;
        } else {
          touchesHostilePort = true;
        }
      }
    }
    if (touchesHostilePort && partnerCivId === 0) {
      u.carryAmount = 0;
      u.railDestX = undefined;
      u.railDestY = undefined;
      clearCargoShipCache(u);
      u.state = 'idle';
      u.stateTimer = CARGO_SHIP_RETRY_S;
      return;
    }
    if (curTileX === destX && curTileY === destY) {
      const homeWater = findBestCruiseBerthWater(ctx, homePort, pw, ph, curTileX, curTileY);
      clearCargoShipCache(u);
      if (homeWater) {
        u.carryAmount = partnerCivId;
        u.railDestX = homeWater.x;
        u.railDestY = homeWater.y;
        u.state = 'return';
      } else {
        u.carryAmount = 0;
        u.railDestX = undefined;
        u.railDestY = undefined;
        u.state = 'idle';
        u.stateTimer = CARGO_SHIP_RETRY_S;
      }
      return;
    }
  } else if (curTileX === destX && curTileY === destY) {
    const partnerOk =
      u.carryAmount <= 0 || areCivsNonHostile(ctx, civ.id, Math.round(u.carryAmount));
    if (partnerOk) {
      const cargoBonus = hasRefinedFuelSupply(civ) ? 1.15 : 1.0;
      civ.gold += (3 + eraWeight(civ.era)) * cargoBonus;
      civ.knowledge += 0.8;
      ctx.spawnEffect({
        type: 'spark',
        x: u.x,
        y: u.y,
        timer: 0.45,
        maxTimer: 0.45,
        color: '#fbbf24',
      });
    }
    u.carryAmount = 0;
    u.railDestX = undefined;
    u.railDestY = undefined;
    clearCargoShipCache(u);
    u.berthTimer = 7.5;
    u.state = 'idle';
    u.stateTimer = 0.6;
    return;
  }

  const goalKey = `${destX},${destY}`;
  let nextHop: { x: number; y: number } | null = null;
  if (u.cachedGoalKey === goalKey && u.cachedPath && u.cachedPath.length >= 2) {
    let idx = Math.max(1, Math.min(u.cachedPath.length - 1, u.cachedPathIdx ?? 1));
    if (curTileX === u.cachedPath[idx].x && curTileY === u.cachedPath[idx].y && idx + 1 < u.cachedPath.length) {
      idx++;
      u.cachedPathIdx = idx;
    }
    const prev = u.cachedPath[idx - 1];
    const step = u.cachedPath[idx];
    const onCachedSeg =
      (curTileX === prev.x && curTileY === prev.y) || (curTileX === step.x && curTileY === step.y);
    if (onCachedSeg && isPassableWater(ctx.tiles[step.y]?.[step.x] ?? null)) {
      nextHop = step;
    }
  }

  if (!nextHop) {
    let path = findShortestGridPath(
      { x: curTileX, y: curTileY },
      { x: destX, y: destY },
      (px, py) => isPassableWater(ctx.tiles[py]?.[px] ?? null),
      160
    );
    if (
      (!path || path.length < 2) &&
      curTileX >= homePort.x - 2 &&
      curTileX <= homePort.x + pw + 1 &&
      curTileY >= homePort.y - 2 &&
      curTileY <= homePort.y + ph + 1
    ) {
      const altWater = findBestCruiseBerthWater(ctx, homePort, pw, ph, destX, destY);
      if (altWater && (altWater.x !== curTileX || altWater.y !== curTileY)) {
        u.x = altWater.x + 0.5;
        u.y = altWater.y + 0.5;
        curTileX = altWater.x;
        curTileY = altWater.y;
        path = findShortestGridPath(
          { x: curTileX, y: curTileY },
          { x: destX, y: destY },
          (px, py) => isPassableWater(ctx.tiles[py]?.[px] ?? null),
          160
        );
      }
    }
    if (path && path.length >= 2) {
      u.cachedPath = path;
      u.cachedPathIdx = 1;
      u.cachedGoalKey = goalKey;
      nextHop = path[1];
    }
  }

  if (nextHop) {
    u.tx = nextHop.x + 0.5;
    u.ty = nextHop.y + 0.5;
    const dx = u.tx - u.x;
    const dy = u.ty - u.y;
    const d = Math.hypot(dx, dy);
    const step = speed * dt;
    u.animPhase += dt * 7;
    if (d <= step + 0.05) {
      u.x = u.tx;
      u.y = u.ty;
    } else if (d > 0.001) {
      u.x += (dx / d) * step;
      u.y += (dy / d) * step;
    }
  } else {
    u.railDestX = undefined;
    u.railDestY = undefined;
    clearCargoShipCache(u);
    u.state = 'idle';
    u.stateTimer = CARGO_SHIP_RETRY_S;
  }
}

const CRUISE_BERTH_DWELL_S = 10.0;

function findBestCruiseBerthWater(
  ctx: WorldContext,
  homePort: Tile,
  pw: number,
  ph: number,
  goalX?: number,
  goalY?: number
): Tile | null {
  const { deep, shallow } = collectCruiseBerthCandidates(
    ctx.tiles,
    homePort.x,
    homePort.y,
    pw,
    ph,
    homePort.buildingRot
  );
  const pickFromPool = (pool: Tile[]): Tile | null => {
    const passable = pool.filter((c) => isPassableWater(c));
    if (passable.length === 0) return null;
    if (goalX !== undefined && goalY !== undefined) {
      for (const cand of passable) {
        if (cand.x === goalX && cand.y === goalY) return cand;
        const p = findShortestGridPath(
          { x: cand.x, y: cand.y },
          { x: goalX, y: goalY },
          (px, py) => isPassableWater(ctx.tiles[py]?.[px] ?? null),
          160
        );
        if (p && p.length >= 2) return cand;
      }
      return null;
    }
    let best = passable[0];
    let bestScore = -1;
    for (const cand of passable) {
      const reach = measureWaterReach(ctx, cand, 24);
      if (reach > bestScore) {
        bestScore = reach;
        best = cand;
        if (reach >= 24) break;
      }
    }
    return best;
  };
  return (
    pickFromPool(deep) ??
    pickFromPool(shallow) ??
    findBestPortWater(ctx, homePort, pw, ph, goalX, goalY)
  );
}

let wtPathGen = 0;
let wtPathSeen = new Uint32Array(0);
let wtPathClosed = new Uint32Array(0);
let wtPathG = new Int32Array(0);
let wtPathParent = new Int32Array(0);

function findWaterTaxiPath(
  tiles: Tile[][],
  startX: number,
  startY: number,
  goalX: number,
  goalY: number
): Coord[] | null {
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  if (h === 0 || w === 0) return null;
  const sx = Math.max(0, Math.min(w - 1, Math.floor(startX)));
  const sy = Math.max(0, Math.min(h - 1, Math.floor(startY)));
  const gx = Math.max(0, Math.min(w - 1, Math.floor(goalX)));
  const gy = Math.max(0, Math.min(h - 1, Math.floor(goalY)));
  if (sx === gx && sy === gy) return [{ x: gx, y: gy }];

  const total = w * h;
  if (wtPathSeen.length < total) {
    wtPathSeen = new Uint32Array(total);
    wtPathClosed = new Uint32Array(total);
    wtPathG = new Int32Array(total);
    wtPathParent = new Int32Array(total);
  }
  wtPathGen++;
  if (wtPathGen === 0xffffffff) {
    wtPathSeen.fill(0);
    wtPathClosed.fill(0);
    wtPathGen = 1;
  }
  const gen = wtPathGen;

  const startIdx = sy * w + sx;
  const goalIdx = gy * w + gx;
  wtPathSeen[startIdx] = gen;
  wtPathG[startIdx] = 0;
  wtPathParent[startIdx] = -1;

  // Compact A* binary min-heap keyed on parallel (f, idx) arrays
  const heapF: number[] = [Math.abs(gx - sx) + Math.abs(gy - sy)];
  const heapI: number[] = [startIdx];
  const pushHeap = (f: number, idx: number): void => {
    let k = heapI.length;
    heapF.push(f);
    heapI.push(idx);
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heapF[p] <= f) break;
      heapF[k] = heapF[p];
      heapI[k] = heapI[p];
      k = p;
    }
    heapF[k] = f;
    heapI[k] = idx;
  };
  const popHeap = (): number => {
    const top = heapI[0];
    const lastF = heapF.pop()!;
    const lastI = heapI.pop()!;
    if (heapI.length > 0) {
      let k = 0;
      const len = heapI.length;
      while (true) {
        let best = k;
        const l = 2 * k + 1;
        const r = l + 1;
        if (l < len && heapF[l] < (best === k ? lastF : heapF[best])) best = l;
        if (r < len && heapF[r] < (best === k ? lastF : heapF[best])) best = r;
        if (best === k) break;
        heapF[k] = heapF[best];
        heapI[k] = heapI[best];
        k = best;
      }
      heapF[k] = lastF;
      heapI[k] = lastI;
    }
    return top;
  };

  let expanded = 0;
  let found = false;
  while (heapI.length > 0 && expanded < 2400) {
    const idx = popHeap();
    if (wtPathClosed[idx] === gen) continue;
    wtPathClosed[idx] = gen;
    if (idx === goalIdx) {
      found = true;
      break;
    }
    expanded++;
    const nextG = wtPathG[idx] + 1;
    const cx = idx % w;
    const cy = Math.floor(idx / w);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const nIdx = ny * w + nx;
      if (wtPathClosed[nIdx] === gen) continue;
      if (!isWaterTaxiNavigable(tiles[ny]?.[nx])) continue;
      if (wtPathSeen[nIdx] !== gen || nextG < wtPathG[nIdx]) {
        wtPathSeen[nIdx] = gen;
        wtPathG[nIdx] = nextG;
        wtPathParent[nIdx] = idx;
        pushHeap(nextG + Math.abs(gx - nx) + Math.abs(gy - ny), nIdx);
      }
    }
  }
  if (!found) return null;
  const out: Coord[] = [];
  let cur = goalIdx;
  while (cur !== -1) {
    out.push({ x: cur % w, y: Math.floor(cur / w) });
    cur = wtPathParent[cur];
  }
  out.reverse();
  return out;
}

function stepWaterTaxiUnit(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
  const homeTile = ctx.tiles[u.homeY]?.[u.homeX];
  if (!homeTile || homeTile.ownerCivId !== civ.id || (homeTile.structure !== 'water_taxi_stop' && homeTile.structure !== 'ferry_terminal' && homeTile.structure !== 'quay')) {
    u.hp = 0;
    return;
  }

  if ((u.berthTimer ?? 0) > 0) {
    u.berthTimer = Math.max(0, (u.berthTimer ?? 0) - dt);
    u.animPhase += dt * 2.5;
    return;
  }

  const speed =
    (2.15 + eraWeight(civ.era) * 0.28) *
    getDeityModifiers(civ.deityAspect, civ.deityPerkTier ?? 1, (civ.festivalTimer ?? 0) > 0).ferrySpeedMult *
    CALM_SIM_PACE;
  u.animPhase += dt * 3.5;

  if (!u.cachedPath || u.cachedPath.length < 2) {
    const net = findWaterTaxiNetwork(ctx.tiles, civ.id);
    const cluster = net.clusters.find((c) => c.some((s) => s.x === u.homeX && s.y === u.homeY));
    if (!cluster || cluster.length < 2) {
      u.hp = 0;
      return;
    }
    const targetStop =
      cluster.find((s) => s.x === u.railDestX && s.y === u.railDestY) ??
      cluster.find((s) => s.x !== u.homeX || s.y !== u.homeY) ??
      cluster[0];
    const startWater = cluster.find((s) => s.x === u.homeX && s.y === u.homeY)?.waterCoord ?? {
      x: Math.floor(u.x),
      y: Math.floor(u.y),
    };
    const path = findWaterTaxiPath(ctx.tiles, startWater.x, startWater.y, targetStop.waterCoord.x, targetStop.waterCoord.y);
    if (!path || path.length < 2) {
      u.stateTimer = 2.0;
      return;
    }
    u.cachedPath = path;
    u.cachedPathIdx = path.length >= 2 && path[0].x === Math.floor(u.x) && path[0].y === Math.floor(u.y) ? 1 : 0;
    u.railDestX = targetStop.x;
    u.railDestY = targetStop.y;
  }

  const path = u.cachedPath;
  let idx = Math.max(0, Math.min(path.length - 1, u.cachedPathIdx ?? 0));
  const target = path[idx];
  u.tx = target.x + 0.5;
  u.ty = target.y + 0.5;
  const dx = u.tx - u.x;
  const dy = u.ty - u.y;
  const d = Math.hypot(dx, dy);
  const step = speed * dt;
  if (d <= step + 0.05) {
    u.x = u.tx;
    u.y = u.ty;
    const dir = u.routeDir ?? 1;
    idx += dir;
    if (idx >= path.length || idx < 0) {
      u.routeDir = dir === 1 ? -1 : 1;
      u.cachedPathIdx = dir === 1 ? path.length - 1 : 0;
      u.berthTimer = 1.6;
      civ.gold += 0.45;
    } else {
      u.cachedPathIdx = idx;
    }
  } else if (d > 0.001) {
    u.x += (dx / d) * step;
    u.y += (dy / d) * step;
  }
}

function stepFreightTruckUnit(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
  const homeRoad = ctx.tiles[u.homeY]?.[u.homeX];
  const destX = u.railDestX;
  const destY = u.railDestY;
  const destRoad = destX !== undefined && destY !== undefined ? ctx.tiles[destY]?.[destX] : undefined;
  if (!homeRoad || !isRoadPassable(homeRoad) || !destRoad || !isRoadPassable(destRoad)) {
    u.hp = 0;
    return;
  }

  if ((u.berthTimer ?? 0) > 0) {
    u.berthTimer = Math.max(0, (u.berthTimer ?? 0) - dt);
    return;
  }

  const fuelSupply = hasRefinedFuelSupply(civ);
  const speed = (2.6 + eraWeight(civ.era) * 0.25) * (fuelSupply ? 1.1 : 1.0) * CALM_SIM_PACE;
  u.animPhase += dt * 2.5;

  if (!u.cachedPath || u.cachedPath.length < 1) {
    const path = findShortestGridPath(
      { x: Math.floor(u.x), y: Math.floor(u.y) },
      { x: destX!, y: destY! },
      (px, py) => isRoadPassable(ctx.tiles[py]?.[px]),
      140
    );
    if (!path || path.length < 1) {
      u.stateTimer = 2.0;
      return;
    }
    u.cachedPath = path;
    u.cachedPathIdx = path.length >= 2 && path[0].x === Math.floor(u.x) && path[0].y === Math.floor(u.y) ? 1 : 0;
  }

  const path = u.cachedPath;
  let idx = Math.max(0, Math.min(path.length - 1, u.cachedPathIdx ?? 0));
  const target = path[idx];
  u.tx = target.x + 0.5;
  u.ty = target.y + 0.5;
  const dx = u.tx - u.x;
  const dy = u.ty - u.y;
  const d = Math.hypot(dx, dy);
  const step = speed * dt;
  if (d <= step + 0.05) {
    u.x = u.tx;
    u.y = u.ty;
    idx++;
    if (idx >= path.length) {
      const chain = u.cargoChain ?? 'food';
      const val = (u.cargoValue ?? 2.0) * (fuelSupply ? 1.15 : 1.0);
      if (u.state !== 'return') {
        // Only a truck whose delivery was to a port counts toward an export order; a shop near a quay is still a shop
        recordFreightDeliveryProfit(civ, chain, val, 1, { export: isPortDelivery(ctx.tiles, civ.id, destX!, destY!) });
        ctx.spawnEffect({
          type: 'spark',
          x: u.x,
          y: u.y,
          timer: 0.4,
          maxTimer: 0.4,
          color: '#f59e0b',
        });
      }
      const prevHomeX = u.homeX;
      const prevHomeY = u.homeY;
      u.homeX = destX!;
      u.homeY = destY!;
      u.railDestX = prevHomeX;
      u.railDestY = prevHomeY;
      u.state = u.state === 'return' ? 'move' : 'return';
      u.cachedPath = undefined;
      u.cachedPathIdx = undefined;
      u.berthTimer = 1.4;
    } else {
      u.cachedPathIdx = idx;
    }
  } else if (d > 0.001) {
    u.x += (dx / d) * step;
    u.y += (dy / d) * step;
  }
}

function stepCruiseShipUnit(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
  const homePort = ctx.tiles[u.homeY]?.[u.homeX];
  if (!homePort || (homePort.structure !== 'cruise_terminal' && homePort.structure !== 'cruise_pier')) {
    u.hp = 0;
    return;
  }
  if (homePort.blockaded) {
    u.stateTimer = 1.0;
    return;
  }
  const speed =
    (2.2 + eraWeight(civ.era) * 0.3) * (civ.deityAspect === 'ocean_sovereign' ? 1.15 : 1.0) * CALM_SIM_PACE;
  const { w: pw, h: ph } = getMultiTileSize(homePort);

  const curX = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.x)));
  const curY = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.y)));
  if (!isPassableWater(ctx.tiles[curY]?.[curX])) {
    const pwTile = findBestCruiseBerthWater(ctx, homePort, pw, ph, u.railDestX, u.railDestY);
    if (pwTile) {
      u.x = pwTile.x + 0.5;
      u.y = pwTile.y + 0.5;
      clearCargoShipCache(u);
    }
  }

  if (u.state === 'idle' || u.railDestX === undefined || u.railDestY === undefined) {
    // Dwell at berth while stateTimer > 0 so the 3D ocean liner visibly docks & disembarks tourists
    if (u.state === 'idle' && u.stateTimer > 0) {
      u.animPhase += dt * 3;
      return;
    }
    clearCargoShipCache(u);
    const targets = findCruiseShipTargets(ctx.tiles, homePort.x, homePort.y, civ.id, ctx.civs);
    if (targets.length > 0) {
      const picked = targets[u.id % targets.length];
      u.railDestX = picked.x;
      u.railDestY = picked.y;
      u.state = 'move';
    } else {
      u.railDestX = undefined;
      u.railDestY = undefined;
      u.state = 'idle';
      u.stateTimer = CARGO_SHIP_RETRY_S;
    }
    return;
  }

  const destX = u.railDestX;
  const destY = u.railDestY;
  let curTileX = Math.floor(u.x);
  let curTileY = Math.floor(u.y);
  if (u.state === 'move') {
    let touchesHostilePort = false;
    let partnerCivId = 0;
    for (const [adx, ady] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const pt = ctx.tiles[destY + ady]?.[destX + adx];
      if (
        pt &&
        pt.ownerCivId !== null &&
        pt.ownerCivId !== civ.id &&
        (pt.structure === 'cruise_terminal' ||
          pt.structure === 'ferry_terminal' ||
          pt.structure === 'dock' ||
          pt.structure === 'cargo_seaport')
      ) {
        if (areCivsNonHostile(ctx, civ.id, pt.ownerCivId)) {
          partnerCivId = pt.ownerCivId;
        } else {
          touchesHostilePort = true;
        }
      }
    }
    if (touchesHostilePort && partnerCivId === 0) {
      u.carryAmount = 0;
      u.railDestX = undefined;
      u.railDestY = undefined;
      clearCargoShipCache(u);
      u.state = 'idle';
      u.stateTimer = CARGO_SHIP_RETRY_S;
      return;
    }
    if (curTileX === destX && curTileY === destY) {
      const homeWater = findBestCruiseBerthWater(ctx, homePort, pw, ph, curTileX, curTileY);
      clearCargoShipCache(u);
      if (homeWater) {
        u.carryAmount = partnerCivId;
        u.railDestX = homeWater.x;
        u.railDestY = homeWater.y;
        u.state = 'return';
      } else {
        u.carryAmount = 0;
        u.railDestX = undefined;
        u.railDestY = undefined;
        u.state = 'idle';
        u.stateTimer = CARGO_SHIP_RETRY_S;
      }
      return;
    }
  } else if (curTileX === destX && curTileY === destY) {
    const partnerOk =
      u.carryAmount <= 0 || areCivsNonHostile(ctx, civ.id, Math.round(u.carryAmount));
    if (partnerOk) {
      civ.gold += 6 + eraWeight(civ.era) * 2;
      ctx.spawnEffect({
        type: 'spark',
        x: u.x,
        y: u.y,
        timer: 0.6,
        maxTimer: 0.6,
        color: '#38bdf8',
      });
    }
    u.carryAmount = 0;
    u.railDestX = undefined;
    u.railDestY = undefined;
    clearCargoShipCache(u);
    u.state = 'idle';
    u.stateTimer = CRUISE_BERTH_DWELL_S;
    return;
  }

  const goalKey = `${destX},${destY}`;
  let nextHop: { x: number; y: number } | null = null;
  if (u.cachedGoalKey === goalKey && u.cachedPath && u.cachedPath.length >= 2) {
    let idx = Math.max(1, Math.min(u.cachedPath.length - 1, u.cachedPathIdx ?? 1));
    if (curTileX === u.cachedPath[idx].x && curTileY === u.cachedPath[idx].y && idx + 1 < u.cachedPath.length) {
      idx++;
      u.cachedPathIdx = idx;
    }
    const prev = u.cachedPath[idx - 1];
    const step = u.cachedPath[idx];
    const onCachedSeg =
      (curTileX === prev.x && curTileY === prev.y) || (curTileX === step.x && curTileY === step.y);
    if (onCachedSeg && isPassableWater(ctx.tiles[step.y]?.[step.x] ?? null)) {
      nextHop = step;
    }
  }

  if (!nextHop) {
    let path = findShortestGridPath(
      { x: curTileX, y: curTileY },
      { x: destX, y: destY },
      (px, py) => isPassableWater(ctx.tiles[py]?.[px] ?? null),
      160
    );
    if (
      (!path || path.length < 2) &&
      curTileX >= homePort.x - 2 &&
      curTileX <= homePort.x + pw + 1 &&
      curTileY >= homePort.y - 2 &&
      curTileY <= homePort.y + ph + 1
    ) {
      const altWater = findBestCruiseBerthWater(ctx, homePort, pw, ph, destX, destY);
      if (altWater && (altWater.x !== curTileX || altWater.y !== curTileY)) {
        u.x = altWater.x + 0.5;
        u.y = altWater.y + 0.5;
        curTileX = altWater.x;
        curTileY = altWater.y;
        path = findShortestGridPath(
          { x: curTileX, y: curTileY },
          { x: destX, y: destY },
          (px, py) => isPassableWater(ctx.tiles[py]?.[px] ?? null),
          160
        );
      }
    }
    if (path && path.length >= 2) {
      u.cachedPath = path;
      u.cachedPathIdx = 1;
      u.cachedGoalKey = goalKey;
      nextHop = path[1];
    }
  }

  if (nextHop) {
    u.tx = nextHop.x + 0.5;
    u.ty = nextHop.y + 0.5;
    const dx = u.tx - u.x;
    const dy = u.ty - u.y;
    const d = Math.hypot(dx, dy);
    const step = speed * dt;
    u.animPhase += dt * 6;
    if (d <= step + 0.05) {
      u.x = u.tx;
      u.y = u.ty;
    } else if (d > 0.001) {
      u.x += (dx / d) * step;
      u.y += (dy / d) * step;
    }
  } else {
    u.railDestX = undefined;
    u.railDestY = undefined;
    clearCargoShipCache(u);
    u.state = 'idle';
    u.stateTimer = CARGO_SHIP_RETRY_S;
  }
}

// ---- Idle-poll throttle ---------------------------------------------------------------------------------------------
// Soldiers and medic carts look for something to act on (a foe, a hostile building, plague) on
// every frame, and almost always find nothing. A miss costs a scan of every unit or of a few thousand tiles
// (profile: ~55% of stepRealtime), so after an empty scan a unit does not repeat the same-or-smaller scan for
// SCAN_HOLD_BASE_S..+0.09 s of sim time. That is under one 0.25 s step, so callers stepping at the engine's largest
// substep (most tests) still scan every step; at 60 fps a unit scans every ~9-14 frames. Only misses are held: a
// unit that has a target keeps picking the nearest one every frame. State lives in a WeakMap, not on the unit, so it
// is never saved, hashed or copied into a snapshot.
//
// A hold also ends the moment any unit is spawned (`noteUnitSpawned`, called by `WorldState.spawnUnit`): a miss only
// says "nothing was there", and a brand-new unit (a dragon, a raiding party, a fresh garrison) is exactly the thing
// the earlier scan could not have seen. Spawns are rare next to frames, so the throttle keeps nearly all its savings.
const SCAN_FOE = 0;
const SCAN_STRUCTURE = 1;
const SCAN_COAST = 2;
const SCAN_HAZARD = 3;
const SCAN_BLUEPRINT = 4;
const SCAN_KINDS = 5;
export const SCAN_HOLD_BASE_S = 0.15;
const SCAN_SLOTS = 3; // per kind: hold-until time, radius that came up empty, spawn epoch at the miss
const scanMissByUnit = new WeakMap<UnitAgent, Float64Array>();
/** Bumped on every unit spawn; a miss recorded before the latest spawn no longer holds. */
let scanEpoch = 0;
export function noteUnitSpawned(): void {
  scanEpoch++;
}
/** Sim seconds stepped by `stepUnitsRealtime` so far (monotonic; only differences matter). */
let scanClock = 0;

// Idle builders look for an unfinished blueprint near their capital (SCAN_BLUEPRINT). What ends that miss is not a
// spawn but a new structure, so its hold has its own epoch: bumped at the start of a step when the world's structure
// signals moved (`renderDirtyVersion` / `structureDirtyVersion` on every placement or demolition, `totalTicks` on every
// macro tick, where the AI builds) or the tiles array was replaced. Placing a blueprint therefore wakes held builders
// on the next frame; a blueprint written straight into a tile with neither signal waits out the hold (<= ~0.24 s).
let blueprintEpoch = 0;
let blueprintSignalTiles: Tile[][] | null = null;
let blueprintSignalDirty: number | undefined;
let blueprintSignalTicks = -1;
/**
 * Per-step, per-civ result of the idle-builder blueprint scan (every builder of a civ scans from the same origin with
 * the same predicate). Cleared at the start of every `stepUnitsRealtime`; a cached hit is re-checked before use.
 */
const blueprintScanByCiv = new Map<number, Tile | null>();
/** Test hook: how many times the idle-builder blueprint search actually walked the map. */
let blueprintScanCount = 0;
export function getBlueprintScanCountForTests(): number {
  return blueprintScanCount;
}

function noteBlueprintSignals(ctx: WorldContext): void {
  const dirty =
    (ctx as { structureDirtyVersion?: number; renderDirtyVersion?: number }).structureDirtyVersion ??
    (ctx as { renderDirtyVersion?: number }).renderDirtyVersion;
  if (ctx.tiles !== blueprintSignalTiles || dirty !== blueprintSignalDirty || ctx.totalTicks !== blueprintSignalTicks) {
    blueprintSignalTiles = ctx.tiles;
    blueprintSignalDirty = dirty;
    blueprintSignalTicks = ctx.totalTicks;
    blueprintEpoch++;
  }
  blueprintScanByCiv.clear();
}

function isOpenBlueprint(t: Tile, civId: number): boolean {
  return t.ownerCivId === civId && t.structure !== 'none' && t.buildProgress < 100;
}

/** Nearest unfinished tile of `civ` within 24 of its capital: one search per civ per step, misses held per builder. */
function findBuilderBlueprint(ctx: WorldContext, civ: Civilization, u: UnitAgent): Tile | null {
  return throttledScan(u, SCAN_BLUEPRINT, 24, () => {
    // Without a capital each builder searches around itself, so there is nothing to share.
    if (!civ.capital) {
      blueprintScanCount++;
      return findNearestTile(ctx.tiles, u.x, u.y, 24, (t) => isOpenBlueprint(t, civ.id));
    }
    const cached = blueprintScanByCiv.get(civ.id);
    // A cached hit can go stale within the step (another builder finished it): search again in that case.
    if (cached === null || (cached !== undefined && isOpenBlueprint(cached, civ.id))) return cached;
    blueprintScanCount++;
    const bp = findNearestTile(ctx.tiles, civ.capital.x, civ.capital.y, 24, (t) => isOpenBlueprint(t, civ.id));
    blueprintScanByCiv.set(civ.id, bp);
    return bp;
  });
}

function scanHeld(u: UnitAgent, kind: number, radius: number): boolean {
  const rec = scanMissByUnit.get(u);
  if (rec === undefined) return false;
  const i = kind * SCAN_SLOTS;
  return scanClock < rec[i] && radius <= rec[i + 1] && rec[i + 2] === scanEpochFor(kind);
}

function scanEpochFor(kind: number): number {
  return kind === SCAN_BLUEPRINT ? blueprintEpoch : scanEpoch;
}

function noteScanMiss(u: UnitAgent, kind: number, radius: number): void {
  let rec = scanMissByUnit.get(u);
  if (!rec) {
    rec = new Float64Array(SCAN_KINDS * SCAN_SLOTS);
    scanMissByUnit.set(u, rec);
  }
  // Stagger by id so a whole army does not rescan on the same frame.
  const i = kind * SCAN_SLOTS;
  rec[i] = scanClock + SCAN_HOLD_BASE_S + (((u.id % 4) + 4) % 4) * 0.03;
  rec[i + 1] = radius;
  rec[i + 2] = scanEpochFor(kind);
}

/** Runs `scan` unless this unit's last identical-or-larger scan came up empty a moment ago. */
function throttledScan<T>(u: UnitAgent, kind: number, radius: number, scan: () => T | null): T | null {
  if (scanHeld(u, kind, radius)) return null;
  const hit = scan();
  if (hit === null) noteScanMiss(u, kind, radius);
  return hit;
}

function findNearestFoe(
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

/* ---------------------------------------------------------------------------------------------------------------- */
/* Drawbridges: a vessel opens the span it is coming to, and waits short of it until the leaves are up.             */
/* ---------------------------------------------------------------------------------------------------------------- */

/** How close a vessel must be to open a drawbridge tile whatever it is doing, and while it is sailing toward it. */
const BRIDGE_OPEN_R = 1.8;
const CRUISE_OPEN_R = 2.2;
const BRIDGE_APPROACH_R = 3.0;
/** A vessel sailing toward a span that is not up yet stops this far from it (bow about one tile short of the deck). */
const BRIDGE_HOLD_R = 2.2;
/** Closer than this it is already under the deck: never stop it there. */
const BRIDGE_INNER_R = 1.2;
/** A cruise liner is longer than the other vessels, so all three distances start further out. */
const CRUISE_EXTRA_R = 0.2;
/** Lift phase (0 closed, 1 fully open) at which a hull clears the leaves. */
const BRIDGE_RAISED_PHASE = 0.95;
/** With nothing animating the leaves (no 3D view), how long after opening a span counts as raised. */
const BRIDGE_RAISE_SEC = 2.4;
/**
 * No vessel waits longer than this (sim seconds), e.g. if the 3D view stops animating. The leaves can take about 5
 * real seconds (gates, cars driving off, lifting), which is 18 sim seconds at the fastest speed.
 */
export const BRIDGE_HOLD_MAX_SEC = 20;

/** Vessels stopped short of a rising drawbridge this frame. Rebuilt every frame and never saved. */
const heldAtBridge = new Set<UnitAgent>();

/** Where a vessel was last frame and which way it was sailing. Keyed by the live object, so a load starts fresh. */
interface VesselWake {
  x: number;
  y: number;
  hx: number;
  hy: number;
  step: number;
  sailing: boolean;
  waited: number;
}
const vesselWakes = new WeakMap<UnitAgent, VesselWake>();
/** Seconds each open drawbridge tile has been open. */
const bridgeOpenSec = new WeakMap<Tile, number>();

/**
 * People on foot wait for a raised span, but not for one that has been up this long (sim seconds), e.g. with a ship
 * moored beside it: then they look for another way.
 */
export const UNIT_BRIDGE_WAIT_MAX_SEC = 40;

function isWorthWaitingFor(t: Tile): boolean {
  return t.structure === 'drawbridge' && (bridgeOpenSec.get(t) ?? 0) < UNIT_BRIDGE_WAIT_MAX_SEC;
}

function isVesselRole(role: UnitAgent['role']): boolean {
  return (
    role === 'ferry' ||
    role === 'cargo_ship' ||
    role === 'cruise_ship' ||
    role === 'water_taxi' ||
    role === 'warship' ||
    role === 'boat'
  );
}

/** Tracks the vessel's heading from the distance it covered since last frame; a vessel we are holding keeps it. */
function trackVessel(u: UnitAgent, wasHeld: boolean): VesselWake {
  let w = vesselWakes.get(u);
  if (!w) {
    w = { x: u.x, y: u.y, hx: 0, hy: 0, step: 0, sailing: false, waited: 0 };
    vesselWakes.set(u, w);
    return w;
  }
  const dx = u.x - w.x;
  const dy = u.y - w.y;
  const d = Math.hypot(dx, dy);
  if (d > 1e-6 && d < 1.5) {
    w.hx = dx / d;
    w.hy = dy / d;
    w.step = d;
    w.sailing = true;
  } else if (!wasHeld) {
    w.sailing = false; // moored, or moved somewhere else outright
  }
  w.x = u.x;
  w.y = u.y;
  return w;
}

/** True when the tile is in front of a sailing vessel, not off to one side. */
function isAhead(u: UnitAgent, w: VesselWake, t: Tile): boolean {
  if (!w.sailing) return false;
  const dx = t.x + 0.5 - u.x;
  const dy = t.y + 0.5 - u.y;
  return dx * w.hx + dy * w.hy > 0 && Math.abs(dx * w.hy - dy * w.hx) <= 1.5;
}

/** Whether the leaves over this open tile are high enough to sail under. */
function isBridgeRaised(t: Tile): boolean {
  const phase = getDrawbridgeLiftPhase(t.x, t.y);
  return phase !== undefined ? phase >= BRIDGE_RAISED_PHASE : (bridgeOpenSec.get(t) ?? 0) >= BRIDGE_RAISE_SEC;
}

/**
 * Opens each drawbridge span a boat-like unit is at or sailing toward, holds vessels short of a span that is not up
 * yet, and closes the flag on tiles that are no longer drawbridges. Walks only the census (every drawbridge, plus
 * tiles left with a stale open flag), not the whole map.
 */
function updateDrawbridgesRealtime(ctx: WorldContext, census: StructureCensus, dt: number): void {
  const wereHeld = new Set(heldAtBridge);
  heldAtBridge.clear();
  if (census.drawbridges.length === 0 && census.staleOpenBridges.length === 0) return;
  const closeStale = (t: Tile): void => {
    if (t.structure !== 'drawbridge' && t.drawbridgeOpen) {
      t.drawbridgeOpen = false;
      ctx.markTileDirty?.(t.x, t.y);
    }
  };
  const vessels: Array<{ u: UnitAgent; w: VesselWake; extra: number }> = [];
  for (const u of ctx.units) {
    if (u.hp <= 0 || !isVesselRole(u.role)) continue;
    vessels.push({ u, w: trackVessel(u, wereHeld.has(u)), extra: u.role === 'cruise_ship' ? CRUISE_EXTRA_R : 0 });
  }
  const bridges = census.drawbridges.filter((t) => t.structure === 'drawbridge');
  // Every tile of a span opens together: the leaves sit on the middle tiles, which a ship may still be far from.
  const wanted = new Set<Tile>();
  const wantedSpans = new Set<number>();
  for (const t of bridges) {
    const near = vessels.some(({ u, w, extra }) => {
      const d = Math.hypot(u.x - (t.x + 0.5), u.y - (t.y + 0.5));
      return d <= (extra > 0 ? CRUISE_OPEN_R : BRIDGE_OPEN_R) || (d <= BRIDGE_APPROACH_R + extra && isAhead(u, w, t));
    });
    if (!near) continue;
    wanted.add(t);
    if (t.bridgeGroupId !== undefined) wantedSpans.add(t.bridgeGroupId);
  }
  for (const t of census.drawbridges) {
    if (t.structure !== 'drawbridge') {
      closeStale(t);
      continue;
    }
    const nextOpen = wanted.has(t) || (t.bridgeGroupId !== undefined && wantedSpans.has(t.bridgeGroupId));
    if (nextOpen) bridgeOpenSec.set(t, (bridgeOpenSec.get(t) ?? 0) + dt);
    else bridgeOpenSec.delete(t);
    if (t.drawbridgeOpen !== nextOpen) {
      t.drawbridgeOpen = nextOpen;
      ctx.markTileDirty?.(t.x, t.y);
    }
  }
  for (const t of census.staleOpenBridges) closeStale(t);

  for (const { u, w, extra } of vessels) {
    const reach = BRIDGE_HOLD_R + extra + Math.min(w.step, BRIDGE_APPROACH_R - BRIDGE_HOLD_R - 0.05);
    let inBand = false;
    let blocked = false;
    for (const t of bridges) {
      const d = Math.hypot(u.x - (t.x + 0.5), u.y - (t.y + 0.5));
      if (d > reach || d <= BRIDGE_INNER_R + extra || !isAhead(u, w, t)) continue;
      inBand = true;
      if (t.drawbridgeOpen && !isBridgeRaised(t)) blocked = true;
    }
    if (!inBand) w.waited = 0;
    else if (blocked && w.waited < BRIDGE_HOLD_MAX_SEC) {
      w.waited += dt;
      heldAtBridge.add(u);
    }
  }
}

interface AuraStructures {
  forgedCivs: Set<number>;
  granariesByCiv: Map<number, Tile[]>;
  hospitalsByCiv: Map<number, Tile[]>;
  barracksByCiv: Map<number, Tile[]>;
  citadelsByCiv: Map<number, Tile[]>;
  seaFortsByCiv: Map<number, Tile[]>;
}

/** Completed War Forges, Granaries, Hospitals, Barracks, Citadels and Sea Forts per civ, from the census tiles. */
function collectAuraStructures(census: StructureCensus): AuraStructures {
  const out: AuraStructures = {
    forgedCivs: new Set<number>(),
    granariesByCiv: new Map<number, Tile[]>(),
    hospitalsByCiv: new Map<number, Tile[]>(),
    barracksByCiv: new Map<number, Tile[]>(),
    citadelsByCiv: new Map<number, Tile[]>(),
    seaFortsByCiv: new Map<number, Tile[]>(),
  };
  const add = (byCiv: Map<number, Tile[]>, civId: number, t: Tile): void => {
    const list = byCiv.get(civId) ?? [];
    list.push(t);
    byCiv.set(civId, list);
  };
  for (const t of census.candidates) {
    if (t.buildProgress < 100 || t.ownerCivId === null) continue;
    if (t.structure === 'forge') out.forgedCivs.add(t.ownerCivId);
    else if (t.structure === 'granary') add(out.granariesByCiv, t.ownerCivId, t);
    else if (
      t.structure === 'hospital' ||
      t.structure === 'neighborhood_clinic' ||
      t.structure === 'medical_research_center'
    ) {
      add(out.hospitalsByCiv, t.ownerCivId, t);
    }
    else if (t.structure === 'barracks') add(out.barracksByCiv, t.ownerCivId, t);
    else if (t.structure === 'citadel') add(out.citadelsByCiv, t.ownerCivId, t);
    else if (t.structure === 'sea_fort') add(out.seaFortsByCiv, t.ownerCivId, t);
  }
  return out;
}

/** Idle fire engines look for stray burning tiles at most this often (real seconds); they keep the found target between looks. */
const STRAY_FIRE_SEARCH_SEC = 0.5;
const strayFireSearch = new WeakMap<UnitAgent, { wait: number; spot: Tile | null }>();

function findStrayFire(ctx: WorldContext, u: UnitAgent, civId: number, dt: number): Tile | null {
  let st = strayFireSearch.get(u);
  if (!st) {
    st = { wait: 0, spot: null };
    strayFireSearch.set(u, st);
  }
  st.wait -= dt;
  if (st.spot && st.spot.onFire <= 0) {
    st.spot = null;
    st.wait = 0;
  }
  if (st.spot || st.wait > 0) return st.spot;
  st.wait = STRAY_FIRE_SEARCH_SEC;
  st.spot = findNearestTile(
    ctx.tiles,
    u.x,
    u.y,
    28,
    (t) => t.onFire > 0 && (t.ownerCivId === civId || t.ownerCivId === null)
  );
  return st.spot;
}

/** Speed (tiles per second) of a fire engine or police car answering a call. */
const EMERGENCY_RESPONSE_SPEED = 2.8;
/** A responder this close to the building's footprint starts work even when it cannot reach the exact street tile. */
const EMERGENCY_WORK_RANGE = 1.7;
// [review-fix] street follower for responders (sim/responderPath.ts)
/** A street tile whose centre is this close to the footprint ends a responder's route (inside EMERGENCY_WORK_RANGE). */
const EMERGENCY_ROUTE_GOAL_RANGE = EMERGENCY_WORK_RANGE - 0.15;
/** The route home ends at a street tile beside the station; the unit then drives the last bit straight. */
const HOME_ROUTE_GOAL_RANGE = 1.2;
/** Route key for the return home (incident ids are positive). */
const HOME_ROUTE_KEY = -1;
/** Reused goal objects (no allocation per frame). */
const RESPONDER_GOAL: StreetGoal = { key: 0, x: 0, y: 0, w: 1, h: 1, range: 1 };
const HOME_GOAL: StreetGoal = { key: HOME_ROUTE_KEY, x: 0, y: 0, w: 1, h: 1, range: HOME_ROUTE_GOAL_RANGE };
/** The world the follower's move callback drives in (set around each driveAlongStreets call; avoids a closure). */
let activeMoveCtx: WorldContext | null = null;
function moveActiveLand(u: UnitAgent, dt: number, speed: number): boolean {
  return activeMoveCtx ? moveUnit(activeMoveCtx, u, dt, speed, 'land') : true;
}

/** One frame of a responder's drive home. True once it is home (or blocked right at it, as moveUnit reports). */
function driveHome(ctx: WorldContext, u: UnitAgent, dt: number): boolean {
  const speed = EMERGENCY_RESPONSE_SPEED * 0.7;
  const homeX = u.homeX + 0.5;
  const homeY = u.homeY + 0.5;
  if (Math.hypot(homeX - u.x, homeY - u.y) > HOME_ROUTE_GOAL_RANGE + 1) {
    HOME_GOAL.x = u.homeX;
    HOME_GOAL.y = u.homeY;
    const step = driveAlongStreets(ctx.tiles, u, dt, speed, HOME_GOAL, homeX, homeY, moveActiveLand);
    if (step === 'moving') return false;
  }
  u.tx = homeX;
  u.ty = homeY;
  return moveUnit(ctx, u, dt, speed, 'land');
}
// [/review-fix]

/**
 * Drives a dispatched fire engine / police car (see sim/incidents.ts) to its incident along the streets, works there
 * (`advanceResponse` moves the fire / arrest progress on), then sends it home. Returns true when it handled the unit
 * this frame; false leaves the unit to its normal idle behaviour (patrol, extinguishing stray `onFire` tiles).
 */
function stepEmergencyResponder(ctx: WorldContext, u: UnitAgent, dt: number): boolean {
  const incs = ctx.incidents;
  const inc =
    u.orderTargetId !== undefined && incs
      ? incs.find(
          (i) =>
            i.id === u.orderTargetId &&
            (i.responderId === u.id ||
              // [feat-budget-emergency] an ambulance standing by at a serious fire
              i.supportId === u.id) &&
            // [/feat-budget-emergency]
            i.phase !== 'resolved'
        )
      : undefined;
  if (!inc) {
    if (u.orderTargetId !== undefined) {
      u.orderTargetId = undefined;
      u.orderX = undefined;
      u.orderY = undefined;
      u.state = 'return';
    }
    if (u.state === 'work' && isHeld(ctx, u.id)) return true; // arrest hold: stay parked
    if (u.state === 'return') {
      // [review-fix] home along the streets too; the last tiles (or the whole way, with no street route) go straight
      activeMoveCtx = ctx;
      const step = driveHome(ctx, u, dt);
      activeMoveCtx = null;
      if (step) {
        clearStreetRoute(u);
        u.state = 'idle';
        u.stateTimer = 2; // a short rest, not what is left of the call's response time (up to 70 s)
      }
      return true;
    }
    clearStreetRoute(u); // [review-fix]
    return false;
  }
  // [review-fix] Arrival is decided against the incident footprint only; the street follower (sim/responderPath.ts)
  // plans the route once at dispatch and drives it tile by tile, so a dead end of the grid cannot park the unit.
  if (distanceToFootprint(inc, u.x, u.y) > EMERGENCY_WORK_RANGE) {
    // [feat-budget-emergency] funding scales how fast a responder drives (exactly 1 at 100 %)
    const speed = EMERGENCY_RESPONSE_SPEED * responderDriveMult(ctx, u.civId, u.role);
    // [/feat-budget-emergency]
    const goal = RESPONDER_GOAL;
    goal.key = inc.id;
    goal.x = inc.x;
    goal.y = inc.y;
    goal.w = inc.w;
    goal.h = inc.h;
    goal.range = EMERGENCY_ROUTE_GOAL_RANGE;
    const directX = (u.orderX ?? inc.x) + 0.5;
    const directY = (u.orderY ?? inc.y) + 0.5;
    activeMoveCtx = ctx;
    const step = driveAlongStreets(ctx.tiles, u, dt, speed, goal, directX, directY, moveActiveLand);
    if (step === 'done') {
      // End of the street route but not yet in range (only when the goal tile is out of work range): finish straight.
      u.tx = directX;
      u.ty = directY;
      moveUnit(ctx, u, dt, speed, 'land');
    }
    activeMoveCtx = null;
    if (step === 'unreachable') {
      // No street connection and driving straight stalls: give the call up (stepIncidentsRealtime / stepFireSupport
      // release the unit when its timer runs out, and the dispatcher may send another).
      u.stateTimer = 0;
    }
    // [review-fix] D: held still at an open drawbridge shows as idle (the call is still its order); sirens follow orderTargetId
    u.state = isWaitingForBridge(u) ? 'idle' : 'move';
    return true;
  }
  clearStreetRoute(u); // [review-fix] on scene: the next leg (home) plans its own route
  // [feat-budget-emergency] the standby ambulance parks at the fire; it does not fight it
  if (inc.supportId === u.id && inc.responderId !== u.id) {
    u.state = 'work';
    return true;
  }
  // [/feat-budget-emergency]
  u.state = 'work';
  advanceResponse(ctx, inc, dt);
  if (inc.kind === 'fire' && ctx.rng() < dt * 5) {
    ctx.spawnEffect({
      type: 'steam',
      x: inc.x + inc.w / 2 + (ctx.rng() - 0.5) * inc.w,
      y: inc.y + inc.h / 2 + (ctx.rng() - 0.5) * inc.h,
      timer: 0.8,
      maxTimer: 0.8,
      color: '#bae6fd',
    });
  }
  return true;
}

/** Police cars cruise the streets around their precinct while there is nothing to answer. */
function patrolPoliceCar(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
  if (u.stateTimer <= 0) {
    const road = findNearestTile(
      ctx.tiles,
      u.homeX + 0.5 + (ctx.rng() - 0.5) * 14,
      u.homeY + 0.5 + (ctx.rng() - 0.5) * 14,
      6,
      (t) => t.ownerCivId === civ.id && t.buildProgress >= 100 && isRoadPassable(t)
    );
    if (road && Math.hypot(road.x + 0.5 - u.x, road.y + 0.5 - u.y) > 1.5) {
      u.tx = road.x + 0.5;
      u.ty = road.y + 0.5;
      u.state = 'patrol';
      u.stateTimer = 5;
    } else {
      u.state = 'idle';
      u.stateTimer = 2;
    }
  } else if (u.state !== 'idle' && moveUnit(ctx, u, dt, 1.1, 'land')) {
    u.state = 'idle';
    u.stateTimer = 1 + ctx.rng() * 2;
  }
}

const isFireBase = (st: StructureType): boolean => st === 'fire_station' || st === 'fire_aviation_base';
const isAmbulanceBase = (st: StructureType): boolean =>
  st === 'hospital' || st === 'neighborhood_clinic' || st === 'medical_research_center';

/** Fire engines and ambulances drive between their station and the streets around it while there is no call. */
function patrolAroundStation(
  ctx: WorldContext,
  u: UnitAgent,
  civ: Civilization,
  dt: number,
  isStation: (st: StructureType) => boolean,
  speed: number
): void {
  if (u.stateTimer > 0) {
    driveOrRest(ctx, u, dt, speed);
    return;
  }
  const spot = findNearestTile(
    ctx.tiles,
    u.homeX + 0.5,
    u.homeY + 0.5,
    12,
    (t) =>
      t.ownerCivId === civ.id &&
      (t.structure === 'road' || isStation(t.structure)) &&
      Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 1.5
  );
  if (spot) {
    u.tx = spot.x + 0.5;
    u.ty = spot.y + 0.5;
    u.state = 'patrol';
    u.stateTimer = 3.5;
  } else {
    u.state = 'idle';
    u.stateTimer = 1.5; // nowhere to go: rest before looking again
  }
}

/**
 * Living paladins by civ for the Paladin Valor aura, rebuilt each frame into the same Map and arrays (the frame used to
 * allocate a Map and one array per civ with a paladin). A civ without a paladin has no entry or an empty array, which
 * `hasOtherPaladinNear` treats alike. The arrays keep references to units until the next frame rebuilds them.
 */
const paladinIndex = new Map<number, UnitAgent[]>();
function rebuildPaladinIndex(units: UnitAgent[]): Map<number, UnitAgent[]> {
  for (const arr of paladinIndex.values()) arr.length = 0;
  for (const pu of units) {
    if (pu.hp > 0 && pu.role === 'paladin' && pu.civId !== null && !pu.isRaider) {
      let arr = paladinIndex.get(pu.civId);
      if (!arr) {
        arr = [];
        paladinIndex.set(pu.civId, arr);
      }
      arr.push(pu);
    }
  }
  return paladinIndex;
}

/** True when a paladin other than `u` stands within the Valor aura radius (3.8 tiles) of it. */
function hasOtherPaladinNear(pals: UnitAgent[] | undefined, u: UnitAgent): boolean {
  if (pals === undefined) return false;
  for (let i = 0; i < pals.length; i++) {
    const p = pals[i];
    if (p.id !== u.id && Math.hypot(p.x - u.x, p.y - u.y) <= 3.8) return true;
  }
  return false;
}

/** True when any of `tiles` (a structure's top-left tile; its centre is +0.5) is within `r` of (x, y). */
function anyTileWithin(tiles: Tile[] | undefined, x: number, y: number, r: number): boolean {
  if (tiles === undefined) return false;
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    if (Math.hypot(t.x + 0.5 - x, t.y + 0.5 - y) <= r) return true;
  }
  return false;
}

/** True when this civ is at war with anyone (what `Object.values(relations).includes('war')` answered, no array). */
function hasWarRelation(relations: Record<number, string>): boolean {
  for (const k in relations) if (relations[k] === 'war') return true;
  return false;
}

/**
 * The building a municipal vehicle works from. If its own was destroyed, sold or is unfinished, it moves to the nearest
 * other one; with none in reach it leaves the map (hp 0, result undefined), so the wide search runs once, not every
 * frame, and a truck without a depot earns nothing. The fleet spawner sends a new vehicle once there is a depot again.
 */
function ensureValidDepotHome(
  ctx: WorldContext,
  civ: Civilization,
  u: UnitAgent,
  isDepot: (st: StructureType | undefined) => boolean
): StructureType | undefined {
  const home = ctx.tiles[u.homeY]?.[u.homeX];
  if (home && home.ownerCivId === civ.id && home.buildProgress >= 80 && isDepot(home.structure)) {
    return home.structure;
  }
  const replacement = findNearestTile(
    ctx.tiles,
    u.x,
    u.y,
    48,
    (t) => t.ownerCivId === civ.id && t.buildProgress >= 80 && isDepot(t.structure)
  );
  if (replacement) {
    u.homeX = replacement.x;
    u.homeY = replacement.y;
    return replacement.structure;
  }
  u.hp = 0;
  return undefined;
}

/** Between jobs: a resting (idle) vehicle stays put until its timer runs out; a moving one drives on, then rests. */
function driveOrRest(ctx: WorldContext, u: UnitAgent, dt: number, speed: number): void {
  if (u.state === 'idle') return;
  if (moveUnit(ctx, u, dt, speed, 'land')) {
    u.state = 'idle';
    u.stateTimer = 1.2;
  }
}

/** Collects local tile trash scaled by civilization waste disposal headroom. */
function applyCurbsideSweep(
  tiles: Tile[][],
  civId: number,
  cx: number,
  cy: number,
  radius: number,
  disposalRatio: number
): void {
  for (let wy = -radius; wy <= radius; wy++) {
    for (let wx = -radius; wx <= radius; wx++) {
      const wt = tiles[cy + wy]?.[cx + wx];
      if (wt && wt.ownerCivId === civId && (wt.wasteLoad ?? 0) > 0) {
        wt.wasteLoad =
          disposalRatio >= 0.85 ? 0 : Math.max(0, Math.round((wt.wasteLoad ?? 0) * (1 - 0.5 * disposalRatio)));
      }
    }
  }
}

/** Physically scoops a dump-truck load (0.5 fill pts) from a landfill's primary tile and dirties terrain chunks if bucket steps change. */
function scoopLandfillTons(ctx: WorldContext, tile: Tile): boolean {
  const ox = tile.multiTileOrigin?.x ?? tile.x;
  const oy = tile.multiTileOrigin?.y ?? tile.y;
  const primary = ctx.tiles[oy]?.[ox] ?? tile;
  const oldFill = primary.landfillFill ?? 0;
  if (oldFill <= 0) return false;
  const newFill = Math.max(0, oldFill - 0.5);
  primary.landfillFill = newFill;
  if (landfillFillBucket(oldFill) !== landfillFillBucket(newFill)) {
    ctx.markTileDirty?.(primary.x, primary.y, false, 'full');
  }
  return true;
}

function stepSanitationTruckUnit(ctx: WorldContext, civ: Civilization, u: UnitAgent, dt: number): void {
  const isWasteDepot = (st: StructureType | undefined): boolean =>
    st === 'recycling_center' ||
    st === 'compost_yard' ||
    st === 'landfill' ||
    st === 'incinerator' ||
    st === 'plasma_gasifier';
  const homeSt = ensureValidDepotHome(ctx, civ, u, isWasteDepot);
  if (homeSt === undefined) return;

  if (u.carryType === 'stone') {
    u.tx = u.homeX + 0.5;
    u.ty = u.homeY + 0.5;
    if (Math.hypot(u.tx - u.x, u.ty - u.y) <= 1.5 || moveUnit(ctx, u, dt, 2.5, 'land')) {
      if (homeSt === 'compost_yard') {
        civ.food += 2.0;
        civ.wood += 0.8;
      } else if (homeSt === 'plasma_gasifier') {
        civ.stone += 1.8;
        civ.gold += 1.0;
      } else if (homeSt === 'incinerator') {
        civ.gold += 0.9;
      } else if (homeSt === 'landfill') {
        civ.gold += 0.3;
      } else {
        civ.wood += 1.5;
        civ.stone += 1.0;
      }
      u.carryType = 'none';
      u.state = 'idle';
      u.stateTimer = 1.4;
    }
    return;
  }

  const dr = civ.wasteDisposalRatio ?? 1;
  if (u.state === 'work') {
    if (Math.hypot(u.tx - u.x, u.ty - u.y) <= 1.8 || moveUnit(ctx, u, dt, 2.5, 'land')) {
      const cx = Math.floor(u.tx);
      const cy = Math.floor(u.ty);
      const radius = (ctx.tiles[cy]?.[cx]?.wasteLoad ?? 0) >= 15 ? 2 : 1;
      applyCurbsideSweep(ctx.tiles, civ.id, cx, cy, radius, dr);
      u.carryType = 'stone';
      u.state = 'return';
    } else if (u.stateTimer <= 0) {
      u.state = 'idle';
      u.stateTimer = 1.5;
    }
    return;
  }

  if (u.stateTimer <= 0) {
    const target =
      findNearestTile(
        ctx.tiles,
        u.x,
        u.y,
        28,
        (t) => t.ownerCivId === civ.id && (t.wasteLoad ?? 0) >= 15
      ) ??
      findNearestTile(
        ctx.tiles,
        u.homeX + 0.5,
        u.homeY + 0.5,
        20,
        (t) =>
          t.ownerCivId === civ.id &&
          t.buildProgress >= 80 &&
          (t.structure === 'house' ||
            t.structure === 'townhouse' ||
            t.structure === 'villa' ||
            t.structure === 'apartment' ||
            t.structure === 'market' ||
            t.structure === 'bistro' ||
            t.structure === 'grocer' ||
            t.structure === 'factory') &&
          Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 3.5 &&
          ((u.id + t.x * 7 + t.y * 13) % 3 === 0 || ctx.rng() < 0.35)
      );
    if (target) {
      u.tx = target.x + 0.5;
      u.ty = target.y + 0.5;
      u.state = 'work';
      u.stateTimer = 7.5;
    } else {
      const patrolRoad = findNearestTile(
        ctx.tiles,
        u.homeX + 0.5,
        u.homeY + 0.5,
        14,
        (t) =>
          t.ownerCivId === civ.id &&
          (t.structure === 'road' || isWasteDepot(t.structure)) &&
          Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 2.0
      );
      if (patrolRoad) {
        u.tx = patrolRoad.x + 0.5;
        u.ty = patrolRoad.y + 0.5;
        u.state = 'patrol';
        u.stateTimer = 4.0;
      } else {
        u.stateTimer = 1.5;
      }
    }
  } else {
    driveOrRest(ctx, u, dt, 2.1);
  }
}

function awardDumpDelivery(civ: Civilization, plantStructure: StructureType | undefined): void {
  if (plantStructure === 'plasma_gasifier') {
    civ.stone += 1.2;
    civ.gold += 0.9;
  } else if (plantStructure === 'incinerator') {
    civ.gold += 0.8;
  } else {
    civ.gold += 0.25;
  }
}

function stepDumpTruckUnit(ctx: WorldContext, civ: Civilization, u: UnitAgent, dt: number): void {
  const isHeavyDepot = (st: StructureType | undefined): boolean =>
    st === 'landfill' || st === 'incinerator' || st === 'plasma_gasifier';
  const homeSt = ensureValidDepotHome(ctx, civ, u, isHeavyDepot);
  if (homeSt === undefined) return;
  const dr = civ.wasteDisposalRatio ?? 1;

  // Hauling loaded waste from landfill/curbside: either delivering outbound to WTE plant (`work`) or returning home (`return`)
  if (u.carryType === 'stone') {
    if (u.state !== 'work') {
      u.tx = u.homeX + 0.5;
      u.ty = u.homeY + 0.5;
    }
    if (Math.hypot(u.tx - u.x, u.ty - u.y) <= 1.8 || moveUnit(ctx, u, dt, 2.35, 'land')) {
      const destTile = ctx.tiles[Math.floor(u.ty)]?.[Math.floor(u.tx)];
      awardDumpDelivery(civ, u.state === 'work' ? destTile?.structure : homeSt);
      u.carryType = 'none';
      if (u.state === 'work') {
        u.tx = u.homeX + 0.5;
        u.ty = u.homeY + 0.5;
        u.state = 'return';
        u.stateTimer = 8.0;
      } else {
        u.state = 'idle';
        u.stateTimer = 1.6;
      }
    } else if (u.state === 'work' && u.stateTimer <= 0) {
      u.state = 'return';
    }
    return;
  }

  // Empty truck committed to an active pickup target
  if (u.state === 'work') {
    if (Math.hypot(u.tx - u.x, u.ty - u.y) <= 2.2 || moveUnit(ctx, u, dt, 2.35, 'land')) {
      const cx = Math.floor(u.tx);
      const cy = Math.floor(u.ty);
      const targetTile = ctx.tiles[cy]?.[cx];
      if (targetTile?.structure === 'landfill') {
        scoopLandfillTons(ctx, targetTile);
      } else {
        const radius = (targetTile?.wasteLoad ?? 0) >= 15 ? 2 : 1;
        applyCurbsideSweep(ctx.tiles, civ.id, cx, cy, radius, dr);
      }
      u.carryType = 'stone';
      u.state = 'return';
    } else if (u.stateTimer <= 0) {
      u.state = 'idle';
      u.stateTimer = 1.5;
    }
    return;
  }

  // Empty truck returning home after delivering a landfill haul
  if (u.state === 'return') {
    u.tx = u.homeX + 0.5;
    u.ty = u.homeY + 0.5;
    if (Math.hypot(u.tx - u.x, u.ty - u.y) <= 1.6 || moveUnit(ctx, u, dt, 2.3, 'land')) {
      u.state = 'idle';
      u.stateTimer = 1.6;
    } else if (u.stateTimer <= 0) {
      u.state = 'idle';
      u.stateTimer = 1.5;
    }
    return;
  }

  // Idle / timer ready -> pick next haul or landfill mining job
  if (u.stateTimer <= 0) {
    if (homeSt === 'landfill') {
      const homeTile = ctx.tiles[u.homeY]?.[u.homeX];
      const homePrim = homeTile?.multiTileOrigin
        ? ctx.tiles[homeTile.multiTileOrigin.y]?.[homeTile.multiTileOrigin.x] ?? homeTile
        : homeTile;
      if (homePrim && (homePrim.landfillFill ?? 0) >= 10) {
        const wtePlant = findNearestTile(
          ctx.tiles,
          u.homeX + 0.5,
          u.homeY + 0.5,
          44,
          (t) =>
            t.ownerCivId === civ.id &&
            t.buildProgress >= 80 &&
            (t.structure === 'plasma_gasifier' || t.structure === 'incinerator')
        );
        if (wtePlant && scoopLandfillTons(ctx, homePrim)) {
          u.carryType = 'stone';
          u.tx = wtePlant.x + 0.5;
          u.ty = wtePlant.y + 0.5;
          u.state = 'work';
          u.stateTimer = 9.0;
          return;
        }
      }
    }

    const mineLandfill =
      homeSt === 'incinerator' || homeSt === 'plasma_gasifier'
        ? findNearestTile(
            ctx.tiles,
            u.x,
            u.y,
            44,
            (t) => t.ownerCivId === civ.id && t.structure === 'landfill' && (t.landfillFill ?? 0) >= 5
          )
        : null;
    if (mineLandfill) {
      u.tx = mineLandfill.x + 0.5;
      u.ty = mineLandfill.y + 0.5;
      u.state = 'work';
      u.stateTimer = 9.0;
      return;
    }

    const haulTarget =
      findNearestTile(
        ctx.tiles,
        u.x,
        u.y,
        30,
        (t) => t.ownerCivId === civ.id && (t.wasteLoad ?? 0) >= 15
      ) ??
      findNearestTile(
        ctx.tiles,
        u.homeX + 0.5,
        u.homeY + 0.5,
        28,
        (t) =>
          t.ownerCivId === civ.id &&
          t.buildProgress >= 80 &&
          (t.structure === 'recycling_center' || t.structure === 'compost_yard') &&
          Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 2.2
      );
    if (haulTarget) {
      u.tx = haulTarget.x + 0.5;
      u.ty = haulTarget.y + 0.5;
      u.state = 'work';
      u.stateTimer = 8.0;
      return;
    }

    const patrolRoad = findNearestTile(
      ctx.tiles,
      u.homeX + 0.5,
      u.homeY + 0.5,
      16,
      (t) =>
        t.ownerCivId === civ.id &&
        (t.structure === 'road' || isHeavyDepot(t.structure)) &&
        Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 2.2
    );
    if (patrolRoad) {
      u.tx = patrolRoad.x + 0.5;
      u.ty = patrolRoad.y + 0.5;
      u.state = 'patrol';
      u.stateTimer = 4.2;
    } else {
      u.stateTimer = 1.5;
    }
  } else {
    driveOrRest(ctx, u, dt, 2.1);
  }
}

function stepSchoolBusUnit(ctx: WorldContext, civ: Civilization, u: UnitAgent, dt: number): void {
  const isSchoolDepot = (st: StructureType | undefined): boolean =>
    st === 'school' || st === 'high_school';
  if (ensureValidDepotHome(ctx, civ, u, isSchoolDepot) === undefined) return;

  const dtDay = ctx.dayTime ?? 0.4;
  const isSchoolHours = dtDay >= 0.16 && dtDay <= 0.80;
  if (u.carryType === 'gold' || !isSchoolHours) {
    u.tx = u.homeX + 0.5;
    u.ty = u.homeY + 0.5;
    if (Math.hypot(u.tx - u.x, u.ty - u.y) <= 1.5 || moveUnit(ctx, u, dt, 2.5, 'land')) {
      u.carryType = 'none';
      u.state = 'idle';
      u.stateTimer = isSchoolHours ? 1.8 : 4.0;
    }
    return;
  }

  if (u.state === 'work') {
    if (Math.hypot(u.tx - u.x, u.ty - u.y) <= 1.6 || moveUnit(ctx, u, dt, 2.5, 'land')) {
      u.carryType = 'gold';
      u.state = 'return';
    } else if (u.stateTimer <= 0) {
      u.state = 'idle';
      u.stateTimer = 1.5;
    }
    return;
  }

  if (u.stateTimer <= 0) {
    const stop =
      findNearestTile(
        ctx.tiles,
        u.homeX + 0.5,
        u.homeY + 0.5,
        24,
        (t) =>
          t.ownerCivId === civ.id &&
          t.buildProgress >= 80 &&
          (t.structure === 'house' ||
            t.structure === 'townhouse' ||
            t.structure === 'villa' ||
            t.structure === 'apartment') &&
          Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 2.5 &&
          ((u.id + t.x * 7 + t.y * 13) % 3 === 0 || ctx.rng() < 0.4)
      ) ??
      findNearestTile(
        ctx.tiles,
        u.homeX + 0.5,
        u.homeY + 0.5,
        24,
        (t) =>
          t.ownerCivId === civ.id &&
          t.buildProgress >= 80 &&
          (t.structure === 'house' ||
            t.structure === 'townhouse' ||
            t.structure === 'villa' ||
            t.structure === 'apartment' ||
            t.structure === 'road') &&
          Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 2.0
      );
    if (stop) {
      u.tx = stop.x + 0.5;
      u.ty = stop.y + 0.5;
      u.state = 'work';
      u.stateTimer = 7.0;
    } else {
      u.stateTimer = 1.5;
    }
  } else {
    driveOrRest(ctx, u, dt, 1.1);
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

export function stepUnitsRealtime(ctx: WorldContext, dt: number): void {
  if (dt <= 0) return;
  scanClock += dt;
  noteBlueprintSignals(ctx);

  // Phase 3: Evaluate real-time Naval Blockades & Logistics Supply Hubs. These, the drawbridges and the aura lookups
  // below read only the structure census (structureCensus.ts), not all MAP_SIZE² tiles every frame.
  const census = getRealtimeStructureCensus(ctx, dt);
  evaluateNavalBlockades(ctx, census);
  const supplyHubsByCiv = collectSupplyHubsByCiv(ctx, census);
  const seasonMods = getSeasonalModifiers(ctx.season);
  updateDrawbridgesRealtime(ctx, census, dt);

  // Identify completed War Forges, Granaries, Hospitals, Barracks, Citadels, Sea Forts, and Paladins for aura lookups
  const { forgedCivs, granariesByCiv, hospitalsByCiv, barracksByCiv, citadelsByCiv, seaFortsByCiv } =
    collectAuraStructures(census);
  const paladinsByCiv = rebuildPaladinIndex(ctx.units);

  // 1. Star Citadel, Coastal Sea Fort, Watchtower, Arcane Sanctum & Town Hall Defensive Volleys
  if (ctx.rng() < dt * 2.2) {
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

  // 2. Step Individual Agents
  let shipsById: Map<number, UnitAgent> | null = null;
  // Each part of the per-unit step is its own closure: one function holding all of it was ~73 KB of bytecode, over
  // V8's 60 KiB --max-optimized-bytecode-size limit, so it never left the interpreter (see jitBytecodeBudget.test.ts).
  // They share this function's locals and are only called from the loop below; the role closures return true where
  // the loop used to `continue`.
  const stepUnit = (u: UnitAgent): void => {
    if (u.hp <= 0) return;
    // Troops riding a computer civ's invasion fleet (aiNaval.ts) move with their ship and do nothing else; they go
    // down with it if it sinks.
    if (u.embarkedOn !== undefined) {
      if (!shipsById) {
        shipsById = new Map();
        for (const o of ctx.units) shipsById.set(o.id, o);
      }
      const ship = shipsById.get(u.embarkedOn);
      if (ship && ship.hp > 0) {
        u.x = ship.x;
        u.y = ship.y;
        u.tx = ship.x;
        u.ty = ship.y;
      } else {
        u.hp = 0;
      }
      return;
    }
    u.cooldown = Math.max(0, u.cooldown - dt);
    u.stateTimer = Math.max(0, u.stateTimer - dt);

    const civ = ctx.getCiv(u.civId);
    if (civ) u.era = civ.era;
    const relicMods = getActiveRelicModifiers(ctx, u.civId);
    updateUnitSupplyRealtime(ctx, u, dt, supplyHubsByCiv, relicMods.extraSupplyRange);

    // Hazard check (lava burns non-flying, non-avatar units; plague weakens exposed land units)
    const under = tileAt(ctx.tiles, u.x, u.y);
    if (under && under.terrain === 'lava' && u.role !== 'dragon' && u.role !== 'avatar' && u.role !== 'airship') {
      const prevHp = u.hp;
      u.hp -= 28 * dt;
      if (prevHp > 0 && u.hp <= 0) {
        markUnitHazardKilled(u);
      }
    } else if (under && under.plagueTimer > 0 && u.role !== 'airship' && u.role !== 'avatar' && !isMythicBoss(u.role)) {
      const prevHp = u.hp;
      u.hp -= 4.2 * dt;
      if (prevHp > 0 && u.hp <= 0) {
        markUnitHazardKilled(u);
      }
    }

    // Hospital, Barracks, Citadel, Sea Fort, Paladin Valor & Relic healing/resupply for wounded friendly units
    if (civ && u.hp < u.maxHp) {
      if (anyTileWithin(hospitalsByCiv.get(civ.id), u.x, u.y, 5.2)) {
        u.hp = Math.min(u.maxHp, u.hp + 9 * dt);
      }
      if (
        anyTileWithin(barracksByCiv.get(civ.id), u.x, u.y, 4.5) ||
        anyTileWithin(citadelsByCiv.get(civ.id), u.x, u.y, 4.5)
      ) {
        u.hp = Math.min(u.maxHp, u.hp + 5.5 * dt);
      }
      if (
        u.role === 'warship' ||
        u.role === 'boat' ||
        u.role === 'ferry' ||
        u.role === 'cargo_ship' ||
        u.role === 'cruise_ship'
      ) {
        if (anyTileWithin(seaFortsByCiv.get(civ.id), u.x, u.y, 6.0)) {
          u.hp = Math.min(u.maxHp, u.hp + 7.0 * dt);
        }
      }
      if (hasOtherPaladinNear(paladinsByCiv.get(civ.id), u)) {
        u.hp = Math.min(u.maxHp, u.hp + 4.0 * dt);
      }
      if (relicMods.regenPerSec > 0 && u.inSupply !== false) {
        u.hp = Math.min(u.maxHp, u.hp + relicMods.regenPerSec * dt);
      }
      if (getUnitVeterancyRank(u.xp ?? 0) >= 2 && u.cooldown <= 0 && u.inSupply !== false) {
        u.hp = Math.min(u.maxHp, u.hp + 2.5 * dt);
      } else if (isCombatUnitRole(u.role) && u.inSupply !== false && u.cooldown <= 0) {
        u.hp = Math.min(u.maxHp, u.hp + 1.4 * dt);
      }
    }

    if (u.role === 'wildlife') {
      if (u.state === 'idle') {
        if (u.stateTimer <= 0) {
          const nx = Math.max(2, Math.min(MAP_SIZE - 3, u.x + (ctx.rng() - 0.5) * 6));
          const ny = Math.max(2, Math.min(MAP_SIZE - 3, u.y + (ctx.rng() - 0.5) * 6));
          if (isPassableLand(tileAt(ctx.tiles, nx, ny))) {
            u.tx = nx;
            u.ty = ny;
            u.state = 'move';
          } else {
            u.stateTimer = 1.5;
          }
        }
      } else {
        if (moveUnit(ctx, u, dt, 1.35, 'land')) {
          u.state = 'idle';
          u.stateTimer = 1.5 + ctx.rng() * 3.0;
        }
      }
      return;
    }

    if (isMythicBoss(u.role)) {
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
      return;
    }

    // Phase 5: Invasion Raider AI (Warbands & Corsair Raider Fleets)
    if (u.isRaider) {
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
      return;
    }

    if (!civ || !civ.isAlive) {
      u.hp = 0;
      return;
    }

    const deityMods = getDeityModifiers(
      civ.deityAspect,
      civ.deityPerkTier ?? 1,
      (civ.festivalTimer ?? 0) > 0
    );

    if (stepCitizenRoles(u, civ, deityMods)) return;
    if (stepServiceVehicles(u, civ, deityMods)) return;
    stepMilitaryUnit(u, civ, relicMods, deityMods);
  };
  type DeityMods = ReturnType<typeof getDeityModifiers>;
  const stepCitizenRoles = (u: UnitAgent, civ: Civilization, deityMods: DeityMods): boolean => {
    if (u.role === 'avatar') {
      u.hp = Math.min(u.maxHp, u.hp + 10 * dt);
      // Radiant healing aura + accelerated building
      for (const ally of ctx.units) {
        if (ally.civId === u.civId && ally.id !== u.id && ally.hp > 0 && ally.hp < ally.maxHp) {
          if (Math.hypot(ally.x - u.x, ally.y - u.y) <= 3.5) {
            ally.hp = Math.min(ally.maxHp, ally.hp + 12 * dt);
          }
        }
      }
      const nearBp = findNearestTile(
        ctx.tiles,
        u.x,
        u.y,
        2.5,
        (t) => t.ownerCivId === civ.id && t.structure !== 'none' && t.buildProgress < 100
      );
      if (nearBp) {
        advanceBlueprintTile(ctx, nearBp, 20 * dt);
      }

      // Engage nearby bosses or war enemies
      const { foe, dist: bestD } = findNearestFoe(ctx, u, 12);

      if (foe) {
        u.tx = foe.x;
        u.ty = foe.y;
        if (bestD <= 2.3 && u.cooldown <= 0) {
          u.cooldown = 0.85;
          damageUnit(ctx, foe, u.attack, citadelsByCiv, u);
          ctx.spawnEffect({
            type: 'shockwave',
            x: foe.x,
            y: foe.y,
            timer: 0.45,
            maxTimer: 0.45,
            color: '#fde047',
          });
        } else {
          moveUnit(ctx, u, dt, 4.4, 'flying');
        }
      } else if (u.orderType === 'move' && u.orderX !== undefined && u.orderY !== undefined) {
        u.tx = u.orderX;
        u.ty = u.orderY;
        if (moveUnit(ctx, u, dt, 4.2, 'flying')) {
          u.orderType = undefined;
          u.state = 'patrol';
        }
      } else {
        // March to commanded point or rally banner, or orbit capital
        const target = u.state === 'move' ? { x: u.tx, y: u.ty } : civ.rallyPoint;
        if (target) {
          u.tx = target.x + (civ.rallyPoint ? 0.5 : 0);
          u.ty = target.y + (civ.rallyPoint ? 0.5 : 0);
          if (moveUnit(ctx, u, dt, 3.8, 'flying')) {
            u.state = 'patrol';
          }
        } else if (u.stateTimer <= 0 && civ.capital) {
          u.tx = Math.max(2, Math.min(MAP_SIZE - 3, civ.capital.x + (ctx.rng() - 0.5) * 8));
          u.ty = Math.max(2, Math.min(MAP_SIZE - 3, civ.capital.y + (ctx.rng() - 0.5) * 8));
          u.stateTimer = 2.5;
          moveUnit(ctx, u, dt, 2.8, 'flying');
        } else {
          moveUnit(ctx, u, dt, 2.8, 'flying');
        }
      }
      return true;
    }

    if (u.role === 'builder') {
      if (u.state === 'idle') {
        const bp = findBuilderBlueprint(ctx, civ, u);
        if (bp) {
          u.tx = bp.x + 0.5;
          u.ty = bp.y + 0.5;
          u.state = 'move';
        } else if (u.stateTimer <= 0 && civ.capital) {
          u.tx = Math.max(2, Math.min(MAP_SIZE - 3, civ.capital.x + (ctx.rng() - 0.5) * 5));
          u.ty = Math.max(2, Math.min(MAP_SIZE - 3, civ.capital.y + (ctx.rng() - 0.5) * 5));
          moveUnit(ctx, u, dt, 2.2, 'land');
          u.stateTimer = 1.6;
        }
      } else if (u.state === 'move') {
        const arrived = moveUnit(ctx, u, dt, 3.2, 'land');
        const distBp = Math.hypot(u.tx - u.x, u.ty - u.y);
        if (distBp <= 1.8 && (arrived || distBp < 0.2)) {
          u.state = 'work';
        } else if (arrived) {
          if (!tryVillagerFerryCrossing(ctx, civ, u)) {
            u.state = 'idle';
            u.stateTimer = 1.2;
          }
        }
      } else if (u.state === 'work') {
        u.animPhase += dt * 11;
        const bp = tileAt(ctx.tiles, u.tx, u.ty);
        if (!bp || bp.structure === 'none' || bp.buildProgress >= 100 || Math.hypot(u.tx - u.x, u.ty - u.y) > 2.2) {
          u.state = 'idle';
        } else {
          const gain = builderProgressPerSecond(bp, bp.blessedTimer > 0, deityMods.buildSpeedMult) * dt;
          if (advanceBlueprintTile(ctx, bp, gain)) {
            ctx.spawnEffect({
              type: 'spark',
              x: bp.x + 0.5,
              y: bp.y + 0.5,
              timer: 0.6,
              maxTimer: 0.6,
              color: civ.accentColor,
            });
            u.state = 'idle';
          }
        }
      }
      return true;
    }

    if (u.role === 'villager') {
      if (u.state === 'idle') {
        if (u.stateTimer > 0) return true;
        const originX = civ.capital?.x ?? u.homeX;
        const originY = civ.capital?.y ?? u.homeY;
        const needFood = civ.food < 110;
        const hasNonHostilePartner = ctx.civs.some(
          (o) => o.isAlive && o.id !== civ.id && areCivsNonHostile(ctx, civ.id, o.id)
        );
        const searchR = hasNonHostilePartner ? 26 : 18;
        const target = findNearestTile(ctx.tiles, originX, originY, searchR, (t) =>
          isVillagerWorkSite(ctx, civ, t, needFood)
        );
        if (target) {
          u.tx = target.x + 0.5;
          u.ty = target.y + 0.5;
          u.railDestX = target.ownerCivId ?? civ.id;
          u.state = 'move';
        } else {
          u.tx = Math.max(2, Math.min(MAP_SIZE - 3, originX + (ctx.rng() - 0.5) * 6));
          u.ty = Math.max(2, Math.min(MAP_SIZE - 3, originY + (ctx.rng() - 0.5) * 6));
          u.railDestX = undefined;
          u.state = 'move';
        }
      } else if (u.state === 'move') {
        if (u.railDestX !== undefined && u.railDestX !== civ.id && !areCivsNonHostile(ctx, civ.id, u.railDestX)) {
          u.railDestX = undefined;
          u.state = 'idle';
          return true;
        }
        const prevX = u.x;
        const prevY = u.y;
        const arrived = moveUnit(ctx, u, dt, 2.7, 'land');
        const distToTarget = Math.hypot(u.tx - u.x, u.ty - u.y);
        if (distToTarget <= 1.8 && (arrived || distToTarget < 0.2)) {
          u.state = 'work';
          u.stateTimer = 1.05;
        } else if (
          (arrived || Math.hypot(u.x - prevX, u.y - prevY) < 0.01 * dt) &&
          distToTarget > 1.8 &&
          !unitsWaitingAtBridge.has(u)
        ) {
          if (!tryVillagerFerryCrossing(ctx, civ, u)) {
            u.railDestX = undefined;
            u.state = 'idle';
            u.stateTimer = 1.0;
          }
        }
      } else if (u.state === 'work') {
        u.animPhase += dt * 10;
        if (Math.hypot(u.tx - u.x, u.ty - u.y) > 2.2) {
          u.railDestX = undefined;
          u.state = 'idle';
          u.stateTimer = 0.8;
          return true;
        }
        if (u.stateTimer <= 0) {
          const site = tileAt(ctx.tiles, u.tx, u.ty);
          if (site && site.ownerCivId !== null && !areCivsNonHostile(ctx, civ.id, site.ownerCivId)) {
            u.carryType = 'none';
            u.carryAmount = 0;
            u.railDestX = undefined;
            u.state = 'idle';
            return true;
          }
          // Villagers cannot carry coal or oil and never dig a seam or pump a field (only a Coal Mine or Oil Derrick
          // does, in the economy step), so a villager who ends up on one, bare or under a mine, gathers nothing and
          // takes nothing off it.
          if (site && isReservedDeposit(site)) {
            u.carryType = 'none';
            u.carryAmount = 0;
            u.railDestX = undefined;
            u.state = 'idle';
            u.stateTimer = 0.8;
            return true;
          }
          let kind: UnitAgent['carryType'] = 'food';
          let amt = 8;
          if (site) {
            if (site.structure === 'farm' || site.resourceNode === 'berries') {
              kind = 'food';
              if (site.structure === 'farm') {
                amt = 10 + (site.level - 1) * 4;
                const granaries = granariesByCiv.get(site.ownerCivId ?? civ.id);
                if (granaries && granaries.some((g) => Math.hypot(g.x - site.x, g.y - site.y) <= 4.5)) {
                  amt = Math.round(amt * 1.35);
                }
              } else {
                amt = 7;
              }
              amt = Math.max(1, Math.round(amt * seasonMods.harvestMult * deityMods.harvestMult));
            } else if (site.structure === 'lumber_camp' || site.resourceNode === 'timber') {
              kind = 'wood';
              amt = site.structure === 'lumber_camp' ? 10 : 8;
            } else if (site.structure === 'workshop') {
              kind = 'wood';
              amt = 11 + (site.level - 1) * 3;
            } else if (site.structure === 'factory' || site.structure === 'office_tower' || site.structure === 'market' || site.structure === 'emporium') {
              kind = 'gold';
              amt = 13 + (site.level - 1) * 4;
            } else if (site.structure === 'mine' || site.resourceNode === 'stone') {
              kind = 'stone';
              amt = site.structure === 'mine' ? 9 : 6;
            } else if (site.resourceNode === 'gold_ore') {
              kind = 'gold';
              amt = 7;
            }
            if (site.structure === 'none' && site.resourceAmount > 0) {
              site.resourceAmount = Math.max(0, site.resourceAmount - 5);
              noteElementsTile(ctx, site.x, site.y);
              if (site.resourceAmount === 0) {
                site.resourceNode = 'none';
                if (site.terrain === 'forest') site.terrain = 'grass';
              }
            }
            if (site.blessedTimer > 0) amt = Math.round(amt * 1.6);
          }
          u.carryType = kind;
          u.carryAmount = amt;
          const drop = findDropoff(ctx, civ, u.x, u.y);
          u.tx = drop.x;
          u.ty = drop.y;
          u.state = 'return';
        }
      } else if (u.state === 'return') {
        const prevX = u.x;
        const prevY = u.y;
        const arrived = moveUnit(ctx, u, dt, 2.5, 'land');
        const distToDrop = Math.hypot(u.tx - u.x, u.ty - u.y);
        if (arrived && distToDrop > 1.8) {
          if (tryVillagerFerryCrossing(ctx, civ, u)) {
            return true;
          }
          // Blocked on shore with no ferry: discard unreachable return leg cleanly
          u.carryType = 'none';
          u.carryAmount = 0;
          u.railDestX = undefined;
          u.state = 'idle';
          u.stateTimer = 1.0;
          return true;
        }
        if (arrived || distToDrop < 0.2) {
          if (u.railDestX !== undefined && u.railDestX !== civ.id) {
            const host = ctx.getCiv(u.railDestX);
            if (host && areCivsNonHostile(ctx, civ.id, host.id)) {
              civ.gold += Math.max(2, Math.round(u.carryAmount * 0.6));
              host.gold += 2;
              host.knowledge += 0.3;
            }
          } else {
            if (u.carryType === 'food') civ.food += u.carryAmount;
            else if (u.carryType === 'wood') civ.wood += u.carryAmount;
            else if (u.carryType === 'stone') civ.stone += u.carryAmount;
            else if (u.carryType === 'gold') civ.gold += u.carryAmount;
          }
          civ.knowledge += 0.6;
          u.carryType = 'none';
          u.carryAmount = 0;
          u.railDestX = undefined;
          u.state = 'idle';
        } else if (
          Math.hypot(u.x - prevX, u.y - prevY) < 0.01 * dt &&
          distToDrop > 1.8 &&
          !unitsWaitingAtBridge.has(u)
        ) {
          tryVillagerFerryCrossing(ctx, civ, u);
        }
      }
      return true;
    }

    if (u.role === 'priest') {
      if (u.state === 'idle') {
        // Missionary Pilgrimage: peaceful/devout priests may convert non-hostile rival border tiles
        const missionTarget =
          ctx.rng() < 0.3
            ? findNearestTile(
                ctx.tiles,
                civ.capital?.x ?? u.x,
                civ.capital?.y ?? u.y,
                26,
                (t) =>
                  t.ownerCivId !== null &&
                  t.ownerCivId !== civ.id &&
                  !isHostilePair(ctx, civ.id, t.ownerCivId) &&
                  t.elevation > 0 &&
                  t.terrain !== 'lava' &&
                  !t.historic &&
                  !isMegaWonder(t.structure) &&
                  !isMultiTile(t) &&
                  t.structure !== 'town_hall' &&
                  t.structure !== 'wonder' &&
                  t.structure !== 'dock' &&
                  t.structure !== 'airdock' &&
                  t.structure !== 'cargo_seaport' &&
                  t.structure !== 'ferry_terminal'
              )
            : null;
        if (missionTarget) {
          u.tx = missionTarget.x + 0.5;
          u.ty = missionTarget.y + 0.5;
          u.carryType = 'lore';
          u.state = 'move';
        } else {
          const shrine = findNearestTile(
            ctx.tiles,
            civ.capital?.x ?? u.x,
            civ.capital?.y ?? u.y,
            20,
            (t) =>
              t.ownerCivId === civ.id &&
              t.buildProgress >= 100 &&
              (t.structure === 'shrine' || t.structure === 'wonder' || t.structure === 'town_hall')
          );
          if (shrine) {
            u.tx = shrine.x + 0.35 + (ctx.rng() - 0.5) * 0.4;
            u.ty = shrine.y + 0.65 + (ctx.rng() - 0.5) * 0.4;
            u.carryType = 'none';
            u.state = 'move';
          }
        }
      } else if (u.state === 'move') {
        if (moveUnit(ctx, u, dt, 2.35, 'land')) {
          u.state = 'work';
          u.stateTimer = u.carryType === 'lore' ? 1.8 : 2.6;
        }
      } else if (u.state === 'work') {
        u.animPhase += dt * 4;
        if (u.stateTimer <= 0) {
          if (u.carryType === 'lore') {
            const site = tileAt(ctx.tiles, u.x, u.y);
            if (
              site &&
              site.ownerCivId !== null &&
              site.ownerCivId !== civ.id &&
              !isHostilePair(ctx, civ.id, site.ownerCivId) &&
              !site.historic &&
              !isMegaWonder(site.structure) &&
              !isMultiTile(site) &&
              site.structure !== 'town_hall' &&
              site.structure !== 'wonder' &&
              site.structure !== 'dock' &&
              site.structure !== 'airdock' &&
              site.structure !== 'cargo_seaport' &&
              site.structure !== 'ferry_terminal'
            ) {
              const prevCiv = ctx.getCiv(site.ownerCivId);
              // The player's missionaries take the land and leave an unexplored ruin for the player to choose about.
              const keepRuin = civ.id === ctx.chosenCivId && isUnexploredRuin(site);
              if (site.structure === 'ruins' && !site.excavated && !keepRuin) {
                excavateRuinsTile(ctx, civ, site);
              }
              site.ownerCivId = civ.id;
              // Tents do not stay on land that changes hands.
              if (site.hasEncampment) {
                site.hasEncampment = undefined;
                ctx.markTileDirty?.(site.x, site.y);
              }
              if (!keepRuin && (site.structure === 'none' || site.structure === 'ruins') && !isElevatedDeckOverhead(site, ctx.tiles)) {
                const shrineDef = STRUCTURE_DEFS.shrine;
                site.ruinArtifactSeed = undefined;
                site.structure = 'shrine';
                site.structureEra = civ.era;
                site.level = 1;
                site.hp = shrineDef.maxHp;
                site.maxHp = shrineDef.maxHp;
                site.buildProgress = 100;
              }
              ctx.recalculatePopAndCap();
              ctx.addFaith(civ.id === ctx.chosenCivId ? 5 : 2);
              ctx.spawnEffect({
                type: 'faith_mote',
                x: u.x,
                y: u.y,
                timer: 1.35,
                maxTimer: 1.35,
                color: '#f472b6',
                label: 'Converted!',
              });
              ctx.addChronicle(
                `${civ.name} missionaries converted a border tile from ${prevCiv?.name ?? 'rivals'}!`,
                civ.id === ctx.chosenCivId ? 'good' : 'info',
                { x: site.x, y: site.y }
              );
            }
            u.carryType = 'none';
            u.state = 'idle';
            return true;
          }
          const isChosen = civ.id === ctx.chosenCivId;
          const faithGain = isChosen ? 3 : 1.5;
          ctx.addFaith(faithGain);
          civ.knowledge += 2.2 + eraWeight(civ.era) * 0.6;
          ctx.spawnEffect({
            type: 'faith_mote',
            x: u.x,
            y: u.y,
            timer: 1.15,
            maxTimer: 1.15,
            color: '#fde047',
            label: isChosen ? '+3 ⚡' : undefined,
          });
          u.state = 'idle';
        }
      }
      return true;
    }

    if (u.role === 'scholar') {
      if (u.state === 'idle') {
        const dest =
          findNearestTile(
            ctx.tiles,
            u.x,
            u.y,
            22,
            (t) =>
              t.ownerCivId === civ.id &&
              t.buildProgress >= 100 &&
              Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 1.5 &&
              (t.structure === 'academy' ||
                t.structure === 'shrine' ||
                t.structure === 'wonder' ||
                t.structure === 'town_hall')
          ) ??
          findNearestTile(
            ctx.tiles,
            civ.capital?.x ?? u.x,
            civ.capital?.y ?? u.y,
            22,
            (t) =>
              t.ownerCivId === civ.id &&
              t.buildProgress >= 100 &&
              (t.structure === 'academy' || t.structure === 'town_hall')
          );
        if (dest) {
          u.tx = dest.x + 0.35 + (ctx.rng() - 0.5) * 0.4;
          u.ty = dest.y + 0.65 + (ctx.rng() - 0.5) * 0.4;
          u.state = 'move';
        }
      } else if (u.state === 'move') {
        if (moveUnit(ctx, u, dt, 2.4, 'land')) {
          u.state = 'work';
          u.stateTimer = 2.3;
        }
      } else if (u.state === 'work') {
        u.animPhase += dt * 4.5;
        if (u.stateTimer <= 0) {
          const isChosen = civ.id === ctx.chosenCivId;
          const loreGain = 4.5 + eraWeight(civ.era) * 1.2;
          civ.knowledge += loreGain;
          if (isChosen) ctx.addFaith(1);
          ctx.spawnEffect({
            type: 'faith_mote',
            x: u.x,
            y: u.y,
            timer: 1.05,
            maxTimer: 1.05,
            color: '#38bdf8',
            label: isChosen ? '+Lore' : undefined,
          });
          u.state = 'idle';
        }
      }
      return true;
    }
    return false;
  };
  const stepServiceVehicles = (u: UnitAgent, civ: Civilization, deityMods: DeityMods): boolean => {
    if (u.role === 'bus' || u.role === 'tram' || u.role === 'tour_bus') {
      const targetMode = u.role === 'tram' ? 'tram' : u.role === 'tour_bus' ? 'tour_bus' : 'bus';
      const boundLine =
        (u.lineId
          ? ctx.transitLines.find(
              (l) => l.id === u.lineId && l.civId === civ.id && l.path && l.path.length >= 2
            )
          : undefined) ??
        ctx.transitLines.find(
          (l) =>
            l.civId === civ.id &&
            l.mode === targetMode &&
            l.path &&
            l.path.length >= 2 &&
            ((l.from.x === u.homeX && l.from.y === u.homeY) ||
              (l.to.x === u.homeX && l.to.y === u.homeY))
        );
      if (boundLine && boundLine.path && boundLine.path.length >= 2) {
        u.lineId = boundLine.id;
        const speed =
          u.role === 'tour_bus'
            ? 2.4 + (u.era >= 3 ? 0.4 : 0)
            : (u.role === 'tram' ? 3.4 : 2.9) + (u.era >= 3 ? 0.4 : 0);
        stepUnitAlongTransitLine(
          ctx,
          u,
          civ,
          boundLine,
          speed,
          dt,
          u.role === 'tram' ? '#34d399' : u.role === 'tour_bus' ? '#c42636' : '#38bdf8',
          u.role === 'tour_bus' ? 0.55 : 0.35
        );
        return true;
      }
      if (u.state === 'idle') {
        if (Math.hypot(u.x - (u.homeX + 0.5), u.y - (u.homeY + 0.5)) > 3.5) {
          u.tx = u.homeX + 0.5;
          u.ty = u.homeY + 0.5;
          u.state = 'return';
        } else {
          const stop = findNearestTile(
            ctx.tiles,
            u.x,
            u.y,
            26,
            (t) =>
              t.ownerCivId === civ.id &&
              t.buildProgress >= 100 &&
              Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 2.5 &&
              (t.structure === 'road' ||
                t.structure === 'metro_station' ||
                t.structure === 'market' ||
                t.structure === 'emporium' ||
                t.structure === 'office_tower' ||
                t.structure === 'apartment' ||
                t.structure === 'town_hall' ||
                (u.role === 'tour_bus' &&
                  (t.structure === 'museum' ||
                    t.structure === 'opera_house' ||
                    t.structure === 'grand_hotel' ||
                    t.structure === 'neon_casino' ||
                    t.structure === 'theme_park_gate')))
          );
          if (stop) {
            u.tx = stop.x + 0.5;
            u.ty = stop.y + 0.5;
            u.state = 'move';
          }
        }
      } else if (moveUnit(ctx, u, dt, u.role === 'tram' ? 3.0 : u.role === 'tour_bus' ? 2.4 : 2.6, 'land')) {
        civ.gold += u.role === 'tour_bus' ? 0.55 : 0.35;
        if (u.state === 'move') {
          ctx.spawnEffect({
            type: 'spark',
            x: u.x,
            y: u.y,
            timer: 0.45,
            maxTimer: 0.45,
            color: u.role === 'tram' ? '#34d399' : u.role === 'tour_bus' ? '#c42636' : '#38bdf8',
          });
        }
        u.state = 'idle';
      }
      return true;
    }

    if (u.role === 'train' || u.role === 'freight_train') {
      const boundRailLine =
        (u.lineId
          ? ctx.transitLines.find(
              (l) => l.id === u.lineId && l.civId === civ.id && l.path && l.path.length >= 2
            )
          : undefined) ??
        ctx.transitLines.find(
          (l) =>
            l.civId === civ.id &&
            (u.role === 'freight_train'
              ? l.mode === 'freight_rail'
              : l.mode === 'rail' || l.mode === 'el_rail') &&
            l.path &&
            l.path.length >= 2 &&
            ((l.from.x === u.homeX && l.from.y === u.homeY) ||
              (l.to.x === u.homeX && l.to.y === u.homeY))
        );
      if (boundRailLine && boundRailLine.path && boundRailLine.path.length >= 2) {
        u.lineId = boundRailLine.id;
        const railSpeed =
          u.role === 'freight_train'
            ? u.era >= 3
              ? 4.6
              : 3.7
            : u.era >= 3
              ? 5.4
              : 4.3;
        stepUnitAlongTransitLine(
          ctx,
          u,
          civ,
          boundRailLine,
          railSpeed,
          dt,
          u.role === 'freight_train' ? '#ea580c' : '#f59e0b',
          u.role === 'freight_train' ? 1.15 : 0.9
        );
        return true;
      }

      const tiles = ctx.tiles;
      let curX = Math.floor(u.x);
      let curY = Math.floor(u.y);
      if (!isRailTile(tiles[curY]?.[curX])) {
        const homeTile = tiles[u.homeY]?.[u.homeX];
        if (isRailTile(homeTile)) {
          u.x = u.homeX + 0.5;
          u.y = u.homeY + 0.5;
          curX = u.homeX;
          curY = u.homeY;
          u.state = 'idle';
          u.railDestX = undefined;
          u.railDestY = undefined;
          u.railLevel = undefined;
          u.railUnder = undefined;
        } else {
          u.hp = 0;
          return true;
        }
      }

      if (u.state === 'idle' || u.railDestX === undefined || u.railDestY === undefined) {
        const reachable = new Uint8Array(MAP_SIZE * MAP_SIZE);
        const stations: Tile[] = [];
        let farTile: Tile | null = null;
        let farDist = 0;
        visitRailNetwork(
          tiles,
          { x: curX, y: curY },
          { maxSteps: 160, passable: (px, py) => isRailTile(tiles[py]?.[px]), startLevel: u.railLevel },
          (x, y, dist) => {
            const qt = tiles[y][x];
            if (
              dist >= 2 &&
              reachable[y * MAP_SIZE + x] === 0 &&
              (qt.structure === 'train_station' ||
                qt.structure === 'grand_central' ||
                qt.structure === 'freight_depot' ||
                isViaductStation(qt))
            ) {
              stations.push(qt);
            }
            reachable[y * MAP_SIZE + x] = 1;
            if (dist > farDist) {
              farDist = dist;
              farTile = qt;
            }
          }
        );

        let destX = curX;
        let destY = curY;
        const homeStation = stations.find((s) => s.x === u.homeX && s.y === u.homeY);
        if (stations.length > 0) {
          const target = (curX !== u.homeX || curY !== u.homeY) && homeStation
            ? homeStation
            : stations[stations.length - 1];
          destX = target.x;
          destY = target.y;
        } else if (curX !== u.homeX || curY !== u.homeY) {
          if (reachable[u.homeY * MAP_SIZE + u.homeX]) {
            destX = u.homeX;
            destY = u.homeY;
          }
        } else if (farTile && farDist >= 1) {
          // (assigned inside the visit callback, which TypeScript cannot follow)
          destX = (farTile as Tile).x;
          destY = (farTile as Tile).y;
        }

        if (destX !== curX || destY !== curY) {
          const route = findRailRoute(tiles, { x: curX, y: curY }, { x: destX, y: destY }, {
            maxSteps: 180,
            passable: (px, py) => isRailTile(tiles[py]?.[px]),
            startLevel: u.railLevel,
          });
          if (route && route.path.length >= 2) {
            u.railDestX = destX;
            u.railDestY = destY;
            u.tx = route.path[1].x + 0.5;
            u.ty = route.path[1].y + 0.5;
            followRailLevels(u, tiles, route);
            u.state = 'move';
          }
        }
      } else {
        const dx = u.tx - u.x;
        const dy = u.ty - u.y;
        const d = Math.hypot(dx, dy);
        const speed = u.era >= 3 ? 5.2 : 4.1;
        const step = speed * dt;
        u.animPhase += dt * 9;
        if (d <= step + 0.04) {
          u.x = u.tx;
          u.y = u.ty;
          const nx = Math.floor(u.x);
          const ny = Math.floor(u.y);
          if (nx === u.railDestX && ny === u.railDestY) {
            civ.gold += 0.9;
            ctx.spawnEffect({
              type: 'spark',
              x: u.x,
              y: u.y,
              timer: 0.45,
              maxTimer: 0.45,
              color: '#f59e0b',
            });
            u.railDestX = undefined;
            u.railDestY = undefined;
            u.state = 'idle';
          } else {
            const route = findRailRoute(tiles, { x: nx, y: ny }, { x: u.railDestX, y: u.railDestY }, {
              maxSteps: 180,
              passable: (px, py) => isRailTile(tiles[py]?.[px]),
              startLevel: u.railLevel,
            });
            if (route && route.path.length >= 2) {
              u.tx = route.path[1].x + 0.5;
              u.ty = route.path[1].y + 0.5;
              followRailLevels(u, tiles, route);
            } else {
              u.railDestX = undefined;
              u.railDestY = undefined;
              u.state = 'idle';
            }
          }
        } else {
          u.x += (dx / d) * step;
          u.y += (dy / d) * step;
        }
      }
      return true;
    }

    // Passenger and freight vessels stopped short of a rising drawbridge (gunboats hold in moveUnit and can still fire)
    if (heldAtBridge.has(u) && (u.role === 'ferry' || u.role === 'cargo_ship' || u.role === 'cruise_ship' || u.role === 'water_taxi')) return true;

    if (u.role === 'ferry') {
      const homeTile = ctx.tiles[u.homeY]?.[u.homeX];
      if (!homeTile || (homeTile.structure !== 'ferry_terminal' && homeTile.structure !== 'dock')) {
        u.hp = 0;
        return true;
      }
      if (u.railDestX !== undefined && u.railDestY !== undefined) {
        const destTile = ctx.tiles[u.railDestY]?.[u.railDestX];
        if (!destTile || (destTile.structure !== 'ferry_terminal' && destTile.structure !== 'dock')) {
          u.hp = 0;
          return true;
        }
        if (destTile.ownerCivId !== null && !areCivsNonHostile(ctx, civ.id, destTile.ownerCivId)) {
          u.hp = 0;
          return true;
        }
      }
      const line =
        ctx.transitLines.find(
          (l) =>
            l.mode === 'ferry' &&
            l.path &&
            l.path.length >= 2 &&
            l.from.x === u.homeX &&
            l.from.y === u.homeY &&
            (u.railDestX === undefined || (l.to.x === u.railDestX && l.to.y === u.railDestY))
        ) ??
        (u.railDestX === undefined && u.railDestY === undefined
          ? ctx.transitLines.find(
              (l) =>
                l.mode === 'ferry' &&
                l.path &&
                l.path.length >= 2 &&
                ((l.from.x === u.homeX && l.from.y === u.homeY) ||
                  (l.to.x === u.homeX && l.to.y === u.homeY))
            )
          : undefined);
      if (line) {
        const fromOwnerId = ctx.tiles[line.from.y]?.[line.from.x]?.ownerCivId ?? line.civId;
        const destOwnerId = ctx.tiles[line.to.y]?.[line.to.x]?.ownerCivId ?? null;
        if (
          (fromOwnerId !== null && !areCivsNonHostile(ctx, civ.id, fromOwnerId)) ||
          (destOwnerId !== null && !areCivsNonHostile(ctx, civ.id, destOwnerId))
        ) {
          u.hp = 0;
          return true;
        }
      } else if (u.railDestX !== undefined && u.railDestY !== undefined) {
        u.hp = 0;
        return true;
      }
      const speed = (2.8 + eraWeight(civ.era) * 0.35) * deityMods.ferrySpeedMult;
      const waterPath = line?.path?.filter((p) => isNavigableWater(ctx.tiles[p.y]?.[p.x])) ?? [];
      if (waterPath.length >= 2) {
        let idx = Math.max(0, Math.min(waterPath.length - 1, Math.round(u.carryAmount)));
        const target = waterPath[idx];
        u.tx = target.x + 0.5;
        u.ty = target.y + 0.5;
        const dx = u.tx - u.x;
        const dy = u.ty - u.y;
        const d = Math.hypot(dx, dy);
        const step = speed * dt;
        u.animPhase += dt * 7;
        if (d <= step + 0.05) {
          u.x = u.tx;
          u.y = u.ty;
          if (u.state !== 'return') {
            idx++;
            if (idx >= waterPath.length) {
              idx = waterPath.length - 1;
              u.state = 'return';
              civ.gold += 0.6;
              ctx.spawnEffect({
                type: 'spark',
                x: u.x,
                y: u.y,
                timer: 0.4,
                maxTimer: 0.4,
                color: '#38bdf8',
              });
            }
          } else {
            idx--;
            if (idx < 0) {
              idx = 0;
              u.state = 'move';
              civ.gold += 0.6;
              ctx.spawnEffect({
                type: 'spark',
                x: u.x,
                y: u.y,
                timer: 0.4,
                maxTimer: 0.4,
                color: '#38bdf8',
              });
            }
          }
          u.carryAmount = idx;
        } else if (d > 0.001) {
          u.x += (dx / d) * step;
          u.y += (dy / d) * step;
        }
      } else {
        if (u.state === 'idle' || u.stateTimer <= 0) {
          const waterSpot = findNearestTile(
            ctx.tiles,
            u.homeX,
            u.homeY,
            16,
            (t) => isPassableWater(t) && Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 2.0
          );
          if (waterSpot) {
            u.tx = waterSpot.x + 0.5;
            u.ty = waterSpot.y + 0.5;
            u.state = 'move';
            u.stateTimer = 3.5;
          }
        } else if (moveUnit(ctx, u, dt, speed, 'water')) {
          u.state = 'idle';
        }
      }
      return true;
    }

    if (u.role === 'cargo_ship') {
      stepCargoShipUnit(ctx, u, civ, dt);
      return true;
    }

    if (u.role === 'cruise_ship') {
      stepCruiseShipUnit(ctx, u, civ, dt);
      return true;
    }

    if (u.role === 'water_taxi') {
      stepWaterTaxiUnit(ctx, u, civ, dt);
      return true;
    }

    if (u.role === 'freight_truck') {
      stepFreightTruckUnit(ctx, u, civ, dt);
      return true;
    }

    if (u.role === 'parade_float') {
      if (stepParadeFloat(ctx, u, dt)) return true; // a float of a parade event follows its route (sim/spectacles.ts)
      if ((civ.festivalTimer ?? 0) <= 0) {
        u.hp = 0;
        return true;
      }
      if (u.state === 'idle' || u.stateTimer <= 0) {
        const roadSpot = findNearestTile(
          ctx.tiles,
          civ.capital?.x ?? u.x,
          civ.capital?.y ?? u.y,
          18,
          (t) =>
            t.ownerCivId === civ.id &&
            t.buildProgress >= 100 &&
            (isRoadPassable(t) || t.structure === 'pedestrian_street' || t.structure === 'town_hall') &&
            Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 2.5
        );
        if (roadSpot) {
          u.tx = roadSpot.x + 0.5;
          u.ty = roadSpot.y + 0.5;
          u.state = 'move';
          u.stateTimer = 4.0;
        }
      } else if (moveUnit(ctx, u, dt, 2.3, 'land')) {
        civ.gold += 0.25;
        ctx.spawnEffect({
          type: 'faith_mote',
          x: u.x,
          y: u.y,
          timer: 0.65,
          maxTimer: 0.65,
          color: '#fde047',
        });
        u.state = 'idle';
      }
      return true;
    }

    if (u.role === 'police_car') {
      if (stepEmergencyResponder(ctx, u, dt)) return true;
      patrolPoliceCar(ctx, u, civ, dt);
      return true;
    }

    if (u.role === 'fire_engine') {
      if (stepEmergencyResponder(ctx, u, dt)) return true;
      // Throttled: a full radius-28 scan every frame per engine is costly; keep the last target between searches.
      const fireSpot = findStrayFire(ctx, u, civ.id, dt);
      if (fireSpot) {
        u.tx = fireSpot.x + 0.5;
        u.ty = fireSpot.y + 0.5;
        u.state = 'work';
        const dFire = Math.hypot(u.tx - u.x, u.ty - u.y);
        if (dFire <= 1.8 || moveUnit(ctx, u, dt, 3.0, 'land')) {
          for (let fy = -2; fy <= 2; fy++) {
            for (let fx = -2; fx <= 2; fx++) {
              const ft = ctx.tiles[fireSpot.y + fy]?.[fireSpot.x + fx];
              if (ft && ft.onFire > 0) ft.onFire = 0;
            }
          }
          ctx.spawnEffect({
            type: 'steam',
            x: u.x,
            y: u.y,
            timer: 0.8,
            maxTimer: 0.8,
            color: '#bae6fd',
          });
          u.state = 'idle';
        }
      } else {
        patrolAroundStation(ctx, u, civ, dt, isFireBase, 1.05);
      }
      return true;
    }

    // [feat-budget-emergency]
    if (u.role === 'repair_crew') {
      // Dispatched to blackouts and floods (sim/incidents.ts); otherwise parked at its depot.
      if (stepEmergencyResponder(ctx, u, dt)) return true;
      u.state = 'idle';
      return true;
    }
    // [/feat-budget-emergency]

    if (u.role === 'medic_cart') {
      // [feat-budget-emergency] the Ambulance answers medical calls and stands by at serious fires first
      if (stepEmergencyResponder(ctx, u, dt)) return true;
      // [/feat-budget-emergency]
      const sickSpot = throttledScan(u, SCAN_HAZARD, 26, () =>
        findNearestTile(ctx.tiles, u.x, u.y, 26, (t) => t.plagueTimer > 0 && t.ownerCivId === civ.id)
      );
      if (sickSpot) {
        u.tx = sickSpot.x + 0.5;
        u.ty = sickSpot.y + 0.5;
        u.state = 'work';
        const dSick = Math.hypot(u.tx - u.x, u.ty - u.y);
        if (dSick <= 1.8 || moveUnit(ctx, u, dt, 2.8, 'land')) {
          for (let py = -2; py <= 2; py++) {
            for (let px = -2; px <= 2; px++) {
              const pt = ctx.tiles[sickSpot.y + py]?.[sickSpot.x + px];
              if (pt && pt.plagueTimer > 0) {
                pt.plagueTimer = 0;
                ctx.markTileDirty?.(pt.x, pt.y);
              }
            }
          }
          for (const ally of ctx.units) {
            if (ally.civId === civ.id && ally.hp > 0 && Math.hypot(ally.x - u.x, ally.y - u.y) <= 3.5) {
              ally.hp = Math.min(ally.maxHp, ally.hp + 15);
            }
          }
          ctx.spawnEffect({
            type: 'faith_mote',
            x: u.x,
            y: u.y,
            timer: 0.75,
            maxTimer: 0.75,
            color: '#34d399',
          });
          u.state = 'idle';
        }
      } else {
        patrolAroundStation(ctx, u, civ, dt, isAmbulanceBase, 1.1);
      }
      return true;
    }

    if (u.role === 'hearse') {
      let homeTile = ctx.tiles[u.homeY]?.[u.homeX];
      if (!isHearseHome(homeTile, civ.id)) {
        const replacement = throttledScan(u, SCAN_STRUCTURE, 40, () =>
          findNearestTile(ctx.tiles, u.x, u.y, 40, (t) => isHearseHome(t, civ.id))
        );
        if (replacement) {
          u.homeX = replacement.x;
          u.homeY = replacement.y;
          homeTile = replacement;
        } else {
          // Despawn orphaned hearses cleanly instead of freezing on dead facilities.
          u.hp = 0;
          return true;
        }
      }
      if (u.state === 'return') {
        u.tx = u.homeX + 0.5;
        u.ty = u.homeY + 0.5;
        if (Math.hypot(u.tx - u.x, u.ty - u.y) <= 1.5 || moveUnit(ctx, u, dt, 2.8, 'land')) {
          if (u.carryAmount > 0 && u.hearseTask !== 'transfer') {
            if (homeTile?.structure === 'crematorium' && homeTile.powered && homeTile.watered) {
              civ.pendingDeceased = Math.max(0, (civ.pendingDeceased ?? 0) - u.carryAmount);
            } else if (
              homeTile?.structure === 'cemetery' &&
              !homeTile.cemeteryConsecrated &&
              !homeTile.cemeteryTransferring
            ) {
              const cap = cemeteryLotCapacity(homeTile);
              const used = homeTile.cemeteryUsed ?? 0;
              const room = Math.max(0, cap - used);
              const accepted = Math.min(u.carryAmount, room);
              if (accepted > 0) {
                const prevUsed = used;
                const nextUsed = Math.min(cap, used + accepted);
                homeTile.cemeteryUsed = nextUsed;
                civ.pendingDeceased = Math.max(0, (civ.pendingDeceased ?? 0) - accepted);
                const prevTier = prevUsed <= 0 ? 0 : Math.min(3, Math.ceil((prevUsed / cap) * 3));
                const nextTier = nextUsed <= 0 ? 0 : Math.min(3, Math.ceil((nextUsed / cap) * 3));
                if (prevTier !== nextTier) ctx.markTileDirty?.(homeTile.x, homeTile.y);
              }
            }
          }
          u.carryAmount = 0;
          u.carryType = 'none';
          u.hearseTask = undefined;
          u.hearseDestX = undefined;
          u.hearseDestY = undefined;
          u.state = 'idle';
          u.stateTimer = 2.0;
        }
      } else if (u.stateTimer <= 0) {
        // Priority 1: Transfer remains from a transferring cemetery to an operational crematorium
        const transferSrc =
          homeTile?.structure === 'cemetery' &&
          homeTile.cemeteryTransferring &&
          !homeTile.cemeteryConsecrated &&
          (homeTile.cemeteryUsed ?? 0) > 0
            ? homeTile
            : throttledScan(u, SCAN_HAZARD, 20, () =>
                findNearestTile(
                  ctx.tiles,
                  u.homeX + 0.5,
                  u.homeY + 0.5,
                  20,
                  (t) =>
                    t.ownerCivId === civ.id &&
                    t.structure === 'cemetery' &&
                    Boolean(t.cemeteryTransferring) &&
                    !t.cemeteryConsecrated &&
                    (t.cemeteryUsed ?? 0) > 0 &&
                    isMultiTilePrimary(t)
                )
              );
        // Use SCAN_STRUCTURE for opCrem so an unpowered/distant crematorium miss (r=28)
        // never poisons SCAN_HAZARD for plagueSpot (r=22) or agingTarget (r=24).
        const opCrem = transferSrc
          ? throttledScan(u, SCAN_STRUCTURE, 28, () =>
              findNearestTile(
                ctx.tiles,
                u.homeX + 0.5,
                u.homeY + 0.5,
                28,
                (t) =>
                  t.ownerCivId === civ.id &&
                  t.structure === 'crematorium' &&
                  t.buildProgress >= 100 &&
                  Boolean(t.powered && t.watered) &&
                  hasDeathcareRoadAccess(ctx.tiles, t)
              )
            )
          : null;

        if (transferSrc && opCrem) {
          u.hearseTask = 'transfer';
          u.hearseDestX = transferSrc.x;
          u.hearseDestY = transferSrc.y;
          // Two-leg physical haul: Crematorium-based hearses drive to transferSrc first, then return to opCrem.
          const destTile = homeTile.structure === 'crematorium' ? transferSrc : opCrem;
          u.tx = destTile.x + 0.5;
          u.ty = destTile.y + 0.5;
          u.carryAmount = 2;
          u.state = 'work';
          u.stateTimer = 6.0;
        } else {
          // Priority 2: Plagued homes/wards
          const plagueSpot = throttledScan(u, SCAN_HAZARD, 22, () =>
            findNearestTile(
              ctx.tiles,
              u.x,
              u.y,
              22,
              (t) => t.ownerCivId === civ.id && t.plagueTimer > 0 && t.structure !== 'none'
            )
          );
          if (plagueSpot) {
            u.hearseTask = 'plague';
            u.hearseDestX = plagueSpot.x;
            u.hearseDestY = plagueSpot.y;
            u.tx = plagueSpot.x + 0.5;
            u.ty = plagueSpot.y + 0.5;
            u.state = 'work';
            u.stateTimer = 6.0;
          } else {
            // Priority 3: Aging districtCohorts wards
            let agingDistrictId: number | null = null;
            let bestDemand = 1.14;
            for (const dc of civ.demographics?.districtCohorts ?? []) {
              if ((dc.seniorSharePct >= 22 || dc.seniorCareDemandFactor >= 1.15) && dc.seniorCareDemandFactor > bestDemand) {
                bestDemand = dc.seniorCareDemandFactor;
                agingDistrictId = dc.districtId;
              }
            }
            const agingTarget =
              agingDistrictId !== null
                ? throttledScan(u, SCAN_HAZARD, 24, () =>
                    findNearestTile(
                      ctx.tiles,
                      u.homeX + 0.5,
                      u.homeY + 0.5,
                      24,
                      (t) =>
                        t.ownerCivId === civ.id &&
                        t.districtId === agingDistrictId &&
                        (t.structure === 'house' ||
                          t.structure === 'townhouse' ||
                          t.structure === 'villa' ||
                          t.structure === 'apartment' ||
                          t.structure === 'loft_apartments')
                    )
                  )
                : null;
            if (agingTarget) {
              u.hearseTask = 'aging';
              u.hearseDestX = agingTarget.x;
              u.hearseDestY = agingTarget.y;
              u.tx = agingTarget.x + 0.5;
              u.ty = agingTarget.y + 0.5;
              u.state = 'work';
              u.stateTimer = 5.5;
            } else {
              const target = findNearestTile(
                ctx.tiles,
                u.homeX + 0.5,
                u.homeY + 0.5,
                16,
                (t) =>
                  t.ownerCivId === civ.id &&
                  (t.structure === 'house' ||
                    t.structure === 'townhouse' ||
                    t.structure === 'villa' ||
                    t.structure === 'apartment' ||
                    t.structure === 'road') &&
                  Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 2.0
              );
              if (target) {
                u.hearseTask = 'patrol';
                u.tx = target.x + 0.5;
                u.ty = target.y + 0.5;
                u.state = 'patrol';
                u.stateTimer = 4.5;
              } else {
                u.stateTimer = 1.5; // nowhere to go: rest before searching again
              }
            }
          }
        }
      } else if (u.state !== 'idle' && moveUnit(ctx, u, dt, u.hearseTask === 'plague' || u.hearseTask === 'transfer' ? 3.2 : 2.5, 'land')) {
        if (u.hearseTask === 'transfer' && u.hearseDestX !== undefined && u.hearseDestY !== undefined) {
          const srcCem = ctx.tiles[u.hearseDestY]?.[u.hearseDestX];
          if (srcCem && srcCem.structure === 'cemetery' && srcCem.cemeteryTransferring && (srcCem.cemeteryUsed ?? 0) > 0) {
            const cap = cemeteryLotCapacity(srcCem);
            const prevUsed = srcCem.cemeteryUsed ?? 0;
            const drained = Math.min(2, prevUsed);
            const nextUsed = Math.max(0, prevUsed - drained);
            srcCem.cemeteryUsed = nextUsed;
            if (nextUsed <= 0) srcCem.cemeteryTransferring = false;
            const prevTier = prevUsed <= 0 ? 0 : Math.min(3, Math.ceil((prevUsed / cap) * 3));
            const nextTier = nextUsed <= 0 ? 0 : Math.min(3, Math.ceil((nextUsed / cap) * 3));
            if (nextUsed <= 0 || prevTier !== nextTier) {
              ctx.markTileDirty?.(srcCem.x, srcCem.y);
            }
            u.carryAmount = homeTile.structure === 'crematorium' ? drained : 0;
          } else {
            u.carryAmount = 0;
          }
        } else if (u.hearseTask === 'plague' && u.hearseDestX !== undefined && u.hearseDestY !== undefined) {
          const pt = ctx.tiles[u.hearseDestY]?.[u.hearseDestX];
          if (pt && pt.plagueTimer > 0) pt.plagueTimer = Math.max(0, pt.plagueTimer - 1);
          u.carryAmount = (civ.pendingDeceased ?? 0) > 0 ? 1 : 0;
        } else if (u.hearseTask === 'aging') {
          u.carryAmount = (civ.pendingDeceased ?? 0) > 0 ? 1 : 0;
        } else {
          u.carryAmount = (civ.pendingDeceased ?? 0) > 0 ? 1 : 0;
        }
        u.state = 'return';
      }
      return true;
    }

    if (u.role === 'sanitation_truck') {
      stepSanitationTruckUnit(ctx, civ, u, dt);
      return true;
    }

    if (u.role === 'dump_truck') {
      stepDumpTruckUnit(ctx, civ, u, dt);
      return true;
    }

    if (u.role === 'school_bus') {
      stepSchoolBusUnit(ctx, civ, u, dt);
      return true;
    }

    if (u.role === 'delivery_van') {
      if (u.carryType === 'gold') {
        const shop = findNearestTile(
          ctx.tiles,
          u.x,
          u.y,
          28,
          (t) =>
            t.ownerCivId === civ.id &&
            t.buildProgress >= 100 &&
            (t.structure === 'market' ||
              t.structure === 'tavern' ||
              t.structure === 'emporium' ||
              t.structure === 'office_tower' ||
              t.structure === 'bistro' ||
              t.structure === 'grocer' ||
              t.structure === 'taproom' ||
              t.structure === 'cocktail_bar' ||
              t.structure === 'boutique_arcade' ||
              t.structure === 'business_park' ||
              t.structure === 'showroom' ||
              t.structure === 'data_center' ||
              t.structure === 'department_store' ||
              isNightlifeVenue(t.structure)) &&
            (t.retailStock ?? 0) < 92
        ) ??
          findNearestTile(
            ctx.tiles,
            u.x,
            u.y,
            28,
            (t) =>
              t.ownerCivId === civ.id &&
              t.buildProgress >= 100 &&
              (t.structure === 'market' ||
                t.structure === 'tavern' ||
                t.structure === 'emporium' ||
                t.structure === 'department_store' ||
                t.structure === 'grocer' ||
                t.structure === 'bistro')
          );
        if (shop) {
          u.tx = shop.x + 0.5;
          u.ty = shop.y + 0.5;
          if (Math.hypot(u.tx - u.x, u.ty - u.y) <= 1.8 || moveUnit(ctx, u, dt, 2.75, 'land')) {
            shop.retailStock = 100;
            civ.gold += 1.2;
            u.carryType = 'none';
            u.state = 'idle';
            ctx.spawnEffect({
              type: 'spark',
              x: u.x,
              y: u.y,
              timer: 0.45,
              maxTimer: 0.45,
              color: '#fbbf24',
            });
          }
        } else {
          u.carryType = 'none';
          u.state = 'idle';
        }
      } else {
        const source = findNearestTile(
          ctx.tiles,
          u.x,
          u.y,
          26,
          (t) =>
            t.ownerCivId === civ.id &&
            t.buildProgress >= 100 &&
            (t.structure === 'warehouse' ||
              t.structure === 'freight_depot' ||
              t.structure === 'rail_transfer_yard' ||
              t.structure === 'cargo_seaport' ||
              t.structure === 'cargo_quay' ||
              t.structure === 'workshop' ||
              t.structure === 'factory' ||
              t.structure === 'farm' ||
              t.structure === 'food_plant' ||
              t.structure === 'brewery' ||
              t.structure === 'furniture_mill' ||
              t.structure === 'textile_plant' ||
              t.structure === 'electronics_plant' ||
              t.structure === 'logistics_hub' ||
              t.structure === 'pharma_lab' ||
              t.structure === 'auto_plant' ||
              t.structure === 'steel_mill' ||
              t.structure === 'semiconductor_fab')
        );
        if (source) {
          u.tx = source.x + 0.5;
          u.ty = source.y + 0.5;
          if (Math.hypot(u.tx - u.x, u.ty - u.y) <= 1.6 || moveUnit(ctx, u, dt, 2.75, 'land')) {
            u.carryType = 'gold';
            u.state = 'move';
          }
        }
      }
      return true;
    }

    if (u.role === 'trader') {
      initTripOrigin(u);
      if (u.state === 'idle') {
        if (u.stateTimer > 0) return true;
        const dest = findNearestTile(
          ctx.tiles,
          u.x,
          u.y,
          36,
          (t) =>
            t.buildProgress >= 100 &&
            (t.structure === 'market' ||
              t.structure === 'town_hall' ||
              t.structure === 'granary' ||
              t.structure === 'bank' ||
              t.structure === 'emporium' ||
              t.structure === 'department_store' ||
              t.structure === 'boutique_arcade' ||
              t.structure === 'business_park' ||
              t.structure === 'showroom' ||
              t.structure === 'data_center' ||
              t.structure === 'grocer' ||
              t.structure === 'bistro' ||
              t.structure === 'taproom' ||
              t.structure === 'cocktail_bar' ||
              t.structure === 'tavern' ||
              t.structure === 'office_tower' ||
              t.structure === 'cargo_seaport' ||
              t.structure === 'ferry_terminal') &&
            Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 3.5 &&
            Math.hypot(t.x + 0.5 - u.lastPayoutX!, t.y + 0.5 - u.lastPayoutY!) >= 3.0 &&
            (t.ownerCivId === civ.id ||
              (t.ownerCivId !== null && areCivsNonHostile(ctx, civ.id, t.ownerCivId)))
        );
        if (dest) {
          u.tx = dest.x + 0.5;
          u.ty = dest.y + 0.5;
          u.railDestX = dest.ownerCivId ?? civ.id;
          u.state = 'move';
        } else if (
          ctx.borderConnections &&
          ctx.borderConnections.some(
            (bc) =>
              bc.civId === civ.id &&
              bc.kind !== 'sea' &&
              Math.hypot(bc.x + 0.5 - u.lastPayoutX!, bc.y + 0.5 - u.lastPayoutY!) >= 3.0
          )
        ) {
          const bc = ctx.borderConnections.find(
            (b) =>
              b.civId === civ.id &&
              b.kind !== 'sea' &&
              Math.hypot(b.x + 0.5 - u.lastPayoutX!, b.y + 0.5 - u.lastPayoutY!) >= 3.0
          )!;
          u.tx = bc.x + 0.5;
          u.ty = bc.y + 0.5;
          u.railDestX = civ.id;
          u.state = 'move';
        } else if (civ.cities.length > 1) {
          const farCity = civ.cities.find(
            (c) => Math.hypot(c.x + 0.5 - u.lastPayoutX!, c.y + 0.5 - u.lastPayoutY!) >= 3.0
          );
          if (farCity) {
            u.tx = farCity.x + 0.5;
            u.ty = farCity.y + 0.5;
            u.railDestX = civ.id;
            u.state = 'move';
          } else {
            u.stateTimer = 1.2;
          }
        } else if (
          civ.capital &&
          Math.hypot(civ.capital.x + 0.5 - u.lastPayoutX!, civ.capital.y + 0.5 - u.lastPayoutY!) >= 3.0
        ) {
          u.tx = civ.capital.x + 0.5;
          u.ty = civ.capital.y + 0.5;
          u.railDestX = civ.id;
          u.state = 'move';
        } else {
          const roadPost = findNearestTile(
            ctx.tiles,
            u.x,
            u.y,
            18,
            (t) =>
              t.ownerCivId === civ.id &&
              isPassableLand(t) &&
              Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) > 3.5 &&
              Math.hypot(t.x + 0.5 - u.lastPayoutX!, t.y + 0.5 - u.lastPayoutY!) >= 3.0
          );
          if (roadPost) {
            u.tx = roadPost.x + 0.5;
            u.ty = roadPost.y + 0.5;
            u.railDestX = civ.id;
            u.state = 'move';
          } else {
            u.stateTimer = 1.5;
          }
        }
      } else {
        const targetCivId = u.railDestX ?? tileAt(ctx.tiles, u.tx, u.ty)?.ownerCivId ?? null;
        if (targetCivId !== null && targetCivId !== civ.id && !areCivsNonHostile(ctx, civ.id, targetCivId)) {
          u.railDestX = undefined;
          u.state = 'idle';
          u.stateTimer = 1.0;
          return true;
        }
        if (moveUnit(ctx, u, dt, 3.0, 'land')) {
          const arrivedTile = tileAt(ctx.tiles, u.x, u.y);
          const arrivalOwner = arrivedTile?.ownerCivId ?? targetCivId;
          if (
            (arrivalOwner === null ||
              arrivalOwner === civ.id ||
              areCivsNonHostile(ctx, civ.id, arrivalOwner)) &&
            canAwardTripPayout(u)
          ) {
            const isPartnerOrOutpost =
              arrivedTile &&
              arrivedTile.ownerCivId !== null &&
              (arrivedTile.ownerCivId !== civ.id || Math.hypot(u.x - u.homeX, u.y - u.homeY) > 7);
            civ.gold += isPartnerOrOutpost ? 12 : 8;
            civ.knowledge += 1.6;
          }
          u.railDestX = undefined;
          u.state = 'idle';
          u.stateTimer = 0.8;
        }
      }
      return true;
    }

    if (u.role === 'boat') {
      initTripOrigin(u);
      // [feat-resource-deposits-fish-game] A player boat at a dock with a shoal in reach fishes; every other boat
      // (no shoal in reach, a rival, a captured dock, no dock nearby) runs the code below, unchanged.
      const fishDock = boatOriginDock(ctx, civ, u);
      if (fishDock && stepFishingBoat(ctx, u, civ, fishDock, dt)) return true;
      if (u.state === 'idle') {
        if (u.stateTimer > 0) return true;
        const waterSpot = findNearestTile(
          ctx.tiles,
          u.x,
          u.y,
          18,
          (t) =>
            isPassableWater(t) &&
            Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) >= 3.2 &&
            Math.hypot(t.x + 0.5 - u.x, t.y + 0.5 - u.y) < 14
        );
        if (waterSpot) {
          u.tx = waterSpot.x + 0.5;
          u.ty = waterSpot.y + 0.5;
          u.state = 'move';
        } else {
          u.stateTimer = 1.8;
        }
      } else if (moveUnit(ctx, u, dt, 2.2 + eraWeight(civ.era) * 0.45, 'water')) {
        if (u.state === 'move') {
          if (Math.hypot(u.tx - u.x, u.ty - u.y) <= 0.35) {
            u.lastPayoutX = u.x;
            u.lastPayoutY = u.y;
            const homeWater = findNearestTile(ctx.tiles, u.homeX, u.homeY, 3, (t) => isPassableWater(t));
            if (homeWater && Math.hypot(homeWater.x + 0.5 - u.x, homeWater.y + 0.5 - u.y) >= 3.0) {
              u.tx = homeWater.x + 0.5;
              u.ty = homeWater.y + 0.5;
              u.state = 'return';
              return true;
            }
          }
          u.state = 'idle';
          u.stateTimer = 1.0;
        } else {
          if (u.state === 'return' && canAwardTripPayout(u)) {
            civ.food += 6 + eraWeight(civ.era) * 2;
            civ.gold += 7 + eraWeight(civ.era) * 3;
            civ.knowledge += 1.5;
          }
          u.state = 'idle';
          u.stateTimer = 1.0;
        }
      }
      return true;
    }
    // [feat-resource-deposits-fish-game] The Hunting Lodge's hunter (the player's only). The trip is `stepHunter`.
    if (u.role === 'hunter') return stepHunter(ctx, u, civ, dt);
    return false;
  };
  const stepMilitaryUnit = (
    u: UnitAgent,
    civ: Civilization,
    relicMods: ReturnType<typeof getActiveRelicModifiers>,
    deityMods: DeityMods
  ): void => {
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

    const resolveTargetStructure = (maxR: number, coastalOnly = false): Tile | null => {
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
    };

    const tryAssaultHostileStructure = (
      attackRange: number,
      cd: number,
      structMult: number,
      moveSpd: number,
      fxColor: string,
      ranged: boolean,
      forceWhenIdle = false
    ): boolean => {
      if (holdingOrder) return false;
      if (!forceWhenIdle && stance !== 'assault' && u.orderType !== 'attack_tile') return false;
      const targetBldg = resolveTargetStructure(48, false);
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
          grantCombatXp(ctx, u, destroyed ? 32 : 14);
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
    };

    if (u.role === 'warship') {
      const { foe, dist: bestD } = findNearestFoe(ctx, u, holdingOrder ? 5.2 + HIGH_GROUND_MAX_DIFF : Math.max(14, assaultScan));
      if (foe) {
        if (bestD <= 5.0 + terrainRangeBonus(ctx, u, foe)) {
          if (u.cooldown <= 0) {
            u.cooldown = 1.2;
            const dealt = damageUnit(ctx, foe, Math.round((u.attack + (eraWeight(civ.era) - 1) * 7) * combatMult), citadelsByCiv, u);
            grantCombatXp(ctx, u, foe.hp <= 0 || isMythicBoss(foe.role) ? 35 : 15);
            spawnBattleEffect(ctx, {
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

      const hostileCoast = resolveTargetStructure(Math.max(14, assaultScan), true);
      if (hostileCoast) {
        const dc = Math.hypot(hostileCoast.x + 0.5 - u.x, hostileCoast.y + 0.5 - u.y);
        if (dc <= 5.0) {
          if (u.cooldown <= 0) {
            u.cooldown = 1.3;
            hurtStructureTile(ctx, hostileCoast, (u.attack * 1.5 * combatMult) / getFortHpMult(ctx, hostileCoast.ownerCivId));
            afterCombatStructureHit(ctx, hostileCoast, u); // [feat-war-economy] siege fires
            const destroyed = hostileCoast.hp <= 0;
            grantCombatXp(ctx, u, destroyed ? 32 : 14);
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
      return;
    }

    if (u.role === 'airship') {
      const { foe, dist: bestD } = findNearestFoe(ctx, u, holdingOrder ? 5.6 + HIGH_GROUND_MAX_DIFF : Math.max(13, assaultScan));
      if (foe) {
        if (bestD <= 5.5 + terrainRangeBonus(ctx, u, foe)) {
          if (u.cooldown <= 0) {
            u.cooldown = 1.05;
            const dealt = damageUnit(ctx, foe, Math.round((u.attack + (eraWeight(civ.era) - 1) * 7) * combatMult), citadelsByCiv, u);
            grantCombatXp(ctx, u, foe.hp <= 0 || isMythicBoss(foe.role) ? 35 : 15);
            spawnBattleEffect(ctx, {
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

      const targetBldg = resolveTargetStructure(Math.max(14, assaultScan), false);
      if (targetBldg) {
        const db = Math.hypot(targetBldg.x + 0.5 - u.x, targetBldg.y + 0.5 - u.y);
        if (db <= 5.5) {
          if (u.cooldown <= 0) {
            u.cooldown = 1.2;
            hurtStructureTile(ctx, targetBldg, (u.attack * 1.6 * combatMult) / getFortHpMult(ctx, targetBldg.ownerCivId));
            afterCombatStructureHit(ctx, targetBldg, u); // [feat-war-economy] siege fires
            const destroyed = targetBldg.hp <= 0;
            grantCombatXp(ctx, u, destroyed ? 32 : 14);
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
      return;
    }

    if (u.role === 'archer' || u.role === 'ranger') {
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
            grantCombatXp(ctx, u, foe.hp <= 0 || isMythicBoss(foe.role) ? 35 : 15);
            spawnArrowVolley(
              ctx,
              u,
              foe.x,
              foe.y,
              0.26,
              isRanger ? '#34d399' : civ.era >= 3 ? '#38bdf8' : '#fde047',
              { unitId: foe.id, hp: dealt }
            );
          }
        } else if (!holdingOrder) {
          u.tx = foe.x;
          u.ty = foe.y;
          moveUnit(ctx, u, dt, isRanger ? 3.5 : 2.95, 'land');
        }
      } else if (
        tryAssaultHostileStructure(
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
      return;
    }

    if (u.role === 'sapper') {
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

      if (tryAssaultHostileStructure(1.8, 1.2, 2.4, 3.2, '#f97316', false)) {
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
      } else if (!holdingOrder && !tryAssaultHostileStructure(1.8, 1.0, 1.35, 3.35, '#fde047', false)) {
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
      } else if (!holdingOrder && !tryAssaultHostileStructure(1.8, 1.0, 1.15, 4.2, '#fbbf24', false)) {
        moveToPatrolOrRally(ctx, u, civ, dt, 3.6, 4.0, 12, 1.5);
      }
      return;
    }

    if (u.role === 'siege') {
      const { foe, dist: bestD } = findNearestFoe(ctx, u, holdingOrder ? 5.6 + HIGH_GROUND_MAX_DIFF : Math.max(12, assaultScan));
      if (foe) {
        if (bestD <= 5.6 + terrainRangeBonus(ctx, u, foe)) {
          if (u.cooldown <= 0) {
            u.cooldown = 1.85;
            const dealt = damageUnit(ctx, foe, Math.round((u.attack + (eraWeight(civ.era) - 1) * 8) * combatMult), citadelsByCiv, u);
            grantCombatXp(ctx, u, foe.hp <= 0 || isMythicBoss(foe.role) ? 35 : 16);
            spawnBattleEffect(ctx, {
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
            spawnSiegeShockwave(ctx, foe.x, foe.y, '#fb923c', 0.42);
          }
        } else if (!holdingOrder) {
          u.tx = foe.x;
          u.ty = foe.y;
          moveUnit(ctx, u, dt, 1.85, 'land');
        }
        return;
      }

      const targetBldg = resolveTargetStructure(Math.max(16, assaultScan), false);
      if (targetBldg) {
        const db = Math.hypot(targetBldg.x + 0.5 - u.x, targetBldg.y + 0.5 - u.y);
        if (db <= 5.6) {
          if (u.cooldown <= 0) {
            u.cooldown = 1.85;
            const wallMult = targetBldg.structure === 'wall' || targetBldg.structure === 'gate' ? 2.6 : 2.2;
            hurtStructureTile(ctx, targetBldg, (u.attack * wallMult * combatMult) / getFortHpMult(ctx, targetBldg.ownerCivId));
            afterCombatStructureHit(ctx, targetBldg, u); // [feat-war-economy] siege fires
            const destroyed = targetBldg.hp <= 0;
            grantCombatXp(ctx, u, destroyed ? 35 : 16);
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
      return;
    }

    if (u.role === 'mage') {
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
            grantCombatXp(ctx, u, foe.hp <= 0 || isMythicBoss(foe.role) ? 35 : 15);
            spawnBattleEffect(ctx, {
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
      } else if (tryAssaultHostileStructure(4.6, 1.2, 1.05, 2.65, '#c084fc', true)) {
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
      } else if (!holdingOrder && !tryAssaultHostileStructure(1.6, 1.1, 1.05, 3.0, '#f87171', false)) {
        moveToPatrolOrRally(ctx, u, civ, dt, 2.3, 2.9, 10, 1.4);
      }
    }
  };
  for (const u of ctx.units) stepUnit(u);

  // 3. Collect Dead Units, Award Boss Bounties & Drop Champion War Relics!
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
