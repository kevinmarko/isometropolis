/**
 * The on-screen "milestone reached" banner (#milestone-banner in index.html). It drains `milestoneNotices`, keeps its
 * own clock while something is queued (so it also works while the game is paused), and waits out dialogs and photo
 * mode. What it says and for how long is decided by MilestoneBannerQueue (milestonesView.ts).
 */
import { MILESTONES } from '../sim/milestones.ts';
import type { MilestoneNotice } from '../types.ts';
import { MilestoneBannerQueue, type MilestoneCard } from './milestonesView.ts';

const PUMP_MS = 250;

export class MilestoneBanner {
  private readonly queue = new MilestoneBannerQueue(MILESTONES);
  private readonly announce: (message: string) => void;
  /** The array last drained: loading another city replaces it, which drops what was queued for the old one. */
  private source: MilestoneNotice[] | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastPump = 0;
  private hovered = false;
  private wired: HTMLElement | null = null;

  constructor(announce: (message: string) => void) {
    this.announce = announce;
  }

  public receive(notices: MilestoneNotice[] | undefined): void {
    if (!notices) return;
    if (notices !== this.source) {
      if (this.source) {
        this.queue.clear();
        this.render(null);
      }
      this.source = notices;
    }
    if (notices.length === 0) return;
    this.queue.push(notices.splice(0));
    this.pump();
  }

  private element(): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    const el = document.getElementById('milestone-banner');
    if (el && el !== this.wired && typeof el.addEventListener === 'function') {
      this.wired = el;
      el.addEventListener('pointerenter', () => (this.hovered = true));
      el.addEventListener('pointerleave', () => (this.hovered = false));
      el.addEventListener('click', (e) => {
        const button = (e.target as HTMLElement).closest?.('button');
        if (!button) return;
        const opensCityHall = button.hasAttribute('commandfor');
        // So closing City Hall returns focus to the map, not to a button that is about to disappear.
        if (opensCityHall) document.getElementById('viewport-heading')?.focus();
        // Deferred: the City Hall button's own `command` has to run while it is still shown.
        setTimeout(() => {
          this.dismiss();
          if (opensCityHall) document.getElementById('city-milestones-section')?.scrollIntoView({ block: 'nearest' });
        }, 0);
      });
    }
    return el;
  }

  private dismiss(): void {
    const el = this.element();
    const hadFocus = Boolean(el?.contains?.(document.activeElement));
    this.queue.dismiss();
    this.hovered = false;
    this.render(null);
    // Focus must not fall off the page when the button under it disappears (an open dialog keeps its own focus).
    if (hadFocus && !document.querySelector('dialog[open]')) document.getElementById('viewport-heading')?.focus();
    this.pump();
  }

  private pump(): void {
    const el = this.element();
    if (!el) return;
    const now = Date.now();
    // Capped so a stalled or hidden tab cannot use up a banner nobody saw.
    const elapsed = Math.min(2 * PUMP_MS, now - this.lastPump);
    this.lastPump = now;
    const blocked =
      Boolean(document.hidden) ||
      Boolean(document.body?.classList?.contains('photo-mode')) ||
      Boolean(document.querySelector?.('dialog[open]'));
    const held = this.hovered || Boolean(el.contains?.(document.activeElement));
    const { card, isNew } = this.queue.step(elapsed, { blocked, held });
    this.render(card);
    if (card && isNew) this.announce(`${card.heading}. ${card.lines.join('. ')}`);

    if (this.queue.idle) {
      if (this.timer !== null) clearInterval(this.timer);
      this.timer = null;
    } else if (this.timer === null) {
      this.timer = setInterval(() => this.pump(), PUMP_MS);
    }
  }

  private render(card: MilestoneCard | null): void {
    const el = this.element();
    if (!el) return;
    if (!card) {
      el.hidden = true;
      if (typeof el.removeAttribute === 'function') el.removeAttribute('data-faith-overflow');
      this.hovered = false;
      return;
    }
    const heading = document.getElementById('milestone-banner-heading');
    const lines = document.getElementById('milestone-banner-lines');
    const body = card.lines.join('\n');
    if (heading && heading.textContent !== card.heading) heading.textContent = card.heading;
    if (lines && lines.textContent !== body) lines.textContent = body;
    if (card.faithOverflow) {
      if (typeof el.setAttribute === 'function') el.setAttribute('data-faith-overflow', 'true');
    } else if (typeof el.removeAttribute === 'function') {
      el.removeAttribute('data-faith-overflow');
    }
    el.hidden = false;
  }
}
