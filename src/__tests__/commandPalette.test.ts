import { describe, expect, it, vi } from 'vitest';
import {
  CommandRegistry,
  collectProblemSpots,
  createDefaultCommandRegistry,
  fuzzyScore,
  searchCommands,
  type CommandEntry,
  type PaletteLensId,
  type ProblemSpotSummary,
} from '../app/commandRegistry.ts';
import { OVERLAY_DEFS, TOOL_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE, type Coord, type OverlayMode, type ToolId } from '../types.ts';
import { highlightLabel } from '../ui/commandPalette.ts';

function makeEntry(overrides: Partial<CommandEntry> & Pick<CommandEntry, 'id' | 'label' | 'category'>): CommandEntry {
  return {
    run: () => {},
    ...overrides,
  };
}

describe('fuzzyScore', () => {
  it('returns 0 for empty queries or non-matching text', () => {
    expect(fuzzyScore('', 'Smart Road')).toBe(0);
    expect(fuzzyScore('   ', 'Smart Road')).toBe(0);
    expect(fuzzyScore('zzz', 'Smart Road')).toBe(0);
    expect(fuzzyScore('road', '')).toBe(0);
  });

  it('strictly ranks exact match > exact prefix > word-boundary match > substring > subsequence', () => {
    const exact = fuzzyScore('road', 'Road');
    const prefix = fuzzyScore('road', 'Roadway Bridge');
    const wordBoundary = fuzzyScore('road', 'Smart Road');
    const substring = fuzzyScore('road', 'Broadleaf Park');
    const subsequence = fuzzyScore('road', 'Regional Outpost Depot');

    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(wordBoundary);
    expect(wordBoundary).toBeGreaterThan(substring);
    expect(substring).toBeGreaterThan(subsequence);
    expect(subsequence).toBeGreaterThan(0);
  });

  it('handles multi-word queries cleanly and requires every word to match', () => {
    const exactPhrase = fuzzyScore('grand central', 'Grand Central Terminal');
    const reordered = fuzzyScore('central grand', 'Grand Central Terminal');
    const partialMiss = fuzzyScore('grand submarine', 'Grand Central Terminal');

    expect(exactPhrase).toBeGreaterThan(reordered);
    expect(reordered).toBeGreaterThan(0);
    expect(partialMiss).toBe(0);
  });

  it('is deterministic across repeated invocations', () => {
    const first = fuzzyScore('sol col', 'Solar Colossus');
    const second = fuzzyScore('sol col', 'Solar Colossus');
    expect(first).toBe(second);
    expect(first).toBeGreaterThan(0);
  });
});

describe('searchCommands', () => {
  const sample: CommandEntry[] = [
    makeEntry({ id: 'tool:road', label: 'Smart Road', category: 'tool', keywords: ['street', 'corridor'] }),
    makeEntry({ id: 'tool:road_roundabout', label: 'Roadside Plaza', category: 'tool' }),
    makeEntry({ id: 'overlay:traffic', label: 'Traffic Overlay', category: 'overlay', keywords: ['congestion'] }),
    makeEntry({ id: 'problem:power', label: 'Unpowered Buildings (4)', category: 'problem', priority: 84 }),
    makeEntry({ id: 'panel:city-hall', label: 'Open City Hall', category: 'panel', priority: 60 }),
    makeEntry({ id: 'action:save', label: 'Save World', category: 'action', priority: 58 }),
    makeEntry({ id: 'district:1', label: 'Harbor Quarter', category: 'district', priority: 25 }),
    makeEntry({ id: 'landmark:wonder', label: 'Grand Colosseum', category: 'landmark', priority: 50 }),
  ];

  it('returns deterministic default category order when query is empty', () => {
    const results = searchCommands(sample, '', 20);
    expect(results.map((r) => r.category)).toEqual([
      'problem',
      'panel',
      'action',
      'district',
      'landmark',
      'overlay',
      'tool',
      'tool',
    ]);
  });

  it('respects the limit and category filter', () => {
    expect(searchCommands(sample, '', 3)).toHaveLength(3);
    expect(searchCommands(sample, '', 10, 'tool').map((e) => e.id)).toEqual(['tool:road_roundabout', 'tool:road']);
    expect(searchCommands(sample, 'traffic', 10, 'overlay').map((e) => e.id)).toEqual(['overlay:traffic']);
    expect(searchCommands(sample, 'traffic', 10, 'tool')).toEqual([]);
  });

  it('ranks prefix matches above word-boundary matches and supports cross-field multi-word queries', () => {
    const roadHits = searchCommands(sample, 'road', 10);
    expect(roadHits[0].id).toBe('tool:road_roundabout'); // exact prefix
    expect(roadHits[1].id).toBe('tool:road'); // word-boundary match

    // Cross-field multi-word query: "overlay congestion" matches category/label + keyword
    const crossField = searchCommands(sample, 'overlay congestion', 10);
    expect(crossField.map((e) => e.id)).toEqual(['overlay:traffic']);
  });
});

