import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import {
  buildCouncilCrisisDilemma,
  COUNCIL_CRISIS_ORDER,
  DEFAULT_FACTION_APPROVAL,
  FACTION_DEFS,
  FACTION_ORDER,
  LOBBY_COOLDOWN_TICKS,
  cloneFactionsRecord,
  createInitialFactions,
  evaluateCivilizationFactions,
} from '../sim/factions.ts';
import {
  accumulateFactionTileScan,
  createFactionTileScan,
  evaluateCitySystems,
  finalizeFactionTileScan,
} from '../sim/citySystems.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { searchTools } from '../sim/smartTools.ts';
import { getTotalBondDebt, tickBondsForCiv } from '../sim/finance.ts';
import { evaluateMilestoneDilemma, evaluateNeighborContracts } from '../sim/regional.ts';
import { evaluateTransitLineEconomics } from '../sim/transitEconomics.ts';
import type { CivicDilemma, Civilization, MunicipalBond, TransitLine, TransitScheduleMode } from '../types.ts';

function makeBond(over: Partial<MunicipalBond> = {}): MunicipalBond {
  return {
    id: 'b1',
    tier: 'civic',
    label: 'Test Bond',
    principal: 50,
    remainingTicks: 10,
    totalTicks: 10,
    paymentPerTick: 5, // 0% interest: total scheduled repayment = 50
    interestRatePct: 0,
    ...over,
  };
}

function bondCiv(bond: MunicipalBond): Civilization {
  const world = cachedWorldFromKey('pr8-review:default', () => new WorldState());
  const civ = world.getChosenCiv();
  civ.bonds = [bond];
  civ.gold = 1000;
  return civ;
}

/** Runs the bond to completion. `goldPerTick[i]` sets the treasury before tick i; solvent afterwards. */
function run(bond: MunicipalBond, goldPerTick: number[] = []): { paid: number; ticks: number; civ: Civilization } {
  const civ = bondCiv(bond);
  let paid = 0;
  let ticks = 0;
  while ((civ.bonds?.length ?? 0) > 0 && ticks < 200) {
    civ.gold = goldPerTick[ticks] ?? 1000;
    paid += tickBondsForCiv(civ);
    ticks++;
  }
  return { paid: Number(paid.toFixed(2)), ticks, civ };
}

describe('PR #8 review: Municipal Bond servicing', () => {
  it('on-time payments repay exactly principal + interest', () => {
    const r = run(makeBond());
    expect(r.paid).toBe(50);
    expect(r.ticks).toBe(10);
  });

  it('a missed installment is paid once (plus the 5% late penalty), not twice', () => {
    const r = run(makeBond(), [0]);
    expect(r.paid).toBeCloseTo(50 + 5 * 0.05, 2);
  });

  it('partial gold counts toward the installment', () => {
    const r = run(makeBond(), [4]);
    // 4 of 5 paid; 1 short -> 1.05 owed in arrears
    expect(r.paid).toBeCloseTo(50 + 1 * 0.05, 2);
  });

  it('a missed final installment is cleared by arrears only, with no phantom full installments', () => {
    const goldPerTick = Array(10).fill(1000);
    goldPerTick[9] = 0;
    const r = run(makeBond(), goldPerTick);
    expect(r.paid).toBeCloseTo(50 + 5 * 0.05, 2);
    expect(r.ticks).toBeLessThanOrEqual(12);
  });

  it('multiple misses and a long drought still total principal + interest + penalties', () => {
    const r = run(makeBond(), [0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 3]);
    // Shortfalls: ticks 0-2 (3 x 5), tick 3 (5 - 2 = 3), ticks 4-9 (6 x 5) = 48 -> 2.4 late penalty.
    expect(r.civ.bonds!.length).toBe(0);
    expect(r.paid).toBeCloseTo(50 + 48 * 0.05, 2);
  });

  it('the schedule balances to zero: remaining debt equals what is still owed', () => {
    const civ = bondCiv(makeBond());
    civ.gold = 0;
    tickBondsForCiv(civ); // miss one
    const b = civ.bonds![0];
    expect(b.remainingTicks).toBe(9);
    expect(getTotalBondDebt(civ)).toBe(Math.round(5 * 9 + 5.25)); // 45 scheduled + 5.25 arrears, not 55
    civ.gold = 1000;
    while (civ.bonds!.length > 0) tickBondsForCiv(civ);
    expect(civ.bonds!.length).toBe(0);
    expect(getTotalBondDebt(civ)).toBe(0);
  });

  it('after the term, a solvent tick pays arrears only (no extra installment)', () => {
    const civ = bondCiv(makeBond({ remainingTicks: 0, arrears: 8, missedPayments: 1 }));
    civ.gold = 100;
    const paid = tickBondsForCiv(civ);
    expect(paid).toBe(5); // capped at one installment of arrears service
    expect(civ.bonds![0].arrears).toBe(3);
    expect(civ.bonds![0].remainingTicks).toBe(0);
    tickBondsForCiv(civ);
    expect(civ.bonds!.length).toBe(0);
    expect(civ.gold).toBe(92);
  });
});

