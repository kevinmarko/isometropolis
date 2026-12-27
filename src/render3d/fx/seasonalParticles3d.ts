/**
 * Seasonal ambient particles (`SeasonalParticles3D`): one GPU-animated `THREE.Points` draw call
 * (zero per-frame allocations, zero static chunk rebuilds on season changes).
 *
 * - Spring: drifting cherry-blossom petals over parks, botanical domes, and nature reserves.
 * - Autumn: tumbling golden/amber/crimson leaves over forests and parks.
 * - Winter: gentle hearth/chimney woodsmoke rising from active Age I-II houses and Hunting Lodges.
 * - Summer: zero particles (`visible = false`, 0 draw calls).
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import type { Season, Tile } from '../../types.ts';
import { getTerrainMeshCache } from '../../render/sprites.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { tileBaseY, hash01 } from '../coords3d.ts';
import { frontRot } from '../buildings/kit.ts';
import { getDimUniform, getWindUniform } from '../materials3d.ts';
import { perfOn } from '../perf/perfFlags.ts';
import type { WeatherDebugOverride } from './weather3d.ts';

export const MAX_SEASONAL_PARTICLES = 1800;
export const SEASONAL_MIN_ZOOM = 0.64;

export interface SeasonalBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface SeasonalEmitter {
  x: number;
  y: number;
  z: number;
  span: number;
  /** 0 = falling blossom/leaf, 1 = rising hearth woodsmoke, 2 = summer night firefly */
  mode: 0 | 1 | 2;
  variant: number;
  /** Optional relative particle multiplier (defaults to 1). */
  weight?: number;
  /** Prioritize emitting urban park particles before throttling dense forest emitters. */
  priority?: boolean;
}

const SPRING_COLS: ReadonlyArray<[number, number, number]> = [
  [1.0, 0.82, 0.88],
  [1.0, 0.9, 0.94],
  [0.98, 0.72, 0.81],
  [1.0, 0.96, 0.97],
];

const AUTUMN_COLS: ReadonlyArray<[number, number, number]> = [
  [0.92, 0.66, 0.22],
  [0.85, 0.42, 0.15],
  [0.77, 0.24, 0.16],
  [0.9, 0.76, 0.3],
];

const HEARTH_SMOKE_COL: readonly [number, number, number] = [0.84, 0.82, 0.79];

const FIREFLY_COLS: ReadonlyArray<[number, number, number]> = [
  [0.86, 1.0, 0.34],
  [0.95, 0.96, 0.42],
  [0.72, 1.0, 0.3],
];

/**
 * Pure emitter collector for seasonal particles so placement rules can be unit-tested without WebGL.
 */
export function collectSeasonalEmitters(
  tiles: Tile[][],
  season: Season,
  _mesh?: TerrainMeshCache,
  bounds?: SeasonalBounds,
  nightFactor = 0
): SeasonalEmitter[] {
  if (season === 'Summer' && nightFactor <= 0.15) return [];
  const out: SeasonalEmitter[] = [];
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  const x0 = bounds ? Math.max(0, bounds.x0) : 0;
  const y0 = bounds ? Math.max(0, bounds.y0) : 0;
  const x1 = bounds ? Math.min(w, bounds.x1) : w;
  const y1 = bounds ? Math.min(h, bounds.y1) : h;

  for (let ty = y0; ty < y1; ty++) {
    const row = tiles[ty];
    if (!row) continue;
    for (let tx = x0; tx < x1; tx++) {
      const t = row[tx];
      if (!t) continue;
      const baseY = tileBaseY(t);
      const st = t.structure;

      if (season === 'Summer') {
        if (
          st === 'park' ||
          st === 'botanical_dome' ||
          st === 'reserve_lodge' ||
          st === 'nature_boardwalk' ||
          st === 'world_tree_sanctum' ||
          st === 'canal' ||
          st === 'canal_footbridge'
        ) {
          out.push({ x: tx + 0.5, y: baseY + 0.16, z: ty + 0.5, span: 0.44, mode: 2, variant: 3 });
        }
      } else if (season === 'Spring') {
        if (st === 'park' && t.parkStyle !== 'sports') {
          out.push({ x: tx + 0.5, y: baseY + 0.54, z: ty + 0.5, span: 0.4, mode: 0, variant: 0, priority: true });
        } else if (
          st === 'botanical_dome' ||
          st === 'reserve_lodge' ||
          st === 'nature_boardwalk' ||
          st === 'world_tree_sanctum'
        ) {
          out.push({ x: tx + 0.5, y: baseY + 0.54, z: ty + 0.5, span: 0.4, mode: 0, variant: 0 });
        }
      } else if (season === 'Autumn') {
        if (st === 'park') {
          // Give city parks priority & 2x particle weight so autumn leaf drift shines in urban parks even near dense forests
          out.push({ x: tx + 0.5, y: baseY + 0.52, z: ty + 0.5, span: 0.45, mode: 0, variant: 1, weight: 2, priority: true });
        } else if (t.terrain === 'forest' && st === 'none') {
          out.push({ x: tx + 0.5, y: baseY + 0.6, z: ty + 0.5, span: 0.44, mode: 0, variant: 1 });
        }
      } else if (season === 'Winter') {
        if (t.vacantSince || (t.buildProgress !== undefined && t.buildProgress < 100)) continue;
        const maxHp = t.maxHp ?? 100;
        const hp = t.hp ?? maxHp;
        if (hp <= maxHp * 0.35) continue;

        if (st === 'hunting_lodge') {
          // Match huntingBuildings.ts chimney stack offset (u = 0, v = -0.31) rotated by lot facing.
          const rot = t.buildingRot ?? frontRot(tiles, tx, ty, 1, 1);
          const ang = rot * (Math.PI * 0.5);
          const cz = -0.31 * Math.cos(ang);
          const cx = -0.31 * Math.sin(ang);
          out.push({ x: tx + 0.5 + cx, y: baseY + 0.49, z: ty + 0.5 + cz, span: 0.04, mode: 1, variant: 2 });
        } else if (st === 'house' && (t.structureEra ?? 1) <= 2) {
          out.push({ x: tx + 0.5, y: baseY + 0.38, z: ty + 0.5, span: 0.05, mode: 1, variant: 2 });
        }
      }
    }
  }
  return out;
}

