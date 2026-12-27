import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

describe('fastWorldClone isolation & serialization parity', () => {
  it('produces a world bit-identical to WorldState.deserialize(base.serialize())', () => {
    const raw = new WorldState('living_pantheon', 2026);
    const expected = WorldState.deserialize(raw.serialize()).serialize();
    const cloned = cachedWorldFromKey('fast-clone-parity:lp:2026', () => new WorldState('living_pantheon', 2026));
    expect(cloned.serialize()).toBe(expected);
  });

  it('isolates tiles, nested tile objects, civs, units, districts, and maps across clones', () => {
    const a = cachedWorldFromKey('fast-clone-iso:lp:2026', () => new WorldState('living_pantheon', 2026));
    const origStruct = a.tiles[10][10].structure;
    const origGold = a.civs[0].gold;
    const origUnitsLen = a.units.length;
    const origDistrictsLen = a.districts.length;
    const origLinesLen = a.transitLines.length;

    a.tiles[10][10].structure = 'park';
    a.tiles[10][10].multiTileOrigin = { x: 99, y: 99 };
    a.civs[0].gold = 999999;
    a.units.push({ id: 999999 } as never);
    a.districts.push({ id: 999999 } as never);
    a.transitLines.push({ id: 999999 } as never);
    a.playerClearedUntil.set(12345, 999);

    const b = cachedWorldFromKey('fast-clone-iso:lp:2026', () => new WorldState('living_pantheon', 2026));
    expect(b.tiles[10][10].structure).toBe(origStruct);
    expect(b.tiles[10][10].multiTileOrigin?.x).not.toBe(99);
    expect(b.civs[0].gold).toBe(origGold);
    expect(b.units.length).toBe(origUnitsLen);
    expect(b.districts.length).toBe(origDistrictsLen);
    expect(b.transitLines.length).toBe(origLinesLen);
    expect(b.playerClearedUntil.has(12345)).toBe(false);
  });

  it('clones fast without re-parsing 65k tiles from JSON', () => {
    // warm cache
    cachedWorldFromKey('fast-clone-bench:lp:2026', () => new WorldState('living_pantheon', 2026));
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) {
      cachedWorldFromKey('fast-clone-bench:lp:2026', () => new WorldState('living_pantheon', 2026));
    }
    const perCloneMs = (performance.now() - t0) / 10;
    expect(perCloneMs).toBeLessThan(120);
  });
});
