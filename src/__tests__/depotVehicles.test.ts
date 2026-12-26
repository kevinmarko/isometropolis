import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { stepUnitsRealtime } from '../sim/units.ts';
import type { StructureType, UnitAgent, UnitRole } from '../types.ts';

/**
 * Garbage trucks, dump trucks, school buses and hearses belong to a building. Without one they leave the map (and
 * earn nothing), and between jobs they really wait out their rest timer instead of searching the map every frame. Fire
 * engines, police cars and ambulances rest between patrols the same way, but never when there is a call.
 */

const X0 = 30;
const HOME = { x: 40, y: 40 };

const DEPOT: Record<string, StructureType> = {
  sanitation_truck: 'recycling_center',
  dump_truck: 'landfill',
  school_bus: 'school',
  hearse: 'cemetery',
};
const ROLES = Object.keys(DEPOT) as UnitRole[];

/** A flat, empty, owned field with a road through it and no traffic of its own. */
function field(): WorldState {
  const w = new WorldState();
  w.units = [];
  w.dayTime = 0.4; // school hours
  w.autoCycleDay = false;
  const civ = w.getChosenCiv();
  for (const row of w.tiles) {
    for (const t of row) {
      t.structure = 'none';
      t.ownerCivId = null;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.wasteLoad = 0;
      t.plagueTimer = 0;
    }
  }
  for (let y = X0; y < X0 + 20; y++) {
    for (let x = X0; x < X0 + 20; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      if (y === 41) t.structure = 'road';
    }
  }
  return w;
}

function place(w: WorldState, structure: StructureType, x = HOME.x, y = HOME.y): void {
  const t = w.tiles[y][x];
  t.structure = structure;
  t.buildProgress = 100;
}

function vehicle(w: WorldState, role: UnitRole, patch: Partial<UnitAgent> = {}): UnitAgent {
  w.spawnUnit({
    role,
    civId: w.chosenCivId,
    x: HOME.x + 0.5,
    y: HOME.y + 0.5,
    tx: HOME.x + 0.5,
    ty: HOME.y + 0.5,
    state: 'idle',
    homeX: HOME.x,
    homeY: HOME.y,
    carryType: 'none',
    carryAmount: 0,
    hp: 95,
    maxHp: 95,
    attack: 0,
    cooldown: 0,
    era: 3,
    animPhase: 0,
    stateTimer: 0,
    ...patch,
  });
  return w.units[w.units.length - 1];
}

/** Counts how many tiles are looked up while `run` runs, by watching reads of one owned tile's owner. */
function readsOf(w: WorldState, x: number, y: number, run: () => void): number {
  const t = w.tiles[y][x];
  const owner = t.ownerCivId;
  let n = 0;
  Object.defineProperty(t, 'ownerCivId', { configurable: true, enumerable: true, get: () => (n++, owner), set: () => {} });
  run();
  Object.defineProperty(t, 'ownerCivId', { configurable: true, enumerable: true, writable: true, value: owner });
  return n;
}

describe('vehicles that belong to a depot', () => {
  it.each(ROLES)('%s leaves the map when its building is gone and there is no other', (role) => {
    const w = field();
    const u = vehicle(w, role);
    stepUnitsRealtime(w, 0.05);
    expect(u.hp).toBe(0);
    expect(w.units.some((o) => o.id === u.id && o.hp > 0)).toBe(false);
  });

  it.each(ROLES)('%s moves to another building of its kind when its own is gone', (role) => {
    const w = field();
    place(w, DEPOT[role], 44, 43);
    const u = vehicle(w, role);
    stepUnitsRealtime(w, 0.05);
    expect(u.hp).toBeGreaterThan(0);
    expect([u.homeX, u.homeY]).toEqual([44, 43]);
  });

  it('a loaded truck without a depot delivers nothing', () => {
    for (const role of ['sanitation_truck', 'dump_truck'] as UnitRole[]) {
      const w = field();
      const civ = w.getChosenCiv();
      const before = [civ.gold, civ.wood, civ.stone, civ.food];
      vehicle(w, role, { carryType: 'stone', state: 'return' });
      for (let i = 0; i < 20; i++) stepUnitsRealtime(w, 0.1);
      expect([civ.gold, civ.wood, civ.stone, civ.food]).toEqual(before);
    }
  });

  it.each(ROLES)('%s rests until its timer runs out, then takes a job', (role) => {
    const w = field();
    place(w, DEPOT[role]);
    const u = vehicle(w, role, { stateTimer: 1 });
    for (let i = 0; i < 9; i++) stepUnitsRealtime(w, 0.1);
    expect(u.state).toBe('idle');
    expect([u.x, u.y]).toEqual([HOME.x + 0.5, HOME.y + 0.5]);
    for (let i = 0; i < 4; i++) stepUnitsRealtime(w, 0.1);
    expect(u.state).not.toBe('idle');
  });

  it.each(ROLES)('%s with nowhere to go waits before searching again', (role) => {
    const w = field();
    for (const row of w.tiles) for (const t of row) if (t.structure === 'road') t.structure = 'none';
    place(w, DEPOT[role]);
    const u = vehicle(w, role);
    stepUnitsRealtime(w, 0.05); // the search that finds nothing
    expect(u.state).toBe('idle');
    expect(u.stateTimer).toBeGreaterThan(1);
    const reads = readsOf(w, HOME.x + 3, HOME.y + 3, () => {
      for (let i = 0; i < 10; i++) stepUnitsRealtime(w, 0.05);
    });
    expect(reads).toBe(0);
  });
});

