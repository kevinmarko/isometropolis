/**
 * What the player sees of oil: the top-bar chip (stock and net tons a tick), the gold rate and ledger that now include the
 * oil sale, the tile inspector lines for an oil field, an Oil Derrick and a Refinery, the refusal messages, and the colour
 * a field gets on the Resources overlay and the minimap.
 *
 * The HUD is the real `HudView` driven through its real update methods over a stub `document` (the same approach as
 * coalHud.test.ts). Small hand-made arenas on a `living_pantheon` world with no rivals; no macro tick is ever stepped.
 * [feat-resource-deposits-oil]
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getMinimapColor } from '../render/minimap.ts';
import { drawOverlayTint } from '../render/sprites.ts';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { getCachedCitySystems } from '../sim/citySystems.ts';
import { OIL_DERRICK_YIELD_PER_TICK, OIL_PRICE_GOLD, OIL_REFINED_PRICE_GOLD, OIL_SALE_FRACTION, oilSale, OVERLAY_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { OIL_DERRICK_NEEDS_FIELD_MESSAGE, OIL_FIELD_PROTECTED_MESSAGE } from '../sim/mineSites.ts';
import { displayedGoldRate, goldLedgerHtml, goldRateTooltip } from '../ui/coalDisplay.ts';
import { HudView } from '../ui/hud.ts';
import { oilChipView, oilInspectorText, oilNetPerTick, oilStockKey, refineryInspectorText } from '../ui/oilDisplay.ts';
import type { Civilization, ResourceNode, Tile } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
const SEED = 2026;
const A0 = 30;
const A1 = 70;
const HALL = 50;
const LOAD = OIL_DERRICK_YIELD_PER_TICK;

// ---- a stub document, so the real HudView can be built and run without a browser ----------------------------------------

interface StubEl {
  textContent: string;
  innerHTML: string;
  hidden: boolean;
  title: string;
  dataset: Record<string, string>;
  [k: string]: unknown;
}

/** An element that holds the plain properties the HUD writes and swallows every method it calls. */
function stubEl(id: string): StubEl {
  const attrs = new Map<string, string>();
  const store: Record<string, unknown> = {
    id,
    textContent: '',
    innerHTML: '',
    hidden: false,
    title: '',
    className: '',
    value: '',
    checked: false,
    disabled: false,
    open: false,
    childElementCount: 0,
    children: [],
    dataset: {},
    style: { setProperty: () => {}, removeProperty: () => {} },
  };
  const noop = (): undefined => undefined;
  return new Proxy(store, {
    get(t, p: string) {
      if (p in t) return t[p];
      if (p === 'getAttribute') return (k: string) => attrs.get(k) ?? null;
      if (p === 'setAttribute') return (k: string, v: string) => attrs.set(k, v);
      if (p === 'hasAttribute') return (k: string) => attrs.has(k);
      if (p === 'removeAttribute') return (k: string) => attrs.delete(k);
      if (p === 'classList') return { add: noop, remove: noop, toggle: noop, contains: () => false };
      if (p === 'querySelectorAll') return () => [];
      if (p === 'querySelector') return () => null;
      if (p === 'closest') return () => null;
      return noop;
    },
    set(t, p: string, v) {
      t[p] = v;
      return true;
    },
  }) as unknown as StubEl;
}

let restoreDocument: (() => void) | null = null;
afterEach(() => {
  restoreDocument?.();
  restoreDocument = null;
});

/** Installs the stub document and builds the real HUD on it. `el(id)` reads back what the HUD wrote to an element. */
function newHud(): { hud: HudView; el: (id: string) => StubEl } {
  const els = new Map<string, StubEl>();
  const el = (id: string): StubEl => {
    let e = els.get(id);
    if (!e) {
      e = stubEl(id);
      els.set(id, e);
    }
    return e;
  };
  const prev = (globalThis as { document?: unknown }).document;
  (globalThis as { document: unknown }).document = {
    getElementById: el,
    querySelectorAll: () => [],
    querySelector: () => null,
  };
  restoreDocument = () => {
    if (prev === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document: unknown }).document = prev;
  };
  return { hud: new HudView(), el };
}

// ---- worlds -------------------------------------------------------------------------------------------------------------