describe('CommandRegistry with live WorldState', () => {
  function setupLiveWorld() {
    const state = new WorldState('living_pantheon', 12345);
    const chosen = state.getChosenCiv();

    // Paint a named player district around (10, 10)
    const district = state.createDistrict(chosen.id, 'Old Town Arts');
    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        state.tiles[10 + dy][10 + dx].ownerCivId = chosen.id;
        state.tiles[10 + dy][10 + dx].districtId = district.id;
      }
    }

    // Place a landmark (international airport) and a mega-wonder (solar_colossus)
    const airportTile = state.tiles[20][20];
    airportTile.ownerCivId = chosen.id;
    airportTile.structure = 'international_airport';
    airportTile.multiTileOrigin = undefined;
    airportTile.buildProgress = 100;

    const wonderTile = state.tiles[24][24];
    wonderTile.ownerCivId = chosen.id;
    wonderTile.structure = 'solar_colossus';
    wonderTile.multiTileOrigin = undefined;
    wonderTile.buildProgress = 100;

    const gcTile = state.tiles[28][28];
    gcTile.ownerCivId = chosen.id;
    gcTile.structure = 'grand_central';
    gcTile.multiTileOrigin = undefined;
    gcTile.buildProgress = 100;

    // Seed active problem spots (unpowered + plague)
    const powerTile = state.tiles[32][32];
    powerTile.ownerCivId = chosen.id;
    powerTile.structure = 'house';
    powerTile.missingUtility = 'power';

    const plagueTile = state.tiles[34][34];
    plagueTile.ownerCivId = chosen.id;
    plagueTile.structure = 'house';
    plagueTile.plagueTimer = 8;

    return { state, district };
  }

  it('indexes all tools, overlays, 3D lenses, districts, landmarks, problem spots, and panels/actions', () => {
    const { state, district } = setupLiveWorld();
    const selectTool = vi.fn<(tool: ToolId) => void>();
    const toggleOverlay = vi.fn<(mode: OverlayMode) => void>();
    const toggle3DLens = vi.fn<(lens: PaletteLensId) => void>();
    const focusDistrict = vi.fn<(id: number, centroid: Coord | null) => void>();
    const focusTile = vi.fn<(x: number, y: number, opts?: { inspect?: boolean }) => void>();
    const focusProblemSpot = vi.fn<(spot: ProblemSpotSummary) => void>();
    const openCityHall = vi.fn();
    const saveWorld = vi.fn();
    const togglePhotoMode = vi.fn();
    const startTour = vi.fn();

    const registry = createDefaultCommandRegistry({
      getState: () => state,
      selectTool,
      toggleOverlay,
      getCurrentOverlay: () => 'none',
      toggle3DLens,
      get3DLensFlags: () => ({ traffic: false, landValue: false, pollution: false, transit: true }),
      focusDistrict,
      focusTile,
      focusProblemSpot,
      actions: {
        openCityHall,
        openWorldMap: vi.fn(),
        openBlueprints: vi.fn(),
        saveWorld,
        togglePhotoMode,
        toggleFollowCam: vi.fn(),
        toggleUnderground: vi.fn(),
        openLineBuilder: vi.fn(),
        toggleDraftPlan: vi.fn(),
        startTour,
      },
    });

    const all = registry.getEntries();

    // Every TOOL_DEFS entry is present
    const toolEntries = all.filter((e) => e.category === 'tool');
    expect(toolEntries.length).toBe(Object.keys(TOOL_DEFS).length);

    // Every OVERLAY_DEFS entry + 4 3D lenses are present
    const overlayEntries = all.filter((e) => e.category === 'overlay');
    expect(overlayEntries.length).toBe(OVERLAY_DEFS.length + 4);
    expect(overlayEntries.find((e) => e.id === 'lens:transit')?.badge).toBe('On');

    // Player district appears and runs focusDistrict with centroid inside painted 3x3
    const districtHit = registry.search('Old Town Arts', 10, 'district')[0];
    expect(districtHit?.id).toBe(`district:${district.id}`);
    districtHit.run();
    expect(focusDistrict).toHaveBeenCalledTimes(1);
    const [calledId, centroid] = focusDistrict.mock.calls[0];
    expect(calledId).toBe(district.id);
    expect(centroid).not.toBeNull();
    expect(centroid!.x).toBeGreaterThanOrEqual(10);
    expect(centroid!.x).toBeLessThanOrEqual(12);
    expect(centroid!.y).toBeGreaterThanOrEqual(10);
    expect(centroid!.y).toBeLessThanOrEqual(12);

    // Landmarks (town hall, international airport, solar colossus, grand central) are searchable & inspectable
    const airportHit = registry.search('international airport', 10, 'landmark')[0];
    expect(airportHit?.id).toBe('landmark:international_airport:20:20');
    airportHit.run();
    expect(focusTile).toHaveBeenCalledWith(20, 20, { inspect: true });

    const colossusHit = registry.search('solar colossus', 10, 'landmark')[0];
    expect(colossusHit?.id).toBe('landmark:solar_colossus:24:24');

    const gcHit = registry.search('grand central', 10, 'landmark')[0];
    expect(gcHit?.id).toBe('landmark:grand_central:28:28');

    const townHallHits = registry.search('town hall', 10, 'landmark');
    expect(townHallHits.length).toBeGreaterThanOrEqual(1);

    // Active problem spots found via problemSpots.ts and execute focusProblemSpot
    const spots = collectProblemSpots(state);
    expect(spots.some((s) => s.problemKind === 'power' && s.coord.x === 32 && s.coord.y === 32)).toBe(true);
    expect(spots.some((s) => s.problemKind === 'plague' && s.coord.x === 34 && s.coord.y === 34)).toBe(true);

    const powerProblem = registry.search('unpowered', 10, 'problem')[0];
    expect(powerProblem).toBeDefined();
    powerProblem.run();
    expect(focusProblemSpot).toHaveBeenCalledTimes(1);
    expect(focusProblemSpot.mock.calls[0][0].problemKind).toBe('power');

    // Executing tools, overlays, 3D lenses, panels, and actions invokes their callbacks
    registry.search('smart road', 5, 'tool')[0].run();
    expect(selectTool).toHaveBeenCalledWith('civ_road');

    registry.search('civic overlay', 5, 'overlay')[0].run();
    expect(toggleOverlay).toHaveBeenCalledWith('civic');

    registry.search('3d lens traffic', 5, 'overlay')[0].run();
    expect(toggle3DLens).toHaveBeenCalledWith('traffic');

    registry.search('city hall', 5, 'panel')[0].run();
    expect(openCityHall).toHaveBeenCalledTimes(1);

    registry.search('save world', 5, 'action')[0].run();
    expect(saveWorld).toHaveBeenCalledTimes(1);

    registry.search('photo mode', 5, 'action')[0].run();
    expect(togglePhotoMode).toHaveBeenCalledTimes(1);

    registry.search('guided tour', 5, 'action')[0].run();
    expect(startTour).toHaveBeenCalledTimes(1);
  });

  it('supports custom provider registration and unregistration (B2/B3 extension hook)', () => {
    const registry = new CommandRegistry();
    const runWhy = vi.fn();
    const runCharts = vi.fn();

    const disposeWhy = registry.registerProvider(() => [
      {
        id: 'panel:why-inspector',
        label: 'Open Why? Diagnostics Panel',
        category: 'panel',
        keywords: ['why', 'diagnostics', 'explain'],
        run: runWhy,
      },
    ]);
    registry.registerProvider(() => [
      {
        id: 'panel:history-charts',
        label: 'Open City History Charts',
        category: 'panel',
        keywords: ['history', 'charts', 'graphs', 'trends'],
        run: runCharts,
      },
    ]);

    const whyHits = registry.search('why diag', 10);
    expect(whyHits).toHaveLength(1);
    expect(whyHits[0].id).toBe('panel:why-inspector');
    whyHits[0].run();
    expect(runWhy).toHaveBeenCalledTimes(1);

    const chartHits = registry.search('history charts', 10);
    expect(chartHits).toHaveLength(1);
    chartHits[0].run();
    expect(runCharts).toHaveBeenCalledTimes(1);

    // Unregistering removes only that provider's entries
    disposeWhy();
    expect(registry.search('why diag', 10)).toHaveLength(0);
    expect(registry.search('history charts', 10)).toHaveLength(1);
  });

  it('deduplicates multi-tile landmarks so only primary origin tiles appear', () => {
    const state = new WorldState('living_pantheon', 777);
    const chosen = state.getChosenCiv();
    const ox = Math.min(MAP_SIZE - 5, 16);
    const oy = Math.min(MAP_SIZE - 5, 16);

    for (let dy = 0; dy < 3; dy++) {
      for (let dx = 0; dx < 3; dx++) {
        const t = state.tiles[oy + dy][ox + dx];
        t.ownerCivId = chosen.id;
        t.structure = 'poseidon_harbor';
        t.multiTileOrigin = { x: ox, y: oy };
        t.buildProgress = 100;
      }
    }

    const registry = createDefaultCommandRegistry({
      getState: () => state,
      selectTool: () => {},
      toggleOverlay: () => {},
      focusDistrict: () => {},
      focusTile: () => {},
    });

    const hits = registry.search('poseidon', 20, 'landmark');
    expect(hits).toHaveLength(1);
    expect(hits[0].id).toBe(`landmark:poseidon_harbor:${ox}:${oy}`);
  });
});

