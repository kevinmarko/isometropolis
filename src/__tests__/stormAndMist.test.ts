/**
 * Storm lightning cadence and coastal/river mist proximity mask (`src/render3d/fx/weather3d.ts`).
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Season, Tile, WeatherCell } from '../types.ts';
import { getWeatherUniforms, setMaterialsLightning } from '../render3d/materials3d.ts';
import {
  Weather3D,
  buildWaterProximityField,
  hashWaterAndCanals,
  lightningFlashEnvelope,
  stormIntensityAt,
} from '../render3d/fx/weather3d.ts';

function makeTile(over: Partial<Tile> = {}): Tile {
  return { x: 0, y: 0, terrain: 'grass', elevation: 1, structure: 'none', level: 1, ...over } as unknown as Tile;
}

describe('storm lightning & coastal/river mist', () => {
  it('stormIntensityAt responds only to storm cells, ignoring plain rain cells', () => {
    const rainOnly: WeatherCell[] = [
      { id: 1, type: 'rain', x: 10, y: 10, radius: 8, duration: 10, maxDuration: 20 } as WeatherCell,
    ];
    expect(stormIntensityAt(rainOnly, 10, 10, 4)).toBe(0);

    const storm: WeatherCell[] = [
      { id: 2, type: 'storm', x: 10, y: 10, radius: 8, duration: 10, maxDuration: 20 } as WeatherCell,
    ];
    expect(stormIntensityAt(storm, 10, 10, 4)).toBeGreaterThan(0.9);
    expect(stormIntensityAt(storm, 40, 40, 4)).toBe(0);
  });

  it('lightningFlashEnvelope is 0 in calm weather and produces deterministic double-pulse peaks in storms', () => {
    expect(lightningFlashEnvelope(12.5, 0)).toBe(0);
    expect(lightningFlashEnvelope(12.5, 0.1)).toBe(0);

    let maxFlash = 0;
    let nonZero = 0;
    for (let t = 0; t < 40; t += 0.02) {
      const f = lightningFlashEnvelope(t, 0.9);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThanOrEqual(1);
      if (f > 0.05) nonZero++;
      if (f > maxFlash) maxFlash = f;
    }
    expect(maxFlash).toBeGreaterThan(0.4);
    expect(nonZero).toBeGreaterThan(5);
    expect(lightningFlashEnvelope(12.34, 0.9)).toBe(lightningFlashEnvelope(12.34, 0.9));
  });

  it('buildWaterProximityField marks water & canals at 255, tapers over shores, and hits 0 far inland', () => {
    const N = 24;
    const tiles: Tile[][] = Array.from({ length: N }, (_, y) =>
      Array.from({ length: N }, (_, x) =>
        makeTile({ x, y, terrain: x < 6 ? 'water' : 'grass', elevation: x < 6 ? 0 : 1 })
      )
    );
    tiles[12][12].structure = 'canal';

    const field = buildWaterProximityField(tiles);
    expect(field.width).toBe(N);
    expect(field.height).toBe(N);
    // Open water and canal tiles are full 255
    expect(field.data[12 * N + 2]).toBe(255);
    expect(field.data[12 * N + 12]).toBe(255);
    // Immediate shoreline tapers smoothly
    const shore = field.data[2 * N + 7];
    expect(shore).toBeGreaterThan(0);
    expect(shore).toBeLessThan(255);
    // Far inland corner is dry (0)
    expect(field.data[22 * N + 22]).toBe(0);
  });
});

afterEach(() => {
  delete (globalThis as { __wx?: unknown }).__wx;
  setMaterialsLightning(0);
});

describe('wet-road lightning glints & water-mask caching', () => {
  it('setMaterialsLightning updates and clamps uLightning cleanly', () => {
    setMaterialsLightning(0.65);
    expect(getWeatherUniforms().uLightning.value).toBeCloseTo(0.65, 6);
    setMaterialsLightning(2.5);
    expect(getWeatherUniforms().uLightning.value).toBe(1);
    setMaterialsLightning(Number.NaN);
    expect(getWeatherUniforms().uLightning.value).toBe(0);
  });

  it('skips rebuilding waterMaskTex when mapVersion bumps without water/canal topology changes, and brightens rain on flash', () => {
    const N = 16;
    const tiles: Tile[][] = Array.from({ length: N }, (_, y) =>
      Array.from({ length: N }, (_, x) => makeTile({ x, y, terrain: x < 4 ? 'water' : 'grass', elevation: x < 4 ? 0 : 1 }))
    );
    const h0 = hashWaterAndCanals(tiles);
    tiles[10][10].structure = 'house';
    expect(hashWaterAndCanals(tiles)).toBe(h0);
    tiles[11][11].structure = 'canal';
    expect(hashWaterAndCanals(tiles)).not.toBe(h0);

    const scene = new THREE.Scene();
    const wx = new Weather3D(scene);
    const cam = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
    (globalThis as { __wx?: unknown }).__wx = { season: 'Summer' as Season, fog: 1, rain: 1, lightning: 0 };

    wx.update({
      camera: cam,
      target: new THREE.Vector3(8, 0, 8),
      halfW: 10,
      halfH: 10,
      zoom: 1,
      dpr: 1,
      dayTime: 0.2,
      nightFactor: 0,
      timeSec: 1,
      season: 'Summer',
      weather: undefined,
      tiles,
      mapVersion: 1,
    });
    const tex1 = (wx as unknown as { waterMaskTex: THREE.DataTexture | null }).waterMaskTex;
    expect(tex1).not.toBeNull();
    const calmAlpha = (wx.rainLines.material as THREE.ShaderMaterial).uniforms.uAlpha.value as number;

    // Adding a house bumps mapVersion without changing water topology -> texture instance is preserved
    tiles[9][9].structure = 'house';
    (globalThis as { __wx?: unknown }).__wx = { season: 'Summer' as Season, fog: 1, rain: 1, lightning: 0.9 };
    wx.update({
      camera: cam,
      target: new THREE.Vector3(8, 0, 8),
      halfW: 10,
      halfH: 10,
      zoom: 1,
      dpr: 1,
      dayTime: 0.2,
      nightFactor: 0,
      timeSec: 1.05,
      season: 'Summer',
      weather: undefined,
      tiles,
      mapVersion: 2,
    });
    const tex2 = (wx as unknown as { waterMaskTex: THREE.DataTexture | null }).waterMaskTex;
    expect(tex2).toBe(tex1);
    const flashAlpha = (wx.rainLines.material as THREE.ShaderMaterial).uniforms.uAlpha.value as number;
    expect(flashAlpha).toBeGreaterThan(calmAlpha * 1.3);

    wx.dispose();
  });
});
