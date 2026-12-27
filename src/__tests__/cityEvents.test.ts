import { describe, expect, it } from 'vitest';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  ANNOUNCE_TICKS,
  ARRIVE_TICKS,
  EGRESS_TICKS,
  EVENT_DONE_LINGER_SEC,
  MAX_BIG_EVENTS,
  PARADE_MAX_ROUTE,
  PARADE_MIN_ROUTE,
  VENUE_COOLDOWN_TICKS,
  assessVenueAccess,
  buildParadeRoute,
  computeEventIssues,
  eventCapacity,
  eventPayout,
  liveTicksFor,
  paradeRoadLoads,
  planAttendance,
  startCityEvent,
  trafficPain,
  type VenueAccess,
} from '../sim/events.ts';
import { generateCityHeadlines } from '../sim/newsTicker.ts';
import { renderEvents } from '../ui/eventsView.ts';
import { MAP_SIZE, type CityEvent, type CityEventPhase, type StructureType, type Tile } from '../types.ts';
import { cachedWorldFactory } from './helpers/fastWorldClone.ts';

function setStruct(world: WorldState, ox: number, oy: number, st: StructureType, civId: number): Tile {
  const fixed = getFixedMultiTileDims(st);
  const is2x2 = st === 'stadium' || st === 'opera_house' || st === 'museum';
  const w = fixed ? fixed.w : is2x2 ? 2 : 1;
  const h = fixed ? fixed.h : is2x2 ? 2 : 1;
  const def = STRUCTURE_DEFS[st];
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
      t.waterPipe = st === 'aqueduct';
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
  stadium: Tile;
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
      t.resourceNode = 'none'; // a clean slate: the map's own deposits (coal seams included) would steer the seeded run
      t.resourceAmount = 0;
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
  return world;
});

/** A solo city on bare grass: a power plant, a street grid and a stadium at (60, 56). `roads` = how many streets. */
function makeTown(opts: { roads?: boolean; population?: number } = {}): Town {
  const world = cloneBaseTown();
  const civ = world.getChosenCiv();
  civ.isAlive = true;
  civ.era = 3;
  civ.gold = 2000;
  civ.food = civ.wood = civ.stone = 1000;
  civ.residents = opts.population ?? 180;
  civ.capital = { x: 66, y: 59 };
  civ.cities = [{ x: 66, y: 59 }];
  civ.tourism = undefined;
  for (let y = 45; y <= 70; y++) {
    for (let x = 44; x <= 80; x++) world.tiles[y][x].ownerCivId = civ.id;
  }
  setStruct(world, 66, 59, 'town_hall', civ.id);
  setStruct(world, 62, 61, 'power_plant', civ.id);
  setStruct(world, 63, 61, 'aqueduct', civ.id);
  // The venue always has the one street tile it touches (else it is not road-connected and hosts nothing).
  for (let x = 60; x <= 67; x++) setStruct(world, x, 58, 'road', civ.id);
  if (opts.roads !== false) {
    for (let x = 46; x <= 78; x++) setStruct(world, x, 58, 'road', civ.id);
    for (let y = 47; y <= 68; y++) {
      setStruct(world, 58, y, 'road', civ.id);
      setStruct(world, 64, y, 'road', civ.id);
    }
  }
  const stadium = setStruct(world, 60, 56, 'stadium', civ.id);
  world.recalculatePopAndCap();
  civ.population = opts.population ?? 180;
  return { world, civId: civ.id, stadium };
}

function tick(world: WorldState, n = 1): void {
  for (let i = 0; i < n; i++) world.stepWorldTick();
}

/** Ticks until the first event matching `filter` (defaulting to venue events, ignoring transient celebrations) reaches `phase`. */
function runUntil(
  world: WorldState,
  phase: CityEventPhase,
  limit = ANNOUNCE_TICKS + ARRIVE_TICKS + liveTicksFor('parade') + EGRESS_TICKS + 40,
  pred: (ev: CityEvent) => boolean = (e) => e.venue === 'stadium' || e.kind === 'exhibition' || e.kind === 'parade'
): CityEvent | undefined {
  for (let i = 0; i < limit; i++) {
    tick(world);
    const ev = world.events?.find((e) => e.phase === phase && pred(e));
    if (ev) return ev;
  }
  return undefined;
}

