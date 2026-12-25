import { describe, expect, it, vi } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { createCityHistoryLog } from '../sim/history.ts';
import {
  ARC_ABANDON_COOLDOWN_YEARS,
  ARC_FAILURE_COOLDOWN_YEARS,
  ARC_REWARD_COMMEMORATIVE_PLAZA,
  CITY_ARC_DEFS,
  CITY_ARC_ORDER,
  WATERFRONT_RENAISSANCE_LAND_VALUE,
  WATERFRONT_RENAISSANCE_TOURISM_PCT,
  WORLD_EXPO_TOURISM_BOOM_PCT,
  ZERO_CARBON_EMISSIONS_REDUCTION_PCT,
  ZERO_CARBON_SEA_LEVEL_MITIGATION_PCT,
  abandonCityArc,
  computeActiveArcBonuses,
  createDefaultCityArcsStore,
  deserializeCityArcs,
  listAvailableCityArcs,
  serializeCityArcs,
  startCityArc,
  stepCityArcsTick,
  type CityArcId,
  type CityArcsStore,
} from '../sim/arcs/index.ts';
import { escHtml, openCityArcsDialog, renderCityArcsHtml, renderCityArcsSection } from '../ui/arcsPanel.ts';
import type { Civilization, StructureType, Tile, TransitLine, WorldContext } from '../types.ts';

function makeMockTile(x: number, y: number, overrides: Partial<Tile> = {}): Tile {
  return {
    x,
    y,
    terrain: 'grass',
    elevation: 1,
    resource: 'none',
    resourceAmount: 0,
    ownerCivId: 1,
    structure: 'none',
    zone: 'none',
    zoneDensity: 1,
    hp: 100,
    maxHp: 100,
    level: 1,
    buildProgress: 100,
    powered: true,
    watered: true,
    pollution: 0,
    landValue: 40,
    trafficLoad: 0,
    ...overrides,
  } as Tile;
}

function makeMockWorld(opts?: { era?: 1 | 2 | 3; pop?: number; withWater?: boolean }): WorldContext & {
  grantFaithWithOverflow: ReturnType<typeof vi.fn>;
} {
  const size = 12;
  const tiles: Tile[][] = [];
  for (let y = 0; y < size; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < size; x++) {
      const isWater = Boolean(opts?.withWater ?? true) && y === 0;
      row.push(
        makeMockTile(x, y, {
          terrain: isWater ? 'water' : 'grass',
          elevation: isWater ? 0 : 1,
          ownerCivId: isWater ? null : 1,
        })
      );
    }
    tiles.push(row);
  }

  const civ: Civilization = {
    id: 1,
    name: 'Aurelia',
    color: '#38bdf8',
    isAlive: true,
    era: opts?.era ?? 3,
    population: opts?.pop ?? 300,
    housingCap: 500,
    food: 500,
    wood: 500,
    stone: 500,
    gold: 2000,
    knowledge: 100,
    health: 80,
    capital: { x: 5, y: 5 },
    ordinances: {
      transit_subsidy: false,
      clean_air: false,
      night_markets: false,
      free_clinics: false,
      zero_waste: false,
      congestion_pricing: false,
      green_roof_mandate: false,
      nightlife_24h: false,
      historic_zone: false,
      seismic_code: false,
    },
  } as unknown as Civilization;

  const state = {
    worldName: 'Arc Testopolis',
    year: 1,
    month: 1,
    totalTicks: 100,
    season: 'Spring',
    paceYear: 10,
    paceMonth: 1,
    paceMonthTick: 0,
    paceYearTicks: 12,
    yearLengthTicks: 12,
    calendarTick: 0,
    faith: 500,
    maxFaith: 500,
    infiniteMana: false,
    dayTime: 0.45,
    autoCycleDay: false,
    chosenCivId: 1,
    activeZoneDensity: 1,
    activeRoadStyle: 'street',
    activeMusterRole: 'soldier',
    tiles,
    civs: [civ],
    units: [],
    weather: [],
    effects: [],
    chronicle: [],
    tradeRoutes: [],
    districts: [],
    transitLines: [],
    aerialLines: [],
    activeDistrictId: null,
    relics: [],
    invasions: [],
    victory: null,
    history: [],
    cityHistory: createCityHistoryLog(),
    nextId: () => 1,
    rng: () => 0.5,
    getCiv: (id: number | null) => (id === 1 ? civ : undefined),
    addChronicle: (text: string, severity: 'info' | 'good' | 'warn' | 'urgent') => {
      state.chronicle.push({ id: state.chronicle.length + 1, text, severity } as never);
    },
    addFaith: (amount: number) => {
      state.faith = Math.min(state.maxFaith, state.faith + amount);
    },
    spendFaith: () => true,
    spawnEffect: () => {},
    spawnUnit: () => ({}) as never,
    destroyStructureAt: () => {},
    recalculatePopAndCap: () => {},
    grantFaithWithOverflow: vi.fn((amount: number, _reason?: string) => {
      const cap = state.maxFaith;
      const roomInPool = Math.max(0, cap - state.faith);
      const addedToPool = Math.min(amount, roomInPool);
      const remaining = amount - addedToPool;
      const overflowGranted = Math.min(remaining, Math.max(0, cap + 500 - Math.max(state.faith, cap)));
      const totalGranted = addedToPool + overflowGranted;
      state.faith += totalGranted;
      return { addedToPool, overflowGranted, totalGranted };
    }),
  } as unknown as WorldContext & { grantFaithWithOverflow: ReturnType<typeof vi.fn> };

  return state;
}

