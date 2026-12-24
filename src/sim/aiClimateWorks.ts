/**
 * How a computer-run city keeps a climate promise. While it is in any Climate Accord and still makes more carbon than
 * it takes up, it swaps a coal plant for a wind turbine on the same lot every few ticks, as long as the grid keeps a
 * reserve without it; the turbine lights the same block, so nothing goes dark. When the grid cannot spare a plant,
 * {@link wantsCleanPower} asks the builder for clean power first (`pickAiPowerSource` then builds no coal or gas).
 * Only when the plants are gone and it is still over its promise does it pay for the Clean Air law.
 */
import type { Civilization, StructureType, Tile, WorldContext } from '../types.ts';
import { placeAiStructure } from './civAi.ts';
import { ORDINANCE_DEFS } from './citySystems.ts';
import { STRUCTURE_DEFS, isMultiTile, isMultiTilePrimary } from './constants.ts';
import { hasClimatePledge, pledgeStatus, realmNetCarbon } from './climatePledge.ts';
import { powerSourceCapacityMw } from './utilities/power.ts';

export const AI_CLIMATE_WORKS = {
  /** Ticks between two swaps in one city. */
  everyTicks: 6,
  /** Net carbon a city is content with; below it there is nothing left worth tearing down. */
  cleanNet: 1,
  /** Supply kept over demand after a plant is shut. */
  reserve: 1.15,
  /** Gold left in the treasury after a swap, and ticks of upkeep it must hold before passing the Clean Air law. */
  goldKept: 200,
  lawReserveTicks: 120,
} as const;

/**
 * True when this city has promised to cut, still has a coal plant it cannot shut without new clean power, and has none
 * on the way. `queued` counts the planned and unfinished copies of a building; one at a time leaves the builder free
 * for everything else.
 */
export function wantsCleanPower(ctx: WorldContext, civ: Civilization, queued: (kind: StructureType) => number): boolean {
  if (!hasClimatePledge(civ) || realmNetCarbon(ctx, civ.id) <= AI_CLIMATE_WORKS.cleanNet) return false;
  if (civ.era < STRUCTURE_DEFS.wind_turbine.minEra) return false; // nothing clean it could build yet
  if (queued('nuclear_plant') + queued('solar_farm') + queued('wind_turbine') > 0) return false;
  const power = civ.utilityLedger?.power;
  const coal = power?.sources.find((s) => s.structure === 'power_plant');
  if (!power || !coal || coal.count <= 0) return false;
  return !canSpare(power.supplyMw, power.demandMw, coal.output / coal.count);
}

function canSpare(supplyMw: number, demandMw: number, plantMw: number): boolean {
  return supplyMw - plantMw >= demandMw * AI_CLIMATE_WORKS.reserve;
}

function overAnyPromise(ctx: WorldContext, civ: Civilization): boolean {
  return Object.values(civ.diplomacyStandings ?? {}).some((st) => {
    const status = pledgeStatus(ctx, civ, st);
    return status !== null && status.state !== 'kept';
  });
}

/** One look at a computer-run city's climate works; `ownTiles` are its built tiles. Returns the plants swapped (0 or 1). */
export function stepAiClimateWorks(ctx: WorldContext, civ: Civilization, ownTiles: readonly Tile[]): number {
  if ((ctx.totalTicks + civ.id) % AI_CLIMATE_WORKS.everyTicks !== 0 || !hasClimatePledge(civ)) return 0;
  if (realmNetCarbon(ctx, civ.id) <= AI_CLIMATE_WORKS.cleanNet) return 0;

  let plant: Tile | undefined;
  for (const t of ownTiles) {
    if (t.structure !== 'power_plant' || t.ownerCivId !== civ.id || t.buildProgress < 100 || t.onFire > 0) continue;
    if (isMultiTile(t) && !isMultiTilePrimary(t)) continue;
    plant = t;
    break;
  }
  if (!plant) {
    passCleanAirLaw(ctx, civ);
    return 0;
  }

  const power = civ.utilityLedger?.power;
  const wind = STRUCTURE_DEFS.wind_turbine;
  if (civ.era < wind.minEra) return 0;
  if (!power || !canSpare(power.supplyMw, power.demandMw, powerSourceCapacityMw(ctx, civ, plant))) return 0;
  if (civ.gold < wind.goldCost + AI_CLIMATE_WORKS.goldKept || civ.wood < wind.woodCost || civ.stone < wind.stoneCost) return 0;
  civ.gold -= wind.goldCost;
  civ.wood -= wind.woodCost;
  civ.stone -= wind.stoneCost;
  const { x, y } = plant;
  ctx.destroyStructureAt(x, y, false);
  const site = ctx.tiles[y][x];
  placeAiStructure(ctx, civ, site, 'wind_turbine', { link: false });
  // The lot already has its road and grid lines, so only the turbine itself is left to finish: it feeds the block at once.
  site.buildProgress = 80;
  return 1;
}

function passCleanAirLaw(ctx: WorldContext, civ: Civilization): void {
  if (civ.ordinances?.clean_air || !civ.ordinances || !overAnyPromise(ctx, civ)) return;
  const law = ORDINANCE_DEFS.clean_air;
  const upkeep = law.baseUpkeep + law.perPopUpkeep * civ.population;
  if (civ.gold < upkeep * AI_CLIMATE_WORKS.lawReserveTicks) return;
  civ.ordinances.clean_air = true;
  ctx.addChronicle(`🌿 ${civ.name} passed the Clean Air law to keep its climate promise.`, 'info', civ.capital ?? undefined);
}
