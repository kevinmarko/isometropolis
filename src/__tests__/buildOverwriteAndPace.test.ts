import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { TRANSIT_MODE_SPECS } from '../render3d/dynamic/transitService.ts';
import { BOAT_CFG } from '../render3d/dynamic/boats.ts';
import { CROWD_SPEED } from '../render3d/dynamic/eventFxLogic.ts';
import type { Coord } from '../types.ts';

function flatArena(): WorldState {
  const w = new WorldState('living_pantheon', 4242);
  w.infiniteMana = true;
  const civ = w.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  for (const c of w.civs) c.autoBuild = false;
  for (let y = 18; y < 80; y++) {
    for (let x = 18; x < 80; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.zoneDensity = 1;
      t.ownerCivId = civ.id;
      t.historic = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = undefined;
      t.sunkenHighway = undefined;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.buildProgress = 100;
    }
  }
  return w;
}

describe('calmer vehicle and pedestrian pace', () => {
  it('sets calm 3D cruise speeds across transit, boats, and event crowds', () => {
    expect(TRANSIT_MODE_SPECS.bus.cruise).toBeLessThanOrEqual(0.9);
    expect(TRANSIT_MODE_SPECS.tour_bus.cruise).toBeLessThanOrEqual(0.8);
    expect(TRANSIT_MODE_SPECS.tram.cruise).toBeLessThanOrEqual(1.0);
    expect(TRANSIT_MODE_SPECS.metro.cruise).toBeLessThanOrEqual(1.6);
    expect(TRANSIT_MODE_SPECS.rail.cruise).toBeLessThanOrEqual(1.8);
    expect(TRANSIT_MODE_SPECS.hsr.cruise).toBeLessThanOrEqual(3.3);
    expect(BOAT_CFG.sailSpeed).toBeLessThanOrEqual(0.25);
    expect(BOAT_CFG.kayakSpeed).toBeLessThanOrEqual(0.16);
    expect(CROWD_SPEED).toBeLessThanOrEqual(0.55);
  });

  it('slows peaceful sim villagers along roads while keeping emergency responders fast', () => {
    const w = flatArena();
    const civ = w.getChosenCiv();
    const roadCoords: Coord[] = [];
    for (let x = 25; x <= 60; x++) roadCoords.push({ x, y: 40 });
    w.setRoadStyle('avenue_4lane');
    expect(w.applyToolToTiles('civ_road', roadCoords).appliedCount).toBe(roadCoords.length);

    const vStart = 26.5;
    const villager = w.spawnUnit({
      civId: civ.id,
      role: 'villager',
      x: vStart,
      y: 40.5,
      tx: 58.5,
      ty: 40.5,
      hp: 10,
      maxHp: 10,
      homeX: 26,
      homeY: 40,
      state: 'move',
      stateTimer: 0,
      animPhase: 0,
      carryType: 'none',
      carryAmount: 0,
      attack: 0,
      cooldown: 0,
      era: 3,
    });

    // Place a live cemetery beside the road so the hearse has a valid home facility (not despawned as an orphan)
    const cemTile = w.tiles[39][26];
    cemTile.structure = 'cemetery';
    cemTile.ownerCivId = civ.id;
    cemTile.buildProgress = 100;
    cemTile.level = 1;
    cemTile.cemeteryUsed = 0;

    const hearse = w.spawnUnit({
      civId: civ.id,
      role: 'hearse',
      x: vStart,
      y: 40.5,
      tx: 58.5,
      ty: 40.5,
      hp: 15,
      maxHp: 15,
      homeX: 26,
      homeY: 39,
      state: 'patrol',
      stateTimer: 5,
      animPhase: 0,
      carryType: 'none',
      carryAmount: 0,
      attack: 0,
      cooldown: 0,
      era: 3,
    });

    // Place a burning house beside the road within stray-fire range (48, 41) and spawn a fire_engine at x=26.5
    const fireSite = w.tiles[41][48];
    fireSite.structure = 'house';
    fireSite.buildProgress = 100;
    fireSite.onFire = 10;
    const fireTruck = w.spawnUnit({
      civId: civ.id,
      role: 'fire_engine',
      x: 26.5,
      y: 40.5,
      tx: 48.5,
      ty: 40.5,
      hp: 20,
      maxHp: 20,
      homeX: 26,
      homeY: 40,
      state: 'move',
      stateTimer: 5,
      animPhase: 0,
      carryType: 'none',
      carryAmount: 0,
      attack: 0,
      cooldown: 0,
      era: 3,
    });

    // A hearse with no working cemetery or crematorium in reach is removed, so give it one
    Object.assign(w.tiles[39][26], {
      structure: 'crematorium',
      ownerCivId: civ.id,
      buildProgress: 100,
      powered: true,
      watered: true,
    });

    for (let i = 0; i < 20; i++) {
      w.stepRealtime(0.05);
    }
    const villagerDist = villager.x - vStart;
    const hearseDist = hearse.x - vStart;
    const fireDist = fireTruck.x - 26.5;
    expect(villagerDist).toBeGreaterThan(0.5);
    expect(villagerDist).toBeLessThan(2.5);
    expect(hearseDist).toBeGreaterThan(0.5);
    expect(hearseDist).toBeLessThan(3.2);
    expect(fireDist).toBeGreaterThan(villagerDist * 2);
    expect(fireDist).toBeGreaterThan(hearseDist * 1.8);
  });

  it('removes a hearse that has no working cemetery or crematorium to return to', () => {
    const w = new WorldState('living_pantheon', 11, false, { rivals: false });
    const civ = w.getChosenCiv()!;
    const hearse = w.spawnUnit({
      civId: civ.id,
      role: 'hearse',
      x: 26.5,
      y: 40.5,
      tx: 48.5,
      ty: 40.5,
      hp: 20,
      maxHp: 20,
      homeX: 26,
      homeY: 40,
      state: 'patrol',
      stateTimer: 5,
      animPhase: 0,
      carryType: 'none',
      carryAmount: 0,
      attack: 0,
      cooldown: 0,
      era: 3,
    });
    w.stepRealtime(0.05);
    expect(hearse.hp).toBe(0);
  });
});

