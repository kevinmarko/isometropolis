/**
 * Transit round-2 fixes (sim side): tool placement applies el-rail ramps in the same evaluation (also in owned
 * territory), and transitLinesVersion tracks line create / edit / delete.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { recalculateTerritories } from '../sim/civAi.ts';
import { isElRailRamp } from '../sim/elRailRamps.ts';
import { resetTile } from './helpers/render3dProbe.ts';

const Y = 50;

function flatWorld(): WorldState {
  const w = new WorldState();
  for (const row of w.tiles) for (const t of row) resetTile(t);
  w.districts = [];
  w.units = [];
  w.transitLines = [];
  w.infiniteMana = true;
  w.markAllRenderDirty();
  return w;
}

describe('rail tool ramps (review r2 #1)', () => {
  it('track laid into a viaduct end gets its ramp in the same evaluation, inside owned territory, while paused', () => {
    const w = flatWorld();
    // Town halls own the whole area, so recalculateTerritories claims nothing new and marks nothing (the accident that
    // used to open the ramp gate for tools on unclaimed land)
    for (const [hx, hy] of [[34, Y - 5], [46, Y - 5], [34, Y + 5], [46, Y + 5]]) {
      const hall = w.tiles[hy][hx];
      hall.structure = 'town_hall';
      hall.ownerCivId = w.chosenCivId;
      hall.hp = hall.maxHp = 500;
    }
    recalculateTerritories(w);
    for (let x = 30; x <= 39; x++) {
      w.tiles[Y][x].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
      w.tiles[Y][x].structure = 'rail_track';
    }
    w.markAllRenderDirty();
    // Settle: the first evaluations mark tiles themselves; run until the ramp gate is closed (version stable)
    for (let i = 0; i < 3; i++) evaluateCitySystems(w, { reuseBorders: true });
    const coords = [];
    for (let x = 40; x <= 46; x++) coords.push({ x, y: Y });
    const res = w.applyToolToTiles('civ_rail', coords);
    expect(res.appliedCount).toBeGreaterThan(0);
    // No further evaluation (paused): the join must already be ramped, not a direct cliff
    const row = [37, 38, 39, 40, 41, 42, 43, 44].map((x) => (isElRailRamp(w.tiles[Y][x]) ? 'R' : w.tiles[Y][x].elevatedDeck ? 'D' : 'G')).join('');
    expect(row).toContain('R');
  });
});

describe('transitLinesVersion (review r2 #3 producer)', () => {
  it('bumps on create, update, schedule cycle and delete, and is stable when nothing changes', () => {
    const w = flatWorld();
    for (let x = 20; x <= 30; x++) w.tiles[Y][x].structure = 'road';
    w.markAllRenderDirty();
    expect(w.transitLinesVersion).toBe(0);
    const line = w.createTransitLine({ mode: 'bus', from: { x: 20, y: Y }, to: { x: 30, y: Y } })!;
    const v1 = w.transitLinesVersion;
    expect(v1).toBeGreaterThan(0);
    w.updateTransitLine(line.id, { color: '#00ff00' });
    const v2 = w.transitLinesVersion;
    expect(v2).toBeGreaterThan(v1);
    w.cycleTransitLineSchedule(line.id);
    const v3 = w.transitLinesVersion;
    expect(v3).toBeGreaterThan(v2);
    evaluateCitySystems(w, { reuseBorders: true });
    expect(w.transitLinesVersion).toBe(v3);
    expect(w.deleteTransitLine(line.id)).toBe(true);
    expect(w.transitLinesVersion).toBeGreaterThan(v3);
  });
});
