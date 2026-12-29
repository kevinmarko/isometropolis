/**
 * Gradual, demand- and city-factor-driven building construction rules.
 *
 * Single source of truth shared by:
 *  - Simulation macro ticks (`civAi.ts`), placement (`engine.ts`), realtime builders (`units.ts`)
 *  - 3D static construction sites (`render3d/buildings/constructionSite3d.ts`)
 *  - 3D real-time construction animations (`render3d/dynamic/constructionAnim.ts`)
 *  - Tile Inspector UI (`ui/hud.ts`)
 *
 * Pure and deterministic: depends only on tick-level state (never `ctx.year` or `paceYear`).
 */
import type { Civilization, StructureType, Tile, WorldContext } from '../types.ts';
import {
  getMultiTileSize,
  getStructureDensityTier,
  getStructureZoneCategory,
  isMegaWonder,
  STRUCTURE_DEFS,
} from './constants.ts';
import { getLastCivDemand, getLastCivTone } from './desirability.ts';
import { getDeityModifiers } from './pantheon.ts';

export type ConstructionTier = 'small' | 'medium' | 'large';
export type ConstructionStage = 'excavation' | 'framing' | 'cladding' | 'finishing';

export type ConstructionSource =
  | 'zone_new'
  | 'zone_upgrade'
  | 'zone_replace'
  | 'player_single'
  | 'player_multi'
  | 'ai';

export interface ConstructionFactor {
  label: string;
  mult: number;
  kind: 'boost' | 'penalty' | 'halt';
  hint?: string;
}

export interface ConstructionRateInfo {
  tier: ConstructionTier;
  isMega: boolean;
  stage: ConstructionStage;
  stageLabel: string;
  baseGainPerTick: number;
  totalMult: number;
  gainPerTick: number;
  estTicksLeft: number;
  halted: boolean;
  factors: ConstructionFactor[];
}

/**
 * Infrastructure, terrain, fortification and open-ground types that place immediately at 100%
 * rather than rising through vertical building construction stages.
 */
const INSTANT_STRUCTURES = new Set<StructureType>([
  'none',
  'ruins',
  'road',
  'bridge',
  'rail_track',
  'rail_bridge',
  'pedestrian_street',
  'canal',
  'drawbridge',
  'quay',
  'roundabout',
  'toll_booth',
  'highway_ramp',
  'highway_interchange',
  'transit_portal',
  'wall',
  'gate',
  'sea_fort',
  'aqueduct',
  'substation',
  'bike_share_dock',
  'park',
  'campsite',
  'naturist_camp',
  'theme_plaza',
]);

/** Structures that are inherently tall towers, skyscrapers, mega-complexes, or major landmarks. */
const LARGE_STRUCTURES = new Set<StructureType>([
  'office_tower',
  'stock_exchange',
  'department_store',
  'karaoke_tower',
  'observation_tower',
  'mage_tower',
  'citadel',
  'university',
  'mayors_manor',
  'mayors_statue',
  'cathedral',
  'museum',
  'art_museum',
  'natural_history_museum',
  'opera_house',
  'botanical_dome',
  'stadium',
  'arena',
  'neon_casino',
  'cargo_seaport',
  'regional_airport',
  'international_airport',
  'cruise_terminal',
  'grand_hotel',
  'grand_central',
  'grand_central_hall',
  'transit_hub',
  'ferry_transit_hub',
  'spaceport',
  'nuclear_plant',
  'plasma_gasifier',
  'theme_park_gate',
  'roller_coaster',
  'ferris_wheel',
  'water_park',
  'beach_resort',
  'zoo',
  'wonder',
  'solar_colossus',
  'poseidon_harbor',
  'titan_foundry',
  'world_tree_sanctum',
  'sovereign_monument',
]);

