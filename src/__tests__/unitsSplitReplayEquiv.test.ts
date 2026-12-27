import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  BRIDGE_HOLD_MAX_SEC,
  CARGO_SHIP_RETRY_S,
  SCAN_HOLD_BASE_S,
  UNIT_BRIDGE_WAIT_MAX_SEC,
  getBlueprintScanCountForTests,
  getEffectiveMilitaryStance,
  isUnitGarrisoned,
  isVillagerWorkSite,
  noteUnitSpawned,
  stepHunter,
  stepUnitsRealtime,
} from '../sim/units.ts';
import { MAP_SIZE, type UnitAgent } from '../types.ts';

/** Deterministic 64-bit-ish (two 32-bit FNV-1a lanes) hash over UTF-16 code units. */
function stableHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function fmt(n: number | undefined): string {
  if (n === undefined) return '_';
  return Number.isFinite(n) ? n.toFixed(6) : String(n);
}

function hashWorldUnitsAndCivs(w: WorldState, arenaBounds?: { x0: number; y0: number; x1: number; y1: number }): string {
  const parts: string[] = [];
  parts.push(`faith=${fmt(w.faith)}|units=${w.units.length}|dying=${w.dyingUnits?.length ?? 0}|fx=${w.effects.length}`);
  for (const c of w.civs) {
    parts.push(
      `C:${c.id}:${c.isAlive ? 1 : 0}:${fmt(c.food)}:${fmt(c.wood)}:${fmt(c.stone)}:${fmt(c.gold)}:${fmt(c.knowledge)}:${c.population}:${fmt(c.pendingDeceased)}`
    );
  }
  for (const u of w.units) {
    parts.push(
      `U:${u.id}:${u.role}:${u.civId ?? 'n'}:${fmt(u.x)}:${fmt(u.y)}:${fmt(u.tx)}:${fmt(u.ty)}:${fmt(u.hp)}:${fmt(u.maxHp)}:${u.state}:${u.carryType}:${fmt(u.carryAmount)}:${fmt(u.xp)}:${fmt(u.cooldown)}:${fmt(u.stateTimer)}:${u.isRaider ? 1 : 0}:${u.inSupply === false ? 0 : 1}`
    );
  }
  if (arenaBounds) {
    for (let y = arenaBounds.y0; y <= arenaBounds.y1; y++) {
      for (let x = arenaBounds.x0; x <= arenaBounds.x1; x++) {
        const t = w.tiles[y][x];
        parts.push(
          `T:${x},${y}:${t.structure}:${t.ownerCivId ?? 'n'}:${fmt(t.hp)}:${fmt(t.buildProgress)}:${t.drawbridgeOpen ? 1 : 0}:${fmt(t.onFire)}:${fmt(t.plagueTimer)}:${fmt(t.landfillFill)}:${fmt(t.cemeteryUsed)}:${fmt(t.retailStock)}:${fmt(t.wasteLoad)}`
        );
      }
    }
  }
  return stableHash(parts.join('\n'));
}

function runLivingPantheonReplay(): string {
  const w = new WorldState('living_pantheon', 2026);
  for (let tick = 0; tick < 3; tick++) {
    w.stepWorldTick();
    for (let k = 0; k < 8; k++) {
      stepUnitsRealtime(w, 0.25);
    }
  }
  return hashWorldUnitsAndCivs(w);
}

