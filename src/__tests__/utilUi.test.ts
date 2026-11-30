/**
 * Utilities overhaul, workstream D: the Utilities report panel (ui/utilityReport.ts), the utility overlay layers
 * (render/utilityOverlay.ts), the inspector row and the static markup in index.html. There is no DOM in the test
 * environment, so the panel's string renderer and tab logic are tested directly and the HTML is read from the file.
 */
import { describe, expect, it } from 'vitest';
import type { Tile, UtilityLedger } from '../types.ts';
import {
  UTILITY_TABS,
  coverageOf,
  renderUtilityPanelHtml,
  tabSupplyDemand,
  utilityInspectorInfo,
  utilityTabKeyTarget,
  utilityTabState,
  type UtilityTab,
} from '../ui/utilityReport.ts';
import {
  UTILITY_LAYERS,
  getUtilityLayer,
  isUtilityLayer,
  nextUtilityLayer,
  setUtilityLayer,
  utilityLayerMinimapHex,
  utilityLayerTint,
  utilityTintCss,
} from '../render/utilityOverlay.ts';
import { UTILITY_MINIMAP_COLOR } from '../render/minimap.ts';
import { NEW_UTILITY_TYPES } from '../sim/utilities/common.ts';

const LEDGER: UtilityLedger = {
  power: {
    sources: [
      { structure: 'power_plant', count: 2, output: 370 },
      { structure: 'wind_turbine', count: 5, output: 110 },
      { structure: 'solar_farm', count: 1, output: 0 },
    ],
    supplyMw: 480,
    demandMw: 600,
    fuelGoldPerTick: 3.5,
  },
  water: {
    sources: [{ structure: 'water_pump', count: 2, output: 5000 }, { structure: 'water_tower', count: 3, output: 0 }],
    supplyResidents: 5000,
    demandResidents: 4200,
    towerCount: 3,
    contaminatedPumps: 1,
  },
  sewage: { sources: [{ structure: 'sewage_plant', count: 1, output: 9000 }], capacityResidents: 3000, demandResidents: 4200, untreatedPct: 29 },
  waste: {
    sources: [{ structure: 'landfill', count: 2, output: 120 }, { structure: 'incinerator', count: 1, output: 90 }],
    generatedPerTick: 150,
    disposalCapPerTick: 210,
    backlog: 40,
    landfills: [{ x: 10, y: 12, fillPct: 95 }, { x: 30, y: 4, fillPct: 20 }],
  },
};

const rows = (html: string): number => (html.match(/<tbody>[\s\S]*?<\/tbody>/)?.[0].match(/<tr>/g) ?? []).length;
const tile = (p: Partial<Tile>): Tile => ({ x: 5, y: 5, structure: 'none', ownerCivId: 0, elevation: 1, ...p }) as unknown as Tile;

