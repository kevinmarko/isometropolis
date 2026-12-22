/**
 * Housing Affordability & Homelessness simulation.
 *
 * Computes rent burden from average residential Land Value, residential tax rate, housing occupancy, and how many
 * homes are covered by districts with `inclusionaryZoning`. When rent burden or housing shortage pushes residents
 * out, `homelessCount` rises; Homeless Shelters house residents off the street, while excess unsheltered residents
 * form visible informal encampments (`Tile.hasEncampment`) on parks or vacant zoned land.
 */
import type { Civilization, HomelessnessReport, Tile, WorldContext } from '../types.ts';
import { getDepartmentBudgetMult, getStructureZoneCategory, isMultiTilePrimary } from './constants.ts';

export const HOMELESSNESS_MIN_POP = 80;
export const SHELTER_CAPACITY_PER_LEVEL = 60;
export const MAX_ENCAMPMENTS_PER_CIV = 12;

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

export function shelterLotCapacity(t: Pick<Tile, 'level'>, budgetMult = 1): number {
  const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
  return Math.round(SHELTER_CAPACITY_PER_LEVEL * lv * budgetMult);
}

function isValidEncampmentTile(t: Tile, civId: number): boolean {
  return (
    t.ownerCivId === civId &&
    !t.elevatedDeck &&
    !t.isTunnel &&
    !t.tunnelTube &&
    (t.onFire ?? 0) <= 0 &&
    (t.floodTimer ?? 0) <= 0 &&
    ((t.structure === 'park' && t.buildProgress >= 100) || (t.structure === 'none' && t.zone === 'residential'))
  );
}

/**
 * Evaluates housing affordability, shelter capacity, and informal encampments (`Tile.hasEncampment`).
 * Only mutates `civ.homelessCount` and `Tile.hasEncampment` when `advanceTick` is true.
 */