function runMultiRoleArenaReplay(): string {
  const w = new WorldState('living_pantheon', 7777);
  const cx = 60;
  const cy = 60;
  const bounds = { x0: cx - 12, y0: cy - 12, x1: cx + 16, y1: cy + 12 };

  // Carve flat arena with a river channel along x = cx + 6
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = w.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.ownerCivId = null;
      t.structure = 'none';
      t.zone = 'none';
      t.buildProgress = 100;
      t.hp = 100;
      t.maxHp = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.onFire = 0;
      t.plagueTimer = 0;
      t.blockaded = false;
      t.drawbridgeOpen = false;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.wasteLoad = 0;
      t.landfillFill = 0;
      t.cemeteryUsed = 0;
      t.retailStock = 50;
      t.powered = true;
      t.watered = true;
    }
  }

  // River strip (width 3) at x = cx + 5 .. cx + 7
  for (let y = bounds.y0; y <= bounds.y1; y++) {
    for (let x = cx + 5; x <= cx + 7; x++) {
      const t = w.tiles[y][x];
      t.elevation = 0;
      t.terrain = 'water';
    }
  }

  const civA = w.civs[0];
  const civB = w.civs[1];
  civA.isAlive = true;
  civB.isAlive = true;
  civA.era = 3;
  civB.era = 2;
  civA.capital = { x: cx, y: cy };
  civB.capital = { x: cx + 12, y: cy };
  civA.relations[civB.id] = 'war';
  civB.relations[civA.id] = 'war';
  civA.militaryStance = 'assault';
  civB.militaryStance = 'guard';
  civA.festivalTimer = 20;
  civA.pendingDeceased = 12;

  const setTile = (
    x: number,
    y: number,
    ownerCivId: number | null,
    structure: (typeof w.tiles)[0][0]['structure'],
    extra: Partial<(typeof w.tiles)[0][0]> = {}
  ) => {
    const t = w.tiles[y][x];
    t.ownerCivId = ownerCivId;
    t.structure = structure;
    t.buildProgress = 100;
    t.hp = 150;
    t.maxHp = 150;
    Object.assign(t, extra);
    return t;
  };

  // Road spine crossing river via drawbridge
  for (let x = cx - 8; x <= cx + 12; x++) {
    if (x >= cx + 5 && x <= cx + 7) {
      setTile(x, cy, civA.id, 'drawbridge', { elevation: 0, terrain: 'water', bridgeGroupId: 1 });
    } else {
      setTile(x, cy, x < cx + 5 ? civA.id : civB.id, 'road');
    }
  }
  // Rail line north of road
  for (let x = cx - 6; x <= cx + 3; x++) {
    setTile(x, cy - 3, civA.id, x === cx - 6 || x === cx + 3 ? 'train_station' : 'rail_track');
  }

  // Civ A key structures
  setTile(cx, cy - 1, civA.id, 'town_hall');
  setTile(cx - 2, cy - 1, civA.id, 'farm');
  setTile(cx - 3, cy - 1, civA.id, 'granary');
  setTile(cx - 4, cy - 1, civA.id, 'house', { buildProgress: 40 }); // unfinished blueprint
  setTile(cx - 5, cy - 1, civA.id, 'shrine');
  setTile(cx - 6, cy - 1, civA.id, 'academy');
  setTile(cx - 1, cy + 1, civA.id, 'market', { retailStock: 30 });
  setTile(cx - 2, cy + 1, civA.id, 'warehouse');
  setTile(cx - 3, cy + 1, civA.id, 'hospital');
  setTile(cx - 4, cy + 1, civA.id, 'fire_station');
  setTile(cx - 5, cy + 1, civA.id, 'house', { onFire: 8 });
  setTile(cx - 6, cy + 1, civA.id, 'house', { plagueTimer: 6 });
  setTile(cx - 7, cy + 1, civA.id, 'landfill', { landfillFill: 25 });
  setTile(cx - 8, cy + 1, civA.id, 'incinerator');
  setTile(cx - 7, cy - 1, civA.id, 'recycling_center');
  setTile(cx - 8, cy - 1, civA.id, 'house', { wasteLoad: 30 });
  setTile(cx - 2, cy + 3, civA.id, 'school');
  setTile(cx - 3, cy + 3, civA.id, 'cemetery', { cemeteryUsed: 10 });
  setTile(cx - 4, cy + 3, civA.id, 'crematorium');
  setTile(cx - 1, cy - 5, civA.id, 'hunting_lodge');
  setTile(cx + 4, cy - 4, civA.id, 'dock');
  w.tiles[cy - 4][cx + 6].resourceNode = 'fish';
  w.tiles[cy - 4][cx + 6].resourceAmount = 80;
  setTile(cx + 4, cy + 4, civA.id, 'cargo_seaport');
  setTile(cx + 4, cy + 6, civA.id, 'cruise_terminal');
  setTile(cx + 4, cy - 6, civA.id, 'water_taxi_stop');
  setTile(cx + 4, cy - 2, civA.id, 'water_taxi_stop');
  setTile(cx + 4, cy + 2, civA.id, 'ferry_terminal');
  setTile(cx + 3, cy + 1, civA.id, 'wall');
  setTile(cx + 3, cy - 1, civA.id, 'watchtower');
  setTile(cx + 2, cy - 1, civA.id, 'citadel');
  setTile(cx + 2, cy + 1, civA.id, 'forge');

  // Civ B structures across the river
  setTile(cx + 12, cy - 1, civB.id, 'town_hall');
  setTile(cx + 9, cy - 1, civB.id, 'wall');
  setTile(cx + 9, cy + 1, civB.id, 'watchtower');
  setTile(cx + 8, cy + 2, civB.id, 'dock');

  w.units = [];
  w.effects = [];
  w.dyingUnits = [];

  const add = (
    role: UnitAgent['role'],
    civId: number | null,
    x: number,
    y: number,
    extra: Partial<UnitAgent> = {}
  ) =>
    w.spawnUnit({
      role,
      civId,
      x: x + 0.5,
      y: y + 0.5,
      tx: x + 0.5,
      ty: y + 0.5,
      state: 'idle',
      homeX: x,
      homeY: y,
      carryType: 'none',
      carryAmount: 0,
      hp: 120,
      maxHp: 120,
      attack: 16,
      cooldown: 0,
      era: 3,
      animPhase: 0,
      stateTimer: 0,
      ...extra,
    });

  // Citizens
  add('villager', civA.id, cx - 1, cy - 1);
  add('builder', civA.id, cx - 2, cy);
  add('priest', civA.id, cx - 5, cy);
  add('scholar', civA.id, cx - 6, cy);
  add('avatar', civA.id, cx + 1, cy - 1);

  // Wildlife & Hunter
  add('wildlife', null, cx + 1, cy - 6, { hp: 30, maxHp: 30 });
  add('hunter', civA.id, cx - 1, cy - 5, { homeX: cx - 1, homeY: cy - 5 });

  // Maritime
  add('boat', civA.id, cx + 5, cy - 4, { homeX: cx + 4, homeY: cy - 4 });
  add('cargo_ship', civA.id, cx + 5, cy + 4, { homeX: cx + 4, homeY: cy + 4 });
  add('cruise_ship', civA.id, cx + 5, cy + 6, { homeX: cx + 4, homeY: cy + 6 });
  add('water_taxi', civA.id, cx + 5, cy - 6, { homeX: cx + 4, homeY: cy - 6 });
  add('ferry', civA.id, cx + 5, cy + 2, { homeX: cx + 4, homeY: cy + 2 });

  // Transit & Municipal
  add('bus', civA.id, cx - 1, cy);
  add('tram', civA.id, cx, cy);
  add('tour_bus', civA.id, cx + 1, cy);
  add('train', civA.id, cx - 6, cy - 3, { homeX: cx - 6, homeY: cy - 3 });
  add('freight_train', civA.id, cx - 4, cy - 3, { homeX: cx - 6, homeY: cy - 3 });
  add('freight_truck', civA.id, cx - 2, cy, { homeX: cx - 2, homeY: cy, railDestX: cx + 2, railDestY: cy });
  add('parade_float', civA.id, cx - 3, cy);
  add('police_car', civA.id, cx - 4, cy);
  add('fire_engine', civA.id, cx - 4, cy + 1, { homeX: cx - 4, homeY: cy + 1 });
  add('repair_crew', civA.id, cx - 3, cy + 1);
  add('medic_cart', civA.id, cx - 3, cy + 1, { homeX: cx - 3, homeY: cy + 1 });
  add('hearse', civA.id, cx - 3, cy + 3, { homeX: cx - 3, homeY: cy + 3 });
  add('sanitation_truck', civA.id, cx - 7, cy - 1, { homeX: cx - 7, homeY: cy - 1 });
  add('dump_truck', civA.id, cx - 7, cy + 1, { homeX: cx - 7, homeY: cy + 1 });
  add('school_bus', civA.id, cx - 2, cy + 3, { homeX: cx - 2, homeY: cy + 3 });
  add('delivery_van', civA.id, cx - 2, cy + 1);
  add('trader', civA.id, cx - 1, cy + 2);

  // Military (Civ A & Civ B) + Boss + Raider
  add('soldier', civA.id, cx + 8, cy - 2);
  add('archer', civA.id, cx + 3, cy - 1);
  add('ranger', civA.id, cx + 3, cy + 1);
  add('cavalry', civA.id, cx + 8, cy + 1);
  add('sapper', civA.id, cx + 8, cy - 1);
  add('siege', civA.id, cx + 4, cy);
  add('mage', civA.id, cx + 2, cy);
  add('paladin', civA.id, cx + 8, cy);
  add('warship', civA.id, cx + 6, cy + 1);
  add('airship', civA.id, cx + 6, cy - 2);

  add('soldier', civB.id, cx + 10, cy - 1);
  add('archer', civB.id, cx + 10, cy + 1);
  add('warship', civB.id, cx + 7, cy + 3);

  add('dragon', null, cx + 11, cy + 5, { hp: 300, maxHp: 300, attack: 25 });
  add('soldier', null, cx - 9, cy + 3, { isRaider: true, hp: 80, maxHp: 80, attack: 14 });

  // Mark tiles dirty so census rebuilds cleanly
  w.markTileDirty?.(cx, cy);

  for (let step = 0; step < 30; step++) {
    stepUnitsRealtime(w, 0.2);
  }
  return hashWorldUnitsAndCivs(w, bounds);
}

