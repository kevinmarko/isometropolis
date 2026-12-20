import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CIV } from '../render3d/buildings/civicKit.ts';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  WATERFRONT_LINK_GAP,
  collectWaterfrontComplexes,
  findWaterfrontComplexAt,
  invalidateWaterfrontCache,
  isWaterfrontPiece,
  listBerthTiles,
  paintBeach,
  refreshCivWaterfront,
  waterfrontCensusStats,
  waterfrontLeisureScore,
  waterfrontPlacementVeto,
} from '../sim/waterfront.ts';
import { waterfrontInspectorHtml } from '../ui/waterfrontInspector.ts';
import { isNavigableWater } from '../sim/maritime.ts';
import { applySculptBrush } from '../sim/terraformBrushes.ts';
import { MAP_SIZE, type Civilization, type Coord, type StructureType, type Tile } from '../types.ts';
import { OX, OY, build, hasColour, place, resetPatch, resetTile } from './helpers/render3dProbe.ts';

type Kind = 'land' | 'sand' | 'water' | 'deep';

function baseWorld(seed = 404): { w: WorldState; civ: Civilization } {
  const w = new WorldState('living_pantheon', seed, false, { rivals: false });
  w.infiniteMana = true;
  const civ = w.getChosenCiv()!;
  civ.era = 3;
  return { w, civ };
}

function setTile(w: WorldState, civ: Civilization, x: number, y: number, kind: Kind): void {
  const t = w.tiles[y][x];
  t.structure = 'none';
  t.zone = 'none';
  t.ownerCivId = civ.id;
  t.powered = true;
  t.watered = true;
  t.multiTileOrigin = null;
  t.multiTileSize = null;
  t.elevatedDeck = undefined;
  t.underCanal = undefined;
  t.hasWaterfall = undefined;
  t.resourceNode = 'none';
  t.resourceAmount = 0;
  t.buildProgress = 100;
  t.hp = 100;
  t.maxHp = 100;
  t.onFire = 0;
  t.plagueTimer = 0;
  t.blockaded = false;
  t.missingUtility = 'none';
  if (kind === 'land') {
    t.terrain = 'grass';
    t.elevation = 1;
  } else if (kind === 'sand') {
    t.terrain = 'sand';
    t.elevation = 1;
  } else if (kind === 'water') {
    t.terrain = 'water';
    t.elevation = 0;
  } else {
    t.terrain = 'deep_water';
    t.elevation = 0;
  }
}

function region(w: WorldState, civ: Civilization, x0: number, y0: number, x1: number, y1: number, kindAt: (x: number, y: number) => Kind): void {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) setTile(w, civ, x, y, kindAt(x, y));
}

/** Land for y < 24, shallow sea for y >= 24 (x 10..40, y 10..40). */
function southShore(): { w: WorldState; civ: Civilization } {
  const s = baseWorld();
  region(s.w, s.civ, 10, 10, 40, 40, (_x, y) => (y < 24 ? 'land' : 'water'));
  return s;
}

/** Land for x < 20, shallow sea for x >= 20 (x 10..40, y 10..40). */
function eastShore(): { w: WorldState; civ: Civilization } {
  const s = baseWorld();
  region(s.w, s.civ, 10, 10, 40, 40, (x) => (x < 20 ? 'land' : 'water'));
  return s;
}

const TWO_BY_ONE: ReadonlySet<StructureType> = new Set<StructureType>(['arcade_pier', 'marina_berth', 'yacht_club']);

/** Writes a finished piece straight into the grid (no placement rules) and tells the sim the map changed. */
function put(w: WorldState, civ: Civilization, st: StructureType, x: number, y: number, opts?: { buildProgress?: number; powered?: boolean; ownerCivId?: number }): Tile {
  const multi = TWO_BY_ONE.has(st);
  const cells = multi ? [{ x, y }, { x: x + 1, y }] : [{ x, y }];
  for (const c of cells) {
    const t = w.tiles[c.y][c.x];
    t.structure = st;
    t.multiTileOrigin = multi ? { x, y } : null;
    t.multiTileSize = multi ? { w: 2, h: 1 } : null;
    t.ownerCivId = opts?.ownerCivId ?? civ.id;
    t.buildProgress = opts?.buildProgress ?? 100;
    t.powered = opts?.powered ?? true;
    t.missingUtility = 'none';
    t.hp = 100;
    t.maxHp = 100;
    t.onFire = 0;
    t.plagueTimer = 0;
    t.blockaded = false;
  }
  w.markTileDirty(x, y);
  return w.tiles[y][x];
}

function sig(t: Tile): string {
  return `${t.structure}|${t.terrain}|${t.elevation}|${t.resourceNode}|${t.zone}`;
}

