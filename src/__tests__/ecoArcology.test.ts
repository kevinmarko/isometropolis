/**
 * Eco-Arcology (clean-tech megaprojects, agent A4): the 4x4 terraced eco-tower.
 * Sim: full yield only when finished and powered, placement rules, housing / jobs / food counted once, clean air and
 * a transit stop in a 6-tile radius, cheap per-tick upkeep, save / load.
 * 3D: finite, inside the lot, overlap-free, dark when unlit / abandoned / damaged, under the triangle budget, window
 * glow inside the residential band, cheaper far LOD.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import {
  ECO_ARCOLOGY_AIR_RADIUS,
  ECO_ARCOLOGY_FOOD,
  ECO_ARCOLOGY_HOUSING,
  ECO_ARCOLOGY_JOBS,
  ECO_ARCOLOGY_MIN_POPULATION,
  ECO_ARCOLOGY_POWER_MW,
  ECO_ARCOLOGY_SPACING,
  canPlaceEcoArcology,
  ecoArcologyYield,
  listEcoArcologies,
  tickEcoArcologies,
} from '../sim/cleanTech/ecoArcology.ts';
import { WorldState } from '../sim/engine.ts';
import { tileHousingCapacity } from '../sim/serviceCapacity.ts';
import { evaluateSpatialSupplyChain } from '../sim/supplyChain.ts';
import type { StructureType, Tile } from '../types.ts';
import {
  OX,
  OY,
  build as buildChunk,
  countDegenerate,
  ctxFor,
  findCoplanarOverlaps,
  maxEmis,
  resetPatch,
  resetTile,
} from './helpers/render3dProbe.ts';

const SIZE = 4;

// ---------------------------------------------------------------------------------------------------------------
// Sim helpers

/** A flat, owned 30x30 arena at (30..59, 30..59) in a fresh world with AI auto-building off. */
function arena(): WorldState {
  const w = new WorldState();
  w.infiniteMana = true;
  for (const c of w.civs) c.autoBuild = false;
  const civ = w.getChosenCiv();
  civ.era = 3;
  civ.population = 5000;
  for (let y = 30; y < 60; y++) {
    for (let x = 30; x < 60; x++) {
      const t = w.tiles[y][x];
      t.terrain = 'grass';
      t.elevation = 1;
      t.structure = 'none';
      t.resourceNode = 'none';
      t.ownerCivId = civ.id;
      t.buildProgress = 100;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      t.elevatedDeck = undefined;
      t.roadStyle = undefined;
      t.powered = false;
    }
  }
  return w;
}

/** A street on the row just south of the footprint, marked as on the grid. */
function layRoad(w: WorldState, ox: number, oy: number, powered: boolean): void {
  const civId = w.getChosenCiv().id;
  for (let x = ox - 1; x <= ox + SIZE; x++) {
    const r = w.tiles[oy + SIZE][x];
    r.structure = 'road';
    r.roadStyle = 'street';
    r.ownerCivId = civId;
    r.buildProgress = 100;
    r.powered = powered;
  }
}

interface StampOpts {
  powered?: boolean;
  progress?: number;
}

/** Writes a 4x4 arcology straight into the tiles (primary at ox, oy). Returns the primary tile. */
function stampArcology(w: WorldState, ox: number, oy: number, opts: StampOpts = {}): Tile {
  const civId = w.getChosenCiv().id;
  for (let dy = 0; dy < SIZE; dy++) {
    for (let dx = 0; dx < SIZE; dx++) {
      const t = w.tiles[oy + dy][ox + dx];
      t.structure = 'eco_arcology';
      t.structureEra = 3;
      t.level = 1;
      t.ownerCivId = civId;
      t.buildProgress = opts.progress ?? 100;
      t.powered = opts.powered ?? true;
      t.multiTileOrigin = { x: ox, y: oy };
      t.multiTileSize = { w: SIZE, h: SIZE };
    }
  }
  return w.tiles[oy][ox];
}

