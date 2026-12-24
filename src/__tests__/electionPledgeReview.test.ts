/** Elections review fixes (PR 218): when pledges are judged, stale offers, late answers and the pledge dialog. */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { createInitialFactions } from '../sim/factions.ts';
import {
  applyCampaignPlankChoice,
  challengerStandDownHint,
  evaluateElectionCampaignDilemma,
  evaluateMayorApproval,
  evaluatePromiseProgress,
  generateOppositionChallenger,
  stepMayorElectionAtPaceYear,
} from '../sim/mayor.ts';
import { ModalsController } from '../ui/modals.ts';
import type { CampaignPlankId, CivicDilemma } from '../types.ts';

/** A town big enough to vote, in an election year, with content factions and nothing else waiting. */
function town(paceYear = 4) {
  const w = new WorldState();
  const civ = w.getChosenCiv();
  civ.population = 200;
  civ.residents = 200;
  civ.gold = 500;
  civ.factions = createInitialFactions(62);
  w.paceYear = paceYear;
  return { w, civ };
}

function pledge(t: ReturnType<typeof town>, plankId: CampaignPlankId, target: number) {
  applyCampaignPlankChoice(t.w, t.civ, plankId, target);
  t.civ.mayorPromise!.targetPaceYear = 4; // judged at the Year 4 ballot
  return t.civ.mayorPromise!;
}

const tick = (t: ReturnType<typeof town>) => evaluateMayorApproval(t.w, t.civ, [], true);

/** Targets the town meets as it stands, for the three pledges judged at the ballot. */
const MET_NOW: Array<[CampaignPlankId, number]> = [
  ['transit_push', 0],
  ['green_accord', 100],
  ['civic_harmony', 0],
];