/** Structures that are inherently mid-rise, civic, commercial-mid, or industrial buildings. */
const MEDIUM_STRUCTURES = new Set<StructureType>([
  'townhouse',
  'apartment',
  'emporium',
  'bank',
  'cocktail_bar',
  'rooftop_bar',
  'boutique_arcade',
  'nightclub',
  'cabaret_theater',
  'night_market',
  'jazz_club',
  'gay_bar',
  'showroom',
  'business_park',
  'data_center',
  'logistics_hub',
  'pharma_lab',
  'auto_plant',
  'food_plant',
  'cannery',
  'sawmill',
  'paper_mill',
  'ore_extractor',
  'grand_bakery',
  'printing_press_works',
  'mega_gigafactory',
  'cell_tower',
  'fiber_hub',
  'prison',
  'rehab_center',
  'early_warning_radar',
  'emergency_shelter',
  'brewery',
  'furniture_mill',
  'textile_plant',
  'electronics_plant',
  'factory',
  'warehouse',
  'forge',
  'granary',
  'school',
  'high_school',
  'town_hall',
  'library',
  'academy',
  'fire_station',
  'police_station',
  'courthouse',
  'hospital',
  'train_station',
  'metro_station',
  'transit_depot',
  'tour_bus_depot',
  'freight_depot',
  'parking_garage',
  'barracks',
  'amphitheater',
  'commemorative_plaza',
  'dock',
  'ferry_terminal',
  'airdock',
  'lighthouse',
  'service_plaza',
  'power_plant',
  'gas_plant',
  'water_treatment',
  'sewage_plant',
  'incinerator',
  'recycling_center',
  'campus_dorm',
  'science_hall',
  'student_union',
  'lecture_hall',
  'campus_chapel',
]);

/** Open-air / low-profile utility or rural sites that stay in small tier even on larger footprints. */
const OPEN_GROUND_STRUCTURES = new Set<StructureType>([
  'farm',
  'solar_farm',
  'landfill',
  'compost_yard',
  'campus_quad',
  'campus_field',
  'wind_turbine',
  'water_well',
  'water_pump',
  'water_tower',
  'sewage_outfall',
]);

const POWER_PRODUCER_STRUCTURES = new Set<StructureType>([
  'power_plant',
  'gas_plant',
  'wind_turbine',
  'solar_farm',
  'offshore_wind',
  'heliostat_tower',
  'hydro_dam',
  'battery_park',
  'nuclear_plant',
  'plasma_gasifier',
  'solar_colossus',
  'titan_foundry',
  'substation',
]);

const WATER_PRODUCER_STRUCTURES = new Set<StructureType>([
  'aqueduct',
  'water_well',
  'water_pump',
  'water_tower',
  'water_treatment',
  'poseidon_harbor',
]);

/** True for corridors, walls, parks, and open ground that do not construct vertically. */
export function isInstantConstructionStructure(st: StructureType): boolean {
  return INSTANT_STRUCTURES.has(st);
}

/** True for 3x3+ mega footprints or iconic multi-crane monuments/wonders. */
export function isMegaConstructionSite(st: StructureType, w: number, h: number): boolean {
  if (isMegaWonder(st)) return true;
  if (OPEN_GROUND_STRUCTURES.has(st)) return false;
  if (w * h >= 9) return true;
  return (
    st === 'stadium' ||
    st === 'arena' ||
    st === 'grand_central' ||
    st === 'grand_central_hall' ||
    st === 'transit_hub' ||
    st === 'ferry_transit_hub' ||
    st === 'spaceport' ||
    st === 'international_airport' ||
    st === 'opera_house' ||
    st === 'neon_casino' ||
    st === 'zoo' ||
    st === 'roller_coaster' ||
    st === 'nuclear_plant'
  );
}

/**
 * Classifies any building into 'small' (cottages, shops, rural), 'medium' (mid-rise, civic,
 * factories, townhouses), or 'large' (skyscrapers, high-rise towers, landmarks, mega-complexes).
 */
