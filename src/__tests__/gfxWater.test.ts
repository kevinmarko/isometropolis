/**
 * `gfxWater`: open-water waves, mottling and glint in the water shader, and channel buoys that float. The shader itself
 * cannot run here, so these check the switch, the gating and the wide-zoom guard; the buoys are checked as geometry.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { WATER_Y } from '../render3d/coords3d.ts';
import type { GeoBatch } from '../render3d/geoKit.ts';
import { isBuoyEmis } from '../render3d/infraLights.ts';
import type { PerfAB } from '../render3d/perf/perfFlags.ts';
import { BUOY_FLOAT_RADIUS, emitBuoyGeometry, type BuoyColour } from '../render3d/roads/infraLighting.ts';
import { getWaterGfx, getWaterMaterial, setWaterClimate } from '../render3d/water3d.ts';
import { COPLANAR_STRICT, coplanarHits } from './helpers/coplanarProbe.ts';
import { makeBatches } from './helpers/render3dProbe.ts';

const g = globalThis as { __perfAB?: PerfAB };
afterEach(() => {
  delete g.__perfAB;
  setWaterClimate('temperate');
});

function compiled(): { fragment: string; uniforms: Record<string, { value: unknown }> } {
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: '#include <common>\n#include <begin_vertex>\n',
    fragmentShader: [
      '#include <color_fragment>',
      '#include <common>',
      'vec4 diffuseColor = vec4( diffuse, opacity );',
      '#include <roughnessmap_fragment>',
      '#include <emissivemap_fragment>',
      '#include <normal_fragment_maps>',
      '#include <fog_fragment>',
    ].join('\n'),
  };
  (getWaterMaterial().onBeforeCompile as unknown as (s: typeof shader, r: unknown) => void)(shader, null);
  return { fragment: shader.fragmentShader, uniforms: shader.uniforms };
}

describe('gfxWater: open water surface', () => {
  it('follows __perfAB.gfxWater live, even when the climate has not changed', () => {
    setWaterClimate('temperate');
    expect(getWaterGfx()).toBe(1);
    g.__perfAB = { gfxWater: false };
    setWaterClimate('temperate');
    expect(getWaterGfx()).toBe(0);
    expect(compiled().uniforms.uWGfx.value).toBe(0);
    delete g.__perfAB;
    setWaterClimate('temperate');
    expect(getWaterGfx()).toBe(1);
  });

  it('keeps every new effect behind the switch and fades fine waves out before they reach pixel size', () => {
    const { fragment } = compiled();
    // colour, emissive and normal each branch on the switch
    expect(fragment.match(/if \(uWGfx > 0\.5\)/g)?.length).toBe(3);
    expect(fragment).toContain('gwRipFade = smoothstep(3.0, 7.0, 0.85 / gwPx);');
    expect(fragment).toContain('* cluster * gwRipFade *');
    expect(fragment).toContain('s.z * 0.68 * swellFade');
    // the switched-off emissive is zero
    expect(fragment).toContain('vec3 gwEm = vec3(0.0);');
    // waves are drawn before the reflections and the shore foam, so both stay on top
    expect(fragment.indexOf('gwSig = gwW.z')).toBeLessThan(fragment.indexOf('float foamAmt'));
    expect(fragment.indexOf('gwSig = gwW.z')).toBeLessThan(fragment.indexOf('float reflStrength'));
  });
});

const COLOURS: readonly BuoyColour[] = ['red', 'green', 'fairway'];

function buoy(colour: BuoyColour): { batches: GeoBatch[]; tris: number; lampVerts: number; radius: number; top: number } {
  const all = makeBatches();
  emitBuoyGeometry({ batches: all } as unknown as ChunkBuildContext, { x: 50.5, z: 80.5, colour, pattern: 0, phase: 3, portX: 0, portY: 0 });
  const batches = [all.solid, all.emissive];
  let tris = 0, lampVerts = 0, radius = 0, top = -Infinity;
  for (const b of batches) {
    tris += b.vertexCount / 3;
    for (let i = 0; i < b.emis.length; i++) if (isBuoyEmis(b.emis[i])) lampVerts++;
    for (let i = 0; i < b.pos.length; i += 3) {
      radius = Math.max(radius, Math.hypot(b.pos[i] - 50.5, b.pos[i + 2] - 80.5));
      top = Math.max(top, b.pos[i + 1]);
    }
  }
  return { batches, tris, lampVerts, radius, top };
}

describe('gfxWater: channel buoys', () => {
  it('float low on a broad base, with one blinking lamp each and no overlapping faces', () => {
    for (const colour of COLOURS) {
      const b = buoy(colour);
      expect(b.radius, colour).toBeCloseTo(BUOY_FLOAT_RADIUS, 2);
      // wider than it is tall above the sea, roughly: a float, not a stick
      expect(b.top - WATER_Y, colour).toBeLessThan(BUOY_FLOAT_RADIUS * 2.6);
      expect(b.lampVerts, colour).toBe(buoy('red').lampVerts);
      expect(b.lampVerts, colour).toBeGreaterThan(0);
      expect(b.tris, colour).toBeLessThan(100);
      expect(coplanarHits(b.batches, COPLANAR_STRICT), colour).toBe(0);
    }
  });

  it('are exactly the old marks with the switch off', () => {
    g.__perfAB = { gfxWater: false };
    expect(COLOURS.map((c) => buoy(c).tris)).toEqual([57, 57, 87]);
  });
});
