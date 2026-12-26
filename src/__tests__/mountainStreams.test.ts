/**
 * Phase 4 B2: Dynamic Mountain Streams, Cascading Waterfalls & Impounded Reservoir Surface Hook.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBatches, ChunkBuildContext, ChunkWorldView } from '../render3d/chunkTypes.ts';
import { CHUNK, ELEV_UNIT, WATER_Y, isWaterTile, tileBaseY } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { terrainSurfaceHeightAt } from '../render3d/terrainField.ts';
import {
  MAX_MOUNTAIN_STREAMS,
  MIN_RESERVOIR_Y,
  MIN_SOURCE_ELEVATION,
  WATERFALL_CLIFF_CLEARANCE,
  buildWaterChunk,
  getMountainStreams,
  getReservoirDepth,
  getWaterMaterial,
  isReservoirTile,
  resetMountainStreamCache,
  resolveReservoirSurfaceY,
  takeMountainStreamDirtyChunks,
  traceMountainStreams,
  type ReservoirTileFields,
} from '../render3d/water3d.ts';
import { MAP_SIZE, type Tile } from '../types.ts';
import { countDegenerate, findCoplanarOverlaps } from './helpers/render3dProbe.ts';

function makeBlankTiles(defaultElev: 0 | 1 | 2 | 3 | 4 = 1, defaultTerrain: Tile['terrain'] = 'grass'): Tile[][] {
  const rows: Tile[][] = [];
  for (let y = 0; y < MAP_SIZE; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < MAP_SIZE; x++) {
      row.push({
        x,
        y,
        elevation: defaultElev,
        terrain: defaultElev === 0 ? 'water' : defaultTerrain,
        structure: 'none',
        zone: 'none',
        level: 1,
        hp: 0,
        maxHp: 0,
      } as unknown as Tile);
    }
    rows.push(row);
  }
  return rows;
}

function makeWorldView(tiles: Tile[][]): ChunkWorldView {
  return {
    tiles,
    districts: [],
    getCiv: () => undefined,
    climate: 'temperate',
  };
}

function makeBatches(lod = false): ChunkBatches {
  const mk = (): GeoBatch => (lod ? new GeoBatch().enableLod() : new GeoBatch());
  return {
    solid: mk(),
    emissive: new GeoBatch(),
    glass: mk(),
    metal: new GeoBatch(),
    ground: mk(),
    water: new GeoBatch(),
  };
}

function makeCtx(tiles: Tile[][], mesh: TerrainMeshCache, cx: number, cy: number, lod = false): ChunkBuildContext {
  return {
    state: makeWorldView(tiles),
    tiles,
    mesh,
    x0: cx * CHUNK,
    y0: cy * CHUNK,
    x1: (cx + 1) * CHUNK,
    y1: (cy + 1) * CHUNK,
    season: 'Summer',
    batches: makeBatches(lod),
  };
}

function assertFiniteUnitNormalsAndClean(batch: GeoBatch, label: string): void {
  expect(batch.pos.length % 9, `${label}: whole tris`).toBe(0);
  expect(batch.nor.length, `${label}: nor len`).toBe(batch.pos.length);
  expect(batch.col.length, `${label}: col len`).toBe(batch.pos.length);
  expect(batch.emis.length, `${label}: emis len`).toBe(batch.vertexCount);
  expect(countDegenerate(batch), `${label}: zero degenerate tris`).toBe(0);

  for (let i = 0; i < batch.pos.length; i++) {
    expect(Number.isFinite(batch.pos[i]), `${label}: finite pos`).toBe(true);
    expect(Number.isFinite(batch.nor[i]), `${label}: finite nor`).toBe(true);
    expect(Number.isFinite(batch.col[i]), `${label}: finite col`).toBe(true);
    expect(batch.col[i], `${label}: col >= 0`).toBeGreaterThanOrEqual(-1e-4);
    expect(batch.col[i], `${label}: col <= 1`).toBeLessThanOrEqual(1.001);
  }
  for (let i = 0; i < batch.nor.length; i += 3) {
    const len = Math.hypot(batch.nor[i], batch.nor[i + 1], batch.nor[i + 2]);
    expect(len, `${label}: unit normal`).toBeGreaterThan(0.99);
    expect(len, `${label}: unit normal`).toBeLessThan(1.01);
  }
  for (let i = 0; i < batch.emis.length; i++) {
    expect(Number.isFinite(batch.emis[i]), `${label}: finite emis`).toBe(true);
  }
}

/**
 * Builds a synthetic alpine range with multiple distinct ridges (`elevation = 4 -> 3 -> 2 -> 1`)
 * and steep cliff drops (`deltaElev >= 1..2`) draining into lakes and a southern bay.
 */
