/**
 * The wiring main.ts gives the follow camera and City Hall's Ride (render/followWiring.ts): a followed vehicle is
 * aimed at where it is DRAWN (under a viaduct it stays on the ground), a ride samples the drawn vehicle, the ride clock
 * holds while the game is paused, and a Jump button lets go of the camera instead of being pulled straight back.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { groundPointUnder } from '../render/followCam.ts';
import { advanceVehicleClock, createFollowCam, cutToTile, rideClockDelta, type FollowHost } from '../render/followWiring.ts';
import { centerCameraOnTile } from '../render/isoMath.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { undergroundTrainPose } from '../render/undergroundRenderer.ts';
import { HIGHWAY_DECK_H } from '../render3d/coords3d.ts';
import { PedestrianManager } from '../render3d/dynamic/pedestrians.ts';
import { DynamicLayer3D } from '../render3d/dynamic3d.ts';
import { FreightVehicles3D } from '../render3d/dynamic/freightVehicles3d.ts';
import { sampleWorldHeight } from '../render3d/dynamic/paths.ts';
import { TransitManager } from '../render3d/dynamic/transit.ts';
import type { ArchetypeId, DynamicEmitter } from '../render3d/dynamic/types.ts';
import { cameraLookTarget } from '../render3d/isoCamera.ts';
import { WorldState } from '../sim/engine.ts';
import type { CameraState, Coord, Tile, TransitLine, UnitAgent, ViewLayerMode } from '../types.ts';
import { resetTile } from './helpers/render3dProbe.ts';

const { readFileSync } = (await import('node:fs' as string)) as { readFileSync(path: URL, encoding: string): string };

const FRAME = 1 / 60;

function flatWorld(): WorldState {
  const w = new WorldState();
  for (const row of w.tiles)
    for (const t of row) {
      resetTile(t);
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      t.subwayTunnel = false;
      t.roadStyle = undefined;
      t.hasOverpass = false;
    }
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  w.aerialLines = [];
  return w;
}

const row = (x0: number, x1: number, y: number): Coord[] => {
  const out: Coord[] = [];
  for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};

const unit = (role: UnitAgent['role'], over: Partial<UnitAgent> = {}): UnitAgent =>
  ({
    id: 901,
    civId: 1,
    role,
    hp: 90,
    maxHp: 90,
    x: 70.5,
    y: 45.5,
    tx: 72.5,
    ty: 45.5,
    homeX: 60,
    homeY: 45,
    state: 'move',
    animPhase: 0,
    era: 3,
    ...over,
  }) as UnitAgent;

/** A road along y = 45, with an El viaduct running along the same tiles above it. */
function roadUnderViaduct(): WorldState {
  const w = flatWorld();
  for (let x = 60; x <= 90; x++) {
    w.tiles[45][x].structure = 'road';
    w.tiles[45][x].elevatedDeck = { kind: 'el_rail' };
  }
  return w;
}

/**
 * The real unit layers, run headless: each draws into `emitter`, which remembers where. The follow camera's two
 * questions go to a real DynamicLayer3D, as Renderer3D passes them on.
 */
