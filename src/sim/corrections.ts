/**
 * Prison & Rehabilitation Custody Loop (CS2 style).
 *
 * Modeled directly after `sim/homelessness.ts`:
 * - Resolved police crime incidents (`incidents.ts:resolveIncident`) call `recordCrimeArrest`.
 * - Active `prison` (2x2 Age II+, 80 inmates/lv) & `rehab_center` (2x1 Age III, 40 residents/lv) require road, water, and
 *   (Era II+) power. Both share the paid Lv 1->4 upgrade path (`SOCIAL_UPGRADEABLE_STRUCTURES`).
 * - Low-crime / small towns (< 100 pop) stay completely neutral (zero phantom inmates or penalties).
 * - Overcrowded custody drives mild recidivism crime pressure & mood drag; `rehab_center` diverts arrests into recovery
 *   and lowers repeat crime.
 */
import type { Civilization, CorrectionsReport, Tile, WorldContext } from '../types.ts';
import {
  getDepartmentBudgetMult,
  getMultiTileSize,
  isMultiTilePrimary,
} from './constants.ts';
import { isRoadPassable } from './maritime.ts';

export const CORRECTIONS_MIN_POP = 100;
export const PRISON_CAPACITY_PER_LEVEL = 80;
export const REHAB_CAPACITY_PER_LEVEL = 40;
export const CORRECTIONS_MAX_MOOD_PENALTY = 6;

export function prisonLotCapacity(t: Pick<Tile, 'level'>, budgetMult = 1): number {
  const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
  return Math.round(PRISON_CAPACITY_PER_LEVEL * lv * budgetMult);
}

export function rehabLotCapacity(t: Pick<Tile, 'level'>, budgetMult = 1): number {
  const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
  return Math.round(REHAB_CAPACITY_PER_LEVEL * lv * budgetMult);
}

export type CorrectionsUtility = 'road' | 'water' | 'power';

function facilityHasRoad(tiles: Tile[][] | undefined, t: Tile): boolean {
  if (t.roadConnected) return true;
  if (!tiles || tiles.length === 0) return false;
  const ox = t.multiTileOrigin ? t.multiTileOrigin.x : t.x;
  const oy = t.multiTileOrigin ? t.multiTileOrigin.y : t.y;
  const { w, h } = getMultiTileSize(t);
  for (let dy = -1; dy <= h; dy++) {
    for (let dx = -1; dx <= w; dx++) {
      if (dx >= 0 && dx < w && dy >= 0 && dy < h) continue;
      if ((dx === -1 || dx === w) && (dy === -1 || dy === h)) continue;
      const nb = tiles[oy + dy]?.[ox + dx];
      if (nb && isRoadPassable(nb)) return true;
    }
  }
  return false;
}

export function correctionsMissingUtilities(
  tiles: Tile[][] | undefined,
  civ: Pick<Civilization, 'era'>,
  t: Tile
): CorrectionsUtility[] {
  const missing: CorrectionsUtility[] = [];
  if (!facilityHasRoad(tiles, t)) missing.push('road');
  if (!t.watered) missing.push('water');
  if ((civ.era ?? 1) >= 2 && !t.powered) missing.push('power');
  return missing;
}

/**
 * Called by `resolveIncident` (`src/sim/incidents.ts`) when police resolve a crime incident.
 * Routes up to 35% of arrests into `rehab_center` capacity when available; remainder enters prison custody.
 */
export function recordCrimeArrest(
  ctx: Pick<WorldContext, 'tiles'>,
  civ: Civilization,
  severity: number
): void {
  const arrests = Math.max(1, Math.round(severity * 2));
  civ.totalArrests = (civ.totalArrests ?? 0) + arrests;

  let rehabCap = civ.correctionsReport?.rehabCapacity ?? 0;
  if (rehabCap === 0 && ctx.tiles) {
    // Fallback quick scan if report not yet computed in a unit test
    const budgetMult = getDepartmentBudgetMult(civ, 'firePolice', 'police');
    for (let y = 0; y < ctx.tiles.length; y++) {
      const row = ctx.tiles[y];
      for (let x = 0; x < row.length; x++) {
        const t = row[x];
        if (
          t.ownerCivId === civ.id &&
          t.structure === 'rehab_center' &&
          t.buildProgress >= 100 &&
          isMultiTilePrimary(t) &&
          correctionsMissingUtilities(ctx.tiles, civ, t).length === 0
        ) {
          rehabCap += rehabLotCapacity(t, budgetMult);
        }
      }
    }
  }

  const curRehab = civ.rehabCount ?? 0;
  const spareRehab = Math.max(0, rehabCap - curRehab);
  const toRehab = spareRehab > 0 ? Math.min(spareRehab, Math.max(1, Math.round(arrests * 0.35))) : 0;
  civ.rehabCount = curRehab + toRehab;
  civ.inmateCount = (civ.inmateCount ?? 0) + (arrests - toRehab);
}

/**
 * Evaluates correctional capacity, rehab throughput, overcrowding, and recidivism crime pressure.
 * Neutral when `population < CORRECTIONS_MIN_POP` or crime is low with no inmates.
 */
