/**
 * Multi-Decade City History & Policy Impact telemetry.
 *
 * Maintains a deterministic, ring-buffered log of city performance metrics (population, modal split,
 * treasury breakdown, carbon emissions, sea-level rise, happiness, faith) alongside dated project/policy
 * markers so players can compare before/after impacts across decades without bloating save files.
 *
 * Pure simulation helper: zero `Math.random()`, zero DOM access, and reads only the pace clock
 * (`paceYear` / `paceMonth`) so it stays aligned with calendar pacing.
 */
import type { Civilization, CommuteMode, WorldContext } from '../types.ts';
import { getLastFundingCost } from './budgetSystem.ts';
import { HISTORY_SAMPLE_TICKS } from './calendar.ts';
import { getLatestCitySystemsReport, type CitySystemsReport } from './citySystems.ts';
import { getCachedHappiness } from './happiness.ts';
import { SEA_LEVEL_MAX_CM } from './seaLevel.ts';

/** Maximum number of time-series samples retained in the ring buffer. */
export const MAX_HISTORY_SAMPLES = 240;

/** Maximum number of project/policy markers retained in the log. */
export const MAX_HISTORY_MARKERS = 64;

/** Default sampling interval in macro ticks (matches City Hall history cadence). */
export const DEFAULT_HISTORY_CADENCE_TICKS = HISTORY_SAMPLE_TICKS;

/** Schema version for serialized `CityHistoryLog` payloads. */
export const HISTORY_LOG_VERSION = 1;

export type CityHistoryMarkerCategory = 'project' | 'policy' | 'milestone' | 'era' | 'disaster';

const VALID_MARKER_CATEGORIES: ReadonlySet<CityHistoryMarkerCategory> = new Set([
  'project',
  'policy',
  'milestone',
  'era',
  'disaster',
]);

export interface CityHistorySample {
  tick: number;
  paceYear: number;
  paceMonth: number;
  population: number;
  housingCap: number;
  jobs: number;
  modalCarPct: number;
  modalTransitPct: number;
  modalActivePct: number;
  treasury: number;
  taxIncome: number;
  tradeTourismIncome: number;
  totalExpenses: number;
  netCashflow: number;
  carbonEmissions: number;
  seaLevelRise: number;
  happiness: number;
  faith: number;
  maxFaith: number;
}

export interface CityHistoryMarker {
  tick: number;
  paceYear: number;
  label: string;
  category: CityHistoryMarkerCategory;
}

export interface CityHistoryLog {
  version: number;
  samples: CityHistorySample[];
  markers: CityHistoryMarker[];
  lastSampleTick: number;
  lastSamplePaceYear: number;
}

export interface RecordHistorySampleOptions {
  /** Force recording even if fewer than `cadenceTicks` have elapsed since the previous sample. */
  force?: boolean;
  /** Minimum macro ticks between samples when `paceYear` has not advanced (default: 12). */
  cadenceTicks?: number;
  /** Optional already-computed CitySystemsReport to avoid an extra lookup. */
  sysOpt?: CitySystemsReport;
}

export interface PolicyImpactMetricDelta {
  before: number;
  after: number;
  delta: number;
  /** Percentage change relative to `|before|`, or `null` when baseline is ~0. */
  pctChange: number | null;
}

export interface PolicyImpactDelta {
  markerTick: number;
  marker: CityHistoryMarker | null;
  windowSamples: number;
  beforeCount: number;
  afterCount: number;
  hasComparison: boolean;
  population: PolicyImpactMetricDelta;
  transitSharePct: PolicyImpactMetricDelta;
  activeSharePct: PolicyImpactMetricDelta;
  carSharePct: PolicyImpactMetricDelta;
  netCashflow: PolicyImpactMetricDelta;
  treasury: PolicyImpactMetricDelta;
  carbonEmissions: PolicyImpactMetricDelta;
  seaLevelRise: PolicyImpactMetricDelta;
  happiness: PolicyImpactMetricDelta;
}

