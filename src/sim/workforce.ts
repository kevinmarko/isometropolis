import {
  getDepartmentBudgetMult,
  getMultiTileSize,
  isMultiTile,
  isMultiTilePrimary,
} from './constants.ts';
import { isResidentialServiceTarget } from './serviceCapacity.ts';
import {
  Civilization,
  DemographicsReport,
  DistrictDemographicSummary,
  GenerationalCohorts,
  MAP_SIZE,
  MigrationReport,
  NeighborhoodCivReport,
  StaffingBottleneckEntry,
  StaffingBottleneckStructure,
  Tile,
  WorkforceTiers,
  WorldContext,
} from '../types.ts';
import type { CitySystemsReport } from './citySystems.ts';

export const HIGH_ERA_STAFFING_STRUCTURES: readonly StaffingBottleneckStructure[] = [
  'office_tower',
  'mage_tower',
  'botanical_dome',
  'spaceport',
  'data_center',
  'pharma_lab',
  'electronics_plant',
] as const;

const HIGH_ERA_STAFFING_REQS: Record<
  StaffingBottleneckStructure,
  { scholars: number; artisans: number }
> = {
  office_tower: { scholars: 4, artisans: 4 },
  mage_tower: { scholars: 2, artisans: 3 },
  botanical_dome: { scholars: 5, artisans: 3 },
  spaceport: { scholars: 8, artisans: 4 },
  data_center: { scholars: 4, artisans: 3 },
  pharma_lab: { scholars: 4, artisans: 3 },
  electronics_plant: { scholars: 3, artisans: 4 },
};

const BASELINE_YOUTH_SHARE = 0.28;
const BASELINE_WORKING_SHARE = 0.6;
const NEWCOMER_YOUTH_SHARE = 0.3;
const NEWCOMER_WORKING_SHARE = 0.62;

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

function emptyBottlenecks(): StaffingBottleneckEntry[] {
  return HIGH_ERA_STAFFING_STRUCTURES.map((structure) => ({
    structure,
    buildingCount: 0,
    requiredScholars: 0,
    assignedScholars: 0,
    requiredArtisans: 0,
    assignedArtisans: 0,
    staffingRatio: 1,
    bottlenecked: false,
  }));
}

export function cloneWorkforceTiers(w?: WorkforceTiers): WorkforceTiers | undefined {
  if (!w) return undefined;
  return {
    ...w,
    migratedArtisans:
      w.migratedArtisans === undefined
        ? undefined
        : Number.isFinite(w.migratedArtisans)
          ? w.migratedArtisans
          : 0,
    migratedScholars:
      w.migratedScholars === undefined
        ? undefined
        : Number.isFinite(w.migratedScholars)
          ? w.migratedScholars
          : 0,
    staffingBottlenecks: Array.isArray(w.staffingBottlenecks)
      ? w.staffingBottlenecks.map((b) => ({ ...b }))
      : emptyBottlenecks(),
  };
}

export function cloneDemographicsReport(d?: DemographicsReport): DemographicsReport | undefined {
  if (!d) return undefined;
  return {
    ...d,
    districtCohorts: Array.isArray(d.districtCohorts)
      ? d.districtCohorts.map((dc) => ({
          ...dc,
          cohorts: { ...dc.cohorts },
        }))
      : undefined,
  };
}

export function cloneMigrationReport(m?: MigrationReport): MigrationReport | undefined {
  if (!m) return undefined;
  return {
    ...m,
    drivers: Array.isArray(m.drivers) ? [...m.drivers] : [],
  };
}

function distributePopulationByShares(
  total: number,
  youthShare: number,
  workingShare: number
): GenerationalCohorts {
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  if (safeTotal === 0) return { youth: 0, workingAge: 0, seniors: 0 };
  const safeYouthShare = Number.isFinite(youthShare) ? clamp(youthShare, 0, 1) : BASELINE_YOUTH_SHARE;
  const safeWorkingShare = Number.isFinite(workingShare)
    ? clamp(workingShare, 0, 1)
    : BASELINE_WORKING_SHARE;
  const youth = Math.min(safeTotal, Math.max(0, Math.round(safeTotal * safeYouthShare)));
  const remainingAfterYouth = safeTotal - youth;
  const workingAge = Math.min(
    remainingAfterYouth,
    Math.max(0, Math.round(safeTotal * safeWorkingShare))
  );
  const seniors = Math.max(0, safeTotal - youth - workingAge);
  return { youth, workingAge, seniors };
}

export function computePensionMetrics(
  era: number,
  workingAge: number,
  seniors: number
): { pensionCostGold: number; netPensionBalanceGold: number } {
  const safeEra = Number.isFinite(era) ? Math.max(1, era) : 1;
  const safeWorking = Number.isFinite(workingAge) ? Math.max(0, workingAge) : 0;
  const safeSeniors = Number.isFinite(seniors) ? Math.max(0, seniors) : 0;
  const pensionCostGold = Number((safeSeniors * (0.04 + safeEra * 0.008)).toFixed(2));
  const payrollContribution = Number((safeWorking * (0.025 + safeEra * 0.005)).toFixed(2));
  const netPensionBalanceGold = Number((payrollContribution - pensionCostGold).toFixed(2));
  return { pensionCostGold, netPensionBalanceGold };
}

export function computeTreasuryPensionDrag(
  demo?: Pick<DemographicsReport, 'pensionCostGold' | 'netPensionBalanceGold'>
): number {
  if (!demo) return 0;
  const gross = Number.isFinite(demo.pensionCostGold) ? Math.max(0, demo.pensionCostGold) : 0;
  const net = Number.isFinite(demo.netPensionBalanceGold) ? demo.netPensionBalanceGold : 0;
  // Worker payroll contributions cover 80% of gross pensions when in surplus; any unfunded deficit hits the treasury 1:1.
  const drag = net >= 0 ? gross * 0.2 : gross * 0.2 + Math.abs(net);
  return Number(drag.toFixed(2));
}

function computeAvgAgeFromCohorts(c: GenerationalCohorts): number {
  const total = c.youth + c.workingAge + c.seniors;
  if (total <= 0) return 34;
  return Number(((c.youth * 12 + c.workingAge * 37 + c.seniors * 70) / total).toFixed(2));
}

export function createDefaultDemographics(pop: number, era = 1): DemographicsReport {
  const safePop = Number.isFinite(pop) ? Math.max(0, Math.floor(pop)) : 0;
  const cohorts = distributePopulationByShares(
    safePop,
    BASELINE_YOUTH_SHARE,
    BASELINE_WORKING_SHARE
  );
  const youthSharePct = safePop > 0 ? Math.round((cohorts.youth / safePop) * 100) : 28;
  const workingSharePct = safePop > 0 ? Math.round((cohorts.workingAge / safePop) * 100) : 60;
  const seniorSharePct = safePop > 0 ? Math.max(0, 100 - youthSharePct - workingSharePct) : 12;
  const { pensionCostGold, netPensionBalanceGold } = computePensionMetrics(
    era,
    cohorts.workingAge,
    cohorts.seniors
  );
  return {
    youth: cohorts.youth,
    workingAge: cohorts.workingAge,
    seniors: cohorts.seniors,
    youthSharePct,
    workingSharePct,
    seniorSharePct,
    avgCohortAgeYears: safePop > 0 ? computeAvgAgeFromCohorts(cohorts) : 34,
    schoolDemandFactor: 1,
    seniorCareDemandFactor: 1,
    hospitalAccessPct: 50,
    parkAccessPct: 50,
    transitAccessPct: 0,
    pensionCostGold,
    netPensionBalanceGold,
    agingAccumulator: 0,
    districtCohorts: [],
  };
}

