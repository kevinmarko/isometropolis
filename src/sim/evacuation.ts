/**
 * Disaster Preparedness & Active Evacuation Engine (CS1 Natural Disasters style).
 *
 * Pure helpers + evacuation toggle wired into:
 * - `deathcare.ts` (`evacuationDeathcareMultiplier` cuts `disasterDrag` up to -85%)
 * - `ai/civEconomy.ts` (`evacuationEconomyModifiers` imposes -35% C/I output & 8G/t upkeep while evacuating)
 * - `units/citizens.ts` & `render3d/dynamic/pedestrians.ts` (`findNearestEmergencyShelter` steering)
 * - `telegraphedDisasters.ts` (radar/buoy lead-time bonuses + auto stand-down on recovery)
 * - `engine.ts` (`setCrisisSettings` stand-down when `disasters` is turned off)
 */
import type { Civilization, Coord, EvacuationReport, Tile, WorldContext } from '../types.ts';
import { getMultiTileSize, isMultiTilePrimary } from './constants.ts';
import { isCrisisEnabled } from './crisisSettings.ts';

export const EMERGENCY_SHELTER_BEDS_PER_LEVEL = 500;
export const EMERGENCY_OPS_FALLBACK_BEDS = 150;
export const EVAC_UPKEEP_GOLD_PER_TICK = 8;
export const EVAC_OUTPUT_MULT = 0.65;

export function emergencyShelterBeds(t: Pick<Tile, 'structure' | 'level'>): number {
  if (t.structure === 'emergency_ops_center') return EMERGENCY_OPS_FALLBACK_BEDS;
  if (t.structure !== 'emergency_shelter') return 0;
  const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
  return EMERGENCY_SHELTER_BEDS_PER_LEVEL * lv;
}

/** True when a shelter is built and road-connected (backup battery keeps it open during disasters). */
export function isEmergencyShelterOperational(t: Tile): boolean {
  if (t.buildProgress < 100 || !isMultiTilePrimary(t)) return false;
  if (t.structure !== 'emergency_shelter' && t.structure !== 'emergency_ops_center') return false;
  return t.roadConnected !== false;
}

/** Evaluates a civ's evacuation readiness, shelter capacity, warning lead-time bonus, and active trade-offs. */
export function evaluateCivEvacuation(
  ctx: Pick<WorldContext, 'crisisSettings'> & Partial<Pick<WorldContext, 'activeDisaster'>>,
  civ: Civilization,
  ownedTiles: readonly Tile[]
): EvacuationReport {
  let shelterBeds = 0;
  let shelterCount = 0;
  let radarCount = 0;
  let buoyCount = 0;

  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.buildProgress < 100 || !isMultiTilePrimary(t)) continue;
    if (t.structure === 'early_warning_radar' && t.powered !== false) radarCount++;
    else if (t.structure === 'tsunami_buoy') buoyCount++;
    else if (isEmergencyShelterOperational(t)) {
      if (t.structure === 'emergency_shelter') shelterCount++;
      shelterBeds += emergencyShelterBeds(t);
    }
  }

  const pop = Math.max(0, Math.round(civ.population || 0));
  const active = Boolean(civ.evacuationActive && isCrisisEnabled(ctx, 'disasters'));
  const coverageRatio = pop > 0 ? Math.min(1, shelterBeds / pop) : shelterBeds > 0 ? 1 : 0;
  const shelterCoveragePct = Math.round(coverageRatio * 100);
  const shelteredCitizens = active ? Math.min(pop, shelterBeds) : 0;
  const casualtyReductionPct = active ? Math.round(85 * coverageRatio) : 0;
  const warningBonusTicks = Math.min(10, radarCount * 3 + buoyCount * 4);
  const upkeepGoldPerTick = active ? EVAC_UPKEEP_GOLD_PER_TICK : 0;

  const summary = active
    ? shelterBeds > 0
      ? `Evacuation active: ${shelteredCitizens.toLocaleString()} / ${pop.toLocaleString()} sheltered (-${casualtyReductionPct}% casualties · -35% C/I · ${upkeepGoldPerTick}🪙/t).`
      : 'Evacuation active with no shelters! Build an Emergency Shelter (2×2) to protect citizens.'
    : shelterBeds > 0
      ? `Ready: ${shelterBeds.toLocaleString()} shelter beds (${shelterCoveragePct}% pop) · +${warningBonusTicks}t early warning.`
      : 'Build Early Warning Radars, Tsunami Buoys, and Emergency Shelters to prepare for disasters.';

  const report: EvacuationReport = {
    active,
    shelterBeds,
    shelteredCitizens,
    shelterCoveragePct,
    casualtyReductionPct,
    radarCount,
    buoyCount,
    shelterCount,
    warningBonusTicks,
    upkeepGoldPerTick,
    summary,
  };
  civ.evacuationReport = report;
  return report;
}