const NONE: VenueAccess = {
  road: 0,
  transit: 0,
  parking: 0,
  garages: 0,
  garagesNeeded: 2,
  stations: 0,
  hasLine: false,
  linePacked: false,
  homes: 0,
  hospitalNear: false,
};
const GOOD: VenueAccess = { ...NONE, road: 1, transit: 1, parking: 1, garages: 2, stations: 2, hospitalNear: true };

describe('event phases', () => {
  it('a stadium game runs announced, arriving, live, egress, done and keeps its numbers current', () => {
    const { world, civId } = makeTown();
    const seen: CityEventPhase[] = [];
    const attendance = new Set<number>();
    const maxTicks = ANNOUNCE_TICKS + ARRIVE_TICKS + liveTicksFor('football_game') + EGRESS_TICKS + 12;
    for (let i = 0; i < maxTicks; i++) {
      tick(world);
      const ev = world.events?.find((e) => e.civId === civId && e.kind !== 'parade' && e.kind !== 'exhibition');
      if (!ev) continue;
      if (seen[seen.length - 1] !== ev.phase) seen.push(ev.phase);
      attendance.add(ev.attendance);
      expect(ev.phaseProgress).toBeGreaterThanOrEqual(0);
      expect(ev.phaseProgress).toBeLessThanOrEqual(1);
      expect(ev.fill).toBeGreaterThan(0);
      expect(ev.fill).toBeLessThanOrEqual(1);
      if (ev.phase !== 'done') expect(ev.phaseTicksLeft).toBeGreaterThan(0);
      if (seen.includes('done')) break;
    }
    expect(seen.slice(0, 5)).toEqual(['announced', 'arriving', 'live', 'egress', 'done']);
    expect(attendance.size).toBe(1);
  }, 180_000);

  it('is written into the venue schedule (the one source of truth tourism uses for the road jam)', () => {
    const { world, civId } = makeTown();
    const ev = runUntil(world, 'egress');
    expect(ev).toBeDefined();
    const entry = world.getCiv(civId)!.tourism!.activeEventSurges.find((v) => v.structure === 'stadium')!;
    expect(entry.eventPhase).toBe('egress');
    expect(entry.phase).toBe('post_event_surge');
    expect(entry.roadSurgeLoad).toBeGreaterThan(0);
    expect(world.tiles[58][60].eventSurgeLoad ?? 0).toBeGreaterThan(0);
  });

  it('finished events fade out after the linger time', () => {
    const { world } = makeTown();
    const ev = runUntil(world, 'done');
    expect(ev).toBeDefined();
    world.stepRealtime(EVENT_DONE_LINGER_SEC + 0.5);
    expect(world.events?.some((e) => e.id === ev!.id)).toBe(false);
  }, 30_000);

  it('pays gold when it ends and says so in the chronicle', () => {
    const { world, civId } = makeTown();
    const civ = world.getCiv(civId)!;
    const before = world.chronicle.length;
    const seenTexts: string[] = [];
    const maxTicks = ANNOUNCE_TICKS + ARRIVE_TICKS + liveTicksFor('football_game') + EGRESS_TICKS + 12;
    for (let i = 0; i < maxTicks; i++) {
      tick(world);
      for (const c of world.chronicle) seenTexts.push(c.text);
      if (world.events?.some((e) => e.venue === 'stadium' && e.phase === 'done')) break;
    }
    expect(world.chronicle.length).toBeGreaterThanOrEqual(before);
    const texts = seenTexts.join('\n');
    expect(texts).toMatch(/expected/);
    expect(texts).toMatch(/gold/);
    expect(civ.gold).toBeGreaterThan(0);
  }, 180_000);
});

