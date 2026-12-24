/**
 * Joint International Infrastructure with Allied / Trade-Pact Civilizations (Phase 3 B2).
 *
 * Enables bilateral co-funded cross-border megaprojects with neighboring civilizations:
 *   - `cross_border_hsr`: Cross-Border High-Speed Rail (ticket/customs tolls, trade & tourism boost, trust drift)
 *   - `international_crossing`: International Bridge / Tunnel (freight customs tolls, trade capacity & commerce boost)
 *   - `shared_tidal_barrier`: Shared Tidal Storm Barrier (coastal flood mitigation for both partners, maritime toll, trust)
 *
 * Strategic interdependence & risk:
 *   - Operational projects pay recurring customs/toll gold, reinforce bilateral trust, and grant diplomatic leverage.
 *   - If relations sour to `'war'` or `'hostile'`, projects immediately transition to `'contested'` / `'suspended'`
 *     and customs revenue is severed.
 *   - During `'war'`, either side may strategically sabotage the shared corridor/barrier (`sabotageJointProject`),
 *     driving `integrity` toward 0 (`'damaged'`), causing economic/diplomatic shock (and coastal inundation exposure
 *     for a breached tidal barrier).
 *   - Once `'trade'` or `'alliance'` is restored, partners can repair (`repairJointProject`) back to `'operational'`.
 *
 * Strictly deterministic (zero `Math.random()`), uses only `totalTicks` and `paceYear` (never slow calendar fields).
 */
import type { Civilization, RelationState, Tile, WorldContext } from '../../types.ts';
import { adjustBilateralTrust, getStandingWith, trustToStandingTier } from '../diplomacy.ts';
import { recordHistoryMarker, type CityHistoryLog } from '../history.ts';
import { isCoastalLowlandTile } from '../seaLevel.ts';

// ---------------------------------------------------------------------------
// Types & Constants
// ---------------------------------------------------------------------------

export type JointProjectType =
  | 'cross_border_hsr'
  | 'international_crossing'
  | 'shared_tidal_barrier';

export type JointProjectStatus =
  | 'proposed'
  | 'building'
  | 'operational'
  | 'suspended'
  | 'contested'
  | 'damaged';

export interface JointProjectDef {
  type: JointProjectType;
  title: string;
  shortLabel: string;
  icon: string;
  totalCostGold: number;
  proposeDownPaymentGold: number;
  contributeStepGold: number;
  basePartnerShareRatio: number;
  partnerTickInstallmentGold: number;
  repairGoldCost: number;
  baseCustomsPerTick: number;
  tradeBoostPct: number;
  tourismBoostPct: number;
  coastalMitigationPct: number;
  trustPerInterval: number;
  trustIntervalTicks: number;
  leverageWeight: number;
  summary: string;
}

export interface JointProject {
  id: string;
  type: JointProjectType;
  proposerCivId: number;
  partnerCivId: number;
  status: JointProjectStatus;
  /** 0..100 construction completion percentage */
  progress: number;
  /** 0..100 structural integrity; sabotage reduces toward 0 */
  integrity: number;
  /** Total combined funding target in gold */
  totalCostGold: number;
  /** Target gold share committed by proposer */
  playerTargetGold: number;
  /** Target gold share committed by partner (scaled by treasury, era & trust) */
  partnerTargetGold: number;
  /** Cumulative gold contributed by proposer */
  playerContributedGold: number;
  /** Cumulative gold contributed by partner */
  partnerContributedGold: number;
  /** Cumulative customs/toll gold earned by proposer */
  totalCustomsEarned: number;
  /** Cumulative customs/toll gold earned by partner */
  partnerCustomsEarned: number;
  /** Most recent per-tick customs/toll payout to proposer (0 unless operational) */
  lastCustomsPerTick: number;
  /** Number of wartime sabotage strikes inflicted on this project */
  sabotageCount: number;
  /** Tick when project was proposed */
  proposedTick: number;
  /** Pace year when project was proposed */
  proposedPaceYear: number;
  /** Tick when project reached 100% completion (or null if incomplete) */
  completedTick: number | null;
  /** Pace year when project reached 100% completion (or null if incomplete) */
  completedPaceYear: number | null;
  /** Tick of the most recent status or lifecycle event */
  lastEventTick: number;
  /** Short human-readable summary of the latest milestone/event */
  lastEventSummary: string;
}

export interface JointProjectActionResult {
  ok: boolean;
  reason?: string;
  project?: JointProject;
  goldSpent?: number;
  integrityAfter?: number;
  coastalExposedTiles?: number;
}

export interface JointProjectLeverageSummary {
  partnerCivId: number;
  activeCount: number;
  operationalCount: number;
  contestedOrDamagedCount: number;
  /** 0..100 overall diplomatic leverage score */
  leverageScore: number;
  /** Combined per-tick customs/toll gold at stake */
  customsAtStakePerTick: number;
  /** Combined trade capacity bonus percentage */
  tradeBonusPct: number;
  /** Combined tourism boost percentage */
  tourismBonusPct: number;
  /** Combined coastal flood mitigation percentage (0..60) */
  coastalMitigationPct: number;
  /** War deterrence score (higher interdependence raises diplomatic cost of war) */
  warDeterrenceScore: number;
  summary: string;
}

export interface JointProjectProposalOption {
  type: JointProjectType;
  title: string;
  shortLabel: string;
  icon: string;
  totalCostGold: number;
  downPaymentGold: number;
  estimatedPartnerShareGold: number;
  estimatedPlayerShareGold: number;
  baseCustomsPerTick: number;
  canPropose: boolean;
  disabledReason: string | null;
  summary: string;
}

export interface JointProjectNeighborSummary {
  partnerCivId: number;
  partnerName: string;
  partnerColor: string;
  relation: RelationState;
  trust: number;
  standingTier: string;
  leverage: JointProjectLeverageSummary;
  proposals: JointProjectProposalOption[];
}

/** Narrow world interface required by the Joint Projects subsystem. */
export type JointProjectsWorldHost = Pick<
  WorldContext,
  'civs' | 'chosenCivId' | 'totalTicks' | 'paceYear' | 'tiles' | 'infiniteMana' | 'getCiv' | 'addChronicle'
> & {
  jointProjects: JointProject[];
  cityHistory?: CityHistoryLog;
  markTileDirty?: (x: number, y: number) => void;
};

export const MAX_JOINT_PROJECTS = 64;
export const SABOTAGE_INTEGRITY_DAMAGE = 55;
export const DAMAGED_INTEGRITY_THRESHOLD = 50;
export const MAX_COASTAL_MITIGATION_PCT = 60;

