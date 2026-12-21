import {
  getDepartmentBudgetMult,
  isMultiTile,
  isMultiTilePrimary,
} from './constants.ts';
import { getSeasonalModifiers } from './seasons.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { getActiveDisasterModifiers } from './telegraphedDisasters.ts';
import { isWaterSourceType } from './utilities/common.ts';
import { substationLotUnits } from './utilities/power.ts';
import { towersCoverCity, waterSourceResidents, waterTowerBufferPct } from './utilities/water.ts';
import type {
  Civilization,
  GridCrisisStatus,
  GridPriorityMode,
  Tile,
  UtilityPeakReport,
  WaterPressureStatus,
  WorldContext,
} from '../types.ts';

export interface GridPriorityDef {
  id: GridPriorityMode;
  label: string;
  shortLabel: string;
  icon: string;
  summary: string;
}

export const GRID_PRIORITY_ORDER: readonly GridPriorityMode[] = [
  'balanced',
  'protect_homes',
  'protect_industry',
  'emergency_peaking',
];

export const GRID_PRIORITY_DEFS: Record<GridPriorityMode, GridPriorityDef> = {
  balanced: {
    id: 'balanced',
    label: '⚖️ Balanced Load-Shedding',
    shortLabel: '⚖️ Balanced',
    icon: '⚖️',
    summary: 'Shares brownout strain evenly across industry and homes when overloaded.',
  },
  protect_homes: {
    id: 'protect_homes',
    label: '🏠 Residential Priority',
    shortLabel: '🏠 Homes First',
    icon: '🏠',
    summary:
      'Shields residential health and appeal (0 health penalty), shedding industrial & commercial load first.',
  },
  protect_industry: {
    id: 'protect_industry',
    label: '🏭 Industrial Priority',
    shortLabel: '🏭 Industry First',
    icon: '🏭',
    summary:
      'Keeps factories running at near-full output (96%), shifting rolling brownouts onto homes (-3 to -6 health).',
  },
  emergency_peaking: {
    id: 'emergency_peaking',
    label: '🔥 Emergency Peaking Turbines',
    shortLabel: '🔥 Peaking (+38%)',
    icon: '🔥',
    summary:
      'Burns treasury Gold as fuel while the grid is overloaded to boost effective power capacity by +38% and avert Winter/Night brownouts (no boost if the treasury cannot pay).',
  },
};

export function isValidGridPriorityMode(value: unknown): value is GridPriorityMode {
  return (
    value === 'balanced' ||
    value === 'protect_homes' ||
    value === 'protect_industry' ||
    value === 'emergency_peaking'
  );
}

export function formatGridStatusLabel(status: GridCrisisStatus): string {
  switch (status) {
    case 'nominal':
      return 'Nominal';
    case 'peaking_strain':
      return 'Peaking Strain';
    case 'rolling_brownouts':
      return 'Rolling Brownouts';
    case 'grid_blackout':
      return 'Blackout';
  }
}

export function formatWaterStatusLabel(status: WaterPressureStatus): string {
  switch (status) {
    case 'pressurized':
      return 'Pressurized';
    case 'summer_drawdown':
      return 'Summer Drawdown';
    case 'low_pressure':
      return 'Low Pressure';
  }
}

export interface UtilityPeakInputs {
  basePowerCapacity: number;
  powerDemand: number;
  powerPlants: number;
  powerStageActive: boolean;
  buildingsTotal: number;
  wateredBuildings?: number;
  unwateredBuildings?: number;
  utilBudgetMult?: number;
  ownedTiles?: ReadonlyArray<Tile>;
  substationCount?: number;
  aqueductCount?: number;
  domeCount?: number;
  granaryCount?: number;
  waterPipeCount?: number;
  waterTowerCount?: number;
  /** Residents served by the new water sources (wells, pumps, treatment); see utilities/water.ts. */
  waterSourceResidents?: number;
}

