/**
 * Blueprints: capture a rectangle of the player's city, rotate / mirror it, stamp copies, save and reload.
 * Pure transforms and the saved format are checked without a world; stamping runs against a small flat arena.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  BLUEPRINT_VERSION,
  MAX_CAPTURE_SIDE,
  TOOL_FOR_STRUCTURE,
  applyStamp,
  blueprintToJson,
  captureBlueprint,
  cloneBlueprint,
  isCopyableStructure,
  mirrorBlueprint,
  originForCursor,
  parseBlueprint,
  parseBlueprintJson,
  rotateBlueprint,
  symmetricBlueprint,
  transformedBlueprint,
  validateStamp,
  IDENTITY_TRANSFORM,
  type Blueprint,
} from '../sim/blueprints.ts';
import { BlueprintLibrary, parseLibraryJson, type StorageLike } from '../ui/blueprintPanel.ts';
import type { Coord, ToolId } from '../types.ts';

const AX0 = 30; // arena origin
const AX1 = 60;

function arena(): WorldState {
  const w = new WorldState('living_pantheon', 2026);
  w.infiniteMana = false;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.gold = 100000;
  civ.wood = 100000;
  civ.stone = 100000;
  w.faith = 1000;
  for (let y = AX0; y < AX1; y++) {
    for (let x = AX0; x < AX1; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.moisture = 20;
      t.structure = 'none';
      t.zone = 'none';
      t.zoneDensity = 1;
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
      t.hasOverpass = undefined;
      t.hasRailCrossing = undefined;
      t.historic = undefined;
    }
  }
  return w;
}

/** How many undo steps the world holds (private to the engine, read only for the test). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const undoDepth = (w: WorldState): number => (w as any).undoStack.length as number;

const row = (x0: number, x1: number, y: number): Coord[] => {
  const out: Coord[] = [];
  for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};

/** A small street with a zone block and a building, drawn into the world with the ordinary tools. */
function drawSource(w: WorldState): { x: number; y: number; w: number; h: number } {
  w.activeRoadStyle = 'street';
  expect(w.applyToolToTiles('civ_road', row(32, 39, 33)).appliedCount).toBe(8);
  w.applyToolToTiles('zone_res', [
    { x: 32, y: 35 }, { x: 33, y: 35 }, { x: 34, y: 35 },
    { x: 32, y: 36 }, { x: 33, y: 36 }, { x: 34, y: 36 },
  ]);
  w.applyToolToTiles('civ_library', [{ x: 37, y: 36 }]);
  return { x: 32, y: 33, w: 8, h: 5 };
}

function captureSource(w: WorldState): Blueprint {
  const rect = drawSource(w);
  const res = captureBlueprint(w, rect, w.getChosenCiv().id, { id: 'bp-test', name: 'Test block', createdAt: 1 });
  expect(res.ok).toBe(true);
  return res.blueprint as Blueprint;
}

function snapshot(w: WorldState): string {
  const out: string[] = [];
  for (let y = AX0; y < AX1; y++) {
    for (let x = AX0; x < AX1; x++) {
      const t = w.tiles[y][x];
      out.push(`${t.structure}|${t.roadStyle ?? ''}|${t.zone}|${t.zoneDensity}|${t.multiTileOrigin ? 'm' : ''}`);
    }
  }
  return out.join(';');
}

// A hand-built blueprint for the pure-transform tests (no world needed).
function sample(): Blueprint {
  return {
    version: BLUEPRINT_VERSION,
    id: 'bp-sample',
    name: 'Sample',
    width: 5,
    height: 3,
    cells: [
      { dx: 0, dy: 0, road: { style: 'one_way', level: 1, dir: 2 } },
      { dx: 1, dy: 0, road: { style: 'street', level: 2, dir: 2 } },
      { dx: 4, dy: 0, zone: { category: 'commercial', density: 2 } },
      { dx: 0, dy: 1, rail: true },
      { dx: 2, dy: 1, building: { id: 'library', w: 2, h: 2, rot: 1 } },
      { dx: 0, dy: 2, pipe: true },
    ],
  };
}

