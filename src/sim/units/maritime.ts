import { findShortestGridPath } from '../citySystems.ts';
import { eraWeight, getMultiTileSize } from '../constants.ts';
import {
  collectCruiseBerthCandidates,
  findCargoShipTargets,
  findCruiseShipTargets,
  isNavigableWater,
} from '../maritime.ts';
import { findWaterTaxiNetwork, isWaterTaxiNavigable } from '../canalsAndFlood.ts';
import { hasRefinedFuelSupply } from '../businessEcosystem.ts';
import { getDeityModifiers } from '../pantheon.ts';
import {
  FISH_MIN_CATCH,
  boatOriginDock,
  findShoalFor,
  fishStock,
  isFishShoal,
  takeCatch,
  waterLineClear,
} from '../fishing.ts';
import { noteFoodLanded } from '../foodSources.ts';
import {
  type Civilization,
  type Coord,
  MAP_SIZE,
  type Tile,
  type UnitAgent,
  type WorldContext,
} from '../../types.ts';
import {
  CALM_SIM_PACE,
  type DeityMods,
  areCivsNonHostile,
  canAwardTripPayout,
  creditUnitGold,
  findNearestTile,
  inBounds,
  initTripOrigin,
  isPassableWater,
  moveUnit,
  tileAt,
} from './shared.ts';

/** Seconds an idle cargo ship with no reachable trade target waits before searching again. */
export const CARGO_SHIP_RETRY_S = 2.0;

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
    creditUnitGold(civ, 7 + eraWeight(civ.era) * 3);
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

export function stepBoatUnit(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
  initTripOrigin(u);
  // [feat-resource-deposits-fish-game] A player boat at a dock with a shoal in reach fishes; every other boat
  // (no shoal in reach, a rival, a captured dock, no dock nearby) runs the code below, unchanged.
  const fishDock = boatOriginDock(ctx, civ, u);
  if (fishDock && stepFishingBoat(ctx, u, civ, fishDock, dt)) return;
  if (u.state === 'idle') {
    if (u.stateTimer > 0) return;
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
          return;
        }
      }
      u.state = 'idle';
      u.stateTimer = 1.0;
    } else {
      if (u.state === 'return' && canAwardTripPayout(u)) {
        civ.food += 6 + eraWeight(civ.era) * 2;
        creditUnitGold(civ, 7 + eraWeight(civ.era) * 3);
        civ.knowledge += 1.5;
      }
      u.state = 'idle';
      u.stateTimer = 1.0;
    }
  }
}

export function stepFerryUnit(
  ctx: WorldContext,
  u: UnitAgent,
  civ: Civilization,
  deityMods: DeityMods,
  dt: number
): void {
  const homeTile = ctx.tiles[u.homeY]?.[u.homeX];
  if (!homeTile || (homeTile.structure !== 'ferry_terminal' && homeTile.structure !== 'ferry_transit_hub' && homeTile.structure !== 'dock')) {
    u.hp = 0;
    return;
  }
  if (u.railDestX !== undefined && u.railDestY !== undefined) {
    const destTile = ctx.tiles[u.railDestY]?.[u.railDestX];
    if (!destTile || (destTile.structure !== 'ferry_terminal' && destTile.structure !== 'ferry_transit_hub' && destTile.structure !== 'dock')) {
      u.hp = 0;
      return;
    }
    if (destTile.ownerCivId !== null && !areCivsNonHostile(ctx, civ.id, destTile.ownerCivId)) {
      u.hp = 0;
      return;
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
      return;
    }
  } else if (u.railDestX !== undefined && u.railDestY !== undefined) {
    u.hp = 0;
    return;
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
          creditUnitGold(civ, 0.6);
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
          creditUnitGold(civ, 0.6);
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
    if (u.state === 'idle' && u.stateTimer > 0) return;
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
      } else {
        u.state = 'idle';
        u.stateTimer = 2.0;
      }
    } else if (moveUnit(ctx, u, dt, speed, 'water')) {
      u.state = 'idle';
      u.stateTimer = 1.5;
    }
  }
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

export function stepCargoShipUnit(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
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
          pt.structure === 'ferry_terminal' ||
          pt.structure === 'ferry_transit_hub')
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
      creditUnitGold(civ, (3 + eraWeight(civ.era)) * cargoBonus);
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

export function stepWaterTaxiUnit(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
  const homeTile = ctx.tiles[u.homeY]?.[u.homeX];
  if (
    !homeTile ||
    homeTile.ownerCivId !== civ.id ||
    (homeTile.structure !== 'water_taxi_stop' &&
      homeTile.structure !== 'ferry_terminal' &&
      homeTile.structure !== 'ferry_transit_hub' &&
      homeTile.structure !== 'quay')
  ) {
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
      creditUnitGold(civ, 0.45);
    } else {
      u.cachedPathIdx = idx;
    }
  } else if (d > 0.001) {
    u.x += (dx / d) * step;
    u.y += (dy / d) * step;
  }
}

export function stepCruiseShipUnit(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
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
          pt.structure === 'ferry_transit_hub' ||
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
      creditUnitGold(civ, 6 + eraWeight(civ.era) * 2);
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
