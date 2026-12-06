/**
 * PR #22 review F5/F16: the optimised `evaluateSpatialSupplyChain` must give exactly the results of the original
 * algorithm (kept as a test-only oracle in support/supplyChainOracle.ts).
 *
 * Every call the simulation makes is intercepted: the oracle runs first, its tile writes (stockout, retailStock,
 * landValue) are recorded and undone, then the optimised function runs on the same state. Reports and tile state
 * must match exactly, on the showcase and on an organic world. A seeded fuzz pass then blockades ports, jams roads,
 * cuts roads and rail and compares both again, hinted and unhinted, to reach branches the plain runs rarely hit
 * (blockaded imports, jammed-only routes, bypass hubs).
 */
import { describe, expect, it, vi } from 'vitest';
import type {
  CardinalDir8,
  Civilization,
  SpatialSupplyChainReport,
  StructureType,
  Tile,
  WorldContext,
} from '../types.ts';
import type { SupplyChainScanHints } from '../sim/supplyChain.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';

type EvalFn = (
  ctx: Pick<WorldContext, 'tiles' | 'districts'>,
  civ: Pick<Civilization, 'id' | 'era' | 'population'>,
  hints?: SupplyChainScanHints
) => SpatialSupplyChainReport;

const probe = vi.hoisted(() => ({
  calls: 0,
  mismatches: [] as string[],
  withStockouts: 0,
  withCommercials: 0,
  withBypass: 0,
  maxStockouts: 0,
  compare: null as null | ((args: unknown[]) => SpatialSupplyChainReport),
}));

vi.mock('../sim/supplyChain.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../sim/supplyChain.ts')>();
  return {
    ...real,
    evaluateSpatialSupplyChain: (...args: unknown[]) =>
      probe.compare ? probe.compare(args) : (real.evaluateSpatialSupplyChain as (...a: unknown[]) => SpatialSupplyChainReport)(...args),
  };
});

const { evaluateSpatialSupplyChainOracle } = await import('./support/supplyChainOracle.ts');
const realModule = await vi.importActual<typeof import('../sim/supplyChain.ts')>('../sim/supplyChain.ts');
const optimised: EvalFn = realModule.evaluateSpatialSupplyChain;
const oracle: EvalFn = evaluateSpatialSupplyChainOracle;
const { WorldState } = await import('../sim/engine.ts');
const { createShowcaseMetropolis } = await import('../sim/showcaseCity.ts');

/** Tile fields the supply chain writes. Absent and `undefined` are kept apart so state is restored exactly. */
interface TileWrites {
  stockout: Array<boolean | undefined | null>;
  retailStock: Array<number | undefined | null>;
  landValue: Array<number | undefined | null>;
}

const ABSENT = null;

function captureWrites(tiles: Tile[][]): TileWrites {
  const out: TileWrites = { stockout: [], retailStock: [], landValue: [] };
  for (const row of tiles) {
    for (const t of row) {
      out.stockout.push('stockout' in t ? t.stockout : ABSENT);
      out.retailStock.push('retailStock' in t ? t.retailStock : ABSENT);
      out.landValue.push('landValue' in t ? t.landValue : ABSENT);
    }
  }
  return out;
}

function restoreWrites(tiles: Tile[][], s: TileWrites): void {
  let i = 0;
  for (const row of tiles) {
    for (const t of row) {
      if (s.stockout[i] === ABSENT) delete t.stockout;
      else t.stockout = s.stockout[i] as boolean | undefined;
      if (s.retailStock[i] === ABSENT) delete t.retailStock;
      else t.retailStock = s.retailStock[i] as number | undefined;
      if (s.landValue[i] === ABSENT) delete t.landValue;
      else t.landValue = s.landValue[i] as number | undefined;
      i++;
    }
  }
}

