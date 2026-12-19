/**
 * Spectacle visuals (render3d/dynamic/eventFx.ts, eventFxLogic.ts, boats.ts): the regatta (boats on the shared instanced
 * sail mesh, buoys as event-fx point sprites), the night drone show and synced fireworks, and parade floats crossing
 * plazas. The pure functions are checked against synthetic events; the renderer runs on a small real world with a fake
 * emitter, so none of this needs the sim's spectacle code (sim/spectacles.ts).
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { BOAT_CFG, BoatFleet, REGATTA_FEED_IDLE } from '../render3d/dynamic/boats.ts';
import { DynamicLayer3D } from '../render3d/dynamic3d.ts';
import { EVENT_FX_CFG, EventFx } from '../render3d/dynamic/eventFx.ts';
import {
  DONE_FADE_SEC,
  DRONE_COUNT,
  DRONE_CORE_SIZE,
  DRONE_FORMATIONS,
  DRONE_FORMATION_SEC,
  DRONE_MAX_RANGE,
  DRONE_MIN_CLEARANCE,
  EVENT_STYLE,
  FIREWORK_RISE_SEC,
  FIREWORK_SLOTS,
  REGATTA_FLEET,
  REGATTA_MAX_HEEL,
  REGATTA_MAX_OFFSET,
  burstFor,
  crowdProfile,
  droneAscent,
  droneFormationAt,
  setDroneViewRight,
  droneFormationIndex,
  droneRoofHeight,
  regattaGateOn,
  droneShowStrength,
  findBayFireworkPoint,
  fireworkLevel,
  paradeHeading,
  pickVisibleEvents,
  polylineAt,
  regattaBoatPose,
  regattaFinishProgress,
  regattaLap,
  regattaLoop,
  regattaRaceProgress,
  regattaWinner,
  routePolyline,
  venueGlow,
  type Burst,
  type DronePoint,
  type FxEvent,
  type PolyPose,
  type Polyline,
} from '../render3d/dynamic/eventFxLogic.ts';
import { WATER_Y } from '../render3d/coords3d.ts';
import type { ArchetypeId, DynamicEmitter } from '../render3d/dynamic/types.ts';
import { WorldState } from '../sim/engine.ts';
import { paradeFloatLineId } from '../sim/spectacles.ts';
import type { CityEvent, Coord } from '../types.ts';

// ---- helpers -------------------------------------------------------------------------------------------------------

/** A closed-ish rectangular course on open water: start line at (100,100), three more marks, back to the start. */
const COURSE: Coord[] = [
  { x: 100, y: 100 },
  { x: 112, y: 100 },
  { x: 112, y: 110 },
  { x: 100, y: 108 },
];

const PROGRESS_GRID = Array.from({ length: 101 }, (_, i) => i / 100);

/** Shortest distance from a point to a polyline. */
function distToPolyline(poly: Polyline, x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < poly.n; i++) {
    const ax = poly.x[i - 1];
    const az = poly.z[i - 1];
    const bx = poly.x[i];
    const bz = poly.z[i];
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const u = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(x - (ax + dx * u), z - (az + dz * u)));
  }
  return best;
}

function cityEvent(over: Partial<CityEvent> = {}): CityEvent {
  return {
    id: 11,
    kind: 'regatta',
    civId: 0,
    x: 100,
    y: 100,
    w: 1,
    h: 1,
    venue: 'dock',
    title: 'Harbor regatta',
    startedAtTick: 0,
    phase: 'live',
    phaseTicksLeft: 1,
    phaseTicksTotal: 4,
    phaseProgress: 0.5,
    fill: 0.5,
    attendance: 0,
    issues: [],
    ...over,
  } as CityEvent;
}

interface Emitted {
  id: ArchetypeId;
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
}

function fakeEmitter(): { emitter: DynamicEmitter; got: Emitted[] } {
  const got: Emitted[] = [];
  const emitter = {
    emitVehicle(id: ArchetypeId, x: number, y: number, z: number, dx: number, _dy: number, dz: number) {
      got.push({ id, x, y, z, dx, dz });
    },
    emitWake() {},
    emitTrailFromPoints() {},
    emitLight() {},
  } as unknown as DynamicEmitter;
  return { emitter, got };
}

interface Sprites {
  n: number;
  center: Float32Array;
  param: Float32Array;
  at(i: number): { x: number; y: number; z: number; sx: number; kind: number };
}

/** The point sprites currently in one of the event-fx batches (`dynamic-event-fx-add` / `-alpha`). */
function spritesOf(parent: THREE.Object3D, name: string): Sprites {
  const mesh = parent.children.find((c) => c.name === name) as THREE.Mesh;
  const geo = mesh.geometry as THREE.InstancedBufferGeometry;
  const center = geo.getAttribute('aCenter').array as Float32Array;
  const param = geo.getAttribute('aParam').array as Float32Array;
  return {
    n: geo.instanceCount,
    center,
    param,
    at: (i) => ({ x: center[i * 3], y: center[i * 3 + 1], z: center[i * 3 + 2], sx: param[i * 4], kind: Math.floor(param[i * 4 + 3]) }),
  };
}

const ADD = 'dynamic-event-fx-add';

function makeWorld(): { world: WorldState; mesh: TerrainMeshCache } {
  const world = new WorldState();
  world.markAllRenderDirty();
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  return { world, mesh };
}

// ---- A6.1 regatta rendering -----------------------------------------------------------------------------------------