function installDilemma(world: WorldState, d: CivicDilemma): void {
  world.pendingDilemmas = [d];
  world.activeDilemma = d;
}

describe('PR #8 review: unaffordable crisis/dilemma options are blocked', () => {
  const crisisKinds = COUNCIL_CRISIS_ORDER;

  it('every crisis has a free option; paid options are rejected at 0 gold / 0 faith with no state change', () => {
    for (const kind of crisisKinds) {
      const probe = new WorldState();
      const probeDilemma = buildCouncilCrisisDilemma(kind, probe, probe.getChosenCiv());
      expect(probeDilemma.choices.some((c) => !c.goldCost && !c.faithCost)).toBe(true);
      for (const choice of probeDilemma.choices) {
        const world = cachedWorldFromKey('pr8-review:default', () => new WorldState());
        world.infiniteMana = false;
        const civ = world.getChosenCiv();
        civ.gold = 0;
        world.faith = 0;
        civ.bonds = [makeBond({ arrears: 60, missedPayments: 4 })];
        const d = buildCouncilCrisisDilemma(kind, world, civ);
        installDilemma(world, d);
        const paid = (choice.goldCost ?? 0) > 0 || (choice.faithCost ?? 0) > 0;
        const ok = world.resolveCivicDilemma(d.id, choice.id);
        if (paid) {
          expect(ok, `${choice.id} must be blocked`).toBe(false);
          expect(civ.gold).toBe(0);
          expect(world.faith).toBe(0);
          expect(civ.bonds![0].arrears).toBe(60);
          expect(civ.bonds![0].missedPayments).toBe(4);
          expect(world.activeDilemma?.id).toBe(d.id);
        } else {
          expect(ok, `${choice.id} is free`).toBe(true);
        }
      }
    }
  });

  it('bankrupt city cannot wipe bond arrears via restructuring or the divine bailout', () => {
    for (const choiceId of ['emergency_restructuring', 'divine_treasury_bailout']) {
      const world = cachedWorldFromKey('pr8-review:default', () => new WorldState());
      world.infiniteMana = false;
      const civ = world.getChosenCiv();
      civ.gold = 0;
      world.faith = 0;
      civ.bonds = [makeBond({ arrears: 60, missedPayments: 4 })];
      const d = buildCouncilCrisisDilemma('bond_austerity', world, civ);
      installDilemma(world, d);
      expect(world.resolveCivicDilemma(d.id, choiceId)).toBe(false);
      expect(civ.bonds![0].arrears).toBe(60);
      expect(civ.gold).toBe(0);
    }
  });

  it('funded options still work and charge their listed cost exactly', () => {
    const world = cachedWorldFromKey('pr8-review:default', () => new WorldState());
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.gold = 100;
    world.faith = 100;
    civ.bonds = [makeBond({ arrears: 60, missedPayments: 4 })];
    const d = buildCouncilCrisisDilemma('bond_austerity', world, civ);
    installDilemma(world, d);
    expect(world.resolveCivicDilemma(d.id, 'emergency_restructuring')).toBe(true);
    expect(civ.gold).toBe(60); // listed 40
    expect(civ.bonds![0].arrears).toBe(0);

    const w2 = new WorldState();
    w2.infiniteMana = false;
    const c2 = w2.getChosenCiv();
    c2.gold = 0;
    w2.faith = 30;
    c2.bonds = [makeBond({ arrears: 60, missedPayments: 4 })];
    const d2 = buildCouncilCrisisDilemma('bond_austerity', w2, c2);
    installDilemma(w2, d2);
    const bailout = d2.choices.find((c) => c.id === 'divine_treasury_bailout')!;
    expect(bailout.faithCost).toBe(30);
    expect(w2.resolveCivicDilemma(d2.id, 'divine_treasury_bailout')).toBe(true);
    expect(w2.faith).toBe(0);
  });

  it('classic dilemmas give no free partial rewards at 0 gold', () => {
    const cases: Array<{ pop: number; era: 1 | 2; health: number; id: string; choice: string }> = [
      { era: 2, pop: 60, health: 90, id: 'worlds_fair', choice: 'host_grand_pavilion' },
      { era: 1, pop: 40, health: 90, id: 'grand_festival', choice: 'lavish_parade' },
    ];
    for (const c of cases) {
      const world = cachedWorldFromKey('pr8-review:default', () => new WorldState());
      world.infiniteMana = false;
      const civ = world.getChosenCiv();
      civ.era = c.era;
      civ.population = c.pop;
      civ.health = c.health;
      civ.gold = 0;
      const resolved = ['worlds_fair', 'grand_festival', 'merchant_armada'].filter((x) => x !== c.id);
      const d = evaluateMilestoneDilemma(world, civ, [], resolved)!;
      expect(d.id).toBe(c.id);
      const choice = d.choices.find((x) => x.id === c.choice)!;
      expect(choice.goldCost).toBeGreaterThan(0);
      installDilemma(world, d);
      const k0 = civ.knowledge;
      const f0 = world.faith;
      const res0 = civ.residents;
      expect(world.resolveCivicDilemma(d.id, c.choice)).toBe(false);
      expect(civ.knowledge).toBe(k0);
      expect(world.faith).toBe(f0);
      expect(civ.residents).toBe(res0);
      // the free alternative is still available
      expect(world.resolveCivicDilemma(d.id, d.choices.find((x) => !x.goldCost)!.id)).toBe(true);
    }
  });
});

