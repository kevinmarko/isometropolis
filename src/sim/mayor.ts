/**
 * Mayor Approval, Municipal Elections, Coalition Politics & Reward Building (`mayors_statue`) simulation.
 *
 * Approval (0..100) synthesizes citizen mood, faction standing, fiscal health, social-service pressure
 * (deathcare & homelessness), civic monuments (`mayors_statue`, `mayors_manor`), clean-climate stewardship,
 * and post-spectacle civic momentum.
 * Every 4 pace years, cities at >= MAYOR_ELECTION_MIN_POP face an election-year Campaign Plank (CivicDilemma)
 * creating a tracked 4-year Term Promise. Keeping promises boosts vote share and coalition loyalty; breaking
 * promises penalizes ballots and mobilizes a named Opposition Challenger. Winning unlocks selectable Mandate
 * Perks (defaulting to Tax Dividend +6% tax), while losing puts the administration in Probation (-5% tax)
 * until winning a Faction-Concession Confidence Vote in City Hall or the next election.
 */
import type {
  ActiveCharterBuff,
  CampaignPlankId,
  CampaignPromiseMetric,
  CivicDilemma,
  Civilization,
  FactionId,
  MandatePerkId,
  MayorCampaignPromise,
  MayorChallenger,
  MayorReport,
  Tile,
  WorldContext,
} from '../types.ts';
import { isMultiTilePrimary } from './constants.ts';
import { deathcareHappinessPenalty } from './deathcare.ts';
import { FACTION_DEFS, FACTION_ORDER, applyFactionDeltas, upsertCharterBuff } from './factions.ts';
import { getCachedHappiness } from './happiness.ts';
import { homelessnessHappinessPenalty } from './homelessness.ts';
import { createDefaultOrdinances, getLatestCitySystemsReport } from './citySystems.ts';
import { getActiveSpectacleEffects } from './spectacles.ts';
import { countCivStructureCached } from './structureCensus.ts';

export const ELECTION_CYCLE_PACE_YEARS = 4;
export const MAYOR_ELECTION_MIN_POP = 60;
export const MAYOR_STATUE_UNLOCK_APPROVAL = 75;

export interface CampaignPlankDef {
  id: CampaignPlankId;
  label: string;
  summary: string;
  factionId: FactionId;
  metric: CampaignPromiseMetric;
  targetValue: number;
}

export const CAMPAIGN_PLANK_ORDER: readonly CampaignPlankId[] = [
  'green_accord',
  'transit_push',
  'fiscal_discipline',
  'civic_harmony',
];

export const CAMPAIGN_PLANK_DEFS: Readonly<Record<CampaignPlankId, CampaignPlankDef>> = {
  green_accord: {
    id: 'green_accord',
    label: 'Clean Air & Green Accord',
    summary: 'Pledge to keep citywide smog at or below 28 by the next ballot.',
    factionId: 'ecologists',
    metric: 'max_smog',
    targetValue: 28,
  },
  transit_push: {
    id: 'transit_push',
    label: 'Mass Transit Expansion',
    summary: 'Pledge to reach at least 55% transit coverage by the next ballot.',
    factionId: 'commuters',
    metric: 'min_transit',
    targetValue: 55,
  },
  fiscal_discipline: {
    id: 'fiscal_discipline',
    label: 'Balanced Ledger Pledge',
    summary: 'Pledge to keep the headline tax rate at or below 10% through the next ballot.',
    factionId: 'merchants',
    metric: 'max_tax',
    targetValue: 10,
  },
  civic_harmony: {
    id: 'civic_harmony',
    label: 'Civic Harmony Covenant',
    summary: 'Pledge to sustain overall citizen happiness at 74% or higher.',
    factionId: 'clergy',
    metric: 'min_happiness',
    targetValue: 74,
  },
};

export interface MandatePerkDef {
  id: MandatePerkId;
  label: string;
  shortLabel: string;
  summary: string;
  taxMult: number;
  upkeepMult: number;
  growthMult: number;
  faithMult: number;
  tourismMult: number;
}

export const MANDATE_PERK_ORDER: readonly MandatePerkId[] = [
  'tax_dividend',
  'civic_efficiency',
  'transit_charter',
  'cultural_renaissance',
];

export const MANDATE_PERK_DEFS: Readonly<Record<MandatePerkId, MandatePerkDef>> = {
  tax_dividend: {
    id: 'tax_dividend',
    label: 'Tax Dividend Mandate',
    shortLabel: '+6% Tax',
    summary: 'Classic mandate dividend: +6% tax revenue across all neighborhoods.',
    taxMult: 1.06,
    upkeepMult: 1.0,
    growthMult: 1.0,
    faithMult: 1.0,
    tourismMult: 1.0,
  },
  civic_efficiency: {
    id: 'civic_efficiency',
    label: 'Civic Efficiency Charter',
    shortLabel: '-14% Upkeep',
    summary: 'Streamlines municipal ordinances and departments (-14% upkeep, +2% tax).',
    taxMult: 1.02,
    upkeepMult: 0.86,
    growthMult: 1.0,
    faithMult: 1.0,
    tourismMult: 1.0,
  },
  transit_charter: {
    id: 'transit_charter',
    label: 'Open Growth & Transit Charter',
    shortLabel: '+8% Growth',
    summary: 'Attracts newcomers and workers (+8% city growth rate, +2% tax).',
    taxMult: 1.02,
    upkeepMult: 1.0,
    growthMult: 1.08,
    faithMult: 1.0,
    tourismMult: 1.05,
  },
  cultural_renaissance: {
    id: 'cultural_renaissance',
    label: 'Cultural & Faith Renaissance',
    shortLabel: '+18% Faith & Tourism',
    summary: 'Channels public pride into temples and landmarks (+18% Faith & Tourism yield).',
    taxMult: 1.0,
    upkeepMult: 1.0,
    growthMult: 1.02,
    faithMult: 1.18,
    tourismMult: 1.18,
  },
};

