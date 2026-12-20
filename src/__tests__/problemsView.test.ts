import { describe, expect, it } from 'vitest';
import { ICONS } from '../ui/icons.ts';
import type { ProblemEntry, ProblemGroups } from '../ui/problemsModel.ts';
import { esc, renderLayerFixHtml, renderPinsHtml, renderProblemsBadge, renderProblemsHtml } from '../ui/problemsView.ts';

function entry(id: string, severity: ProblemEntry['severity'], extra: Partial<ProblemEntry> = {}): ProblemEntry {
  return {
    id,
    severity,
    title: `Title ${id}`,
    cause: `Cause ${id}`,
    fixLabel: `Fix ${id}`,
    costText: '',
    toolId: 'civ_road',
    ...extra,
  };
}

function groups(parts: Partial<Pick<ProblemGroups, 'urgent' | 'soon' | 'grow' | 'rebuild'>>): ProblemGroups {
  const g = { urgent: [], soon: [], grow: [], rebuild: [], ...parts };
  const total = g.urgent.length + g.soon.length + g.grow.length + g.rebuild.length;
  return { ...g, badgeCount: g.urgent.length + g.soon.length, isEmpty: total === 0 };
}

const EMPTY = groups({});

/** The opening tag of the first `<button ...>` whose attributes contain `marker`. */
function buttonTag(html: string, marker: string): string {
  const m = new RegExp(`<button[^>]*${marker}[^>]*>`).exec(html);
  if (!m) throw new Error(`no <button> with ${marker} in: ${html}`);
  return m[0];
}

const plague = entry('plague', 'urgent', { toolId: 'civ_hospital', focus: { x: 122, y: 108 }, problem: 'plague' });