/** A street column joining the arcology's street (row 40) to the city's main street (row 44). */
function linkToCity(w: WorldState, x: number): void {
  const civId = w.getChosenCiv().id;
  for (let y = 40; y <= 44; y++) {
    const r = w.tiles[y][x];
    r.structure = 'road';
    r.roadStyle = 'street';
    r.ownerCivId = civId;
    r.buildProgress = 100;
  }
}

function setBuilt(w: WorldState, x: number, y: number, st: StructureType): Tile {
  const t = w.tiles[y][x];
  t.structure = st;
  t.buildProgress = 100;
  t.ownerCivId = w.getChosenCiv().id;
  t.level = 2;
  t.powered = true;
  return t;
}

/** A town hall, a power plant and a street so evaluateCitySystems treats the arena as a connected, powered city. */
function connectedCity(w: WorldState): void {
  const civId = w.getChosenCiv().id;
  for (let x = 30; x < 60; x++) {
    const r = w.tiles[44][x];
    r.structure = 'road';
    r.roadStyle = 'street';
    r.ownerCivId = civId;
    r.buildProgress = 100;
  }
  setBuilt(w, 31, 43, 'town_hall');
  setBuilt(w, 33, 43, 'power_plant');
}

const CENTER = (ox: number, oy: number): { x: number; y: number } => ({ x: ox + SIZE / 2, y: oy + SIZE / 2 });

// ---------------------------------------------------------------------------------------------------------------

describe('eco-arcology: yield', () => {
  it('a finished, powered arcology yields 1,200 homes, 300 jobs, 40 food and 40 MW', () => {
    const w = arena();
    const t = stampArcology(w, 40, 36);
    expect(ecoArcologyYield(w, t)).toEqual({ housing: 1200, jobs: 300, foodUnits: 40, powerMw: 40 });
    expect(ECO_ARCOLOGY_HOUSING).toBe(1200);
    expect(ECO_ARCOLOGY_JOBS).toBe(300);
    expect(ECO_ARCOLOGY_FOOD).toBe(40);
    expect(ECO_ARCOLOGY_POWER_MW).toBe(40);
  });

  it('yields nothing when unpowered, unfinished, a secondary cell, or some other building', () => {
    const w = arena();
    const zero = { housing: 0, jobs: 0, foodUnits: 0, powerMw: 0 };
    const dark = stampArcology(w, 40, 36, { powered: false });
    expect(ecoArcologyYield(w, dark)).toEqual(zero);
    const building = stampArcology(w, 50, 36, { progress: 50 });
    expect(ecoArcologyYield(w, building)).toEqual(zero);
    const done = stampArcology(w, 40, 48);
    expect(ecoArcologyYield(w, done).housing).toBe(1200);
    expect(ecoArcologyYield(w, w.tiles[49][41]), 'secondary cell').toEqual(zero);
    expect(ecoArcologyYield(w, w.tiles[31][31]), 'empty tile').toEqual(zero);
    expect(ecoArcologyYield(w, setBuilt(w, 31, 31, 'house')), 'house').toEqual(zero);
  });

  it('turns on at 80% built and off again if the power goes', () => {
    const w = arena();
    const t = stampArcology(w, 40, 36, { progress: 79 });
    expect(ecoArcologyYield(w, t).housing).toBe(0);
    t.buildProgress = 80;
    expect(ecoArcologyYield(w, t).housing).toBe(1200);
    t.powered = false;
    expect(ecoArcologyYield(w, t).housing).toBe(0);
  });
});

