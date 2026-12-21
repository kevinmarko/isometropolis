/**
 * Road-vehicle lights: pure decision helpers (brake hold, turn-signal side, blink, night level), the per-archetype
 * light table, the LightDotPool cap/reset, and emitVehicleLights output.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LightDotPool, MAX_LIGHT_DOTS, lightDotViewWidth } from '../render3d/dynamic/lightDots.ts';
import { disposeDynamicMaterials } from '../render3d/dynamic/materials.ts';
import { emitVehicleLights } from '../render3d/dynamic/traffic.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import {
  BRAKE_HOLD_SEC,
  VEHICLE_LIGHTS,
  blinkOn,
  isBraking,
  nextBrakeHold,
  nightLightLevel,
  turnSignalSide,
} from '../render3d/dynamic/vehicleLights.ts';

afterEach(() => disposeDynamicMaterials());

describe('turnSignalSide', () => {
  it('is 0 for straight travel and gentle bends', () => {
    expect(turnSignalSide(0, 1, 0, 1)).toBe(0);
    const a = (20 * Math.PI) / 180;
    expect(turnSignalSide(0, 1, Math.sin(a), Math.cos(a))).toBe(0);
  });
  it('detects right and left 90 degree turns using the right normal (-dz, dx)', () => {
    // Heading +z: right normal is (-1, 0).
    expect(turnSignalSide(0, 1, -1, 0)).toBe(1);
    expect(turnSignalSide(0, 1, 1, 0)).toBe(-1);
    // Heading +x: right normal is (0, 1).
    expect(turnSignalSide(1, 0, 0, 1)).toBe(1);
    expect(turnSignalSide(1, 0, 0, -1)).toBe(-1);
  });
  it('triggers just past 35 degrees but not just under', () => {
    const under = (34 * Math.PI) / 180;
    const over = (36 * Math.PI) / 180;
    expect(turnSignalSide(0, 1, -Math.sin(under), Math.cos(under))).toBe(0);
    expect(turnSignalSide(0, 1, -Math.sin(over), Math.cos(over))).toBe(1);
  });
  it('ignores degenerate headings', () => {
    expect(turnSignalSide(0, 0, 1, 0)).toBe(0);
    expect(turnSignalSide(1, 0, 0, 0)).toBe(0);
  });
});

describe('brake state', () => {
  it('brakes while shedding speed toward a lower target, not while cruising or accelerating', () => {
    expect(isBraking(2, 1.9, 0.5, false, 0.1)).toBe(true);
    expect(isBraking(2, 2, 2, false, 0.1)).toBe(false);
    expect(isBraking(1, 1.2, 2, false, 0.1)).toBe(false);
  });
  it('brakes when stopped and held by a signal or car ahead, not when stopped and free', () => {
    expect(isBraking(0, 0, 0, true, 0.016)).toBe(true);
    expect(isBraking(0, 0, 2, false, 0.016)).toBe(false);
  });
  it('holds the lamps for ~0.35 s after braking ends, then clears', () => {
    let hold = nextBrakeHold(0, 0.016, true);
    expect(hold).toBe(BRAKE_HOLD_SEC);
    let t = 0;
    while (hold > 0) {
      hold = nextBrakeHold(hold, 0.05, false);
      t += 0.05;
      expect(t).toBeLessThan(1);
    }
    expect(t).toBeGreaterThanOrEqual(BRAKE_HOLD_SEC - 0.05);
    expect(nextBrakeHold(0, 0.05, false)).toBe(0);
  });
});

describe('blink and night level', () => {
  it('blinks at 1.5 Hz with a 50 percent duty cycle and a per-car phase', () => {
    let on = 0;
    const N = 3000;
    for (let i = 0; i < N; i++) if (blinkOn(i * 0.01, 0)) on++;
    expect(on / N).toBeGreaterThan(0.48);
    expect(on / N).toBeLessThan(0.52);
    // Period 1/1.5 s: on at 0, off at a third of a second, on again after one period.
    expect(blinkOn(0, 0)).toBe(true);
    expect(blinkOn(1 / 3, 0)).toBe(false);
    expect(blinkOn(2 / 3, 0)).toBe(true);
    expect(blinkOn(0, 0.5)).toBe(false);
  });
  it('fades headlights in between nightFactor 0.2 and 0.55', () => {
    expect(nightLightLevel(0)).toBe(0);
    expect(nightLightLevel(0.2)).toBe(0);
    expect(nightLightLevel(0.4)).toBeGreaterThan(0);
    expect(nightLightLevel(0.4)).toBeLessThan(1);
    expect(nightLightLevel(0.6)).toBe(1);
  });
});

describe('VEHICLE_LIGHTS table', () => {
  it('puts lamps at the model ends, above the road, behind/ahead of the origin', () => {
    for (const id of ['sedan', 'taxi', 'van', 'delivery_van', 'truck', 'bus'] as const) {
      const s = VEHICLE_LIGHTS[id]!;
      expect(s.front).toBeGreaterThan(0.05);
      expect(s.rear).toBeLessThan(-0.05);
      expect(s.corner).toBeGreaterThan(s.lx);
      expect(s.y).toBeGreaterThan(0.02);
    }
    // sedan: (0.059 + 0.002 + 0.003) * 1.5 = 0.096
    expect(VEHICLE_LIGHTS.sedan!.front).toBeCloseTo(0.096, 4);
    expect(VEHICLE_LIGHTS.cart).toBeUndefined();
  });
});

describe('LightDotPool', () => {
  it('caps at MAX_LIGHT_DOTS, resets, and commits the used count', () => {
    const root = new THREE.Group();
    const pool = new LightDotPool(root);
    expect(pool.mesh.visible).toBe(false);
    for (let i = 0; i < MAX_LIGHT_DOTS + 50; i++) pool.add(i, 1, 2, 3, 0.5, 0.25, 0.02);
    expect(pool.count).toBe(MAX_LIGHT_DOTS);
    pool.commit();
    expect(pool.mesh.count).toBe(MAX_LIGHT_DOTS);
    expect(pool.mesh.visible).toBe(true);

    pool.reset();
    expect(pool.count).toBe(0);
    pool.add(5, 6, 7, 1, 2, 3, 0.04);
    pool.commit();
    expect(pool.mesh.count).toBe(1);
    const m = new THREE.Matrix4();
    pool.mesh.getMatrixAt(0, m);
    const p = new THREE.Vector3().setFromMatrixPosition(m);
    expect([p.x, p.y, p.z]).toEqual([5, 6, 7]);
    expect(m.elements[0]).toBeCloseTo(0.04, 6);
    expect(Array.from(pool.mesh.instanceColor!.array.slice(0, 3))).toEqual([1, 2, 3]);

    pool.reset();
    pool.commit();
    expect(pool.mesh.visible).toBe(false);
    pool.dispose();
    expect(root.children.length).toBe(0);
  });

  it('lightDotViewWidth uses logical CSS width on 2x Retina and falls back when cssWidth is 0', () => {
    expect(lightDotViewWidth(1440, 2880, 2880)).toBe(1440);
    expect(lightDotViewWidth(1440, 1440, 1440)).toBe(1440);
    expect(lightDotViewWidth(0, 2880, 1440)).toBe(2880);
    expect(lightDotViewWidth(0, undefined, 1440)).toBe(1440);
  });
});

describe('emitVehicleLights', () => {
  interface Dot {
    x: number;
    y: number;
    z: number;
    r: number;
    g: number;
    b: number;
  }
  const collect = (): { em: DynamicEmitter; dots: Dot[] } => {
    const dots: Dot[] = [];
    const em: DynamicEmitter = {
      emitVehicle() {},
      emitWake() {},
      emitTrailFromPoints() {},
      emitLight(x, y, z, r, g, b) {
        dots.push({ x, y, z, r, g, b });
      },
    };
    return { em, dots };
  };
  const sedan = VEHICLE_LIGHTS.sedan!;

  it('emits nothing for a coasting car by day', () => {
    const { em, dots } = collect();
    emitVehicleLights(em, { brakeHold: 0, signalPhase: 0 }, sedan, 0, 0, 0, 0, 0, 1, 0, 1, 0);
    expect(dots.length).toBe(0);
  });

  it('emits two red brake dots at the rear when braking, by day', () => {
    const { em, dots } = collect();
    emitVehicleLights(em, { brakeHold: 0.2, signalPhase: 0 }, sedan, 0, 0, 0, 0, 0, 1, 0, 1, 0);
    expect(dots.length).toBe(2);
    for (const d of dots) {
      expect(d.z).toBeCloseTo(sedan.rear, 5);
      expect(d.r).toBeGreaterThan(2);
      expect(d.g).toBeLessThan(0.5);
    }
  });

  it('shows brighter brake lamps than night tail lamps, plus headlights at night', () => {
    const night = collect();
    emitVehicleLights(night.em, { brakeHold: 0, signalPhase: 0 }, sedan, 0, 0, 0, 0, 0, 1, 0, 1, 1);
    const brake = collect();
    emitVehicleLights(brake.em, { brakeHold: 0.2, signalPhase: 0 }, sedan, 0, 0, 0, 0, 0, 1, 0, 1, 1);
    expect(night.dots.length).toBe(4); // 2 tail + 2 head
    expect(brake.dots.length).toBe(4);
    const tail = night.dots.find((d) => d.z < 0)!;
    const stop = brake.dots.find((d) => d.z < 0)!;
    expect(stop.r).toBeGreaterThan(tail.r * 2);
    const head = night.dots.filter((d) => d.z > 0);
    expect(head.length).toBe(2);
    expect(head[0].r).toBeGreaterThan(2);
    expect(head[0].b).toBeGreaterThan(1);
  });

  it('blinks amber on the turning side only (heading +z, right normal -x)', () => {
    const right = collect();
    emitVehicleLights(right.em, { brakeHold: 0, signalPhase: 0 }, sedan, 0, 0, 0, 0, 0, 1, 1, 0, 0);
    expect(right.dots.length).toBe(2);
    for (const d of right.dots) {
      expect(d.x).toBeCloseTo(-sedan.corner, 5);
      expect(d.r).toBeGreaterThan(d.g);
      expect(d.b).toBeLessThan(0.2);
    }
    const left = collect();
    emitVehicleLights(left.em, { brakeHold: 0, signalPhase: 0 }, sedan, 0, 0, 0, 0, 0, 1, -1, 0, 0);
    for (const d of left.dots) expect(d.x).toBeCloseTo(sedan.corner, 5);
    // Off half of the blink cycle: nothing.
    const off = collect();
    emitVehicleLights(off.em, { brakeHold: 0, signalPhase: 0 }, sedan, 0, 0, 0, 0, 0, 1, 1, 1 / 3, 0);
    expect(off.dots.length).toBe(0);
  });
});
