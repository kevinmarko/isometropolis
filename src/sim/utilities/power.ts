/**
 * Power generation (workstream A, see docs/features/utilities-overhaul.md section 2 "Power").
 *
 * Rated MW per source type, weather / night / fuel modifiers, per-tick fuel billing, nuclear meltdowns with
 * long-lived fallout, and the AI's choice of what to build. Everything here is O(power sources): the per-tile
 * citySystems pass only calls `powerSourceCapacityMw` for finished sources, and `falloutPollution` for ruins.
 *
 * Determinism / saves: no Math.random and no per-civ state outside saved fields. Fuel affordability is read
 * straight from `civ.gold`; meltdown rolls are a pure hash of (tick, tile), so they never advance `ctx.rng`.
 * Fallout is the saved tile field `falloutUntil` (tick the fallout ends) on the primary tile of the ruins.
 */
import type { Civilization, StructureType, Tile, WorldClimate, WorldContext } from '../../types.ts';
import {
  STRUCTURE_DEFS,
  getDepartmentBudgetMult,
  getFixedMultiTileDims,
  getMultiTileSize,
  lotCapacityMult,
  lotRadiusMult,
  OIL_PRICE_GOLD,
  oilPriceGold,
  RESERVE_OIL_VALUE_MULT,
  withinFootprintRadius,
} from '../constants.ts';
import { isCrisisEnabled } from '../crisisSettings.ts';
import { powerPlantCapacityMw } from '../gridCrises.ts';
import { getNightModifiers, hydroSeasonFactor } from '../seasons.ts';
import { isPowerSourceType } from './common.ts';
import { computeFloodDamHydroMw } from '../canalsAndFlood.ts';
import { computeHydroDamPowerMW } from '../hydro.ts';
import { incineratorMw, plasmaGasifierMw } from './waste.ts';
import { ecoArcologyYield } from '../cleanTech/ecoArcology.ts';
import { hasDomesticCoalFeed, hasRefinedFuelSupply } from '../businessEcosystem.ts';
import { hpVisualCrossed } from '../war/damageBucket.ts';

function eraIndex(era: number): 1 | 2 | 3 {
  const e = Math.round(Number.isFinite(era) ? era : 1);
  return (e <= 1 ? 1 : e >= 3 ? 3 : 2) as 1 | 2 | 3;
}

// ---- Final tuned numbers (rebalanced for 50k-scale cities) ----
const GAS_MW: Record<1 | 2 | 3, number> = { 1: 0, 2: 360, 3: 1000 };
const WIND_MW: Record<1 | 2 | 3, number> = { 1: 25, 2: 60, 3: 100 };
const SOLAR_MW = 900;
const NUCLEAR_MW = 3200;
const FUSION_MW = 4800;

/** Wind: hills (elevation >= 2), Winter, Summer, and a small deterministic gust noise. */
export const WIND_HILL_MULT = 1.35;
export const WIND_WINTER_MULT = 1.2;
export const WIND_SUMMER_MULT = 0.85;
export const WIND_NOISE = 0.06;
/** Solar: integrated battery storage holds a 35% output floor at night; Winter has short, weak days. */
export const SOLAR_NIGHT_STORAGE_FRAC = 0.35;
export const SOLAR_WINTER_MULT = 0.65;
/**
 * Offshore wind (clean-tech megaprojects): a steadier, stronger wind than the land turbines get. Era III only, so one
 * rating. Its gust swing is half a land turbine's (`OFFSHORE_GUST_DAMP`), Winter storms feed it (x1.15) and calm
 * Summers starve it a little (x0.9); there are no hills at sea.
 */
export const OFFSHORE_MW = 100;
export const OFFSHORE_GUST_DAMP = 0.5;
export const OFFSHORE_WINTER_MULT = 1.15;
export const OFFSHORE_SUMMER_MULT = 0.9;
/** With the `disasters` crisis on, a storm over a farm takes this share of its max HP per tick; calm ticks repair a smaller share. */
export const OFFSHORE_STORM_DAMAGE_FRAC = 0.02;
export const OFFSHORE_REPAIR_FRAC = 0.01;
/**
 * Heliostat solar tower (clean-tech megaprojects): 1,400 MW in full sun, scaled by how sunny the world's climate is, cut
 * in Winter, and held at 55% overnight by molten-salt storage (a solar farm's batteries hold 35%).
 */
