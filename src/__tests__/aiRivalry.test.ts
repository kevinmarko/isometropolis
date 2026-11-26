/**
 * AI rivalry, war declarations, peace and field campaigns (src/sim/aiRivalry.ts).
 *
 * Uses a small controlled world: a flat 256x256 grass map built on a bare WorldState (no generated terrain, no AI
 * building), two or three civs with a town hall each, and hand-placed troops. Each "tick" here is the rivalry step
 * plus 1.35 s of real-time unit simulation, which is what one macro tick is worth in the game loop at any speed.
 */
import { WHOLE_WORLD_SIM_TIMEOUT_MS } from './support/timeouts.ts';
import { describe, expect, it } from 'vitest';
import {
  AI_RIVALRY_CFG,
  aiAcceptsPeaceOffer,
  buildRouteField,
  cloneAiRivalryState,
  computeCivScore,
  declareAiWar,
  ensureAiRivalryState,
  evaluateTension,
  getAiCampaignInfo,
  makeAiPeace,
  pickRouteWaypoint,
  routeDistanceAt,
  stepAiRivalryForCiv,
} from '../sim/aiRivalry.ts';
import { createDefaultBudget } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { Civilization, MAP_SIZE, Tile, UnitAgent, UnitRole } from '../types.ts';

function makeTile(x: number, y: number): Tile {
  return {
    x,
    y,
    terrain: 'grass',
    elevation: 1,
    moisture: 0.5,
    fertility: 0.5,
    resourceNode: 'none',
    resourceAmount: 0,
    ownerCivId: null,
    zone: 'none',
    zoneDensity: 1,
    structure: 'none',
    structureEra: 1,
    level: 1,
    hp: 0,
    maxHp: 0,
    buildProgress: 100,
    blessedTimer: 0,
    plagueTimer: 0,
    onFire: 0,
    lavaAge: 0,
    variant: 0,
  };
}

function makeCiv(id: number, x: number, y: number, overrides: Partial<Civilization> = {}): Civilization {
  return {
    id,
    name: ['', 'Solaris', 'Azurea', 'Sylvan'][id] ?? `Civ${id}`,
    color: '#f59e0b',
    accentColor: '#fef08a',
    era: 3,
    isAlive: true,
    capital: { x, y },
    cities: [{ x, y }],
    food: 200,
    wood: 200,
    stone: 200,
    gold: 200,
    knowledge: 300,
    educationLevel: 50,
    health: 80,
    residents: 400,
    population: 400,
    housingCap: 600,
    doctrine: 'balanced',
    autoBuild: true,
    rallyPoint: null,
    avatarUnitId: null,
    wonderBuilt: false,
    taxRate: 9,
    ordinances: { transit_subsidy: false, clean_air: false, night_markets: false, free_clinics: false },
    budget: createDefaultBudget(),
    relations: {},
    ...overrides,
  };
}

interface Arena {
  w: WorldState;
  civ: (id: number) => Civilization;
}

/** Flat grass world with civs 1 (player), 2 and 3 (AI). Town halls get an 8-tile territory each. */
function makeArena(halls: Record<number, { x: number; y: number }>, opts: { tick?: number } = {}): Arena {
  const w = new WorldState('living_pantheon', 7, true);
  const tiles: Tile[][] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < MAP_SIZE; x++) row.push(makeTile(x, y));
    tiles.push(row);
  }
  w.tiles = tiles;
  w.units = [];
  w.chosenCivId = 1;
  w.totalTicks = opts.tick ?? 100;
  const ids = Object.keys(halls).map(Number);
  w.civs = ids.map((id) => makeCiv(id, halls[id].x, halls[id].y));
  for (const c of w.civs) {
    for (const o of w.civs) if (o.id !== c.id) c.relations[o.id] = 'neutral';
    const h = halls[c.id];
    for (let dy = -8; dy <= 8; dy++) {
      for (let dx = -8; dx <= 8; dx++) {
        const t = tiles[h.y + dy]?.[h.x + dx];
        if (t && Math.hypot(dx, dy) <= 8) t.ownerCivId = c.id;
      }
    }
    const hall = tiles[h.y][h.x];
    hall.structure = 'town_hall';
    hall.hp = 1500;
    hall.maxHp = 1500;
    hall.structureEra = 3;
  }
  return { w, civ: (id) => w.getCiv(id)! };
}

