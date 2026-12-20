import { describe, expect, it } from 'vitest';
import { ProblemsPanel } from '../ui/problemsPanel.ts';
import { renderProblemsBadge } from '../ui/problemsView.ts';
import type { ProblemEntry, ProblemGroups } from '../ui/problemsModel.ts';

interface FakeEl {
  writes: number;
  _html: string;
  innerHTML: string;
  textContent: string;
  hidden: boolean;
  dataset: Record<string, string>;
  listeners: Record<string, (e: unknown) => void>;
  addEventListener(type: string, fn: (e: unknown) => void, capture?: boolean): void;
}

function fakeEl(): FakeEl {
  const el: FakeEl = {
    writes: 0,
    _html: '',
    textContent: '',
    hidden: true,
    dataset: {},
    listeners: {},
    get innerHTML() {
      return el._html;
    },
    set innerHTML(v: string) {
      el.writes++;
      el._html = v;
    },
    addEventListener(type, fn) {
      el.listeners[type] = fn;
    },
  };
  return el;
}

const entry = (id: string, severity: ProblemEntry['severity'], extra: Partial<ProblemEntry> = {}): ProblemEntry => ({
  id,
  severity,
  title: `Title ${id}`,
  cause: `Cause ${id}`,
  fixLabel: 'Fix',
  costText: '',
  toolId: 'civ_road',
  ...extra,
});

function groups(over: Partial<ProblemGroups> = {}): ProblemGroups {
  const g: ProblemGroups = { urgent: [], soon: [], grow: [], rebuild: [], badgeCount: 0, isEmpty: true, ...over };
  g.badgeCount = g.urgent.length + g.soon.length;
  g.isEmpty = g.urgent.length + g.soon.length + g.grow.length + g.rebuild.length === 0;
  return g;
}

const cast = (e: FakeEl): HTMLElement => e as unknown as HTMLElement;

function setup() {
  const list = fakeEl();
  const badge = fakeEl();
  const empty = fakeEl();
  const pins = fakeEl();
  const panel = new ProblemsPanel({ list: cast(list), badge: cast(badge), empty: cast(empty), pins: cast(pins) });
  return { list, badge, empty, pins, panel };
}

describe('ProblemsPanel', () => {
  it('writes the list once for identical groups and again when they change', () => {
    const { list, panel } = setup();
    const g = groups({ urgent: [entry('food', 'urgent', { focus: { x: 3, y: 4 } })] });
    panel.render(g, 256);
    panel.render(g, 256);
    expect(list.writes).toBe(1);
    panel.render(groups({ urgent: [entry('food', 'urgent'), entry('power', 'urgent')] }), 256);
    expect(list.writes).toBe(2);
  });

  it('sets the badge text and tone, and reveals it', () => {
    const { badge, panel } = setup();
    const g = groups({ urgent: [entry('food', 'urgent')], soon: [entry('jobs', 'soon')] });
    panel.render(g, 256);
    expect(badge.textContent).toBe(renderProblemsBadge(g).text);
    expect(badge.dataset.tone).toBe('bad');
    expect(badge.hidden).toBe(false);
    panel.render(groups(), 256);
    expect(badge.textContent).toBe('0');
    expect(badge.dataset.tone).toBe('ok');
  });

  it('shows the empty state only when nothing is wrong', () => {
    const { empty, panel } = setup();
    panel.render(groups(), 256);
    expect(empty.hidden).toBe(false);
    panel.render(groups({ grow: [entry('park', 'grow')] }), 256);
    expect(empty.hidden).toBe(true);
  });

  it('pins urgent, soon and rebuild rows with a spot, not grow rows', () => {
    const { pins, panel } = setup();
    panel.render(
      groups({
        urgent: [entry('a', 'urgent', { focus: { x: 1, y: 1 } })],
        grow: [entry('g', 'grow', { focus: { x: 2, y: 2 } })],
        rebuild: [entry('r', 'rebuild', { focus: { x: 5, y: 5 } })],
      }),
      256
    );
    expect((pins.innerHTML.match(/problem-pin/g) ?? []).length).toBe(2);
  });

  it('tolerates null elements and elements without addEventListener, dataset or hidden', () => {
    const nulls = new ProblemsPanel({ list: null, badge: null, empty: null, pins: null });
    expect(() => nulls.render(groups({ urgent: [entry('a', 'urgent')] }), 256)).not.toThrow();
    const bare = { innerHTML: '', textContent: '' } as unknown as HTMLElement;
    const stub = new ProblemsPanel({ list: bare, badge: bare, empty: bare, pins: bare });
    expect(() => stub.render(groups(), 256)).not.toThrow();
  });

  it('keeps an open Why open across a refresh, and drops it when closed', () => {
    const { list, panel } = setup();
    const g = groups({ urgent: [entry('food', 'urgent')] });
    panel.render(g, 256);
    expect(list.innerHTML).not.toContain('data-why-id="food" open');
    const target = (open: boolean) => ({
      target: { open, dataset: { whyId: 'food' }, closest: () => ({ open, dataset: { whyId: 'food' } }) },
    });
    list.listeners.toggle(target(true));
    panel.render(groups({ urgent: [entry('food', 'urgent'), entry('x', 'urgent')] }), 256);
    expect(list.innerHTML).toContain('data-why-id="food" open');
    list.listeners.toggle(target(false));
    panel.render(g, 256);
    expect(list.innerHTML).not.toContain('data-why-id="food" open');
  });

  it('shows no thriving filler row for an empty city', () => {
    const { list, panel } = setup();
    panel.render(groups(), 256);
    expect(list.innerHTML).toBe('');
  });
});
