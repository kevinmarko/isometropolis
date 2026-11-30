/**
 * The tile diff in editHistory.ts walks every field of every tile on the map for every edit, so it is written for speed
 * (a value-array snapshot read by index, plain `===` first). These tests pin down that it still returns exactly what the
 * straightforward algorithm returns: this file keeps that original (clone every tile, compare every key of both tiles
 * with `sameValue`) as a reference and checks the two agree, patch for patch, over randomised edits, including the
 * awkward cases: nested objects mutated in place, derived fields, keys added / deleted / reordered, NaN.
 */
import { describe, expect, it } from 'vitest';
import { captureForEdit, diffSinceCapture, type EditHistoryWorld, type TileChange } from '../sim/editHistory.ts';
import { WorldState } from '../sim/engine.ts';
import type { Tile } from '../types.ts';

// ---- Reference: the original implementation, kept verbatim in behaviour -----------------------------------------

const REF_DERIVED = new Set([
  'roadConnected',
  'trafficLoad',
  'landValue',
  'pollution',
  'powered',
  'watered',
  'missingUtility',
  'transitCoverage',
  'fireCoverage',
  'safetyCoverage',
  'sanitationCoverage',
  'educationAccess',
  'roadWithin4',
  'noiseLevel',
  'eventSurgeLoad',
  'tramRouteMask',
  'dirFlow',
  'tollRevenue',
  'bottleneckDelaySec',
  'parkingOccupancyPct',
  'stockout',
]);

function refDeepClone<T>(v: T): T {
  if (v === null || typeof v !== 'object') return v;
  return JSON.parse(JSON.stringify(v)) as T;
}

function refSameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function refCloneTile(t: Tile): Tile {
  const c: Tile = { ...t };
  if (t.multiTileOrigin) c.multiTileOrigin = { x: t.multiTileOrigin.x, y: t.multiTileOrigin.y };
  if (t.multiTileSize) c.multiTileSize = { w: t.multiTileSize.w, h: t.multiTileSize.h };
  if (t.elevatedDeck) {
    c.elevatedDeck = {
      ...t.elevatedDeck,
      partnerOffset: t.elevatedDeck.partnerOffset
        ? { x: t.elevatedDeck.partnerOffset.x, y: t.elevatedDeck.partnerOffset.y }
        : undefined,
      atGrade: t.elevatedDeck.atGrade ? { ...t.elevatedDeck.atGrade } : undefined,
    };
  }
  if (t.tunnelTube) c.tunnelTube = { ...t.tunnelTube };
  return c;
}

function refCapture(grid: Tile[][]): Tile[][] {
  return grid.map((row) => row.map(refCloneTile));
}

function refDiff(grid: Tile[][], cap: Tile[][]): TileChange[] {
  const tiles: TileChange[] = [];
  for (let y = 0; y < grid.length; y++) {
    const row = grid[y];
    const oldRow = cap[y];
    if (!oldRow) continue;
    for (let x = 0; x < row.length; x++) {
      const now = row[x] as unknown as Record<string, unknown>;
      const was = oldRow[x] as unknown as Record<string, unknown> | undefined;
      if (!was) continue;
      let before: Record<string, unknown> | null = null;
      let after: Record<string, unknown> | null = null;
      const visit = (k: string): void => {
        if (REF_DERIVED.has(k)) return;
        const a = was[k];
        const b = now[k];
        if (refSameValue(a, b)) return;
        (before ??= {})[k] = refDeepClone(a);
        (after ??= {})[k] = refDeepClone(b);
      };
      for (const k in now) visit(k);
      for (const k in was) if (!(k in now)) visit(k);
      if (before && after) tiles.push({ x, y, before, after });
    }
  }
  return tiles;
}

// ---- Randomised scenarios ------------------------------------------------------------------------------------------

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const W = 14;
const H = 12;

/** A tile with the shape of the real thing: plain fields, derived fields, nested objects, optional fields held as undefined. */
function makeTile(x: number, y: number): Record<string, unknown> {
  return {
    x,
    y,
    terrain: 'grass',
    elevation: 1,
    structure: 'none',
    level: 0,
    hp: 0,
    zone: 'none',
    historic: false,
    ownerCivId: null,
    roadStyle: undefined,
    excavated: undefined,
    bridgeKind: undefined,
    multiTileOrigin: null,
    multiTileSize: null,
    elevatedDeck: undefined,
    tunnelTube: undefined,
    // derived (never part of a diff)
    landValue: 40,
    trafficLoad: 0,
    powered: false,
    dirFlow: [0, 0, 0, 0],
    tramRouteMask: 0,
    stockout: undefined,
  };
}

