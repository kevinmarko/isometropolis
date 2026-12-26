/**
 * Crisis settings ("relaxed mode", src/sim/crisisSettings.ts): one master switch plus a toggle per crisis.
 * Each crisis is gated where it is produced, so off removes the penalty and not just the warning.
 *
 * Most checks use small probes (a pure utility report, a 16x16 supply map, a flat-grass arena world) so every
 * toggle can be flipped on its own cheaply. The showcase runs once with the master switch off for 120 ticks and
 * twice for 60 ticks to show the default settings change nothing.
 */
import { describe, expect, it } from 'vitest';
import { yieldToEventLoop } from './support/eventLoop.ts';
import {
  AI_RIVALRY_CFG,
  declareAiWar,
  ensureAiRivalryState,
  stepAiRivalryForCiv,
} from '../sim/aiRivalry.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { stepCivilizationsTick } from '../sim/civAi.ts';
import { createDefaultBudget } from '../sim/constants.ts';
import {
  CRISIS_KINDS,
  createDefaultCrisisSettings,
  isCrisisEnabled,
  normalizeCrisisSettings,
} from '../sim/crisisSettings.ts';
import { WorldState } from '../sim/engine.ts';
import { createInitialFactions, evaluateReactiveCouncilCrisis } from '../sim/factions.ts';
import { evaluateUtilityPeakCrises } from '../sim/gridCrises.ts';
import { generateCityHeadlines } from '../sim/newsTicker.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { evaluateSpatialSupplyChain } from '../sim/supplyChain.ts';
import { stepInvasionsTick } from '../sim/warfare.ts';
import { evaluateWorldTension } from '../sim/worldTension.ts';
import {
  Civilization,
  CrisisKind,
  CrisisSettings,
  MAP_SIZE,
  StructureType,
  Tile,
  UnitAgent,
  WorldContext,
} from '../types.ts';
import { ModalsController } from '../ui/modals.ts';
import { cachedWorldFactory } from './helpers/fastWorldClone.ts';

const cloneShowcaseMetropolis = cachedWorldFactory(() => createShowcaseMetropolis());

// ---------------------------------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------------------------------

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
    gold: 200,
    knowledge: 300,
    educationLevel: 50,
    health: 80,
    residents: 400,
    population: 400,
    housingCap: 600,
    doctrine: 'balanced',
    autoBuild: false,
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

/** Flat grass world, civ 1 is the player; 2 and 3 are AI. Each town hall owns an 8-tile radius. */
function makeArena(tick = 100): { w: WorldState; civ: (id: number) => Civilization } {
  const halls: Record<number, { x: number; y: number }> = {
    1: { x: 100, y: 128 },
    2: { x: 30, y: 30 },
    3: { x: 140, y: 128 },
  };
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
  w.totalTicks = tick;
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

function forceRng(w: WorldState, value: number): void {
  (w as unknown as { rng: () => number }).rng = () => value;
}

function rivalryTick(w: WorldState): void {
  w.totalTicks++;
  for (const c of w.civs) stepAiRivalryForCiv(w, c);
}

/** Settings with exactly these crises off (master on), or the master off when `masterOff`. */
function settingsWith(off: readonly CrisisKind[], masterOff = false): CrisisSettings {
  const s = createDefaultCrisisSettings();
  for (const k of off) s[k] = false;
  if (masterOff) s.enabled = false;
  return s;
}

// ---------------------------------------------------------------------------------------------------------------
// Probes: each says whether its crisis happened under the given settings
// ---------------------------------------------------------------------------------------------------------------

/** Overloaded Summer grid (160% load, no substations) and a 6,000-resident city on one town's wells. */
function utilityProbe(settings: CrisisSettings | undefined) {
  const ctx = { season: 'Summer', crisisSettings: settings, tiles: [] } as unknown as WorldContext;
  const civ = {
    id: 1,
    era: 3,
    population: 6000,
    gold: 5000,
    gridPriorityMode: 'balanced',
    cities: [{ x: 0, y: 0 }],
    budget: createDefaultBudget(),
  } as unknown as Civilization;
  return evaluateUtilityPeakCrises(ctx, civ, {
    basePowerCapacity: 100,
    powerDemand: 160,
    powerPlants: 1,
    powerStageActive: true,
    buildingsTotal: 80,
    utilBudgetMult: 1,
    substationCount: 0,
    aqueductCount: 0,
    domeCount: 0,
    granaryCount: 0,
    waterPipeCount: 0,
  });
}

/** 16x16 map: a farm in one corner and a market in the other with no road, rail or water between them. */
function supplyProbe(settings: CrisisSettings | undefined) {
  const tiles: Tile[][] = [];
  for (let y = 0; y < 16; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < 16; x++) {
      const t = makeTile(x, y);
      t.ownerCivId = 1;
      row.push(t);
    }
    tiles.push(row);
  }
  const place = (x: number, y: number, st: StructureType): Tile => {
    const t = tiles[y][x];
    t.structure = st;
    t.hp = 100;
    t.maxHp = 100;
    t.retailStock = 80;
    t.landValue = 60;
    return t;
  };
  place(1, 1, 'farm');
  place(2, 1, 'factory');
  const market = place(13, 13, 'market');
  const report = evaluateSpatialSupplyChain(
    { tiles, districts: [], crisisSettings: settings },
    { id: 1, era: 2, population: 500 }
  );
  return { report, market };
}

