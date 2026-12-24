/**
 * Ride (U8): City Hall's "Ride" follows a transit line. The camera takes the line's own sim vehicle, else the one the
 * renderer draws from the timetable, else it moves along the route by itself. It never reads the wall clock, so it
 * holds still while the game is paused, and it glides (never jumps) when one source hands over to another.
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { FollowCamController, groundPointUnder } from '../render/followCam.ts';
import { advanceAlongPath, isUndergroundOnlyLine } from '../render/lineRide.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { SUBWAY_DEPTH_Y, metroRunFor, undergroundTrainPose } from '../render/undergroundRenderer.ts';
import { ELEV_UNIT, PX_PER_UNIT_Y } from '../render3d/coords3d.ts';
import { AerialCabins3D } from '../render3d/dynamic/aerialCabins3d.ts';
import { BulletTrains3D } from '../render3d/dynamic/bulletTrains3d.ts';
import { TransitManager } from '../render3d/dynamic/transit.ts';
import type { ArchetypeId, DynamicEmitter } from '../render3d/dynamic/types.ts';
import { cameraLookTarget } from '../render3d/isoCamera.ts';
import { WorldState } from '../sim/engine.ts';
import type { AerialTransitLine, CameraState, Coord, TransitLine, UnitAgent } from '../types.ts';
import { ModalsController } from '../ui/modals.ts';
import { resetTile } from './helpers/render3dProbe.ts';

const { readFileSync } = (await import('node:fs' as string)) as { readFileSync(path: URL, encoding: string): string };

const FRAME = 1 / 60;

function flatWorld(): WorldState {
  const w = new WorldState();
  for (const row of w.tiles) for (const t of row) resetTile(t);
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  w.aerialLines = [];
  return w;
}

function meshFor(w: WorldState): TerrainMeshCache {
  w.markAllRenderDirty();
  const m = new TerrainMeshCache();
  m.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
  return m;
}

const row = (x0: number, x1: number, y: number): Coord[] => {
  const out: Coord[] = [];
  for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};

const busLine = (over: Partial<TransitLine> = {}): TransitLine => ({
  id: 'bus-a',
  civId: 1,
  from: { x: 60, y: 45 },
  to: { x: 90, y: 45 },
  mode: 'bus',
  riders: 20,
  fleetSize: 1,
  path: row(60, 90, 45),
  ...over,
});

function busWorld(over: Partial<TransitLine> = {}): WorldState {
  const w = flatWorld();
  for (let x = 60; x <= 90; x++) w.tiles[45][x].structure = 'road';
  w.transitLines = [busLine(over)];
  return w;
}

const busUnit = (over: Partial<UnitAgent> = {}): UnitAgent =>
  ({
    id: 901,
    civId: 1,
    role: 'bus',
    hp: 90,
    maxHp: 90,
    x: 70.5,
    y: 45.5,
    tx: 71.5,
    ty: 45.5,
    homeX: 60,
    homeY: 45,
    lineId: 'bus-a',
    state: 'move',
    animPhase: 0,
    era: 3,
    ...over,
  }) as UnitAgent;

/** A renderer stand-in: draws the transit layer looking at (lookX, lookZ), and keeps what it drew. */
class Drawn {
  public readonly tm = new TransitManager();
  public cars: Array<{ id: ArchetypeId; x: number; y: number; z: number }> = [];
  private readonly emitter: DynamicEmitter = {
    emitVehicle: (id, x, y, z) => {
      this.cars.push({ id, x, y, z });
    },
    emitWake: () => {},
    emitTrailFromPoints: () => {},
    emitLight: () => {},
  };
  public constructor(
    private readonly w: WorldState,
    private readonly mesh: TerrainMeshCache
  ) {}
  public frame(timeSec: number, lookX = 75, lookZ = 45, cullR = 40): void {
    this.cars = [];
    this.tm.update(this.w, this.mesh, FRAME, timeSec, 0, lookX, lookZ, cullR, this.emitter);
  }
}

const camOn = (): CameraState => ({ x: 0, y: 0, zoom: 1.4, rotation: 0 });
/** Lands the camera on the ride at once (one very long step), without moving the ride along. */
const settle = (fc: FollowCamController, cam: CameraState, w: WorldState): void => {
  expect(fc.updateCamera(cam, w, 10, 0)).toBe(true);
};