describe('blueprint transforms', () => {
  it('four quarter turns return the original', () => {
    const bp = sample();
    expect(rotateBlueprint(rotateBlueprint(rotateBlueprint(rotateBlueprint(bp, 1), 1), 1), 1)).toEqual(bp);
    expect(rotateBlueprint(bp, 4)).toEqual(bp);
  });

  it('two mirrors return the original, on both axes', () => {
    const bp = sample();
    expect(mirrorBlueprint(mirrorBlueprint(bp, 'x'), 'x')).toEqual(bp);
    expect(mirrorBlueprint(mirrorBlueprint(bp, 'y'), 'y')).toEqual(bp);
  });

  it('a clockwise turn swaps the sides and moves the corner tiles', () => {
    const r = rotateBlueprint(sample(), 1);
    expect(r.width).toBe(3);
    expect(r.height).toBe(5);
    // (dx, dy) -> (H-1-dy, dx): the zone at (4,0) lands at (2,4); the road at (0,0) lands at (2,0)
    expect(r.cells.find((c) => c.zone)).toMatchObject({ dx: 2, dy: 4 });
    expect(r.cells.find((c) => c.road?.style === 'one_way')).toMatchObject({ dx: 2, dy: 0 });
  });

  it('a turned 2x2 building keeps its corner inside the new footprint and its facing turns with it', () => {
    const r = rotateBlueprint(sample(), 1);
    const b = r.cells.find((c) => c.building);
    // corner (2,1) size 2x2 in a 5x3 box -> (H-dy-h, dx) = (3-1-2, 2) = (0,2)
    expect(b).toMatchObject({ dx: 0, dy: 2 });
    expect(b?.building?.rot).toBe(0); // (1 + 3) % 4
  });

  it('turns road directions with the turn (north becomes east)', () => {
    const r = rotateBlueprint(sample(), 1);
    expect(r.cells.find((c) => c.road?.style === 'one_way')?.road?.dir).toBe(4);
  });

  it('mirroring left-right reverses an east-west facing and keeps the cell order sorted', () => {
    const m = mirrorBlueprint(sample(), 'x');
    const sorted = [...m.cells].sort((a, b) => a.dy - b.dy || a.dx - b.dx);
    expect(m.cells).toEqual(sorted);
    expect(m.cells.find((c) => c.building)?.building?.rot).toBe(3); // (4 - 1) % 4
  });

  it('a mirrored pair doubles one side and is itself a valid blueprint', () => {
    const s = symmetricBlueprint(sample(), 'x');
    expect(s.width).toBe(10);
    expect(s.height).toBe(3);
    expect(parseBlueprint(JSON.parse(JSON.stringify(s))).ok).toBe(true);
    const t = symmetricBlueprint(sample(), 'y');
    expect(t.height).toBe(6);
  });

  it('transformedBlueprint with the identity changes nothing, and a full turn plus flips composes', () => {
    const bp = sample();
    expect(transformedBlueprint(bp, IDENTITY_TRANSFORM)).toEqual(bp);
    expect(transformedBlueprint(bp, { rot: 0, flipX: true, flipY: true, symmetry: null })).toEqual(
      rotateBlueprint(bp, 2)
    );
  });

  it('does not change its input', () => {
    const bp = sample();
    const copy = cloneBlueprint(bp);
    rotateBlueprint(bp, 1);
    mirrorBlueprint(bp, 'y');
    expect(bp).toEqual(copy);
  });

  it('puts the middle of the stamp under the cursor', () => {
    expect(originForCursor(sample(), { x: 10, y: 10 })).toEqual({ x: 8, y: 9 });
  });
});

