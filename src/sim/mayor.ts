/**
 * Mayor Approval, Municipal Elections & Reward Building (`mayors_statue`) simulation.
 *
 * Approval (0..100) synthesizes citizen mood, faction standing, fiscal health, social-service pressure
 * (deathcare & homelessness), civic monuments (`mayors_statue`, `mayors_manor`), and clean-climate stewardship.
 * Every 4 pace years, cities at >= MAYOR_ELECTION_MIN_POP hold a public election: winning grants a Mandate (+6% tax
 * revenue and unlocks `mayors_statue`), while losing puts the administration in Probation (-5% tax revenue, never
 * game-over) until recovering in the next election or winning a paid Confidence Vote in City Hall.
 */
import type { Civilization, MayorReport, Tile, WorldContext } from '../types.ts';
import { isMultiTilePrimary } from './constants.ts';
import { deathcareHappinessPenalty } from './deathcare.ts';
import { FACTION_ORDER } from './factions.ts';
import { getCachedHappiness } from './happiness.ts';
import { homelessnessHappinessPenalty } from './homelessness.ts';

export const ELECTION_CYCLE_PACE_YEARS = 4;
export const MAYOR_ELECTION_MIN_POP = 60;
export const MAYOR_STATUE_UNLOCK_APPROVAL = 75;
export const CONFIDENCE_VOTE_COST_GOLD = 50;

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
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
  civ: Pick<Civilization, 'mayorTermStatus'> | undefined
): number {
  if (!civ) return 1.0;
  if (civ.mayorTermStatus === 'mandate') return 1.06;
  if (civ.mayorTermStatus === 'probation') return 0.95;
  return 1.0;
}

function nextElectionYearAfter(paceYear: number): number {
  const py = Math.max(1, Math.floor(Number.isFinite(paceYear) ? paceYear : 1));
  return Math.ceil(py / ELECTION_CYCLE_PACE_YEARS) * ELECTION_CYCLE_PACE_YEARS;
}

/**
 * Evaluates Mayor Approval and populates `civ.mayorReport`.
 * Only mutates `civ.mayorApproval` smoothly when `advanceTick` is true.
 */
export function evaluateMayorApproval(
  ctx: Pick<WorldContext, 'paceYear' | 'seaLevelReport' | 'tiles' | 'civs' | 'districts' | 'transitLines' | 'events'>,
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
  for (let i = 0; i < ownedTiles.length; i++) {
    const t = ownedTiles[i];
    if (t.buildProgress < 100 || !isMultiTilePrimary(t)) continue;
    if (t.structure === 'mayors_statue') hasStatue = true;
    else if (t.structure === 'mayors_manor') hasManor = true;
  }

  let fiscalBonus = civ.gold >= 0 ? 2 : -8;
  if (civ.creditRating === 'AAA' || civ.creditRating === 'AA') fiscalBonus += 2;
  else if (civ.creditRating === 'Junk') fiscalBonus -= 6;

  const deathPenalty = deathcareHappinessPenalty(civ);
  const homelessPenalty = homelessnessHappinessPenalty(civ);
  const monumentBonus = (hasStatue ? 5 : 0) + (hasManor ? 3 : 0);
  const greenStewardBonus =
    civ.era >= 3 && ctx.seaLevelReport && ctx.seaLevelReport.netCarbonPerTick <= 0 ? 2 : 0;

  const targetApproval = clamp(
    Math.round(
      moodScore * 0.56 +
        factionAvg * 0.36 +
        fiscalBonus +
        monumentBonus +
        greenStewardBonus -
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
  const electionsWon =
    typeof civ.electionsWon === 'number' && Number.isFinite(civ.electionsWon)
      ? Math.max(0, Math.floor(civ.electionsWon))
      : 0;
  const paceYear = Math.max(1, Math.floor(Number.isFinite(ctx.paceYear) ? ctx.paceYear : 1));
  const nextElectionPaceYear = nextElectionYearAfter(paceYear);
  const yearsUntilElection = Math.max(0, nextElectionPaceYear - paceYear);
  const statueUnlocked = electionsWon >= 1 || approval >= MAYOR_STATUE_UNLOCK_APPROVAL;
  const unlockReason = statueUnlocked
    ? electionsWon >= 1
      ? `Unlocked: ${electionsWon} Election Won`
      : `Unlocked: ${approval}% Mayor Approval (≥ ${MAYOR_STATUE_UNLOCK_APPROVAL}%)`
    : `Reach ${MAYOR_STATUE_UNLOCK_APPROVAL}% Approval (now ${approval}%) or win a Municipal Election.`;

  const termTag =
    termStatus === 'mandate'
      ? 'Mandate +6% tax'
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

  const report: MayorReport = {
    approval,
    termStatus,
    electionsWon,
    nextElectionPaceYear,
    yearsUntilElection,
    statueUnlocked,
    unlockReason,
    lastVotePct: civ.lastElectionVotePct,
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
  >,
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

  const rawApproval =
    typeof civ.mayorApproval === 'number' && Number.isFinite(civ.mayorApproval)
      ? civ.mayorApproval
      : 65;
  const approval = clamp(Math.round(rawApproval), 0, 100);
  const votePct = clamp(approval + (civ.mayorTermStatus === 'mandate' ? 3 : 0), 5, 98);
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
    const unlockNote =
      prevWins === 0 ? " Mayor's Statue reward unlocked in Civic -> Landmarks!" : '';
    ctx.addChronicle(
      `🗳️ Election Victory! ${civ.name} won ${votePct}% of ballots (Term #${civ.electionsWon} Mandate: +6% tax yield).${unlockNote}`,
      'good',
      civ.capital ?? undefined
    );
    ctx.noteYearEvent?.('council', `Election won (${votePct}%)`);
  } else {
    civ.mayorTermStatus = 'probation';
    ctx.addChronicle(
      `🗳️ Election Setback (${votePct}% support): Council places administration on Probation (-5% tax yield). Boost citizen mood or call a Confidence Vote in City Hall.`,
      'warn',
      civ.capital ?? undefined
    );
    ctx.noteYearEvent?.('council', `Election probation (${votePct}%)`);
  }

  evaluateMayorApproval(ctx, civ, [], false);
  return { held: true, won, votePct };
}
