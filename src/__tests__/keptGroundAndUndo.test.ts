/**
 * What a tunnel, a terraform power and Undo / Redo may not destroy or hand back twice: cemeteries with burials,
 * Memorial Parks and relics that have been traded away. Also the undo step of a building upgrade.
 */
import { describe, expect, it } from 'vitest';
import { placeAiStructure } from '../sim/civAi.ts';
import { cemeteryKeepReason, cemeteryLotCapacity } from '../sim/deathcare.ts';
import { getMultiTileSize } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import type { ArchaeologicalArtifact, Coord, StructureType, Tile, ToolId } from '../types.ts';

let shared: WorldState | undefined;

/** One world, its test ground (30..59) reset to flat empty grass owned by the player, with no undo history. */
function arena(): WorldState {
  const w = (shared ??= new WorldState('living_pantheon', 7301));
  w.infiniteMana = false;
  w.terraformBrushRadius = 0;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.population = 400;
  civ.gold = civ.wood = civ.stone = 100_000;
  w.faith = w.maxFaith;
  for (let y = 30; y < 60; y++) {
    for (let x = 30; x < 60; x++) {
      Object.assign(w.tiles[y][x], {
        terrain: 'grass',
        elevation: 1,
        structure: 'none',
        zone: 'none',
        resourceNode: 'none',
        ownerCivId: civ.id,
        buildProgress: 100,
        level: 1,
        roadConnected: false,
        multiTileOrigin: null,
        multiTileSize: null,
        elevatedDeck: undefined,
        historic: undefined,
        tunnelTube: undefined,
        isTunnel: false,
        excavated: undefined,
        ruinKind: undefined,
        waterPipe: false,
        cemeteryUsed: undefined,
        cemeteryTransferring: undefined,
        cemeteryConsecrated: undefined,
      } satisfies Partial<Tile>);
    }
  }
  const history = w as unknown as { undoStack: unknown[]; redoStack: unknown[] };
  history.undoStack.length = 0;
  history.redoStack.length = 0;
  return w;
}

/** A finished building with its main tile at (ox, oy). Returns its cells, main tile first. */
function place(w: WorldState, structure: StructureType, ox: number, oy: number): Tile[] {
  const size = getMultiTileSize({ structure, multiTileOrigin: { x: ox, y: oy } });
  const cells: Tile[] = [];
  for (let dy = 0; dy < size.h; dy++) {
    for (let dx = 0; dx < size.w; dx++) {
      const t = w.tiles[oy + dy][ox + dx];
      t.structure = structure;
      t.ownerCivId = w.chosenCivId;
      t.roadConnected = true;
      if (size.w > 1 || size.h > 1) {
        t.multiTileOrigin = { x: ox, y: oy };
        t.multiTileSize = { ...size };
      }
      cells.push(t);
    }
  }
  return cells;
}

/** A consecrated, historic park, as `consecrateCemeteryMemorial` leaves it. */
function park(w: WorldState, ox: number, oy: number): Tile[] {
  const cells = place(w, 'cemetery', ox, oy);
  cells[0].cemeteryConsecrated = true;
  cells[0].cemeteryUsed = cemeteryLotCapacity(cells[0]);
  for (const c of cells) c.historic = true;
  return cells;
}

const row = (from: number, to: number, y: number): Coord[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ x: from + i, y }));

/** The player places a cemetery, as one undo step. Returns its main tile. */
function buildCemetery(w: WorldState, x: number, y: number): Tile {
  expect(w.applyToolToTiles('civ_cemetery', [{ x, y }]).appliedCount).toBeGreaterThan(0);
  const t = w.tiles[y][x];
  expect(t.structure).toBe('cemetery');
  return t;
}

