/**
 * Water: depth-banded turquoise → cobalt surface with animated ripples, sun glints and
 * shoreline foam. Depth comes from TerrainMeshCache.vertexDepth (0 at shore .. ~4.5 offshore)
 * and is passed through the GeoBatch `e` channel (aEmis attribute).
 */
import * as THREE from 'three';
import { MAP_SIZE } from '../types.ts';
import type { ChunkBuildContext } from './chunkTypes.ts';
import { WATER_Y, isWaterTile } from './coords3d.ts';
import type { V3 } from './geoKit.ts';
import { getNightUniform, getTimeUniform } from './materials3d.ts';

const WHITE: [number, number, number] = [1, 1, 1];

export function buildWaterChunk(ctx: ChunkBuildContext): void {
  const { tiles, mesh, x0, y0, x1, y1 } = ctx;
  const w = ctx.batches.water;
  const S = mesh.stride;
  const SUB = 2; // subdivide each tile for smoother depth bands / ripples
  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      const t = tiles[ty][tx];
      // Only render ocean/sea water and elevation-0 canals here;
      // elevation >= 1 canals & drawbridges render recessed gGlass water in M1 at tileBaseY(t) + 0.016.
      if (!isWaterTile(t) && !(t.structure === 'canal' && t.elevation === 0)) continue;
      const d00 = mesh.vertexDepth[ty * S + tx];
      const d10 = mesh.vertexDepth[ty * S + tx + 1];
      const d11 = mesh.vertexDepth[(ty + 1) * S + tx + 1];
      const d01 = mesh.vertexDepth[(ty + 1) * S + tx];
      const depthAt = (fx: number, fz: number): number =>
        d00 * (1 - fx) * (1 - fz) + d10 * fx * (1 - fz) + d11 * fx * fz + d01 * (1 - fx) * fz;
      for (let sz = 0; sz < SUB; sz++) {
        for (let sx = 0; sx < SUB; sx++) {
          const fx0 = sx / SUB, fx1 = (sx + 1) / SUB, fz0 = sz / SUB, fz1 = (sz + 1) / SUB;
          const a: V3 = [tx + fx0, WATER_Y, ty + fz0];
          const b: V3 = [tx + fx1, WATER_Y, ty + fz0];
          const c: V3 = [tx + fx1, WATER_Y, ty + fz1];
          const d: V3 = [tx + fx0, WATER_Y, ty + fz1];
          // Emit two tris with per-vertex depth (bypass flat e by pushing manually)
          const push = (p: V3, dep: number): void => {
            w.pos.push(p[0], p[1], p[2]);
            w.nor.push(0, 1, 0);
            w.col.push(WHITE[0], WHITE[1], WHITE[2]);
            w.emis.push(dep);
          };
          const da = depthAt(fx0, fz0), db = depthAt(fx1, fz0), dc = depthAt(fx1, fz1), dd = depthAt(fx0, fz1);
          push(a, da); push(d, dd); push(c, dc);
          push(a, da); push(c, dc); push(b, db);
          w.useEmis = true;
        }
      }
    }
  }
  void MAP_SIZE;
}

let waterMat: THREE.MeshStandardMaterial | null = null;

export function getWaterMaterial(): THREE.MeshStandardMaterial {
  if (waterMat) return waterMat;
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.05 });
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
        `float dep = vDepth;
vec3 cFoam = pow(vec3(0.92, 0.98, 0.98), vec3(2.2));
vec3 cShelf = pow(vec3(0.24, 0.85, 0.86), vec3(2.2));
vec3 cMid = pow(vec3(0.11, 0.60, 0.82), vec3(2.2));
vec3 cDeep = pow(vec3(0.09, 0.36, 0.70), vec3(2.2));
vec3 cAbyss = pow(vec3(0.07, 0.24, 0.54), vec3(2.2));
vec3 wc = mix(cShelf, cMid, smoothstep(0.75, 1.15, dep));
wc = mix(wc, cDeep, smoothstep(1.85, 2.35, dep));
wc = mix(wc, cAbyss, smoothstep(3.2, 4.1, dep));
float n1 = wNoise(vWPos.xz * 3.1 + vec2(uTime * 0.35, uTime * 0.22));
float n2 = wNoise(vWPos.xz * 7.3 - vec2(uTime * 0.27, uTime * 0.41));
float ripple = n1 * 0.6 + n2 * 0.4;
wc *= 0.96 + ripple * 0.08;
float foamLine = 1.0 - smoothstep(0.28, 0.56, dep + (n2 - 0.5) * 0.14);
float foamBand = smoothstep(0.56, 0.62, dep) * (1.0 - smoothstep(0.62, 0.72, dep)) * step(0.55, n1);
wc = mix(wc, cFoam, clamp(foamLine * 0.85 + foamBand * 0.35, 0.0, 1.0));
wc = mix(wc, wc * vec3(0.24, 0.30, 0.54), uNight * 0.65);
vec4 diffuseColor = vec4(wc, opacity);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  float e = 0.08;
  float hC = wNoise(vWPos.xz * 5.0 + uTime * 0.5);
  float hX = wNoise((vWPos.xz + vec2(e, 0.0)) * 5.0 + uTime * 0.5);
  float hZ = wNoise((vWPos.xz + vec2(0.0, e)) * 5.0 + uTime * 0.5);
  vec3 pert = vec3((hC - hX) * 0.3, 0.0, (hC - hZ) * 0.3);
  normal = normalize(normal + (viewMatrix * vec4(pert, 0.0)).xyz);
}`
      );
  };
  mat.customProgramCacheKey = () => 'iso-water-v1';
  waterMat = mat;
  return mat;
}