describe('advanceAlongPath', () => {
  const path = row(10, 20, 5);
  it('runs out and back along a line, by distance', () => {
    expect(advanceAlongPath(path, 0, false)).toEqual({ x: 10, y: 5 });
    expect(advanceAlongPath(path, 2.5, false)).toEqual({ x: 12.5, y: 5 });
    expect(advanceAlongPath(path, 10, false)).toEqual({ x: 20, y: 5 });
    expect(advanceAlongPath(path, 13, false)).toEqual({ x: 17, y: 5 });
    expect(advanceAlongPath(path, 20, false)).toEqual({ x: 10, y: 5 });
    expect(advanceAlongPath(path, 21, false)).toEqual({ x: 11, y: 5 });
  });

  it('goes round and round on a loop without a jump at the seam', () => {
    const loop: Coord[] = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 3 },
      { x: 0, y: 3 },
    ];
    let last = advanceAlongPath(loop, 0, true);
    for (let s = 0.05; s < 45; s += 0.05) {
      const p = advanceAlongPath(loop, s, true);
      expect(Math.hypot(p.x - last.x, p.y - last.y)).toBeLessThan(0.051);
      last = p;
    }
    expect(advanceAlongPath(loop, 14, true)).toEqual({ x: 0, y: 0 });
  });

  it('copes with an empty or one-tile path', () => {
    expect(advanceAlongPath([{ x: 3, y: 4 }], 7, false)).toEqual({ x: 3, y: 4 });
    expect(advanceAlongPath([], 7, true)).toEqual({ x: 0, y: 0 });
  });
});

