/**
 * City-wide K-16 Education System evaluation (Elementary School -> High School -> Higher Ed / Library).
 *
 * Pure helper kept separate from citySystems.ts so evaluateCitySystems stays cleanly under V8's JIT bytecode budget.
 */
import type { Civilization, EducationReport, StructureType, Tile, WorldContext } from '../types.ts';
import { getDepartmentBudgetMult, isMultiTile, isMultiTilePrimary } from './constants.ts';
import { getServiceCoverage, serviceCapacityOf } from './serviceCapacity.ts';

export const EDUCATION_LADDER_LABELS: Readonly<Record<0 | 1 | 2 | 3, string>> = {
  0: 'Unorganized',
  1: 'Primary Schooling',
  2: 'K-12 Pipeline (Elem + High School)',
  3: 'Full K-16 Ladder (Elem + High School + Higher Ed)',
};

export const HIGHER_ED_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'university',
  'academy',
  'library',
  'science_hall',
  'lecture_hall',
]);

export const ALL_EDUCATION_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'school',
  'high_school',
  'university',
  'academy',
  'library',
  'science_hall',
  'lecture_hall',
]);

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

export function evaluateCivEducation(
  ctx: WorldContext,
  civ: Civilization,
  ownedTiles: readonly Tile[],
  activeSchoolBusesOverride?: number
): EducationReport {
  let activeSchoolBuses = activeSchoolBusesOverride ?? 0;
  if (activeSchoolBusesOverride === undefined) {
    const units = (ctx as { units?: ReadonlyArray<{ hp: number; civId: number | null; role: string }> }).units;
    if (Array.isArray(units)) {
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (u.hp > 0 && u.civId === civ.id && u.role === 'school_bus') activeSchoolBuses++;
      }
    }
  }
  const eduBudgetMult = getDepartmentBudgetMult(civ, 'educationHealth', 'education');
  let elementaryCount = 0;
  let highSchoolCount = 0;
  let higherEdCount = 0;
  let elementarySeats = 0;
  let highSchoolSeats = 0;
  let higherEdSeats = 0;

  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.buildProgress < 80) continue;
    if (isMultiTile(t) && !isMultiTilePrimary(t)) continue;
    if (t.structure === 'school') {
      const utilMult = t.missingUtility === 'road' ? 0 : t.missingUtility === 'power' ? 0.5 : 1;
      elementaryCount++;
      elementarySeats += serviceCapacityOf(t, eduBudgetMult) * utilMult;
    } else if (t.structure === 'high_school') {
      const utilMult = t.missingUtility === 'road' ? 0 : t.missingUtility === 'power' ? 0.5 : 1;
      highSchoolCount++;
      highSchoolSeats += serviceCapacityOf(t, eduBudgetMult) * utilMult;
    } else if (HIGHER_ED_STRUCTURES.has(t.structure)) {
      const utilMult = t.missingUtility === 'road' ? 0 : t.missingUtility === 'power' ? 0.5 : 1;
      higherEdCount++;
      higherEdSeats += serviceCapacityOf(t, eduBudgetMult) * utilMult;
    }
  }

  elementarySeats = Math.round(elementarySeats);
  highSchoolSeats = Math.round(highSchoolSeats);
  higherEdSeats = Math.round(higherEdSeats);
  const totalSeats = elementarySeats + highSchoolSeats + higherEdSeats;

  const schoolAgeYouth = Math.max(
    0,
    civ.demographics?.youth ?? Math.round(Math.max(0, civ.population) * 0.28)
  );
  const coveragePct = clamp(Math.round(getServiceCoverage(ctx, civ.id, 'education') * 100), 0, 100);
  const seatFillRatio =
    schoolAgeYouth > 0 ? Math.min(1, totalSeats / schoolAgeYouth) : totalSeats > 0 ? 1 : 0;
  const enrollmentPct =
    totalSeats <= 0
      ? 0
      : schoolAgeYouth <= 0
        ? 100
        : clamp(Math.round(seatFillRatio * 65 + coveragePct * 0.35), 0, 100);

  const ladderTier: 0 | 1 | 2 | 3 =
    elementaryCount > 0 && highSchoolCount > 0 && higherEdCount > 0
      ? 3
      : elementaryCount > 0 && highSchoolCount > 0
        ? 2
        : elementaryCount > 0 || highSchoolCount > 0 || higherEdCount > 0
          ? 1
          : 0;

  const ladderLabel =
    ladderTier === 1 && elementaryCount === 0
      ? highSchoolCount > 0 && higherEdCount > 0
        ? 'Incomplete Pipeline (Add Elementary)'
        : highSchoolCount > 0
          ? 'Secondary Only (Add Elementary)'
          : 'Higher Ed Only (Add Elementary)'
      : EDUCATION_LADDER_LABELS[ladderTier];

  const budgetGradBoost = Math.round((eduBudgetMult - 1) * 12);
  const graduationRatePct =
    totalSeats <= 0
      ? 0
      : clamp(
          Math.round(
            enrollmentPct * 0.48 +
              (highSchoolCount > 0 ? 22 : 0) +
              (higherEdCount > 0 ? 15 : 0) +
              (elementaryCount > 0 ? 6 : 0) +
              budgetGradBoost
          ),
          0,
          100
        );

  const literacyIndex = clamp(
    Math.round(15 + enrollmentPct * 0.4 + graduationRatePct * 0.35 + ladderTier * 5),
    10,
    100
  );

  const crimeReductionPct =
    ladderTier >= 2
      ? clamp(Math.round(8 + (coveragePct / 100) * 17), 0, 25)
      : ladderTier === 1
        ? clamp(Math.round((coveragePct / 100) * 8), 0, 8)
        : 0;

  return {
    elementaryCount,
    highSchoolCount,
    higherEdCount,
    elementarySeats,
    highSchoolSeats,
    higherEdSeats,
    totalSeats,
    schoolAgeYouth,
    enrollmentPct,
    coveragePct,
    graduationRatePct,
    literacyIndex,
    ladderTier,
    ladderLabel,
    activeSchoolBuses,
    crimeReductionPct,
  };
}

/** Concise Inspector summary row for any Education facility (resolving primary tile seats when tileAt is supplied). */
export function educationInspectorText(
  tile: Tile,
  civ: Civilization | undefined,
  tileAt?: (x: number, y: number) => Tile | undefined
): string | null {
  if (!ALL_EDUCATION_STRUCTURES.has(tile.structure) || tile.buildProgress < 80) return null;
  const o = tile.multiTileOrigin;
  const base = (o && tileAt ? tileAt(o.x, o.y) : undefined) ?? tile;
  const eduBudgetMult = civ ? getDepartmentBudgetMult(civ, 'educationHealth', 'education') : 1;
  const utilMult = base.missingUtility === 'road' ? 0 : base.missingUtility === 'power' ? 0.5 : 1;
  const localSeats = Math.round(serviceCapacityOf(base, eduBudgetMult) * utilMult);
  const seatsStr = `${localSeats.toLocaleString()} seats`;
  const rep = civ?.educationReport;
  if (!rep) {
    const tierName =
      tile.structure === 'school'
        ? 'Elementary'
        : tile.structure === 'high_school'
          ? 'Secondary (High School)'
          : 'Higher Education';
    return `${seatsStr} · ${tierName} · active`;
  }
  const busPart =
    tile.structure === 'school' || tile.structure === 'high_school'
      ? ` · 🚌 ${rep.activeSchoolBuses} buses`
      : '';
  return `${seatsStr} · ${rep.ladderLabel} · Literacy ${rep.literacyIndex}% · Grad ${rep.graduationRatePct}%${busPart}`;
}
