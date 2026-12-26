import { noteFoodLanded } from '../foodSources.ts';
import {
  HUNTER_SPEED,
  HUNTER_UNREACHABLE_MEMORY_S,
  HUNT_GET_AWAY_RANGE,
  HUNT_HOME_RANGE,
  HUNT_LOOK_EVERY_S,
  HUNT_REST_S,
  HUNT_STRIKE_RANGE,
  HUNT_TRIP_LIMIT_S,
  HUNT_WORK_S,
  advanceHunterMemoryClock,
  clearHunterMemory,
  huntFoodFor,
  isHunterTargetRememberedUnreachable,
  markHunterTargetUnreachable,
  nearestDeer,
} from '../hunting.ts';
import { type Civilization, MAP_SIZE, type UnitAgent, type WorldContext } from '../../types.ts';
import { isPassableLand, moveUnit, tileAt } from './shared.ts';

export {
  HUNTER_UNREACHABLE_MEMORY_S,
  clearHunterMemory,
  isHunterTargetRememberedUnreachable,
  markHunterTargetUnreachable,
};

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

/**
 * Checks whether `u` can walk directly to `deer`, consulting and updating deterministic unreachable-river memory so
 * hunters skip previously blocked across-river deer immediately instead of oscillating on the riverbank.
 */
function canHunterReachDeer(ctx: WorldContext, u: UnitAgent, deer: UnitAgent): boolean {
  const tx = Math.floor(deer.x);
  const ty = Math.floor(deer.y);
  if (isHunterTargetRememberedUnreachable(ctx, u.id, deer.id, tx, ty)) return false;
  if (!landLineClear(ctx, u.x, u.y, deer.x, deer.y)) {
    markHunterTargetUnreachable(ctx, u.id, deer.id, tx, ty, HUNTER_UNREACHABLE_MEMORY_S);
    return false;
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

/** A hunter with no lodge to work from (pulled down, captured, or civ defeated): it is one of the civ's villagers now. */
function hunterRetires(ctx: WorldContext, u: UnitAgent, civ: Civilization): void {
  clearHunterMemory(ctx, u.id);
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

export function stepWildlifeUnit(ctx: WorldContext, u: UnitAgent, dt: number): void {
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
  advanceHunterMemoryClock(ctx, dt, u.id);
  const lodge = tileAt(ctx.tiles, u.homeX + 0.5, u.homeY + 0.5);
  if (
    !civ.isAlive ||
    !lodge ||
    lodge.structure !== 'hunting_lodge' ||
    lodge.buildProgress < 100 ||
    lodge.ownerCivId !== civ.id
  ) {
    hunterRetires(ctx, u, civ);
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
    const deer = nearestDeer(ctx, u.homeX, u.homeY, u.x, u.y, (d) => canHunterReachDeer(ctx, u, d));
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
      const next = nearestDeer(ctx, u.homeX, u.homeY, u.x, u.y, (d) => canHunterReachDeer(ctx, u, d));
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
      u.carryAmount = huntFoodFor(civ.era, ctx.season);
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
    // Remember this deer & target tile as unreachable and immediately switch to an alternate reachable deer on our bank.
    if (moveUnit(ctx, u, dt, HUNTER_SPEED, 'land') && Math.hypot(deer.x - u.x, deer.y - u.y) > HUNT_STRIKE_RANGE) {
      markHunterTargetUnreachable(ctx, u.id, deer.id, Math.floor(deer.x), Math.floor(deer.y), HUNTER_UNREACHABLE_MEMORY_S);
      const alt = nearestDeer(ctx, u.homeX, u.homeY, u.x, u.y, (d) => canHunterReachDeer(ctx, u, d));
      if (alt) {
        u.huntTargetId = alt.id;
        u.tx = alt.x;
        u.ty = alt.y;
        u.state = 'move';
      } else {
        hunterDropsTrip(u, hx, hy);
      }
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
