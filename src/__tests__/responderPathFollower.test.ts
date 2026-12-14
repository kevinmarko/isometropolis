// [review-fix] P: emergency responders follow a planned street route (sim/responderPath.ts) instead of the greedy mover.
import { afterAll, describe, expect, it } from 'vitest';
import { STRUCTURE_DEFS, getStructureDensityTier, getStructureZoneCategory } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  HAZARD_CFG,
  UNREACHABLE_COOLDOWN_SEC,
  distanceToFootprint,
  isOnGiveUpCooldown,
  resetIncidentRuntime,
  startIncident,
} from '../sim/incidents.ts';
import { BRIDGE_WAIT_MAX_SEC, isWaitingForBridge, planStreetRoute } from '../sim/responderPath.ts';
import { MAP_SIZE, type CityIncident, type IncidentKind, type StructureType, type UnitAgent } from '../types.ts';

const HAZARDS_WERE_ON = HAZARD_CFG.enabled;
afterAll(() => {
  HAZARD_CFG.enabled = HAZARDS_WERE_ON;
});

function place(world: WorldState, civId: number, x: number, y: number, st: StructureType): void {
  const def = STRUCTURE_DEFS[st];
  const t = world.tiles[y][x];
  t.ownerCivId = civId;
  t.elevation = 1;
  t.terrain = 'grass';
  t.structure = st;
  t.structureEra = 3;
  t.level = 2;
  t.zone = getStructureZoneCategory(st);
  t.zoneDensity = getStructureDensityTier(st);
  t.maxHp = def.maxHp;
  t.hp = def.maxHp;
  t.buildProgress = 100;
  t.powered = true;
  t.watered = true;
  t.roadConnected = true;
  t.crimeRisk = 0;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
}

function water(world: WorldState, x: number, y: number): void {
  const w = world.tiles[y][x];
  w.terrain = 'water';
  w.elevation = 0;
  w.structure = 'none';
}

/**
 * Two streets split by a water channel. The stations sit on the north street (y = 70, x 52..100) at its west end; the
 * calls are on the far side of the south street (y = 76), far to the east. The only link is the street at x = 52, and a
 * one-tile jetty at (90, 71) pokes into the channel: the dead end a greedy mover parks at.
 */
function makeChannelTown(opts: { link?: boolean } = {}): { world: WorldState; civId: number } {
  const world = new WorldState('living_pantheon', 2026);
  const civ = world.getChosenCiv();
  civ.era = 3;
  civ.population = 500;
  civ.gold = 5000;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      if (t.ownerCivId === civ.id) {
        t.structure = 'none';
        t.zone = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      }
    }
  }
  world.units = [];
  world.incidents = [];
  for (let y = 62; y <= 84; y++) {
    for (let x = 46; x <= 104; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.buildProgress = 100;
      t.onFire = 0;
    }
  }
  for (let x = 53; x <= 102; x++) for (let y = 71; y <= 75; y++) water(world, x, y);
  for (let x = 52; x <= 100; x++) place(world, civ.id, x, 70, 'road');
  for (let x = 52; x <= 100; x++) place(world, civ.id, x, 76, 'road');
  if (opts.link !== false) {
    for (let y = 71; y <= 75; y++) place(world, civ.id, 52, y, 'road');
  } else {
    // No link: the south bank is an island (water on its west side too).
    for (let y = 71; y <= 84; y++) for (let x = 46; x <= 52; x++) water(world, x, y);
    for (let x = 46; x <= 104; x++) for (let y = 82; y <= 84; y++) water(world, x, y);
    for (let y = 76; y <= 81; y++) for (let x = 101; x <= 104; x++) water(world, x, y);
  }
  place(world, civ.id, 90, 71, 'road'); // the jetty (dead end)
  place(world, civ.id, 56, 69, 'fire_station');
  place(world, civ.id, 58, 69, 'police_station');
  place(world, civ.id, 60, 69, 'hospital');
  place(world, civ.id, 62, 69, 'substation');
  place(world, civ.id, 92, 77, 'house');
  place(world, civ.id, 94, 77, 'market');
  HAZARD_CFG.enabled = false;
  resetIncidentRuntime(world);
  return { world, civId: civ.id };
}

const CASES: { role: UnitAgent['role']; kind: IncidentKind; at: [number, number] }[] = [
  { role: 'fire_engine', kind: 'fire', at: [94, 77] },
  { role: 'police_car', kind: 'crime', at: [94, 77] },
  { role: 'medic_cart', kind: 'medical', at: [92, 77] },
  { role: 'repair_crew', kind: 'blackout', at: [94, 77] },
];

