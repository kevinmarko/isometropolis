import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  ANNOUNCE_TICKS,
  ARRIVE_TICKS,
  EGRESS_TICKS,
  PARADE_MAX_ROUTE,
  PARADE_MIN_ROUTE,
  buildParadeRoute,
  liveTicksFor,
  paradeRoadLoads,
  makeRegattaEvent,
  regattaVenueFor,
  startCityEvent,
  stepEventsTick,
  triggerCityCelebration,
} from '../sim/events.ts';
import { isNavigableWater } from '../sim/maritime.ts';
import {
  REGATTA_BOAT_COUNT,
  SPECTACLE_COOLDOWN_TICKS,
  SPECTACLE_COST,
  buildRegattaCourse,
  cachedSpectacleAvailability,
  findDroneShowAnchor,
  droneShowStaysDark,
  isNight,
  regattaWinnerIndex,
  spectacleAvailability,
  spectacleCost,
  getActiveSpectacleEffects,
  grantSpectacleAfterglow,
  noteSpectacleTourismGold,
  pendingSpectacleRefunds,
  triggerSpectacle,
  TRIGGERABLE_SPECTACLES,
} from '../sim/spectacles.ts';
import { mulberry32 } from '../sim/mapGen.ts';
import { createDefaultTourismReport } from '../sim/tourism.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { renderEvents } from '../ui/eventsView.ts';
import { MAP_SIZE, type CityEvent, type Coord, type StructureType, type Tile } from '../types.ts';
import { cachedWorldFactory } from './helpers/fastWorldClone.ts';

// A3 fills listBerthTiles concurrently; these tests drive it through a mock so they do not depend on that work.
const berthMock = vi.hoisted(() => ({ berths: [] as Array<{ x: number; y: number }>, calls: 0 }));
vi.mock('../sim/waterfront.ts', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../sim/waterfront.ts')>();
  return {
    ...orig,
    listBerthTiles: () => {
      berthMock.calls++;
      return berthMock.berths;
    },
  };
});

beforeEach(() => {
  berthMock.berths = [];
  berthMock.calls = 0;
});

function setStruct(world: WorldState, ox: number, oy: number, st: StructureType, civId: number): Tile {
  const def = STRUCTURE_DEFS[st];
  const is2x2 = st === 'stadium' || st === 'opera_house';
  const w = is2x2 ? 2 : 1;
  const h = is2x2 ? 2 : 1;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.ownerCivId = civId;
      t.structure = st;
      t.structureEra = 3;
      t.level = 1;
      t.maxHp = def.maxHp;
      t.hp = def.maxHp;
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
      t.missingUtility = 'none';
      t.multiTileOrigin = w > 1 || h > 1 ? { x: ox, y: oy } : null;
      t.multiTileSize = w > 1 || h > 1 ? { w, h } : null;
    }
  }
  return world.tiles[oy][ox];
}

interface Town {
  world: WorldState;
  civId: number;
}

const cloneBaseTown = cachedWorldFactory(() => {
  const world = cachedWorldFromKey('living_pantheon:4242', () => new WorldState('living_pantheon', 4242));
  for (const c of world.civs) if (c.id !== world.chosenCivId) c.isAlive = false;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.ownerCivId = null;
      t.zone = 'none';
      t.structure = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.buildProgress = 100;
      t.crimeRisk = 0;
      t.eventSurgeLoad = undefined;
      t.hasBusStop = false;
    }
  }
  world.units = [];
  world.transitLines = [];
  world.districts = [];
  const civ = world.getChosenCiv();
  civ.isAlive = true;
  civ.era = 3;
  civ.gold = 2000;
  civ.food = civ.wood = civ.stone = 1000;
  civ.residents = 180;
  civ.capital = { x: 66, y: 59 };
  civ.cities = [{ x: 66, y: 59 }];
  civ.tourism = undefined;
  world.dayTime = 0.4; // midday unless a test says otherwise
  return world;
});

/** A solo city on bare grass with a street grid and a town hall. `lake` adds open water east of the town and a dock. */
function makeTown(opts: { lake?: boolean; landmark?: boolean } = {}): Town {
  const world = cloneBaseTown();
  const civ = world.getChosenCiv();
  civ.isAlive = true;
  civ.era = 3;
  civ.gold = 2000;
  civ.food = civ.wood = civ.stone = 1000;
  civ.residents = 180;
  civ.capital = { x: 66, y: 59 };
  civ.cities = [{ x: 66, y: 59 }];
  civ.tourism = undefined;
  for (let y = 45; y <= 70; y++) for (let x = 44; x <= 84; x++) world.tiles[y][x].ownerCivId = civ.id;
  if (opts.landmark !== false) setStruct(world, 66, 59, 'town_hall', civ.id);
  setStruct(world, 62, 61, 'power_plant', civ.id);
  setStruct(world, 63, 61, 'aqueduct', civ.id);
  for (let x = 46; x <= 78; x++) setStruct(world, x, 58, 'road', civ.id);
  for (let y = 47; y <= 68; y++) {
    setStruct(world, 58, y, 'road', civ.id);
    setStruct(world, 64, y, 'road', civ.id);
  }
  if (opts.lake) {
    for (let y = 48; y <= 68; y++) {
      for (let x = 86; x <= 104; x++) {
        const t = world.tiles[y][x];
        t.terrain = 'water';
        t.elevation = 0;
      }
    }
    setStruct(world, 85, 58, 'dock', civ.id);
  }
  world.recalculatePopAndCap();
  civ.population = 180;
  world.dayTime = 0.4; // midday unless a test says otherwise
  return { world, civId: civ.id };
}

function nightOf(world: WorldState): void {
  world.dayTime = 0.95;
}

/** Marks tiles as a town-square plaza (a park style the parade may walk through). */
function setPlaza(world: WorldState, x: number, y: number, civId: number): void {
  const t = setStruct(world, x, y, 'park', civId);
  t.parkStyle = 'town_square';
}

/** Steps the events tick `n` times, advancing the tick clock as the world would. */
function stepEvents(world: WorldState, n: number): void {
  for (let i = 0; i < n; i++) {
    world.totalTicks++;
    stepEventsTick(world);
  }
}

