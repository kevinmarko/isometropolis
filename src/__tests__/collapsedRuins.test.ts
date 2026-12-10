import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { isCollapsedRuin, ruinsLabel } from '../sim/constants.ts';

function world(): WorldState {
  const w = new WorldState();
  const t = w.tiles[60][60];
  t.elevation = 1;
  t.structure = 'market';
  return w;
}

describe('collapsed ruins', () => {
  it('destroyStructureAt(leaveRuins) marks the ruins as collapsed', () => {
    const w = world();
    w.destroyStructureAt(60, 60, true);
    const t = w.tiles[60][60];
    expect(t.structure).toBe('ruins');
    expect(t.ruinKind).toBe('collapsed');
    expect(isCollapsedRuin(t)).toBe(true);
    expect(ruinsLabel(t)).toBe('Collapsed Building');
  });

  it('world-gen style ruins stay ancient', () => {
    const t = world().tiles[60][60];
    t.structure = 'ruins';
    expect(isCollapsedRuin(t)).toBe(false);
    expect(ruinsLabel(t)).toBe('Ancient Ruins');
  });

  it('survives save and load', () => {
    const w = world();
    w.destroyStructureAt(60, 60, true);
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[60][60].structure).toBe('ruins');
    expect(loaded.tiles[60][60].ruinKind).toBe('collapsed');
  });

  it('is cleared when the rubble is bulldozed', () => {
    const w = world();
    w.destroyStructureAt(60, 60, true);
    w.destroyStructureAt(60, 60, false);
    const t = w.tiles[60][60];
    expect(t.structure).toBe('none');
    expect(t.ruinKind).toBeUndefined();
  });

  it('is not reported once the lot holds a building again', () => {
    const w = world();
    w.destroyStructureAt(60, 60, true);
    w.tiles[60][60].structure = 'market';
    expect(isCollapsedRuin(w.tiles[60][60])).toBe(false);
  });
});