describe('blueprint saved format', () => {
  it('round-trips through JSON unchanged', () => {
    const bp = sample();
    const back = parseBlueprintJson(blueprintToJson(bp));
    expect(back.ok).toBe(true);
    expect(back.blueprint).toEqual(bp);
  });

  it('rejects garbage, a newer version, bad sizes and overlapping cells with a plain reason', () => {
    expect(parseBlueprint(null).ok).toBe(false);
    expect(parseBlueprint('hello').ok).toBe(false);
    expect(parseBlueprintJson('{not json').ok).toBe(false);
    const newer = { ...sample(), version: BLUEPRINT_VERSION + 1 };
    const r = parseBlueprint(newer);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/newer/i);
    expect(parseBlueprint({ ...sample(), width: 0 }).ok).toBe(false);
    expect(parseBlueprint({ ...sample(), width: 9999 }).ok).toBe(false);
    const dup = sample();
    dup.cells.push({ ...dup.cells[0] });
    expect(parseBlueprint(dup).ok).toBe(false);
    const outside = sample();
    outside.cells.push({ dx: 40, dy: 0, pipe: true });
    expect(parseBlueprint(outside).ok).toBe(false);
    const unknown = sample();
    unknown.cells.push({ dx: 3, dy: 2, building: { id: 'town_hall', w: 1, h: 1 } });
    expect(parseBlueprint(unknown).ok).toBe(false);
  });
});

describe('blueprint library (browser storage)', () => {
  function fakeStorage(): StorageLike & { data: Map<string, string> } {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => void data.set(k, v),
      removeItem: (k) => void data.delete(k),
    };
  }

  it('survives a reload', () => {
    const store = fakeStorage();
    const a = new BlueprintLibrary(store);
    a.load();
    const added = a.add(sample());
    expect(added).not.toBeNull();
    const b = new BlueprintLibrary(store); // a fresh page
    b.load();
    expect(b.list()).toHaveLength(1);
    expect(b.list()[0].cells).toEqual(sample().cells);
  });

  it('renames and removes', () => {
    const store = fakeStorage();
    const lib = new BlueprintLibrary(store);
    lib.load();
    lib.add(sample());
    const id = lib.list()[0].id;
    lib.rename(id, 'Harbour front');
        const again = new BlueprintLibrary(store);
    again.load();
    expect(again.get(id)?.name).toBe('Harbour front');
    again.remove(id);
    const third = new BlueprintLibrary(store);
    third.load();
    expect(third.list()).toHaveLength(0);
  });

  it('exports and imports as JSON, and import skips junk entries', () => {
    const lib = new BlueprintLibrary(fakeStorage());
    lib.load();
    lib.add(sample());
    const json = lib.exportJson();
    const other = new BlueprintLibrary(fakeStorage());
    other.load();
    const res = other.importJson(json);
    expect(res.added).toBe(1);
    expect(other.list()).toHaveLength(1);
    expect(other.list()[0].cells).toEqual(sample().cells);
    expect(other.importJson('this is not json').error).toBeTruthy();
    // [review-fix] U1: the same export imported again adds nothing and says why
    const again = other.importJson(json);
    expect(again.added).toBe(0);
    expect(again.duplicates).toBe(1);
    expect(other.list()).toHaveLength(1);
    expect(parseLibraryJson('{"format":"isometropolis-blueprints","version":1,"blueprints":[1,"x",null]}').blueprints).toHaveLength(0);
  });

  it('does not crash when storage throws or holds garbage', () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    const lib = new BlueprintLibrary(broken);
    expect(() => lib.load()).not.toThrow();
    expect(() => lib.add(sample())).not.toThrow();
    const junk = fakeStorage();
    junk.setItem('isometropolis.blueprints', '{{{{');
    const l2 = new BlueprintLibrary(junk);
    expect(() => l2.load()).not.toThrow();
    expect(l2.list()).toHaveLength(0);
  });
});

