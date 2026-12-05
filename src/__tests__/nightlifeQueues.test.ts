/**
 * After dark, people line up on the sidewalk outside lit clubs, bars and casinos (the pedestrian layer's `nightOnly`
 * ambient crowd). No crowd by day, none outside a dark or unpowered venue, and bigger draws queue longer.
 */
import { describe, expect, it } from 'vitest';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { PedestrianManager } from '../render3d/dynamic/pedestrians.ts';
import { WorldState } from '../sim/engine.ts';
import { nightlifeQueueSize, NIGHTLIFE_VENUES } from '../sim/nightlife.ts';
import { MAP_SIZE } from '../types.ts';
import type { StructureType } from '../types.ts';

const X0 = 60;
const Y = 60;

function blank(): WorldState {
  const w = new WorldState();
  w.units = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = null;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.roadStyle = undefined;
    }
  }
  return w;
}

/** A street along y = Y with a row of `venue` lots on its north side. */
function street(venue: StructureType, opts: { powered?: boolean } = {}): WorldState {
  const w = blank();
  const me = w.getChosenCiv().id;
  for (let x = X0 - 2; x <= X0 + 12; x++) {
    const t = w.tiles[Y][x];
    t.ownerCivId = me;
    t.structure = 'road';
    t.roadStyle = 'street';
  }
  for (let x = X0; x < X0 + 10; x++) {
    const t = w.tiles[Y - 1][x];
    t.ownerCivId = me;
    t.structure = venue;
    t.zone = 'commercial';
    t.level = 2;
    t.powered = opts.powered ?? true;
    t.buildProgress = 100;
  }
  return w;
}

/** People drawn within a few tiles of the venue row at the given night factor. */
function crowd(w: WorldState, nightFactor: number): number {
  const mesh = getTerrainMeshCache();
  mesh.invalidate();
  mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
  const pm = new PedestrianManager();
  let near = 0;
  const emitter: any = {
    emitVehicle(_a: unknown, px: number, _y: number, pz: number) {
      if (px >= X0 - 1 && px <= X0 + 11 && Math.abs(pz - (Y + 0.5)) < 0.6) near++;
    },
    emitWake() {},
    emitTrailFromPoints() {},
    emitLight() {},
  };
  pm.update(w, mesh, 0, 3, nightFactor, X0 + 5, Y, 33.9, emitter);
  return near;
}

describe('nightlife queues', () => {
  it('big draws queue longer than corner bars', () => {
    expect(nightlifeQueueSize('nightclub')).toBeGreaterThan(nightlifeQueueSize('pool_hall'));
    for (const v of NIGHTLIFE_VENUES) expect(nightlifeQueueSize(v), v).toBeGreaterThan(0);
  });

  it('a lit venue row has a line outside after dark and nobody queueing by day', () => {
    const w = street('nightclub');
    const day = crowd(w, 0);
    const night = crowd(w, 1);
    expect(night - day).toBeGreaterThanOrEqual(10);
  });

  it('the queue grows as night falls', () => {
    const w = street('nightclub');
    const dusk = crowd(w, 0.45);
    const late = crowd(w, 1);
    expect(late).toBeGreaterThan(dusk);
  });

  it('a dark (unpowered) venue row has no queue even at midnight', () => {
    const lit = crowd(street('nightclub'), 1);
    const dark = crowd(street('nightclub', { powered: false }), 1);
    expect(lit - dark).toBeGreaterThanOrEqual(10);
  });
});