function buildAlpineRangeTiles(): Tile[][] {
  const tiles = makeBlankTiles(1, 'grass');

  // Southern coastal bay (y >= 46)
  for (let y = 46; y < 70; y++) {
    for (let x = 8; x < 120; x++) {
      tiles[y][x].elevation = 0;
      tiles[y][x].terrain = 'water';
    }
  }

  // Paint 4 well-separated mountain massifs north of the bay, each descending southward with cliff steps
  const ridges = [
    { cx: 24, cy: 26, cliff: true },
    { cx: 52, cy: 26, cliff: true },
    { cx: 80, cy: 26, cliff: false },
    { cx: 106, cy: 26, cliff: true },
  ];

  for (const r of ridges) {
    for (let y = r.cy - 6; y <= 45; y++) {
      for (let x = r.cx - 8; x <= r.cx + 8; x++) {
        const dx = Math.abs(x - r.cx);
        let elev: 1 | 2 | 3 | 4 = 1;
        if (y <= r.cy + 2 && dx <= 4) {
          elev = 4;
        } else if (y <= r.cy + 8 && dx <= 6) {
          elev = 3;
        } else if (!r.cliff && y <= r.cy + 14 && dx <= 7) {
          elev = 2;
        } else if (r.cliff && y <= r.cy + 12 && dx <= 6) {
          // Steep cliff: elevation 3 directly drops to elevation 1 at y = r.cy + 13!
          elev = 3;
        } else if (y <= 43 && dx <= 7) {
          elev = 1;
        }
        if (elev > tiles[y][x].elevation) {
          tiles[y][x].elevation = elev;
          tiles[y][x].terrain = elev >= 3 ? 'mountain' : 'grass';
        }
      }
    }
  }

  return tiles;
}

