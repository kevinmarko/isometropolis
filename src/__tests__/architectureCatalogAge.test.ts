/**
 * Architecture Catalog (U9a): each card names the age at which the player can actually see that design - the age that
 * draws its look (render/styleEra.ts) and has a building to wear it. No DOM library here, so the dialog is a stub.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { preloadAllCatalogPacks } from '../render3d/buildings/catalogLoader.ts';
import { WorldState } from '../sim/engine.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { styleEraFor } from '../render/styleEra.ts';
import { buildDesignCatalog, type DesignEntry } from '../render3d/buildings/designCatalog.ts';
import { ageForStyleEra, openArchitectureCatalog } from '../ui/architectureCatalog.ts';

/** Every look each age draws, found by asking the renderer's own rule about many quarters. */
function looksByAge(): Map<number, Set<number>> {
  const out = new Map<number, Set<number>>();
  for (const age of [1, 2, 3]) {
    const looks = new Set<number>();
    for (let a = 0; a < 40; a++) for (let b = 0; b < 40; b++) looks.add(styleEraFor(age, a, b));
    out.set(age, looks);
  }
  return out;
}

/** The catalog exactly as it is drawn, read back as label -> the age in "Age II+", as a number. */
function renderedAges(): Map<string, number> {
  const parts: Record<string, { innerHTML: string; value: string }> = {
    '#ac-grid': { innerHTML: '', value: '' },
    '#ac-note': { innerHTML: '', value: '' },
    '#ac-search-input': { innerHTML: '', value: '' },
  };
  const dlg = {
    open: false,
    innerHTML: '',
    setAttribute() {},
    getAttribute: () => null,
    addEventListener() {},
    querySelector: (sel: string) => parts[sel] ?? null,
    querySelectorAll: () => [],
    showModal() {},
    close() {},
  };
  vi.stubGlobal('HTMLDialogElement', class {});
  // `contains: false` makes the catalog build into this render's stub rather than one kept from an earlier test.
  vi.stubGlobal('document', { createElement: () => dlg, body: { appendChild() {}, contains: () => false } });
  openArchitectureCatalog(new WorldState('living_pantheon', 8101));

  const unescape = (s: string): string =>
    s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const ages = new Map<string, number>();
  for (const card of parts['#ac-grid'].innerHTML.split('</li>')) {
    const label = /<strong>(?:🔒 )?(.*?)<\/strong>/.exec(card)?.[1];
    const age = /<em>[^<]* · Age (I{1,3})\+/.exec(card)?.[1];
    if (label && age) ages.set(unescape(label), age.length);
  }
  return ages;
}

describe('Architecture Catalog ages', () => {
  beforeAll(async () => {
    await preloadAllCatalogPacks();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('age label matches the styles each age draws', () => {
    const looks = looksByAge();
    for (const look of [1, 2, 3, 4, 5]) {
      const first = [1, 2, 3].find((age) => looks.get(age)!.has(look));
      expect(ageForStyleEra(look), `look ${look}`).toBe(first);
    }
  });

  it('every card names the first age the player can see that design', () => {
    const looks = looksByAge();
    const firstAge = (e: DesignEntry): number =>
      [1, 2, 3].find(
        (age) => [...looks.get(age)!].some((look) => look >= e.minEra) && e.structures.some((st) => STRUCTURE_DEFS[st].minEra <= age)
      )!;
    const shown = renderedAges();
    const catalog = buildDesignCatalog();
    expect(shown.size).toBe(catalog.length);
    const wrong = catalog
      .filter((e) => shown.get(e.label) !== firstAge(e))
      .map((e) => `${e.label}: shows Age ${shown.get(e.label)}+, first seen in Age ${firstAge(e)}`);
    expect(wrong.length, wrong.slice(0, 5).join('\n')).toBe(0);
  });

  it('a city-style office tower is not offered before offices exist', () => {
    const tower = buildDesignCatalog().find((e) => e.group === 'City styles' && e.structures.includes('office_tower'))!;
    expect(renderedAges().get(tower.label)).toBe(2);
  });
});
