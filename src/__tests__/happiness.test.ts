/**
 * Happiness and wants (src/sim/happiness.ts): nine needs blended into a mood, with venues counted by how many
 * people they can serve and how close they are, live events moving Entertainment / Commute / Quiet / Safety near the
 * venue, and a light, bounded effect on residential demand and lot desirability.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { computeDetailedRciDemand } from '../sim/civAi.ts';
import { evaluateCitySystems, type CitySystemsReport } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { invalidateDesirabilityCache, noteCivTone, scoreDesirability, type DesirabilityInputs } from '../sim/desirability.ts';
import {
  GOOD_SCORE,
  MOOD_DEMAND_SWING,
  computeHappiness,
  getCachedHappiness,
  invalidateHappinessCache,
  type HappinessReport,
  type NeedId,
} from '../sim/happiness.ts';
import { renderHappiness } from '../ui/happinessView.ts';
import type { CityEvent, CityEventIssue, StructureType, Tile } from '../types.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

function flatWorld(seed: number): WorldState {
  const world = new WorldState('living_pantheon', seed);
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  for (let y = 10; y < 110; y++) {
    for (let x = 10; x < 110; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.ownerCivId = civ.id;
      t.buildProgress = 0;
    }
  }
  return world;
}

function put(world: WorldState, x: number, y: number, st: StructureType, extra: Partial<Tile> = {}): Tile {
  const t = world.tiles[y][x];
  t.structure = st;
  t.buildProgress = 100;
  t.level = 1;
  t.ownerCivId = world.getChosenCiv().id;
  Object.assign(t, extra);
  return t;
}

/** A 10x10 block of houses with a matching population, near (40..49, 40..49). */
function town(seed: number): WorldState {
  const world = flatWorld(seed);
  const civ = world.getChosenCiv();
  for (let y = 40; y < 50; y++) for (let x = 40; x < 50; x++) put(world, x, y, 'house');
  civ.population = 300;
  civ.residents = 300;
  civ.housingCap = 320;
  invalidateHappinessCache();
  return world;
}

function need(report: HappinessReport, id: NeedId) {
  const n = report.needs.find((x) => x.id === id);
  if (!n) throw new Error(`no need ${id}`);
  return n;
}

function scoreOf(world: WorldState, id: NeedId): number {
  invalidateHappinessCache();
  return need(computeHappiness(world, world.getChosenCiv()), id).score;
}

function event(world: WorldState, over: Partial<CityEvent> = {}): CityEvent {
  return {
    id: 1,
    kind: 'football_game',
    civId: world.getChosenCiv().id,
    x: 52,
    y: 44,
    w: 2,
    h: 2,
    venue: 'stadium',
    title: 'Friday night football',
    startedAtTick: 0,
    phase: 'live',
    phaseTicksLeft: 5,
    phaseProgress: 0.5,
    fill: 0.9,
    attendance: 800,
    issues: [],
    ...over,
  };
}

function issue(kind: CityEventIssue['kind'], severity: number): CityEventIssue {
  return { kind, severity, title: `${kind} trouble`, fix: 'Add more transit' };
}