describe('capture', () => {
  it('copies roads, zones and buildings and leaves the world unchanged', () => {
    const w = arena();
    const rect = drawSource(w);
    const before = snapshot(w);
    const res = captureBlueprint(w, rect, w.getChosenCiv().id, { id: 'x', name: 'x' });
    expect(res.ok).toBe(true);
    expect(snapshot(w)).toBe(before);
    expect(res.copied.roads).toBe(8);
    expect(res.copied.zones).toBe(6);
    expect(res.copied.buildings).toBe(1);
    const bp = res.blueprint as Blueprint;
    expect(bp.width).toBe(8);
    expect(bp.height).toBe(5);
    expect(bp.cells.find((c) => c.road)?.road?.style).toBe('street');
    expect(bp.cells.find((c) => c.zone)?.zone?.category).toBe('residential');
    expect(bp.cells.find((c) => c.building)?.building?.id).toBe('library');
  });

  it('skips and counts other cities land, landmarks and nothing-to-copy', () => {
    const w = arena();
    const rect = drawSource(w);
    // a rival's tile inside the rectangle
    const rival = w.civs.find((c) => c.id !== w.getChosenCiv().id)!;
    w.tiles[34][33].ownerCivId = rival.id;
    w.tiles[34][33].structure = 'wonder';
    const res = captureBlueprint(w, rect, w.getChosenCiv().id, { id: 'x', name: 'x' });
    expect(res.ok).toBe(true);
    expect(res.skipped.length).toBeGreaterThan(0);
    const empty = captureBlueprint(w, { x: 50, y: 50, w: 3, h: 3 }, w.getChosenCiv().id, { id: 'e', name: 'e' });
    expect(empty.ok).toBe(false);
    expect(empty.reason).toBeTruthy();
  });

  it('refuses a rectangle larger than the capture limit', () => {
    const w = arena();
    const res = captureBlueprint(w, { x: 30, y: 30, w: MAX_CAPTURE_SIDE + 1, h: 4 }, w.getChosenCiv().id, {});
    expect(res.ok).toBe(false);
    expect(res.reason).toBeTruthy();
  });
});

