/**
 * considerDeclaration caches the "no land route" verdict per candidate, so the second and later war candidates of
 * an evaluation do not rebuild a ~3-4 ms BFS route field every 5 ticks (pr23 review #1). Same strait arena as
 * aiNaval.test.ts: civ 3 (AI) east of the water, civs 1 (player) and 2 west of it, so both are unreachable by land.
 */
import { describe, expect, it } from 'vitest';
import { getAiNavalInfo } from '../sim/aiNaval.ts';
import { aiRivalryPerf, ensureAiRivalryState, stepAiRivalryForCiv } from '../sim/aiRivalry.ts';
import { createDefaultBudget } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { Civilization, MAP_SIZE, Tile } from '../types.ts';

function makeTile(x: number, y: number): Tile {
  return {
    x, y, terrain: 'grass', elevation: 1, moisture: 0.5, fertility: 0.5, resourceNode: 'none', resourceAmount: 0,
    ownerCivId: null, zone: 'none', zoneDensity: 1, structure: 'none', structureEra: 1, level: 1, hp: 0, maxHp: 0,
    buildProgress: 100, blessedTimer: 0, plagueTimer: 0, onFire: 0, lavaAge: 0, variant: 0,
  };
}

function makeCiv(id: number, x: number, y: number): Civilization {
  return {
    id, name: `Civ${id}`, color: '#f59e0b', accentColor: '#fef08a', era: 2, isAlive: true, capital: { x, y },
    cities: [{ x, y }], food: 200, wood: 200, stone: 200, gold: 2000, knowledge: 300, educationLevel: 50, health: 80,
    residents: 400, population: 400, housingCap: 600, doctrine: 'balanced', autoBuild: true, rallyPoint: null,
    avatarUnitId: null, wonderBuilt: false, taxRate: 9,
    ordinances: { transit_subsidy: false, clean_air: false, night_markets: false, free_clinics: false, zero_waste: false,
 congestion_pricing: false,
 green_roof_mandate: false,
 nightlife_24h: false,
 historic_zone: false, seismic_code: false, },
    budget: createDefaultBudget(), relations: {},
  };
}

const HALLS: Record<number, { x: number; y: number }> = { 1: { x: 80, y: 128 }, 2: { x: 80, y: 40 }, 3: { x: 150, y: 128 } };

function arena(opts: { dock: boolean; rivalSoldiers: number }): WorldState {
  const w = new WorldState('living_pantheon', 7, true);
  w.tiles = Array.from({ length: MAP_SIZE }, (_, y) => Array.from({ length: MAP_SIZE }, (_, x) => makeTile(x, y)));
  w.units = [];
  w.chosenCivId = 1;
  w.totalTicks = 400; // past the new-game grace, a multiple of evalInterval
  w.civs = [1, 2, 3].map((id) => makeCiv(id, HALLS[id].x, HALLS[id].y));
  for (const c of w.civs) {
    for (const o of w.civs) if (o.id !== c.id) c.relations[o.id] = 'neutral';
    const h = HALLS[c.id];
    for (let dy = -8; dy <= 8; dy++) {
      for (let dx = -8; dx <= 8; dx++) {
        const t = w.tiles[h.y + dy]?.[h.x + dx];
        if (t && Math.hypot(dx, dy) <= 8) t.ownerCivId = c.id;
      }
    }
    const hall = w.tiles[h.y][h.x];
    hall.structure = 'town_hall';
    hall.hp = hall.maxHp = 1500;
    hall.structureEra = 2;
  }
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 100; x <= 130; x++) {
      w.tiles[y][x].elevation = 0;
      w.tiles[y][x].terrain = 'water';
    }
  }
  if (opts.dock) {
    const d = w.tiles[128][131];
    d.structure = 'dock';
    d.ownerCivId = 3;
    d.hp = d.maxHp = 400;
  }
  const soldiers = (civId: number, n: number) => {
    const h = HALLS[civId];
    for (let i = 0; i < n; i++) {
      const x = h.x + 0.5 + (i % 4) - 1.5;
      const y = h.y + 0.5 + Math.floor(i / 4) - 1;
      w.spawnUnit({
        role: 'soldier', civId, x, y, tx: x, ty: y, state: 'idle', homeX: h.x, homeY: h.y, carryType: 'none',
        carryAmount: 0, hp: 155, maxHp: 155, attack: 26, cooldown: 0, era: 2, animPhase: 0, stateTimer: 0.2,
      });
    }
  };
  soldiers(3, 8);
  soldiers(2, opts.rivalSoldiers);
  (w as unknown as { rng: () => number }).rng = () => 0;
  return w;
}

