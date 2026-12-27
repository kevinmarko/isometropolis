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

describe('coal in the save format', () => {
  it('a coal tile survives a save', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const t = findLandTile(w);
    t.resourceNode = 'coal';
    t.resourceAmount = 120;

    const loaded = WorldState.deserialize(w.serialize());
    const back = loaded.tiles[t.y][t.x];
    expect(back.resourceNode).toBe('coal');
    expect(back.resourceAmount).toBe(120);
  });

  it('coal is packed as slot 5 of the compact save, after the four older deposits', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const kinds: Tile['resourceNode'][] = ['none', 'berries', 'timber', 'stone', 'gold_ore', 'coal'];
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
    // The resource byte of each packed tile: low nibble is the look variant, high nibble the packed deposit slot.
    // The slot numbers below are the on-disk format, so they stay as literals: a reorder of the list must fail here.
    expect(slots).toEqual([0, 1, 2, 3, 4, 5]);
    // Coal uses its packed slot, not the spelled-out fallback in the tile extras.
    const coalTile = picked[5];
    const extras = payload.tileExtras.find(([i]) => i === coalTile.y * payload.mapSize + coalTile.x)?.[1];
    expect(extras?.rn).toBeUndefined();
  });

  it('a new game starts with an empty coal stockpile, not an undefined one', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    expect(w.getChosenCiv().coal).toBe(0);
    // The rival civs start with the same (empty) stock.
    expect(w.civs.length).toBeGreaterThan(1);
    for (const civ of w.civs) expect(civ.coal).toBe(0);
  });

  it('a saved coal stock comes back as saved, including an empty one', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const rival = w.civs.find((c) => c.id !== w.getChosenCiv().id)!;
    w.getChosenCiv().coal = 12.5;
    rival.coal = 0;
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.getChosenCiv().coal).toBe(12.5);
    expect(loaded.getCiv(rival.id)?.coal).toBe(0);
  });

  it('an old save with no coal field loads with coal undefined', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const snap = JSON.parse(w.serialize());
    for (const c of snap.civs) delete c.coal;
    const loaded = WorldState.deserialize(JSON.stringify(snap));
    expect(loaded.getChosenCiv().coal).toBeUndefined();
    for (const civ of loaded.civs) expect(civ.coal).toBeUndefined();
  });

  it('a bad coal value is cleaned on load', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const chosenId = w.getChosenCiv().id;
    const rivals = w.civs.filter((c) => c.id !== chosenId);
    expect(rivals.length).toBeGreaterThan(1);
    const snap = JSON.parse(w.serialize());
    const civ = (id: number) => snap.civs.find((c: { id: number }) => c.id === id);
    civ(chosenId).coal = -5;
    civ(rivals[0].id).coal = null; // what JSON makes of a NaN stock
    civ(rivals[1].id).coal = 'lots';
    const loaded = WorldState.deserialize(JSON.stringify(snap));
    expect(loaded.getChosenCiv().coal).toBe(0);
    // A garbage value is a bad stock, not a legacy city: it must not turn into free coal power.
    expect(loaded.getCiv(rivals[0].id)?.coal).toBe(0);
    expect(loaded.getCiv(rivals[1].id)?.coal).toBe(0);
  });

  it('the snapshot path used by undo keeps coal tiles and stock, and cleans a NaN stock', () => {
    const w = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    const t = findLandTile(w);
    t.resourceNode = 'coal';
    t.resourceAmount = 77;
    const chosen = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== chosen.id)!;
    chosen.coal = 12.5;
    rival.coal = Number.NaN;

    const copy = cachedWorldFromKey('living_pantheon:7', () => new WorldState('living_pantheon', 7));
    copy.restoreFromSnapshot(JSON.parse(JSON.stringify(w.toSnapshot())));
    expect(copy.tiles[t.y][t.x].resourceNode).toBe('coal');
    expect(copy.tiles[t.y][t.x].resourceAmount).toBe(77);
    expect(copy.getChosenCiv().coal).toBe(12.5);
    expect(copy.getCiv(rival.id)?.coal).toBe(0);
  });
});