describe('Ride: where the camera looks', () => {
  it("follows the line's own unit", () => {
    const w = busWorld({ fleetSize: 3 });
    w.units = [busUnit({ id: 900, lineId: 'bus-other', x: 20, y: 20 }), busUnit()];
    const fc = new FollowCamController();
    fc.setLineSampler(() => ({ x: 61, y: 0, z: 45.5, hx: 1, hz: 0 }));
    expect(fc.followLine(w, 'bus-a')).toBe('unit');
    const cam = camOn();
    settle(fc, cam, w);
    expect(cameraLookTarget(cam).x).toBeCloseTo(70.5, 3);
    w.units[1].x = 70.6;
    for (let i = 0; i < 120; i++) fc.updateCamera(cam, w, FRAME, FRAME);
    expect(cameraLookTarget(cam).x).toBeCloseTo(70.6, 3);
    expect(cameraLookTarget(cam).z).toBeCloseTo(45.5, 3);
  });

  it('else follows the drawn vehicle', () => {
    const w = busWorld();
    const drawn = new Drawn(w, meshFor(w));
    const fc = new FollowCamController();
    fc.setLineSampler((id, idx) => drawn.tm.lineVehiclePose(id, idx));
    drawn.frame(3);
    expect(fc.followLine(w, 'bus-a')).toBe('timetable');
    const cam = camOn();
    settle(fc, cam, w);
    for (let t = 3; t < 40; t += FRAME) {
      drawn.frame(t);
      fc.updateCamera(cam, w, FRAME, FRAME);
    }
    const bus = drawn.cars.find((c) => c.id === 'bus')!;
    const look = cameraLookTarget(cam);
    const [gx, gz] = groundPointUnder(bus.x, bus.y, bus.z, 0); // where it is on screen
    // The lane offset (0.16 tile) and the camera's easing are the only differences
    expect(Math.hypot(look.x - gx, look.z - gz)).toBeLessThan(0.45);
  });

  it('knows where the drawn vehicle is even when it is too far away to be drawn', () => {
    const w = busWorld();
    const drawn = new Drawn(w, meshFor(w));
    drawn.frame(12, 75, 45, 40);
    expect(drawn.cars.length).toBeGreaterThan(0);
    const near = { ...drawn.tm.lineVehiclePose('bus-a', 0)! };
    expect(Math.hypot(near.x - drawn.cars[0].x, near.z - drawn.cars[0].z)).toBeLessThan(0.4);
    expect(near.y).toBeCloseTo(drawn.cars[0].y, 1);
    drawn.frame(12, 220, 220, 10);
    expect(drawn.cars).toHaveLength(0);
    expect(drawn.tm.lineVehiclePose('bus-a', 0)).toEqual(near);
    expect(drawn.tm.lineVehiclePose('bus-a', 1)).toBeNull();
    expect(drawn.tm.lineVehiclePose('nope', 0)).toBeNull();
  });

  it('reuses one pose object, so riding makes no garbage in the renderer', () => {
    const w = busWorld();
    const drawn = new Drawn(w, meshFor(w));
    drawn.frame(1);
    const a = drawn.tm.lineVehiclePose('bus-a', 0);
    drawn.frame(2);
    expect(drawn.tm.lineVehiclePose('bus-a', 0)).toBe(a);
  });

  it('finds a vehicle that serves the line without carrying its id', () => {
    // The renderer counts it as the line's vehicle and draws no timetable one beside it.
    const w = busWorld();
    w.units = [busUnit({ lineId: undefined })];
    const drawn = new Drawn(w, meshFor(w));
    drawn.frame(5);
    expect(drawn.cars).toHaveLength(1);
    const p = drawn.tm.lineVehiclePose('bus-a', 0)!;
    expect(p.x).toBeCloseTo(70.5, 6);
    expect(p.z).toBeCloseTo(45.5, 6);
  });

  it('an undrawn line holds still while paused', () => {
    const w = busWorld();
    const fc = new FollowCamController(); // no renderer: nothing is drawn
    expect(fc.followLine(w, 'bus-a')).toBe('path');
    const cam = camOn();
    settle(fc, cam, w);
    for (let i = 0; i < 300; i++) fc.updateCamera(cam, w, FRAME, FRAME);
    for (let i = 0; i < 240; i++) fc.updateCamera(cam, w, FRAME, 0); // paused: the camera catches up with the spot
    const before = cameraLookTarget(cam).x;
    expect(before).toBeGreaterThan(61);
    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.now() + 60_000); // a minute of real time passes
      for (let i = 0; i < 240; i++) fc.updateCamera(cam, w, FRAME, 0);
    } finally {
      vi.useRealTimers();
    }
    expect(cameraLookTarget(cam).x).toBeCloseTo(before, 6);
    // Unpaused, it carries on from there
    for (let i = 0; i < 60; i++) fc.updateCamera(cam, w, FRAME, FRAME);
    expect(cameraLookTarget(cam).x).toBeGreaterThan(before + 0.1);
  });

  it('no part of the follow camera reads the wall clock', () => {
    for (const f of ['../render/followCam.ts', '../render/lineRide.ts']) {
      const src = readFileSync(new URL(f, import.meta.url), 'utf8');
      expect(src, f).not.toMatch(/Date\.now|performance\.now|new Date/);
    }
  });

  it('no frame-to-frame jump over one tile at 1x', () => {
    const w = busWorld();
    const drawn = new Drawn(w, meshFor(w));
    const fc = new FollowCamController();
    let show = true;
    fc.setLineSampler((id, idx) => (show ? drawn.tm.lineVehiclePose(id, idx) : null));
    drawn.frame(0);
    fc.followLine(w, 'bus-a');
    const cam = camOn();
    settle(fc, cam, w);
    let last = cameraLookTarget(cam).clone();
    let biggest = 0;
    let t = 0;
    const sources = new Set<string>();
    const run = (seconds: number, speed = 1): void => {
      for (let i = 0; i < seconds * 60; i++) {
        t += FRAME * speed;
        for (const u of w.units) u.x += FRAME * speed;
        drawn.frame(t, last.x, last.z);
        fc.updateCamera(cam, w, FRAME, FRAME * speed);
        sources.add(fc.rideSource);
        const now = cameraLookTarget(cam);
        biggest = Math.max(biggest, now.distanceTo(last));
        last = now.clone();
      }
    };
    run(95); // out, round the terminus and back on the timetable
    w.units = [busUnit({ x: 62.5 })]; // a sim bus takes over at the far end of the line
    run(4);
    w.units[0].hp = 0; // and retires
    w.units = [];
    run(6);
    show = false; // the X-Ray view: the surface vehicle is not drawn
    run(6);
    run(2, 0); // paused
    show = true;
    run(6);
    w.transitLines = [busLine({ fleetSize: 4 })]; // more buses: the timetable is rebuilt
    w.transitLinesVersion++;
    run(6);
    expect(sources).toEqual(new Set(['timetable', 'unit', 'path']));
    expect(biggest).toBeLessThan(1);
    expect(biggest).toBeGreaterThan(0.005);
  });

  it('a second vehicle turning up does not steal the camera', () => {
    const w = busWorld();
    w.units = [busUnit()];
    const fc = new FollowCamController();
    fc.followLine(w, 'bus-a');
    const cam = camOn();
    settle(fc, cam, w);
    w.units.unshift(busUnit({ id: 800, x: 85.5 }));
    for (let i = 0; i < 60; i++) fc.updateCamera(cam, w, FRAME, FRAME);
    expect(cameraLookTarget(cam).x).toBeCloseTo(70.5, 3);
  });

  it('a line with no route cannot be ridden, and the camera stays on what it was following', () => {
    const w = busWorld();
    w.units = [busUnit({ lineId: undefined })];
    w.transitLines.push(busLine({ id: 'broken', path: [{ x: 10, y: 10 }, { x: 40, y: 40 }], from: { x: 10, y: 10 }, to: { x: 40, y: 40 } }));
    const fc = new FollowCamController();
    fc.followUnit(901);
    expect(fc.followLine(w, 'broken')).toBe('none');
    expect(fc.followLine(w, 'missing')).toBe('none');
    expect(fc.target).toEqual({ kind: 'unit', unitId: 901 });
  });

  it('ends the ride, with a reason, when the line is deleted', () => {
    const w = busWorld();
    const fc = new FollowCamController();
    fc.followLine(w, 'bus-a');
    const cam = camOn();
    settle(fc, cam, w);
    expect(fc.takeEndNotice()).toBeNull();
    w.transitLines = [];
    expect(fc.updateCamera(cam, w, FRAME, FRAME)).toBe(false);
    expect(fc.isActive).toBe(false);
    expect(fc.takeEndNotice()).toMatch(/line .*removed/i);
    expect(fc.takeEndNotice()).toBeNull();
  });

  it("Next leaves the line for your other vehicles, starting after the one you were riding", () => {
    const w = busWorld();
    w.units = [busUnit({ id: 5 }), busUnit({ id: 6, lineId: undefined }), busUnit({ id: 7, lineId: undefined })];
    w.transitLines[0].id = 'bus-a';
    w.units[1].lineId = 'bus-a';
    w.units[0].lineId = undefined;
    const fc = new FollowCamController();
    expect(fc.followLine(w, 'bus-a')).toBe('unit');
    fc.cycleTarget(w, 1);
    expect(fc.target).toEqual({ kind: 'unit', unitId: 7 });
  });
});

