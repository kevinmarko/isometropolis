/**
 * [feat-resource-deposits-oil] 3D looks for the Oil Derrick and the Refinery (Task 8): every era from the structure's
 * `minEra` to 5 x powered / unpowered x the four road facings is overlap-free, non-degenerate, finite, inside its lot and
 * dark when unlit; each has its silhouette (derrick top, refinery flare), stays inside its triangle budget and differs
 * from the Coal Mine / Factory stand-ins it replaced.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { OIL_BUILDERS } from '../render3d/buildings/oilBuildings.ts';
import { BUILDING_BUILDERS } from '../render3d/buildings/registry.ts';
import { INDUSTRIAL_BUILDERS } from '../render3d/buildings/industrial.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import type { StructureType, Tile } from '../types.ts';
import { OX, OY, build, countDegenerate, findCoplanarOverlaps, maxEmis, resetPatch, resetTile } from './helpers/render3dProbe.ts';

type OilType = 'oil_derrick' | 'refinery';

const BUDGET: Record<OilType, number> = { oil_derrick: 2500, refinery: 5000 };
const FACINGS: Array<[number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];

describe('oil structure 3D looks', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });

  function setup(st: StructureType, era: number, powered: boolean, frontDx = 0, frontDy = 1, hpFrac = 1): void {
    resetPatch(world);
    world.tiles[OY + frontDy][OX + frontDx].structure = 'road';
    const t: Tile = world.tiles[OY][OX];
    t.structure = st;
    t.structureEra = era as Tile['structureEra'];
    t.level = 1;
    t.powered = powered;
    t.maxHp = STRUCTURE_DEFS[st].maxHp;
    t.hp = Math.round(t.maxHp * hpFrac);
  }

  const solids = (b: ChunkBatches) => [b.solid, b.emissive, b.glass, b.metal];
  const triCount = (b: ChunkBatches): number => solids(b).reduce((n, x) => n + x.pos.length / 9, 0);
  function yRange(b: ChunkBatches): { lo: number; hi: number } {
    let lo = Infinity, hi = -Infinity;
    for (const batch of solids(b)) {
      for (let i = 1; i < batch.pos.length; i += 3) {
        lo = Math.min(lo, batch.pos[i]);
        hi = Math.max(hi, batch.pos[i]);
      }
    }
    return { lo, hi };
  }

  const cases: Array<{ st: OilType; minEra: number }> = [
    { st: 'oil_derrick', minEra: STRUCTURE_DEFS.oil_derrick.minEra },
    { st: 'refinery', minEra: STRUCTURE_DEFS.refinery.minEra },
  ];

  it('the registry routes both structures to the real builders', () => {
    expect(BUILDING_BUILDERS.oil_derrick).toBe(OIL_BUILDERS.oil_derrick);
    expect(BUILDING_BUILDERS.refinery).toBe(OIL_BUILDERS.refinery);
    expect(OIL_BUILDERS.oil_derrick).not.toBe(INDUSTRIAL_BUILDERS.mine);
    expect(OIL_BUILDERS.refinery).not.toBe(INDUSTRIAL_BUILDERS.factory);
  });

  for (const { st, minEra } of cases) {
    it(`${st}: every era x power x facing is overlap-free, non-degenerate, finite, inside its lot and dark when unlit`, () => {
      const failures: string[] = [];
      for (let era = minEra; era <= 5; era++) {
        for (const powered of [true, false]) {
          for (const [fx, fy] of FACINGS) {
            setup(st, era, powered, fx, fy);
            const b = build(world, mesh);
            const label = `${st} era=${era} powered=${powered} front=${fx},${fy}`;
            const all = solids(b);
            const tris = triCount(b);
            if (tris < 100) failures.push(`${label}: only ${tris} triangles`);
            if (tris > BUDGET[st]) failures.push(`${label}: ${tris} triangles over the ${BUDGET[st]} budget`);
            const hits = findCoplanarOverlaps(all);
            if (hits.length) failures.push(`${label}: ${hits.length} coplanar overlaps`);
            for (const batch of all) if (countDegenerate(batch) > 0) failures.push(`${label}: degenerate triangles`);
            if (!powered && maxEmis(b) > 0) failures.push(`${label}: emissive on a dark lot`);
            if (powered && maxEmis(b) < 2.5) failures.push(`${label}: powered glow missing or in the neon band (${maxEmis(b)})`);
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

    it(`${st}: a damaged lot stays dark even when powered`, () => {
      for (let era = minEra; era <= 5; era++) {
        setup(st, era, true, 0, 1, 0.2);
        expect(maxEmis(build(world, mesh))).toBe(0);
      }
    });
  }

  it('the derrick has a tall tower and a lit beacon on top', () => {
    for (let era = STRUCTURE_DEFS.oil_derrick.minEra; era <= 5; era++) {
      setup('oil_derrick', era, true);
      const b = build(world, mesh);
      const { lo, hi } = yRange(b);
      expect(hi - lo).toBeGreaterThan(0.5);
      // The glowing beacon is the highest thing on the lot.
      let emisTop = -Infinity;
      for (const batch of solids(b)) {
        for (let i = 0; i < batch.emis.length; i++) if (batch.emis[i] >= 2.5) emisTop = Math.max(emisTop, batch.pos[i * 3 + 1]);
      }
      expect(emisTop).toBeGreaterThan(lo + 0.5);
    }
  });

  it('the refinery has a flare stack taller than 0.6 with a glowing tip', () => {
    for (let era = STRUCTURE_DEFS.refinery.minEra; era <= 5; era++) {
      setup('refinery', era, true);
      const b = build(world, mesh);
      const { lo, hi } = yRange(b);
      expect(hi - lo).toBeGreaterThan(0.6);
      let emisTop = -Infinity;
      for (const batch of solids(b)) {
        for (let i = 0; i < batch.emis.length; i++) if (batch.emis[i] >= 2.5) emisTop = Math.max(emisTop, batch.pos[i * 3 + 1]);
      }
      expect(emisTop).toBeGreaterThan(lo + 0.6);
    }
  });

  it('each builder differs from the stand-in it replaced', () => {
    const standIns: Array<[OilType, StructureType, number]> = [
      ['oil_derrick', 'mine', STRUCTURE_DEFS.oil_derrick.minEra],
      ['refinery', 'factory', STRUCTURE_DEFS.refinery.minEra],
    ];
    for (const [st, old, era] of standIns) {
      setup(st, era, true);
      const mine = triCount(build(world, mesh));
      setup(old, era, true);
      const other = triCount(build(world, mesh));
      expect(mine).not.toBe(other);
    }
  });
});