describe('regatta course', () => {
  it('regatta course has 4-6 waypoints, all navigable water', () => {
    const { world } = makeTown({ lake: true });
    const course = buildRegattaCourse(world.tiles, { x: 85, y: 58 });
    expect(course).not.toBeNull();
    expect(course!.length).toBeGreaterThanOrEqual(4);
    expect(course!.length).toBeLessThanOrEqual(6);
    for (const c of course!) expect(isNavigableWater(world.tiles[c.y][c.x])).toBe(true);
    const keys = new Set(course!.map((c) => `${c.x},${c.y}`));
    expect(keys.size).toBe(course!.length);
    // The loop is closed by the renderer: the last waypoint is never the first one again.
    expect(course![course!.length - 1]).not.toEqual(course![0]);
  });

  it('no water -> buildRegattaCourse returns null', () => {
    const { world } = makeTown();
    expect(buildRegattaCourse(world.tiles, { x: 66, y: 58 })).toBeNull();
  });

  it('the course is deterministic for the same water and start', () => {
    const { world } = makeTown({ lake: true });
    const a = buildRegattaCourse(world.tiles, { x: 85, y: 58 });
    const b = buildRegattaCourse(world.tiles, { x: 85, y: 58 });
    expect(b).toEqual(a);
  });
});

describe('drone show anchor', () => {
  it('drone show anchors on a landmark and returns null with none', () => {
    const withHall = makeTown();
    const anchor = findDroneShowAnchor(withHall.world, withHall.civId);
    expect(anchor).not.toBeNull();
    expect(anchor!.venue).toBe('town_hall');
    expect(anchor!.x).toBe(66);
    expect(anchor!.y).toBe(59);
    const bare = makeTown({ landmark: false });
    expect(findDroneShowAnchor(bare.world, bare.civId)).toBeNull();
  });

  it('isNight follows the sim day/night clock', () => {
    const { world } = makeTown();
    world.dayTime = 0.4;
    expect(isNight(world)).toBe(false);
    world.dayTime = 0.95;
    expect(isNight(world)).toBe(true);
  });
});

describe('regatta course legs', () => {
  /** Water along the straight line between two tile centres, sampled as the course builder samples it. */
  function legIsWater(world: WorldState, a: Coord, b: Coord): boolean {
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * 2));
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      if (!isNavigableWater(world.tiles[Math.floor(a.y + 0.5 + (b.y - a.y) * f)]?.[Math.floor(a.x + 0.5 + (b.x - a.x) * f)])) return false;
    }
    return true;
  }

  it('every leg of a course is open water, the first one out and the closing one back to the start included', () => {
    const { world } = makeTown();
    let courses = 0;
    for (let bay = 0; bay < 60; bay++) {
      // an irregular cove: a ragged disc of water, its radius wobbling with the angle, a different shape each time
      for (let y = 80; y <= 120; y++) {
        for (let x = 80; x <= 120; x++) {
          const t = world.tiles[y][x];
          const ang = Math.atan2(y - 100, x - 100);
          const rad = 5 + 4 * Math.abs(Math.sin(ang * (2 + (bay % 4)) + bay)) + 3 * Math.abs(Math.cos(ang * 3 + bay * 0.7));
          const water = Math.hypot(x - 100, y - 100) <= rad;
          t.terrain = water ? 'water' : 'grass';
          t.elevation = water ? 0 : 1;
          t.structure = 'none';
        }
      }
      const course = buildRegattaCourse(world.tiles, { x: 100, y: 100 });
      if (!course) continue;
      courses++;
      for (let i = 0; i < course.length; i++) {
        const a = course[i];
        const b = course[(i + 1) % course.length]; // the last leg closes the loop back to the start
        expect(legIsWater(world, a, b), `bay ${bay}: leg ${i} (${a.x},${a.y}) -> (${b.x},${b.y})`).toBe(true);
      }
    }
    expect(courses).toBeGreaterThan(30);
  });
});

describe('plaza parades', () => {
  it('a parade that starts beside a town_square park includes >= 1 plaza tile in route and still has 12..30 tiles', () => {
    const { world, civId } = makeTown();
    // Three plaza tiles take the place of street tiles at x = 50..52 on the main street.
    for (let x = 50; x <= 52; x++) setPlaza(world, x, 58, civId);
    const route = buildParadeRoute(world.tiles, civId, { x: 49, y: 58 }, PARADE_MIN_ROUTE, PARADE_MAX_ROUTE, 3);
    expect(route).not.toBeNull();
    expect(route!.length).toBeGreaterThanOrEqual(12);
    expect(route!.length).toBeLessThanOrEqual(30);
    const plazaTiles = route!.filter((c) => world.tiles[c.y][c.x].structure === 'park');
    expect(plazaTiles.length).toBeGreaterThanOrEqual(1);
  });

  it('a parade steered towards a plaza keeps the plaza when the nearest-looking way is a long detour', () => {
    const { world, civId } = makeTown();
    const road = (x: number, y: number): void => void setStruct(world, x, y, 'road', civId);
    // Start (70, 47); plaza (70, 53). The short way goes left and round (15 tiles to the plaza), the way that looks
    // closest goes down and then on a 37-tile detour, past the 30-tile cap, before it reaches the plaza.
    road(70, 47);
    for (let x = 66; x <= 69; x++) road(x, 47);
    for (let y = 48; y <= 53; y++) road(66, y);
    for (let x = 67; x <= 69; x++) road(x, 53);
    setPlaza(world, 70, 53, civId);
    for (let x = 71; x <= 78; x++) road(x, 53); // on past the plaza
    for (let y = 48; y <= 50; y++) road(70, y);
    for (let x = 71; x <= 82; x++) road(x, 50);
    for (let y = 51; y <= 56; y++) road(82, y);
    for (let x = 71; x <= 81; x++) road(x, 56);
    for (let y = 54; y <= 56; y++) road(70, y);
    for (let seed = 0; seed < 8; seed++) {
      const route = buildParadeRoute(world.tiles, civId, { x: 70, y: 47 }, PARADE_MIN_ROUTE, PARADE_MAX_ROUTE, seed);
      expect(route, `seed ${seed}`).not.toBeNull();
      expect(route!.length).toBeLessThanOrEqual(PARADE_MAX_ROUTE);
      expect(route!.some((c) => c.x === 70 && c.y === 53), `seed ${seed} crosses the plaza`).toBe(true);
    }
  });

  it("a parade hosted by another civ starts beside that civ's own Town Hall, not the player's", () => {
    const { world } = makeTown();
    const host = world.civs.find((c) => c.id !== world.chosenCivId)!;
    host.isAlive = true;
    host.gold = 2000;
    host.capital = { x: 20, y: 14 };
    host.cities = [{ x: 20, y: 14 }];
    for (let y = 8; y <= 30; y++) for (let x = 6; x <= 32; x++) world.tiles[y][x].ownerCivId = host.id;
    setStruct(world, 20, 20, 'town_hall', host.id);
    for (let x = 8; x <= 30; x++) setStruct(world, x, 22, 'road', host.id);
    for (let y = 23; y <= 29; y++) {
      setStruct(world, 8, y, 'road', host.id);
      setStruct(world, 30, y, 'road', host.id);
    }
    // the hint is well away from any street, so the start must come from the host's civic buildings
    const res = triggerSpectacle(world, host.id, 'parade', 20, 12);
    expect(res.ok, res.ok ? '' : res.reason).toBe(true);
    if (!res.ok) return;
    expect(res.event.civId).toBe(host.id);
    for (const c of res.event.route ?? []) expect(world.tiles[c.y][c.x].ownerCivId).toBe(host.id);
  });

  it('plaza tiles on a route are not given a street surge', () => {
    const { world, civId } = makeTown();
    for (let x = 50; x <= 52; x++) setPlaza(world, x, 58, civId);
    const ev = startCityEvent(world, 'parade', world.tiles[58][49]);
    expect(ev).not.toBeNull();
    world.tiles[58][49].eventSurgeLoad = undefined;
    ev!.phase = 'live';
    for (const p of paradeRoadLoads(world)) {
      const t = world.tiles[p.y][p.x];
      expect(t.structure === 'road' || t.structure === 'park').toBe(true);
    }
  });
});

