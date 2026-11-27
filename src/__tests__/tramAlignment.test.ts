/**
 * Tram alignment: stops only on tiles that can draw tram track, stops are chained by geography (not map-scan
 * order) into continuous routes over road tiles that all carry tramRouteMask.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { resetTile } from './helpers/render3dProbe.ts';

function flatWorld(): WorldState {
  const w = new WorldState();
  for (const row of w.tiles) for (const t of row) resetTile(t);
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  w.infiniteMana = true;
  return w;
}

function road(w: WorldState, x: number, y: number): void {
  const t = w.tiles[y][x];
  t.structure = 'road';
  t.buildProgress = 100;
  t.ownerCivId = w.getChosenCiv().id;
}

function tramTiles(w: WorldState): Set<string> {
  const s = new Set<string>();
  for (const l of w.transitLines) if (l.mode === 'tram') for (const p of l.path ?? []) s.add(`${p.x},${p.y}`);
  return s;
}

function connected(w: WorldState, from: string, to: string): boolean {
  const tiles = tramTiles(w);
  const seen = new Set([from]);
  const q = [from];
  while (q.length) {
    const [x, y] = q.pop()!.split(',').map(Number);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = `${x + dx},${y + dy}`;
      if (tiles.has(k) && !seen.has(k)) {
        seen.add(k);
        q.push(k);
      }
    }
  }
  return seen.has(to);
}

function expectContinuous(w: WorldState): void {
  for (const l of w.transitLines.filter((l) => l.mode === 'tram')) {
    const p = l.path!;
    for (let i = 0; i < p.length; i++) {
      const t = w.tiles[p[i].y][p[i].x];
      expect(t.structure).toBe('road');
      expect(t.tramRouteMask ?? 0).not.toBe(0);
      if (i > 0) expect(Math.abs(p[i].x - p[i - 1].x) + Math.abs(p[i].y - p[i - 1].y)).toBe(1);
    }
  }
}

describe('tram alignment', () => {
  it('five stops on a vertical street, placed out of order, share one continuous route', () => {
    const w = flatWorld();
    for (let y = 30; y <= 60; y++) road(w, 40, y);
    for (const y of [45, 30, 60, 38, 52]) {
      expect(w.applyToolToTiles('civ_tram_stop', [{ x: 40, y }]).appliedCount).toBe(1);
    }
    expect(w.transitLines.some((l) => l.mode === 'tram')).toBe(true);
    expectContinuous(w);
    // Straight street: chaining by geography never doubles back, so the route is exactly the street
    expect(tramTiles(w).size).toBe(31);
    for (const y of [30, 38, 45, 52, 60]) expect(connected(w, '40,30', `40,${y}`)).toBe(true);
    expect(w.tiles[60][40].tramRouteMask ?? 0).not.toBe(0);
  });

  it('stops on an L-shaped street, out of scan order, all end up on one route', () => {
    const w = flatWorld();
    for (let y = 30; y <= 50; y++) road(w, 30, y);
    for (let x = 30; x <= 55; x++) road(w, x, 50);
    const stops: Array<[number, number]> = [[55, 50], [30, 30], [42, 50], [30, 41], [36, 50]];
    for (const [x, y] of stops) expect(w.applyToolToTiles('civ_tram_stop', [{ x, y }]).appliedCount).toBe(1);
    expectContinuous(w);
    for (const [x, y] of stops) expect(connected(w, '30,30', `${x},${y}`)).toBe(true);
    expect(tramTiles(w).size).toBe(21 + 25);
  });

  it('refuses tram stops under an elevated deck and on non-road tiles', () => {
    const w = flatWorld();
    for (let x = 30; x <= 40; x++) road(w, x, 50);
    w.tiles[50][33].elevatedDeck = { kind: 'highway' } as never;
    w.tiles[50][34].structure = 'roundabout';
    w.tiles[50][35].structure = 'bridge';
    w.tiles[50][36].structure = 'pedestrian_street';
    expect(w.applyToolToTiles('civ_tram_stop', [{ x: 33, y: 50 }]).appliedCount).toBe(0);
    expect(w.applyToolToTiles('civ_tram_stop', [{ x: 34, y: 50 }]).appliedCount).toBe(0);
    expect(w.applyToolToTiles('civ_tram_stop', [{ x: 35, y: 50 }]).appliedCount).toBe(0);
    expect(w.applyToolToTiles('civ_tram_stop', [{ x: 36, y: 50 }]).appliedCount).toBe(0);
    expect(w.applyToolToTiles('civ_tram_stop', [{ x: 45, y: 50 }]).appliedCount).toBe(0);
    expect(w.applyToolToTiles('civ_tram_stop', [{ x: 31, y: 50 }]).appliedCount).toBe(1);
    expect(w.tiles[50][33].manualStopKind).toBeUndefined();
  });

  it('the tram route never runs over an elevated deck', () => {
    const w = flatWorld();
    for (let x = 30; x <= 40; x++) road(w, x, 50);
    for (let x = 30; x <= 40; x++) road(w, x, 52);
    road(w, 30, 51);
    road(w, 40, 51);
    w.tiles[50][35].elevatedDeck = { kind: 'highway' } as never;
    w.applyToolToTiles('civ_tram_stop', [{ x: 31, y: 50 }]);
    w.applyToolToTiles('civ_tram_stop', [{ x: 39, y: 50 }]);
    expect(tramTiles(w).has('35,50')).toBe(false);
    expect(connected(w, '31,50', '39,50')).toBe(true);
    expectContinuous(w);
  });
});
