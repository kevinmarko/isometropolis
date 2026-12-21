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

/* ------------------------------------------------------------------------------------------------------------- */
/* The chronicle line: it reads when the shell lands, together with the ring                                      */
/* ------------------------------------------------------------------------------------------------------------- */

const breachLines = (w: WorldState) => w.chronicle.filter((c) => c.text.includes('were breached'));

describe('the chronicle line for a breach waits for the shell', () => {
  it('a siege shell breaks the wall in the sim, but the line is written only when the shell lands, with the ring', () => {
    const { w, a, b } = wallSiege('siege', 'wall', 113);
    let firstRing = -1;
    let firstLine = -1;
    let linesWhileShellFlew = 0;
    for (let i = 0; i < 120 && firstLine < 0; i++) {
      declareWar(a, b);
      w.stepRealtime(0.02);
      const ring = w.effects.find((e) => e.label === 'BREACH!');
      if (ring && hasStarted(ring) && firstRing < 0) firstRing = i;
      if (breachLines(w).length > 0) firstLine = i;
      else if (ring && pendingBuildingHits(w.effects).size > 0) linesWhileShellFlew += breachLines(w).length;
    }
    expect(firstLine).toBeGreaterThan(0); // not in the same step the shot was fired
    expect(linesWhileShellFlew).toBe(0);
    expect(firstRing).toBeGreaterThan(0);
    expect(Math.abs(firstLine - firstRing)).toBeLessThanOrEqual(1); // line and ring begin together
    expect(breachLines(w)).toHaveLength(1);
    expect(breachLines(w)[0].focusTile).toEqual({ x: 113, y: 110 });
  });

  it('a sapper blast has no flight, so its line is written at once, in the step the wall falls', () => {
    const { w, a, b } = wallSiege('sapper', 'wall', 111);
    let firstLine = -1;
    let ringAt = -1;
    for (let i = 0; i < 120 && firstLine < 0; i++) {
      declareWar(a, b);
      w.stepRealtime(0.05);
      if (ringAt < 0 && w.effects.some((e) => e.label === 'BREACH!')) ringAt = i;
      if (breachLines(w).length > 0) firstLine = i;
    }
    expect(firstLine).toBeGreaterThanOrEqual(0);
    expect(firstLine).toBe(ringAt);
  });

  it('a world that cannot defer a line still writes it at once, so nothing is ever lost', () => {
    const { w, a, b } = wallSiege('siege', 'wall', 113);
    (w as unknown as { addChronicleLater?: unknown }).addChronicleLater = undefined;
    let ringAt = -1;
    let firstLine = -1;
    for (let i = 0; i < 120 && firstLine < 0; i++) {
      declareWar(a, b);
      w.stepRealtime(0.05);
      if (ringAt < 0 && w.effects.some((e) => e.label === 'BREACH!')) ringAt = i;
      if (breachLines(w).length > 0) firstLine = i;
    }
    expect(firstLine).toBe(ringAt);
  });
});

describe('WorldState.addChronicleLater', () => {
  const lines = (w: WorldState) => w.chronicle.map((c) => c.text);

  it('writes after the delay, and not before', () => {
    const w = new WorldState('living_pantheon', 5);
    w.addChronicleLater(0.4, 'late line', 'warn', { x: 3, y: 4 });
    expect(lines(w)).not.toContain('late line');
    w.stepDeferredResults(0.39);
    expect(lines(w)).not.toContain('late line');
    w.stepDeferredResults(0.02);
    expect(lines(w)).toContain('late line');
    expect(w.chronicle.find((c) => c.text === 'late line')).toMatchObject({ severity: 'warn', focusTile: { x: 3, y: 4 } });
  });

  it('a delay of 0 or less writes at once', () => {
    const w = new WorldState('living_pantheon', 5);
    w.addChronicleLater(0, 'now', 'info');
    w.addChronicleLater(-1, 'also now', 'info');
    expect(lines(w)).toEqual(expect.arrayContaining(['now', 'also now']));
  });

  it('lines come out in the order they were queued, even if a later one is due first', () => {
    const w = new WorldState('living_pantheon', 5);
    w.addChronicleLater(0.5, 'first', 'info');
    w.addChronicleLater(0.1, 'second', 'info');
    w.stepDeferredResults(0.2); // second is due, first is not: second waits so the news stays in order
    expect(lines(w)).not.toContain('second');
    w.stepDeferredResults(0.35);
    const order = lines(w).filter((t) => t === 'first' || t === 'second');
    expect(order).toEqual(['second', 'first']); // the chronicle lists newest first, so first was written first
  });

  it('counts down while the sim is paused too (the visual-effects clock), so a paused city never sits on a line', () => {
    const w = new WorldState('living_pantheon', 5);
    w.addChronicleLater(0.3, 'paused line', 'info');
    w.stepVisualEffectsRealtime(0.2);
    expect(lines(w)).not.toContain('paused line');
    w.stepVisualEffectsRealtime(0.2);
    expect(lines(w)).toContain('paused line');
  });
});