describe('eco-arcology: placement rules', () => {
  it('refuses a city under 2,500 people, and says so in plain words', () => {
    const w = arena();
    layRoad(w, 40, 36, true);
    const civ = w.getChosenCiv();
    civ.population = ECO_ARCOLOGY_MIN_POPULATION - 1;
    const res = canPlaceEcoArcology(w, 40, 36);
    expect(res).toEqual({ ok: false, reason: 'Eco-Arcologies need a city of 2,500 or more people.' });
    civ.population = ECO_ARCOLOGY_MIN_POPULATION;
    expect(canPlaceEcoArcology(w, 40, 36)).toEqual({ ok: true });
  });

  it('refuses a site within 24 tiles of another arcology, allows exactly 24 away', () => {
    const w = arena();
    stampArcology(w, 31, 36);
    layRoad(w, 54, 36, true);
    layRoad(w, 55, 36, true);
    expect(ECO_ARCOLOGY_SPACING).toBe(24);
    const tooClose = canPlaceEcoArcology(w, 54, 36);
    expect(tooClose).toEqual({ ok: false, reason: 'Too close to another Eco-Arcology: leave 24 tiles between them.' });
    expect(canPlaceEcoArcology(w, 55, 36)).toEqual({ ok: true });
  });

  it('needs a road beside it and power on the grid', () => {
    const w = arena();
    const noRoad = canPlaceEcoArcology(w, 40, 36);
    expect(noRoad.ok).toBe(false);
    if (!noRoad.ok) expect(noRoad.reason).toMatch(/road/i);
    layRoad(w, 40, 36, false);
    const noPower = canPlaceEcoArcology(w, 40, 36);
    expect(noPower.ok).toBe(false);
    if (!noPower.ok) expect(noPower.reason).toMatch(/power/i);
    layRoad(w, 40, 36, true);
    expect(canPlaceEcoArcology(w, 40, 36)).toEqual({ ok: true });
  });

  it('ignores an arcology that has been demolished when checking spacing', () => {
    const w = arena();
    layRoad(w, 40, 36, true);
    stampArcology(w, 40, 48);
    tickEcoArcologies(w);
    expect(canPlaceEcoArcology(w, 40, 36).ok).toBe(false);
    for (let dy = 0; dy < SIZE; dy++) {
      for (let dx = 0; dx < SIZE; dx++) {
        const t = w.tiles[48 + dy][40 + dx];
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      }
    }
    expect(canPlaceEcoArcology(w, 40, 36)).toEqual({ ok: true });
  });

  it('places with a 4x4 footprint through the decree tool once the site is ready', () => {
    const w = arena();
    layRoad(w, 40, 36, true);
    const res = w.applyToolToTiles('civ_eco_arcology', [{ x: 40, y: 36 }]);
    expect(res.appliedCount, res.reason ?? '').toBeGreaterThan(0);
    for (let dy = 0; dy < SIZE; dy++) {
      for (let dx = 0; dx < SIZE; dx++) {
        const c = w.tiles[36 + dy][40 + dx];
        expect(c.structure, `${dx},${dy}`).toBe('eco_arcology');
        expect(c.multiTileSize).toEqual({ w: SIZE, h: SIZE });
        expect(c.multiTileOrigin).toEqual({ x: 40, y: 36 });
      }
    }
  });
});

