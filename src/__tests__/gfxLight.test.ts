/**
 * [gfxLight] Readable moonlit countryside, open golden-hour shadows and gentle wide-zoom haze
 * (docs/superpowers/plans/2026-12-23-graphics-five-areas.md). Headless: lighting curves and shader patches.
 */
import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { computeEnvironmentLighting } from '../render3d/renderer3d.ts';
import {
  MOON_FILL,
  MOON_PALE_KNEE,
  getMoonUniform,
  getTerrainMaterial,
  getWeatherUniforms,
  moonPaleLuminance,
  moonShade,
  setMaterialsHaze,
  setMaterialsMoon,
} from '../render3d/materials3d.ts';

const NOON = 0.45;
const DUSK = 0.72;
const MIDNIGHT = 0;
const flag = (on: boolean) => {
  (globalThis as { __perfAB?: object }).__perfAB = on ? {} : { gfxLight: false };
};
const env = (on: boolean, t: number, halfH: number) => {
  flag(on);
  return computeEnvironmentLighting(t, 'Summer', 'high', 0, halfH);
};
afterEach(() => {
  delete (globalThis as { __perfAB?: object }).__perfAB;
  setMaterialsMoon(0, 1, 0, 0);
  setMaterialsHaze(0);
});

describe('gfxLight: lighting curves', () => {
  it('flag off switches every new term off', () => {
    for (const t of [NOON, DUSK, MIDNIGHT]) {
      const off = env(false, t, 24);
      expect(off.grade.uMoonlit).toBe(0);
      expect(off.grade.uDusk).toBe(0);
      expect(off.hazeWide).toBe(0);
    }
  });

  it('noon close up is untouched, so day brightness does not move', () => {
    const off = env(false, NOON, 13);
    const on = env(true, NOON, 13);
    expect(on).toEqual(off);
  });

  it('wide zoom by day brings the haze closer and makes it bluer; night fog is unchanged', () => {
    const off = env(false, NOON, 24);
    const on = env(true, NOON, 24);
    expect(on.hazeWide).toBe(1);
    expect(on.fogFar).toBeLessThan(off.fogFar - 10);
    expect(on.fogNear).toBe(off.fogNear);
    expect(on.fogColor).not.toBe(off.fogColor);
    expect(on.sunIntensity).toBe(off.sunIntensity);
    expect(on.exposure).toBe(off.exposure);
    const offN = env(false, MIDNIGHT, 24);
    const onN = env(true, MIDNIGHT, 24);
    expect(onN.hazeWide).toBe(0);
    expect(onN.fogFar).toBe(offN.fogFar);
    expect(onN.fogColor).toBe(offN.fogColor);
  });

  it('hazes by zoom, not by how tall the window is', () => {
    flag(true);
    const tallWindow = computeEnvironmentLighting(NOON, 'Summer', 'high', 0, 19, 0, 1); // 1290 px tall at 100% zoom
    expect(tallWindow.hazeWide).toBe(0);
    const shortWindow = computeEnvironmentLighting(NOON, 'Summer', 'high', 0, 14, 0, 0.5);
    expect(shortWindow.hazeWide).toBe(1);
  });

  it('night keeps the navy rig and only adds the moonlight strength', () => {
    const off = env(false, MIDNIGHT, 24);
    const on = env(true, MIDNIGHT, 24);
    expect(on.grade.uMoonlit).toBe(1);
    expect({ ...on, grade: { ...on.grade, uMoonlit: 0 } }).toEqual(off);
  });

  it('golden hour gets more, cooler fill light', () => {
    const off = env(false, DUSK, 13);
    const on = env(true, DUSK, 13);
    expect(on.grade.uDusk).toBeGreaterThan(0.75);
    expect(on.hemiIntensity).toBeGreaterThan(off.hemiIntensity + 0.08);
    expect(new THREE.Color(on.hemiSkyColor).b).toBeGreaterThan(new THREE.Color(off.hemiSkyColor).b);
    expect(on.sunColor).toBe(off.sunColor);
    expect(on.sunIntensity).toBe(off.sunIntensity);
  });

  it('new terms change smoothly through the day and with zoom', () => {
    let prev = env(true, 0, 24);
    for (let i = 1; i <= 500; i++) {
      const next = env(true, (i % 500) / 500, 24);
      expect(Math.abs(next.grade.uMoonlit - prev.grade.uMoonlit)).toBeLessThan(0.05);
      expect(Math.abs(next.grade.uDusk - prev.grade.uDusk)).toBeLessThan(0.05);
      expect(Math.abs(next.hazeWide - prev.hazeWide)).toBeLessThan(0.05);
      prev = next;
    }
    let last = env(true, NOON, 10).hazeWide;
    for (let h = 10.25; h <= 30; h += 0.25) {
      const w = env(true, NOON, h).hazeWide;
      expect(w).toBeGreaterThanOrEqual(last);
      expect(w - last).toBeLessThan(0.1);
      last = w;
    }
  });
});

describe('gfxLight: moonlit ground', () => {
  const moon = new THREE.Vector3(-0.8, 0.46, -0.3).normalize();
  const slope = (tiltDeg: number, height = 0) => {
    const h = new THREE.Vector2(moon.x, moon.z).normalize();
    const a = (tiltDeg * Math.PI) / 180;
    return moonShade(h.x * Math.sin(a), Math.cos(a), h.y * Math.sin(a), moon.x, moon.y, moon.z, height);
  };

  it('slopes facing the moon are brighter than flat ground, turned away darker, high ground a little brighter', () => {
    expect(slope(0)).toBeCloseTo(1, 6);
    expect(slope(12)).toBeGreaterThan(1.3);
    expect(slope(-12)).toBeLessThan(0.7);
    expect(slope(0, 3)).toBeGreaterThan(1.2);
    // A riser gets far less than a meadow tilted towards the moon, so cliff lines do not glow.
    expect(slope(90)).toBeLessThan(slope(12) * 0.6);
  });

  it('compresses pale sand and limestone, leaves grass alone', () => {
    expect(moonPaleLuminance(0.2)).toBe(0.2);
    expect(moonPaleLuminance(0.7)).toBeLessThan(MOON_PALE_KNEE * 1.45);
    expect(moonPaleLuminance(0.7)).toBeGreaterThan(moonPaleLuminance(0.4));
    // The added light is cool: more blue than red.
    expect(MOON_FILL[2]).toBeGreaterThan(MOON_FILL[0] * 2);
  });

  it('the terrain shader reads the moon uniform and skips the work when it is zero', () => {
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    getTerrainMaterial().onBeforeCompile(shader as never, null as never);
    expect(shader.uniforms.uMoon).toBe(getMoonUniform());
    expect(shader.uniforms.uHazeWide).toBe(getWeatherUniforms().uHazeWide);
    expect(shader.fragmentShader).toContain('uniform vec4 uMoon;');
    expect(shader.fragmentShader.match(/if \(uMoon\.w > 0\.001\)/g)).toHaveLength(2);
    setMaterialsMoon(0, 2, 0, 3);
    expect(getMoonUniform().value.toArray()).toEqual([0, 1, 0, 1]);
    setMaterialsMoon(0, 1, 0, Number.NaN);
    expect(getMoonUniform().value.w).toBe(0);
  });
});
