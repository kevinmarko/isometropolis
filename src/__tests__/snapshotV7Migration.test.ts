import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';

describe('Milestone 4 — Snapshot v6 SchemaRevision 7 & Backward Migration', () => {
  it('emits version 6 + schemaRevision 7 and preserves M3/M4 tiles and custom TransitLines across serialize/deserialize', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    const civ = world.getChosenCiv();
    civ.era = 4;

    for (let y = 24; y <= 28; y++) {
      for (let x = 24; x <= 32; x++) {
        const t = world.tiles[y][x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.structure = 'none';
        t.ownerCivId = civ.id;
      }
    }

    world.setBridgeKind('steel_truss');
    world.tiles[25][25].terrain = 'water';
    world.tiles[25][25].elevation = 0;
    world.tiles[25][25].structure = 'bridge';
    world.tiles[25][25].bridgeKind = 'steel_truss';
    world.tiles[25][25].roadStyle = 'bus_tram';

    world.applyToolToTiles('civ_toll_booth', [{ x: 26, y: 26 }]);
    world.setTollFee(26, 26, 4);
    world.tiles[26][27].structure = 'road';
    world.tiles[26][27].buildProgress = 100;
    world.tiles[26][27].manualStopKind = 'tram';
    world.tiles[26][27].roadDir = 2;
    world.tiles[26][27].diagEdges = 5;
    world.tiles[26][27].roadCondition = 54;
    world.tiles[26][27].elevatedDeck = { kind: 'highway', roadDir: 2, partnerOffset: { x: 0, y: 1 } };

    const line = world.createTransitLine({
      civId: civ.id,
      mode: 'bus',
      from: { x: 26, y: 26 },
      to: { x: 26, y: 27 },
      name: 'Brass Express',
      fleetSize: 3,
      fareTier: 'premium',
      stops: [{ x: 26, y: 27 }],
    });
    expect(line).not.toBeNull();

    const snap = world.toSnapshot();
    expect(snap.version).toBe(6);
    expect(snap.schemaRevision).toBe(7);

    const restored = WorldState.deserialize(JSON.stringify(snap));
    expect(restored.activeBridgeKind).toBe('steel_truss');
    expect(restored.tiles[25][25].bridgeKind).toBe('steel_truss');
    expect(restored.tiles[26][26].tollFee).toBe(4);
    expect(restored.tiles[26][27].manualStopKind).toBe('tram');
    expect(restored.tiles[26][27].roadDir).toBe(2);
    expect(restored.tiles[26][27].diagEdges).toBe(5);
    expect(restored.tiles[26][27].elevatedDeck?.kind).toBe('highway');

    const restoredLine = restored.transitLines.find((l) => l.name === 'Brass Express');
    expect(restoredLine).toBeDefined();
    expect(restoredLine?.customEdited).toBe(true);
    expect(restoredLine?.fleetSize).toBe(3);
    expect(restoredLine?.fareTier).toBe('premium');
  });

  it('migrates legacy v6 snapshots without schemaRevision, bridgeKind, or tunnelTube cleanly', () => {
    const world = new WorldState();
    const legacy = world.toSnapshot();
    delete legacy.schemaRevision;
    delete legacy.activeBridgeKind;
    // Simulate legacy styled bridge & isTunnel without new M3 fields
    const bx = 30;
    const by = 30;
    legacy.tiles[by][bx] = {
      ...legacy.tiles[by][bx],
      terrain: 'water',
      elevation: 0,
      structure: 'bridge',
      roadStyle: 'cobble',
      bridgeKind: undefined,
      roadCondition: undefined,
    };
    legacy.tiles[by][bx + 1] = {
      ...legacy.tiles[by][bx + 1],
      terrain: 'hill',
      elevation: 2,
      structure: 'road',
      isTunnel: true,
      tunnelTube: undefined,
    };

    const migrated = WorldState.deserialize(JSON.stringify(legacy));
    expect(migrated.tiles[by][bx].bridgeKind).toBe('stone_arch');
    expect(migrated.tiles[by][bx + 1].tunnelTube?.kind).toBe('road');
    expect(migrated.tiles[by][bx].roadCondition ?? 100).toBe(100);
  });
});