describe('attendance', () => {
  it('is capped by the venue size and by the size of the city', () => {
    const big = planAttendance({ population: 100000 }, 'stadium', 5, 60, 56, 1);
    expect(big.attendance).toBeLessThanOrEqual(eventCapacity('stadium'));
    expect(big.fill).toBeLessThanOrEqual(1);
    const small = planAttendance({ population: 20 }, 'stadium', 5, 60, 56, 0);
    expect(small.attendance).toBeLessThanOrEqual(Math.max(400, 20 * 120));
    expect(small.attendance).toBeLessThan(big.attendance);
    const opera = planAttendance({ population: 100000 }, 'opera_house', 5, 60, 56, 1);
    expect(opera.attendance).toBeLessThanOrEqual(eventCapacity('opera_house'));
    expect(opera.attendance).toBeLessThan(big.attendance);
  });

  it('a transit-served city draws a bigger crowd', () => {
    const a = planAttendance({ population: 150 }, 'stadium', 7, 60, 56, 0);
    const b = planAttendance({ population: 150 }, 'stadium', 7, 60, 56, 1);
    expect(b.attendance).toBeGreaterThanOrEqual(a.attendance);
  });
});

describe('problems and bottlenecks', () => {
  it('a full house with no roads, transit or parking jams the streets; a well served one does not', () => {
    const bad = computeEventIssues('football_game', 'egress', 'Grand Stadium', 20000, 0.9, NONE, { policeStrength: 1, policeCovered: true, fireCovered: true });
    const jam = bad.find((i) => i.kind === 'traffic');
    expect(jam).toBeDefined();
    expect(jam!.fix).toMatch(/Metro or Train station/);
    const good = computeEventIssues('football_game', 'egress', 'Grand Stadium', 20000, 0.9, GOOD, { policeStrength: 1, policeCovered: true, fireCovered: true });
    expect(good.filter((i) => i.kind === 'traffic' || i.kind === 'transit')).toEqual([]);
    expect(trafficPain(0.9, GOOD)).toBeLessThan(trafficPain(0.9, NONE));
  });

  it('asks for parking garages, police, a hospital and fire cover with plain fixes', () => {
    const issues = computeEventIssues('football_game', 'live', 'Grand Stadium', 20000, 0.9, NONE, { policeStrength: 0, policeCovered: false, fireCovered: false });
    const byKind = new Map(issues.map((i) => [i.kind, i]));
    expect(issues.some((i) => /parking/i.test(i.title))).toBe(true);
    expect(byKind.get('crime')?.fix).toMatch(/Police/);
    expect(byKind.get('medical')?.fix).toMatch(/Hospital/);
    expect(byKind.get('fire_risk')?.fix).toMatch(/Fire Station/);
    for (const i of issues) {
      expect(i.severity).toBeGreaterThanOrEqual(5);
      expect(i.severity).toBeLessThanOrEqual(100);
      expect(i.title.length).toBeGreaterThan(5);
    }
  });

  it('police cover removes the pickpockets', () => {
    const covered = computeEventIssues('concert', 'live', 'Opera', 2000, 0.8, GOOD, { policeStrength: 1, policeCovered: true, fireCovered: true });
    expect(covered.some((i) => i.kind === 'crime')).toBe(false);
  });

  it('a stadium in a bare district gets a gridlock issue, and a metro station plus garages take it away', () => {
    const bare = makeTown({ roads: false });
    startCityEvent(bare.world, 'football_game', bare.stadium);
    const evBare = runUntil(bare.world, 'egress');
    expect(evBare).toBeDefined();
    expect(evBare!.issues.some((i) => i.kind === 'traffic')).toBe(true);

    const served = makeTown();
    for (let y = 47; y <= 68; y++) setStruct(served.world, 62, y, 'road', served.civId);
    for (let x = 46; x <= 78; x++) setStruct(served.world, x, 62, 'road', served.civId);
    setStruct(served.world, 62, 54, 'metro_station', served.civId);
    setStruct(served.world, 63, 55, 'train_station', served.civId);
    setStruct(served.world, 57, 54, 'parking_garage', served.civId);
    setStruct(served.world, 66, 54, 'parking_garage', served.civId);
    const access = assessVenueAccess(served.world, served.civId, 'stadium', 60, 56, 2, 2);
    expect(access.stations).toBe(2);
    expect(access.garages).toBe(2);
    startCityEvent(served.world, 'football_game', served.stadium);
    const evServed = runUntil(served.world, 'egress');
    expect(evServed).toBeDefined();
    expect(evServed!.issues.some((i) => i.kind === 'traffic')).toBe(false);
    expect(evServed!.issues.some((i) => i.kind === 'transit')).toBe(false);
  }, 180_000);

  it('a bare district jams harder than a served one', () => {
    const bare = makeTown({ roads: false });
    startCityEvent(bare.world, 'football_game', bare.stadium);
    runUntil(bare.world, 'egress');
    const served = makeTown();
    for (let y = 47; y <= 68; y++) setStruct(served.world, 62, y, 'road', served.civId);
    setStruct(served.world, 62, 54, 'metro_station', served.civId);
    setStruct(served.world, 63, 55, 'train_station', served.civId);
    startCityEvent(served.world, 'football_game', served.stadium);
    runUntil(served.world, 'egress');
    const load = (t: Town): number => t.world.getChosenCiv().tourism!.activeEventSurges.find((v) => v.structure === 'stadium')!.roadSurgeLoad;
    expect(load(bare)).toBeGreaterThan(load(served));
  }, 180_000);

  it('pays more gold for a well served event', () => {
    expect(eventPayout('football_game', 20000, 1)).toBeGreaterThan(eventPayout('football_game', 20000, 0));
    expect(eventPayout('football_game', 20000, 0)).toBeGreaterThan(0);
  });

  it('pays what the crowd spends in shops near the stadium, and says when there are none', () => {
    const run = (shops: number): string => {
      const { world, civId, stadium } = makeTown();
      world.getChosenCiv().autoBuild = false; // a game now lasts minutes: the town must not build its own shops meanwhile
      for (let i = 0; i < shops; i++) setStruct(world, 52 + i, 57, 'market', civId);
      const lines: string[] = [];
      const say = world.addChronicle.bind(world);
      world.addChronicle = (...args: Parameters<typeof say>) => {
        lines.push(args[0]);
        return say(...args);
      };
      startCityEvent(world, 'football_game', stadium);
      runUntil(world, 'done');
      return lines.find((l) => /Stadium/.test(l) && /attended|is over/.test(l)) ?? '';
    };
    expect(run(6)).toMatch(/Visitors spent [1-9]\d* of it in nearby shops/);
    expect(run(0)).toMatch(/no shops nearby/);
  }, 180_000);
});