interface Drive {
  onSceneSec: number | null;
  minX: number;
  onWater: boolean;
  distAtArrival: number;
  responder: UnitAgent | undefined;
}

function driveTo(world: WorldState, inc: CityIncident, maxSec: number, step = 0.05): Drive {
  let t = 0;
  let minX = Infinity;
  let onWater = false;
  let responder: UnitAgent | undefined;
  while (t < maxSec) {
    world.stepRealtime(step);
    t += step;
    const u = inc.responderId !== undefined ? world.units.find((o) => o.id === inc.responderId) : undefined;
    if (u) {
      responder = u;
      minX = Math.min(minX, u.x);
      const under = world.tiles[Math.floor(u.y)]?.[Math.floor(u.x)];
      if (under && under.elevation === 0 && under.structure !== 'road') onWater = true;
    }
    if (inc.phase === 'on_scene' || inc.phase === 'resolved') {
      const d = responder ? distanceToFootprint(inc, responder.x, responder.y) : Infinity;
      return { onSceneSec: t, minX, onWater, distAtArrival: d, responder };
    }
  }
  return { onSceneSec: null, minX, onWater, distAtArrival: Infinity, responder };
}

describe('responders drive a planned street route', () => {
  for (const c of CASES) {
    it(`a ${c.role} reaches a ${c.kind} call that is only reachable the long way round`, () => {
      const { world } = makeChannelTown();
      const inc = startIncident(world, c.kind, world.tiles[c.at[1]][c.at[0]], 1, { quiet: true })!;
      expect(inc).toBeTruthy();
      const r = driveTo(world, inc, 40);
      // The detour is about 85 street tiles; at siren speed that is well under 25 s (the greedy mover never arrives).
      expect(r.onSceneSec).not.toBeNull();
      expect(r.onSceneSec!).toBeLessThan(25);
      expect(r.responder?.role).toBe(c.role);
      expect(r.minX).toBeLessThan(53.5); // it took the link street at x = 52
      expect(r.onWater).toBe(false);
      // On scene is decided against the building, never a waypoint.
      expect(r.distAtArrival).toBeLessThanOrEqual(1.7);
    });
  }

  it('an unreachable call releases the responder (no endless loop) and the dispatcher keeps trying', () => {
    const { world } = makeChannelTown({ link: false });
    const inc = startIncident(world, 'medical', world.tiles[77][92], 1, { quiet: true })!;
    let releases = 0;
    let had = false;
    const t0 = Date.now();
    for (let t = 0; t < 30; t += 0.05) {
      world.stepRealtime(0.05);
      if (inc.responderId !== undefined) had = true;
      else if (had) {
        releases++;
        had = false;
      }
    }
    expect(inc.phase).toBe('active');
    expect(releases).toBeGreaterThanOrEqual(1);
    // Each try drives straight for a while before it gives up: a handful of releases in 30 s, not one per frame.
    expect(releases).toBeLessThanOrEqual(12);
    expect(Date.now() - t0).toBeLessThan(20000);
    expect(world.units.filter((u) => u.role === 'medic_cart').length).toBeLessThanOrEqual(2);
  });

  it('a responder drives home along the streets after the job', () => {
    const { world } = makeChannelTown();
    const inc = startIncident(world, 'medical', world.tiles[77][92], 1, { quiet: true })!;
    const r = driveTo(world, inc, 40);
    expect(r.onSceneSec).not.toBeNull();
    const u = r.responder!;
    let t = 0;
    while (inc.phase !== 'resolved' && t < 30) {
      world.stepRealtime(0.05);
      t += 0.05;
    }
    expect(inc.phase).toBe('resolved');
    expect(u.state).toBe('return');
    let minX = Infinity;
    let onWater = false;
    let home = -1;
    for (t = 0; t < 40; t += 0.05) {
      world.stepRealtime(0.05);
      minX = Math.min(minX, u.x);
      const under = world.tiles[Math.floor(u.y)]?.[Math.floor(u.x)];
      if (under && under.elevation === 0 && under.structure !== 'road') onWater = true;
      if (u.state === 'idle' && Math.hypot(u.x - (u.homeX + 0.5), u.y - (u.homeY + 0.5)) < 0.5) {
        home = t;
        break;
      }
    }
    expect(home).toBeGreaterThan(0);
    expect(home).toBeLessThan(35);
    expect(minX).toBeLessThan(53.5);
    expect(onWater).toBe(false);
  });
});

