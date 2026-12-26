import {
  ActiveScenarioState,
  Civilization,
  MAP_SIZE,
  MapPreset,
  ScenarioId,
  ScenarioObjective,
  StructureType,
  TransitLine,
  CommuteStats,
  Tile,
  WorldContext,
} from '../types.ts';
import { SCENARIO_PACE_YEAR_TICKS, formatTicksAsRealTime, ticksUntilPaceYear } from './calendar.ts';
import { isMultiTilePrimary } from './constants.ts';
import { clearWildRuins, findShoreAlongRow, seedCanalTown, seedFossilPortSite, seedTown } from './scenarioSeeds.ts';
import { STORM_SURGE_SCENARIO_SEA_CM } from './seaLevel.ts';
import { SEAPORT_STACK_FACTORS, SEAPORT_STACK_TAIL, collectSeaportComplexes, isSeaportStructure } from './seaport.ts';
import { getCachedHappiness } from './happiness.ts';
import { massTransitModeSharePct } from './trafficSolver.ts';
import { powerSourceCapacityMw } from './utilities/power.ts';

/** Everything an objective, setup or fail rule may read. Computed once per evaluation (see `computeScenarioMetrics`). */
export interface ScenarioMetrics {
  ctx: WorldContext;
  sc: ActiveScenarioState;
  chosen: Civilization;
  stats: CommuteStats | undefined;
  civLines: TransitLine[];
  /** Bus, tram, subway, rail, ferry and park-and-ride share of commute trips, % */
  transitShare: number;
  /** Walking and biking share, % */
  activeShare: number;
  avgCommuteMin: number;
  /** Commute trips that found a mode today. */
  commuteTrips: number;
  tunnelOrBridgeCount: number;
  avgSmog: number;
  /** Owned tiles flagged Historic. */
  historicTiles: number;
  /** Share (0..100) of owned powered-or-not buildings (zoned lots) that have power. 100 when there are none. */
  poweredPct: number;
  /** Yearly visitors from the tourism report. */
  visitors: number;
  spaceports: number;
  /**
   * Share (0..100) of the city's generation that is renewable: wind, solar, offshore wind, heliostat towers, flood-dam
   * hydro and eco-arcology glass, against fossil, nuclear and plasma plants. Waste-to-energy incinerators count as
   * neither. 0 when nothing generates.
   */
  renewablePct: number;
  /** Standing power_plant, gas_plant, nuclear_plant and plasma_gasifier lots (built or still going up). */
  fossilPlants: number;
  /** Owned canal tiles. */
  canalTiles: number;
  /** Lots converted by adaptive reuse (`Tile.adaptedFrom` set), one per lot. */
  adaptedBuildings: number;
  /** Finished battery_park yards. */
  storageYards: number;
  /** Finished offshore_wind farms. */
  offshoreWind: number;
  /** Finished heliostat_tower plants. */
  heliostats: number;
  /**
   * Port throughput in goods per tick the seaports can move: the operating (powered, water- and road-linked) seaport
   * complexes' export capacity, stacked the way the economy stacks them (`SEAPORT_STACK_FACTORS`).
   */
  portTeu: number;
  earthquakesSurvived: number;
  seismicCodeActive: boolean;
  homelessnessRatePct: number;
  homelessShelters: number;
  happiness: number;
  skiResorts: number;
  gondolaStations: number;
  thermalSpas: number;
  observatories: number;
  verticalFarms: number;
  fusionReactors: number;
  tidalSurgeBarriers: number;
  desalinationPlants: number;
  emergencyOpsCenters: number;
  coastalShieldedPct: number;
  baseline: Record<string, number>;
}

export interface ScenarioDef {
  id: ScenarioId;
  title: string;
  preset: MapPreset;
  seed: number;
  /**
   * Time limit in pace-clock years (12 macro ticks each, sim/calendar.ts), not calendar years: a 12-year scenario
   * lasts 144 ticks (~3 min 15 s at 1x) whatever the calendar year length. `startYear` / `deadlineYear` on the
   * active scenario are pace-clock years as well.
   */
  durationYears: number;
  summary: string;
  startingGoldBonus: number;
  /** Terrain sculpting and pre-built districts, run once on the fresh scenario world. */
  setup?: (ctx: WorldContext, chosen: Civilization, sc: ActiveScenarioState) => void;
  /** The scenario's goals. Entries with `bonus: true` are optional and lift the medal. */
  objectives: (m: ScenarioMetrics) => ScenarioObjective[];
  /** Returns a reason when the scenario is lost before the deadline (e.g. the Old Town was torn down). */
  failIf?: (m: ScenarioMetrics) => string | null;
  /** The required goals must hold this many pace years in a row before the scenario is won. */
  sustainYears?: number;
}

/** A goal where more is better: `current >= target`. */
function atLeast(
  id: string,
  label: string,
  current: number,
  target: number,
  opts: { suffix?: string; bonus?: boolean; targetLabel?: string } = {}
): ScenarioObjective {
  const suffix = opts.suffix ?? '';
  return {
    id,
    label,
    currentText: `${Math.round(current)}${suffix}`,
    targetText: opts.targetLabel ?? `${target}${suffix}`,
    met: current >= target,
    progressPct: target <= 0 ? 100 : Math.min(100, Math.max(0, Math.round((current / target) * 100))),
    ...(opts.bonus ? { bonus: true } : {}),
  };
}

/** A goal where less is better: `current <= target`. */
function atMost(
  id: string,
  label: string,
  current: number,
  target: number,
  opts: { suffix?: string; bonus?: boolean } = {}
): ScenarioObjective {
  const suffix = opts.suffix ?? '';
  return {
    id,
    label,
    currentText: `${Math.round(current)}${suffix}`,
    targetText: `≤${target}${suffix}`,
    met: current <= target,
    progressPct: current <= target ? 100 : Math.max(10, Math.round((target / Math.max(target, current)) * 100)),
    ...(opts.bonus ? { bonus: true } : {}),
  };
}

function flag(id: string, label: string, met: boolean, opts: { bonus?: boolean } = {}): ScenarioObjective {
  return {
    id,
    label,
    currentText: met ? 'Yes' : 'Not yet',
    targetText: 'Yes',
    met,
    progressPct: met ? 100 : 0,
    ...(opts.bonus ? { bonus: true } : {}),
  };
}

const anyCongestionPricing = (ctx: WorldContext, civId: number): boolean =>
  Boolean(ctx.civs.find((c) => c.id === civId)?.ordinances?.congestion_pricing) ||
  ctx.districts.some((d) => d.civId === civId && d.congestionTier !== undefined && d.congestionTier !== 'off');

const anyHistoricCharter = (ctx: WorldContext, civId: number): boolean =>
  Boolean(ctx.civs.find((c) => c.id === civId)?.ordinances?.historic_zone) ||
  ctx.districts.some((d) => d.civId === civId && d.policies?.historicPreservation);

