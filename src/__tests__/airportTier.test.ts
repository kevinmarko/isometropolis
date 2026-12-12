import { describe, expect, it } from 'vitest';
import {
  AIRPORT_LINK_GAP,
  airportTier,
  collectAirportComplexes,
  computeAirportTier,
  modularAirportTier,
  nextTierAdvice,
  refreshCivAviation,
} from '../sim/aviation.ts';
import { stampAirportDemo } from '../sim/aviationDemo.ts';
import { STRUCTURE_DEFS, getMultiTileSize } from '../sim/constants.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import type { StructureType, Tile } from '../types.ts';
import { addPowerPlant, makeFlatAviationWorld } from './helpers/aviationWorld.ts';

function stampPiece(w: WorldState, x: number, y: number, st: StructureType, civId: number, sz = { w: 1, h: 1 }): void {
  for (let dy = 0; dy < sz.h; dy++) {
    for (let dx = 0; dx < sz.w; dx++) {
      const t = w.tiles[y + dy][x + dx];
      t.ownerCivId = civId;
      t.structure = st;
      t.buildProgress = 100;
      t.powered = true;
      t.maxHp = STRUCTURE_DEFS[st].maxHp;
      t.hp = t.maxHp;
      t.multiTileOrigin = sz.w * sz.h > 1 ? { x, y } : null;
      t.multiTileSize = sz.w * sz.h > 1 ? { ...sz } : null;
      t.buildingRot = 0;
    }
  }
}

function owned(w: WorldState, civId: number): Tile[] {
  const out: Tile[] = [];
  for (const row of w.tiles) for (const t of row) if (t.ownerCivId === civId) out.push(t);
  return out;
}

describe('airport tier rule (pure)', () => {
  const base = { airfieldOk: true, powered: true, roadConnected: true, towers: 0, terminals: 0, hangars: 0, jetBridges: 0 };
  it('needs an operating, powered, road-connected airfield', () => {
    expect(modularAirportTier(base)).toBe(1);
    expect(modularAirportTier({ ...base, airfieldOk: false })).toBe(0);
    expect(modularAirportTier({ ...base, powered: false })).toBe(0);
    expect(modularAirportTier({ ...base, roadConnected: false })).toBe(0);
  });
  it('tower + terminal is regional; 2 terminals + hangar + jet bridge is international', () => {
    expect(modularAirportTier({ ...base, towers: 1 })).toBe(1);
    expect(modularAirportTier({ ...base, terminals: 1 })).toBe(1);
    expect(modularAirportTier({ ...base, towers: 1, terminals: 1 })).toBe(2);
    expect(modularAirportTier({ ...base, towers: 1, terminals: 2, hangars: 1 })).toBe(2);
    expect(modularAirportTier({ ...base, towers: 1, terminals: 2, hangars: 1, jetBridges: 1 })).toBe(3);
    expect(modularAirportTier({ ...base, towers: 0, terminals: 2, hangars: 1, jetBridges: 1 })).toBe(1);
  });
});