describe('planStreetRoute', () => {
  it('enters at the street that is cheapest overall and returns null without a connection', () => {
    const { world } = makeChannelTown();
    const goal = { x: 92, y: 77, w: 1, h: 1, range: 1.55 };
    const path = planStreetRoute(world.tiles, 60.5, 69.5, goal)!;
    expect(path).not.toBeNull();
    const first = path[0];
    expect(Math.floor(first / MAP_SIZE)).toBe(70); // the street beside the hospital
    const last = path[path.length - 1];
    expect(distanceToFootprint(goal, (last % MAP_SIZE) + 0.5, Math.floor(last / MAP_SIZE) + 0.5)).toBeLessThanOrEqual(1.55);
    // Consecutive tiles are 4-neighbours and all street.
    for (let k = 1; k < path.length; k++) {
      const a = path[k - 1];
      const b = path[k];
      expect(Math.abs((a % MAP_SIZE) - (b % MAP_SIZE)) + Math.abs(Math.floor(a / MAP_SIZE) - Math.floor(b / MAP_SIZE))).toBe(1);
    }
    // Same answer twice (deterministic, buffers reused).
    expect(Array.from(planStreetRoute(world.tiles, 60.5, 69.5, goal)!)).toEqual(Array.from(path));
    const island = makeChannelTown({ link: false }).world;
    expect(planStreetRoute(island.tiles, 60.5, 69.5, goal)).toBeNull();
    expect(planStreetRoute(island.tiles, 75.5, 66.5 - 10, goal)).toBeNull(); // no street within reach of the start
  });
});

// [review-fix] D: open drawbridges on the street link, and the dispatcher's give-up cooldown.

/** A drawbridge deck tile on the link street (closed until a ship is near it). */
function drawbridgeAt(world: WorldState, civId: number, x: number, y: number): void {
  place(world, civId, x, y, 'drawbridge');
  world.tiles[y][x].drawbridgeOpen = false;
}

/** Another link street between the two banks at column x (water turned to road); `bridgeY` makes one tile a drawbridge. */
function extraLink(world: WorldState, civId: number, x: number, bridgeY?: number): void {
  for (let y = 71; y <= 75; y++) {
    if (y === bridgeY) drawbridgeAt(world, civId, x, y);
    else place(world, civId, x, y, 'road');
  }
}

function spawnBoat(world: WorldState, civId: number, x: number, y: number): UnitAgent {
  return world.spawnUnit({
    role: 'boat',
    civId,
    x,
    y,
    tx: x,
    ty: y,
    state: 'idle',
    homeX: Math.floor(x),
    homeY: Math.floor(y),
    carryType: 'none',
    carryAmount: 0,
    hp: 30,
    maxHp: 30,
    attack: 0,
    cooldown: 0,
    era: 3,
    animPhase: 0,
    stateTimer: 0,
  });
}

interface BridgeRun {
  arriveSec: number | null;
  firstReleaseSec: number | null;
  releases: number;
  waitedSec: number;
  waitedAtFirstRelease: number;
  idleWhileWaiting: boolean;
  crossedWhileOpen: boolean;
  minX: number;
  unitIds: Set<number>;
}

/**
 * Runs a medical call across the channel with a pinned boat holding a drawbridge open (the boat sits on `boatAt` until
 * `boatUntilSec`, then is parked far from every bridge). Records waiting, releases and whether the unit entered the
 * open bridge tile (bx, by).
 */
function runBridgeCall(
  world: WorldState,
  civId: number,
  bridge: { x: number; y: number },
  boatUntilSec: number,
  maxSec: number,
  stopAtFirstRelease = false
): BridgeRun {
  const boat = spawnBoat(world, civId, bridge.x + 0.5, bridge.y + 0.5);
  const inc = startIncident(world, 'medical', world.tiles[77][92], 1, { quiet: true })!;
  expect(inc).toBeTruthy();
  const bt = world.tiles[bridge.y][bridge.x];
  const out: BridgeRun = {
    arriveSec: null,
    firstReleaseSec: null,
    releases: 0,
    waitedSec: 0,
    waitedAtFirstRelease: 0,
    idleWhileWaiting: true,
    crossedWhileOpen: false,
    minX: Infinity,
    unitIds: new Set(),
  };
  let had = false;
  const step = 0.05;
  for (let t = 0; t < maxSec; t += step) {
    if (t < boatUntilSec) {
      boat.x = bridge.x + 0.5;
      boat.y = bridge.y + 0.5;
    } else {
      boat.x = 80.5;
      boat.y = 73.5;
    }
    boat.hp = 30;
    world.stepRealtime(step);
    const u = inc.responderId !== undefined ? world.units.find((o) => o.id === inc.responderId) : undefined;
    if (u) {
      had = true;
      out.unitIds.add(u.id);
      out.minX = Math.min(out.minX, u.x);
      if (isWaitingForBridge(u)) {
        out.waitedSec += step;
        if (u.state !== 'idle') out.idleWhileWaiting = false;
      }
      if (bt.drawbridgeOpen && Math.floor(u.x) === bridge.x && Math.floor(u.y) === bridge.y) out.crossedWhileOpen = true;
    } else if (had && inc.phase === 'active') {
      had = false;
      out.releases++;
      if (out.firstReleaseSec === null) {
        out.firstReleaseSec = t;
        out.waitedAtFirstRelease = out.waitedSec;
        if (stopAtFirstRelease) return out;
      }
    }
    if (inc.phase === 'on_scene' || inc.phase === 'resolved') {
      out.arriveSec = t;
      return out;
    }
  }
  return out;
}

