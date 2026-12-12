/** City milestones UI: what the banner says, how it queues, and what City Hall lists. Uses made-up milestones. */
import { describe, expect, it } from 'vitest';
import type { MilestoneDef, MilestoneProgress } from '../sim/milestones.ts';
import { MILESTONE_BANNER_MS, MilestoneBannerQueue, formatReward, renderMilestonesSection } from '../ui/milestonesView.ts';

const def = (id: string, reward: MilestoneDef['reward'] = { gold: 50 }, title = `Title ${id}`): MilestoneDef => ({
  id,
  title,
  goal: `Do the ${id} thing.`,
  reward,
});
const DEFS = ['a', 'b', 'c', 'd', 'e'].map((id) => def(id));

const earned = (...ids: string[]) => ({ civId: 1, ids, backfill: false });
const backfill = (...ids: string[]) => ({ civId: 1, ids, backfill: true });
const FREE = { blocked: false, held: false };

describe('formatReward', () => {
  it('names each reward in plain words', () => {
    expect(formatReward({ gold: 1500, faith: 20, lore: 5 })).toBe('+1,500 Gold, +20 Faith, +5 Lore');
    expect(formatReward({ faith: 10, gold: 0 })).toBe('+10 Faith');
    expect(formatReward({})).toBe('');
  });
});

describe('MilestoneBannerQueue', () => {
  it('shows the title and reward of one earned milestone', () => {
    const q = new MilestoneBannerQueue(DEFS);
    q.push([earned('a')]);
    const r = q.step(0, FREE);
    expect(r.isNew).toBe(true);
    expect(r.card).toEqual({ heading: 'Milestone reached: Title a', lines: ['Reward: +50 Gold'] });
  });

  it('merges several earned at once into one short card', () => {
    const q = new MilestoneBannerQueue(DEFS);
    q.push([earned('a', 'b'), earned('c', 'd', 'e')]);
    const { card } = q.step(0, FREE);
    expect(card?.heading).toBe('5 milestones reached');
    expect(card?.lines).toEqual(['Title a: +50 Gold', 'Title b: +50 Gold', 'Title c: +50 Gold', 'and 2 more in City Hall']);
  });

  it('gives an existing city one line with no reward', () => {
    const q = new MilestoneBannerQueue(DEFS);
    q.push([backfill('a', 'b', 'c')]);
    expect(q.step(0, FREE).card?.lines).toEqual(['Your city already meets 3 milestones. See City Hall.']);

    const one = new MilestoneBannerQueue(DEFS);
    one.push([backfill('a')]);
    expect(one.step(0, FREE).card?.lines).toEqual(['Your city already meets 1 milestone. See City Hall.']);
  });

  it('times out, then shows what arrived meanwhile', () => {
    const q = new MilestoneBannerQueue(DEFS);
    q.push([earned('a')]);
    q.step(0, FREE);
    q.push([earned('b')]);
    expect(q.step(500, FREE)).toMatchObject({ isNew: false, card: { heading: 'Milestone reached: Title a' } });
    const next = q.step(MILESTONE_BANNER_MS, FREE);
    expect(next).toMatchObject({ isNew: true, card: { heading: 'Milestone reached: Title b' } });
    expect(q.step(MILESTONE_BANNER_MS, FREE).card).toBeNull();
    expect(q.idle).toBe(true);
  });

  it('waits while a dialog or photo mode is up, without losing anything', () => {
    const q = new MilestoneBannerQueue(DEFS);
    q.push([earned('a')]);
    expect(q.step(0, { blocked: true, held: false }).card).toBeNull();
    expect(q.step(60_000, { blocked: true, held: false }).card).toBeNull();
    expect(q.step(0, FREE).isNew).toBe(true);
    // Covered again: the time does not count against the card.
    q.step(60_000, { blocked: true, held: false });
    expect(q.step(500, FREE).card).not.toBeNull();
  });

  it('does not time out while the pointer or keyboard focus is on it', () => {
    const q = new MilestoneBannerQueue(DEFS);
    q.push([earned('a')]);
    q.step(0, FREE);
    expect(q.step(60_000, { blocked: false, held: true }).card).not.toBeNull();
  });

  it('can be dismissed, and cleared when another city is loaded', () => {
    const q = new MilestoneBannerQueue(DEFS);
    q.push([earned('a')]);
    q.step(0, FREE);
    q.dismiss();
    expect(q.step(0, FREE).card).toBeNull();
    q.push([earned('b')]);
    q.clear();
    expect(q.step(0, FREE).card).toBeNull();
    expect(q.idle).toBe(true);
  });

  it('ignores unknown ids and empty notices', () => {
    const q = new MilestoneBannerQueue(DEFS);
    q.push([earned('nope'), earned(), backfill()]);
    expect(q.step(0, FREE).card).toBeNull();
  });
});

describe('renderMilestonesSection', () => {
  const open = (id: string, have: number, need: number): MilestoneProgress => ({ def: def(id), have, need });

  it('is empty when there are no milestones', () => {
    expect(renderMilestonesSection([], false)).toBe('');
  });

  it('marks earned ones with the year and counts them', () => {
    const html = renderMilestonesSection([{ def: def('a'), have: 9, need: 9, earnedYear: 12 }, open('b', 1, 4)], false);
    expect(html).toContain('1 of 2 earned');
    expect(html).toMatch(/data-milestone-earned="a"[^]*Title a[^]*Year 12/);
  });

  it('shows open ones with a progress bar, the goal and the reward', () => {
    const html = renderMilestonesSection([open('a', 120.7, 500)], false);
    expect(html).toContain('data-milestone-open="a"');
    expect(html).toMatch(/<progress[^>]*max="500"[^>]*value="120"/);
    expect(html).toContain('120 / 500');
    expect(html).toContain('Do the a thing.');
    expect(html).toContain('+50 Gold');
  });

  it('lists the closest three first and tucks the rest behind a disclosure that stays open', () => {
    const list = [open('a', 0, 10), open('b', 9, 10), open('c', 5, 10), open('d', 7, 10), open('e', 1, 10)];
    const html = renderMilestonesSection(list, false);
    const order = [...html.matchAll(/data-milestone-open="(\w)"/g)].map((m) => m[1]);
    expect(order).toEqual(['b', 'd', 'c', 'e', 'a']);
    expect(html.indexOf('<details')).toBeGreaterThan(html.indexOf('data-milestone-open="c"'));
    expect(html.indexOf('<details')).toBeLessThan(html.indexOf('data-milestone-open="e"'));
    expect(html).toContain('2 more to work toward');
    expect(html).not.toMatch(/<details[^>]* open/);
    expect(renderMilestonesSection(list, true)).toMatch(/<details[^>]* open/);
  });

  it('never shows an open milestone as full, and escapes text', () => {
    const html = renderMilestonesSection([{ def: def('a', {}, '<b>&'), have: 12, need: 10 }], false);
    expect(html).toMatch(/<progress[^>]*max="10"[^>]*value="10"/);
    expect(html).toContain('&lt;b&gt;&amp;');
    expect(html).not.toContain('<b>&');
  });
});
