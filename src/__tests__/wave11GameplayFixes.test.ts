import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { canCarryDeck } from '../sim/highwayBuild.ts';
import { siteSharedScore } from '../sim/ai/siteScoring.ts';
import { canPlaceDecreeAtInWorld, type PlacementValidationHost } from '../sim/world/placementValidation.ts';
import { SKYBRIDGE_COST_PER_TILE, linkSkybridge, removeSkybridgesAt } from '../sim/cleanTech/skybridge.ts';

describe('Wave 11 gameplay rough-edge fixes', () => {
  it('refuses elevated highway decks and highway ramps on waterfall tiles', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    w.infiniteMana = true;
    const t = w.tiles[50][50];
    t.elevation = 1;
    t.terrain = 'grass';
    t.structure = 'none';
    t.zone = 'none';
    t.ownerCivId = civ.id;
    t.hasWaterfall = true;

    expect(canCarryDeck(t, civ.id)).toBe(false);
    expect(canPlaceDecreeAtInWorld(w as unknown as PlacementValidationHost, t, 'highway_ramp')).toBe(false);

    t.hasWaterfall = false;
    expect(canCarryDeck(t, civ.id)).toBe(true);
    expect(canPlaceDecreeAtInWorld(w as unknown as PlacementValidationHost, t, 'highway_ramp')).toBe(true);
  });

  it('prevents rival AI dock, cruise terminal, and seaport sites from overwriting fish shoals', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    const t = w.tiles[60][60];
    t.elevation = 1;
    t.terrain = 'sand';
    t.structure = 'none';
    t.zone = 'none';
    t.ownerCivId = civ.id;
    t.resourceNode = 'fish';
    w.tiles[60][61].elevation = 0;
    w.tiles[60][61].terrain = 'water';

    const anchors = [{ x: 58, y: 60 }];
    expect(siteSharedScore(w, civ, 'dock', 60, 60, anchors, false, 1)).toBe(-Infinity);
    expect(siteSharedScore(w, civ, 'cruise_terminal', 60, 60, anchors, false, 1)).toBe(-Infinity);
    expect(siteSharedScore(w, civ, 'cargo_seaport', 60, 60, anchors, false, 1)).toBe(-Infinity);
  });

  it('refunds 50% skybridge salvage only on explicit player demolish (not disaster/abandonment)', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.gold = 2000;
    for (let x = 40; x <= 46; x++) {
      const t = w.tiles[40][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.ownerCivId = civ.id;
      t.powered = true;
      t.buildProgress = 100;
      t.vacantSince = undefined;
      t.missingUtility = 'none';
      if (x === 40 || x === 45) {
        t.structure = 'apartment';
        t.zone = 'residential';
        t.level = 3;
        t.multiTileSize = { w: 1, h: 1 };
        t.multiTileOrigin = null;
      } else if (x > 40 && x < 45) {
        t.structure = 'road';
        t.roadStyle = 'street';
      }
    }
    expect(linkSkybridge(w, civ, { x: 40, y: 40 }, { x: 45, y: 40 })).toBe(true);
    const afterBuild = civ.gold;
    expect(afterBuild).toBe(2000 - 4 * SKYBRIDGE_COST_PER_TILE);

    // Without salvageRefund (disaster / combat), no gold refunded
    expect(removeSkybridgesAt(w, 40, 40)).toBe(0);
    expect(civ.gold).toBe(afterBuild);

    // Re-link and demolish via player destroyStructureAt(..., { refundSkybridges: true })
    expect(linkSkybridge(w, civ, { x: 40, y: 40 }, { x: 45, y: 40 })).toBe(true);
    const afterRebuild = civ.gold;
    w.destroyStructureAt(40, 40, false, { preserveCanal: true, refundSkybridges: true });
    expect(civ.gold).toBe(afterRebuild + Math.round(4 * SKYBRIDGE_COST_PER_TILE * 0.5));
  });
});
