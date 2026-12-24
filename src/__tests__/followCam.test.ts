/**
 * Follow-cam (U7a): "Next" stays among the player's own vehicles and citizens. A rival's can still be followed by
 * clicking it.
 */
import { describe, expect, it } from 'vitest';
import { FollowCamController } from '../render/followCam.ts';
import type { UnitAgent, WorldContext } from '../types.ts';

const unit = (id: number, civId: number | null, role: UnitAgent['role'], over: Partial<UnitAgent> = {}): UnitAgent =>
  ({ id, civId, role, hp: 10, x: id, y: id, ...over }) as UnitAgent;

/** Civ 1 is the player. Rival and ownerless units sort ahead of and between the player's in role order. */
const city = (units: UnitAgent[]): WorldContext =>
  ({ chosenCivId: 1, units, transitLines: [] }) as unknown as WorldContext;

const mixed = (): WorldContext =>
  city([
    unit(1, 2, 'train'),
    unit(2, 1, 'bus'),
    unit(3, 2, 'bus'),
    unit(4, 1, 'freight_truck'),
    unit(5, null, 'trader'),
    unit(6, 1, 'villager'),
    unit(7, 1, 'villager', { hp: 0 }),
    unit(8, 2, 'villager'),
  ]);

const followed = (fc: FollowCamController): number | undefined =>
  fc.target?.kind === 'unit' ? fc.target.unitId : undefined;

describe('follow-cam Next', () => {
  it('Next stays in your city', () => {
    const state = mixed();
    const fc = new FollowCamController();
    fc.pickTarget(state);
    const visited = new Set<number>([followed(fc)!]);
    for (let i = 0; i < 12; i++) {
      expect(fc.cycleTarget(state, 1)).not.toBeNull();
      visited.add(followed(fc)!);
    }
    expect([...visited].sort()).toEqual([2, 4, 6]);
  });

  it('a clicked rival vehicle is still followed, and Next goes back to your own city', () => {
    const state = mixed();
    const fc = new FollowCamController();
    fc.followUnit(3); // what clicking it with Inspect does
    expect(fc.resolveTargetUnit(state)?.civId).toBe(2);
    expect(fc.getWorldCoord(state)).toEqual({ x: 3, y: 3 });

    fc.cycleTarget(state, 1);
    expect(followed(fc)).toBe(2);
  });

  it('with nothing of yours on the move, Next leaves the camera where it is', () => {
    const state = city([unit(1, 2, 'train'), unit(3, 2, 'bus'), unit(5, null, 'trader')]);
    const fc = new FollowCamController();
    fc.followUnit(3);
    expect(fc.cycleTarget(state, 1)).toBeNull();
    expect(followed(fc)).toBe(3);

    fc.followProcedural({ kind: 'car', x: 4, y: 0, z: 4 });
    expect(fc.cycleTarget(state, 1)).toBeNull();
    expect(fc.procedural?.kind).toBe('car');
    expect(fc.isActive).toBe(true);
  });

  it('Next from a clicked car or pedestrian picks one of your units', () => {
    const state = mixed();
    const fc = new FollowCamController();
    fc.followProcedural({ kind: 'car', x: 4, y: 0, z: 4 });
    fc.cycleTarget(state, 1);
    expect(fc.procedural).toBeNull();
    expect(followed(fc)).toBe(2);
  });
});