export function classifyConstructionTier(
  st: StructureType,
  w = 1,
  h = 1,
  level = 1,
  zoneDensity?: number
): ConstructionTier {
  const area = Math.max(1, w * h);
  const density = zoneDensity || getStructureDensityTier(st);

  if (LARGE_STRUCTURES.has(st) || isMegaWonder(st)) return 'large';
  if (st === 'apartment' && (density >= 3 || area >= 4 || level >= 3)) return 'large';
  if (OPEN_GROUND_STRUCTURES.has(st)) {
    return area >= 4 ? 'medium' : 'small';
  }
  if (area >= 9) return 'large';
  if (MEDIUM_STRUCTURES.has(st)) {
    if (area >= 6 || (area >= 4 && level >= 3)) return 'large';
    return 'medium';
  }
  if (density >= 3) return 'large';
  if (density === 2 || area >= 2 || level >= 3) return 'medium';
  return 'small';
}

/** Human-readable tier label for the Tile Inspector. */
export function constructionTierLabel(tier: ConstructionTier, isMega = false): string {
  if (tier === 'large') return isMega ? 'Mega Project' : 'Large / High-Rise';
  if (tier === 'medium') return 'Medium';
  return 'Small';
}

/** Maps progress [0..100) + tier to one of 4 architectural construction phases. */
export function getConstructionStage(
  progress: number,
  tier: ConstructionTier
): { stage: ConstructionStage; label: string } {
  const p = Math.max(0, Math.min(100, progress));
  if (tier === 'small') {
    if (p < 20) return { stage: 'excavation', label: 'Site Prep & Footings' };
    if (p < 48) return { stage: 'framing', label: 'Timber Framing' };
    if (p < 76) return { stage: 'cladding', label: 'Walls & Roof Trusses' };
    return { stage: 'finishing', label: 'Roofing & Finishing' };
  }
  if (tier === 'medium') {
    if (p < 20) return { stage: 'excavation', label: 'Excavation & Rebar' };
    if (p < 48) return { stage: 'framing', label: 'Concrete & Steel Frame' };
    if (p < 76) return { stage: 'cladding', label: 'Facade & Glazing' };
    return { stage: 'finishing', label: 'MEP & Parapet Finishing' };
  }
  // large / skyscraper / mega
  if (p < 18) return { stage: 'excavation', label: 'Deep Excavation & Piles' };
  if (p < 46) return { stage: 'framing', label: 'Core & Steel Superstructure' };
  if (p < 78) return { stage: 'cladding', label: 'Curtain Wall & Glazing' };
  return { stage: 'finishing', label: 'Topping Out & Crown' };
}

/**
 * Starting `buildProgress` for newly created structures.
 * Preserves `15` for AI autonomous placements (watched by aiGrowth tests) and `100` for
 * instant infrastructure or Sandbox (`infiniteMana`) multi-tile stamps.
 */
export function initialConstructionProgress(
  source: ConstructionSource,
  st: StructureType,
  infiniteMana: boolean
): number {
  if (isInstantConstructionStructure(st)) return 100;
  if (source === 'ai') return 15;
  if (source === 'zone_new') return 8;
  if (source === 'zone_upgrade') return 10;
  if (source === 'zone_replace') return 12;
  if (source === 'player_multi') return infiniteMana ? 100 : 10;
  // player_single: Sandbox keeps single-tile monuments/wonders fast if desired, while regular buildings start at 12
  return 12;
}

/**
 * Realtime builder unit progress rate (progress points per second) scaled by building tier & footprint.
 * Small cottages finish quickly with an active builder; skyscrapers take sustained teamwork.
 */
export function builderProgressPerSecond(
  tile: Pick<Tile, 'structure' | 'level' | 'zoneDensity' | 'multiTileOrigin' | 'multiTileSize' | 'buildingRot'>,
  blessed: boolean,
  buildSpeedMult: number
): number {
  const sz = getMultiTileSize(tile);
  const area = sz.w * sz.h;
  const tier = classifyConstructionTier(tile.structure, sz.w, sz.h, tile.level, tile.zoneDensity);
  const mega = isMegaConstructionSite(tile.structure, sz.w, sz.h);
  let baseRate: number;
  if (tier === 'small') baseRate = 30;
  else if (tier === 'medium') baseRate = 20;
  else baseRate = mega || area >= 4 ? 8.5 : 13.5;
  const boost = blessed ? 2 : 1;
  return baseRate * boost * Math.max(0.5, buildSpeedMult);
}