let raidWorld: WorldState | null = null;
/** High-tension world past the raid grace period: the next invasion step posts a Scout Warning. */
function raidProbe(settings: CrisisSettings | undefined): boolean {
  if (!raidWorld) {
    raidWorld = new WorldState('living_pantheon', 303);
    const chosen = raidWorld.getChosenCiv();
    chosen.autoBuild = false;
    chosen.era = 2;
    chosen.gold = 1400;
    chosen.wonderBuilt = true;
    raidWorld.units = raidWorld.units.filter((u) => u.civId !== chosen.id);
  }
  const w = raidWorld;
  w.totalTicks = 60;
  w.pendingScoutAlert = null;
  w.lastScoutResolvedTick = undefined;
  w.lastInvasionEndTick = undefined;
  w.crisisSettings = settings ?? createDefaultCrisisSettings();
  stepInvasionsTick(w, true);
  const scouted = w.pendingScoutAlert !== null;
  w.pendingScoutAlert = null;
  return scouted;
}

/** An AI with a much stronger army at maximum tension against the player, every evaluation tick. */
function aiWarProbe(settings: CrisisSettings | undefined): boolean {
  const { w, civ } = makeArena(AI_RIVALRY_CFG.newGamePlayerGraceTick + 1);
  w.crisisSettings = settings ?? createDefaultCrisisSettings();
  addTroops(w, 3, 8, { x: 140, y: 128 });
  addTroops(w, 1, 4, { x: 100, y: 128 });
  forceRng(w, 0);
  for (let i = 0; i < AI_RIVALRY_CFG.evalInterval + 1; i++) {
    ensureAiRivalryState(civ(3)).tension[1] = 100;
    rivalryTick(w);
  }
  return civ(3).relations[1] === 'war';
}

/** 120 unsanitised houses at full waste (plague seeds) and a commuter revolt (a reactive Council Crisis). */
function disasterProbe(settings: CrisisSettings | undefined): { plague: boolean; council: boolean } {
  const { w, civ } = makeArena(20);
  w.crisisSettings = settings ?? createDefaultCrisisSettings();
  const player = civ(1);
  player.population = 400;
  let n = 0;
  for (let y = 121; y <= 135 && n < 120; y++) {
    for (let x = 93; x <= 107 && n < 120; x++) {
      const t = w.tiles[y][x];
      if (t.ownerCivId !== 1 || t.structure !== 'none') continue;
      t.structure = 'house';
      t.hp = 100;
      t.maxHp = 100;
      t.wasteLoad = 100;
      t.sanitationCoverage = false;
      n++;
    }
  }
  stepCivilizationsTick(w);
  let plague = false;
  for (const row of w.tiles) for (const t of row) if (t.plagueTimer > 0) plague = true;

  player.crisisCooldown = 0;
  player.factions = createInitialFactions(60);
  player.factions.commuters.approval = 24;
  player.factions.commuters.status = 'revolt';
  w.activeDilemma = null;
  const council = evaluateReactiveCouncilCrisis(w, player) !== null;
  return { plague, council };
}

