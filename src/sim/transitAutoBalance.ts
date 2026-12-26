import { MAX_TRANSIT_FLEET } from './transitEconomics.ts';
import type { TransitLine, TransitMode } from '../types.ts';

export type FleetBalanceStatus = 'overcrowded' | 'underused' | 'balanced';

export interface FleetBalanceAction {
  lineId: string;
  lineName: string;
  mode: TransitMode;
  currentFleet: number;
  recommendedFleet: number;
  delta: number;
  peakLoadPct: number;
  fareRevenue: number;
  operatingCost: number;
  netGoldPerTick: number;
  status: FleetBalanceStatus;
  reason: string;
}

export interface FleetBalancePlan {
  actions: FleetBalanceAction[];
  changedCount: number;
  overcrowdedCount: number;
  underusedCount: number;
  totalFareGoldPerTick: number;
  totalUpkeepGoldPerTick: number;
  totalNetGoldPerTick: number;
  estimatedUpkeepDeltaPerTick: number;
}

function round1(v: number): number {
  const r = Math.round(v * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
}

function fmtSigned(v: number): string {
  const n = Object.is(v, -0) ? 0 : v;
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}`;
}

function esc(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function recommendLineFleetSize(
  line: Pick<TransitLine, 'fleetSize' | 'peakLoadPct' | 'overcrowded' | 'fareRevenue' | 'operatingCost'>
): { recommendedFleet: number; status: FleetBalanceStatus; reason: string } {
  const rawFleet =
    typeof line.fleetSize === 'number' && Number.isFinite(line.fleetSize) ? line.fleetSize : 1;
  const cur = Math.max(1, Math.min(MAX_TRANSIT_FLEET, Math.round(rawFleet)));
  const load =
    typeof line.peakLoadPct === 'number' && Number.isFinite(line.peakLoadPct)
      ? Math.max(0, line.peakLoadPct)
      : 0;
  const fare =
    typeof line.fareRevenue === 'number' && Number.isFinite(line.fareRevenue) ? line.fareRevenue : 0;
  const upkeep =
    typeof line.operatingCost === 'number' && Number.isFinite(line.operatingCost)
      ? line.operatingCost
      : 0;
  const net = fare - upkeep;

  if ((line.overcrowded || load >= 88) && cur < MAX_TRANSIT_FLEET) {
    const rec = Math.min(
      MAX_TRANSIT_FLEET,
      Math.max(cur + 1, Math.ceil(cur * (Math.max(load, 90) / 75)))
    );
    return {
      recommendedFleet: rec,
      status: 'overcrowded',
      reason: `Peak load ${Math.round(load)}% — add +${rec - cur} veh`,
    };
  }
  if ((line.overcrowded || load >= 88) && cur >= MAX_TRANSIT_FLEET) {
    return {
      recommendedFleet: cur,
      status: 'overcrowded',
      reason: `At max fleet (${MAX_TRANSIT_FLEET}) — upgrade Cap Lv`,
    };
  }
  if (cur > 1 && ((load <= 35 && net < 0) || (cur > 2 && load <= 25))) {
    const rec = Math.max(1, Math.min(cur - 1, Math.ceil(cur * (Math.max(12, load) / 65))));
    return {
      recommendedFleet: rec,
      status: 'underused',
      reason: `Low load (${Math.round(load)}%) — trim ${rec - cur} veh`,
    };
  }
  return {
    recommendedFleet: cur,
    status: 'balanced',
    reason: 'Fleet matches demand',
  };
}

export function computeTransitFleetBalancePlan(lines: ReadonlyArray<TransitLine>): FleetBalancePlan {
  const actions: FleetBalanceAction[] = [];
  let changedCount = 0;
  let overcrowdedCount = 0;
  let underusedCount = 0;
  let totalFare = 0;
  let totalUpkeep = 0;
  let estimatedUpkeepDelta = 0;

  for (const line of lines) {
    const rawFleet =
      typeof line.fleetSize === 'number' && Number.isFinite(line.fleetSize) ? line.fleetSize : 1;
    const cur = Math.max(1, Math.min(MAX_TRANSIT_FLEET, Math.round(rawFleet)));
    const load =
      typeof line.peakLoadPct === 'number' && Number.isFinite(line.peakLoadPct)
        ? Math.max(0, line.peakLoadPct)
        : 0;
    const fare =
      typeof line.fareRevenue === 'number' && Number.isFinite(line.fareRevenue)
        ? line.fareRevenue
        : 0;
    const upkeep =
      typeof line.operatingCost === 'number' && Number.isFinite(line.operatingCost)
        ? line.operatingCost
        : 0;
    const rec = recommendLineFleetSize(line);
    const delta = rec.recommendedFleet - cur;
    const lineName =
      line.name ?? `${line.mode} (${line.from.x},${line.from.y}→${line.to.x},${line.to.y})`;

    if (delta !== 0) changedCount++;
    if (rec.status === 'overcrowded') overcrowdedCount++;
    else if (rec.status === 'underused') underusedCount++;

    totalFare += fare;
    totalUpkeep += upkeep;
    estimatedUpkeepDelta += (upkeep / Math.max(1, cur)) * delta;

    actions.push({
      lineId: line.id,
      lineName,
      mode: line.mode,
      currentFleet: cur,
      recommendedFleet: rec.recommendedFleet,
      delta,
      peakLoadPct: load,
      fareRevenue: round1(fare),
      operatingCost: round1(upkeep),
      netGoldPerTick: round1(fare - upkeep),
      status: rec.status,
      reason: rec.reason,
    });
  }

  return {
    actions,
    changedCount,
    overcrowdedCount,
    underusedCount,
    totalFareGoldPerTick: round1(totalFare),
    totalUpkeepGoldPerTick: round1(totalUpkeep),
    totalNetGoldPerTick: round1(totalFare - totalUpkeep),
    estimatedUpkeepDeltaPerTick: round1(estimatedUpkeepDelta),
  };
}

export function applyTransitFleetBalancePlan(
  updater: { updateTransitLine: (id: string, patch: { fleetSize: number }) => boolean },
  plan: FleetBalancePlan
): { applied: number; addedVehicles: number; trimmedVehicles: number } {
  let applied = 0;
  let addedVehicles = 0;
  let trimmedVehicles = 0;

  for (const a of plan.actions) {
    if (a.delta === 0) continue;
    if (updater.updateTransitLine(a.lineId, { fleetSize: a.recommendedFleet })) {
      applied++;
      if (a.delta > 0) addedVehicles += a.delta;
      else trimmedVehicles += -a.delta;
    }
  }

  return { applied, addedVehicles, trimmedVehicles };
}

export function renderTransitBalanceBannerHtml(plan: FleetBalancePlan): string {
  const netClass = plan.totalNetGoldPerTick >= 0 ? 'transit-pl-pos' : 'transit-pl-neg';
  const upkeepDeltaPart =
    plan.changedCount > 0 ? ` · Est. upkeep ${fmtSigned(plan.estimatedUpkeepDeltaPerTick)}🪙/t` : '';
  const plText = `Fares +${Math.abs(plan.totalFareGoldPerTick).toFixed(1)}🪙/t · Upkeep -${Math.abs(plan.totalUpkeepGoldPerTick).toFixed(1)}🪙/t · Net ${fmtSigned(plan.totalNetGoldPerTick)}🪙/t`;
  const countsText = `${plan.overcrowdedCount} overcrowded · ${plan.underusedCount} underused${upkeepDeltaPart}`;
  const btnHtml =
    plan.changedCount > 0
      ? `<button type="button" class="mini-btn" data-transit-op="auto-balance-fleet">⚖️ Auto-Balance Fleet (${plan.changedCount} line${plan.changedCount === 1 ? '' : 's'})</button>`
      : `<button type="button" class="mini-btn" data-transit-op="auto-balance-fleet" disabled>✓ Fleet Balanced</button>`;

  return `<div class="transit-balance-banner"><div class="transit-balance-stats"><span class="transit-balance-pl ${netClass}">${plText}</span><span class="transit-balance-counts">${countsText}</span></div>${btnHtml}</div>`;
}

export function formatLineFleetBadgeHtml(action: FleetBalanceAction | undefined): string {
  if (!action || action.status === 'balanced') return '';
  if (action.status === 'overcrowded' && action.delta > 0) {
    return `<span class="transit-fleet-badge transit-fleet-over" title="${esc(action.reason)}">⚠️ +${action.delta} veh advised</span>`;
  }
  if (action.status === 'overcrowded' && action.delta === 0) {
    return `<span class="transit-fleet-badge transit-fleet-over" title="${esc(action.reason)}">⬆ Cap Lv advised</span>`;
  }
  if (action.status === 'underused' && action.delta < 0) {
    return `<span class="transit-fleet-badge transit-fleet-trim" title="${esc(action.reason)}">✂️ ${action.delta} veh saves upkeep</span>`;
  }
  return '';
}
