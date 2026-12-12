import { describe, expect, it } from 'vitest';
import { isCombatUnitRole, isMunicipalVehicleRole } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { isRepairDepot, responderRoleFor } from '../sim/incidents.ts';
import { createArchetypeGeometries } from '../render3d/dynamic/models.ts';
import { ARCHETYPE_IDS, ARCHETYPE_TINTABLE, POOL_CAPS } from '../render3d/dynamic/types.ts';
import { VEHICLE_LIGHTS } from '../render3d/dynamic/vehicleLights.ts';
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

  it('has its own vehicle model with an amber light bar in the strobe bands, a pool and lights', () => {
    expect(ARCHETYPE_IDS).toContain('repair_crew');
    expect(POOL_CAPS.repair_crew).toBeGreaterThan(0);
    expect(ARCHETYPE_TINTABLE.repair_crew).toBe(false);
    expect(VEHICLE_LIGHTS.repair_crew).toBeDefined();
    const geo = createArchetypeGeometries().repair_crew;
    expect(geo.getAttribute('position').count).toBeGreaterThan(0);
    const emis = geo.getAttribute('aEmis');
    let strobeA = 0;
    let strobeB = 0;
    for (let i = 0; i < emis.count; i++) {
      const e = emis.getX(i);
      if (e > 2.85 && e <= 3.7) strobeA++;
      else if (e > 3.7 && e <= 4.5) strobeB++;
    }
    // both halves of the bar, flashing in antiphase
    expect(strobeA).toBeGreaterThan(0);
    expect(strobeB).toBeGreaterThan(0);
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    expect(bb.max.x - bb.min.x).toBeLessThan(0.3);
    expect(bb.max.z - bb.min.z).toBeLessThan(0.4);
  });

  it('ambulance and fire engine light bars alternate (one half in each strobe band)', () => {
    const geos = createArchetypeGeometries();
    for (const id of ['medic_cart', 'fire_engine'] as const) {
      const emis = geos[id].getAttribute('aEmis');
      let a = 0;
      let b = 0;
      for (let i = 0; i < emis.count; i++) {
        const e = emis.getX(i);
        if (e > 2.85 && e <= 3.7) a++;
        else if (e > 3.7 && e <= 4.5) b++;
      }
      expect(a).toBeGreaterThan(0);
      expect(b).toBeGreaterThan(0);
    }
  });
});