describe('eco-arcology: city totals count it once', () => {
  it('adds 1,200 housing once, not once per tile and not again from the yield', () => {
    const cityCap = (withArcology: boolean): { cap: number; sum: number; reported: number } => {
      const w = arena();
      connectedCity(w);
      layRoad(w, 40, 36, true);
      linkToCity(w, 39);
      const t = withArcology ? stampArcology(w, 40, 36) : w.tiles[36][40];
      evaluateCitySystems(w);
      if (withArcology) t.missingUtility = 'none'; // no water mains in the arena: judge the full capacity
      let sum = 0;
      for (let dy = 0; dy < SIZE; dy++) for (let dx = 0; dx < SIZE; dx++) sum += tileHousingCapacity(w.tiles[36 + dy][40 + dx], 'none');
      w.recalculatePopAndCap();
      return { cap: w.getChosenCiv().housingCap, sum, reported: ecoArcologyYield(w, t).housing };
    };
    const plain = cityCap(false);
    const tower = cityCap(true);
    expect(tower.sum, 'the primary tile holds the whole tower, its 15 other tiles none').toBe(STRUCTURE_DEFS.eco_arcology.housing);
    expect(tower.reported).toBe(tower.sum);
    expect(tower.cap - plain.cap, 'city housing cap grows by the tower once').toBe(1200);
  });

  it('adds its 300 jobs once, and none while unfinished', () => {
    const w = arena();
    connectedCity(w);
    const civ = w.getChosenCiv();
    const base = evaluateCitySystems(w).get(civ.id)!.jobsAvailable;
    const t = stampArcology(w, 40, 36);
    layRoad(w, 40, 36, true);
    linkToCity(w, 39);
    const withArc = evaluateCitySystems(w).get(civ.id)!.jobsAvailable;
    expect(t.missingUtility, 'arcology has a road to the city').not.toBe('road');
    // the streets themselves employ nobody, so everything above the base is the arcology (a road shortage would halve it)
    expect(withArc - base).toBe(ECO_ARCOLOGY_JOBS);
    t.buildProgress = 50;
    for (let dy = 0; dy < SIZE; dy++) for (let dx = 0; dx < SIZE; dx++) w.tiles[36 + dy][40 + dx].buildProgress = 50;
    expect(evaluateCitySystems(w).get(civ.id)!.jobsAvailable - base).toBeLessThan(ECO_ARCOLOGY_JOBS);
  });

  it('counts as one hydroponic food source in the spatial supply chain', () => {
    const w = arena();
    connectedCity(w);
    const civ = w.getChosenCiv();
    layRoad(w, 40, 36, true);
    evaluateCitySystems(w);
    const without = evaluateSpatialSupplyChain(w, civ).extractorCount;
    stampArcology(w, 40, 36);
    evaluateCitySystems(w);
    const withArc = evaluateSpatialSupplyChain(w, civ).extractorCount;
    expect(withArc - without).toBe(1);
  });

  it('feeds the food export chain only when it is finished and powered', () => {
    const run = (progress: number): number => {
      const w = arena();
      connectedCity(w);
      const civ = w.getChosenCiv();
      layRoad(w, 40, 36, true);
      stampArcology(w, 40, 36, { progress });
      civ.seaport = {
        tier: 1,
        complexCount: 1,
        cargoQuays: 1,
        gantryCranes: 0,
        railTransferYards: 0,
        containerYards: 0,
        cruisePiers: 0,
        exportCapacityBonus: 0,
        cruiseArrivalWeight: 0,
      };
      civ.exportContracts = [
        {
          id: 'test-food',
          title: 'Test food order',
          chain: 'food',
          commodity: 'processed_food',
          targetUnits: 500,
          deliveredUnits: 0,
          rewardGold: 100,
          tariffPerUnit: 0.2,
          startedTick: 0,
          deadlineTick: 1_000_000,
          status: 'active',
        },
      ];
      evaluateCitySystems(w, { advanceNeighborhoodTick: true });
      return civ.exportContracts![0].deliveredUnits;
    };
    expect(run(100)).toBeGreaterThan(0);
    expect(run(40)).toBe(0);
  });
});

describe('eco-arcology: clean air and transit podium in a 6-tile radius', () => {
  /** Two identical cities, one with the arcology; a workshop beside the site and another far away. */
  function twin(withArcology: boolean): WorldState {
    const w = arena();
    connectedCity(w);
    layRoad(w, 40, 36, true);
    setBuilt(w, 43, 35, 'workshop');
    setBuilt(w, 56, 55, 'workshop');
    if (withArcology) stampArcology(w, 40, 36);
    evaluateCitySystems(w);
    return w;
  }

  it('lowers pollution next to the arcology and leaves distant air alone', () => {
    const plain = twin(false);
    const green = twin(true);
    const near = { x: 44, y: 37 };
    const far = { x: 56, y: 56 };
    expect(ECO_ARCOLOGY_AIR_RADIUS).toBe(6);
    const smog = (w: WorldState, p: { x: number; y: number }): number => w.tiles[p.y][p.x].pollution ?? 0;
    expect(smog(plain, near), 'there is smog to clean').toBeGreaterThan(5);
    expect(smog(green, near)).toBeLessThan(smog(plain, near));
    expect(smog(green, far)).toBe(smog(plain, far));
  });

  it('does not clean air while it is still being built', () => {
    const plain = twin(false);
    const w = arena();
    connectedCity(w);
    layRoad(w, 40, 36, true);
    setBuilt(w, 43, 35, 'workshop');
    setBuilt(w, 56, 55, 'workshop');
    stampArcology(w, 40, 36, { progress: 50 });
    evaluateCitySystems(w);
    expect(w.tiles[37][44].pollution ?? 0).toBe(plain.tiles[37][44].pollution ?? 0);
  });

  it('covers nearby tiles with transit, like a bus stop, and nothing past the radius', () => {
    const plain = twin(false);
    const green = twin(true);
    const c = CENTER(40, 36);
    const inside = green.tiles[c.y][c.x + 3];
    expect(inside.transitCoverage ?? 0).toBeGreaterThan(plain.tiles[c.y][c.x + 3].transitCoverage ?? 0);
    expect(green.tiles[c.y + 10][c.x + 12].transitCoverage ?? 0).toBe(plain.tiles[c.y + 10][c.x + 12].transitCoverage ?? 0);
  });
});

