import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { incidentCategory, isRepairDepot } from '../sim/incidents.ts';
import { isMultiTilePrimary } from '../sim/constants.ts';
import { maybeStartSiegeFire, siegeRoll, stepWarRepairs } from '../sim/war/siegeDamage.ts';
import { createDefaultCrisisSettings } from '../sim/crisisSettings.ts';
import type { Tile, UnitAgent } from '../types.ts';

function allTiles(w: WorldState): Tile[] {
  return w.tiles.flat();
}

/** Owned, built, single-tile commercial buildings (primary tiles). */
function ownedShops(w: WorldState): Tile[] {
  return allTiles(w).filter(
    (t) =>
      t.ownerCivId !== null &&
      t.structure !== 'none' &&
      incidentCategory(t.structure) === 'commercial' &&
      isMultiTilePrimary(t)
  );
}

function wallTileOf(w: WorldState, civId: number, near: Tile): Tile {
  // Turn some owned empty tile into a wall (no wall exists on a fresh map).
  const t = allTiles(w).find(
    (c) => c.ownerCivId === civId && c.structure === 'none' && Math.abs(c.x - near.x) + Math.abs(c.y - near.y) > 2
  )!;
  t.structure = 'wall';
  t.hp = 100;
  t.maxHp = 100;
  return t;
}

function spawnHostile(w: WorldState, civId: number, x: number, y: number): UnitAgent {
  return w.spawnUnit({
    role: 'soldier',
    civId,
    x,
    y,
    tx: x,
    ty: y,
    state: 'idle',
    homeX: x,
    homeY: y,
    carryType: 'none',
    carryAmount: 0,
    hp: 50,
    maxHp: 50,
    attack: 5,
    cooldown: 0,
    era: 1,
    animPhase: 0,
    stateTimer: 0,
  } as Omit<UnitAgent, 'id'>);
}

/** Damaged buildings of the civ are reset to full, except the ones the test damages. */
function healAll(w: WorldState, civId: number): void {
  for (const t of allTiles(w)) if (t.ownerCivId === civId && t.hp < t.maxHp) t.hp = t.maxHp;
}

function removeDepots(w: WorldState, civId: number): void {
  for (const t of allTiles(w)) if (t.ownerCivId === civId && isRepairDepot(t.structure)) t.structure = 'house';
}

