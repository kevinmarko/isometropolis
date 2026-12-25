/**
 * Guards for the world-tick shortcuts that replaced walks over the whole map. Each test builds a small city and checks
 * what the game makes of it:
 *
 * - war tick: each civ's armory supply, and war repairs on every damaged tile of a big building
 * - sea level tick: which tiles are coastal lowland (deep water, diagonals, the map's side edges)
 * - city evaluation: an open bike share dock thins traffic on the bike lanes it serves and, through the traffic solver,
 *   puts more commuters on bikes; bike lanes and docks are counted; two stations on a bullet-rail deck get a train line
 * - business supply: a warehouse at the limit of its reach relays a supplier; the nearest direct supplier is used
 */
import { describe, expect, it } from 'vitest';
import { evaluateBusinessEcosystem } from '../sim/businessEcosystem.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { stampHsrDeckTile } from '../sim/hsrPlacement.ts';
import { isCoastalLowlandTile, stepSeaLevelTick } from '../sim/seaLevel.ts';
import { stepWarEconomyTick } from '../sim/war/warEconomyTick.ts';
import { MAP_SIZE, type StructureType, type Tile } from '../types.ts';

/** A world with flat, empty, unowned land everywhere, so only what a test places counts. */
function emptyWorld(): WorldState {
  const w = new WorldState('living_pantheon', 4);
  for (const c of w.civs) c.autoBuild = false;
  for (const row of w.tiles) {
    for (const t of row) {
      t.structure = 'none';
      t.ownerCivId = null;
      t.zone = 'none';
      t.terrain = 'grass';
      t.elevation = 1;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  w.units = [];
  return w;
}

function place(w: WorldState, x: number, y: number, structure: StructureType, civId: number): Tile {
  const t = w.tiles[y][x];
  t.structure = structure;
  t.ownerCivId = civId;
  t.buildProgress = 100;
  t.hp = 100;
  t.maxHp = 100;
  return t;
}

describe('war tick', () => {
  it('gives each civ its own armory supply and repairs every damaged tile of a big building', () => {
    const w = emptyWorld();
    const [a, b] = w.civs.filter((c) => c.isAlive);
    // civ a: one barracks beside a factory, one far from any supplier; civ b: one unsupplied barracks
    place(w, 40, 40, 'barracks', a.id);
    place(w, 44, 40, 'factory', a.id);
    place(w, 40, 90, 'barracks', a.id);
    place(w, 120, 90, 'barracks', b.id);
    // a 2x2 stadium hit on the corner furthest from its origin
    for (const [x, y] of [[60, 60], [61, 60], [60, 61], [61, 61]]) {
      const cell = place(w, x, y, 'stadium', a.id);
      cell.multiTileOrigin = { x: 60, y: 60 };
      cell.multiTileSize = { w: 2, h: 2 };
    }
    w.tiles[61][61].hp = 40;
    w.tiles[90][120].hp = 40;

    stepWarEconomyTick(w);

    expect(a.warEconomy?.armorySupply).toBe(0.5);
    expect(b.warEconomy?.armorySupply).toBe(0);
    expect(w.tiles[61][61].hp).toBeGreaterThan(40);
    expect(w.tiles[90][120].hp).toBeGreaterThan(40);
  });
});

describe('sea level tick', () => {
  it('counts a tile as coastal when any of its eight neighbours is water, also along the side edges', () => {
    const w = emptyWorld();
    const civId = w.getChosenCiv().id;
    const coastal = (land: [number, number], water: [number, number], terrain: Tile['terrain'] = 'water'): number => {
      const l = w.tiles[land[1]][land[0]];
      const s = w.tiles[water[1]][water[0]];
      l.ownerCivId = civId;
      s.terrain = terrain;
      const r = stepSeaLevelTick(w, false);
      l.ownerCivId = null;
      s.terrain = 'grass';
      return r.vulnerableCoastalTiles + r.shieldedCoastalTiles;
    };
    const last = MAP_SIZE - 1;

    expect(coastal([100, 100], [101, 100], 'deep_water'), 'deep water beside').toBe(1);
    expect(coastal([100, 100], [101, 101]), 'water on the diagonal').toBe(1);
    expect(coastal([100, 100], [102, 100]), 'water two tiles away').toBe(0);
    expect(coastal([last - 1, 100], [last, 100]), 'water in the last column').toBe(1);
    expect(coastal([1, 100], [0, 100]), 'water in the first column').toBe(1);
    // the map does not wrap round: the other side is not next door, on this row or the next
    expect(coastal([0, 100], [last, 100]), 'west edge').toBe(0);
    expect(coastal([0, 100], [last, 99]), 'west edge, row above').toBe(0);
    expect(coastal([last, 100], [0, 101]), 'east edge, row below').toBe(0);
  });

  it('counts exactly the owned tiles that isCoastalLowlandTile finds on a real coastline', () => {
    const w = new WorldState('archipelago_realms', 99);
    const civId = w.civs[0].id;
    for (const row of w.tiles) for (const t of row) if ((t.x + t.y) % 2 === 0) t.ownerCivId = civId;
    let coastal = 0;
    for (const row of w.tiles) {
      for (const t of row) if (t.ownerCivId !== null && isCoastalLowlandTile(w.tiles, t)) coastal++;
    }
    expect(coastal).toBeGreaterThan(100);

    const r = stepSeaLevelTick(w, false);

    expect(r.vulnerableCoastalTiles + r.shieldedCoastalTiles).toBe(coastal);
  });
});

/**
 * A powered street from homes (west) to workshops, with two powered bike share docks five tiles south of it, either
 * open or still being built. The two worlds differ in nothing else. Set that far back, a dock serves bikes on more of
 * the street than its own transit boost reaches.
 */
function dockStreet(docksOpen: boolean, era: 1 | 3, bikeLanes: boolean) {
  const w = emptyWorld();
  const civ = w.getChosenCiv();
  civ.era = era;
  for (let x = 30; x <= 60; x++) place(w, x, 40, 'road', civ.id).hasBikeLane = bikeLanes || undefined;
  place(w, 29, 40, 'power_plant', civ.id);
  place(w, 61, 40, 'town_hall', civ.id);
  place(w, 34, 47, 'power_plant', civ.id);
  place(w, 54, 47, 'power_plant', civ.id);
  for (let i = 0; i < 10; i++) {
    place(w, 31 + i, 39, 'house', civ.id);
    place(w, 42 + i, 39, 'workshop', civ.id);
  }
  const docks = [34, 54].map((x) => place(w, x, 45, 'bike_share_dock', civ.id));
  if (!docksOpen) for (const d of docks) d.buildProgress = 50;
  evaluateCitySystems(w); // powers the docks
  evaluateCitySystems(w); // bike lanes are served by the docks that were powered going in
  expect(docks.map((d) => d.powered)).toEqual([true, true]);
  return { civ, street: w.tiles[40] };
}

describe('city evaluation', () => {
  it('an open bike share dock thins traffic on the bike lanes it serves', () => {
    // Age I: the traffic solver has no bikes yet, so only the street's own bike lane rule can use the dock
    const open = dockStreet(true, 1, true);
    const shut = dockStreet(false, 1, true);
    // within a dock's bike reach (6), outside its transit boost (5)
    const xs = [31, 32, 36, 37];
    expect(xs.map((x) => open.street[x].transitCoverage)).toEqual([0, 0, 0, 0]);

    const load = (street: Tile[]) => xs.reduce((sum, x) => sum + (street[x].trafficLoad ?? 0), 0);
    expect(load(open.street)).toBeLessThan(load(shut.street));
  });

  it('an open bike share dock puts more commuters on bikes through the traffic solver', () => {
    // no bike lanes, so the bike lane rule plays no part
    const open = dockStreet(true, 3, false).civ.commuteStats!;
    const shut = dockStreet(false, 3, false).civ.commuteStats!;
    expect(open.modeSplitPct.bike).toBeGreaterThan(shut.modeSplitPct.bike);
  });

  it('counts the bike lanes and docks, and runs a bullet train between stations on an HSR deck', () => {
    const w = emptyWorld();
    const civ = w.getChosenCiv();
    for (let x = 30; x <= 34; x++) place(w, x, 40, 'road', civ.id).hasBikeLane = true;
    place(w, 29, 40, 'power_plant', civ.id);
    place(w, 32, 41, 'bike_share_dock', civ.id);
    for (let x = 60; x <= 80; x++) stampHsrDeckTile(w.tiles[60][x], civ.id, {});
    place(w, 62, 61, 'train_station', civ.id);
    place(w, 78, 61, 'train_station', civ.id);

    evaluateCitySystems(w);

    expect(civ.bikeLaneTiles).toBe(5);
    expect(civ.bikeShareDocks).toBe(1);
    expect(w.transitLines.filter((l) => l.mode === 'hsr' && l.civId === civ.id)).not.toHaveLength(0);
  });
});

/** Place a business with a street below it, which is its delivery dock. */
function business(w: WorldState, x: number, y: number, structure: StructureType): Tile {
  const civId = w.getChosenCiv().id;
  place(w, x, y + 1, 'road', civId);
  return place(w, x, y, structure, civId);
}

/** A street from (x0, y0) to (x1, y1), straight along one axis. Goods only travel where freight can go. */
function street(w: WorldState, x0: number, y0: number, x1: number, y1: number): void {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) place(w, x, y, 'road', w.getChosenCiv().id);
}

describe('business supply', () => {
  it('a warehouse exactly at its reach from both ends relays a supplier too far to deliver direct', () => {
    const w = emptyWorld();
    // a warehouse reaches 18 tiles; a direct delivery reaches 24
    const mill = business(w, 50, 50, 'furniture_mill');
    business(w, 68, 50, 'warehouse');
    business(w, 86, 50, 'lumber_camp');
    street(w, 50, 51, 86, 51);

    const r = evaluateBusinessEcosystem(w.tiles, w.getChosenCiv());

    expect(r.report.hubRelayedCount).toBe(1);
    expect(r.tileBonuses.get(mill)?.note).toMatch(/^B2B Linked/);
  });

  it('draws on the nearest supplier, leaving the others free for businesses only they can reach', () => {
    const w = emptyWorld();
    // suppliers serve four buyers each, and are considered top to bottom: the spare one, a distant one, the near one
    business(w, 44, 40, 'lumber_camp');
    business(w, 200, 45, 'lumber_camp');
    business(w, 58, 49, 'lumber_camp');
    const mills = [54, 55, 56, 57].map((x) => business(w, x, 49, 'furniture_mill'));
    mills.push(business(w, 34, 52, 'furniture_mill')); // only the spare supplier is in its range
    street(w, 33, 50, 200, 50);
    street(w, 33, 51, 33, 53);
    street(w, 44, 41, 44, 49);
    street(w, 200, 46, 200, 49);

    const r = evaluateBusinessEcosystem(w.tiles, w.getChosenCiv());

    for (const mill of mills) expect(r.tileBonuses.get(mill)?.note, `mill at ${mill.x}`).toMatch(/^B2B Linked/);
  });
});