interface ProbeResult {
  powerGrid: boolean;
  waterPressure: boolean;
  supplyChain: boolean;
  raids: boolean;
  aiWars: boolean;
  disasters: boolean;
}

function probeAll(settings: CrisisSettings | undefined): ProbeResult {
  const util = utilityProbe(settings);
  const { report } = supplyProbe(settings);
  const d = disasterProbe(settings);
  return {
    powerGrid: util.gridStatus !== 'nominal' || util.industrialOutputMult < 1 || util.residentialHealthDelta < 0,
    waterPressure: util.waterStatus !== 'pressurized' || util.lowPressureBuildingCount > 0,
    supplyChain: report.stockoutBuildingCount > 0 || report.spatialSupplyMult < 1,
    raids: raidProbe(settings),
    aiWars: aiWarProbe(settings),
    disasters: d.plague && d.council,
  };
}

function allSame(v: boolean): ProbeResult {
  return { powerGrid: v, waterPressure: v, supplyChain: v, raids: v, aiWars: v, disasters: v };
}

// ---------------------------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------------------------

describe('Crisis settings: defaults, normalisation and helpers', () => {
  it('defaults to everything on; missing or malformed settings mean on; only explicit false turns a flag off', () => {
    const def = createDefaultCrisisSettings();
    expect(def).toEqual({
      enabled: true,
      powerGrid: true,
      waterPressure: true,
      supplyChain: true,
      raids: true,
      aiWars: true,
      disasters: true,
    });
    expect(normalizeCrisisSettings(undefined)).toEqual(def);
    expect(normalizeCrisisSettings(null)).toEqual(def);
    expect(normalizeCrisisSettings('off')).toEqual(def);
    expect(normalizeCrisisSettings({ enabled: 0, raids: 'no', aiWars: false })).toEqual({ ...def, aiWars: false });
    for (const k of CRISIS_KINDS) {
      expect(isCrisisEnabled(undefined, k)).toBe(true);
      expect(isCrisisEnabled({}, k)).toBe(true);
      expect(isCrisisEnabled({ crisisSettings: settingsWith([], true) }, k)).toBe(false);
    }
    expect(new WorldState('living_pantheon', 7, true).crisisSettings).toEqual(def);
  });
});