const VERT = `
attribute vec3 aColor;
attribute vec4 aSeed;
attribute float aSize;
uniform float uTime;
uniform float uPxScale;
uniform float uWind;
varying vec3 vColor;
varying float vAlpha;
varying float vMode;
varying float vSpin;
void main() {
  float phase = aSeed.x;
  float speed = aSeed.y;
  float span = aSeed.z;
  float mode = aSeed.w;
  float cycle = fract(uTime * speed + phase);
  vec3 p = position;
  float fade = 1.0;
  float sz = aSize * uPxScale;
  if (mode < 0.5) {
    float sw = uTime * (1.2 + speed * 3.0) + phase * 37.0;
    p.x += sin(sw) * span * 0.65 + cycle * (0.12 + uWind * 0.32);
    p.z += cos(sw * 0.85) * span * 0.65 + cycle * (0.06 + uWind * 0.18);
    p.y -= cycle * 0.48;
    fade = smoothstep(0.0, 0.15, cycle) * (1.0 - smoothstep(0.72, 1.0, cycle));
    sz *= 0.8 + 0.4 * fract(phase * 19.3);
  } else if (mode < 1.5) {
    float sw = uTime * 1.4 + phase * 29.0;
    p.x += cycle * (0.16 + uWind * 0.28) + sin(sw) * 0.018 * cycle;
    p.z += cycle * (0.08 + uWind * 0.16) + cos(sw * 0.8) * 0.015 * cycle;
    p.y += cycle * 0.36;
    fade = smoothstep(0.0, 0.14, cycle) * (1.0 - smoothstep(0.45, 1.0, cycle)) * 0.52;
    sz *= 0.75 + 1.35 * cycle;
  } else {
    float sw = uTime * 0.9 + phase * 31.0;
    p.x += sin(sw) * span * 0.52 + cos(sw * 0.53) * 0.11 + sin(uTime * 0.35 + phase * 11.0) * 0.08 * uWind;
    p.z += cos(uTime * 0.75 + phase * 19.0) * span * 0.52 + sin(sw * 0.47) * 0.11 + cos(uTime * 0.31 + phase * 13.0) * 0.05 * uWind;
    p.y += 0.08 * sin(uTime * 1.1 + phase * 23.0) + 0.04;
    float p1 = 0.5 + 0.5 * sin(uTime * (0.85 + speed * 2.1) + phase * 43.0);
    float p2 = 0.65 + 0.35 * sin(uTime * 2.7 + phase * 17.0);
    float pulse = pow(max(0.0, p1 * p2), 2.6);
    fade = pulse;
    sz *= 0.85 + 0.78 * pulse;
  }
  vColor = aColor;
  vAlpha = fade;
  vMode = mode;
  vSpin = uTime * 2.4 + phase * 25.0;
  gl_PointSize = sz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const FRAG = `