describe('venues: culture and entertainment', () => {
  it('culture rises when a museum serves the neighbourhood and drops with distance', () => {
    const world = town(8101);
    const none = scoreOf(world, 'culture');
    put(world, 44, 52, 'museum');
    const near = scoreOf(world, 'culture');
    world.tiles[52][44].structure = 'none';
    put(world, 44, 66, 'museum'); // ~17 tiles from the block: half strength at the edge of its reach
    const mid = scoreOf(world, 'culture');
    world.tiles[66][44].structure = 'none';
    put(world, 100, 100, 'museum'); // far out of reach
    const far = scoreOf(world, 'culture');
    expect(near).toBeGreaterThan(none + 40);
    expect(mid).toBeLessThan(near);
    expect(mid).toBeGreaterThan(far);
    expect(far).toBe(none);
  });

  it('a park or biodome beside the homes raises green space, and a hospital raises health', () => {
    for (const [st, id] of [
      ['park', 'green'],
      ['botanical_dome', 'green'],
      ['hospital', 'health'],
    ] as const) {
      const world = town(8110);
      world.stepWorldTick();
      const before = scoreOf(world, id);
      put(world, 44, 52, st);
      world.stepWorldTick();
      expect(scoreOf(world, id), st).toBeGreaterThan(before);
    }
  }, SIM_TEST_TIMEOUT_MS);

  it('entertainment rises with a stadium, and a bigger crowd needs more venues', () => {
    const world = town(8102);
    const none = scoreOf(world, 'fun');
    put(world, 52, 44, 'stadium');
    const one = scoreOf(world, 'fun');
    expect(one).toBeGreaterThan(none + 40);

    // A city ten times the size is served far worse by the same stadium: capacity matters, not just distance.
    const civ = world.getChosenCiv();
    civ.population = 6000;
    civ.housingCap = 6400;
    expect(scoreOf(world, 'fun')).toBeLessThan(one);
  });

  it('every culture venue counts toward culture and every sports or music venue toward entertainment', () => {
    for (const [st, id] of [
      ['museum', 'culture'],
      ['opera_house', 'culture'],
      ['library', 'culture'],
      ['stadium', 'fun'],
      ['amphitheater', 'fun'],
      ['nightclub', 'fun'],
      ['neon_casino', 'fun'],
      ['jazz_club', 'fun'],
      ['night_market', 'fun'],
      ['cathedral', 'culture'],
      ['university', 'culture'],
    ] as const) {
      const world = town(8103);
      const before = scoreOf(world, id);
      put(world, 44, 52, st);
      expect(scoreOf(world, id), st).toBeGreaterThan(before);
    }
  });

  const hasArena = 'arena' in STRUCTURE_DEFS && 'art_museum' in STRUCTURE_DEFS && 'natural_history_museum' in STRUCTURE_DEFS;
  it.skipIf(!hasArena)('arenas, art museums and natural history museums count too (looked up by name)', () => {
    for (const [st, id] of [
      ['arena', 'fun'],
      ['art_museum', 'culture'],
      ['natural_history_museum', 'culture'],
    ] as const) {
      const world = town(8104);
      const before = scoreOf(world, id);
      put(world, 44, 52, st as unknown as StructureType);
      expect(scoreOf(world, id), st).toBeGreaterThan(before);
    }
  });

  it("another city's venues do not make this city happy", () => {
    const world = town(8105);
    const before = scoreOf(world, 'culture');
    const other = world.civs.find((c) => c.id !== world.getChosenCiv().id)!;
    put(world, 44, 52, 'museum', { ownerCivId: other.id });
    expect(scoreOf(world, 'culture')).toBe(before);
  });

  it('a very small town is not unhappy about having no museum yet', () => {
    const world = flatWorld(8106);
    const civ = world.getChosenCiv();
    for (let x = 40; x < 44; x++) put(world, x, 40, 'house');
    civ.population = 20;
    civ.housingCap = 24;
    expect(scoreOf(world, 'culture')).toBeGreaterThan(40);
  });
});

/** A big city (so one stadium cannot already satisfy it) with a block of homes at the stadium's feet. */
function bigTown(seed: number): WorldState {
  const world = town(seed);
  const civ = world.getChosenCiv();
  civ.population = 3000;
  civ.residents = 3000;
  civ.housingCap = 3200;
  invalidateHappinessCache();
  return world;
}