class Drawn {
  public readonly tm = new TransitManager();
  private readonly freight = new FreightVehicles3D(new THREE.Scene());
  private readonly people = new PedestrianManager();
  private readonly layer = new DynamicLayer3D(new THREE.Scene());
  public cars: Array<{ id: ArchetypeId; x: number; y: number; z: number }> = [];
  public clock = 1;
  public view: ViewLayerMode = 'surface';
  private readonly emitter: DynamicEmitter = {
    emitVehicle: (id, x, y, z) => {
      this.cars.push({ id, x, y, z });
    },
    emitWake: () => {},
    emitTrailFromPoints: () => {},
    emitLight: () => {},
    // Freight trucks are instanced: their contact shadow says where one stands
    emitContactShadow: (x, y, z) => {
      this.shadows.push({ x, y: y - 0.009, z });
    },
  };
  private shadows: Array<{ x: number; y: number; z: number }> = [];
  public constructor(public readonly w: WorldState) {
    w.markAllRenderDirty();
    getTerrainMeshCache().invalidate();
    getTerrainMeshCache().rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
  }
  public frame(timeSec = this.clock): void {
    this.cars = [];
    this.layer.update(this.w, FRAME, timeSec, 0, new THREE.Vector3(75, 0, 45), 60); // builds its line splines
    getTerrainMeshCache().rebuildIfNeeded(this.w.tiles, this.w.renderDirtyVersion); // as Renderer3D does
    this.tm.update(this.w, getTerrainMeshCache(), FRAME, timeSec, 0, 75, 45, 60, this.emitter);
  }
  public readonly host: FollowHost = {
    state: () => this.w,
    viewLayer: () => this.view,
    renderer: () => ({
      lineVehiclePose: (id: string, idx: number) => this.tm.lineVehiclePose(id, idx),
      unitDrawnHeight: (tiles: Tile[][], u: UnitAgent) => this.layer.unitDrawnHeight(tiles, u),
    }),
    vehicleClock: () => this.clock,
  };

  /** The height unit `u` is drawn at by whichever real layer draws it. */
  public drawnY(u: UnitAgent): number {
    this.w.units = [u];
    this.cars = [];
    this.shadows = [];
    const mesh = getTerrainMeshCache();
    if (u.role === 'freight_truck') this.freight.update(this.w, 75, 45, 60, mesh, this.emitter);
    else if (u.role === 'villager') this.people.update(this.w, mesh, FRAME, 1, 0, 75, 45, 60, this.emitter);
    else this.frame();
    const mine = (u.role === 'freight_truck' ? this.shadows : this.cars).filter((c) => Math.hypot(c.x - u.x, c.z - u.y) < 0.35);
    expect(mine.length, `${u.role} was not drawn`).toBeGreaterThan(0);
    return Math.min(...mine.map((c) => c.y));
  }
}

/** The camera aims a little above the drawn wheels, never a deck's height above them. */
function expectAimedAt(drawn: Drawn, u: UnitAgent): number {
  const y = drawn.drawnY(u);
  const aim = createFollowCam(drawn.host).unitHeight(u);
  expect(aim - y, `${u.role}: aimed ${aim.toFixed(3)}, drawn ${y.toFixed(3)}`).toBeGreaterThan(-0.02);
  expect(aim - y, `${u.role}: aimed ${aim.toFixed(3)}, drawn ${y.toFixed(3)}`).toBeLessThan(0.15);
  return y;
}