export interface ConfidenceConcessionDef {
  factionId: FactionId;
  label: string;
  summary: string;
  buff: ActiveCharterBuff;
  factionDeltas: Partial<Record<FactionId, number>>;
}

export const CONFIDENCE_CONCESSION_DEFS: Readonly<Record<FactionId, ConfidenceConcessionDef>> = {
  merchants: {
    factionId: 'merchants',
    label: 'Merchant Tax Relief Pact',
    summary: 'Cut headline tax rate by 2% (min 5%) for +14 Merchants, -5 Ecologists, and +5% trade charter.',
    buff: {
      id: 'coalition_merchants',
      label: 'Coalition Tax Compact',
      remainingTicks: 12,
      goldMult: 1.05,
    },
    factionDeltas: { merchants: 14, ecologists: -5 },
  },
  commuters: {
    factionId: 'commuters',
    label: 'Commuter Transit Guarantee',
    summary: 'Fund corridor service (+15% transit boost, -4% tax charter) for +14 Commuters, -5 Merchants.',
    buff: {
      id: 'coalition_commuters',
      label: 'Coalition Transit Accord',
      remainingTicks: 12,
      transitBoost: 15,
      goldMult: 0.96,
    },
    factionDeltas: { commuters: 14, merchants: -5 },
  },
  ecologists: {
    factionId: 'ecologists',
    label: 'Green Steward Concession',
    summary: 'Enact Clean Air controls (-5 smog charter, -4% tax charter) for +14 Ecologists, -5 Merchants.',
    buff: {
      id: 'coalition_ecologists',
      label: 'Coalition Green Pact',
      remainingTicks: 12,
      pollDelta: -5,
      goldMult: 0.96,
    },
    factionDeltas: { ecologists: 14, merchants: -5 },
  },
  clergy: {
    factionId: 'clergy',
    label: 'Sacred Welfare Covenant',
    summary: 'Grant temple sanctuary (+15% Faith, +4 Health, -3% tax charter) for +14 Clergy, -5 Commuters.',
    buff: {
      id: 'coalition_clergy',
      label: 'Coalition Sanctuary Charter',
      remainingTicks: 12,
      faithMult: 1.15,
      healthBonus: 4,
      goldMult: 0.97,
    },
    factionDeltas: { clergy: 14, commuters: -5 },
  },
};

const CHALLENGER_ROSTER: Readonly<Record<FactionId, ReadonlyArray<{ name: string; title: string }>>> = {
  merchants: [
    { name: 'Alden Vance', title: 'Guildmaster Challenger' },
    { name: 'Helena Sterling', title: 'Free-Port Reformer' },
    { name: 'Marcus Thorne', title: 'Chamber Auditor' },
  ],
  commuters: [
    { name: 'Clara Morales', title: 'Transit Union Organizer' },
    { name: 'Devon Brooks', title: 'Rail & Corridor Advocate' },
    { name: 'Sonia Patel', title: 'Metro Riders Spokesperson' },
  ],
  ecologists: [
    { name: 'Dr. Linnea Wren', title: 'Clean-Sky Coalition Lead' },
    { name: 'Rowan Mercer', title: 'Watershed Defender' },
    { name: 'Nadia Okafor', title: 'Green Belt Reformer' },
  ],
  clergy: [
    { name: 'Prelate Cassian', title: 'Civic Conscience Envoy' },
    { name: 'Sister Mira Solis', title: 'Sanctuary Spokesperson' },
    { name: 'Elder Julian Hart', title: 'Temple League Chair' },
  ],
};

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

export function getMayorMandateModifiers(
  civ: Pick<Civilization, 'mayorTermStatus' | 'mayorMandatePerk'> | undefined
): { taxMult: number; upkeepMult: number; growthMult: number; faithMult: number; tourismMult: number } {
  if (!civ) {
    return { taxMult: 1, upkeepMult: 1, growthMult: 1, faithMult: 1, tourismMult: 1 };
  }
  if (civ.mayorTermStatus === 'probation') {
    return { taxMult: 0.95, upkeepMult: 1, growthMult: 1, faithMult: 1, tourismMult: 1 };
  }
  if (civ.mayorTermStatus === 'mandate') {
    const perkId = civ.mayorMandatePerk && civ.mayorMandatePerk in MANDATE_PERK_DEFS ? civ.mayorMandatePerk : 'tax_dividend';
    const def = MANDATE_PERK_DEFS[perkId];
    return {
      taxMult: def.taxMult,
      upkeepMult: def.upkeepMult,
      growthMult: def.growthMult,
      faithMult: def.faithMult,
      tourismMult: def.tourismMult,
    };
  }
  return { taxMult: 1, upkeepMult: 1, growthMult: 1, faithMult: 1, tourismMult: 1 };
}

