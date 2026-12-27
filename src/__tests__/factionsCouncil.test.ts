import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { computeCityAttractiveness, computeEconomyBreakdown } from '../sim/civAi.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  COUNCIL_CRISIS_ORDER,
  FACTION_DEFS,
  FACTION_ORDER,
  approvalToFactionStatus,
  createInitialFactions,
  evaluateCivilizationFactions,
  evaluateReactiveCouncilCrisis,
  getCharterBuffModifiers,
  getFactionYieldModifiers,
} from '../sim/factions.ts';
import { generateCityHeadlines } from '../sim/newsTicker.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { MAP_SIZE, StructureType, Tile } from '../types.ts';
import { ModalsController } from '../ui/modals.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

function clearArena(world: WorldState, elev: 0 | 1 = 1, civId: number | null = 1): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.elevation = elev;
      t.terrain = elev === 0 ? 'water' : 'grass';
      t.moisture = elev === 0 ? 100 : 50;
      t.fertility = 65;
      t.ownerCivId = civId;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
      t.buildProgress = 100;
      t.roadCondition = 100;
      t.pollution = 0;
      t.wasteLoad = 0;
      t.crimeRisk = 0;
      t.plagueTimer = 0;
      t.waterPipe = false;
      t.subwayTunnel = false;
      t.hasSubwayStation = false;
      t.blockaded = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
}

function setSt(
  world: WorldState,
  x: number,
  y: number,
  st: StructureType,
  civId: number | null = 1,
  era: 1 | 2 | 3 = 2
): Tile {
  const t = world.tiles[y][x];
  t.ownerCivId = civId;
  t.structure = st;
  t.structureEra = era;
  t.level = 1;
  t.maxHp = STRUCTURE_DEFS[st].maxHp;
  t.hp = t.maxHp;
  t.buildProgress = 100;
  if (st === 'road' || st === 'bridge') {
    t.roadCondition = 100;
  }
  return t;
}

class FakeCouncilDomElement {
  public id = '';
  public tagName = 'DIV';
  public textContent = '';
  public innerHTML = '';
  public className = '';
  public hidden = false;
  public disabled = false;
  public checked = false;
  public value = '';
  public min = '0';
  public max = '100';
  public open = false;
  public returnValue = '';
  public dataset: Record<string, string> = {};
  public parentElement: FakeCouncilDomElement | null = null;
  public children: FakeCouncilDomElement[] = [];
  public style = {
    width: '',
    background: '',
    borderColor: '',
    setProperty: () => {},
  };
  public listeners = new Map<string, Array<(e: unknown) => void>>();

  constructor(id = '', tagName = 'DIV') {
    this.id = id;
    this.tagName = tagName;
  }

  public setAttribute() {}
  public getAttribute() {
    return null;
  }
  public removeAttribute() {}
  public addEventListener(type: string, fn: (e: unknown) => void) {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }
  public dispatchEvent(type: string, event: Record<string, unknown> = {}) {
    for (const fn of this.listeners.get(type) ?? []) {
      fn({ target: this, ...event });
    }
  }
  public appendChild(child: FakeCouncilDomElement) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  public insertBefore(child: FakeCouncilDomElement, ref: FakeCouncilDomElement | null) {
    child.parentElement = this;
    const idx = ref ? this.children.indexOf(ref) : -1;
    if (idx >= 0) this.children.splice(idx, 0, child);
    else this.children.push(child);
    return child;
  }
  public querySelectorAll() {
    return [];
  }
  public querySelector() {
    return null;
  }
  public closest() {
    return null;
  }
  public showModal() {
    this.open = true;
  }
  public close(val?: string) {
    if (val !== undefined) this.returnValue = val;
    this.open = false;
    this.dispatchEvent('close');
  }
}

