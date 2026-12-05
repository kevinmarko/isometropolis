import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { CONGESTED_TRAFFIC_LOAD } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { roadSpec } from '../sim/roadSpec.ts';
import { MAP_SIZE, type RoadStyle } from '../types.ts';

// WorldState does not declare the field yet (the solver workstream adds it); WorldContext does.
type WithVolume = { roadVolumeVeh?: Float32Array };

const X0 = 20;
const Y0 = 20;

function fixture(): WorldState {
  const world = new WorldState();
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  for (let y = Y0; y <= 46; y++) {
    for (let x = X0; x <= 50; x++) {
      const t = world.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.ownerCivId = civ.id;
      t.zone = 'none';
      t.pollution = 0;
      t.roadCondition = 100;
    }
  }
  const th = world.tiles[Y0 + 2][X0 + 2];
  th.structure = 'town_hall';
  th.buildProgress = 100;
  return world;
}

function road(world: WorldState, x: number, y: number, style: RoadStyle = 'street'): void {
  const t = world.tiles[y][x];
  t.structure = 'road';
  t.roadStyle = style;
  t.level = 1;
  t.buildProgress = 100;
}

/** Spine at x=22 plus a street row (y=30) and an avenue row (y=34), both joined to the spine. */
function network(world: WorldState): void {
  for (let y = Y0 + 3; y <= 34; y++) road(world, X0 + 2, y);
  for (let x = X0 + 2; x <= 40; x++) road(world, x, 30, 'street');
  for (let x = X0 + 2; x <= 40; x++) road(world, x, 34, 'avenue_4lane');
}

function setVolume(world: WorldState, vols: Array<[number, number, number]>): void {
  const v = new Float32Array(MAP_SIZE * MAP_SIZE);
  for (const [x, y, n] of vols) v[y * MAP_SIZE + x] = n;
  (world as unknown as WithVolume).roadVolumeVeh = v;
}

/** The solver (end of each evaluation) rewrites the field, so a fixture re-applies its volumes before every run. */
function run(world: WorldState, vols: Array<[number, number, number]>, times: number): void {
  for (let i = 0; i < times; i++) {
    setVolume(world, vols);
    evaluateCitySystems(world);
  }
}

const load = (w: WorldState, x: number, y: number): number => w.tiles[y][x].trafficLoad ?? 0;

describe('one traffic truth: load = solver volume / capacity', () => {
  it('lands v/c 1.0 on the congested threshold and scales with volume', () => {
    const w = fixture();
    network(w);
    const cap = roadSpec(w.tiles[30][35]).capacity;
    // Run a few times so the 50/50 smoothing converges.
    run(w, [[35, 30, cap], [30, 30, cap / 2]], 8);
    expect(Math.abs(load(w, 35, 30) - CONGESTED_TRAFFIC_LOAD)).toBeLessThanOrEqual(2);
    expect(Math.abs(load(w, 30, 30) - CONGESTED_TRAFFIC_LOAD / 2)).toBeLessThanOrEqual(2);
    expect(load(w, 36, 30)).toBe(0);
  });

  it('reads an avenue with the same volume lower than a street', () => {
    const w = fixture();
    network(w);
    const vol = roadSpec(w.tiles[30][35]).capacity;
    run(w, [[35, 30, vol], [35, 34, vol]], 8);
    expect(load(w, 35, 34)).toBeLessThan(load(w, 35, 30));
    expect(load(w, 35, 34)).toBeGreaterThan(0);
  });

  it('keeps a disconnected road at zero whatever the volume says', () => {
    const w = fixture();
    network(w);
    for (let x = 44; x <= 48; x++) road(w, x, 42);
    run(w, [[46, 42, 100]], 4);
    expect(w.tiles[42][46].roadConnected).toBeFalsy();
    expect(load(w, 46, 42)).toBe(0);
  });

  it('uses the building-stamp path when roadVolumeVeh is absent', () => {
    const w = fixture();
    network(w);
    const a = w.tiles[31][35];
    a.structure = 'apartment';
    a.level = 3;
    a.buildProgress = 100;
    // The constructor's first evaluation already ran the solver: drop its volume to take the fallback path
    (w as unknown as WithVolume).roadVolumeVeh = undefined;
    evaluateCitySystems(w);
    expect(load(w, 35, 30)).toBeGreaterThan(0);
  });

  it('reads the same volume the same at any hour: the time of day lives in the solver volumes (trip purposes)', () => {
    const w = fixture();
    network(w);
    const cap = roadSpec(w.tiles[30][35]).capacity;
    w.dayTime = 0.28;
    run(w, [[35, 30, cap]], 8);
    const rush = load(w, 35, 30);
    w.dayTime = 0.95;
    run(w, [[35, 30, cap]], 8);
    expect(rush).toBeGreaterThan(0);
    expect(load(w, 35, 30)).toBe(rush);
  });

  it('does not blend with the previous map after a snapshot restore', () => {
    const w = fixture();
    network(w);
    const cap = roadSpec(w.tiles[30][35]).capacity;
    run(w, [[35, 30, cap]], 8);
    expect(load(w, 35, 30)).toBeGreaterThan(60);
    w.restoreFromSnapshot(w.toSnapshot(), true);
    expect((w as unknown as WithVolume).roadVolumeVeh).toBeUndefined();
    // First post-restore run with zero volume: a blend with the old map would leave about 35.
    run(w, [[35, 30, 0.0001]], 1);
    expect(load(w, 35, 30)).toBeLessThanOrEqual(1);
  });

  it('shows the higher of building-stamp load and solver load', () => {
    const w = fixture();
    network(w);
    const a = w.tiles[31][35];
    a.structure = 'apartment';
    a.level = 3;
    a.buildProgress = 100;
    const cap = roadSpec(w.tiles[30][35]).capacity;
    // No solver volume on the road: the building's access traffic still shows.
    run(w, [[35, 30, 0]], 4);
    const stampOnly = load(w, 35, 30);
    expect(stampOnly).toBeGreaterThan(0);
    // A solver jam well above the stamp wins.
    run(w, [[35, 30, cap * 1.4]], 8);
    expect(load(w, 35, 30)).toBeGreaterThan(stampOnly);
    expect(load(w, 35, 30)).toBeGreaterThanOrEqual(90);
  });
});