export function isMayorsStatueUnlocked(
  civ: Pick<Civilization, 'electionsWon' | 'mayorApproval'> | undefined
): boolean {
  if (!civ) return false;
  const wins = Number.isFinite(civ.electionsWon) ? Math.floor(civ.electionsWon!) : 0;
  const app = Number.isFinite(civ.mayorApproval) ? Math.round(civ.mayorApproval!) : 65;
  return wins >= 1 || app >= MAYOR_STATUE_UNLOCK_APPROVAL;
}

export function mayorTaxMultiplier(
  civ: Pick<Civilization, 'mayorTermStatus' | 'mayorMandatePerk'> | undefined
): number {
  return getMayorMandateModifiers(civ).taxMult;
}

function nextElectionYearAfter(paceYear: number): number {
  const py = Math.max(1, Math.floor(Number.isFinite(paceYear) ? paceYear : 1));
  return Math.ceil(py / ELECTION_CYCLE_PACE_YEARS) * ELECTION_CYCLE_PACE_YEARS;
}

export function generateOppositionChallenger(
  worldSeed: number,
  paceYear: number,
  factionId: FactionId,
  grievance: string,
  strength: number
): MayorChallenger {
  const roster = CHALLENGER_ROSTER[factionId];
  const hash = Math.abs((worldSeed | 0) * 31 + (paceYear | 0) * 17 + factionId.charCodeAt(0)) % roster.length;
  const pick = roster[hash];
  return {
    name: pick.name,
    title: pick.title,
    factionId,
    grievance,
    strength: clamp(Math.round(strength), 2, 16),
    spawnedPaceYear: Math.max(1, Math.floor(paceYear)),
  };
}

export function evaluatePromiseProgress(
  ctx: Pick<WorldContext, 'tiles' | 'civs' | 'districts' | 'transitLines' | 'events'> &
    Partial<Pick<WorldContext, 'totalTicks'>>,
  civ: Civilization,
  promise: MayorCampaignPromise
): { currentValue: number; met: boolean } {
  const sys =
    typeof ctx.totalTicks === 'number'
      ? getLatestCitySystemsReport(ctx as WorldContext, civ.id)
      : undefined;
  const happiness = getCachedHappiness(ctx as WorldContext, civ.id);
  switch (promise.metric) {
    case 'max_smog': {
      let val = sys?.avgPollution;
      if (val === undefined && Array.isArray(ctx.tiles)) {
        let sum = 0;
        let cnt = 0;
        for (let y = 0; y < ctx.tiles.length; y++) {
          const row = ctx.tiles[y];
          for (let x = 0; x < row.length; x++) {
            const t = row[x];
            if (t.ownerCivId === civ.id && isMultiTilePrimary(t) && t.structure !== 'none') {
              sum += t.pollution ?? 0;
              cnt++;
            }
          }
        }
        val = cnt > 0 ? sum / cnt : 0;
      }
      const rounded = Math.round(val ?? 0);
      return { currentValue: rounded, met: rounded <= promise.targetValue };
    }
    case 'min_transit': {
      let val = sys?.transitPct;
      if (val === undefined && Array.isArray(ctx.tiles)) {
        let sum = 0;
        let cnt = 0;
        for (let y = 0; y < ctx.tiles.length; y++) {
          const row = ctx.tiles[y];
          for (let x = 0; x < row.length; x++) {
            const t = row[x];
            if (t.ownerCivId === civ.id && isMultiTilePrimary(t) && t.structure !== 'none') {
              sum += t.transitCoverage ?? 0;
              cnt++;
            }
          }
        }
        val = cnt > 0 ? sum / cnt : 0;
      }
      const rounded = Math.round(val ?? 0);
      return { currentValue: rounded, met: rounded >= promise.targetValue };
    }
    case 'max_tax': {
      const effTax = civ.taxPolicy
        ? (civ.taxPolicy.residentialTaxPct + civ.taxPolicy.commercialTaxPct + civ.taxPolicy.industrialTaxPct) / 3
        : (civ.taxRate ?? 9);
      const val = Math.round(effTax);
      return { currentValue: val, met: val <= promise.targetValue };
    }
    case 'min_happiness': {
      const val = Math.round(happiness?.score ?? 65);
      return { currentValue: val, met: val >= promise.targetValue };
    }
  }
}