describe('emergency vehicles between calls', () => {
  const STATION: Record<string, StructureType> = {
    fire_engine: 'fire_station',
    police_car: 'police_station',
    medic_cart: 'hospital',
  };
  const RESPONDERS = Object.keys(STATION) as UnitRole[];

  function station(role: UnitRole, roads = true): WorldState {
    const w = field();
    if (!roads) for (const row of w.tiles) for (const t of row) if (t.structure === 'road') t.structure = 'none';
    // Police cars look around a random point near home, so give them streets all round.
    if (roads) for (let y = X0; y < X0 + 20; y++) for (let x = X0; x < X0 + 20; x++) w.tiles[y][x].structure = 'road';
    place(w, STATION[role]);
    return w;
  }

  it.each(RESPONDERS)('%s rests until its timer runs out, then patrols', (role) => {
    const w = station(role);
    const u = vehicle(w, role, { stateTimer: 1 });
    for (let i = 0; i < 9; i++) stepUnitsRealtime(w, 0.1);
    expect(u.state).toBe('idle');
    expect([u.x, u.y]).toEqual([HOME.x + 0.5, HOME.y + 0.5]);
    for (let i = 0; i < 40 && u.state === 'idle'; i++) stepUnitsRealtime(w, 0.1);
    expect(u.state).toBe('patrol');
  });

  it.each(RESPONDERS)('%s takes a short rest at the end of a patrol', (role) => {
    const w = station(role);
    const u = vehicle(w, role, { state: 'patrol', stateTimer: 3.5 });
    stepUnitsRealtime(w, 0.05); // already where it was going
    expect(u.state).toBe('idle');
    expect(u.stateTimer).toBeGreaterThanOrEqual(1);
    expect(u.stateTimer).toBeLessThanOrEqual(3);
  });

  it.each(RESPONDERS)('%s is back on patrol soon after a call, whatever was left of its response time', (role) => {
    const w = station(role);
    const u = vehicle(w, role, { state: 'return', stateTimer: 65 });
    stepUnitsRealtime(w, 0.05);
    expect(u.state).toBe('idle');
    for (let i = 0; i < 60 && u.state === 'idle'; i++) stepUnitsRealtime(w, 0.1);
    expect(u.state).toBe('patrol');
  });

  it.each(RESPONDERS)('%s with no street to patrol waits before looking again', (role) => {
    const w = station(role, false);
    const u = vehicle(w, role);
    stepUnitsRealtime(w, 0.05);
    expect(u.state).toBe('idle');
    expect(u.stateTimer).toBeGreaterThan(1);
  });

  it.each([
    ['fire_engine', 'fire_station'],
    ['fire_engine', 'fire_aviation_base'],
    ['medic_cart', 'hospital'],
    ['medic_cart', 'neighborhood_clinic'],
    ['medic_cart', 'medical_research_center'],
  ] as [UnitRole, StructureType][])('%s also patrols to a %s', (role, base) => {
    const w = station(role, false);
    place(w, base, HOME.x + 5, HOME.y);
    const u = vehicle(w, role);
    stepUnitsRealtime(w, 0.05);
    expect(u.state).toBe('patrol');
    expect(Math.floor(u.tx)).toBe(HOME.x + 5);
  });

  it('a resting fire engine still goes to a fire at once, and a resting ambulance to the sick', () => {
    for (const role of ['fire_engine', 'medic_cart'] as UnitRole[]) {
      const w = station(role);
      const u = vehicle(w, role, { stateTimer: 5 });
      const t = w.tiles[HOME.y][HOME.x + 8];
      if (role === 'fire_engine') t.onFire = 50;
      else t.plagueTimer = 50;
      for (let i = 0; i < 10; i++) stepUnitsRealtime(w, 0.1);
      expect(u.x, role).toBeGreaterThan(HOME.x + 1);
    }
  });
});