/**
 * `oddFirst` puts the tile with an extra key at (0, 0). The snapshot takes its shared key order from the first tile, so
 * then every other tile is the odd one out and the whole map goes through the by-key fallback; otherwise only the few
 * deliberately odd tiles do and the rest take the fast path. Both must agree with the reference.
 */
function makeGrid(oddFirst = false): Tile[][] {
  const grid: Tile[][] = [];
  for (let y = 0; y < H; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < W; x++) row.push(makeTile(x, y) as unknown as Tile);
    grid.push(row);
  }
  // Some tiles carry nested objects before the capture.
  const t1 = grid[2][3] as unknown as Record<string, unknown>;
  t1.multiTileOrigin = { x: 3, y: 2 };
  t1.multiTileSize = { w: 2, h: 2 };
  const t2 = grid[4][5] as unknown as Record<string, unknown>;
  t2.tunnelTube = { groupId: 7, kind: 'road', axis: 'EW', isPortal: true, portalDir: 2 };
  const t3 = grid[6][7] as unknown as Record<string, unknown>;
  t3.elevatedDeck = { height: 2, partnerOffset: { x: 1, y: 0 }, atGrade: { x: 0, y: 1 } };
  // Tiles whose key set / order differ from the rest at capture time (a key added later, one missing, one reordered).
  (grid[oddFirst ? 0 : 8][oddFirst ? 0 : 9] as unknown as Record<string, unknown>).novelAtCapture = 11;
  delete (grid[1][1] as unknown as Record<string, unknown>).hp;
  const reordered = grid[3][3] as unknown as Record<string, unknown>;
  const lvl = reordered.level;
  delete reordered.level;
  reordered.level = lvl;
  // NaN never equals itself, so the original reports such a field as changed even when nothing touched it.
  (grid[5][1] as unknown as Record<string, unknown>).hp = Number.NaN;
  return grid;
}

type Mutation = (t: Record<string, unknown>, r: () => number) => void;

const MUTATIONS: Mutation[] = [
  (t, r) => (t.structure = r() < 0.5 ? 'road' : 'house'),
  (t) => (t.structure = t.structure), // same value: no change
  (t, r) => (t.level = Math.floor(r() * 4)),
  (t, r) => (t.hp = Math.floor(r() * 100)),
  (t) => (t.hp = Number.NaN),
  (t, r) => (t.ownerCivId = r() < 0.3 ? null : Math.floor(r() * 3)),
  (t) => (t.historic = !t.historic),
  (t, r) => (t.roadStyle = r() < 0.5 ? undefined : 'cobble'),
  (t, r) => (t.excavated = r() < 0.5 ? undefined : true),
  // derived fields: never in a diff, whatever happens to them
  (t, r) => (t.landValue = Math.floor(r() * 90)),
  (t) => (t.dirFlow = [1, 2, 3, 4]),
  (t) => (t.powered = !t.powered),
  (t) => (t.stockout = 'power'),
  // nested objects: replaced by an equal value (no change), replaced by a different one, mutated in place
  (t) => {
    const o = t.multiTileOrigin as { x: number; y: number } | null;
    if (o) t.multiTileOrigin = { x: o.x, y: o.y };
  },
  (t, r) => (t.multiTileOrigin = r() < 0.3 ? null : { x: Math.floor(r() * 9), y: Math.floor(r() * 9) }),
  (t) => {
    const s = t.multiTileSize as { w: number; h: number } | null;
    if (s) s.w += 1;
  },
  (t) => {
    const tube = t.tunnelTube as { isPortal: boolean; portalDir?: number } | undefined;
    if (tube) {
      tube.isPortal = !tube.isPortal;
      tube.portalDir = undefined;
    } else t.tunnelTube = { groupId: 1, kind: 'rail', axis: 'NS', isPortal: false };
  },
  (t) => (t.tunnelTube = undefined),
  (t) => {
    const d = t.elevatedDeck as { partnerOffset?: { x: number; y: number } } | undefined;
    if (d?.partnerOffset) d.partnerOffset.x += 1;
    else if (d) d.partnerOffset = { x: 2, y: 2 };
    else t.elevatedDeck = { height: 1 };
  },
  // keys added, deleted, reordered
  (t) => (t.novel = 5),
  (t) => delete t.hp,
  (t) => delete t.roadStyle, // held undefined, so deleting it is not a change
  (t) => {
    delete t.hp;
    t.novel = 9; // same key count, different key set
  },
  (t) => {
    const v = t.level;
    delete t.level;
    t.level = v; // same value, new position
  },
  (t) => {
    const v = t.level;
    delete t.level;
    t.level = (v as number) + 1;
  },
];