describe('Crisis toggles: each one gates only its own crisis', () => {
  it('with everything on, every probe crisis happens; with the master switch off, none does', () => {
    expect(probeAll(undefined)).toEqual(allSame(true));
    expect(probeAll(createDefaultCrisisSettings())).toEqual(allSame(true));
    // Master off overrides per-crisis flags that are still on.
    expect(probeAll(settingsWith([], true))).toEqual(allSame(false));
  }, 60_000);

  for (const kind of CRISIS_KINDS) {
    it(`turning off ${kind} disables only ${kind}`, () => {
      expect(probeAll(settingsWith([kind]))).toEqual({ ...allSame(true), [kind]: false });
    }, 60_000);
  }

  it('grid off: no brownout, ×1 industry, no health drag, no peaking fuel bill; load % still reported', () => {
    const on = utilityProbe(undefined);
    expect(on.gridStatus).toBe('grid_blackout');
    expect(on.industrialOutputMult).toBeLessThan(1);
    expect(on.residentialHealthDelta).toBeLessThan(0);
    expect(on.brownoutBuildingCount).toBeGreaterThan(0);

    const off = utilityProbe(settingsWith(['powerGrid']));
    expect(off.gridStatus).toBe('nominal');
    expect(off.industrialOutputMult).toBe(1);
    expect(off.residentialHealthDelta).toBe(0);
    expect(off.brownoutBuildingCount).toBe(0);
    expect(off.powerLoadPct).toBe(160);

    // Emergency Peaking would burn treasury gold while overloaded; with grid crises off it never spins up.
    const ctx = { season: 'Winter', crisisSettings: settingsWith(['powerGrid']), tiles: [] } as unknown as WorldContext;
    const civ = { id: 1, era: 3, population: 100, gold: 5000, gridPriorityMode: 'emergency_peaking', cities: [] };
    const peak = evaluateUtilityPeakCrises(ctx, civ as unknown as Civilization, {
      basePowerCapacity: 100,
      powerDemand: 150,
      powerPlants: 1,
      powerStageActive: true,
      buildingsTotal: 40,
      utilBudgetMult: 1,
      substationCount: 0,
      aqueductCount: 0,
      domeCount: 0,
      granaryCount: 0,
      waterPipeCount: 0,
    });
    expect(peak.peakingFuelCostGold).toBe(0);
    expect(peak.gridStatus).toBe('nominal');
  });

  it('supply off: no stockout, retail stock and land value untouched, multiplier ≥ 1, no stockout headline', () => {
    const on = supplyProbe(undefined);
    expect(on.report.stockoutBuildingCount).toBe(1);
    expect(on.market.stockout).toBe(true);
    expect(on.market.retailStock).toBeLessThan(80);
    expect(on.report.spatialSupplyMult).toBeLessThan(1);

    const off = supplyProbe(settingsWith(['supplyChain']));
    expect(off.report.stockoutBuildingCount).toBe(0);
    expect(off.market.stockout).toBe(false);
    expect(off.market.retailStock).toBe(80);
    expect(off.market.landValue).toBe(60);
    expect(off.report.spatialSupplyMult).toBeGreaterThanOrEqual(1);

    // A stale stockout report (e.g. from a save) does not produce headlines while supply crises are off.
    const { w, civ } = makeArena();
    civ(1).supplyChainReport = on.report;
    expect(generateCityHeadlines(w).some((h) => /Stockout/.test(h.text))).toBe(true);
    w.crisisSettings = settingsWith(['supplyChain']);
    expect(generateCityHeadlines(w).some((h) => /Stockout/.test(h.text))).toBe(false);
  });

  it('raids off stands down a pending Scout Warning and keeps the World Tension meter working', () => {
    raidProbe(undefined);
    const w = raidWorld!;
    w.totalTicks = 60;
    w.crisisSettings = createDefaultCrisisSettings();
    stepInvasionsTick(w, true);
    expect(w.pendingScoutAlert).not.toBeNull();
    w.setCrisisSettings({ raids: false });
    expect(w.pendingScoutAlert).toBeNull();
    const invasionsBefore = w.invasions.length;
    for (let i = 0; i < 40; i++) {
      w.totalTicks++;
      stepInvasionsTick(w, true);
      expect(w.pendingScoutAlert).toBeNull();
    }
    expect(w.invasions.length).toBe(invasionsBefore);
    const tension = evaluateWorldTension(w);
    expect(tension.score).toBeGreaterThan(0);
    expect(w.getWorldTension().score).toBe(tension.score);
    w.setCrisisSettings({ raids: true });
  });

  it('AI wars off: AI-vs-AI wars still start; switching it off ends a war an AI declared on the player', () => {
    const { w, civ } = makeArena(AI_RIVALRY_CFG.newGamePlayerGraceTick + 1);
    w.crisisSettings = settingsWith(['aiWars']);
    addTroops(w, 3, 8, { x: 140, y: 128 });
    addTroops(w, 2, 4, { x: 30, y: 30 });
    forceRng(w, 0);
    for (let i = 0; i < AI_RIVALRY_CFG.evalInterval + 1; i++) {
      ensureAiRivalryState(civ(3)).tension[1] = 100;
      ensureAiRivalryState(civ(3)).tension[2] = 100;
      rivalryTick(w);
    }
    expect(civ(3).relations[1]).toBe('neutral');
    expect(civ(3).relations[2]).toBe('war');

    // A war the AI declared while the toggle was on ends (as a treaty) the moment it is switched off.
    const b = makeArena(AI_RIVALRY_CFG.newGamePlayerGraceTick + 1);
    declareAiWar(b.w, b.civ(3), b.civ(1), 'an old rivalry');
    b.w.setDiplomacy(1, 2, 'war'); // the player's own war on civ 2
    expect(b.civ(1).relations[3]).toBe('war');
    b.w.setCrisisSettings({ aiWars: false });
    expect(b.civ(1).relations[3]).toBe('neutral');
    expect(b.civ(3).relations[1]).toBe('neutral');
    expect(b.civ(1).relations[2]).toBe('war');
    expect(b.w.chronicle.some((e) => /peace treaty/.test(e.text))).toBe(true);
  });

  it('disasters off clears lingering plague and drops a pending Council Crisis', () => {
    const { w } = makeArena(20);
    w.tiles[128][101].plagueTimer = 5;
    const crisis = {
      id: 'crisis-x',
      title: 'Strike',
      isCrisis: true,
      choices: [],
    } as unknown as NonNullable<WorldState['activeDilemma']>;
    w.pendingDilemmas = [crisis];
    w.activeDilemma = crisis;
    w.setCrisisSettings({ disasters: false });
    expect(w.tiles[128][101].plagueTimer).toBe(0);
    expect(w.activeDilemma).toBeNull();
    expect(w.pendingDilemmas.length).toBe(0);
  });
});

