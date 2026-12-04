/**
 * Ground track and an Elevated Rail viaduct are separate levels (sim/railRouting.ts): a train changes level only on a
 * ramp, at a rail stop, or where a viaduct end runs straight onto track.
 */
import { describe, expect, it } from 'vitest';
import { type ToolApplyOutcome, WorldState } from '../sim/engine.ts';
import { ensureElRailRamps } from '../sim/elRailRamps.ts';
import { RAIL_DECK, RAIL_GROUND, findRailRoute, railPathLevels } from '../sim/railRouting.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import { MAP_SIZE, type Coord, type StructureType, type Tile } from '../types.ts';
import { resetTile } from './helpers/render3dProbe.ts';

const Y = 50;

function flatWorld(): WorldState {
  const w = new WorldState();
  for (const row of w.tiles) {
    for (const t of row) {
      resetTile(t);
      t.resourceNode = 'none';
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      t.historic = false;
      t.hasRailCrossing = false;
      t.hasOverpass = false;
      t.roadStyle = undefined;
      t.diagEdges = undefined;
      t.waterPipe = undefined;
    }
  }
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  w.infiniteMana = true;
  w.markAllRenderDirty();
  return w;
}

function put(w: WorldState, x: number, y: number, structure: StructureType): Tile {
  const t = w.tiles[y][x];
  t.structure = structure;
  t.ownerCivId = w.chosenCivId;
  t.buildProgress = 100;
  return t;
}

function track(w: WorldState, x0: number, x1: number, y = Y): void {
  for (let x = x0; x <= x1; x++) put(w, x, y, 'rail_track');
}

function trackNS(w: WorldState, x: number, y0: number, y1: number): void {
  for (let y = y0; y <= y1; y++) put(w, x, y, 'rail_track');
}

function deck(w: WorldState, x: number, y: number, dir: 2 | 4 = 2): void {
  w.tiles[y][x].elevatedDeck = { kind: 'el_rail', roadDir: dir };
}

const route = (w: WorldState, a: Coord, b: Coord) =>
  findRailRoute(w.tiles, a, b, {
    passable: (x, y) => {
      const t = w.tiles[y][x];
      return t.structure !== 'none' || t.elevatedDeck?.kind === 'el_rail';
    },
  });

describe('a viaduct passing over or beside track is not a junction', () => {
  it('crossing over ground track: each level goes straight through, neither turns onto the other', () => {
    const w = flatWorld();
    track(w, 40, 50);
    for (let y = 44; y <= 56; y++) deck(w, 45, y, 4);
    expect(route(w, { x: 40, y: Y }, { x: 50, y: Y })?.path).toHaveLength(11);
    expect(route(w, { x: 45, y: 44 }, { x: 45, y: 56 })?.levels.every((l) => l === RAIL_DECK)).toBe(true);
    expect(route(w, { x: 40, y: Y }, { x: 45, y: 44 })).toBeNull();
    expect(route(w, { x: 45, y: 56 }, { x: 50, y: Y })).toBeNull();
  });

  it('running side by side with track: no way across', () => {
    const w = flatWorld();
    track(w, 40, 50);
    for (let x = 40; x <= 50; x++) deck(w, x, Y + 1);
    expect(route(w, { x: 40, y: Y }, { x: 50, y: Y + 1 })).toBeNull();
    expect(route(w, { x: 40, y: Y + 1 }, { x: 50, y: Y })).toBeNull();
  });

  it('a viaduct end over crossing track does not join it', () => {
    const w = flatWorld();
    track(w, 40, 50);
    for (let y = 44; y <= Y; y++) deck(w, 45, y, 4);
    expect(route(w, { x: 45, y: 44 }, { x: 40, y: Y })).toBeNull();
    expect(route(w, { x: 45, y: 44 }, { x: 50, y: Y })).toBeNull();
  });
});

