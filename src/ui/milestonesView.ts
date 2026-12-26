/**
 * City milestones, the words and the timing only (no DOM, so it is testable): the City Hall list and the queue behind
 * the "milestone reached" banner. The DOM side of the banner is milestoneBanner.ts.
 */
import {
  FAITH_MILESTONE_BONUS_PER_EARNED,
  getMilestoneNoticeFaithInfo,
  type MilestoneDef,
  type MilestoneProgress,
} from '../sim/milestones.ts';
import type { MilestoneNotice } from '../types.ts';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const num = (n: number): string => n.toLocaleString('en-US');

/** "+50 Gold, +10 Faith"; empty when there is nothing to pay. */
export function formatReward(reward: MilestoneDef['reward']): string {
  const parts: string[] = [];
  if (reward.gold) parts.push(`+${num(reward.gold)} Gold`);
  if (reward.faith) parts.push(`+${num(reward.faith)} Faith`);
  if (reward.lore) parts.push(`+${num(reward.lore)} Lore`);
  return parts.join(', ');
}

export interface MilestoneCard {
  heading: string;
  lines: string[];
  faithOverflow?: boolean;
}

/** How long a banner stays when nobody is pointing at it. */
export const MILESTONE_BANNER_MS = 10_000;
/** Milestones named on one banner before the rest are only counted. */
const NAMED_PER_CARD = 3;

/**
 * One banner at a time. Whatever piles up while one is showing (or while something covers the map) is merged into the
 * next, so several milestones never stack into a wall and none is silently dropped.
 */
export class MilestoneBannerQueue {
  private earned: string[] = [];
  private backfilled = 0;
  private pendingOverflowFaith = 0;
  private pendingNewMaxFaith = 0;
  private card: MilestoneCard | null = null;
  private shownMs = 0;
  private readonly defs: readonly MilestoneDef[];

  constructor(defs: readonly MilestoneDef[]) {
    this.defs = defs;
  }

  public push(notices: readonly MilestoneNotice[]): void {
    for (const n of notices) {
      if (n.backfill) {
        this.backfilled += n.ids.length;
      } else {
        this.earned.push(...n.ids.filter((id) => this.defs.some((d) => d.id === id)));
        const faithInfo = getMilestoneNoticeFaithInfo(n);
        if (faithInfo && faithInfo.overflowGranted > 0) {
          this.pendingOverflowFaith += Math.round(faithInfo.overflowGranted);
          this.pendingNewMaxFaith = Math.max(this.pendingNewMaxFaith, Math.round(faithInfo.newMaxFaith));
        }
      }
    }
  }

  /** Nothing showing and nothing waiting. */
  public get idle(): boolean {
    return !this.card && this.backfilled === 0 && this.earned.length === 0;
  }

  /**
   * `elapsedMs` since the last step. `blocked`: the banner cannot be seen (dialog, photo mode), so it neither appears
   * nor ages. `held`: the player is pointing at it or has focus in it, so it does not age.
   */
  public step(elapsedMs: number, opts: { blocked: boolean; held: boolean }): { card: MilestoneCard | null; isNew: boolean } {
    if (this.card && !opts.blocked && !opts.held) {
      this.shownMs += elapsedMs;
      if (this.shownMs >= MILESTONE_BANNER_MS) this.card = null;
    }
    if (this.card || opts.blocked) return { card: this.card, isNew: false };
    this.card = this.takeNext();
    this.shownMs = 0;
    return { card: this.card, isNew: this.card !== null };
  }

  public dismiss(): void {
    this.card = null;
  }

  public clear(): void {
    this.card = null;
    this.earned = [];
    this.backfilled = 0;
    this.pendingOverflowFaith = 0;
    this.pendingNewMaxFaith = 0;
  }

