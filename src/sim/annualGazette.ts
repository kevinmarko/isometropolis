/**
 * Annual "Isometropolis Gazette" City Recap Engine.
 *
 * Builds a pure, deterministic yearly recap from the pace clock (`paceYear`),
 * ring-buffered `cityHistory` telemetry, `transitLines`, `neighborhoodReport`,
 * and cached happiness — and renders an XSS-safe HTML card for the Chronicle / HUD.
 *
 * Strict invariants:
 * - Zero `Math.random()` calls.
 * - Zero DOM access.
 * - Reads only `paceYear` (never the slow season-cycle clock).
 */
import type {
  Civilization,
  DistrictNeighborhoodReport,
  EraId,
  Season,
  TransitLine,
  WorldContext,
} from '../types.ts';
import { getCachedHappiness } from './happiness.ts';

export interface AnnualGazetteReport {
  paceYear: number;
  worldName: string;
  civName: string;
  era: EraId;
  season: Season;
  headline: string;
  population: number;
  populationDelta: number;
  treasury: number;
  netCashflow: number;
  happiness: number;
  happinessDelta: number;
  transitSharePct: number;
  activeSharePct: number;
  busiestLineName: string | null;
  busiestLineRiders: number;
  topDistrictName: string | null;
  topDistrictTrait: string | null;
  highlights: string[];
  yearMarkers: string[];
  councilDecisions: Array<{ label: string; paceYear: number }>;
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

function formatSignedInt(value: number): string {
  const n = normalizeZero(Math.round(finite(value, 0)));
  return n > 0 ? `+${n.toLocaleString('en-US')}` : n.toLocaleString('en-US');
}

function formatSignedDecimal(value: number): string {
  const n = normalizeZero(finite(value, 0));
  const prefix = n > 0 ? '+' : '';
  return `${prefix}${n.toFixed(1)}`;
}

function esc(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveSeason(raw: unknown): Season {
  if (raw === 'Spring' || raw === 'Summer' || raw === 'Autumn' || raw === 'Winter') {
    return raw;
  }
  return 'Spring';
}

function resolveEra(raw: unknown): EraId {
  if (raw === 1 || raw === 2 || raw === 3) {
    return raw;
  }
  return 1;
}

function resolveBusiestTransitLine(
  state: WorldContext,
  civ: Civilization | undefined
): { name: string | null; riders: number } {
  if (!civ || !Array.isArray(state.transitLines)) {
    return { name: null, riders: 0 };
  }

  let best: TransitLine | undefined;
  let bestRiders = 0;

  for (let i = 0; i < state.transitLines.length; i++) {
    const line = state.transitLines[i];
    if (!line || line.civId !== civ.id) continue;
    const riders = finite(line.riders, 0);
    if (riders <= 0) continue;

    if (
      !best ||
      riders > bestRiders ||
      (riders === bestRiders && line.id.localeCompare(best.id) < 0)
    ) {
      best = line;
      bestRiders = riders;
    }
  }

  if (!best) {
    return { name: null, riders: 0 };
  }

  const trimmedName = typeof best.name === 'string' ? best.name.trim() : '';
  const name = trimmedName.length > 0 ? best.name! : `${best.mode} line`;
  return { name, riders: Math.round(bestRiders) };
}

function resolveTopDistrict(
  civ: Civilization | undefined
): { name: string | null; trait: string | null } {
  const reports = civ?.neighborhoodReport?.districtReports;
  if (!Array.isArray(reports) || reports.length === 0) {
    return { name: null, trait: null };
  }

  const popByDistrict = new Map<number, number>();
  const cohorts = civ?.demographics?.districtCohorts;
  if (Array.isArray(cohorts)) {
    for (let i = 0; i < cohorts.length; i++) {
      const cohort = cohorts[i];
      if (cohort && Number.isFinite(cohort.population)) {
        popByDistrict.set(cohort.districtId, cohort.population);
      }
    }
  }

  const districtSize = (d: DistrictNeighborhoodReport): number => {
    const cohortPop = popByDistrict.get(d.districtId);
    if (typeof cohortPop === 'number' && Number.isFinite(cohortPop)) return cohortPop;
    if (typeof d.identityBuildings === 'number' && Number.isFinite(d.identityBuildings)) {
      return d.identityBuildings;
    }
    if (typeof d.homeCount === 'number' && Number.isFinite(d.homeCount)) return d.homeCount;
    return 0;
  };

  const compareDistricts = (
    a: DistrictNeighborhoodReport,
    b: DistrictNeighborhoodReport
  ): number => {
    const sizeDiff = districtSize(b) - districtSize(a);
    if (sizeDiff !== 0) return sizeDiff;
    const nameDiff = a.districtName.localeCompare(b.districtName);
    if (nameDiff !== 0) return nameDiff;
    return a.districtId - b.districtId;
  };

  const valid = reports.filter((d): d is DistrictNeighborhoodReport => Boolean(d));
  if (valid.length === 0) {
    return { name: null, trait: null };
  }

  const withTraits = valid.filter(
    (d) => Array.isArray(d.emergentTraits) && d.emergentTraits.length > 0
  );
  const pool = withTraits.length > 0 ? withTraits : valid;
  const picked = [...pool].sort(compareDistricts)[0];

  const firstTrait =
    Array.isArray(picked.emergentTraits) && picked.emergentTraits.length > 0
      ? picked.emergentTraits[0]
      : undefined;

  return {
    name: typeof picked.districtName === 'string' && picked.districtName.length > 0
      ? picked.districtName
      : null,
    trait: firstTrait ? `${firstTrait.icon} ${firstTrait.label}` : null,
  };
}

function buildHeadline(
  civName: string,
  paceYear: number,
  populationDelta: number,
  transitSharePct: number,
  netCashflow: number,
  happiness: number
): string {
  if (populationDelta >= 250) {
    return `${civName} Booms by +${populationDelta.toLocaleString('en-US')} Residents`;
  }
  if (transitSharePct >= 35) {
    return `Transit Carries ${transitSharePct}% of ${civName} Commuters`;
  }
  if (netCashflow < -5) {
    return `City Hall Navigates Tight Year (${netCashflow.toFixed(1)}🪙/t)`;
  }
  if (happiness >= 85) {
    return `Citizen Spirits Soar at ${happiness}% Across ${civName}`;
  }
  return `Year ${paceYear} Edition: Steady Growth in ${civName}`;
}

export function buildAnnualGazetteReport(
  state: WorldContext,
  civOpt?: Civilization
): AnnualGazetteReport {
  const paceYear = Math.max(1, Math.floor(finite(state.paceYear, 1)));
  const worldName =
    typeof state.worldName === 'string' && state.worldName.trim().length > 0
      ? state.worldName.trim()
      : 'Isometropolis';

  const civ =
    civOpt ??
    state.getCiv?.(state.chosenCivId) ??
    state.civs?.find((c) => c && c.id === state.chosenCivId) ??
    state.civs?.[0];

  const civName =
    civ && typeof civ.name === 'string' && civ.name.trim().length > 0 ? civ.name : 'Your City';
  const era = resolveEra(civ?.era);
  const season = resolveSeason(state.season);

  const samples = Array.isArray(state.cityHistory?.samples) ? state.cityHistory.samples : [];
  const latest = samples.length > 0 ? samples[samples.length - 1] : undefined;

  let prev = undefined as (typeof samples)[number] | undefined;
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i];
    if (s && Number.isFinite(s.paceYear) && s.paceYear < paceYear) {
      prev = s;
      break;
    }
  }
  if (!prev && samples.length >= 2) {
    prev = samples[0];
  }

