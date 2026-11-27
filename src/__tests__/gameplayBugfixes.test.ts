import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { computeActiveDealsEffects } from '../sim/deals.ts';
import { WorldState } from '../sim/engine.ts';
import { computeCreditRating, getTotalBondDebt, tickBondsForCiv } from '../sim/finance.ts';
import { evaluateScenarioProgress } from '../sim/scenarios.ts';
import { SHOWCASE_OFFSET, createShowcaseMetropolis } from '../sim/showcaseCity.ts';

describe('Gameplay Bug & Exploit Sweep Regressions', () => {
  it('wires Business Deal pollution, crime, and transit bonuses into live city systems and blocks upfront-gold farming', () => {
    const world = createShowcaseMetropolis();
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    const baseSys = evaluateCitySystems(world).get(civ.id)!;
    const basePoll = baseSys.avgPollution;
    const baseCrime = baseSys.avgCrime;

    // Grand Casino Strip adds crime pressure & upfront gold once
    const gold0 = civ.gold;
    expect(world.acceptDeal('grand_casino_strip')).toBe(true);
    expect(civ.gold).toBe(gold0 + 320);
    const casinoSys = evaluateCitySystems(world).get(civ.id)!;
    expect(casinoSys.avgCrime).toBeGreaterThan(baseCrime);

    // Spending treasury to 0 blocks free buyout cancellation
    civ.gold = 0;
    expect(world.cancelDeal('grand_casino_strip')).toBe(false);
    expect(computeActiveDealsEffects(civ).activeIds).toContain('grand_casino_strip');

    // With enough gold, repeal charges buyout fee and enforces cooldown / no duplicate upfront payout
    civ.gold = 200;
    expect(world.cancelDeal('grand_casino_strip')).toBe(true);
    expect(civ.gold).toBe(120); // 200 - 80 (25% of 320)
    expect(world.acceptDeal('grand_casino_strip')).toBe(false); // Cooldown active

    world.paceYear += 3; // deal cooldowns run on the pace clock (sim/calendar.ts)
    const goldBeforeResign = civ.gold;
    expect(world.acceptDeal('grand_casino_strip')).toBe(true);
    expect(civ.gold).toBe(goldBeforeResign); // Upfront grant not paid twice!

    // Eco Transit Initiative cuts smog & lifts transit coverage
    expect(world.acceptDeal('eco_transit_initiative')).toBe(true);
    const ecoSys = evaluateCitySystems(world).get(civ.id)!;
    expect(ecoSys.avgPollution).toBeLessThanOrEqual(basePoll);
  });

  it('prevents printing free tribute gold from bankrupt or warring rivals and enforces cooldown', () => {
    const world = new WorldState();
    world.infiniteMana = false;
    const chosen = world.getChosenCiv();
    const rival = world.civs.find((c) => c.id !== chosen.id)!;

    // Bankrupt rival cannot yield phantom tribute gold
    rival.gold = 0;
    const goldBefore = chosen.gold;
    const emptyRes = world.executeDiplomacyAction(rival.id, 'tribute');
    expect(emptyRes.ok).toBe(false);
    expect(chosen.gold).toBe(goldBefore);

    // Rival with treasury pays once, then enters cooldown
    rival.gold = 40;
    rival.doctrine = 'peaceful';
    const okRes = world.executeDiplomacyAction(rival.id, 'tribute');
    expect(okRes.ok).toBe(true);
    expect(chosen.gold).toBeGreaterThan(goldBefore);
    const cdRes = world.executeDiplomacyAction(rival.id, 'tribute');
    expect(cdRes.ok).toBe(false);

    // Cannot demand tribute while at war
    world.setDiplomacy(chosen.id, rival.id, 'war');
    rival.gold = 100;
    chosen.tributeCooldowns = {};
    expect(world.executeDiplomacyAction(rival.id, 'tribute').ok).toBe(false);
  });

  it('allows Grand Alliance diplomatic victory when only 1 rival civilization survives', () => {
    const world = new WorldState();
    const chosen = world.getChosenCiv();
    const rivals = world.civs.filter((c) => c.id !== chosen.id);
    rivals[0].isAlive = true;
    for (let i = 1; i < rivals.length; i++) {
      rivals[i].isAlive = false;
    }
    world.setDiplomacy(chosen.id, rivals[0].id, 'alliance');

    const tracks = world.evaluateVictories(false);
    const diplo = tracks.find((t) => t.type === 'diplomatic')!;
    expect(diplo.target).toBe(1);
    expect(diplo.achieved).toBe(true);
  });

  it('tracks Municipal Bond arrears on missed payments instead of forgiving unpaid debt for free', () => {
    const world = new WorldState();
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.era = 2;
    civ.health = 90;
    civ.gold = 100;

    const issued = world.issueMunicipalBond('civic');
    expect(issued.ok).toBe(true);
    const bond = civ.bonds![0];

    const ratingBefore = computeCreditRating(civ);
    bond.remainingTicks = 1;
    civ.gold = 0;
    tickBondsForCiv(civ);

    // Bond must NOT vanish for free when treasury is 0 on final tick
    expect(civ.bonds!.length).toBe(1);
    expect(civ.bonds![0].arrears).toBeGreaterThan(8);
    expect(civ.bonds![0].missedPayments).toBe(1);
    expect(getTotalBondDebt(civ)).toBeGreaterThanOrEqual(8);

    // Repeated missed payments degrade credit rating & citizen health
    tickBondsForCiv(civ);
    tickBondsForCiv(civ);
    const ratingAfter = computeCreditRating(civ);
    expect(ratingAfter).not.toBe(ratingBefore);
    expect(civ.health).toBeLessThan(90);
  });

  it('applies trade_expo neighbor tariff boost and charter_fleet seaport boost on Civic Dilemma resolution', () => {
    const world = createShowcaseMetropolis();
    const civ = world.getChosenCiv();
    civ.era = 3;

    // Seed a highway border connection at (x=0, y=SHOWCASE_OFFSET+60)
    const edgeTile = world.tiles[SHOWCASE_OFFSET + 60][0];
    edgeTile.ownerCivId = civ.id;
    edgeTile.elevation = 1;
    edgeTile.terrain = 'grass';
    edgeTile.structure = 'road';
    edgeTile.roadStyle = 'highway';
    edgeTile.buildProgress = 100;

    const baseSys = evaluateCitySystems(world).get(civ.id)!;
    const basePowerExport = baseSys.neighborContracts?.find((c) => c.kind === 'export_power')?.goldDeltaPerTick ?? 0;
    const baseSeaportGold = baseSys.seaportExport?.goldPerTick ?? 0;

    world.pendingDilemmas.push({
      id: 'worlds_fair',
      kind: 'worlds_fair',
      title: "World's Fair",
      description: 'Test',
      choices: [{ id: 'trade_expo', label: 'Trade Expo', summary: 'Boost tariffs' }],
    });
    expect(world.resolveCivicDilemma('worlds_fair', 'trade_expo')).toBe(true);
    expect(civ.tariffExportMult).toBe(1.25);

    world.pendingDilemmas.push({
      id: 'merchant_armada',
      kind: 'merchant_armada',
      title: 'Merchant Armada',
      description: 'Test',
      choices: [{ id: 'charter_fleet', label: 'Charter Fleet', summary: 'Boost seaport' }],
    });
    civ.gold = 100;
    expect(world.resolveCivicDilemma('merchant_armada', 'charter_fleet')).toBe(true);
    expect(civ.seaportCharterMult).toBe(1.2);

    const boostedSys = evaluateCitySystems(world).get(civ.id)!;
    const boostedPowerExport =
      boostedSys.neighborContracts?.find((c) => c.kind === 'export_power')?.goldDeltaPerTick ?? 0;
    if (basePowerExport > 0) {
      expect(boostedPowerExport).toBeGreaterThan(basePowerExport);
    }
    if (baseSeaportGold > 0) {
      expect(boostedSys.seaportExport!.goldPerTick).toBeGreaterThan(baseSeaportGold);
    }
  });

  it('counts distinct bridge/tunnel spans rather than individual tiles in twin_peaks_pass scenario', () => {
    const world = new WorldState();
    world.startScenario('twin_peaks_pass');
    const civ = world.getChosenCiv();

    // Clear any pre-existing bridges/tunnels for chosen civ
    for (const row of world.tiles) {
      for (const t of row) {
        if (t.ownerCivId === civ.id) {
          if (t.structure === 'bridge') t.structure = 'none';
          t.tunnelTube = undefined;
          t.elevatedDeck = undefined;
          t.bridgeGroupId = undefined;
        }
      }
    }

    // Place a single 3-tile contiguous bridge span -> should count as 1 link, NOT 3
    for (let dx = 0; dx < 3; dx++) {
      const t = world.tiles[30][30 + dx];
      t.ownerCivId = civ.id;
      t.structure = 'bridge';
      t.bridgeGroupId = 777;
      t.buildProgress = 100;
    }

    const sc1 = evaluateScenarioProgress(world)!;
    const linkObj1 = sc1.objectives.find((o) => o.id === 'links')!;
    expect(linkObj1.currentText).toBe('1');
    expect(linkObj1.met).toBe(false);

    // Place a second distinct mountain tunnel group -> now 2 links!
    const tun = world.tiles[35][35];
    tun.ownerCivId = civ.id;
    tun.tunnelTube = { groupId: 888, kind: 'road', axis: 'EW', ownerCivId: civ.id };
    const sc2 = evaluateScenarioProgress(world)!;
    const linkObj2 = sc2.objectives.find((o) => o.id === 'links')!;
    expect(linkObj2.currentText).toBe('2');
    expect(linkObj2.met).toBe(true);
  });
});