describe('Crisis settings: save & load', () => {
  it('round-trips through toSnapshot/restoreFromSnapshot and the packed serialize/deserialize format', () => {
    const { w } = makeArena();
    const custom = settingsWith(['raids', 'supplyChain']);
    custom.enabled = false;
    w.setCrisisSettings(custom);
    expect(w.crisisSettings).toEqual(custom);

    const snap = JSON.parse(JSON.stringify(w.toSnapshot()));
    expect(snap.crisisSettings).toEqual(custom);
    const restored = new WorldState('living_pantheon', 7, true);
    restored.restoreFromSnapshot(snap, true);
    expect(restored.crisisSettings).toEqual(custom);

    const packed = w.serialize();
    expect(JSON.parse(packed).crisisSettings).toEqual(custom);
    expect(WorldState.deserialize(packed).crisisSettings).toEqual(custom);

    // The snapshot holds a copy, not the live object.
    w.setCrisisSettings({ enabled: true });
    expect(snap.crisisSettings.enabled).toBe(false);
  });

  it('old saves without crisisSettings load with every crisis on', () => {
    const { w } = makeArena();
    w.setCrisisSettings({ enabled: false });
    const snap = JSON.parse(JSON.stringify(w.toSnapshot()));
    delete snap.crisisSettings;
    const restored = new WorldState('living_pantheon', 7, true);
    restored.crisisSettings = settingsWith([], true);
    restored.restoreFromSnapshot(snap, true);
    expect(restored.crisisSettings).toEqual(createDefaultCrisisSettings());

    const packed = JSON.parse(w.serialize());
    delete packed.crisisSettings;
    expect(WorldState.deserialize(JSON.stringify(packed)).crisisSettings).toEqual(createDefaultCrisisSettings());
  });

  it('undo and redo keep the current crisis settings (a player preference, like auto-build)', () => {
    const { w } = makeArena();
    const anyW = w as unknown as { undoStack: Array<{ label: string; snapshot: unknown }> };
    anyW.undoStack.push({ label: 'test', snapshot: w.toSnapshot() });
    w.setCrisisSettings({ enabled: false });
    expect(w.undo().restored).toBe(true);
    expect(w.crisisSettings.enabled).toBe(false);
  });
});

