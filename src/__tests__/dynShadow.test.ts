/**
 * Moving-caster shadow map (src/render3d/perf/dynShadow.ts): the lights_fragment_begin patch must apply to this
 * three version, survive three's loop unrolling, and give light 0 (the sun) both shadow maps while light 1 (the
 * intensity-0 companion) contributes nothing.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { dynShadowMapSize, installDynShadowChunk } from '../render3d/perf/dynShadow.ts';

// Same pattern and rewrites as three r170's WebGLProgram unrollLoops().
const unrollLoopPattern = /#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g;
function unroll(src: string, n: number): string[] {
  const bodies: string[] = [];
  src.replace(/NUM_DIR_LIGHTS/g, String(n)).replace(unrollLoopPattern, (_m, start: string, end: string, body: string) => {
    for (let i = Number(start); i < Number(end); i++) {
      bodies.push(body.replace(/\[\s*i\s*\]/g, `[ ${i} ]`).replace(/UNROLLED_LOOP_INDEX/g, String(i)));
    }
    return '';
  });
  return bodies;
}
/** Keeps the lines of `#if A == B && C == D` blocks whose numeric conditions hold (enough for this patch). */
function preprocess(body: string, numDirShadows: number): string {
  const out: string[] = [];
  const stack: boolean[] = [];
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    const m = /^#if NUM_DIR_LIGHT_SHADOWS == (\d+) && (\d+) == (\d+)$/.exec(line);
    if (m) {
      stack.push(Number(m[1]) === numDirShadows && m[2] === m[3]);
      continue;
    }
    if (line === '#else' && stack.length) {
      stack[stack.length - 1] = !stack[stack.length - 1];
      continue;
    }
    if (line === '#endif' && stack.length) {
      stack.pop();
      continue;
    }
    if (stack.every(Boolean)) out.push(line);
  }
  return out.join('\n');
}

describe('moving-caster shadow map (perf/dynShadow.ts)', () => {
  it('patches lights_fragment_begin once and keeps the loop unrollable', () => {
    expect(installDynShadowChunk()).toBe(true);
    const once = THREE.ShaderChunk.lights_fragment_begin;
    expect(installDynShadowChunk()).toBe(true);
    expect(THREE.ShaderChunk.lights_fragment_begin).toBe(once);
    // The directional loop still unrolls into one body per light.
    const dirLoop = once.slice(once.indexOf('DirectionalLight directionalLight;'));
    expect(unroll(dirLoop, 2)).toHaveLength(2);
  });

  it('with two directional shadows, the sun gets both maps and the companion adds no light', () => {
    installDynShadowChunk();
    const chunk = THREE.ShaderChunk.lights_fragment_begin;
    const dirLoop = chunk.slice(chunk.indexOf('DirectionalLight directionalLight;'));
    const [sun, companion] = unroll(dirLoop, 2).map((b) => preprocess(b, 2));
    expect(sun).toContain('getShadow( directionalShadowMap[ 0 ]');
    expect(sun).toContain('getShadow( directionalShadowMap[ 1 ]');
    expect(companion).toContain('directLight.color = vec3( 0.0 );');
    expect(companion).not.toContain('getShadow(');
  });

  it('with one directional shadow (moving-caster map off), the shader is the stock one', () => {
    installDynShadowChunk();
    const chunk = THREE.ShaderChunk.lights_fragment_begin;
    const dirLoop = chunk.slice(chunk.indexOf('DirectionalLight directionalLight;'));
    const [sun] = unroll(dirLoop, 1).map((b) => preprocess(b, 1));
    expect(sun).toContain('getShadow( directionalShadowMap[ 0 ]');
    expect(sun).not.toContain('directionalShadowMap[ 1 ]');
    expect(sun).not.toContain('vec3( 0.0 )');
  });

  it('sizes the moving-caster map at half the static map, at least 512', () => {
    expect(dynShadowMapSize(4096)).toBe(2048);
    expect(dynShadowMapSize(2560)).toBe(1280);
    expect(dynShadowMapSize(768)).toBe(512);
  });
});
