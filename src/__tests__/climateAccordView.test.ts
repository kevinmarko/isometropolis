import { beforeEach, describe, expect, it } from 'vitest';
import type { Civilization } from '../types.ts';
import { climateOfferFrom, stepClimateDiplomacyTick } from '../sim/climateDiplomacy.ts';
import { CLIMATE_ACCORD } from '../sim/climatePledge.ts';
import { getStandingWith, toggleClimateAccordBetween } from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';
import { accordButton, climateCardHtml } from '../ui/climateAccordView.ts';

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
