/**
 * What the player sees of coal: the top-bar chip (stock and net tons a tick), the gold rate that now includes the coal
 * sale, the tile inspector line for a seam and for a Coal Mine, and the colour a seam gets on the Ore/Wood overlay and
 * the minimap.
 *
 * The HUD is the real `HudView` driven through its real update methods over a stub `document` (the same approach as
 * smartToolbar.test.ts and aviationInspectorText.test.ts), so the wiring in hud.ts is what is under test, not only the
 * small helpers in ui/coalDisplay.ts. Small hand-made arenas on a `living_pantheon` world with no rivals; no macro tick
 * is ever stepped.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getMinimapColor } from '../render/minimap.ts';
import { drawOverlayTint } from '../render/sprites.ts';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { getCachedCitySystems } from '../sim/citySystems.ts';
import { COAL_MINE_YIELD_PER_TICK, COAL_PRICE_GOLD, coalSale } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { coalChipView, coalInspectorText, coalNetPerTick, coalStockKey, displayedGoldRate, goldLedgerHtml } from '../ui/coalDisplay.ts';
import { HudView } from '../ui/hud.ts';
import type { Civilization, ResourceNode, Tile } from '../types.ts';

const REPO_ROOT = decodeURIComponent(new URL('../../', import.meta.url).pathname);
const SEED = 2026;
const A0 = 30;
const A1 = 70;
const HALL = 50;
const LOAD = COAL_MINE_YIELD_PER_TICK;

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

/** A flat, empty, owned arena for the player, with a finished town hall in the middle so the income step runs. */
function arena(): { w: WorldState; me: Civilization } {
  const w = new WorldState('living_pantheon', SEED, false, { rivals: false });
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const me = w.getChosenCiv();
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
  return { w, me };
}