export const JOINT_PROJECT_ORDER: readonly JointProjectType[] = [
  'cross_border_hsr',
  'international_crossing',
  'shared_tidal_barrier',
];

export const JOINT_PROJECT_DEFS: Record<JointProjectType, JointProjectDef> = {
  cross_border_hsr: {
    type: 'cross_border_hsr',
    title: 'Cross-Border High-Speed Rail',
    shortLabel: 'Cross-Border HSR',
    icon: '🚅',
    totalCostGold: 2400,
    proposeDownPaymentGold: 300,
    contributeStepGold: 250,
    basePartnerShareRatio: 0.45,
    partnerTickInstallmentGold: 85,
    repairGoldCost: 420,
    baseCustomsPerTick: 18,
    tradeBoostPct: 16,
    tourismBoostPct: 14,
    coastalMitigationPct: 0,
    trustPerInterval: 1,
    trustIntervalTicks: 8,
    leverageWeight: 18,
    summary:
      'Co-funded international bullet rail corridor yielding high ticket/customs tolls (+18🪙/t base), +16% trade, +14% tourism & steady trust.',
  },
  international_crossing: {
    type: 'international_crossing',
    title: 'International Bridge / Tunnel',
    shortLabel: 'Intl Crossing',
    icon: '🌉',
    totalCostGold: 1800,
    proposeDownPaymentGold: 240,
    contributeStepGold: 200,
    basePartnerShareRatio: 0.44,
    partnerTickInstallmentGold: 75,
    repairGoldCost: 340,
    baseCustomsPerTick: 14,
    tradeBoostPct: 20,
    tourismBoostPct: 6,
    coastalMitigationPct: 0,
    trustPerInterval: 1,
    trustIntervalTicks: 10,
    leverageWeight: 15,
    summary:
      'Shared freight bridge & tunnel link generating steady border customs tolls (+14🪙/t base), +20% trade capacity & cross-border commerce.',
  },
  shared_tidal_barrier: {
    type: 'shared_tidal_barrier',
    title: 'Shared Tidal Storm Barrier',
    shortLabel: 'Tidal Barrier',
    icon: '🌊',
    totalCostGold: 2100,
    proposeDownPaymentGold: 260,
    contributeStepGold: 225,
    basePartnerShareRatio: 0.46,
    partnerTickInstallmentGold: 80,
    repairGoldCost: 380,
    baseCustomsPerTick: 8,
    tradeBoostPct: 5,
    tourismBoostPct: 5,
    coastalMitigationPct: 40,
    trustPerInterval: 2,
    trustIntervalTicks: 10,
    leverageWeight: 16,
    summary:
      'Joint coastal surge gate mitigating 40% of coastal flood risk for both partners alongside maritime lock tolls (+8🪙/t base) & high trust.',
  },
};

const VALID_PROJECT_TYPES: ReadonlySet<JointProjectType> = new Set(JOINT_PROJECT_ORDER);
const VALID_PROJECT_STATUSES: ReadonlySet<JointProjectStatus> = new Set([
  'proposed',
  'building',
  'operational',
  'suspended',
  'contested',
  'damaged',
]);

// ---------------------------------------------------------------------------
// Internal Helpers
// ---------------------------------------------------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function finite(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function round1(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const r = Math.round(v * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
}

function findCiv(world: Pick<JointProjectsWorldHost, 'civs' | 'getCiv'>, civId: number): Civilization | undefined {
  return world.getCiv ? world.getCiv(civId) : world.civs.find((c) => c.id === civId);
}

function getBilateralRelation(a: Civilization, b: Civilization): RelationState {
  const rA = a.relations?.[b.id] ?? 'neutral';
  const rB = b.relations?.[a.id] ?? rA;
  if (rA === 'war' || rB === 'war') return 'war';
  if (rA === 'alliance' && rB === 'alliance') return 'alliance';
  if (rA === 'alliance' || rB === 'alliance') return 'alliance';
  if (rA === 'trade' || rB === 'trade') return 'trade';
  return 'neutral';
}

function isRelationHostile(a: Civilization, b: Civilization): boolean {
  const rel = getBilateralRelation(a, b);
  if (rel === 'war') return true;
  const stAB = getStandingWith(a, b.id);
  const stBA = getStandingWith(b, a.id);
  return (
    trustToStandingTier(stAB.trust, rel) === 'hostile' ||
    trustToStandingTier(stBA.trust, rel) === 'hostile'
  );
}

function isRelationCooperative(a: Civilization, b: Civilization): boolean {
  const rel = getBilateralRelation(a, b);
  if (rel !== 'trade' && rel !== 'alliance') return false;
  return !isRelationHostile(a, b);
}

/**
 * Computes the partner's committed gold share deterministically from partner era,
 * treasury strength, and bilateral trust (bounded to 30%–55% of total project cost).
 */
export function computePartnerTargetShare(
  def: JointProjectDef,
  proposer: Civilization,
  partner: Civilization
): { partnerTargetGold: number; playerTargetGold: number } {
  const standing = getStandingWith(proposer, partner.id);
  const trustFactor = ((clamp(standing.trust, 0, 100) - 55) / 100) * 0.14; // -0.077 .. +0.063
  const eraFactor = (clamp(partner.era ?? 1, 1, 3) - 2) * 0.05; // -0.05 .. +0.05
  const treasuryRatio = clamp(finite(partner.gold, 0) / Math.max(1, def.totalCostGold), 0, 1.5);
  const treasuryFactor = (treasuryRatio - 0.5) * 0.06; // -0.03 .. +0.06

  const ratio = clamp(
    def.basePartnerShareRatio + trustFactor + eraFactor + treasuryFactor,
    0.3,
    0.55
  );
  const partnerTargetGold = Math.round((def.totalCostGold * ratio) / 10) * 10;
  const playerTargetGold = Math.max(100, def.totalCostGold - partnerTargetGold);
  return { partnerTargetGold, playerTargetGold };
}

function ensureJointProjectsArray(world: JointProjectsWorldHost): JointProject[] {
  if (!Array.isArray(world.jointProjects)) {
    world.jointProjects = [];
  }
  return world.jointProjects;
}

function makeDeterministicProjectId(
  projects: readonly JointProject[],
  proposerCivId: number,
  partnerCivId: number,
  type: JointProjectType,
  tick: number
): string {
  const base = `jp_${proposerCivId}_${partnerCivId}_${type}_${tick}`;
  if (!projects.some((p) => p.id === base)) return base;
  let suffix = 2;
  while (projects.some((p) => p.id === `${base}_${suffix}`)) {
    suffix++;
  }
  return `${base}_${suffix}`;
}

