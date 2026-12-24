import { describe, expect, it } from 'vitest';
import { RUNWAY_LIGHT_SIZE } from '../render3d/dynamic/aviation.ts';
import { EMERGENCY_DOT_SIZE } from '../render3d/dynamic/emergencyLights.ts';
import { LIGHT_LAMP_HALO_PX, LIGHT_LAMP_MAX_SIZE, LIGHT_BEACON_HALO_PX } from '../render3d/dynamic/materials.ts';
import { emitVehicleLights } from '../render3d/dynamic/traffic.ts';
import { VEHICLE_LIGHTS } from '../render3d/dynamic/vehicleLights.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';

/**
 * Light dots come in two pixel-floor tiers: car lamps (small floor, so a quiet road at wide zoom shows specks, not
 * glowing orbs) and beacons (full floor). The tiers are told apart by world size, so the sizes must not drift across.
 */
describe('light dot tiers', () => {
  it('car lamps at night stay usable (over 0.03) and under the lamp ceiling', () => {
    const sizes: number[] = [];
    const em: DynamicEmitter = {
      emitVehicle() {},
      emitWake() {},
      emitTrailFromPoints() {},
      emitLight: (_x, _y, _z, _r, _g, _b, size) => sizes.push(size),
      emitHeadlightPool() {},
    };
    emitVehicleLights(em, { brakeHold: 0.2, signalPhase: 0 }, VEHICLE_LIGHTS.sedan!, 0, 0, 0, 0, 0, 1, 0, 1, 1); // braking
    emitVehicleLights(em, { brakeHold: 0, signalPhase: 0 }, VEHICLE_LIGHTS.sedan!, 0, 0, 0, 0, 0, 1, 0, 1, 1); // cruising
    expect(sizes.length).toBe(8);
    for (const s of sizes) {
      expect(s).toBeGreaterThan(0.03);
      expect(s).toBeLessThanOrEqual(LIGHT_LAMP_MAX_SIZE);
    }
  });

  it('strobes and runway lights stay above the lamp ceiling, so they keep the full beacon floor', () => {
    expect(EMERGENCY_DOT_SIZE).toBeGreaterThan(LIGHT_LAMP_MAX_SIZE + 0.001);
    expect(RUNWAY_LIGHT_SIZE).toBeGreaterThan(LIGHT_LAMP_MAX_SIZE + 0.001);
  });

  it('the lamp halo floor is clearly smaller than the beacon halo floor', () => {
    expect(LIGHT_LAMP_HALO_PX).toBeLessThan(LIGHT_BEACON_HALO_PX * 0.6);
  });
});