describe('eco-arcology: per-tick upkeep', () => {
  it('only walks a slice of the map each tick, but still finds every arcology', () => {
    const w = arena();
    stampArcology(w, 40, 36);
    stampArcology(w, 40, 56 - 4);
    let rowReads = 0;
    const counted = new Proxy(w.tiles, {
      get(target, prop, receiver) {
        if (typeof prop === 'string' && /^\d+$/.test(prop)) rowReads++;
        return Reflect.get(target, prop, receiver);
      },
    });
    const ctx = Object.create(w, { tiles: { value: counted } }) as WorldState;
    tickEcoArcologies(ctx);
    expect(rowReads, 'one tick must not touch all 256 rows').toBeLessThan(96);
    for (let i = 0; i < 40; i++) tickEcoArcologies(ctx);
    expect(listEcoArcologies(ctx).map((p) => `${p.x},${p.y}`).sort()).toEqual(['40,36', '40,52']);
  });

  it('announces the opening once, only for one it watched being built', () => {
    const w = arena();
    const t = stampArcology(w, 40, 36, { progress: 30 });
    const opened = (): number => w.chronicle.filter((c) => /Eco-Arcology/i.test(c.text)).length;
    for (let i = 0; i < 20; i++) tickEcoArcologies(w);
    expect(opened()).toBe(0);
    for (let dy = 0; dy < SIZE; dy++) for (let dx = 0; dx < SIZE; dx++) w.tiles[36 + dy][40 + dx].buildProgress = 100;
    tickEcoArcologies(w);
    expect(opened()).toBe(1);
    expect(w.chronicle[0].focusTile).toEqual({ x: t.x, y: t.y });
    for (let i = 0; i < 20; i++) tickEcoArcologies(w);
    expect(opened()).toBe(1);
  });

  it('stays quiet about an arcology that was already finished when it first appears (a loaded save)', () => {
    const w = arena();
    stampArcology(w, 40, 36);
    for (let i = 0; i < 20; i++) tickEcoArcologies(w);
    expect(w.chronicle.filter((c) => /Eco-Arcology/i.test(c.text))).toHaveLength(0);
  });

  it('forgets an arcology that is demolished', () => {
    const w = arena();
    stampArcology(w, 40, 36);
    for (let i = 0; i < 20; i++) tickEcoArcologies(w);
    expect(listEcoArcologies(w)).toHaveLength(1);
    for (let dy = 0; dy < SIZE; dy++) {
      for (let dx = 0; dx < SIZE; dx++) {
        const c = w.tiles[36 + dy][40 + dx];
        c.structure = 'none';
        c.multiTileOrigin = null;
        c.multiTileSize = null;
      }
    }
    tickEcoArcologies(w);
    expect(listEcoArcologies(w)).toHaveLength(0);
  });
});

