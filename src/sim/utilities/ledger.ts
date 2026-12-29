/**
 * Builds `civ.utilityLedger` — the sim → UI contract for the utilities overhaul (types.ts `UtilityLedger`).
 * Owned by the lead. Sim workstreams may ADD to the numbers through their own module functions; the UI
 * (workstream D) only reads the ledger.
 *
 * Cost: one pass over the civ's owned tiles, once per civ per sim tick (same order as the existing
 * `scanCivUtilityBuffers`).
 */
import type { Civilization, StructureType, Tile, UtilityLedger, UtilitySourceLine, WorldContext } from '../../types.ts';
import { isMultiTile, isMultiTilePrimary } from '../constants.ts';
import { POWER_SOURCE_TYPES, SEWAGE_TYPES, WASTE_TYPES, WATER_SOURCE_TYPES } from './common.ts';
import { powerSourceCapacityMw, powerSourceFuelGold } from './power.ts';
import { isPumpContaminated, sewageCapacityResidents, waterSourceResidents } from './water.ts';
import {
  INCINERATOR_UPKEEP_GOLD,
  PLASMA_GASIFIER_UPKEEP_GOLD,
  disposalCapacityPerTick,
} from './waste.ts';
import { getStationExtensionBonus } from '../serviceExtensions.ts';

export function emptyUtilityLedger(): UtilityLedger {
  return {
    power: { sources: [], supplyMw: 0, demandMw: 0, fuelGoldPerTick: 0 },
    water: { sources: [], supplyResidents: 0, demandResidents: 0, towerCount: 0, contaminatedPumps: 0 },
    sewage: { sources: [], capacityResidents: 0, demandResidents: 0, untreatedPct: 0 },
    waste: { sources: [], generatedPerTick: 0, disposalCapPerTick: 0, backlog: 0, landfills: [] },
  };
}

function addLine(lines: UtilitySourceLine[], st: StructureType, output: number): void {
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].structure === st) {
      lines[i].count += 1;
      lines[i].output += output;
      return;
    }
  }
  lines.push({ structure: st, count: 1, output });
}

export interface LedgerInputs {
  /** Finished primary utility tiles (citySystems' acc.utilitySites). */
  sites: ReadonlyArray<Tile>;
  /** All owned tiles; only read for the trash backlog sum. */
  ownedTiles: ReadonlyArray<Tile>;
  utilBudgetMult: number;
  /** Already-computed totals from citySystems / gridCrises (so the ledger matches the HUD exactly). */
  powerSupplyMw: number;
  powerDemandMw: number;
  waterSupplyResidents?: number;
}

/** Recompute and store `civ.utilityLedger`. Returns it for tests. */
export function buildUtilityLedger(ctx: WorldContext, civ: Civilization, inputs: LedgerInputs): UtilityLedger {
  const L = emptyUtilityLedger();
  const u = Number.isFinite(inputs.utilBudgetMult) ? inputs.utilBudgetMult : 1;
  let waterSum = 0;
  const owned = inputs.ownedTiles;
  for (let i = 0; i < owned.length; i++) {
    const w = owned[i].wasteLoad ?? 0;
    if (w > 0) L.waste.backlog += w;
  }
  const tiles = inputs.sites;
  let gasRank = 0;
  let wasteSiteUpkeepGold = 0;
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    const st = t.structure;
    if (st === 'none' || t.buildProgress < 80) continue;
    if (isMultiTile(t) && !isMultiTilePrimary(t)) continue;
    if (POWER_SOURCE_TYPES.has(st)) {
      addLine(L.power.sources, st, powerSourceCapacityMw(ctx, civ, t, st === 'gas_plant' ? gasRank++ : 0) * u);
      L.power.fuelGoldPerTick += powerSourceFuelGold(ctx, civ, t);
    }
    if (WATER_SOURCE_TYPES.has(st)) {
      const r = waterSourceResidents(ctx, civ, t) * u;
      waterSum += r;
      addLine(L.water.sources, st, r);
      if (st === 'water_tower') L.water.towerCount += 1;
      if (st === 'water_pump' && isPumpContaminated(ctx, t)) L.water.contaminatedPumps += 1;
    }
    if (SEWAGE_TYPES.has(st)) {
      const c = sewageCapacityResidents(ctx, civ, t) * u;
      L.sewage.capacityResidents += c;
      addLine(L.sewage.sources, st, c);
    }
    if (WASTE_TYPES.has(st)) {
      const d = disposalCapacityPerTick(t) * u;
      L.waste.disposalCapPerTick += d;
      addLine(L.waste.sources, st, d);
      if (st === 'landfill') {
        L.waste.landfills.push({ x: t.x, y: t.y, fillPct: t.landfillFill ?? 0 });
        if (disposalCapacityPerTick(t) > 0) {
          const ext = getStationExtensionBonus(ctx, t);
          if (ext && ext.recycleDivertCap > 0) {
            L.waste.disposalCapPerTick += ext.recycleDivertCap;
            addLine(L.waste.sources, 'landfill_sorting_plant', ext.recycleDivertCap);
          }
        }
      }
      if (st === 'incinerator') wasteSiteUpkeepGold += INCINERATOR_UPKEEP_GOLD;
      else if (st === 'plasma_gasifier') wasteSiteUpkeepGold += PLASMA_GASIFIER_UPKEEP_GOLD;
    }
  }
  L.power.supplyMw = Number(inputs.powerSupplyMw.toFixed(1));
  L.power.demandMw = Number(inputs.powerDemandMw.toFixed(1));
  // Prefer the pressure check's own totals (gridCrises: towns, aqueduct spring, pipes, tower buffer) so the panel
  // matches the HUD status; fall back to the sum of the new sources when the check is off (Age I / small towns).
  const peak = civ.utilityPeakReport;
  L.water.supplyResidents = Math.round(inputs.waterSupplyResidents ?? peak?.waterSupplyResidents ?? waterSum);
  L.water.demandResidents = Math.round(peak?.waterDemandResidents ?? civ.population);
  L.sewage.demandResidents = civ.era >= 2 ? Math.round(civ.population) : 0;
  L.sewage.untreatedPct =
    L.sewage.demandResidents > 0
      ? Math.round(Math.max(0, 1 - L.sewage.capacityResidents / L.sewage.demandResidents) * 100)
      : 0;
  L.waste.backlog = Math.round(L.waste.backlog);
  L.waste.disposalCapPerTick = Math.round(L.waste.disposalCapPerTick * 10) / 10;
  // Workstream C computes generation once per world tick in civAi settleWaste (see waste.ts).
  L.waste.generatedPerTick = civ.wasteGeneratedPerTick ?? 0;
  L.power.fuelGoldPerTick += civ.wasteUpkeepGoldPerTick ?? wasteSiteUpkeepGold;
  civ.utilityLedger = L;
  return L;
}
