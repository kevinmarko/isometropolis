import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';

describe('Transit & Engineering Save / Snapshot Round-Trip & Legacy Compatibility', () => {
  it('round-trips aerialLines, sunkenHighway, parkCapStyle, hasBikeLane, boreKind, hsr decks, and all 4 structures', () => {
    const w = new WorldState();
    w.infiniteMana = true;
    for (const c of w.civs) c.autoBuild = false;
    const civ = w.getChosenCiv();
    civ.era = 3;

    for (let y = 10; y < 30; y++) {
      for (let x = 10; x < 30; x++) {
        const t = w.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.structure = 'none';
        t.zone = 'none';
        t.ownerCivId = civ.id;
        t.buildProgress = 100;
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.powered = true;
        t.watered = true;
      }
    }

    // Underwater road tunnel
    w.tiles[12][12].terrain = 'water';
    w.tiles[12][12].elevation = 0;
    const rt = w.computeDragTiles('civ_road_tunnel', { x: 10, y: 12 }, { x: 14, y: 12 });
    w.applyToolToTiles('civ_road_tunnel', rt);

    // Sunken highway + Big Dig Park Cap
    w.tiles[14][12].structure = 'road';
    w.tiles[14][12].roadStyle = 'highway';
    w.setParkCapStyle('plaza_garden');
    w.applyToolToTiles('civ_park_cap', [{ x: 12, y: 14 }]);

    // Protected Bike Lane + Bike-Share Dock
    w.tiles[15][12].structure = 'road';
    w.tiles[15][12].roadStyle = 'street';
    w.applyToolToTiles('civ_bike_lane', [{ x: 12, y: 15 }]);
    w.applyToolToTiles('civ_bike_share', [{ x: 13, y: 15 }]);

    // Grand Central Hall 3x3 + HSR viaduct
    w.applyToolToTiles('civ_grand_central_3x3', [{ x: 16, y: 16 }]);
    const hsr = w.computeDragTiles('civ_hsr', { x: 19, y: 16 }, { x: 24, y: 16 });
    w.applyToolToTiles('civ_hsr', hsr);

    // Aerial Gondola line
    w.applyToolToTiles('civ_gondola_line', [
      { x: 12, y: 20 },
      { x: 18, y: 20 },
    ]);

    const raw = w.serialize();
    const restored = WorldState.deserialize(raw);

    expect(restored.tiles[12][12].tunnelTube?.boreKind).toBe('underwater');
    expect(restored.tiles[14][12].sunkenHighway).toBe(true);
    expect(restored.tiles[14][12].parkCapStyle).toBe('plaza_garden');
    expect(restored.tiles[15][12].hasBikeLane).toBe(true);
    expect(restored.tiles[15][12].roadStyle).toBe('street');
    expect(restored.tiles[15][13].structure).toBe('bike_share_dock');
    expect(restored.tiles[16][16].structure).toBe('grand_central_hall');
    expect(restored.tiles[16][16].multiTileSize).toEqual({ w: 3, h: 3 });
    expect(restored.tiles[16][20].elevatedDeck?.kind).toBe('hsr');
    expect(restored.aerialLines).toHaveLength(1);
    expect(restored.aerialLines[0].kind).toBe('gondola');
    expect(restored.tiles[20][12].structure).toBe('gondola_station');

    // Snapshot restore round-trip too
    const snap = restored.toSnapshot();
    const restored2 = new WorldState();
    restored2.restoreFromSnapshot(snap, true);
    expect(restored2.aerialLines).toHaveLength(1);
    expect(restored2.tiles[14][12].parkCapStyle).toBe('plaza_garden');
  });
});
