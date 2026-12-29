import { findShortestGridPath, isRailTile } from '../citySystems.ts';
import { isElRailDeck } from '../elRailRamps.ts';
import { RAIL_GROUND, type RailPath, findRailRoute, visitRailNetwork } from '../railRouting.ts';
import { eraWeight, getEffectiveRoadStyle, isMultiTilePrimary, isViaductStation } from '../constants.ts';
import { isTileHeavyTrafficBanned } from '../districts.ts';
import { landfillFillBucket } from '../utilities/waste.ts';
import { isRoadPassable } from '../maritime.ts';
import { recordFreightDeliveryProfit } from '../exportContracts.ts';
import { hasRefinedFuelSupply } from '../businessEcosystem.ts';
import { cemeteryLotCapacity, hasDeathcareRoadAccess, isHearseHome } from '../deathcare.ts';
import { isNightlifeVenue } from '../nightlife.ts';
import { advanceResponse, distanceToFootprint, isHeld } from '../incidents.ts';
import { stepParadeFloat } from '../spectacles.ts';
// [feat-budget-emergency]
import { responderDriveMult } from '../emergencyResponse.ts';
// [/feat-budget-emergency]
import { type StreetGoal, clearStreetRoute, driveAlongStreets, isWaitingForBridge } from '../responderPath.ts'; // [review-fix]
import {
  type Civilization,
  MAP_SIZE,
  type StructureType,
  type Tile,
  type TransitLine,
  type UnitAgent,
  type WorldContext,
} from '../../types.ts';
import { heldAtBridge } from './drawbridges.ts';
import {
  CALM_SIM_PACE,
  CALM_SIM_ROLES,
  type DeityMods,
  SCAN_HAZARD,
  SCAN_STRUCTURE,
  areCivsNonHostile,
  canAwardTripPayout,
  creditUnitGold,
  findNearestTile,
  initTripOrigin,
  isPassableLand,
  moveUnit,
  throttledScan,
  tileAt,
} from './shared.ts';
import {
  stepBoatUnit,
  stepCargoShipUnit,
  stepCruiseShipUnit,
  stepFerryUnit,
  stepWaterTaxiUnit,
} from './maritime.ts';
import { stepHunter } from './wildlifeHunters.ts';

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
      creditUnitGold(civ, stopGold);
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
      creditUnitGold(civ, stopGold);
      ctx.spawnEffect({
        type: 'spark',
        x: u.x,
        y: u.y,
        timer: 0.45,
        maxTimer: 0.45,
        color: sparkColor,
      });
    } else if (isStop) {
      creditUnitGold(civ, u.role === 'tour_bus' ? stopGold : stopGold * 0.35);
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
    const sx = Math.floor(u.x);
    const sy = Math.floor(u.y);
    const dxGoal = destX!;
    const dyGoal = destY!;
    const passableAvoidingBan = (px: number, py: number): boolean => {
      const pt = ctx.tiles[py]?.[px];
      if (!isRoadPassable(pt)) return false;
      if ((px === sx && py === sy) || (px === dxGoal && py === dyGoal)) return true;
      if (!pt || !isTileHeavyTrafficBanned(ctx.tiles, ctx.districts, pt)) return true;
      const rs = getEffectiveRoadStyle(pt);
      return rs === 'highway' || rs === 'highway_elevated';
    };
    // Prefer detouring around heavy-traffic-banned streets; fall back only if no bypass exists for a local delivery.
    const path =
      findShortestGridPath({ x: sx, y: sy }, { x: dxGoal, y: dyGoal }, passableAvoidingBan, 140) ??
      findShortestGridPath(
        { x: sx, y: sy },
        { x: dxGoal, y: dyGoal },
        (px, py) => isRoadPassable(ctx.tiles[py]?.[px]),
        140
      );
    if (!path || path.length < 1) {
      u.stateTimer = 2.0;
      return;
    }
    u.cachedPath = path;
    u.cachedPathIdx = path.length >= 2 && path[0].x === sx && path[0].y === sy ? 1 : 0;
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
        // A city delivery only earns. Export orders are filled by the port's own shipping (exportContracts.ts).
        recordFreightDeliveryProfit(civ, chain, val, 1);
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
        creditUnitGold(civ, 1.0);
      } else if (homeSt === 'incinerator') {
        creditUnitGold(civ, 0.9);
      } else if (homeSt === 'landfill') {
        creditUnitGold(civ, 0.3);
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
        64,
        (t) => t.ownerCivId === civ.id && (t.wasteLoad ?? 0) >= 15
      ) ??
      findNearestTile(
        ctx.tiles,
        u.homeX + 0.5,
        u.homeY + 0.5,
        44,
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
        24,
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
    creditUnitGold(civ, 0.9);
  } else if (plantStructure === 'incinerator') {
    creditUnitGold(civ, 0.8);
  } else {
    creditUnitGold(civ, 0.25);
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
            72,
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
        64,
        (t) => t.ownerCivId === civ.id && (t.wasteLoad ?? 0) >= 15
      ) ??
      findNearestTile(
        ctx.tiles,
        u.homeX + 0.5,
        u.homeY + 0.5,
        52,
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
      24,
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

function stepTransitRoadVehicle(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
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
    return;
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
    creditUnitGold(civ, u.role === 'tour_bus' ? 0.55 : 0.35);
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
}

function stepTrainUnit(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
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
    return;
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
      return;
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
    const isRegionalEdge = Boolean(u.lineId?.startsWith('regional_edge:'));
    const homeStation = stations.find((s) => s.x === u.homeX && s.y === u.homeY);
    if (isRegionalEdge && stations.length > 0 && (curX === u.homeX && curY === u.homeY)) {
      const target = stations[0];
      destX = target.x;
      destY = target.y;
    } else if (isRegionalEdge && (curX !== u.homeX || curY !== u.homeY) && reachable[u.homeY * MAP_SIZE + u.homeX]) {
      destX = u.homeX;
      destY = u.homeY;
    } else if (stations.length > 0) {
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
        creditUnitGold(civ, 0.9);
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
}

function stepParadeFloatUnit(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
  if (stepParadeFloat(ctx, u, dt)) return; // a float of a parade event follows its route (sim/spectacles.ts)
  if ((civ.festivalTimer ?? 0) <= 0) {
    u.hp = 0;
    return;
  }
  if (u.state === 'idle' && u.stateTimer > 0) return;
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
    } else {
      u.state = 'idle';
      u.stateTimer = 2.0;
    }
  } else if (moveUnit(ctx, u, dt, 2.3, 'land')) {
    creditUnitGold(civ, 0.25);
    ctx.spawnEffect({
      type: 'faith_mote',
      x: u.x,
      y: u.y,
      timer: 0.65,
      maxTimer: 0.65,
      color: '#fde047',
    });
    u.state = 'idle';
    u.stateTimer = 1.5;
  }
}

