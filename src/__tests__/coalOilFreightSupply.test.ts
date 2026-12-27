import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  FUEL_AUTO_IMPORT_CUSHION_GOLD,
  billFuelAutoImports,
  evaluateBusinessEcosystem,
} from '../sim/businessEcosystem.ts';
import { buildResourceDepositsLedger } from '../sim/resourceLedger.ts';
import { renderResourceDepositsLedgerHtml } from '../ui/resourceLedgerView.ts';
import { evaluateSpatialSupplyChain } from '../sim/supplyChain.ts';
import { coalPowerBonusMult } from '../sim/utilities/power.ts';
import { MAP_SIZE, type StructureType, type Tile } from '../types.ts';

function clearFlat(world: WorldState, civId: number, x0 = 40, y0 = 40, w = 24, h = 24): void {
  for (let y = y0; y < y0 + h && y < MAP_SIZE; y++) {
    for (let x = x0; x < x0 + w && x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.ownerCivId = civId;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.buildProgress = 100;
      t.hp = 100;
      t.maxHp = 100;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.vacantSince = undefined;
    }
  }
}

function put(world: WorldState, civId: number, x: number, y: number, structure: StructureType): Tile {
  const t = world.tiles[y][x];
  t.ownerCivId = civId;
  t.structure = structure;
  t.buildProgress = 100;
  t.powered = true;
  t.watered = true;
  t.roadConnected = true;
  t.hp = 150;
  t.maxHp = 150;
  return t;
}

