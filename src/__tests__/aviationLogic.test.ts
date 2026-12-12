import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FLIGHT_GEOM,
  PLANE_CYCLE_SEC,
  PLANE_PHASES,
  PLANE_PHASE_SEC,
  createPlaneSample,
  planesForTier,
  samplePlane,
  type PlanePhase,
  type PlaneSample,
} from '../render3d/dynamic/aviationLogic.ts';
import {
  AVIATION_PLANE_CAP,
  AviationPlanes3D,
  buildAviationPlaneFarGeo,
  buildAviationPlaneGeo,
} from '../render3d/dynamic/aviation.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import { AIRFIELD_LAYOUT, airfieldLightSpots } from '../render3d/buildings/aviationBuildings.ts';
import { stampAirportDemo } from '../sim/aviationDemo.ts';
import { makeFlatAviationWorld } from './helpers/aviationWorld.ts';

const G = DEFAULT_FLIGHT_GEOM;
const STAND = AIRFIELD_LAYOUT.standU[1];

function finiteSample(s: PlaneSample): boolean {
  return [s.u, s.y, s.v, s.hu, s.hv, s.pitch, s.bank, s.phaseT].every(Number.isFinite);
}

describe('plane flight state machine', () => {
  it('flies a full cycle parked -> taxi_out -> takeoff -> circle -> landing -> taxi_in with no NaN', () => {
    const seen: PlanePhase[] = [];
    const s = createPlaneSample();
    let prevU = Number.NaN;
    let prevV = Number.NaN;
    let prevY = Number.NaN;
    let maxStep = 0;
    let maxY = 0;
    const steps = Math.round(PLANE_CYCLE_SEC / 0.02);
    for (let i = 0; i <= steps; i++) {
      samplePlane((i * PLANE_CYCLE_SEC) / steps, G, STAND, 0, s);
      expect(finiteSample(s)).toBe(true);
      expect(Math.hypot(s.hu, s.hv)).toBeCloseTo(1, 5);
      expect(s.y).toBeGreaterThanOrEqual(G.runwayY - 1e-9);
      if (seen[seen.length - 1] !== s.phase) seen.push(s.phase);
      if (Number.isFinite(prevU)) maxStep = Math.max(maxStep, Math.hypot(s.u - prevU, s.v - prevV, s.y - prevY));
      prevU = s.u;
      prevV = s.v;
      prevY = s.y;
      maxY = Math.max(maxY, s.y);
      if (s.phase === 'circle') expect(s.airborne).toBe(true);
      if (s.phase === 'parked' || s.phase === 'taxi_out' || s.phase === 'taxi_in') expect(s.airborne).toBe(false);
    }
    expect(seen).toEqual([...PLANE_PHASES, 'parked']);
    // Continuous path: no teleports between 20 ms samples (fastest leg is the circuit)
    expect(maxStep).toBeLessThan(0.12);
    expect(maxY).toBeCloseTo(G.cruiseY, 2);
  });

  it('returns to its parked stand, nose-in, and the loop closes', () => {
    const a = samplePlane(0, G, STAND, 0);
    expect(a.phase).toBe('parked');
    expect(a.u).toBeCloseTo(STAND, 9);
    expect(a.v).toBeCloseTo(G.apronV, 9);
    expect(a.hv).toBeCloseTo(1, 9);
    const endTaxiIn = samplePlane(PLANE_CYCLE_SEC - 1e-6, G, STAND, 0);
    expect(endTaxiIn.phase).toBe('taxi_in');
    expect(endTaxiIn.u).toBeCloseTo(STAND, 4);
    expect(endTaxiIn.v).toBeCloseTo(G.apronV, 4);
    expect(endTaxiIn.hv).toBeCloseTo(1, 4);
    const b = samplePlane(PLANE_CYCLE_SEC, G, STAND, 0);
    expect(b).toEqual(a);
  });

  it('is deterministic and phase durations add up to the cycle', () => {
    const total = PLANE_PHASES.reduce((acc, p) => acc + PLANE_PHASE_SEC[p], 0);
    expect(total).toBe(PLANE_CYCLE_SEC);
    for (const t of [0.3, 11.1, 17.9, 25.5, 40.2, 48.8, 123.4, -7.5]) {
      expect(samplePlane(t, G, STAND, 3.3)).toEqual(samplePlane(t, G, STAND, 3.3));
      const a = samplePlane(t, G, STAND, 0);
      const b = samplePlane(t + PLANE_CYCLE_SEC * 3, G, STAND, 0);
      expect(b.phase).toBe(a.phase);
      for (const k of ['u', 'y', 'v', 'hu', 'hv', 'pitch', 'bank'] as const) expect(b[k]).toBeCloseTo(a[k], 6);
    }
  });

  it('takes off and lands along the runway centreline, heading down the runway', () => {
    const s = createPlaneSample();
    const takeoffStart = PLANE_PHASE_SEC.parked + PLANE_PHASE_SEC.taxi_out;
    samplePlane(takeoffStart + 0.5, G, STAND, 0, s);
    expect(s.phase).toBe('takeoff');
    expect(s.v).toBeCloseTo(G.runwayV, 9);
    expect(s.hu).toBe(1);
    const landingStart = takeoffStart + PLANE_PHASE_SEC.takeoff + PLANE_PHASE_SEC.circle;
    samplePlane(landingStart + PLANE_PHASE_SEC.landing * 0.8, G, STAND, 0, s);
    expect(s.phase).toBe('landing');
    expect(s.v).toBeCloseTo(G.runwayV, 9);
    expect(s.y).toBeCloseTo(G.runwayY, 9);
    expect(Math.abs(s.u)).toBeLessThanOrEqual(G.runwayHalfU);
  });

  it('flies the circuit over the chosen side', () => {
    const s = createPlaneSample();
    const mid = PLANE_PHASE_SEC.parked + PLANE_PHASE_SEC.taxi_out + PLANE_PHASE_SEC.takeoff + PLANE_PHASE_SEC.circle / 2;
    samplePlane(mid, { ...G, circuitSide: -1 }, STAND, 0, s);
    expect(s.v).toBeLessThan(G.runwayV - 1);
    samplePlane(mid, { ...G, circuitSide: 1 }, STAND, 0, s);
    expect(s.v).toBeGreaterThan(G.runwayV + 1);
  });

  it('stays finite with broken inputs', () => {
    const bad = { ...G, runwayHalfU: Number.NaN, cruiseY: Number.POSITIVE_INFINITY, circuitRadius: -3, taxiV: Number.NaN };
    for (let t = 0; t < PLANE_CYCLE_SEC; t += 0.37) {
      expect(finiteSample(samplePlane(t, bad, Number.NaN, Number.NaN))).toBe(true);
    }
    expect(finiteSample(samplePlane(Number.NaN, G, STAND))).toBe(true);
  });

  it('runs one plane per tier, never more than the stands', () => {
    expect([0, 1, 2, 3, 7, -1, Number.NaN].map((t) => planesForTier(t, 3))).toEqual([0, 1, 2, 3, 3, 0, 0]);
    expect(planesForTier(3, 2)).toBe(2);
  });
});

