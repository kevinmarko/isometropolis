/**
 * The banner's DOM side against a tiny fake document. Uses "already met" notices, which need no milestone list.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MilestoneBanner } from '../ui/milestoneBanner.ts';
import { MILESTONE_BANNER_MS } from '../ui/milestonesView.ts';
import type { MilestoneNotice } from '../types.ts';

function fakeElement() {
  return { hidden: true, textContent: '', addEventListener: () => {}, contains: () => false };
}

describe('MilestoneBanner', () => {
  let banner: ReturnType<typeof fakeElement>;
  let lines: ReturnType<typeof fakeElement>;
  let dialogOpen: boolean;
  let heard: string[];
  let ui: MilestoneBanner;
  const notice = (n: number): MilestoneNotice => ({ civId: 1, ids: Array.from({ length: n }, (_, i) => `m${i}`), backfill: true });

  beforeEach(() => {
    vi.useFakeTimers();
    banner = fakeElement();
    lines = fakeElement();
    const heading = fakeElement();
    dialogOpen = false;
    heard = [];
    const byId: Record<string, unknown> = {
      'milestone-banner': banner,
      'milestone-banner-heading': heading,
      'milestone-banner-lines': lines,
    };
    vi.stubGlobal('document', {
      getElementById: (id: string) => byId[id] ?? null,
      querySelector: () => (dialogOpen ? {} : null),
      body: { classList: { contains: () => false } },
      activeElement: null,
      hidden: false,
    });
    ui = new MilestoneBanner((m) => heard.push(m));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('empties the notices, shows and announces once, then goes away by itself', () => {
    const notices = [notice(2)];
    ui.receive(notices);
    expect(notices).toEqual([]);
    expect(banner.hidden).toBe(false);
    expect(lines.textContent).toBe('Your city already meets 2 milestones. See City Hall.');
    vi.advanceTimersByTime(MILESTONE_BANNER_MS + 1000);
    expect(banner.hidden).toBe(true);
    expect(heard).toEqual(['City milestones. Your city already meets 2 milestones. See City Hall.']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('holds the news until an open dialog is closed', () => {
    dialogOpen = true;
    ui.receive([notice(1)]);
    vi.advanceTimersByTime(MILESTONE_BANNER_MS * 3);
    expect(banner.hidden).toBe(true);
    expect(heard).toEqual([]);
    dialogOpen = false;
    vi.advanceTimersByTime(500);
    expect(banner.hidden).toBe(false);
    expect(heard).toHaveLength(1);
  });

  it('drops the old city’s banner when another one is loaded', () => {
    ui.receive([notice(1)]);
    ui.receive([]);
    expect(banner.hidden).toBe(true);
  });
});