describe('the follow height is where the vehicle is drawn', () => {
  it('a bus on a road under an El viaduct stays on the road', () => {
    const drawn = new Drawn(roadUnderViaduct());
    const y = expectAimedAt(drawn, unit('bus'));
    expect(y).toBeLessThan(drawn.drawnY(unit('train')) - 0.4); // and the deck above it is where a train would be
  });

  it('so do a police car, a tram, a freight truck and a pedestrian', () => {
    const drawn = new Drawn(roadUnderViaduct());
    for (const role of ['police_car', 'tram', 'freight_truck', 'villager'] as const) expectAimedAt(drawn, unit(role));
  });

  it('a free-roaming train that ran in under the viaduct stays on the ground track', () => {
    const w = flatWorld();
    for (let x = 60; x <= 90; x++) {
      w.tiles[45][x].structure = 'rail_track';
      w.tiles[45][x].elevatedDeck = { kind: 'el_rail' };
    }
    const drawn = new Drawn(w);
    const under = [68, 69, 70, 71].map((x) => 45 * w.tiles.length + x);
    const low = expectAimedAt(drawn, unit('train', { railUnder: under }));
    const high = expectAimedAt(drawn, unit('train', { id: 902 }));
    expect(high - low).toBeGreaterThan(0.4);
  });

  it('a line train that runs under a viaduct stays on the ground track', () => {
    const w = flatWorld();
    for (let x = 60; x <= 90; x++) w.tiles[45][x].structure = 'rail_track';
    // A viaduct over part of the line, with no ramp up to it: the train passes under it
    for (let x = 68; x <= 73; x++) w.tiles[45][x].elevatedDeck = { kind: 'el_rail' };
    const line: TransitLine = {
      id: 'rail-a',
      civId: 1,
      from: { x: 60, y: 45 },
      to: { x: 90, y: 45 },
      mode: 'rail',
      riders: 5,
      fleetSize: 1,
      path: row(60, 90, 45),
    };
    w.transitLines = [line];
    const drawn = new Drawn(w);
    expectAimedAt(drawn, unit('train', { lineId: 'rail-a' }));
    expect(createFollowCam(drawn.host).unitHeight(unit('train', { lineId: 'rail-a' }))).toBeLessThan(HIGHWAY_DECK_H * 0.8);
  });

  it('an expressway deck over open ground still carries its traffic', () => {
    const w = flatWorld();
    for (let x = 60; x <= 90; x++) w.tiles[45][x].elevatedDeck = { kind: 'highway' };
    const drawn = new Drawn(w);
    const up = expectAimedAt(drawn, unit('bus'));
    for (let x = 60; x <= 90; x++) w.tiles[45][x].structure = 'road'; // the deck now crosses over a street
    const down = expectAimedAt(new Drawn(w), unit('bus'));
    expect(up - down).toBeGreaterThan(0.4);
  });

  it('keeps the followed bus in the middle of the view under an El viaduct', () => {
    const drawn = new Drawn(roadUnderViaduct());
    const bus = unit('bus');
    drawn.w.units = [bus];
    const { followCam } = createFollowCam(drawn.host);
    followCam.followUnit(bus.id);
    drawn.frame();
    const cam: CameraState = { x: 0, y: 0, zoom: 1.4, rotation: 0 };
    followCam.updateCamera(cam, drawn.w, 10);
    const [gx, gz] = groundPointUnder(bus.x, drawn.cars[0].y, bus.y, 0); // where it is on screen
    const look = cameraLookTarget(cam);
    expect(Math.hypot(look.x - gx, look.z - gz)).toBeLessThan(0.2); // the deck's height is about 0.7 tiles
  });

  it('click picking and box selection aim with the same height as the follow camera', () => {
    const main =
      readFileSync(new URL('../main.ts', import.meta.url), 'utf8') +
      '\n' +
      readFileSync(new URL('../app/canvasPointerController.ts', import.meta.url), 'utf8').replace(/\bdeps\./g, '') +
      '\n' +
      readFileSync(new URL('../app/cameraAndInspect.ts', import.meta.url), 'utf8');
    expect(main).toContain('unitProjVec.set(u.x, unitDrawHeight(u), u.y)');
    expect(main.match(/unitProjVec\.set\(/g)).toHaveLength(2);
    expect(main.match(/unitProjVec\.set\(u\.x, unitDrawHeight\(u\), u\.y\)/g)).toHaveLength(2);
  });
});

describe('Ride: the wiring', () => {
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
  function lineWorld(over: Partial<TransitLine> = {}): WorldState {
    const w = flatWorld();
    for (let x = 60; x <= 90; x++) w.tiles[45][x].structure = 'road';
    w.transitLines = [busLine(over)];
    return w;
  }

  it('rides the vehicle the renderer draws', () => {
    const drawn = new Drawn(lineWorld());
    drawn.frame(3);
    const { followCam } = createFollowCam(drawn.host);
    expect(followCam.followLine(drawn.w, 'bus-a')).toBe('timetable');
  });

  it('rides the line own unit at the height it is drawn', () => {
    const drawn = new Drawn(roadUnderViaduct());
    drawn.w.transitLines = [busLine()];
    const bus = unit('bus', { lineId: 'bus-a' });
    drawn.w.units = [bus];
    drawn.frame();
    const { followCam } = createFollowCam(drawn.host);
    expect(followCam.followLine(drawn.w, 'bus-a')).toBe('unit');
    const cam: CameraState = { x: 0, y: 0, zoom: 1.4, rotation: 0 };
    followCam.updateCamera(cam, drawn.w, 10, 0);
    const [gx, gz] = groundPointUnder(bus.x, drawn.cars[0].y, bus.y, 0);
    const look = cameraLookTarget(cam);
    expect(Math.hypot(look.x - gx, look.z - gz)).toBeLessThan(0.2);
  });

  it('in X-Ray it rides the train drawn in the tunnel, on the same clock', () => {
    const w = lineWorld({ mode: 'metro' });
    for (let x = 60; x <= 90; x++) w.tiles[45][x].subwayTunnel = true;
    const drawn = new Drawn(w);
    drawn.view = 'underground';
    drawn.clock = 17;
    const { followCam } = createFollowCam(drawn.host);
    followCam.preferDrawn = true;
    expect(followCam.followLine(w, 'bus-a')).toBe('timetable');
    const pose = { ...undergroundTrainPose(w, 'bus-a', 0, 17, true)! };
    const cam: CameraState = { x: 0, y: 0, zoom: 1.4, rotation: 0 };
    followCam.updateCamera(cam, w, 10, 0);
    const [gx, gz] = groundPointUnder(pose.x, pose.y, pose.z, 0, -12);
    const look = cameraLookTarget(cam);
    expect(Math.hypot(look.x - gx, look.z - gz)).toBeLessThan(0.05);
  });

  it('the vehicle clock holds while paused and in Photo Mode', () => {
    expect(advanceVehicleClock(5, 0.1, 0, false)).toBe(5);
    expect(advanceVehicleClock(5, 0.1, 2, true)).toBe(5);
    expect(advanceVehicleClock(5, 0.1, 1, false)).toBeCloseTo(5.1, 9);
    expect(advanceVehicleClock(5, 0.1, 2, false)).toBeCloseTo(5.115, 9);
    expect(advanceVehicleClock(5, 0.1, 4, false)).toBeCloseTo(5.13, 9);
    expect(rideClockDelta(5.1, 5)).toBeCloseTo(0.1, 9);
    expect(rideClockDelta(5, 5)).toBe(0);
    expect(rideClockDelta(3, 5)).toBe(0); // a frozen capture clock set back
    expect(rideClockDelta(65, 5)).toBe(0.2); // or forward
  });

  it('an undrawn ride holds still while paused and moves on when the game runs', () => {
    const w = lineWorld();
    const drawn = new Drawn(w);
    let simSpeed: 0 | 1 = 1;
    const host: FollowHost = { ...drawn.host, renderer: () => null };
    const { followCam, rideDelta } = createFollowCam(host);
    expect(followCam.followLine(w, 'bus-a')).toBe('path');
    const cam: CameraState = { x: 0, y: 0, zoom: 1.4, rotation: 0 };
    const frames = (n: number): void => {
      for (let i = 0; i < n; i++) {
        const dt = rideDelta();
        followCam.updateCamera(cam, w, FRAME, dt);
        drawn.clock = advanceVehicleClock(drawn.clock, FRAME, simSpeed, false);
      }
    };
    frames(300);
    simSpeed = 0;
    frames(240); // the camera catches up with the spot
    const held = cameraLookTarget(cam).x;
    expect(held).toBeGreaterThan(61);
    frames(600);
    expect(cameraLookTarget(cam).x).toBeCloseTo(held, 6);
    simSpeed = 1;
    frames(60);
    expect(cameraLookTarget(cam).x).toBeGreaterThan(held + 0.1);
  });

  it('main.ts uses this wiring', () => {
    const main =
      readFileSync(new URL('../main.ts', import.meta.url), 'utf8') +
      '\n' +
      readFileSync(new URL('../app/canvasPointerController.ts', import.meta.url), 'utf8').replace(/\bdeps\./g, '') +
      '\n' +
      readFileSync(new URL('../app/cameraAndInspect.ts', import.meta.url), 'utf8');
    expect(main).toContain('createFollowCam({');
    expect(main).not.toContain('new FollowCamController');
    expect(main).toContain('const rideDt = rideDelta();');
    expect(main).toContain('followCam.updateCamera(cam, state, dt, rideDt)');
    expect(main).toContain('visualTimeSec = advanceVehicleClock(visualTimeSec, dt, simSpeed, isPhotoMode)');
    expect(main).not.toMatch(/visualTimeSec \+=/);
  });
});

describe('Jump buttons let go of the follow camera', () => {
  it('the view stays where it was sent, and the follow buttons are told', () => {
    const w = flatWorld();
    w.units = [unit('villager', { x: 30.5, y: 30.5 })];
    const drawn = new Drawn(w);
    const { followCam } = createFollowCam(drawn.host);
    followCam.followUnit(901);
    const cam: CameraState = { x: 0, y: 0, zoom: 1.4, rotation: 0 };
    followCam.updateCamera(cam, w, 10);
    let told = 0;
    cutToTile(followCam, cam, 200, 180, () => told++);
    for (let i = 0; i < 120; i++) followCam.updateCamera(cam, w, FRAME);
    const want: CameraState = { ...cam };
    centerCameraOnTile(want, 200, 180);
    expect([cam.x, cam.y]).toEqual([want.x, want.y]);
    expect(followCam.isActive).toBe(false);
    expect(told).toBe(1);
    cutToTile(followCam, cam, 10, 10, () => told++); // nothing was followed: nothing to put right
    expect(told).toBe(1);
  });

  const main =
    readFileSync(new URL('../main.ts', import.meta.url), 'utf8') +
    '\n' +
    readFileSync(new URL('../app/cameraAndInspect.ts', import.meta.url), 'utf8') +
    '\n' +
    readFileSync(new URL('../app/stampSessions.ts', import.meta.url), 'utf8') +
    '\n' +
    readFileSync(new URL('../app/debugBridge.ts', import.meta.url), 'utf8') +
    '\n' +
    readFileSync(new URL('../app/dialogsController.ts', import.meta.url), 'utf8');
  /** The text of the handler that starts on the line holding `anchor`, up to the brace that closes it. */
  const handler = (anchor: string): string => {
    const at = main.indexOf(anchor);
    expect(at, anchor).toBeGreaterThan(-1);
    const from = main.lastIndexOf('\n', at) + 1;
    const indent = /^ */.exec(main.slice(from))![0];
    return main.slice(from, main.indexOf(`\n${indent}}`, at));
  };

  it.each([
    'focusTile: (coord) => {',
    'focusTile: (x: number, y: number, zoom?: number) => {',
    'onFocusTile: (x, y) => {',
    'onAutoBuild: (design) => {',
    'focusLot: (x, y, _jump) => {',
    "getElementById('btn-invasion-jump')",
    "getElementById('btn-focus-capital')",
    "getElementById('civ-selector')",
    "getElementById('chronicle-history-list')",
    "getElementById('citizen-pulse-body')",
    "getElementById('ticker-track')",
    "getElementById('ticker-msg-btn')",
    "getElementById('btn-recenter')",
  ])('%s', (anchor) => {
    const body = handler(anchor);
    expect(body).toContain('jumpCamera(');
    expect(body).not.toContain('centerCameraOnTile(cam');
  });

  it('a flight lets go of it too', () => {
    expect(handler('function flyTo(')).toContain('releaseFollow(followCam, syncFollowCamUI);');
  });
});

describe('a boat under a footbridge', () => {
  it('stays at the height of the canal, not of the sea', () => {
    const w = new WorldState();
    for (const r of w.tiles) for (const t of r) resetTile(t);
    const t = w.tiles[10][10];
    t.elevation = 2;
    t.structure = 'canal';
    const mesh = getTerrainMeshCache();
    const canalY = sampleWorldHeight(mesh, w.tiles, 10.5, 10.5, 'water').y;
    t.structure = 'canal_footbridge';
    expect(sampleWorldHeight(mesh, w.tiles, 10.5, 10.5, 'water').y).toBeCloseTo(canalY, 6);
  });
});