describe('A3.1 beach paint and boardwalk', () => {
  function mixedStrip() {
    const s = southShore();
    s.w.tiles[22][20].structure = 'road';
    s.w.tiles[22][21].structure = 'hospital';
    s.w.tiles[22][22].structure = 'wonder';
    setTile(s.w, s.civ, 25, 24, 'deep');
    return s;
  }

  it('paint_beach turns land within 3 tiles of water into sand and never changes a road, building, wonder or deep-water tile', () => {
    const { w } = mixedStrip();
    const protectedCoords = [
      { x: 20, y: 22 },
      { x: 21, y: 22 },
      { x: 22, y: 22 },
      { x: 25, y: 24 },
    ];
    const before = protectedCoords.map((c) => sig(w.tiles[c.y][c.x]));
    const res = paintBeach(w.tiles, { x: 22, y: 24 }, 6, 1);
    expect(res.touched.length).toBeGreaterThan(0);
    expect(res.skipped).toBeGreaterThan(0);
    protectedCoords.forEach((c, i) => {
      expect(sig(w.tiles[c.y][c.x]), `protected tile ${c.x},${c.y}`).toBe(before[i]);
      expect(res.touched.some((p) => p.x === c.x && p.y === c.y)).toBe(false);
    });
    expect(w.tiles[24][25].terrain).toBe('deep_water');
    // land within three tiles of the sea is now sand; land further inland is left alone
    expect(w.tiles[23][19].terrain).toBe('sand');
    expect(w.tiles[21][23].terrain).toBe('sand');
    expect(w.tiles[18][23].terrain).toBe('grass');
    for (const p of res.touched) expect(w.tiles[p.y][p.x].structure).toBe('none');
  });

  it('paintBeach honours the budget and survives a stroke off the map', () => {
    const { w } = mixedStrip();
    const capped = paintBeach(w.tiles, { x: 22, y: 24 }, 6, 1, 3);
    expect(capped.touched.length).toBeLessThanOrEqual(3);
    expect(capped.touched.length).toBeGreaterThan(0);
    expect(paintBeach(w.tiles, { x: 22, y: 24 }, 6, 1, 0).touched).toEqual([]);
    expect(() => paintBeach(w.tiles, { x: -5, y: 9999 }, 4, 0.6)).not.toThrow();
    expect(paintBeach(w.tiles, { x: -5, y: 9999 }, 4, 0.6).touched).toEqual([]);
  });

  it('painting costs gold per touched tile and refuses at 0 gold', () => {
    const { w, civ } = southShore();
    w.infiniteMana = false;
    civ.gold = 4;
    const r = w.applyToolToTiles('paint_beach', [{ x: 22, y: 23 }]);
    expect(r.appliedCount).toBeGreaterThan(0);
    expect(r.appliedCount).toBeLessThanOrEqual(4);
    expect(civ.gold).toBe(4 - r.appliedCount);
    civ.gold = 0;
    const broke = w.applyToolToTiles('paint_beach', [{ x: 30, y: 23 }]);
    expect(broke.appliedCount).toBe(0);
    expect(broke.reason ?? '').toMatch(/gold/i);
    expect(civ.gold).toBe(0);
    expect(w.tiles[23][30].terrain).toBe('grass');
  });

  /**
   * Land with a one-tile inlet (x = 22, y 24..29) that opens onto the sea (y >= 30); `port` puts a piece at its head:
   * `true` is a dock, or name any structure (a ferry terminal, a water taxi landing).
   */
  function inletWorld(port: boolean | StructureType) {
    const s = baseWorld();
    region(s.w, s.civ, 10, 10, 40, 44, (x, y) => (y >= 30 || (x === 22 && y >= 24) ? 'water' : 'land'));
    if (port) {
      s.w.tiles[23][22].structure = port === true ? 'dock' : port;
      s.w.tiles[23][22].buildProgress = 100;
    }
    return s;
  }

  /** Can a boat get from `from` to `to` through navigable water? */
  function sailable(w: WorldState, from: Coord, to: Coord): boolean {
    const seen = new Set<number>([from.y * MAP_SIZE + from.x]);
    const queue: Coord[] = [from];
    while (queue.length > 0) {
      const c = queue.shift()!;
      if (c.x === to.x && c.y === to.y) return true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = c.x + dx;
        const ny = c.y + dy;
        const k = ny * MAP_SIZE + nx;
        if (seen.has(k) || !isNavigableWater(w.tiles[ny]?.[nx])) continue;
        seen.add(k);
        queue.push({ x: nx, y: ny });
      }
    }
    return false;
  }

  it('paint_beach leaves the water a dock sails through open, but still sands the rest of the shore', () => {
    // with no dock the one-tile inlet fills in like any other shallows (so the dock is what protects it)
    const bare = inletWorld(false);
    paintBeach(bare.w.tiles, { x: 22, y: 26 }, 5, 1, Number.POSITIVE_INFINITY, bare.civ.id);
    expect(bare.w.tiles[24][22].terrain).toBe('sand');

    const { w, civ } = inletWorld(true);
    const res = paintBeach(w.tiles, { x: 22, y: 26 }, 5, 1, Number.POSITIVE_INFINITY, civ.id);
    expect(res.touched.length).toBeGreaterThan(0); // the banks around the inlet still become beach
    expect(res.channel ?? 0).toBeGreaterThan(0);
    expect(w.tiles[25][21].terrain).toBe('sand');
    for (let y = 24; y <= 29; y++) expect(isNavigableWater(w.tiles[y][22]), `inlet tile y=${y}`).toBe(true);
    expect(sailable(w, { x: 22, y: 24 }, { x: 22, y: 34 })).toBe(true);
    expect(w.tiles[23][22].structure).toBe('dock');
  });

  it('paint_beach leaves the water a marina berth moors in open, so its boats can still reach the sea', () => {
    const { w, civ } = inletWorld(false);
    put(w, civ, 'marina_berth', 21, 23); // at the head of the one-tile inlet
    const res = paintBeach(w.tiles, { x: 22, y: 26 }, 5, 1, Number.POSITIVE_INFINITY, civ.id);
    expect(res.channel ?? 0).toBeGreaterThan(0);
    for (let y = 24; y <= 29; y++) expect(isNavigableWater(w.tiles[y][22]), `inlet tile y=${y}`).toBe(true);
    expect(sailable(w, { x: 22, y: 24 }, { x: 22, y: 34 })).toBe(true);
  });

  it('paint_beach never repaints a shore another civ owns, and says why', () => {
    const { w, civ } = southShore();
    const other = civ.id + 1;
    // a rival strip along the shore with a stone node and trees on it, then one of our own beside it
    for (let y = 18; y <= 23; y++) {
      for (let x = 24; x <= 32; x++) {
        const t = w.tiles[y][x];
        t.ownerCivId = other;
        t.resourceNode = 'stone';
        t.resourceAmount = 50;
        t.terrain = 'forest';
      }
    }
    const foreign: Tile[] = [];
    for (let y = 18; y <= 23; y++) for (let x = 24; x <= 32; x++) foreign.push(w.tiles[y][x]);
    const before = foreign.map(sig);
    const res = paintBeach(w.tiles, { x: 28, y: 23 }, 7, 1, Number.POSITIVE_INFINITY, civ.id);
    expect(res.foreign ?? 0).toBeGreaterThan(0);
    expect(foreign.map(sig)).toEqual(before);
    expect(res.touched.some((p) => w.tiles[p.y][p.x].ownerCivId === other)).toBe(false);
    expect(res.touched.length).toBeGreaterThan(0); // our own shore at the edge of the stroke is still painted

    // through the engine, a stroke wholly on rival land charges nothing and explains itself
    const rival = southShore();
    for (let y = 10; y <= 40; y++) for (let x = 10; x <= 40; x++) rival.w.tiles[y][x].ownerCivId = rival.civ.id + 1;
    rival.w.infiniteMana = false;
    rival.civ.gold = 50;
    const r = rival.w.applyToolToTiles('paint_beach', [{ x: 28, y: 23 }]);
    expect(r.appliedCount).toBe(0);
    expect(r.reason ?? '').toMatch(/another civilization/i);
    expect(rival.civ.gold).toBe(50);
    expect(rival.w.tiles[23][28].terrain).toBe('grass');
  });

  it('a stroke on inland land beside a rival\'s shore counts no foreign tile and says there is nothing to paint', () => {
    const { w, civ } = southShore();
    const other = civ.id + 1;
    // the rival owns land eight tiles back from the sea (y = 24), well out of the beach brush's three-tile reach
    const rivalLand: Tile[] = [];
    for (let y = 12; y <= 20; y++) {
      for (let x = 20; x <= 30; x++) {
        w.tiles[y][x].ownerCivId = other;
        rivalLand.push(w.tiles[y][x]);
      }
    }
    const before = rivalLand.map(sig);
    const res = paintBeach(w.tiles, { x: 25, y: 16 }, 3, 1, Number.POSITIVE_INFINITY, civ.id);
    expect(res.touched).toEqual([]);
    expect(res.foreign).toBe(0);
    expect(res.channel).toBe(0);
    expect(res.skipped).toBe(0);
    expect(rivalLand.map(sig)).toEqual(before);

    // through the engine the player gets the ordinary "no shore" text, not "another civilization"
    const rival = southShore();
    for (let y = 10; y <= 40; y++) for (let x = 10; x <= 40; x++) rival.w.tiles[y][x].ownerCivId = rival.civ.id + 1;
    rival.w.infiniteMana = false;
    rival.w.sculptRadius = 3;
    rival.civ.gold = 50;
    const r = rival.w.applyToolToTiles('paint_beach', [{ x: 25, y: 16 }]);
    expect(r.appliedCount).toBe(0);
    expect(r.reason ?? '').toMatch(/no shore to paint/i);
    expect(r.reason ?? '').not.toMatch(/another civilization/i);
    expect(rival.civ.gold).toBe(50);
  });

  it('foreign and channel refusals count exactly the tiles the plain beach brush would have painted', () => {
    const { w, civ } = inletWorld(true);
    const other = civ.id + 1;
    /** The inlet world again, plus a rival strip over shore, shallows, bare sand, a hill and a sand tile with a resource. */
    const layout = (): void => {
      region(w, civ, 10, 10, 40, 44, (x, y) => (y >= 30 || (x === 22 && y >= 24) ? 'water' : 'land'));
      w.tiles[23][22].structure = 'dock';
      w.tiles[23][22].buildProgress = 100;
      for (let y = 14; y <= 33; y++) for (let x = 26; x <= 36; x++) w.tiles[y][x].ownerCivId = other;
      w.tiles[28][28].terrain = 'sand'; // already bare sand: nothing to paint
      w.tiles[28][29].terrain = 'sand';
      w.tiles[28][29].resourceNode = 'stone'; // sand with a node on it is still repainted
      w.tiles[28][29].resourceAmount = 40;
      w.tiles[28][30].elevation = 2; // a hill within reach of the sea is levelled to beach
      w.tiles[28][30].terrain = 'hill';
    };
    const centres: Coord[] = [{ x: 30, y: 24 }, { x: 28, y: 28 }, { x: 26, y: 30 }, { x: 22, y: 27 }, { x: 32, y: 22 }, { x: 30, y: 30 }];
    let sawForeign = 0;
    let sawChannel = 0;
    let sawIdleRival = 0;
    for (const centre of centres) {
      for (const radius of [3, 5, 8]) {
        for (const strength of [0.3, 0.6, 1]) {
          const label = `stroke ${centre.x},${centre.y} r${radius} s${strength}`;
          layout();
          const plain = applySculptBrush({ tiles: w.tiles }, 'beach', [centre], { radius, strength });
          const wouldChange = plain.dirty.map((p) => ({ x: p % MAP_SIZE, y: Math.floor(p / MAP_SIZE) }));
          const wantForeign = wouldChange.filter((c) => w.tiles[c.y][c.x].ownerCivId === other).length;
          const wantChannel = wouldChange.filter((c) => c.x === 22 && c.y >= 24 && c.y <= 29).length;

          layout();
          const rivalTiles: Tile[] = [];
          for (let y = 14; y <= 33; y++) for (let x = 26; x <= 36; x++) rivalTiles.push(w.tiles[y][x]);
          const rivalBefore = rivalTiles.map(sig);
          const res = paintBeach(w.tiles, centre, radius, strength, Number.POSITIVE_INFINITY, civ.id);
          expect(res.foreign, label).toBe(wantForeign);
          expect(res.channel, label).toBe(wantChannel);
          // only tiles the stroke wanted to paint are "skipped" on top of what is built there (the dock)
          expect(res.skipped, label).toBe(plain.skipped + wantForeign + wantChannel);
          expect(rivalTiles.map(sig), label).toEqual(rivalBefore);
          for (let y = 24; y <= 29; y++) expect(isNavigableWater(w.tiles[y][22]), `${label} inlet y=${y}`).toBe(true);
          sawForeign += wantForeign;
          sawChannel += wantChannel;
          const rivalInBrush = rivalTiles.filter((t) => Math.hypot(t.x - centre.x, t.y - centre.y) <= radius + 0.5).length;
          if (rivalInBrush > wantForeign) sawIdleRival++;
        }
      }
    }
    // the sweep really covered strokes with painted rival tiles, blocked inlet tiles, and rival tiles left idle
    expect(sawForeign).toBeGreaterThan(0);
    expect(sawChannel).toBeGreaterThan(0);
    expect(sawIdleRival).toBeGreaterThan(0);
  });

  for (const landing of ['ferry_terminal', 'water_taxi_stop'] as const) {
    it(`paint_beach leaves the inlet a ${landing} stands on sailable`, () => {
      // without the landing the one-tile inlet fills in like any other shallows
      const bare = inletWorld(false);
      paintBeach(bare.w.tiles, { x: 22, y: 26 }, 5, 1, Number.POSITIVE_INFINITY, bare.civ.id);
      expect(bare.w.tiles[24][22].terrain).toBe('sand');

      const { w, civ } = inletWorld(landing);
      const res = paintBeach(w.tiles, { x: 22, y: 26 }, 5, 1, Number.POSITIVE_INFINITY, civ.id);
      expect(res.touched.length).toBeGreaterThan(0); // the banks around the inlet still become beach
      expect(res.channel ?? 0).toBeGreaterThan(0);
      expect(w.tiles[25][21].terrain).toBe('sand');
      for (let y = 24; y <= 29; y++) expect(isNavigableWater(w.tiles[y][22]), `inlet tile y=${y}`).toBe(true);
      expect(sailable(w, { x: 22, y: 24 }, { x: 22, y: 34 })).toBe(true);
      expect(w.tiles[23][22].structure).toBe(landing);
    });
  }

  it('a landing is reached across an edge: the one water tile beside it is kept even when a corner tile is open', () => {
    const { w, civ } = baseWorld();
    // sea from y = 22 down, plus a two-tile notch (30..31, 21); the terminal at (30, 20) only touches (30, 21)
    region(w, civ, 10, 10, 40, 40, (x, y) => (y >= 22 || (y === 21 && (x === 30 || x === 31)) ? 'water' : 'land'));
    w.tiles[20][30].structure = 'ferry_terminal';
    w.tiles[20][30].buildProgress = 100;
    const res = paintBeach(w.tiles, { x: 30, y: 21 }, 2, 1, Number.POSITIVE_INFINITY, civ.id);
    expect(res.channel ?? 0).toBeGreaterThan(0);
    expect(isNavigableWater(w.tiles[21][30])).toBe(true);
    expect(sailable(w, { x: 30, y: 21 }, { x: 30, y: 30 })).toBe(true);
    expect(w.tiles[21][31].terrain).toBe('sand'); // the corner tile is not what the terminal needs, so it is painted
  });

  it('shore_boardwalk needs a land tile within 2 tiles of water and is drag-placeable as a line', () => {
    const { w } = southShore();
    expect(waterfrontPlacementVeto('shore_boardwalk', 20, 23, w.tiles)).toBeNull();
    expect(waterfrontPlacementVeto('shore_boardwalk', 20, 22, w.tiles)).toBeNull();
    expect(waterfrontPlacementVeto('shore_boardwalk', 20, 21, w.tiles)).not.toBeNull();
    const line = [19, 20, 21, 22, 23].map((y) => ({ x: 20, y }));
    const r = w.applyToolToTiles('civ_shore_boardwalk', line);
    expect(r.appliedCount).toBe(2);
    expect(w.tiles[23][20].structure).toBe('shore_boardwalk');
    expect(w.tiles[22][20].structure).toBe('shore_boardwalk');
    expect(w.tiles[21][20].structure).toBe('none');
  });

  it('a boardwalk on a wholly inland tile is refused with "Build boardwalks within 2 tiles of the water"', () => {
    const { w } = southShore();
    expect(waterfrontPlacementVeto('shore_boardwalk', 20, 14, w.tiles)).toBe('Build boardwalks within 2 tiles of the water');
    const r = w.applyToolToTiles('civ_shore_boardwalk', [{ x: 20, y: 14 }]);
    expect(r.appliedCount).toBe(0);
    expect(r.reason ?? '').toContain('Build boardwalks within 2 tiles of the water');
    expect(w.tiles[14][20].structure).toBe('none');
  });

  it('only governs its own pieces and never throws on odd input', () => {
    const { w } = southShore();
    for (const st of ['road', 'house', 'park', 'dock', 'yacht_club'] as StructureType[]) {
      expect(waterfrontPlacementVeto(st, 20, 14, w.tiles)).toBeNull();
    }
    expect(isWaterfrontPiece('arcade_pier')).toBe(true);
    expect(isWaterfrontPiece('road')).toBe(false);
    expect(() => waterfrontPlacementVeto('shore_boardwalk', -3, 9999, w.tiles)).not.toThrow();
    expect(() => waterfrontPlacementVeto('arcade_pier', 255, 255, w.tiles, 2, 1)).not.toThrow();
  });
});

