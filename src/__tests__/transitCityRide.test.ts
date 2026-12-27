import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import type { AerialTransitLine, TransitLine } from '../types.ts';
import {
  TransitCityRide,
  canRideTransitLine,
  listRideableTransitLines,
} from '../render3d/transitCityRide.ts';
import type { LinePose } from '../render3d/dynamic/types.ts';

function makeWorldWithLines(): {
  world: WorldState;
  railLine: TransitLine;
  metroLine: TransitLine;
  aerialLine: AerialTransitLine;
} {
  const world = new WorldState();
  const civ = world.getChosenCiv();
  // Surface rail corridor across dry land
  for (let x = 30; x <= 42; x++) {
    const t = world.tiles[30][x];
    t.elevation = 1;
    t.terrain = 'grass';
    t.structure = 'rail_track';
    t.ownerCivId = civ.id;
    t.buildProgress = 100;
    t.powered = true;
  }
  const railLine: TransitLine = {
    id: 'rail-1',
    civId: civ.id,
    name: 'Bayshore Express',
    mode: 'rail',
    from: { x: 30, y: 30 },
    to: { x: 42, y: 30 },
    stops: [{ x: 36, y: 30 }],
    path: Array.from({ length: 13 }, (_, i) => ({ x: 30 + i, y: 30 })),
    fleetSize: 2,
    headwayMin: 8,
    riders: 42,
    fareTier: 'standard',
    schedule: 'all_day',
  };
  // Underground-only metro line (no portal / surface station)
  for (let x = 50; x <= 56; x++) {
    const t = world.tiles[30][x];
    t.elevation = 1;
    t.terrain = 'grass';
    t.subwayTunnel = true;
    t.structure = 'road';
    t.ownerCivId = civ.id;
    t.buildProgress = 100;
  }
  const metroLine: TransitLine = {
    id: 'metro-1',
    civId: civ.id,
    name: 'Deep Bore',
    mode: 'metro',
    from: { x: 50, y: 30 },
    to: { x: 56, y: 30 },
    stops: [],
    path: Array.from({ length: 7 }, (_, i) => ({ x: 50 + i, y: 30 })),
    fleetSize: 2,
    headwayMin: 5,
    riders: 90,
    fareTier: 'standard',
    schedule: 'all_day',
  };
  // Aerial gondola line
  for (const [x, y] of [[60, 30], [70, 30]] as const) {
    const t = world.tiles[y][x];
    t.elevation = 2;
    t.terrain = 'hill';
    t.structure = 'gondola_station';
    t.ownerCivId = civ.id;
    t.buildProgress = 100;
    t.powered = true;
  }
  const aerialLine: AerialTransitLine = {
    id: 'air-1',
    ownerCivId: civ.id,
    name: 'Summit Gondola',
    kind: 'gondola',
    from: { x: 60, y: 30 },
    to: { x: 70, y: 30 },
    cabins: 4,
    fareTier: 'standard',
    color: '#ea580c',
    riders: 25,
    dailyTourists: 18,
  } as AerialTransitLine;

  world.transitLines.push(railLine, metroLine);
  world.aerialLines.push(aerialLine);
  return { world, railLine, metroLine, aerialLine };
}

describe('TransitCityRide live first-person & chase camera', () => {
  it('accepts surface/elevated/aerial lines and refuses underground-only metro or unpowered aerial lines', () => {
    const { world, railLine, metroLine, aerialLine } = makeWorldWithLines();
    expect(canRideTransitLine(world, railLine.id)).toEqual({ ok: true, isAerial: false });
    expect(canRideTransitLine(world, aerialLine.id)).toEqual({ ok: true, isAerial: true });

    const metroCheck = canRideTransitLine(world, metroLine.id);
    expect(metroCheck.ok).toBe(false);
    if (!metroCheck.ok) expect(metroCheck.reason.toLowerCase()).toContain('underground');

    world.tiles[30][60].powered = false;
    const aerialCheck = canRideTransitLine(world, aerialLine.id);
    expect(aerialCheck.ok).toBe(false);
    if (!aerialCheck.ok) expect(aerialCheck.reason.toLowerCase()).toContain('electricity');
  });

  it('lists rideable lines prioritizing the player civ and skipping underground-only metros', () => {
    const { world, railLine, metroLine, aerialLine } = makeWorldWithLines();
    const list = listRideableTransitLines(world, world.chosenCivId);
    const ids = list.map((e) => e.id);
    expect(ids).toContain(railLine.id);
    expect(ids).toContain(aerialLine.id);
    expect(ids).not.toContain(metroLine.id);
  });

  it('computes finite orthogonal front & chase poses, clamps chase above ground, and smooths turns', () => {
    const { world, railLine } = makeWorldWithLines();
    const sample: LinePose = { x: 34.5, y: 0.45, z: 30.5, hx: 1, hz: 0 };
    const sampler = (id: string): LinePose | null => (id === railLine.id ? sample : null);

    const ride = new TransitCityRide(railLine.id);
    expect(ride.step(world, sampler, null, 0.016, 0.016)).toBe(true);
    const front = ride.getCameraPose()!;
    expect(front).not.toBeNull();
    for (const v of [...front.pos, ...front.lookAt, ...front.up]) {
      expect(Number.isFinite(v)).toBe(true);
    }
    const fwd = [front.lookAt[0] - front.pos[0], front.lookAt[1] - front.pos[1], front.lookAt[2] - front.pos[2]];
    const flen = Math.hypot(fwd[0], fwd[1], fwd[2]);
    const dot = (fwd[0] * front.up[0] + fwd[1] * front.up[1] + fwd[2] * front.up[2]) / flen;
    expect(Math.abs(dot)).toBeLessThan(1e-5);

    // Heading snaps to 90° turn slowly via low-pass filter instead of jumping instantaneously
    sample.hx = 0;
    sample.hz = 1;
    ride.step(world, sampler, null, 0.05, 0.05);
    const mid = ride.getCameraPose()!;
    expect(mid.lookAt[0] - mid.pos[0]).toBeGreaterThan(0.5);
    expect(mid.lookAt[2] - mid.pos[2]).toBeGreaterThan(0.2);

    // Chase seat sits behind vehicle and stays safely above ground level
    ride.toggleSeatMode();
    expect(ride.seatMode).toBe('chase');
    sample.y = 0;
    ride.step(world, sampler, null, 0.05, 0.05);
    const chase = ride.getCameraPose()!;
    expect(chase.pos[1]).toBeGreaterThan(0.2);
    expect(ride.getTelemetry()?.seatMode).toBe('chase');
  });

  it('returns false gracefully when the line is deleted', () => {
    const { world, railLine } = makeWorldWithLines();
    const ride = new TransitCityRide(railLine.id);
    expect(ride.step(world, null, null, 0.016, 0.016)).toBe(true);
    world.transitLines = world.transitLines.filter((l) => l.id !== railLine.id);
    expect(ride.step(world, null, null, 0.016, 0.016)).toBe(false);
  });
});