export function createDefaultWorkforce(pop: number, workingAgeOverride?: number): WorkforceTiers {
  const safePop = Number.isFinite(pop) ? Math.max(0, Math.floor(pop)) : 0;
  const workingPool =
    workingAgeOverride !== undefined && Number.isFinite(workingAgeOverride)
      ? Math.max(0, Math.floor(workingAgeOverride))
      : Math.round(safePop * BASELINE_WORKING_SHARE);
  return {
    laborers: workingPool,
    artisans: 0,
    scholarsEngineers: 0,
    artisanCapacity: 0,
    scholarCapacity: 0,
    artisanSharePct: 0,
    scholarSharePct: 0,
    staffingBottlenecks: emptyBottlenecks(),
    highEraStaffingMult: 1,
    migratedArtisans: 0,
    migratedScholars: 0,
    universitiesCount: 0,
    academiesCount: 0,
    highSchoolsCount: 0,
  };
}

export function createDefaultMigration(): MigrationReport {
  return {
    brainDrainOut: 0,
    talentInflow: 0,
    netSkilledDelta: 0,
    pushScore: 0,
    pullScore: 0,
    drivers: [],
  };
}

function reconcileWorkforceSum(w: WorkforceTiers, workingAge: number): void {
  const pool = Math.max(0, Math.floor(Number.isFinite(workingAge) ? workingAge : 0));
  let scholars = Math.max(
    0,
    Math.floor(Number.isFinite(w.scholarsEngineers) ? w.scholarsEngineers : 0)
  );
  let artisans = Math.max(0, Math.floor(Number.isFinite(w.artisans) ? w.artisans : 0));
  let laborers = Math.max(0, Math.floor(Number.isFinite(w.laborers) ? w.laborers : 0));
  const curSum = laborers + artisans + scholars;
  if (curSum < pool) {
    laborers += pool - curSum;
  } else if (curSum > pool) {
    let excess = curSum - pool;
    const cutLab = Math.min(laborers, excess);
    laborers -= cutLab;
    excess -= cutLab;
    if (excess > 0) {
      const cutArt = Math.min(artisans, excess);
      artisans -= cutArt;
      excess -= cutArt;
    }
    if (excess > 0) {
      scholars = Math.max(0, scholars - excess);
    }
  }
  w.laborers = laborers;
  w.artisans = artisans;
  w.scholarsEngineers = scholars;
  const rawArtPct = pool > 0 ? Math.round((artisans / pool) * 100) : 0;
  const rawSchPct = pool > 0 ? Math.round((scholars / pool) * 100) : 0;
  w.artisanSharePct = Number.isFinite(rawArtPct) ? rawArtPct : 0;
  w.scholarSharePct = Number.isFinite(rawSchPct) ? rawSchPct : 0;
}

export function syncCivCohortsToPopulation(civ: Civilization): void {
  const pop = Math.max(0, Math.floor(Number.isFinite(civ.population) ? civ.population : 0));
  if (!civ.demographics) {
    civ.demographics = createDefaultDemographics(pop, civ.era);
  }
  const d = civ.demographics;
  let youth = Math.max(0, Math.floor(Number.isFinite(d.youth) ? d.youth : 0));
  let workingAge = Math.max(0, Math.floor(Number.isFinite(d.workingAge) ? d.workingAge : 0));
  let seniors = Math.max(0, Math.floor(Number.isFinite(d.seniors) ? d.seniors : 0));
  const curSum = youth + workingAge + seniors;

  if (pop === 0) {
    youth = 0;
    workingAge = 0;
    seniors = 0;
  } else if (curSum === 0) {
    const fresh = distributePopulationByShares(pop, BASELINE_YOUTH_SHARE, BASELINE_WORKING_SHARE);
    youth = fresh.youth;
    workingAge = fresh.workingAge;
    seniors = fresh.seniors;
  } else if (curSum < pop) {
    const delta = pop - curSum;
    const added = distributePopulationByShares(delta, NEWCOMER_YOUTH_SHARE, NEWCOMER_WORKING_SHARE);
    youth += added.youth;
    workingAge += added.workingAge;
    seniors += added.seniors;
  } else if (curSum > pop) {
    const ratio = pop / curSum;
    youth = Math.floor(youth * ratio);
    workingAge = Math.floor(workingAge * ratio);
    seniors = Math.floor(seniors * ratio);
    let rem = pop - (youth + workingAge + seniors);
    while (rem > 0) {
      if (workingAge <= youth && workingAge <= seniors) workingAge++;
      else if (youth <= seniors) youth++;
      else seniors++;
      rem--;
    }
  }

  d.youth = youth;
  d.workingAge = workingAge;
  d.seniors = seniors;
  if (pop > 0) {
    d.youthSharePct = Math.round((youth / pop) * 100);
    d.workingSharePct = Math.round((workingAge / pop) * 100);
    d.seniorSharePct = Math.max(0, 100 - d.youthSharePct - d.workingSharePct);
    const inferredAge = computeAvgAgeFromCohorts({ youth, workingAge, seniors });
    if (!Number.isFinite(d.avgCohortAgeYears) || curSum === 0) {
      d.avgCohortAgeYears = inferredAge;
    } else if (curSum !== pop) {
      const popChangeRatio = clamp(Math.abs(pop - curSum) / Math.max(1, pop), 0.05, 1);
      const step = (inferredAge - d.avgCohortAgeYears) * popChangeRatio;
      d.avgCohortAgeYears = Number(clamp(d.avgCohortAgeYears + step, 24, 62).toFixed(3));
    }
  } else {
    d.youthSharePct = 0;
    d.workingSharePct = 0;
    d.seniorSharePct = 0;
    d.avgCohortAgeYears = 34;
  }
  const { pensionCostGold, netPensionBalanceGold } = computePensionMetrics(civ.era, workingAge, seniors);
  d.pensionCostGold = pensionCostGold;
  d.netPensionBalanceGold = netPensionBalanceGold;

  if (!civ.workforce) {
    civ.workforce = createDefaultWorkforce(pop, workingAge);
  } else {
    reconcileWorkforceSum(civ.workforce, workingAge);
  }
  if (!civ.migration) {
    civ.migration = createDefaultMigration();
  }
}

export function getCivActiveWorkforce(civ?: Civilization): number {
  if (!civ) return 6;
  const pop = Number.isFinite(civ.population) ? Math.max(0, Math.floor(civ.population)) : 0;
  const workingAge = civ.demographics?.workingAge;
  if (typeof workingAge === 'number' && Number.isFinite(workingAge) && (pop === 0 || workingAge > 0)) {
    return Math.max(6, Math.floor(workingAge));
  }
  return Math.max(6, Math.round(pop * BASELINE_WORKING_SHARE));
}

/**
 * Share of normal job-filling left after conscription (`civ.warEconomy.outputMult`, written by the war-economy tick).
 * Old saves, AI civs without a war economy and bad values read as 1, so nothing changes for them.
 */
export function getCivWarOutputMult(civ?: Civilization): number {
  const raw = civ?.warEconomy?.outputMult ?? 1;
  return Number.isFinite(raw) ? clamp(raw, 0, 1) : 1;
}

/** Workers of `count` still at their jobs once conscripts are away. Exactly `count` at full output. */
function employedShare(count: number, outputMult: number): number {
  return outputMult >= 1 ? count : Math.floor(count * outputMult);
}

/**
 * Working-age people actually filling jobs: the active workforce less the conscripts drawn by the civ's army. Same as
 * `getCivActiveWorkforce` in peace. Use this (not the active workforce) where jobs are filled; conscription maths uses
 * the active workforce as its denominator.
 */
export function getCivEmployedWorkforce(civ?: Civilization): number {
  const active = getCivActiveWorkforce(civ);
  const mult = getCivWarOutputMult(civ);
  return mult >= 1 ? active : Math.max(1, Math.floor(active * mult));
}

export interface CivWorkforceEvalInput {
  schools: number;
  highSchools?: number;
  workshops: number;
  academies: number;
  universities: number;
  domes: number;
  spaceports: number;
  officeCount: number;
  mageTowers: number;
  dataCenters?: number;
  pharmaLabs?: number;
  electronicsPlants?: number;
  avgLandValue: number;
  avgPollution: number;
  avgCrime: number;
  transitPct: number;
  effHealth: number;
}