function stepFireEngineUnit(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
  if (stepEmergencyResponder(ctx, u, dt)) return;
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
}

function stepMedicCartUnit(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
  // [feat-budget-emergency] the Ambulance answers medical calls and stands by at serious fires first
  if (stepEmergencyResponder(ctx, u, dt)) return;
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
}

function stepHearseUnit(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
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
      return;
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
}

function stepDeliveryVanUnit(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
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
        creditUnitGold(civ, 1.2);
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
}

function stepTraderUnit(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): void {
  initTripOrigin(u);
  if (u.state === 'idle') {
    if (u.stateTimer > 0) return;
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
          t.structure === 'ferry_terminal' ||
          t.structure === 'ferry_transit_hub') &&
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
      return;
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
        creditUnitGold(civ, isPartnerOrOutpost ? 12 : 8);
        civ.knowledge += 1.6;
      }
      u.railDestX = undefined;
      u.state = 'idle';
      u.stateTimer = 0.8;
    }
  }
}

export function stepServiceVehicles(
  ctx: WorldContext,
  u: UnitAgent,
  civ: Civilization,
  deityMods: DeityMods,
  dt: number
): boolean {
  if (u.role === 'bus' || u.role === 'tram' || u.role === 'tour_bus') {
    stepTransitRoadVehicle(ctx, u, civ, dt);
    return true;
  }

  if (u.role === 'train' || u.role === 'freight_train') {
    stepTrainUnit(ctx, u, civ, dt);
    return true;
  }

  // Passenger and freight vessels stopped short of a rising drawbridge (gunboats hold in moveUnit and can still fire)
  if (heldAtBridge.has(u) && (u.role === 'ferry' || u.role === 'cargo_ship' || u.role === 'cruise_ship' || u.role === 'water_taxi')) return true;

  if (u.role === 'ferry') {
    stepFerryUnit(ctx, u, civ, deityMods, dt);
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
    stepParadeFloatUnit(ctx, u, civ, dt);
    return true;
  }

  if (u.role === 'police_car') {
    if (stepEmergencyResponder(ctx, u, dt)) return true;
    patrolPoliceCar(ctx, u, civ, dt);
    return true;
  }

  if (u.role === 'fire_engine') {
    stepFireEngineUnit(ctx, u, civ, dt);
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
    stepMedicCartUnit(ctx, u, civ, dt);
    return true;
  }

  if (u.role === 'hearse') {
    stepHearseUnit(ctx, u, civ, dt);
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
    stepDeliveryVanUnit(ctx, u, civ, dt);
    return true;
  }

  if (u.role === 'trader') {
    stepTraderUnit(ctx, u, civ, dt);
    return true;
  }

  if (u.role === 'boat') {
    stepBoatUnit(ctx, u, civ, dt);
    return true;
  }

  // [feat-resource-deposits-fish-game] The Hunting Lodge's hunter (the player's only). The trip is `stepHunter`.
  if (u.role === 'hunter') return stepHunter(ctx, u, civ, dt);
  return false;
}
