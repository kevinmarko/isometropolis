/**
 * Idle polls: soldiers, fire engines and medic carts used to scan every unit or a few thousand tiles on EVERY frame to
 * look for something to act on, and almost always found nothing (profile: ~55% of stepRealtime). After an empty scan a
 * unit now holds off repeating it for SCAN_HOLD_BASE_S..+0.09 s of sim time (units.ts, "Idle-poll throttle").
 *
 * What must stay true: a hold is always shorter than the engine's largest 0.25 s step, so callers stepping at that size
 * (most tests) still scan every step; spawning any unit ends every hold (a new dragon or raider is noticed at once);
 * only a MISS is held, so a unit that has a target keeps picking the nearest one
 * every frame; and the shared museum / cathedral list the AI tick passes to curation gives the answer each civ's own
 * whole-map scan gave.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { collectCuratableLandmarkTiles, recomputeCurationState } from '../sim/tourism.ts';
import { SCAN_HOLD_BASE_S, stepUnitsRealtime } from '../sim/units.ts';
import { MAP_SIZE, type UnitAgent } from '../types.ts';

const DT = 1 / 60;
const CX = 100;
const CY = 100;

let world: WorldState;

beforeAll(() => {
  world = new WorldState('living_pantheon', 2026);
});

/** All flat, unowned land with nothing built; civ 1 and civ 2 at war; no units. */
function resetArena(): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.ownerCivId = null;
      t.structure = 'none';
      t.zone = 'none';
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.onFire = 0;
      t.plagueTimer = 0;
      t.blockaded = false;
      t.drawbridgeOpen = false;
    }
  }
  world.units = [];
  const [a, b] = world.civs;
  a.relations[b.id] = 'war';
  b.relations[a.id] = 'war';
}

function spawn(role: UnitAgent['role'], civId: number, x: number, y: number, extra: Partial<UnitAgent> = {}): UnitAgent {
  return world.spawnUnit({
    role,
    civId,
    x,
    y,
    tx: x,
    ty: y,
    state: 'idle',
    homeX: Math.floor(x),
    homeY: Math.floor(y),
    carryType: 'none',
    carryAmount: 0,
    hp: 100,
    maxHp: 100,
    attack: 10,
    cooldown: 0,
    era: 2,
    animPhase: 0,
    stateTimer: 0,
    ...extra,
  });
}

/** A foe that stays where it is: an idle villager with a long timer (it still counts as a hostile unit at war). */
function spawnStillFoe(civId: number, x: number, y: number): UnitAgent {
  return spawn('villager', civId, x, y, { stateTimer: 1000 });
}

const aimedAt = (u: UnitAgent, foe: UnitAgent): boolean => Math.hypot(u.tx - foe.x, u.ty - foe.y) < 1e-6;

describe('idle-poll throttle: soldiers looking for a foe', () => {
  beforeEach(resetArena);

  it('the hold is shorter than the engine\'s largest step (0.25 s), so big steps never skip a scan', () => {
    expect(SCAN_HOLD_BASE_S + 3 * 0.03).toBeLessThan(0.25);
  });

  it('after an empty scan, a foe that walks into range is noticed within the hold, not instantly', () => {
    const [civ1, civ2] = world.civs;
    const cav = spawn('cavalry', civ1.id, CX + 0.5, CY + 0.5);
    const foe = spawnStillFoe(civ2.id, CX + 60.5, CY + 0.5); // far outside any scan radius
    stepUnitsRealtime(world, DT); // nothing in range: the miss is recorded
    foe.x = CX + 6.5; // it moves in (no spawn happens)

    for (let i = 0; i < 4; i++) stepUnitsRealtime(world, DT); // 0.07 s: still holding
    expect(aimedAt(cav, foe)).toBe(false);

    for (let i = 0; i < 14; i++) stepUnitsRealtime(world, DT); // ~0.30 s in total: it has scanned again
    expect(aimedAt(cav, foe)).toBe(true);
  });

  it('a unit that spawns after an empty scan ends every hold: the new foe is noticed on the next step', () => {
    const [civ1, civ2] = world.civs;
    const cav = spawn('cavalry', civ1.id, CX + 0.5, CY + 0.5);
    stepUnitsRealtime(world, DT); // nobody to find: the miss is recorded
    const foe = spawnStillFoe(civ2.id, CX + 6.5, CY + 0.5); // a fresh enemy appears right next to it
    stepUnitsRealtime(world, DT);
    expect(aimedAt(cav, foe)).toBe(true);
  });

  it('stepping at the engine\'s largest substep (0.25 s) scans on every step, exactly as before', () => {
    const [civ1, civ2] = world.civs;
    const cav = spawn('cavalry', civ1.id, CX + 0.5, CY + 0.5);
    stepUnitsRealtime(world, 0.25); // miss
    const foe = spawnStillFoe(civ2.id, CX + 6.5, CY + 0.5);
    stepUnitsRealtime(world, 0.25);
    expect(aimedAt(cav, foe)).toBe(true);
  });

  it('only misses are held: a unit that has a target re-picks the nearest every frame', () => {
    const [civ1, civ2] = world.civs;
    const cav = spawn('cavalry', civ1.id, CX + 0.5, CY + 0.5);
    const far = spawnStillFoe(civ2.id, CX + 8.5, CY + 0.5);
    stepUnitsRealtime(world, DT);
    expect(aimedAt(cav, far)).toBe(true);

    const near = spawnStillFoe(civ2.id, CX + 0.5, CY + 4.5); // a closer foe shows up next frame
    stepUnitsRealtime(world, DT);
    expect(aimedAt(cav, near)).toBe(true);
  });

  it('a unit that keeps missing does not stop looking: it scans again after each hold', () => {
    const [civ1, civ2] = world.civs;
    const cav = spawn('cavalry', civ1.id, CX + 0.5, CY + 0.5);
    const foe = spawnStillFoe(civ2.id, CX + 60.5, CY + 0.5); // out of range
    for (let i = 0; i < 30; i++) stepUnitsRealtime(world, DT); // half a second of nothing
    foe.x = CX + 5.5;
    for (let i = 0; i < 15; i++) stepUnitsRealtime(world, DT); // a quarter second
    expect(aimedAt(cav, foe)).toBe(true);
  });
});