describe('regatta event', () => {
  it('regatta event has a deterministic winner index from the event id hash (no ctx.rng)', () => {
    const a = makeTown({ lake: true });
    const b = makeTown({ lake: true });
    const boom = (): number => {
      throw new Error('ctx.rng must not be used for the regatta');
    };
    (a.world as unknown as { rng: () => number }).rng = boom;
    (b.world as unknown as { rng: () => number }).rng = boom;
    a.world.totalTicks = 40;
    b.world.totalTicks = 40;
    const ra = triggerSpectacle(a.world, a.civId, 'regatta', 85, 58);
    const rb = triggerSpectacle(b.world, b.civId, 'regatta', 85, 58);
    expect(ra.ok && rb.ok).toBe(true);
    if (!ra.ok || !rb.ok) return;
    expect(ra.event.kind).toBe('regatta');
    expect(ra.event.course?.length).toBeGreaterThanOrEqual(4);
    expect(ra.event.winner).toBe(rb.event.winner);
    expect(ra.event.winner).toBe(regattaWinnerIndex(ra.event.id));
    expect(ra.event.winner).toBeGreaterThanOrEqual(0);
    expect(REGATTA_BOAT_COUNT).toBe(8);
    expect(ra.event.winner).toBeLessThan(REGATTA_BOAT_COUNT);
    // Set when the regatta is created, so the finish order never reshuffles on screen.
    expect(ra.event.phase).toBe('announced');
    // Different event ids spread over the boats (not one constant winner).
    const seen = new Set<number>();
    for (let id = 1; id < 400; id += 7) seen.add(regattaWinnerIndex(id));
    expect(seen.size).toBeGreaterThan(2);
  });
});

describe('payouts', () => {
  it('spectacleOnly events skip gold payout and happiness (existing rule) but regatta/drone_show from a player trigger pay a small gold bonus', () => {
    // A purely visual celebration pays nothing.
    const free = makeTown({ lake: true });
    const civF = free.world.getChosenCiv();
    free.world.totalTicks = 60;
    const made = triggerCityCelebration(free.world, 'Founders Day', { fireworks: true, spectacleOnly: true });
    expect(made.length).toBe(1);
    const goldF = civF.gold;
    stepEvents(free.world, liveTicksFor('harbor_fireworks') + EGRESS_TICKS + 4);
    expect(made[0].phase).toBe('done');
    expect(civF.gold).toBe(goldF);

    // A player-triggered regatta and drone show each pay a bonus on top of what they cost, but it stays small.
    const paid = makeTown({ lake: true });
    nightOf(paid.world);
    const civ = paid.world.getChosenCiv();
    paid.world.totalTicks = 60;
    const regatta = triggerSpectacle(paid.world, paid.civId, 'regatta', 85, 58);
    const drone = triggerSpectacle(paid.world, paid.civId, 'drone_show', 66, 59);
    expect(regatta.ok && drone.ok).toBe(true);
    if (!regatta.ok || !drone.ok) return;
    expect(regatta.event.spectacleOnly).not.toBe(true);
    const goldP = civ.gold;
    stepEvents(paid.world, ANNOUNCE_TICKS + ARRIVE_TICKS + liveTicksFor('regatta') + EGRESS_TICKS + 6);
    expect(regatta.event.phase).toBe('done');
    expect(drone.event.phase).toBe('done');
    const earned = civ.gold - goldP;
    expect(earned).toBeGreaterThan(0);
    expect(earned).toBeLessThan(SPECTACLE_COST.regatta + SPECTACLE_COST.drone_show);
  });
});

