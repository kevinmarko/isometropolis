/**
 * The city tick hands several consumers a tile list it has already collected, instead of letting each walk all 65,536
 * tiles again. A consumer must answer exactly as its own whole-map scan does, so each test here plants the buildings
 * that consumer looks for and compares the two paths.
 */
import { describe, expect, it } from 'vitest';
import { invalidateGridStorageCache, countBatteryYards } from '../sim/cleanTech/storage.ts';
import { WorldState } from '../sim/engine.ts';
import { computeHappiness } from '../sim/happiness.ts';
import { invalidateReserveCache, refreshCivNatureReserve } from '../sim/natureReserve.ts';
import { scanBorderConnections } from '../sim/regional.ts';
import { invalidateWaterfrontCache, refreshCivWaterfront } from '../sim/waterfront.ts';
import type { StructureType, Tile } from '../types.ts';

/** A flat, grassy, civ-owned 40×40 corner with nothing built on it. */
function flatWorld(): WorldState {
  const w = new WorldState('living_pantheon', 7005);
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      Object.assign(w.tiles[y][x], {
        terrain: 'grass',
        elevation: 1,
        structure: 'none',
        zone: 'none',
        resourceNode: 'none',
        ownerCivId: civ.id,
        buildProgress: 100,
        multiTileOrigin: null,
        multiTileSize: null,
        powered: true,
        watered: true,
        elevatedDeck: undefined,
        hasSubwayStation: undefined,
        subwayTunnel: undefined,
      });
    }
  }
  return w;
}

function build(w: WorldState, x: number, y: number, structure: StructureType, extra: Partial<Tile> = {}): Tile {
  const t = w.tiles[y][x];
  Object.assign(t, { structure, buildProgress: 100, hp: 100, maxHp: 100 }, extra);
  return t;
}

/** What the tick collects: every owned tile, row-major. */
const ownedTiles = (w: WorldState): Tile[] => w.tiles.flat().filter((t) => t.ownerCivId !== null);

describe('consumers of the shared tile lists answer like their own whole-map scans', () => {
  it('regional sea links found from the owned-tile list match', () => {
    const w = flatWorld();
    for (let y = 10; y < 14; y++) {
      for (let x = 0; x < 6; x++) Object.assign(w.tiles[y][x], { terrain: 'water', elevation: 0, ownerCivId: null });
    }
    build(w, 6, 12, 'dock');

    const scanned = scanBorderConnections(w.tiles);
    expect(scanBorderConnections(w.tiles, ownedTiles(w))).toEqual(scanned);
    expect(scanned.some((c) => c.kind === 'sea' && c.side === 'W')).toBe(true);
  });

  it('battery parks, reserve lodges and waterfront pieces are found from the built-tile list', () => {
    const w = flatWorld();
    const civ = w.getChosenCiv();
    build(w, 5, 5, 'battery_park');
    build(w, 20, 20, 'reserve_lodge');
    for (let x = 10; x < 14; x++) Object.assign(w.tiles[31][x], { terrain: 'water', elevation: 0 });
    build(w, 10, 30, 'shore_boardwalk');
    build(w, 11, 30, 'arcade_pier');
    const list = w.tiles.flat().filter((t) => t.ownerCivId !== null || t.structure !== 'none');
    const forget = (): void => {
      invalidateGridStorageCache(w);
      invalidateReserveCache(w);
      invalidateWaterfrontCache(w);
    };

    forget();
    const yards = countBatteryYards(w, civ);
    refreshCivNatureReserve(w, civ);
    refreshCivWaterfront(w, civ);
    const reserve = structuredClone(civ.natureReserve);
    const waterfront = structuredClone(civ.waterfront);

    forget();
    civ.natureReserve = undefined;
    civ.waterfront = undefined;
    expect(countBatteryYards(w, civ, list)).toBe(yards);
    refreshCivNatureReserve(w, civ, list);
    refreshCivWaterfront(w, civ, list);
    expect(civ.natureReserve).toEqual(reserve);
    expect(civ.waterfront).toEqual(waterfront);
    expect(yards).toBe(1);
    expect(waterfront).toBeDefined();
  });

  it('car-free streets lift only the mood of the civ that owns them', () => {
    const plazaCiv = (withPlazas: boolean): { mine: number; theirs: number } => {
      const w = flatWorld();
      const civ = w.getChosenCiv();
      const other = w.civs.find((c) => c.id !== civ.id)!;
      if (withPlazas) {
        for (let x = 2; x < 22; x++) build(w, x, 12, 'pedestrian_street', { plazaStyle: 'night_market_street' });
      }
      const green = (c: typeof civ): number => computeHappiness(w, c).needs.find((n) => n.id === 'green')!.score;
      return { mine: green(civ), theirs: green(other) };
    };
    const without = plazaCiv(false);
    const withThem = plazaCiv(true);
    expect(withThem.mine).toBeGreaterThan(without.mine);
    expect(withThem.theirs).toBe(without.theirs);
  });

});
