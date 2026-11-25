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
import { buildReflectionSampler } from './water/shoreReflect.ts';

export function buildWaterChunk(ctx: ChunkBuildContext): void {
  const { tiles, mesh, x0, y0, x1, y1 } = ctx;
  const w = ctx.batches.water;
  // Vertex colour carries the fake building-reflection tint (premultiplied by strength); black = none.
  const refl = buildReflectionSampler(tiles, x0, y0, x1, y1);
  const tint: [number, number, number] = [0, 0, 0];
  const push = (x: number, z: number, dep: number): void => {
    w.pos.push(x, WATER_Y, z);
    w.nor.push(0, 1, 0);
    if (refl && dep < 4.2 && refl(x, z, tint)) w.col.push(tint[0], tint[1], tint[2]);
    else w.col.push(0, 0, 0);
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
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.22, metalness: 0.05, vertexColors: true });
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
      // vertex colour is the reflection tint here, not a multiplier on the water colour
      .replace('#include <color_fragment>', '')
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
vec3 cFoam = pow(vec3(0.957, 0.984, 0.976), vec3(2.2));
vec3 cLagoon = pow(vec3(0.27, 0.84, 0.80), vec3(2.2));
vec3 cShelf = pow(vec3(0.184, 0.780, 0.784), vec3(2.2));
vec3 cMid = pow(vec3(0.13, 0.52, 0.72), vec3(2.2));
vec3 cDeep = pow(vec3(0.11, 0.40, 0.62), vec3(2.2));
vec3 cAbyss = pow(vec3(0.08, 0.30, 0.50), vec3(2.2));
// foam -> bright lagoon -> turquoise shelf -> crisp cobalt drop-off -> deep -> navy abyss
vec3 wc = mix(cLagoon, cShelf, smoothstep(0.1, 1.0, depW));
wc = mix(wc, cMid, smoothstep(1.5, 1.8, depW));
wc = mix(wc, cDeep, smoothstep(2.6, 3.2, depW));
wc = mix(wc, cAbyss, smoothstep(5.5, 9.5, depW));
// faint pale lip on the shelf break (reads as the reef edge in ref art)
float lip = smoothstep(1.3, 1.52, depW) * (1.0 - smoothstep(1.52, 1.75, depW));
wc = mix(wc, cShelf * 1.25, lip * 0.35);
// slow, broad ripple swells (no streaks)
float n1 = wNoise(vWPos.xz * 0.9 + vec2(uTime * 0.12, uTime * 0.08));
wc *= 0.985 + n1 * 0.03;
// long diagonal swell bands in open water
float swell = wNoise(vWPos.xz * vec2(0.5, 0.18) + vec2(uTime * 0.05, uTime * 0.03));
wc *= mix(1.0, 0.94 + 0.10 * swell, smoothstep(1.6, 3.0, depW));
// sandy under-wash in the very shallowest strip, so the shallows run sand -> lagoon -> turquoise -> teal
vec3 cSand = pow(vec3(0.80, 0.86, 0.66), vec3(2.2));
wc = mix(wc, cSand, (1.0 - smoothstep(0.05, 0.55, depW)) * 0.38);
// faint building reflections: vertical (screen-up) smear of the nearby facade colour
{
  float rs = max(max(vColor.r, vColor.g), vColor.b);
  if (rs > 0.002) {
    vec3 rc = pow(vColor / rs, vec3(2.2));
    float st = wNoise(vec2((vWPos.x - vWPos.z) * 2.2, (vWPos.x + vWPos.z) * 0.22) + vec2(uTime * 0.05, -uTime * 0.07));
    float st2 = wNoise(vec2((vWPos.x - vWPos.z) * 5.0, (vWPos.x + vWPos.z) * 0.35) + vec2(-uTime * 0.09, uTime * 0.04));
    float streak = 0.45 + 0.4 * st + 0.25 * st2;
    float rfade = 1.0 - smoothstep(2.0, 4.0, dep);
    wc = mix(wc, wc * 0.55 + rc * 0.62, clamp(rs * streak * rfade * 0.8, 0.0, 0.62));
  }
}
// soft lapping foam band: the swash line breathes in and out, leaving a fading wet trail
float n2 = wNoise(vWPos.xz * 2.6 + vec2(-uTime * 0.18, uTime * 0.15));
float n3 = wNoise(vWPos.xz * 1.1 + vec2(uTime * 0.07, uTime * 0.05));
float lap = 0.5 + 0.5 * sin(uTime * 0.85 + n3 * 6.2831 + vWPos.x * 0.35 + vWPos.z * 0.2);
float foamEdge = 0.30 + 0.16 * lap + (n2 - 0.5) * 0.14;
float foamBand = 1.0 - smoothstep(foamEdge - 0.20, foamEdge + 0.06, dep);
float wash = (1.0 - smoothstep(foamEdge + 0.04, foamEdge + 0.52, dep)) * smoothstep(0.08, 0.3, dep) * 0.28 * (0.6 + 0.4 * (1.0 - lap));
// second, thinner line of surf just past the swash (drifts the opposite way to the lap)
float surfD = 0.78 - 0.14 * lap + (n2 - 0.5) * 0.12;
float surf = smoothstep(surfD - 0.07, surfD, dep) * (1.0 - smoothstep(surfD, surfD + 0.09, dep)) * smoothstep(0.35, 0.72, n2) * 0.5;
wc = mix(wc, cFoam, clamp(foamBand * 0.9 + wash + surf, 0.0, 0.95));
wc = mix(wc, wc * vec3(0.55, 0.68, 1.05), uNight);
vec4 diffuseColor = vec4(wc, opacity);`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(0.22, 0.12, uNight);`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  float tt = uTime;
  float dn = max(vDepth, 0.0);
  // daylight sparkle: rare, soft glints confined to the shallows; fades out as the camera zooms out
  // (world units per pixel from screen derivatives) so it never turns into static/grain over open water.
  float pxW = length(fwidth(vWPos.xz));
  float zoomFade = 1.0 - smoothstep(0.022, 0.034, pxW);
  float sp = pow(wNoise(vWPos.xz * 7.0 + vec2(tt * 0.6, -tt * 0.4)), 28.0) * 0.07
    * (1.0 - smoothstep(1.5, 4.0, dn)) * zoomFade;
  // night: amber lamp dots near shore + sparse cool moon streaks
  float lamp = pow(wNoise(vWPos.xz * vec2(5.0, 1.8) + vec2(tt * 0.25, 0.0)), 10.0) * (1.0 - smoothstep(0.6, 5.0, dn));
  float moon = pow(wNoise(vWPos.xz * vec2(3.0, 1.2) + vec2(-tt * 0.15, tt * 0.1)), 26.0);
  totalEmissiveRadiance += (1.0 - uNight) * sp * vec3(1.0)
    + uNight * (lamp * vec3(0.55, 0.26, 0.07) * 0.45 + moon * vec3(0.10, 0.15, 0.24));
}`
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
  mat.customProgramCacheKey = () => 'iso-water-v5';
  waterMat = mat;
  return mat;
}
