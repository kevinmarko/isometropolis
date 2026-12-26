import {
  ROAD_STYLE_DEFS,
  getEffectiveRoadStyle,
  isCombatUnitRole,
  isMunicipalVehicleRole,
} from '../constants.ts';
import { isTransitPriority } from '../roadSpec.ts';
import { isNavigableWater, isRoadPassable } from '../maritime.ts';
import { unitsWaitingAtBridge } from '../../render3d/dynamic/drawbridgeState.ts';
import { getDeityModifiers } from '../pantheon.ts';
import { isNonHostileRelation } from '../regional.ts';
import { getSeasonalModifiers } from '../seasons.ts';
import type { StructureCensus } from '../structureCensus.ts';
import { terrainSpeedMult } from '../war/terrainMovement.ts';
import {
  findNearestWallBreach,
  findNextRampartStep,
  getActiveRelicModifiers,
  isRampartCapableRole,
  isRampartStructure,
} from '../warfare.ts';
import {
  type Civilization,
  MAP_SIZE,
  type MilitaryStance,
  type Tile,
  type UnitAgent,
  type UnitRole,
  type WorldContext,
} from '../../types.ts';
import { heldAtBridge, isWorthWaitingFor } from './drawbridges.ts';

export type DeityMods = ReturnType<typeof getDeityModifiers>;
export type RelicMods = ReturnType<typeof getActiveRelicModifiers>;
export type SeasonMods = ReturnType<typeof getSeasonalModifiers>;

export interface AuraStructures {
  forgedCivs: Set<number>;
  granariesByCiv: Map<number, Tile[]>;
  hospitalsByCiv: Map<number, Tile[]>;
  barracksByCiv: Map<number, Tile[]>;
  citadelsByCiv: Map<number, Tile[]>;
  seaFortsByCiv: Map<number, Tile[]>;
}

export interface UnitFrameContext extends AuraStructures {
  dt: number;
  seasonMods: SeasonMods;
  paladinsByCiv: Map<number, UnitAgent[]>;
}

export function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

export function tileAt(tiles: Tile[][], fx: number, fy: number): Tile | null {
  const tx = Math.floor(fx);
  const ty = Math.floor(fy);
  if (!inBounds(tx, ty)) return null;
  return tiles[ty][tx];
}

export function isPassableLand(t: Tile | null): boolean {
  if (!t) return false;
  if (t.terrain === 'lava' || t.structure === 'canal') return false;
  if (t.structure === 'drawbridge' && t.drawbridgeOpen) return false;
  if (t.elevation === 0 && !isRoadPassable(t) && t.structure !== 'sea_fort') return false;
  if (t.elevation >= 3 && !isRoadPassable(t) && !t.isTunnel && !t.tunnelTube) return false;
  return true;
}

export function isPassableWater(t: Tile | null): boolean {
  return isNavigableWater(t);
}

export function areCivsNonHostile(ctx: WorldContext, civA: number | null, civB: number | null): boolean {
  if (civA === null || civB === null) return false;
  if (civA === civB) return true;
  const a = ctx.getCiv(civA);
  const b = ctx.getCiv(civB);
  if (!a || !b || !a.isAlive || !b.isAlive) return false;
  return isNonHostileRelation(a.relations[civB]) && isNonHostileRelation(b.relations[civA]);
}