describe('siege fires', () => {
  it('siege hits start a fire when the roll is under 0.25, walls never burn', () => {
    const w = new WorldState('living_pantheon', 501);
    const shops = ownedShops(w);
    expect(shops.length).toBeGreaterThanOrEqual(2);
    const [shop, shop2] = shops;
    const inc = maybeStartSiegeFire(w, shop, 'siege', 0.2);
    expect(inc?.kind).toBe('fire');
    expect(inc?.severity).toBe(2);
    expect(maybeStartSiegeFire(w, shop2, 'siege', 0.3)).toBeNull();
    const wall = wallTileOf(w, shop.ownerCivId!, shop);
    expect(maybeStartSiegeFire(w, wall, 'siege', 0.0)).toBeNull();
    wall.structure = 'gate';
    expect(maybeStartSiegeFire(w, wall, 'dragon', 0.0)).toBeNull();
  });

  it('uses the per-role chance and severity', () => {
    const w = new WorldState('living_pantheon', 502);
    const shops = ownedShops(w);
    // mage 0.15, severity 1
    expect(maybeStartSiegeFire(w, shops[0], 'mage', 0.16)).toBeNull();
    expect(maybeStartSiegeFire(w, shops[0], 'mage', 0.14)?.severity).toBe(1);
    // soldier uses the default 0.03
    expect(maybeStartSiegeFire(w, shops[1], 'soldier', 0.05)).toBeNull();
    expect(maybeStartSiegeFire(w, shops[1], 'soldier', 0.02)?.kind).toBe('fire');
    // a fire already burning there: startIncident refuses a second one
    expect(maybeStartSiegeFire(w, shops[1], 'dragon', 0.0)).toBeNull();
  });

  it('does not burn empty lots or ruins', () => {
    const w = new WorldState('living_pantheon', 503);
    const empty = allTiles(w).find((t) => t.structure === 'none')!;
    expect(maybeStartSiegeFire(w, empty, 'siege', 0)).toBeNull();
    empty.structure = 'ruins';
    expect(maybeStartSiegeFire(w, empty, 'siege', 0)).toBeNull();
  });

  it('starts no fire with the raids crisis turned off', () => {
    const w = new WorldState('living_pantheon', 504);
    const shop = ownedShops(w)[0];
    w.crisisSettings = { ...createDefaultCrisisSettings(), raids: false };
    expect(maybeStartSiegeFire(w, shop, 'siege', 0)).toBeNull();
    w.crisisSettings = { ...createDefaultCrisisSettings(), enabled: false };
    expect(maybeStartSiegeFire(w, shop, 'siege', 0)).toBeNull();
  });

  it('siegeRoll is deterministic and in range', () => {
    expect(siegeRoll(10, 3, 4, 7)).toBe(siegeRoll(10, 3, 4, 7));
    expect(siegeRoll(10, 3, 4, 7)).toBeGreaterThanOrEqual(0);
    expect(siegeRoll(10, 3, 4, 7)).toBeLessThan(1);
    const seen = new Set<number>();
    let sum = 0;
    const n = 2000;
    for (let i = 0; i < n; i++) {
      const r = siegeRoll(i, i % 37, (i * 7) % 53, i % 11);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(1);
      seen.add(r);
      sum += r;
    }
    expect(seen.size).toBeGreaterThan(n * 0.95);
    expect(sum / n).toBeGreaterThan(0.4);
    expect(sum / n).toBeLessThan(0.6);
    expect(siegeRoll(10, 3, 4, 8)).not.toBe(siegeRoll(10, 3, 4, 7));
  });
});

describe('war repairs', () => {
  it('repairs 4% near a depot, 1% away from one, never past maxHp, never with enemies close', () => {
    const w = new WorldState('living_pantheon', 505);
    const shop = ownedShops(w)[0];
    const civId = shop.ownerCivId!;
    healAll(w, civId);
    removeDepots(w, civId);
    shop.maxHp = 1000;

    // Far from any depot: 1%.
    shop.hp = 500;
    expect(stepWarRepairs(w, civId)).toBe(1);
    expect(shop.hp).toBeCloseTo(510);

    // A depot 10 tiles away: 4%.
    const depotSpot = allTiles(w).find(
      (t) =>
        t.ownerCivId === civId &&
        t.structure === 'none' &&
        Math.hypot(t.x - shop.x, t.y - shop.y) <= 10 &&
        Math.hypot(t.x - shop.x, t.y - shop.y) >= 3
    )!;
    expect(depotSpot).toBeDefined();
    depotSpot.structure = 'water_tower';
    shop.hp = 500;
    expect(stepWarRepairs(w, civId)).toBe(1);
    expect(shop.hp).toBeCloseTo(540);

    // A depot owned by someone else does not count.
    depotSpot.ownerCivId = civId + 1000;
    shop.hp = 500;
    stepWarRepairs(w, civId);
    expect(shop.hp).toBeCloseTo(510);
    depotSpot.ownerCivId = civId;

    // Capped at maxHp.
    shop.hp = 990;
    stepWarRepairs(w, civId);
    expect(shop.hp).toBe(1000);
    expect(stepWarRepairs(w, civId)).toBe(0);

    // An enemy at war within 6 tiles blocks the repair.
    const enemyCiv = w.civs.find((c) => c.id !== civId)!;
    w.getCiv(civId)!.relations[enemyCiv.id] = 'war';
    const enemy = spawnHostile(w, enemyCiv.id, shop.x + 3.5, shop.y + 0.5);
    shop.hp = 500;
    expect(stepWarRepairs(w, civId)).toBe(0);
    expect(shop.hp).toBe(500);

    // A dead enemy does not block it.
    enemy.hp = 0;
    expect(stepWarRepairs(w, civId)).toBe(1);
    expect(shop.hp).toBeCloseTo(540);

    // An enemy further than 6 tiles does not block it.
    enemy.hp = 50;
    enemy.x = shop.x + 12.5;
    shop.hp = 500;
    expect(stepWarRepairs(w, civId)).toBe(1);

    // A unit of a civ not at war does not block it.
    w.getCiv(civId)!.relations[enemyCiv.id] = 'neutral';
    enemyCiv.relations[civId] = 'neutral';
    enemy.x = shop.x + 1.5;
    shop.hp = 500;
    expect(stepWarRepairs(w, civId)).toBe(1);

    // A raider blocks it whatever the relations.
    enemy.isRaider = true;
    shop.hp = 500;
    expect(stepWarRepairs(w, civId)).toBe(0);
  });

  it('does not repair a building that is on fire', () => {
    const w = new WorldState('living_pantheon', 506);
    const shop = ownedShops(w)[0];
    const civId = shop.ownerCivId!;
    healAll(w, civId);
    shop.maxHp = 1000;
    shop.hp = 500;
    shop.onFire = 3;
    expect(stepWarRepairs(w, civId)).toBe(0);
    expect(shop.hp).toBe(500);
  });

  it('runs fast enough on a real map', () => {
    const w = new WorldState('living_pantheon', 507);
    const civId = ownedShops(w)[0].ownerCivId!;
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) stepWarRepairs(w, civId);
    const per = (performance.now() - t0) / 20;
    expect(per).toBeLessThan(50);
  });
});