export function evaluateElectionCampaignDilemma(
  ctx: Pick<WorldContext, 'chosenCivId' | 'paceYear' | 'resolvedDilemmaIds'>,
  civ: Civilization
): CivicDilemma | null {
  if (civ.id !== ctx.chosenCivId || !civ.isAlive) return null;
  if ((civ.population ?? 0) < MAYOR_ELECTION_MIN_POP) return null;
  const py = Math.max(1, Math.floor(Number.isFinite(ctx.paceYear) ? ctx.paceYear : 1));
  if (py < ELECTION_CYCLE_PACE_YEARS) return null;
  // Never overwrite an active term promise before its target election closes
  if (civ.mayorPromise?.status === 'active' && civ.mayorPromise.targetPaceYear <= py) {
    return null;
  }
  const mod = py % ELECTION_CYCLE_PACE_YEARS;
  if (mod !== 0 && mod !== 1) return null;
  const cycleAnchor = Math.floor(py / ELECTION_CYCLE_PACE_YEARS) * ELECTION_CYCLE_PACE_YEARS;
  // Do not fire Year 4k plank before Year 4k's own election closes if an earlier election hasn't settled yet
  if (mod === 0 && (civ.lastElectionPaceYear ?? 0) < py && civ.mayorPromise?.status === 'active') {
    return null;
  }
  if ((civ.lastCampaignPlankPaceYear ?? 0) >= cycleAnchor) return null;
  const dilemmaId = `campaign_plank:${py}`;
  if (ctx.resolvedDilemmaIds?.includes(dilemmaId)) return null;
  if (ctx.resolvedDilemmaIds?.includes(`campaign_plank:${cycleAnchor}`)) return null;

  return {
    id: dilemmaId,
    kind: 'campaign_plank',
    title: `Year ${py} Mayoral Campaign Plank`,
    description:
      'Voters and council factions want a clear 4-year pledge before ballots open. Pick a platform plank—keeping it wins coalition support, while breaking it mobilizes an opposition challenger.',
    choices: CAMPAIGN_PLANK_ORDER.map((plankId) => {
      const def = CAMPAIGN_PLANK_DEFS[plankId];
      const fdef = FACTION_DEFS[def.factionId];
      const factionDeltas: Partial<Record<FactionId, number>> = {};
      for (const fid of FACTION_ORDER) {
        factionDeltas[fid] = fid === def.factionId ? 5 : -1;
      }
      return {
        id: def.id,
        label: `${fdef.icon} ${def.label}`,
        summary: def.summary,
        goldCost: 0,
        faithCost: 0,
        factionDeltas,
      };
    }),
  };
}

export function applyCampaignPlankChoice(
  ctx: Pick<WorldContext, 'paceYear' | 'tiles' | 'civs' | 'districts' | 'transitLines' | 'events'> &
    Partial<Pick<WorldContext, 'totalTicks'>>,
  civ: Civilization,
  choiceId: string
): boolean {
  if (!(choiceId in CAMPAIGN_PLANK_DEFS)) return false;
  const plankId = choiceId as CampaignPlankId;
  const def = CAMPAIGN_PLANK_DEFS[plankId];
  const py = Math.max(1, Math.floor(Number.isFinite(ctx.paceYear) ? ctx.paceYear : 1));
  const targetPaceYear = Math.ceil((py + 1) / ELECTION_CYCLE_PACE_YEARS) * ELECTION_CYCLE_PACE_YEARS;
  const promise: MayorCampaignPromise = {
    plankId,
    label: def.label,
    summary: def.summary,
    factionId: def.factionId,
    pledgedPaceYear: py,
    targetPaceYear,
    metric: def.metric,
    targetValue: def.targetValue,
    ticksTracked: 0,
    ticksCompliant: 0,
    status: 'active',
  };
  const evalRes = evaluatePromiseProgress(ctx, civ, promise);
  promise.currentValue = evalRes.currentValue;
  civ.mayorPromise = promise;
  civ.lastCampaignPlankPaceYear = py;
  return true;
}

export function buildMandatePerkDilemma(civ: Civilization, paceYear: number): CivicDilemma {
  return {
    id: `mandate_perk:${paceYear}`,
    kind: 'mandate_perk',
    title: `Year ${paceYear} Mandate Charter`,
    description: `${civ.name} secured an electoral mandate! Select the governing perk that defines your administration for this term.`,
    choices: MANDATE_PERK_ORDER.map((perkId) => {
      const def = MANDATE_PERK_DEFS[perkId];
      return {
        id: def.id,
        label: `${def.label} (${def.shortLabel})`,
        summary: def.summary,
        goldCost: 0,
        faithCost: 0,
      };
    }),
  };
}

export function applyMandatePerkChoice(civ: Civilization, perkId: string): boolean {
  if (!(perkId in MANDATE_PERK_DEFS)) return false;
  civ.mayorMandatePerk = perkId as MandatePerkId;
  return true;
}

function computeInlineSpectacleApprovalBonus(
  ctx: Pick<WorldContext, 'events' | 'paceYear'>,
  civ: Pick<Civilization, 'id' | 'spectacleAfterglows'>,
  yearsUntilElection: number
): number {
  return getActiveSpectacleEffects(ctx, civ, yearsUntilElection).mayorApprovalBonus;
}

/**
 * Evaluates Mayor Approval and populates `civ.mayorReport`.
 * Only mutates `civ.mayorApproval` smoothly when `advanceTick` is true.
 */
