import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ERA_DEFS, STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { CoasterDesignerModal } from '../ui/coasterDesignerModal.ts';
import type { Coord, EraId } from '../types.ts';

const ORIGIN: Coord = { x: 30, y: 30 };
const LOT: Coord[] = Array.from({ length: 16 }, (_, i) => ({ x: ORIGIN.x + (i % 4), y: ORIGIN.y + Math.floor(i / 4) }));

function coasterWorld(era: EraId): WorldState {
  const w = new WorldState();
  w.infiniteMana = false;
  w.faith = 500;
  const civ = w.getChosenCiv();
  civ.era = era;
  civ.wood = civ.stone = civ.gold = 999;
  for (let y = 26; y <= 38; y++) {
    for (let x = 26; x <= 38; x++) {
      const t = w.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = 'none';
      t.ownerCivId = civ.id;
    }
  }
  return w;
}

describe('designed coasters follow the build rules', () => {
  it('an Age I city cannot place a designed coaster', () => {
    const w = coasterWorld(1);
    const civ = w.getChosenCiv();
    const why = `Reach ${ERA_DEFS[STRUCTURE_DEFS.roller_coaster.minEra].name} (or enable Inf. Mana)`;

    const check = w.validateCustomCoasterPlacement(civ.id, ORIGIN.x, ORIGIN.y);
    expect(check.ok).toBe(false);
    expect(check.reason).toContain(why);

    const built = w.buildCustomCoasterAt(civ.id, {}, ORIGIN.x, ORIGIN.y);
    expect(built.ok).toBe(false);
    expect(w.tiles[ORIGIN.y][ORIGIN.x].structure).toBe('none');
    expect([civ.wood, civ.stone, civ.gold]).toEqual([999, 999, 999]);
    expect(w.customCoasterQuote().lockedReason).toContain(why);

    civ.era = 2;
    expect(w.validateCustomCoasterPlacement(civ.id, ORIGIN.x, ORIGIN.y).ok).toBe(true);
  });

  it('Inf. Mana lifts the age rule', () => {
    const w = coasterWorld(1);
    w.infiniteMana = true;
    expect(w.validateCustomCoasterPlacement(w.chosenCivId, ORIGIN.x, ORIGIN.y).ok).toBe(true);
    expect(w.customCoasterQuote()).toEqual({ woodCost: 0, stoneCost: 0, goldCost: 0, lockedReason: null, affordable: true });
    expect(w.buildCustomCoasterAt(w.chosenCivId, {}, ORIGIN.x, ORIGIN.y).ok).toBe(true);
  });

  it('the quoted price equals the toolbar price', () => {
    const w = coasterWorld(2);
    const civ = w.getChosenCiv();
    const toolbar = w.previewToolDetails('civ_roller_coaster', LOT);
    const quote = w.customCoasterQuote();
    expect(quote.woodCost).toBeGreaterThan(0);
    expect([quote.woodCost, quote.stoneCost, quote.goldCost]).toEqual([toolbar.woodCost, toolbar.stoneCost, toolbar.goldCost]);
    expect(quote.lockedReason).toBeNull();
    expect(quote.affordable).toBe(true);

    civ.gold = quote.goldCost - 1;
    expect(w.customCoasterQuote().affordable).toBe(false);
  });
});

class FakeEl {
  textContent = '';
  title = '';
  className = '';
  id = '';
  disabled = false;
  hidden = false;
  open = false;
  children: FakeEl[] = [];
  parentElement: FakeEl | null = null;
  private listeners: Record<string, (() => void)[]> = {};
  addEventListener(type: string, fn: () => void): void {
    (this.listeners[type] ??= []).push(fn);
  }
  click(): void {
    for (const fn of this.listeners.click ?? []) fn();
  }
  querySelectorAll(): FakeEl[] {
    return [];
  }
  setAttribute(): void {}
  insertBefore(el: FakeEl, before: FakeEl): void {
    el.parentElement = this;
    this.children.splice(this.children.indexOf(before), 0, el);
  }
  showModal(): void {
    this.open = true;
  }
  close(): void {
    this.open = false;
  }
}

describe('the designer shows the price before placing', () => {
  const byId = new Map<string, FakeEl>();

  beforeEach(() => {
    byId.clear();
    const foot = new FakeEl();
    for (const id of ['coaster-designer-dialog', 'cd-place-btn', 'cd-status']) byId.set(id, new FakeEl());
    const place = byId.get('cd-place-btn')!;
    place.title = 'Stamp it';
    place.parentElement = foot;
    foot.children.push(place);
    vi.stubGlobal('document', {
      getElementById: (id: string) => byId.get(id) ?? null,
      createElement: () => new FakeEl(),
      activeElement: null,
    });
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
  });

  afterEach(() => vi.unstubAllGlobals());

  function openDesigner(w: WorldState) {
    const placed: unknown[] = [];
    const modal = new CoasterDesignerModal({
      getState: () => w,
      onUpdateExisting: () => ({ ok: true }),
      onStartPlaceOnMap: (design) => placed.push(design),
      playClick: () => {},
      playSuccess: () => {},
      playAlert: () => {},
    });
    modal.open(null);
    const place = byId.get('cd-place-btn')!;
    return { modal, place, placed, price: () => place.parentElement!.children[0].textContent };
  }

  it('shows the cost beside Place Coaster', () => {
    const w = coasterWorld(2);
    const q = w.customCoasterQuote();
    const { place, price, placed } = openDesigner(w);
    expect(price()).toContain(`${q.woodCost}🪵 ${q.stoneCost}🪨 ${q.goldCost}🪙`);
    expect(place.disabled).toBe(false);
    place.click();
    expect(placed).toHaveLength(1);
  });

  it('says when the city cannot pay', () => {
    const w = coasterWorld(2);
    w.getChosenCiv().wood = 0;
    expect(openDesigner(w).price()).toContain('not enough');
  });

  it('locks Place Coaster until the age is reached, and says why', () => {
    const w = coasterWorld(1);
    const { place, price, placed } = openDesigner(w);
    expect(price()).toContain('Reach ');
    expect(place.disabled).toBe(true);
    expect(place.title).toContain('Reach ');
    place.click();
    expect(placed).toHaveLength(0);
  });
});