/** Where the player's capital is, or the map centre. Seeded districts sit beside it so the capital's own tiles stay free. */
function homeSpot(chosen: Civilization, dx: number, dy: number): { x: number; y: number } {
  const c = chosen.capital ?? { x: MAP_SIZE >> 1, y: MAP_SIZE >> 1 };
  return {
    x: Math.max(14, Math.min(MAP_SIZE - 15, c.x + dx)),
    y: Math.max(14, Math.min(MAP_SIZE - 15, c.y + dy)),
  };
}

const MIXED_KINDS: readonly StructureType[] = ['house', 'apartment', 'emporium', 'tavern'];

/** Plants the 100% Renewable challenge forbids. Nuclear and plasma count: the goal is a renewable grid. */
export const FOSSIL_PLANT_TYPES: ReadonlySet<StructureType> = new Set<StructureType>([
  'power_plant',
  'gas_plant',
  'nuclear_plant',
  'plasma_gasifier',
]);

/** Generation that counts as renewable in `ScenarioMetrics.renewablePct`. */
export const RENEWABLE_SOURCE_TYPES: ReadonlySet<StructureType> = new Set<StructureType>([
  'wind_turbine',
  'solar_farm',
  'offshore_wind',
  'heliostat_tower',
  'flood_dam',
  'hydro_dam',
  'eco_arcology',
  'fusion_reactor',
]);

/** Port throughput (goods per tick) the Delta Megaport must reach: a Container Terminal with 2 quays and 2 cranes, or a Megaport. */
export const MEGAPORT_THROUGHPUT_TARGET = 80;

/** Goods per tick the civ's operating seaports can move; see `ScenarioMetrics.portTeu`. */
function portThroughput(tiles: Tile[][], civId: number, ports: readonly Tile[]): number {
  if (ports.length === 0) return 0;
  const complexes = collectSeaportComplexes(tiles, civId, ports);
  let classic = 0;
  const modular: number[] = [];
  for (const c of complexes) {
    if (c.kind === 'cargo_seaport') classic += c.exportCapacity;
    else if (c.tier > 0) modular.push(c.exportCapacity);
  }
  modular.sort((a, b) => b - a);
  let total = classic;
  for (let i = 0; i < modular.length; i++) {
    total += Math.round(modular[i] * (i < SEAPORT_STACK_FACTORS.length ? SEAPORT_STACK_FACTORS[i] : SEAPORT_STACK_TAIL));
  }
  return total;
}

