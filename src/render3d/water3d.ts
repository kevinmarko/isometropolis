/**
 * Water: depth-banded turquoise → cobalt surface with animated ripples, sun glints and
 * shoreline foam. Depth (tiles from shore, + bathymetry bonus over deep_water) comes from the blurred
 * signed shore-distance field in terrainField.ts
 * and is passed through the GeoBatch `e` channel (aEmis attribute).
 */
import * as THREE from 'three';
import { MAP_SIZE } from '../types.ts';
import type { Tile } from '../types.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBuildContext } from './chunkTypes.ts';
import type { GeoBatch } from './geoKit.ts';
import { perfOn } from './perf/perfFlags.ts';
import { CHUNK, WATER_Y, isWaterTile } from './coords3d.ts';
import { waterDepthAt } from './terrainField.ts';
import { getNightUniform, getTimeUniform } from './materials3d.ts';
import { buildReflectionSampler } from './water/shoreReflect.ts';

/**
 * Far water LOD (renderer chunks only: the water batch carries `lodNear`/`lodFar`, see `GeoBatch.enableLod`).
 * Tiles are classified by their minimum sampled depth:
 *  - shore (< FAR_SHORE_DEPTH: foam, swash, surf line) stay in `core`, identical in both LODs;
 *  - mid (shelf lip and drop-off, depth < FAR_OPEN_DEPTH) that are 4x4 near are 2x2 in the far LOD;
 *  - open (>= FAR_OPEN_DEPTH: past every depth-banded shader feature and the reflection tint) are greedily merged
 *    into rectangles whose two triangles reproduce the sampled depth field within FAR_DEPTH_TOL.
 * The fine near triangles of any tile that is replaced go to `lodNear`, so the near draw range holds exactly the
 * triangles the plain build emits. Plain batches (tests, tools) and `perfAB.farWater = false` keep that output.
 */
export const FAR_SHORE_DEPTH = 1.0;
export const FAR_OPEN_DEPTH = 4.2;
export const FAR_DEPTH_TOL = 0.1;

interface WaterTile {
  tx: number;
  ty: number;
  sub: number;
  dep: number[];
  /** 0 = shore / keep in core, 1 = mid (far 2x2), 2 = open (merge candidate) */
  kind: 0 | 1 | 2;
}

/** World units each merged far open-water rectangle overlaps its neighbours (~0.25 px at zoom 0.75). */
const FAR_RECT_OVERLAP = 0.01;

export function buildWaterChunk(ctx: ChunkBuildContext): void {
  const { tiles, mesh, x0, y0, x1, y1 } = ctx;
  const w = ctx.batches.water;
  // Far LOD needs LOD children on the water batch. Renderer chunks enable them on the ground batch (terrain LOD)
  // but not (yet) on water in makeBatches, so enable them here for such chunks; plain batches stay plain.
  const lod = perfOn('farWater') ? (w.lodNear ? w : ctx.batches.ground.lodNear ? w.enableLod() : null) : null;
  // Vertex colour carries the fake building-reflection tint (premultiplied by strength); black = none.
  const refl = buildReflectionSampler(tiles, x0, y0, x1, y1);
  const tint: [number, number, number] = [0, 0, 0];
  const push = (b: GeoBatch, x: number, z: number, dep: number): void => {
    b.pos.push(x, WATER_Y, z);
    b.nor.push(0, 1, 0);
    if (refl && dep < 4.2 && refl(x, z, tint)) b.col.push(tint[0], tint[1], tint[2]);
    else b.col.push(0, 0, 0);
    b.emis.push(dep);
  };
  const emitGrid = (b: GeoBatch, tx: number, ty: number, sub: number, depAt: (i: number, j: number) => number): void => {
    const step = 1 / sub;
    for (let sz = 0; sz < sub; sz++) {
      for (let sx = 0; sx < sub; sx++) {
        const ax = tx + sx * step, az = ty + sz * step, bx = ax + step, bz = az + step;
        const da = depAt(sx, sz), db = depAt(sx + 1, sz), dc = depAt(sx + 1, sz + 1), dd = depAt(sx, sz + 1);
        push(b, ax, az, da); push(b, ax, bz, dd); push(b, bx, bz, dc);
        push(b, ax, az, da); push(b, bx, bz, dc); push(b, bx, az, db);
      }
    }
  };
  const list: WaterTile[] = [];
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
      let mn = Infinity;
      for (let j = 0; j <= SUB; j++) {
        for (let i = 0; i <= SUB; i++) {
          const d = waterDepthAt(tiles, mesh, tx + i * step, ty + j * step);
          dep.push(d);
          if (d < mn) mn = d;
        }
      }
      list.push({ tx, ty, sub: SUB, dep, kind: !lod || mn < FAR_SHORE_DEPTH ? 0 : mn < FAR_OPEN_DEPTH ? 1 : 2 });
    }
  }
  const merged = lod ? mergeOpenWater(tiles, mesh, list, x0, y0) : null;
  const near = lod ? lod.lodNear! : w;
  for (const wt of list) {
    const { tx, ty, sub, dep, kind } = wt;
    const depAt = (i: number, j: number): number => dep[j * (sub + 1) + i];
    if (lod && ((kind === 1 && sub === 4) || (kind === 2 && merged!.covered.has(ty * MAP_SIZE + tx)))) {
      // Replaced in the far LOD: fine triangles go to lodNear, in the original per-tile order.
      emitGrid(near, tx, ty, sub, depAt);
      near.useEmis = true;
      if (kind === 1) {
        emitGrid(lod.lodFar!, tx, ty, 2, (i, j) => depAt(i * 2, j * 2));
        lod.lodFar!.useEmis = true;
      }
    } else {
      emitGrid(w, tx, ty, sub, depAt);
      w.useEmis = true;
    }
  }
  if (merged) {
    const far = lod!.lodFar!;
    for (const r of merged.rects) {
      // Grown by FAR_RECT_OVERLAP on every side: a big quad's edge passes the vertices its finer neighbours put on
      // that edge (a T-junction), and rounding then leaves pixel cracks along it. Water is a flat, opaque plane and
      // these rectangles are open water, so a hair of coplanar overlap into neighbouring water hides nothing.
      const ax = r.i0 - FAR_RECT_OVERLAP, az = r.j0 - FAR_RECT_OVERLAP, bx = r.i1 + FAR_RECT_OVERLAP, bz = r.j1 + FAR_RECT_OVERLAP;
      if (r.diag) {
        push(far, ax, az, r.a); push(far, ax, bz, r.d); push(far, bx, bz, r.c);
        push(far, ax, az, r.a); push(far, bx, bz, r.c); push(far, bx, az, r.b);
      } else {
        push(far, ax, az, r.a); push(far, ax, bz, r.d); push(far, bx, az, r.b);
        push(far, ax, bz, r.d); push(far, bx, bz, r.c); push(far, bx, az, r.b);
      }
      far.useEmis = true;
    }
  }
}