/** Exact structural equality: same keys, primitives compared with Object.is (so -0, NaN and undefined count). */
function deepEqualExact(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!deepEqualExact((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  }
  return true;
}

function firstDiff(a: TileWrites, b: TileWrites, width: number): string | null {
  for (const key of ['stockout', 'retailStock', 'landValue'] as const) {
    const xs = a[key];
    const ys = b[key];
    for (let i = 0; i < xs.length; i++) {
      if (!Object.is(xs[i], ys[i])) {
        return `${key} at (${i % width}, ${Math.floor(i / width)}): oracle ${String(xs[i])} vs optimised ${String(ys[i])}`;
      }
    }
  }
  return null;
}

/**
 * The report without the fields added after the oracle was written (`problems`, per-district `cause` / `fix`). They
 * are purely additive explanations, so everything else must still match the oracle exactly.
 */
function withoutAdditiveFields(r: SpatialSupplyChainReport): SpatialSupplyChainReport {
  const { problems: _problems, ...rest } = r;
  return {
    ...rest,
    districtStatuses: r.districtStatuses.map((d) => {
      const { cause: _cause, fix: _fix, ...dRest } = d;
      return dRest;
    }),
  };
}

/** Runs the oracle and the optimised function on the same state; leaves the optimised function's writes in place. */
function compareOnce(label: string, args: Parameters<EvalFn>): SpatialSupplyChainReport {
  const [ctx, civ, hints] = args;
  const tiles = ctx.tiles;
  const before = captureWrites(tiles);
  const expected = oracle(ctx, civ, hints);
  const afterOracle = captureWrites(tiles);
  restoreWrites(tiles, before);
  const actual = optimised(ctx, civ, hints);
  const afterOptimised = captureWrites(tiles);

  probe.calls++;
  if (expected.stockoutBuildingCount > 0) probe.withStockouts++;
  probe.maxStockouts = Math.max(probe.maxStockouts, expected.stockoutBuildingCount);
  if (expected.factoryToRetailReachPct < 100 || expected.districtStatuses.some((d) => d.railOrPortBypassed)) {
    probe.withBypass++;
  }
  if (expected.districtStatuses.length > 0 || expected.stockoutBuildingCount > 0) probe.withCommercials++;

  if (!deepEqualExact(withoutAdditiveFields(actual), expected)) {
    probe.mismatches.push(`${label} civ ${civ.id}: report\n  oracle    ${JSON.stringify(expected)}\n  optimised ${JSON.stringify(actual)}`);
  } else if (actual.stockoutBuildingCount > 0 && (actual.problems?.length ?? 0) === 0) {
    probe.mismatches.push(`${label} civ ${civ.id}: ${actual.stockoutBuildingCount} stockouts but no problem was reported`);
  } else {
    const diff = firstDiff(afterOracle, afterOptimised, tiles[0]?.length ?? 0);
    if (diff) probe.mismatches.push(`${label} civ ${civ.id}: tile state ${diff}`);
  }
  return actual;
}

function resetProbe(label: () => string): void {
  probe.calls = 0;
  probe.mismatches = [];
  probe.withStockouts = 0;
  probe.withCommercials = 0;
  probe.withBypass = 0;
  probe.maxStockouts = 0;
  probe.compare = (args) => compareOnce(label(), args as Parameters<EvalFn>);
}

function hintsFor(world: InstanceType<typeof WorldState>, civId: number): SupplyChainScanHints {
  const civOwnedTiles: Tile[] = [];
  const unownedRailTiles: Tile[] = [];
  for (const row of world.tiles) {
    for (const t of row) {
      if (t.ownerCivId === civId) civOwnedTiles.push(t);
      else if (
        t.ownerCivId === null &&
        t.buildProgress >= 80 &&
        (t.structure === 'rail_track' ||
          t.structure === 'rail_bridge' ||
          t.structure === 'train_station' ||
          t.structure === 'grand_central' ||
          t.structure === 'freight_depot' ||
          t.structure === 'transit_portal' ||
          t.elevatedDeck?.kind === 'el_rail' ||
          t.tunnelTube?.kind === 'rail' ||
          Boolean(t.hasRailCrossing))
      ) {
        unownedRailTiles.push(t);
      }
    }
  }
  return { civOwnedTiles, unownedRailTiles };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seeded perturbations that push the supply chain into its rarer branches, then compares every civ. */
async function fuzzCompare(
  world: InstanceType<typeof WorldState>,
  label: string,
  rounds: number,
  seed: number
): Promise<void> {
  const rng = mulberry32(seed);
  const roads: Tile[] = [];
  const ports: Tile[] = [];
  const rails: Tile[] = [];
  const canals: Tile[] = [];
  for (const row of world.tiles) {
    for (const t of row) {
      if (t.structure === 'road' && !t.multiTileOrigin) roads.push(t);
      else if (t.structure === 'dock' || t.structure === 'cargo_seaport') ports.push(t);
      else if (t.structure === 'rail_track') rails.push(t);
      else if (t.structure === 'canal') canals.push(t);
    }
  }
  const pick = <T,>(xs: T[]): T | undefined => (xs.length > 0 ? xs[Math.floor(rng() * xs.length)] : undefined);
  for (let r = 0; r < rounds; r++) {
    await yieldToEventLoop(); // see support/eventLoop.ts
    const kind = r % 5;
    if (kind === 0) {
      for (let k = 0; k < 3; k++) {
        const p = pick(ports);
        if (p) p.blockaded = !p.blockaded;
      }
    } else if (kind === 1) {
      for (let k = 0; k < 40; k++) {
        const t = pick(roads);
        if (t) t.trafficLoad = rng() < 0.7 ? 95 : 10;
      }
    } else if (kind === 2) {
      for (let k = 0; k < 12; k++) {
        const t = pick(roads);
        if (t) t.structure = t.structure === 'road' ? 'none' : 'road';
      }
    } else if (kind === 3) {
      for (let k = 0; k < 6; k++) {
        const t = pick(rails);
        if (t) t.hasRailCrossing = !t.hasRailCrossing;
      }
      const c = pick(canals);
      if (c) c.blockaded = !c.blockaded;
    } else {
      for (let k = 0; k < 20; k++) {
        const t = pick(roads);
        if (t) t.bottleneckDelaySec = rng() < 0.5 ? 30 : 0;
      }
    }
    for (const civ of world.civs) {
      if (!civ.isAlive) continue;
      compareOnce(`${label} fuzz ${r} hinted`, [world, civ, hintsFor(world, civ.id)]);
      if (r % 3 === 0) compareOnce(`${label} fuzz ${r} unhinted`, [world, civ, undefined]);
    }
  }
}

const SYNTH_BUILDINGS: StructureType[] = [
  'farm',
  'mine',
  'lumber_camp',
  'workshop',
  'factory',
  'forge',
  'granary',
  'warehouse',
  'freight_depot',
  'market',
  'tavern',
  'bank',
  'emporium',
  'office_tower',
  'stock_exchange',
];

/**
 * Random small cities in a cleared 40x40 basin with a coast: road lattices with gaps, jams, one-way and diagonal
 * links, rival-owned road tiles, rail lines with stations and level crossings, canals, docks and seaports (some
 * blockaded), unfinished buildings, multi-tile buildings and districts. Compares both functions on each one.
 */
async function syntheticCompare(rounds: number, seed: number): Promise<{ blockadedWithHubs: number; railRounds: number }> {
  const world = new WorldState('living_pantheon', 2026);
  const civ = world.getChosenCiv();
  civ.era = 3;
  civ.population = 400;
  const rival = world.civs.find((c) => c.id !== civ.id)!;
  for (const row of world.tiles) {
    for (const t of row) {
      if (t.ownerCivId === civ.id) {
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.districtId = null;
      }
    }
  }
  const dists = [world.createDistrict(civ.id), world.createDistrict(civ.id), world.createDistrict(civ.id)];
  const x0 = 60;
  const y0 = 60;
  const N = 40;
  const rng = mulberry32(seed);
  const at = (x: number, y: number): Tile => world.tiles[y][x];
  const isLand = (x: number, y: number): boolean => at(x, y).elevation > 0;
  const free2x2 = (x: number, y: number): boolean => {
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        if (at(x + dx, y + dy).structure !== 'none') return false;
      }
    }
    return true;
  };
  let blockadedWithHubs = 0;
  let railRounds = 0;

  for (let r = 0; r < rounds; r++) {
    await yieldToEventLoop(); // see support/eventLoop.ts
    // Reset the basin: water on the west edge, grass elsewhere, everything owned by the player.
    for (let y = y0; y < y0 + N; y++) {
      for (let x = x0; x < x0 + N; x++) {
        const t = at(x, y);
        const water = x < x0 + 4 || (x < x0 + 7 && y > y0 + 30);
        t.elevation = water ? 0 : 1;
        t.terrain = water ? (x < x0 + 2 ? 'deep_water' : 'water') : 'grass';
        t.ownerCivId = civ.id;
        t.structure = 'none';
        t.zone = 'none';
        t.buildProgress = 100;
        t.roadStyle = undefined;
        t.roadDir = undefined;
        t.diagEdges = undefined;
        t.elevatedDeck = undefined;
        t.tunnelTube = undefined;
        t.hasRailCrossing = undefined;
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.blockaded = false;
        t.trafficLoad = 0;
        t.bottleneckDelaySec = undefined;
        t.roadConnected = rng() < 0.5;
        t.stockout = rng() < 0.2 ? true : undefined;
        t.retailStock = rng() < 0.5 ? Math.floor(rng() * 100) : undefined;
        t.landValue = Math.floor(rng() * 80);
        t.districtId = dists[(x - x0) * 3 < N ? 0 : (x - x0) * 3 < 2 * N ? 1 : 2].id;
      }
    }

    // Road lattice with gaps, jams, one-way stretches, diagonal links and a few rival-owned or unowned tiles.
    const rowStep = 3 + Math.floor(rng() * 3);
    const colStep = 3 + Math.floor(rng() * 4);
    for (let y = y0 + 1; y < y0 + N - 1; y++) {
      for (let x = x0 + 4; x < x0 + N - 1; x++) {
        if (!isLand(x, y)) continue;
        if ((y - y0) % rowStep !== 0 && (x - x0) % colStep !== 0) continue;
        if (rng() < 0.1) continue;
        const t = at(x, y);
        t.structure = rng() < 0.05 ? 'pedestrian_street' : 'road';
        const jam = rng();
        if (jam < 0.12) t.trafficLoad = 90;
        else if (jam < 0.18) t.bottleneckDelaySec = 25;
        else t.trafficLoad = Math.floor(rng() * 60);
        if (rng() < 0.08) {
          t.roadStyle = 'one_way';
          t.roadDir = Math.floor(rng() * 8) as CardinalDir8;
        }
        if (rng() < 0.05) t.diagEdges = Math.floor(rng() * 16);
        if (rng() < 0.03) t.ownerCivId = rival.id;
        if (rng() < 0.03) t.ownerCivId = null;
        if (rng() < 0.03) t.buildProgress = 50;
        if (rng() < 0.04) t.hasRailCrossing = true;
      }
    }

    // A rail line, with a terminal at one end some of the time.
    if (rng() < 0.7) {
      railRounds++;
      const ry = y0 + 2 + Math.floor(rng() * (N - 4));
      const rx0 = x0 + 5 + Math.floor(rng() * 10);
      const rx1 = Math.min(x0 + N - 2, rx0 + 6 + Math.floor(rng() * 20));
      for (let x = rx0; x <= rx1; x++) {
        const t = at(x, ry);
        if (t.structure !== 'none') {
          t.hasRailCrossing = true;
          continue;
        }
        t.structure = 'rail_track';
        if (rng() < 0.05) t.ownerCivId = null;
      }
      const term = rng();
      if (term < 0.35) at(rx0, ry).structure = 'freight_depot';
      else if (term < 0.6) at(rx1, ry).structure = 'train_station';
    }

    // Shore: docks and 2x2 seaports (some blockaded), and sometimes a short canal inland.
    for (let y = y0 + 1; y < y0 + 30; y += 3) {
      const roll = rng();
      if (roll < 0.25) {
        const t = at(x0 + 4, y);
        if (t.structure === 'none') {
          t.structure = 'dock';
          t.blockaded = rng() < 0.4;
        }
      } else if (roll < 0.35 && free2x2(x0 + 4, y)) {
        const blockaded = rng() < 0.5;
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const t = at(x0 + 4 + dx, y + dy);
            t.structure = 'cargo_seaport';
            t.multiTileOrigin = { x: x0 + 4, y };
            t.multiTileSize = { w: 2, h: 2 };
            t.blockaded = blockaded;
          }
        }
      }
    }
    if (rng() < 0.4) {
      const cy = y0 + 5 + Math.floor(rng() * 25);
      const len = 4 + Math.floor(rng() * 8);
      for (let x = x0 + 4; x < x0 + 4 + len; x++) {
        const t = at(x, cy);
        if (t.structure === 'none' || t.structure === 'road') {
          t.structure = 'canal';
          t.elevation = 0;
          t.blockaded = rng() < 0.1;
        }
      }
    }

    // Buildings on the remaining land, occasionally 2x2 or unfinished.
    let hubs = 0;
    for (let y = y0 + 1; y < y0 + N - 2; y++) {
      for (let x = x0 + 4; x < x0 + N - 2; x++) {
        if (at(x, y).structure !== 'none' || !isLand(x, y) || rng() > 0.16) continue;
        const st = SYNTH_BUILDINGS[Math.floor(rng() * SYNTH_BUILDINGS.length)];
        if (st === 'warehouse' || st === 'freight_depot') hubs++;
        const big =
          (st === 'emporium' || st === 'factory') &&
          rng() < 0.4 &&
          free2x2(x, y) &&
          isLand(x + 1, y) &&
          isLand(x, y + 1) &&
          isLand(x + 1, y + 1);
        const size = big ? 2 : 1;
        const progress = rng() < 0.05 ? 60 : 100;
        for (let dy = 0; dy < size; dy++) {
          for (let dx = 0; dx < size; dx++) {
            const c = at(x + dx, y + dy);
            c.structure = st;
            c.multiTileOrigin = big ? { x, y } : null;
            c.multiTileSize = big ? { w: 2, h: 2 } : null;
            c.buildProgress = progress;
          }
        }
      }
    }
    let anyBlockadedPort = false;
    for (let y = y0; y < y0 + N && !anyBlockadedPort; y++) {
      for (let x = x0; x < x0 + 8; x++) {
        const t = at(x, y);
        if (t.blockaded && (t.structure === 'dock' || t.structure === 'cargo_seaport')) anyBlockadedPort = true;
      }
    }
    if (anyBlockadedPort && hubs > 0) blockadedWithHubs++;

    compareOnce(`synthetic ${r} hinted`, [world, civ, hintsFor(world, civ.id)]);
    if (r % 4 === 0) compareOnce(`synthetic ${r} unhinted`, [world, civ, undefined]);
    if (r % 5 === 0) compareOnce(`synthetic ${r} rival`, [world, rival, hintsFor(world, rival.id)]);
  }
  return { blockadedWithHubs, railRounds };
}

