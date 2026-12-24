/**
 * Hurricanes come ashore on the player's own coast, warn long enough to choose a plan, and the warning card says how
 * much is in the path. The HUD test drives the real `HudView` over a stub `document`, as coalHud.test.ts does.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { stepCascadingDisastersTick } from '../sim/disasters.ts';
import { WorldState } from '../sim/engine.ts';
import {
  DISASTER_WARNING_TICKS,
  DISASTER_WARNING_TICKS_BY_KIND,
  hurricaneExposure,
  pickHurricaneLandfall,
  stepTelegraphedDisasterTick,
} from '../sim/telegraphedDisasters.ts';
import { HudView } from '../ui/hud.ts';
import type { Coord, TelegraphedDisasterKind, Tile } from '../types.ts';

const isWater = (t: Tile | undefined): boolean => t?.terrain === 'water' || t?.terrain === 'deep_water';

function waterWithin(w: WorldState, c: Coord, reach: number): boolean {
  for (let y = c.y - reach; y <= c.y + reach; y++) {
    for (let x = c.x - reach; x <= c.x + reach; x++) if (isWater(w.tiles[y]?.[x])) return true;
  }
  return false;
}

/** The starter coast city: its town stands a few tiles from the sea. */
const coastWorld = (): WorldState => new WorldState('living_pantheon', 4101);

/** The same city with every body of water filled in. */
function landlockedWorld(): WorldState {
  const w = coastWorld();
  for (const row of w.tiles) {
    for (const t of row) {
      if (!isWater(t)) continue;
      t.terrain = 'grass';
      t.elevation = 1;
    }
  }
  return w;
}

/** Runs the hurricane from its first warning through the last tick of impact. */
function ride(w: WorldState): void {
  const d = w.activeDisaster!;
  const ticks = d.warningTicksTotal + d.impactTicksTotal;
  for (let i = 0; i < ticks; i++) {
    w.totalTicks++;
    stepCascadingDisastersTick(w);
  }
}

function damage(w: WorldState): { flooded: number; hpLost: number } {
  let flooded = 0;
  let hpLost = 0;
  for (const row of w.tiles) {
    for (const t of row) {
      if ((t.floodTimer ?? 0) > 0) flooded++;
      if (t.ownerCivId === w.chosenCivId && t.structure !== 'none' && t.maxHp > 0) hpLost += Math.max(0, t.maxHp - t.hp);
    }
  }
  return { flooded, hpLost };
}

describe('pickHurricaneLandfall', () => {
  it('landfall is a lowland tile within reach of water', () => {
    const w = coastWorld();
    for (let tick = 0; tick < 25; tick++) {
      const c = pickHurricaneLandfall(w, w.chosenCivId, tick)!;
      expect(c).not.toBeNull();
      const t = w.tiles[c.y][c.x];
      expect(t.elevation).toBe(1);
      expect(isWater(t)).toBe(false);
      expect(waterWithin(w, c, 2)).toBe(true);
      expect(t.ownerCivId === null || t.ownerCivId === w.chosenCivId).toBe(true);
    }
  });

  it('comes ashore where the buildings are, not on empty shore', () => {
    const w = coastWorld();
    const civ = w.getChosenCiv();
    const c = pickHurricaneLandfall(w, civ.id, 7)!;
    const d = w.startTelegraphedDisaster('hurricane')!;
    const exp = hurricaneExposure(w, d);
    expect(exp.exposed + exp.shielded).toBeGreaterThan(0);
    // the landfall is close to the city, not somewhere the search happened to end
    const town = civ.cities[0];
    expect(Math.max(Math.abs(c.x - town.x), Math.abs(c.y - town.y))).toBeLessThanOrEqual(16);
  });

  it('a city with no shore never gets a hurricane', () => {
    const w = landlockedWorld();
    const civ = w.getChosenCiv();
    expect(pickHurricaneLandfall(w, civ.id, 50)).toBeNull();
    expect(w.startTelegraphedDisaster('hurricane')).toBeNull();
    expect(w.activeDisaster).toBeNull();

    // ...nor does the weather ever choose one for it
    civ.population = 500;
    w.setCrisisSettings({ disasters: true });
    const seen = new Set<TelegraphedDisasterKind>();
    for (let tick = 40; tick < 30_000; tick++) {
      w.totalTicks = tick;
      w.season = (['Spring', 'Summer', 'Autumn', 'Winter'] as const)[Math.floor(tick / 100) % 4];
      w.lastDisasterEndTick = undefined;
      w.activeDisaster = null;
      stepTelegraphedDisasterTick(w);
      const started = w.activeDisaster as { kind: TelegraphedDisasterKind } | null;
      if (started) seen.add(started.kind);
    }
    expect(seen.has('hurricane')).toBe(false);
    expect([...seen].sort()).toEqual(['blizzard', 'earthquake', 'heatwave']);
  });

  it('same tick and world give the same landfall, also after save/load', () => {
    const w = coastWorld();
    const civId = w.chosenCivId;
    const loaded = WorldState.deserialize(w.serialize());
    const spots = new Set<string>();
    for (let tick = 40; tick < 60; tick++) {
      const a = pickHurricaneLandfall(w, civId, tick);
      expect(pickHurricaneLandfall(w, civId, tick)).toEqual(a);
      expect(pickHurricaneLandfall(loaded, civId, tick)).toEqual(a);
      spots.add(`${a!.x},${a!.y}`);
    }
    expect(spots.size).toBeGreaterThan(1); // it does not always hit the one spot
  });
});