function isTargetOccupiedBuilding(t: Tile): boolean {
  const s = t.structure;
  if (
    s === 'none' ||
    s === 'ruins' ||
    s === 'wall' ||
    s === 'gate' ||
    s === 'road' ||
    s === 'bridge' ||
    s === 'drawbridge' ||
    s === 'canal' ||
    s === 'quay' ||
    s === 'pedestrian_street' ||
    s === 'rail_track' ||
    s === 'rail_bridge'
  ) {
    return false;
  }
  return !isMultiTile(t) || isMultiTilePrimary(t);
}

interface CareFootprint {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  rSq: number;
}

function makeCareFootprint(t: Tile, rSq: number): CareFootprint {
  const { w, h } = getMultiTileSize(t);
  return {
    x0: t.x,
    y0: t.y,
    x1: t.x + Math.max(1, w) - 1,
    y1: t.y + Math.max(1, h) - 1,
    rSq,
  };
}

function withinCareFootprint(tx: number, ty: number, fp: CareFootprint): boolean {
  const dx = tx < fp.x0 ? fp.x0 - tx : tx > fp.x1 ? tx - fp.x1 : 0;
  const dy = ty < fp.y0 ? fp.y0 - ty : ty > fp.y1 ? ty - fp.y1 : 0;
  return dx * dx + dy * dy <= fp.rSq;
}

function computeCareAccessForTiles(
  targetTiles: Tile[],
  hospitals: CareFootprint[],
  parks: CareFootprint[]
): { hospitalAccessPct: number; parkAccessPct: number; transitAccessPct: number } {
  if (targetTiles.length === 0) {
    return { hospitalAccessPct: 0, parkAccessPct: 0, transitAccessPct: 0 };
  }
  const resTiles = targetTiles.filter((t) => isResidentialServiceTarget(t));
  const careSample = resTiles.length > 0 ? resTiles : targetTiles;
  let hospHit = 0;
  for (let i = 0; i < resTiles.length; i++) {
    const t = resTiles[i];
    for (let h = 0; h < hospitals.length; h++) {
      if (withinCareFootprint(t.x, t.y, hospitals[h])) {
        hospHit++;
        break;
      }
    }
  }
  let parkHit = 0;
  let transitSum = 0;
  for (let i = 0; i < careSample.length; i++) {
    const t = careSample[i];
    transitSum += clamp(t.transitCoverage ?? 0, 0, 100);
    for (let p = 0; p < parks.length; p++) {
      if (withinCareFootprint(t.x, t.y, parks[p])) {
        parkHit++;
        break;
      }
    }
  }
  const n = careSample.length;
  return {
    hospitalAccessPct: resTiles.length > 0 ? Math.round((hospHit / resTiles.length) * 100) : 0,
    parkAccessPct: Math.round((parkHit / n) * 100),
    transitAccessPct: Math.round(transitSum / n),
  };
}

function apportionPool(reqs: readonly number[], available: number): number[] {
  let totalReq = 0;
  for (let i = 0; i < reqs.length; i++) totalReq += reqs[i];
  if (totalReq <= 0 || available <= 0) return reqs.map(() => 0);
  if (available >= totalReq) return [...reqs];
  const target = Math.min(totalReq, Math.max(0, Math.floor(available)));
  const assigned = new Array<number>(reqs.length).fill(0);
  const remainders: Array<{ idx: number; rem: number }> = [];
  let sum = 0;
  for (let i = 0; i < reqs.length; i++) {
    const exact = (reqs[i] * target) / totalReq;
    const fl = Math.floor(exact);
    assigned[i] = fl;
    sum += fl;
    if (fl < reqs[i]) {
      remainders.push({ idx: i, rem: exact - fl });
    }
  }
  remainders.sort((a, b) => b.rem - a.rem || a.idx - b.idx);
  let left = target - sum;
  for (let i = 0; i < remainders.length && left > 0; i++) {
    assigned[remainders[i].idx]++;
    left--;
  }
  return assigned;
}

function computePushPullMetrics(
  civ: Civilization,
  universities: number,
  academies: number,
  highSchools: number,
  avgLandValue: number,
  avgPollution: number,
  avgCrime: number,
  transitPct: number,
  effHealth: number,
  educationLevel: number
): { pushScore: number; pullScore: number; drivers: string[] } {
  const safeTaxRate = Number.isFinite(civ.taxRate) ? civ.taxRate : 9;
  const effectiveTax = civ.taxPolicy
    ? (Number.isFinite(civ.taxPolicy.residentialTaxPct) ? civ.taxPolicy.residentialTaxPct : safeTaxRate) * 0.55 +
      (Number.isFinite(civ.taxPolicy.commercialTaxPct) ? civ.taxPolicy.commercialTaxPct : safeTaxRate) * 0.45
    : safeTaxRate;
  const safePoll = Number.isFinite(avgPollution) ? avgPollution : 0;
  const safeLv = Number.isFinite(avgLandValue) ? avgLandValue : 45;
  const safeCrime = Number.isFinite(avgCrime) ? avgCrime : 0;
  const safeTransit = Number.isFinite(transitPct) ? transitPct : 0;
  const safeHealth = Number.isFinite(effHealth) ? effHealth : 80;
  const safeEdu = Number.isFinite(educationLevel) ? educationLevel : 25;
  const safePop = Number.isFinite(civ.population) ? Math.max(0, civ.population) : 0;
  const safeCap = Number.isFinite(civ.housingCap) ? civ.housingCap : 0;
  const safeUnis = Number.isFinite(universities) ? Math.max(0, universities) : 0;
  const safeAcads = Number.isFinite(academies) ? Math.max(0, academies) : 0;
  const safeHigh = Number.isFinite(highSchools) ? Math.max(0, highSchools) : 0;
  const safeTrophies = Number.isFinite(civ.regionalTrophies) ? Math.max(0, civ.regionalTrophies!) : 0;

  const taxPush = Math.max(0, (effectiveTax - 10) * 7);
  const smogPush = Math.max(0, (safePoll - 22) * 1.15);
  const capRatio = safeCap > 0 ? safePop / safeCap : 1.15;
  const capPush = Math.max(0, (capRatio - 0.92) * 140);
  const rawAff = civ.neighborhoodReport?.affordabilityPct;
  const affPct = typeof rawAff === 'number' && Number.isFinite(rawAff) ? rawAff : 75;
  const affPush = civ.neighborhoodReport ? Math.max(0, (46 - affPct) * 0.9) : 0;
  const housingPush = clamp(capPush + affPush, 0, 45);
  const pushScore = clamp(Math.round(taxPush + smogPush + housingPush), 0, 100);

  const livabilityScore = clamp(
    Math.round(
      safeHealth * 0.46 +
        safeLv * 0.32 +
        safeEdu * 0.14 +
        safeTransit * 0.14 -
        safePoll * 0.22 -
        safeCrime * 0.18
    ),
    10,
    100
  );
  const lowTaxPull = Math.max(0, (9 - effectiveTax) * 4);
  const livabilityPull = Math.max(0, (livabilityScore - 52) * 1.15) + lowTaxPull;
  const uniPull = Math.min(40, safeUnis * 14 + safeAcads * 4 + Math.min(8, safeHigh * 3) + safeTrophies * 3);
  const pullScore = clamp(Math.round(livabilityPull + uniPull), 0, 100);

  const drivers: string[] = [];
  if (effectiveTax >= 12) drivers.push('high_tax');
  if (safePoll >= 30) drivers.push('smog');
  if ((safeCap > 0 && safePop >= safeCap) || affPct < 42) {
    drivers.push('housing_squeeze');
  }
  if (livabilityScore >= 68) drivers.push('high_livability');
  if (safeUnis >= 1) drivers.push('university_magnet');

  return { pushScore, pullScore, drivers };
}

