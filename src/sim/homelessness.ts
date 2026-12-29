/**
 * Housing Affordability & District-Driven Homelessness simulation.
 *
 * Computes rent burden from average residential Land Value (crediting affordable `loft_apartments`),
 * residential tax rate, housing occupancy, per-district `housingPressurePct` / gentrifying traits
 * (`tech_hub`, `resort_strip`), and how many homes are covered by `inclusionaryZoning` or
 * `rentStabilization`.
 *
 * Homeless Shelters require road access, water, and power (Era II+) to operate, and absorb
 * displacement spatially within `getStructureServiceRadius('homeless_shelter', ...)` (with
 * limited citywide outreach spillover). Unhoused residents form informal encampments preferentially
 * inside high-pressure gentrifying wards outside active shelter coverage.
 */
import type { Civilization, DistrictNeighborhoodReport, HomelessnessReport, Tile, WorldContext } from '../types.ts';
import {
  getDepartmentBudgetMult,
  getMultiTileSize,
  getStructureServiceRadius,
  getStructureZoneCategory,
  isMultiTilePrimary,
  STRUCTURE_DEFS,
  withinFootprintRadius,
} from './constants.ts';
import { isRoadPassable } from './maritime.ts';
import { RELIEF_CONFIG, activeReliefSitesForCiv } from './disasterRecovery.ts';
import { landValuePressurePct } from './emergentTraits.ts';

export const HOMELESSNESS_MIN_POP = 80;
/** Share of the population without a home at which homelessness counts as a crisis, whatever the city's size. */
export const HOMELESSNESS_CRISIS_SHARE_PCT = 4;
/** Mood points lost per 1% of the population sleeping rough, up to HOMELESSNESS_PENALTY_MAX. */
export const HOMELESSNESS_PENALTY_PER_PCT = 1.5;
export const HOMELESSNESS_PENALTY_MAX = 15;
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

export type ShelterUtility = 'road' | 'water' | 'power';

/** What a `homeless_shelter` still needs before it can take anyone in: road, water, and (at Era II+) power. */
export function shelterMissingUtilities(
  tiles: Tile[][] | undefined,
  civ: Pick<Civilization, 'era'>,
  t: Tile
): ShelterUtility[] {
  const missing: ShelterUtility[] = [];
  if (!shelterHasRoad(tiles, t)) missing.push('road');
  if (!t.watered) missing.push('water');
  if ((civ.era ?? 1) >= 2 && !t.powered) missing.push('power');
  return missing;
}