describe('coal & oil wired into freight / B2B supply chain', () => {
  it('links power_plant and gas_plant over freight without penalizing zero-coal civs', () => {
    const world = new WorldState('archipelago_realms', 11);
    const civ = world.getChosenCiv();
    civ.era = 3;
    civ.coal = 0;
    civ.oil = 0;
    civ.gold = 500;
    clearFlat(world, civ.id);

    for (let x = 44; x <= 56; x++) put(world, civ.id, x, 50, 'road');
    const mine = put(world, civ.id, 44, 49, 'coal_mine');
    mine.resourceNode = 'coal';
    mine.resourceAmount = 100;
    put(world, civ.id, 46, 49, 'power_plant');
    const derrick = put(world, civ.id, 49, 49, 'oil_derrick');
    derrick.resourceNode = 'oil';
    derrick.resourceAmount = 120;
    put(world, civ.id, 51, 49, 'refinery');
    put(world, civ.id, 53, 49, 'gas_plant');
    put(world, civ.id, 55, 49, 'steel_mill');

    const eco = evaluateBusinessEcosystem(world.tiles, civ);
    expect(eco.report.powerPlantsFueledByFreight).toBe(1);
    expect(eco.report.gasPlantsFueledByFreight).toBe(1);
    expect(eco.report.heavyIndustryFueledByFreight).toBeGreaterThanOrEqual(1);
    expect(coalPowerBonusMult(eco.report ? { businessEcosystem: eco.report } : undefined)).toBe(1.12);

    // Exhausting seam clears freight linkage cleanly and never crashes power plants.
    mine.resourceNode = 'none';
    mine.resourceAmount = 0;
    civ.coal = 0;
    const sp = evaluateSpatialSupplyChain(world, civ);
    expect(sp.extractorCount).toBeGreaterThanOrEqual(1);
  });

  it('auto-imports fuel over gateways when seams run dry, bills idempotently, and respects toggle + cushion', () => {
    const world = new WorldState('archipelago_realms', 19);
    const civ = world.getChosenCiv();
    civ.era = 3;
    civ.coal = 5;
    civ.oil = 5;
    civ.coalTradePolicy = 'export';
    civ.oilTradePolicy = 'export';
    civ.gold = FUEL_AUTO_IMPORT_CUSHION_GOLD + 200;
    civ.autoImportFuel = undefined;
    civ.fuelAutoImportBilledTick = undefined;
    civ.capital = { x: 45, y: 49 };
    clearFlat(world, civ.id);

    for (let x = 44; x <= 54; x++) put(world, civ.id, x, 50, 'road');
    put(world, civ.id, 45, 49, 'town_hall');
    // Exhausted mine and derrick
    const dryMine = put(world, civ.id, 44, 49, 'coal_mine');
    dryMine.resourceNode = 'none';
    dryMine.resourceAmount = 0;
    const dryDerrick = put(world, civ.id, 48, 49, 'oil_derrick');
    dryDerrick.resourceNode = 'none';
    dryDerrick.resourceAmount = 0;
    put(world, civ.id, 46, 49, 'power_plant');
    put(world, civ.id, 50, 49, 'gas_plant');
    const port = put(world, civ.id, 52, 49, 'cargo_seaport');
    port.blockaded = false;

    const eco = evaluateBusinessEcosystem(world.tiles, civ, undefined, undefined, {
      hasBorderFreightGateway: true,
    });
    expect(eco.report.coalAutoImportTons).toBeGreaterThan(0);
    expect(eco.report.oilAutoImportTons).toBeGreaterThan(0);
    expect(eco.report.fuelAutoImportGoldPerTick).toBeGreaterThan(0);

    const goldBefore = civ.gold;
    world.totalTicks = 42;
    billFuelAutoImports(world, civ, eco.report);
    const goldAfterFirst = civ.gold;
    expect(goldAfterFirst).toBeLessThan(goldBefore);
    // Re-calling on the same tick does not double-bill.
    billFuelAutoImports(world, civ, eco.report);
    expect(civ.gold).toBe(goldAfterFirst);

    // Deposits ledger surfaces freight & auto-import status.
    civ.businessEcosystem = eco.report;
    const ledger = buildResourceDepositsLedger(world, civ.id);
    expect(ledger.coal.autoImportTonsPerTick).toBeGreaterThan(0);
    expect(ledger.oil.autoImportTonsPerTick).toBeGreaterThan(0);
    const html = renderResourceDepositsLedgerHtml(ledger);
    expect(html).toContain('Freight:');
    expect(html).toContain('Auto-import');

    // Disabling auto-import stops dry-seam imports.
    civ.autoImportFuel = false;
    const disabledEco = evaluateBusinessEcosystem(world.tiles, civ, undefined, undefined, {
      hasBorderFreightGateway: true,
    });
    expect(disabledEco.report.fuelAutoImportGoldPerTick).toBe(0);

    // Below treasury cushion, auto-import stops spending gold.
    civ.autoImportFuel = true;
    civ.gold = FUEL_AUTO_IMPORT_CUSHION_GOLD - 20;
    const lowGoldEco = evaluateBusinessEcosystem(world.tiles, civ, undefined, undefined, {
      hasBorderFreightGateway: true,
    });
    expect(lowGoldEco.report.fuelAutoImportGoldPerTick).toBe(0);
  });

  it('round-trips autoImportFuel and fuelAutoImportBilledTick across saves and defaults old saves cleanly', () => {
    const world = new WorldState('archipelago_realms', 23);
    const civ = world.getChosenCiv();
    civ.autoImportFuel = false;
    civ.fuelAutoImportBilledTick = 77;
    evaluateCitySystems(world);

    const loaded = WorldState.deserialize(world.serialize());
    expect(loaded.getChosenCiv().autoImportFuel).toBe(false);
    expect(loaded.getChosenCiv().fuelAutoImportBilledTick).toBe(77);

    const snap = world.toSnapshot();
    const fromSnap = new WorldState('archipelago_realms', 23);
    fromSnap.restoreFromSnapshot(snap, true);
    expect(fromSnap.getChosenCiv().autoImportFuel).toBe(false);
    expect(fromSnap.getChosenCiv().fuelAutoImportBilledTick).toBe(77);

    const parsed = JSON.parse(world.serialize());
    for (const c of parsed.civs) {
      delete c.autoImportFuel;
      delete c.fuelAutoImportBilledTick;
    }
    const legacy = WorldState.deserialize(JSON.stringify(parsed));
    expect(legacy.getChosenCiv().autoImportFuel).toBeUndefined();
    expect(legacy.getChosenCiv().fuelAutoImportBilledTick).toBeUndefined();
  });
});