describe('PR #8 review: Rush Express vs All-Day schedule balance', () => {
  const econ = (schedule: TransitScheduleMode, dayTime: number) => {
    const line = {
      id: 'l',
      civId: 1,
      mode: 'bus',
      from: { x: 10, y: 10 },
      to: { x: 40, y: 10 },
      riders: 60,
      fleetSize: 2,
      schedule,
      fareTier: 'standard',
    } as TransitLine;
    const e = evaluateTransitLineEconomics(line, { dayTime });
    return {
      net: e.fareRevenue - e.operatingCost,
      utility: e.baseUtilityBonus + e.longCommuteExpressBonus,
      headway: e.headwayMin,
      fare: e.fareRevenue,
    };
  };

  it('All-Day Local beats Rush Express off-peak (midday and night)', () => {
    for (const dayTime of [0.5, 0.92]) {
      const allDay = econ('all_day', dayTime);
      const express = econ('rush_express', dayTime);
      expect(allDay.net, `net @${dayTime}`).toBeGreaterThan(express.net);
      expect(allDay.utility, `utility @${dayTime}`).toBeGreaterThanOrEqual(express.utility); // headway utility can clamp
      expect(allDay.headway, `headway @${dayTime}`).toBeLessThanOrEqual(express.headway);
    }
  });

  it('Rush Express beats All-Day at the morning and evening peaks', () => {
    for (const dayTime of [0.28, 0.7]) {
      const allDay = econ('all_day', dayTime);
      const express = econ('rush_express', dayTime);
      expect(express.net, `net @${dayTime}`).toBeGreaterThan(allDay.net);
      expect(express.utility, `utility @${dayTime}`).toBeGreaterThan(allDay.utility);
      expect(express.headway, `headway @${dayTime}`).toBeLessThan(allDay.headway);
    }
  });
});

describe('PR #8 review: lobbying cooldown', () => {
  it('a faction can be lobbied once per cooldown; 140 gold cannot buy Exalted in one tick', () => {
    const world = cachedWorldFromKey('pr8-review:default', () => new WorldState());
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.gold = 1000;
    const before = civ.factions!.merchants.approval;
    const first = world.lobbyFaction('merchants');
    expect(first.ok).toBe(true);
    const goldAfterFirst = civ.gold;
    for (let i = 0; i < 3; i++) {
      const again = world.lobbyFaction('merchants');
      expect(again.ok).toBe(false);
    }
    expect(civ.gold).toBe(goldAfterFirst); // rejected lobbying costs nothing
    expect(civ.factions!.merchants.approval).toBeLessThanOrEqual(before + 15);
    expect(civ.lobbyCooldowns!.merchants).toBe(LOBBY_COOLDOWN_TICKS);
    // other factions are independent
    expect(world.lobbyFaction('commuters').ok).toBe(true);
  });

  it('cooldown expires and survives save/load', () => {
    const world = cachedWorldFromKey('pr8-review:default', () => new WorldState());
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.gold = 1000;
    expect(world.lobbyFaction('merchants').ok).toBe(true);
    const loaded = WorldState.deserialize(world.serialize());
    expect(loaded.getChosenCiv().lobbyCooldowns!.merchants).toBe(LOBBY_COOLDOWN_TICKS);
    expect(loaded.lobbyFaction('merchants').ok).toBe(false);
    loaded.getChosenCiv().lobbyCooldowns = { merchants: 1 };
    loaded.stepWorldTick();
    expect(loaded.getChosenCiv().lobbyCooldowns?.merchants ?? 0).toBe(0);
    loaded.getChosenCiv().gold = 1000;
    expect(loaded.lobbyFaction('merchants').ok).toBe(true);
  });
});