function computeProgressPct(project: JointProject): number {
  const total = Math.max(1, project.totalCostGold);
  const funded = Math.max(0, project.playerContributedGold) + Math.max(0, project.partnerContributedGold);
  if (funded >= total) return 100;
  return clamp(Math.floor((funded / total) * 100), 0, 99);
}

function computeOperationalCustomsForProject(
  project: JointProject,
  proposer: Civilization,
  partner: Civilization
): { proposerCustoms: number; partnerCustoms: number } {
  const def = JOINT_PROJECT_DEFS[project.type];
  const rel = getBilateralRelation(proposer, partner);
  const integrityEff = clamp(project.integrity / 100, 0.25, 1);
  const relMult = rel === 'alliance' ? 1.2 : 1.0;
  const maxEra = Math.max(clamp(proposer.era ?? 1, 1, 3), clamp(partner.era ?? 1, 1, 3));
  const eraMult = 1 + (maxEra - 1) * 0.18;
  const standing = getStandingWith(proposer, partner.id);
  const trustMult = standing.trust >= 75 ? 1.1 : 1.0;

  const proposerCustoms = round1(def.baseCustomsPerTick * integrityEff * relMult * eraMult * trustMult);
  const partnerCustoms = round1(proposerCustoms * 0.85);
  return { proposerCustoms, partnerCustoms };
}

function completeJointProject(
  world: JointProjectsWorldHost,
  project: JointProject,
  proposer: Civilization,
  partner: Civilization
): void {
  const def = JOINT_PROJECT_DEFS[project.type];
  const tick = Math.max(0, Math.floor(finite(world.totalTicks, 0)));
  const paceYear = Math.max(1, Math.floor(finite(world.paceYear, 1)));

  project.progress = 100;
  project.integrity = clamp(project.integrity || 100, 50, 100);
  project.status = 'operational';
  project.completedTick = tick;
  project.completedPaceYear = paceYear;
  project.lastEventTick = tick;
  project.lastEventSummary = `Completed with ${partner.name} — customs tolls & shared benefits active.`;

  const { proposerCustoms } = computeOperationalCustomsForProject(project, proposer, partner);
  project.lastCustomsPerTick = proposerCustoms;

  adjustBilateralTrust(proposer, partner, 6, `Completed ${def.title}`);

  world.addChronicle(
    `${def.icon} JOINT INFRASTRUCTURE COMPLETED: ${proposer.name} & ${partner.name} inaugurated the ${def.title} (+${proposerCustoms.toFixed(1)}🪙/t customs)!`,
    'good',
    proposer.capital ?? undefined
  );

  if (world.cityHistory) {
    recordHistoryMarker(world.cityHistory, {
      tick,
      paceYear,
      label: `Joint ${def.title} Completed`,
      category: 'project',
    });
  }
}

function reconcileProjectRelationStatus(
  world: JointProjectsWorldHost,
  project: JointProject,
  proposer: Civilization | undefined,
  partner: Civilization | undefined
): void {
  const def = JOINT_PROJECT_DEFS[project.type];
  const tick = Math.max(0, Math.floor(finite(world.totalTicks, 0)));

  if (!proposer || !partner || !proposer.isAlive || !partner.isAlive) {
    if (project.status !== 'suspended' && project.status !== 'damaged') {
      project.status = 'suspended';
      project.lastEventTick = tick;
      project.lastEventSummary = 'Suspended — partner realm is no longer active.';
    }
    project.lastCustomsPerTick = 0;
    return;
  }

  const rel = getBilateralRelation(proposer, partner);
  const hostile = isRelationHostile(proposer, partner);

  if (rel === 'war') {
    project.lastCustomsPerTick = 0;
    if (project.integrity <= DAMAGED_INTEGRITY_THRESHOLD) {
      if (project.status !== 'damaged') {
        project.status = 'damaged';
        project.lastEventTick = tick;
        project.lastEventSummary = `Damaged during war with ${partner.name} — customs severed.`;
      }
    } else if (project.status !== 'contested') {
      project.status = 'contested';
      project.lastEventTick = tick;
      project.lastEventSummary = `War with ${partner.name} — corridor contested & customs revenue severed!`;
      world.addChronicle(
        `⚔️ ${def.title} with ${partner.name} is now CONTESTED — cross-border customs severed and vulnerable to wartime sabotage!`,
        'warn',
        proposer.capital ?? undefined
      );
    }
    return;
  }

  if (hostile || (rel !== 'trade' && rel !== 'alliance')) {
    project.lastCustomsPerTick = 0;
    if (project.status !== 'suspended' && project.status !== 'damaged') {
      project.status = 'suspended';
      project.lastEventTick = tick;
      project.lastEventSummary = hostile
        ? `Suspended due to hostile standing with ${partner.name} — customs halted.`
        : `Suspended — restore Trade Pact or Alliance with ${partner.name} to resume.`;
      world.addChronicle(
        `⚠️ ${def.title} with ${partner.name} has been SUSPENDED due to soured relations.`,
        'warn',
        proposer.capital ?? undefined
      );
    }
    return;
  }

  // Relations are cooperative ('trade' or 'alliance' and not hostile)
  if (project.status === 'contested' || project.status === 'suspended') {
    if (project.integrity <= DAMAGED_INTEGRITY_THRESHOLD) {
      project.status = 'damaged';
      project.lastEventTick = tick;
      project.lastEventSummary = `Peace restored with ${partner.name}, but structural damage requires repair.`;
      project.lastCustomsPerTick = 0;
    } else if (project.progress >= 100) {
      project.status = 'operational';
      project.lastEventTick = tick;
      project.lastEventSummary = `Operations resumed with ${partner.name}.`;
      project.lastCustomsPerTick = computeOperationalCustomsForProject(project, proposer, partner).proposerCustoms;
      world.addChronicle(
        `${def.icon} ${def.title} with ${partner.name} resumed operations!`,
        'good',
        proposer.capital ?? undefined
      );
    } else {
      project.status = 'building';
      project.lastEventTick = tick;
      project.lastEventSummary = `Construction resumed with ${partner.name}.`;
      project.lastCustomsPerTick = 0;
    }
  }
}

// ---------------------------------------------------------------------------
// Public Simulation API
// ---------------------------------------------------------------------------

/**
 * Proposes a new co-funded joint international infrastructure project between the
 * chosen civilization (or explicit `proposerCivId`) and a Trade Pact / Allied neighbor.
 */
