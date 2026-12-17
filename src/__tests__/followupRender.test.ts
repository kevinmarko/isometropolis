/**
 * Follow-up render fixes (agent R): round bloom halos for tiny night lights, no painted turf rectangle at airports,
 * and lava that keeps its colour under a snowy Winter. Shader edits are checked as text plus their pure helpers; the
 * look itself was verified in screenshots (captures/followups/R).
 */
// @ts-ignore vite ?raw import (no vite/client types in this tsconfig)
import rendererSource from '../render3d/renderer3d.ts?raw';
import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import {
  LAVA_EMIS_MAX,
  LAVA_EMIS_MIN,
  bloomBlurCoefficients,
  getEmissiveMaterial,
  isLavaEmis,
} from '../render3d/materials3d.ts';
import { buildTerrainChunk, lavaEmis } from '../render3d/terrain3d.ts';
import { WorldState } from '../sim/engine.ts';
import { STRUCTURE_DEFS, getFixedMultiTileDims } from '../sim/constants.ts';
import type { StructureType } from '../types.ts';
import { OX, OY, build, ctxFor, resetPatch } from './helpers/render3dProbe.ts';

describe('bloom blur kernel (round halos)', () => {
  it('falls off to a small fraction of the centre tap, unlike the stock near-box kernel', () => {
    for (const r of [3, 5, 7, 9, 11]) {
      const c = bloomBlurCoefficients(r);
      expect(c).toHaveLength(r);
      for (let i = 1; i < r; i++) expect(c[i]).toBeLessThan(c[i - 1]);
      // stock three.js: sigma = radius, so the last sampled tap keeps 66..78% of the centre weight (a box)
      const stock = Math.exp((-0.5 * (r - 1) * (r - 1)) / (r * r));
      expect(stock).toBeGreaterThan(0.6);
      expect(c[r - 1] / c[0]).toBeLessThan(0.4);
    }
  });

  it('is wired into the bloom pass in renderer3d.ts', () => {
    const src = rendererSource as string;
    expect(src).toMatch(/for \(const m of bloom\.separableBlurMaterials\)/);
    expect(src).toMatch(/gaussianCoefficients\.value = bloomBlurCoefficients\(/);
  });
});

describe('lava stays lava under snow', () => {
  it('isLavaEmis covers every lava tag and nothing in the neighbouring bands', () => {
    for (let k = 0; k <= 20; k++) {
      const e = lavaEmis(k / 20);
      expect(e).toBeGreaterThanOrEqual(LAVA_EMIS_MIN);
      expect(e).toBeLessThanOrEqual(LAVA_EMIS_MAX + 1e-9);
      expect(isLavaEmis(e)).toBe(true);
      expect(isLavaEmis(Math.fround(e))).toBe(true); // the attribute is float32 on the GPU
    }
    // coloured wash (3.0), neon, steady accents, night-only light and surfaces keep their behaviour
    for (const e of [0, 0.12, 0.5, 0.9, 1.5, 2.5, 2.9, 3.0, 3.88, 4.0, 4.5, 10.5, 16]) expect(isLavaEmis(e)).toBe(false);
  });

  it('the emissive material skips the snow blend for lava tags only', () => {
    const mat = getEmissiveMaterial();
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <common>\n#include <begin_vertex>\n',
      fragmentShader: '#include <common>\n#include <color_fragment>\n#include <normal_fragment_maps>\nvec3 totalEmissiveRadiance = emissive;\n',
    };
    mat.onBeforeCompile(shader as never, undefined as never);
    const frag = shader.fragmentShader;
    expect(frag).toMatch(/if \(vEmis < 4\.0 && !\(vEmis > 3\.09 && vEmis < 3\.73\)\)/);
    // the snow blend itself is still there
    expect(frag).toContain('cover');
  });
});

describe('lava heat ramp is smooth at night (no per-tile checkerboard)', () => {
  // [review-fix] the glow tag used to be one value per tile; it is per vertex now, so neighbouring tiles share edge values
  it('the glow tag varies across each lava triangle, stays in the lava band and is continuous between tiles', () => {
    const world = new WorldState();
    const mesh = new TerrainMeshCache();
    resetPatch(world);
    for (let y = OY - 4; y <= OY + 4; y++) for (let x = OX - 4; x <= OX + 4; x++) world.tiles[y][x].terrain = 'lava';
    world.markAllRenderDirty();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = ctxFor(world, mesh, 1, 1);
    buildTerrainChunk(ctx);
    const emis = ctx.batches.emissive.emis;
    const pos = ctx.batches.emissive.pos;
    expect(emis.length).toBeGreaterThan(9 * 6);
    let varying = 0;
    const atVertex = new Map<string, number>();
    for (let i = 0; i < emis.length; i++) {
      expect(isLavaEmis(emis[i]), `vertex ${i} tag ${emis[i]}`).toBe(true);
      const key = `${pos[i * 3].toFixed(3)},${pos[i * 3 + 2].toFixed(3)}`;
      const seen = atVertex.get(key);
      if (seen !== undefined) expect(emis[i]).toBeCloseTo(seen, 9); // one lattice vertex, one tag, whichever tile or triangle emits it
      atVertex.set(key, emis[i]);
    }
    for (let i = 0; i + 2 < emis.length; i += 3) if (Math.abs(emis[i] - emis[i + 1]) > 1e-6 || Math.abs(emis[i] - emis[i + 2]) > 1e-6) varying++;
    expect(varying).toBeGreaterThan(emis.length / 3 / 2);
  });
});

const AIRPORT_STRUCTS: readonly StructureType[] = ['airfield', 'regional_airport', 'international_airport'];

describe('airport lots show the terrain, not a painted lawn', () => {
  it('no airport lot emits green-dominant ground (the old turf pad and mown stripe)', () => {
    const world = new WorldState();
    const mesh = new TerrainMeshCache();
    for (const st of AIRPORT_STRUCTS) {
      for (const rot of [0, 1] as const) {
        resetPatch(world);
        const dims = getFixedMultiTileDims(st, rot) ?? { w: 1, h: 1 };
        for (let dy = 0; dy < dims.h; dy++) {
          for (let dx = 0; dx < dims.w; dx++) {
            const t = world.tiles[OY + dy][OX + dx];
            t.structure = st;
            t.powered = true;
            t.maxHp = STRUCTURE_DEFS[st].maxHp;
            t.hp = t.maxHp;
            t.buildingRot = rot;
            t.multiTileOrigin = { x: OX, y: OY };
            t.multiTileSize = { ...dims };
          }
        }
        const b: ChunkBatches = build(world, mesh);
        const bat = b.solid;
        let green = 0;
        let total = 0;
        for (let i = 0; i < bat.col.length; i += 3) {
          const r = bat.col[i], g = bat.col[i + 1], bl = bat.col[i + 2];
          total++;
          if (g > r * 1.2 && g > bl * 1.2) green++;
        }
        expect(total).toBeGreaterThan(30);
        expect(green, `${st} rot ${rot}`).toBe(0);
      }
    }
  });
});