function addTroops(w: WorldState, civId: number, n: number, at: { x: number; y: number }, role: UnitRole = 'soldier'): UnitAgent[] {
  const out: UnitAgent[] = [];
  for (let i = 0; i < n; i++) {
    const x = at.x + 0.5 + (i % 4) - 1.5;
    const y = at.y + 0.5 + Math.floor(i / 4) - 1;
    out.push(
      w.spawnUnit({
        role,
        civId,
        x,
        y,
        tx: x,
        ty: y,
        state: 'idle',
        homeX: at.x,
        homeY: at.y,
        carryType: 'none',
        carryAmount: 0,
        hp: 155,
        maxHp: 155,
        attack: 26,
        cooldown: 0,
        era: 3,
        animPhase: 0,
        stateTimer: 0.2,
      })
    );
  }
  return out;
}

/** One macro tick: rivalry for every civ (as civAi does), then 1.35 s of real-time unit simulation. */
function tick(w: WorldState, realtime = true): void {
  w.totalTicks++;
  for (const c of w.civs) stepAiRivalryForCiv(w, c);
  if (realtime) w.stepRealtime(1.35);
}

function setWater(w: WorldState, x0: number, y0: number, x1: number, y1: number): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = w.tiles[y][x];
      t.elevation = 0;
      t.terrain = 'water';
    }
  }
}

function forceRng(w: WorldState, value: number): void {
  (w as unknown as { rng: () => number }).rng = () => value;
}

describe('AI rivalry: tension', () => {
  it('rises toward a bordering, leading rival and decays under an alliance', () => {
    // Civ 3 (AI) touches civ 2's territory; civ 2 is ahead in score.
    const { w, civ } = makeArena({ 1: { x: 30, y: 30 }, 2: { x: 120, y: 128 }, 3: { x: 136, y: 128 } });
    civ(2).population = 1600;
    civ(2).knowledge = 1200;
    expect(computeCivScore(civ(2))).toBeGreaterThan(computeCivScore(civ(3)));
    const s = ensureAiRivalryState(civ(3));
    let factors = evaluateTension(w, civ(3));
    const f = factors.get(2)!;
    expect(f.border).toBeGreaterThan(0);
    expect(f.proximity).toBeGreaterThan(0);
    expect(f.lead).toBeGreaterThan(0);
    expect(f.rival).toBe(AI_RIVALRY_CFG.rivalFocusGain); // highest-scoring non-ally
    const afterOne = s.tension[2];
    expect(afterOne).toBeGreaterThan(5);
    for (let i = 0; i < 4; i++) {
      w.totalTicks += 5;
      factors = evaluateTension(w, civ(3));
    }
    expect(s.tension[2]).toBeGreaterThan(afterOne * 3);
    // The far-away player gets only the slow decay (no border, no proximity, not the main rival).
    expect(s.tension[1] ?? 0).toBeLessThan(s.tension[2]);

    civ(3).relations[2] = 'alliance';
    civ(2).relations[3] = 'alliance';
    const peak = s.tension[2];
    for (let i = 0; i < 4; i++) {
      w.totalTicks += 5;
      evaluateTension(w, civ(3));
    }
    // Under an alliance, the rival bonus is gone and decay is strong; border/proximity gains remain smaller.
    expect(s.tension[2]).toBeLessThan(peak);

    // Trade cools things down too, even toward the main rival (civ 1 is now the only non-ally).
    civ(3).relations[1] = 'trade';
    civ(1).relations[3] = 'trade';
    s.tension[1] = 30;
    for (let i = 0; i < 60; i++) {
      w.totalTicks += 5;
      evaluateTension(w, civ(3));
    }
    expect(s.tension[1]).toBe(0);
  });

  it('scales growth by doctrine: conquest > balanced > peaceful', () => {
    const gains: Record<string, number> = {};
    for (const doctrine of ['conquest', 'balanced', 'peaceful'] as const) {
      const { w, civ } = makeArena({ 1: { x: 30, y: 30 }, 2: { x: 120, y: 128 }, 3: { x: 136, y: 128 } });
      civ(3).doctrine = doctrine;
      evaluateTension(w, civ(3));
      gains[doctrine] = civ(3).aiRivalry!.tension[2];
    }
    expect(gains.conquest).toBeGreaterThan(gains.balanced);
    expect(gains.balanced).toBeGreaterThan(gains.peaceful);
  });
});

