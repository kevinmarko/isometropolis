import { describe, expect, it } from 'vitest';
import {
  OVERTAKE_COOLDOWN,
  STANDINGS_INTERVAL,
  getRivalStandings,
  rivalScore,
  stepRivalNews,
  type RivalNewsWorld,
} from '../sim/rivalNews.ts';
import { WorldState } from '../sim/engine.ts';
import type { Civilization } from '../types.ts';

function civ(id: number, name: string, over: Partial<Civilization> = {}): Civilization {
  return {
    id,
    name,
    era: 1,
    isAlive: true,
    capital: { x: id, y: id },
    cities: [{ x: id, y: id }],
    population: 1000,
    knowledge: 0,
    wonderBuilt: false,
    ...over,
  } as unknown as Civilization;
}

function mk(civs: Civilization[]) {
  const log: string[] = [];
  const w: RivalNewsWorld = {
    civs,
    chosenCivId: 0,
    totalTicks: 0,
    addChronicle: (t) => {
      log.push(t);
    },
  };
  return { w, log };
}

function tick(w: RivalNewsWorld, n = 1) {
  for (let i = 0; i < n; i++) {
    w.totalTicks++;
    stepRivalNews(w);
  }
}

describe('rivalNews', () => {
  it('stays silent with only the player alive', () => {
    const { w, log } = mk([civ(0, 'Me'), civ(1, 'Azurea', { isAlive: false })]);
    tick(w, 40);
    expect(log).toEqual([]);
  });

  it('announces era and wonder milestones exactly once', () => {
    const { w, log } = mk([civ(0, 'Me'), civ(1, 'Azurea')]);
    tick(w);
    w.civs[1].era = 3;
    w.civs[1].wonderBuilt = true;
    tick(w, 3);
    expect(log.filter((l) => l.includes('Azurea reached Age III before you'))).toHaveLength(1);
    expect(log.filter((l) => l.includes('Pantheon Wonder first'))).toHaveLength(1);
  });

  it('does not announce an era the player already holds', () => {
    const { w, log } = mk([civ(0, 'Me', { era: 2 }), civ(1, 'Azurea')]);
    tick(w);
    w.civs[1].era = 2;
    tick(w, 3);
    expect(log).toEqual([]);
  });

  it('announces new rival towns', () => {
    const { w, log } = mk([civ(0, 'Me'), civ(1, 'Azurea')]);
    tick(w);
    w.civs[1].cities.push({ x: 9, y: 9 });
    tick(w, 2);
    expect(log).toContain('Azurea founded a new town (2 in all).');
    expect(log.filter((l) => l.includes('founded'))).toHaveLength(1);
  });

  it('overtakes need a margin and a cooldown', () => {
    const { w, log } = mk([civ(0, 'Me', { population: 1000 }), civ(1, 'Azurea', { population: 900 })]);
    tick(w);
    w.civs[1].population = 1030; // 3% lead: inside the band
    tick(w, 2);
    expect(log).toEqual([]);
    w.civs[1].population = 1200;
    tick(w);
    expect(log).toEqual(['Azurea has overtaken you in population.']);
    // Immediate flip back is suppressed by the cooldown, then fires.
    w.civs[0].population = 1500;
    tick(w, 2);
    expect(log).toHaveLength(1);
    tick(w, OVERTAKE_COOLDOWN);
    expect(log[1]).toBe('You have overtaken Azurea in population.');
    expect(log.filter((l) => l.includes('overtaken'))).toHaveLength(2);
  });

  it('caps output at two items per tick', () => {
    const { w, log } = mk([civ(0, 'Me'), civ(1, 'A'), civ(2, 'B'), civ(3, 'C')]);
    tick(w);
    for (const c of w.civs.slice(1)) c.era = 2;
    tick(w);
    expect(log).toHaveLength(2);
    tick(w);
    expect(log).toHaveLength(3);
  });

  it('emits a standings line once per interval with the expected format', () => {
    const { w, log } = mk([
      civ(0, 'Me', { population: 3000 }),
      civ(1, 'Azurea', { population: 4000 }),
      civ(2, 'Sylvan', { population: 2000 }),
    ]);
    tick(w, STANDINGS_INTERVAL + 1);
    const lines = log.filter((l) => l.startsWith('Standings:'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Standings: 1\. Azurea [\d,]+ · 2\. You [\d,]+ · 3\. Sylvan [\d,]+$/);
    const s = getRivalStandings(w);
    expect(s.map((x) => x.name)).toEqual(['Azurea', 'You', 'Sylvan']);
    expect(s[0].score).toBe(rivalScore(w.civs[1]));
  });

  it('persists announced state through save/load', () => {
    const world = new WorldState('living_pantheon', 7);
    const rival = world.civs.find((c) => c.id !== world.chosenCivId)!;
    stepRivalNews(world);
    expect(world.rivalNews).toBeDefined();
    rival.wonderBuilt = true;
    world.totalTicks++;
    stepRivalNews(world);
    expect(world.rivalNews!.wonderSeen).toContain(rival.id);
    const restored = new WorldState('living_pantheon', 8, true);
    restored.restoreFromSnapshot(JSON.parse(JSON.stringify(world.toSnapshot())), true);
    expect(restored.rivalNews).toEqual(world.rivalNews);
    restored.totalTicks++;
    stepRivalNews(restored);
    expect(restored.chronicle.filter((e) => e.text.includes('Pantheon Wonder first'))).toHaveLength(0);
  });

  it('persists announced state through the compact browser save (serialize / deserialize)', () => {
    const world = new WorldState('living_pantheon', 7);
    const rival = world.civs.find((c) => c.id !== world.chosenCivId)!;
    stepRivalNews(world);
    rival.wonderBuilt = true;
    world.totalTicks++;
    stepRivalNews(world);
    const st = world.rivalNews!;
    expect(st.wonderSeen).toContain(rival.id);
    // Optional war bookkeeping rides along too
    st.armies = { [`${rival.id}:${world.chosenCivId}`]: { marching: true, since: 3, lastMarchTick: 4 } };
    st.warMark = { [`${Math.min(rival.id, world.chosenCivId)}:${Math.max(rival.id, world.chosenCivId)}`]: 5 };

    const restored = WorldState.deserialize(world.serialize());
    expect(restored.rivalNews).toEqual(world.rivalNews);
    expect(restored.rivalNews).not.toBe(world.rivalNews);
    restored.totalTicks++;
    stepRivalNews(restored);
    expect(restored.chronicle.filter((e) => e.text.includes('Pantheon Wonder first'))).toHaveLength(0);
  });

  it('loads a compact save written without rival news (older saves) and starts the bookkeeping fresh', () => {
    const world = new WorldState('living_pantheon', 7);
    stepRivalNews(world);
    const payload = JSON.parse(world.serialize()) as Record<string, unknown>;
    delete payload.rivalNews;
    const restored = WorldState.deserialize(JSON.stringify(payload));
    expect(restored.rivalNews).toBeUndefined();
    restored.totalTicks++;
    stepRivalNews(restored);
    expect(restored.rivalNews).toBeDefined();
  });
});
