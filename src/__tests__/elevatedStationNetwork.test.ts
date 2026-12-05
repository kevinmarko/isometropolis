/**
 * Elevated stations belong to the rail network: a Viaduct Station that stands between two stations, far from any
 * building, keeps its land (it claims territory like a train station) and so stays a stop on the line instead of
 * silently dropping out when territories are recalculated.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { recalculateTerritories } from '../sim/civAi.ts';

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
const row = (x0: number, x1: number, y: number) => Array.from({ length: x1 - x0 + 1 }, (_, i) => ({ x: x0 + i, y }));

/** Station - ground track - viaduct - ground track - station, with a Viaduct Station in the middle of the viaduct. */
function lineWithMidHalt(): WorldState {
  const w = flatWorld();
  w.applyToolToTiles('civ_train_station', [{ x: 24, y: 40 }]);
  w.applyToolToTiles('civ_rail', row(25, 29, 40));
  w.applyToolToTiles('civ_el_rail', row(30, 49, 40));
  w.applyToolToTiles('civ_rail', row(50, 54, 40));
  w.applyToolToTiles('civ_train_station', [{ x: 55, y: 40 }]);
  w.applyToolToTiles('civ_viaduct_station', [{ x: 40, y: 40 }]);
  for (const r of w.tiles) for (const t of r) if (t.structure !== 'none') t.buildProgress = 100;
  return w;
}

describe('elevated stations in the rail network', () => {
  it('a Viaduct Station mid-line keeps its land when territories are recalculated', () => {
    const w = lineWithMidHalt();
    const civ = w.getChosenCiv();
    recalculateTerritories(w);
    expect(w.tiles[40][40].ownerCivId).toBe(civ.id);
    // and it still claims the ground around it, like a station
    expect(w.tiles[43][40].ownerCivId).toBe(civ.id);
  });

  it('a mid-line Viaduct Station splits the line into two hops', () => {
    const w = lineWithMidHalt();
    const civ = w.getChosenCiv();
    recalculateTerritories(w);
    evaluateCitySystems(w);
    const spans = w.transitLines
      .filter((l) => l.civId === civ.id && (l.mode === 'el_rail' || l.mode === 'rail'))
      .map((l) => [l.from.x, l.to.x].sort((a, b) => a - b).join('-'));
    expect(spans.sort()).toEqual(['24-40', '40-55']);
  });
});