describe('crime', () => {
  it('a crowd with no police nearby gets a shop nearby robbed; with a precinct close by it does not', () => {
    const run = (withPolice: boolean): number => {
      const { world, civId } = makeTown();
      setStruct(world, 56, 60, 'market', civId);
      setStruct(world, 66, 60, 'market', civId);
      if (withPolice) setStruct(world, 57, 61, 'police_station', civId);
      startCityEvent(world, 'football_game', world.tiles[56][60]);
      let crimes = 0;
      const crimeSpan = ANNOUNCE_TICKS + ARRIVE_TICKS + liveTicksFor('football_game');
      for (let i = 0; i < crimeSpan; i++) {
        tick(world);
        crimes = Math.max(crimes, (world.incidents ?? []).filter((inc) => inc.kind === 'crime').length);
      }
      return crimes;
    };
    expect(run(false)).toBeGreaterThan(0);
    expect(run(true)).toBe(0);
  }, 180_000);
});

describe('crisis switch', () => {
  it('with the master switch off the crowds still come but no problems appear and the road surge stays small', () => {
    const { world } = makeTown({ roads: false });
    world.setCrisisSettings({ enabled: false });
    startCityEvent(world, 'football_game', world.tiles[56][60]);
    const ev = runUntil(world, 'egress');
    expect(ev).toBeDefined();
    expect(ev!.attendance).toBeGreaterThan(0);
    expect(ev!.issues).toEqual([]);
    const entry = world.getChosenCiv().tourism!.activeEventSurges.find((v) => v.structure === 'stadium')!;
    expect(entry.roadSurgeLoad).toBeLessThanOrEqual(12);
    expect(world.incidents?.some((i) => i.kind === 'crime') ?? false).toBe(false);
  });
});