describe('utilities report panel', () => {
  it('has four tabs in order', () => {
    expect(UTILITY_TABS).toEqual(['power', 'water', 'sewage', 'trash']);
  });

  it('renders one table row per source line, with the structure label, count and output', () => {
    for (const [tab, sec] of [['power', LEDGER.power], ['water', LEDGER.water], ['sewage', LEDGER.sewage], ['trash', LEDGER.waste]] as [UtilityTab, { sources: unknown[] }][]) {
      const html = renderUtilityPanelHtml(tab, LEDGER);
      expect(rows(html), tab).toBe(sec.sources.length);
      expect(html).toContain('<table');
      expect(html).toContain('<caption');
      expect(html).toContain('role="region"');
      expect(html).toContain('scope="col"');
      expect(html).toContain('scope="row"');
    }
    const power = renderUtilityPanelHtml('power', LEDGER);
    expect(power).toContain('Wind Turbine');
    expect(power).toContain('370 MW');
    expect(power).toContain('3.5 gold/tick');
    expect(power).toContain('<progress');
    expect(power).toContain('value="80"'); // 480 of 600 MW
    expect(power).toContain('Short');
  });

  it('shows the water, sewage and trash figures', () => {
    const water = renderUtilityPanelHtml('water', LEDGER);
    expect(water).toContain('Covered');
    expect(water).toContain('Water towers');
    expect(water).toContain('Contaminated pumps');
    const sewage = renderUtilityPanelHtml('sewage', LEDGER);
    expect(sewage).toContain('29%');
    expect(sewage).toContain('Short');
    const trash = renderUtilityPanelHtml('trash', LEDGER);
    expect(trash).toContain('Landfill at 10, 12');
    expect(trash).toContain('95%');
    expect(trash).toContain('Almost full');
    expect(trash).toContain('Landfill at 30, 4');
    // sources table + landfill table
    expect((trash.match(/<tbody>/g) ?? []).length).toBe(2);
    expect(trash).toContain('Backlog');
  });

  it('never leaves status to colour alone: every meter has a name and a word', () => {
    for (const tab of UTILITY_TABS) {
      const html = renderUtilityPanelHtml(tab, LEDGER);
      expect(html).toMatch(/<progress[^>]*aria-label="[^"]+"/);
      expect(html).toMatch(/<strong>(Covered|Large surplus|Tight|Short|No demand yet)<\/strong>/);
    }
  });

  it('handles a missing ledger, empty sections and junk numbers', () => {
    for (const tab of UTILITY_TABS) {
      const html = renderUtilityPanelHtml(tab, undefined);
      expect(html).toContain('No utility figures yet');
      expect(html).toContain('None built yet.');
      expect(html).not.toMatch(/NaN|undefined|Infinity/);
    }
    const partial = { power: { sources: [{ structure: 'wind_turbine', count: NaN, output: undefined }] } } as unknown as UtilityLedger;
    for (const tab of UTILITY_TABS) expect(renderUtilityPanelHtml(tab, partial)).not.toMatch(/NaN|undefined|Infinity/);
    expect(renderUtilityPanelHtml('power', partial)).toContain('Wind Turbine');
    const garbage = { power: { sources: 'nope' }, waste: { landfills: [null, { x: 1 }] } } as unknown as UtilityLedger;
    for (const tab of UTILITY_TABS) expect(() => renderUtilityPanelHtml(tab, garbage)).not.toThrow();
    expect(tabSupplyDemand({} as UtilityLedger, 'power')).toEqual({ supply: 0, demand: 0 });
  });

  it('escapes structure labels and keeps unknown structures readable', () => {
    const odd = { power: { sources: [{ structure: 'mystery_<b>', count: 1, output: 5 }], supplyMw: 5, demandMw: 5, fuelGoldPerTick: 0 } } as unknown as UtilityLedger;
    const html = renderUtilityPanelHtml('power', odd);
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;b&gt;');
  });

  it('coverage levels', () => {
    expect(coverageOf(0, 0).level).toBe('none');
    expect(coverageOf(100, 100).level).toBe('ok');
    expect(coverageOf(95, 100).level).toBe('tight');
    expect(coverageOf(50, 100)).toMatchObject({ level: 'short', pct: 50 });
    expect(coverageOf(500, 100).pct).toBe(100);
    expect(coverageOf(NaN, 100).level).toBe('short');
  });
});