describe('a city or wonder taken by a shell reads when the shell lands', () => {
  function capture() {
    const w = new WorldState('living_pantheon', 777);
    const a = w.getChosenCiv();
    const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
    arena(w, 110, 110);
    const t = w.tiles[110][113];
    t.structure = 'town_hall';
    t.ownerCivId = b.id;
    t.buildProgress = 100;
    t.hp = 10;
    t.maxHp = 100;
    // a second hall far away, so this is a capture and not a capitulation
    const other = w.tiles[130][130];
    other.structure = 'town_hall';
    other.ownerCivId = b.id;
    other.buildProgress = 100;
    return { w, a, b };
  }

  it('the capture line and its ANNEXED! label both wait for the shell', async () => {
    const { w, a } = capture();
    const { handleStructureDefeatedInCombat } = await import('../sim/warfare.ts');
    const before = w.chronicle.length;
    handleStructureDefeatedInCombat(w, 113, 110, a.id, true, 0.4);
    const banner = w.effects.find((e) => e.label === 'ANNEXED!');
    expect(banner).toBeDefined();
    expect(hasStarted(banner!)).toBe(false);
    expect(banner!.timer - banner!.maxTimer).toBeCloseTo(0.4, 6);
    expect(w.chronicle.slice(0, w.chronicle.length - before).some((c) => c.text.includes('captured'))).toBe(false);
    w.stepDeferredResults(0.41);
    expect(w.chronicle.some((c) => c.text.includes('annexing its neighborhood intact'))).toBe(true);
  });

  it('a capture with no flight (landIn 0) writes its line and starts its label at once', async () => {
    const { w, a } = capture();
    const { handleStructureDefeatedInCombat } = await import('../sim/warfare.ts');
    handleStructureDefeatedInCombat(w, 113, 110, a.id, true);
    const banner = w.effects.find((e) => e.label === 'ANNEXED!');
    expect(banner && hasStarted(banner)).toBe(true);
    expect(w.chronicle.some((c) => c.text.includes('annexing its neighborhood intact'))).toBe(true);
  });
});

/* ------------------------------------------------------------------------------------------------------------- */
/* The faith a capture earns: paid when the shell lands, never lost                                               */
/* ------------------------------------------------------------------------------------------------------------- */

describe('WorldState.addFaithLater', () => {
  it('pays after the delay, and not before', () => {
    const w = new WorldState('living_pantheon', 5);
    w.faith = 100;
    w.addFaithLater(0.4, 25);
    expect(w.faith).toBe(100);
    w.stepDeferredResults(0.39);
    expect(w.faith).toBe(100);
    w.stepDeferredResults(0.02);
    expect(w.faith).toBe(125);
  });

  it('a delay of 0 or less pays at once, and the faith cap still applies', () => {
    const w = new WorldState('living_pantheon', 5);
    w.faith = w.maxFaith - 10;
    w.addFaithLater(0, 25);
    expect(w.faith).toBe(w.maxFaith);
  });

  it('counts down while the sim is paused too', () => {
    const w = new WorldState('living_pantheon', 5);
    w.faith = 100;
    w.addFaithLater(0.3, 20);
    w.stepVisualEffectsRealtime(0.2);
    expect(w.faith).toBe(100);
    w.stepVisualEffectsRealtime(0.2);
    expect(w.faith).toBe(120);
  });

  it('a save while the award is waiting pays it first, so saving never loses faith or a line', () => {
    const w = new WorldState('living_pantheon', 5);
    w.faith = 100;
    w.addFaithLater(0.4, 25);
    w.addChronicleLater(0.4, 'a waiting line', 'info');
    const saved = w.serialize();
    expect(w.faith).toBe(125); // paid at the moment of the save
    expect(w.chronicle.some((c) => c.text === 'a waiting line')).toBe(true);
    const loaded = WorldState.deserialize(saved);
    expect(loaded.faith).toBe(125); // and it is in the file
    loaded.stepDeferredResults(5); // nothing is left waiting that could pay it twice
    expect(loaded.faith).toBe(125);
  });

  it('results are delivered once each: a flush does not pay a result that was already due', () => {
    const w = new WorldState('living_pantheon', 5);
    w.faith = 100;
    w.addFaithLater(0.2, 10);
    w.stepDeferredResults(0.3);
    w.flushDeferredResults();
    expect(w.faith).toBe(110);
  });
});