describe('AI rivalry: declarations', () => {
  it('peaceful civs never declare war, even at maximum tension against a weak neighbour', () => {
    const { w, civ } = makeArena({ 1: { x: 30, y: 30 }, 2: { x: 120, y: 128 }, 3: { x: 136, y: 128 } });
    civ(3).doctrine = 'peaceful';
    addTroops(w, 3, 12, { x: 136, y: 128 });
    forceRng(w, 0);
    for (let i = 0; i < 100; i++) {
      ensureAiRivalryState(civ(3)).tension[2] = 100;
      ensureAiRivalryState(civ(3)).tension[1] = 100;
      tick(w, false);
    }
    expect(civ(3).relations[2]).toBe('neutral');
    expect(civ(3).relations[1]).toBe('neutral');
    expect(w.chronicle.some((e) => /declared war/.test(e.text))).toBe(false);
  });

  it('respects the gates: no war in Age I or before tick 40, then declares once they open', () => {
    const { w, civ } = makeArena({ 1: { x: 30, y: 30 }, 2: { x: 120, y: 128 }, 3: { x: 136, y: 128 } }, { tick: 0 });
    addTroops(w, 3, 8, { x: 136, y: 128 });
    addTroops(w, 2, 6, { x: 120, y: 128 });
    forceRng(w, 0);
    const pin = () => {
      ensureAiRivalryState(civ(3)).tension[2] = 100;
    };
    // Era III but early ticks.
    for (let i = 0; i < AI_RIVALRY_CFG.minWarTick - 1; i++) {
      pin();
      tick(w, false);
    }
    expect(w.totalTicks).toBe(AI_RIVALRY_CFG.minWarTick - 1);
    expect(civ(3).relations[2]).toBe('neutral');
    // Gate on tick open, but Age I.
    civ(3).era = 1;
    for (let i = 0; i < 20; i++) {
      pin();
      tick(w, false);
    }
    expect(civ(3).relations[2]).toBe('neutral');
    // Both gates open: war on the next evaluation.
    civ(3).era = 2;
    for (let i = 0; i < AI_RIVALRY_CFG.evalInterval; i++) {
      pin();
      tick(w, false);
    }
    expect(civ(3).relations[2]).toBe('war');
    expect(civ(2).relations[3]).toBe('war');
  });

  it('needs an army at least comparable to the target before declaring', () => {
    const { w, civ } = makeArena({ 1: { x: 30, y: 30 }, 2: { x: 120, y: 128 }, 3: { x: 136, y: 128 } });
    addTroops(w, 3, 5, { x: 136, y: 128 });
    addTroops(w, 2, 12, { x: 120, y: 128 });
    forceRng(w, 0);
    for (let i = 0; i < 30; i++) {
      ensureAiRivalryState(civ(3)).tension[2] = 100;
      tick(w, false);
    }
    expect(civ(3).relations[2]).toBe('neutral');
  });

  it('declares with both relations, war records and a chronicle line (urgent against the player)', () => {
    const { w, civ } = makeArena(
      { 1: { x: 100, y: 128 }, 2: { x: 30, y: 30 }, 3: { x: 140, y: 128 } },
      { tick: AI_RIVALRY_CFG.newGamePlayerGraceTick }
    );
    addTroops(w, 3, 8, { x: 140, y: 128 });
    addTroops(w, 1, 4, { x: 100, y: 128 });
    forceRng(w, 0);
    ensureAiRivalryState(civ(3)).tension[1] = 95;
    for (let i = 0; i < AI_RIVALRY_CFG.evalInterval; i++) tick(w, false);
    expect(civ(3).relations[1]).toBe('war');
    expect(civ(1).relations[3]).toBe('war');
    expect(civ(3).aiRivalry!.wars[1].aggressor).toBe(true);
    expect(civ(1).aiRivalry).toBeUndefined(); // the player's civ keeps no AI state
    const line = w.chronicle.find((e) => /Sylvan declared war on Solaris/.test(e.text));
    expect(line?.severity).toBe('urgent');

    // AI vs AI is a 'warn' line, and the defender remembers who attacked it.
    const b = makeArena({ 1: { x: 30, y: 30 }, 2: { x: 100, y: 128 }, 3: { x: 140, y: 128 } });
    declareAiWar(b.w, b.civ(3), b.civ(2), 'border disputes');
    const line2 = b.w.chronicle.find((e) => /declared war on Azurea, citing border disputes/.test(e.text));
    expect(line2?.severity).toBe('warn');
    expect(b.civ(2).aiRivalry!.wars[3].aggressor).toBe(false);
    expect(b.civ(2).aiRivalry!.tension[3]).toBeGreaterThanOrEqual(AI_RIVALRY_CFG.attackedTensionBoost);
  });

  it('never acts for the player civ and does not declare across water with no land route', () => {
    const { w, civ } = makeArena({ 1: { x: 30, y: 30 }, 2: { x: 100, y: 128 }, 3: { x: 160, y: 128 } });
    setWater(w, 128, 0, 134, MAP_SIZE - 1); // a strait splits the map
    addTroops(w, 3, 8, { x: 160, y: 128 });
    addTroops(w, 1, 2, { x: 30, y: 30 });
    civ(1).doctrine = 'conquest';
    forceRng(w, 0);
    for (let i = 0; i < 40; i++) {
      ensureAiRivalryState(civ(3)).tension[2] = 100;
      tick(w, false);
    }
    expect(civ(3).relations[2]).toBe('neutral');
    expect(civ(1).aiRivalry).toBeUndefined();
    expect(civ(1).relations[2]).toBe('neutral');

    // Even when forced into such a war, the campaign fizzles: no orders, no march, no chronicle spam.
    declareAiWar(w, civ(3), civ(2), 'an old rivalry');
    const before = w.chronicle.length;
    for (let i = 0; i < 5; i++) tick(w, false);
    expect(getAiCampaignInfo(w, 3)?.routeFound).toBe(false);
    expect(w.units.filter((u) => u.civId === 3).every((u) => u.orderType === undefined)).toBe(true);
    expect(w.chronicle.length).toBe(before);
  });
});

