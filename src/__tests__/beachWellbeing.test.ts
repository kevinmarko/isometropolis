import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { PARK_STYLE_DEFS } from '../sim/constants.ts';
import { OX, OY, resetPatch } from './helpers/render3dProbe.ts';

/** A strip of owned sand with sea to the south, optionally with a boardwalk on every sand tile. */
function shore(boardwalks: number): { world: WorldState; civ: ReturnType<WorldState['getChosenCiv']> } {
  const world = new WorldState('living_pantheon', 2026);
  const civ = world.getChosenCiv();
  resetPatch(world);
  for (let dx = 0; dx < 6; dx++) {
    const sand = world.tiles[OY][OX + dx];
    sand.elevation = 1;
    sand.terrain = 'sand';
    sand.ownerCivId = civ.id;
    const sea = world.tiles[OY + 1][OX + dx];
    sea.elevation = 0;
    sea.terrain = 'water';
    sea.structure = 'none';
    if (dx < boardwalks) {
      sand.structure = 'park';
      sand.parkStyle = 'beach_boardwalk';
      sand.buildProgress = 100;
      sand.structureEra = 1;
    }
  }
  return { world, civ };
}

describe('Beach Boardwalk citizen well-being and Land Value', () => {
  it('the boardwalk adds 22 land value, so +28 on the shore with the coastal bonus', () => {
    expect(PARK_STYLE_DEFS.beach_boardwalk.landValue + 6).toBe(28);
  });

  it('coastal boardwalks add well-being, more of them add more, and it resets every pass', () => {
    const none = shore(0);
    evaluateCitySystems(none.world);
    expect(none.civ.beachWellbeing ?? 0).toBe(0);

    const one = shore(1);
    evaluateCitySystems(one.world);
    const few = one.civ.beachWellbeing ?? 0;
    expect(few).toBeGreaterThan(0);

    const many = shore(5);
    evaluateCitySystems(many.world);
    const lots = many.civ.beachWellbeing ?? 0;
    expect(lots).toBeGreaterThan(few);

    // rebuilt, not accumulated, on the next pass
    evaluateCitySystems(many.world);
    expect(many.civ.beachWellbeing ?? 0).toBeCloseTo(lots, 6);
  });

  it('an inland boardwalk (no sand or water nearby) adds none', () => {
    const world = new WorldState('living_pantheon', 2026);
    const civ = world.getChosenCiv();
    resetPatch(world);
    const t = world.tiles[OY][OX];
    t.elevation = 1;
    t.terrain = 'grass';
    t.ownerCivId = civ.id;
    t.structure = 'park';
    t.parkStyle = 'beach_boardwalk';
    t.buildProgress = 100;
    evaluateCitySystems(world);
    expect(civ.beachWellbeing ?? 0).toBe(0);
  });
});