function runTrial(seed: number, oddFirst: boolean): void {
  const r = rng(seed);
  const grid = makeGrid(oddFirst);
  const world = { tiles: grid } as unknown as EditHistoryWorld;
  const ref = refCapture(grid);
  const cap = captureForEdit({
    tiles: grid,
    civs: [],
    units: [],
    districts: [],
    transitLines: [],
    faith: 0,
    maxFaith: 0,
  });
  const touched = 1 + Math.floor(r() * 40);
  for (let n = 0; n < touched; n++) {
    const t = grid[Math.floor(r() * H)][Math.floor(r() * W)] as unknown as Record<string, unknown>;
    const edits = 1 + Math.floor(r() * 3);
    for (let e = 0; e < edits; e++) MUTATIONS[Math.floor(r() * MUTATIONS.length)](t, r);
  }
  const live = { ...world, civs: [], units: [], districts: [], transitLines: [], faith: 0, maxFaith: 0 };
  const got = diffSinceCapture(live as EditHistoryWorld, cap).tiles;
  expect(got, `seed ${seed}`).toStrictEqual(refDiff(grid, ref));
}

describe('edit history tile diff', () => {
  it('matches the straightforward algorithm over many randomised edits', () => {
    for (let seed = 1; seed <= 600; seed++) runTrial(seed, false);
  });

  it('matches too when the first tile is the odd one, so every other tile takes the by-key fallback', () => {
    for (let seed = 1; seed <= 200; seed++) runTrial(seed, true);
  });

  it('reports nothing when nothing changed, apart from fields that never equal themselves', () => {
    const grid = makeGrid();
    const cap = captureForEdit({ tiles: grid, civs: [], units: [], districts: [], transitLines: [], faith: 0, maxFaith: 0 });
    const got = diffSinceCapture(
      { tiles: grid, civs: [], units: [], districts: [], transitLines: [], faith: 0, maxFaith: 0 },
      cap
    ).tiles;
    // Only the NaN tile, exactly as the original reported it.
    expect(got.map((c) => [c.x, c.y])).toEqual([[1, 5]]);
  });

  it('sees a nested object changed in place (a tunnel mouth flipping) as a change, and undo data is a copy', () => {
    const grid = makeGrid();
    const tile = grid[4][5];
    const cap = captureForEdit({ tiles: grid, civs: [], units: [], districts: [], transitLines: [], faith: 0, maxFaith: 0 });
    tile.tunnelTube!.isPortal = false;
    const got = diffSinceCapture(
      { tiles: grid, civs: [], units: [], districts: [], transitLines: [], faith: 0, maxFaith: 0 },
      cap
    ).tiles.filter((c) => c.x === 5 && c.y === 4);
    expect(got).toHaveLength(1);
    expect((got[0].before.tunnelTube as { isPortal: boolean }).isPortal).toBe(true);
    expect((got[0].after.tunnelTube as { isPortal: boolean }).isPortal).toBe(false);
    // The recorded sides are copies: later changes to the live tile do not leak into the patch.
    tile.tunnelTube!.isPortal = true;
    expect((got[0].after.tunnelTube as { isPortal: boolean }).isPortal).toBe(false);
  });

  it('matches the straightforward algorithm on a real world after real tool edits', () => {
    const world = new WorldState('living_pantheon', 4242);
    world.infiniteMana = true;
    const civ = world.getChosenCiv();
    civ.gold = civ.wood = civ.stone = civ.food = 9999;
    const cx = civ.capital?.x ?? 60;
    const cy = civ.capital?.y ?? 60;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -8; dx <= 8; dx++) {
        const t = world.tiles[cy + dy][cx + dx];
        t.terrain = 'grass';
        t.elevation = 1;
        t.structure = 'none';
        t.ownerCivId = civ.id;
      }
    }
    const grid = world.tiles;
    const ref = refCapture(grid);
    const cap = captureForEdit(world);
    const row: Array<{ x: number; y: number }> = [];
    for (let dx = -6; dx <= 6; dx++) row.push({ x: cx + dx, y: cy + 2 });
    expect(world.applyToolToTiles('civ_road', row).appliedCount).toBeGreaterThan(0);
    world.applyToolToTiles('zone_res', [{ x: cx, y: cy + 3 }]);
    world.applyToolToTiles('smite_clear', [{ x: cx + 1, y: cy + 2 }]);
    const got = diffSinceCapture(world, cap).tiles;
    expect(got.length).toBeGreaterThan(5);
    expect(got).toStrictEqual(refDiff(grid, ref));
  }, 60000);
});