export function evaluateCivWorkforceAndDemographics(
  ctx: WorldContext,
  civ: Civilization,
  input: CivWorkforceEvalInput,
  ownedTiles: Tile[],
  neighReport?: NeighborhoodCivReport
): {
  workforce: number;
  workforceTiers: WorkforceTiers;
  demographics: DemographicsReport;
  migration: MigrationReport;
  educationLevel: number;
} {
  syncCivCohortsToPopulation(civ);
  const demo = civ.demographics!;
  const pop = Number.isFinite(civ.population) ? Math.max(0, Math.floor(civ.population)) : 0;
  const pool = pop > 0 ? demo.workingAge : 0;
  const scalarWorkforce = Math.max(6, pool);

  const safeSchools = Number.isFinite(input.schools) ? Math.max(0, input.schools) : 0;
  const safeHighSchools = Number.isFinite(input.highSchools) ? Math.max(0, input.highSchools!) : 0;
  const safeWorkshops = Number.isFinite(input.workshops) ? Math.max(0, input.workshops) : 0;
  const safeAcademies = Number.isFinite(input.academies) ? Math.max(0, input.academies) : 0;
  const safeUniversities = Number.isFinite(input.universities) ? Math.max(0, input.universities) : 0;
  const safeDomes = Number.isFinite(input.domes) ? Math.max(0, input.domes) : 0;
  const safeSpaceports = Number.isFinite(input.spaceports) ? Math.max(0, input.spaceports) : 0;
  const safeOffices = Number.isFinite(input.officeCount) ? Math.max(0, input.officeCount) : 0;
  const safeMages = Number.isFinite(input.mageTowers) ? Math.max(0, input.mageTowers) : 0;
  const safeDataCenters = Number.isFinite(input.dataCenters) ? Math.max(0, input.dataCenters!) : 0;
  const safePharmaLabs = Number.isFinite(input.pharmaLabs) ? Math.max(0, input.pharmaLabs!) : 0;
  const safeElectronics = Number.isFinite(input.electronicsPlants) ? Math.max(0, input.electronicsPlants!) : 0;

  const structureCounts: Record<StaffingBottleneckStructure, number> = {
    office_tower: safeOffices,
    mage_tower: safeMages,
    botanical_dome: safeDomes,
    spaceport: safeSpaceports,
    data_center: safeDataCenters,
    pharma_lab: safePharmaLabs,
    electronics_plant: safeElectronics,
  };
  let totalReqScholars = 0;
  let totalReqArtisans = 0;
  for (const s of HIGH_ERA_STAFFING_STRUCTURES) {
    const cnt = structureCounts[s];
    if (cnt > 0) {
      totalReqScholars += cnt * HIGH_ERA_STAFFING_REQS[s].scholars;
      totalReqArtisans += cnt * HIGH_ERA_STAFFING_REQS[s].artisans;
    }
  }

  // 1) 3-Tier Workforce Pipeline (Laborers -> Artisans -> Scholars & Engineers)
  // Scale campus & guild class sizes smoothly once a city grows into a large metropolis (pool > 180),
  // while keeping small-town bottlenecks crisp and 0 capacity whenever no facilities exist.
  const eduBudgetMult = getDepartmentBudgetMult(civ, 'educationHealth', 'education'); // [review-fix]
  const metroScale =
    1 + Math.min(6.5, Math.max(0, pool - 180) / 95) + Math.max(0, pool - 800) / 250;
  const facilityScale = eduBudgetMult * metroScale;
  const artisanCapacity = Math.round((safeSchools * 16 + safeHighSchools * 28 + safeWorkshops * 8) * facilityScale);
  // Libraries and Science Halls train scholars too (campus buildings of the civ), and a Tier II+ campus graduates more
  // (civ.campusSynergy.scholarBonusPct, set by evaluateCampusSynergy).
  let campusLibraries = 0;
  let campusScienceHalls = 0;
  for (let i = 0; i < ownedTiles.length; i++) {
    const ot = ownedTiles[i];
    if (ot.buildProgress < 80 || (ot.structure !== 'library' && ot.structure !== 'science_hall' && ot.structure !== 'lecture_hall')) continue;
    if (isMultiTile(ot) && !isMultiTilePrimary(ot)) continue;
    if (ot.structure === 'library') campusLibraries++;
    else campusScienceHalls++;
  }
  const campusScholarMult = 1 + Math.max(0, civ.campusSynergy?.scholarBonusPct ?? 0) / 100;
  const campusScholarCap = Math.round(
    (safeAcademies * 10 + safeUniversities * 18 + safeHighSchools * 6 + campusLibraries * 5 + campusScienceHalls * 9) *
      facilityScale *
      campusScholarMult
  );
  const fellowshipScholarCap = safeDomes * 4 + safeSpaceports * 5;
  const scholarCapacity = campusScholarCap + fellowshipScholarCap;

  const artisansTrained = Math.min(pool, artisanCapacity);
  const directScholarRecruits =
    scholarCapacity > 0
      ? artisansTrained === 0 && totalReqScholars > 0 && campusScholarCap > 0
        ? Math.min(pool, Math.floor(campusScholarCap * 0.5) + Math.floor(fellowshipScholarCap * 0.2))
        : Math.min(Math.max(0, pool - artisansTrained), Math.floor(scholarCapacity * 0.2))
      : 0;
  const gradScholarSlots = Math.max(0, scholarCapacity - directScholarRecruits);
  const promoRate = safeHighSchools > 0 ? Math.min(0.72, 0.5 + safeHighSchools * 0.08) : 0.5;
  const promotedArtisans =
    gradScholarSlots > 0 ? Math.min(gradScholarSlots, Math.floor(artisansTrained * promoRate)) : 0;
  const baseScholars = directScholarRecruits + promotedArtisans;
  const untrainedLaborers = Math.max(0, pool - artisansTrained - directScholarRecruits);
  const refillShare = pool > 180 ? Math.min(0.85, 0.55 + (pool - 180) / 200) : 0;
  const replacementArtisans =
    refillShare > 0 ? Math.min(untrainedLaborers, Math.ceil(promotedArtisans * refillShare)) : 0;
  const baseArtisans = Math.max(0, artisansTrained - promotedArtisans + replacementArtisans);

  const maxOffset = Math.max(8, Math.floor(pool * 0.5));
  const rawMigS = civ.workforce?.migratedScholars;
  const rawMigA = civ.workforce?.migratedArtisans;
  const migS = clamp(Math.round(Number.isFinite(rawMigS) ? rawMigS! : 0), -maxOffset, maxOffset);
  const migA = clamp(Math.round(Number.isFinite(rawMigA) ? rawMigA! : 0), -maxOffset, maxOffset);

  const scholarsEngineers = clamp(baseScholars + migS, 0, pool);
  const artisans = clamp(baseArtisans + migA, 0, Math.max(0, pool - scholarsEngineers));
  const laborers = Math.max(0, pool - artisans - scholarsEngineers);

  const artisanSharePct = pool > 0 ? Math.round((artisans / pool) * 100) : 0;
  const scholarSharePct = pool > 0 ? Math.round((scholarsEngineers / pool) * 100) : 0;

  const hasHigherEd = safeUniversities + safeAcademies + campusLibraries + campusScienceHalls > 0;
  const ladderEduBonus = safeHighSchools > 0 ? (safeSchools > 0 && hasHigherEd ? 10 : safeSchools > 0 ? 6 : 4) : 0;
  const computedEdu = clamp(
    Math.round(15 + artisanSharePct * 0.45 + scholarSharePct * 0.95 + ladderEduBonus),
    10,
    100
  );
  civ.educationLevel = computedEdu;

  // 2) High-Era Skilled Staffing Bottlenecks
  // Jobs are filled here. Conscripts called up by the civ's army (warEconomy.outputMult) are away from their jobs, so
  // only the employed share of each tier staffs buildings. The tiers themselves still count everyone who lives here.
  const warOutputMult = getCivWarOutputMult(civ);
  const employedScholars = employedShare(scholarsEngineers, warOutputMult);
  const employedArtisans = employedShare(artisans, warOutputMult);
  const scholarFulfill = totalReqScholars > 0 ? Math.min(1, employedScholars / totalReqScholars) : 1;
  const artisanFulfill = totalReqArtisans > 0 ? Math.min(1, employedArtisans / totalReqArtisans) : 1;
  const hasHighEraBuildings = totalReqScholars + totalReqArtisans > 0;
  const anyShortage =
    hasHighEraBuildings && (employedScholars < totalReqScholars || employedArtisans < totalReqArtisans);
  const relaxedMode = ctx.crisisSettings?.enabled === false;
  const minStaffingFloor = relaxedMode ? 0.85 : 0.25;
  const rawHighMult = hasHighEraBuildings
    ? Number(
        clamp(
          minStaffingFloor + (1 - minStaffingFloor) * (scholarFulfill * 0.7 + artisanFulfill * 0.3),
          minStaffingFloor,
          1.0
        ).toFixed(2)
      )
    : 1;
  const globalHighMult = anyShortage ? Math.min(0.99, rawHighMult) : rawHighMult;

  const reqScholarsArr = HIGH_ERA_STAFFING_STRUCTURES.map(
    (s) => structureCounts[s] * HIGH_ERA_STAFFING_REQS[s].scholars
  );
  const reqArtisansArr = HIGH_ERA_STAFFING_STRUCTURES.map(
    (s) => structureCounts[s] * HIGH_ERA_STAFFING_REQS[s].artisans
  );
  const assignedScholarsArr = apportionPool(reqScholarsArr, employedScholars);
  const assignedArtisansArr = apportionPool(reqArtisansArr, employedArtisans);

  const staffingBottlenecks: StaffingBottleneckEntry[] = HIGH_ERA_STAFFING_STRUCTURES.map((structure, idx) => {
    const cnt = structureCounts[structure];
    const reqS = reqScholarsArr[idx];
    const reqA = reqArtisansArr[idx];
    const assignedS = assignedScholarsArr[idx];
    const assignedA = assignedArtisansArr[idx];
    const ratio = cnt > 0 ? globalHighMult : 1;
    return {
      structure,
      buildingCount: cnt,
      requiredScholars: reqS,
      assignedScholars: assignedS,
      requiredArtisans: reqA,
      assignedArtisans: assignedA,
      staffingRatio: ratio,
      bottlenecked: cnt > 0 && (assignedS < reqS || assignedA < reqA || ratio < 1),
    };
  });

  const workforceTiers: WorkforceTiers = {
    laborers,
    artisans,
    scholarsEngineers,
    artisanCapacity,
    scholarCapacity,
    artisanSharePct,
    scholarSharePct,
    staffingBottlenecks,
    highEraStaffingMult: globalHighMult,
    migratedArtisans: migA,
    migratedScholars: migS,
    universitiesCount: safeUniversities,
    academiesCount: safeAcademies,
    highSchoolsCount: safeHighSchools,
  };
  civ.workforce = workforceTiers;

  // 3) Generational Cohorts & District Care Access (paceYear only)
  const currentPaceYear = Number.isFinite(ctx.paceYear) ? ctx.paceYear : 1;
  const hospitals: CareFootprint[] = [];
  const parks: CareFootprint[] = [];
  const allOccupied: Tile[] = [];
  const byDistrict = new Map<number, Tile[]>();

  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.buildProgress >= 80 && (!isMultiTile(t) || isMultiTilePrimary(t))) {
      if (t.structure === 'hospital') hospitals.push(makeCareFootprint(t, 81));
      else if (t.structure === 'neighborhood_clinic') hospitals.push(makeCareFootprint(t, 36));
      else if (t.structure === 'medical_research_center') hospitals.push(makeCareFootprint(t, 121));
      else if (
        t.structure === 'park' ||
        t.structure === 'theme_plaza' ||
        t.structure === 'campus_quad' ||
        (t.sunkenHighway && Boolean(t.parkCapStyle))
      ) {
        parks.push(makeCareFootprint(t, 25));
      } else if (t.structure === 'campsite' || t.structure === 'naturist_camp') {
        parks.push(makeCareFootprint(t, 36));
      } else if (
        t.structure === 'botanical_dome' ||
        t.structure === 'botanical_conservatory' ||
        t.structure === 'beach_resort' ||
        t.structure === 'zoo'
      ) {
        parks.push(makeCareFootprint(t, 49));
      } else if (t.structure === 'world_tree_sanctum') {
        parks.push(makeCareFootprint(t, 81));
      }
    }
    if (isTargetOccupiedBuilding(t)) {
      allOccupied.push(t);
      if (t.districtId) {
        let arr = byDistrict.get(t.districtId);
        if (!arr) {
          arr = [];
          byDistrict.set(t.districtId, arr);
        }
        arr.push(t);
      }
    }
  }

  const civCare = computeCareAccessForTiles(allOccupied, hospitals, parks);
  const districtCohorts: DistrictDemographicSummary[] = [];
  const civDistricts = ctx.districts.filter((d) => d.civId === civ.id);
  const totalOccupiedCount = Math.max(1, allOccupied.length);

  for (let di = 0; di < civDistricts.length; di++) {
    const d = civDistricts[di];
    const dTiles = byDistrict.get(d.id) ?? [];
    let ageSum = 0;
    for (let ti = 0; ti < dTiles.length; ti++) {
      const bt = dTiles[ti];
      ageSum += Math.max(0, currentPaceYear - (bt.builtYear ?? currentPaceYear));
    }
    const avgBuildingAge = dTiles.length > 0 ? ageSum / dTiles.length : 0;
    const ageOffset = avgBuildingAge - 6;
    const dSeniorPct = clamp(Math.round(demo.seniorSharePct + ageOffset * 0.85), 5, 55);
    const dYouthPct = clamp(Math.round(demo.youthSharePct - ageOffset * 0.55), 8, 45);
    const dPop = Math.round(pop * (dTiles.length / totalOccupiedCount));
    const dCohorts = distributePopulationByShares(dPop, dYouthPct / 100, (100 - dSeniorPct - dYouthPct) / 100);
    const dCare = computeCareAccessForTiles(dTiles, hospitals, parks);
    const dSchoolFactor = dPop > 0 ? Number(clamp(dYouthPct / 28, 0.35, 1.65).toFixed(2)) : 1;
    const dSeniorCareFactor =
      dPop > 0
        ? Number(
            clamp(0.75 + (dSeniorPct / 12) * 0.25 + Math.max(0, dSeniorPct - 12) * 0.045, 0.8, 2.2).toFixed(2)
          )
        : 1;
    districtCohorts.push({
      districtId: d.id,
      districtName: d.name,
      population: dPop,
      cohorts: dCohorts,
      seniorSharePct: dSeniorPct,
      avgCohortAgeYears: dPop > 0 ? computeAvgAgeFromCohorts(dCohorts) : Number((34 + ageOffset).toFixed(1)),
      schoolDemandFactor: dSchoolFactor,
      seniorCareDemandFactor: dSeniorCareFactor,
      hospitalAccessPct: dCare.hospitalAccessPct,
      parkAccessPct: dCare.parkAccessPct,
      transitAccessPct: dCare.transitAccessPct,
    });
  }

  let avgBuildingAgeAll = neighReport?.avgBuildingAgeYears ?? 0;
  if (avgBuildingAgeAll === 0 && allOccupied.length > 0) {
    let sum = 0;
    for (let i = 0; i < allOccupied.length; i++) {
      sum += Math.max(0, currentPaceYear - (allOccupied[i].builtYear ?? currentPaceYear));
    }
    avgBuildingAgeAll = sum / allOccupied.length;
  }
  const ageAbove6 = Math.max(0, avgBuildingAgeAll - 6);
  const baseYouthPct = pop >= 12 ? demo.youthSharePct : 28;
  const baseSeniorPct = pop >= 12 ? demo.seniorSharePct : 12;
  const effSeniorPct = clamp(baseSeniorPct + ageAbove6 * 0.6, 5, 55);
  const effYouthPct = clamp(baseYouthPct - ageAbove6 * 0.4, 8, 45);

  const safeTransitIn = Number.isFinite(input.transitPct) ? clamp(input.transitPct, 0, 100) : 0;
  demo.hospitalAccessPct = civCare.hospitalAccessPct;
  demo.parkAccessPct = civCare.parkAccessPct;
  demo.transitAccessPct = allOccupied.length > 0 ? civCare.transitAccessPct : safeTransitIn;
  demo.schoolDemandFactor = Number(clamp(effYouthPct / 28, 0.35, 1.65).toFixed(2));
  demo.seniorCareDemandFactor = Number(
    clamp(0.75 + (effSeniorPct / 12) * 0.25 + Math.max(0, effSeniorPct - 12) * 0.045, 0.8, 2.2).toFixed(2)
  );
  demo.districtCohorts = districtCohorts;
  const { pensionCostGold, netPensionBalanceGold } = computePensionMetrics(
    civ.era,
    demo.workingAge,
    demo.seniors
  );
  demo.pensionCostGold = pensionCostGold;
  demo.netPensionBalanceGold = netPensionBalanceGold;

  // 4) Brain Drain & Pull Evaluation (preserves last tick's realized flow counters)
  const { pushScore, pullScore, drivers } = computePushPullMetrics(
    civ,
    safeUniversities,
    safeAcademies,
    safeHighSchools,
    input.avgLandValue,
    input.avgPollution,
    input.avgCrime,
    safeTransitIn,
    input.effHealth,
    computedEdu
  );
  const prevMig = civ.migration ?? createDefaultMigration();
  const migration: MigrationReport = {
    brainDrainOut: prevMig.brainDrainOut,
    talentInflow: prevMig.talentInflow,
    netSkilledDelta: prevMig.netSkilledDelta,
    pushScore,
    pullScore,
    drivers,
  };
  civ.migration = migration;

  return {
    workforce: warOutputMult >= 1 ? scalarWorkforce : Math.max(1, Math.floor(scalarWorkforce * warOutputMult)),
    workforceTiers,
    demographics: demo,
    migration,
    educationLevel: computedEdu,
  };
}