describe('units.ts split replay equivalence & public export contract', () => {
  it('preserves all public exports from src/sim/units.ts', () => {
    expect(typeof CARGO_SHIP_RETRY_S).toBe('number');
    expect(typeof SCAN_HOLD_BASE_S).toBe('number');
    expect(typeof BRIDGE_HOLD_MAX_SEC).toBe('number');
    expect(typeof UNIT_BRIDGE_WAIT_MAX_SEC).toBe('number');
    expect(typeof isUnitGarrisoned).toBe('function');
    expect(typeof getEffectiveMilitaryStance).toBe('function');
    expect(typeof isVillagerWorkSite).toBe('function');
    expect(typeof stepHunter).toBe('function');
    expect(typeof noteUnitSpawned).toBe('function');
    expect(typeof getBlueprintScanCountForTests).toBe('function');
    expect(typeof stepUnitsRealtime).toBe('function');
  });

  it('produces identical deterministic replay hash on living_pantheon seed 2026', () => {
    const h1 = runLivingPantheonReplay();
    const h2 = runLivingPantheonReplay();
    expect(h1).toBe(h2);
    // Golden hash updated for sanitation/recycling rebalance (AI utility priority, landfill fallback, and wider truck collection reach; previously '24de8d8e495dd105' from Economy Phase 2)
    expect(h1).toBe('1056be7697a75b7f');
  });

  it('produces identical deterministic replay hash on multi-role arena (all unit roles)', () => {
    const h1 = runMultiRoleArenaReplay();
    const h2 = runMultiRoleArenaReplay();
    expect(h1).toBe(h2);
    // Golden hash updated for killer XP timing: a shooter's XP (and any rank-up) now arrives when its shot lands, so xp, hp
    // and maxHp differ while arrows are in the air. Checked: with the XP forced to arrive at once the old hash
    // ('2133b81739b56315', Wave 3 idle/backoff rest timers on unrouted ferry and festival parade_float) comes back.
    expect(h1).toBe('599efa1c76f2e5d0');
  });
});
