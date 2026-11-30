/**
 * Power generation (workstream A — see docs/features/utilities-overhaul.md §2 "Power").
 *
 * SCAFFOLD: the lead wired `powerSourceCapacityMw` into citySystems' capacity sum and `isPowerSourceType`
 * into the grid seeding. Workstream A owns this file: add weather/night/fuel logic, meltdowns and AI rules
 * here (or in disasters.ts / civAi.ts via one-line calls).
 */
import type { Civilization, Tile, WorldContext } from '../../types.ts';
import { powerPlantCapacityMw } from '../gridCrises.ts';
import { incineratorMw } from './waste.ts';

function eraIndex(era: number): 1 | 2 | 3 {
  const e = Math.round(Number.isFinite(era) ? era : 1);
  return (e <= 1 ? 1 : e >= 3 ? 3 : 2) as 1 | 2 | 3;
}

const GAS_MW: Record<1 | 2 | 3, number> = { 1: 0, 2: 150, 3: 360 };
const WIND_MW: Record<1 | 2 | 3, number> = { 1: 14, 2: 22, 3: 34 };
const SOLAR_MW = 240;
const NUCLEAR_MW = 1600;

/**
 * Rated MW (before the Utilities budget) of one finished power source on tile `t` (its primary tile for
 * multi-tile plants). Returns 0 for non-sources. `power_plant` (coal) keeps the legacy per-age table.
 *
 * NOTE: legacy `power_plant` MW is still summed through `acc.powerPlants * powerPlantCapacityMw(era)` in
 * citySystems (so the Colossus / Titan Foundry half-plant bonuses keep working). This function is used for
 * every OTHER source type, and by the ledger for all of them.
 */
export function powerSourceCapacityMw(ctx: WorldContext, civ: Civilization, t: Tile): number {
  const e = eraIndex(civ.era);
  switch (t.structure) {
    case 'power_plant':
      return powerPlantCapacityMw(civ.era);
    case 'gas_plant':
      return GAS_MW[e];
    case 'wind_turbine':
      return WIND_MW[e];
    case 'solar_farm':
      return SOLAR_MW;
    case 'nuclear_plant':
      return NUCLEAR_MW;
    case 'incinerator':
      return incineratorMw(ctx, civ, t);
    default:
      return 0;
  }
}

/** Gold per tick burned as fuel by this source (gas plants, nuclear upkeep). Stub: 0. */
export function powerSourceFuelGold(_ctx: WorldContext, _civ: Civilization, _t: Tile): number {
  return 0;
}

/**
 * Per-tick power hook, called once per civ after the capacity sum (meltdown rolls, throttling, fuel
 * billing go here). Stub: no-op.
 */
export function tickPowerSources(_ctx: WorldContext, _civ: Civilization, _sources: ReadonlyArray<Tile>): void {
  // Workstream A.
}
