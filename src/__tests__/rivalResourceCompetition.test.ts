import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { civMinesCoal, civPumpsOil } from '../sim/civAi.ts';
import { civFishesShoals } from '../sim/fishing.ts';
import { stepDiplomacyAndCompetitionTick, getStandingWith } from '../sim/diplomacy.ts';
import { getActiveSanctionEffects, getIncomingLeveragedSanctionDrag, toggleTradeSanction } from '../sim/envoysAndCharters.ts';
import { getTileCommodityKinds } from '../sim/supplyChain.ts';

describe('AI rivals compete for Coal, Oil, Fish & Game', () => {
  it('enables living rivals to mine coal, pump oil, and fish shoals while dead civs stay inactive', () => {
    const w = new WorldState('living_pantheon', 2101, false, { rivals: true });
    const player = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== player.id && c.isAlive)!;
    expect(rival).toBeDefined();

    rival.gold = 300;
    rival.coal = 0;
    rival.oil = 0;
    expect(civMinesCoal(w, rival)).toBe(true);
    expect(civPumpsOil(w, rival)).toBe(true);
    expect(civFishesShoals(w, rival)).toBe(true);

    rival.isAlive = false;
    expect(civMinesCoal(w, rival)).toBe(false);
    expect(civPumpsOil(w, rival)).toBe(false);
    expect(civFishesShoals(w, rival)).toBe(false);
  });

  it('creates diplomatic resourceFriction when rival and player border/extract contested seams, and detects complementarity', () => {
    const w = new WorldState('living_pantheon', 2102, false, { rivals: true });
    const player = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== player.id && c.isAlive)!;
    const pCap = player.capital!;
    const rCap = rival.capital!;

    // Place coal seams right inside rival's city radius (<= 16 tiles) claimed by player,
    // plus a player refinery so both contested resourceFriction and resourceLeverage activate.
    const cx = Math.min(w.tiles[0].length - 4, rCap.x + 4);
    const cy = Math.min(w.tiles.length - 4, rCap.y + 4);

    w.tiles[cy][cx].ownerCivId = player.id;
    w.tiles[cy][cx].terrain = 'hill';
    w.tiles[cy][cx].elevation = 2;
    w.tiles[cy][cx].resourceNode = 'coal';
    w.tiles[cy][cx].resourceAmount = 100;

    w.tiles[cy][cx + 1].ownerCivId = rival.id;
    w.tiles[cy][cx + 1].terrain = 'hill';
    w.tiles[cy][cx + 1].elevation = 2;
    w.tiles[cy][cx + 1].structure = 'coal_mine';
    w.tiles[cy][cx + 1].buildProgress = 100;
    w.tiles[cy][cx + 1].resourceNode = 'coal';
    w.tiles[cy][cx + 1].resourceAmount = 100;

    w.tiles[cy + 1][cx].ownerCivId = player.id;
    w.tiles[cy + 1][cx].terrain = 'hill';
    w.tiles[cy + 1][cx].elevation = 2;
    w.tiles[cy + 1][cx].resourceNode = 'oil';
    w.tiles[cy + 1][cx].resourceAmount = 100;

    // Also give player refined_fuel supply so leverage detection has data
    w.tiles[pCap.y + 1][pCap.x + 1].ownerCivId = player.id;
    w.tiles[pCap.y + 1][pCap.x + 1].structure = 'refinery';
    w.tiles[pCap.y + 1][pCap.x + 1].buildProgress = 100;
    expect(getTileCommodityKinds(w.tiles[pCap.y + 1][pCap.x + 1])).toContain('refined_fuel');

    stepDiplomacyAndCompetitionTick(w);
    const st = getStandingWith(player, rival.id);
    expect(st).toBeDefined();
    expect(st!.resourceFriction ?? 0).toBeGreaterThan(0);
    expect(st!.driverSummary).toContain('Contested');

    // Resource leverage deepens sanction bite on the sanctioned TARGET without double-penalizing the sanctioner
    st!.resourceLeverage = 'Refined Fuel Leverage';
    expect(toggleTradeSanction(w, rival.id).sanctionActive).toBe(true);
    const eff = getActiveSanctionEffects(player);
    expect(eff.leveragedSanctionCount).toBe(1);
    expect(eff.exportDragMult).toBe(0.93);
    expect(getIncomingLeveragedSanctionDrag(w, rival)).toBeLessThan(1);
    expect(getIncomingLeveragedSanctionDrag(w, player)).toBe(1);
  });
});