describe('AI rivalry: campaigns', () => {
  it('routes around a lake and keeps waypoints on land', () => {
    const { w } = makeArena({ 1: { x: 30, y: 30 }, 2: { x: 60, y: 128 }, 3: { x: 140, y: 128 } });
    setWater(w, 95, 90, 105, 200); // lake between them, passable around the north end
    const field = buildRouteField(w, 60, 128);
    const d = routeDistanceAt(field, 140.5, 128.5);
    expect(d).toBeGreaterThan(80 + 30); // longer than the straight line: it detours around the lake
    let x = 140.5;
    let y = 128.5;
    for (let i = 0; i < 200 && routeDistanceAt(field, x, y) > 1; i++) {
      const wp = pickRouteWaypoint(field, x, y, AI_RIVALRY_CFG.waypointLookahead)!;
      expect(wp).not.toBeNull();
      expect(w.tiles[wp.y][wp.x].elevation).toBeGreaterThan(0);
      x = wp.x + 0.5;
      y = wp.y + 0.5;
    }
    expect(routeDistanceAt(field, x, y)).toBeLessThanOrEqual(1);
  });

  it('sends a field army that closes on and assaults the enemy town, leaving a home guard', () => {
    // The player's town (civ 1) is the target, so no AI-side treaty or vassalage can end the test early.
    const { w, civ } = makeArena({ 1: { x: 60, y: 128 }, 2: { x: 30, y: 30 }, 3: { x: 140, y: 128 } });
    setWater(w, 95, 110, 105, 200); // force a detour north around a lake
    const army = addTroops(w, 3, 10, { x: 140, y: 128 });
    declareAiWar(w, civ(3), civ(1), 'an old rivalry');
    const hall = w.tiles[128][60];
    const distToHall = (u: UnitAgent) => Math.hypot(u.x - 60.5, u.y - 128.5);
    const median = (us: UnitAgent[]) => us.map(distToHall).sort((a, b) => a - b)[Math.floor(us.length / 2)];
    expect(median(army)).toBeGreaterThan(75);

    let reached = false;
    for (let i = 0; i < 60 && !reached; i++) {
      tick(w);
      reached = hall.hp < hall.maxHp || hall.ownerCivId !== 1;
    }
    // The field army got there and attacked the town hall (or already took the town).
    expect(reached).toBe(true);
    expect(civ(3).relations[1]).toBe('war');
    const info = getAiCampaignInfo(w, 3)!;
    expect(info.routeFound).toBe(true);
    const alive = army.filter((u) => u.hp > 0);
    const field = alive.filter((u) => info.memberIds.includes(u.id));
    const home = alive.filter((u) => !info.memberIds.includes(u.id));
    expect(field.length).toBe(Math.round(10 * AI_RIVALRY_CFG.fieldShare.balanced));
    expect(median(field)).toBeLessThan(AI_RIVALRY_CFG.approachDist + 4);
    // The home guard stayed near the capital.
    expect(home.length).toBeGreaterThanOrEqual(AI_RIVALRY_CFG.minHomeGuard);
    for (const u of home) expect(Math.hypot(u.x - 140.5, u.y - 128.5)).toBeLessThan(20);
    // Nobody waded into the lake.
    for (const u of alive) expect(w.tiles[Math.floor(u.y)][Math.floor(u.x)].elevation).toBeGreaterThan(0);
    // The player was warned once as the army approached.
    const warnings = w.chronicle.filter((e) => /Sylvan's army is closing on your city/.test(e.text));
    expect(warnings.length).toBe(1);
    expect(warnings[0].severity).toBe('urgent');
  });

  it('disbands the field army when the war ends', () => {
    const { w, civ } = makeArena({ 1: { x: 30, y: 30 }, 2: { x: 60, y: 128 }, 3: { x: 140, y: 128 } });
    const army = addTroops(w, 3, 8, { x: 140, y: 128 });
    declareAiWar(w, civ(3), civ(2), 'an old rivalry');
    for (let i = 0; i < 3; i++) tick(w);
    expect(army.some((u) => u.orderType === 'move')).toBe(true);
    makeAiPeace(w, civ(3), civ(2), null);
    tick(w);
    expect(getAiCampaignInfo(w, 3)).toBeNull();
    expect(army.every((u) => u.orderType === undefined)).toBe(true);
  });
});

describe('AI rivalry: war end', () => {
  it('ends a stalemate by exhaustion with a treaty, a chronicle line and a truce', () => {
    const { w, civ } = makeArena({ 1: { x: 30, y: 30 }, 2: { x: 60, y: 128 }, 3: { x: 140, y: 128 } });
    addTroops(w, 3, 8, { x: 140, y: 128 });
    addTroops(w, 2, 8, { x: 60, y: 128 });
    declareAiWar(w, civ(3), civ(2), 'an old rivalry');
    const start = w.totalTicks;
    let endedAt = -1;
    for (let i = 0; i < 250 && endedAt < 0; i++) {
      tick(w, false); // armies stand still: a pure stalemate
      if (civ(3).relations[2] !== 'war') endedAt = w.totalTicks;
    }
    expect(endedAt).toBeGreaterThan(start + AI_RIVALRY_CFG.minWarTicks);
    expect(endedAt - start).toBeLessThan(200);
    expect(civ(3).relations[2]).toBe('neutral');
    expect(civ(2).relations[3]).toBe('neutral');
    expect(civ(2).vassalOf ?? null).toBeNull();
    expect(w.chronicle.some((e) => /signed a peace treaty after \d+ years? of war/.test(e.text))).toBe(true);
    expect(civ(3).aiRivalry!.wars[2]).toBeUndefined();
    expect(civ(3).aiRivalry!.truceUntil[2]).toBe(endedAt + AI_RIVALRY_CFG.truceTicks);

    // The truce holds even at maximum tension.
    forceRng(w, 0);
    while (w.totalTicks < endedAt + AI_RIVALRY_CFG.truceTicks - 1) {
      civ(3).aiRivalry!.tension[2] = 100;
      tick(w, false);
      expect(civ(3).relations[2]).toBe('neutral');
    }
  });

  it('an outmatched aggressor sues the player for peace, but never ends a war the player started', () => {
    const a = makeArena({ 1: { x: 60, y: 128 }, 2: { x: 30, y: 30 }, 3: { x: 140, y: 128 } });
    addTroops(a.w, 3, 2, { x: 140, y: 128 });
    addTroops(a.w, 1, 12, { x: 60, y: 128 });
    declareAiWar(a.w, a.civ(3), a.civ(1), 'an old rivalry');
    for (let i = 0; i < AI_RIVALRY_CFG.minWarTicks + AI_RIVALRY_CFG.evalInterval; i++) tick(a.w, false);
    // The player now gets an offer to accept or refuse (see warNews.test.ts); accepting signs the treaty.
    expect(a.civ(3).relations[1]).toBe('war');
    expect(a.w.pendingPeaceOffer?.fromCivId).toBe(3);
    expect(a.w.acceptPeaceOffer()).toBe(true);
    expect(a.civ(3).relations[1]).toBe('neutral');
    expect(a.w.chronicle.some((e) => /Sylvan sued Solaris for peace/.test(e.text))).toBe(true);

    const b = makeArena({ 1: { x: 60, y: 128 }, 2: { x: 30, y: 30 }, 3: { x: 140, y: 128 } });
    addTroops(b.w, 3, 2, { x: 140, y: 128 });
    addTroops(b.w, 1, 12, { x: 60, y: 128 });
    b.civ(1).relations[3] = 'war'; // the player declares
    b.civ(3).relations[1] = 'war';
    for (let i = 0; i < 300; i++) tick(b.w, false);
    expect(b.civ(3).relations[1]).toBe('war');
    expect(b.civ(3).aiRivalry!.wars[1].aggressor).toBe(false);
  });

  it('a decisive AI-vs-AI win makes the loser a tribute-paying vassal', () => {
    const { w, civ } = makeArena({ 1: { x: 30, y: 30 }, 2: { x: 60, y: 128 }, 3: { x: 140, y: 128 } });
    addTroops(w, 3, 10, { x: 140, y: 128 });
    addTroops(w, 2, 1, { x: 60, y: 128 });
    declareAiWar(w, civ(3), civ(2), 'the weakness of their armies');
    for (let i = 0; i < AI_RIVALRY_CFG.decisiveMinWarTicks + AI_RIVALRY_CFG.evalInterval; i++) tick(w, false);
    expect(civ(2).vassalOf).toBe(3);
    expect(civ(2).relations[3]).toBe('alliance');
    expect(w.chronicle.some((e) => /Azurea knelt as a Tribute-Paying Vassal of Sylvan/.test(e.text))).toBe(true);
    // Not a "sued for peace" ending: the strong side's terms won.
    expect(w.chronicle.some((e) => /sued/.test(e.text))).toBe(false);
  });
});

describe('AI rivalry: new-game grace and peace offers', () => {
  it('no AI declares on the player before the grace tick, but does right after', () => {
    const { w, civ } = makeArena({ 1: { x: 100, y: 128 }, 2: { x: 30, y: 30 }, 3: { x: 140, y: 128 } }, { tick: 50 });
    addTroops(w, 3, 8, { x: 140, y: 128 });
    addTroops(w, 1, 4, { x: 100, y: 128 });
    forceRng(w, 0);
    while (w.totalTicks < AI_RIVALRY_CFG.newGamePlayerGraceTick - 1) {
      ensureAiRivalryState(civ(3)).tension[1] = 100;
      tick(w, false);
      expect(civ(3).relations[1]).toBe('neutral');
    }
    for (let i = 0; i < AI_RIVALRY_CFG.evalInterval + 1; i++) {
      ensureAiRivalryState(civ(3)).tension[1] = 100;
      tick(w, false);
    }
    expect(civ(3).relations[1]).toBe('war');
  });

  it('the default showcase sees no war on the player for 120 ticks', () => {
    const w = createShowcaseMetropolis();
    const player = w.chosenCivId;
    for (let i = 0; i < 120; i++) {
      w.stepWorldTick();
      w.stepRealtime(1.35);
      for (const c of w.civs) {
        if (c.id !== player) expect(c.relations[player] ?? 'neutral').not.toBe('war');
      }
    }
  }, WHOLE_WORLD_SIM_TIMEOUT_MS);

  function warArena() {
    const a = makeArena({ 1: { x: 60, y: 128 }, 2: { x: 30, y: 30 }, 3: { x: 140, y: 128 } });
    addTroops(a.w, 3, 12, { x: 140, y: 128 });
    addTroops(a.w, 1, 6, { x: 60, y: 128 });
    declareAiWar(a.w, a.civ(3), a.civ(1), 'an old rivalry');
    return a;
  }

  it('a token gift or envoy does not end a war the AI is winning, but still raises trust', () => {
    const { w, civ } = warArena();
    for (let i = 0; i < AI_RIVALRY_CFG.minWarTicks + 2; i++) tick(w, false);
    expect(civ(3).relations[1]).toBe('war');
    civ(3).aiRivalry!.wars[1].exhaustion = 10;
    const res = w.executeDiplomacyAction(3, 'gift');
    expect(res.ok).toBe(true);
    tick(w, false);
    expect(civ(1).relations[3]).toBe('war');
    expect(civ(3).relations[1]).toBe('war');
    expect(civ(3).aiRivalry!.wars[1]).toBeDefined();
    w.infiniteMana = true;
    w.executeDiplomacyAction(3, 'envoy');
    tick(w, false);
    expect(civ(3).relations[1]).toBe('war');
  });

  it('a gift ends the war once the aggressor is exhausted or outmatched', () => {
    const a = warArena();
    for (let i = 0; i < AI_RIVALRY_CFG.minWarTicks + 2; i++) tick(a.w, false);
    a.civ(3).aiRivalry!.wars[1].exhaustion = AI_RIVALRY_CFG.peaceExhaustion;
    a.w.executeDiplomacyAction(3, 'gift');
    tick(a.w, false);
    expect(a.civ(1).relations[3]).toBe('neutral');
    expect(a.civ(3).aiRivalry!.wars[1]).toBeUndefined();

    const b = warArena();
    for (let i = 0; i < AI_RIVALRY_CFG.minWarTicks + 2; i++) tick(b.w, false);
    b.w.units = b.w.units.filter((u) => u.civId !== 3 || u.id % 6 === 0); // gut the aggressor's army
    b.civ(3).aiRivalry!.wars[1].exhaustion = 0;
    expect(aiAcceptsPeaceOffer(b.w, b.civ(3), b.civ(1), 30)).toBe(true);
  });

  it('a substantial tribute buys peace even from a winning aggressor; a token one does not', () => {
    const { w, civ } = warArena();
    for (let i = 0; i < AI_RIVALRY_CFG.minWarTicks + 2; i++) tick(w, false);
    civ(3).aiRivalry!.wars[1].exhaustion = 0;
    civ(3).gold = 1000;
    const price = Math.max(AI_RIVALRY_CFG.peaceMinGold, civ(3).gold * AI_RIVALRY_CFG.peaceGoldShare);
    expect(aiAcceptsPeaceOffer(w, civ(3), civ(1), 30)).toBe(false);
    expect(aiAcceptsPeaceOffer(w, civ(3), civ(1), price - 1)).toBe(false);
    expect(aiAcceptsPeaceOffer(w, civ(3), civ(1), price)).toBe(true);
  });

  it('gifts still end a war the player started', () => {
    const { w, civ } = makeArena({ 1: { x: 60, y: 128 }, 2: { x: 30, y: 30 }, 3: { x: 140, y: 128 } });
    civ(1).relations[3] = 'war';
    civ(3).relations[1] = 'war';
    for (let i = 0; i < 3; i++) tick(w, false);
    w.executeDiplomacyAction(3, 'gift');
    expect(civ(1).relations[3]).toBe('neutral');
  });
});

describe('AI rivalry: persistence', () => {
  it('round-trips rivalry state through a snapshot and JSON, as a deep copy', () => {
    const { w, civ } = makeArena({ 1: { x: 30, y: 30 }, 2: { x: 60, y: 128 }, 3: { x: 140, y: 128 } });
    addTroops(w, 3, 6, { x: 140, y: 128 });
    declareAiWar(w, civ(3), civ(2), 'an old rivalry');
    civ(3).aiRivalry!.tension[1] = 42.5;
    civ(3).aiRivalry!.truceUntil[1] = 777;
    for (let i = 0; i < 6; i++) tick(w, false);
    const snap = w.toSnapshot();
    const tensionAtSave = civ(3).aiRivalry!.tension[1];
    const saved = JSON.parse(JSON.stringify(snap.civs.find((c) => c.id === 3)!.aiRivalry));
    expect(saved).toEqual(civ(3).aiRivalry);

    // Snapshot is a deep copy: later changes do not leak into it (undo stack safety).
    civ(3).aiRivalry!.wars[2].exhaustion = 99;
    civ(3).aiRivalry!.tension[1] = 1;
    const snapCiv = snap.civs.find((c) => c.id === 3)!;
    expect(snapCiv.aiRivalry!.tension[1]).toBe(tensionAtSave);
    expect(snapCiv.aiRivalry!.wars[2].exhaustion).not.toBe(99);

    const restored = new WorldState('living_pantheon', 7, true);
    restored.restoreFromSnapshot(JSON.parse(JSON.stringify(snap)), true);
    const r3 = restored.getCiv(3)!;
    expect(r3.aiRivalry).toEqual(saved);
    expect(restored.getCiv(1)!.aiRivalry).toBeUndefined();
    expect(r3.relations[2]).toBe('war');

    // The restored world carries on: the war is still tracked and the campaign rebuilds itself.
    for (let i = 0; i < 2; i++) tick(restored, false);
    expect(r3.aiRivalry!.wars[2].startTick).toBe(saved.wars[2].startTick);
    expect(getAiCampaignInfo(restored, 3)?.routeFound).toBe(true);
  });

  it('loads old saves without rivalry state and sanitizes bad values', () => {
    expect(cloneAiRivalryState(undefined)).toBeUndefined();
    expect(cloneAiRivalryState(null)).toBeUndefined();
    const cleaned = cloneAiRivalryState({
      tension: { 2: 250, 3: -4, x: 5, 4: 'nope' },
      wars: { 2: { startTick: 'bad', aggressor: 1, exhaustion: 140 } },
      truceUntil: { 2: 90 },
    })!;
    expect(cleaned.tension).toEqual({ 2: 100, 3: 0 });
    expect(cleaned.wars[2]).toEqual({
      startTick: 0,
      aggressor: true,
      exhaustion: 100,
      startStrength: 0,
      enemyStartStrength: 0,
      startCities: 0,
      enemyStartCities: 0,
    });
    expect(cleaned.truceUntil).toEqual({ 2: 90 });

    const { w, civ } = makeArena({ 1: { x: 30, y: 30 }, 2: { x: 60, y: 128 }, 3: { x: 140, y: 128 } });
    const snap = w.toSnapshot();
    for (const c of snap.civs) delete (c as Partial<Civilization>).aiRivalry;
    const restored = new WorldState('living_pantheon', 7, true);
    restored.restoreFromSnapshot(JSON.parse(JSON.stringify(snap)), true);
    expect(restored.getCiv(3)!.aiRivalry).toBeUndefined();
    tick(restored, false);
    expect(restored.getCiv(3)!.aiRivalry).toBeDefined();
    void civ;
  });
});