export function proposeJointProject(
  world: JointProjectsWorldHost,
  partnerCivId: number,
  type: JointProjectType,
  proposerCivId?: number
): JointProjectActionResult {
  const def = JOINT_PROJECT_DEFS[type];
  if (!def) {
    return { ok: false, reason: 'Unknown joint infrastructure project type.' };
  }

  const proposerId = proposerCivId ?? world.chosenCivId;
  const proposer = findCiv(world, proposerId);
  const partner = findCiv(world, partnerCivId);

  if (!proposer || !proposer.isAlive) {
    return { ok: false, reason: 'No active civilization to propose this project.' };
  }
  if (!partner || !partner.isAlive || partner.id === proposer.id) {
    return { ok: false, reason: 'Partner civilization is unavailable.' };
  }

  const rel = getBilateralRelation(proposer, partner);
  if (rel === 'war') {
    return { ok: false, reason: `Cannot propose joint infrastructure while at war with ${partner.name}.` };
  }
  if (rel !== 'trade' && rel !== 'alliance') {
    return {
      ok: false,
      reason: `Requires a Trade Pact or Alliance with ${partner.name} (currently ${rel}).`,
    };
  }
  if (isRelationHostile(proposer, partner)) {
    return { ok: false, reason: `Diplomatic standing with ${partner.name} is too hostile.` };
  }

  const projects = ensureJointProjectsArray(world);
  if (projects.length >= MAX_JOINT_PROJECTS) {
    return { ok: false, reason: 'Maximum number of joint international projects reached.' };
  }

  const duplicate = projects.some(
    (p) =>
      p.type === type &&
      ((p.proposerCivId === proposer.id && p.partnerCivId === partner.id) ||
        (p.proposerCivId === partner.id && p.partnerCivId === proposer.id))
  );
  if (duplicate) {
    return {
      ok: false,
      reason: `A ${def.title} with ${partner.name} is already established or underway.`,
    };
  }

  const downPayment = world.infiniteMana ? 0 : def.proposeDownPaymentGold;
  if (!world.infiniteMana && proposer.gold < downPayment) {
    return {
      ok: false,
      reason: `Need ${downPayment.toLocaleString()}🪙 Gold to launch ${def.title} (have ${Math.floor(proposer.gold).toLocaleString()}🪙).`,
    };
  }

  if (downPayment > 0) {
    proposer.gold = round1(proposer.gold - downPayment);
  }

  const { partnerTargetGold, playerTargetGold } = computePartnerTargetShare(def, proposer, partner);
  const tick = Math.max(0, Math.floor(finite(world.totalTicks, 0)));
  const paceYear = Math.max(1, Math.floor(finite(world.paceYear, 1)));
  const initialContribution = def.proposeDownPaymentGold;

  const project: JointProject = {
    id: makeDeterministicProjectId(projects, proposer.id, partner.id, type, tick),
    type,
    proposerCivId: proposer.id,
    partnerCivId: partner.id,
    status: 'proposed',
    progress: clamp(Math.floor((initialContribution / def.totalCostGold) * 100), 1, 99),
    integrity: 100,
    totalCostGold: def.totalCostGold,
    playerTargetGold,
    partnerTargetGold,
    playerContributedGold: initialContribution,
    partnerContributedGold: 0,
    totalCustomsEarned: 0,
    partnerCustomsEarned: 0,
    lastCustomsPerTick: 0,
    sabotageCount: 0,
    proposedTick: tick,
    proposedPaceYear: paceYear,
    completedTick: null,
    completedPaceYear: null,
    lastEventTick: tick,
    lastEventSummary: `Proposed with ${partner.name} — partner pledged ${partnerTargetGold.toLocaleString()}🪙.`,
  };

  projects.push(project);
  adjustBilateralTrust(proposer, partner, 2, `Proposed ${def.title}`);

  world.addChronicle(
    `${def.icon} ${proposer.name} & ${partner.name} signed a joint ${def.title} charter (${partner.name} pledged ${partnerTargetGold.toLocaleString()}🪙)!`,
    'good',
    proposer.capital ?? undefined
  );

  return { ok: true, project, goldSpent: downPayment };
}

/**
 * Contributes additional player gold toward an active (`'proposed'` or `'building'`) joint project.
 * Automatically transitions to `'operational'` and records a cityHistory marker upon reaching 100%.
 */
export function contributeJointProject(
  world: JointProjectsWorldHost,
  projectId: string,
  goldAmount?: number
): JointProjectActionResult {
  const projects = ensureJointProjectsArray(world);
  const project = projects.find((p) => p.id === projectId);
  if (!project) {
    return { ok: false, reason: 'Joint project not found.' };
  }

  const proposer = findCiv(world, project.proposerCivId);
  const partner = findCiv(world, project.partnerCivId);
  if (!proposer || !partner || !proposer.isAlive || !partner.isAlive) {
    return { ok: false, reason: 'Partner civilization is no longer active.' };
  }

  // Keep status reconciled before checking eligibility
  reconcileProjectRelationStatus(world, project, proposer, partner);

  if (project.status !== 'proposed' && project.status !== 'building') {
    return {
      ok: false,
      reason: `Cannot contribute while project status is "${project.status}".`,
    };
  }
  if (!isRelationCooperative(proposer, partner)) {
    return {
      ok: false,
      reason: `Requires an active Trade Pact or Alliance with ${partner.name}.`,
    };
  }

  const def = JOINT_PROJECT_DEFS[project.type];
  const remainingTotal = Math.max(
    0,
    project.totalCostGold - (project.playerContributedGold + project.partnerContributedGold)
  );
  if (remainingTotal <= 0) {
    completeJointProject(world, project, proposer, partner);
    return { ok: true, project, goldSpent: 0 };
  }

  const requested =
    goldAmount === undefined ? def.contributeStepGold : Math.floor(finite(goldAmount, 0));
  if (requested <= 0) {
    return { ok: false, reason: 'Contribution amount must be positive.' };
  }
  const actualContribution = Math.min(requested, remainingTotal);
  const goldCost = world.infiniteMana ? 0 : actualContribution;

  if (!world.infiniteMana && proposer.gold < goldCost) {
    return {
      ok: false,
      reason: `Need ${goldCost.toLocaleString()}🪙 Gold to contribute (have ${Math.floor(proposer.gold).toLocaleString()}🪙).`,
    };
  }

  if (goldCost > 0) {
    proposer.gold = round1(proposer.gold - goldCost);
  }

  const tick = Math.max(0, Math.floor(finite(world.totalTicks, 0)));
  project.playerContributedGold = round1(project.playerContributedGold + actualContribution);
  project.progress = computeProgressPct(project);
  project.lastEventTick = tick;

  if (project.progress >= 100) {
    completeJointProject(world, project, proposer, partner);
  } else {
    project.status = 'building';
    project.lastEventSummary = `${proposer.name} funded +${actualContribution.toLocaleString()}🪙 (${project.progress}% complete).`;
    world.addChronicle(
      `${def.icon} ${proposer.name} contributed ${actualContribution.toLocaleString()}🪙 to ${def.title} (${project.progress}%).`,
      'info',
      proposer.capital ?? undefined
    );
  }

  return { ok: true, project, goldSpent: goldCost };
}