  const population = Math.round(finite(civ?.population, 0));
  const populationDelta =
    prev && Number.isFinite(prev.population)
      ? normalizeZero(Math.round(population - prev.population))
      : 0;

  const rawHap =
    latest && Number.isFinite(latest.happiness)
      ? latest.happiness
      : (civ ? getCachedHappiness(state, civ.id)?.score : undefined) ?? 70;
  const happiness = Math.round(Number.isFinite(rawHap) ? rawHap : 70);
  const happinessDelta =
    prev && Number.isFinite(prev.happiness)
      ? normalizeZero(Math.round(happiness - prev.happiness))
      : 0;

  const treasury = normalizeZero(Math.round(finite(civ?.gold, 0)));
  const netCashflow =
    latest && Number.isFinite(latest.netCashflow)
      ? normalizeZero(Math.round(latest.netCashflow * 10) / 10)
      : 0;
  const transitSharePct =
    latest && Number.isFinite(latest.modalTransitPct) ? Math.round(latest.modalTransitPct) : 0;
  const activeSharePct =
    latest && Number.isFinite(latest.modalActivePct) ? Math.round(latest.modalActivePct) : 0;

  const busiest = resolveBusiestTransitLine(state, civ);
  const topDistrict = resolveTopDistrict(civ);

  const minMarkerYear = Math.max(1, paceYear - 1);
  const rawMarkers = Array.isArray(state.cityHistory?.markers) ? state.cityHistory.markers : [];
  const yearMarkers = rawMarkers
    .map((m, idx) => ({ m, idx }))
    .filter(
      ({ m }) =>
        m &&
        typeof m.label === 'string' &&
        m.label.trim().length > 0 &&
        Number.isFinite(m.paceYear) &&
        m.paceYear >= minMarkerYear
    )
    .sort((a, b) => {
      if (b.m.paceYear !== a.m.paceYear) return b.m.paceYear - a.m.paceYear;
      const tickDiff = finite(b.m.tick, 0) - finite(a.m.tick, 0);
      if (tickDiff !== 0) return tickDiff;
      return b.idx - a.idx;
    })
    .slice(0, 3)
    .map(({ m }) => `${m.label} (Yr ${m.paceYear})`);

