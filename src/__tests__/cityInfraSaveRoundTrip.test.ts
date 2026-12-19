import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  acceptExportContract,
  ensureCivSupplyEconomy,
  refreshExportContracts,
  setPortImportEnabled,
} from '../sim/exportContracts.ts';
import { refreshCivSeaport } from '../sim/seaport.ts';
import { stepUnitsRealtime } from '../sim/units.ts';

describe('City Gameplay & Infra Save Round-Trip & Legacy Compatibility', () => {
  it('preserves all 11 structures, tile styles, units, seaport, portImports, exportContracts, and supplyProfits across compact serialize and snapshot', () => {
    const w = new WorldState('living_pantheon', 909, false, { rivals: false });
    w.infiniteMana = true;
    const civ = w.getChosenCiv()!;
    civ.era = 3;

    // Clear a clean workspace area (20..42, 20..36)
    for (let y = 20; y <= 36; y++) {
      for (let x = 20; x <= 42; x++) {
        const t = w.tiles[y][x];
        t.terrain = y >= 32 ? 'water' : 'grass';
        t.elevation = y >= 32 ? 0 : 1;
        t.structure = 'none';
        t.zone = 'none';
        t.ownerCivId = civ.id;
        t.powered = true;
        t.watered = true;
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.elevatedDeck = undefined;
      }
    }

    w.tiles[27][30].structure = 'substation';
    w.tiles[27][30].powered = true;
    w.tiles[27][28].structure = 'nuclear_plant';
    w.tiles[27][28].powered = true;
    for (let x = 22; x <= 33; x++) {
      w.tiles[30][x].structure = 'road';
      w.tiles[30][x].roadConnected = true;
    }
    w.tiles[32][22].structure = 'canal';
    w.tiles[32][22].canalStyle = 'venetian';
    w.tiles[32][23].structure = 'canal_footbridge';
    w.tiles[32][23].canalStyle = 'dutch';

    w.tiles[31][22].structure = 'water_taxi_stop';
    w.tiles[31][24].structure = 'seawall';
    w.tiles[32][25].structure = 'flood_dam';
    w.tiles[31][26].structure = 'pedestrian_street';
    w.tiles[31][26].plazaStyle = 'night_market_street';

    w.tiles[31][28].structure = 'cargo_quay';
    w.tiles[31][29].structure = 'gantry_crane';
    w.tiles[29][28].structure = 'rail_transfer_yard';
    w.tiles[29][30].structure = 'container_yard';
    w.tiles[31][32].structure = 'cruise_pier';

    w.tiles[24][22].structure = 'steel_mill';
    w.tiles[24][25].structure = 'semiconductor_fab';

    w.tiles[22][30].structure = 'highway_interchange';
    w.tiles[22][30].elevatedDeck = { kind: 'highway', roadDir: 4, interchangeId: 1, interchangeKind: 'diamond' };

    for (let y = 20; y <= 36; y++) {
      for (let x = 20; x <= 42; x++) {
        if (w.tiles[y][x].structure !== 'none') w.tiles[y][x].buildProgress = 100;
      }
    }

    // Recompute modular seaport & configure supply chain economy
    refreshCivSeaport(civ, w.tiles);
    expect(civ.seaport).toBeDefined();

    ensureCivSupplyEconomy(civ);
    setPortImportEnabled(civ, 'ore', true);
    refreshExportContracts(civ, w.totalTicks);
    const offer = civ.exportContracts!.find((c) => c.status === 'available')!;
    expect(acceptExportContract(civ, offer.id, w.totalTicks)).toBe(true);
    civ.supplyProfits!.steel_auto = 42.5;
    civ.supplyProfits!.totalDeliveredCount = 3;

    // Spawn water_taxi and freight_truck with new fields
    w.spawnUnit({
      role: 'water_taxi',
      civId: civ.id,
      x: 22.5,
      y: 32.5,
      tx: 23.5,
      ty: 32.5,
      state: 'move',
      homeX: 22,
      homeY: 31,
      railDestX: 22,
      railDestY: 31,
      berthTimer: 4.5,
      carryType: 'none',
      carryAmount: 0,
      hp: 80,
      maxHp: 80,
      attack: 0,
      cooldown: 0,
      era: civ.era,
      animPhase: 0,
      stateTimer: 0,
    });
    w.spawnUnit({
      role: 'freight_truck',
      civId: civ.id,
      x: 25.5,
      y: 26.5,
      tx: 26.5,
      ty: 26.5,
      state: 'move',
      homeX: 24,
      homeY: 24,
      railDestX: 28,
      railDestY: 26,
      cargoChain: 'steel_auto',
      cargoValue: 9.25,
      carryType: 'none',
      carryAmount: 0,
      hp: 120,
      maxHp: 120,
      attack: 0,
      cooldown: 0,
      era: civ.era,
      animPhase: 0,
      stateTimer: 0,
    });

    const assertStatePreserved = (rw: WorldState) => {
      expect(rw.tiles[32][22].canalStyle).toBe('venetian');
      expect(rw.tiles[32][23].structure).toBe('canal_footbridge');
      expect(rw.tiles[32][23].canalStyle).toBe('dutch');
      expect(rw.tiles[31][22].structure).toBe('water_taxi_stop');
      expect(rw.tiles[31][24].structure).toBe('seawall');
      expect(rw.tiles[32][25].structure).toBe('flood_dam');
      expect(rw.tiles[31][26].structure).toBe('pedestrian_street');
      expect(rw.tiles[31][26].plazaStyle).toBe('night_market_street');
      expect(rw.tiles[31][28].structure).toBe('cargo_quay');
      expect(rw.tiles[31][29].structure).toBe('gantry_crane');
      expect(rw.tiles[29][28].structure).toBe('rail_transfer_yard');
      expect(rw.tiles[29][30].structure).toBe('container_yard');
      expect(rw.tiles[31][32].structure).toBe('cruise_pier');
      expect(rw.tiles[24][22].structure).toBe('steel_mill');
      expect(rw.tiles[24][25].structure).toBe('semiconductor_fab');
      expect(rw.tiles[22][30].elevatedDeck?.interchangeKind).toBe('diamond');

      const rc = rw.getChosenCiv()!;
      expect(rc.seaport).toEqual(civ.seaport);
      expect(rc.portImports?.ore).toBe(true);
      expect(rc.exportContracts?.find((c) => c.id === offer.id)?.status).toBe('active');
      expect(rc.supplyProfits?.steel_auto).toBe(42.5);
      expect(rc.supplyProfits?.totalDeliveredCount).toBe(3);

      const taxi = rw.units.find((u) => u.role === 'water_taxi');
      const truck = rw.units.find((u) => u.role === 'freight_truck');
      expect(taxi?.berthTimer).toBe(4.5);
      expect(truck?.cargoChain).toBe('steel_auto');
      expect(truck?.cargoValue).toBe(9.25);

      // Stepping deterministically after restore should not throw or produce NaNs
      stepUnitsRealtime(rw, 0.2);
      expect(Number.isFinite(taxi!.x) && Number.isFinite(truck!.x)).toBe(true);
    };

    // 1. Compact serialize / deserialize round-trip
    const compact = w.serialize();
    const fromCompact = WorldState.deserialize(compact);
    assertStatePreserved(fromCompact);

    // 2. Snapshot toSnapshot / restoreFromSnapshot round-trip
    const snap = w.toSnapshot();
    const fromSnap = new WorldState('living_pantheon', 1, false, { rivals: false });
    fromSnap.restoreFromSnapshot(snap, true);
    assertStatePreserved(fromSnap);
  });

  it('migrates saves lacking new optional city-gameplay fields cleanly', () => {
    const w = new WorldState('living_pantheon', 101, false, { rivals: false });
    const snap = w.toSnapshot();
    for (const c of snap.civs) {
      delete c.seaport;
      delete c.portImports;
      delete c.exportContracts;
      delete c.supplyProfits;
    }
    const compactRaw = JSON.parse(w.serialize()) as Record<string, unknown>;
    if (Array.isArray(compactRaw.tileExtras)) {
      compactRaw.tileExtras = (compactRaw.tileExtras as Array<[number, Record<string, unknown>]>).map(([i, ex]) => {
        const clone = { ...ex };
        delete clone.pls;
        delete clone.cst;
        return [i, clone];
      });
    }

    const r1 = new WorldState('living_pantheon', 1, false, { rivals: false });
    expect(() => r1.restoreFromSnapshot(snap, true)).not.toThrow();
    expect(() => WorldState.deserialize(JSON.stringify(compactRaw))).not.toThrow();
  });
});
