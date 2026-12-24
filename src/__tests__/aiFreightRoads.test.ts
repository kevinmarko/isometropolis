/**
 * Computer-run cities used to leave factories with no road at all, or on a scrap of street that led nowhere. Goods need
 * a real connection, so those cities ran at two thirds of their supply. The computer player now joins them up.
 */
import { describe, expect, it } from 'vitest';
import type { Civilization, StructureType, Tile, WorldContext } from '../types.ts';
import { AI_FREIGHT_ROADS, stepAiFreightRoads } from '../sim/aiFreightRoads.ts';
import { buildFreightComponents } from '../sim/freightComponents.ts';
import { MAP_SIZE } from '../types.ts';
import { stampPlayerCleared, wouldCreateRoad2x2 } from '../sim/citySystems.ts';

const CIV = { id: 1, era: 2, name: 'Rival', isAlive: true } as unknown as Civilization;

function bare(x: number, y: number): Tile {
  return {
    x,
    y,
    elevation: 1,
    terrain: 'grass',
    structure: 'none',
    zone: 'none',
    level: 1,
    buildProgress: 100,
    ownerCivId: CIV.id,
    resourceNode: 'none',
    multiTileOrigin: null,
    multiTileSize: null,
  } as unknown as Tile;
}

interface Town {
  ctx: WorldContext;
  m: Tile[][];
  dirty: number;
  put(x: number, y: number, st: StructureType, size?: number): Tile;
  street(y: number, x0: number, x1: number): void;
  /** One pass of the computer player, as the world tick runs it. */
  pass(): number;
  /** Every pass a building waits for its turn. */
  settle(): number;
  roads(): number;
  joined(a: Tile, b: Tile): boolean;
}

function town(): Town {
  const m = Array.from({ length: MAP_SIZE }, (_, y) => Array.from({ length: MAP_SIZE }, (_, x) => bare(x, y)));
  const t = {
    m,
    dirty: 0,
    ctx: { tiles: m, civs: [CIV], totalTicks: 0, chosenCivId: 0, markTileDirty: () => t.dirty++ } as unknown as WorldContext,
    put(x: number, y: number, st: StructureType, size = 1): Tile {
      for (let dy = 0; dy < size; dy++) {
        for (let dx = 0; dx < size; dx++) {
          const c = m[y + dy][x + dx];
          c.structure = st;
          c.multiTileOrigin = size > 1 ? { x, y } : null;
          c.multiTileSize = size > 1 ? { w: size, h: size } : null;
        }
      }
      return m[y][x];
    },
    street(y: number, x0: number, x1: number): void {
      for (let x = x0; x <= x1; x++) t.put(x, y, 'road');
    },
    pass(): number {
      const owned = m.flat().filter((c) => c.ownerCivId === CIV.id && c.structure !== 'none');
      return stepAiFreightRoads(t.ctx, CIV, owned);
    },
    settle(): number {
      let laid = 0;
      for (let i = 0; i < 24; i++) {
        t.ctx.totalTicks++;
        laid += t.pass();
      }
      return laid;
    },
    roads: () => m.flat().filter((c) => c.structure === 'road').length,
    joined: (a: Tile, b: Tile) => buildFreightComponents(m, CIV).connected(a, b),
  };
  return t;
}

