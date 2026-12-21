/**
 * Painted metal can take the steady night wash (the bronze Solar Colossus, Poseidon's gold trident) without changing
 * how metal looks by day.
 *
 * `getMetalMaterial()` (roughness 0.4, metalness 0.6, sky reflection) used to read no `aEmis` tag at all, so
 * `floodWash` could not light a piece drawn into the metal batch, and moving it into the matte emissive batch would have
 * flattened its metal look by day. The metal material now carries the emissive material's night-glow term, which is
 * multiplied by `uNight` (zero by day) and by the vertex tag (zero on every metal vertex that was ever drawn before),
 * so by day it adds exactly nothing.
 *
 * Two things hold that up here:
 *  1. The compiled shader text: same glow as the emissive material, the original sky reflection untouched and ahead of
 *     it, every declaration once, face shading once, a program of its own.
 *  2. The tags: on the whole showcase map (every builder, every chunk, core + near + far LOD) no metal-batch vertex
 *     carries a tag outside the wash band (below 0.12). A metal vertex tagged in the window, neon, lamp or smoke bands
 *     would now glow (or, from 16 up, be displaced as smoke), so this is the guard. At the time of the change the
 *     showcase had 194,688 metal vertices and none at all with a tag above zero.
 *
 * The lot-level behaviour (what `floodWash` tags, dark lots exactly zero, nothing moved) is in floodlitLandmarks.test.ts.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import { CHUNK, CHUNKS_PER_SIDE } from '../render3d/coords3d.ts';
import type { ChunkBuildContext } from '../render3d/chunkTypes.ts';
import type { GeoBatch } from '../render3d/geoKit.ts';
import {
  getEmissiveMaterial,
  getGlassMaterial,
  getMetalMaterial,
  getNightUniform,
  getSideShadeUniform,
  getStdMaterial,
} from '../render3d/materials3d.ts';
import { BUILDERS, makeBatches, releaseBatches } from '../render3d/renderer3d.ts';
import { WHOLE_MAP_BUILD_TIMEOUT_MS } from './support/timeouts.ts';

interface Compiled {
  vertex: string;
  fragment: string;
  uniforms: Record<string, { value: unknown }>;
}

/** Runs the material's `onBeforeCompile` on three's own standard shader and expands every `#include`. */
function compile(mat: THREE.Material): Compiled {
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  mat.onBeforeCompile(shader as never, undefined as never);
  const expand = (src: string): string =>
    src.replace(/^[ \t]*#include <(\w+)>/gm, (_m, name: string) => expand((THREE.ShaderChunk as Record<string, string>)[name] ?? ''));
  return { vertex: expand(shader.vertexShader), fragment: expand(shader.fragmentShader), uniforms: shader.uniforms };
}

const count = (src: string, needle: string | RegExp): number =>
  typeof needle === 'string' ? src.split(needle).length - 1 : (src.match(needle) ?? []).length;

/** How many times `name` is declared as a uniform, attribute or varying in `src`. */
const declarations = (src: string, name: string): number =>
  count(src, new RegExp(`^\\s*(?:flat\\s+)?(?:uniform|attribute|varying)\\s+(?:(?:highp|mediump|lowp)\\s+)?\\w+\\s+${name}\\s*;`, 'gm'));

describe('metal material: night glow support (shader text)', () => {
  const metal = compile(getMetalMaterial());
  const emissive = compile(getEmissiveMaterial());

  it('keeps its metal parameters', () => {
    const m = getMetalMaterial();
    expect(m.roughness).toBe(0.4);
    expect(m.metalness).toBe(0.6);
    expect(m.flatShading).toBe(true);
    expect(m.vertexColors).toBe(true);
    expect(m.transparent).toBe(false);
    expect(m).toBe(getMetalMaterial());
  });

  it('reads the aEmis tag in the vertex shader and carries it to the fragment shader', () => {
    expect(declarations(metal.vertex, 'aEmis')).toBe(1);
    expect(declarations(metal.vertex, 'vEmis')).toBe(1);
    expect(declarations(metal.fragment, 'vEmis')).toBe(1);
    expect(metal.vertex).toContain('vEmis = aEmis;');
  });

  it('glows exactly like the emissive material: same night uniform, colour, strength and formula', () => {
    expect(metal.uniforms.uNight).toBe(getNightUniform());
    expect(metal.uniforms.uNight).toBe(emissive.uniforms.uNight);
    expect((metal.uniforms.uGlow.value as THREE.Color).getHexString()).toBe((emissive.uniforms.uGlow.value as THREE.Color).getHexString());
    expect(metal.uniforms.uGlowStrength.value).toBe(emissive.uniforms.uGlowStrength.value);
    const glowTerm = (frag: string): string[] =>
      frag.split('\n').map((l) => l.trim()).filter((l) => /float e = vE \* uNight|totalEmissiveRadiance \+= glowCol \* e|vec3 glowCol =|diffuseColor\.rgb \*= 1\.0 - clamp\(vE \* uNight/.test(l));
    expect(glowTerm(metal.fragment).length).toBeGreaterThanOrEqual(4);
    expect(glowTerm(metal.fragment)).toEqual(glowTerm(emissive.fragment));
  });

  it('adds nothing by day: every wash-band contribution is scaled by uNight', () => {
    // the wash band (tags below 0.12) reaches the screen through exactly two lines, both multiplied by uNight
    expect(count(metal.fragment, 'float e = vE * uNight * uGlowStrength;')).toBe(1);
    expect(count(metal.fragment, 'totalEmissiveRadiance += glowCol * e;')).toBe(1);
    expect(count(metal.fragment, 'diffuseColor.rgb *= 1.0 - clamp(vE * uNight, 0.0, 1.0) * 0.55;')).toBe(1);
    // the other emissive additions are limited to tag bands the metal batch never carries (LCD 8-10, smoke 16 up, beams 4-8)
    // or are multiplied by the night factor as well; the glass-style sky reflection is switched off for metal
    expect(metal.uniforms.uReflect.value).toBe(0);
    // vE is the raw tag below 0.12: no window schedule (0.12-0.9), neon (0.9-2.0) or other band applies to it
    expect(metal.fragment).toContain('if (vEmis >= 0.12 && vEmis < 0.9 && uNight > 0.0) {');
  });

  it('keeps the original metal sky reflection, unchanged and ahead of the glow', () => {
    const reflect = [
      'vec3 vCross = cross(dFdx(vViewPosition), dFdy(vViewPosition));',
      'float vCLen = length(vCross);',
      'vec3 vN = vCLen > 1e-6 ? vCross / vCLen : vec3(0.0, 0.0, 1.0);',
      'float fres = fresBase * fresBase * fresBase;',
      'totalEmissiveRadiance += uSkyReflect * (uMetalReflect * (0.25 + 0.75 * fres));',
    ];
    let at = -1;
    for (const line of reflect) {
      const i = metal.fragment.indexOf(line);
      expect(i, line).toBeGreaterThan(at);
      at = i;
    }
    expect(metal.uniforms.uMetalReflect.value).toBe(0.05);
    expect(metal.uniforms.uSkyReflect).toBe(emissive.uniforms.uSkyReflect);
    // the reflection is added right after `totalEmissiveRadiance = emissive;`, before the glow, so the day sum is
    // emissive + reflection (+ exactly zero), the same order as before the glow existed
    const decl = metal.fragment.indexOf('vec3 totalEmissiveRadiance = emissive;');
    expect(decl).toBeGreaterThan(-1);
    expect(metal.fragment.indexOf(reflect[reflect.length - 1])).toBeGreaterThan(decl);
    expect(metal.fragment.indexOf(reflect[reflect.length - 1])).toBeLessThan(metal.fragment.indexOf('float e = vE * uNight * uGlowStrength;'));
    // and the glass-style reflection of the emissive patch is the only other one, behind `uReflect > 0` (zero here)
    expect(count(metal.fragment, 'totalEmissiveRadiance += uSkyReflect * ')).toBe(2);
    expect(metal.fragment).toContain('if (uReflect > 0.0) {');
  });

  it('declares every uniform, attribute and varying once, and applies the face shading once', () => {
    for (const n of ['uSideShade', 'uNight', 'uGlow', 'uGlowStrength', 'uSkyReflect', 'uReflect', 'uMetalReflect', 'uHour', 'uLcdTime', 'vEmis', 'vWPosCell', 'vSmokeAge']) {
      expect(declarations(metal.fragment, n), `fragment ${n}`).toBe(1);
    }
    for (const n of ['aEmis', 'aWinCell', 'vEmis', 'vWPosCell', 'vSmokeAge', 'uLcdTime']) expect(declarations(metal.vertex, n), `vertex ${n}`).toBe(1);
    expect(metal.uniforms.uSideShade).toBe(getSideShadeUniform());
    expect(count(metal.fragment, 'reflectedLight.indirectDiffuse *= 1.0 - uSideShade.z * ssAway * ssAlb;')).toBe(1);
    expect(count(metal.fragment, 'uniform vec3 uSideShade;')).toBe(1);
    expect(count(metal.fragment, 'float winOffFrac(')).toBe(1);
  });

  it('has a program of its own, different from the other building materials', () => {
    const keys = [getStdMaterial(), getEmissiveMaterial(), getGlassMaterial(), getMetalMaterial()].map((m) => m.customProgramCacheKey());
    expect(new Set(keys).size).toBe(4);
    expect(getMetalMaterial().customProgramCacheKey()).toContain('metal');
  });
});

describe('metal batch tags on the whole showcase map', () => {
  let tagged = 0;
  let vertices = 0;
  const bands = new Set<string>();
  const uploads: string[] = [];

  beforeAll(() => {
    const state = createShowcaseMetropolis();
    const mesh = getTerrainMeshCache();
    mesh.invalidate();
    mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
    for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        const batches = makeBatches();
        const ctx: ChunkBuildContext = { state, tiles: state.tiles, mesh, x0: cx * CHUNK, y0: cy * CHUNK, x1: (cx + 1) * CHUNK, y1: (cy + 1) * CHUNK, season: 'Summer', batches };
        for (const b of BUILDERS) b(ctx);
        for (const p of [batches.metal, batches.metal.lodNear, batches.metal.lodFar] as Array<GeoBatch | null>) {
          if (!p) continue;
          vertices += p.vertexCount;
          let any = false;
          for (let i = 0; i < p.vertexCount; i++) {
            const e = p.emis[i];
            if (e > 0) {
              tagged++;
              any = true;
              bands.add(e.toFixed(4));
            }
          }
          // a part is uploaded with aEmis only when something in it is tagged
          if (any !== p.useEmis) uploads.push(`chunk ${cx},${cy}: tagged ${any} but useEmis ${p.useEmis}`);
        }
        releaseBatches(batches);
      }
    }
  }, WHOLE_MAP_BUILD_TIMEOUT_MS);

  it('draws a real amount of metal (the probe is not vacuous)', () => {
    expect(vertices).toBeGreaterThan(100_000);
  });

  it('carries no tag outside the wash band (below 0.12): no window, neon, lamp, LCD, infra or smoke tag on metal', () => {
    const outside = [...bands].filter((e) => !(Number(e) >= 0.02 && Number(e) < 0.12));
    expect(outside).toEqual([]);
    console.log(`showcase metal batch: ${vertices} vertices, ${tagged} tagged (wash band), tag values ${JSON.stringify([...bands])}`);
  });

  it('uploads aEmis for a metal part exactly when it has a tag', () => {
    expect(uploads).toEqual([]);
  });
});
