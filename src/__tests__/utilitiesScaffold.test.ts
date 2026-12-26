/**
 * Utilities overhaul scaffold (docs/features/utilities-overhaul.md): the 12 new structures place, the
 * water-intake rule holds, the new save fields round-trip, the new sources join the power / water seeding,
 * and `civ.utilityLedger` is filled. Workstreams A-D add their own deeper tests (utilPower*, utilWater*, ...).
 */
import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { getFixedMultiTileDims } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { NEW_UTILITY_TYPES, needsWaterIntake } from '../sim/utilities/common.ts';
import type { StructureType, ToolId } from '../types.ts';

const TOOL_OF: Record<string, ToolId> = {
  gas_plant: 'civ_gas_plant',
  wind_turbine: 'civ_wind_turbine',
  solar_farm: 'civ_solar_farm',
  nuclear_plant: 'civ_nuclear_plant',
  water_well: 'civ_water_well',
  water_pump: 'civ_water_pump',
  water_tower: 'civ_water_tower',
  water_treatment: 'civ_water_treatment',
  sewage_outfall: 'civ_sewage_outfall',
  sewage_plant: 'civ_sewage_plant',
  landfill: 'civ_landfill',
  incinerator: 'civ_incinerator',
  compost_yard: 'civ_compost',
  plasma_gasifier: 'civ_plasma_waste',
};

/** A flat, owned 30x30 arena at (30..59, 30..59), Age III, AI auto-build off. */
function arena(): WorldState {
  const w = cachedWorldFromKey('utilitiesScaffold:default', () => new WorldState());
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  for (let y = 30; y < 60; y++) {
    for (let x = 30; x < 60; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.waterPipe = false;
    }
  }
  return w;
}

/** Turns column x0..x0+1 of rows y0..y0+h-1 into shallow lake water. */
function lake(w: WorldState, x0: number, y0: number, h: number): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + 2; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'water';
      t.elevation = 0;
    }
  }
}

function finish(w: WorldState, st: StructureType): void {
  for (let y = 30; y < 60; y++) for (let x = 30; x < 60; x++) {
    const t = w.tiles[y][x];
    if (t.structure === st) t.buildProgress = 100;
  }
}

describe('utilities overhaul scaffold', () => {
  it('every new dry-land utility places on flat owned land in Age III', () => {
    for (const st of NEW_UTILITY_TYPES) {
      if (needsWaterIntake(st)) continue;
      const w = arena();
      const res = w.applyToolToTiles(TOOL_OF[st], [{ x: 40, y: 40 }]);
      expect(res.appliedCount, st).toBe(1);
      expect(w.tiles[40][40].structure, st).toBe(st);
      const dims = getFixedMultiTileDims(st);
      if (dims) {
        expect(w.tiles[40 + dims.h - 1][40 + dims.w - 1].structure, `${st} footprint`).toBe(st);
      }
    }
  });

  it('pumps, treatment works and outfalls must touch water', () => {
    for (const st of ['water_pump', 'water_treatment', 'sewage_outfall'] as StructureType[]) {
      const dry = arena();
      expect(dry.applyToolToTiles(TOOL_OF[st], [{ x: 40, y: 40 }]).appliedCount, `${st} dry`).toBe(0);
      const wet = arena();
      lake(wet, 38, 36, 10); // water at x=38..39, so a building at x=40 touches it
      expect(wet.applyToolToTiles(TOOL_OF[st], [{ x: 40, y: 40 }]).appliedCount, `${st} shore`).toBe(1);
    }
  });

  it('landfillFill and waterContam survive a save/load round trip', () => {
    const w = arena();
    lake(w, 38, 36, 10);
    expect(w.applyToolToTiles('civ_landfill', [{ x: 45, y: 45 }]).appliedCount).toBe(1);
    w.tiles[45][45].landfillFill = 63.5;
    w.tiles[40][38].waterContam = 41;
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[45][45].structure).toBe('landfill');
    expect(loaded.tiles[45][45].landfillFill).toBeCloseTo(63.5, 1);
    expect(loaded.tiles[40][38].waterContam).toBeCloseTo(41, 0);
    // Absent fields stay absent (no save bloat for ordinary tiles).
    expect(loaded.tiles[50][50].landfillFill ?? 0).toBe(0);
  });

  it('new power and water sources seed the grid and fill the utility ledger', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    expect(w.applyToolToTiles('civ_wind_turbine', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_water_well', [{ x: 50, y: 50 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_landfill', [{ x: 33, y: 52 }]).appliedCount).toBe(1);
    finish(w, 'wind_turbine');
    finish(w, 'water_well');
    finish(w, 'landfill');
    evaluateCitySystems(w);
    expect(w.tiles[40][40].powered).toBe(true);
    expect(w.tiles[50][50].watered).toBe(true);
    const L = civ.utilityLedger;
    expect(L).toBeDefined();
    const wind = L!.power.sources.find((s) => s.structure === 'wind_turbine');
    expect(wind?.count).toBe(1);
    expect(wind!.output).toBeGreaterThan(0);
    expect(L!.water.sources.find((s) => s.structure === 'water_well')?.count).toBe(1);
    expect(L!.waste.landfills).toHaveLength(1);
    expect(L!.waste.disposalCapPerTick).toBeGreaterThan(0);
  });
});
