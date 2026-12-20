import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { incidentCategory } from '../sim/incidents.ts';
import { generateCityHeadlines } from '../sim/newsTicker.ts';
import { computeHappiness, invalidateHappinessCache } from '../sim/happiness.ts';
import type { Civilization, Tile, UnitAgent, UnitRole } from '../types.ts';

/** The first living rival of the player's civ. */
function rivalOf(w: WorldState): Civilization {
  const chosen = w.getChosenCiv();
  const rival = w.civs.find((c) => c.isAlive && c.id !== chosen.id);
  if (!rival) throw new Error('test world has no rival civ');
  return rival;
}

function declareWar(a: Civilization, b: Civilization): void {
  a.relations[b.id] = 'war';
  b.relations[a.id] = 'war';
}

function makePeace(a: Civilization, b: Civilization): void {
  a.relations[b.id] = 'neutral';
  b.relations[a.id] = 'neutral';
}

function spawnCombat(w: WorldState, civ: Civilization, role: UnitRole, x: number, y: number, extra: Partial<UnitAgent> = {}): UnitAgent {
  return w.spawnUnit({
    role,
    civId: civ.id,
    x: x + 0.5,
    y: y + 0.5,
    tx: x + 0.5,
    ty: y + 0.5,
    state: 'idle',
    homeX: x,
    homeY: y,
    carryType: 'none',
    carryAmount: 0,
    hp: 400,
    maxHp: 400,
    attack: 30,
    cooldown: 0,
    era: civ.era,
    animPhase: 0,
    stateTimer: 0.2,
    ...extra,
  } as Omit<UnitAgent, 'id'>);
}

function playerShop(w: WorldState): Tile {
  const chosen = w.getChosenCiv();
  for (const row of w.tiles) {
    for (const t of row) {
      if (t.ownerCivId === chosen.id && incidentCategory(t.structure) === 'commercial' && t.hp > 0) return t;
    }
  }
  throw new Error('test world has no player shop');
}

describe('war economy wired into the world', () => {
  it('a new city keeps most of its jobs: the starting army fits mostly in the free garrison', () => {
    const w = new WorldState('living_pantheon', 4242);
    w.stepWorldTick();
    for (const c of w.civs.filter((c) => c.isAlive)) expect(c.warEconomy!.outputMult).toBeGreaterThanOrEqual(0.93);
  });

  it('an old save with no warEconomy loads and plays at full output', () => {
    const w = new WorldState('living_pantheon', 777);
    for (const c of w.civs) delete (c as { warEconomy?: unknown }).warEconomy;
    const r = WorldState.deserialize(w.serialize());
    expect(r.getChosenCiv().warEconomy).toBeUndefined();
    r.stepWorldTick();
    const we = r.getChosenCiv().warEconomy!;
    expect(we).toBeDefined();
    expect(we.weariness).toBe(0);
    expect(Number.isFinite(we.outputMult)).toBe(true);
    expect(we.outputMult).toBeGreaterThanOrEqual(0.5);
    expect(we.outputMult).toBeLessThanOrEqual(1);
  });

  it('warEconomy survives a save round trip and a snapshot (undo) copy, and bad values are clamped', () => {
    const w = new WorldState('living_pantheon', 778);
    w.stepWorldTick();
    const c = w.getChosenCiv();
    c.warEconomy = { ...c.warEconomy!, weariness: 42 };
    expect(WorldState.deserialize(w.serialize()).getChosenCiv().warEconomy!.weariness).toBe(42);

    const snap = w.toSnapshot();
    c.warEconomy.weariness = 99;
    const fromSnap = snap.civs.find((s) => s.id === c.id)!;
    expect(fromSnap.warEconomy!.weariness).toBe(42); // a copy, not the live object

    const raw = JSON.parse(w.serialize());
    const rawCiv = raw.civs.find((s: Civilization) => s.id === c.id);
    rawCiv.warEconomy = { weariness: 'lots', conscripts: -5, outputMult: 7, armorySupply: null, lossesThisTick: 2 };
    const bad = WorldState.deserialize(JSON.stringify(raw)).getChosenCiv().warEconomy!;
    expect(bad).toEqual({ weariness: 0, conscripts: 0, outputMult: 1, armorySupply: 1, lossesThisTick: 2 });
  });

  it('a long war raises weariness and costs mood; peace brings it back down', () => {
    const w = new WorldState('living_pantheon', 779);
    const chosen = w.getChosenCiv();
    const rival = rivalOf(w);
    declareWar(chosen, rival);
    for (let i = 0; i < 40; i++) {
      declareWar(chosen, rival); // the AI may sue for peace on its own; keep the war going for the test
      w.stepWorldTick();
    }
    const atWar = chosen.warEconomy!.weariness;
    expect(atWar).toBeGreaterThanOrEqual(20);
    invalidateHappinessCache();
    expect(computeHappiness(w, chosen).needs.some((n) => n.id === 'peace')).toBe(true);

    makePeace(chosen, rival);
    w.pendingPeaceOffer = null;
    for (let i = 0; i < 10; i++) w.stepWorldTick();
    expect(chosen.warEconomy!.weariness).toBeLessThan(atWar);
  }, 60000);

  it('a fallen veteran of the player is named in the news with their rank', () => {
    const w = new WorldState('living_pantheon', 780);
    const chosen = w.getChosenCiv();
    const vet = spawnCombat(w, chosen, 'soldier', chosen.capital?.x ?? 10, chosen.capital?.y ?? 10, { xp: 120 });
    w.stepWorldTick(); // snapshot: the captain is alive
    vet.hp = 0;
    w.stepWorldTick();
    const fallen = w.pendingWarNews?.fallenVeterans ?? [];
    expect(fallen.some((f) => f.unitId === vet.id && f.rank === 2)).toBe(true);
    const lines = generateCityHeadlines(w).map((h) => h.text).join('\n');
    expect(lines).toMatch(/Captain [A-Z][a-z]+ [A-Z][a-z]+ fell defending /);
  });

  it('an enemy siege engine attacking the city can set a building on fire through the real combat path', () => {
    const w = new WorldState('living_pantheon', 781);
    const chosen = w.getChosenCiv();
    const rival = rivalOf(w);
    declareWar(chosen, rival);
    const shop = playerShop(w);
    const siege = spawnCombat(w, rival, 'siege', shop.x + 1, shop.y, {
      orderType: 'attack_tile',
      orderX: shop.x,
      orderY: shop.y,
    });
    let burned = false;
    for (let i = 0; i < 600 && !burned; i++) {
      siege.hp = siege.maxHp; // keep the attacker alive; this test is about fires, not who wins
      shop.hp = Math.max(shop.hp, shop.maxHp * 0.6); // and keep the shop standing so every hit can roll
      declareWar(chosen, rival);
      // A siege engine shoots enemy units before buildings; clear the player's units so it turns on the city.
      w.units = w.units.filter((x) => x.civId !== chosen.id);
      w.stepRealtime(0.25);
      // It may pick the nearest player building rather than the ordered shop: any player building on fire counts.
      burned = (w.incidents ?? []).some((inc) => inc.kind === 'fire' && w.tiles[inc.y]?.[inc.x]?.ownerCivId === chosen.id);
    }
    expect(burned).toBe(true);
  });
});