export function evaluateMayorApproval(
  ctx: Pick<WorldContext, 'paceYear' | 'seaLevelReport' | 'tiles' | 'civs' | 'districts' | 'transitLines' | 'events'> &
    Partial<Pick<WorldContext, 'totalTicks'>>,
  civ: Civilization,
  ownedTiles: readonly Tile[],
  advanceTick: boolean
): MayorReport {
  const happiness = getCachedHappiness(ctx as WorldContext, civ.id);
  const moodScore = happiness ? happiness.score : 65;

  let facSum = 0;
  let facCount = 0;
  if (civ.factions) {
    for (let i = 0; i < FACTION_ORDER.length; i++) {
      const f = civ.factions[FACTION_ORDER[i]];
      if (f && Number.isFinite(f.approval)) {
        facSum += f.approval;
        facCount++;
      }
    }
  }
  const factionAvg = facCount > 0 ? facSum / facCount : 62;

  let hasStatue = false;
  let hasManor = false;
  let broadcastTowers = 0;
  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.buildProgress < 100 || !isMultiTilePrimary(t)) continue;
    if (t.structure === 'mayors_statue') hasStatue = true;
    else if (t.structure === 'mayors_manor') hasManor = true;
    else if (t.structure === 'broadcast_tower') broadcastTowers++;
  }

  let fiscalBonus = civ.gold >= 0 ? 2 : -8;
  if (civ.creditRating === 'AAA' || civ.creditRating === 'AA') fiscalBonus += 2;
  else if (civ.creditRating === 'Junk') fiscalBonus -= 6;

  const deathPenalty = deathcareHappinessPenalty(civ);
  const homelessPenalty = homelessnessHappinessPenalty(civ);
  const monumentBonus = (hasStatue ? 5 : 0) + (hasManor ? 3 : 0) + Math.min(8, broadcastTowers * 4);
  const greenStewardBonus =
    civ.era >= 3 && ctx.seaLevelReport && ctx.seaLevelReport.netCarbonPerTick <= 0 ? 2 : 0;

  const paceYear = Math.max(1, Math.floor(Number.isFinite(ctx.paceYear) ? ctx.paceYear : 1));
  const nextElectionPaceYear = nextElectionYearAfter(paceYear);
  const yearsUntilElection = Math.max(0, nextElectionPaceYear - paceYear);

  const spectacleApprovalBonus = computeInlineSpectacleApprovalBonus(ctx, civ, yearsUntilElection);

  let activePromise = civ.mayorPromise ? { ...civ.mayorPromise } : null;
  let promiseDelta = 0;
  if (activePromise && activePromise.status === 'active') {
    const prog = evaluatePromiseProgress(ctx, civ, activePromise);
    activePromise.currentValue = prog.currentValue;
    if (advanceTick) {
      activePromise.ticksTracked = (activePromise.ticksTracked ?? 0) + 1;
      if (prog.met) activePromise.ticksCompliant = (activePromise.ticksCompliant ?? 0) + 1;
    }
    if (civ.mayorPromise) {
      civ.mayorPromise.currentValue = prog.currentValue;
      civ.mayorPromise.ticksTracked = activePromise.ticksTracked;
      civ.mayorPromise.ticksCompliant = activePromise.ticksCompliant;
    }
    promiseDelta = prog.met ? 3 : -2;
  }

  // Mobilize an opposition challenger 1-2 years pre-election if a promise is off-track or a faction is disgruntled
  if (
    advanceTick &&
    !civ.mayorChallenger &&
    (civ.population ?? 0) >= MAYOR_ELECTION_MIN_POP &&
    yearsUntilElection <= 2
  ) {
    const offTrackPromise =
      activePromise &&
      activePromise.status === 'active' &&
      activePromise.targetPaceYear <= nextElectionPaceYear &&
      ((activePromise.ticksTracked ?? 0) >= 3
        ? (activePromise.ticksCompliant ?? 0) / Math.max(1, activePromise.ticksTracked ?? 1) < 0.55
        : !evaluatePromiseProgress(ctx, civ, activePromise).met);
    if (offTrackPromise && activePromise) {
      civ.mayorChallenger = generateOppositionChallenger(
        2026 + civ.id,
        paceYear,
        activePromise.factionId,
        `Off-track promise: ${activePromise.label}`,
        7
      );
    } else if (civ.factions) {
      let lowestFid: FactionId | null = null;
      let lowestApp = 42;
      for (const fid of FACTION_ORDER) {
        const app = civ.factions[fid]?.approval ?? 62;
        if (app < lowestApp) {
          lowestApp = app;
          lowestFid = fid;
        }
      }
      if (lowestFid) {
        civ.mayorChallenger = generateOppositionChallenger(
          2026 + civ.id,
          paceYear,
          lowestFid,
          `${FACTION_DEFS[lowestFid].name} discontent (${Math.round(lowestApp)}%)`,
          5
        );
      }
    }
  }
  const challengerDrag = civ.mayorChallenger ? Math.round(civ.mayorChallenger.strength * 0.35) : 0;

  const targetApproval = clamp(
    Math.round(
      moodScore * 0.56 +
        factionAvg * 0.36 +
        fiscalBonus +
        monumentBonus +
        greenStewardBonus +
        spectacleApprovalBonus +
        promiseDelta -
        challengerDrag -
        Math.round((deathPenalty + homelessPenalty) * 0.4)
    ),
    5,
    100
  );

  let approval = clamp(
    typeof civ.mayorApproval === 'number' && Number.isFinite(civ.mayorApproval)
      ? Math.round(civ.mayorApproval)
      : 65,
    0,
    100
  );

  if (advanceTick) {
    if (targetApproval > approval) {
      approval = Math.min(targetApproval, approval + Math.max(1, Math.ceil((targetApproval - approval) * 0.25)));
    } else if (targetApproval < approval) {
      approval = Math.max(targetApproval, approval - Math.max(1, Math.ceil((approval - targetApproval) * 0.25)));
    }
    civ.mayorApproval = approval;
  }

  const termStatus = civ.mayorTermStatus ?? 'serving';
  const mandatePerk =
    termStatus === 'mandate'
      ? (civ.mayorMandatePerk && civ.mayorMandatePerk in MANDATE_PERK_DEFS ? civ.mayorMandatePerk : 'tax_dividend')
      : null;
  const electionsWon =
    typeof civ.electionsWon === 'number' && Number.isFinite(civ.electionsWon)
      ? Math.max(0, Math.floor(civ.electionsWon))
      : 0;
  const statueUnlocked = electionsWon >= 1 || approval >= MAYOR_STATUE_UNLOCK_APPROVAL;
  const unlockReason = statueUnlocked
    ? electionsWon >= 1
      ? `Unlocked: ${electionsWon} Election Won`
      : `Unlocked: ${approval}% Mayor Approval (≥ ${MAYOR_STATUE_UNLOCK_APPROVAL}%)`
    : `Reach ${MAYOR_STATUE_UNLOCK_APPROVAL}% Approval (now ${approval}%) or win a Municipal Election.`;

  const perkLabel = mandatePerk ? MANDATE_PERK_DEFS[mandatePerk].shortLabel : '+6% tax';
  const termTag =
    termStatus === 'mandate'
      ? `Mandate ${perkLabel}`
      : termStatus === 'probation'
        ? 'Probation -5% tax'
        : 'Standard term';
  let summary: string;
  if ((civ.population ?? 0) < MAYOR_ELECTION_MIN_POP) {
    summary = `Approval ${approval}% (${termTag}). Elections begin once population reaches ${MAYOR_ELECTION_MIN_POP} (now ${civ.population}).`;
  } else if (yearsUntilElection === 0) {
    summary = `Approval ${approval}% (${termTag}) · Next ballot in Year ${nextElectionPaceYear} (this year).`;
  } else {
    summary = `Approval ${approval}% (${termTag}) · Next ballot in Year ${nextElectionPaceYear} (${yearsUntilElection} yr${yearsUntilElection === 1 ? '' : 's'}).`;
  }
  if (civ.mayorChallenger) {
    summary += ` Challenger ${civ.mayorChallenger.name} (${FACTION_DEFS[civ.mayorChallenger.factionId].shortName}) campaigns on: ${civ.mayorChallenger.grievance}.`;
  }

  const report: MayorReport = {
    approval,
    termStatus,
    electionsWon,
    nextElectionPaceYear,
    yearsUntilElection,
    statueUnlocked,
    unlockReason,
    lastVotePct: civ.lastElectionVotePct,
    activePromise,
    challenger: civ.mayorChallenger ? { ...civ.mayorChallenger } : null,
    mandatePerk,
    promisesKept: civ.promisesKept ?? 0,
    promisesBroken: civ.promisesBroken ?? 0,
    spectacleApprovalBonus,
    summary,
  };
  civ.mayorReport = report;
  return report;
}

