import { describe, expect, it } from 'vitest';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import { CORDON_RADIUS, ORD_LOOK, ordLookFor } from '../sim/ordinanceLooks.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { tileSig } from '../render3d/renderer3d.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { isMultiTilePrimary } from '../sim/constants.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import type { CityOrdinanceId, Tile } from '../types.ts';
import type { WorldState } from '../sim/engine.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

function newBatches(): ChunkBatches {
  return { solid: new GeoBatch(), emissive: new GeoBatch(), glass: new GeoBatch(), metal: new GeoBatch(), ground: new GeoBatch(), water: new GeoBatch() };
}
const tris = (b: ChunkBatches): number => (['solid', 'emissive', 'glass', 'metal'] as const).reduce((s, k) => s + b[k].vertexCount / 3, 0);

function setOrd(w: WorldState, ids: CityOrdinanceId[], on: boolean): void {
  const civ = w.getChosenCiv();
  for (const id of ids) civ.ordinances[id] = on;
  evaluateCitySystems(w);
}

function chunkOf(w: WorldState, pick: (t: Tile) => boolean): { cx: number; cy: number } {
  for (let y = 0; y < w.tiles.length; y++) {
    for (let x = 0; x < w.tiles[y].length; x++) {
      const t = w.tiles[y][x];
      if (t.ownerCivId === w.chosenCivId && pick(t)) return { cx: Math.floor(x / CHUNK), cy: Math.floor(y / CHUNK) };
    }
  }
  throw new Error('no matching tile');
}

describe('ordinance marks: which tiles get them', () => {
  const house = { structure: 'house', zone: 'residential', buildProgress: 100 } as Tile;
  const shop = { structure: 'emporium', zone: 'commercial', buildProgress: 100 } as Tile;
  const road = { structure: 'road', zone: 'none', buildProgress: 100 } as Tile;
  const cap = { x: 50, y: 50 };

  it('plants roofs on finished buildings only', () => {
    expect(ordLookFor(house, 1, 1, { green_roof_mandate: true }, cap)).toBe(ORD_LOOK.GREEN_ROOF);
    expect(ordLookFor(road, 1, 1, { green_roof_mandate: true }, cap)).toBe(0);
    expect(ordLookFor({ ...house, buildProgress: 40 } as Tile, 1, 1, { green_roof_mandate: true }, cap)).toBe(0);
  });
  it('lights neon on shops and heritage lamps on landmarks', () => {
    expect(ordLookFor(shop, 1, 1, { nightlife_24h: true }, cap)).toBe(ORD_LOOK.NEON);
    expect(ordLookFor(house, 1, 1, { nightlife_24h: true }, cap)).toBe(0);
    expect(ordLookFor({ ...house, historic: true } as Tile, 1, 1, { historic_zone: true }, cap)).toBe(ORD_LOOK.HERITAGE);
    expect(ordLookFor(house, 1, 1, { historic_zone: true }, cap)).toBe(0);
  });
  it('puts the toll cordon only on streets at the ring distance', () => {
    expect(ordLookFor(road, 50 + CORDON_RADIUS, 50, { congestion_pricing: true }, cap)).toBe(ORD_LOOK.TOLL_CORDON);
    expect(ordLookFor(road, 50 + CORDON_RADIUS - 1, 50, { congestion_pricing: true }, cap)).toBe(0);
    expect(ordLookFor(house, 50 + CORDON_RADIUS, 50, { congestion_pricing: true }, cap)).toBe(0);
    expect(ordLookFor(road, 50 + CORDON_RADIUS, 50, {}, cap)).toBe(0);
  });
  it('changes the render signature, so a chunk redraws', () => {
    const a = { ...house } as Tile;
    const b = { ...house, ordLook: ORD_LOOK.GREEN_ROOF } as Tile;
    expect(tileSig(a)).not.toBe(tileSig(b));
  });
});

describe('ordinance marks in a city', () => {
  it('stamps when enacted, clears when repealed, and does nothing with none on', () => {
    const w = createShowcaseMetropolis();
    expect(w.tiles.flat().some((t) => t.ordLook)).toBe(false);
    setOrd(w, ['green_roof_mandate', 'historic_zone', 'nightlife_24h', 'congestion_pricing'], true);
    const marks = w.tiles.flat().reduce((m, t) => m | (t.ordLook ?? 0), 0);
    expect(marks & ORD_LOOK.GREEN_ROOF).toBeTruthy();
    expect(marks & ORD_LOOK.NEON).toBeTruthy();
    setOrd(w, ['green_roof_mandate', 'historic_zone', 'nightlife_24h', 'congestion_pricing'], false);
    expect(w.tiles.flat().some((t) => t.ordLook)).toBe(false);
    expect(w.ordLookStamped).toBe(false);
  });
});

describe('ordinance marks in the 3D build', () => {
  it('green roofs and neon add geometry to a downtown chunk, and nothing changes with them off', () => {
    const w = createShowcaseMetropolis();
    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    const { cx, cy } = chunkOf(w, (t) => t.structure === 'office_tower' && t.buildProgress >= 100 && isMultiTilePrimary(t));
    const build = (): number => {
      const b = newBatches();
      buildBuildingsChunk({ state: w, tiles: w.tiles, mesh, x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK, season: 'Summer', batches: b });
      return tris(b);
    };
    const base = build();
    expect(build()).toBe(base); // deterministic
    setOrd(w, ['green_roof_mandate'], true);
    const green = build();
    expect(green).toBeGreaterThan(base);
    setOrd(w, ['green_roof_mandate'], false);
    expect(build()).toBe(base); // repeal restores the exact original geometry
    setOrd(w, ['nightlife_24h', 'historic_zone'], true);
    for (const row of w.tiles) for (const t of row) if (t.ownerCivId === w.chosenCivId && t.zone === 'residential') t.historic = true;
    evaluateCitySystems(w);
    expect(build()).toBeGreaterThan(base);
  }, SIM_TEST_TIMEOUT_MS);

  it('a toll gantry is drawn where a straight street crosses the cordon', () => {
    const w = createShowcaseMetropolis();
    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
    setOrd(w, ['congestion_pricing'], true);
    const chunks = new Set<string>();
    for (let y = 0; y < w.tiles.length; y++) {
      for (let x = 0; x < w.tiles[y].length; x++) {
        if ((w.tiles[y][x].ordLook ?? 0) & ORD_LOOK.TOLL_CORDON) chunks.add(`${Math.floor(x / CHUNK)},${Math.floor(y / CHUNK)}`);
      }
    }
    expect(chunks.size).toBeGreaterThan(0);
    const buildAll = (): number => {
      let total = 0;
      for (const key of chunks) {
        const [cx, cy] = key.split(',').map(Number);
        const b = newBatches();
        buildRoadsChunk({ state: w, tiles: w.tiles, mesh, x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK, season: 'Summer', batches: b });
        total += tris(b);
      }
      return total;
    };
    const withToll = buildAll();
    setOrd(w, ['congestion_pricing'], false);
    expect(withToll).toBeGreaterThan(buildAll());
  });
});