interface MergedWater {
  covered: Set<number>;
  rects: { i0: number; j0: number; i1: number; j1: number; a: number; b: number; c: number; d: number; diag: boolean }[];
}

/**
 * Greedy rectangle merge of the open-water tiles of one chunk (world tile units). A rectangle is accepted when the
 * depth field, sampled every half tile over it, stays within FAR_DEPTH_TOL of the two-triangle surface through its
 * corner depths (either diagonal), so the far quad shades like the fine grid.
 */
function mergeOpenWater(tiles: Tile[][], mesh: TerrainMeshCache, list: WaterTile[], x0: number, y0: number): MergedWater {
  const open = new Map<number, true>();
  for (const t of list) if (t.kind === 2) open.set(t.ty * MAP_SIZE + t.tx, true);
  const used = new Set<number>();
  const memo = new Map<number, number>();
  const D = (hx: number, hz: number): number => {
    const k = hz * 4096 + hx;
    let v = memo.get(k);
    if (v === undefined) {
      v = waterDepthAt(tiles, mesh, hx / 2, hz / 2);
      memo.set(k, v);
    }
    return v;
  };
  // Returns 1 / 0 for the diagonal that fits, -1 for none. Rectangle in tile coords [i0,i1] x [j0,j1].
  const fit = (i0: number, j0: number, i1: number, j1: number): number => {
    const a = D(i0 * 2, j0 * 2), b = D(i1 * 2, j0 * 2), c = D(i1 * 2, j1 * 2), d = D(i0 * 2, j1 * 2);
    const W = i1 - i0, H = j1 - j0;
    for (const dg of [1, 0]) {
      let ok = true;
      for (let j = j0 * 2; ok && j <= j1 * 2; j++) {
        for (let i = i0 * 2; i <= i1 * 2; i++) {
          const u = (i / 2 - i0) / W, v = (j / 2 - j0) / H;
          let lin: number;
          if (dg === 1) lin = u <= v ? a + (d - a) * v + (c - d) * u : a + (b - a) * u + (c - b) * v;
          else lin = u + v <= 1 ? a + (b - a) * u + (d - a) * v : c + (d - c) * (1 - u) + (b - c) * (1 - v);
          if (Math.abs(lin - D(i, j)) > FAR_DEPTH_TOL) { ok = false; break; }
        }
      }
      if (ok) return dg;
    }
    return -1;
  };
  const free = (tx: number, ty: number): boolean => {
    const k = ty * MAP_SIZE + tx;
    return open.has(k) && !used.has(k);
  };
  const out: MergedWater = { covered: new Set(), rects: [] };
  const y1 = y0 + CHUNK, x1 = x0 + CHUNK;
  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      if (!free(tx, ty)) continue;
      let dg = fit(tx, ty, tx + 1, ty + 1);
      if (dg < 0) continue; // stays a fine tile in core
      let ex = tx + 1, ey = ty + 1;
      for (let grow = true; grow; ) {
        grow = false;
        if (ex < x1) {
          let all = true;
          for (let j = ty; j < ey && all; j++) all = free(ex, j);
          if (all) {
            const g = fit(tx, ty, ex + 1, ey);
            if (g >= 0) { ex++; dg = g; grow = true; }
          }
        }
        if (ey < y1) {
          let all = true;
          for (let i = tx; i < ex && all; i++) all = free(i, ey);
          if (all) {
            const g = fit(tx, ty, ex, ey + 1);
            if (g >= 0) { ey++; dg = g; grow = true; }
          }
        }
      }
      for (let j = ty; j < ey; j++) {
        for (let i = tx; i < ex; i++) {
          const k = j * MAP_SIZE + i;
          used.add(k);
          out.covered.add(k);
        }
      }
      out.rects.push({
        i0: tx, j0: ty, i1: ex, j1: ey,
        a: D(tx * 2, ty * 2), b: D(ex * 2, ty * 2), c: D(ex * 2, ey * 2), d: D(tx * 2, ey * 2),
        diag: dg === 1,
      });
    }
  }
  return out;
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
