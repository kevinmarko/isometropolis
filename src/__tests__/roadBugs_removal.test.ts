import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { stampElevatedHighwayPair } from '../sim/highwayBuild';
import { MAP_SIZE } from '../types.ts';

function setup(autoBuild = false, waterCols = [2, 3, 4]) {
  const world = cachedWorldFromKey('roadBugs_removal:living_pantheon:2026', () => new WorldState('living_pantheon', 2026));
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = autoBuild;
  civ.era = 2;
  const sx = 34;
  const sy = 52;
  for (let yy = sy - 3; yy <= sy + 3; yy++) {
    for (let xx = sx - 1; xx <= sx + 8; xx++) {
      const t = world.tiles[yy][xx];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = civ.id;
    }
  }
  for (const c of waterCols) {
    world.tiles[sy][sx + c].elevation = 0;
    world.tiles[sy][sx + c].terrain = 'water';
  }
  const line = Array.from({ length: 7 }, (_, i) => ({ x: sx + i, y: sy }));
  world.applyToolToTiles('civ_road', line);
  return { world, civ, sx, sy, line };
}


describe('smite_clear audit', () => {
  it('a bridge tile that carries a water pipe is removed in one click (first click only strips the pipe)', () => {
    const { world, sx, sy } = setup();
    world.tiles[sy][sx + 3].waterPipe = true;
    world.applyToolToTiles('smite_clear', [{ x: sx + 3, y: sy }]);
    expect(world.tiles[sy][sx + 3].structure).toBe('none');
  });
  it('a road with a subway station is removed in one click (first click only removes the station)', () => {
    const { world, sx, sy } = setup();
    world.tiles[sy][sx].hasSubwayStation = true;
    world.applyToolToTiles('smite_clear', [{ x: sx, y: sy }]);
    expect(world.tiles[sy][sx].structure).toBe('none');
  });
  it('preview counts what apply will clear (deck-only / tunnel-only / zone-only / subway-tunnel-only tiles)', () => {
    const { world, sx, sy } = setup();
    const t = world.tiles[sy + 2][sx + 6];
    t.elevatedDeck = { kind: 'highway', roadDir: 2, partnerOffset: { x: 0, y: 1 } };
    const prev = world.previewToolDetails('smite_clear', [{ x: t.x, y: t.y }]);
    const applied = world.applyToolToTiles('smite_clear', [{ x: t.x, y: t.y }]);
    expect(applied.appliedCount).toBe(1);
    expect(prev.validTiles).toBe(1); // preview says 0 / "Nothing to clear"
  });
  it('preview does not promise to clear a breached empty tile that apply ignores', () => {
    const { world, sx, sy } = setup();
    const t = world.tiles[sy + 2][sx + 6];
    t.breached = true;
    const prev = world.previewToolDetails('smite_clear', [{ x: t.x, y: t.y }]);
    const applied = world.applyToolToTiles('smite_clear', [{ x: t.x, y: t.y }]);
    expect(prev.validTiles).toBe(applied.appliedCount); // 1 vs 0
  });
  it('clearing one lane of a 2-wide elevated highway does not leave an orphan partner lane', () => {
    const { world, sx, sy } = setup();
    const y = sy + 2;
    for (let i = 0; i < 4; i++) stampElevatedHighwayPair(world.tiles, sx + i, y, 2 as never, world.getChosenCiv().id);
    world.applyToolToTiles('smite_clear', [{ x: sx, y }]);
    expect(world.tiles[y + 1][sx].elevatedDeck).toBeUndefined();
  });
  it('undo restores a demolished bridge tile, redo removes it again', () => {
    const { world, sx, sy } = setup();
    world.applyToolToTiles('smite_clear', [{ x: sx + 3, y: sy }]);
    expect(world.undo().restored).toBe(true);
    expect(world.tiles[sy][sx + 3].structure).toBe('bridge');
    expect(world.redo().restored).toBe(true);
    expect(world.tiles[sy][sx + 3].structure).toBe('none');
  });
  it('with Auto-Build on (default) a demolished short bridge stays demolished', () => {
    const { world, civ, sx, sy } = setup(true, [2, 3]);
    const hall = world.tiles[sy + 1][sx];
    hall.structure = 'town_hall';
    hall.ownerCivId = civ.id;
    hall.buildProgress = 100;
    hall.hp = hall.maxHp = 100;
    for (let i = 0; i < 3; i++) world.stepWorldTick();
    world.applyToolToTiles('smite_clear', [{ x: sx + 2, y: sy }, { x: sx + 3, y: sy }]);
    for (let i = 0; i < 20; i++) world.stepWorldTick();
    expect(world.tiles[sy][sx + 2].structure).toBe('none');
  }, 120000);
});

describe('smite_clear ownership, cost and the AI stamp', () => {
  it('does not demolish a structure owned by another civ', () => {
    const { world, sx, sy } = setup();
    const other = world.civs.find((c) => c.id !== world.getChosenCiv().id)!;
    const t = world.tiles[sy + 2][sx + 6];
    t.structure = 'house';
    t.ownerCivId = other.id;
    const prev = world.previewToolDetails('smite_clear', [{ x: t.x, y: t.y }]);
    expect(prev.validTiles).toBe(0);
    const res = world.applyToolToTiles('smite_clear', [{ x: t.x, y: t.y }]);
    expect(res.appliedCount).toBe(0);
    expect(t.structure).toBe('house');
  });
  it('preview is free, matching apply (no Faith spent)', () => {
    const { world, sx, sy } = setup();
    world.infiniteMana = false;
    const prev = world.previewToolDetails('smite_clear', [{ x: sx, y: sy }]);
    expect(prev.totalFaith).toBe(0);
    expect(prev.label).toContain('Free');
    const before = world.faith;
    const res = world.applyToolToTiles('smite_clear', [{ x: sx, y: sy }]);
    expect(res.faithSpent).toBe(0);
    expect(world.faith).toBe(before);
  });
  it('the player-cleared stamp is short-lived, so the AI may re-link the span later', () => {
    const { world, sx, sy } = setup();
    world.applyToolToTiles('smite_clear', [{ x: sx + 3, y: sy }]);
    const until = world.playerClearedUntil.get(sy * MAP_SIZE + sx + 3);
    expect(until).toBeGreaterThan(world.totalTicks);
    expect(until! - world.totalTicks).toBeLessThanOrEqual(600);
  });
});
