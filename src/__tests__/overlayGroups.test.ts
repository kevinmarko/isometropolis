import { beforeAll, describe, expect, it } from 'vitest';
import { OVERLAY_COPY, OVERLAY_GROUPS, showsTrafficTools } from '../ui/overlayGroups.ts';

// @ts-ignore vite ?raw import (no vite/client types in this tsconfig)
import html from '../../index.html?raw';

function toolbarHtml(): string {
  const start = html.indexOf('id="overlay-toolbar"');
  expect(start).toBeGreaterThan(0);
  const end = html.indexOf('id="service-kind-picker"', start);
  return html.slice(start, end);
}

// CSS read from disk: a `?raw` CSS import comes back empty under vitest's CSS handling (see dockLayout.test.ts).
let panelCss = '';
beforeAll(async () => {
  const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
  const root = decodeURIComponent(new URL('../../', import.meta.url).pathname);
  panelCss = fsMod.readFileSync(`${root}src/ui/panel.css`, 'utf8');
});

describe('overlay groups', () => {
  const grouped = OVERLAY_GROUPS.flatMap((g) => [...g.modes]);

  it('lists every mode exactly once, in the four groups', () => {
    expect(OVERLAY_GROUPS.map((g) => g.id)).toEqual(['safety', 'economy', 'land', 'culture']);
    expect(new Set(grouped).size).toBe(grouped.length);
  });

  it('covers exactly the data-overlay values in index.html', () => {
    const inHtml = [...html.matchAll(/data-overlay="([a-z_]+)"/g)].map((m) => m[1]);
    expect([...grouped, 'none'].sort()).toEqual([...inHtml].sort());
  });

  it('labels every layer with the same words its button shows', () => {
    for (const mode of grouped) {
      const m = new RegExp(`data-overlay="${mode}"[^>]*>([^<]*)<`).exec(html);
      expect(m?.[1], mode).toBe(OVERLAY_COPY[mode].label);
    }
  });

  it('has a label and a plain sentence for every mode', () => {
    for (const mode of grouped) {
      const c = OVERLAY_COPY[mode];
      expect(c.label.length).toBeGreaterThan(0);
      expect(c.says.length).toBeGreaterThan(10);
      expect(c.says).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
    }
  });

  it('shows the Traffic tools only for the traffic layer', () => {
    expect(showsTrafficTools('traffic')).toBe(true);
    expect(showsTrafficTools('services')).toBe(false);
    expect(showsTrafficTools('none')).toBe(false);
  });

  it('keeps each overlay button once, inside #overlay-toolbar, under a labelled group', () => {
    const tb = toolbarHtml();
    for (const mode of [...grouped, 'none']) {
      const re = new RegExp(`data-overlay="${mode}"`, 'g');
      expect((html.match(re) ?? []).length).toBe(1);
      expect(tb).toContain(`data-overlay="${mode}"`);
    }
    expect((tb.match(/class="overlay-group"/g) ?? []).length).toBe(4);
    expect(tb).toContain('role="group"');
  });

  it('puts the legend on the map with a title and note, and the says line only there', () => {
    const mapStart = html.indexOf('<main class="viewport-wrap">');
    const mapEnd = html.indexOf('</main>', mapStart);
    const map = html.slice(mapStart, mapEnd);
    expect(map).toContain('id="overlay-legend"');
    expect(map).toContain('id="overlay-legend-title"');
    expect(map).toContain('id="overlay-legend-note"');
    expect(html.match(/id="overlay-legend"/g)?.length).toBe(1);
    expect(html).not.toContain('id="layer-says"');
  });

  it('stacks the groups with an id-scoped rule that style.css cannot override', () => {
    // style.css has `.overlay-grid { display: grid }` with equal specificity and loads later.
    const m = /#overlay-toolbar\.overlay-grid\s*\{([^}]*)\}/.exec(panelCss);
    expect(m).not.toBeNull();
    expect(m![1]).toMatch(/display:\s*flex/);
    expect(panelCss).not.toMatch(/^\.overlay-grid\s*\{/m);
  });

  it('moves the legend beside the milestone pop-up while both are showing', () => {
    // Both sit in the map's bottom-left corner; without this the pop-up covers the legend.
    const m = /\.viewport-wrap:has\(>\s*\.milestone-banner:not\(\[hidden\]\)\)\s*>\s*\.overlay-legend\s*\{([^}]*)\}/.exec(panelCss);
    expect(m).not.toBeNull();
    expect(m![1]).toMatch(/left:\s*calc\(/);
    expect(html.indexOf('id="milestone-banner"')).toBeGreaterThan(html.indexOf('<main class="viewport-wrap">'));
  });
});
