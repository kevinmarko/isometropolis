import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  PACKED_STRUCTURE_MAX_INLINE,
  PACKED_TILE_BYTES,
  decodePackedStructureIdx,
  encodePackedStructureWire,
} from '../sim/world/packedTiles.ts';

describe('Milestone 4 — Snapshot v6 SchemaRevision 7 & Backward Migration', () => {
  it('emits version 6 + schemaRevision 8 and preserves M3/M4 tiles and custom TransitLines across serialize/deserialize', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    const civ = world.getChosenCiv();
    civ.era = 3;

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
    expect(snap.schemaRevision).toBe(8);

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

  it('folds the five ages of pre-revision-8 saves onto the three ages (I→I, II–III→II, IV–V→III)', () => {
    const world = new WorldState();
    const civs = world.civs;
    const snap = world.toSnapshot();
    snap.schemaRevision = 7;
    const legacyEras = [5, 3, 1];
    snap.civs.forEach((c, i) => {
      (c as { era: number }).era = legacyEras[i % legacyEras.length];
    });
    snap.tiles[10][10].structureEra = 4 as never;
    snap.tiles[10][11].structureEra = 2 as never;
    snap.tiles[10][12].structureEra = 1;
    if (snap.units.length > 0) (snap.units[0] as { era: number }).era = 5;

    const restored = WorldState.deserialize(JSON.stringify(snap));
    const want = [3, 2, 1];
    restored.civs.forEach((c, i) => expect(c.era, c.name).toBe(want[i % want.length]));
    expect(restored.tiles[10][10].structureEra).toBe(3);
    expect(restored.tiles[10][11].structureEra).toBe(2);
    expect(restored.tiles[10][12].structureEra).toBe(1);
    if (snap.units.length > 0) expect(restored.units.find((u) => u.id === snap.units[0].id)?.era).toBe(3);
    expect(civs.length).toBe(restored.civs.length);
  });

  it('keeps current-revision ages as they are and clamps out-of-range ones', () => {
    const world = new WorldState();
    world.getChosenCiv().era = 2;
    const snap = world.toSnapshot();
    snap.tiles[5][5].structureEra = 3;
    snap.tiles[5][6].structureEra = 9 as never;
    const restored = WorldState.deserialize(JSON.stringify(snap));
    expect(restored.getChosenCiv().era).toBe(2);
    expect(restored.tiles[5][5].structureEra).toBe(3);
    expect(restored.tiles[5][6].structureEra).toBe(3);
  });

  it('encodes 12-bit PACKED_STRUCTURES indices in 11 bytes without clobbering adjacent fields', () => {
    expect(PACKED_TILE_BYTES).toBe(11);
    expect(PACKED_STRUCTURE_MAX_INLINE).toBe(4094);

    const baseB7 = 0x7f; // all bits 0..6 set
    const baseB8 = 0x3f; // all bits 0..5 set
    const baseB10 = 0x7f; // all bits 0..6 set

    for (const sIdx of [0, 235, 254, 255, 256, 511, 1024, 4093]) {
      const wire = encodePackedStructureWire(sIdx);
      expect(wire).not.toBe(255);
      if (sIdx <= 254) {
        expect(wire).toBe(sIdx);
        expect((wire >> 8) & 0x0f).toBe(0);
      } else {
        expect(wire).toBe(sIdx + 1);
      }
      const sHi = (wire >> 8) & 0x0f;
      const b6 = wire & 0xff;
      const b7 = baseB7 | ((sHi & 1) << 7);
      const b8 = baseB8 | (((sHi >> 1) & 0x03) << 6);
      const b10 = baseB10 | (((sHi >> 3) & 1) << 7);

      expect(decodePackedStructureIdx(b6, b7, b8, b10)).toBe(sIdx);
      // Lower bits of b7, b8, b10 remain intact.
      expect(b7 & 0x7f).toBe(baseB7);
      expect(b8 & 0x3f).toBe(baseB8);
      expect(b10 & 0x7f).toBe(baseB10);
    }

    // Overflow and unknown indices fall back to wire 255, which decodes to null (legacy 'none' / tileExtras.su).
    expect(encodePackedStructureWire(4094)).toBe(255);
    expect(encodePackedStructureWire(-1)).toBe(255);
    expect(encodePackedStructureWire(undefined)).toBe(255);
    expect(decodePackedStructureIdx(255, baseB7, baseB8, baseB10)).toBeNull();
  });
});