describe('parades', () => {
  function grid(): { tiles: Tile[][]; civId: number } {
    const { world, civId } = makeTown();
    return { tiles: world.tiles, civId };
  }

  it('follows connected road tiles for 12 to 30 tiles without crossing itself', () => {
    const { tiles, civId } = grid();
    for (let seed = 0; seed < 12; seed++) {
      const route = buildParadeRoute(tiles, civId, { x: 58, y: 50 }, PARADE_MIN_ROUTE, PARADE_MAX_ROUTE, seed);
      expect(route).not.toBeNull();
      expect(route!.length).toBeGreaterThanOrEqual(PARADE_MIN_ROUTE);
      expect(route!.length).toBeLessThanOrEqual(PARADE_MAX_ROUTE);
      const keys = new Set<number>();
      route!.forEach((c, i) => {
        expect(tiles[c.y][c.x].structure).toBe('road');
        keys.add(c.y * MAP_SIZE + c.x);
        if (i > 0) expect(Math.abs(c.x - route![i - 1].x) + Math.abs(c.y - route![i - 1].y)).toBe(1);
      });
      expect(keys.size).toBe(route!.length);
    }
  });

  it('has no route on a stub of road, and none starting off the road', () => {
    const { world, civId } = makeTown({ roads: false });
    for (let x = 60; x <= 64; x++) setStruct(world, x, 65, 'road', civId);
    expect(buildParadeRoute(world.tiles, civId, { x: 60, y: 65 }, PARADE_MIN_ROUTE, PARADE_MAX_ROUTE, 1)).toBeNull();
    expect(buildParadeRoute(world.tiles, civId, { x: 70, y: 70 }, PARADE_MIN_ROUTE, PARADE_MAX_ROUTE, 1)).toBeNull();
  });

  it('a started parade closes its route tiles and the surge clears when it is over', () => {
    const { world } = makeTown();
    const ev = startCityEvent(world, 'parade', world.tiles[58][50]);
    expect(ev).not.toBeNull();
    expect(ev!.route!.length).toBeGreaterThanOrEqual(PARADE_MIN_ROUTE);
    const first = ev!.route![0];
    const seen: CityEventPhase[] = [];
    let peak = 0;
    const maxParadeTicks = ANNOUNCE_TICKS + ARRIVE_TICKS + Math.max(liveTicksFor('parade'), ev!.route!.length * 3 + 24) + EGRESS_TICKS + 8;
    for (let i = 0; i < maxParadeTicks && !seen.includes('done'); i++) {
      tick(world);
      const live = world.events!.find((e) => e.id === ev!.id)!;
      if (seen[seen.length - 1] !== live.phase) seen.push(live.phase);
      peak = Math.max(peak, world.tiles[first.y][first.x].eventSurgeLoad ?? 0);
    }
    expect(seen).toEqual(['announced', 'arriving', 'live', 'egress', 'done']);
    expect(peak).toBeGreaterThan(0);
    tick(world, 2);
    expect(world.tiles[first.y][first.x].eventSurgeLoad ?? 0).toBe(0);
    expect(paradeRoadLoads(world).length).toBe(0);
  }, 60_000);
});