describe('utilities report tabs', () => {
  it('exactly one tab is selected, in the Tab order, with its panel shown', () => {
    for (const active of UTILITY_TABS) {
      const st = utilityTabState(active);
      expect(UTILITY_TABS.filter((t) => st[t].selected)).toEqual([active]);
      expect(UTILITY_TABS.filter((t) => st[t].tabindex === 0)).toEqual([active]);
      expect(UTILITY_TABS.filter((t) => !st[t].panelHidden)).toEqual([active]);
    }
  });

  it('arrow keys move and wrap, Home and End jump, other keys do nothing', () => {
    expect(utilityTabKeyTarget('ArrowRight', 'power')).toBe('water');
    expect(utilityTabKeyTarget('ArrowRight', 'trash')).toBe('power');
    expect(utilityTabKeyTarget('ArrowLeft', 'power')).toBe('trash');
    expect(utilityTabKeyTarget('ArrowLeft', 'sewage')).toBe('water');
    expect(utilityTabKeyTarget('Home', 'sewage')).toBe('power');
    expect(utilityTabKeyTarget('End', 'water')).toBe('trash');
    expect(utilityTabKeyTarget('a', 'water')).toBeNull();
    expect(utilityTabKeyTarget('Enter', 'water')).toBeNull();
  });

  it('index.html ships the dialog in its initial state: 4 tabs, 4 panels, only the first shown, a HUD button', async () => {
    const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
    const html = fsMod.readFileSync(`${decodeURIComponent(new URL('../../', import.meta.url).pathname)}index.html`, 'utf8');
    const dlg = html.match(/<dialog id="utilities-dialog"[\s\S]*?<\/dialog>/)?.[0] ?? '';
    expect(dlg).toContain('aria-labelledby="utilities-dialog-title"');
    expect(dlg).toContain('role="tablist"');
    for (const t of UTILITY_TABS) {
      expect(dlg).toMatch(new RegExp(`role="tab" id="util-tab-${t}" aria-selected="${t === 'power'}" tabindex="${t === 'power' ? 0 : -1}"`));
      const panel = dlg.match(new RegExp(`<div role="tabpanel" id="util-panel-${t}"[^>]*>`))?.[0] ?? '';
      expect(panel, t).toContain(`aria-labelledby="util-tab-${t}"`);
      expect(panel.includes('hidden'), t).toBe(t !== 'power');
    }
    expect(html).toContain('commandfor="utilities-dialog" command="show-modal"');
    // the overlay picker
    for (const l of UTILITY_LAYERS) expect(html).toContain(`data-utility-layer="${l}"`);
  });
});

