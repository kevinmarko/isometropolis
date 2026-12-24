import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Civilization } from '../types.ts';
import { climateOfferFrom, stepClimateDiplomacyTick } from '../sim/climateDiplomacy.ts';
import { CLIMATE_ACCORD } from '../sim/climatePledge.ts';
import { getStandingWith, toggleClimateAccordBetween } from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';
import { accordButton, climateCardHtml } from '../ui/climateAccordView.ts';
import { ModalsController } from '../ui/modals.ts';

let w: WorldState;
let me: Civilization;
let rival: Civilization;
const text = (): string => climateCardHtml(w, me, rival).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

function set(myNet: number, theirNet: number, trust = 80): void {
  const byCiv = w.seaLevelReport!.byCiv!;
  byCiv[me.id] = { ...byCiv[me.id], netCarbonPerTick: myNet };
  byCiv[rival.id] = { ...byCiv[rival.id], netCarbonPerTick: theirNet };
  (me.diplomacyStandings ??= {})[rival.id] = { ...getStandingWith(me, rival.id), trust };
  (rival.diplomacyStandings ??= {})[me.id] = { ...getStandingWith(rival, me.id), trust };
}

beforeEach(() => {
  w = new WorldState('living_pantheon', 1);
  w.stepWorldTick(); // builds the sea level report
  me = w.getChosenCiv();
  rival = w.civs.find((c) => c.id !== me.id)!;
  rival.name = 'Salt & Sons';
  rival.doctrine = 'peaceful';
  me.relations[rival.id] = rival.relations[me.id] = 'neutral';
});

describe('the climate lines on a rival card', () => {
  it('shows both promises and how each is being kept', () => {
    set(20, 50);
    expect(toggleClimateAccordBetween(w, me.id, rival.id).ok).toBe(true);
    set(20, 30);
    expect(text()).toContain('Salt &amp; Sons: +30.0 carbon a tick, promised +35.0 or less · keeping its promise');
    expect(text()).toMatch(/Your city: \+20\.0 carbon a tick, promised \+14\.0 or less · still cutting, \d+ (months?|years?) left/);

    w.totalTicks += CLIMATE_ACCORD.spanTicks;
    for (let i = 0; i < 6; i++) {
      w.totalTicks++;
      stepClimateDiplomacyTick(w);
    }
    expect(text()).toMatch(/over your promise: \d+ (months?|years?) until the accord ends/);
    expect(accordButton(w, me, rival).label).toBe('Climate Accord ✓');
  });

  it('says why a rival will not sign, on the card and on the button', () => {
    set(2, 53, 50);
    expect(text()).toContain('Salt &amp; Sons +53.0 , your city +2.0');
    expect(text()).toContain('burns too much to promise a cut');
    const b = accordButton(w, me, rival);
    expect(b.disabled).toBe(true);
    expect(b.title).toContain('Carbon Tariff');
    set(2, 53, 90);
    expect(text()).toContain('ready to sign');
    expect(accordButton(w, me, rival).disabled).toBe(false);
  });

  it('says when talks reopen, not "ready to sign", while a cooldown locks the button', () => {
    set(4, 4);
    expect(toggleClimateAccordBetween(w, me.id, rival.id).ok).toBe(true);
    expect(toggleClimateAccordBetween(w, me.id, rival.id).active).toBe(false);
    expect(text()).not.toContain('ready to sign');
    expect(text()).toMatch(/Climate talks with Salt &amp; Sons reopen in \d+ (months?|years?)/);
    const b = accordButton(w, me, rival);
    expect(b.disabled).toBe(true);
    expect(b.label).toBe('Climate Accord (12t)');
    expect(b.title).toMatch(/reopen in \d+ (months?|years?)/);
  });

  it('warns on the button that cancelling while over your limit breaks your promise', () => {
    set(20, 4);
    expect(toggleClimateAccordBetween(w, me.id, rival.id).ok).toBe(true);
    expect(accordButton(w, me, rival).title).toBe('End the Climate Accord (-5 Trust)');
    w.totalTicks += CLIMATE_ACCORD.spanTicks;
    const b = accordButton(w, me, rival);
    expect(b.disabled).toBe(false);
    expect(b.title).toContain('breaks your promise');
    expect(b.title).toContain('-12 Trust');
  });

  it('the button promises the 15% cut only to a side that does not have it yet', () => {
    set(4, 4);
    expect(accordButton(w, me, rival).title).toContain('cuts smoke on both sides by 15% at once');
    const third = w.civs.find((c) => c.id !== me.id && c.id !== rival.id)!;
    me.relations[third.id] = third.relations[me.id] = 'neutral';
    (me.diplomacyStandings ??= {})[third.id] = { ...getStandingWith(me, third.id), trust: 80 };
    (third.diplomacyStandings ??= {})[me.id] = { ...getStandingWith(third, me.id), trust: 80 };
    expect(toggleClimateAccordBetween(w, me.id, third.id).ok).toBe(true);
    const title = accordButton(w, me, rival).title;
    expect(title).not.toContain('both sides');
    expect(title).toContain('your city already has that cut');
  });

  it('shows a tariff the rival put on you in answer to yours', () => {
    set(4, 8);
    expect(text()).not.toContain('Tariff on you');
    rival.diplomacyStandings![me.id].carbonTariffActive = true;
    expect(text()).toContain('answered with a Carbon Tariff on you: -20% of your take');
  });

  it('offers a way to read an open offer', () => {
    set(6, 4);
    for (let i = 0; i < 300 && !climateOfferFrom(w, rival.id); i++) {
      w.totalTicks++;
      stepClimateDiplomacyTick(w);
    }
    expect(climateCardHtml(w, me, rival)).toContain(`data-climate-offer="${rival.id}"`);
  });
});

