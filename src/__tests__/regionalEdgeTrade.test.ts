import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  computeRegionalPrices,
  evaluateNeighborContracts,
  evaluateOffMapCommuters,
  getOffMapNeighbors,
  importedBorderPowerMw,
} from '../sim/regional.ts';
import type { BorderEdgeConnection } from '../types.ts';

describe('Regional Edge Trade & Commuter Rail', () => {
  it('generates deterministic off-map neighbors and bounded fluctuating commodity prices', () => {
    const n1 = getOffMapNeighbors(42);
    const n2 = getOffMapNeighbors(42);
    expect(n1).toEqual(n2);
    expect(n1.map((n) => n.side)).toEqual(['N', 'E', 'S', 'W']);

    const winterP = computeRegionalPrices(42, 3, 120, 'Winter');
    const summerP = computeRegionalPrices(42, 3, 120, 'Summer');
    for (const key of ['goods', 'food', 'wood', 'stone', 'energy', 'water'] as const) {
      expect(winterP[key].mult).toBeGreaterThanOrEqual(0.72);
      expect(winterP[key].mult).toBeLessThanOrEqual(1.38);
      expect(['up', 'down', 'flat']).toContain(winterP[key].trend);
    }
    expect(winterP.energy.mult).toBeGreaterThanOrEqual(summerP.energy.mult);
  });

  it('supports cross-border power/water import and export contracts respecting edgeTradePolicy', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.era = 2;
    civ.population = 400;
    civ.gold = 1000;
    const conns: BorderEdgeConnection[] = [
      { id: 'n_rail', side: 'N', x: 64, y: 0, kind: 'rail', civId: civ.id },
      { id: 'e_sea', side: 'E', x: 255, y: 64, kind: 'sea', civId: civ.id },
    ];

    expect(w.setEdgeTradePolicy(civ.id, 'power', 'import')).toBe(true);
    expect(w.setEdgeTradePolicy(civ.id, 'water', 'export')).toBe(true);

    const prices = computeRegionalPrices(7, 2, 40, 'Summer');
    const contracts = evaluateNeighborContracts(
      conns,
      civ,
      { goodsProduced: 100, goodsDemanded: 50, poweredPct: 95, wateredPct: 95, hasPort: true, hasAirport: true },
      prices
    );
    expect(importedBorderPowerMw(contracts)).toBeGreaterThan(0);
    expect(contracts.some((c) => c.kind === 'export_water' && c.active)).toBe(true);
    expect(contracts.some((c) => c.kind === 'export_power' && c.active)).toBe(false);

    // Policy persists across compact & snapshot saves
    const compact = WorldState.deserialize(w.serialize());
    expect(compact.getChosenCiv().edgeTradePolicy).toEqual({ power: 'import', water: 'export' });
    const snap = new WorldState();
    snap.restoreFromSnapshot(JSON.parse(JSON.stringify(w.toSnapshot())));
    expect(snap.getChosenCiv().edgeTradePolicy).toEqual({ power: 'import', water: 'export' });
  });

  it('computes solo-friendly off-map commuter rail inflows and target regional trains', () => {
    const conns: BorderEdgeConnection[] = [
      { id: 'n_rail', side: 'N', x: 64, y: 0, kind: 'rail', civId: 1 },
      { id: 'w_hsr', side: 'W', x: 0, y: 64, kind: 'hsr', civId: 1 },
    ];
    const summary = evaluateOffMapCommuters(conns, { id: 1, era: 3, population: 1200 }, { stations: 2, ports: 1, airports: 1 });
    expect(summary.totalCommuters).toBeGreaterThan(100);
    expect(summary.fareGoldPerTick).toBeGreaterThan(0);
    expect(summary.targetRegionalTrains).toBe(2);
  });
});