/** A flat, empty, owned arena for the player (Age III), with a finished town hall in the middle so the income step runs. */
function arena(): { w: WorldState; me: Civilization } {
  const w = cachedWorldFromKey(`lp:${SEED}:r=false`, () => new WorldState('living_pantheon', SEED, false, { rivals: false }));
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const me = w.getChosenCiv();
  me.era = 3;
  for (let y = A0; y < A1; y++) {
    for (let x = A0; x < A1; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = me.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.districtId = null;
    }
  }
  const hall = w.tiles[HALL][HALL];
  hall.structure = 'town_hall';
  hall.hp = hall.maxHp = 500;
  me.capital = { x: HALL, y: HALL };
  me.cities = [{ x: HALL, y: HALL }];
  me.coal = 0;
  me.oil = 0;
  me.gasOilBurnedTons = undefined;
  return { w, me };
}

/** The arena with one finished Oil Derrick, placed by the real decree on a field of `fieldTons`, and `oil` tons held. */
function pumperWorld(oil: number | undefined, fieldTons = 200): { w: WorldState; me: Civilization; derrick: Tile } {
  const { w, me } = arena();
  Object.assign(w.tiles[40][40], { resourceNode: 'oil', resourceAmount: fieldTons });
  expect(w.applyToolToTiles('civ_oil_derrick', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
  const derrick = w.tiles[40][40];
  derrick.buildProgress = 100;
  me.oil = oil;
  return { w, me, derrick };
}

/** The pumper world plus one finished Refinery placed by its decree. */
function refinedWorld(oil: number): { w: WorldState; me: Civilization; refinery: Tile } {
  const { w, me } = pumperWorld(oil);
  expect(w.applyToolToTiles('civ_refinery', [{ x: 44, y: 40 }]).appliedCount).toBe(1);
  for (let y = 40; y < 43; y++) for (let x = 44; x < 47; x++) if (w.tiles[y][x].structure === 'refinery') w.tiles[y][x].buildProgress = 100;
  return { w, me, refinery: w.tiles[40][44] };
}

// Every test builds its own world (a world costs ~0.4 s), so no test depends on what another left behind or on run order.
const freshArena = (): ReturnType<typeof arena> => arena();
const freshPumper = (oil: number | undefined = 9): ReturnType<typeof pumperWorld> => pumperWorld(oil);

/** The economy the HUD itself reads (same census cache), so an expected value is not computed some other way. */
const hudEconomy = (w: WorldState, me: Civilization) =>
  computeEconomyBreakdown(w, me, getCachedCitySystems(w, me.id));

/** The inspector card for one tile, as the text the player reads, and the raw html it was built from. */
function inspect(w: WorldState, t: Tile): { html: string; text: string } {
  const el = { innerHTML: '', textContent: '', querySelector: () => null };
  const hud = Object.assign(Object.create(HudView.prototype), { inspectorEl: el }) as HudView;
  hud.updateInspector(t, w, false);
  return { html: el.innerHTML, text: el.innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() };
}

// ---- the oil chip -------------------------------------------------------------------------------------------------------

describe('the oil chip', () => {
  it('the oil chip shows only when the civ has an oil stock', () => {
    const { w, me } = freshPumper();
    const { hud, el } = newHud();

    // A stock of nothing is still a stock: the chip shows, at 0.
    me.oil = 0;
    hud.updateMetrics(w, true);
    expect(el('hud-oil-chip').hidden).toBe(false);
    expect(el('hud-oil').textContent).toBe('0');

    // Whole tons only, like the other chips.
    me.oil = 12.9;
    hud.updateMetrics(w, true);
    expect(el('hud-oil-chip').hidden).toBe(false);
    expect(el('hud-oil').textContent).toBe('12');

    // A city from before oil existed has no oil stock: no chip at all (the coal chip is its own business).
    me.oil = undefined;
    hud.updateMetrics(w, true);
    expect(el('hud-oil-chip').hidden).toBe(true);
    expect(el('hud-coal-chip').hidden).toBe(false);

    me.oil = 3;
    hud.updateMetrics(w, true);
    expect(el('hud-oil-chip').hidden).toBe(false);
    expect(el('hud-oil').textContent).toBe('3');
  });

  it('the page has the chip, right after the coal chip and before gold, built like the coal chip', async () => {
    const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
    const html = fsMod.readFileSync(`${REPO_ROOT}index.html`, 'utf8');
    const at = (needle: string): number => html.indexOf(needle);
    for (const id of ['hud-oil-chip', 'hud-oil', 'hud-oil-rate']) expect(at(`id="${id}"`), id).toBeGreaterThan(0);
    expect(at('id="hud-coal-rate"')).toBeLessThan(at('id="hud-oil-chip"'));
    expect(at('id="hud-oil-rate"')).toBeLessThan(at('id="hud-gold"'));
    // Nothing sits between the coal chip and the oil chip but the end of the coal chip.
    const between = html.slice(at('id="hud-coal-rate"'), at('id="hud-oil-chip"'));
    expect(between).toMatch(/^id="hud-coal-rate">[^<]*<\/span>\s*<\/div>\s*<div class="metric-chip" $/);
    const chip = /<div class="metric-chip"[^>]*id="hud-oil-chip"[^>]*hidden[^>]*>([\s\S]*?)<\/div>/.exec(html);
    expect(chip?.[0]).toContain('class="metric-k"');
    expect(chip?.[0]).toContain('class="metric-v" id="hud-oil"');
    expect(chip?.[0]).toContain('class="metric-rate" id="hud-oil-rate"');
    expect(chip?.[0]).toMatch(/Oil/);
    // The same four-element shape as the coal chip, so the one-row top bar sizes it the same way (the strip scrolls).
    const coalChip = /<div class="metric-chip"[^>]*id="hud-coal-chip"[^>]*>([\s\S]*?)<\/div>/.exec(html)!;
    const shape = (s: string): string[] => [...s.matchAll(/class="(metric-[kvr][a-z]*)"/g)].map((m) => m[1]);
    expect(shape(chip![0])).toEqual(shape(coalChip[0]));
    expect(chip![0].length).toBeLessThan(coalChip[0].length + 40); // no bigger than the coal chip's markup
  });

  it('the chip rate is pumped minus burned minus sold, and the HUD shows it', () => {
    // One derrick pumps 3 tons. 9 held: 12 on sale, a quarter (3.0 tons) sells, so the stock holds steady.
    const w1 = freshPumper(9);
    const { hud, el } = newHud();
    hud.updateMetrics(w1.w, true);
    expect(el('hud-oil').textContent).toBe('9');
    expect(el('hud-oil-rate').textContent).toBe('+0.0/t');
    expect(w1.me.oil).toBe(9); // looking at the rate never touches the stock

    // 21 held: 24 on sale, 6.0 sold: -3.0.
    w1.me.oil = 21;
    hud.updateMetrics(w1.w, true);
    expect(el('hud-oil-rate').textContent).toBe('-3.0/t');

    // Empty: 3 pumped, a quarter sold: +2.25 (rounds to +2.3 or +2.2 by float; check the number, not the rounding).
    expect(oilNetPerTick({ oil: 0 }, { oilPerTick: LOAD, oilSalesGoldPerTick: 0, oilRefined: false, oilBurnedPerTick: 0 })).toBeCloseTo(
      LOAD * (1 - OIL_SALE_FRACTION),
      12
    );

    // A stock and no derrick: nothing pumped, a quarter sold.
    const idle = freshArena();
    idle.me.oil = 8;
    hud.updateMetrics(idle.w, true);
    expect(el('hud-oil-rate').textContent).toBe('-2.0/t');

    // Nothing at all: a steady zero, never "-0.0".
    idle.me.oil = 0;
    hud.updateMetrics(idle.w, true);
    expect(el('hud-oil-rate').textContent).toBe('+0.0/t');
  });

  it('the gas plants\' burn comes off the rate, and the sale works on what is left', () => {
    // 5 held, 2 burned, 3 pumped: 3 + 3 = 6 on sale, 1.5 sold: 3 - 2 - 1.5 = -0.5.
    const { w, me } = freshPumper(5);
    me.gasOilBurnedTons = 2;
    const econ = hudEconomy(w, me);
    expect(econ.oilBurnedPerTick).toBe(2);
    expect(econ.oilPerTick).toBe(LOAD);
    expect(econ.oilSalesGoldPerTick).toBeCloseTo(Math.round(oilSale(6, false).gold * 10) / 10, 12);
    expect(oilNetPerTick(me, econ)).toBeCloseTo(-0.5, 12);
    const { hud, el } = newHud();
    hud.updateMetrics(w, true);
    expect(el('hud-oil-rate').textContent).toBe('-0.5/t');
    expect(el('hud-oil-rate').dataset.deficit).toBe('true');
    expect(el('hud-oil-chip').title).toContain('2.0 burned');

    // A burn bigger than the stock can only burn what is there: 1 held, 2 asked, 1 burned, 3 pumped, 3 on sale.
    me.oil = 1;
    const small = hudEconomy(w, me);
    expect(small.oilBurnedPerTick).toBe(1);
    expect(oilNetPerTick(me, small)).toBeCloseTo(3 - 1 - oilSale(3, false).tons, 12);

    // The burn is not read for a city with no oil stock.
    me.oil = undefined;
    expect(oilNetPerTick(me, hudEconomy(w, me))).toBe(0);
  });

  it('the pure rate matches what the income step will do to the stock', () => {
    for (const stock of [0, 0.01, 2, 10, 33.3, 500]) {
      for (const refined of [false, true]) {
        const econ = { oilPerTick: LOAD, oilSalesGoldPerTick: 0, oilRefined: refined, oilBurnedPerTick: 0 };
        expect(oilNetPerTick({ oil: stock }, econ), `stock ${stock}`).toBeCloseTo(LOAD - oilSale(stock + LOAD, refined).tons, 12);
      }
    }
    expect(oilNetPerTick({ oil: undefined }, { oilPerTick: LOAD, oilSalesGoldPerTick: 0, oilRefined: false, oilBurnedPerTick: 0 })).toBe(0);
  });

  it('the tooltip says what oil does in plain words', () => {
    const { w, me } = freshPumper(10);
    const { hud, el } = newHud();
    hud.updateMetrics(w, true);
    const tip = el('hud-oil-chip').title;
    expect(tip).toContain('Oil Derricks pump oil');
    expect(tip).toContain('25%');
    expect(tip).toContain(`${OIL_PRICE_GOLD} gold a ton`);
    expect(tip).toContain(`${OIL_REFINED_PRICE_GOLD} with a Refinery`);
    expect(tip).toContain('Gas power plants burn oil before gold');
    expect(tip).toContain('Power plants and vehicles never need oil');
    expect(tip).toContain('3.0 tons pumped'); // this tick's pumping, from the economy breakdown
    expect(tip).toContain(`+${oilSale(10 + LOAD, false).gold.toFixed(1)} gold`); // this tick's sale
    expect(tip).not.toContain('Resources map layer'); // something is being pumped
    expect(tip).not.toContain('Your Refinery is working');
    expect(tip).not.toMatch(/undefined|NaN|_/);

    // With nothing pumped it says what to do.
    const idle = chipTitle({ oil: 0 }, { oilPerTick: 0, oilSalesGoldPerTick: 0, oilRefined: false, oilBurnedPerTick: 0 });
    expect(idle).toContain('the Resources map layer shows where the fields are');
    expect(idle).toContain('dark blue');
    expect(idle).toContain('Build an Oil Derrick on an oil field');
    expect(idle).not.toMatch(/undefined|NaN|_/);
    void me;
  });

  it('with a finished Refinery the chip says so and the sale is at the refined price', () => {
    const plain = freshPumper(9);
    const refined = refinedWorld(9);
    const { hud, el } = newHud();
    hud.updateMetrics(plain.w, true);
    expect(el('hud-oil-chip').title).not.toContain('Your Refinery is working');
    hud.updateMetrics(refined.w, true);
    expect(el('hud-oil-chip').title).toContain('Your Refinery is working');
    expect(hudEconomy(refined.w, refined.me).oilRefined).toBe(true);
    expect(hudEconomy(plain.w, plain.me).oilRefined).toBe(false);
    // 12 on sale, 3 tons: 0.9 gold crude, 1.8 refined.
    expect(hudEconomy(plain.w, plain.me).oilSalesGoldPerTick).toBeCloseTo(0.9, 12);
    expect(hudEconomy(refined.w, refined.me).oilSalesGoldPerTick).toBeCloseTo(1.8, 12);
  });

  it('a falling oil stock takes the red loss style, a rising or steady one does not', () => {
    const econ = (oilPerTick: number) => ({ oilPerTick, oilSalesGoldPerTick: 0, oilRefined: false, oilBurnedPerTick: 0 });
    expect(oilChipView({ oil: 21 }, econ(LOAD)).deficit).toBe(true);
    expect(oilChipView({ oil: 0 }, econ(LOAD)).deficit).toBe(false);
    expect(oilChipView({ oil: 0 }, econ(0)).deficit).toBe(false);
    expect(oilChipView({ oil: 0.1 }, econ(0)).deficit).toBe(false); // a loss that reads "+0.0/t" is not red
    expect(oilChipView({ oil: undefined }, econ(0)).deficit).toBe(false);
    expect(oilChipView({ oil: undefined }, econ(0)).hidden).toBe(true);
    expect(oilChipView({ oil: 0 }, econ(0)).hidden).toBe(false);

    const { w, me } = freshPumper(21);
    const { hud, el } = newHud();
    hud.updateMetrics(w, true);
    expect(el('hud-oil-rate').dataset.deficit).toBe('true');
    me.oil = 0;
    hud.updateMetrics(w, true);
    expect(el('hud-oil-rate').dataset.deficit).toBe('false');
  });
});

/** The tooltip text for a chip view (so the idle wording can be read without a world). */
function chipTitle(civ: { oil: number | undefined }, econ: Parameters<typeof oilChipView>[1]): string {
  return oilChipView(civ, econ).title;
}

// ---- the gold rate ------------------------------------------------------------------------------------------------------

describe('the gold rate', () => {
  it('the gold rate includes the oil sale', () => {
    const { w, me } = freshPumper(9);
    const { hud, el } = newHud();
    const econ = hudEconomy(w, me);
    expect(econ.oilSalesGoldPerTick).toBeGreaterThan(0.5);
    expect(econ.coalSalesGoldPerTick).toBe(0);

    hud.updateMetrics(w, true);
    const fmt = (v: number): string => `${v >= 0 ? '+' : ''}${v.toFixed(1)}/t`;
    expect(el('hud-gold-rate').textContent).toBe(fmt(econ.goldPerTick + econ.oilSalesGoldPerTick));
    expect(el('hud-gold-rate').textContent).not.toBe(fmt(econ.goldPerTick));
    expect(displayedGoldRate(econ)).toBeCloseTo(econ.goldPerTick + econ.oilSalesGoldPerTick, 12);
    expect(el('hud-gold-rate').title).toBe(`Includes +${econ.oilSalesGoldPerTick.toFixed(1)}/t from selling oil`);
  });

  it('the ledger names the oil sale as part of the gold rate, with the same numbers', () => {
    const { w, me } = freshPumper(9);
    const { hud, el } = newHud();
    const econ = hudEconomy(w, me);
    hud.updateMetrics(w, true);
    const ledger = el('chronicle-ledger-summary').innerHTML;
    const goldRow = /Gold \(incl\. oil sale\) <strong>([^<]*)<\/strong>/.exec(ledger);
    expect(goldRow?.[1]).toBe(`+${(econ.goldPerTick + econ.oilSalesGoldPerTick).toFixed(1)}`);
    expect(ledger).toContain(`of which oil sale <strong>+${econ.oilSalesGoldPerTick.toFixed(1)}</strong>`);
    expect(ledger).not.toMatch(/coal sale/i);

    const html = goldLedgerHtml({ goldPerTick: 5, coalSalesGoldPerTick: 0, oilSalesGoldPerTick: 1.5 });
    expect(html).toContain('Gold (incl. oil sale) <strong>+6.5</strong>');
    expect(html).toContain('of which oil sale <strong>+1.5</strong>');
    expect(html).not.toMatch(/>Oil sale</);

    // Both sales: one gold row that says both, then each part.
    const both = goldLedgerHtml({ goldPerTick: 5, coalSalesGoldPerTick: 1, oilSalesGoldPerTick: 1.5 });
    expect(both).toContain('Gold (incl. coal and oil sales) <strong>+7.5</strong>');
    expect(both).toContain('of which coal sale <strong>+1.0</strong>');
    expect(both).toContain('of which oil sale <strong>+1.5</strong>');
    expect(goldRateTooltip({ coalSalesGoldPerTick: 1, oilSalesGoldPerTick: 1.5 })).toBe(
      'Includes +1.0/t from selling coal and +1.5/t from selling oil'
    );
  });

  it('with no oil sale the coal-only wording is unchanged, and a plain city shows its plain rate', () => {
    // Coal only (the numbers coalHud.test.ts pins).
    const coal = goldLedgerHtml({ goldPerTick: 5, coalSalesGoldPerTick: 1.5 });
    expect(coal).toContain('Gold (incl. coal sale) <strong>+6.5</strong>');
    expect(coal).toContain('of which coal sale <strong>+1.5</strong>');
    expect(coal).not.toMatch(/oil/i);
    expect(goldRateTooltip({ coalSalesGoldPerTick: 1.5 })).toBe('Includes +1.5/t from selling coal');
    expect(goldLedgerHtml({ goldPerTick: 5, coalSalesGoldPerTick: 0, oilSalesGoldPerTick: 0 })).toBe('<span>Gold <strong>+5.0</strong></span>');
    expect(goldRateTooltip({ coalSalesGoldPerTick: 0, oilSalesGoldPerTick: 0 })).toBe('');

    // A legacy city (no stock) and one with an empty stockpile and no derrick sell no oil.
    const { w, me } = freshArena();
    const { hud, el } = newHud();
    for (const oil of [undefined, 0]) {
      me.oil = oil;
      const econ = hudEconomy(w, me);
      expect(econ.oilSalesGoldPerTick).toBe(0);
      hud.updateMetrics(w, true);
      expect(el('hud-gold-rate').textContent).toBe(`${econ.goldPerTick >= 0 ? '+' : ''}${econ.goldPerTick.toFixed(1)}/t`);
      expect(el('chronicle-ledger-summary').innerHTML).not.toMatch(/oil sale/i);
    }
  });
});

// ---- the refresh key ----------------------------------------------------------------------------------------------------

describe('the HUD refresh', () => {
  it('the HUD refresh key changes when oil changes', () => {
    const { w, me } = freshPumper(10);
    const { hud, el } = newHud();
    hud.updateMetrics(w);
    hud.updateMetrics(w); // the first pass can itself move a counter in the key; from here on an unchanged key skips the redraw
    expect(el('hud-oil').textContent).toBe('10');

    me.oil = 25;
    hud.updateMetrics(w);
    expect(el('hud-oil').textContent).toBe('25');
    me.oil = 0;
    hud.updateMetrics(w);
    expect(el('hud-oil').textContent).toBe('0');

    me.oil = undefined;
    hud.updateMetrics(w);
    expect(el('hud-oil-chip').hidden).toBe(true);
    me.oil = 4;
    hud.updateMetrics(w);
    expect(el('hud-oil-chip').hidden).toBe(false);
    expect(el('hud-oil').textContent).toBe('4');
  });

  it('the oil part of the key is the whole tons held, and a different token for no stock at all', () => {
    expect(oilStockKey({ oil: 5.1 })).toBe(oilStockKey({ oil: 5.9 }));
    expect(oilStockKey({ oil: 5.9 })).not.toBe(oilStockKey({ oil: 6 }));
    expect(oilStockKey({ oil: 0 })).not.toBe(oilStockKey({ oil: undefined }));
  });
});

// ---- the tile inspector -------------------------------------------------------------------------------------------------

describe('the tile inspector', () => {
  const firstRow = (w: WorldState, t: Tile): string => {
    const html = inspect(w, t).html;
    const grid = html.slice(html.indexOf('<div class="insp-grid">'));
    return /<span class="insp-k">([^<]*)<\/span><span class="insp-v">([^<]*)<\/span>/.exec(grid)?.slice(1, 3).join(' = ') ?? '';
  };

  it('the inspector names an oil field with its amount, in the first part of the card', () => {
    const { w } = freshArena();
    const bare = Object.assign(w.tiles[45][45], { resourceNode: 'oil', resourceAmount: 200 });
    const card = inspect(w, bare);
    expect(card.text).toContain('Oil field (200)');
    expect(card.html.indexOf('Oil field (200)')).toBeLessThan(card.html.indexOf('<details'));
    expect(card.html.split('Oil field (200)').length).toBe(2); // once, not once per fold
    expect(card.text).not.toContain('Field exhausted');
    expect(card.text).not.toMatch(/oil \(|undefined|NaN/);
    expect(firstRow(w, bare)).toBe('Resources = Oil field (200)');

    bare.resourceAmount = 147.6;
    expect(inspect(w, bare).text).toContain('Oil field (148)');
    bare.resourceAmount = 0.3;
    expect(inspect(w, bare).text).toContain('Oil field (1)');

    // Stone, gold ore and coal keep their own wording; ground says nothing about oil.
    const coal = Object.assign(w.tiles[46][45], { resourceNode: 'coal', resourceAmount: 90 });
    expect(inspect(w, coal).text).toContain('Coal seam (90)');
    expect(inspect(w, coal).text).not.toMatch(/Oil field|Field exhausted/);
    const stone = Object.assign(w.tiles[47][45], { terrain: 'hill', elevation: 2, resourceNode: 'stone', resourceAmount: 80 });
    expect(inspect(w, stone).text).toContain('stone (80)');
    expect(inspect(w, w.tiles[48][45]).text).not.toMatch(/Oil field|Field exhausted/);
  });

  it('an Oil Derrick on a live field shows how much oil is left, and says "Field exhausted" once it is dry', () => {
    const { w, derrick } = pumperWorld(0, 200);
    expect(derrick.structure).toBe('oil_derrick');
    const card = inspect(w, derrick);
    expect(card.text).toContain('Oil field (200)');
    expect(card.text).not.toContain('Field exhausted');
    expect(firstRow(w, derrick)).toBe('Resources = Oil field (200)');

    derrick.resourceNode = 'none';
    derrick.resourceAmount = 0;
    const dry = inspect(w, derrick);
    expect(dry.text).toContain('Field exhausted');
    expect(dry.text).not.toContain('Oil field (');
    expect(dry.html.indexOf('Field exhausted')).toBeLessThan(dry.html.indexOf('<details'));
    expect(dry.html.split('Field exhausted').length).toBe(2);
    expect(firstRow(w, derrick)).toBe('Resources = Field exhausted');
    expect(oilInspectorText(derrick)).toBe('Field exhausted');

    // A different building on bare ground never claims a field.
    const mill = Object.assign(w.tiles[55][55], { structure: 'lumber_camp', resourceNode: 'none', resourceAmount: 0 });
    expect(oilInspectorText(mill)).toBeNull();
    expect(inspect(w, mill).text).not.toMatch(/Oil field|Field exhausted/);
  });

  it('a Refinery says what it does, and that it is not working until it is finished', () => {
    const { w, refinery } = refinedWorld(0);
    expect(refinery.structure).toBe('refinery');
    const done = inspect(w, refinery);
    expect(done.text).toContain(`Oil sells for ${OIL_REFINED_PRICE_GOLD} gold a ton instead of ${OIL_PRICE_GOLD}`);
    expect(done.text).toContain('One is enough');
    expect(done.html.indexOf('Oil sells for')).toBeLessThan(done.html.indexOf('<details'));

    refinery.buildProgress = 40;
    const building = inspect(w, refinery);
    expect(building.text).toContain('Not finished yet');
    expect(building.text).not.toContain('One is enough');
    expect(refineryInspectorText(true)).not.toBe(refineryInspectorText(false));
    expect(`${refineryInspectorText(true)} ${refineryInspectorText(false)}`).not.toMatch(/undefined|NaN|_/);
    // Other tiles say nothing about a refinery.
    expect(inspect(w, w.tiles[48][45]).text).not.toMatch(/Oil sells for|Not finished yet/);
  });
});

// ---- refusals -----------------------------------------------------------------------------------------------------------

describe('the refusal messages', () => {
  it('say what to build on, and where to look', () => {
    expect(OIL_DERRICK_NEEDS_FIELD_MESSAGE).toContain('Resources map layer');
    expect(OIL_DERRICK_NEEDS_FIELD_MESSAGE).toContain('oil field');
    expect(OIL_FIELD_PROTECTED_MESSAGE).toContain('Oil Derrick decree');
    expect(OIL_FIELD_PROTECTED_MESSAGE).toContain('oil field');
    for (const m of [OIL_DERRICK_NEEDS_FIELD_MESSAGE, OIL_FIELD_PROTECTED_MESSAGE]) expect(m).not.toMatch(/undefined|NaN|_/);
  });

  it('the real decree gives the needs-a-field message when aimed at bare ground', () => {
    const { w } = freshArena();
    const res = w.applyToolToTiles('civ_oil_derrick', [{ x: 45, y: 45 }]);
    expect(res.appliedCount).toBe(0);
    expect(JSON.stringify(res)).toContain('oil field');
  });
});

// ---- the colour ---------------------------------------------------------------------------------------------------------

describe('the Resources overlay colours', () => {
  let w: WorldState;
  beforeEach(() => {
    w = freshArena().w;
  });

  function tileWith(node: ResourceNode): Tile {
    return Object.assign(w.tiles[45][45], { terrain: 'grass', elevation: 1, onFire: 0, resourceNode: node, resourceAmount: node === 'none' ? 0 : 100 });
  }

  function overlayFill(node: ResourceNode): string | null {
    const t = tileWith(node);
    const fills: string[] = [];
    const ctx = {
      fillStyle: '' as string,
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      stroke: () => {},
      fill() {
        fills.push(this.fillStyle);
      },
    };
    drawOverlayTint(ctx as unknown as CanvasRenderingContext2D, w, t, 100, 100, 64, 32, 'resources');
    return fills[0] ?? null;
  }

  function minimapColor(node: ResourceNode): string {
    const t = tileWith(node);
    return getMinimapColor(w, t.x, t.y, 'resources');
  }

  it('sprites and minimap give oil its own colour, different from coal, stone, gold ore and the default', () => {
    for (const [name, got, others] of [
      ['map overlay', overlayFill('oil'), [overlayFill('timber'), overlayFill('berries'), overlayFill('coal'), overlayFill('stone'), overlayFill('gold_ore')]],
      ['minimap', minimapColor('oil'), [minimapColor('timber'), minimapColor('berries'), minimapColor('coal'), minimapColor('stone'), minimapColor('gold_ore')]],
    ] as const) {
      expect(got, name).toBeTruthy();
      for (const other of others) expect(got, `${name} vs ${other}`).not.toBe(other);
    }
    expect(overlayFill('oil')).toBe('rgba(20, 28, 48, 0.82)');
    expect(minimapColor('oil')).toBe('#141c30');

    // Everything else is exactly as it was.
    expect(overlayFill('coal')).toBe('rgba(38, 38, 42, 0.8)');
    expect(overlayFill('gold_ore')).toBe('rgba(250, 204, 21, 0.65)');
    expect(overlayFill('stone')).toBe('rgba(203, 213, 225, 0.55)');
    expect(overlayFill('timber')).toBe('rgba(34, 197, 94, 0.48)');
    expect(minimapColor('coal')).toBe('#26262a');
    expect(minimapColor('gold_ore')).toBe('#facc15');
    expect(minimapColor('stone')).toBe('#cbd5e1');
    expect(minimapColor('timber')).toBe('#16a34a');
  });

  it('oil is a dark blue-black: every channel under 70, blue at least 15 above red', () => {
    const hex = minimapColor('oil');
    expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    expect(Math.max(r, g, b)).toBeLessThan(70);
    expect(b - r).toBeGreaterThanOrEqual(15);

    const rgba = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(overlayFill('oil') ?? '');
    expect(rgba, 'the overlay fill is an rgba colour like its neighbours').not.toBeNull();
    const [or, og, ob, oa] = [rgba![1], rgba![2], rgba![3], rgba![4]].map(Number);
    expect(Math.max(or, og, ob)).toBeLessThan(70);
    expect(ob - or).toBeGreaterThanOrEqual(15);
    expect(oa).toBeGreaterThanOrEqual(0.5);

    // Distinct from coal's charcoal by hue, not only by a few levels: coal is neutral grey, oil is not.
    const coal = minimapColor('coal');
    const [cr, , cb] = [1, 3, 5].map((i) => parseInt(coal.slice(i, i + 2), 16));
    expect(cb - cr).toBeLessThan(15);
  });

  it('the Resources legend mentions oil beside coal, in a short label', () => {
    const def = OVERLAY_DEFS.find((d) => d.id === 'resources')!;
    expect(def.highLabel).toContain('coal');
    expect(def.highLabel).toContain('oil');
    expect(def.highLabel).toContain('Gold/Stone');
    expect(def.highLabel.length).toBeLessThanOrEqual(34);
  });
});
