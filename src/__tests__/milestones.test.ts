/**
 * City milestones (src/sim/milestones.ts): each goal's met / unmet edge, one reward per goal, no reward for what an
 * existing city already meets, and no second payment after save / load.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems, type CitySystemsReport } from '../sim/citySystems.ts';
import { computeHappiness } from '../sim/happiness.ts';
import { MILESTONES, getMilestoneProgress, stepMilestonesTick } from '../sim/milestones.ts';
import type { MapPreset, StructureType, TransitLine } from '../types.ts';

const IDS = [
  'busy_town',
  'third_age',
  'open_for_business',
  'lights_and_taps',
  'full_granaries',
  'green_streets',
  'all_aboard',
  'safe_streets',
  'happy_city',
  'job_for_everyone',
  'grand_wonder',
  'deep_coffers',
  'big_city',
  'great_metropolis',
] as const;
type Id = (typeof IDS)[number];

interface City {
  world: WorldState;
  civ: ReturnType<WorldState['getChosenCiv']>;
  report: CitySystemsReport;
  mood: { score: number };
}

/** A starter world with nothing earned, already checked once, whose city report and mood the test can set. */
function city(): City {
  const world = new WorldState('living_pantheon', 11);
  const civ = world.getChosenCiv();
  civ.milestones = {};
  // A tick on which every goal is checked (the costly ones run every fifth).
  world.totalTicks = 5;
  const report = evaluateCitySystems(world).get(civ.id)!;
  Object.assign(report, {
    jobsAvailable: 0,
    workforce: 100,
    powerStageActive: true,
    waterStageActive: true,
    poweredPct: 0,
    wateredPct: 0,
  });
  report.demographics!.parkAccessPct = 0;
  const mood = computeHappiness(world, civ, report);
  mood.score = 0;
  civ.population = 100;
  civ.era = 1;
  civ.food = 0;
  civ.gold = 0;
  civ.wonderBuilt = false;
  world.transitLines = [];
  return { world, civ, report, mood };
}

const line = (civId: number, n: number): TransitLine => ({ id: `line-${n}`, civId }) as TransitLine;

function progress(c: City, id: Id) {
  const p = getMilestoneProgress(c.world, c.civ).find((m) => m.def.id === id);
  if (!p) throw new Error(`no milestone ${id}`);
  return p;
}

const step = (c: City): string[] => stepMilestonesTick(c.world, c.civ)?.ids ?? [];

describe('the milestone list', () => {
  it('has each goal once, in order, with a plain title, goal and a reward', () => {
    expect(MILESTONES.map((m) => m.id)).toEqual([...IDS]);
    for (const m of MILESTONES) {
      expect(m.title.length).toBeGreaterThan(3);
      expect(m.title.length).toBeLessThanOrEqual(32);
      expect(m.goal).toMatch(/\.$/);
      expect(m.goal).not.toMatch(/_|Pct|civ\./);
      const { gold = 0, faith = 0, lore = 0 } = m.reward;
      expect(gold + faith + lore).toBeGreaterThan(0);
    }
  });
});

describe('each goal flips at its threshold', () => {
  const cases: Array<[Id, (c: City) => void, (c: City) => void]> = [
    ['busy_town', (c) => (c.civ.population = 399), (c) => (c.civ.population = 400)],
    ['third_age', (c) => (c.civ.era = 2), (c) => (c.civ.era = 3)],
    ['open_for_business', (c) => (c.report.jobsAvailable = 149), (c) => (c.report.jobsAvailable = 150)],
    [
      'lights_and_taps',
      (c) => Object.assign(c.report, { poweredPct: 100, wateredPct: 94 }) && (c.civ.population = 500),
      (c) => Object.assign(c.report, { poweredPct: 95, wateredPct: 95 }) && (c.civ.population = 500),
    ],
    ['full_granaries', (c) => (c.civ.food = 4999.9), (c) => (c.civ.food = 5000)],
    [
      'green_streets',
      (c) => (c.report.demographics!.parkAccessPct = 74) && (c.civ.population = 500),
      (c) => (c.report.demographics!.parkAccessPct = 75) && (c.civ.population = 500),
    ],
    [
      'all_aboard',
      (c) => (c.world.transitLines = [line(c.civ.id, 1), line(c.civ.id + 1, 2)]),
      (c) => (c.world.transitLines = [line(c.civ.id, 1), line(c.civ.id, 2)]),
    ],
    [
      'happy_city',
      (c) => (c.mood.score = 74) && (c.civ.population = 1000),
      (c) => (c.mood.score = 75) && (c.civ.population = 1000),
    ],
    [
      'job_for_everyone',
      (c) => Object.assign(c.report, { jobsAvailable: 999, workforce: 1000 }) && (c.civ.population = 1000),
      (c) => Object.assign(c.report, { jobsAvailable: 1000, workforce: 1000 }) && (c.civ.population = 1000),
    ],
    ['grand_wonder', (c) => (c.civ.wonderBuilt = false), (c) => (c.civ.wonderBuilt = true)],
    ['deep_coffers', (c) => (c.civ.gold = 99_999), (c) => (c.civ.gold = 100_000)],
    ['big_city', (c) => (c.civ.population = 4999), (c) => (c.civ.population = 5000)],
    ['great_metropolis', (c) => (c.civ.population = 9999), (c) => (c.civ.population = 10_000)],
  ];

  it.each(cases)('%s', (id, below, at) => {
    const c = city();
    below(c);
    const open = progress(c, id);
    expect(open.have).toBeLessThan(open.need);
    expect(open.earnedYear).toBeUndefined();
    expect(step(c)).not.toContain(id);

    at(c);
    expect(progress(c, id).have).toBe(progress(c, id).need);
    expect(step(c)).toContain(id);
    expect(c.civ.milestones![id]).toBe(c.world.paceYear);
    expect(progress(c, id).earnedYear).toBe(c.world.paceYear);
  });

  it.each([
    ['lights_and_taps', 500],
    ['green_streets', 500],
    ['happy_city', 1000],
    ['job_for_everyone', 1000],
  ] as Array<[Id, number]>)('%s needs %i residents, and the bar is not full before that', (id, residents) => {
    const c = city();
    Object.assign(c.report, { poweredPct: 100, wateredPct: 100, jobsAvailable: 5000, workforce: 100 });
    c.report.demographics!.parkAccessPct = 100;
    c.mood.score = 100;
    c.civ.population = residents - 1;
    expect(progress(c, id).have).toBeLessThan(progress(c, id).need);
    expect(step(c)).not.toContain(id);
    c.civ.population = residents;
    expect(step(c)).toContain(id);
  });

  it('does not count power and water before the town needs them', () => {
    const c = city();
    Object.assign(c.report, { powerStageActive: false, poweredPct: 100, wateredPct: 100 });
    c.civ.population = 900;
    expect(step(c)).not.toContain('lights_and_taps');
  });
});