describe('who gets events', () => {
  it('rival civs keep their legacy venue surge schedule clean and never leak player issues or crime', () => {
    const { world, civId } = makeTown();
    const rival = world.civs.find((c) => c.id !== civId)!;
    rival.isAlive = true;
    for (let y = 70; y <= 76; y++) for (let x = 44; x <= 56; x++) world.tiles[y][x].ownerCivId = rival.id;
    setStruct(world, 50, 72, 'stadium', rival.id);
    tick(world, 30);
    const rivalEvents = (world.events ?? []).filter((e) => e.civId === rival.id);
    expect(rivalEvents.every((e) => e.issues.length === 0)).toBe(true);
    const rivalEntry = rival.tourism?.activeEventSurges.find((v) => v.x === 50 && v.y === 72);
    expect(rivalEntry?.eventPhase).toBeUndefined();
  });

  it('a venue still under construction hosts nothing', () => {
    const { world, civId } = makeTown();
    const lonely = setStruct(world, 46, 68, 'stadium', civId);
    for (let i = 0; i < 14; i++) {
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) world.tiles[68 + dy][46 + dx].buildProgress = 10;
      tick(world);
    }
    const entry = world.getChosenCiv().tourism!.activeEventSurges.find((v) => v.x === lonely.x && v.y === lonely.y);
    expect(entry?.eventPhase).toBeUndefined();
    expect(entry?.phase).toBe('idle');
    expect((world.events ?? []).some((e) => e.x === lonely.x && e.y === lonely.y)).toBe(false);
  });
});

describe('cooldowns and limits', () => {
  it('waits a cooldown after a game before the next one', () => {
    const { world } = makeTown();
    runUntil(world, 'done');
    const entry = world.getChosenCiv().tourism!.activeEventSurges.find((v) => v.structure === 'stadium')!;
    expect(entry.eventPhase).toBeUndefined();
    expect(entry.phase).toBe('idle');
    expect(entry.ticksRemaining).toBeGreaterThanOrEqual(VENUE_COOLDOWN_TICKS - 1);
  }, 60_000);

  it('never runs more than the allowed number of big events at once', () => {
    const { world, civId } = makeTown();
    setStruct(world, 66, 56, 'stadium', civId);
    setStruct(world, 70, 56, 'stadium', civId);
    setStruct(world, 74, 56, 'opera_house', civId);
    let peak = 0;
    for (let i = 0; i < 60; i++) {
      tick(world);
      const live = (world.events ?? []).filter((e) => e.phase !== 'done' && e.kind !== 'exhibition').length;
      peak = Math.max(peak, live);
      expect(live).toBeLessThanOrEqual(MAX_BIG_EVENTS);
    }
    expect(peak).toBeGreaterThan(0);
  });

  it('is deterministic: two identical towns play out identically', () => {
    const a = makeTown();
    const b = makeTown();
    tick(a.world, 25);
    tick(b.world, 25);
    expect(b.world.getChosenCiv().tourism).toEqual(a.world.getChosenCiv().tourism);
    expect((b.world.events ?? []).map((e) => [e.id, e.phase, e.attendance])).toEqual(
      (a.world.events ?? []).map((e) => [e.id, e.phase, e.attendance])
    );
  });
});

describe('saving', () => {
  it('a game saved in the middle of an event carries on after loading', () => {
    const { world } = makeTown();
    const ev = runUntil(world, 'arriving');
    expect(ev).toBeDefined();
    const restored = WorldState.deserialize(world.serialize());
    expect(restored.events ?? []).toEqual([]);
    tick(world);
    tick(restored);
    const same = restored.events?.find((e) => e.id === ev!.id);
    expect(same).toBeDefined();
    expect(same!.attendance).toBe(ev!.attendance);
    expect(same!.phase).toBe(world.events!.find((e) => e.id === ev!.id)!.phase);
    expect(restored.getChosenCiv().tourism).toEqual(world.getChosenCiv().tourism);
  });
});

describe('exhibitions', () => {
  it('a museum can host an exhibition with a small crowd', () => {
    const { world, civId } = makeTown();
    const museum = setStruct(world, 50, 64, 'museum', civId);
    const ev = startCityEvent(world, 'exhibition', museum);
    expect(ev).not.toBeNull();
    expect(ev!.kind).toBe('exhibition');
    expect(ev!.attendance).toBeLessThanOrEqual(eventCapacity('museum'));
    const done = runUntil(world, 'done', ANNOUNCE_TICKS + ARRIVE_TICKS + liveTicksFor('exhibition') + EGRESS_TICKS + 12);
    expect(done).toBeDefined();
  }, 60_000);
});