/** O(1) check whether an active weather cell covers tile `(x, y)`. */
function hasActiveWeatherOver(ctx: WorldContext, x: number, y: number): 'storm' | 'rain' | 'solar_blessing' | null {
  const cells = ctx.weather;
  if (!cells || cells.length === 0) return null;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    if (c.type !== 'storm' && c.type !== 'tornado' && c.type !== 'rain' && c.type !== 'solar_blessing') continue;
    const dx = x - c.x;
    const dy = y - c.y;
    const r = c.radius || 8;
    if (dx * dx + dy * dy <= r * r) {
      if (c.type === 'rain') return 'rain';
      if (c.type === 'solar_blessing') return 'solar_blessing';
      return 'storm';
    }
  }
  return null;
}

/**
 * Computes how much `buildProgress` a building gains on one macro tick, along with plain-language
 * factor breakdowns for the Tile Inspector. O(1) per tile and strictly deterministic.
 */
export function computeConstructionRate(
  ctx: WorldContext,
  civ: Civilization | undefined,
  tile: Tile,
  hasAdjacentRoad?: boolean
): ConstructionRateInfo {
  const sz = getMultiTileSize(tile);
  const area = Math.max(1, sz.w * sz.h);
  const tier = classifyConstructionTier(tile.structure, sz.w, sz.h, tile.level, tile.zoneDensity);
  const mega = isMegaConstructionSite(tile.structure, sz.w, sz.h);
  const { stage, label: stageLabel } = getConstructionStage(tile.buildProgress, tier);

  // Base progress per macro tick by tier, footprint area, and level
  const areaDamp = 1 / (1 + (area - 1) * 0.065);
  const levelDamp = 1 / (1 + Math.max(0, (tile.level || 1) - 1) * 0.1);
  const tierBase = tier === 'small' ? 20 : tier === 'medium' ? 14 : mega ? 5.5 : 7.5;
  const baseGainPerTick = tierBase * areaDamp * levelDamp;

  const factors: ConstructionFactor[] = [];

  // Active site hazards pause construction completely
  if (tile.onFire > 0) {
    factors.push({ label: 'Active Fire', mult: 0, kind: 'halt', hint: 'Extinguish fire to resume work' });
    return {
      tier,
      isMega: mega,
      stage,
      stageLabel,
      baseGainPerTick,
      totalMult: 0,
      gainPerTick: 0,
      estTicksLeft: Infinity,
      halted: true,
      factors,
    };
  }
  if ((tile.floodTimer ?? 0) > 0) {
    factors.push({ label: 'Flooded Site', mult: 0, kind: 'halt', hint: 'Wait for floodwaters to recede' });
    return {
      tier,
      isMega: mega,
      stage,
      stageLabel,
      baseGainPerTick,
      totalMult: 0,
      gainPerTick: 0,
      estTicksLeft: Infinity,
      halted: true,
      factors,
    };
  }
  if (tile.plagueTimer > 0) {
    factors.push({ label: 'Outbreak Quarantine', mult: 0, kind: 'halt', hint: 'Build a Hospital or Clinic nearby' });
    return {
      tier,
      isMega: mega,
      stage,
      stageLabel,
      baseGainPerTick,
      totalMult: 0,
      gainPerTick: 0,
      estTicksLeft: Infinity,
      halted: true,
      factors,
    };
  }

  let mult = 1.0;
  const zoneCat = tile.zone !== 'none' ? tile.zone : getStructureZoneCategory(tile.structure);

  // 1. Demand (RCI demand for zoned/RCI buildings; city momentum & department budget for civic/landmarks)
  if (civ && (zoneCat === 'residential' || zoneCat === 'commercial' || zoneCat === 'industrial' || zoneCat === 'mixed')) {
    const demandMap = getLastCivDemand(ctx, civ.id);
    const dVal = demandMap
      ? zoneCat === 'mixed'
        ? Math.max(demandMap.residential, demandMap.commercial) * 0.6 +
          Math.min(demandMap.residential, demandMap.commercial) * 0.4
        : demandMap[zoneCat]
      : 55;
    if (dVal >= 72) {
      const m = 1.16 + ((Math.min(100, dVal) - 72) / 28) * 0.28; // 1.16..1.44
      mult *= m;
      factors.push({ label: 'Strong Demand', mult: m, kind: 'boost' });
    } else if (dVal >= 55) {
      const m = 1.0 + ((dVal - 55) / 17) * 0.12; // 1.00..1.12
      mult *= m;
      if (m >= 1.07) factors.push({ label: 'Healthy Demand', mult: m, kind: 'boost' });
    } else if (dVal < 40) {
      const t = Math.max(0, dVal) / 40;
      const m = 0.34 + t * 0.56; // 0.34..0.90
      mult *= m;
      factors.push({
        label: dVal < 22 ? 'Collapsed Demand' : 'Weak Demand',
        mult: m,
        kind: 'penalty',
        hint:
          zoneCat === 'residential'
            ? 'Add jobs & services to boost housing demand'
            : zoneCat === 'commercial'
              ? 'Grow population & shoppers to raise retail demand'
              : zoneCat === 'mixed'
                ? 'Grow housing and retail demand near connected streets'
                : 'Grow commercial buyers & freight access for industry',
      });
    }
  } else if (civ) {
    // Non-RCI civic / utility / landmark funding from department budget
    const isUtil = POWER_PRODUCER_STRUCTURES.has(tile.structure) || WATER_PRODUCER_STRUCTURES.has(tile.structure);
    const budgetPct = isUtil
      ? (civ.budget?.utilities ?? 100)
      : Math.round(((civ.budget?.roadsTransit ?? 100) + (civ.budget?.educationHealth ?? 100)) * 0.5);
    if (budgetPct >= 115) {
      const m = Math.min(1.22, 1 + (budgetPct - 100) / 220);
      mult *= m;
      factors.push({ label: 'Generous Funding', mult: m, kind: 'boost' });
    } else if (budgetPct < 85) {
      const m = Math.max(0.68, 0.68 + (budgetPct / 85) * 0.27);
      mult *= m;
      factors.push({
        label: 'Tight Budget',
        mult: m,
        kind: 'penalty',
        hint: 'Raise department funding in City Hall',
      });
    }
  }

  // 2. Road connection (material deliveries & cranes)
  const roadOk = Boolean(tile.roadConnected || hasAdjacentRoad || tile.roadWithin4);
  if (roadOk) {
    mult *= 1.14;
    factors.push({ label: 'Road Access', mult: 1.14, kind: 'boost' });
  } else {
    mult *= 0.58;
    factors.push({
      label: 'No Road Access',
      mult: 0.58,
      kind: 'penalty',
      hint: 'Connect a street for delivery trucks',
    });
  }

  // 3. Power & Water readiness (producers and frontier Town Halls are exempt from needing utilities to break ground)
  const isFrontierSeed = tile.structure === 'town_hall';
  const needsPower =
    !isFrontierSeed && !POWER_PRODUCER_STRUCTURES.has(tile.structure) && ((civ?.era ?? 1) >= 2 || tier !== 'small');
  const needsWater = !isFrontierSeed && !WATER_PRODUCER_STRUCTURES.has(tile.structure) && tile.structure !== 'farm';
  const hasPower = !needsPower || Boolean(tile.powered);
  const hasWater = !needsWater || Boolean(tile.watered);
  if (hasPower && hasWater) {
    mult *= 1.1;
    factors.push({ label: 'Utilities Ready', mult: 1.1, kind: 'boost' });
  } else {
    if (!hasPower) {
      mult *= 0.8;
      factors.push({ label: 'No Power', mult: 0.8, kind: 'penalty', hint: 'Connect to the power grid' });
    }
    if (!hasWater) {
      mult *= 0.82;
      factors.push({ label: 'No Water', mult: 0.82, kind: 'penalty', hint: 'Lay a water pipe or pump' });
    }
  }

  // 4. Construction materials (Wood & Stone stockpile, skipped in Sandbox)
  if (civ && !ctx.infiniteMana) {
    const def = STRUCTURE_DEFS[tile.structure];
    const needsWood = (def?.woodCost ?? 0) > 0 || tier === 'small';
    const needsStone = (def?.stoneCost ?? 0) > 0 || tier !== 'small';
    const lowWood = needsWood && civ.wood < 12;
    const lowStone = needsStone && civ.stone < 12;
    if (lowWood || lowStone) {
      mult *= 0.74;
      factors.push({
        label: 'Material Shortage',
        mult: 0.74,
        kind: 'penalty',
        hint: lowWood && lowStone ? 'Build Lumber Camps & Mines' : lowWood ? 'Build Lumber Camps' : 'Build Stone Mines',
      });
    } else if (civ.wood >= 75 && civ.stone >= 75) {
      mult *= 1.07;
      factors.push({ label: 'Ample Materials', mult: 1.07, kind: 'boost' });
    }
  }

  // 5. Supply chain & freight
  if (tile.stockout || tile.blockaded) {
    mult *= 0.8;
    factors.push({ label: 'Freight Bottleneck', mult: 0.8, kind: 'penalty', hint: 'Relieve road/freight congestion' });
  } else if (civ?.supplyChainReport) {
    const sp = civ.supplyChainReport.spatialSupplyMult;
    if (sp < 0.85) {
      const m = Math.max(0.8, sp);
      mult *= m;
      factors.push({ label: 'Slow Supply Chain', mult: m, kind: 'penalty', hint: 'Add warehouses or freight depots' });
    } else if (sp >= 1.05) {
      mult *= 1.05;
      factors.push({ label: 'Smooth Freight', mult: 1.05, kind: 'boost' });
    }
  }

  // 6. Workforce staffing
  if (civ?.workforce) {
    const staff = civ.workforce.highEraStaffingMult ?? 1;
    if (staff < 0.88) {
      const m = Math.max(0.78, staff);
      mult *= m;
      factors.push({ label: 'Crew Shortage', mult: m, kind: 'penalty', hint: 'Grow housing or schools for skilled crews' });
    } else if (staff >= 1.04) {
      mult *= 1.06;
    }
  }

  // 7. Desirability, Land Value & City Mood
  const lv = tile.landValue ?? 40;
  const tone = civ ? getLastCivTone(ctx, civ.id) : undefined;
  const mood = tone?.mood ?? 60;
  if (lv >= 65 && mood >= 60) {
    mult *= 1.1;
    factors.push({ label: 'Desirable Lot', mult: 1.1, kind: 'boost' });
  } else if (mood < 38 || ((zoneCat === 'residential' || zoneCat === 'mixed') && (tile.pollution ?? 0) > 55)) {
    mult *= 0.84;
    factors.push({
      label: mood < 38 ? 'Low City Morale' : 'Heavy Smog',
      mult: 0.84,
      kind: 'penalty',
      hint: mood < 38 ? 'Lower taxes or improve city services' : 'Move industry away or add parks',
    });
  }

  // 8. Macro economic cycle
  const cycle = ctx.macroCycle?.current;
  if (cycle === 'maritime_boom' || cycle === 'tech_renaissance') {
    mult *= 1.14;
    factors.push({ label: 'Economic Boom', mult: 1.14, kind: 'boost' });
  } else if (cycle === 'materials_shortage' || cycle === 'credit_crunch') {
    mult *= 0.8;
    factors.push({
      label: cycle === 'materials_shortage' ? 'Materials Crunch' : 'Credit Crunch',
      mult: 0.8,
      kind: 'penalty',
    });
  }

  // 9. Season & live weather overhead
  const wx = hasActiveWeatherOver(ctx, tile.x, tile.y);
  if (wx === 'storm') {
    mult *= 0.76;
    factors.push({ label: 'Storm Delay', mult: 0.76, kind: 'penalty' });
  } else if (wx === 'rain') {
    mult *= 0.9;
    factors.push({ label: 'Rain Slowdown', mult: 0.9, kind: 'penalty' });
  } else if (wx === 'solar_blessing') {
    mult *= 1.18;
    factors.push({ label: 'Solar Blessing', mult: 1.18, kind: 'boost' });
  } else if (ctx.season === 'Winter') {
    mult *= 0.88;
    factors.push({ label: 'Winter Frost', mult: 0.88, kind: 'penalty' });
  } else if (ctx.season === 'Summer' || ctx.season === 'Spring') {
    mult *= 1.04;
  }

  // 10. Pantheon / Festival / Blessings
  if (civ) {
    const deityMods = getDeityModifiers(
      civ.deityAspect,
      civ.deityPerkTier ?? 1,
      (civ.festivalTimer ?? 0) > 0
    );
    if (deityMods.buildSpeedMult > 1.01) {
      mult *= deityMods.buildSpeedMult;
      factors.push({ label: 'Sun Architect Blessing', mult: deityMods.buildSpeedMult, kind: 'boost' });
    }
  }
  if (tile.blessedTimer > 0) {
    mult *= 1.35;
    factors.push({ label: 'Divine Blessing', mult: 1.35, kind: 'boost' });
  }

  const clampedMult = Math.max(0.24, Math.min(2.25, mult));
  const gainPerTick = Math.max(1.5, Math.round(baseGainPerTick * clampedMult * 10) / 10);
  const remaining = Math.max(0, 100 - tile.buildProgress);
  const estTicksLeft = remaining <= 0 ? 0 : Math.ceil(remaining / gainPerTick);

  return {
    tier,
    isMega: mega,
    stage,
    stageLabel,
    baseGainPerTick,
    totalMult: clampedMult,
    gainPerTick,
    estTicksLeft,
    halted: false,
    factors,
  };
}

