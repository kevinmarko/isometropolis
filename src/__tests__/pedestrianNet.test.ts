import { describe, expect, it } from 'vitest';
import {
  crosswalkSites,
  crosswalkSitesAtTile,
  isGradeSeparatedCrossing,
  isWalkableRoad,
} from '../sim/pedestrianNet.ts';
import type { RoadStyle, Tile } from '../types.ts';

const N = 20;

function grid(): Tile[][] {
  const rows: Tile[][] = [];
  for (let y = 0; y < N; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < N; x++) row.push({ structure: 'none', level: 1 } as unknown as Tile);
    rows.push(row);
  }
  return rows;
}

function road(tiles: Tile[][], x: number, y: number, style: RoadStyle = 'street', extra: Partial<Tile> = {}): void {
  Object.assign(tiles[y][x], { structure: 'road', roadStyle: style, ...extra });
}

describe('pedestrianNet', () => {
  it('classifies walkable tiles', () => {
    const tiles = grid();
    road(tiles, 1, 1, 'street');
    road(tiles, 2, 1, 'highway');
    road(tiles, 3, 1, 'dirt');
    road(tiles, 4, 1, 'bike_green');
    road(tiles, 5, 1, 'avenue_4lane', { elevatedDeck: { kind: 'highway' } as Tile['elevatedDeck'] });
    road(tiles, 6, 1, 'street', { isTunnel: true });
    Object.assign(tiles[2][1], { structure: 'pedestrian_street' });
    Object.assign(tiles[2][2], { structure: 'roundabout' });
    Object.assign(tiles[2][3], { structure: 'bridge', roadStyle: 'street' });
    Object.assign(tiles[2][4], { structure: 'bridge', roadStyle: 'highway' });
    const ok = [[1, 1], [1, 2], [2, 2], [3, 2]];
    const bad = [[2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [4, 2], [9, 9]];
    for (const [x, y] of ok) expect(isWalkableRoad(tiles[y][x]), `${x},${y}`).toBe(true);
    for (const [x, y] of bad) expect(isWalkableRoad(tiles[y][x]), `${x},${y}`).toBe(false);
    expect(isWalkableRoad(undefined)).toBe(false);
  });

  it('puts a zebra on every arm of a 4-way junction', () => {
    const tiles = grid();
    for (let i = 3; i <= 7; i++) {
      road(tiles, i, 5);
      road(tiles, 5, i);
    }
    const s = crosswalkSitesAtTile(tiles, 5, 5);
    expect(s.map((c) => c.arm).sort()).toEqual(['E', 'N', 'S', 'W']);
    expect(s.every((c) => c.kind === 'junction')).toBe(true);
    expect(s.find((c) => c.arm === 'N')!.axis).toBe('NS');
    expect(s.find((c) => c.arm === 'E')!.axis).toBe('EW');
  });

  it('puts zebras on a T-junction and a bend, but not on a plain straight or dead end', () => {
    const tiles = grid();
    for (let i = 3; i <= 7; i++) road(tiles, i, 5);
    road(tiles, 5, 6);
    expect(crosswalkSitesAtTile(tiles, 5, 5).map((c) => c.arm).sort()).toEqual(['E', 'S', 'W']);
    expect(crosswalkSitesAtTile(tiles, 3, 5)).toEqual([]); // dead end
    const b = grid();
    road(b, 5, 5);
    road(b, 6, 5);
    road(b, 5, 6);
    expect(crosswalkSitesAtTile(b, 5, 5).map((c) => c.arm).sort()).toEqual(['E', 'S']);
  });

  it('adds mid-block zebras on a 12-tile straight run, away from the ends', () => {
    const tiles = grid();
    for (let x = 2; x < 14; x++) road(tiles, x, 8);
    // cross streets at both ends make them junctions
    road(tiles, 2, 7);
    road(tiles, 13, 9);
    const all = crosswalkSites(tiles).filter((c) => c.kind === 'midblock');
    expect(all.length).toBeGreaterThanOrEqual(1);
    expect(all.length).toBeLessThanOrEqual(3);
    for (const c of all) {
      expect(c.axis).toBe('EW');
      expect(c.y).toBe(8);
      expect(c.x).toBeGreaterThan(3);
      expect(c.x).toBeLessThan(12);
    }
    // deterministic
    expect(crosswalkSites(tiles).length).toBe(crosswalkSites(tiles).length);
  });

  it('no mid-block zebra on a run shorter than 4', () => {
    const tiles = grid();
    for (let x = 2; x < 7; x++) road(tiles, x, 8); // 5 tiles -> 3 straight hosts
    expect(crosswalkSites(tiles).filter((c) => c.kind === 'midblock')).toEqual([]);
  });

  it('never paints on highways, ramps, interchanges, dirt or rail crossings', () => {
    const tiles = grid();
    for (let x = 2; x < 14; x++) road(tiles, x, 3, 'highway');
    for (let x = 2; x < 14; x++) road(tiles, x, 5, 'dirt');
    for (let x = 2; x < 14; x++) road(tiles, x, 7, 'bike_green');
    Object.assign(tiles[10][5], { structure: 'highway_ramp' });
    Object.assign(tiles[10][6], { structure: 'highway_interchange' });
    expect(crosswalkSites(tiles)).toEqual([]);

    const rail = grid();
    for (let x = 2; x < 14; x++) road(rail, x, 8);
    for (let y = 5; y < 12; y++) road(rail, 6, y);
    const before = crosswalkSitesAtTile(rail, 6, 8).length;
    expect(before).toBe(4);
    rail[8][6].hasRailCrossing = true;
    expect(crosswalkSitesAtTile(rail, 6, 8)).toEqual([]);
    expect(crosswalkSites(rail).some((c) => c.x === 6 && c.y === 8)).toBe(false);
  });

  it('does not draw a crosswalk toward a highway arm', () => {
    const tiles = grid();
    for (let x = 2; x < 9; x++) road(tiles, x, 8);
    road(tiles, 5, 7, 'highway');
    // street straight along EW with a highway tile on its side: still straight, no junction arm to the highway
    expect(crosswalkSitesAtTile(tiles, 5, 8).some((c) => c.kind === 'junction')).toBe(false);
  });

  it('detects grade-separated crossings (street under a highway overpass)', () => {
    const t = { structure: 'road', roadStyle: 'highway', hasOverpass: true, roadDir: 2, level: 1 } as unknown as Tile;
    expect(isGradeSeparatedCrossing(t)).toBe(true);
    expect(isGradeSeparatedCrossing({ ...t, roadDir: 1 } as Tile)).toBe(true);
    expect(isGradeSeparatedCrossing({ ...t, hasOverpass: false } as Tile)).toBe(false);
    expect(isGradeSeparatedCrossing({ structure: 'road', roadStyle: 'street' } as Tile)).toBe(false);
    expect(isGradeSeparatedCrossing(undefined)).toBe(false);
  });

  it('caches by version', () => {
    const tiles = grid();
    for (let x = 2; x < 14; x++) road(tiles, x, 8);
    const a = crosswalkSites(tiles, 1);
    expect(crosswalkSites(tiles, 1)).toBe(a);
    expect(crosswalkSites(tiles, 2)).not.toBe(a);
  });
});