describe('an open drawbridge on the street link', () => {
  it('the responder waits at the bridge, keeps its call and drives on once it closes', () => {
    const { world, civId } = makeChannelTown();
    drawbridgeAt(world, civId, 52, 73); // the only link
    const r = runBridgeCall(world, civId, { x: 52, y: 73 }, 8, 60);
    expect(r.arriveSec).not.toBeNull();
    expect(r.releases).toBe(0);
    expect(r.unitIds.size).toBe(1); // the same unit all the way: it never burnt its replans and gave up
    expect(r.waitedSec).toBeGreaterThan(1);
    expect(r.waitedSec).toBeLessThan(BRIDGE_WAIT_MAX_SEC);
    expect(r.idleWhileWaiting).toBe(true);
    expect(r.crossedWhileOpen).toBe(false);
    expect(r.arriveSec!).toBeGreaterThan(8); // it could not get over before the bridge closed
    expect(r.arriveSec!).toBeLessThan(8 + 25);
  });

  it('a bridge that never closes ends in a release after the wait bound, not before', () => {
    const { world, civId } = makeChannelTown();
    drawbridgeAt(world, civId, 52, 73);
    const r = runBridgeCall(world, civId, { x: 52, y: 73 }, 1e9, 60, true);
    expect(r.arriveSec).toBeNull();
    expect(r.firstReleaseSec).not.toBeNull();
    expect(r.waitedAtFirstRelease).toBeGreaterThanOrEqual(BRIDGE_WAIT_MAX_SEC - 0.5);
    expect(r.firstReleaseSec!).toBeLessThan(BRIDGE_WAIT_MAX_SEC + 15);
    expect(r.crossedWhileOpen).toBe(false);
  });

  it('with another street across, a bridge that stays open sends the unit the long way round', () => {
    const { world, civId } = makeChannelTown();
    extraLink(world, civId, 64, 73); // shorter than the x = 52 link, but its bridge stays open
    const r = runBridgeCall(world, civId, { x: 64, y: 73 }, 1e9, 80);
    expect(r.arriveSec).not.toBeNull();
    expect(r.releases).toBe(0);
    expect(r.waitedSec).toBeGreaterThanOrEqual(BRIDGE_WAIT_MAX_SEC - 0.5);
    expect(r.crossedWhileOpen).toBe(false);
    expect(r.minX).toBeLessThan(53.5); // it took the x = 52 street after the wait
  });

  it('a closed drawbridge on the route costs nothing: same arrival as a plain street, never waits', () => {
    const plain = makeChannelTown();
    const rp = runBridgeCall(plain.world, plain.civId, { x: 52, y: 73 }, 0, 60);
    const bridged = makeChannelTown();
    drawbridgeAt(bridged.world, bridged.civId, 52, 73);
    const rb = runBridgeCall(bridged.world, bridged.civId, { x: 52, y: 73 }, 0, 60);
    expect(rp.arriveSec).not.toBeNull();
    expect(rb.arriveSec).not.toBeNull();
    expect(rb.waitedSec).toBe(0);
    expect(Math.abs(rb.arriveSec! - rp.arriveSec!)).toBeLessThan(0.6);
  });

  it('planning still treats an open bridge as a street unless told to avoid it', () => {
    const { world, civId } = makeChannelTown();
    drawbridgeAt(world, civId, 52, 73);
    world.tiles[73][52].drawbridgeOpen = true;
    const goal = { x: 92, y: 77, w: 1, h: 1, range: 1.55 };
    expect(planStreetRoute(world.tiles, 60.5, 69.5, goal)).not.toBeNull();
    expect(planStreetRoute(world.tiles, 60.5, 69.5, goal, { avoidOpenBridges: true })).toBeNull();
    world.tiles[73][52].drawbridgeOpen = false;
    expect(planStreetRoute(world.tiles, 60.5, 69.5, goal, { avoidOpenBridges: true })).not.toBeNull();
  });
});