export function getFortHpMult(ctx: WorldContext, ownerCivId: number | null): number {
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

export function isMythicBoss(role: UnitAgent['role']): boolean {
  return role === 'dragon' || role === 'behemoth' || role === 'kraken';
}

/** Adds recurring boat, bus, or truck trip/fare/cargo gold to `civ.gold` and the current tick's ledger accumulator. */
export function creditUnitGold(civ: Civilization, amount: number): void {
  if (!(amount > 0)) return;
  civ.gold += amount;
  civ.unitGoldAccum = (civ.unitGoldAccum ?? 0) + amount;
}

export function isHostilePair(ctx: WorldContext, civA: number | null, civB: number | null): boolean {
  if (civA === null || civB === null || civA === civB) return false;
  const a = ctx.getCiv(civA);
  const b = ctx.getCiv(civB);
  if (!a || !b || !a.isAlive || !b.isAlive) return false;
  return a.relations[civB] === 'war' || b.relations[civA] === 'war';
}

export function isBlockedByWall(ctx: WorldContext, u: UnitAgent, t: Tile | null): boolean {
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

/** Roles that walk on land and feel forest and slopes (vehicles, civilians and water or air units do not). */
export const TERRAIN_SLOWED_ROLES: ReadonlySet<UnitRole> = new Set<UnitRole>([
  'soldier', 'archer', 'ranger', 'cavalry', 'sapper', 'siege', 'mage', 'paladin',
]);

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

export const CALM_SIM_PACE = 0.34;
export const CALM_SIM_ROLES: ReadonlySet<UnitRole> = new Set<UnitRole>([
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

export function moveUnit(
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

export function findNearestTile(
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

export function findDropoff(ctx: WorldContext, civ: Civilization, ox: number, oy: number): { x: number; y: number } {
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

export function initTripOrigin(u: UnitAgent): void {
  if (u.lastPayoutX === undefined || u.lastPayoutY === undefined) {
    u.lastPayoutX = u.x;
    u.lastPayoutY = u.y;
  }
}

export function canAwardTripPayout(u: UnitAgent, stance?: MilitaryStance): boolean {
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
export const SCAN_FOE = 0;
export const SCAN_STRUCTURE = 1;
export const SCAN_COAST = 2;
export const SCAN_HAZARD = 3;
export const SCAN_BLUEPRINT = 4;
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
export function advanceScanClock(dt: number): void {
  scanClock += dt;
}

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

export function noteBlueprintSignals(ctx: WorldContext): void {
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
export function findBuilderBlueprint(ctx: WorldContext, civ: Civilization, u: UnitAgent): Tile | null {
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

function scanEpochFor(kind: number): number {
  return kind === SCAN_BLUEPRINT ? blueprintEpoch : scanEpoch;
}

export function scanHeld(u: UnitAgent, kind: number, radius: number): boolean {
  const rec = scanMissByUnit.get(u);
  if (rec === undefined) return false;
  const i = kind * SCAN_SLOTS;
  return scanClock < rec[i] && radius <= rec[i + 1] && rec[i + 2] === scanEpochFor(kind);
}

export function noteScanMiss(u: UnitAgent, kind: number, radius: number): void {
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
export function throttledScan<T>(u: UnitAgent, kind: number, radius: number, scan: () => T | null): T | null {
  if (scanHeld(u, kind, radius)) return null;
  const hit = scan();
  if (hit === null) noteScanMiss(u, kind, radius);
  return hit;
}

/** Completed War Forges, Granaries, Hospitals, Barracks, Citadels and Sea Forts per civ, from the census tiles. */
export function collectAuraStructures(census: StructureCensus): AuraStructures {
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

/**
 * Living paladins by civ for the Paladin Valor aura, rebuilt each frame into the same Map and arrays (the frame used to
 * allocate a Map and one array per civ with a paladin). A civ without a paladin has no entry or an empty array, which
 * `hasOtherPaladinNear` treats alike. The arrays keep references to units until the next frame rebuilds them.
 */
const paladinIndex = new Map<number, UnitAgent[]>();
export function rebuildPaladinIndex(units: UnitAgent[]): Map<number, UnitAgent[]> {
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
export function hasOtherPaladinNear(pals: UnitAgent[] | undefined, u: UnitAgent): boolean {
  if (pals === undefined) return false;
  for (let i = 0; i < pals.length; i++) {
    const p = pals[i];
    if (p.id !== u.id && Math.hypot(p.x - u.x, p.y - u.y) <= 3.8) return true;
  }
  return false;
}

/** True when any of `tiles` (a structure's top-left tile; its centre is +0.5) is within `r` of (x, y). */
export function anyTileWithin(tiles: Tile[] | undefined, x: number, y: number, r: number): boolean {
  if (tiles === undefined) return false;
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    if (Math.hypot(t.x + 0.5 - x, t.y + 0.5 - y) <= r) return true;
  }
  return false;
}

/** True when this civ is at war with anyone (what `Object.values(relations).includes('war')` answered, no array). */
export function hasWarRelation(relations: Record<number, string>): boolean {
  for (const k in relations) if (relations[k] === 'war') return true;
  return false;
}