/** A block of 200 finished apartments with a matching population, and optionally the two stations beside it. */
function neighbourhood(stations: StructureType[], tick = 5): City {
  const world = new WorldState('living_pantheon', 5);
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.milestones = {};
  civ.era = 3;
  for (let y = 20; y < 60; y++) {
    for (let x = 20; x < 60; x++) {
      Object.assign(world.tiles[y][x], {
        elevation: 1,
        terrain: 'grass',
        structure: 'none',
        zone: 'none',
        multiTileOrigin: null,
        multiTileSize: null,
        ownerCivId: civ.id,
        buildProgress: 0,
      });
    }
  }
  const put = (x: number, y: number, structure: StructureType) =>
    Object.assign(world.tiles[y][x], { structure, buildProgress: 100, level: 1 });
  for (let y = 30; y < 34; y++) for (let x = 30; x < 50; x++) put(x, y, 'house');
  // Three of each, on both sides of the homes, so capacity is never what limits the cover.
  stations.forEach((s, i) => {
    for (let k = 0; k < 3; k++) {
      put(31 + k * 7 + i * 2, 34, s);
      put(31 + k * 7 + i * 2, 29, s);
    }
  });
  civ.population = 1000;
  civ.residents = 1000;
  world.totalTicks = tick;
  const report = evaluateCitySystems(world).get(civ.id)!;
  const mood = computeHappiness(world, civ, report);
  return { world, civ, report, mood };
}

describe('safe streets', () => {
  it('needs both fire and police to reach 80% of residents', () => {
    const none = neighbourhood([]);
    expect(progress(none, 'safe_streets')).toMatchObject({ have: 0, need: 80 });
    const fireOnly = neighbourhood(['fire_station']);
    expect(progress(fireOnly, 'safe_streets').have).toBe(0);
    expect(stepMilestonesTick(fireOnly.world, fireOnly.civ)?.ids ?? []).not.toContain('safe_streets');

    const both = neighbourhood(['fire_station', 'police_station']);
    expect(progress(both, 'safe_streets').have).toBe(80);
    expect(stepMilestonesTick(both.world, both.civ)?.ids).toContain('safe_streets');
  });

  it('is not met by a covered hamlet', () => {
    const c = neighbourhood(['fire_station', 'police_station']);
    c.civ.population = 999;
    expect(progress(c, 'safe_streets').have).toBeLessThan(80);
  });
});

describe('the costly fire and police check', () => {
  it('waits for every fifth tick once the city has been checked', () => {
    const c = neighbourhood(['fire_station', 'police_station'], 9);
    expect(stepMilestonesTick(c.world, c.civ)?.ids ?? []).not.toContain('safe_streets');
    c.world.totalTicks = 10;
    expect(stepMilestonesTick(c.world, c.civ)?.ids).toContain('safe_streets');
  });
});

