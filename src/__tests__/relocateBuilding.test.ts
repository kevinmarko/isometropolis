import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { recalculateTerritories } from '../sim/civAi.ts';
import { startIncident } from '../sim/incidents.ts';
import { STRUCTURE_DEFS } from '../sim/constants/structures.ts';
import { RELOCATE_COST_FRACTION } from '../sim/world/relocateBuilding.ts';
import type { CustomCoasterDesign, StructureType } from '../types.ts';

function makeWorld(seed = 51): { w: WorldState; cid: number } {
  const w = new WorldState('archipelago_realms', seed);
  const cid = w.chosenCivId;
  const civ = w.civs.find((c) => c.id === cid)!;
  for (const c of w.civs) c.autoBuild = false;
  civ.era = 3;
  civ.wood = 5000;
  civ.stone = 5000;
  civ.gold = 5000;
  w.faith = 500;
  for (let y = 45; y < 85; y++) {
    for (let x = 45; x < 85; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 2;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = cid;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.roadConnected = false;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.buildProgress = 100;
      t.onFire = 0;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
    }
  }
  const hall = w.tiles[50][50];
  hall.structure = 'town_hall';
  hall.buildProgress = 100;
  hall.ownerCivId = cid;
  civ.capital = { x: 50, y: 50 };
  civ.cities = [{ x: 50, y: 50 }];
  recalculateTerritories(w);
  for (let y = 45; y < 85; y++) {
    for (let x = 45; x < 85; x++) w.tiles[y][x].ownerCivId = cid;
  }
  return { w, cid };
}

function stampBuilding(
  w: WorldState,
  cid: number,
  st: StructureType,
  x: number,
  y: number,
  mw = 1,
  mh = 1,
  extra: Record<string, unknown> = {},
) {
  for (let dy = 0; dy < mh; dy++) {
    for (let dx = 0; dx < mw; dx++) {
      const t = w.tiles[y + dy][x + dx];
      t.structure = st;
      t.ownerCivId = cid;
      t.buildProgress = 100;
      t.level = 1;
      t.hp = STRUCTURE_DEFS[st].maxHp || 100;
      t.maxHp = t.hp;
      t.multiTileOrigin = mw > 1 || mh > 1 ? { x, y } : null;
      t.multiTileSize = mw > 1 || mh > 1 ? { w: mw, h: mh } : null;
      Object.assign(t, extra);
    }
  }
}

