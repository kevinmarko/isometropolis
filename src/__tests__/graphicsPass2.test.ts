/**
 * Graphics Pass II (`render3d/graphics-pass-2`):
 * verifies `getTreeMaterial` foliage sway & SSS, `vegetation3d` canopy-only sway tagging (`treeNear`),
 * `getGlassMaterial` sky-gradient & sun-glint sheen, `uSurfaceGrain` derivative-antialiased micro-grain
 * on std/terrain/tree materials, and `grade.uDawn` across day phases.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import {
  getDimUniform,
  getEmissiveMaterial,
  getGlassMaterial,
  getGlassSheenUniform,
  getSideShadeUniform,
  getStdMaterial,
  getSurfaceGrainUniform,
  getTerrainMaterial,
  getTreeMaterial,
  getWeatherUniforms,
  getWindUniform,
  setMaterialsGlassSheen,
  setMaterialsSurfaceGrain,
  setMaterialsWind,
} from '../render3d/materials3d.ts';
import { computeEnvironmentLighting } from '../render3d/renderer3d.ts';
import {
  buildVegetationChunk,
  emitBroadleafTree,
  emitConifer,
  emitGrassTuft,
  emitPalmTree,
} from '../render3d/vegetation3d.ts';
import { WorldState } from '../sim/engine.ts';

function compile(mat: THREE.Material): {
  vert: string;
  frag: string;
  uniforms: Record<string, { value: unknown }>;
} {
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  mat.onBeforeCompile(shader as never, undefined as never);
  return { vert: shader.vertexShader, frag: shader.fragmentShader, uniforms: shader.uniforms };
}

afterEach(() => {
  setMaterialsWind(0.24);
  setMaterialsGlassSheen(true);
  setMaterialsSurfaceGrain(true);
});

describe('Graphics Pass II: living foliage, glass sheen, surface grain, and atmo glow', () => {
  it('getTreeMaterial binds wind, dim, sideShade, surfaceGrain, and canopy SSS with trunk-anchored sway', () => {
    setMaterialsWind(0.8);
    expect(getWindUniform().value).toBeCloseTo(0.8, 6);
    setMaterialsWind(5);
    expect(getWindUniform().value).toBe(1);
    setMaterialsWind(-2);
    expect(getWindUniform().value).toBe(0);
    setMaterialsWind(Number.NaN);
    expect(getWindUniform().value).toBe(0);

    const treeMat = getTreeMaterial();
    expect(treeMat.customProgramCacheKey()).toBe('tree-wind1-wx1-side');
    const { vert, frag, uniforms } = compile(treeMat);
    expect(uniforms.uWind).toBe(getWindUniform());
    expect(uniforms.uDim).toBe(getDimUniform());
    expect(uniforms.uSideShade).toBe(getSideShadeUniform());
    expect(uniforms.uSurfaceGrain).toBe(getSurfaceGrainUniform());
    expect(vert).toContain('attribute float aEmis;');
    expect(vert).toContain('vCanopy = clamp(aEmis, 0.0, 1.0);');
    expect(frag).toContain('if (vCanopy > 0.25 && uTreeNight < 0.98)');
  });

  it('vegetation primitives and buildVegetationChunk tag sway only on canopy/frond/tuft tips in treeNear', () => {
    const c = rgb('#4f8f3a');
    for (const fn of [
      (g: GeoBatch) => emitBroadleafTree(g, 2, 0, 2, 1, c, false, 1),
      (g: GeoBatch) => emitConifer(g, 2, 0, 2, 1, c, 1),
      (g: GeoBatch) => emitPalmTree(g, 2, 0, 2, 1, c, 0, 1),
      (g: GeoBatch) => emitGrassTuft(g, { x: 2.5, y: 0, z: 2.5, h: 0.05, r: 0.02, rot: 0.4, col: c }, 0.55),
    ]) {
      const g = new GeoBatch();
      fn(g);
      const em = Array.from(g.emis);
      expect(em.some((v) => v === 0)).toBe(true);
      expect(em.some((v) => v > 0)).toBe(true);
    }

    // Graduated joint-welded aEmis prevents sub-mesh detachment during wind sway
    const hasEmis = (em: number[], target: number) => em.some((v) => Math.abs(v - target) < 1e-4);

    const broadleafG = new GeoBatch();
    emitBroadleafTree(broadleafG, 2, 0, 2, 1, c, false, 1);
    const broadleafEm = Array.from(broadleafG.emis);
    expect(hasEmis(broadleafEm, 0)).toBe(true);
    expect(hasEmis(broadleafEm, 0.25)).toBe(true);
    expect(hasEmis(broadleafEm, 0.68)).toBe(true);
    expect(hasEmis(broadleafEm, 1.0)).toBe(true);

    const coniferG = new GeoBatch();
    emitConifer(coniferG, 2, 0, 2, 1, c, 1);
    const coniferEm = Array.from(coniferG.emis);
    expect(hasEmis(coniferEm, 0)).toBe(true);
    expect(hasEmis(coniferEm, 0.22)).toBe(true);
    expect(hasEmis(coniferEm, 1.0)).toBe(true);

    const palmG = new GeoBatch();
    emitPalmTree(palmG, 2, 0, 2, 1, c, 0, 1);
    const palmEm = Array.from(palmG.emis);
    expect(hasEmis(palmEm, 0)).toBe(true);
    expect(hasEmis(palmEm, 0.48)).toBe(true);
    expect(hasEmis(palmEm, 1.0)).toBe(true);

    const state = new WorldState();
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        state.tiles[y][x].terrain = x === 0 && y === 0 ? 'grass' : 'forest';
        state.tiles[y][x].elevation = 1;
        state.tiles[y][x].structure = x === 0 && y === 0 ? 'park' : 'none';
        state.tiles[y][x].parkStyle = 'classic';
        state.tiles[y][x].zone = 'none';
      }
    }
    const mesh = new TerrainMeshCache();
    mesh.invalidate();
    mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
    const batches: ChunkBatches = {
      solid: new GeoBatch(),
      emissive: new GeoBatch(),
      glass: new GeoBatch(),
      metal: new GeoBatch(),
      ground: new GeoBatch().enableLod(),
      water: new GeoBatch(),
      treeNear: new GeoBatch(),
      treeFar: new GeoBatch(),
    };
    buildVegetationChunk({ state, tiles: state.tiles, mesh, x0: 0, y0: 0, x1: 16, y1: 16, season: 'Summer', batches });
    expect(batches.treeNear!.emis.some((v) => v > 0)).toBe(true);
    expect(batches.treeFar!.emis.some((v) => v > 0)).toBe(false);
    expect(batches.solid.emis.some((v) => v > 0)).toBe(false);
  });

  it('getGlassMaterial and std/terrain materials expose glassSheen and surfaceGrain without breaking cache keys', () => {
    setMaterialsGlassSheen(false);
    expect(getGlassSheenUniform().value).toBe(0);
    setMaterialsGlassSheen(true);
    expect(getGlassSheenUniform().value).toBe(1);

    const glass = getGlassMaterial();
    expect(glass.customProgramCacheKey()).toMatch(/^emis7-/);
    const cg = compile(glass);
    expect(cg.uniforms.uGlassSheen).toBe(getGlassSheenUniform());
    expect(cg.uniforms.uGlassCloud).toBe(getWeatherUniforms().uCloud);
    expect(cg.vert).toContain('vGlassPos');
    expect(cg.frag).toContain('sunGlint');
    expect(cg.frag).toContain('uGlassCloud');
    expect(cg.frag).toContain('(1.0 - uNight)');
    expect(cg.frag).toContain('xzLen');

    const emis = getEmissiveMaterial();
    expect(emis.customProgramCacheKey()).toMatch(/^emis7-/);
    const ce = compile(emis);
    expect(ce.vert).not.toContain('vGlassPos');
    expect(ce.frag).not.toContain('uGlassSheen');
    expect(ce.frag).not.toContain('sunGlint');

    setMaterialsSurfaceGrain(false);
    expect(getSurfaceGrainUniform().value).toBe(0);
    setMaterialsSurfaceGrain(true);
    expect(getWeatherUniforms().uSurfaceGrain.value).toBe(1);

    const std = getStdMaterial();
    const terrain = getTerrainMaterial();
    expect(std.customProgramCacheKey()).toBe('std-wx1-side');
    expect(terrain.customProgramCacheKey()).toBe('terrain-wx1');
    expect(compile(std).frag).toContain('if (uSurfaceGrain > 0.001)');
    expect(compile(terrain).frag).toContain('if (uSurfaceGrain > 0.001)');
  });

  it('computeEnvironmentLighting drives uDawn smoothly across the day cycle', () => {
    const dawn = computeEnvironmentLighting(0.18, 'Summer', 'high');
    const noon = computeEnvironmentLighting(0.45, 'Summer', 'high');
    const dusk = computeEnvironmentLighting(0.72, 'Summer', 'high');
    const night = computeEnvironmentLighting(0.95, 'Summer', 'high');
    expect(dawn.grade.uDawn).toBeGreaterThan(0.5);
    expect(noon.grade.uDawn).toBeLessThan(0.05);
    expect(dusk.grade.uDawn).toBeLessThan(0.05);
    expect(night.grade.uDawn).toBe(0);
  });
});
