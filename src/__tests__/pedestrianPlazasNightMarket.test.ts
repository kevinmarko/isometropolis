import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { computeHappiness } from '../sim/happiness.ts';
import { pedestrianWalkClass } from '../sim/pedestrianNet.ts';
import { findCarRoute, runMultiModalTrafficSolver } from '../sim/trafficSolver.ts';
import { TrafficManager } from '../render3d/dynamic/traffic.ts';

function makeFlatPlazaWorld(): WorldState {
  const w = new WorldState('living_pantheon', 505, false, { rivals: false });
  w.infiniteMana = true;
  const civ = w.getChosenCiv()!;
  civ.era = 2;
  for (let y = 16; y <= 30; y++) {
    for (let x = 16; x <= 30; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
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
  return w;
}

function makeBatches(): ChunkBatches {
  return {
    ground: new GeoBatch(),
    solid: new GeoBatch(),
    metal: new GeoBatch(),
    glass: new GeoBatch(),
    emissive: new GeoBatch(),
    water: new GeoBatch(),
  };
}

describe('Car-Free Pedestrian Plazas & Night Market Streets', () => {
  it('blocks private cars from routing across pedestrian_street while keeping walk & city delivery access', () => {
    const w = makeFlatPlazaWorld();
    const civ = w.getChosenCiv()!;

    // West town_hall & house -> Road (18..19) -> Pedestrian Plaza (20..21) -> Road (22..23) -> East market
    w.tiles[21][18].structure = 'town_hall';
    w.tiles[21][18].buildProgress = 100;
    w.tiles[20][17].structure = 'house';
    w.tiles[20][17].buildProgress = 100;
    w.tiles[20][18].structure = 'road';
    w.tiles[20][18].buildProgress = 100;
    w.tiles[20][19].structure = 'road';
    w.tiles[20][19].buildProgress = 100;

    w.setPlazaStyle('cobble_plaza');
    const res = w.applyToolToTiles('civ_plaza', [
      { x: 20, y: 20 },
      { x: 21, y: 20 },
    ]);
    expect(res.appliedCount).toBe(2);
    w.tiles[20][20].buildProgress = 100;
    w.tiles[20][21].buildProgress = 100;

    w.tiles[20][22].structure = 'road';
    w.tiles[20][22].buildProgress = 100;
    w.tiles[20][23].structure = 'road';
    w.tiles[20][23].buildProgress = 100;
    w.tiles[20][24].structure = 'market';
    w.tiles[20][24].buildProgress = 100;
    w.tiles[21][20].structure = 'market';
    w.tiles[21][20].buildProgress = 100;

    expect(pedestrianWalkClass(w.tiles[20][20])).toBeGreaterThan(0);

    // Private cars cannot find a car route across pedestrian_street
    expect(findCarRoute(w.tiles, { x: 18, y: 20 }, { x: 23, y: 20 })).toBeNull();

    // Solve commute traffic: car traffic should NOT accumulate onto pedestrian_street
    runMultiModalTrafficSolver(w);
    expect(w.tiles[20][20].trafficLoad ?? 0).toBe(0);
    expect(w.tiles[20][21].trafficLoad ?? 0).toBe(0);

    // TrafficManager emits zero vehicles on pedestrian_street tiles
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion + 1);
    const tm = new TrafficManager();
    const emittedPositions: Array<{ x: number; z: number }> = [];
    const fakeEmitter = {
      emitVehicle: (_arch: unknown, x: number, _y: number, z: number) => {
        emittedPositions.push({ x, z });
      },
      emitLight: () => {},
    } as unknown as Parameters<TrafficManager['update']>[8];
    tm.update(w, mesh, 0.25, 10, 0, 20.5, 20.5, 30, fakeEmitter);
    for (const p of emittedPositions) {
      expect(w.tiles[Math.floor(p.z)]?.[Math.floor(p.x)]?.structure).not.toBe('pedestrian_street');
    }

    // City systems keep roadWithin4 & plaza-fronting roadConnected true
    evaluateCitySystems(w);
    expect(civ.population).toBeGreaterThanOrEqual(0);
    expect(w.tiles[20][24].roadWithin4).toBe(true);
    expect(w.tiles[21][20].roadWithin4).toBe(true);
  });

  it('supports 1x1 / 2x2 / 3x3 plaza brush sizes and free style repainting', () => {
    const w = makeFlatPlazaWorld();

    w.setPlazaStyle('cobble_plaza');
    w.setPlazaBrushSize(2);
    const drag2 = w.computeDragTiles('civ_plaza', { x: 20, y: 20 }, { x: 20, y: 20 });
    expect(drag2).toHaveLength(4);

    w.setPlazaBrushSize(3);
    const drag3 = w.computeDragTiles('civ_plaza', { x: 20, y: 20 }, { x: 20, y: 20 });
    expect(drag3).toHaveLength(9);

    const place = w.applyToolToTiles('civ_plaza', drag3);
    expect(place.appliedCount).toBe(9);
    expect(w.tiles[22][22].structure).toBe('pedestrian_street');
    expect(w.tiles[22][22].plazaStyle).toBe('cobble_plaza');

    // Repaint existing plaza to night_market_street without needing demolition
    w.setPlazaStyle('night_market_street');
    const preview = w.previewToolDetails('civ_plaza', drag3);
    expect(preview.validTiles).toBe(9);
    expect(preview.goldCost).toBe(0);

    const repaint = w.applyToolToTiles('civ_plaza', drag3);
    expect(repaint.appliedCount).toBe(9);
    expect(w.tiles[20][20].plazaStyle).toBe('night_market_street');
    expect(w.tiles[22][22].plazaStyle).toBe('night_market_street');
  });

  it('boosts adjacent shop revenue and resident happiness across plaza styles', () => {
    const w = makeFlatPlazaWorld();
    const civ = w.getChosenCiv()!;
    w.tiles[20][20].structure = 'market';
    w.tiles[20][20].buildProgress = 100;
    w.tiles[20][19].structure = 'road';
    w.tiles[20][19].buildProgress = 100;
    w.tiles[22][19].structure = 'house';
    w.tiles[22][19].buildProgress = 100;

    const baseEco = evaluateBusinessEcosystem(w.tiles, civ);
    const baseMult = baseEco.tileBonuses.get(w.tiles[20][20])?.outputMult ?? 1;
    evaluateCitySystems(w);
    const baseMood = computeHappiness(w, civ).score;

    w.setPlazaStyle('night_market_street');
    w.applyToolToTiles('civ_plaza', [
      { x: 20, y: 21 },
      { x: 21, y: 21 },
      { x: 21, y: 20 },
    ]);
    for (const c of [
      { x: 20, y: 21 },
      { x: 21, y: 21 },
      { x: 21, y: 20 },
    ]) {
      w.tiles[c.y][c.x].buildProgress = 100;
    }

    const nmEco = evaluateBusinessEcosystem(w.tiles, civ);
    const nmMult = nmEco.tileBonuses.get(w.tiles[20][20])?.outputMult ?? 1;
    expect(nmMult).toBeGreaterThan(baseMult);

    w.totalTicks++;
    evaluateCitySystems(w);
    const nmMood = computeHappiness(w, civ).score;
    expect(nmMood).toBeGreaterThanOrEqual(baseMood);
  });

  it('emits valid 3D plaza pavers, road-edge bollards, and glowing night market lanterns', () => {
    const w = makeFlatPlazaWorld();
    w.tiles[20][19].structure = 'road';
    w.tiles[20][19].buildProgress = 100;

    w.setPlazaStyle('cobble_plaza');
    w.applyToolToTiles('civ_plaza', [{ x: 20, y: 20 }]);
    w.setPlazaStyle('night_market_street');
    w.applyToolToTiles('civ_plaza', [{ x: 21, y: 20 }]);
    w.setPlazaStyle('cafe_promenade');
    w.applyToolToTiles('civ_plaza', [{ x: 22, y: 20 }]);

    for (let x = 20; x <= 22; x++) {
      w.tiles[20][x].buildProgress = 100;
      w.tiles[20][x].powered = true;
    }

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion + 1);
    const batches = makeBatches();
    const ctx: ChunkBuildContext = {
      state: w,
      tiles: w.tiles,
      mesh,
      x0: CHUNK,
      y0: CHUNK,
      x1: CHUNK * 2,
      y1: CHUNK * 2,
      season: 'Summer',
      batches,
    };
    buildRoadsChunk(ctx);

    expect(batches.ground.pos.length).toBeGreaterThan(0);
    expect(batches.solid.pos.length).toBeGreaterThan(0);
    expect(batches.metal.pos.length).toBeGreaterThan(0);
    expect(batches.emissive.pos.length).toBeGreaterThan(0);
    for (const arr of [batches.ground.pos, batches.solid.pos, batches.metal.pos, batches.emissive.pos]) {
      for (let i = 0; i < arr.length; i++) {
        expect(Number.isFinite(arr[i])).toBe(true);
      }
    }
  });
});