class FakeEl {
  textContent = '';
  innerHTML = '';
  hidden = false;
  open = false;
  returnValue = '';
  dataset: Record<string, string> = {};
  style = { setProperty: () => {} };
  classList = { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false };
  private listeners = new Map<string, Array<(e: unknown) => void>>();
  setAttribute() {}
  getAttribute() {
    return null;
  }
  removeAttribute() {}
  addEventListener(type: string, fn: (e: unknown) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  dispatch(type: string, event: Record<string, unknown> = {}) {
    for (const fn of this.listeners.get(type) ?? []) fn({ target: this, preventDefault: () => {}, ...event });
  }
  querySelectorAll() {
    return [];
  }
  querySelector() {
    return null;
  }
  showModal() {
    this.open = true;
  }
  close(val?: string) {
    if (val !== undefined) this.returnValue = val;
    this.open = false;
    this.dispatch('close');
  }
}

describe('the climate offer dialog', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** An open offer from the rival, and the dialog it is read in. */
  function dialog() {
    set(6, 4);
    for (let i = 0; i < 300 && !climateOfferFrom(w, rival.id); i++) {
      w.totalTicks++;
      stepClimateDiplomacyTick(w);
    }
    const offer = climateOfferFrom(w, rival.id)!;
    const els = new Map<string, FakeEl>();
    const el = (id: string): FakeEl => els.get(id) ?? els.set(id, new FakeEl()).get(id)!;
    vi.stubGlobal('document', { getElementById: el, querySelectorAll: () => [], querySelector: () => null });
    const said: string[] = [];
    const modals = new ModalsController({
      getState: () => w,
      replaceState: () => {},
      focusTile: () => {},
      onStateMutated: (m) => void said.push(m ?? ''),
      onUiFeedback: (m) => void said.push(m ?? ''),
      saveToLocalStorage: () => true,
      loadFromLocalStorage: () => true,
    });
    return { offer, el, modals, said };
  }

  it('is written from the carbon of the day it is opened', () => {
    const d = dialog();
    set(20, 9);
    d.modals.openDilemma(d.offer);
    expect(d.el('dilemma-dialog').open).toBe(true);
    expect(d.el('dilemma-desc').textContent).toContain('Salt & Sons makes +9.0 a tick, your city +20.0');
    expect(d.el('dilemma-choices').innerHTML).toContain('get down to +14.0');
  });

  it('says why Sign can no longer sign, never that you cannot afford it', () => {
    const d = dialog();
    d.modals.openDilemma(d.offer);
    me.relations[rival.id] = rival.relations[me.id] = 'war';
    d.el('dilemma-form').dispatch('submit', { submitter: { getAttribute: () => 'accept_climate_offer' } });
    d.el('dilemma-dialog').close('accept_climate_offer');
    expect(d.said).toHaveLength(1);
    expect(d.said[0]).toContain('Nothing was signed');
    expect(d.said[0]).toContain('during war');
    expect(d.el('dilemma-dialog').open).toBe(false);
    expect(climateOfferFrom(w, rival.id)).toBeUndefined();
    expect(getStandingWith(me, rival.id).climateAccordActive).toBeFalsy();
  });
});
