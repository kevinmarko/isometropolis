/** Undo / redo reverse only the player's last edit (editHistory.ts), not the whole world. */
import { describe, expect, it } from 'vitest';
import { editPatchRefusal, type EditPatch } from '../sim/editHistory.ts';
import { WorldState } from '../sim/engine.ts';

const SX = 34;
const SY = 52;

function dryStrip(world: WorldState): void {
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  for (let yy = SY - 3; yy <= SY + 3; yy++) {
    for (let xx = SX - 1; xx <= SX + 12; xx++) {
      const t = world.tiles[yy][xx];
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 20;
      t.structure = 'none';
      t.roadStyle = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.ownerCivId = civ.id;
    }
  }
}

const row = (x0: number, x1: number) => {
  const out = [];
  for (let x = x0; x <= x1; x++) out.push({ x, y: SY });
  return out;
};

describe('edit undo', () => {
  it('refunds what the edit cost and keeps income earned since', () => {
    const world = new WorldState('living_pantheon', 2026);
    dryStrip(world);
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.gold = 5000;
    civ.wood = 5000;
    civ.stone = 5000;
    const before = { gold: civ.gold, wood: civ.wood, stone: civ.stone };
    expect(world.applyToolToTiles('civ_road', row(SX, SX + 4)).appliedCount).toBeGreaterThan(0);
    const spent = {
      gold: before.gold - civ.gold,
      wood: before.wood - civ.wood,
      stone: before.stone - civ.stone,
    };
    expect(spent.gold + spent.wood + spent.stone).toBeGreaterThan(0);
    civ.gold += 777; // income after the edit
    expect(world.undo().restored).toBe(true);
    expect(civ.gold).toBe(before.gold + 777);
    expect(civ.wood).toBe(before.wood);
    expect(civ.stone).toBe(before.stone);
    for (let x = SX; x <= SX + 4; x++) expect(world.tiles[SY][x].structure).toBe('none');
    expect(world.redo().restored).toBe(true);
    for (let x = SX; x <= SX + 4; x++) expect(world.tiles[SY][x].structure).toBe('road');
    expect(civ.gold).toBe(before.gold + 777 - spent.gold);
  }, 120000);

  it('undoes edits one at a time, newest first, leaving changes made elsewhere alone', () => {
    const world = new WorldState('living_pantheon', 2026);
    dryStrip(world);
    world.infiniteMana = true;
    world.applyToolToTiles('civ_road', row(SX, SX + 2));
    world.applyToolToTiles('civ_road', [{ x: SX + 6, y: SY }]);
    // Something else happens to an unrelated tile after the edits.
    world.tiles[SY + 2][SX + 10].structure = 'ruins';
    expect(world.undo().restored).toBe(true);
    expect(world.tiles[SY][SX + 6].structure).toBe('none');
    expect(world.tiles[SY][SX].structure).toBe('road');
    expect(world.tiles[SY + 2][SX + 10].structure).toBe('ruins');
    expect(world.undo().restored).toBe(true);
    expect(world.tiles[SY][SX].structure).toBe('none');
    expect(world.canUndo()).toBe(false);
    expect(world.redo().restored).toBe(true);
    expect(world.tiles[SY][SX].structure).toBe('road');
    expect(world.tiles[SY][SX + 6].structure).toBe('none');
  }, 120000);

  it('undo of a demolition puts the road back without rewinding time', () => {
    const world = new WorldState('living_pantheon', 2026);
    dryStrip(world);
    world.infiniteMana = true;
    world.applyToolToTiles('civ_road', row(SX, SX + 3));
    for (let i = 0; i < 2; i++) world.stepWorldTick();
    world.applyToolToTiles('smite_clear', [{ x: SX + 1, y: SY }]);
    expect(world.tiles[SY][SX + 1].structure).not.toBe('road');
    const ticks = world.totalTicks;
    world.stepWorldTick();
    expect(world.undo().restored).toBe(true);
    expect(world.tiles[SY][SX + 1].structure).toBe('road');
    expect(world.totalTicks).toBe(ticks + 1);
  }, 120000);

  it('loading a world clears the history', () => {
    const world = new WorldState('living_pantheon', 2026);
    dryStrip(world);
    world.infiniteMana = true;
    world.applyToolToTiles('civ_road', [{ x: SX, y: SY }]);
    expect(world.canUndo()).toBe(true);
    world.restoreFromSnapshot(world.toSnapshot());
    expect(world.canUndo()).toBe(false);
    expect(world.canRedo()).toBe(false);
  }, 120000);

  it('redo is refused, and builds nothing, when the city can no longer pay for the edit', () => {
    const world = new WorldState('living_pantheon', 2026);
    dryStrip(world);
    world.infiniteMana = false;
    const civ = world.getChosenCiv();
    civ.gold = 5000;
    civ.wood = 5000;
    civ.stone = 5000;
    expect(world.applyToolToTiles('civ_road', row(SX, SX + 4)).appliedCount).toBeGreaterThan(0);
    const spent = { gold: 5000 - civ.gold, wood: 5000 - civ.wood, stone: 5000 - civ.stone };
    const key = (['gold', 'wood', 'stone'] as const).find((k) => spent[k] > 0)!;
    expect(world.undo().restored).toBe(true);
    civ[key] = spent[key] - 1; // one short, e.g. the rest was moved to the reserve
    const res = world.redo();
    expect(res.restored).toBe(false);
    expect(res.reason).toBe(`Not enough ${key} to pay for it again.`);
    for (let x = SX; x <= SX + 4; x++) expect(world.tiles[SY][x].structure).toBe('none');
    expect(civ[key]).toBe(spent[key] - 1);
    expect(world.canRedo()).toBe(true);

    civ[key] = spent[key]; // exactly enough: redo goes through and takes it
    expect(world.redo().restored).toBe(true);
    for (let x = SX; x <= SX + 4; x++) expect(world.tiles[SY][x].structure).toBe('road');
    expect(civ[key]).toBe(0);
  }, 120000);

  it('redo is refused when the Faith the edit cost has been spent, unless Infinite Mana is on', () => {
    const world = new WorldState('living_pantheon', 2026);
    const patch: EditPatch = { tiles: [], faithDelta: -40, civStock: [], civState: [], unitsAdded: [], unitsRemoved: [] };
    world.infiniteMana = false;
    world.faith = 39;
    expect(editPatchRefusal(world, patch, 'after')).toBe('Not enough Faith to pay for it again.');
    expect(editPatchRefusal(world, patch, 'before')).toBeNull(); // Undo hands the Faith back
    world.faith = 40;
    expect(editPatchRefusal(world, patch, 'after')).toBeNull();
    world.faith = 0;
    world.infiniteMana = true;
    expect(editPatchRefusal(world, patch, 'after')).toBeNull();
  }, 120000);
});