function emisValues(geo: THREE.BufferGeometry): number[] {
  return Array.from(geo.getAttribute('aEmis').array as Float32Array);
}

class RecordingEmitter implements DynamicEmitter {
  lights = 0;
  emitVehicle(): void {}
  emitWake(): void {}
  emitTrailFromPoints(): void {}
  emitLight(): void {
    this.lights++;
  }
}

describe('plane render pool', () => {
  it('plane models carry nav lights only in the night-only emissive band', () => {
    for (const geo of [buildAviationPlaneGeo(), buildAviationPlaneFarGeo()]) {
      const e = emisValues(geo);
      const lit = e.filter((v) => v > 0);
      expect(lit.length).toBeGreaterThan(0);
      // Nav lights 1.05..2.85 (self-coloured, x night factor) and cabin windows 0.01..1.05 (x night factor):
      // nothing in the strobe or arcane bands that also show by day.
      expect(lit.every((v) => v <= 2.85)).toBe(true);
      expect(e.filter((v) => v > 1.05).length).toBeGreaterThanOrEqual(2 * 6 * 2 * 3);
      const pos = geo.getAttribute('position').array as Float32Array;
      expect(Array.from(pos).every(Number.isFinite)).toBe(true);
    }
    const nearTris = buildAviationPlaneGeo().getAttribute('position').count / 3;
    const farTris = buildAviationPlaneFarGeo().getAttribute('position').count / 3;
    expect(farTris).toBeLessThan(nearTris);
    expect(nearTris).toBe(240);
    expect(farTris).toBe(60);
  });

  it('instances tier planes per airport in a fixed pool, culls far away, uses the far model at far zoom', () => {
    const w = makeFlatAviationWorld(3);
    stampAirportDemo(w, 40, 40, 3);
    stampAirportDemo(w, 60, 60, 1);
    const root = new THREE.Group();
    const pool = new AviationPlanes3D(root);
    const em = new RecordingEmitter();
    const meshes = root.getObjectByName('aviation-planes-3d')!.children as THREE.InstancedMesh[];
    expect(meshes).toHaveLength(3); // near, far and the [review-fix] blob-shadow pool
    expect(meshes.map((m) => m.name).sort()).toEqual(['aviation-plane-shadows', 'aviation-planes-far', 'aviation-planes-near']);
    for (const m of meshes) expect(m.instanceMatrix.count).toBe(AVIATION_PLANE_CAP);

    pool.update(w, 1, 0, 50, 50, 40, em);
    expect(pool.getSites().map((s) => s.planes).sort()).toEqual([1, 3]);
    expect(pool.getActiveCounts().near + pool.getActiveCounts().far).toBe(4);
    const near = meshes.find((m) => m.name === 'aviation-planes-near')!;
    expect(near.visible).toBe(true);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < near.count; i++) {
      near.getMatrixAt(i, m4);
      expect(m4.elements.every(Number.isFinite)).toBe(true);
    }

    // Far zoom: same planes, far model
    pool.update(w, 2, 0, 50, 50, 40, em, true);
    expect(pool.getActiveCounts().near).toBe(0);
    expect(pool.getActiveCounts().far).toBe(4);

    // Camera far away: culled, meshes hidden
    pool.update(w, 3, 0, 200, 200, 20, em);
    expect(pool.getActiveCounts().near + pool.getActiveCounts().far).toBe(0);
    for (const m of meshes) {
      expect(m.count).toBe(0);
      expect(m.visible).toBe(false);
    }
    pool.dispose();
  });

  it('flashes strobes and beacons only at night, and an unpowered airfield flies nothing', () => {
    const w = makeFlatAviationWorld(3);
    stampAirportDemo(w, 40, 40, 3);
    const pool = new AviationPlanes3D(new THREE.Group());
    const day = new RecordingEmitter();
    const night = new RecordingEmitter();
    for (let t = 0; t < PLANE_CYCLE_SEC; t += 0.1) {
      pool.update(w, t, 0, 42, 42, 40, day);
      pool.update(w, t, 1, 42, 42, 40, night);
    }
    expect(day.lights).toBe(0);
    expect(night.lights).toBeGreaterThan(0);
    // [review-fix] the runway / threshold / connector lights are emitted at night as dots: 24 edge + 6 green + 4 blue
    expect(airfieldLightSpots()).toHaveLength(34);

    w.tiles[40][40].powered = false;
    pool.update(w, 500, 1, 42, 42, 40, night);
    expect(pool.getActiveCounts().near + pool.getActiveCounts().far).toBe(0);
    pool.dispose();
  });
});