/**
 * Computes deterministic repair gold cost for a damaged or worn joint project.
 */
export function computeJointProjectRepairCost(project: JointProject, infiniteMana = false): number {
  if (infiniteMana) return 0;
  const def = JOINT_PROJECT_DEFS[project.type];
  const missingIntegrity = clamp(100 - finite(project.integrity, 0), 0, 100);
  if (missingIntegrity <= 0) return 0;
  return Math.max(50, Math.round((def.repairGoldCost * missingIntegrity) / 100));
}

/**
 * Strategically targets and sabotages a shared corridor or tidal barrier during `'war'`.
 * Damages `integrity` down toward 0 (`'damaged'`), inflicts economic & diplomatic shock,
 * exposes coastal lowlands if sabotaging a `shared_tidal_barrier`, and records a cityHistory marker.
 */
export function sabotageJointProject(
  world: JointProjectsWorldHost,
  projectId: string,
  actorCivId?: number
): JointProjectActionResult {
  const projects = ensureJointProjectsArray(world);
  const project = projects.find((p) => p.id === projectId);
  if (!project) {
    return { ok: false, reason: 'Joint project not found.' };
  }

  const actorId = actorCivId ?? world.chosenCivId;
  if (actorId !== project.proposerCivId && actorId !== project.partnerCivId) {
    return { ok: false, reason: 'Only a signatory civilization may target this joint project.' };
  }

  const proposer = findCiv(world, project.proposerCivId);
  const partner = findCiv(world, project.partnerCivId);
  if (!proposer || !partner || !proposer.isAlive || !partner.isAlive) {
    return { ok: false, reason: 'Both signatory civilizations must be active.' };
  }

  const rel = getBilateralRelation(proposer, partner);
  if (rel !== 'war' && project.status !== 'contested') {
    return {
      ok: false,
      reason: `Sabotage is only permitted during active war with ${actorId === proposer.id ? partner.name : proposer.name}.`,
    };
  }

  if (project.integrity <= 0) {
    return { ok: false, reason: 'This shared infrastructure is already reduced to 0% integrity.' };
  }

  const actor = actorId === proposer.id ? proposer : partner;
  const target = actorId === proposer.id ? partner : proposer;
  const def = JOINT_PROJECT_DEFS[project.type];
  const tick = Math.max(0, Math.floor(finite(world.totalTicks, 0)));
  const paceYear = Math.max(1, Math.floor(finite(world.paceYear, 1)));

  project.integrity = clamp(project.integrity - SABOTAGE_INTEGRITY_DAMAGE, 0, 100);
  project.sabotageCount = Math.max(0, Math.floor(project.sabotageCount)) + 1;
  project.lastCustomsPerTick = 0;
  project.lastEventTick = tick;

  if (project.integrity <= DAMAGED_INTEGRITY_THRESHOLD) {
    project.status = 'damaged';
  } else {
    project.status = 'contested';
  }

  // Economic & diplomatic shock
  adjustBilateralTrust(proposer, partner, -15, `Wartime sabotage of ${def.title}`);
  const goldShock = Math.min(Math.floor(Math.max(0, target.gold)), Math.round(def.baseCustomsPerTick * 6));
  if (goldShock > 0) {
    target.gold = round1(Math.max(0, target.gold - goldShock));
  }
  target.health = clamp(Math.round(finite(target.health, 75) - 3), 0, 100);

  // Coastal inundation exposure if sabotaging a Shared Tidal Storm Barrier
  let coastalExposedTiles = 0;
  if (project.type === 'shared_tidal_barrier' && Array.isArray(world.tiles)) {
    const h = world.tiles.length;
    const exposedCap = 6;
    const targetOwnerIds = project.integrity === 0 ? new Set([target.id, actor.id]) : new Set([target.id]);
    for (let y = 0; y < h && coastalExposedTiles < exposedCap; y++) {
      const row = world.tiles[y];
      if (!row) continue;
      for (let x = 0; x < row.length && coastalExposedTiles < exposedCap; x++) {
        const t: Tile | undefined = row[x];
        if (!t || t.ownerCivId === null || !targetOwnerIds.has(t.ownerCivId)) continue;
        if (isCoastalLowlandTile(world.tiles, t)) {
          t.floodTimer = Math.max(t.floodTimer ?? 0, 4);
          world.markTileDirty?.(x, y);
          coastalExposedTiles++;
        }
      }
    }
  }

  const coastalNote =
    project.type === 'shared_tidal_barrier'
      ? ` Tidal defenses breached (${coastalExposedTiles} coastal lowland tile${coastalExposedTiles === 1 ? '' : 's'} exposed)!`
      : '';

  project.lastEventSummary = `Sabotaged by ${actor.name} (Integrity ${project.integrity}% · -${goldShock}🪙 shock to ${target.name}).${coastalNote}`;

  world.addChronicle(
    `💥 SABOTAGE: ${actor.name} struck the ${def.title} (Integrity → ${project.integrity}%, -15 Trust, -${goldShock}🪙 economic shock to ${target.name}).${coastalNote}`,
    'urgent',
    target.capital ?? actor.capital ?? undefined
  );

  if (world.cityHistory) {
    recordHistoryMarker(world.cityHistory, {
      tick,
      paceYear,
      label: `Sabotaged ${def.title}`,
      category: 'disaster',
    });
  }

  return {
    ok: true,
    project,
    integrityAfter: project.integrity,
    coastalExposedTiles,
  };
}

/**
 * Repairs a damaged or degraded joint project back to 100% integrity (and `'operational'` if completed)
 * once peaceful Trade Pact or Alliance relations have been restored.
 */
