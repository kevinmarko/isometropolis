/**
 * Solo worlds (World dialog: untick "Rival civilizations"): `new WorldState(preset, seed, false, { rivals: false })`
 * starts the player's civilization alone, for pure city building. A longer run on every preset (300 ticks with
 * realtime steps and a save/load) was checked by hand when this was added; this keeps a short version.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';

describe('solo world (no rival civilizations)', () => {
  it('has only the player civ, owns every claimed tile, and survives ticks and a save/load', () => {
    const w = new WorldState('living_pantheon', 2026, false, { rivals: false });
    expect(w.civs.map((c) => c.id)).toEqual([w.chosenCivId]);
    expect(w.getChosenCiv().relations).toEqual({});
    for (let t = 0; t < 30; t++) {
      w.stepWorldTick();
      w.stepRealtime(1.35);
    }
    const owners = new Set<number>();
    for (const row of w.tiles) for (const tile of row) if (tile.ownerCivId !== null) owners.add(tile.ownerCivId);
    expect([...owners]).toEqual([w.chosenCivId]);
    expect(w.getChosenCiv().population).toBeGreaterThan(0);

    const r = WorldState.deserialize(w.serialize());
    expect(r.civs.map((c) => c.id)).toEqual([w.chosenCivId]);
    for (let t = 0; t < 5; t++) r.stepWorldTick();
    // No rival can be switched to
    expect(r.setChosenCiv(2)).toBe(false);
    expect(r.chosenCivId).toBe(w.chosenCivId);
  }, 60_000);

  it('the default still has the two computer civs', () => {
    expect(new WorldState('living_pantheon', 2026).civs.length).toBe(3);
  });
});