function finite(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function round1(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const r = Math.round(v * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
}

function round2(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

/**
 * Normalizes three non-negative weights into whole percentages that sum to exactly 100
 * using largest-remainder (Hamilton) apportionment. Returns `0 / 0 / 0` if total <= 0.
 */
function normalizeThreeModalPcts(
  carWeight: number,
  transitWeight: number,
  activeWeight: number
): { modalCarPct: number; modalTransitPct: number; modalActivePct: number } {
  const c = Math.max(0, finite(carWeight, 0));
  const t = Math.max(0, finite(transitWeight, 0));
  const a = Math.max(0, finite(activeWeight, 0));
  const sum = c + t + a;
  if (sum <= 0) {
    return { modalCarPct: 0, modalTransitPct: 0, modalActivePct: 0 };
  }
  const exact = [
    { key: 'car' as const, raw: (c / sum) * 100 },
    { key: 'transit' as const, raw: (t / sum) * 100 },
    { key: 'active' as const, raw: (a / sum) * 100 },
  ];
  const floors = exact.map((e) => ({
    key: e.key,
    val: Math.floor(e.raw),
    rem: e.raw - Math.floor(e.raw),
  }));
  let remainder = 100 - (floors[0].val + floors[1].val + floors[2].val);
  // Deterministic tie-break by fixed order: transit, active, car
  const orderRank: Record<'car' | 'transit' | 'active', number> = { transit: 0, active: 1, car: 2 };
  const sorted = [...floors].sort((x, y) => {
    if (Math.abs(y.rem - x.rem) > 1e-9) return y.rem - x.rem;
    return orderRank[x.key] - orderRank[y.key];
  });
  for (let i = 0; i < sorted.length && remainder > 0; i++) {
    sorted[i].val++;
    remainder--;
  }
  const byKey = { car: 0, transit: 0, active: 0 };
  for (const f of sorted) byKey[f.key] = f.val;
  return {
    modalCarPct: byKey.car,
    modalTransitPct: byKey.transit,
    modalActivePct: byKey.active,
  };
}

/**
 * Derives car / transit / active (bike + walk) modal split percentages from `WorldContext`.
 * Guarantees `modalCarPct + modalTransitPct + modalActivePct === 100` whenever `population > 0`.
 */
function deriveModalSplit(
  state: WorldContext,
  civ: Civilization | undefined,
  sys: CitySystemsReport | undefined,
  population: number
): { modalCarPct: number; modalTransitPct: number; modalActivePct: number } {
  if (!civ || population <= 0) {
    return { modalCarPct: 0, modalTransitPct: 0, modalActivePct: 0 };
  }

  const commute = civ.commuteStats ?? state.commuteStatsByCiv?.get(civ.id);
  const ms: Partial<Record<CommuteMode, number>> | undefined = commute?.modeSplitPct;
  if (ms) {
    const activeRaw = Math.max(0, finite(ms.walk, 0)) + Math.max(0, finite(ms.bike, 0));
    const transitRaw =
      Math.max(0, finite(ms.bus, 0)) +
      Math.max(0, finite(ms.tram, 0)) +
      Math.max(0, finite(ms.subway, 0)) +
      Math.max(0, finite(ms.rail, 0)) +
      Math.max(0, finite(ms.hsr, 0)) +
      Math.max(0, finite(ms.gondola, 0)) +
      Math.max(0, finite(ms.ferry, 0)) +
      Math.max(0, finite(ms.water_taxi, 0)) +
      Math.max(0, finite(ms.park_and_ride, 0));
    const carRaw = Math.max(0, finite(ms.car, 0)) + Math.max(0, finite(ms.highway, 0));
    if (carRaw + transitRaw + activeRaw > 0) {
      return normalizeThreeModalPcts(carRaw, transitRaw, activeRaw);
    }
  }

  // Graceful fallback when the traffic solver has not produced commuteStats yet.
  const transitEst = clamp(finite(sys?.transitPct, 0), 0, 85);
  const bikeLanes = Math.max(0, finite(civ.bikeLaneTiles, 0));
  const bikeDocks = Math.max(0, finite(civ.bikeShareDocks, 0));
  const eraBaseActive = civ.era <= 1 ? 45 : civ.era === 2 ? 28 : 16;
  const activeBonus = Math.min(30, bikeLanes * 0.4 + bikeDocks * 3);
  const activeEst = clamp(eraBaseActive + activeBonus, 5, Math.max(5, 100 - transitEst));
  const carEst = Math.max(0, 100 - transitEst - activeEst);
  return normalizeThreeModalPcts(carEst, transitEst, activeEst);
}

/** Creates a fresh, empty ring-buffered city history log. */
export function createCityHistoryLog(): CityHistoryLog {
  return {
    version: HISTORY_LOG_VERSION,
    samples: [],
    markers: [],
    lastSampleTick: -1,
    lastSamplePaceYear: 0,
  };
}

/**
 * Extracts a single deterministic `CityHistorySample` from the current `WorldContext`.
 * Uses cached `CitySystemsReport`, `CommuteStats`, `SeaLevelReport`, and `computeHappiness`
 * so sampling stays fast inside the simulation tick.
 */
export function extractCityHistorySample(
  state: WorldContext,
  sysOpt?: CitySystemsReport
): CityHistorySample {
  const tick = Math.max(0, Math.floor(finite(state.totalTicks, 0)));
  const paceYear = Math.max(1, Math.floor(finite(state.paceYear, 1)));
  const paceMonth = clamp(Math.floor(finite(state.paceMonth, 1)), 1, 12);

  const civ =
    state.getCiv?.(state.chosenCivId) ??
    state.civs.find((c) => c.id === state.chosenCivId) ??
    state.civs[0];

  const sys = civ ? (sysOpt ?? getLatestCitySystemsReport(state, civ.id)) : undefined;
  const population = Math.max(0, Math.round(finite(civ?.population, 0)));
  const housingCap = Math.max(0, Math.round(finite(civ?.housingCap, 0)));
  const jobs = Math.max(0, Math.round(finite(sys?.jobsAvailable, 0)));

  const { modalCarPct, modalTransitPct, modalActivePct } = deriveModalSplit(state, civ, sys, population);

  // Treasury breakdown (aligned with civAi.ts per-tick revenue & upkeep formulas)
  const treasury = round1(finite(civ?.gold, 0));
  const taxIncome = round1(Math.max(0, finite(sys?.taxGoldPerTick, 0)));

  let tradeGold = 0;
  if (civ && Array.isArray(state.tradeRoutes)) {
    for (let i = 0; i < state.tradeRoutes.length; i++) {
      const r = state.tradeRoutes[i];
      if (!r || !r.active) continue;
      const g = Math.max(0, finite(r.goldPerTick, 0));
      if (r.fromCivId === civ.id) tradeGold += g;
      else if (r.toCivId === civ.id && r.toCivId !== r.fromCivId) tradeGold += g * 0.65;
    }
  }
  const seaportGold = Math.max(0, finite(sys?.seaportExport?.goldPerTick, 0));
  const tourismGross = Math.max(
    0,
    finite(civ?.tourism?.economy?.grossTourismGold, finite(civ?.tourism?.totalTourismGold, 0))
  );
  const commute = civ ? (civ.commuteStats ?? state.commuteStatsByCiv?.get(civ.id)) : undefined;
  const tollGold = commute
    ? Math.min(
        55,
        Math.max(0, finite(commute.totalTollGold, 0)) * 0.35 +
          Math.max(0, finite(commute.congestionZoneGold, 0)) * 0.45
      )
    : 0;
  const transitFareGold = commute ? Math.max(0, finite(commute.transitFareGold, 0)) * 0.25 : 0;
  const tradeTourismIncome = round1(Math.max(0, tradeGold + seaportGold + tourismGross + tollGold + transitFareGold));

  const ordinanceUpkeep = Math.max(0, finite(sys?.ordinanceUpkeepPerTick, 0));
  const transitUpkeep = commute ? Math.max(0, finite(commute.transitUpkeepGold, 0)) * 0.25 : 0;
  const tourismUpkeep = Math.max(0, finite(civ?.tourism?.economy?.infrastructureUpkeepGold, 0));
  const bondPayments = (civ?.bonds ?? []).reduce(
    (acc, b) => acc + (b && finite(b.remainingTicks, 0) > 0 ? Math.max(0, finite(b.paymentPerTick, 0)) : 0),
    0
  );
  const wasteUpkeep = Math.max(0, finite(civ?.wasteUpkeepGoldPerTick, 0));
  const peakingFuel = Math.max(0, finite(civ?.utilityPeakReport?.peakingFuelCostGold, 0));
  const mobilizationUpkeep = Math.max(0, finite(civ?.hazardReport?.mobilizationUpkeepGold, 0));
  const fundingDelta = civ ? finite(getLastFundingCost(state, civ.id), 0) : 0;
  const totalExpenses = round1(
    Math.max(
      0,
      ordinanceUpkeep +
        transitUpkeep +
        tourismUpkeep +
        bondPayments +
        wasteUpkeep +
        peakingFuel +
        mobilizationUpkeep +
        fundingDelta
    )
  );
  const netCashflow = round1(taxIncome + tradeTourismIncome - totalExpenses);

  // Climate: net carbon emissions & sea-level rise (cm)
  const seaLevelRise = round2(
    clamp(finite(state.seaLevelReport?.seaLevelCm, finite(state.seaLevelCm, 0)), 0, SEA_LEVEL_MAX_CM)
  );
  const civCarbon = civ ? state.seaLevelReport?.byCiv?.[civ.id]?.netCarbonPerTick : undefined;
  const carbonEmissions = round2(
    typeof civCarbon === 'number' && Number.isFinite(civCarbon)
      ? civCarbon
      : typeof state.seaLevelReport?.netCarbonPerTick === 'number' &&
          Number.isFinite(state.seaLevelReport.netCarbonPerTick)
        ? state.seaLevelReport.netCarbonPerTick
        : finite(sys?.avgPollution, 0) * 0.1
  );

  // Happiness & Faith (strictly O(1) via cached happiness report, falling back to civ.health)
  const cachedHappiness = civ ? getCachedHappiness(state, civ.id)?.score : undefined;
  const happiness = Math.round(
    clamp(
      typeof cachedHappiness === 'number' && Number.isFinite(cachedHappiness)
        ? cachedHappiness
        : finite(civ?.health, 50),
      0,
      100
    )
  );
  const faith = Math.round(Math.max(0, finite(state.faith, 0)));
  const maxFaith = Math.max(1, Math.round(finite(state.maxFaith, 100)));

  return {
    tick,
    paceYear,
    paceMonth,
    population,
    housingCap,
    jobs,
    modalCarPct,
    modalTransitPct,
    modalActivePct,
    treasury,
    taxIncome,
    tradeTourismIncome,
    totalExpenses,
    netCashflow,
    carbonEmissions,
    seaLevelRise,
    happiness,
    faith,
    maxFaith,
  };
}

/**
 * Records a new history sample when the sampling cadence or pace-year boundary is reached
 * (or immediately when `opts.force` is true). Enforces the `MAX_HISTORY_SAMPLES` ring buffer cap.
 * Returns `true` if a sample was recorded/updated, `false` if skipped by cadence.
 */
export function recordHistorySample(
  log: CityHistoryLog,
  state: WorldContext,
  opts?: RecordHistorySampleOptions
): boolean {
  const force = Boolean(opts?.force);
  const cadenceTicks = Math.max(1, Math.floor(finite(opts?.cadenceTicks, DEFAULT_HISTORY_CADENCE_TICKS)));
  const tick = Math.max(0, Math.floor(finite(state.totalTicks, 0)));
  const paceYear = Math.max(1, Math.floor(finite(state.paceYear, 1)));

  const hasSamples = log.samples.length > 0;
  const elapsed = tick - log.lastSampleTick;
  const yearAdvanced = paceYear > log.lastSamplePaceYear;

  if (!force && hasSamples) {
    if (tick < log.lastSampleTick) return false;
    if (elapsed < cadenceTicks && !yearAdvanced) return false;
  }

  const sample = extractCityHistorySample(state, opts?.sysOpt);
  const last = log.samples[log.samples.length - 1];
  if (last && last.tick === sample.tick) {
    log.samples[log.samples.length - 1] = sample;
  } else if (last && sample.tick < last.tick) {
    // Keep strictly chronological order if a forced out-of-order sample is ever injected.
    let idx = log.samples.length;
    while (idx > 0 && log.samples[idx - 1].tick > sample.tick) idx--;
    if (idx > 0 && log.samples[idx - 1].tick === sample.tick) {
      log.samples[idx - 1] = sample;
    } else {
      log.samples.splice(idx, 0, sample);
    }
  } else {
    log.samples.push(sample);
  }

  if (log.samples.length > MAX_HISTORY_SAMPLES) {
    log.samples.splice(0, log.samples.length - MAX_HISTORY_SAMPLES);
  }

  const newest = log.samples[log.samples.length - 1];
  log.lastSampleTick = newest ? newest.tick : tick;
  log.lastSamplePaceYear = newest ? newest.paceYear : paceYear;
  return true;
}

function normalizeMarkerCategory(raw: unknown): CityHistoryMarkerCategory {
  if (typeof raw === 'string' && VALID_MARKER_CATEGORIES.has(raw as CityHistoryMarkerCategory)) {
    return raw as CityHistoryMarkerCategory;
  }
  return 'project';
}

/**
 * Records a project, policy, milestone, era, or disaster marker on the city timeline.
 * Deduplicates identical `(tick, label)` entries and enforces `MAX_HISTORY_MARKERS` cap.
 * Returns `true` if the marker was added, `false` if duplicate or invalid.
 */
export function recordHistoryMarker(log: CityHistoryLog, marker: CityHistoryMarker): boolean {
  const label = typeof marker?.label === 'string' ? marker.label.trim().slice(0, 96) : '';
  if (!label) return false;

  const clean: CityHistoryMarker = {
    tick: Math.max(0, Math.floor(finite(marker.tick, 0))),
    paceYear: Math.max(1, Math.floor(finite(marker.paceYear, 1))),
    label,
    category: normalizeMarkerCategory(marker.category),
  };

  for (let i = 0; i < log.markers.length; i++) {
    const existing = log.markers[i];
    if (existing.tick === clean.tick && existing.label === clean.label) {
      return false;
    }
  }

  const last = log.markers[log.markers.length - 1];
  if (!last || clean.tick >= last.tick) {
    log.markers.push(clean);
  } else {
    let idx = log.markers.length;
    while (idx > 0 && log.markers[idx - 1].tick > clean.tick) idx--;
    log.markers.splice(idx, 0, clean);
  }

  if (log.markers.length > MAX_HISTORY_MARKERS) {
    log.markers.splice(0, log.markers.length - MAX_HISTORY_MARKERS);
  }
  return true;
}

function sanitizeSample(raw: unknown): CityHistorySample | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.tick !== 'number' || !Number.isFinite(r.tick)) return null;

  const population = Math.max(0, Math.round(finite(r.population, 0)));
  const rawCar = Math.max(0, finite(r.modalCarPct, 0));
  const rawTransit = Math.max(0, finite(r.modalTransitPct, 0));
  const rawActive = Math.max(0, finite(r.modalActivePct, 0));
  const modal =
    population > 0 && rawCar + rawTransit + rawActive > 0
      ? normalizeThreeModalPcts(rawCar, rawTransit, rawActive)
      : { modalCarPct: 0, modalTransitPct: 0, modalActivePct: 0 };

  const taxIncome = round1(Math.max(0, finite(r.taxIncome, 0)));
  const tradeTourismIncome = round1(Math.max(0, finite(r.tradeTourismIncome, 0)));
  const totalExpenses = round1(Math.max(0, finite(r.totalExpenses, 0)));
  const netCashflow =
    typeof r.netCashflow === 'number' && Number.isFinite(r.netCashflow)
      ? round1(r.netCashflow)
      : round1(taxIncome + tradeTourismIncome - totalExpenses);

  return {
    tick: Math.max(0, Math.floor(r.tick)),
    paceYear: Math.max(1, Math.floor(finite(r.paceYear, 1))),
    paceMonth: clamp(Math.floor(finite(r.paceMonth, 1)), 1, 12),
    population,
    housingCap: Math.max(0, Math.round(finite(r.housingCap, 0))),
    jobs: Math.max(0, Math.round(finite(r.jobs, 0))),
    modalCarPct: modal.modalCarPct,
    modalTransitPct: modal.modalTransitPct,
    modalActivePct: modal.modalActivePct,
    treasury: round1(finite(r.treasury, 0)),
    taxIncome,
    tradeTourismIncome,
    totalExpenses,
    netCashflow,
    carbonEmissions: round2(finite(r.carbonEmissions, 0)),
    seaLevelRise: round2(clamp(finite(r.seaLevelRise, 0), 0, SEA_LEVEL_MAX_CM)),
    happiness: Math.round(clamp(finite(r.happiness, 50), 0, 100)),
    faith: Math.round(Math.max(0, finite(r.faith, 0))),
    maxFaith: Math.max(1, Math.round(finite(r.maxFaith, 100))),
  };
}

/**
 * Serializes a `CityHistoryLog` into a compact, bounded, JSON-safe snapshot object.
 */
export function serializeCityHistory(log: CityHistoryLog | undefined | null): CityHistoryLog {
  if (!log || typeof log !== 'object') return createCityHistoryLog();
  const samples = Array.isArray(log.samples)
    ? log.samples
        .slice(-MAX_HISTORY_SAMPLES)
        .map((s) => sanitizeSample(s))
        .filter((s): s is CityHistorySample => s !== null)
    : [];
  const markers: CityHistoryMarker[] = [];
  if (Array.isArray(log.markers)) {
    const seen = new Set<string>();
    for (const m of log.markers.slice(-MAX_HISTORY_MARKERS)) {
      if (!m || typeof m !== 'object') continue;
      const label = typeof m.label === 'string' ? m.label.trim().slice(0, 96) : '';
      if (!label) continue;
      const tick = Math.max(0, Math.floor(finite(m.tick, 0)));
      const key = `${tick}\u0000${label}`;
      if (seen.has(key)) continue;
      seen.add(key);
      markers.push({
        tick,
        paceYear: Math.max(1, Math.floor(finite(m.paceYear, 1))),
        label,
        category: normalizeMarkerCategory(m.category),
      });
    }
  }
  const newest = samples[samples.length - 1];
  return {
    version: HISTORY_LOG_VERSION,
    samples,
    markers,
    lastSampleTick: newest ? newest.tick : -1,
    lastSamplePaceYear: newest ? newest.paceYear : 0,
  };
}

/**
 * Deserializes a saved `CityHistoryLog` payload.
 * Gracefully returns an empty log when `raw` is missing, `undefined`, or from a legacy save,
 * and strips malformed or non-finite entries while enforcing ring-buffer caps.
 */
export function deserializeCityHistory(raw: unknown): CityHistoryLog {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createCityHistoryLog();
  }
  const obj = raw as Record<string, unknown>;
  const rawSamples = Array.isArray(obj.samples) ? obj.samples : [];
  const rawMarkers = Array.isArray(obj.markers) ? obj.markers : [];

  const samples: CityHistorySample[] = [];
  for (let i = 0; i < rawSamples.length; i++) {
    const clean = sanitizeSample(rawSamples[i]);
    if (clean) samples.push(clean);
  }
  samples.sort((a, b) => a.tick - b.tick);
  // Deduplicate identical ticks (keeping latest occurrence)
  const dedupedSamples: CityHistorySample[] = [];
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const prev = dedupedSamples[dedupedSamples.length - 1];
    if (prev && prev.tick === s.tick) dedupedSamples[dedupedSamples.length - 1] = s;
    else dedupedSamples.push(s);
  }
  const boundedSamples =
    dedupedSamples.length > MAX_HISTORY_SAMPLES
      ? dedupedSamples.slice(-MAX_HISTORY_SAMPLES)
      : dedupedSamples;

  const log = createCityHistoryLog();
  log.samples = boundedSamples;
  const newest = boundedSamples[boundedSamples.length - 1];
  log.lastSampleTick = newest ? newest.tick : -1;
  log.lastSamplePaceYear = newest ? newest.paceYear : 0;

  for (let i = 0; i < rawMarkers.length; i++) {
    const m = rawMarkers[i];
    if (!m || typeof m !== 'object') continue;
    const mr = m as Record<string, unknown>;
    if (typeof mr.label !== 'string') continue;
    recordHistoryMarker(log, {
      tick: finite(mr.tick, 0),
      paceYear: finite(mr.paceYear, 1),
      label: mr.label,
      category: normalizeMarkerCategory(mr.category),
    });
  }

  return log;
}

