/**
 * Player On-Ramps line up with the El-Hwy beside them: a ramp climbs towards the adjacent deck whatever the rotation
 * key says, the second lane gets its twin ramp, and a ramp built before the highway turns to meet it.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';

function arena(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 5;
  for (let y = 30; y < 60; y++) {
    for (let x = 30; x < 60; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
    }
  }
  return w;
}

/** East-west El-Hwy on rows 44 (spine) and 45 (partner), x 40..50. */
function layHighway(w: WorldState): void {
  const plan = w.planCorridor({ tool: 'civ_highway', start: { x: 40, y: 44 }, end: { x: 50, y: 44 } });
  expect(w.applyCorridorPlan(plan, { tool: 'civ_highway' }).appliedCount).toBeGreaterThan(0);
  expect(w.tiles[44][40].elevatedDeck?.kind).toBe('highway');
  expect(w.tiles[45][40].elevatedDeck?.kind).toBe('highway');
}

describe('highway ramp alignment', () => {
  it('a ramp west of the deck climbs east, whatever the rotation', () => {
    const w = arena();
    layHighway(w);
    expect(w.activeDecreeRotation).toBe(0); // north: the old code aimed the ramp at nothing
    expect(w.applyToolToTiles('civ_highway_ramp', [{ x: 39, y: 44 }]).appliedCount).toBeGreaterThan(0);
    const r = w.tiles[44][39];
    expect(r.structure).toBe('highway_ramp');
    expect(r.elevatedDeck?.rampConnectDir).toBe(2);
  }, 60000);

  it('a ramp at the east end climbs west', () => {
    const w = arena();
    layHighway(w);
    w.applyToolToTiles('civ_highway_ramp', [{ x: 51, y: 45 }]);
    expect(w.tiles[45][51].elevatedDeck?.rampConnectDir).toBe(6);
  }, 60000);

  it('the partner lane gets its twin ramp, aimed the same way', () => {
    const w = arena();
    layHighway(w);
    const res = w.applyToolToTiles('civ_highway_ramp', [{ x: 39, y: 44 }]);
    expect(res.appliedCount).toBe(2);
    const twin = w.tiles[45][39];
    expect(twin.structure).toBe('highway_ramp');
    expect(twin.elevatedDeck?.rampConnectDir).toBe(2);
  }, 60000);

  it('a ramp beside the deck mid-span climbs onto its side', () => {
    const w = arena();
    layHighway(w);
    w.applyToolToTiles('civ_highway_ramp', [{ x: 45, y: 43 }]);
    expect(w.tiles[43][45].elevatedDeck?.rampConnectDir).toBe(4);
    // Side-on: no twin
    expect(w.tiles[46][45].structure).toBe('none');
  }, 60000);

  it('a ramp cannot be placed under the deck', () => {
    const w = arena();
    layHighway(w);
    expect(w.applyToolToTiles('civ_highway_ramp', [{ x: 45, y: 44 }]).appliedCount).toBe(0);
    expect(w.tiles[44][45].elevatedDeck?.isRamp).toBeFalsy();
  }, 60000);

  it('a lone ramp follows the rotation, then turns to meet a highway built later', () => {
    const w = arena();
    w.rotateActiveDecree(); // 90°: east
    w.rotateActiveDecree(); // 180°: south
    w.applyToolToTiles('civ_highway_ramp', [{ x: 39, y: 44 }]);
    expect(w.tiles[44][39].elevatedDeck?.rampConnectDir).toBe(4);
    layHighway(w);
    expect(w.tiles[44][39].elevatedDeck?.rampConnectDir).toBe(2);
  }, 60000);

  it('undo of a ramp removes the twin too', () => {
    const w = arena();
    layHighway(w);
    w.applyToolToTiles('civ_highway_ramp', [{ x: 39, y: 44 }]);
    expect(w.undo().restored).toBe(true);
    expect(w.tiles[44][39].structure).toBe('none');
    expect(w.tiles[45][39].structure).toBe('none');
    expect(w.tiles[44][39].elevatedDeck).toBeFalsy();
  }, 60000);
});