describe('where trains change level', () => {
  it('on a ramp: ground track up to the viaduct and back down', () => {
    const w = flatWorld();
    track(w, 40, 43);
    for (let x = 44; x <= 48; x++) deck(w, x, Y);
    track(w, 49, 52);
    ensureElRailRamps(w.tiles);
    const r = route(w, { x: 40, y: Y }, { x: 52, y: Y })!;
    expect(r.path).toHaveLength(13);
    expect(r.levels[6]).toBe(RAIL_DECK);
    expect(r.levels[0]).toBe(RAIL_GROUND);
    expect(r.levels[12]).toBe(RAIL_GROUND);
    expect(route(w, { x: 52, y: Y }, { x: 40, y: Y })?.path).toHaveLength(13);
  });

  it('a ramp is only entered along its own axis', () => {
    const w = flatWorld();
    track(w, 40, 43);
    for (let x = 44; x <= 50; x++) deck(w, x, Y);
    ensureElRailRamps(w.tiles);
    const ramp = w.tiles[Y].find((t) => t.elevatedDeck?.isRamp && t.x < 46)!;
    put(w, ramp.x, Y + 1, 'rail_track');
    expect(route(w, { x: ramp.x, y: Y + 1 }, { x: 50, y: Y })).toBeNull();
  });

  it('at a station, through its track mouths: ground track in, viaduct out the other end', () => {
    const w = flatWorld();
    track(w, 40, 44);
    put(w, 45, Y, 'train_station'); // aligned E-W by the track on its west side
    for (let x = 46; x <= 52; x++) deck(w, x, Y, 2);
    expect(route(w, { x: 40, y: Y }, { x: 52, y: Y })).not.toBeNull();
  });

  it('a viaduct or track meeting a station flank is not connected (only the track mouths are)', () => {
    const w = flatWorld();
    track(w, 40, 44);
    put(w, 45, Y, 'train_station');
    for (let y = Y + 1; y <= 56; y++) deck(w, 45, y, 4);
    expect(route(w, { x: 40, y: Y }, { x: 45, y: 56 })).toBeNull();
    const w2 = flatWorld();
    track(w2, 40, 44);
    put(w2, 45, Y, 'train_station');
    trackNS(w2, 45, Y + 1, Y + 6);
    expect(route(w2, { x: 40, y: Y }, { x: 45, y: Y + 6 })).toBeNull();
  });

  it('where a viaduct end runs straight onto track with no ramp', () => {
    const w = flatWorld();
    track(w, 40, 44);
    for (let x = 45; x <= 48; x++) deck(w, x, Y);
    expect(route(w, { x: 40, y: Y }, { x: 48, y: Y })).not.toBeNull();
  });
});

describe('joins that have no room for a ramp, as the tools lay them', () => {
  const lay = (w: WorldState, tool: 'civ_rail' | 'civ_el_rail', a: Coord, b: Coord): ToolApplyOutcome =>
    w.applyToolToTiles(tool, w.planCorridor({ tool, start: a, end: b, flipBend: false }).coords);
  const reaches = (w: WorldState, a: Coord, b: Coord): boolean => route(w, a, b) !== null;

  it('double track onto a double viaduct connects on both tracks', () => {
    const w = flatWorld();
    for (const y of [Y, Y + 1]) {
      lay(w, 'civ_rail', { x: 30, y }, { x: 39, y });
      lay(w, 'civ_el_rail', { x: 40, y }, { x: 48, y });
      lay(w, 'civ_rail', { x: 49, y }, { x: 58, y });
    }
    for (const y of [Y, Y + 1]) expect(reaches(w, { x: 30, y }, { x: 58, y })).toBe(true);
  });

  it.each([Y, Y - 1])('Rail Track turning off a viaduct end, dragged from row %i, connects', (from) => {
    const w = flatWorld();
    lay(w, 'civ_el_rail', { x: 40, y: Y }, { x: 48, y: Y });
    lay(w, 'civ_rail', { x: 48, y: from }, { x: 48, y: 42 });
    expect(reaches(w, { x: 40, y: Y }, { x: 48, y: 42 })).toBe(true);
    expect(reaches(w, { x: 48, y: 42 }, { x: 40, y: Y })).toBe(true);
  });

  it('stations in line with both ends of the viaduct are served', () => {
    const w = flatWorld();
    put(w, 39, Y, 'train_station');
    put(w, 51, Y, 'train_station');
    lay(w, 'civ_el_rail', { x: 40, y: Y }, { x: 50, y: Y });
    expect(reaches(w, { x: 51, y: Y }, { x: 39, y: Y })).toBe(true);
  });

  it.each([48, 49])('a station beside the viaduct (flank, x=%i) is not served', (x) => {
    const w = flatWorld();
    put(w, x, Y - 1, 'train_station');
    put(w, 39, Y, 'train_station');
    lay(w, 'civ_el_rail', { x: 40, y: Y }, { x: 50, y: Y });
    expect(reaches(w, { x, y: Y - 1 }, { x: 39, y: Y })).toBe(false);
  });

  it('a diagonal corridor leaving the foot of a ramp connects', () => {
    const w = flatWorld();
    lay(w, 'civ_el_rail', { x: 40, y: Y }, { x: 48, y: Y });
    lay(w, 'civ_rail', { x: 49, y: Y }, { x: 50, y: Y });
    lay(w, 'civ_rail', { x: 50, y: Y }, { x: 56, y: Y - 6 });
    expect(reaches(w, { x: 40, y: Y }, { x: 56, y: Y - 6 })).toBe(true);
  });

  it('warns when a new viaduct leaves a branch line meeting only the track underneath', () => {
    const w = flatWorld();
    lay(w, 'civ_rail', { x: 30, y: Y }, { x: 60, y: Y });
    lay(w, 'civ_rail', { x: 45, y: Y - 1 }, { x: 45, y: 40 });
    const out = lay(w, 'civ_el_rail', { x: 40, y: Y }, { x: 50, y: Y });
    expect(out.reason).toContain(`branch line at (45, ${Y})`);
    expect(reaches(w, { x: 45, y: 40 }, { x: 30, y: Y })).toBe(false);
    expect(reaches(w, { x: 30, y: Y }, { x: 60, y: Y })).toBe(true);
    // The advice works: a station on the branch beside the viaduct links the two.
    put(w, 45, Y - 1, 'train_station');
    expect(reaches(w, { x: 45, y: 40 }, { x: 40, y: Y })).toBe(true);
  });

  it('says nothing about a line that simply crosses underneath', () => {
    const w = flatWorld();
    lay(w, 'civ_rail', { x: 45, y: 40 }, { x: 45, y: 60 });
    const out = lay(w, 'civ_el_rail', { x: 40, y: Y }, { x: 50, y: Y });
    expect(out.reason ?? '').not.toContain('branch line');
  });
});

