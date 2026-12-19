import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { computeBikeShareCoverage, computeMicroMobilitySavings } from '../sim/microMobility.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { isWalkableRoad } from '../sim/pedestrianNet.ts';

function setupBikeWorld(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;

  for (let y = 24; y < 40; y++) {
    for (let x = 24; x < 40; x++) {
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
      t.hasBikeLane = undefined;
      t.roadStyle = undefined;
    }
  }
  // Power plant within radius so Bike-Share Dock remains energized after evaluateCitySystems()
  w.tiles[31][27].structure = 'power_plant';
  w.tiles[31][27].powered = true;
  w.tiles[31][27].buildProgress = 100;
  return w;
}

describe('Transit & Engineering Pillar 4 — Protected Bike Lanes & Micro-Mobility Corridors', () => {
  it('paints protected bike lanes onto streets, avenues, bridges & canals without mutating roadStyle', () => {
    const w = setupBikeWorld();

    w.tiles[30][26].structure = 'road';
    w.tiles[30][26].roadStyle = 'street';
    w.tiles[30][27].structure = 'road';
    w.tiles[30][27].roadStyle = 'avenue_4lane';
    w.tiles[30][28].structure = 'bridge';
    w.tiles[30][28].terrain = 'water';
    w.tiles[30][28].elevation = 0;
    w.tiles[30][28].roadStyle = 'street';
    w.tiles[30][29].structure = 'canal';
    w.tiles[30][30].structure = 'quay';

    const paintRes = w.applyToolToTiles('civ_bike_lane', [
      { x: 26, y: 30 },
      { x: 27, y: 30 },
      { x: 28, y: 30 },
      { x: 29, y: 30 },
      { x: 30, y: 30 },
    ]);
    expect(paintRes.appliedCount).toBe(5);
    // Preserves roadStyle on every existing street/avenue/bridge
    expect(w.tiles[30][26].roadStyle).toBe('street');
    expect(w.tiles[30][27].roadStyle).toBe('avenue_4lane');
    expect(w.tiles[30][28].roadStyle).toBe('street');
    // Sets hasBikeLane on streets, bridges, canals & quays
    expect(w.tiles[30][26].hasBikeLane).toBe(true);
    expect(w.tiles[30][27].hasBikeLane).toBe(true);
    expect(w.tiles[30][28].hasBikeLane).toBe(true);
    expect(w.tiles[30][29].hasBikeLane).toBe(true);
    expect(w.tiles[30][30].hasBikeLane).toBe(true);
    // Painted canal towpath becomes walkable/bikeable
    expect(isWalkableRoad(w.tiles[30][29])).toBe(true);

    // Painting open grass creates a dedicated bike_green greenway
    w.applyToolToTiles('civ_bike_lane', [{ x: 32, y: 30 }]);
    expect(w.tiles[30][32].structure).toBe('road');
    expect(w.tiles[30][32].roadStyle).toBe('bike_green');
  });

  it('computes bike-share coverage, reduces road emissions/congestion, and sets civ telemetry', () => {
    const w = setupBikeWorld();
    const civ = w.getChosenCiv();

    for (let x = 25; x <= 33; x++) {
      w.tiles[30][x].structure = 'road';
      w.tiles[30][x].roadStyle = 'street';
    }
    w.applyToolToTiles('civ_bike_lane', [
      { x: 26, y: 30 },
      { x: 27, y: 30 },
      { x: 28, y: 30 },
      { x: 29, y: 30 },
      { x: 30, y: 30 },
    ]);
    const dockRes = w.applyToolToTiles('civ_bike_share', [{ x: 28, y: 31 }]);
    expect(dockRes.appliedCount).toBe(1);
    expect(w.tiles[31][28].structure).toBe('bike_share_dock');

    const cov = computeBikeShareCoverage(w.tiles, civ.id);
    const width = w.tiles[0].length;
    expect(cov[30 * width + 28]).toBe(1);
    expect(cov[30 * width + 33]).toBe(1);

    const savings = computeMicroMobilitySavings(w.tiles, civ.id);
    expect(savings.bikeLaneTiles).toBe(5);
    expect(savings.bikeShareDocks).toBe(1);
    expect(savings.emissionsSavedPct).toBeGreaterThan(0);

    evaluateCitySystems(w);
    expect(civ.bikeLaneTiles).toBe(5);
    expect(civ.bikeShareDocks).toBe(1);
    expect(civ.emissionsSavedPct).toBeGreaterThan(0);
  });
});