export const SCENARIO_DEFS: Record<ScenarioId, ScenarioDef> = {
  gridlock_bay: {
    id: 'gridlock_bay',
    title: 'Gridlock Bay Commute Rescue',
    preset: 'twin_continents',
    seed: 4412,
    durationYears: 12,
    summary: 'Heavy traffic chokes the bayfronts. Reach Pop 65+, achieve ≥25% Mass Transit Share, and keep Avg Commute ≤ 14 min.',
    startingGoldBonus: 260,
    objectives: (m) => {
      const avgMin = m.stats?.avgCommuteMin ?? 16;
      return [
        {
          id: 'pop',
          label: 'Population',
          currentText: `${m.chosen.population}`,
          targetText: '65',
          met: m.chosen.population >= 65,
          progressPct: Math.min(100, Math.round((m.chosen.population / 65) * 100)),
        },
        {
          id: 'transit',
          label: 'Mass Transit Share',
          currentText: `${m.transitShare}%`,
          targetText: '25%',
          met: m.transitShare >= 25,
          progressPct: Math.min(100, Math.round((m.transitShare / 25) * 100)),
        },
        {
          id: 'commute',
          label: 'Avg Commute ≤ 14m',
          currentText: `${avgMin}m`,
          targetText: '≤14m',
          met: avgMin <= 14,
          progressPct: avgMin <= 14 ? 100 : Math.max(15, Math.round((14 / Math.max(14, avgMin)) * 100)),
        },
      ];
    },
  },
  twin_peaks_pass: {
    id: 'twin_peaks_pass',
    title: 'Twin Peaks Tunnel & Viaduct Link',
    preset: 'living_pantheon',
    seed: 7811,
    durationYears: 15,
    summary: 'Carve mountain bores or viaducts to connect rival valleys: Build ≥2 Tunnels/Bridges, link ≥2 Transit Lines, reach Pop 60+.',
    startingGoldBonus: 320,
    setup: (ctx, chosen) => {
      if (!chosen.capital) return;
      const ridgeX = Math.min(MAP_SIZE - 13, chosen.capital.x + 8);
      for (let y = Math.max(12, chosen.capital.y - 12); y <= Math.min(MAP_SIZE - 13, chosen.capital.y + 12); y++) {
        for (let x = ridgeX; x <= ridgeX + 2; x++) {
          const t = ctx.tiles[y]?.[x];
          if (t && t.structure === 'none') {
            t.elevation = 3;
            t.terrain = 'mountain';
            t.zone = 'none';
            t.zoneDensity = 1;
            t.lavaAge = 0;
            if (t.resourceNode !== 'stone' && t.resourceNode !== 'gold_ore') {
              t.resourceNode = 'none';
              t.resourceAmount = 0;
            }
          }
        }
      }
    },
    objectives: (m) => [
      {
        id: 'links',
        label: 'Tunnels / Bridges',
        currentText: `${m.tunnelOrBridgeCount}`,
        targetText: '2',
        met: m.tunnelOrBridgeCount >= 2,
        progressPct: Math.min(100, Math.round((m.tunnelOrBridgeCount / 2) * 100)),
      },
      {
        id: 'lines',
        label: 'Active Transit Lines',
        currentText: `${m.civLines.length}`,
        targetText: '2',
        met: m.civLines.length >= 2,
        progressPct: Math.min(100, Math.round((m.civLines.length / 2) * 100)),
      },
      {
        id: 'pop',
        label: 'Population',
        currentText: `${m.chosen.population}`,
        targetText: '60',
        met: m.chosen.population >= 60,
        progressPct: Math.min(100, Math.round((m.chosen.population / 60) * 100)),
      },
    ],
  },
  archipelago_logistics: {
    id: 'archipelago_logistics',
    title: 'Archipelago Freight & Ferry Web',
    preset: 'archipelago_realms',
    seed: 9103,
    durationYears: 14,
    summary: 'Span island straits with Passenger Ferries & Freight Rail: establish 1+ Ferry Line, reach Freight Share ≥20%, and build a 400🪙 Treasury Reserve.',
    startingGoldBonus: 300,
    objectives: (m) => {
      const ferryCnt = m.civLines.filter((l) => l.mode === 'ferry').length;
      const fShare = m.stats?.freightRailSharePct ?? 0;
      return [
        {
          id: 'ferry',
          label: 'Ferry Lines',
          currentText: `${ferryCnt}`,
          targetText: '1',
          met: ferryCnt >= 1,
          progressPct: ferryCnt >= 1 ? 100 : 0,
        },
        {
          id: 'freight',
          label: 'Freight Rail Share',
          currentText: `${fShare}%`,
          targetText: '20%',
          met: fShare >= 20,
          progressPct: Math.min(100, Math.round((fShare / 20) * 100)),
        },
        {
          id: 'treasury',
          label: 'Treasury Reserve',
          currentText: `${Math.round(m.chosen.gold)}🪙`,
          targetText: '400🪙',
          met: m.chosen.gold >= 400,
          progressPct: Math.min(100, Math.round((m.chosen.gold / 400) * 100)),
        },
      ];
    },
  },
  caldera_recovery: {
    id: 'caldera_recovery',
    title: 'Caldera Green Renewal',
    preset: 'volcanic_caldera',
    seed: 5509,
    durationYears: 16,
    summary: 'Reclaim volcanic plains with clean power and parks: reach Citizen Health ≥82%, Avg Smog ≤22, and Pop 55+.',
    startingGoldBonus: 340,
    setup: (ctx, chosen) => {
      if (!chosen.capital) return;
      const vx = Math.min(MAP_SIZE - 13, chosen.capital.x + 7);
      const vy = chosen.capital.y;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const t = ctx.tiles[vy + dy]?.[vx + dx];
          if (t && t.structure === 'none') {
            const isLava = Math.abs(dx) <= 1 && Math.abs(dy) <= 1;
            t.terrain = isLava ? 'lava' : 'scorched';
            t.elevation = 2;
            t.lavaAge = isLava ? 12 : 0;
            t.zone = 'none';
            t.zoneDensity = 1;
            t.resourceNode = 'none';
            t.resourceAmount = 0;
          }
        }
      }
    },
    objectives: (m) => [
      {
        id: 'health',
        label: 'Citizen Health',
        currentText: `${m.chosen.health}%`,
        targetText: '82%',
        met: m.chosen.health >= 82,
        progressPct: Math.min(100, Math.round((m.chosen.health / 82) * 100)),
      },
      {
        id: 'smog',
        label: 'Avg Smog ≤ 22',
        currentText: `${m.avgSmog}`,
        targetText: '≤22',
        met: m.avgSmog <= 22,
        progressPct: m.avgSmog <= 22 ? 100 : Math.max(10, Math.round((22 / Math.max(22, m.avgSmog)) * 100)),
      },
      {
        id: 'pop',
        label: 'Population',
        currentText: `${m.chosen.population}`,
        targetText: '55',
        met: m.chosen.population >= 55,
        progressPct: Math.min(100, Math.round((m.chosen.population / 55) * 100)),
      },
    ],
  },

  worlds_fair_boom: {
    id: 'worlds_fair_boom',
    title: "World's Fair Tourism Boom",
    preset: 'living_pantheon',
    seed: 6021,
    durationYears: 14,
    summary: "The world is coming to your fairgrounds. Draw 60+ visitors, grow to Pop 110+ and bank a 600🪙 reserve. Bonus: host the World's Fair itself.",
    startingGoldBonus: 340,
    setup: (ctx, chosen) => {
      const at = homeSpot(chosen, 6, 6);
      const seeded = seedTown(ctx, chosen.id, { cx: at.x, cy: at.y, half: 4, kinds: MIXED_KINDS, level: 2, salt: 11 });
      chosen.residents = Math.max(chosen.residents ?? 0, Math.min(40, Math.round(seeded.housing * 0.2)));
      // The invitation arrives in the first year: let the milestone dilemma fire on its normal rule.
      chosen.era = Math.max(chosen.era, 2) as typeof chosen.era;
    },
    objectives: (m) => [
      atLeast('visitors', 'Fair Visitors', m.visitors, 60),
      atLeast('pop', 'Population', m.chosen.population, 110),
      atLeast('treasury', 'Treasury Reserve', m.chosen.gold, 600, { suffix: '🪙' }),
      flag('fair', "Host the World's Fair", (m.ctx.resolvedDilemmaIds ?? []).includes('worlds_fair:hosted'), { bonus: true }),
    ],
  },
  zero_car_utopia: {
    id: 'zero_car_utopia',
    title: 'Zero-Car Transit Utopia',
    preset: 'twin_continents',
    seed: 3307,
    durationYears: 15,
    summary: 'Shift the city off its cars: 70%+ of trips on transit, foot or bike, Avg Commute ≤ 14 min, Smog ≤ 20 and Pop 400+. Bonus: switch on Congestion Pricing.',
    startingGoldBonus: 380,
    setup: (ctx, chosen) => {
      const at = homeSpot(chosen, 6, 0);
      const seeded = seedTown(ctx, chosen.id, { cx: at.x, cy: at.y, half: 6, kinds: MIXED_KINDS, level: 2, salt: 21 });
      chosen.residents = Math.max(chosen.residents ?? 0, Math.min(180, Math.round(seeded.housing * 0.25)));
    },
    objectives: (m) => [
      // With almost no commuters the shares are meaningless (an empty city is "100% green"), so count them once there are trips.
      atLeast('green', 'Transit + Walk/Bike Share', m.commuteTrips >= 30 ? m.transitShare + m.activeShare : 0, 70, { suffix: '%' }),
      atLeast('transit', 'Mass Transit Share', m.commuteTrips >= 30 ? m.transitShare : 0, 30, { suffix: '%' }),
      atMost('commute', 'Avg Commute', m.commuteTrips >= 30 ? m.avgCommuteMin : 99, 14, { suffix: 'm' }),
      atLeast('trips', 'Daily Commuters', m.commuteTrips, 30),
      atMost('smog', 'Avg Smog', m.avgSmog, 20),
      atLeast('pop', 'Population', m.chosen.population, 400),
      flag('pricing', 'Congestion Pricing on', anyCongestionPricing(m.ctx, m.chosen.id), { bonus: true }),
    ],
  },
  historic_old_town: {
    id: 'historic_old_town',
    title: 'Historic Old-Town Preservation',
    preset: 'archipelago_realms',
    seed: 8850,
    durationYears: 16,
    summary: 'You inherit a landmark Old Town. Keep 90%+ of its Historic buildings standing (below 70% you lose), draw 40+ visitors and grow to Pop 130+. Bonus: adopt a Historic Preservation Charter.',
    startingGoldBonus: 330,
    setup: (ctx, chosen, sc) => {
      const at = homeSpot(chosen, 5, 5);
      const seeded = seedTown(ctx, chosen.id, {
        cx: at.x,
        cy: at.y,
        half: 5,
        kinds: ['house', 'apartment', 'tavern', 'emporium'],
        level: 1,
        historic: true,
        salt: 31,
      });
      chosen.residents = Math.max(chosen.residents ?? 0, Math.min(70, Math.round(seeded.housing * 0.25)));
      sc.baseline = {
        ...(sc.baseline ?? {}),
        historic: Math.max(1, seeded.historicLots),
        oldTownX: at.x,
        oldTownY: at.y,
        oldTownHalf: 5,
      };
    },
    objectives: (m) => {
      const base = Math.max(1, m.baseline.historic ?? 1);
      const keptPct = Math.round((m.historicTiles / base) * 100);
      return [
        atLeast('kept', 'Historic Buildings Kept', keptPct, 90, { suffix: '%' }),
        atLeast('visitors', 'Heritage Visitors', m.visitors, 40),
        atLeast('pop', 'Population', m.chosen.population, 130),
        flag('charter', 'Preservation Charter adopted', anyHistoricCharter(m.ctx, m.chosen.id), { bonus: true }),
      ];
    },
    failIf: (m) => {
      const base = Math.max(1, m.baseline.historic ?? 1);
      return m.historicTiles / base < 0.7 ? 'Too much of the Old Town was demolished.' : null;
    },
  },
  megacity_blackout: {
    id: 'megacity_blackout',
    title: 'Megacity Blackout Rescue',
    preset: 'twin_continents',
    seed: 1999,
    durationYears: 12,
    summary: 'A dense metropolis is dark: no power plants, grid down. Restore power to 90%+ of buildings, keep Health ≥ 60 and hold 90% of your people, and keep it that way for 2 years.',
    startingGoldBonus: 420,
    sustainYears: 2,
    setup: (ctx, chosen, sc) => {
      const at = homeSpot(chosen, 7, 0);
      const seeded = seedTown(ctx, chosen.id, {
        cx: at.x,
        cy: at.y,
        half: 9,
        kinds: ['apartment', 'office_tower', 'emporium', 'house', 'apartment'],
        level: 3,
        unpowered: true,
        salt: 41,
      });
      // A dense metropolis sized to sit just under the unpowered housing cap so tick-0 blackout doesn't trigger instant eviction.
      chosen.residents = Math.max(chosen.residents ?? 0, Math.round(seeded.housing * 0.72));
      sc.baseline = { ...(sc.baseline ?? {}), pop: Math.max(1, Math.floor(chosen.residents)) };
    },
    objectives: (m) => {
      const basePop = m.baseline.pop ?? 0;
      const hold = basePop > 0 ? Math.round((m.chosen.population / basePop) * 100) : 100;
      return [
        atLeast('power', 'Buildings Powered', m.poweredPct, 90, { suffix: '%' }),
        atLeast('health', 'Citizen Health', m.chosen.health, 60, { suffix: '%' }),
        atLeast('people', 'Population Held', hold, 90, { suffix: '%' }),
      ];
    },
  },
  island_space_race: {
    id: 'island_space_race',
    title: 'Island Space Race',
    preset: 'archipelago_realms',
    seed: 7777,
    durationYears: 18,
    summary: 'Out-build the other island realms to orbit: reach Age III, raise the Astral Spaceport, earn 200 Knowledge, hold 500🪙 and grow to Pop 80+.',
    startingGoldBonus: 360,
    objectives: (m) => [
      atLeast('era', 'Age', m.chosen.era, 3, { targetLabel: 'III' }),
      atLeast('spaceport', 'Astral Spaceport', m.spaceports, 1),
      atLeast('knowledge', 'Knowledge', m.chosen.knowledge, 200),
      atLeast('treasury', 'Treasury Reserve', m.chosen.gold, 500, { suffix: '🪙' }),
      atLeast('pop', 'Population', m.chosen.population, 80),
    ],
  },
  canal_venice_zero_car: {
    id: 'canal_venice_zero_car',
    title: 'Zero-Car Canal Venice',
    preset: 'atoll_lagoon',
    seed: 4417,
    durationYears: 15,
    summary:
      'An old canal town with 12 warehouses and 24 Historic buildings. Keep the Historic buildings, dig the canal network out to 60+ tiles, and move 90%+ of trips to transit, foot and bike. Grow to Pop 600+ with Smog 15 or less. Bonus: turn 4 warehouses into lofts, galleries or markets. Tip: the town starts with no power, and Auto-Build answers that with coal plants and smog, so build wind turbines yourself.',
    startingGoldBonus: 380,
    setup: (ctx, chosen, sc) => {
      const cap = chosen.capital ?? { x: MAP_SIZE >> 1, y: MAP_SIZE >> 1 };
      const half = 7;
      const cy = Math.max(14 + half, Math.min(MAP_SIZE - 15 - half, cap.y - 10));
      // Hug the nearest waterway so the canals can be dug out to it; fall back to the capital's side of the map.
      const shore = findShoreAlongRow(ctx, cy, cap.x, 30);
      const cx = Math.max(
        14 + half,
        Math.min(MAP_SIZE - 15 - half, shore ? shore.x - shore.dir * (2 + half) : cap.x + 6)
      );
      const seeded = seedCanalTown(ctx, chosen.id, {
        cx,
        cy,
        half,
        kinds: ['house', 'house', 'apartment', 'tavern', 'emporium'],
        canalRows: [-4, 4],
        warehouses: 12,
        historicLots: 24,
        historicWarehouses: 3,
        outlet: shore ? (shore.dir === 1 ? 1 : -1) : undefined,
        level: 1,
        salt: 51,
      });
      chosen.residents = Math.max(chosen.residents ?? 0, Math.min(240, Math.round(seeded.housing * 0.3)));
      // Digging canals takes stone and timber: a starter stock so the player can reach the canal goal.
      chosen.stone += 400;
      chosen.wood += 160;
      sc.baseline = {
        ...(sc.baseline ?? {}),
        historic: Math.max(1, seeded.historicLots),
        warehouses: seeded.warehouses,
        canals: seeded.canals,
        // The Historic goal counts only inside the old town, so stamping Historic on lots elsewhere does not help.
        oldTownX: cx,
        oldTownY: cy,
        oldTownHalf: half,
      };
    },
    objectives: (m) => [
      // With almost no commuters the shares are meaningless (an empty city is "100% green"), so count them once there are trips.
      atLeast('green', 'Transit + Walk/Bike Share', m.commuteTrips >= 30 ? m.transitShare + m.activeShare : 0, 90, { suffix: '%' }),
      atLeast('canals', 'Canal Tiles', m.canalTiles, 60),
      atLeast('historic', 'Historic Tiles Kept', m.historicTiles, 20),
      atLeast('pop', 'Population', m.chosen.population, 600),
      atMost('smog', 'Avg Smog', m.avgSmog, 15),
      atLeast('adapted', 'Warehouses Converted', m.adaptedBuildings, 4, { bonus: true }),
    ],
  },
  delta_renewable_megaport: {
    id: 'delta_renewable_megaport',
    title: '100% Renewable Delta Megaport',
    preset: 'river_delta',
    seed: 5521,
    durationYears: 18,
    summary:
      'A river town runs its port on a coal plant. Replace it with clean power and no fossil or nuclear plants, keep 95%+ of buildings powered, build 2+ battery yards for the night and winter, grow the port to 80 goods a tick and reach Pop 1,500. Hold it for 2 years. Bonus: 2 offshore wind farms and a heliostat tower. Tip: Auto-Build rebuilds a coal plant whenever power runs short, so build the clean plants first and switch Auto-Build off before you pull the coal plant down.',
    startingGoldBonus: 450,
    sustainYears: 2,
    setup: (ctx, chosen, sc) => {
      // Late-game scenario: offshore wind, heliostat towers and battery yards are Age III buildings.
      chosen.era = Math.max(chosen.era, 3) as typeof chosen.era;
      const cap = chosen.capital ?? { x: MAP_SIZE >> 1, y: MAP_SIZE >> 1 };
      const half = 6;
      const cy = Math.max(14 + half, Math.min(MAP_SIZE - 15 - half, cap.y - 8));
      const shore = findShoreAlongRow(ctx, cy, cap.x, 40);
      const cx = Math.max(
        14 + half + 1,
        Math.min(MAP_SIZE - 16 - half, shore ? shore.x - shore.dir * (3 + half) : cap.x)
      );
      clearWildRuins(ctx, cx, cy, half);
      const seeded = seedTown(ctx, chosen.id, {
        cx,
        cy,
        half,
        kinds: ['house', 'apartment', 'apartment', 'emporium', 'tavern'],
        level: 2,
        salt: 61,
      });
      const site = shore ? seedFossilPortSite(ctx, chosen.id, { cx, cy, half }, shore) : null;
      chosen.residents = Math.max(chosen.residents ?? 0, Math.min(700, Math.round(seeded.housing * 0.3)));
      // Timber and stone for the first clean plants, battery yards and quay extensions.
      chosen.stone += 400;
      chosen.wood += 160;
      sc.baseline = {
        ...(sc.baseline ?? {}),
        fossilPlantsAtStart: site?.plant ? 1 : 0,
        portAtStart: site?.quay ? 1 : 0,
        townX: cx,
        townY: cy,
      };
    },
    objectives: (m) => [
      atMost('fossil', 'Fossil & Nuclear Plants', m.fossilPlants, 0),
      atLeast('power', 'Buildings Powered', m.poweredPct, 95, { suffix: '%' }),
      atLeast('port', 'Port Throughput', m.portTeu, MEGAPORT_THROUGHPUT_TARGET, { suffix: ' goods/t' }),
      atLeast('pop', 'Population', m.chosen.population, 1500),
      atLeast('storage', 'Battery Yards', m.storageYards, 2),
      atLeast('offshore', 'Offshore Wind Farms', m.offshoreWind, 2, { bonus: true }),
      atLeast('heliostat', 'Heliostat Towers', m.heliostats, 1, { bonus: true }),
    ],
  },
  seismic_faultline: {
    id: 'seismic_faultline',
    title: 'Seismic Faultline',
    preset: 'canyon_gorge',
    seed: 7109,
    durationYears: 10,
    summary:
      'Your valley city sits atop an active fault line. Enact the Seismic Building Code, weather incoming earthquakes, keep Citizen Health at 70%+, and grow to 700 residents.',
    startingGoldBonus: 300,
    setup: (ctx, chosen, sc) => {
      chosen.era = Math.max(chosen.era, 2) as typeof chosen.era;
      const cap = chosen.capital ?? { x: MAP_SIZE >> 1, y: MAP_SIZE >> 1 };
      const half = 5;
      clearWildRuins(ctx, cap.x, cap.y, half);
      const seeded = seedTown(ctx, chosen.id, {
        cx: cap.x,
        cy: cap.y,
        half,
        kinds: ['house', 'townhouse', 'apartment', 'market', 'workshop'],
        level: 2,
        salt: 73,
      });
      chosen.residents = Math.max(chosen.residents ?? 0, Math.min(420, Math.round(seeded.housing * 0.45)));
      chosen.earthquakesSurvived = 0;
      chosen.stone += 140;
      chosen.wood += 120;
      sc.baseline = { ...(sc.baseline ?? {}), townX: cap.x, townY: cap.y };
    },
    objectives: (m) => [
      atLeast('pop', 'Population', m.chosen.population, 700),
      flag('seismic_code', 'Seismic Building Code Enacted', m.seismicCodeActive),
      atLeast('quakes', 'Earthquakes Survived', m.earthquakesSurvived, 1),
      atLeast('health', 'Citizen Health', m.chosen.health, 70, { suffix: '%' }),
    ],
  },
  affordability_crisis: {
    id: 'affordability_crisis',
    title: 'Affordability Crisis',
    preset: 'coastal_highlands',
    seed: 8423,
    durationYears: 8,
    summary:
      'Sky-high land values and steep taxes have priced out dozens of residents. Build at least 1 Homeless Shelter, ease rent pressure (lower taxes or turn on Inclusionary Zoning), cut homelessness below 2%, keep Happiness 70+, and reach 500 residents.',
    startingGoldBonus: 260,
    setup: (ctx, chosen, sc) => {
      chosen.era = Math.max(chosen.era, 2) as typeof chosen.era;
      const cap = chosen.capital ?? { x: MAP_SIZE >> 1, y: MAP_SIZE >> 1 };
      const half = 5;
      clearWildRuins(ctx, cap.x, cap.y, half);
      const seeded = seedTown(ctx, chosen.id, {
        cx: cap.x,
        cy: cap.y,
        half,
        kinds: ['house', 'townhouse', 'villa', 'market', 'office_tower'],
        level: 2,
        salt: 89,
      });
      for (let dy = -half; dy <= half; dy++) {
        for (let dx = -half; dx <= half; dx++) {
          const t = ctx.tiles[cap.y + dy]?.[cap.x + dx];
          if (t && t.ownerCivId === chosen.id) {
            t.landValue = Math.max(t.landValue ?? 45, 76);
          }
        }
      }
      chosen.residents = Math.max(chosen.residents ?? 0, Math.min(340, Math.round(seeded.housing * 0.5)));
      chosen.taxRate = Math.max(chosen.taxRate, 13);
      chosen.homelessCount = 55;
      chosen.stone += 120;
      chosen.wood += 120;
      sc.baseline = { ...(sc.baseline ?? {}), townX: cap.x, townY: cap.y };
    },
    objectives: (m) => [
      atLeast('pop', 'Population', m.chosen.population, 500),
      atMost('homeless', 'Homelessness Rate', m.homelessnessRatePct, 2, { suffix: '%' }),
      atLeast('shelter', 'Homeless Shelters', m.homelessShelters, 1),
      atLeast('happiness', 'Happiness', m.happiness, 70),
    ],
  },
  alpine_ski_boom: {
    id: 'alpine_ski_boom',
    title: 'Alpine Ski Boom',
    preset: 'living_pantheon',
    seed: 6341,
    durationYears: 14,
    summary:
      'Carve an alpine destination out of the high ridge: build ≥1 Ski Resort, ≥2 Gondola Stations, draw ≥80 Visitors, and reach Pop 120+. Bonus: add a Thermal Spa or Hilltop Observatory.',
    startingGoldBonus: 360,
    setup: (ctx, chosen) => {
      chosen.era = Math.max(chosen.era, 2) as typeof chosen.era;
      const at = homeSpot(chosen, 7, -6);
      // Sculpt a flat elevation-2 alpine shelf beside the capital so Ski Resorts & Gondolas have a scenic ridge.
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const t = ctx.tiles[at.y + dy]?.[at.x + dx];
          if (t && t.structure === 'none') {
            t.elevation = 2;
            t.terrain = 'hill';
            t.zone = 'none';
            t.zoneDensity = 1;
            t.lavaAge = 0;
          }
        }
      }
      const town = homeSpot(chosen, 2, 4);
      clearWildRuins(ctx, town.x, town.y, 4);
      const seeded = seedTown(ctx, chosen.id, {
        cx: town.x,
        cy: town.y,
        half: 4,
        kinds: ['house', 'townhouse', 'tavern', 'market'],
        level: 2,
        salt: 93,
      });
      chosen.residents = Math.max(chosen.residents ?? 0, Math.min(75, Math.round(seeded.housing * 0.3)));
      chosen.stone += 180;
      chosen.wood += 180;
    },
    objectives: (m) => [
      atLeast('ski_resort', 'Ski Resorts', m.skiResorts, 1),
      atLeast('gondola', 'Gondola Stations', m.gondolaStations, 2),
      atLeast('visitors', 'Alpine Visitors', m.visitors, 80),
      atLeast('pop', 'Population', m.chosen.population, 120),
      flag('alpine_bonus', 'Thermal Spa or Observatory', m.thermalSpas + m.observatories >= 1, { bonus: true }),
    ],
  },
  zero_car_transit_city: {
    id: 'zero_car_transit_city',
    title: 'Zero-Car Transit City',
    preset: 'canyon_gorge',
    seed: 3917,
    durationYears: 16,
    summary:
      'Transform a bustling valley city into a zero-car clean metropolis: ≥80% Transit + Walk/Bike share, Avg Commute ≤ 12m, 0 Fossil/Nuclear plants, Avg Smog ≤ 14, and Pop 650+. Bonus: build a Vertical Farm and Fusion Reactor.',
    startingGoldBonus: 420,
    setup: (ctx, chosen) => {
      chosen.era = Math.max(chosen.era, 3) as typeof chosen.era;
      const at = homeSpot(chosen, 6, 0);
      clearWildRuins(ctx, at.x, at.y, 6);
      const seeded = seedTown(ctx, chosen.id, {
        cx: at.x,
        cy: at.y,
        half: 6,
        kinds: ['house', 'apartment', 'apartment', 'emporium', 'tavern'],
        level: 2,
        salt: 97,
      });
      chosen.residents = Math.max(chosen.residents ?? 0, Math.min(340, Math.round(seeded.housing * 0.35)));
      chosen.stone += 280;
      chosen.wood += 220;
    },
    objectives: (m) => [
      atLeast('green', 'Transit + Walk/Bike Share', m.commuteTrips >= 30 ? m.transitShare + m.activeShare : 0, 80, { suffix: '%' }),
      atMost('commute', 'Avg Commute', m.commuteTrips >= 30 ? m.avgCommuteMin : 99, 12, { suffix: 'm' }),
      atMost('fossil', 'Fossil & Nuclear Plants', m.fossilPlants, 0),
      atMost('smog', 'Avg Smog', m.avgSmog, 14),
      atLeast('pop', 'Population', m.chosen.population, 650),
      flag('clean_bonus', 'Vertical Farm & Fusion Reactor', m.verticalFarms >= 1 && m.fusionReactors >= 1, { bonus: true }),
    ],
  },
  storm_surge_survival: {
    id: 'storm_surge_survival',
    title: 'Storm-Surge Survival',
    preset: 'coastal_highlands',
    seed: 9413,
    durationYears: 12,
    sustainYears: 2,
    summary:
      'King Tides (+65 cm) threaten your low-lying coast. Build ≥2 Tidal Surge Barriers, ≥1 Desalination Plant, and ≥1 Emergency Ops Center, hold Citizen Health ≥ 75% and Pop 550+ for 2 years. Bonus: shield 90%+ of coastal lowlands.',
    startingGoldBonus: 420,
    setup: (ctx, chosen) => {
      chosen.era = Math.max(chosen.era, 3) as typeof chosen.era;
      ctx.seaLevelCm = STORM_SURGE_SCENARIO_SEA_CM;
      const at = homeSpot(chosen, 5, 0);
      clearWildRuins(ctx, at.x, at.y, 5);
      const seeded = seedTown(ctx, chosen.id, {
        cx: at.x,
        cy: at.y,
        half: 5,
        kinds: ['house', 'townhouse', 'apartment', 'market', 'tavern'],
        level: 2,
        salt: 101,
      });
      chosen.residents = Math.max(chosen.residents ?? 0, Math.min(360, Math.round(seeded.housing * 0.45)));
      chosen.stone += 300;
      chosen.wood += 200;
    },
    objectives: (m) => [
      atLeast('barriers', 'Tidal Surge Barriers', m.tidalSurgeBarriers, 2),
      atLeast('desal', 'Desalination Plants', m.desalinationPlants, 1),
      atLeast('eoc', 'Emergency Ops Centers', m.emergencyOpsCenters, 1),
      atLeast('health', 'Citizen Health', m.chosen.health, 75, { suffix: '%' }),
      atLeast('pop', 'Population', m.chosen.population, 550),
      atLeast('shield', 'Coastal Lowlands Shielded', m.coastalShieldedPct, 90, { suffix: '%', bonus: true }),
    ],
  },
};