/** The arena with one finished Coal Mine, placed by the real decree on a seam of `seamTons`, and `coal` tons held. */
function minerWorld(coal: number | undefined, seamTons = 150): { w: WorldState; me: Civilization; mine: Tile } {
  const { w, me } = arena();
  Object.assign(w.tiles[40][40], { terrain: 'hill', elevation: 2, resourceNode: 'coal', resourceAmount: seamTons });
  expect(w.applyToolToTiles('civ_coal_mine', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
  const mine = w.tiles[40][40];
  mine.buildProgress = 100;
  me.coal = coal;
  return { w, me, mine };
}

// Every test builds its own world (a world costs ~0.4 s), so no test depends on what another left behind or on run order.
const freshArena = (): ReturnType<typeof arena> => arena();
const freshMiner = (coal: number | undefined = 10): ReturnType<typeof minerWorld> => minerWorld(coal);

/** What the HUD formats a per-tick rate as. */
const fmtRate = (v: number): string => `${v >= 0 ? '+' : ''}${v.toFixed(1)}/t`;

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

// ---- the coal chip ------------------------------------------------------------------------------------------------------

describe('the coal chip', () => {
  it('the coal chip shows only when the civ has a coal stock', () => {
    const { w, me } = freshMiner();
    const { hud, el } = newHud();

    // A stock of nothing is still a stock: the chip shows, at 0.
    me.coal = 0;
    hud.updateMetrics(w, true);
    expect(el('hud-coal-chip').hidden).toBe(false);
    expect(el('hud-coal').textContent).toBe('0');

    // Whole tons only, like the other chips.
    me.coal = 12.9;
    hud.updateMetrics(w, true);
    expect(el('hud-coal-chip').hidden).toBe(false);
    expect(el('hud-coal').textContent).toBe('12');

    // A city from before coal existed has no coal stock: no chip at all.
    me.coal = undefined;
    hud.updateMetrics(w, true);
    expect(el('hud-coal-chip').hidden).toBe(true);

    // And it comes back when the city has a stock again.
    me.coal = 3;
    hud.updateMetrics(w, true);
    expect(el('hud-coal-chip').hidden).toBe(false);
    expect(el('hud-coal').textContent).toBe('3');
  });

  it('the page has the chip, after stone and before gold, like the wood and stone chips', async () => {
    const fsMod = (await import('node:fs' as string)) as { readFileSync(filePath: string, encoding: string): string };
    const html = fsMod.readFileSync(`${REPO_ROOT}index.html`, 'utf8');
    const at = (needle: string): number => html.indexOf(needle);
    for (const id of ['hud-coal-chip', 'hud-coal', 'hud-coal-rate']) expect(at(`id="${id}"`), id).toBeGreaterThan(0);
    expect(at('id="hud-stone-rate"')).toBeLessThan(at('id="hud-coal-chip"'));
    expect(at('id="hud-coal-rate"')).toBeLessThan(at('id="hud-gold"'));
    // Built the way the stone chip is: a metric chip with a label, a value and a rate.
    const chip = /<div class="metric-chip"[^>]*id="hud-coal-chip"[^>]*>([\s\S]*?)<\/div>\s*<div class="metric-chip">/.exec(html);
    expect(chip?.[0]).toContain('class="metric-k"');
    expect(chip?.[0]).toContain('class="metric-v" id="hud-coal"');
    expect(chip?.[0]).toContain('class="metric-rate" id="hud-coal-rate"');
    expect(chip?.[0]).toMatch(/Coal/);
  });

  it('the coal chip rate is the net tons per tick', () => {
    // One finished mine digs 2.4 tons a tick. With 10 tons held, 12.4 are on hand when the sale runs and a quarter of
    // that, 3.1 tons, goes to market: the stock changes by 2.4 - 3.1 = -0.7 a tick.
    const rich = freshMiner();
    const { hud, el } = newHud();
    rich.me.coal = 10;
    hud.updateMetrics(rich.w, true);
    expect(el('hud-coal').textContent).toBe('10');
    expect(el('hud-coal-rate').textContent).toBe('-0.7/t');
    expect(rich.me.coal).toBe(10); // looking at the rate never touches the stock

    // An empty stockpile and one mine: 2.4 dug, a quarter of it sold, so the stock grows by 1.8.
    rich.me.coal = 0;
    hud.updateMetrics(rich.w, true);
    expect(el('hud-coal-rate').textContent).toBe('+1.8/t');

    // A stock and no mine: nothing dug, a quarter sold.
    const idle = freshArena();
    idle.me.coal = 8;
    hud.updateMetrics(idle.w, true);
    expect(el('hud-coal-rate').textContent).toBe('-2.0/t');

    // Nothing at all: a steady zero, never "-0.0".
    idle.me.coal = 0;
    hud.updateMetrics(idle.w, true);
    expect(el('hud-coal-rate').textContent).toBe('+0.0/t');
  });

  it('the pure rate is dug minus sold, and matches what the income step will do to the stock', () => {
    const econ = { coalPerTick: LOAD, coalSalesGoldPerTick: 0 };
    for (const stock of [0, 0.01, 2, 10, 33.3, 500]) {
      const expected = LOAD - coalSale(stock + LOAD).tons;
      expect(coalNetPerTick({ coal: stock }, econ), `stock ${stock}`).toBeCloseTo(expected, 12);
    }
    // A city with no coal stock has no coal movement.
    expect(coalNetPerTick({ coal: undefined }, econ)).toBe(0);
  });

  it('the chip tooltip says what coal does, in plain words, with this tick\'s tons and gold', () => {
    const { w, me } = freshMiner();
    me.coal = 10;
    const { hud, el } = newHud();
    hud.updateMetrics(w, true);
    const tip = el('hud-coal-chip').title;
    expect(tip).toContain('Coal Mines dig coal');
    expect(tip).toContain('25%');
    expect(tip).toContain(`${COAL_PRICE_GOLD} gold a ton`);
    expect(tip).toContain('2.4 tons dug'); // this tick's digging, from the economy breakdown
    expect(tip).toContain(`+${(coalSale(10 + LOAD).gold).toFixed(1)} gold`); // this tick's sale
    expect(tip).toContain('Power plants do not need coal');
    expect(tip).not.toMatch(/undefined|NaN|_/);
  });
});

// ---- the gold rate ------------------------------------------------------------------------------------------------------

describe('the gold rate', () => {
  it('the gold rate includes the coal sale', () => {
    const { w, me } = freshMiner();
    me.coal = 10;
    const { hud, el } = newHud();
    const econ = hudEconomy(w, me);
    // The breakdown deliberately leaves the sale out of goldPerTick; this is the part a mining player would miss.
    expect(econ.coalSalesGoldPerTick).toBeGreaterThan(0.5);

    hud.updateMetrics(w, true);
    const shown = el('hud-gold-rate').textContent;
    expect(shown).toBe(fmtRate(econ.goldPerTick + econ.coalSalesGoldPerTick));
    expect(shown).not.toBe(fmtRate(econ.goldPerTick));
    expect(displayedGoldRate(econ)).toBeCloseTo(econ.goldPerTick + econ.coalSalesGoldPerTick, 12);

    // The ledger's Gold row says the same number, and the sale is named as part of it, not as a second amount.
    const ledger = el('chronicle-ledger-summary').innerHTML;
    const goldRow = /Gold \(incl\. coal sale\) <strong>([^<]*)<\/strong>/.exec(ledger);
    expect(goldRow?.[1]).toBe(`+${(econ.goldPerTick + econ.coalSalesGoldPerTick).toFixed(1)}`);
    expect(ledger).toContain(`of which coal sale <strong>+${econ.coalSalesGoldPerTick.toFixed(1)}</strong>`);
  });

  it('a city that sells no coal shows its plain gold rate and no coal line', () => {
    // Same world, same buildings: a legacy city (no stock) and a city with an empty stockpile and no mine.
    const { w, me } = freshArena();
    const { hud, el } = newHud();
    for (const coal of [undefined, 0]) {
      me.coal = coal;
      const econ = hudEconomy(w, me);
      expect(econ.coalSalesGoldPerTick).toBe(0);
      hud.updateMetrics(w, true);
      expect(el('hud-gold-rate').textContent).toBe(fmtRate(econ.goldPerTick));
      const ledger = el('chronicle-ledger-summary').innerHTML;
      expect(ledger).toContain(`Gold <strong>+${econ.goldPerTick.toFixed(1)}</strong>`);
      expect(ledger).not.toMatch(/coal sale/i);
    }
  });
});

// ---- the refresh key ----------------------------------------------------------------------------------------------------

describe('the HUD refresh', () => {
  it('the HUD refresh key changes when coal changes', () => {
    const { w, me } = freshMiner();
    me.coal = 10;
    const { hud, el } = newHud();
    hud.updateMetrics(w);
    hud.updateMetrics(w); // the first pass can itself move a counter in the key; from here on an unchanged key skips the redraw
    expect(el('hud-coal').textContent).toBe('10');

    // Nothing else moves (same tick, same everything): only the stock changes. The chip must follow, not freeze.
    me.coal = 25;
    hud.updateMetrics(w);
    expect(el('hud-coal').textContent).toBe('25');
    me.coal = 0;
    hud.updateMetrics(w);
    expect(el('hud-coal').textContent).toBe('0');

    // And it follows a city losing or gaining its stock altogether.
    me.coal = undefined;
    hud.updateMetrics(w);
    expect(el('hud-coal-chip').hidden).toBe(true);
    me.coal = 4;
    hud.updateMetrics(w);
    expect(el('hud-coal-chip').hidden).toBe(false);
    expect(el('hud-coal').textContent).toBe('4');
  });

  it('the coal part of the key is the whole tons held, and a different token for no stock at all', () => {
    expect(coalStockKey({ coal: 5.1 })).toBe(coalStockKey({ coal: 5.9 }));
    expect(coalStockKey({ coal: 5.9 })).not.toBe(coalStockKey({ coal: 6 }));
    expect(coalStockKey({ coal: 0 })).not.toBe(coalStockKey({ coal: undefined }));
    expect(coalStockKey({ coal: undefined })).toBe(coalStockKey({ coal: undefined }));
  });
});

// ---- the tile inspector -------------------------------------------------------------------------------------------------

describe('the tile inspector', () => {
  it('the tile inspector names a coal seam with its amount', () => {
    const { w } = freshArena();
    const bare = Object.assign(w.tiles[45][45], { terrain: 'hill', elevation: 2, resourceNode: 'coal', resourceAmount: 150 });
    const card = inspect(w, bare);
    expect(card.text).toContain('Coal seam (150)');
    // It is in the first part of the card, not only inside the closed Details fold.
    expect(card.html.indexOf('Coal seam (150)')).toBeLessThan(card.html.indexOf('<details'));
    expect(card.html.split('Coal seam (150)').length).toBe(2); // once, not once per fold
    expect(card.text).not.toContain('Seam exhausted');
    expect(card.text).not.toMatch(/coal \(|undefined|NaN/);

    // A seam that has been dug down shows whole tons (no 147.60000000000002), and a seam with coal left never reads 0.
    bare.resourceAmount = 147.6;
    expect(inspect(w, bare).text).toContain('Coal seam (148)');
    bare.resourceAmount = 0.3;
    expect(inspect(w, bare).text).toContain('Coal seam (1)');

    // Stone and gold-ore deposits are named as they always were.
    const stone = Object.assign(w.tiles[46][45], { terrain: 'hill', elevation: 2, resourceNode: 'stone', resourceAmount: 80 });
    const gold = Object.assign(w.tiles[47][45], { terrain: 'hill', elevation: 2, resourceNode: 'gold_ore', resourceAmount: 60 });
    expect(inspect(w, stone).text).toContain('stone (80)');
    expect(inspect(w, gold).text).toContain('gold_ore (60)');
    expect(inspect(w, stone).text).not.toContain('Coal');

    // Ground with nothing under it says nothing about coal.
    const plain = inspect(w, w.tiles[48][45]);
    expect(plain.text).not.toMatch(/Coal seam|Seam exhausted/);
  });

  it('a Coal Mine on a live seam shows how much seam is left', () => {
    const { w, mine } = minerWorld(0, 150);
    expect(mine.structure).toBe('coal_mine');
    const card = inspect(w, mine);
    expect(card.text).toContain('Coal seam (150)');
    expect(card.text).not.toContain('Seam exhausted');
    expect(card.html.indexOf('Coal seam (150)')).toBeLessThan(card.html.indexOf('<details'));
    expect(card.html.split('Coal seam (150)').length).toBe(2);

    mine.resourceAmount = 57.6;
    expect(inspect(w, mine).text).toContain('Coal seam (58)');
  });

  it('a Coal Mine whose seam ran dry or was erased says "Seam exhausted"', () => {
    const { w, mine } = minerWorld(0, 150);
    // Dug out: the engine turns the node into plain ground and the mine stands and idles.
    mine.resourceNode = 'none';
    mine.resourceAmount = 0;
    const card = inspect(w, mine);
    expect(card.text).toContain('Seam exhausted');
    expect(card.text).not.toContain('Coal seam (');
    expect(card.html.indexOf('Seam exhausted')).toBeLessThan(card.html.indexOf('<details'));
    expect(card.html.split('Seam exhausted').length).toBe(2);
    expect(coalInspectorText(mine)).toBe('Seam exhausted');

    // A different building on bare ground never claims a seam, live or dry.
    const { w: w2 } = freshArena();
    const mill = w2.tiles[55][55];
    Object.assign(mill, { structure: 'lumber_camp', resourceNode: 'none', resourceAmount: 0 });
    expect(inspect(w2, mill).text).not.toMatch(/Seam exhausted|Coal seam/);
    expect(coalInspectorText(mill)).toBeNull();
  });
});

// ---- follow-ups: loss colour, inspector placement, ledger wording, empty-chip tooltip ------------------------------------

describe('the coal UI follow-ups', () => {
  const econ = (coalPerTick: number, coalSalesGoldPerTick = 0) => ({ coalPerTick, coalSalesGoldPerTick });

  it('a falling coal stock takes the red loss style, a rising or steady one does not', () => {
    // 10 tons held, one mine: 2.4 dug, 3.1 sold -> -0.7 a tick.
    expect(coalChipView({ coal: 10 }, econ(LOAD)).deficit).toBe(true);
    // Empty stock, one mine: +1.8.
    expect(coalChipView({ coal: 0 }, econ(LOAD)).deficit).toBe(false);
    // Nothing held, nothing dug: a steady "+0.0/t", not red.
    expect(coalChipView({ coal: 0 }, econ(0)).deficit).toBe(false);
    // A loss so small it reads "+0.0/t" must not be painted red.
    expect(coalChipView({ coal: 0.1 }, econ(0)).deficit).toBe(false);
    // A city with no coal stock has no chip and no loss.
    expect(coalChipView({ coal: undefined }, econ(0)).deficit).toBe(false);
  });

  it('the real chip carries the same deficit flag the food chip uses, and follows the stock', () => {
    const { w, me } = freshMiner(10);
    const { hud, el } = newHud();
    hud.updateMetrics(w, true);
    expect(el('hud-coal-rate').textContent).toBe('-0.7/t');
    expect(el('hud-coal-rate').dataset.deficit).toBe('true');

    me.coal = 0;
    hud.updateMetrics(w, true);
    expect(el('hud-coal-rate').textContent).toBe('+1.8/t');
    expect(el('hud-coal-rate').dataset.deficit).toBe('false');
  });

  it('the coal line is the first row of the inspector for a bare seam and for a Coal Mine on a seam', () => {
    const { w, mine } = minerWorld(0, 150);
    const bare = Object.assign(w.tiles[45][45], { terrain: 'hill', elevation: 2, resourceNode: 'coal', resourceAmount: 150 });
    const firstRow = (t: Tile): string => {
      const html = inspect(w, t).html;
      const grid = html.slice(html.indexOf('<div class="insp-grid">'));
      return /<span class="insp-k">([^<]*)<\/span><span class="insp-v">([^<]*)<\/span>/.exec(grid)?.slice(1, 3).join(' = ') ?? '';
    };
    expect(firstRow(bare)).toBe('Resources = Coal seam (150)');
    expect(firstRow(mine)).toBe('Resources = Coal seam (150)');
    // A dug-out mine keeps the same place.
    mine.resourceNode = 'none';
    mine.resourceAmount = 0;
    expect(firstRow(mine)).toBe('Resources = Seam exhausted');
  });

  it('the gold ledger names the coal sale as part of the gold rate, with the same numbers', () => {
    const html = goldLedgerHtml({ goldPerTick: 5, coalSalesGoldPerTick: 1.5 });
    expect(html).toContain('Gold (incl. coal sale) <strong>+6.5</strong>'); // 5 + 1.5: the sum is already in this row
    expect(html).toContain('of which coal sale <strong>+1.5</strong>');
    expect(html).not.toMatch(/>Coal sale</); // no longer a free-standing entry that reads as an extra amount

    // No sale: a plain Gold row, nothing about coal.
    const plain = goldLedgerHtml({ goldPerTick: 5, coalSalesGoldPerTick: 0 });
    expect(plain).toContain('Gold <strong>+5.0</strong>');
    expect(plain).not.toMatch(/coal/i);
  });

  it('with nothing dug yet the chip tooltip says what to do, and does not once a mine is digging', () => {
    const idle = coalChipView({ coal: 0 }, econ(0)).title;
    expect(idle).toContain('open the Ore/Wood overlay');
    expect(idle).toContain('pick a dark seam');
    expect(idle).toContain('build a Coal Mine');
    expect(idle).not.toMatch(/dig some|undefined|NaN|_/);

    const digging = coalChipView({ coal: 0 }, econ(LOAD)).title;
    expect(digging).not.toContain('Ore/Wood overlay');
    expect(digging).toContain(`${LOAD.toFixed(1)} tons dug`);
  });
});

// ---- the colour ---------------------------------------------------------------------------------------------------------

describe('the Ore/Wood overlay colours', () => {
  // A new world for every test; the helpers below repaint one tile of it as often as the test needs.
  let w: WorldState;
  beforeEach(() => {
    w = freshArena().w;
  });

  /** A real tile of a real world with the given deposit (and nothing else that would change its colour). */
  function tileWith(node: ResourceNode): { w: WorldState; t: Tile } {
    const t = Object.assign(w.tiles[45][45], { terrain: 'grass', elevation: 1, onFire: 0, resourceNode: node, resourceAmount: node === 'none' ? 0 : 100 });
    return { w, t };
  }

  /** The colour the map overlay paints for a deposit: what drawOverlayTint fills the tile diamond with. */
  function overlayFill(node: ResourceNode): string | null {
    const { w, t } = tileWith(node);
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
    const { w, t } = tileWith(node);
    return getMinimapColor(w, t.x, t.y, 'resources');
  }

  it('sprites and minimap give coal a colour different from the default', () => {
    // The default is what any other deposit (berries, timber) gets.
    const mapDefault = overlayFill('timber');
    const miniDefault = minimapColor('timber');
    expect(mapDefault).toBe(overlayFill('berries'));
    expect(miniDefault).toBe(minimapColor('berries'));

    for (const [name, got, others] of [
      ['map overlay', overlayFill('coal'), [mapDefault, overlayFill('stone'), overlayFill('gold_ore')]],
      ['minimap', minimapColor('coal'), [miniDefault, minimapColor('stone'), minimapColor('gold_ore')]],
    ] as const) {
      expect(got, name).toBeTruthy();
      for (const other of others) expect(got, `${name} vs ${other}`).not.toBe(other);
    }

    // Stone, gold ore and the default are exactly as they were.
    expect(overlayFill('gold_ore')).toBe('rgba(250, 204, 21, 0.65)');
    expect(overlayFill('stone')).toBe('rgba(203, 213, 225, 0.55)');
    expect(mapDefault).toBe('rgba(34, 197, 94, 0.48)');
    expect(minimapColor('gold_ore')).toBe('#facc15');
    expect(minimapColor('stone')).toBe('#cbd5e1');
    expect(miniDefault).toBe('#16a34a');
  });

  it('coal is a dark charcoal, nothing like the greens, the stone grey or the gold yellow', () => {
    const hex = minimapColor('coal');
    expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    expect(Math.max(r, g, b)).toBeLessThan(80); // dark
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(24); // neutral grey, not a tint

    const rgba = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(overlayFill('coal') ?? '');
    expect(rgba, 'the overlay fill is an rgba colour like its neighbours').not.toBeNull();
    const [or, og, ob, oa] = [rgba![1], rgba![2], rgba![3], rgba![4]].map(Number);
    expect(Math.max(or, og, ob)).toBeLessThan(80);
    expect(Math.max(or, og, ob) - Math.min(or, og, ob)).toBeLessThan(24);
    expect(oa).toBeGreaterThanOrEqual(0.5); // strong enough to read over the ground
  });
});
