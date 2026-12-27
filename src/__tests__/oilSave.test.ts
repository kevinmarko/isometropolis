import { describe, expect, it } from 'vitest';
import { PACKED_RESOURCE_BYTE, PACKED_RESOURCE_SHIFT, PACKED_TILE_BYTES, WorldState } from '../sim/engine.ts';
import type { Tile } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

function findLandTile(w: WorldState): Tile {
  for (const row of w.tiles) {
    for (const t of row) {
      if (t.elevation > 0 && t.structure === 'none' && t.resourceNode === 'none') return t;
    }
  }
  throw new Error('no free land tile');
}

describe('oil in the save format', () => {
  it('an oil tile survives a save', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const t = findLandTile(w);
    t.resourceNode = 'oil';
    t.resourceAmount = 220;

    const loaded = WorldState.deserialize(w.serialize());
    const back = loaded.tiles[t.y][t.x];
    expect(back.resourceNode).toBe('oil');
    expect(back.resourceAmount).toBe(220);
  });

  it('oil is packed as slot 6 of the compact save, after coal', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const kinds: Tile['resourceNode'][] = ['none', 'berries', 'timber', 'stone', 'gold_ore', 'coal', 'oil'];
    // One free land tile per kind, so a single save shows every kind's packed slot.
    const picked: Tile[] = [];
    for (const row of w.tiles) {
      for (const t of row) {
        if (picked.length < kinds.length && t.elevation > 0 && t.structure === 'none' && t.resourceNode === 'none') {
          t.resourceNode = kinds[picked.length];
          t.resourceAmount = 90;
          picked.push(t);
        }
      }
    }
    expect(picked.length).toBe(kinds.length);

    const payload = JSON.parse(w.serialize()) as {
      mapSize: number;
      packedTiles: string;
      tileExtras: Array<[number, Record<string, unknown>]>;
    };
    const raw = atob(payload.packedTiles);
    const slots = picked.map((t) => raw.charCodeAt((t.y * payload.mapSize + t.x) * PACKED_TILE_BYTES + PACKED_RESOURCE_BYTE) >> PACKED_RESOURCE_SHIFT);
    // The slot numbers below are the on-disk format, so they stay as literals: a reorder of the list must fail here.
    expect(slots).toEqual([0, 1, 2, 3, 4, 5, 6]);
    // Oil uses its packed slot, not the spelled-out fallback in the tile extras.
    const oilTile = picked[6];
    const extras = payload.tileExtras.find(([i]) => i === oilTile.y * payload.mapSize + oilTile.x)?.[1];
    expect(extras?.rn).toBeUndefined();
  });

  it('a new game starts every civ with an empty oil stockpile, not an undefined one', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    expect(w.getChosenCiv().oil).toBe(0);
    expect(w.civs.length).toBeGreaterThan(1);
    for (const civ of w.civs) expect(civ.oil).toBe(0);
  });

  it('a saved oil stock comes back as saved, including an empty one', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const rival = w.civs.find((c) => c.id !== w.getChosenCiv().id)!;
    w.getChosenCiv().oil = 12.5;
    rival.oil = 0;
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.getChosenCiv().oil).toBe(12.5);
    expect(loaded.getCiv(rival.id)?.oil).toBe(0);
  });

  it('an old save with no oil field loads with oil undefined', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const snap = JSON.parse(w.serialize());
    for (const c of snap.civs) delete c.oil;
    const loaded = WorldState.deserialize(JSON.stringify(snap));
    expect(loaded.getChosenCiv().oil).toBeUndefined();
    for (const civ of loaded.civs) expect(civ.oil).toBeUndefined();
  });

  it('a bad oil value is cleaned on load', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const chosenId = w.getChosenCiv().id;
    const rivals = w.civs.filter((c) => c.id !== chosenId);
    expect(rivals.length).toBeGreaterThan(1);
    const snap = JSON.parse(w.serialize());
    const civ = (id: number) => snap.civs.find((c: { id: number }) => c.id === id);
    civ(chosenId).oil = -5;
    civ(rivals[0].id).oil = null; // what JSON makes of a NaN stock
    civ(rivals[1].id).oil = 'lots';
    const loaded = WorldState.deserialize(JSON.stringify(snap));
    expect(loaded.getChosenCiv().oil).toBe(0);
    // A garbage value is a bad stock, not a legacy city: it must not turn into a free oil economy.
    expect(loaded.getCiv(rivals[0].id)?.oil).toBe(0);
    expect(loaded.getCiv(rivals[1].id)?.oil).toBe(0);
  });

  it('a bad gas-plant oil figure is cleaned on load, and an absent one stays absent', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const chosenId = w.getChosenCiv().id;
    const rivals = w.civs.filter((c) => c.id !== chosenId);
    expect(rivals.length).toBeGreaterThan(1);
    const snap = JSON.parse(w.serialize());
    const civ = (id: number) => snap.civs.find((c: { id: number }) => c.id === id);
    civ(chosenId).gasOilBurnedTons = 3.5;
    civ(rivals[0].id).gasOilBurnedTons = null; // what JSON makes of a NaN
    civ(rivals[1].id).gasOilBurnedTons = 'lots';
    const absent = w.civs.length > 3 ? rivals[2] : null;
    if (absent) delete civ(absent.id).gasOilBurnedTons;
    const loaded = WorldState.deserialize(JSON.stringify(snap));
    expect(loaded.getChosenCiv().gasOilBurnedTons).toBe(3.5);
    expect(loaded.getCiv(rivals[0].id)?.gasOilBurnedTons).toBe(0);
    expect(loaded.getCiv(rivals[1].id)?.gasOilBurnedTons).toBe(0);
    if (absent) expect(loaded.getCiv(absent.id)?.gasOilBurnedTons).toBeUndefined();
    // a negative figure is clamped, and an explicitly absent one stays absent
    const snap2 = JSON.parse(w.serialize());
    const c2 = (id: number) => snap2.civs.find((c: { id: number }) => c.id === id);
    c2(chosenId).gasOilBurnedTons = -2;
    delete c2(rivals[0].id).gasOilBurnedTons;
    const loaded2 = WorldState.deserialize(JSON.stringify(snap2));
    expect(loaded2.getChosenCiv().gasOilBurnedTons).toBe(0);
    expect(loaded2.getCiv(rivals[0].id)?.gasOilBurnedTons).toBeUndefined();
  });

  it('the snapshot path used by undo keeps oil tiles and stock, and cleans a NaN stock', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const t = findLandTile(w);
    t.resourceNode = 'oil';
    t.resourceAmount = 77;
    const chosen = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== chosen.id)!;
    chosen.oil = 12.5;
    rival.oil = Number.NaN;

    const copy = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    copy.restoreFromSnapshot(JSON.parse(JSON.stringify(w.toSnapshot())));
    expect(copy.tiles[t.y][t.x].resourceNode).toBe('oil');
    expect(copy.tiles[t.y][t.x].resourceAmount).toBe(77);
    expect(copy.getChosenCiv().oil).toBe(12.5);
    expect(copy.getCiv(rival.id)?.oil).toBe(0);
  });
});
