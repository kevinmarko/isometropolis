/**
 * Disaster response helpers shared by `incidents.ts` (dispatch, on-scene work) and `units.ts` (driving): how funding
 * and service strength scale a response, and the Gazette lines for the civic hazards (blackout, flood, medical).
 *
 * Funding scales every responder (sim/budget.ts `fundingEffect`; 100 % gives exactly 1, so a city that never touched
 * the sliders responds exactly as before):
 *   - fire_engine follows the Fire slider, police_car Police, medic_cart (the Ambulance) Health, and repair_crew the
 *     Water & Power department budget (it has no slider of its own);
 *   - drive speed = efficiency (0.4 at 0 %, 0.7 at 50 %, 1.3 at 150 %);
 *   - on-scene work rate = efficiency, times the service strength at the incident for the civic hazards (a medical call
 *     where hospitals are at full strength works at 1, with no hospital reach at 0.6);
 *   - dispatch delay = (1 - work rate) x 8 real seconds when below 1 (none at or above it);
 *   - responders per station = 1 below 50 %, 2 normally, 3 at 120 % or more (capped by MAX_RESPONDERS_PER_ROLE).
 */
import type { Civilization, CityIncident, IncidentKind, NewsHeadline, UnitRole, WorldContext } from '../types.ts';
import { fundingEffect, fundingIdForResponder, fundingPct } from './budget.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { getServiceStrength } from './serviceCapacity.ts';

export type CivicHazardKind = Extract<IncidentKind, 'blackout' | 'flood' | 'medical'>;

export const CIVIC_HAZARD_KINDS: readonly CivicHazardKind[] = ['blackout', 'flood', 'medical'];

export function isCivicHazardKind(kind: IncidentKind): kind is CivicHazardKind {
  return kind === 'blackout' || kind === 'flood' || kind === 'medical';
}

/** Longest dispatch delay (real seconds) an unfunded service adds before a responder rolls. */
export const DISPATCH_DELAY_MAX_SEC = 8;

/** Funding percent behind a responder role (100 for roles no slider drives). */
export function responderFundingPct(civ: Pick<Civilization, 'serviceFunding' | 'budget'> | undefined, role: UnitRole): number {
  const id = fundingIdForResponder(role);
  if (id) return fundingPct(civ, id);
  if (role === 'repair_crew') {
    const raw = civ?.budget?.utilities;
    return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.min(150, raw)) : 100;
  }
  return 100;
}

/** Responder efficiency from funding alone: exactly 1 at 100 %. */
export function responderEfficiency(civ: Pick<Civilization, 'serviceFunding' | 'budget'> | undefined, role: UnitRole): number {
  const pct = responderFundingPct(civ, role);
  return pct === 100 ? 1 : fundingEffect(pct);
}

/** 0.6..1 from the service strength at a civic hazard (medical: hospital strength); 1 for fires, crimes and repairs. */
export function incidentStrengthFactor(ctx: WorldContext, inc: Pick<CityIncident, 'kind' | 'x' | 'y'>): number {
  if (inc.kind !== 'medical') return 1;
  const s = getServiceStrength(ctx, 'health', inc.x, inc.y);
  return 0.6 + 0.4 * Math.max(0, Math.min(1, s / 100));
}

/** Multiplier on on-scene work speed for an incident (1 for a fire or crime at 100 % funding). */
export function incidentWorkMult(ctx: WorldContext, inc: CityIncident, role: UnitRole): number {
  const eff = responderEfficiency(ctx.getCiv(inc.civId), role);
  return isCivicHazardKind(inc.kind) ? eff * incidentStrengthFactor(ctx, inc) : eff;
}

/** Real seconds an incident waits before its first responder rolls (0 at full funding). */
export function dispatchDelaySec(workMult: number): number {
  return workMult >= 1 ? 0 : (1 - Math.max(0, workMult)) * DISPATCH_DELAY_MAX_SEC;
}

/** How many responders of a role each station may run at once at a civ's funding. */
export function respondersPerStation(civ: Pick<Civilization, 'serviceFunding' | 'budget'> | undefined, role: UnitRole): number {
  const pct = responderFundingPct(civ, role);
  return pct >= 120 ? 3 : pct < 50 ? 1 : 2;
}

/** Drive-speed multiplier for a dispatched responder (1 at 100 % funding). */
export function responderDriveMult(ctx: WorldContext, civId: number | null, role: UnitRole): number {
  if (civId === null) return 1;
  return responderEfficiency(ctx.getCiv(civId), role);
}

/** Whether a civic hazard kind may start under the crisis switches (blackout needs power grid and disasters on). */
export function civicHazardAllowed(ctx: Pick<WorldContext, 'crisisSettings'>, kind: CivicHazardKind): boolean {
  if (!isCrisisEnabled(ctx, 'disasters')) return false;
  if (kind === 'blackout') return isCrisisEnabled(ctx, 'powerGrid');
  return true;
}

const HAZARD_LABEL: Record<CivicHazardKind, { icon: string; what: string; fix: string }> = {
  blackout: {
    icon: '⚡',
    what: 'Power cut',
    fix: 'Repair crews come from a Power Plant, Substation, Water Tower or Town Hall; a bigger Water & Power budget gets them there faster.',
  },
  flood: {
    icon: '🌊',
    what: 'Flooding',
    fix: 'Repair crews pump it out; a bigger Water & Power budget gets them there faster.',
  },
  medical: {
    icon: '🚑',
    what: 'Medical emergency',
    fix: 'Ambulances come from a Hospital; raise Health funding so they arrive sooner.',
  },
};

/** Gazette lines for live civic hazards of the chosen civ (at most one per kind, the most severe). */
export function civicHazardHeadlines(ctx: WorldContext): NewsHeadline[] {
  const out: NewsHeadline[] = [];
  const incs = ctx.incidents;
  if (!incs || incs.length === 0) return out;
  for (const kind of CIVIC_HAZARD_KINDS) {
    if (!civicHazardAllowed(ctx, kind)) continue;
    let worst: CityIncident | undefined;
    let n = 0;
    for (const inc of incs) {
      if (inc.kind !== kind || inc.phase === 'resolved' || inc.civId !== ctx.chosenCivId) continue;
      n++;
      if (!worst || inc.severity > worst.severity) worst = inc;
    }
    if (!worst) continue;
    const l = HAZARD_LABEL[kind];
    const where = n > 1 ? `${n} places` : `(${worst.x}, ${worst.y})`;
    const status = worst.phase === 'on_scene' ? 'Crews are on scene.' : l.fix;
    out.push({
      id: `hazard-${kind}-${worst.id}`,
      text: `${l.icon} ${l.what} at ${where}. ${status}`,
      severity: worst.severity >= 2 && worst.phase !== 'on_scene' ? 'urgent' : 'warn',
      focusTile: { x: worst.x, y: worst.y },
    });
  }
  return out;
}