export const SCENARIO_ORDER: readonly ScenarioId[] = [
  'gridlock_bay',
  'twin_peaks_pass',
  'archipelago_logistics',
  'caldera_recovery',
  'worlds_fair_boom',
  'zero_car_utopia',
  'historic_old_town',
  'megacity_blackout',
  'island_space_race',
  'canal_venice_zero_car',
  'delta_renewable_megaport',
  'seismic_faultline',
  'affordability_crisis',
  'alpine_ski_boom',
  'zero_car_transit_city',
  'storm_surge_survival',
];

const NO_FOSSIL_SCENARIOS: ReadonlySet<ScenarioId> = new Set([
  'delta_renewable_megaport',
  'canal_venice_zero_car',
  'zero_car_transit_city',
]);

/**
 * True when Auto-Build must stay fossil-free for this civ (e.g. clean-tech challenges like
 * `delta_renewable_megaport` and `canal_venice_zero_car`, or when the scenario explicitly forbids fossil plants).
 */
export function isNoFossilAutoBuildActive(
  ctx: Pick<WorldContext, 'activeScenario'>,
  civ: Pick<Civilization, 'id'>,
  chosenCivId?: number
): boolean {
  if (chosenCivId !== undefined && civ.id !== chosenCivId) return false;
  const sc = ctx.activeScenario;
  if (!sc) return false;
  if (NO_FOSSIL_SCENARIOS.has(sc.id)) return true;
  return sc.objectives.some((o) => o.id === 'fossil');
}

