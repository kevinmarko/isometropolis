/**
 * Cross-save Player Achievements (Trophy Room).
 *
 * Pure definitions, evaluation, and storage serialization so unit tests run in Node without a DOM.
 */
import type { Civilization, WorldContext } from '../types.ts';
import { getLatestCitySystemsReport, type CitySystemsReport } from './citySystems.ts';
import { MAX_ERA } from './constants.ts';
import { getCachedHappiness } from './happiness.ts';
import { massTransitModeSharePct } from './trafficSolver.ts';
import { powerSourceCapacityMw } from './utilities/power.ts';

export type AchievementCategory = 'growth' | 'civic' | 'resilience' | 'mastery';

export interface AchievementDef {
  id: string;
  title: string;
  icon: string;
  category: AchievementCategory;
  description: string;
  check(
    ctx: WorldContext,
    civ: Civilization,
    sys: CitySystemsReport | undefined,
    getTileSummary?: () => CivTileAchSummary
  ): boolean;
}

export interface AchievementUnlock {
  id: string;
  unlockedAtIso: string;
  cityName: string;
  paceYear: number;
}

export const ACHIEVEMENT_STORAGE_KEY = 'isometropolis_achievements_v1';

interface CivTileAchSummary {
  cemeteries: number;
  crematoria: number;
  wonders: number;
  renewableSharePct: number;
}

function scanCivTileAchSummary(ctx: WorldContext, civ: Civilization): CivTileAchSummary {
  let cemeteries = 0;
  let crematoria = 0;
  let wonders = 0;
  let renewMw = 0;
  let totalMw = 0;
  let gasRank = 0;
  const tiles = ctx.tiles;
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (t.ownerCivId !== civ.id || t.buildProgress < 100) continue;
      if (t.multiTileOrigin && (t.multiTileOrigin.x !== x || t.multiTileOrigin.y !== y)) continue;
      const st = t.structure;
      if (st === 'cemetery') cemeteries++;
      else if (st === 'crematorium') crematoria++;
      else if (
        st === 'wonder' ||
        st === 'solar_colossus' ||
        st === 'poseidon_harbor' ||
        st === 'titan_foundry' ||
        st === 'world_tree_sanctum'
      ) {
        wonders++;
      }
      const mw = powerSourceCapacityMw(ctx, civ, t, st === 'gas_plant' ? gasRank++ : 0);
      if (mw > 0) {
        totalMw += mw;
        if (
          st === 'wind_turbine' ||
          st === 'solar_farm' ||
          st === 'offshore_wind' ||
          st === 'heliostat_tower' ||
          st === 'flood_dam' ||
          st === 'hydro_dam' ||
          st === 'eco_arcology'
        ) {
          renewMw += mw;
        }
      }
    }
  }
  return {
    cemeteries,
    crematoria,
    wonders,
    renewableSharePct: totalMw > 0 ? Math.round((renewMw / totalMw) * 100) : 0,
  };
}

