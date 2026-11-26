import { describe, expect, it } from 'vitest';
import {
  cloneDiplomacyStandings,
  computeRegionalCompetition,
  getStandingWith,
  stepDiplomacyAndCompetitionTick,
  syncSanctionedTradeRoutes,
} from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';
import { evaluateWorldTension } from '../sim/worldTension.ts';
import {
  COLONY_CHARTER_ORDER,
  ENVOY_COOLDOWN_TICKS,
  ENVOY_MISSION_DEFS,
  ENVOY_MISSION_ORDER,
  cloneColonyCharters,
  evaluateColonyChartersTick,
  executeEnvoyMission,
  getActiveSanctionEffects,
  getColonyCharterDeterrence,
  listManageableColonies,
  setColonyCharter,
  tickEnvoyCooldowns,
  toggleTradeSanction,
} from '../sim/envoysAndCharters.ts';

describe('Wave 3: Envoy Operations, Trade Sanctions & Colony Charters', () => {
  it('broker_rival_truce ends an AI-vs-AI war, raises envoyPrestigeCount, boosts bilateral trust & regional standing', () => {
    const world = new WorldState();
    world.infiniteMana = false;
    const chosen = world.getChosenCiv();
    const rivals = world.civs.filter((c) => c.id !== chosen.id && c.isAlive);
    expect(rivals.length).toBeGreaterThanOrEqual(2);
    const [rivalA, rivalB] = rivals;

    chosen.gold = 200;
    world.faith = 100;

    // Put rivalA and rivalB into an active AI-vs-AI war
    rivalA.relations[rivalB.id] = 'war';
    rivalB.relations[rivalA.id] = 'war';

    const compBefore = computeRegionalCompetition(world).get(chosen.id)!.competitivenessScore;
    const trustBefore = getStandingWith(chosen, rivalA.id).trust;

    const res = executeEnvoyMission(world, rivalA.id, 'broker_rival_truce');
    expect(res.ok).toBe(true);
    expect(res.endedWarWithCivId).toBe(rivalB.id);
    expect(rivalA.relations[rivalB.id]).toBe('neutral');
    expect(rivalB.relations[rivalA.id]).toBe('neutral');
    expect(chosen.envoyPrestigeCount).toBe(1);
    expect(getStandingWith(chosen, rivalA.id).trust).toBe(trustBefore + 14);
    expect(chosen.activeCharterBuffs?.some((b) => b.id === 'diplomatic_summit')).toBe(true);
    expect(chosen.gold).toBe(200 - ENVOY_MISSION_DEFS.broker_rival_truce.goldCost);
    expect(world.faith).toBe(100 - ENVOY_MISSION_DEFS.broker_rival_truce.faithCost);

    // Envoy prestige bolsters regional competitiveness & summit bid scores
    const compAfter = computeRegionalCompetition(world).get(chosen.id)!.competitivenessScore;
    expect(compAfter).toBeGreaterThan(compBefore);
  });

  it('recruit_master_scholars grants +45 knowledge, applies visiting_scholars buff, and shifts trust by standing tier', () => {
    const world = new WorldState();
    world.infiniteMana = false;
    const chosen = world.getChosenCiv();
    const [rivalCordial, rivalWary] = world.civs.filter((c) => c.id !== chosen.id && c.isAlive);

    chosen.gold = 200;
    const startKnowledge = chosen.knowledge;

    // 1) Cordial standing (>= 45 trust) -> +4 trust academic exchange
    const cordialTrustBefore = getStandingWith(chosen, rivalCordial.id).trust;
    expect(cordialTrustBefore).toBeGreaterThanOrEqual(45);
    const cordialRes = executeEnvoyMission(world, rivalCordial.id, 'recruit_master_scholars');
    expect(cordialRes.ok).toBe(true);
    expect(chosen.knowledge).toBe(startKnowledge + 45);
    expect(getStandingWith(chosen, rivalCordial.id).trust).toBe(cordialTrustBefore + 4);
    expect(chosen.activeCharterBuffs?.some((b) => b.id === 'visiting_scholars')).toBe(true);

    // 2) Wary standing (< 45 trust) -> -6 trust poaching resentment
    chosen.diplomacyStandings = chosen.diplomacyStandings ?? {};
    chosen.diplomacyStandings[rivalWary.id] = {
      ...getStandingWith(chosen, rivalWary.id),
      trust: 34,
      tier: 'wary',
    };
    rivalWary.diplomacyStandings = rivalWary.diplomacyStandings ?? {};
    rivalWary.diplomacyStandings[chosen.id] = {
      ...getStandingWith(rivalWary, chosen.id),
      trust: 34,
      tier: 'wary',
    };

    const waryRes = executeEnvoyMission(world, rivalWary.id, 'recruit_master_scholars');
    expect(waryRes.ok).toBe(true);
    expect(chosen.knowledge).toBe(startKnowledge + 90);
    expect(getStandingWith(chosen, rivalWary.id).trust).toBe(28);
  });

  it('counter_tariff_compact clears embargoActive & sanctionActive on both sides, rejects during war, and boosts seaport charter', () => {
    const world = new WorldState();
    world.infiniteMana = false;
    const chosen = world.getChosenCiv();
    const rival = world.civs.find((c) => c.id !== chosen.id && c.isAlive)!;
    chosen.gold = 200;
    world.faith = 100;

    // Cannot sign while at war (and must not spend gold/faith)
    world.setDiplomacy(chosen.id, rival.id, 'war');
    const warAttempt = executeEnvoyMission(world, rival.id, 'counter_tariff_compact');
    expect(warAttempt.ok).toBe(false);
    expect(chosen.gold).toBe(200);
    expect(world.faith).toBe(100);

    // Sign peace, activate embargo + sanction on both sides, then clear via Counter-Tariff Compact
    world.setDiplomacy(chosen.id, rival.id, 'neutral');
    toggleTradeSanction(world, rival.id);
    chosen.diplomacyStandings![rival.id].embargoActive = true;
    rival.diplomacyStandings![chosen.id].embargoActive = true;

    const trustBefore = getStandingWith(chosen, rival.id).trust;
    const res = executeEnvoyMission(world, rival.id, 'counter_tariff_compact');
    expect(res.ok).toBe(true);
    expect(getStandingWith(chosen, rival.id).embargoActive).toBe(false);
    expect(getStandingWith(chosen, rival.id).sanctionActive).toBe(false);
    expect(getStandingWith(rival, chosen.id).embargoActive).toBe(false);
    expect(getStandingWith(rival, chosen.id).sanctionActive).toBe(false);
    expect(getStandingWith(chosen, rival.id).trust).toBe(trustBefore + 10);
    expect(chosen.seaportCharterMult).toBeGreaterThan(1);
    expect(chosen.activeCharterBuffs?.some((b) => b.id === 'free_trade_corridor')).toBe(true);
  });

  it('recon_frontier reports target era, military units, gold & fortifications and enforces 10-tick cooldown & resource checks', () => {
    const world = new WorldState();
    world.infiniteMana = false;
    const chosen = world.getChosenCiv();
    const rival = world.civs.find((c) => c.id !== chosen.id && c.isAlive)!;
    expect(ENVOY_MISSION_ORDER.length).toBe(4);

    // Place a completed watchtower and spawn a soldier for rival
    const rCap = rival.capital!;
    const fortTile = world.tiles[rCap.y][rCap.x + 1];
    fortTile.ownerCivId = rival.id;
    fortTile.structure = 'watchtower';
    fortTile.buildProgress = 100;
    world.spawnUnit({
      role: 'soldier',
      civId: rival.id,
      x: rCap.x + 0.5,
      y: rCap.y + 0.5,
      tx: rCap.x + 0.5,
      ty: rCap.y + 0.5,
      state: 'idle',
      homeX: rCap.x,
      homeY: rCap.y,
      carryType: 'none',
      carryAmount: 0,
      hp: 100,
      maxHp: 100,
      attack: 16,
      cooldown: 0,
      era: rival.era,
      animPhase: 0,
      stateTimer: 1,
    });
    rival.gold = 142;

    // Reject when insufficient gold
    chosen.gold = 5;
    expect(executeEnvoyMission(world, rival.id, 'recon_frontier').ok).toBe(false);

    // Succeed once funded
    chosen.gold = 100;
    const recon = executeEnvoyMission(world, rival.id, 'recon_frontier');
    expect(recon.ok).toBe(true);
    expect(recon.intelReport).toContain(`Era ${rival.era}`);
    expect(recon.intelReport).toContain('142🪙');
    expect(recon.intelReport).toContain('Fortifications:');
    expect(chosen.activeCharterBuffs?.some((b) => b.id === 'frontier_watch')).toBe(true);
    expect(getStandingWith(chosen, rival.id).envoyCooldown).toBe(ENVOY_COOLDOWN_TICKS);

    // Blocked while cooldown > 0
    expect(executeEnvoyMission(world, rival.id, 'recon_frontier').ok).toBe(false);

    // Step 5 diplomacy ticks + 5 tickEnvoyCooldowns ticks -> cooldown reaches 0
    for (let i = 0; i < 5; i++) {
      stepDiplomacyAndCompetitionTick(world);
    }
    expect(getStandingWith(chosen, rival.id).envoyCooldown).toBe(ENVOY_COOLDOWN_TICKS - 5);
    for (let i = 0; i < 5; i++) {
      tickEnvoyCooldowns(chosen);
    }
    expect(getStandingWith(chosen, rival.id).envoyCooldown).toBe(0);

    // Reject broker_rival_truce when faith is insufficient
    world.faith = 3;
    chosen.gold = 100;
    expect(executeEnvoyMission(world, rival.id, 'broker_rival_truce').ok).toBe(false);
  });

  it('toggleTradeSanction & getActiveSanctionEffects model protectionism, export drag, route gold 0.35x penalty & cloning', () => {
    const world = new WorldState();
    world.infiniteMana = false;
    const chosen = world.getChosenCiv();
    const rivals = world.civs.filter((c) => c.id !== chosen.id && c.isAlive);
    const [rival1, rival2] = rivals;

    // Build markets and establish a Trade Pact route with rival1
    const cCap = chosen.capital!;
    const rCap = rival1.capital!;
    world.tiles[cCap.y][cCap.x + 1].ownerCivId = chosen.id;
    world.tiles[cCap.y][cCap.x + 1].structure = 'market';
    world.tiles[cCap.y][cCap.x + 1].buildProgress = 100;
    world.tiles[rCap.y][rCap.x + 1].ownerCivId = rival1.id;
    world.tiles[rCap.y][rCap.x + 1].structure = 'market';
    world.tiles[rCap.y][rCap.x + 1].buildProgress = 100;
    world.setDiplomacy(chosen.id, rival1.id, 'trade');
    world.rebuildTradeRoutes();

    const route = world.tradeRoutes.find(
      (r) =>
        (r.fromCivId === chosen.id && r.toCivId === rival1.id) ||
        (r.fromCivId === rival1.id && r.toCivId === chosen.id)
    )!;
    expect(route).toBeDefined();
    const unsanctionedRouteGold = route.goldPerTick;
    const trustBefore = getStandingWith(chosen, rival1.id).trust;

    // Turn ON trade sanction against rival1
    const onRes = toggleTradeSanction(world, rival1.id);
    expect(onRes.ok).toBe(true);
    expect(onRes.sanctionActive).toBe(true);
    expect(getStandingWith(chosen, rival1.id).trust).toBe(trustBefore - 10);
    expect(route.goldPerTick).toBeCloseTo(Number((unsanctionedRouteGold * 0.35).toFixed(1)), 1);

    // Persist sanctionActive across stepDiplomacyAndCompetitionTick & cloneDiplomacyStandings
    stepDiplomacyAndCompetitionTick(world);
    expect(getStandingWith(chosen, rival1.id).sanctionActive).toBe(true);
    expect(getStandingWith(chosen, rival1.id).driverSummary).toContain('Trade Sanctions');
    const cloned = cloneDiplomacyStandings(chosen.diplomacyStandings);
    expect(cloned?.[rival1.id]?.sanctionActive).toBe(true);

    const eff1 = getActiveSanctionEffects(chosen);
    expect(eff1.activeSanctionCount).toBe(1);
    expect(eff1.domesticIndustryMult).toBeCloseTo(1.06, 3);
    expect(eff1.exportDragMult).toBeCloseTo(0.93, 3);
    expect(eff1.diplomaticFrictionBonus).toBe(5);
    // PR #29 review #4: the sanctioned rival gets no protectionist industry boost of its own
    expect(getActiveSanctionEffects(rival1).activeSanctionCount).toBe(0);
    expect(getActiveSanctionEffects(rival1).domesticIndustryMult).toBe(1);
    stepDiplomacyAndCompetitionTick(world);
    expect(getActiveSanctionEffects(rival1).activeSanctionCount).toBe(0);
    expect(getActiveSanctionEffects(chosen).activeSanctionCount).toBe(1);

    // Impose a second sanction on rival2 and test cap behavior
    toggleTradeSanction(world, rival2.id);
    const eff2 = getActiveSanctionEffects(chosen);
    expect(eff2.activeSanctionCount).toBe(2);
    expect(eff2.domesticIndustryMult).toBeCloseTo(1.12, 3);
    expect(eff2.exportDragMult).toBeCloseTo(0.93 * 0.93, 2);
    expect(eff2.diplomaticFrictionBonus).toBe(10);

    // Toggle OFF sanction on rival1
    const offRes = toggleTradeSanction(world, rival1.id);
    expect(offRes.ok).toBe(true);
    expect(offRes.sanctionActive).toBe(false);
    expect(getActiveSanctionEffects(chosen).activeSanctionCount).toBe(1);
  });

  it('sanctioned route gold survives save/load and route rebuilds without a second cut (PR #29 re-review)', () => {
    const world = new WorldState();
    world.infiniteMana = false;
    const chosen = world.getChosenCiv();
    const rival = world.civs.find((c) => c.id !== chosen.id && c.isAlive)!;
    world.setDiplomacy(chosen.id, rival.id, 'trade');
    world.rebuildTradeRoutes();
    const findRoute = (w: WorldState) =>
      w.tradeRoutes.find(
        (r) =>
          (r.fromCivId === chosen.id && r.toCivId === rival.id) ||
          (r.fromCivId === rival.id && r.toCivId === chosen.id)
      )!;
    const fullGold = findRoute(world).goldPerTick;
    expect(fullGold).toBeGreaterThan(0);
    const cutGold = Number((fullGold * 0.35).toFixed(1));

    toggleTradeSanction(world, rival.id);
    expect(findRoute(world).goldPerTick).toBeCloseTo(cutGold, 1);

    // Reload: the cut must not be applied again, and lifting must restore the full value.
    const loaded = WorldState.deserialize(world.serialize());
    syncSanctionedTradeRoutes(loaded);
    expect(findRoute(loaded).goldPerTick).toBeCloseTo(cutGold, 1);
    toggleTradeSanction(loaded, rival.id);
    expect(findRoute(loaded).goldPerTick).toBeCloseTo(fullGold, 1);

    // A rebuild while sanctioned bakes the cut in and records the full value to restore.
    toggleTradeSanction(world, rival.id); // lift
    toggleTradeSanction(world, rival.id); // impose again
    world.rebuildTradeRoutes();
    syncSanctionedTradeRoutes(world);
    expect(findRoute(world).goldPerTick).toBeCloseTo(cutGold, 1);
    toggleTradeSanction(world, rival.id);
    expect(findRoute(world).goldPerTick).toBeCloseTo(fullGold, 1);
  });

  it('ends a sanction when its target falls, and can still lift one held against a dead realm', () => {
    const world = new WorldState();
    world.infiniteMana = false;
    const chosen = world.getChosenCiv();
    const [rival1, rival2] = world.civs.filter((c) => c.id !== chosen.id && c.isAlive);

    expect(toggleTradeSanction(world, rival1.id).sanctionActive).toBe(true);
    expect(toggleTradeSanction(world, rival2.id).sanctionActive).toBe(true);
    expect(getActiveSanctionEffects(chosen).activeSanctionCount).toBe(2);

    // rival2 falls: "Lift Sanction" still works on it (it used to fail with "Select a living foreign realm")
    rival2.isAlive = false;
    const lifted = toggleTradeSanction(world, rival2.id);
    expect(lifted.ok).toBe(true);
    expect(lifted.sanctionActive).toBe(false);
    // ...but a new sanction on a dead realm is still refused
    expect(toggleTradeSanction(world, rival2.id).ok).toBe(false);

    // rival1 falls with the sanction still on: the next diplomacy tick lets it lapse
    rival1.isAlive = false;
    stepDiplomacyAndCompetitionTick(world);
    expect(getStandingWith(chosen, rival1.id).sanctionActive).toBe(false);
    expect(getActiveSanctionEffects(chosen).activeSanctionCount).toBe(0);
    expect(getActiveSanctionEffects(chosen).domesticIndustryMult).toBe(1);
  });

  it('listManageableColonies & setColonyCharter manage secondary cities and vassals while pruning stale entries', () => {
    const world = new WorldState();
    const chosen = world.getChosenCiv();
    const rival = world.civs.find((c) => c.id !== chosen.id && c.isAlive)!;
    expect(COLONY_CHARTER_ORDER.length).toBe(6);

    // Add a secondary town and subjugate a vassal
    const secondTown = { x: 88, y: 92 };
    chosen.cities.push(secondTown);
    rival.vassalOf = chosen.id;
    chosen.colonyCharters = {
      'city:1,1': 'free_port', // Stale town key that should be pruned
    };

    const colonies = listManageableColonies(world, chosen);
    expect(colonies.map((c) => c.key)).toEqual([`city:88,92`, `vassal:${rival.id}`]);
    expect(chosen.colonyCharters['city:1,1']).toBeUndefined();

    // Assign distinct charters and clone them
    expect(setColonyCharter(world, 'city:88,92', 'breadbasket').ok).toBe(true);
    expect(setColonyCharter(world, `vassal:${rival.id}`, 'mining_colony').ok).toBe(true);
    expect(setColonyCharter(world, 'vassal:999', 'free_port').ok).toBe(false);

    const cloned = cloneColonyCharters(chosen.colonyCharters);
    expect(cloned).toEqual({
      'city:88,92': 'breadbasket',
      [`vassal:${rival.id}`]: 'mining_colony',
    });
  });

  it('evaluateColonyChartersTick yields distinct era-scaled resources with 1.5x vassal multiplier and heals garrison units', () => {
    const world = new WorldState();
    world.infiniteMana = false;
    const chosen = world.getChosenCiv();
    const rival = world.civs.find((c) => c.id !== chosen.id && c.isAlive)!;

    chosen.era = 2;
    world.faith = 50;
    const secondTown = { x: 90, y: 90 };
    chosen.cities = [chosen.capital!, secondTown];

    // PR #29 review #7: an unchartered town (the default for every civ, AI included) pays nothing
    chosen.colonyCharters = undefined;
    const goldBefore = chosen.gold;
    const unchartered = evaluateColonyChartersTick(world, chosen);
    expect(unchartered.goldDelta).toBe(0);
    expect(unchartered.foodDelta).toBe(0);
    expect(chosen.gold).toBe(goldBefore);

    // Compare secondary town breadbasket yield vs vassal breadbasket yield (1.5x!)
    setColonyCharter(world, 'city:90,90', 'breadbasket');
    const townFoodYield = evaluateColonyChartersTick(world, chosen).foodDelta;
    expect(townFoodYield).toBeGreaterThan(0);

    chosen.cities = [chosen.capital!]; // Remove secondary town, switch to vassal with same charter
    rival.vassalOf = chosen.id;
    setColonyCharter(world, `vassal:${rival.id}`, 'breadbasket');
    const vassalFoodYield = evaluateColonyChartersTick(world, chosen).foodDelta;
    expect(vassalFoodYield).toBeCloseTo(townFoodYield * 1.5, 1);

    // Test mining_colony (+wood & +stone), free_port (+gold), scholarly_abbey (+knowledge & +faith), frontier_garrison (+deterrence & heal)
    chosen.cities = [chosen.capital!, secondTown];
    setColonyCharter(world, 'city:90,90', 'scholarly_abbey');
    setColonyCharter(world, `vassal:${rival.id}`, 'frontier_garrison');

    const injuredSoldier = world.spawnUnit({
      role: 'soldier',
      civId: chosen.id,
      x: chosen.capital!.x + 0.5,
      y: chosen.capital!.y + 0.5,
      tx: chosen.capital!.x + 0.5,
      ty: chosen.capital!.y + 0.5,
      state: 'idle',
      homeX: chosen.capital!.x,
      homeY: chosen.capital!.y,
      carryType: 'none',
      carryAmount: 0,
      hp: 60,
      maxHp: 120,
      attack: 18,
      cooldown: 0,
      era: chosen.era,
      animPhase: 0,
      stateTimer: 1,
    });

    const awaySoldier = world.spawnUnit({
      ...injuredSoldier,
      x: 3.5,
      y: 3.5,
      tx: 3.5,
      ty: 3.5,
      hp: 60,
    });
    world.tiles[chosen.capital!.y][chosen.capital!.x].ownerCivId = chosen.id;
    world.tiles[3][3].ownerCivId = null;

    const loreBefore = chosen.knowledge;
    const faithBefore = world.faith;
    const tickYield = evaluateColonyChartersTick(world, chosen);
    expect(tickYield.knowledgeDelta).toBeGreaterThan(0);
    expect(tickYield.faithDelta).toBeGreaterThan(0);
    expect(tickYield.deterrenceBonus).toBeGreaterThan(0);
    expect(chosen.knowledge).toBeCloseTo(loreBefore + tickYield.knowledgeDelta, 2);
    expect(world.faith).toBeCloseTo(faithBefore + tickYield.faithDelta, 2);
    expect(injuredSoldier.hp).toBeGreaterThan(60);
    // Garrison healing reaches only troops on the realm's own soil
    expect(awaySoldier.hp).toBe(60);
    // ...and Frontier Garrison deterrence now reaches World Tension (it used to be discarded)
    expect(getColonyCharterDeterrence(world, chosen)).toBe(tickYield.deterrenceBonus);
    const withGarrison = evaluateWorldTension(world).garrisonDeterrence;
    chosen.colonyCharters = {};
    const without = evaluateWorldTension(world).garrisonDeterrence;
    expect(withGarrison).toBeGreaterThan(without);
    expect(withGarrison).toBe(Math.min(50, without + tickYield.deterrenceBonus)); // garrisonDeterrence caps at 50
  });
});