export function repairJointProject(
  world: JointProjectsWorldHost,
  projectId: string
): JointProjectActionResult {
  const projects = ensureJointProjectsArray(world);
  const project = projects.find((p) => p.id === projectId);
  if (!project) {
    return { ok: false, reason: 'Joint project not found.' };
  }

  const proposer = findCiv(world, project.proposerCivId);
  const partner = findCiv(world, project.partnerCivId);
  if (!proposer || !partner || !proposer.isAlive || !partner.isAlive) {
    return { ok: false, reason: 'Partner civilization is unavailable.' };
  }

  const actor =
    world.chosenCivId === partner.id
      ? partner
      : world.chosenCivId === proposer.id
        ? proposer
        : proposer;

  const rel = getBilateralRelation(proposer, partner);
  if (rel !== 'trade' && rel !== 'alliance') {
    return {
      ok: false,
      reason: `Restore a Trade Pact or Alliance with ${actor.id === proposer.id ? partner.name : proposer.name} before repairing.`,
    };
  }

  if (project.status !== 'damaged' && project.integrity >= 100) {
    return { ok: false, reason: 'This joint infrastructure is already at full integrity.' };
  }

  const cost = computeJointProjectRepairCost(project, Boolean(world.infiniteMana));
  if (!world.infiniteMana && actor.gold < cost) {
    return {
      ok: false,
      reason: `Need ${cost.toLocaleString()}🪙 Gold to repair (have ${Math.floor(actor.gold).toLocaleString()}🪙).`,
    };
  }

  if (cost > 0) {
    actor.gold = round1(actor.gold - cost);
  }

  const def = JOINT_PROJECT_DEFS[project.type];
  const tick = Math.max(0, Math.floor(finite(world.totalTicks, 0)));
  const paceYear = Math.max(1, Math.floor(finite(world.paceYear, 1)));

  project.integrity = 100;
  project.lastEventTick = tick;

  if (project.progress >= 100) {
    project.status = 'operational';
    const { proposerCustoms } = computeOperationalCustomsForProject(project, proposer, partner);
    project.lastCustomsPerTick = proposerCustoms;
    project.lastEventSummary = `Repaired to 100% integrity — operational (+${proposerCustoms.toFixed(1)}🪙/t customs).`;
  } else {
    project.status = 'building';
    project.lastCustomsPerTick = 0;
    project.lastEventSummary = `Repaired to 100% integrity — construction resumed (${project.progress}%).`;
  }

  const curTrust = Math.min(getStandingWith(proposer, partner.id).trust, getStandingWith(partner, proposer.id).trust);
  const trustBoost = curTrust < 25 ? Math.max(5, 28 - curTrust) : 5;
  adjustBilateralTrust(proposer, partner, trustBoost, `Repaired ${def.title}`);

  world.addChronicle(
    `🛠️ RECONSTRUCTION: ${actor.name} repaired the ${def.title} (${cost.toLocaleString()}🪙) — status restored to ${project.status.toUpperCase()}!`,
    'good',
    actor.capital ?? undefined
  );

  if (world.cityHistory) {
    recordHistoryMarker(world.cityHistory, {
      tick,
      paceYear,
      label: `Repaired ${def.title}`,
      category: 'project',
    });
  }

  return {
    ok: true,
    project,
    goldSpent: cost,
    integrityAfter: 100,
  };
}

/**
 * Synchronizes joint projects immediately when diplomacy between two civilizations changes
 * (e.g., declaring war immediately transitions projects to `'contested'` and severs customs).
 */
export function syncJointProjectsForRelationChange(
  world: JointProjectsWorldHost,
  civA: number,
  civB: number
): void {
  const projects = world.jointProjects;
  if (!Array.isArray(projects) || projects.length === 0) return;

  for (let i = 0; i < projects.length; i++) {
    const p = projects[i];
    const matchesPair =
      (p.proposerCivId === civA && p.partnerCivId === civB) ||
      (p.proposerCivId === civB && p.partnerCivId === civA);
    if (!matchesPair) continue;
    const proposer = findCiv(world, p.proposerCivId);
    const partner = findCiv(world, p.partnerCivId);
    reconcileProjectRelationStatus(world, p, proposer, partner);
  }
}

/**
 * Advances all joint international infrastructure projects by one macro tick:
 *  - Reconciles relation/hostility transitions (severing customs on war/hostile relations).
 *  - Processes deterministic partner co-funding installments for `'proposed'`/`'building'` projects.
 *  - Pays recurring customs/toll gold, bilateral trust drift, and tidal flood mitigation for `'operational'` projects.
 */
