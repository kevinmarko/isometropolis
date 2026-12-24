/**
 * How elections speak up: the one-off toast messages (main.ts shows them) and the Mayor card's waiting questions and
 * last-ballot line (modals.ts). No dialog is ever opened from here; the player opens one with the card's button.
 */
import { ballotVotePct, pledgeHeldForTerm, pledgeStanding, pledgeValueText, type PledgeStanding } from '../sim/mayor.ts';
import type { CivicDilemma, Civilization, ElectionBreakdown, MayorCampaignPromise, WorldContext } from '../types.ts';
import { esc } from './problemsView.ts';

type NoticeWorld = Pick<WorldContext, 'chosenCivId' | 'getCiv' | 'pendingDilemmas'>;

/** Remembers what the player has been told about the world on screen, so each thing is announced once. */
export function createElectionNotices(world: NoticeWorld): {
  reset(world: NoticeWorld): void;
  next(world: NoticeWorld): string | null;
} {
  let pledgeId: string | undefined;
  let ballotYear = 0;
  const pledgeOf = (w: NoticeWorld): CivicDilemma | undefined => w.pendingDilemmas?.find((d) => d.kind === 'campaign_plank');
  const ballotOf = (w: NoticeWorld): ElectionBreakdown | undefined => w.getCiv(w.chosenCivId)?.lastElectionBreakdown;
  const reset = (w: NoticeWorld): void => {
    // A city just loaded has already had its say.
    pledgeId = pledgeOf(w)?.id;
    ballotYear = ballotOf(w)?.paceYear ?? 0;
  };
  reset(world);
  return {
    reset,
    next(w) {
      const said: string[] = [];
      const ballot = ballotOf(w);
      if (ballot && ballot.paceYear !== ballotYear) {
        ballotYear = ballot.paceYear;
        const pct = ballotVotePct(ballot.total);
        if (pct >= 50) {
          const perkWaits = w.pendingDilemmas?.some((d) => d.kind === 'mandate_perk');
          said.push(
            `🗳️ You won the Year ${ballot.paceYear} ballot with ${pct}%.${perkWaits ? ' Pick your mandate perk in City Hall.' : ''}`
          );
        } else {
          said.push(
            `🗳️ You lost the Year ${ballot.paceYear} ballot with ${pct}%. Taxes bring in 5% less until you win a confidence vote in City Hall.`
          );
        }
      }
      const pledge = pledgeOf(w);
      if (pledge && pledge.id !== pledgeId) {
        pledgeId = pledge.id;
        said.push('🗳️ Voters want a campaign pledge: choose one in City Hall, under Civic & Social.');
      }
      return said.length > 0 ? said.join(' ') : null;
    },
  };
}

const PLEDGE_STANDING_LOOK: Readonly<Record<PledgeStanding, readonly [string, string]>> = {
  on_track: ['On Track', '#4ade80'],
  at_risk: ['At Risk', '#fbbf24'],
  not_met: ['Not met yet', '#fbbf24'],
  out_of_reach: ['Out of reach', '#f87171'],
};

/** The Mayor card's pledge line: where it stands, what it asks, and when it is judged. */
export function pledgeLineHtml(clock: Parameters<typeof pledgeStanding>[0], p: MayorCampaignPromise): string {
  const [status, colour] =
    p.status === 'active'
      ? PLEDGE_STANDING_LOOK[pledgeStanding(clock, p)]
      : [p.status === 'kept' ? 'Kept' : 'Broken', p.status === 'broken' ? '#f87171' : '#4ade80'];
  const heldForTerm = pledgeHeldForTerm(p.metric);
  const tracked = p.ticksTracked ?? 0;
  const sustained =
    heldForTerm && tracked > 0
      ? ` · Sustained: <strong>${Math.round(((p.ticksCompliant ?? 0) / tracked) * 100)}%</strong> (need ≥60%)`
      : '';
  const now = p.currentValue === undefined ? '?' : pledgeValueText(p.currentValue);
  const when = heldForTerm ? 'for most of the term' : 'by the next ballot';
  return `<div class="city-subhint">📜 Term Promise (<strong style="color:${colour}">${status}</strong>): <strong>${esc(p.label)}</strong> · Current: <strong>${now}</strong> / Target: ${p.metric.startsWith('max_') ? '≤' : '≥'} ${p.targetValue} ${when} (due Yr ${p.targetPaceYear})${sustained}</div>`;
}

/** "Last ballot (Year 4): 49% = approval 54, challenger -5". Parts worth nothing are left out. */
export function formatBallot(b: ElectionBreakdown): string {
  const parts = [`approval ${b.approval}`];
  const add = (label: string, v: number): void => {
    if (v !== 0) parts.push(`${label} ${v > 0 ? '+' : ''}${v}`);
  };
  add('in office', b.incumbent);
  add('pledge', b.promise);
  add('spectacle', b.spectacle);
  add('broadcasts', b.broadcast);
  add('challenger', b.challenger);
  const pct = ballotVotePct(b.total);
  const limit = pct < b.total ? ` (no ballot goes above ${pct}%)` : pct > b.total ? ` (no ballot goes below ${pct}%)` : '';
  return `Last ballot (Year ${b.paceYear}): ${pct}% = ${parts.join(', ')}${limit}`;
}

/** The Mayor card's extra lines: a button for each election question waiting, then how the last ballot went. */
export function mayorElectionCardHtml(
  civ: Pick<Civilization, 'lastElectionBreakdown'>,
  pending: readonly CivicDilemma[]
): string {
  const buttons = pending
    .filter((d) => d.kind === 'campaign_plank' || d.kind === 'mandate_perk')
    .map(
      (d) =>
        `<button type="button" class="primary-btn" data-mayor-action="open-dilemma" data-mayor-dilemma="${esc(d.id)}">${
          d.kind === 'campaign_plank' ? '🗳️ Choose your campaign pledge' : '🏛️ Pick your mandate perk'
        }</button>`
    )
    .join('');
  const ballot = civ.lastElectionBreakdown;
  return (
    (buttons ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;">${buttons}</div>` : '') +
    (ballot ? `<div class="city-subhint">${esc(formatBallot(ballot))}</div>` : '')
  );
}