export function initScenarioOnWorld(ctx: WorldContext, scenarioId: ScenarioId): ActiveScenarioState {
  const def = SCENARIO_DEFS[scenarioId];
  const chosen = ctx.getCiv(ctx.chosenCivId);
  if (chosen) {
    chosen.gold += def.startingGoldBonus;
    chosen.era = Math.max(chosen.era, 2) as typeof chosen.era;
  }

  const state: ActiveScenarioState = {
    id: scenarioId,
    title: def.title,
    startYear: ctx.paceYear,
    deadlineYear: ctx.paceYear + def.durationYears,
    completed: false,
    failed: false,
    objectives: [],
  };
  if (chosen) def.setup?.(ctx, chosen, state);
  ctx.activeScenario = state;
  evaluateScenarioProgress(ctx);
  ctx.addChronicle(
    `Scenario Started: ${def.title} (time limit ${scenarioDurationLabel(def)}).`,
    'info',
    chosen?.capital ?? undefined
  );
  return state;
}

/** Reads the shared numbers every scenario's objectives draw on (one pass over the map). */
export function computeScenarioMetrics(ctx: WorldContext, sc: ActiveScenarioState, chosen: Civilization): ScenarioMetrics {
  const stats = chosen.commuteStats ?? ctx.commuteStatsByCiv?.get(chosen.id);
  const civLines = ctx.transitLines.filter((l) => l.civId === chosen.id);
  const ms = stats?.modeSplitPct;
  const transitShare = massTransitModeSharePct(ms);

  let tunnelOrBridgeCount = 0;
  const seenLinkGroups = new Set<string>();
  const visitedUnGrouped = new Set<number>();
  const h = ctx.tiles.length;
  const w = ctx.tiles[0]?.length ?? 0;
  const isSpanTile = (t: typeof ctx.tiles[0][0] | undefined): boolean =>
    Boolean(
      t &&
        t.ownerCivId === chosen.id &&
        (t.tunnelTube || t.structure === 'bridge' || t.elevatedDeck?.kind === 'highway')
    );

  let smogSum = 0;
  let landCnt = 0;
  let historicTiles = 0;
  let lots = 0;
  let poweredLots = 0;
  let spaceports = 0;
  let fossilPlants = 0;
  let canalTiles = 0;
  let adaptedBuildings = 0;
  let storageYards = 0;
  let offshoreWind = 0;
  let heliostats = 0;
  let homelessShelters = 0;
  let skiResorts = 0;
  let gondolaStations = 0;
  let thermalSpas = 0;
  let observatories = 0;
  let verticalFarms = 0;
  let fusionReactors = 0;
  let tidalSurgeBarriers = 0;
  let desalinationPlants = 0;
  let emergencyOpsCenters = 0;
  const generators: Tile[] = [];
  const ports: Tile[] = [];
  const otX = sc.baseline?.oldTownX;
  const otY = sc.baseline?.oldTownY;
  const otH = sc.baseline?.oldTownHalf;
  const hasOldTownBox = otX !== undefined && otY !== undefined && otH !== undefined;
  for (let y = 0; y < h; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < w; x++) {
      const t = row[x];
      if (t.ownerCivId === chosen.id) {
        if (isSpanTile(t)) {
          if (t.tunnelTube) {
            const key = `tun:${t.tunnelTube.groupId}`;
            if (!seenLinkGroups.has(key)) {
              seenLinkGroups.add(key);
              tunnelOrBridgeCount++;
            }
          } else if (t.bridgeGroupId !== undefined) {
            const key = `brg:${t.bridgeGroupId}`;
            if (!seenLinkGroups.has(key)) {
              seenLinkGroups.add(key);
              tunnelOrBridgeCount++;
            }
          } else {
            const idx = y * w + x;
            if (!visitedUnGrouped.has(idx)) {
              tunnelOrBridgeCount++;
              const q = [idx];
              visitedUnGrouped.add(idx);
              while (q.length > 0) {
                const cur = q.pop()!;
                const cx = cur % w;
                const cy = (cur / w) | 0;
                for (const [dx, dy] of [
                  [1, 0],
                  [-1, 0],
                  [0, 1],
                  [0, -1],
                ]) {
                  const nx = cx + dx;
                  const ny = cy + dy;
                  if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                  const nIdx = ny * w + nx;
                  if (visitedUnGrouped.has(nIdx)) continue;
                  const nt = ctx.tiles[ny][nx];
                  if (isSpanTile(nt) && !nt.tunnelTube && nt.bridgeGroupId === undefined) {
                    visitedUnGrouped.add(nIdx);
                    q.push(nIdx);
                  }
                }
              }
            }
          }
        }
        if (t.elevation > 0) {
          landCnt++;
          smogSum += t.pollution ?? 0;
        }
        if (t.historic && (!hasOldTownBox || (Math.abs(x - otX) <= otH && Math.abs(y - otY) <= otH))) {
          historicTiles++;
        }
        if (t.structure === 'spaceport' && (!t.multiTileOrigin || (t.multiTileOrigin.x === x && t.multiTileOrigin.y === y))) {
          spaceports++;
        }
        if (t.zone !== 'none' && t.structure !== 'none' && t.structure !== 'road' && t.buildProgress >= 100) {
          lots++;
          if (t.powered) poweredLots++;
        }
        // Clean-tech challenge counts (one per lot: only a multi-tile lot's primary tile counts).
        if (t.structure === 'canal') canalTiles++;
        if (t.adaptedFrom !== undefined && isMultiTilePrimary(t)) adaptedBuildings++;
        if (t.structure !== 'none' && isMultiTilePrimary(t)) {
          const st = t.structure;
          if (FOSSIL_PLANT_TYPES.has(st)) fossilPlants++;
          if (st === 'battery_park' && t.buildProgress >= 100) storageYards++;
          else if (st === 'offshore_wind' && t.buildProgress >= 100) offshoreWind++;
          else if (st === 'heliostat_tower' && t.buildProgress >= 100) heliostats++;
          else if (st === 'homeless_shelter' && t.buildProgress >= 100) homelessShelters++;
          else if (st === 'ski_resort' && t.buildProgress >= 100) skiResorts++;
          else if (st === 'gondola_station' && t.buildProgress >= 100) gondolaStations++;
          else if (st === 'thermal_spa' && t.buildProgress >= 100) thermalSpas++;
          else if (st === 'hilltop_observatory' && t.buildProgress >= 100) observatories++;
          else if (st === 'vertical_farm' && t.buildProgress >= 100) verticalFarms++;
          else if (st === 'fusion_reactor' && t.buildProgress >= 100) fusionReactors++;
          else if (st === 'tidal_surge_barrier' && t.buildProgress >= 100) tidalSurgeBarriers++;
          else if (st === 'desalination_plant' && t.buildProgress >= 100) desalinationPlants++;
          else if (st === 'emergency_ops_center' && t.buildProgress >= 100) emergencyOpsCenters++;
          if ((FOSSIL_PLANT_TYPES.has(st) || RENEWABLE_SOURCE_TYPES.has(st)) && t.buildProgress >= 80) generators.push(t);
          if (isSeaportStructure(st)) ports.push(t);
        }
      }
    }
  }
  const avgSmog = landCnt > 0 ? Math.round(smogSum / landCnt) : 0;

  // Generation mix: the same per-source output the power ledger uses (gas plants burn in site order, hence the rank).
  let renewableMw = 0;
  let firmMw = 0;
  let gasRank = 0;
  for (const g of generators) {
    const mw = powerSourceCapacityMw(ctx, chosen, g, g.structure === 'gas_plant' ? gasRank++ : 0);
    if (RENEWABLE_SOURCE_TYPES.has(g.structure)) renewableMw += mw;
    else firmMw += mw;
  }
  const generatedMw = renewableMw + firmMw;

  const seaRep = ctx.seaLevelReport;
  const chosenSea = seaRep?.byCiv?.[chosen.id];
  const seaShielded = chosenSea?.shieldedCoastalTiles ?? seaRep?.shieldedCoastalTiles ?? 0;
  const seaVuln = chosenSea?.vulnerableCoastalTiles ?? seaRep?.vulnerableCoastalTiles ?? 0;
  const seaTotal = seaShielded + seaVuln;
  const coastalShieldedPct = seaTotal > 0 ? Math.round((seaShielded / seaTotal) * 100) : 100;
  const walk = ms ? (ms.walk ?? 0) + (ms.bike ?? 0) : 0;
  return {
    ctx,
    sc,
    chosen,
    stats,
    civLines,
    transitShare,
    activeShare: walk,
    avgCommuteMin: stats?.avgCommuteMin ?? 16,
    commuteTrips: stats?.totalDailyTrips ?? 0,
    tunnelOrBridgeCount,
    avgSmog,
    historicTiles,
    poweredPct: lots > 0 ? Math.round((poweredLots / lots) * 100) : 100,
    visitors: chosen.tourism?.visitorsTotal ?? 0,
    spaceports,
    renewablePct: generatedMw > 0 ? Math.round((renewableMw / generatedMw) * 100) : 0,
    fossilPlants,
    canalTiles,
    adaptedBuildings,
    storageYards,
    offshoreWind,
    heliostats,
    portTeu: portThroughput(ctx.tiles, chosen.id, ports),
    earthquakesSurvived: chosen.earthquakesSurvived ?? 0,
    seismicCodeActive: Boolean(chosen.ordinances.seismic_code),
    homelessnessRatePct:
      chosen.homelessnessReport?.homelessnessRatePct ??
      (chosen.population > 0 ? Math.round(((chosen.homelessCount ?? 0) / chosen.population) * 1000) / 10 : 0),
    homelessShelters,
    happiness: getCachedHappiness(ctx, chosen.id)?.score ?? 70,
    skiResorts,
    gondolaStations,
    thermalSpas,
    observatories,
    verticalFarms,
    fusionReactors,
    tidalSurgeBarriers,
    desalinationPlants,
    emergencyOpsCenters,
    coastalShieldedPct,
    baseline: sc.baseline ?? {},
  };
}