class FakeEl {
  textContent = '';
  innerHTML = '';
  hidden = false;
  open = false;
  returnValue = '';
  dataset: Record<string, string> = {};
  style = { width: '', setProperty: () => {} };
  classList = { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false };
  listeners = new Map<string, Array<(e: unknown) => void>>();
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

/** Runs `body` with a ModalsController over a stand-in document. */
function withModals(w: WorldState, body: (modals: ModalsController, el: (id: string) => FakeEl) => void): void {
  const els = new Map<string, FakeEl>();
  const el = (id: string): FakeEl => {
    let e = els.get(id);
    if (!e) els.set(id, (e = new FakeEl()));
    return e;
  };
  const g = globalThis as { document?: unknown };
  const prev = g.document;
  g.document = { getElementById: el, querySelectorAll: () => [], querySelector: () => null };
  try {
    const modals = new ModalsController({
      getState: () => w,
      replaceState: () => {},
      focusTile: () => {},
      onStateMutated: () => {},
      saveToLocalStorage: () => {},
      loadFromLocalStorage: () => false,
    });
    body(modals, el);
  } finally {
    if (prev === undefined) delete g.document;
    else g.document = prev;
  }
}

/** The Mayor card as City Hall draws it. */
function mayorCard(t: ReturnType<typeof town>): string {
  let html = '';
  evaluateMayorApproval(t.w, t.civ, [], false);
  withModals(t.w, (modals, el) => {
    (modals as unknown as { renderCityMayorClimateSection(s: WorldState, c: unknown): void }).renderCityMayorClimateSection(t.w, t.civ);
    html = el('city-mayor-climate-section').innerHTML;
  });
  return html.slice(html.indexOf('Term Promise'), html.indexOf('</div>', html.indexOf('Term Promise')));
}

function offer(w: WorldState): CivicDilemma {
  const d = evaluateElectionCampaignDilemma(w, w.getChosenCiv())!;
  w.pendingDilemmas = [d];
  w.activeDilemma = d;
  return d;
}

describe('the mandate perk after a win', () => {
  it('is asked ahead of a climate offer that is only waiting', () => {
    const t = town();
    const climate: CivicDilemma = { id: 'climate_offer:2:0', kind: 'climate_offer', title: 'Offer', description: '', choices: [] };
    t.w.pendingDilemmas = [climate];
    t.w.activeDilemma = climate;
    expect(stepMayorElectionAtPaceYear(t.w, 4).won).toBe(true);
    expect(t.w.pendingDilemmas.map((d) => d.kind)).toEqual(['mandate_perk', 'climate_offer']);
    expect(t.w.activeDilemma?.kind).toBe('mandate_perk');
  });
});

describe('when a pledge is judged', () => {
  it('a transit, smog or happiness pledge met at the ballot is kept, however late it was met', () => {
    for (const [plankId, target] of MET_NOW) {
      const t = town();
      const p = pledge(t, plankId, target);
      p.ticksTracked = 40;
      p.ticksCompliant = 0;
      stepMayorElectionAtPaceYear(t.w, 4);
      expect(p.status, plankId).toBe('kept');
    }
  });

  it('the tax pledge, which can be flipped at once, still has to hold for most of the term', () => {
    const t = town();
    const p = pledge(t, 'fiscal_discipline', 10);
    p.ticksTracked = 40;
    p.ticksCompliant = 10;
    stepMayorElectionAtPaceYear(t.w, 4);
    expect(p.status).toBe('broken');
  });

  it('each offered pledge says when it is judged', () => {
    const t = town();
    t.w.setTaxRate(t.civ.id, 9);
    for (const c of offer(t.w).choices) {
      expect(c.summary, c.id).toContain(c.id === 'fiscal_discipline' ? 'for most of the term' : 'by the next ballot');
    }
  });

  it('the off-track challenger follows the same rule', () => {
    for (const [plankId, target] of MET_NOW) {
      const t = town();
      const p = pledge(t, plankId, target);
      p.ticksTracked = 40;
      p.ticksCompliant = 0;
      tick(t);
      expect(t.civ.mayorChallenger ?? null, plankId).toBeNull();
    }
    const t = town();
    t.w.setTaxRate(t.civ.id, 7);
    const p = pledge(t, 'fiscal_discipline', 7);
    p.ticksTracked = 40;
    p.ticksCompliant = 0;
    tick(t);
    expect(t.civ.mayorChallenger?.cause).toBe('promise');
  });

  it('the card says when the tax pledge is at risk or out of reach, and only it asks for 60%', () => {
    const t = town(3);
    t.w.setTaxRate(t.civ.id, 7);
    const p = pledge(t, 'fiscal_discipline', 7);
    p.ticksTracked = 4;
    p.ticksCompliant = 1;
    expect(mayorCard(t)).toContain('At Risk');
    expect(mayorCard(t)).toContain('need ≥60%');
    p.ticksTracked = 100;
    p.ticksCompliant = 0;
    expect(mayorCard(t)).toContain('Out of reach');

    const smog = town(3);
    const q = pledge(smog, 'green_accord', -1);
    q.ticksTracked = 100;
    q.ticksCompliant = 0;
    const card = mayorCard(smog);
    expect(card).toContain('Not met yet');
    expect(card).toContain('by the next ballot');
    expect(card).not.toContain('60%');
  });

  it('a 9/9/4 tax split is not "7% or lower"', () => {
    const t = town();
    t.civ.taxPolicy = { residentialTaxPct: 9, commercialTaxPct: 9, industrialTaxPct: 4, landValueTaxPct: 0 };
    const p = pledge(t, 'fiscal_discipline', 7);
    expect(evaluatePromiseProgress(t.w, t.civ, p).met).toBe(false);
    p.ticksTracked = 40;
    p.ticksCompliant = 40;
    stepMayorElectionAtPaceYear(t.w, 4);
    expect(p.status).toBe('broken');
  });
});

describe('answering a pledge', () => {
  it('an offer left unopened is brought up to date when its dialog opens, and that target is the one kept', () => {
    const t = town();
    t.w.setTaxRate(t.civ.id, 9);
    const d = offer(t.w);
    expect(d.choices.find((c) => c.id === 'fiscal_discipline')!.pledgeTarget).toBe(7);
    t.w.setTaxRate(t.civ.id, 6); // 7% is already met now
    withModals(t.w, (modals, el) => {
      modals.openDilemma(t.w.activeDilemma!);
      expect(el('dilemma-choices').innerHTML).toContain('now 6%, pledge 5%');
      expect(el('dilemma-choices').innerHTML).not.toContain('pledge 7%');
      el('dilemma-form').dispatch('submit', { submitter: { getAttribute: () => 'fiscal_discipline' } });
    });
    expect(t.civ.mayorPromise).toMatchObject({ plankId: 'fiscal_discipline', targetValue: 5 });
  });

  it('a pledge with nothing left to do is dropped from a waiting offer', () => {
    const t = town();
    t.w.setTaxRate(t.civ.id, 9);
    offer(t.w);
    t.w.setTaxRate(t.civ.id, 5);
    withModals(t.w, (modals, el) => {
      modals.openDilemma(t.w.activeDilemma!);
      expect(el('dilemma-choices').innerHTML).not.toContain('value="fiscal_discipline"');
      expect(el('dilemma-choices').innerHTML).toContain('value="transit_push"');
    });
  });

  it('"Not now" closes the pledge dialog and leaves the offer waiting', () => {
    const t = town();
    const d = offer(t.w);
    withModals(t.w, (modals, el) => {
      modals.openDilemma(d);
      expect(el('dilemma-choices').innerHTML).toContain('data-dilemma-later');
      expect(el('dilemma-choices').innerHTML).toContain('Not now');
      el('dilemma-choices').dispatch('click', { target: { closest: (s: string) => (s === '[data-dilemma-later]' ? {} : null) } });
      expect(el('dilemma-dialog').open).toBe(false);
      expect(modals.isDilemmaActive()).toBe(false);
      expect(t.w.pendingDilemmas.map((x) => x.id)).toEqual([d.id]);
      modals.openDilemma(d);
      expect(el('dilemma-dialog').open).toBe(true);
    });
  });

  it('other council questions have no "Not now"', () => {
    const t = town();
    const d: CivicDilemma = { id: 'older', kind: 'grand_festival', title: 'Festival', description: '', choices: [{ id: 'later', label: 'Later', summary: 'Later' }] };
    t.w.pendingDilemmas = [d];
    t.w.activeDilemma = d;
    withModals(t.w, (modals, el) => {
      modals.openDilemma(d);
      expect(el('dilemma-choices').innerHTML).not.toContain('data-dilemma-later');
    });
  });

  it('answering late gives a pace year before anyone campaigns against the pledge', () => {
    const t = town(3);
    t.w.setTaxRate(t.civ.id, 9);
    pledge(t, 'fiscal_discipline', 7);
    for (let i = 0; i < t.w.paceYearTicks - 1; i++) {
      tick(t);
      expect(t.civ.mayorChallenger ?? null, `tick ${i + 1}`).toBeNull();
    }
    tick(t);
    tick(t);
    expect(t.civ.mayorChallenger?.cause).toBe('promise');
  });

  it('after a broken pledge a content faction only says when the challenger stands down', () => {
    const t = town(5);
    t.civ.mayorChallenger = generateOppositionChallenger(1, 4, 'merchants', 'Broken promise', 10, 'promise');
    t.civ.factions!.merchants.approval = 70;
    const hint = challengerStandDownHint(t.civ);
    expect(hint).toContain('Year 6');
    expect(hint).not.toContain('now 70%');
    expect(hint).not.toContain('bring');
    t.civ.factions!.merchants.approval = 50;
    expect(challengerStandDownHint(t.civ)).toContain('55% (now 50%)');
  });
});

describe('a pledge offer left for later', () => {
  it('does not hold back the council, which asks its own question and then comes back to the offer', () => {
    const t = town();
    const parked = offer(t.w);
    t.civ.era = 2;
    t.w.resolvedDilemmaIds = [];
    t.w.stepWorldTick();
    expect(t.w.activeDilemma?.id).toBe('worlds_fair');
    expect(t.w.pendingDilemmas.map((d) => d.id)).toEqual(['worlds_fair', parked.id]);

    expect(t.w.resolveCivicDilemma('worlds_fair', 'trade_expo')).toBe(true);
    expect(t.w.activeDilemma?.id).toBe(parked.id);
  });
});
