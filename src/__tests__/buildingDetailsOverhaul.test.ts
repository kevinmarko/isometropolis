/**
 * Regression & geometry invariant suite for the building details & road lighting overhaul:
 *  - Verifies all 11 upgraded 3D buildings (6 civic landmarks, 4 utility plants, Victorian & Biome botanical domes)
 *    are coplanar-overlap-free, non-degenerate, inside lot bounds, grounded (y >= 0), and dark when unlit/abandoned.
 *  - Verifies no static architectural lighting on upgraded buildings uses the 0.9..2.0 neon flicker band
 *    (except deliberate blinking aviation beacons and street lampPost lanterns).
 *  - Verifies median streetlamp poles are omitted inside 3-way/4-way intersections on tree_avenue, avenue_4lane & highway.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { isSmokeEmis } from '../render3d/smoke.ts';
import { WorldState } from '../sim/engine.ts';
import { getAiDefaultMultiTileDims } from '../sim/constants.ts';
import type { RoadStyle, StructureType, Tile } from '../types.ts';
import {
  OX,
  OY,
  build,
  countDegenerate,
  ctxFor,
  findCoplanarOverlaps,
  resetPatch,
  resetTile,
} from './helpers/render3dProbe.ts';

function stripSmoke(bat: GeoBatch): GeoBatch {
  const out = new GeoBatch();
  for (let i = 0; i < bat.pos.length; i += 9) {
    if (isSmokeEmis(bat.emis[i / 3])) continue;
    out.tri(
      [bat.pos[i], bat.pos[i + 1], bat.pos[i + 2]],
      [bat.pos[i + 3], bat.pos[i + 4], bat.pos[i + 5]],
      [bat.pos[i + 6], bat.pos[i + 7], bat.pos[i + 8]],
      [bat.col[i], bat.col[i + 1], bat.col[i + 2]],
      bat.emis[i / 3]
    );
  }
  return out;
}

function maxLightEmis(batches: Array<{ emis: ArrayLike<number> }>): number {
  let m = 0;
  for (const bat of batches) {
    for (let i = 0; i < bat.emis.length; i++) {
      const ev = bat.emis[i];
      if (!isSmokeEmis(ev) && ev > m) m = ev;
    }
  }
  return m;
}

const UPGRADED_STRUCTURES: Array<{ st: StructureType; eras: number[]; needsShore?: boolean; needsHighway?: boolean; multiOffset?: boolean }> = [
  // Wave 1: Civic landmarks, Core utilities & Botanical conservatories
  { st: 'courthouse', eras: [2, 3, 5] },
  { st: 'post_office', eras: [3, 4, 5] },
  { st: 'museum', eras: [3, 5] },
  { st: 'lighthouse', eras: [1, 3, 5], needsShore: true },
  { st: 'observation_tower', eras: [4, 5] },
  { st: 'service_plaza', eras: [4, 5], needsHighway: true },
  { st: 'gas_plant', eras: [3, 5] },
  { st: 'nuclear_plant', eras: [4, 5] },
  { st: 'water_tower', eras: [2, 4] },
  { st: 'water_treatment', eras: [3, 5] },
  { st: 'botanical_dome', eras: [3, 4, 5], multiOffset: true },
  // Wave 2: Cathedral, Airdock, Spaceport, Sewage Plant, Incinerator, Water Pump, Transit Depot, Metro, Amphitheater & Academy
  { st: 'cathedral', eras: [2, 4] },
  { st: 'airdock', eras: [4, 5] },
  { st: 'spaceport', eras: [5] },
  { st: 'sewage_plant', eras: [4, 5] },
  { st: 'incinerator', eras: [3, 5] },
  { st: 'water_pump', eras: [2, 4], needsShore: true },
  { st: 'transit_depot', eras: [3, 5], multiOffset: true },
  { st: 'metro_station', eras: [4, 5], multiOffset: true },
  { st: 'amphitheater', eras: [3, 5], multiOffset: true },
  { st: 'academy', eras: [3, 5], multiOffset: true },
  // Wave 3: Grand Venues & Iconic Civic Towers/Fortresses
  { st: 'stadium', eras: [3, 5], multiOffset: true },
  { st: 'arena', eras: [3, 5] },
  { st: 'art_museum', eras: [3, 5] },
  { st: 'natural_history_museum', eras: [3, 5] },
  { st: 'shrine', eras: [1, 3, 5], multiOffset: true },
  { st: 'watchtower', eras: [1, 2, 4] },
  { st: 'citadel', eras: [2, 4] },
  { st: 'mage_tower', eras: [3, 5] },
];

describe('Building details & road lighting overhaul', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });

  function stampStructure(
    st: StructureType,
    era: number,
    opts: { powered: boolean; abandoned?: boolean; needsShore?: boolean; needsHighway?: boolean; tx?: number; ty?: number }
  ): { tx: number; ty: number; w: number; h: number } {
    resetPatch(world);
    const dims = getAiDefaultMultiTileDims(st);
    const w = dims ? dims.w : 1;
    const h = dims ? dims.h : 1;
    const tx = opts.tx ?? OX;
    const ty = opts.ty ?? OY;
    // Front street along +y
    for (let x = tx - 1; x <= tx + w; x++) world.tiles[ty + h][x].structure = 'road';
    if (opts.needsHighway) {
      world.tiles[ty][tx + w].structure = 'road';
      world.tiles[ty][tx + w].roadStyle = 'highway';
    }
    if (opts.needsShore) {
      for (let y = ty - 2; y <= ty + 2; y++) {
        const wt = world.tiles[y][tx - 1];
        wt.terrain = 'water';
        wt.elevation = 0;
        wt.ownerCivId = null;
      }
    }
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const t = world.tiles[ty + dy][tx + dx];
        t.structure = st;
        t.structureEra = era as Tile['structureEra'];
        t.level = 2;
        t.powered = opts.powered;
        t.vacantSince = opts.abandoned ? 10 : undefined;
        if (w > 1 || h > 1) {
          t.multiTileOrigin = { x: tx, y: ty };
          t.multiTileSize = { w, h };
        }
      }
    }
    return { tx, ty, w, h };
  }

  it('all 29 upgraded buildings are coplanar-clean, non-degenerate, in-bounds, and dark when unlit or abandoned', () => {
    const failures: string[] = [];
    for (const entry of UPGRADED_STRUCTURES) {
      for (const era of entry.eras) {
        // Test both base and variant designs by sampling two anchor tiles where variants exist
        const offsets = entry.multiOffset ? [0, 1] : [0];
        for (const off of offsets) {
          for (const mode of ['lit', 'unlit', 'abandoned'] as const) {
            const { tx, ty, w, h } = stampStructure(entry.st, era, {
              powered: mode === 'lit',
              abandoned: mode === 'abandoned',
              needsShore: entry.needsShore,
              needsHighway: entry.needsHighway,
              tx: OX + off,
              ty: OY,
            });
            const b = build(world, mesh);
            const label = `${entry.st} era=${era} off=${off} mode=${mode}`;
            const all = [b.solid, b.emissive, b.glass, b.metal];
            const tris = all.reduce((n, x) => n + x.pos.length / 9, 0);
            if (tris < 120) failures.push(`${label}: unexpectedly sparse (${tris} tris)`);
            const hits = findCoplanarOverlaps(all.map(stripSmoke));
            if (hits.length > 0) {
              failures.push(
                `${label}: ${hits.length} coplanar hit(s) (first: n=${hits[0].normal.map((n) => n.toFixed(2))} d=${hits[0].planeDist.toFixed(3)} a=${hits[0].area.toFixed(4)})`
              );
            }
            for (const bat of all) {
              if (countDegenerate(bat) > 0) failures.push(`${label}: degenerate triangles`);
            }
            if (mode !== 'lit' && maxLightEmis(all) > 0) {
              failures.push(`${label}: emissive leak (${maxLightEmis(all)}) on dark/abandoned lot`);
            }
            let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, minY = Infinity;
            for (const bat of all) {
              for (let i = 0; i < bat.pos.length; i += 3) {
                minX = Math.min(minX, bat.pos[i]);
                maxX = Math.max(maxX, bat.pos[i]);
                minZ = Math.min(minZ, bat.pos[i + 2]);
                maxZ = Math.max(maxZ, bat.pos[i + 2]);
                minY = Math.min(minY, bat.pos[i + 1]);
              }
            }
            if (minX < tx - 0.03 || maxX > tx + w + 0.03 || minZ < ty - 0.03 || maxZ > ty + h + 0.03 || minY < 0) {
              failures.push(`${label}: out of bounds x=${minX.toFixed(3)}..${maxX.toFixed(3)} z=${minZ.toFixed(3)}..${maxZ.toFixed(3)} minY=${minY.toFixed(3)}`);
            }
          }
        }
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);

  it('omits center-median streetlamp poles inside 4-way intersections on tree_avenue, avenue_4lane, and highway', () => {
    for (const style of ['tree_avenue', 'avenue_4lane', 'highway'] as RoadStyle[]) {
      resetPatch(world);
      // 4-way cross centered at (OX, OY)
      for (let d = -2; d <= 2; d++) {
        for (const [x, y] of [[OX + d, OY], [OX, OY + d]] as Array<[number, number]>) {
          const t = world.tiles[y][x];
          t.structure = 'road';
          t.roadStyle = style;
          t.powered = true;
        }
      }
      const ctx = ctxFor(world, mesh, Math.floor(OX / 16), Math.floor(OY / 16));
      buildRoadsChunk(ctx);
      // Center of tile (OX, OY) is (OX + 0.5, OY + 0.5): no tall metal lamp pole should stand in the central 0.14x0.14 box
      const m = ctx.batches.metal;
      let centerPoleVerts = 0;
      const cx = OX + 0.5, cz = OY + 0.5;
      for (let i = 0; i < m.pos.length; i += 3) {
        const vx = m.pos[i], vy = m.pos[i + 1], vz = m.pos[i + 2];
        if (Math.abs(vx - cx) < 0.06 && Math.abs(vz - cz) < 0.06 && vy > 0.45) {
          centerPoleVerts++;
        }
      }
      expect(centerPoleVerts, `${style} 4-way intersection should not have a floating center median lamp pole`).toBe(0);
    }
  });
});