  const headline = buildHeadline(
    civName,
    paceYear,
    populationDelta,
    transitSharePct,
    netCashflow,
    happiness
  );

  const highlights: string[] = [];
  if (populationDelta > 0) {
    highlights.push(
      `Population grew by +${populationDelta.toLocaleString('en-US')} to ${population.toLocaleString('en-US')} residents.`
    );
  } else if (populationDelta < 0) {
    highlights.push(
      `Population shifted by ${populationDelta.toLocaleString('en-US')} to ${population.toLocaleString('en-US')} residents.`
    );
  } else {
    highlights.push(
      `Home to ${population.toLocaleString('en-US')} residents with ${happiness}% happiness.`
    );
  }

  if (busiest.name !== null) {
    highlights.push(
      `Busiest route: ${busiest.name} carried ${busiest.riders.toLocaleString('en-US')} riders.`
    );
  }

  if (topDistrict.name !== null && topDistrict.trait !== null) {
    highlights.push(`District spotlight: ${topDistrict.name} shines as a ${topDistrict.trait}.`);
  }

  if (yearMarkers.length > 0) {
    const markerSlots = Math.min(2, yearMarkers.length, Math.max(0, 4 - highlights.length));
    for (let i = 0; i < markerSlots; i++) {
      highlights.push(`Milestone: ${yearMarkers[i]}`);
    }
  } else if (highlights.length < 4) {
    highlights.push(
      `Civic crews kept streets steady across ${worldName} throughout Year ${paceYear}.`
    );
  }

  const councilDecisions = (Array.isArray(state.yearEvents) ? state.yearEvents : [])
    .filter((ev) => ev && ev.kind === 'council' && typeof ev.text === 'string' && ev.text.trim().length > 0 && ev.paceYear >= minMarkerYear)
    .slice(-4)
    .reverse()
    .map((ev) => ({ label: ev.text, paceYear: ev.paceYear }));
  if (councilDecisions.length > 0) {
    highlights.push(`Council: ${councilDecisions[0].label}`);
  }

  if (highlights.length < 3) {
    highlights.push(
      `Treasury stands at ${treasury.toLocaleString('en-US')}🪙 (${formatSignedDecimal(netCashflow)}/t) with ${transitSharePct}% transit & ${activeSharePct}% active trips.`
    );
  }

  return {
    paceYear,
    worldName,
    civName,
    era,
    season,
    headline,
    population,
    populationDelta,
    treasury,
    netCashflow,
    happiness,
    happinessDelta,
    transitSharePct,
    activeSharePct,
    busiestLineName: busiest.name,
    busiestLineRiders: busiest.riders,
    topDistrictName: topDistrict.name,
    topDistrictTrait: topDistrict.trait,
    highlights,
    yearMarkers,
    councilDecisions,
  };
}

export function renderAnnualGazetteCardHtml(report: AnnualGazetteReport): string {
  const popText = `${Math.round(finite(report.population, 0)).toLocaleString('en-US')} (${formatSignedInt(report.populationDelta)})`;
  const hapText = `${Math.round(finite(report.happiness, 0))}% (${formatSignedInt(report.happinessDelta)})`;
  const treasuryText = `${Math.round(finite(report.treasury, 0)).toLocaleString('en-US')}🪙 (${formatSignedDecimal(report.netCashflow)}/t)`;
  const mobilityText = `${Math.round(finite(report.transitSharePct, 0))}% transit · ${Math.round(finite(report.activeSharePct, 0))}% active`;

  const highlightItems = (Array.isArray(report.highlights) ? report.highlights : [])
    .map((line) => `<li>${esc(line)}</li>`)
    .join('');

  return [
    '<section class="annual-gazette-card" aria-label="Annual City Gazette">',
    '<div class="gazette-head">',
    `<span class="gazette-masthead">🗞️ Isometropolis Gazette · Year ${esc(report.paceYear)} (${esc(report.season)})</span>`,
    '<button type="button" class="mini-btn gazette-postcard-btn" data-gazette-action="save-postcard" title="Capture a framed PNG postcard of your city">📸 Save Year Postcard</button>',
    '</div>',
    `<h4 class="gazette-headline">${esc(report.headline)}</h4>`,
    '<div class="gazette-metrics">',
    `<div class="gazette-metric"><span class="gazette-metric-label">Pop</span> <span class="gazette-metric-val">${esc(popText)}</span></div>`,
    `<div class="gazette-metric"><span class="gazette-metric-label">Happiness</span> <span class="gazette-metric-val">${esc(hapText)}</span></div>`,
    `<div class="gazette-metric"><span class="gazette-metric-label">Treasury</span> <span class="gazette-metric-val">${esc(treasuryText)}</span></div>`,
    `<div class="gazette-metric"><span class="gazette-metric-label">Mobility</span> <span class="gazette-metric-val">${esc(mobilityText)}</span></div>`,
    '</div>',
    `<ul class="gazette-highlights">${highlightItems}</ul>`,
    '</section>',
  ].join('');
}
