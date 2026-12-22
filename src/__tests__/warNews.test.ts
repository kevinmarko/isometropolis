/**
 * War headlines (rivalNews.ts) and the player's peace offers (peaceOffers.ts + the peace hook in aiRivalry.ts).
 * Uses the same small controlled world as aiRivalry.test.ts: flat grass, bare WorldState, hand-placed troops.
 */
import { describe, expect, it } from 'vitest';
import { AI_RIVALRY_CFG, declareAiWar, stepAiRivalryForCiv } from '../sim/aiRivalry.ts';
import { createDefaultBudget } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { generateCityHeadlines } from '../sim/newsTicker.ts';
import { stepPeaceOffer } from '../sim/peaceOffers.ts';
import {
  ARMY_MIN_MARCH_TICKS,
  ARMY_NEWS_COOLDOWN,
  MAX_ITEMS_PER_TICK,
  WAR_DRAG_INTERVAL,
  stepRivalNews,
  type CampaignView,
  type RivalNewsWorld,
} from '../sim/rivalNews.ts';
import { Civilization, MAP_SIZE, Tile, UnitAgent } from '../types.ts';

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

function makeCiv(id: number, x: number, y: number): Civilization {
  return {
    id,
    name: ['', 'Solaris', 'Azurea', 'Sylvan'][id] ?? `Civ${id}`,
    color: '#f59e0b',
    accentColor: '#fef08a',
    era: 2,
    isAlive: true,
    capital: { x, y },
    cities: [{ x, y }],
    food: 200,
    wood: 200,
    stone: 200,
    gold: 5000,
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
    ordinances: { transit_subsidy: false, clean_air: false, night_markets: false, free_clinics: false, zero_waste: false,
 congestion_pricing: false,
 green_roof_mandate: false,
 nightlife_24h: false,
 historic_zone: false, seismic_code: false, },
    budget: createDefaultBudget(),
    relations: {},
  };
}

/** Flat world: civ 1 is the player (west), civ 3 (Sylvan) the AI aggressor. */
function makeArena(): { w: WorldState; civ: (id: number) => Civilization } {
  const halls: Record<number, { x: number; y: number }> = { 1: { x: 60, y: 128 }, 2: { x: 30, y: 30 }, 3: { x: 140, y: 128 } };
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
  w.totalTicks = 100;
  w.civs = [1, 2, 3].map((id) => makeCiv(id, halls[id].x, halls[id].y));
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
    hall.structureEra = 2;
  }
  return { w, civ: (id) => w.getCiv(id)! };
}

function addTroops(w: WorldState, civId: number, n: number, at: { x: number; y: number }): UnitAgent[] {
  const out: UnitAgent[] = [];
  for (let i = 0; i < n; i++) {
    const x = at.x + 0.5 + (i % 4) - 1.5;
    const y = at.y + 0.5 + Math.floor(i / 4) - 1;
    out.push(
      w.spawnUnit({
        role: 'soldier',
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
        era: 2,
        animPhase: 0,
        stateTimer: 0.2,
      })
    );
  }
  return out;
}

/** One macro tick without unit simulation: rivalry for every civ, then the offer expiry step. */
function tick(w: WorldState): void {
  w.totalTicks++;
  for (const c of w.civs) stepAiRivalryForCiv(w, c);
  stepPeaceOffer(w);
}

/** Sylvan (3) attacked the player (1) and is hopelessly outmatched, so it sues for peace. */
function suingWar() {
  const a = makeArena();
  addTroops(a.w, 3, 2, { x: 140, y: 128 });
  addTroops(a.w, 1, 12, { x: 60, y: 128 });
  declareAiWar(a.w, a.civ(3), a.civ(1), 'an old rivalry');
  return a;
}

function runUntilOffer(w: WorldState, max = 80): void {
  for (let i = 0; i < max && !w.pendingPeaceOffer; i++) tick(w);
}