describe('regatta poses (pure)', () => {
  it('all boats start at course[0] at progress 0 and finish at course[0] at 1', () => {
    const c0 = { x: COURSE[0].x + 0.5, z: COURSE[0].y + 0.5 };
    for (const winner of [0, 3, 7]) {
      for (let b = 0; b < REGATTA_FLEET; b++) {
        const start = regattaBoatPose(COURSE, b, 0, winner);
        const end = regattaBoatPose(COURSE, b, 1, winner);
        // the fleet is spread across a start line (lanes 0.16 apart, widened from 0.06 so the boats no longer overlap)
        expect(Math.hypot(start.x - c0.x, start.z - c0.z)).toBeLessThanOrEqual(REGATTA_MAX_OFFSET + 0.01);
        expect(Math.hypot(end.x - c0.x, end.z - c0.z)).toBeLessThanOrEqual(REGATTA_MAX_OFFSET + 0.01);
      }
    }
  });

  it('the fleet is spread along a start line that the gate spans: no two hulls overlap and the posts stand outside the boats', () => {
    const loop = regattaLoop(COURSE);
    const gate = regattaGateOn(loop, { x: 0, z: 0, ax: 0, az: 0 });
    expect(Math.hypot(gate.ax, gate.az)).toBeCloseTo(1, 6);
    expect(gate.x).toBeCloseTo(COURSE[0].x + 0.5, 6);
    const starts = Array.from({ length: REGATTA_FLEET }, (_, b) => regattaBoatPose(COURSE, b, 0, 3));
    let closest = Infinity;
    let widest = 0;
    for (let i = 0; i < starts.length; i++) {
      // sits on the line across the course, not along it
      widest = Math.max(widest, Math.abs((starts[i].x - gate.x) * gate.ax + (starts[i].z - gate.z) * gate.az));
      expect(Math.abs((starts[i].x - gate.x) * -gate.az + (starts[i].z - gate.z) * gate.ax)).toBeLessThan(0.05);
      for (let j = i + 1; j < starts.length; j++) closest = Math.min(closest, Math.hypot(starts[i].x - starts[j].x, starts[i].z - starts[j].z));
    }
    expect(closest).toBeGreaterThan(0.12); // a hull is about 0.12 tile wide at the sail mesh's scale
    expect(widest).toBeLessThanOrEqual(REGATTA_MAX_OFFSET + 0.01);
  });

  it('the winner is first at progress 1: it crosses the line before everyone else and is home while the rest are still racing', () => {
    for (let winner = 0; winner < REGATTA_FLEET; winner++) {
      const wf = regattaFinishProgress(winner, winner);
      for (let b = 0; b < REGATTA_FLEET; b++) {
        if (b === winner) continue;
        expect(regattaFinishProgress(b, winner)).toBeGreaterThan(wf);
        expect(regattaFinishProgress(b, winner)).toBeLessThanOrEqual(1);
      }
      // the instant after the winner crosses, it has done the whole lap and nobody else has
      const p = wf + 0.01;
      expect(regattaLap(winner, p, winner)).toBe(1);
      for (let b = 0; b < REGATTA_FLEET; b++) if (b !== winner) expect(regattaLap(b, p, winner)).toBeLessThan(1);
      // and at progress 1 the whole fleet has finished
      for (let b = 0; b < REGATTA_FLEET; b++) expect(regattaLap(b, 1, winner)).toBe(1);
    }
    // the sim's pick is honoured; without one the same event always picks the same boat
    expect(regattaWinner(9, 5)).toBe(5);
    expect(regattaWinner(9)).toBe(regattaWinner(9));
    expect(regattaWinner(9)).toBeGreaterThanOrEqual(0);
    expect(regattaWinner(9)).toBeLessThan(REGATTA_FLEET);
  });

  it('every lap only moves forward, so no boat sails backwards', () => {
    for (let b = 0; b < REGATTA_FLEET; b++) {
      let prev = -1;
      for (let i = 0; i <= 400; i++) {
        const lap = regattaLap(b, i / 400, 2);
        expect(lap).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = lap;
      }
    }
  });

  it('poses are on the course polyline within the fleet\'s half-width (REGATTA_MAX_OFFSET)', () => {
    const loop = regattaLoop(COURSE);
    for (const winner of [0, 5]) {
      for (let b = 0; b < REGATTA_FLEET; b++) {
        for (const p of PROGRESS_GRID) {
          const pose = regattaBoatPose(COURSE, b, p, winner);
          expect(distToPolyline(loop, pose.x, pose.z)).toBeLessThanOrEqual(REGATTA_MAX_OFFSET + 0.01);
        }
      }
    }
  });

  it('heel is bounded to 0.35 rad (even round the sharpest mark) and the boats point along the course', () => {
    const sharp: Coord[] = [
      { x: 50, y: 50 },
      { x: 60, y: 50 },
      { x: 50, y: 51 }, // a near hairpin
      { x: 60, y: 60 },
    ];
    for (const course of [COURSE, sharp]) {
      for (let b = 0; b < REGATTA_FLEET; b++) {
        for (let i = 0; i <= 600; i++) {
          const pose = regattaBoatPose(course, b, i / 600, 1);
          expect(Math.abs(pose.heel)).toBeLessThanOrEqual(REGATTA_MAX_HEEL);
          expect(Number.isFinite(pose.heading)).toBe(true);
        }
      }
    }
    expect(REGATTA_MAX_HEEL).toBe(0.35);
    // heading is a yaw with direction (sin, cos): the first leg runs along +x
    const p = regattaBoatPose(COURSE, 3, 0.05, 3);
    expect(Math.sin(p.heading)).toBeGreaterThan(0.9);
  });

  it('the bow swings round a mark gradually: no quarter-turn snap in one frame, and the heel stays bounded through it', () => {
    const wrap = (a: number): number => {
      while (a > Math.PI) a -= Math.PI * 2;
      while (a < -Math.PI) a += Math.PI * 2;
      return a;
    };
    for (const b of [0, 3, 7]) {
      let worst = 0;
      let turned = 0;
      let prev = regattaBoatPose(COURSE, b, 0, 3).heading;
      for (let i = 1; i <= 4000; i++) {
        const pose = regattaBoatPose(COURSE, b, i / 4000, 3);
        const step = Math.abs(wrap(pose.heading - prev));
        worst = Math.max(worst, step);
        turned += step;
        prev = pose.heading;
        expect(Math.abs(pose.heel)).toBeLessThanOrEqual(REGATTA_MAX_HEEL);
      }
      // a raw segment heading jumps pi/2 (1.57) at each of the four marks; eased, no single frame moves more than a few degrees
      expect(worst).toBeLessThan(0.2);
      // ...and the boat still takes every turn (the four marks add up to about 3/4 of a full circle of heading change)
      expect(turned).toBeGreaterThan(4);
    }
  });

  it('is deterministic: the same race looks the same, and nothing draws on Math.random', () => {
    const rnd = vi.spyOn(Math, 'random');
    try {
      const a = PROGRESS_GRID.map((p) => regattaBoatPose(COURSE, 4, p, 2));
      const b = PROGRESS_GRID.map((p) => regattaBoatPose(COURSE.map((c) => ({ ...c })), 4, p, 2));
      expect(b).toEqual(a);
      expect(rnd).not.toHaveBeenCalled();
    } finally {
      rnd.mockRestore();
    }
  });

  it('boats wait on the line until the race is live and are home once it is over', () => {
    expect(regattaRaceProgress('announced', 0.7)).toBe(0);
    expect(regattaRaceProgress('arriving', 0.7)).toBe(0);
    expect(regattaRaceProgress('live', 0.4)).toBeCloseTo(0.4, 6);
    expect(regattaRaceProgress('egress', 0.1)).toBe(1);
    expect(regattaRaceProgress('done', 1)).toBe(1);
  });

  it('a regatta has no venue to floodlight and no walkers, is picked by how close its course is, and fires at the finish', () => {
    const ev: FxEvent = { id: 3, kind: 'regatta', x: 100, y: 100, w: 1, h: 1, phase: 'live', phaseProgress: 0.5, fill: 0, attendance: 0, course: COURSE };
    expect(venueGlow(ev)).toBe(0);
    expect(venueGlow({ ...ev, kind: 'drone_show' })).toBe(0);
    for (const k of ['regatta', 'drone_show'] as const) {
      expect(EVENT_STYLE[k].crowd).toBe(0);
      expect(crowdProfile({ ...ev, kind: k, phase: 'arriving', phaseProgress: 1, attendance: 1e6 }).count).toBe(0);
    }
    // seen when the camera is on the course even though the anchor is far away, and not when only the anchor is near
    const out: FxEvent[] = [];
    expect(pickVisibleEvents([{ ...ev, x: 300, y: 300 }], 106, 104, 10, out).length).toBe(1);
    expect(pickVisibleEvents([{ ...ev, course: COURSE.map((c) => ({ x: c.x + 195, y: c.y + 195 })) }], 100, 100, 10, out).length).toBe(0);
    // salute as the leaders cross, finale after
    expect(fireworkLevel(ev, 0.5)).toBe(0);
    expect(fireworkLevel({ ...ev, phase: 'live' }, 0.95)).toBeGreaterThan(0);
    expect(fireworkLevel({ ...ev, phase: 'egress' }, 0.2)).toBeGreaterThan(0.5);
    expect(fireworkLevel({ ...ev, phase: 'announced' }, 0.2)).toBe(0);
  });
});

