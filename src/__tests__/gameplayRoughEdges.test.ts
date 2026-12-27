import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { canCarryDeck, canStampElevatedDeckTile, findInterchangeSite } from '../sim/highwayBuild.ts';
import { isFishShoal } from '../sim/fishing.ts';
import { waterfrontPlacementVeto, paintBeach } from '../sim/waterfront.ts';
import {
  SKYBRIDGE_COST_PER_TILE,
  hasSkybridgeAt,
  linkSkybridge,
  skybridgeLinks,
} from '../sim/cleanTech/skybridge.ts';
import { countWildlifeUnits, stepHerds, WILDLIFE_CEILING } from '../sim/hunting.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { MAP_SIZE } from '../types.ts';

function prepFlatArena(w: WorldState, x0 = 30, y0 = 30, size = 24): void {
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.gold = 50_000;
  civ.population = 4000;
  w.infiniteMana = false;
  for (const c of w.civs) c.autoBuild = false;
  for (let y = y0; y < y0 + size; y++) {
    for (let x = x0; x < x0 + size; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.hp = 100;
      t.maxHp = 100;
      t.powered = true;
      t.watered = true;
      t.hasWaterfall = undefined;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      t.skybridgeTo = undefined;
    }
  }
}

describe('Phase 1 logged gameplay rough edges', () => {
  it('blocks elevated highway decks, ramps, and interchanges on waterfall tiles', () => {
    const w = new WorldState();
    prepFlatArena(w);
    const civ = w.getChosenCiv();
    const t = w.tiles[35][35];
    t.hasWaterfall = true;
    expect(canStampElevatedDeckTile(t, civ.id)).toBe(false);
    expect(canCarryDeck(t, civ.id)).toBe(false);

    // Interchange site search ignores waterfall tile inside 4x4 footprint
    for (let dx = -2; dx <= 3; dx++) {
      const fl = w.tiles[40][40 + dx];
      fl.structure = 'road';
      fl.roadStyle = 'street';
    }
    for (let dy = -2; dy <= 3; dy++) {
      w.tiles[40 + dy][40].elevatedDeck = { kind: 'highway', roadDir: 0 };
      w.tiles[40 + dy][41].elevatedDeck = { kind: 'highway', roadDir: 0 };
    }
    w.tiles[40][40].hasWaterfall = true;
    expect(findInterchangeSite(w.tiles, civ.id)).toBeNull();
  });

  it('refuses piers over fish shoals and protects shoals during paintBeach and multi-tile placement', () => {
    const w = new WorldState();
    prepFlatArena(w, 20, 20, 12);
    const civ = w.getChosenCiv();
    const shore = w.tiles[24][24];
    shore.structure = 'road';
    shore.roadStyle = 'street';
    const land = w.tiles[24][25];
    const sea = w.tiles[24][26];
    sea.terrain = 'water';
    sea.elevation = 0;
    sea.resourceNode = 'fish';
    sea.resourceAmount = 50;
    expect(isFishShoal(sea)).toBe(true);

    // Pier overlapping fish shoal is vetoed with plain-language message
    const veto = waterfrontPlacementVeto('arcade_pier', 25, 24, w.tiles, 2, 1);
    expect(veto).toMatch(/fish shoal/i);

    // Paint beach refuses to overwrite shoal tile
    paintBeach(w.tiles, { x: 26, y: 24 }, 2, 1, 20, civ.id);
    expect(isFishShoal(sea)).toBe(true);
    expect(land.elevation).toBe(1);
  });

  it('removes skybridges on 1st-click demolish, frees tower slots, and refunds 50% gold', () => {
    const w = new WorldState();
    prepFlatArena(w, 30, 30, 16);
    const civ = w.getChosenCiv();
    const a = w.tiles[35][34];
    const b = w.tiles[35][37];
    a.structure = 'office_tower';
    b.structure = 'office_tower';
    a.structureEra = 3;
    b.structureEra = 3;
    a.level = 3;
    b.level = 3;
    w.tiles[35][35].structure = 'road';
    w.tiles[35][35].roadStyle = 'street';
    w.tiles[35][36].structure = 'road';
    w.tiles[35][36].roadStyle = 'street';

    const beforeGold = civ.gold;
    expect(linkSkybridge(w, civ, { x: 34, y: 35 }, { x: 37, y: 35 })).toBe(true);
    const cost = 2 * SKYBRIDGE_COST_PER_TILE;
    expect(civ.gold).toBe(beforeGold - cost);
    expect(skybridgeLinks(w)).toHaveLength(1);
    expect(hasSkybridgeAt(w, 35, 35)).toBe(true);

    // 1st click on a street tile under the bridge removes only the skybridge, refunds 50%, leaves road + towers
    const res = w.applyToolToTiles('smite_clear', [{ x: 35, y: 35 }]);
    expect(res.appliedCount).toBe(1);
    expect(skybridgeLinks(w)).toHaveLength(0);
    expect(w.tiles[35][35].structure).toBe('road');
    expect(w.tiles[35][34].structure).toBe('office_tower');
    expect(w.tiles[35][34].skybridgeTo).toBeUndefined();
    expect(civ.gold).toBe(beforeGold - cost + Math.floor(cost * 0.5));

    // Re-linking works right away now that both slots are free (restore mock power after evaluateCitySystems)
    a.powered = true;
    b.powered = true;
    a.missingUtility = 'none';
    b.missingUtility = 'none';
    expect(linkSkybridge(w, civ, { x: 34, y: 35 }, { x: 37, y: 35 })).toBe(true);
    expect(skybridgeLinks(w)).toHaveLength(1);
  });

  it('surfaces eco-arcology era, ownership, and population refusals in preview and apply', () => {
    const w = new WorldState();
    prepFlatArena(w, 30, 30, 12);
    const civ = w.getChosenCiv();
    const rival = w.civs.find((c) => c.id !== civ.id);

    // Era gate in preview takes precedence over pop/site errors
    civ.era = 1;
    civ.population = 1000;
    const eraPreview = w.previewToolDetails('civ_eco_arcology', [{ x: 32, y: 32 }]);
    expect(eraPreview.label).toMatch(/Requires Age/i);

    // Ownership gate surfaces when hovering/applying on rival territory
    civ.era = 3;
    civ.population = 4000;
    if (rival) {
      rival.population = 5000;
      for (let dy = 0; dy < 4; dy++) {
        for (let dx = 0; dx < 4; dx++) {
          w.tiles[32 + dy][32 + dx].ownerCivId = rival.id;
        }
      }
      const ownPreview = w.previewToolDetails('civ_eco_arcology', [{ x: 32, y: 32 }]);
      expect(ownPreview.label).toMatch(/your own city territory/i);
    }

    // Population gate surfaces via applyToolToTiles
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        w.tiles[32 + dy][32 + dx].ownerCivId = civ.id;
      }
    }
    civ.population = 400;
    const popPreview = w.previewToolDetails('civ_eco_arcology', [{ x: 32, y: 32 }]);
    expect(popPreview.label).toMatch(/2,500/);
    const applyRes = w.applyToolToTiles('civ_eco_arcology', [{ x: 32, y: 32 }]);
    expect(applyRes.appliedCount).toBe(0);
    expect(applyRes.reason).toMatch(/2,500/);
  });

  it('decouples hunting-lodge wildlife herd growth from non-wildlife unit count', () => {
    const w = new WorldState();
    prepFlatArena(w, 20, 20, 30);
    const civ = w.getChosenCiv();
    const lodge = w.tiles[35][35];
    lodge.structure = 'hunting_lodge';
    lodge.buildProgress = 100;
    lodge.hp = STRUCTURE_DEFS.hunting_lodge.maxHp;
    lodge.maxHp = STRUCTURE_DEFS.hunting_lodge.maxHp;

    // Fill unit list with 620 non-wildlife units (above legacy HERD_UNIT_LIMIT = 600)
    for (let i = 0; i < 620; i++) {
      w.spawnUnit({
        role: 'villager',
        civId: civ.id,
        x: 35.5,
        y: 35.5,
        tx: 35.5,
        ty: 35.5,
        state: 'idle',
        homeX: 35,
        homeY: 35,
        carryType: 'none',
        carryAmount: 0,
        hp: 20,
        maxHp: 20,
        attack: 0,
        cooldown: 0,
        era: 1,
        animPhase: 0,
        stateTimer: 1,
      });
    }
    // Remove pre-existing ambient wildlife so we cleanly observe a lodge spawn
    w.units = w.units.filter((u) => u.role !== 'wildlife');
    expect(w.units.length).toBeGreaterThanOrEqual(620);
    expect(countWildlifeUnits(w)).toBe(0);
    expect(countWildlifeUnits(w)).toBeLessThan(WILDLIFE_CEILING);

    // Align totalTicks with the lodge's due beat
    for (let dt = 0; dt < 40; dt++) {
      w.totalTicks = dt;
      stepHerds(w, civ, [lodge]);
      if (countWildlifeUnits(w) > 0) break;
    }
    expect(countWildlifeUnits(w)).toBeGreaterThan(0);
    // Keep sanity check on MAP_SIZE usage
    expect(MAP_SIZE).toBeGreaterThan(0);
  });
});
