import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateBusinessEcosystem, hasDomesticCoalFeed, hasRefinedFuelSupply } from '../sim/businessEcosystem.ts';
import { getTileCommodityKinds } from '../sim/supplyChain.ts';
import { coalPowerBonusMult } from '../sim/utilities/power.ts';
import { setPortImportEnabled } from '../sim/exportContracts.ts';
import { refreshCivAviation } from '../sim/aviation.ts';
import type { Tile } from '../types.ts';

function seedTile(w: WorldState, x: number, y: number, civId: number, patch: Partial<Tile>): Tile {
  const t = w.tiles[y][x];
  Object.assign(t, {
    terrain: 'grass',
    elevation: 1,
    ownerCivId: civId,
    buildProgress: 100,
    hp: 100,
    maxHp: 100,
    ...patch,
  });
  return t;
}

describe('Coal, Oil, Fish & Game Supply Chain integration', () => {
  it('routes coal_fuel into steel and grants +12% coal power efficiency only with an active domestic supplier (never bare civ.coal)', () => {
    const w = new WorldState('living_pantheon', 1201);
    const civ = w.getChosenCiv();
    const cap = civ.capital!;

    // Bare stockpile without a domestic coal feed gives no power multiplier.
    civ.coal = 45;
    expect(hasDomesticCoalFeed(civ)).toBe(false);
    expect(coalPowerBonusMult(civ)).toBe(1);

    // Exhausted seam reports no coal_fuel commodity.
    const mine = seedTile(w, cap.x + 2, cap.y + 1, civ.id, {
      terrain: 'hill',
      elevation: 2,
      structure: 'coal_mine',
      resourceNode: 'coal',
      resourceAmount: 0,
    });
    expect(getTileCommodityKinds(mine)).not.toContain('coal_fuel');

    // Active seam produces coal_fuel; paired with a steel_mill/power_plant along a road triggers matching.
    mine.resourceAmount = 120;
    expect(getTileCommodityKinds(mine)).toContain('coal_fuel');
    seedTile(w, cap.x + 2, cap.y + 2, civ.id, { structure: 'road', roadStyle: 'street' });
    seedTile(w, cap.x + 3, cap.y + 2, civ.id, { structure: 'road', roadStyle: 'street' });
    seedTile(w, cap.x + 3, cap.y + 1, civ.id, { structure: 'steel_mill' });
    seedTile(w, cap.x + 4, cap.y + 1, civ.id, { structure: 'power_plant' });

    const { report } = evaluateBusinessEcosystem(w.tiles, civ);
    civ.businessEcosystem = report;
    expect(report.commodityFlows.some((f) => f.commodity === 'coal_fuel' && f.linkedBuyers > 0)).toBe(true);
    expect(hasDomesticCoalFeed(civ)).toBe(true);
    expect(coalPowerBonusMult(civ)).toBe(1.12);
  });

  it('routes crude_oil -> refinery -> refined_fuel, boosting aviation fuelBoosted status', () => {
    const w = new WorldState('living_pantheon', 1202);
    const civ = w.getChosenCiv();
    civ.era = 3;
    const cap = civ.capital!;

    seedTile(w, cap.x + 2, cap.y + 2, civ.id, { structure: 'road', roadStyle: 'street' });
    seedTile(w, cap.x + 3, cap.y + 2, civ.id, { structure: 'road', roadStyle: 'street' });
    seedTile(w, cap.x + 4, cap.y + 2, civ.id, { structure: 'road', roadStyle: 'street' });

    const derrick = seedTile(w, cap.x + 2, cap.y + 1, civ.id, {
      structure: 'oil_derrick',
      resourceNode: 'oil',
      resourceAmount: 140,
    });
    expect(getTileCommodityKinds(derrick)).toContain('crude_oil');

    const ref = seedTile(w, cap.x + 3, cap.y + 1, civ.id, {
      structure: 'refinery',
    });
    expect(getTileCommodityKinds(ref)).toContain('refined_fuel');

    const ap = seedTile(w, cap.x + 4, cap.y + 1, civ.id, {
      structure: 'regional_airport',
      powered: true,
    });
    const seaport = seedTile(w, cap.x + 5, cap.y + 1, civ.id, {
      structure: 'cargo_seaport',
      powered: true,
    });

    const { report } = evaluateBusinessEcosystem(w.tiles, civ);
    civ.businessEcosystem = report;
    expect(report.commodityFlows.some((f) => f.commodity === 'crude_oil' && f.linkedBuyers > 0)).toBe(true);
    expect(report.commodityFlows.some((f) => f.commodity === 'refined_fuel' && f.supplierCount > 0)).toBe(true);
    expect(hasRefinedFuelSupply(civ)).toBe(true);

    refreshCivAviation(w.tiles, civ, [derrick, ref, ap, seaport]);
    expect(civ.aviation?.fuelBoosted).toBe(true);
  });

  it('connects fish shoal docks & hunting lodges as fresh_seafood_game feeding markets & bistros', () => {
    const w = new WorldState('living_pantheon', 1203);
    const civ = w.getChosenCiv();
    const cap = civ.capital!;

    seedTile(w, cap.x + 2, cap.y + 2, civ.id, { structure: 'road', roadStyle: 'street' });
    seedTile(w, cap.x + 3, cap.y + 2, civ.id, { structure: 'road', roadStyle: 'street' });
    const lodge = seedTile(w, cap.x + 2, cap.y + 1, civ.id, {
      structure: 'hunting_lodge',
    });
    expect(getTileCommodityKinds(lodge)).toContain('fresh_seafood_game');

    seedTile(w, cap.x + 3, cap.y + 1, civ.id, { structure: 'bistro' });
    const { report } = evaluateBusinessEcosystem(w.tiles, civ);
    expect(report.commodityFlows.some((f) => f.commodity === 'fresh_seafood_game' && f.linkedBuyers > 0)).toBe(true);
  });

  it('allows toggling port import channels for coal and oil', () => {
    const w = new WorldState('living_pantheon', 1204);
    const civ = w.getChosenCiv();
    setPortImportEnabled(civ, 'coal', true);
    setPortImportEnabled(civ, 'oil', true);
    expect(civ.portImports?.coal).toBe(true);
    expect(civ.portImports?.oil).toBe(true);
    const roundTrip = WorldState.deserialize(w.serialize());
    expect(roundTrip.getChosenCiv().portImports?.coal).toBe(true);
    expect(roundTrip.getChosenCiv().portImports?.oil).toBe(true);
  });

  it('requires upstream crude_oil and buildProgress === 100 before activating refined_fuel or coal_fuel', () => {
    const w = new WorldState('living_pantheon', 1205);
    const civ = w.getChosenCiv();
    const cap = civ.capital!;
    seedTile(w, cap.x + 2, cap.y + 2, civ.id, { structure: 'road', roadStyle: 'street' });
    // Standalone refinery with zero crude_oil supplier or oil import does not activate refined_fuel
    seedTile(w, cap.x + 2, cap.y + 1, civ.id, { structure: 'refinery', buildProgress: 100 });
    // Half-built coal_mine (85%) does not activate coal_fuel
    seedTile(w, cap.x + 3, cap.y + 1, civ.id, {
      structure: 'coal_mine',
      resourceNode: 'coal',
      resourceAmount: 100,
      buildProgress: 85,
    });
    const { report } = evaluateBusinessEcosystem(w.tiles, civ);
    civ.businessEcosystem = report;
    expect(hasRefinedFuelSupply(civ)).toBe(false);
    expect(hasDomesticCoalFeed(civ)).toBe(false);
  });
});
