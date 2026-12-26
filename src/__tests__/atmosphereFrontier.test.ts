/**
 * Phase 4 Atmosphere Frontier tests:
 * - Drifting cloud-shadow strength (`computeCloudShadowStrength`) & 3-octave shader mottling across static + dynamic materials.
 * - Golden-hour sunbeams (`computeGoldenHourFactor`, `collectSunbeamCasters`, `Sunbeams3D` lifecycle, quality scaling, budget, disposal).
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  computeCloudShadowStrength,
  type Quality3D,
} from '../render3d/core/environmentLighting.ts';
import {
  MAX_SUNBEAMS_HIGH,
  MAX_SUNBEAMS_MEDIUM,
  MAX_SUNBEAM_TRIS,
  Sunbeams3D,
  TRIS_PER_SUNBEAM,
  collectSunbeamCasters,
  computeGoldenHourFactor,
  computeGoldenHourTint,
} from '../render3d/fx/sunbeams3d.ts';
import {
  getEmissiveMaterial,
  getGlassMaterial,
  getMetalMaterial,
  getStdMaterial,
  getTerrainMaterial,
  getTreeMaterial,
  getWeatherUniforms,
  setMaterialsCloudShadow,
  setMaterialsWeather,
} from '../render3d/materials3d.ts';
import {
  acquireDynamicMaterials,
  disposeDynamicMaterials,
  getDynamicVehicleMaterial,
} from '../render3d/dynamic/materials.ts';
import type { StructureType, Tile } from '../types.ts';

function compileStandard(mat: THREE.Material): {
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

function makeTile(x: number, y: number, over: Partial<Tile> = {}): Tile {
  return {
    x,
    y,
    elevation: 1,
    terrain: 'grass',
    moisture: 20,
    resource: 'none',
    resourceAmount: 0,
    ownerCivId: 1,
    zone: 'none',
    zoneDensity: 1,
    structure: 'none',
    structureEra: 3,
    level: 1,
    hp: 100,
    maxHp: 100,
    buildProgress: 100,
    districtId: null,
    multiTileOrigin: null,
    multiTileSize: null,
    ...over,
  } as Tile;
}

function makeGrid(size: number): Tile[][] {
  const tiles: Tile[][] = [];
  for (let y = 0; y < size; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < size; x++) row.push(makeTile(x, y));
    tiles.push(row);
  }
  return tiles;
}

function placeStructure(
  tiles: Tile[][],
  tx: number,
  ty: number,
  structure: StructureType,
  opts: {
    w?: number;
    h?: number;
    level?: 1 | 2 | 3 | 4;
    zoneDensity?: 1 | 2 | 3;
    elevation?: 0 | 1 | 2 | 3 | 4;
    buildProgress?: number;
  } = {}
): void {
  const w = opts.w ?? 1;
  const h = opts.h ?? 1;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const t = tiles[ty + dy]?.[tx + dx];
      if (!t) continue;
      t.structure = structure;
      t.level = opts.level ?? 2;
      t.zoneDensity = opts.zoneDensity ?? 2;
      t.elevation = opts.elevation ?? 1;
      t.buildProgress = opts.buildProgress ?? 100;
      if (w > 1 || h > 1) {
        t.multiTileOrigin = { x: tx, y: ty };
        t.multiTileSize = { w, h };
      }
    }
  }
}

describe('drifting cloud shadows (computeCloudShadowStrength & shader mottling)', () => {
  afterEach(() => {
    setMaterialsWeather(0, 0, 0, 0);
  });

  it('scales cleanly across dawn, noon, dusk, and night', () => {
    const partlyCloudy = { overcast: 0.35, rain: 0.1, snow: 0 };
    const dawn = computeCloudShadowStrength(0.22, partlyCloudy, 'high');
    const noon = computeCloudShadowStrength(0.48, partlyCloudy, 'high');
    const dusk = computeCloudShadowStrength(0.73, partlyCloudy, 'high');
    const midnight = computeCloudShadowStrength(0.0, partlyCloudy, 'high');
    const lateNight = computeCloudShadowStrength(0.95, partlyCloudy, 'high');

    expect(noon).toBeGreaterThan(0.55);
    expect(dawn).toBeGreaterThan(0.2);
    expect(dawn).toBeLessThanOrEqual(noon);
    expect(dusk).toBeGreaterThan(0.1);
    expect(dusk).toBeLessThan(noon);
    expect(midnight).toBe(0);
    expect(lateNight).toBe(0);
    // Periodic wraparound
    expect(computeCloudShadowStrength(1.48, partlyCloudy, 'high')).toBeCloseTo(noon, 6);
    expect(computeCloudShadowStrength(-0.52, partlyCloudy, 'high')).toBeCloseTo(noon, 6);
  });

  it('peaks on partly-cloudy skies, stays gentle on clear days, and washes out to 0 in heavy storms', () => {
    const cloudless = computeCloudShadowStrength(0.48, { cloudCover: 0, overcast: 0, rain: 0 }, 'high');
    const clearFair = computeCloudShadowStrength(0.48, { overcast: 0, rain: 0, snow: 0 }, 'high');
    const partlyCloudy = computeCloudShadowStrength(0.48, { overcast: 0.35, rain: 0.1, snow: 0 }, 'high');
    const heavyStorm = computeCloudShadowStrength(0.48, { overcast: 0.9, rain: 0.95, snow: 0 }, 'high');
    const blizzard = computeCloudShadowStrength(0.48, { overcast: 0.85, rain: 0, snow: 1.0, whiteout: 1.0 }, 'high');

    expect(cloudless).toBe(0);
    expect(clearFair).toBeGreaterThan(0.2);
    expect(clearFair).toBeLessThan(partlyCloudy);
    expect(partlyCloudy).toBeGreaterThan(0.6);
    expect(partlyCloudy).toBeLessThanOrEqual(1);
    expect(heavyStorm).toBe(0);
    expect(blizzard).toBe(0);
  });

  it('scales by Quality3D and guards non-finite inputs', () => {
    const wx = { overcast: 0.35, rain: 0.1 };
    const low = computeCloudShadowStrength(0.48, wx, 'low');
    const med = computeCloudShadowStrength(0.48, wx, 'medium');
    const high = computeCloudShadowStrength(0.48, wx, 'high');

    expect(low).toBe(0);
    expect(med).toBeGreaterThan(0);
    expect(med).toBeLessThan(high);
    expect(Number.isFinite(computeCloudShadowStrength(Number.NaN, { overcast: Number.NaN }, 'high'))).toBe(true);
  });

  it('patches unified 3-octave rotated-domain cloud mottling across static and dynamic materials', () => {
    setMaterialsCloudShadow(0.62);
    expect(getWeatherUniforms().uCloud.value).toBeCloseTo(0.62, 6);
    setMaterialsCloudShadow(2.5);
    expect(getWeatherUniforms().uCloud.value).toBe(1);
    setMaterialsCloudShadow(-1);
    expect(getWeatherUniforms().uCloud.value).toBe(0);
    setMaterialsCloudShadow(Number.NaN);
    expect(getWeatherUniforms().uCloud.value).toBe(0);

    for (const mat of [
      getStdMaterial(),
      getTerrainMaterial(),
      getEmissiveMaterial(),
      getTreeMaterial(),
      getGlassMaterial(),
      getMetalMaterial(),
    ]) {
      const { frag } = compileStandard(mat);
      expect(frag).toContain('_clRot');
      expect(frag).toContain('_clOct2');
      expect(frag).toContain('_clOct3');
      expect(frag).toContain('_clTint');
    }

    acquireDynamicMaterials();
    try {
      const dyn = compileStandard(getDynamicVehicleMaterial());
      expect(dyn.uniforms.uCloud).toBe(getWeatherUniforms().uCloud);
      expect(dyn.frag).toContain('_clRot');
      expect(dyn.frag).toContain('_clOct3');
      expect(dyn.frag).toContain('_clTint');
    } finally {
      disposeDynamicMaterials();
    }
  });
});

describe('golden-hour sunbeams pure helpers', () => {
  it('computeGoldenHourFactor peaks at dawn & dusk, vanishes at noon & midnight, and attenuates in rain', () => {
    const midnight = computeGoldenHourFactor(0.0, 0);
    const preDawn = computeGoldenHourFactor(0.12, 0);
    const dawnPeak = computeGoldenHourFactor(0.25, 0);
    const noon = computeGoldenHourFactor(0.50, 0);
    const duskPeak = computeGoldenHourFactor(0.725, 0);
    const lateNight = computeGoldenHourFactor(0.92, 0);

    expect(midnight).toBe(0);
    expect(preDawn).toBe(0);
    expect(dawnPeak).toBeGreaterThan(0.8);
    expect(noon).toBe(0);
    expect(duskPeak).toBeGreaterThan(0.95);
    expect(lateNight).toBe(0);

    // Periodic wraparound & NaN safety
    expect(computeGoldenHourFactor(1.725, 0)).toBeCloseTo(duskPeak, 6);
    expect(computeGoldenHourFactor(-0.275, 0)).toBeCloseTo(duskPeak, 6);
    expect(computeGoldenHourFactor(Number.NaN, 0)).toBe(0);

    // Storm / rain attenuation
    const lightRain = computeGoldenHourFactor(0.725, 0.35);
    const heavyStorm = computeGoldenHourFactor(0.725, 0.85);
    expect(lightRain).toBeGreaterThan(0);
    expect(lightRain).toBeLessThan(duskPeak);
    expect(heavyStorm).toBe(0);

    // Dawn peach vs dusk amber tint
    const dawnTint = computeGoldenHourTint(0.24);
    const duskTint = computeGoldenHourTint(0.73);
    expect(dawnTint.b).toBeGreaterThan(duskTint.b);
    expect(duskTint.r).toBeGreaterThan(duskTint.b);
  });

  it('collectSunbeamCasters selects wonders, landmarks, and skyscrapers deterministically inside bounds', () => {
    const tiles = makeGrid(24);
    // Low-rise structures that must be ignored
    placeStructure(tiles, 2, 2, 'house');
    placeStructure(tiles, 3, 2, 'road');
    placeStructure(tiles, 4, 2, 'park');
    placeStructure(tiles, 5, 2, 'ruins');
    // Incomplete office tower (under construction) must be ignored
    placeStructure(tiles, 6, 2, 'office_tower', { buildProgress: 60 });
    // Eligible tall casters (including multi-tile wonder)
    placeStructure(tiles, 10, 10, 'solar_colossus', { w: 3, h: 3, elevation: 2 });
    placeStructure(tiles, 18, 4, 'observation_tower', { elevation: 1 });
    placeStructure(tiles, 4, 16, 'office_tower', { level: 3, zoneDensity: 3 });
    placeStructure(tiles, 16, 18, 'cathedral', { w: 2, h: 2 });
    placeStructure(tiles, 20, 18, 'apartment', { level: 3, zoneDensity: 3 });

    const randomSpy = vi.spyOn(Math, 'random');
    try {
      const a = collectSunbeamCasters(tiles, 16);
      const b = collectSunbeamCasters(tiles, 16);
      expect(randomSpy).not.toHaveBeenCalled();
      expect(a).toEqual(b);
      expect(a).toHaveLength(5);

      // Mega-wonder ranks at the top and is only emitted once (primary tile of 3x3)
      expect(a[0].structure).toBe('solar_colossus');
      expect(a[0].x).toBeCloseTo(11.5, 6);
      expect(a[0].z).toBeCloseTo(11.5, 6);

      for (const c of a) {
        expect(c.x).toBeGreaterThanOrEqual(0);
        expect(c.x).toBeLessThanOrEqual(24);
        expect(c.z).toBeGreaterThanOrEqual(0);
        expect(c.z).toBeLessThanOrEqual(24);
        expect(Number.isFinite(c.baseY)).toBe(true);
        expect(c.height).toBeGreaterThan(1.0);
        expect(c.width).toBeGreaterThan(0.5);
      }

      // Respects maxCasters cap
      expect(collectSunbeamCasters(tiles, 2)).toHaveLength(2);
      expect(collectSunbeamCasters(tiles, 0)).toHaveLength(0);
      expect(collectSunbeamCasters(null, 10)).toHaveLength(0);
    } finally {
      randomSpy.mockRestore();
    }
  });
});

describe('Sunbeams3D layer lifecycle, quality tiers, and budgets', () => {
  it('enforces quality scaling, bounded draw/tri budgets, finite geometry, and clean disposal', () => {
    const scene = new THREE.Scene();
    const beams = new Sunbeams3D(scene);
    const tiles = makeGrid(48);

    // Populate a rich skyline exceeding MAX_SUNBEAMS_HIGH
    let placed = 0;
    for (let y = 2; y < 44; y += 4) {
      for (let x = 2; x < 44; x += 4) {
        if (placed < 50) {
          placeStructure(tiles, x, y, placed % 5 === 0 ? 'observation_tower' : 'office_tower', {
            level: 3,
            zoneDensity: 3,
          });
          placed++;
        }
      }
    }

    const sunDir = new THREE.Vector3(-0.78, 0.34, -0.52).normalize();
    const target = new THREE.Vector3(24, 0, 24);
    const baseGeo = beams.mesh.geometry;
    const mat = beams.mesh.material as THREE.ShaderMaterial;

    // Verify finite base geometry vertices/normals/uvs and non-whiteout depth-tested blending
    const pos = baseGeo.getAttribute('position') as THREE.BufferAttribute;
    const nor = baseGeo.getAttribute('normal') as THREE.BufferAttribute;
    const uv = baseGeo.getAttribute('uv') as THREE.BufferAttribute;
    expect(baseGeo.index?.count).toBe(TRIS_PER_SUNBEAM * 3);
    for (let i = 0; i < pos.array.length; i++) expect(Number.isFinite(pos.array[i])).toBe(true);
    for (let i = 0; i < nor.array.length; i++) expect(Number.isFinite(nor.array[i])).toBe(true);
    for (let i = 0; i < uv.array.length; i++) expect(Number.isFinite(uv.array[i])).toBe(true);
    expect(mat.depthTest).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.blending).toBe(THREE.AdditiveBlending);

    const runUpdate = (dayTime: number, quality: Quality3D, rainIntensity = 0, timeSec = 10): void => {
      beams.update({
        dayTime,
        timeSec,
        rainIntensity,
        quality,
        sunDirection: sunDir,
        tiles,
        mapVersion: 1,
        target,
        cullRadius: 60,
      });
    };

    // High quality at dusk golden hour: full shafts within <= 1 draw call and <= 2,000 tris
    runUpdate(0.725, 'high', 0, 12);
    expect(beams.mesh.visible).toBe(true);
    expect(beams.mesh.count).toBe(MAX_SUNBEAMS_HIGH);
    expect(beams.getDrawCallCount()).toBe(1);
    expect(beams.getTriangleCount()).toBe(MAX_SUNBEAM_TRIS);
    expect(beams.getTriangleCount()).toBeLessThanOrEqual(2000);
    const highStrength = mat.uniforms.uStrength.value as number;
    expect(highStrength).toBeGreaterThan(0.05);
    expect(highStrength).toBeLessThan(0.25);

    // Every written instance matrix must be finite
    const mArr = beams.mesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < beams.mesh.count * 16; i++) {
      expect(Number.isFinite(mArr[i])).toBe(true);
    }

    // Medium quality: reduced beam count & softer opacity, still 1 draw call
    runUpdate(0.725, 'medium', 0, 13);
    expect(beams.mesh.visible).toBe(true);
    expect(beams.mesh.count).toBe(MAX_SUNBEAMS_MEDIUM);
    expect(beams.getDrawCallCount()).toBe(1);
    expect(beams.getTriangleCount()).toBe(MAX_SUNBEAMS_MEDIUM * TRIS_PER_SUNBEAM);
    expect(mat.uniforms.uStrength.value as number).toBeLessThan(highStrength);

    // Low quality: completely disabled (0 draws, 0 tris)
    runUpdate(0.725, 'low', 0, 14);
    expect(beams.mesh.visible).toBe(false);
    expect(beams.mesh.count).toBe(0);
    expect(beams.getDrawCallCount()).toBe(0);
    expect(beams.getTriangleCount()).toBe(0);

    // Noon & heavy storm: cleanly hidden even on high quality
    runUpdate(0.50, 'high', 0, 15);
    expect(beams.mesh.visible).toBe(false);
    expect(beams.getDrawCallCount()).toBe(0);

    runUpdate(0.725, 'high', 0.9, 16);
    expect(beams.mesh.visible).toBe(false);
    expect(beams.getDrawCallCount()).toBe(0);

    // Re-entering dawn golden hour re-activates cleanly and reuses the exact same BufferGeometry
    runUpdate(0.25, 'high', 0, 17);
    expect(beams.mesh.visible).toBe(true);
    expect(beams.mesh.count).toBe(MAX_SUNBEAMS_HIGH);
    expect(beams.mesh.geometry).toBe(baseGeo);

    // Clean disposal detaches from scene
    expect(scene.children).toContain(beams.mesh);
    beams.dispose();
    expect(scene.children).not.toContain(beams.mesh);
  });
});