describe('the faith for a capture waits for the shell, with the label and the line', () => {
  function takeCity() {
    const w = new WorldState('living_pantheon', 777);
    const a = w.getChosenCiv();
    const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
    arena(w, 110, 110);
    const t = w.tiles[110][113];
    t.structure = 'town_hall';
    t.ownerCivId = b.id;
    t.buildProgress = 100;
    t.hp = 10;
    t.maxHp = 100;
    const other = w.tiles[130][130]; // a second hall, so this is a capture and not a capitulation
    other.structure = 'town_hall';
    other.ownerCivId = b.id;
    other.buildProgress = 100;
    w.faith = 100;
    return { w, a, b };
  }

  it('a city taken by a shell pays its +25 faith on the frame the label and the line arrive', async () => {
    const { w, a } = takeCity();
    const { handleStructureDefeatedInCombat } = await import('../sim/warfare.ts');
    handleStructureDefeatedInCombat(w, 113, 110, a.id, true, 0.4);
    expect(w.faith).toBe(100); // the shell is still flying
    w.stepDeferredResults(0.39);
    expect(w.faith).toBe(100);
    expect(w.chronicle.some((c) => c.text.includes('annexing its neighborhood intact'))).toBe(false);
    w.stepDeferredResults(0.02);
    expect(w.faith).toBe(125); // faith and line together
    expect(w.chronicle.some((c) => c.text.includes('annexing its neighborhood intact'))).toBe(true);
  });

  it('a capture with no flight pays at once', async () => {
    const { w, a } = takeCity();
    const { handleStructureDefeatedInCombat } = await import('../sim/warfare.ts');
    handleStructureDefeatedInCombat(w, 113, 110, a.id, true);
    expect(w.faith).toBe(125);
  });

  it('faith goes only to the player: a rival taking a city earns the player nothing, now or later', async () => {
    const { w, b } = takeCity();
    const a = w.getChosenCiv();
    const { handleStructureDefeatedInCombat } = await import('../sim/warfare.ts');
    const t = w.tiles[110][113];
    t.ownerCivId = a.id; // the player owns it; a rival takes it
    handleStructureDefeatedInCombat(w, 113, 110, b.id, true, 0.4);
    w.stepDeferredResults(1);
    expect(w.faith).toBe(100);
  });

  it('a world that cannot defer faith still pays it at once, so an award is never lost', async () => {
    const { w, a } = takeCity();
    (w as unknown as { addFaithLater?: unknown }).addFaithLater = undefined;
    const { handleStructureDefeatedInCombat } = await import('../sim/warfare.ts');
    handleStructureDefeatedInCombat(w, 113, 110, a.id, true, 0.4);
    expect(w.faith).toBe(125);
  });

  it('a forced vassalage pays its +20 faith, and its VASSAL! label, when the shell lands', async () => {
    const w = new WorldState('living_pantheon', 777);
    const a = w.getChosenCiv();
    const b = w.civs.find((c) => c.isAlive && c.id !== a.id)!;
    w.faith = 100;
    const { subjugateVassal } = await import('../sim/warfare.ts');
    const res = subjugateVassal(w, a.id, b.id, 0.4);
    expect(res.ok).toBe(true);
    expect(w.faith).toBe(100);
    const label = w.effects.find((e) => e.label === 'VASSAL!');
    if (label) expect(hasStarted(label)).toBe(false);
    w.stepDeferredResults(0.41);
    expect(w.faith).toBe(120);
  });
});