const MEDALS = ['bronze', 'silver', 'gold'] as const;

export function evaluateScenarioProgress(ctx: WorldContext): ActiveScenarioState | null {
  const sc = ctx.activeScenario;
  if (!sc || sc.completed || sc.failed) return sc ?? null;
  const chosen = ctx.getCiv(ctx.chosenCivId);
  if (!chosen) return sc;
  const def = SCENARIO_DEFS[sc.id];
  if (!def) return sc;

  // Capture the population the scenario began with, for goals phrased as "hold X% of your people".
  if (sc.baseline === undefined || sc.baseline.pop === undefined) {
    sc.baseline = { ...(sc.baseline ?? {}), pop: Math.max(1, chosen.population) };
  }
  const m = computeScenarioMetrics(ctx, sc, chosen);
  const objs = def.objectives(m);
  sc.objectives = objs;

  const required = objs.filter((o) => !o.bonus);
  const allRequiredMet = required.every((o) => o.met);
  const lossReason = def.failIf?.(m) ?? null;

  // Sustain rule: the required goals must hold for N full pace years (in ticks when available, with year fallback for old saves/tests).
  let won = allRequiredMet;
  if (def.sustainYears !== undefined) {
    if (allRequiredMet) {
      sc.sustainSinceYear ??= ctx.paceYear;
      sc.sustainSinceTick ??= ctx.totalTicks;
      const needTicks = def.sustainYears * Math.max(1, ctx.paceYearTicks ?? 12);
      const tickHeld = ctx.totalTicks - sc.sustainSinceTick >= needTicks;
      const yearHeld = ctx.paceYear - sc.sustainSinceYear >= def.sustainYears;
      won = tickHeld || (ctx.totalTicks === sc.sustainSinceTick && yearHeld);
    } else {
      sc.sustainSinceYear = undefined;
      sc.sustainSinceTick = undefined;
      won = false;
    }
  }

  if (lossReason) {
    sc.failed = true;
    sc.failReason = lossReason;
    ctx.noteYearEvent?.('scenario', `Scenario lost: ${sc.title}`);
    ctx.addChronicle(`💥 Scenario lost: ${lossReason} (${sc.title}).`, 'urgent', chosen.capital ?? undefined);
  } else if (won) {
    sc.completed = true;
    const yearsLeft = sc.deadlineYear - ctx.paceYear;
    let tier = yearsLeft >= 5 ? 2 : yearsLeft >= 2 ? 1 : 0;
    tier = Math.min(2, tier + objs.filter((o) => o.bonus && o.met).length);
    sc.medal = MEDALS[tier];
    ctx.noteYearEvent?.('scenario', `Scenario won: ${sc.title} (${sc.medal})`);
    ctx.addChronicle(
      `🏆 Scenario Victory! "${sc.title}" completed with ${sc.medal.toUpperCase()} Medal!`,
      'good',
      chosen.capital ?? undefined
    );
  } else if (ctx.paceYear > sc.deadlineYear) {
    sc.failed = true;
    ctx.addChronicle(`⏱️ Scenario Deadline reached on "${sc.title}".`, 'warn', chosen.capital ?? undefined);
  }
  return sc;
}