export function stepJointProjectsTick(world: JointProjectsWorldHost): void {
  const projects = world.jointProjects;
  if (!Array.isArray(projects) || projects.length === 0) return;

  const tick = Math.max(0, Math.floor(finite(world.totalTicks, 0)));
  const tidalProtectedCivIds = new Set<number>();

  for (let i = 0; i < projects.length; i++) {
    const project = projects[i];
    if (!project || !VALID_PROJECT_TYPES.has(project.type)) continue;

    const proposer = findCiv(world, project.proposerCivId);
    const partner = findCiv(world, project.partnerCivId);
    reconcileProjectRelationStatus(world, project, proposer, partner);

    if (!proposer || !partner || !proposer.isAlive || !partner.isAlive) continue;
    const def = JOINT_PROJECT_DEFS[project.type];

    // 1) Co-funding construction progress (partner automatic installment)
    if (project.status === 'proposed' || project.status === 'building') {
      project.lastCustomsPerTick = 0;
      const partnerRemaining = Math.max(0, project.partnerTargetGold - project.partnerContributedGold);
      const totalRemaining = Math.max(
        0,
        project.totalCostGold - (project.playerContributedGold + project.partnerContributedGold)
      );

      if (partnerRemaining > 0 && totalRemaining > 0) {
        const eraMult = 0.85 + (clamp(partner.era ?? 1, 1, 3) - 1) * 0.2;
        const maxInstallment = Math.round(def.partnerTickInstallmentGold * eraMult);
        // Keep partner solvent while still steadily honoring co-funding commitments
        const affordable = Math.max(0, Math.floor(finite(partner.gold, 0)));
        const installment =
          affordable >= maxInstallment
            ? Math.min(partnerRemaining, totalRemaining, maxInstallment)
            : Math.min(partnerRemaining, totalRemaining, Math.max(15, Math.floor(affordable * 0.25)));

        if (installment > 0) {
          const deducted = Math.min(affordable, installment);
          if (deducted > 0) {
            partner.gold = round1(Math.max(0, partner.gold - deducted));
          }
          project.partnerContributedGold = round1(project.partnerContributedGold + installment);
          project.progress = computeProgressPct(project);
          project.lastEventTick = tick;

          if (project.progress >= 100) {
            completeJointProject(world, project, proposer, partner);
          } else {
            project.status = 'building';
            project.lastEventSummary = `${partner.name} co-funded +${installment.toLocaleString()}🪙 (${project.progress}% complete).`;
          }
        }
      } else if (totalRemaining <= 0) {
        completeJointProject(world, project, proposer, partner);
      }
      continue;
    }

    // 2) Operational recurring benefits: customs tolls, trust drift, and tidal flood protection
    if (project.status === 'operational') {
      const { proposerCustoms, partnerCustoms } = computeOperationalCustomsForProject(
        project,
        proposer,
        partner
      );
      proposer.gold = round1(proposer.gold + proposerCustoms);
      partner.gold = round1(partner.gold + partnerCustoms);
      project.totalCustomsEarned = round1(project.totalCustomsEarned + proposerCustoms);
      project.partnerCustomsEarned = round1(project.partnerCustomsEarned + partnerCustoms);
      project.lastCustomsPerTick = proposerCustoms;

      const anchorTick = project.completedTick ?? project.proposedTick;
      const elapsed = tick - anchorTick;
      if (elapsed > 0 && elapsed % def.trustIntervalTicks === 0) {
        adjustBilateralTrust(proposer, partner, def.trustPerInterval, `Operational ${def.title}`);
      }

      if (project.type === 'shared_tidal_barrier' && project.integrity > DAMAGED_INTEGRITY_THRESHOLD) {
        tidalProtectedCivIds.add(proposer.id);
        tidalProtectedCivIds.add(partner.id);
      }
    } else {
      // Suspended, contested, or damaged: customs revenue is severed
      project.lastCustomsPerTick = 0;
    }
  }

  // 3) Shared Tidal Storm Barrier actively mitigates coastal lowland flood timers for protected partners
  if (tidalProtectedCivIds.size > 0 && Array.isArray(world.tiles)) {
    const h = world.tiles.length;
    for (let y = 0; y < h; y++) {
      const row = world.tiles[y];
      if (!row) continue;
      for (let x = 0; x < row.length; x++) {
        const t = row[x];
        if (!t || (t.floodTimer ?? 0) <= 0 || t.ownerCivId === null) continue;
        if (!tidalProtectedCivIds.has(t.ownerCivId)) continue;
        if (isCoastalLowlandTile(world.tiles, t)) {
          t.floodTimer = Math.max(0, (t.floodTimer ?? 0) - 1);
          world.markTileDirty?.(x, y);
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Diplomatic Leverage & Aggregate Queries
// ---------------------------------------------------------------------------

/**
 * Computes the diplomatic leverage, economic interdependence, and coastal mitigation
 * provided by joint international infrastructure with a given partner civilization.
 */
export function computeJointProjectLeverage(
  world: Pick<JointProjectsWorldHost, 'civs' | 'chosenCivId' | 'jointProjects' | 'getCiv'>,
  partnerCivId: number,
  actorCivId?: number
): JointProjectLeverageSummary {
  const actorId = actorCivId ?? world.chosenCivId;
  const projects = Array.isArray(world.jointProjects) ? world.jointProjects : [];

  let activeCount = 0;
  let operationalCount = 0;
  let contestedOrDamagedCount = 0;
  let rawLeverage = 0;
  let customsAtStakePerTick = 0;
  let tradeBonusPct = 0;
  let tourismBonusPct = 0;
  let coastalMitigationPct = 0;

  const actor = findCiv(world, actorId);
  const partner = findCiv(world, partnerCivId);

  for (let i = 0; i < projects.length; i++) {
    const p = projects[i];
    const matches =
      (p.proposerCivId === actorId && p.partnerCivId === partnerCivId) ||
      (p.proposerCivId === partnerCivId && p.partnerCivId === actorId);
    if (!matches) continue;

    const def = JOINT_PROJECT_DEFS[p.type];
    if (!def) continue;

    activeCount++;
    const integrityFactor = clamp(p.integrity / 100, 0, 1);

    if (p.status === 'operational') {
      operationalCount++;
      const customs =
        actor && partner
          ? computeOperationalCustomsForProject(p, actor, partner).proposerCustoms
          : def.baseCustomsPerTick * integrityFactor;
      customsAtStakePerTick = round1(customsAtStakePerTick + customs);
      tradeBonusPct += Math.round(def.tradeBoostPct * integrityFactor);
      tourismBonusPct += Math.round(def.tourismBoostPct * integrityFactor);
      coastalMitigationPct += Math.round(def.coastalMitigationPct * integrityFactor);
      rawLeverage += def.leverageWeight * integrityFactor + customs * 0.45;
    } else if (p.status === 'building' || p.status === 'proposed') {
      rawLeverage += def.leverageWeight * 0.35 * clamp(p.progress / 100, 0.2, 1);
    } else if (p.status === 'contested' || p.status === 'damaged') {
      contestedOrDamagedCount++;
    }
  }

  coastalMitigationPct = clamp(coastalMitigationPct, 0, MAX_COASTAL_MITIGATION_PCT);
  const leverageScore = clamp(Math.round(rawLeverage), 0, 100);
  const warDeterrenceScore = clamp(Math.round(operationalCount * 15 + customsAtStakePerTick * 0.7), 0, 100);

  let summary = 'No joint infrastructure established.';
  if (operationalCount > 0) {
    summary = `${operationalCount} operational link${operationalCount === 1 ? '' : 's'} · +${customsAtStakePerTick.toFixed(1)}🪙/t customs at stake · Leverage ${leverageScore}/100`;
  } else if (contestedOrDamagedCount > 0) {
    summary = `${contestedOrDamagedCount} contested/damaged project${contestedOrDamagedCount === 1 ? '' : 's'} — customs severed`;
  } else if (activeCount > 0) {
    summary = `${activeCount} joint project${activeCount === 1 ? '' : 's'} under construction · Leverage ${leverageScore}/100`;
  }

  return {
    partnerCivId,
    activeCount,
    operationalCount,
    contestedOrDamagedCount,
    leverageScore,
    customsAtStakePerTick,
    tradeBonusPct,
    tourismBonusPct,
    coastalMitigationPct,
    warDeterrenceScore,
    summary,
  };
}

/**
 * Returns total coastal flood risk mitigation percentage (0..60) from operational
 * Shared Tidal Storm Barriers involving `civId`.
 */
export function getSharedTidalBarrierMitigationPct(
  world: Pick<JointProjectsWorldHost, 'jointProjects'>,
  civId: number
): number {
  const projects = Array.isArray(world.jointProjects) ? world.jointProjects : [];
  let pct = 0;
  for (let i = 0; i < projects.length; i++) {
    const p = projects[i];
    if (p.type !== 'shared_tidal_barrier' || p.status !== 'operational') continue;
    if (p.proposerCivId !== civId && p.partnerCivId !== civId) continue;
    pct += Math.round(JOINT_PROJECT_DEFS.shared_tidal_barrier.coastalMitigationPct * clamp(p.integrity / 100, 0, 1));
  }
  return clamp(pct, 0, MAX_COASTAL_MITIGATION_PCT);
}

/**
 * Lists all living neighbor civilizations and their eligible/blocked joint infrastructure proposals
 * for UI panels.
 */
export function listJointProjectNeighbors(
  world: Pick<JointProjectsWorldHost, 'civs' | 'chosenCivId' | 'jointProjects' | 'infiniteMana' | 'getCiv'>
): JointProjectNeighborSummary[] {
  const player = findCiv(world, world.chosenCivId);
  if (!player || !player.isAlive) return [];

  const projects = Array.isArray(world.jointProjects) ? world.jointProjects : [];
  const out: JointProjectNeighborSummary[] = [];

  for (const civ of world.civs) {
    if (!civ.isAlive || civ.id === player.id) continue;
    const rel = getBilateralRelation(player, civ);
    const standing = getStandingWith(player, civ.id);
    const hostile = isRelationHostile(player, civ);
    const leverage = computeJointProjectLeverage(world, civ.id, player.id);

    const proposals: JointProjectProposalOption[] = JOINT_PROJECT_ORDER.map((type) => {
      const def = JOINT_PROJECT_DEFS[type];
      const { partnerTargetGold, playerTargetGold } = computePartnerTargetShare(def, player, civ);
      const downPayment = world.infiniteMana ? 0 : def.proposeDownPaymentGold;
      const alreadyExists = projects.some(
        (p) =>
          p.type === type &&
          ((p.proposerCivId === player.id && p.partnerCivId === civ.id) ||
            (p.proposerCivId === civ.id && p.partnerCivId === player.id))
      );

      let disabledReason: string | null = null;
      if (alreadyExists) {
        disabledReason = `Already established with ${civ.name}`;
      } else if (rel === 'war') {
        disabledReason = `At war with ${civ.name}`;
      } else if (rel !== 'trade' && rel !== 'alliance') {
        disabledReason = `Requires Trade Pact or Alliance with ${civ.name}`;
      } else if (hostile) {
        disabledReason = `Standing with ${civ.name} is hostile`;
      } else if (!world.infiniteMana && player.gold < downPayment) {
        disabledReason = `Need ${downPayment.toLocaleString()}🪙 Gold (have ${Math.floor(player.gold).toLocaleString()}🪙)`;
      }

      return {
        type,
        title: def.title,
        shortLabel: def.shortLabel,
        icon: def.icon,
        totalCostGold: def.totalCostGold,
        downPaymentGold: def.proposeDownPaymentGold,
        estimatedPartnerShareGold: partnerTargetGold,
        estimatedPlayerShareGold: playerTargetGold,
        baseCustomsPerTick: def.baseCustomsPerTick,
        canPropose: disabledReason === null,
        disabledReason,
        summary: def.summary,
      };
    });

    out.push({
      partnerCivId: civ.id,
      partnerName: civ.name,
      partnerColor: civ.color,
      relation: rel,
      trust: standing.trust,
      standingTier: trustToStandingTier(standing.trust, rel),
      leverage,
      proposals,
    });
  }

  return out;
}

// ---------------------------------------------------------------------------
// Backward-Compatible Serialization
// ---------------------------------------------------------------------------

function sanitizeJointProject(raw: unknown): JointProject | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id.trim().slice(0, 96) : '';
  const type = r.type as JointProjectType;
  const status = r.status as JointProjectStatus;

  if (!id || !VALID_PROJECT_TYPES.has(type) || !VALID_PROJECT_STATUSES.has(status)) {
    return null;
  }

  const proposerCivId = Math.floor(finite(r.proposerCivId, -1));
  const partnerCivId = Math.floor(finite(r.partnerCivId, -1));
  if (proposerCivId < 0 || partnerCivId < 0 || proposerCivId === partnerCivId) {
    return null;
  }

  const def = JOINT_PROJECT_DEFS[type];
  const totalCostGold = Math.max(100, Math.round(finite(r.totalCostGold, def.totalCostGold)));
  const partnerTargetGold = clamp(
    Math.round(finite(r.partnerTargetGold, Math.round(totalCostGold * def.basePartnerShareRatio))),
    0,
    totalCostGold
  );
  const playerTargetGold = clamp(
    Math.round(finite(r.playerTargetGold, totalCostGold - partnerTargetGold)),
    0,
    totalCostGold
  );
  const playerContributedGold = round1(Math.max(0, finite(r.playerContributedGold, 0)));
  const partnerContributedGold = round1(Math.max(0, finite(r.partnerContributedGold, 0)));
  const progress = clamp(Math.round(finite(r.progress, 0)), 0, 100);
  const integrity = clamp(Math.round(finite(r.integrity, 100)), 0, 100);

  const completedTick =
    typeof r.completedTick === 'number' && Number.isFinite(r.completedTick)
      ? Math.max(0, Math.floor(r.completedTick))
      : null;
  const completedPaceYear =
    typeof r.completedPaceYear === 'number' && Number.isFinite(r.completedPaceYear)
      ? Math.max(1, Math.floor(r.completedPaceYear))
      : null;

  return {
    id,
    type,
    proposerCivId,
    partnerCivId,
    status,
    progress,
    integrity,
    totalCostGold,
    playerTargetGold,
    partnerTargetGold,
    playerContributedGold,
    partnerContributedGold,
    totalCustomsEarned: round1(Math.max(0, finite(r.totalCustomsEarned, 0))),
    partnerCustomsEarned: round1(Math.max(0, finite(r.partnerCustomsEarned, 0))),
    lastCustomsPerTick: round1(Math.max(0, finite(r.lastCustomsPerTick, 0))),
    sabotageCount: Math.max(0, Math.floor(finite(r.sabotageCount, 0))),
    proposedTick: Math.max(0, Math.floor(finite(r.proposedTick, 0))),
    proposedPaceYear: Math.max(1, Math.floor(finite(r.proposedPaceYear, 1))),
    completedTick,
    completedPaceYear,
    lastEventTick: Math.max(0, Math.floor(finite(r.lastEventTick, 0))),
    lastEventSummary:
      typeof r.lastEventSummary === 'string' ? r.lastEventSummary.trim().slice(0, 200) : '',
  };
}

/**
 * Serializes `JointProject[]` into a clean, deep-cloned JSON-safe array.
 */
export function serializeJointProjects(
  projects: readonly JointProject[] | undefined | null
): JointProject[] {
  if (!Array.isArray(projects) || projects.length === 0) return [];
  const seen = new Set<string>();
  const out: JointProject[] = [];
  for (let i = 0; i < projects.length && out.length < MAX_JOINT_PROJECTS; i++) {
    const clean = sanitizeJointProject(projects[i]);
    if (!clean || seen.has(clean.id)) continue;
    seen.add(clean.id);
    out.push(clean);
  }
  return out;
}

/**
 * Deserializes a saved `jointProjects` payload.
 * Safely defaults to `[]` on legacy saves missing the field or containing malformed data.
 */
export function deserializeJointProjects(raw: unknown): JointProject[] {
  if (!Array.isArray(raw)) return [];
  return serializeJointProjects(raw as JointProject[]);
}