describe('Living Factions, Reactive City Council Crises & Charter Buffs', () => {
  it('initializes all 4 civic factions cleanly on WorldState and Showcase Metropolis (>= 60)', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    const chosen = world.getChosenCiv();
    expect(chosen.factions).toBeDefined();
    for (const fid of FACTION_ORDER) {
      expect(chosen.factions![fid].approval).toBeGreaterThanOrEqual(60);
      expect(FACTION_DEFS[fid].name.length).toBeGreaterThan(3);
    }

    const showcase = createShowcaseMetropolis();
    const scCiv = showcase.getChosenCiv();
    expect(scCiv.factions).toBeDefined();
    for (const fid of FACTION_ORDER) {
      expect(scCiv.factions![fid].approval).toBeGreaterThanOrEqual(60);
    }

    expect(approvalToFactionStatus(18)).toBe('revolt');
    expect(approvalToFactionStatus(35)).toBe('angry');
    expect(approvalToFactionStatus(55)).toBe('neutral');
    expect(approvalToFactionStatus(75)).toBe('pleased');
    expect(approvalToFactionStatus(88)).toBe('exalted');
  });

  it('dynamically shifts all 4 factions in response to taxes, transit/potholes, smog/parks, and shrines/patronage', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    clearArena(world, 1, 1);
    const civ = world.getChosenCiv();
    for (const other of world.civs) {
      if (other.id !== civ.id) other.isAlive = false;
    }
    civ.autoBuild = false;
    civ.era = 2;
    civ.factions = createInitialFactions(60);

    setSt(world, 20, 20, 'town_hall', civ.id, 3);
    civ.capital = { x: 20, y: 20 };
    for (let x = 21; x <= 26; x++) {
      const r = setSt(world, x, 20, 'road', civ.id, 3);
      r.waterPipe = true;
    }
    setSt(world, 21, 19, 'power_plant', civ.id, 3);
    setSt(world, 22, 19, 'house', civ.id, 3);
    setSt(world, 23, 19, 'market', civ.id, 3);
    setSt(world, 24, 19, 'workshop', civ.id, 3);

    // 1) Positive conditions for all 4 factions
    civ.taxRate = 5;
    civ.ordinances.night_markets = true;
    civ.ordinances.transit_subsidy = true;
    civ.ordinances.clean_air = true;
    civ.ordinances.free_clinics = true;
    world.setDepartmentBudget(civ.id, 'roadsTransit', 135);
    world.acceptDeal('toll_bridge_charter');
    world.acceptDeal('eco_transit_initiative');
    setSt(world, 25, 19, 'park', civ.id, 3);
    setSt(world, 26, 19, 'park', civ.id, 3);
    setSt(world, 21, 21, 'shrine', civ.id, 3);
    setSt(world, 22, 21, 'shrine', civ.id, 3);
    setSt(world, 23, 21, 'wonder', civ.id, 3);
    world.selectDeityAspect('verdant_shepherd');
    civ.festivalTimer = 6;
    civ.health = 92;
    civ.commuteStats = {
      civId: civ.id,
      totalDailyTrips: 80,
      avgCommuteMin: 9,
      modeSplitPct: {
        walk: 15,
        bike: 0,
        car: 25,
        highway: 5,
        park_and_ride: 10,
        bus: 20,
        tram: 10,
        subway: 10,
        rail: 5,
        ferry: 0,
        water_taxi: 0,
        hsr: 0,
        gondola: 0,
      },
      freightRailSharePct: 20,
      parkAndRideTransfers: 8,
      transitRidership: 45,
      transitFareGold: 10,
      transitUpkeepGold: 6,
      fareboxRecoveryPct: 166,
      totalTollGold: 0,
      avgRoadCondition: 98,
      potholedRoadCount: 0,
      avgNoise: 28,
      topBottlenecks: [],
    };

    const posSys = evaluateCitySystems(world).get(civ.id)!;
    for (let i = 0; i < 6; i++) {
      civ.factions = evaluateCivilizationFactions(world, civ, posSys);
    }
    expect(civ.factions.merchants.approval).toBeGreaterThanOrEqual(83);
    expect(civ.factions.merchants.status).toBe('exalted');
    expect(civ.factions.commuters.approval).toBeGreaterThanOrEqual(83);
    expect(civ.factions.commuters.status).toBe('exalted');
    expect(civ.factions.ecologists.approval).toBeGreaterThanOrEqual(83);
    expect(civ.factions.ecologists.status).toBe('exalted');
    expect(civ.factions.clergy.approval).toBeGreaterThanOrEqual(83);
    expect(civ.factions.clergy.status).toBe('exalted');

    // 2) Flip to severe neglect & negative pressures across all 4 factions
    civ.factions = createInitialFactions(60);
    civ.taxRate = 16;
    civ.ordinances.night_markets = false;
    civ.ordinances.transit_subsidy = false;
    civ.ordinances.clean_air = false;
    civ.ordinances.free_clinics = false;
    civ.activeDeals = [
      { id: 'waste_to_energy', acceptedYear: 1, active: true, claimedUpfront: true },
      { id: 'freight_logistics_hub', acceptedYear: 1, active: true, claimedUpfront: true },
    ];
    civ.bonds = [
      {
        id: 'bond-bad',
        tier: 'civic',
        label: 'Defaulted Bond',
        principal: 150,
        remainingTicks: 4,
        totalTicks: 20,
        paymentPerTick: 10,
        interestRatePct: 8,
        arrears: 30,
        missedPayments: 3,
      },
    ];
    civ.creditRating = 'Junk';
    world.setDepartmentBudget(civ.id, 'roadsTransit', 55);
    // Remove shrines & parks, add factories + potholed roads + plague
    for (const [px, py] of [
      [25, 19],
      [26, 19],
      [21, 21],
      [22, 21],
      [23, 21],
    ]) {
      world.tiles[py][px].structure = 'factory';
    }
    for (let x = 21; x <= 26; x++) {
      world.tiles[20][x].roadCondition = 30;
    }
    world.tiles[19][22].plagueTimer = 5;
    world.tiles[19][23].plagueTimer = 5;
    civ.deityAspect = null;
    civ.deitySwitchCooldown = 16;
    civ.festivalTimer = 0;
    civ.health = 35;

    const negSys = evaluateCitySystems(world).get(civ.id)!;
    negSys.avgPollution = 55;
    negSys.avgWaste = 65;
    negSys.avgCrime = 68;
    negSys.transitPct = 5;
    civ.commuteStats = {
      ...civ.commuteStats,
      avgCommuteMin: 28,
      modeSplitPct: {
        walk: 10,
        bike: 0,
        car: 85,
        highway: 5,
        park_and_ride: 0,
        bus: 0,
        tram: 0,
        subway: 0,
        rail: 0,
        ferry: 0,
        water_taxi: 0,
        hsr: 0,
        gondola: 0,
      },
      avgRoadCondition: 30,
      potholedRoadCount: 6,
      totalTollGold: 14,
      topBottlenecks: [
        { x: 22, y: 20, delaySec: 25, vcRatio: 1.5 },
        { x: 24, y: 20, delaySec: 20, vcRatio: 1.3 },
      ],
    };

    for (let i = 0; i < 6; i++) {
      civ.factions = evaluateCivilizationFactions(world, civ, negSys);
    }
    expect(civ.factions.merchants.approval).toBeLessThan(25);
    expect(civ.factions.merchants.status).toBe('revolt');
    expect(civ.factions.commuters.approval).toBeLessThan(25);
    expect(civ.factions.commuters.status).toBe('revolt');
    expect(civ.factions.ecologists.approval).toBeLessThan(25);
    expect(civ.factions.ecologists.status).toBe('revolt');
    expect(civ.factions.clergy.approval).toBeLessThan(25);
    expect(civ.factions.clergy.status).toBe('revolt');
  });

  it('applies Exalted perks, Revolt penalties, and ActiveCharterBuffs to economy & city attractiveness', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    clearArena(world, 1, 1);
    const civ = world.getChosenCiv();
    for (const other of world.civs) {
      if (other.id !== civ.id) other.isAlive = false;
    }
    civ.autoBuild = false;
    civ.era = 2;
    civ.residents = 28;
    civ.population = 28;
    civ.food = 250;
    civ.health = 80;
    setSt(world, 20, 20, 'town_hall', civ.id, 3);
    for (let x = 21; x <= 26; x++) {
      const r = setSt(world, x, 20, 'road', civ.id, 3);
      r.waterPipe = true;
    }
    setSt(world, 21, 19, 'power_plant', civ.id, 3);
    setSt(world, 22, 19, 'emporium', civ.id, 3);
    setSt(world, 23, 19, 'bank', civ.id, 3);
    setSt(world, 24, 19, 'factory', civ.id, 3);
    setSt(world, 25, 19, 'shrine', civ.id, 3);
    setSt(world, 26, 19, 'academy', civ.id, 3);
    setSt(world, 22, 21, 'apartment', civ.id, 3);

    evaluateCitySystems(world);
    world.recalculatePopAndCap();

    civ.factions = createInitialFactions(60);
    const baseEcon = computeEconomyBreakdown(world, civ);
    const baseAttract = computeCityAttractiveness(world, civ, baseEcon);

    // Exalted across all 4 factions
    civ.factions = createInitialFactions(90);
    const exaltedMods = getFactionYieldModifiers(civ);
    expect(exaltedMods.comTaxGoldMult).toBeCloseTo(1.12, 3);
    expect(exaltedMods.staffingMult).toBeCloseTo(1.06, 3);
    expect(exaltedMods.appealDelta).toBe(6);
    expect(exaltedMods.healthRecoveryBonus).toBe(1);
    expect(exaltedMods.faithMult).toBeCloseTo(1.2, 3);
    expect(exaltedMods.loreMult).toBeCloseTo(1.1, 3);

    const exaltedEcon = computeEconomyBreakdown(world, civ);
    const exaltedAttract = computeCityAttractiveness(world, civ, exaltedEcon);
    expect(exaltedEcon.goldPerTick).toBeGreaterThan(baseEcon.goldPerTick);
    expect(exaltedEcon.woodPerTick).toBeGreaterThan(baseEcon.woodPerTick);
    expect(exaltedEcon.lorePerTick).toBeGreaterThan(baseEcon.lorePerTick);
    expect(exaltedEcon.faithPerTick).toBeGreaterThan(baseEcon.faithPerTick);
    expect(exaltedAttract.score).toBeGreaterThan(baseAttract.score);

    // Revolt across all 4 factions
    civ.factions = createInitialFactions(15);
    const revoltMods = getFactionYieldModifiers(civ);
    expect(revoltMods.comTaxGoldMult).toBeCloseTo(0.84, 3);
    expect(revoltMods.staffingMult).toBeCloseTo(0.9, 3);
    expect(revoltMods.appealDelta).toBe(-8);
    expect(revoltMods.faithMult).toBeCloseTo(0.82, 3);
    expect(revoltMods.loreMult).toBeCloseTo(0.92, 3);

    const revoltEcon = computeEconomyBreakdown(world, civ);
    const revoltAttract = computeCityAttractiveness(world, civ, revoltEcon);
    expect(revoltEcon.goldPerTick).toBeLessThan(baseEcon.goldPerTick);
    expect(revoltEcon.woodPerTick).toBeLessThan(baseEcon.woodPerTick);
    expect(revoltEcon.lorePerTick).toBeLessThan(baseEcon.lorePerTick);
    expect(revoltEcon.faithPerTick).toBeLessThan(baseEcon.faithPerTick);
    expect(revoltAttract.score).toBeLessThan(baseAttract.score);

    // ActiveCharterBuffs boost yields & tick down across stepWorldTick
    civ.factions = createInitialFactions(60);
    civ.activeCharterBuffs = [
      {
        id: 'test_charter',
        label: 'Test Golden Charter',
        remainingTicks: 2,
        goldMult: 1.2,
        faithMult: 1.25,
        transitBoost: 15,
        pollDelta: -10,
        healthBonus: 6,
      },
    ];
    expect(getCharterBuffModifiers(civ).goldMult).toBeCloseTo(1.2, 3);
    const buffedEcon = computeEconomyBreakdown(world, civ);
    expect(buffedEcon.goldPerTick).toBeGreaterThan(baseEcon.goldPerTick);
    expect(buffedEcon.faithPerTick).toBeGreaterThan(baseEcon.faithPerTick);

    world.stepWorldTick();
    expect(civ.activeCharterBuffs?.[0]?.remainingTicks).toBe(1);
    world.stepWorldTick();
    expect(civ.activeCharterBuffs?.length ?? 0).toBe(0);
  });

  it('triggers and resolves all 6 reactive Council Crises, heals potholes, and honors gold=0 clamping safety', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    clearArena(world, 1, 1);
    const civ = world.getChosenCiv();
    for (const other of world.civs) {
      if (other.id !== civ.id) other.isAlive = false;
    }
    civ.autoBuild = false;
    civ.era = 2;
    civ.residents = 22;
    civ.population = 22;
    civ.food = 300;
    civ.gold = 200;
    world.faith = 200;
    // Mark milestone dilemmas resolved so we focus on Council Crises
    world.resolvedDilemmaIds = ['worlds_fair', 'grand_festival', 'merchant_armada'];
    setSt(world, 20, 20, 'town_hall', civ.id, 3);
    civ.capital = { x: 20, y: 20 };
    for (let x = 21; x <= 24; x++) {
      const r = setSt(world, x, 20, 'road', civ.id, 3);
      r.roadCondition = 35;
    }
    evaluateCitySystems(world);

    // Before totalTicks >= 8, reactive crisis does NOT preempt early ticks
    world.totalTicks = 4;
    expect(evaluateReactiveCouncilCrisis(world, civ)).toBeNull();

    // 1) pothole_protest at totalTicks >= 8: repaving_blitz heals owned roads to 100%
    world.totalTicks = 10;
    civ.factions = createInitialFactions(55);
    const potholeCrisis = evaluateReactiveCouncilCrisis(world, civ);
    expect(potholeCrisis?.kind).toBe('pothole_protest');
    expect(potholeCrisis?.isCrisis).toBe(true);
    expect(potholeCrisis?.choices.length).toBe(3);

    world.pendingDilemmas = [potholeCrisis!];
    world.activeDilemma = potholeCrisis;
    const commutersBefore = civ.factions.commuters.approval;
    expect(world.resolveCivicDilemma(potholeCrisis!.id, 'repaving_blitz')).toBe(true);
    expect(civ.factions.commuters.approval).toBeGreaterThan(commutersBefore);
    expect(civ.crisisCooldown).toBe(18);
    expect(civ.activeCharterBuffs?.some((b) => b.id === 'charter_smooth_arterial')).toBe(true);
    for (let x = 21; x <= 24; x++) {
      expect(world.tiles[20][x].roadCondition).toBe(100);
    }

    // Cooldown blocks immediate crisis spam, then allows recurrence once cooldown = 0
    expect(evaluateReactiveCouncilCrisis(world, civ)).toBeNull();

    // 2) transit_strike
    civ.crisisCooldown = 0;
    civ.factions = createInitialFactions(60);
    civ.factions.commuters.approval = 24;
    civ.factions.commuters.status = 'revolt';
    const strikeCrisis = evaluateReactiveCouncilCrisis(world, civ)!;
    expect(strikeCrisis.kind).toBe('transit_strike');
    world.pendingDilemmas = [strikeCrisis];
    world.activeDilemma = strikeCrisis;
    expect(world.resolveCivicDilemma(strikeCrisis.id, 'emergency_fare_grant')).toBe(true);
    expect(civ.ordinances.transit_subsidy).toBe(true);

    // 3) smog_walkout + gold=0 clamping contract (T2-F14-05)
    civ.crisisCooldown = 0;
    civ.factions = createInitialFactions(60);
    civ.factions.ecologists.approval = 22;
    world.tiles[20][21].pollution = 50;
    const smogCrisis = evaluateReactiveCouncilCrisis(world, civ)!;
    expect(smogCrisis.kind).toBe('smog_walkout');
    world.pendingDilemmas = [smogCrisis];
    world.activeDilemma = smogCrisis;
    civ.gold = 0;
    world.faith = 0;
    expect(world.resolveCivicDilemma(smogCrisis.id, 'green_scrubber_charter')).toBe(false);
    expect(civ.gold).toBe(0);
    expect(civ.ordinances.clean_air).toBeFalsy();
    civ.gold = 200;
    world.faith = 200;
    expect(world.resolveCivicDilemma(smogCrisis.id, 'green_scrubber_charter')).toBe(true);
    expect(civ.gold).toBeGreaterThanOrEqual(0);
    expect(civ.ordinances.clean_air).toBe(true);
    expect(world.tiles[20][21].pollution).toBeLessThan(50);

    // 4) guild_tax_revolt (and verify same crisis kind can recur with unique ID later)
    civ.crisisCooldown = 0;
    civ.taxRate = 15;
    civ.factions = createInitialFactions(60);
    civ.factions.merchants.approval = 40;
    const taxCrisis1 = evaluateReactiveCouncilCrisis(world, civ)!;
    expect(taxCrisis1.kind).toBe('guild_tax_revolt');
    world.pendingDilemmas = [taxCrisis1];
    world.activeDilemma = taxCrisis1;
    civ.gold = 100;
    expect(world.resolveCivicDilemma(taxCrisis1.id, 'cut_tax_free_trade')).toBe(true);
    expect(civ.taxRate).toBeLessThanOrEqual(10);

    world.totalTicks += 25;
    world.paceYear += 2;
    civ.crisisCooldown = 0;
    civ.taxRate = 16;
    civ.factions.merchants.approval = 30;
    const taxCrisis2 = evaluateReactiveCouncilCrisis(world, civ)!;
    expect(taxCrisis2.kind).toBe('guild_tax_revolt');
    expect(taxCrisis2.id).not.toBe(taxCrisis1.id);

    // 5) bond_austerity
    civ.crisisCooldown = 0;
    civ.factions = createInitialFactions(60);
    civ.bonds = [
      {
        id: 'b-crisis',
        tier: 'civic',
        label: 'Civic Note',
        principal: 120,
        remainingTicks: 10,
        totalTicks: 20,
        paymentPerTick: 8,
        interestRatePct: 6,
        arrears: 24,
        missedPayments: 2,
      },
    ];
    const bondCrisis = evaluateReactiveCouncilCrisis(world, civ)!;
    expect(bondCrisis.kind).toBe('bond_austerity');
    world.pendingDilemmas = [bondCrisis];
    world.activeDilemma = bondCrisis;
    world.faith = 0; // faithCost=30 at faith=0 is blocked: no free arrears wipe
    expect(world.resolveCivicDilemma(bondCrisis.id, 'divine_treasury_bailout')).toBe(false);
    expect(civ.bonds[0].arrears).toBe(24);
    world.faith = 30;
    expect(world.resolveCivicDilemma(bondCrisis.id, 'divine_treasury_bailout')).toBe(true);
    expect(world.faith).toBe(0);
    expect(civ.bonds[0].arrears).toBe(0);
    expect(civ.bonds[0].missedPayments).toBe(0);
    civ.bonds = [];

    // 6) sacred_schism
    civ.crisisCooldown = 0;
    civ.era = 2;
    civ.factions = createInitialFactions(60);
    civ.factions.clergy.approval = 26;
    civ.deitySwitchCooldown = 14;
    const schismCrisis = evaluateReactiveCouncilCrisis(world, civ)!;
    expect(schismCrisis.kind).toBe('sacred_schism');
    world.pendingDilemmas = [schismCrisis];
    world.activeDilemma = schismCrisis;
    civ.gold = 100;
    world.faith = 100;
    expect(world.resolveCivicDilemma(schismCrisis.id, 'consecrate_jubilee')).toBe(true);
    expect(civ.deitySwitchCooldown).toBe(0);
    expect(civ.festivalTimer).toBeGreaterThanOrEqual(6);

    expect(COUNCIL_CRISIS_ORDER.length).toBe(6);
  });

  it('supports lobbyFaction spending Gold/Faith, Snapshot round-trip, Council UI, and Gazette headlines', () => {
    const world = cachedWorldFromKey('living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.era = 2;
    civ.factions = createInitialFactions(60);

    // Insufficient Gold blocks secular lobbying
    civ.gold = 10;
    expect(world.lobbyFaction('merchants').ok).toBe(false);
    expect(civ.factions.merchants.approval).toBe(60);

    // 35 Gold lobbies Merchants (+15 approval + 12t mini charter)
    civ.gold = 100;
    const mRes = world.lobbyFaction('merchants');
    expect(mRes.ok).toBe(true);
    expect(civ.gold).toBe(65);
    expect(civ.factions.merchants.approval).toBe(75);
    expect(civ.activeCharterBuffs?.some((b) => b.id === 'lobby_merchants' && b.remainingTicks === 12)).toBe(
      true
    );

    // Insufficient Faith blocks Clergy lobbying; 18 Faith succeeds
    world.faith = 10;
    expect(world.lobbyFaction('clergy').ok).toBe(false);
    world.faith = 50;
    const cRes = world.lobbyFaction('clergy');
    expect(cRes.ok).toBe(true);
    expect(world.faith).toBe(32);
    expect(civ.factions.clergy.approval).toBe(75);

    // News headlines reflect revolt & pending council crisis
    civ.factions.ecologists.approval = 18;
    civ.factions.ecologists.status = 'revolt';
    world.totalTicks = 12;
    const crisis = evaluateReactiveCouncilCrisis(world, civ)!;
    world.pendingDilemmas = [crisis];
    world.activeDilemma = crisis;
    const headlines = generateCityHeadlines(world);
    expect(headlines.some((h) => h.text.includes('COUNCIL CRISIS'))).toBe(true);
    expect(headlines.some((h) => h.text.includes('Eco Wardens IN REVOLT'))).toBe(true);

    // Snapshot & serialize/deserialize round-trip preserves factions, charter buffs, cooldown & crisis dilemma
    civ.crisisCooldown = 11;
    const snap = world.toSnapshot();
    civ.factions.merchants.approval = 5; // Mutate original to verify deep clone
    expect(snap.civs.find((c) => c.id === civ.id)!.factions!.merchants.approval).toBe(75);

    world.restoreFromSnapshot(snap);
    const restored = WorldState.deserialize(world.serialize());
    const rCiv = restored.getChosenCiv();
    expect(rCiv.factions?.merchants.approval).toBe(75);
    expect(rCiv.factions?.ecologists.status).toBe('revolt');
    expect(rCiv.crisisCooldown).toBe(11);
    expect(rCiv.activeCharterBuffs?.some((b) => b.id === 'lobby_merchants')).toBe(true);
    expect(restored.activeDilemma?.id).toBe(crisis.id);
    expect(restored.activeDilemma?.isCrisis).toBe(true);

    // ModalsController renders City Council section, Oracles factions, and Dilemma factionDeltas badges
    const elements = new Map<string, FakeCouncilDomElement>();
    const getEl = (id: string) => {
      let el = elements.get(id);
      if (!el) {
        el = new FakeCouncilDomElement(id);
        elements.set(id, el);
      }
      return el;
    };
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document: unknown }).document = {
      getElementById: (id: string) => getEl(id),
      createElement: (tag: string) => new FakeCouncilDomElement('', tag.toUpperCase()),
      querySelectorAll: () => [],
      querySelector: () => null,
    };
    try {
      const modals = new ModalsController({
        getState: () => restored,
        replaceState: () => {},
        focusTile: () => {},
        onStateMutated: () => {},
        saveToLocalStorage: () => {},
        loadFromLocalStorage: () => false,
      });

      modals.renderCityHall();
      const councilHtml = getEl('city-council-factions-section').innerHTML;
      expect(councilHtml).toContain('City Council, Living Factions');
      expect(councilHtml).toContain('data-lobby-faction="merchants"');
      expect(councilHtml).toContain('Guild Trade Stipend');
      expect(councilHtml).toContain('data-council-deal-accept=');

      modals.openOracles();
      expect(getEl('oracles-dialog-body').innerHTML).toContain('Living Civic Factions');
      getEl('oracles-dialog').open = false;

      modals.openDilemma(crisis);
      expect(getEl('dilemma-dialog-title').textContent).toContain('CRISIS');
      expect(getEl('dilemma-choices').innerHTML).toContain('faction-delta-pill');
    } finally {
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document: unknown }).document = prevDoc;
    }
  });
});