describe('the dispatcher does not re-send a unit that gave up on a site', () => {
  it('a released unit is not sent to the same call again for the cooldown, and may be after it', () => {
    const { world } = makeChannelTown({ link: false });
    const inc = startIncident(world, 'medical', world.tiles[77][92], 1, { quiet: true })!;
    const assignedAt = new Map<number, number[]>();
    let lastResponder: number | undefined;
    let firstReleaseUnit: number | undefined;
    let firstReleaseSec = -1;
    let t = 0;
    for (; t < UNREACHABLE_COOLDOWN_SEC + 20; t += 0.05) {
      world.stepRealtime(0.05);
      if (!world.incidents!.includes(inc)) break;
      const id = inc.responderId;
      if (id !== undefined && id !== lastResponder) {
        const arr = assignedAt.get(id) ?? [];
        arr.push(t);
        assignedAt.set(id, arr);
      }
      if (id === undefined && lastResponder !== undefined && firstReleaseUnit === undefined) {
        firstReleaseUnit = lastResponder;
        firstReleaseSec = t;
        expect(isOnGiveUpCooldown(world, inc.id, lastResponder)).toBe(true);
      }
      lastResponder = id;
    }
    expect(firstReleaseUnit).toBeDefined();
    const times = assignedAt.get(firstReleaseUnit!)!;
    // Before: the same unit was re-sent about every 3 s. Now: once, then not again until the cooldown has passed.
    for (const at of times.slice(1)) expect(at - firstReleaseSec).toBeGreaterThanOrEqual(UNREACHABLE_COOLDOWN_SEC - 0.5);
    let attemptsInCooldown = 0;
    for (const arr of assignedAt.values()) for (const at of arr) if (at < firstReleaseSec + UNREACHABLE_COOLDOWN_SEC - 0.5) attemptsInCooldown++;
    // Within the window only the other units (at most one more from the station) try, not the first one again and again.
    expect(attemptsInCooldown).toBeLessThanOrEqual(3);
    expect(isOnGiveUpCooldown(world, inc.id, 999999)).toBe(false);
  });

  it('the memory is per incident: the same unit answers a different call at once', () => {
    const { world } = makeChannelTown();
    const a = startIncident(world, 'medical', world.tiles[77][92], 1, { quiet: true })!;
    for (let t = 0; t < 8 && a.responderId === undefined; t += 0.05) world.stepRealtime(0.05);
    const unitId = a.responderId!;
    expect(unitId).toBeDefined();
    expect(isOnGiveUpCooldown(world, a.id, unitId)).toBe(false);
    expect(isOnGiveUpCooldown(world, a.id + 1, unitId)).toBe(false);
  });
});

describe('a bridge that opens under a responder', () => {
  it('lets the unit drive off a long span instead of waiting on the raised deck', () => {
    const { world, civId } = makeChannelTown({});
    extraLink(world, civId, 64); // shorter than the x = 52 link, with water on both sides
    for (const y of [72, 73, 74]) drawbridgeAt(world, civId, 64, y);
    const boat = spawnBoat(world, civId, 80.5, 73.5);
    const inc = startIncident(world, 'medical', world.tiles[77][92], 1, { quiet: true })!;
    const step = 0.05;
    let caught = false;
    let onDeckSec = 0;
    for (let t = 0; t < 40 && inc.phase !== 'on_scene' && inc.phase !== 'resolved'; t += step) {
      const u = world.units.find((o) => o.id === inc.responderId);
      if (u && Math.floor(u.x) === 64 && Math.floor(u.y) === 73) caught = true;
      // Once the unit is mid-span a ship arrives and stays, so the whole span stays up.
      boat.x = caught ? 64.5 : 80.5;
      boat.y = 73.5;
      boat.hp = 30;
      world.stepRealtime(step);
      if (caught && u && Math.floor(u.x) === 64 && u.y >= 72 && u.y < 75) onDeckSec += step;
    }
    expect(caught).toBe(true);
    expect(world.tiles[73][64].drawbridgeOpen).toBe(true);
    expect(onDeckSec).toBeLessThan(3);
    expect(inc.phase).toBe('on_scene');
  });
});