function placeStructure(
  state: WorldContext,
  x: number,
  y: number,
  structure: StructureType,
  extra: Partial<Tile> = {}
): void {
  Object.assign(state.tiles[y][x], {
    ownerCivId: 1,
    structure,
    buildProgress: 100,
    powered: true,
    ...extra,
  });
}

function addTransitLine(
  state: WorldContext,
  id: string,
  mode: TransitLine['mode'],
  riders = 0
): void {
  state.transitLines.push({
    id,
    civId: 1,
    from: { x: 2, y: 2 },
    to: { x: 8, y: 8 },
    mode,
    riders,
  });
}

describe('Dynamic Multi-Stage City Arcs (Phase 3 B1)', () => {
  describe('Eligibility, single-active-arc guard, & abandon/cooldown', () => {
    it('gates arcs by era, population, and coastline, and enforces single-active-arc + cooldown rules', () => {
      const state = makeMockWorld({ era: 1, pop: 40, withWater: false });
      const store = createDefaultCityArcsStore();

      const lockedList = listAvailableCityArcs(state, store);
      expect(lockedList.map((a) => a.def.id)).toEqual([...CITY_ARC_ORDER]);
      expect(lockedList.every((a) => !a.canStart && a.status === 'locked')).toBe(true);
      expect(startCityArc(state, store, 'world_expo_games').ok).toBe(false);

      // Promote to Age III, 200 pop, and add coastal water
      const civ = state.getCiv(1)!;
      civ.era = 3;
      civ.population = 200;
      state.tiles[0][3].terrain = 'water';
      state.tiles[0][3].elevation = 0;

      const readyList = listAvailableCityArcs(state, store);
      expect(readyList.every((a) => a.canStart && a.status === 'available')).toBe(true);

      // Start World Expo arc
      const startRes = startCityArc(state, store, 'world_expo_games');
      expect(startRes.ok).toBe(true);
      expect(store.activeArc?.arcId).toBe('world_expo_games');
      expect(store.activeArc?.stageIndex).toBe(0);
      expect(store.activeArc?.deadlinePaceYear).toBe(10 + CITY_ARC_DEFS.world_expo_games.durationYears);

      // Single-active-arc guard blocks starting any second arc
      const secondStart = startCityArc(state, store, 'zero_carbon_grid');
      expect(secondStart.ok).toBe(false);
      expect(secondStart.message).toContain('Finish or abandon');

      // Abandoning clears active arc and applies cooldown
      const abRes = abandonCityArc(state, store);
      expect(abRes.ok).toBe(true);
      expect(store.activeArc).toBeNull();
      expect(abRes.cooldownUntilPaceYear).toBe(10 + ARC_ABANDON_COOLDOWN_YEARS);

      // Immediate retry blocked by cooldown
      const retryTooSoon = startCityArc(state, store, 'world_expo_games');
      expect(retryTooSoon.ok).toBe(false);
      expect(retryTooSoon.message).toContain('Cooldown');

      // Other arcs remain available right away
      expect(listAvailableCityArcs(state, store).find((a) => a.def.id === 'zero_carbon_grid')?.canStart).toBe(true);

      // Advancing paceYear past cooldown allows retrying World Expo
      state.paceYear = 10 + ARC_ABANDON_COOLDOWN_YEARS;
      const retryOk = startCityArc(state, store, 'world_expo_games');
      expect(retryOk.ok).toBe(true);
      expect(store.activeArc?.arcId).toBe('world_expo_games');
    });
  });

  describe('Multi-stage progression & completion rewards', () => {
    it('progresses world_expo_games Stage 1 -> Stage 2 -> Completion with overflow Faith, plaza unlock, boom buff & history marker', () => {
      const state = makeMockWorld({ era: 3, pop: 400 });
      const civ = state.getCiv(1)!;
      const startGold = civ.gold;
      const startLore = civ.knowledge;
      // Start at full maxFaith=500 to verify soft-overflow is NEVER clipped at 500
      state.faith = 500;
      state.maxFaith = 500;

      const store = createDefaultCityArcsStore();
      expect(startCityArc(state, store, 'world_expo_games').ok).toBe(true);

      // Incomplete Stage 1 stays on stage 0
      const step0 = stepCityArcsTick(state, store);
      expect(step0.status).toBe('in_progress');
      expect(store.activeArc?.stageIndex).toBe(0);

      // Satisfy Stage 1: Stadium + Grand Hotel + 2 Transit Lines
      placeStructure(state, 3, 3, 'stadium');
      placeStructure(state, 4, 3, 'grand_hotel');
      addTransitLine(state, 'bus-1', 'bus', 40);
      addTransitLine(state, 'metro-1', 'metro', 40);

      state.totalTicks += 1;
      const step1 = stepCityArcsTick(state, store);
      expect(step1.status).toBe('stage_advanced');
      expect(step1.stageAdvanced).toBe(true);
      expect(store.activeArc?.stageIndex).toBe(1);

      // Satisfy Stage 2: Airport + high ridership (150 riders) + cultural appeal (55)
      placeStructure(state, 6, 6, 'international_airport');
      state.transitLines[1].riders = 130; // total 170 >= 120
      civ.tourism = {
        visitorsTotal: 95,
        culturalAppealScore: 55,
      } as Civilization['tourism'];

      state.totalTicks += 1;
      const step2 = stepCityArcsTick(state, store);
      expect(step2.status).toBe('completed');
      expect(step2.completed).toBe(true);
      expect(store.activeArc).toBeNull();
      expect(store.completedArcIds).toContain('world_expo_games');

      // Verify rewards: gold, lore, soft-overflow Faith above maxFaith (500 -> 750)
      const rew = CITY_ARC_DEFS.world_expo_games.rewards;
      expect(civ.gold).toBe(startGold + rew.gold);
      expect(civ.knowledge).toBe(startLore + rew.lore);
      expect(state.grantFaithWithOverflow).toHaveBeenCalledWith(
        rew.faith,
        expect.stringContaining('World Expo')
      );
      expect(state.faith).toBe(500 + rew.faith); // 750 — NOT clipped at 500!
      expect(step2.faithGrant?.overflowGranted).toBe(rew.faith);

      // Permanent commemorative_plaza unlock + active tourism boom buff
      expect(store.unlockedRewards.includes(ARC_REWARD_COMMEMORATIVE_PLAZA)).toBe(true);
      expect(store.tourismBoomUntilTick).toBeGreaterThan(state.totalTicks);
      const bonuses = computeActiveArcBonuses(state, store);
      expect(bonuses.tourismBoomActive).toBe(true);
      expect(bonuses.tourismBonusPct).toBe(WORLD_EXPO_TOURISM_BOOM_PCT);
      expect(bonuses.hasCommemorativePlazaUnlock).toBe(true);

      // Chronicle entry & History marker recorded
      expect(state.chronicle.some((c) => c.text.includes('CITY ARC COMPLETE'))).toBe(true);
      expect(
        state.cityHistory?.markers.some(
          (m) => m.category === 'milestone' && m.label.includes('World Expo')
        )
      ).toBe(true);

      // Completed arc cannot be re-run
      expect(startCityArc(state, store, 'world_expo_games').ok).toBe(false);
    });

    it('also preserves soft-overflow Faith when running against a real WorldState instance', () => {
      const world = new WorldState('living_pantheon', 42);
      world.infiniteMana = false;
      const civ = world.getChosenCiv();
      civ.era = 3;
      civ.population = 350;
      world.maxFaith = 500;
      world.faith = 500;

      const store = createDefaultCityArcsStore();
      expect(startCityArc(world, store, 'world_expo_games').ok).toBe(true);

      const cx = civ.capital?.x ?? 20;
      const cy = civ.capital?.y ?? 20;
      placeStructure(world, cx + 2, cy, 'arena');
      placeStructure(world, cx + 3, cy, 'beach_resort');
      placeStructure(world, cx + 4, cy, 'regional_airport');
      world.transitLines.push(
        { id: 't1', civId: civ.id, from: { x: cx, y: cy }, to: { x: cx + 2, y: cy }, mode: 'metro', riders: 90 },
        { id: 't2', civId: civ.id, from: { x: cx, y: cy }, to: { x: cx + 3, y: cy }, mode: 'tram', riders: 60 }
      );
      civ.tourism = { visitorsTotal: 110, culturalAppealScore: 60 } as Civilization['tourism'];

      expect(stepCityArcsTick(world, store).stageAdvanced).toBe(true);
      const done = stepCityArcsTick(world, store);
      expect(done.completed).toBe(true);
      expect(world.faith).toBe(500 + CITY_ARC_DEFS.world_expo_games.rewards.faith);
      expect(world.cityHistory.markers.some((m) => m.label.includes('Arc Complete'))).toBe(true);
    });

    it('progresses waterfront_revival Stage 1 -> Stage 2 sustain -> Completion with permanent bonuses', () => {
      const state = makeMockWorld({ era: 3, pop: 250, withWater: true });
      const civ = state.getCiv(1)!;
      state.faith = 500;
      state.maxFaith = 500;
      const store = createDefaultCityArcsStore();

      // Initially dirty shoreline blocks Stage 1
      for (let x = 0; x < 12; x++) {
        state.tiles[1][x].pollution = 45;
        state.tiles[1][x].landValue = 35;
      }

      expect(startCityArc(state, store, 'waterfront_revival').ok).toBe(true);
      expect(stepCityArcsTick(state, store).status).toBe('in_progress');

      // Clean waterfront pollution, build Quay/Ferry + 2 coastal parks
      for (let x = 0; x < 12; x++) {
        state.tiles[1][x].pollution = 5;
      }
      placeStructure(state, 2, 1, 'ferry_terminal');
      placeStructure(state, 4, 1, 'park');
      placeStructure(state, 6, 1, 'shore_boardwalk');

      state.totalTicks += 1;
      const s1 = stepCityArcsTick(state, store);
      expect(s1.stageAdvanced).toBe(true);
      expect(store.activeArc?.stageIndex).toBe(1);

      // Raise waterfront land value >= 60 & coastal tourism >= 60
      for (let x = 0; x < 12; x++) {
        state.tiles[1][x].landValue = 72;
      }
      civ.tourism = { visitorsTotal: 75, culturalAppealScore: 42 } as Civilization['tourism'];

      // Sustain requires 3 consecutive ticks; test dip reset then full sustain
      expect(stepCityArcsTick(state, store).status).toBe('in_progress');
      expect(store.activeArc?.stageSustainTicks).toBe(1);

      // Dip tourism -> sustain resets to 0
      civ.tourism = { visitorsTotal: 10, culturalAppealScore: 10 } as Civilization['tourism'];
      expect(stepCityArcsTick(state, store).status).toBe('in_progress');
      expect(store.activeArc?.stageSustainTicks).toBe(0);

      // Restore tourism and hold 3 ticks to complete
      civ.tourism = { visitorsTotal: 80, culturalAppealScore: 45 } as Civilization['tourism'];
      expect(stepCityArcsTick(state, store).status).toBe('in_progress');
      expect(stepCityArcsTick(state, store).status).toBe('in_progress');
      const s2 = stepCityArcsTick(state, store);
      expect(s2.completed).toBe(true);
      expect(store.completedArcIds).toContain('waterfront_revival');
      expect(state.faith).toBe(500 + CITY_ARC_DEFS.waterfront_revival.rewards.faith);

      const bonuses = computeActiveArcBonuses(state, store);
      expect(bonuses.waterfrontTourismBonusPct).toBe(WATERFRONT_RENAISSANCE_TOURISM_PCT);
      expect(bonuses.waterfrontLandValueBonus).toBe(WATERFRONT_RENAISSANCE_LAND_VALUE);
      expect(
        state.cityHistory?.markers.some((m) => m.label.includes('Waterfront Revival'))
      ).toBe(true);
    });

    it('progresses zero_carbon_grid Stage 1 -> Stage 2 -> Completion with net-zero bonuses', () => {
      const state = makeMockWorld({ era: 3, pop: 500 });
      const civ = state.getCiv(1)!;
      state.faith = 500;
      state.maxFaith = 500;
      const store = createDefaultCityArcsStore();

      // Fossil-heavy grid fails Stage 1
      placeStructure(state, 2, 4, 'power_plant');
      expect(startCityArc(state, store, 'zero_carbon_grid').ok).toBe(true);
      expect(stepCityArcsTick(state, store).status).toBe('in_progress');

      // Transition to clean power (nuclear + solar >> fossil), enact clean_air ordinance & rail line
      placeStructure(state, 3, 4, 'nuclear_plant');
      placeStructure(state, 4, 4, 'solar_farm');
      civ.ordinances!.clean_air = true;
      addTransitLine(state, 'rail-1', 'metro', 60);

      const s1 = stepCityArcsTick(state, store);
      expect(s1.stageAdvanced).toBe(true);
      expect(store.activeArc?.stageIndex).toBe(1);

      // Cut carbon emissions below target & ensure 100% power coverage
      state.tiles[4][2].structure = 'park'; // retire fossil plant
      state.seaLevelReport = {
        seaLevelCm: 5,
        stage: 'stable',
        netCarbonPerTick: 0,
        fossilEmitters: 0,
        cleanOffsetCount: 1,
        zeroCarbonGenerators: 2,
        sequestrationSites: 1,
        vulnerableCoastalTiles: 0,
        shieldedCoastalTiles: 0,
        activeTideFloodedTiles: 0,
        summary: 'Net-zero grid',
        byCiv: {
          1: {
            civId: 1,
            civName: civ.name,
            grossCarbon: 1.0,
            sequestration: 1.5,
            netCarbonPerTick: 0,
            fossilEmitters: 0,
            zeroCarbonGenerators: 2,
            sequestrationSites: 1,
            climateAccordActive: false,
            topEmitters: [],
          },
        },
      };

      const s2 = stepCityArcsTick(state, store);
      expect(s2.completed).toBe(true);
      expect(store.completedArcIds).toContain('zero_carbon_grid');
      expect(state.faith).toBe(500 + CITY_ARC_DEFS.zero_carbon_grid.rewards.faith);

      const bonuses = computeActiveArcBonuses(state, store);
      expect(bonuses.emissionsReductionPct).toBe(ZERO_CARBON_EMISSIONS_REDUCTION_PCT);
      expect(bonuses.seaLevelMitigationPct).toBe(ZERO_CARBON_SEA_LEVEL_MITIGATION_PCT);
      expect(
        state.cityHistory?.markers.some((m) => m.label.includes('Zero-Carbon'))
      ).toBe(true);
    });
  });

  describe('Deadline expiry failure path & cooldown retry', () => {
    it('fails an expired arc, enforces cooldown, and allows retry after cooldown elapses', () => {
      const state = makeMockWorld({ era: 3, pop: 250 });
      const store = createDefaultCityArcsStore();

      const started = startCityArc(state, store, 'zero_carbon_grid');
      expect(started.ok).toBe(true);
      const deadline = store.activeArc!.deadlinePaceYear;

      // On the exact deadline year, arc is still active (final year)
      state.paceYear = deadline;
      expect(stepCityArcsTick(state, store).status).toBe('in_progress');
      expect(store.activeArc).not.toBeNull();

      // Past deadline year -> fails and enters cooldown
      state.paceYear = deadline + 1;
      const expired = stepCityArcsTick(state, store);
      expect(expired.status).toBe('failed');
      expect(expired.failed).toBe(true);
      expect(store.activeArc).toBeNull();
      expect(store.cooldownUntilPaceYear.zero_carbon_grid).toBe(
        deadline + 1 + ARC_FAILURE_COOLDOWN_YEARS
      );
      expect(state.chronicle.some((c) => c.text.includes('CITY ARC EXPIRED'))).toBe(true);

      // Cannot restart during cooldown
      expect(startCityArc(state, store, 'zero_carbon_grid').ok).toBe(false);

      // Once cooldown pace year arrives, retry succeeds
      state.paceYear = deadline + 1 + ARC_FAILURE_COOLDOWN_YEARS;
      const retry = startCityArc(state, store, 'zero_carbon_grid');
      expect(retry.ok).toBe(true);
      expect(store.activeArc?.arcId).toBe('zero_carbon_grid');
    });
  });

  describe('Serialization round-trip & legacy/malformed save resilience', () => {
    it('round-trips full store state cleanly and sanitizes undefined/corrupted payloads', () => {
      const state = makeMockWorld({ era: 3, pop: 300 });
      const store = createDefaultCityArcsStore();
      store.completedArcIds.push('world_expo_games');
      store.completedRecords.push({
        arcId: 'world_expo_games',
        civId: 1,
        completedTick: 120,
        completedPaceYear: 12,
      });
      store.unlockedRewards.push(ARC_REWARD_COMMEMORATIVE_PLAZA);
      store.tourismBoomUntilTick = 480;
      store.cooldownUntilPaceYear.waterfront_revival = 18;
      startCityArc(state, store, 'zero_carbon_grid');

      const serialized = JSON.parse(JSON.stringify(serializeCityArcs(store)));
      const restored = deserializeCityArcs(serialized);

      expect(restored.completedArcIds).toEqual(['world_expo_games']);
      expect(restored.unlockedRewards).toContain(ARC_REWARD_COMMEMORATIVE_PLAZA);
      expect(restored.tourismBoomUntilTick).toBe(480);
      expect(restored.cooldownUntilPaceYear.waterfront_revival).toBe(18);
      expect(restored.activeArc?.arcId).toBe('zero_carbon_grid');
      expect(restored.activeArc?.objectives.length).toBeGreaterThan(0);

      // Legacy / malformed payloads gracefully default
      expect(deserializeCityArcs(undefined)).toEqual(createDefaultCityArcsStore());
      expect(deserializeCityArcs(null)).toEqual(createDefaultCityArcsStore());
      expect(deserializeCityArcs('corrupt')).toEqual(createDefaultCityArcsStore());
      expect(deserializeCityArcs([1, 2, 3])).toEqual(createDefaultCityArcsStore());

      const cleaned = deserializeCityArcs({
        activeArc: { arcId: 'unknown_arc', status: 'active', stageIndex: 99 },
        completedArcIds: ['world_expo_games', 'world_expo_games', 'bogus_id', 42],
        cooldownUntilPaceYear: { zero_carbon_grid: Number.NaN, bogus: 15, waterfront_revival: -5 },
        tourismBoomUntilTick: Number.POSITIVE_INFINITY,
        unlockedRewards: ['', 123, 'commemorative_plaza', 'commemorative_plaza'],
      });
      expect(cleaned.activeArc).toBeNull();
      expect(cleaned.completedArcIds).toEqual(['world_expo_games']);
      expect(cleaned.cooldownUntilPaceYear).toEqual({});
      expect(cleaned.tourismBoomUntilTick).toBe(0);
      expect(cleaned.unlockedRewards).toEqual(['commemorative_plaza']);
    });
  });

  describe('Accessible UI Panel & XSS escaping', () => {
    it('escapes untrusted HTML in civ names and outcome messages, renders progress bars, and wires actions', () => {
      const state = makeMockWorld({ era: 3, pop: 300 });
      const civ = state.getCiv(1)!;
      civ.name = '<script>alert("xss")</script> & "Aurelia"';
      const store: CityArcsStore = createDefaultCityArcsStore();
      store.lastOutcome = {
        arcId: 'waterfront_revival',
        status: 'failed',
        paceYear: 10,
        tick: 100,
        message: '<img src=x onerror=alert(1)> expired',
      };
      startCityArc(state, store, 'world_expo_games');
      store.lastOutcome = {
        arcId: 'waterfront_revival',
        status: 'failed',
        paceYear: 10,
        tick: 100,
        message: '<img src=x onerror=alert(1)> expired',
      };

      const html = renderCityArcsHtml(state, store);
      expect(html).not.toContain('<script>');
      expect(html).not.toContain('<img src=x');
      expect(html).toContain(escHtml(civ.name));
      expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
      expect(html).toContain('role="progressbar"');
      expect(html).toContain('Deadline: Year 20 (10 pace yrs left)');
      expect(html).toContain('Commemorative Plaza');

      // Test DOM section & native <dialog> wiring using minimal mock document if running in Node
      const createdAttrs: Record<string, string> = {};
      const startedArcs: CityArcId[] = [];
      let abandoned = 0;

      if (typeof document !== 'undefined') {
        const container = document.createElement('div');
        renderCityArcsSection(
          state,
          store,
          {
            onStartArc: (id) => startedArcs.push(id),
            onAbandonArc: () => abandoned++,
          },
          container
        );
        const abandonBtn = container.querySelector<HTMLButtonElement>('button[data-arc-action="abandon"]');
        expect(abandonBtn).not.toBeNull();
        abandonBtn?.click();
        expect(abandoned).toBe(1);

        const dlg = openCityArcsDialog(state, store, {});
        expect(dlg.getAttribute('closedby')).toBe('any');
        expect(dlg.getAttribute('aria-labelledby')).toBe('city-arcs-dialog-title');
        dlg.remove();
      } else {
        // Node vitest environment: verify openCityArcsDialog attributes with a lightweight mock DOM
        const bodyChild = { className: '', innerHTML: '', onclick: null as unknown };
        const closeBtn = { onclick: null as unknown };
        const fakeDialog = {
          id: '',
          className: '',
          open: false,
          innerHTML: '',
          setAttribute: (k: string, v: string) => {
            createdAttrs[k] = v;
          },
          getAttribute: (k: string) => createdAttrs[k] ?? null,
          querySelector: (sel: string) =>
            sel.includes('body') ? bodyChild : sel.includes('close') ? closeBtn : null,
          showModal: vi.fn(() => {
            fakeDialog.open = true;
          }),
          close: vi.fn(() => {
            fakeDialog.open = false;
          }),
        };
        const origDoc = globalThis.document;
        (globalThis as unknown as { document: unknown }).document = {
          getElementById: () => null,
          createElement: () => fakeDialog,
          body: { appendChild: vi.fn() },
        };
        try {
          openCityArcsDialog(state, store, {
            onStartArc: (id) => startedArcs.push(id),
            onAbandonArc: () => abandoned++,
          });
          expect(createdAttrs.closedby).toBe('any');
          expect(createdAttrs['aria-labelledby']).toBe('city-arcs-dialog-title');
          expect(fakeDialog.showModal).toHaveBeenCalledTimes(1);
          // Trigger click delegation on bodyChild
          const fakeBtn = {
            disabled: false,
            dataset: { arcAction: 'abandon' },
          };
          (bodyChild.onclick as (ev: unknown) => void)({
            target: { closest: () => fakeBtn },
          });
          expect(abandoned).toBe(1);

          const fakeStartBtn = {
            disabled: false,
            dataset: { arcAction: 'start', arcId: 'zero_carbon_grid' },
          };
          (bodyChild.onclick as (ev: unknown) => void)({
            target: { closest: () => fakeStartBtn },
          });
          expect(startedArcs).toEqual(['zero_carbon_grid']);
        } finally {
          (globalThis as unknown as { document: unknown }).document = origDoc;
        }
      }
    });
  });
});
