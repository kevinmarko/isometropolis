import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { isTransitPriority, roadSpec } from '../sim/roadSpec.ts';
import { findDeadEnds, findDisconnectedBuildings, networkGapMap } from '../sim/networkDiagnostics.ts';
import { OVERLAY_DEFS, ROAD_STYLE_DEFS, ROAD_STYLE_ORDER } from '../sim/constants.ts';
import { roadWidthSpec } from '../render3d/roads/splines.ts';
import { MAP_SIZE, type Tile } from '../types.ts';

function blankTiles(): Tile[][] {
  const w = new WorldState();
  for (const row of w.tiles) {
    for (const t of row) {
      t.structure = 'none';
      t.roadConnected = false;
      t.buildProgress = 100;
      t.ownerCivId = null;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
    }
  }
  return w.tiles;
}

function road(tiles: Tile[][], x: number, y: number, connected = true): void {
  const t = tiles[y][x];
  t.structure = 'road';
  t.roadConnected = connected;
  t.buildProgress = 100;
}

function building(tiles: Tile[][], x: number, y: number, w = 1, h = 1, structure: Tile['structure'] = 'factory'): void {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = tiles[y + dy][x + dx];
      t.structure = structure;
      t.ownerCivId = 1;
      t.buildProgress = 100;
      if (w * h > 1) {
        t.multiTileOrigin = { x, y };
        t.multiTileSize = { w, h };
      }
    }
  }
}

describe('bus_lane road style', () => {
  const base = { structure: 'road' as const, level: 1 as 1 | 2 | 3, roadCondition: 100 };

  it('has street capacity but 1.1 speed', () => {
    const bus = roadSpec({ ...base, roadStyle: 'bus_lane' });
    const street = roadSpec({ ...base, roadStyle: 'street' });
    expect(bus.capacity).toBe(street.capacity);
    expect(bus.capacity).toBe(28);
    expect(bus.speed).toBe(1.1);
    expect(roadSpec({ ...base, level: 3, roadStyle: 'bus_lane' }).capacity).toBe(28 * 1.5);
  });

  it('is offered as a road style with sidewalks', () => {
    expect(ROAD_STYLE_ORDER).toContain('bus_lane');
    expect(ROAD_STYLE_DEFS.bus_lane.id).toBe('bus_lane');
    expect(roadWidthSpec('bus_lane').hasSidewalk).toBe(true);
  });

  it('isTransitPriority is true only for bus-lane road tiles', () => {
    expect(isTransitPriority({ structure: 'road', roadStyle: 'bus_lane' })).toBe(true);
    expect(isTransitPriority({ structure: 'bridge', roadStyle: 'bus_lane' })).toBe(true);
    expect(isTransitPriority({ structure: 'road', roadStyle: 'street' })).toBe(false);
    expect(isTransitPriority({ structure: 'road', roadStyle: 'highway' })).toBe(false);
    expect(isTransitPriority({ structure: 'house', roadStyle: 'bus_lane' })).toBe(false);
    expect(
      isTransitPriority({ structure: 'road', roadStyle: 'bus_lane', elevatedDeck: { kind: 'highway' } as Tile['elevatedDeck'] })
    ).toBe(false);
  });
});

