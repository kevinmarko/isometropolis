import { beforeAll, describe, expect, it } from 'vitest';
import type { ToolId } from '../types.ts';
import { HudView } from '../ui/hud.ts';
import { DEFAULT_TOOL, escapeAction, toolAfterButtonClick, type EscapeContext } from '../ui/toolSelection.ts';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);

// node:fs through a dynamic import, as the other source-reading tests do (the app tsconfig has no node types).
let readFileSync: (filePath: string, encoding: string) => string;
beforeAll(async () => {
  const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
  readFileSync = fsMod.readFileSync;
});

/** Every data-tool button inside #build-toolbar, in page order. */
function toolbarToolIds(): ToolId[] {
  const html = readFileSync(`${REPO_ROOT}index.html`, 'utf8');
  const start = html.indexOf('<div id="build-toolbar"');
  const end = html.indexOf('</aside>', start);
  return [...html.slice(start, end).matchAll(/data-tool="([^"]+)"/g)].map((m) => m[1] as ToolId);
}

const IDLE: EscapeContext = {
  photoMode: false,
  tourActive: false,
  following: false,
  dragging: false,
  cardVisible: false,
  activeTool: DEFAULT_TOOL,
  hasSelection: false,
};

/** Drive the two deselect rules the way main.ts does: a toolbar click, or Escape until nothing is left. */
function click(active: ToolId, clicked: ToolId): ToolId {
  return toolAfterButtonClick(active, clicked);
}
function pressEscape(active: ToolId, extra: Partial<EscapeContext> = {}): { tool: ToolId; steps: string[] } {
  let ctx: EscapeContext = { ...IDLE, ...extra, activeTool: active };
  const steps: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = escapeAction(ctx);
    if (a === 'none') break;
    steps.push(a);
    if (a === 'cancel-drag') ctx = { ...ctx, dragging: false };
    else if (a === 'deselect-tool') ctx = { ...ctx, activeTool: DEFAULT_TOOL };
    else if (a === 'clear-selection') ctx = { ...ctx, hasSelection: false };
    else if (a === 'close-card') ctx = { ...ctx, cardVisible: false };
    else if (a === 'stop-follow' || a === 'release-follow') ctx = { ...ctx, following: false };
    else if (a === 'skip-tour') ctx = { ...ctx, tourActive: false };
    else if (a === 'exit-photo') ctx = { ...ctx, photoMode: false };
  }
  return { tool: ctx.activeTool, steps };
}

