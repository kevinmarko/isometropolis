import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

function setup() {
  const world = new WorldState('living_pantheon', 2026);
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 2;
  const sx = 34;
  const sy = 52;
  for (let yy = sy - 3; yy <= sy + 3; yy++) {
    for (let xx = sx - 1; xx <= sx + 8; xx++) {
      const t = world.tiles[yy][xx];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = civ.id;
    }
  }
  for (let xx = sx + 2; xx <= sx + 4; xx++) {
    world.tiles[sy][xx].elevation = 0;
    world.tiles[sy][xx].terrain = 'water';
  }
  const line = Array.from({ length: 7 }, (_, i) => ({ x: sx + i, y: sy }));
  world.applyToolToTiles('civ_road', line);
  return { world, sx, sy, line };
}

describe('Clear tool removes bridges', () => {
  it('builds the bridge it tests', () => {
    const { world, sx, sy } = setup();
    for (let xx = sx + 2; xx <= sx + 4; xx++) expect(world.tiles[sy][xx].structure).toBe('bridge');
  });

  it('clears a single bridge tile', () => {
    const { world, sx, sy } = setup();
    const res = world.applyToolToTiles('smite_clear', [{ x: sx + 3, y: sy }]);
    expect(res.appliedCount).toBeGreaterThan(0);
    expect(world.tiles[sy][sx + 3].structure).toBe('none');
  });

  it('clears a dragged line across the whole bridge', () => {
    const { world, sx, sy, line } = setup();
    world.applyToolToTiles('smite_clear', line);
    for (let xx = sx; xx <= sx + 6; xx++) expect(world.tiles[sy][xx].structure).toBe('none');
  });

  it('stays cleared after the sim runs', () => {
    const { world, sx, sy } = setup();
    world.applyToolToTiles('smite_clear', [{ x: sx + 2, y: sy }, { x: sx + 3, y: sy }, { x: sx + 4, y: sy }]);
    for (let i = 0; i < 30; i++) world.stepWorldTick();
    for (let xx = sx + 2; xx <= sx + 4; xx++) expect(world.tiles[sy][xx].structure).toBe('none');
  }, SIM_TEST_TIMEOUT_MS);
});
