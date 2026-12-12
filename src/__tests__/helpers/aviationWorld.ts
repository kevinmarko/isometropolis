/** Flat, rich test world for the aviation suites (modelled on tourismTransport.test.ts makeFlatWorld). */
import { WorldState } from '../../sim/engine.ts';
import { MAP_SIZE, type EraId } from '../../types.ts';

export function makeFlatAviationWorld(era: EraId = 3): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = era;
  civ.wood = 5000;
  civ.stone = 5000;
  civ.gold = 5000;
  civ.food = 2000;
  w.units = [];
  w.transitLines = [];
  w.districts = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = null;
      t.districtId = null;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.buildingRot = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.roadStyle = undefined;
      t.roadConnected = false;
      t.powered = true;
      t.watered = true;
      t.missingUtility = 'none';
      t.onFire = 0;
      t.plagueTimer = 0;
      t.hp = 100;
      t.maxHp = 100;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
    }
  }
  const cap = w.tiles[60][60];
  cap.ownerCivId = civ.id;
  cap.structure = 'town_hall';
  civ.capital = { x: 60, y: 60 };
  civ.cities = [{ x: 60, y: 60 }];
  for (let y = 30; y <= 100; y++) for (let x = 30; x <= 110; x++) w.tiles[y][x].ownerCivId = civ.id;
  w.markAllRenderDirty();
  return w;
}

/** A finished power plant (wireless reach covers a small airport next to it) so evaluateCitySystems powers it. */
export function addPowerPlant(w: WorldState, x: number, y: number): void {
  const t = w.tiles[y][x];
  t.ownerCivId = w.chosenCivId;
  t.structure = 'power_plant';
  t.buildProgress = 100;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
}