/** A scenario's time limit as real time at 1x speed, e.g. "3 min 14 s" (scenario worlds run 12-tick pace years). */
export function scenarioDurationLabel(def: Pick<ScenarioDef, 'durationYears'>): string {
  return formatTicksAsRealTime(def.durationYears * SCENARIO_PACE_YEAR_TICKS);
}

/**
 * Ticks left before the scenario deadline passes. The deadline fails once the pace clock is past `deadlineYear`,
 * i.e. at the start of pace year `deadlineYear + 1`.
 */
export function scenarioTicksLeft(
  ctx: Pick<WorldContext, 'paceYear' | 'paceMonth' | 'paceMonthTick' | 'paceYearTicks'>,
  sc: Pick<ActiveScenarioState, 'deadlineYear'>
): number {
  return ticksUntilPaceYear(ctx, sc.deadlineYear + 1);
}

/** HUD / news wording for the time left: "2 min 40 s left". */
export function scenarioTimeLeftLabel(
  ctx: Pick<WorldContext, 'paceYear' | 'paceMonth' | 'paceMonthTick' | 'paceYearTicks'>,
  sc: Pick<ActiveScenarioState, 'deadlineYear'>
): string {
  return `${formatTicksAsRealTime(scenarioTicksLeft(ctx, sc))} left`;
}
