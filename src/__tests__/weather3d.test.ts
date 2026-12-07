import { describe, expect, it, beforeEach } from 'vitest';
import * as THREE from 'three';
import type { WeatherCell } from '../types.ts';
import {
  RAIN_STREAKS,
  Weather3D,
  dawnFactor,
  precipitationAt,
  seasonLook,
  type WeatherFrame,
} from '../render3d/fx/weather3d.ts';
import { getEmissiveMaterial, getStdMaterial, getTerrainMaterial, getWeatherUniforms, setMaterialsWeather } from '../render3d/materials3d.ts';

const cell = (over: Partial<WeatherCell> = {}): WeatherCell => ({
  id: 1, type: 'rain', x: 50, y: 50, vx: 0, vy: 0, radius: 4.5, duration: 12, maxDuration: 22, ...over,
});

function frame(over: Partial<WeatherFrame> = {}): WeatherFrame {
  const camera = new THREE.OrthographicCamera(-10, 10, 6, -6, 1, 1000);
  camera.position.set(50 + 200, 200, 50 + 200);
  camera.lookAt(50, 0, 50);
  camera.updateMatrixWorld();
  return {
    camera, target: new THREE.Vector3(50, 0, 50), halfW: 14, halfH: 9, zoom: 1.2, dpr: 1, dayTime: 0.4,
    nightFactor: 0, timeSec: 0, season: 'Summer', weather: [], ...over,
  };
}

describe('weather3d pure helpers', () => {
  it('precipitation falls off with distance and ignores non-rain cells', () => {
    expect(precipitationAt([cell()], 50, 50, 8)).toBeGreaterThan(0.7);
    expect(precipitationAt([cell()], 90, 50, 8)).toBe(0);
    expect(precipitationAt([cell({ type: 'tornado' })], 50, 50, 8)).toBe(0);
    expect(precipitationAt([cell({ type: 'solar_blessing' })], 50, 50, 8)).toBe(0);
    expect(precipitationAt([cell({ type: 'storm' })], 50, 50, 8)).toBeGreaterThan(precipitationAt([cell()], 50, 50, 8) - 1e-9);
    expect(precipitationAt(undefined, 0, 0, 5)).toBe(0);
  });
  it('cells fade in at birth and out at death', () => {
    expect(precipitationAt([cell({ duration: 22 })], 50, 50, 8)).toBe(0);
    expect(precipitationAt([cell({ duration: 0 })], 50, 50, 8)).toBe(0);
  });
  it('season looks', () => {
    expect(seasonLook('Winter').winter).toBe(1);
    expect(seasonLook('Autumn').autumn).toBe(1);
    expect(seasonLook('Summer').winter + seasonLook('Summer').autumn).toBe(0);
  });
  it('dawn bell peaks near 0.2 and vanishes at noon/night', () => {
    expect(dawnFactor(0.2)).toBeGreaterThan(0.9);
    expect(dawnFactor(0.5)).toBe(0);
    expect(dawnFactor(0.9)).toBe(0);
    expect(dawnFactor(1.2)).toBeCloseTo(dawnFactor(0.2), 6);
  });
});

describe('Weather3D', () => {
  beforeEach(() => {
    delete (globalThis as { __wx?: unknown }).__wx;
    setMaterialsWeather(0, 0, 0);
  });

  it('is invisible and zero-cost in clear summer weather', () => {
    const w = new Weather3D(new THREE.Scene());
    w.update(frame({ timeSec: 1 }));
    expect(w.rainLines.visible).toBe(false);
    expect(w.snowPoints.visible).toBe(false);
    expect(w.fogLayers[0].visible).toBe(false);
    expect(getWeatherUniforms().uWet.value).toBe(0);
  });

  it('rain cell overhead shows streaks and wets the ground', () => {
    const w = new Weather3D(new THREE.Scene());
    for (let i = 0; i < 40; i++) w.update(frame({ timeSec: i * 0.25, weather: [cell({ duration: 12 })] }));
    expect(w.rainLines.visible).toBe(true);
    expect(w.snowPoints.visible).toBe(false);
    expect(getWeatherUniforms().uWet.value).toBeGreaterThan(0.3);
    expect(w.rainLines.geometry.getAttribute('aSeed').count).toBe(RAIN_STREAKS * 2);
  });

  it('winter drives snow cover, flurries and no wetness; same cell snows instead of raining', () => {
    const w = new Weather3D(new THREE.Scene());
    const g = { uAutumn: { value: 0 }, uWinterG: { value: 0 }, uWetG: { value: 0 } };
    for (let i = 0; i < 40; i++) w.update(frame({ timeSec: i * 0.25, season: 'Winter', weather: [cell()] }), g);
    expect(getWeatherUniforms().uWinter.value).toBeGreaterThan(0.9);
    expect(w.snowPoints.visible).toBe(true);
    expect(w.rainLines.visible).toBe(false);
    expect(getWeatherUniforms().uWet.value).toBeLessThan(0.05);
    expect(g.uWinterG.value).toBeGreaterThan(0.9);
  });

  it('autumn warms the grade', () => {
    const w = new Weather3D(new THREE.Scene());
    const g = { uAutumn: { value: 0 }, uWinterG: { value: 0 }, uWetG: { value: 0 } };
    for (let i = 0; i < 30; i++) w.update(frame({ timeSec: i * 0.25, season: 'Autumn' }), g);
    expect(g.uAutumn.value).toBeGreaterThan(0.9);
  });

  it('dawn raises fog banks; debug override forces them', () => {
    const w = new Weather3D(new THREE.Scene());
    for (let i = 0; i < 40; i++) w.update(frame({ timeSec: i * 0.5, dayTime: 0.2 }));
    expect(w.fogLayers[0].visible).toBe(true);
    const w2 = new Weather3D(new THREE.Scene());
    (globalThis as { __wx?: unknown }).__wx = { fog: 1, rain: 0.8 };
    for (let i = 0; i < 40; i++) w2.update(frame({ timeSec: i * 0.5, dayTime: 0.5 }));
    expect(w2.fogLayers[1].visible).toBe(true);
    expect(w2.rainLines.visible).toBe(true);
  });

  it('cloud shadows fade out at night', () => {
    const w = new Weather3D(new THREE.Scene());
    w.update(frame({ timeSec: 1 }));
    const day = getWeatherUniforms().uCloud.value;
    w.update(frame({ timeSec: 2, nightFactor: 1 }));
    expect(day).toBeGreaterThan(0.3);
    expect(getWeatherUniforms().uCloud.value).toBe(0);
  });
});

describe('weather material patches', () => {
  it('std, terrain and floodlit (glowing) materials inject snow, wet and cloud code', () => {
    for (const mat of [getStdMaterial(), getTerrainMaterial(), getEmissiveMaterial()]) {
      const shader = {
        uniforms: {} as Record<string, { value: unknown }>,
        vertexShader: '#include <common>\n#include <begin_vertex>',
        fragmentShader: '#include <common>\n#include <color_fragment>\n#include <normal_fragment_maps>',
      };
      mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, undefined as unknown as THREE.WebGLRenderer);
      expect(shader.uniforms.uWinter).toBeDefined();
      expect(shader.uniforms.uWet).toBeDefined();
      expect(shader.fragmentShader).toContain('uCloud');
      expect(shader.fragmentShader).toContain('wxUp');
      expect(shader.vertexShader).toContain('vWxPos');
    }
  });
});