describe('Crisis settings on the showcase metropolis', () => {
  it('master off over 120 ticks: no brownouts, drag, low pressure, stockouts, raids, AI wars on the player or plague', async () => {
    const w = cloneShowcaseMetropolis();
    const player = w.chosenCivId;
    // Stress it: frequent raids, and strip the grid & water buffers so Summer/Winter nights would brown out.
    w.setWarfarePacingMode('mythic_trials');
    const strip = new Set<StructureType>([
      'substation',
      'aqueduct',
      'granary',
      'botanical_dome',
      // The utilities overhaul's extra generation and water buffers (the showcase's wind turbine and water
      // towers, an incinerator the AI may build mid-run): without them the "under-built" city is not under-built.
      'wind_turbine',
      'solar_farm',
      'gas_plant',
      'nuclear_plant',
      'incinerator',
      'water_tower',
    ]);
    for (const row of w.tiles) {
      for (const t of row) {
        if (t.ownerCivId === player && strip.has(t.structure)) {
          t.structure = 'none';
          t.multiTileOrigin = null;
          t.multiTileSize = null;
        }
      }
    }
    w.setCrisisSettings({ enabled: false });
    const invasionsBefore = w.invasions.length;

    for (let i = 0; i < 120; i++) {
      w.stepWorldTick();
      w.dayTime = (w.dayTime + 1.35 * 0.014) % 1;
      for (const c of w.civs) {
        if (!c.isAlive) continue;
        const peak = c.utilityPeakReport;
        if (peak) {
          expect(peak.gridStatus, `civ ${c.id} tick ${i}`).toBe('nominal');
          expect(peak.brownoutBuildingCount).toBe(0);
          expect(peak.industrialOutputMult).toBe(1);
          expect(peak.residentialHealthDelta).toBe(0);
          expect(peak.peakingFuelCostGold).toBe(0);
          expect(peak.waterStatus).toBe('pressurized');
          expect(peak.lowPressureBuildingCount).toBe(0);
        }
        const sp = c.supplyChainReport;
        if (sp) {
          expect(sp.stockoutBuildingCount).toBe(0);
          expect(sp.spatialSupplyMult).toBeGreaterThanOrEqual(1);
          expect(sp.districtStatuses.some((d) => d.stockout)).toBe(false);
        }
        if (c.id !== player) expect(c.relations[player] ?? 'neutral').not.toBe('war');
      }
      expect(w.pendingScoutAlert).toBeNull();
      expect(w.invasions.length).toBe(invasionsBefore);
      if (i % 20 === 19) {
        for (const row of w.tiles) for (const t of row) expect(t.plagueTimer).toBe(0);
        expect(w.activeDilemma?.isCrisis ?? false).toBe(false);
      }
      // Keep the worker's 60 s RPC alive through the long synchronous run (support/eventLoop.ts).
      await yieldToEventLoop();
    }
    expect(w.chronicle.some((e) => /COUNCIL CRISIS|Blight broke out|SCOUT SIGHTING/.test(e.text))).toBe(false);

    // Control: the stripped city really does brown out / lose pressure once crises are back on.
    w.setCrisisSettings({ enabled: true });
    w.season = 'Summer';
    w.dayTime = 0.92;
    evaluateCitySystems(w);
    const peak = w.getChosenCiv().utilityPeakReport!;
    expect(peak.gridStatus !== 'nominal' || peak.waterStatus !== 'pressurized').toBe(true);
  }, 180_000);

  it('default settings behave exactly like settings omitted (60-tick world hash)', async () => {
    const run = async (omit: boolean): Promise<string> => {
      const w = cloneShowcaseMetropolis();
      if (omit) (w as unknown as { crisisSettings?: CrisisSettings }).crisisSettings = undefined;
      for (let i = 0; i < 60; i++) {
        w.stepWorldTick();
        w.dayTime = (w.dayTime + 1.35 * 0.014) % 1;
        await yieldToEventLoop();
      }
      const payload = JSON.parse(w.serialize());
      delete payload.crisisSettings;
      return JSON.stringify(payload);
    };
    const a = await run(false);
    const b = await run(true);
    expect(a.length).toBeGreaterThan(1000);
    expect(a === b).toBe(true);
  }, 180_000);
});

