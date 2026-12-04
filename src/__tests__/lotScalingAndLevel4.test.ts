import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  MAX_UPGRADE_LEVEL,
  STRUCTURE_DEFS,
  getStructureServiceRadius,
  lotCapacityMult,
  lotRadiusMult,
} from '../sim/constants.ts';
import {
  SERVICE_MAX_LEVEL,
  getStationLoad,
  serviceCapacityOf,
} from '../sim/serviceCapacity.ts';
import { roadSpec } from '../sim/roadSpec.ts';
import {
  MAX_TRANSIT_CAPACITY_LEVEL,
  MAX_TRANSIT_FLEET,
  evaluateTransitLineEconomics,
} from '../sim/transitEconomics.ts';
import type { Coord } from '../types.ts';

function flatWorld(): WorldState {
  const w = new WorldState('archipelago_realms', 88);
  w.infiniteMana = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.autoBuild = false;
  civ.gold = 50_000;
  civ.wood = 50_000;
  civ.stone = 50_000;
  civ.food = 50_000;
  civ.population = 2000;
  for (let y = 20; y < 80; y++) {
    for (let x = 20; x < 80; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.ownerCivId = civ.id;
      t.structure = 'none';
      t.zone = 'none';
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.subwayTunnel = false;
      t.watered = true;
      t.powered = true;
      t.roadConnected = true;
    }
  }
  w.tiles[45][45].structure = 'town_hall';
  w.tiles[45][45].buildProgress = 100;
  w.tiles[45][45].hp = w.tiles[45][45].maxHp = STRUCTURE_DEFS.town_hall.maxHp;
  civ.capital = { x: 45, y: 45 };
  return w;
}

function rectCoords(ox: number, oy: number, w: number, h: number): Coord[] {
  const out: Coord[] = [];
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) out.push({ x: ox + dx, y: oy + dy });
  return out;
}

