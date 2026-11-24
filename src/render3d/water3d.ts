/**
 * Water: depth-banded turquoise → cobalt surface with animated ripples, sun glints and
 * shoreline foam. Depth (tiles from shore, + bathymetry bonus over deep_water) comes from the blurred
 * signed shore-distance field in terrainField.ts
 * and is passed through the GeoBatch `e` channel (aEmis attribute).
 */
import * as THREE from 'three';
import { MAP_SIZE } from '../types.ts';
import type { ChunkBuildContext } from './chunkTypes.ts';
import { WATER_Y, isWaterTile } from './coords3d.ts';
import { waterDepthAt } from './terrainField.ts';
import { getNightUniform, getTimeUniform } from './materials3d.ts';

const WHITE: [number, number, number] = [1, 1, 1];

export function buildWaterChunk(ctx: ChunkBuildContext): void {
  const { tiles, mesh, x0, y0, x1, y1 } = ctx;
  const w = ctx.batches.water;
  const push = (x: number, z: number, dep: number): void => {
    w.pos.push(x, WATER_Y, z);
    w.nor.push(0, 1, 0);
    w.col.push(WHITE[0], WHITE[1], WHITE[2]);
    w.emis.push(dep);
  };
  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      const t = tiles[ty][tx];
      // Only render ocean/sea water and elevation-0 canals here;
      // elevation >= 1 canals & drawbridges render recessed gGlass water in M1 at tileBaseY(t) + 0.016.
      if (!isWaterTile(t) && !(t.structure === 'canal' && t.elevation === 0)) continue;
      // Smooth (blurred signed-distance) depth so shelves follow rounded iso-contours instead of tile steps.
      const dC = waterDepthAt(tiles, mesh, tx + 0.5, ty + 0.5);
      const SUB = dC > 6.6 ? 1 : dC > 3.9 ? 2 : 4;
      const step = 1 / SUB;
      const dep: number[] = [];
      for (let j = 0; j <= SUB; j++) {
        for (let i = 0; i <= SUB; i++) dep.push(waterDepthAt(tiles, mesh, tx + i * step, ty + j * step));
      }
      for (let sz = 0; sz < SUB; sz++) {
        for (let sx = 0; sx < SUB; sx++) {
          const ax = tx + sx * step, az = ty + sz * step, bx = ax + step, bz = az + step;
          const da = dep[sz * (SUB + 1) + sx];
          const db = dep[sz * (SUB + 1) + sx + 1];
          const dc = dep[(sz + 1) * (SUB + 1) + sx + 1];
          const dd = dep[(sz + 1) * (SUB + 1) + sx];
          push(ax, az, da); push(ax, bz, dd); push(bx, bz, dc);
          push(ax, az, da); push(bx, bz, dc); push(bx, az, db);
        }
      }
      w.useEmis = true;
    }
  }
  void MAP_SIZE;
}

let waterMat: THREE.MeshStandardMaterial | null = null;

export function getWaterMaterial(): THREE.MeshStandardMaterial {
  if (waterMat) return waterMat;
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.22, metalness: 0.05 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = getTimeUniform();
    shader.uniforms.uNight = getNightUniform();
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aEmis;\nvarying float vDepth;\nvarying vec3 vWPos;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvDepth = aEmis;\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
uniform float uNight;
varying float vDepth;
varying vec3 vWPos;
float wHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wNoise(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(wHash(i),wHash(i+vec2(1,0)),f.x), mix(wHash(i+vec2(0,1)),wHash(i+vec2(1,1)),f.x), f.y); }`
      )
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        `float dep = max(vDepth, 0.0);
// Gentle low-frequency wobble so iso-contours never look ruler-straight
float nW = wNoise(vWPos.xz * 0.45 + vec2(uTime * 0.03, -uTime * 0.025));
float depW = dep + (nW - 0.5) * 0.35;
vec3 cFoam = pow(vec3(0.914, 0.969, 0.957), vec3(2.2));
vec3 cLagoon = pow(vec3(0.27, 0.84, 0.80), vec3(2.2));
vec3 cShelf = pow(vec3(0.184, 0.780, 0.784), vec3(2.2));
vec3 cMid = pow(vec3(0.118, 0.565, 0.784), vec3(2.2));
vec3 cDeep = pow(vec3(0.106, 0.373, 0.690), vec3(2.2));
vec3 cAbyss = pow(vec3(0.071, 0.247, 0.541), vec3(2.2));
// foam -> bright lagoon -> turquoise shelf -> crisp cobalt drop-off -> deep -> navy abyss
vec3 wc = mix(cLagoon, cShelf, smoothstep(0.1, 1.0, depW));
wc = mix(wc, cMid, smoothstep(2.05, 2.3, depW));
wc = mix(wc, cDeep, smoothstep(3.1, 3.6, depW));
wc = mix(wc, cAbyss, smoothstep(4.9, 6.2, depW));
// faint pale lip on the shelf break (reads as the reef edge in ref art)
float lip = smoothstep(1.8, 2.02, depW) * (1.0 - smoothstep(2.02, 2.25, depW));
wc = mix(wc, cShelf * 1.25, lip * 0.35);
// slow, broad ripple swells (no streaks)
float n1 = wNoise(vWPos.xz * 0.9 + vec2(uTime * 0.12, uTime * 0.08));
wc *= 0.985 + n1 * 0.03;
// thin, noise-wobbled foam line hugging the shore
float n2 = wNoise(vWPos.xz * 2.6 + vec2(-uTime * 0.18, uTime * 0.15));
float foamEdge = 0.17 + (n2 - 0.5) * 0.12;
float foamLine = 1.0 - smoothstep(foamEdge - 0.07, foamEdge + 0.05, dep);
float breaker = smoothstep(0.42, 0.5, dep) * (1.0 - smoothstep(0.5, 0.6, dep)) * smoothstep(0.55, 0.75, n2);
wc = mix(wc, cFoam, clamp(foamLine * 0.9 + breaker * 0.3, 0.0, 1.0));
wc = mix(wc, wc * vec3(0.35, 0.45, 0.75) * 0.8, uNight);
vec4 diffuseColor = vec4(wc, opacity);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  float e = 0.08;
  float hC = wNoise(vWPos.xz * 2.2 + uTime * 0.2);
  float hX = wNoise((vWPos.xz + vec2(e, 0.0)) * 2.2 + uTime * 0.2);
  float hZ = wNoise((vWPos.xz + vec2(0.0, e)) * 2.2 + uTime * 0.2);
  vec3 pert = vec3((hC - hX) * 0.1, 0.0, (hC - hZ) * 0.1);
  normal = normalize(normal + (viewMatrix * vec4(pert, 0.0)).xyz);
}`
      );
  };
  mat.customProgramCacheKey = () => 'iso-water-v2';
  waterMat = mat;
  return mat;
}
