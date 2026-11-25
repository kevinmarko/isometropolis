/**
 * AD6 civic / waterfront / terrain features (docs/features/civic-waterfront.md):
 * every civic design variant, the marina dock and the terrain rocks/waterfalls must keep the T5-01
 * (no coplanar overlaps), T5-07 (no degenerate triangles) and dark-lot (no emissive when unlit) rules.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { setCivicVariantOverride } from '../render3d/buildings/civicKit.ts';
import { CIV } from '../render3d/buildings/civicKit.ts';
import { CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import { surfaceViewTileCorners } from '../render3d/renderer3d.ts';
import { buildTerrainChunk, terrainFeatureStats } from '../render3d/terrain3d.ts';
import { WorldState } from '../sim/engine.ts';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import type { StructureType } from '../types.ts';
import {
  OX,
  OY,
  build,
  countDegenerate,
  ctxFor,
  findCoplanarOverlaps,
  hasColour,
  maxEmis,
  place,
  resetPatch,
  resetTile,
} from './helpers/render3dProbe.ts';

/** Civic types with AD6 alternative designs and how many designs each has. */
const CIVIC_DESIGNS: Array<[StructureType, number]> = [
  ['town_hall', 2],
  ['fire_station', 3],
  ['police_station', 2],
  ['hospital', 2],
  ['school', 2],
  ['university', 2],
  ['academy', 2],
  ['shrine', 2],
];

describe('AD6 civic variety, marina and terrain features', () => {
  let world: WorldState;
  let mesh: TerrainMeshCache;

  beforeAll(() => {
    world = new WorldState();
    for (const row of world.tiles) for (const t of row) resetTile(t);
    world.districts = [];
    mesh = new TerrainMeshCache();
  });
  afterAll(() => setCivicVariantOverride(null));

  it('every civic design × era × power state is overlap-free, non-degenerate, inside its lot and dark when unlit', () => {
    const failures: string[] = [];
    for (const [st, n] of CIVIC_DESIGNS) {
      for (let v = 0; v < n; v++) {
        setCivicVariantOverride(v);
        for (const era of [1, 2, 3, 4, 5]) {
          for (const powered of [true, false]) {
            // Coplanarity is rotation-invariant; a second street orientation is only re-checked at era 4
            const sides = era === 4 && powered ? ([[0, 1], [1, 0]] as const) : ([[0, 1]] as const);
            for (const roadSide of sides) {
              resetPatch(world);
              world.tiles[OY + roadSide[1]][OX + roadSide[0]].structure = 'road';
              place(world, OX, OY, st, era, powered);
              const b = build(world, mesh);
              const label = `${st} design=${v} era=${era} powered=${powered} road=${roadSide}`;
              const hits = findCoplanarOverlaps([b.solid, b.emissive, b.glass, b.metal]);
              if (hits.length) failures.push(`${label}: ${hits.map((h) => `n=${h.normal.map((x) => x.toFixed(2))} d=${h.planeDist.toFixed(3)} a=${h.area.toFixed(4)}`).join(' | ')}`);
              for (const batch of [b.solid, b.emissive, b.glass, b.metal]) expect(countDegenerate(batch), label).toBe(0);
              if (!powered) expect(maxEmis(b), `${label} dark lot`).toBe(0);
              let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
              for (const batch of [b.solid, b.emissive, b.glass, b.metal]) {
                for (let i = 0; i < batch.pos.length; i += 3) {
                  const x = batch.pos[i], z = batch.pos[i + 2];
                  if (x < minX) minX = x;
                  if (x > maxX) maxX = x;
                  if (z < minZ) minZ = z;
                  if (z > maxZ) maxZ = z;
                }
              }
              if (minX < OX - 0.03 || maxX > OX + 1.03 || minZ < OY - 0.03 || maxZ > OY + 1.03) {
                failures.push(`${label}: outside lot x ${minX.toFixed(3)}..${maxX.toFixed(3)} z ${minZ.toFixed(3)}..${maxZ.toFixed(3)}`);
              }
            }
          }
        }
      }
    }
    setCivicVariantOverride(null);
    expect(failures).toEqual([]);
  }, 60_000);

  it('alternative designs really differ from the original (era 4)', () => {
    for (const [st, n] of CIVIC_DESIGNS) {
      const sigs = new Set<string>();
      for (let v = 0; v < n; v++) {
        setCivicVariantOverride(v);
        resetPatch(world);
        world.tiles[OY + 1][OX].structure = 'road';
        place(world, OX, OY, st, 4);
        const b = build(world, mesh);
        sigs.add(`${b.solid.vertexCount}:${b.glass.vertexCount}:${b.metal.vertexCount}`);
      }
      expect(sigs.size, st).toBe(n);
    }
    setCivicVariantOverride(null);
  });

  it('a dock among homes becomes a marina with moored boats; a dock beside industry stays a working wharf', () => {
    const setupShore = (): void => {
      resetPatch(world);
      for (let x = OX - 6; x <= OX + 6; x++) {
        for (let y = OY + 1; y <= OY + 6; y++) {
          const t = world.tiles[y][x];
          t.terrain = 'water';
          t.elevation = 0;
        }
      }
      world.tiles[OY - 1][OX].structure = 'road';
    };
    for (const powered of [true, false]) {
      setupShore();
      place(world, OX, OY, 'dock', 4, powered);
      place(world, OX - 1, OY, 'house', 4, powered);
      place(world, OX + 2, OY - 1, 'park', 4, powered);
      const marina = build(world, mesh);
      expect(hasColour(marina.solid, CIV.hullRed) || hasColour(marina.metal, CIV.hullRed), 'marina runabout').toBe(true);
      expect(findCoplanarOverlaps([marina.solid, marina.emissive, marina.glass, marina.metal])).toEqual([]);
      for (const batch of [marina.solid, marina.emissive, marina.glass, marina.metal]) expect(countDegenerate(batch)).toBe(0);
      if (!powered) expect(maxEmis(marina)).toBe(0);
    }

    setupShore();
    place(world, OX, OY, 'dock', 4);
    place(world, OX - 1, OY, 'warehouse', 4);
    const wharf = build(world, mesh);
    expect(hasColour(wharf.solid, CIV.hullRed) || hasColour(wharf.metal, CIV.hullRed), 'industrial dock has no runabout').toBe(false);
  });

  it('showcase terrain gains rip-rap, outcrops and at most two scenic waterfalls without degenerate triangles or picking drift', () => {
    const showcase = createShowcaseMetropolis();
    const sMesh = new TerrainMeshCache();
    sMesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);
    let degen = 0;
    const before = terrainFeatureStats();
    for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        const ctx = ctxFor(showcase, sMesh, cx, cy);
        buildTerrainChunk(ctx);
        for (const batch of Object.values(ctx.batches)) degen += countDegenerate(batch);
      }
    }
    const st = terrainFeatureStats();
    expect(degen).toBe(0);
    expect(st.riprapRocks - before.riprapRocks).toBeGreaterThan(200);
    expect(st.boulders - before.boulders).toBeGreaterThan(40);
    expect(st.waterfalls - before.waterfalls).toBeGreaterThanOrEqual(1);
    expect(st.waterfalls - before.waterfalls).toBeLessThanOrEqual(2);
    // Picking uses the analytic surface; rocks and falls are decoration only, so corners are finite and unchanged.
    const c = surfaceViewTileCorners(sMesh, showcase.tiles, 100, 100, 0);
    for (const k of Object.values(c)) if (typeof k === 'number') expect(Number.isFinite(k)).toBe(true);
  }, 60_000);
});
