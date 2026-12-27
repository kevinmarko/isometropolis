import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  RELIEF_CONFIG,
  RELIEF_DURATION_TICKS,
  getRestorableDisasterLosses,
  recordDisasterLoss,
  stepTemporaryReliefTick,
} from '../sim/disasterRecovery.ts';
import { commitDraftPlan } from '../sim/draftPlan.ts';
import { DISASTER_RELIEF_GRACE_TICKS, canIssueDisasterReliefBond, issueBond, tickBondsForCiv } from '../sim/finance.ts';
import { stepHomelessnessTick } from '../sim/homelessness.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { getServiceStrength } from '../sim/serviceCapacity.ts';

describe('post-disaster recovery loop', () => {
  it('records disaster losses (not manual bulldozes), stages ghosts, commits atomically over rubble, and supports undo', () => {
    const world = new WorldState('archipelago_realms', 71);
    const civ = world.getChosenCiv();
    civ.era = 2;
    civ.gold = 1000;
    civ.wood = 200;
    civ.stone = 200;
    world.infiniteMana = false;

    const tile = world.tiles[50][50];
    tile.terrain = 'grass';
    tile.elevation = 1;
    tile.ownerCivId = civ.id;
    tile.structure = 'park';
    tile.buildProgress = 100;
    tile.hp = 100;
    tile.maxHp = 100;

    // Manual bulldoze does not create a disaster loss record.
    world.destroyStructureAt(50, 50, false);
    expect(getRestorableDisasterLosses(world, civ.id).length).toBe(0);

    // Simulated disaster destruction leaves collapsed ruins and records a loss.
    tile.structure = 'hospital';
    tile.buildProgress = 100;
    recordDisasterLoss(world, tile, 'earthquake');
    tile.structure = 'ruins';
    tile.ruinKind = 'collapsed';
    tile.hp = 0;

    const losses = getRestorableDisasterLosses(world, civ.id);
    expect(losses.length).toBe(1);
    expect(losses[0].structure).toBe('hospital');

    const staged = world.stageDisasterRebuild(civ.id);
    expect(staged.stagedCount).toBe(1);
    expect(world.draftPlan.active).toBe(true);

    const committed = commitDraftPlan(world, world.draftPlan);
    expect(committed.ok).toBe(true);
    expect(world.tiles[50][50].structure).toBe('hospital');

    // One undo reverses the rebuild back to rubble.
    world.undo();
    expect(world.tiles[50][50].structure).toBe('ruins');
    expect(world.tiles[50][50].ruinKind).toBe('collapsed');
  });

  it('issues Emergency Relief Bonds even at Junk rating with a 12-tick grace period (max 1 active)', () => {
    const world = new WorldState('archipelago_realms', 73);
    const civ = world.getChosenCiv();
    civ.gold = 5;
    civ.health = 20;
    civ.population = 100;

    // Ineligible when no disaster occurred and no losses/ruins exist.
    expect(canIssueDisasterReliefBond(world, civ)).toBe(false);

    // Eligible after a disaster loss, even with Junk credit rating.
    const t = world.tiles[52][52];
    t.ownerCivId = civ.id;
    t.structure = 'ruins';
    t.ruinKind = 'collapsed';
    expect(canIssueDisasterReliefBond(world, civ)).toBe(true);

    const goldBefore = civ.gold;
    const res = issueBond(world, 'disaster_relief');
    expect(res.ok).toBe(true);
    expect(res.bond?.graceTicks).toBe(DISASTER_RELIEF_GRACE_TICKS);
    expect(res.bond?.interestRatePct).toBe(2);
    expect(civ.gold).toBe(goldBefore + 600);

    // Second relief bond blocked while one is active.
    expect(canIssueDisasterReliefBond(world, civ)).toBe(false);

    // During grace period, 0 payment is charged and remainingTicks does not tick down.
    const goldAtIssue = civ.gold;
    const remAtIssue = res.bond!.remainingTicks;
    expect(tickBondsForCiv(civ)).toBe(0);
    expect(civ.gold).toBe(goldAtIssue);
    expect(res.bond!.graceTicks).toBe(DISASTER_RELIEF_GRACE_TICKS - 1);
    expect(res.bond!.remainingTicks).toBe(remAtIssue);

    // After grace expires, normal repayment begins.
    res.bond!.graceTicks = 0;
    expect(tickBondsForCiv(civ)).toBeGreaterThan(0);
    expect(res.bond!.remainingTicks).toBe(remAtIssue - 1);
  });

  it('temp_shelter adds 120 emergency beds and field_hospital adds health coverage + cures plague + expires', () => {
    const world = new WorldState('archipelago_realms', 79);
    const civ = world.getChosenCiv();
    civ.era = 2;
    civ.gold = 500;
    civ.population = 120;
    civ.homelessCount = 40;
    const owned: (typeof world.tiles)[0] = [];
    for (let y = 48; y <= 56; y++) {
      for (let x = 48; x <= 56; x++) {
        const t = world.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.ownerCivId = civ.id;
        t.structure = 'none';
        t.buildProgress = 100;
        t.powered = true;
        t.watered = true;
        t.roadConnected = true;
        owned.push(t);
      }
    }
    world.tiles[50][50].structure = 'house';
    world.tiles[50][50].level = 2;
    world.tiles[50][50].plagueTimer = 6;

    const shelterRes = world.deployTemporaryRelief('temp_shelter', { x: 51, y: 50 }, civ.id);
    expect(shelterRes.ok).toBe(true);
    const homeRep = stepHomelessnessTick(world, civ, owned, true);
    expect(homeRep.shelterCapacity).toBeGreaterThanOrEqual(RELIEF_CONFIG.temp_shelter.beds);

    const hospRes = world.deployTemporaryRelief('field_hospital', { x: 50, y: 51 }, civ.id);
    expect(hospRes.ok).toBe(true);
    evaluateCitySystems(world, { reuseBorders: true });
    expect(getServiceStrength(world, 'health', 50, 50)).toBeGreaterThan(0);

    stepTemporaryReliefTick(world);
    expect(world.tiles[50][50].plagueTimer).toBeLessThan(6);

    // Expire after RELIEF_DURATION_TICKS.
    for (let i = 0; i < RELIEF_DURATION_TICKS; i++) stepTemporaryReliefTick(world);
    expect(world.reliefDeployments.length).toBe(0);
  });

  it('persists disasterLosses and reliefDeployments across compact/snapshot saves and handles old saves', () => {
    const world = new WorldState('archipelago_realms', 83);
    const civ = world.getChosenCiv();
    civ.gold = 500;
    const t = world.tiles[50][50];
    t.terrain = 'grass';
    t.elevation = 1;
    t.ownerCivId = civ.id;
    t.structure = 'park';
    t.buildProgress = 100;
    recordDisasterLoss(world, t, 'fire');
    t.structure = 'ruins';
    t.ruinKind = 'collapsed';
    const rel = world.deployTemporaryRelief('temp_shelter', { x: 51, y: 50 }, civ.id);
    expect(rel.ok).toBe(true);

    const loaded = WorldState.deserialize(world.serialize());
    expect(loaded.disasterLosses.length).toBe(1);
    expect(loaded.disasterLosses[0].structure).toBe('park');
    expect(loaded.reliefDeployments.length).toBe(1);
    expect(loaded.reliefDeployments[0].kind).toBe('temp_shelter');

    const parsed = JSON.parse(world.serialize());
    delete parsed.disasterLosses;
    delete parsed.reliefDeployments;
    const legacy = WorldState.deserialize(JSON.stringify(parsed));
    expect(legacy.disasterLosses).toEqual([]);
    expect(legacy.reliefDeployments).toEqual([]);
  });
});
