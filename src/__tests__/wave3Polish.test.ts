import { describe, expect, it, vi } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { stepCivilizationsTick } from '../sim/civAi.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import * as supplyChainMod from '../sim/supplyChain.ts';
import { stepScoutAndTensionTick } from '../sim/worldTension.ts';
import type { StructureType } from '../types.ts';

function placeReady(
  world: WorldState,
  civId: number,
  x: number,
  y: number,
  st: StructureType
): void {
  const t = world.tiles[y][x];
  t.elevation = 1;
  t.terrain = 'grass';
  t.ownerCivId = civId;
  t.structure = st;
  t.structureEra = 3;
  t.level = 2;
  t.maxHp = STRUCTURE_DEFS[st].maxHp;
  t.hp = t.maxHp;
  t.buildProgress = 100;
  t.powered = true;
  t.watered = true;
  t.waterPipe = true;
}

describe('Wave 3 — Post-PR #22 Review Polish & Sim Tightening (#8)', () => {
  it('reuses supplyChainReport on the post-tick evaluateCitySystems pass so retailStock drains once per tick', () => {
    const spy = vi.spyOn(supplyChainMod, 'evaluateSpatialSupplyChain');
    try {
      const world = new WorldState('living_pantheon', 808);
      const civ = world.getChosenCiv();
      civ.era = 3;
      const aliveCount = world.civs.filter((c) => c.isAlive).length;
      spy.mockClear();

      stepCivilizationsTick(world);

      // Exactly 1 call per living civ across the entire stepCivilizationsTick (not 2x per civ)
      expect(spy.mock.calls.length).toBeLessThanOrEqual(aliveCount);
      expect(civ.supplyChainReport).toBeDefined();

      // Explicit reuseSupplyChain option returns cached report without invoking evaluateSpatialSupplyChain again
      spy.mockClear();
      const cachedSys = evaluateCitySystems(world, { reuseBorders: true, reuseSupplyChain: true });
      expect(spy).not.toHaveBeenCalled();
      expect(cachedSys.get(civ.id)?.supplyChainPct).toBeGreaterThan(0);
      expect(civ.supplyChainReport?.spatialSupplyMult).toBeGreaterThan(0);
    } finally {
      spy.mockRestore();
    }
  });

  it('does not mark all 3D terrain chunks render-dirty when switching warfare pacing mode (F12)', () => {
    const world = new WorldState('living_pantheon', 809);
    const beforeDirty = world.renderDirtyVersion;
    world.setWarfarePacingMode('peaceful_builder');
    expect(world.warfarePacingMode).toBe('peaceful_builder');
    expect(world.renderDirtyVersion).toBe(beforeDirty);

    world.setWarfarePacingMode('mythic_trials');
    expect(world.warfarePacingMode).toBe('mythic_trials');
    expect(world.renderDirtyVersion).toBe(beforeDirty);
  });

  it('prevents stacked concurrent invasions when a manual trial is active as a 2-tick scout alert arrives (F10)', () => {
    const world = new WorldState('living_pantheon', 810);
    world.warfarePacingMode = 'mythic_trials';
    const chosen = world.getChosenCiv();
    chosen.era = 3;
    chosen.gold = 2400;
    world.totalTicks = 80;

    // Start an explicit invasion (manual trial)
    const manualInv = world.triggerInvasion('warband');
    expect(manualInv).not.toBeNull();
    expect(world.invasions.filter((i) => i.active).length).toBe(1);

    // Calling triggerInvasion again while active returns the existing active invasion rather than stacking a second
    const dupInv = world.triggerInvasion('titan_siege');
    expect(dupInv?.id).toBe(manualInv?.id);
    expect(world.invasions.filter((i) => i.active).length).toBe(1);

    // Arm a scout warning due to arrive on the next tick while manualInv is still active
    world.pendingScoutAlert = {
      id: 'scout_test_stack',
      kind: 'warband',
      direction: 'North',
      ticksUntilArrival: 1,
      estimatedStrength: 700,
    };
    const res = stepScoutAndTensionTick(world, false);
    expect(res).toBeNull();
    expect(world.invasions.filter((i) => i.active).length).toBe(1);
    expect(world.pendingScoutAlert?.ticksUntilArrival).toBe(1);

    // Once the active invasion is cleared, the deferred scout alert spawns cleanly on the next tick
    for (const uid of manualInv!.unitIds) {
      const u = world.units.find((x) => x.id === uid);
      if (u) u.hp = 0;
    }
    manualInv!.active = false;
    manualInv!.unitIds = [];
    const arrived = stepScoutAndTensionTick(world, false);
    expect(arrived).not.toBeNull();
    expect(world.pendingScoutAlert).toBeNull();
  });

  it('teaches Era 3+ AI cities under >=82% grid load to construct substations automatically (F2)', () => {
    const world = new WorldState('living_pantheon', 811);
    const aiCiv = world.civs.find((c) => c.id !== world.chosenCivId && c.isAlive)!;
    aiCiv.era = 3;
    aiCiv.autoBuild = true;
    aiCiv.wood = 400;
    aiCiv.stone = 400;
    aiCiv.gold = 900;
    aiCiv.residents = 48;
    aiCiv.population = 48;
    aiCiv.housingCap = 140;

    const cap = aiCiv.capital!;
    // Carve clean buildable land around AI capital with 1 power plant and heavy dense structures so load >= 82%
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -6; dx <= 6; dx++) {
        const tx = cap.x + dx;
        const ty = cap.y + dy;
        const t = world.tiles[ty]?.[tx];
        if (!t) continue;
        t.ownerCivId = aiCiv.id;
        t.elevation = 1;
        t.terrain = 'grass';
        t.waterPipe = true;
        if (tx === cap.x && ty === cap.y) {
          placeReady(world, aiCiv.id, tx, ty, 'town_hall');
        } else if (dy === 1 && dx >= -5 && dx <= 5) {
          placeReady(world, aiCiv.id, tx, ty, 'road');
        } else {
          t.structure = 'none';
          t.zone = 'none';
        }
      }
    }
    placeReady(world, aiCiv.id, cap.x - 5, cap.y, 'power_plant');
    for (let fx = -4; fx <= 0; fx++) {
      placeReady(world, aiCiv.id, cap.x + fx, cap.y - 3, 'farm');
    }
    // Place enough Era 3 high-tier lots along the road so powerLoadPct >= 82%
    const highDemandSpots = [-4, -3, -2, -1, 1, 2, 3, 4, 5];
    for (const dx of highDemandSpots) {
      placeReady(world, aiCiv.id, cap.x + dx, cap.y, 'factory');
      placeReady(world, aiCiv.id, cap.x + dx, cap.y + 2, 'office_tower');
    }
    for (let dx = -5; dx <= 5; dx++) {
      placeReady(world, aiCiv.id, cap.x + dx, cap.y + 3, 'road');
      placeReady(world, aiCiv.id, cap.x + dx, cap.y + 4, 'apartment');
      placeReady(world, aiCiv.id, cap.x + dx, cap.y - 2, 'emporium');
    }
    world.season = 'Winter';
    world.dayTime = 0.92;
    evaluateCitySystems(world);
    expect(aiCiv.utilityPeakReport?.powerLoadPct ?? 0).toBeGreaterThanOrEqual(82);

    for (let tick = 0; tick < 6; tick++) {
      world.totalTicks++;
      stepCivilizationsTick(world);
    }

    let substationCount = 0;
    for (const row of world.tiles) {
      for (const t of row) {
        if (t.ownerCivId === aiCiv.id && t.structure === 'substation') substationCount++;
      }
    }
    expect(substationCount).toBeGreaterThanOrEqual(1);
  });
});
