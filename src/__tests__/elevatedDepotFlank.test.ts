/**
 * Elevated freight depot with a viaduct on its flank: like the ground depot (lead track on the long axis, spur sidings
 * on the flanks), an elevated one takes a viaduct from any side. The sim resolves it as 'elevated' and the renderer
 * draws a deck stub and a curve onto the lead track, inside the lot.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { resolveStationElevationMode, type BuildingRot } from '../sim/stationAlignment.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import type { GeoBatch } from '../render3d/geoKit.ts';
import { OX, OY, build, countDegenerate, findCoplanarOverlaps, resetPatch } from './helpers/render3dProbe.ts';

type Batches = ReturnType<typeof build>;
const all = (b: Batches): GeoBatch[] => [b.solid, b.emissive, b.glass, b.metal];
const tris = (b: Batches): number => all(b).reduce((n, g) => n + g.pos.length / 9, 0);

function outsideLot(b: Batches, w: number, h: number): number {
  let n = 0;
  for (const g of all(b)) {
    const pos = g.pos as ArrayLike<number>;
    for (let i = 0; i < pos.length; i += 3) {
      if (pos[i] < OX - 0.02 || pos[i] > OX + w + 0.02 || pos[i + 2] < OY - 0.02 || pos[i + 2] > OY + h + 0.02) n++;
    }
  }
  return n;
}

function scene(rot: BuildingRot, viaducts: Array<[number, number]>): { world: WorldState; batches: Batches; mode: string } {
  const world = new WorldState('living_pantheon', 2026);
  world.infiniteMana = true;
  resetPatch(world);
  const fw = rot & 1 ? 1 : 2;
  const fh = rot & 1 ? 2 : 1;
  for (let dy = 0; dy < fh; dy++) {
    for (let dx = 0; dx < fw; dx++) {
      const t = world.tiles[OY + dy][OX + dx];
      t.structure = 'freight_depot';
      t.structureEra = 3;
      t.buildProgress = 100;
      t.powered = true;
      t.buildingRot = rot;
      t.multiTileOrigin = { x: OX, y: OY };
      t.multiTileSize = { w: fw, h: fh };
    }
  }
  for (const [x, y] of viaducts) world.tiles[y][x].elevatedDeck = { kind: 'el_rail' };
  const mode = resolveStationElevationMode(world.tiles, OX, OY, fw, fh, rot);
  return { world, batches: build(world, getTerrainMeshCache()), mode };
}

describe('elevated freight depot takes a viaduct on its flank', () => {
  for (const rot of [0, 1, 2, 3] as BuildingRot[]) {
    const fw = rot & 1 ? 1 : 2;
    const fh = rot & 1 ? 2 : 1;
    // one tile beside the middle of the first long-axis flank tile, and one at the long end
    const flank: [number, number] = fw > fh ? [OX, OY + fh] : [OX + fw, OY];
    const end: [number, number] = fw > fh ? [OX - 1, OY] : [OX, OY - 1];

    it(`rot ${rot}: a flank viaduct alone makes it elevated; geometry stays in the lot and adds the spur`, () => {
      const lead = scene(rot, [end]);
      const withFlank = scene(rot, [end, flank]);
      expect(lead.mode).toBe('elevated');
      expect(withFlank.mode).toBe('elevated');
      expect(tris(withFlank.batches)).toBeGreaterThan(tris(lead.batches));
      expect(outsideLot(withFlank.batches, fw, fh)).toBe(0);
      expect(countDegenerate(withFlank.batches.solid) + countDegenerate(withFlank.batches.metal)).toBe(0);
      expect(findCoplanarOverlaps(all(withFlank.batches))).toEqual(findCoplanarOverlaps(all(lead.batches)));
    });

    it(`rot ${rot}: a viaduct on the flank alone is enough`, () => {
      expect(scene(rot, [flank]).mode).toBe('elevated');
    });
  }
});