export const ACHIEVEMENT_DEFS: readonly AchievementDef[] = [
  {
    id: 'first_metropolis',
    title: 'First Metropolis',
    icon: '🏙️',
    category: 'growth',
    description: 'Grow your city to 1,000 residents.',
    check: (_ctx, civ) => civ.population >= 1000,
  },
  {
    id: 'megacity_mayor',
    title: 'Megacity Mayor',
    icon: '🌆',
    category: 'growth',
    description: 'Reach 5,000 residents in a single city.',
    check: (_ctx, civ) => civ.population >= 5000,
  },
  {
    id: 'space_age_dawn',
    title: 'Space Age Dawn',
    icon: '🚀',
    category: 'growth',
    description: 'Advance your civilization to Age III (Metropolis).',
    check: (_ctx, civ) => civ.era >= MAX_ERA,
  },
  {
    id: 'balanced_books',
    title: 'Balanced Books',
    icon: '🏦',
    category: 'civic',
    description: 'Hold an AAA credit rating with at least 5,000 Gold in the treasury.',
    check: (_ctx, civ) => civ.creditRating === 'AAA' && civ.gold >= 5000,
  },
  {
    id: 'green_skyline',
    title: 'Green Skyline',
    icon: '🌿',
    category: 'civic',
    description: 'With 400+ residents, generate at least 80% of your power from renewables.',
    check: (ctx, civ, _sys, getTileSummary) =>
      civ.population >= 400 && (getTileSummary ? getTileSummary() : scanCivTileAchSummary(ctx, civ)).renewableSharePct >= 80,
  },
  {
    id: 'transit_champion',
    title: 'Transit Champion',
    icon: '🚇',
    category: 'civic',
    description: 'With 400+ residents, move at least 40% of commuters by transit.',
    check: (_ctx, civ) => {
      if (civ.population < 400 || !civ.commuteStats?.modeSplitPct) return false;
      return massTransitModeSharePct(civ.commuteStats.modeSplitPct) >= 40;
    },
  },
  {
    id: 'peaceful_rest',
    title: 'Peaceful Rest',
    icon: '🕊️',
    category: 'civic',
    description: 'Operate both a Cemetery and a Crematorium with 95%+ deathcare coverage (pop 200+).',
    check: (ctx, civ, _sys, getTileSummary) => {
      if (civ.population < 200) return false;
      const rep = civ.deathcareReport;
      if (!rep || rep.coveragePct < 95) return false;
      const sum = getTileSummary ? getTileSummary() : scanCivTileAchSummary(ctx, civ);
      return sum.cemeteries >= 1 && sum.crematoria >= 1;
    },
  },
  {
    id: 'roof_over_every_head',
    title: 'Roof Over Every Head',
    icon: '🏠',
    category: 'civic',
    description: 'Keep homelessness at 0% in a city of 500+ with a Homeless Shelter or Inclusionary Zoning.',
    check: (_ctx, civ) => {
      if (civ.population < 500) return false;
      const rep = civ.homelessnessReport;
      if (!rep || rep.homelessCount > 0) return false;
      return rep.shelterCapacity > 0 || rep.inclusionaryCoveredPct > 0;
    },
  },
  {
    id: 'master_planner',
    title: 'Master Planner',
    icon: '🗺️',
    category: 'civic',
    description: 'Establish at least 3 distinct named districts in your city.',
    check: (ctx, civ) => ctx.districts.filter((d) => d.civId === civ.id).length >= 3,
  },
  {
    id: 'shake_it_off',
    title: 'Shake It Off',
    icon: '🏗️',
    category: 'resilience',
    description: 'Survive an earthquake while the Seismic Building Code ordinance is enacted.',
    check: (_ctx, civ) => (civ.earthquakesSurvived ?? 0) >= 1 && Boolean(civ.ordinances.seismic_code),
  },
  {
    id: 'weathering_the_storm',
    title: 'Weathering the Storm',
    icon: '⛈️',
    category: 'resilience',
    description: 'Recover from a telegraphed disaster with 70%+ Citizen Health.',
    check: (ctx, civ) => (ctx.lastDisasterEndTick ?? 0) > 0 && civ.health >= 70,
  },
  {
    id: 'clean_lights',
    title: 'Lights Never Flicker',
    icon: '⚡',
    category: 'resilience',
    description: 'With 500+ residents, reach 98% power and water coverage.',
    check: (_ctx, civ, sys) =>
      civ.population >= 500 && Boolean(sys?.powerStageActive && sys.waterStageActive) && (sys?.poweredPct ?? 0) >= 98 && (sys?.wateredPct ?? 0) >= 98,
  },
  {
    id: 'happy_metropolis',
    title: 'City of Smiles',
    icon: '😄',
    category: 'civic',
    description: 'Maintain 85+ Happiness in a city of 1,000+ residents.',
    check: (ctx, civ) => civ.population >= 1000 && (getCachedHappiness(ctx, civ.id)?.score ?? 0) >= 85,
  },
  {
    id: 'tourist_hotspot',
    title: 'World Destination',
    icon: '🧳',
    category: 'growth',
    description: 'Welcome 2,000+ annual visitors to your city.',
    check: (_ctx, civ, sys) => (sys?.tourism?.visitorsTotal ?? civ.tourism?.visitorsTotal ?? 0) >= 2000,
  },
  {
    id: 'world_wonder',
    title: 'Architect of Wonders',
    icon: '🏛️',
    category: 'mastery',
    description: 'Complete a Grand Wonder or Mega-Wonder monument.',
    check: (ctx, civ, _sys, getTileSummary) =>
      civ.wonderBuilt || (getTileSummary ? getTileSummary() : scanCivTileAchSummary(ctx, civ)).wonders >= 1,
  },
  {
    id: 'scenario_victor',
    title: 'Scenario Victor',
    icon: '🏆',
    category: 'mastery',
    description: 'Win any City Challenge Scenario.',
    check: (ctx) => Boolean(ctx.activeScenario?.completed && !ctx.activeScenario.failed),
  },
  {
    id: 'faultline_survivor',
    title: 'Faultline Survivor',
    icon: '🌋',
    category: 'mastery',
    description: 'Complete the Seismic Faultline challenge scenario.',
    check: (ctx) => Boolean(ctx.activeScenario?.id === 'seismic_faultline' && ctx.activeScenario.completed && !ctx.activeScenario.failed),
  },
  {
    id: 'fair_city_victor',
    title: 'Fair City Architect',
    icon: '🤝',
    category: 'mastery',
    description: 'Complete the Affordability Crisis challenge scenario.',
    check: (ctx) => Boolean(ctx.activeScenario?.id === 'affordability_crisis' && ctx.activeScenario.completed && !ctx.activeScenario.failed),
  },
];

