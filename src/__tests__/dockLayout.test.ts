/**
 * The right dock's layout, read from `index.html`, `src/style.css` and `src/ui/panel.css` as text (no DOM): a health
 * strip, then the Problems / Layers / Inspect tabs, each pane holding what it should, every id the old dock had still
 * there exactly once, and the dock width coming from one CSS variable.
 */
import { beforeAll, describe, expect, it } from 'vitest';
// @ts-ignore vite ?raw import (no vite/client types in this tsconfig)
import html from '../../index.html?raw';

// CSS read from disk: a `?raw` CSS import comes back empty under vitest's CSS handling.
const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
let styleCss = '';
let panelCss = '';
beforeAll(async () => {
  const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
  styleCss = fsMod.readFileSync(`${REPO_ROOT}src/style.css`, 'utf8');
  panelCss = fsMod.readFileSync(`${REPO_ROOT}src/ui/panel.css`, 'utf8');
});

/** Every id in the right dock before the tabs (index.html lines 1264-1397 at the time); none may be lost or doubled. */
const DOCK_IDS = [
  'autobuild-switch',
  'btn-focus-capital',
  'census-details',
  'chosen-card-title',
  'city-census-panel',
  'city-growth-advisor',
  'civ-standings-mini',
  'doctrine-toolbar',
  'empire-telemetry-row',
  'era-progress-bar',
  'era-progress-label',
  'growth-appeal-label',
  'growth-balance-strip',
  'growth-build-list',
  'growth-rate-badge',
  'legend-grad',
  'legend-high',
  'legend-low',
  'minimap-canvas',
  'overlay-legend',
  'overlay-toolbar',
  'problem-badges-switch',
  'prog-city-appeal',
  'rci-demand-bar',
  'regional-details',
  'regional-telemetry-mini',
  'service-kind-picker',
  'standings-details',
  'tile-inspector',
  'utility-layer-picker',
];

const count = (hay: string, needle: string): number => hay.split(needle).length - 1;

/** The markup from `start` (an opening-tag marker) up to `end` (the next section's marker). */
function between(start: string, end: string): string {
  const a = html.indexOf(start);
  expect(a, `${start} is in index.html`).toBeGreaterThanOrEqual(0);
  const b = html.indexOf(end, a + start.length);
  expect(b, `${end} follows ${start}`).toBeGreaterThan(a);
  return html.slice(a, b);
}

const dockOpen = 'class="right-dock"';
const tablist = 'class="dock-tabs"';
const paneProblems = 'id="dock-pane-problems"';
const paneLayers = 'id="dock-pane-layers"';
const paneInspect = 'id="dock-pane-inspect"';
const dockClose = '</aside>';

describe('right dock layout', () => {
  it('keeps every id the old dock had, exactly once', () => {
    for (const id of DOCK_IDS) expect(count(html, `id="${id}"`), id).toBe(1);
  });

  it('has three tabs, Problems with a badge, each controlling its pane', () => {
    const strip = between(tablist, paneProblems);
    for (const tab of ['problems', 'layers', 'inspect']) {
      expect(strip).toContain(`id="dock-tab-${tab}"`);
      expect(strip).toContain(`aria-controls="dock-pane-${tab}"`);
      expect(html).toContain(`aria-labelledby="dock-tab-${tab}"`);
    }
    expect(strip).toContain('id="problems-badge"');
    expect(strip).toMatch(/>\s*Problems\b/);
    expect(strip).toMatch(/>\s*Layers\s*</);
    expect(strip).toMatch(/>\s*Inspect\s*</);
  });

  it('puts the minimap, Capital, appeal, demand and era in the health strip above the tabs', () => {
    const strip = between(dockOpen, tablist);
    for (const id of ['minimap-canvas', 'minimap-pins', 'btn-focus-capital', 'prog-city-appeal', 'rci-demand-bar', 'era-progress-bar']) {
      expect(strip, id).toContain(`id="${id}"`);
    }
  });

  it('puts the problems list and the city details in the Problems pane', () => {
    const pane = between(paneProblems, paneLayers);
    for (const id of ['growth-build-list', 'city-growth-advisor', 'problems-empty', 'census-details', 'standings-details', 'regional-details', 'doctrine-toolbar']) {
      expect(pane, id).toContain(`id="${id}"`);
    }
    expect(pane).toContain('Nothing urgent. Your city has no open problems.');
  });

  it('puts the overlay buttons, pickers, runtime slots and the badges switch in the Layers pane', () => {
    const pane = between(paneLayers, paneInspect);
    for (const id of ['overlay-toolbar', 'service-kind-picker', 'utility-layer-picker', 'problem-badges-switch', 'layers-extras', 'traffic-lens-slot']) {
      expect(pane, id).toContain(`id="${id}"`);
    }
  });

  it('puts the tile inspector in the Inspect pane', () => {
    const pane = between(paneInspect, dockClose);
    expect(pane).toContain('id="tile-inspector"');
  });

  it('sizes the dock from one variable', () => {
    expect(styleCss).not.toContain('252px');
    expect(styleCss.match(/var\(--dock-w(?:\s*,|\s*\))/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(panelCss).toMatch(/--dock-w:\s*340px/);
  });

  it('keeps the tab bar pinned at the top of the scrolling dock, and nothing scrolls the dock on its own', async () => {
    const rule = /\.right-dock \.dock-tabs\s*\{([^}]*)\}/.exec(panelCss)?.[1] ?? '';
    expect(rule).toMatch(/position:\s*sticky/);
    expect(rule).toMatch(/top:\s*0/);
    expect(rule).toMatch(/z-index:\s*\d+/);
    expect(rule).toMatch(/background:\s*#/);
    const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
    const hudTs = fsMod.readFileSync(`${REPO_ROOT}src/ui/hud.ts`, 'utf8');
    expect(hudTs).not.toContain('scrollInspectorIntoView');
  });
});