function shelterHasRoad(tiles: Tile[][] | undefined, t: Tile): boolean {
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

/** True when a `homeless_shelter` has road access, water, and (at Era II+) power. */
export function hasShelterUtilityAccess(
  tiles: Tile[][] | undefined,
  civ: Pick<Civilization, 'era'>,
  t: Tile
): boolean {
  return shelterMissingUtilities(tiles, civ, t).length === 0;
}

interface OperationalShelter {
  tile: Tile;
  ox: number;
  oy: number;
  w: number;
  h: number;
  radius: number;
  capacity: number;
  remaining: number;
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
 * What the player can do about homelessness in this city today, as one sentence. Only lists steps that can really be
 * carried out: policies need a painted district, and shelters and lofts need their age.
 */
export function homelessnessRemedy(
  ctx: Pick<WorldContext, 'districts'>,
  civ: Pick<Civilization, 'id' | 'era' | 'population' | 'housingCap' | 'taxRate' | 'taxPolicy'>,
  report: Pick<HomelessnessReport, 'shelterCapacity' | 'inactiveShelterCount' | 'rentStabilizedCoveredPct'>
): string {
  const steps: string[] = [];
  // An offline shelter is fixed by reconnecting it, not by building another.
  if (civ.era >= STRUCTURE_DEFS.homeless_shelter.minEra && !report.inactiveShelterCount) {
    steps.push(
      report.shelterCapacity > 0
        ? 'build another Homeless Shelter near the crowded homes'
        : 'build a Homeless Shelter on a road with water and power'
    );
  }
  // Ask the districts which policies are on: coverage of homes stays under 100 whenever a home lies outside a district.
  const mine = ctx.districts.filter((d) => d.civId === civ.id);
  if (mine.length === 0) {
    steps.push('first paint a district over the costly homes, then turn on Rent Stabilization for it');
  } else if (mine.some((d) => !d.policies?.rentStabilization)) {
    steps.push('turn on Rent Stabilization for your districts in City Hall');
  } else {
    if (mine.some((d) => !d.policies?.inclusionaryZoning)) {
      steps.push('turn on Inclusionary Zoning for your districts in City Hall');
    }
    if ((report.rentStabilizedCoveredPct ?? 0) < 100) steps.push('paint your districts over the homes still outside them');
  }
  const occupancy = civ.housingCap > 0 ? civ.population / civ.housingCap : civ.population > 0 ? 1.25 : 0;
  if (occupancy > 0.85) steps.push('zone more homes');
  if ((civ.taxPolicy?.residentialTaxPct ?? civ.taxRate) > 8) steps.push('lower the residential tax');
  if (civ.era >= STRUCTURE_DEFS.loft_apartments.minEra) {
    steps.push('turn a warehouse or workshop into lofts with Adapt Old Building');
  }
  if (steps.length === 0) steps.push('zone more homes');
  return `What helps: ${steps.join('; ')}.`;
}

/**
 * Evaluates housing affordability, spatial shelter capacity, and localized encampments (`Tile.hasEncampment`).
 * Only mutates `civ.homelessCount` and `Tile.hasEncampment` when `advanceTick` is true.
 */
export function stepHomelessnessTick(
  ctx: Pick<WorldContext, 'districts' | 'totalTicks' | 'markTileDirty'> &
    Partial<Pick<WorldContext, 'tiles' | 'reliefDeployments'>>,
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

  const distReportById = new Map<number, DistrictNeighborhoodReport>();
  let hotspotDistrictName: string | undefined;
  let maxPressure = 44;
  for (const dr of civ.neighborhoodReport?.districtReports ?? []) {
    distReportById.set(dr.districtId, dr);
    const hasGentrifyTrait = Boolean(
      dr.emergentTraits?.some((tr) => tr.id === 'tech_hub' || tr.id === 'resort_strip')
    );
    const effectivePressure = (dr.housingPressurePct ?? 0) + (hasGentrifyTrait ? 10 : 0);
    if (effectivePressure > maxPressure) {
      maxPressure = effectivePressure;
      hotspotDistrictName = dr.districtName;
    }
  }

  let resCount = 0;
  let resLvSum = 0;
  let inclusionaryCount = 0;
  let rentStabilizedCount = 0;
  let loftCount = 0;
  let highPressureHomeCount = 0;
  let shelterCapacity = 0;
  let inactiveShelterCount = 0;
  const unservicedShelterCoords: { x: number; y: number }[] = [];
  const shelterLacks = new Set<ShelterUtility>();
  const shelters: OperationalShelter[] = [];
  const resHomes: Tile[] = [];
  const currentEncampments: Tile[] = [];
  const campCandidates: Tile[] = [];

  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.hasEncampment) currentEncampments.push(t);
    if (t.buildProgress >= 100 && isMultiTilePrimary(t) && t.structure === 'homeless_shelter') {
      const lacking = shelterMissingUtilities(ctx.tiles, civ, t);
      if (lacking.length === 0) {
        const cap = shelterLotCapacity(t, budgetMult);
        const { w, h } = getMultiTileSize(t);
        const ox = t.multiTileOrigin ? t.multiTileOrigin.x : t.x;
        const oy = t.multiTileOrigin ? t.multiTileOrigin.y : t.y;
        const radius =
          getStructureServiceRadius('homeless_shelter', civ, t.level ?? 1, w, h) ?? 11;
        shelterCapacity += cap;
        shelters.push({ tile: t, ox, oy, w, h, radius, capacity: cap, remaining: cap });
      } else {
        inactiveShelterCount++;
        unservicedShelterCoords.push({ x: t.x, y: t.y });
        for (const need of lacking) shelterLacks.add(need);
      }
    }
    const isLoft = t.structure === 'loft_apartments';
    const zCat = getStructureZoneCategory(t.structure);
    if ((zCat === 'residential' || zCat === 'mixed' || isLoft) && t.buildProgress >= 80 && isMultiTilePrimary(t)) {
      resCount++;
      resHomes.push(t);
      const effLv = Math.max(10, (t.landValue ?? 45) - (isLoft ? 12 : 0));
      resLvSum += effLv;
      if (isLoft) loftCount++;
      const dist = t.districtId !== null && t.districtId !== undefined ? districtById.get(t.districtId) : undefined;
      if (dist?.policies?.inclusionaryZoning) inclusionaryCount++;
      if (dist?.policies?.rentStabilization) rentStabilizedCount++;
      const dr = t.districtId !== null && t.districtId !== undefined ? distReportById.get(t.districtId) : undefined;
      if ((dr?.housingPressurePct ?? 0) >= 55 && !dist?.policies?.rentStabilization) {
        highPressureHomeCount++;
      }
    }
    if (isValidEncampmentTile(t, civ.id)) {
      campCandidates.push(t);
    }
  }

  // Active Temporary Shelter deployments supply 120 emergency beds each around their site.
  const tempShelters = activeReliefSitesForCiv(ctx, civ.id, 'temp_shelter');
  for (const rel of tempShelters) {
    const rt = ctx.tiles?.[rel.y]?.[rel.x];
    if (!rt) continue;
    const cap = RELIEF_CONFIG.temp_shelter.beds;
    const rad = RELIEF_CONFIG.temp_shelter.radius;
    shelterCapacity += cap;
    shelters.push({ tile: rt, ox: rel.x, oy: rel.y, w: 1, h: 1, radius: rad, capacity: cap, remaining: cap });
  }

  const avgResLv = resCount > 0 ? resLvSum / resCount : 45;
  const inclusionaryCoveredPct = resCount > 0 ? Math.round((inclusionaryCount / resCount) * 100) : 0;
  const rentStabilizedCoveredPct = resCount > 0 ? Math.round((rentStabilizedCount / resCount) * 100) : 0;
  const highPressureShare = resCount > 0 ? highPressureHomeCount / resCount : 0;
  const loftRelief = resCount > 0 ? Math.min(8, (loftCount / resCount) * 24) : 0;
  const resTax = civ.taxPolicy ? civ.taxPolicy.residentialTaxPct : civ.taxRate;
  const occupancy = housingCap > 0 ? pop / housingCap : pop > 0 ? 1.25 : 0;

  // Rent burden 0..100: climbs with LV, tax, occupancy, and high-pressure gentrifying wards;
  // relieved by inclusionary zoning, rent stabilization (with diminishing stacking), and loft apartments.
  const izRelief = (inclusionaryCoveredPct / 100) * 22;
  const rsRelief = (rentStabilizedCoveredPct / 100) * 18;
  const stackedPolicyRelief = Math.max(izRelief, rsRelief) + Math.min(izRelief, rsRelief) * 0.6;
  const rawRentBurden =
    24 +
    Math.max(0, avgResLv - 40) * 0.65 +
    Math.max(0, resTax - 8) * 2.4 +
    Math.max(0, occupancy - 0.85) * 85 +
    highPressureShare * 18 -
    stackedPolicyRelief -
    loftRelief;
  const rentBurdenPct = Math.round(clamp(rawRentBurden, 5, 100));

  let homelessCount = Math.max(0, Math.round(civ.homelessCount ?? 0));

  // Pre-compute spatial shelter coverage: per-home covering shelters & demand weights
  const homeWeights: number[] = new Array(resHomes.length);
  const homeCoveringShelters: OperationalShelter[][] = new Array(resHomes.length);
  let totalWeight = 0;
  let coveredWeight = 0;
  for (let i = 0; i < resHomes.length; i++) {
    const h = resHomes[i];
    const dr = h.districtId !== null && h.districtId !== undefined ? distReportById.get(h.districtId) : undefined;
    const distPol = h.districtId !== null && h.districtId !== undefined ? districtById.get(h.districtId) : undefined;
    const pressure =
      h.districtId === null || h.districtId === undefined
        ? landValuePressurePct(h.landValue ?? 45)
        : (dr?.housingPressurePct ?? 30);
    let w = 1 + Math.max(0, pressure - 30) * 0.025;
    if (dr?.emergentTraits?.some((tr) => tr.id === 'tech_hub' || tr.id === 'resort_strip')) w += 0.6;
    if (distPol?.policies?.rentStabilization) w *= 0.5;
    homeWeights[i] = w;
    totalWeight += w;
    const cov: OperationalShelter[] = [];
    for (let s = 0; s < shelters.length; s++) {
      const sh = shelters[s];
      if (withinFootprintRadius(h.x, h.y, sh.ox, sh.oy, sh.w, sh.h, sh.radius)) {
        cov.push(sh);
      }
    }
    homeCoveringShelters[i] = cov;
    if (cov.length > 0) coveredWeight += w;
  }
  const localDemandShare =
    shelters.length === 0 ? 0 : resHomes.length > 0 && totalWeight > 0 ? clamp(coveredWeight / totalWeight, 0, 1) : 1;
  const localCoveragePct = Math.round(localDemandShare * 100);

  // Per-shelter spatial bed allocation so remote empty-corner shelters cannot absorb District A at 100%
  const allocateSpatialBeds = (count: number): number => {
    if (count <= 0 || shelters.length === 0) return 0;
    for (let s = 0; s < shelters.length; s++) {
      shelters[s].remaining = shelters[s].capacity;
    }
    let localAbsorbed = 0;
    if (resHomes.length > 0 && totalWeight > 0) {
      for (let i = 0; i < resHomes.length; i++) {
        const cov = homeCoveringShelters[i];
        if (cov.length === 0) continue;
        let need = count * (homeWeights[i] / totalWeight);
        for (let c = 0; c < cov.length && need > 0.001; c++) {
          const sh = cov[c];
          if (sh.remaining <= 0) continue;
          const take = Math.min(need, sh.remaining);
          sh.remaining -= take;
          need -= take;
          localAbsorbed += take;
        }
      }
    } else {
      localAbsorbed = Math.min(count, shelterCapacity);
      let rem = localAbsorbed;
      for (let s = 0; s < shelters.length && rem > 0; s++) {
        const take = Math.min(rem, shelters[s].remaining);
        shelters[s].remaining -= take;
        rem -= take;
      }
    }
    const localSheltered = Math.min(count, Math.round(localAbsorbed));
    let leftoverBeds = 0;
    for (let s = 0; s < shelters.length; s++) {
      leftoverBeds += Math.max(0, shelters[s].remaining);
    }
    const spilloverSheltered = Math.min(
      Math.max(0, count - localSheltered),
      Math.round(leftoverBeds * 0.25)
    );
    return Math.min(count, localSheltered + spilloverSheltered);
  };

  const preShelteredCount = allocateSpatialBeds(homelessCount);

  const isInsideActiveShelter = (tx: number, ty: number): boolean => {
    for (let s = 0; s < shelters.length; s++) {
      const sh = shelters[s];
      if (withinFootprintRadius(tx, ty, sh.ox, sh.oy, sh.w, sh.h, sh.radius)) return true;
    }
    return false;
  };

  const districtDisplacementScore = (t: Tile): number => {
    if (t.districtId === null || t.districtId === undefined) {
      // With no district to report pressure, the lot's own rents decide.
      return landValuePressurePct(t.landValue ?? 45) - (isInsideActiveShelter(t.x, t.y) ? 40 : 0);
    }
    const dr = distReportById.get(t.districtId);
    const dist = districtById.get(t.districtId);
    let score = dr?.housingPressurePct ?? 30;
    if (dr?.emergentTraits?.some((tr) => tr.id === 'tech_hub' || tr.id === 'resort_strip')) {
      score += dist?.policies?.rentStabilization ? 6 : 25;
    }
    if (dist?.policies?.rentStabilization) score -= 22;
    if (isInsideActiveShelter(t.x, t.y)) score -= 40;
    return score;
  };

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
        const reliefBoost = preShelteredCount > 0 ? 2 : 1;
        const stepDown = Math.max(1, Math.ceil((homelessCount - targetHomeless) * 0.3 * reliefBoost));
        homelessCount = Math.max(targetHomeless, homelessCount - stepDown);
      }
    }
    civ.homelessCount = homelessCount;

    const postShelteredCount = allocateSpatialBeds(homelessCount);
    const unshelteredAfterStep = Math.max(0, homelessCount - postShelteredCount);
    const desiredCamps =
      pop < HOMELESSNESS_MIN_POP || unshelteredAfterStep < 15
        ? 0
        : Math.min(MAX_ENCAMPMENTS_PER_CIV, Math.max(1, Math.floor(unshelteredAfterStep / 25)));

    // Clear invalid encampments first, then prioritize clearing camps inside active shelter radii or low-pressure wards.
    for (let i = currentEncampments.length - 1; i >= 0; i--) {
      const ct = currentEncampments[i];
      const stillValid = isValidEncampmentTile(ct, civ.id);
      if (!stillValid) {
        ct.hasEncampment = undefined;
        ctx.markTileDirty?.(ct.x, ct.y);
        currentEncampments.splice(i, 1);
      }
    }
    if (currentEncampments.length > desiredCamps) {
      const curScore = new Map<Tile, number>();
      for (const ct of currentEncampments) curScore.set(ct, districtDisplacementScore(ct));
      currentEncampments.sort((a, b) => curScore.get(a)! - curScore.get(b)!);
      while (currentEncampments.length > desiredCamps) {
        const ct = currentEncampments.shift()!;
        ct.hasEncampment = undefined;
        ctx.markTileDirty?.(ct.x, ct.y);
      }
    }

    // Spawn encampments preferentially in gentrifying high-pressure wards outside shelter coverage.
    if (currentEncampments.length < desiredCamps && campCandidates.length > 0) {
      const candScore = new Map<Tile, number>();
      for (const cand of campCandidates) candScore.set(cand, districtDisplacementScore(cand));
      campCandidates.sort((a, b) => {
        const diff = candScore.get(b)! - candScore.get(a)!;
        if (diff !== 0) return diff;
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

  const shelteredCount = allocateSpatialBeds(homelessCount);
  const unshelteredCount = Math.max(0, homelessCount - shelteredCount);
  const encampmentCount = currentEncampments.filter((t) => t.hasEncampment).length;
  const homelessnessRatePct = pop > 0 ? Math.round((homelessCount / pop) * 1000) / 10 : 0;

  const remedy = homelessnessRemedy(ctx, civ, {
    shelterCapacity,
    inactiveShelterCount,
    rentStabilizedCoveredPct,
  });
  let offline = '';
  if (inactiveShelterCount > 0) {
    const needs = (['road', 'water', 'power'] as const).filter((n) => shelterLacks.has(n));
    const list = needs.length > 1 ? `${needs.slice(0, -1).join(', ')} and ${needs[needs.length - 1]}` : needs[0];
    offline =
      inactiveShelterCount === 1
        ? `1 Homeless Shelter lacks ${list}, so it takes nobody in.`
        : `${inactiveShelterCount} Homeless Shelters lack ${list}, so they take nobody in.`;
  }

  let status: HomelessnessReport['status'] = 'stable';
  let summary = 'Housing is affordable and homelessness is minimal.';
  if (offline && shelterCapacity === 0 && homelessCount > 0) summary = offline;
  if (pop >= HOMELESSNESS_MIN_POP) {
    if (homelessnessRatePct >= HOMELESSNESS_CRISIS_SHARE_PCT) {
      status = 'crisis';
      summary = [
        `${homelessCount} residents lack affordable housing (${unshelteredCount} unsheltered${
          hotspotDistrictName ? `, most in ${hotspotDistrictName}` : ''
        }).`,
        offline,
        remedy,
      ]
        .filter(Boolean)
        .join(' ');
    } else if (
      homelessnessRatePct >= 1.5 ||
      unshelteredCount >= 40 ||
      rentBurdenPct >= 62 ||
      inactiveShelterCount > 0
    ) {
      status = 'tight';
      summary = [
        offline,
        `Rent burden is ${rentBurdenPct}%${hotspotDistrictName ? ` (highest in ${hotspotDistrictName})` : ''} with ${homelessCount} unhoused residents.`,
        remedy,
      ]
        .filter(Boolean)
        .join(' ');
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
    hotspotDistrictName,
    inactiveShelterCount,
    rentStabilizedCoveredPct,
    loftCount,
    localCoveragePct,
    unservicedShelterCoords: unservicedShelterCoords.length > 0 ? unservicedShelterCoords : undefined,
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

/**
 * Happiness penalty (0..15) on the Homes need from unsheltered homelessness. It follows the share of the population
 * sleeping rough, so a village and a metropolis in the same state lose the same mood.
 */
export function homelessnessHappinessPenalty(civ: Pick<Civilization, 'population' | 'homelessCount' | 'homelessnessReport'>): number {
  if ((civ.population ?? 0) < HOMELESSNESS_MIN_POP) return 0;
  const report = civ.homelessnessReport;
  const unsheltered = report
    ? Math.max(0, report.homelessCount - report.shelteredCount)
    : Math.max(0, civ.homelessCount ?? 0);
  if (unsheltered <= 2) return 0; // a couple of people is not a citywide mood
  const sharePct = (unsheltered / civ.population) * 100;
  return Math.min(HOMELESSNESS_PENALTY_MAX, Math.round(sharePct * HOMELESSNESS_PENALTY_PER_PCT));
}