export const ACHIEVEMENT_BY_ID: ReadonlyMap<string, AchievementDef> = new Map(
  ACHIEVEMENT_DEFS.map((a) => [a.id, a])
);

export function evaluateAchievements(
  ctx: WorldContext,
  unlocked: ReadonlyMap<string, AchievementUnlock>,
  nowIso: string = new Date().toISOString()
): AchievementUnlock[] {
  const civ = ctx.getCiv(ctx.chosenCivId);
  if (!civ || !civ.isAlive) return [];
  const sys = getLatestCitySystemsReport(ctx, civ.id);
  const paceYear = ctx.paceYear ?? 1;
  const newlyUnlocked: AchievementUnlock[] = [];
  let cachedTileSummary: CivTileAchSummary | null = null;
  const getTileSummary = (): CivTileAchSummary => (cachedTileSummary ??= scanCivTileAchSummary(ctx, civ));
  for (const def of ACHIEVEMENT_DEFS) {
    if (unlocked.has(def.id)) continue;
    let passed = false;
    try {
      passed = def.check(ctx, civ, sys, getTileSummary);
    } catch {
      passed = false;
    }
    if (passed) {
      newlyUnlocked.push({
        id: def.id,
        unlockedAtIso: nowIso,
        cityName: ctx.worldName || civ.name || 'City',
        paceYear,
      });
    }
  }
  return newlyUnlocked;
}

export function parseStoredAchievements(raw: string | null | undefined): Map<string, AchievementUnlock> {
  const out = new Map<string, AchievementUnlock>();
  if (!raw || typeof raw !== 'string') return out;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return out;
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const id = (item as Partial<AchievementUnlock>).id;
      if (typeof id !== 'string' || !ACHIEVEMENT_BY_ID.has(id)) continue;
      out.set(id, {
        id,
        unlockedAtIso: typeof item.unlockedAtIso === 'string' ? item.unlockedAtIso : '',
        cityName: typeof item.cityName === 'string' ? item.cityName : 'City',
        paceYear: typeof item.paceYear === 'number' && Number.isFinite(item.paceYear) ? item.paceYear : 1,
      });
    }
  } catch {
    return out;
  }
  return out;
}

export function serializeStoredAchievements(unlocked: ReadonlyMap<string, AchievementUnlock>): string {
  return JSON.stringify(Array.from(unlocked.values()));
}