describe('regatta in the renderer', () => {
  const { world, mesh } = makeWorld();
  const root = new THREE.Group();

  function rig(): { parent: THREE.Group; fx: EventFx; fleet: BoatFleet; emitter: DynamicEmitter; got: Emitted[] } {
    const parent = new THREE.Group();
    const fx = new EventFx(parent, root);
    const fleet = new BoatFleet(parent);
    const { emitter, got } = fakeEmitter();
    return { parent, fx, fleet, emitter, got };
  }
  const sailInstances = (parent: THREE.Group): number => (parent.children.find((c) => c.name === 'dynamic-sailboats') as THREE.InstancedMesh).count;

  it('no new meshes: the scene\'s dynamic child count is identical with and without a regatta, and the boats ride the shared sail mesh', () => {
    const { parent, fx, fleet, emitter } = rig();
    const frame = (t: number): void => {
      fx.update(world, mesh, t, 0.5, 106, 104, 40, emitter);
      fleet.update(world.tiles, t, 106, 104, 40, emitter, 'Autumn');
    };
    world.events = [];
    frame(1);
    frame(1.1);
    const childrenBefore = parent.children.length;
    const sailsBefore = sailInstances(parent);
    world.events = [cityEvent({ id: 21, phase: 'live', phaseProgress: 0.5, course: COURSE, winner: 2 })];
    frame(1.2);
    frame(1.3);
    expect(parent.children.length).toBe(childrenBefore);
    expect(sailInstances(parent)).toBe(sailsBefore + REGATTA_FLEET);
    // ...and they go again when the race is gone
    world.events = [];
    frame(1.4);
    expect(parent.children.length).toBe(childrenBefore);
    expect(sailInstances(parent)).toBe(sailsBefore);
    // the sail mesh has room for the ambient fleet and the regatta together
    const sail = parent.children.find((c) => c.name === 'dynamic-sailboats') as THREE.InstancedMesh;
    expect(sail.instanceMatrix.count).toBeGreaterThanOrEqual(BOAT_CFG.regattaSailboats + REGATTA_FLEET);
    fx.dispose();
    fleet.dispose();
  });

  it('the sail instances sit on the race poses of the moment', () => {
    const { parent, fx, fleet, emitter } = rig();
    world.events = [cityEvent({ id: 22, phase: 'live', phaseProgress: 0.6, phaseTicksTotal: 100, course: COURSE, winner: 1 })];
    fx.update(world, mesh, 5, 0.5, 106, 104, 40, emitter);
    fleet.update(world.tiles, 5, 106, 104, 40, emitter, 'Winter');
    const sail = parent.children.find((c) => c.name === 'dynamic-sailboats') as THREE.InstancedMesh;
    const loop = regattaLoop(COURSE);
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    let onCourse = 0;
    for (let i = 0; i < sail.count; i++) {
      sail.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      if (distToPolyline(loop, p.x, p.z) <= REGATTA_MAX_OFFSET + 0.01) onCourse++;
    }
    expect(onCourse).toBeGreaterThanOrEqual(REGATTA_FLEET);
    fx.dispose();
    fleet.dispose();
    world.events = [];
  });

  it('buoys use the event-fx point sprites: one marker per waypoint, on the water', () => {
    const { parent, fx, emitter } = rig();
    world.events = [cityEvent({ id: 23, phase: 'announced', phaseProgress: 0.8, course: COURSE })];
    fx.update(world, mesh, 3, 1, 106, 104, 40, emitter);
    const s = spritesOf(parent, ADD);
    expect(s.n).toBeGreaterThanOrEqual(COURSE.length);
    for (const c of COURSE) {
      let found = false;
      for (let i = 0; i < s.n; i++) {
        const q = s.at(i);
        if (Math.abs(q.x - (c.x + 0.5)) < 0.05 && Math.abs(q.z - (c.y + 0.5)) < 0.05 && q.y < WATER_Y + 0.3) found = true;
      }
      expect(found).toBe(true);
    }
    // no walkers go to a regatta
    expect(fx.lastPeople).toBe(0);
    fx.dispose();
    world.events = [];
  });

  it('draws nothing for a regatta with no course, and hides again once the event is done and faded', () => {
    const { parent, fx, emitter } = rig();
    world.events = [cityEvent({ id: 24, course: undefined })];
    fx.update(world, mesh, 3, 1, 100, 100, 40, emitter);
    expect(fx.lastParticles).toBe(0);
    world.events = [cityEvent({ id: 25, phase: 'done', phaseProgress: 1, doneSec: DONE_FADE_SEC, course: COURSE })];
    fx.update(world, mesh, 4, 1, 106, 104, 40, emitter);
    expect(fx.lastParticles).toBe(0);
    for (const c of parent.children) if (c instanceof THREE.Mesh) expect(c.visible).toBe(false);
    fx.dispose();
    world.events = [];
  });

  it('a race that is not live sends the whole fleet to the start line, and a finished one home', () => {
    const { parent, fx, fleet, emitter } = rig();
    const c0 = { x: COURSE[0].x + 0.5, z: COURSE[0].y + 0.5 };
    const sailPositions = (): THREE.Vector3[] => {
      const sail = parent.children.find((c) => c.name === 'dynamic-sailboats') as THREE.InstancedMesh;
      const m = new THREE.Matrix4();
      const out: THREE.Vector3[] = [];
      for (let i = 0; i < sail.count; i++) {
        sail.getMatrixAt(i, m);
        out.push(new THREE.Vector3().setFromMatrixPosition(m));
      }
      return out;
    };
    for (const phase of ['arriving', 'egress'] as const) {
      world.events = [cityEvent({ id: 26, phase, phaseProgress: 1, course: COURSE, winner: 4 })];
      fx.update(world, mesh, 6, 0.5, 106, 104, 40, emitter);
      fleet.update(world.tiles, 6, 106, 104, 40, emitter, 'Winter');
      const near = sailPositions().filter((p) => Math.hypot(p.x - c0.x, p.z - c0.z) <= REGATTA_MAX_OFFSET + 0.01);
      expect(near.length).toBe(REGATTA_FLEET);
    }
    fx.dispose();
    fleet.dispose();
    world.events = [];
  });
});