describe('triggering spectacles', () => {
  it("trigger deducts the cost and starts the event with trigger 'player'", () => {
    const { world, civId } = makeTown();
    const civ = world.getChosenCiv();
    const before = civ.gold;
    const res = triggerSpectacle(world, civId, 'parade', 50, 58);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(civ.gold).toBe(before - SPECTACLE_COST.parade);
    expect(res.event.kind).toBe('parade');
    expect(res.event.trigger).toBe('player');
    expect(world.events).toContain(res.event);
    expect(res.event.route!.length).toBeGreaterThanOrEqual(PARADE_MIN_ROUTE);
    // And the other costs match the published table.
    expect(SPECTACLE_COST).toEqual({ parade: 150, pride_parade: 180, regatta: 200, harbor_fireworks: 250, drone_show: 400 });
  });

  it('harbor fireworks and a regatta on a lake charge their own costs', () => {
    const { world, civId } = makeTown({ lake: true });
    const civ = world.getChosenCiv();
    const g0 = civ.gold;
    const fw = triggerSpectacle(world, civId, 'harbor_fireworks', 85, 58);
    expect(fw.ok).toBe(true);
    expect(civ.gold).toBe(g0 - SPECTACLE_COST.harbor_fireworks);
    const rg = triggerSpectacle(world, civId, 'regatta', 85, 58);
    expect(rg.ok).toBe(true);
    expect(civ.gold).toBe(g0 - SPECTACLE_COST.harbor_fireworks - SPECTACLE_COST.regatta);
    if (rg.ok && fw.ok) expect(rg.event.id).not.toBe(fw.event.id);
  });

  it('no water -> refused "Build a Marina Berth or Dock on open water first", gold unchanged', () => {
    const { world, civId } = makeTown();
    const civ = world.getChosenCiv();
    const before = civ.gold;
    const res = triggerSpectacle(world, civId, 'regatta', 66, 58);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('Build a Marina Berth or Dock on open water first');
    expect(civ.gold).toBe(before);
    expect(world.events ?? []).toEqual([]);
  });

  it('a player-hosted regatta on open water with no dock or berth is refused, not started "off the Harbor Dock"', () => {
    const { world, civId } = makeTown({ lake: true });
    world.tiles[58][85].structure = 'none'; // the lake is there, the dock is not
    const civ = world.getChosenCiv();
    const before = civ.gold;
    const res = triggerSpectacle(world, civId, 'regatta', 90, 58);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('Build a Marina Berth or Dock on open water first');
    expect(civ.gold).toBe(before);
    expect((world.events ?? []).some((e) => e.kind === 'regatta')).toBe(false);
  });

  it('a regatta names the harbor it really leaves from, and never a dock that is not there', () => {
    const withDock = makeTown({ lake: true });
    const a = triggerSpectacle(withDock.world, withDock.civId, 'regatta', 85, 58);
    expect(a.ok).toBe(true);
    if (a.ok) expect(a.event.title).toMatch(/Dock/);

    const berthOnly = makeTown({ lake: true });
    berthOnly.world.tiles[58][85].structure = 'none';
    berthMock.berths = [{ x: 87, y: 58 }]; // a berth's water-side tile has no structure of its own
    const b = triggerSpectacle(berthOnly.world, berthOnly.civId, 'regatta', 87, 58);
    expect(b.ok).toBe(true);
    if (b.ok) {
      expect(b.event.title).toMatch(/Marina Berth/);
      expect(b.event.title).not.toMatch(/Dock/);
    }

    // a start with no harbor structure at all (an event built straight onto open water) is titled after the bay
    const bay = makeTown({ lake: true });
    bay.world.tiles[58][85].structure = 'none';
    const course = buildRegattaCourse(bay.world.tiles, { x: 90, y: 58 });
    expect(course).not.toBeNull();
    const ev = makeRegattaEvent(bay.world, bay.world.getChosenCiv(), { x: 90, y: 58, structure: 'none' }, course!, 'season');
    expect(ev.title).toBe('Harbor regatta on the bay');
  });

  it('the event records the harbor it really leaves from: the dock, the berth, or none on open water, never a dock that is not there', () => {
    // a real dock
    const withDock = makeTown({ lake: true });
    const a = triggerSpectacle(withDock.world, withDock.civId, 'regatta', 85, 58);
    expect(a.ok).toBe(true);
    if (a.ok) expect(a.event.venue).toBe('dock');

    // a marina berth: its water-side tile has no structure of its own, but the event still says berth
    const berthOnly = makeTown({ lake: true });
    berthOnly.world.tiles[58][85].structure = 'none';
    berthMock.berths = [{ x: 87, y: 58 }];
    const b = triggerSpectacle(berthOnly.world, berthOnly.civId, 'regatta', 87, 58);
    expect(b.ok).toBe(true);
    if (b.ok) expect(b.event.venue).toBe('marina_berth');

    // open water: an event built straight onto it (the seasonal hint) has no harbor structure, so it names none
    const bay = makeTown({ lake: true });
    bay.world.tiles[58][85].structure = 'none';
    const course = buildRegattaCourse(bay.world.tiles, { x: 90, y: 58 });
    expect(course).not.toBeNull();
    const civ = bay.world.getChosenCiv();
    const open = makeRegattaEvent(bay.world, civ, { x: 90, y: 58, structure: 'none' }, course!, 'season');
    expect(open.venue).toBe('none');
    expect(open.venue).not.toBe('dock');
    expect(open.title).toBe('Harbor regatta on the bay');
    // a hinted shore tile with some other building on it, or a structure that does not exist, is an open-water start too
    bay.world.totalTicks++;
    expect(makeRegattaEvent(bay.world, civ, { x: 90, y: 58, structure: 'town_hall' }, course!, 'season').venue).toBe('none');
    bay.world.totalTicks++;
    expect(makeRegattaEvent(bay.world, civ, { x: 90, y: 58, structure: 'not_a_structure' }, course!, 'season').venue).toBe('none');
    // a custom title (the Summer regatta) keeps its name, and the truth about the start
    bay.world.totalTicks++;
    const summer = makeRegattaEvent(bay.world, civ, { x: 90, y: 58, structure: 'none' }, course!, 'season', 'Summer Harbor Regatta');
    expect(summer.title).toBe('Summer Harbor Regatta');
    expect(summer.venue).toBe('none');
    // the harbor structures a regatta really can leave from are recorded as themselves
    for (const st of ['dock', 'ferry_terminal', 'quay', 'pier', 'cargo_seaport', 'cruise_terminal', 'marina_berth'] as const) {
      expect(regattaVenueFor(st)).toBe(st);
    }
    for (const st of ['none', 'house', 'town_hall', 'yacht_club', 'bogus']) expect(regattaVenueFor(st)).toBe('none');

    // City Hall > Events lists the open-water regatta without a dock in it
    const html = renderEvents(bay.world.events, undefined, bay.civId, bay.world);
    expect(html).toContain('Harbor regatta on the bay');
    expect(html).not.toContain(STRUCTURE_DEFS.dock.label);
    // ...and a regatta that does leave from a dock still says so
    const dockHtml = renderEvents(withDock.world.events, undefined, withDock.civId, withDock.world);
    expect(dockHtml).toContain(STRUCTURE_DEFS.dock.label);
  });

  it('the Summer regatta records the berth it leaves from, not a dock', () => {
    const { world } = makeTown({ lake: true });
    world.season = 'Summer';
    world.paceYear = 5;
    world.tiles[58][85].structure = 'none'; // no dock anywhere: the fleet leaves from berths only
    berthMock.berths = [
      { x: 87, y: 58 },
      { x: 87, y: 60 },
    ];
    world.getChosenCiv().waterfront = { leisureScore: 0, arcadeIncome: 0, berths: 2, wellbeing: 0 };
    stepEvents(world, 30);
    const regattas = (world.events ?? []).filter((e) => e.kind === 'regatta');
    expect(regattas.length).toBe(1);
    expect(regattas[0].title).toBe('Summer Harbor Regatta');
    expect(regattas[0].venue).toBe('marina_berth');
    // when it finishes, the chronicle says it sailed: a daytime race does not "light up the sky"
    stepEvents(world, ANNOUNCE_TICKS + ARRIVE_TICKS + liveTicksFor('regatta') + EGRESS_TICKS + 4);
    const lines = world.chronicle.map((c) => c.text).filter((t) => t.includes('Summer Harbor Regatta'));
    expect(lines.some((t) => t.includes('Summer Harbor Regatta sailed'))).toBe(true);
    expect(lines.some((t) => t.includes('lit up the sky'))).toBe(false);
  });

  it('drone show by day -> refused "Drone shows start after dark", gold unchanged', () => {
    const { world, civId } = makeTown();
    const civ = world.getChosenCiv();
    const before = civ.gold;
    const res = triggerSpectacle(world, civId, 'drone_show', 66, 59);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toBe('Drone shows start after dark');
    expect(civ.gold).toBe(before);
    nightOf(world);
    const night = triggerSpectacle(world, civId, 'drone_show', 66, 59);
    expect(night.ok).toBe(true);
    expect(civ.gold).toBe(before - SPECTACLE_COST.drone_show);
    if (night.ok) {
      expect(night.event.kind).toBe('drone_show');
      expect(night.event.venue).toBe('town_hall');
    }
  });

  it('drone show booked just before dawn is refused: it would go live in daylight where no drones are drawn', () => {
    const { world, civId } = makeTown();
    const civ = world.getChosenCiv();
    const before = civ.gold;
    // 0.10 still counts as night, but the live phase would run past the hour where the renderer stops drawing drones.
    world.dayTime = 0.1;
    expect(isNight(world)).toBe(true);
    expect(droneShowStaysDark(world)).toBe(false);
    const res = triggerSpectacle(world, civId, 'drone_show', 66, 59);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toMatch(/dawn/);
    expect(civ.gold).toBe(before);
    // Early in the night the whole show stays dark.
    world.dayTime = 0.85;
    expect(droneShowStaysDark(world)).toBe(true);
    // With the day clock stopped at night, the hour never moves on, so a late booking is fine.
    world.dayTime = 0.1;
    world.autoCycleDay = false;
    expect(droneShowStaysDark(world)).toBe(true);
  });

  it('drone show with no landmark is refused with a plain reason and no gold spent', () => {
    const { world, civId } = makeTown({ landmark: false });
    nightOf(world);
    const civ = world.getChosenCiv();
    const before = civ.gold;
    const res = triggerSpectacle(world, civId, 'drone_show', 66, 59);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.reason).toMatch(/Town Hall|landmark/i);
    expect(civ.gold).toBe(before);
  });

  it('cooldown refuses a second trigger within 12 ticks', () => {
    expect(SPECTACLE_COOLDOWN_TICKS).toBe(12);
    const { world, civId } = makeTown();
    const civ = world.getChosenCiv();
    world.totalTicks = 100;
    const first = triggerSpectacle(world, civId, 'parade', 50, 58);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const gold = civ.gold;
    world.totalTicks = 100 + SPECTACLE_COOLDOWN_TICKS - 1;
    const second = triggerSpectacle(world, civId, 'parade', 50, 58);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toMatch(/wait/i);
    expect(civ.gold).toBe(gold);
    // After the cooldown (and once the first parade is over) a new one can run.
    first.event.phase = 'done';
    world.totalTicks = 100 + SPECTACLE_COOLDOWN_TICKS;
    expect(triggerSpectacle(world, civId, 'parade', 50, 58).ok).toBe(true);
  });

  it('insufficient gold -> refused', () => {
    const { world, civId } = makeTown();
    const civ = world.getChosenCiv();
    civ.gold = SPECTACLE_COST.parade - 1;
    const res = triggerSpectacle(world, civId, 'parade', 50, 58);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toMatch(/not enough gold/i);
    expect(civ.gold).toBe(SPECTACLE_COST.parade - 1);
    expect(world.events ?? []).toEqual([]);
  });

  it('spectacleAvailability reports the same plain reason the trigger would give', () => {
    const { world, civId } = makeTown();
    const av = spectacleAvailability(world, civId, 'regatta');
    expect(av.ok).toBe(false);
    if (!av.ok) expect(av.reason).toBe('Build a Marina Berth or Dock on open water first');
    expect(spectacleAvailability(world, civId, 'parade').ok).toBe(true);
  });
});