/** One rivalry evaluation of civ 3 (tension forced high, civ 2 above civ 1 so civ 2 is the first candidate). */
function evaluate(w: WorldState): void {
  const st = ensureAiRivalryState(w.getCiv(3)!);
  st.tension[1] = 90;
  st.tension[2] = 100;
  stepAiRivalryForCiv(w, w.getCiv(3)!);
}

describe('considerDeclaration land-route cache', () => {
  it('does not rebuild the land route field for a second unreachable candidate on later evaluations', () => {
    const w = arena({ dock: false, rivalSoldiers: 0 }); // no port: neither candidate has a sea route either
    const before = aiRivalryPerf.landRouteFields;
    evaluate(w);
    expect(aiRivalryPerf.landRouteFields - before).toBe(2); // first evaluation: one BFS per candidate
    for (let i = 0; i < 4; i++) {
      w.totalTicks += 5;
      evaluate(w);
    }
    expect(aiRivalryPerf.landRouteFields - before).toBe(2); // within the cache window: no more BFS at all
    expect(w.getCiv(3)!.relations[2]).toBe('neutral');
    expect(w.getCiv(3)!.relations[1]).toBe('neutral');
    // Once the verdicts expire (the same 50 ticks as the sea verdict) they are rebuilt.
    w.totalTicks += 60;
    evaluate(w);
    expect(aiRivalryPerf.landRouteFields - before).toBe(4);
  });

  it('still picks the same target and sea route: first candidate fails by sea, the second is searched from the next evaluation', () => {
    // Civ 2 matches civ 3's strength: too strong for an amphibious war. Civ 1 is defenceless, so it is the target.
    const w = arena({ dock: true, rivalSoldiers: 8 });
    const before = aiRivalryPerf.landRouteFields;
    evaluate(w);
    expect(w.getCiv(3)!.relations[1]).toBe('neutral'); // evaluation 1: civ 2 fails by sea; civ 1 waits (one sea search)
    expect(getAiNavalInfo(w, 3)).toBeNull();
    expect(aiRivalryPerf.landRouteFields - before).toBe(2);
    // From evaluation 2 civ 1's sea search runs as a time-sliced job (aiNaval `seaRouteJob`, a few distance fields
    // per call), so the war comes once it finishes. Every evaluation stays inside the 50-tick land-verdict window.
    let evaluations = 1;
    while (w.getCiv(3)!.relations[1] !== 'war' && evaluations < 9) {
      w.totalTicks += 5;
      evaluate(w);
      evaluations++;
      if (w.getCiv(3)!.relations[1] !== 'war') expect(getAiNavalInfo(w, 3)).toBeNull(); // still searching
    }
    expect(w.getCiv(3)!.relations[1]).toBe('war');
    expect(w.getCiv(3)!.relations[2]).toBe('neutral');
    const info = getAiNavalInfo(w, 3)!;
    expect(info.enemyId).toBe(1);
    expect(info.phase).toBe('muster');
    expect(w.getCiv(3)!.aiRivalry!.naval!.port).toEqual({ x: 131, y: 128 });
    expect(info.target).toEqual(HALLS[1]);
    expect(info.landing.x).toBeLessThan(100); // on the enemy's side of the strait
    expect(aiRivalryPerf.landRouteFields - before).toBe(2); // every later evaluation reused both cached verdicts
  });
});