export function syncCivWorkforceAndDemographicsForInit(ctx: WorldContext, civ: Civilization): void {
  syncCivCohortsToPopulation(civ);
  const ownedTiles: Tile[] = [];
  let schools = 0;
  let highSchools = 0;
  let workshops = 0;
  let academies = 0;
  let universities = 0;
  let domes = 0;
  let spaceports = 0;
  let officeCount = 0;
  let mageTowers = 0;
  let dataCenters = 0;
  let pharmaLabs = 0;
  let electronicsPlants = 0;
  let lvSum = 0;
  let pollSum = 0;
  let crimeSum = 0;
  let transitSum = 0;
  let bCount = 0;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = ctx.tiles[y][x];
      if (t.ownerCivId !== civ.id) continue;
      ownedTiles.push(t);
      if (isMultiTile(t) && !isMultiTilePrimary(t)) continue;
      if (t.buildProgress >= 80) {
        if (t.structure === 'school') schools++;
        else if (t.structure === 'high_school') highSchools++;
        else if (t.structure === 'workshop') workshops++;
        else if (t.structure === 'academy') academies++;
        else if (t.structure === 'university') universities++;
        else if (t.structure === 'botanical_dome') domes++;
        else if (t.structure === 'spaceport') spaceports++;
        else if (t.structure === 'office_tower' || t.structure === 'business_park') officeCount++;
        else if (t.structure === 'mage_tower') mageTowers++;
        else if (t.structure === 'data_center') dataCenters++;
        else if (t.structure === 'pharma_lab') pharmaLabs++;
        else if (t.structure === 'electronics_plant' || t.structure === 'semiconductor_fab') electronicsPlants++;
      }
      if (isTargetOccupiedBuilding(t)) {
        bCount++;
        lvSum += t.landValue ?? 45;
        pollSum += t.pollution ?? 0;
        crimeSum += t.crimeRisk ?? 0;
        transitSum += t.transitCoverage ?? 0;
      }
    }
  }
  evaluateCivWorkforceAndDemographics(
    ctx,
    civ,
    {
      schools,
      highSchools,
      workshops,
      academies,
      universities,
      domes,
      spaceports,
      officeCount,
      mageTowers,
      dataCenters,
      pharmaLabs,
      electronicsPlants,
      avgLandValue: bCount > 0 ? Math.round(lvSum / bCount) : 45,
      avgPollution: bCount > 0 ? Math.round(pollSum / bCount) : 0,
      avgCrime: bCount > 0 ? Math.round(crimeSum / bCount) : 0,
      transitPct: bCount > 0 ? Math.round(transitSum / bCount) : 0,
      effHealth: civ.health ?? 80,
    },
    ownedTiles,
    civ.neighborhoodReport
  );
}

