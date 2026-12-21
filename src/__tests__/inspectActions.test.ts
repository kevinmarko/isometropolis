import { describe, expect, it } from 'vitest';
import { inspectActionsFor, renderInspectActionsHtml, upgradeLabelText } from '../ui/inspectActions.ts';

const base = { tile: { x: 12, y: 34 }, smartTool: 'zone_res' as const, smartLabel: '🚧 Build a road' };

describe('inspectActionsFor', () => {
  it('always offers Fix and Demolish', () => {
    const kinds = inspectActionsFor(base).map((a) => a.kind);
    expect(kinds).toEqual(['fix', 'demolish']);
  });

  it('Fix arms the smart tool and names the tile; its label has no emoji', () => {
    const fix = inspectActionsFor(base).find((a) => a.kind === 'fix')!;
    expect(fix.attrs['data-smart-tool']).toBe('zone_res');
    expect(fix.attrs['data-tile-x']).toBe('12');
    expect(fix.attrs['data-tile-y']).toBe('34');
    expect(fix.label).toBe('Build a road');
    expect(fix.attrs['data-smart-road-style']).toBeUndefined();
  });

  it('Fix carries the road style when one is given', () => {
    const fix = inspectActionsFor({ ...base, smartRoadStyle: 'dirt' }).find((a) => a.kind === 'fix')!;
    expect(fix.attrs['data-smart-road-style']).toBe('dirt');
  });

  it('Upgrade appears only with an upgradeAction and forwards it', () => {
    expect(inspectActionsFor(base).some((a) => a.kind === 'upgrade')).toBe(false);
    const up = inspectActionsFor({ ...base, upgradeAction: 'upgrade-service', upgradeLabel: '⬆ Upgrade to Lv 2 · 40🪙' }).find(
      (a) => a.kind === 'upgrade'
    )!;
    expect(up.attrs['data-forward-action']).toBe('upgrade-service');
    expect(up.label).toBe('Upgrade to Lv 2 · 40 gold');
  });

  it('Upgrade falls back to "Upgrade" when the label is empty or missing', () => {
    const a = inspectActionsFor({ ...base, upgradeAction: 'upgrade-service', upgradeLabel: '⬆ ' }).find((x) => x.kind === 'upgrade')!;
    expect(a.label).toBe('Upgrade');
    const b = inspectActionsFor({ ...base, upgradeAction: 'upgrade-service' }).find((x) => x.kind === 'upgrade')!;
    expect(b.label).toBe('Upgrade');
  });

  it('Demolish only arms the Clear tool: no tile attributes', () => {
    const d = inspectActionsFor(base).find((a) => a.kind === 'demolish')!;
    expect(d.label).toBe('Demolish');
    expect(d.attrs['data-smart-tool']).toBe('smite_clear');
    expect(d.attrs['data-tile-x']).toBeUndefined();
    expect(d.attrs['data-tile-y']).toBeUndefined();
  });

  it('has no rebuild action', () => {
    const all = inspectActionsFor({ ...base, upgradeAction: 'upgrade-service' });
    expect(all.some((a) => (a.kind as string) === 'rebuild')).toBe(false);
  });
});

describe('renderInspectActionsHtml', () => {
  it('is a labelled group with one button per action', () => {
    const html = renderInspectActionsHtml(inspectActionsFor(base));
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Actions for this tile"');
    expect(html.match(/<button/g)?.length).toBe(2);
    expect(html).toContain('data-smart-tool="smite_clear"');
    expect(html).toContain('title="Pick the Clear tool to remove this building"');
  });

  it('escapes labels and attribute values', () => {
    const html = renderInspectActionsHtml([
      { kind: 'fix', label: '<b>"x" & y</b>', attrs: { 'data-smart-tool': 'a"b<c' } },
    ]);
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;b&gt;&quot;x&quot; &amp; y&lt;/b&gt;');
    expect(html).toContain('data-smart-tool="a&quot;b&lt;c"');
  });

  it('renders nothing for no actions', () => {
    expect(renderInspectActionsHtml([])).toBe('');
  });
});

describe('healthy and empty tiles', () => {
  it('has no Fix when the recommendation is just to inspect', () => {
    const kinds = inspectActionsFor({ ...base, smartTool: 'inspect', smartLabel: 'Lot Healthy' }).map((a) => a.kind);
    expect(kinds).toEqual(['demolish']);
  });

  it('keeps the unit on upgrade costs', () => {
    expect(upgradeLabelText('⬆ Upgrade to Lv 4 · 153🪙')).toBe('Upgrade to Lv 4 · 153 gold');
    expect(upgradeLabelText('⬆ Road Lv 2 · 40🪙 12🪨')).toBe('Road Lv 2 · 40 gold 12 stone');
    const up = inspectActionsFor({ ...base, upgradeAction: 'upgrade-service', upgradeLabel: '⬆ Upgrade to Lv 4 · 153🪙' }).find(
      (a) => a.kind === 'upgrade'
    )!;
    expect(up.label).toBe('Upgrade to Lv 4 · 153 gold');
  });

  it('omits Demolish on bare ground only when told so', () => {
    expect(inspectActionsFor({ ...base, hasStructure: false }).map((a) => a.kind)).toEqual(['fix']);
    expect(inspectActionsFor({ ...base, hasStructure: true }).map((a) => a.kind)).toEqual(['fix', 'demolish']);
  });

  it('renders no group for no actions', () => {
    const none = inspectActionsFor({ ...base, smartTool: 'inspect', hasStructure: false });
    expect(none).toEqual([]);
    expect(renderInspectActionsHtml(none)).toBe('');
  });
});
