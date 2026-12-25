import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import type { Coord, ToolId } from '../types.ts';

/** The words shown under the cursor while dragging a 2×2 lot of `tool` onto flat, open ground. */
function placementLabel(tool: ToolId): string {
  const w = new WorldState();
  w.infiniteMana = true;
  const civ = w.getChosenCiv();
  civ.era = 3;
  const lot: Coord[] = [];
  for (let y = 26; y <= 36; y++) {
    for (let x = 26; x <= 36; x++) {
      const t = w.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = 'none';
      t.ownerCivId = civ.id;
    }
  }
  for (let y = 30; y <= 31; y++) for (let x = 30; x <= 31; x++) lot.push({ x, y });
  return w.previewToolDetails(tool, lot).label;
}

describe('placement labels', () => {
  it('cemetery placement label has no radius', () => {
    expect(placementLabel('civ_cemetery')).toContain('Cemetery');
    expect(placementLabel('civ_cemetery')).not.toMatch(/ · r\d/);
    expect(placementLabel('civ_crematorium')).not.toMatch(/ · r\d/);
    // Services that really reach a radius still say so
    expect(placementLabel('civ_fire')).toMatch(/ · r\d/);
  });
});
