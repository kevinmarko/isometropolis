import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WorldState } from '../sim/engine.ts';
import {
  computeFloodDamHydroMw,
  evaluateFloodBarrierShield,
  findWaterTaxiNetwork,
  isWaterTaxiNavigable,
} from '../sim/canalsAndFlood.ts';
import { isNavigableWater, isRoadPassable } from '../sim/maritime.ts';
import { pedestrianWalkClass } from '../sim/pedestrianNet.ts';
import { evaluateHazardResilience, stepCascadingDisastersTick } from '../sim/disasters.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { buildGondolaGeometry, buildWaterBusGeometry, WaterTaxis3D } from '../render3d/dynamic/waterTaxis3d.ts';

describe('Urban Canals, Seawalls, Flood Dams & Water Taxis', () => {
  it('canal_footbridge allows pedestrians and water_taxis while blocking cars and ocean ships', () => {
    const w = new WorldState('living_pantheon', 101, false, { rivals: false });
    w.infiniteMana = true;
    const civ = w.getChosenCiv()!;
    civ.era = 2;

    for (let x = 20; x <= 25; x++) {
      w.tiles[20][x].terrain = 'grass';
      w.tiles[20][x].elevation = 1;
      w.tiles[20][x].structure = 'none';
    }
    w.tiles[20][22].ownerCivId = civ.id;

    const canalRes = w.applyToolToTiles('civ_canal', [
      { x: 21, y: 20 },
      { x: 22, y: 20 },
      { x: 23, y: 20 },
    ]);
    expect(canalRes.appliedCount).toBe(3);

    const bridgeRes = w.applyToolToTiles('civ_canal_footbridge', [{ x: 22, y: 20 }]);
    expect(bridgeRes.appliedCount).toBe(1);
    const bt = w.tiles[20][22];
    expect(bt.structure).toBe('canal_footbridge');
    expect(bt.underCanal).toBe(true);
    expect(isWaterTaxiNavigable(bt)).toBe(true);
    expect(isNavigableWater(bt)).toBe(false);
    expect(isRoadPassable(bt)).toBe(false);
    expect(pedestrianWalkClass(bt)).toBeGreaterThan(0);

    // Demolishing the footbridge restores the canal underneath
    w.applyToolToTiles('smite_clear', [{ x: 22, y: 20 }]);
    expect(w.tiles[20][22].structure).toBe('canal');
  });

  it('seawall and flood_dam shield lowlands from coastal storm surges and generate hydro MW', () => {
    const w = new WorldState('living_pantheon', 202, false, { rivals: false });
    w.infiniteMana = true;
    const civ = w.getChosenCiv()!;
    civ.era = 2;

    for (let y = 18; y <= 24; y++) {
      for (let x = 18; x <= 24; x++) {
        w.tiles[y][x].terrain = y === 18 ? 'water' : 'grass';
        w.tiles[y][x].elevation = y === 18 ? 0 : 1;
        w.tiles[y][x].structure = 'none';
        w.tiles[y][x].ownerCivId = civ.id;
      }
    }
    w.tiles[21][21].structure = 'house';
    w.tiles[21][21].buildProgress = 100;
    const hzBefore = evaluateHazardResilience(w, civ);

    // Place seawall along coastal edge and flood dam at water channel
    const sw = w.applyToolToTiles('civ_seawall', [
      { x: 20, y: 19 },
      { x: 21, y: 19 },
      { x: 22, y: 19 },
    ]);
    expect(sw.appliedCount).toBe(3);

    const fd = w.applyToolToTiles('civ_flood_dam', [{ x: 21, y: 18 }]);
    expect(fd.appliedCount).toBe(1);
    w.tiles[18][21].buildProgress = 100;
    for (let x = 20; x <= 22; x++) w.tiles[19][x].buildProgress = 100;

    const shield = evaluateFloodBarrierShield(w.tiles, 21, 21);
    expect(shield.protected).toBe(true);
    expect(shield.bySeawall).toBe(true);
    expect(shield.byFloodDam).toBe(true);

    expect(computeFloodDamHydroMw(w.tiles, w.tiles[18][21])).toBeGreaterThanOrEqual(14);

    // Storm over protected house does not flood it
    w.weather.push({
      id: 99,
      type: 'storm',
      x: 21,
      y: 21,
      vx: 0,
      vy: 0,
      radius: 4,
      duration: 20,
      maxDuration: 20,
    });
    stepCascadingDisastersTick(w);
    expect(w.tiles[21][21].floodTimer ?? 0).toBe(0);

    const hz = evaluateHazardResilience(w, civ);
    expect(hz.seawallProtectedTiles).toBeGreaterThan(hzBefore.seawallProtectedTiles);
    expect(hz.floodResiliencePct).toBeGreaterThan(hzBefore.floodResiliencePct);
  });

  it('auto-dispatches water_taxi boats along connected canal landings under 260 unit cap', () => {
    const w = new WorldState('living_pantheon', 303, false, { rivals: false });
    w.infiniteMana = true;
    const civ = w.getChosenCiv()!;
    civ.era = 2;

    for (let x = 20; x <= 26; x++) {
      w.tiles[20][x].terrain = 'grass';
      w.tiles[20][x].elevation = 1;
      w.tiles[20][x].structure = 'none';
      w.tiles[20][x].ownerCivId = civ.id;
      w.tiles[21][x].terrain = 'grass';
      w.tiles[21][x].elevation = 1;
      w.tiles[21][x].structure = 'none';
      w.tiles[21][x].ownerCivId = civ.id;
    }
    w.applyToolToTiles('civ_canal', [
      { x: 20, y: 20 },
      { x: 21, y: 20 },
      { x: 22, y: 20 },
      { x: 23, y: 20 },
      { x: 24, y: 20 },
    ]);
    w.applyToolToTiles('civ_canal_footbridge', [{ x: 22, y: 20 }]);
    const stopA = w.applyToolToTiles('civ_water_taxi_stop', [{ x: 20, y: 21 }]);
    const stopB = w.applyToolToTiles('civ_water_taxi_stop', [{ x: 24, y: 21 }]);
    expect(stopA.appliedCount).toBe(1);
    expect(stopB.appliedCount).toBe(1);
    w.tiles[21][20].buildProgress = 100;
    w.tiles[21][24].buildProgress = 100;

    const net = findWaterTaxiNetwork(w.tiles, civ.id);
    expect(net.clusters.length).toBe(1);
    expect(net.clusters[0].length).toBe(2);

    evaluateCitySystems(w);
    w.stepWorldTick();
    const taxis = w.units.filter((u) => u.role === 'water_taxi' && u.civId === civ.id);
    expect(taxis.length).toBeGreaterThanOrEqual(1);
    expect(w.units.length).toBeLessThanOrEqual(260);
  });

  it('waterTaxis3d geometries are bounded and idle pools emit zero instances', () => {
    for (const geo of [buildGondolaGeometry(), buildWaterBusGeometry()]) {
      const pos = geo.getAttribute('position');
      expect(pos.count).toBeGreaterThan(20);
      geo.computeBoundingBox();
      const bb = geo.boundingBox!;
      expect(Number.isFinite(bb.max.x)).toBe(true);
      expect(bb.max.z - bb.min.z).toBeLessThan(0.8);
      geo.dispose();
    }

    const root = new THREE.Group();
    const layer = new WaterTaxis3D(root);
    const w = new WorldState('living_pantheon', 404, false, { rivals: false });
    layer.update(w, 0.016, 1.0, 128, 128, 60, {
      emitVehicle: () => {},
      emitWake: () => {},
      emitTrailFromPoints: () => {},
      emitLight: () => {},
    });
    for (const child of root.children[0].children) {
      const inst = child as THREE.InstancedMesh;
      expect(inst.count).toBe(0);
      expect(inst.visible).toBe(false);
    }
    layer.dispose();
  });

  it('repaints canal styles without charge and routes water_taxi via A* along a long curved canal', () => {
    const w = new WorldState('living_pantheon', 505, false, { rivals: false });
    const civ = w.getChosenCiv()!;
    civ.era = 2;
    w.infiniteMana = true;

    // L-shaped / curved canal spanning > 20 tiles
    const canalCoords: Array<{ x: number; y: number }> = [];
    for (let x = 10; x <= 24; x++) {
      w.tiles[20][x].terrain = 'grass';
      w.tiles[20][x].elevation = 1;
      w.tiles[20][x].structure = 'none';
      w.tiles[20][x].ownerCivId = civ.id;
      canalCoords.push({ x, y: 20 });
    }
    for (let y = 21; y <= 30; y++) {
      w.tiles[y][24].terrain = 'grass';
      w.tiles[y][24].elevation = 1;
      w.tiles[y][24].structure = 'none';
      w.tiles[y][24].ownerCivId = civ.id;
      canalCoords.push({ x: 24, y });
    }
    w.applyToolToTiles('civ_canal', canalCoords);
    w.applyToolToTiles('civ_canal_footbridge', [{ x: 16, y: 20 }]);
    expect(w.tiles[20][16].canalStyle).toBe('venetian');

    // Free repaint to Dutch Brick even when broke
    w.infiniteMana = false;
    civ.gold = 0;
    w.setCanalStyle('dutch');
    const repaint = w.applyToolToTiles('civ_canal_footbridge', [{ x: 16, y: 20 }]);
    expect(repaint.appliedCount).toBe(1);
    expect(w.tiles[20][16].canalStyle).toBe('dutch');
    const repaintCanal = w.applyToolToTiles('civ_canal', [{ x: 17, y: 20 }]);
    expect(repaintCanal.appliedCount).toBe(1);
    expect(w.tiles[20][17].canalStyle).toBe('dutch');

    // Stops near opposite ends (> 20 Manhattan distance along the bend)
    w.infiniteMana = true;
    w.tiles[19][10].terrain = 'grass';
    w.tiles[19][10].elevation = 1;
    w.tiles[19][10].ownerCivId = civ.id;
    w.tiles[30][23].terrain = 'grass';
    w.tiles[30][23].elevation = 1;
    w.tiles[30][23].ownerCivId = civ.id;
    w.applyToolToTiles('civ_water_taxi_stop', [{ x: 10, y: 19 }]);
    w.applyToolToTiles('civ_water_taxi_stop', [{ x: 23, y: 30 }]);
    w.tiles[19][10].buildProgress = 100;
    w.tiles[30][23].buildProgress = 100;

    const taxi = w.spawnUnit({
      role: 'water_taxi',
      civId: civ.id,
      x: 10.5,
      y: 20.5,
      tx: 24.5,
      ty: 30.5,
      state: 'move',
      homeX: 10,
      homeY: 19,
      railDestX: 23,
      railDestY: 30,
      carryType: 'none',
      carryAmount: 0,
      hp: 100,
      maxHp: 100,
      attack: 0,
      cooldown: 0,
      era: civ.era,
      animPhase: 0,
      stateTimer: 0,
    });
    for (let i = 0; i < 6; i++) stepUnitsRealtime(w, 0.25);
    expect(taxi.x).toBeGreaterThan(11.0);
    expect(taxi.cachedPath?.length ?? 0).toBeGreaterThan(15);
  });
});
