import { describe, expect, it } from 'vitest';
import { withCanonicalTileShape } from '../sim/tileShape.ts';
import { TileStore, copyTileInto } from '../sim/tileStore.ts';
import type { Tile } from '../types.ts';

function makePlainGrid(size = 8): Tile[][] {
  const rows: Tile[][] = [];
  for (let y = 0; y < size; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < size; x++) {
      row.push(
        withCanonicalTileShape({
          x,
          y,
          terrain: 'grass',
          elevation: 1,
          moisture: 40,
          fertility: 60,
          resourceNode: 'none',
          resourceAmount: 0,
          ownerCivId: null,
          zone: 'none',
          zoneDensity: 1,
          structure: 'none',
          structureEra: 1,
          level: 1,
          hp: 0,
          maxHp: 0,
          buildProgress: 100,
          blessedTimer: 0,
          plagueTimer: 0,
          onFire: 0,
          lavaAge: 0,
          variant: 0,
          roadConnected: false,
          trafficLoad: 0,
          landValue: 38,
          pollution: 0,
          powered: false,
          watered: false,
          missingUtility: 'none',
        })
      );
    }
    rows.push(row);
  }
  return rows;
}

describe('TileStore (sidecar columnar store)', () => {
  it('round-trips tri-state booleans, int32 sentinels, odd ints, exact Float64 (-0), and unknown enums', () => {
    const src = makePlainGrid(4);
    src[0][0].powered = undefined;
    src[0][1].powered = false;
    src[0][2].powered = true;
    src[0][0].ownerCivId = null;
    src[0][1].ownerCivId = 0;
    src[0][2].ownerCivId = 5;
    (src[0][3] as unknown as { ownerCivId: number }).ownerCivId = 1.5;
    src[0][0].districtId = undefined as unknown as null;
    src[0][1].districtId = null;
    src[0][2].districtId = 42;
    (src[0][3] as unknown as { districtId: number }).districtId = -1;
    src[0][3].pollution = -0;
    src[0][3].buildProgress = undefined as unknown as number;
    (src[1][0] as unknown as Record<string, unknown>).structure = 'future_unknown_monument';

    const store = new TileStore(4, 4);
    store.syncFromGrid(src);

    const dst = makePlainGrid(4);
    store.flushToGrid(dst);

    expect(dst[0][0].powered).toBeUndefined();
    expect(dst[0][1].powered).toBe(false);
    expect(dst[0][2].powered).toBe(true);
    expect(dst[0][0].ownerCivId).toBeNull();
    expect(dst[0][1].ownerCivId).toBe(0);
    expect(dst[0][2].ownerCivId).toBe(5);
    expect(dst[0][3].ownerCivId).toBe(1.5);
    expect(dst[0][0].districtId).toBeUndefined();
    expect(dst[0][1].districtId).toBeNull();
    expect(dst[0][2].districtId).toBe(42);
    expect(dst[0][3].districtId).toBe(-1);
    expect(Object.is(dst[0][3].pollution, -0)).toBe(true);
    expect(dst[0][3].buildProgress).toBeUndefined();
    expect(dst[1][0].structure).toBe('future_unknown_monument');
  });

  it('diffs changed indices sparsely and applies only changed tiles back to a plain grid', () => {
    const a = makePlainGrid(4);
    const b = makePlainGrid(4);
    const prev = new TileStore(4, 4);
    const cur = new TileStore(4, 4);
    prev.syncFromGrid(a);

    b[1][2].powered = true;
    b[1][2].landValue = 92;
    b[3][0].pollution = -0;
    cur.syncFromGrid(b);

    const changed = cur.diffChangedIndices(prev);
    expect(Array.from(changed)).toEqual([1 * 4 + 2, 3 * 4 + 0]);

    const target = makePlainGrid(4);
    target[0][0].landValue = 77; // untouched slot must stay untouched
    cur.applyChangedIndicesToGrid(target, changed);

    expect(target[1][2].powered).toBe(true);
    expect(target[1][2].landValue).toBe(92);
    expect(Object.is(target[3][0].pollution, -0)).toBe(true);
    expect(target[0][0].landValue).toBe(77);
  });

  it('supports copyFrom, exportBuffers/importBuffers, and optional SharedArrayBuffer backing', () => {
    const src = makePlainGrid(4);
    src[2][1].powered = true;
    src[2][1].ownerCivId = 3;
    src[2][1].landValue = 87.5;
    src[2][1].pollution = -0;
    src[2][1].structure = 'custom_test_tower_xyz' as Tile['structure'];

    const storeA = new TileStore(4, 4, { shared: true });
    storeA.syncFromGrid(src);
    if (typeof SharedArrayBuffer !== 'undefined') {
      expect(storeA.shared).toBe(true);
      expect(storeA.powered.buffer).toBeInstanceOf(SharedArrayBuffer);
    }

    const storeB = new TileStore(4, 4);
    storeB.copyFrom(storeA);
    const outB = makePlainGrid(4);
    storeB.flushToGrid(outB);
    expect(outB[2][1].powered).toBe(true);
    expect(outB[2][1].ownerCivId).toBe(3);
    expect(outB[2][1].landValue).toBe(87.5);
    expect(Object.is(outB[2][1].pollution, -0)).toBe(true);
    expect(outB[2][1].structure).toBe('custom_test_tower_xyz');

    const { snapshot, transfer } = storeA.exportBuffers();
    expect(transfer.length).toBeGreaterThan(30);
    const storeC = new TileStore(4, 4);
    storeC.importBuffers(snapshot);
    const outC = makePlainGrid(4);
    storeC.flushToGrid(outC);
    expect(outC[2][1].powered).toBe(true);
    expect(outC[2][1].structure).toBe('custom_test_tower_xyz');
  });

  it('copyTileInto preserves all canonical and extra legacy fields', () => {
    const dst = makePlainGrid(4)[0][0];
    const src = makePlainGrid(4)[0][0];
    src.powered = true;
    src.ownerCivId = 7;
    src.structure = 'road';
    (src as unknown as Record<string, unknown>).retiredField = 99;
    copyTileInto(dst, src);
    expect(dst.powered).toBe(true);
    expect(dst.ownerCivId).toBe(7);
    expect(dst.structure).toBe('road');
    expect((dst as unknown as Record<string, unknown>).retiredField).toBe(99);
  });
});