describe('utility overlay layers', () => {
  it('layer list, type guard and cycling', () => {
    expect(UTILITY_LAYERS).toEqual(['overview', 'power', 'water', 'contam', 'trash']);
    expect(isUtilityLayer('trash')).toBe(true);
    expect(isUtilityLayer('x')).toBe(false);
    expect(nextUtilityLayer('overview')).toBe('power');
    expect(nextUtilityLayer('trash')).toBe('overview');
    expect(getUtilityLayer()).toBe('overview');
    setUtilityLayer('water');
    expect(getUtilityLayer()).toBe('water');
    setUtilityLayer('overview');
  });

  it('power coverage', () => {
    expect(utilityLayerTint(tile({ structure: 'house', powered: true }), 'power')?.hex).toBe('#22c55e');
    expect(utilityLayerTint(tile({ structure: 'house', powered: false }), 'power')?.hex).toBe('#ef4444');
    expect(utilityLayerTint(tile({ structure: 'wind_turbine', powered: true }), 'power')?.hex).toBe('#facc15');
    expect(utilityLayerTint(tile({ structure: 'none', powered: true }), 'power')?.alpha).toBeLessThan(0.3);
    expect(utilityLayerTint(tile({ structure: 'none', ownerCivId: null }), 'power')).toBeNull();
  });

  it('water coverage', () => {
    expect(utilityLayerTint(tile({ structure: 'house', watered: true }), 'water')?.hex).toBe('#38bdf8');
    expect(utilityLayerTint(tile({ structure: 'house', watered: false }), 'water')?.hex).toBe('#ef4444');
    expect(utilityLayerTint(tile({ structure: 'water_tower' }), 'water')?.hex).toBe('#22d3ee');
  });

  it('water contamination ramps yellow, orange, red and ignores clean water', () => {
    expect(utilityLayerTint(tile({ waterContam: 0 }), 'contam')).toBeNull();
    expect(utilityLayerTint(tile({}), 'contam')).toBeNull();
    expect(utilityLayerTint(tile({ waterContam: 12 }), 'contam')?.hex).toBe('#eab308');
    expect(utilityLayerTint(tile({ waterContam: 40 }), 'contam')?.hex).toBe('#f97316');
    expect(utilityLayerTint(tile({ waterContam: 90 }), 'contam')?.hex).toBe('#ef4444');
  });

  it('trash load ramps, and landfills show their state', () => {
    expect(utilityLayerTint(tile({ wasteLoad: 5 }), 'trash')).toBeNull();
    expect(utilityLayerTint(tile({ wasteLoad: 20 }), 'trash')?.hex).toBe('#eab308');
    expect(utilityLayerTint(tile({ wasteLoad: 45 }), 'trash')?.hex).toBe('#f97316');
    expect(utilityLayerTint(tile({ wasteLoad: 80 }), 'trash')?.hex).toBe('#ef4444');
    expect(utilityLayerTint(tile({ structure: 'landfill', landfillFill: 30 }), 'trash')?.hex).toBe('#a855f7');
    expect(utilityLayerTint(tile({ structure: 'landfill', landfillFill: 95 }), 'trash')?.hex).toBe('#ef4444');
  });

  it('overview is left to the old painter; css and minimap helpers', () => {
    expect(utilityLayerTint(tile({ structure: 'house', powered: true }), 'overview')).toBeNull();
    expect(utilityTintCss({ hex: '#22c55e', alpha: 0.5 })).toBe('rgba(34, 197, 94, 0.5)');
    expect(utilityLayerMinimapHex(tile({ wasteLoad: 80 }), 'trash')).toBe('#ef4444');
    expect(utilityLayerMinimapHex(tile({ wasteLoad: 0 }), 'trash')).toBeNull();
  });

  it('every layer survives a bare tile', () => {
    for (const l of UTILITY_LAYERS) expect(() => utilityLayerTint({ structure: 'none', ownerCivId: null, elevation: 0 } as unknown as Tile, l)).not.toThrow();
  });
});

describe('minimap and inspector', () => {
  it('every new utility structure has its own minimap colour', () => {
    for (const st of NEW_UTILITY_TYPES) expect(UTILITY_MINIMAP_COLOR[st], st).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('landfill inspector row shows the fill, reading the origin tile of a merged lot', () => {
    const origin = tile({ x: 4, y: 4, structure: 'landfill', landfillFill: 92 });
    const part = tile({ x: 5, y: 5, structure: 'landfill', multiTileOrigin: { x: 4, y: 4 } } as Partial<Tile>);
    const at = (x: number, y: number): Tile | undefined => (x === 4 && y === 4 ? origin : undefined);
    expect(utilityInspectorInfo(origin, at)?.value).toContain('92% full');
    expect(utilityInspectorInfo(origin, at)?.value).toContain('almost full');
    expect(utilityInspectorInfo(part, at)?.value).toContain('92% full');
    expect(utilityInspectorInfo(tile({ structure: 'landfill' }), () => undefined)?.value).toContain('0% full');
  });

  it('pump inspector row shows the worst contamination next to it', () => {
    const water = (c: number | undefined): Tile => tile({ waterContam: c, terrain: 'water' } as Partial<Tile>);
    const pump = tile({ x: 5, y: 5, structure: 'water_pump' });
    const at = (x: number, y: number): Tile | undefined => (x === 6 && y === 5 ? water(70) : x === 5 && y === 6 ? water(10) : undefined);
    expect(utilityInspectorInfo(pump, at)?.value).toContain('70% contaminated');
    expect(utilityInspectorInfo(pump, () => undefined)?.value).toContain('0% contaminated');
    expect(utilityInspectorInfo(tile({ structure: 'house' }), () => undefined)).toBeNull();
  });
});
