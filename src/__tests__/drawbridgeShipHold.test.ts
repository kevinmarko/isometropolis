/**
 * A ship opens the drawbridge it is coming to and waits short of it until the leaves are up, so it never sails through
 * a closed deck; and it never waits forever.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { clearDrawbridgeLiftPhases, setDrawbridgeLiftPhase } from '../render3d/dynamic/drawbridgeState.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { BRIDGE_HOLD_MAX_SEC, stepUnitsRealtime } from '../sim/units.ts';
import { MAP_SIZE, type Tile, type UnitAgent } from '../types.ts';

const DT = 1 / 60;
/** The bridge crosses the pond north-south in this column; the ship sails east along row 33. */
const BX = 38;
const ROW = 33;
/** Half a cargo ship (tiles) and half the deck: further west than this its bow is still clear of the bridge. */
const HULL_HALF = 1.24;
const DECK_HALF = 0.37;
const BOW_LIMIT = BX + 0.5 - DECK_HALF - HULL_HALF;

function setSt(world: WorldState, x: number, y: number, st: Tile['structure'], civId: number): Tile {
  const t = world.tiles[y][x];
  t.ownerCivId = civId;
  t.structure = st;
  t.structureEra = 2;
  t.level = 1;
  t.maxHp = STRUCTURE_DEFS[st].maxHp;
  t.hp = t.maxHp;
  t.buildProgress = 100;
  return t;
}

/** All land but a pond x 30..45, y 30..35, civ 1's cargo seaport on its west shore and a partner dock on the east. */
function channelWorld(shipX = 32.5): { world: WorldState; ship: UnitAgent; span: Tile[] } {
  const world = new WorldState('living_pantheon', 2026);
  world.infiniteMana = true;
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      const pond = x >= 30 && x <= 45 && y >= 30 && y <= 35;
      t.elevation = pond ? 0 : 1;
      t.terrain = pond ? 'water' : 'grass';
      t.ownerCivId = null;
      t.structure = 'none';
      t.buildProgress = 100;
      t.blockaded = false;
      t.drawbridgeOpen = false;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  const [civ1, civ2] = world.civs;
  civ1.relations[civ2.id] = 'trade';
  civ2.relations[civ1.id] = 'trade';
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const t = setSt(world, 28 + dx, 32 + dy, 'cargo_seaport', civ1.id);
      t.multiTileOrigin = { x: 28, y: 32 };
      t.multiTileSize = { w: 2, h: 2 };
    }
  }
  setSt(world, 46, ROW, 'dock', civ2.id);
  const span: Tile[] = [];
  for (let y = 30; y <= 35; y++) {
    const t = setSt(world, BX, y, 'drawbridge', civ1.id);
    t.bridgeKind = 'drawbridge';
    t.bridgeGroupId = 5;
    span.push(t);
  }
  world.units = [];
  const ship = world.spawnUnit({
    role: 'cargo_ship',
    civId: civ1.id,
    x: shipX,
    y: ROW + 0.5,
    tx: shipX,
    ty: ROW + 0.5,
    state: 'move',
    homeX: 28,
    homeY: 32,
    carryType: 'gold',
    carryAmount: 0,
    hp: 150,
    maxHp: 150,
    attack: 0,
    cooldown: 0,
    era: 2,
    animPhase: 0,
    stateTimer: 0,
  });
  ship.railDestX = 45;
  ship.railDestY = ROW;
  return { world, ship, span };
}

const publish = (span: Tile[], phase: number): void => span.forEach((t) => setDrawbridgeLiftPhase(t.x, t.y, phase));

/** Runs the sim with the leaves slewing like KineticInfra3D does: 0.42 a real second, whatever the game speed. */
function sail(world: WorldState, span: Tile[], ship: UnitAgent, speed: number, realSeconds: number) {
  let phase = 0;
  let worstUnraised = 0;
  let furthest = 0; // the ship turns for home after the dock
  for (let i = 0; i < realSeconds * 60; i++) {
    stepUnitsRealtime(world, DT * speed);
    const target = span[3].drawbridgeOpen ? 1 : 0;
    phase = target > phase ? Math.min(target, phase + 0.42 * DT) : Math.max(target, phase - 0.42 * DT);
    publish(span, phase);
    furthest = Math.max(furthest, ship.x);
    if (phase < 0.95 && furthest < BX + 0.5) worstUnraised = Math.max(worstUnraised, ship.x);
  }
  return { worstUnraised, furthest };
}