function meanOf(samples: readonly CityHistorySample[], pick: (s: CityHistorySample) => number): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += finite(pick(samples[i]), 0);
  }
  return sum / samples.length;
}

function buildMetricDelta(
  beforeSamples: readonly CityHistorySample[],
  afterSamples: readonly CityHistorySample[],
  pick: (s: CityHistorySample) => number
): PolicyImpactMetricDelta {
  const before = round2(meanOf(beforeSamples, pick));
  const after = round2(meanOf(afterSamples, pick));
  const delta = round2(after - before);
  const pctChange =
    beforeSamples.length > 0 && afterSamples.length > 0 && Math.abs(before) > 1e-6
      ? round1(((after - before) / Math.abs(before)) * 100)
      : null;
  return { before, after, delta, pctChange };
}

/**
 * Computes Before vs. After averages and deltas around a major project or policy marker tick.
 *
 * `before` averages up to `windowSamples` samples strictly before `markerTick` (`tick < markerTick`).
 * `after` averages up to `windowSamples` samples at or after `markerTick` (`tick >= markerTick`).
 */
export function computePolicyImpactDelta(
  log: CityHistoryLog,
  markerTick: number,
  windowSamples = 5,
  markerLabel?: string
): PolicyImpactDelta {
  const w = Math.max(1, Math.floor(finite(windowSamples, 5)));
  const targetTick = Math.max(0, Math.floor(finite(markerTick, 0)));
  const samples = Array.isArray(log?.samples) ? log.samples : [];
  const markers = Array.isArray(log?.markers) ? log.markers : [];

  const before = samples.filter((s) => s.tick < targetTick).slice(-w);
  const after = samples.filter((s) => s.tick >= targetTick).slice(0, w);
  const trimmedLabel = typeof markerLabel === 'string' ? markerLabel.trim() : '';
  const marker =
    (trimmedLabel
      ? markers.find((m) => m.tick === targetTick && m.label === trimmedLabel)
      : undefined) ??
    markers.find((m) => m.tick === targetTick) ??
    null;

  return {
    markerTick: targetTick,
    marker,
    windowSamples: w,
    beforeCount: before.length,
    afterCount: after.length,
    hasComparison: before.length > 0 && after.length > 0,
    population: buildMetricDelta(before, after, (s) => s.population),
    transitSharePct: buildMetricDelta(before, after, (s) => s.modalTransitPct),
    activeSharePct: buildMetricDelta(before, after, (s) => s.modalActivePct),
    carSharePct: buildMetricDelta(before, after, (s) => s.modalCarPct),
    netCashflow: buildMetricDelta(before, after, (s) => s.netCashflow),
    treasury: buildMetricDelta(before, after, (s) => s.treasury),
    carbonEmissions: buildMetricDelta(before, after, (s) => s.carbonEmissions),
    seaLevelRise: buildMetricDelta(before, after, (s) => s.seaLevelRise),
    happiness: buildMetricDelta(before, after, (s) => s.happiness),
  };
}
