/**
 * Deathcare simulation: Cemeteries, Crematoria, and Hearses.
 *
 * Mortality scales gently with city population, elderly cohort share, low citizen health, and active outbreaks or
 * disasters. Hamlets below DEATHCARE_MIN_POP have zero deathcare backlog or penalties.
 *
 * Cemeteries absorb burials up to a fixed lot capacity (`CEMETERY_CAPACITY_PER_LOT * level`), saved per tile on
 * `Tile.cemeteryUsed`. Powered Crematoria process `CREMATORIUM_RATE_PER_TICK * level * budgetMult` deceased per tick
 * without filling up.
 */
import type { Civilization, DeathcareReport, Tile, WorldContext } from '../types.ts';
import { getDepartmentBudgetMult, isMultiTilePrimary } from './constants.ts';

export const DEATHCARE_MIN_POP = 60;
export const CEMETERY_CAPACITY_PER_LOT = 400;
export const CEMETERY_ABSORB_PER_TICK = 3;
export const CREMATORIUM_RATE_PER_TICK = 4;

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

export function cemeteryLotCapacity(t: Pick<Tile, 'level'>): number {
  const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
  return CEMETERY_CAPACITY_PER_LOT * lv;
}

/**
 * Evaluates one civilization's deathcare state for the current world tick, updating `civ.pendingDeceased`,
 * `Tile.cemeteryUsed`, and `civ.deathcareReport`.
 *
 * Pass `advanceTick = true` once per macro tick (inside stepCivilizationsTick) so reload/evaluation-only calls
 * never double-count deaths.
 */
