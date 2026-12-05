/**
 * Viaduct Station (`civ_viaduct_station`): an open-air platform halt on a straight Elevated Rail viaduct tile. It is a
 * marker on the deck, not a building, so the street (or track) beneath keeps running under it, and the sim counts it as a
 * train station for lines and riders.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { recalculateTerritories } from '../sim/civAi.ts';
import { TOOL_DEFS, isViaductStation } from '../sim/constants.ts';
import { getToolMinEra } from '../sim/smartTools.ts';

function flatWorld(): WorldState {
  const w = new WorldState('archipelago_realms', 99);
  w.infiniteMana = true;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.autoBuild = false;
  for (let y = 16; y < 100; y++) {
    for (let x = 16; x < 100; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.viaductHalt = undefined;
      t.buildingRot = undefined;
    }
  }
  return w;
}

const row = (x0: number, x1: number, y: number): Array<{ x: number; y: number }> =>
  Array.from({ length: x1 - x0 + 1 }, (_, i) => ({ x: x0 + i, y }));

function viaduct(): WorldState {
  const w = flatWorld();
  expect(w.applyToolToTiles('civ_el_rail', row(30, 44, 40)).appliedCount).toBeGreaterThan(0);
  return w;
}

describe('civ_viaduct_station tool', () => {
  it('is a transit tool that costs and unlocks like a train station', () => {
    expect(TOOL_DEFS.civ_viaduct_station.category).toBe('decree');
    expect(getToolMinEra('civ_viaduct_station')).toBe(getToolMinEra('civ_train_station'));
    expect(TOOL_DEFS.civ_viaduct_station.goldCost).toBe(TOOL_DEFS.civ_train_station.goldCost);
  });

  it('marks a straight viaduct tile and leaves deck and ground exactly as they were', () => {
    const w = viaduct();
    const before = w.tiles[40][37].structure;
    expect(w.applyToolToTiles('civ_viaduct_station', [{ x: 37, y: 40 }]).appliedCount).toBe(1);
    const t = w.tiles[40][37];
    expect(t.viaductHalt).toBe(true);
    expect(t.structure).toBe(before);
    expect(t.elevatedDeck?.kind).toBe('el_rail');
    expect(isViaductStation(t)).toBe(true);
    expect(isViaductStation(w.tiles[40][36])).toBe(false);
  });

  it('lets a street run straight under the station, like the New York els', () => {
    const w = viaduct();
    // a north-south street crossing under the viaduct at x = 37
    w.applyToolToTiles('civ_road', Array.from({ length: 9 }, (_, i) => ({ x: 37, y: 36 + i })));
    expect(w.tiles[40][37].structure).toBe('road');
    expect(w.applyToolToTiles('civ_viaduct_station', [{ x: 37, y: 40 }]).appliedCount).toBe(1);
    const t = w.tiles[40][37];
    expect(t.structure).toBe('road');
    expect(t.viaductHalt).toBe(true);
    expect(w.tiles[39][37].structure).toBe('road');
    expect(w.tiles[41][37].structure).toBe('road');
  });

  it('refuses plain ground, a building under the deck, a curved tile and an already-built halt', () => {
    const w = viaduct();
    expect(w.applyToolToTiles('civ_viaduct_station', [{ x: 37, y: 60 }]).appliedCount).toBe(0);
    expect(w.tiles[60][37].viaductHalt).toBeUndefined();
    w.tiles[40][38].structure = 'house';
    expect(w.applyToolToTiles('civ_viaduct_station', [{ x: 38, y: 40 }]).appliedCount).toBe(0);
    w.tiles[40][39].elevatedDeck = { ...w.tiles[40][39].elevatedDeck!, diagEdges: 3 };
    expect(w.applyToolToTiles('civ_viaduct_station', [{ x: 39, y: 40 }]).appliedCount).toBe(0);
    expect(w.applyToolToTiles('civ_viaduct_station', [{ x: 37, y: 40 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_viaduct_station', [{ x: 37, y: 40 }]).appliedCount).toBe(0);
  });

  it('does not count a deck tile that lost its straight viaduct', () => {
    const w = viaduct();
    w.applyToolToTiles('civ_viaduct_station', [{ x: 37, y: 40 }]);
    const t = w.tiles[40][37];
    t.elevatedDeck = undefined;
    expect(isViaductStation(t)).toBe(false);
  });

  it('joins the rail network: two halts on one viaduct become a line with riders', () => {
    const w = viaduct();
    w.applyToolToTiles('civ_viaduct_station', [{ x: 34, y: 40 }]);
    w.applyToolToTiles('civ_viaduct_station', [{ x: 42, y: 40 }]);
    const civ = w.getChosenCiv();
    // A town hall beside the line keeps the land claimed (territory follows buildings)
    const hall = w.tiles[46][38];
    hall.structure = 'town_hall';
    hall.ownerCivId = civ.id;
    hall.buildProgress = 100;
    hall.hp = hall.maxHp = 400;
    recalculateTerritories(w);
    evaluateCitySystems(w);
    const line = w.transitLines.find(
      (l) =>
        l.civId === civ.id &&
        ((l.from.x === 34 && l.to.x === 42) || (l.from.x === 42 && l.to.x === 34)) &&
        (l.mode === 'el_rail' || l.mode === 'rail')
    );
    expect(line, 'a line between the two halts').toBeDefined();
    expect(line!.riders).toBeGreaterThan(0);
  });

  it('walkers can reach a halt that stands over bare ground', () => {
    const w = viaduct();
    w.applyToolToTiles('civ_viaduct_station', [{ x: 37, y: 40 }]);
    expect(isViaductStation(w.tiles[40][37])).toBe(true);
  });

  it('survives a save and load', () => {
    const w = viaduct();
    w.applyToolToTiles('civ_viaduct_station', [{ x: 37, y: 40 }]);
    const back = WorldState.deserialize(w.serialize());
    expect(isViaductStation(back.tiles[40][37])).toBe(true);
    expect(back.tiles[40][36].viaductHalt).toBeUndefined();
  });
});