describe('seasonal regatta', () => {
  it('summer auto regatta starts once per paceYear with 2 berths and not with 1', () => {
    const one = makeTown({ lake: true });
    one.world.season = 'Summer';
    one.world.paceYear = 3;
    berthMock.berths = [{ x: 85, y: 58 }];
    one.world.getChosenCiv().waterfront = { leisureScore: 0, arcadeIncome: 0, berths: 1, wellbeing: 0 }; // the census agrees with the berths
    stepEvents(one.world, 30);
    expect((one.world.events ?? []).some((e) => e.kind === 'regatta')).toBe(false);

    const two = makeTown({ lake: true });
    two.world.season = 'Summer';
    two.world.paceYear = 3;
    berthMock.berths = [
      { x: 85, y: 58 },
      { x: 85, y: 60 },
    ];
    two.world.getChosenCiv().waterfront = { leisureScore: 0, arcadeIncome: 0, berths: 2, wellbeing: 0 };
    stepEvents(two.world, 30);
    const regattas = (): CityEvent[] => (two.world.events ?? []).filter((e) => e.kind === 'regatta');
    expect(regattas().length).toBe(1);
    expect(regattas()[0].trigger).toBe('season');
    // More ticks in the same pace year start no second one, even after the first is over.
    stepEvents(two.world, 80);
    expect(two.world.events!.filter((e) => e.kind === 'regatta').length).toBe(1);
    // The next pace year in Summer allows another.
    two.world.paceYear = 4;
    stepEvents(two.world, 30);
    expect(two.world.events!.filter((e) => e.kind === 'regatta').length).toBe(2);
    // Not in other seasons.
    const winter = makeTown({ lake: true });
    winter.world.season = 'Winter';
    winter.world.paceYear = 3;
    stepEvents(winter.world, 30);
    expect((winter.world.events ?? []).some((e) => e.kind === 'regatta')).toBe(false);
  });
});