describe('Tool deselect: every toolbar tool can be turned off', () => {
  let tools: ToolId[] = [];
  let buildTools: ToolId[] = [];
  beforeAll(() => {
    tools = toolbarToolIds();
    buildTools = tools.filter((t) => t !== DEFAULT_TOOL);
  });

  it('reads the full toolbar (Smart Road included)', () => {
    // Demolish (smite_clear) has a button in both Inspect and Roads, so count unique tools.
    expect(new Set(tools).size).toBe(240); // +1 [feat-resource-deposits-fish-game] (civ_hunting_lodge), +1 [feat-resource-deposits-oil] (civ_refinery), +16 [feat-city-gameplay-infra], +14 [feat-transit-engineering], +6 [clean-tech-megaprojects], +9 [feat-living-waterfronts], +1 War Memorial +1 [feat-resource-deposits] +1 [feat-resource-deposits-oil]
    expect(tools).toContain('civ_road');
    expect(tools).toContain(DEFAULT_TOOL);
  });

  it('clicking the active tool button again returns to Inspect, for every tool', () => {
    for (const t of buildTools) {
      const armed = click(DEFAULT_TOOL, t);
      expect(armed, t).toBe(t);
      expect(click(armed, t), t).toBe(DEFAULT_TOOL);
    }
    // Inspect is the idle mode: clicking it again keeps it, never "deselects" into nothing.
    expect(click(DEFAULT_TOOL, DEFAULT_TOOL)).toBe(DEFAULT_TOOL);
  });

  it('picking another tool, or the Inspect button, replaces the active tool, for every tool', () => {
    for (let i = 0; i < buildTools.length; i++) {
      const t = buildTools[i];
      const other = buildTools[(i + 1) % buildTools.length];
      expect(click(t, other), `${t} -> ${other}`).toBe(other);
      expect(click(t, DEFAULT_TOOL), `${t} -> inspect`).toBe(DEFAULT_TOOL);
    }
  });

  it('Escape returns every tool to Inspect', () => {
    for (const t of buildTools) {
      expect(escapeAction({ ...IDLE, activeTool: t }), t).toBe('deselect-tool');
      expect(pressEscape(t).tool, t).toBe(DEFAULT_TOOL);
    }
    expect(escapeAction(IDLE)).toBe('none');
  });

  it('Escape peels one layer per press: drag, then tool, then the pinned tile', () => {
    // Building with Smart Road pins the clicked tile; the tool must go before the selection, not stay behind it.
    expect(pressEscape('civ_road', { dragging: true, hasSelection: true }).steps).toEqual([
      'cancel-drag',
      'deselect-tool',
      'clear-selection',
    ]);
    // Inspect with a pinned tile: only the selection to clear.
    expect(pressEscape(DEFAULT_TOOL, { hasSelection: true }).steps).toEqual(['clear-selection']);
    // Follow-cam and photo mode still come first, as before.
    expect(pressEscape('civ_rail', { following: true }).steps).toEqual(['stop-follow', 'deselect-tool']);
    expect(pressEscape('zone_res', { photoMode: true }).steps).toEqual(['exit-photo', 'deselect-tool']);
    expect(pressEscape('civ_road', { tourActive: true, following: true }).steps).toEqual([
      'release-follow',
      'skip-tour',
      'deselect-tool',
    ]);
  });

  it('main.ts wires the toolbar click and Escape through these rules', () => {
    const src = readFileSync(`${REPO_ROOT}src/main.ts`, 'utf8');
    const toolbar = src.slice(src.indexOf("getElementById('build-toolbar')"), src.indexOf("getElementById('brush-size-toolbar')"));
    expect(toolbar).toContain('selectTool(toolAfterButtonClick(activeTool, tid))');
    expect(src).toContain('escapeAction({');
    expect(src).toContain("case 'deselect-tool':");
    // Escape with focus still on the tool button inside its open flyout must not be swallowed.
    expect(src).toMatch(/escapeFromFlyout = e\.key === 'Escape' && !!activeEl\?\.closest\('\.rail-flyout'\)/);
  });

  it('Quick Find / Smart Fix only select: they do not click (and so toggle off) a tool that is already active', () => {
    const mkBtn = (tool: string, pressed: boolean) => {
      const attrs = new Map<string, string>([['aria-pressed', String(pressed)]]);
      return {
        dataset: { tool },
        clicks: 0,
        getAttribute: (k: string) => attrs.get(k) ?? null,
        click() {
          this.clicks++;
        },
      };
    };
    const roadBtn = mkBtn('civ_road', true);
    const powerBtn = mkBtn('civ_power', false);
    const stub = {
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: (sel: string) =>
        sel.includes('"civ_road"') ? roadBtn : sel.includes('"civ_power"') ? powerBtn : null,
    };
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document: unknown }).document = stub;
    try {
      const hud = Object.create(HudView.prototype) as HudView;
      (hud as unknown as { toolBtnCache: Map<string, unknown> }).toolBtnCache = new Map();
      expect(hud.activateSmartToolChoice('civ_road')).toBe(true);
      expect(roadBtn.clicks).toBe(0);
      expect(hud.activateSmartToolChoice('civ_power')).toBe(true);
      expect(powerBtn.clicks).toBe(1);
    } finally {
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document: unknown }).document = prevDoc;
    }
  });
});