describe('airport complexes on the map', () => {
  it('stamped demo airports read as tier 1, 2 and 3', () => {
    for (const tier of [1, 2, 3] as const) {
      const w = makeFlatAviationWorld(3);
      stampAirportDemo(w, 40, 40, tier);
      expect(computeAirportTier(w.tiles, w.chosenCivId)).toBe(tier);
      const [c] = collectAirportComplexes(w.tiles, w.chosenCivId);
      expect(c.kind).toBe('modular');
      expect(c.roadConnected).toBe(true);
      expect(nextTierAdvice(c) === '').toBe(tier === 3);
    }
  });

  it('drops to 0 without power or without a road, and a broken piece lowers the tier', () => {
    const w = makeFlatAviationWorld(3);
    stampAirportDemo(w, 40, 40, 3);
    w.tiles[40][41].powered = false; // a non-primary tile of the airfield does not matter
    expect(computeAirportTier(w.tiles, w.chosenCivId)).toBe(3);
    w.tiles[40][40].powered = false;
    expect(computeAirportTier(w.tiles, w.chosenCivId)).toBe(0);
    w.tiles[40][40].powered = true;
    for (let y = 39; y <= 44; y++) {
      w.tiles[y][39].structure = 'none';
      w.tiles[y][39].roadConnected = false;
    }
    expect(computeAirportTier(w.tiles, w.chosenCivId)).toBe(0);
    stampAirportDemo(w, 40, 40, 3);
    w.tiles[42][42].hp = 1; // wrecked jet bridge ([review-fix] demo layout: bridge at x+2, y+2)
    expect(computeAirportTier(w.tiles, w.chosenCivId)).toBe(2);
    w.tiles[42][42].hp = w.tiles[42][42].maxHp;
    w.tiles[42][43].buildProgress = 40; // hangar still under construction
    expect(computeAirportTier(w.tiles, w.chosenCivId)).toBe(2);
  });

  it('links pieces touching or one tile away, chains through pieces, ignores pieces further out', () => {
    const w = makeFlatAviationWorld(3);
    const civ = w.chosenCivId;
    stampAirportDemo(w, 40, 40, 1); // airfield 40..43 x 40..41, road at x=39
    expect(AIRPORT_LINK_GAP).toBe(2);
    stampPiece(w, 45, 40, 'control_tower', civ); // one tile gap from x=43 -> linked
    stampPiece(w, 40, 44, 'air_terminal', civ, { w: 2, h: 1 }); // two tiles gap from y=41 -> not linked
    let [c] = collectAirportComplexes(w.tiles, civ);
    expect(c.towers).toBe(1);
    expect(c.terminals).toBe(0);
    expect(c.tier).toBe(1);
    // A terminal touching the tower links through the tower
    stampPiece(w, 46, 41, 'air_terminal', civ, { w: 2, h: 1 });
    [c] = collectAirportComplexes(w.tiles, civ);
    expect(c.terminals).toBe(1);
    expect(c.tier).toBe(2);
  });

  it('only counts the owner civ, and classic airports count as tier 2 / 3', () => {
    const w = makeFlatAviationWorld(3);
    const me = w.chosenCivId;
    const other = w.civs.find((c) => c.id !== me)!.id;
    stampAirportDemo(w, 40, 40, 1);
    stampPiece(w, 40, 42, 'air_terminal', other, { w: 2, h: 1 });
    stampPiece(w, 42, 42, 'control_tower', other);
    expect(computeAirportTier(w.tiles, me)).toBe(1);
    expect(computeAirportTier(w.tiles, other)).toBe(0);

    const w2 = makeFlatAviationWorld(3);
    stampPiece(w2, 50, 50, 'regional_airport', me, { w: 3, h: 2 });
    expect(computeAirportTier(w2.tiles, me)).toBe(2);
    stampPiece(w2, 60, 50, 'international_airport', me, { w: 5, h: 3 });
    expect(computeAirportTier(w2.tiles, me)).toBe(3);
    w2.tiles[50][60].powered = false;
    expect(computeAirportTier(w2.tiles, me)).toBe(2);
  });

  it('airportTier(civ) reads the summary written each city pass and is 0 without one', () => {
    const w = makeFlatAviationWorld(3);
    const civ = w.getChosenCiv();
    expect(airportTier(civ)).toBe(0);
    expect(airportTier(undefined)).toBe(0);
    stampAirportDemo(w, 40, 40, 2);
    refreshCivAviation(w.tiles, civ, owned(w, civ.id));
    expect(airportTier(civ)).toBe(2);
    expect(civ.aviation?.modularAirports).toBe(1);
    // The city-systems pass refreshes it too (tourism evaluation)
    stampAirportDemo(w, 40, 40, 3);
    addPowerPlant(w, 37, 41);
    evaluateCitySystems(w);
    expect(w.tiles[40][40].powered).toBe(true);
    expect(airportTier(w.getChosenCiv())).toBe(3);
  });
});