describe('build directly over existing structures without bulldozing first', () => {
  it('zones directly over own parks, clinics, and 2x2 buildings while sparing roads and locked monuments', () => {
    const w = flatArena();
    const civ = w.getChosenCiv();

    expect(w.applyToolToTiles('civ_park', [{ x: 30, y: 30 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_hospital', [{ x: 31, y: 30 }]).appliedCount).toBe(1);
    const schoolCoords = w.computeDragTiles('civ_school', { x: 32, y: 30 }, { x: 33, y: 31 });
    expect(w.applyToolToTiles('civ_school', schoolCoords).appliedCount).toBe(1);
    expect(w.tiles[30][32].multiTileSize).toEqual({ w: 2, h: 2 });

    // Road next to them must survive drag-zoning
    expect(w.applyToolToTiles('civ_road', [{ x: 34, y: 30 }]).appliedCount).toBe(1);
    // Historic clinic and town hall must also remain protected
    expect(w.applyToolToTiles('civ_hospital', [{ x: 35, y: 30 }]).appliedCount).toBe(1);
    w.toggleTileHistoric(35, 30);
    w.tiles[30][36].structure = 'town_hall';
    // Foreign house cannot be overwritten
    w.tiles[30][37].ownerCivId = civ.id === 1 ? 2 : 1;
    w.tiles[30][37].structure = 'house';

    w.setZoneDensity(2);
    const drag = w.computeDragTiles('zone_res', { x: 30, y: 30 }, { x: 37, y: 31 });
    const out = w.applyToolToTiles('zone_res', drag);
    expect(out.appliedCount).toBeGreaterThanOrEqual(6);

    expect(w.tiles[30][30].structure).toBe('none');
    expect(w.tiles[30][30].zone).toBe('residential');
    expect(w.tiles[30][31].structure).toBe('none');
    expect(w.tiles[30][31].zone).toBe('residential');
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        expect(w.tiles[30 + dy][32 + dx].structure).toBe('none');
        expect(w.tiles[30 + dy][32 + dx].multiTileOrigin).toBeNull();
        expect(w.tiles[30 + dy][32 + dx].zone).toBe('residential');
      }
    }
    expect(w.tiles[30][34].structure).toBe('road');
    expect(w.tiles[30][35].structure).toBe('hospital');
    expect(w.tiles[30][36].structure).toBe('town_hall');
    expect(w.tiles[30][37].structure).toBe('house');

    // Single-click zoning replaces an unzoned hand-placed farm cleanly
    expect(w.applyToolToTiles('civ_farm', [{ x: 40, y: 30 }]).appliedCount).toBe(1);
    expect(w.tiles[30][40].zone).toBe('none');
    expect(w.applyToolToTiles('zone_ind', [{ x: 40, y: 30 }]).appliedCount).toBe(1);
    expect(w.tiles[30][40].structure).toBe('none');
    expect(w.tiles[30][40].zone).toBe('industrial');
  });

  it('builds roundabouts, toll booths, ramps, transit portals, sunken highways, tunnel mouths, gondolas, and HSR directly over own buildings', () => {
    const w = flatArena();
    const putHouse = (x: number, y: number): void => {
      expect(w.applyToolToTiles('civ_house', [{ x, y }]).appliedCount).toBe(1);
    };

    putHouse(24, 50);
    expect(w.applyToolToTiles('civ_roundabout', [{ x: 24, y: 50 }]).appliedCount).toBe(1);
    expect(w.tiles[50][24].structure).toBe('roundabout');

    putHouse(26, 50);
    expect(w.applyToolToTiles('civ_toll_booth', [{ x: 26, y: 50 }]).appliedCount).toBe(1);
    expect(w.tiles[50][26].structure).toBe('toll_booth');

    putHouse(28, 50);
    expect(w.applyToolToTiles('civ_highway_ramp', [{ x: 28, y: 50 }]).appliedCount).toBe(1);
    expect(w.tiles[50][28].structure).toBe('highway_ramp');

    putHouse(30, 50);
    expect(w.applyToolToTiles('civ_transit_portal', [{ x: 30, y: 50 }]).appliedCount).toBe(1);
    expect(w.tiles[50][30].structure).toBe('transit_portal');

    // Sunken expressway paved straight over a park and a 2x2 villa, with clean undo
    expect(w.applyToolToTiles('civ_park', [{ x: 34, y: 50 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_villa', w.computeDragTiles('civ_villa', { x: 35, y: 50 }, { x: 36, y: 51 })).appliedCount).toBe(1);
    const sunkenRes = w.applyToolToTiles('civ_sunken_highway', [
      { x: 34, y: 50 },
      { x: 35, y: 50 },
      { x: 36, y: 50 },
      { x: 37, y: 50 },
    ]);
    expect(sunkenRes.appliedCount).toBe(8);
    expect(w.tiles[50][34].sunkenHighway).toBe(true);
    expect(w.tiles[51][35].sunkenHighway).toBe(true);
    expect(w.tiles[51][36].multiTileOrigin).toBeNull();
    expect(w.undo().restored).toBe(true);
    expect(w.tiles[50][35].structure).toBe('villa');
    expect(w.tiles[50][34].structure).toBe('park');

    // Road tunnel portal straight over houses at start & end
    putHouse(42, 50);
    putHouse(46, 50);
    const tunnelRes = w.applyToolToTiles('civ_road_tunnel', [
      { x: 42, y: 50 },
      { x: 43, y: 50 },
      { x: 44, y: 50 },
      { x: 45, y: 50 },
      { x: 46, y: 50 },
    ]);
    expect(tunnelRes.appliedCount).toBe(5);
    expect(w.tiles[50][42].structure).toBe('road');
    expect(w.tiles[50][46].structure).toBe('road');
    expect(w.tiles[50][44].isTunnel).toBe(true);

    // Gondola line placing terminals right over houses
    putHouse(24, 56);
    putHouse(30, 56);
    const gondolaRes = w.applyToolToTiles('civ_gondola_line', [
      { x: 24, y: 56 },
      { x: 30, y: 56 },
    ]);
    expect(gondolaRes.appliedCount).toBeGreaterThan(0);
    expect(w.tiles[56][24].structure).toBe('gondola_station');
    expect(w.tiles[56][30].structure).toBe('gondola_station');

    // HSR viaduct over a house and park while clearing the buildings cleanly
    putHouse(25, 62);
    expect(w.applyToolToTiles('civ_park', [{ x: 26, y: 62 }]).appliedCount).toBe(1);
    const hsrCoords = w.planCorridor({ tool: 'civ_hsr', start: { x: 24, y: 62 }, end: { x: 28, y: 62 } }).coords;
    expect(w.applyToolToTiles('civ_hsr', hsrCoords).appliedCount).toBe(5);
    expect(w.tiles[62][25].structure).toBe('none');
    expect(w.tiles[62][25].elevatedDeck?.kind).toBe('hsr');
  });

  it('allows bridges and seawalls to overwrite shallow water structures while still protecting town hall & historic locks', () => {
    const w = flatArena();
    for (let x = 22; x <= 26; x++) {
      const wt = w.tiles[70][x];
      wt.elevation = 0;
      wt.terrain = 'water';
    }
    w.tiles[70][23].structure = 'seawall';
    w.tiles[70][24].structure = 'arcade_pier';
    w.tiles[70][25].structure = 'marina_berth';

    const bridgePlan = w.planCorridor({ tool: 'civ_road', start: { x: 21, y: 70 }, end: { x: 27, y: 70 } });
    const bridgeOut = w.applyCorridorPlan(bridgePlan, { bridgeKind: 'steel_truss' });
    expect(bridgeOut.appliedCount).toBeGreaterThanOrEqual(7);
    expect(w.tiles[70][23].structure).toBe('bridge');
    expect(w.tiles[70][24].structure).toBe('bridge');
    expect(w.tiles[70][25].structure).toBe('bridge');

    // Protected structures (town_hall & historic locks) remain immune to overwrite
    expect(w.applyToolToTiles('civ_house', [{ x: 29, y: 70 }]).appliedCount).toBe(1);
    expect(w.toggleTileHistoric(29, 70)).toBe(true);
    expect(w.applyToolToTiles('civ_road', [{ x: 29, y: 70 }]).appliedCount).toBe(0);
    expect(w.tiles[70][29].structure).toBe('house');
  });

  it('recalculates housingCap, clears orphan subway flags, protects transit/statue/monuments, preserves Big Dig caps, and fixes tunnel portal types', () => {
    const w = flatArena();
    const civ = w.getChosenCiv();

    // 1. Sunken highway re-drag over Big Dig park-capped highway does not rebuild or wipe parkCapStyle
    const sunkenLine = [
      { x: 24, y: 24 },
      { x: 25, y: 24 },
      { x: 26, y: 24 },
      { x: 27, y: 24 },
    ];
    expect(w.applyToolToTiles('civ_sunken_highway', sunkenLine).appliedCount).toBe(8);
    expect(w.applyToolToTiles('civ_park_cap', [{ x: 25, y: 24 }]).appliedCount).toBe(1);
    const savedCap = w.tiles[24][25].parkCapStyle;
    expect(savedCap).toBeTruthy();
    expect(w.applyToolToTiles('civ_sunken_highway', sunkenLine).appliedCount).toBe(0);
    expect(w.tiles[24][25].sunkenHighway).toBe(true);
    expect(w.tiles[24][25].parkCapStyle).toBe(savedCap);

    // 2. Tunnel portals replace mismatched road/rail portal structures
    expect(w.applyToolToTiles('civ_road', [{ x: 24, y: 30 }, { x: 28, y: 30 }]).appliedCount).toBe(2);
    expect(
      w.applyToolToTiles('civ_rail_tunnel', [
        { x: 24, y: 30 },
        { x: 25, y: 30 },
        { x: 26, y: 30 },
        { x: 27, y: 30 },
        { x: 28, y: 30 },
      ]).appliedCount
    ).toBe(5);
    expect(w.tiles[30][24].structure).toBe('rail_track');
    expect(w.tiles[30][28].structure).toBe('rail_track');
    expect(w.tiles[30][26].isTunnel).toBe(true);

    expect(w.applyToolToTiles('civ_rail', [{ x: 32, y: 30 }, { x: 36, y: 30 }]).appliedCount).toBe(2);
    expect(
      w.applyToolToTiles('civ_road_tunnel', [
        { x: 32, y: 30 },
        { x: 33, y: 30 },
        { x: 34, y: 30 },
        { x: 35, y: 30 },
        { x: 36, y: 30 },
      ]).appliedCount
    ).toBe(5);
    expect(w.tiles[30][32].structure).toBe('road');
    expect(w.tiles[30][36].structure).toBe('road');
    expect(w.tiles[30][34].isTunnel).toBe(true);

    // 3. Zoning and el-rail clear houses with immediate housingCap update and no orphan hasSubwayStation
    w.recalculatePopAndCap();
    const baseCap = civ.housingCap;
    expect(w.applyToolToTiles('civ_house', [{ x: 24, y: 36 }]).appliedCount).toBe(1);
    expect(w.applyToolToTiles('civ_house', [{ x: 25, y: 36 }]).appliedCount).toBe(1);
    w.recalculatePopAndCap();
    const twoHouseCap = civ.housingCap;
    expect(twoHouseCap).toBeGreaterThan(baseCap);

    expect(w.applyToolToTiles('civ_park', [{ x: 24, y: 36 }]).appliedCount).toBe(1);
    expect(civ.housingCap).toBeLessThan(twoHouseCap);

    w.tiles[36][25].hasSubwayStation = true;
    const elPlan = w.planCorridor({ tool: 'civ_el_rail', start: { x: 24, y: 36 }, end: { x: 27, y: 36 } });
    expect(w.applyCorridorPlan(elPlan, { tool: 'civ_el_rail' }).appliedCount).toBe(4);
    expect(w.tiles[36][25].structure).toBe('none');
    expect(w.tiles[36][25].hasSubwayStation).toBeFalsy();
    expect(civ.housingCap).toBe(baseCap);

    // 4. Drag-zoning spares transit_depot and mayors_statue
    w.tiles[42][24].structure = 'transit_depot';
    w.tiles[42][25].structure = 'mayors_statue';
    expect(w.applyToolToTiles('civ_park', [{ x: 26, y: 42 }]).appliedCount).toBe(1);
    const dragProtect = w.computeDragTiles('zone_res', { x: 24, y: 42 }, { x: 26, y: 42 });
    expect(w.applyToolToTiles('zone_res', dragProtect).appliedCount).toBe(1);
    expect(w.tiles[42][24].structure).toBe('transit_depot');
    expect(w.tiles[42][25].structure).toBe('mayors_statue');
    expect(w.tiles[42][26].zone).toBe('residential');

    // 5. Road stamp refuses to overwrite town_hall or wonder
    w.tiles[48][25].structure = 'town_hall';
    expect(w.applyToolToTiles('civ_roundabout_grand', [{ x: 24, y: 47 }]).appliedCount).toBe(0);
    expect(w.tiles[48][25].structure).toBe('town_hall');

    w.tiles[48][35].structure = 'wonder';
    expect(w.applyToolToTiles('civ_roundabout_grand', [{ x: 34, y: 47 }]).appliedCount).toBe(0);
    expect(w.tiles[48][35].structure).toBe('wonder');
  });
});