describe('ships wait for a drawbridge to rise', () => {
  afterEach(() => clearDrawbridgeLiftPhases());

  for (const speed of [1, 2, 3.6]) {
    it(`keeps its bow out of the bridge until the leaves are up, then sails through (game speed ${speed}x)`, () => {
      const { world, ship, span } = channelWorld();
      publish(span, 0);
      const { worstUnraised, furthest } = sail(world, span, ship, speed, 12);
      expect(worstUnraised).toBeGreaterThan(32.5);
      expect(worstUnraised).toBeLessThan(BOW_LIMIT);
      expect(furthest).toBeGreaterThan(BX + 2);
    });
  }

  it('opens every tile of the span together', () => {
    const { world, span } = channelWorld();
    for (let i = 0; i < 300 && !span[3].drawbridgeOpen; i++) stepUnitsRealtime(world, DT);
    expect(span.every((t) => t.drawbridgeOpen)).toBe(true);
  });

  it('with no 3D view animating the leaves it still pauses, then goes through', () => {
    const { world, ship } = channelWorld();
    let waited = 0;
    let last = ship.x;
    for (let i = 0; i < 12 * 60; i++) {
      stepUnitsRealtime(world, DT);
      if (ship.x === last && ship.x > 34) waited++;
      last = ship.x;
    }
    expect(waited * DT).toBeGreaterThan(1);
    expect(waited * DT).toBeLessThan(3);
    expect(ship.x).toBeGreaterThan(BX + 2);
  });

  it('gives up waiting if the animation stops with the leaves down', () => {
    const { world, ship, span } = channelWorld();
    publish(span, 0); // never changes again
    for (let i = 0; i < 4 * 60; i++) stepUnitsRealtime(world, DT);
    expect(ship.x).toBeLessThan(BOW_LIMIT);
    for (let i = 0; i < (BRIDGE_HOLD_MAX_SEC + 6) * 60; i++) stepUnitsRealtime(world, DT);
    expect(ship.x).toBeGreaterThan(BX + 2);
  });

  it('sails on at once when the bridge it is waiting for is demolished', () => {
    const { world, ship, span } = channelWorld();
    publish(span, 0);
    for (let i = 0; i < 4 * 60; i++) stepUnitsRealtime(world, DT);
    const heldAt = ship.x;
    for (const t of span) t.structure = 'none';
    for (let i = 0; i < 180; i++) stepUnitsRealtime(world, DT);
    expect(ship.x).toBeGreaterThan(heldAt + 2);
    expect(span.some((t) => t.drawbridgeOpen)).toBe(false);
  });

  it('closes again when the waiting ship is lost', () => {
    const { world, ship, span } = channelWorld();
    publish(span, 0);
    for (let i = 0; i < 4 * 60; i++) stepUnitsRealtime(world, DT);
    ship.hp = 0;
    stepUnitsRealtime(world, DT);
    stepUnitsRealtime(world, DT);
    expect(span.some((t) => t.drawbridgeOpen)).toBe(false);
  });

  it('a moored ship a few tiles off does not prop the bridge open', () => {
    const { world, ship, span } = channelWorld(BX + 0.5 - 2.6);
    ship.state = 'idle';
    ship.stateTimer = 1000;
    for (let i = 0; i < 120; i++) stepUnitsRealtime(world, DT);
    expect(span.some((t) => t.drawbridgeOpen)).toBe(false);
  });

  it('a gunboat waits too', () => {
    const { world, ship, span } = channelWorld();
    ship.role = 'boat';
    ship.state = 'move';
    ship.tx = 44.5;
    publish(span, 0);
    for (let i = 0; i < 5 * 60; i++) stepUnitsRealtime(world, DT);
    expect(ship.x).toBeGreaterThan(33);
    expect(ship.x).toBeLessThan(BX + 0.5 - 1.2);
  });
});