describe('placing the pieces from the toolbar tools', () => {
  it('places a 4×2 airfield, a 2×1 terminal and single-tile pieces; the jet bridge needs Age III', () => {
    const w = makeFlatAviationWorld(3);
    w.activeDecreeRotation = 0;
    expect(w.applyToolToTiles('civ_airfield', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
    expect(w.tiles[40][40].structure).toBe('airfield');
    expect(getMultiTileSize(w.tiles[40][40])).toEqual({ w: 4, h: 2 });
    expect(w.tiles[41][43].structure).toBe('airfield');
    expect(w.applyToolToTiles('civ_air_terminal', [{ x: 40, y: 42 }]).appliedCount).toBe(1);
    expect(getMultiTileSize(w.tiles[42][40])).toEqual({ w: 2, h: 1 });
    expect(w.applyToolToTiles('civ_control_tower', [{ x: 42, y: 42 }]).appliedCount).toBe(1);
    expect(w.tiles[42][42].structure).toBe('control_tower');
    expect(w.applyToolToTiles('civ_hangar', [{ x: 43, y: 42 }]).appliedCount).toBe(1);
    expect(w.tiles[42][43].structure).toBe('hangar');
    expect(w.applyToolToTiles('civ_jet_bridge', [{ x: 42, y: 43 }]).appliedCount).toBe(1);
    expect(w.tiles[43][42].structure).toBe('jet_bridge');

    w.activeDecreeRotation = 1;
    expect(w.applyToolToTiles('civ_airfield', [{ x: 60, y: 40 }]).appliedCount).toBe(1);
    expect(getMultiTileSize(w.tiles[40][60])).toEqual({ w: 2, h: 4 });

    const early = makeFlatAviationWorld(2);
    early.infiniteMana = false;
    expect(early.applyToolToTiles('civ_jet_bridge', [{ x: 40, y: 40 }]).appliedCount).toBe(0);
    expect(early.applyToolToTiles('civ_airfield', [{ x: 44, y: 44 }]).appliedCount).toBe(1);
  });
});

describe('save and load', () => {
  it('round-trips the new pieces through the compact save and recomputes the tier', () => {
    const w = makeFlatAviationWorld(3);
    stampAirportDemo(w, 40, 40, 3);
    addPowerPlant(w, 37, 41);
    evaluateCitySystems(w);
    const before = computeAirportTier(w.tiles, w.chosenCivId);
    expect(before).toBe(3);
    const r = WorldState.deserialize(w.serialize());
    for (const [x, y, st] of [
      [40, 40, 'airfield'],
      [43, 41, 'airfield'],
      [40, 42, 'air_terminal'],
      [40, 43, 'control_tower'], // [review-fix] demo layout: tower (x, y+3), bridge (x+2, y+2)
      [43, 42, 'hangar'],
      [42, 42, 'jet_bridge'],
    ] as const) {
      expect(r.tiles[y][x].structure).toBe(st);
    }
    expect(getMultiTileSize(r.tiles[40][40])).toEqual({ w: 4, h: 2 });
    expect(r.tiles[41][43].multiTileOrigin).toEqual({ x: 40, y: 40 });
    // Power is re-derived on load; force it so only the airport rule is under test
    for (const row of r.tiles) for (const t of row) if (t.ownerCivId === r.chosenCivId) t.powered = true;
    expect(computeAirportTier(r.tiles, r.chosenCivId)).toBe(3);
  });

  it('loads a save written without the civ aviation summary (old save) and through the snapshot path', () => {
    const w = makeFlatAviationWorld(3);
    stampAirportDemo(w, 40, 40, 2);
    addPowerPlant(w, 37, 41);
    evaluateCitySystems(w);
    const json = JSON.parse(w.serialize());
    for (const c of json.civs ?? []) delete c.aviation;
    const r = WorldState.deserialize(JSON.stringify(json));
    expect(r.tiles[40][40].structure).toBe('airfield');
    expect(airportTier(r.getChosenCiv())).toBeGreaterThanOrEqual(0);

    const snap = JSON.parse(JSON.stringify(w.toSnapshot()));
    const s = new WorldState();
    s.restoreFromSnapshot(snap);
    expect(s.tiles[43][40].structure).toBe('control_tower'); // [review-fix] demo tower moved to (x, y+3)
    expect(s.tiles[42][41].multiTileOrigin).toEqual({ x: 40, y: 42 });
  });
});
