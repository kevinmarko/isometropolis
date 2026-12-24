/** The Ctrl+K palette also finds map layers, studios and windows, and opens them by clicking the button that already does. */
import { describe, expect, it } from 'vitest';
import { OVERLAY_DEFS } from '../sim/constants.ts';
import { searchTools } from '../sim/smartTools.ts';
import { PALETTE_ACTIONS, runPaletteAction, searchPalette, type PaletteHit } from '../ui/paletteActions.ts';
// @ts-ignore vite ?raw import (no vite/client types in this tsconfig)
import indexHtml from '../../index.html?raw';

const html = indexHtml as string;

const actionsFor = (q: string): string[] => searchPalette(q, 3).flatMap((h) => (h.type === 'action' ? [h.action.id] : []));
const name = (h: PaletteHit): string => (h.type === 'tool' ? h.tool.tool : h.action.id);

describe('palette actions', () => {
  it('budget, timelapse, follow, photo, catalog, save and overlay each find an action', () => {
    for (const [query, id] of [
      ['budget', 'budget'],
      ['timelapse', 'timelapse'],
      ['follow', 'follow'],
      ['photo', 'photo'],
      ['catalog', 'catalog'],
      ['save', 'world'],
      ['city hall', 'city-hall'],
      ['overlay', 'overlay:traffic'],
    ] as const) {
      expect(actionsFor(query), query).toContain(id);
    }
  });

  it('what was asked for by name comes before tools that only mention it', () => {
    for (const [query, id] of [
      ['budget', 'budget'],
      ['photo', 'photo'],
      ['save', 'world'],
      ['traffic', 'overlay:traffic'],
    ] as const) {
      expect(name(searchPalette(query, 3)[0]), query).toBe(id);
    }
    // A tool named by the query still comes first
    expect(name(searchPalette('power', 3)[0])).toBe(searchTools('power', 3)[0].tool);
  });

  it('maps, trophy and trophy room find their windows first', () => {
    for (const [query, id] of [
      ['maps', 'maps'],
      ['trophy', 'trophies'],
      ['trophy room', 'trophies'],
    ] as const) {
      expect(searchPalette(query, 3).map(name)[0], query).toBe(id);
    }
  });

  it('every button is found by the name written on it', () => {
    let checked = 0;
    const missed: string[] = [];
    for (const a of PALETTE_ACTIONS) {
      // `within` is an overlay button (listed by its own name below); `then` is a tab inside the window
      if (a.within || a.then) continue;
      const button = new RegExp(`<button[^>]*\\bid="${a.openerId}"[^>]*>([\\s\\S]*?)</button>`).exec(html)!;
      // Without the icon, the "(?)" hint and the count badges
      const written = button[1]
        .replace(/<[^>]*>/g, ' ')
        .replace(/&amp;|\([^)]*\)/g, ' ')
        .replace(/[^a-zA-Z0-9-]+/g, ' ')
        .replace(/\b\d+\b/g, ' ')
        .trim();
      expect(written, a.id).not.toBe('');
      if (!actionsFor(written).includes(a.id)) missed.push(`${a.id}: "${written}"`);
      checked++;
    }
    expect(missed).toEqual([]);
    expect(checked).toBeGreaterThan(15);
  });

  it('every overlay is listed', () => {
    const listed = PALETTE_ACTIONS.filter((a) => a.kind === 'overlay').map((a) => a.id);
    // One per button on the map's overlay toolbar, and nothing in the overlay table is missing
    const onToolbar = [...html.matchAll(/data-overlay="([a-z_]+)"/g)].map((m) => `overlay:${m[1]}`);
    expect(onToolbar.length).toBeGreaterThan(10);
    expect([...listed].sort()).toEqual([...onToolbar].sort());
    for (const o of OVERLAY_DEFS) expect(listed).toContain(`overlay:${o.id}`);
    expect(actionsFor('overlay')).toEqual(listed);
  });

  it('every openerId exists in index.html', () => {
    for (const a of PALETTE_ACTIONS) {
      expect(html, a.id).toContain(`id="${a.openerId}"`);
      // `within` and `then` name a button by a data attribute or an id: that must be there too
      for (const selector of [a.within, a.then]) {
        if (!selector) continue;
        const attr = /\[([a-z-]+="[a-z_]+")\]/.exec(selector)?.[1];
        const id = /^#([a-z-]+)$/.exec(selector)?.[1];
        expect(attr ?? id, `${a.id}: ${selector}`).toBeTruthy();
        expect(html, `${a.id}: ${selector}`).toContain(attr ?? `id="${id}"`);
      }
    }
    const ids = PALETTE_ACTIONS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('tool order is unchanged when no action matches', () => {
    for (const query of ['house', 'wall', 'dragon', 'cottage', 'zzzz-nothing', '']) {
      expect(actionsFor(query), query).toEqual([]);
      expect(searchPalette(query, 3).map(name), query).toEqual(searchTools(query, 3).slice(0, 12).map((h) => h.tool));
    }
    // And with actions mixed in, the tools still keep their order
    for (const query of ['power', 'road', 'water', 'fire']) {
      const tools = searchPalette(query, 3).flatMap((h) => (h.type === 'tool' ? [h.tool.tool] : []));
      expect(tools, query).toEqual(searchTools(query, 3).slice(0, 12).map((h) => h.tool));
    }
  });
});

interface Fake {
  clicks: string[];
  doc: Parameters<typeof runPaletteAction>[1];
}

/** A page where every element records its click. `pressed` marks buttons that are already on. */
function fakePage(pressed: string[] = []): Fake {
  const clicks: string[] = [];
  const el = (key: string) => ({
    click: () => clicks.push(key),
    getAttribute: (a: string) => (a === 'aria-pressed' ? String(pressed.includes(key)) : null),
    querySelector: (sel: string) => el(`${key} ${sel}`),
  });
  return { clicks, doc: { getElementById: (id: string) => el(id), querySelector: (sel: string) => el(sel) } };
}

const action = (id: string) => PALETTE_ACTIONS.find((a) => a.id === id)!;

describe('running an action', () => {
  it('clicks the button that already does it', () => {
    const page = fakePage();
    expect(runPaletteAction(action('photo'), page.doc)).toBe(true);
    expect(runPaletteAction(action('overlay:traffic'), page.doc)).toBe(true);
    expect(page.clicks).toEqual(['btn-photo-mode', 'overlay-toolbar button[data-overlay="traffic"]']);
  });

  it('opens City Hall on the budget, and the chronicle on the timelapse', () => {
    const page = fakePage();
    runPaletteAction(action('budget'), page.doc);
    runPaletteAction(action('timelapse'), page.doc);
    expect(page.clicks).toEqual([
      'btn-city-hall',
      '.city-hall-tab[data-city-tab="economy"]',
      'btn-chronicle-log',
      '#chronicle-tab-timelapse',
    ]);
  });

  it('never turns off what is already on, or steps a shown layer to its next view', () => {
    const page = fakePage(['btn-follow-cam', 'overlay-toolbar button[data-overlay="services"]']);
    runPaletteAction(action('follow'), page.doc);
    runPaletteAction(action('overlay:services'), page.doc);
    expect(page.clicks).toEqual([]);
  });

  it('Normal view is clicked even while shown as pressed: the line builder turns a layer on without touching it', () => {
    const page = fakePage(['overlay-toolbar button[data-overlay="none"]']);
    expect(runPaletteAction(action('overlay:none'), page.doc)).toBe(true);
    expect(page.clicks).toEqual(['overlay-toolbar button[data-overlay="none"]']);
  });

  it('says so when the button is missing', () => {
    const none = { getElementById: () => null, querySelector: () => null };
    expect(runPaletteAction(action('photo'), none)).toBe(false);
  });
});