describe('repairs reach every tile of a big building', () => {
  it('a hit on the far footprint tile of a 2x1 building is repaired, not just hits on the origin', async () => {
    const { stepWarRepairs } = await import('../sim/war/siegeDamage.ts');
    const { WorldState } = await import('../sim/engine.ts');
    const w = new WorldState('living_pantheon', 4040);
    const civ = w.getChosenCiv();
    const x = 120;
    const y = 120;
    for (const u of w.units) u.hp = 0; // nobody around to block repairs
    const primary = w.tiles[y][x];
    const far = w.tiles[y][x + 1];
    for (const t of [primary, far]) {
      t.structure = 'market';
      t.ownerCivId = civ.id;
      t.maxHp = 100;
      t.hp = 100;
      t.onFire = 0;
      t.multiTileOrigin = { x, y };
    }
    primary.multiTileSize = { w: 2, h: 1 };
    far.hp = 20; // a siege engine hit the far tile only
    stepWarRepairs(w, civ.id);
    expect(far.hp).toBeGreaterThan(20);
    expect(primary.hp).toBe(100);
  });

  it('marks the tile dirty when a repair lifts a building into a lighter damage look, and not otherwise', async () => {
    const { stepWarRepairs } = await import('../sim/war/siegeDamage.ts');
    const { WorldState } = await import('../sim/engine.ts');
    const w = new WorldState('living_pantheon', 4041);
    const civ = w.getChosenCiv();
    for (const u of w.units) u.hp = 0;
    const t = w.tiles[130][130];
    t.structure = 'market';
    t.ownerCivId = civ.id;
    t.maxHp = 100;
    t.onFire = 0;
    t.multiTileOrigin = null;
    const marks: string[] = [];
    const real = w.markTileDirty.bind(w);
    w.markTileDirty = (mx: number, my: number, topo?: boolean, kind?: 'road' | 'rail' | 'full' | 'progress') => {
      if (mx === 130 && my === 130) marks.push('dirty');
      real(mx, my, topo, kind);
    };
    t.hp = 10; // bucket 2
    for (let i = 0; i < 120; i++) stepWarRepairs(w, civ.id); // 1% a step away from a depot
    expect(t.hp).toBe(100);
    // it crossed 1/3 (bucket 2 -> 1), 0.45 (battered -> unbattered), and 2/3 (bucket 1 -> 0) once each; repeated repair steps inside a tier marked nothing extra
    expect(marks.length).toBe(3);
  });
});