function stepSingleCivCohortAging(ctx: WorldContext, civ: Civilization): void {
  syncCivCohortsToPopulation(civ);
  const demo = civ.demographics!;
  const pop = Number.isFinite(civ.population) ? Math.max(0, Math.floor(civ.population)) : 0;
  if (pop <= 0) return;

  const ticksPerYear = Math.max(12, ctx.paceYearTicks || 12);
  const dtYears = 1 / ticksPerYear;
  const rawBldAge = civ.neighborhoodReport?.avgBuildingAgeYears;
  const avgBuildingAge = typeof rawBldAge === 'number' && Number.isFinite(rawBldAge) ? rawBldAge : 0;
  const baseAging = 1.4 * dtYears;
  const buildingAgeBonus =
    avgBuildingAge > 6 ? Math.min(2.0, (avgBuildingAge - 6) * 0.08) * dtYears : 0;
  const rawPopGrowth = Number.isFinite(civ.lastPopGrowth) ? civ.lastPopGrowth! : 0;
  const growthRate = rawPopGrowth > 0 ? rawPopGrowth / Math.max(20, pop) : 0;
  const growthRejuv = Math.min(2.6, growthRate * 18) * dtYears;
  const birthRejuv =
    civ.housingCap > pop && civ.health >= 65 && rawPopGrowth >= 0 ? 0.65 * dtYears : 0;
  const ageDelta = baseAging + buildingAgeBonus - growthRejuv - birthRejuv;

  const prevAge = Number.isFinite(demo.avgCohortAgeYears) ? demo.avgCohortAgeYears : 34;
  demo.avgCohortAgeYears = Number(clamp(prevAge + ageDelta, 24, 62).toFixed(3));

  const pctPerPerson = 100 / Math.max(10, pop);
  const prevAcc = Number.isFinite(demo.agingAccumulator) ? demo.agingAccumulator! : 0;
  let acc = prevAcc + ageDelta * 1.15;
  const minWorking = Math.max(4, Math.floor(pop * 0.25));
  const minYouth = Math.max(3, Math.floor(pop * 0.1));
  const minSeniors = Math.max(1, Math.floor(pop * 0.06));

  while (acc >= pctPerPerson && (demo.workingAge > minWorking || demo.youth > minYouth)) {
    acc -= pctPerPerson;
    if (demo.workingAge > minWorking) {
      demo.seniors++;
      demo.workingAge--;
      if (demo.youth > minYouth && demo.seniors % 2 === 0) {
        demo.youth--;
        demo.workingAge++;
      }
    } else {
      demo.youth--;
      demo.seniors++;
    }
  }
  while (acc <= -pctPerPerson && demo.seniors > minSeniors) {
    acc += pctPerPerson;
    demo.seniors--;
    if (demo.youth > Math.round(pop * 0.34)) {
      demo.workingAge++;
    } else {
      demo.youth++;
    }
  }
  demo.agingAccumulator = Number(clamp(acc, -pctPerPerson * 2, pctPerPerson * 2).toFixed(4));

  demo.youthSharePct = Math.round((demo.youth / pop) * 100);
  demo.workingSharePct = Math.round((demo.workingAge / pop) * 100);
  demo.seniorSharePct = Math.max(0, 100 - demo.youthSharePct - demo.workingSharePct);
  const { pensionCostGold, netPensionBalanceGold } = computePensionMetrics(
    civ.era,
    demo.workingAge,
    demo.seniors
  );
  demo.pensionCostGold = pensionCostGold;
  demo.netPensionBalanceGold = netPensionBalanceGold;

  if (civ.workforce) {
    reconcileWorkforceSum(civ.workforce, demo.workingAge);
  }
}

