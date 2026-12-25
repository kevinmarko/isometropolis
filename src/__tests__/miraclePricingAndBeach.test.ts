import { describe, expect, it } from 'vitest';
import { TOOL_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { miracleFaithCost } from '../sim/pantheon.ts';
import { isShoreSand } from '../sim/waterfront.ts';
import type { DeityAspectId, ToolId } from '../types.ts';

const DISCOUNTED: [DeityAspectId, ToolId][] = [
  ['sun_architect', 'sun_inspire'],
  ['ocean_sovereign', 'spawn_kraken'],
  ['forge_titan', 'summon_avatar'],
  ['verdant_shepherd', 'spark_settlers'],
];

function miracleWorld(aspect: DeityAspectId, tier: number): WorldState {
  const w = new WorldState();
  w.infiniteMana = false;
  w.faith = 5000;
  const civ = w.getChosenCiv();
  civ.deityAspect = aspect;
  civ.deityPerkTier = tier;
  // A flat dry patch so every cast has somewhere legal to land
  for (let y = 15; y <= 45; y++) {
    for (let x = 15; x <= 45; x++) {
      const t = w.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.structure = 'none';
    }
  }
  return w;
}

describe('miracle prices', () => {
  it('the hover price is the price charged', () => {
    for (const [aspect, tool] of DISCOUNTED) {
      const w = miracleWorld(aspect, 1);
      const hover = w.previewToolDetails(tool, [{ x: 30, y: 30 }]);
      const cast = w.applyToolToTiles(tool, [{ x: 30, y: 30 }]);
      expect(cast.appliedCount, `${tool} casts`).toBe(1);
      expect(cast.faithSpent, `${tool} is discounted`).toBeLessThan(TOOL_DEFS[tool].faithCost);
      expect(hover.totalFaith, `${tool} hover total`).toBe(cast.faithSpent);
      expect(hover.label, `${tool} hover label`).toBe(`${cast.faithSpent} ⚡`);
    }
  });

  it('miracleFaithCost leaves undiscounted and free tools alone', () => {
    const civ = { deityAspect: 'sun_architect' as const, deityPerkTier: 2 };
    expect(miracleFaithCost(civ, 'volcano')).toBe(TOOL_DEFS.volcano.faithCost);
    expect(miracleFaithCost(civ, 'sun_inspire')).toBe(Math.round(TOOL_DEFS.sun_inspire.faithCost * 0.8));
    expect(miracleFaithCost(civ, 'inspect')).toBe(0);
  });
});

describe('Verdant rain and beaches', () => {
  function shoreWorld(): WorldState {
    const w = miracleWorld('verdant_shepherd', 2);
    for (let y = 15; y <= 45; y++) {
      const t = w.tiles[y][26];
      t.elevation = 0;
      t.terrain = 'water';
    }
    return w;
  }

  it('Verdant rain leaves a painted beach as sand', () => {
    const w = shoreWorld();
    const shore = w.tiles[30][28];
    const inland = w.tiles[30][33];
    const scorched = w.tiles[31][28];
    shore.terrain = 'sand';
    inland.terrain = 'sand';
    scorched.terrain = 'scorched';

    const cast = w.applyToolToTiles('rain_cloud', [{ x: 30, y: 30 }]);
    expect(cast.appliedCount).toBe(1);
    expect(shore.terrain).toBe('sand');
    expect(inland.terrain).toBe('grass');
    expect(scorched.terrain).toBe('grass');
  });

  it('a wide beach is shore all the way back, and a patch cut off from the water is not', () => {
    const w = shoreWorld();
    // A beach 14 tiles deep, as natural coasts often are, and a patch with grass all round it
    for (let x = 27; x <= 40; x++) w.tiles[30][x].terrain = 'sand';
    w.tiles[36][36].terrain = 'sand';
    expect(isShoreSand(w.tiles, 27, 30)).toBe(true);
    expect(isShoreSand(w.tiles, 40, 30)).toBe(true);
    expect(isShoreSand(w.tiles, 36, 36)).toBe(false);
    expect(isShoreSand(w.tiles, 28, 31)).toBe(false); // grass, not sand

    expect(w.applyToolToTiles('rain_cloud', [{ x: 38, y: 30 }]).appliedCount).toBe(1);
    expect(w.tiles[30][38].terrain).toBe('sand');
  });
});