describe('Crises off: deliberate gameplay still works', () => {
  it('player-cast miracles and Miracles-panel invasion trials still work', () => {
    const { w, civ } = makeArena();
    w.setCrisisSettings({ enabled: false });
    w.faith = 500;
    w.maxFaith = 500;
    const target = { x: 60, y: 60 };
    w.tiles[60][60].structure = 'house';
    w.tiles[60][60].hp = 100;
    const res = w.applyToolToTiles('meteor_strike', [target]);
    expect(res.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[60][60].structure).not.toBe('house');

    const inv = w.triggerInvasion('warband');
    expect(inv).not.toBeNull();
    stepInvasionsTick(w, true);
    expect(w.getActiveInvasionEvent()?.id).toBe(inv!.id);
    void civ;
  });

  it('a war the player declares still happens and is not ended by the AI-wars toggle', () => {
    const { w, civ } = makeArena(AI_RIVALRY_CFG.newGamePlayerGraceTick + 1);
    w.setCrisisSettings({ enabled: false });
    addTroops(w, 3, 4, { x: 140, y: 128 });
    w.setDiplomacy(1, 3, 'war');
    for (let i = 0; i < AI_RIVALRY_CFG.evalInterval * 3; i++) rivalryTick(w);
    expect(civ(1).relations[3]).toBe('war');
    expect(civ(3).relations[1]).toBe('war');
    w.setCrisisSettings({ aiWars: false });
    expect(civ(1).relations[3]).toBe('war');
  });
});

describe('Crises section in the World modal', () => {
  it('renders the master switch and six toggles, and the buttons flip the settings', () => {
    const { w } = makeArena();
    type Stub = { dataset: Record<string, string>; addEventListener(ev: string, fn: () => void): void; click(): void };
    const stubs = new Map<string, Stub[]>();
    const makeStub = (dataset: Record<string, string>): Stub => {
      let fn: (() => void) | null = null;
      return {
        dataset,
        addEventListener(_ev, f) {
          fn = f;
        },
        click() {
          fn?.();
        },
      };
    };
    const elements = new Map<string, Record<string, unknown>>();
    const makeEl = (id: string): Record<string, unknown> => {
      let html = '';
      const el: Record<string, unknown> = {
        id,
        open: false,
        value: '',
        showModal() {
          el.open = true;
        },
        close() {
          el.open = false;
        },
        addEventListener() {},
        get innerHTML() {
          return html;
        },
        set innerHTML(v: string) {
          html = v;
        },
        querySelectorAll(selector: string) {
          let list: Stub[] = [];
          if (selector === '[data-crisis-master]') list = [makeStub({ crisisMaster: '1' })];
          else if (selector === '[data-crisis-kind]') list = CRISIS_KINDS.map((k) => makeStub({ crisisKind: k }));
          stubs.set(selector, list);
          return list;
        },
      };
      elements.set(id, el);
      return el;
    };
    const g = globalThis as unknown as { document?: unknown };
    const prevDoc = g.document;
    g.document = { getElementById: (id: string) => elements.get(id) ?? makeEl(id) };
    try {
      const modals = new ModalsController({
        getState: () => w,
        replaceState: () => {},
        focusTile: () => {},
        onStateMutated: () => {},
        saveToLocalStorage: () => {},
        loadFromLocalStorage: () => false,
      } as unknown as ConstructorParameters<typeof ModalsController>[0]);
      modals.openWorld();
      const html = () => elements.get('world-dialog-body')!.innerHTML as string;
      expect(html()).toContain('🌿 Crises');
      expect(html()).toContain('All crises on (default).');
      expect((html().match(/data-crisis-kind=/g) ?? []).length).toBe(6);
      expect(html()).toContain('Raids &amp; Invasions');

      stubs.get('[data-crisis-master]')![0].click();
      expect(w.crisisSettings.enabled).toBe(false);
      expect(html()).toContain('Crises off — relaxed mode.');

      stubs.get('[data-crisis-master]')![0].click();
      expect(w.crisisSettings.enabled).toBe(true);
      stubs.get('[data-crisis-kind]')!.find((s) => s.dataset.crisisKind === 'raids')!.click();
      expect(w.crisisSettings.raids).toBe(false);
      expect(w.crisisSettings.powerGrid).toBe(true);
      expect(html()).toContain('Some crises off — 1 of 6 disabled.');
    } finally {
      g.document = prevDoc;
    }
  });
});