describe('idle rest timers for unrouted ferries and festival parade floats', () => {
  it('an unrouted ferry backs off when no water patrol target exists and does not search while resting', () => {
    const w = field();
    for (const row of w.tiles) {
      for (const t of row) {
        t.terrain = 'grass';
        t.elevation = 1;
      }
    }
    w.transitLines = [];
    place(w, 'ferry_terminal');
    const u = vehicle(w, 'ferry');
    stepUnitsRealtime(w, 0.05);
    expect(u.state).toBe('idle');
    expect(u.stateTimer).toBeGreaterThan(1);

    const wt = w.tiles[HOME.y][HOME.x + 5];
    wt.terrain = 'water';
    wt.elevation = 0;
    wt.structure = 'none';

    for (let i = 0; i < 10; i++) stepUnitsRealtime(w, 0.05);
    expect(u.state).toBe('idle');
    expect([u.tx, u.ty]).toEqual([HOME.x + 0.5, HOME.y + 0.5]);
    expect(u.stateTimer).toBeGreaterThan(1);
  });

  it('an unrouted ferry rests with a positive timer after reaching a patrol waypoint', () => {
    const w = field();
    w.transitLines = [];
    place(w, 'ferry_terminal');
    const wt = w.tiles[HOME.y][HOME.x + 5];
    wt.terrain = 'water';
    wt.elevation = 0;
    wt.structure = 'none';

    const u = vehicle(w, 'ferry', {
      state: 'move',
      stateTimer: 3.5,
      x: HOME.x + 5.5,
      y: HOME.y + 0.5,
      tx: HOME.x + 5.5,
      ty: HOME.y + 0.5,
    });
    stepUnitsRealtime(w, 0.05);
    expect(u.state).toBe('idle');
    expect(u.stateTimer).toBeGreaterThan(1);
  });

  it('a festival parade float backs off when no road patrol target exists and does not search while resting', () => {
    const w = field();
    for (const row of w.tiles) for (const t of row) if (t.structure === 'road') t.structure = 'none';
    const civ = w.getChosenCiv();
    civ.festivalTimer = 20;
    civ.capital = { x: HOME.x, y: HOME.y };

    const u = vehicle(w, 'parade_float');
    stepUnitsRealtime(w, 0.05);
    expect(u.state).toBe('idle');
    expect(u.stateTimer).toBeGreaterThan(1);

    w.tiles[HOME.y][HOME.x + 5].structure = 'road';
    // Watch an empty tile inside the radius-18 search (the road tile itself is read once/frame by collectSupplyHubsByCiv)
    const reads = readsOf(w, HOME.x + 3, HOME.y + 3, () => {
      for (let i = 0; i < 10; i++) stepUnitsRealtime(w, 0.05);
    });
    expect(reads).toBe(0);
    expect(u.state).toBe('idle');
    expect([u.tx, u.ty]).toEqual([HOME.x + 0.5, HOME.y + 0.5]);
    expect(u.stateTimer).toBeGreaterThan(1);
  });

  it('a festival parade float rests with a positive timer after reaching a patrol waypoint', () => {
    const w = field();
    const civ = w.getChosenCiv();
    civ.festivalTimer = 20;
    civ.capital = { x: HOME.x, y: HOME.y };

    const u = vehicle(w, 'parade_float', {
      state: 'move',
      stateTimer: 4.0,
      x: HOME.x + 5.5,
      y: HOME.y + 0.5,
      tx: HOME.x + 5.5,
      ty: HOME.y + 0.5,
    });
    stepUnitsRealtime(w, 0.05);
    expect(u.state).toBe('idle');
    expect(u.stateTimer).toBeGreaterThan(1);
  });
});