/** Multiplier on `deathcare.ts` `disasterDrag` (1.0 normally, down to 0.15 when fully sheltered & evacuating). */
export function evacuationDeathcareMultiplier(
  ctx: Pick<WorldContext, 'crisisSettings'>,
  civ: Pick<Civilization, 'evacuationActive' | 'evacuationReport'>
): number {
  if (!civ.evacuationActive || !isCrisisEnabled(ctx, 'disasters')) return 1.0;
  const cov = (civ.evacuationReport?.shelterCoveragePct ?? 0) / 100;
  return Math.max(0.15, Number((1 - 0.85 * cov).toFixed(3)));
}

/** Economy trade-off while an Evacuation Order is active (strictly neutral otherwise). */
export function evacuationEconomyModifiers(
  ctx: Pick<WorldContext, 'crisisSettings'>,
  civ: Pick<Civilization, 'evacuationActive' | 'evacuationReport'>
): { outputMult: number; upkeepGoldPerTick: number; healthDrainMult: number } {
  if (!civ.evacuationActive || !isCrisisEnabled(ctx, 'disasters')) {
    return { outputMult: 1, upkeepGoldPerTick: 0, healthDrainMult: 1 };
  }
  const cov = (civ.evacuationReport?.shelterCoveragePct ?? 0) / 100;
  return {
    outputMult: EVAC_OUTPUT_MULT,
    upkeepGoldPerTick: EVAC_UPKEEP_GOLD_PER_TICK,
    healthDrainMult: Math.max(0.3, Number((1 - 0.7 * cov).toFixed(3))),
  };
}

/** Deterministic lookup for the nearest operational Emergency Shelter (or Ops Center fallback). */
export function findNearestEmergencyShelter(
  tiles: Tile[][] | undefined,
  civId: number,
  fromX: number,
  fromY: number,
  maxRadius = 40
): Coord | null {
  if (!tiles || tiles.length === 0) return null;
  const H = tiles.length;
  const W = tiles[0]?.length ?? 0;
  const y0 = Math.max(0, Math.floor(fromY - maxRadius));
  const y1 = Math.min(H - 1, Math.ceil(fromY + maxRadius));
  const x0 = Math.max(0, Math.floor(fromX - maxRadius));
  const x1 = Math.min(W - 1, Math.ceil(fromX + maxRadius));
  let bestDistSq = maxRadius * maxRadius + 1;
  let best: Coord | null = null;
  for (let y = y0; y <= y1; y++) {
    const row = tiles[y];
    for (let x = x0; x <= x1; x++) {
      const t = row[x];
      if (!t || t.ownerCivId !== civId || !isEmergencyShelterOperational(t)) continue;
      const sz = getMultiTileSize(t);
      const cx = (t.multiTileOrigin?.x ?? t.x) + (sz.w - 1) * 0.5;
      const cy = (t.multiTileOrigin?.y ?? t.y) + (sz.h - 1) * 0.5;
      const dSq = (cx - fromX) * (cx - fromX) + (cy - fromY) * (cy - fromY);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = { x: Math.round(cx), y: Math.round(cy) };
      }
    }
  }
  return best;
}

/** Orders or cancels a citywide evacuation with plain-language Chronicle feedback. */
export function toggleCityEvacuation(
  ctx: WorldContext,
  civId?: number,
  nextState?: boolean
): { ok: boolean; active: boolean; message: string } {
  const civ = ctx.getCiv(civId ?? ctx.chosenCivId);
  if (!civ || !civ.isAlive) {
    return { ok: false, active: false, message: 'No active city.' };
  }
  if (!isCrisisEnabled(ctx, 'disasters') && nextState !== false) {
    return { ok: false, active: false, message: 'Disasters are disabled in Crisis Settings.' };
  }
  const target = nextState !== undefined ? nextState : !civ.evacuationActive;
  civ.evacuationActive = target;
  // Refresh quick report from owned tiles
  const owned: Tile[] = [];
  for (let y = 0; y < ctx.tiles.length; y++) {
    const row = ctx.tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (t.ownerCivId === civ.id) owned.push(t);
    }
  }
  const rep = evaluateCivEvacuation(ctx, civ, owned);
  if (target) {
    const msg =
      rep.shelterBeds > 0
        ? `🚨 Evacuation ordered! Citizens heading to Emergency Shelters (${rep.shelteredCitizens.toLocaleString()} sheltered · -${rep.casualtyReductionPct}% casualties).`
        : '🚨 Evacuation ordered — build Emergency Shelters (2×2) to protect citizens!';
    ctx.addChronicle(msg, 'urgent', civ.capital ?? undefined);
    return { ok: true, active: true, message: msg };
  }
  const msg = '✅ All Clear: Evacuation lifted; citizens are returning to homes and workplaces.';
  ctx.addChronicle(msg, 'good', civ.capital ?? undefined);
  return { ok: true, active: false, message: msg };
}
