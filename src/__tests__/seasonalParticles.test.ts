/**
 * Seasonal ambient particles (`src/render3d/fx/seasonalParticles3d.ts`).
 */
import { describe, expect, it } from 'vitest';
import type { Tile } from '../types.ts';
import {
  MAX_SEASONAL_PARTICLES,
  collectSeasonalEmitters,
} from '../render3d/fx/seasonalParticles3d.ts';

function tile(x: number, y: number, over: Partial<Tile> = {}): Tile {
  return {
    x,
    y,
    terrain: 'grass',
    elevation: 1,
    structure: 'none',
    structureEra: 1,
    level: 1,
    hp: 100,
    maxHp: 100,
    ...over,
  } as unknown as Tile;
}

describe('collectSeasonalEmitters', () => {
  it('picks parks/gardens in Spring, forests/parks in Autumn, active lodges + Age I-II houses in Winter, and 0 in Summer', () => {
    const tiles: Tile[][] = Array.from({ length: 8 }, (_, y) =>
      Array.from({ length: 8 }, (_, x) => tile(x, y))
    );
    tiles[1][1] = tile(1, 1, { structure: 'park' });
    tiles[2][2] = tile(2, 2, { terrain: 'forest', structure: 'none' });
    tiles[3][3] = tile(3, 3, { structure: 'hunting_lodge' });
    tiles[4][4] = tile(4, 4, { structure: 'hunting_lodge', vacantSince: 1 }); // abandoned -> no hearth smoke
    tiles[5][5] = tile(5, 5, { structure: 'house', structureEra: 2 });
    tiles[6][6] = tile(6, 6, { structure: 'house', structureEra: 3 }); // Age III -> skipped

    const spring = collectSeasonalEmitters(tiles, 'Spring');
    expect(spring).toHaveLength(1);
    expect(spring[0].mode).toBe(0);

    const autumn = collectSeasonalEmitters(tiles, 'Autumn');
    expect(autumn).toHaveLength(2);
    expect(autumn.every((e) => e.mode === 0)).toBe(true);

    const winter = collectSeasonalEmitters(tiles, 'Winter');
    expect(winter).toHaveLength(2); // active lodge at (3,3) + Age II house at (5,5)
    expect(winter.every((e) => e.mode === 1)).toBe(true);

    expect(collectSeasonalEmitters(tiles, 'Summer')).toEqual([]);
  });

  it('windows emitters to camera bounds and excludes sports parks from Spring cherry blossoms', () => {
    const tiles: Tile[][] = Array.from({ length: 32 }, (_, y) =>
      Array.from({ length: 32 }, (_, x) => tile(x, y, { terrain: 'forest', structure: 'none' }))
    );
    const localAutumn = collectSeasonalEmitters(tiles, 'Autumn', undefined, { x0: 10, y0: 10, x1: 15, y1: 15 });
    expect(localAutumn).toHaveLength(25);
    expect(localAutumn.every((e) => e.x >= 10 && e.x <= 15 && e.z >= 10 && e.z <= 15)).toBe(true);

    const springTiles: Tile[][] = Array.from({ length: 6 }, (_, y) =>
      Array.from({ length: 6 }, (_, x) => tile(x, y))
    );
    springTiles[1][1] = tile(1, 1, { structure: 'park', parkStyle: 'sports' });
    springTiles[2][2] = tile(2, 2, { structure: 'park', parkStyle: 'garden' });
    springTiles[3][3] = tile(3, 3, { structure: 'world_tree_sanctum' });
    const spring = collectSeasonalEmitters(springTiles, 'Spring');
    expect(spring).toHaveLength(2);
  });

  it('caps emitter particle budget safely under MAX_SEASONAL_PARTICLES on dense maps', () => {
    expect(MAX_SEASONAL_PARTICLES).toBe(1800);
    const tiles: Tile[][] = Array.from({ length: 32 }, (_, y) =>
      Array.from({ length: 32 }, (_, x) => tile(x, y, { structure: 'park' }))
    );
    const emitters = collectSeasonalEmitters(tiles, 'Spring');
    expect(emitters.length).toBe(1024);
  });
});