describe('A3.2 pier, marina berths, club and leisure economy', () => {
  it('arcade_pier must have >= 1 tile over water and touch a boardwalk or road', () => {
    const { w, civ } = eastShore();
    // wholly on land: no water under it
    put(w, civ, 'shore_boardwalk', 13, 22);
    expect(waterfrontPlacementVeto('arcade_pier', 14, 22, w.tiles, 2, 1)).toMatch(/water/i);
    // half on land, half on water, but nothing to walk onto it from
    expect(waterfrontPlacementVeto('arcade_pier', 19, 28, w.tiles, 2, 1)).toMatch(/boardwalk or road/i);
    // a boardwalk beside the land end links it
    put(w, civ, 'shore_boardwalk', 18, 22);
    expect(waterfrontPlacementVeto('arcade_pier', 19, 22, w.tiles, 2, 1)).toBeNull();
    // a road does the same
    w.tiles[30][18].structure = 'road';
    expect(waterfrontPlacementVeto('arcade_pier', 19, 30, w.tiles, 2, 1)).toBeNull();
    // the engine path applies the same rule
    const r = w.applyToolToTiles('civ_arcade_pier', [{ x: 19, y: 22 }]);
    expect(r.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[22][20].structure).toBe('arcade_pier');
    const refused = w.applyToolToTiles('civ_arcade_pier', [{ x: 19, y: 36 }]);
    expect(refused.appliedCount).toBe(0);
    expect(refused.reason ?? '').toMatch(/boardwalk or road/i);
  });

  /** A dead-end basin around a dock, joined to the open sea by a one-tile channel along y = 20 (land everywhere else). */
  function channelWorld(widen = false, port: StructureType = 'dock') {
    const s = baseWorld();
    region(s.w, s.civ, 4, 4, 60, 40, (x, y) => {
      if (x >= 20 && x <= 24 && y >= 19 && y <= 21) return 'water';
      if (x > 24 && (y === 20 || (widen && y === 21))) return 'water';
      return 'land';
    });
    s.w.tiles[18][22].structure = port;
    s.w.tiles[18][22].buildProgress = 100;
    put(s.w, s.civ, 'shore_boardwalk', 30, 19);
    return s;
  }

  it('a pier or berth that would cut the only navigable channel to a dock/seaport is refused with a plain reason', () => {
    const { w } = channelWorld();
    const pier = waterfrontPlacementVeto('arcade_pier', 30, 20, w.tiles, 2, 1);
    expect(pier).toMatch(/shipping channel/i);
    expect(pier).not.toMatch(/\.$/);
    expect(waterfrontPlacementVeto('marina_berth', 30, 20, w.tiles, 2, 1)).toMatch(/shipping channel/i);

    // the engine refuses it too, and charges nothing
    w.infiniteMana = false;
    const civ = w.getChosenCiv();
    civ.gold = 500;
    civ.wood = 500;
    civ.stone = 500;
    civ.era = 3;
    const r = w.applyToolToTiles('civ_arcade_pier', [{ x: 30, y: 20 }]);
    expect(r.appliedCount).toBe(0);
    expect(w.tiles[20][30].structure).toBe('none');
    expect(civ.gold).toBe(500);
  });

  for (const landing of ['ferry_terminal', 'water_taxi_stop'] as const) {
    it(`a pier or berth that would cut the only channel to a ${landing} is refused, and one that leaves a route is allowed`, () => {
      const { w } = channelWorld(false, landing);
      expect(waterfrontPlacementVeto('arcade_pier', 30, 20, w.tiles, 2, 1)).toMatch(/shipping channel/i);
      expect(waterfrontPlacementVeto('marina_berth', 30, 20, w.tiles, 2, 1)).toMatch(/shipping channel/i);
      const wide = channelWorld(true, landing).w;
      expect(waterfrontPlacementVeto('arcade_pier', 30, 20, wide.tiles, 2, 1)).toBeNull();
      expect(waterfrontPlacementVeto('marina_berth', 30, 20, wide.tiles, 2, 1)).toBeNull();
    });
  }

  it('a row of landings near the site never hides the dock whose channel it would cut', () => {
    const { w } = channelWorld();
    // eight landings on dry ground, nearer the site than the dock is, none touching the water
    for (let x = 27; x <= 34; x++) {
      const t = w.tiles[17][x];
      t.structure = x % 2 === 0 ? 'ferry_terminal' : 'water_taxi_stop';
      t.buildProgress = 100;
    }
    expect(waterfrontPlacementVeto('arcade_pier', 30, 20, w.tiles, 2, 1)).toMatch(/shipping channel/i);
  });

  it('a pier or berth that leaves another navigable route is allowed', () => {
    const { w } = channelWorld(true);
    expect(waterfrontPlacementVeto('arcade_pier', 30, 20, w.tiles, 2, 1)).toBeNull();
    expect(waterfrontPlacementVeto('marina_berth', 30, 20, w.tiles, 2, 1)).toBeNull();
    expect(w.applyToolToTiles('civ_arcade_pier', [{ x: 30, y: 20 }]).appliedCount).toBeGreaterThan(0);
    expect(w.tiles[20][30].structure).toBe('arcade_pier');
  });

  it('a channel with no port on it is none of the rule\'s business', () => {
    const { w } = channelWorld();
    w.tiles[18][22].structure = 'none';
    expect(waterfrontPlacementVeto('arcade_pier', 30, 20, w.tiles, 2, 1)).toBeNull();
  });

  it('marina_berth needs water under it and the shore beside it', () => {
    const { w } = eastShore();
    expect(waterfrontPlacementVeto('marina_berth', 12, 22, w.tiles, 2, 1)).toMatch(/water/i);
    expect(waterfrontPlacementVeto('marina_berth', 28, 22, w.tiles, 2, 1)).toMatch(/shore/i);
    expect(waterfrontPlacementVeto('marina_berth', 19, 22, w.tiles, 2, 1)).toBeNull();
    expect(waterfrontPlacementVeto('marina_berth', 20, 22, w.tiles, 2, 1)).toBeNull();
  });

  /** A boardwalk on the shore and a pier off it, with `sand` painted tiles near them. */
  function pierWithSand(sand: number, extraFar = 0) {
    const s = eastShore();
    put(s.w, s.civ, 'shore_boardwalk', 18, 22);
    put(s.w, s.civ, 'arcade_pier', 19, 22);
    const spots: Array<[number, number]> = [];
    for (let x = 15; x <= 17; x++) for (let y = 19; y <= 25; y++) spots.push([x, y]);
    for (let i = 0; i < sand; i++) setTile(s.w, s.civ, spots[i][0], spots[i][1], 'sand');
    for (let i = 0; i < extraFar; i++) setTile(s.w, s.civ, 10 + (i % 2), 12 + Math.floor(i / 2), 'sand');
    s.w.markTileDirty(15, 19);
    return s;
  }

  it('income scales with sand tiles and caps at 12', () => {
    const readings = [0, 3, 6, 12, 20].map((n) => {
      const { w, civ } = pierWithSand(n);
      refreshCivWaterfront(w, civ);
      return civ.waterfront!.arcadeIncome;
    });
    expect(readings[0]).toBeCloseTo(0, 6);
    expect(readings[1]).toBeCloseTo(1.5 * (3 / 12), 6);
    expect(readings[2]).toBeCloseTo(0.75, 6);
    expect(readings[3]).toBeCloseTo(1.5, 6);
    expect(readings[4]).toBeCloseTo(1.5, 6);
    // sand nowhere near the pier does not count
    const far = pierWithSand(0, 30);
    refreshCivWaterfront(far.w, far.civ);
    expect(far.civ.waterfront!.arcadeIncome).toBeCloseTo(0, 6);
  });

  it('income needs a powered pier that still touches a boardwalk or road', () => {
    const { w, civ } = pierWithSand(12);
    refreshCivWaterfront(w, civ);
    expect(civ.waterfront!.arcadeIncome).toBeCloseTo(1.5, 6);
    w.tiles[22][19].powered = false;
    w.tiles[22][20].powered = false;
    refreshCivWaterfront(w, civ);
    expect(civ.waterfront!.arcadeIncome).toBe(0);
    w.tiles[22][19].powered = true;
    w.tiles[22][20].powered = true;
    w.tiles[22][18].structure = 'none';
    w.markTileDirty(18, 22);
    refreshCivWaterfront(w, civ);
    expect(civ.waterfront!.arcadeIncome).toBe(0);
  });

  it('leisure score grows with every piece and wellbeing is the score over ten, capped at 6', () => {
    const base = { sandTiles: 0, boardwalks: 0, piers: 0, berths: 0, clubs: 0 };
    const s0 = waterfrontLeisureScore(base);
    expect(s0).toBe(0);
    for (const key of ['boardwalks', 'piers', 'berths', 'clubs'] as const) {
      expect(waterfrontLeisureScore({ ...base, [key]: 1 }), key).toBeGreaterThan(s0);
    }
    expect(waterfrontLeisureScore({ ...base, sandTiles: 12 })).toBeGreaterThan(waterfrontLeisureScore({ ...base, sandTiles: 4 }));
    expect(waterfrontLeisureScore({ ...base, sandTiles: 40 })).toBe(waterfrontLeisureScore({ ...base, sandTiles: 12 }));

    const { w, civ } = pierWithSand(12);
    refreshCivWaterfront(w, civ);
    const wf = civ.waterfront!;
    expect(wf.leisureScore).toBeGreaterThan(0);
    expect(wf.wellbeing).toBeCloseTo(Math.min(6, wf.leisureScore / 10), 6);
    // a huge waterfront is capped
    const big = pierWithSand(12);
    for (let x = 11; x <= 17; x++) put(big.w, big.civ, 'shore_boardwalk', x, 30);
    for (let i = 0; i < 8; i++) put(big.w, big.civ, 'arcade_pier', 19, 12 + i * 2);
    refreshCivWaterfront(big.w, big.civ);
    expect(big.civ.waterfront!.wellbeing).toBeLessThanOrEqual(6);
  });

  /** Club on the land at x 15..16, berths over the water. */
  function marina() {
    const s = eastShore();
    put(s.w, s.civ, 'yacht_club', 17, 22); // x 17..18, gap 1 to a berth at 19
    return s;
  }

  it('marina_berth without a yacht_club contributes 0 berths', () => {
    const { w, civ } = eastShore();
    put(w, civ, 'marina_berth', 19, 22);
    refreshCivWaterfront(w, civ);
    expect(civ.waterfront!.berths).toBe(0);
    expect(collectWaterfrontComplexes(w.tiles, civ.id).reduce((n, c) => n + c.berths, 0)).toBe(0);
  });

  it('a yacht_club within the link gap opens the berths; one beyond it does not', () => {
    expect(WATERFRONT_LINK_GAP).toBe(2);
    const { w, civ } = marina();
    put(w, civ, 'marina_berth', 19, 22);
    refreshCivWaterfront(w, civ);
    expect(civ.waterfront!.berths).toBe(1);

    const far = eastShore();
    put(far.w, far.civ, 'yacht_club', 12, 22); // x 12..13, gap 6
    put(far.w, far.civ, 'marina_berth', 19, 22);
    refreshCivWaterfront(far.w, far.civ);
    expect(far.civ.waterfront!.berths).toBe(0);

    // three tiles of daylight is one too many
    const wide = eastShore();
    put(wide.w, wide.civ, 'yacht_club', 15, 22); // x 15..16, berth at 19 -> gap 3
    put(wide.w, wide.civ, 'marina_berth', 19, 22);
    refreshCivWaterfront(wide.w, wide.civ);
    expect(wide.civ.waterfront!.berths).toBe(0);
    expect(listBerthTiles(wide.w.tiles, wide.civ.id)).toEqual([]);

    // a club exactly two tiles away still links (one tile between them)
    const edge = eastShore();
    put(edge.w, edge.civ, 'yacht_club', 16, 22); // x 16..17, berth at 19 -> gap 2
    put(edge.w, edge.civ, 'marina_berth', 19, 22);
    refreshCivWaterfront(edge.w, edge.civ);
    expect(edge.civ.waterfront!.berths).toBe(1);
  });

  it('listBerthTiles returns only operating berths', () => {
    const { w, civ } = marina();
    put(w, civ, 'marina_berth', 19, 22); // operating
    put(w, civ, 'marina_berth', 19, 24, { buildProgress: 30 }); // still under construction
    put(w, civ, 'marina_berth', 19, 12); // no club nearby
    put(w, civ, 'marina_berth', 19, 26, { ownerCivId: civ.id + 7 }); // someone else's
    const tiles = listBerthTiles(w.tiles, civ.id);
    expect(tiles).toHaveLength(1);
    expect(tiles[0].y).toBe(22);
    expect(tiles[0].x).toBe(20); // the water-side tile of the berth
    expect(w.tiles[tiles[0].y][tiles[0].x].structure).toBe('marina_berth');

    // an unpowered club shuts the berths
    w.tiles[22][17].powered = false;
    w.tiles[22][18].powered = false;
    expect(listBerthTiles(w.tiles, civ.id)).toEqual([]);
    expect(listBerthTiles(w.tiles, 9999)).toEqual([]);
  });

  it('per-tick work reuses a cached piece list instead of walking the map each time', () => {
    const { w, civ } = pierWithSand(6);
    refreshCivWaterfront(w, civ);
    const before = waterfrontCensusStats.walks;
    for (let i = 0; i < 25; i++) refreshCivWaterfront(w, civ);
    expect(waterfrontCensusStats.walks).toBe(before);
    // a placement (marks the map dirty) is seen on the next pass
    put(w, civ, 'shore_boardwalk', 17, 22);
    refreshCivWaterfront(w, civ);
    expect(waterfrontCensusStats.walks).toBe(before + 1);
    invalidateWaterfrontCache(w);
    refreshCivWaterfront(w, civ);
    expect(waterfrontCensusStats.walks).toBe(before + 2);
  });

  it('sand under a beach_boardwalk park does not raise leisure score, wellbeing or income', () => {
    const { w, civ } = pierWithSand(0);
    // twelve sand tiles near the pier, every one of them under a beach_boardwalk park
    let n = 0;
    for (let x = 15; x <= 17 && n < 12; x++) {
      for (let y = 19; y <= 25 && n < 12; y++, n++) {
        setTile(w, civ, x, y, 'sand');
        const t = w.tiles[y][x];
        t.structure = 'park';
        t.parkStyle = 'beach_boardwalk';
        t.buildProgress = 100;
      }
    }
    w.markTileDirty(15, 19);
    const bare = pierWithSand(0);
    refreshCivWaterfront(bare.w, bare.civ);
    refreshCivWaterfront(w, civ);
    expect(civ.waterfront!.arcadeIncome).toBe(0);
    expect(civ.waterfront!.leisureScore).toBe(bare.civ.waterfront!.leisureScore);
    expect(civ.waterfront!.wellbeing).toBeCloseTo(bare.civ.waterfront!.wellbeing, 6);
    // sand under a Shore Boardwalk still counts
    const walk = pierWithSand(0);
    setTile(walk.w, walk.civ, 17, 22, 'sand');
    put(walk.w, walk.civ, 'shore_boardwalk', 17, 22);
    refreshCivWaterfront(walk.w, walk.civ);
    expect(collectWaterfrontComplexes(walk.w.tiles, walk.civ.id)[0].sandTiles).toBe(1);
  });

  it('sand owned by another civ is not counted', () => {
    const { w, civ } = pierWithSand(6);
    refreshCivWaterfront(w, civ);
    expect(civ.waterfront!.arcadeIncome).toBeCloseTo(0.75, 6);
    for (let y = 19; y <= 22; y++) w.tiles[y][15].ownerCivId = civ.id + 5; // 4 of the 6 sand tiles (x 15, y 19..22) change hands
    w.markTileDirty(15, 19);
    refreshCivWaterfront(w, civ);
    expect(collectWaterfrontComplexes(w.tiles, civ.id)[0].sandTiles).toBe(2);
    expect(civ.waterfront!.arcadeIncome).toBeCloseTo(1.5 * (2 / 12), 6);
  });

  it('unowned sand beside the waterfront counts, so beach painted past the border still pays', () => {
    const { w, civ } = pierWithSand(6);
    refreshCivWaterfront(w, civ);
    expect(collectWaterfrontComplexes(w.tiles, civ.id)[0].sandTiles).toBe(6);
    // Paint Beach paints (and charges for) shore nobody owns; those tiles must count toward the pier.
    for (let y = 19; y <= 22; y++) w.tiles[y][15].ownerCivId = null;
    w.markTileDirty(15, 19);
    refreshCivWaterfront(w, civ);
    expect(collectWaterfrontComplexes(w.tiles, civ.id)[0].sandTiles).toBe(6);
    expect(civ.waterfront!.arcadeIncome).toBeCloseTo(1.5 * (6 / 12), 6);
  });

  it('two waterfronts within reach of the same sand do not both count it', () => {
    const { w, civ } = eastShore();
    put(w, civ, 'shore_boardwalk', 18, 20);
    put(w, civ, 'arcade_pier', 19, 20);
    put(w, civ, 'shore_boardwalk', 18, 25);
    put(w, civ, 'arcade_pier', 19, 25);
    for (const y of [22, 23]) for (const x of [16, 17]) setTile(w, civ, x, y, 'sand'); // within 3 tiles of both
    w.markTileDirty(16, 22);
    const cs = collectWaterfrontComplexes(w.tiles, civ.id);
    expect(cs).toHaveLength(2);
    expect(cs[0].sandTiles + cs[1].sandTiles).toBe(4);
    // each tile goes to the nearer waterfront: rows 22 (upper) and 23 (lower)
    expect(cs.map((c) => c.sandTiles)).toEqual([2, 2]);
    refreshCivWaterfront(w, civ);
    expect(civ.waterfront!.arcadeIncome).toBeCloseTo(2 * 1.5 * (2 / 12), 6);
    // the inspector sees the same split
    expect(findWaterfrontComplexAt(w.tiles, w.tiles[20][19])!.sandTiles).toBe(2);
  });

  it('existing dock->marina auto look still resolves (civic.ts untouched)', () => {
    const world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    const mesh = new TerrainMeshCache();
    const setupShore = (): void => {
      resetPatch(world);
      for (let x = OX - 6; x <= OX + 6; x++) {
        for (let y = OY + 1; y <= OY + 6; y++) {
          const t = world.tiles[y][x];
          t.terrain = 'water';
          t.elevation = 0;
        }
      }
      world.tiles[OY - 1][OX].structure = 'road';
      place(world, OX, OY, 'dock', 4, true);
      place(world, OX - 1, OY, 'house', 4, true);
      place(world, OX + 2, OY - 1, 'park', 4, true);
    };
    setupShore();
    const plain = build(world, mesh);
    expect(hasColour(plain.solid, CIV.hullRed) || hasColour(plain.metal, CIV.hullRed), 'marina runabout').toBe(true);
    // waterfront pieces beside the dock must not change that
    setupShore();
    place(world, OX + 4, OY, 'shore_boardwalk', 4, true);
    place(world, OX - 4, OY, 'shore_boardwalk', 4, true);
    const withPieces = build(world, mesh);
    expect(hasColour(withPieces.solid, CIV.hullRed) || hasColour(withPieces.metal, CIV.hullRed), 'marina runabout beside a boardwalk').toBe(true);
  });

  it('beachWellbeing from beach_boardwalk park style is unchanged by the new summary', () => {
    const world = new WorldState('living_pantheon', 2026);
    const civ = world.getChosenCiv();
    resetPatch(world);
    for (let dx = 0; dx < 6; dx++) {
      const sand = world.tiles[OY][OX + dx];
      sand.elevation = 1;
      sand.terrain = 'sand';
      sand.ownerCivId = civ.id;
      const sea = world.tiles[OY + 1][OX + dx];
      sea.elevation = 0;
      sea.terrain = 'water';
      sea.structure = 'none';
      if (dx < 5) {
        sand.structure = 'park';
        sand.parkStyle = 'beach_boardwalk';
        sand.buildProgress = 100;
        sand.structureEra = 1;
      }
    }
    evaluateCitySystems(world);
    const parksOnly = civ.beachWellbeing ?? 0;
    expect(parksOnly).toBeGreaterThan(0);
    // park boardwalks are not waterfront pieces: the waterfront summary stays empty
    expect(civ.waterfront?.wellbeing ?? 0).toBe(0);
    expect(civ.waterfront?.leisureScore ?? 0).toBe(0);

    // now add a real boardwalk piece on the last sand tile
    const t = world.tiles[OY][OX + 5];
    t.structure = 'shore_boardwalk';
    t.buildProgress = 100;
    t.ownerCivId = civ.id;
    world.markTileDirty(OX + 5, OY);
    evaluateCitySystems(world);
    expect(civ.waterfront!.wellbeing).toBeGreaterThan(0);
    expect(civ.beachWellbeing ?? 0).toBeCloseTo(parksOnly, 6);
    // and the summary is rebuilt each pass, not accumulated
    const once = civ.waterfront!.leisureScore;
    evaluateCitySystems(world);
    expect(civ.waterfront!.leisureScore).toBe(once);
  });
});

