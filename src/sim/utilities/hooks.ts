/**
 * Glue between citySystems.ts and the utility modules (lead-owned). citySystems calls exactly two
 * functions here, so the workstreams never have to edit the hot per-tile loop:
 *
 *   collectUtilitySite(...)  — per finished primary utility tile, inside the accumulator loop
 *   runUtilityHooks(...)     — once per civ per tick, after the power/water crisis report
 *
 * `power_plant` (coal) is NOT added to utilSourceMw: it still goes through acc.powerPlants so the legacy
 * Colossus / Titan Foundry half-plant bonuses keep working.
 */
import type { Civilization, Tile, WorldContext } from '../../types.ts';
import { OIL_PRICE_GOLD } from '../constants.ts';
import { isPowerSourceType } from './common.ts';
import { buildUtilityLedger } from './ledger.ts';
import { powerSourceCapacityMw, tickPowerSources } from './power.ts';
import { tickWaste } from './waste.ts';
import { tickWaterAndSewage } from './water.ts';

export interface UtilityAccum {
  utilitySites: Tile[];
  utilSourceMw: number;
}

export function collectUtilitySite(
  ctx: WorldContext,
  civ: Civilization | undefined,
  acc: UtilityAccum,
  t: Tile
): void {
  if (civ && t.structure !== 'power_plant' && isPowerSourceType(t.structure)) {
    acc.utilSourceMw += powerSourceCapacityMw(ctx, civ, t, t.structure === 'gas_plant' ? gasRankOf(acc.utilitySites) : 0);
  }
  acc.utilitySites.push(t);
}

/** Gas plants already collected this pass = the 0-based rank of the next one (site order = billing order). */
function gasRankOf(sites: ReadonlyArray<Tile>): number {
  let n = 0;
  for (let i = 0; i < sites.length; i++) if (sites[i].structure === 'gas_plant' && sites[i].buildProgress >= 80) n++;
  return n;
}

export function runUtilityHooks(
  ctx: WorldContext,
  civ: Civilization,
  sites: ReadonlyArray<Tile>,
  ownedTiles: ReadonlyArray<Tile>,
  utilBudgetMult: number,
  powerSupplyMw: number,
  powerDemandMw: number,
  oilGoldPerTon: number = OIL_PRICE_GOLD
): void {
  tickPowerSources(ctx, civ, sites, oilGoldPerTon);
  tickWaterAndSewage(ctx, civ, sites);
  tickWaste(ctx, civ, sites);
  buildUtilityLedger(ctx, civ, { sites, ownedTiles, utilBudgetMult, powerSupplyMw, powerDemandMw });
}
