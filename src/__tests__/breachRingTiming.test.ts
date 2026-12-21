import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import type { Civilization, Tile, UnitAgent, UnitRole, VisualEffect } from '../types.ts';
import { pendingBuildingHits, tileKey } from '../sim/war/hitHold.ts';
import { flightEnd, flightSecOf, hasStarted } from '../sim/war/shotTiming.ts';

/**
 * The BREACH! ring is the "this wall just fell" mark. The sim breaks a wall the moment the shot is FIRED, but a shell
 * takes a moment to arrive, so the ring waits for it (a timer above `maxTimer` means "not begun yet"). A blow that hits
 * at once (a sapper's blast) starts its ring at once.
 */

function arena(w: WorldState, cx: number, cy: number): void {
  for (let y = cy - 12; y <= cy + 12; y++) {
    for (let x = cx - 12; x <= cx + 12; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.zone = 'none';
      t.ownerCivId = null;
      t.resourceNode = 'none';
    }
  }
}

function declareWar(a: Civilization, b: Civilization): void {
  a.relations[b.id] = 'war';
  b.relations[a.id] = 'war';
}

function spawn(w: WorldState, civ: Civilization, role: UnitRole, x: number, y: number, extra: Partial<UnitAgent> = {}): UnitAgent {
  return w.spawnUnit({
    role,
    civId: civ.id,
    x: x + 0.5,
    y: y + 0.5,
    tx: x + 0.5,
    ty: y + 0.5,
    state: 'idle',
    homeX: x,
    homeY: y,
    carryType: 'none',
    carryAmount: 0,
    hp: 100000,
    maxHp: 100000,
    attack: 20,
    cooldown: 0,
    era: civ.era,
    animPhase: 0,
    stateTimer: 0.2,
    ...extra,
  } as Omit<UnitAgent, 'id'>);
}

/** `role` at (110, 110) ordered to attack a one-hit-point enemy wall (or gate) at (x, 110): the first blow breaches it. */
function wallSiege(role: UnitRole, structure: 'wall' | 'gate', x: number) {
  const w = new WorldState('living_pantheon', 777);
  const a = w.getChosenCiv();
  const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
  arena(w, 110, 110);
  const wall: Tile = w.tiles[110][x];
  wall.structure = structure;
  wall.ownerCivId = b.id;
  wall.buildProgress = 100;
  wall.hp = 1;
  wall.maxHp = 1;
  spawn(w, a, role, 110, 110, { orderType: 'attack_tile', orderX: x + 0.5, orderY: 110.5 });
  return { w, a, b, wall };
}

/** Steps until a BREACH! ring appears; returns it with the shot that broke the wall (if there was one in flight). */
function firstBreach(role: UnitRole, structure: 'wall' | 'gate' = 'wall', x = 113) {
  const { w, a, b, wall } = wallSiege(role, structure, x);
  let ring: VisualEffect | undefined;
  let shot: VisualEffect | undefined;
  for (let i = 0; i < 80 && !ring; i++) {
    declareWar(a, b);
    w.stepRealtime(0.05);
    shot = w.effects.find((e) => e.structHit) ?? shot;
    ring = w.effects.find((e) => e.label === 'BREACH!');
  }
  return { w, a, b, wall, ring, shot };
}

describe('the BREACH! ring waits for the shell that broke the wall', () => {
  it('a siege shell breaks the wall at once in the sim, but its ring is "not begun yet" while the shell is in the air', () => {
    const { w, wall, ring, shot } = firstBreach('siege');
    expect(shot).toBeDefined();
    expect(wall.breached).toBe(true); // the sim has broken the wall
    expect(ring).toBeDefined();
    expect(hasStarted(ring!)).toBe(false); // ...but the ring has not begun
    expect(pendingBuildingHits(w.effects).has(tileKey(wall.x, wall.y))).toBe(true);
    // it waits exactly as long as the shell flies
    expect(ring!.timer - ring!.maxTimer).toBeCloseTo(flightSecOf(shot!), 5);
  });

  it('the ring begins on the frame the shell touches down, not before', () => {
    const { w, a, b, wall, ring, shot } = firstBreach('siege');
    expect(shot).toBeDefined();
    const shotId = shot!.id;
    let waited = 0;
    for (let i = 0; i < 80; i++) {
      declareWar(a, b);
      const sh = w.effects.find((e) => e.id === shotId);
      const inAir = !!sh && pendingBuildingHits([sh]).size > 0;
      if (inAir) {
        // while the shell flies the ring has not begun
        expect(hasStarted(ring!)).toBe(false);
        waited++;
      } else {
        break; // landed (or already expired)
      }
      w.stepRealtime(0.02);
    }
    expect(waited).toBeGreaterThan(0);
    // one more frame past the touchdown and the ring is playing
    w.stepRealtime(0.05);
    expect(hasStarted(ring!)).toBe(true);
    expect(wall.breached).toBe(true);
  });

  it('a gate falls the same way: its ring waits for the shell too', () => {
    const { ring, shot } = firstBreach('siege', 'gate');
    expect(shot).toBeDefined();
    expect(hasStarted(ring!)).toBe(false);
  });

  it('a sapper blast has no flight, so its ring starts with the blast', () => {
    const { wall, ring, shot } = firstBreach('sapper', 'wall', 111);
    expect(shot).toBeUndefined();
    expect(wall.breached).toBe(true);
    expect(ring).toBeDefined();
    expect(ring!.timer).toBe(ring!.maxTimer);
    expect(hasStarted(ring!)).toBe(true);
  });
});

describe('flightSecOf: how long until a shot touches down', () => {
  it('is the flight part of the effect life, and 0 for anything that hits at once', () => {
    const arrow = { type: 'projectile' as const, x2: 4, maxTimer: 0.35 };
    expect(flightSecOf(arrow)).toBeCloseTo(0.35 * flightEnd(arrow), 6);
    const shell = { type: 'projectile' as const, projectileKind: 'shell' as const, x2: 4, maxTimer: 0.42 + 0.55 };
    expect(flightSecOf(shell)).toBeCloseTo(0.42, 6);
    expect(flightSecOf({ type: 'shockwave', maxTimer: 0.4 })).toBe(0);
    expect(flightSecOf({ type: 'spark', maxTimer: 0.3 })).toBe(0);
    expect(flightSecOf({ type: 'projectile', maxTimer: 0.3 })).toBe(0); // impact-only: no target to fly to
  });
});