describe('seasonal regatta berth gate', () => {
  it('skips the full-map berth walk while the cached waterfront census shows fewer than 2 berths', () => {
    const { world } = makeTown({ lake: true });
    world.season = 'Summer';
    world.paceYear = 3;
    berthMock.berths = [
      { x: 85, y: 58 },
      { x: 85, y: 60 },
    ];
    const civ = world.getChosenCiv();
    civ.waterfront = { leisureScore: 0, arcadeIncome: 0, berths: 1, wellbeing: 0 };
    stepEvents(world, 30);
    expect(berthMock.calls).toBe(0);
    expect((world.events ?? []).some((e) => e.kind === 'regatta')).toBe(false);

    // the census now shows a fleet: the real check runs and the regatta starts as before
    civ.waterfront = { leisureScore: 0, arcadeIncome: 0, berths: 2, wellbeing: 0 };
    stepEvents(world, 30);
    expect(berthMock.calls).toBeGreaterThan(0);
    expect((world.events ?? []).filter((e) => e.kind === 'regatta').length).toBe(1);
  });
});

describe('parade floats', () => {
  it('a parade spawns floats that follow its route and vanish when it ends', () => {
    const { world, civId } = makeTown();
    const res = triggerSpectacle(world, civId, 'parade', 50, 58);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const route = res.event.route!;
    const floats = (): number => world.units.filter((u) => u.role === 'parade_float' && u.hp > 0).length;
    let guard = 0;
    while (res.event.phase !== 'live' && guard++ < ANNOUNCE_TICKS + ARRIVE_TICKS + 6) world.stepWorldTick();
    expect(res.event.phase).toBe('live');
    for (let i = 0; i < 8; i++) world.stepRealtime(0.5);
    expect(floats()).toBeGreaterThan(0);
    const f = world.units.find((u) => u.role === 'parade_float' && u.hp > 0)!;
    const near = Math.min(...route.map((c: Coord) => Math.hypot(c.x + 0.5 - f.x, c.y + 0.5 - f.y)));
    expect(near).toBeLessThan(2.5);
    guard = 0;
    const maxParadeTicks = Math.max(liveTicksFor('parade'), route.length * 3 + 24) + EGRESS_TICKS + 8;
    while (res.event.phase !== 'done' && guard++ < maxParadeTicks) world.stepWorldTick();
    for (let i = 0; i < 6; i++) world.stepRealtime(0.5);
    expect(floats()).toBe(0);
  }, 120_000);
});

describe('parade floats and street festivals', () => {
  it('a street festival ending does not remove the floats of a hosted parade', () => {
    const { world, civId } = makeTown();
    const res = triggerSpectacle(world, civId, 'parade', 50, 58);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    let guard = 0;
    while (res.event.phase !== 'live' && guard++ < ANNOUNCE_TICKS + ARRIVE_TICKS + 6) world.stepWorldTick();
    for (let i = 0; i < 4; i++) world.stepRealtime(0.5);
    const eventFloats = (): number =>
      world.units.filter((u) => u.role === 'parade_float' && u.hp > 0 && u.lineId?.startsWith('parade:')).length;
    const before = eventFloats();
    expect(before).toBeGreaterThan(0);
    const civ = world.getCiv(civId)!;
    civ.festivalTimer = 1; // the festival ends on the next tick
    world.stepWorldTick();
    expect(civ.festivalTimer).toBe(0);
    expect(res.event.phase).not.toBe('done');
    expect(eventFloats()).toBe(before);
  });
});

describe('saving mid-parade', () => {
  it('save/load mid-parade preserves the parade and clears eventSurgeLoad once it finishes', () => {
    const { world } = makeTown();
    const ev = startCityEvent(world, 'parade', world.tiles[58][50]);
    expect(ev).not.toBeNull();
    let guard = 0;
    while (ev!.phase !== 'live' && guard++ < ANNOUNCE_TICKS + ARRIVE_TICKS + 6) world.stepWorldTick();
    world.stepWorldTick();
    const route = ev!.route!;
    expect(route.some((c) => (world.tiles[c.y][c.x].eventSurgeLoad ?? 0) > 0)).toBe(true);

    const restored = WorldState.deserialize(world.serialize());
    const savedParade = (restored.events ?? []).find((e) => e.id === ev!.id);
    expect(savedParade).toBeDefined();
    expect(savedParade!.kind).toBe('parade');
    expect(savedParade!.phase).toBe('live');
    expect(savedParade!.route).toEqual(route);
    restored.stepWorldTick();
    expect(route.some((c) => (restored.tiles[c.y][c.x].eventSurgeLoad ?? 0) > 0)).toBe(true);

    let finishGuard = 0;
    while (
      (restored.events ?? []).some((e) => e.id === ev!.id && e.phase !== 'done') &&
      finishGuard++ < 180
    ) {
      restored.stepWorldTick();
    }
    restored.stepWorldTick();
    for (const c of route) {
      expect(restored.tiles[c.y][c.x].eventSurgeLoad ?? 0).toBe(0);
    }
    // And no tile anywhere keeps a stale surge with no venue or parade behind it.
    let stale = 0;
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) if ((restored.tiles[y][x].eventSurgeLoad ?? 0) > 0) stale++;
    }
    expect(stale).toBe(0);
  });
});

describe('Host a spectacle row', () => {
  it('City Hall > Events shows a "Host a spectacle" row with the four buttons, their cost, and a disabled reason in plain words', () => {
    const { world, civId } = makeTown();
    const html = renderEvents(world.events, world.getChosenCiv().tourism?.activeEventSurges, civId, world);
    expect(html).toContain('Host a spectacle');
    for (const kind of ['parade', 'regatta', 'harbor_fireworks', 'drone_show']) {
      expect(html).toContain(`data-spectacle="${kind}"`);
    }
    for (const cost of [150, 200, 250, 400]) expect(html).toContain(`${cost} gold`);
    // By day with no water: the regatta and drone show are off, and they say why.
    expect(html).toContain('Build a Marina Berth or Dock on open water first');
    expect(html).toContain('Drone shows start after dark');
    expect(html).toMatch(/data-spectacle="regatta"[^>]*disabled/);
    expect(html).not.toMatch(/data-spectacle="parade"[^>]*disabled/);
  });

  it('without a world the row still lists the four buttons with their costs', () => {
    const html = renderEvents([], [], 0);
    expect(html).toContain('Host a spectacle');
    expect(html).toContain('data-spectacle="drone_show"');
    expect(html).toContain('400 gold');
  });
});

