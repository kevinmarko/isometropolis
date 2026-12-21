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
  contains(n: unknown): boolean;
  fire(type: string, e?: unknown): void;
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
    contains: (n) => n === el,
    fire(type, e = {}) {
      el.listeners[type]?.(e);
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

  const A = () => groups({ urgent: [entry('a', 'urgent')] });
  const B = () => groups({ urgent: [entry('b', 'urgent')] });

  it('holds list writes while the pointer is over the list and flushes on leave', () => {
    const { list, panel } = setup();
    panel.render(A(), 256);
    const html = list.innerHTML;
    const writes = list.writes;
    list.fire('pointerenter');
    panel.render(B(), 256);
    expect(list.innerHTML).toBe(html);
    expect(list.writes).toBe(writes);
    list.fire('pointerleave');
    expect(list.innerHTML).toContain('Title b');
    expect(list.writes).toBe(writes + 1);
  });

  it('holds list writes while focus is inside and flushes when focus leaves', () => {
    const { list, panel } = setup();
    panel.render(A(), 256);
    const writes = list.writes;
    list.fire('focusin');
    panel.render(B(), 256);
    expect(list.innerHTML).toContain('Title a');
    list.fire('focusout', { relatedTarget: list }); // focus moved within the list: still held
    panel.render(B(), 256);
    expect(list.writes).toBe(writes);
    list.fire('focusout', { relatedTarget: null });
    expect(list.innerHTML).toContain('Title b');
    expect(list.writes).toBe(writes + 1);
  });

  it('clears the pending write when a render returns to what is already shown', () => {
    const { list, panel } = setup();
    panel.render(A(), 256);
    const writes = list.writes;
    list.fire('pointerenter');
    panel.render(B(), 256);
    panel.render(A(), 256);
    list.fire('pointerleave');
    expect(list.writes).toBe(writes);
    expect(list.innerHTML).toContain('Title a');
  });

  it('still writes on flush when a later render repeats the pending html', () => {
    const { list, panel } = setup();
    panel.render(A(), 256);
    list.fire('pointerenter');
    panel.render(B(), 256);
    panel.render(B(), 256);
    list.fire('pointerleave');
    expect(list.innerHTML).toContain('Title b');
  });

  it('defers pins independently of the list', () => {
    const { list, pins, panel } = setup();
    const withPin = (id: string) => groups({ urgent: [entry(id, 'urgent', { focus: { x: 1, y: 1 } })] });
    panel.render(withPin('a'), 256);
    const pinHtml = pins.innerHTML;
    pins.fire('pointerenter');
    panel.render(withPin('b'), 256);
    expect(pins.innerHTML).toBe(pinHtml);
    expect(list.innerHTML).toContain('Title b');
    pins.fire('pointerleave');
    expect(pins.innerHTML).toContain('data-');
    expect(pins.innerHTML).not.toBe(pinHtml);
  });

  it('updates the badge while the list is deferred', () => {
    const { list, badge, panel } = setup();
    panel.render(A(), 256);
    list.fire('pointerenter');
    panel.render(groups({ urgent: [entry('a', 'urgent'), entry('b', 'urgent')] }), 256);
    expect(badge.textContent).toBe('2');
  });

  it('writes immediately when the element has no addEventListener', () => {
    const bare = { innerHTML: '', textContent: '' } as unknown as HTMLElement;
    const panel = new ProblemsPanel({ list: bare, badge: null, empty: null, pins: null });
    panel.render(A(), 256);
    expect(bare.innerHTML).toContain('Title a');
    panel.render(B(), 256);
    expect(bare.innerHTML).toContain('Title b');
  });

  it('keeps an open Why open through a deferred flush', () => {
    const { list, panel } = setup();
    panel.render(A(), 256);
    list.listeners.toggle({ target: { open: true, dataset: { whyId: 'a' } } });
    list.fire('pointerenter');
    panel.render(groups({ urgent: [entry('a', 'urgent'), entry('b', 'urgent')] }), 256);
    list.fire('pointerleave');
    expect(list.innerHTML).toContain('data-why-id="a" open');
  });

  it('forgets an open Why once its row has disappeared', () => {
    const { list, panel } = setup();
    const food = groups({ urgent: [entry('food', 'urgent')] });
    panel.render(food, 256);
    list.listeners.toggle({ target: { open: true, dataset: { whyId: 'food' } } });
    panel.render(groups({ urgent: [entry('x', 'urgent')] }), 256);
    panel.render(food, 256);
    expect(list.innerHTML).not.toContain('data-why-id="food" open');
  });
});
