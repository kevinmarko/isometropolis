import { describe, expect, it } from 'vitest';
import { isCombatUnitRole, isMunicipalVehicleRole } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { isRepairDepot, responderRoleFor } from '../sim/incidents.ts';
import { createArchetypeGeometries } from '../render3d/dynamic/models.ts';
import { ARCHETYPE_IDS, ARCHETYPE_TINTABLE, POOL_CAPS } from '../render3d/dynamic/types.ts';
import { VEHICLE_LIGHTS } from '../render3d/dynamic/vehicleLights.ts';
import { EMERGENCY_BARS, EMERGENCY_DOT_SIZE, emergencyPhaseA, emitEmergencyBar, isRespondingUnit } from '../render3d/dynamic/emergencyLights.ts';
import { LIGHT_BEACON_MIN_SIZE } from '../render3d/dynamic/materials.ts';
import type { DynamicEmitter } from '../render3d/dynamic/types.ts';
import type { UnitAgent } from '../types.ts';

function repairCrew(world: WorldState, x: number, y: number): UnitAgent {
  const civ = world.getChosenCiv();
  return world.spawnUnit({
    role: 'repair_crew',
    civId: civ.id,
    x: x + 0.5,
    y: y + 0.5,
    tx: x + 0.5,
    ty: y + 0.5,
    state: 'idle',
    homeX: x,
    homeY: y,
    carryType: 'none',
    carryAmount: 0,
    hp: 95,
    maxHp: 95,
    attack: 0,
    cooldown: 0,
    era: civ.era,
    animPhase: 1,
    stateTimer: 0.1,
  });
}

describe('repair_crew unit role', () => {
  it('is a municipal vehicle, never a combat unit, and answers blackouts and floods', () => {
    expect(isMunicipalVehicleRole('repair_crew')).toBe(true);
    expect(isCombatUnitRole('repair_crew')).toBe(false);
    expect(responderRoleFor('blackout')).toBe('repair_crew');
    expect(responderRoleFor('flood')).toBe('repair_crew');
    expect(responderRoleFor('medical')).toBe('medic_cart');
    expect(responderRoleFor('fire')).toBe('fire_engine');
    expect(responderRoleFor('crime')).toBe('police_car');
    expect(isRepairDepot('substation')).toBe(true);
    expect(isRepairDepot('town_hall')).toBe(true);
    expect(isRepairDepot('house')).toBe(false);
  });

  it('does not count as a citizen', () => {
    const w = new WorldState();
    w.recalculatePopulation();
    const before = w.getChosenCiv().population;
    repairCrew(w, 60, 60);
    repairCrew(w, 61, 60);
    w.recalculatePopulation();
    expect(w.getChosenCiv().population).toBe(before);
  });

  it('survives save and load', () => {
    const w = new WorldState();
    const u = repairCrew(w, 60, 60);
    const loaded = WorldState.deserialize(w.serialize());
    const lu = loaded.units.find((o) => o.id === u.id);
    expect(lu?.role).toBe('repair_crew');
    expect(lu?.homeX).toBe(60);
    const snap = JSON.parse(JSON.stringify(w.toSnapshot()));
    const w2 = new WorldState();
    w2.restoreFromSnapshot(snap, true);
    expect(w2.units.some((o) => o.id === u.id && o.role === 'repair_crew')).toBe(true);
  });

  it('has its own vehicle model with an unlit amber light bar, a pool and lights', () => {
    expect(ARCHETYPE_IDS).toContain('repair_crew');
    expect(POOL_CAPS.repair_crew).toBeGreaterThan(0);
    expect(ARCHETYPE_TINTABLE.repair_crew).toBe(false);
    expect(VEHICLE_LIGHTS.repair_crew).toBeDefined();
    const geo = createArchetypeGeometries().repair_crew;
    expect(geo.getAttribute('position').count).toBeGreaterThan(0);
    // [review-fix] the bar no longer strobes by itself (a parked crew must not flash): nothing in the strobe bands
    const emis = geo.getAttribute('aEmis');
    for (let i = 0; i < emis.count; i++) expect(emis.getX(i) > 2.85 && emis.getX(i) <= 4.5).toBe(false);
    expect(EMERGENCY_BARS.repair_crew).toBeDefined();
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    expect(bb.max.x - bb.min.x).toBeLessThan(0.3);
    expect(bb.max.z - bb.min.z).toBeLessThan(0.4);
  });

  it('ambulance and fire engine bars are unlit lenses; the flash is a glow dot only while responding', () => {
    const geos = createArchetypeGeometries();
    for (const id of ['medic_cart', 'fire_engine'] as const) {
      const emis = geos[id].getAttribute('aEmis');
      for (let i = 0; i < emis.count; i++) expect(emis.getX(i) > 2.85 && emis.getX(i) <= 4.5).toBe(false);
      expect(EMERGENCY_BARS[id]).toBeDefined();
    }
    // police keep the strobing bar on the code-3 model only
    expect(EMERGENCY_BARS.police_car_code3).toBeDefined();
    expect(EMERGENCY_BARS.police_car).toBeUndefined();
  });

  it('emits one beacon-sized, alternating dot per responding emergency vehicle and none for others', () => {
    const dots: Array<{ x: number; y: number; z: number; r: number; g: number; b: number; size: number }> = [];
    const em = {
      emitVehicle() {},
      emitWake() {},
      emitTrailFromPoints() {},
      emitLight(x: number, y: number, z: number, r: number, g: number, b: number, size: number) {
        dots.push({ x, y, z, r, g, b, size });
      },
    } as DynamicEmitter;
    expect(isRespondingUnit(undefined)).toBe(false);
    expect(isRespondingUnit(7)).toBe(true);
    expect(EMERGENCY_DOT_SIZE).toBeGreaterThan(LIGHT_BEACON_MIN_SIZE);
    expect(emitEmergencyBar(em, 'sedan', 0, 0, 0, 0, 1, 0)).toBe(0);
    expect(emitEmergencyBar(em, 'police_car', 0, 0, 0, 0, 1, 0)).toBe(0);
    expect(dots).toHaveLength(0);
    // find one time on each phase of the strobe
    const tA = 0.05;
    const tB = Math.PI / 16 + 0.05;
    expect(emergencyPhaseA(tA)).toBe(true);
    expect(emergencyPhaseA(tB)).toBe(false);
    expect(emitEmergencyBar(em, 'police_car_code3', 10, 1, 20, 0, 1, tA)).toBe(1);
    expect(emitEmergencyBar(em, 'police_car_code3', 10, 1, 20, 0, 1, tB)).toBe(1);
    expect(dots[0].r).toBeGreaterThan(dots[0].b); // red phase
    expect(dots[1].b).toBeGreaterThan(dots[1].r); // blue phase
    expect(dots[0].x).not.toBeCloseTo(dots[1].x, 4); // the two lenses sit on opposite sides
    for (const d of dots) {
      expect(d.size).toBe(EMERGENCY_DOT_SIZE);
      expect(d.y).toBeGreaterThan(1);
    }
    expect(emitEmergencyBar(em, 'repair_crew', 0, 0, 0, 1, 0, tA)).toBe(1);
    expect(dots[2].r).toBeGreaterThan(dots[2].b); // amber
  });
});