describe('eco-arcology: save and load', () => {
  it('keeps the structure, its footprint and its yield through a save round trip', () => {
    const w = arena();
    connectedCity(w);
    layRoad(w, 40, 36, true);
    stampArcology(w, 40, 36);
    evaluateCitySystems(w);
    const loaded = WorldState.deserialize(w.serialize());
    for (let dy = 0; dy < SIZE; dy++) {
      for (let dx = 0; dx < SIZE; dx++) {
        const c = loaded.tiles[36 + dy][40 + dx];
        expect(c.structure, `${dx},${dy}`).toBe('eco_arcology');
        expect(c.multiTileOrigin).toEqual({ x: 40, y: 36 });
        expect(c.multiTileSize).toEqual({ w: SIZE, h: SIZE });
      }
    }
    evaluateCitySystems(loaded);
    expect(ecoArcologyYield(loaded, loaded.tiles[36][40])).toEqual({ housing: 1200, jobs: 300, foodUnits: 40, powerMw: 40 });
    for (let i = 0; i < 20; i++) tickEcoArcologies(loaded);
    expect(loaded.chronicle.filter((c) => /Eco-Arcology/i.test(c.text))).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 3D

describe('eco-arcology: 3D model', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });

  type Mod = (t: Tile) => void;

  function setup(era: number, powered: boolean, mod?: Mod): void {
    resetPatch(world);
    for (let x = OX - 1; x <= OX + SIZE; x++) world.tiles[OY + SIZE][x].structure = 'road';
    for (let dy = 0; dy < SIZE; dy++) {
      for (let dx = 0; dx < SIZE; dx++) {
        const t = world.tiles[OY + dy][OX + dx];
        t.structure = 'eco_arcology';
        t.structureEra = era as Tile['structureEra'];
        t.level = 2;
        t.powered = powered;
        t.vacantSince = undefined; // resetTile leaves it alone: clear what an earlier case set
        t.multiTileOrigin = { x: OX, y: OY };
        t.multiTileSize = { w: SIZE, h: SIZE };
        mod?.(t);
      }
    }
  }

  function bounds(batches: GeoBatch[]): { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number; finite: boolean } {
    const r = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity, finite: true };
    for (const b of batches) {
      for (let i = 0; i < b.pos.length; i += 3) {
        const x = b.pos[i], y = b.pos[i + 1], z = b.pos[i + 2];
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) r.finite = false;
        r.minX = Math.min(r.minX, x); r.maxX = Math.max(r.maxX, x);
        r.minY = Math.min(r.minY, y); r.maxY = Math.max(r.maxY, y);
        r.minZ = Math.min(r.minZ, z); r.maxZ = Math.max(r.maxZ, z);
      }
    }
    return r;
  }

  const MIN_ERA = STRUCTURE_DEFS.eco_arcology.minEra;

  it('is finite, non-degenerate, overlap-free and inside its 4x4 lot in every era and power state', () => {
    const failures: string[] = [];
    for (let era = MIN_ERA; era <= 4; era++) {
      for (const powered of [true, false]) {
        setup(era, powered);
        const b = buildChunk(world, mesh);
        const all = [b.solid, b.emissive, b.glass, b.metal];
        const label = `era=${era} powered=${powered}`;
        const tris = all.reduce((n, x) => n + x.pos.length / 9, 0);
        if (tris < 400) failures.push(`${label}: only ${tris} triangles, expected a landmark`);
        const hits = findCoplanarOverlaps(all);
        if (hits.length) failures.push(`${label}: ${hits.map((h) => `n=${h.normal.map((v) => v.toFixed(2))} d=${h.planeDist.toFixed(3)} a=${h.area.toFixed(4)}`).join(' | ')}`);
        for (const batch of all) if (countDegenerate(batch) > 0) failures.push(`${label}: degenerate triangles`);
        for (const batch of all) {
          for (const c of batch.col) if (!(c >= -1e-4 && c <= 1.001)) { failures.push(`${label}: colour out of range ${c}`); break; }
        }
        const bb = bounds(all);
        if (!bb.finite) failures.push(`${label}: non-finite vertex`);
        if (bb.minX < OX - 0.03 || bb.maxX > OX + SIZE + 0.03 || bb.minZ < OY - 0.03 || bb.maxZ > OY + SIZE + 0.03) {
          failures.push(`${label}: outside lot x ${bb.minX.toFixed(3)}..${bb.maxX.toFixed(3)} z ${bb.minZ.toFixed(3)}..${bb.maxZ.toFixed(3)}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('is a landmark: tall for a 4x4, inside the tower height band', () => {
    setup(3, true);
    const b = buildChunk(world, mesh);
    const bb = bounds([b.solid, b.emissive, b.glass, b.metal]);
    const height = bb.maxY - bb.minY;
    expect(height).toBeGreaterThanOrEqual(1.15);
    expect(height).toBeLessThanOrEqual(2.25);
  });

  it('stays under 12,000 triangles at near zoom and is cheaper at far zoom', () => {
    setup(3, true);
    world.markAllRenderDirty();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = ctxFor(world, mesh, 1, 1);
    const lod = (): GeoBatch => new GeoBatch().enableLod();
    ctx.batches = { solid: lod(), emissive: lod(), glass: lod(), metal: lod(), beam: new GeoBatch(), ground: new GeoBatch(), water: new GeoBatch() };
    buildBuildingsChunk(ctx);
    const tri = (b: GeoBatch | null): number => (b ? b.vertexCount / 3 : 0);
    let core = 0, near = 0, far = 0;
    for (const k of ['solid', 'emissive', 'glass', 'metal'] as const) {
      core += tri(ctx.batches[k]);
      near += tri(ctx.batches[k].lodNear);
      far += tri(ctx.batches[k].lodFar);
    }
    expect(core + near, 'near triangles').toBeLessThan(12000);
    expect(near, 'has near-only detail (mullions, planters)').toBeGreaterThan(0);
    expect(far, 'has far-only ribbons').toBeGreaterThan(0);
    expect(core + far, 'far view is cheaper').toBeLessThan((core + near) * 0.85);
  });

  it('is dark when unpowered, abandoned or damaged', () => {
    setup(3, false);
    expect(maxEmis(buildChunk(world, mesh)), 'unpowered').toBe(0);
    setup(3, true, (t) => { t.vacantSince = 1; });
    expect(maxEmis(buildChunk(world, mesh)), 'abandoned').toBe(0);
    setup(3, true, (t) => { t.maxHp = 100; t.hp = 20; });
    expect(maxEmis(buildChunk(world, mesh)), 'damaged').toBe(0);
  });

  it('lights its windows inside the residential band and its accents steadily, with no neon in between', () => {
    setup(3, true);
    const b = buildChunk(world, mesh);
    const stray: number[] = [];
    let windows = 0;
    let accents = 0;
    for (const batch of [b.solid, b.emissive, b.glass, b.metal]) {
      for (const e of batch.emis) {
        if (e === 0) continue;
        if (e >= 0.12 && e <= 0.88) windows++;
        else if (e >= 2.5) accents++;
        else stray.push(e);
      }
    }
    expect(stray.slice(0, 5)).toEqual([]);
    expect(windows, 'lit windows').toBeGreaterThan(0);
    expect(accents, 'lit canopy / beacon').toBeGreaterThan(0);
    expect(maxEmis(b)).toBeLessThan(4);
  });

  it('puts its glass in the glass batch, without baking yellow into the daytime panes', () => {
    setup(3, true);
    const b = buildChunk(world, mesh);
    expect(b.glass.pos.length, 'glass triangles').toBeGreaterThan(0);
    let yellow = 0;
    for (let i = 0; i < b.glass.col.length; i += 3) {
      const r = b.glass.col[i], g = b.glass.col[i + 1], bl = b.glass.col[i + 2];
      if (r > 0.7 && g > 0.6 && bl < 0.35) yellow++;
    }
    expect(yellow).toBe(0);
  });

  it('builds the same model every time (all variation comes from the lot seed)', () => {
    setup(3, true);
    const a = buildChunk(world, mesh);
    const posA = Array.from(a.solid.pos);
    const glassA = a.glass.pos.length;
    setup(3, true);
    const b = buildChunk(world, mesh);
    expect(Array.from(b.solid.pos)).toEqual(posA);
    expect(b.glass.pos.length).toBe(glassA);
  });
});
