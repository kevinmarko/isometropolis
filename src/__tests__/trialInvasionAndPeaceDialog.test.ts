/**
 * Miracles-panel raid trials must say when a raid is already under way (instead of announcing a fake new one), and
 * the peace-offer dialog must be able to tell that its offer was settled while it was open.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { getActiveInvasion, triggerInvasionEvent } from '../sim/warfare.ts';

describe('Miracles raid trial', () => {
  it('reports a spawned raid, then "already active" for a second trial without spawning another', () => {
    const w = new WorldState('living_pantheon', 101);
    expect(getActiveInvasion(w)).toBeNull();

    const first = w.triggerTrialInvasion('warband');
    expect(first.status).toBe('spawned');
    const inv = first.invasion!;
    expect(inv.active).toBe(true);
    const invasionsAfterFirst = w.invasions.length;
    const unitsAfterFirst = w.units.length;

    const second = w.triggerTrialInvasion('titan_siege');
    expect(second.status).toBe('already_active');
    expect(second.invasion).toBe(inv);
    expect(w.invasions.length).toBe(invasionsAfterFirst);
    expect(w.units.length).toBe(unitsAfterFirst);
  });

  it('leaves triggerInvasion / triggerInvasionEvent returning the running raid for their existing callers', () => {
    const w = new WorldState('living_pantheon', 101);
    const inv = w.triggerInvasion('warband')!;
    expect(inv).not.toBeNull();
    expect(w.triggerInvasion('raider_fleet')).toBe(inv);
    expect(triggerInvasionEvent(w, 'titan_siege')).toBe(inv);
  });
});