export const HELIO_MW = 1400;
export const HELIO_NIGHT_FRAC = 0.55;
export const HELIO_WINTER_MULT = 0.7;
export const HELIO_CLIMATE_MULT: Readonly<Record<WorldClimate, number>> = {
  arid: 1.25,
  tropical: 1,
  mediterranean: 1,
  temperate: 0.8,
  nordic: 0.55,
};
/** The mirror field's glare: land value this much lower within this many tiles of the tower (read by citySystems' stamp pass). */
export const HELIO_GLARE_RADIUS = 3;
export const HELIO_GLARE_LAND_VALUE = -4;
/** Gold burned per gas plant per tick, by era (0 in Age I: it cannot be built). */
export const GAS_FUEL_GOLD: Record<1 | 2 | 3, number> = { 1: 0, 2: 0.6, 3: 1.2 };
/** Gold upkeep per nuclear plant per tick. */
export const NUCLEAR_UPKEEP_GOLD = 4.0;
/** Gold upkeep per fusion reactor per tick (clean endgame energy). */
export const FUSION_UPKEEP_GOLD = 5.0;
/** Meltdown: only with the `disasters` crisis on; per plant per tick. */
export const MELTDOWN_HP_FRAC = 0.4;
export const MELTDOWN_BUDGET_MULT = 0.7;
export const MELTDOWN_CHANCE_DAMAGED = 0.004;
export const MELTDOWN_CHANCE_UNDERFUNDED = 0.0025;
/** Fallout: pollution peak and how many ticks it lasts (fading linearly), radius 10. */
export const FALLOUT_PEAK = 70;
export const FALLOUT_TICKS = 1500;
export const FALLOUT_RADIUS = 10;
/** Base wireless power aura radii (tiles) before multi-tile lotRadiusMult scaling. */
export const POWER_PLANT_RADIUS = 4;
export const SUBSTATION_RADIUS = 6;
export const ROAD_POWER_RADIUS = 3;

export type PowerFootprintTile = Pick<
  Tile,
  'structure' | 'multiTileOrigin' | 'multiTileSize' | 'buildingRot'
>;

/** Lot-scaled plant units contributed by a drag-sizable `power_plant` (1.0 for 1x1, 3.55 for 2x2, etc.). */
export function powerPlantLotUnits(t: PowerFootprintTile): number {
  const sz = getMultiTileSize(t);
  return lotCapacityMult('power_plant', sz.w, sz.h);
}

/** Lot-scaled relay units contributed by a drag-sizable `substation`. */
export function substationLotUnits(t: PowerFootprintTile): number {
  const sz = getMultiTileSize(t);
  return lotCapacityMult('substation', sz.w, sz.h);
}

/** Local wireless power reach (tiles) for a power source or substation primary tile, scaled by `lotRadiusMult`. */
export function powerWirelessRadius(t: PowerFootprintTile): number {
  const sz = getMultiTileSize(t);
  if (t.structure === 'substation') {
    return Math.round(SUBSTATION_RADIUS * lotRadiusMult('substation', sz.w, sz.h));
  }
  if (isPowerSourceType(t.structure)) {
    return Math.round(POWER_PLANT_RADIUS * lotRadiusMult(t.structure, sz.w, sz.h));
  }
  return ROAD_POWER_RADIUS;
}

/** True when tile `(tx, ty)` lies within `sourceTile`'s multi-tile wireless power footprint radius. */
export function tileWithinPowerReach(
  tx: number,
  ty: number,
  sourceTile: Pick<Tile, 'x' | 'y' | 'structure' | 'multiTileOrigin' | 'multiTileSize' | 'buildingRot'>
): boolean {
  const sz = getMultiTileSize(sourceTile);
  const ox = sourceTile.multiTileOrigin?.x ?? sourceTile.x;
  const oy = sourceTile.multiTileOrigin?.y ?? sourceTile.y;
  return withinFootprintRadius(tx, ty, ox, oy, sz.w, sz.h, powerWirelessRadius(sourceTile));
}

