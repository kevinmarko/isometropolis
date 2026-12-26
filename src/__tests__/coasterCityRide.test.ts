import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { CoasterCityRide, canRideCoasterTile, findRideableCoaster } from '../render3d/coasterCityRide.ts';
import { lotLocalToWorld, resolveRideLotFrame } from '../render3d/buildings/ridePaths.ts';

function stampCoaster(world: WorldState, x0: number, y0: number, rot: 0 | 1 | 2 | 3 = 0, progress = 100): void {
  for (let dy = 0; dy < 4; dy++) {
    for (let dx = 0; dx < 4; dx++) {
      const t = world.tiles[y0 + dy][x0 + dx];
      t.terrain = 'grass';
      t.elevation = 2;
      t.ownerCivId = world.chosenCivId;
      t.structure = 'roller_coaster';
      t.buildProgress = progress;
      t.powered = true;
      t.watered = true;
      t.roadConnected = true;
      t.buildingRot = rot;
      t.multiTileOrigin = { x: x0, y: y0 };
      t.multiTileSize = { w: 4, h: 4 };
    }
  }
}

describe('CoasterCityRide', () => {
  it('validates rideable tiles including secondary footprint cells and rejects unfinished/non-coaster tiles', () => {
    const world = new WorldState('living_pantheon', 42);
    expect(canRideCoasterTile(world, 10, 10).ok).toBe(false);
    expect(findRideableCoaster(world)).toBeNull();

    stampCoaster(world, 20, 20, 0, 50);
    const unfinished = canRideCoasterTile(world, 22, 21);
    expect(unfinished.ok).toBe(false);
    if (!unfinished.ok) expect(unfinished.reason).toContain('Finish building');

    stampCoaster(world, 20, 20, 0, 100);
    const secondary = canRideCoasterTile(world, 23, 22);
    expect(secondary).toEqual({ ok: true, primaryX: 20, primaryY: 20 });
    expect(findRideableCoaster(world)).toEqual({ x: 20, y: 20 });
  });

  it('transforms track camera coordinates across all 4 rotations and stays orthogonal', () => {
    for (const rot of [0, 1, 2, 3] as const) {
      const world = new WorldState('living_pantheon', 100 + rot);
      stampCoaster(world, 30, 30, rot, 100);
      const ride = new CoasterCityRide(30, 30);
      expect(ride.step(world, 0)).toBe(true);
      const pose = ride.getCameraPose()!;
      expect(pose).not.toBeNull();
      // Position stays inside or close to the 4x4 lot world footprint
      const fr = resolveRideLotFrame(world.tiles, world.tiles[30][30], 30, 30);
      const center = lotLocalToWorld(fr, 0, 0, 0);
      expect(Math.hypot(pose.pos[0] - center[0], pose.pos[2] - center[2])).toBeLessThan(3.0);
      expect(pose.pos[1]).toBeGreaterThan(center[1]);
      // Up vector is unit length and orthogonal to look direction
      const fwd = [pose.lookAt[0] - pose.pos[0], pose.lookAt[1] - pose.pos[1], pose.lookAt[2] - pose.pos[2]];
      const fLen = Math.hypot(fwd[0], fwd[1], fwd[2]);
      const uLen = Math.hypot(pose.up[0], pose.up[1], pose.up[2]);
      expect(uLen).toBeCloseTo(1, 4);
      const dot = (fwd[0] * pose.up[0] + fwd[1] * pose.up[1] + fwd[2] * pose.up[2]) / fLen;
      expect(Math.abs(dot)).toBeLessThan(1e-4);
    }
  });

  it('respects pause, speed multiplier, seat switch, restart, and returns false if bulldozed', () => {
    const world = new WorldState('living_pantheon', 7);
    stampCoaster(world, 40, 40, 0, 100);
    const ride = new CoasterCityRide(40, 40);
    expect(ride.step(world, 0)).toBe(true);
    const p0 = [...ride.getCameraPose()!.pos];

    ride.paused = true;
    ride.step(world, 1.5);
    expect(ride.getCameraPose()!.pos).toEqual(p0);

    ride.paused = false;
    ride.step(world, 1.0);
    const p1 = [...ride.getCameraPose()!.pos];
    expect(Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])).toBeGreaterThan(0.05);

    const chase = ride.toggleSeatMode();
    expect(chase).toBe('chase');
    const pChase = [...ride.getCameraPose()!.pos];
    expect(Math.hypot(pChase[0] - p1[0], pChase[1] - p1[1], pChase[2] - p1[2])).toBeGreaterThan(0.1);

    ride.cycleSpeed();
    expect(ride.speedMult).toBe(1.5);
    ride.restart();
    ride.step(world, 0);
    expect(ride.getTelemetry()?.progressPct).toBeLessThan(20);

    world.tiles[40][40].structure = 'none';
    expect(ride.step(world, 0.1)).toBe(false);
  });
});