describe('renderProblemsHtml', () => {
  it('headings only for non-empty groups', () => {
    const html = renderProblemsHtml(groups({ grow: [entry('farms', 'grow')] }), new Set());
    expect(html).toContain('Ways to grow');
    expect(html).not.toContain('Fix now');
    expect(html).not.toContain('Soon');
    expect(html).not.toContain('Rebuild');
  });

  it('lists the groups worst first with a presentation heading each', () => {
    const html = renderProblemsHtml(
      groups({
        urgent: [entry('a', 'urgent')],
        soon: [entry('b', 'soon')],
        grow: [entry('c', 'grow')],
        rebuild: [entry('rebuild-3-3', 'rebuild', { smartFixAt: { x: 3, y: 3 }, focus: { x: 3, y: 3 } })],
      }),
      new Set(),
    );
    const at = ['Fix now', 'Soon', 'Ways to grow', 'Rebuild'].map((h) => html.indexOf(`<li class="problem-group-head" role="presentation">${h}</li>`));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(html).toContain('<li class="growth-rec-item problem-row" data-severity="urgent">');
    expect(html).toContain('<li class="growth-rec-item problem-row" data-severity="rebuild">');
  });

  it('fix button carries the advisor attributes', () => {
    const html = renderProblemsHtml(groups({ urgent: [plague] }), new Set());
    const fix = buttonTag(html, 'advisor-act-btn');
    expect(fix).toContain('data-suggest-tool="civ_hospital"');
    expect(fix).toContain('data-advisor-focus-x="122"');
    expect(fix).toContain('data-advisor-focus-y="108"');
    expect(fix).toContain('data-advisor-problem="plague"');
    expect(fix).not.toContain('data-advisor-select');
    expect(fix).toContain('title="Jump to (122, 108) and select the Decree: Hospital tool"');
    expect(html).toContain('Fix plague</button>');
  });

  it('a fix with no map spot only selects its tool', () => {
    const html = renderProblemsHtml(groups({ soon: [entry('food', 'soon', { toolId: 'civ_road' })] }), new Set());
    const fix = buttonTag(html, 'advisor-act-btn');
    expect(fix).toContain('data-suggest-tool="civ_road"');
    expect(fix).not.toContain('data-advisor-focus');
    expect(fix).toMatch(/title="Select [^"]+ tool"/);
  });

  it('show button only with a focus and never arms a tool', () => {
    const html = renderProblemsHtml(groups({ urgent: [plague] }), new Set());
    expect(html.match(/problem-show-btn/g)).toHaveLength(1);
    const show = buttonTag(html, 'problem-show-btn');
    expect(show).toContain('data-advisor-mode="show"');
    expect(show).toContain('data-advisor-focus-x="122"');
    expect(show).toContain('data-advisor-focus-y="108"');
    expect(show).toContain('data-advisor-problem="plague"');
    expect(show).not.toContain('data-suggest-tool');
    expect(show).not.toContain('data-advisor-select');

    const noSpot = renderProblemsHtml(groups({ soon: [entry('food', 'soon')] }), new Set());
    expect(noSpot).not.toContain('problem-show-btn');
    expect(noSpot).not.toContain('data-advisor-focus');
    expect(noSpot).not.toContain('data-advisor-mode');
    expect(noSpot).not.toContain('NaN');
    expect(noSpot).not.toContain('undefined');
  });

  it('select-at-focus rows arm no tool', () => {
    const row = entry('upgrade', 'soon', { toolId: 'civ_road', selectAtFocus: true, focus: { x: 40, y: 41 } });
    const html = renderProblemsHtml(groups({ soon: [row] }), new Set());
    const fix = buttonTag(html, 'advisor-act-btn');
    expect(fix).toContain('data-advisor-select="1"');
    expect(fix).toContain('data-advisor-focus-x="40"');
    expect(fix).toContain('title="Jump to (40, 41) and select the building"');
    expect(html).not.toContain('data-suggest-tool');
    expect(html).toContain('problem-show-btn');
  });

  it('a row with no tool to arm and nothing to select has no fix button', () => {
    const row = entry('odd', 'soon', { toolId: undefined, focus: { x: 1, y: 2 } });
    const html = renderProblemsHtml(groups({ soon: [row] }), new Set());
    expect(html).not.toContain('advisor-act-btn');
    expect(html).toContain('problem-show-btn');
  });

  it('rebuild row uses the smart-fix attributes', () => {
    const row = entry('rebuild-3-3', 'rebuild', {
      toolId: 'smite_clear',
      fixLabel: 'Clear ruins',
      focus: { x: 3, y: 3 },
      smartFixAt: { x: 3, y: 3 },
    });
    const html = renderProblemsHtml(groups({ rebuild: [row] }), new Set());
    const fix = buttonTag(html, 'data-smart-tool');
    expect(fix).toContain('data-smart-tool="smite_clear"');
    expect(fix).toContain('data-tile-x="3"');
    expect(fix).toContain('data-tile-y="3"');
    // The list's own advisor handler must not also pick this button up.
    expect(fix).not.toContain('data-suggest-tool');
    expect(fix).not.toContain('data-advisor-focus');
    expect(html).toContain('Clear ruins</button>');
    expect(html).toContain('problem-show-btn');
    expect(html).toContain('data-advisor-mode="show"');
  });

  it('open why ids stay open', () => {
    const g = groups({ urgent: [entry('food', 'urgent'), entry('jobs', 'urgent')] });
    const open = renderProblemsHtml(g, new Set(['food']));
    expect(open).toContain('<details class="problem-why" data-why-id="food" open><summary>Why</summary>Cause food</details>');
    expect(open).toContain('<details class="problem-why" data-why-id="jobs"><summary>Why</summary>Cause jobs</details>');
    const closed = renderProblemsHtml(g, new Set());
    expect(closed).toContain('data-why-id="food"><summary>');
    expect(closed).not.toContain(' open');
  });

  it('shows the cost only when there is one', () => {
    const priced = renderProblemsHtml(groups({ urgent: [entry('a', 'urgent', { costText: '12 wood, 14 stone, 8 gold' })] }), new Set());
    expect(priced).toContain('<span class="problem-cost">Costs 12 wood, 14 stone, 8 gold</span>');
    const free = renderProblemsHtml(groups({ urgent: [entry('a', 'urgent')] }), new Set());
    expect(free).not.toContain('problem-cost');
  });

  it('escapes text', () => {
    const nasty = '<img src=x onerror=1> & co';
    const row = entry('x"y', 'urgent', { title: nasty, cause: nasty, fixLabel: nasty, costText: nasty, focus: { x: 1, y: 2 } });
    const html = renderProblemsHtml(groups({ urgent: [row] }), new Set(['x"y']));
    expect(html).toContain('&lt;img');
    expect(html).toContain('&amp;');
    expect(html).not.toContain('<img');
    expect(html).toContain('data-why-id="x&quot;y" open');
  });

  it('no row prints an emoji icon', () => {
    const html = renderProblemsHtml(
      groups({
        urgent: [plague],
        soon: [entry('upgrade', 'soon', { selectAtFocus: true, focus: { x: 5, y: 6 } })],
        grow: [entry('farms', 'grow', { costText: '8 gold' })],
        rebuild: [entry('rebuild-3-3', 'rebuild', { toolId: 'smite_clear', focus: { x: 3, y: 3 }, smartFixAt: { x: 3, y: 3 } })],
      }),
      new Set(['plague']),
    );
    expect(html).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(html).toContain('<svg');
  });

  it('empty state', () => {
    expect(renderProblemsHtml(EMPTY, new Set())).toBe('');
  });
});

