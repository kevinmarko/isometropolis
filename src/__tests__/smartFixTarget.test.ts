import { describe, expect, it } from 'vitest';
import { locateSmartFixTarget } from '../sim/smartFixTarget.ts';
import { recommendSmartToolForTile } from '../sim/smartTools.ts';
import type { Tile } from '../types.ts';

const N = 24;

function grid(): Tile[][] {
  const g: Tile[][] = [];
  for (let y = 0; y < N; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < N; x++) {
      row.push({
        x,
        y,
        terrain: 'grass',
        elevation: 1,
        structure: 'none',
        zone: 'none',
        onFire: 0,
        trafficLoad: 0,
      } as unknown as Tile);
    }
    g.push(row);
  }
  return g;
}

function road(g: Tile[][], x: number, y: number, load = 0): void {
  g[y][x].structure = 'road';
  g[y][x].trafficLoad = load;
}

const keys = (cs: { x: number; y: number }[]): string[] => cs.map((c) => `${c.x},${c.y}`).sort();

describe('Smart Fix target', () => {
  it('points a roundabout at the busiest junction, not the jammed tile that was inspected', () => {
    const g = grid();
    for (let x = 2; x < 20; x++) road(g, x, 10, 80);
    for (let y = 4; y < 16; y++) road(g, 13, y, 60);
    const rec = recommendSmartToolForTile(g[10][9], 1);
    expect(rec.tool).toBe('civ_roundabout');
    const t = locateSmartFixTarget(g, 9, 10, rec)!;
    expect(t.spot).toEqual([{ x: 13, y: 10 }]);
    // The camera frames both the inspected tile and the junction.
    expect(t.focus).toEqual({ x: 11, y: 10 });
  });

  it('outlines the whole jammed street to widen, stopping where traffic eases', () => {
    const g = grid();
    for (let x = 2; x <= 8; x++) road(g, x, 5, 75);
    for (let x = 9; x <= 14; x++) road(g, x, 5, 20);
    const rec = recommendSmartToolForTile(g[5][4], 2);
    // widening keeps the road's type (a road with no style set is cobble)
    expect(rec.roadStyle).toBe('cobble');
    const t = locateSmartFixTarget(g, 4, 5, rec)!;
    // The corridor is where to drag the wider road, so it is the spot.
    expect(keys(t.spot)).toEqual(keys([2, 3, 4, 5, 6, 7, 8].map((x) => ({ x, y: 5 }))));
    expect(t.area).toEqual([]);
  });

  it('draws the shortest link from a cut-off building to the street', () => {
    const g = grid();
    for (let y = 0; y < N; y++) road(g, 3, y);
    const house = g[8][9];
    house.structure = 'house';
    house.missingUtility = 'road';
    const rec = recommendSmartToolForTile(house, 1);
    expect(rec.label).toContain('Connect Street');
    const t = locateSmartFixTarget(g, 9, 8, rec)!;
    // Lots 8..4 on row 8; the last one touches the road at x=3.
    expect(keys(t.spot)).toEqual(keys([8, 7, 6, 5, 4].map((x) => ({ x, y: 8 }))));
  });

  it('gathers neighbouring homes without power across a street and offers a free road-side lot', () => {
    const g = grid();
    for (let y = 0; y < N; y++) road(g, 10, y);
    for (const [x, y] of [
      [8, 6],
      [9, 6],
      [11, 6],
      [11, 7],
    ]) {
      g[y][x].structure = 'house';
      g[y][x].missingUtility = 'power';
    }
    g[6][14].structure = 'house'; // powered, not part of the cluster
    const rec = recommendSmartToolForTile(g[6][8], 1);
    expect(rec.tool).toBe('civ_power');
    const t = locateSmartFixTarget(g, 8, 6, rec)!;
    expect(keys(t.area)).toEqual(keys([{ x: 8, y: 6 }, { x: 9, y: 6 }, { x: 11, y: 6 }, { x: 11, y: 7 }]));
    expect(t.spot).toHaveLength(1);
    const lot = g[t.spot[0].y][t.spot[0].x];
    expect(lot.structure).toBe('none');
    expect(Math.abs(lot.x - 10)).toBe(1); // next to the street
  });

  it('has nothing to point at on a healthy lot', () => {
    const g = grid();
    g[5][5].structure = 'house';
    const rec = recommendSmartToolForTile(g[5][5], 1);
    expect(rec.tool).toBe('inspect');
    expect(locateSmartFixTarget(g, 5, 5, rec)).toBeNull();
  });
  it('points a water main at the streets beside the dry homes, not at a lot', () => {
    const g = grid();
    for (let x = 0; x < N; x++) road(g, x, 7);
    for (const [x, y] of [
      [5, 6],
      [6, 6],
      [6, 8],
    ]) {
      g[y][x].structure = 'house';
      g[y][x].missingUtility = 'water';
    }
    const rec = recommendSmartToolForTile(g[6][5], 1);
    expect(rec.tool).toBe('civ_aqueduct');
    const t = locateSmartFixTarget(g, 5, 6, rec)!;
    expect(keys(t.area)).toEqual(keys([{ x: 5, y: 6 }, { x: 6, y: 6 }, { x: 6, y: 8 }]));
    expect(keys(t.spot)).toEqual(keys([{ x: 5, y: 7 }, { x: 6, y: 7 }]));
  });

  it('only offers a park lot close enough to scrub the smog, never under an elevated line, building over a home if it must', () => {
    const g = grid();
    for (let y = 0; y < N; y++) road(g, 12, y);
    for (const [x, y] of [
      [13, 5],
      [13, 6],
    ]) {
      g[y][x].structure = 'factory';
      g[y][x].pollution = 80;
    }
    // Every road-side lot near the smog is taken except one under an elevated rail and one far away.
    for (let y = 0; y < N; y++) {
      for (const x of [11, 13]) if (g[y][x].structure === 'none') g[y][x].structure = 'house';
    }
    g[4][11].structure = 'none';
    g[4][11].elevatedDeck = { kind: 'el_rail', roadDir: 0 } as Tile['elevatedDeck'];
    g[20][11].structure = 'none';
    const rec = recommendSmartToolForTile(g[5][13], 1);
    expect(rec.tool).toBe('civ_park');
    // No empty lot in reach: build over the nearest small home instead, and say so.
    const over = locateSmartFixTarget(g, 13, 5, rec)!;
    expect(over.spot).toHaveLength(1);
    expect(g[over.spot[0].y][over.spot[0].x].structure).toBe('house');
    expect(over.spot[0]).not.toEqual({ x: 11, y: 4 });
    expect(over.hint).toContain('build the park over this small lot');
    // An empty lot two tiles from the smog wins over building on a home.
    g[7][11].structure = 'none';
    expect(locateSmartFixTarget(g, 13, 5, rec)!.spot).toEqual([{ x: 11, y: 7 }]);
  });
});