/** Plain-language summary string for the Tile Inspector when `tile.buildProgress < 100`. */
export function formatConstructionInspectorSummary(tile: Tile, info: ConstructionRateInfo): string {
  const pct = Math.max(0, Math.min(99, Math.round(tile.buildProgress)));
  const tierTxt = constructionTierLabel(info.tier, info.isMega);
  if (info.halted) {
    const reason = info.factors[0];
    return `${pct}% · ${info.stageLabel} (${tierTxt}) — Halted: ${reason?.label ?? 'Site Hazard'}${reason?.hint ? ` (${reason.hint})` : ''}`;
  }
  const paceLabel = info.totalMult >= 1.28 ? 'Fast' : info.totalMult <= 0.78 ? 'Slow' : 'Steady';
  // Surface up to 2 most impactful factors (prioritizing penalties with actionable hints)
  const penalties = info.factors.filter((f) => f.kind === 'penalty').sort((a, b) => a.mult - b.mult);
  const boosts = info.factors.filter((f) => f.kind === 'boost').sort((a, b) => b.mult - a.mult);
  const highlights: string[] = [];
  if (penalties.length > 0) {
    const p0 = penalties[0];
    highlights.push(p0.hint ? `${p0.label} — ${p0.hint}` : p0.label);
    if (penalties.length > 1) highlights.push(penalties[1].label);
  } else if (boosts.length > 0) {
    highlights.push(boosts[0].label);
    if (boosts.length > 1) highlights.push(boosts[1].label);
  }
  const eta = info.estTicksLeft <= 1 ? '~1 tick left' : `~${info.estTicksLeft} ticks left`;
  return `${pct}% · ${info.stageLabel} (${tierTxt}) · ${paceLabel}, ${eta}${highlights.length > 0 ? ` (${highlights.join('; ')})` : ''}`;
}