describe('City Hall spectacle buttons', () => {
  it('reuse one tick\'s answer instead of planning again, and plan afresh on a new tick or after spending gold', () => {
    const { world, civId } = makeTown();
    const civ = world.getCiv(civId)!;
    const a = cachedSpectacleAvailability(world, civ.id, 'parade', civ.capital!.x, civ.capital!.y);
    const b = cachedSpectacleAvailability(world, civ.id, 'parade', civ.capital!.x, civ.capital!.y);
    expect(b).toBe(a); // same object: nothing was planned the second time
    expect(a).toEqual(spectacleAvailability(world, civ.id, 'parade', civ.capital!.x, civ.capital!.y));
    civ.gold = 0;
    const broke = cachedSpectacleAvailability(world, civ.id, 'parade', civ.capital!.x, civ.capital!.y);
    expect(broke.ok).toBe(false);
    world.totalTicks += 1;
    expect(cachedSpectacleAvailability(world, civ.id, 'parade', civ.capital!.x, civ.capital!.y)).not.toBe(broke);
  });
});

describe('the fee for hosting a spectacle', () => {
  /** A tourism report taking `gold` a tick from visitors. */
  function takes(gold: number) {
    return { ...createDefaultTourismReport(), totalTourismGold: gold };
  }

  it('a small town still pays the base fee', () => {
    const { world, civId } = makeTown();
    const civ = world.getChosenCiv();
    for (const kind of TRIGGERABLE_SPECTACLES) expect(spectacleCost(civ, kind), kind).toBe(SPECTACLE_COST[kind]);
    civ.tourism = takes(2);
    expect(spectacleCost(civ, 'parade')).toBe(SPECTACLE_COST.parade);
    const gold = civ.gold;
    expect(triggerSpectacle(world, civId, 'parade', 50, 58).ok).toBe(true);
    expect(civ.gold).toBe(gold - SPECTACLE_COST.parade);
  });

  it('the fee grows with what the city earns from visitors, and is what the button charges', () => {
    const { world, civId } = makeTown();
    const civ = world.getChosenCiv();
    civ.tourism = takes(100);
    civ.gold = 100_000;
    for (const kind of TRIGGERABLE_SPECTACLES) {
      expect(spectacleCost(civ, kind), kind).toBeGreaterThan(SPECTACLE_COST[kind] * 3);
      civ.tourism = takes(200);
      const bigger = spectacleCost(civ, kind);
      civ.tourism = takes(100);
      expect(bigger, kind).toBeGreaterThan(spectacleCost(civ, kind) * 1.9);
    }
    const fee = spectacleCost(civ, 'parade');
    const av = spectacleAvailability(world, civId, 'parade');
    expect(av).toEqual({ ok: true, cost: fee });
    expect(renderEvents(world.events, [], civId, world)).toContain(`${fee} gold`);
    expect(triggerSpectacle(world, civId, 'parade', 50, 58).ok).toBe(true);
    expect(civ.gold).toBe(100_000 - fee);
    civ.gold = fee - 1;
    world.totalTicks += 500;
    world.events = [];
    const refused = spectacleAvailability(world, civId, 'parade');
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.reason).toContain(String(fee));
  });

  it('a refund returns what was actually paid for non-persisted shows', () => {
    const { world, civId } = makeTown({ lake: true });
    const civ = world.getChosenCiv();
    civ.tourism = takes(100);
    civ.gold = 100_000;
    const res = triggerSpectacle(world, civId, 'harbor_fireworks', 85, 58);
    expect(res.ok).toBe(true);
    const paid = 100_000 - civ.gold;
    expect(paid).toBeGreaterThan(SPECTACLE_COST.harbor_fireworks);
    expect(pendingSpectacleRefunds(world).map((r) => r.gold)).toEqual([paid]);
    const loaded = WorldState.deserialize(world.serialize());
    expect(loaded.getChosenCiv().gold).toBe(100_000);
  });

  it('a show saved part way keeps back only the visitor gold it has added', () => {
    const { world, civId } = makeTown({ lake: true });
    const civ = world.getChosenCiv();
    civ.tourism = takes(100);
    civ.gold = 100_000;
    expect(triggerSpectacle(world, civId, 'harbor_fireworks', 85, 58).ok).toBe(true);
    const paid = 100_000 - civ.gold;
    const show = world.events.find((e) => e.paidGold !== undefined)!;
    const refund = (): number => pendingSpectacleRefunds(world)[0].gold;
    civ.tourism = { ...takes(100), visitorsTotal: 1000 };

    show.phase = 'announced';
    noteSpectacleTourismGold(world, civ); // announced: no crowds yet
    expect(refund()).toBe(paid);
    show.phase = 'live';
    show.phaseProgress = 0.5;
    noteSpectacleTourismGold(world, civ);
    const added1 = show.tourismAddedGold ?? 0;
    expect(added1).toBeGreaterThan(0);
    expect(refund()).toBe(Math.floor(paid - added1));
    noteSpectacleTourismGold(world, civ);
    const added2 = show.tourismAddedGold ?? 0;
    expect(added2).toBeGreaterThan(added1);
    expect(refund()).toBe(Math.floor(paid - added2));
    // Leaving: nothing is taken for the afterglow, which a show lost on load never has.
    show.phase = 'egress';
    expect(refund()).toBe(Math.floor(paid - added2));
    expect(refund()).toBeGreaterThan(paid - show.tourismEstimateGold!);
    expect(WorldState.deserialize(world.serialize()).getChosenCiv().gold).toBe(civ.gold + Math.floor(paid - added2));
  });

  it('the cooldown survives save and load', () => {
    const { world, civId } = makeTown();
    world.totalTicks = 100;
    expect(triggerSpectacle(world, civId, 'parade', 50, 58).ok).toBe(true);
    const refusedAfter = (w: WorldState): boolean => {
      w.events = [];
      const av = spectacleAvailability(w, civId, 'parade');
      return !av.ok && /wait/i.test(av.reason);
    };
    const compact = WorldState.deserialize(world.serialize());
    expect(compact.getChosenCiv().spectacleHostedTick).toEqual({ parade: 100 });
    expect(refusedAfter(compact)).toBe(true);
    // The snapshot path (undo) keeps it too, as its own copy.
    const snap = world.toSnapshot();
    const restored = new WorldState();
    restored.restoreFromSnapshot(snap);
    expect(restored.getChosenCiv().spectacleHostedTick).toEqual({ parade: 100 });
    expect(snap.civs.find((c) => c.id === civId)!.spectacleHostedTick).not.toBe(world.getChosenCiv().spectacleHostedTick);
    // After the cooldown the loaded city can host again.
    compact.totalTicks += SPECTACLE_COOLDOWN_TICKS;
    expect(spectacleAvailability(compact, civId, 'parade').ok).toBe(true);
    // A save written before the cooldown was saved, or with junk in it, loads with nothing on cooldown.
    const old = JSON.parse(world.serialize()) as { civs: Array<Record<string, unknown>> };
    for (const c of old.civs) delete c.spectacleHostedTick;
    const fromOld = WorldState.deserialize(JSON.stringify(old));
    expect(fromOld.getChosenCiv().spectacleHostedTick).toBeUndefined();
    expect(refusedAfter(fromOld)).toBe(false);
    for (const c of old.civs) c.spectacleHostedTick = { parade: 'soon', nonsense: 5, regatta: -3 };
    expect(WorldState.deserialize(JSON.stringify(old)).getChosenCiv().spectacleHostedTick).toBeUndefined();
  });

  it('four afterglows give no more approval than the best one', () => {
    const { world } = makeTown();
    const civ = world.getChosenCiv();
    world.paceYear = 2; // two years from a ballot: no election boost
    const kinds = ['parade', 'regatta', 'harbor_fireworks', 'drone_show'] as const;
    const alone = kinds.map((kind) => {
      civ.spectacleAfterglows = [];
      grantSpectacleAfterglow(world, civ, kind, false);
      return getActiveSpectacleEffects(world, civ).mayorApprovalBonus;
    });
    civ.spectacleAfterglows = [];
    for (const kind of kinds) grantSpectacleAfterglow(world, civ, kind, false);
    const together = getActiveSpectacleEffects(world, civ);
    expect(together.mayorApprovalBonus).toBe(Math.max(...alone));
    // the rest still adds up, and a ballot year still counts for half as much again
    expect(together.tourismBoostPct).toBe(50);
    expect(getActiveSpectacleEffects(world, civ, 1).mayorApprovalBonus).toBe(Math.round(Math.max(...alone) * 1.5));
  });
});