describe('Lot-size scaling (1x1..4x4) and Level 4 capacity & transit upgrades', () => {
  it('scales civic & transit capacity and coverage radius automatically with lot dimensions', () => {
    const w = flatWorld();
    const civ = w.getChosenCiv();

    expect(lotCapacityMult('hospital', 1, 1)).toBe(1);
    expect(lotCapacityMult('hospital', 2, 2)).toBeGreaterThan(3);
    expect(lotCapacityMult('hospital', 3, 3)).toBeGreaterThan(7);
    expect(lotRadiusMult('hospital', 3, 3)).toBeGreaterThan(lotRadiusMult('hospital', 1, 1));

    const r1 = getStructureServiceRadius('hospital', civ, 1, 1, 1)!;
    const r3 = getStructureServiceRadius('hospital', civ, 1, 3, 3)!;
    const r3Lv4 = getStructureServiceRadius('hospital', civ, 4, 3, 3)!;
    expect(r3).toBeGreaterThan(r1);
    expect(r3Lv4).toBeGreaterThan(r3);

    const tr1 = getStructureServiceRadius('train_station', civ, 1, 1, 1)!;
    const tr3 = getStructureServiceRadius('train_station', civ, 1, 3, 3)!;
    expect(tr3).toBeGreaterThan(tr1);

    // Place a 3x3 Hospital and confirm secondary cells resolve load & sync Lv 1->4 upgrades
    expect(w.applyToolToTiles('civ_hospital', rectCoords(30, 30, 3, 3)).appliedCount).toBe(1);
    for (const c of rectCoords(30, 30, 3, 3)) w.tiles[c.y][c.x].buildProgress = 100;
    evaluateCitySystems(w);

    const baseCap = serviceCapacityOf(w.tiles[30][30], 1);
    const loadOrigin = getStationLoad(w, 30, 30);
    const loadSecondary = getStationLoad(w, 32, 32);
    expect(loadOrigin).toBeDefined();
    expect(loadSecondary?.capacity).toBeCloseTo(loadOrigin!.capacity, 1);

    expect(SERVICE_MAX_LEVEL).toBe(4);
    expect(MAX_UPGRADE_LEVEL).toBe(4);
    for (const targetLv of [2, 3, 4]) {
      // Upgrade by clicking a secondary tile (32, 32)
      const upg = w.upgradeServiceBuilding(32, 32);
      expect(upg.ok).toBe(true);
      if (upg.ok) expect(upg.level).toBe(targetLv);
    }
    expect(w.upgradeServiceBuilding(30, 30).ok).toBe(false);
    for (const c of rectCoords(30, 30, 3, 3)) {
      expect(w.tiles[c.y][c.x].level).toBe(4);
    }
    expect(serviceCapacityOf(w.tiles[30][30], 1)).toBeCloseTo(baseCap * 4, 1);
  });

  it('supports Level 4 upgrades for transit stations, roads/bus-tram lanes, rail/el-rail/subway corridors, and TransitLine capacity/fleet', () => {
    const w = flatWorld();

    // 1. Transit station Lv 1 -> 4
    expect(w.applyToolToTiles('civ_train_station', rectCoords(35, 40, 2, 2)).appliedCount).toBe(1);
    for (const c of rectCoords(35, 40, 2, 2)) w.tiles[c.y][c.x].buildProgress = 100;
    for (const lv of [2, 3, 4]) {
      const res = w.upgradeTransitBuilding(36, 41);
      expect(res.ok).toBe(true);
      if (res.ok) expect(res.level).toBe(lv);
    }
    expect(w.tiles[40][35].level).toBe(4);
    expect(w.tiles[41][36].level).toBe(4);

    // 2. Road / bus_tram lane Lv 1 -> 4
    w.setRoadStyle('street');
    expect(w.applyToolToTiles('civ_road', [{ x: 30, y: 45 }]).appliedCount).toBe(1);
    const cap1 = roadSpec(w.tiles[45][30]).capacity;
    while (w.tiles[45][30].level < 4) {
      const up = w.upgradeCorridorCapacity(30, 45, 'road');
      expect(up.ok).toBe(true);
    }
    expect(w.tiles[45][30].level).toBe(4);
    expect(roadSpec(w.tiles[45][30]).capacity).toBeCloseTo(cap1 * 1.75, 2);

    w.setRoadStyle('bus_tram');
    expect(w.applyToolToTiles('civ_road', [{ x: 31, y: 45 }]).appliedCount).toBe(1);
    const tramCapBase = roadSpec(w.tiles[45][31]).capacity;
    const tramUp = w.upgradeCorridorCapacity(31, 45, 'road');
    expect(tramUp.ok).toBe(true);
    expect(w.tiles[45][31].level).toBe(4);
    expect(roadSpec(w.tiles[45][31]).capacity).toBeGreaterThan(tramCapBase);

    // 3. Surface rail_track, el_rail viaduct, and subwayTunnel Lv 1 -> 4
    expect(w.applyToolToTiles('civ_rail', [{ x: 32, y: 45 }]).appliedCount).toBe(1);
    for (const lv of [2, 3, 4]) {
      const r = w.upgradeCorridorCapacity(32, 45, 'rail_track');
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.level).toBe(lv);
    }
    expect(w.tiles[45][32].level).toBe(4);

    expect(w.applyToolToTiles('civ_el_rail', [{ x: 34, y: 45 }, { x: 35, y: 45 }]).appliedCount).toBe(2);
    for (const lv of [2, 3, 4]) {
      const r = w.upgradeCorridorCapacity(34, 45, 'el_rail');
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.level).toBe(lv);
    }
    expect(w.tiles[45][34].elevatedDeck?.level).toBe(4);

    w.tiles[45][38].subwayTunnel = true;
    for (const lv of [2, 3, 4]) {
      const r = w.upgradeCorridorCapacity(38, 45, 'subway');
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.level).toBe(lv);
    }
    expect(w.tiles[45][38].subwayLevel).toBe(4);

    // 4. TransitLine capacityLevel 1 -> 4 and fleet up to MAX_TRANSIT_FLEET (12)
    expect(MAX_TRANSIT_FLEET).toBe(12);
    expect(MAX_TRANSIT_CAPACITY_LEVEL).toBe(4);
    const line = w.createTransitLine({
      mode: 'rail',
      from: { x: 35, y: 40 },
      to: { x: 32, y: 45 },
      fleetSize: 12,
    })!;
    expect(line).toBeTruthy();
    expect(line.fleetSize).toBe(12);
    const econLv1 = evaluateTransitLineEconomics(line, { dayTime: 0.25, rushPhase: 'morning_rush', isNight: false, tiles: w.tiles });
    for (const lv of [2, 3, 4]) {
      const up = w.upgradeTransitLineCapacity(line.id);
      expect(up.ok).toBe(true);
      if (up.ok) expect(up.level).toBe(lv);
    }
    const upgradedLine = w.transitLines.find((l) => l.id === line.id)!;
    expect(upgradedLine.capacityLevel).toBe(4);
    const econLv4 = evaluateTransitLineEconomics(upgradedLine, { dayTime: 0.25, rushPhase: 'morning_rush', isNight: false, tiles: w.tiles });
    expect(econLv4.vehicleCapacity).toBeGreaterThan(econLv1.vehicleCapacity * 1.9);

    // 5. Save/load round-trip preserves Lv 4 tiles, elevatedDeck.level, subwayLevel, and line capacityLevel
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[40][35].level).toBe(4);
    expect(loaded.tiles[45][30].level).toBe(4);
    expect(loaded.tiles[45][32].level).toBe(4);
    expect(loaded.tiles[45][34].elevatedDeck?.level).toBe(4);
    expect(loaded.tiles[45][38].subwayLevel).toBe(4);
    const loadedLine = loaded.transitLines.find((l) => l.id === line.id);
    expect(loadedLine?.capacityLevel).toBe(4);
    expect(loadedLine?.fleetSize).toBe(12);
  });
});