describe('regatta hand-off to the boat fleet', () => {
  const { world, mesh } = makeWorld();
  const root = new THREE.Group();
  const race = (id: number, shift = 0): CityEvent =>
    cityEvent({ id, course: COURSE.map((c) => ({ x: c.x, y: c.y + shift })), phase: 'live', phaseProgress: 0.5, winner: 2 });
  const sails = (parent: THREE.Object3D): number => (parent.getObjectByName('dynamic-sailboats') as THREE.InstancedMesh).count;
  const em = fakeEmitter().emitter;

  it('through the real dynamic layer (the order dynamic3d.ts runs them in), the race boats appear and go with the event', () => {
    const scene = new THREE.Scene();
    const layer = new DynamicLayer3D(scene);
    const state = new WorldState();
    state.season = 'Winter'; // ambient fleet thinned to one boat, so the count below is the race
    const target = new THREE.Vector3(106, 0, 104);
    state.events = [];
    layer.update(state, 1, 0.5, target, 40);
    layer.update(state, 1.05, 0.5, target, 40);
    const before = sails(scene);
    const childrenBefore = scene.getObjectByName('dynamic-layer-3d')!.children.length;
    state.events = [race(91)];
    layer.update(state, 1.1, 0.5, target, 40);
    layer.update(state, 1.15, 0.5, target, 40);
    expect(sails(scene)).toBe(before + REGATTA_FLEET);
    expect(scene.getObjectByName('dynamic-layer-3d')!.children.length).toBe(childrenBefore);
    state.events = [];
    layer.update(state, 1.2, 0.5, target, 40);
    expect(sails(scene)).toBe(before);
    layer.dispose();
  });

  it('is order-safe: boats appear whether the fleet updates before or after the event layer, and on a different clock or a frame later', () => {
    const parent = new THREE.Group();
    const fx = new EventFx(parent, root);
    const fleet = new BoatFleet(parent);
    world.season = 'Winter';
    const base = (): number => {
      world.events = [];
      return 0;
    };
    base();
    fleet.update(world.tiles, 1, 106, 104, 40, em, 'Winter');
    const ambient = sails(parent);
    world.events = [race(92)];
    // fleet first, then the event layer, same clock: the boats show on the next fleet update
    fleet.update(world.tiles, 1.1, 106, 104, 40, em, 'Winter');
    fx.update(world, mesh, 1.1, 0.5, 106, 104, 40, em);
    fleet.update(world.tiles, 1.2, 106, 104, 40, em, 'Winter');
    expect(sails(parent)).toBe(ambient + REGATTA_FLEET);
    // a clock that does not match the event layer's at all
    fx.update(world, mesh, 1.3, 0.5, 106, 104, 40, em);
    fleet.update(world.tiles, 77.7, 106, 104, 40, em, 'Winter');
    expect(sails(parent)).toBe(ambient + REGATTA_FLEET);
    // the fleet runs a whole frame later than the event layer
    fx.update(world, mesh, 1.4, 0.5, 106, 104, 40, em);
    fx.update(world, mesh, 1.5, 0.5, 106, 104, 40, em);
    fleet.update(world.tiles, 1.5, 106, 104, 40, em, 'Winter');
    expect(sails(parent)).toBe(ambient + REGATTA_FLEET);
    fx.dispose();
    fleet.dispose();
    world.events = [];
  });

  it('two event layers do not clobber each other, and a layer that goes quiet or is disposed takes its boats with it', () => {
    const parent = new THREE.Group();
    const fxA = new EventFx(parent, root);
    const fxB = new EventFx(new THREE.Group(), root);
    const fleet = new BoatFleet(parent);
    fleet.update(world.tiles, 1, 106, 104, 40, em, 'Winter');
    const ambient = sails(parent);
    world.events = [race(93)];
    fxA.update(world, mesh, 2, 0.5, 106, 104, 40, em);
    world.events = [];
    fxB.update(world, mesh, 2, 0.5, 106, 104, 40, em); // B has nothing to show: that must not wipe A's race
    fleet.update(world.tiles, 2, 106, 104, 40, em, 'Winter');
    expect(sails(parent)).toBe(ambient + REGATTA_FLEET);
    // A stops updating: after a few fleet frames its boats are gone rather than frozen on the water
    for (let i = 0; i < REGATTA_FEED_IDLE + 1; i++) fleet.update(world.tiles, 2.1 + i * 0.05, 106, 104, 40, em, 'Winter');
    expect(sails(parent)).toBe(ambient);
    // and a disposed layer's boats go at once
    world.events = [race(93)];
    fxA.update(world, mesh, 3, 0.5, 106, 104, 40, em);
    fleet.update(world.tiles, 3, 106, 104, 40, em, 'Winter');
    expect(sails(parent)).toBe(ambient + REGATTA_FLEET);
    fxA.dispose();
    fleet.update(world.tiles, 3.05, 106, 104, 40, em, 'Winter');
    expect(sails(parent)).toBe(ambient);
    fxB.dispose();
    fleet.dispose();
    world.events = [];
  });

  it('two regattas in view each get their fleet (a third is not given boats the sail mesh has no room for)', () => {
    const parent = new THREE.Group();
    const fx = new EventFx(parent, root);
    const fleet = new BoatFleet(parent);
    fleet.update(world.tiles, 1, 106, 104, 40, em, 'Winter');
    const ambient = sails(parent);
    world.events = [race(94, 0), race(95, 3), race(96, 6)];
    fx.update(world, mesh, 2, 0.5, 106, 106, 40, em);
    fleet.update(world.tiles, 2, 106, 106, 40, em, 'Winter');
    expect(sails(parent)).toBe(ambient + REGATTA_FLEET * 2);
    const sail = parent.getObjectByName('dynamic-sailboats') as THREE.InstancedMesh;
    expect(sail.instanceMatrix.count).toBeGreaterThanOrEqual(BOAT_CFG.regattaSailboats + REGATTA_FLEET * 2);
    fx.dispose();
    fleet.dispose();
    world.events = [];
  });
});

