/**
 * [review-fix] L1: triangle budget for the district street props, measured on the showcase city (deterministic, no GPU):
 * build every building chunk that holds the district with and without the specialty and compare. The props were scaled
 * up about 2.3x and made more frequent so they read at zoom 1.2; this keeps them from getting expensive.
 * Target: at most 8000 triangles for a 48-lot district (about 167 per lot beyond that), in the full-detail (near) build.
 */
import { describe, expect, it } from 'vitest';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { IDENTITY_SPECS } from '../sim/districtIdentity.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import type { DistrictSpecialization } from '../types.ts';

const KEYS = ['solid', 'emissive', 'glass', 'metal'] as const;
const TRIS_PER_LOT_BUDGET = 8000 / 48;

describe('district props triangle budget (showcase city)', () => {
  const state = createShowcaseMetropolis();
  const mesh = getTerrainMeshCache();
  mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);

  function chunksOf(districtId: number): Array<[number, number]> {
    const set = new Set<number>();
    const cpr = Math.ceil(state.tiles.length / CHUNK);
    for (let y = 0; y < state.tiles.length; y++)
      for (let x = 0; x < state.tiles[y].length; x++) if (state.tiles[y][x].districtId === districtId) set.add(Math.floor(y / CHUNK) * cpr + Math.floor(x / CHUNK));
    return [...set].map((i) => [i % cpr, Math.floor(i / cpr)] as [number, number]);
  }
  function lotsOf(districtId: number): number {
    let n = 0;
    for (let y = 0; y < state.tiles.length; y++)
      for (let x = 0; x < state.tiles[y].length; x++) {
        const t = state.tiles[y][x];
        if (t.districtId !== districtId || t.structure === 'none' || t.structure === 'road' || t.zone === 'none') continue;
        if (t.multiTileOrigin && (t.multiTileOrigin.x !== x || t.multiTileOrigin.y !== y)) continue;
        n++;
      }
    return n;
  }
  function trianglesOf(chunks: Array<[number, number]>): number {
    let total = 0;
    for (const [cx, cy] of chunks) {
      const b: ChunkBatches = { solid: new GeoBatch(), emissive: new GeoBatch(), glass: new GeoBatch(), metal: new GeoBatch(), ground: new GeoBatch(), water: new GeoBatch() };
      buildBuildingsChunk({ state, tiles: state.tiles, mesh, x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK, season: 'Summer', batches: b });
      for (const k of KEYS) total += b[k].vertexCount / 3;
    }
    return total;
  }

  const deltas: string[] = [];
  for (const spec of IDENTITY_SPECS) {
    it(`${spec} stays within the triangle budget (8000 for 48 lots) and adds some`, () => {
      // Midtown suits all but the waterfront, which wants the Bayshore district beside the water.
      const d = state.districts.find((x) => x.name === (spec === 'historic_waterfront' ? 'Bayshore District' : 'Midtown Deco Core'));
      expect(d).toBeTruthy();
      const prev: DistrictSpecialization = d!.specialization;
      const chunks = chunksOf(d!.id);
      const lots = lotsOf(d!.id);
      d!.specialization = 'general';
      const base = trianglesOf(chunks);
      d!.specialization = spec;
      const withProps = trianglesOf(chunks);
      d!.specialization = prev;
      const delta = withProps - base;
      deltas.push(`${spec}: +${delta} tris over ${lots} lots (${(delta / Math.max(1, lots)).toFixed(0)} per lot), ${chunks.length} chunks`);
      expect(delta).toBeGreaterThan(0);
      expect(delta).toBeLessThanOrEqual(TRIS_PER_LOT_BUDGET * Math.max(lots, 48)); // small districts get the 48-lot allowance
    });
  }
  it('reports the deltas', () => {
    // eslint-disable-next-line no-console
    console.log(deltas.join('\n'));
  });
});