describe('a tunnel mouth cannot open on a kept cemetery', () => {
  for (const tool of ['civ_road_tunnel', 'civ_rail_tunnel'] as const) {
    it(`${tool} refuses a portal on burials or a Memorial Park`, () => {
      const w = arena();
      w.infiniteMana = true;
      const cells = place(w, 'cemetery', 44, 44);
      cells[0].cemeteryUsed = 5;
      const drag = row(38, 44, 44); // exit portal on the cemetery
      expect(w.previewToolDetails(tool, drag).label).toMatch(/holds burials/);
      const res = w.applyToolToTiles(tool, drag);
      expect(res.appliedCount).toBe(0);
      expect(res.reason).toMatch(/holds burials/);
      expect(cells.map((c) => c.structure)).toEqual(cells.map(() => 'cemetery'));
      expect(cells[0].cemeteryUsed).toBe(5);

      // Entry portal, on a park this time.
      const parkCells = park(w, 36, 36);
      expect(w.applyToolToTiles(tool, row(37, 43, 36)).reason).toMatch(/Memorial Park is permanent/);
      expect(parkCells.map((c) => c.structure)).toEqual(parkCells.map(() => 'cemetery'));
    });
  }
});

describe('terraform powers leave kept cemeteries alone', () => {
  const cases: Array<{ tool: ToolId; ground: 1 | 2; anchor?: 0 }> = [
    { tool: 'level_terrain', ground: 1, anchor: 0 },
    { tool: 'carve_river', ground: 1 },
    { tool: 'raise_land', ground: 2 },
    { tool: 'lower_land', ground: 1 },
  ];
  for (const { tool, ground, anchor } of cases) {
    it(`${tool} skips the cemetery and the park, and says why`, () => {
      const w = arena();
      w.infiniteMana = true;
      const used = place(w, 'cemetery', 44, 44);
      used[0].cemeteryUsed = 5;
      const kept = park(w, 48, 44);
      for (let y = 40; y < 50; y++) for (let x = 38; x < 56; x++) w.tiles[y][x].elevation = ground;
      // The first tile sets the level for Level Terrain.
      const first = w.tiles[44][42];
      if (anchor !== undefined) Object.assign(first, { elevation: anchor, terrain: 'water' });
      const drag = row(42, 51, 45); // crosses both lots' far (non-main) cells
      drag.unshift({ x: 42, y: 44 });

      const preview = w.previewToolDetails(tool, drag);
      expect(preview.validTiles).toBe(drag.length - 4);
      expect(preview.label).toMatch(/cemetery|Memorial Park/i);

      const res = w.applyToolToTiles(tool, drag);
      expect(res.appliedCount).toBeGreaterThan(0);
      expect(res.reason).toMatch(/holds burials|Memorial Park/);
      for (const c of [...used, ...kept]) {
        expect({ st: c.structure, elev: c.elevation }).toEqual({ st: 'cemetery', elev: ground });
      }
      expect(used[0].cemeteryUsed).toBe(5);

      // Aimed only at the cemetery: nothing happens, and it says why.
      const only = w.applyToolToTiles(tool, [{ x: 45, y: 45 }]);
      expect(only.appliedCount).toBe(0);
      expect(only.reason).toMatch(/holds burials/);
    });
  }

  it('an empty cemetery can still be flooded', () => {
    const w = arena();
    w.infiniteMana = true;
    place(w, 'cemetery', 44, 44);
    w.applyToolToTiles('carve_river', [{ x: 44, y: 44 }]);
    expect(w.tiles[45][45].structure).toBe('none');
  });
});