describe('PR #8 review: toolbar search, faction defaults, tariff helper', () => {
  it('searchTools lists every unlocked hit before any era-locked hit (Enter picks the first unlocked)', () => {
    for (const q of ['highway', 'subway', 'rail', 'wonder', 'bridge', 'station']) {
      for (const era of [1, 2, 3] as const) {
        const hits = searchTools(q, era);
        const firstLocked = hits.findIndex((h) => !h.unlocked);
        if (firstLocked >= 0) expect(hits.slice(firstLocked).every((h) => !h.unlocked), `${q}@${era}`).toBe(true);
      }
    }
  });

  it('new worlds, cloned records and legacy saves without factions all default to the same approval', () => {
    const world = cachedWorldFromKey('pr8-review:default', () => new WorldState());
    for (const c of world.civs) {
      if (!c.factions) continue;
      for (const id of FACTION_ORDER) expect(c.factions[id].approval).toBe(DEFAULT_FACTION_APPROVAL);
    }
    expect(cloneFactionsRecord(undefined).merchants.approval).toBe(DEFAULT_FACTION_APPROVAL);
    const snap = JSON.parse(world.serialize());
    for (const c of snap.civs) delete c.factions;
    const legacy = WorldState.deserialize(JSON.stringify(snap));
    for (const c of legacy.civs) {
      for (const id of FACTION_ORDER) expect(c.factions![id].approval).toBe(DEFAULT_FACTION_APPROVAL);
    }
    expect(createInitialFactions().clergy.approval).toBe(DEFAULT_FACTION_APPROVAL);
    expect(Object.keys(FACTION_DEFS).length).toBe(FACTION_ORDER.length);
  });

  it('evaluateNeighborContracts applies the Trade Expo tariff multiplier to exports only', () => {
    const conns = [{ id: 'c', side: 'E' as const, x: 0, y: 0, kind: 'highway' as const, civId: 1 }];
    const civ = { id: 1, era: 2 as const, food: 10, stone: 10, gold: 100, population: 30 };
    const sys = { goodsProduced: 100, goodsDemanded: 10, poweredPct: 100 };
    const base = evaluateNeighborContracts(conns, { ...civ, tariffExportMult: 1 }, sys);
    const boosted = evaluateNeighborContracts(conns, { ...civ, tariffExportMult: 1.25 }, sys);
    expect(boosted.length).toBe(base.length);
    base.forEach((b, i) => {
      const expected = b.goldDeltaPerTick > 0 ? Number((b.goldDeltaPerTick * 1.25).toFixed(2)) : b.goldDeltaPerTick;
      expect(boosted[i].goldDeltaPerTick).toBe(expected);
    });
    expect(base.some((b) => b.goldDeltaPerTick > 0)).toBe(true);
    expect(base.some((b) => b.goldDeltaPerTick < 0)).toBe(true);
  });
});

describe('PR #8 review: faction tile census folded into evaluateCitySystems', () => {
  it('sys.factionScan matches an independent full-map scan for every living civ', () => {
    const world = cachedWorldFromKey('pr8-review:showcase', () => createShowcaseMetropolis());
    world.stepWorldTick();
    const systems = evaluateCitySystems(world, { reuseBorders: true });
    for (const civ of world.civs) {
      if (!civ.isAlive) continue;
      const scan = systems.get(civ.id)!.factionScan!;
      expect(scan).toBeDefined();
      const ref = createFactionTileScan();
      for (const row of world.tiles) for (const t of row) if (t.ownerCivId === civ.id) accumulateFactionTileScan(ref, t);
      finalizeFactionTileScan(ref);
      expect(scan).toEqual(ref);
    }
    const mine = systems.get(world.getChosenCiv().id)!.factionScan!;
    expect(mine.roadCount).toBeGreaterThan(0);
  });

  it('evaluateCivilizationFactions gives identical standings with and without the shared census', () => {
    const world = cachedWorldFromKey('pr8-review:showcase', () => createShowcaseMetropolis());
    world.stepWorldTick();
    const civ = world.getChosenCiv();
    const sys = evaluateCitySystems(world, { reuseBorders: true }).get(civ.id)!;
    const withScan = evaluateCivilizationFactions(world, civ, sys);
    const { factionScan: _drop, ...sysNoScan } = sys;
    void _drop;
    const without = evaluateCivilizationFactions(world, civ, sysNoScan as typeof sys);
    expect(without).toEqual(withScan);
  });
});