describe('stamping', () => {
  it('builds the same roads, zones and building elsewhere, rotated', () => {
    const w = arena();
    const bp = captureSource(w);
    const civId = w.getChosenCiv().id;
    const rot = rotateBlueprint(bp, 1); // 5 wide, 8 tall
    const origin = { x: 46, y: 40 };
    const v = validateStamp(w, rot, origin, civId);
    expect(v.canStamp).toBe(true);
    expect(v.blockedTiles).toBe(0);
    const res = applyStamp(w, rot, origin, civId);
    expect(res.ok).toBe(true);
    // the road ran east-west along the top row, so it now runs north-south down the right-hand column
    let roads = 0;
    let zones = 0;
    for (let y = origin.y; y < origin.y + rot.height; y++) {
      for (let x = origin.x; x < origin.x + rot.width; x++) {
        const t = w.tiles[y][x];
        if (t.structure === 'road') roads++;
        if (t.zone === 'residential') zones++;
      }
    }
    expect(roads).toBe(8);
    expect(zones).toBe(6);
    expect(w.tiles[origin.y + 3][origin.x + rot.width - 1].structure).toBe('road');
    expect(w.tiles.flat().some((t) => t.structure === 'library' && t.x >= 46)).toBe(true);
  });

  it('charges once, matching the preview, and one undo puts everything back', () => {
    const w = arena();
    const bp = captureSource(w);
    const civ = w.getChosenCiv();
    const origin = { x: 46, y: 40 };
    const v = validateStamp(w, bp, origin, civ.id);
    expect(v.canStamp).toBe(true);
    const before = { gold: civ.gold, wood: civ.wood, stone: civ.stone, faith: w.faith };
    const snap = snapshot(w);
    const depth = undoDepth(w);
    const res = applyStamp(w, bp, origin, civ.id);
    expect(res.ok).toBe(true);
    expect(undoDepth(w)).toBe(depth + 1); // the whole stamp is one undo step
    expect(res.spent.gold).toBe(before.gold - civ.gold);
    expect(res.spent.wood).toBe(before.wood - civ.wood);
    expect(res.spent.stone).toBe(before.stone - civ.stone);
    expect(res.spent.gold + res.spent.wood + res.spent.stone).toBeGreaterThan(0);
    expect(res.spent.gold).toBe(v.cost.gold);
    expect(res.spent.wood).toBe(v.cost.wood);
    expect(res.spent.stone).toBe(v.cost.stone);
    const after = snapshot(w);
    expect(after).not.toBe(snap);

    expect(w.undo().restored).toBe(true);
    expect(snapshot(w)).toBe(snap);
    expect(civ.gold).toBe(before.gold);
    expect(civ.wood).toBe(before.wood);
    expect(civ.stone).toBe(before.stone);
    expect(w.faith).toBe(before.faith);
    expect(undoDepth(w)).toBe(depth);
    expect(w.redo().restored).toBe(true);
    expect(snapshot(w)).toBe(after);
    expect(undoDepth(w)).toBe(depth + 1);
  });

  it('refuses an unaffordable stamp before anything changes', () => {
    const w = arena();
    const bp = captureSource(w);
    const civ = w.getChosenCiv();
    civ.gold = 0;
    civ.wood = 0;
    civ.stone = 0;
    const snap = snapshot(w);
    const stock = { gold: civ.gold, wood: civ.wood, stone: civ.stone, faith: w.faith };
    const depth = undoDepth(w);
    const v = validateStamp(w, bp, { x: 46, y: 40 }, civ.id);
    expect(v.affordable).toBe(false);
    expect(v.canStamp).toBe(false);
    expect(v.shortfall).toMatch(/not enough/i);
    const res = applyStamp(w, bp, { x: 46, y: 40 }, civ.id);
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/not enough/i);
    expect(snapshot(w)).toBe(snap);
    expect({ gold: civ.gold, wood: civ.wood, stone: civ.stone, faith: w.faith }).toEqual(stock);
    expect(undoDepth(w)).toBe(depth); // a refused stamp leaves no undo step
  });

  it('marks tiles it cannot build and says why, and skips them', () => {
    const w = arena();
    const bp = captureSource(w);
    const civ = w.getChosenCiv();
    const origin = { x: 46, y: 40 };
    // water under one road tile, and a rival tile under one zone tile
    w.tiles[40][48].terrain = 'water';
    w.tiles[40][48].elevation = 0;
    const rival = w.civs.find((c) => c.id !== civ.id)!;
    w.tiles[42][46].ownerCivId = rival.id;
    const v = validateStamp(w, bp, origin, civ.id);
    expect(v.blockedTiles).toBeGreaterThan(0);
    expect(v.tiles.some((t) => !t.ok && t.reason)).toBe(true);
    expect(v.blockedReasons.every((r) => r.reason.length > 0)).toBe(true);
    const strict = applyStamp(w, bp, origin, civ.id, { requireAll: true });
    expect(strict.ok).toBe(false);
    const lenient = applyStamp(w, bp, origin, civ.id);
    expect(lenient.ok).toBe(true);
    expect(lenient.blockedTiles).toBeGreaterThan(0);
    expect(w.tiles[42][46].structure).toBe('none');
  });

  it('will not build over something that is already there', () => {
    const w = arena();
    const bp = captureSource(w);
    const civ = w.getChosenCiv();
    const origin = { x: 46, y: 40 };
    w.tiles[40][46].structure = 'wall';
    const v = validateStamp(w, bp, origin, civ.id);
    const t = v.tiles.find((c) => c.x === 46 && c.y === 40);
    expect(t?.ok).toBe(false);
    expect(t?.reason).toMatch(/already built/i);
  });

  it('keeps an existing road type: a different style underneath is blocked, not repainted', () => {
    const w = arena();
    const bp = captureSource(w); // street
    const civ = w.getChosenCiv();
    const origin = { x: 46, y: 40 };
    w.activeRoadStyle = 'highway';
    w.applyToolToTiles('civ_road', [{ x: 47, y: 40 }]);
    expect(w.tiles[40][47].roadStyle).toBe('highway');
    const v = validateStamp(w, bp, origin, civ.id);
    expect(v.tiles.find((c) => c.x === 47 && c.y === 40)?.ok).toBe(false);
    applyStamp(w, bp, origin, civ.id);
    expect(w.tiles[40][47].roadStyle).toBe('highway');
  });

  it('leaves the placement settings of the player as they were', () => {
    const w = arena();
    const bp = captureSource(w);
    w.activeRoadStyle = 'tree_avenue';
    const grid = w.autoZoneGridRoads;
    const auto = w.roadAutoZone;
    applyStamp(w, bp, { x: 46, y: 40 }, w.getChosenCiv().id);
    expect(w.activeRoadStyle).toBe('tree_avenue');
    expect(w.autoZoneGridRoads).toBe(grid);
    expect(w.roadAutoZone).toBe(auto);
  });
});