describe('Undo and Redo keep a cemetery that has burials', () => {
  it('refuses to undo its placement, without refunding it', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const main = buildCemetery(w, 44, 44);
    main.cemeteryUsed = 5;
    const gold = civ.gold;
    const res = w.undo();
    expect(res.restored).toBe(false);
    expect(res.reason).toMatch(/holds burials/);
    expect(w.tiles[45][45].structure).toBe('cemetery');
    expect(main.cemeteryUsed).toBe(5);
    expect(civ.gold).toBe(gold);
  });

  it('keeps the refused step, so a second Undo cannot reach past it and take an older building', () => {
    const w = arena();
    w.infiniteMana = true;
    place(w, 'house', 40, 40);
    w.applyToolToTiles('civ_house', [{ x: 50, y: 50 }]);
    const main = buildCemetery(w, 44, 44);
    main.cemeteryUsed = 5;
    expect(w.undo().restored).toBe(false);
    const again = w.undo();
    expect([again.restored, again.label]).toEqual([false, w.peekUndoLabel()]);
    expect(w.tiles[50][50].structure).toBe('house');
    expect(main.structure).toBe('cemetery');
  });

  it('undoes the step after all once the burials have been moved out', () => {
    const w = arena();
    const main = buildCemetery(w, 44, 44);
    main.cemeteryUsed = 5;
    expect(w.undo().restored).toBe(false);
    main.cemeteryUsed = 0; // a Crematorium took them
    expect(w.undo().restored).toBe(true);
    expect(main.structure).toBe('none');
  });

  it('refuses to undo the placement of one since consecrated', () => {
    const w = arena();
    const main = buildCemetery(w, 44, 44);
    main.cemeteryConsecrated = true;
    expect(w.undo().reason).toMatch(/Memorial Park is permanent/);
    expect(main.structure).toBe('cemetery');
  });

  it('refuses an earlier step that would put something else on top of it', () => {
    const w = arena();
    w.infiniteMana = true;
    place(w, 'house', 44, 44);
    w.applyToolToTiles('smite_clear', [{ x: 44, y: 44 }]);
    // Built on the cleared lot by the town itself, so no Undo step of its own stands in front of the demolition.
    placeAiStructure(w, w.getChosenCiv(), w.tiles[44][44], 'cemetery', { link: false });
    const main = w.tiles[44][44];
    main.buildProgress = 100;
    main.cemeteryUsed = 5;
    const res = w.undo(); // the demolition, which would bring the house back
    expect(res.restored).toBe(false);
    expect(res.reason).toMatch(/holds burials/);
    expect(main.structure).toBe('cemetery');
    expect(w.canUndo()).toBe(true);
  });

  it('refuses to redo a demolition once the restored cemetery has burials', () => {
    const w = arena();
    const cells = place(w, 'cemetery', 44, 44);
    w.applyToolToTiles('smite_clear', [{ x: 44, y: 44 }]);
    expect(w.undo().restored).toBe(true);
    cells[0].cemeteryUsed = 5;
    const res = w.redo();
    expect(res.restored).toBe(false);
    expect(res.reason).toMatch(/holds burials/);
    expect(cells[0].structure).toBe('cemetery');
    expect(w.canRedo()).toBe(true);
  });

  it('undoing an empty one leaves no burial record on the ground', () => {
    const w = arena();
    const main = buildCemetery(w, 44, 44);
    main.cemeteryUsed = 0; // all transferred out
    expect(w.undo().restored).toBe(true);
    expect(main.structure).toBe('none');
    expect(main.cemeteryUsed).toBeUndefined();
  });

  it('a cemetery the computer places starts empty', () => {
    const w = arena();
    Object.assign(w.tiles[44][44], { cemeteryUsed: 700, cemeteryConsecrated: true, cemeteryTransferring: true });
    placeAiStructure(w, w.getChosenCiv(), w.tiles[44][44], 'cemetery', { link: false });
    const t = w.tiles[44][44];
    expect(t.structure).toBe('cemetery');
    expect([t.cemeteryUsed, t.cemeteryConsecrated, t.cemeteryTransferring]).toEqual([undefined, undefined, undefined]);
  });

  it('before Age III the refusal says which age the Crematorium needs', () => {
    const w = arena();
    w.getChosenCiv().era = 1;
    const [main] = place(w, 'cemetery', 44, 44);
    main.cemeteryUsed = 5;
    expect(cemeteryKeepReason(w.tiles, main)).toMatch(/Crematorium \(Age III\)/);
  });
});