/** Deterministic [0, 1) hash of (tick, salt); same recipe as disasters.ts `stormRoll`, so it never touches ctx.rng. */
function hashRoll(tick: number, salt: number): number {
  let h = (Math.imul(tick | 0, 374761393) + Math.imul(salt | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** Wind gust factor in [1 - WIND_NOISE, 1 + WIND_NOISE]; constant for 4 ticks so it reads as weather, not static. */
export function windGust(ctx: WorldContext, t: Tile): number {
  const r = hashRoll(((ctx.totalTicks ?? 0) >> 2) | 0, 7919 + t.y * 4096 + t.x);
  return 1 + (r * 2 - 1) * WIND_NOISE;
}

/** Wind output factor before the gust (hills and season). */
export function windSeasonFactor(ctx: WorldContext, t: Tile): number {
  let m = t.elevation >= 2 ? WIND_HILL_MULT : 1;
  if (ctx.season === 'Winter') m *= WIND_WINTER_MULT;
  else if (ctx.season === 'Summer') m *= WIND_SUMMER_MULT;
  return m;
}

/** Solar output factor: integrated battery storage provides SOLAR_NIGHT_STORAGE_FRAC at night, weak in Winter. */
export function solarFactor(ctx: WorldContext): number {
  const day = 1 - getNightModifiers(ctx.dayTime).nightFactor;
  return (SOLAR_NIGHT_STORAGE_FRAC + (1 - SOLAR_NIGHT_STORAGE_FRAC) * day) * (ctx.season === 'Winter' ? SOLAR_WINTER_MULT : 1);
}

/** Offshore wind gust: the land turbines' gust with half the swing (same hash, so it is deterministic per tick and tile). */
export function offshoreGust(ctx: WorldContext, t: Tile): number {
  return 1 + (windGust(ctx, t) - 1) * OFFSHORE_GUST_DAMP;
}

/** Offshore wind output factor before the gust: Winter storms feed it, a calm Summer starves it. */
export function offshoreSeasonFactor(ctx: WorldContext): number {
  if (ctx.season === 'Winter') return OFFSHORE_WINTER_MULT;
  if (ctx.season === 'Summer') return OFFSHORE_SUMMER_MULT;
  return 1;
}

/** How much sun the world's climate gets: the heliostat's climate multiplier (an unset or unknown climate is temperate). */
export function heliostatClimateMult(ctx: WorldContext): number {
  const c = ctx.climate;
  return c !== undefined && Object.prototype.hasOwnProperty.call(HELIO_CLIMATE_MULT, c)
    ? HELIO_CLIMATE_MULT[c]
    : HELIO_CLIMATE_MULT.temperate;
}

/** Heliostat day / night / season factor (climate is separate): molten salt holds HELIO_NIGHT_FRAC overnight, Winter x0.7. */
export function heliostatFactor(ctx: WorldContext): number {
  const day = 1 - getNightModifiers(ctx.dayTime).nightFactor;
  return (HELIO_NIGHT_FRAC + (1 - HELIO_NIGHT_FRAC) * day) * (ctx.season === 'Winter' ? HELIO_WINTER_MULT : 1);
}

/** Gold per tick one gas plant burns for this civ's era. */
export function gasFuelGold(civ: Civilization): number {
  return GAS_FUEL_GOLD[eraIndex(civ.era)];
}

/**
 * Tons of oil this civ's gas plants may burn: only the player's own city, and only one that has an oil stock at all
 * (`oil === undefined` is a legacy save, a computer civ never holds any). Same gate as the derrick's pump.
 * [feat-resource-deposits-oil]
 */
function burnableOilTons(ctx: WorldContext, civ: Civilization): number {
  if (civ.oil === undefined || civ.id !== ctx.chosenCivId) return 0;
  return Number.isFinite(civ.oil) && civ.oil > 0 ? civ.oil : 0;
}

/**
 * What one gas plant spends this tick: its fuel is paid from the oil stock first (at `oilGoldPerTon` gold a ton), then
 * from gold. Returns `null` when oil and gold together cannot cover it (nothing is spent). With no oil it is the old
 * all-gold bill. Oil can only lower the gold a plant costs; it is never needed. [feat-resource-deposits-oil]
 */
export function payGasFuel(
  fuelGold: number,
  gold: number,
  oilTons: number,
  oilGoldPerTon: number
): { gold: number; oilTons: number } | null {
  const oilAvail = oilGoldPerTon > 0 && oilTons > 0 ? oilTons : 0;
  if (gold + oilAvail * oilGoldPerTon < fuelGold - 1e-9) return null;
  const burn = oilAvail > 0 ? Math.min(oilAvail, Math.max(0, fuelGold) / oilGoldPerTon) : 0;
  const rest = fuelGold - burn * oilGoldPerTon;
  return { gold: rest < 1e-12 ? 0 : rest, oilTons: burn };
}

/**
 * How many of the civ's gas plants get fuel this tick. Before this tick's bill it is what the treasury can pay
 * (`floor(gold / fuel)`, with the civ's oil counted at the crude price: the refinery count is not known yet while
 * MW is tallied, and the refined price can only fund at least as many); once billed it is the number actually paid
 * (stored on the civ), so later citySystems passes in the same tick, which see the lower post-bill gold, still agree
 * with what was charged.
 */
export function gasPlantsFueled(ctx: WorldContext, civ: Civilization): number {
  const fuel = gasFuelGold(civ);
  if (fuel <= 0) return Number.POSITIVE_INFINITY;
  if (civ.powerBilledTick === (ctx.totalTicks ?? 0) && civ.gasPlantsFueled !== undefined) return civ.gasPlantsFueled;
  const oil = burnableOilTons(ctx, civ);
  if (oil <= 0) return Math.max(0, Math.floor(civ.gold / fuel));
  const oilValuePerTon =
    oilPriceGold(hasRefinedFuelSupply(civ)) * (civ.oilTradePolicy === 'reserve' ? RESERVE_OIL_VALUE_MULT : 1.0);
  return Math.max(0, Math.floor((civ.gold + oil * oilValuePerTon) / fuel + 1e-12));
}

export function coalPowerBonusMult(civ: Pick<Civilization, 'businessEcosystem'> | undefined): number {
  return hasDomesticCoalFeed(civ) ? 1.12 : 1.0;
}

/**
 * Rated MW (before the Utilities budget) of one finished power source on tile `t` (its primary tile for
 * multi-tile plants). Returns 0 for non-sources. `power_plant` (coal) keeps the legacy per-age table
 * plus a +12% efficiency boost when an active Coal Mine feeds coal into the supply chain.
 *
 * NOTE: legacy `power_plant` MW is still summed through `acc.powerPlants * powerPlantCapacityMw(era)` in
 * citySystems (so the Colossus / Titan Foundry half-plant bonuses keep working). This function is used for
 * every OTHER source type, and by the ledger for all of them.
 */
export function powerSourceCapacityMw(ctx: WorldContext, civ: Civilization, t: Tile, gasRank = 0): number {
  const e = eraIndex(civ.era);
  switch (t.structure) {
    case 'power_plant': {
      const sz = getMultiTileSize(t);
      return Number(
        (powerPlantCapacityMw(civ.era) * lotCapacityMult('power_plant', sz.w, sz.h) * coalPowerBonusMult(civ)).toFixed(2)
      );
    }
    case 'gas_plant':
      // Only the first `gasPlantsFueled` gas plants (in site order) burn this tick; the rest sit cold. `gasRank`
      // is this plant's 0-based position among the civ's finished gas plants (tickPowerSources bills the same ones).
      return gasRank < gasPlantsFueled(ctx, civ) ? GAS_MW[e] : 0;
    case 'wind_turbine':
      return Number((WIND_MW[e] * windSeasonFactor(ctx, t) * windGust(ctx, t)).toFixed(2));
    case 'solar_farm':
      return Number((SOLAR_MW * solarFactor(ctx)).toFixed(2));
    case 'offshore_wind':
      return Number((OFFSHORE_MW * offshoreSeasonFactor(ctx) * offshoreGust(ctx, t)).toFixed(2));
    case 'heliostat_tower':
      return Number((HELIO_MW * heliostatClimateMult(ctx) * heliostatFactor(ctx)).toFixed(2));
    case 'eco_arcology':
      return ecoArcologyYield(ctx, t).powerMw;
    case 'nuclear_plant':
      return NUCLEAR_MW;
    case 'fusion_reactor':
      return FUSION_MW;
    case 'incinerator':
      return incineratorMw(ctx, civ, t);
    case 'plasma_gasifier':
      return plasmaGasifierMw(t);
    case 'flood_dam':
      return Number((computeFloodDamHydroMw(ctx.tiles, t) * hydroSeasonFactor(ctx.season)).toFixed(2));
    case 'hydro_dam':
      return computeHydroDamPowerMW(ctx.tiles, t.x, t.y, ctx.season);
    default:
      return 0;
  }
}

/** True for zero-carbon / clean renewable power structures (including upland `hydro_dam`). */
export function isCleanPowerStructure(st: StructureType): boolean {
  return (
    st === 'wind_turbine' ||
    st === 'offshore_wind' ||
    st === 'solar_farm' ||
    st === 'heliostat_tower' ||
    st === 'hydro_dam' ||
    st === 'flood_dam' ||
    st === 'nuclear_plant' ||
    st === 'eco_arcology' ||
    st === 'solar_colossus'
  );
}

/** Nominal gold per tick burned as fuel / upkeep by this source (gas plants, nuclear). */
export function powerSourceFuelGold(_ctx: WorldContext, civ: Civilization, t: Tile): number {
  if (t.structure === 'gas_plant') return gasFuelGold(civ);
  if (t.structure === 'nuclear_plant') return NUCLEAR_UPKEEP_GOLD;
  if (t.structure === 'fusion_reactor') return FUSION_UPKEEP_GOLD;
  return 0;
}

// ---- Nuclear meltdown + fallout ----

/** Meltdown chance this tick for a finished nuclear plant (0 when neither neglect condition holds). */
export function meltdownChance(civ: Civilization, t: Tile): number {
  if (t.structure !== 'nuclear_plant') return 0;
  let p = 0;
  if (t.maxHp > 0 && t.hp < t.maxHp * MELTDOWN_HP_FRAC) p += MELTDOWN_CHANCE_DAMAGED;
  if (getDepartmentBudgetMult(civ, 'utilities') < MELTDOWN_BUDGET_MULT) p += MELTDOWN_CHANCE_UNDERFUNDED;
  return p;
}

/** Turns the plant's footprint to ruins and starts the fallout clock on the primary tile. */
export function triggerMeltdown(ctx: WorldContext, t: Tile): void {
  const dims = getFixedMultiTileDims('nuclear_plant') ?? { w: 3, h: 3 };
  const ox = t.multiTileOrigin?.x ?? t.x;
  const oy = t.multiTileOrigin?.y ?? t.y;
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const c = ctx.tiles[oy + dy]?.[ox + dx];
      if (!c || c.structure !== 'nuclear_plant') continue;
      c.structure = 'ruins';
      c.multiTileOrigin = null;
      c.multiTileSize = null;
      c.buildingRot = undefined;
      c.hp = STRUCTURE_DEFS.ruins.maxHp;
      c.maxHp = STRUCTURE_DEFS.ruins.maxHp;
      c.buildProgress = 100;
      c.powered = false;
      c.excavated = true;
      c.ruinArtifactSeed = undefined;
      c.onFire = 0;
      ctx.markTileDirty?.(c.x, c.y, true);
    }
  }
  const prim = ctx.tiles[oy]?.[ox] ?? t;
  prim.falloutUntil = (ctx.totalTicks ?? 0) + FALLOUT_TICKS;
  ctx.addChronicle(`Meltdown! The nuclear plant at (${ox}, ${oy}) has failed and fallout is spreading.`, 'urgent', {
    x: ox,
    y: oy,
  });
}

/** Pollution peak the ruins on `t` still stamp (radius FALLOUT_RADIUS), 0 when there is no fallout. Pure. */
export function falloutPollution(t: Tile, tick: number): number {
  const until = t.falloutUntil;
  if (until === undefined || until <= tick) return 0;
  return (FALLOUT_PEAK * Math.min(FALLOUT_TICKS, until - tick)) / FALLOUT_TICKS;
}

// ---- Per-tick hook ----

/**
 * Per-tick power hook, called once per civ per citySystems pass (which can run several times per tick). It
 * guards on `civ.powerBilledTick`, a SAVED field, so the first pass after loading a save does not bill again.
 * Bills gas fuel for the first `gasPlantsFueled` gas plants (the same ones `powerSourceCapacityMw` lets burn),
 * bills nuclear upkeep (never below 0 gold), and rolls meltdowns.
 */
export function tickPowerSources(
  ctx: WorldContext,
  civ: Civilization,
  sources: ReadonlyArray<Tile>,
  oilGoldPerTon: number = OIL_PRICE_GOLD
): void {
  const tick = ctx.totalTicks ?? 0;
  if (tick <= 0 || civ.powerBilledTick === tick) return;
  const fueledCap = gasPlantsFueled(ctx, civ);
  const disastersOn = isCrisisEnabled(ctx, 'disasters');
  const gasFuel = gasFuelGold(civ);
  let paid = 0;
  let oilBurned = 0;
  let melt: Tile | null = null;
  // Oil pays first (a civ with none, a legacy save or a computer civ bills in gold exactly as before). Read once: it is
  // burned here, once per tick, because the powerBilledTick guard above returns before a second bill.
  const canBurnOil = gasFuel > 0 && burnableOilTons(ctx, civ) > 0;
  const effOilGoldPerTon = oilGoldPerTon * (civ.oilTradePolicy === 'reserve' ? RESERVE_OIL_VALUE_MULT : 1.0);
  // Bill gas fuel before nuclear upkeep so Pass-1 gasPlantsFueled() and post-bill ledger/Pass-2 agree deterministically.
  for (let i = 0; i < sources.length; i++) {
    const t = sources[i];
    if (t.buildProgress < 80 || t.structure !== 'gas_plant') continue;
    if (paid >= fueledCap) continue;
    if (canBurnOil) {
      const stock = civ.oil ?? 0;
      const bill = payGasFuel(gasFuel, civ.gold, stock, effOilGoldPerTon);
      if (!bill) continue;
      civ.gold = Math.max(0, civ.gold - bill.gold);
      civ.oil = Math.max(0, stock - bill.oilTons);
      oilBurned += bill.oilTons;
      paid++;
    } else if (civ.gold >= gasFuel - 1e-9) {
      civ.gold = Math.max(0, civ.gold - gasFuel);
      paid++;
    }
  }
  for (let i = 0; i < sources.length; i++) {
    const t = sources[i];
    if (t.buildProgress < 80) continue;
    if (t.structure === 'fusion_reactor') {
      civ.gold = Math.max(0, civ.gold - FUSION_UPKEEP_GOLD);
      continue;
    }
    if (t.structure !== 'nuclear_plant') continue;
    civ.gold = Math.max(0, civ.gold - NUCLEAR_UPKEEP_GOLD);
    if (disastersOn && melt === null) {
      const p = meltdownChance(civ, t);
      if (p > 0 && hashRoll(tick, 104729 + t.y * 4096 + t.x) < p) melt = t;
    }
  }
  stepOffshoreStorms(ctx, civ, sources, disastersOn);
  civ.powerBilledTick = tick;
  civ.gasPlantsFueled = gasFuel > 0 ? paid : undefined;
  civ.gasOilBurnedTons = civ.oil === undefined ? undefined : oilBurned;
  if (melt) triggerMeltdown(ctx, melt);
}

// ---- Offshore wind vs. storms ----

/** True when a storm or tornado cell covers the centre of the lot (same reach as the flood pass in disasters.ts). */
function stormOverLot(ctx: WorldContext, t: Tile): boolean {
  const cells = ctx.weather;
  if (!cells || cells.length === 0) return false;
  const sz = getMultiTileSize(t);
  const cx = t.x + sz.w / 2;
  const cy = t.y + sz.h / 2;
  for (let i = 0; i < cells.length; i++) {
    const w = cells[i];
    if ((w.type !== 'storm' && w.type !== 'tornado') || !(w.duration > 0)) continue;
    if (Math.hypot(cx - w.x, cy - w.y) <= w.radius + 0.75) return true;
  }
  return false;
}

/**
 * With the `disasters` crisis on, a storm cell over an offshore wind farm batters it (OFFSHORE_STORM_DAMAGE_FRAC of its
 * max HP a tick); a farm that is not under a storm repairs itself (OFFSHORE_REPAIR_FRAC a tick), so one storm is a
 * setback and only a long one wrecks it. A wrecked farm leaves open water. Deterministic (the storm cell is the dice)
 * and it only walks the civ's power sites, so it costs nothing in a city without offshore wind. Called once per tick
 * per civ from `tickPowerSources`.
 */
function stepOffshoreStorms(
  ctx: WorldContext,
  civ: Civilization,
  sources: ReadonlyArray<Tile>,
  disastersOn: boolean
): void {
  for (let i = 0; i < sources.length; i++) {
    const t = sources[i];
    if (t.structure !== 'offshore_wind' || t.buildProgress < 80 || !(t.maxHp > 0)) continue;
    const stormy = disastersOn && stormOverLot(ctx, t);
    const beforeHp = t.hp;
    const wasUntouched = t.hp >= t.maxHp;
    if (stormy) {
      t.hp -= Math.max(1, Math.ceil(t.maxHp * OFFSHORE_STORM_DAMAGE_FRAC));
      if (t.hp <= 0) {
        const { x, y } = t;
        ctx.destroyStructureAt(x, y, true);
        if (civ.id === ctx.chosenCivId) {
          ctx.addChronicle(
            `A storm wrecked the offshore wind farm at (${x}, ${y}). Build a new one once the weather clears.`,
            'urgent',
            { x, y }
          );
        }
        continue;
      }
      if (wasUntouched && civ.id === ctx.chosenCivId) {
        ctx.addChronicle(
          `A storm is battering the offshore wind farm at (${t.x}, ${t.y}). It repairs itself once the weather clears.`,
          'warn',
          { x: t.x, y: t.y }
        );
      }
    } else if (t.hp < t.maxHp) {
      t.hp = Math.min(t.maxHp, t.hp + Math.max(1, Math.ceil(t.maxHp * OFFSHORE_REPAIR_FRAC)));
    } else {
      continue;
    }
    // The 3D view changes its look when crossing damage/battered thresholds.
    if (hpVisualCrossed(beforeHp, t.hp, t.maxHp)) ctx.markTileDirty?.(t.x, t.y);
  }
}

// ---- AI ----

/** The non-coal generators (gas, wind, solar, nuclear, plasma): the AI counts them as plants. */
export function isAltPowerPlant(st: StructureType): boolean {
  return (
    st === 'gas_plant' ||
    st === 'wind_turbine' ||
    st === 'offshore_wind' ||
    st === 'solar_farm' ||
    st === 'heliostat_tower' ||
    st === 'nuclear_plant' ||
    st === 'plasma_gasifier' ||
    st === 'flood_dam' ||
    st === 'hydro_dam' ||
    st === 'eco_arcology' ||
    st === 'incinerator'
  );
}

/**
 * Computer / auto-build choice of WHAT power source to build when the grid is short. Called from one line in
 * civAi.chooseAiBuild with its `pick` callback. It tries, best first: nuclear (rich, Age III, budget healthy),
 * solar (Age III, up to 3+), plasma_gasifier (Age III only when city waste pressure or clean-grid waste demand
 * warrants it), wind (Age II+, preferred when air is dirty or gold is thin), gas (Age II+, with a gold cushion),
 * then the legacy coal plant. It never stacks a second new plant while one is unfinished. With `climatePledge` (the
 * city is in a Climate Accord) clean sources come first and coal or gas is only the last way to avoid a blackout.
 */
export function pickAiPowerSource(
  pick: (t: StructureType, cond: boolean | (() => boolean)) => void,
  civ: Civilization,
  era: number,
  avgPollution: number,
  skip: ReadonlySet<StructureType> | undefined,
  pending: Partial<Record<StructureType, number>>,
  unfinished: Partial<Record<StructureType, number>>,
  cond: boolean,
  noFossil = false,
  climatePledge = false
): void {
  if (!cond) return;
  const have: Partial<Record<StructureType, number>> = {};
  const lines = civ.utilityLedger?.power.sources;
  if (lines) for (let i = 0; i < lines.length; i++) have[lines[i].structure] = lines[i].count;
  const kinds: StructureType[] = ['gas_plant', 'wind_turbine', 'solar_farm', 'nuclear_plant', 'plasma_gasifier'];
  let building = 0;
  for (const k of kinds) building += (pending[k] ?? 0) + (unfinished[k] ?? 0);
  const n = (k: StructureType): number => (have[k] ?? 0) + (pending[k] ?? 0) + (unfinished[k] ?? 0);
  const gold = civ.gold;
  const dirty = avgPollution >= 14;
  const budgetOk = getDepartmentBudgetMult(civ, 'utilities') >= 0.85;
  if (building === 0) {
    const order: StructureType[] = [];
    const maxNuclear = Math.max(2, Math.ceil(civ.population / 20000));
    const maxSolar = Math.max(3, Math.ceil(civ.population / 10000));
    const maxWind = Math.max(4, Math.ceil(civ.population / 6000));
    const maxPlasma = Math.max(1, Math.ceil(civ.population / 15000));
    const wasteDemand = civ.wasteDemandPerTick ?? 0;
    const wasteBacklog = civ.utilityLedger?.waste.backlog ?? 0;
    const cleanGridWantsPlasma =
      (dirty || Boolean(civ.ordinances?.clean_air) || Boolean(civ.ordinances?.zero_waste)) &&
      (wasteDemand >= 120 || wasteBacklog >= 60);
    const highWasteWantsPlasma = wasteDemand >= 450 || wasteBacklog >= 150;

    if (!noFossil && era >= 3 && gold >= 500 && budgetOk && n('nuclear_plant') < maxNuclear) order.push('nuclear_plant');
    if (era >= 3 && gold >= 140 && n('solar_farm') < maxSolar) order.push('solar_farm');
    if (
      !noFossil &&
      era >= 3 &&
      gold >= 180 &&
      n('plasma_gasifier') < maxPlasma &&
      (highWasteWantsPlasma || cleanGridWantsPlasma)
    ) {
      order.push('plasma_gasifier');
    }
    const wind = (noFossil || era >= 2) && n('wind_turbine') < maxWind;
    const gas = !noFossil && !climatePledge && era >= 2 && gold >= 200 && !dirty;
    if (noFossil || dirty || gold < 120) {
      if (wind) order.push('wind_turbine');
      if (gas) order.push('gas_plant');
    } else {
      if (gas) order.push('gas_plant');
      if (wind) order.push('wind_turbine');
    }
    for (const k of order) {
      if (!skip || !skip.has(k)) {
        pick(k, true);
        return;
      }
    }
  }
  // A city that promised to cut its carbon puts up wind turbines where it would have added coal plants: they reach as far.
  // It turns to gas or coal only when there is no room for one and the lights would go out.
  if (climatePledge) {
    if (era >= 2 && !skip?.has('wind_turbine')) return pick('wind_turbine', true);
    if ((civ.utilityPeakReport?.powerLoadPct ?? 0) < 98) return;
    pick('gas_plant', era >= 2 && gold >= 200);
  }
  if (!noFossil) {
    pick('power_plant', true);
  }
}

/** Pure query wrapper around `pickAiPowerSource` returning the chosen `StructureType` (or null when `cond` is false). */
export function aiPowerBuildWanted(
  civ: Civilization,
  era: number,
  avgPollution = 0,
  skip?: ReadonlySet<StructureType>,
  pending: Partial<Record<StructureType, number>> = {},
  unfinished: Partial<Record<StructureType, number>> = {},
  cond = true,
  climatePledge = false
): StructureType | null {
  let chosen: StructureType | null = null;
  pickAiPowerSource(
    (st, ok) => {
      if (chosen === null && (typeof ok === 'function' ? ok() : ok)) chosen = st;
    },
    civ,
    era,
    avgPollution,
    skip,
    pending,
    unfinished,
    cond,
    false,
    climatePledge
  );
  return chosen;
}
