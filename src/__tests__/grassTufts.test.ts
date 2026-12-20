/**
 * Grass tufts (3D polish pass, design section 3b): tiny three-sided tents of darker grass scattered over open meadow,
 * merged into the near tree batch only. They add texture to the ground at normal zoom and vanish with the near LOD when
 * zoomed out (the far tree batch never changes). Budget: at most 200 tufts (600 triangles) per chunk and 150k triangles
 * over the showcase. Exclusions mirror what wild trees already read, so no new chunk-signature input is needed.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { isNearLava, streamBedTest } from '../render3d/terrain3d.ts';
import { terrainSurfaceHeightAt } from '../render3d/terrainField.ts';
import {
  TUFT_CHUNK_TRI_CAP,
  TUFT_MAP_TRI_CAP,
  TUFT_MAX_PER_TILE,
  TUFT_TRIS,
  buildVegetationChunk,
  emitGrassTuft,
  planGrassTufts,
  thinEvenly,
  type TuftPlan,
} from '../render3d/vegetation3d.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE, type Season } from '../types.ts';
import { ctxFor } from './helpers/render3dProbe.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { SHOWCASE_SIM_TIMEOUT_MS } from './support/timeouts.ts';

type AB = { grassTufts?: boolean };
const setFlag = (v: boolean | undefined): void => {
  (globalThis as { __perfAB?: AB }).__perfAB = v === undefined ? undefined : { grassTufts: v };
};
afterEach(() => setFlag(undefined));

const tris = (b: GeoBatch): number => b.pos.length / 9;
const MAX_TUFTS_PER_CHUNK = TUFT_CHUNK_TRI_CAP / TUFT_TRIS;

describe('emitGrassTuft', () => {
  const plan: TuftPlan = { x: 10.5, y: 2, z: 7.25, h: 0.05, r: 0.02, rot: 0.7, col: [0.3, 0.5, 0.2] };

  it('is a three-sided tent: 3 triangles, apex over the base, outward and upward faces, no base', () => {
    const g = new GeoBatch();
    emitGrassTuft(g, plan);
    expect(tris(g)).toBe(TUFT_TRIS);
    expect(TUFT_TRIS).toBe(3);
    const apex = [plan.x + 0.25 * plan.r * Math.cos(plan.rot), plan.y + plan.h, plan.z + 0.25 * plan.r * Math.sin(plan.rot)];
    const { pos, nor, col } = g;
    let apexVerts = 0;
    for (let i = 0; i < pos.length; i += 3) {
      const onApex = Math.abs(pos[i] - apex[0]) < 1e-9 && Math.abs(pos[i + 1] - apex[1]) < 1e-9 && Math.abs(pos[i + 2] - apex[2]) < 1e-9;
      if (onApex) apexVerts++;
      else {
        // base corners sit on the ground at radius r from the tuft centre
        expect(pos[i + 1]).toBeCloseTo(plan.y, 9);
        expect(Math.hypot(pos[i] - plan.x, pos[i + 2] - plan.z)).toBeCloseTo(plan.r, 9);
      }
      expect(col[i]).toBeCloseTo(plan.col[0], 9);
      expect(col[i + 1]).toBeCloseTo(plan.col[1], 9);
      expect(col[i + 2]).toBeCloseTo(plan.col[2], 9);
    }
    expect(apexVerts).toBe(3);
    // every face leans outward from the centre and up (a tent seen from outside, never from below)
    for (let f = 0; f < pos.length; f += 9) {
      const cx = (pos[f] + pos[f + 3] + pos[f + 6]) / 3 - plan.x;
      const cz = (pos[f + 2] + pos[f + 5] + pos[f + 8]) / 3 - plan.z;
      expect(nor[f + 1]).toBeGreaterThan(0);
      expect(nor[f] * cx + nor[f + 2] * cz).toBeGreaterThan(0);
    }
  });
});

describe('grass tufts on the showcase map', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;
  const plans: TuftPlan[][] = [];

  const chunkCtx = (cx: number, cy: number, season: Season = 'Summer') => {
    const ctx = ctxFor(world, mesh, cx, cy);
    ctx.season = season;
    return ctx;
  };

  beforeAll(async () => {
    world = createShowcaseMetropolis();
    world.getSnowyWinter = () => false;
    mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
      await yieldToEventLoop();
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) plans.push(planGrassTufts(chunkCtx(cx, cy)));
    }
  }, SHOWCASE_SIM_TIMEOUT_MS);

  it('keeps every chunk under the triangle cap and the whole map under the map cap, and does scatter tufts', () => {
    let total = 0, capped = 0;
    for (const p of plans) {
      expect(p.length * TUFT_TRIS).toBeLessThanOrEqual(TUFT_CHUNK_TRI_CAP);
      if (p.length === MAX_TUFTS_PER_CHUNK) capped++;
      total += p.length * TUFT_TRIS;
    }
    console.log(`grass tufts: ${total / TUFT_TRIS} tufts, ${total} triangles over the showcase, ${capped} chunks at the cap`);
    expect(total).toBeGreaterThan(20_000);
    expect(total).toBeLessThanOrEqual(TUFT_MAP_TRI_CAP);
  });

  it('plans only bare meadow: no water, sand, forest, lava, zoned, built, deck or tunnel tiles, nothing on a stream', () => {
    let points = 0;
    for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        const onStream = streamBedTest(world.tiles, mesh, cy * CHUNKS_PER_SIDE + cx);
        for (const p of plans[cy * CHUNKS_PER_SIDE + cx]) {
          points++;
          const tx = Math.floor(p.x), ty = Math.floor(p.z);
          expect(tx >= cx * CHUNK && tx < (cx + 1) * CHUNK && ty >= cy * CHUNK && ty < (cy + 1) * CHUNK).toBe(true);
          const t = world.tiles[ty][tx];
          const why = `${tx},${ty} ${t.terrain}/${t.structure}/${t.zone}`;
          expect(['grass', 'fertile', 'hill', 'mountain'].includes(t.terrain), why).toBe(true);
          if (t.terrain === 'mountain') expect(t.elevation, why).toBeLessThan(3);
          expect(t.structure, why).toBe('none');
          expect(t.zone, why).toBe('none');
          expect(Boolean(t.elevatedDeck || t.isTunnel || t.tunnelTube), why).toBe(false);
          expect(isNearLava(world.tiles, tx, ty, 2), why).toBe(false);
          expect(onStream(p.x, p.z), why).toBe(false);
          // inside the tile, small and dark enough to read as texture
          expect(p.x - tx).toBeGreaterThanOrEqual(0.1 - 1e-9);
          expect(p.x - tx).toBeLessThanOrEqual(0.9 + 1e-9);
          expect(p.z - ty).toBeGreaterThanOrEqual(0.1 - 1e-9);
          expect(p.z - ty).toBeLessThanOrEqual(0.9 + 1e-9);
          expect(p.h).toBeGreaterThanOrEqual(0.034);
          expect(p.h).toBeLessThanOrEqual(0.058);
          expect(p.r).toBeGreaterThanOrEqual(0.018);
          expect(p.r).toBeLessThanOrEqual(0.026);
        }
      }
    }
    expect(points).toBeGreaterThan(0);
  });

  it('puts at most TUFT_MAX_PER_TILE tufts on a tile, keeps them off risers and sits the base just under the ground', () => {
    let checked = 0;
    for (let k = 0; k < plans.length; k++) {
      const perTile = new Map<number, number>();
      for (const p of plans[k]) {
        const key = Math.floor(p.z) * MAP_SIZE + Math.floor(p.x);
        perTile.set(key, (perTile.get(key) ?? 0) + 1);
      }
      for (const n of perTile.values()) expect(n).toBeLessThanOrEqual(TUFT_MAX_PER_TILE);
      // oracle: the unmemoised surface height, on every 9th point (the memoised sampler is bit-identical, perfBudget.test.ts)
      for (let i = 0; i < plans[k].length; i += 9) {
        const p = plans[k][i];
        const ground = terrainSurfaceHeightAt(mesh, world.tiles, p.x, p.z);
        expect(p.y).toBeCloseTo(ground - 0.002, 9);
        const hx = terrainSurfaceHeightAt(mesh, world.tiles, p.x + 0.07, p.z), hx2 = terrainSurfaceHeightAt(mesh, world.tiles, p.x - 0.07, p.z);
        const hz = terrainSurfaceHeightAt(mesh, world.tiles, p.x, p.z + 0.07), hz2 = terrainSurfaceHeightAt(mesh, world.tiles, p.x, p.z - 0.07);
        expect(Math.max(Math.abs(hx - hx2), Math.abs(hz - hz2))).toBeLessThanOrEqual(0.07);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('thins a crowded chunk evenly (not by cutting its last rows), keeping order', () => {
    const items = Array.from({ length: 1000 }, (_, i) => i);
    const kept = thinEvenly(items, 200);
    expect(kept.length).toBe(200);
    expect(kept[0]).toBeLessThan(5);
    expect(kept[kept.length - 1]).toBeGreaterThan(994);
    for (let i = 1; i < kept.length; i++) {
      expect(kept[i]).toBeGreaterThan(kept[i - 1]);
      expect(kept[i] - kept[i - 1]).toBeLessThanOrEqual(6); // a plain cut would leave one gap of 800
    }
    expect(thinEvenly([1, 2, 3], 200)).toEqual([1, 2, 3]);
    expect(thinEvenly(items, 1000)).toEqual(items);
    // the showcase has crowded chunks, and they land exactly on the cap
    expect(plans.filter((p) => p.length === MAX_TUFTS_PER_CHUNK).length).toBeGreaterThan(0);
  });

  it('is deterministic', () => {
    for (const [cx, cy] of [[7, 7], [3, 9], [12, 4]]) {
      expect(planGrassTufts(chunkCtx(cx, cy))).toEqual(plans[cy * CHUNKS_PER_SIDE + cx]);
    }
  });

  it('plans nothing in a snowy Winter, and a mild Winter and Autumn keep the tufts with seasonal colour', () => {
    world.getSnowyWinter = () => true;
    for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) expect(planGrassTufts(chunkCtx(cx, cy, 'Winter'))).toEqual([]);
    world.getSnowyWinter = () => false;
    const k = 7 * CHUNKS_PER_SIDE + 7;
    const summer = plans[k];
    expect(summer.length).toBeGreaterThan(0);
    for (const season of ['Winter', 'Autumn'] as const) {
      const other = planGrassTufts(chunkCtx(7, 7, season));
      expect(other.length).toBe(summer.length);
      expect(other.some((p, i) => p.col.some((c, j) => Math.abs(c - summer[i].col[j]) > 1e-3))).toBe(true);
      // same places, only the colour changes
      expect(other.map((p) => [p.x, p.y, p.z, p.h, p.r, p.rot])).toEqual(summer.map((p) => [p.x, p.y, p.z, p.h, p.r, p.rot]));
    }
  });

  it('grows only the near tree batch, by exactly TUFT_TRIS per planned tuft; far trees and plain builds are unchanged', async () => {
    // a spread of chunks: the capture bookmarks plus every 23rd chunk, keeping those that have tufts
    const marks = [[116, 126], [120, 120], [132, 120], [128, 124]].map(([x, y]) => Math.floor(y / CHUNK) * CHUNKS_PER_SIDE + Math.floor(x / CHUNK));
    const picks = [...new Set([...marks, ...Array.from({ length: 12 }, (_, i) => i * 23)])];
    let grew = 0;
    for (const k of picks) {
      await yieldToEventLoop();
      const cx = k % CHUNKS_PER_SIDE, cy = Math.floor(k / CHUNKS_PER_SIDE);
      const build = (flag: boolean, pair: boolean): { near: number; far: number; solid: number } => {
        const ctx = chunkCtx(cx, cy);
        if (pair) {
          ctx.batches.treeNear = new GeoBatch();
          ctx.batches.treeFar = new GeoBatch();
        }
        setFlag(flag);
        buildVegetationChunk(ctx);
        setFlag(undefined);
        return { near: ctx.batches.treeNear ? tris(ctx.batches.treeNear) : 0, far: ctx.batches.treeFar ? tris(ctx.batches.treeFar) : 0, solid: tris(ctx.batches.solid) };
      };
      const on = build(true, true), off = build(false, true);
      const n = plans[k].length;
      expect(on.far, `chunk ${k} far`).toBe(off.far);
      expect(on.near - off.near, `chunk ${k} near`).toBe(TUFT_TRIS * n);
      expect(on.solid, `chunk ${k} solid`).toBe(off.solid);
      // without the tree LOD pair (tests, tools) trees go into `solid`, which must not change at all
      const plainOn = build(true, false), plainOff = build(false, false);
      expect(plainOn.solid, `chunk ${k} plain`).toBe(plainOff.solid);
      if (n > 0) grew++;
    }
    expect(grew).toBeGreaterThan(3);
  }, SHOWCASE_SIM_TIMEOUT_MS);
});

describe('grass tufts around lava', () => {
  it('stay off lava, burnt ground and the two-tile lava shore', () => {
    const world = new WorldState('volcanic_caldera', 95432);
    world.getSnowyWinter = () => false;
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    let lava: { x: number; y: number } | null = null;
    for (let y = 0; y < MAP_SIZE && !lava; y++) for (let x = 0; x < MAP_SIZE; x++) if (world.tiles[y][x].terrain === 'lava') { lava = { x, y }; break; }
    expect(lava).not.toBeNull();
    let points = 0;
    const cx0 = Math.floor(lava!.x / CHUNK), cy0 = Math.floor(lava!.y / CHUNK);
    for (let cy = Math.max(0, cy0 - 1); cy <= Math.min(CHUNKS_PER_SIDE - 1, cy0 + 1); cy++) {
      for (let cx = Math.max(0, cx0 - 1); cx <= Math.min(CHUNKS_PER_SIDE - 1, cx0 + 1); cx++) {
        for (const p of planGrassTufts(ctxFor(world, mesh, cx, cy))) {
          points++;
          const tx = Math.floor(p.x), ty = Math.floor(p.z);
          const t = world.tiles[ty][tx];
          expect(t.terrain === 'lava' || t.terrain === 'scorched').toBe(false);
          expect(isNearLava(world.tiles, tx, ty, 2)).toBe(false);
        }
      }
    }
    expect(points).toBeGreaterThan(0);
  });
});