describe('network diagnostics', () => {
  it('finds dead ends at the stubs of a road but not mid-road or at the map edge', () => {
    const tiles = blankTiles();
    for (let x = 10; x <= 14; x++) road(tiles, x, 20);
    const dead = findDeadEnds(tiles);
    expect(dead).toHaveLength(2);
    expect(dead).toEqual(expect.arrayContaining([{ x: 10, y: 20 }, { x: 14, y: 20 }]));

    const edge = blankTiles();
    for (let x = 0; x <= 4; x++) road(edge, x, 20);
    expect(findDeadEnds(edge).map((d) => d.x)).toEqual([4]);
  });

  it('counts diagonal links (diagEdges) so a diagonal road is not a dead end', () => {
    const tiles = blankTiles();
    // Diagonal run NE-ward from (10,20): (10,20) -> (11,19) -> (12,18), linked via diagEdges NE=1 / SW=4.
    for (const [x, y] of [[10, 20], [11, 19], [12, 18]]) road(tiles, x, y);
    tiles[20][10].diagEdges = 1;
    tiles[19][11].diagEdges = 1 | 4;
    tiles[18][12].diagEdges = 4;
    const dead = findDeadEnds(tiles);
    expect(dead).toHaveLength(2);
    expect(dead).not.toContainEqual({ x: 11, y: 19 });
    // Without the diagonal bits every tile is an isolated (zero-neighbour) road: not a one-neighbour dead end either.
    // A road continuing from the end of a diagonal link is counted through the reciprocal bit alone.
    road(tiles, 13, 18);
    const dead2 = findDeadEnds(tiles);
    expect(dead2).not.toContainEqual({ x: 12, y: 18 });
  });

  it('treats a closed road ring as having no dead ends', () => {
    const tiles = blankTiles();
    for (let i = 0; i < 4; i++) {
      road(tiles, 10 + i, 10);
      road(tiles, 10 + i, 13);
      road(tiles, 10, 10 + i);
      road(tiles, 13, 10 + i);
    }
    expect(findDeadEnds(tiles)).toEqual([]);
  });

  it('flags a built building that touches no connected road', () => {
    const tiles = blankTiles();
    building(tiles, 30, 30, 1, 1, 'house');
    expect(findDisconnectedBuildings(tiles)).toEqual([{ x: 30, y: 30 }]);

    road(tiles, 31, 30, false); // adjacent but not connected to the network
    expect(findDisconnectedBuildings(tiles)).toEqual([{ x: 30, y: 30 }]);

    tiles[30][31].roadConnected = true;
    expect(findDisconnectedBuildings(tiles)).toEqual([]);
  });

  it('ignores unfinished buildings and non-buildings, and checks the whole multi-tile footprint', () => {
    const tiles = blankTiles();
    building(tiles, 40, 40, 1, 1, 'house');
    tiles[40][40].buildProgress = 39;
    building(tiles, 44, 44, 1, 1, 'park');
    expect(findDisconnectedBuildings(tiles)).toEqual([]);

    building(tiles, 50, 50, 2, 2, 'factory');
    expect(findDisconnectedBuildings(tiles)).toEqual([{ x: 50, y: 50 }]);
    road(tiles, 52, 51, true); // beside the far edge of the footprint
    expect(findDisconnectedBuildings(tiles)).toEqual([]);
  });

  it('builds a per-tile gap map covering whole building footprints', () => {
    const tiles = blankTiles();
    for (let x = 10; x <= 12; x++) road(tiles, x, 20);
    building(tiles, 60, 60, 2, 1, 'warehouse');
    const m = networkGapMap(tiles, 1);
    expect(m.get(20 * MAP_SIZE + 10)).toBe('dead_end');
    expect(m.get(60 * MAP_SIZE + 60)).toBe('disconnected');
    expect(m.get(60 * MAP_SIZE + 61)).toBe('disconnected');
    expect(m.get(20 * MAP_SIZE + 11)).toBeUndefined();
  });
});

describe('Gaps overlay is reachable', () => {
  it('is a selectable overlay with a legend, a toolbar button and a road-style button', async () => {
    const def = OVERLAY_DEFS.find((d) => d.id === 'network_gaps');
    expect(def).toBeDefined();
    expect(def!.gradient).toContain('linear-gradient');
    const fsMod = (await import('node:fs' as string)) as { readFileSync(p: URL, enc: string): string };
    const html = fsMod.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    expect(html).toContain('data-overlay="network_gaps"');
    expect(html).toContain('data-road-style="bus_lane"');
  });
});
