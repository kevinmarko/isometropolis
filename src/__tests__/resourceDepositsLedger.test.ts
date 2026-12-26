import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { buildResourceDepositsLedger } from '../sim/resourceLedger.ts';
import { renderResourceDepositsLedgerHtml } from '../ui/resourceLedgerView.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

function freshWorld(): WorldState {
  return cachedWorldFromKey('ledger-base:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
}

describe('Resources & Deposits Ledger', () => {
  it('lists exhausted mines and derricks first, tracks active yields, and exposes camera jump data', () => {
    const w = freshWorld();
    const civ = w.getChosenCiv();
    civ.coal = 18;
    civ.oil = 24;

    // Clear test patch
    for (let y = 30; y <= 50; y++) {
      for (let x = 30; x <= 50; x++) {
        const t = w.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.structure = 'none';
        t.zone = 'none';
        t.resourceNode = 'none';
        t.resourceAmount = 0;
        t.ownerCivId = civ.id;
      }
    }

    // Active & dry coal mines + unclaimed seam
    const activeCoal = w.tiles[35][35];
    activeCoal.structure = 'coal_mine';
    activeCoal.buildProgress = 100;
    activeCoal.resourceNode = 'coal';
    activeCoal.resourceAmount = 120;

    const dryCoal = w.tiles[36][35];
    dryCoal.structure = 'coal_mine';
    dryCoal.buildProgress = 100;
    dryCoal.resourceNode = 'none';
    dryCoal.resourceAmount = 0;

    const bareSeam = w.tiles[37][35];
    bareSeam.resourceNode = 'coal';
    bareSeam.resourceAmount = 95;

    // Active & dry oil derricks + refinery
    const activeOil = w.tiles[40][40];
    activeOil.structure = 'oil_derrick';
    activeOil.buildProgress = 100;
    activeOil.resourceNode = 'oil';
    activeOil.resourceAmount = 210;

    const dryOil = w.tiles[41][40];
    dryOil.structure = 'oil_derrick';
    dryOil.buildProgress = 100;
    dryOil.resourceNode = 'none';
    dryOil.resourceAmount = 0;

    const ref = w.tiles[42][40];
    ref.structure = 'refinery';
    ref.buildProgress = 100;

    // Fish shoal: one active, one recovering, near a fishing wharf
    const wharf = w.tiles[45][45];
    wharf.structure = 'fishing_wharf';
    wharf.buildProgress = 100;
    const activeShoal = w.tiles[45][46];
    activeShoal.terrain = 'water';
    activeShoal.elevation = 0;
    activeShoal.resourceNode = 'fish';
    activeShoal.resourceAmount = 42;
    const lowShoal = w.tiles[45][47];
    lowShoal.terrain = 'water';
    lowShoal.elevation = 0;
    lowShoal.resourceNode = 'fish';
    lowShoal.resourceAmount = 1;

    // Hunting lodge with poor habitat (surrounded by road)
    const lodge = w.tiles[32][32];
    lodge.structure = 'hunting_lodge';
    lodge.buildProgress = 100;
    for (let y = 30; y <= 34; y++) {
      for (let x = 30; x <= 34; x++) {
        if (x === 32 && y === 32) continue;
        w.tiles[y][x].structure = 'road';
      }
    }

    const ledger = buildResourceDepositsLedger(w, civ.id);
    expect(ledger.coal.visible).toBe(true);
    expect(ledger.coal.activeMines).toBeGreaterThanOrEqual(1);
    expect(ledger.coal.exhaustedMines).toBe(1);
    expect(ledger.coal.sites[0].status).toBe('exhausted');
    expect(ledger.coal.sites[0].x).toBe(35);
    expect(ledger.coal.sites[0].y).toBe(36);

    expect(ledger.oil.visible).toBe(true);
    expect(ledger.oil.exhaustedDerricks).toBe(1);
    expect(ledger.oil.workingRefineries).toBeGreaterThanOrEqual(1);
    expect(ledger.oil.refined).toBe(true);
    expect(ledger.oil.sites[0].status).toBe('exhausted');
    expect(ledger.oil.sites[0].x).toBe(40);
    expect(ledger.oil.sites[0].y).toBe(41);

    expect(ledger.fish.activeShoals).toBeGreaterThanOrEqual(1);
    expect(ledger.fish.recoveringShoals).toBeGreaterThanOrEqual(1);
    expect(ledger.game.activeLodges + ledger.game.poorHabitatLodges).toBeGreaterThanOrEqual(1);
    expect(ledger.totalExhaustedCount).toBe(2);

    const html = renderResourceDepositsLedgerHtml(ledger);
    expect(html).toContain('Dry Coal Mine (35,36)');
    expect(html).toContain('Dry Oil Derrick (40,41)');
    expect(html).toContain('data-resource-jump-x="35"');
    expect(html).toContain('data-resource-jump-y="36"');
    expect(html).toContain('Exhausted');
    expect(html).toContain('Refined');
    expect(html).toContain('2 exhausted mines/derricks');
  });

  it('hides coal and oil cards for legacy saves without coal/oil stock fields', () => {
    const w = freshWorld();
    const civ = w.getChosenCiv();
    delete civ.coal;
    delete civ.oil;
    const ledger = buildResourceDepositsLedger(w, civ.id);
    expect(ledger.coal.visible).toBe(false);
    expect(ledger.oil.visible).toBe(false);
    const html = renderResourceDepositsLedgerHtml(ledger);
    expect(html).not.toContain('Coal Seams');
    expect(html).not.toContain('Oil Fields');
    expect(html).toContain('Fish Shoals');
    expect(html).toContain('Hunting Grounds');
  });
});
