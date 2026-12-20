import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  RESERVE_LINK_GAP,
  RESERVE_PIECES,
  collectReserveComplexes,
  findNaturalSetpieces,
  findReserveComplexAt,
  invalidateReserveCache,
  isReservePiece,
  refreshCivNatureReserve,
  reefClimateOf,
  reserveCacheStats,
  reservePlacementVeto,
  reserveRelaxesTerrain,
  reserveTier,
  type ReserveComplex,
} from '../sim/natureReserve.ts';
import { computeHappiness, invalidateHappinessCache } from '../sim/happiness.ts';
import { NATURE_SPEND_WEIGHT, evaluateCivTourism } from '../sim/tourism.ts';
import { reserveInspectorHtml, reserveNextSteps } from '../ui/reserveInspector.ts';
import type { StructureType, Tile } from '../types.ts';

/** Flat dry grass (elevation 1) from 10..50 in both directions, owned by the chosen civ. */
function makeWorld(): WorldState {
  const w = new WorldState('living_pantheon', 404, false, { rivals: false });
  w.infiniteMana = true;
  const civ = w.getChosenCiv()!;
  civ.era = 3;
  for (let y = 10; y <= 50; y++) {
    for (let x = 10; x <= 50; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = civ.id;
      t.powered = true;
      t.watered = true;
      t.resourceNode = 'none';
      t.hasWaterfall = undefined;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  return w;
}

const SIZE: Partial<Record<StructureType, { w: number; h: number }>> = {
  reserve_lodge: { w: 2, h: 1 },
  wildlife_enclosure: { w: 2, h: 2 },
  coastal_aquarium: { w: 3, h: 2 },
  botanical_dome: { w: 2, h: 2 },
};

/** Writes a finished piece straight into the tiles (as the engine would), origin first. */
function put(w: WorldState, st: StructureType, ox: number, oy: number): void {
  const civ = w.getChosenCiv()!;
  const sz = SIZE[st] ?? { w: 1, h: 1 };
  for (let dy = 0; dy < sz.h; dy++) {
    for (let dx = 0; dx < sz.w; dx++) {
      const t = w.tiles[oy + dy][ox + dx];
      t.structure = st;
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.hp = 100;
      t.maxHp = 100;
      t.powered = true;
      t.multiTileOrigin = sz.w * sz.h > 1 ? { x: ox, y: oy } : null;
      t.multiTileSize = sz.w * sz.h > 1 ? { w: sz.w, h: sz.h } : null;
    }
  }
  invalidateReserveCache(w);
}

/** A Trailhead: lodge at (20,20) and two trail segments. */
function trailhead(w: WorldState): void {
  put(w, 'reserve_lodge', 20, 20);
  put(w, 'nature_boardwalk', 22, 20);
  put(w, 'nature_boardwalk', 23, 20);
}

function only(w: WorldState): ReserveComplex {
  const list = collectReserveComplexes(w.tiles, w.getChosenCiv()!.id);
  expect(list).toHaveLength(1);
  return list[0];
}

describe('natural setpieces', () => {
  it('finds a waterfall setpiece where hasWaterfall is set', () => {
    const w = makeWorld();
    w.tiles[30][30].hasWaterfall = true;
    const found = findNaturalSetpieces(w.tiles, 20, 20, 40, 40);
    expect(found).toEqual([{ kind: 'waterfall', x: 30, y: 30 }]);
  });

  it('finds a canyon where a river tile has cliffs >= 2 elevation on both sides', () => {
    const w = makeWorld();
    for (let y = 28; y <= 30; y++) {
      for (const x of [29, 31]) w.tiles[y][x].elevation = 3;
      const river = w.tiles[y][30];
      river.terrain = 'water';
      river.elevation = 0;
    }
    const found = findNaturalSetpieces(w.tiles, 24, 24, 36, 36);
    expect(found.filter((s) => s.kind === 'canyon')).toHaveLength(1);
    // a one-step bank is not a canyon
    for (let y = 28; y <= 30; y++) for (const x of [29, 31]) w.tiles[y][x].elevation = 1;
    expect(findNaturalSetpieces(w.tiles, 24, 24, 36, 36).filter((s) => s.kind === 'canyon')).toHaveLength(0);
  });

  it('reef = >= 12 shallow water tiles within radius 3 of the query tile on tropical/atoll climates only', () => {
    const w = makeWorld();
    for (let y = 30; y <= 33; y++) {
      for (let x = 30; x <= 33; x++) {
        w.tiles[y][x].terrain = 'water';
        w.tiles[y][x].elevation = 0;
      }
    }
    const kinds = (c?: 'tropical' | 'temperate') =>
      findNaturalSetpieces(w.tiles, 31, 31, 31, 31, c).map((s) => s.kind);
    expect(kinds('tropical')).toEqual(['reef']);
    expect(kinds('temperate')).toEqual([]);
    expect(kinds(undefined)).toEqual([]);
    // 11 shallow tiles in the 7x7 window are not enough
    for (const [x, y] of [[33, 33], [32, 33], [31, 33], [33, 32], [33, 31]]) {
      w.tiles[y][x].terrain = 'grass';
      w.tiles[y][x].elevation = 1;
    }
    expect(kinds('tropical')).toEqual([]);
  });

  it('finds geothermal vents on dry land beside lava, and not on the lava itself', () => {
    const w = makeWorld();
    for (const x of [30, 31, 32]) w.tiles[30][x].terrain = 'lava';
    const found = findNaturalSetpieces(w.tiles, 24, 24, 38, 38).filter((s) => s.kind === 'geothermal');
    expect(found.length).toBeGreaterThanOrEqual(1);
    for (const s of found) expect(w.tiles[s.y][s.x].terrain).not.toBe('lava');
    // two lava tiles are not enough
    w.tiles[30][32].terrain = 'grass';
    expect(findNaturalSetpieces(w.tiles, 24, 24, 38, 38).filter((s) => s.kind === 'geothermal')).toEqual([]);
  });

  it('coral reefs also count on the atoll preset, whatever its climate, and nowhere else', () => {
    expect(reefClimateOf('temperate', 'atoll_lagoon')).toBe('tropical');
    expect(reefClimateOf('tropical', 'living_pantheon')).toBe('tropical');
    expect(reefClimateOf('temperate', 'living_pantheon')).toBe('temperate');
    expect(reefClimateOf(undefined, 'alpine_fjord')).toBeUndefined();

    const reefWorld = (climate: 'temperate' | 'tropical', preset: 'living_pantheon' | 'atoll_lagoon'): WorldState => {
      const w = makeWorld();
      w.climate = climate;
      w.mapPreset = preset;
      for (let y = 30; y <= 33; y++) {
        for (let x = 30; x <= 33; x++) {
          w.tiles[y][x].terrain = 'water';
          w.tiles[y][x].elevation = 0;
        }
      }
      // a lodge + two trails + an enclosure beside the shallows (reef is the only setpiece)
      put(w, 'reserve_lodge', 26, 30);
      put(w, 'nature_boardwalk', 28, 30);
      put(w, 'nature_boardwalk', 29, 30);
      put(w, 'wildlife_enclosure', 26, 32);
      w.markTileDirty(26, 30);
      return w;
    };
    const tierOf = (w: WorldState): number => {
      refreshCivNatureReserve(w, w.getChosenCiv()!);
      return w.getChosenCiv()!.natureReserve!.bestTier;
    };
    expect(tierOf(reefWorld('temperate', 'living_pantheon'))).toBe(1);
    expect(tierOf(reefWorld('tropical', 'living_pantheon'))).toBe(2);
    expect(tierOf(reefWorld('temperate', 'atoll_lagoon'))).toBe(2);
    // and a dome on a slope beside that reef relaxes on the atoll, but not on a temperate map
    const atoll = reefWorld('temperate', 'atoll_lagoon');
    const temperate = reefWorld('temperate', 'living_pantheon');
    refreshCivNatureReserve(atoll, atoll.getChosenCiv()!);
    refreshCivNatureReserve(temperate, temperate.getChosenCiv()!);
    expect(reserveRelaxesTerrain('botanical_dome', 36, 30, atoll.tiles)).toBe(true);
    expect(reserveRelaxesTerrain('botanical_dome', 36, 30, temperate.tiles)).toBe(false);

    // The engine's own placement check sees the reef from the very first click, before any city pass has run on a
    // new or just-loaded world (it passes the world's climate instead of waiting for the pass to record it).
    const fresh = reefWorld('temperate', 'atoll_lagoon');
    const engine = fresh as unknown as { canRelaxFootprint(st: StructureType, x: number, y: number): boolean };
    expect(engine.canRelaxFootprint('botanical_dome', 36, 30)).toBe(true);
    expect(reserveRelaxesTerrain('botanical_dome', 36, 30, fresh.tiles)).toBe(false); // no climate given, none recorded
  });

  it('deep water is not a reef', () => {
    const w = makeWorld();
    for (let y = 30; y <= 33; y++) {
      for (let x = 30; x <= 33; x++) {
        w.tiles[y][x].terrain = 'deep_water';
        w.tiles[y][x].elevation = 0;
      }
    }
    expect(findNaturalSetpieces(w.tiles, 28, 28, 36, 36, 'tropical')).toEqual([]);
  });

  it('only scans the bounds it is given and tolerates bounds off the map', () => {
    const w = makeWorld();
    w.tiles[30][30].hasWaterfall = true;
    expect(findNaturalSetpieces(w.tiles, 10, 10, 20, 20)).toEqual([]);
    expect(() => findNaturalSetpieces(w.tiles, -50, -50, 5, 5)).not.toThrow();
    expect(() => findNaturalSetpieces(w.tiles, 9999, 9999, 99999, 99999)).not.toThrow();
  });
});

describe('placement', () => {
  it('a dome beside a setpiece may sit on a 1-elevation slope and on trees without clearing them', () => {
    const w = makeWorld();
    w.tiles[30][30].hasWaterfall = true;
    // 2x2 site at (33,30): two heights, all forest with timber
    for (const [x, y] of [[33, 30], [34, 30], [33, 31], [34, 31]]) {
      const t = w.tiles[y][x];
      t.terrain = 'forest';
      t.resourceNode = 'timber';
      t.resourceAmount = 40;
      t.elevation = x === 34 ? 2 : 1;
    }
    expect(reservePlacementVeto('botanical_dome', 33, 30, w.tiles, 2, 2)).toBeNull();
    expect(reserveRelaxesTerrain('botanical_dome', 33, 30, w.tiles)).toBe(true);

    const r = w.applyToolToTiles('civ_biodome', [{ x: 33, y: 30 }]);
    expect(r.appliedCount).toBe(1);
    for (const [x, y] of [[33, 30], [34, 30], [33, 31], [34, 31]]) {
      const t = w.tiles[y][x];
      expect(t.structure).toBe('botanical_dome');
      expect(t.terrain).toBe('forest');
      expect(t.resourceNode).toBe('timber');
      expect(t.elevation).toBe(x === 34 ? 2 : 1);
    }
    expect(w.tiles[30][30].hasWaterfall).toBe(true);
  });

  it('the same dome 20 tiles from any setpiece keeps the old flat-dry-land rule', () => {
    const w = makeWorld();
    w.tiles[30][30].hasWaterfall = true;
    for (const [x, y] of [[33, 30], [34, 30], [33, 31], [34, 31]]) {
      w.tiles[y][x].terrain = 'forest';
      w.tiles[y][x].elevation = x === 34 ? 2 : 1;
    }
    // same uneven site, but the setpiece is 20 tiles further away
    w.tiles[30][30].hasWaterfall = undefined;
    w.tiles[30][12].hasWaterfall = true;
    const veto = reservePlacementVeto('botanical_dome', 33, 30, w.tiles, 2, 2);
    expect(veto).not.toBeNull();
    expect(veto).toContain('flat dry land');
    expect(veto!.endsWith('.')).toBe(false);
    expect(reserveRelaxesTerrain('botanical_dome', 33, 30, w.tiles)).toBe(false);
    expect(w.applyToolToTiles('civ_biodome', [{ x: 33, y: 30 }]).appliedCount).toBe(0);
    for (const [x, y] of [[33, 30], [34, 30], [33, 31], [34, 31]]) expect(w.tiles[y][x].structure).toBe('none');
  });

  it('a flat dome site far from any setpiece is still fine and clears trees as before', () => {
    const w = makeWorld();
    for (const [x, y] of [[40, 40], [41, 40], [40, 41], [41, 41]]) w.tiles[y][x].terrain = 'forest';
    expect(reservePlacementVeto('botanical_dome', 40, 40, w.tiles, 2, 2)).toBeNull();
    expect(reserveRelaxesTerrain('botanical_dome', 40, 40, w.tiles)).toBe(false);
    expect(w.applyToolToTiles('civ_biodome', [{ x: 40, y: 40 }]).appliedCount).toBe(1);
    expect(w.tiles[40][40].terrain).toBe('grass');
  });

  it('a dome or tower on a flat site can still replace the player\'s own building, with or without a setpiece nearby', () => {
    for (const [tool, st] of [['civ_biodome', 'botanical_dome'], ['civ_observation_tower', 'observation_tower']] as const) {
      for (const waterfall of [false, true]) {
        const w = makeWorld();
        if (waterfall) w.tiles[30][36].hasWaterfall = true; // 3 tiles from the 2x2 at (33,30)
        // own house in the footprint, plus a tree and resource node on the neighbouring cell
        const house = w.tiles[30][33];
        house.structure = 'house';
        house.ownerCivId = w.getChosenCiv()!.id;
        house.buildProgress = 100;
        w.tiles[31][34].terrain = 'forest';
        w.tiles[31][34].resourceNode = 'timber';
        w.tiles[31][34].resourceAmount = 40;
        expect(reserveRelaxesTerrain(st, 33, 30, w.tiles), `${st} relaxes: ${waterfall}`).toBe(waterfall);
        const r = w.applyToolToTiles(tool, [{ x: 33, y: 30 }]);
        expect(r.appliedCount, `${tool} over own house, waterfall ${waterfall}: ${r.reason ?? ''}`).toBe(1);
        expect(w.tiles[30][33].structure).toBe(st);
        // flat site: the normal rule applies, so trees and nodes under it are cleared exactly as before
        if (st === 'botanical_dome') {
          expect(w.tiles[31][34].terrain).toBe('grass');
          expect(w.tiles[31][34].resourceNode).toBe('none');
        }
      }
    }
  });

  it('beside a setpiece a rough site still works by the relaxed rule, never clears a building, and says so plainly', () => {
    const w = makeWorld();
    w.tiles[30][30].hasWaterfall = true;
    for (const [x, y] of [[33, 30], [34, 30], [33, 31], [34, 31]]) {
      const t = w.tiles[y][x];
      t.terrain = 'forest';
      t.resourceNode = 'timber';
      t.resourceAmount = 40;
      t.elevation = x === 34 ? 2 : 1;
    }
    // a house on the rough site: neither rule lets the dome replace it
    const house = w.tiles[31][33];
    house.structure = 'house';
    house.ownerCivId = w.getChosenCiv()!.id;
    house.buildProgress = 100;
    const refused = w.applyToolToTiles('civ_biodome', [{ x: 33, y: 30 }]);
    expect(refused.appliedCount).toBe(0);
    expect(refused.reason ?? '').toMatch(/clear of buildings/);
    expect(refused.reason ?? '').not.toMatch(/requires a flat/);
    expect(w.tiles[31][33].structure).toBe('house');
    // clear the house and the same site is built, trees and the setpiece untouched
    house.structure = 'none';
    expect(w.applyToolToTiles('civ_biodome', [{ x: 33, y: 30 }]).appliedCount).toBe(1);
    expect(w.tiles[30][34].terrain).toBe('forest');
    expect(w.tiles[30][34].resourceNode).toBe('timber');
    expect(w.tiles[30][30].hasWaterfall).toBe(true);
  });

  it('relaxing never applies against a cliff or water, and tolerates off-map or missing tiles', () => {
    const w = makeWorld();
    w.tiles[30][30].hasWaterfall = true;
    expect(reserveRelaxesTerrain('botanical_dome', 33, 30, w.tiles)).toBe(true);
    w.tiles[30][36].elevation = 3; // a cliff cell two tiles from the site
    expect(reserveRelaxesTerrain('botanical_dome', 33, 30, w.tiles)).toBe(true); // not adjacent to the 2x2 yet
    w.tiles[30][35].elevation = 3; // adjacent east of (34,30)
    expect(reserveRelaxesTerrain('botanical_dome', 33, 30, w.tiles)).toBe(false);
    w.tiles[30][35].elevation = 1;
    w.tiles[29][33].terrain = 'water';
    w.tiles[29][33].elevation = 0;
    expect(reserveRelaxesTerrain('botanical_dome', 33, 30, w.tiles)).toBe(false);

    expect(reserveRelaxesTerrain('botanical_dome', -3, -3, w.tiles)).toBe(false);
    expect(reserveRelaxesTerrain('botanical_dome', 9999, 9999, w.tiles)).toBe(false);
    expect(reserveRelaxesTerrain('observation_tower', 33, 30, [])).toBe(false);
    expect(reserveRelaxesTerrain('botanical_dome', 33, 30, undefined as unknown as Tile[][])).toBe(false);
    expect(reserveRelaxesTerrain('zoo', 33, 30, w.tiles)).toBe(false);
  });

  it('a sky needle beside a setpiece may also stand on a gentle slope', () => {
    const w = makeWorld();
    w.tiles[30][30].hasWaterfall = true;
    w.tiles[31][33].elevation = 2;
    expect(reserveRelaxesTerrain('observation_tower', 33, 31, w.tiles)).toBe(true);
    expect(reservePlacementVeto('observation_tower', 33, 31, w.tiles)).toBeNull();
  });

  it('coastal_aquarium needs a shore tile', () => {
    const w = makeWorld();
    // 3x2 at (30,30): inland
    expect(reservePlacementVeto('coastal_aquarium', 30, 30, w.tiles, 3, 2)).toContain('shore');
    // sea to the south of the footprint
    for (let x = 28; x <= 36; x++) {
      for (let y = 32; y <= 35; y++) {
        w.tiles[y][x].terrain = 'water';
        w.tiles[y][x].elevation = 0;
      }
    }
    expect(reservePlacementVeto('coastal_aquarium', 30, 30, w.tiles, 3, 2)).toBeNull();
    expect(w.applyToolToTiles('civ_coastal_aquarium', [{ x: 30, y: 30 }]).appliedCount).toBe(1);
  });

  it('reserve_lodge placed on deep water is refused with a plain reason', () => {
    const w = makeWorld();
    for (const [x, y] of [[40, 40], [41, 40]]) {
      w.tiles[y][x].terrain = 'deep_water';
      w.tiles[y][x].elevation = 0;
    }
    const veto = reservePlacementVeto('reserve_lodge', 40, 40, w.tiles, 2, 1);
    expect(veto).toBe('Reserve Lodge needs dry land, not water');
    expect(w.applyToolToTiles('civ_reserve_lodge', [{ x: 40, y: 40 }]).appliedCount).toBe(0);
    expect(reservePlacementVeto('reserve_lodge', 20, 20, w.tiles, 2, 1)).toBeNull();
  });

  it('a lodge, trail and enclosure place on ordinary land, and a trail is refused in water', () => {
    const w = makeWorld();
    expect(w.applyToolToTiles('civ_reserve_lodge', [{ x: 20, y: 20 }]).appliedCount).toBe(1);
    // one tile per stroke: a multi-tile drag of this tool is refused by the engine's fixed-footprint rule (see report)
    expect(w.applyToolToTiles('civ_nature_boardwalk', [{ x: 22, y: 20 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_nature_boardwalk', [{ x: 23, y: 20 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_wildlife_enclosure', [{ x: 24, y: 20 }]).appliedCount).toBe(1);
    w.tiles[28][28].terrain = 'water';
    w.tiles[28][28].elevation = 0;
    expect(reservePlacementVeto('nature_boardwalk', 28, 28, w.tiles)).toContain('dry land');
  });

  it('leaves docks, arcade piers and marina berths over shallow water to the waterfront rules', () => {
    const w = makeWorld();
    for (let y = 30; y <= 32; y++) {
      for (let x = 30; x <= 33; x++) {
        w.tiles[y][x].terrain = 'water';
        w.tiles[y][x].elevation = 0;
      }
    }
    for (const st of ['dock', 'arcade_pier', 'marina_berth'] as StructureType[]) {
      expect(reservePlacementVeto(st, 30, 30, w.tiles, 2, 1)).toBeNull();
      expect(reservePlacementVeto(st, 31, 31, w.tiles, 1, 1)).toBeNull();
    }
  });

  it('a setpiece 6 tiles from the site relaxes the rules, 7 tiles does not', () => {
    const w = makeWorld();
    // dome footprint x 33..34, y 30..31; box distance to (40,30) is 6, to (41,30) is 7
    w.tiles[30][40].hasWaterfall = true;
    expect(reserveRelaxesTerrain('botanical_dome', 33, 30, w.tiles)).toBe(true);
    w.tiles[30][40].hasWaterfall = undefined;
    w.tiles[30][41].hasWaterfall = true;
    expect(reserveRelaxesTerrain('botanical_dome', 33, 30, w.tiles)).toBe(false);
  });

  it('never edits terrain or elevation, and ignores structures it does not govern', () => {
    const w = makeWorld();
    w.tiles[30][30].hasWaterfall = true;
    const snap = (): string =>
      JSON.stringify([30, 31].map((y) => w.tiles[y].map((t) => [t.terrain, t.elevation, t.resourceNode, t.structure])));
    w.tiles[31][32].terrain = 'forest';
    w.tiles[31][32].resourceNode = 'timber';
    w.tiles[31][32].elevation = 2;
    const before = snap();
    reservePlacementVeto('botanical_dome', 31, 30, w.tiles, 2, 2);
    reserveRelaxesTerrain('botanical_dome', 31, 30, w.tiles);
    expect(snap()).toBe(before);
    for (const st of ['road', 'zoo', 'dock', 'none'] as StructureType[]) {
      expect(reservePlacementVeto(st, 30, 30, w.tiles, 4, 4)).toBeNull();
    }
    expect(RESERVE_PIECES.every((p) => isReservePiece(p))).toBe(true);
    expect(isReservePiece('zoo')).toBe(false);
  });
});

describe('complexes and tiers', () => {
  it('pieces within the link gap form one complex, a gap of 3 makes two', () => {
    expect(RESERVE_LINK_GAP).toBe(2);
    const w = makeWorld();
    put(w, 'reserve_lodge', 20, 20); // x 20..21
    put(w, 'nature_boardwalk', 23, 20); // one empty tile (22): gap 2 -> same complex
    expect(collectReserveComplexes(w.tiles, w.getChosenCiv()!.id)).toHaveLength(1);
    put(w, 'nature_boardwalk', 30, 20);
    put(w, 'reserve_lodge', 30, 24); // 3 apart from the first group: its own complex
    const list = collectReserveComplexes(w.tiles, w.getChosenCiv()!.id);
    expect(list).toHaveLength(2);
    // gap of 3 (two empty tiles) is not linked
    const w2 = makeWorld();
    put(w2, 'reserve_lodge', 20, 20);
    put(w2, 'nature_boardwalk', 24, 20); // empty 22, 23
    const c = collectReserveComplexes(w2.tiles, w2.getChosenCiv()!.id);
    expect(c).toHaveLength(1);
    expect(c[0].trails).toBe(0);
    expect(c[0].linked).toHaveLength(1);
  });

  const base = { lodges: 0, trails: 0, enclosures: 0, domes: 0, towers: 0, aquariums: 0, setpoints: 0 };
  const cases: Array<[string, Partial<typeof base>, 0 | 1 | 2 | 3]> = [
    ['nothing', {}, 0],
    ['lodge only', { lodges: 1 }, 0],
    ['lodge + 1 trail', { lodges: 1, trails: 1 }, 0],
    ['trails without a lodge', { trails: 4, enclosures: 1, setpoints: 1 }, 0],
    ['lodge + 2 trails', { lodges: 1, trails: 2 }, 1],
    ['tier 1 + enclosure, no setpiece', { lodges: 1, trails: 2, enclosures: 1 }, 1],
    ['tier 1 + setpiece, no enclosure or dome', { lodges: 1, trails: 2, setpoints: 1 }, 1],
    ['tier 1 + enclosure + setpiece', { lodges: 1, trails: 2, enclosures: 1, setpoints: 1 }, 2],
    ['tier 1 + dome + setpiece', { lodges: 1, trails: 2, domes: 1, setpoints: 1 }, 2],
    ['dome + enclosure + tower, no aquarium, 5 trails', { lodges: 1, trails: 5, domes: 1, enclosures: 1, towers: 1, setpoints: 1 }, 2],
    ['dome + enclosure + tower + 6 trails', { lodges: 1, trails: 6, domes: 1, enclosures: 1, towers: 1, setpoints: 1 }, 3],
    ['dome + enclosure + tower + aquarium', { lodges: 1, trails: 2, domes: 1, enclosures: 1, towers: 1, aquariums: 1, setpoints: 1 }, 3],
    ['everything but the tower', { lodges: 1, trails: 8, domes: 1, enclosures: 1, aquariums: 1, setpoints: 2 }, 2],
    ['everything but a setpiece', { lodges: 1, trails: 8, domes: 1, enclosures: 1, towers: 1, aquariums: 1 }, 1],
  ];
  for (const [name, patch, tier] of cases) {
    it(`tier thresholds: ${name} -> ${tier}`, () => {
      expect(reserveTier({ ...base, ...patch })).toBe(tier);
    });
  }

  it('no setpiece nearby caps the complex at tier 1', () => {
    const w = makeWorld();
    trailhead(w);
    put(w, 'wildlife_enclosure', 24, 20);
    const c = only(w);
    expect(c.setpoints).toBe(0);
    expect(c.tier).toBe(1);
  });

  it('a setpiece within 6 tiles lifts a Trailhead with an enclosure to Nature Reserve; beyond 6 it does not', () => {
    const w = makeWorld();
    trailhead(w);
    put(w, 'wildlife_enclosure', 24, 20);
    w.tiles[20][32].hasWaterfall = true; // enclosure covers x 24..25, so 32 is 7 away
    expect(only(w).tier).toBe(1);
    w.tiles[20][32].hasWaterfall = undefined;
    w.tiles[20][31].hasWaterfall = true; // 6 away
    const c = only(w);
    expect(c.tier).toBe(2);
    expect(c.setpieces).toEqual([{ kind: 'waterfall', x: 31, y: 20 }]);
  });

  it('terraforming the waterfall away drops the complex from 2 to 1 without throwing', () => {
    const w = makeWorld();
    const civ = w.getChosenCiv()!;
    trailhead(w);
    put(w, 'wildlife_enclosure', 24, 20);
    w.tiles[18][21].hasWaterfall = true;
    refreshCivNatureReserve(w, civ);
    expect(civ.natureReserve!.bestTier).toBe(2);
    // sculpt the waterfall away (a terraform edit marks the tile dirty)
    w.tiles[18][21].hasWaterfall = undefined;
    w.tiles[18][21].elevation = 1;
    w.markTileDirty(21, 18);
    expect(() => refreshCivNatureReserve(w, civ)).not.toThrow();
    expect(civ.natureReserve!.bestTier).toBe(1);
    expect(civ.natureReserve!.complexes).toBe(1);
    // the lodge keeps standing
    expect(w.tiles[20][20].structure).toBe('reserve_lodge');
  });

  it('a World Heritage Reserve is built from the full piece set beside a waterfall', () => {
    const w = makeWorld();
    const civ = w.getChosenCiv()!;
    // sea to the south for the aquarium, a setpiece to the north
    for (let x = 14; x <= 40; x++) {
      for (let y = 25; y <= 28; y++) {
        w.tiles[y][x].terrain = 'water';
        w.tiles[y][x].elevation = 0;
      }
    }
    w.tiles[18][21].hasWaterfall = true;
    trailhead(w);
    put(w, 'wildlife_enclosure', 24, 20);
    put(w, 'botanical_dome', 26, 20);
    put(w, 'observation_tower', 28, 20);
    put(w, 'coastal_aquarium', 22, 23);
    refreshCivNatureReserve(w, civ);
    const c = only(w);
    expect(c).toMatchObject({ lodges: 1, trails: 2, enclosures: 1, domes: 1, towers: 1, aquariums: 1, tier: 3 });
    expect(civ.natureReserve).toMatchObject({ complexes: 1, bestTier: 3, arrivalWeight: 110, wellbeing: 6 });
  });

  it('an unfinished or burning piece does not count', () => {
    const w = makeWorld();
    trailhead(w);
    w.tiles[20][23].buildProgress = 40;
    expect(only(w).trails).toBe(1);
    expect(only(w).tier).toBe(0);
    w.tiles[20][23].buildProgress = 100;
    w.tiles[20][22].onFire = 5;
    expect(only(w).trails).toBe(1);
  });

  it('several complexes stack with diminishing returns', () => {
    const w = makeWorld();
    const civ = w.getChosenCiv()!;
    trailhead(w);
    put(w, 'reserve_lodge', 36, 36);
    put(w, 'nature_boardwalk', 38, 36);
    put(w, 'nature_boardwalk', 39, 36);
    refreshCivNatureReserve(w, civ);
    expect(civ.natureReserve!.complexes).toBe(2);
    expect(civ.natureReserve!.arrivalWeight).toBe(20 + Math.round(20 * 0.7));
  });

  it('a complex owned by another civ is not counted', () => {
    const w = makeWorld();
    const civ = w.getChosenCiv()!;
    trailhead(w);
    for (const t of w.tiles.flat()) if (t.structure === 'reserve_lodge' || t.structure === 'nature_boardwalk') t.ownerCivId = civ.id + 7;
    invalidateReserveCache(w);
    expect(collectReserveComplexes(w.tiles, civ.id)).toHaveLength(0);
    refreshCivNatureReserve(w, civ);
    expect(civ.natureReserve).toEqual({ complexes: 0, bestTier: 0, arrivalWeight: 0, wellbeing: 0 });
    expect(collectReserveComplexes(w.tiles, civ.id + 7)).toHaveLength(1);
  });

  it('demolishing the lodge empties the summary on the next pass', () => {
    const w = makeWorld();
    const civ = w.getChosenCiv()!;
    trailhead(w);
    refreshCivNatureReserve(w, civ);
    expect(civ.natureReserve!.bestTier).toBe(1);
    for (const x of [20, 21]) {
      w.tiles[20][x].structure = 'none';
      w.tiles[20][x].multiTileOrigin = null;
    }
    refreshCivNatureReserve(w, civ); // same render version: the cached lodge list is rechecked, not trusted
    expect(civ.natureReserve!.complexes).toBe(0);
  });

  it('the city pass runs the refresh and old saves without the field are fine', () => {
    const w = makeWorld();
    const civ = w.getChosenCiv()!;
    civ.natureReserve = undefined;
    refreshCivNatureReserve(w, civ);
    expect(civ.natureReserve).toEqual({ complexes: 0, bestTier: 0, arrivalWeight: 0, wellbeing: 0 });
  });
});

describe('effects', () => {
  function tierTwo(w: WorldState): void {
    trailhead(w);
    put(w, 'wildlife_enclosure', 24, 20);
    w.tiles[18][21].hasWaterfall = true;
  }

  function tourismOf(w: WorldState): number {
    const civ = w.getChosenCiv()!;
    const owned: Tile[] = [];
    for (const row of w.tiles) for (const t of row) if (t.ownerCivId === civ.id) owned.push(t);
    return evaluateCivTourism(w, civ, {
      ownedTiles: owned,
      borderConnections: [],
      transitLines: w.transitLines,
      ferryLinesCount: 0,
      avgCrime: 5,
    }).visitorsTotal;
  }

  it('arrivalWeight feeds evaluateCivTourism (tourism report rises when a tier-2 complex is added)', () => {
    const w = makeWorld();
    const civ = w.getChosenCiv()!;
    refreshCivNatureReserve(w, civ);
    const before = tourismOf(w);
    tierTwo(w);
    refreshCivNatureReserve(w, civ);
    expect(civ.natureReserve!.arrivalWeight).toBe(55);
    expect(civ.natureReserve!.wellbeing).toBe(4);
    expect(tourismOf(w)).toBeGreaterThan(before);
  });

  it('nature visitors get their own gateway line and spend weight instead of diluting the other gateways', () => {
    const w = makeWorld();
    const civ = w.getChosenCiv()!;
    tierTwo(w);
    refreshCivNatureReserve(w, civ);
    const owned: Tile[] = [];
    for (const row of w.tiles) for (const t of row) if (t.ownerCivId === civ.id) owned.push(t);
    const report = evaluateCivTourism(w, civ, {
      ownedTiles: owned,
      borderConnections: [],
      transitLines: w.transitLines,
      ferryLinesCount: 0,
      avgCrime: 5,
    });
    const gw = report.arrivalsByGateway;
    expect(gw.nature ?? 0).toBeGreaterThan(0);
    // the breakdown adds up to the total again
    const sum = gw.ferry + gw.grandCentral + gw.highway + gw.airdock + (gw.airport ?? 0) + (gw.cruise ?? 0) + (gw.nature ?? 0);
    expect(sum).toBe(report.visitorsTotal);
    // this test city has no other gateway, so the average spend is the nature visitors' own, not the 1.0 floor
    expect(sum).toBe(gw.nature);
    expect(report.economy!.spendQualityMult).toBeCloseTo(NATURE_SPEND_WEIGHT, 2);
  });

  it('wellbeing raises civ happiness by a bounded amount (<= +6)', () => {
    const w = makeWorld();
    const civ = w.getChosenCiv()!;
    refreshCivNatureReserve(w, civ);
    invalidateHappinessCache();
    const green = (): number => computeHappiness(w, civ).needs.find((n) => n.id === 'green')!.score;
    const before = green();
    // a big reserve: many tier-3-sized complexes still cap at +6
    tierTwo(w);
    put(w, 'reserve_lodge', 36, 36);
    put(w, 'nature_boardwalk', 38, 36);
    put(w, 'nature_boardwalk', 39, 36);
    put(w, 'reserve_lodge', 12, 40);
    put(w, 'nature_boardwalk', 14, 40);
    put(w, 'nature_boardwalk', 15, 40);
    refreshCivNatureReserve(w, civ);
    expect(civ.natureReserve!.wellbeing).toBeGreaterThan(0);
    expect(civ.natureReserve!.wellbeing).toBeLessThanOrEqual(6);
    invalidateHappinessCache();
    const after = green();
    expect(after).toBeGreaterThanOrEqual(before);
    expect(after - before).toBeLessThanOrEqual(6);
  });

  it('a single complex gives exactly 20 / 55 / 110 visitors and 2 / 4 / 6 wellbeing at tiers 1 / 2 / 3', () => {
    const w = makeWorld();
    const civ = w.getChosenCiv()!;
    trailhead(w);
    refreshCivNatureReserve(w, civ);
    expect(civ.natureReserve).toMatchObject({ bestTier: 1, arrivalWeight: 20, wellbeing: 2 });
    put(w, 'wildlife_enclosure', 24, 20);
    w.tiles[18][21].hasWaterfall = true;
    refreshCivNatureReserve(w, civ);
    expect(civ.natureReserve).toMatchObject({ bestTier: 2, arrivalWeight: 55, wellbeing: 4 });
    put(w, 'botanical_dome', 26, 20);
    put(w, 'observation_tower', 28, 20);
    for (const x of [30, 31, 32, 33]) put(w, 'nature_boardwalk', x, 20);
    refreshCivNatureReserve(w, civ);
    expect(civ.natureReserve).toMatchObject({ bestTier: 3, arrivalWeight: 110, wellbeing: 6 });
  });

  it('only structure edits re-walk the map for lodges, not construction progress or an idle pass', () => {
    const w = makeWorld();
    const civ = w.getChosenCiv()!;
    trailhead(w);
    refreshCivNatureReserve(w, civ);
    const walks = reserveCacheStats.walks;
    for (let i = 0; i < 50; i++) refreshCivNatureReserve(w, civ);
    expect(reserveCacheStats.walks).toBe(walks);
    // a construction step only dirties for rendering: the structure version does not move
    const rv = w.renderDirtyVersion;
    const sv = w.structureDirtyVersion;
    w.markTileDirty(40, 40, false, 'progress');
    w.renderDirtyVersion++;
    expect(w.renderDirtyVersion).toBeGreaterThan(rv);
    expect(w.structureDirtyVersion).toBe(sv);
    refreshCivNatureReserve(w, civ);
    expect(reserveCacheStats.walks).toBe(walks);
    // a real structure change walks once
    w.markTileDirty(40, 40);
    refreshCivNatureReserve(w, civ);
    expect(reserveCacheStats.walks).toBe(walks + 1);
    expect(civ.natureReserve!.bestTier).toBe(1);
  });
});

describe('inspector', () => {
  it('inspector names the tier, lists missing pieces in plain words and the setpiece found', () => {
    const w = makeWorld();
    trailhead(w);
    w.tiles[18][21].hasWaterfall = true;
    const c = findReserveComplexAt(w.tiles, w.tiles[20][23])!;
    expect(c).not.toBeNull();
    expect(c.tier).toBe(1);
    const html = reserveInspectorHtml(c);
    expect(html).toContain('Trailhead');
    expect(html).toContain('Add a Wildlife Enclosure to reach Nature Reserve');
    expect(html).toContain('Waterfall');
    expect(html).not.toMatch(/undefined|NaN|\[object/);
  });

  it('with no setpiece nearby it says what to look for', () => {
    const w = makeWorld();
    trailhead(w);
    put(w, 'wildlife_enclosure', 24, 20);
    const html = reserveInspectorHtml(findReserveComplexAt(w.tiles, w.tiles[20][20])!);
    expect(html).toContain('waterfall, reef, canyon or geothermal vents');
    expect(html).toContain('Trailhead');
  });

  it('a tier 2 complex asks for the pieces of a World Heritage Reserve, a tier 3 says it is complete', () => {
    const w = makeWorld();
    trailhead(w);
    put(w, 'wildlife_enclosure', 24, 20);
    w.tiles[18][21].hasWaterfall = true;
    const two = reserveInspectorHtml(findReserveComplexAt(w.tiles, w.tiles[20][20])!);
    expect(two).toContain('Nature Reserve');
    expect(two).toContain('Add a Botanical Biodome to reach World Heritage Reserve');
    expect(two).toContain('Add a Sky Needle to reach World Heritage Reserve');
    put(w, 'botanical_dome', 26, 20);
    put(w, 'observation_tower', 28, 20);
    for (const x of [30, 31, 32, 33]) put(w, 'nature_boardwalk', x, 20);
    const c = findReserveComplexAt(w.tiles, w.tiles[20][20])!;
    expect(c.tier).toBe(3);
    expect(reserveInspectorHtml(c)).toContain('World Heritage Reserve');
    expect(reserveInspectorHtml(c)).not.toContain('to reach');
  });

  it('says to finish a lodge that is still being built', () => {
    const w = makeWorld();
    put(w, 'reserve_lodge', 20, 20);
    w.tiles[20][20].buildProgress = 30;
    w.tiles[20][21].buildProgress = 30;
    const c = findReserveComplexAt(w.tiles, w.tiles[20][20])!;
    expect(c.lodgesUnfinished).toBe(1);
    const html = reserveInspectorHtml(c);
    expect(html).toContain('Finish building your Reserve Lodge to reach Trailhead');
    expect(html).not.toContain('Add a Reserve Lodge');
    // no lodge at all would say add one
    expect(reserveNextSteps({ ...c, lodgesUnfinished: 0 })[0]).toBe('Add a Reserve Lodge to reach Trailhead');
  });

  it('a lone dome or an empty tile has no complex', () => {
    const w = makeWorld();
    put(w, 'botanical_dome', 26, 20);
    expect(findReserveComplexAt(w.tiles, w.tiles[20][26])).toBeNull();
    expect(findReserveComplexAt(w.tiles, w.tiles[40][40])).toBeNull();
  });
});