describe('Ride: metro lines', () => {
  function metroWorld(withPortal = false): WorldState {
    const w = flatWorld();
    for (let x = 60; x <= 80; x++) {
      const t = w.tiles[50][x];
      t.subwayTunnel = true;
      if (x === 60 || x === 70 || x === 80) t.hasSubwayStation = true;
    }
    if (withPortal) w.tiles[50][66].structure = 'transit_portal';
    w.transitLines = [
      { id: 'metro-a', name: 'M1 Harbor Line', civId: 1, from: { x: 60, y: 50 }, to: { x: 80, y: 50 }, mode: 'metro', riders: 40, fleetSize: 2, path: row(60, 80, 50) },
    ];
    return w;
  }

  it('an underground line says so and offers X-Ray', () => {
    const w = metroWorld();
    expect(isUndergroundOnlyLine(w.transitLines[0], w.tiles)).toBe(true);
    const drawn = new Drawn(w, meshFor(w));
    drawn.frame(4, 70, 50);
    expect(drawn.tm.lineVehiclePose('metro-a', 0)).toBeNull();
    const fc = new FollowCamController();
    fc.setLineSampler((id, idx) => drawn.tm.lineVehiclePose(id, idx));
    expect(fc.followLine(w, 'metro-a')).toBe('path');
    const above = fc.describeCommuteDiary(w);
    expect(above.title).toContain('M1 Harbor Line');
    expect(above.html).toMatch(/runs underground/);
    expect(above.html).toMatch(/X-Ray/);
    expect(fc.xrayOffer(w, false)).toBe('enter');
    // Already looking underground: nothing to explain, and the button goes back up
    expect(fc.describeCommuteDiary(w, true).html).not.toMatch(/can't be seen/);
    expect(fc.xrayOffer(w, true)).toBe('leave');
  });

  it('a surface line offers no X-Ray, but offers the way back up from it', () => {
    const w = busWorld();
    const fc = new FollowCamController();
    fc.followLine(w, 'bus-a');
    expect(fc.xrayOffer(w, false)).toBeNull();
    expect(fc.describeCommuteDiary(w).html).not.toMatch(/underground/);
    expect(fc.xrayOffer(w, true)).toBe('leave');
    expect(fc.describeCommuteDiary(w, true).html).toMatch(/looking underground/);
    fc.followUnit(1);
    expect(fc.xrayOffer(w, false)).toBeNull();
  });

  it('a metro line that comes up through a portal still offers X-Ray for its tunnels', () => {
    const w = metroWorld(true);
    expect(isUndergroundOnlyLine(w.transitLines[0], w.tiles)).toBe(false);
    const fc = new FollowCamController();
    fc.followLine(w, 'metro-a');
    expect(fc.xrayOffer(w, false)).toBe('enter');
    expect(fc.describeCommuteDiary(w).html).toMatch(/[Pp]art of this line/);
  });

  it('X-Ray rides the train it draws: smooth, on the tunnel, and still when the clock is', () => {
    const w = metroWorld();
    const run = metroRunFor(w.transitLines[0], w.tiles, w.transitLinesVersion)!;
    const p0 = { ...undergroundTrainPose(w, 'metro-a', 0, 0, true)! };
    let last = p0;
    for (let t = 0; t < run.profile.cycle + 5; t += FRAME) {
      const p = { ...undergroundTrainPose(w, 'metro-a', 0, t, true)! };
      expect(p.z).toBeCloseTo(50.5, 6);
      expect(p.x).toBeGreaterThan(60.4);
      expect(p.x).toBeLessThan(80.6);
      expect(Math.hypot(p.x - last.x, p.z - last.z)).toBeLessThan(0.05);
      last = p;
    }
    expect({ ...undergroundTrainPose(w, 'metro-a', 0, 9, true)! }).toEqual({ ...undergroundTrainPose(w, 'metro-a', 0, 9, true)! });
    // Drawn SUBWAY_DEPTH_Y pixels below the ground, which is where the camera has to look
    expect(p0.y).toBeCloseTo(ELEV_UNIT - SUBWAY_DEPTH_Y / PX_PER_UNIT_Y, 6);
    expect(undergroundTrainPose(w, 'metro-a', 0, 0, false)!.y).toBeCloseTo(ELEV_UNIT, 6);
    expect(undergroundTrainPose(w, 'metro-a', 5, 0, true)).toBeNull();
    expect(undergroundTrainPose(w, 'bus-a', 0, 0, true)).toBeNull();
  });
});

describe('Ride: bullet trains and aerial lines', () => {
  const quiet: DynamicEmitter = { emitVehicle: () => {}, emitWake: () => {}, emitTrailFromPoints: () => {}, emitLight: () => {} };

  it('a bullet train is followed by its lead car, drawn or not, without a jump at the terminus', () => {
    const w = flatWorld();
    for (let x = 60; x <= 84; x++) w.tiles[45][x].elevatedDeck = { kind: 'hsr' } as never;
    w.transitLines = [
      { id: 'hsr-a', civId: 1, from: { x: 60, y: 45 }, to: { x: 84, y: 45 }, mode: 'hsr', riders: 90, fleetSize: 1, path: row(60, 84, 45) },
    ];
    const trains = new BulletTrains3D(new THREE.Group());
    expect(trains.trainPose('hsr-a', 0)).toBeNull();
    let last: { x: number; z: number } | null = null;
    let moved = 0;
    for (let t = 0; t < 60; t += FRAME) {
      trains.update(w, t, 220, 220, 10, quiet); // far away: culled
      const p = trains.trainPose('hsr-a', 0)!;
      if (last) {
        const d = Math.hypot(p.x - last.x, p.z - last.z);
        expect(d).toBeLessThan(0.06);
        moved += d;
      }
      last = { x: p.x, z: p.z };
    }
    expect(moved).toBeGreaterThan(20);
    expect(trains.trainPose('hsr-a', 1)).toBeNull();
    trains.dispose();
  });

  it('a bullet train line puts no bus on the viaduct: its own cars are the only ones drawn', () => {
    const w = flatWorld();
    for (let x = 60; x <= 84; x++) w.tiles[45][x].elevatedDeck = { kind: 'hsr' } as never;
    w.transitLines = [
      { id: 'hsr-a', civId: 1, from: { x: 60, y: 45 }, to: { x: 84, y: 45 }, mode: 'hsr', riders: 90, fleetSize: 1, path: row(60, 84, 45) },
    ];
    const drawn = new Drawn(w, meshFor(w));
    for (let t = 0; t < 2; t += FRAME) drawn.frame(t);
    expect(drawn.cars.map((c) => c.id)).toEqual([]);
    expect(drawn.tm.lineVehiclePose('hsr-a', 0)).toBeNull();
  });

  const aerial = (kind: AerialTransitLine['kind']): AerialTransitLine => ({
    id: `aerial-${kind}`,
    ownerCivId: 1,
    kind,
    name: 'Skyline',
    from: { x: 60, y: 60 },
    to: { x: 76, y: 60 },
    pylons: [],
    cabins: 4,
  });

  it('gondolas, cable cars and funiculars are followed the same way', () => {
    for (const kind of ['gondola', 'cable_car', 'funicular'] as const) {
      const w = flatWorld();
      w.aerialLines = [aerial(kind)];
      const cabins = new AerialCabins3D(new THREE.Group());
      const fc = new FollowCamController();
      fc.setLineSampler((id, idx) => cabins.cabinPose(id, idx));
      cabins.update(w, 0, 68, 60, 40);
      expect(fc.followLine(w, `aerial-${kind}`), kind).toBe('timetable');
      const cam = camOn();
      settle(fc, cam, w);
      expect(fc.describeCommuteDiary(w).title).toContain('Skyline');
      let last = cameraLookTarget(cam).clone();
      let total = 0;
      for (let t = FRAME; t < 240; t += FRAME) {
        cabins.update(w, t, 220, 220, 5); // off screen: still known
        fc.updateCamera(cam, w, FRAME, FRAME);
        const now = cameraLookTarget(cam);
        expect(now.distanceTo(last), kind).toBeLessThan(0.1);
        total += now.distanceTo(last);
        last = now.clone();
      }
      expect(total, kind).toBeGreaterThan(8);
      cabins.dispose();
    }
  });

  it('an aerial line without power has nothing to ride, and says why', () => {
    const w = flatWorld();
    w.aerialLines = [aerial('gondola')];
    w.tiles[60][60].powered = false;
    const fc = new FollowCamController();
    expect(fc.followLine(w, 'aerial-gondola')).toBe('none');
    expect(fc.whyNoRide(w, 'aerial-gondola')).toMatch(/power/);
    w.tiles[60][60].powered = true;
    w.tiles[60][76].buildProgress = 20;
    expect(fc.whyNoRide(w, 'aerial-gondola')).toMatch(/being built/);
  });
});

// ------------------------------------------------------------------ City Hall

class FakeEl {
  innerHTML = '';
  textContent = '';
  value = '';
  className = '';
  checked = false;
  disabled = false;
  hidden = false;
  open = false;
  dataset: Record<string, string> = {};
  style = { setProperty: () => {} } as Record<string, unknown>;
  classList = { contains: () => false, toggle: () => {}, add: () => {}, remove: () => {} };
  listeners: Record<string, ((e: unknown) => void)[]> = {};
  addEventListener(type: string, fn: (e: unknown) => void): void {
    (this.listeners[type] ??= []).push(fn);
  }
  private readonly attrs = new Set<string>();
  setAttribute(name: string): void {
    this.attrs.add(name);
  }
  getAttribute(): null {
    return null;
  }
  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
  getAnimations(): never[] {
    return [];
  }
  appendChild<T>(child: T): T {
    return child;
  }
  insertBefore<T>(child: T): T {
    return child;
  }
  querySelector(): null {
    return null;
  }
  querySelectorAll(): never[] {
    return [];
  }
  closest(): null {
    return null;
  }
  showModal(): void {
    this.open = true;
  }
  close(): void {
    this.open = false;
  }
}

describe('Ride: City Hall', () => {
  function cityHall(
    w: WorldState,
    onRideLine: (id: string) => boolean,
    run: (ui: { html: string; press: (kind: 'transit' | 'aerial', op: string, lineId: string) => void; dialog: FakeEl }) => void
  ): void {
    const els = new Map<string, FakeEl>();
    const get = (id: string) => els.get(id) ?? els.set(id, new FakeEl()).get(id)!;
    vi.stubGlobal('document', {
      getElementById: get,
      createElement: () => new FakeEl(),
      querySelector: () => null,
      querySelectorAll: () => [],
    });
    vi.stubGlobal('HTMLDialogElement', FakeEl);
    vi.stubGlobal('window', { CSS: { supports: () => false } });
    try {
      const modals = new ModalsController({
        getState: () => w,
        replaceState: () => {},
        focusTile: () => {},
        onStateMutated: () => {},
        saveToLocalStorage: () => {},
        loadFromLocalStorage: () => true,
        onRideLine,
      });
      modals.openCityHall();
      const body = get('city-transit-manager-body');
      run({
        html: body.innerHTML,
        dialog: get('city-dialog'),
        press: (kind, op, lineId) => {
          const target = {
            closest: (sel: string) =>
              sel.includes(`data-${kind}-op`) ? { dataset: { [`${kind}Op`]: op, lineId } } : null,
          };
          for (const fn of body.listeners.click ?? []) fn({ target });
        },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  }

  function cityWithLines(): WorldState {
    const w = busWorld();
    const civId = w.getChosenCiv().id;
    w.transitLines = [
      busLine({ civId }),
      busLine({ id: 'ferry-a', civId, mode: 'ferry' }),
      busLine({ id: 'metro-a', civId, mode: 'metro' }),
      busLine({ id: 'broken', civId, path: undefined }),
    ];
    w.aerialLines = [
      { id: 'aerial-1', ownerCivId: civId, kind: 'gondola', name: 'Skyline', from: { x: 60, y: 60 }, to: { x: 76, y: 60 }, pylons: [], cabins: 4 },
    ];
    return w;
  }

  it('every line card has Ride', () => {
    const w = cityWithLines();
    cityHall(w, () => true, ({ html }) => {
      for (const l of w.transitLines) expect(html, l.id).toMatch(new RegExp(`data-transit-op="ride" data-line-id="${l.id}"`));
      expect(html).toMatch(/data-aerial-op="ride" data-line-id="aerial-1"/);
      expect(html.match(/data-(transit|aerial)-op="ride"/g)).toHaveLength(5);
      // A line nothing runs on keeps the button, switched off with the reason on it
      const broken = html.slice(html.indexOf('data-transit-op="ride" data-line-id="broken"')).split('>')[0];
      expect(broken).toContain('disabled');
      expect(broken).toMatch(/title="[^"]*no connected/);
      const ok = html.slice(html.indexOf('data-transit-op="ride" data-line-id="bus-a"')).split('>')[0];
      expect(ok).not.toContain('disabled');
    });
  });

  it('Ride closes City Hall, but only when there is something to ride', () => {
    const w = cityWithLines();
    const asked: string[] = [];
    let ok = false;
    cityHall(
      w,
      (id) => {
        asked.push(id);
        return ok;
      },
      ({ press, dialog }) => {
        expect(dialog.open).toBe(true);
        press('transit', 'ride', 'bus-a');
        expect(dialog.open).toBe(true);
        ok = true;
        press('transit', 'ride', 'bus-a');
        expect(dialog.open).toBe(false);
        dialog.open = true;
        press('aerial', 'ride', 'aerial-1');
        expect(dialog.open).toBe(false);
        expect(asked).toEqual(['bus-a', 'bus-a', 'aerial-1']);
      }
    );
  });
});
