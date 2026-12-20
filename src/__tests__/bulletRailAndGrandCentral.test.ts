import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { scanBorderConnections } from '../sim/regional.ts';
import { getSmartCategoryForTool } from '../sim/smartTools.ts';
import { MAP_SIZE } from '../types.ts';

function setupBulletRailWorld(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;

  for (let y = 0; y < 30; y++) {
    for (let x = 0; x < 30; x++) {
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
      t.powered = true;
      t.watered = true;
      t.elevatedDeck = undefined;
      t.hasSubwayStation = undefined;
      t.subwayTunnel = undefined;
    }
  }
  return w;
}

describe('Transit & Engineering Pillar 3 — Bullet Rail (Shinkansen/TGV) & Grand Central Halls', () => {
  it('exposes TWO separate Grand Central Hall toolbar tools (3x3 & 4x4) in transit engineering', () => {
    expect(getSmartCategoryForTool('civ_grand_central_3x3')).toBe('transit');
    expect(getSmartCategoryForTool('civ_grand_central_4x4')).toBe('transit');
    expect(getSmartCategoryForTool('civ_hsr')).toBe('transit');
  });

  it('places 3x3 and 4x4 Grand Central Halls with auto-subway and connects map-edge HSR lines', () => {
    const w = setupBulletRailWorld();
    const civ = w.getChosenCiv();

    // Place 3x3 Grand Central Hall at (6, 6)
    const gc3 = w.applyToolToTiles('civ_grand_central_3x3', [{ x: 6, y: 6 }]);
    expect(gc3.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[6][6].structure).toBe('grand_central_hall');
    expect(w.tiles[6][6].multiTileSize).toEqual({ w: 3, h: 3 });
    expect(w.tiles[6][6].hasSubwayStation).toBe(true);

    // Place 4x4 Grand Central Hall at (16, 16)
    const gc4 = w.applyToolToTiles('civ_grand_central_4x4', [{ x: 16, y: 16 }]);
    expect(gc4.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[16][16].structure).toBe('grand_central_hall');
    expect(w.tiles[16][16].multiTileSize).toEqual({ w: 4, h: 4 });
    expect(w.tiles[16][16].hasSubwayStation).toBe(true);

    // Build HSR viaduct from 3x3 Hall west edge to map border (x=0, y=6) AND east toward 4x4 Hall
    const hsrToBorder = w.computeDragTiles('civ_hsr', { x: 5, y: 6 }, { x: 0, y: 6 });
    const hsrRes1 = w.applyToolToTiles('civ_hsr', hsrToBorder);
    expect(hsrRes1.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[6][0].elevatedDeck?.kind).toBe('hsr');

    // Connect Hall 3x3 -> Hall 4x4 via HSR viaduct (east to x=16, then south to y=15)
    const segA = w.computeDragTiles('civ_hsr', { x: 9, y: 7 }, { x: 16, y: 7 });
    const segB = w.computeDragTiles('civ_hsr', { x: 16, y: 7 }, { x: 16, y: 15 });
    w.applyToolToTiles('civ_hsr', segA);
    w.applyToolToTiles('civ_hsr', segB);

    const borders = scanBorderConnections(w.tiles);
    expect(borders.some((b) => b.civId === civ.id && b.kind === 'hsr' && b.side === 'W')).toBe(true);

    evaluateCitySystems(w);
    const hsrLines = w.transitLines.filter((l) => l.mode === 'hsr');
    expect(hsrLines.length).toBeGreaterThanOrEqual(2);
    expect(civ.hsrBorderLinks).toBeGreaterThanOrEqual(1);
    expect(MAP_SIZE).toBeGreaterThan(0);
  });
});
