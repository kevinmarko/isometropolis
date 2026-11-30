import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';

describe('Milestone 3 — Road Hierarchy, 2-Tile Highways & Transit Hubs', () => {
  it('supports One-Way arterials with directional roadDir and free direction reversal', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    for (let x = 30; x <= 35; x++) {
      world.tiles[30][x].terrain = 'grass';
      world.tiles[30][x].elevation = 1;
      world.tiles[30][x].structure = 'none';
    }
    world.setRoadStyle('one_way');
    const plan = world.planCorridor({
      tool: 'civ_road',
      start: { x: 30, y: 30 },
      end: { x: 34, y: 30 },
    });
    world.applyCorridorPlan(plan, { tool: 'civ_road', roadStyle: 'one_way' });
    expect(world.tiles[30][32].roadStyle).toBe('one_way');
    const dirBefore = world.tiles[30][32].roadDir;
    expect(dirBefore).toBe(2);

    expect(world.reverseOneWayAt(32, 30)).toBe(true);
    expect(world.tiles[30][32].roadDir).toBe(6);
  });

  it('builds 2-tile Elevated Highways cleanly over existing surface streets/canals and preserves them across deserialize()', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    for (let y = 20; y <= 26; y++) {
      for (let x = 20; x <= 26; x++) {
        world.tiles[y][x].terrain = 'grass';
        world.tiles[y][x].elevation = 1;
        world.tiles[y][x].structure = 'none';
      }
    }
    world.setRoadStyle('street');
    world.applyToolToTiles('civ_road', [
      { x: 22, y: 20 },
      { x: 22, y: 21 },
      { x: 22, y: 22 },
      { x: 22, y: 23 },
      { x: 22, y: 24 },
      { x: 22, y: 25 },
    ]);

    const hwyPlan = world.planCorridor({
      tool: 'civ_highway',
      start: { x: 20, y: 22 },
      end: { x: 25, y: 22 },
    });
    const res = world.applyCorridorPlan(hwyPlan, { tool: 'civ_highway' });
    expect(res.appliedCount).toBe(12); // 6 length * 2 carriageways
    expect(world.tiles[22][22].structure).toBe('road'); // surface road kept underneath!
    expect(world.tiles[22][22].elevatedDeck?.kind).toBe('highway');
    expect(world.tiles[23][22].elevatedDeck?.kind).toBe('highway');
    expect(world.tiles[22][22].elevatedDeck?.roadDir).not.toBe(world.tiles[23][22].elevatedDeck?.roadDir);

    const saved = world.serialize();
    const loaded = WorldState.deserialize(saved);
    expect(loaded.tiles[22][22].elevatedDeck?.kind).toBe('highway');
    expect(loaded.tiles[23][22].elevatedDeck?.kind).toBe('highway');
    expect(loaded.tiles[22][22].structure).toBe('road');
  });

  it('places Roundabouts, Toll Booths, Curbside Bus/Tram Stops, El-Rail, Transit Portals, Freight Depots & Substations', () => {
    const world = new WorldState();
    world.infiniteMana = true;
    for (let y = 40; y <= 48; y++) {
      for (let x = 40; x <= 52; x++) {
        world.tiles[y][x].terrain = 'grass';
        world.tiles[y][x].elevation = 1;
        world.tiles[y][x].structure = 'none';
      }
    }

    world.applyToolToTiles('civ_road', [{ x: 42, y: 42 }, { x: 43, y: 42 }, { x: 44, y: 42 }]);
    expect(world.applyToolToTiles('civ_bus_stop', [{ x: 42, y: 42 }]).appliedCount).toBe(1);
    expect(world.tiles[42][42].manualStopKind).toBe('bus');
    expect(world.tiles[42][42].structure).toBe('road');

    expect(world.applyToolToTiles('civ_tram_stop', [{ x: 43, y: 42 }]).appliedCount).toBe(1);
    expect(world.tiles[42][43].manualStopKind).toBe('tram');

    expect(world.applyToolToTiles('civ_roundabout', [{ x: 44, y: 42 }]).appliedCount).toBe(1);
    expect(world.tiles[42][44].structure).toBe('roundabout');

    expect(world.applyToolToTiles('civ_toll_booth', [{ x: 45, y: 42 }]).appliedCount).toBe(1);
    expect(world.setTollFee(45, 42, 4)).toBe(true);
    expect(world.tiles[42][45].tollFee).toBe(4);

    expect(world.applyToolToTiles('civ_el_rail', [{ x: 42, y: 42 }, { x: 43, y: 42 }]).appliedCount).toBe(2);
    expect(world.tiles[42][42].elevatedDeck?.kind).toBe('el_rail');

    expect(world.applyToolToTiles('civ_transit_portal', [{ x: 46, y: 42 }]).appliedCount).toBe(1);
    expect(world.tiles[42][46].subwayTunnel).toBe(true);

    expect(world.applyToolToTiles('civ_freight_depot', [{ x: 40, y: 45 }]).appliedCount).toBe(1);
    expect(world.tiles[45][40].structure).toBe('freight_depot');
    expect(world.tiles[45][41].structure).toBe('freight_depot');

    expect(world.applyToolToTiles('civ_substation', [{ x: 48, y: 42 }]).appliedCount).toBe(1);
    expect(world.tiles[42][48].structure).toBe('substation');

    // A 3x3 footprint reaching under the viaduct on row 42 is refused; clear of it, the interchange goes up
    expect(world.applyToolToTiles('civ_interchange_t', [{ x: 40, y: 40 }]).appliedCount).toBe(0);
    const tInter = world.applyToolToTiles('civ_interchange_t', [{ x: 49, y: 44 }]);
    expect(tInter.appliedCount).toBe(1);
    expect(world.tiles[44][49].structure).toBe('highway_interchange');
  });
});
