/**
 * Density demand (src/sim/densityDemand.ts): painted density is a ceiling, and a per-tier push and pull decides
 * which tier a lot builds, grows into or shrinks back to.
 *
 *  - A tier-III lot mixes houses, townhouses and apartments when the demand differs from lot to lot.
 *  - A crowded, polluted block holds low-rise; a booming, connected, valuable one builds high-rise.
 *  - A tier-I zone never exceeds I; a High-Rise Ban still caps at II.
 *  - Growth and shrinking have hysteresis, so a building never flips back and forth.
 *  - Everything is deterministic for a seeded world.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { MULTI_TICK_SIM_TIMEOUT_MS } from './support/timeouts.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { getStructureDensityTier } from '../sim/constants.ts';
import { invalidateDesirabilityCache, type DesirabilityInputs } from '../sim/desirability.ts';
import {
  DENSITY_DECLINE_DEMAND_CEILING,
  TIER_DECLINE_MARGIN,
  TIER_UPGRADE_MARGIN,
  chooseTierByDemand,
  densityDeclinePressure,
  shouldDensityDecline,
  tallyTierMix,
  tierNets,
  upgradeTarget,
} from '../sim/densityDemand.ts';
import type { StructureType, Tile, ZoneCategory, ZoneDensity } from '../types.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';

const NEUTRAL: DesirabilityInputs = {
  landValue: 50,
  pollution: 5,
  noise: 5,
  crime: 5,
  blight: 0,
  transit: 30,
  education: 20,
  health: 40,
  police: 40,
  fire: 40,
  jobAccess: 50,
  customerAccess: 50,
  workerAccess: 50,
  freightAccess: 30,
  demand: 50,
};
const EMPTY_MIX = [0, 0, 0] as const;

/** Share of tier I / II / III chosen over evenly spaced rolls. */
function pickShares(nets: readonly number[], allowed: ZoneDensity): [number, number, number] {
  const n = 400;
  const counts = [0, 0, 0];
  for (let i = 0; i < n; i++) counts[chooseTierByDemand((i + 0.5) / n, nets, allowed) - 1]++;
  return [counts[0] / n, counts[1] / n, counts[2] / n];
}

describe('per-tier net demand (push and pull)', () => {
  it('a booming, connected, valuable block wants high-rise', () => {
    const nets = tierNets(
      'residential',
      { ...NEUTRAL, landValue: 88, jobAccess: 90, transit: 80, health: 90, police: 90, fire: 90, demand: 85 },
      EMPTY_MIX,
      EMPTY_MIX,
      3
    );
    expect(nets[2]).toBeGreaterThan(nets[1]);
    expect(nets[2]).toBeGreaterThan(nets[0]);
    expect(pickShares(nets, 3)[2]).toBeGreaterThan(0.75);
  });

  it('a crowded, polluted block holds low-rise even when painted III', () => {
    const nets = tierNets(
      'residential',
      { ...NEUTRAL, landValue: 45, pollution: 85, noise: 75, crime: 40, blight: 30, transit: 10, demand: 55 },
      EMPTY_MIX,
      EMPTY_MIX,
      3
    );
    expect(nets[2]).toBeLessThan(nets[1]);
    expect(nets[2]).toBeLessThan(nets[0]);
    const shares = pickShares(nets, 3);
    expect(shares[2]).toBeLessThan(0.05);
    expect(shares[0] + shares[1]).toBeGreaterThan(0.95);
  });

  it('cheap, quiet land at the edge of town stays low-rise; soft demand pulls every tier down toward I', () => {
    const edge = tierNets(
      'residential',
      { ...NEUTRAL, landValue: 25, jobAccess: 10, transit: 0, demand: 30 },
      EMPTY_MIX,
      EMPTY_MIX,
      3
    );
    expect(pickShares(edge, 3)[0]).toBeGreaterThan(0.6);
  });

  it('too many towers already pushes the next one away; an under-represented tier pulls', () => {
    const inputs = { ...NEUTRAL, landValue: 80, jobAccess: 80, transit: 70, health: 70, police: 70, fire: 70, demand: 65 };
    const fresh = tierNets('residential', inputs, EMPTY_MIX, EMPTY_MIX, 3);
    const towerTown = tierNets('residential', inputs, [1, 2, 60], [5, 5, 200], 3);
    expect(towerTown[2]).toBeLessThan(fresh[2] - 8);
    expect(towerTown[0]).toBeGreaterThan(fresh[0]);
    expect(towerTown[1]).toBeGreaterThan(fresh[1]);
  });

  it('a tier II lot only chooses between I and II; a tier I lot is always I', () => {
    const inputs = { ...NEUTRAL, landValue: 85, jobAccess: 90, transit: 80, demand: 85 };
    const two = tierNets('residential', inputs, EMPTY_MIX, EMPTY_MIX, 2);
    expect(two[2]).toBe(Number.NEGATIVE_INFINITY);
    expect(pickShares(two, 2)[2]).toBe(0);
    const one = tierNets('residential', inputs, EMPTY_MIX, EMPTY_MIX, 1);
    expect(pickShares(one, 1)).toEqual([1, 0, 0]);
  });

  it('a mid-quality III lot yields a believable mix, not all one tier', () => {
    const nets = tierNets('residential', { ...NEUTRAL, landValue: 62, jobAccess: 65, transit: 55, demand: 55 }, EMPTY_MIX, EMPTY_MIX, 3);
    const shares = pickShares(nets, 3);
    expect(shares.filter((s) => s > 0.1).length).toBeGreaterThanOrEqual(2);
  });

  it('commercial and industrial zones use the same machinery with their own access terms', () => {
    const hub = tierNets('industrial', { ...NEUTRAL, freightAccess: 95, workerAccess: 90, landValue: 60, fire: 80, demand: 80 }, EMPTY_MIX, EMPTY_MIX, 3);
    const remote = tierNets('industrial', { ...NEUTRAL, freightAccess: 5, workerAccess: 10, landValue: 30, demand: 40 }, EMPTY_MIX, EMPTY_MIX, 3);
    expect(hub[2] - hub[0]).toBeGreaterThan(remote[2] - remote[0] + 10);
    const downtown = tierNets('commercial', { ...NEUTRAL, customerAccess: 95, transit: 80, landValue: 85, police: 80, demand: 80 }, EMPTY_MIX, EMPTY_MIX, 3);
    expect(downtown[2]).toBeGreaterThan(downtown[0]);
  });
});