describe('peace offers to the player', () => {
  it('creates an offer instead of signing peace automatically', () => {
    const { w, civ } = suingWar();
    runUntilOffer(w);
    const offer = w.pendingPeaceOffer!;
    expect(offer).toBeTruthy();
    expect(offer.fromCivId).toBe(3);
    expect(offer.kind).toBe('sues');
    expect(offer.indemnity).toBeGreaterThan(0);
    expect(offer.indemnity).toBeLessThanOrEqual(civ(3).gold * AI_RIVALRY_CFG.indemnityMaxPurseShare);
    expect(offer.expiresTick - offer.createdTick).toBe(AI_RIVALRY_CFG.peaceOfferExpiryTicks);
    expect(civ(3).relations[1]).toBe('war');
    expect(civ(1).relations[3]).toBe('war');
    expect(w.chronicle.some((e) => /begs for peace/.test(e.text))).toBe(true);
    // Only one offer at a time; the ticker shows it.
    const id = offer.id;
    for (let i = 0; i < 10; i++) tick(w);
    expect(w.pendingPeaceOffer?.id).toBe(id);
    expect(w.chronicle.filter((e) => /begs for peace/.test(e.text)).length).toBe(1);
    const head = generateCityHeadlines(w).find((h) => h.actionKind === 'peace');
    expect(head?.severity).toBe('urgent');
  });

  it('accept: indemnity paid, treaty signed, truce starts', () => {
    const { w, civ } = suingWar();
    runUntilOffer(w);
    const offer = w.pendingPeaceOffer!;
    const goldBefore = { me: civ(1).gold, ai: civ(3).gold };
    expect(w.acceptPeaceOffer()).toBe(true);
    expect(w.pendingPeaceOffer).toBeNull();
    expect(civ(1).relations[3]).toBe('neutral');
    expect(civ(3).relations[1]).toBe('neutral');
    expect(civ(1).gold).toBe(goldBefore.me + offer.indemnity);
    expect(civ(3).gold).toBe(goldBefore.ai - offer.indemnity);
    expect(civ(3).aiRivalry!.wars[1]).toBeUndefined();
    expect(civ(3).aiRivalry!.truceUntil[1]).toBe(w.totalTicks + AI_RIVALRY_CFG.truceTicks);
    expect(w.chronicle.some((e) => /sued Solaris for peace/.test(e.text))).toBe(true);
    expect(w.chronicle.some((e) => /paid you \d+ Gold/.test(e.text))).toBe(true);
    expect(w.acceptPeaceOffer()).toBe(false);
  });

  it('refuse: still at war, cooldown, then a better offer; repeated refusals make a losing AI submit', () => {
    const { w, civ } = suingWar();
    runUntilOffer(w);
    const first = w.pendingPeaceOffer!;
    expect(w.refusePeaceOffer()).toBe(true);
    expect(w.pendingPeaceOffer).toBeNull();
    expect(civ(3).relations[1]).toBe('war');
    const rec = civ(3).aiRivalry!.wars[1];
    expect(rec.peaceRefusals).toBe(1);
    expect(rec.exhaustion).toBeLessThanOrEqual(AI_RIVALRY_CFG.peaceRefusedExhaustion);
    expect(w.chronicle.some((e) => /You refused peace with Sylvan/.test(e.text))).toBe(true);
    const until = rec.peaceRefusedUntil!;
    expect(until).toBe(w.totalTicks + AI_RIVALRY_CFG.peaceRefuseCooldown);

    // No re-offer during the cooldown.
    while (w.totalTicks < until - 1) {
      tick(w);
      expect(w.pendingPeaceOffer).toBeNull();
    }
    runUntilOffer(w);
    const second = w.pendingPeaceOffer!;
    expect(second).toBeTruthy();
    expect(second.createdTick).toBeGreaterThanOrEqual(until);
    expect(second.indemnity).toBeGreaterThan(first.indemnity);

    // Refuse until the cap: the next time, Sylvan submits as the player's vassal instead of asking again.
    for (let n = 1; n < AI_RIVALRY_CFG.maxPeaceRefusals - 1; n++) {
      expect(w.refusePeaceOffer()).toBe(true);
      runUntilOffer(w);
      expect(w.pendingPeaceOffer).toBeTruthy();
    }
    expect(w.refusePeaceOffer()).toBe(true);
    for (let i = 0; i < 80 && civ(3).vassalOf == null; i++) tick(w);
    expect(civ(3).vassalOf).toBe(1);
    expect(w.pendingPeaceOffer).toBeNull();
    expect(civ(3).aiRivalry!.wars[1]).toBeUndefined();
  });

  it('expiry accepts automatically, and a stale offer is dropped', () => {
    const { w, civ } = suingWar();
    runUntilOffer(w);
    const offer = w.pendingPeaceOffer!;
    while (w.totalTicks < offer.expiresTick - 1) tick(w);
    expect(w.pendingPeaceOffer).toBeTruthy();
    expect(civ(3).relations[1]).toBe('war');
    tick(w);
    expect(w.pendingPeaceOffer).toBeNull();
    expect(civ(3).relations[1]).toBe('neutral');
    expect(w.chronicle.some((e) => /did not answer in time/.test(e.text))).toBe(true);

    // The player makes peace some other way first: the offer just disappears.
    const b = suingWar();
    runUntilOffer(b.w);
    b.civ(1).relations[3] = 'neutral';
    b.civ(3).relations[1] = 'neutral';
    stepPeaceOffer(b.w);
    expect(b.w.pendingPeaceOffer).toBeNull();
  });

  it('exhaustion offers a white peace with no payment', () => {
    const { w, civ } = makeArena();
    addTroops(w, 3, 8, { x: 140, y: 128 });
    addTroops(w, 1, 8, { x: 60, y: 128 });
    declareAiWar(w, civ(3), civ(1), 'an old rivalry');
    runUntilOffer(w, 250); // armies stand still: a pure stalemate
    const offer = w.pendingPeaceOffer!;
    expect(offer).toBeTruthy();
    expect(offer.kind).toBe('exhausted');
    expect(offer.indemnity).toBe(0);
    expect(civ(3).relations[1]).toBe('war');
    expect(w.acceptPeaceOffer()).toBe(true);
    expect(civ(1).relations[3]).toBe('neutral');
    expect(w.chronicle.some((e) => /signed a peace treaty/.test(e.text))).toBe(true);
  });

  it('never offers peace for a war the player started', () => {
    const { w, civ } = makeArena();
    addTroops(w, 3, 2, { x: 140, y: 128 });
    addTroops(w, 1, 12, { x: 60, y: 128 });
    civ(1).relations[3] = 'war';
    civ(3).relations[1] = 'war';
    for (let i = 0; i < 300; i++) tick(w);
    expect(w.pendingPeaceOffer).toBeNull();
    expect(civ(3).relations[1]).toBe('war');
  });

  it('round-trips a pending offer and the refusal cooldown through a save', () => {
    const { w } = suingWar();
    runUntilOffer(w);
    const offer = { ...w.pendingPeaceOffer! };
    const restored = new WorldState('living_pantheon', 7, true);
    restored.restoreFromSnapshot(JSON.parse(JSON.stringify(w.toSnapshot())), true);
    expect(restored.pendingPeaceOffer).toEqual(offer);
    expect(restored.refusePeaceOffer()).toBe(true);
    expect(restored.getCiv(3)!.aiRivalry!.wars[1].peaceRefusals).toBe(1);
    const refusedUntil = restored.getCiv(3)!.aiRivalry!.wars[1].peaceRefusedUntil;
    expect(refusedUntil).toBeGreaterThan(0);

    // Refusal bookkeeping survives a second save/load.
    const again = new WorldState('living_pantheon', 7, true);
    again.restoreFromSnapshot(JSON.parse(JSON.stringify(restored.toSnapshot())), true);
    expect(again.pendingPeaceOffer).toBeNull();
    expect(again.getCiv(3)!.aiRivalry!.wars[1].peaceRefusals).toBe(1);
    expect(again.getCiv(3)!.aiRivalry!.wars[1].peaceRefusedUntil).toBe(refusedUntil);

    // Old saves have no offer at all.
    const snap = JSON.parse(JSON.stringify(w.toSnapshot()));
    delete snap.pendingPeaceOffer;
    const old = new WorldState('living_pantheon', 7, true);
    old.restoreFromSnapshot(snap, true);
    expect(old.pendingPeaceOffer).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------------

function civStub(id: number, name: string, over: Partial<Civilization> = {}): Civilization {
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
    relations: {},
    ...over,
  } as unknown as Civilization;
}

function newsWorld() {
  const me = civStub(0, 'Me');
  const ai = civStub(1, 'Sylvan');
  const other = civStub(2, 'Azurea');
  me.relations = { 1: 'war', 2: 'neutral' };
  ai.relations = { 0: 'war', 2: 'neutral' };
  other.relations = { 0: 'neutral', 1: 'neutral' };
  ai.aiRivalry = {
    tension: {},
    truceUntil: {},
    wars: {
      0: { startTick: 0, aggressor: true, exhaustion: 10, startStrength: 10, enemyStartStrength: 10, startCities: 1, enemyStartCities: 1 },
    },
  };
  const log: Array<{ text: string; severity?: string }> = [];
  let camp: CampaignView | null = null;
  const w: RivalNewsWorld = {
    civs: [me, ai, other],
    chosenCivId: 0,
    totalTicks: 1,
    campaignInfo: (id) => (id === 1 ? camp : null),
    addChronicle: (text, severity) => {
      log.push({ text, severity });
    },
  };
  return {
    w,
    me,
    ai,
    other,
    log,
    setCamp: (c: CampaignView | null) => {
      camp = c;
    },
    tick: (n = 1) => {
      for (let i = 0; i < n; i++) {
        w.totalTicks++;
        stepRivalNews(w);
      }
    },
  };
}

const marching = (units: number, enemyId = 0): CampaignView => ({
  enemyId,
  routeFound: true,
  memberIds: Array.from({ length: units }, (_, i) => i + 1),
});

describe('war headlines', () => {
  it('announces a march once, with a cooldown, then "driven back" once', () => {
    const t = newsWorld();
    t.tick(); // baseline
    t.setCamp(marching(14));
    t.tick();
    expect(t.log.map((l) => l.text)).toEqual(["Sylvan's army (14 units) is marching on your realm."]);
    // Still marching: silent.
    t.tick(10);
    expect(t.log.filter((l) => /marching/.test(l.text)).length).toBe(1);

    // The army falls apart and re-forms inside the cooldown: no second march line, no spam.
    t.tick(ARMY_MIN_MARCH_TICKS);
    t.setCamp(null);
    t.tick();
    expect(t.log.filter((l) => /driven back/.test(l.text)).length).toBe(1);
    expect(t.log.find((l) => /driven back/.test(l.text))!.text).toBe("Sylvan's army was driven back from your lands.");
    t.setCamp(marching(9));
    t.tick(3);
    t.setCamp(null);
    t.tick(3);
    expect(t.log.filter((l) => /marching/.test(l.text)).length).toBe(1);
    expect(t.log.filter((l) => /driven back/.test(l.text)).length).toBe(1);

    // After the cooldown a fresh march is news again.
    t.tick(ARMY_NEWS_COOLDOWN);
    t.setCamp(marching(11));
    t.tick();
    expect(t.log.filter((l) => /marching/.test(l.text)).length).toBe(2);
  });

  it('ignores tiny armies, unreachable targets, and armies whose war is over', () => {
    const t = newsWorld();
    t.tick();
    t.setCamp(marching(2));
    t.tick(3);
    t.setCamp({ ...marching(10), routeFound: false });
    t.tick(3);
    expect(t.log.length).toBe(0);
    // A march that ends because peace was signed is not a defeat.
    t.setCamp(marching(10));
    t.tick(ARMY_MIN_MARCH_TICKS + 1);
    t.ai.relations[0] = 'neutral';
    t.me.relations[1] = 'neutral';
    t.setCamp(null);
    t.tick(3);
    expect(t.log.some((l) => /driven back/.test(l.text))).toBe(false);
  });

  it('names AI-vs-AI wars and stays silent about a baseline that already existed', () => {
    const t = newsWorld();
    t.setCamp(marching(8, 2));
    t.ai.relations[2] = 'war';
    t.other.relations[1] = 'war';
    t.tick(); // first run is the baseline: an army that is already out is not "news"
    expect(t.log.length).toBe(0);
    t.setCamp(null);
    t.tick(ARMY_MIN_MARCH_TICKS + 1);
    t.setCamp(marching(8, 2));
    t.tick(ARMY_NEWS_COOLDOWN + 1);
    t.setCamp(null);
    t.tick();
    t.setCamp(marching(8, 2));
    t.tick();
    expect(t.log.some((l) => l.text === "Sylvan's army (8 units) is marching on Azurea." && l.severity === 'info')).toBe(true);
  });

  it('reports a long war once per interval and respects the per-tick cap', () => {
    const t = newsWorld();
    t.tick();
    const drags = () => t.log.filter((l) => /dragged on/.test(l.text));
    t.tick(WAR_DRAG_INTERVAL - 5);
    expect(drags().length).toBe(0);
    t.tick(10);
    expect(drags().length).toBe(1);
    expect(drags()[0].text).toMatch(/^Your war with Sylvan has dragged on for \d+ years\.$/);
    t.tick(WAR_DRAG_INTERVAL - 15);
    expect(drags().length).toBe(1);
    t.tick(20);
    expect(drags().length).toBe(2);

    // Many things at once: never more than MAX_ITEMS_PER_TICK in one tick.
    const c = newsWorld();
    c.tick();
    c.setCamp(marching(10));
    c.ai.era = 3;
    c.other.era = 3;
    c.other.wonderBuilt = true;
    c.ai.wonderBuilt = true;
    c.ai.cities.push({ x: 9, y: 9 });
    const before = c.log.length;
    c.tick();
    expect(c.log.length - before).toBeLessThanOrEqual(MAX_ITEMS_PER_TICK);
  });

  it('keeps its state optional so older saves load, and survives JSON', () => {
    const t = newsWorld();
    t.tick();
    t.setCamp(marching(6));
    t.tick();
    const saved = JSON.parse(JSON.stringify(t.w.rivalNews));
    expect(saved.armies['1:0'].marching).toBe(true);
    // Old save: no armies / warMark fields.
    const old = JSON.parse(JSON.stringify(saved));
    delete old.armies;
    delete old.warMark;
    t.w.rivalNews = old;
    expect(() => t.tick(3)).not.toThrow();
    expect(t.w.rivalNews!.armies).toBeDefined();
    expect(t.w.rivalNews!.warMark).toBeDefined();
  });
});