describe('a building upgrade is its own undo step', () => {
  it('Undo returns the level and the gold and keeps the building; Redo upgrades again', () => {
    const w = arena();
    const civ = w.getChosenCiv();
    const cells = place(w, 'cemetery', 44, 44);
    const res = w.upgradeServiceBuilding(45, 45);
    if (!res.ok) throw new Error(res.reason);
    expect(w.peekUndoLabel()).toMatch(/Upgrade/);
    expect(civ.gold).toBe(100_000 - res.cost);

    expect(w.undo().restored).toBe(true);
    expect(cells.map((c) => [c.structure, c.level])).toEqual(cells.map(() => ['cemetery', 1]));
    expect(civ.gold).toBe(100_000);

    expect(w.redo().restored).toBe(true);
    expect(cells.map((c) => c.level)).toEqual(cells.map(() => 2));
    expect(civ.gold).toBe(100_000 - res.cost);
  });

  it('cannot shrink a cemetery below the burials it holds', () => {
    const w = arena();
    const [main] = place(w, 'cemetery', 44, 44);
    expect(w.upgradeServiceBuilding(44, 44).ok).toBe(true);
    main.cemeteryUsed = 2000; // more than level 1 holds
    const res = w.undo();
    expect(res.restored).toBe(false);
    expect(res.reason).toMatch(/burials/);
    expect(main.level).toBe(2);
  });
});

describe('Undo does not copy a traded relic', () => {
  const relic = (id: string, theme: ArchaeologicalArtifact['theme']): ArchaeologicalArtifact => ({
    id,
    name: `Relic ${id}`,
    theme,
    source: 'ruins',
    discoveredTick: 1,
  });

  /** A rival on cordial terms who holds one relic. */
  function relicArena() {
    const w = arena();
    const civ = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== civ.id)!;
    rival.isAlive = true;
    const curation = (artifacts: ArchaeologicalArtifact[]) => ({
      artifacts,
      slots: [],
      activeSetCount: 0,
      totalTourismBonus: 0,
      totalLoreBonus: 0,
      totalFaithBonus: 0,
    });
    civ.archaeology = curation([]);
    rival.archaeology = curation([relic('c', 'sunken_maritime')]);
    const standing = (otherCivId: number) => ({
      otherCivId,
      trust: 60,
      tier: 'cordial' as const,
      trend: 0,
      borderSmogSpillover: 0,
      embargoActive: false,
      sisterCityCompact: false,
      driverSummary: 'Cordial',
    });
    civ.diplomacyStandings = { [rival.id]: standing(rival.id) };
    rival.diplomacyStandings = { [civ.id]: standing(civ.id) };
    civ.relations[rival.id] = 'neutral';
    rival.relations[civ.id] = 'neutral';
    const ids = (c: typeof civ) => (c.archaeology?.artifacts ?? []).map((a) => a.id);
    return { w, civ, rival, ids };
  }

  it('restores a demolished museum without the relic that was traded away since', () => {
    const { w, civ, rival, ids } = relicArena();
    civ.archaeology!.artifacts.push(relic('a', 'arcane_astral'));
    const [museum] = place(w, 'museum', 44, 44);
    expect(w.slotArtifact(civ.id, 'a', 44, 44)).toBe(true);
    w.applyToolToTiles('smite_clear', [{ x: 44, y: 44 }]);
    expect(w.swapDiplomaticRelic(rival.id, 'a', 'c').ok).toBe(true);

    expect(w.undo().restored).toBe(true);
    expect(museum.structure).toBe('museum');
    expect(ids(civ)).toEqual(['c']);
    expect(ids(rival)).toEqual(['a']);
  });

  it('refuses to undo a dig whose relic was traded away', () => {
    const { w, civ, rival, ids } = relicArena();
    Object.assign(w.tiles[44][44], { structure: 'ruins' });
    expect(w.fundRuinsDig(44, 44).ok).toBe(true);
    const dug = ids(civ)[0];
    expect(w.swapDiplomaticRelic(rival.id, dug, 'c').ok).toBe(true);
    const gold = civ.gold;

    const res = w.undo();
    expect(res.restored).toBe(false);
    expect(res.reason).toMatch(/traded/);
    expect(civ.gold).toBe(gold);
    expect(ids(civ)).toEqual(['c']);
    expect(ids(rival)).toEqual([dug]);
  });
});