// ---- A6.2 drone show and synced harbor fireworks --------------------------------------------------------------------

describe('drone formations (pure)', () => {
  const anchor = { x: 140, y: 120 };

  it('drones stay within 6 tiles of the anchor and above roof height', () => {
    const p: DronePoint = { x: 0, y: 0, z: 0, colour: 0 };
    for (let t = 0; t <= 49; t += 0.37) {
      for (let i = 0; i < DRONE_COUNT; i++) {
        droneFormationAt(t, i, DRONE_COUNT, anchor, p);
        expect(Math.hypot(p.x - anchor.x, p.y - anchor.y)).toBeLessThanOrEqual(DRONE_MAX_RANGE);
        expect(p.z).toBeGreaterThanOrEqual(DRONE_MIN_CLEARANCE);
        expect(p.colour).toBeGreaterThanOrEqual(0);
        expect(p.colour).toBeLessThanOrEqual(0xffffff);
      }
    }
    expect(DRONE_MAX_RANGE).toBe(6);
  });

  it('the ship/heart/arch plane follows the camera, so the show reads at every rotation', () => {
    const p: DronePoint = { x: 0, y: 0, z: 0, colour: 0 };
    const spread = (): { dx: number; dy: number } => {
      let dx = 0;
      let dy = 0;
      for (let i = 0; i < DRONE_COUNT; i++) {
        droneFormationAt(9, i, DRONE_COUNT, anchor, p); // t = 9 s: the ship
        dx = Math.max(dx, Math.abs(p.x - anchor.x));
        dy = Math.max(dy, Math.abs(p.y - anchor.y));
      }
      return { dx, dy };
    };
    try {
      setDroneViewRight(1, 0); // camera right along world x: the ship spreads along x only
      let s = spread();
      expect(s.dx).toBeGreaterThan(2);
      expect(s.dy).toBeLessThan(1e-6);
      setDroneViewRight(0, -3); // any length is fine; right along -z
      s = spread();
      expect(s.dy).toBeGreaterThan(2);
      expect(s.dx).toBeLessThan(1e-6);
      setDroneViewRight(0, 0); // a degenerate vector is ignored
      expect(spread().dy).toBeGreaterThan(2);
    } finally {
      setDroneViewRight(Math.SQRT1_2, -Math.SQRT1_2); // the rotation-0 camera, the module default
    }
    const s0 = spread();
    expect(s0.dx).toBeGreaterThan(1.5);
    expect(s0.dy).toBeGreaterThan(1.5);
  });

  it('formation changes every 6 s deterministically, cycling ring -> ship -> heart -> city-name arc', () => {
    expect(DRONE_FORMATION_SEC).toBe(6);
    expect(DRONE_FORMATIONS).toEqual(['ring', 'ship', 'heart', 'name_arc']);
    expect([0, 5.99, 6, 11.99, 12, 18, 23.99, 24, 30].map(droneFormationIndex)).toEqual([0, 0, 1, 1, 2, 3, 3, 0, 1]);
    // same time, same sky; and the whole show (every formation, all its motion) repeats exactly every 24 s
    const a: DronePoint = { x: 0, y: 0, z: 0, colour: 0 };
    const b: DronePoint = { x: 0, y: 0, z: 0, colour: 0 };
    for (const t0 of [3.3, 9.3, 15.3, 21.3, 6.4, 12.2]) {
      for (let i = 0; i < DRONE_COUNT; i += 7) {
        droneFormationAt(t0, i, DRONE_COUNT, anchor, a);
        droneFormationAt(t0, i, DRONE_COUNT, anchor, b);
        expect(b).toEqual(a);
        // two laps later
        droneFormationAt(t0 + 24 * 2, i, DRONE_COUNT, anchor, b);
        expect(b.x).toBeCloseTo(a.x, 6);
        expect(b.y).toBeCloseTo(a.y, 6);
        expect(b.z).toBeCloseTo(a.z, 6);
        expect(b.colour).toBe(a.colour);
      }
    }
    // each slot's shape is different: height spread and footprint tell them apart
    const shape = (t: number): { zSpread: number; zMean: number } => {
      let lo = Infinity;
      let hi = -Infinity;
      let sum = 0;
      for (let i = 0; i < DRONE_COUNT; i++) {
        droneFormationAt(t, i, DRONE_COUNT, anchor, a);
        lo = Math.min(lo, a.z);
        hi = Math.max(hi, a.z);
        sum += a.z;
      }
      return { zSpread: hi - lo, zMean: sum / DRONE_COUNT };
    };
    const ring = shape(3);
    const ship = shape(9);
    const heart = shape(15);
    const arc = shape(21);
    expect(ring.zSpread).toBeLessThan(1);
    for (const other of [ship, heart, arc]) expect(other.zSpread).toBeGreaterThan(ring.zSpread + 1);
    const means = [ring, ship, heart, arc].map((s) => Math.round(s.zMean * 10));
    expect(new Set(means).size).toBe(4);
    // drones really move at the changeover instead of teleporting: just after the switch they are still near where they were
    droneFormationAt(5.99, 100, DRONE_COUNT, anchor, a);
    droneFormationAt(6.01, 100, DRONE_COUNT, anchor, b);
    expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.5);
  });

  it('every formation keeps its lights apart: no two drones coincide and nearly all sit a point sprite apart, so they read as dots, not dashes', () => {
    const pts: DronePoint[] = Array.from({ length: DRONE_COUNT }, () => ({ x: 0, y: 0, z: 0, colour: 0 }));
    for (const t of [3, 9, 15, 21]) {
      for (let i = 0; i < DRONE_COUNT; i++) droneFormationAt(t, i, DRONE_COUNT, anchor, pts[i]);
      let closest = Infinity;
      let crowded = 0;
      for (let i = 0; i < DRONE_COUNT; i++) {
        let near = Infinity;
        for (let j = 0; j < DRONE_COUNT; j++) if (j !== i) near = Math.min(near, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y, pts[i].z - pts[j].z));
        closest = Math.min(closest, near);
        if (near < DRONE_CORE_SIZE) crowded++;
      }
      expect(closest).toBeGreaterThan(0.01); // (the heart's sharp top notch brings its two neighbouring drones closest)
      expect(crowded).toBeLessThanOrEqual(DRONE_COUNT * 0.05);
    }
  });

  it('is deterministic and never touches Math.random', () => {
    const rnd = vi.spyOn(Math, 'random');
    try {
      const p: DronePoint = { x: 0, y: 0, z: 0, colour: 0 };
      for (let i = 0; i < DRONE_COUNT; i++) droneFormationAt(17.2, i, DRONE_COUNT, anchor, p);
      expect(rnd).not.toHaveBeenCalled();
    } finally {
      rnd.mockRestore();
    }
  });

  it('the show only runs at night and lifts off while arriving', () => {
    expect(droneShowStrength(0)).toBe(0);
    expect(droneShowStrength(0.29)).toBe(0);
    expect(droneShowStrength(0.3)).toBe(0);
    expect(droneShowStrength(0.45)).toBeGreaterThan(0);
    expect(droneShowStrength(1)).toBe(1);
    expect(droneAscent('announced', 0.5)).toBe(0);
    expect(droneAscent('arriving', 0.2)).toBeLessThan(droneAscent('arriving', 0.9));
    expect(droneAscent('live', 0.5)).toBe(1);
    expect(droneAscent('egress', 0.9)).toBeLessThan(droneAscent('egress', 0.1));
    expect(droneAscent('done', 1)).toBe(0);
  });
});

