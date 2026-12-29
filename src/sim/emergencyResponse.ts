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
import { STRUCTURE_DEFS } from './constants.ts';
import { fundingEffect, fundingIdForResponder, fundingPct } from './budget.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { getServiceStrength } from './serviceCapacity.ts';
import { getCivExtensionTotals, isIndustrialFireStructure } from './serviceExtensions.ts';

// [review-fix] Unit-cap exemption for short-lived municipal responders and express transit.
/** The world stops spawning ambient units (workers, traders, strays) at this many units. */
export const UNIT_SOFT_CAP = 260;
/**
 * Extra unit slots only municipal responders (repair crews, ambulances, spawned fire engines and police cars) and
 * express / line transit vehicles may use above UNIT_SOFT_CAP. They are few and short-lived, so the world stays bounded.
 */
export const MUNICIPAL_UNIT_RESERVE = 40;
/** Unit count at which municipal responders and line transit vehicles stop spawning. */
export const MUNICIPAL_UNIT_CAP = UNIT_SOFT_CAP + MUNICIPAL_UNIT_RESERVE;

// [review-fix] Persistent health drain. civAi.ts sets `civ.health = round(0.5 * previous + 0.5 * target)` every tick, so a
// one-off `civ.health -= n` washed out within two ticks. A drain is subtracted from the target instead and fades
// slowly, so the hit is felt (and reaches mood through the Health need) for a while.
const HEALTH_DRAIN = new WeakMap<object, number>();
/** Largest drain (health points) that can build up on one civ. */
export const HEALTH_DRAIN_MAX = 30;
/** Share of the drain that fades each world tick. */
export const HEALTH_DRAIN_FADE = 0.08;
/**
 * Adds health points of drain to a civ (the civ.health target is lowered by the drain until it fades). One impulse of
 * `n` fades over roughly 30 ticks; calling it every tick with `a` settles near `a / HEALTH_DRAIN_FADE` (capped).
 */
export function addHealthDrain(civ: object, points: number): void {
  if (!(points > 0)) return;
  HEALTH_DRAIN.set(civ, Math.min(HEALTH_DRAIN_MAX, (HEALTH_DRAIN.get(civ) ?? 0) + points));
}
/** The civ's current drain without changing it. */
export function peekHealthDrain(civ: object): number {
  return HEALTH_DRAIN.get(civ) ?? 0;
}
/** Once per tick from civAi: returns the drain to apply this tick, then fades it. */
export function takeHealthDrain(civ: object): number {
  const d = HEALTH_DRAIN.get(civ) ?? 0;
  if (d <= 0) return 0;
  const next = d * (1 - HEALTH_DRAIN_FADE);
  if (next < 0.25) HEALTH_DRAIN.delete(civ);
  else HEALTH_DRAIN.set(civ, next);
  return d;
}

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
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return 100;
    // [review-fix] The Water & Power department slider only spans 50-150 %, so a plain read left the lower half of the
    // slider dead (0, 30 and 50 all behaved the same). Stretch its 50-100 % half over 0-100 % funding (100 and above
    // are unchanged) so every notch from 50 % up changes how fast crews answer.
    const p = Math.max(0, Math.min(150, raw));
    return p >= 100 ? p : Math.max(0, (p - 50) * 2);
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
  let mult = isCivicHazardKind(inc.kind) ? eff * incidentStrengthFactor(ctx, inc) : eff;
  if (inc.kind === 'fire' && role === 'fire_engine' && isIndustrialFireStructure(inc.structure)) {
    mult *= getCivExtensionTotals(ctx, inc.civId).indFireWorkMult;
  }
  return mult;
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
  let mult = responderEfficiency(ctx.getCiv(civId), role);
  if (role === 'medic_cart') {
    mult *= 1 + getCivExtensionTotals(ctx, civId).maxHospitalDriveSpeedMultAdd;
  }
  return mult;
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
    // [review-fix] name the building instead of (x, y); the headline's {x,y} payload still drives jump-to-location
    const where = n > 1 ? `${n} places` : `the ${STRUCTURE_DEFS[worst.structure]?.label ?? String(worst.structure).replace(/_/g, ' ')}`;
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
