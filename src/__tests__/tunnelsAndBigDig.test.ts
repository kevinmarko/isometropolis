import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { isNavigableWater } from '../sim/maritime.ts';

function setupBigDigAndTunnelWorld(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;

  for (let y = 20; y < 55; y++) {
    for (let x = 20; x < 55; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.powered = true;
      t.watered = true;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
      t.sunkenHighway = undefined;
      t.parkCapStyle = undefined;
    }
  }
  // Steep hill band x = 28..30 at y = 26..28
  for (let x = 28; x <= 30; x++) {
    for (let y = 25; y <= 29; y++) {
      w.tiles[y][x].elevation = 3;
      w.tiles[y][x].terrain = 'hill';
    }
  }
  // Navigable river x = 35..36 at y = 25..35
  for (let y = 25; y <= 35; y++) {
    for (let x = 35; x <= 36; x++) {
      w.tiles[y][x].terrain = 'water';
      w.tiles[y][x].elevation = 0;
    }
  }
  return w;
}

describe('Transit & Engineering Pillar 2 — Tunnels & Big Dig Sunken Park Caps', () => {
  it('bores straight underwater & mountain road/rail tunnels while keeping rivers navigable', () => {
    const w = setupBigDigAndTunnelWorld();

    // Road tunnel under the river from bank x=33 to bank x=38 along y=30
    const roadCoords = w.computeDragTiles('civ_road_tunnel', { x: 33, y: 30 }, { x: 38, y: 30 });
    const resRoad = w.applyToolToTiles('civ_road_tunnel', roadCoords);
    expect(resRoad.appliedCount).toBeGreaterThan(0);

    // Portals on dry endpoint tiles (33,30) & (38,30), underwater interior keeping water navigable at (35,30) & (36,30)
    expect(w.tiles[30][33].tunnelTube?.isPortal).toBe(true);
    expect(w.tiles[30][38].tunnelTube?.isPortal).toBe(true);
    expect(w.tiles[30][34].tunnelTube?.isPortal).toBe(false);
    expect(w.tiles[30][34].tunnelTube?.boreKind).toBe('underwater');
    expect(w.tiles[30][35].tunnelTube?.isPortal).toBe(false);
    expect(w.tiles[30][35].tunnelTube?.boreKind).toBe('underwater');
    expect(isNavigableWater(w.tiles[30][35])).toBe(true);
    expect(isNavigableWater(w.tiles[30][36])).toBe(true);

    // Rail tunnel through mountain hill x=27..31 along y=27
    const railCoords = w.computeDragTiles('civ_rail_tunnel', { x: 27, y: 27 }, { x: 31, y: 27 });
    const resRail = w.applyToolToTiles('civ_rail_tunnel', railCoords);
    expect(resRail.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[27][27].tunnelTube?.kind).toBe('rail');
    expect(w.tiles[27][28].tunnelTube?.boreKind).toBe('mountain');
  });

  it('builds 2-wide sunken highways and applies Big Dig park caps to both sunken & surface highways', () => {
    const w = setupBigDigAndTunnelWorld();
    const civ = w.getChosenCiv();

    // Utilities + Town Hall root anchor + powered apartments -> 12-tile sunken corridor -> office towers
    civ.residents = 400;
    w.tiles[38][21].structure = 'town_hall';
    w.tiles[38][21].buildProgress = 100;
    w.tiles[39][20].structure = 'power_plant';
    w.tiles[39][20].powered = true;
    w.tiles[39][20].buildProgress = 100;
    w.tiles[40][20].structure = 'water_tower';
    w.tiles[40][20].watered = true;
    w.tiles[40][20].buildProgress = 100;
    w.tiles[39][35].structure = 'power_plant';
    w.tiles[39][35].powered = true;
    w.tiles[39][35].buildProgress = 100;
    w.tiles[40][35].structure = 'water_tower';
    w.tiles[40][35].watered = true;
    w.tiles[40][35].buildProgress = 100;

    for (const ax of [21, 22]) {
      w.tiles[37][ax].structure = 'apartment';
      w.tiles[37][ax].zone = 'residential';
      w.tiles[37][ax].level = 3;
    }
    w.tiles[37][25].structure = 'house';
    w.tiles[37][25].zone = 'residential';
    w.tiles[37][25].level = 2;

    w.tiles[38][22].structure = 'road';
    w.tiles[38][22].roadStyle = 'street';
    w.tiles[38][33].structure = 'road';
    w.tiles[38][33].roadStyle = 'street';
    for (const ox of [33, 34]) {
      w.tiles[37][ox].structure = 'office_tower';
      w.tiles[37][ox].zone = 'commercial';
      w.tiles[37][ox].level = 3;
    }

    // 1. Place 2-wide sunken highway at y=39..40 across x=22..33
    const sunkenCoords = w.computeDragTiles('civ_sunken_highway', { x: 22, y: 39 }, { x: 33, y: 39 });
    expect(sunkenCoords).toHaveLength(12);
    w.applyToolToTiles('civ_sunken_highway', sunkenCoords);
    expect(w.tiles[39][25].sunkenHighway).toBe(true);
    expect(w.tiles[40][25].sunkenHighway).toBe(true);
    expect(w.tiles[39][25].roadStyle).toBe('highway');

    // Measure highway noise from real commuter flow before capping
    evaluateCitySystems(w);
    const uncappedNoise = w.tiles[39][25].noiseLevel ?? 0;
    expect(uncappedNoise).toBeGreaterThan(0);

    // 2. Apply Big Dig Park Cap onto ALREADY-SUNKEN highway tiles
    w.setParkCapStyle('promenade');
    const capRes1 = w.applyToolToTiles('civ_park_cap', [
      { x: 25, y: 39 },
      { x: 25, y: 40 },
    ]);
    expect(capRes1.appliedCount).toBe(2);
    expect(w.tiles[39][25].sunkenHighway).toBe(true);
    expect(w.tiles[39][25].parkCapStyle).toBe('promenade');

    // 3. Apply Big Dig Park Cap directly onto a SURFACE highway tile -> auto-depresses & caps in one step
    w.tiles[42][23].structure = 'road';
    w.tiles[42][23].roadStyle = 'highway';
    w.tiles[42][23].level = 1;
    w.setParkCapStyle('plaza_garden');
    const capRes2 = w.applyToolToTiles('civ_park_cap', [{ x: 23, y: 42 }]);
    expect(capRes2.appliedCount).toBe(1);
    expect(w.tiles[42][23].sunkenHighway).toBe(true);
    expect(w.tiles[42][23].parkCapStyle).toBe('plaza_garden');

    // Re-evaluate metrics: noise drops drastically, parkAccessPct & parkCapTiles populate
    const reports = evaluateCitySystems(w);
    const cappedNoise = w.tiles[39][25].noiseLevel ?? 0;
    expect(cappedNoise).toBeLessThan(uncappedNoise);
    expect(civ.parkCapTiles).toBe(3);
    expect(reports.get(civ.id)?.demographics?.parkAccessPct ?? 0).toBeGreaterThan(0);
  });
});