describe('drone show in the renderer', () => {
  const { world, mesh } = makeWorld();
  const root = new THREE.Group();
  const droneEvent = (over: Partial<CityEvent> = {}): CityEvent =>
    cityEvent({ id: 31, kind: 'drone_show', venue: 'arena', x: 140, y: 120, w: 2, h: 2, phase: 'live', phaseProgress: 0.4, ...over });

  function rig(): { parent: THREE.Group; fx: EventFx; emitter: DynamicEmitter } {
    const parent = new THREE.Group();
    return { parent, fx: new EventFx(parent, root), emitter: fakeEmitter().emitter };
  }

  it('draws nothing by day (nightFactor < 0.3)', () => {
    for (const nf of [0, 0.15, 0.29]) {
      const { parent, fx, emitter } = rig();
      for (const phase of ['announced', 'arriving', 'live', 'egress'] as const) {
        world.events = [droneEvent({ phase, phaseProgress: 0.9 })];
        fx.update(world, mesh, 5, nf, 141, 121, 40, emitter);
        expect(fx.lastParticles).toBe(0);
        expect(fx.lastDrones).toBe(0);
      }
      for (const c of parent.children) if (c instanceof THREE.Mesh) expect(c.visible).toBe(false);
      fx.dispose();
    }
    world.events = [];
  });

  /** The drone sprites (spark core) in the additive batch. */
  const droneSprites = (parent: THREE.Object3D): Array<{ x: number; y: number; z: number }> => {
    const s = spritesOf(parent, ADD);
    const out: Array<{ x: number; y: number; z: number }> = [];
    for (let i = 0; i < s.n; i++) {
      const q = s.at(i);
      if (q.kind === 1 && Math.abs(q.sx - DRONE_CORE_SIZE) < 1e-4) out.push(q);
    }
    return out;
  };

  it('flies the whole fleet at night within 6 tiles of the landmark, as exactly 2 point sprites per drone and no extra meshes', () => {
    const { parent, fx, emitter } = rig();
    world.events = [droneEvent()];
    fx.update(world, mesh, 8, 1, 141, 121, 40, emitter);
    expect(fx.lastDrones).toBe(DRONE_COUNT);
    expect(fx.lastPeople).toBe(0);
    const s = spritesOf(parent, ADD);
    expect(s.n).toBe(480);
    expect(fx.lastAddParticles).toBe(480);
    expect(droneSprites(parent).length).toBe(DRONE_COUNT);
    for (let i = 0; i < s.n; i++) {
      const q = s.at(i);
      expect(Math.hypot(q.x - 141, q.z - 121)).toBeLessThanOrEqual(DRONE_MAX_RANGE);
    }
    expect(parent.children.filter((c) => c instanceof THREE.Mesh).length).toBe(2); // the two batches, nothing per drone
    fx.dispose();
    world.events = [];
  });

  it('drones clear the tallest roof within 4 tiles of the landmark, not just the landmark\'s own', () => {
    const city = new THREE.Group();
    const tower = (cx: number, cz: number, h: number): void => {
      const g = new THREE.BoxGeometry(1.4, h, 1.4);
      g.translate(cx, h / 2, cz);
      city.add(new THREE.Mesh(g));
    };
    tower(141, 121, 3); // the landmark (140,120, 2x2)
    const run = (): number => {
      const parent = new THREE.Group();
      const fx = new EventFx(parent, city);
      world.events = [droneEvent({ id: 61 })];
      fx.update(world, mesh, 8, 1, 141, 121, 40, fakeEmitter().emitter);
      const lows = droneSprites(parent).map((q) => q.y);
      expect(lows.length).toBe(DRONE_COUNT);
      fx.dispose();
      return Math.min(...lows);
    };
    // alone, they clear the landmark
    const alone = run();
    expect(alone).toBeGreaterThanOrEqual(3 + DRONE_MIN_CLEARANCE - 1e-3);
    expect(alone).toBeLessThan(5.5);
    // a taller roof 3.5 tiles away: the whole show now rises part of the way to it (`droneRoofHeight`: half the excess, so a
    // downtown landmark's show is not flown a whole tower above it and out of frame). This fails if only the landmark is
    // measured, or if the neighbour is ignored.
    tower(144.5, 121, 6.5);
    const withNeighbour = run();
    expect(withNeighbour).toBeGreaterThanOrEqual(droneRoofHeight(3, 6.5) + DRONE_MIN_CLEARANCE - 1e-3);
    expect(withNeighbour).toBeGreaterThan(alone + 1);
    expect(droneRoofHeight(3, 6.5)).toBeLessThan(6.5);
    expect(droneRoofHeight(3, 2)).toBe(3);
    world.events = [];
  });

  it('flies ONE show when several run at once (the nearest) and the sprites stay inside the existing event-fx capacity', () => {
    const { parent, fx, emitter } = rig();
    world.events = [
      droneEvent({ id: 71, x: 150, y: 121 }),
      droneEvent({ id: 72, x: 140, y: 120 }), // nearest the camera at (141,121)
      droneEvent({ id: 73, x: 130, y: 125 }),
    ];
    fx.update(world, mesh, 8, 1, 141, 121, 40, emitter);
    expect(fx.lastEvents).toBe(3);
    expect(fx.lastDrones).toBe(DRONE_COUNT);
    expect(fx.lastAddParticles).toBe(480);
    for (const q of droneSprites(parent)) expect(Math.hypot(q.x - 141, q.z - 121)).toBeLessThanOrEqual(DRONE_MAX_RANGE);
    // moving the camera over another show flies that one instead
    fx.update(world, mesh, 8.1, 1, 151, 122, 40, emitter);
    expect(fx.lastDrones).toBe(DRONE_COUNT);
    for (const q of droneSprites(parent)) expect(Math.hypot(q.x - 151, q.z - 122)).toBeLessThanOrEqual(DRONE_MAX_RANGE);
    fx.dispose();
    world.events = [];
  });

  it('the heaviest frame (drone finale beside harbor fireworks and a regatta finale) fits the capacity with room to spare', () => {
    const { parent, fx, emitter } = rig();
    world.events = [
      droneEvent({ id: 41, phase: 'live', phaseProgress: 0.9 }),
      cityEvent({ id: 42, kind: 'harbor_fireworks', venue: 'dock', x: 142, y: 122, w: 2, h: 2, phase: 'live', phaseProgress: 0.5 }),
      cityEvent({ id: 43, kind: 'regatta', course: COURSE.map((c) => ({ x: c.x + 40, y: c.y + 20 })), x: 140, y: 120, phase: 'egress', phaseProgress: 0.2 }),
    ];
    let worstAdd = 0;
    let worstAlpha = 0;
    for (let t = 8; t < 14; t += 0.1) {
      fx.update(world, mesh, t, 1, 141, 121, 40, emitter);
      worstAdd = Math.max(worstAdd, spritesOf(parent, ADD).n);
      worstAlpha = Math.max(worstAlpha, spritesOf(parent, 'dynamic-event-fx-alpha').n);
    }
    expect(worstAdd).toBeLessThanOrEqual(EVENT_FX_CFG.addCap);
    expect(worstAlpha).toBeLessThanOrEqual(EVENT_FX_CFG.alphaCap);
    expect(worstAdd).toBeLessThan(EVENT_FX_CFG.addCap);
    expect(worstAdd).toBeGreaterThan(DRONE_COUNT * 2);
    fx.dispose();
    world.events = [];
  });

  it('is deterministic: the same time gives the same sky', () => {
    const run = (): number[] => {
      const { parent, fx, emitter } = rig();
      world.events = [droneEvent({ id: 51 })];
      fx.update(world, mesh, 20, 1, 141, 121, 40, emitter);
      const s = spritesOf(parent, ADD);
      const out = Array.from(s.center.slice(0, s.n * 3));
      fx.dispose();
      return out;
    };
    // (three's own uuid generation uses Math.random when the batches are built, so only the output is compared)
    expect(run()).toEqual(run());
    world.events = [];
  });
});