describe('a hurricane at a natural landfall', () => {
  it('high sea floods more than low sea at a natural landfall', () => {
    const run = (seaCm: number) => {
      const w = coastWorld();
      w.seaLevelCm = seaCm;
      w.setCrisisSettings({ disasters: true });
      const d = w.startTelegraphedDisaster('hurricane')!;
      expect(waterWithin(w, d.center, 2)).toBe(true);
      ride(w);
      return damage(w);
    };
    const low = run(0);
    const high = run(110);
    expect(low.flooded).toBeGreaterThan(0);
    expect(high.flooded).toBeGreaterThan(low.flooded);
    expect(high.hpLost).toBeGreaterThan(low.hpLost);
  });

  it('warns for 12 ticks (about 16 seconds) while other disasters keep their short notice', () => {
    expect(DISASTER_WARNING_TICKS_BY_KIND.hurricane).toBe(12);
    expect(DISASTER_WARNING_TICKS_BY_KIND.heatwave).toBe(DISASTER_WARNING_TICKS);
    expect(DISASTER_WARNING_TICKS_BY_KIND.blizzard).toBe(DISASTER_WARNING_TICKS);
    expect(DISASTER_WARNING_TICKS_BY_KIND.earthquake).toBe(DISASTER_WARNING_TICKS);

    const w = coastWorld();
    const d = w.startTelegraphedDisaster('hurricane')!;
    expect(d.warningTicksTotal).toBe(12);
    for (let i = 0; i < 11; i++) {
      w.totalTicks++;
      stepTelegraphedDisasterTick(w);
    }
    expect(w.activeDisaster!.stage).toBe('warning');
    expect(w.chooseDisasterResponse('emergency_drainage').ok).toBe(true); // still time on the last tick
    w.totalTicks++;
    stepTelegraphedDisasterTick(w);
    expect(w.activeDisaster!.stage).toBe('impact');
  });

  it('the exposure count moves buildings from exposed to shielded when a wall goes up', () => {
    const w = coastWorld();
    const d = w.startTelegraphedDisaster('hurricane')!;
    const before = hurricaneExposure(w, d);
    expect(before.exposed).toBeGreaterThan(0);
    const wall = w.tiles[d.center.y][d.center.x];
    wall.structure = 'tidal_surge_barrier';
    wall.buildProgress = 100;
    wall.ownerCivId = w.chosenCivId;
    const after = hurricaneExposure(w, d);
    expect(after.exposed).toBeLessThan(before.exposed);
    expect(after.shielded).toBeGreaterThan(before.shielded);
  });
});

// ---- the card -----------------------------------------------------------------------------------------------------------

/** An element that holds the plain properties the HUD writes and swallows every method it calls. */
function stubEl(id: string): Record<string, unknown> {
  const store: Record<string, unknown> = {
    id,
    textContent: '',
    innerHTML: '',
    hidden: false,
    title: '',
    value: '',
    childElementCount: 0,
    children: [],
    dataset: {},
    style: { setProperty: () => {}, removeProperty: () => {} },
  };
  const noop = (): undefined => undefined;
  return new Proxy(store, {
    get(t, p: string) {
      if (p in t) return t[p];
      if (p === 'classList') return { add: noop, remove: noop, toggle: noop, contains: () => false };
      if (p === 'querySelectorAll') return () => [];
      if (p === 'querySelector' || p === 'closest' || p === 'getAttribute') return () => null;
      return noop;
    },
  });
}

let restoreDocument: (() => void) | null = null;
afterEach(() => {
  restoreDocument?.();
  restoreDocument = null;
});

function newHud(): { hud: HudView; el: (id: string) => Record<string, unknown> } {
  const els = new Map<string, Record<string, unknown>>();
  const el = (id: string): Record<string, unknown> => els.get(id) ?? els.set(id, stubEl(id)).get(id)!;
  const g = globalThis as { document?: unknown };
  const prev = g.document;
  g.document = { getElementById: el, querySelectorAll: () => [], querySelector: () => null };
  restoreDocument = () => {
    if (prev === undefined) delete g.document;
    else g.document = prev;
  };
  return { hud: new HudView(), el };
}

describe('the warning card', () => {
  it('the card shows exposed and shielded counts', () => {
    const w = coastWorld();
    const d = w.startTelegraphedDisaster('hurricane')!;
    const exp = hurricaneExposure(w, d);
    const { hud, el } = newHud();
    hud.updateDisasterPill(w);
    const card = String(el('disaster-quick-card').innerHTML);
    expect(card).toContain(`${exp.exposed} exposed`);
    expect(card).toContain(`${exp.shielded} shielded`);
    expect(card).not.toMatch(/undefined|NaN/);
  });
});