describe('viaduct built over its own track', () => {
  const stacked = (): WorldState => {
    const w = flatWorld();
    trackNS(w, 45, 40, 56);
    for (let y = 44; y <= 52; y++) deck(w, 45, y, 4);
    return w;
  };

  it('keeps a through route and reports one level the whole way', () => {
    const w = stacked();
    const r = route(w, { x: 45, y: 46 }, { x: 45, y: 50 })!;
    expect(new Set(r.levels).size).toBe(1);
  });

  it('recovers levels from stored coordinates, using the preferred level where both fit', () => {
    const w = stacked();
    const path = [46, 47, 48, 49].map((y) => ({ x: 45, y }));
    expect(railPathLevels(w.tiles, path, RAIL_DECK)).toEqual([1, 1, 1, 1]);
    expect(railPathLevels(w.tiles, path, RAIL_GROUND)).toEqual([0, 0, 0, 0]);
  });

  it('follows a path that runs under a crossing viaduct on the ground', () => {
    const w = flatWorld();
    track(w, 40, 50);
    for (let y = 44; y <= 56; y++) deck(w, 45, y, 4);
    const path = [43, 44, 45, 46, 47].map((x) => ({ x, y: Y }));
    expect(railPathLevels(w.tiles, path, RAIL_DECK)).toEqual([0, 0, 0, 0, 0]);
  });
});

describe('trains and lines in the world', () => {
  it('a custom line cannot be routed from track onto a viaduct that only crosses it', () => {
    const w = flatWorld();
    track(w, 40, 50);
    for (let y = 44; y <= 56; y++) deck(w, 45, y, 4);
    const line = w.createTransitLine({ mode: 'rail', from: { x: 40, y: Y }, to: { x: 45, y: 44 } })!;
    // Unroutable lines keep their two anchors only.
    expect(line.path).toEqual([
      { x: 40, y: Y },
      { x: 45, y: 44 },
    ]);
  });

  it('a free train on the ground passes under the viaduct and stays on the ground', () => {
    const w = flatWorld();
    track(w, 40, 50);
    for (let y = 44; y <= 56; y++) deck(w, 45, y, 4);
    put(w, 40, Y, 'train_station');
    const train = w.spawnUnit({
      role: 'train',
      civId: w.chosenCivId,
      x: 40.5,
      y: Y + 0.5,
      tx: 40.5,
      ty: Y + 0.5,
      state: 'idle',
      homeX: 40,
      homeY: Y,
      carryType: 'none',
      carryAmount: 0,
      hp: 100,
      maxHp: 100,
      attack: 0,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
    });
    const visited = new Set<string>();
    for (let i = 0; i < 400; i++) {
      stepUnitsRealtime(w, 0.05);
      visited.add(`${Math.floor(train.x)},${Math.floor(train.y)}`);
    }
    expect(visited.has('47,50')).toBe(true);
    expect([...visited].every((k) => k.endsWith(`,${Y}`))).toBe(true);
    expect(train.railLevel).toBe(RAIL_GROUND);
    // Remembered for drawing: it is on the ground where it ran under the viaduct.
    expect(train.railUnder).toEqual([Y * MAP_SIZE + 45]);
  });
});