/** Runs the periodic election check at the close of a pace year (`recordYearLedger`). */
export function stepMayorElectionAtPaceYear(
  ctx: Pick<
    WorldContext,
    'chosenCivId' | 'getCiv' | 'addChronicle' | 'noteYearEvent' | 'seaLevelReport' | 'paceYear' | 'tiles' | 'civs' | 'districts' | 'transitLines' | 'events'
  > &
    Partial<Pick<WorldContext, 'activeDilemma' | 'resolvedDilemmaIds' | 'totalTicks'>> & {
      worldSeed?: number;
      pendingDilemmas?: CivicDilemma[];
    },
  closingPaceYear: number
): { held: boolean; won: boolean; votePct: number } {
  if (closingPaceYear <= 0 || closingPaceYear % ELECTION_CYCLE_PACE_YEARS !== 0) {
    return { held: false, won: false, votePct: 0 };
  }
  const civ = ctx.getCiv(ctx.chosenCivId);
  if (!civ || !civ.isAlive || (civ.population ?? 0) < MAYOR_ELECTION_MIN_POP) {
    return { held: false, won: false, votePct: 0 };
  }
  if ((civ.lastElectionPaceYear ?? 0) >= closingPaceYear) {
    return { held: false, won: false, votePct: 0 };
  }

  let promiseBonus = 0;
  const promise = civ.mayorPromise;
  if (promise && promise.status === 'active' && promise.targetPaceYear <= closingPaceYear) {
    const evalRes = evaluatePromiseProgress(ctx, civ, promise);
    promise.currentValue = evalRes.currentValue;
    const tracked = promise.ticksTracked ?? 0;
    const compliant = promise.ticksCompliant ?? 0;
    const sustainedMet =
      tracked >= 4 ? evalRes.met && compliant / tracked >= 0.6 : evalRes.met;
    if (sustainedMet) {
      promise.status = 'kept';
      civ.promisesKept = (civ.promisesKept ?? 0) + 1;
      promiseBonus = 7;
      applyFactionDeltas(civ, { [promise.factionId]: 8 }, 1, `Promise kept: ${promise.label}`);
      if (civ.mayorChallenger?.factionId === promise.factionId) {
        civ.mayorChallenger = null;
      }
      ctx.addChronicle(
        `📜 Term Promise Kept: "${promise.label}" honored! Coalition loyalty surges.`,
        'good',
        civ.capital ?? undefined
      );
    } else {
      promise.status = 'broken';
      civ.promisesBroken = (civ.promisesBroken ?? 0) + 1;
      promiseBonus = -9;
      applyFactionDeltas(civ, { [promise.factionId]: -10 }, 1, `Promise broken: ${promise.label}`);
      civ.mayorChallenger = generateOppositionChallenger(
        ctx.worldSeed ?? 2026,
        closingPaceYear,
        promise.factionId,
        `Broken promise: ${promise.label}`,
        10
      );
      ctx.addChronicle(
        `⚠️ Term Promise Broken: "${promise.label}" missed! Opposition challenger ${civ.mayorChallenger.name} (${civ.mayorChallenger.title}) enters the race.`,
        'warn',
        civ.capital ?? undefined
      );
    }
  }

  // Unhappy factions can also field a challenger even without a broken promise
  if (!civ.mayorChallenger && civ.factions) {
    let lowestFid: FactionId | null = null;
    let lowestApp = 42;
    for (const fid of FACTION_ORDER) {
      const app = civ.factions[fid]?.approval ?? 62;
      if (app < lowestApp) {
        lowestApp = app;
        lowestFid = fid;
      }
    }
    if (lowestFid) {
      civ.mayorChallenger = generateOppositionChallenger(
        ctx.worldSeed ?? 2026,
        closingPaceYear,
        lowestFid,
        `${FACTION_DEFS[lowestFid].name} discontent (${Math.round(lowestApp)}%)`,
        5
      );
    }
  }

  const rawApproval =
    typeof civ.mayorApproval === 'number' && Number.isFinite(civ.mayorApproval)
      ? civ.mayorApproval
      : 65;
  const approval = clamp(Math.round(rawApproval), 0, 100);
  const challengerPenalty = civ.mayorChallenger ? civ.mayorChallenger.strength : 0;
  const spectacleBonus = computeInlineSpectacleApprovalBonus(ctx, civ, 0);
  const broadcastReachBonus = Math.min(12, countCivStructureCached(ctx, civ.id, 'broadcast_tower', 100) * 6);
  const votePct = clamp(
    approval +
      (civ.mayorTermStatus === 'mandate' ? 3 : 0) +
      promiseBonus +
      Math.round(spectacleBonus * 0.4) +
      broadcastReachBonus -
      challengerPenalty,
    5,
    98
  );
  const won = votePct >= 50;
  civ.lastElectionPaceYear = closingPaceYear;
  civ.lastElectionVotePct = votePct;

  if (won) {
    const prevWins =
      typeof civ.electionsWon === 'number' && Number.isFinite(civ.electionsWon)
        ? Math.max(0, Math.floor(civ.electionsWon))
        : 0;
    civ.electionsWon = prevWins + 1;
    civ.mayorTermStatus = 'mandate';
    if (!civ.mayorMandatePerk || !(civ.mayorMandatePerk in MANDATE_PERK_DEFS)) {
      civ.mayorMandatePerk = 'tax_dividend';
    }
    civ.mayorChallenger = null;
    const unlockNote =
      prevWins === 0 ? " Mayor's Statue reward unlocked in Civic -> Landmarks!" : '';
    const perkName = MANDATE_PERK_DEFS[civ.mayorMandatePerk].label;
    ctx.addChronicle(
      `🗳️ Election Victory! ${civ.name} won ${votePct}% of ballots (Term #${civ.electionsWon} Mandate: ${perkName}).${unlockNote}`,
      'good',
      civ.capital ?? undefined
    );
    ctx.noteYearEvent?.('council', `Election won (${votePct}%)`);

    if (
      Array.isArray(ctx.pendingDilemmas) &&
      !ctx.resolvedDilemmaIds?.includes(`mandate_perk:${closingPaceYear}`) &&
      !ctx.pendingDilemmas.some((d) => d.id === `mandate_perk:${closingPaceYear}`)
    ) {
      const perkDilemma = buildMandatePerkDilemma(civ, closingPaceYear);
      ctx.pendingDilemmas.push(perkDilemma);
      if (!ctx.activeDilemma) {
        (ctx as WorldContext).activeDilemma = ctx.pendingDilemmas[0] ?? null;
      }
    }
    civ.mayorMandatePerkLockedUntilYear = 0;
  } else {
    civ.mayorTermStatus = 'probation';
    ctx.addChronicle(
      `🗳️ Election Setback (${votePct}% support): Council places administration on Probation (-5% tax yield). Broker a Faction-Concession Confidence Vote in City Hall.`,
      'warn',
      civ.capital ?? undefined
    );
    ctx.noteYearEvent?.('council', `Election probation (${votePct}%)`);
  }

  evaluateMayorApproval(ctx, civ, [], false);
  return { held: true, won, votePct };
}