describe('hysteresis: buildings move one tier at a time and never flip back', () => {
  it('upgrading needs a clear lead; shrinking needs a wider one; and an upgrade never meets its own decline', () => {
    expect(TIER_DECLINE_MARGIN).toBeGreaterThan(TIER_UPGRADE_MARGIN);
    expect(upgradeTarget([0, TIER_UPGRADE_MARGIN - 1, 0], 1, 3)).toBe(1);
    expect(upgradeTarget([0, TIER_UPGRADE_MARGIN, 0], 1, 3)).toBe(2);
    // One step at a time, even when tier III is far ahead.
    expect(upgradeTarget([0, 5, 90], 1, 3)).toBe(1);
    expect(upgradeTarget([0, 50, 90], 2, 3)).toBe(3);
    // Never above what the lot allows.
    expect(upgradeTarget([0, 50, 90], 3, 2)).toBe(2);
    expect(shouldDensityDecline([TIER_DECLINE_MARGIN - 1, 0, 0], 2, 40)).toBe(false);
    expect(shouldDensityDecline([TIER_DECLINE_MARGIN, 0, 0], 2, 40)).toBe(true);
    expect(shouldDensityDecline([0, 0, 0], 1, 40)).toBe(false);

    // For any nets: after the upgrade a building would take, the same nets never ask it to shrink straight back.
    const steps = [-30, -14, -8, 0, 8, 14, 30];
    for (const a of steps) {
      for (const b of steps) {
        for (const c of steps) {
          const nets = [a, b, c];
          for (const cur of [1, 2] as const) {
            const next = upgradeTarget(nets, cur, 3);
            if (next > cur) expect(shouldDensityDecline(nets, next, 40)).toBe(false);
          }
        }
      }
    }
  });

  it('a city short of space never shrinks buildings for density reasons', () => {
    const nets = [40, 0, 0];
    expect(shouldDensityDecline(nets, 2, DENSITY_DECLINE_DEMAND_CEILING - 1)).toBe(true);
    expect(shouldDensityDecline(nets, 2, DENSITY_DECLINE_DEMAND_CEILING)).toBe(false);
    expect(densityDeclinePressure(nets, 2)).toBe(40);
    expect(densityDeclinePressure(nets, 1)).toBe(0);
  });

  it('the pick is deterministic for a given roll', () => {
    const nets = tierNets('residential', { ...NEUTRAL, landValue: 62, jobAccess: 65, transit: 55 }, EMPTY_MIX, EMPTY_MIX, 3);
    for (const roll of [0, 0.13, 0.5, 0.77, 0.999]) {
      expect(chooseTierByDemand(roll, nets, 3)).toBe(chooseTierByDemand(roll, nets, 3));
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Live world

function flatWorld(seed: number): WorldState {
  const world = cachedWorldFromKey(`living_pantheon:${seed}`, () => new WorldState('living_pantheon', seed));
  world.infiniteMana = true;
  const civ = world.getChosenCiv();
  civ.autoBuild = false;
  civ.era = 3;
  civ.educationLevel = 68;
  for (let y = 20; y < 90; y++) {
    for (let x = 20; x < 90; x++) {
      const t = world.tiles[y][x];
      t.elevation = 1;
      t.terrain = 'grass';
      t.moisture = 75;
      t.fertility = 50;
      t.structure = 'none';
      t.zone = 'none';
      t.zoneDensity = 1;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.ownerCivId = civ.id;
      t.historic = false;
      t.buildProgress = 0;
    }
  }
  return world;
}

function put(world: WorldState, x: number, y: number, st: StructureType, extra: Partial<Tile> = {}): Tile {
  const t = world.tiles[y][x];
  t.structure = st;
  t.buildProgress = 100;
  t.level = 1;
  t.ownerCivId = world.getChosenCiv().id;
  Object.assign(t, extra);
  return t;
}

const COLS = 16;
const ROWS = 4;

/** A road-fronted residential strip; `rich` adds services, jobs and transit-adjacent offices around it. */
function strip(seed: number, density: ZoneDensity, rich: boolean, opts: { smoke?: boolean; ban?: boolean } = {}) {
  const world = flatWorld(seed);
  const civ = world.getChosenCiv();
  civ.population = 400;
  civ.residents = 400;
  civ.food = civ.wood = civ.stone = civ.gold = civ.knowledge = 5000;
  const ox = 40;
  const oy = 40;
  put(world, ox, oy - 2, 'town_hall');
  put(world, ox + 2, oy - 2, 'power_plant');
  for (let dx = -1; dx <= COLS; dx++) put(world, ox + dx, oy - 1, 'road', { roadStyle: 'street', waterPipe: true });
  if (opts.ban) {
    world.districts = [
      {
        id: 1,
        civId: civ.id,
        name: 'Low Rise Quarter',
        color: '#d97706',
        specialization: 'general',
        policies: { highRiseBan: true, ecoDistrict: false, freeTransitPass: false, taxRelief: false },
        archTheme: 'brick_art_deco',
      },
    ];
  }
  for (let dy = 0; dy < ROWS; dy++) {
    for (let dx = 0; dx < COLS; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      t.zone = 'residential' as ZoneCategory;
      t.zoneDensity = density;
      t.landValue = 60;
      if (opts.ban) t.districtId = 1;
    }
  }
  if (rich) {
    put(world, ox + 4, oy - 2, 'university');
    put(world, ox + 6, oy - 2, 'hospital');
    put(world, ox + 8, oy - 2, 'police_station');
    put(world, ox + 10, oy - 2, 'fire_station');
    for (let dx = 0; dx < COLS; dx++) {
      put(world, ox + dx, oy + ROWS + 2, 'office_tower');
      put(world, ox + dx, oy + ROWS + 4, 'factory');
    }
  }
  if (opts.smoke) {
    for (let dx = 0; dx < COLS; dx++) {
      put(world, ox + dx, oy + ROWS, 'factory');
      put(world, ox + dx, oy + ROWS + 1, 'factory');
    }
    for (let dx = 0; dx < COLS; dx += 3) put(world, ox + dx, oy + ROWS + 2, 'power_plant');
  }
  evaluateCitySystems(world);
  invalidateDesirabilityCache();
  return { world, ox, oy };
}

function builtStructures(world: WorldState, ox: number, oy: number): StructureType[] {
  const out: StructureType[] = [];
  for (let dy = 0; dy < ROWS; dy++) {
    for (let dx = 0; dx < COLS; dx++) {
      const t = world.tiles[oy + dy][ox + dx];
      if (t.structure !== 'none') out.push(t.structure);
    }
  }
  return out;
}

async function runTicks(world: WorldState, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    world.stepWorldTick();
    await yieldToEventLoop(); // keep worker RPC alive across 20-60 tick runs under load (support/eventLoop.ts)
  }
}

describe('painted density is a ceiling; demand picks the tier', () => {
  it('a tier-III zone in a well-served neighbourhood mixes houses, townhouses and apartments', async () => {
    const { world, ox, oy } = strip(7001, 3, true);
    await runTicks(world, 30);
    const built = builtStructures(world, ox, oy);
    const kinds = new Set(built);
    expect(built.length).toBeGreaterThan(20);
    expect(kinds.has('apartment')).toBe(true);
    expect(kinds.has('house') || kinds.has('townhouse') || kinds.has('villa')).toBe(true);
    const tiers = new Set(built.map((s) => getStructureDensityTier(s)));
    expect(tiers.size).toBeGreaterThanOrEqual(2);
  }, MULTI_TICK_SIM_TIMEOUT_MS);

  it('a tier-I zone never builds above I, even in a rich neighbourhood', async () => {
    const { world, ox, oy } = strip(7002, 1, true);
    await runTicks(world, 25);
    const built = builtStructures(world, ox, oy);
    expect(built.length).toBeGreaterThan(10);
    for (const s of built) expect(['house', 'villa']).toContain(s);
  }, MULTI_TICK_SIM_TIMEOUT_MS);

  it('a tier-II zone builds I and II but never an apartment tower', async () => {
    const { world, ox, oy } = strip(7003, 2, true);
    await runTicks(world, 25);
    const built = builtStructures(world, ox, oy);
    expect(built.length).toBeGreaterThan(10);
    expect(built).not.toContain('apartment');
    expect(built.some((s) => s === 'townhouse')).toBe(true);
  }, MULTI_TICK_SIM_TIMEOUT_MS);

  it('a High-Rise Ban still caps a tier-III zone at II', async () => {
    const { world, ox, oy } = strip(7004, 3, true, { ban: true });
    await runTicks(world, 25);
    const built = builtStructures(world, ox, oy);
    expect(built.length).toBeGreaterThan(10);
    expect(built).not.toContain('apartment');
  }, MULTI_TICK_SIM_TIMEOUT_MS);

  it('a polluted block between factories builds fewer towers than the same strip in clean air', async () => {
    const clean = strip(7005, 3, true);
    const smoky = strip(7005, 3, true, { smoke: true });
    await runTicks(clean.world, 30);
    await runTicks(smoky.world, 30);
    const towers = (w: WorldState, ox: number, oy: number): number => builtStructures(w, ox, oy).filter((s) => s === 'apartment').length;
    expect(towers(smoky.world, smoky.ox, smoky.oy)).toBeLessThan(towers(clean.world, clean.ox, clean.oy));
  }, MULTI_TICK_SIM_TIMEOUT_MS);

  it('a well-served block builds more towers than a bare one', async () => {
    const bare = strip(7006, 3, false);
    const rich = strip(7006, 3, true);
    await runTicks(bare.world, 30);
    await runTicks(rich.world, 30);
    const towers = (w: WorldState, ox: number, oy: number): number => builtStructures(w, ox, oy).filter((s) => s === 'apartment').length;
    expect(towers(rich.world, rich.ox, rich.oy)).toBeGreaterThan(towers(bare.world, bare.ox, bare.oy));
  }, MULTI_TICK_SIM_TIMEOUT_MS);

  it('buildings that fit the demand are left alone: nothing flickers between tiers tick to tick', async () => {
    const { world, ox, oy } = strip(7007, 3, true);
    await runTicks(world, 25);
    const snapshot = (): string => builtStructures(world, ox, oy).join(',');
    const settled = snapshot();
    // Changes can still happen (the city keeps growing), but a settled block must not churn every tick.
    let changes = 0;
    let prev = settled;
    for (let i = 0; i < 12; i++) {
      world.stepWorldTick();
      await yieldToEventLoop();
      const now = snapshot();
      if (now !== prev) changes++;
      prev = now;
    }
    expect(changes).toBeLessThanOrEqual(6);
  }, MULTI_TICK_SIM_TIMEOUT_MS);

  it('the same seed gives the same mix of buildings', async () => {
    const a = strip(7008, 3, true);
    const b = strip(7008, 3, true);
    await runTicks(a.world, 20);
    await runTicks(b.world, 20);
    expect(builtStructures(a.world, a.ox, a.oy)).toEqual(builtStructures(b.world, b.ox, b.oy));
  }, MULTI_TICK_SIM_TIMEOUT_MS);

  it('the city-wide tier mix counts finished buildings by tier and zone', () => {
    const { world } = strip(7009, 3, false);
    const a = put(world, 60, 60, 'house', { zone: 'residential' });
    const b = put(world, 61, 60, 'townhouse', { zone: 'residential' });
    const c = put(world, 62, 60, 'apartment', { zone: 'residential' });
    const d = put(world, 63, 60, 'emporium', { zone: 'commercial' });
    const e = put(world, 64, 60, 'house', { zone: 'residential', buildProgress: 50 });
    const mix = tallyTierMix([a, b, c, d, e]);
    expect(mix.residential).toEqual([1, 1, 1]);
    expect(mix.commercial).toEqual([0, 0, 1]);
    expect(mix.industrial).toEqual([0, 0, 0]);
  });
});