describe('harbor fireworks started by the player', () => {
  const world = new WorldState();
  // a bay east of the landmark at (140,120): open water from x=146
  for (let y = 108; y <= 134; y++) {
    for (let x = 146; x <= 160; x++) {
      const t = world.tiles[y][x];
      t.structure = 'none';
      t.terrain = 'water';
      t.elevation = 0;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  world.markAllRenderDirty();
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const root = new THREE.Group();

  type Frame = { t: number; centers: number[]; params: number[] };
  /** Every frame's sprites for one harbor_fireworks event. */
  const capture = (over: Partial<CityEvent>): Frame[] => {
    const parent = new THREE.Group();
    const fx = new EventFx(parent, root);
    const { emitter } = fakeEmitter();
    world.events = [
      cityEvent({ id: 61, kind: 'harbor_fireworks', venue: 'dock', x: 143, y: 120, w: 2, h: 2, phase: 'live', phaseProgress: 0.5, phaseTicksTotal: 4, ...over }),
    ];
    const frames: Frame[] = [];
    for (let t = 30; t < 31.8; t += 0.05) {
      fx.update(world, mesh, t, 1, 143, 120, 40, emitter);
      const s = spritesOf(parent, ADD);
      frames.push({ t, centers: Array.from(s.center.slice(0, s.n * 3)), params: Array.from(s.param.slice(0, s.n * 4)) });
    }
    fx.dispose();
    world.events = [];
    return frames;
  };

  it('renders the same as the New Year one, frame by frame, and the sprites are the bay display findBayFireworkPoint and burstFor describe', () => {
    const newYear = capture({ spectacleOnly: true, trigger: 'season' });
    const player = capture({ trigger: 'player' });
    expect(player.length).toBe(newYear.length);
    for (let i = 0; i < player.length; i++) {
      expect(player[i].centers).toEqual(newYear[i].centers);
      expect(player[i].params).toEqual(newYear[i].params);
    }

    // independent expectation: re-derive where the display should be from the pure functions
    const bay = findBayFireworkPoint(world.tiles, 143, 120, 2, 2);
    expect(bay.overWater).toBe(true);
    const has = (f: Frame, x: number, y: number, z: number, kind: number): boolean => {
      for (let i = 0; i * 3 < f.centers.length; i++) {
        if (Math.abs(f.centers[i * 3] - x) < 1e-3 && Math.abs(f.centers[i * 3 + 1] - y) < 1e-3 && Math.abs(f.centers[i * 3 + 2] - z) < 1e-3 && Math.floor(f.params[i * 4 + 3]) === kind) return true;
      }
      return false;
    };
    const b: Burst = { dx: 0, dz: 0, top: 0, age: 0, colour: 0, seed: 0 };
    let rockets = 0;
    let flashes = 0;
    let shimmers = 0;
    for (const f of player) {
      for (let slot = 0; slot < FIREWORK_SLOTS; slot++) {
        burstFor(61, slot, f.t, b);
        if (b.age < FIREWORK_RISE_SEC) {
          // the climbing rocket's head (a spark) over the bay
          const u = b.age / FIREWORK_RISE_SEC;
          const e = 1 - (1 - u) * (1 - u);
          if (b.age > 0.02) {
            expect(has(f, bay.wx + b.dx * (0.3 + 0.7 * u), WATER_Y + 0.25 + (b.top - 0.25) * e, bay.wz + b.dz * (0.3 + 0.7 * u), 1)).toBe(true);
            rockets++;
          }
        } else if (b.age < FIREWORK_RISE_SEC + 0.2) {
          // the burst flash (a soft disc) high over the bay
          expect(has(f, bay.wx + b.dx, WATER_Y + b.top, bay.wz + b.dz, 0)).toBe(true);
          flashes++;
          // and its shimmer on the water below
          if (has(f, bay.wx + b.dx, WATER_Y + 0.025, bay.wz + b.dz, 2)) shimmers++;
        }
      }
    }
    expect(rockets).toBeGreaterThan(5);
    expect(flashes).toBeGreaterThan(2);
    expect(shimmers).toBe(flashes);
  });
});

// ---- A6.3 parade floats on plazas -----------------------------------------------------------------------------------

describe('parade floats on plazas', () => {
  const world = new WorldState();
  for (let y = 120; y <= 160; y++) {
    for (let x = 120; x <= 160; x++) {
      const t = world.tiles[y][x];
      t.structure = 'none';
      t.terrain = 'grass';
      t.elevation = 1;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
    }
  }
  // A street along y=142 (x 125..135) runs into a pedestrian square (x 136..142, y 142..146). Inside the square the route
  // dog-legs: east to x=139, south to y=145, east again: turns a street never makes mid-block.
  const route: Coord[] = [];
  for (let x = 125; x <= 135; x++) {
    world.tiles[142][x].structure = 'road';
    route.push({ x, y: 142 });
  }
  const plazaTiles = new Set<string>();
  for (let y = 142; y <= 146; y++) {
    for (let x = 136; x <= 142; x++) {
      world.tiles[y][x].structure = 'pedestrian_street';
      plazaTiles.add(`${x},${y}`);
    }
  }
  for (let x = 136; x <= 139; x++) route.push({ x, y: 142 });
  for (let y = 143; y <= 145; y++) route.push({ x: 139, y });
  for (let x = 140; x <= 141; x++) route.push({ x, y: 145 });
  world.markAllRenderDirty();
  const mesh = new TerrainMeshCache();
  mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const poly = routePolyline(route);

  /** Distance along the route of the polyline point nearest to (x, z), and how far (x, z) is from the polyline. */
  function project(x: number, z: number): { dist: number; off: number } {
    let best = { dist: 0, off: Infinity };
    for (let i = 1; i < poly.n; i++) {
      const ax = poly.x[i - 1];
      const az = poly.z[i - 1];
      const dx = poly.x[i] - ax;
      const dz = poly.z[i] - az;
      const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const off = Math.hypot(x - (ax + dx * u), z - (az + dz * u));
      if (off < best.off) best = { dist: poly.cum[i - 1] + u * Math.hypot(dx, dz), off };
    }
    return best;
  }

  it('float poses follow a route that includes plaza tiles without snapping to road centrelines on them', () => {
    const root = new THREE.Group();
    const parent = new THREE.Group();
    const fx = new EventFx(parent, root);
    const { emitter, got } = fakeEmitter();
    const paradeEv = (p: number): CityEvent =>
      cityEvent({ id: 71, kind: 'parade', venue: 'road', x: 125, y: 142, w: 1, h: 1, phase: 'live', phaseProgress: p, phaseTicksTotal: 100, route, attendance: 800 });
    let onLeg = 0;
    let nearCorner = 0;
    const out = { hx: 0, hz: 0 };
    for (let k = 0; k < 300; k++) {
      got.length = 0;
      world.events = [paradeEv(0.3 + k * 0.002)];
      fx.update(world, mesh, 20 + k * 0.1, 0.2, 135, 143, 40, emitter);
      for (const f of got.filter((g) => g.id === 'parade_float')) {
        // exactly on the route polyline: not pushed onto the street's centreline or any lane
        const pr = project(f.x, f.z);
        expect(pr.off).toBeLessThan(0.02);
        // on the dog-leg through the square it runs down the square's own line (x = 139.5), not along y = 142.5
        if (plazaTiles.has(`${Math.floor(f.x)},${Math.floor(f.z)}`) && f.z > 143.2 && f.z < 144.8) {
          onLeg++;
          expect(Math.abs(f.x - 139.5)).toBeLessThan(0.02);
          expect(Math.abs(f.z - 142.5)).toBeGreaterThan(0.3);
        }
        // and it points the way the eased route heading does, so it turns smoothly instead of snapping at the corner
        paradeHeading(poly, pr.dist, out);
        expect(f.dx).toBeCloseTo(out.hx, 3);
        expect(f.dz).toBeCloseTo(out.hz, 3);
        if (Math.abs(pr.dist - 14) < 0.25 || Math.abs(pr.dist - 17) < 0.25) nearCorner++;
      }
    }
    expect(onLeg).toBeGreaterThan(3);
    expect(nearCorner).toBeGreaterThan(0);
    fx.dispose();
    world.events = [];
  });

  it('draws no second procedural float while the simulation has real floats on the route', () => {
    const root = new THREE.Group();
    const parent = new THREE.Group();
    const fx = new EventFx(parent, root);
    const { emitter, got } = fakeEmitter();
    const ev = cityEvent({ id: 72, kind: 'parade', venue: 'road', x: 125, y: 142, w: 1, h: 1, phase: 'live', phaseProgress: 0.5, phaseTicksTotal: 100, route, attendance: 800 });
    const floatsDrawn = (): number => {
      got.length = 0;
      world.events = [ev];
      fx.update(world, mesh, 30, 0.2, 135, 143, 40, emitter);
      return got.filter((g) => g.id === 'parade_float').length;
    };
    const before = world.units.length;
    expect(floatsDrawn()).toBeGreaterThan(0); // no simulated floats: the procedural train draws them
    world.units.push({ role: 'parade_float', hp: 10, lineId: paradeFloatLineId(72), x: 126.5, y: 142.5 } as unknown as (typeof world.units)[number]);
    try {
      expect(floatsDrawn()).toBe(0); // a real float is on this parade: no duplicates
    } finally {
      world.units.length = before;
    }
    expect(floatsDrawn()).toBeGreaterThan(0);
    fx.dispose();
    world.events = [];
  });

  it('a float eases round a dog-leg inside the square instead of snapping its heading', () => {
    const out = { hx: 0, hz: 0 };
    let worst = 0;
    let prev = Math.atan2(paradeHeading(poly, 12, out).hx, out.hz);
    for (let d = 12.02; d <= 19; d += 0.02) {
      paradeHeading(poly, d, out);
      expect(Math.hypot(out.hx, out.hz)).toBeCloseTo(1, 5);
      const a = Math.atan2(out.hx, out.hz);
      worst = Math.max(worst, Math.abs(a - prev));
      prev = a;
    }
    // each corner is a quarter turn: raw segment headings would jump pi/2 (1.57) in one step; eased, it takes many
    expect(worst).toBeLessThan(0.2);
    // away from any corner it is simply the segment heading
    paradeHeading(poly, 6, out);
    expect(out.hx).toBeCloseTo(1, 5);
    expect(out.hz).toBeCloseTo(0, 5);
    // mid-leg it points along the leg (south = +z)
    paradeHeading(poly, 15.5, out);
    expect(out.hx).toBeCloseTo(0, 5);
    expect(out.hz).toBeCloseTo(1, 5);
    // an item's position is still the raw polyline point, inside the square
    const pose: PolyPose = { x: 0, z: 0, hx: 0, hz: 0 };
    polylineAt(poly, 15.5, pose);
    expect(plazaTiles.has(`${Math.floor(pose.x)},${Math.floor(pose.z)}`)).toBe(true);
    expect(pose.x).toBeCloseTo(139.5, 5);
  });
});
