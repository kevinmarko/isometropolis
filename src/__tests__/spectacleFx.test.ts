/**
 * Spectacle visuals (render3d/dynamic/eventFx.ts, eventFxLogic.ts, boats.ts): the regatta (boats on the shared instanced
 * sail mesh, buoys as event-fx point sprites), the night drone show and synced fireworks, and parade floats crossing
 * plazas. The pure functions are checked against synthetic events; the renderer runs on a small real world with a fake
 * emitter, so none of this needs the sim's spectacle code (sim/spectacles.ts).
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { BOAT_CFG, BoatFleet } from '../render3d/dynamic/boats.ts';
import { EVENT_FX_CFG, EventFx } from '../render3d/dynamic/eventFx.ts';
import {
  DONE_FADE_SEC,
  DRONE_COUNT,
  DRONE_FORMATIONS,
  DRONE_FORMATION_SEC,
  DRONE_MAX_RANGE,
  DRONE_MIN_CLEARANCE,
  EVENT_STYLE,
  REGATTA_FLEET,
  REGATTA_MAX_HEEL,
  crowdProfile,
  droneAscent,
  droneFormationAt,
  droneFormationIndex,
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
  type DronePoint,
  type FxEvent,
  type PolyPose,
  type Polyline,
} from '../render3d/dynamic/eventFxLogic.ts';
import { WATER_Y } from '../render3d/coords3d.ts';
import type { ArchetypeId, DynamicEmitter } from '../render3d/dynamic/types.ts';
import { WorldState } from '../sim/engine.ts';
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
        expect(Math.hypot(start.x - c0.x, start.z - c0.z)).toBeLessThanOrEqual(0.3);
        expect(Math.hypot(end.x - c0.x, end.z - c0.z)).toBeLessThanOrEqual(0.3);
      }
    }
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

  it('poses are on the course polyline +- 0.3 tile', () => {
    const loop = regattaLoop(COURSE);
    for (const winner of [0, 5]) {
      for (let b = 0; b < REGATTA_FLEET; b++) {
        for (const p of PROGRESS_GRID) {
          const pose = regattaBoatPose(COURSE, b, p, winner);
          expect(distToPolyline(loop, pose.x, pose.z)).toBeLessThanOrEqual(0.3);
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
      if (distToPolyline(loop, p.x, p.z) <= 0.3) onCourse++;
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
      const near = sailPositions().filter((p) => Math.hypot(p.x - c0.x, p.z - c0.z) <= 0.3);
      expect(near.length).toBe(REGATTA_FLEET);
    }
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

  it('formation changes every 6 s deterministically, cycling ring -> ship -> heart -> city-name arc', () => {
    expect(DRONE_FORMATION_SEC).toBe(6);
    expect(DRONE_FORMATIONS).toEqual(['ring', 'ship', 'heart', 'name_arc']);
    expect([0, 5.99, 6, 11.99, 12, 18, 23.99, 24, 30].map(droneFormationIndex)).toEqual([0, 0, 1, 1, 2, 3, 3, 0, 1]);
    // same time, same sky; and the show repeats exactly every 24 s once it is past the first slot
    const a: DronePoint = { x: 0, y: 0, z: 0, colour: 0 };
    const b: DronePoint = { x: 0, y: 0, z: 0, colour: 0 };
    for (let i = 0; i < DRONE_COUNT; i += 7) {
      droneFormationAt(31.3, i, DRONE_COUNT, anchor, a);
      droneFormationAt(31.3, i, DRONE_COUNT, anchor, b);
      expect(b).toEqual(a);
      droneFormationAt(31.3 + 24, i, DRONE_COUNT, anchor, b);
      // the ring turns with time, so only the non-ring formations repeat exactly; slot 1 (ship) does
      droneFormationAt(6 + 3.3, i, DRONE_COUNT, anchor, a);
      droneFormationAt(6 + 3.3 + 24, i, DRONE_COUNT, anchor, b);
      expect(b.x).toBeCloseTo(a.x, 1);
      expect(b.z).toBeCloseTo(a.z, 1);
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

  it('flies the whole fleet at night, above the roof and within 6 tiles of the landmark, as point sprites only', () => {
    const { parent, fx, emitter } = rig();
    world.events = [droneEvent()];
    fx.update(world, mesh, 8, 1, 141, 121, 40, emitter);
    expect(fx.lastDrones).toBe(DRONE_COUNT);
    expect(fx.lastPeople).toBe(0);
    const s = spritesOf(parent, ADD);
    const ax = 141;
    const az = 121;
    let high = 0;
    for (let i = 0; i < s.n; i++) {
      const q = s.at(i);
      if (q.y > 0.9) high++;
      expect(Math.hypot(q.x - ax, q.z - az)).toBeLessThanOrEqual(DRONE_MAX_RANGE);
    }
    expect(high).toBeGreaterThanOrEqual(DRONE_COUNT);
    expect(parent.children.filter((c) => c instanceof THREE.Mesh).length).toBe(2); // the two batches, nothing per drone
    fx.dispose();
    world.events = [];
  });

  it('count never exceeds DRONE_COUNT and point sprites stay within the existing event-fx capacity, even beside other shows', () => {
    const { parent, fx, emitter } = rig();
    // the heaviest frame: a drone show in its fireworks finale, a harbor fireworks display and a regatta finale, all in view
    world.events = [
      droneEvent({ id: 41, phase: 'live', phaseProgress: 0.9 }),
      cityEvent({ id: 42, kind: 'harbor_fireworks', venue: 'dock', x: 142, y: 122, w: 2, h: 2, phase: 'live', phaseProgress: 0.5 }),
      cityEvent({ id: 43, kind: 'regatta', course: COURSE.map((c) => ({ x: c.x + 40, y: c.y + 20 })), x: 140, y: 120, phase: 'egress', phaseProgress: 0.2 }),
    ];
    let worstAdd = 0;
    let worstAlpha = 0;
    for (let t = 8; t < 14; t += 0.1) {
      fx.update(world, mesh, t, 1, 141, 121, 40, emitter);
      expect(fx.lastDrones).toBeLessThanOrEqual(DRONE_COUNT);
      const add = spritesOf(parent, ADD).n;
      const alpha = spritesOf(parent, 'dynamic-event-fx-alpha').n;
      worstAdd = Math.max(worstAdd, add);
      worstAlpha = Math.max(worstAlpha, alpha);
    }
    expect(worstAdd).toBeLessThanOrEqual(EVENT_FX_CFG.addCap);
    expect(worstAlpha).toBeLessThanOrEqual(EVENT_FX_CFG.alphaCap);
    // with room to spare: nothing was cut off by the cap (the drone show alone is 2 sprites per drone)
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

  const capture = (over: Partial<CityEvent>): { centers: number[]; params: number[]; n: number } => {
    const parent = new THREE.Group();
    const fx = new EventFx(parent, root);
    const { emitter } = fakeEmitter();
    world.events = [
      cityEvent({ id: 61, kind: 'harbor_fireworks', venue: 'dock', x: 143, y: 120, w: 2, h: 2, phase: 'live', phaseProgress: 0.5, phaseTicksTotal: 4, ...over }),
    ];
    fx.update(world, mesh, 30, 1, 143, 120, 40, emitter);
    for (let t = 30.05; t < 31.6; t += 0.05) fx.update(world, mesh, t, 1, 143, 120, 40, emitter);
    const s = spritesOf(parent, ADD);
    const r = { centers: Array.from(s.center.slice(0, s.n * 3)), params: Array.from(s.param.slice(0, s.n * 4)), n: s.n };
    fx.dispose();
    return r;
  };

  it('renders the same as the New Year one, and bursts over the bay point findBayFireworkPoint picks', () => {
    const newYear = capture({ spectacleOnly: true, trigger: 'season' });
    const player = capture({ trigger: 'player' });
    expect(player.n).toBeGreaterThan(30);
    expect(player.centers).toEqual(newYear.centers);
    expect(player.params).toEqual(newYear.params);
    // the burst is over the water: sprites cluster around the bay point, not the shore lot
    const bay = findBayFireworkPoint(world.tiles, 143, 120, 2, 2);
    expect(bay.overWater).toBe(true);
    let nearBay = 0;
    let shimmer = 0;
    for (let i = 0; i < player.n; i++) {
      const x = player.centers[i * 3];
      const y = player.centers[i * 3 + 1];
      const z = player.centers[i * 3 + 2];
      if (Math.hypot(x - bay.wx, z - bay.wz) < 3.2) nearBay++;
      if (Math.abs(y - (WATER_Y + 0.025)) < 1e-4) shimmer++;
    }
    expect(nearBay).toBeGreaterThan(20);
    expect(shimmer).toBeGreaterThan(0);
    world.events = [];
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