export function stepHomelessnessTick(
  ctx: Pick<WorldContext, 'districts' | 'totalTicks' | 'markTileDirty'>,
  civ: Civilization,
  ownedTiles: readonly Tile[],
  advanceTick: boolean
): HomelessnessReport {
  const pop = Math.max(0, Math.round(civ.population || 0));
  const housingCap = Math.max(0, Math.round(civ.housingCap || 0));
  const budgetMult = getDepartmentBudgetMult(civ, 'educationHealth', 'health');

  const districtById = new Map<number, (typeof ctx.districts)[number]>();
  for (let i = 0; i < ctx.districts.length; i++) {
    const d = ctx.districts[i];
    if (d.civId === civ.id) districtById.set(d.id, d);
  }

  let resCount = 0;
  let resLvSum = 0;
  let inclusionaryCount = 0;
  let shelterCapacity = 0;
  const currentEncampments: Tile[] = [];
  const campCandidates: Tile[] = [];

  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.hasEncampment) currentEncampments.push(t);
    if (t.buildProgress >= 100 && isMultiTilePrimary(t) && t.structure === 'homeless_shelter') {
      shelterCapacity += shelterLotCapacity(t, budgetMult);
    }
    if (getStructureZoneCategory(t.structure) === 'residential') {
      resCount++;
      resLvSum += t.landValue ?? 45;
      if (t.districtId !== null && t.districtId !== undefined) {
        const dist = districtById.get(t.districtId);
        if (dist?.policies?.inclusionaryZoning) inclusionaryCount++;
      }
    }
    if (isValidEncampmentTile(t, civ.id)) {
      campCandidates.push(t);
    }
  }

  const avgResLv = resCount > 0 ? resLvSum / resCount : 45;
  const inclusionaryCoveredPct = resCount > 0 ? Math.round((inclusionaryCount / resCount) * 100) : 0;
  const resTax = civ.taxPolicy ? civ.taxPolicy.residentialTaxPct : civ.taxRate;
  const occupancy = housingCap > 0 ? pop / housingCap : pop > 0 ? 1.25 : 0;

  // Rent burden 0..100: climbs with high land values, steep residential taxes, and tight housing; relieved by inclusionary zoning.
  const rawRentBurden =
    24 +
    Math.max(0, avgResLv - 40) * 0.65 +
    Math.max(0, resTax - 8) * 2.4 +
    Math.max(0, occupancy - 0.85) * 85 -
    (inclusionaryCoveredPct / 100) * 22;
  const rentBurdenPct = Math.round(clamp(rawRentBurden, 5, 100));

  let homelessCount = Math.max(0, Math.round(civ.homelessCount ?? 0));

  if (advanceTick) {
    if (pop < HOMELESSNESS_MIN_POP) {
      homelessCount = 0;
    } else {
      const burdenExcess = Math.max(0, rentBurdenPct - 56) / 44; // 0..1
      const shortageExcess = Math.max(0, occupancy - 1.02) * 0.45; // 0+
      const targetShare = clamp(burdenExcess * 0.08 + shortageExcess * 0.06, 0, 0.12);
      const targetHomeless = Math.round(pop * targetShare);

      if (targetHomeless > homelessCount) {
        const stepUp = Math.max(1, Math.ceil((targetHomeless - homelessCount) * 0.25));
        homelessCount = Math.min(targetHomeless, homelessCount + stepUp);
      } else if (targetHomeless < homelessCount) {
        const reliefBoost = shelterCapacity > 0 ? 2 : 1;
        const stepDown = Math.max(1, Math.ceil((homelessCount - targetHomeless) * 0.3 * reliefBoost));
        homelessCount = Math.max(targetHomeless, homelessCount - stepDown);
      }
    }
    civ.homelessCount = homelessCount;

    const unsheltered = Math.max(0, homelessCount - shelterCapacity);
    const desiredCamps =
      pop < HOMELESSNESS_MIN_POP || unsheltered < 15
        ? 0
        : Math.min(MAX_ENCAMPMENTS_PER_CIV, Math.max(1, Math.floor(unsheltered / 25)));

    // Clear invalid encampments (tiles built over) or excess encampments deterministically.
    for (let i = currentEncampments.length - 1; i >= 0; i--) {
      const ct = currentEncampments[i];
      const stillValid = isValidEncampmentTile(ct, civ.id);
      if (!stillValid || currentEncampments.length > desiredCamps) {
        ct.hasEncampment = undefined;
        ctx.markTileDirty?.(ct.x, ct.y);
        currentEncampments.splice(i, 1);
      }
    }

    // Add encampments up to desiredCamps deterministically by tile hash + totalTicks.
    if (currentEncampments.length < desiredCamps && campCandidates.length > 0) {
      campCandidates.sort((a, b) => {
        const ha = ((a.x * 73856093) ^ (a.y * 19349663) ^ (ctx.totalTicks & 31)) >>> 0;
        const hb = ((b.x * 73856093) ^ (b.y * 19349663) ^ (ctx.totalTicks & 31)) >>> 0;
        return ha - hb;
      });
      for (let i = 0; i < campCandidates.length && currentEncampments.length < desiredCamps; i++) {
        const cand = campCandidates[i];
        if (cand.hasEncampment) continue;
        cand.hasEncampment = true;
        ctx.markTileDirty?.(cand.x, cand.y);
        currentEncampments.push(cand);
      }
    }
  }

  const shelteredCount = Math.min(homelessCount, shelterCapacity);
  const unshelteredCount = Math.max(0, homelessCount - shelteredCount);
  const encampmentCount = currentEncampments.filter((t) => t.hasEncampment).length;
  const homelessnessRatePct = pop > 0 ? Math.round((homelessCount / pop) * 1000) / 10 : 0;

  let status: HomelessnessReport['status'] = 'stable';
  let summary = 'Housing is affordable and homelessness is minimal.';
  if (pop >= HOMELESSNESS_MIN_POP) {
    if (homelessnessRatePct >= 4 || unshelteredCount >= 40) {
      status = 'crisis';
      summary = `${homelessCount} residents lack affordable housing (${unshelteredCount} unsheltered). Build a Homeless Shelter, lower residential tax, zone more homes, or turn on Inclusionary Zoning.`;
    } else if (homelessnessRatePct >= 1.5 || rentBurdenPct >= 62) {
      status = 'tight';
      summary = `Rent burden is ${rentBurdenPct}% with ${homelessCount} unhoused residents. Zone housing, ease residential tax, or enable Inclusionary Zoning in high-value districts.`;
    }
  }

  const report: HomelessnessReport = {
    homelessCount,
    homelessnessRatePct,
    rentBurdenPct,
    shelterCapacity,
    shelteredCount,
    encampmentCount,
    inclusionaryCoveredPct,
    status,
    summary,
  };
  civ.homelessnessReport = report;
  return report;
}

/** Local residential desirability penalty near an informal homeless camp (0 or -6). */
export function encampmentDesirabilityPenalty(tiles: Tile[][], tx: number, ty: number): number {
  const y0 = Math.max(0, ty - 3);
  const y1 = Math.min(tiles.length - 1, ty + 3);
  const x0 = Math.max(0, tx - 3);
  for (let y = y0; y <= y1; y++) {
    const row = tiles[y];
    const x1 = Math.min(row.length - 1, tx + 3);
    for (let x = x0; x <= x1; x++) {
      if (row[x].hasEncampment) return 6;
    }
  }
  return 0;
}

/** Happiness penalty (0..15) on the Homes need from unsheltered homelessness. */
export function homelessnessHappinessPenalty(civ: Pick<Civilization, 'population' | 'homelessCount' | 'homelessnessReport'>): number {
  if ((civ.population ?? 0) < HOMELESSNESS_MIN_POP) return 0;
  const report = civ.homelessnessReport;
  const unsheltered = report
    ? Math.max(0, report.homelessCount - report.shelteredCount)
    : Math.max(0, civ.homelessCount ?? 0);
  if (unsheltered <= 5) return 0;
  return Math.min(15, Math.round(unsheltered / 10));
}