describe('highlightLabel & special-character query safety', () => {
  it('escapes HTML/XSS payloads safely while highlighting matches', () => {
    const html = highlightLabel('<script>alert("xss")</script> & \'Road\'', 'road');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;<mark class="cmd-match">Road</mark>&#39;');
  });

  it('does not leave stray partial subsequence highlights for non-matching tokens', () => {
    // "congestion" matches a keyword rather than the label "Traffic Overlay"; its letters must not partially highlight "Traffic".
    const html = highlightLabel('Traffic Overlay', 'overlay congestion');
    expect(html).toBe('Traffic <mark class="cmd-match">Overlay</mark>');

    // Token with zero full subsequence match highlights nothing
    expect(highlightLabel('Smart Road', 'xzq')).toBe('Smart Road');
  });

  it('handles regex metacharacter queries safely without throwing', () => {
    const metaQuery = '[(*+?\\';
    expect(() => fuzzyScore(metaQuery, 'Smart Road [1]')).not.toThrow();
    expect(fuzzyScore(metaQuery, 'Smart Road [1]')).toBe(0);
    expect(fuzzyScore('[1]', 'Smart Road [1]')).toBeGreaterThan(0);

    const entries: CommandEntry[] = [
      makeEntry({ id: 'a', label: 'Road (1×1) [Alt+R]', category: 'tool' }),
      makeEntry({ id: 'b', label: 'Simple Plaza', category: 'tool' }),
    ];
    expect(() => searchCommands(entries, metaQuery, 10)).not.toThrow();
    expect(searchCommands(entries, '(1×1)', 10).map((e) => e.id)).toEqual(['a']);

    const hl = highlightLabel('Road (1×1) [Alt+R]', '[(*+?\\');
    expect(hl).toBe('Road (1×1) [Alt+R]');
  });
});