describe('renderProblemsBadge', () => {
  it('reads ok at zero and bad above it', () => {
    expect(renderProblemsBadge(EMPTY)).toEqual({ text: '0', tone: 'ok' });
    expect(renderProblemsBadge({ ...EMPTY, badgeCount: 3 })).toEqual({ text: '3', tone: 'bad' });
  });

  it('counts Fix now and Soon only', () => {
    const g = groups({ urgent: [entry('a', 'urgent')], soon: [entry('b', 'soon')], grow: [entry('c', 'grow'), entry('d', 'grow')] });
    expect(renderProblemsBadge(g)).toEqual({ text: '2', tone: 'bad' });
    expect(renderProblemsBadge(groups({ grow: [entry('c', 'grow')] }))).toEqual({ text: '0', tone: 'ok' });
  });
});

describe('Show buttons', () => {
  it('say which problem they show to a screen reader, escaped', () => {
    const row = entry('pump', 'urgent', { title: 'Pump <b>"x"', focus: { x: 5, y: 6 } });
    const html = renderProblemsHtml(groups({ urgent: [row] }), new Set());
    const show = buttonTag(html, 'problem-show-btn');
    expect(show).toContain('aria-label="Show: Pump &lt;b&gt;&quot;x&quot;"');
  });
});

describe('renderPinsHtml', () => {
  it('pins', () => {
    const html = renderPinsHtml([entry('pump', 'urgent', { focus: { x: 64, y: 128 }, problem: 'water' })], 256);
    const pin = buttonTag(html, 'problem-pin');
    expect(pin).toContain('left:25%');
    expect(pin).toContain('top:50%');
    expect(pin).toContain('data-severity="urgent"');
    expect(pin).toContain('data-advisor-mode="show"');
    expect(pin).toContain('data-advisor-focus-x="64"');
    expect(pin).toContain('data-advisor-focus-y="128"');
    expect(pin).toContain('data-advisor-problem="water"');
    expect(pin).toContain('aria-label="Show: Title pump"');
    expect(pin).not.toContain('data-suggest-tool');
  });

  it('skips entries without a focus', () => {
    expect(renderPinsHtml([entry('food', 'soon')], 256)).toBe('');
    const html = renderPinsHtml([entry('food', 'soon'), entry('pump', 'urgent', { focus: { x: 10, y: 10 } })], 256);
    expect(html.match(/problem-pin/g)).toHaveLength(1);
    expect(html).not.toContain('NaN');
  });

  it('escapes the label', () => {
    const html = renderPinsHtml([entry('a', 'urgent', { title: '<b>"x" & y', focus: { x: 1, y: 1 } })], 256);
    expect(html).toContain('aria-label="Show: &lt;b&gt;&quot;x&quot; &amp; y"');
    expect(html).not.toContain('<b>');
  });
});

describe('esc', () => {
  it('escapes the four characters that break markup', () => {
    expect(esc(`<a href="x">&</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  });
});

describe('ICONS', () => {
  it('are 16px, decorative, and carry no emoji', () => {
    for (const key of ['pin', 'wrench', 'chevron', 'check'] as const) {
      const svg = ICONS[key];
      expect(svg).toMatch(/^<svg /);
      expect(svg).toContain('width="16"');
      expect(svg).toContain('height="16"');
      expect(svg).toContain('aria-hidden="true"');
      expect(svg).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });
});

describe('renderLayerFixHtml', () => {
  const gap = entry('service-police-1', 'urgent', { toolId: 'civ_police', focus: { x: 40, y: 51 }, problem: 'trash' });

  it('is empty without an entry', () => {
    expect(renderLayerFixHtml(undefined)).toBe('');
  });

  it('carries the same Fix attributes as the list row, under the Layers button', () => {
    const html = renderLayerFixHtml(gap);
    const tag = buttonTag(html, 'id="layers-fix-btn"');
    const rowTag = buttonTag(renderProblemsHtml(groups({ urgent: [gap] }), new Set()), 'data-suggest-tool');
    for (const attr of ['data-suggest-tool', 'data-advisor-focus-x', 'data-advisor-focus-y', 'data-advisor-problem']) {
      const re = new RegExp(`${attr}="[^"]*"`);
      expect(tag.match(re)?.[0]).toBeDefined();
      expect(tag.match(re)?.[0]).toBe(rowTag.match(re)?.[0]);
    }
    expect(html).toContain('Fix the weakest area');
    expect(html).toContain('aria-label="Fix the weakest area: Title service-police-1"');
  });

  it('prints no focus attributes for a broken spot', () => {
    const html = renderLayerFixHtml({ ...gap, focus: { x: NaN, y: 3 } });
    expect(html).toContain('data-suggest-tool');
    expect(html).not.toContain('data-advisor-focus');
    expect(html).not.toContain('NaN');
  });

  it('escapes the title in the aria-label', () => {
    const html = renderLayerFixHtml({ ...gap, title: 'Fire <b> & smoke' });
    expect(html).toContain('aria-label="Fix the weakest area: Fire &lt;b&gt; &amp; smoke"');
  });
});