describe('the computer player joins its factories to the road network', () => {
  it('a factory with no road gets a street to the farms and shops', () => {
    const t = town();
    t.street(20, 20, 30);
    const farm = t.put(21, 19, 'farm');
    const shop = t.put(28, 19, 'market');
    const factory = t.put(25, 27, 'factory');
    expect(t.joined(factory, farm)).toBe(false);
    t.settle();
    expect(t.joined(factory, farm)).toBe(true);
    expect(t.joined(factory, shop)).toBe(true);
    expect(t.dirty).toBeGreaterThan(0);
  });

  it('a factory on a scrap of street that leads nowhere is joined to the rest', () => {
    const t = town();
    t.street(20, 20, 30);
    const farm = t.put(21, 19, 'farm');
    const factory = t.put(25, 27, 'workshop');
    t.street(28, 24, 26); // touches the workshop, reaches nothing
    expect(t.joined(factory, farm)).toBe(false);
    t.settle();
    expect(t.joined(factory, farm)).toBe(true);
  });

  it('goes round what is in the way, where a straight or L-shaped street cannot', () => {
    const t = town();
    t.street(20, 14, 36);
    const farm = t.put(21, 19, 'farm');
    const factory = t.put(25, 26, 'factory');
    // a U of houses, open only on the far side from the street
    for (let x = 23; x <= 27; x++) for (const y of [23, 24]) t.put(x, y, 'house');
    for (const x of [23, 27]) for (let y = 25; y <= 27; y++) t.put(x, y, 'house');
    t.settle();
    expect(t.joined(factory, farm)).toBe(true);
  });

  it('a big factory is reached from any side of its lot', () => {
    const t = town();
    t.street(20, 20, 30);
    const farm = t.put(21, 19, 'farm');
    const factory = t.put(24, 25, 'factory', 3);
    t.settle();
    expect(t.joined(factory, farm)).toBe(true);
  });

  it('one factory that cannot be reached does not hold up the others', () => {
    const t = town();
    t.street(20, 14, 60);
    const farm = t.put(21, 19, 'farm');
    // several walled in by water, first in map order
    for (let i = 0; i < 8; i++) {
      const x = 16 + i * 5;
      for (let y = 6; y <= 12; y++) for (let dx = -2; dx <= 2; dx++) {
        t.m[y][x + dx].elevation = 0;
        t.m[y][x + dx].terrain = 'water';
      }
      t.m[9][x].elevation = 1;
      t.put(x, 9, 'factory');
    }
    const good = t.put(40, 28, 'factory');
    t.settle();
    expect(t.joined(good, farm)).toBe(true);
  });

  it('leaves a joined city alone', () => {
    const t = town();
    t.street(20, 20, 30);
    t.put(21, 19, 'farm');
    t.put(28, 19, 'market');
    t.put(25, 21, 'factory');
    const before = t.roads();
    expect(t.settle()).toBe(0);
    expect(t.roads()).toBe(before);
  });

  it('lays no street beside buildings that rail nobody owns already joins', () => {
    const t = town();
    t.street(20, 21, 30);
    const farm = t.put(21, 19, 'farm');
    const factory = t.put(21, 27, 'factory');
    t.put(60, 60, 'train_station'); // the city runs trains of its own
    for (let y = 19; y <= 27; y++) t.put(20, y, 'rail_track').ownerCivId = null;
    expect(t.joined(factory, farm), 'goods already go by train').toBe(true);
    const before = t.roads();
    expect(t.settle()).toBe(0);
    expect(t.roads()).toBe(before);
  });

  it('never paves water, a coal seam, a neighbour, a building or ground the player has just cleared', () => {
    const t = town();
    t.street(20, 20, 30);
    t.put(21, 19, 'farm');
    t.put(25, 27, 'factory');
    // a band between the factory and the street, passable only at x = 40
    for (let x = 0; x < MAP_SIZE; x++) {
      if (x === 40) continue;
      const c = t.m[23][x];
      if (x % 5 === 0) c.resourceNode = 'coal';
      else if (x % 5 === 1) c.ownerCivId = 2;
      else if (x % 5 === 2) t.put(x, 23, 'park');
      else if (x % 5 === 3) stampPlayerCleared(t.ctx, x, 23);
      else {
        c.terrain = 'water';
        c.elevation = 0;
      }
    }
    const kinds = t.m[23].map((c) => `${c.structure}:${c.ownerCivId}:${c.resourceNode}`);
    t.settle();
    expect(t.m[23].map((c) => `${c.structure}:${c.ownerCivId}:${c.resourceNode}`).filter((k, x) => x !== 40 && k !== kinds[x])).toEqual([]);
  });

  it('lays no 2x2 block of road', () => {
    const t = town();
    t.street(20, 20, 30);
    t.put(21, 19, 'farm');
    for (let i = 0; i < 4; i++) t.put(20 + i * 4, 23 + (i % 3), 'factory');
    t.settle();
    for (const c of t.m.flat()) if (c.structure === 'road') expect(wouldCreateRoad2x2(t.m, c.x, c.y)).toBe(false);
  });

  it('does not run a street further than its limit', () => {
    const t = town();
    t.street(20, 20, 30);
    t.put(21, 19, 'farm');
    t.put(25, 20 + AI_FREIGHT_ROADS.maxNewTiles + 6, 'factory');
    expect(t.settle()).toBe(0);
  });
});