interface ScannedUtilityBuffers {
  waterTowerCount: number;
  waterSourceResidents: number;
  substationCount: number;
  substationRelayUnits: number;
  aqueductCount: number;
  domeCount: number;
  granaryCount: number;
  waterPipeCount: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Rated output (MW, before the Utilities budget) of one completed Power Plant in a given age.
 *
 * Demand is summed per building (`getStructureDensityTier` x footprint, roughly 1 MW per ~9 residents), so a real
 * city of 3,000-4,000 people draws ~350-500 MW. An older flat `45 + 12 * era` (105 MW at the top age) made one plant
 * good for ~1,000 residents and put the showcase (1 plant, pop ~3,900) at 330-500% load. Output now grows
 * steeply with age (steam works -> modern turbines): Age I 57 MW, Age II 185 MW, Age III 521 MW, so one
 * modern plant plus a couple of substations carries a ~4,000-resident city at 75-90% on a Spring day and only
 * browns out on Summer/Winter nights.
 */
const POWER_PLANT_MW: Record<1 | 2 | 3, number> = { 1: 57, 2: 185, 3: 521 };

export function powerPlantCapacityMw(era: number): number {
  const e = clamp(Math.round(Number.isFinite(era) ? era : 1), 1, 3) as 1 | 2 | 3;
  return POWER_PLANT_MW[e];
}

/** Residents served by each water source (before the Utilities budget). See `evaluateUtilityPeakCrises`. */
export const WATER_SUPPLY_RESIDENTS = {
  perTown: 1200,
  perAqueduct: 1500,
  perDome: 900,
  perGranary: 300,
  perPipeTile: 4,
  pipeCap: 1500,
} as const;

function scanCivUtilityBuffers(
  ctx: WorldContext,
  civId: number,
  ownedTiles?: ReadonlyArray<Tile>
): ScannedUtilityBuffers {
  let substationCount = 0;
  let substationRelayUnits = 0;
  let aqueductCount = 0;
  let domeCount = 0;
  let granaryCount = 0;
  let waterPipeCount = 0;
  let sourceResidents = 0;
  let waterTowerCount = 0;

  const visitTile = (t: Tile): void => {
    if (t.ownerCivId !== civId) return;
    if (t.waterPipe || (t.structure === 'aqueduct' && t.buildProgress >= 100)) {
      waterPipeCount++;
    }
    if (t.structure === 'none' || t.buildProgress < 100) return;
    if (isMultiTile(t) && !isMultiTilePrimary(t)) return;

    if (t.structure === 'substation') {
      substationCount++;
      substationRelayUnits += substationLotUnits(t);
    }
    else if (t.structure === 'aqueduct') aqueductCount++;
    else if (t.structure === 'botanical_dome') domeCount++;
    else if (t.structure === 'granary') granaryCount++;
    else if (isWaterSourceType(t.structure)) {
      sourceResidents += waterSourceResidents(ctx, null, t);
      if (t.structure === 'water_tower') waterTowerCount++;
    }
  };

  if (ownedTiles) {
    for (let i = 0; i < ownedTiles.length; i++) {
      visitTile(ownedTiles[i]);
    }
  } else {
    const rows = ctx.tiles;
    for (let y = 0; y < rows.length; y++) {
      const row = rows[y];
      for (let x = 0; x < row.length; x++) {
        visitTile(row[x]);
      }
    }
  }

  return {
    waterTowerCount,
    waterSourceResidents: sourceResidents,
    substationCount,
    substationRelayUnits,
    aqueductCount,
    domeCount,
    granaryCount,
    waterPipeCount,
  };
}

/**
 * Pure peak-load power & seasonal water pressure evaluator.
 * Evaluates Substation surge relays (+12% each up to +48%), Emergency Peaking Turbines (+38%),
 * Winter/Night demand spikes, load-shedding policy trade-offs, and Summer Drought Drawdown.
 */
export function evaluateUtilityPeakCrises(
  ctx: WorldContext,
  civ: Civilization,
  inputs: UtilityPeakInputs
): UtilityPeakReport {
  const priorityMode: GridPriorityMode = isValidGridPriorityMode(civ.gridPriorityMode)
    ? civ.gridPriorityMode
    : 'balanced';

  const needScan =
    inputs.substationCount === undefined ||
    inputs.aqueductCount === undefined ||
    inputs.domeCount === undefined ||
    inputs.granaryCount === undefined ||
    inputs.waterPipeCount === undefined ||
    inputs.waterTowerCount === undefined;
  const scanned = needScan
    ? scanCivUtilityBuffers(ctx, civ.id, inputs.ownedTiles)
    : null;

  const substationCount = inputs.substationCount ?? scanned!.substationCount;
  const substationRelayUnits =
    inputs.substationCount !== undefined
      ? inputs.substationCount
      : (scanned?.substationRelayUnits ?? substationCount);
  const aqueductCount = inputs.aqueductCount ?? scanned!.aqueductCount;
  const domeCount = inputs.domeCount ?? scanned!.domeCount;
  const granaryCount = inputs.granaryCount ?? scanned!.granaryCount;
  const waterPipeCount = inputs.waterPipeCount ?? scanned!.waterPipeCount;
  const waterTowerCount = inputs.waterTowerCount ?? scanned?.waterTowerCount ?? 0;
  const newSourceResidents = inputs.waterSourceResidents ?? scanned?.waterSourceResidents ?? 0;

  const gridCrisesOn = isCrisisEnabled(ctx, 'powerGrid');
  const substationOutageMult =
    gridCrisesOn && isCrisisEnabled(ctx, 'disasters') && (civ.substationOutageTicks ?? 0) > 0
      ? 0.82
      : 1.0;

  // Each 1x1 substation unit adds +12% surge capacity buffer (drag-sized substations scale via substationLotUnits), capped at +48%
  const substationBufferBonusPct = Math.min(48, Math.round(Math.max(0, substationRelayUnits) * 12));
  const bufferedPowerCap =
    Math.max(0, inputs.basePowerCapacity) *
    (1 + substationBufferBonusPct / 100) *
    substationOutageMult;

  // Emergency Peaking Turbines only spin up (and burn fuel) when demand actually exceeds the
  // substation-buffered capacity, and only if the treasury can pay this tick's fuel bill. The bill is
  // charged straight against civ.gold by the yield step (computeRawYields), after the income floor.
  // With power-grid crises switched off there are no brownouts or blackouts, so the turbines never spin up
  // (no fuel bill) and the load % below is display-only.
  const overloadMw = Math.max(0, inputs.powerDemand - bufferedPowerCap);
  const hasGeneration = inputs.powerStageActive || inputs.powerPlants > 0 || bufferedPowerCap > 0;
  const canSpinPeaking = (inputs.powerPlants > 0 || bufferedPowerCap > 0) && bufferedPowerCap > 0;
  const billedPeakingMw = Math.min(overloadMw, bufferedPowerCap * 0.38);
  const peakingFuelNeeded =
    gridCrisesOn && priorityMode === 'emergency_peaking' && canSpinPeaking && billedPeakingMw > 0
      ? Math.round(billedPeakingMw * 0.35 + 3.5)
      : 0;
  const treasuryGold = Number.isFinite(civ.gold) ? civ.gold : 0;
  const peakingActive = peakingFuelNeeded > 0 && treasuryGold >= peakingFuelNeeded;
  const peakingFuelCostGold = peakingActive ? peakingFuelNeeded : 0;
  const peakingMult = peakingActive ? 1.38 : 1.0;
  const effectivePowerCap = Number((bufferedPowerCap * peakingMult).toFixed(1));

  const hasGridActivity = inputs.buildingsTotal > 0 && hasGeneration;
  // With no generation at all, show 100% (as before #22) rather than demand / 1 MW (thousands of %).
  const powerLoadPct = !hasGridActivity
    ? 0
    : effectivePowerCap <= 0
      ? 100
      : Math.round((Math.max(0, inputs.powerDemand) / effectivePowerCap) * 100);

  let gridStatus: GridCrisisStatus = 'nominal';
  if (gridCrisesOn && inputs.powerStageActive && inputs.buildingsTotal > 0) {
    if ((inputs.powerPlants <= 0 && inputs.basePowerCapacity <= 0) || effectivePowerCap <= 0 || powerLoadPct > 135) {
      gridStatus = 'grid_blackout';
    } else if (powerLoadPct >= 106) {
      gridStatus = 'rolling_brownouts';
    } else if (powerLoadPct >= 86) {
      gridStatus = 'peaking_strain';
    } else {
      gridStatus = 'nominal';
    }
  }

  let brownoutBuildingCount = 0;
  if (gridStatus === 'rolling_brownouts') {
    const overloadFrac = clamp(
      (inputs.powerDemand - effectivePowerCap) / Math.max(1, inputs.powerDemand),
      0.06,
      0.65
    );
    brownoutBuildingCount = Math.max(
      1,
      Math.min(inputs.buildingsTotal, Math.round(inputs.buildingsTotal * overloadFrac))
    );
  } else if (gridStatus === 'grid_blackout') {
    if (effectivePowerCap <= 0) {
      brownoutBuildingCount = inputs.buildingsTotal;
    } else {
      const overloadFrac = clamp(
        (inputs.powerDemand - effectivePowerCap) / Math.max(1, inputs.powerDemand),
        0.3,
        1.0
      );
      brownoutBuildingCount = Math.max(
        1,
        Math.min(inputs.buildingsTotal, Math.round(inputs.buildingsTotal * overloadFrac))
      );
    }
  }

  // Policy-specific industrial output & residential health consequences
  let industrialOutputMult = 1.0;
  let residentialHealthDelta = 0;

  if (gridStatus === 'rolling_brownouts') {
    const severity = clamp((powerLoadPct - 106) / 29, 0, 1);
    switch (priorityMode) {
      case 'protect_homes':
        industrialOutputMult = Number((0.82 - severity * 0.14).toFixed(2)); // 0.68..0.82
        residentialHealthDelta = 0;
        break;
      case 'protect_industry':
        industrialOutputMult = 0.96;
        residentialHealthDelta = -Math.round(3 + severity * 3); // -3..-6
        break;
      case 'emergency_peaking':
        industrialOutputMult = Number((0.92 - severity * 0.06).toFixed(2));
        residentialHealthDelta = -Math.round(1 + severity);
        break;
      case 'balanced':
      default:
        industrialOutputMult = Number((0.88 - severity * 0.08).toFixed(2));
        residentialHealthDelta = -Math.round(2 + severity * 2);
        break;
    }
  } else if (gridStatus === 'grid_blackout') {
    const hasAnyGeneration = (inputs.powerPlants > 0 || inputs.basePowerCapacity > 0) && effectivePowerCap > 0;
    switch (priorityMode) {
      case 'protect_homes':
        industrialOutputMult = hasAnyGeneration ? 0.68 : 0.55;
        residentialHealthDelta = hasAnyGeneration ? 0 : -3;
        break;
      case 'protect_industry':
        industrialOutputMult = hasAnyGeneration ? 0.96 : 0.72;
        residentialHealthDelta = -6;
        break;
      case 'emergency_peaking':
        industrialOutputMult = hasAnyGeneration ? 0.84 : 0.65;
        residentialHealthDelta = -3;
        break;
      case 'balanced':
      default:
        industrialOutputMult = hasAnyGeneration ? 0.72 : 0.6;
        residentialHealthDelta = -5;
        break;
    }
  }

  // Summer Drought Drawdown & Reservoir/Aqueduct Water Pressure
  const utilBudgetMult = inputs.utilBudgetMult ?? getDepartmentBudgetMult(civ, 'utilities');
  const seasonMods = getSeasonalModifiers(ctx.season);
  const waterCheckActive =
    isCrisisEnabled(ctx, 'waterPressure') &&
    civ.era >= 2 &&
    civ.population >= 28 &&
    inputs.buildingsTotal > 0;

  let waterStatus: WaterPressureStatus = 'pressurized';
  let lowPressureBuildingCount = 0;
  let waterSupplyResidents: number | undefined;
  let waterDemandResidents: number | undefined;

  if (waterCheckActive) {
    // Demand and supply are both in residents. Each town's wells serve ~1,200 people, each completed
    // Aqueduct ~1,500, a Botanical Dome ~900 (reclaimed water), a Granary cistern ~300, and water-main
    // tiles add a little distribution headroom. (The old supply was ~22 + 26 per aqueduct "facility
    // units" against demand in residents, so every real city of 1,000+ people read Low Pressure.)
    const W = WATER_SUPPLY_RESIDENTS;
    const townCount = Math.max(1, civ.cities?.length ?? 1);
    // Utilities overhaul: an aqueduct network is ONE spring (no longer 1,500 per tile); every pipe tile
    // (aqueduct tiles included) adds the small distribution headroom. Water towers buffer the total (+10% each, +40% cap).
    const towerBuffer = 1 + waterTowerBufferPct(waterTowerCount) / 100;
    const waterSupplyCap =
      (townCount * W.perTown +
        (aqueductCount > 0 ? W.perAqueduct : 0) +
        domeCount * W.perDome +
        granaryCount * W.perGranary +
        newSourceResidents +
        Math.min(W.pipeCap, waterPipeCount * W.perPipeTile)) *
      towerBuffer *
      utilBudgetMult;
    const towersHoldDrawdown = towersCoverCity(waterTowerCount, civ.population);
    const waterDemand =
      civ.population *
      seasonMods.waterDemandMult *
      getActiveDisasterModifiers(ctx, civ.id).waterDemandMult;
    const waterLoadRatio = waterDemand / Math.max(1, waterSupplyCap);
    waterSupplyResidents = Math.round(waterSupplyCap);
    waterDemandResidents = Math.round(waterDemand);

    if (
      waterLoadRatio > 1.24 ||
      (ctx.season === 'Summer' && waterLoadRatio > 1.15 && aqueductCount === 0 && !towersHoldDrawdown)
    ) {
      waterStatus = 'low_pressure';
      const deficitFrac = clamp(
        (waterDemand - waterSupplyCap) / Math.max(1, waterDemand),
        0.12,
        0.75
      );
      lowPressureBuildingCount = Math.max(
        1,
        Math.min(inputs.buildingsTotal, Math.round(inputs.buildingsTotal * deficitFrac))
      );
    } else if (ctx.season === 'Summer' && waterLoadRatio > 0.95 && !towersHoldDrawdown) {
      waterStatus = 'summer_drawdown';
      const deficitFrac = clamp((waterLoadRatio - 0.95) * 0.85, 0.06, 0.45);
      lowPressureBuildingCount = Math.max(
        1,
        Math.min(inputs.buildingsTotal, Math.round(inputs.buildingsTotal * deficitFrac))
      );
    } else if (waterLoadRatio > 1.15) {
      waterStatus = 'low_pressure';
      const deficitFrac = clamp(
        (waterDemand - waterSupplyCap) / Math.max(1, waterDemand),
        0.08,
        0.6
      );
      lowPressureBuildingCount = Math.max(
        1,
        Math.min(inputs.buildingsTotal, Math.round(inputs.buildingsTotal * deficitFrac))
      );
    }
  }

  return {
    civId: civ.id,
    gridStatus,
    waterStatus,
    priorityMode,
    effectivePowerCap,
    powerLoadPct,
    substationCount,
    substationBufferBonusPct,
    brownoutBuildingCount,
    lowPressureBuildingCount,
    peakingFuelCostGold,
    industrialOutputMult,
    residentialHealthDelta,
    waterSupplyResidents,
    waterDemandResidents,
  };
}