export function stepWorkforceAndMigrationTick(
  ctx: WorldContext,
  systemsByCiv: Map<number, CitySystemsReport>
): void {
  const aliveCivs = ctx.civs.filter((c) => c.isAlive);
  if (aliveCivs.length === 0) return;

  // 1) Generational Cohort Aging (strictly paceYearTicks-driven)
  for (const civ of aliveCivs) {
    stepSingleCivCohortAging(ctx, civ);
  }

  // 2) Refresh push/pull scores using latest postSystemsByCiv and reset per-tick flows
  const evalByCiv = new Map<
    number,
    { pushScore: number; pullScore: number; drivers: string[]; universities: number; livability: number }
  >();
  for (const civ of aliveCivs) {
    const sys = systemsByCiv.get(civ.id);
    const universities = civ.workforce?.universitiesCount ?? 0;
    const academies = civ.workforce?.academiesCount ?? 0;
    const highSchools = civ.workforce?.highSchoolsCount ?? 0;
    const avgLandValue = sys?.avgLandValue ?? 45;
    const avgPollution = sys?.avgPollution ?? 0;
    const avgCrime = sys?.avgCrime ?? 0;
    const transitPct = sys?.transitPct ?? 0;
    const effHealth = civ.health ?? 80;
    const edu = sys?.educationLevel ?? civ.educationLevel ?? 25;
    const { pushScore, pullScore, drivers } = computePushPullMetrics(
      civ,
      universities,
      academies,
      highSchools,
      avgLandValue,
      avgPollution,
      avgCrime,
      transitPct,
      effHealth,
      edu
    );
    const livability = clamp(
      Math.round(
        effHealth * 0.46 +
          avgLandValue * 0.32 +
          edu * 0.14 +
          transitPct * 0.14 -
          avgPollution * 0.22 -
          avgCrime * 0.18
      ),
      10,
      100
    );
    evalByCiv.set(civ.id, { pushScore, pullScore, drivers, universities, livability });
    civ.migration = {
      brainDrainOut: 0,
      talentInflow: 0,
      netSkilledDelta: 0,
      pushScore,
      pullScore,
      drivers,
    };
  }

  // Helper to physically transfer skilled workers from src to optional dst
  const transferWorkers = (src: Civilization, dst: Civilization | null, count: number): number => {
    if (!Number.isFinite(count) || count <= 0) return 0;
    const safeSrcPop = Number.isFinite(src.population) ? Math.max(0, src.population) : 0;
    const safeSrcRes = Number.isFinite(src.residents) ? Math.max(0, src.residents) : safeSrcPop;
    src.residents = safeSrcRes;
    src.population = Math.floor(safeSrcRes);
    syncCivCohortsToPopulation(src);
    const srcW = src.workforce!;
    const srcD = src.demographics!;
    const minResidentsFloor = 14;
    const availableResidents = Math.max(0, Math.floor(safeSrcRes) - minResidentsFloor);
    const availableWorking = Math.max(0, srcD.workingAge - 6);
    const moveTotal = Math.min(Math.floor(count), availableResidents, availableWorking);
    if (moveTotal <= 0) return 0;

    const wantScholars = Math.min(srcW.scholarsEngineers, Math.ceil(moveTotal * 0.65));
    const wantArtisans = Math.min(srcW.artisans, moveTotal - wantScholars);
    const extraScholars = Math.min(srcW.scholarsEngineers - wantScholars, moveTotal - wantScholars - wantArtisans);
    const movedScholars = wantScholars + extraScholars;
    const movedArtisans = wantArtisans;
    const movedLaborers = Math.max(0, moveTotal - movedScholars - movedArtisans);

    src.residents = Math.max(minResidentsFloor, safeSrcRes - moveTotal);
    src.population = Math.max(minResidentsFloor, Math.floor(src.residents));
    srcD.workingAge = Math.max(0, srcD.workingAge - moveTotal);
    if (Number.isFinite(srcD.avgCohortAgeYears) && src.population > 0) {
      const prevPop = src.population + moveTotal;
      const shifted = (prevPop * srcD.avgCohortAgeYears - moveTotal * 37) / src.population;
      const boundedDelta = clamp(shifted - srcD.avgCohortAgeYears, -0.35, 0.35);
      srcD.avgCohortAgeYears = Number(clamp(srcD.avgCohortAgeYears + boundedDelta, 24, 62).toFixed(3));
    }
    srcW.scholarsEngineers = Math.max(0, srcW.scholarsEngineers - movedScholars);
    srcW.artisans = Math.max(0, srcW.artisans - movedArtisans);
    srcW.laborers = Math.max(0, srcW.laborers - movedLaborers);
    srcW.migratedScholars =
      (Number.isFinite(srcW.migratedScholars) ? srcW.migratedScholars! : 0) - movedScholars;
    srcW.migratedArtisans =
      (Number.isFinite(srcW.migratedArtisans) ? srcW.migratedArtisans! : 0) - movedArtisans;
    syncCivCohortsToPopulation(src);
    if (src.migration) {
      src.migration.brainDrainOut += moveTotal;
      src.migration.netSkilledDelta = src.migration.talentInflow - src.migration.brainDrainOut;
    }

    if (dst) {
      const safeDstPop = Number.isFinite(dst.population) ? Math.max(0, dst.population) : 0;
      const safeDstRes = Number.isFinite(dst.residents) ? Math.max(0, dst.residents) : safeDstPop;
      dst.residents = safeDstRes;
      dst.population = Math.floor(safeDstRes);
      syncCivCohortsToPopulation(dst);
      const dstW = dst.workforce!;
      const dstD = dst.demographics!;
      dst.residents = safeDstRes + moveTotal;
      dst.population = Math.floor(dst.residents);
      dstD.workingAge += moveTotal;
      if (Number.isFinite(dstD.avgCohortAgeYears) && dst.population > 0) {
        const prevPop = Math.max(0, dst.population - moveTotal);
        const shifted = (prevPop * dstD.avgCohortAgeYears + moveTotal * 37) / dst.population;
        const boundedDelta = clamp(shifted - dstD.avgCohortAgeYears, -0.35, 0.35);
        dstD.avgCohortAgeYears = Number(clamp(dstD.avgCohortAgeYears + boundedDelta, 24, 62).toFixed(3));
      }
      dstW.scholarsEngineers += movedScholars;
      dstW.artisans += movedArtisans;
      dstW.laborers += movedLaborers;
      dstW.migratedScholars =
        (Number.isFinite(dstW.migratedScholars) ? dstW.migratedScholars! : 0) + movedScholars;
      dstW.migratedArtisans =
        (Number.isFinite(dstW.migratedArtisans) ? dstW.migratedArtisans! : 0) + movedArtisans;
      syncCivCohortsToPopulation(dst);
      if (dst.migration) {
        dst.migration.talentInflow += moveTotal;
        dst.migration.netSkilledDelta = dst.migration.talentInflow - dst.migration.brainDrainOut;
      }
    }
    return moveTotal;
  };

  const relaxedMigration = ctx.crisisSettings?.enabled === false;

  // 3a) Push-driven brain drain from distressed civs (suppressed in Relaxed Mode)
  if (!relaxedMigration) {
    for (const src of aliveCivs) {
      const srcEval = evalByCiv.get(src.id)!;
      const netPressure = srcEval.pushScore - srcEval.pullScore;
      if (netPressure < 16 || !Number.isFinite(src.population) || src.population <= 16) continue;

      const skilledPool = (src.workforce?.artisans ?? 0) + (src.workforce?.scholarsEngineers ?? 0);
      const desiredDrain = clamp(
        Math.round((netPressure - 12) / 14),
        1,
        Math.max(1, Math.min(4, Math.floor(Math.max(5, skilledPool) * 0.25)))
      );

      const eligibleTargets = aliveCivs
        .filter((other) => {
          if (other.id === src.id) return false;
          if ((src.relations[other.id] ?? 'neutral') === 'war') return false;
          if ((other.relations[src.id] ?? 'neutral') === 'war') return false;
          const oe = evalByCiv.get(other.id)!;
          return oe.pullScore > oe.pushScore && oe.pullScore > srcEval.pullScore + 6;
        })
        .sort((a, b) => {
          const ae = evalByCiv.get(a.id)!;
          const be = evalByCiv.get(b.id)!;
          return be.pullScore - be.pushScore - (ae.pullScore - ae.pushScore) || a.id - b.id;
        });

      if (eligibleTargets.length === 0) {
        transferWorkers(src, null, desiredDrain);
      } else {
        let remaining = desiredDrain;
        for (let ti = 0; ti < eligibleTargets.length && remaining > 0; ti++) {
          const share = ti === eligibleTargets.length - 1 ? remaining : Math.max(1, Math.ceil(remaining / 2));
          const moved = transferWorkers(src, eligibleTargets[ti], share);
          remaining -= moved;
          if (moved === 0) break;
        }
      }
    }
  }

  // 3b) Pull-driven talent poaching by high-livability / university magnet civs
  for (const dst of aliveCivs) {
    const dstEval = evalByCiv.get(dst.id)!;
    if (dstEval.pullScore < 36 || (dstEval.universities < 1 && dstEval.livability < 72)) continue;
    const dstNetPull = dstEval.pullScore - dstEval.pushScore;
    if (dstNetPull < 12) continue;

    for (const src of aliveCivs) {
      if (src.id === dst.id) continue;
      if (relaxedMigration && src.id === ctx.chosenCivId) continue;
      if ((dst.relations[src.id] ?? 'neutral') === 'war') continue;
      if ((src.relations[dst.id] ?? 'neutral') === 'war') continue;
      if (src.population <= 18) continue;
      const srcSkilled = (src.workforce?.artisans ?? 0) + (src.workforce?.scholarsEngineers ?? 0);
      if (srcSkilled < 4) continue;
      const srcEval = evalByCiv.get(src.id)!;
      const srcNetPull = srcEval.pullScore - srcEval.pushScore;
      const gap = dstNetPull - srcNetPull;
      if (gap < 22) continue;
      const poachCount = gap >= 45 && srcSkilled >= 8 ? 2 : 1;
      transferWorkers(src, dst, poachCount);
    }
  }

  // 3c) Domestic cohort graduation recovery & retirement turnover of historical migration offsets
  const ticksPerYear = Math.max(12, ctx.paceYearTicks || 12);
  const gradInterval = Math.max(4, Math.floor(ticksPerYear / 2));
  const isGradTick = ctx.totalTicks > 0 && ctx.totalTicks % gradInterval === 0;
  const isRetireTick = ctx.totalTicks > 0 && ctx.totalTicks % ticksPerYear === 0;
  if (isGradTick || isRetireTick) {
    for (const civ of aliveCivs) {
      const wf = civ.workforce;
      const mig = civ.migration;
      const ev = evalByCiv.get(civ.id);
      if (!wf || !mig || !ev) continue;
      let migS = Number.isFinite(wf.migratedScholars) ? wf.migratedScholars! : 0;
      let migA = Number.isFinite(wf.migratedArtisans) ? wf.migratedArtisans! : 0;
      let changed = false;

      if (isGradTick && mig.brainDrainOut === 0 && ev.pushScore - ev.pullScore < 12) {
        if (migS < 0 && wf.scholarCapacity > 0) {
          migS = Math.min(0, migS + 1);
          wf.scholarsEngineers += 1;
          changed = true;
        }
        if (migA < 0 && wf.artisanCapacity > 0) {
          migA = Math.min(0, migA + 1);
          wf.artisans += 1;
          changed = true;
        }
      }

      if (isRetireTick && mig.talentInflow === 0) {
        if (migS > wf.scholarCapacity + 4) {
          migS -= 1;
          wf.scholarsEngineers = Math.max(0, wf.scholarsEngineers - 1);
          changed = true;
        }
        if (migA > wf.artisanCapacity + 4) {
          migA -= 1;
          wf.artisans = Math.max(0, wf.artisans - 1);
          changed = true;
        }
      }

      if (changed) {
        wf.migratedScholars = migS;
        wf.migratedArtisans = migA;
        reconcileWorkforceSum(wf, civ.demographics?.workingAge ?? 0);
      }
    }
  }

  // Sync updated reports & staffing bottlenecks into systemsByCiv so downstream diplomacy/UI sees identical state
  for (const civ of aliveCivs) {
    const wf = civ.workforce;
    if (wf) {
      const pool = Math.max(0, wf.laborers + wf.artisans + wf.scholarsEngineers);
      wf.artisanSharePct = pool > 0 ? Math.round((wf.artisans / pool) * 100) : 0;
      wf.scholarSharePct = pool > 0 ? Math.round((wf.scholarsEngineers / pool) * 100) : 0;
      civ.educationLevel = clamp(
        Math.round(15 + wf.artisanSharePct * 0.45 + wf.scholarSharePct * 0.95),
        10,
        100
      );
      const reqScholarsArr = wf.staffingBottlenecks.map((b) => b.requiredScholars);
      const reqArtisansArr = wf.staffingBottlenecks.map((b) => b.requiredArtisans);
      const totalReqS = reqScholarsArr.reduce((s, n) => s + n, 0);
      const totalReqA = reqArtisansArr.reduce((s, n) => s + n, 0);
      const hasHigh = totalReqS + totalReqA > 0;
      // Same conscription rule as evaluateCivWorkforceAndDemographics: only the employed share staffs jobs.
      const warMult = getCivWarOutputMult(civ);
      const empS = employedShare(wf.scholarsEngineers, warMult);
      const empA = employedShare(wf.artisans, warMult);
      const sFulfill = totalReqS > 0 ? Math.min(1, empS / totalReqS) : 1;
      const aFulfill = totalReqA > 0 ? Math.min(1, empA / totalReqA) : 1;
      const shortage = hasHigh && (empS < totalReqS || empA < totalReqA);
      const minFloor = relaxedMigration ? 0.85 : 0.25;
      const rawMult = hasHigh
        ? Number(clamp(minFloor + (1 - minFloor) * (sFulfill * 0.7 + aFulfill * 0.3), minFloor, 1.0).toFixed(2))
        : 1;
      const globalMult = shortage ? Math.min(0.99, rawMult) : rawMult;
      const assignedSArr = apportionPool(reqScholarsArr, empS);
      const assignedAArr = apportionPool(reqArtisansArr, empA);
      wf.highEraStaffingMult = globalMult;
      wf.staffingBottlenecks = wf.staffingBottlenecks.map((b, idx) => {
        const ratio = b.buildingCount > 0 ? globalMult : 1;
        const asgS = assignedSArr[idx];
        const asgA = assignedAArr[idx];
        return {
          ...b,
          assignedScholars: asgS,
          assignedArtisans: asgA,
          staffingRatio: ratio,
          bottlenecked: b.buildingCount > 0 && (asgS < b.requiredScholars || asgA < b.requiredArtisans || ratio < 1),
        };
      });
    }
    const sys = systemsByCiv.get(civ.id);
    if (sys) {
      sys.educationLevel = civ.educationLevel;
      sys.workforce = getCivEmployedWorkforce(civ);
      sys.workforceTiers = civ.workforce;
      sys.demographics = civ.demographics;
      sys.migration = civ.migration;
    }
  }
}