uniform float uNight;
uniform float uZoomFade;
uniform float uDim;
varying vec3 vColor;
varying float vAlpha;
varying float vMode;
varying float vSpin;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = 0.0;
  vec3 col = vColor;
  if (vMode < 0.5) {
    float cs = cos(vSpin);
    float sn = sin(vSpin);
    vec2 q = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) * vec2(1.45, 2.2);
    float d = length(q);
    float sparkle = 0.82 + 0.18 * sin(vSpin * 1.7);
    a = (1.0 - smoothstep(0.45, 0.95, d)) * vAlpha * 0.88 * sparkle;
    col *= mix(vec3(1.0), vec3(0.14, 0.19, 0.32), uNight);
  } else if (vMode < 1.5) {
    float d = length(c) * 2.0;
    if (d >= 1.0) discard;
    a = exp(-d * d * 4.2) * (1.0 - smoothstep(0.65, 1.0, d)) * vAlpha;
    col = mix(col, col * vec3(0.55, 0.6, 0.75) + vec3(0.12, 0.07, 0.03), uNight);
  } else {
    float d = length(c) * 2.0;
    if (d >= 1.0) discard;
    float halo = exp(-d * d * 5.2);
    a = halo * vAlpha * smoothstep(0.15, 0.5, uNight) * 0.95;
    col = mix(col, vec3(1.0, 1.0, 0.82), smoothstep(0.35, 0.0, d) * 0.65);
  }
  a *= uZoomFade * mix(1.0, 0.35, uDim);
  if (a < 0.015) discard;
  if (vMode > 1.5) {
    gl_FragColor = vec4(col * (a * 2.1), 0.0);
  } else {
    gl_FragColor = vec4(col * a, a);
  }
}`;

export class SeasonalParticles3D {
  public readonly points: THREE.Points;
  private readonly mat: THREE.ShaderMaterial;
  private readonly posArr = new Float32Array(MAX_SEASONAL_PARTICLES * 3);
  private readonly colArr = new Float32Array(MAX_SEASONAL_PARTICLES * 3);
  private readonly seedArr = new Float32Array(MAX_SEASONAL_PARTICLES * 4);
  private readonly sizeArr = new Float32Array(MAX_SEASONAL_PARTICLES);
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;
  private readonly seedAttr: THREE.BufferAttribute;
  private readonly sizeAttr: THREE.BufferAttribute;

  private lastTilesRef: Tile[][] | null = null;
  private lastStructureVersion = -1;
  private lastSeason: Season | null = null;
  private lastFireflyActive = false;
  private lastCenterX = NaN;
  private lastCenterZ = NaN;
  private count = 0;

  constructor(scene: THREE.Scene) {
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.posArr, 3);
    this.colAttr = new THREE.BufferAttribute(this.colArr, 3);
    this.seedAttr = new THREE.BufferAttribute(this.seedArr, 4);
    this.sizeAttr = new THREE.BufferAttribute(this.sizeArr, 1);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('aColor', this.colAttr);
    geo.setAttribute('aSeed', this.seedAttr);
    geo.setAttribute('aSize', this.sizeAttr);

    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPxScale: { value: 1 },
        uNight: { value: 0 },
        uZoomFade: { value: 1 },
        uDim: getDimUniform(),
        uWind: getWindUniform(),
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      depthWrite: false,
      fog: false,
    });

    this.points = new THREE.Points(geo, this.mat);
    this.points.name = 'wx-seasonal-particles';
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 19;
    scene.add(this.points);
  }

  public get activeCount(): number {
    return this.count;
  }

  private rebuild(
    tiles: Tile[][],
    season: Season,
    mesh: TerrainMeshCache,
    bounds?: SeasonalBounds,
    nightFactor = 0
  ): void {
    const emitters = collectSeasonalEmitters(tiles, season, mesh, bounds, nightFactor);
    if (emitters.length === 0) {
      this.count = 0;
      this.points.geometry.setDrawRange(0, 0);
      return;
    }

    const perEmitter = season === 'Winter' ? 5 : season === 'Summer' ? 3 : 4;
    const priorityBudget = Math.min(600, MAX_SEASONAL_PARTICLES);
    let priorityWanted = 0;
    let regularWanted = 0;
    for (let i = 0; i < emitters.length; i++) {
      const w = perEmitter * (emitters[i].weight ?? 1);
      if (emitters[i].priority) priorityWanted += w;
      else regularWanted += w;
    }
    const prioKeep = priorityWanted > priorityBudget ? priorityBudget / priorityWanted : 1;
    const regBudget = Math.max(0, MAX_SEASONAL_PARTICLES - Math.min(priorityWanted, priorityBudget));
    const regKeep = regularWanted > regBudget ? regBudget / regularWanted : 1;

    let n = 0;
    const emitPass = (wantPriority: boolean, keepProb: number): void => {
      for (let i = 0; i < emitters.length && n < MAX_SEASONAL_PARTICLES; i++) {
        const em = emitters[i];
        if (Boolean(em.priority) !== wantPriority) continue;
        const countForEmitter = perEmitter * (em.weight ?? 1);
        for (let k = 0; k < countForEmitter && n < MAX_SEASONAL_PARTICLES; k++) {
          if (keepProb < 1 && hash01(Math.round(em.x * 7) + k, Math.round(em.z * 7) + i, 913) > keepProb) {
            continue;
          }
          const h1 = hash01(i, k, 915);
          const h2 = hash01(i + 17, k + 31, 917);
          const h3 = hash01(i + 53, k + 7, 919);

          const p3 = n * 3;
          this.posArr[p3] = em.x + (h1 - 0.5) * em.span;
          this.posArr[p3 + 1] = em.y + (em.mode === 0 ? (h2 - 0.5) * 0.14 : em.mode === 2 ? h2 * 0.16 : 0);
          this.posArr[p3 + 2] = em.z + (h3 - 0.5) * em.span;

          const palette =
            season === 'Spring'
              ? SPRING_COLS
              : season === 'Autumn'
                ? AUTUMN_COLS
                : em.mode === 2
                  ? FIREFLY_COLS
                  : null;
          const c = palette ? palette[(i + k) % palette.length] : HEARTH_SMOKE_COL;
          this.colArr[p3] = c[0];
          this.colArr[p3 + 1] = c[1];
          this.colArr[p3 + 2] = c[2];

          const s4 = n * 4;
          this.seedArr[s4] = (k / perEmitter + h1 * 0.35) % 1;
          this.seedArr[s4 + 1] =
            em.mode === 0 ? 0.12 + h2 * 0.08 : em.mode === 2 ? 0.25 + h2 * 0.35 : 0.16 + h2 * 0.06;
          this.seedArr[s4 + 2] = em.span;
          this.seedArr[s4 + 3] = em.mode;

          this.sizeArr[n] = em.mode === 0 ? 4.4 : em.mode === 2 ? 3.8 : 4.2;
          n++;
        }
      }
    };
    emitPass(true, prioKeep);
    emitPass(false, regKeep);

    this.count = n;
    this.points.geometry.setDrawRange(0, n);
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.seedAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
  }

  public update(
    state: WorldState,
    seasonOverride: Season | null | undefined,
    timeSec: number,
    zoom: number,
    dpr: number,
    nightFactor: number,
    targetX?: number,
    targetZ?: number
  ): void {
    const dbg = (globalThis as { __wx?: WeatherDebugOverride }).__wx;
    const season = dbg?.season ?? seasonOverride ?? state.season;

    const fireflyActive = season === 'Summer' && nightFactor > 0.15;

    if (!perfOn('seasonalParticles') || zoom < SEASONAL_MIN_ZOOM || (season === 'Summer' && !fireflyActive)) {
      this.points.visible = false;
      this.lastFireflyActive = fireflyActive;
      return;
    }

    const structVer = state.structureDirtyVersion ?? state.renderDirtyVersion;
    const hasCenter = targetX !== undefined && targetZ !== undefined && Number.isFinite(targetX) && Number.isFinite(targetZ);
    const moved =
      hasCenter &&
      (!Number.isFinite(this.lastCenterX) || Math.hypot(targetX - this.lastCenterX, targetZ - this.lastCenterZ) > 12);

    if (
      state.tiles !== this.lastTilesRef ||
      structVer !== this.lastStructureVersion ||
      season !== this.lastSeason ||
      fireflyActive !== this.lastFireflyActive ||
      moved
    ) {
      this.lastTilesRef = state.tiles;
      this.lastStructureVersion = structVer;
      this.lastSeason = season;
      this.lastFireflyActive = fireflyActive;
      if (hasCenter) {
        this.lastCenterX = targetX;
        this.lastCenterZ = targetZ;
      }
      const bounds = hasCenter
        ? {
            x0: Math.floor(targetX - 36),
            y0: Math.floor(targetZ - 36),
            x1: Math.ceil(targetX + 36),
            y1: Math.ceil(targetZ + 36),
          }
        : undefined;
      this.rebuild(state.tiles, season, getTerrainMeshCache(), bounds, nightFactor);
    }

    this.points.visible = this.count > 0;
    if (this.count <= 0) return;

    this.mat.uniforms.uTime.value = timeSec;
    this.mat.uniforms.uPxScale.value = Math.max(0.75, dpr * (0.7 + 0.45 * Math.min(2.2, zoom)));
    this.mat.uniforms.uNight.value = nightFactor;
    this.mat.uniforms.uZoomFade.value = Math.max(0, Math.min(1, (zoom - SEASONAL_MIN_ZOOM) / 0.24));
  }

  public dispose(): void {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}