describe('Relocate Building Tool (Wave 2)', () => {
  it('preserves level, designSeed, variant, parkStyle, rotation, and charges 25% of build cost', () => {
    const { w, cid } = makeWorld();
    const civ = w.civs.find((c) => c.id === cid)!;
    stampBuilding(w, cid, 'park', 60, 60, 1, 1, {
      level: 3,
      designSeed: 177,
      designSeedSt: 'park',
      variant: 4,
      parkStyle: 'garden',
      historic: true,
      buildingRot: 1,
    });
    const def = STRUCTURE_DEFS.park;
    const expectedWood = Math.ceil(def.woodCost * RELOCATE_COST_FRACTION);
    const expectedStone = Math.ceil(def.stoneCost * RELOCATE_COST_FRACTION);
    const expectedGold = Math.ceil(def.goldCost * RELOCATE_COST_FRACTION);
    const w0 = civ.wood;
    const s0 = civ.stone;
    const g0 = civ.gold;

    const src = w.canRelocateSource(60, 60);
    expect(src.ok).toBe(true);
    expect(src.cost).toEqual({ wood: expectedWood, stone: expectedStone, gold: expectedGold });

    const out = w.relocateBuilding(60, 60, 66, 62, 2);
    expect(out.ok).toBe(true);
    expect(out.newOrigin).toEqual({ x: 66, y: 62 });

    expect(w.tiles[60][60].structure).toBe('none');
    const dst = w.tiles[62][66];
    expect(dst.structure).toBe('park');
    expect(dst.level).toBe(3);
    expect(dst.designSeed).toBe(177);
    expect(dst.variant).toBe(4);
    expect(dst.parkStyle).toBe('garden');
    expect(dst.historic).toBe(true);
    expect(dst.buildingRot).toBe(2);

    expect(civ.wood).toBe(w0 - expectedWood);
    expect(civ.stone).toBe(s0 - expectedStone);
    expect(civ.gold).toBe(g0 - expectedGold);
  });

  it('is free under infiniteMana and refuses unaffordable moves otherwise', () => {
    const { w, cid } = makeWorld();
    const civ = w.civs.find((c) => c.id === cid)!;
    stampBuilding(w, cid, 'hospital', 60, 60, 1, 1, { level: 2 });

    civ.wood = 0;
    civ.stone = 0;
    civ.gold = 0;
    const blocked = w.canRelocateTo(60, 60, 65, 65, 0);
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBeTruthy();

    w.infiniteMana = true;
    const free = w.canRelocateTo(60, 60, 65, 65, 0);
    expect(free.ok).toBe(true);
    expect(free.cost).toEqual({ wood: 0, stone: 0, gold: 0 });
  });

  it('moves an exhausted coal_mine / oil_derrick onto an active seam without wiping either deposit', () => {
    const { w, cid } = makeWorld();
    const oldCoal = w.tiles[60][60];
    oldCoal.resourceNode = 'coal';
    oldCoal.resourceAmount = 0;
    stampBuilding(w, cid, 'coal_mine', 60, 60, 1, 1, { level: 2 });

    const freshCoal = w.tiles[62][68];
    freshCoal.resourceNode = 'coal';
    freshCoal.resourceAmount = 420;

    // Refused on bare grass
    expect(w.canRelocateTo(60, 60, 64, 64, 0).ok).toBe(false);

    // Allowed on fresh seam, keeps both deposits intact
    const moveCoal = w.relocateBuilding(60, 60, 68, 62, 0);
    expect(moveCoal.ok).toBe(true);
    expect(w.tiles[60][60].structure).toBe('none');
    expect(w.tiles[60][60].resourceNode).toBe('coal');
    expect(w.tiles[60][60].resourceAmount).toBe(0);
    expect(w.tiles[62][68].structure).toBe('coal_mine');
    expect(w.tiles[62][68].level).toBe(2);
    expect(w.tiles[62][68].resourceNode).toBe('coal');
    expect(w.tiles[62][68].resourceAmount).toBe(420);

    // Same for oil_derrick
    const oldOil = w.tiles[66][60];
    oldOil.resourceNode = 'oil';
    oldOil.resourceAmount = 0;
    stampBuilding(w, cid, 'oil_derrick', 60, 66, 1, 1, { level: 3 });

    const freshOil = w.tiles[66][70];
    freshOil.resourceNode = 'oil';
    freshOil.resourceAmount = 600;

    expect(w.canRelocateTo(60, 66, 64, 66, 0).ok).toBe(false);
    const moveOil = w.relocateBuilding(60, 66, 70, 66, 0);
    expect(moveOil.ok).toBe(true);
    expect(w.tiles[66][60].resourceNode).toBe('oil');
    expect(w.tiles[66][60].resourceAmount).toBe(0);
    expect(w.tiles[66][70].structure).toBe('oil_derrick');
    expect(w.tiles[66][70].resourceNode).toBe('oil');
    expect(w.tiles[66][70].resourceAmount).toBe(600);
  });

  it('supports partial self-overlap shifts on multi-tile lots and 90-degree rotation of non-square footprints', () => {
    const { w, cid } = makeWorld();
    const coaster: CustomCoasterDesign = {
      name: 'Sky Loop',
      archetype: 'steel_looper',
      preset: 'cyclone_loop',
      heightScale: 1.1,
      trackHex: '#ef4444',
      supportHex: '#64748b',
      trainHex: '#facc15',
      lightingMode: 'kinetic_neon',
      hasTunnel: true,
      hasSplashPool: false,
      hasHeadchopper: false,
    };
    stampBuilding(w, cid, 'hospital', 60, 60, 2, 2, { level: 3, designSeed: 91, designSeedSt: 'hospital' });
    // Shift right by 1 tile (partial self-overlap across columns 61)
    const shift = w.relocateBuilding(60, 60, 61, 60, 0);
    expect(shift.ok).toBe(true);
    expect(w.tiles[60][60].structure).toBe('none');
    expect(w.tiles[60][61].structure).toBe('hospital');
    expect(w.tiles[60][62].structure).toBe('hospital');
    expect(w.tiles[61][62].multiTileOrigin).toEqual({ x: 61, y: 60 });
    expect(w.tiles[60][61].level).toBe(3);

    // Non-square fixed 2x1 gas_plant rotated to 1x2
    stampBuilding(w, cid, 'gas_plant', 70, 56, 2, 1, { buildingRot: 0 });
    const rotGas = w.relocateBuilding(70, 56, 74, 56, 1);
    expect(rotGas.ok).toBe(true);
    expect(w.tiles[56][74].multiTileSize).toEqual({ w: 1, h: 2 });
    expect(w.tiles[56][74].buildingRot).toBe(1);

    // 4x4 roller_coaster with customCoaster deep clone preserved
    stampBuilding(w, cid, 'roller_coaster', 70, 60, 4, 4, { buildingRot: 0, customCoaster: coaster });
    const rotMove = w.relocateBuilding(70, 60, 74, 60, 1);
    expect(rotMove.ok).toBe(true);
    expect(w.tiles[60][74].multiTileSize).toEqual({ w: 4, h: 4 });
    expect(w.tiles[60][74].buildingRot).toBe(1);
    expect(w.tiles[60][74].customCoaster?.name).toBe('Sky Loop');
    expect(w.tiles[60][74].customCoaster).not.toBe(coaster);
  });

  it('self-exempts unique landmarks (mayors_manor) and town_hall spacing', () => {
    const { w, cid } = makeWorld();
    const civ = w.civs.find((c) => c.id === cid)!;
    // Move the existing town_hall 2 tiles away (fails >= 8 check unless self-exempt)
    const thOut = w.relocateBuilding(50, 50, 52, 50, 0);
    expect(thOut.ok).toBe(true);
    expect(civ.capital).toEqual({ x: 52, y: 50 });
    expect(civ.cities[0]).toEqual({ x: 52, y: 50 });

    civ.population = 120;
    stampBuilding(w, cid, 'mayors_manor', 60, 60, 2, 2);
    const manorOut = w.relocateBuilding(60, 60, 65, 65, 0);
    expect(manorOut.ok).toBe(true);
    expect(w.tiles[60][60].structure).toBe('none');
    expect(w.tiles[65][65].structure).toBe('mayors_manor');
  });

  it('remaps museum artifacts, transit line stops, and unit home coords', () => {
    const { w, cid } = makeWorld();
    const civ = w.civs.find((c) => c.id === cid)!;
    // Road strip connecting old and new station spots
    for (let x = 58; x <= 70; x++) {
      const r = w.tiles[61][x];
      r.structure = 'road';
      r.roadStyle = 'street';
      r.buildProgress = 100;
    }
    stampBuilding(w, cid, 'museum', 60, 60, 1, 1);
    civ.archaeology = {
      ...(civ.archaeology ?? { activeSetCount: 0, totalTourismBonus: 0, totalLoreBonus: 0, totalFaithBonus: 0 }),
      artifacts: [
        {
          id: 'art_1',
          name: 'Sun Disk',
          theme: 'arcane_astral',
          source: 'ruins',
          discoveredTick: 1,
          slottedAt: { x: 60, y: 60, structure: 'museum' },
        },
      ],
      slots: [],
    };
    const u = w.spawnUnit({
      kind: 'civilian',
      role: 'guard',
      civId: cid,
      x: 60,
      y: 60,
      hp: 100,
      maxHp: 100,
      homeX: 60,
      homeY: 60,
    } as never);

    expect(w.relocateBuilding(60, 60, 66, 60, 0).ok).toBe(true);
    expect(civ.archaeology!.artifacts[0].slottedAt).toEqual({ x: 66, y: 60, structure: 'museum' });
    expect(u.homeX).toBe(66);
    expect(u.homeY).toBe(60);

    // Transit line stop remapping
    stampBuilding(w, cid, 'transit_depot', 62, 60, 1, 1);
    w.transitLines.push({
      id: 'L1',
      civId: cid,
      mode: 'bus',
      from: { x: 62, y: 60 },
      to: { x: 68, y: 61 },
      riders: 10,
      stops: [{ x: 62, y: 60 }],
      customEdited: true,
    });
    const prevVer = w.transitLinesVersion;
    expect(w.relocateBuilding(62, 60, 64, 60, 0).ok).toBe(true);
    expect(w.transitLines[0].from).toEqual({ x: 64, y: 60 });
    expect(w.transitLines[0].stops).toEqual([{ x: 64, y: 60 }]);
    expect(w.transitLinesVersion).toBeGreaterThan(prevVer);
  });

  it('blocks roads, rival buildings, active fires/incidents, occupied/consecrated cemeteries, filled landfills, and active aerial stations', () => {
    const { w, cid } = makeWorld();
    const rivalId = w.civs.find((c) => c.id !== cid)?.id ?? 99;

    // Road
    stampBuilding(w, cid, 'road', 58, 58);
    expect(w.canRelocateSource(58, 58).ok).toBe(false);

    // Rival building
    stampBuilding(w, rivalId, 'house', 59, 58);
    expect(w.canRelocateSource(59, 58).ok).toBe(false);

    // Active fire / incident
    stampBuilding(w, cid, 'house', 60, 58);
    w.tiles[58][60].onFire = 3;
    expect(w.canRelocateSource(60, 58).ok).toBe(false);
    w.tiles[58][60].onFire = 0;
    startIncident(w, 'fire', w.tiles[58][60], 1);
    expect(w.canRelocateSource(60, 58).ok).toBe(false);

    // Occupied cemetery
    stampBuilding(w, cid, 'cemetery', 62, 58, 2, 2, { cemeteryUsed: 5 });
    expect(w.canRelocateSource(62, 58).ok).toBe(false);

    // Filled landfill
    stampBuilding(w, cid, 'landfill', 65, 58, 2, 2, { landfillFill: 40 });
    expect(w.canRelocateSource(65, 58).ok).toBe(false);

    // Aerial line station
    stampBuilding(w, cid, 'gondola_station', 68, 58);
    w.aerialLines.push({
      id: 'A1',
      civId: cid,
      kind: 'gondola',
      from: { x: 68, y: 58 },
      to: { x: 72, y: 58 },
      pylons: [],
      riders: 0,
    } as never);
    expect(w.canRelocateSource(68, 58).ok).toBe(false);
  });

  it('undoes and redoes relocation atomically and survives compact save round-trip', () => {
    const { w, cid } = makeWorld();
    const civ = w.civs.find((c) => c.id === cid)!;
    stampBuilding(w, cid, 'fire_station', 60, 60, 1, 1, { level: 3, designSeed: 123, designSeedSt: 'fire_station' });
    const g0 = civ.gold;
    const w0 = civ.wood;
    const s0 = civ.stone;

    expect(w.relocateBuilding(60, 60, 68, 68, 0).ok).toBe(true);
    expect(w.tiles[60][60].structure).toBe('none');
    expect(w.tiles[68][68].structure).toBe('fire_station');
    expect(w.tiles[68][68].level).toBe(3);

    // Compact save round-trip
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.tiles[60][60].structure).toBe('none');
    expect(loaded.tiles[68][68].structure).toBe('fire_station');
    expect(loaded.tiles[68][68].level).toBe(3);
    expect(loaded.tiles[68][68].designSeed).toBe(123);
    expect(loaded.tiles[68][68].designSeedSt).toBe('fire_station');

    // Verify exact undo/redo round-trip keeps valid designSeed too
    const undone = w.undo();
    expect(undone.restored).toBe(true);
    expect(w.tiles[60][60].structure).toBe('fire_station');
    expect(w.tiles[60][60].level).toBe(3);
    expect(w.tiles[68][68].structure).toBe('none');
    expect(civ.gold).toBe(g0);
    expect(civ.wood).toBe(w0);
    expect(civ.stone).toBe(s0);

    // Atomic Redo re-applies relocation cleanly
    const redone = w.redo();
    expect(redone.restored).toBe(true);
    expect(w.tiles[60][60].structure).toBe('none');
    expect(w.tiles[68][68].structure).toBe('fire_station');
    expect(w.tiles[68][68].level).toBe(3);
  });
});
