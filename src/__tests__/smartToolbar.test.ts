import { describe, expect, it } from 'vitest';
import { TOOL_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import {
  ALL_SMART_TOOLS,
  PRIMARY_SMART_TOOLS,
  SMART_CATEGORIES,
  SMART_CATEGORY_ORDER,
  getSmartCategoryForTool,
  isPrimarySmartTool,
  recommendSmartToolForTile,
  searchTools,
} from '../sim/smartTools.ts';
import type { Tile, ToolId } from '../types.ts';
import { HudView } from '../ui/hud.ts';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);

function makeBaseTile(overrides: Partial<Tile> = {}): Tile {
  return {
    x: 10,
    y: 10,
    terrain: 'grass',
    elevation: 1,
    moisture: 35,
    fertility: 50,
    resourceNode: 'none',
    resourceAmount: 0,
    ownerCivId: 1,
    zone: 'none',
    zoneDensity: 1,
    structure: 'none',
    structureEra: 1,
    level: 1,
    hp: 100,
    maxHp: 100,
    buildProgress: 100,
    blessedTimer: 0,
    plagueTimer: 0,
    onFire: 0,
    lavaAge: 0,
    variant: 0,
    ...overrides,
  };
}

describe('Smart Toolbar Registry & Context-Smart Recommendations', () => {
  // The budget is 43: Elevated Rail sits up front beside Rail Track, plus the 6 primary Tourism tools.
  it('collapses 212 tools into 8 smart categories with <= 43 primary upfront buttons and 100% ToolId parity', () => {
    expect(SMART_CATEGORY_ORDER).toEqual([
      'inspect',
      'zones',
      'roads',
      'transit',
      'utilities',
      'civic',
      'tourism',
      'miracles',
    ]);
    expect(PRIMARY_SMART_TOOLS.length).toBeLessThanOrEqual(43);
    expect(PRIMARY_SMART_TOOLS.length).toBeGreaterThanOrEqual(20);

    const allDefIds = Object.keys(TOOL_DEFS) as ToolId[];
    expect(allDefIds.length).toBe(240); // +1 [feat-resource-deposits-fish-game] (civ_hunting_lodge), +1 [feat-resource-deposits-oil] (civ_refinery), +16 [feat-city-gameplay-infra] +14 transit-engineering +6 [clean-tech-megaprojects] +9 [feat-living-waterfronts] +1 War Memorial +1 [feat-resource-deposits] +1 [feat-resource-deposits-oil]
    expect(ALL_SMART_TOOLS.length).toBe(allDefIds.length);
    expect(new Set(ALL_SMART_TOOLS).size).toBe(allDefIds.length);

    for (const tid of allDefIds) {
      expect(ALL_SMART_TOOLS).toContain(tid);
      const cat = getSmartCategoryForTool(tid);
      expect(SMART_CATEGORY_ORDER).toContain(cat);
    }

    // Architect direct plop buildings live in zones subpalette; terraform + miracles live in miracles
    expect(getSmartCategoryForTool('civ_house')).toBe('zones');
    expect(isPrimarySmartTool('civ_house')).toBe(false);
    expect(getSmartCategoryForTool('raise_land')).toBe('miracles');
    expect(isPrimarySmartTool('raise_land')).toBe(true);
    expect(getSmartCategoryForTool('spawn_dragon')).toBe('miracles');
    expect(isPrimarySmartTool('spawn_dragon')).toBe(false);
    expect(getSmartCategoryForTool('civ_road')).toBe('roads');
    expect(isPrimarySmartTool('civ_road')).toBe(true);

    // Tourism gateways, tour bus & hotel live upfront in the dedicated tourism category;
    // theme parks, sightseeing museums/venues & nightlife live in tourism subpalettes.
    expect(getSmartCategoryForTool('civ_regional_airport')).toBe('tourism');
    expect(isPrimarySmartTool('civ_regional_airport')).toBe(true);
    expect(getSmartCategoryForTool('civ_international_airport')).toBe('tourism');
    expect(isPrimarySmartTool('civ_international_airport')).toBe(true);
    expect(getSmartCategoryForTool('civ_cruise_terminal')).toBe('tourism');
    expect(isPrimarySmartTool('civ_cruise_terminal')).toBe(true);
    expect(getSmartCategoryForTool('civ_tour_bus_depot')).toBe('tourism');
    expect(isPrimarySmartTool('civ_tour_bus_depot')).toBe(true);
    expect(getSmartCategoryForTool('civ_tour_bus_stop')).toBe('tourism');
    expect(isPrimarySmartTool('civ_tour_bus_stop')).toBe(true);
    expect(getSmartCategoryForTool('civ_grand_hotel')).toBe('tourism');
    expect(isPrimarySmartTool('civ_grand_hotel')).toBe(true);
    expect(getSmartCategoryForTool('civ_museum')).toBe('tourism');
    expect(isPrimarySmartTool('civ_museum')).toBe(false);
    expect(getSmartCategoryForTool('civ_roller_coaster')).toBe('tourism');
    expect(isPrimarySmartTool('civ_roller_coaster')).toBe(false);
    expect(getSmartCategoryForTool('civ_neon_casino')).toBe('tourism');
    expect(isPrimarySmartTool('civ_neon_casino')).toBe(false);
  });

  it('recommendSmartToolForTile suggests contextual smart fixes across terrain, traffic, utilities, crime, waste, and smog', () => {
    // Water / Deep Water -> Smart Road auto-bridges
    const waterRec = recommendSmartToolForTile(makeBaseTile({ terrain: 'water', elevation: 0 }), 2);
    expect(['civ_road', 'civ_ferry_terminal', 'civ_canal']).toContain(waterRec.tool);
    expect(waterRec.tool).toBe('civ_road');

    const deepWaterRec = recommendSmartToolForTile(
      makeBaseTile({ terrain: 'deep_water', elevation: 0 }),
      3
    );
    expect(deepWaterRec.tool).toBe('civ_road');

    // Mountain / Steep Hill (elev >= 3) -> Smart Road auto-bores mountain tunnel
    const mountainRec = recommendSmartToolForTile(
      makeBaseTile({ terrain: 'mountain', elevation: 4 }),
      2
    );
    expect(['civ_road', 'smooth_slope']).toContain(mountainRec.tool);
    expect(mountainRec.tool).toBe('civ_road');

    const steepHillRec = recommendSmartToolForTile(
      makeBaseTile({ terrain: 'hill', elevation: 3 }),
      1
    );
    expect(steepHillRec.tool).toBe('civ_road');

    // Congested street -> upgrade in place to a 4-lane avenue
    const congestedStreet = recommendSmartToolForTile(
      makeBaseTile({ structure: 'road', roadStyle: 'street', trafficLoad: 72 }),
      2
    );
    expect(congestedStreet.tool).toBe('civ_road');
    expect(congestedStreet.roadStyle).toBe('avenue_4lane');

    // Severe gridlock in Era 3+ -> Subway relief
    const gridlockEra3 = recommendSmartToolForTile(
      makeBaseTile({ structure: 'road', roadStyle: 'avenue_4lane', trafficLoad: 88 }),
      3
    );
    expect(gridlockEra3.tool).toBe('civ_subway');

    // Moderate junction congestion on already-wide boulevard -> Roundabout
    const junctionCongestion = recommendSmartToolForTile(
      makeBaseTile({ structure: 'road', roadStyle: 'avenue_4lane', trafficLoad: 70 }),
      2
    );
    expect(junctionCongestion.tool).toBe('civ_roundabout');

    // Utility shortages
    expect(
      recommendSmartToolForTile(
        makeBaseTile({ structure: 'house', missingUtility: 'water' }),
        2
      ).tool
    ).toBe('civ_aqueduct');
    expect(
      recommendSmartToolForTile(
        makeBaseTile({ structure: 'office_tower', missingUtility: 'power' }),
        3
      ).tool
    ).toBe('civ_power');
    expect(
      recommendSmartToolForTile(
        makeBaseTile({ structure: 'market', missingUtility: 'road' }),
        1
      ).tool
    ).toBe('civ_road');

    // Crime, Waste, Smog
    expect(
      recommendSmartToolForTile(makeBaseTile({ structure: 'market', crimeRisk: 62 }), 2).tool
    ).toBe('civ_police');
    expect(
      recommendSmartToolForTile(makeBaseTile({ structure: 'factory', wasteLoad: 60 }), 2).tool
    ).toBe('civ_sanitation');
    expect(
      recommendSmartToolForTile(makeBaseTile({ structure: 'factory', pollution: 52 }), 2).tool
    ).toBe('civ_park');

    // Bare road-adjacent grass -> Zone Residential
    expect(
      recommendSmartToolForTile(
        makeBaseTile({ terrain: 'grass', structure: 'none', roadWithin4: true }),
        1
      ).tool
    ).toBe('zone_res');
  });

  it('searchTools matches labels, descriptions, and keywords while reporting era unlock state', () => {
    expect(searchTools('')).toEqual([]);
    expect(searchTools('   ')).toEqual([]);

    const bridgeHits = searchTools('bridge', 2);
    expect(bridgeHits.map((h) => h.tool)).toContain('civ_road');
    expect(bridgeHits.map((h) => h.tool)).toContain('civ_drawbridge');

    const tunnelHits = searchTools('tunnel', 3);
    expect(tunnelHits.map((h) => h.tool)).toContain('civ_road');
    expect(tunnelHits.map((h) => h.tool)).toContain('civ_subway');

    const subwayEra1 = searchTools('subway', 1);
    const subLineEra1 = subwayEra1.find((h) => h.tool === 'civ_subway');
    expect(subLineEra1).toBeDefined();
    expect(subLineEra1?.unlocked).toBe(false);

    const subwayEra3 = searchTools('subway', 3);
    expect(subwayEra3.find((h) => h.tool === 'civ_subway')?.unlocked).toBe(true);

    expect(searchTools('power', 2).map((h) => h.tool)).toContain('civ_power');
    expect(searchTools('wonder', 3).map((h) => h.tool)).toContain('civ_wonder');
    expect(searchTools('wonder', 3).map((h) => h.tool)).toContain('civ_solar_colossus');
    expect(searchTools('dragon', 2)[0]?.tool).toBe('spawn_dragon');
    expect(searchTools('hospital', 1)[0]?.tool).toBe('civ_hospital');
    expect(searchTools('airport', 3).map((h) => h.tool)).toContain('civ_regional_airport');
    expect(searchTools('airport', 3).map((h) => h.tool)).toContain('civ_international_airport');
    expect(searchTools('cruise', 2).map((h) => h.tool)).toContain('civ_cruise_terminal');
    expect(searchTools('tour bus', 2).map((h) => h.tool)).toContain('civ_tour_bus_depot');
    expect(searchTools('tour bus', 2).map((h) => h.tool)).toContain('civ_tour_bus_stop');
    expect(searchTools('hotel', 2).map((h) => h.tool)).toContain('civ_grand_hotel');
  });

  it('index.html exposes 8 rail categories, keeps all 212 data-tool buttons, and houses secondary tools inside .smart-subpalette drawers', async () => {
    const fsMod = (await import('node:fs' as string)) as {
      readFileSync(filePath: string, encoding: string): string;
    };
    const html = fsMod.readFileSync(`${REPO_ROOT}index.html`, 'utf8');

    const toolbarStart = html.indexOf('<div id="build-toolbar"');
    const asideEnd = html.indexOf('</aside>', toolbarStart);
    expect(toolbarStart).toBeGreaterThan(0);
    expect(asideEnd).toBeGreaterThan(toolbarStart);
    const toolbarHtml = html.slice(toolbarStart, asideEnd);

    // Exactly 8 category rail buttons
    const railCats = [...toolbarHtml.matchAll(/data-rail-cat="([^"]+)"/g)].map((m) => m[1]);
    expect(railCats).toEqual(SMART_CATEGORY_ORDER);

    // All data-tool buttons present inside #build-toolbar with no duplicates
    const htmlTools = [...toolbarHtml.matchAll(/data-tool="([^"]+)"/g)].map((m) => m[1] as ToolId);
    // Demolish (smite_clear) is listed twice on purpose: in Inspect and in Roads. Every other tool appears once.
    expect(htmlTools.length).toBe(241); // +1 [feat-resource-deposits-fish-game] (civ_hunting_lodge), +1 [feat-resource-deposits-oil] (civ_refinery), +16 [feat-city-gameplay-infra] +14 transit-engineering +6 [clean-tech-megaprojects] +9 [feat-living-waterfronts] +1 War Memorial +1 [feat-resource-deposits] +1 [feat-resource-deposits-oil]
    expect(new Set(htmlTools).size).toBe(240); // +1 [feat-resource-deposits-fish-game] (civ_hunting_lodge), +1 [feat-resource-deposits-oil] (civ_refinery)
    expect(htmlTools.filter((t) => t === 'smite_clear')).toHaveLength(2);
    for (const tid of Object.keys(TOOL_DEFS) as ToolId[]) {
      expect(htmlTools).toContain(tid);
    }

    // Strip <details class="smart-subpalette">...</details> blocks to inspect upfront primary buttons
    const withoutSubpalettes = toolbarHtml.replace(
      /<details class="smart-subpalette">[\s\S]*?<\/details>/g,
      ''
    );
    const primaryHtmlTools = [...withoutSubpalettes.matchAll(/data-tool="([^"]+)"/g)].map(
      (m) => m[1] as ToolId
    );
    // Unique tools: Demolish has an upfront button in both Inspect and Roads.
    expect(new Set(primaryHtmlTools).size).toBeLessThanOrEqual(43);
    expect(new Set(primaryHtmlTools)).toEqual(new Set(PRIMARY_SMART_TOOLS));

    // Required sub-palettes & static IDs remain intact
    const subpaletteCount = (toolbarHtml.match(/<details class="smart-subpalette">/g) ?? []).length;
    expect(subpaletteCount).toBeGreaterThanOrEqual(7);
    expect(toolbarHtml).toContain('id="rail-btn-tourism"');
    expect(toolbarHtml).toContain('id="flyout-tourism"');
    expect(toolbarHtml).toContain('id="btn-flyout-theme-park-studio"');
    expect(toolbarHtml).toContain('id="btn-flyout-coaster-designer"');
    expect(html).toContain('data-lb-mode="tour_bus"');
    expect(html).toContain('data-overlay="tourism"');
    expect(toolbarHtml).toContain('id="tool-quick-search"');
    expect(toolbarHtml).toContain('id="tool-search-results"');
    expect(toolbarHtml).toContain('id="brush-size-toolbar"');
    expect(toolbarHtml).toContain('id="density-toolbar"');
    expect(toolbarHtml).toContain('id="road-style-card"');
    expect(toolbarHtml).toContain('id="road-style-toolbar"');
    expect(toolbarHtml).toContain('id="road-autozone-toolbar"');
    expect(toolbarHtml).toContain('id="btn-road-ring-mode"');
    expect(toolbarHtml).toContain('id="military-command-card"');
    expect(toolbarHtml).toContain('id="military-toolbar"');
    expect(toolbarHtml).toContain('id="mil-relics-toolbar"');
    expect(toolbarHtml).toContain('id="flyout-btn-follow-cam"');
    expect(toolbarHtml).toContain('id="flyout-btn-photo-mode"');
    expect(html).toMatch(/<input id="autogrid-switch" type="checkbox" switch \/>/);
    expect(html).toMatch(/<input id="problem-badges-switch" type="checkbox" switch checked \/>/);
    expect(html).toMatch(/<dialog id="dilemma-dialog" closedby="none"/);

    // Verify per-category tool counts match SMART_CATEGORIES
    for (const catId of SMART_CATEGORY_ORDER) {
      const flyoutMarker = `id="flyout-${catId}"`;
      expect(toolbarHtml).toContain(flyoutMarker);
      expect(SMART_CATEGORIES[catId].allTools.length).toBeGreaterThan(0);
    }
  });

  it('HudView auto-expands closed .smart-subpalette drawers, filters quick search, and triggers Smart Fix clicks', () => {
    class MockEl {
      public id: string;
      public textContent = '';
      public innerHTML = '';
      public className = '';
      public hidden = false;
      public disabled = false;
      public checked = false;
      public open = false;
      public value = '';
      public title = '';
      public childElementCount = 0;
      public dataset: Record<string, string> = {};
      public attrs = new Map<string, string>();
      public listeners = new Map<string, Array<(e: unknown) => void>>();
      public style = { width: '', background: '', borderColor: '', setProperty: () => {} };
      public parentSubpalette: MockEl | null = null;
      public parentFlyout: MockEl | null = null;
      public clickCount = 0;

      constructor(id: string) {
        this.id = id;
      }
      public setAttribute(k: string, v: string) {
        this.attrs.set(k, v);
      }
      public getAttribute(k: string) {
        return this.attrs.get(k) ?? null;
      }
      public hasAttribute(k: string) {
        return this.attrs.has(k);
      }
      public removeAttribute(k: string) {
        this.attrs.delete(k);
      }
      public addEventListener(type: string, fn: (e: unknown) => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      public dispatch(type: string, extra: Record<string, unknown> = {}) {
        for (const fn of this.listeners.get(type) ?? []) {
          fn({ target: this, preventDefault: () => {}, ...extra });
        }
      }
      public closest(sel: string): MockEl | null {
        if (sel === 'details.smart-subpalette') return this.parentSubpalette;
        if (sel === '.rail-flyout') return this.parentFlyout;
        if (sel === 'button[data-search-tool]' && this.dataset.searchTool) return this;
        if (sel === 'button[data-smart-tool]' && this.dataset.smartTool) return this;
        return null;
      }
      public click() {
        this.clickCount++;
      }
      public querySelectorAll() {
        return [];
      }
      public querySelector() {
        return null;
      }
    }

    const els = new Map<string, MockEl>();
    const getEl = (id: string) => {
      let el = els.get(id);
      if (!el) {
        el = new MockEl(id);
        els.set(id, el);
      }
      return el;
    };

    const zonesFlyout = new MockEl('flyout-zones');
    const architectDrawer = new MockEl('architect-details');
    architectDrawer.open = false;

    const factoryBtn = new MockEl('btn-factory');
    factoryBtn.dataset.tool = 'civ_factory';
    factoryBtn.parentSubpalette = architectDrawer;
    factoryBtn.parentFlyout = zonesFlyout;

    const powerBtn = new MockEl('btn-power');
    powerBtn.dataset.tool = 'civ_power';

    const subwayBtn = new MockEl('btn-subway');
    subwayBtn.dataset.tool = 'civ_subway';

    const avenueStyleBtn = new MockEl('btn-style-avenue');
    avenueStyleBtn.dataset.roadStyle = 'avenue_4lane';

    const railBtns = SMART_CATEGORY_ORDER.map((cat) => {
      const b = new MockEl(`rail-btn-${cat}`);
      b.dataset.railCat = cat;
      return b;
    });

    const toolBtns = [factoryBtn, powerBtn, subwayBtn];

    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document: unknown }).document = {
      getElementById: (id: string) => getEl(id),
      querySelectorAll: (sel: string) => {
        if (sel === '#build-toolbar button[data-tool]') return toolBtns;
        if (sel === '.icon-rail button[data-rail-cat]') return railBtns;
        return [];
      },
      querySelector: (sel: string) => {
        const toolMatch = sel.match(/data-tool="([^"]+)"/);
        if (toolMatch) return toolBtns.find((b) => b.dataset.tool === toolMatch[1]) ?? null;
        const styleMatch = sel.match(/data-road-style="([^"]+)"/);
        if (styleMatch && styleMatch[1] === 'avenue_4lane') return avenueStyleBtn;
        return null;
      },
    };

    try {
      const world = new WorldState('living_pantheon', 2026);
      world.getChosenCiv().era = 2;
      const hud = new HudView();

      // 1) Selecting civ_factory auto-opens its closed .smart-subpalette and highlights zones rail button
      expect(architectDrawer.open).toBe(false);
      hud.syncToolSelection('civ_factory', world);
      expect(architectDrawer.open).toBe(true);
      expect(factoryBtn.getAttribute('aria-pressed')).toBe('true');
      expect(railBtns.find((r) => r.dataset.railCat === 'zones')?.dataset.activeCat).toBe('true');

      // 2) Typing into #tool-quick-search renders clickable results and selects the tool
      const searchInput = getEl('tool-quick-search');
      searchInput.value = 'subway';
      searchInput.dispatch('input');
      expect(getEl('tool-search-results').innerHTML).toContain('data-search-tool="civ_subway"');

      const fakeSearchHit = new MockEl('hit-subway');
      fakeSearchHit.dataset.searchTool = 'civ_subway';
      getEl('tool-search-results').dispatch('click', { target: fakeSearchHit });
      expect(subwayBtn.clickCount).toBe(1);

      // 3) Inspecting an unpowered building renders Smart Fix pill and clicking selects civ_power
      const tile = world.tiles[20][20];
      tile.structure = 'office_tower';
      tile.ownerCivId = world.chosenCivId;
      tile.buildProgress = 100;
      tile.missingUtility = 'power';
      hud.updateInspector(tile, world, false);
      expect(getEl('tile-inspector').innerHTML).toContain('Smart Fix');
      expect(getEl('tile-inspector').innerHTML).toContain('data-smart-tool="civ_power"');

      const fakeSmartPill = new MockEl('pill-power');
      fakeSmartPill.dataset.smartTool = 'civ_power';
      getEl('tile-inspector').dispatch('click', { target: fakeSmartPill });
      expect(powerBtn.clickCount).toBe(1);

      // 4) Smart Fix with roadStyle triggers the road-style toolbar button directly
      const fakeRoadPill = new MockEl('pill-avenue');
      fakeRoadPill.dataset.smartTool = 'civ_road';
      fakeRoadPill.dataset.smartRoadStyle = 'avenue_4lane';
      getEl('tile-inspector').dispatch('click', { target: fakeRoadPill });
      expect(avenueStyleBtn.clickCount).toBe(1);
    } finally {
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document: unknown }).document = prevDoc;
    }
  });
});
