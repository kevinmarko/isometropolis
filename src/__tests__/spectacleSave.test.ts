import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { SPECTACLE_COST, pendingSpectacleRefunds, stepSpectacleSeasons } from '../sim/spectacles.ts';
import type { CityEvent, CityEventKind } from '../types.ts';

/** A running city event with only the fields the refund reads (the rest of a CityEvent is never looked at here). */
function running(w: WorldState, kind: CityEventKind, trigger: CityEvent['trigger'], phase: CityEvent['phase'] = 'live'): CityEvent {
  const ev = { id: w.events.length + 1, kind, civId: w.chosenCivId, phase, trigger, title: `Test ${kind}`, x: 60, y: 60 } as CityEvent;
  w.events.push(ev);
  return ev;
}

describe('Summer regatta guard is saved', () => {
  it('lastRegattaPaceYear survives the browser save and the snapshot path; an old save loads without it', () => {
    const w = new WorldState();
    w.getChosenCiv().lastRegattaPaceYear = 42;
    expect(WorldState.deserialize(w.serialize()).getChosenCiv().lastRegattaPaceYear).toBe(42);

    const copy = new WorldState();
    copy.restoreFromSnapshot(JSON.parse(JSON.stringify(w.toSnapshot())));
    expect(copy.getChosenCiv().lastRegattaPaceYear).toBe(42);

    const old = JSON.parse(w.serialize()) as { civs: Array<Record<string, unknown>> };
    for (const c of old.civs) delete c.lastRegattaPaceYear;
    const loaded = WorldState.deserialize(JSON.stringify(old));
    expect(loaded.getChosenCiv().lastRegattaPaceYear).toBeUndefined();

    // junk from a hand-edited save is dropped, not kept
    const bad = JSON.parse(w.serialize()) as { civs: Array<Record<string, unknown>> };
    for (const c of bad.civs) c.lastRegattaPaceYear = 'soon';
    expect(WorldState.deserialize(JSON.stringify(bad)).getChosenCiv().lastRegattaPaceYear).toBeUndefined();
  });

  it('a civ that already raced this pace year starts no second Summer regatta', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    w.season = 'Summer';
    civ.lastRegattaPaceYear = w.paceYear;
    civ.population = 500;
    stepSpectacleSeasons(w, civ);
    expect(w.events.some((e) => e.kind === 'regatta')).toBe(false);
  });
});

describe('paid spectacles cut short by a reload are refunded', () => {
  it('refunds the cost of a player show still under way when the save was made, once, with a chronicle line', () => {
    const w = new WorldState();
    running(w, 'drone_show', 'player', 'announced');
    running(w, 'parade', 'player', 'live');
    running(w, 'regatta', 'season'); // free: nothing to refund
    running(w, 'harbor_fireworks', 'player', 'done'); // finished: it already paid out
    // Parades persist across save/load (`savedParades`), so only non-persisted drone_show is refunded.
    expect(pendingSpectacleRefunds(w).map((r) => r.gold)).toEqual([SPECTACLE_COST.drone_show]);
    const gold = w.getChosenCiv().gold;

    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.events.map((e) => e.kind)).toEqual(['parade']);
    expect(loaded.getChosenCiv().gold).toBe(gold + SPECTACLE_COST.drone_show);
    expect(loaded.chronicle.some((c) => c.text.includes('Test drone_show') && c.text.includes('refunded'))).toBe(true);
    // saving the loaded world again carries no refund: it was paid already
    expect(JSON.parse(loaded.serialize()).spectacleRefunds).toEqual([]);
  });

  it('undo snapshots carry no refund, so undo and redo cannot pay one out again and again', () => {
    const w = new WorldState();
    running(w, 'drone_show', 'player');
    expect(w.toSnapshot().spectacleRefunds).toBeUndefined();
  });

  it('a save from before refunds (no key) or with junk entries loads with gold unchanged', () => {
    const w = new WorldState();
    const gold = w.getChosenCiv().gold;
    const old = JSON.parse(w.serialize()) as Record<string, unknown>;
    delete old.spectacleRefunds;
    expect(WorldState.deserialize(JSON.stringify(old)).getChosenCiv().gold).toBe(gold);
    old.spectacleRefunds = [null, { civId: w.chosenCivId, gold: 'lots', title: 'x' }, { civId: 9999, gold: 50, title: 'x' }, { civId: w.chosenCivId, gold: -5 }];
    expect(WorldState.deserialize(JSON.stringify(old)).getChosenCiv().gold).toBe(gold);
  });
});