describe('hosting does not print money', () => {
  /** A visitor town: the lake town plus stations, sights, hotels and shops. Held at its population cap, no auto-building. */
  function visitorTown(): Town {
    const town = makeTown({ lake: true });
    const { world, civId } = town;
    const civ = world.getChosenCiv();
    civ.autoBuild = false;
    civ.gold = 50_000;
    for (const x of [50, 53, 56]) setStruct(world, x, 59, 'train_station', civId);
    for (let x = 66; x <= 74; x += 2) {
      setStruct(world, x, 61, 'observation_tower', civId);
      setStruct(world, x, 63, 'museum', civId);
      setStruct(world, x, 65, 'grand_hotel', civId);
    }
    for (let x = 76; x <= 80; x++) setStruct(world, x, 57, 'market', civId);
    for (let x = 47; x <= 56; x++) for (let y = 55; y <= 57; y++) setStruct(world, x, y, 'house', civId);
    world.recalculatePopAndCap();
    world.paceYearTicks = 96; // the game's own pace year
    return town;
  }

  interface Run {
    gained: number;
    fees: number;
    hosted: number;
    visitorGold: number;
    ticks: number;
  }

  /**
   * One pace year of the visitor town. With `host`, every spectacle is booked whenever it can be, and the run goes on
   * until the last show and afterglow is over; without it, the run lasts `ticks`. Chance is reseeded each tick so the
   * two runs roll the same dice.
   */
  async function run(host: boolean, ticks?: number): Promise<Run> {
    const { world, civId } = visitorTown();
    const civ = world.getChosenCiv();
    for (let i = 0; i < 5; i++) {
      civ.residents = civ.housingCap;
      (world as unknown as { randFn: () => number }).randFn = mulberry32(500 + i);
      world.stepWorldTick();
      await yieldToEventLoop();
    }
    const start = civ.gold;
    const out: Run = { gained: 0, fees: 0, hosted: 0, visitorGold: 0, ticks: 0 };
    const busy = (): boolean =>
      (world.events ?? []).some((e) => e.trigger === 'player' && e.phase !== 'done') || (civ.spectacleAfterglows?.length ?? 0) > 0;
    for (let i = 0; i < 600; i++) {
      if (ticks === undefined ? i >= 96 && !busy() : i >= ticks) break;
      if (host && i < 96) {
        for (const kind of TRIGGERABLE_SPECTACLES) {
          const before = civ.gold;
          if (triggerSpectacle(world, civId, kind, civ.capital!.x, civ.capital!.y).ok) {
            out.hosted++;
            out.fees += before - civ.gold;
          }
        }
      }
      (world as unknown as { randFn: () => number }).randFn = mulberry32(1000 + i);
      civ.residents = civ.housingCap;
      world.stepWorldTick();
      world.dayTime = (world.dayTime + 0.0189) % 1; // the day clock runs in real time, which a tick-only run has none of
      out.visitorGold += civ.tourism?.totalTourismGold ?? 0;
      out.ticks = i + 1;
      await yieldToEventLoop();
    }
    out.gained = civ.gold - start;
    return out;
  }

  it('hosting everything for a pace year never earns more than it costs', async () => {
    const hosting = await run(true);
    const quiet = await run(false, hosting.ticks);
    expect(hosting.hosted).toBeGreaterThanOrEqual(4);
    expect(hosting.fees).toBeGreaterThan(0);
    // The shows really did draw visitors, and the city still ends up no richer for having hosted them.
    expect(hosting.visitorGold).toBeGreaterThan(quiet.visitorGold);
    expect(hosting.gained).toBeLessThanOrEqual(quiet.gained);
  }, SHOWCASE_SIM_TIMEOUT_MS);
});