describe('a larger block', () => {
  it('a 24 x 24 block with a street grid, zones and buildings stamps as one undo step', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    w.activeRoadStyle = 'street';
    for (let k = 0; k < 24; k += 6) {
      w.applyToolToTiles('civ_road', row(31, 54, 31 + k));
      w.applyToolToTiles('civ_road', Array.from({ length: 24 }, (_, i) => ({ x: 31 + k, y: 31 + i })));
    }
    for (let by = 0; by < 18; by += 6) {
      for (let bx = 0; bx < 18; bx += 6) {
        const zone: Coord[] = [];
        for (let dy = 1; dy <= 3; dy++) for (let dx = 1; dx <= 3; dx++) zone.push({ x: 31 + bx + dx, y: 31 + by + dy });
        w.applyToolToTiles('zone_res', zone);
        w.applyToolToTiles('civ_library', [{ x: 31 + bx + 5, y: 31 + by + 5 }]);
      }
    }
    const cap = captureBlueprint(w, { x: 31, y: 31, w: 24, h: 24 }, civ.id, { id: 'big', name: 'Big' });
    expect(cap.ok).toBe(true);
    const bp = rotateBlueprint(cap.blueprint as Blueprint, 1);
    // move to an empty patch by clearing nothing: the arena is 30 wide, so stamp where the source is not
    const origin = { x: 31, y: 31 };
    const clear = (): void => {
      for (let y = 31; y < 55; y++) {
        for (let x = 31; x < 55; x++) {
          const t = w.tiles[y][x];
          t.structure = 'none';
          t.roadStyle = undefined;
          t.zone = 'none';
          t.multiTileOrigin = null;
          t.multiTileSize = null;
        }
      }
    };
    clear();
    // the setup edits above filled the (16-step) history; start it empty so the count is exact
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (w as any).undoStack.length = 0;
    const snap = snapshot(w);
    const depth = undoDepth(w);
    const t0 = performance.now();
    const res = applyStamp(w, bp, origin, civ.id);
    const ms = performance.now() - t0;
    console.log(`blueprint stamp of ${cap.copied.roads} roads, ${cap.copied.zones} zone tiles, ${cap.copied.buildings} buildings took ${ms.toFixed(0)} ms`);
    expect(res.ok).toBe(true);
    expect(res.placedTiles).toBeGreaterThan(100);
    expect(undoDepth(w)).toBe(depth + 1);
    expect(w.undo().restored).toBe(true);
    expect(snapshot(w)).toBe(snap);
  }, 60000);
});

describe('tool table', () => {
  it('every copyable structure is placed by its tool as that same structure', () => {
    const w = arena();
    const probe = w.tiles[40][40];
    const mismatches: string[] = [];
    for (const [st, tool] of Object.entries(TOOL_FOR_STRUCTURE) as Array<[string, ToolId]>) {
      if (!isCopyableStructure(st as never)) continue;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const got = (w as any).resolveDecreeStructure(tool, probe);
      if (got !== st) mismatches.push(`${tool} -> ${got} (expected ${st})`);
    }
    expect(mismatches).toEqual([]);
  });
});