export function stepCorrectionsTick(
  ctx: Partial<Pick<WorldContext, 'tiles'>>,
  civ: Civilization,
  ownedTiles: readonly Tile[],
  advanceTick: boolean
): CorrectionsReport {
  const pop = Math.max(0, Math.round(civ.population || 0));
  const budgetMult = getDepartmentBudgetMult(civ, 'firePolice', 'police');
  const rehabMult = getDepartmentBudgetMult(civ, 'educationHealth', 'health');

  let prisonCapacity = 0;
  let rehabCapacity = 0;
  let inactiveFacilityCount = 0;
  let unservicedCoord: { x: number; y: number } | undefined;
  let crimeSum = 0;
  let landCnt = 0;

  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.elevation > 0) {
      crimeSum += t.crimeRisk ?? 0;
      landCnt++;
    }
    if (t.buildProgress < 100 || !isMultiTilePrimary(t)) continue;
    if (t.structure === 'prison' || t.structure === 'rehab_center') {
      const missing = correctionsMissingUtilities(ctx.tiles, civ, t);
      if (missing.length > 0) {
        inactiveFacilityCount++;
        if (!unservicedCoord) unservicedCoord = { x: t.x, y: t.y };
        continue;
      }
      if (t.structure === 'prison') prisonCapacity += prisonLotCapacity(t, budgetMult);
      else rehabCapacity += rehabLotCapacity(t, rehabMult);
    }
  }

  let inmateCount = Math.max(0, Math.round(civ.inmateCount ?? 0));
  let rehabCount = Math.max(0, Math.round(civ.rehabCount ?? 0));
  let rehabilitatedTotal = Math.max(0, Math.round(civ.rehabilitatedTotal ?? 0));
  const avgCrime = landCnt > 0 ? crimeSum / landCnt : 0;

  if (advanceTick && pop >= CORRECTIONS_MIN_POP) {
    // Natural custodial intake only when city crime is genuinely elevated (> 18)
    if (avgCrime > 18) {
      const intake = Math.floor(((avgCrime - 18) * pop) / 2500);
      if (intake > 0) {
        const spareRehab = Math.max(0, rehabCapacity - rehabCount);
        const toRehab = spareRehab > 0 ? Math.min(spareRehab, Math.round(intake * 0.35)) : 0;
        rehabCount += toRehab;
        inmateCount += intake - toRehab;
      }
    }
    // Sentence completion & rehab graduation (~10%/tick)
    const released = inmateCount > 0 ? Math.max(1, Math.floor(inmateCount * 0.1)) : 0;
    inmateCount = Math.max(0, inmateCount - released);
    if (rehabCount > 0) {
      const graduated = Math.max(1, Math.floor(rehabCount * 0.12));
      const actualGrad = Math.min(rehabCount, graduated);
      rehabCount -= actualGrad;
      rehabilitatedTotal += actualGrad;
    } else if (rehabCapacity > 0 && released > 0) {
      rehabilitatedTotal += Math.max(1, Math.floor(released * 0.25));
    }
    civ.inmateCount = inmateCount;
    civ.rehabCount = rehabCount;
    civ.rehabilitatedTotal = rehabilitatedTotal;
  }

  const overcrowdedBy =
    prisonCapacity > 0
      ? Math.max(0, inmateCount - prisonCapacity)
      : inmateCount > 10
        ? inmateCount - 10
        : 0;
  const overcrowdingPct =
    prisonCapacity > 0
      ? Math.round((overcrowdedBy / prisonCapacity) * 100)
      : overcrowdedBy > 0
        ? 100
        : 0;
  const status: CorrectionsReport['status'] =
    overcrowdingPct >= 20 || (prisonCapacity === 0 && inmateCount > 18)
      ? 'overcrowded'
      : overcrowdingPct > 0 || (prisonCapacity > 0 && inmateCount >= prisonCapacity * 0.85)
        ? 'strained'
        : 'stable';
  const recidivismCrimeDelta =
    overcrowdedBy > 0 ? Math.min(8, Math.max(1, Math.ceil(overcrowdingPct / 15))) : 0;

  const summary =
    inactiveFacilityCount > 0
      ? `${inactiveFacilityCount} correctional ${inactiveFacilityCount === 1 ? 'facility lacks' : 'facilities lack'} road, water, or power (excluded from capacity until connected).`
      : status === 'overcrowded'
        ? `Custody overcrowded (${inmateCount}/${prisonCapacity}): repeat crime +${recidivismCrimeDelta}. Build a Prison or Rehab Center.`
        : status === 'strained'
          ? `Correctional beds filling (${inmateCount}/${prisonCapacity}). Consider expanding or adding a Rehab Center.`
          : rehabCapacity > 0
            ? `Custody balanced (${inmateCount}/${prisonCapacity}) with ${rehabCapacity} rehab beds lowering repeat crime.`
            : inmateCount === 0
              ? 'Custody clear — police arrests flow into Prisons & Rehab Centers when crime occurs.'
              : `Custody stable (${inmateCount}/${prisonCapacity}). Add a Rehab Center (Age III) to cut recidivism further.`;

  const report: CorrectionsReport = {
    status,
    inmateCount,
    prisonCapacity,
    rehabCount,
    rehabCapacity,
    totalArrests: civ.totalArrests ?? 0,
    rehabilitatedTotal,
    overcrowdingPct,
    recidivismCrimeDelta,
    inactiveFacilityCount,
    unservicedCoord,
    summary,
  };
  civ.correctionsReport = report;
  return report;
}

/** Mood drag (0..CORRECTIONS_MAX_MOOD_PENALTY) when jails are severely overcrowded. */
export function correctionsHappinessPenalty(civ: Pick<Civilization, 'correctionsReport'>): number {
  const rep = civ.correctionsReport;
  if (!rep || rep.overcrowdingPct <= 0) return 0;
  return Math.min(CORRECTIONS_MAX_MOOD_PENALTY, Math.round((rep.overcrowdingPct / 20) * 1.5));
}