describe('Phase 4 B2: Dynamic Mountain Streams, Waterfalls & Reservoir Surface Hook', () => {
  beforeEach(() => {
    resetMountainStreamCache();
  });

  it('traces multiple monotonically descending mountain streams from highland ridges (elevation >= 3) to water', () => {
    const tiles = buildAlpineRangeTiles();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);

    const streams = traceMountainStreams(tiles, mesh);
    expect(streams.length).toBeGreaterThanOrEqual(3);
    expect(streams.length).toBeLessThanOrEqual(MAX_MOUNTAIN_STREAMS);

    for (const st of streams) {
      const [sx, sy] = st.src;
      expect(tiles[sy][sx].elevation).toBeGreaterThanOrEqual(MIN_SOURCE_ELEVATION);

      const [mx, my] = st.mouth;
      expect(isWaterTile(tiles[my][mx]) || isReservoirTile(tiles[my][mx])).toBe(true);

      // Monotonic non-increasing tile elevations from source to mouth
      for (let i = 1; i < st.tiles.length; i++) {
        expect(st.tiles[i][2]).toBeLessThanOrEqual(st.tiles[i - 1][2]);
      }

      // Monotonic non-increasing world Y along smooth centerline
      expect(st.pts.length).toBeGreaterThanOrEqual(6);
      for (let i = 1; i < st.pts.length; i++) {
        expect(st.pts[i][1]).toBeLessThanOrEqual(st.pts[i - 1][1] + 1e-9);
      }
      // Overall elevation drops substantially from highland source to water
      expect(st.pts[0][1]).toBeGreaterThan(st.pts[st.pts.length - 1][1] + ELEV_UNIT);
    }
  });

  it('emits cascading waterfall ribbons and white-water foam plunge pools on steep cliff drops with clean cliff clearance', () => {
    const tiles = buildAlpineRangeTiles();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);

    const streams = traceMountainStreams(tiles, mesh);
    const allFalls = streams.flatMap((s) => s.waterfalls);
    expect(allFalls.length).toBeGreaterThanOrEqual(3);

    // At least one steep cliff drop (deltaElev >= 2) and valid dropH
    expect(allFalls.some((wf) => wf.deltaElev >= 2)).toBe(true);
    for (const wf of allFalls) {
      expect(wf.deltaElev).toBeGreaterThanOrEqual(1);
      expect(wf.dropH).toBeGreaterThan(ELEV_UNIT * 0.4);
      expect(wf.crest[1]).toBeGreaterThan(wf.plunge[1]);
    }

    // Build all chunks covering the streams and verify geometry validity, color gradient & cliff clearance
    const touchedChunks = new Set<string>();
    for (const st of streams) {
      for (const p of st.pts) touchedChunks.add(`${Math.floor(p[0] / CHUNK)},${Math.floor(p[2] / CHUNK)}`);
      for (const wf of st.waterfalls) touchedChunks.add(`${Math.floor(wf.crest[0] / CHUNK)},${Math.floor(wf.crest[2] / CHUNK)}`);
    }

    let solidTris = 0;
    let glassTris = 0;
    const distinctGlassColors = new Set<string>();

    for (const key of touchedChunks) {
      const [cx, cy] = key.split(',').map(Number);
      const ctxPlain = makeCtx(tiles, mesh, cx, cy, false);
      buildWaterChunk(ctxPlain);

      assertFiniteUnitNormalsAndClean(ctxPlain.batches.solid, `solid(${cx},${cy})`);
      assertFiniteUnitNormalsAndClean(ctxPlain.batches.glass, `glass(${cx},${cy})`);
      assertFiniteUnitNormalsAndClean(ctxPlain.batches.water, `water(${cx},${cy})`);

      solidTris += ctxPlain.batches.solid.pos.length / 9;
      glassTris += ctxPlain.batches.glass.pos.length / 9;

      for (let i = 0; i < ctxPlain.batches.glass.col.length; i += 3) {
        distinctGlassColors.add(
          `${ctxPlain.batches.glass.col[i].toFixed(2)},${ctxPlain.batches.glass.col[i + 1].toFixed(2)},${ctxPlain.batches.glass.col[i + 2].toFixed(2)}`
        );
      }

      // LOD near triangle count must match plain build exactly
      const ctxLod = makeCtx(tiles, mesh, cx, cy, true);
      buildWaterChunk(ctxLod);
      const lodSolidNear = (ctxLod.batches.solid.pos.length + (ctxLod.batches.solid.lodNear?.pos.length ?? 0)) / 9;
      const lodGlassNear = (ctxLod.batches.glass.pos.length + (ctxLod.batches.glass.lodNear?.pos.length ?? 0)) / 9;
      expect(lodSolidNear).toBe(ctxPlain.batches.solid.pos.length / 9);
      expect(lodGlassNear).toBe(ctxPlain.batches.glass.pos.length / 9);
    }

    expect(solidTris).toBeGreaterThan(100);
    expect(glassTris).toBeGreaterThan(80);
    // Flowing vertical aeration / foam gradient yields multiple distinct aqua/foam shades
    expect(distinctGlassColors.size).toBeGreaterThanOrEqual(4);

    // Verify waterfall ribbon vertices clear the cliff face outward (zero z-fighting)
    const sampleWf = allFalls[0];
    const wfCx = Math.floor(sampleWf.crest[0] / CHUNK);
    const wfCy = Math.floor(sampleWf.crest[2] / CHUNK);
    const wfCtx = makeCtx(tiles, mesh, wfCx, wfCy, false);
    buildWaterChunk(wfCtx);

    const [fx, fz] = sampleWf.dir;
    const edgeMidX = (sampleWf.fromTile[0] + sampleWf.toTile[0]) * 0.5 + 0.5;
    const edgeMidZ = (sampleWf.fromTile[1] + sampleWf.toTile[1]) * 0.5 + 0.5;
    let foundMidFallVerts = 0;
    const gPos = wfCtx.batches.glass.pos;
    for (let i = 0; i < gPos.length; i += 3) {
      const x = gPos[i], y = gPos[i + 1], z = gPos[i + 2];
      // Mid-cascade vertices around this waterfall
      if (
        Math.hypot(x - edgeMidX, z - edgeMidZ) < 0.75 &&
        y < sampleWf.crest[1] - 0.06 &&
        y > sampleWf.plunge[1] + 0.06
      ) {
        foundMidFallVerts++;
        const surfY = terrainSurfaceHeightAt(mesh, tiles, x, z);
        const alongDir = (x - sampleWf.crest[0]) * fx + (z - sampleWf.crest[2]) * fz;
        expect(alongDir).toBeGreaterThanOrEqual(WATERFALL_CLIFF_CLEARANCE - 1e-4);
        expect(y).toBeGreaterThanOrEqual(surfY + 0.015);
      }
    }
    expect(foundMidFallVerts).toBeGreaterThan(0);

    // Verify waterfall crest spill lip quad has upward (+Y) and outward (+dir) normal (visible under FrontSide culling)
    const sPos = wfCtx.batches.solid.pos;
    const sNor = wfCtx.batches.solid.nor;
    let foundCrestLip = 0;
    for (let t = 0; t < sPos.length; t += 9) {
      const cx = (sPos[t] + sPos[t + 3] + sPos[t + 6]) / 3;
      const cy = (sPos[t + 1] + sPos[t + 4] + sPos[t + 7]) / 3;
      const cz = (sPos[t + 2] + sPos[t + 5] + sPos[t + 8]) / 3;
      if (Math.hypot(cx - sampleWf.crest[0], cz - sampleWf.crest[2]) < 0.18 && Math.abs(cy - sampleWf.crest[1]) < 0.08) {
        const nx = sNor[t], ny = sNor[t + 1], nz = sNor[t + 2];
        const outDot = nx * fx + nz * fz;
        if (ny > 0.5 && outDot >= -1e-4) {
          foundCrestLip++;
        }
      }
    }
    expect(foundCrestLip).toBeGreaterThanOrEqual(2);
  });

  it('routes streams cleanly around buildings and roads and tracks dirty chunks on edit', () => {
    const tiles = buildAlpineRangeTiles();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);

    const initial = getMountainStreams(tiles, mesh);
    expect(initial.length).toBeGreaterThanOrEqual(3);
    takeMountainStreamDirtyChunks();

    // Place a building directly on an interior tile of stream 0
    const target = initial[0];
    const midIdx = Math.floor(target.tiles.length / 2);
    const [bx, by] = target.tiles[midIdx];
    tiles[by][bx].structure = 'house';
    // Also place a road right next to it
    tiles[by][bx + 1].structure = 'road';
    mesh.rebuildIfNeeded(tiles, 2);

    const rerouted = getMountainStreams(tiles, mesh, -1);
    const dirty = takeMountainStreamDirtyChunks();

    // Every chunk whose stream share changed was reported dirty
    expect(dirty.length).toBeGreaterThan(0);

    // No traced mountain stream may ever pass through a building or road
    for (const st of rerouted) {
      for (const [tx, ty] of st.tiles) {
        expect(tiles[ty][tx].structure).toBe('none');
        expect(tiles[ty][tx].zone).toBe('none');
      }
    }
  });

  it('renders impounded highland reservoir water sheets and rims only on tiles with reservoirDepth > 0', () => {
    const tiles = makeBlankTiles(2, 'grass');
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);

    // Baseline: un-impounded highland chunk emits zero water and zero solid geometry
    const cleanCtx = makeCtx(tiles, mesh, 2, 2, false);
    buildWaterChunk(cleanCtx);
    expect(cleanCtx.batches.water.pos.length).toBe(0);
    expect(cleanCtx.batches.solid.pos.length).toBe(0);

    // Populate a 3x3 impounded upland reservoir basin in chunk (2, 2) (tiles 34..36 x 34..36)
    const explicitY = 2 * ELEV_UNIT + 0.42;
    for (let y = 34; y <= 36; y++) {
      for (let x = 34; x <= 36; x++) {
        const t = tiles[y][x] as Tile & ReservoirTileFields;
        t.reservoirDepth = 0.42;
        t.reservoirWaterY = explicitY;
        expect(getReservoirDepth(t)).toBe(0.42);
        expect(isReservoirTile(t)).toBe(true);
        expect(resolveReservoirSurfaceY(tiles, mesh, x, y)).toBeCloseTo(explicitY, 6);
      }
    }

    // Place a second single-tile reservoir using ONLY `reservoirDepth` (no explicit `reservoirWaterY`)
    const implicitTile = tiles[40][40] as Tile & ReservoirTileFields;
    implicitTile.reservoirDepth = 0.25;
    const expectedImplicitY = Math.max(tileBaseY(tiles[40][40]), terrainSurfaceHeightAt(mesh, tiles, 40.5, 40.5)) + 0.25;
    expect(resolveReservoirSurfaceY(tiles, mesh, 40, 40)).toBeCloseTo(expectedImplicitY, 6);

    const resCtx = makeCtx(tiles, mesh, 2, 2, false);
    buildWaterChunk(resCtx);

    assertFiniteUnitNormalsAndClean(resCtx.batches.water, 'reservoir water');
    assertFiniteUnitNormalsAndClean(resCtx.batches.solid, 'reservoir rim');

    // 10 reservoir tiles * 8 tris/tile = 80 water triangles
    expect(resCtx.batches.water.pos.length / 9).toBe(80);
    expect(resCtx.batches.water.useEmis).toBe(true);
    // Shoreline rim emitted around non-reservoir land edges
    expect(resCtx.batches.solid.pos.length).toBeGreaterThan(0);

    // Every emitted water vertex sits cleanly above sea level at the impounded elevation with +Y normal
    const wPos = resCtx.batches.water.pos;
    const wNor = resCtx.batches.water.nor;
    for (let i = 0; i < wPos.length; i += 3) {
      expect(wPos[i + 1]).toBeGreaterThan(WATER_Y + 0.2);
      expect(wNor[i]).toBe(0);
      expect(wNor[i + 1]).toBe(1);
      expect(wNor[i + 2]).toBe(0);
    }

    // Interior reservoir center vertex has deeper aEmis than outer shore edge vertices
    let minEmis = Infinity;
    let maxEmis = -Infinity;
    for (let i = 0; i < resCtx.batches.water.emis.length; i++) {
      const e = resCtx.batches.water.emis[i];
      if (e < minEmis) minEmis = e;
      if (e > maxEmis) maxEmis = e;
    }
    expect(minEmis).toBeLessThan(0.25);
    expect(maxEmis).toBeGreaterThan(0.8);

    // Un-impounded neighboring chunk (3, 3) stays completely untouched
    const otherCtx = makeCtx(tiles, mesh, 3, 3, false);
    buildWaterChunk(otherCtx);
    expect(otherCtx.batches.water.pos.length).toBe(0);
    expect(otherCtx.batches.solid.pos.length).toBe(0);

    // Water shader preserves iso-water-v11 cache key (gfxWater + reservoir guard) and guards ocean sea-level rise off elevated reservoirs
    const mat = getWaterMaterial();
    expect(mat.customProgramCacheKey()).toBe('iso-water-v11');
    const stub = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}',
      fragmentShader:
        '#include <common>\n#include <color_fragment>\nvec4 diffuseColor = vec4( diffuse, opacity );\n#include <roughnessmap_fragment>\n#include <emissivemap_fragment>\n#include <normal_fragment_maps>\n#include <fog_fragment>',
    };
    mat.onBeforeCompile(stub as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(stub.vertexShader).toContain('uSeaRise * 0.075');
    expect(stub.vertexShader).toContain('step(transformed.y, 0.0)');
    expect(MIN_RESERVOIR_Y).toBeGreaterThan(0.0);

    // Zero coplanar overlaps on the 3x3 reservoir basin rims & foam, and all rim vertices stay flush within tile bounds
    expect(findCoplanarOverlaps([resCtx.batches.solid])).toEqual([]);
    const rPos = resCtx.batches.solid.pos;
    for (let i = 0; i < rPos.length; i += 3) {
      const rx = rPos[i], rz = rPos[i + 2];
      const inBasin = rx >= 34 - 1e-6 && rx <= 37 + 1e-6 && rz >= 34 - 1e-6 && rz <= 37 + 1e-6;
      const inSingle = rx >= 40 - 1e-6 && rx <= 41 + 1e-6 && rz >= 40 - 1e-6 && rz <= 41 + 1e-6;
      expect(inBasin || inSingle, `rim vertex (${rx}, ${rz}) must stay within reservoir tile bounds`).toBe(true);
    }
    // Check no two upward-facing (+Y) triangles in the 3x3 basin overlap in XZ on the same Y plane (catches same-color corner overlaps too)
    const upPlanes = new Map<number, Array<[number, number, number, number]>>();
    const rNor = resCtx.batches.solid.nor;
    for (let t = 0; t < rPos.length; t += 9) {
      if (rNor[t + 1] <= 0.99) continue;
      const yKey = Math.round(rPos[t + 1] * 1000);
      const minX = Math.min(rPos[t], rPos[t + 3], rPos[t + 6]);
      const maxX = Math.max(rPos[t], rPos[t + 3], rPos[t + 6]);
      const minZ = Math.min(rPos[t + 2], rPos[t + 5], rPos[t + 8]);
      const maxZ = Math.max(rPos[t + 2], rPos[t + 5], rPos[t + 8]);
      // Only compare across distinct quads (grouped by 2 consecutive triangles)
      if ((t / 9) % 2 === 1) continue;
      const list = upPlanes.get(yKey) ?? [];
      for (const [ox0, ox1, oz0, oz1] of list) {
        const ovX = Math.min(maxX, ox1) - Math.max(minX, ox0);
        const ovZ = Math.min(maxZ, oz1) - Math.max(minZ, oz0);
        expect(ovX > 1e-4 && ovZ > 1e-4, `coplanar +Y quad overlap at yKey=${yKey}`).toBe(false);
      }
      list.push([minX, maxX, minZ, maxZ]);
      upPlanes.set(yKey, list);
    }
  });

  it('allows highland mountain streams to feed naturally into an impounded upland reservoir', () => {
    const tiles = makeBlankTiles(1, 'grass');
    // Highland ridge at y = 20..26 (elev 4 -> 3), impounded reservoir at y = 28..32 (elev 2)
    for (let y = 20; y <= 23; y++) {
      for (let x = 32; x <= 40; x++) {
        tiles[y][x].elevation = 4;
        tiles[y][x].terrain = 'mountain';
      }
    }
    for (let y = 24; y <= 27; y++) {
      for (let x = 32; x <= 40; x++) {
        tiles[y][x].elevation = 3;
        tiles[y][x].terrain = 'mountain';
      }
    }
    for (let y = 28; y <= 32; y++) {
      for (let x = 32; x <= 40; x++) {
        tiles[y][x].elevation = 2;
        const rt = tiles[y][x] as Tile & ReservoirTileFields;
        rt.reservoirDepth = 0.28;
        rt.reservoirWaterY = 2 * ELEV_UNIT + 0.28;
      }
    }

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);

    const streams = traceMountainStreams(tiles, mesh);
    expect(streams.length).toBeGreaterThanOrEqual(1);
    expect(streams.some((s) => isReservoirTile(tiles[s.mouth[1]][s.mouth[0]]))).toBe(true);

    // Updating reservoirWaterY invalidates cached feeding streams immediately and reports dirty chunks
    const cached1 = getMountainStreams(tiles, mesh, -1);
    takeMountainStreamDirtyChunks();
    const resStream = cached1.find((s) => isReservoirTile(tiles[s.mouth[1]][s.mouth[0]]))!;
    expect(resStream).toBeDefined();
    const oldMouthY = resStream.mouthY;
    const newWaterY = oldMouthY + 0.18;
    for (let y = 28; y <= 32; y++) {
      for (let x = 32; x <= 40; x++) {
        (tiles[y][x] as Tile & ReservoirTileFields).reservoirWaterY = newWaterY;
      }
    }
    const cached2 = getMountainStreams(tiles, mesh, -1);
    const updatedStream = cached2.find((s) => isReservoirTile(tiles[s.mouth[1]][s.mouth[0]]))!;
    expect(updatedStream.mouthY).toBeCloseTo(newWaterY, 5);
    expect(takeMountainStreamDirtyChunks().length).toBeGreaterThan(0);

    // Switching to a new world clears any undrained dirty chunks from the previous world
    const tilesA = buildAlpineRangeTiles();
    const meshA = new TerrainMeshCache();
    meshA.rebuildIfNeeded(tilesA, 1);
    const sA = getMountainStreams(tilesA, meshA, -1);
    takeMountainStreamDirtyChunks();
    const [bx, by] = sA[0].tiles[Math.floor(sA[0].tiles.length / 2)];
    tilesA[by][bx].structure = 'house';
    meshA.rebuildIfNeeded(tilesA, 2);
    getMountainStreams(tilesA, meshA, -1); // populates dirtyChunks without draining

    const flatWorld = makeBlankTiles(1, 'grass');
    const flatMesh = new TerrainMeshCache();
    flatMesh.rebuildIfNeeded(flatWorld, 1);
    expect(getMountainStreams(flatWorld, flatMesh, -1)).toEqual([]);
    expect(takeMountainStreamDirtyChunks()).toEqual([]);

    // Non-terrain edit on flat map reuses cached empty array without rescanning
    flatWorld[20][20].structure = 'house';
    flatMesh.rebuildIfNeeded(flatWorld, 2);
    expect(getMountainStreams(flatWorld, flatMesh, -1)).toEqual([]);
  });

  it('is 100% deterministic across repeated traces and chunk builds', () => {
    const tiles = buildAlpineRangeTiles();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(tiles, 1);

    const runA = traceMountainStreams(tiles, mesh);
    resetMountainStreamCache();
    const runB = traceMountainStreams(tiles, mesh);
    expect(runA).toEqual(runB);

    const ctxA = makeCtx(tiles, mesh, 1, 2, false);
    buildWaterChunk(ctxA);
    resetMountainStreamCache();
    const ctxB = makeCtx(tiles, mesh, 1, 2, false);
    buildWaterChunk(ctxB);

    expect(Array.from(ctxA.batches.solid.pos)).toEqual(Array.from(ctxB.batches.solid.pos));
    expect(Array.from(ctxA.batches.glass.pos)).toEqual(Array.from(ctxB.batches.glass.pos));
    expect(Array.from(ctxA.batches.water.pos)).toEqual(Array.from(ctxB.batches.water.pos));
  });
});
