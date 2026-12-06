import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  VACANCY_MIN_TICKS,
  VACANT_SHARE_CAP,
  isAbandonedLook,
  isVacant,
} from '../sim/vacancy.ts';
import type { Tile } from '../types.ts';

function worldWithShops(): { w: WorldState; a: Tile; b: Tile } {
  const w = new WorldState();
  const a = w.tiles[60][60];
  const b = w.tiles[61][60];
  a.structure = 'market';
  b.structure = 'market';
  return { w, a, b };
}

function vacantTileCount(w: WorldState): number {
  let n = 0;
  for (const row of w.tiles) for (const t of row) if (t.vacantSince !== undefined) n++;
  return n;
}

describe('vacantSince save format', () => {
  it('survives packed serialize/deserialize', () => {
    const { w, a } = worldWithShops();
    a.vacantSince = 123;
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[60][60].vacantSince).toBe(123);
    expect(loaded.tiles[61][60].vacantSince).toBeUndefined();
    expect(isVacant(loaded.tiles[60][60])).toBe(true);
    expect(isVacant(loaded.tiles[61][60])).toBe(false);
  });

  it('survives vacantSince = 0 (a stamp from tick zero is still vacant)', () => {
    const { w, a } = worldWithShops();
    a.vacantSince = 0;
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[60][60].vacantSince).toBe(0);
    expect(isVacant(loaded.tiles[60][60])).toBe(true);
  });

  it('survives a full snapshot round trip', () => {
    const { w, a } = worldWithShops();
    a.vacantSince = 77;
    const snap = JSON.parse(JSON.stringify(w.toSnapshot()));
    const w2 = new WorldState();
    w2.restoreFromSnapshot(snap);
    expect(w2.tiles[60][60].vacantSince).toBe(77);
    expect(w2.tiles[61][60].vacantSince).toBeUndefined();
  });

  it('an old save without the field loads with no vacant tiles', () => {
    const { w } = worldWithShops();
    const json = w.serialize();
    expect(json).not.toContain('"vs"');
    const loaded = WorldState.deserialize(json);
    expect(vacantTileCount(loaded)).toBe(0);
  });

  it('a world with no vacant tiles writes no new extras key, and clearing a stamp restores the old bytes', () => {
    const { w, a } = worldWithShops();
    const before = w.serialize();
    expect(before).not.toContain('"vs"');
    a.vacantSince = 5;
    expect(w.serialize()).not.toBe(before);
    a.vacantSince = undefined;
    expect(w.serialize()).toBe(before);
  });

  it('a world with a vacant tile writes the extras key only for that tile', () => {
    const { w, a } = worldWithShops();
    a.vacantSince = 9;
    const parsed = JSON.parse(w.serialize()) as { tileExtras: Array<[number, Record<string, unknown>]> };
    const withKey = parsed.tileExtras.filter(([, ex]) => 'vs' in ex);
    expect(withKey).toHaveLength(1);
    expect(withKey[0][1].vs).toBe(9);
  });
});

describe('isAbandonedLook', () => {
  it('is true for a vacant tile and false for an ordinary occupied one', () => {
    const { a, b } = worldWithShops();
    a.vacantSince = 10;
    expect(isAbandonedLook(a)).toBe(true);
    b.missingUtility = 'none';
    b.plagueTimer = 0;
    expect(isAbandonedLook(b)).toBe(false);
  });

  it('matches the old renderer conditions: road / job shortage and plague', () => {
    const { b } = worldWithShops();
    const old = (t: Tile) => t.missingUtility === 'road' || t.missingUtility === 'job' || t.plagueTimer > 0;
    for (const mu of ['none', 'road', 'water', 'power', 'job', undefined] as const) {
      for (const plague of [0, 5]) {
        b.missingUtility = mu;
        b.plagueTimer = plague;
        expect(isAbandonedLook(b)).toBe(old(b));
      }
    }
    b.missingUtility = 'power';
    b.plagueTimer = 0;
    expect(isAbandonedLook(b)).toBe(false);
  });

  it('exports the tuning constants', () => {
    expect(VACANCY_MIN_TICKS).toBe(48);
    expect(VACANT_SHARE_CAP).toBe(0.08);
  });
  it('bulldozing a closed building clears its closed stamp', () => {
    const { w, a } = worldWithShops();
    a.vacantSince = 77;
    w.destroyStructureAt(a.x, a.y, false, false);
    expect(a.structure).toBe('none');
    expect(a.vacantSince).toBeUndefined();
  });
});
