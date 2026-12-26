/**
 * Dedicated 3D colliery builder for `coal_mine` (`src/render3d/buildings/coalBuildings.ts`).
 *
 * Verifies registry routing away from the ore `mine` builder, zero coplanar overlaps/degenerate triangles/bounds
 * across eras 1..5 x powered/unpowered x 4 facings, zero emissive when unpowered/damaged/abandoned, operating smoke
 * only when powered & cared-for, and clean near/far LOD reduction.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { COAL_BUILDERS } from '../render3d/buildings/coalBuildings.ts';
import { INDUSTRIAL_BUILDERS } from '../render3d/buildings/industrial.ts';
import { BUILDING_BUILDERS } from '../render3d/buildings/registry.ts';
import { Frame, hash01, localSides, type Lot } from '../render3d/buildings/kit.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import { isSmokeEmis } from '../render3d/smoke.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import type { StructureType, Tile } from '../types.ts';
import { OX, OY, build, countDegenerate, findCoplanarOverlaps, maxEmis, resetPatch, resetTile } from './helpers/render3dProbe.ts';

const ST = 'coal_mine' as const;
const MIN_ERA = STRUCTURE_DEFS[ST].minEra;
const BUDGET = 2500;
const FACINGS: Array<[number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];

const triOf = (bats: GeoBatch[]): number => bats.reduce((n, x) => n + x.pos.length / 9, 0);

describe('Coal Mine 3D colliery look', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });

  type Mood = 'ok' | 'damaged' | 'abandoned';

  function setup(st: StructureType, era: number, powered: boolean, frontDx = 0, frontDy = 1, mood: Mood = 'ok'): void {
    resetPatch(world);
    world.tiles[OY + frontDy][OX + frontDx].structure = 'road';
    const t: Tile = world.tiles[OY][OX];
    t.structure = st;
    t.structureEra = era as Tile['structureEra'];
    t.level = 1;
    t.powered = powered;
    t.vacantSince = mood === 'abandoned' ? 1 : undefined;
    t.maxHp = STRUCTURE_DEFS[st].maxHp;
    t.hp = Math.round(t.maxHp * (mood === 'damaged' ? 0.2 : 1));
  }

  const solids = (b: ChunkBatches): GeoBatch[] => [b.solid, b.emissive, b.glass, b.metal];
  const triCount = (b: ChunkBatches): number => triOf(solids(b));

  it('routes coal_mine to its own colliery builder instead of the ore mine stand-in', () => {
    expect(BUILDING_BUILDERS.coal_mine).toBe(COAL_BUILDERS.coal_mine);
    expect(COAL_BUILDERS.coal_mine).not.toBe(INDUSTRIAL_BUILDERS.mine);
  });

  it(`every era x power x facing is overlap-free, non-degenerate, finite, in-bounds, and under ${BUDGET} triangles`, () => {
    const failures: string[] = [];
    for (let era = MIN_ERA; era <= 5; era++) {
      for (const powered of [true, false]) {
        for (const [fx, fy] of FACINGS) {
          setup(ST, era, powered, fx, fy);
          const b = build(world, mesh);
          const label = `era=${era} powered=${powered} front=${fx},${fy}`;
          const all = solids(b);
          const tris = triCount(b);
          if (tris < 120) failures.push(`${label}: only ${tris} triangles`);
          if (tris > BUDGET) failures.push(`${label}: ${tris} triangles over the ${BUDGET} budget`);
          const hits = findCoplanarOverlaps(all);
          if (hits.length) failures.push(`${label}: ${hits.length} coplanar overlaps`);
          for (const batch of all) if (countDegenerate(batch) > 0) failures.push(`${label}: degenerate triangles`);
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
          for (const batch of all) {
            for (let i = 0; i < batch.pos.length; i += 3) {
              const x = batch.pos[i], yv = batch.pos[i + 1], z = batch.pos[i + 2];
              if (!Number.isFinite(x) || !Number.isFinite(yv) || !Number.isFinite(z)) failures.push(`${label}: NaN`);
              minX = Math.min(minX, x);
              maxX = Math.max(maxX, x);
              minZ = Math.min(minZ, z);
              maxZ = Math.max(maxZ, z);
            }
          }
          if (minX < OX - 0.03 || maxX > OX + 1.03 || minZ < OY - 0.03 || maxZ > OY + 1.03) {
            failures.push(`${label}: outside lot x ${minX.toFixed(3)}..${maxX.toFixed(3)} z ${minZ.toFixed(3)}..${maxZ.toFixed(3)}`);
          }
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('unpowered, damaged, and abandoned coal mines emit zero emissive (no lamps, windows, or smoke)', () => {
    for (let era = MIN_ERA; era <= 5; era++) {
      setup(ST, era, false);
      expect(maxEmis(build(world, mesh)), `era ${era} unpowered`).toBe(0);
      for (const mood of ['damaged', 'abandoned'] as const) {
        setup(ST, era, true, 0, 1, mood);
        const b = build(world, mesh);
        expect(maxEmis(b), `era ${era} ${mood}`).toBe(0);
        expect(findCoplanarOverlaps(solids(b)), `era ${era} ${mood} overlaps`).toEqual([]);
      }
    }
  });

  it('powered operating coal mines emit steady lamps, windows, and chimney smoke (no neon band)', () => {
    for (let era = MIN_ERA; era <= 5; era++) {
      setup(ST, era, true);
      const b = build(world, mesh);
      const emis = Array.from(b.emissive.emis);
      expect(emis.some((v) => v >= 2.5 && v < 4), `era ${era} steady lamp`).toBe(true);
      expect(emis.some((v) => isSmokeEmis(v)), `era ${era} smoke`).toBe(true);
      expect(emis.some((v) => v >= 0.9 && v < 2.5), `era ${era} no neon band`).toBe(false);
    }
  });

  it('differs visually from the ore mine builder across all eras', () => {
    for (let era = MIN_ERA; era <= 5; era++) {
      setup(ST, era, true);
      const coalTris = triCount(build(world, mesh));
      setup('mine', era, true);
      const oreTris = triCount(build(world, mesh));
      expect(coalTris, `era ${era}`).not.toBe(oreTris);
    }
  });

  it('keeps near-only detail distinct from far-only LOD silhouettes', () => {
    const N = 14;
    const NONE = [false, false, false, false];
    const tiles: Tile[][] = Array.from({ length: N }, (_, y) =>
      Array.from({ length: N }, (_, x) => ({ x, y, structure: 'none', zone: 'none', level: 1, variant: 0, multiTileOrigin: null }) as unknown as Tile)
    );
    tiles[6][5].structure = 'road';
    for (const era of [1, 3, 5]) {
      const mk = (): GeoBatch => {
        const g = new GeoBatch();
        g.enableLod();
        return g;
      };
      const b = { s: mk(), e: mk(), g: mk(), m: mk() };
      const f = new Frame(b, 5.5, 5.5, 0, 0);
      const lot = {
        t: tiles[5][5], st: ST, tx: 5, ty: 5, w: 1, h: 1, y0: 0, f, hu: 0.5, hv: 0.5,
        style: 'brick', theme: 'auto_era', level: 1, density: 1, era, r: (salt: number) => hash01(5, 5, salt),
        tiles, state: undefined as never, waterSides: localSides(NONE, 0), waterWorld: NONE,
        railSides: localSides(NONE, 0), railWorld: NONE, lit: 0.8, abandoned: false, damaged: false,
        scorched: false, civCol: rgb('#3b82f6'), season: 'Summer', district: 'mixed',
      } as Lot;
      COAL_BUILDERS.coal_mine(lot);
      const nearTris = triOf([b.s, b.e, b.g, b.m, b.s.lodNear!, b.e.lodNear!, b.g.lodNear!, b.m.lodNear!]);
      const farTris = triOf([b.s, b.e, b.g, b.m, b.s.lodFar!, b.e.lodFar!, b.g.lodFar!, b.m.lodFar!]);
      expect(nearTris, `era ${era}`).toBeGreaterThan(farTris);
      expect(farTris, `era ${era}`).toBeGreaterThan(40);
    }
  });

  it('keeps dark coal and spoil heap faces above crushed pure-black luminance', () => {
    const toSrgb = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
    for (const era of [1, 3, 5]) {
      setup(ST, era, true);
      const b = build(world, mesh);
      let crushed = 0;
      const col = b.solid.col;
      for (let i = 0; i < col.length; i += 3) {
        const srgbLuma = 0.2126 * toSrgb(col[i]) + 0.7152 * toSrgb(col[i + 1]) + 0.0722 * toSrgb(col[i + 2]);
        if (srgbLuma < 0.12) crushed++;
      }
      expect(crushed, `era ${era} crushed-black vertices`).toBe(0);
    }
  });
});