describe('PR #22 F5: optimised spatial supply chain matches the original algorithm', () => {
  it('random synthetic cities (rail, canals, blockaded ports, jams, one-way and rival roads)', async () => {
    resetProbe(() => 'synthetic');
    const cover = await syntheticCompare(160, 4242);
    probe.compare = null;

    expect(probe.mismatches.slice(0, 3)).toEqual([]);
    expect(probe.calls).toBeGreaterThan(160);
    expect(cover.blockadedWithHubs).toBeGreaterThan(20);
    expect(cover.railRounds).toBeGreaterThan(50);
    expect(probe.withStockouts).toBeGreaterThan(20);
  }, 120_000);

  it('showcase: every call over 24 ticks, then a seeded fuzz pass', async () => {
    let tick = 0;
    resetProbe(() => `showcase t${tick}`);
    const world = createShowcaseMetropolis();
    for (; tick < 24; tick++) {
      await yieldToEventLoop();
      world.stepWorldTick();
    }
    const simCalls = probe.calls;
    await fuzzCompare(world, 'showcase', 20, 2207);
    probe.compare = null;

    expect(probe.mismatches.slice(0, 3)).toEqual([]);
    expect(simCalls).toBeGreaterThanOrEqual(24 * 2 * 3);
    // Non-trivial coverage: stocked-out shops and bypassed districts were both seen.
    expect(probe.withStockouts).toBeGreaterThan(0);
    expect(probe.withBypass).toBeGreaterThan(0);
  }, 180_000);

  it('organic world (living_pantheon, seed 2026): every call over 110 ticks, then a seeded fuzz pass', async () => {
    let tick = 0;
    resetProbe(() => `organic t${tick}`);
    const world = new WorldState('living_pantheon', 2026);
    for (; tick < 110; tick++) {
      await yieldToEventLoop(); // one event-loop turn per tick: see support/eventLoop.ts
      world.stepWorldTick();
    }
    const simCalls = probe.calls;
    const simWithCommercials = probe.withCommercials;
    await fuzzCompare(world, 'organic', 15, 3109);
    probe.compare = null;

    expect(probe.mismatches.slice(0, 3)).toEqual([]);
    expect(simCalls).toBeGreaterThan(110);
    expect(simWithCommercials).toBeGreaterThan(0);
    expect(probe.withStockouts).toBeGreaterThan(0);
  }, 240_000);
});
