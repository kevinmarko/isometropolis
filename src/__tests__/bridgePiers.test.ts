import { beforeAll, describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import type { BridgeKind, Tile } from '../types.ts';
import { bridgeTowerLayout, getBridgeSpanInfo } from '../render3d/roads/splines.ts';
import { isNavigableWaterForVessel } from '../render3d/dynamic/transit.ts';

/**
 * Boats must not sail through bridge piers. The bridge emitters (render3d/roads/bridges.ts) take their tower,
 * pylon and river-pier tiles from `bridgeTowerLayout`, and boat navigation (render3d/dynamic/transit.ts) must
 * treat every one of those tiles as blocked, for every bridge kind and span length.
 */

const KINDS: BridgeKind[] = [
  'wooden_trestle',
  'covered_bridge',
  'causeway',
  'stone_arch',
  'drawbridge',
  'steel_truss',
  'steel_arch',
  'cantilever_truss',
  'suspension',
  'cable_stayed',
  'tied_arch', // [feat-infra-lighting]
];

const ROW = 100;
const X0 = 60;

let tiles: Tile[][];

beforeAll(() => {
  tiles = new WorldState('living_pantheon', 2026).tiles;
});

/** Paint open water around row ROW and a straight east-west bridge of `len` tiles starting at X0, shore road at both ends. */
function paintSpan(kind: BridgeKind, len: number, rail: boolean): void {
  for (let y = ROW - 3; y <= ROW + 3; y++) {
    for (let x = X0 - 4; x <= X0 + 20; x++) {
      const t = tiles[y][x];
      t.elevation = 0;
      t.terrain = 'water';
      t.structure = 'none';
      t.roadStyle = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.curveGeom = undefined;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  for (const x of [X0 - 1, X0 + len]) {
    const t = tiles[ROW][x];
    t.elevation = 1;
    t.terrain = 'grass';
    t.structure = rail ? 'rail_track' : 'road';
  }
  for (let i = 0; i < len; i++) {
    const t = tiles[ROW][X0 + i];
    t.structure = rail ? 'rail_bridge' : 'bridge';
    t.bridgeKind = kind;
    t.roadDir = 2;
  }
}

describe('bridge piers vs boats', () => {
  it('tower fractions land inside the tile the tower is assigned to', () => {
    for (const kind of KINDS) {
      for (const rail of [false, true]) {
        for (let L = 1; L <= 14; L++) {
          const layout = bridgeTowerLayout(kind, L, rail);
          if (!layout) continue;
          layout.fracs.forEach((f, k) => {
            const local = f * L - layout.tiles[k];
            expect(local, `${kind} rail=${rail} L=${L} tower ${k}`).toBeGreaterThanOrEqual(0);
            expect(local, `${kind} rail=${rail} L=${L} tower ${k}`).toBeLessThan(1);
          });
          for (const i of layout.tiles) expect(layout.pierTiles).toContain(i);
        }
      }
    }
  });

  it('pins the tiles the review found mismatched', () => {
    expect(bridgeTowerLayout('cantilever_truss', 9, false)!.tiles).toEqual([2, 6]);
    expect(bridgeTowerLayout('cable_stayed', 9, false)!.tiles).toEqual([2, 6]);
    expect(bridgeTowerLayout('steel_arch', 10, false)!.tiles).toEqual([1, 8]);
    expect(bridgeTowerLayout('cantilever_truss', 4, false)!.tiles).toEqual([2]);
    expect(bridgeTowerLayout('cable_stayed', 2, false)!.tiles).toEqual([1]);
    expect(bridgeTowerLayout('suspension', 2, false)!.tiles).toEqual([1]);
    expect(bridgeTowerLayout('suspension', 10, false)!.tiles).toEqual([2, 7]);
  });

  for (const rail of [false, true]) {
    it(`every ${rail ? 'rail' : 'road'} bridge pier tile is blocked to boats (all kinds, lengths 1..14)`, () => {
      const failures: string[] = [];
      for (const kind of KINDS) {
        for (let L = 1; L <= 14; L++) {
          paintSpan(kind, L, rail);
          const info = getBridgeSpanInfo(tiles, X0, ROW);
          expect(info.spanLen, `${kind} L=${L}`).toBe(L);
          expect(info.axis).toBe('EW');
          const layout = bridgeTowerLayout(kind, L, rail);
          // Kinds without a tower layout fall back to the generic span-info tower slots.
          const pierTiles = layout ? layout.pierTiles : info.towerIndices;
          for (const i of pierTiles) {
            if (isNavigableWaterForVessel(tiles, X0 + i + 0.5, ROW + 0.5)) failures.push(`${kind} rail=${rail} L=${L} tile ${i}`);
          }
        }
      }
      expect(failures).toEqual([]);
    });
  }

  it('the main channel between twin towers stays open on long tower bridges', () => {
    for (const kind of ['suspension', 'steel_arch', 'cantilever_truss', 'cable_stayed'] as BridgeKind[]) {
      const L = 12;
      paintSpan(kind, L, false);
      const layout = bridgeTowerLayout(kind, L, false)!;
      const mid = Math.floor(L / 2);
      expect(layout.pierTiles, kind).not.toContain(mid);
      expect(isNavigableWaterForVessel(tiles, X0 + mid + 0.5, ROW + 0.5), kind).toBe(true);
    }
  });
});