  private takeNext(): MilestoneCard | null {
    if (this.backfilled > 0) {
      const n = this.backfilled;
      this.backfilled = 0;
      return {
        heading: 'City milestones',
        lines: [`Your city already meets ${n} ${n === 1 ? 'milestone' : 'milestones'}. See City Hall.`],
      };
    }
    const defs = this.earned.splice(0).map((id) => this.defs.find((d) => d.id === id)!);
    const overflowFaith = this.pendingOverflowFaith;
    const newMaxFaith = this.pendingNewMaxFaith;
    this.pendingOverflowFaith = 0;
    this.pendingNewMaxFaith = 0;
    if (defs.length === 0) return null;
    if (defs.length === 1) {
      const reward = formatReward(defs[0].reward);
      const lines = reward ? [`Reward: ${reward}`] : [];
      if (overflowFaith > 0) {
        lines.push(`Preserved +${num(overflowFaith)} overflow Faith (cap ${num(newMaxFaith)})`);
        return { heading: `Milestone reached: ${defs[0].title}`, lines, faithOverflow: true };
      }
      return { heading: `Milestone reached: ${defs[0].title}`, lines };
    }
    const lines = defs.slice(0, NAMED_PER_CARD).map((d) => {
      const reward = formatReward(d.reward);
      return reward ? `${d.title}: ${reward}` : d.title;
    });
    const rest = defs.length - lines.length;
    if (rest > 0) lines.push(`and ${rest} more in City Hall`);
    if (overflowFaith > 0) {
      lines.push(`Preserved +${num(overflowFaith)} overflow Faith (cap ${num(newMaxFaith)})`);
      return { heading: `${defs.length} milestones reached`, lines, faithOverflow: true };
    }
    return { heading: `${defs.length} milestones reached`, lines };
  }
}

/** Open milestones shown before the rest are folded away. */
const OPEN_SHOWN = 3;

const ratio = (p: MilestoneProgress): number => (p.need > 0 ? Math.min(1, p.have / p.need) : 0);

function openCardHtml(p: MilestoneProgress): string {
  const have = Math.max(0, Math.min(p.need, Math.floor(p.have)));
  const reward = formatReward(p.def.reward);
  return `<li class="milestone-card" data-milestone-open="${esc(p.def.id)}">
    <div class="milestone-card-head"><strong>${esc(p.def.title)}</strong><span class="milestone-count">${num(have)} / ${num(p.need)}</span></div>
    <progress class="milestone-bar" max="${p.need}" value="${have}" aria-label="${esc(p.def.title)} progress">${num(have)} of ${num(p.need)}</progress>
    <p class="milestone-goal">${esc(p.def.goal)}</p>
    ${reward ? `<p class="milestone-reward">Reward: ${reward}</p>` : ''}
  </li>`;
}

/**
 * Body of the City Hall "City Milestones" section; empty when there is nothing to list. `moreOpen` keeps the folded
 * list open across re-renders.
 */
export function renderMilestonesSection(progress: readonly MilestoneProgress[], moreOpen: boolean): string {
  if (progress.length === 0) return '';
  const earned = progress.filter((p) => p.earnedYear !== undefined);
  const open = progress.filter((p) => p.earnedYear === undefined).sort((a, b) => ratio(b) - ratio(a));
  const next = open.slice(0, OPEN_SHOWN);
  const more = open.slice(OPEN_SHOWN);
  const grid = (list: MilestoneProgress[]): string =>
    `<ul class="milestone-grid" role="list">${list.map(openCardHtml).join('')}</ul>`;
  const chips = earned
    .map(
      (p) =>
        `<li class="milestone-chip" data-milestone-earned="${esc(p.def.id)}">✓ ${esc(p.def.title)} <span class="milestone-year">Year ${Math.floor(p.earnedYear!)}</span></li>`
    )
    .join('');
  const faithCapBonus = earned.length * FAITH_MILESTONE_BONUS_PER_EARNED;
  return `<div class="slider-header">
      <h3>City Milestones</h3>
      <span class="tax-output">${earned.length} of ${progress.length} earned</span>
    </div>
    <p class="city-subhint">Each earned milestone raises your Faith cap by +${FAITH_MILESTONE_BONUS_PER_EARNED} (+${num(faithCapBonus)} earned so far); Faith rewards overflow cleanly above cap.</p>
    ${chips ? `<ul class="milestone-earned" role="list" aria-label="Earned milestones">${chips}</ul>` : ''}
    ${next.length > 0 ? grid(next) : '<p class="city-subhint">Every milestone is earned.</p>'}
    ${
      more.length > 0
        ? `<details class="milestone-more"${moreOpen ? ' open' : ''}><summary>${more.length} more to work toward</summary>${grid(more)}</details>`
        : ''
    }`;
}