describe('rewards', () => {
  it('pays each goal once', () => {
    const c = city();
    c.civ.population = 400;
    c.civ.gold = 10;
    const def = MILESTONES.find((m) => m.id === 'busy_town')!;
    const notice = stepMilestonesTick(c.world, c.civ);
    expect(notice).toEqual({ civId: c.civ.id, ids: ['busy_town'], backfill: false });
    expect(c.civ.gold).toBe(10 + def.reward.gold!);
    expect(stepMilestonesTick(c.world, c.civ)).toBeNull();
    expect(c.civ.gold).toBe(10 + def.reward.gold!);
    // Losing and regaining the goal does not pay again.
    c.civ.population = 10;
    stepMilestonesTick(c.world, c.civ);
    c.civ.population = 400;
    expect(stepMilestonesTick(c.world, c.civ)).toBeNull();
    expect(c.civ.gold).toBe(10 + def.reward.gold!);
  });

  it('pays Gold, Lore and Faith, raising maxFaith and preserving excess Faith via soft overflow', () => {
    const c = city();
    c.civ.wonderBuilt = true;
    c.civ.knowledge = 7;
    const prevCap = c.world.maxFaith;
    const startFaith = prevCap - 1;
    c.world.faith = startFaith;
    const def = MILESTONES.find((m) => m.id === 'grand_wonder')!;
    expect(def.reward.lore).toBeGreaterThan(0);
    expect(def.reward.faith).toBeGreaterThan(1);
    expect(step(c)).toEqual(['grand_wonder']);
    expect(c.civ.knowledge).toBe(7 + def.reward.lore!);
    expect(c.world.maxFaith).toBeGreaterThan(prevCap);
    expect(c.world.faith).toBe(startFaith + def.reward.faith!);
    expect(c.world.faith).toBeGreaterThan(c.world.maxFaith);
  });

  it('reading progress changes nothing', () => {
    const c = city();
    c.civ.population = 20_000;
    c.civ.gold = 90_000;
    getMilestoneProgress(c.world, c.civ);
    expect(c.civ.milestones).toEqual({});
    expect(c.civ.gold).toBe(90_000);
  });
});

describe('first check of a city', () => {
  it('records what an existing city already meets without paying', () => {
    const c = city();
    delete c.civ.milestones;
    c.civ.population = 6000;
    c.civ.gold = 130_000;
    c.civ.knowledge = 50;
    const faith = c.world.faith;
    const notice = stepMilestonesTick(c.world, c.civ)!;
    expect(notice.backfill).toBe(true);
    expect(notice.ids).toEqual(['busy_town', 'deep_coffers', 'big_city']);
    expect([c.civ.gold, c.civ.knowledge, c.world.faith]).toEqual([130_000, 50, faith]);
    expect(Object.keys(c.civ.milestones!)).toEqual(notice.ids);
    expect(stepMilestonesTick(c.world, c.civ)).toBeNull();
  });

  it('checks fire and police cover on the first check, whatever the tick', () => {
    // Tick 1 is not one of the every-fifth ticks the map walk normally waits for.
    const c = neighbourhood(['fire_station', 'police_station'], 1);
    delete c.civ.milestones;
    expect(stepMilestonesTick(c.world, c.civ)?.ids).toContain('safe_streets');
  });

  it('pays later goals normally when the first check found nothing', () => {
    const c = city();
    delete c.civ.milestones;
    expect(stepMilestonesTick(c.world, c.civ)).toBeNull();
    expect(c.civ.milestones).toEqual({});
    c.civ.population = 400;
    expect(stepMilestonesTick(c.world, c.civ)?.backfill).toBe(false);
    expect(c.civ.gold).toBeGreaterThan(0);
  });

  it.each([
    ['living_pantheon', 1],
    ['living_pantheon', 7],
    ['archipelago_realms', 2026],
    ['twin_continents', 3],
    ['volcanic_caldera', 4],
  ] as Array<[MapPreset, number]>)('gives a new %s city (seed %i) nothing on its first tick', (preset, seed) => {
    const world = new WorldState(preset, seed);
    expect(world.getChosenCiv().milestones).toBeUndefined();
    world.stepWorldTick();
    expect(world.getChosenCiv().milestones).toEqual({});
    expect(world.milestoneNotices).toEqual([]);
  });
});

describe('save and load', () => {
  function earnedWorld(): City {
    const c = city();
    c.civ.population = 400;
    c.civ.residents = 400;
    stepMilestonesTick(c.world, c.civ);
    return c;
  }

  it('does not pay again after serialize / deserialize', () => {
    const c = earnedWorld();
    const loaded = WorldState.deserialize(c.world.serialize());
    const civ = loaded.getChosenCiv();
    expect(civ.milestones).toEqual(c.civ.milestones);
    civ.population = 400;
    const gold = civ.gold;
    expect(stepMilestonesTick(loaded, civ)).toBeNull();
    expect(civ.gold).toBe(gold);
  });

  it('backfills a save from before milestones without paying', () => {
    const c = earnedWorld();
    const payload = JSON.parse(c.world.serialize());
    for (const saved of payload.civs) delete saved.milestones;
    const loaded = WorldState.deserialize(JSON.stringify(payload));
    const civ = loaded.getChosenCiv();
    expect(civ.milestones).toBeUndefined();
    civ.population = 400;
    const gold = civ.gold;
    const notice = stepMilestonesTick(loaded, civ)!;
    expect(notice.backfill).toBe(true);
    expect(notice.ids).toContain('busy_town');
    expect(civ.gold).toBe(gold);
  });
});
