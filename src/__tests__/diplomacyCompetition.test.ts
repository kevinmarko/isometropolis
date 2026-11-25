import { describe, expect, it } from 'vitest';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  ALLIANCE_TRUST_REQ,
  computeRegionalCompetition,
  getStandingWith,
  stepDiplomacyAndCompetitionTick,
} from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';
import { generateCityHeadlines } from '../sim/newsTicker.ts';
import { evaluateCrossCivLabor } from '../sim/regional.ts';

describe('Real Diplomacy, Trust, Border Pollution Embargoes & Regional Competition', () => {
  it('enforces Trust gates on Sacred Alliance and shifts standing via Gift, Cultural Envoy, and Tribute', () => {
    const world = new WorldState();
    world.infiniteMana = false;
    const chosen = world.getChosenCiv();
    const rival = world.civs.find((c) => c.id !== chosen.id && c.isAlive)!;
    chosen.gold = 200;
    rival.gold = 80;
    world.faith = 120;

    // Baseline trust (55) is below ALLIANCE_TRUST_REQ (65) -> raw alliance action requires building trust first
    const baseSt = getStandingWith(chosen, rival.id);
    expect(baseSt.trust).toBeLessThan(ALLIANCE_TRUST_REQ);
    const prematureAlly = world.executeDiplomacyAction(rival.id, 'alliance');
    expect(prematureAlly.ok).toBe(false);

    // Sending a Gift (+18 Trust) warms relations into Trade and pushes Trust above 65
    const giftRes = world.executeDiplomacyAction(rival.id, 'gift');
    expect(giftRes.ok).toBe(true);
    expect(getStandingWith(chosen, rival.id).trust).toBeGreaterThanOrEqual(ALLIANCE_TRUST_REQ);

    // Now Sacred Alliance succeeds!
    const allyRes = world.executeDiplomacyAction(rival.id, 'alliance');
    expect(allyRes.ok).toBe(true);
    expect(chosen.relations[rival.id]).toBe('alliance');

    // Demanding Tribute erodes Trust (-18)
    const trustBeforeTrib = getStandingWith(chosen, rival.id).trust;
    const tribRes = world.executeDiplomacyAction(rival.id, 'tribute');
    expect(tribRes.ok).toBe(true);
    expect(getStandingWith(chosen, rival.id).trust).toBeLessThan(trustBeforeTrib);
  });

  it('triggers unilateral Tariff Embargoes from heavy border smog spillover and lifts them via Cultural Envoys + cleanup', () => {
    const world = new WorldState();
    world.infiniteMana = false;
    const chosen = world.getChosenCiv();
    const rival = world.civs.find((c) => c.id !== chosen.id && c.isAlive)!;
    world.setDiplomacy(chosen.id, rival.id, 'trade');
    world.faith = 120;

    // Create a shared polluted border strip where chosen dumps heavy smog (75) adjacent to rival's tiles
    for (let dx = 0; dx < 8; dx++) {
      const myTile = world.tiles[60][60 + dx];
      myTile.ownerCivId = chosen.id;
      myTile.elevation = 1;
      myTile.terrain = 'grass';
      myTile.pollution = 78;

      const rivalTile = world.tiles[62][60 + dx];
      rivalTile.ownerCivId = rival.id;
      rivalTile.elevation = 1;
      rivalTile.terrain = 'grass';
      rivalTile.pollution = 5;
    }

    stepDiplomacyAndCompetitionTick(world);
    const stAfterSmog = getStandingWith(chosen, rival.id);
    expect(stAfterSmog.borderSmogSpillover).toBeGreaterThanOrEqual(26);
    expect(stAfterSmog.embargoActive).toBe(true);
    // Rival unilaterally suspends Trade Pact back to neutral!
    expect(chosen.relations[rival.id]).toBe('neutral');
    expect(generateCityHeadlines(world).some((h) => h.text.includes('Tariff Embargo'))).toBe(true);

    // Clean up border smog & send a Cultural Envoy (15 Faith) to restore Trust and lift the embargo
    for (let dx = 0; dx < 8; dx++) {
      world.tiles[60][60 + dx].pollution = 4;
    }
    const envoyRes = world.executeDiplomacyAction(rival.id, 'envoy');
    expect(envoyRes.ok).toBe(true);
    stepDiplomacyAndCompetitionTick(world);
    expect(getStandingWith(chosen, rival.id).embargoActive).toBe(false);
  });

  it('boosts bilateral TradeRoute gold and Cross-Civ Commuter wage taxes via Sister-City Compact', () => {
    const world = new WorldState();
    world.infiniteMana = false;
    const chosen = world.getChosenCiv();
    const rival = world.civs.find((c) => c.id !== chosen.id && c.isAlive)!;
    chosen.gold = 200;
    world.faith = 100;

    // Ensure both capitals have markets so external trade route forms
    const cCap = chosen.capital!;
    const rCap = rival.capital!;
    world.tiles[cCap.y][cCap.x + 1].ownerCivId = chosen.id;
    world.tiles[cCap.y][cCap.x + 1].structure = 'market';
    world.tiles[cCap.y][cCap.x + 1].buildProgress = 100;
    world.tiles[rCap.y][rCap.x + 1].ownerCivId = rival.id;
    world.tiles[rCap.y][rCap.x + 1].structure = 'market';
    world.tiles[rCap.y][rCap.x + 1].buildProgress = 100;

    // Warm trust via Envoy so Compact (>= 62 Trust) is unlocked
    expect(world.executeDiplomacyAction(rival.id, 'envoy').ok).toBe(true);
    world.setDiplomacy(chosen.id, rival.id, 'trade');
    world.rebuildTradeRoutes();
    const routeBefore = world.tradeRoutes.find(
      (r) =>
        (r.fromCivId === chosen.id && r.toCivId === rival.id) ||
        (r.fromCivId === rival.id && r.toCivId === chosen.id)
    )!;
    expect(routeBefore).toBeDefined();
    const baseRouteGold = routeBefore.goldPerTick;

    // Connect a 2-tile shared border road for cross-civ commuter test
    world.tiles[70][70].ownerCivId = chosen.id;
    world.tiles[70][70].elevation = 1;
    world.tiles[70][70].structure = 'road';
    world.tiles[70][70].buildProgress = 100;
    world.tiles[70][71].ownerCivId = rival.id;
    world.tiles[70][71].elevation = 1;
    world.tiles[70][71].structure = 'road';
    world.tiles[70][71].buildProgress = 100;

    const laborBefore = evaluateCrossCivLabor(world, [
      { civ: chosen, workforce: 40, jobsAvailable: 20 },
      { civ: rival, workforce: 20, jobsAvailable: 40 },
    ]);

    const compactRes = world.executeDiplomacyAction(rival.id, 'compact');
    expect(compactRes.ok).toBe(true);
    expect(getStandingWith(chosen, rival.id).sisterCityCompact).toBe(true);

    const routeAfter = world.tradeRoutes.find((r) => r.id === routeBefore.id)!;
    expect(routeAfter.goldPerTick).toBeGreaterThan(baseRouteGold);

    const laborAfter = evaluateCrossCivLabor(world, [
      { civ: chosen, workforce: 40, jobsAvailable: 20 },
      { civ: rival, workforce: 20, jobsAvailable: 40 },
    ]);
    expect(laborAfter[chosen.id].netWageTaxGold).toBeGreaterThan(laborBefore[chosen.id].netWageTaxGold);
  });

  it('models Regional Competitiveness, Tourism Share & Tax/Commuter Poaching into economy gold', () => {
    const world = new WorldState();
    const chosen = world.getChosenCiv();
    const rivals = world.civs.filter((c) => c.id !== chosen.id && c.isAlive);

    // Make chosen a low-tax, high-appeal magnet while rivals impose punitive 16% taxes
    chosen.taxRate = 5;
    chosen.era = 4;
    chosen.wonderBuilt = true;
    chosen.health = 95;
    for (const r of rivals) {
      r.taxRate = 16;
      r.era = 1;
      r.health = 50;
    }

    const sys = evaluateCitySystems(world);
    const compMap = computeRegionalCompetition(world, sys);
    const myComp = compMap.get(chosen.id)!;
    expect(myComp.rank).toBe(1);
    expect(myComp.poachedWorkersDelta).toBeGreaterThan(0);
    expect(myComp.competitionGoldPerTick).toBeGreaterThan(0);

    // Total tourism shares across living realms sum to 100%
    const totalShare = [...compMap.values()].reduce((s, p) => s + p.tourismSharePct, 0);
    expect(totalShare).toBe(100);

    const econ = computeEconomyBreakdown(world, chosen);
    expect(econ.goldPerTick).toBeGreaterThan(0.5);
  });

  it('runs contested Regional Summit Bids, supports Gold/Faith Bid Boosts, awards trophies, and round-trips snapshots', () => {
    const world = new WorldState();
    world.infiniteMana = false;
    const chosen = world.getChosenCiv();
    chosen.era = 3;
    chosen.gold = 300;
    world.faith = 120;
    world.totalTicks = 18; // Multiple of 18 opens a Regional Summit Bid

    stepDiplomacyAndCompetitionTick(world);
    expect(world.activeRegionalBid).not.toBeNull();
    const bidId = world.activeRegionalBid!.id;
    const scoreBefore = world.activeRegionalBid!.scoresByCiv[chosen.id] ?? 0;

    // Boost bid with Gold (+25 pts) and Faith (+25 pts)
    expect(world.boostRegionalBid('gold').ok).toBe(true);
    expect(world.boostRegionalBid('faith').ok).toBe(true);
    expect(world.activeRegionalBid!.scoresByCiv[chosen.id]).toBe(scoreBefore + 50);

    // Snapshot serialize/deserialize preserves activeRegionalBid & diplomacyStandings
    const serialized = world.serialize();
    const restored = WorldState.deserialize(serialized);
    expect(restored.activeRegionalBid?.id).toBe(bidId);
    expect(restored.activeRegionalBid?.scoresByCiv[chosen.id]).toBe(scoreBefore + 50);

    // Run remaining bid ticks to completion -> awards trophy & 'regional_champion' charter buff!
    const trophiesBefore = chosen.regionalTrophies ?? 0;
    while (world.activeRegionalBid) {
      stepDiplomacyAndCompetitionTick(world);
    }
    expect(chosen.regionalTrophies).toBe(trophiesBefore + 1);
    expect(chosen.activeCharterBuffs?.some((b) => b.id === 'regional_champion')).toBe(true);
  });
});