/**
 * Resolves a coalition Confidence Vote during Probation.
 * Passing `concessionFactionId` brokers a concrete faction concession to assemble a council majority
 * without charging a flat gold fee; omitting it checks existing coalition + approval standing directly.
 */
export function executeConfidenceVoteWithConcession(
  ctx: Pick<
    WorldContext,
    'paceYear' | 'seaLevelReport' | 'tiles' | 'civs' | 'districts' | 'transitLines' | 'events' | 'addChronicle'
  > & Partial<Pick<WorldContext, 'totalTicks'>>,
  civ: Civilization,
  concessionFactionId?: FactionId
): { ok: boolean; votePct: number; won: boolean; message: string } {
  if (civ.mayorTermStatus !== 'probation') {
    return {
      ok: false,
      votePct: 0,
      won: false,
      message: 'Confidence Votes can only be called while the administration is on Probation.',
    };
  }
  if ((civ.confidenceVoteCooldown ?? 0) > 0) {
    return {
      ok: false,
      votePct: 0,
      won: false,
      message: `Confidence Vote is on cooldown (${civ.confidenceVoteCooldown} ticks remaining).`,
    };
  }
  civ.confidenceVoteCooldown = 8;

  let coalitionBoost = 0;
  let partnerLabel = '';
  const def =
    concessionFactionId && concessionFactionId in CONFIDENCE_CONCESSION_DEFS
      ? CONFIDENCE_CONCESSION_DEFS[concessionFactionId]
      : null;
  if (def) {
    const partnerApp = civ.factions?.[def.factionId]?.approval ?? 62;
    coalitionBoost = partnerApp >= 70 ? 12 : partnerApp >= 55 ? 8 : 4;
    partnerLabel = ` with ${FACTION_DEFS[def.factionId].name} backing`;
  }

  const preReport = evaluateMayorApproval(ctx, civ, [], false);
  let preFactionsAt50 = 0;
  if (civ.factions) {
    for (const fid of FACTION_ORDER) {
      if ((civ.factions[fid]?.approval ?? 0) >= 50) preFactionsAt50++;
    }
  }
  const challengerDrag = civ.mayorChallenger ? Math.round(civ.mayorChallenger.strength * 0.4) : 0;
  const coalitionStandingBonus = def ? coalitionBoost : preFactionsAt50 >= 2 ? 0 : -10;
  const votePct = clamp(Math.round(preReport.approval + coalitionStandingBonus - challengerDrag), 5, 98);
  const won = votePct >= 50 && (Boolean(def) || preFactionsAt50 >= 2 || preReport.approval >= 60);
  civ.lastElectionVotePct = votePct;

  if (won) {
    if (def) {
      if (def.factionId === 'merchants') {
        const effTax = civ.taxPolicy
          ? Math.round((civ.taxPolicy.residentialTaxPct + civ.taxPolicy.commercialTaxPct + civ.taxPolicy.industrialTaxPct) / 3)
          : Math.round(civ.taxRate ?? 9);
        const newRate = Math.max(5, effTax - 2);
        civ.taxRate = newRate;
        if (civ.taxPolicy) {
          civ.taxPolicy = {
            ...civ.taxPolicy,
            residentialTaxPct: Math.min(newRate, Math.max(5, civ.taxPolicy.residentialTaxPct - 2)),
            commercialTaxPct: Math.min(newRate, Math.max(5, civ.taxPolicy.commercialTaxPct - 2)),
            industrialTaxPct: Math.min(newRate, Math.max(5, civ.taxPolicy.industrialTaxPct - 2)),
          };
        }
        civ.concessionTaxCap = { maxRate: newRate, remainingTicks: 12 };
      } else if (def.factionId === 'ecologists') {
        if (!civ.ordinances) {
          civ.ordinances = { ...createDefaultOrdinances(), clean_air: true };
        } else {
          civ.ordinances.clean_air = true;
        }
        civ.concessionCleanAirLockTicks = 12;
      }
      upsertCharterBuff(civ, def.buff);
      applyFactionDeltas(civ, def.factionDeltas, 1, def.label);
    }
    const prevWins = Number.isFinite(civ.electionsWon) ? Math.max(0, Math.floor(civ.electionsWon!)) : 0;
    civ.electionsWon = Math.max(1, prevWins + 1);
    civ.mayorTermStatus = 'mandate';
    if (!civ.mayorMandatePerk || !(civ.mayorMandatePerk in MANDATE_PERK_DEFS)) {
      civ.mayorMandatePerk = 'tax_dividend';
    }
    civ.mayorChallenger = null;
    const perkName = MANDATE_PERK_DEFS[civ.mayorMandatePerk].label;
    const msg = `🗳️ Confidence Vote passed${partnerLabel} (${votePct}%)! Mandate restored (${perkName}).`;
    ctx.addChronicle(msg, 'good', civ.capital ?? undefined);
    evaluateMayorApproval(ctx, civ, [], false);
    return { ok: true, votePct, won: true, message: msg };
  }

  civ.mayorTermStatus = 'probation';
  const msg = `🗳️ Confidence Vote fell short (${votePct}%). Wait out cooldown (8t) and raise faction approval before retrying.`;
  ctx.addChronicle(msg, 'warn', civ.capital ?? undefined);
  evaluateMayorApproval(ctx, civ, [], false);
  return { ok: true, votePct, won: false, message: msg };
}