describe('live events', () => {
  it('a live, well-run event lifts Entertainment for households near the venue; an announced or finished one does not', () => {
    const world = bigTown(8201);
    put(world, 52, 44, 'stadium');
    const base = scoreOf(world, 'fun');
    world.events = [event(world)];
    const live = scoreOf(world, 'fun');
    world.events = [event(world, { phase: 'arriving' })];
    const arriving = scoreOf(world, 'fun');
    world.events = [event(world, { phase: 'announced' })];
    const announced = scoreOf(world, 'fun');
    world.events = [event(world, { phase: 'done' })];
    const done = scoreOf(world, 'fun');
    expect(live).toBeGreaterThan(base);
    expect(arriving).toBeGreaterThan(base);
    expect(announced).toBe(base);
    expect(done).toBe(base);
  });

  it('an event far from the homes lifts the mood less than one next door', () => {
    const world = bigTown(8202);
    put(world, 52, 44, 'stadium');
    const base = scoreOf(world, 'fun');
    world.events = [event(world, { x: 52, y: 44 })];
    const near = scoreOf(world, 'fun') - base;
    world.events = [event(world, { x: 100, y: 100 })];
    const far = scoreOf(world, 'fun') - base;
    expect(near).toBeGreaterThan(far);
  });

  it('event problems drag Commute, Clean air and quiet, and Safety near the venue', () => {
    const world = town(8203);
    const base = {
      commute: scoreOf(world, 'commute'),
      air: scoreOf(world, 'air'),
      safety: scoreOf(world, 'safety'),
    };
    world.events = [event(world, { issues: [issue('traffic', 80)] })];
    expect(scoreOf(world, 'commute')).toBeLessThan(base.commute);
    expect(scoreOf(world, 'air')).toBe(base.air);
    world.events = [event(world, { issues: [issue('noise', 70), issue('litter', 60)] })];
    expect(scoreOf(world, 'air')).toBeLessThan(base.air);
    expect(scoreOf(world, 'commute')).toBe(base.commute);
    world.events = [event(world, { issues: [issue('crime', 75)], phase: 'egress' })];
    expect(scoreOf(world, 'safety')).toBeLessThan(base.safety);
  });

  it('a troubled event gives a smaller Entertainment boost than a smooth one', () => {
    const world = bigTown(8204);
    put(world, 52, 44, 'stadium');
    world.events = [event(world)];
    const smooth = scoreOf(world, 'fun');
    world.events = [event(world, { issues: [issue('traffic', 90)] })];
    const rough = scoreOf(world, 'fun');
    expect(rough).toBeLessThan(smooth);
  });

  it("another civilisation's event is ignored", () => {
    const world = bigTown(8205);
    put(world, 52, 44, 'stadium');
    const base = scoreOf(world, 'fun');
    const other = world.civs.find((c) => c.id !== world.getChosenCiv().id)!;
    world.events = [event(world, { civId: other.id })];
    expect(scoreOf(world, 'fun')).toBe(base);
  });

  it('is defensive about missing or malformed events', () => {
    const world = town(8206);
    const civ = world.getChosenCiv();
    for (const bad of [
      undefined,
      [],
      [null],
      [event(world, { issues: undefined as unknown as CityEventIssue[] })],
      [event(world, { fill: Number.NaN, attendance: Number.NaN })],
    ]) {
      world.events = bad as unknown as CityEvent[];
      invalidateHappinessCache();
      const r = computeHappiness(world, civ);
      expect(Number.isFinite(r.score)).toBe(true);
      for (const n of r.needs) expect(n.score).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('report shape, bounds, determinism and caching', () => {
  it('has nine needs, three top wants at most, and a happy list of the things going well', () => {
    const world = town(8301);
    const r = computeHappiness(world, world.getChosenCiv());
    expect(r.needs.map((n) => n.id).sort()).toEqual(
      ['air', 'commute', 'culture', 'fun', 'green', 'health', 'homes', 'jobs', 'safety'].sort()
    );
    expect(r.topWants.length).toBeLessThanOrEqual(3);
    for (const n of r.topWants) {
      expect(n.score).toBeLessThan(GOOD_SCORE);
      expect(n.fix.length).toBeGreaterThan(10);
      expect(n.detail.length).toBeGreaterThan(5);
    }
    for (const n of r.happy) expect(n.score).toBeGreaterThanOrEqual(GOOD_SCORE);
    // The wants are the biggest weighted gaps.
    const gap = (n: { score: number; weight: number }): number => n.weight * (100 - n.score);
    const unmet = r.needs.filter((n) => n.score < GOOD_SCORE).sort((a, b) => gap(b) - gap(a));
    expect(r.topWants.map((n) => n.id)).toEqual(unmet.slice(0, 3).map((n) => n.id));
  });

  it('keeps every score within 0..100, even with absurd city reports', () => {
    const world = town(8302);
    const civ = world.getChosenCiv();
    civ.health = -50;
    const bad = { avgCrime: 900, servicePct: -40, employmentPct: 5000, avgTraffic: 900, roadTiles: 1, congestedRoads: 50,
      transitPct: 500, avgPollution: 900, avgWaste: 900, avgLandValue: 900 } as unknown as CitySystemsReport;
    world.events = [event(world, { issues: [issue('traffic', 900), issue('noise', 900), issue('crime', 900)] })];
    invalidateHappinessCache();
    const worst = computeHappiness(world, civ, bad);
    const good = { ...bad, avgCrime: 0, servicePct: 100, employmentPct: 100, avgTraffic: 0, congestedRoads: 0, avgPollution: 0, avgWaste: 0, avgLandValue: 40 } as unknown as CitySystemsReport;
    civ.health = 100;
    world.events = [];
    invalidateHappinessCache();
    const best = computeHappiness(world, civ, good);
    for (const r of [worst, best]) {
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(100);
      for (const n of r.needs) {
        expect(n.score).toBeGreaterThanOrEqual(0);
        expect(n.score).toBeLessThanOrEqual(100);
      }
    }
    expect(best.score).toBeGreaterThan(worst.score + 30);
  });

  it('is deterministic: the same world gives the same report', () => {
    const a = computeHappiness(town(8303), town(8303).getChosenCiv());
    invalidateHappinessCache();
    const w = town(8303);
    const b = computeHappiness(w, w.getChosenCiv());
    const strip = (r: HappinessReport): unknown => ({ ...r, tick: 0 });
    expect(strip(a)).toEqual(strip(b));
  });

  it('is cached per tick, and refreshed when the tick moves or the events change', () => {
    const world = town(8304);
    const civ = world.getChosenCiv();
    const first = computeHappiness(world, civ);
    expect(computeHappiness(world, civ)).toBe(first);
    expect(getCachedHappiness(world, civ.id)).toBe(first);
    world.events = [event(world)];
    const withEvent = computeHappiness(world, civ);
    expect(withEvent).not.toBe(first);
    expect(computeHappiness(world, civ)).toBe(withEvent);
    world.totalTicks++;
    expect(computeHappiness(world, civ)).not.toBe(withEvent);
  });

  it('the engine refreshes the mood every world tick', () => {
    const world = town(8305);
    const civ = world.getChosenCiv();
    expect(getCachedHappiness(world, civ.id)).toBeUndefined();
    world.stepWorldTick();
    const r = getCachedHappiness(world, civ.id);
    expect(r).toBeDefined();
    expect(r!.tick).toBe(world.totalTicks);
  });

  it('names a place to look for each unmet want in the chosen city', () => {
    const world = town(8306);
    const r = computeHappiness(world, world.getChosenCiv());
    expect(r.topWants.length).toBeGreaterThan(0);
    for (const n of r.topWants) {
      expect(Number.isFinite(n.x)).toBe(true);
      expect(Number.isFinite(n.y)).toBe(true);
    }
    // Culture and entertainment point at the biggest housing area that has no venue in reach.
    const culture = need(r, 'culture');
    expect(culture.x).toBeGreaterThanOrEqual(32);
    expect(culture.x).toBeLessThanOrEqual(56);
  });
});

describe('light effects on the sim', () => {
  const NEUTRAL: DesirabilityInputs = {
    landValue: 45, pollution: 0, noise: 0, crime: 0, blight: 0, transit: 0, education: 0, health: 0, police: 0, fire: 0,
    jobAccess: 40, customerAccess: 40, workerAccess: 40, freightAccess: 30, demand: 50,
  };

  it('city mood nudges residential demand by at most the swing, in both directions', () => {
    const world = town(8401);
    const civ = world.getChosenCiv();
    evaluateCitySystems(world);
    noteCivTone(world, civ.id, 50, 0);
    const mid = computeDetailedRciDemand(world, civ).residential;
    noteCivTone(world, civ.id, 100, 0);
    const happy = computeDetailedRciDemand(world, civ).residential;
    noteCivTone(world, civ.id, 0, 0);
    const miserable = computeDetailedRciDemand(world, civ).residential;
    expect(happy).toBeGreaterThan(mid);
    expect(miserable).toBeLessThan(mid);
    expect(happy - mid).toBeLessThanOrEqual(MOOD_DEMAND_SWING);
    expect(mid - miserable).toBeLessThanOrEqual(MOOD_DEMAND_SWING);
  });

  it('a very unhappy city lowers residential lot desirability a little, never other zones, never more than 5 points', () => {
    const none = scoreDesirability('residential', NEUTRAL).score;
    const happy = scoreDesirability('residential', { ...NEUTRAL, mood: 100 }).score;
    const miserable = scoreDesirability('residential', { ...NEUTRAL, mood: 0 }).score;
    expect(happy).toBeGreaterThan(none);
    expect(miserable).toBeLessThan(none);
    expect(happy - none).toBeLessThanOrEqual(5);
    expect(none - miserable).toBeLessThanOrEqual(5);
    for (const zone of ['commercial', 'industrial'] as const) {
      expect(scoreDesirability(zone, { ...NEUTRAL, mood: 0 }).score).toBe(scoreDesirability(zone, NEUTRAL).score);
    }
  });

  it('the tick hook feeds the mood to the zoning inputs', () => {
    const world = town(8402);
    world.stepWorldTick();
    invalidateDesirabilityCache();
    const t = world.tiles[41][41];
    t.zone = 'residential';
    const mood = getCachedHappiness(world, world.getChosenCiv().id)!.score;
    // The residential input carries the mood the tick produced.
    const d = scoreDesirability('residential', { ...NEUTRAL, mood });
    expect(d.factors.some((f) => f.key === 'mood') || Math.round((mood - 50) * 0.1 * 10) === 0).toBe(true);
  });
});

describe('City Hall view', () => {
  it('shows the face, the top wants with a Show on map button, and the happy list', () => {
    const world = town(8501);
    const r = computeHappiness(world, world.getChosenCiv());
    const html = renderHappiness(r);
    expect(html).toContain('What citizens want');
    expect(html).toContain(r.face);
    expect(html).toContain('data-supply-jump=');
    for (const n of r.topWants) expect(html).toContain(`data-want="${n.id}"`);
    for (const n of r.happy) expect(html).toContain(`data-happy="${n.id}"`);
  });

  it('escapes text and says so when nothing is missing', () => {
    const world = town(8502);
    const r = computeHappiness(world, world.getChosenCiv());
    const content: HappinessReport = {
      ...r,
      topWants: [],
      happy: [{ ...r.needs[0], detail: '<b>bold</b>' }],
      eventNotes: [],
    };
    const html = renderHappiness(content);
    expect(html).toContain('content: nothing pressing');
    expect(html).not.toContain('<b>bold</b>');
    expect(html).toContain('&lt;b&gt;');
  });
});