describe('idle-poll throttle: fire engines and medic carts', () => {
  beforeEach(resetArena);

  it('a fire engine notices a new fire within the hold, and at once on a 0.25 s step', () => {
    const [civ1] = world.civs;
    const engine = spawn('fire_engine', civ1.id, CX + 0.5, CY + 0.5);
    stepUnitsRealtime(world, DT); // no fire: miss
    world.tiles[CY][CX + 5].onFire = 6;
    for (let i = 0; i < 4; i++) stepUnitsRealtime(world, DT);
    expect(engine.state).not.toBe('work'); // still inside the hold
    for (let i = 0; i < 14; i++) stepUnitsRealtime(world, DT);
    expect(engine.state === 'work' || world.tiles[CY][CX + 5].onFire === 0).toBe(true);

    // Same again at the engine's largest step: no delay at all.
    resetArena();
    const engine2 = spawn('fire_engine', civ1.id, CX + 0.5, CY + 0.5);
    stepUnitsRealtime(world, 0.25);
    world.tiles[CY][CX + 5].onFire = 6;
    stepUnitsRealtime(world, 0.25);
    expect(engine2.state === 'work' || world.tiles[CY][CX + 5].onFire === 0).toBe(true);
  });

  it('a medic cart notices plague within the hold, and at once on a 0.25 s step', () => {
    const [civ1] = world.civs;
    const sick = world.tiles[CY + 6][CX];
    const cart = spawn('medic_cart', civ1.id, CX + 0.5, CY + 0.5);
    stepUnitsRealtime(world, DT);
    sick.ownerCivId = civ1.id;
    sick.plagueTimer = 20;
    for (let i = 0; i < 4; i++) stepUnitsRealtime(world, DT);
    expect(cart.state).not.toBe('work');
    for (let i = 0; i < 14; i++) stepUnitsRealtime(world, DT);
    expect(cart.state).toBe('work');
  });
});

describe('curation: one shared landmark list gives each civ its own answer', () => {
  it('recomputeCurationState with the shared museum / cathedral list equals each civ\'s own whole-map scan', () => {
    resetArena();
    const [a, b] = world.civs;
    const put = (x: number, y: number, st: 'museum' | 'cathedral', civId: number, progress: number): void => {
      const t = world.tiles[y][x];
      t.structure = st;
      t.ownerCivId = civId;
      t.buildProgress = progress;
    };
    put(60, 60, 'museum', a.id, 100);
    put(62, 60, 'cathedral', a.id, 100);
    put(64, 60, 'museum', a.id, 50); // under 80% built: not curatable
    put(66, 60, 'museum', b.id, 100); // another civ's
    put(68, 60, 'cathedral', a.id, 90);
    put(70, 60, 'museum', b.id, 79); // just under the cut-off

    const shared = collectCuratableLandmarkTiles(world.tiles);
    expect(shared).toHaveLength(6); // every museum / cathedral, whoever owns it and however far built

    const slotSummary = (civ: typeof a, list?: typeof shared): string =>
      JSON.stringify(
        recomputeCurationState(world, civ, list)
          .slots.map((s) => [s.x, s.y, s.structure, s.capacity])
          .sort()
      );

    for (const civ of [a, b]) {
      const own = slotSummary(civ); // no list: the civ scans the whole map itself
      const viaShared = slotSummary(civ, shared);
      expect(viaShared).toBe(own);
    }
    expect(JSON.parse(slotSummary(a, shared)).map((s: unknown[]) => `${s[0]},${s[1]}`)).toEqual(['60,60', '62,60', '68,60']);
    expect(JSON.parse(slotSummary(b, shared)).map((s: unknown[]) => `${s[0]},${s[1]}`)).toEqual(['66,60']);
  });
});
