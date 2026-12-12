import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { BUILDING_BUILDERS, STRUCTURE_COVERAGE } from '../render3d/buildings3d.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import { WorldState } from '../sim/engine.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import type { StructureType } from '../types.ts';
import { OX, OY, build, countDegenerate, findCoplanarOverlaps, maxEmis, resetPatch } from './helpers/render3dProbe.ts';

const PIECES: readonly StructureType[] = ['airfield', 'control_tower', 'air_terminal', 'hangar', 'jet_bridge'];

function placePiece(w: WorldState, st: StructureType, rot: 0 | 1 | 2 | 3, powered: boolean): { w: number; h: number } {
  const dims = getFixedMultiTileDims(st, rot) ?? { w: 1, h: 1 };
  const multi = dims.w * dims.h > 1;
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const t = w.tiles[OY + dy][OX + dx];
      t.structure = st;
      t.powered = powered;
      t.missingUtility = powered ? 'none' : 'power';
      t.maxHp = STRUCTURE_DEFS[st].maxHp;
      t.hp = t.maxHp;
      t.buildingRot = rot;
      t.multiTileOrigin = multi ? { x: OX, y: OY } : null;
      t.multiTileSize = multi ? { ...dims } : null;
    }
  }
  return dims;
}

function allBatches(b: ChunkBatches) {
  return [b.solid, b.emissive, b.glass, b.metal];
}

describe('modular airport 3D models', () => {
  it('are routed to building builders', () => {
    for (const st of PIECES) {
      expect(STRUCTURE_COVERAGE[st]).toBe('building');
      expect(typeof (BUILDING_BUILDERS as Record<string, unknown>)[st]).toBe('function');
    }
  });

  it('emit finite, in-lot, overlap-free geometry in all 4 rotations, glowing only when powered', () => {
    const world = new WorldState();
    const mesh = new TerrainMeshCache();
    const tris: Record<string, number> = {};
    for (const st of PIECES) {
      for (const rot of [0, 1, 2, 3] as const) {
        for (const powered of [true, false]) {
          resetPatch(world);
          const dims = placePiece(world, st, rot, powered);
          const b = build(world, mesh);
          let n = 0;
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
          for (const bat of allBatches(b)) {
            n += bat.pos.length / 9;
            for (let i = 0; i < bat.pos.length; i += 3) {
              const x = bat.pos[i], y = bat.pos[i + 1], z = bat.pos[i + 2];
              expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
              minX = Math.min(minX, x);
              maxX = Math.max(maxX, x);
              minZ = Math.min(minZ, z);
              maxZ = Math.max(maxZ, z);
            }
            expect(countDegenerate(bat)).toBe(0);
          }
          expect(n).toBeGreaterThan(20);
          // Inside the footprint (world x = tile x, world z = tile y), small tolerance for kit plinths
          expect(minX).toBeGreaterThanOrEqual(OX - 0.02);
          expect(maxX).toBeLessThanOrEqual(OX + dims.w + 0.02);
          expect(minZ).toBeGreaterThanOrEqual(OY - 0.02);
          expect(maxZ).toBeLessThanOrEqual(OY + dims.h + 0.02);
          if (powered) {
            expect(maxEmis(b)).toBeGreaterThan(2.5);
            expect(findCoplanarOverlaps(allBatches(b))).toEqual([]);
            tris[`${st}:${rot}`] = n;
          } else {
            expect(maxEmis(b)).toBe(0);
          }
        }
      }
    }
    // Each model stays well under the per-building budget
    for (const n of Object.values(tris)) expect(n).toBeLessThan(6000);
  });
});