export function stepDeathcareTick(
  ctx: Pick<WorldContext, 'units' | 'activeDisaster' | 'crisisSettings'>,
  civ: Civilization,
  ownedTiles: readonly Tile[],
  advanceTick: boolean
): DeathcareReport {
  const pop = Math.max(0, Math.round(civ.population || 0));
  const budgetMult = getDepartmentBudgetMult(civ, 'educationHealth', 'health');

  let cemeteryUsed = 0;
  let cemeteryCapacity = 0;
  let crematoriumRate = 0;
  let plaguedCount = 0;

  const activeCemeteries: Tile[] = [];
  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.plagueTimer > 0) plaguedCount++;
    if (t.buildProgress < 100 || !isMultiTilePrimary(t)) continue;
    if (t.structure === 'cemetery') {
      const cap = cemeteryLotCapacity(t);
      const used = clamp(Math.round((t.cemeteryUsed ?? 0) * 100) / 100, 0, cap);
      if (t.cemeteryUsed !== used) t.cemeteryUsed = used;
      cemeteryUsed += used;
      cemeteryCapacity += cap;
      if (used < cap) activeCemeteries.push(t);
    } else if (t.structure === 'crematorium') {
      if (t.powered && t.watered) {
        const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
        crematoriumRate += CREMATORIUM_RATE_PER_TICK * lv * budgetMult;
      }
    }
  }

  let activeHearses = 0;
  for (let i = 0; i < ctx.units.length; i++) {
    const u = ctx.units[i];
    if (u.hp > 0 && u.civId === civ.id && u.role === 'hearse') activeHearses++;
  }

  // Mortality rate per tick: small and predictable, higher with elderly share, low health, plague, or quake impact.
  const elderlyShare =
    civ.demographics?.seniorSharePct !== undefined
      ? civ.demographics.seniorSharePct / 100
      : 0.14;
  const healthDrag = civ.health < 55 ? (55 - civ.health) * 0.04 : 0;
  const plagueDrag = plaguedCount * 0.25;
  const disasterDrag =
    ctx.crisisSettings?.enabled !== false &&
    ctx.crisisSettings?.disasters !== false &&
    ctx.activeDisaster &&
    ctx.activeDisaster.targetCivId === civ.id &&
    ctx.activeDisaster.stage === 'impact'
      ? 1.2
      : 0;

  const baseDeathsPerTick =
    pop < DEATHCARE_MIN_POP
      ? 0
      : (pop / 450) * (0.65 + elderlyShare * 2.4) + healthDrag + plagueDrag + disasterDrag;
  const deathsPerYear = Math.round(baseDeathsPerTick * 12);

  let pending = Math.max(0, Number(civ.pendingDeceased ?? 0));

  if (advanceTick) {
    if (pop < DEATHCARE_MIN_POP) {
      pending = 0;
    } else {
      pending += baseDeathsPerTick;

      // Crematoria process first (powered & watered).
      if (crematoriumRate > 0 && pending > 0) {
        const cremated = Math.min(pending, crematoriumRate);
        pending -= cremated;
      }

      // Open cemeteries absorb up to CEMETERY_ABSORB_PER_TICK * level * budgetMult each.
      for (let i = 0; i < activeCemeteries.length && pending > 0; i++) {
        const cem = activeCemeteries[i];
        const cap = cemeteryLotCapacity(cem);
        const used = cem.cemeteryUsed ?? 0;
        const room = cap - used;
        if (room <= 0) continue;
        const lv = Math.max(1, Math.min(4, Math.round(cem.level || 1)));
        const absorb = Math.min(pending, room, CEMETERY_ABSORB_PER_TICK * lv * budgetMult);
        cem.cemeteryUsed = Math.min(cap, Math.round((used + absorb) * 100) / 100);
        cemeteryUsed += absorb;
        pending -= absorb;
      }

      const maxPending = Math.max(25, Math.round(pop * 0.2));
      pending = clamp(Math.round(pending * 100) / 100, 0, maxPending);
    }
    civ.pendingDeceased = pending;
  }

  const totalRatePerTick =
    crematoriumRate +
    activeCemeteries.reduce((s, t) => {
      if ((t.cemeteryUsed ?? 0) >= cemeteryLotCapacity(t)) return s;
      return s + CEMETERY_ABSORB_PER_TICK * Math.max(1, Math.min(4, Math.round(t.level || 1))) * budgetMult;
    }, 0);

  const coveragePct =
    pop < DEATHCARE_MIN_POP || baseDeathsPerTick <= 0
      ? 100
      : Math.round(clamp((totalRatePerTick / Math.max(0.1, baseDeathsPerTick)) * 100, 0, 100));

  const roundedPending = Math.round(pending);
  let status: DeathcareReport['status'] = 'healthy';
  let summary = 'Deathcare capacity is keeping up with demand.';
  if (pop >= DEATHCARE_MIN_POP) {
    if (roundedPending > 15) {
      status = 'crisis';
      summary =
        cemeteryCapacity > 0 && cemeteryUsed >= cemeteryCapacity
          ? 'Cemeteries are full and deceased are uncollected. Build another Cemetery or a Crematorium.'
          : 'Uncollected deceased are piling up. Build a Cemetery or Crematorium and connect roads.';
    } else if (roundedPending > 4 || (cemeteryCapacity > 0 && cemeteryUsed >= cemeteryCapacity * 0.9 && crematoriumRate <= 0)) {
      status = 'strained';
      summary =
        cemeteryCapacity > 0 && cemeteryUsed >= cemeteryCapacity * 0.9
          ? 'Cemeteries are nearly full. Build a Crematorium or expand cemetery space soon.'
          : 'Deathcare capacity is stretched thin. Add a Cemetery or Crematorium.';
    }
  }

  const report: DeathcareReport = {
    deathsPerYear,
    pendingDeceased: roundedPending,
    cemeteryUsed: Math.round(cemeteryUsed),
    cemeteryCapacity,
    crematoriumCapacityPerYear: Math.round(crematoriumRate * 12),
    coveragePct,
    activeHearses,
    status,
    summary,
  };
  civ.deathcareReport = report;
  return report;
}

/** Health penalty (0..18) from uncollected deceased. Zero below DEATHCARE_MIN_POP. */
export function deathcareHealthPenalty(civ: Pick<Civilization, 'population' | 'pendingDeceased'>): number {
  if ((civ.population ?? 0) < DEATHCARE_MIN_POP) return 0;
  const pending = Math.max(0, civ.pendingDeceased ?? 0);
  if (pending <= 4) return 0;
  return Math.min(18, Math.round((pending - 4) * 0.75));
}

/** Happiness penalty (0..16) on the Health need when deathcare falls behind. */
export function deathcareHappinessPenalty(civ: Pick<Civilization, 'population' | 'pendingDeceased'>): number {
  if ((civ.population ?? 0) < DEATHCARE_MIN_POP) return 0;
  const pending = Math.max(0, civ.pendingDeceased ?? 0);
  if (pending <= 4) return 0;
  return Math.min(16, Math.round((pending - 4) * 0.65));
}