describe('news and views', () => {
  it('shows the event in the bottom Gazette ticker with venue focus, and lists issues with fixes in City Hall', () => {
    const { world, civId, stadium } = makeTown({ roads: false });
    startCityEvent(world, 'football_game', stadium);
    runUntil(world, 'egress');
    const heads = generateCityHeadlines(world);
    const evHead = heads.find((h) => h.id.startsWith('event-'));
    expect(evHead).toBeDefined();
    expect(evHead!.focusTile).toEqual({ x: 60, y: 56 });
    const html = renderEvents(world.events, world.getChosenCiv().tourism?.activeEventSurges, civId);
    expect(html).toContain('What to do');
    expect(html).toContain('data-event-jump="60,56"');
    expect(renderEvents([], [], civId)).toContain('No events on right now');
  }, 60_000);
});

describe('review fixes', () => {
  it('restoreFromSnapshot clears non-parade events and incidents while persisting active parades', () => {
    const { world } = makeTown();
    const parade = startCityEvent(world, 'parade', world.tiles[58][50]);
    expect(parade).not.toBeNull();
    world.events!.push({
      ...parade!,
      id: 999999,
      kind: 'exhibition',
    });
    world.incidents = [{ id: 1 } as never];
    const snap = world.toSnapshot();
    world.restoreFromSnapshot(snap, true);
    expect(world.events?.map((e) => e.id)).toEqual([parade!.id]);
    expect(world.incidents).toEqual([]);
    tick(world, 5);
    expect((world.events ?? []).filter((e) => e.kind === 'exhibition')).toEqual([]);
  });

  it('drops AI police cars from an old save on restore', () => {
    const { world, civId } = makeTown();
    const mk = (id: number, civ: number) => ({ ...(world.units[0] ?? {}), id, civId: civ, role: 'police_car' }) as never;
    const snap = world.toSnapshot();
    snap.units = [mk(9001, civId), mk(9002, civId + 7)];
    world.restoreFromSnapshot(snap, true);
    const cars = world.units.filter((u) => u.role === 'police_car');
    expect(cars.map((u) => u.civId)).toEqual([civId]);
  });

  it('with the crisis switch off, stacked parade and venue surges never pass the relaxed cap', () => {
    const { world } = makeTown();
    startCityEvent(world, 'football_game', world.tiles[56][60]);
    runUntil(world, 'egress');
    const parade = startCityEvent(world, 'parade', world.tiles[58][50])!;
    parade.phase = 'live';
    parade.attendance = 20000;
    world.setCrisisSettings({ enabled: false });
    tick(world);
    let max = 0;
    let surged = 0;
    for (const row of world.tiles) for (const t of row) {
      const v = t.eventSurgeLoad ?? 0;
      if (v > 0) surged++;
      max = Math.max(max, v);
    }
    expect(surged).toBeGreaterThan(0);
    expect(max).toBeLessThanOrEqual(12);
  });

  it('paradeRoadLoads lists each tile once and never exceeds the relaxed cap', () => {
    const { world } = makeTown();
    const ev = startCityEvent(world, 'parade', world.tiles[58][50])!;
    expect(ev).not.toBeNull();
    ev.phase = 'live';
    ev.attendance = 20000;
    const keyOf = (p: { x: number; y: number }) => p.y * MAP_SIZE + p.x;
    const full = paradeRoadLoads(world);
    expect(new Set(full.map(keyOf)).size).toBe(full.length);
    world.setCrisisSettings({ enabled: false });
    const relaxed = paradeRoadLoads(world);
    expect(new Set(relaxed.map(keyOf)).size).toBe(relaxed.length);
    expect(relaxed.length).toBeGreaterThan(0);
    for (const p of relaxed) expect(p.load).toBeLessThanOrEqual(12);
  });

  it('a city below the population gates starts no parade or exhibition', () => {
    const { world } = makeTown({ population: 5 });
    const civ = world.getChosenCiv();
    Object.defineProperty(civ, 'population', { get: () => 5, set: () => {}, configurable: true });
    tick(world, 40);
    expect((world.events ?? []).some((e) => e.kind === 'parade' || e.kind === 'exhibition')).toBe(false);
  });
});