describe('A3.3 waterfront inspector', () => {
  const hintOf = (html: string): string => /<div class="av-hint">([^<]*)<\/div>/.exec(html)?.[1] ?? '';

  /** Boardwalk + pier on the shore, `sand` beach tiles, optionally a club and a berth. */
  function shoreWith(opts: { pier?: boolean; sand?: number; club?: boolean; berth?: boolean; pierProgress?: number; pierPowered?: boolean }) {
    const s = eastShore();
    put(s.w, s.civ, 'shore_boardwalk', 18, 22);
    if (opts.pier !== false) put(s.w, s.civ, 'arcade_pier', 19, 22, { buildProgress: opts.pierProgress ?? 100, powered: opts.pierPowered ?? true });
    const spots: Array<[number, number]> = [];
    for (let x = 15; x <= 17; x++) for (let y = 19; y <= 25; y++) spots.push([x, y]);
    for (let i = 0; i < (opts.sand ?? 12); i++) setTile(s.w, s.civ, spots[i][0], spots[i][1], 'sand');
    if (opts.club) put(s.w, s.civ, 'yacht_club', 16, 24);
    if (opts.berth) put(s.w, s.civ, 'marina_berth', 19, 24);
    s.w.markTileDirty(15, 19);
    return s;
  }

  it('inspector lists leisure score, arcade income and what to build next in plain words', () => {
    const { w } = shoreWith({ sand: 5 });
    const html = waterfrontInspectorHtml(w.tiles, w.tiles[22][19]);
    expect(html).toContain('Leisure score');
    expect(html).toContain('Arcade income');
    expect(html).toContain('Next:');
    expect(html).not.toMatch(/undefined|NaN|\[object/);
    // a bare land tile and a missing tile give nothing
    expect(waterfrontInspectorHtml(w.tiles, w.tiles[14][14])).toBe('');
    expect(waterfrontInspectorHtml(w.tiles, null)).toBe('');
  });

  it('the next-step hint follows the state of the waterfront', () => {
    // no pier yet
    const noPier = shoreWith({ pier: false });
    expect(hintOf(waterfrontInspectorHtml(noPier.w.tiles, noPier.w.tiles[22][18]))).toMatch(/Build an Arcade Pier/);

    // pier still being built
    const building = shoreWith({ pierProgress: 40 });
    expect(hintOf(waterfrontInspectorHtml(building.w.tiles, building.w.tiles[22][19]))).toMatch(/Finish building your Arcade Pier/);

    // pier dark
    const dark = shoreWith({ pierPowered: false });
    expect(hintOf(waterfrontInspectorHtml(dark.w.tiles, dark.w.tiles[22][19]))).toMatch(/Connect power to the Arcade Pier/);

    // short on beach: the number is exact
    const sandy = shoreWith({ sand: 5 });
    expect(hintOf(waterfrontInspectorHtml(sandy.w.tiles, sandy.w.tiles[22][19]))).toMatch(/Paint 7 more beach tiles/);

    // full beach, no club
    const noClub = shoreWith({ sand: 12 });
    expect(hintOf(waterfrontInspectorHtml(noClub.w.tiles, noClub.w.tiles[22][19]))).toMatch(/Build a Yacht Club/);

    // club but no berth
    const noBerth = shoreWith({ sand: 12, club: true });
    expect(hintOf(waterfrontInspectorHtml(noBerth.w.tiles, noBerth.w.tiles[22][19]))).toMatch(/Marina Berth/);

    // everything in place: nothing left to build
    const done = shoreWith({ sand: 12, club: true, berth: true });
    const doneHint = hintOf(waterfrontInspectorHtml(done.w.tiles, done.w.tiles[22][19]));
    expect(doneHint).toMatch(/thriving/);
    expect(doneHint).not.toMatch(/Build|Paint|Connect|Finish|Move/);
  });
});
